'use strict';

(() => {
    const ORIGIN = 'https://playentry.org',
        CHANNEL = crypto.randomUUID();
    const instances = new Map(),
        validations = new Map();
    let configured = '';
    const diagnostic = (code) => {
        document.documentElement.dataset.entryrootBlockAuthoring = code;
    };
    function workerRequest(type, payload) {
        return new Promise((resolve, reject) => {
            const port = chrome.runtime.connect({ name: 'entryroot.block-authoring' });
            let finished = false;
            const complete = (error, result) => {
                if (finished) return;
                finished = true;
                clearTimeout(timer);
                port.disconnect();
                if (error) reject(error);
                else resolve(result);
            };
            const timer = setTimeout(() => complete(new Error('BLOCK_AUTHORING_WORKER_TIMEOUT')), 10000);
            port.onMessage.addListener((data) => {
                if (data.requestId !== 'request') return;
                complete(data.ok ? null : new Error(data.code), data.result);
            });
            port.onDisconnect.addListener(() => complete(new Error('BLOCK_AUTHORING_WORKER_DISCONNECTED')));
            port.postMessage({ requestId: 'request', type, payload });
        });
    }
    function validate(eventId) {
        const requestId = crypto.randomUUID();
        return new Promise((resolve, reject) => {
            const timer = setTimeout(() => {
                validations.delete(requestId);
                reject(new Error('BLOCK_AUTHORING_VALIDATION_TIMEOUT'));
            }, 3000);
            validations.set(requestId, { resolve, timer });
            window.postMessage(
                { kind: 'entryroot.block-authoring.validate', channel: CHANNEL, requestId, eventId },
                ORIGIN,
            );
        });
    }
    function readFields(eventId, request, kind = 'entryroot.block-authoring.read-fields') {
        const requestId = crypto.randomUUID();
        return new Promise((resolve, reject) => {
            const timer = setTimeout(() => {
                validations.delete(requestId);
                reject(new Error('BLOCK_AUTHORING_FIELD_READ_TIMEOUT'));
            }, 3000);
            validations.set(requestId, { resolve, reject, timer });
            window.postMessage({ kind, channel: CHANNEL, requestId, eventId, request }, ORIGIN);
        });
    }
    function create(config) {
        const frame = document.createElement('iframe');
        frame.hidden = true;
        frame.setAttribute('aria-hidden', 'true');
        frame.tabIndex = -1;
        const nonce = crypto.randomUUID();
        const instance = {
            config,
            frame,
            disposed: false,
            ready: false,
            queue: [],
            events: new Map(),
            completed: 0,
            lastResult: null,
            lastError: null,
        };
        frame.src = chrome.runtime.getURL('foundations/block-authoring/sandbox.html');
        frame.addEventListener('load', () => {
            if (instance.disposed) return;
            const pipe = new MessageChannel();
            instance.port = pipe.port1;
            pipe.port1.onmessage = async ({ data }) => {
                if (instance.disposed) return;
                if (data?.type === 'CONNECTED' && data.nonce === nonce) {
                    pipe.port1.postMessage({ type: 'INIT', program: config.program });
                } else if (data?.type === 'READY') {
                    instance.ready = true;
                    for (const message of instance.queue.splice(0)) pipe.port1.postMessage(message);
                    diagnostic('READY');
                } else if (['READ_FIELDS', 'READ_CALL_FIELDS'].includes(data?.type)) {
                    try {
                        if (!instance.events.has(data.eventId))
                            throw new Error('BLOCK_AUTHORING_CHANGE_STALE');
                        const result = await readFields(
                            data.eventId,
                            data.request,
                            data.type === 'READ_CALL_FIELDS'
                                ? 'entryroot.block-authoring.read-call-fields'
                                : 'entryroot.block-authoring.read-fields',
                        );
                        if (instance.disposed) return;
                        pipe.port1.postMessage({
                            type: 'RESPONSE',
                            requestId: data.requestId,
                            ok: true,
                            result,
                        });
                    } catch (error) {
                        if (instance.disposed) return;
                        pipe.port1.postMessage({
                            type: 'RESPONSE',
                            requestId: data.requestId,
                            ok: false,
                            code: error.message,
                        });
                    }
                } else if (data?.type === 'REQUEST') {
                    const event = instance.events.get(data.eventId);
                    try {
                        const current = async () =>
                            event &&
                            !instance.disposed &&
                            (await validate(data.eventId)) &&
                            !instance.disposed &&
                            instance.events.get(data.eventId) === event;
                        if (!(await current())) throw new Error('BLOCK_AUTHORING_CHANGE_STALE');
                        const request = data.request;
                        if (
                            !request ||
                            Array.isArray(request) ||
                            Object.keys(request).sort().join(',') !== 'data,foundation,profile'
                        ) {
                            throw new Error('BLOCK_AUTHORING_REQUEST_INVALID');
                        }
                        let result = await workerRequest('BLOCK_AUTHORING_FOUNDATION_REQUEST', {
                            coordinate: config.coordinate,
                            sourceDigest: config.sourceDigest,
                            ...request,
                        });
                        if (!(await current())) throw new Error('BLOCK_AUTHORING_CHANGE_STALE');
                        if (result?.schema === 'entryroot.foundation-host-action/1') {
                            const router = globalThis.__entryRootFoundationHostActionRouter;
                            if (!router) throw new Error('FOUNDATION_HOST_ROUTER_UNAVAILABLE');
                            result = await router.execute(result, {
                                entry: event.context,
                                userInitiated: event.input.reason === 'edit',
                            });
                        }
                        if (instance.disposed) return;
                        pipe.port1.postMessage({
                            type: 'RESPONSE',
                            requestId: data.requestId,
                            ok: true,
                            result,
                        });
                    } catch (error) {
                        if (instance.disposed) return;
                        pipe.port1.postMessage({
                            type: 'RESPONSE',
                            requestId: data.requestId,
                            ok: false,
                            code: error.message,
                        });
                    }
                } else if (['RESULT', 'ERROR'].includes(data?.type)) {
                    const event = instance.events.get(data.eventId);
                    if (!event) return;
                    clearTimeout(event.timer);
                    instance.events.delete(data.eventId);
                    instance.completed++;
                    instance.lastResult = data.type === 'RESULT' ? data.result : null;
                    instance.lastError = data.type === 'ERROR' ? data.code : null;
                    diagnostic(data.type === 'ERROR' ? data.code : 'COMPLETE');
                }
            };
            pipe.port1.start();
            frame.contentWindow.postMessage({ kind: 'entryroot.block-authoring.connect', nonce }, '*', [
                pipe.port2,
            ]);
        });
        (document.body || document.documentElement).appendChild(frame);
        return instance;
    }
    function dispose(instance) {
        instance.disposed = true;
        for (const event of instance.events.values()) clearTimeout(event.timer);
        instance.queue.length = 0;
        instance.events.clear();
        instance.port?.close();
        instance.frame.remove();
    }
    window.addEventListener('message', (event) => {
        const data = event.data;
        if (event.source !== window || event.origin !== ORIGIN || data?.channel !== CHANNEL) return;
        if (data.kind === 'entryroot.block-authoring.validation') {
            const waiter = validations.get(data.requestId);
            if (!waiter) return;
            validations.delete(data.requestId);
            clearTimeout(waiter.timer);
            waiter.resolve(data.valid === true);
            return;
        }
        if (data.kind === 'entryroot.block-authoring.fields') {
            const waiter = validations.get(data.requestId);
            if (!waiter?.reject) return;
            validations.delete(data.requestId);
            clearTimeout(waiter.timer);
            if (data.ok) waiter.resolve(data.result);
            else waiter.reject(new Error(data.code));
            return;
        }
        if (
            data.kind !== 'entryroot.block-authoring.changed' ||
            typeof data.eventId !== 'string' ||
            !data.input ||
            !data.context ||
            new TextEncoder().encode(JSON.stringify(data.input)).byteLength > 8388608
        )
            return;
        const instance = instances.get(data.coordinate);
        if (!instance || instance.config.sourceDigest !== data.sourceDigest) return;
        if (instance.events.size >= 16) {
            diagnostic('BLOCK_AUTHORING_BUSY');
            return;
        }
        const timer = setTimeout(() => {
            instance.events.delete(data.eventId);
            diagnostic('BLOCK_AUTHORING_TIMEOUT');
        }, 30000);
        instance.events.set(data.eventId, { ...data, timer });
        const message = { type: 'CHANGE', eventId: data.eventId, input: data.input };
        if (instance.ready) instance.port.postMessage(message);
        else instance.queue.push(message);
    });
    function configure(snapshot) {
        if (snapshot?.schema !== 'entryroot.block-authoring/1' || !Array.isArray(snapshot.active)) {
            throw new Error('BLOCK_AUTHORING_SNAPSHOT_INVALID');
        }
        for (const [key, instance] of instances) {
            if (
                !snapshot.active.some(
                    (config) =>
                        config.coordinate === key && config.sourceDigest === instance.config.sourceDigest,
                )
            ) {
                dispose(instance);
                instances.delete(key);
            }
        }
        for (const config of snapshot.active)
            if (!instances.has(config.coordinate)) {
                instances.set(config.coordinate, create(config));
            }
        const adapterConfigs = snapshot.active.map((config) => ({
            coordinate: config.coordinate,
            sourceDigest: config.sourceDigest,
            bindings: config.bindings,
        }));
        const signature = JSON.stringify(adapterConfigs);
        if (signature !== configured) {
            window.postMessage(
                { kind: 'entryroot.block-authoring.configure', channel: CHANNEL, active: adapterConfigs },
                ORIGIN,
            );
            configured = signature;
        }
    }

    Object.defineProperty(globalThis, '__entryRootBlockAuthoringDiagnostics', {
        value: () =>
            [...instances.values()].map((instance) => ({
                coordinate: instance.config.coordinate,
                ready: instance.ready,
                completed: instance.completed,
                pending: instance.events.size,
                lastResult: instance.lastResult,
                lastError: instance.lastError,
            })),
    });
    window.postMessage({ kind: 'entryroot.block-authoring.bind', channel: CHANNEL }, ORIGIN);
    globalThis.__entryRootFoundationHostActionRouter.observeConfiguration(
        () => workerRequest('BLOCK_AUTHORING_HELLO', {}),
        configure,
        (error) => diagnostic(error.message || 'BLOCK_AUTHORING_UNAVAILABLE'),
    );
})();
