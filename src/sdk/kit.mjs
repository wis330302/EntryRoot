'use strict';

import { defineFunction, literal, local } from './builder.mjs';
import { asValue, setLocal, when } from './actions.mjs';
import { formula } from './formula.mjs';

export const labels = (value) => (typeof value === 'string' ? { ko: value, en: value } : { ...value });

function dots(fill) {
    return {
        layers: ['10', '22'].map((cx) => ({ cx, cy: '16', fill, kind: 'circle', r: '5', stroke: 'none' })),
    };
}

export function category(id, name, custom = {}) {
    return {
        id,
        labels: labels(name),
        appearance: custom.appearance || {
            blockColor: '#4f80ff',
            emphasizedColor: '#4f80ff',
            outerLine: '#1b3ad8',
            selectedColor: '#4f80ff',
        },
        icons: custom.icons || { block: dots('#4f80ff'), normal: dots('#4f80ff'), selected: dots('#ffffff') },
    };
}

function text(value) {
    if (typeof value !== 'string' && !Number.isFinite(value)) throw new TypeError('SDK_TEXT_REQUIRED');
    return String(value);
}

export function parameter(id, initial, widget) {
    if (typeof initial === 'boolean' && !widget) return { id, kind: 'boolean', default: literal(initial) };
    const base = {
        id,
        kind: 'string',
        ...(initial === undefined ? {} : { default: literal(text(initial)) }),
    };
    if (Array.isArray(widget)) {
        if (!widget.length || (base.default && !widget.includes(base.default.value))) {
            throw new TypeError('SDK_CHOICE_DEFAULT_INVALID');
        }
        return { ...base, kind: 'choice', choices: [...widget] };
    }
    if (widget === 'object') return { ...base, kind: 'object' };
    if (!widget) return base;
    if (!['angle', 'collision', 'hidden'].includes(widget)) throw new TypeError('SDK_WIDGET_UNKNOWN');
    return { ...base, widget };
}

export const localValue = (id, initial = 0, name = id) => ({ id, name, initial: literal(text(initial)) });

function template(title, inputs) {
    if (typeof title !== 'string' || !title.trim() || /%\d/.test(title))
        throw new TypeError('SDK_TITLE_INVALID');
    const unused = new Set(inputs.map((input) => input.id));
    if (unused.size !== inputs.length) throw new TypeError('SDK_INPUT_DUPLICATE');
    const parts = title
        .split(/(\{[^{}]*\})/u)
        .filter(Boolean)
        .map((part) => {
            if (!part.startsWith('{')) return { text: part };
            const key = part.slice(1, -1);
            if (!unused.delete(key)) throw new TypeError('SDK_INPUT_UNKNOWN:' + key);
            return { input: key };
        });
    if (unused.size) throw new TypeError('SDK_INPUT_MISSING:' + [...unused].join(','));
    return parts;
}

function uses(node, test) {
    return (
        node &&
        typeof node === 'object' &&
        (test(node) || Object.values(node).some((child) => uses(child, test)))
    );
}

export function buildFunction(specification) {
    const { inputs, locals, body, result, presentation } = specification;
    const needsObject = uses([body, result], (node) =>
        ['self', 'runtimeSelf', 'boundObjectReference', 'objectMetric', 'objectPosition'].includes(node.kind),
    );
    const base =
        needsObject && !specification.binding ? { ...specification, binding: 'object' } : specification;
    if (
        !uses(
            result,
            (node) =>
                node.kind === 'runtimeSelf' ||
                node.kind === 'call' ||
                (node.kind === 'block' && node.type === 'is_object_clicked'),
        )
    )
        return defineFunction(base);

    const used = new Set([...inputs, ...locals].map((item) => item.id));
    let id = 'entry-result';
    for (let n = 1; used.has(id); n++) id = 'entry-result-' + n;
    const predicate = presentation === 'boolean';
    const truth = (value) => formula('answer > 0', { answer: value });
    const statement = predicate
        ? when(result.kind === 'call' ? truth(result) : result, [setLocal(id, 1)], [setLocal(id, 0)])
        : setLocal(id, result);
    return defineFunction({
        ...base,
        locals: [...locals, localValue(id)],
        body: [...body, statement],
        result: predicate ? truth(local(id)) : local(id),
    });
}

function build(id, title, inputs, body, result, options) {
    const {
        category = 'custom',
        binding,
        locals = [],
        help,
        boolean = false,
        private: hidden = false,
    } = options;
    if (!Array.isArray(body)) throw new TypeError('SDK_BODY_REQUIRED');
    if (boolean && (hidden || result === undefined)) throw new TypeError('SDK_BOOLEAN_VALUE_REQUIRED');
    return buildFunction({
        id,
        ...(binding ? { binding } : {}),
        visibility: hidden ? 'private' : 'public',
        ...(!hidden ? { category } : {}),
        kind: result === undefined ? 'normal' : 'value',
        template: template(title, inputs),
        locals,
        inputs,
        body,
        ...(result === undefined ? {} : { result: asValue(result) }),
        ...(boolean ? { presentation: 'boolean' } : {}),
        ...(help ? { help } : {}),
    });
}

