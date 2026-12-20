// 편집 중에는 실제 반복문과 실행기에 저장용 분기를 잠깐 연결한다. 블록 보드와 내보내기는 원본만 읽는다.
const loopTypes = new Set(['repeat_inf', 'repeat_basic', 'repeat_while_true']);
const heads = new Set(['set_variable', 'change_variable', '_if', 'if_else']);
const native = new Set([
    'text',
    'number',
    'if_else',
    'change_value_list_index',
    'set_variable',
    'True',
    'boolean_and_or',
    'boolean_basic_operator',
    'value_of_index_from_list',
    'calc_operation',
    'calc_basic',
    'coordinate_object',
    'get_variable',
]);

// 등록과 화면 생성이 없는 읽기 전용 실행 표본이다. 값과 분기 처리는 순정 Scope가 담당한다.
function view(entry, thread, row, root, allowed) {
    function sequence(rows, parent) {
        const arm = Object.create(entry.Thread.prototype);
        const blocks = rows.map((b, i) => build(b, arm, () => blocks[i + 1] ?? null));
        return Object.assign(arm, {
            parent,
            getCode: () => thread.getCode(),
            getFirstBlock: () => blocks[0],
            getBlock: (i) => blocks[i],
            getBlocks: () => blocks.slice(),
        });
    }
    function build(data, owner, next) {
        if (!data?.type) return data;
        const { type, id } = data,
            schema = entry.block[type];
        if (!schema || (!native.has(type) && !allowed.has(type))) throw Error('RAY_VIEW_BLOCK');
        const model = Object.create(entry.Block.prototype);
        const params = (data.params ?? []).map((v) => build(v, owner, () => null));
        const statements = (data.statements ?? []).map((a) => sequence(a ?? [], model));
        return Object.assign(model, {
            id,
            type,
            data,
            thread: owner,
            params,
            statements,
            view: root.view,
            getSchema: () => schema,
            getNextBlock: next,
        });
    }
    return build(row, thread, () => root.getNextBlock());
}

function shadow(entry, thread, packed, allowed) {
    const blocks = thread.getBlocks();
    const at = packed.findIndex((b) => /^erqv1[hda]_/.test(b.id));
    if (at < 0 || blocks.slice(0, at).some((b) => !heads.has(b.type))) return;
    if (
        packed[at].id.startsWith('erqv1a_')
            ? blocks.length !== packed.length
            : blocks.length < packed.length + 3
    )
        return;
    const end = blocks.length - (packed.length - at);
    if (packed.some((b, i) => i !== at && b.id !== blocks[i < at ? i : end + i - at]?.id)) return;
    const group = view(entry, thread, packed[at], blocks[end], allowed);
    let first = group;
    for (let i = at - 1; i >= 0; i--) {
        const tail = first;
        first = Object.create(blocks[i], { getNextBlock: { value: () => tail } });
    }
    return Object.create(thread, { getFirstBlock: { value: () => first } });
}

