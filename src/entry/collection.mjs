import {
    block,
    choice,
    defineFunction,
    definePackage,
    input,
    literal,
    serializePackage,
} from '../sdk/builder.mjs';
import { sha256Hex } from '../foundation/admission.mjs';
const appearance = {
    'appearance': {
        'blockColor': '#4f80ff',
        'emphasizedColor': '#4f80ff',
        'outerLine': '#1b3ad8',
        'selectedColor': '#4f80ff',
    },
    'icons': {
        'block': {
            'layers': [
                {
                    'cx': '10',
                    'cy': '16',
                    'fill': '#4f80ff',
                    'kind': 'circle',
                    'r': '5',
                    'stroke': 'none',
                },
                {
                    'cx': '22',
                    'cy': '16',
                    'fill': '#4f80ff',
                    'kind': 'circle',
                    'r': '5',
                    'stroke': 'none',
                },
            ],
        },
        'normal': {
            'layers': [
                {
                    'cx': '10',
                    'cy': '16',
                    'fill': '#4f80ff',
                    'kind': 'circle',
                    'r': '5',
                    'stroke': 'none',
                },
                {
                    'cx': '22',
                    'cy': '16',
                    'fill': '#4f80ff',
                    'kind': 'circle',
                    'r': '5',
                    'stroke': 'none',
                },
            ],
        },
        'selected': {
            'layers': [
                {
                    'cx': '10',
                    'cy': '16',
                    'fill': '#ffffff',
                    'kind': 'circle',
                    'r': '5',
                    'stroke': 'none',
                },
                {
                    'cx': '22',
                    'cy': '16',
                    'fill': '#ffffff',
                    'kind': 'circle',
                    'r': '5',
                    'stroke': 'none',
                },
            ],
        },
    },
};

export const actions = new Map([
    ['value', '값 돌려주기'],
    ['move_direction', '이동 방향으로 움직이기'],
    ['move_x', 'x 좌표에 더하기'],
    ['move_y', 'y 좌표에 더하기'],
    ['rotate_relative', '회전하기'],
]);
const operators = new Map([
    ['+', 'PLUS'],
    ['-', 'MINUS'],
    ['*', 'MULTI'],
    ['/', 'DIVIDE'],
]);
const calc = (a, op, b) =>
    block('calc_basic', {
        LEFTHAND: a,
        OPERATOR: choice(operators.get(op)),
        RIGHTHAND: b,
    });

function expression(source) {
    const text = source.trim().toLowerCase().replaceAll('×', '*').replaceAll('÷', '/').replaceAll('−', '-');
    const tokens = text.match(/\d+(?:\.\d+)?|\.\d+|[^\s]/gu) ?? [];
    let cursor = 0;
    const inputs = new Set();
    const invalid = () => {
        throw Error('계산식에는 숫자, x와 y, 사칙연산, 괄호만 사용할 수 있어요.');
    };
    if (!tokens.length || tokens.length > 128) invalid();
    function term() {
        const token = tokens[cursor++];
        if (token === '(') {
            const value = sum();
            if (tokens[cursor++] !== ')') invalid();
            return value;
        }
        if (token === '-') return calc(literal('0'), '-', term());
        if (token === 'x' || token === 'y') {
            inputs.add(token);
            return input(token);
        }
        if (!/^[\d.]+$/.test(token) || !Number.isFinite(Number(token))) invalid();
        return literal(token);
    }
    function product() {
        let node = term();
        while (['*', '/'].includes(tokens[cursor])) node = calc(node, tokens[cursor++], term());
        return node;
    }
    function sum() {
        let node = product();
        while (['+', '-'].includes(tokens[cursor])) node = calc(node, tokens[cursor++], product());
        return node;
    }
    const result = sum();
    if (cursor !== tokens.length) invalid();
    return { result, inputs: [...inputs].sort() };
}

export async function makeCollection(title, rows) {
    const name = title.normalize().trim();
    if (!name || /\s/.test(name) || [...name].length > 5)
        throw Error('모음 이름은 공백 없이 1~5자로 입력해 주세요.');
    if (!rows.length) throw Error('블록을 하나 이상 추가해 주세요.');
    const names = new Set();
    const functions = rows.map((row, index) => {
        const label = row.name.normalize().trim();
        if (!label || /%\d|[<>\u0000-\u001f]/.test(label)) throw Error('블록 이름을 확인해 주세요.');
        if (names.has(label)) throw Error('같은 모음의 블록은 이름을 다르게 지어 주세요.');
        names.add(label);
        if (!actions.has(row.action)) throw Error('동작을 선택해 주세요.');
        const { result, inputs } = expression(row.formula);
        const template = [{ text: label }];
        for (const id of inputs) template.push({ text: ' ' + id + ' ' }, { input: id });
        const value = row.action === 'value';
        return defineFunction({
            id: 'block-' + (index + 1),
            binding: 'package',
            visibility: 'public',
            category: 'custom',
            kind: value ? 'value' : 'normal',
            template,
            locals: [],
            inputs: inputs.map((id) => ({ id, kind: 'string', default: literal(id === 'x' ? '3' : '1') })),
            body: value ? [] : [block(row.action, { VALUE: result })],
            ...(value ? { result } : {}),
        });
    });

    const category = { id: 'custom', labels: { ko: name, en: name }, ...appearance };
    const digest = await sha256Hex(new TextEncoder().encode(JSON.stringify([category, functions])));
    return serializePackage(
        definePackage({
            package: {
                id: 'local.blocks.b' + digest.slice(0, 32),
                name,
                version: '1.0.0',
                categories: [category],
            },
            functions,
        }),
    );
}
