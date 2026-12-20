// 같은 물체에서 상수 광선을 연이어 읽는 구간을 저장용 순정 분기로 묶는다.
const marker = 'erqv1';
const fields = new Set(['오브젝트', '거리', '면 각도', '면 x', '면 y', 'x 좌표', 'y 좌표']);
const literal = (b) =>
    ['text', 'number'].includes(b?.type) &&
    b.params?.length === 1 &&
    ['string', 'number'].includes(typeof b.params[0]) &&
    !b.statements?.length &&
    !b.extensions?.length;
function hash(s) {
    let a = 2166136261,
        b = 41571059;
    for (let i = 0; i < s.length; i++) {
        a = Math.imul(a ^ s.charCodeAt(i), 16777619);
        b = Math.imul(b ^ s.charCodeAt(i), 65599);
    }
    return (a >>> 0).toString(36) + 'z' + (b >>> 0).toString(36);
}
// 다른 편집기가 바꾼 분기를 옛 호출로 덮지 않는다. 기본 모양 속성은 엔트리가 저장할 때 생략할 수 있다.
function signature(block, ignore = block) {
    const stamp = (q) =>
        q?.type
            ? [
                  q === ignore ? '' : q.id,
                  q.type,
                  (q.params ?? []).map(stamp),
                  (q.statements ?? []).map((t) => t.map(stamp)),
                  q.extensions ?? [],
              ]
            : q;
    return hash(JSON.stringify(stamp(block)));
}
function inspect(b, type, normal) {
    if (
        b?.type !== 'set_variable' ||
        b.statements?.length ||
        b.extensions?.length ||
        !normal.has(b.params?.[0])
    )
        return;
    const value = b.params[1],
        p = value?.params;
    if (
        !type.test(value?.type) ||
        value.extensions?.length ||
        value.statements?.length ||
        p?.length !== 5 ||
        !p.every(literal) ||
        p[4].type !== 'text' ||
        !fields.has(p[4].params[0])
    )
        return;
    const args = p.slice(0, 4).map((z) => String(z.params[0]));
    if (!args.every((x) => /^-?\d+(?:\.\d+)?$/.test(x) && Number.isFinite(Number(x)))) return;
    return { key: JSON.stringify([value.type, ...args]), field: p[4].params[0], value };
}
// 광선 입력을 여러 번 확인할 수 있는 경우는 같은 물체의 직접 좌표와 카메라의 읽기 전용 좌표식뿐이다.
function slopeQuery(row, type, owner, normal, lists) {
    if (
        row?.type !== 'set_variable' ||
        !normal.has(row.params?.[0]) ||
        row.statements?.length ||
        row.extensions?.length
    )
        return;
    const value = row.params[1],
        p = value?.params;
    if (
        !type.test(value?.type) ||
        p?.length !== 5 ||
        value.extensions?.length ||
        value.statements?.length ||
        !p.slice(2).every(literal) ||
        String(p[2].params[0]) !== '180' ||
        p[4].type !== 'text' ||
        p[4].params[0] !== '면 각도'
    )
        return;
    const range = Math.abs(Number(p[3].params[0]));
    if (!Number.isSafeInteger(range) || range < 1 || range > 1000000 || !/^-?[0-9]+$/.test(p[3].params[0]))
        return;
    const plain = (q, name) => q?.type === name && !q.extensions?.length && !q.statements?.length;
    const point = (q, axis) =>
        plain(q, 'coordinate_object') &&
        q.params?.length === 4 &&
        q.params[1] === owner &&
        q.params[0] == null &&
        q.params[2] == null &&
        [axis, 'entryroot_world_' + axis].includes(q.params[3]);
    const slot = (q) =>
        plain(q, 'value_of_index_from_list') &&
        q.params?.length === 5 &&
        q.params[0] == null &&
        q.params[2] == null &&
        q.params[4] == null &&
        literal(q.params[3]) &&
        /^[1-9][0-9]*$/.test(q.params[3].params[0]) &&
        lists.some(
            (v) =>
                v.object === owner &&
                v.id === q.params[1] &&
                v.variableType === 'list' &&
                !v.isRealTime &&
                !v.isRealTime_ &&
                !v.isCloud &&
                v.array?.length >= Number(q.params[3].params[0]),
        );
    const coordinate = (q, axis) => {
        if (point(q, axis)) return true;
        if (!plain(q, 'calc_basic') || q.params?.length !== 3 || q.params[1] !== 'PLUS' || !slot(q.params[2]))
            return false;
        const div = q.params[0];
        return (
            plain(div, 'calc_basic') &&
            div.params?.length === 3 &&
            div.params[1] === 'DIVIDE' &&
            point(div.params[0], axis) &&
            slot(div.params[2])
        );
    };
    if (coordinate(p[0], 'x') && coordinate(p[1], 'y')) return { statement: row, value, range };
}
// 닿음 질의 직후 양쪽에서 중단 없이 상수 하나만 넣는 경우에 같은 교점을 이용한다.
function signal(row, first, hit, normal, names) {
    const direct = row?.type === 'set_variable' && normal.has(row.params?.[0]) && !row.statements?.length;
    if (!direct && (row?.type !== 'if_else' || row.statements?.length !== 2)) return false;
    if (row.extensions?.length) return false;
    const test = row.params?.[direct ? 1 : 0];
    const expected = first.value.type.slice(0, -4) + hit;
    if (
        test?.type !== expected ||
        !names.has(expected) ||
        test.extensions?.length ||
        test.statements?.length ||
        test.params?.length !== 4 ||
        !test.params.every(
            (q, i) =>
                literal(q) &&
                q.type === first.value.params[i].type &&
                q.params[0] === first.value.params[i].params[0],
        )
    )
        return false;
    return (
        direct ||
        row.statements.every(
            (t) =>
                t?.length === 1 &&
                t[0].type === 'set_variable' &&
                normal.has(t[0].params?.[0]) &&
                literal(t[0].params?.[1]) &&
                !t[0].extensions?.length &&
                !t[0].statements?.length,
        )
    );
}
const paired = (block) =>
    block?.type === 'if_else' &&
    !block.id?.startsWith(marker) &&
    block.statements?.[0]?.[1]?.id?.startsWith(marker + 'p');
