'use strict';

const decoder = new TextDecoder('utf-8', { fatal: true });
const LOCAL_ID = /^[a-z][a-z0-9_-]{0,63}$/;
const OFFICIAL_ASSET = /^official\/[a-z0-9][a-z0-9._/-]*\.svg$/;
const PRESENTATION_LANGUAGES = Object.freeze(['ko', 'en', 'jp', 'vn']);

export const NEUTRAL_ICON_ASSETS = Object.freeze({
    normal: 'entry/plugin-package.svg',
    selected: 'entry/plugin-package-on.svg',
    block: 'entry/plugin-package-on.svg',
});

function exact(value, keys) {
    return Boolean(
        value &&
        typeof value === 'object' &&
        !Array.isArray(value) &&
        Object.keys(value).length === keys.length &&
        keys.every((key) => Object.hasOwn(value, key)),
    );
}

function exactOptional(value, required, optional) {
    return Boolean(
        value &&
        typeof value === 'object' &&
        !Array.isArray(value) &&
        required.every((key) => Object.hasOwn(value, key)) &&
        Object.keys(value).every((key) => required.includes(key) || optional.includes(key)),
    );
}

function localizedText(value, template = false) {
    if (!exactOptional(value, ['ko', 'en'], ['jp', 'vn'])) return false;
    return Object.entries(value).every(
        ([language, text]) =>
            PRESENTATION_LANGUAGES.includes(language) &&
            typeof text === 'string' &&
            [...text].length >= 1 &&
            [...text].length <= 128 &&
            !/[\u0000-\u001f\u007f]/.test(text) &&
            (!template ||
                (() => {
                    const fields = [...text.matchAll(/%([1-9]\d*)/g)].map((match) => Number(match[1]));
                    return (
                        fields.length >= 1 && fields.length <= 32 && new Set(fields).size === fields.length
                    );
                })()),
    );
}

function frozen(value) {
    if (value && typeof value === 'object' && !Object.isFrozen(value)) {
        Object.freeze(value);
        for (const item of Object.values(value)) frozen(item);
    }
    return value;
}

function bytesOf(input) {
    if (input instanceof Uint8Array) return input;
    if (input instanceof ArrayBuffer) return new Uint8Array(input);
    if (ArrayBuffer.isView(input)) {
        return new Uint8Array(input.buffer, input.byteOffset, input.byteLength);
    }
    throw new TypeError('PRESENTATION_BYTES_REQUIRED');
}

export function validateFunctionChoices(functionChoices) {
    if (!Array.isArray(functionChoices) || functionChoices.length > 64) {
        throw new TypeError('PRESENTATION_FUNCTION_CHOICE_INVALID');
    }
    const choiceFunctions = new Set();
    for (const item of functionChoices) {
        if (
            !exact(item, ['representative', 'template', 'options']) ||
            !LOCAL_ID.test(item.representative) ||
            !localizedText(item.template, true) ||
            !Array.isArray(item.options) ||
            item.options.length < 2 ||
            item.options.length > 16
        ) {
            throw new TypeError('PRESENTATION_FUNCTION_CHOICE_INVALID');
        }
        const optionFunctions = new Set();
        for (const option of item.options) {
            if (
                !exact(option, ['function', 'labels']) ||
                !LOCAL_ID.test(option.function) ||
                !localizedText(option.labels) ||
                optionFunctions.has(option.function) ||
                choiceFunctions.has(option.function)
            ) {
                throw new TypeError('PRESENTATION_FUNCTION_CHOICE_INVALID');
            }
            optionFunctions.add(option.function);
            choiceFunctions.add(option.function);
        }
        if (!optionFunctions.has(item.representative)) {
            throw new TypeError('PRESENTATION_FUNCTION_CHOICE_INVALID');
        }
    }
    return functionChoices;
}

