'use strict';

(() => {
    const ORIGIN = 'https://playentry.org';
    let channel = null;
    let entry = null;
    let bindings = new Map();
    const pending = new Map();
    const marker = Symbol('entryroot.block-runtime.wrapper');

    function bindingFor(id) {
        if (bindings.has(id)) return bindings.get(id);

        for (const [base, binding] of bindings) {
            if (
                base.length === 32 &&
                id.length === 56 &&
                id.startsWith(base.slice(0, 28)) &&
                id.endsWith(base.slice(-4)) &&
                /^[0-9a-f]{24}$/.test(id.slice(28, 52))
            )
                return binding;
        }
        return null;
    }

    function wrap(id) {
        const schema = entry?.block?.[`func_${id}`];
        if (!schema || typeof schema.func !== 'function' || schema.func[marker]) return;
        const original = schema.func;
        const wrapped = function (entity, script) {
            if (
                !this.initiated &&
                channel &&
                entry.engine?.isState?.('run') &&
                bindingFor(id) &&
                entity?.setImage
            ) {
                const callId = crypto.randomUUID();
                const picture = entity.parent?.selectedPicture || entity.picture;
                pending.set(callId, { entity, time: Date.now() });
                window.postMessage(
                    {
                        kind: 'entryroot.block-runtime.invoke',
                        channel,
                        callId,
                        functionId: id,
                        values: Array.isArray(this.values)
                            ? this.values.map((value) => String(value ?? '')).slice(0, 16)
                            : [],
                        source: typeof picture?.fileurl === 'string' ? picture.fileurl : '',
                        width: Math.max(1, Math.round(Number(picture?.dimension?.width) || 1)),
                        height: Math.max(1, Math.round(Number(picture?.dimension?.height) || 1)),
                    },
                    ORIGIN,
                );
                if (pending.size > 64) pending.delete(pending.keys().next().value);
            }
            return Reflect.apply(original, this, [entity, script]);
        };
        Object.defineProperty(wrapped, marker, { value: true });
        schema.func = wrapped;
    }

    function install() {
        const current = globalThis.Entry;
        if (!current?.Func?._generateFunctionSchema || !current.block) return false;
        if (entry === current) return true;
        entry = current;
        const original = current.Func._generateFunctionSchema;
        current.Func._generateFunctionSchema = function (id, ...args) {
            const result = Reflect.apply(original, this, [id, ...args]);
            if (bindingFor(String(id))) wrap(String(id));
            return result;
        };
        for (const id of bindings.keys()) wrap(id);
        return true;
    }

    window.addEventListener('message', (event) => {
        if (event.source !== window || event.origin !== ORIGIN) return;
        const message = event.data;
        if (
            message?.kind === 'entryroot.block-runtime.bind' &&
            typeof message.channel === 'string' &&
            !channel
        ) {
            channel = message.channel;
            return;
        }
        if (!channel || message?.channel !== channel) return;
        if (message.kind === 'entryroot.block-runtime.configure') {
            if (!Array.isArray(message.bindings) || message.bindings.length > 128) return;
            const next = new Map();
            for (const item of message.bindings) {
                if (
                    !/^ers0[0-9a-f]{24}[0-9a-z]{4}$/.test(item?.functionId || '') ||
                    typeof item?.coordinate !== 'string'
                )
                    return;
                next.set(item.functionId, item.coordinate);
            }
            bindings = next;
            if (install()) for (const id of bindings.keys()) wrap(id);
            return;
        }
        if (message.kind === 'entryroot.block-runtime.result') {
            const item = pending.get(message.callId);
            pending.delete(message.callId);
            if (!item || Date.now() - item.time > 10000 || !globalThis.Entry?.engine?.isState?.('run'))
                return;
            const image = message.image;
            if (
                !image ||
                !['image/png', 'image/svg+xml'].includes(image.mediaType) ||
                typeof image.base64 !== 'string' ||
                image.base64.length > 8388608 ||
                !/^[A-Za-z0-9+/]*={0,2}$/.test(image.base64) ||
                !Number.isInteger(image.width) ||
                image.width < 1 ||
                image.width > 4096 ||
                !Number.isInteger(image.height) ||
                image.height < 1 ||
                image.height > 4096
            )
                return;
            const url = `data:${image.mediaType};base64,${image.base64}`;
            item.entity.setImage({
                ...item.entity.picture,
                id: message.callId,
                fileurl: url,
                thumbUrl: url,
                imageType: image.mediaType === 'image/png' ? 'png' : 'svg',
                dimension: { width: image.width, height: image.height },
            });
        }
    });

    const timer = setInterval(() => {
        if (install()) clearInterval(timer);
    }, 100);
})();
