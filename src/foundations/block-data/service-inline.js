'use strict';

(() => {
    const CONTRACT = 'entryroot.block-data.service-inline/1';
    const KEY = Symbol.for(CONTRACT);
    if (typeof window !== 'undefined' && globalThis[KEY]?.contract === CONTRACT) return;

    const JSON_ = globalThis[Symbol.for('entryroot.artifact-compiler/1')]?.ownJSON ?? globalThis.JSON;
    const WORKER = /^func_(ers0g[0-9a-f]{48}[0-9a-z]{4})$/;
    const MESSAGE = /^ers0m[0-9a-f]{24}[0-9a-z]{4}$/;

    const TEMP_ID = 'entryrootServiceInlineTemp';

    const UNSAFE = new Set([
        'wait_second',
        'wait_until_true',
        'repeat_basic',
        'repeat_inf',
        'repeat_while_true',
        'message_cast_wait',
        'ask_and_wait',
        'stop_object',
        'stop_repeat',
        'continue_repeat',
        'function_create',
        'function_general',
        'when_message_cast',
        'start_scene',
        'start_neighbor_scene',
        'restart_project',
    ]);

    const BLOCK_DEFAULTS = Object.freeze({
        movable: null,
        deletable: 1,
        emphasized: false,
        readOnly: null,
        copyable: true,
        assemble: true,
    });
    const fullBlock = (block) => {
        for (const [key, value] of Object.entries(BLOCK_DEFAULTS))
            if (!Object.hasOwn(block, key)) block[key] = value;
        if (!Object.hasOwn(block, 'extensions')) block.extensions = [];
        if (!Object.hasOwn(block, 'statements')) block.statements = [];
        block.x = 0;
        block.y = 0;
        return block;
    };
    const serviceEvent = (event) =>
        (event?.type === 'when_message_cast' && MESSAGE.test(String(event.params?.[1]))) ||
        event?.type === 'when_clone_start';
    const workerCall = (block) =>
        block &&
        typeof block.type === 'string' &&
        WORKER.test(block.type) &&
        Array.isArray(block.params) &&
        block.params.length === 2 &&
        block.params[1] === null &&
        block.params[0]?.type === 'text' &&
        /^\d+$/.test(String(block.params[0].params?.[0])) &&
        (!block.statements || block.statements.every((s) => !s || !s.length));
    const guardOf = (block) =>
        block?.type === '_if' &&
        block.params?.[0]?.type === 'False' &&
        Array.isArray(block.statements?.[0]) &&
        block.statements[0].length > 0 &&
        block.statements[0].every(workerCall);

    const madeHere = (objectId) => {
        const prefix = `ri${objectId}_`;
        return (block) => typeof block?.id === 'string' && block.id.startsWith(prefix);
    };
    const inlinedThread = (thread, objectId) => {
        const mine = madeHere(objectId);
        const guard = thread[thread.length - 1];
        return guardOf(guard) && mine(guard) && mine(guard.params[0]) && thread.slice(1, -1).every(mine);
    };

    const SHAPE_OPS = [
        'length_of_list',
        'add_value_to_list',
        'remove_value_from_list',
        'insert_value_to_list',
        'is_included_in_list',
    ];

    const textKey = (text) => {
        let a = 0x811c9dc5,
            b = 0x9dc5811c;
        for (let i = 0; i < text.length; i++) {
            const c = text.charCodeAt(i);
            a = Math.imul(a ^ c, 0x01000193);
            b = Math.imul(b ^ c, 0x5bd1e995) ^ (b >>> 15);
        }
        return `${text.length}:${(a >>> 0).toString(36)}:${(b >>> 0).toString(36)}`;
    };
    const shapeScan = new Map();
    const shapeListsIn = (text) => {
        if (typeof text !== 'string' || !SHAPE_OPS.some((type) => text.includes(`"${type}"`))) return [];
        const key = textKey(text);
        const hit = shapeScan.get(key);
        if (hit) return hit;
        const found = new Set();
        const walk = (v) => {
            if (Array.isArray(v)) {
                v.forEach(walk);
                return;
            }
            if (!v || typeof v !== 'object') return;
            if (SHAPE_OPS.includes(v.type)) {
                for (const param of v.params || [])
                    if (typeof param === 'string' && /^ers0r/.test(param)) found.add(param);
            }
            Object.values(v).forEach(walk);
        };
        try {
            walk(JSON_.parse(text));
        } catch {
            /* 못 읽는 내용은 건너뜀 — 아래 목록에 안 들어감 */
        }
        const out = [...found];
        if (shapeScan.size > 2000) shapeScan.clear();
        shapeScan.set(key, out);
        return out;
    };
    const shapeUsedLists = (artifact) =>
        new Set(
            [
                ...(artifact.functions || []).map((fn) => fn?.content),
                ...(artifact.objects || []).map((object) => object?.script),
            ].flatMap(shapeListsIn),
        );

    const parsed = new Map();
    const workerBody = (fn) => {
        const hit = parsed.get(fn.id);
        if (hit && hit.content === fn.content) return hit.body;
        let body = null;
        try {
            const content = JSON_.parse(fn.content);
            const create = content?.[0]?.[0];
            if (create?.type === 'function_create' && Array.isArray(create.statements?.[0]))
                body = create.statements[0];
        } catch {
            body = null;
        }
        parsed.set(fn.id, { content: fn.content, body });
        return body;
    };
    const isDispatch = (node, worker) =>
        node?.type === 'if_else' &&
        node.params?.[0]?.type === 'boolean_basic_operator' &&
        node.params[0].params?.[0]?.type === `stringParam_${worker}p0` &&
        node.params[0].params[1] === 'LESS_OR_EQUAL' &&
        node.params[0].params[2]?.type === 'text' &&
        /^-?\d+$/.test(String(node.params[0].params[2].params?.[0]));
    const leafOf = (stmts, worker, owner) => {
        const out = [];
        for (const node of stmts) {
            if (isDispatch(node, worker)) {
                const mid = Number(node.params[0].params[2].params[0]);
                out.push(
                    ...leafOf(
                        (owner <= mid ? node.statements?.[0] : node.statements?.[1]) || [],
                        worker,
                        owner,
                    ),
                );
            } else out.push(node);
        }
        return out;
    };
    const safeLeaf = (leaf, worker, localIds) => {
        let safe = true;
        const walk = (v) => {
            if (!safe) return;
            if (Array.isArray(v)) {
                v.forEach(walk);
                return;
            }
            if (!v || typeof v !== 'object') return;
            const type = v.type;
            if (typeof type === 'string') {
                if (UNSAFE.has(type)) safe = false;
                else if (type.startsWith('stringParam_') && type !== `stringParam_${worker}p0`) safe = false;
                else if (
                    (type === 'get_func_variable' || type === 'set_func_variable') &&
                    !localIds.includes(v.params?.[0])
                )
                    safe = false;
            }
            Object.values(v).forEach(walk);
        };
        walk(leaf);
        return safe;
    };

    const readBeforeWrite = (stmts, written, found) => {
        let w = new Set(written);
        const reads = (v) => {
            if (Array.isArray(v)) {
                v.forEach(reads);
                return;
            }
            if (!v || typeof v !== 'object') return;
            if (v.type === 'get_func_variable' && !w.has(v.params?.[0])) found.add(v.params?.[0]);
            Object.values(v).forEach(reads);
        };
        for (const node of stmts) {
            reads(node.params);
            if (node.type === 'set_func_variable') {
                w.add(node.params?.[0]);
                continue;
            }
            const branches = node.statements || [];
            if (node.type === 'if_else') {
                const a = readBeforeWrite(branches[0] || [], w, found),
                    b = readBeforeWrite(branches[1] || [], w, found);
                w = new Set([...a].filter((x) => b.has(x)));
            } else branches.forEach((s) => readBeforeWrite(s || [], w, found));
        }
        return w;
    };

    const derived = new Map();
    const CALLED = /"func_(ers0g[0-9a-f]{48}[0-9a-z]{4})"/g;

    const OWN_LIST = /^ers0r([0-9a-f]{24})[0-9a-f]{24}[0-9a-z]{4}$/;
    const ownLists = (variables, excluded) => {
        const byObject = new Map();
        for (const item of [...(variables || [])].sort((a, b) =>
            String(a?.id).localeCompare(String(b?.id)),
        )) {
            const match = OWN_LIST.exec(String(item?.id || ''));
            if (
                !match ||
                item.variableType !== 'list' ||
                item.object == null ||
                !Array.isArray(item.array) ||
                excluded.has(item.id)
            )
                continue;
            const lists = byObject.get(String(item.object)) || new Map();
            if (!lists.has(match[1])) lists.set(match[1], item);
            byObject.set(String(item.object), lists);
        }
        return byObject;
    };
    const packageOf = (worker) => worker.slice(5, 29);

    const cellPlan = (workers, lists, functions) => {
        const plan = new Map();
        for (const worker of [...workers].sort()) {
            const count = (functions.get(worker)?.localVariables || []).length;
            if (!count) continue;
            const list = lists?.get(packageOf(worker));
            if (!list) return null;
            const entry = plan.get(list.id) || { list, offsets: new Map(), size: 0 };
            entry.offsets.set(worker, entry.size);
            entry.size += count;
            plan.set(list.id, entry);
        }
        return plan;
    };

    const derive = (artifact) => {
        if (!artifact || !Array.isArray(artifact.objects) || !Array.isArray(artifact.functions))
            return { artifact };
        const functions = new Map(artifact.functions.map((fn) => [fn.id, fn]));
        const listsByObject = ownLists(artifact.variables, shapeUsedLists(artifact));
        let objects = null;
        const extended = new Map();
        const detail = { threads: 0, calls: 0, skipped: 0, reused: 0, tempCells: 0 };
        artifact.objects.forEach((object, index) => {
            const script = object?.script;
            if (
                typeof script !== 'string' ||
                !script.includes('func_ers0g') ||
                (!script.includes('when_message_cast') && !script.includes('when_clone_start'))
            )
                return;
            const lists = listsByObject.get(String(object.id));
            const listShape = JSON_.stringify(
                [...(lists?.values() || [])].map((item) => [item.id, item.array.length]),
            );
            const remembered = derived.get(object.id);
            let out, threadCount, extend;
            if (
                remembered &&
                remembered.script === script &&
                remembered.listShape === listShape &&
                remembered.workers.every(([id, content]) => functions.get(id)?.content === content)
            ) {
                detail.reused += 1;
                ({ out, threads: threadCount, extend } = remembered);
            } else {
                let threads;
                try {
                    threads = JSON_.parse(script);
                } catch {
                    return;
                }
                if (!Array.isArray(threads)) return;
                const usedWorkers = new Set([...script.matchAll(CALLED)].map((match) => match[1]));

                const candidate = threads.map((thread) => {
                    if (!Array.isArray(thread) || thread.length < 2 || !serviceEvent(thread[0])) return null;
                    const calls = thread.slice(1);
                    if (!calls.every(workerCall)) return null;
                    const leaves = [];
                    for (const call of calls) {
                        const worker = WORKER.exec(call.type)[1];
                        const fn = functions.get(worker);
                        const body = fn && workerBody(fn);
                        const localIds = (fn?.localVariables || []).map((item) => item.id);
                        const leaf = body ? leafOf(body, worker, Number(call.params[0].params[0])) : null;
                        if (
                            !leaf ||
                            !safeLeaf(leaf, worker, localIds) ||
                            (localIds.length && !lists?.has(packageOf(worker)))
                        ) {
                            detail.skipped += 1;
                            return null;
                        }
                        leaves.push({ call, worker, fn, leaf, localIds });
                    }
                    return leaves;
                });
                const plan = cellPlan(
                    new Set(
                        candidate
                            .filter(Boolean)
                            .flat()
                            .map((item) => item.worker),
                    ),
                    lists,
                    functions,
                );
                threadCount = 0;
                const next = threads.map((thread, threadIndex) => {
                    const leaves = candidate[threadIndex];
                    if (!leaves || !plan) return thread;
                    let serial = 0;
                    const fresh = () => `ri${object.id}_${threadIndex}_${(serial++).toString(36)}`;
                    const text = (value) => fullBlock({ id: fresh(), type: 'text', params: [String(value)] });
                    const inlined = [];
                    for (const { call, worker, fn, leaf, localIds } of leaves) {
                        const owner = Number(call.params[0].params[0]);
                        const entry = localIds.length ? plan.get(lists.get(packageOf(worker)).id) : null;
                        const listId = entry?.list.id;
                        const cell = (localId) =>
                            text(
                                entry.list.array.length +
                                    entry.offsets.get(worker) +
                                    localIds.indexOf(localId) +
                                    1,
                            );
                        const map = (v) => {
                            if (Array.isArray(v)) return v.map(map);
                            if (!v || typeof v !== 'object') return v;
                            if (v.type === `stringParam_${worker}p0`) return text(owner);
                            if (v.type === 'get_func_variable') {
                                return fullBlock({
                                    id: fresh(),
                                    type: 'value_of_index_from_list',
                                    params: [null, listId, null, cell(v.params[0]), null],
                                });
                            }
                            if (v.type === 'set_func_variable') {
                                return fullBlock({
                                    id: fresh(),
                                    type: 'change_value_list_index',
                                    params: [listId, cell(v.params[0]), map(v.params[1]), null],
                                });
                            }
                            const copy = {};
                            for (const [key, item] of Object.entries(v))
                                copy[key] = key === 'id' ? fresh() : map(item);

                            return typeof copy.type === 'string' ? fullBlock(copy) : copy;
                        };
                        const early = new Set();
                        readBeforeWrite(leaf, new Set(), early);
                        for (const localId of localIds.filter((id) => early.has(id))) {
                            const initial = fn.localVariables.find((item) => item.id === localId)?.value ?? 0;
                            inlined.push(
                                fullBlock({
                                    id: fresh(),
                                    type: 'change_value_list_index',
                                    params: [listId, cell(localId), text(initial), null],
                                }),
                            );
                        }
                        inlined.push(...map(leaf));
                    }
                    const guard = fullBlock({
                        id: fresh(),
                        type: '_if',
                        params: [fullBlock({ id: fresh(), type: 'False', params: [null] }), null],
                        statements: [JSON_.parse(JSON_.stringify(leaves.map((item) => item.call)))],
                    });
                    threadCount += 1;
                    detail.calls += leaves.length;
                    return [thread[0], ...inlined, guard];
                });
                out = threadCount ? JSON_.stringify(next) : script;
                extend =
                    threadCount && plan ? [...plan.values()].map((entry) => [entry.list.id, entry.size]) : [];
                derived.set(object.id, {
                    script,
                    listShape,
                    out,
                    threads: threadCount,
                    extend,
                    workers: [...usedWorkers].map((id) => [id, functions.get(id)?.content]),
                });
            }
            detail.threads += threadCount;
            for (const [listId, size] of extend) {
                extended.set(listId, size);
                detail.tempCells += size;
            }
            if (out === script) return;
            objects ||= artifact.objects.slice();
            objects[index] = { ...object, script: out };
        });
        if (!objects) return { artifact, detail };
        const variables = extended.size
            ? (artifact.variables || []).map((item) =>
                  extended.has(item?.id)
                      ? {
                            ...item,
                            array: [
                                ...item.array,
                                ...Array.from({ length: extended.get(item.id) }, () => ({ data: 0 })),
                            ],
                        }
                      : item,
              )
            : artifact.variables;
        return { artifact: { ...artifact, objects, variables }, detail };
    };

    const collapse = (artifact) => {
        let changed = false;
        const detail = { threads: 0, tempCells: 0 };
        if (!artifact || !Array.isArray(artifact.objects)) return { artifact, changed, detail };
        const legacyTemp =
            Array.isArray(artifact.variables) && artifact.variables.some((item) => item?.id === TEMP_ID);
        const functions = new Map((artifact.functions || []).map((fn) => [fn.id, fn]));

        const listsByObject = ownLists(artifact.variables, shapeUsedLists(artifact));
        const strip = new Map();
        for (const object of artifact.objects) {
            const script = object?.script;
            if (typeof script !== 'string' || !script.includes('"False"')) continue;
            let threads;
            try {
                threads = JSON_.parse(script);
            } catch {
                continue;
            }
            if (!Array.isArray(threads)) continue;
            let touched = false;
            const workers = new Set();
            const next = threads.map((thread) => {
                if (!Array.isArray(thread) || thread.length < 2 || !serviceEvent(thread[0])) return thread;
                if (!inlinedThread(thread, object.id)) return thread;
                const guard = thread[thread.length - 1];
                touched = true;
                detail.threads += 1;
                for (const call of guard.statements[0]) workers.add(WORKER.exec(call.type)[1]);
                return [thread[0], ...guard.statements[0]];
            });
            if (!touched) continue;
            object.script = JSON_.stringify(next);
            changed = true;
            if (legacyTemp) continue;
            const plan = cellPlan(workers, listsByObject.get(String(object.id)), functions);
            for (const entry of plan?.values() || []) strip.set(entry.list.id, entry.size);
        }
        if (strip.size) {
            artifact.variables = artifact.variables.map((item) => {
                const size = strip.get(item?.id);
                if (!size || !Array.isArray(item.array) || item.array.length < size) return item;
                detail.tempCells += size;
                return { ...item, array: item.array.slice(0, item.array.length - size) };
            });
        }
        if (legacyTemp) {
            artifact.variables = artifact.variables.filter((item) => item?.id !== TEMP_ID);
            changed = true;
        }
        return { artifact, changed, detail };
    };

    const needsReconcile = (Entry) => {
        for (const object of Entry?.container?.getAllObjects?.() || []) {
            for (const thread of object?.script?.getThreads?.() || []) {
                const blocks = thread?.getBlocks?.() || [];
                const last = blocks[blocks.length - 1];
                if (blocks.length < 2 || !serviceEvent({ type: blocks[0]?.type, params: blocks[0]?.params }))
                    continue;
                if (last?.type !== '_if' || last.params?.[0]?.type !== 'False' || !madeHere(object.id)(last))
                    continue;
                const inner = last.statements?.[0]?.getBlocks?.() || [];
                if (inner.length && inner.every((block) => WORKER.test(String(block?.type)))) return true;
            }
        }
        return false;
    };

    const api = Object.freeze({ contract: CONTRACT, derive, collapse, needsReconcile, TEMP_ID });
    if (typeof module !== 'undefined' && module.exports) module.exports = api;
    if (typeof window === 'undefined') return;
    globalThis[KEY] = api;
    const register = () => {
        const owner = globalThis[Symbol.for('entryroot.artifact-compiler/1')];
        if (
            !owner?.register?.({
                id: 'entryroot.service-inline/v1',
                immutable: true,
                savedForm: true,
                transform: derive,
                reproject: collapse,
                needsReconcile,
            })
        )
            setTimeout(register, 100);
    };
    register();
})();
