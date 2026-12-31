import { call, definePackage, input, literal, local, serializePackage } from '../sdk/builder.mjs';
import {
    action,
    actions as commands,
    actionArity,
    variable,
    list,
    get,
    set,
    change,
    count,
    append,
    when,
    repeat,
    at,
    contains,
    insert,
    replace,
    remove,
    setLocal,
    waitUntil,
} from '../sdk/actions.mjs';
import { formula, parseFormulas } from '../sdk/formula.mjs';
import { sha256Hex } from '../foundation/admission.mjs';
import {
    buildFunction,
    category as makeCategory,
    command,
    localValue,
    parameter,
    reporter,
} from '../sdk/kit.mjs';

export const actions = new Map([
    ['value', '값 돌려주기'],
    ...commands,
    ['remember', '기억값 정하기'],
    ['accumulate', '기억값에 더하기'],
    ['record', '기록 목록에 추가하기'],
    ['record_insert', '기록 끼워 넣기 (순번, 값)'],
    ['record_replace', '기록 바꾸기 (순번, 값)'],
    ['record_remove', '기록 지우기 (순번)'],
    ['wait_until', '조건이 참이 될 때까지 기다리기'],
]);

const memory = 'memory';
const records = 'records';
const index = input('index');
const valid = (adding = false) =>
    formula('isnumber(idx) && idx >= 1 && floor(idx) == idx && idx <= total', {
        idx: index,
        total: adding ? formula('n + 1', { n: count(records) }) : count(records),
    });
const privateOptions = { binding: 'package', private: true };

const helpers = [
    reporter('read-record', '기록 {index}', [parameter('index')], local('result'), {
        ...privateOptions,
        locals: [localValue('result', 0)],
        body: [setLocal('result', 0), when(valid(), [setLocal('result', at(records, index))])],
    }),
    reporter(
        'has-record',
        '기록에 {value} 포함',
        [parameter('value')],
        contains(records, input('value')),
        privateOptions,
    ),
    ...[
        ['record_insert', insert],
        ['record_replace', replace],
        ['record_remove', remove],
    ].map(([id, build]) => {
        const args = build === remove ? [parameter('index')] : [parameter('index'), parameter('value')];
        return command(
            id,
            build === remove ? '기록 {index} 지우기' : '기록 {index}에 {value}',
            args,
            [when(valid(build === insert), [build(records, index, input('value'))])],
            privateOptions,
        );
    }),
];
const readers = { item: helpers[0], has: { ...helpers[1], presentation: 'boolean' } };
const stateActions = new Map([
    ['remember', (value) => set(memory, value)],
    ['accumulate', (value) => change(memory, value)],
    ['record', (value) => append(records, value)],
]);
export const arity = (id) =>
    id === 'value' || stateActions.has(id) || id === 'wait_until'
        ? 1
        : (helpers.find((fn) => fn.id === id)?.inputs.length ?? actionArity(id));

