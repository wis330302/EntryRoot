import { parse } from 'acorn';
import { shareLocals, skipKnownWrites } from './local-slots.mjs';
import {
    block,
    choice,
    input,
    literal,
    local,
    state,
    call,
    boundObjectReference,
    runtimeSelf,
    objectMetric,
    imported,
} from '../../src/sdk/builder.mjs';

const codes = {
    '+': 'PLUS',
    '-': 'MINUS',
    '*': 'MULTI',
    '/': 'DIVIDE',
    '<': 'LESS',
    '>': 'GREATER',
    '<=': 'LESS_OR_EQUAL',
    '>=': 'GREATER_OR_EQUAL',
    '==': 'EQUAL',
    '!=': 'NOT_EQUAL',
    '&&': 'AND',
    '||': 'OR',
};
const lit = (x) => literal(String(x));
const assign = (id, value) => block('set_func_variable', { VARIABLE: local(id), VALUE: value });
const idOf = (x) => x.replaceAll('_', '-');
function binary(op, left, right) {
    if (!codes[op]) throw Error('OP ' + op);
    const name = ['&&', '||'].includes(op)
        ? 'boolean_and_or'
        : ['+', '-', '*', '/'].includes(op)
          ? 'calc_basic'
          : 'boolean_basic_operator';
    return block(name, { LEFTHAND: left, OPERATOR: choice(codes[op]), RIGHTHAND: right });
}
// 바로 다음 식에서 한 번만 쓰는 값은 지역 변수 블록을 거치지 않는다.
function fold(root) {
    const refs = new Map();
    function walk(node, visit) {
        if (!node || typeof node !== 'object') return;
        if (node.type === 'Identifier') {
            visit(node);
            return;
        }
        for (const child of Object.values(node)) walk(child, visit);
    }
    walk(root, (x) => refs.set(x.name, (refs.get(x.name) ?? 0) + 1));
    function visit(list) {
        for (let i = list.length - 1; i >= 0; i--) {
            const item = list[i];
            for (const part of [item.body, item.consequent, item.alternate])
                if (part?.type === 'BlockStatement') visit(part.body);
            const a = item.expression,
                next = list[i + 1];
            if (
                !next ||
                a?.type !== 'AssignmentExpression' ||
                a.left.type !== 'Identifier' ||
                refs.get(a.left.name) !== 2
            )
                continue;
            const b = next.type === 'IfStatement' ? next.test : next.expression?.right;
            let found;
            walk(b, (x) => {
                if (x.name === a.left.name) found = x;
            });
            if (!found || (a.right.type === 'Literal' && typeof a.right.value === 'string')) continue;
            Object.assign(found, a.right);
            list.splice(i, 1);
        }
    }
    visit(root.body);
}
export function compile(source, spec, signatures, fieldIndex) {
    const field = (id) => {
        const index = fieldIndex.get(id);
        if (!index) throw Error('UNKNOWN_BODY_FIELD ' + id);
        return { LIST: state('body-state'), INDEX: lit(index) };
    };
    const root = parse(source, { ecmaVersion: 2022, allowReturnOutsideFunction: true });
    fold(root);
    const scope = new Set(),
        ids = new Set(spec.inputs.map((x) => x.id));
    const args = (node) => node.arguments.map(expr);
    const name = (x) => idOf(x.name);
    const ref = (x) => x.object.name;
    const refId = (x) => name(x.property);
    function expr(x) {
        if (x.type === 'Literal') return lit(x.value);
        if (x.type === 'Identifier') {
            if (x.name === 'owner') return boundObjectReference();
            if (ids.has(x.name)) return input(x.name);
            if (ids.has(name(x))) return input(name(x));
            if (!scope.has(name(x))) throw Error(spec.id + ' unknown local ' + name(x));
            return local(name(x));
        }
        if (x.type === 'MemberExpression') {
            if (ref(x) === 'self') return block('value_of_index_from_list', field(refId(x)));
            if (ref(x) === 'where') {
                const axis = x.property.name;
                if (axis === 'screenX' || axis === 'screenY') {
                    return block('coordinate_object', {
                        VALUE: runtimeSelf(),
                        COORDINATE: choice(axis === 'screenX' ? 'x' : 'y'),
                    });
                }
                const coord = block('coordinate_object', { VALUE: runtimeSelf(), COORDINATE: choice(axis) });
                // 오브젝트마다 마지막으로 반영된 카메라 위치와 배율이 다를 수 있다.
                return axis === 'x' || axis === 'y'
                    ? binary('+', binary('/', coord, imported('frame-zoom')), imported('frame-' + axis))
                    : coord;
            }
            if (ref(x) === 'metric') return objectMetric(x.property.name);
            if (ref(x) === 'host') return imported(refId(x));
            if (!x.computed) throw Error('index missing');
            return block('value_of_index_from_list', {
                LIST: state(name(x.object)),
                INDEX: expr(x.property),
            });
        }
        if (x.type === 'UnaryExpression' && x.operator === '-')
            return x.argument.type === 'Literal'
                ? lit(-x.argument.value)
                : binary('-', lit(0), expr(x.argument));
        if (['BinaryExpression', 'LogicalExpression'].includes(x.type))
            return binary(x.operator, expr(x.left), expr(x.right));
        if (x.type === 'CallExpression') {
            const op = x.callee.name;
            if (op === 'length') return block('length_of_list', { LIST: state(name(x.arguments[0])) });
            if (op === 'cell') {
                const [table, row, col] = x.arguments;
                return block('get_value_from_table', {
                    MATRIX: state(name(table)),
                    ROW: expr(row),
                    COL: expr(col),
                });
            }
            if (op === 'append')
                return block('add_value_to_list', {
                    LIST: state(name(x.arguments[0])),
                    VALUE: expr(x.arguments[1]),
                });
            if (op === 'cut')
                return block('substring', {
                    STRING: expr(x.arguments[0]),
                    START: expr(x.arguments[1]),
                    END: expr(x.arguments[2]),
                });
            if (op === 'size') return block('length_of_string', { STRING: expr(x.arguments[0]) });
            if (op === 'find')
                return block('index_of_string', {
                    LEFTHAND: expr(x.arguments[0]),
                    RIGHTHAND: expr(x.arguments[1]),
                });
            if (op === 'join')
                return block('combine_something', {
                    VALUE1: expr(x.arguments[0]),
                    VALUE2: expr(x.arguments[1]),
                });
            if (op === 'parseFloat') return binary('*', lit(1), expr(x.arguments[0]));
            if (op === 'mouse') return block('coordinate_mouse', { VALUE: choice(x.arguments[0].value) });
            const values = args(x);
            if (['sin', 'cos', 'abs', 'root', 'floor', 'atan_radian'].includes(op))
                return block('calc_operation', { LEFTHAND: values[0], VALUE: choice(op) });
            if (/^(move|locate)_[xy]$/.test(op)) {
                const delta = op.startsWith('locate')
                    ? binary('-', values[0], imported('frame-' + op.at(-1)))
                    : values[0];
                return block(op, { VALUE: binary('*', delta, imported('frame-zoom')) });
            }
            if (['change_scale_size', 'set_scale_size'].includes(op)) return block(op, { VALUE: values[0] });
            if (op === 'reset_scale_size') return block(op, {});
            if (op === 'stretch_scale_size')
                return block(op, { DIMENSION: choice(x.arguments[0].value), VALUE: values[1] });
            const target = signatures.get(idOf(op));
            if (!target || target.inputs.length !== values.length) throw Error('CALL ' + op);
            return call(target.id, Object.fromEntries(target.inputs.map((item, i) => [item.id, values[i]])));
        }
        throw Error('NODE ' + source.slice(x.start, x.end));
    }
    // 순정 논리곱은 양쪽 값을 먼저 읽는다. 오른쪽의 읽기 전용 비교를 필요할 때만 실행한다.
    function pure(node) {
        if (!node || typeof node !== 'object') return true;
        if (
            node.type === 'CallExpression' &&
            ![
                'size',
                'length',
                'cell',
                'cut',
                'find',
                'join',
                'parseFloat',
                'sin',
                'cos',
                'abs',
                'root',
                'floor',
                'atan_radian',
            ].includes(node.callee.name)
        )
            return false;
        return Object.values(node).every(pure);
    }
    function small(side) {
        const list = side?.type === 'BlockStatement' ? side.body : [side];
        const a = list[0]?.expression;
        return (
            list.length === 1 &&
            a?.type === 'AssignmentExpression' &&
            a.left.type === 'Identifier' &&
            (a.right.type === 'Literal' || a.right.type === 'Identifier')
        );
    }
    function conditions(node) {
        if (node.type === 'LogicalExpression' && node.operator === '&&') {
            return [...conditions(node.left), ...conditions(node.right)];
        }
        return [node];
    }
    // 물체 수·접촉 수처럼 반복 안에서 바뀌지 않는 정수 상한만 한 번 읽는다.
    function tripCount(node, prior) {
        const seed = prior?.expression,
            test = node.test;
        if (
            seed?.type !== 'AssignmentExpression' ||
            seed.left.type !== 'Identifier' ||
            test?.left?.type !== 'Identifier' ||
            test.left.name !== seed.left.name ||
            node.body.type !== 'BlockStatement'
        )
            return;
        const id = test.left.name,
            bound = test.right.name;
        const body = node.body.body,
            last = body.at(-1)?.expression;
        if (last?.type !== 'AssignmentExpression' || last.left.name !== id || last.right.left?.name !== id)
            return;
        const cell =
            test.right.type === 'MemberExpression' &&
            test.right.object.name === 'cursor' &&
            [1, 2].includes(test.right.property.value);
        const touched = (n) =>
            n &&
            typeof n === 'object' &&
            ((n.type === 'AssignmentExpression' &&
                (n.left.name === id ||
                    (bound && n.left.name === bound) ||
                    (cell && n.left.object?.name === 'cursor'))) ||
                (cell && n.type === 'CallExpression' && signatures.has(idOf(n.callee.name))) ||
                Object.values(n).some(touched));
        if (body.slice(0, -1).some(touched)) return;
        if (last.right.operator === '+' && last.right.right.value === 1) {
            if (
                seed.right.value === 1 &&
                test.operator === '<=' &&
                (cell || ['total', 'events', 'compact'].includes(bound))
            ) {
                return expr(test.right);
            }
            // 경계표의 시작 행과 검사 끝은 같은 윤곽에서 왔다. 건너뛰는 행이 있으면 일반 반복을 유지한다.
            if (test.operator === '<') {
                if (
                    (seed.right.value === 1 && ['total', 'outerend'].includes(bound)) ||
                    (id === 'r' && seed.right.name === 'firstedge' && bound === 'rend') ||
                    (id === 'q' && seed.right.name === 'qbase' && bound === 'qend')
                ) {
                    return binary('-', expr(test.right), expr(test.left));
                }
            }
            if (test.operator === '<=' && id === 'k' && seed.right.name === 'i' && bound === 'endrun') {
                return binary('+', binary('-', expr(test.right), expr(test.left)), lit(1));
            }
        }
        if (
            seed.right.value === 1 &&
            test.operator === '>=' &&
            test.right.operator === '-' &&
            test.right.argument?.value === 1 &&
            last.right.operator === '-' &&
            last.right.right.value === 2
        )
            return lit(2);
    }
    function statements(body) {
        const list = body.type === 'BlockStatement' || body.type === 'Program' ? body.body : [body];
        return list.flatMap((s, index) => {
            if (s.type === 'IfStatement') {
                if (!s.alternate && s.test.operator === '&&' && pure(s.test)) {
                    const tests = conditions(s.test).map(expr);
                    let inside = statements(s.consequent);
                    for (const condition of tests.reverse()) {
                        inside = [block('_if', { BOOL: condition }, { STACK: inside })];
                    }
                    return inside;
                }
                if (s.test.type === 'LogicalExpression' && pure(s.test)) {
                    const both = s.test.operator === '&&',
                        side = both ? s.alternate : s.consequent;
                    if (small(side)) {
                        const rhs = expr(s.test.right),
                            yes = statements(s.consequent);
                        const next = s.alternate
                            ? block(
                                  'if_else',
                                  { BOOL: rhs },
                                  { STACK_IF: yes, STACK_ELSE: statements(s.alternate) },
                              )
                            : block('_if', { BOOL: rhs }, { STACK: yes });
                        return block(
                            'if_else',
                            { BOOL: expr(s.test.left) },
                            both
                                ? { STACK_IF: [next], STACK_ELSE: statements(side) }
                                : { STACK_IF: statements(side), STACK_ELSE: [next] },
                        );
                    }
                }
                const condition = expr(s.test),
                    yes = statements(s.consequent);
                return s.alternate
                    ? block(
                          'if_else',
                          { BOOL: condition },
                          { STACK_IF: yes, STACK_ELSE: statements(s.alternate) },
                      )
                    : block('_if', { BOOL: condition }, { STACK: yes });
            }
            if (s.type === 'WhileStatement') {
                // 일반 반복 끝에서 프레임을 양보하면 뒤쪽 물체가 이전 틱의 결과를 읽는다.
                const count = tripCount(s, list[index - 1]);
                const args = count ? { VALUE: count } : { BOOL: expr(s.test), OPTION: choice('while') };
                return block(count ? 'repeat_basic' : 'repeat_while_true', args, {
                    DO: [
                        ...statements(s.body),
                        block('wait_until_true', {
                            BOOL: block('boolean_not', { VALUE: block('continue_repeat') }),
                        }),
                    ],
                });
            }
            if (s.type !== 'ExpressionStatement') throw Error('STATEMENT ' + s.type);
            const x = s.expression;
            if (x.type === 'CallExpression') return expr(x);
            if (x.type !== 'AssignmentExpression' || x.operator !== '=') throw Error('ASSIGNMENT ' + s.start);
            const y = x.left,
                value = expr(x.right);
            if (y.type === 'Identifier') {
                if (ids.has(name(y))) throw Error('INPUT_WRITE ' + name(y));
                scope.add(name(y));
                return assign(name(y), value);
            }
            if (ref(y) === 'self')
                return block('change_value_list_index', { ...field(refId(y)), DATA: value });
            return block('change_value_list_index', {
                LIST: state(name(y.object)),
                INDEX: expr(y.property),
                DATA: value,
            });
        });
    }
    const last = root.body.at(-1);
    const value = last?.type === 'ReturnStatement';
    if (value) root.body.pop();
    const body = statements(root);
    if (!body.length) throw Error('EMPTY ' + spec.id);
    return skipKnownWrites(
        shareLocals({
            ...spec,
            kind: value ? 'value' : 'normal',
            body,
            locals: Array.from(scope, (id) => ({ id, name: id, initial: lit(0) })),
            ...(value ? { result: expr(last.argument) } : {}),
        }),
    );
}
