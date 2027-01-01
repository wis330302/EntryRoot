'use strict';

(() => {
    const key = Symbol.for('entryroot.flow-repeat/1');
    if (globalThis[key]) return;
    const contract = 'entryroot.flow-repeat/1';
    const scale = globalThis[Symbol.for('entryroot.stored-choices/1')]?.scale;
    const capability = scale?.capability;
    const scalar = new Set([
        'number',
        'text',
        'angle',
        'True',
        'False',
        'calc_basic',
        'calc_operation',
        'quotient_and_mod',
        'boolean_basic_operator',
        'boolean_and_or',
        'boolean_not',
        'get_variable',
        'set_variable',
        'change_variable',
        '_if',
        'if_else',
        'get_x_coordinate',
        'get_y_coordinate',
        'get_rotation_direction',
        'coordinate_object',
        'reach_something',
        'is_press_some_key',
        'mouse_pressed',
        'get_mouse_coordinate',
        'calc_rand',
        'combine_something',
        'length_of_list',
        'value_of_index_from_list',
        'change_value_list_index',
        'add_value_to_list',
        'delete_value_from_list',
        'message_cast',
        'create_clone',
        'delete_clone',
        'show',
        'hide',
    ]);
    const instant = new Set(['index_of_string', 'change_to_some_shape', 'change_to_next_shape']);
    const axes = new Map([
        ['move_x', 'x'],
        ['move_y', 'y'],
        ['locate_x', 'x'],
        ['locate_y', 'y'],
        ['move_direction', 'xy'],
        ['locate_xy', 'xy'],
        ['rotate_relative', 'r'],
        ['rotate_absolute', 'r'],
        ['direction_relative', 'd'],
        ['direction_absolute', 'd'],
    ]);
    const loops = new Set(['repeat_basic', 'repeat_inf', 'repeat_while_true']);
    const storedChoice = (nativeBlock, project) => {
        if (!scale?.nativeBlocks.includes(nativeBlock)) return null;
        let source = scale;
        if (!runtime?.installStored && Array.isArray(project?.variables)) {
            const catalog = [scale, ...(scale.previous || [])];
            const matches = project.variables
                .map((item) => catalog.find((c) => c.scaleModel.id === item?.id))
                .filter(Boolean);
            if (matches.length > 1) return null;
            source = matches[0] || scale;
        }
        const { ownerKey, scaleModel, scaleIndex } = source;
        return {
            ...scale.forms?.[nativeBlock],
            ownerKey,
            nativeBlock,
            capability,
            scaleKind: 'list',
            scaleEntryId: scaleModel.id,
            scaleIndex,
            scaleModel,
        };
    };
    const handles = (c) =>
        !!capability && c?.capability === capability && !c.kind && loops.has(c.nativeBlock);
    const roles = (c) =>
        (c.nativeBlock === 'repeat_basic' ? ['plain', 'motion', 'lifetime'] : ['plain', 'motion'])
            .concat('control')
            .map((group) => 'repeat-' + c.nativeBlock + '-local1-' + group);
    const cloneLifetime = (t) =>
        t[0]?.type === 'when_clone_start' && t.at(-1)?.type === 'delete_clone' ? t.at(-2) : null;
    const identity = (c, role) =>
        handles(c) && (role.includes('-local1-') || role.startsWith('group-'))
            ? contract + '/' + c.scaleEntryId
            : null;
    const marker = /^ertr1[0-9a-f]{48}$/;
    const referencesLocal = (type) =>
        type === 'get_func_variable' ||
        type === 'set_func_variable' ||
        /^(?:string|boolean)Param_/.test(type);

    const slot = (node, name) => node?.params?.[globalThis.Entry.block[node.type]?.paramsKeyMap?.[name]];
    const literal = (node) => (node?.type === 'number' ? Number(slot(node, 'NUM')) : NaN);
    const independent = (a, b) =>
        [...a.writes].every((id) => !b.reads.has(id) && !b.writes.has(id)) &&
        [...b.writes].every((id) => !a.reads.has(id));
    const pairKey = (objectId, node) => objectId + '\u0000' + node.id;
    const parse = (value) => (typeof value === 'string' ? JSON.parse(value) : value);
    const forbidden = (value, self) => {
        if (!value || typeof value !== 'object') return false;
        if (Array.isArray(value)) return value.some((v) => forbidden(v, self));
        if (value.type === 'create_clone' && (!self || slot(value, 'VALUE') !== 'self')) return true;
        if (
            [
                'change_object_index',
                'stop_object',
                'restart_project',
                'change_scene',
                'start_scene',
                'start_neighbor_scene',
            ].includes(value.type)
        ) {
            return true;
        }
        return forbidden(value.params, self) || forbidden(value.statements, self);
    };

    const signalTag = /^ertr6[0-9a-f]{48}$/;
    const signalTime = (choices) => [...choices.values()].find((c) => c.capability === capability && !c.kind);
    const signalField = (b, c) => {
        if (b.type === 'set_variable' || b.type === 'change_variable') {
            return slot(b, 'VARIABLE') === c.scaleEntryId;
        }
        if (b.type === 'change_value_list_index' && slot(b, 'LIST') === c.scaleEntryId) {
            const index = slot(b, 'INDEX');
            const value = index?.type === 'text' ? Number(slot(index, 'NAME')) : literal(index);
            return !Number.isFinite(value) || value === c.scaleIndex;
        }
        return (
            (b.type === 'add_value_to_list' || b.type === 'delete_value_from_list') &&
            slot(b, 'LIST') === c.scaleEntryId
        );
    };

    const signalNodes = (root, choices, conf, replay) => {
        const nodes = [];
        const walk = (b) => {
            if (!b || typeof b !== 'object') return;
            if (Array.isArray(b)) return b.forEach(walk);
            if (typeof b.getBlocks === 'function') return walk(b.getBlocks());
            const type = b.type;
            const c = choices.get(type);
            const timed =
                c?.capability === capability &&
                b.params?.[c.modeIndex] === 'scaled' &&
                !replay?.alreadyOpen?.get(type)?.has(b.id);
            const control = signalField(b, conf);
            const call = type?.startsWith('func_') ? type.slice(5) : null;
            const message = type === 'message_cast' || type === 'message_cast_wait' ? slot(b, 'VALUE') : null;
            if (timed || control || call || message) {
                nodes.push({ timed, control, call, message, wait: type === 'message_cast_wait', id: b.id });
            }
            walk(b.params);
            if (type === '_if' || type === 'if_else') {
                const test = slot(b, 'BOOL')?.type;
                if (test === 'True' || test === 'False') return walk(b.statements?.[test === 'True' ? 0 : 1]);
            }
            walk(b.statements);
        };
        walk(root);
        return nodes;
    };

    function signalPlan(project, choices, conf, replay) {
        const records = [],
            selected = new Set(),
            control = new Set(),
            required = new Set();
        const receivers = new Set(),
            senders = new Set(),
            waits = new Set();
        const tasks = new Set(),
            other = new Set(),
            delays = new Set();
        const result = { receivers, senders, waits, tasks, other, delays };
        const entries = project.objects.filter(
            (o) => typeof o.script !== 'string' || /message_cast|func_/.test(o.script),
        );
        if (!entries.some((o) => typeof o.script !== 'string' || o.script.includes('when_message_cast'))) {
            return result;
        }
        const functions = new Map(project.functions.map((f) => [f.id, f]));
        const definitions = new Map();
        const signals = new Map();
        for (const o of entries) {
            const scene = o.scene?.id ?? o.scene ?? '';
            const channel = (id) => scene + '\u0000' + id;
            for (const t of parse(o.script || [])) {
                const hat = t?.[0];
                if (!hat || t.length < 2) continue;
                const received = hat.type === 'when_message_cast' && slot(hat, 'VALUE');
                const r = {
                    key: pairKey(o.id, hat),
                    id: received && channel(received),
                    sends: new Set(),
                    sync: new Map(),
                    calls: new Set(),
                    timed: false,
                    control: false,
                };
                const visit = (nodes) => {
                    for (const node of nodes) {
                        if (node.timed) r.timed = true;
                        if (node.message) {
                            r.sends.add(channel(node.message));
                            if (node.wait) r.sync.set(node.id, channel(node.message));
                        }
                        if (node.control) r.control = true;
                        const id = node.call;
                        if (!id || r.calls.has(id) || !functions.has(id)) continue;
                        r.calls.add(id);
                        if (!signals.has(id)) {
                            const body = parse(functions.get(id).content);
                            definitions.set(id, body);
                            signals.set(id, signalNodes(body, choices, conf, replay));
                        }
                        visit(signals.get(id));
                    }
                };
                visit(signalNodes(t, choices, conf, replay));
                if (r.timed) {
                    if (r.id) selected.add(r.id);
                    for (const id of r.sends) selected.add(id);
                }
                if (r.id && r.control) control.add(r.id);
                records.push(r);
            }
        }
        if (!selected.size) return result;

        let changed;
        do {
            changed = false;
            for (const r of records) {
                if (r.id && selected.has(r.id)) {
                    for (const id of r.sends)
                        if (!selected.has(id)) {
                            selected.add(id);
                            changed = true;
                        }
                }
                if (
                    r.id &&
                    !r.control &&
                    (required.has(r.id) || [...r.sends].some((id) => control.has(id)))
                ) {
                    r.control = true;
                    if (r.id) control.add(r.id);
                    changed = true;
                }
                if (r.control)
                    for (const id of r.sync.values()) {
                        if (!required.has(id)) {
                            required.add(id);
                            changed = true;
                        }
                    }
            }
        } while (changed);
        for (const r of records) {
            const guarded = r.id && selected.has(r.id) && (!r.control || replay?.receivers.has(r.key));
            if (guarded) receivers.add(r.key);
            if (r.timed && r.sync.size && !r.control) {
                senders.add(r.key);
                for (const id of r.sync.keys()) waits.add(id);
            }
            for (const id of r.calls) (guarded ? tasks : other).add(id);
        }
        const delayed = (b) => {
            if (!b || typeof b !== 'object') return false;
            if (Array.isArray(b)) return b.some(delayed);
            if (typeof b.getBlocks === 'function') return delayed(b.getBlocks());
            const type = choices.get(b.type)?.nativeBlock || b.type;
            return (
                yields(type) ||
                (type?.startsWith('func_') && delays.has(type.slice(5))) ||
                delayed(b.statements)
            );
        };
        do {
            changed = false;
            for (const id of tasks) {
                if (!delays.has(id) && delayed(definitions.get(id))) {
                    delays.add(id);
                    changed = true;
                }
            }
        } while (changed);
        return result;
    }

    const yields = (type) =>
        loops.has(type) ||
        [
            'wait_until_true',
            'wait_second',
            'message_cast_wait',
            'move_xy_time',
            'locate_xy_time',
            'locate_object_time',
            'rotate_by_time',
            'direction_relative_duration',
            'dialog_time',
            'sound_something_wait_with_block',
            'sound_something_second_wait_with_block',
            'sound_from_to_and_wait',
            'ask_and_wait',
        ].includes(type);

    const guardedId = (id, stableHex) => 'ers0' + stableHex('signal/' + id) + 'cadr';
    const decodeCode = (s) => (typeof s === 'string' ? JSON.parse(s) : JSON.parse(JSON.stringify(s)));
    const saveCode = (model, field, value) => {
        model[field] = typeof model[field] === 'string' ? JSON.stringify(value) : value;
    };

    const specialize = (fn, id, code, stableHex) => {
        const model = { ...fn, id };
        const locals = new Map();
        if (Array.isArray(fn.localVariables)) {
            model.localVariables = fn.localVariables.map((v, i) => {
                const key = id + '_s' + i;
                locals.set(v.id, key);
                return { ...v, id: key };
            });
        }
        const rename = (b) => {
            if (!b || typeof b !== 'object') return;
            if (Array.isArray(b)) return b.forEach(rename);
            if (b.id) b.id = 'ertr8' + stableHex(id + '/' + b.id);
            if (referencesLocal(b.type)) {
                if (b.type.endsWith('_func_variable')) {
                    const index = globalThis.Entry.block[b.type].paramsKeyMap.VARIABLE;
                    b.params[index] = locals.get(b.params[index]) || b.params[index];
                } else b.type = b.type.replace('Param_' + fn.id + '_', 'Param_' + id + '_');
            }
            rename(b.params);
            rename(b.statements);
        };
        rename(code);
        return model;
    };

    function gateSignals(source, project, choices, api) {
        const conf = signalTime(choices);
        if (!conf) return;
        const { receivers, waits, other, delays } = signalPlan(source, choices, conf, api.board?.signals);
        if (!receivers.size && !waits.size) return;
        const { emit, read, compare, num, contextIdentity, stableHex } = api;
        const c = { ...contextIdentity(conf, 'group-signals'), configuration: conf };

        if (api.tag) {
            for (const id of delays) if (api.isHelper(id)) delays.delete(id);
        }
        const copies = new Map();
        const declared = new Set(project.functions.map((f) => f.id));
        for (const id of delays)
            if (other.has(id)) {
                const name = guardedId(id, stableHex);
                if (declared.has(name)) throw new Error('ENTRY_FLOW_CHOICE_FUNCTION_COLLISION');
                declared.add(name);
                copies.set(id, name);
            }
        let serial = 0;
        const wait = () =>
            emit(
                c,
                'wait_until_true',
                {
                    BOOL: compare(c, read(c), 'GREATER', num(c, 0)),
                },
                {},
                'ertr6' + stableHex(String(serial++)),
            );

        const held = (b) => api.tag && b?.type === 'wait_until_true' && signalTag.test(b.id);
        const enter = (actions, protectedBody, start) => {
            const output = start && !held(actions[0]) ? [wait()] : [];
            let delayed = false;
            for (const [i, b] of actions.entries()) {
                if (held(b)) {
                    output.push(b);
                    continue;
                }
                const call = b.type?.startsWith('func_') && b.type.slice(5);
                if (protectedBody && copies.has(call)) b.type = 'func_' + copies.get(call);
                const timed = eventClock(b.statements?.[0] || []);
                let boundary = !timed && (yields(b.type) || delays.has(call));
                for (const branch of b.statements || []) {
                    if (timed) continue;
                    const guarded = protectedBody && loops.has(b.type);
                    if (branch.length && enter(branch, protectedBody, guarded)) {
                        boundary = true;
                    }
                }
                output.push(b);
                if (
                    ((waits.has(b.id) && b.type === 'message_cast_wait') ||
                        (protectedBody && boundary && i + 1 < actions.length)) &&
                    !held(actions[i + 1])
                )
                    output.push(wait());
                delayed ||= boundary;
            }
            actions.splice(0, actions.length, ...output);
            return delayed;
        };
        for (const o of project.objects) {
            if (typeof o.script === 'string' && !o.script.includes('message_cast')) continue;
            const scripts = decodeCode(o.script || []);
            let changed = false;
            for (const t of scripts) {
                if (!t.length) continue;
                const active = receivers.has(pairKey(o.id, t[0]));
                if (!active && !waits.size) continue;
                const body = t.slice(1);
                enter(body, active, active);
                t.splice(1, t.length - 1, ...body);
                changed = true;
            }
            if (changed) saveCode(o, 'script', scripts);
        }
        for (const fn of project.functions.slice()) {
            const active = delays.has(fn.id);
            if (
                !active &&
                (!waits.size || (typeof fn.content === 'string' && !fn.content.includes('message_cast_wait')))
            )
                continue;
            const code = decodeCode(fn.content);
            const id = copies.get(fn.id);
            const model = id ? specialize(fn, id, code, stableHex) : fn;
            for (const t of code) enter(t, active, false);
            saveCode(model, 'content', code);
            if (id) project.functions.push(model);
        }
    }

    function stripSignals(project, stableHex, tag = '') {
        let removed = false;
        const shortLoop = project.functions.some((f) =>
            /ertr[9d][0-9a-f]{48}/.test(
                typeof f.content === 'string' ? f.content : JSON.stringify(f.content),
            ),
        );
        const tagged = (value) => (typeof value === 'string' ? /ertr[68]/.test(value) : !!value?.length);
        const copies = new Map(),
            receivers = new Set();
        if (
            !project.objects.some((o) => tagged(o.script)) &&
            !project.functions.some((f) => tagged(f.content))
        ) {
            return { current: shortLoop, copies, receivers };
        }
        const aliases = new Map(project.functions.map((f) => [guardedId(f.id, stableHex), f.id]));
        for (const f of project.functions) {
            if (aliases.has(f.id) && tagged(f.content)) copies.set(f.id, aliases.get(f.id));
        }
        project.functions = project.functions.filter((f) => !copies.has(f.id));
        const savedGate = (b) => b?.type === 'wait_until_true' && signalTag.test(b.id) && b.id.endsWith(tag);
        const strip = (body) => {
            for (let i = body.length - 1; i >= 0; i--) {
                const b = body[i];
                if (savedGate(b)) {
                    body.splice(i, 1);
                    removed = true;
                } else {
                    const id = b.type?.startsWith('func_') && b.type.slice(5);
                    if (copies.has(id)) b.type = 'func_' + copies.get(id);
                    for (const branch of b.statements || []) strip(branch);
                }
            }
        };
        for (const [models, key] of [
            [project.objects, 'script'],
            [project.functions, 'content'],
        ]) {
            for (const item of models) {
                if (!tagged(item[key]) && !copies.size) continue;
                const scripts = parse(item[key] || []);
                for (const t of scripts) {
                    if (key === 'script' && t[0]?.type === 'when_message_cast' && savedGate(t[1])) {
                        receivers.add(pairKey(item.id, t[0]));
                    }
                    strip(t);
                }
                saveCode(item, key, scripts);
            }
        }
        return { current: removed || shortLoop, copies, receivers };
    }

    const motionOps = new Set([
        'number',
        'get_variable',
        'calc_basic',
        'calc_operation',
        'quotient_and_mod',
        'boolean_basic_operator',
        'boolean_and_or',
        'boolean_not',
        'True',
        'False',
        'is_press_some_key',
        'mouse_pressed',
    ]);

    function forecast(moves, before, contact, after, effect, contactWrites, analyzePart) {
        const needed = new Set(),
            written = new Set(),
            changedAfter = new Set();
        const direct = new Set(
            Object.values(moves)
                .filter((x) => x.type === 'get_variable')
                .map((x) => slot(x, 'VARIABLE')),
        );
        let reacts = false;
        const collect = (v) => {
            if (!v || typeof v !== 'object') return true;
            if (!motionOps.has(v.type)) return false;
            if (v.type === 'get_variable') needed.add(slot(v, 'VARIABLE'));
            return !v.params || v.params.every(collect);
        };
        if (!Object.values(moves).every(collect)) return null;
        const select = (body, late) => {
            const result = [];
            for (const b of body) {
                if (b.type === 'set_variable' || b.type === 'change_variable') {
                    const id = slot(b, 'VARIABLE');
                    if (!needed.has(id)) continue;
                    if (!collect(slot(b, 'VALUE'))) return null;
                    written.add(id);
                    if (late) changedAfter.add(id);
                    result.push(b);
                } else if (b.type === '_if' || b.type === 'if_else') {
                    const branches = b.statements.map((part) => select(part, late));
                    if (branches.some((x) => !x)) return null;
                    if (!branches.some((x) => x.length)) continue;
                    if (b === contact) reacts = true;
                    else if (!collect(slot(b, 'BOOL'))) return null;
                    result.push({ ...b, statements: branches });
                }
            }
            return result;
        };
        let pre, post, previous;
        do {
            previous = needed.size;
            pre = select(before);
            post = select([contact, ...after], true);
            if (!pre || !post || [...contactWrites].some((id) => needed.has(id) && !direct.has(id)))
                return null;
        } while (needed.size !== previous);
        if ([...needed].some((id) => !id || (effect.writes.has(id) && !written.has(id)))) return null;
        if (effect.calls) {
            for (const b of [...before, contact, ...after]) {
                if (!JSON.stringify(b).includes('"func_')) continue;
                const s = analyzePart([b]);
                if (!s || [...s.writes].some((id) => needed.has(id))) return null;
            }
        }
        return { pre, post, written, needed, changedAfter, reacts };
    }

    const usesCurrentSpeed = (actor, input) =>
        input?.type === 'get_variable' && !actor.route.changedAfter.has(slot(input, 'VARIABLE'));

    function contactPlans(project, choices, analyze, current = true) {
        const pairs = new Map();
        if (project.objects.length < 2) return pairs;
        const active = [],
            neutral = [];
        const common = [...choices.values()].find((c) => handles(c) && c.nativeBlock === 'repeat_inf');
        let definitions;

        const actionBody = (block) => {
            if (!block.type?.startsWith('func_')) return [block];
            definitions ||= new Map(project.functions.map((f) => [f.id, f]));
            const f = definitions.get(block.type.slice(5));
            const root = f && parse(f.content)?.[0]?.[0];
            if (root?.type !== 'function_create') return [block];
            const actions = root.statements?.[0];
            const move = (b) => ['move_x', 'move_y'].includes(choices.get(b.type)?.nativeBlock || b.type);
            const hasMove = actions?.some(
                (b) =>
                    move(b) ||
                    ((b.type === '_if' || (current && b.type === 'if_else')) &&
                        slot(b, 'BOOL')?.type === 'reach_something'),
            );
            if (
                !hasMove &&
                !(
                    current &&
                    actions?.length &&
                    actions.every((b) => b.type === 'change_variable' || b.type === 'set_variable')
                )
            )
                return [block];
            if (!(block.params?.length > 1 || block.params?.some((p) => p != null && p !== 0)))
                return actions;
            if (!current || !move(actions[0])) return [block];
            const params = new Map();
            for (let field = slot(root, 'FIELD'); field; field = slot(field, 'NEXT')) {
                if (field.type === 'function_field_label') continue;
                if (field.type !== 'function_field_string') return [block];
                const name = slot(field, 'PARAM')?.type;
                const input = block.params[params.size];
                if (!name || !['number', 'get_variable'].includes(input?.type)) return [block];
                params.set(name, input);
            }
            if (!params.size) return [block];
            return actions.map((b) => {
                const input = move(b) && params.get(slot(b, 'VALUE')?.type);
                if (!input) return b;
                const copy = { ...b, params: b.params.slice() };
                copy.params[globalThis.Entry.block[b.type].paramsKeyMap.VALUE] = input;
                return copy;
            });
        };
        const safe = (body, conf, node) => {
            if (!body.length) return true;
            const s = analyze({ ...node, statements: [body] }, conf);
            return s && !s.observes && !s.barrier && !s.axes.size && !s.captures;
        };
        const candidate = (o, scripts) => {
            const starts = scripts.filter((t) => t[0]?.type === 'when_run_button_click');
            if (starts.length !== 1 || starts[0].length < 2) return null;
            const node = starts[0].at(-1),
                conf = choices.get(node?.type);
            if (
                !handles(conf) ||
                node.params?.[conf.modeIndex] !== 'scaled' ||
                conf.nativeBlock === 'repeat_while_true'
            )
                return null;
            const initial = new Map();
            for (const block of starts[0].slice(1, -1)) {
                if (!current || block.type !== 'set_variable') return null;
                const value = literal(slot(block, 'VALUE')),
                    id = slot(block, 'VARIABLE');
                if (!Number.isFinite(value) || !id || id === conf.scaleEntryId) return null;
                initial.set(id, value);
            }
            const finite = conf.nativeBlock === 'repeat_basic';
            const limit = finite ? literal(node.params[0]) : Infinity;
            if (finite && (!Number.isSafeInteger(limit) || limit < 1)) return null;
            const effect = analyze(node, conf);
            if (!effect?.contact || effect.barrier || !effect.axes.size || effect.captures) return null;
            let extended = false;
            const body = node.statements[0].flatMap((b) => {
                const actions = actionBody(b);
                if (
                    actions[0] !== b &&
                    (b.params?.length > 1 ||
                        actions.every((x) => ['change_variable', 'set_variable'].includes(x.type)))
                )
                    extended = true;
                return actions;
            });
            const movement = (b) => choices.get(b?.type)?.nativeBlock || b?.type;
            const isMove = (b) => ['move_x', 'move_y'].includes(movement(b));
            const i = body.findIndex(isMove);
            if (i < 0) return null;
            const speed = { x: 0, y: 0 },
                moves = {};
            let variable = extended;
            let j = i;
            while (isMove(body[j])) {
                const motion = body[j++],
                    mode = choices.get(motion.type);
                if (mode && motion.params[mode.modeIndex] !== 'default') return null;
                const axis = movement(motion).slice(-1);
                const operand = slot(motion, 'VALUE');
                if (!operand || moves[axis]) return null;
                moves[axis] = operand;
                const step = literal(operand);
                if (!Number.isFinite(step) || !step) variable = true;
                else speed[axis] = step;
            }
            const action = body[j];
            if (action?.type !== '_if' && (!current || action?.type !== 'if_else')) return null;
            const test = slot(action, 'BOOL');
            const change = action.statements?.flat();
            if (test?.type !== 'reach_something' || !change?.length) return null;
            if (
                change.length !== 1 ||
                change[0].type !== 'change_variable' ||
                !Number.isFinite(literal(slot(change[0], 'VALUE')))
            ) {
                if (!current || !safe(change, conf, node)) return null;
                variable = true;
            }
            const response = analyze({ ...node, statements: [change] }, conf);
            if (!response) return null;
            if (effect.axes.size !== j - i) return null;
            if (!safe([...body.slice(0, i), ...body.slice(j + 1)], conf, node)) return null;
            const lateWrites = new Set();
            for (const t of scripts) {
                if (t === starts[0] || !t.length) continue;
                if (t[0].type !== 'when_message_cast' || !safe(t.slice(1), conf, node)) return null;
                if (t.length > 1) {
                    const side = analyze({ ...node, statements: [t.slice(1)] }, conf);
                    for (const id of side.writes) lateWrites.add(id);
                }
            }
            const target = slot(test, 'VALUE');
            if (!target || /wall/.test(target)) return null;
            if (!current && variable) return null;
            for (const id of initial.keys()) effect.writes.add(id);
            const predict = () =>
                forecast(moves, body.slice(0, i), action, body.slice(j + 1), effect, response.writes, (b) =>
                    analyze({ ...node, statements: [b] }, conf),
                );
            return {
                key: pairKey(o.id, node),
                id: o.id,
                scene: o.scene?.id ?? o.scene,
                conf,
                target,
                speed,
                effect,
                limit,
                moves,
                variable,
                predict,
                lateWrites,
                initial,
            };
        };
        for (const [order, o] of project.objects.entries()) {
            const scripts = parse(o.script || []);
            if (!Array.isArray(scripts) || forbidden(scripts, true)) return pairs;
            if (current && !scripts.some((t) => t?.length > 1)) continue;
            const actor = candidate(o, scripts);
            if (!actor && current && common) {
                const summary = analyze(
                    { id: o.id, statements: [scripts.flatMap((t) => t.slice(1))] },
                    common,
                );
                if (
                    summary &&
                    !summary.observes &&
                    !summary.events &&
                    !summary.calls &&
                    !summary.captures &&
                    !summary.axes.size &&
                    !summary.contact
                ) {
                    neutral.push(summary);
                    continue;
                }
            }
            if (actor) {
                actor.order = order;
                actor.gap = neutral.slice();
            }
            neutral.length = 0;
            active.push(actor);
        }
        if (!active.some(Boolean)) return pairs;
        for (const f of project.functions) {
            if (typeof f.content === 'string' && !/clone|index|stop_object|restart|scene/.test(f.content))
                continue;
            if (forbidden(parse(f.content), false)) return pairs;
        }
        for (let i = 1; i < active.length; i++) {
            const a = active[i - 1],
                b = active[i];
            if (
                !a ||
                !b ||
                a.id !== b.target ||
                b.id !== a.target ||
                a.conf !== b.conf ||
                !a.scene ||
                a.scene !== b.scene ||
                a.limit !== b.limit ||
                !independent(a.effect, b.effect) ||
                b.gap.some((s) => !independent(s, a.effect) || !independent(s, b.effect)) ||
                (!current && a.effect.events && b.effect.events)
            )
                continue;
            const variable =
                a.variable || b.variable || a.initial.size || b.initial.size || b.order !== a.order + 1;
            if (variable) {
                a.route = a.predict();
                b.route = b.predict();
                if (!a.route || !b.route || [...a.lateWrites].some((id) => b.route.needed.has(id))) continue;
                for (const id of b.initial.keys()) if (b.route.needed.has(id)) b.route.written.add(id);
            }
            const pair = { a, b, variable, axes: ['x', 'y'].filter((k) => a.moves[k] || b.moves[k]) };
            pairs.set(a.key, { pair, self: a, other: b, second: false });
            pairs.set(b.key, { pair, self: b, other: a, second: true });
        }
        return pairs;
    }

    const inspect = (project, choices, historical = false, previousCapture = false, saved = null) => {
        let functions;
        const summaries = new Map();
        let globals;
        const scan = (value, out, callee) => {
            if (!value || typeof value !== 'object') return true;
            if (Array.isArray(value)) return value.every((x) => scan(x, out, callee));
            if (typeof value.getBlocks === 'function') return scan(value.getBlocks(), out, callee);
            const type = choices.get(value.type)?.nativeBlock || value.type;
            if (typeof type !== 'string') return false;
            if (type === 'get_variable') out.reads.add(slot(value, 'VARIABLE'));
            if (type === 'value_of_index_from_list' || type === 'length_of_list') {
                out.reads.add(slot(value, 'LIST'));
            }
            if (['add_value_to_list', 'delete_value_from_list', 'change_value_list_index'].includes(type)) {
                const id = slot(value, 'LIST');
                if (!id) return false;
                if (!historical) {
                    globals ||= new Map(project.variables.map((v) => [v.id, v]));
                    const list = globals.get(id);
                    if (list?.isCloud || list?.isRealTime) out.barrier = out.otherWait = true;
                }
                out.writes.add(id);
            }
            if (type === 'reach_something') out.contact = true;
            if (/coordinate|rotation|direction|reach_something|clone|^show$|^hide$|_rand$|list/.test(type)) {
                out.observes = true;
            }
            if (referencesLocal(type)) {
                if (!callee) out.captures = true;
            } else if (!callee && (type === 'stop_repeat' || type === 'continue_repeat')) {
                out.control = true;
            } else if (axes.has(type)) {
                for (const axis of axes.get(type)) out.axes.add(axis);
            } else if (type.startsWith('func_')) {
                const id = type.slice(5);
                if (!functions && !project.lookupFunction) {
                    functions = new Map(project.functions.map((f) => [f.id, f]));
                }
                if (!summaries.has(id)) {
                    summaries.set(id, null);
                    const f = functions ? functions.get(id) : project.lookupFunction(id);
                    if (!f) return false;
                    let root;
                    try {
                        const code = typeof f.content === 'string' ? JSON.parse(f.content) : f.content;
                        if (code?.length !== 1 || code[0]?.length !== 1) return false;
                        root = code[0][0];
                    } catch {
                        return false;
                    }
                    if (!['function_create', 'function_create_value'].includes(root?.type)) return false;
                    const child = summary();
                    if (!scan(root.statements, child, true)) return false;
                    if (root.type === 'function_create_value') {
                        const index = globalThis.Entry.block[root.type]?.paramsKeyMap?.VALUE;
                        if (!Number.isInteger(index) || !scan(root.params?.[index], child, true))
                            return false;
                    }
                    summaries.set(id, child);
                }
                const child = summaries.get(id);
                if (!child) return false;
                for (const axis of child.axes) out.axes.add(axis);
                for (const id of child.writes) out.writes.add(id);
                for (const id of child.reads) out.reads.add(id);
                out.observes ||= child.observes;
                out.contact ||= child.contact;
                out.events ||= child.events;
                out.barrier ||= child.barrier;
                out.otherWait ||= child.barrier;
                out.calls = true;
            } else if (
                type === 'message_cast_wait' ||
                type === 'wait_second' ||
                type === 'wait_until_true' ||
                loops.has(type)
            ) {
                out.barrier = true;
                if (type === 'message_cast_wait') (out.signals ||= []).push(value.id);
                else out.otherWait = true;
                if (loops.has(type)) out.nested = true;
            } else if (!scalar.has(type) && (historical || previousCapture || !instant.has(type))) {
                return false;
            }
            if (type === 'change_variable' || type === 'set_variable') {
                const id = value.params?.[globalThis.Entry.block[type]?.paramsKeyMap?.VARIABLE];
                globals ||= new Map(project.variables.map((v) => [v.id, v]));
                const variable = globals.get(id);
                if (!variable || variable.isRealTime || variable.isCloud) return false;
                out.writes.add(id);
            }
            if (type === 'message_cast' || type === 'create_clone' || type === 'delete_clone')
                out.events = true;
            if (!scan(value.params, out, callee)) return false;

            const nested = choices.get(value.type);
            if (nested && loops.has(type) && value.params?.[nested.modeIndex] === 'scaled') {
                const outer = out.axes;
                out.axes = new Set();
                const ok = scan(value.statements, out, callee);
                out.axes = outer;
                return ok;
            }
            return scan(value.statements, out, callee);
        };
        const summary = () => ({
            axes: new Set(),
            writes: new Set(),
            reads: new Set(),
            calls: false,
            captures: false,
            barrier: false,
            nested: false,
            events: false,
        });
        return (node, config) => {
            if (!handles(config) || !node.id || !Array.isArray(node.statements?.[0])) return null;
            const s = summary();

            const isolated = () => {
                if (historical) return null;
                const out = summary();
                out.barrier = true;
                const visit = (b, depth) => {
                    if (!b || typeof b !== 'object') return;
                    if (Array.isArray(b)) return b.forEach((x) => visit(x, depth));
                    const type = choices.get(b.type)?.nativeBlock || b.type;
                    if (referencesLocal(type)) out.captures = true;
                    if (!depth && (type === 'stop_repeat' || type === 'continue_repeat')) out.control = true;

                    if (previousCapture) {
                        const moved = axes.get(type);
                        if (moved) for (const k of moved) out.axes.add(k);
                        if (type?.startsWith('func_')) {
                            const called = summaries.get(type.slice(5));
                            for (const k of called?.axes || 'drxy') out.axes.add(k);
                        }
                    }
                    visit(b.params, depth);
                    visit(b.statements, depth + Number(loops.has(type)));
                };
                visit(node.params, 0);
                visit(node.statements, 0);
                return out;
            };
            if (!node.statements[0].length || !scan(node.statements, s, false)) return isolated();
            if (
                config.nativeBlock === 'repeat_while_true' &&
                (!['until', 'while'].includes(node.params[1]) || !scan(node.params[0], s, false))
            )
                return isolated();
            if (config.nativeBlock === 'repeat_basic') {
                const type = node.params?.[0]?.type;
                if (referencesLocal(type)) s.captures = true;
                else if (
                    !['number', 'get_variable'].includes(type) &&
                    (historical || !scan(node.params[0], s, false))
                )
                    return isolated();
            }
            if (s.control) {
                if (
                    s.barrier ||
                    s.calls ||
                    s.events ||
                    s.captures ||
                    s.contact ||
                    !s.axes.size ||
                    historical ||
                    previousCapture ||
                    (saved && !saved.has(node.id))
                )
                    return isolated();
                s.controlMotion = true;
            }
            if (s.writes.has(config.scaleEntryId)) return isolated();

            if (s.barrier && s.axes.size) {
                if (!previousCapture && !historical) {
                    if (s.signals && !s.otherWait && !s.captures) {
                        const body = node.statements[0];
                        const last = body.findLastIndex((b) => b.type === 'message_cast_wait');
                        s.waitAxes = s.axes;
                        if (last >= 0) {
                            const tail = summary();
                            if (!scan(body.slice(last + 1), tail, false)) return isolated();
                            s.waitAxes = tail.axes;
                        }
                    }
                    s.axes = new Set();
                } else if (historical || s.otherWait || !s.signals) {
                    if (!s.nested && !s.captures) return isolated();
                    s.axes.clear();
                }
            }
            return s;
        };
    };

    const edgeTag =
        /^ertra([1-9]\d{0,6})([ruwo])([01])_([drxy]{0,4})_([01])_(\d{1,4})_([0-9a-f]{48})([scl]?)$/;
    const eventClock = (body) => ['c', 'l'].includes(edgeTag.exec(body[0]?.id)?.[8]);
    const boardToken = (id, node, stableHex) => stableHex(JSON.stringify([id, node.id]));
    const edgeId = (site) => (site.concurrent ? (site.tag || '') + site.index.toString(36) : site.token);
    const hasTail = (site, type) => site.concurrent && type === 'repeat_basic';
    const clockParts = (configuration, site, contextIdentity) => {
        const pool = site.concurrent
            ? 'event-' + site.axes
            : site.row
              ? 'batch-' + site.axes + Number(site.barrier)
              : site.token;

        const phase = (key, id = pool) => {
            const group = (site.concurrent || site.row) && key !== 'slot';
            const slot = group
                ? (site.concurrent ? 0x2000000 : 0x1000000) +
                  [...'drxy'].reduce(
                      (value, axis) => value * 2 + Number(site.axes.includes(axis)),
                      Number(!site.concurrent && site.barrier),
                  )
                : site.index;
            const tag = site.legacy
                ? ''
                : { begin: 'a', after: 'b', slot: 'c' }[key] + slot.toString(16).padStart(7, '0');
            return {
                ...contextIdentity(configuration, 'group-' + key + '-' + id, tag),
                configuration,
                serial: 0,
            };
        };
        const start = phase('begin'),
            end = phase('after');
        if (site.kind === 'o') {
            const single = { ...contextIdentity(configuration, 'group-single'), configuration, serial: 0 };
            return { start: single, end: single, states: new Map(), io: start };
        }
        const prime = site.concurrent
            ? { ...contextIdentity(configuration, 'group-event-rate', 'd2000000'), configuration, serial: 0 }
            : null;
        if (prime) start.creditId = prime.creditId;
        const states = new Map([['진행량', start.creditId]]);
        for (const k of site.axes)
            states.set(
                k,
                start[
                    'start' +
                        {
                            x: 'X',
                            y: 'Y',
                            r: 'Rotation',
                            d: 'Direction',
                        }[k] +
                        'Id'
                ],
            );
        const io = site.row || site.concurrent ? phase('slot', site.token) : null;
        if (site.concurrent) io.blockPrefix = 'ertri' + edgeId(site) + '_';
        return { start, end, states, io, prime };
    };
    function groupedChoices(configurations) {
        const natives = new Map();
        for (const c of configurations.filter(handles)) {
            if (!natives.has(c.nativeBlock)) natives.set(c.nativeBlock, []);
            natives.get(c.nativeBlock).push(c);
        }
        return natives;
    }

    function openBoard(project, configurations, stableHex, contextIdentity, tag = '') {
        const sites = new Map(),
            helpers = new Set(),
            fields = new Set();

        sites.historical = project.variables.some((v) => /^ersfc[0-9a-f]{20}counter$/.test(v.id));
        const natives = groupedChoices(configurations);
        if (!natives.size) return { sites, helpers, fields };
        let signals;
        const unpack = (body) => {
            signals ||= new Map(
                project.functions.filter((f) => f.id?.endsWith('cadr')).map((f) => [f.id, f]),
            );
            for (const b of body) {
                if (b.type?.startsWith('func_')) {
                    const id = b.type.slice(5);
                    const f = signals.get(id);
                    const source =
                        f &&
                        parse(f.content)[0][0].statements?.[0]?.find(
                            (x) => x.type === 'message_cast_wait' && x.id === 'ertrh' + id.slice(4, -4),
                        );
                    if (source) {
                        helpers.add(id);
                        (sites.noticeIds ||= new Set()).add(id);
                        b.type = source.type;
                        b.params = source.params;
                    }
                }
                for (const child of b.statements || []) unpack(child);
            }
        };
        const visit = (objectId, actions) => {
            for (let i = 0; i < actions.length; i++) {
                const node = actions[i];
                const body = node.statements?.[0];
                const mark = body?.[0]?.id && edgeTag.exec(body[0].id);
                if (mark && mark[7].endsWith(tag)) {
                    const [, index, kind, barrier, axes, reset, row, token, version] = mark;
                    const conditional = kind === 'u' || kind === 'w';
                    const candidates = natives.get(conditional ? 'repeat_while_true' : node.type);
                    if (!candidates || !Array.isArray(node.params)) throw new Error('ENTRY_FLOW_CLOCK_TYPE');
                    const site = {
                        tag,
                        index: Number(index),
                        kind,
                        barrier: barrier === '1',
                        axes,
                        reset: reset === '1',
                        row: Number(row),
                        token,
                        legacy: !version,
                        concurrent: version === 'c' || version === 'l',
                        lifetime: version === 'l',
                    };
                    if (
                        site.row > 5000 ||
                        (site.row && kind === 'o') ||
                        (site.concurrent && (site.row || !site.reset || kind === 'o'))
                    ) {
                        throw new Error('ENTRY_FLOW_CLOCK_ROW');
                    }
                    const matches = candidates.filter(
                        (candidate) =>
                            body[0].type ===
                            'func_' + clockParts(candidate, site, contextIdentity).start.functionId,
                    );
                    if (matches.length !== 1) throw new Error('ENTRY_FLOW_CLOCK_SHAPE');
                    const conf = matches[0];
                    const { start, end, states, prime } = clockParts(conf, site, contextIdentity);
                    const suffix = edgeId(site),
                        tail = hasTail(site, node.type);
                    if (
                        sites.has(token) ||
                        token !== boardToken(objectId, node, stableHex) ||
                        body[0].type !== 'func_' + start.functionId ||
                        (!site.concurrent && body.at(-2)?.type !== 'func_' + end.functionId) ||
                        body.at(-1)?.id !== 'ertrc' + suffix ||
                        (tail &&
                            (actions[i + 1]?.id !== 'ertry' + suffix ||
                                actions[i + 1].type !==
                                    'func_' + (site.lifetime ? start : end).functionId)) ||
                        (site.reset && actions[i - 1]?.id !== 'ertrz' + suffix) ||
                        (prime && actions[i - 1]?.type !== 'func_' + prime.functionId)
                    ) {
                        throw new Error('ENTRY_FLOW_CLOCK_SHAPE');
                    }
                    if (tail) actions.splice(i + 1, 1);
                    if (site.reset) actions.splice(--i, 1);
                    sites.set(token, site);
                    helpers.add(start.functionId);
                    helpers.add(end.functionId);
                    if (prime) helpers.add(prime.functionId);
                    for (const id of states.values()) fields.add(id);
                    if (conditional) {
                        const schema = globalThis.Entry.block.repeat_while_true;
                        const condition = slot(body[1], 'BOOL');
                        node.params = [...schema.def.params];
                        node.params[schema.paramsKeyMap.BOOL] =
                            kind === 'u' ? condition : slot(condition, 'VALUE');
                        node.params[schema.paramsKeyMap.OPTION] = kind === 'u' ? 'until' : 'while';
                    }
                    node.type = conf.customType;
                    node.params.push('scaled');
                    node.statements[0] = body.slice(conditional ? 2 : 1, site.concurrent ? -1 : -2);
                    if (site.concurrent && site.barrier) unpack(node.statements[0]);
                }
                for (const branch of node.statements || []) visit(objectId, branch);
            }
        };
        for (const o of project.objects) {
            if (typeof o.script === 'string' && !o.script.includes('ertra')) continue;
            const threads = parse(o.script || []);
            const before = sites.size;
            for (const t of threads) visit(o.id, t);
            if (sites.size !== before) saveCode(o, 'script', threads);
        }
        return { sites, helpers, fields };
    }
    function editClock(api, nextNow, bound) {
        const {
            choices,
            project,
            stableHex,
            contextIdentity,
            read,
            emit,
            num,
            when,
            calc,
            compare,
            resource,
            ensureResource,
            ensureFunction,
            model,
            functionCall,
            generated,
        } = api;
        const candidates = new WeakMap(),
            resets = new WeakMap();
        let index = 0,
            pending = false;
        const walk = (o, actions, nested, concurrent, last) => {
            for (const node of actions) {
                const conf = choices.get(node.type);
                const scaled = handles(conf) && node.params[conf.modeIndex] === 'scaled';
                if (scaled) {
                    candidates.set(node, { id: o, nested, concurrent, lifetime: node === last });
                    continue;
                }
                const inside = nested || loops.has(conf?.nativeBlock || node.type);
                for (const branch of node.statements || []) walk(o, branch, inside, concurrent);
            }
        };
        const prepare = (objectId, threads) => {
            if (api.board && !api.board.size) return;
            for (const t of threads) {
                const event = t[0]?.type;

                if (api.board || event === 'when_run_button_click') walk(objectId, t, false, false);
                else if (event === 'when_clone_start' || event === 'when_message_cast') {
                    walk(objectId, t, false, true, cloneLifetime(t));
                }
            }
        };
        const finish = (threads) => {
            if (!pending) return threads;
            pending = false;
            const insert = (sequence) => {
                for (let i = sequence.length - 1; i >= 0; i--) {
                    const block = sequence[i],
                        edges = resets.get(block);
                    for (const branch of block.statements || []) insert(branch);
                    if (edges?.after) sequence.splice(i + 1, 0, edges.after);
                    if (edges) sequence.splice(i, 0, edges.before);
                }
            };
            for (const t of threads) insert(t);
            return threads;
        };
        const tables = new Map(),
            counts = new Map(),
            timers = new Set();
        let counted = false;

        const bucket = (effect) => [...effect.axes].sort().join('') + Number(effect.barrier);
        const nextRow = (effect, analyze) => {
            if (!counted) {
                counted = true;
                const scan = (seq) => {
                    for (const b of seq) {
                        const conf = choices.get(b.type);
                        if (handles(conf) && b.params[conf.modeIndex] === 'scaled') {
                            const item = analyze(b, conf);
                            if (item && !item.captures && !item.contact && item.axes.size) {
                                const key = bucket(item);
                                counts.set(key, (counts.get(key) || 0) + 1);
                            }
                        }
                        for (const child of b.statements || []) scan(child);
                    }
                };
                for (const o of api.source.objects) {
                    if (typeof o.script === 'string' && !o.script.includes('"scaled"')) continue;
                    for (const t of parse(o.script || []))
                        if (t[0]?.type === 'when_run_button_click') scan(t);
                }
            }
            const key = bucket(effect);
            const size = counts.get(key) || 0;
            if (size < 3 || size > 5000) return 0;
            const row = (rows.get(key) || 0) + 1;
            rows.set(key, row);
            return row;
        };
        const rows = new Map();

        const singles = new Set();
        const once = (c, io, legacy) => {
            if (!singles.has(c.functionId)) {
                singles.add(c.functionId);
                const elapsed = c.functionId + '_elapsed';
                const n = (value) => num(c, value);
                const time = () => api.local(c, elapsed);
                const set = (value) => api.setLocal(c, elapsed, value);
                const start = compare(c, api.param(c, c.bodyParamId), 'EQUAL', n(1));
                let span;
                if (legacy) {
                    const wait = () =>
                        emit(c, 'wait_until_true', { BOOL: compare(c, read(c), 'GREATER', n(0)) });
                    const finish = [
                        set(read(c)),
                        emit(
                            c,
                            'repeat_while_true',
                            {
                                BOOL: compare(c, time(), 'GREATER_OR_EQUAL', n(1)),
                                OPTION: 'until',
                            },
                            {
                                DO: [
                                    emit(c, 'repeat_basic', { VALUE: n(1) }, { DO: [set(time())] }),
                                    wait(),
                                    set(calc(c, time(), 'PLUS', read(c))),
                                    nextNow(c),
                                ],
                            },
                        ),
                    ];
                    span = emit(c, 'if_else', { BOOL: start }, { STACK_IF: [wait()], STACK_ELSE: finish });
                } else {
                    const leave = (op, limit) =>
                        when(c, compare(c, time(), op, n(limit)), [emit(c, 'stop_repeat')]);
                    const select = emit(
                        c,
                        'if_else',
                        { BOOL: start },
                        {
                            STACK_IF: [leave('GREATER', 0)],
                            STACK_ELSE: [leave('GREATER_OR_EQUAL', 1)],
                        },
                    );
                    span = emit(c, 'repeat_inf', {}, { DO: [set(calc(c, time(), 'PLUS', read(c))), select] });
                }
                ensureFunction(
                    model(
                        c,
                        [{ id: c.bodyParamId, label: '한 번 반복 시간 단계 ' }],
                        [{ id: elapsed, name: '진행량', value: 0 }],
                        [span],
                    ),
                );
            }
            return [functionCall(c, [num(io, 1)]), functionCall(c, [num(io, 2)])];
        };

        const poseOf = (c, k) =>
            k === 'x' || k === 'y'
                ? emit(c, 'get_' + k + '_coordinate')
                : emit(c, 'get_rotation_direction', { OPERATOR: k === 'r' ? 'ROTATION' : 'DIRECTION' });
        const notices = new Map();
        let waits;
        const protect = (body, conf, states) => {
            for (const action of body) {
                for (const steps of action.statements || []) protect(steps, conf, states);
                if (action.type !== 'message_cast_wait') continue;
                const id = slot(action, 'VALUE');
                const key = JSON.stringify([id, ...states.values()]);
                if (!notices.has(key)) {
                    const resume =
                        states.size > 1 &&
                        (!api.board?.noticeIds ||
                            !api.board.noticeIds.has(
                                contextIdentity(conf, 'group-notify-' + key).functionId,
                            ));
                    const role = resume ? 'group-resume-' : 'group-notify-';
                    const c = { ...contextIdentity(conf, role + key), configuration: conf, serial: 0 };
                    const locals = [],
                        before = [],
                        after = [];
                    for (const [name, state] of states) {
                        if (resume && name !== '진행량') {
                            after.push(emit(c, 'set_variable', { VARIABLE: state, VALUE: poseOf(c, name) }));
                            continue;
                        }
                        const localId = c.functionId + '_' + locals.length;
                        locals.push({ id: localId, name, value: 0 });
                        const relative =
                            name !== '진행량' && !api.board?.previousCapture && !api.board?.historical;
                        const adjust = (value, op) =>
                            relative ? calc(c, value, op, poseOf(c, name)) : value;
                        const saved = adjust(emit(c, 'get_variable', { VARIABLE: state }), 'MINUS');
                        before.push(api.setLocal(c, localId, saved));
                        const resumed = adjust(api.local(c, localId), 'PLUS');
                        after.push(emit(c, 'set_variable', { VARIABLE: state, VALUE: resumed }));
                    }
                    const send = emit(
                        c,
                        'message_cast_wait',
                        { VALUE: id },
                        {},
                        'ertrh' + c.functionId.slice(4, -4),
                    );
                    const ready = emit(c, 'wait_until_true', {
                        BOOL: compare(c, read(c), 'GREATER', num(c, 0)),
                    });
                    const label = project.messages?.find((m) => m.id === id)?.name || id;
                    ensureFunction(
                        model(
                            c,
                            [],
                            locals,
                            [...before, send, ready, ...after],
                            String(label) + ' 신호 보내고 기다리기',
                        ),
                    );
                    notices.set(key, c);
                }
                Object.assign(action, functionCall(notices.get(key), [], action));
            }
        };
        const build = (node, conf, rewrite, analyze) => {
            const where = candidates.get(node);
            if (!where) return null;
            const token = boardToken(where.id, node, stableHex);
            let site = api.board?.get(token);
            if (!site) {
                if (api.board) return null;
                const effect = analyze(node, conf);
                if (!effect || effect.captures || effect.control) return null;
                const guarded = where.concurrent || Boolean(effect.waitAxes);
                if (guarded && effect.barrier) {
                    if (!effect.signals || effect.otherWait) return null;
                    waits ||= signalPlan(api.source, choices, conf).waits;
                    if (!effect.signals.every((id) => waits.has(id))) return null;
                    if (effect.waitAxes) effect.axes = effect.waitAxes;
                }
                if (!guarded && ((effect.barrier && !effect.nested) || effect.contact)) return null;
                let kind = 'r';
                if (conf.nativeBlock === 'repeat_while_true') kind = node.params[1] === 'until' ? 'u' : 'w';
                const lifetime = where.lifetime && conf.nativeBlock === 'repeat_basic';
                if (
                    !lifetime &&
                    conf.nativeBlock === 'repeat_basic' &&
                    !effect.axes.size &&
                    !effect.barrier &&
                    !effect.calls &&
                    !effect.events &&
                    literal(node.params[0]) === 1
                )
                    kind = 'o';
                const concurrent = guarded && kind !== 'o';
                site = {
                    token,
                    kind,
                    tag: api.tag,
                    barrier: effect.barrier,
                    index: ++index,
                    concurrent,
                    lifetime,
                    axes: [...effect.axes].sort().join(''),
                    row: !concurrent && effect.axes.size ? nextRow(effect, analyze) : 0,
                    reset:
                        concurrent ||
                        ((where.nested || project.scenes?.length > 1) &&
                            kind !== 'o' &&
                            conf.nativeBlock !== 'repeat_inf'),
                };
            }
            const { start, end, states, io, prime } = clockParts(conf, site, contextIdentity);
            const conditional = site.kind === 'u' || site.kind === 'w';
            const combine = (first, last, c) => {
                first.id =
                    'ertra' +
                    site.index +
                    site.kind +
                    Number(site.barrier) +
                    '_' +
                    site.axes +
                    '_' +
                    Number(site.reset) +
                    '_' +
                    site.row +
                    '_' +
                    token +
                    (site.legacy ? '' : site.lifetime ? 'l' : site.concurrent ? 'c' : 's');
                if (last) last.id = 'ertrb' + token;
                const again = nextNow(c);
                again.id = 'ertrc' + edgeId(site);
                let type = conf.nativeBlock,
                    params = node.params.slice(0, conf.modeIndex);
                const guard = [];
                if (conditional) {
                    let test = node.params[0];
                    if (site.kind === 'w') test = emit(c, 'boolean_not', { VALUE: test });
                    guard.push(when(c, test, [emit(c, 'stop_repeat')]));
                    const outer = emit(c, 'repeat_inf');
                    type = outer.type;
                    params = outer.params;
                }
                walk(where.id, node.statements[0], true, where.concurrent);
                const body = node.statements[0].map(rewrite);
                if (site.concurrent && site.barrier) protect(body, conf, states);
                return generated(
                    node.id,
                    type,
                    params,
                    [[first, ...guard, ...body, ...(last ? [last] : []), again]],
                    node,
                );
            };
            if (site.kind === 'o') return combine(...once(start, io, site.legacy), io);
            const credit = start.creditId;
            const label = site.concurrent
                ? '동시' + site.axes.toUpperCase()
                : site.row
                  ? site.axes.toUpperCase()
                  : site.index;
            const name = '시간 ' + label + ' ';
            const atSite = () => {
                const args = () => (site.row ? [num(io, site.row)] : []);
                const first = functionCall(start, args());
                const last = site.concurrent ? null : functionCall(end, args());
                const loop = combine(first, last, io || end);
                if (site.reset) {
                    pending = true;
                    const out = io || end;
                    const before = prime
                        ? functionCall(prime, [])
                        : site.row
                          ? emit(out, 'change_value_list_index', {
                                LIST: credit,
                                INDEX: num(out, site.row),
                                DATA: num(out, 0),
                            })
                          : emit(out, 'set_variable', { VARIABLE: credit, VALUE: num(out, 0) });
                    before.id = 'ertrz' + edgeId(site);

                    const after = hasTail(site, conf.nativeBlock)
                        ? functionCall(site.lifetime ? start : end, [])
                        : null;
                    if (after) after.id = 'ertry' + edgeId(site);
                    resets.set(loop, { before, after });
                }
                return loop;
            };
            const tableKey = site.concurrent ? start.functionId : credit;
            let table = tables.get(tableKey);
            const share = prime && timers.has(prime.functionId);
            const existing = !!table;
            if (!table) {
                table = { slots: new Set(), lists: [] };
                tables.set(tableKey, table);
                for (const [key, id] of states) {
                    if (share && id === credit) continue;
                    if (project.variables.some((v) => v.id === id))
                        throw new Error('ENTRY_FLOW_CLOCK_COLLISION');
                    const entry = resource(
                        id,
                        (prime && id === credit ? '시간 동시 ' : name) + key,
                        site.row ? 'list' : 'variable',
                    );
                    ensureResource(entry);
                    if (site.row) table.lists.push(entry.array);
                }
            }
            if (site.concurrent && existing) return atSite();
            if (table.slots.has(site.row)) throw new Error('ENTRY_FLOW_CLOCK_SLOT');
            table.slots.add(site.row);
            for (const cells of table.lists) while (cells.length < site.row) cells.push({ data: 0 });
            if (existing) return atSite();
            const define = (phase, steps, title, locals = []) => {
                const input = site.row ? [{ id: phase.bodyParamId, label: name + title + ' ' }] : [];
                ensureFunction(model(phase, input, locals, steps, site.row ? undefined : name + title));
            };
            let c = start;
            const n = (x) => num(c, x);
            const row = () => api.param(c, c.bodyParamId);
            const get = (id) =>
                site.row
                    ? emit(c, 'value_of_index_from_list', { LIST: id, INDEX: row() })
                    : emit(c, 'get_variable', { VARIABLE: id });
            const set = (id, value) =>
                site.row
                    ? emit(c, 'change_value_list_index', { LIST: id, INDEX: row(), DATA: value })
                    : emit(c, 'set_variable', { VARIABLE: id, VALUE: value });
            const test = (op, v) => compare(c, get(credit), op, n(v));
            const tick = (body) => emit(c, 'repeat_basic', { VALUE: n(1) }, { DO: body });
            const axes = [...site.axes];
            const pose = (k) => poseOf(c, k);
            const setters = { x: 'locate_x', y: 'locate_y', r: 'rotate_absolute', d: 'direction_absolute' };
            const shift = (op, value = (k) => get(states.get(k)), amount = () => get(credit)) =>
                axes.map((k) =>
                    emit(c, setters[k], {
                        VALUE: calc(c, pose(k), op, calc(c, value(k), 'MULTI', amount())),
                    }),
                );
            const capture = () => axes.map((k) => set(states.get(k), pose(k)));
            if (site.concurrent) {
                if (!share) {
                    c = prime;
                    const initial = [set(credit, read(c))];
                    bound(c, initial, credit, get, set);
                    ensureFunction(model(c, [], [], initial, '시간 동시 준비'));
                    timers.add(c.functionId);
                    c = start;
                }
                const add = (value) => emit(c, 'change_variable', { VARIABLE: credit, VALUE: value });
                const ready = () =>
                    emit(c, 'wait_until_true', {
                        BOOL: compare(c, read(c), 'GREATER', n(0)),
                    });
                const refresh = functionCall(prime, []);
                refresh.id = c.functionId.slice(0, 20) + 'refresh';
                const refill = [
                    when(c, test('LESS', 0), [functionCall(end, [])]),
                    when(c, test('EQUAL', 0), [tick([emit(c, 'continue_repeat')]), ready(), refresh]),
                    ...capture(),
                ];
                const begin = [when(c, test('LESS', 1), refill), add(n(-1))];
                define(start, begin, '시작');
                c = end;
                const remaining = c.functionId + '_balance';
                const diff = (k) => c.functionId + '_delta_' + k;
                const left = () => api.local(c, remaining);
                const offset = (k) => api.local(c, diff(k));
                const deltas = axes.map((k) =>
                    api.setLocal(c, diff(k), calc(c, pose(k), 'MINUS', get(states.get(k)))),
                );
                const save = () => api.setLocal(c, remaining, get(credit));
                const finished = () => when(c, test('GREATER_OR_EQUAL', 0), [emit(c, 'stop_repeat')]);
                const settle = [];
                if (axes.length) {
                    const plus = () => shift('PLUS', offset, left);
                    const more = [ready(), set(credit, read(c))];
                    bound(c, more, credit, get, set);
                    more.push(...shift('MINUS', offset, left), add(left()), finished(), save(), ...plus());
                    settle.push(...deltas, save(), tick(plus()), emit(c, 'repeat_inf', {}, { DO: more }));
                } else {
                    settle.push(
                        tick([save()]),
                        emit(
                            c,
                            'repeat_inf',
                            {},
                            { DO: [set(credit, calc(c, left(), 'PLUS', read(c))), finished(), save()] },
                        ),
                    );
                    bound(c, settle, credit, get, set);
                }
                const tail = [when(c, test('LESS', 0), settle)];
                define(end, tail, '마침', [
                    { id: remaining, name: '남은 시간', value: 0 },
                    ...axes.map((k) => ({ id: diff(k), name: '변화 ' + k, value: 0 })),
                ]);
                return atSite();
            }

            const rate = start.functionId + '_rate';
            const delta = () => api.local(start, rate);
            const wait = () => emit(c, 'wait_until_true', { BOOL: compare(c, read(c), 'GREATER', n(0)) });
            const refill = site.legacy
                ? [when(c, test('LESS', 0), [tick([set(credit, n(0))])]), wait(), set(credit, read(c))]
                : [
                      when(c, test('EQUAL', -1), [tick([set(credit, n(0))])]),
                      emit(
                          c,
                          'repeat_inf',
                          {},
                          {
                              DO: [
                                  api.setLocal(c, rate, read(c)),
                                  when(c, compare(c, delta(), 'GREATER', n(0)), [emit(c, 'stop_repeat')]),
                              ],
                          },
                      ),
                  ];

            if (!site.legacy) {
                if (axes.length) refill.push(when(c, test('LESS', 0), shift('MINUS')));
                refill.push(set(credit, calc(c, get(credit), 'PLUS', delta())));
            }
            bound(c, refill, credit, get, set);
            const before = [when(c, test('LESS_OR_EQUAL', 0), refill)];
            if (axes.length)
                before.push(
                    when(
                        c,
                        test('LESS', 1),
                        site.legacy ? capture() : [when(c, test('GREATER', 0), capture())],
                    ),
                );
            define(start, before, '시작', site.legacy ? [] : [{ id: rate, name: '이번 배율', value: 0 }]);
            c = end;
            const after = [set(credit, calc(c, get(credit), 'MINUS', n(1)))];
            const deltas = axes.map((k) => set(states.get(k), calc(c, pose(k), 'MINUS', get(states.get(k)))));
            const frame = [tick(axes.length ? shift('PLUS') : [set(credit, get(credit))])];
            if (site.legacy) {
                frame.push(wait(), ...shift('MINUS'), set(credit, calc(c, get(credit), 'PLUS', read(c))));
                bound(c, frame, credit, get, set);
            } else {
                frame.push(functionCall(start, site.row ? [row()] : []));
            }
            frame.push(when(c, test('GREATER_OR_EQUAL', 0), [emit(c, 'stop_repeat')]), nextNow(c));
            after.push(
                when(c, test('LESS', 0), [...deltas, emit(c, 'repeat_inf', {}, { DO: frame })]),
                when(c, test('EQUAL', 0), [set(credit, n(-1))]),
            );
            if (site.barrier)
                after.push(
                    when(c, test('GREATER', 0), [
                        when(c, compare(c, read(c), 'EQUAL', n(0)), [set(credit, n(-1))]),
                    ]),
                );
            define(end, after, '마침');
            return atSite();
        };
        const stored = (node) =>
            api.board?.size &&
            candidates.has(node) &&
            api.board.has(boardToken(candidates.get(node).id, node, stableHex));
        return { prepare, finish, build, stored };
    }

    const localLabels = new Map([
        ['credit', '진행량'],
        ['left', '남은 횟수'],
        ['done', '조건 종료'],
        ['branch', '반복 중단'],
        ['exit', '반복 중단'],
        ...[...'xyrd'].map((axis) => [axis, '변화 ' + axis]),
    ]);
    function create(api) {
        const {
            project,
            choices,
            contextIdentity,
            contextFor,
            emit,
            num,
            read,
            local,
            setLocal,
            param,
            calc,
            compare,
            operation,
            when,
            model,
            resource,
            ensureResource,
            generated,
            stableHex,
            functionCall,
            dispatch,
        } = api;
        const analyze = inspect(
            project,
            choices,
            api.board?.historical,
            api.board?.previousCapture,
            api.board ? api.board.controlMotion || new Set() : null,
        );
        const direct = new WeakMap();
        const received = new WeakSet(),
            lifetimes = new WeakSet();
        const occupied = new Set(project.variables.map((v) => v.id));
        const nextNow = (c) =>
            emit(c, 'wait_until_true', {
                BOOL: emit(c, 'boolean_not', { VALUE: emit(c, 'continue_repeat') }),
            });
        const untilRunning = (c, id) =>
            emit(
                c,
                'wait_until_true',
                {
                    BOOL: compare(c, read(c), 'GREATER', num(c, 0)),
                },
                {},
                'ertrp' + stableHex(id),
            );
        const ready = (c) =>
            handles(c) &&
            globalThis.Entry?.block?.continue_repeat &&
            globalThis.Entry.block.wait_until_true &&
            globalThis.Entry.block.boolean_not;
        let pairs;
        const paired = new WeakMap();
        let carry = null,
            previousObject = null;
        const prepare = (threads, objectId, previousId) => {
            let last = previousObject === previousId ? carry : null;
            carry = null;
            previousObject = objectId;
            if (!objectId) return;
            clock.prepare(objectId, threads);
            for (const t of threads) {
                const prior = last;
                last = null;
                if (api.current && ['when_clone_start', 'when_message_cast'].includes(t[0]?.type)) {
                    for (const block of t.slice(1)) received.add(block);
                    const lastLoop = cloneLifetime(t);
                    if (lastLoop) lifetimes.add(lastLoop);
                }
                if (t?.length < 2 || t[0]?.type !== 'when_run_button_click') continue;
                const node = t.at(-1),
                    conf = choices.get(node?.type);
                if (!ready(conf) || node.params?.[conf.modeIndex] !== 'scaled' || clock.stored(node))
                    continue;
                const effect = analyze(node, conf);
                if (effect?.contact && effect.axes.size) {
                    pairs ||= contactPlans(api.source, choices, analyze, api.current);
                    const plan = pairs.get(pairKey(objectId, node));
                    if (plan) paired.set(node, plan);
                }
                if (t.length !== 2 || conf.nativeBlock !== 'repeat_inf' || project.scenes?.length > 1)
                    continue;
                if (
                    !effect ||
                    effect.captures ||
                    effect.axes.size ||
                    effect.events ||
                    effect.calls ||
                    effect.barrier
                )
                    continue;

                if (prior && prior.conf === conf && independent(prior.effect, effect)) {
                    for (const id of effect.reads) prior.effect.reads.add(id);
                    for (const id of effect.writes) prior.effect.writes.add(id);
                    last = prior;
                } else {
                    const id = stableHex(JSON.stringify([objectId, node.id]));
                    const c = { ...contextIdentity(conf, 'group-' + id), configuration: conf };
                    if (occupied.has(c.creditId) || occupied.has(c.remainingId)) continue;
                    last = { node, conf, context: c, effect };
                    occupied.add(c.creditId);
                    occupied.add(c.remainingId);
                }
                direct.set(node, last);
            }
            if (last && threads.every((t) => direct.has(t?.[1]))) carry = last;
        };
        const bound = (c, blocks, id, get, set) => {
            blocks.push(when(c, compare(c, get(id), 'GREATER', num(c, 8)), [set(id, num(c, 8))]));
        };
        const clock = editClock(api, nextNow, bound);

        let writers;
        const privateSpeed = (actor, k) => {
            const input = actor.moves[k];
            if (!usesCurrentSpeed(actor, input)) return null;
            const id = slot(input, 'VARIABLE');
            if (!actor.route.written.has(id)) return null;
            if (!writers) {
                writers = new Map();
                const functions = new Map(api.source.functions.map((f) => [f.id, f])),
                    owners = new Map();
                const note = (nodes, owner) => {
                    if (!nodes || typeof nodes !== 'object') return;
                    if (Array.isArray(nodes)) {
                        for (const b of nodes) note(b, owner);
                        return;
                    }
                    if (nodes.type === 'set_variable' || nodes.type === 'change_variable') {
                        const name = slot(nodes, 'VARIABLE');
                        writers.set(name, writers.has(name) && writers.get(name) !== owner ? null : owner);
                    }
                    if (nodes.type?.startsWith('func_')) {
                        const id = nodes.type.slice(5),
                            fn = functions.get(id);
                        if (fn && owners.get(id) !== null && owners.get(id) !== owner) {
                            const caller = owners.has(id) ? null : owner;
                            owners.set(id, caller);
                            note(parse(fn.content), caller);
                        }
                    }
                    note(nodes.params, owner);
                    note(nodes.statements, owner);
                };
                for (const o of api.source.objects) {
                    if (typeof o.script === 'string' && !/(?:set|change)_variable|func_/.test(o.script))
                        continue;
                    for (const thread of parse(o.script || [])) {
                        note(
                            thread,
                            thread[0]?.type === 'when_run_button_click' && thread.length > 1
                                ? pairKey(o.id, thread.at(-1))
                                : null,
                        );
                    }
                }
            }
            return writers.get(id) === actor.key &&
                project.variables.some((v) => v.id === id && v.variableType === 'variable')
                ? id
                : null;
        };
        const emitVariablePair = (plan, node, conf, rewrite) => {
            const { pair, self, other, second } = plan;
            if (!pair.context) {
                const token = stableHex(JSON.stringify([pair.a.key, pair.b.key]));
                const c = { ...contextIdentity(conf, 'group-' + token), configuration: conf };
                const names = new Map([
                    [c.creditId, '진행량'],
                    [c.remainingId, '횟수'],
                    [c.preparedId, '남은 비율'],
                ]);
                if (self.limit > 8) names.set(c.appliedId, '진행 간격');
                if (pair.b.route.reacts) names.set(c.counterId, '남은 판정');
                pair.slots = pair.axes.map((k) => {
                    const fields =
                        k === 'x'
                            ? [c.startXId, c.targetXId, c.startRotationId, c.targetRotationId]
                            : [c.startYId, c.targetYId, c.startDirectionId, c.targetDirectionId];
                    const [origin, total, a, b] = fields;
                    names.set(origin, k + ' 기준');
                    names.set(total, k + ' 누적');
                    const va = privateSpeed(pair.a, k),
                        vb = privateSpeed(pair.b, k);
                    if (!va && pair.a.moves[k] && pair.a.moves[k].type !== 'number')
                        names.set(a, k + ' 앞 변화');
                    if (!vb && pair.b.moves[k] && pair.b.moves[k].type !== 'number')
                        names.set(b, k + ' 뒤 변화');
                    return { k, origin, total, a: va || a, b: vb || b, va, vb };
                });
                for (const actor of [pair.a, pair.b]) {
                    actor.preview = new Map();
                    for (const id of actor.route.written) {
                        const suffix = names.size.toString(16).padStart(4, '0');
                        const shadow = c.creditId.slice(0, 21) + suffix + 'counter';
                        if (names.has(shadow) || suffix.length > 4) {
                            pair.skip = true;
                            return null;
                        }
                        actor.preview.set(id, shadow);
                        names.set(shadow, '이동 계산 ' + names.size);
                    }
                }
                if ([...names.keys()].some((id) => occupied.has(id))) {
                    pair.skip = true;
                    return null;
                }
                for (const [id, label] of names) {
                    occupied.add(id);
                    ensureResource(resource(id, 'EntryRoot 접촉 ' + label, 'variable'));
                }
                pair.context = c;
            }
            if (pair.skip) return null;
            const c = pair.context,
                frame = [untilRunning(c, node.id)];
            const prepare = [],
                before = [],
                after = [],
                end = [];
            const n = (x) => num(c, x);
            const get = (id) => emit(c, 'get_variable', { VARIABLE: id });
            const write = (id, value, type = 'set_variable') => emit(c, type, { VARIABLE: id, VALUE: value });
            const add = (a, b) => calc(c, a, 'PLUS', b);
            const sub = (a, b) => calc(c, a, 'MINUS', b);
            const mul = (a, b) => calc(c, a, 'MULTI', b);
            const pos = () => get(c.creditId);
            const ceil = () => operation(c, pos(), 'ceil');
            const finite = Number.isFinite(self.limit);
            const shadow = (id) => other.preview.get(id) || id;
            const value = (b) => {
                if (!b || typeof b !== 'object') return b;
                if (b.type === 'number') return n(literal(b));
                if (b.type === 'get_variable') return get(shadow(slot(b, 'VARIABLE')));
                const fields = globalThis.Entry.block[b.type].paramsKeyMap || {};
                return emit(
                    c,
                    b.type,
                    Object.fromEntries(
                        Object.entries(fields).map(([key, index]) => [key, value(b.params[index])]),
                    ),
                );
            };
            const projectBlock = (b) => {
                if (b.type === 'set_variable' || b.type === 'change_variable') {
                    return write(shadow(slot(b, 'VARIABLE')), value(slot(b, 'VALUE')), b.type);
                }
                const predicate = slot(b, 'BOOL');
                const test =
                    predicate.type === 'reach_something'
                        ? emit(c, 'reach_something', { VALUE: other.id })
                        : value(predicate);
                const [yes, no] = b.statements.map((a) => a.map(projectBlock));
                if (!no?.length) return when(c, test, yes);
                if (!yes.length) return when(c, emit(c, 'boolean_not', { VALUE: test }), no);
                return emit(c, 'if_else', { BOOL: test }, { STACK_IF: yes, STACK_ELSE: no });
            };
            if (!second) {
                for (const actor of [self, other]) {
                    for (const [id, temp] of actor.preview) {
                        if (actor === other && actor.initial.has(id)) {
                            frame.push(
                                emit(
                                    c,
                                    'if_else',
                                    { BOOL: compare(c, pos(), 'EQUAL', n(0)) },
                                    {
                                        STACK_IF: [write(temp, n(actor.initial.get(id)))],
                                        STACK_ELSE: [write(temp, get(id))],
                                    },
                                ),
                            );
                        } else prepare.push(write(temp, get(id)));
                    }
                }
                frame.push(write(c.remainingId, ceil()));
                let delta = read(c);
                if (self.limit > 8) {
                    frame.push(write(c.appliedId, delta));
                    bound(c, frame, c.appliedId, get, write);
                    delta = get(c.appliedId);
                }
                frame.push(write(c.creditId, add(pos(), delta)));
                if (finite)
                    frame.push(
                        when(c, compare(c, pos(), 'GREATER', n(self.limit)), [
                            write(c.creditId, n(self.limit)),
                        ]),
                    );
                frame.push(write(c.remainingId, sub(ceil(), get(c.remainingId))));
            }

            const compensate = other.route.pre.map(projectBlock),
                lastStep = [];
            for (const { k, origin, total, a, b, va, vb } of pair.slots) {
                const here = () => emit(c, 'get_' + k + '_coordinate');
                const place = (v) => emit(c, 'locate_' + k, { VALUE: v });
                const move = (v) => emit(c, 'move_' + k, { VALUE: v });
                const last = second ? b : a;
                const remembered = (actor, id) =>
                    actor.moves[k]?.type === 'number'
                        ? n(literal(actor.moves[k]))
                        : actor.moves[k]
                          ? get(id)
                          : n(0);
                const tail = (actor, id) => mul(remembered(actor, id), get(c.preparedId));
                if (other.moves[k])
                    compensate.push(
                        move(
                            other.moves[k].type === 'number'
                                ? n(-literal(other.moves[k]))
                                : sub(n(0), value(other.moves[k])),
                        ),
                    );
                if (second) {
                    prepare.push(move(get(origin)));
                    if (other.route.reacts && other.moves[k])
                        lastStep.push(move(sub(n(0), remembered(other, a))));
                } else {
                    prepare.push(write(total, self.moves[k] ? add(here(), tail(self, last)) : here()));
                    prepare.push(
                        write(origin, other.moves[k] ? sub(get(total), tail(other, b)) : get(total)),
                    );
                    prepare.push(place(get(origin)));
                }
                if (self.moves[k]) {
                    const input = self.moves[k];
                    if (usesCurrentSpeed(self, input)) {
                        if (!(second ? vb : va)) after.push(write(last, get(slot(input, 'VARIABLE'))));
                    } else if (input.type !== 'number') {
                        before.push(write(last, here()));
                        after.push(write(last, sub(here(), get(last))));
                    }
                    if (!second) after.push(write(total, remembered(self, last), 'change_variable'));
                }
                if (second) {
                    const gap = self.moves[k]
                        ? sub(remembered(other, a), remembered(self, b))
                        : remembered(other, a);
                    end.push(move(mul(gap, get(c.preparedId))));
                } else {
                    end.push(place(self.moves[k] ? sub(get(total), tail(self, last)) : get(total)));
                    end.push(write(origin, sub(here(), get(origin))));
                }
            }
            if (!second) prepare.push(write(c.preparedId, sub(ceil(), pos())));
            compensate.push(...other.route.post.map(projectBlock));
            if (other.route.reacts) {
                const left = second ? c.remainingId : c.counterId;
                if (!second) prepare.push(write(left, get(c.remainingId)));
                const more = compare(c, get(left), 'GREATER', n(0));
                const action = second
                    ? emit(
                          c,
                          'if_else',
                          { BOOL: more },
                          {
                              STACK_IF: compensate,
                              STACK_ELSE: lastStep,
                          },
                      )
                    : when(c, more, compensate);
                const decrease = write(left, n(-1), 'change_variable');
                if (second) before.unshift(decrease, action);
                else after.push(decrease, action);
            } else if (second) before.unshift(...compensate);
            else after.push(...compensate);
            const body = node.statements[0].map(rewrite);
            const next = nextNow(c);
            next.id = 'ertr7' + before.length + '_' + after.length + '_' + stableHex(node.id);
            const inner = emit(
                c,
                'repeat_basic',
                { VALUE: get(c.remainingId) },
                { DO: [...before, ...body, ...after, next] },
                'ertr5' + stableHex(node.id),
            );
            frame.push(...prepare, inner, ...end);
            if (finite)
                frame.push(
                    when(c, compare(c, pos(), 'GREATER_OR_EQUAL', node.params[0]), [emit(c, 'stop_repeat')]),
                );
            const outer = emit(c, 'repeat_inf', {}, { DO: frame });
            const params = finite ? outer.params : node.params.slice(0, conf.modeIndex);
            return generated(node.id, outer.type, params, outer.statements, node);
        };
        const emitPair = (plan, node, conf, rewrite) => {
            if (plan.pair.variable) return emitVariablePair(plan, node, conf, rewrite);
            const { pair, self, other, second } = plan;
            if (!pair.context) {
                const role = 'group-' + stableHex(JSON.stringify([pair.a.key, pair.b.key]));
                const c = { ...contextIdentity(conf, role), configuration: conf };
                const fields = [
                    [c.creditId, '진행량'],
                    [c.remainingId, '횟수'],
                    [c.counterId, '판정 위치'],
                    [c.appliedId, '진행 간격'],
                    [c.preparedId, '표시 위치'],
                ];
                if (pair.axes.length === 2) {
                    fields.push([c.startYId, '세로 판정 위치'], [c.targetYId, '세로 표시 위치']);
                }
                if (fields.some(([id]) => occupied.has(id))) {
                    pair.skip = true;
                    return null;
                }
                for (const [id, label] of fields) {
                    occupied.add(id);
                    ensureResource(resource(id, 'EntryRoot 접촉 ' + label, 'variable'));
                }
                pair.context = c;
            }
            if (pair.skip) return null;
            const c = pair.context;
            const n = (x) => num(c, x);
            const get = (id) => emit(c, 'get_variable', { VARIABLE: id });
            const set = (id, value) => emit(c, 'set_variable', { VARIABLE: id, VALUE: value });
            const pos = () => get(c.creditId);
            const delta = () => get(c.appliedId);
            const add = (a, b) => calc(c, a, 'PLUS', b);
            const sub = (a, b) => calc(c, a, 'MINUS', b);
            const mul = (a, b) => calc(c, a, 'MULTI', b);
            const next = () => add(pos(), delta());
            const ceiling = () => operation(c, pos(), 'ceil');
            const finite = Number.isFinite(self.limit);
            const steps = pair.axes.map((axis, index) => ({
                axis,
                speed: self.speed[axis],
                other: other.speed[axis],
                bias: index ? c.startYId : c.counterId,
                dest: index ? c.targetYId : c.preparedId,
                move: (value) => emit(c, 'move_' + axis, { VALUE: value }),
            }));
            const frame = api.current ? [untilRunning(c, node.id)] : [];
            if (!second) {
                frame.push(set(c.appliedId, read(c)));
                if (!api.current || self.limit > 8) bound(c, frame, c.appliedId, get, set);
                if (finite)
                    frame.push(
                        when(c, compare(c, next(), 'GREATER', n(self.limit)), [
                            set(c.appliedId, sub(n(self.limit), pos())),
                        ]),
                    );
                for (const s of steps) {
                    frame.push(set(s.bias, mul(sub(n(s.speed), n(s.other)), sub(ceiling(), pos()))));
                }
                frame.push(
                    set(c.remainingId, sub(operation(c, next(), 'ceil'), ceiling())),
                    set(c.creditId, next()),
                );
            }

            const shifts = steps.map((s) =>
                second ? sub(s.other ? mul(n(s.other), sub(delta(), n(1))) : n(0), get(s.bias)) : get(s.bias),
            );
            const body = node.statements[0].map(rewrite);
            const count = get(c.remainingId);
            const offsets = steps.filter((s) => s.other).map((s) => s.move(n(-s.other)));
            const mark = steps.length === 1 ? 'ertr2' : 'ertr4' + offsets.length;
            const inner = emit(
                c,
                'repeat_basic',
                { VALUE: count },
                {
                    DO: [...body, ...offsets, nextNow(c)],
                },
                mark + stableHex(node.id),
            );
            for (const s of steps) {
                const current = emit(c, 'get_' + s.axis + '_coordinate');
                frame.push(set(s.dest, s.speed ? add(current, mul(n(s.speed), delta())) : current));
            }
            frame.push(
                when(c, compare(c, get(c.remainingId), 'GREATER', n(0)), [
                    ...steps.map((s, i) => s.move(shifts[i])),
                    inner,
                ]),
            );
            for (const s of steps) frame.push(emit(c, 'locate_' + s.axis, { VALUE: get(s.dest) }));
            if (finite)
                frame.push(
                    when(c, compare(c, pos(), 'GREATER_OR_EQUAL', node.params[0]), [emit(c, 'stop_repeat')]),
                );
            const outer = emit(c, 'repeat_inf', {}, { DO: frame });
            const params = finite ? outer.params : node.params.slice(0, conf.modeIndex);
            return generated(node.id, outer.type, params, outer.statements, node);
        };
        let owner = null;
        const enterFunction = (f) => {
            const flag = f.useLocalVariables === undefined ? 'x' : f.useLocalVariables ? 't' : 'f';
            owner = { f, flags: flag + (Array.isArray(f.localVariables) ? '1' : '0'), reserved: new Set() };
        };

        // 이전 저장에서 남은 반복용 칸과 작성자가 편집하거나 참조한 칸을 구별한다.
        const reserveScope = (node) => {
            const { f, reserved } = owner;
            for (let attempt = 0; ; attempt++) {
                const key = attempt ? [f.id, node.id, attempt] : [f.id, node.id];
                const token = stableHex(JSON.stringify(key));
                const scope = f.id + '_ertr' + token;
                if (reserved.has(scope)) continue;
                const rows = (f.localVariables || []).filter((v) => v.id?.startsWith(scope));
                if (rows.length) {
                    owner.source ??= typeof f.content === 'string' ? f.content : JSON.stringify(f.content);
                    if (
                        owner.source.includes(scope) ||
                        !rows.some((v) => v.id === scope + 'credit') ||
                        rows.some(
                            (v) =>
                                !localLabels.has(v.id.slice(scope.length)) ||
                                localLabels.get(v.id.slice(scope.length)) !== v.name ||
                                ![0, '0'].includes(v.value),
                        )
                    )
                        continue;
                    f.localVariables = f.localVariables.filter((v) => !rows.includes(v));
                }
                reserved.add(scope);
                return { token, scope };
            }
        };
        const embed = (node, conf, effect, rewrite) => {
            const { f, flags } = owner;
            const { token, scope } = reserveScope(node);
            const c = {
                ...contextIdentity(conf, 'group-' + token),
                configuration: conf,
                axes: effect.axes,
                scope,
                node,
                token,
                barrier: effect.barrier,
                control: effect.control,
            };
            let body = node.statements[0].map(rewrite);
            const conditional = conf.nativeBlock === 'repeat_while_true';
            const until = node.params[1] === 'until';
            const kind = conditional ? (until ? 'u' : 'w') : conf.nativeBlock === 'repeat_inf' ? 'i' : 'b';
            if (conditional) {
                const stop = endCondition(c);
                body = [
                    emit(
                        c,
                        'if_else',
                        { BOOL: node.params[0] },
                        {
                            STACK_IF: until ? stop : body,
                            STACK_ELSE: until ? body : stop,
                        },
                    ),
                ];
            }
            c.body = body;
            const { locals, sequence } = build(c, 1);
            f.localVariables = (f.localVariables || []).concat(locals);
            f.useLocalVariables = true;
            const test = emit(c, 'True', {}, {}, 'ertr3' + kind + flags + token);
            const out = when(c, test, sequence);
            return generated(node.id, out.type, out.params, out.statements, node);
        };
        const inline = (node, conf, rewrite) => {
            if (owner && ready(conf)) {
                const effect = analyze(node, conf);
                if (effect?.captures) return embed(node, conf, effect, rewrite);
            }
            if (paired.has(node)) return emitPair(paired.get(node), node, conf, rewrite);
            const group = direct.get(node);
            if (!group) return !owner && ready(conf) ? clock.build(node, conf, rewrite, analyze) : null;
            const c = group.context;
            const body = [];
            const get = (id) => emit(c, 'get_variable', { VARIABLE: id });
            const set = (id, value) => emit(c, 'set_variable', { VARIABLE: id, VALUE: value });
            if (group.node === node) {
                ensureResource(resource(c.creditId, 'EntryRoot 반복 잔여량', 'variable'));
                ensureResource(resource(c.remainingId, 'EntryRoot 이번 반복 횟수', 'variable'));
                body.push(
                    set(
                        c.creditId,
                        calc(c, calc(c, get(c.creditId), 'MINUS', get(c.remainingId)), 'PLUS', read(c)),
                    ),
                );
                bound(c, body, c.creditId, get, set);
                body.push(set(c.remainingId, operation(c, get(c.creditId), 'ceil')));
            }
            const inner = [...node.statements[0].map(rewrite), nextNow(c)];
            body.push(
                emit(
                    c,
                    'repeat_basic',
                    { VALUE: get(c.remainingId) },
                    { DO: inner },
                    'ertr1' + stableHex(node.id),
                ),
            );
            const loop = emit(c, conf.nativeBlock, {}, { DO: body });
            return generated(node.id, loop.type, node.params.slice(0, conf.modeIndex), loop.statements, node);
        };
        const select = (node, conf) => {
            if (!ready(conf)) return null;
            const effect = analyze(node, conf);
            if (!effect || effect.captures) return null;
            const lifetime = conf.nativeBlock === 'repeat_basic' && lifetimes.has(node);
            const role = effect.controlMotion
                ? roles(conf).at(-1)
                : roles(conf)[lifetime ? 2 : effect.axes.size ? 1 : 0];
            const c = contextFor(conf, role);
            c.controlMotion = effect.controlMotion;
            c.portable = true;
            c.lifetime = lifetime;
            if (
                received.has(node) &&
                conf.nativeBlock === 'repeat_basic' &&
                !effect.calls &&
                !effect.observes &&
                !effect.events &&
                !effect.barrier
            ) {
                const limit = literal(node.params[0]),
                    moves = new Map();
                const simple = node.statements[0].every((b) => {
                    const type = choices.get(b.type)?.nativeBlock || b.type;
                    if (type === 'change_variable' || type === 'set_variable') return true;
                    if (!['move_x', 'move_y'].includes(type) || moves.has(type.slice(-1))) return false;
                    const choice = choices.get(b.type);
                    if (choice && b.params[choice.modeIndex] !== 'default') return false;
                    const value = slot(b, 'VALUE');
                    if (
                        !Number.isFinite(literal(value)) &&
                        (value?.type !== 'get_variable' || effect.writes.has(slot(value, 'VARIABLE')))
                    )
                        return false;
                    moves.set(type.slice(-1), value);
                    return true;
                });
                if (simple && Number.isSafeInteger(limit) && limit > 0) c.short = { limit, moves };
            }
            c.barrier ||= effect.barrier;
            c.control ||= effect.control;
            c.axes ||= new Set();
            for (const axis of effect.axes) c.axes.add(axis);
            return c;
        };
        const localName = (c, name) => (c.scope || c.functionId + '_') + name;
        const done = (c) => localName(c, 'done');

        const prepareBody = (c, body) => {
            if (!c.controlMotion) return body;
            const lower = (list) =>
                list.flatMap((node) => {
                    if (node.type === 'stop_repeat')
                        return [setLocal(c, localName(c, 'exit'), num(c, 1)), node];
                    if (node.type === 'continue_repeat') return [{ ...node, type: 'stop_repeat' }];
                    if (node.statements?.length) node.statements = node.statements.map(lower);
                    return [node];
                });
            return lower(body);
        };
        const endCondition = (c) => [setLocal(c, done(c), num(c, 1)), emit(c, 'stop_repeat')];
        const call = (c, index, node) => {
            const args = [num(c, index)];
            if (c.configuration.nativeBlock === 'repeat_basic') args.push(node.params[0]);
            return functionCall(c, args, node);
        };

        const shortLoop = (c, credit, declare, locals) => {
            const rem = declare('left', '직전 단계');
            const n = (x) => num(c, x);
            const readLocal = (id) => local(c, id);
            const write = (id, value) => setLocal(c, id, value);
            const time = () => readLocal(credit);
            const ceil = () => operation(c, time(), 'ceil');
            const limit = () => param(c, c.countParamId);
            const before = [],
                after = [],
                remember = [];
            const frame = [untilRunning(c, c.functionId), write(rem, ceil())];
            for (const [axis, input] of c.short.moves) {
                const id = input.type !== 'number' && declare(axis, '변화 ' + axis);
                const speed = () => (id ? readLocal(id) : n(literal(input)));
                const pos = () => emit(c, 'get_' + axis + '_coordinate');
                const fix = (phase, op) =>
                    emit(c, 'locate_' + axis, {
                        VALUE: calc(c, pos(), op, calc(c, speed(), 'MULTI', calc(c, phase, 'MINUS', time()))),
                    });
                before.push(fix(readLocal(rem), 'PLUS'));
                after.push(fix(ceil(), 'MINUS'));
                if (id)
                    remember.push(write(id, emit(c, 'get_variable', { VARIABLE: slot(input, 'VARIABLE') })));
            }
            if (before.length) frame.push(when(c, compare(c, time(), 'LESS', readLocal(rem)), before));
            let delta = read(c);
            if (c.short.limit > 8) {
                const part = declare('interval', '간격');
                frame.push(write(part, delta));
                bound(c, frame, part, readLocal, write);
                delta = readLocal(part);
            }

            const overflow = c.lifetime && declare('expired', '삭제 시점');
            const cap = [write(credit, limit())];
            if (overflow) {
                cap.unshift(when(c, compare(c, readLocal(rem), 'EQUAL', limit()), [emit(c, 'stop_repeat')]));
                cap.push(write(overflow, n(1)));
            }
            frame.push(
                write(credit, calc(c, time(), 'PLUS', delta)),
                when(c, compare(c, time(), 'GREATER', limit()), cap),
                emit(
                    c,
                    'repeat_basic',
                    { VALUE: calc(c, ceil(), 'MINUS', readLocal(rem)) },
                    { DO: [...dispatch(c, [0]), ...remember, nextNow(c)] },
                ),
            );
            if (after.length) frame.push(when(c, compare(c, time(), 'LESS', ceil()), after));
            const ended = overflow
                ? compare(c, readLocal(overflow), 'EQUAL', n(1))
                : compare(c, time(), 'GREATER_OR_EQUAL', limit());
            frame.push(when(c, ended, [emit(c, 'stop_repeat')]));
            const marker = c.lifetime ? 'ertrd' : 'ertr9';
            const loop = emit(c, 'repeat_inf', {}, { DO: frame }, marker + stableHex(c.functionId));
            return model(
                c,
                [
                    { id: c.bodyParamId, label: 'EntryRoot 조절 반복 ' },
                    { id: c.countParamId, label: ' ' },
                ],
                [...locals.values()],
                [loop],
                'EntryRoot 조절 반복',
            );
        };
        const build = (c, count) => {
            const locals = new Map();
            const declare = (name, label = localLabels.get(name)) => {
                const id = localName(c, name);
                locals.set(id, { id, name: label, value: 0 });
                return id;
            };
            const credit = declare('credit');
            if (count === 1 && c.short) return shortLoop(c, credit, declare, locals);
            const left = () => local(c, credit);
            const n = (x) => num(c, x);
            const lt = (a, b) => compare(c, a, 'LESS', b);
            const eq = (a, b) => compare(c, a, 'EQUAL', b);
            const plus = (a, b) => calc(c, a, 'PLUS', b);
            const minus = (a, b) => calc(c, a, 'MINUS', b);
            const set = (id, value) => setLocal(c, id, value);
            const get = (id) => local(c, id);
            const test = (value, body) => when(c, value, body);
            const stop = () => emit(c, 'stop_repeat');
            const finite = c.configuration.nativeBlock === 'repeat_basic';
            const conditional = c.configuration.nativeBlock === 'repeat_while_true';
            const args = [{ id: c.bodyParamId, label: 'EntryRoot 조절 반복 ' }];
            const init = [],
                frame = [],
                step = [],
                finish = [];
            if (c.scope) init.push(set(credit, n(0)));
            if (c.barrier) step.push(test(eq(read(c), n(0)), [set(credit, n(0)), stop()]));
            if (finite) {
                args.push({ id: c.countParamId, label: ' ' });
                const remain = declare('left');
                if (c.scope) init.push(set(remain, c.node.params[0]));
                const total = () => (c.scope ? get(remain) : param(c, c.countParamId));
                init.push(
                    test(lt(total(), n(0)), [emit(c, 'repeat_basic', { VALUE: total() }, { DO: [] })]),
                    set(remain, operation(c, total(), 'floor')),
                );
                step.push(test(eq(get(remain), n(0)), [stop()]), set(remain, minus(get(remain), n(1))));
                finish.push(
                    test(eq(get(remain), n(0)), [
                        test(compare(c, left(), c.lifetime ? 'GREATER' : 'GREATER_OR_EQUAL', n(0)), [stop()]),
                    ]),
                );
            } else if (conditional) {
                declare('done');
                if (c.scope) init.push(set(done(c), n(0)));
                finish.push(test(eq(get(done(c)), n(1)), [stop()]));
            }
            const axesUsed = [...c.axes].sort();
            const pose = (axis) =>
                axis === 'x' || axis === 'y'
                    ? emit(c, 'get_' + axis + '_coordinate')
                    : emit(c, 'get_rotation_direction', {
                          OPERATOR: axis === 'r' ? 'ROTATION' : 'DIRECTION',
                      });
            const setters = { x: 'locate_x', y: 'locate_y', r: 'rotate_absolute', d: 'direction_absolute' };
            const apply = (sign) =>
                axesUsed.map((axis) =>
                    emit(c, setters[axis], {
                        VALUE: calc(c, pose(axis), sign, calc(c, get(localName(c, axis)), 'MULTI', left())),
                    }),
                );
            if (axesUsed.length) {
                for (const axis of axesUsed) declare(axis);
                frame.push(test(lt(left(), n(0)), apply('MINUS')));
            }
            frame.push(set(credit, plus(left(), read(c))));
            bound(c, frame, credit, get, set);
            if (axesUsed.length) {
                step.push(
                    test(
                        lt(left(), n(1)),
                        axesUsed.map((axis) => set(localName(c, axis), pose(axis))),
                    ),
                );
            }

            const body = c.scope
                ? [when(c, emit(c, 'True'), c.body, 'ertrbody' + c.token)]
                : dispatch(
                      c,
                      Array.from({ length: count }, (_, i) => i),
                  );
            let leaving;
            if (c.controlMotion) {
                const exit = declare('exit');
                leaving = () => eq(get(exit), n(1));
                step.unshift(test(leaving(), [stop()]));
                step.push(emit(c, 'repeat_inf', {}, { DO: [...body, stop()] }));
                if (conditional) step.push(test(eq(get(done(c)), n(1)), [stop()]));

                finish.push(test(leaving(), [test(compare(c, left(), 'GREATER_OR_EQUAL', n(0)), [stop()])]));
            } else if (c.control) {
                const branch = declare('branch');
                const leaving = () => eq(get(branch), n(1));
                if (c.scope) init.push(set(branch, n(0)));
                step.push(
                    emit(
                        c,
                        'repeat_inf',
                        {},
                        {
                            DO: [
                                test(leaving(), [set(branch, n(0)), stop()]),
                                set(branch, n(1)),
                                ...body,
                                set(branch, n(0)),
                                stop(),
                            ],
                        },
                    ),
                    test(leaving(), [stop()]),
                );
                finish.push(test(leaving(), [stop()]));
            } else step.push(...body);
            step.push(set(credit, minus(left(), n(1))));
            if (axesUsed.length)
                step.push(
                    test(
                        lt(left(), n(0)),
                        axesUsed.map((axis) =>
                            set(localName(c, axis), minus(pose(axis), get(localName(c, axis)))),
                        ),
                    ),
                );
            if (leaving) step.push(test(leaving(), [stop()]));
            step.push(nextNow(c));
            frame.push(emit(c, 'repeat_basic', { VALUE: operation(c, left(), 'ceil') }, { DO: step }));
            if (axesUsed.length) frame.push(test(lt(left(), n(0)), apply('PLUS')));
            frame.push(...finish);
            const mark = c.lifetime && 'ertrd' + stableHex(c.functionId);
            const sequence = [...init, emit(c, 'repeat_inf', {}, { DO: frame }, mark)];
            if (c.scope) return { locals: [...locals.values()], sequence };
            return model(c, args, [...locals.values()], sequence, 'EntryRoot 조절 반복');
        };
        const finish = (source) => gateSignals(source, project, choices, api);
        return {
            prepare,
            select,
            inline,
            prepareBody,
            endCondition,
            call,
            build,
            enterFunction,
            finish,
            arrange: clock.finish,
        };
    }
    function identify(model, content, configurations) {
        const names = new Set((model.localVariables || []).map((v) => v.id));
        if (!names.has(model.id + '_credit')) return null;
        const type = names.has(model.id + '_left')
            ? 'repeat_basic'
            : names.has(model.id + '_done')
              ? 'repeat_while_true'
              : 'repeat_inf';
        const serialized = JSON.stringify(content);
        const matches = configurations.filter(
            (c) =>
                handles(c) && c.nativeBlock === type && serialized.includes(JSON.stringify(c.scaleEntryId)),
        );
        if (matches.length !== 1) return null;
        const configuration = matches[0];
        const moving = ['x', 'y', 'r', 'd'].some((axis) => names.has(model.id + '_' + axis));
        const lifetime = type === 'repeat_basic' && /ertrd[0-9a-f]{48}/.test(serialized);
        const role = names.has(model.id + '_exit')
            ? roles(configuration).at(-1)
            : roles(configuration)[lifetime ? 2 : moving ? 1 : 0];
        return { configuration, role };
    }
    function restoreBody(descriptor, call, body, board) {
        if (!descriptor.role.endsWith('-local1-control')) return body;
        const exit = descriptor.identity.functionId + '_exit';
        const restore = (list) => {
            const result = [];
            for (const node of list) {
                if (node.type === 'stop_repeat') {
                    const prev = result.at(-1);
                    if (
                        prev?.type === 'set_func_variable' &&
                        slot(prev, 'VARIABLE') === exit &&
                        literal(slot(prev, 'VALUE')) === 1
                    )
                        result.pop();
                    else node.type = 'continue_repeat';
                } else if (node.statements?.length) node.statements = node.statements.map(restore);
                result.push(node);
            }
            return result;
        };
        (board.controlMotion ||= new Set()).add(call.id);
        return restore(body);
    }
    function recoveryChoices(configurations, lookup) {
        const groups = groupedChoices(configurations);
        const shared = new Map();

        return (type, nodes, omit, remaining) => {
            const choices = groups.get(type);
            if (!choices || choices.length < 2) return choices?.[0];
            const found = new Set();
            const visit = (node) => {
                if (!node || typeof node !== 'object' || node === omit || found.size > 1) return;
                if (Array.isArray(node)) return node.forEach(visit);
                if (node.type === 'get_variable' || node.type === 'value_of_index_from_list') {
                    for (const c of choices) {
                        const address = lookup.moved?.(c.scaleEntryId)
                            ? lookup.locate(c.scaleEntryId, c.scaleIndex)
                            : null;
                        if (
                            (address?.kind ?? c.scaleKind) === 'list'
                                ? node.type === 'value_of_index_from_list' &&
                                  slot(node, 'LIST') === (address?.id ?? c.scaleEntryId) &&
                                  literal(slot(node, 'INDEX')) === (address?.index ?? c.scaleIndex)
                                : node.type === 'get_variable' && slot(node, 'VARIABLE') === c.scaleEntryId
                        ) {
                            found.add(c);
                        }
                    }
                }
                visit(node.params);
                visit(node.statements);
            };
            visit(nodes);
            if (remaining && !found.size) return shared.get(remaining);
            if (found.size !== 1) return null;
            const [choice] = found;
            if (remaining) shared.set(remaining, choice);
            return choice;
        };
    }
    function recoverScope(node, choose, owner, tag) {
        const mark = slot(node, 'BOOL');
        const match = mark?.type === 'True' && /^ertr3([biuw])([tfx])([01])([a-f0-9]{48})$/.exec(mark.id);
        if (!match || !match[4].endsWith(tag) || !owner || !Array.isArray(owner.localVariables)) return null;
        const [, kind, flag, existed, token] = match;
        const type = kind === 'b' ? 'repeat_basic' : kind === 'i' ? 'repeat_inf' : 'repeat_while_true';
        const def = globalThis.Entry.block[type];
        const params = [...def.def.params];
        while (params.length < def.params.length) params.push(null);
        const prefix = owner.id + '_ertr' + token;
        const sequence = node.statements?.[0];
        const frame = sequence?.at(-1)?.statements?.[0];
        const inner = frame?.find((x) => x.type === 'repeat_basic');
        const step = inner?.statements?.[0];
        const statements = step?.find((x) => x.type === 'repeat_inf')?.statements?.[0] || step;
        const wrapper = statements?.find((x) => x.id === 'ertrbody' + token);
        if (wrapper?.type !== '_if' || !wrapper.statements?.[0]) return null;
        const config = choose(type, frame, wrapper);
        if (!config) return null;
        let body = wrapper.statements[0];
        if (kind === 'b') {
            const input = sequence.find(
                (b) => b.type === 'set_func_variable' && slot(b, 'VARIABLE') === prefix + 'left',
            );
            if (!input) return null;
            params[0] = slot(input, 'VALUE');
        } else if (kind !== 'i') {
            if (body.length !== 1 || body[0].type !== 'if_else') return null;
            params[0] = slot(body[0], 'BOOL');
            params[1] = kind === 'u' ? 'until' : 'while';
            body = body[0].statements[kind === 'u' ? 1 : 0];
        }
        const owned = [...localLabels.keys()].map((key) => prefix + key);
        const locals = owner.localVariables.filter((v) => owned.includes(v.id)).map((v) => v.id);
        if (!locals.includes(prefix + 'credit')) return null;
        owner.localVariables = owner.localVariables.filter((v) => !owned.includes(v.id));
        if (existed === '0' && !owner.localVariables.length) delete owner.localVariables;
        if (flag === 'x') delete owner.useLocalVariables;
        else owner.useLocalVariables = flag === 't';
        return { body, fields: [], config, params, locals };
    }
    function recover(node, choose, owner, tag = '') {
        if (node.type === '_if' && owner) return recoverScope(node, choose, owner, tag);
        if (node.type !== 'repeat_inf') return null;
        const actions = node.statements?.[0];
        const probe =
            actions?.find((b) => b.type === 'repeat_basic' && /^ertr5[0-9a-f]{48}$/.test(b.id)) ||
            actions
                ?.find(
                    (b) =>
                        b.type === '_if' &&
                        /^ertr(?:2|4[12])[0-9a-f]{48}$/.test(b.statements?.[0]?.at(-1)?.id),
                )
                ?.statements?.[0]?.at(-1);
        if (probe) {
            if (!probe.id.endsWith(tag)) return null;
            const finite = actions.at(-1)?.type === '_if';
            const config = choose(finite ? 'repeat_basic' : 'repeat_inf', actions, probe.statements);
            if (!config) return null;
            const params = finite ? [...globalThis.Entry.block.repeat_basic.def.params] : [...node.params];
            if (finite) {
                params[0] = slot(slot(actions.at(-1), 'BOOL'), 'RIGHTHAND');
                if (!Number.isFinite(literal(params[0]))) return null;
            }
            if (probe.id.startsWith('ertr5')) {
                const steps = probe.statements?.[0],
                    next = steps?.at(-1);
                const bounds = /^ertr7(\d+)_(\d+)_([0-9a-f]{48})$/.exec(next?.id);
                if (
                    !bounds ||
                    bounds[3] !== probe.id.slice(5) ||
                    next.type !== 'wait_until_true' ||
                    probe.type !== 'repeat_basic'
                )
                    return null;
                const head = Number(bounds[1]),
                    tail = Number(bounds[2]) + 1;
                if (head + tail >= steps.length) return null;
                const fields = new Set();
                const collect = (block) => {
                    if (block === probe) {
                        steps.slice(0, head).forEach(collect);
                        steps.slice(-tail).forEach(collect);
                        return;
                    }
                    if (block.type === 'set_variable') {
                        const id = slot(block, 'VARIABLE');
                        if (
                            /^ersfc[0-9a-f]{20}(?:credit|remaining|counter|applied|prepared|start[xy]|target[xy]|start[rd]|target[rd])$/.test(
                                id,
                            )
                        ) {
                            fields.add(id);
                        }
                    }
                    for (const branch of block.statements || []) branch.forEach(collect);
                };
                actions.forEach(collect);
                return { body: steps.slice(head, -tail), fields, config, params, current: true };
            }
            const vector = probe.id.startsWith('ertr4');
            const tail = vector ? Number(probe.id[5]) + 1 : 2;
            const body = probe.statements?.[0];
            if (
                probe.type !== 'repeat_basic' ||
                body?.at(-1)?.type !== 'wait_until_true' ||
                body.length <= tail ||
                body.slice(-tail, -1).some((b) => !['move_x', 'move_y'].includes(b.type))
            ) {
                return null;
            }
            const fields = actions.filter((b) => b.type === 'set_variable').map((b) => slot(b, 'VARIABLE'));
            const counts = vector ? [2, 7] : [1, 5];
            if (
                !counts.includes(fields.length) ||
                fields.some(
                    (id) =>
                        !/^ersfc[0-9a-f]{20}(?:credit|remaining|counter|applied|prepared|starty|targety)$/.test(
                            id,
                        ),
                )
            )
                return null;
            return {
                body: body.slice(0, -tail),
                fields,
                config,
                params,
                current: /^ertrp[0-9a-f]{48}$/.test(actions[0]?.id),
            };
        }
        const inner = actions?.at(-1);
        if (inner?.type !== 'repeat_basic' || !marker.test(inner.id) || !inner.id.endsWith(tag)) return null;
        const body = inner.statements?.[0];
        if (!Array.isArray(body) || body.at(-1)?.type !== 'wait_until_true') return null;
        const fields = actions
            .slice(0, -1)
            .filter((a) => a.type === 'set_variable')
            .map((a) => slot(a, 'VARIABLE'));
        if (fields.some((id) => !/^ersfc[0-9a-f]{20}(?:credit|remaining)$/.test(id))) return null;
        const count = slot(inner, 'VALUE');
        const remaining = count?.type === 'get_variable' && slot(count, 'VARIABLE');
        const config = choose('repeat_inf', actions, body, remaining);
        return config ? { body: body.slice(0, -1), fields, config } : null;
    }
    let runtime;

    const liveThreads = (code) => {
        const rows = code.getThreads?.();
        return Array.isArray(rows) && rows.every((row) => typeof row?.getBlocks === 'function')
            ? rows.map((row) => row.getBlocks())
            : code.toJSON();
    };
    const liveProject = (Entry, read = (code) => code.toJSON()) => ({
        objects: (Entry.container.getAllObjects?.() || Entry.container.getCurrentObjects()).map((o) => ({
            id: o.id,
            scene: o.scene?.id ?? o.scene,
            script: read(o.script),
        })),
        functions: Object.entries(Entry.variableContainer.functions_ || {}).map(([id, f]) => ({
            id,
            get content() {
                return read(f.content);
            },
        })),
    });
    const liveSignalPlan = (Entry, choices, conf) =>
        signalPlan(liveProject(Entry, liveThreads), choices, conf);

    function live({ choices, stateValue, frameCalc, frameScope, repeatConditionAllows }) {
        const Entry = globalThis.Entry;
        let effects, analyze, running, pairs;
        const activeControls = new Set();

        const beginControl = (script, state) => {
            const executor = script.executor;
            const originals = ['breakLoop', 'continueLoop'].map((key) => ({
                key,
                own: Object.hasOwn(executor, key),
                method: executor[key],
            }));
            const restore = () => {
                if (!activeControls.delete(restore)) return;
                for (const { key, own, method, handler } of originals) {
                    if (executor[key] !== handler) continue;
                    if (own) executor[key] = method;
                    else delete executor[key];
                }
                state.restore = null;
            };
            state.restore = restore;
            activeControls.add(restore);
            for (const item of originals) {
                item.handler = function (...args) {
                    const result = Reflect.apply(item.method, this, args);
                    if (this.scope !== script) return result;
                    state.leaving = item.key === 'breakLoop';
                    restore();
                    return state.resume;
                };
                executor[item.key] = item.handler;
            }
        };
        const reset = () => {
            for (const restore of activeControls) restore();
            pairs = null;
            effects = new WeakMap();
            running = new WeakMap();
            analyze = inspect(
                {
                    get variables() {
                        return [
                            ...(Entry.variableContainer?.variables_ || []),
                            ...(Entry.variableContainer?.lists_ || []),
                        ].map((v) => ({
                            id: v.id_,
                            isRealTime: v.isRealTime_,
                            isCloud: v.isCloud_,
                        }));
                    },
                    lookupFunction(id) {
                        const content = Entry.variableContainer?.getFunction?.(id)?.content;
                        return content?.toJSON ? { content: liveThreads(content) } : null;
                    },
                },
                choices,
            );
        };
        reset();
        Entry.addEventListener?.('beforeStop', reset);
        const readPose = (entity, axis) => {
            if (axis === 'x') return entity.getX();
            if (axis === 'y') return entity.getY();
            const value = axis === 'r' ? entity.getRotation() : entity.getDirection();
            return Number(value.toFixed(1));
        };
        const setters = { x: 'setX', y: 'setY', r: 'setRotation', d: 'setDirection' };
        const findPair = (sprite, node, effect) => {
            if (!effect?.contact || !effect.axes.size || sprite.isClone) return null;
            if (!pairs) {
                pairs = contactPlans(liveProject(Entry), choices, analyze);
            }
            return pairs.get(pairKey(sprite.parent?.id, node));
        };
        const variableStep = (sprite, script, conf, s) => {
            const { pair, self, other, second } = s.plan;
            const calc = (op, a, b) => frameCalc(sprite, script, op, a, b);
            const add = (a, b) => calc('PLUS', a, b);
            const sub = (a, b) => calc('MINUS', a, b);
            const mul = (a, b) => calc('MULTI', a, b);
            const at = (k) => readPose(sprite, k);
            const put = (k, x) => sprite[setters[k]](x);
            const read = (id) => Entry.variableContainer.getVariable(id).getValue();
            const value = (b) => {
                if (!b || typeof b !== 'object') return b;
                if (b.type === 'number') return literal(b);
                if (b.type === 'get_variable') {
                    const id = slot(b, 'VARIABLE');
                    return other.shadow.has(id) ? other.shadow.get(id) : read(id);
                }
                const schema = Entry.block[b.type];
                if (b.type === 'reach_something') {
                    const scope = frameScope(script, { VALUE: other.id });
                    return Reflect.apply(schema.func, scope, [sprite, scope]);
                }
                const fields = {},
                    values = {};
                for (const [name, index] of Object.entries(schema.paramsKeyMap || {})) {
                    fields[name] = b.params[index];
                    values[name] = value(fields[name]);
                }
                const context = frameScope(script, fields, values);
                context.getValues = (keys) => keys.map((key) => values[key]);
                return Reflect.apply(schema.func, context, [sprite, context]);
            };
            const advance = (blocks) => {
                for (const b of blocks) {
                    if (b.type === '_if' || b.type === 'if_else') {
                        const condition = value(slot(b, 'BOOL'));
                        advance(b.statements[Number(condition) === 0 ? 1 : 0] || []);
                    } else {
                        const id = slot(b, 'VARIABLE'),
                            next = value(slot(b, 'VALUE'));
                        other.shadow.set(
                            id,
                            b.type === 'set_variable' ? next : add(other.shadow.get(id), next),
                        );
                    }
                }
            };
            const shift = () => {
                if (other.route.reacts && s.left === 1) {
                    if (second) for (const k of pair.axes) put(k, at(k) - other.last[k]);
                    return;
                }
                advance(other.route.pre);
                for (const k of pair.axes) {
                    const b = other.moves[k];
                    if (b) put(k, at(k) + sub(0, value(b)));
                }
                advance(other.route.post);
            };
            if (!s.body) {
                if (!second) {
                    const time = pair.time || 0;
                    const end = Math.min(self.limit, add(time, Math.min(8, stateValue(conf))));
                    pair.count = Math.ceil(end) - Math.ceil(time);
                    pair.prev = pair.rest || 0;
                    pair.rest = sub(Math.ceil(end), end);
                    pair.time = end;
                    pair.origin ||= {};
                    for (const actor of [self, other]) {
                        actor.last ||= { x: 0, y: 0 };
                        actor.shadow ||= new Map();
                        for (const id of actor.route.written) {
                            const initial = actor === pair.b && time === 0 && actor.initial.has(id);
                            actor.shadow.set(id, initial ? actor.initial.get(id) : read(id));
                        }
                    }
                }
                s.left = pair.count;
                s.start ||= {};
                for (const k of pair.axes) {
                    if (second) put(k, at(k) + pair.origin[k]);
                    else {
                        s.delta[k] = add(at(k), mul(self.last[k], pair.prev));
                        pair.origin[k] = sub(s.delta[k], mul(other.last[k], pair.prev));
                        put(k, pair.origin[k]);
                    }
                }
            } else {
                for (const k of pair.axes) {
                    if (!self.moves[k]) continue;
                    const input = self.moves[k];
                    self.last[k] =
                        input.type === 'number'
                            ? literal(input)
                            : usesCurrentSpeed(self, input)
                              ? read(slot(input, 'VARIABLE'))
                              : sub(at(k), s.start[k]);
                    if (!second) s.delta[k] = add(s.delta[k], self.last[k]);
                }
                if (!second) shift();
                s.left--;
            }
            if (s.left > 0) {
                if (second) shift();
                for (const k of pair.axes) s.start[k] = at(k);
                s.body = true;
                return script.getStatement('DO', script);
            }
            s.body = false;
            for (const k of pair.axes) {
                if (second) put(k, at(k) + mul(sub(other.last[k], self.last[k]), pair.rest));
                else {
                    put(k, sub(s.delta[k], mul(self.last[k], pair.rest)));
                    pair.origin[k] = sub(at(k), pair.origin[k]);
                }
            }
            if (pair.time < self.limit) return script;
            running.delete(script);
            return script.callReturn();
        };
        const contactStep = (sprite, script, conf, state) => {
            const { pair, self, other, second } = state.plan;
            const calc = (op, a, b) => frameCalc(sprite, script, op, a, b);
            const add = (a, b) => calc('PLUS', a, b);
            const sub = (a, b) => calc('MINUS', a, b);
            const mul = (a, b) => calc('MULTI', a, b);
            const read = (axis) => readPose(sprite, axis);
            const move = (axis, x) => sprite[setters[axis]](x);
            if (state.body) {
                for (const k of pair.axes) {
                    if (other.speed[k]) move(k, read(k) - other.speed[k]);
                }
                state.left -= 1;
            } else {
                const t = self.time || 0;
                const delta = Math.min(
                    8,
                    stateValue(conf),
                    Number.isFinite(self.limit) ? sub(self.limit, t) : 8,
                );
                const end = add(t, delta);
                state.next = end;
                state.left = Math.ceil(end) - Math.ceil(t);
                const gap = sub(other.time || 0, t);
                for (const k of pair.axes) {
                    state.delta[k] = self.speed[k] ? add(read(k), mul(self.speed[k], delta)) : read(k);
                    if (state.left <= 0) continue;
                    const bias = add(
                        mul(sub(self.speed[k], other.speed[k]), sub(Math.ceil(t), t)),
                        mul(other.speed[k], second ? sub(gap, 1) : gap),
                    );
                    move(k, read(k) + bias);
                }
            }
            if (state.left > 0) {
                state.body = true;
                return script.getStatement('DO', script);
            }
            state.body = false;
            for (const k of pair.axes) move(k, state.delta[k]);
            self.time = state.next;
            if (self.time < self.limit) return script;
            running.delete(script);
            return script.callReturn();
        };
        return (sprite, script, conf, fallback) => {
            let s = running.get(script);
            if (!s) {
                const block = script.block;
                if (!effects.has(block)) {
                    const node = block?.toJSON?.(false);
                    const effect = node && analyze(node, conf);
                    if (effect && sprite.isClone && conf.nativeBlock === 'repeat_basic') {
                        effect.lifetime = parse(sprite.parent.script.toJSON()).some(
                            (t) => cloneLifetime(t)?.id === node.id,
                        );
                    }
                    effects.set(block, effect);
                }
                const effect = effects.get(block);
                if (!effect) return fallback(sprite, script, conf, script.executor);
                const finite = conf.nativeBlock === 'repeat_basic';
                const count = finite ? script.getNumberValue('VALUE', script) : -1;
                if (finite && count < 0) throw new Error(globalThis.Lang?.Blocks?.FLOW_repeat_basic_errorMsg);
                const arm = effect.waitAxes && runtime?.pendingSignals?.get(script.executor);
                s = {
                    axes: arm ? effect.waitAxes : effect.axes,
                    arm,
                    controlMotion: effect.controlMotion,
                    remaining: Math.floor(count),
                    balance: 0,
                    delta: {},
                    lifetime: effect.lifetime,
                    plan: findPair(sprite, block, effect),
                    barrier: effect.barrier,
                    body: false,
                };
                running.set(script, s);
            }
            if (!s.body && s.plan && !stateValue(conf)) return script;
            if (s.plan?.pair.variable) return variableStep(sprite, script, conf, s);
            if (s.plan) return contactStep(sprite, script, conf, s);
            const calc = (op, a, b) => frameCalc(sprite, script, op, a, b);
            const apply = (amount) => {
                for (const axis of s.axes) {
                    const part = calc('MULTI', s.delta[axis], amount);
                    sprite[setters[axis]](calc('PLUS', readPose(sprite, axis), part));
                }
            };
            if (s.body) {
                s.restore?.();
                if (s.arm) s.arm.capture = null;
                s.body = false;
                s.balance = calc('MINUS', s.balance, 1);
                if (s.balance < 0 && s.axes.size) {
                    for (const axis of s.axes) {
                        s.delta[axis] = calc('MINUS', readPose(sprite, axis), s.delta[axis]);
                    }
                }
            } else {
                const dt = Math.min(8, stateValue(conf));
                if (!dt && s.remaining !== 0 && s.balance <= 0) return script;
                if (s.balance < 0 && s.axes.size) apply(-s.balance);
                s.balance = calc('PLUS', s.balance, dt);
            }
            if (s.barrier && s.balance > 0 && !stateValue(conf)) s.balance = 0;
            if (s.balance < 0 && s.axes.size) apply(s.balance);
            if (
                (s.leaving && s.balance >= 0) ||
                (s.remaining === 0 && (s.lifetime ? s.balance > 0 : s.balance >= 0)) ||
                (s.balance > 0 && !repeatConditionAllows(script, conf))
            ) {
                running.delete(script);
                return script.callReturn();
            }
            if (s.balance <= 0) return script;
            if (s.balance < 1) {
                for (const axis of s.axes) s.delta[axis] = readPose(sprite, axis);
                if (s.arm && s.axes.size)
                    s.arm.capture = () => {
                        for (const k of s.axes) s.delta[k] = readPose(sprite, k);
                    };
            }
            if (s.remaining > 0) s.remaining -= 1;
            s.body = true;
            if (s.controlMotion) {
                s.resume = script.getStatement('DO', script);
                beginControl(script, s);
                return s.resume;
            }

            return script.getStatement('DO', script);
        };
    }

    Object.defineProperty(globalThis, key, {
        value: Object.freeze({
            contract,
            handles,
            roles,
            identity,
            recover,
            identify,
            restoreBody,
            openBoard,
            create,
            stripSignals,
            storedChoice,
            recoveryChoices,
            analysis: Object.freeze({
                cloneLifetime,
                slot,
                literal,
                pairKey,
                parse,
                signalTime,
                signalPlan,
                usesCurrentSpeed,
                contactPlans,
                inspect,
                liveProject,
                liveSignalPlan,
            }),
            attach(adapter) {
                runtime ??= adapter;
            },
            live,
            get connectSignals() {
                return runtime?.connectSignals;
            },
            get installStored() {
                return runtime?.installStored;
            },
        }),
    });
})();