function makeFunction(row, index, names, storage) {
    const label = row.name.normalize().trim();
    if (!label || [...label].length > 256 || /%\d|[<>\u0000-\u001f]/.test(label)) {
        throw Error('블록 이름을 확인해 주세요.');
    }
    if (names.has(label)) throw Error('같은 모음의 블록은 이름을 다르게 지어 주세요.');
    names.add(label);
    const inputs = new Set();
    let object = false;
    const bindings = {
        get memory() {
            storage.add(memory);
            return get(memory);
        },
        get items() {
            storage.add(records);
            return count(records);
        },
    };
    const read = (text, size, kind) => {
        const result = parseFormulas(text || '', bindings, readers);
        for (const id of result.calls) {
            storage.add(records);
            storage.add(id);
        }
        if (result.values.length !== size) {
            throw Error(
                size
                    ? '값 ' + size + '개가 필요합니다. 여러 값은 쉼표로 구분해 주세요.'
                    : '값이 필요 없는 동작입니다.',
            );
        }
        for (const value of result.values) {
            if (kind === 'condition' && !value.boolean)
                throw Error('조건에는 비교식이나 판단값을 넣어 주세요.');
            if (kind === 'value' && value.boolean) throw Error('동작에는 숫자나 글자 값을 넣어 주세요.');
        }
        result.inputs.forEach((id) => inputs.add(id));
        object ||= result.object;
        return result.values;
    };
    const value = row.action === 'value';
    const steps = row.steps || [];
    const otherwise = row.otherwise || [];
    if (!Array.isArray(steps) || !Array.isArray(otherwise) || steps.length + otherwise.length > 31) {
        throw Error('한 블록에 동작을 32개까지 넣을 수 있어요.');
    }
    let result;
    let body = [];
    if (value) {
        if (steps.length || otherwise.length || row.condition || row.times)
            throw Error('값 블록에는 동작을 추가할 수 없습니다.');
        [result] = read(row.formula, 1, 'result');
    } else {
        const buildStep = (step) => {
            if (step.action === 'value' || !actions.has(step.action)) throw Error('동작을 선택해 주세요.');
            if (step.action === 'wait_until') return waitUntil(read(step.formula, 1, 'condition')[0].node);
            const args = read(step.formula, arity(step.action), 'value').map((item) => item.node);
            if (step.action.startsWith('record_')) {
                storage.add(records);
                storage.add(step.action);
                return call(step.action, { index: args[0], ...(args.length > 1 ? { value: args[1] } : {}) });
            }
            if (!stateActions.has(step.action)) return action(step.action, ...args);
            storage.add(step.action === 'record' ? records : memory);
            return stateActions.get(step.action)(...args);
        };
        body = [row, ...steps].map(buildStep);
        if (row.times?.trim()) body = [repeat(read(row.times, 1, 'value')[0].node, body)];
        if (row.condition?.trim())
            body = [when(read(row.condition, 1, 'condition')[0].node, body, otherwise.map(buildStep))];
        else if (otherwise.length) throw Error('다른 경우를 실행할 조건을 입력해 주세요.');
    }
    const ids = ['x', 'y', 'z', 'a', 'b', 'c'].filter((id) => inputs.has(id));
    const template = [{ text: label }];
    for (const id of ids) template.push({ text: ' ' + id + ' ' }, { input: id });
    return buildFunction({
        id: 'block-' + (index + 1),
        binding: object ? 'object' : 'package',
        visibility: 'public',
        category: 'custom',
        kind: value ? 'value' : 'normal',
        template,
        locals: [],
        inputs: ids.map((id) => ({ id, kind: 'string', default: literal(id === 'x' ? '3' : '1') })),
        body,
        ...(value ? { result: result.node } : {}),
        ...(result?.boolean ? { presentation: 'boolean' } : {}),
    });
}

export async function makeCollection(title, rows) {
    const name = title.normalize().trim();
    if (!name || /\s/.test(name) || [...name].length > 5)
        throw Error('모음 이름은 공백 없이 1~5자로 입력해 주세요.');
    if (!rows.length || rows.length > 256) throw Error('블록은 1~256개까지 만들 수 있어요.');
    const names = new Set(),
        storage = new Set();
    const functions = rows.map((row, index) => {
        try {
            return makeFunction(row, index, names, storage);
        } catch (error) {
            throw Error(index + 1 + '번째 블록에서 ' + error.message);
        }
    });
    functions.push(...helpers.filter((fn) => storage.has(fn.id)));
    if (functions.length > 256) throw Error('기록 처리용 함수를 포함해 블록 256개를 넘을 수 없어요.');
    const sharedState = [
        ...(storage.has(memory) ? [variable(memory, '0', name + ' 기억값')] : []),
        ...(storage.has(records) ? [list(records, [], name + ' 기록')] : []),
    ];

    const category = makeCategory('custom', name);
    const identity = sharedState.length ? [category, functions, sharedState] : [category, functions];
    const digest = await sha256Hex(new TextEncoder().encode(JSON.stringify(identity)));
    return serializePackage(
        definePackage({
            package: {
                id: 'local.blocks.b' + digest.slice(0, 32),
                name,
                version: '1.0.0',
                categories: [category],
            },
            ...(sharedState.length ? { sharedState } : {}),
            functions,
        }),
    );
}
