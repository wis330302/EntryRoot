'use strict';

// 배율 명령을 누적하던 저장본을 고정 상태로 옮긴다. 편집된 생성 함수가 있으면 작품 전체를 유지한다.
(() => {
    const compiler = globalThis[Symbol.for('entryroot.artifact-compiler/1')];
    const forms = globalThis[Symbol.for('entryroot.time-control-forms/1')];
    const key = Symbol.for('entryroot.time-control-upgrade/1');
    if (!compiler || !forms || globalThis[key]) return;
    const { to, pool } = forms;
    const next = to.hash.slice(0, 24),
        targetId = 'ers0s' + next + '0000';
    // 상태 배치가 같은 판끼리도 실제로 생성한 함수 본문은 다를 수 있다.
    const versions = new Map(
        [forms.from, ...(forms.older || [])].map((v) => [
            'ers0s' + v.hash.slice(0, 24) + '0000',
            { ...forms.from, ...v },
        ]),
    );
    const parse = (data) => (typeof data === 'string' ? JSON.parse(data) : data);
    const pack = (original, data) => (typeof original === 'string' ? JSON.stringify(data) : data);
    const pattern = (prefix) => new RegExp('^ers0(g?)' + prefix + '([a-f0-9]{24})?([0-9a-z]{4})$');
    const updated = pattern(next);
    const identify = (parts) => ({
        kind: parts[1] || (parts[2] ? 'o' : 's'),
        token: parts[2] || '',
        suffix: parts[3],
    });
    const calls = new RegExp('^func_ers0g?' + next);
    const requireShape = (ok, reason) => {
        if (!ok) throw new Error(reason);
    };
    const unchanged = (artifact, status) => ({ artifact, changed: false, detail: { status } });
    const shape = (b) => {
        if (!b || typeof b !== 'object') return b;
        if (Array.isArray(b)) return b.map(shape);
        const inputs = (b.params || []).map(shape);
        while (inputs.length && inputs.at(-1) === null) inputs.pop();
        return [b.type, inputs, shape(b.statements || [])];
    };
    const signature = (fn) =>
        JSON.stringify([
            fn.type,
            !!fn.useLocalVariables,
            (fn.localVariables || []).map((v) => [v.id, v.name, String(v.value)]),
            shape(parse(fn.content)),
        ]);
    const visit = (value, fn) => {
        if (!value || typeof value !== 'object') return;
        if (Array.isArray(value)) return value.forEach((item) => visit(item, fn));
        fn(value);
        visit(value.params, fn);
        visit(value.statements, fn);
    };

    // 한 공유 함수 안의 오브젝트별 갈래를 보존한다. 번호가 불명확하면 순서를 추정하지 않는다.
    const owners = (model, meta, sprites, groups, address) => {
        const root = parse(model.content)[0][0],
            order = [];
        const read = (body) => {
            const guard =
                meta.kind === 'g' &&
                body.find((b) => {
                    const test = b.type === 'if_else' && b.params?.[0];
                    return (
                        test?.type === 'boolean_basic_operator' &&
                        test.params[1] === 'LESS_OR_EQUAL' &&
                        test.params[0]?.type === 'stringParam_' + model.id + 'p0'
                    );
                });
            if (guard) {
                requireShape(guard.statements.length === 2, 'TIME_OWNER_DISPATCH');
                const left = read(guard.statements[0]);
                const split = { ...guard, statements: [] };
                const expected = [
                    'if_else',
                    [
                        [
                            'boolean_basic_operator',
                            [
                                ['stringParam_' + model.id + 'p0', [], []],
                                'LESS_OR_EQUAL',
                                ['text', [String(order.length - 1)], []],
                            ],
                            [],
                        ],
                    ],
                    [],
                ];
                requireShape(
                    JSON.stringify(shape(split)) === JSON.stringify(expected),
                    'TIME_OWNER_DISPATCH',
                );
                return { split, branches: [left, read(guard.statements[1])] };
            }
            const ids = new Set();
            visit(body, (node) => {
                for (const p of node.params || []) {
                    const m = typeof p === 'string' && address.exec(p);
                    if (m) ids.add(m[1]);
                }
            });
            const token = meta.kind === 'o' ? meta.token : [...ids][0];
            requireShape(ids.size <= 1 && (!token || sprites.has(token)), 'TIME_OWNER_MISSING');
            order.push(token);
            return { token, owner: sprites.get(token) };
        };
        const tree = read(meta.kind === 'g' ? root.statements?.[0] : [root]);
        if (meta.kind === 'g' && order.some(Boolean)) {
            const list = order.join('/');
            requireShape(
                order.every(Boolean) &&
                    new Set(order).size === order.length &&
                    (!groups.has(meta.token) || groups.get(meta.token) === list),
                'TIME_OWNER_CONFLICT',
            );
            groups.set(meta.token, list);
        }
        return tree;
    };
    function materialize(version, meta, tree) {
        const prefix = version.hash.slice(0, 24);
        const { kind, token, suffix } = meta;
        const [type, locals, root] = version.functions[kind + suffix];
        const id = 'ers0' + (kind === 'g' ? 'g' : '') + prefix + token + suffix;
        let serial = 0;
        const stamp = () => id + 'm' + (++serial).toString(36);
        const bind = (v, leaf) =>
            typeof v !== 'string'
                ? v
                : v === '@owner'
                  ? leaf.owner
                  : v
                        .replaceAll('@p', prefix)
                        .replaceAll('@g', token)
                        .replaceAll('@t', leaf.token || token);
        const decode = (index, leaf) => {
            if (typeof index !== 'number') return Array.isArray(index) ? index[0] : bind(index, leaf);
            const [name, args, branches = []] = pool[index];
            const sub = (item) => decode(item, leaf);
            return {
                id: stamp(),
                type: bind(name, leaf),
                params: args.map(sub),
                statements: branches.map((t) => t.map(sub)),
            };
        };
        const create = (tree) => {
            if (!tree.branches) return decode(root, tree);
            const programs = new Map();
            const expand = (branch) => {
                if (branch.branches) branch.branches.forEach(expand);
                else programs.set(branch, decode(root, branch));
            };
            expand(tree);
            const select = (branch, start, end) => {
                if (!branch.branches) return programs.get(branch).statements[0].slice(start, end);
                const split = JSON.parse(JSON.stringify(branch.split));
                visit(split, (b) => {
                    b.id = stamp();
                    if (b.type?.startsWith('stringParam_')) b.type = 'stringParam_' + id + 'p0';
                });
                split.statements = branch.branches.map((b) => select(b, start, end));
                return [split];
            };
            // 공통 명령의 실행 순서를 유지하고, 오브젝트마다 다른 연속 구간만 분기한다.
            const [first, ...others] = programs.values();
            const body = first.statements[0],
                result = [];
            const shared = body.map((b, i) => {
                const key = JSON.stringify(shape(b));
                return others.every((p) => JSON.stringify(shape(p.statements[0][i])) === key);
            });
            for (let i = 0; i < body.length;) {
                if (shared[i]) result.push(body[i++]);
                else {
                    const start = i++;
                    while (i < body.length && !shared[i]) i++;
                    result.push(...select(tree, start, i));
                }
            }
            first.statements[0] = result;
            return first;
        };
        return {
            id,
            type,
            useLocalVariables: !!locals.length,
            localVariables: locals.map(([key, name, value]) => ({ id: bind(key, tree), name, value })),
            content: JSON.stringify([[create(tree)]]),
        };
    }

    function upgrade(source) {
        const matches = source?.variables?.filter((v) => versions.has(v?.id));
        if (!matches?.length) return unchanged(source, 'UNCHANGED');
        requireShape(
            matches.length === 1 && !source.variables.some((v) => v.id === targetId),
            'TIME_MIXED_GENERATIONS',
        );
        const [previous] = matches;
        const sourceId = previous.id,
            from = versions.get(sourceId),
            old = from.hash.slice(0, 24);
        const binding = pattern(old),
            address = new RegExp('^ers0r' + old + '([a-f0-9]{24})0001$');
        const flow = globalThis[Symbol.for('entryroot.flow-choices/1')];
        const opened = flow?.reprojectPrevious?.(source, targetId, previous, from.hash);
        if (!opened) return unchanged(source, 'NOT_CONFIGURED');
        requireShape(opened.changed || opened.code === 'NO_EXACT_HELPER_CALL', 'TIME_REPEAT_UNVERIFIED');
        const input = opened.changed ? opened.project : source;
        const sprites = new Map(),
            groups = new Map(),
            names = new Map();
        const record = (id) => {
            requireShape(!names.has(id), 'TIME_ID_CONFLICT');
            names.set(id, id.replace(old, next));
            return names.get(id);
        };
        const system = input.objects.find((o) => o.id === 'ers0o' + old + '0000');
        const message = input.messages?.find((m) => m.id === 'ers0m' + old + '0000');
        if (system || message) {
            const code = system && parse(system.script);
            requireShape(
                system?.objectType === 'textBox' &&
                    message &&
                    code.some(
                        (t) =>
                            t[0]?.type === 'when_run_button_click' &&
                            t[1]?.type === 'func_ers0' + old + '0002' &&
                            t[2]?.statements?.[0]?.some(
                                (b) => b.type === 'message_cast' && b.params?.includes(message.id),
                            ),
                    ),
                'TIME_SYSTEM_EDITED',
            );
            record(system.id);
            record(message.id);
        }
        const commandCount = (previous.array?.length - from.shared.length) / 4;
        const nextActor = Number(previous.array?.[11]?.data);
        const first = Number(previous.array?.[13]?.data);
        requireShape(
            Number.isSafeInteger(commandCount) &&
                commandCount >= 0 &&
                Number.isSafeInteger(first) &&
                first >= 0 &&
                first <= commandCount &&
                Number(previous.array?.[15]?.data) === commandCount &&
                Number.isSafeInteger(nextActor) &&
                nextActor >= 0,
            'TIME_COMMAND_COUNT',
        );
        const variables = input.variables.map((v) => {
            const match = address.exec(v.id);
            if (!match && v.id !== sourceId) return v;
            const [a, b] = match ? [from.own, to.own] : [from.shared, to.shared];
            const cells = v.array;
            requireShape(
                v.variableType === 'list' &&
                    Array.isArray(cells) &&
                    (match ? cells.length === a.length : !v.object && cells.length >= a.length) &&
                    a.every((label, i) => i % 2 || cells[i]?.data === label),
                'TIME_STATE_LAYOUT',
            );
            // 옛 저장본 끝에 남은 정상 명령은 시작 때도 재생하지 않는 이력이다.
            for (let i = a.length; i < cells.length; i += 4) {
                const [scope, sender, action, value] = cells.slice(i, i + 4).map((c) => Number(c.data));
                requireShape(
                    [1, 2].includes(scope) &&
                        Number.isSafeInteger(sender) &&
                        sender > 0 &&
                        sender <= nextActor &&
                        [1, 2, 3].includes(action) &&
                        value >= 0 &&
                        value <= 8,
                    'TIME_COMMAND_EDITED',
                );
            }
            if (match) {
                requireShape(
                    !sprites.has(match[1]) && input.objects.some((o) => o.id === v.object),
                    'TIME_STATE_OWNER',
                );
                const handle = Number(cells[3].data),
                    seen = Number(cells[13].data);
                requireShape(
                    Number.isSafeInteger(handle) &&
                        handle >= 0 &&
                        handle <= nextActor &&
                        Number.isSafeInteger(seen) &&
                        seen >= 0 &&
                        seen <= commandCount,
                    'TIME_RECEIPT_EDITED',
                );
                sprites.set(match[1], v.object);
            }
            const array = b.map((value, i) =>
                a[i - (i % 2)] === b[i - (i % 2)] && (match ? i !== 13 : i < 10) ? cells[i] : { data: value },
            );
            return { ...v, id: record(v.id), array };
        });
        const retained = [],
            generated = new Map(),
            requested = [];
        const needs = (meta, tree) => {
            const key = meta.kind + meta.token + meta.suffix;
            if (generated.has(key)) return;
            const model = materialize(to, meta, tree);
            generated.set(key, model);
            visit(parse(model.content), (node) => {
                if (!calls.test(node.type)) return;
                const parts = updated.exec(node.type.slice(5));
                requireShape(parts, 'TIME_DEPENDENCY_ID');
                const target = identify(parts);
                requireShape(
                    target.kind === meta.kind &&
                        target.token === meta.token &&
                        to.functions[target.kind + target.suffix],
                    'TIME_DEPENDENCY_OWNER',
                );
                requested.push([target, tree]);
            });
        };
        for (const fn of input.functions) {
            const parts = binding.exec(fn.id);
            if (!parts) {
                retained.push(fn);
                continue;
            }
            const meta = identify(parts);
            requireShape(meta.kind !== 'g' || meta.token, 'TIME_OWNER_MISSING');
            const key = meta.kind + meta.suffix;
            requireShape(from.functions[key], 'TIME_MODEL_UNKNOWN');
            const tree = owners(fn, meta, sprites, groups, address);
            requireShape(signature(fn) === signature(materialize(from, meta, tree)), 'TIME_MODEL_EDITED');
            if (to.functions[key]) {
                record(fn.id);
                needs(meta, tree);
            }
        }
        for (const [meta, tree] of requested) needs(meta, tree);
        const rewrite = (original) => {
            if (typeof original === 'string' && !original.includes(old)) return original;
            const code = JSON.parse(JSON.stringify(parse(original)));
            visit(code, (b) => {
                if (b.type?.startsWith('func_')) {
                    const id = b.type.slice(5);
                    requireShape(!binding.test(id) || names.has(id), 'TIME_MODEL_REFERENCED');
                    if (names.has(id)) b.type = 'func_' + names.get(id);
                }
                if (!['text', 'number', 'function_field_label'].includes(b.type)) {
                    b.params = (b.params || []).map((v) => {
                        if (!names.has(v)) return v;
                        // 위치나 의미가 바뀐 내부 칸을 작품이 직접 사용하면 자동 전환을 보류한다.
                        if (v === sourceId || address.test(v)) {
                            const keys = globalThis.Entry.block[b.type]?.paramsKeyMap;
                            const item = b.params[keys?.INDEX];
                            const i = ['text', 'number'].includes(item?.type)
                                ? Number(item.params?.[0])
                                : NaN;
                            requireShape(
                                b.type === 'value_of_index_from_list' &&
                                    b.params[keys?.LIST] === v &&
                                    Number.isInteger(i) &&
                                    i > 0 &&
                                    (v === sourceId
                                        ? i <= 10
                                        : i <= from.own.length && ![3, 4, 13, 14].includes(i)),
                                'TIME_INTERNAL_REFERENCE',
                            );
                        }
                        return names.get(v);
                    });
                }
            });
            return pack(original, code);
        };
        const functions = retained
            .map((f) => ({ ...f, content: rewrite(f.content) }))
            .concat([...generated.values()]);
        const objects = input.objects.map((o) => ({
            ...o,
            id: names.get(o.id) || o.id,
            script: rewrite(o.script),
        }));
        const messages = (input.messages || []).map((m) =>
            names.has(m.id) ? { ...m, id: names.get(m.id) } : m,
        );
        for (const list of [functions, objects, variables, messages]) {
            requireShape(new Set(list.map((x) => x.id)).size === list.length, 'TIME_ID_CONFLICT');
        }
        const converted = { ...input, functions, objects, variables, messages };
        return {
            artifact: opened.compileCurrent(converted),
            changed: true,
            detail: { status: 'TIME_STATE_UPDATED', functions: generated.size, objects: sprites.size },
        };
    }
    const transform = Object.freeze({
        id: 'entryroot.official-time-state/v1',
        immutable: true,
        transform: (artifact) => ({ artifact }),
        needsReconcile: (entry) =>
            [...versions.keys()].some((id) => entry.variableContainer?.getList?.(id)) ||
            !!entry.variableContainer?.lists_?.some((v) => versions.has(v.id_)),
        reproject(source) {
            try {
                return upgrade(source);
            } catch (error) {
                return unchanged(source, error.message || 'TIME_STATE_UNVERIFIED');
            }
        },
    });
    let registered = false;
    Object.defineProperty(globalThis, key, {
        value: Object.freeze({ install: () => (registered ||= compiler.register(transform)) }),
    });
})();
