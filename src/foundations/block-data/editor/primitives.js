'use strict';

globalThis[Symbol.for('entryroot.block-data.editor/1')].define?.('primitives', () => {
    const artifactCompilerOwner = globalThis[Symbol.for('entryroot.artifact-compiler/1')];
    const JSON = artifactCompilerOwner?.ownJSON ?? globalThis.JSON;
    const withNativeStringify =
        typeof artifactCompilerOwner?.withNativeStringify === 'function'
            ? artifactCompilerOwner.withNativeStringify
            : (run) => run();

    const codeText = (code) => withNativeStringify(() => code.stringify());
    const objectJSON = (object) => withNativeStringify(() => object.toJSON(true));
    const has = (value, key) => Object.prototype.hasOwnProperty.call(value, key);

    const inputCarrierKind = (input) => (input?.kind === 'boolean' ? 'boolean' : 'string');
    const inputWidgetKind = (input) =>
        ['object', 'choice'].includes(input?.kind) ? input.kind : input?.widget;
    const exactKeys = (value, keys) =>
        Boolean(
            value &&
            typeof value === 'object' &&
            !Array.isArray(value) &&
            Object.keys(value).length === keys.length &&
            keys.every((key) => has(value, key)),
        );
    const canonical = (value) => {
        if (value === null || typeof value === 'boolean' || typeof value === 'string') {
            return JSON.stringify(value);
        }
        if (typeof value === 'number' && Number.isFinite(value)) return JSON.stringify(value);
        if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`;
        if (!value || typeof value !== 'object') throw new Error('PROJECT_VALUE_UNSUPPORTED');
        return `{${Object.keys(value)
            .sort()
            .map((key) => `${JSON.stringify(key)}:${canonical(value[key])}`)
            .join(',')}}`;
    };
    const digest = async (text) => {
        const bytes = new TextEncoder().encode(text);
        const result = await crypto.subtle.digest('SHA-256', bytes);
        return [...new Uint8Array(result)].map((item) => item.toString(16).padStart(2, '0')).join('');
    };
    const jsonClone = (value) => JSON.parse(JSON.stringify(value));
    const boundedTitle = () =>
        String(document.title || '현재 Entry 작품')
            .replace(/[\u0000-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/gu, ' ')
            .slice(0, 160) || '현재 Entry 작품';

    return {
        artifactCompilerOwner,
        JSON,
        withNativeStringify,
        codeText,
        objectJSON,
        has,
        inputCarrierKind,
        inputWidgetKind,
        exactKeys,
        canonical,
        digest,
        jsonClone,
        boundedTitle,
    };
});
