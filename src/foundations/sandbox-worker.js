'use strict';

function entryRootRequestPacer(post, { rate = 150, burst = 50, limit = 64, holdMs = 35000 } = {}) {
    let tokens = burst;
    let last = performance.now();
    let timer = 0;
    const waiting = [];
    const active = new Map();
    const pump = () => {
        timer = 0;
        const now = performance.now();
        tokens = Math.min(burst, tokens + ((now - last) * rate) / 1000);
        last = now;
        for (const [key, at] of active) if (now - at > holdMs) active.delete(key);
        while (waiting.length && tokens >= 1 && active.size < limit) {
            const message = waiting.shift();
            tokens -= 1;
            active.set(message.requestId, now);
            post(message);
        }
        if (waiting.length && !timer) {
            timer = setTimeout(pump, tokens < 1 ? Math.ceil(((1 - tokens) * 1000) / rate) : 1000);
        }
    };
    return Object.freeze({
        send(message) {
            waiting.push(message);
            pump();
        },
        settle(requestId) {
            if (active.delete(requestId)) pump();
        },
    });
}

globalThis.EntryRootSandboxWorker = Object.freeze({
    start(workerMain, { onMessage, onStop, helpers = [], rate = 200, burst = 100 }) {
        const prelude = "'use strict';\ntry { delete self.Worker; delete self.SharedWorker; } catch {}\n";
        const bytes = new TextEncoder().encode(
            `${prelude}${[entryRootRequestPacer, ...helpers].map(String).join('\n')}\n(${workerMain})();`,
        );
        let binary = '';
        for (const byte of bytes) binary += String.fromCharCode(byte);
        const pipe = new MessageChannel();
        let worker = null;
        let stopped = false;
        let tokens = burst;
        let last = performance.now();
        const stop = (code) => {
            if (stopped) return;
            stopped = true;
            worker?.terminate();
            pipe.port1.close();
            onStop(code);
        };
        const box = Object.freeze({
            post(message) {
                if (!stopped) pipe.port1.postMessage(message);
            },
            spend() {
                const now = performance.now();
                tokens = Math.min(burst, tokens + ((now - last) * rate) / 1000);
                last = now;
                if (tokens < 1) {
                    stop('SANDBOX_MESSAGE_BUDGET');
                    return false;
                }
                tokens -= 1;
                return true;
            },
            stop,
            get stopped() {
                return stopped;
            },
        });
        pipe.port1.onmessage = ({ data }) => {
            if (stopped) return;
            let accepted = false;
            try {
                accepted = onMessage(data) === true;
            } catch {
                accepted = false;
            }
            if (!accepted) stop('SANDBOX_MESSAGE_INVALID');
        };
        pipe.port1.onmessageerror = () => stop('SANDBOX_MESSAGE_INVALID');
        try {
            worker = new Worker(`data:text/javascript;base64,${btoa(binary)}`);
        } catch {
            queueMicrotask(() => stop('SANDBOX_WORKER_UNAVAILABLE'));
            return box;
        }
        worker.postMessage(null, [pipe.port2]);
        return box;
    },
});
