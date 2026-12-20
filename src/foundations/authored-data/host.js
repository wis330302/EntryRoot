'use strict';

(() => {
    const origin = 'https://playentry.org';
    const channel = crypto.randomUUID();
    const pending = new Map();
    const prefix = 'entryroot.authored-data.';
    window.addEventListener('message', (event) => {
        const message = event.data;
        if (
            event.source !== window ||
            event.origin !== origin ||
            message?.kind !== `${prefix}response` ||
            message.channel !== channel
        )
            return;
        const waiter = pending.get(message.requestId);
        if (!waiter) return;
        pending.delete(message.requestId);
        clearTimeout(waiter.timer);
        if (message.ok) waiter.resolve(message.result);
        else waiter.reject(new Error(message.code || 'AUTHORED_DATA_ENTRY_FAILED'));
    });
    globalThis.__entryRootFoundationHostActionRouter.register(
        'org.entryroot.foundation.authored-data',
        (operation, context) => {
            if (['create', 'replace'].includes(operation.operation) && context?.userInitiated !== true) {
                return Promise.reject(new Error('AUTHORED_DATA_USER_ACTION_REQUIRED'));
            }
            const requestId = crypto.randomUUID();
            return new Promise((resolve, reject) => {
                const timer = setTimeout(() => {
                    pending.delete(requestId);
                    reject(new Error('AUTHORED_DATA_ENTRY_TIMEOUT'));
                }, 10000);
                pending.set(requestId, { resolve, reject, timer });
                window.postMessage(
                    {
                        kind: `${prefix}request`,
                        channel,
                        requestId,
                        operation,
                        context: { objectId: context?.entry?.objectId, sceneId: context?.entry?.sceneId },
                    },
                    origin,
                );
            });
        },
        { mutates: (operation) => ['create', 'replace'].includes(operation?.operation) },
    );
    window.postMessage({ kind: `${prefix}bind`, channel }, origin);
})();
