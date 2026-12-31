'use strict';

import { block, call, choice, input, literal, runtimeSelf } from './builder.mjs';
import { asValue } from './actions.mjs';

const operators = new Map([
    ['||', [1, 'boolean_and_or', 'OR']],
    ['&&', [2, 'boolean_and_or', 'AND']],
    ...Object.entries({
        '==': 'EQUAL',
        '!=': 'NOT_EQUAL',
        '>': 'GREATER',
        '<': 'LESS',
        '>=': 'GREATER_OR_EQUAL',
        '<=': 'LESS_OR_EQUAL',
    }).map(([key, value]) => [key, [3, 'boolean_basic_operator', value]]),
    ['+', [4, 'calc_basic', 'PLUS']],
    ['-', [4, 'calc_basic', 'MINUS']],
    ['*', [5, 'calc_basic', 'MULTI']],
    ['/', [5, 'calc_basic', 'DIVIDE']],
    ['%', [5, 'quotient_and_mod', 'MOD']],
]);

const expressions = new Map();
function define(id, type, fields, fixed = {}, boolean = false) {
    expressions.set(id, { type, fields, fixed, boolean });
}
for (const name of [
    'abs',
    'square',
    'sqrt',
    'floor',
    'ceil',
    'round',
    'sin',
    'cos',
    'tan',
    'asin',
    'acos',
    'atan',
    'log',
    'ln',
    'fraction',
]) {
    const op =
        {
            sqrt: 'root',
            asin: 'asin_radian',
            acos: 'acos_radian',
            atan: 'atan_radian',
            fraction: 'unnatural',
        }[name] || name;
    define(name, 'calc_operation', ['LEFTHAND'], { VALUE: choice(op) });
}
define('random', 'calc_rand', ['LEFTHAND', 'RIGHTHAND']);
define('quotient', 'quotient_and_mod', ['LEFTHAND', 'RIGHTHAND'], { OPERATOR: choice('QUOTIENT') });
define('mod', 'quotient_and_mod', ['LEFTHAND', 'RIGHTHAND'], { OPERATOR: choice('MOD') });
define('length', 'length_of_string', ['STRING']);
define('reverse', 'reverse_of_string', ['STRING']);
define('join', 'combine_something', ['VALUE1', 'VALUE2']);
define('char', 'char_at', ['LEFTHAND', 'RIGHTHAND']);
define('slice', 'substring', ['STRING', 'START', 'END']);
define('matches', 'count_match_string', ['STRING', 'TARGET']);
define('find', 'index_of_string', ['LEFTHAND', 'RIGHTHAND']);
define('replace', 'replace_string', ['STRING', 'OLD_WORD', 'NEW_WORD']);
define('upper', 'change_string_case', ['STRING'], { CASE: choice('toUpperCase') });
define('lower', 'change_string_case', ['STRING'], { CASE: choice('toLowerCase') });
define('rgb', 'change_rgb_to_hex', ['RED', 'GREEN', 'BLUE']);
for (const [id, color] of [
    ['red', 'r'],
    ['green', 'g'],
    ['blue', 'b'],
]) {
    define(id, 'change_hex_to_rgb', ['HEX'], { COLOR: choice(color) });
}
for (const axis of ['x', 'y']) define('mouse' + axis, 'coordinate_mouse', [], { VALUE: choice(axis) });
for (const field of ['x', 'y', 'rotation', 'direction', 'size', 'picture_index', 'picture_name']) {
    define('self' + field, 'coordinate_object', [], { VALUE: runtimeSelf(), COORDINATE: choice(field) });
}
define('timer', 'get_project_timer_value', []);
define('volume', 'get_sound_volume', []);
define('speed', 'get_sound_speed', []);
for (const field of ['year', 'month', 'day', 'day_of_week', 'hour', 'minute', 'second']) {
    define(field, 'get_date', [], { VALUE: choice(field.toUpperCase()) });
}
define('clicked', 'is_clicked', [], {}, true);
define('pressed', 'is_object_clicked', [], {}, true);
define('isnumber', 'is_type', ['VALUE'], { TYPE: choice('number') }, true);
define('touchscreen', 'is_touch_supported', [], {}, true);

export const formulaFunctions = Object.freeze(
    [...expressions].map(([name, item]) =>
        Object.freeze({ name, arguments: item.fields.length, boolean: item.boolean }),
    ),
);

function failure(message) {
    throw new SyntaxError(message);
}

