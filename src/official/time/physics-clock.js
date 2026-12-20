'use strict';

// 시간을 쓰는 물체에만 수신 직전의 배율 확인을 넣는다. 편집기와 저장본이 같은 순정 블록을 쓴다.
(() => {
    const key = Symbol.for('entryroot.time-motion/1');
    if (globalThis[key]) return;
    const time = 'a34a99e1b296d4d8ee0dcf1c',
        physics = 'fe696b9d5d854dc962e09833';
    const shared = 'ers0s' + time + '0000',
        signal = 'ers0m' + physics + '0000';
    const stamp = 'erpt1';
    const field = { slot: 22, ticket: 32, active: 33, mid: 48 };
    const parse = (rows) => (typeof rows === 'string' ? JSON.parse(rows) : rows);
    const role = (prefix, id) => new RegExp('^ers0(g?)' + prefix + '([a-f0-9]{24})' + id + '$');
    const receive = role(physics, '001a'),
        sample = role(time, '000c');
    const motor = role(physics, '0005'),
        shapeCall = role(physics, '000r');
    const internal = new RegExp('^ers0g?(?:' + physics + '|' + time + ')(?:[a-f0-9]{24})?[0-9a-z]{4}$');
    const row = (prefix, id) => new RegExp('^ers0r' + prefix + '([a-f0-9]{24})' + id + '$');
    const bodyRow = row(physics, '0000'),
        timeRow = row(time, '0001');
    const slot = (b, name) => b.params[globalThis.Entry.block[b.type].paramsKeyMap[name]];
    const handler = (hat, id) => hat?.type === 'when_message_cast' && slot(hat, 'VALUE') === id;
    const fnId = (b) => (b?.type?.startsWith('func_') ? b.type.slice(5) : '');
    const only = (threads, test) => {
        let found;
        for (const t of threads)
            if (test(t)) {
                if (found) return;
                found = t;
            }
        return found;
    };

    // 사용자 함수가 만드는 몸체와 복제본도 원본 스크립트의 등록 경로를 따른다.
    function movement(threads, lookup) {
        let body = false,
            collider = false;
        const seen = new Set();
        const visit = (node) => {
            if (!node || typeof node !== 'object' || (body && collider)) return;
            if (Array.isArray(node)) return node.forEach(visit);
            if (typeof node.getBlocks === 'function' && !node.type) return visit(node.getBlocks());
            const id = fnId(node);
            if (id && !seen.has(id)) {
                seen.add(id);
                if (motor.test(id)) body = true;
                else if (shapeCall.test(id)) collider = true;
                else if (!internal.test(id)) {
                    const content = lookup(id)?.content;
                    if (content) visit(content.getThreads ? content.getThreads() : parse(content));
                }
            }
            visit(node.params);
            visit(node.statements);
        };
        visit(threads);
        return body ? (collider ? 'solid' : 'free') : null;
    }

    function instructions(link, mode) {
        let serial = 0;
        const next = () => stamp + link.token + (++serial).toString(36);
        const emit = (type, args = {}, branch = null) => {
            const schema = globalThis.Entry.block[type];
            const params = schema.params.map((p, i) => schema.def?.params?.[i] ?? p.value ?? null);
            for (const [name, value] of Object.entries(args)) {
                const index = schema.paramsKeyMap[name];
                if (!Number.isInteger(index)) throw Error('TIME_MOTION_INPUT');
                params[index] = value;
            }
            if (branch && schema.statements.length !== 1) throw Error('TIME_MOTION_BRANCH');
            return { id: next(), type, params, statements: branch ? [branch] : [] };
        };
        const number = (n) => emit('number', { NUM: String(n) });
        const read = (list, n) => emit('value_of_index_from_list', { LIST: list, INDEX: number(n) });
        const clear = (n) =>
            emit('change_value_list_index', { LIST: link.body, INDEX: number(n), DATA: number(0) });
        const test = (a, op, b) =>
            emit('boolean_basic_operator', { LEFTHAND: a, OPERATOR: op, RIGHTHAND: b });
        const when = (condition, body) => emit('_if', { BOOL: condition }, body);
        // 같은 틱의 시간 표본이 먼저 왔으면 수신 번호가 이미 같아진다.
        const call = link.call.toJSON?.(false) || link.call;
        const apply = {
            id: next(),
            type: 'func_' + link.apply,
            statements: [],
            params: call.params.map((p) => (p?.type ? { ...p, id: next() } : p)),
        };
        const sync = when(test(read(link.clock, 14), 'NOT_EQUAL', read(shared, 16)), [apply]);
        // 이동을 나눠 보여 주던 잔량과 아직 적용하지 않은 이동 표본만 버린다. 정지 중 접촉과 속도는 보존한다.
        if (mode === 'free')
            return [
                sync,
                when(test(read(link.clock, 2), 'EQUAL', number(0)), [clear(field.mid), clear(field.slot)]),
            ];
        const pending = emit('boolean_and_or', {
            LEFTHAND: test(read(link.body, field.slot), 'LESS', number(0)),
            OPERATOR: 'OR',
            RIGHTHAND: test(read(link.body, field.active), 'EQUAL', number(1)),
        });
        const stop = when(test(read(link.clock, 2), 'EQUAL', number(0)), [
            clear(field.mid),
            when(pending, [clear(field.slot), clear(field.ticket)]),
        ]);
        return [sync, stop];
    }

    function bindings(variables, hasFunction) {
        const byObject = new Map();
        const width = (v) => (v.getArray?.() ?? v.array)?.length;
        let found = false;
        for (const v of variables) {
            const id = v.id_ ?? v.id,
                owner = v.object_ ?? v.object;
            if (id === shared) {
                if (found || owner || width(v) !== 20) return null;
                found = true;
            }
            if (!owner) continue;
            const body = bodyRow.exec(id);
            if (!body && !timeRow.test(id)) continue;
            const spec = byObject.get(owner) || {};
            if (body) {
                if (spec.body || width(v) !== 55) spec.ambiguous = true;
                spec.body = id;
                spec.token = body[1];
            } else {
                if (spec.clock || width(v) !== 42) spec.ambiguous = true;
                spec.clock = id;
                spec.timeToken = timeRow.exec(id)[1];
            }
            byObject.set(owner, spec);
        }
        if (!found) return null;
        return (objectId, threads) => {
            const link = byObject.get(objectId);
            if (!link?.body || !link.clock || link.ambiguous) return;
            const when = (t) =>
                handler(t[0], 'ers0m' + time + '0000') && t.length === 2 && sample.test(fnId(t[1]));
            const call = only(threads, when)?.[1];
            const receiver = only(threads, isReceiver);
            if (!call || !receiver) return;
            const sourceId = fnId(call),
                targetId = fnId(receiver.at(-1));
            const [, grouped, token] = sample.exec(sourceId);
            const [, joint, bodyToken] = receive.exec(targetId);
            if ((!grouped && token !== link.timeToken) || (!joint && bodyToken !== link.token)) return;
            const apply = sourceId.slice(0, -4) + '0006';
            if (!hasFunction(sourceId) || !hasFunction(targetId) || !hasFunction(apply)) return;
            return { ...link, receiver, call, apply };
        };
    }

    const isReceiver = (t) => handler(t[0], signal) && receive.test(fnId(t.at(-1)));
    function shape(b) {
        return Array.isArray(b)
            ? b.map(shape)
            : b?.type
              ? [b.type, shape(b.params || []), shape(b.statements || [])]
              : b;
    }
    function project(source, restore) {
        const same = { artifact: source, changed: false };
        if (!source?.variables?.some((v) => v.id === shared) || !source.functions || !source.objects)
            return same;
        const names = new Map(source.functions.map((f) => [f.id, f]));
        const bind = bindings(source.variables, (id) => names.has(id));
        if (!bind) return same;
        let changed = false;
        const objects = source.objects.map((o) => {
            if (!o.script || (typeof o.script === 'string' && !o.script.includes(signal))) return o;
            const code = parse(o.script);
            const link = bind(o.id, code);
            if (!link) return o;
            const t = link.receiver;
            let rows = [];
            if (restore) {
                if (t.length !== 4 || !t[1].id?.startsWith(stamp + link.token)) return o;
                const found = JSON.stringify(shape(t.slice(1, -1)));
                if (
                    !['free', 'solid'].some(
                        (mode) => JSON.stringify(shape(instructions(link, mode))) === found,
                    )
                )
                    return o;
            } else {
                if (t.length !== 2) return o;
                const mode = movement(code, (id) => names.get(id));
                if (!mode) return o;
                rows = instructions(link, mode);
            }
            const next = code.slice();
            next[code.indexOf(t)] = [t[0], ...rows, t.at(-1)];
            changed = true;
            return { ...o, script: typeof o.script === 'string' ? JSON.stringify(next) : next };
        });
        return changed ? { artifact: { ...source, objects }, changed } : same;
    }

    // 실행기의 머리만 교체해 작성 보드와 자동 저장 원본은 건드리지 않는다.
    function execution(Entry, hat, rows) {
        function build(row, thread, next) {
            if (!row?.type) return row;
            const block = Object.create(Entry.Block.prototype);
            const statements = (row.statements || []).map((body) => {
                const arm = Object.create(Entry.Thread.prototype);
                const contents = body.map((b, i) => build(b, arm, () => contents[i + 1] || null));
                return Object.assign(arm, {
                    parent: block,
                    getCode: () => thread.getCode(),
                    getBlock: (i) => contents[i],
                    getBlocks: () => contents.slice(),
                    getFirstBlock: () => contents[0],
                });
            });
            return Object.assign(block, {
                id: row.id,
                type: row.type,
                data: row,
                thread,
                statements,
                params: row.params.map((p) => build(p, thread, () => null)),
                view: hat.view,
                getNextBlock: next,
                getSchema: () => Entry.block[row.type],
            });
        }
        const body = rows.map((row, i) => build(row, hat.thread, () => body[i + 1] || hat.getNextBlock()));
        return Object.assign(Object.create(Entry.Block.prototype), {
            id: hat.id,
            type: hat.type,
            params: hat.params,
            statements: hat.statements,
            thread: hat.thread,
            view: hat.view,
            getSchema: () => hat.getSchema(),
            getNextBlock: () => body[0],
        });
    }

    function live(Entry) {
        let bind;
        const starts = new WeakMap();
        return (id, entity, result) => {
            if (id !== signal) return;
            if (bind === undefined) {
                const vc = Entry.variableContainer;
                bind = bindings(vc.lists_, (id) => !!vc.getFunction(id));
            }
            if (!bind) return;
            for (const e of result) {
                const hat = e.scope.block;
                if (!starts.has(hat)) {
                    const owner = (e.entity || entity).parent;
                    const threads = owner.script.getThreads().map((t) => t.getBlocks());
                    const link = bind(owner.id, threads);
                    const mode =
                        link?.receiver[0] === hat &&
                        link.receiver.length === 2 &&
                        movement(threads, (name) => Entry.variableContainer.getFunction(name));
                    starts.set(hat, mode ? execution(Entry, hat, instructions(link, mode)) : null);
                }
                if (starts.get(hat)) e.scope.block = starts.get(hat);
            }
        };
    }

    let installed;
    const install = () =>
        (installed ||= globalThis[Symbol.for('entryroot.artifact-compiler/1')]?.register({
            id: 'entryroot.motion-clock/v1',
            immutable: true,
            transform: (p) => project(p, false),
            backup: (p) => project(p, false).artifact,
            reproject: (p) => project(p, true),
        }));
    Object.defineProperty(globalThis, key, { value: Object.freeze({ install, live }) });
})();