export function parseOfficialPresentation(input, sourceDigest) {
    let document;
    try {
        document = JSON.parse(decoder.decode(bytesOf(input)));
    } catch {
        throw new TypeError('OFFICIAL_PRESENTATION_INVALID');
    }
    if (
        !exactOptional(
            document,
            ['schema', 'sourceDigest', 'categories'],
            ['inputWidgets', 'functionChoices', 'flowChoices', 'nameCollections', 'palette'],
        ) ||
        document.schema !== 'entryroot.package-presentation/1' ||
        document.sourceDigest !== sourceDigest ||
        !Array.isArray(document.categories) ||
        !document.categories.length ||
        document.categories.length > 128
    ) {
        throw new TypeError('OFFICIAL_PRESENTATION_INVALID');
    }
    const ids = new Set();
    for (const category of document.categories) {
        if (
            !exact(category, ['id', 'icons']) ||
            !LOCAL_ID.test(category.id) ||
            ids.has(category.id) ||
            !exact(category.icons, ['normal', 'selected', 'block']) ||
            Object.values(category.icons).some(
                (asset) => typeof asset !== 'string' || !OFFICIAL_ASSET.test(asset) || asset.includes('/../'),
            )
        ) {
            throw new TypeError('OFFICIAL_PRESENTATION_INVALID');
        }
        ids.add(category.id);
    }
    const inputWidgets = document.inputWidgets || [];
    if (!Array.isArray(inputWidgets) || inputWidgets.length > 256) {
        throw new TypeError('OFFICIAL_PRESENTATION_INVALID');
    }
    const nameCollections = document.nameCollections || [];
    const nameCollectionIds = new Set();
    if (!Array.isArray(nameCollections) || nameCollections.length > 16) {
        throw new TypeError('OFFICIAL_PRESENTATION_INVALID');
    }
    const validName = (value) =>
        typeof value === 'string' &&
        value.trim().length > 0 &&
        [...value].length <= 64 &&
        !/[\u0000-\u001f\u007f]/.test(value);
    for (const item of nameCollections) {
        if (
            !exactOptional(item, ['id', 'labels'], ['max', 'defaults']) ||
            !LOCAL_ID.test(item.id) ||
            nameCollectionIds.has(item.id) ||
            !localizedText(item.labels) ||
            (item.max !== undefined && !(Number.isInteger(item.max) && item.max >= 1 && item.max <= 256)) ||
            (item.defaults !== undefined &&
                !(
                    Array.isArray(item.defaults) &&
                    item.defaults.length >= 1 &&
                    item.defaults.length <= (item.max ?? 16) &&
                    item.defaults.every(validName) &&
                    new Set(item.defaults).size === item.defaults.length
                ))
        ) {
            throw new TypeError('OFFICIAL_PRESENTATION_INVALID');
        }
        nameCollectionIds.add(item.id);
    }

    if (
        document.palette !== undefined &&
        !(
            Array.isArray(document.palette) &&
            document.palette.length >= 1 &&
            document.palette.length <= 256 &&
            document.palette.every((id) => typeof id === 'string' && LOCAL_ID.test(id)) &&
            new Set(document.palette).size === document.palette.length
        )
    ) {
        throw new TypeError('OFFICIAL_PRESENTATION_INVALID');
    }
    const inputWidgetIds = new Set();
    for (const item of inputWidgets) {
        const id = `${item?.function}:${item?.input}`;
        const nameWidget =
            item?.widget === 'name' &&
            exactOptional(item, ['function', 'input', 'widget', 'collection'], ['fixed']) &&
            nameCollectionIds.has(item.collection) &&
            (item.fixed === undefined ||
                (Array.isArray(item.fixed) &&
                    item.fixed.length >= 1 &&
                    item.fixed.length <= 8 &&
                    item.fixed.every(validName) &&
                    new Set(item.fixed).size === item.fixed.length));
        if (
            !(
                nameWidget ||
                (exact(item, ['function', 'input', 'widget']) && ['angle', 'object'].includes(item.widget))
            ) ||
            !LOCAL_ID.test(item.function) ||
            !LOCAL_ID.test(item.input) ||
            inputWidgetIds.has(id)
        ) {
            throw new TypeError('OFFICIAL_PRESENTATION_INVALID');
        }
        inputWidgetIds.add(id);
    }
    try {
        validateFunctionChoices(document.functionChoices || []);
    } catch {
        throw new TypeError('OFFICIAL_PRESENTATION_INVALID');
    }
    const flowChoices = document.flowChoices || [];
    if (!Array.isArray(flowChoices) || flowChoices.length > 16) {
        throw new TypeError('OFFICIAL_PRESENTATION_INVALID');
    }
    const flowTypes = new Set();
    const capabilityPattern = /^[a-z][a-z0-9.-]*(?:\.[a-z0-9-]+)*\/v[1-9][0-9]*$/;

    const framePair = (pair) =>
        pair === undefined ||
        (exactOptional(pair, [], ['self', 'shared']) &&
            Object.keys(pair).length > 0 &&
            Object.values(pair).every(
                (capability) => typeof capability === 'string' && capabilityPattern.test(capability),
            ));
    for (const item of flowChoices) {
        const frame = Object.hasOwn(item || {}, 'inputs');

        if (item?.kind === 'adapter') {
            if (
                !exactOptional(item, ['kind', 'nativeBlock', 'function', 'options'], ['existingOnly']) ||
                (item.existingOnly !== undefined && item.existingOnly !== true) ||
                !LOCAL_ID.test(item.nativeBlock) ||
                flowTypes.has(item.nativeBlock) ||
                !LOCAL_ID.test(item.function) ||
                !Array.isArray(item.options) ||
                item.options.length !== 2
            ) {
                throw new TypeError('OFFICIAL_PRESENTATION_INVALID');
            }
        } else if (
            !(frame
                ? exact(item, ['nativeBlock', 'template', 'options', 'inputs']) &&
                  Array.isArray(item.inputs) &&
                  item.inputs.length >= 1 &&
                  item.inputs.length <= 4 &&
                  item.inputs.every(
                      (input) =>
                          exactOptional(input, ['input'], ['offset', 'scale']) &&
                          /^[A-Z][A-Z0-9_]{0,63}$/.test(input.input) &&
                          (input.offset !== undefined || input.scale !== undefined) &&
                          framePair(input.offset) &&
                          framePair(input.scale),
                  ) &&
                  new Set(item.inputs.map((input) => input.input)).size === item.inputs.length &&
                  Array.isArray(item.options) &&
                  item.options.length === 2
                : exact(item, ['nativeBlock', 'capability', 'template', 'options']) &&
                  typeof item.capability === 'string' &&
                  capabilityPattern.test(item.capability)) ||
            !LOCAL_ID.test(item.nativeBlock) ||
            flowTypes.has(item.nativeBlock) ||
            !localizedText(item.template, true) ||
            !Array.isArray(item.options) ||
            item.options.length < 2 ||
            item.options.length > 8
        ) {
            throw new TypeError('OFFICIAL_PRESENTATION_INVALID');
        }
        const values = new Set();
        for (const option of item.options) {
            if (
                !exact(option, ['value', 'labels']) ||
                !LOCAL_ID.test(option.value) ||
                !localizedText(option.labels) ||
                values.has(option.value)
            ) {
                throw new TypeError('OFFICIAL_PRESENTATION_INVALID');
            }
            values.add(option.value);
        }
        if (!values.has('default')) throw new TypeError('OFFICIAL_PRESENTATION_INVALID');
        flowTypes.add(item.nativeBlock);
    }
    return frozen(document);
}

