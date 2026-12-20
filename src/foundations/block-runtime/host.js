'use strict';

(() => {
    const CHANNEL = crypto.randomUUID();
    const SANDBOX_URL = chrome.runtime.getURL('foundations/block-runtime/sandbox.html');
    const instances = new Map();
    const calls = new Map();
    const sources = new Map();
    let approved = new Map();
    let configured = '';

    function diagnostic(code) {
        document.documentElement.dataset.entryrootBlockRuntimeCode = code;
    }

    function matches(id, base) {
        return (
            id === base ||
            (base.length === 32 &&
                id.length === 56 &&
                id.startsWith(base.slice(0, 28)) &&
                id.endsWith(base.slice(-4)) &&
                /^[0-9a-f]{24}$/.test(id.slice(28, 52)))
        );
    }

    function requestSnapshot() {
        return new Promise((resolve, reject) => {
            const port = chrome.runtime.connect({ name: 'entryroot.block-runtime' });
            const timer = setTimeout(() => {
                port.disconnect();
                reject(new Error('BLOCK_RUNTIME_HELLO_TIMEOUT'));
            }, 10000);
            port.onMessage.addListener((message) => {
                if (message?.requestId !== 'hello') return;
                clearTimeout(timer);
                port.disconnect();
                if (message.ok) resolve(message.result);
                else reject(new Error(message.code || 'BLOCK_RUNTIME_HELLO_FAILED'));
            });
            port.onDisconnect.addListener(() => {
                clearTimeout(timer);
                reject(new Error('BLOCK_RUNTIME_HELLO_DISCONNECTED'));
            });
            port.postMessage({ requestId: 'hello', type: 'BLOCK_RUNTIME_HELLO', payload: {} });
        });
    }

    function createInstance(config) {
        const frame = document.createElement('iframe');
        frame.hidden = true;
        frame.setAttribute('aria-hidden', 'true');
        frame.src = SANDBOX_URL;
        const instance = { frame, sourceDigest: config.sourceDigest, ready: false, port: null, queue: [] };
        frame.addEventListener('load', () => {
            if (instances.get(config.coordinate) !== instance) return;
            const nonce = crypto.randomUUID();
            const channel = new MessageChannel();
            instance.port?.close();
            instance.port = channel.port1;
            instance.ready = false;
            channel.port1.onmessage = ({ data }) => {
                if (instance.port !== channel.port1) return;
                if (data?.type === 'CONNECTED' && data.nonce === nonce) {
                    channel.port1.postMessage({ type: 'INIT', program: config.program });
                } else if (data?.type === 'READY') {
                    instance.ready = true;
                    for (const item of instance.queue.splice(0)) channel.port1.postMessage(item);
                    diagnostic('');
                } else if (data?.type === 'RESULT') {
                    const call = calls.get(data.callId);
                    if (call?.instance !== instance) return;
                    clearTimeout(call.timer);
                    calls.delete(data.callId);
                    window.postMessage(
                        {
                            kind: 'entryroot.block-runtime.result',
                            channel: CHANNEL,
                            callId: data.callId,
                            image: data.image,
                        },
                        'https://playentry.org',
                    );
                } else if (data?.type === 'ERROR') {
                    const call = calls.get(data.callId);
                    if (call?.instance !== instance) return;
                    clearTimeout(call.timer);
                    calls.delete(data.callId);
                    window.postMessage(
                        { kind: 'entryroot.block-runtime.result', channel: CHANNEL, callId: data.callId },
                        'https://playentry.org',
                    );
                    diagnostic(data.code || 'BLOCK_RUNTIME_ERROR');
                }
            };
            channel.port1.start();
            frame.contentWindow.postMessage({ kind: 'entryroot.block-runtime.connect', nonce }, '*', [
                channel.port2,
            ]);
        });
        document.documentElement.appendChild(frame);
        instances.set(config.coordinate, instance);
    }

    async function sourceData(url) {
        if (typeof url !== 'string' || url.length > 8388700) throw new Error('BLOCK_SOURCE_INVALID');
        if (url.startsWith('data:image/')) {
            const match =
                /^data:(image\/(?:png|jpeg|webp|gif|svg\+xml));base64,([A-Za-z0-9+/]*={0,2})(?:#.*)?$/.exec(
                    url,
                );
            if (!match || match[2].length > 8388608) throw new Error('BLOCK_SOURCE_INVALID');
            return { mediaType: match[1], base64: match[2] };
        }
        const parsed = new URL(url, location.href);
        if (url.length > 2048) throw new Error('BLOCK_SOURCE_INVALID');
        if (
            parsed.protocol !== 'https:' ||
            !['playentry.org', 'entry-cdn.pstatic.net'].includes(parsed.hostname)
        ) {
            throw new Error('BLOCK_SOURCE_HOST_INVALID');
        }
        const response = await fetch(parsed.href, {
            credentials: parsed.hostname === 'playentry.org' ? 'include' : 'omit',
        });
        if (!response.ok || Number(response.headers.get('content-length')) > 6291456) {
            throw new Error('BLOCK_SOURCE_FETCH_FAILED');
        }
        const blob = await response.blob();
        if (
            blob.size > 6291456 ||
            !['image/png', 'image/jpeg', 'image/webp', 'image/gif', 'image/svg+xml'].includes(blob.type)
        ) {
            throw new Error('BLOCK_SOURCE_TYPE_INVALID');
        }
        const base64 = await new Promise((resolve, reject) => {
            const reader = new FileReader();
            reader.onload = () => resolve(String(reader.result).split(',')[1]);
            reader.onerror = reject;
            reader.readAsDataURL(blob);
        });
        return { mediaType: blob.type, base64 };
    }

    function cachedSource(url) {
        if (sources.has(url)) return sources.get(url);
        if (sources.size >= 8) sources.delete(sources.keys().next().value);
        const task = sourceData(url).catch((error) => {
            if (sources.get(url) === task) sources.delete(url);
            throw error;
        });
        sources.set(url, task);
        return task;
    }

    window.addEventListener('message', async (event) => {
        if (
            event.source !== window ||
            event.origin !== 'https://playentry.org' ||
            event.data?.kind !== 'entryroot.block-runtime.invoke' ||
            event.data.channel !== CHANNEL
        )
            return;
        const request = event.data;
        if (
            typeof request.callId !== 'string' ||
            calls.has(request.callId) ||
            !Array.isArray(request.values) ||
            request.values.length > 16 ||
            calls.size >= 64
        )
            return;
        const config = [...approved.values()].find((item) =>
            item.bindings.some((binding) => matches(request.functionId, binding.functionId)),
        );
        const instance = config && instances.get(config.coordinate);
        if (!instance) return;
        const timer = setTimeout(() => {
            calls.delete(request.callId);
            diagnostic('BLOCK_RUNTIME_TIMEOUT');
            window.postMessage(
                { kind: 'entryroot.block-runtime.result', channel: CHANNEL, callId: request.callId },
                'https://playentry.org',
            );
        }, 10000);
        const call = { instance, timer };
        calls.set(request.callId, call);
        try {
            const source = await cachedSource(request.source);
            const packet = {
                type: 'INVOKE',
                callId: request.callId,
                input: {
                    values: request.values,
                    source: {
                        ...source,
                        width: request.width,
                        height: request.height,
                    },
                },
            };
            if (calls.get(request.callId) !== call) return;
            if (instance.ready) instance.port.postMessage(packet);
            else instance.queue.push(packet);
        } catch (error) {
            if (calls.get(request.callId) !== call) return;
            clearTimeout(timer);
            calls.delete(request.callId);
            window.postMessage(
                { kind: 'entryroot.block-runtime.result', channel: CHANNEL, callId: request.callId },
                'https://playentry.org',
            );
            diagnostic(error.message || 'BLOCK_RUNTIME_SOURCE_ERROR');
        }
    });

    function dispose(coordinate, instance) {
        instances.delete(coordinate);
        instance.queue.length = 0;
        instance.port?.close();
        instance.port = null;
        instance.frame.remove();
        for (const [callId, call] of calls) {
            if (call.instance !== instance) continue;
            clearTimeout(call.timer);
            calls.delete(callId);
            window.postMessage(
                { kind: 'entryroot.block-runtime.result', channel: CHANNEL, callId },
                'https://playentry.org',
            );
        }
    }

    function configure(snapshot) {
        if (snapshot?.schema !== 'entryroot.block-runtime/1' || !Array.isArray(snapshot.active)) {
            throw new Error('BLOCK_RUNTIME_SNAPSHOT_INVALID');
        }
        const next = new Map(snapshot.active.map((item) => [item.coordinate, item]));
        const signature = JSON.stringify(
            snapshot.active.map((item) => [item.coordinate, item.sourceDigest, item.bindings]),
        );
        if (signature === configured) return;
        configured = '';
        for (const [coordinate, instance] of instances) {
            const replacement = next.get(coordinate);
            if (!replacement || replacement.sourceDigest !== instance.sourceDigest)
                dispose(coordinate, instance);
        }
        for (const config of snapshot.active) if (!instances.has(config.coordinate)) createInstance(config);
        approved = next;
        window.postMessage(
            {
                kind: 'entryroot.block-runtime.configure',
                channel: CHANNEL,
                bindings: snapshot.active.flatMap((item) =>
                    item.bindings.map((binding) => ({
                        coordinate: item.coordinate,
                        functionId: binding.functionId,
                    })),
                ),
            },
            'https://playentry.org',
        );
        configured = signature;
    }

    window.postMessage({ kind: 'entryroot.block-runtime.bind', channel: CHANNEL }, 'https://playentry.org');
    globalThis.__entryRootFoundationHostActionRouter.observeConfiguration(
        requestSnapshot,
        configure,
        (error) => diagnostic(error.message || 'BLOCK_RUNTIME_UNAVAILABLE'),
    );
})();