function expandPair(row) {
    const [yes, no] = row.statements;
    const guard = yes[1],
        tail = guard?.statements?.[1];
    if (
        !Array.isArray(tail) ||
        tail.length < 3 ||
        yes.length !== 2 ||
        no?.length !== 1 + tail.length ||
        !guard.id.endsWith('k' + signature(row, guard))
    )
        return;
    return [{ ...row, statements: [yes.slice(0, 1), no.slice(0, 1)] }, ...tail];
}
function make(schema, cursor, seed, items, previous, body, cache) {
    let ordinal = 0;
    const id = (prefix = marker) => prefix + seed + 'x' + (++ordinal).toString(36);
    function slots(keys, size, source) {
        const out = Array(size).fill(null);
        for (const [key, val] of Object.entries(source)) {
            const n = keys?.[key];
            if (!Number.isInteger(n) || n < 0 || n >= size) throw Error('RAY_READ_SCHEMA');
            out[n] = val;
        }
        return out;
    }
    const emit = (type, args, arms = {}) => {
        const sc = schema[type];
        return {
            id: id(),
            type,
            params: slots(sc.paramsKeyMap, sc.params.length, args),
            statements: slots(sc.statementsKeyMap, sc.statements?.length ?? 0, arms),
        };
    };
    const original = items.map((x) => x.statement);
    const proto = items[0].value;
    const lit = (v) => ({ ...proto.params[4], id: id(), params: [String(v)] });
    const read = (i) => emit('value_of_index_from_list', { LIST: cursor, INDEX: lit(i) });
    const op = (a, f, b) => emit('calc_basic', { LEFTHAND: a, OPERATOR: f, RIGHTHAND: b });
    const calc = (f, v) => emit('calc_operation', { LEFTHAND: v, VALUE: f });
    const arg = (i) => ({ ...proto.params[i], id: id() });
    if (items[0].range) {
        const { statement, range } = items[0];
        const copy = (q) => (q?.type ? { ...q, id: id(), params: q.params.map(copy) } : q);
        const field = (i) => emit('value_of_index_from_list', { LIST: body.id, INDEX: lit(i) });
        const test = (a, f, b) => emit('boolean_basic_operator', { LEFTHAND: a, OPERATOR: f, RIGHTHAND: b });
        const logic = (a, f, b) => emit('boolean_and_or', { LEFTHAND: a, OPERATOR: f, RIGHTHAND: b });
        const all = (...xs) => xs.reduce((a, b) => logic(a, 'AND', b));
        const split = (guard, yes, no) => emit('if_else', { BOOL: guard }, { STACK_IF: yes, STACK_ELSE: no });
        const save = (v) => emit('change_value_list_index', { LIST: cursor, INDEX: lit(15), DATA: v });
        const put = (v) => ({
            ...statement,
            id: id('erqs1'),
            params: statement.params.map((arg, i) => (i === 1 ? { ...v, id: id('erqf1') } : arg)),
        });
        const tag = (i) => test(read(10), 'EQUAL', op(field(i), 'PLUS', lit(2 * cache.slots)));
        const here = all(test(calc('abs', field(body.ticket)), 'EQUAL', read(7)), tag(body.slot));
        const previous = all(test(field(body.ticket), 'GREATER', read(7)), tag(body.before));
        const x = () => copy(proto.params[0]),
            y = () => copy(proto.params[1]),
            px = () => op(x(), 'MINUS', read(16));
        const guard = all(
            test(read(9), 'EQUAL', read(7)),
            test(read(10), 'GREATER', lit(2 * cache.slots)),
            logic(here, 'OR', previous),
            test(calc('abs', op(px(), 'MINUS', read(11))), 'LESS', read(12)),
            test(op(calc('abs', x()), 'PLUS', calc('abs', y())), 'LESS', lit(1000000)),
        );
        const gap = op(
            op(op(y(), 'MINUS', read(17)), 'MINUS', op(px(), 'MULTI', read(13))),
            'MINUS',
            read(14),
        );
        // 경계 부근은 원본 함수에서 다시 계산한다. 진입 전에 각도 전용 표식과 발신자 번호를 함께 확인한다.
        const safe = all(
            test(read(15), 'GREATER', lit('0.0002')),
            test(calc('abs', op(read(15), 'MINUS', lit(range))), 'GREATER', lit('0.000002')),
        );
        const fill = split(
            test(read(15), 'GREATER', lit(range)),
            [save(lit(2)), put(lit('없음'))],
            [save(op(read(15), 'DIVIDE', lit(range))), put(read(18))],
        );
        const group = split(guard, [save(gap), split(safe, [fill], [copy(statement)])], [statement]);
        group.id = marker + 'a_' + seed + 'k' + signature(group);
        return [group];
    }
    // 직선 아래 방향이면 사인과 코사인은 각각 0과 -1이다. 대입 시 숫자 변환은 그대로 둔다.
    const exact = proto.params.slice(0, 4).every((q) => {
        const x = Number(q.params[0]);
        return Number.isSafeInteger(x) && String(x) === String(q.params[0]) && Math.abs(x) < 10000000;
    });
    const down = exact && Number(proto.params[2].params[0]) === 180;
    const distance = () =>
        op(exact ? lit(Math.abs(Number(proto.params[3].params[0]))) : calc('abs', arg(3)), 'MULTI', read(15));
    const result = (field) => {
        switch (field) {
            case '오브젝트':
                return read(18);
            case '면 x':
                return read(16);
            case '면 y':
                return read(17);
            case '면 각도':
                return calc('atan_radian', op(read(16), 'DIVIDE', read(17)));
            case 'x 좌표':
                return down
                    ? calc('floor', arg(0))
                    : op(arg(0), 'PLUS', op(calc('sin', arg(2)), 'MULTI', distance()));
            case 'y 좌표':
                return down
                    ? op(arg(1), 'MINUS', distance())
                    : op(arg(1), 'PLUS', op(calc('cos', arg(2)), 'MULTI', distance()));
            case '거리':
                return distance();
            default:
                throw Error('RAY_READ_FIELD');
        }
    };
    const put = (row, v) => ({
        ...row,
        id: id('erqs1'),
        params: row.params.map((x, i) => (i === 1 ? { ...v, id: id('erqf1') } : x)),
    });
    const branch = (a, f, b, yes, no) =>
        emit(
            'if_else',
            {
                BOOL: emit('boolean_basic_operator', { LEFTHAND: a, OPERATOR: f, RIGHTHAND: b }),
            },
            { STACK_IF: yes, STACK_ELSE: no },
        );
    // 윗면 외의 각도는 사분면 처리가 필요하다. 원본을 그 갈래에 남겨 불러올 때도 되살린다.
    const hit = branch(
        read(17),
        'GREATER',
        lit(0),
        items.map((o) => put(o.statement, result(o.field))),
        original,
    );
    const missing = original.map((o) => put(o, lit('없음')));
    const direct = previous?.type === 'set_variable';
    const warm = body && down && items.length <= 16;
    if (previous && (!direct || warm)) {
        let cold;
        if (direct) {
            // 값 블록의 참·거짓을 일반 변수에 넣은 직후에는 방금 쏜 광선의 도달 여부만 읽는다.
            cold = [previous, branch(read(15), 'GREATER', lit(1), missing, [hit])];
        } else {
            const [yes, no] = previous.statements;
            const group = {
                ...previous,
                statements: [
                    [...yes, hit],
                    [...no, ...missing],
                ],
            };
            hit.id = marker + 'p' + seed + 'k' + signature(group, hit);
            if (!warm) return [group];
            cold = [group];
        }
        // 등록 시점과 발신자, 네 입력과 교점까지 모두 같은 경우에만 호출 경계를 생략한다.
        const field = (index) => emit('value_of_index_from_list', { LIST: body.id, INDEX: lit(index) });
        const test = (a, f, b) => emit('boolean_basic_operator', { LEFTHAND: a, OPERATOR: f, RIGHTHAND: b });
        const guards = [
            test(read(9), 'EQUAL', read(7)),
            test(calc('abs', field(body.ticket)), 'EQUAL', read(7)),
        ];
        const stored = new Map();
        if (cache && ['거리', 'y 좌표', '면 각도'].every((k) => items.some((v) => v.field === k))) {
            // 아래로 향하는 정수 광선의 입력은 태그 하나에 넣고 나머지 세 칸에 파생 결과를 남긴다.
            const label =
                cache.prefix +
                proto.params
                    .slice(0, 4)
                    .map((v) => v.params[0])
                    .join('/');
            guards.push(test(read(10), 'EQUAL', lit(label)), test(read(11), 'EQUAL', field(body.slot)));
            const write = (i, data) =>
                emit('change_value_list_index', { LIST: cursor, INDEX: lit(i), DATA: data });
            stored.set('거리', 12).set('y 좌표', 13).set('면 각도', 14);
            const prepare = Array.from(stored, ([key, i]) => write(i, result(key)));
            prepare.push(write(11, read(10)), write(10, lit(label)));
            // 두 물체가 선분을 공유할 때는 움직이는 시작점을 위한 구간 정보를 보존한다.
            const ordinary = emit('boolean_and_or', {
                LEFTHAND: test(read(10), 'GREATER', lit(0)),
                OPERATOR: 'AND',
                RIGHTHAND: test(read(10), 'LESS_OR_EQUAL', lit(cache.slots)),
            });
            const uncached = hit.statements[0];
            const fill = items.map((o) =>
                put(o.statement, stored.has(o.field) ? read(stored.get(o.field)) : result(o.field)),
            );
            hit.statements[0] = [
                emit(
                    'if_else',
                    { BOOL: ordinary },
                    { STACK_IF: [...prepare, ...fill], STACK_ELSE: uncached },
                ),
            ];
            if (!direct) hit.id = marker + 'p' + seed + 'k' + signature(cold[0], hit);
        } else {
            guards.splice(1, 0, test(read(10), 'EQUAL', field(body.slot)));
            guards.push(
                ...[0, 1, 2, 3].map((i) => test(read(11 + i), 'EQUAL', arg(i))),
                test(read(15), 'LESS_OR_EQUAL', lit(1)),
                test(read(17), 'GREATER', lit(0)),
            );
        }
        const all = guards.reduce((a, b) =>
            emit('boolean_and_or', { LEFTHAND: a, OPERATOR: 'AND', RIGHTHAND: b }),
        );
        const originalFlag = direct ? previous : previous.statements[0][0];
        const confirmed = stored.size && schema.True?.isPrimitive && typeof schema.True.func === 'function';
        const flagValue = direct
            ? confirmed
                ? emit('True', {})
                : test(read(15), 'LESS_OR_EQUAL', lit(1))
            : { ...originalFlag.params[1], id: id('erqs1') };
        const flag = {
            ...originalFlag,
            id: id('erqs1'),
            params: originalFlag.params.map((x, i) => (i === 1 ? flagValue : x)),
        };
        const ready = emit(
            'if_else',
            { BOOL: all },
            {
                STACK_IF: [
                    flag,
                    ...items.map((o) =>
                        put(o.statement, stored.has(o.field) ? read(stored.get(o.field)) : result(o.field)),
                    ),
                ],
                STACK_ELSE: cold,
            },
        );
        ready.id = marker + (direct ? 'd_' : 'h_') + seed + 'k' + signature(ready);
        return [ready];
    }
    const query = {
        ...proto,
        id: id(),
        params: proto.params.map((_, i) => (i === 4 ? lit('거리') : arg(i))),
    };
    const group = branch(query, 'EQUAL', lit('없음'), missing, [hit]);
    group.id = marker + seed + 'k' + signature(group);
    return direct ? [previous, group] : [group];
}
function restore(row) {
    if (row.type !== 'if_else' || !row.id?.startsWith(marker)) return;
    if (row.id.startsWith(marker + 'a_')) {
        const tail = row.statements?.[1];
        if (tail?.length === 1 && tail[0].type === 'set_variable' && row.id.endsWith('k' + signature(row)))
            return tail;
        return;
    }
    if (row.id.startsWith(marker + 'd_')) {
        const cold = row.statements?.[1];
        const tail = cold?.[1]?.statements?.[1]?.[0]?.statements?.[1];
        if (
            cold?.length !== 2 ||
            cold[0]?.type !== 'set_variable' ||
            !Array.isArray(tail) ||
            tail.length < 3 ||
            !tail.every((b) => b.type === 'set_variable') ||
            !row.id.endsWith('k' + signature(row))
        )
            return;
        return [cold[0], ...tail];
    }
    if (row.id.startsWith(marker + 'h_')) {
        const cold = row.statements?.[1]?.[0];
        if (paired(cold) && row.id.endsWith('k' + signature(row))) return expandPair(cold);
        return;
    }
    const tail = row.statements?.[1]?.[0]?.statements?.[1];
    if (!Array.isArray(tail) || tail.length < 3 || !tail.every((b) => b.type === 'set_variable')) return;
    if (!row.id.endsWith('k' + signature(row))) return;
    return tail;
}
export function rayReads(plan, entry) {
    const prefix = plan.functions.find((f) => f.sourceId === 'collider-raycast-result').id;
    const hit = plan.functions.find((f) => f.sourceId === 'collider-raycast-hit').id.slice(-4);
    const key = prefix.slice(0, 28);
    const type = new RegExp('^func_' + key + '(?:[a-f0-9]{24})?' + prefix.slice(-4) + '$');
    const cursor = plan.sharedState.find((s) => s.id === 'cursor').entryId;
    function visit(p, back, recovery = false) {
        const untouched = { artifact: p, changed: false };
        if (
            !p.objects?.some(
                (o) => typeof o.script === 'string' && o.script.includes(back ? marker : 'func_' + key),
            )
        )
            return untouched;
        const lists = p.variables ?? [];
        const memo = lists.filter((v) => v.id === cursor);
        if (
            !back &&
            (memo.length !== 1 ||
                memo[0].variableType !== 'list' ||
                memo[0].isRealTime ||
                memo[0].isRealTime_ ||
                memo[0].isCloud)
        )
            return untouched;
        // 실시간 변수 대입은 다른 실행을 기다린다. 그 사이 다른 물체가 광선 값을 바꿀 수 있다.
        const normal = new Set(
            lists
                .filter((v) => v.variableType === 'variable' && !v.isRealTime && !v.isRealTime_ && !v.isCloud)
                .map((v) => v.id),
        );
        const names = new Set((p.functions ?? []).map((f) => 'func_' + f.id));
        const seeds = new Set();
        let moved, queries;
        function alone(length) {
            // 다른 광선이 금방 덮어쓸 때는 결과 세 칸을 미리 채우는 비용을 들이지 않는다.
            if (queries === undefined) {
                const pattern = new RegExp(
                    '"func_' + key + '(?:[a-f0-9]{24})?(?:' + hit + '|' + prefix.slice(-4) + ')"',
                    'g',
                );
                queries = 0;
                for (const o of p.objects)
                    if (typeof o.script === 'string') queries += o.script.match(pattern)?.length ?? 0;
                for (const f of p.functions ?? []) {
                    if (typeof f.content === 'string' && !String(f.id).startsWith('ers0'))
                        queries += f.content.match(pattern)?.length ?? 0;
                }
            }
            return queries === length;
        }
        function bodyFor(id, type) {
            const settings = plan.bodyFields;
            const owner = type.slice(9, -4);
            if (!settings || owner.length !== 48) return;
            const list = (v) => v?.object === id && v.variableType === 'list';
            const own = (v) => list(v) && v.id?.startsWith('ers0r' + owner);
            const direct = lists.filter(own);
            if (direct.length) {
                if (direct.length === 1 && direct[0].array?.length === settings.length)
                    return { ...settings, id: direct[0].id };
                return;
            }
            // 시간·카메라와 한 목록을 쓸 때 저장기가 기록한 원래 몸체의 시작 칸을 읽는다.
            if (!moved) {
                moved = [];
                const cell = lists.find((v) => v.id === 'erinfo' && v.variableType === 'list')?.array?.[0]
                    ?.data;
                try {
                    const info = JSON.parse(cell);
                    if (info?.v === 3 && Array.isArray(info.moved)) moved = info.moved;
                } catch {}
            }
            const rows = moved.filter((item) => own(item?.v));
            if (rows.length !== 1 || !Array.isArray(rows[0].src)) return;
            const [kind, head, offset, count] = rows[0].src;
            if (kind !== 'p' || !Number.isSafeInteger(offset) || offset < 0 || count !== settings.length)
                return;
            const packed = lists.filter((v) => list(v) && v.id === head);
            if (packed.length !== 1 || !(packed[0].array?.length >= offset + count)) return;
            return {
                id: head,
                slot: offset + settings.slot,
                ticket: offset + settings.ticket,
                before: settings.before ? offset + settings.before : 0,
            };
        }
        let groups = 0,
            outputs = 0;
        const objects = p.objects.map((o) => {
            if (typeof o.script !== 'string' || !o.script.includes(back ? marker : 'func_' + key)) return o;
            // 자동 백업은 좌표 선택지 변환을 마친 각도 질의만 처리한다.
            if (recovery && (!o.script.includes('면 각도') || o.script.includes('entryroot_world_')))
                return o;
            const rows = JSON.parse(o.script);
            const before = groups;
            function scan(list, repeating = false) {
                const out = [];
                for (let i = 0; i < list.length; i++) {
                    const b = list[i];
                    if (paired(b)) {
                        const previous = back && expandPair(b);
                        if (previous) {
                            out.push(...previous);
                            groups++;
                            outputs += previous.length - 1;
                        } else out.push(b);
                        continue;
                    }
                    if (b.id?.startsWith(marker)) {
                        const old = back && restore(b);
                        if (old) {
                            out.push(...old);
                            groups++;
                            outputs += old.length - (/^erqv1[hd]_/.test(b.id) ? 1 : 0);
                        } else out.push(b);
                        continue;
                    }
                    if (!back && repeating && plan.rayMemo?.angle && memo[0].array?.length >= 18) {
                        const selected = slopeQuery(b, type, o.id, normal, lists);
                        if (selected && names.has(selected.value.type)) {
                            const body = bodyFor(o.id, selected.value.type),
                                seed = hash(o.id + '/' + b.id);
                            if (body?.before && !seeds.has(seed) && !o.script.includes(marker + seed)) {
                                out.push(
                                    ...make(entry.block, cursor, seed, [selected], null, body, plan.rayMemo),
                                );
                                seeds.add(seed);
                                groups++;
                                outputs++;
                                continue;
                            }
                        }
                    }
                    const first = !back && !recovery && inspect(b, type, normal);
                    if (first && names.has(first.value.type)) {
                        const items = [{ ...first, statement: b }];
                        for (let j = i + 1; j < list.length; j++) {
                            const r = inspect(list[j], type, normal);
                            if (!r || r.key !== first.key) break;
                            items.push({ ...r, statement: list[j] });
                        }
                        if (items.length >= 3 && items.length <= 128) {
                            const seed = hash(o.id + '/' + b.id);
                            if (!seeds.has(seed) && !o.script.includes(marker + seed)) {
                                seeds.add(seed);
                                const previous = signal(out.at(-1), first, hit, normal, names)
                                    ? out.pop()
                                    : null;
                                const body = previous && bodyFor(o.id, first.value.type);
                                const cache =
                                    body &&
                                    repeating &&
                                    memo[0].array?.length >= 18 &&
                                    alone(items.length + 1) &&
                                    plan.rayMemo;
                                out.push(...make(entry.block, cursor, seed, items, previous, body, cache));
                                i += items.length - 1;
                                groups++;
                                outputs += items.length;
                                continue;
                            }
                        }
                        out.push(...items.map((v) => v.statement));
                        i += items.length - 1;
                        continue;
                    }
                    if (b.statements?.length) {
                        const loop =
                            repeating || ['repeat_inf', 'repeat_basic', 'repeat_while_true'].includes(b.type);
                        b.statements = b.statements.map((t) => (Array.isArray(t) ? scan(t, loop) : t));
                    }
                    out.push(b);
                }
                return out;
            }
            const body = rows.map((t) => scan(t));
            return before === groups ? o : { ...o, script: JSON.stringify(body) };
        });
        return groups
            ? { artifact: { ...p, objects }, changed: true, detail: { groups, outputs } }
            : untouched;
    }
    return {
        id: 'entryroot.trace-reads/v1',
        immutable: true,
        savedForm: true,
        backup: (p) => visit(p, false, true).artifact,
        transform: (p) => visit(p, false),
        reproject: (p) => visit(p, true),
    };
}