const term = (node, boolean = false) => ({ node, boolean });
const argument = (value, boolean = false) => {
    if (value.boolean !== boolean)
        failure(boolean ? '비교식이나 판단값이 필요합니다.' : '숫자나 글자 값이 필요합니다.');
    return value.node;
};
function combine(left, sign, right) {
    const [priority, type, operator] = operators.get(sign);
    const logical = priority < 3;
    return term(
        block(type, {
            LEFTHAND: argument(left, logical),
            OPERATOR: choice(operator),
            RIGHTHAND: argument(right, logical),
        }),
        priority <= 3,
    );
}

function tokenize(source) {
    if (typeof source !== 'string' || source.length > 1024) failure('계산식은 1,024자 이내로 입력해 주세요.');
    const tokens = [];
    const pattern =
        /\s*(\d+(?:\.\d+)?|\.\d+|[a-zA-Z_][a-zA-Z_0-9]*|"[^"\r\n\\]*"|>=|<=|==|!=|&&|\|\||[-+*/%(),!<>×÷−])/uy;
    const text = source.trim();
    while (pattern.lastIndex < text.length) {
        const next = pattern.exec(text);
        if (!next || tokens.length >= 128) failure('계산식의 기호와 길이를 확인해 주세요.');
        const token = next[1];
        tokens.push(
            token.startsWith('"')
                ? token
                : token.toLowerCase().replace('×', '*').replace('÷', '/').replace('−', '-'),
        );
    }
    return tokens;
}

export function parseFormulas(source, bindings = {}, functions = {}) {
    const tokens = tokenize(source);
    const inputs = new Set();
    const calls = new Set();
    let cursor = 0;
    let object = false;
    const expect = (token) => {
        if (tokens[cursor++] !== token) failure('괄호와 쉼표 위치를 확인해 주세요.');
    };
    function parameters() {
        const values = [parse(1)];
        while (tokens[cursor] === ',') {
            cursor++;
            values.push(parse(1));
        }
        return values;
    }
    function primary() {
        const token = tokens[cursor++];
        if (!token) failure('계산식에 값이 필요합니다.');
        if (token === '(') {
            const result = parse(1);
            expect(')');
            return result;
        }
        if (token === '-') return combine(term(literal('0')), '-', primary());
        if (token === '!') return term(block('boolean_not', { VALUE: argument(primary(), true) }), true);
        if (token.startsWith('"')) {
            if (/[<>\u0000-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/u.test(token)) {
                failure('따옴표 안의 글자를 확인해 주세요.');
            }
            return term(literal(token.slice(1, -1).normalize()));
        }
        if (/^[\d.]+$/.test(token) && Number.isFinite(Number(token))) return term(literal(token));
        if (token === 'pi') return term(literal(String(Math.PI)));
        if (Object.hasOwn(bindings, token)) return term(asValue(bindings[token]));
        if (['x', 'y', 'z', 'a', 'b', 'c'].includes(token)) {
            inputs.add(token);
            return term(input(token));
        }
        const target = Object.hasOwn(functions, token) ? functions[token] : null;
        const fn = target
            ? { fields: target.inputs.map((arg) => arg.id), boolean: target.presentation === 'boolean' }
            : expressions.get(token);
        if (!fn) failure('지원하지 않는 이름이나 기호입니다. ' + token.slice(0, 32));
        expect('(');
        const args = tokens[cursor] === ')' ? [] : parameters();
        expect(')');
        if (args.length !== fn.fields.length)
            failure(token + ' 함수에는 값 ' + fn.fields.length + '개가 필요합니다.');
        if (fn.type === 'coordinate_object') object = true;
        const fields = Object.fromEntries(
            fn.fields.map((key, index) => [
                key,
                argument(args[index], target?.inputs[index].kind === 'boolean'),
            ]),
        );
        if (target) {
            if (target.kind !== 'value') failure('계산식에서는 값 블록만 호출할 수 있습니다.');
            if (target.binding === 'object') object = true;
            calls.add(target.id);

            const value = term(call(target.id, fields));
            return fn.boolean ? combine(value, '>', term(literal('0'))) : value;
        }
        return term(block(fn.type, { ...fn.fixed, ...fields }), fn.boolean);
    }
    function parse(minimum) {
        let result = primary();
        for (;;) {
            const op = tokens[cursor];
            const priority = operators.get(op)?.[0];
            if (!priority || priority < minimum) return result;
            cursor++;
            result = combine(result, op, parse(priority + 1));
        }
    }
    const values = tokens.length ? parameters() : [];
    if (cursor !== tokens.length) failure('값 사이에 연산자나 쉼표를 넣어 주세요.');
    return { values, inputs: [...inputs], object, calls: [...calls] };
}

export function formula(source, bindings = {}, functions = {}) {
    const { values } = parseFormulas(source, bindings, functions);
    if (values.length !== 1) failure('계산식 한 개를 입력해 주세요.');
    return values[0].node;
}
