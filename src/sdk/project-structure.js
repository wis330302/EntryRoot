'use strict';

(() => {
    const symbol = Symbol.for('entryroot.project-structure/1');
    if (globalThis[symbol]) return;

    const packageFunction = /^ers0(g?)([0-9a-f]{24})(?:[0-9a-f]{24})?[0-9a-z]{4}(?:o\d+)?$/;
    const service = /^ers0o([0-9a-f]{24})[0-9a-z]{4}$/;
    const signal = /^ers0m([0-9a-f]{24})[0-9a-z]{4}$/;
    const resource = /^ers0[rs]([0-9a-f]{24})(?:[0-9a-f]{24})?[0-9a-z]{4}$/;
    const flow = /^ers0[0-9a-f]{48}cadr$/;
    const flowState =
        /^ersfc[0-9a-f]{20}(?:counter|flow|credit|remaining|prepared|applied|start[xyrd]|target[xyrd])$/;
    const frame = 'erfpfn';
    const slot = /^(?:zcol)?zs_[0-9a-z]+$/;
    const autoField = /^(?:ers0[0-9a-f]{16}b[0-9a-z]+|ertri[0-9a-z]+_b[0-9a-z]+)$/;
    const field = (b) => b?.params?.[0];
    const call = (b) => (b?.type?.startsWith('func_') ? b.type.slice(5) : '');
    const literal = (b) =>
        (b?.type === 'number' || b?.type === 'text') &&
        b.params?.length === 1 &&
        !b.statements?.length &&
        /^\d+$/.test(String(field(b))) &&
        !b.comment;
    const block = (b) => b && typeof b === 'object' && !Array.isArray(b) && typeof b.type === 'string';
    const bare = (b) => !b.comment && b.type !== 'comment' && !b.extensions?.length;
    const check = (ok) => {
        if (!ok) throw new Error('작품의 코드 구조를 확인할 수 없습니다.');
    };
    const array = (data) => {
        const value = typeof data === 'string' ? JSON.parse(data) : data;
        check(Array.isArray(value));
        return value;
    };
    const list = (v) => (v == null || v === '' ? [] : array(v));
    const encode = (was, next) => (typeof was === 'string' ? JSON.stringify(next) : next);

    function visit(item, accept, depth = 0) {
        check(depth < 256);
        if (Array.isArray(item)) {
            for (const child of item) visit(child, accept, depth + 1);
        } else if (block(item)) {
            accept(item);
            if (item.params != null) {
                check(Array.isArray(item.params));
                visit(item.params, accept, depth + 1);
            }
            if (item.statements != null) {
                check(Array.isArray(item.statements) && item.statements.every(Array.isArray));
                visit(item.statements, accept, depth + 1);
            }
        }
    }
    function flatten(value) {
        const result = [];
        visit(value, (b) => {
            result.push(b);
        });
        return result;
    }

    function dictionary(nodes, ids) {
        const keys = new Map(),
            seen = new Set(),
            pending = [];
        for (const b of nodes) {
            const id = b.id;
            if (typeof id !== 'string') continue;
            const m = /^~([0-9a-z]+)(?:=([^.=~]+))?\.([\s\S]*)$/.exec(id);
            if (!m) {
                seen.add(id);
                continue;
            }
            if (m[2]) {
                if (keys.has(m[1]) || m[2].length < 23) return false;
                keys.set(m[1], m[2]);
            }
            pending.push([b, m[1], m[3]]);
        }
        for (const [b, key, tail] of pending) {
            const id = keys.get(key) + tail;
            if (!keys.has(key) || !tail || seen.has(id)) return false;
            seen.add(id);
            ids.set(b, id);
        }
        return true;
    }

    function indexProject(project) {
        const ids = new WeakMap(),
            byId = new Map(),
            calls = new Map(),
            rows = [];
        const readId = (b) => ids.get(b) ?? (typeof b?.id === 'string' ? b.id : '');
        let total = 0;
        for (const collection of ['functions', 'objects', 'variables', 'messages', 'tables']) {
            const key = collection === 'functions' ? 'content' : collection === 'objects' ? 'script' : null;
            const entries = list(project[collection]);
            entries.forEach((model, index) => {
                check(model && typeof model === 'object' && !Array.isArray(model));
                const id = model.id;
                const stored = key && model[key];
                const threads = key ? list(Array.isArray(stored) ? structuredClone(stored) : stored) : [];
                check(threads.every((t) => Array.isArray(t) && t.every(block)));
                const nodes = flatten(threads);
                total += nodes.length;
                check(total <= 500000);
                const row = {
                    id,
                    index,
                    collection,
                    key,
                    model,
                    threads,
                    nodes,
                    packages: new Set(),
                    valid: dictionary(nodes, ids),
                };
                if (typeof id === 'string' && id) byId.set(id, byId.has(id) ? null : row);
                for (const b of nodes) {
                    const ref = call(b);
                    if (!ref) continue;
                    if (!calls.has(ref)) calls.set(ref, []);
                    calls.get(ref).push({ row, b });
                }
                rows.push(row);
            });
        }
        const unique = (row) => row.valid && byId.get(row.id) === row;
        return { rows, total, readId, unique, byId, calls };
    }

    const sharedId = /^eri(?:[nv][0-9a-z]{3,}|[0-9a-z]{3})$/;
    const engineId = /^ere(?:[nv][0-9a-z]{3,}|[0-9a-z]{3})$/;
    const memberTarget = (m) => (m?.o?.k === 'w' ? m.o.d + 'o' + m.o.n : m?.o?.id);

    function standaloneState(moved, byId) {
        const row = byId.get('erstate'),
            table = row?.model;
        if (
            row?.collection !== 'variables' ||
            table.variableType !== 'list' ||
            table.visible ||
            table.object ||
            table.isCloud ||
            table.isRealTime ||
            !Array.isArray(table.array) ||
            !table.array.length ||
            !Array.isArray(moved) ||
            !moved.length
        )
            return false;
        const seen = new Set();
        let offset = 0;
        for (const { at, v, src } of moved) {
            if (
                !Number.isSafeInteger(at) ||
                at < 0 ||
                !resource.test(v?.id) ||
                seen.has(v.id) ||
                byId.has(v.id) ||
                v.visible ||
                v.object ||
                v.isCloud ||
                v.isRealTime ||
                !Array.isArray(src) ||
                src[1] !== offset
            )
                return false;
            if (src[0] === 'v' && src.length === 2 && v.variableType === 'variable') offset++;
            else if (
                src[0] === 't' &&
                src.length === 3 &&
                v.variableType === 'list' &&
                !v.array?.length &&
                Number.isSafeInteger(src[2]) &&
                src[2] > 0
            )
                offset += src[2];
            else return false;
            seen.add(v.id);
        }
        return (
            offset === table.array.length && table.array.every((cell) => cell && Object.hasOwn(cell, 'data'))
        );
    }

    function savedGroups(byId) {
        const record = byId.get('erinfo'),
            item = record?.model;
        if (
            record?.collection !== 'variables' ||
            item.variableType !== 'list' ||
            item.visible ||
            item.array?.length !== 1
        )
            return null;
        try {
            const meta = JSON.parse(item.array[0].data);
            if (
                ![1, 2, 3].includes(meta?.v) ||
                !Array.isArray(meta.engines) ||
                !Array.isArray(meta.members) ||
                !Array.isArray(meta.columns) ||
                !Array.isArray(meta.owners)
            )
                return null;
            const ops = new Map(),
                members = new Map();
            for (const [id, group] of meta.members) {
                if (
                    !sharedId.test(id) ||
                    !Array.isArray(group) ||
                    !group.length ||
                    members.has(id) ||
                    group.some(
                        (m) => !packageFunction.test(memberTarget(m)) || !meta.owners.includes(m.owner),
                    )
                )
                    return null;
                members.set(id, group);
            }
            for (const e of meta.engines) {
                if (
                    !engineId.test(e?.id) ||
                    ops.has(e.id) ||
                    !Array.isArray(e.ops) ||
                    !e.ops.length ||
                    e.ops.some(
                        (op) =>
                            !(packageFunction.test(op?.id) || members.has(op?.id)) ||
                            !Number.isSafeInteger(op.n) ||
                            op.n < 0 ||
                            !['normal', 'value'].includes(op.t),
                    )
                )
                    return null;
                ops.set(e.id, e.ops);
            }
            const direct = new Map();
            for (const item of meta.folds?.f || []) {
                if (item.call === undefined) continue;
                if (
                    !/^eri[nv]0[0-9a-z]{3,}$/.test(item.call) ||
                    direct.has(item.call) ||
                    byId.has(item.id) ||
                    !(members.has(item.id) || /^ers0g[0-9a-f]{48}[0-9a-z]{4}o\d+$/.test(item.id))
                )
                    return null;
                direct.set(item.call, item.id);
            }
            const standalone =
                !ops.size &&
                !members.size &&
                !meta.owners.length &&
                !meta.columns.length &&
                !meta.cohorts?.length &&
                !meta.bundles?.length &&
                standaloneState(meta.moved, byId);
            const renamed = new Map(
                Array.isArray(meta.renamed)
                    ? meta.renamed.filter(
                          (pair) =>
                              Array.isArray(pair) && packageFunction.test(pair[0]) && Array.isArray(pair[1]),
                      )
                    : [],
            );
            const moved = Array.isArray(meta.moved) ? meta.moved.filter((p) => p?.v?.id === tickId) : [];
            const state = byId.get('erstate'),
                tick = moved.length === 1 ? moved[0] : null;
            const offset = tick?.src?.[1];
            const tickSlot =
                tick?.v.variableType === 'variable' &&
                !tick.v.object &&
                !tick.v.visible &&
                !byId.has(tickId) &&
                tick.src?.length === 2 &&
                tick.src[0] === 'v' &&
                Number.isSafeInteger(offset) &&
                offset >= 0 &&
                state?.collection === 'variables' &&
                state.model.variableType === 'list' &&
                !state.model.visible &&
                !state.model.object &&
                Array.isArray(state.model.array) &&
                offset < state.model.array.length
                    ? offset + 1
                    : 0;
            const clocks = packedClocks(meta.sys, byId);
            return {
                ops,
                members,
                direct,
                standalone,
                renamed,
                tickSlot,
                clocks,
                owners: meta.owners,
                stride: meta.columns.length,
                version: meta.v,
            };
        } catch {
            return null;
        }
    }

    function dispatchTree(row, ops) {
        const root = row.nodes[0],
            value = root.type === 'function_create_value';
        if (ops.some((op) => (op.t === 'value') !== value)) return false;
        const split = (body, lo, hi) => {
            if (!Array.isArray(body)) return false;
            if (lo === hi) return true;
            const gate = body[0],
                test = field(gate),
                cut = test?.params?.[2],
                n = Number(field(cut));
            return (
                body.length === 1 &&
                gate.type === 'if_else' &&
                gate.statements?.length === 2 &&
                test?.type === 'boolean_basic_operator' &&
                field(test)?.type === 'stringParam_' + row.id + 'p0' &&
                test.params[1] === 'LESS_OR_EQUAL' &&
                literal(cut) &&
                n >= lo &&
                n < hi &&
                split(gate.statements[0], lo, n) &&
                split(gate.statements[1], n + 1, hi)
            );
        };
        return split(root.statements?.[0], 0, ops.length - 1);
    }

    const packageKey = (id) => (flow.test(id) ? null : packageFunction.exec(id)?.[2]);
    const functionStem = (id) =>
        /^(ers0g?(?:[0-9a-f]{24}){1,2}[0-9a-z]{4}(?:o\d+)?)b[0-9a-z]+$/.exec(id)?.[1];
    function upgradedStem(id, node) {
        const match = /^(ers0g?[0-9a-f]{48}[0-9a-z]{4})(rr|rm|cf)[0-9a-z]+$/.exec(id);
        if (match?.[2] === 'cf' && !['value_of_index_from_list', 'calc_basic', 'text'].includes(node.type))
            return;
        return match?.[1];
    }
    const header = (row) =>
        row.threads.length === 1 &&
        row.threads[0].length === 1 &&
        ['function_create', 'function_create_value'].includes(row.nodes[0]?.type) &&
        row.nodes[1]?.type?.startsWith('function_field_');
    const generatedPart = (id) =>
        slot.test(id) || /^lsb[0-9a-f]{12}\d+$/.test(id) || /^zsr_[0-9a-z]+$/.test(id);
    function selfAxis(node, axis) {
        const p = node?.params;
        return (
            node?.type === 'coordinate_object' &&
            p?.length === 4 &&
            p[0] == null &&
            p[1] === 'self' &&
            p[2] == null &&
            p[3] === axis
        );
    }

    function interpolatedWrite(node) {
        return (
            node.type === 'locate_xy' &&
            ['x', 'y'].every((axis, i) => {
                const mean = node.params?.[i],
                    sum = field(mean),
                    two = mean?.params?.[2];
                return (
                    mean?.type === 'calc_basic' &&
                    mean.params?.[1] === 'DIVIDE' &&
                    literal(two) &&
                    field(two) === '2' &&
                    sum?.type === 'calc_basic' &&
                    sum.params?.[1] === 'PLUS' &&
                    selfAxis(field(sum), axis)
                );
            })
        );
    }

    function pluginOwner(row, { readId, groups }) {
        const root = functionStem(readId(row.nodes[0]));
        const aggregate = groups?.ops.get(row.id);
        const source = groups?.direct.get(row.id) || row.id;
        const alias =
            sharedId.test(row.id) &&
            root &&
            (source === root || groups?.members.get(source)?.some((m) => memberTarget(m) === root));
        if (!aggregate && !(root && (alias || root === row.id))) return;
        if (aggregate && (!slot.test(readId(row.nodes[0])) || !dispatchTree(row, aggregate))) return;
        const members = new Set(
            aggregate
                ? aggregate.flatMap((op) => groups.members.get(op.id)?.map(memberTarget) || [op.id])
                : [root],
        );
        const bound = new Set();
        for (const id of members) {
            const key = packageKey(id);
            if (key) bound.add(key);
        }
        const interpolations = new Map();
        let upgraded = false;
        for (const b of row.nodes) {
            const id = String(readId(b)).replace(/^erref\d+_/, '');
            if (generatedPart(id)) continue;
            const stem = functionStem(id);
            if (members.has(stem)) continue;
            if (members.has(upgradedStem(id, b))) {
                upgraded = true;
                continue;
            }
            const group = aggregate && /^(ip[0-9a-z]+)_([0-9a-z]+)$/.exec(id);
            if (group) {
                const serial = parseInt(group[2], 36);
                const part = interpolations.get(group[1]) || { ids: new Set(), write: false, last: 0 };
                if (!Number.isSafeInteger(serial) || serial < 4 || part.ids.has(serial)) return;
                if (b.type === 'locate_xy') {
                    if (!interpolatedWrite(b)) return;
                    part.write = true;
                }
                part.ids.add(serial);
                part.last = Math.max(part.last, serial);
                interpolations.set(group[1], part);
                continue;
            }
            if (
                aggregate &&
                autoField.test(id) &&
                aggregate.some((op) => flow.test(op.id) && id.startsWith(op.id.slice(0, 20) + 'b'))
            )
                continue;
            if (aggregate && stem && bound.has(packageKey(stem)) && stem.startsWith('ers0g')) continue;
            return;
        }

        for (const part of interpolations.values())
            if (!upgraded || !part.write || part.ids.size !== part.last - 3) return;
        if (!bound.size && !aggregate) return;
        row.packages = bound;
        row.role = aggregate ? 'dispatcher' : alias ? 'shared-function' : 'plugin-function';
    }

    const frameBody =
        'function_create_value function_field_label number set_func_variable calc_basic coordinate_object number locate_y get_func_variable set_func_variable coordinate_object repeat_while_true boolean_and_or boolean_basic_operator coordinate_object get_func_variable boolean_basic_operator get_func_variable number if_else boolean_basic_operator coordinate_object get_func_variable set_func_variable coordinate_object text_change_effect set_func_variable number set_func_variable calc_basic get_func_variable number';
    const frameThread = 'repeat_inf wait_second func_erfpfn';
    const frameMove = 'repeat_inf locate_x calc_basic coordinate_object number';
    const frameObject = ['when_run_button_click', 'when_scene_start']
        .map((event) => event + ' ' + frameThread + ' ' + event + ' ' + frameMove)
        .join(' ');
    const signature = (row) => row.nodes.map((b) => b.type).join(' ');
    const scalarParams = (row) =>
        row.nodes.flatMap((b) => (b.params || []).filter((p) => p != null && !block(p))).map(String);
    const frameParams = (
        '0 erfpfn_t PLUS self y 1 erfpfn_t erfpfn_l self x while AND EQUAL self y erfpfn_t LESS ' +
        'erfpfn_z 120 NOT_EQUAL self x erfpfn_l erfpfn_l self x fontBold on erfpfn_z 0 erfpfn_z PLUS erfpfn_z 1'
    ).split(' ');
    const hiddenObject = (item) =>
        item.objectType === 'textBox' &&
        item.entity?.visible === false &&
        !item.sprite?.pictures?.length &&
        !item.sprite?.sounds?.length;
    function frames(ctx) {
        const fn = ctx.byId.get(frame);
        if (
            fn?.collection !== 'functions' ||
            !ctx.unique(fn) ||
            !header(fn) ||
            signature(fn) !== frameBody ||
            !fn.nodes.every(bare) ||
            JSON.stringify(scalarParams(fn).slice(1)) !== JSON.stringify(frameParams)
        )
            return;
        for (const row of ctx.rows) {
            if (
                row.collection !== 'objects' ||
                row.id !== 'erfp' + row.model.scene ||
                !ctx.unique(row) ||
                !hiddenObject(row.model) ||
                row.model.text !== '.' ||
                row.threads.length !== 4 ||
                signature(row) !== frameObject ||
                !row.nodes.every(bare) ||
                JSON.stringify(scalarParams(row)) !==
                    JSON.stringify(['PLUS', 'self', 'x', '1', 'PLUS', 'self', 'x', '1'])
            )
                continue;
            fn.role = row.role = 'frame';
        }
    }

    function waitResource(b) {
        const source = field(field(b));
        return source?.type === 'get_variable' ? field(source) : source?.params?.[1];
    }
    function signalWait(b, ctx) {
        if (b.type !== 'wait_until_true' || !/^ertr6[0-9a-f]{48}$/.test(ctx.readId(b))) return false;
        const condition = field(b),
            source = field(condition),
            zero = condition?.params?.[2];
        const key = waitResource(b);
        if (
            condition?.type !== 'boolean_basic_operator' ||
            condition.params?.[1] !== 'GREATER' ||
            !literal(zero) ||
            Number(field(zero)) !== 0 ||
            !ctx.byId.get(key) ||
            !(key === 'erstate' || resource.test(key))
        )
            return false;
        const nodes = flatten(b);
        return (
            (source?.type === 'get_variable'
                ? nodes.length === 4
                : source?.type === 'value_of_index_from_list' &&
                  literal(source.params?.[3]) &&
                  nodes.length === 5) &&
            nodes.every((node) => bare(node) && (node === b || autoField.test(ctx.readId(node))))
        );
    }

    function flowToken(text, tag) {
        const data = tag ? tag + '/' + text : text;
        let key = '';
        for (let lane = 0; lane < 6; lane++) {
            let n = 2166136261 ^ Math.imul(lane + 1, 2654435761);
            for (let i = lane; i < data.length; i += 6)
                n = Math.imul(n ^ (data.charCodeAt(i) + lane), 16777619);
            key += (n >>> 0).toString(16).padStart(8, '0');
        }
        if (!tag) return key;
        const first = (parseInt(key.slice(0, 8), 16) ^ parseInt(key.slice(-8), 16)) >>> 0;
        return first.toString(16).padStart(8, '0') + key.slice(8, -8) + tag;
    }
    const tagOf = (token) => token.match(/ef10[0-9a-f]{4}$/)?.[0] || '';

    function comparable(row, ctx) {
        const locals = new Map(list(row.model.localVariables).map((v, i) => [v.id, i]));
        const walk = (value) => {
            if (Array.isArray(value)) return value.filter((v) => !block(v) || !signalWait(v, ctx)).map(walk);
            if (!block(value)) return value;
            const p = (value.params || []).map(walk);
            if (value.type.endsWith('_func_variable') && locals.has(p[0])) p[0] = ['local', locals.get(p[0])];
            const shared = ctx.originals.get(call(value));
            const type = shared
                ? 'func_' + shared.id
                : value.type.replace('Param_' + row.id + '_', 'Param_@_');
            return [type, p, walk(value.statements || []), value.comment || null];
        };
        return JSON.stringify([
            list(row.model.localVariables).map((v) => [v.name, v.value]),
            walk(row.threads),
        ]);
    }

    const branch = /^ersfc-body-(\d+)(?:ef10[0-9a-f]{4})?$/;
    const flowPart =
        /^ersfc-(?:mode-(?:body|step|start)|condition-(?:stop|thread|until|while)-\d+)(?:ef10[0-9a-f]{4})?$/;
    function helper(row, ctx) {
        const { readId, calls } = ctx;
        const id = readId(row.nodes[0]);
        if (/^ertr8[0-9a-f]{48}$/.test(id)) {
            if (
                !row.nodes.every((n) => /^ertr[68][0-9a-f]{48}$/.test(readId(n)) || autoField.test(readId(n)))
            )
                return;
            const original = ctx.originals.get(row.id);
            if (original && comparable(original, ctx) === comparable(row, ctx)) {
                row.role = 'signal-copy';
                row.original = original.index;
            }
            return;
        }
        const prefix = id.slice(0, 21);
        const legacy = prefix !== row.id.slice(0, 20) + 'b';
        if (!/^ers0[0-9a-f]{16}b$/.test(prefix) || !autoField.test(id)) return;
        if (legacy && !list(row.model.localVariables).some((v) => v.id === row.id + '_credit')) return;
        const moved = new Set(),
            bindings = [];
        const lifetime = flowToken(row.id, tagOf(row.id.slice(4, -4)));
        let message;
        const uses = calls.get(row.id) || [];
        for (const b of row.nodes) {
            if (moved.has(b)) continue;
            const code = readId(b);
            const match = branch.exec(code);
            if (
                code === 'ertrd' + lifetime &&
                b.type === 'repeat_inf' &&
                field(b.statements?.[0]?.[0])?.type === 'boolean_basic_operator' &&
                readId(b.statements[0][0]) === 'ertrp' + lifetime
            )
                continue;
            if (
                code === 'ertrp' + lifetime &&
                b.type === 'wait_until_true' &&
                b.params?.[0]?.params?.[1] === 'GREATER'
            )
                continue;
            if (
                code === 'ertrh' + row.id.slice(4, -4) &&
                b.type === 'message_cast_wait' &&
                !message &&
                flatten(b).length === 1 &&
                b.params?.some((p) => ctx.byId.get(p)?.collection === 'messages')
            ) {
                const steps = row.nodes[0].statements?.[0] || [];
                const i = steps.indexOf(b);
                if (
                    i < 0 ||
                    !uses.length ||
                    uses.some((site) => site.b.params?.some((v) => v != null) || site.b.statements?.length) ||
                    steps[i + 1]?.type !== 'wait_until_true' ||
                    steps.slice(0, i).some((x) => x.type !== 'set_func_variable') ||
                    steps.slice(i + 2).some((x) => x.type !== 'set_variable')
                )
                    return;
                message = b;
                continue;
            }
            if (match) {
                if (b.type !== '_if' || field(b)?.type !== 'True' || b.statements?.length !== 1) return;
                const target = uses.filter(
                    (site) =>
                        literal(field(site.b)) &&
                        String(field(field(site.b))) === match[1] &&
                        readId(field(site.b)).startsWith(prefix) &&
                        site.row !== row &&
                        ctx.unique(site.row) &&
                        !site.row.role &&
                        !flow.test(site.row.id) &&
                        !site.b.statements?.length,
                );
                if (target.length !== 1 || bindings.some((pair) => pair.site.b === target[0].b)) return;
                const body = b.statements[0];
                visit(body, (n) => moved.add(n));
                bindings.push({ site: target[0], body, index: match[1] });
            } else if (
                !(code.startsWith(prefix) && autoField.test(code)) &&
                !slot.test(code) &&
                !flowPart.test(code)
            ) {
                if (/^ersfc[0-9a-f]{20}(?:body|count)$/.test(code) && b.type === 'stringParam_' + code)
                    continue;
                if (
                    /^ers0[0-9a-f]{16}(?:refresh|c[0-9a-z]+)$/.test(code) &&
                    call(b) &&
                    (flow.test(call(b)) || ctx.groups?.ops.has(call(b))) &&
                    ctx.byId.has(call(b))
                )
                    continue;
                return;
            }
        }
        if (legacy && (!bindings.length || bindings.length !== uses.length)) return;
        if (message && bindings.length) return;
        row.message = message;
        row.role = message ? 'signal-helper' : 'flow-helper';
        row.moved = moved;
        for (const { site, body, index } of bindings) ctx.bodies.set(site.b, { row, body, index, prefix });
    }

    const tickId = 'ers0s3a842cdb4d08d344c999530b0000';
    const clockIds = [
        'ers0o962667b44ff904e09dc8dc83',
        'ers0o2e7ed217856fdf2dd1a299cd',
        'ers0m50ab19ccb583dd64557b8209',
        'ers0ma5490be1b4da26225b1d5d38',
    ];

    function packedClocks(systems, byId) {
        const clocks = new Map();
        for (const sys of Array.isArray(systems) ? systems : []) {
            const host = byId.get(sys?.id);
            if (
                host?.collection !== 'objects' ||
                !service.test(host.id) ||
                !hiddenObject(host.model) ||
                !Array.isArray(sys.parts) ||
                sys.parts[0]?.o?.id !== host.id
            )
                continue;
            let offset = 0;
            for (const part of sys.parts) {
                if (!Number.isSafeInteger(part?.n) || part.n < 1 || offset + part.n > host.threads.length)
                    break;
                const start = offset;
                offset += part.n;
                const o = part.o;
                if (
                    part.n !== 2 ||
                    !service.test(o?.id) ||
                    !o.id.startsWith(clockIds[0]) ||
                    o.scene !== host.model.scene ||
                    !hiddenObject(o)
                )
                    continue;

                const threads = host.threads.slice(start, offset),
                    tag = o.id.slice(-4);
                if (
                    threads
                        .map((t) => t[0]?.type)
                        .sort()
                        .join(' ') !== 'when_run_button_click when_scene_start'
                )
                    continue;
                if (
                    threads.every((t) => {
                        const body = t[1]?.statements?.[0];
                        return (
                            t.length === 2 &&
                            t[1].type === 'repeat_inf' &&
                            body?.length === 2 &&
                            body[0]?.type === 'message_cast_wait' &&
                            field(body[0]) === clockIds[2] + tag &&
                            body[1]?.type === 'message_cast' &&
                            field(body[1]) === clockIds[3] + tag
                        );
                    })
                )
                    clocks.set(o.id, host);
            }
        }
        return clocks;
    }

    function clockRole(row, ctx) {
        const [controller, probe, reset, sample] = clockIds.map((s) => s + row.id.slice(-4));
        if (row.id !== controller && row.id !== probe) return '';
        if (ctx.byId.get(reset)?.collection !== 'messages' || ctx.byId.get(sample)?.collection !== 'messages')
            return '';
        const other =
            row.id === controller
                ? ctx.byId.get(probe)
                : ctx.byId.get(controller) || ctx.groups?.clocks.get(controller);
        if (
            other?.collection !== 'objects' ||
            other.model.scene !== row.model.scene ||
            !hiddenObject(other.model)
        )
            return '';
        return row.id === controller ? 'controller' : 'probe';
    }

    const serviceOps = new Set(
        (
            '_if boolean_basic_operator boolean_and_or if_else calc_basic calc_operation ' +
            'change_value_list_index set_variable change_variable get_variable value_of_index_from_list ' +
            'coordinate_object direction_absolute get_date locate_x locate_y locate_xy message_cast message_cast_wait ' +
            'move_x move_xy_time number quotient_and_mod repeat_inf rotate_absolute stop_object text wait_second ' +
            'wait_until_true when_message_cast when_run_button_click when_scene_start'
        ).split(' '),
    );
    const resourceOps =
        /^(?:get_variable|set_variable|change_variable|.*_list(?:_index)?|.*_table.*|when_message_cast|message_cast(?:_wait)?)$/;
    function modelRefs(row, consume) {
        for (const b of row.nodes) {
            if (!resourceOps.test(b.type)) continue;
            for (const p of b.params || []) if (typeof p === 'string') consume(p, b.type);
        }
    }

    function serviceShape(row, clock, edges, groups) {
        if (clock === 'probe') {
            const sequences = row.threads.map((t) => t.map((b) => b.type).join(' ')).sort();
            if (
                edges.size !== 2 ||
                sequences.length !== 3 ||
                sequences[2] !== 'when_message_cast stop_object'
            )
                return false;
            if (
                sequences[0] === 'when_message_cast locate_xy move_xy_time' &&
                sequences[1] === 'when_message_cast set_variable'
            ) {
                return (
                    row.nodes.length === 13 &&
                    row.nodes.some((b) => b.type === 'set_variable' && field(b) === tickId)
                );
            }
            if (
                groups?.tickSlot &&
                sequences[0] === 'when_message_cast change_value_list_index' &&
                sequences[1] === 'when_message_cast locate_xy move_xy_time'
            ) {
                const write = row.threads.find((t) => t[1]?.type === 'change_value_list_index')[1];
                const index = write.params?.[1];
                return (
                    row.nodes.length === 14 &&
                    field(write) === 'erstate' &&
                    literal(index) &&
                    Number(field(index)) === groups.tickSlot &&
                    selfAxis(write.params[2], 'x')
                );
            }
            return (
                sequences[0] === 'when_message_cast _if' &&
                /^when_message_cast locate_xy? move_xy_time$/.test(sequences[1])
            );
        }
        const start = row.threads.filter((t) => t[0].type === 'when_run_button_click').length;
        if (!start || row.threads.length !== start * 2) return false;
        if (clock) {
            if (edges.size !== 2) return false;
            if (!row.nodes.some((b) => b.type === 'get_date')) {
                return (
                    row.nodes.length === 14 &&
                    row.threads.every(
                        (t) =>
                            flatten(t)
                                .slice(1)
                                .map((b) => b.type)
                                .join(' ') ===
                            'repeat_inf boolean_basic_operator text text message_cast_wait message_cast',
                    )
                );
            }
        }
        return row.threads.every(
            (t) =>
                ['when_run_button_click', 'when_scene_start'].includes(t[0].type) &&
                t.length >= 2 &&
                t.at(-1).type === 'repeat_inf' &&
                t
                    .slice(1, -1)
                    .every((b) => call(b) || ['change_value_list_index', 'set_variable'].includes(b.type)),
        );
    }

    function services(ctx) {
        const channels = new Set(),
            references = new Set();
        for (const row of ctx.rows) {
            const key = service.exec(row.id)?.[1];
            if (
                !key ||
                row.collection !== 'objects' ||
                !ctx.unique(row) ||
                !hiddenObject(row.model) ||
                !row.threads.length ||
                !row.threads.every((t) =>
                    /^when_(?:message_cast|run_button_click|scene_start)$/.test(t[0]?.type),
                ) ||
                !row.nodes.every(
                    (b) =>
                        bare(b) &&
                        (serviceOps.has(b.type) ||
                            (ctx.byId.get(call(b))?.collection === 'functions' &&
                                ctx.byId.get(call(b))?.role)),
                )
            )
                continue;
            const edges = new Set();
            let other = false;
            modelRefs(row, (id, type) => {
                if (signal.test(id) && ctx.byId.get(id)?.collection === 'messages') edges.add(id);
                else if (
                    /message_cast/.test(type) ||
                    (!resource.test(id) &&
                        !['erstate', 'erret'].includes(id) &&
                        ctx.byId.get(id)?.collection === 'variables')
                )
                    other = true;
            });
            const clock = clockRole(row, ctx);
            if (clock && !clockIds.slice(2).every((id) => edges.has(id + row.id.slice(-4)))) continue;
            const own = [...edges].some((id) => signal.exec(id)[1] === key);
            if (
                other ||
                !edges.size ||
                !(clock || (own && ctx.packages.has(key))) ||
                !serviceShape(row, clock, edges, ctx.groups)
            )
                continue;
            row.role = clock ? 'host-service' : 'service';
            if (!clock) row.packages.add(key);
            for (const id of edges) channels.add(id);
        }
        for (const row of ctx.rows) {
            if (!row.role || !row.key) continue;
            modelRefs(row, (id) => references.add(id));
        }
        const linked = new Set();
        for (const row of ctx.rows) {
            if (row.role !== 'shared-worker') continue;
            const bindings = new Set(),
                dependencies = [];
            modelRefs(row, (id) => {
                if (!/^ers0r[0-9a-f]{48}[0-9a-z]{4}$/.test(id)) return;
                const ref = ctx.byId.get(id);
                if (
                    ref?.collection !== 'variables' ||
                    ctx.byId.get(ref.model.object)?.collection !== 'objects'
                )
                    return;
                const key = id.slice(29, 53) + '/' + ref.model.object;
                if (row.packages.has(resource.exec(id)[1])) bindings.add(key);
                else dependencies.push([key, id]);
            });
            for (const [key, id] of dependencies) if (bindings.has(key)) linked.add(id);
        }
        const instances = new Set();
        const bundle = (row) => JSON.stringify([row.id.slice(0, 29), row.id.slice(-4), row.model.array]);
        const instance = (row) =>
            row.collection === 'variables' &&
            row.model.variableType === 'list' &&
            row.model.object &&
            Array.isArray(row.model.array) &&
            row.model.array.length &&
            /^ers0r[0-9a-f]{48}[0-9a-z]{4}$/.test(row.id);
        for (const row of ctx.rows)
            if (
                instance(row) &&
                ctx.unique(row) &&
                references.has(row.id) &&
                ctx.byId.get(row.model.object)?.collection === 'objects'
            )
                instances.add(bundle(row));
        const compact =
            ctx.groups &&
            ctx.rows.some(
                (row) =>
                    row.role === 'dispatcher' ||
                    row.role === 'shared-function' ||
                    (row.role === 'plugin-function' && references.has('erstate')),
            );
        for (const row of ctx.rows) {
            if (!row.key || row.role || !ctx.unique(row)) continue;
            for (const b of row.nodes) {
                const paired = pairedLoop(b, ctx);
                if (!paired) continue;
                const keep = new Set(flatten([paired.statements, paired.params]));
                modelRefs({ nodes: flatten(b).filter((v) => !keep.has(v)) }, (id) => references.add(id));
            }
        }
        for (const row of ctx.rows) {
            if (row.key || !ctx.unique(row)) continue;
            const { id, collection, model } = row;
            if (collection === 'messages') {
                if (channels.has(id)) {
                    row.role = 'service-signal';
                    const key = signal.exec(id)[1];
                    if (ctx.packages.has(key)) row.packages.add(key);
                }
                continue;
            }
            if (model.visible || model.isCloud || model.isRealTime) continue;
            if (collection === 'variables' && !['variable', 'list'].includes(model.variableType)) continue;
            if (
                collection === 'variables' &&
                model.variableType === 'list' &&
                ((compact &&
                    (id === 'erinfo' || ((id === 'erstate' || id === 'erret') && references.has(id)))) ||
                    (ctx.groups?.standalone && (id === 'erinfo' || id === 'erstate')))
            ) {
                row.role = 'shared-state';
                continue;
            }
            if (
                id === tickId &&
                collection === 'variables' &&
                model.variableType === 'variable' &&
                !model.object &&
                (references.has(id) ||
                    (ctx.packages.size &&
                        model.name === 'EntryRoot 기준 틱(초)' &&
                        String(model.value) === '0.016666666666666666'))
            ) {
                row.role = 'host-state';
                continue;
            }
            if (flowState.test(id) && references.has(id)) {
                row.role = 'flow-state';
                continue;
            }
            const key = resource.exec(id)?.[1];
            if (!key || (!ctx.packages.has(key) && !linked.has(id))) continue;

            if (
                references.has(id) ||
                (compact && instance(row) && !ctx.byId.has(model.object) && instances.has(bundle(row)))
            ) {
                row.role = references.has(id) ? 'package-state' : 'unused-state';
                row.packages.add(key);
            }
        }
    }

    function renamedWorker(row, ctx) {
        const fields = ctx.groups?.renamed.get(row.id);
        if (!fields || fields[0]?.[0] !== 'l' || !packageFunction.test(row.id)) return '';
        const prefix = /^(lsb[0-9a-f]{12})\d+$/.exec(ctx.readId(row.nodes[0]))?.[1];
        const inputs = flatten(row.nodes[0].params).filter((b) => b.type === 'function_field_string');
        if (!prefix || !inputs.length || fields.length !== inputs.length + 1) return '';

        return inputs.every((b, i) => {
            const spec = fields[i + 1],
                param = field(b);
            return (
                spec?.[0] === 's' &&
                spec[1] === 'stringParam_' + row.id + 'p' + i &&
                param?.type === spec[1] &&
                ctx.readId(b) === spec[2] &&
                ctx.readId(param) === spec[3]
            );
        })
            ? prefix
            : '';
    }

    function sharedWorkers(rows, ctx) {
        const workers = new Set();
        for (const row of rows) {
            if (row.role || !/^ers0g[0-9a-f]{48}(?:[0-9a-z]{4}|access\d+)$/.test(row.id)) continue;
            const digest = row.id.slice(5, 29);
            if (!ctx.packages.has(digest)) continue;
            const called = ctx.calls.get(row.id)?.length;
            const prefix = renamedWorker(row, ctx);
            if (!prefix && !called) continue;
            if (
                !row.nodes.every((b) => {
                    if (!bare(b)) return false;
                    const id = ctx.readId(b).replace(/^erref\d+_/, '');
                    if (/^lsb[0-9a-f]{12}\d+$/.test(id)) return called || id.startsWith(prefix);
                    if (
                        prefix &&
                        (upgradedStem(id, b) === row.id ||
                            (b.type === 'function_field_label' && slot.test(id)))
                    )
                        return true;
                    return (
                        /^mergeRead\d+$/.test(id) &&
                        ((b.type === 'get_func_variable' && field(b)?.startsWith?.(row.id + '_')) ||
                            (b.type === 'text' && literal(b)))
                    );
                })
            )
                continue;
            let found = false;
            modelRefs(row, (id) => {
                if (resource.exec(id)?.[1] === digest && ctx.byId.get(id)?.collection === 'variables')
                    found = true;
            });
            if (found) workers.add(row);
        }
        for (const row of workers) {
            if (
                /access\d+$/.test(row.id) &&
                !ctx.calls
                    .get(row.id)
                    .some(
                        ({ row: caller }) => workers.has(caller) && caller.id.startsWith(row.id.slice(0, 53)),
                    )
            )
                continue;
            const inputs = flatten(row.nodes[0].params).filter((x) => x.type === 'function_field_string');
            if (field(inputs[0])?.type === 'stringParam_' + row.id + 'p0' && !/access\d+$/.test(row.id)) {
                row.ownerWidth = inputs.length;
            }
            row.role = 'shared-worker';
            row.packages.add(row.id.slice(5, 29));
        }
    }

    function identify(ctx) {
        ctx.groups = savedGroups(ctx.byId);
        ctx.originals = new Map();
        ctx.packages = new Set();
        ctx.bodies = new Map();
        const functions = ctx.rows.filter(
            (row) => row.collection === 'functions' && ctx.unique(row) && header(row),
        );
        const helpers = functions.filter((row) => flow.test(row.id) && row.nodes.every(bare));
        const tags = new Set(
            helpers
                .filter((row) => ctx.readId(row.nodes[0]).startsWith('ertr8'))
                .map((row) => tagOf(row.id.slice(4, -4))),
        );
        frames(ctx);
        for (const row of functions) {
            if (row.role || flow.test(row.id) || !row.nodes.every(bare)) continue;
            if (packageFunction.test(row.id) || sharedId.test(row.id) || engineId.test(row.id))
                pluginOwner(row, ctx);
            for (const key of row.packages) ctx.packages.add(key);

            if ((row.role || !packageFunction.test(row.id)) && tags.size <= 64) {
                for (const tag of tags) {
                    const copy = 'ers0' + flowToken('signal/' + row.id, tag) + 'cadr';
                    if (ctx.byId.has(copy)) ctx.originals.set(copy, ctx.originals.has(copy) ? null : row);
                }
            }
        }
        ctx.objectCount = ctx.rows.filter((row) => row.collection === 'objects').length;
        sharedWorkers(functions, ctx);
        for (const row of helpers) helper(row, ctx);

        if (helpers.some((row) => row.role === 'flow-helper')) {
            for (const row of helpers) {
                if (
                    row.role ||
                    row.nodes.length !== 2 ||
                    row.nodes[0].type !== 'function_create' ||
                    row.nodes[1].type !== 'function_field_label' ||
                    field(row.nodes[1]) !== '함수' ||
                    row.model.localVariables?.length ||
                    row.nodes[0].statements?.[0]?.length !== 0
                )
                    continue;
                if (ctx.calls.get(row.id)?.some((site) => site.row.nodes.some((b) => signalWait(b, ctx))))
                    row.role = 'empty-flow-slot';
            }
        }
        services(ctx);
    }

    const boardTag =
        /^ertra([1-9]\d{0,6})([ruwo])([01])_([drxy]{0,4})_([01])_(\d{1,4})_([0-9a-f]{48})([scl]?)$/;
    const scopeTag = /^ertr3([biuw])([tfx])([01])([a-f0-9]{48})$/;
    const localLabel = /^(?:credit|left|done|branch|exit|[xyrd])$/;
    const where = (row) => ({ collection: row.collection, index: row.index });
    const internal = (row) => row?.collection === 'functions' && !!row.role;
    const state = (row) => row?.collection === 'variables' && row.role?.endsWith('-state');

    function operation(b, ctx, target) {
        const id = target?.role === 'signal-copy' ? ctx.originals.get(target.id).id : call(b);
        const ops = ctx.groups?.ops.get(id);
        if (!ops || !literal(field(b)) || !slot.test(ctx.readId(field(b)))) return null;
        const op = ops[Number(field(field(b)))];
        if (!op || b.params.length < op.n + 1) return null;
        const end = 1 + op.n;
        const cell = b.params[end];
        if (
            op.local &&
            (!literal(cell) || !/^zsr_[0-9a-z]+$/.test(ctx.readId(cell)) || Number(field(cell)) !== 0)
        )
            return null;
        if (
            b.params
                .slice(end + (op.local ? 1 : 0))
                .some(
                    (p) =>
                        p != null &&
                        !(
                            ctx.groups.version < 3 &&
                            literal(p) &&
                            field(p) === '0' &&
                            slot.test(ctx.readId(p))
                        ),
                )
        )
            return null;
        return op;
    }

    function slotInput(b, arg, i, op, ctx) {
        if (!literal(arg) || !bare(arg)) return false;
        if (i === 0 && arg.type === 'text' && /^oc[0-9a-f]{32}$/.test(ctx.readId(arg))) {
            const target = ctx.byId.get(call(b));
            return (
                target?.role === 'shared-worker' &&
                target.ownerWidth === b.params.length - 1 &&
                b.params.at(-1) == null &&
                Number(field(arg)) < ctx.objectCount
            );
        }
        if (!generatedPart(ctx.readId(arg))) return false;
        if (op && (!i || i > op.n)) return true;
        const group = ctx.groups?.members.get(op?.id || call(b));
        if (!group || (op ? i !== op.n : i !== b.params.findLastIndex((v) => v != null))) return false;
        const owner = ctx.groups.owners[Number(field(arg)) / ctx.groups.stride];
        return arg.type === 'text' ? Number(field(arg)) === 0 : group.some((m) => m.owner === owner);
    }

    function linkedReceiver(t, row, ctx) {
        if (t.length !== 4 || t[1].type !== '_if' || t[2].type !== '_if') return false;
        const stamp = /^(erpt1[0-9a-f]{24})8$/.exec(ctx.readId(t[1]))?.[1];
        if (!stamp) return false;
        const nodes = flatten([t[1], t[2]]);
        const order = '8743651jca9bfdeigh';
        if (
            nodes.length !== order.length ||
            nodes.some((b, i) => !bare(b) || ctx.readId(b) !== stamp + order[i])
        )
            return false;
        const condition = (b, op, count) =>
            b.params?.length === 2 &&
            b.params[1] == null &&
            b.statements?.length === 1 &&
            b.statements[0].length === count &&
            field(b)?.type === 'boolean_basic_operator' &&
            field(b).params?.length === 3 &&
            field(b).params[1] === op;
        if (!condition(t[1], 'NOT_EQUAL', 1) || !condition(t[2], 'EQUAL', 2)) return false;
        const [a, , shared] = field(t[1]).params,
            [b, , stop] = field(t[2]).params;
        const local = ctx.byId.get(a?.params?.[1]);
        const cell = (v, target) =>
            state(target) &&
            target.model.variableType === 'list' &&
            v?.type === 'value_of_index_from_list' &&
            v.params?.[1] === target.id &&
            literal(v.params[3]) &&
            Number(field(v.params[3])) > 0 &&
            Number(field(v.params[3])) <= target.model.array?.length;
        const zero = (v) => literal(v) && v.type === 'number' && String(field(v)) === '0';
        if (
            !cell(a, local) ||
            !cell(b, local) ||
            local.model.object !== row.id ||
            !cell(shared, ctx.byId.get('erstate')) ||
            !zero(stop) ||
            Number(field(a.params[3])) - Number(field(b.params[3])) !== 12
        )
            return false;
        const [first, second] = t[2].statements[0];
        if (
            ![first, second].every(
                (v) =>
                    v.type === 'change_value_list_index' &&
                    field(v) === local.id &&
                    literal(v.params[1]) &&
                    zero(v.params[2]) &&
                    !v.statements?.length &&
                    Number(field(v.params[1])) > 0 &&
                    Number(field(v.params[1])) <= local.model.array.length,
            ) ||
            Number(field(first.params[1])) - Number(field(second.params[1])) !== 26
        )
            return false;
        const apply = t[1].statements[0][0],
            source = call(apply);
        if (
            !internal(ctx.byId.get(source)) ||
            !/0006(o\d+)?$/.test(source) ||
            !apply.params?.every((x) => x == null) ||
            apply.statements?.length
        )
            return false;
        const sample = source.replace(/0006(o\d+)?$/, '000c$1');
        return (
            internal(ctx.byId.get(sample)) &&
            row.threads.some(
                (u) =>
                    u.length === 2 &&
                    u[0].type === 'when_message_cast' &&
                    ctx.byId.get(u[0].params?.[1])?.role === 'service-signal' &&
                    call(u[1]) === sample &&
                    u[1].params?.every((x) => x == null),
            )
        );
    }

    function serviceThread(t, row, ctx) {
        const head = t[0],
            id = ctx.readId(head);
        if (!head || t.length < 2 || !bare(head) || flatten(head).length !== 1) return false;
        const channel = head.type === 'when_message_cast' && head.params?.[1];
        const clone = head.type === 'when_clone_start' && /^ersc([0-9a-f]{24})_[0-9a-z]+$/.exec(id);
        if (!clone && ctx.byId.get(channel)?.role !== 'service-signal') return false;
        const key = clone ? clone[1] : signal.exec(channel)[1];
        let start = 1;
        if (!clone && linkedReceiver(t, row, ctx)) start = 3;
        else if (!clone && ['_if', 'if_else'].includes(t[1].type)) {
            if (!flatten(t[1]).every((b) => bare(b) && ctx.readId(b).startsWith('ershc' + row.id + '_')))
                return false;
            start++;
        }
        return (
            start < t.length &&
            t.slice(start).every((b) => {
                const target = ctx.byId.get(call(b));
                if (!internal(target) || !bare(b) || b.statements?.length || !target.packages.has(key))
                    return false;
                const op = operation(b, ctx);
                if (target.role === 'dispatcher') {
                    if (!op) return false;
                    const group = ctx.groups.members.get(op.id);
                    if (group) {
                        if (
                            op.n !== 1 ||
                            !group.some((m) => m.owner === row.id && packageKey(memberTarget(m)) === key)
                        )
                            return false;
                    } else if (packageKey(op.id) !== key || op.n) return false;
                }
                return (b.params || []).every((arg, i) => arg == null || slotInput(b, arg, i, op, ctx));
            })
        );
    }

    function menuRead(ctx, source, id, index, fallback) {
        if (!block(source) || ctx.readId(source) !== id || !bare(source) || source.statements?.length)
            return false;
        if (source.type === 'number') return literal(source) && String(field(source)) === fallback;
        if (source.type === 'get_variable')
            return state(ctx.byId.get(field(source))) && flatten(source).length === 1;
        const n = source.params?.[3];
        return (
            source.type === 'value_of_index_from_list' &&
            literal(n) &&
            bare(n) &&
            ctx.readId(n) === index &&
            state(ctx.byId.get(source.params[1])) &&
            flatten(source).length === 2
        );
    }

    function coordinate(b, ctx) {
        if (
            b.type !== 'calc_basic' ||
            !b.id ||
            b.params?.length !== 3 ||
            b.params[1] !== 'PLUS' ||
            b.statements?.length
        )
            return;
        const id = ctx.readId(b),
            outer = field(b);
        const scaled = ctx.readId(outer) === id + 'erw3';
        if (
            scaled &&
            (outer.type !== 'calc_basic' ||
                outer.params?.length !== 3 ||
                outer.params[1] !== 'DIVIDE' ||
                outer.statements?.length ||
                !bare(outer))
        )
            return;
        const base = scaled ? field(outer) : outer;
        const inner = ctx.readId(base);
        if (
            base?.type !== 'coordinate_object' ||
            !bare(base) ||
            base.statements?.length ||
            !inner.startsWith(id) ||
            !/^(?:erv_[0-9a-f]{24}_[a-z][a-z0-9_]{0,31}_)?erw0$/.test(inner.slice(id.length)) ||
            !['x', 'y'].includes(base.params?.[3]) ||
            flatten(base).length !== 1
        )
            return;
        if (
            !menuRead(ctx, b.params[2], id + 'erw1', id + 'erw2', '0') ||
            (scaled && !menuRead(ctx, outer.params[2], id + 'erw4', id + 'erw5', '1'))
        )
            return;
        return { type: base.type, params: base.params, statements: [] };
    }

    function frameInput(b, ctx) {
        if (!b.id || !b.params?.length || b.statements?.length) return;
        const id = ctx.readId(b);
        let count = 0,
            prefix;
        const params = b.params.map((value) => {
            const outer = ctx.readId(value);
            if (value?.type !== 'calc_basic' || !outer.startsWith(id)) return value;
            const tag = /^(erv[0-9a-f]{24})?erf\d+[xm]$/.exec(outer.slice(id.length));
            if (!tag) return value;
            const owner = tag[1] || '';
            if (prefix !== undefined && prefix !== owner) return value;
            const mark = id + owner + 'erf' + count;
            let current = value;
            const layer = (op, step, read, index, fallback) => {
                if (
                    current?.type !== 'calc_basic' ||
                    ctx.readId(current) !== mark + step ||
                    current.params?.length !== 3 ||
                    current.params[1] !== op ||
                    current.statements?.length ||
                    !bare(current) ||
                    !menuRead(ctx, current.params[2], mark + read, mark + index, fallback)
                )
                    return false;
                current = field(current);
                return true;
            };
            if (ctx.readId(current) === mark + 'x' && !layer('MULTI', 'x', 's', 't', '1')) return value;
            if (ctx.readId(current) === mark + 'm' && !layer('MINUS', 'm', 'o', 'p', '0')) return value;
            if (!block(current) || current === value || ctx.readId(current).startsWith(mark)) return value;
            prefix = owner;
            count++;
            return current;
        });
        if (count) return { type: b.type, params, statements: [] };
    }

    function objectLoop(nodes, i, row, ctx) {
        const b = nodes[i],
            body = b.statements?.[0];
        if (!['repeat_basic', 'repeat_inf'].includes(b.type) || !body || b.statements.length !== 1) return;
        const match = boardTag.exec(ctx.readId(body[0]));
        if (!match) return;
        const [, index, kind, , , reset, , token, version] = match;
        const concurrent = version === 'c' || version === 'l';
        const tag = tagOf(token);
        if (flowToken(JSON.stringify([row.id, b.id]), tag) !== token) return;
        const suffix = concurrent ? tag + Number(index).toString(36) : token;
        const first = body[0],
            last = body.at(-2),
            end = body.at(-1);
        const once = kind === 'o';
        const edgeStem = once ? ctx.readId(field(first)).slice(0, 21) : call(last).slice(0, 20) + 'b';
        if (
            once &&
            (concurrent ||
                b.type !== 'repeat_basic' ||
                !literal(field(b)) ||
                Number(field(field(b))) !== 1 ||
                call(first) !== call(last) ||
                ctx.readId(last) !== 'ertrb' + token ||
                !list(ctx.byId.get(call(first))?.model.localVariables).some(
                    (v) => v.id === call(first) + '_elapsed',
                ))
        )
            return;
        const edge = (x) => {
            if (!x || !internal(ctx.byId.get(call(x))) || !bare(x) || x.statements?.length) return false;
            if (once) {
                const n = field(x);
                return (
                    literal(n) &&
                    bare(n) &&
                    n.type === 'number' &&
                    Number(field(n)) === (x === first ? 1 : 2) &&
                    autoField.test(ctx.readId(n)) &&
                    ctx.readId(n).startsWith(edgeStem) &&
                    x.params.slice(1).every((p) => p == null)
                );
            }
            return (x.params || []).every(
                (p) => p == null || (literal(p) && bare(p) && generatedPart(ctx.readId(p))),
            );
        };
        const edgeField = (x) =>
            ctx.readId(x).startsWith('ertri' + suffix + '_b') ||
            (!concurrent &&
                ctx.readId(last) === 'ertrb' + token &&
                ctx.readId(x).startsWith(edgeStem) &&
                autoField.test(ctx.readId(x)));
        if (
            ctx.readId(end) !== 'ertrc' + suffix ||
            !edge(body[0]) ||
            (!concurrent && !edge(body.at(-2))) ||
            end.type !== 'wait_until_true' ||
            field(end)?.type !== 'boolean_not' ||
            field(end).params?.[1]?.type !== 'continue_repeat' ||
            flatten(end).length !== 3 ||
            !flatten(end).every((x) => bare(x) && (x === end || edgeField(x)))
        )
            return;
        const before = reset === '1' ? nodes[i - 1] : null;
        const after = concurrent && b.type === 'repeat_basic' ? nodes[i + 1] : null;
        const init = before?.params?.[1];
        const zero =
            !concurrent &&
            before?.type === 'set_variable' &&
            bare(before) &&
            state(ctx.byId.get(field(before))) &&
            field(before).endsWith('credit') &&
            flatten(before).length === 2 &&
            literal(init) &&
            field(init) === '0' &&
            edgeField(init);
        if (
            (reset === '1' && ((!edge(before) && !zero) || ctx.readId(before) !== 'ertrz' + suffix)) ||
            (concurrent &&
                b.type === 'repeat_basic' &&
                (!edge(after) || ctx.readId(after) !== 'ertry' + suffix))
        )
            return;
        const conditional = kind === 'u' || kind === 'w';
        let params = b.params;
        if (conditional) {
            const gate = body[1],
                test = field(gate),
                value = kind === 'u' ? test : test?.params?.[1];
            if (
                gate?.type !== '_if' ||
                !block(value) ||
                !bare(gate) ||
                gate.statements?.length !== 1 ||
                gate.statements[0].length !== 1 ||
                gate.statements[0][0].type !== 'stop_repeat' ||
                (kind === 'w' && test.type !== 'boolean_not') ||
                flatten(b.params).length
            )
                return;
            const keep = new Set(flatten(value));
            if (flatten(gate).some((x) => !keep.has(x) && (!bare(x) || !edgeField(x)))) return;
            params = [value, kind === 'u' ? 'until' : 'while'];
        }
        return {
            before,
            after,
            view: {
                type: conditional ? 'repeat_while_true' : b.type,
                params,
                statements: [body.slice(conditional ? 2 : 1, concurrent ? -1 : -2)],
            },
        };
    }

    function pairedLoop(b, ctx) {
        if (b.type !== 'repeat_inf' || !b.id || b.statements?.length !== 1 || flatten(b.params).length)
            return;
        const frame = b.statements[0];
        const probes = frame
            .map((x) => (x.type === '_if' ? x.statements?.[0]?.at(-1) : x))
            .filter(
                (x) => x?.type === 'repeat_basic' && /^ertr(?:2|4[12]|5)[0-9a-f]{48}$/.test(ctx.readId(x)),
            );
        if (probes.length !== 1) return;
        const probe = probes[0],
            mark = ctx.readId(probe),
            token = mark.slice(-48);
        if (token !== flowToken(b.id, tagOf(token)) || probe.statements?.length !== 1) return;
        const steps = probe.statements[0],
            next = steps.at(-1),
            count = field(probe);
        if (
            count?.type !== 'get_variable' ||
            !flowState.test(field(count)) ||
            !field(count).endsWith('remaining') ||
            next?.type !== 'wait_until_true' ||
            field(next)?.type !== 'boolean_not' ||
            field(next).params?.[1]?.type !== 'continue_repeat'
        )
            return;
        const contact = mark.startsWith('ertr5');
        let head = 0,
            tail;
        if (contact) {
            const bound = /^ertr7(\d+)_(\d+)_([0-9a-f]{48})$/.exec(ctx.readId(next));
            if (!bound || bound[3] !== token || ctx.readId(frame[0]) !== 'ertrp' + token) return;
            head = Number(bound[1]);
            tail = Number(bound[2]) + 1;
        } else {
            tail = mark.startsWith('ertr4') ? Number(mark[5]) + 1 : 2;
            if (!steps.slice(-tail, -1).every((x) => x.type === 'move_x' || x.type === 'move_y')) return;
        }
        if (head + tail >= steps.length) return;
        const body = steps.slice(head, -tail),
            finite = frame.at(-1)?.type === '_if';
        let params = b.params || [];
        if (finite) {
            const test = field(frame.at(-1)),
                n = test?.params?.[2];
            if (
                test?.type !== 'boolean_basic_operator' ||
                test.params[1] !== 'GREATER_OR_EQUAL' ||
                !literal(n) ||
                frame.at(-1).statements?.[0]?.[0]?.type !== 'stop_repeat'
            )
                return;
            params = [n];
        }
        const keep = new Set(flatten([body, params]));
        const prefix = ctx.readId(count).slice(0, 21);
        const generated = (x) =>
            x === probe || (x === next && contact) || (x === frame[0] && ctx.readId(x) === 'ertrp' + token);
        if (!autoField.test(ctx.readId(count)) || !ctx.byId.get(field(count))) return;
        for (const x of flatten(frame)) {
            if (keep.has(x)) continue;
            const id = ctx.readId(x);
            if (!bare(x) || !((autoField.test(id) && id.startsWith(prefix)) || generated(x))) return;
        }
        return { type: finite ? 'repeat_basic' : b.type, params, statements: [body] };
    }

    function localLoop(b, row, ctx) {
        if (row.collection !== 'functions' || b.type !== '_if' || field(b)?.type !== 'True') return;
        const m = scopeTag.exec(ctx.readId(field(b)));
        if (!m || !Array.isArray(row.model.localVariables)) return;
        const [, kind, , , token] = m,
            prefix = row.id + '_ertr' + token;
        const locals = row.model.localVariables.filter(
            (x) => x.id?.startsWith(prefix) && localLabel.test(x.id.slice(prefix.length)),
        );
        if (!locals.some((v) => v.id === prefix + 'credit')) return;
        const sequence = b.statements?.[0];
        const loop = sequence?.at(-1)?.statements?.[0]?.find((x) => x.type === 'repeat_basic')
            ?.statements?.[0];
        const step = loop?.find((x) => x.type === 'repeat_inf')?.statements?.[0] || loop;
        const wrapper = step?.find((x) => ctx.readId(x) === 'ertrbody' + token);
        if (wrapper?.type !== '_if' || field(wrapper)?.type !== 'True' || wrapper.statements?.length !== 1)
            return;
        let body = wrapper.statements[0],
            params = [];
        if (kind === 'b') {
            const input = sequence.find(
                (x) => x.type === 'set_func_variable' && field(x) === prefix + 'left',
            );
            if (!block(input?.params?.[1])) return;
            params = [input.params[1]];
        } else if (kind !== 'i') {
            if (body.length !== 1 || body[0].type !== 'if_else' || body[0].statements?.length !== 2) return;
            params = [field(body[0]), kind === 'u' ? 'until' : 'while'];
            body = body[0].statements[kind === 'u' ? 1 : 0];
        }
        const keep = new Set(flatten([body, params]));
        if (
            flatten(b).some(
                (x) =>
                    x !== b &&
                    !keep.has(x) &&
                    (!bare(x) ||
                        !(
                            autoField.test(ctx.readId(x)) ||
                            x === field(b) ||
                            x === wrapper ||
                            /^ertr[1-69d][0-9a-f]{48,49}$/.test(ctx.readId(x)) ||
                            generatedPart(ctx.readId(x))
                        )),
            )
        )
            return;
        return {
            type: kind === 'b' ? 'repeat_basic' : kind === 'i' ? 'repeat_inf' : 'repeat_while_true',
            statements: [body],
            params,
            locals,
        };
    }

    function projectCode(ctx) {
        const omitted = new Map(),
            links = [],
            retained = new Set(),
            originals = new Map();
        for (const row of ctx.rows) {
            row.nodes.forEach((n, i) => {
                check(!originals.has(n));
                originals.set(n, [row, i]);
                if (row.role && !row.moved?.has(n)) omitted.set(n, row.role);
            });
        }
        const position = (node) => {
            const [row, ordinal] = originals.get(node);
            return { ...where(row), ordinal };
        };
        const drop = (nodes, reason, keep) =>
            visit(nodes, (n) => {
                if (keep?.has(n)) return;
                check(!omitted.has(n) && !retained.has(n));
                omitted.set(n, reason);
            });
        const shape = (b, view, kind) => {
            const keep = new Set(flatten([view.params, view.statements]));
            drop([b.params, b.statements], kind, keep);
            return { ...b, type: view.type, params: view.params, statements: view.statements };
        };
        const resume = new WeakSet();
        const authoredBody = ({ row, body, index, prefix }, b) => {
            const owns = (x) => bare(x) && autoField.test(ctx.readId(x)) && ctx.readId(x).startsWith(prefix);
            const writes = (x, id) =>
                x?.type === 'set_func_variable' &&
                field(x) === id &&
                literal(x.params[1]) &&
                Number(field(x.params[1])) === 1 &&
                flatten(x).length === 2 &&
                flatten(x).every(owns);
            const locals = new Set(list(row.model.localVariables).map((v) => v.id));
            const wrapper = body[0];
            const mode = /^ersfc-condition-(until|while)-(\d+)(?:ef10[0-9a-f]{4})?$/.exec(
                ctx.readId(wrapper),
            );
            let steps = body,
                type = b.type,
                params = b.params.slice(1);
            if (
                body.length === 1 &&
                mode?.[2] === index &&
                wrapper.type === 'if_else' &&
                bare(wrapper) &&
                block(field(wrapper)) &&
                wrapper.statements?.length === 2 &&
                !flatten(params).length
            ) {
                const arm = mode[1] === 'until' ? 0 : 1;
                const stop = wrapper.statements[arm];
                if (
                    stop.length === 2 &&
                    locals.has(row.id + '_done') &&
                    writes(stop[0], row.id + '_done') &&
                    stop[1].type === 'stop_repeat' &&
                    owns(stop[1]) &&
                    flatten(stop[1]).length === 1 &&
                    !flatten(wrapper.params.slice(1)).length
                ) {
                    steps = wrapper.statements[1 - arm];
                    type = 'repeat_while_true';
                    params = [field(wrapper), mode[1]];
                    drop(wrapper, 'flow-control', new Set(flatten([steps, params])));
                }
            }

            const exit = row.id + '_exit';
            if (locals.has(exit)) {
                const visitSteps = (seq) =>
                    seq.forEach((node, i) => {
                        if (node.type !== 'stop_repeat') {
                            for (const sub of node.statements || []) visitSteps(sub);
                        } else if (writes(seq[i - 1], exit)) drop(seq[i - 1], 'flow-control');
                        else resume.add(node);
                    });
                visitSteps(steps);
            }
            return { ...b, type, params, statements: [steps] };
        };
        const rewrite = (b, row, prepared) => {
            if (!block(b)) return b;
            check(!omitted.has(b) && !retained.has(b));
            retained.add(b);
            const restore = ctx.bodies.get(b);
            const target = ctx.byId.get(call(b));
            let current = resume.has(b) ? { ...b, type: 'continue_repeat' } : b;
            if (restore) {
                const { body, row: from } = restore;
                drop(field(b), 'flow-slot');
                links.push({
                    role: 'moved-body',
                    from: where(from),
                    to: position(b),
                    first: body.length ? position(body[0]).ordinal : null,
                    blocks: flatten(body).length,
                });
                current = authoredBody(restore, b);
            } else if (prepared) {
                current = shape(b, prepared, 'loop-steps');
            } else if (internal(target)) {
                const op = operation(b, ctx, target);
                const params = (b.params || []).filter((arg, i) => {
                    if (slotInput(b, arg, i, op, ctx)) {
                        drop(arg, 'call-slot');
                        return false;
                    }
                    return true;
                });
                if (params.length !== b.params?.length) current = { ...b, params };
                if (target.message)
                    current = { ...current, type: target.message.type, params: target.message.params };
                if (target.role === 'signal-copy')
                    current = { ...current, type: 'func_' + ctx.originals.get(target.id).id };
                links.push({
                    role: 'call',
                    at: position(b),
                    functionIndex: target.index,
                    ...(op ? { operation: Number(field(field(b))) } : {}),
                });
            } else {
                const native = coordinate(b, ctx) || frameInput(b, ctx);
                const loop = localLoop(b, row, ctx);
                if (native) current = shape(b, native, 'coordinate-input');
                if (loop) {
                    current = shape(b, loop, 'local-loop');
                    row.locals ||= new Set();
                    for (const v of loop.locals) row.locals.add(v);
                }
            }
            const result = { ...current };
            if (current.params) result.params = current.params.map((arg) => rewrite(arg, row));
            if (current.statements) result.statements = current.statements.map((seq) => sequence(seq, row));
            return result;
        };
        const sequence = (nodes, row) => {
            const prepared = new Map();
            for (let i = 0; i < nodes.length; ++i) {
                const paired = pairedLoop(nodes[i], ctx);
                const parts = paired ? { view: paired } : objectLoop(nodes, i, row, ctx);
                if (!parts) continue;
                const { before, after, view } = parts;
                if (before) drop(before, 'loop-prepare');
                if (after) drop(after, 'loop-finish');
                prepared.set(nodes[i], view);
            }
            const result = [];
            for (const b of nodes) {
                if (omitted.has(b)) continue;
                if (signalWait(b, ctx) && state(ctx.byId.get(waitResource(b)))) {
                    drop(b, 'signal-wait');
                    continue;
                }
                result.push(rewrite(b, row, prepared.get(b)));
            }
            return result;
        };
        for (const row of ctx.rows) {
            if (row.role || !row.key) continue;
            if (!ctx.unique(row)) {
                for (const n of row.nodes) retained.add(n);
                continue;
            }
            const threads = [];
            for (const t of row.threads) {
                if (row.collection === 'objects' && serviceThread(t, row, ctx)) {
                    drop(t, 'service-thread');
                    continue;
                }
                threads.push(sequence(t, row));
            }
            if (row.locals) {
                row.localIndices = row.model.localVariables.flatMap((v, i) => (row.locals.has(v) ? [i] : []));
                row.review = {
                    ...row.model,
                    localVariables: row.model.localVariables.filter((v) => !row.locals.has(v)),
                };
            }
            if (
                row.nodes.some((b) => omitted.has(b)) ||
                row.nodes.some(
                    (b) =>
                        ctx.bodies.has(b) ||
                        ctx.byId.get(call(b))?.message ||
                        ctx.byId.get(call(b))?.role === 'signal-copy',
                )
            ) {
                row.review = { ...(row.review || row.model), [row.key]: encode(row.model[row.key], threads) };
            }
        }
        check(retained.size + omitted.size === ctx.total);
        return { omitted, links };
    }

    const reserved = /^(?:ers0|ersfc|er[ei](?:[nv][0-9a-z]{3,}|[0-9a-z]{3})$|er(?:state|ret|info)$|erfp)/;
    const marker =
        /^(?:erpt1[0-9a-f]{24}|ertra\d|ertr[3c6zy]|ershc|ers0[0-9a-f]{16}b|zs_|zsr_)|er(?:f\d[mxospt]|w[0-5])$/;
    function describe(ctx, omitted, links) {
        const components = [],
            unresolved = [];
        const summary = {
            totalBlocks: ctx.total,
            reviewBlocks: ctx.total - omitted.size,
            generatedBlocks: omitted.size,
            objects: 0,
            functions: 0,
            variables: 0,
            messages: 0,
            tables: 0,
        };
        for (const row of ctx.rows) {
            const ranges = [];
            let unknown = false;
            row.nodes.forEach((b, index) => {
                const reason = omitted.get(b);
                if (!reason) {
                    if (marker.test(ctx.readId(b))) unknown = true;
                    return;
                }
                const last = ranges.at(-1);
                if (last && last[0] + last[1] === index && last[2] === reason) last[1]++;
                else ranges.push([index, 1, reason]);
            });
            if (
                !row.valid ||
                (!ctx.unique(row) && typeof row.id === 'string') ||
                (!row.role && reserved.test(row.id)) ||
                unknown
            ) {
                unresolved.push({
                    ...where(row),
                    reason: !row.valid
                        ? 'ambiguous-dictionary'
                        : !ctx.unique(row)
                          ? 'ambiguous-id'
                          : 'unconfirmed-structure',
                });
            }
            if (row.role) summary[row.collection]++;
            if (row.role || ranges.length)
                components.push({
                    ...where(row),
                    role: row.role || 'mixed',
                    packages: [...row.packages].sort(),
                    ranges,
                    ...(row.original != null ? { originalFunction: row.original } : {}),
                    ...(row.localIndices ? { localIndices: row.localIndices } : {}),
                });
        }
        return {
            schema: 'entryroot.code-origin/1',
            basis: 'saved-structure',
            summary,
            components,
            links,
            unresolved,
        };
    }

    function analyze(project) {
        check(
            project && typeof project === 'object' && (project.objects != null || project.functions != null),
        );
        const ctx = indexProject(project);
        identify(ctx);
        const { omitted, links } = projectCode(ctx);
        return { ctx, omitted, links };
    }

    function partition(project) {
        const { ctx, omitted, links } = analyze(project);
        const map = describe(ctx, omitted, links);
        let length = 0;
        for (const key of ['objects', 'functions', 'variables', 'messages', 'tables']) {
            if (project[key] == null) continue;
            const rows = ctx.rows.filter((r) => r.collection === key && !r.role);
            for (const row of rows)
                if (row.key)
                    visit(list((row.review || row.model)[row.key]), () => {
                        length++;
                    });
            if (map.summary[key] || rows.some((row) => row.review)) {
                project[key] = encode(
                    project[key],
                    rows.map((row) => row.review || row.model),
                );
            }
        }
        check(length === map.summary.reviewBlocks);
        return { map, review: project };
    }

    Object.defineProperty(globalThis, symbol, {
        value: Object.freeze({ analyze, indexProject, partition, visit }),
    });
})();
