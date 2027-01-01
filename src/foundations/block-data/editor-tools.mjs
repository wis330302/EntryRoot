'use strict';

import './dropdown-spec.js';

const summary = ['objects', 'scenes', 'functions', 'variables', 'lists', 'messages'];
const position = ['x', 'y', 'rotation', 'direction', 'size'];
export const propertyLabels = Object.freeze({
    x: 'x좌표',
    y: 'y좌표',
    rotation: '회전각',
    direction: '이동 방향',
    size: '크기',
});
const id = /^[a-z][a-z0-9_-]{0,63}$/;
const text = (value, length = 80) =>
    typeof value === 'string' &&
    value.trim().length > 0 &&
    value.length <= length &&
    value.normalize() === value &&
    !/[<>\u0000-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/u.test(value);
const decimal = (value) =>
    typeof value === 'string' &&
    value.length <= 32 &&
    /^-?(?:0|[1-9]\d*)(?:\.\d+)?$/.test(value) &&
    Number.isFinite(Number(value));
const record = (value) => value && typeof value === 'object' && !Array.isArray(value);
const keys = (value, required, optional = []) =>
    record(value) &&
    required.every((key) => Object.hasOwn(value, key)) &&
    Object.keys(value).every((key) => required.includes(key) || optional.includes(key));
const array = (value, max) => Array.isArray(value) && value.length > 0 && value.length <= max;
const check = (valid, path = '') => {
    if (!valid) throw Object.assign(new TypeError('ERP_EDITOR_INVALID'), { pointer: '/editor' + path });
};

const operations = new Map([
    ['add', [2, (a, b) => Number(a) + Number(b)]],
    ['sub', [2, (a, b) => a - b]],
    ['mul', [2, (a, b) => a * b]],
    ['div', [2, (a, b) => a / b]],
    ['mod', [2, (a, b) => a % b]],
    ['min', [2, Math.min]],
    ['max', [2, Math.max]],
    ['round', [1, Math.round]],
    ['floor', [1, Math.floor]],
    ['ceil', [1, Math.ceil]],
    ['sqrt', [1, Math.sqrt]],
    ['abs', [1, Math.abs]],
    ['sign', [1, Math.sign]],
    ['trunc', [1, Math.trunc]],
    ['hypot', [2, Math.hypot]],
    ['pow', [2, Math.pow]],
    ['log', [1, Math.log10]],
    ['ln', [1, Math.log]],
    ['sin', [1, (degrees) => Math.sin((degrees * Math.PI) / 180)]],
    ['cos', [1, (degrees) => Math.cos((degrees * Math.PI) / 180)]],
    ['tan', [1, (degrees) => Math.tan((degrees * Math.PI) / 180)]],
    ['asin', [1, (x) => (Math.asin(x) * 180) / Math.PI]],
    ['acos', [1, (x) => (Math.acos(x) * 180) / Math.PI]],
    ['atan', [1, (x) => (Math.atan(x) * 180) / Math.PI]],
    ['atan2', [2, (y, x) => (Math.atan2(y, x) * 180) / Math.PI]],
    [
        'clamp',
        [3, (value, min, max) => (Number(min) <= Number(max) ? Math.min(max, Math.max(min, value)) : NaN)],
    ],
    ['eq', [2, (a, b) => String(a) === String(b)]],
    ['lt', [2, (a, b) => Number(a) < Number(b)]],
    ['gt', [2, (a, b) => Number(a) > Number(b)]],
    ['not', [1, (a) => !a]],
    ['and', [2, (a, b) => Boolean(a && b)]],
    ['or', [2, (a, b) => Boolean(a || b)]],
    ['join', [null, (...args) => args.join('')]],
    ['if', [3, null]],
    ['length', [1, (value) => [...String(value)].length]],
    ['trim', [1, (value) => String(value).trim()]],
    ['upper', [1, (value) => String(value).toUpperCase()]],
    ['lower', [1, (value) => String(value).toLowerCase()]],
    ['reverse', [1, (value) => [...String(value)].reverse().join('')]],
    ['contains', [2, (value, part) => String(value).includes(String(part))]],
    ['startsWith', [2, (value, part) => String(value).startsWith(String(part))]],
    ['endsWith', [2, (value, part) => String(value).endsWith(String(part))]],
    [
        'slice',
        [3, (value, from, to) => [...String(value)].slice(Math.max(0, from - 1), Math.max(0, to)).join('')],
    ],
    [
        'replace',
        [
            3,
            (value, before, after) =>
                String(before) ? String(value).split(String(before)).join(String(after)) : null,
        ],
    ],
]);

export function settingsFor(editor, values) {
    const fields = editor.fields || [];
    if (values !== undefined)
        check(
            keys(
                values,
                fields.map((f) => f.id),
            ),
            '/fields',
        );
    return Object.fromEntries(
        fields.map((field) => {
            const value = values === undefined ? field.initial : values[field.id];
            check(
                field.kind === 'toggle'
                    ? typeof value === 'boolean'
                    : field.kind === 'text'
                      ? text(value, 64)
                      : field.kind === 'choice'
                        ? field.choices.includes(value)
                        : decimal(value) &&
                          Number(field.min) <= Number(value) &&
                          Number(value) <= Number(field.max),
                '/fields/' + field.id,
            );
            return [field.id, value];
        }),
    );
}

export function validateEditor(document) {
    const editor = document.editor;
    check(keys(editor, [], ['fields', 'presets', 'outputs', 'tabPrefix', 'defaults', 'actions']));
    check(editor.outputs || editor.tabPrefix || editor.defaults || editor.actions);
    const fields = new Map();
    if (editor.fields !== undefined) check(array(editor.fields, 24), '/fields');
    for (const field of editor.fields || []) {
        const base = ['id', 'label', 'kind', 'initial'];
        check(
            keys(field, base, ['min', 'max', 'choices']) &&
                typeof field.id === 'string' &&
                id.test(field.id) &&
                !fields.has(field.id) &&
                text(field.label) &&
                (['toggle', 'text'].includes(field.kind)
                    ? keys(field, base)
                    : field.kind === 'choice'
                      ? keys(field, [...base, 'choices']) &&
                        array(field.choices, 32) &&
                        field.choices.every((option) => text(option, 64)) &&
                        new Set(field.choices).size === field.choices.length
                      : field.kind === 'number' &&
                        keys(field, [...base, 'min', 'max']) &&
                        decimal(field.min) &&
                        decimal(field.max)),
            '/fields',
        );
        fields.set(
            field.id,
            field.kind === 'toggle'
                ? 'boolean'
                : field.kind === 'text'
                  ? 'text'
                  : field.kind === 'number' || field.choices.every(decimal)
                    ? 'number'
                    : 'text',
        );
    }
    const initial = settingsFor(editor);
    const samples = [initial];
    if (editor.presets !== undefined) {
        check(fields.size && array(editor.presets, 12), '/presets');
        for (const p of editor.presets) {
            check(keys(p, ['label', 'values']) && text(p.label) && record(p.values), '/presets');
            samples.push(settingsFor(editor, p.values));
        }
    }
    let total = 0;
    function visit(node, scope, depth = 0) {
        check(++total <= 256 && depth <= 10, scope);
        if (typeof node === 'boolean') return 'boolean';
        if (text(node, 128) || node === '' || node === ' ') return decimal(node) ? 'number' : 'text';
        if (keys(node, ['setting'])) {
            check(fields.has(node.setting), scope);
            return fields.get(node.setting);
        }
        if (keys(node, ['fact'])) {
            check(
                scope !== '/defaults' &&
                    (summary.includes(node.fact) ||
                        (['/outputs', '/actions'].includes(scope) && position.includes(node.fact))),
                scope,
            );
            return 'number';
        }
        check(
            keys(node, ['op', 'args']) &&
                operations.has(node.op) &&
                array(node.args, 12) &&
                (node.op === 'join' || node.args.length === operations.get(node.op)[0]),
            scope,
        );
        const types = node.args.map((part) => visit(part, scope, depth + 1));
        if (['join', 'trim', 'upper', 'lower', 'reverse', 'replace'].includes(node.op)) return 'text';
        if (node.op === 'slice') {
            check(types[1] === 'number' && types[2] === 'number', scope);
            return 'text';
        }
        if (node.op === 'length') return 'number';
        if (['eq', 'contains', 'startsWith', 'endsWith'].includes(node.op)) return 'boolean';
        if (node.op === 'if') {
            check(types[0] === 'boolean', scope);
            return types[1] === types[2] ? types[1] : 'mixed';
        }
        if (['and', 'or', 'not'].includes(node.op)) {
            check(
                types.every((type) => type === 'boolean'),
                scope,
            );
            return 'boolean';
        }
        check(
            types.every((type) => type === 'number'),
            scope,
        );
        return ['lt', 'gt'].includes(node.op) ? 'boolean' : 'number';
    }
    if (editor.outputs !== undefined) {
        check(array(editor.outputs, 24), '/outputs');
        for (const output of editor.outputs) {
            check(keys(output, ['label', 'value']) && text(output.label), '/outputs');
            visit(output.value, '/outputs');
        }
    }
    if (editor.tabPrefix !== undefined) visit(editor.tabPrefix, '/tabPrefix');
    if (editor.actions !== undefined) {
        check(array(editor.actions, 12), '/actions');
        const seen = new Set();
        for (const action of editor.actions) {
            check(
                keys(action, ['id', 'label', 'target', 'value']) &&
                    typeof action.id === 'string' &&
                    id.test(action.id) &&
                    !seen.has(action.id) &&
                    text(action.label, 32) &&
                    position.includes(action.target),
                '/actions',
            );
            seen.add(action.id);
            check(visit(action.value, '/actions') === 'number', '/actions');
        }
    }
    if (editor.defaults !== undefined) {
        check(fields.size && array(editor.defaults, 64), '/defaults');
        const bound = new Set();
        const display = document.presentation;
        for (const row of editor.defaults) {
            check(keys(row, ['function', 'input', 'value']), '/defaults');
            const fn = document.functions.find((item) => item.id === row.function);
            const input = fn?.inputs.find((item) => item.id === row.input);
            const key = row.function + ':' + row.input;
            check(
                fn?.visibility === 'public' &&
                    input?.kind === 'string' &&
                    !input.widget &&
                    !display?.inputWidgets?.some((w) => w.function === fn.id && w.input === input.id) &&
                    !display?.functionChoices?.some((g) => g.options.some((o) => o.function === fn.id)) &&
                    !bound.has(key),
                '/defaults',
            );
            bound.add(key);
            visit(row.value, '/defaults');
        }
    }
    for (const sample of samples) {
        editorDefaults(editor, sample);
        if (editor.tabPrefix !== undefined) {
            const test = evaluate(
                editor.tabPrefix,
                sample,
                Object.fromEntries(summary.map((key) => [key, 1])),
            );
            check(test === '' || text(test, 48), '/tabPrefix');
        }
    }
}

export function editorFacts(editor, action) {
    const result = new Set();
    function visit(node) {
        if (!record(node)) return;
        if (node.fact) result.add(node.fact);
        node.args?.forEach(visit);
    }
    if (action) {
        result.add(action.target);
        visit(action.value);
    } else {
        for (const output of editor.outputs || []) visit(output.value);
        visit(editor.tabPrefix);
    }
    return [...result];
}

export function reviewFeatures(data) {
    const names = {
        objects: '오브젝트 수',
        scenes: '장면 수',
        functions: '함수 수',
        variables: '변수 수',
        lists: '리스트 수',
        messages: '신호 수',
        x: '선택한 오브젝트의 x좌표',
        y: 'y좌표',
        rotation: '회전각',
        direction: '이동 방향',
        size: '크기',
    };
    const items = [];
    const { editor, presentation } = data;
    if (editor) {
        const facts = [
            ...new Set([
                ...editorFacts(editor),
                ...(editor.actions || []).flatMap((action) => editorFacts(editor, action)),
            ]),
        ];
        if (facts.length) items.push('정지한 작품에서 읽기 · ' + facts.map((key) => names[key]).join(', '));
        if (editor.outputs) items.push('도구에 표시 · ' + editor.outputs.map((row) => row.label).join(', '));
        if (editor.tabPrefix !== undefined) items.push('편집기 탭 제목 앞에 최대 48자 표시');
        if (editor.fields)
            items.push('이 브라우저에 저장 · ' + editor.fields.map((field) => field.label).join(', '));
        if (editor.fields?.some((field) => field.kind === 'text'))
            items.push('글자 설정에 비밀번호나 개인정보를 입력하지 마세요.');
        if (editor.defaults) items.push('새 블록 입력 기본값 ' + editor.defaults.length + '개 설정');
        for (const action of editor.actions || []) {
            items.push(
                '매번 확인 후 선택 오브젝트의 ' + propertyLabels[action.target] + ' 변경 · ' + action.label,
            );
        }
    }
    if (data.dropdowns?.length) {
        const options = data.dropdowns.flatMap((row) => row.options);
        const targets = new Set(data.dropdowns.map(({ target: t }) => t.plugin || t.menu || t.block));
        items.push('드롭다운 항목 ' + options.length + '개 추가 · ' + [...targets].join(', '));
        if (options.some((item) => item.action.call))
            items.push('항목을 고르면 호환되는 블록을 이 플러그인의 함수로 바꿈');
    }
    if (presentation?.palette) items.push('블록 탭 순서 지정');
    const widgets =
        (presentation?.inputWidgets?.length || 0) +
        (data.functions || []).reduce(
            (total, fn) =>
                total +
                fn.inputs.filter((input) => input.widget || ['object', 'choice'].includes(input.kind)).length,
            0,
        );
    if (widgets) items.push('블록 입력 도구 ' + widgets + '개');
    if (presentation?.functionChoices?.length)
        items.push('선택형 블록 ' + presentation.functionChoices.length + '개');
    if (presentation?.nameCollections?.length)
        items.push('이름 목록 ' + presentation.nameCollections.length + '개');
    const native = new Set([
        ...(presentation?.flowChoices || []).map((item) => item.nativeBlock),
        ...(data.nativeAdapters || []).map((item) => item.nativeType || item.nativeSemantic),
        ...(data.valueChoices || []).map((item) => item.nativeBlock),
    ]);
    if (native.size) items.push('기본 블록에 선택지 또는 동작 추가 · ' + [...native].join(', '));
    if (data.sharedState?.length) items.push('작품 공용 데이터 ' + data.sharedState.length + '개');
    if (data.objectState?.length) items.push('오브젝트별 데이터 ' + data.objectState.length + '개');
    if (data.provides?.length)
        items.push('다른 플러그인에 제공 · ' + data.provides.map((item) => item.capability).join(', '));
    if (data.uses?.length)
        items.push('공유 값 사용 · ' + data.uses.map((item) => item.capability).join(', '));
    if (data.projectService) items.push('작품 실행 중 반복 처리');
    return items;
}

export function filterFacts(names, data) {
    return Object.fromEntries(
        names
            .filter(
                (key) =>
                    (summary.includes(key) && Number.isSafeInteger(data?.[key]) && data[key] >= 0) ||
                    (position.includes(key) && Number.isFinite(data?.[key])),
            )
            .map((key) => [key, data[key]]),
    );
}

function evaluate(node, settings, facts) {
    if (!record(node)) return node;
    if (node.setting) return settings[node.setting];
    if (node.fact) return facts[node.fact] ?? null;
    const read = (part) => evaluate(part, settings, facts);
    if (node.op === 'if') {
        const condition = read(node.args[0]);
        return typeof condition === 'boolean' ? read(node.args[condition ? 1 : 2]) : null;
    }
    const args = node.args.map(read);
    if (args.includes(null)) return null;
    const value = operations.get(node.op)[1](...args);
    return (typeof value === 'number' && !Number.isFinite(value)) ||
        (typeof value === 'string' && value.length > 256)
        ? null
        : value;
}

export function editorView(editor, values, facts = {}) {
    const settings = settingsFor(editor, values);
    const read = (node) => evaluate(node, settings, facts);
    const prefix = read(editor.tabPrefix);
    return {
        settings,
        outputs: (editor.outputs || []).map((row) => ({ label: row.label, value: read(row.value) })),
        tabPrefix: typeof prefix === 'string' && text(prefix, 48) ? prefix.trim() : '',
    };
}

export function editorDefaults(editor, values) {
    const settings = settingsFor(editor, values);
    return new Map(
        (editor.defaults || []).map((row) => {
            const result = evaluate(row.value, settings, {});
            check(result !== null && text(String(result), 128), '/defaults');
            return [row.function + ':' + row.input, String(result)];
        }),
    );
}

export function actionPreview(editor, action, values, facts) {
    const clean = filterFacts(editorFacts(editor, action), facts);
    const target = action.target;
    const before = clean[target];
    const result = evaluate(action.value, settingsFor(editor, values), clean);
    if (!Number.isFinite(before) || !(Number.isFinite(result) || decimal(result))) return null;
    let after = Number(result);
    if (Math.abs(after) > 1000000) return null;
    if (target === 'size' && (before < 1 || after < 1 || after > 10000)) return null;
    if (target === 'direction' || target === 'rotation') after = ((after % 360) + 360) % 360;
    return { before, after, property: propertyLabels[target] };
}

export function applyEditorDefaults(plan, editor, values) {
    if (!editor?.defaults) return plan;
    const defaults = editorDefaults(editor, values);
    return {
        ...plan,
        functions: plan.functions.map((fn) => ({
            ...fn,
            inputs: fn.inputs.map((input) => {
                const value = defaults.get(fn.sourceId + ':' + input.id);
                return value === undefined ? input : { ...input, default: { kind: 'literal', value } };
            }),
        })),
    };
}
