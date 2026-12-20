import { local } from '../../src/sdk/builder.mjs';

// 순정 실행기는 함수를 부를 때 지역 변수를 복사하고 번호를 앞에서부터 찾는다.
// 모든 분기와 다음 반복에서 더 이상 읽지 않는 칸만 다른 계산에 넘긴다.
const loop = (b) => b.type === 'repeat_while_true' || b.type === 'repeat_basic';
export function shareLocals(fn) {
    const { locals, body, result } = fn;
    if (locals.length < 2 || locals.some((v) => v.initial.kind !== 'literal' || v.initial.value !== '0'))
        return fn;
    const graph = new Map(locals.map((v) => [v.id, new Set()]));
    const moves = new Map(locals.map((v) => [v.id, new Set()]));
    const heat = new Map(locals.map((v) => [v.id, 0]));
    const edges = (key, out) => {
        for (const next of out)
            if (next !== key) {
                graph.get(key).add(next);
                graph.get(next).add(key);
            }
    };
    // 표시기는 조회가 끝난 뒤에도 마지막 교점의 비율을 읽는다.
    if (fn.id === 'collider-raycast-result' || fn.id === 'world-distance') {
        if (!graph.has('win')) throw Error('RAY_FRACTION_LOCAL ' + fn.id);
        edges('win', graph.keys());
    }
    const reads = (v, set) => {
        if (v?.kind === 'local') set.add(v.local);
        else if (v?.args) for (const x of Object.values(v.args)) reads(x, set);
        return set;
    };
    const facts = new WeakMap();
    function scan(rows, weight) {
        for (const b of rows) {
            const dest = b.type === 'set_func_variable' ? b.args.VARIABLE.local : null;
            if (dest && b.args.VALUE.kind === 'local') {
                const from = b.args.VALUE.local;
                moves.get(dest).add(from);
                moves.get(from).add(dest);
            }
            const used = reads(dest ? b.args.VALUE : b, new Set());
            const arms = Object.values(b.branches ?? {});
            if (arms.length && !['_if', 'if_else', 'repeat_while_true', 'repeat_basic'].includes(b.type))
                throw Error('LOCAL_BRANCH ' + b.type);
            if (dest) heat.set(dest, heat.get(dest) + weight);
            for (const x of used) heat.set(x, heat.get(x) + weight);
            for (const arm of arms) scan(arm, loop(b) ? Math.min(256, weight * 4) : weight);
            facts.set(b, { dest, used });
        }
    }
    scan(body, 1);
    const union = (a, b) => {
        for (const item of b) a.add(item);
        return a;
    };
    function before(rows, after) {
        let live = new Set(after);
        for (let i = rows.length - 1; i >= 0; i--) {
            const b = rows[i],
                { dest, used } = facts.get(b);
            if (loop(b)) {
                const start = union(live, used);
                for (;;) {
                    const count = start.size;
                    union(start, before(b.branches.DO, start));
                    if (start.size === count) break;
                }
            } else {
                if (b.type === '_if') union(live, before(b.branches.STACK, live));
                if (b.type === 'if_else')
                    live = union(before(b.branches.STACK_IF, live), before(b.branches.STACK_ELSE, live));
                if (dest) {
                    edges(dest, live);
                    live.delete(dest);
                }
                const prev = i > 0 ? facts.get(rows[i - 1]).dest : null;
                facts.get(b).short =
                    prev &&
                    used.has(prev) &&
                    !live.has(prev) &&
                    ['set_func_variable', 'change_value_list_index', '_if', 'if_else'].includes(b.type);
                union(live, used);
            }
        }
        return live;
    }
    const initial = before(body, reads(result, new Set()));
    for (const key of initial) edges(key, initial);
    // 바로 뒤에서 한 번만 읽고 양쪽 분기와 반복에서 수명이 끝나는 임시값을 그 자리에 넣는다.
    const operators = new Set([
        'calc_basic',
        'calc_operation',
        'boolean_basic_operator',
        'boolean_and_or',
        'value_of_index_from_list',
        'get_value_from_table',
        'length_of_list',
        'length_of_string',
        'substring',
        'index_of_string',
    ]);
    const pure = (v) =>
        v.kind !== 'call' &&
        (v.kind !== 'block' || (operators.has(v.type) && Object.values(v.args).every(pure)));
    function inline(rows) {
        const out = [];
        for (const row of rows) {
            let b = row;
            if (row.branches && Object.keys(row.branches).length)
                b = {
                    ...b,
                    branches: Object.fromEntries(
                        Object.entries(row.branches).map(([key, x]) => [key, inline(x)]),
                    ),
                };
            const fact = facts.get(row),
                last = out.at(-1);
            if (fact.short && last?.type === 'set_func_variable') {
                const from = last.args.VARIABLE.local,
                    value = last.args.VALUE;
                if (from !== 'win' && pure(value) && Object.values(b.args).every(pure)) {
                    let n = 0;
                    const expand = (v) => {
                        if (v.kind === 'local' && v.local === from) {
                            n++;
                            return value;
                        }
                        if (!v.args) return v;
                        return {
                            ...v,
                            args: Object.fromEntries(Object.entries(v.args).map(([k, x]) => [k, expand(x)])),
                        };
                    };
                    const args = Object.fromEntries(
                        Object.entries(b.args).map(([k, v]) => [k, k === 'VARIABLE' ? v : expand(v)]),
                    );
                    if (n === 1) {
                        b = { ...b, args };
                        out.pop();
                    }
                }
            }
            out.push(b);
        }
        return out;
    }
    const rank = Array.from(graph.keys()).sort(
        (a, b) => graph.get(b).size - graph.get(a).size || heat.get(b) - heat.get(a),
    );
    const owner = new Map(),
        slots = [];
    for (const key of rank) {
        const occupied = new Set([...graph.get(key)].map((id) => owner.get(id)));
        // 같은 시각에 읽히지 않는 복사 원본과 대상은 한 칸에 배치한다.
        const close = new Set([...moves.get(key)].map((id) => owner.get(id)));
        let slot = slots.find((s) => close.has(s) && !occupied.has(s)) ?? slots.find((s) => !occupied.has(s));
        if (!slot) {
            slot = { id: key, weight: 0 };
            slots.push(slot);
        }
        slot.weight += heat.get(key);
        owner.set(key, slot);
    }
    if (slots.length === locals.length) return fn;
    const names = new Map(locals.map((v) => [v.id, v]));
    const locations = slots.sort((a, b) => b.weight - a.weight).map((s) => names.get(s.id));
    const replace = (v) => {
        if (!v || typeof v !== 'object') return v;
        if (v.kind === 'local') return local(owner.get(v.local).id);
        if (Array.isArray(v)) return v.map(replace);
        if (Object.hasOwn(v, 'args') || Object.hasOwn(v, 'branches'))
            return {
                ...v,
                args: Object.fromEntries(Object.entries(v.args).map(([k, a]) => [k, replace(a)])),
                ...(v.branches
                    ? {
                          branches: Object.fromEntries(
                              Object.entries(v.branches).map(([k, a]) => [k, replace(a)]),
                          ),
                      }
                    : {}),
            };
        return v;
    };
    return {
        ...fn,
        body: replace(inline(body)),
        locals: locations,
        ...(result ? { result: replace(result) } : {}),
    };
}

