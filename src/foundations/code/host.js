'use strict';

(() => {
    const url = chrome.runtime.getURL('foundations/code/relay.html');
    const origin = new URL(url).origin;
    const pending = [];
    const jobs = new Map();
    const labels = new Map();
    let active = 0;
    let previous = '';

    function render() {
        const text = document.title;
        const base = previous && text.startsWith(previous) ? text.slice(previous.length) : text;
        previous = [...labels.keys()]
            .sort()
            .map((id) => labels.get(id))
            .filter(Boolean)
            .join(' ');
        if (previous) previous += ' ';
        if (text !== previous + base) document.title = previous + base;
    }

    function cancel(id) {
        const task = jobs.get(id);
        jobs.delete(id);
        task?.close?.();
        if (labels.delete(id)) render();
    }

    // 파일마다 별도 실행 환경과 통신 포트를 만들고 완료 또는 취소 시 함께 닫는다.
    function evaluate(task) {
        return new Promise((resolve) => {
            const { job } = task;
            const frame = document.createElement('iframe');
            frame.hidden = true;
            frame.setAttribute('aria-hidden', 'true');
            const pipe = new MessageChannel();
            let started = false;
            const timer = setTimeout(() => task.close(), 6000);
            task.close = (result) => {
                clearTimeout(timer);
                pipe.port1.close();
                frame.remove();
                task.close = null;
                resolve(result);
            };
            pipe.port1.onmessage = ({ data }) => {
                if (!started && data?.type === 'READY') {
                    started = true;
                    pipe.port1.postMessage({
                        program: job.program,
                        capabilities: job.capabilities,
                        summary: job.summary,
                    });
                    return;
                }
                const valid =
                    started &&
                    data?.type === 'DONE' &&
                    job.capabilities.includes('editor.tab') &&
                    typeof data.prefix === 'string' &&
                    data.prefix.length <= 48 &&
                    !/[\u0000-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/u.test(data.prefix);
                task.close(valid ? data.prefix.trim() : null);
            };
            frame.addEventListener(
                'load',
                () => {
                    if (!task.close) return;
                    frame.contentWindow.postMessage('entryroot.code.connect/2', origin, [pipe.port2]);
                },
                { once: true },
            );
            frame.src = url;
            document.documentElement.appendChild(frame);
        });
    }

    async function run(task) {
        const { job, id, verify } = task;
        try {
            const prefix = await evaluate(task);
            if (!prefix || jobs.get(id) !== task) return;

            const reply = await verify(job);
            if (reply?.active !== true || jobs.get(id) !== task) return;
            labels.set(id, prefix);
            render();
        } finally {
            task.close?.();
            if (jobs.get(id) === task) jobs.delete(id);
            active--;
            schedule();
        }
    }

    function schedule() {
        while (pending.length && active < 2) {
            const task = pending.shift();
            if (jobs.get(task.id) !== task) continue;
            active++;
            void run(task).catch(() => {});
        }
    }

    globalThis.__entryRootIsolatedCode = Object.freeze({
        run(job, verify) {
            if (
                typeof job?.coordinate !== 'string' ||
                !Array.isArray(job.capabilities) ||
                typeof job.program !== 'string' ||
                !location.pathname.startsWith('/ws/')
            )
                return;
            const id = job.coordinate.split('@')[0];
            cancel(id);
            const task = { id, job, verify };
            jobs.set(id, task);
            pending.push(task);
            schedule();
        },
    });
    chrome.runtime.onMessage.addListener((message, sender) => {
        if (sender.id !== chrome.runtime.id) return;
        if (
            message?.kind === 'entryroot/editor-labels' &&
            location.pathname.startsWith('/ws/') &&
            Array.isArray(message.labels) &&
            message.labels.every(
                (item) =>
                    typeof item === 'string' &&
                    item.length <= 48 &&
                    !/[<>\u0000-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/u.test(item),
            )
        ) {
            const prefix = message.labels.join(' ');
            if (prefix) labels.set('@data', prefix);
            else if (!labels.delete('@data')) return;
            render();
        } else if (message?.kind === 'entryroot/code-invalidated') {
            cancel(message.packageId);
        }
    });
    window.addEventListener('pagehide', () => {
        pending.length = 0;
        for (const id of [...jobs.keys(), ...labels.keys()]) cancel(id);
    });
})();