export const command = (id, title, inputs, body, options = {}) =>
    build(id, title, inputs, body, undefined, options);
export function reporter(id, title, inputs, result, options = {}) {
    if (result === undefined) throw new TypeError('SDK_RESULT_REQUIRED');
    return build(id, title, inputs, options.body ?? [], result, options);
}

export function functionChoice(first, title, options) {
    const fields = first.inputs.map((item) => item.id);
    if (fields.includes('choice')) throw new TypeError('SDK_CHOICE_FIELD_RESERVED');
    const normal = first.kind === 'normal';
    const arrow = fields.length + 1;
    const segments = [...first.inputs, { id: 'choice' }];
    const buildText = (value) =>
        template(value, segments)
            .map(
                (part) =>
                    part.text ??
                    '%' + (part.input === 'choice' ? arrow + Number(normal) : fields.indexOf(part.input) + 1),
            )
            .join('') + (normal ? ' %' + arrow : '');
    return {
        representative: first.id,
        template: Object.fromEntries(
            Object.entries(labels(title)).map(([key, value]) => [key, buildText(value)]),
        ),
        options: Object.entries(options).map(([id, label]) => ({ function: id, labels: labels(label) })),
    };
}

export function nameCollection(id, label, defaults = [], max = 16) {
    return {
        id,
        labels: labels(label),
        max: String(max),
        ...(defaults.length ? { defaults: [...defaults] } : {}),
    };
}
export function nameInput(fn, input, collection, fixed = []) {
    return {
        function: fn,
        input,
        widget: 'name',
        collection,
        ...(fixed.length ? { fixed: [...fixed] } : {}),
    };
}

export const provide = (capability, state) => ({ capability, state });
export function useVariable(id, capability, fallback, binding = 'package') {
    return {
        id,
        capability,
        binding,
        kind: 'variable',
        optional: fallback !== undefined,
        ...(fallback === undefined ? {} : { fallback: literal(text(fallback)) }),
    };
}

function alternatives(value, label) {
    return [
        { value: 'default', labels: { ko: '기본', en: 'Default' } },
        { value, labels: labels(label) },
    ];
}

export const scaleChoice = (nativeBlock, capability, label) => ({
    nativeBlock,
    capability,
    options: alternatives('scaled', label),
});
export const transformChoice = (nativeBlock, inputs, label) => ({
    nativeBlock,
    inputs,
    options: alternatives('transformed', label),
});

export const blockDropdown = (block, param = '*') => ({
    block,
    param: typeof param === 'number' ? '#' + param : param,
});
export const menuDropdown = (menu) => ({ menu });
export const pluginDropdown = (plugin, fn, input) => ({
    plugin,
    function: typeof fn === 'string' ? fn : fn.id,
    input,
});
export const collectionDropdown = (plugin, collection) => ({ plugin, collection });
export const settingDropdown = (plugin, setting) => ({ plugin, setting });

export function dropdownOption(id, label, action) {
    const rule = ['string', 'number', 'boolean'].includes(typeof action) ? { value: action } : { ...action };
    if (typeof rule.value === 'boolean' || Number.isFinite(rule.value)) rule.value = String(rule.value);
    for (const field of ['index', 'shift']) {
        if (!Object.hasOwn(rule, field)) continue;
        if (!/^-?[1-9]\d{0,5}$/.test(String(rule[field])))
            throw new TypeError('SDK_DROPDOWN_POSITION_INVALID');
        rule[field] = String(rule[field]);
    }
    if (rule.call && typeof rule.call === 'object') rule.call = rule.call.id;
    return { id, labels: labels(label), action: rule };
}
export function dropdown(target, ...options) {
    if (!options.length || new Set(options.map((option) => option.id)).size !== options.length) {
        throw new TypeError('SDK_DROPDOWN_OPTIONS_INVALID');
    }
    return { target, options };
}

