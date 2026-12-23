'use strict';

const entryRootEditorStart = new Promise((resolve) => {
    const port = chrome.runtime.connect({ name: 'entryroot.start' });
    port.onMessage.addListener((reply) => {
        resolve(reply?.mode);
        port.disconnect();
    });
    port.onDisconnect.addListener(() => {
        void chrome.runtime.lastError;
        resolve();
    });
});
