'use strict';

(() => {
    const GLOBAL = '__entryRootFoundationHostActionRouter';
    const SCHEMA = 'entryroot.foundation-host-action/1';
    const FOUNDATION_ID = /^[a-z][a-z0-9]*(?:\.[a-z][a-z0-9-]*)+$/;
    const MAX_MESSAGE_BYTES = 8388608;
    const handlers = new Map();

    function fail(code) {
        const error = new Error(code);
        error.code = code;
        throw error;
    }

    function exactObject(value, keys, optional = []) {
        return Boolean(
            value &&
            typeof value === 'object' &&
            !Array.isArray(value) &&
            keys.every((key) => Object.hasOwn(value, key)) &&
            Object.keys(value).every((key) => keys.includes(key) || optional.includes(key)),
        );
    }

    function observeConfiguration(read, apply, report) {
        let pending = false,
            running = false,
            retryTimer = null,
            delay = 500,
            paused = false;
        async function refresh() {
            if (paused || !chrome.runtime?.id) return;
            clearTimeout(retryTimer);
            retryTimer = null;
            if (running) {
                pending = true;
                return;
            }
            running = true;
            try {
                do {
                    pending = false;
                    const snapshot = await read();
                    if (paused || !chrome.runtime?.id) return;
                    if (!pending) apply(snapshot);
                } while (pending);
                delay = 500;
            } catch (error) {
                if (paused || !chrome.runtime?.id) return;
                report(error);
                retryTimer = setTimeout(refresh, pending ? 0 : delay);
                delay = Math.min(30000, delay * 2);
            } finally {
                running = false;
            }
        }
        chrome.runtime.onMessage.addListener((message, sender) => {
            if (sender?.id !== chrome.runtime.id) return;
            if (
                message?.kind === 'entryroot/surface-refresh' ||
                message?.kind === 'entryroot/block-refresh'
            ) {
                void refresh();
            }
        });
        window.addEventListener('pagehide', () => {
            paused = true;
            clearTimeout(retryTimer);
            retryTimer = null;
        });
        window.addEventListener('pageshow', (event) => {
            if (!event.persisted) return;
            paused = false;
            void refresh();
        });

        document.addEventListener('visibilitychange', () => {
            if (document.visibilityState === 'visible') void refresh();
        });
        void refresh();
    }

    const router = Object.freeze({
        observeConfiguration,
        register(foundation, handler, policy) {
            if (
                typeof foundation !== 'string' ||
                !FOUNDATION_ID.test(foundation) ||
                typeof handler !== 'function' ||
                handlers.has(foundation) ||
                !exactObject(policy, ['mutates']) ||
                typeof policy.mutates !== 'function'
            ) {
                fail('FOUNDATION_HOST_HANDLER_INVALID');
            }
            handlers.set(foundation, { handler, mutates: policy.mutates });
        },
        async execute(action, context) {
            if (
                !exactObject(
                    action,
                    ['schema', 'foundation', 'responseLimitBytes', 'operation'],
                    ['userWorkMutation'],
                ) ||
                action.schema !== SCHEMA ||
                typeof action.foundation !== 'string' ||
                !FOUNDATION_ID.test(action.foundation) ||
                (action.userWorkMutation !== undefined && action.userWorkMutation !== true) ||
                !Number.isInteger(action.responseLimitBytes) ||
                action.responseLimitBytes < 1 ||
                action.responseLimitBytes > MAX_MESSAGE_BYTES ||
                !action.operation ||
                typeof action.operation !== 'object' ||
                Array.isArray(action.operation)
            ) {
                fail('FOUNDATION_HOST_ACTION_INVALID');
            }
            const registered = handlers.get(action.foundation);
            if (!registered) fail('FOUNDATION_HOST_HANDLER_UNAVAILABLE');

            const mutates = registered.mutates(action.operation);
            if (typeof mutates !== 'boolean') fail('FOUNDATION_HOST_MUTATION_POLICY_INVALID');
            if (mutates && action.userWorkMutation !== true) {
                fail('FOUNDATION_HOST_ACTION_MUTATION_UNMARKED');
            }
            if ((mutates || action.userWorkMutation === true) && context?.userInitiated !== true) {
                fail('FOUNDATION_USER_ACTION_REQUIRED');
            }
            const result = await registered.handler(action.operation, context);
            let serialized;
            try {
                serialized = JSON.stringify(result);
            } catch {
                fail('FOUNDATION_HOST_RESPONSE_INVALID');
            }
            if (
                serialized === undefined ||
                new TextEncoder().encode(serialized).byteLength > action.responseLimitBytes
            ) {
                fail('FOUNDATION_HOST_RESPONSE_LIMIT');
            }
            return JSON.parse(serialized);
        },
    });
    Object.defineProperty(globalThis, GLOBAL, { value: router });
})();
