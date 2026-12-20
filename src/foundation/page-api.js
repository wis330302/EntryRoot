(() => {
    'use strict';

    if (globalThis.EntryRoot) return;
    const PREFIX = 'entryroot.';
    const get = (name) => globalThis[Symbol.for(PREFIX + name)];
    const list = () =>
        Object.getOwnPropertySymbols(globalThis)
            .map((symbol) => Symbol.keyFor(symbol))
            .filter((key) => typeof key === 'string' && key.startsWith(PREFIX))
            .map((key) => key.slice(PREFIX.length))
            .sort();
    // 기반 모듈은 서로 다른 시점에 초기화될 수 있다. 이 신호는 작품 로드 완료를 뜻하지 않는다.
    const whenReady = (name, timeoutMs = 10000) =>
        new Promise((resolve, reject) => {
            const started = Date.now();
            const poll = () => {
                const value = get(name);
                if (value !== undefined) return resolve(value);
                if (Date.now() - started > timeoutMs)
                    return reject(new Error('ENTRYROOT_API_TIMEOUT:' + name));
                setTimeout(poll, 50);
            };
            poll();
        });
    Object.defineProperty(globalThis, 'EntryRoot', {
        value: Object.freeze({ apiVersion: 1, get, list, whenReady }),
        enumerable: false,
    });
})();
