'use strict';

(() => {
    const ENTRY_ORIGIN = 'https://playentry.org';
    const FOUNDATION_ID = 'org.entryroot.foundation.asset-document';
    const ROUTER = globalThis.__entryRootFoundationHostActionRouter;
    const CHANNEL = crypto.randomUUID();
    const pending = new Map();
    let nextRequestId = 0;

    function fail(code) {
        const error = new Error(code);
        error.code = code;
        throw error;
    }

    if (!ROUTER || typeof ROUTER.register !== 'function') {
        fail('FOUNDATION_HOST_ROUTER_UNAVAILABLE');
    }

    function requestMain(operation, context) {
        const requestId = String(++nextRequestId);
        return new Promise((resolve, reject) => {
            const timeoutMs = ['save', 'read', 'readBlob'].includes(operation?.operation) ? 300000 : 10000;
            const timer = setTimeout(() => {
                pending.delete(requestId);
                reject(
                    Object.assign(new Error('ASSET_DOCUMENT_ENTRY_TIMEOUT'), {
                        code: 'ASSET_DOCUMENT_ENTRY_TIMEOUT',
                    }),
                );
            }, timeoutMs);
            pending.set(requestId, { resolve, reject, timer });
            window.postMessage(
                {
                    kind: 'entryroot.asset-document.request',
                    channel: CHANNEL,
                    requestId,
                    operation,
                    context: {
                        objectId: context?.entry?.objectId ?? null,
                        sceneId: context?.entry?.sceneId ?? null,
                        pictureId: context?.entry?.pictureId ?? null,
                    },
                },
                ENTRY_ORIGIN,
            );
        });
    }

    window.addEventListener('message', (event) => {
        const message = event.data;
        if (
            event.source !== window ||
            event.origin !== ENTRY_ORIGIN ||
            !message ||
            typeof message !== 'object' ||
            Array.isArray(message) ||
            message.kind !== 'entryroot.asset-document.response' ||
            message.channel !== CHANNEL ||
            typeof message.requestId !== 'string'
        )
            return;
        const waiter = pending.get(message.requestId);
        if (!waiter) return;
        pending.delete(message.requestId);
        clearTimeout(waiter.timer);
        if (message.ok === true) waiter.resolve(message.result);
        else
            waiter.reject(
                Object.assign(new Error(message.code || 'ASSET_DOCUMENT_ENTRY_FAILED'), {
                    code: message.code || 'ASSET_DOCUMENT_ENTRY_FAILED',
                }),
            );
    });

    ROUTER.register(
        FOUNDATION_ID,
        async (operation, context) => {
            if (['publish', 'save'].includes(operation?.operation) && context?.userInitiated !== true) {
                fail('ASSET_DOCUMENT_USER_ACTION_REQUIRED');
            }
            if (
                !context?.entry ||
                typeof context.entry !== 'object' ||
                typeof context.entry.objectId !== 'string' ||
                !context.entry.objectId
            ) {
                fail('ASSET_DOCUMENT_OBJECT_REQUIRED');
            }
            return requestMain(operation, context);
        },
        { mutates: (operation) => ['publish', 'save'].includes(operation?.operation) },
    );

    window.postMessage(
        {
            kind: 'entryroot.asset-document.bind',
            channel: CHANNEL,
        },
        ENTRY_ORIGIN,
    );
})();
