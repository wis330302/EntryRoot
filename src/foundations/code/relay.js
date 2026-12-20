'use strict';

(() => {
    function connect(event) {
        if (
            event.source !== parent ||
            event.origin !== 'https://playentry.org' ||
            event.data !== 'entryroot.code.connect/2' ||
            event.ports.length !== 1
        )
            return;
        window.removeEventListener('message', connect);
        document
            .getElementById('sandbox')
            .contentWindow.postMessage('entryroot.code.start/2', '*', [event.ports[0]]);
    }
    window.addEventListener('message', connect);
})();
