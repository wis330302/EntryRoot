'use strict';

function blockRuntimeWorker() {
    let handler = null;
    self.onmessage = ({ ports }) => {
        const port = ports[0];
        if (!port) return;
        self.onmessage = null;
        port.onmessage = async ({ data }) => {
            try {
                if (data?.type === 'INIT' && !handler && typeof data.program === 'string') {
                    let registrations = 0;
                    const api = Object.freeze({
                        register(value) {
                            if (++registrations !== 1 || typeof value !== 'function') {
                                throw new TypeError('BLOCK_RUNTIME_REGISTRATION_INVALID');
                            }
                            handler = value;
                        },
                    });
                    new Function('EntryRootBlock', `"use strict";\n${data.program}`)(api);
                    if (registrations !== 1) throw new Error('BLOCK_RUNTIME_REGISTRATION_MISSING');
                    port.postMessage({ type: 'READY' });
                } else if (data?.type === 'INVOKE' && handler) {
                    port.postMessage({
                        type: 'RESULT',
                        callId: data.callId,
                        image: await handler(data.input),
                    });
                }
            } catch (error) {
                port.postMessage({
                    type: 'ERROR',
                    callId: data?.callId,
                    code: String(error?.message || 'BLOCK_RUNTIME_ERROR').slice(0, 120),
                });
            }
        };
    };
}

(() => {
    let port = null;
    let box = null;
    let initialized = false;
    const calls = new Set();
    const exact = (value, keys) =>
        value &&
        typeof value === 'object' &&
        !Array.isArray(value) &&
        Object.keys(value).sort().join(',') === keys.sort().join(',');
    const validImage = (image) =>
        exact(image, ['mediaType', 'base64', 'width', 'height']) &&
        ['image/png', 'image/svg+xml'].includes(image.mediaType) &&
        typeof image.base64 === 'string' &&
        image.base64.length <= 8388608 &&
        /^[A-Za-z0-9+/]*={0,2}$/.test(image.base64) &&
        Number.isInteger(image.width) &&
        image.width >= 1 &&
        image.width <= 4096 &&
        Number.isInteger(image.height) &&
        image.height >= 1 &&
        image.height <= 4096;

    function fromWorker(data) {
        if (data?.type === 'READY' && !initialized) {
            initialized = true;
            port.postMessage({ type: 'READY' });
            return true;
        }
        if (data?.type === 'RESULT' && calls.delete(data.callId)) {
            port.postMessage(
                validImage(data.image)
                    ? { type: 'RESULT', callId: data.callId, image: data.image }
                    : { type: 'ERROR', callId: data.callId, code: 'BLOCK_RUNTIME_RESULT_INVALID' },
            );
            return true;
        }
        if (
            data?.type === 'ERROR' &&
            (calls.delete(data.callId) || (!initialized && data.callId === undefined))
        ) {
            if (data.callId === undefined) initialized = true;
            port.postMessage({
                type: 'ERROR',
                callId: data.callId,
                code: String(data.code || 'BLOCK_RUNTIME_ERROR').slice(0, 120),
            });
            return true;
        }
        return false;
    }

    function stopped(code) {
        for (const callId of calls) port.postMessage({ type: 'ERROR', callId, code });
        calls.clear();
    }

    window.addEventListener('message', (event) => {
        if (
            port ||
            event.source !== parent ||
            event.origin !== 'https://playentry.org' ||
            event.data?.kind !== 'entryroot.block-runtime.connect' ||
            typeof event.data.nonce !== 'string' ||
            event.ports.length !== 1
        )
            return;
        port = event.ports[0];
        port.onmessage = ({ data }) => {
            if (data?.type === 'INIT' && !box && typeof data.program === 'string') {
                box = EntryRootSandboxWorker.start(blockRuntimeWorker, {
                    onMessage: fromWorker,
                    onStop: stopped,
                });
                box.post({ type: 'INIT', program: data.program });
            } else if (data?.type === 'INVOKE' && box && initialized) {
                if (box.stopped) {
                    port.postMessage({ type: 'ERROR', callId: data.callId, code: 'BLOCK_RUNTIME_STOPPED' });
                    return;
                }
                calls.add(data.callId);
                box.post({ type: 'INVOKE', callId: data.callId, input: data.input });
            }
        };
        port.start();
        port.postMessage({ type: 'CONNECTED', nonce: event.data.nonce });
    });
})();
