'use strict';

function blockAuthoringWorker() {
    let port,
        handler,
        pacer,
        sequence = 0;
    const pending = new Map();
    self.onmessage = ({ ports }) => {
        if (!ports[0]) return;
        self.onmessage = null;
        port = ports[0];
        pacer = entryRootRequestPacer((message) => port.postMessage(message));
        port.onmessage = async ({ data }) => {
            if (data?.type === 'RESPONSE') {
                pacer.settle(data.requestId);
                const waiter = pending.get(data.requestId);
                if (!waiter) return;
                pending.delete(data.requestId);
                clearTimeout(waiter.timer);
                if (data.ok) waiter.resolve(data.result);
                else waiter.reject(new Error(data.code));
                return;
            }
            try {
                if (data?.type === 'INIT') {
                    let registrations = 0;
                    const api = Object.freeze({
                        onChange(callback) {
                            if (++registrations !== 1 || typeof callback !== 'function') {
                                throw new TypeError('BLOCK_AUTHORING_REGISTRATION_INVALID');
                            }
                            handler = callback;
                        },
                    });
                    new Function('EntryRootAuthoring', '"use strict";\n' + data.program)(api);
                    if (registrations !== 1) throw new Error('BLOCK_AUTHORING_REGISTRATION_MISSING');
                    port.postMessage({ type: 'READY' });
                    return;
                }
                if (data?.type !== 'CHANGE' || typeof handler !== 'function') return;

                const requestHost = (type, request) =>
                    new Promise((resolve, reject) => {
                        if (pending.size >= 64) {
                            reject(new Error('BLOCK_AUTHORING_REQUEST_BUSY'));
                            return;
                        }
                        const requestId = String(++sequence);
                        const timer = setTimeout(() => {
                            pending.delete(requestId);
                            reject(new Error('BLOCK_AUTHORING_REQUEST_TIMEOUT'));
                        }, 30000);
                        pending.set(requestId, { resolve, reject, timer });
                        pacer.send({ type, requestId, eventId: data.eventId, request });
                    });
                const result = await handler(
                    data.input,
                    Object.freeze({
                        requestFoundation: (request) => requestHost('REQUEST', request),
                        readFunctionFields: (request) => requestHost('READ_FIELDS', request),
                        readCallFields: (request) => requestHost('READ_CALL_FIELDS', request),
                    }),
                );
                const serialized = JSON.stringify(result ?? null);
                if (new TextEncoder().encode(serialized).byteLength > 65536) {
                    throw new Error('BLOCK_AUTHORING_RESULT_LIMIT');
                }
                port.postMessage({ type: 'RESULT', eventId: data.eventId, result: JSON.parse(serialized) });
            } catch (error) {
                port.postMessage({
                    type: 'ERROR',
                    eventId: data?.eventId,
                    code: String(error?.message || 'BLOCK_AUTHORING_ERROR').slice(0, 120),
                });
            }
        };
    };
}

(() => {
    let connected = false,
        port,
        box = null,
        initialized = false;
    const events = new Set();
    const requests = new Map();

    const jsonCopy = (value, limit) => {
        if (value === undefined) return { value };
        try {
            const serialized = JSON.stringify(value);
            if (serialized === undefined || new TextEncoder().encode(serialized).byteLength > limit)
                return null;
            return { value: JSON.parse(serialized) };
        } catch {
            return null;
        }
    };

    function fromWorker(data) {
        if (data?.type === 'READY' && !initialized) {
            initialized = true;
            port.postMessage({ type: 'READY' });
            return true;
        }
        if (['REQUEST', 'READ_FIELDS', 'READ_CALL_FIELDS'].includes(data?.type)) {
            const now = performance.now();
            for (const [id, at] of requests) if (now - at > 30000) requests.delete(id);
            const copy = jsonCopy(data.request, 8388608);
            if (
                typeof data.requestId !== 'string' ||
                data.requestId.length > 32 ||
                requests.has(data.requestId) ||
                requests.size >= 64 ||
                !copy ||
                !box.spend()
            )
                return false;
            if (!events.has(data.eventId)) {
                box.post({
                    type: 'RESPONSE',
                    requestId: data.requestId,
                    ok: false,
                    code: 'BLOCK_AUTHORING_CHANGE_STALE',
                });
                return true;
            }
            requests.set(data.requestId, now);
            port.postMessage({
                type: data.type,
                requestId: data.requestId,
                eventId: data.eventId,
                request: copy.value,
            });
            return true;
        }
        if (data?.type === 'RESULT' && events.has(data.eventId)) {
            const copy = jsonCopy(data.result, 65536);
            if (!copy) return false;
            events.delete(data.eventId);
            port.postMessage({ type: 'RESULT', eventId: data.eventId, result: copy.value });
            return true;
        }
        if (
            data?.type === 'ERROR' &&
            (events.delete(data.eventId) || (!initialized && data.eventId === undefined))
        ) {
            if (data.eventId === undefined) initialized = true;
            port.postMessage({
                type: 'ERROR',
                eventId: data.eventId,
                code: String(data.code || 'BLOCK_AUTHORING_ERROR').slice(0, 120),
            });
            return true;
        }
        return false;
    }

    function stopped(code) {
        for (const eventId of events) port.postMessage({ type: 'ERROR', eventId, code });
        events.clear();
    }

    window.addEventListener('message', (event) => {
        if (
            connected ||
            event.source !== parent ||
            event.origin !== 'https://playentry.org' ||
            event.data?.kind !== 'entryroot.block-authoring.connect' ||
            typeof event.data.nonce !== 'string' ||
            event.ports.length !== 1
        )
            return;
        connected = true;
        port = event.ports[0];
        port.onmessage = ({ data }) => {
            if (data?.type === 'INIT' && !box && typeof data.program === 'string') {
                box = EntryRootSandboxWorker.start(blockAuthoringWorker, {
                    onMessage: fromWorker,
                    onStop: stopped,
                });
                box.post({ type: 'INIT', program: data.program });
            } else if (data?.type === 'CHANGE' && box) {
                if (box.stopped) {
                    port.postMessage({
                        type: 'ERROR',
                        eventId: data.eventId,
                        code: 'BLOCK_AUTHORING_STOPPED',
                    });
                    return;
                }
                events.add(data.eventId);
                box.post({ type: 'CHANGE', eventId: data.eventId, input: data.input });
            } else if (data?.type === 'RESPONSE' && box && requests.delete(data.requestId)) {
                box.post({
                    type: 'RESPONSE',
                    requestId: data.requestId,
                    ok: data.ok,
                    ...(data.ok ? { result: data.result } : { code: data.code }),
                });
            }
        };
        port.start();
        port.postMessage({ type: 'CONNECTED', nonce: event.data.nonce });
    });
})();