function escapeAttribute(value) {
    return String(value).replaceAll('&', '&amp;').replaceAll('"', '&quot;');
}

function attribute(name, value) {
    return value === undefined ? '' : ` ${name}="${escapeAttribute(value)}"`;
}

function layerSvg(layer) {
    const style =
        attribute('fill', layer.fill) +
        attribute('stroke', layer.stroke) +
        attribute('stroke-width', layer.strokeWidth) +
        attribute('stroke-linecap', layer.lineCap) +
        attribute('stroke-linejoin', layer.lineJoin) +
        (layer.transform
            ? attribute(
                  'transform',
                  `translate(${layer.transform.translateX} ${layer.transform.translateY}) scale(${layer.transform.scale})`,
              )
            : '');
    if (layer.kind === 'path') return `<path${attribute('d', layer.d)}${style}/>`;
    if (layer.kind === 'circle') {
        return `<circle${attribute('cx', layer.cx)}${attribute('cy', layer.cy)}${attribute('r', layer.r)}${style}/>`;
    }
    if (layer.kind === 'rect') {
        return `<rect${attribute('x', layer.x)}${attribute('y', layer.y)}${attribute('width', layer.width)}${attribute('height', layer.height)}${attribute('rx', layer.rx)}${attribute('ry', layer.ry)}${style}/>`;
    }
    throw new TypeError('VECTOR_ICON_LAYER_INVALID');
}

export function vectorIconSvg(icon) {
    if (!exact(icon, ['layers']) || !Array.isArray(icon.layers) || !icon.layers.length) {
        throw new TypeError('VECTOR_ICON_INVALID');
    }
    return `<svg xmlns="http://www.w3.org/2000/svg" width="32" height="32" viewBox="0 0 32 32">${icon.layers.map(layerSvg).join('')}</svg>`;
}

export function vectorIconDataUrl(icon) {
    return `data:image/svg+xml;base64,${btoa(vectorIconSvg(icon))}`;
}

export function extensionAssetUrls(assets, extensionUrl) {
    if (
        !exact(assets, ['normal', 'selected', 'block']) ||
        Object.values(assets).some((asset) => typeof asset !== 'string')
    ) {
        throw new TypeError('PRESENTATION_ASSETS_INVALID');
    }
    return frozen(
        Object.fromEntries(Object.entries(assets).map(([key, asset]) => [key, extensionUrl(asset)])),
    );
}
