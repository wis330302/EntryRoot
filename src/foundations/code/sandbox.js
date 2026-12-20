'use strict';

function pluginWorker() {
    self.onmessage = ({ ports }) => {
        self.onmessage = null;
        const port = ports[0];
        const send = port.postMessage.bind(port);
        port.onmessage = async ({ data }) => {
            port.onmessage = null;
            try {
                let prefix = null;
                const api = Object.create(null);
                if (data.capabilities.includes('editor.tab')) {
                    api.setTabPrefix = (value) => {
                        if (typeof value !== 'string' || value.length > 48)
                            throw new TypeError('CODE_PREFIX');
                        prefix = value;
                    };
                }
                if (data.capabilities.includes('project.summary')) api.summary = Object.freeze(data.summary);
                await new Function('EntryRoot', '"use strict";\n' + data.program)(Object.freeze(api));
                send({ type: 'DONE', prefix });
            } catch {
                send({ type: 'ERROR' });
            }
        };
    };
}

(() => {
    function start(event) {
        if (
            event.source !== parent ||
            !event.origin.startsWith('chrome-extension://') ||
            event.data !== 'entryroot.code.start/2' ||
            event.ports.length !== 1
        )
            return;
        window.removeEventListener('message', start);
        const port = event.ports[0];
        let box,
            timer,
            finished = false;
        function finish(result) {
            if (finished) return;
            finished = true;
            clearTimeout(timer);
            box?.stop('CODE_DONE');
            port.postMessage(result);
            port.close();
        }
        const failed = () => finish({ type: 'ERROR' });
        port.onmessage = ({ data }) => {
            port.onmessage = null;
            if (typeof data?.program !== 'string' || !Array.isArray(data.capabilities)) return failed();

            timer = setTimeout(failed, 2000);
            box = EntryRootSandboxWorker.start(pluginWorker, {
                onMessage(result) {
                    if (result?.type !== 'DONE') return false;
                    const prefix = result.prefix;
                    if (
                        prefix !== null &&
                        (!data.capabilities.includes('editor.tab') ||
                            typeof prefix !== 'string' ||
                            prefix.length > 48)
                    )
                        return false;
                    finish({ type: 'DONE', prefix });
                    return true;
                },
                onStop: failed,
            });
            box.post(data);
        };
        port.postMessage({ type: 'READY' });
    }
    window.addEventListener('message', start);
})();
