'use strict';

import { isNativeChoiceTarget } from '../foundations/block-data/native-options.mjs';

const decoder = new TextDecoder('utf-8', { fatal: true });
const localId = (value) => typeof value === 'string' && /^[a-z][a-z0-9_-]{0,63}$/.test(value);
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
            text.normalize('NFC') === text &&
            !/[\u0000-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/u.test(text) &&
            (!template ||
                (() => {
                    const fields = [...text.matchAll(/%([1-9]\d*)/g)].map((match) => Number(match[1]));
                    return (
                        fields.length >= 1 &&
                        fields.length <= 32 &&
                        new Set(fields).size === fields.length &&
                        fields.length === (text.match(/%\d+/g) || []).length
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
            !localId(item.representative) ||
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
                !localId(option.function) ||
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
            !localId(category.id) ||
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
    validateDisplayFields(document);
    return frozen(document);
}

function validateDisplayFields(document, autoTemplate = false) {
    const inputWidgets = document.inputWidgets ?? [];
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
            !localId(item.id) ||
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
            document.palette.every(localId) &&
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
            !localId(item.function) ||
            !localId(item.input) ||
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
                !localId(item.nativeBlock) ||
                flowTypes.has(item.nativeBlock) ||
                !localId(item.function) ||
                !Array.isArray(item.options) ||
                item.options.length !== 2
            ) {
                throw new TypeError('OFFICIAL_PRESENTATION_INVALID');
            }
        } else if (
            !(frame
                ? exactOptional(item, ['nativeBlock', 'options', 'inputs'], ['template']) &&
                  Array.isArray(item.inputs) &&
                  item.inputs.length >= 1 &&
                  item.inputs.length <= 4 &&
                  item.inputs.every(
                      (input) =>
                          exactOptional(input, ['input'], ['offset', 'scale']) &&
                          typeof input.input === 'string' &&
                          /^[A-Z][A-Z0-9_]{0,63}$/.test(input.input) &&
                          (input.offset !== undefined || input.scale !== undefined) &&
                          framePair(input.offset) &&
                          framePair(input.scale),
                  ) &&
                  new Set(item.inputs.map((input) => input.input)).size === item.inputs.length &&
                  Array.isArray(item.options) &&
                  item.options.length === 2
                : exactOptional(item, ['nativeBlock', 'capability', 'options'], ['template']) &&
                  typeof item.capability === 'string' &&
                  capabilityPattern.test(item.capability)) ||
            !localId(item.nativeBlock) ||
            flowTypes.has(item.nativeBlock) ||
            (!(autoTemplate && item.template === undefined) && !localizedText(item.template, true)) ||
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
                !localId(option.value) ||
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
}

const DISPLAY_FIELDS = ['palette', 'inputWidgets', 'functionChoices', 'nameCollections', 'flowChoices'];

export function displayFields(specification) {
    if (!specification?.nameCollections) return specification || {};
    return {
        ...specification,
        nameCollections: specification.nameCollections.map((item) =>
            item.max === undefined ? item : { ...item, max: Number(item.max) },
        ),
    };
}

export function validatePortablePresentation(document, canonical) {
    const spec = document.presentation;
    const invalid = (at = '') => {
        const error = new TypeError('ERP_PRESENTATION_INVALID');
        error.pointer = '/presentation' + at;
        throw error;
    };
    if (
        !exactOptional(spec, [], DISPLAY_FIELDS) ||
        !Object.keys(spec).length ||
        Object.values(spec).some((items) => !Array.isArray(items))
    )
        invalid();
    for (const row of spec.nameCollections || []) {
        if (
            !row ||
            (row.max !== undefined && (typeof row.max !== 'string' || !/^[1-9]\d{0,2}$/.test(row.max))) ||
            row.defaults?.length > 16
        )
            invalid('/nameCollections');
    }
    try {
        validateDisplayFields(displayFields(spec), true);
    } catch {
        invalid();
    }
    const checkText = (value) => {
        if (
            typeof value === 'string' &&
            (value.normalize('NFC') !== value ||
                /[<>\u0000-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/u.test(value))
        )
            invalid();
        if (value && typeof value === 'object') Object.values(value).forEach(checkText);
    };
    checkText(spec);
    const functions = new Map(document.functions.map((item) => [item.id, item]));
    const widgets = new Map();
    for (const [i, widget] of (spec.inputWidgets || []).entries()) {
        const fn = functions.get(widget.function);
        const input = fn?.inputs.find((item) => item.id === widget.input);
        if (fn?.visibility !== 'public' || input?.kind !== 'string' || input.widget !== undefined) {
            invalid('/inputWidgets/' + i);
        }
        widgets.set(widget.function + ':' + widget.input, widget);
    }
    const grouped = new Set();
    const shape = (fn) =>
        canonical([
            fn.kind,
            fn.category,
            fn.binding || (document.objectState?.length ? 'object' : 'package'),
            fn.inputs.map(({ id, ...input }) => {
                const descriptor = widgets.get(fn.id + ':' + id);
                if (!descriptor) return input;
                const { function: owner, input: key, ...display } = descriptor;
                return { ...input, display };
            }),
        ]);
    for (const [i, group] of (spec.functionChoices || []).entries()) {
        const path = '/functionChoices/' + i;
        const main = functions.get(group.representative);
        if (main?.visibility !== 'public') invalid(path);
        const expected = shape(main);
        for (const option of group.options) {
            const fn = functions.get(option.function);
            if (
                fn?.visibility !== 'public' ||
                fn.presentation === 'boolean' ||
                fn.inputs.some((input) => input.widget === 'hidden') ||
                shape(fn) !== expected
            )
                invalid(path);
            if (fn !== main) grouped.add(fn.id);
        }
        const count = main.inputs.length + (main.kind === 'normal' ? 2 : 1);
        for (const text of Object.values(group.template)) {
            const fields = [...text.matchAll(/%([1-9]\d*)/g)].map((match) => Number(match[1]));
            if (fields.length !== count || fields.some((n) => n > count)) invalid(path + '/template');
        }
    }
    if (spec.palette?.some((id) => functions.get(id)?.visibility !== 'public' || grouped.has(id))) {
        invalid('/palette');
    }
    const objectIds = new Set((document.objectState || []).map((item) => item.id));
    const bindings = new Map(
        (document.provides || []).map((row) => [
            row.capability,
            objectIds.has(row.state) ? 'self' : 'shared',
        ]),
    );
    const scaleFields = new Map([
        ['wait_second', [1, 2, 3]],
        ['repeat_basic', [1, 2, 3]],
        ['repeat_inf', [1, 3]],
        ['repeat_while_true', [1, 2, 3, 4]],
    ]);
    for (const [i, choice] of (spec.flowChoices || []).entries()) {
        const path = '/flowChoices/' + i;
        if (
            choice.options[0].value !== 'default' ||
            choice.options.length !== 2 ||
            !isNativeChoiceTarget(choice.nativeBlock)
        )
            invalid(path);
        if (choice.kind === 'adapter') {
            const adapter = document.nativeAdapters?.find((a) => a.function === choice.function);
            if (
                !adapter ||
                (adapter.nativeType && adapter.nativeType !== choice.nativeBlock) ||
                functions.get(choice.function)?.kind !== 'normal'
            )
                invalid(path + '/function');
        } else if (choice.inputs) {
            for (const { offset, scale } of choice.inputs) {
                for (const pair of [offset, scale]) {
                    for (const [scope, capability] of Object.entries(pair || {})) {
                        if (bindings.get(capability) !== scope) invalid(path + '/inputs');
                    }
                }
            }
        } else if (
            !scaleFields.has(choice.nativeBlock) ||
            choice.options[1].value !== 'scaled' ||
            bindings.get(choice.capability) !== 'shared'
        ) {
            invalid(path + '/capability');
        } else if (
            choice.template &&
            Object.values(choice.template).some((text) => {
                const fields = [...text.matchAll(/%([1-9]\d*)/g)]
                    .map((match) => Number(match[1]))
                    .sort((a, b) => a - b);
                return canonical(fields) !== canonical(scaleFields.get(choice.nativeBlock));
            })
        ) {
            invalid(path + '/template');
        }
    }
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