export function listBlockDropdowns(blocks) {
    const result = [];
    for (const [block, schema] of Object.entries(blocks)) {
        if (!Array.isArray(schema?.params)) continue;
        const keys = Object.entries(schema.paramsKeyMap || {});
        schema.params.forEach((field, i) => {
            if (
                !field ||
                !(
                    /dropdown|keyboard|^EntryRoot(?:Object|\w+Choice)$/i.test(field.type) ||
                    field.menuName ||
                    ['choice', 'object', 'name', 'collision'].includes(field.entryRootInputWidget)
                )
            )
                return;
            const key = keys.find(([, index]) => index === i)?.[0];
            result.push({
                target: blockDropdown(block, key || i + 1),
                ordinal: i + 1,
                type: field.type,
                ...(typeof field.menuName === 'string' ? { menu: menuDropdown(field.menuName) } : {}),
            });
        });
    }
    return result;
}

export function listPluginDropdowns(document) {
    const result = [];
    const resources = document.resources?.map((item) => item.data).filter((data) => data?.package) || [
        document,
    ];
    for (const data of resources) {
        const plugin = data.package.id;
        const ui = data.presentation || {};
        const add = (target, type) => result.push({ target, type });
        for (const fn of data.functions || []) {
            if (fn.visibility !== 'public') continue;
            for (const input of fn.inputs) {
                const view = ui.inputWidgets?.find((w) => w.function === fn.id && w.input === input.id);
                const kind = view?.widget || input.widget || input.kind;
                if (['choice', 'name', 'collision', 'object'].includes(kind)) {
                    add(pluginDropdown(plugin, fn.id, input.id), kind);
                }
            }
        }
        for (const group of ui.functionChoices || [])
            add(pluginDropdown(plugin, group.representative, '@choice'), 'function');
        for (const row of ui.flowChoices || []) add(pluginDropdown(plugin, row.nativeBlock, '@mode'), 'mode');
        for (const group of ui.nameCollections || []) add(collectionDropdown(plugin, group.id), 'collection');
        for (const field of data.editor?.fields || []) {
            if (field.kind === 'choice') add(settingDropdown(plugin, field.id), 'setting');
        }
        for (const choice of data.valueChoices || [])
            add(blockDropdown(choice.nativeBlock, choice.param), 'value');
    }
    return result;
}

export function coordinateChoice(axis, value, label, offset, scale) {
    if (
        !['x', 'y'].includes(axis) ||
        !offset?.self ||
        !offset.shared ||
        (scale && (!scale.self || !scale.shared))
    )
        throw new TypeError('SDK_COORDINATE_SOURCE_REQUIRED');
    return {
        base: axis,
        value,
        labels: labels(label),
        selfCapability: offset.self,
        sharedCapability: offset.shared,
        ...(scale ? { selfScaleCapability: scale.self, sharedScaleCapability: scale.shared } : {}),
    };
}
export function coordinateChoices(...options) {
    if (!options.length || new Set(options.map((item) => item.value)).size !== options.length) {
        throw new TypeError('SDK_COORDINATE_AXIS_INVALID');
    }
    return [{ nativeBlock: 'coordinate_object', param: 'COORDINATE', options }];
}

export function adapterChoice(nativeBlock, model, inputs, label) {
    if (model.visibility !== 'private' || model.binding !== 'object' || model.kind !== 'normal') {
        throw new TypeError('SDK_ADAPTER_COMMAND_REQUIRED');
    }
    return {
        nativeAdapters: [{ nativeType: nativeBlock, function: model.id, inputs }],
        presentation: {
            flowChoices: [
                { kind: 'adapter', nativeBlock, function: model.id, options: alternatives('custom', label) },
            ],
        },
    };
}

export function projectService(id, label, handlers) {
    const phases = { start: 'package', step: 'package', sample: 'object', apply: 'object', clone: 'object' };
    if (
        !handlers ||
        Object.keys(handlers).some((key) => !Object.hasOwn(phases, key)) ||
        !Object.values(handlers).some((nodes) => Array.isArray(nodes) && nodes.length)
    ) {
        throw new TypeError('SDK_SERVICE_PHASE_INVALID');
    }
    const projectService = { labels: labels(label) };
    const functions = [];
    for (const [phase, binding] of Object.entries(phases)) {
        if (phase === 'start' && !handlers.start) continue;
        const name = id + '-' + phase;
        projectService[phase + 'Function'] = name;
        functions.push(command(name, name, [], handlers[phase] ?? [], { binding, private: true }));
    }
    return { projectService, functions };
}

export function numberField(id, label, initial, min, max) {
    return { id, label, kind: 'number', initial: text(initial), min: text(min), max: text(max) };
}
export const choiceField = (id, label, choices, initial = choices[0]) => ({
    id,
    label,
    kind: 'choice',
    choices: [...choices],
    initial,
});
export const toggleField = (id, label, initial = false) => ({ id, label, kind: 'toggle', initial });
export const textField = (id, label, initial) => ({ id, label, kind: 'text', initial });
export const defaultFor = (fn, input, value) => ({ function: fn, input, value });
export const editSelected = (id, label, target, value) => ({ id, label, target, value });