// 호출 때 복사되는 지역 칸에서 이미 같은 문자열인 쓰기만 없앤다. 두 갈래의 결론이 다르면 유지한다.
export function skipKnownWrites(fn) {
    if (!fn.locals.length) return fn;
    const target = (b) => (b.type === 'set_func_variable' ? b.args.VARIABLE.local : null);

    const seen = new Set(),
        seed = new Map();
    function visit(v) {
        if (v?.kind === 'local') seen.add(v.local);
        else if (Array.isArray(v)) v.forEach(visit);
        else if (v && typeof v === 'object') {
            for (const a of Object.values(v.args ?? {})) visit(a);
            for (const arm of Object.values(v.branches ?? {})) visit(arm);
        }
    }
    for (const b of fn.body) {
        const id = target(b),
            value = b.args?.VALUE;
        if (id && !seen.has(id) && value?.kind === 'literal' && /^[1-9]$/.test(value.value))
            seed.set(id, value);
        visit(b);
    }
    const locals = fn.locals.map((x) => (seed.has(x.id) ? { ...x, initial: seed.get(x.id) } : x));
    const initial = new Map(
        locals.filter((x) => x.initial.kind === 'literal').map((x) => [x.id, x.initial.value]),
    );
    function forget(rows, known) {
        for (const b of rows) {
            known.delete(target(b));
            for (const arm of Object.values(b.branches ?? {})) forget(arm, known);
        }
    }
    function simplify(rows, known) {
        const out = [];
        for (const b of rows) {
            const id = target(b);
            if (id) {
                const v = b.args.VALUE;
                if (v.kind === 'local' && v.local === id) continue;
                if (v.kind === 'literal') {
                    if (known.get(id) === v.value) continue;
                    known.set(id, v.value);
                } else {
                    known.delete(id);
                }
            }
            if (loop(b)) {
                forget(b.branches.DO, known);
                const body = simplify(b.branches.DO, new Map(known));
                out.push({ ...b, branches: { DO: body } });
            } else if (b.type === '_if' || b.type === 'if_else') {
                const left = new Map(known),
                    right = new Map(known);
                const branches =
                    b.type === '_if'
                        ? { STACK: simplify(b.branches.STACK, left) }
                        : {
                              STACK_IF: simplify(b.branches.STACK_IF, left),
                              STACK_ELSE: simplify(b.branches.STACK_ELSE, right),
                          };
                known.clear();
                for (const [k, v] of left) if (v === right.get(k)) known.set(k, v);
                // 빈 분기 스레드에 들어가면 순정 실행기가 다음 틱까지 멈춘다.
                if (b.type === 'if_else' && !branches.STACK_IF.length) out.push(b);
                else if (b.type === 'if_else' && !branches.STACK_ELSE.length) {
                    out.push({ ...b, type: '_if', branches: { STACK: branches.STACK_IF } });
                } else if (Object.values(branches).some((v) => v.length)) out.push({ ...b, branches });
                else out.push(b);
            } else out.push(b);
        }
        return out;
    }
    const body = simplify(fn.body, initial);
    return body.length ? { ...fn, body, locals } : fn;
}