function branches(entry, plan, pass) {
    const vars = entry.variableContainer;
    const result = plan.functions.find((f) => f.sourceId === 'collider-raycast-result').id;
    const key = 'func_' + result.slice(0, 28);
    const suffix = new Set(
        plan.functions.filter((f) => f.sourceId.startsWith('collider-raycast-')).map((f) => f.id.slice(-4)),
    );
    const functions = Object.keys(vars.functions_).map((id) => ({ id }));
    const allowed = new Set(
        functions.map((f) => 'func_' + f.id).filter((t) => t.startsWith(key) && suffix.has(t.slice(-4))),
    );
    if (!allowed.size) return [];
    const entries = [];
    for (const o of entry.container.getAllObjects()) {
        const code = o.script;
        if (
            !code?.getThreads ||
            typeof code.tick !== 'function' ||
            Object.hasOwn(code, 'tick') ||
            !Object.isExtensible(code)
        )
            continue;
        const repeats = [];
        for (const t of code.getThreads())
            for (const b of t.getBlocks()) {
                if (!loopTypes.has(b.type)) continue;
                const commands = b.statements[0]?.getBlocks?.();
                if (commands?.some((z) => z.type === 'set_variable' && allowed.has(z.params[1]?.type)))
                    repeats.push(b);
            }
        if (repeats.length) entries.push({ o, code, repeats });
    }
    if (!entries.length) return [];
    const info = (v, kind) => ({
        id: v.id_ ?? v.id,
        object: v.object_ ?? v.object,
        variableType: kind,
        isRealTime: v.isRealTime_,
        isCloud: v.isCloud_ || v.isCloud === true,
    });
    const variables = vars.variables_.map((v) => info(v, 'variable'));
    for (const v of vars.lists_) variables.push({ ...info(v, 'list'), array: v.getArray() });
    const objects = entries.map(({ o, repeats }) => ({
        id: o.id,
        script: JSON.stringify(repeats.map((b) => [b.toJSON()])),
    }));
    const resultRows = pass.transform({ objects, variables, functions }).artifact.objects;
    const selected = [];
    for (const [j, { code, repeats }] of entries.entries()) {
        if (resultRows[j] === objects[j]) continue;
        const rows = JSON.parse(resultRows[j].script),
            map = new Map();
        for (const [i, loop] of repeats.entries()) {
            const thread = loop.statements[0];
            const compiled = shadow(entry, thread, rows[i][0].statements[0], allowed);
            if (compiled) map.set(thread, compiled);
        }
        if (map.size) selected.push({ code, map });
    }
    return selected;
}

// 실행 중 편집과 광선 표시에서는 항상 원래 호출을 사용한다. 다른 물체의 실행기는 바꾸지 않는다.
export function playReads(entry, plan, pass) {
    const watches = [],
        installed = [];
    let open = true;
    function stop() {
        if (!open) return;
        open = false;
        for (const { code, tick } of installed) if (code.tick === tick) delete code.tick;
        for (const listener of watches.splice(0)) listener?.destroy?.();
        installed.length = 0;
        entry.removeEventListener?.('stop', stop);
    }
    try {
        const step = entry.Executor?.prototype?.stepInto;
        if (
            !step ||
            !entry.commander?.doEvent?.attach ||
            !entry.addEventListener ||
            !entry.removeEventListener ||
            typeof globalThis.__entryRootPhysicsVisualization?.isRayEnabled !== 'function'
        )
            return;
        const selected = branches(entry, plan, pass);
        if (!selected.length) return;
        for (const { code, map } of selected) {
            const base = code.tick;
            function dispatch(thread) {
                return step.call(this, (open && map.get(thread)) || thread);
            }
            function tick(...args) {
                const enable = globalThis.__entryRootPhysicsVisualization?.isRayEnabled;
                if (!open || typeof enable !== 'function' || enable()) return Reflect.apply(base, this, args);
                const patched = [];
                try {
                    for (const run of this.executors) {
                        if (
                            run.stepInto !== step ||
                            Object.hasOwn(run, 'stepInto') ||
                            !Object.isExtensible(run)
                        )
                            continue;
                        run.stepInto = dispatch;
                        patched.push(run);
                    }
                    return Reflect.apply(base, this, args);
                } finally {
                    for (const run of patched) if (run.stepInto === dispatch) delete run.stepInto;
                }
            }
            watches.push(code.changeEvent.attach(null, stop));
            code.tick = tick;
            installed.push({ code, tick });
        }
        watches.push(
            entry.commander.doEvent.attach(null, (type) => {
                if (
                    (type >= 101 && type <= 124 && type !== 110 && type !== 112) ||
                    type === 302 ||
                    type === 303 ||
                    (type >= 1001 && type <= 1009)
                )
                    stop();
            }),
        );
        entry.addEventListener('stop', stop);
        return stop;
    } catch {
        stop();
    }
}
