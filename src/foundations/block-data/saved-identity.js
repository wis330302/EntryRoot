'use strict';

(() => {
    const CONTRACT = 'entryroot.block-data.saved-identity/1';
    const KEY = Symbol.for(CONTRACT);
    if (typeof window !== 'undefined' && globalThis[KEY]?.contract === CONTRACT) return;
    const JSON_ = globalThis[Symbol.for('entryroot.artifact-compiler/1')]?.ownJSON ?? globalThis.JSON;

    const STATE_LIST = 'erstate';
    const INFO_LIST = 'erinfo';
    const RESULT_LIST = 'erret';
    const INFO_VERSION = 3;

    const opCodec = (id, decode) => {
        const param = `stringParam_${id}`;
        const one = decode
            ? (s) =>
                  s[0] === '^'
                      ? param + s.slice(1)
                      : s[0] === '~'
                        ? id + s.slice(1)
                        : s[0] === '!'
                          ? s.slice(1)
                          : s
            : (s) =>
                  s.startsWith(param)
                      ? '^' + s.slice(param.length)
                      : s.startsWith(id)
                        ? '~' + s.slice(id.length)
                        : /^[~^!]/.test(s)
                          ? '!' + s
                          : s;
        const walk = (v) =>
            typeof v === 'string'
                ? one(v)
                : Array.isArray(v)
                  ? v.map(walk)
                  : v && typeof v === 'object'
                    ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, walk(x)]))
                    : v;
        return (op) => {
            const { id: own, ...rest } = op;
            return { id: own, ...walk(rest) };
        };
    };
    const PACK_NAME = 'EntryRoot 상태';
    const MSG_TYPES = new Set(['when_message_cast', 'message_cast', 'message_cast_wait']);
    const LIST_MAX = 5000;
    const BUNDLE_NAME = /· 상태 묶음\d*$/;
    const WORKER_ID = /^ers0g([0-9a-f]{24})([0-9a-f]{24})([0-9a-z]{4})$/;

    const BASE_ID = /^ers0[0-9a-z]{20,}/;

    const planIdOf = (id) => {
        const m = WORKER_ID.exec(String(id));
        if (m) return `ers0${m[1]}${m[3]}`;
        const b = /^ers0([0-9a-f]{24})(?:[0-9a-f]{24})?([0-9a-z]{4})$/.exec(String(id));
        return b ? `ers0${b[1]}${b[2]}` : null;
    };

    const pagePlanModelOf = () => {
        let index = null;
        return (id) => {
            if (!index) {
                index = new Map();
                const menu = globalThis.Entry?.getMainWS?.()?.getBlockMenu?.();
                const plans = [...(menu?.__entryRootPendingPackages?.values?.() || [])]
                    .map((s) => s?.plan)
                    .concat(menu?.__entryRootPresentationArchivePlans || []);
                for (const plan of plans)
                    for (const m of plan?.functions || []) if (!index.has(m.id)) index.set(m.id, m);
            }
            return id ? (index.get(id) ?? null) : null;
        };
    };

    const newId = (prefix, n, type, inputs) => {
        const width = inputs.toString(36);
        return `${prefix}${type === 'value' ? 'v' : 'n'}0${width.length}${width}${n.toString(36)}`;
    };

    const ENGINE_COST = Object.freeze({ local: 0.75, level: 4, op: 1.6, receiver: 1.6 });
    const ENGINE_BUDGET = 1150;
    const ENGINE_SCAN_LIMIT = 8192;
    const ENGINE_HEAT = Object.freeze({ loop: 4, branch: 0.25, floor: 0.3 });

    const BLOCK_BUDGET = 1000;

    const PROFILE_MIN_COVER = 0.2;

    const isBlock = (v) => v && typeof v === 'object' && !Array.isArray(v) && typeof v.type === 'string';
    const LOCAL_BLOCKS = new Set(['get_func_variable', 'set_func_variable', 'change_func_variable']);

    const mapTree = (value, fn) => {
        if (Array.isArray(value)) {
            let out = null;
            for (let i = 0; i < value.length; i++) {
                const r = mapTree(value[i], fn);
                if (r !== value[i]) {
                    out ??= value.slice();
                    out[i] = r;
                }
            }
            return out ?? value;
        }
        if (!value || typeof value !== 'object') return value;
        if (isBlock(value)) {
            const r = fn(value);
            if (r !== undefined) return r;
        }
        const params = value.params === undefined ? undefined : mapTree(value.params, fn);
        const statements = value.statements === undefined ? undefined : mapTree(value.statements, fn);
        if (params === value.params && statements === value.statements) return value;
        const out = { ...value };
        if (value.params !== undefined) out.params = params;
        if (value.statements !== undefined) out.statements = statements;
        return out;
    };
    const walk = (value, fn) => {
        mapTree(value, (b) => {
            fn(b);
            return undefined;
        });
    };
    const parse = (text) => JSON_.parse(text);
    const stringify = (value) => JSON_.stringify(value);

    let trees = null;
    const tree = (text) => {
        if (!trees) return parse(text);
        let t = trees.get(text);
        if (t === undefined) {
            t = parse(text);
            trees.set(text, t);
        }
        return t;
    };
    const withTrees =
        (fn) =>
        (...args) => {
            trees = new Map();
            try {
                return fn(...args);
            } finally {
                trees = null;
            }
        };
    const contentOf = (f) => tree(f.content);

    const reF = (f, pass) => {
        const t = tree(f.content);
        const r = pass(t);
        return r === t ? f : { ...f, content: stringify(r) };
    };
    const reO = (o, pass) => {
        const t = tree(o.script);
        const r = pass(t);
        if (r !== t) o.script = stringify(r);
    };
    // 함수 식별자를 바꿀 때 그 함수를 호출하는 블록도 함께 바꾼다.
    const renameCalls = (ids, from, to) => {
        if (!ids.size) return (t) => t;
        const visit = (t) =>
            mapTree(t, (b) => {
                if (from && b.type.startsWith(`stringParam_${from}p`)) {
                    return { ...b, type: b.type.replace(`stringParam_${from}p`, `stringParam_${to}p`) };
                }
                if (from && LOCAL_BLOCKS.has(b.type) && String(b.params[0]).startsWith(`${from}_`)) {
                    return {
                        ...b,
                        params: [to + b.params[0].slice(from.length), ...visit(b.params.slice(1))],
                    };
                }
                const id = b.type.startsWith('func_') && ids.get(b.type.slice(5));
                if (!id) return undefined;
                return { ...b, type: `func_${id}`, params: visit(b.params) };
            });
        return visit;
    };

    const renameFunctions = (items, ids, visit) =>
        items.map((f) => {
            const id = ids.get(f.id);
            if (!id) return reF(f, visit);
            const localVariables = f.localVariables.map((v) => ({ ...v, id: id + v.id.slice(f.id.length) }));
            return { ...reF(f, renameCalls(ids, f.id, id)), id, localVariables };
        });
    const fieldInputs = (root) => {
        const ids = [];
        for (let f = root?.params?.[0]; f; f = f.params?.[1])
            if (f.type === 'function_field_string') ids.push(f.params[0].type);
        return ids;
    };

    const plainFields = (root) => {
        for (let f = root?.params?.[0]; f; f = f.params?.[1])
            if (f.type !== 'function_field_string' && f.type !== 'function_field_label') return false;
        return true;
    };

    const blockIds = (tree) => {
        const out = [];
        walk(tree, (b) => {
            out.push(b.id);
        });
        return out;
    };

    const shortMember = (rep, m, i) => {
        const o = m.o;
        if (!o.ids) return m;
        if (!i) return { ...m, o: { ...o, ids: undefined } };
        if (!/^eri[nv][0-9a-z]{3,}$/.test(rep) || !/^ers0[0-9a-f]{48}[0-9a-z]{4}$/.test(o.id)) return m;
        const prefix = `${o.id}b`,
            stem = `zm${rep}_${i.toString(36)}_`;
        if (o.ids.some((id) => typeof id !== 'string' || id.startsWith(stem))) return m;
        let saved = 0;
        const ids = o.ids.map((id) => {
            if (!id.startsWith(prefix)) return id;
            saved += prefix.length - stem.length;
            return stem + id.slice(prefix.length);
        });
        return saved > stem.length + 12 ? { ...m, o: { ...o, ids, stem } } : m;
    };
    const memberIds = (o) => {
        if (!/^zmeri[nv][0-9a-z]{3,}_[0-9a-z]+_$/.test(o.stem) || !/^ers0[0-9a-f]{48}[0-9a-z]{4}$/.test(o.id))
            return o.ids;
        return o.ids.map((id) =>
            typeof id === 'string' && id.startsWith(o.stem) ? o.id + 'b' + id.slice(o.stem.length) : id,
        );
    };
    const withIds = (tree, ids) => {
        let i = 0;
        const go = (v) => {
            if (Array.isArray(v)) return v.map(go);
            if (!isBlock(v)) return v;
            const out = { ...v, id: ids[i++] };
            if (v.params !== undefined) out.params = go(v.params);
            if (v.statements !== undefined) out.statements = go(v.statements);
            return out;
        };
        const result = go(tree);
        return i === ids.length ? result : null;
    };
    const callArgs = (block, type) => (type === 'value' ? block.params.slice() : block.params.slice(0, -1));
    const constNumber = (b) =>
        b && (b.type === 'text' || b.type === 'number') && /^\d+$/.test(String(b.params?.[0]))
            ? Number(b.params[0])
            : null;
    const isServiceThread = (t) =>
        t[0]?.type === 'when_message_cast' && /^ers0m/.test(String(t[0].params?.[1] || ''));

    const withoutShortcut = (t) =>
        Array.isArray(t) &&
        ['_if', 'if_else'].includes(t[1]?.type) &&
        String(t[1]?.id || '').startsWith('ershc')
            ? [t[0], ...t.slice(2)]
            : t;

    const isSleepingThread = (t) =>
        t?.length === 2 &&
        t[0]?.type === 'when_scene_start' &&
        t[1]?.type === '_if' &&
        t[1].params?.[0]?.type === 'boolean_not' &&
        t[1].params[0].params?.[1]?.type === 'True' &&
        Array.isArray(t[1].statements?.[0]) &&
        t[1].statements[0].length > 0 &&
        t[1].statements[0].every((b) => /^func_ers0/.test(String(b?.type)));
    const isSystemObject = (id) => /^ers0o/.test(String(id));

    const ENTITY_FREE = new Set(
        (
            'False True _if angle boolean_and_or boolean_basic_operator boolean_not calc_basic calc_operation calc_rand ' +
            'change_hex_to_rgb change_rgb_to_hex change_string_case char_at check_object_property check_variable_by_name choose_project_timer_action ' +
            'combine_something continue_repeat coordinate_mouse count_match_string function_create function_create_value function_field_boolean ' +
            'function_field_label function_field_string function_name function_param_boolean function_param_string get_boolean_value get_date ' +
            'get_func_variable get_nickname get_project_timer_value get_user_name if_else index_of_string is_boost_mode is_clicked ' +
            'is_current_device_type is_press_some_key is_touch_supported is_type length_of_string message_cast message_cast_wait ' +
            'mouse_click_cancled mouse_clicked negative_number number positive_number quotient_and_mod repeat_basic repeat_inf repeat_while_true ' +
            'replace_string restart_project reverse_of_string set_func_variable start_neighbor_scene start_scene stop_repeat substring text ' +
            'wait_second wait_until_true when_message_cast when_run_button_click when_scene_start ' +
            'get_variable change_variable set_variable value_of_index_from_list add_value_to_list remove_value_from_list insert_value_to_list ' +
            'change_value_list_index length_of_list is_included_in_list'
        ).split(' '),
    );

    const PLACE_FREE = new Set([
        ...ENTITY_FREE,
        ...(
            'add_effect_amount change_effect_amount change_object_index change_scale_size change_to_next_shape ' +
            'change_to_some_shape direction_absolute direction_relative erase_all_effects flip_x flip_y get_pictures get_sounds hide locate_x locate_xy locate_y ' +
            'move_x move_y play_bgm rotate_absolute rotate_relative set_scale_size sound_from_to sound_silent_all sound_something_wait_with_block ' +
            'sound_something_with_block sound_volume_change sound_volume_set stop_bgm stop_object when_some_key_pressed'
        ).split(' '),
    ]);
    const SELF_STILL = new Set(['rotation', 'direction', 'picture_index', 'picture_name']);
    const readsOwnPlace = (b) =>
        b.type === 'coordinate_object'
            ? b.params?.[1] === 'self' && !SELF_STILL.has(b.params?.[3])
            : !(PLACE_FREE.has(b.type) || /^(func_|stringParam_|booleanParam_)/.test(b.type));
    const CELL_WRITES = new Set(['change_value_list_index', 'set_variable', 'change_variable']);

    const SYNC_BLOCKS = new Set(
        (
            'False True boolean_and_or boolean_basic_operator boolean_not calc_basic calc_operation function_create function_create_value ' +
            'function_field_label function_field_string get_func_variable is_included_in_list length_of_list locate_xy number set_func_variable set_scale_size text'
        ).split(' '),
    );
    const cellOf = (b) => {
        if (b.type === 'value_of_index_from_list')
            return `${b.params?.[1]}#${constNumber(b.params?.[3]) ?? '?'}`;
        if (b.type === 'change_value_list_index')
            return `${b.params?.[0]}#${constNumber(b.params?.[1]) ?? '?'}`;
        return b.type === 'get_variable' || b.type === 'set_variable' || b.type === 'change_variable'
            ? String(b.params?.[0])
            : null;
    };
    const newFacts = () => ({
        calls: new Set(),
        reads: new Set(),
        writes: new Set(),
        names: new Set(),
        waits: new Set(),
        pinned: false,
    });

    const scanFacts = (tree, f, keyOf) => {
        const sameTick = new Set();
        walk(tree, (b) => {
            if (b.type.startsWith('func_')) f.calls.add(keyOf(b));
            const cell = cellOf(b);
            if (cell) (CELL_WRITES.has(b.type) ? f.writes : f.reads).add(cell);
            else if (b.type !== 'text' && b.type !== 'number')
                for (const v of b.params || []) if (typeof v === 'string') f.names.add(v);
            if (b.type === 'wait_until_true' && b.params?.[0]?.type === 'message_cast_wait')
                sameTick.add(b.params[0]);
            else if (b.type === 'message_cast_wait' && !sameTick.has(b)) f.waits.add(String(b.params?.[0]));
            if (readsOwnPlace(b)) f.pinned = true;
        });
        return f;
    };

    const LOOPS = new Set(['repeat_inf', 'repeat_basic', 'repeat_while_true']);
    const BRANCHES = new Set(['_if', 'if_else']);
    const callSitesIn = (tree, base, out, HEAT, outerLoopIsTick = false) => {
        let nodes = 0;
        const visit = (v, mult, top) => {
            if (Array.isArray(v)) {
                v.forEach((x) => visit(x, mult, top));
                return;
            }
            if (!isBlock(v)) return;
            nodes++;
            if (v.type.startsWith('func_')) out.push([v.type.slice(5), base * mult, v]);
            (v.params || []).forEach((x) => visit(x, mult, false));
            const inner = LOOPS.has(v.type)
                ? top && outerLoopIsTick
                    ? mult
                    : mult * HEAT.loop
                : BRANCHES.has(v.type)
                  ? mult * HEAT.branch
                  : mult;
            (v.statements || []).forEach((x) => visit(x, inner, false));
        };
        (Array.isArray(tree) ? tree : [tree]).forEach((x) => visit(x, 1, true));
        return nodes;
    };

    const argLiteral = (x) =>
        x === null || x === undefined
            ? 'N'
            : isBlock(x) && (x.type === 'text' || x.type === 'number') && typeof x.params?.[0] === 'string'
              ? `${x.type[0]}${x.params[0]}`
              : '?';

    const callKey = (b) => {
        const id = b.type.slice(5);
        if (!/^ers0g/.test(id)) return id;
        const n = constNumber(b.params?.[0]);
        return `${id}|${n === null ? '?' : n}`;
    };

    const summarizeScript = (id, threads, HEAT) => {
        const system = isSystemObject(id);
        const rows = new Set(),
            dyn = new Set(),
            other = new Set(),
            workers = new Set(),
            calls = new Set(),
            user = new Set(),
            clones = new Set();
        const cargs = new Set();
        const seeds = new Map(),
            hats = new Set();
        for (const t of threads) {
            const service = isServiceThread(t);
            const sleeping = isSleepingThread(t);

            const hat =
                t[0]?.type === 'when_message_cast'
                    ? `m:${t[0].params?.[1]}`
                    : t[0]?.type === 'when_clone_start'
                      ? 'c'
                      : 'o';
            const out = [];
            callSitesIn(
                t,
                sleeping ? 0 : service || system || t.some((b) => b?.type === 'repeat_inf') ? 1 : 0.02,
                out,
                HEAT,
                true,
            );
            for (const [, w, b] of out) {
                const k = callKey(b);
                const seed = seeds.get(k);
                if (seed) {
                    seed[1] += w;
                    seed[2]++;
                } else seeds.set(k, [k, w, 1]);
                if (!service && !system && !sleeping) user.add(k);
            }
            walk(t, (b) => {
                if (b.type.startsWith('func_')) {
                    calls.add(b.type.slice(5));
                    if (/^func_ers0g/.test(b.type)) workers.add(callKey(b));
                    if (BASE_ID.test(b.type.slice(5))) {
                        hats.add(`${b.type.slice(5)}|${hat}`);
                        cargs.add(`${callKey(b)}\u0001${JSON_.stringify((b.params || []).map(argLiteral))}`);
                    }
                }
                if (b.type === 'value_of_index_from_list' && typeof b.params?.[1] === 'string') {
                    const r = constNumber(b.params[3]);
                    if (r === null) dyn.add(b.params[1]);
                    else rows.add(`${b.params[1]}#${r}`);
                } else if (b.type === 'change_value_list_index' && typeof b.params?.[0] === 'string') {
                    const r = constNumber(b.params[1]);
                    if (r === null) dyn.add(b.params[0]);
                    else rows.add(`${b.params[0]}#${r}`);
                } else
                    for (const v of b.params || [])
                        if (typeof v === 'string' && v.startsWith('ers0')) other.add(`${v}|${b.type}`);
                if (b.type === 'create_clone') clones.add(String(b.params?.[0]));
            });
        }
        const sorted = (s) => [...s].sort();
        const sync = [];
        const others = newFacts();
        threads.forEach((t, i) => {
            const core = withoutShortcut(t);
            if (core.length === 2 && isServiceThread(core) && /^func_ers0/.test(core[1]?.type))
                sync.push([i, core[0].params[1], callKey(core[1])]);
            else scanFacts(t, others, callKey);
        });
        const rest = {
            calls: sorted(others.calls),
            reads: sorted(others.reads),
            writes: sorted(others.writes),
            names: sorted(others.names),
            waits: sorted(others.waits),
            pinned: others.pinned,
        };
        const sum = {
            id,
            system,
            rows: sorted(rows),
            dyn: sorted(dyn),
            other: sorted(other),
            workers: sorted(workers),
            calls: sorted(calls),
            user: sorted(user),
            clones: sorted(clones),
            hats: sorted(hats),
            seeds: [...seeds.values()].sort((a, b) => (a[0] < b[0] ? -1 : 1)),
        };
        sum.sig = JSON_.stringify(sum);

        sum.sync = sync;
        sum.rest = rest;

        sum.cargs = sorted(cargs);
        return sum;
    };

    const own = (input) => ({
        ...input,
        objects: input.objects.map((o) => ({ ...o })),
        functions: input.functions.map((f) => ({ ...f })),
        variables: input.variables.slice(),
        ...(Array.isArray(input.messages) ? { messages: input.messages.slice() } : {}),
    });

    const create = ({ specializeOwner, outline, schemas }) => {
        let serial = 0;
        const nid = () => `zs_${(serial++).toString(36)}`;

        const block = (type, params, statements = [], id = nid(), x = 0, y = 0) => ({
            id,
            x,
            y,
            type,
            params,
            statements,
            movable: null,
            deletable: 1,
            emphasized: false,
            readOnly: null,
            copyable: true,
            assemble: true,
            extensions: [],
        });
        const text = (v) => block('text', [String(v)]);
        const makeCall = (id, type, args, keepId) =>
            block(`func_${id}`, type === 'value' ? args : [...args, null], [], keepId || nid());
        const PARAM = (fid, k) => block(`stringParam_${fid}p${k.toString(36)}`, []);

        const HMARK = /^@@H:([^+]+)(?:\+(\d+))?$/;
        let markers = new Set();
        const getHandle = (objId) => {
            const b = block('number', [`@@H:${objId}`]);
            markers.add(b.id);
            return b;
        };

        const SHAPE = {
            x: 0,
            y: 0,
            movable: null,
            deletable: 1,
            emphasized: false,
            readOnly: null,
            copyable: true,
            assemble: true,
        };
        const extraOf = (b) => {
            const out = {};
            for (const [k, v] of Object.entries(b)) {
                if (k === 'id' || k === 'type' || k === 'params' || k === 'statements') continue;
                if (k === 'extensions' && Array.isArray(v) && !v.length) continue;
                if (Object.hasOwn(SHAPE, k) && SHAPE[k] === v) continue;
                out[k] = v;
            }
            return Object.keys(out).length ? out : 0;
        };
        const packFields = (field) => {
            const out = [];
            for (let x = field; x; x = x.params?.[1]) {
                out.push(
                    x.type === 'function_field_label'
                        ? ['l', x.params[0], x.id, 0, extraOf(x)]
                        : ['s', x.params[0].type, x.id, x.params[0].id, extraOf(x), extraOf(x.params[0])],
                );
            }
            return out;
        };
        const unpackFields = (list) =>
            list.reduceRight(
                (next, [k, a, id, pid, extra, pextra]) =>
                    k === 'l'
                        ? { ...block('function_field_label', [a, next], [], id), ...(extra || {}) }
                        : {
                              ...block(
                                  'function_field_string',
                                  [{ ...block(a, [], [], pid), ...(pextra || {}) }, next],
                                  [],
                                  id,
                              ),
                              ...(extra || {}),
                          },
                null,
            );
        const SCHEMAS = schemas;

        const summaryMemo = new Map();
        const objectMemo = new Map();
        let planCache = null;
        const heatOf = (options) => ({
            loop: options.heatLoop ?? ENGINE_HEAT.loop,
            branch: options.heatBranch ?? ENGINE_HEAT.branch,
            floor: options.heatFloor ?? ENGINE_HEAT.floor,
        });
        const summaryOf = (o, HEAT) => {
            const hk = `${HEAT.loop}|${HEAT.branch}`;
            const memo = summaryMemo.get(o.id);
            if (memo && memo.script === o.script && memo.hk === hk) return memo.sum;
            const sum = summarizeScript(o.id, tree(o.script), HEAT);
            summaryMemo.set(o.id, { script: o.script, hk, sum });
            return sum;
        };

        const planKeyOf = (input, sums, options) => ({
            fns: input.functions.map((f) => [
                f.id,
                f.type,
                f.useLocalVariables,
                stringify(f.localVariables),
                f.content,
            ]),
            vars: stringify(
                input.variables.map((v) => [
                    v.id,
                    v.name,
                    v.variableType,
                    v.object ?? null,
                    (v.array || []).length,
                    Boolean(v.visible),
                    Boolean(v.isCloud),
                    Boolean(v.isRealTime),
                ]),
            ),
            objs: stringify(sums.map((s, i) => [s.id, s.sig, input.objects[i].name])),
            msgs: stringify((input.messages || []).map((m) => [m.id, m.name])),
            opts: stringify(options),
        });
        const sameKey = (a, b) =>
            a.vars === b.vars &&
            a.objs === b.objs &&
            a.msgs === b.msgs &&
            a.opts === b.opts &&
            a.fns.length === b.fns.length &&
            a.fns.every((x, i) => x.every((v, j) => v === b.fns[i][j]));

        const SYS_HEADS = new Set(['when_run_button_click', 'when_scene_start']);
        const selfBound = (b) =>
            !(
                ENTITY_FREE.has(b.type) ||
                /^(func_|stringParam_|booleanParam_)/.test(b.type) ||
                (b.type === 'coordinate_object' && !(b.params || []).includes('self'))
            );
        const SYS_ID = /"(ers0o[0-9a-z]+)"/g;
        const SYS_NAME = 'EntryRoot 시스템';
        const sysFnMemo = new WeakMap();
        const mergeSystems = (input, objects, plan) => {
            const sysAt = input.objects.flatMap((o, i) => (isSystemObject(o.id) ? [i] : []));
            if (sysAt.length < 2) return { objects, sys: [] };
            let fx = sysFnMemo.get(plan);
            if (!fx) {
                const direct = new Map();
                const calls = new Map();
                const refs = new Set();
                for (const f of input.functions) {
                    let self = false;
                    const cs = new Set();
                    walk(contentOf(f), (b) => {
                        if (selfBound(b)) self = true;
                        if (b.type.startsWith('func_')) cs.add(b.type.slice(5));
                    });
                    direct.set(f.id, self);
                    calls.set(f.id, cs);
                    for (const m of String(f.content).matchAll(SYS_ID)) refs.add(m[1]);
                }
                fx = { direct, calls, refs };
                sysFnMemo.set(plan, fx);
            }
            const referenced = new Set(fx.refs);
            for (const o of input.objects)
                for (const m of String(o.script).matchAll(SYS_ID)) if (m[1] !== o.id) referenced.add(m[1]);
            const owned = new Set(input.variables.map((v) => v.object).filter(Boolean));
            const mergeable = (o) => {
                if (!isSystemObject(o.id) || referenced.has(o.id) || owned.has(o.id)) return false;
                const threads = tree(o.script);
                if (!threads.every((t) => SYS_HEADS.has(t?.[0]?.type))) return false;
                let self = false;
                const todo = [];
                walk(threads, (b) => {
                    if (selfBound(b)) self = true;
                    if (b.type.startsWith('func_')) todo.push(b.type.slice(5));
                });
                for (const seen = new Set(); !self && todo.length;) {
                    const id = todo.pop();
                    if (seen.has(id)) continue;
                    seen.add(id);
                    if (fx.direct.get(id)) self = true;
                    for (const c of fx.calls.get(id) || []) todo.push(c);
                }
                return !self;
            };

            const byScene = new Map();
            input.objects.forEach((o, i) => {
                const k = o.scene ?? '';
                if (!byScene.has(k)) byScene.set(k, []);
                byScene.get(k).push(i);
            });
            const runs = [];
            for (const idx of byScene.values()) {
                let run = [];
                for (const i of idx) {
                    if (mergeable(input.objects[i])) {
                        run.push(i);
                        continue;
                    }
                    if (run.length > 1) runs.push(run);
                    run = [];
                }
                if (run.length > 1) runs.push(run);
            }
            if (!runs.length) return { objects, sys: [] };
            const out = objects.slice();
            const drop = new Set();
            const sys = [];
            const named = new Map();
            for (const run of runs) {
                const parts = run.map((i) => {
                    const { script, ...rest } = objects[i];
                    return { at: i, n: tree(script).length, o: rest };
                });
                const k = objects[run[0]].scene ?? '';
                const nth = (named.get(k) || 0) + 1;
                named.set(k, nth);
                const name = nth === 1 ? SYS_NAME : `${SYS_NAME} ${nth}`;
                out[run[0]] = {
                    ...objects[run[0]],
                    name,
                    script: stringify(run.flatMap((i) => tree(objects[i].script))),
                };
                run.slice(1).forEach((i) => drop.add(i));
                sys.push({ id: objects[run[0]].id, name, parts });
            }
            const kept = out.filter((_, i) => !drop.has(i));

            return { objects: kept, sys, seq: kept.map((o) => o.id) };
        };

        const castOf = (b) =>
            b?.type === 'message_cast_wait' && typeof b.params?.[0] === 'string'
                ? b.params[0]
                : b?.type === 'wait_until_true' &&
                    b.params?.[0]?.type === 'message_cast_wait' &&
                    typeof b.params[0].params?.[0] === 'string'
                  ? b.params[0].params[0]
                  : null;
        const withCast = (b, sig) =>
            b.type === 'message_cast_wait'
                ? { ...b, params: [sig, ...b.params.slice(1)] }
                : {
                      ...b,
                      params: [
                          { ...b.params[0], params: [sig, ...b.params[0].params.slice(1)] },
                          ...b.params.slice(1),
                      ],
                  };
        const isCast = (b) => b.type === 'message_cast' || b.type === 'message_cast_wait';
        const signalMemo = new Map();
        const funcCastMemo = new WeakMap();
        const signalSummary = (o) => {
            const memo = signalMemo.get(o.id);
            if (memo && memo.script === o.script) return memo.sum;
            const sum = { sends: [], loose: new Set(), handlers: new Map() };
            if (String(o.script).includes('"ers0m')) {
                const scan = (list, i, head, cond, tail = false, root = false) => {
                    for (const b of list) {
                        if (!isBlock(b)) continue;
                        const sig = castOf(b);

                        if (sig && b.type === 'wait_until_true' && (!tail || b !== list.at(-1)))
                            sum.loose.add(sig);
                        else if (sig) sum.sends.push([i, sig, head, cond]);
                        else if (isCast(b)) sum.loose.add(String(b.params?.[0]));
                        walk(sig ? b.params.slice(1) : b.params || [], (x) => {
                            if (isCast(x)) sum.loose.add(String(x.params?.[0]));
                        });
                        const inner = cond || b.type === '_if' || b.type === 'if_else';
                        const atEnd = root && b === list.at(-1) && b.type === 'repeat_inf';
                        for (const s of b.statements || [])
                            if (Array.isArray(s)) scan(s, i, head, inner, atEnd);
                    }
                };
                tree(o.script).forEach((t, i) => {
                    const head = t?.[0];
                    if (head?.type === 'when_message_cast' && typeof head.params?.[1] === 'string')
                        sum.handlers.set(head.params[1], (sum.handlers.get(head.params[1]) || 0) + 1);
                    if (Array.isArray(t)) scan(t, i, head?.type, false, false, true);
                });
            }
            signalMemo.set(o.id, { script: o.script, sum });
            return sum;
        };
        const mergeSignals = (objects, functions, messages, variables, plan) => {
            const none = { objects, messages, variables, ph: [] };
            const table = variables.find((v) => v.id === STATE_LIST);
            if (!table) return none;
            let funcCasts = funcCastMemo.get(plan);
            if (!funcCasts) {
                funcCasts = new Set();
                for (const f of functions)
                    walk(contentOf(f), (b) => {
                        if (isCast(b)) funcCasts.add(String(b.params?.[0]));
                    });
                funcCastMemo.set(plan, funcCasts);
            }
            const sums = new Map(objects.map((o) => [o.id, signalSummary(o)]));
            const live = new Set(objects.map((o) => o.id));
            for (const id of [...signalMemo.keys()]) if (!live.has(id)) signalMemo.delete(id);
            const senders = new Map();
            const loose = new Set(funcCasts);
            for (const [id, s] of sums) {
                for (const [, sig] of s.sends) {
                    if (!senders.has(sig)) senders.set(sig, new Set());
                    senders.get(sig).add(id);
                }
                s.loose.forEach((x) => loose.add(x));
            }
            const groups = [];
            for (const o of objects) {
                if (!isSystemObject(o.id)) continue;
                const s = sums.get(o.id);
                const ok = (sig) =>
                    /^ers0m/.test(sig) &&
                    !loose.has(sig) &&
                    senders.get(sig).size === 1 &&
                    [...sums.values()].every((x) => (x.handlers.get(sig) || 0) <= 1);

                const threadsOf = new Map();
                const headOf = new Map();
                const always = new Set();
                for (const [i, sig, head, cond] of s.sends) {
                    if (!ok(sig)) continue;
                    if (!threadsOf.has(sig)) threadsOf.set(sig, new Set());
                    threadsOf.get(sig).add(i);
                    headOf.set(i, head);
                    if (!cond) always.add(sig);
                }
                const receivers = (sig) =>
                    new Set([...sums].filter(([, x]) => x.handlers.has(sig)).map(([id]) => id));

                const split = (sigs) => {
                    const u = sigs.filter((sig) => always.has(sig)),
                        c = sigs.filter((sig) => !always.has(sig));
                    if (!u.length || !c.length) return [sigs];
                    const late = new Set(c.flatMap((sig) => [...receivers(sig)]));
                    return u.every((sig) => {
                        const r = receivers(sig);
                        return [...late].every((id) => r.has(id));
                    })
                        ? [sigs]
                        : [u, c];
                };
                const bySet = new Map();
                for (const [sig, set] of threadsOf) {
                    const key = [...set].sort((a, b) => a - b).join(',');
                    if (!bySet.has(key))
                        bySet.set(key, { sigs: [], heads: [...set].map((i) => headOf.get(i)) });
                    bySet.get(key).sigs.push(sig);
                }

                for (const { sigs: all, heads } of bySet.values()) {
                    if (
                        heads.some((h) => !SYS_HEADS.has(h)) ||
                        heads.filter((h) => h === 'when_run_button_click').length > 1 ||
                        heads.filter((h) => h === 'when_scene_start').length > 1
                    )
                        continue;
                    for (const sigs of split(all)) if (sigs.length >= 2) groups.push({ sender: o.id, sigs });
                }
            }
            if (!groups.length || table.array.length + groups.length > LIST_MAX) return none;
            const ph = [];
            const out = objects.slice();
            let msgs = (messages || []).slice();
            groups.forEach((g, gi) => {
                const cell = table.array.length + gi + 1;
                const phaseRead = () =>
                    block('value_of_index_from_list', [
                        null,
                        STATE_LIST,
                        null,
                        block('number', [String(cell)]),
                        null,
                    ]);

                const insert = (list) => {
                    let res = null;
                    list.forEach((b, i) => {
                        let nb = b;
                        if (isBlock(b) && b.statements?.length) {
                            const st = b.statements.map((x) => (Array.isArray(x) ? insert(x) : x));
                            if (st.some((x, k) => x !== b.statements[k])) nb = { ...b, statements: st };
                        }
                        const k = isBlock(nb) ? g.sigs.indexOf(castOf(nb)) : -1;
                        if (k >= 0) {
                            res ??= list.slice(0, i);
                            res.push(
                                block('change_value_list_index', [
                                    STATE_LIST,
                                    block('number', [String(cell)]),
                                    block('number', [String(k)]),
                                    null,
                                ]),
                                withCast(nb, g.sigs[0]),
                            );
                        } else if (res) res.push(nb);
                        else if (nb !== b) {
                            res = list.slice(0, i);
                            res.push(nb);
                        }
                    });
                    return res ?? list;
                };
                const at = out.findIndex((o) => o.id === g.sender);
                out[at] = {
                    ...out[at],
                    script: stringify(tree(out[at].script).map((t) => (Array.isArray(t) ? insert(t) : t))),
                };

                const heads = {};
                out.forEach((o, oi) => {
                    if (!g.sigs.some((sig) => sums.get(o.id).handlers.has(sig))) return;
                    const ts = tree(o.script);
                    const mine = ts.flatMap((t, i) =>
                        t?.[0]?.type === 'when_message_cast' && g.sigs.includes(t[0].params?.[1])
                            ? [[g.sigs.indexOf(t[0].params[1]), i, t]]
                            : [],
                    );

                    const ifs = [];
                    const ks = [];
                    for (let k = 0; k < g.sigs.length; k++) {
                        const body = mine.find((m) => m[0] === k)?.[2].slice(1) || [];
                        if (body.length) {
                            ifs.push(
                                block(
                                    '_if',
                                    [
                                        block('boolean_basic_operator', [
                                            phaseRead(),
                                            'EQUAL',
                                            block('number', [String(k)]),
                                        ]),
                                        null,
                                    ],
                                    [body],
                                ),
                            );
                            ks.push(k);
                        }
                    }
                    const first = mine[0][2][0];
                    const thread = [
                        { ...first, params: [first.params[0], g.sigs[0], ...first.params.slice(2)] },
                        ...ifs,
                    ];
                    const drop = new Set(mine.slice(1).map((m) => m[1]));
                    out[oi] = {
                        ...o,
                        script: stringify(
                            ts.flatMap((t, i) => (drop.has(i) ? [] : [i === mine[0][1] ? thread : t])),
                        ),
                    };

                    heads[o.id] = {
                        at: mine[0][1],
                        n: ts.length - drop.size,
                        h: mine.map(([k, i, t]) => [k, i, t[0]]),
                        ks,
                    };
                });
                const gone = g.sigs
                    .slice(1)
                    .map((sig) => [msgs.findIndex((m) => m.id === sig), msgs.find((m) => m.id === sig)])
                    .filter(([i]) => i >= 0);
                const goneIds = new Set(g.sigs.slice(1));
                msgs = msgs.filter((m) => !goneIds.has(m.id));

                const names = g.sigs.map((sig) =>
                    String((messages || []).find((m) => m.id === sig)?.name ?? ''),
                );
                const stems = names.map((nm) => nm.split(' · ')[0].trim());
                const stem =
                    stems.every((x) => x && x === stems[0]) && names.some((nm) => nm !== stems[0])
                        ? stems[0]
                        : null;
                let renamed = null;
                if (stem && !msgs.some((m) => m.id !== g.sigs[0] && m.name === stem)) {
                    msgs = msgs.map((m) =>
                        m.id === g.sigs[0] ? ((renamed = [m.name, stem]), { ...m, name: stem }) : m,
                    );
                }
                ph.push({
                    sigs: g.sigs,
                    cell,
                    sender: g.sender,
                    msgs: gone,
                    mseq: msgs.map((m) => m.id),
                    heads,
                    ...(renamed ? { name: renamed } : {}),
                });
            });

            const vars = variables.map((v) => {
                if (v.id === STATE_LIST)
                    return { ...v, array: [...v.array, ...groups.map(() => ({ data: '0' }))] };
                if (v.id === INFO_LIST)
                    return { ...v, array: [{ data: stringify({ ...parse(v.array[0].data), ph }) }] };
                return v;
            });

            return { objects: out, messages: messages ? msgs : messages, variables: vars, ph };
        };

        const planThreadDrops = (input, sums, { fnById, specialized, clonable, fnFacts }) => {
            const drops = new Map();
            const hidden = new Set(
                input.objects.filter((o) => o.entity?.visible === false).map((o) => String(o.id)),
            );
            const candidates = sums.flatMap((s) =>
                s.sync.map(([at, signal, key]) => ({ s, at, signal, key })),
            );
            if (!candidates.some((c) => hidden.has(String(c.s.id)))) return drops;
            const calleeOf = (key) => {
                const cut = key.lastIndexOf('|');
                if (cut < 0) return key;
                const id = `${key.slice(0, cut)}o${key.slice(cut + 1)}`;
                return specialized.has(id) ? id : key.slice(0, cut);
            };
            const factsOfFn = (id) => {
                if (!fnFacts.has(id))
                    fnFacts.set(
                        id,
                        fnById.has(id)
                            ? scanFacts(contentOf(fnById.get(id)), newFacts(), (b) => b.type.slice(5))
                            : null,
                    );
                return fnFacts.get(id);
            };
            const KINDS = ['reads', 'writes', 'names', 'waits'];
            const reach = (keys, into = newFacts()) => {
                const seen = new Set();
                const todo = [...keys].map(calleeOf);
                while (todo.length) {
                    const id = todo.pop();
                    if (seen.has(id)) continue;
                    seen.add(id);
                    const f = factsOfFn(id);
                    if (!f) {
                        into.pinned = true;
                        continue;
                    }
                    for (const k of KINDS) for (const x of f[k]) into[k].add(x);
                    if (f.pinned) into.pinned = true;
                    todo.push(...f.calls);
                }
                return into;
            };
            const outer = reach(sums.flatMap((s) => s.rest.calls));
            for (const s of sums) for (const k of KINDS) for (const x of s.rest[k]) outer[k].add(x);
            for (const c of candidates) c.facts = reach([c.key]);
            const owners = new Map(
                input.variables.filter((v) => v.object).map((v) => [String(v.id), String(v.object)]),
            );
            const vars = new Map(input.variables.map((v) => [String(v.id), v]));
            const listOf = (cell) => cell.split('#')[0];
            const seenBy = (facts, kind, cell) =>
                facts[kind].has(cell) ||
                facts[kind].has(`${listOf(cell)}#?`) ||
                facts.names.has(listOf(cell));
            const neverWritten = (cell) =>
                !seenBy(outer, 'writes', cell) && !candidates.some((d) => seenBy(d.facts, 'writes', cell));
            const readElsewhere = (c, cell) =>
                seenBy(outer, 'reads', cell) ||
                candidates.some((d) => d !== c && seenBy(d.facts, 'reads', cell));
            const cellData = (cell) => {
                const [list, row] = cell.split('#');
                const v = vars.get(list);
                return row === undefined ? v?.value : v?.array?.[Number(row) - 1]?.data;
            };

            const knownCondition = (cond, req) => {
                const op = cond?.params?.[1];
                if (cond?.type !== 'boolean_basic_operator' || (op !== 'EQUAL' && op !== 'NOT_EQUAL'))
                    return null;
                const cell = cellOf(cond.params[0]);
                const right = constNumber(cond.params[2]);
                if (!cell || CELL_WRITES.has(cond.params[0].type) || right === null || !neverWritten(cell))
                    return null;
                const data = cellData(cell);
                if (!/^\d+$/.test(String(data))) return null;
                req.push([cell, data]);
                return (Number(data) === right) === (op === 'EQUAL');
            };
            const staysLocal = (c, objectId) => {
                const req = [];
                const written = new Set();
                const seen = new Set();
                const visit = (v) => {
                    if (Array.isArray(v)) return v.every(visit);
                    if (!isBlock(v)) return true;
                    if (v.type === '_if' || v.type === 'if_else') {
                        const k = knownCondition(v.params?.[0], req);
                        const [yes = [], no = []] = v.statements || [];
                        return visit(v.params) && (k === false || visit(yes)) && (k === true || visit(no));
                    }
                    const cell = cellOf(v);
                    if (cell && CELL_WRITES.has(v.type)) {
                        if (owners.get(listOf(cell)) !== objectId || cell.endsWith('#?')) return false;
                        written.add(cell);
                    } else if (v.type.startsWith('func_')) {
                        const id = v.type.slice(5);
                        if (!fnById.has(id)) return false;
                        if (!seen.has(id)) {
                            seen.add(id);
                            if (!visit(contentOf(fnById.get(id)))) return false;
                        }
                    } else if (
                        !cell &&
                        !SYNC_BLOCKS.has(v.type) &&
                        !/^(stringParam_|booleanParam_)/.test(v.type) &&
                        !(
                            v.type === 'coordinate_object' &&
                            (v.params?.[1] === 'self' || v.params?.[1] === objectId)
                        )
                    )
                        return false;
                    return visit(v.params) && visit(v.statements || []);
                };
                const start = fnById.get(calleeOf(c.key));
                if (!start || !visit(contentOf(start))) return null;
                return [...written].some((cell) => readElsewhere(c, cell)) ? null : req;
            };
            for (const c of candidates) {
                const id = String(c.s.id);
                if (
                    !hidden.has(id) ||
                    clonable.has(id) ||
                    outer.waits.has(c.signal) ||
                    candidates.some((d) => d.facts.waits.has(c.signal))
                )
                    continue;
                if (outer.names.has(id) || candidates.some((d) => d !== c && d.facts.names.has(id))) continue;
                if (
                    c.s.rest.pinned ||
                    reach(c.s.rest.calls).pinned ||
                    candidates.some((d) => d !== c && d.s === c.s && d.facts.pinned)
                )
                    continue;
                const req = staysLocal(c, id);
                if (!req) continue;
                if (!drops.has(id)) drops.set(id, []);
                drops.get(id).push({ at: c.at, signal: c.signal, req });
            }
            return drops;
        };

        const dropThreads = (input, objects, plan, sums) => {
            const key = stringify([
                input.objects.map((o) => o.entity?.visible === false),
                sums.map((s) => [s.sync, s.rest]),
            ]);
            if (plan.dropMemo?.key !== key)
                plan.dropMemo = { key, drops: planThreadDrops(input, sums, plan.dropBasis) };
            const { drops } = plan.dropMemo;
            if (!drops.size) return { objects, info: [] };
            const vars = new Map(input.variables.map((v) => [String(v.id), v]));
            const holds = ([cell, data]) => {
                const [list, row] = cell.split('#');
                const v = vars.get(list);
                return (
                    String(row === undefined ? v?.value : v?.array?.[Number(row) - 1]?.data) === String(data)
                );
            };
            const info = [];
            const out = objects.map((o) => {
                const list = drops.get(String(o.id));
                if (!list) return o;
                const ts = tree(o.script);
                const picked = list.filter(
                    (d) => d.req.every(holds) && ts[d.at]?.[0]?.params?.[1] === d.signal,
                );
                if (!picked.length) return o;
                const at = new Set(picked.map((d) => d.at));

                info.push({
                    id: o.id,
                    n: ts.length,
                    t: picked.map((d) => [d.at, withoutShortcut(ts[d.at])]),
                });
                return { ...o, script: stringify(ts.filter((_, i) => !at.has(i))) };
            });
            return { objects: out, info };
        };

        const lower = (input, allOptions = {}) => {
            const { names, ...options } = allOptions;
            if (input.variables.some((v) => v.id === STATE_LIST || v.id === INFO_LIST)) {
                return { artifact: input, changed: false, detail: { skipped: 'ALREADY_LOWERED' } };
            }
            const HEAT = heatOf(options);
            const sums = input.objects.map((o) => summaryOf(o, HEAT));
            const key = planKeyOf(input, sums, options);
            const hit = Boolean(
                planCache &&
                sameKey(planCache.key, key) &&
                (!planCache.plan.foldsHold || planCache.plan.foldsHold(sums)),
            );
            if (!hit) {
                let plan;
                try {
                    plan = buildPlan(input, sums, options, HEAT);
                } catch (error) {
                    plan = { error };
                }
                planCache = { key, plan };
            }
            const plan = planCache.plan;
            if (plan.error) throw plan.error;
            let rewritten = 0;
            const ownerArgs = { ...plan.ownerArgs };
            markers = plan.markers;
            const objects = input.objects.map((o) => {
                let memo = objectMemo.get(o.id);
                if (!memo || memo.script !== o.script || memo.plan !== plan) {
                    const args = {};
                    const t = tree(o.script);
                    const r = plan.rewriteObject(t, args);
                    const out = r === t ? o.script : stringify(plan.resolveTree(r));
                    plan.checkText(out);
                    memo = { script: o.script, plan, out, args };
                    objectMemo.set(o.id, memo);
                    rewritten += 1;
                }
                Object.assign(ownerArgs, memo.args);
                return memo.out === o.script ? o : { ...o, script: memo.out };
            });
            const liveIds = new Set(input.objects.map((o) => o.id));
            for (const id of [...objectMemo.keys()])
                if (!liveIds.has(id)) {
                    objectMemo.delete(id);
                    summaryMemo.delete(id);
                }
            const merged = mergeSystems(input, objects, plan);
            const trimmed = dropThreads(input, merged.objects, plan, sums);
            const variables = plan.variablesFor(input, ownerArgs, {
                ...(merged.sys.length ? { sys: merged.sys, sysSeq: merged.seq } : {}),
                ...(trimmed.info.length ? { drop: trimmed.info } : {}),
                ...(names ? { names } : {}),
            });
            const phased = mergeSignals(trimmed.objects, plan.functions, input.messages, variables, plan);

            const keptVars = phased.variables.filter((v) => v.id !== INFO_LIST);
            if (
                !names &&
                plan.functionsSame &&
                !phased.ph.length &&
                !merged.sys.length &&
                !Object.keys(ownerArgs).length &&
                phased.objects.length === input.objects.length &&
                phased.objects.every((o, i) => o === input.objects[i]) &&
                keptVars.length === input.variables.length &&
                keptVars.every((v, i) => v === input.variables[i])
            ) {
                return {
                    artifact: input,
                    changed: false,
                    detail: {
                        skipped: 'NOTHING_TO_LOWER',
                        cache: { plan: hit ? 'hit' : 'miss', objectsRewritten: rewritten },
                    },
                };
            }

            return {
                artifact: {
                    ...input,
                    objects: phased.objects,
                    functions: plan.functions.map((f) => ({ ...f })),
                    variables: phased.variables,
                    ...(phased.ph.length ? { messages: phased.messages } : {}),
                },
                changed: true,
                detail: {
                    ...plan.detail,
                    systemObjectsMerged: objects.length - merged.objects.length,
                    signalsMerged: phased.ph.reduce((s, g) => s + g.sigs.length - 1, 0),
                    threadsDropped: trimmed.info.reduce((s, d) => s + d.t.length, 0),
                    cache: { plan: hit ? 'hit' : 'miss', objectsRewritten: rewritten },
                },
            };
        };

        const buildPlan = (input, sums, options, HEAT) => {
            markers = new Set();
            const p = { functions: input.functions.map((f) => ({ ...f })) };
            const fail = (m) => {
                throw new Error(m);
            };
            const stats = {};
            const count = (k, n = 1) => {
                stats[k] = (stats[k] || 0) + n;
            };
            const live = new Set(input.objects.map((o) => o.id));
            let byId = new Map(p.functions.map((f) => [f.id, f]));

            const fnCalls = new Map();
            const selfCloning = new Set();
            const cloneTargets = new Set();
            for (const f of p.functions) {
                const cs = new Set();
                walk(contentOf(f), (b) => {
                    if (b.type.startsWith('func_')) cs.add(b.type.slice(5));
                    if (b.type === 'create_clone') {
                        if (b.params?.[0] === 'self') selfCloning.add(f.id);
                        else cloneTargets.add(String(b.params?.[0]));
                    }
                });
                fnCalls.set(f.id, cs);
            }
            for (let changed = true; changed;) {
                changed = false;
                for (const [id, cs] of fnCalls)
                    if (!selfCloning.has(id) && [...cs].some((c) => selfCloning.has(c))) {
                        selfCloning.add(id);
                        changed = true;
                    }
            }
            const clonable = new Set(cloneTargets);
            for (const s of sums) {
                for (const c of s.clones) if (c !== 'self') clonable.add(c);

                if (
                    s.hats.some((h) => h.endsWith('|c')) ||
                    s.clones.includes('self') ||
                    s.calls.some((c) => selfCloning.has(c))
                )
                    clonable.add(s.id);
            }

            const bundles = new Map(
                input.variables
                    .filter(
                        (v) =>
                            v.variableType === 'list' &&
                            v.object &&
                            live.has(v.object) &&
                            !clonable.has(v.object) &&
                            String(v.id).startsWith('ers0') &&
                            BUNDLE_NAME.test(v.name),
                    )
                    .map((v) => [v.id, v]),
            );
            const groupOf = (b) => b.name.replace(/\d+$/, '');
            const constIdx = (b) => constNumber(b) ?? fail('BUNDLE_DYNAMIC_INDEX');
            const bundleAccess = (b) => {
                if (b.type === 'value_of_index_from_list' && bundles.has(b.params[1]))
                    return {
                        list: b.params[1],
                        row: constIdx(b.params[3]),
                        rt: b.params[3].type,
                        ri: b.params[3].id,
                        read: true,
                    };
                if (b.type === 'change_value_list_index' && bundles.has(b.params[0]))
                    return {
                        list: b.params[0],
                        row: constIdx(b.params[1]),
                        rt: b.params[1].type,
                        ri: b.params[1].id,
                        read: false,
                    };
                for (const v of b.params || [])
                    if (typeof v === 'string' && bundles.has(v)) fail(`BUNDLE_OTHER_USE:${b.type}`);
                return null;
            };
            const groups = [...new Set([...bundles.values()].map(groupOf))];
            const usedRows = new Map(groups.map((g) => [g, new Set()]));
            const scanRows = (tree) =>
                walk(tree, (b) => {
                    const a = bundleAccess(b);
                    if (a) usedRows.get(groupOf(bundles.get(a.list))).add(a.row);
                });
            for (const s of sums) {
                for (const list of s.dyn) if (bundles.has(list)) fail('BUNDLE_DYNAMIC_INDEX');
                for (const x of s.other) {
                    const list = x.slice(0, x.indexOf('|'));
                    if (bundles.has(list)) fail(`BUNDLE_OTHER_USE:${x.slice(x.indexOf('|') + 1)}`);
                }
                for (const x of s.rows) {
                    const [list, r] = x.split('#');
                    if (bundles.has(list)) usedRows.get(groupOf(bundles.get(list))).add(Number(r));
                }
            }
            p.functions.forEach((f) => scanRows(contentOf(f)));
            const owners = input.objects.filter((o) => [...bundles.values()].some((b) => b.object === o.id));
            const rowOf = new Map(owners.map((o, i) => [o.id, i + 1]));
            const columns = [];
            for (const g of groups)
                for (const r of [...usedRows.get(g)].sort((a, b) => a - b))
                    columns.push({ group: g, row: r, key: `${g}#${r}` });
            const colIndex = new Map(columns.map((c, i) => [c.key, i]));

            const tableIndex = (H, c, rt = 'text', id = nid()) => {
                if (H && markers.has(H.id)) {
                    markers.add(id);
                    return block(rt, [`${H.params[0]}+${colIndex.get(c.key) + 1}`], [], id);
                }
                return block(
                    'calc_basic',
                    [H, 'PLUS', block(rt, [String(colIndex.get(c.key) + 1)], [], `zcol${nid()}`)],
                    [],
                    id,
                );
            };
            const handleOrDead = (objId) => (rowOf.has(objId) ? getHandle(objId) : text('0'));
            const rewriteBundles = (tree, handleFor) =>
                mapTree(tree, (b) => {
                    const a = bundleAccess(b);
                    if (!a) return undefined;
                    const c = { key: `${groupOf(bundles.get(a.list))}#${a.row}` };
                    const H = handleFor(bundles.get(a.list).object);
                    count(a.read ? 'stateReads' : 'stateWrites');

                    return {
                        ...b,
                        params: a.read
                            ? [null, STATE_LIST, null, tableIndex(H, c, a.rt, a.ri), null]
                            : [
                                  STATE_LIST,
                                  tableIndex(H, c, a.rt, a.ri),
                                  rewriteBundles(b.params[2], handleFor),
                                  null,
                              ],
                    };
                });

            const ownerConst = (b) =>
                b && (b.type === 'text' || b.type === 'number') && /^\d+$/.test(String(b.params[0]))
                    ? Number(b.params[0])
                    : null;
            const cohorts = new Map();
            for (const f of p.functions) {
                const m = String(f.id).match(WORKER_ID);
                if (!m) continue;
                if (!cohorts.has(m[2])) cohorts.set(m[2], { workers: [] });
                cohorts.get(m[2]).workers.push(f.id);
            }
            const workerCohort = new Map();
            for (const [k, c] of cohorts) for (const id of c.workers) workerCohort.set(id, k);

            for (const f of p.functions) {
                const id = String(f.id);
                if (!id.startsWith('ers0g') || WORKER_ID.test(id)) continue;
                const k = id.slice(29, 53);
                if (cohorts.has(k)) cohorts.get(k).blocked = 'COHORT_HAS_HELPER';
            }

            const noteCall = (b, inside) => {
                if (!b.type.startsWith('func_')) return;
                const k = workerCohort.get(b.type.slice(5));
                if (k === undefined) return;
                const c = cohorts.get(k);
                const n = ownerConst(b.params[0]);
                if (n === null) {
                    if (inside !== k) c.blocked = 'COHORT_DYNAMIC_OWNER';
                    return;
                }
                if (!c.ns) c.ns = new Set();
                c.ns.add(n);
            };
            for (const s of sums)
                for (const k of s.workers) {
                    const cut = k.lastIndexOf('|');
                    const kk = workerCohort.get(k.slice(0, cut));
                    if (kk === undefined) continue;
                    const c = cohorts.get(kk);
                    if (k.slice(cut + 1) === '?') {
                        c.blocked = 'COHORT_DYNAMIC_OWNER';
                        continue;
                    }
                    if (!c.ns) c.ns = new Set();
                    c.ns.add(Number(k.slice(cut + 1)));
                }
            for (const f of p.functions)
                walk(contentOf(f), (b) => noteCall(b, workerCohort.get(f.id) ?? null));
            const specialized = new Map();
            const resolvedCohorts = new Map();

            const storedCount = (models) => {
                let total = 1;
                for (const m of models)
                    walk(contentOf(m), (b) => {
                        if (
                            b.type !== 'boolean_basic_operator' ||
                            b.params?.[0]?.type !== `stringParam_${m.id}p0` ||
                            b.params[1] !== 'LESS_OR_EQUAL'
                        )
                            return;
                        const raw = String(b.params?.[2]?.params?.[0] ?? '');
                        if (!/^\d+$/.test(raw)) fail('COHORT_DOMAIN_INVALID');
                        total = Math.max(total, Number(raw) + 2);
                    });
                return total;
            };

            const ownerOnlyDispatch = (models, workers) => {
                const inCohort = new Set(workers.map((id) => `func_${id}`));
                return models.every((m) => {
                    const P0 = `stringParam_${m.id}p0`;
                    let ok = true;
                    const visit = (v, allowed) => {
                        if (!ok || !v || typeof v !== 'object') return;
                        if (Array.isArray(v)) {
                            v.forEach((x) => visit(x, false));
                            return;
                        }
                        if (v.type === P0) {
                            if (!allowed) ok = false;
                            return;
                        }
                        const ownerSlot =
                            v.type === 'function_field_string' ||
                            inCohort.has(v.type) ||
                            (v.type === 'boolean_basic_operator' && v.params?.[1] === 'LESS_OR_EQUAL');
                        for (const [key, x] of Object.entries(v)) {
                            if (key === 'params' && Array.isArray(x))
                                x.forEach((p, i) => visit(p, ownerSlot && i === 0));
                            else visit(x, false);
                        }
                    };
                    visit(contentOf(m), false);
                    return ok;
                });
            };
            for (const [k, c] of cohorts) {
                if (!c.ns?.size) continue;
                if (c.blocked) {
                    count(`cohortSkipped:${c.blocked}`);
                    continue;
                }
                try {
                    const models = c.workers.map((id) => byId.get(id));
                    const total = Math.max(storedCount(models), Math.max(...c.ns) + 1);

                    const present =
                        c.ns.size < total && ownerOnlyDispatch(models, c.workers)
                            ? [...c.ns].sort((a, b) => a - b)
                            : Array.from({ length: total }, (_, n) => n);
                    const presentSet = new Set(present);
                    const out = [];

                    for (const n of present)
                        out.push(
                            ...specializeOwner(
                                models,
                                n,
                                new Map(c.workers.map((id) => [id, `${id}o${n}`])),
                                SCHEMAS,
                                new Map(),
                                false,
                                contentOf,
                            ),
                        );

                    const workerSet = new Set(c.workers);
                    for (const m of out)
                        walk(contentOf(m), (b) => {
                            if (!b.type.startsWith('func_') || !workerSet.has(b.type.slice(5))) return;
                            const n = ownerConst(b.params[0]);
                            if (n === null || !presentSet.has(n)) fail('COHORT_UNRESOLVED_CALL');
                        });
                    out.forEach((m) => specialized.set(m.id, m));
                    if (present.length < total) count('ownersDropped', total - present.length);
                    resolvedCohorts.set(k, {
                        workers: c.workers,
                        count: total,
                        ...(present.length < total ? { present } : {}),
                    });
                } catch (error) {
                    count(`cohortSkipped:${String(error.message).slice(0, 32)}`);
                }
            }
            const resolvedWorker = (id) => resolvedCohorts.has(workerCohort.get(id));

            const fnOwnerArgs = {};
            const replaceWorkerCalls = (tree, sink) =>
                mapTree(tree, (b) => {
                    if (!b.type.startsWith('func_') || !resolvedWorker(b.type.slice(5))) return undefined;
                    const n = ownerConst(b.params[0]);
                    if (n === null || !specialized.has(`${b.type.slice(5)}o${n}`)) return undefined;
                    count('workerCallsResolved');
                    if (b.id)
                        sink[b.id] =
                            b.params[0].type === 'text' ? b.params[0].id : [b.params[0].id, b.params[0].type];
                    return {
                        ...b,
                        type: `func_${b.type.slice(5)}o${n}`,
                        params: replaceWorkerCalls(b.params.slice(1), sink),
                    };
                });
            p.functions = p.functions
                .filter((f) => !resolvedWorker(f.id))
                .map((f) => reF(f, (t) => replaceWorkerCalls(t, fnOwnerArgs)));
            for (const m of specialized.values())
                p.functions.push(reF(m, (t) => replaceWorkerCalls(t, fnOwnerArgs)));
            byId = new Map(p.functions.map((f) => [f.id, f]));
            const dropBasis = { fnById: byId, specialized, clonable, fnFacts: new Map() };

            const calls = new Map();
            const ownerSet = new Map();
            for (const f of p.functions) {
                const cs = new Set();
                const ow = new Set();
                walk(contentOf(f), (b) => {
                    if (b.type.startsWith('func_')) cs.add(b.type.slice(5));
                    const a = bundleAccess(b);
                    if (a) ow.add(bundles.get(a.list).object);
                });
                calls.set(f.id, cs);
                ownerSet.set(f.id, ow);
            }
            for (let changed = true; changed;) {
                changed = false;
                for (const f of p.functions) {
                    const s = ownerSet.get(f.id);
                    for (const c of calls.get(f.id))
                        for (const o of ownerSet.get(c) || [])
                            if (!s.has(o)) {
                                s.add(o);
                                changed = true;
                            }
                }
            }
            const ownerOf = new Map(
                [...ownerSet]
                    .filter(
                        ([id, s]) =>
                            s.size === 1 &&
                            BASE_ID.test(String(id)) &&
                            rowOf.has([...s][0]) &&
                            plainFields(contentOf(byId.get(id))[0][0]),
                    )
                    .map(([id, s]) => [id, [...s][0]]),
            );
            const typeAt = new Map(p.functions.map((f) => [f.id, f.type]));
            const typeOf = (id) => typeAt.get(id);
            let fnSerial = 0;
            const newIdOf = new Map(
                [...ownerOf.keys()].map((id) => {
                    const inputs = fieldInputs(contentOf(byId.get(id))[0][0]).length + 1;
                    return [id, newId('eri', fnSerial++, typeOf(id), inputs)];
                }),
            );
            const madeIds = new Set(newIdOf.values());
            const taken = new Set([
                ...input.functions.map((f) => String(f.id)),
                ...input.variables.map((v) => String(v.id)),
            ]);
            for (const id of madeIds) if (taken.has(id)) fail('IDENTITY_ID_TAKEN');
            const generated = (id) => BASE_ID.test(String(id)) || madeIds.has(id);
            const originOf = (oldId) => {
                const m = String(oldId).match(/^(ers0g[0-9a-f]{48}[0-9a-z]{4})o(\d+)$/);
                if (m) return { k: 'w', d: m[1], n: Number(m[2]) };
                return { k: 'b', id: oldId };
            };
            const rewriteCalls = (tree, handleForOwner) =>
                mapTree(tree, (b) => {
                    if (!b.type.startsWith('func_')) return undefined;
                    const callee = b.type.slice(5);
                    if (!newIdOf.has(callee)) return undefined;
                    const args = rewriteCalls(callArgs(b, typeOf(callee)), handleForOwner);
                    count('callsWithHandle');
                    return makeCall(
                        newIdOf.get(callee),
                        typeOf(callee),
                        [...args, handleForOwner(ownerOf.get(callee))],
                        b.id,
                    );
                });
            const convert = (f) => {
                const nidF = newIdOf.get(f.id),
                    owner = ownerOf.get(f.id);
                const content = contentOf(f),
                    root = content[0][0];
                const inputs = fieldInputs(root);
                const H = () => PARAM(nidF, inputs.length);
                const inputMap = new Map(inputs.map((t, k) => [t, `stringParam_${nidF}p${k.toString(36)}`]));
                const localMap = new Map(f.localVariables.map((l, k) => [l.id, `${nidF}_${k.toString(36)}`]));
                const rename = (v) =>
                    mapTree(v, (b) => {
                        if (inputMap.has(b.type)) return { ...b, type: inputMap.get(b.type) };
                        if (LOCAL_BLOCKS.has(b.type) && localMap.has(b.params[0]))
                            return {
                                ...b,
                                params: [localMap.get(b.params[0]), ...rename(b.params.slice(1))],
                            };
                        return undefined;
                    });
                let body = rewriteBundles(rename(content), (o) => (o === owner ? H() : handleOrDead(o)));
                body = rewriteCalls(body, (o) => (o === owner ? H() : handleOrDead(o)));
                const appendField = (field) =>
                    field
                        ? { ...field, params: [field.params[0], appendField(field.params[1])] }
                        : block('function_field_string', [PARAM(nidF, inputs.length), null]);
                const head = {
                    ...body[0][0],
                    params: [appendField(body[0][0].params[0]), ...body[0][0].params.slice(1)],
                };
                return {
                    ...f,
                    id: nidF,
                    localVariables: f.localVariables.map((l, k) => ({
                        ...l,
                        id: `${nidF}_${k.toString(36)}`,
                    })),
                    content: stringify([[head, ...body[0].slice(1)], ...body.slice(1)]),
                };
            };

            const members = new Map();
            for (const [oldId, nidF] of newIdOf) {
                const f = byId.get(oldId);
                const o = originOf(oldId);
                if (o.k === 'b') {
                    o.in = fieldInputs(contentOf(f)[0][0]);
                    o.lv = f.localVariables.map((l) => l.id);
                    o.ids = blockIds(contentOf(f));
                }
                members.set(nidF, [{ owner: ownerOf.get(oldId), o }]);
            }
            const outside = (t) => rewriteBundles(rewriteCalls(t, handleOrDead), handleOrDead);
            p.functions = p.functions.map((f) => (newIdOf.has(f.id) ? convert(f) : reF(f, outside)));
            byId = new Map(p.functions.map((f) => [f.id, f]));

            const literalBlock = (b) =>
                isBlock(b) &&
                (b.type === 'text' || b.type === 'number') &&
                !String(b.id).startsWith('zcol') &&
                !markers.has(b.id);
            const canonical = (f, rep, maskLiterals) => {
                const own = f.id;
                const norm = (v) => {
                    if (Array.isArray(v)) return v.map(norm);
                    if (typeof v === 'string') return v.startsWith(`${own}_`) ? `L${v.slice(own.length)}` : v;
                    if (!v || typeof v !== 'object') return v;
                    if (maskLiterals && literalBlock(v)) return 'LIT';
                    const out = {};
                    for (const [k, x] of Object.entries(v))
                        if (k !== 'id' && k !== 'x' && k !== 'y') out[k] = norm(x);
                    if (isBlock(v)) {
                        if (v.type.startsWith(`stringParam_${own}p`))
                            out.type = `P${v.type.slice(`stringParam_${own}p`.length)}`;
                        else if (v.type.startsWith('func_')) {
                            const c = v.type.slice(5);
                            out.type = c === own ? 'FSELF' : `F${rep.get(c) || c}`;
                        }
                    }
                    return out;
                };
                return `${f.type}|${stringify(f.localVariables.map((l) => [l.name, l.value]))}|${stringify(norm(contentOf(f)))}`;
            };
            const literals = (f) => {
                const out = [];
                walk(contentOf(f), (b) => {
                    if (literalBlock(b)) out.push(String(b.params[0]));
                });
                return out;
            };
            const mergeable = new Set(members.keys());
            let rep = new Map();
            let groupsByRep = new Map();
            for (let iter = 0; iter < 12; iter++) {
                const byKey = new Map();
                for (const f of p.functions)
                    if (mergeable.has(f.id)) {
                        const k = canonical(f, rep, true);
                        if (!byKey.has(k)) byKey.set(k, []);
                        byKey.get(k).push(f);
                    }
                const next = new Map();
                groupsByRep = new Map();
                for (const list of byKey.values()) {
                    const seen = new Set();
                    const group = [];
                    const rest = [];
                    for (const f of list) {
                        const o = members.get(f.id)[0].owner;
                        (seen.has(o) ? rest : group).push(f);
                        seen.add(o);
                    }
                    for (const g of [group, ...rest.map((r) => [r])]) {
                        if (!g.length) continue;
                        g.forEach((f) => next.set(f.id, g[0].id));
                        groupsByRep.set(g[0].id, g);
                    }
                }
                const same = [...next].every(([a, b]) => rep.get(a) === b);
                rep = next;
                if (same) break;
            }
            for (const [repId, group] of groupsByRep) {
                if (group.length > 1) {
                    const lits = group.map(literals);
                    const differing = lits[0].map((_, i) => lits.some((l) => l[i] !== lits[0][i]));
                    if (differing.some(Boolean)) {
                        const cols = new Map();
                        differing.forEach((d, i) => {
                            if (!d) return;
                            const c = {
                                group: 'lift',
                                row: i,
                                key: `lift#${columns.length}`,
                                lifted: new Map(
                                    group.map((f, k) => [members.get(f.id)[0].owner, lits[k][i]]),
                                ),
                            };
                            columns.push(c);
                            colIndex.set(c.key, columns.length - 1);
                            cols.set(i, c);
                        });
                        const f = group[0];
                        const H = fieldInputs(contentOf(f)[0][0]).at(-1);
                        let pos = 0;
                        f.content = stringify(
                            mapTree(contentOf(f), (b) => {
                                if (!literalBlock(b)) return undefined;
                                const c = cols.get(pos++);
                                if (!c) return undefined;
                                count('literalsLifted');
                                if (b.type === 'number') c.t = 'number';
                                return block(
                                    'value_of_index_from_list',
                                    [null, STATE_LIST, null, tableIndex(block(H, []), c), null],
                                    [],
                                    b.id,
                                );
                            }),
                        );
                    }
                }
                members.set(
                    repId,
                    group.flatMap((f) => members.get(f.id)),
                );
            }
            const renameCalls = (map) => (tree) =>
                mapTree(tree, (b) =>
                    b.type.startsWith('func_') &&
                    map.has(b.type.slice(5)) &&
                    map.get(b.type.slice(5)) !== b.type.slice(5)
                        ? {
                              ...b,
                              type: `func_${map.get(b.type.slice(5))}`,
                              params: renameCalls(map)(b.params),
                          }
                        : undefined,
                );
            const byRep = renameCalls(rep);
            p.functions = p.functions
                .filter((f) => !rep.has(f.id) || rep.get(f.id) === f.id)
                .map((f) => reF(f, byRep));
            for (const id of [...members.keys()]) if (rep.has(id) && rep.get(id) !== id) members.delete(id);
            count('mergedAway', [...rep].filter(([a, b]) => a !== b).length);
            byId = new Map(p.functions.map((f) => [f.id, f]));

            const foldInfo = { d: [], f: [] };
            const foldedArgs = new Map();

            const typeAt4 = new Map(p.functions.map((f) => [f.id, f.type]));
            const foldCallOf = (x) => {
                const cut = x.indexOf('\u0001');
                const key = x.slice(0, cut);
                const bar = key.indexOf('|');
                let id = bar < 0 ? key : key.slice(0, bar);
                const n = bar < 0 ? '?' : key.slice(bar + 1);
                if (n !== '?' && resolvedWorker(id) && specialized.has(`${id}o${n}`)) id = `${id}o${n}`;
                else if (bar >= 0) return null;
                id = newIdOf.get(id) ?? id;
                id = rep.get(id) ?? id;
                const type = typeAt4.get(id);
                if (!type) return null;
                const params = JSON_.parse(x.slice(cut + 1));
                const args = type === 'value' ? params : params.slice(0, -1);
                return { id, args: bar >= 0 ? args.slice(1) : args };
            };
            {
                const liveObjects = new Set(input.objects.map((o) => String(o.id)));
                const wOnly = (id) =>
                    members.has(id) ? members.get(id).every((m) => m.o.k === 'w') : originOf(id).k === 'w';
                const candidates = new Map();
                for (const f of p.functions) {
                    if (!wOnly(f.id)) continue;
                    const root = contentOf(f)[0]?.[0];
                    if (!root || !plainFields(root)) continue;
                    const n = fieldInputs(root).length - (members.has(f.id) ? 1 : 0);
                    if (n > 0)
                        candidates.set(f.id, {
                            n,
                            seen: Array.from({ length: n }, () => new Set()),
                            calls: 0,
                        });
                }
                const note = (id, lits) => {
                    const c = candidates.get(id);
                    if (!c) return;
                    c.calls += 1;
                    for (let i = 0; i < c.n; i++) c.seen[i].add(lits[i] ?? '?');
                };
                const typeOfFn = (id) => byId.get(id)?.type;
                for (const f of p.functions)
                    walk(contentOf(f), (b) => {
                        if (b.type.startsWith('func_') && candidates.has(b.type.slice(5)))
                            note(b.type.slice(5), callArgs(b, typeOfFn(b.type.slice(5))).map(argLiteral));

                        for (const v of b.params || [])
                            if (typeof v === 'string' && candidates.has(v)) candidates.get(v).blocked = true;
                    });
                for (const s of sums) {
                    for (const x of s.other) {
                        const v = x.slice(0, x.indexOf('|'));
                        if (candidates.has(v)) candidates.get(v).blocked = true;
                    }
                    for (const x of s.cargs || []) {
                        const call = foldCallOf(x);
                        if (call && candidates.has(call.id)) note(call.id, call.args);
                    }
                }
                const sideValue = (b, fixed) =>
                    fixed.has(b?.type)
                        ? fixed.get(b.type).v
                        : isBlock(b) &&
                            (b.type === 'text' || b.type === 'number') &&
                            ['string', 'number'].includes(typeof b.params?.[0])
                          ? String(b.params[0])
                          : undefined;

                const asCompared = (s) => (s.length && !Number.isNaN(Number(s)) ? Number(s) : s);
                const compare = (a, op, b) => {
                    const x = asCompared(a),
                        y = asCompared(b);
                    switch (op) {
                        case 'EQUAL':
                            return x === y;
                        case 'NOT_EQUAL':
                            return x != y; // eslint-disable-line eqeqeq
                        case 'GREATER':
                            return x > y;
                        case 'LESS':
                            return x < y;
                        case 'GREATER_OR_EQUAL':
                            return x >= y;
                        case 'LESS_OR_EQUAL':
                            return x <= y;
                        default:
                            return null;
                    }
                };
                const decide = (c, fixed) => {
                    if (c?.type !== 'boolean_basic_operator') return null;
                    const [L, op, R] = c.params;
                    if (!fixed.has(L?.type) && !fixed.has(R?.type)) return null;
                    const a = sideValue(L, fixed),
                        b = sideValue(R, fixed);
                    if (a === undefined || b === undefined || a === '' || b === '') return null;
                    return compare(a, op, b);
                };

                const canonical = (tree, fid) => {
                    const map = [];
                    const own = (s) => s.startsWith('ers0r') || liveObjects.has(s);
                    const str = (s) => {
                        if (s.startsWith('@')) throw new Error('FOLD_TEXT_RESERVED');
                        if (s.startsWith(fid)) return `@F${s.slice(fid.length)}`;
                        if (!own(s)) return s;
                        let k = map.indexOf(s);
                        if (k < 0) {
                            k = map.length;
                            map.push(s);
                        }
                        return `@${k}`;
                    };
                    const go = (v) => {
                        if (Array.isArray(v)) return v.map(go);
                        if (typeof v === 'string') return str(v);
                        if (!isBlock(v)) return v;
                        const out = {};
                        for (const [k, x] of Object.entries(v)) {
                            if (
                                (k === 'extensions' && Array.isArray(x) && !x.length) ||
                                (Object.hasOwn(SHAPE, k) && SHAPE[k] === x)
                            )
                                continue;
                            if (k === 'id') {
                                if (String(x).includes('#') || String(x).startsWith('@'))
                                    throw new Error('FOLD_TEXT_RESERVED');

                                out.id = String(x).startsWith(fid)
                                    ? `@F${String(x).slice(fid.length)}`
                                    : String(x).replace(/lsb[0-9a-f]{12}\d+/, '#');
                            } else if (k === 'type') {
                                out.type =
                                    x === `func_${fid}`
                                        ? 'func_@F'
                                        : x.startsWith(`stringParam_${fid}p`)
                                          ? `stringParam_@Fp${x.slice(fid.length + 13)}`
                                          : x;
                            } else out[k] = go(x);
                        }
                        return out;
                    };
                    return { text: stringify(go(tree)), map };
                };
                const deadAt = new Map();
                for (const [fid, c] of candidates) {
                    if (c.blocked || !c.calls) continue;
                    const f = byId.get(fid);
                    const content = contentOf(f);
                    const root = content[0][0];
                    const inputs = fieldInputs(root);
                    const fixed = new Map();
                    for (let i = 0; i < c.n; i++) {
                        if (c.seen[i].size !== 1) continue;
                        const [lit] = c.seen[i];
                        if (lit[0] !== 't' && lit[0] !== 'n') continue;

                        if (/%\d/.test(lit) || lit.slice(1) === '__proto__') continue;
                        fixed.set(inputs[i], { i, v: lit.slice(1), t: lit[0] === 't' ? 'text' : 'number' });
                    }
                    if (!fixed.size) continue;

                    const ids = new Set();
                    let unique = true;
                    walk(content, (b) => {
                        if (ids.has(b.id)) unique = false;
                        ids.add(b.id);
                    });
                    if (!unique) continue;
                    const cuts = [];
                    const used = new Set();
                    const foldBlock = (b) => {
                        if (!isBlock(b)) return b;
                        let out = b;
                        if (b.type === '_if' || b.type === 'if_else') {
                            const t = decide(b.params?.[0], fixed);
                            const dead = t === null ? null : b.type === '_if' ? (t ? null : 0) : t ? 1 : 0;
                            if (dead !== null && (b.statements?.[dead] || []).length) {
                                for (const side of [b.params[0].params[0], b.params[0].params[2]])
                                    if (fixed.has(side?.type)) used.add(side.type);
                                cuts.push({ id: b.id, s: dead, body: b.statements[dead] });
                                out = { ...b, statements: b.statements.map((s, k) => (k === dead ? [] : s)) };
                            }
                        }
                        return {
                            ...out,
                            params: (out.params || []).map(foldBlock),
                            ...(Array.isArray(out.statements)
                                ? {
                                      statements: out.statements.map((s) =>
                                          Array.isArray(s) ? s.map(foldBlock) : s,
                                      ),
                                  }
                                : {}),
                        };
                    };
                    let body = content.map((thread) => thread.map(foldBlock));
                    if (!cuts.length) continue;
                    let stored;
                    try {
                        stored = cuts.map((cut) => ({ cut, ...canonical(cut.body, fid) }));
                    } catch {
                        count('foldSkipped:reserved');
                        continue;
                    }

                    const folded = [...fixed.values()]
                        .filter((x) => used.has(inputs[x.i]))
                        .sort((a, b) => a.i - b.i);
                    const literalIds = new Map(folded.map((x) => [x.i, []]));
                    body = mapTree(body, (b) => {
                        const x = fixed.get(b.type);
                        if (!x || !used.has(b.type)) return undefined;
                        literalIds.get(x.i).push(b.id);
                        return { ...b, type: x.t, params: [x.v] };
                    });

                    const chain = [];
                    for (let x = body[0][0].params[0]; x; x = x.params?.[1]) chain.push(x);
                    let k = -1;
                    const inputAt = chain.map((x) => (x.type === 'function_field_string' ? (k += 1) : null));
                    const fieldsOut = chain.reduceRight((next, x, j) => {
                        const value =
                            inputAt[j] === null ? undefined : folded.find((y) => y.i === inputAt[j])?.v;
                        return value === undefined
                            ? { ...x, params: [x.params[0], next] }
                            : block('function_field_label', [value, next]);
                    }, null);
                    body = [
                        [
                            { ...body[0][0], params: [fieldsOut, ...body[0][0].params.slice(1)] },
                            ...body[0].slice(1),
                        ],
                        ...body.slice(1),
                    ];
                    const cutsInfo = stored.map(({ cut, text: t, map }) => {
                        if (!deadAt.has(t)) {
                            deadAt.set(t, foldInfo.d.length);
                            foldInfo.d.push(t);
                        }
                        return [cut.id, cut.s, deadAt.get(t), map];
                    });
                    foldInfo.f.push({
                        id: fid,
                        f0: packFields(root.params[0]),
                        i: folded.map((x) => [x.i, x.v, x.t, literalIds.get(x.i)]),
                        c: cutsInfo,
                    });
                    foldedArgs.set(fid, folded);
                    byId.set(fid, { ...f, content: stringify(body) });
                    count('foldedInputs', folded.length);
                    count('foldCuts', cuts.length);
                }
                p.functions = p.functions.map((f) => byId.get(f.id) ?? f);
            }

            const foldCalls = (tree, sink) =>
                foldedArgs.size
                    ? mapTree(tree, (b) => {
                          if (!b.type.startsWith('func_') || !foldedArgs.has(b.type.slice(5)))
                              return undefined;
                          const folded = foldedArgs.get(b.type.slice(5));
                          const drop = new Set(folded.map((x) => x.i));
                          const removed = [];
                          const params = [];
                          b.params.forEach((a, i) => {
                              if (!drop.has(i)) {
                                  params.push(foldCalls(a, sink));
                                  return;
                              }
                              const x = folded.find((y) => y.i === i);
                              if (!isBlock(a) || a.type !== x.t || String(a.params?.[0]) !== x.v)
                                  fail('FOLD_ARG_CHANGED');
                              removed.push([a.id, a.type]);
                          });
                          if (b.id) sink[`fa:${b.id}`] = removed;
                          count('foldArgsDropped', removed.length);
                          return { ...b, params };
                      })
                    : tree;
            if (foldedArgs.size)
                p.functions = p.functions.map((f) => reF(f, (t) => foldCalls(t, fnOwnerArgs)));

            p.functions = p.functions.map((f) => {
                const group = members.get(f.id);
                if (group?.length !== 1 || !columns.length) return f;
                const row = rowOf.get(group[0].owner);
                if (!row) return f;
                const handle = fieldInputs(contentOf(f)[0][0]).at(-1);
                if (!handle) return f;
                const base = (row - 1) * columns.length;
                return reF(f, (t) =>
                    mapTree(t, (b) => {
                        if (b.type !== 'calc_basic' || b.params[1] !== 'PLUS' || b.params[0]?.type !== handle)
                            return undefined;
                        const column = b.params[2];
                        if (typeof column?.id !== 'string' || !column.id.startsWith('zcol')) return undefined;
                        const index = constNumber(column);
                        if (!Number.isInteger(index) || index < 1 || index > columns.length) return undefined;
                        count('fixedStateCells');
                        return block(column.type, [String(base + index)], [], b.id);
                    }),
                );
            });
            byId = new Map(p.functions.map((f) => [f.id, f]));

            const resolveKey = (k) => {
                const cut = k.indexOf('|');
                let id = cut < 0 ? k : k.slice(0, cut);
                const n = cut < 0 ? '?' : k.slice(cut + 1);
                if (n !== '?' && resolvedWorker(id) && specialized.has(`${id}o${n}`)) id = `${id}o${n}`;
                id = newIdOf.get(id) ?? id;
                return rep.get(id) ?? id;
            };
            const userCalled = new Set();
            for (const s of sums) if (!s.system) for (const k of s.user) userCalled.add(resolveKey(k));
            for (const f of p.functions)
                if (!generated(f.id))
                    walk(contentOf(f), (b) => {
                        if (b.type.startsWith('func_')) userCalled.add(b.type.slice(5));
                    });

            const heat = new Map();
            const seeds = [];
            const sizes = new Map(),
                incoming = new Map();
            const addSites = (id, n) => incoming.set(id, (incoming.get(id) || 0) + n);
            for (const s of sums)
                for (const [k, w, n] of s.seeds) {
                    const id = resolveKey(k);
                    seeds.push([id, w]);
                    addSites(id, n);
                }

            const edges = new Map();
            for (const f of p.functions) {
                const out = [];
                sizes.set(f.id, callSitesIn(contentOf(f), 1, out, HEAT));
                const m = new Map();

                for (const [c, w] of out)
                    if (byId.has(c)) {
                        m.set(c, (m.get(c) || 0) + w);
                        addSites(c, 1);
                    }
                edges.set(f.id, [...m]);
            }
            const seed = new Map();
            for (const [id, h] of seeds) if (byId.has(id)) seed.set(id, (seed.get(id) || 0) + h);
            let cur = new Map(seed);
            for (let it = 0; it < 64; it++) {
                const next = new Map(seed);
                for (const [id, h] of cur)
                    for (const [c, w] of edges.get(id) || [])
                        next.set(c, Math.min(1e6, (next.get(c) || 0) + h * w));
                const settled = [...next].every(
                    ([id, v]) => Math.abs(v - (cur.get(id) || 0)) <= 1e-9 * Math.max(1, v),
                );
                cur = next;
                if (settled) break;
            }

            for (const [id, h] of cur) if (h > 0) heat.set(id, Math.max(h, HEAT.floor));
            const engineMembers = p.functions.filter(
                (f) => generated(f.id) && !userCalled.has(f.id) && plainFields(contentOf(f)[0][0]),
            );

            const grouped = engineMembers.filter((f) => {
                if (f.type !== 'normal' || !(seed.get(f.id) >= 1) || !edges.get(f.id).length) return true;
                if (fieldInputs(contentOf(f)[0][0]).length > 1) return true;
                count('directEntries');
                return false;
            });
            const modelOf = () =>
                grouped.map((f) => ({
                    f,
                    n: fieldInputs(contentOf(f)[0][0]).length,
                    l: f.localVariables.length,
                    c: heat.get(f.id) || 0,
                }));
            const cost = (g) => {
                if (g.length < 2) return 0;
                const maxL = Math.max(...g.map((x) => x.l));
                const maxN = Math.max(...g.map((x) => x.n));
                const W = g.reduce((s, x) => s + Math.max(x.c, 0.001), 0);
                return g.reduce(
                    (s, x) =>
                        s +
                        x.c *
                            ((maxL - x.l) * ENGINE_COST.local +
                                ENGINE_COST.op +
                                (maxN - x.n) * ENGINE_COST.receiver +
                                Math.max(1, Math.log2(W / Math.max(x.c, 0.001))) * ENGINE_COST.level),
                    0,
                );
            };
            const mergeGroups = (model, stop) => {
                let groups = model.map((x) => [x]);
                const costs = new Map(groups.map((g) => [g, 0]));

                const pairs = new Map();
                const pair = (a, b) => {
                    let row = pairs.get(a);
                    if (!row) {
                        row = new Map();
                        pairs.set(a, row);
                    }
                    let hit = row.get(b);
                    if (!hit) {
                        const c = cost([...a, ...b]);
                        hit = { add: c - costs.get(a) - costs.get(b), c };
                        row.set(b, hit);
                    }
                    return hit;
                };
                for (;;) {
                    let best = null;
                    for (let i = 0; i < groups.length; i++)
                        for (let j = i + 1; j < groups.length; j++) {
                            if (
                                groups[i][0].f.type !== groups[j][0].f.type ||
                                groups[i][0].n !== groups[j][0].n
                            )
                                continue;
                            const { add } = pair(groups[i], groups[j]);
                            if (!best || add < best.add) best = { i, j, add };
                        }
                    if (!best || stop(groups, costs, best)) break;
                    const a = groups[best.i],
                        b = groups[best.j];
                    const g = [...a, ...b];
                    costs.delete(a);
                    costs.delete(b);
                    costs.set(g, pair(a, b).c);
                    pairs.delete(a);
                    pairs.delete(b);
                    groups = groups.filter((_, k) => k !== best.i && k !== best.j);
                    groups.push(g);
                }
                return groups;
            };
            let egroups = mergeGroups(
                modelOf(),
                (gs, cs, best) =>
                    [...cs.values()].reduce((s, v) => s + v, 0) + best.add >
                    (options.engineBudget ?? ENGINE_BUDGET),
            );

            const scanGroups = (g) => {
                if (g.length < 2 || g[0].f.type !== 'normal') return [g];
                const sites = (x) => incoming.get(x.f.id) || 0;
                const size = (x) => sizes.get(x.f.id);
                const limit = ENGINE_SCAN_LIMIT;
                const all = g.reduce((s, x) => s + sites(x), 0);
                if (g.reduce((s, x) => s + size(x) * (all - sites(x)), 0) <= limit) return [g];
                const groups = [],
                    idle = [];

                let nodes = 0,
                    refs = 0,
                    extra = 0,
                    group = [];

                const order = (a, b) =>
                    size(a) * sites(b) - size(b) * sites(a) ||
                    (a.f.id < b.f.id ? -1 : a.f.id > b.f.id ? 1 : 0);
                for (const x of g.slice().sort(order)) {
                    const n = size(x),
                        r = sites(x);
                    if (!r) {
                        idle.push(x);
                        continue;
                    }
                    if (extra + nodes * r + refs * n > limit) {
                        groups.push(group);
                        group = [];
                        nodes = refs = extra = 0;
                    }
                    extra += nodes * r + refs * n;
                    nodes += n;
                    refs += r;
                    group.push(x);
                }
                groups.push(group);
                if (idle.length) groups.push(idle);
                return groups;
            };
            const target = egroups.length;
            egroups = egroups.flatMap(scanGroups);

            const profile =
                options.callProfile && typeof options.callProfile === 'object' ? options.callProfile : null;
            if (profile) {
                const rateOf = (k) =>
                    Object.hasOwn(profile, k) && Number.isFinite(profile[k]) && profile[k] >= 0
                        ? profile[k]
                        : null;
                const keyOf = (id) => {
                    const m = String(id).match(/^(ers0g[0-9a-f]{48}[0-9a-z]{4})o(\d+)$/);
                    return m ? `${m[1]}|${m[2]}` : id;
                };
                const measured = (id) => {
                    const ms = members.get(id);
                    if (!ms) return rateOf(keyOf(id));
                    let s = null;
                    for (const m of ms) {
                        const r = rateOf(m.o.k === 'w' ? `${m.o.d}|${m.o.n}` : m.o.id);
                        if (r !== null) s = (s ?? 0) + r;
                    }
                    return s;
                };

                const reached = engineMembers.filter((f) => (heat.get(f.id) || 0) > 0);
                const rates = new Map();
                for (const f of engineMembers) {
                    const r = measured(f.id);
                    if (r !== null) rates.set(f.id, r);
                }
                const cover = reached.length
                    ? reached.filter((f) => rates.has(f.id)).length / reached.length
                    : 0;
                count('profileCover', Math.round(cover * 100));
                if (rates.size && cover >= (options.profileMinCover ?? PROFILE_MIN_COVER)) {
                    for (const [id, r] of rates) heat.set(id, Math.max(r, 1e-3));
                    const next = mergeGroups(modelOf(), (gs) => gs.length <= target).flatMap(scanGroups);
                    if (next.length <= egroups.length) egroups = next;
                    count('profiledMembers', rates.size);
                }
            }
            if (egroups.length > target) count('scanSeparated', egroups.length - target);

            const unmergedCalls = new Set();
            egroups = egroups.flatMap((group) => {
                if (group.length < 2 || group[0].f.type !== 'normal') return [group];
                const merged = [],
                    separate = [];
                for (const x of group) {
                    const calls = incoming.get(x.f.id) || 0;
                    if (calls <= x.n * 2 + 2) {
                        merged.push(x);
                        continue;
                    }
                    let head = 1;
                    walk(contentOf(x.f)[0][0].params[0], () => {
                        head++;
                    });
                    if (calls > head) {
                        separate.push([x]);
                        unmergedCalls.add(x.f.id);
                        count('dispatchSaved', calls);
                    } else merged.push(x);
                }
                if (separate.length && merged.length === 1) unmergedCalls.add(merged[0].f.id);
                return merged.length ? [...separate, merged] : separate;
            });
            const engines = [];
            let engSerial = 0;
            const addEngine = (list, originsOf) => {
                const params = Math.max(...list.map((f) => fieldInputs(contentOf(f)[0][0]).length));
                const eid = newId('ere', engSerial++, list[0].type, params + 1);
                if (taken.has(eid)) fail('IDENTITY_ID_TAKEN');
                list.sort((a, b) => (heat.get(b.id) || 0) - (heat.get(a.id) || 0));
                engines.push({
                    id: eid,
                    type: list[0].type,
                    members: list,
                    opOf: new Map(list.map((f, i) => [f.id, i])),
                    params,
                    slots: Math.max(0, ...list.map((f) => f.localVariables.length)),
                    heat: list.map((f) => heat.get(f.id) || 0),
                    ...(originsOf ? { origins: [...new Set(list.flatMap(originsOf))] } : {}),
                });
            };
            for (const g of egroups) if (g.length > 1) addEngine(g.map((x) => x.f));

            const originIdsOf = (f) => {
                const ms = members.get(f.id);
                if (ms) return [...new Set(ms.map((m) => String(m.o.k === 'w' ? m.o.d : m.o.id)))];
                const o = originOf(f.id);
                return [String(o.k === 'w' ? o.d : f.id)];
            };

            const blockGroups = new Map();
            if (options.blockMerge !== false)
                for (const f of p.functions) {
                    if (!generated(f.id) || !userCalled.has(f.id) || !plainFields(contentOf(f)[0][0]))
                        continue;
                    const origins = originIdsOf(f);
                    const keys = new Set(origins.map(planIdOf));
                    if (keys.size !== 1 || !origins.length || [...keys][0] === null) continue;

                    const inputs = fieldInputs(contentOf(f)[0][0]).length - (members.has(f.id) ? 1 : 0);
                    const k = `${[...keys][0]}|${f.type}|${inputs}`;
                    if (!blockGroups.has(k)) blockGroups.set(k, []);
                    blockGroups.get(k).push(f);
                }
            for (const list of blockGroups.values()) {
                if (list.length < 2) continue;
                const added = cost(
                    list.map((f) => ({
                        f,
                        n: fieldInputs(contentOf(f)[0][0]).length,
                        l: f.localVariables.length,
                        c: heat.get(f.id) || 0,
                    })),
                );
                (stats.blockCosts ||= []).push(Math.round(added));
                if (added > (options.blockBudget ?? BLOCK_BUDGET)) {
                    count('blockHotKept', list.length);
                    continue;
                }
                addEngine(list, originIdsOf);
                count('blockMerged', list.length);
            }
            const engineOf = new Map();
            for (const e of engines) for (const f of e.members) engineOf.set(f.id, e);
            const valueEngines = engines.filter((e) => e.type === 'value');

            const memberShape = new Map(
                engines.flatMap((e) =>
                    e.members.map((f) => [f.id, { type: f.type, n: fieldInputs(contentOf(f)[0][0]).length }]),
                ),
            );
            const engineCalls = (tree) =>
                mapTree(tree, (b) => {
                    if (!b.type.startsWith('func_')) return undefined;
                    const callee = b.type.slice(5);
                    const e = engineOf.get(callee);
                    if (!e) return undefined;
                    const { type, n } = memberShape.get(callee);
                    const args = callArgs(b, type)
                        .slice(0, n)
                        .map((a) => engineCalls(a));

                    if (args.length !== n) fail('ENGINE_ARITY_MISMATCH');
                    if (n !== e.params) {
                        if (!e.origins || members.has(callee) || n + 1 !== e.params)
                            fail('ENGINE_ARITY_MISMATCH');
                        args.push(block('number', ['0'], [], `zsr_${(serial++).toString(36)}`));
                    }
                    const params = [text(e.opOf.get(callee)), ...args];
                    return {
                        ...b,
                        type: `func_${e.id}`,
                        params: e.type === 'value' ? params : [...params, null],
                    };
                });
            const engineInfo = [];
            const engineFunctions = engines.map((e, ei) => {
                const P = (k) => PARAM(e.id, k);
                const slotId = (k) => `${e.id}_${k.toString(36)}`;
                const ops = [];
                const leaves = e.members.map((f) => {
                    const root = contentOf(f)[0][0];
                    const inputs = fieldInputs(root);
                    const inputMap = new Map(
                        inputs.map((t, k) => [t, `stringParam_${e.id}p${(k + 1).toString(36)}`]),
                    );
                    const localMap = new Map(f.localVariables.map((l, k) => [l.id, slotId(k)]));
                    const rename = (v) =>
                        mapTree(v, (b) => {
                            if (inputMap.has(b.type)) return { ...b, type: inputMap.get(b.type) };
                            if (b.type.startsWith('stringParam_')) fail(`ENGINE_FOREIGN_PARAM:${f.id}`);
                            if (LOCAL_BLOCKS.has(b.type) && localMap.has(b.params[0]))
                                return {
                                    ...b,
                                    params: [localMap.get(b.params[0]), ...rename(b.params.slice(1))],
                                };
                            return undefined;
                        });
                    const init = f.localVariables
                        .map((l, k) =>
                            String(l.value ?? '0') === '0'
                                ? null
                                : block('set_func_variable', [slotId(k), text(l.value), null]),
                        )
                        .filter(Boolean);
                    let body = [...init, ...engineCalls(rename(root.statements[0] || []))];
                    if (f.type === 'value')
                        body.push(
                            block('change_value_list_index', [
                                RESULT_LIST,
                                text(valueEngines.indexOf(e) + 1),
                                engineCalls(rename(root.params[3])),
                                null,
                            ]),
                        );

                    ops.push({
                        id: f.id,
                        t: f.type,
                        f: packFields(root.params[0]),
                        l: f.localVariables.map((l) => [l.id, l.name, l.value]),
                        r: root.id,
                        re: extraOf(root),
                        ...(inputs.length === e.params ? {} : { local: true }),
                        ...(f.useLocalVariables === f.localVariables.length > 0
                            ? {}
                            : { u: f.useLocalVariables }),
                        n: inputs.length,
                        i: init.length,
                    });
                    return { weight: Math.max(1e-3, heat.get(f.id) || 0), body };
                });
                engineInfo.push({ id: e.id, ops: ops.map((op) => opCodec(op.id, false)(op)) });
                const tree = (lo, hi) => {
                    if (lo === hi) return leaves[lo].body;
                    const total = leaves.slice(lo, hi + 1).reduce((s, l) => s + l.weight, 0);
                    let acc = 0,
                        mid = lo;
                    for (let i = lo; i < hi; i++) {
                        acc += leaves[i].weight;
                        mid = i;
                        if (acc * 2 >= total) break;
                    }
                    return [
                        block(
                            'if_else',
                            [block('boolean_basic_operator', [P(0), 'LESS_OR_EQUAL', text(mid)]), null, null],
                            [tree(lo, mid), tree(mid + 1, hi)],
                        ),
                    ];
                };
                let fields = null;
                for (let k = e.params; k >= 0; k--) fields = block('function_field_string', [P(k), fields]);
                fields = block('function_field_label', [`EntryRoot 엔진 ${ei + 1}`, fields]);
                const head =
                    e.type === 'value'
                        ? block(
                              'function_create_value',
                              [
                                  fields,
                                  null,
                                  null,
                                  block('value_of_index_from_list', [
                                      null,
                                      RESULT_LIST,
                                      null,
                                      text(valueEngines.indexOf(e) + 1),
                                      null,
                                  ]),
                              ],
                              [tree(0, leaves.length - 1)],
                              nid(),
                              40,
                              40,
                          )
                        : block(
                              'function_create',
                              [fields, null],
                              [tree(0, leaves.length - 1)],
                              nid(),
                              40,
                              40,
                          );
                const locals = Array.from({ length: e.slots }, (_, k) => ({
                    id: slotId(k),
                    name: `칸${k + 1}`,
                    value: '0',
                }));
                return {
                    id: e.id,
                    type: e.type,
                    localVariables: locals,
                    useLocalVariables: locals.length > 0,
                    content: stringify([[head]]),
                };
            });
            p.functions = p.functions.filter((f) => !engineOf.has(f.id)).map((f) => reF(f, engineCalls));
            p.functions.push(...engineFunctions);
            count('engineMembers', engineOf.size);

            const templateOf =
                options.templateOf || ((id) => globalThis.Entry?.block?.[`func_${id}`]?.template ?? null);
            const renamed = [];
            const labelText = (root) => {
                const t = [];
                for (let x = root.params[0]; x; x = x.params?.[1])
                    if (x.type === 'function_field_label') t.push(x.params[0]);
                return t.join(' ');
            };

            const callerHats = new Map();
            for (const s of sums)
                for (const x of s.hats || []) {
                    const cut = x.lastIndexOf('|');
                    const id = x.slice(0, cut);
                    if (!callerHats.has(id)) callerHats.set(id, new Set());
                    callerHats.get(id).add(x.slice(cut + 1));
                }
            const msgName = new Map((input.messages || []).map((m) => [String(m.id), String(m.name ?? '')]));
            const systemName = new Map();
            for (const [id, name] of msgName) {
                const pkg = /^ers0m([0-9a-f]{24})/.exec(id)?.[1];
                if (!pkg) continue;
                const stem = name.replace(/ · (?:동기화|적용)$/, '');
                systemName.set(
                    pkg,
                    stem && (!systemName.has(pkg) || systemName.get(pkg) === stem) ? stem : null,
                );
            }
            const callerLabel = (ids, specificOnly = false) => {
                const pkgs = new Set(ids.map((id) => WORKER_ID.exec(id)?.[1] ?? id.slice(4, 28)));
                if (pkgs.size !== 1) return null;
                const [pkg] = pkgs;
                const system = systemName.get(pkg) || null;
                const hats = new Set(ids.flatMap((id) => [...(callerHats.get(id) || [])]));
                if (ids.some((id) => input.functions.some((g) => g.content.includes(`"func_${id}"`))))
                    hats.add('f');
                if (hats.size === 1) {
                    const [h] = hats;
                    if (h.startsWith(`m:ers0m${pkg}`) && msgName.get(h.slice(2)))
                        return msgName.get(h.slice(2));
                    if (h === 'c' && system) return `${system} · 복제본 준비`;
                }
                return specificOnly ? null : system;
            };

            const planModelOf = options.planModelOf || pagePlanModelOf();
            const plannedName = (ids, shift) => {
                const names = new Set(
                    ids.map((id) => {
                        const m = planModelOf(planIdOf(id));
                        if (!m || !Array.isArray(m.template)) return null;
                        let k = 0;
                        const text = m.template
                            .map((seg) => (typeof seg?.text === 'string' ? seg.text : `%${shift + k++}`))
                            .join(' ');
                        return `${m.visibility === 'public' ? 'P' : 'H'}${text}`;
                    }),
                );
                if (names.size !== 1) return null;
                const [n] = names;
                return n && n.slice(1).replace(/%\d+/g, '').trim()
                    ? { pub: n[0] === 'P', text: n.slice(1) }
                    : null;
            };
            const uniqueName = (name) => {
                const seen = (callerNamed.get(name) || 0) + 1;
                callerNamed.set(name, seen);
                return seen > 1 ? `${name} ${seen}` : name;
            };
            const callerNamed = new Map();
            p.functions = p.functions.map((f) => {
                const content = contentOf(f);
                const root = content[0][0];
                if (!plainFields(root)) return f;
                const ms = members.get(f.id);
                let source,
                    shift,
                    handle,
                    origins,
                    literal = false;
                if (ms) {
                    if (!(ms.every((m) => m.o.k === 'w') || ms.every((m) => m.o.k === 'b'))) return f;
                    origins = [...new Set(ms.map((m) => String(m.o.k === 'w' ? m.o.d : m.o.id)))];
                    const ts = new Set(ms.map((m) => templateOf(m.o.k === 'w' ? m.o.d : m.o.id)));
                    if (ts.size !== 1) return f;
                    [source] = ts;
                    shift = ms[0].o.k === 'w' ? 2 : 1;
                    handle = true;
                } else if (BASE_ID.test(String(f.id)) && /공유 연결/.test(labelText(root))) {
                    const o = originOf(f.id);
                    origins = [String(o.k === 'w' ? o.d : f.id)];
                    source = templateOf(origins[0]);
                    shift = o.k === 'w' ? 2 : 1;
                    handle = false;
                } else return f;

                const planned = plannedName(origins, shift);
                const words = (s) => s.replace(/%\d+/g, ' ').replace(/\s+/g, ' ').trim();

                const pkgOf = (id) => WORKER_ID.exec(id)?.[1] ?? id.slice(4, 28);
                const shown =
                    typeof source === 'string' &&
                    !/공유 연결/.test(source) &&
                    !origins.some(
                        (id) => systemName.get(pkgOf(id)) && words(source) === systemName.get(pkgOf(id)),
                    );
                const caller = planned && !planned.pub ? callerLabel(origins, true) : null;

                if (planned?.pub) {
                    if (!shown || words(source) === words(planned.text)) source = planned.text;
                } else if (caller) {
                    source = uniqueName(caller);
                    literal = true;
                } else if (planned && !shown) source = planned.text;
                if (typeof source !== 'string' || /공유 연결/.test(source)) {
                    if (typeof source !== 'string' && !/공유 연결/.test(labelText(root))) return f;
                    const name = callerLabel(origins);
                    if (!name) return f;
                    source = uniqueName(name);
                    literal = true;
                }
                const kept = [];
                for (let x = root.params[0]; x; x = x.params?.[1])
                    if (x.type !== 'function_field_label') kept.push(x);

                const fa = foldedArgs.get(f.id) || [];
                const inputs = [];
                for (let i = 0, j = 0; i < kept.length + fa.length; i++) {
                    const x = fa.find((y) => y.i === i);
                    inputs.push(x ? { value: x.v } : kept[j++]);
                }
                const nUser = inputs.length - (handle ? 1 : 0);
                const out = [];
                let next = 0;
                let labels = 0;
                let last = 0;
                let m;
                const label = (s) => {
                    const t = s.replace(/\s+/g, ' ').trim();
                    if (t) {
                        out.push({ label: t });
                        labels++;
                    }
                };
                const re = /%(\d+)/g;
                while (!literal && (m = re.exec(source))) {
                    label(source.slice(last, m.index));
                    last = re.lastIndex;
                    const k = Number(m[1]) - shift;
                    if (k < 0 || k >= nUser) continue;
                    if (k < next) return f;
                    while (next <= k) out.push({ field: inputs[next++] });
                }
                label(source.slice(last));
                if (!labels) return f;
                while (next < inputs.length) out.push({ field: inputs[next++] });
                let fields = null;
                for (let i = out.length - 1; i >= 0; i--) {
                    const x = out[i];
                    fields =
                        x.label !== undefined
                            ? block('function_field_label', [x.label, fields])
                            : x.field.value !== undefined
                              ? block('function_field_label', [x.field.value, fields])
                              : { ...x.field, params: [x.field.params[0], fields] };
                }
                renamed.push([f.id, packFields(root.params[0])]);
                count('renamed');
                return {
                    ...f,
                    content: stringify([
                        [{ ...root, params: [fields, ...root.params.slice(1)] }, ...content[0].slice(1)],
                        ...content.slice(1),
                    ]),
                };
            });

            const plainWords = (s) => s.replace(/%\d+/g, ' ').replace(/\s+/g, ' ').trim();
            const blockLabels = new Map();
            for (const e of engines) {
                if (!e.origins) continue;
                const t = templateOf(e.origins[0]);
                const sys = systemName.get(WORKER_ID.exec(e.origins[0])?.[1] ?? e.origins[0].slice(4, 28));
                const planned = plannedName(e.origins, 1);
                const real = (s) =>
                    typeof s === 'string' && !/공유 연결/.test(s) && plainWords(s) && plainWords(s) !== sys;
                const own = labelText(contentOf(e.members[0])[0][0]);
                const name = real(t)
                    ? plainWords(t)
                    : planned
                      ? plainWords(planned.text)
                      : real(own)
                        ? plainWords(own)
                        : callerLabel(e.origins);
                if (name) blockLabels.set(e.id, uniqueName(name));
            }
            if (blockLabels.size)
                p.functions = p.functions.map((f) => {
                    if (!blockLabels.has(f.id)) return f;
                    const content = contentOf(f),
                        root = content[0][0];
                    const fields = {
                        ...root.params[0],
                        params: [blockLabels.get(f.id), root.params[0].params[1]],
                    };
                    return {
                        ...f,
                        content: stringify([
                            [{ ...root, params: [fields, ...root.params.slice(1)] }, ...content[0].slice(1)],
                            ...content.slice(1),
                        ]),
                    };
                });

            const objectNames = new Map(input.objects.map((o) => [o.id, o.name]));
            const bound = new Map();
            for (const v of input.variables) {
                const key = /^ers0r([0-9a-f]{48})[0-9a-z]{4}$/.exec(v.id)?.[1];
                if (!key || !v.object) continue;
                bound.set(key, bound.has(key) && bound.get(key) !== v.object ? null : v.object);
            }
            if (bound.size) {
                const labels = new Map(),
                    used = new Set(),
                    adjusted = new Set(renamed.map((row) => row[0]));
                for (const f of p.functions) {
                    const root = contentOf(f)[0][0],
                        field = root.params[0];
                    const title = labelText(root);
                    used.add(title);
                    const key = /^ers0([0-9a-f]{48})[0-9a-z]{4}$/.exec(f.id)?.[1];
                    if (
                        !key ||
                        !bound.get(key) ||
                        adjusted.has(f.id) ||
                        f.type !== 'normal' ||
                        field?.type !== 'function_field_label'
                    )
                        continue;
                    const model = planModelOf(planIdOf(f.id));
                    const direct =
                        unmergedCalls.has(f.id) && !userCalled.has(f.id) && model?.visibility !== 'public';
                    if (
                        !direct &&
                        (field.params[1] ||
                            model?.visibility !== 'private' ||
                            model.template?.length !== 1 ||
                            model.template[0]?.text !== title)
                    )
                        continue;
                    const group = direct
                        ? JSON.stringify([planIdOf(f.id), title, fieldInputs(root).length])
                        : title;
                    if (!labels.has(group)) labels.set(group, []);
                    labels.get(group).push([f, bound.get(key)]);
                }
                for (const rows of labels.values()) {
                    if (rows.length < 2) continue;
                    for (const [f, owner] of rows) {
                        const c = contentOf(f),
                            root = c[0][0],
                            field = root.params[0];
                        const title = String(field.params[0]).trim();
                        const name = String(objectNames.get(owner) || '')
                            .replace(/\s+/g, ' ')
                            .trim();
                        const stem = name && !/[%<>]/.test(name) ? `${title} · ${name}` : title;
                        let label = stem,
                            n = 1;
                        while (used.has(label)) label = `${stem} ${++n}`;
                        used.add(label);
                        renamed.push([
                            f.id,
                            packFields({ ...field, params: [field.params[0], null] }),
                            label,
                        ]);
                        const fields = { ...field, params: [label, field.params[1]] };
                        f.content = stringify([
                            [{ ...root, params: [fields, ...root.params.slice(1)] }, ...c[0].slice(1)],
                            ...c.slice(1),
                        ]);
                    }
                }
            }

            const stride = columns.length;

            if (owners.length * stride > LIST_MAX) fail('STATE_TABLE_TOO_LARGE');

            const handleStride = Math.max(stride, 1);
            const planMarkers = markers;
            const resolveTree = (t) =>
                mapTree(t, (b) => {
                    if (!planMarkers.has(b.id) || (b.type !== 'number' && b.type !== 'text'))
                        return undefined;
                    const m = HMARK.exec(String(b.params?.[0]));
                    if (!m) return undefined;
                    return {
                        ...b,
                        params: [
                            String((rowOf.get(m[1]) - 1) * handleStride + Number(m[2] || 0)),
                            ...b.params.slice(1),
                        ],
                    };
                });
            p.functions = p.functions.map((f) => (f.content.includes('@@H:') ? reF(f, resolveTree) : f));

            const use = { rows: new Map(), dyn: new Set(), other: new Map() };
            const noteRow = (l, r) => {
                if (!use.rows.has(l)) use.rows.set(l, new Set());
                use.rows.get(l).add(r);
            };
            const noteOther = (id, type) => {
                if (!use.other.has(id)) use.other.set(id, new Set());
                use.other.get(id).add(type);
            };
            for (const s of sums) {
                for (const x of s.rows) {
                    const cut = x.lastIndexOf('#');
                    noteRow(x.slice(0, cut), Number(x.slice(cut + 1)));
                }
                for (const l of s.dyn) use.dyn.add(l);
                for (const x of s.other) {
                    const cut = x.indexOf('|');
                    noteOther(x.slice(0, cut), x.slice(cut + 1));
                }
            }
            for (const f of p.functions)
                walk(contentOf(f), (b) => {
                    if (b.type === 'value_of_index_from_list' && typeof b.params?.[1] === 'string') {
                        const r = constNumber(b.params[3]);
                        if (r === null) use.dyn.add(b.params[1]);
                        else noteRow(b.params[1], r);
                    } else if (b.type === 'change_value_list_index' && typeof b.params?.[0] === 'string') {
                        const r = constNumber(b.params[1]);
                        if (r === null) use.dyn.add(b.params[0]);
                        else noteRow(b.params[0], r);
                    } else
                        for (const v of b.params || [])
                            if (typeof v === 'string' && BASE_ID.test(v)) noteOther(v, b.type);
                });
            const SPECIAL = new Set([STATE_LIST, INFO_LIST, RESULT_LIST]);
            const fixedList = (v) =>
                v.variableType === 'list' &&
                BASE_ID.test(String(v.id)) &&
                !SPECIAL.has(v.id) &&
                !bundles.has(v.id) &&
                !v.visible &&
                !v.isCloud &&
                !v.isRealTime &&
                !use.dyn.has(v.id) &&
                !use.other.has(v.id) &&
                [...(use.rows.get(v.id) || [])].every((r) => r >= 1 && r <= (v.array || []).length);
            const packs = [];
            const byObject = new Map();

            for (const v of input.variables)
                if (v.object && fixedList(v)) {
                    if (!byObject.has(v.object)) byObject.set(v.object, []);
                    byObject.get(v.object).push(v);
                }
            for (const ls of byObject.values()) {
                if (ls.length < 2 || ls.reduce((s, l) => s + (l.array || []).length, 0) > LIST_MAX) continue;
                let offset = 0;
                packs.push({
                    head: ls[0].id,
                    parts: ls.map((l) => {
                        const x = { id: l.id, offset, len: (l.array || []).length };
                        offset += x.len;
                        return x;
                    }),
                });
            }
            const tail = [];
            let tailLen = owners.length * stride;
            for (const v of input.variables) {
                if (v.object) continue;
                let n = 0;
                if (fixedList(v)) n = (v.array || []).length;
                else if (
                    v.variableType === 'variable' &&
                    BASE_ID.test(String(v.id)) &&
                    !v.visible &&
                    !v.isCloud &&
                    !v.isRealTime &&
                    [...(use.other.get(v.id) || [])].every(
                        (t) => t === 'get_variable' || t === 'set_variable',
                    )
                )
                    n = 1;
                else continue;
                if (tailLen + n > LIST_MAX) continue;
                tail.push({ k: v.variableType === 'list' ? 'l' : 'v', id: v.id, o: tailLen, n });
                tailLen += n;
            }
            const listMove = new Map();
            for (const pk of packs)
                for (const pt of pk.parts.slice(1)) listMove.set(pt.id, { to: pk.head, offset: pt.offset });
            for (const t of tail) if (t.k === 'l') listMove.set(t.id, { to: STATE_LIST, offset: t.o });
            const varCell = new Map(tail.filter((t) => t.k === 'v').map((t) => [t.id, t.o + 1]));
            const shifted = (i, d) => ({
                ...i,
                params: [String(Number(i.params[0]) + d), ...i.params.slice(1)],
            });
            const mergeTree =
                listMove.size || varCell.size
                    ? (t) =>
                          mapTree(t, (b) => {
                              if (b.type === 'value_of_index_from_list' && listMove.has(b.params?.[1])) {
                                  const mv = listMove.get(b.params[1]);
                                  return {
                                      ...b,
                                      params: [
                                          b.params[0],
                                          mv.to,
                                          b.params[2],
                                          shifted(b.params[3], mv.offset),
                                          ...b.params.slice(4),
                                      ],
                                  };
                              }
                              if (b.type === 'change_value_list_index' && listMove.has(b.params?.[0])) {
                                  const mv = listMove.get(b.params[0]);
                                  return {
                                      ...b,
                                      params: [
                                          mv.to,
                                          shifted(b.params[1], mv.offset),
                                          mergeTree(b.params[2]),
                                          ...b.params.slice(3),
                                      ],
                                  };
                              }
                              if (b.type === 'get_variable' && varCell.has(b.params?.[0])) {
                                  return {
                                      ...b,
                                      type: 'value_of_index_from_list',
                                      params: [
                                          null,
                                          STATE_LIST,
                                          null,
                                          block('number', [String(varCell.get(b.params[0]))]),
                                          null,
                                      ],
                                  };
                              }
                              if (b.type === 'set_variable' && varCell.has(b.params?.[0])) {
                                  return {
                                      ...b,
                                      type: 'change_value_list_index',
                                      params: [
                                          STATE_LIST,
                                          block('number', [String(varCell.get(b.params[0]))]),
                                          mergeTree(b.params[1]),
                                          null,
                                      ],
                                  };
                              }
                              return undefined;
                          })
                    : (t) => t;
            p.functions = p.functions.map((f) => reF(f, mergeTree));
            count(
                'packedLists',
                packs.reduce((s, pk) => s + pk.parts.length - 1, 0),
            );
            count('tailLists', tail.filter((t) => t.k === 'l').length);
            count('tailVars', varCell.size);
            const bundleFor = new Map([...bundles.values()].map((b) => [`${b.object}#${groupOf(b)}`, b.id]));
            const bundleIds = [...bundles.keys()];

            const infoCore = {
                v: INFO_VERSION,
                columns: columns.map((c) =>
                    c.lifted ? { lift: 1, ...(c.t ? { t: c.t } : {}) } : { g: c.group, r: c.row },
                ),
                owners: owners.map((o) => o.id),
                cohorts: [...resolvedCohorts].map(([k, c]) => ({
                    k,
                    w: c.workers,
                    n: c.count,
                    ...(c.present ? { o: c.present } : {}),
                })),

                members: [...members].map(([id, list]) => [id, list.map((m, i) => shortMember(id, m, i))]),
                engines: engineInfo,
                ...(renamed.length ? { renamed } : {}),
                ...(foldInfo.f.length ? { folds: foldInfo } : {}),
                ...(profile ? { prof: profile } : {}),
            };
            const base = (extra) => ({
                value: 0,
                visible: false,
                x: 0,
                y: 0,
                isCloud: false,
                isRealTime: false,
                ...extra,
            });

            const without = (v, k) => ({ ...v, [k]: k === 'array' ? [] : null });
            const variablesFor = (inp, ownerArgs, extra = {}) => {
                const cur = new Map(inp.variables.map((v) => [v.id, v]));
                const at = (id) => inp.variables.findIndex((v) => v.id === id);
                const cellValue = (objId, c) => {
                    if (c.lifted) return c.lifted.has(objId) ? c.lifted.get(objId) : '0';

                    const b = cur.get(bundleFor.get(`${objId}#${c.group}`));
                    return b && b.array[c.row - 1] ? b.array[c.row - 1].data : '0';
                };

                const items = (id, n) => {
                    const a = cur.get(id)?.array || [];
                    if (a.length !== n) fail('MERGE_LENGTH_CHANGED');
                    return a.map((x) => ({ ...x }));
                };
                const moved = [];
                const tailItems = [];
                const heads = new Map();
                for (const t of tail) {
                    const v = cur.get(t.id);
                    if (t.k === 'v') {
                        tailItems.push({ data: v.value });
                        moved.push({ at: at(t.id), v: without(v, 'value'), src: ['v', t.o] });
                    } else {
                        tailItems.push(...items(t.id, t.n));
                        moved.push({ at: at(t.id), v: without(v, 'array'), src: ['t', t.o, t.n] });
                    }
                }
                for (const pk of packs) {
                    heads.set(pk.head, {
                        ...cur.get(pk.head),
                        name: PACK_NAME,
                        array: pk.parts.flatMap((pt) => items(pt.id, pt.len)),
                    });
                    for (const pt of pk.parts)
                        moved.push({
                            at: at(pt.id),
                            v: without(cur.get(pt.id), 'array'),
                            src: ['p', pk.head, pt.offset, pt.len],
                        });
                }
                const newVars = [];
                if ((owners.length && stride) || tailItems.length) {
                    newVars.push(
                        base({
                            id: STATE_LIST,
                            name: 'EntryRoot 오브젝트 상태',
                            variableType: 'list',
                            object: null,
                            width: 100,
                            height: 120,
                            array: [
                                ...owners.flatMap((o) => columns.map((c) => ({ data: cellValue(o.id, c) }))),
                                ...tailItems,
                            ],
                        }),
                    );
                }
                if (valueEngines.length)
                    newVars.push(
                        base({
                            id: RESULT_LIST,
                            name: 'EntryRoot 반환값',
                            variableType: 'list',
                            object: null,
                            width: 100,
                            height: 120,
                            array: valueEngines.map(() => ({ data: '0' })),
                        }),
                    );

                const info = {
                    ...infoCore,
                    bundles: bundleIds.map((id) => cur.get(id)),
                    bundleAt: bundleIds.map((id) => at(id)),
                    ownerArgs,
                    ...(moved.length ? { moved } : {}),
                    ...extra,
                };
                newVars.push(
                    base({
                        id: INFO_LIST,
                        name: 'EntryRoot 편집 정보',
                        variableType: 'list',
                        object: null,
                        width: 100,
                        height: 120,
                        array: [{ data: stringify(info) }],
                    }),
                );
                const gone = new Set([
                    ...bundles.keys(),
                    ...tail.map((t) => t.id),
                    ...packs.flatMap((pk) => pk.parts.slice(1).map((pt) => pt.id)),
                ]);
                const firstBundleAt = inp.variables.findIndex((v) => bundles.has(v.id));
                const kept = inp.variables.filter((v) => !gone.has(v.id)).map((v) => heads.get(v.id) || v);
                const pos =
                    firstBundleAt < 0
                        ? kept.length
                        : inp.variables.slice(0, firstBundleAt).filter((v) => !gone.has(v.id)).length;
                return [...kept.slice(0, pos), ...newVars, ...kept.slice(pos)];
            };

            const FULL = {
                movable: null,
                deletable: 1,
                emphasized: false,
                readOnly: null,
                copyable: true,
                assemble: true,
            };

            const userContent = new Map(
                input.functions.filter((f) => !generated(f.id)).map((f) => [f.id, f.content]),
            );
            p.functions = p.functions.map((f) => {
                if (userContent.get(f.id) === f.content) return f;
                const t = parse(f.content);
                let changed = false;
                const fill = (b, nested) => {
                    if (!isBlock(b)) return;
                    for (const [k, v] of Object.entries(FULL))
                        if (!Object.hasOwn(b, k)) {
                            b[k] = v;
                            changed = true;
                        }
                    if (!Object.hasOwn(b, 'extensions')) {
                        b.extensions = [];
                        changed = true;
                    }
                    if (nested)
                        for (const k of ['x', 'y'])
                            if (!Object.hasOwn(b, k)) {
                                b[k] = 0;
                                changed = true;
                            }
                    (b.params || []).forEach((x) => fill(x, true));
                    (b.statements || []).forEach(
                        (th) => Array.isArray(th) && th.forEach((x) => fill(x, true)),
                    );
                };
                if (Array.isArray(t))
                    t.forEach((th) => Array.isArray(th) && th.forEach((b, i) => fill(b, i > 0)));
                return changed ? { ...f, content: stringify(t) } : f;
            });

            const bundleBackup = (b) =>
                b._backupParams !== undefined &&
                [...JSON_.stringify(b._backupParams).matchAll(/"(ers0[0-9a-z]{20,})"/g)].some((m) =>
                    bundles.has(m[1]),
                );
            const dropBundleBackups = (value) => {
                if (Array.isArray(value)) {
                    let out = null;
                    for (let i = 0; i < value.length; i++) {
                        const r = dropBundleBackups(value[i]);
                        if (r !== value[i]) {
                            out ??= value.slice();
                            out[i] = r;
                        }
                    }
                    return out ?? value;
                }
                if (!isBlock(value)) return value;
                let out = value;
                if (bundleBackup(value)) {
                    const { _backupParams, ...rest } = value;
                    out = rest;
                }
                for (const k of ['params', 'statements']) {
                    if (!Array.isArray(out[k])) continue;
                    const r = dropBundleBackups(out[k]);
                    if (r !== out[k]) {
                        if (out === value) out = { ...value };
                        out[k] = r;
                    }
                }
                return out;
            };
            if (bundles.size) {
                p.functions = p.functions.map((f) => {
                    if (!String(f.content).includes('_backupParams')) return f;
                    const t = parse(f.content);
                    const r = dropBundleBackups(t);
                    return r === t ? f : { ...f, content: stringify(r) };
                });
            }

            const direct = new Map();
            const remaining = foldInfo.f.length ? new Map(p.functions.map((f) => [f.id, f])) : null;
            for (const r of foldInfo.f) {
                if (engineOf.has(r.id)) continue;
                const f = remaining.get(r.id);
                if (!f) fail('FOLD_FUNCTION_MISSING');
                const id = newId('eri', fnSerial++, f.type, fieldInputs(contentOf(f)[0][0]).length);
                if (taken.has(id)) fail('IDENTITY_ID_TAKEN');
                r.call = id;
                direct.set(r.id, id);
            }
            const directCalls = renameCalls(direct);
            if (direct.size) p.functions = renameFunctions(p.functions, direct, directCalls);
            const fnIds = new Set(p.functions.map((f) => f.id));
            const checkText = (text) => {
                for (const m of text.matchAll(/"(ers0[0-9a-z]{20,})"/g))
                    if (bundles.has(m[1])) fail('BUNDLE_STILL_REFERENCED');
                for (const m of text.matchAll(/"func_([A-Za-z0-9_]+)"/g))
                    if (!fnIds.has(m[1])) fail(`DANGLING_CALL:${m[1].slice(0, 24)}`);
            };
            p.functions.forEach((f) => checkText(f.content));
            const functionsSame =
                p.functions.length === input.functions.length &&
                p.functions.every((f, i) => {
                    const g = input.functions[i];
                    const ks = Object.keys(f);
                    return ks.length === Object.keys(g).length && ks.every((k) => f[k] === g[k]);
                });
            return {
                functions: p.functions,
                functionsSame,

                rewriteObject: (t, sink) =>
                    directCalls(
                        mergeTree(
                            engineCalls(
                                foldCalls(
                                    byRep(
                                        outside(
                                            replaceWorkerCalls(bundles.size ? dropBundleBackups(t) : t, sink),
                                        ),
                                    ),
                                    sink,
                                ),
                            ),
                        ),
                    ),
                markers: planMarkers,
                resolveTree,
                checkText,
                variablesFor,
                ownerArgs: fnOwnerArgs,
                dropBasis,

                foldsHold: (now) =>
                    !foldedArgs.size ||
                    now.every((s) =>
                        (s.cargs || []).every((x) => {
                            const call = foldCallOf(x);
                            const folded = call && foldedArgs.get(call.id);
                            return !folded || folded.every((y) => call.args[y.i] === `${y.t[0]}${y.v}`);
                        }),
                    ),
                detail: {
                    stats,
                    functions: p.functions.length,
                    engines: engines.length,
                    clonable: [...clonable].filter((id) => live.has(id)).length,
                    ...(options.debug
                        ? {
                              heat: Object.fromEntries(heat),
                              engineCost: egroups.reduce(
                                  (s, g) => s + cost(g.map((x) => ({ ...x, c: heat.get(x.f.id) || 0 }))),
                                  0,
                              ),
                              groups: engines.map((e) => e.members.map((f) => f.id)),
                          }
                        : {}),
                },
            };
        };

        const lift = (input) => {
            const infoVar = input.variables?.find?.((v) => v.id === INFO_LIST);
            if (!infoVar) return { artifact: input, changed: false };
            const p = own(input);
            const fail = (m) => {
                throw new Error(m);
            };
            const info = parse(infoVar.array?.[0]?.data);

            if (info?.v !== 1 && info?.v !== 2 && info?.v !== INFO_VERSION) fail('IDENTITY_INFO_VERSION');
            if (info.v >= 3)
                info.engines = (info.engines || []).map((e) => ({
                    ...e,
                    ops: e.ops.map((op) => opCodec(op.id, true)(op)),
                }));

            for (const g of (info.ph || []).slice().reverse()) {
                const isPhaseSet = (b) =>
                    b?.type === 'change_value_list_index' &&
                    b.params?.[0] === STATE_LIST &&
                    constNumber(b.params?.[1]) === g.cell;
                const restore = (list) => {
                    let res = null;
                    for (let i = 0; i < list.length; i++) {
                        let b = list[i];
                        if (isPhaseSet(b) && isBlock(list[i + 1]) && castOf(list[i + 1]) === g.sigs[0]) {
                            res ??= list.slice(0, i);
                            res.push(
                                withCast(
                                    list[i + 1],
                                    g.sigs[constNumber(b.params[2])] ?? fail('SIGNAL_PHASE_UNKNOWN'),
                                ),
                            );
                            i++;
                            continue;
                        }
                        if (isBlock(b) && b.statements?.length) {
                            const st = b.statements.map((x) => (Array.isArray(x) ? restore(x) : x));
                            if (st.some((x, k) => x !== b.statements[k])) {
                                b = { ...b, statements: st };
                                res ??= list.slice(0, i);
                            }
                        }
                        if (res) res.push(b);
                    }
                    return res ?? list;
                };
                const sender = p.objects.find((o) => o.id === g.sender) ?? fail('SIGNAL_SENDER_MISSING');
                reO(sender, (t) => {
                    const r = t.map((x) => (Array.isArray(x) ? restore(x) : x));
                    return r.some((x, i) => x !== t[i]) ? r : t;
                });
                for (const [objId, entries] of Object.entries(g.heads)) {
                    const o = p.objects.find((x) => x.id === objId) ?? fail('SIGNAL_RECEIVER_MISSING');
                    const ts = parse(o.script);

                    const phaseK = (c) =>
                        c?.type === 'boolean_basic_operator' &&
                        c.params?.[1] === 'EQUAL' &&
                        c.params[0]?.type === 'value_of_index_from_list' &&
                        c.params[0].params?.[1] === STATE_LIST &&
                        constNumber(c.params[0].params?.[3]) === g.cell
                            ? constNumber(c.params[2])
                            : null;

                    const own = new Set(entries.h.map(([k]) => k));
                    const bodiesOf = (t) => {
                        const out = [];
                        const rest = t.slice(1);
                        if (rest.length === 1 && rest[0]?.type === 'if_else') {
                            let b = rest[0];
                            for (let k = 0; k < g.sigs.length; k++) {
                                if (b?.type !== 'if_else' || phaseK(b.params?.[0]) !== k) return null;
                                out[k] = b.statements?.[0] || [];
                                if (out[k].length && !own.has(k)) return null;
                                const otherwise = b.statements?.[1] || [];
                                if (k === g.sigs.length - 1) {
                                    if (otherwise.length) return null;
                                } else if (otherwise.length !== 1) return null;
                                b = otherwise[0];
                            }
                            return out;
                        }
                        const seen = [];
                        for (const b of rest) {
                            const k = b?.type === '_if' ? phaseK(b.params?.[0]) : null;
                            if (k === null || k >= g.sigs.length || out[k] || !own.has(k)) return null;
                            out[k] = b.statements?.[0] || [];
                            seen.push(k);
                        }
                        if (Array.isArray(entries.ks) && seen.join(',') !== entries.ks.join(',')) return null;
                        return out;
                    };
                    const heads = ts.flatMap((t, i) =>
                        t?.[0]?.type === 'when_message_cast' && t[0].params?.[1] === g.sigs[0] ? [i] : [],
                    );
                    if (!heads.length) fail('SIGNAL_MERGED_THREAD_MISSING');
                    const at =
                        heads.includes(entries.at) && bodiesOf(ts[entries.at])
                            ? entries.at
                            : heads.find((i) => bodiesOf(ts[i]));
                    if (at === undefined) fail('SIGNAL_MERGED_THREAD_CHANGED');
                    const bodies = bodiesOf(ts[at]);

                    const same = ts.length === entries.n && at === entries.at;
                    ts.splice(at, 1);
                    const restored = entries.h
                        .slice()
                        .sort((x, y) => x[1] - y[1])
                        .map(([k, i, head]) => [i, [head, ...(bodies[k] || [])]]);
                    if (same) restored.forEach(([i, t]) => ts.splice(Math.min(i, ts.length), 0, t));
                    else ts.splice(at, 0, ...restored.map(([, t]) => t));
                    o.script = stringify(ts);
                }
                if (g.msgs.length) {
                    const msgs = (p.messages || []).slice();
                    if (msgs.map((m) => m.id).join('\n') === g.mseq.join('\n')) {
                        g.msgs
                            .slice()
                            .sort((x, y) => x[0] - y[0])
                            .forEach(([at, m]) => msgs.splice(Math.min(Math.max(at, 0), msgs.length), 0, m));
                    } else {
                        const head = msgs.findIndex((m) => m.id === g.sigs[0]);
                        msgs.splice(
                            head < 0 ? msgs.length : head + 1,
                            0,
                            ...g.msgs
                                .slice()
                                .sort((x, y) => x[0] - y[0])
                                .map(([, m]) => m),
                        );
                    }
                    p.messages = msgs;
                }

                if (g.name) {
                    p.messages = (p.messages || []).map((m) =>
                        m.id === g.sigs[0] && m.name === g.name[1] ? { ...m, name: g.name[0] } : m,
                    );
                }
            }

            for (const d of info.drop || []) {
                const o = p.objects.find((x) => x.id === d.id);
                if (!o) continue;
                const ts = parse(o.script);
                const same = ts.length === d.n - d.t.length;
                const hasCall = (signal) =>
                    ts.some((whole) => {
                        const t = withoutShortcut(whole);
                        return (
                            t.length === 2 &&
                            isServiceThread(t) &&
                            t[0].params[1] === signal &&
                            /^func_(ers0|er[ei])/.test(t[1]?.type)
                        );
                    });
                for (const [at, thread] of d.t)
                    if (!hasCall(thread[0].params[1])) ts.splice(same ? at : ts.length, 0, thread);
                o.script = stringify(ts);
            }

            if (info.sys?.length) {
                const sameOrder =
                    !Array.isArray(info.sysSeq) ||
                    p.objects.map((o) => o.id).join('\n') === info.sysSeq.join('\n');
                const untouchedName = (s, v) =>
                    s.name ? v === s.name : /^EntryRoot 시스템( \d+)?$/.test(String(v));
                const back = [];
                for (const s of info.sys) {
                    const at = p.objects.findIndex((o) => o.id === s.id);
                    if (at < 0) fail('SYSTEM_MERGE_MISSING');
                    const cur = p.objects[at];
                    const threads = parse(cur.script);
                    if (threads.length !== s.parts.reduce((sum, x) => sum + x.n, 0))
                        fail('SYSTEM_MERGE_CHANGED');
                    let off = 0;
                    const parts = s.parts.map((x) => {
                        const o = { ...x.o, script: stringify(threads.slice(off, off + x.n)) };
                        off += x.n;
                        if (x.o.id === s.id) {
                            for (const [k, v] of Object.entries(cur)) {
                                if (k === 'script' || k === 'id') continue;
                                if (
                                    k === 'name'
                                        ? !untouchedName(s, v)
                                        : JSON.stringify(v) !== JSON.stringify(x.o[k])
                                )
                                    o[k] = v;
                            }
                        }
                        return [x.at, o];
                    });
                    if (sameOrder) {
                        p.objects.splice(at, 1);
                        back.push(...parts);
                    } else p.objects.splice(at, 1, ...parts.map(([, o]) => o));
                }
                back.sort((x, y) => x[0] - y[0]).forEach(([at, o]) =>
                    p.objects.splice(Math.min(Math.max(at, 0), p.objects.length), 0, o),
                );
            }
            const stride = info.columns.length;
            const direct = new Map();
            const recorded = info.folds?.f;
            const directNames = recorded?.length ? new Set(p.functions.map((f) => f.id)) : null;
            for (const r of recorded || []) {
                if (r.call === undefined) continue;
                if (
                    !/^eri[nv]0[0-9a-z]{3,}$/.test(r.call) ||
                    !/^(?:eri[nv][0-9a-z]+|ers0g[0-9a-f]{48}[0-9a-z]{4}o\d+)$/.test(r.id) ||
                    direct.has(r.call) ||
                    !directNames.has(r.call) ||
                    directNames.has(r.id)
                )
                    fail('FOLD_CALL_ID');
                directNames.add(r.id);
                direct.set(r.call, r.id);
            }
            if (direct.size) {
                const calls = renameCalls(direct);
                p.functions = renameFunctions(p.functions, direct, calls);
                p.objects.forEach((o) => reO(o, calls));
            }
            const table = p.variables.find((v) => v.id === STATE_LIST)?.array?.map((x) => x.data) || [];
            const rowOfOwner = new Map(info.owners.map((o, i) => [o, i]));
            const cell = (owner, colIdx) => table[rowOfOwner.get(owner) * stride + colIdx];
            let byId = new Map(p.functions.map((f) => [f.id, f]));

            const isAllocThread = (t) =>
                t[0]?.type === 'when_clone_start' &&
                t.slice(1).every((b) => ['add_value_to_list', 'set_variable'].includes(b?.type)) &&
                stringify(t).includes(`"${STATE_LIST}"`);
            p.objects.forEach((o) =>
                reO(o, (t) => (t.some(isAllocThread) ? t.filter((x) => !isAllocThread(x)) : t)),
            );

            const renamedFields = new Map(
                (info.renamed || []).map(([id, fields, label]) => [id, { fields, label }]),
            );
            p.functions = p.functions.map((f) => {
                if (!renamedFields.has(f.id)) return f;
                const c = contentOf(f);
                const root = c[0][0];
                const { fields, label } = renamedFields.get(f.id);

                let head = root.params[0];
                if (label) {
                    if (head?.type !== 'function_field_label' || head.params[0] !== label) return f;
                    head = { ...head, params: [fields[0][1], head.params[1]] };
                } else head = unpackFields(fields);
                return {
                    ...f,
                    content: stringify([
                        [{ ...root, params: [head, ...root.params.slice(1)] }, ...c[0].slice(1)],
                        ...c.slice(1),
                    ]),
                };
            });
            const moved = info.moved || [];
            const tailOf = (k) =>
                moved.find(
                    (x) =>
                        (x.src[0] === 't' || x.src[0] === 'v') &&
                        k > x.src[1] &&
                        k <= x.src[1] + (x.src[0] === 'v' ? 1 : x.src[2]),
                );
            const partOf = (list, k) =>
                moved.find(
                    (x) => x.src[0] === 'p' && x.src[1] === list && k > x.src[2] && k <= x.src[2] + x.src[3],
                );

            const sigBack = new Map();
            for (const s of info.sig || []) {
                if (!sigBack.has(s.scene)) sigBack.set(s.scene, new Map());
                sigBack.get(s.scene).set(s.to, s.id);
            }
            const unmerge = (t, scene) =>
                mapTree(t, (b) => {
                    const read = b.type === 'value_of_index_from_list';
                    const write = b.type === 'change_value_list_index';
                    if (read || write) {
                        const list = read ? b.params[1] : b.params[0];
                        const idx = read ? b.params[3] : b.params[1];
                        const k = constNumber(idx);
                        if (k === null) return undefined;
                        const x = list === STATE_LIST ? tailOf(k) : partOf(list, k);
                        if (!x) return undefined;
                        if (x.src[0] === 'v')
                            return read
                                ? { ...b, type: 'get_variable', params: [x.v.id, null] }
                                : {
                                      ...b,
                                      type: 'set_variable',
                                      params: [x.v.id, unmerge(b.params[2], scene), null],
                                  };
                        const off = x.src[0] === 't' ? x.src[1] : x.src[2];
                        const ni = { ...idx, params: [String(k - off), ...idx.params.slice(1)] };
                        return read
                            ? { ...b, params: [b.params[0], x.v.id, b.params[2], ni, ...b.params.slice(4)] }
                            : {
                                  ...b,
                                  params: [x.v.id, ni, unmerge(b.params[2], scene), ...b.params.slice(3)],
                              };
                    }
                    const back = sigBack.get(scene);
                    if (
                        back &&
                        MSG_TYPES.has(b.type) &&
                        b.params?.some((x) => typeof x === 'string' && back.has(x))
                    ) {
                        return {
                            ...b,
                            params: b.params.map((x) =>
                                typeof x === 'string' && back.has(x) ? back.get(x) : unmerge(x, scene),
                            ),
                        };
                    }
                    return undefined;
                });
            if (moved.length || sigBack.size) {
                p.functions = p.functions.map((f) => reF(f, (t) => unmerge(t, null)));
                p.objects.forEach((o) => reO(o, (t) => unmerge(t, o.scene ?? null)));
            }
            byId = new Map(p.functions.map((f) => [f.id, f]));

            const stateItems = p.variables.find((v) => v.id === STATE_LIST)?.array || [];
            const packedOf = new Map(
                p.variables
                    .filter((v) => moved.some((x) => x.src[0] === 'p' && x.src[1] === v.id))
                    .map((v) => [v.id, v.array || []]),
            );
            const movedBack = moved.map((x) => {
                if (x.src[0] === 'v') return { at: x.at, v: { ...x.v, value: stateItems[x.src[1]]?.data } };
                if (x.src[0] === 't')
                    return {
                        at: x.at,
                        v: {
                            ...x.v,
                            array: stateItems.slice(x.src[1], x.src[1] + x.src[2]).map((y) => ({ ...y })),
                        },
                    };
                return {
                    at: x.at,
                    v: {
                        ...x.v,
                        array: (packedOf.get(x.src[1]) || [])
                            .slice(x.src[2], x.src[2] + x.src[3])
                            .map((y) => ({ ...y })),
                    },
                    inPlace: x.v.id === x.src[1],
                };
            });

            const engineOps = new Map(info.engines.map((e) => [e.id, e.ops]));
            const keepEdits = () => fail('IDENTITY_EDITED_STRUCTURE');
            const unEngineCalls = (tree) =>
                mapTree(tree, (b) => {
                    if (!b.type.startsWith('func_') || !engineOps.has(b.type.slice(5))) return undefined;
                    const e = b.type.slice(5);
                    const op = constNumber(b.params[0]);
                    const meta = engineOps.get(e)[op];

                    const padding = (a) =>
                        a == null || (info.v < 3 && a.type === 'text' && a.params?.[0] === '0');
                    if (!meta) keepEdits();
                    const end = 1 + meta.n;
                    if (meta.local) {
                        const cell = b.params[end];
                        if (
                            cell?.type !== 'number' ||
                            !/^zsr_[0-9a-z]+$/.test(cell.id) ||
                            cell.params?.length !== 1 ||
                            !['0', 0].includes(cell.params[0]) ||
                            cell.statements?.length ||
                            extraOf(cell)
                        )
                            keepEdits();
                    }
                    if (!b.params.slice(end + (meta.local ? 1 : 0)).every(padding)) keepEdits();
                    const args = b.params.slice(1, end).map((a) => unEngineCalls(a));
                    return {
                        ...b,
                        type: `func_${meta.id}`,
                        params: meta.t === 'value' ? args : [...args, null],
                    };
                });
            const restored = [];
            let resultSlot = 0;
            for (const e of info.engines) {
                const f = byId.get(e.id);
                if (!f) fail('ENGINE_MISSING');
                const content = contentOf(f),
                    root = content[0][0];
                const value = e.ops[0]?.t === 'value';
                if (
                    content.length !== 1 ||
                    content[0].length !== 1 ||
                    root.type !== (value ? 'function_create_value' : 'function_create')
                )
                    keepEdits();
                if (value) {
                    resultSlot++;
                    const output = root.params?.[3];
                    if (
                        output?.type !== 'value_of_index_from_list' ||
                        output.params[1] !== RESULT_LIST ||
                        constNumber(output.params[3]) !== resultSlot
                    )
                        keepEdits();
                }

                const leaves = [];
                const collect = (rows, lo, hi) => {
                    if (lo === hi) {
                        leaves[lo] = rows || [];
                        return;
                    }
                    const branch = rows?.[0],
                        test = branch?.params?.[0];
                    const cut = constNumber(test?.params?.[2]);
                    if (
                        rows?.length !== 1 ||
                        branch?.type !== 'if_else' ||
                        branch.statements?.length !== 2 ||
                        test?.type !== 'boolean_basic_operator' ||
                        test.params[0]?.type !== `stringParam_${e.id}p0` ||
                        test.params[1] !== 'LESS_OR_EQUAL' ||
                        cut === null ||
                        cut < lo ||
                        cut >= hi
                    )
                        keepEdits();
                    collect(branch.statements[0], lo, cut);
                    collect(branch.statements[1], cut + 1, hi);
                };
                collect(root.statements[0], 0, e.ops.length - 1);
                e.ops.forEach((meta, op) => {
                    const id = meta.id,
                        rows = leaves[op];
                    let init = 0;
                    for (const [k, slot] of meta.l.entries()) {
                        if (String(slot[2] ?? '0') === '0') continue;
                        const line = rows[init++];
                        if (
                            line?.type !== 'set_func_variable' ||
                            line.params[0] !== `${e.id}_${k.toString(36)}` ||
                            line.params[1]?.type !== 'text' ||
                            String(line.params[1].params[0]) !== String(slot[2])
                        )
                            keepEdits();
                    }
                    if (init !== meta.i || (meta.t === 'value') !== value) keepEdits();
                    let result = null;
                    if (value) {
                        const last = rows.at(-1);
                        if (
                            last?.type !== 'change_value_list_index' ||
                            last.params[0] !== RESULT_LIST ||
                            constNumber(last.params[1]) !== resultSlot
                        )
                            keepEdits();
                        result = last.params[2];
                    }
                    const body = rows.slice(init, value ? -1 : undefined);
                    const fields = unpackFields(meta.f);
                    const inputs = fieldInputs({ params: [fields] });
                    const slot = (s) =>
                        meta.l[parseInt(String(s).slice(e.id.length + 1), 36)]?.[0] ??
                        fail('ENGINE_SLOT_UNKNOWN');
                    const back = (v) =>
                        mapTree(v, (b) => {
                            const m = b.type.match(new RegExp(`^stringParam_${e.id}p([0-9a-z]+)$`));
                            if (m)
                                return {
                                    ...b,
                                    type: inputs[parseInt(m[1], 36) - 1] ?? fail('ENGINE_INPUT_UNKNOWN'),
                                };
                            if (LOCAL_BLOCKS.has(b.type) && String(b.params[0]).startsWith(`${e.id}_`)) {
                                return { ...b, params: [slot(b.params[0]), ...back(b.params.slice(1))] };
                            }
                            return undefined;
                        });
                    const head = {
                        ...(meta.t === 'value'
                            ? block(
                                  'function_create_value',
                                  [fields, null, null, unEngineCalls(back(result))],
                                  [unEngineCalls(back(body))],
                                  meta.r ?? nid(),
                              )
                            : block(
                                  'function_create',
                                  [fields, null],
                                  [unEngineCalls(back(body))],
                                  meta.r ?? nid(),
                              )),
                        ...(meta.re || {}),
                    };
                    const locals = meta.l.map(([lid, name, value]) => ({ id: lid, name, value }));
                    restored.push({
                        id,
                        type: meta.t,
                        localVariables: locals,
                        useLocalVariables: meta.u ?? locals.length > 0,
                        content: stringify([[head]]),
                    });
                });
            }
            p.functions = p.functions.filter((f) => !engineOps.has(f.id)).map((f) => reF(f, unEngineCalls));
            p.functions.push(...restored);
            p.objects.forEach((o) => reO(o, unEngineCalls));
            byId = new Map(p.functions.map((f) => [f.id, f]));

            if (info.folds) {
                const dead = info.folds.d.map((t) => parse(t));
                const arity = new Map();
                for (const r of info.folds.f) {
                    const f = byId.get(r.id);
                    if (!f) fail('FOLD_FUNCTION_MISSING');
                    const content = contentOf(f);
                    const root = content[0][0];
                    const fields = unpackFields(r.f0);
                    const inputs = fieldInputs({ params: [fields] });
                    const back = (v, map) => {
                        if (Array.isArray(v)) return v.map((x) => back(x, map));
                        if (typeof v === 'string') {
                            if (v.startsWith('@F')) return `${r.id}${v.slice(2)}`;
                            return /^@\d+$/.test(v)
                                ? (map[Number(v.slice(1))] ?? fail('FOLD_PLACE_UNKNOWN'))
                                : v;
                        }
                        if (!isBlock(v)) return v;
                        const out = { x: 0, y: 0 };
                        for (const [k, x] of Object.entries(v)) {
                            if (k === 'id')
                                out.id = String(x).startsWith('@F')
                                    ? `${r.id}${String(x).slice(2)}`
                                    : String(x).replace('#', nid());
                            else if (k === 'type')
                                out.type =
                                    x === 'func_@F'
                                        ? `func_${r.id}`
                                        : x.startsWith('stringParam_@Fp')
                                          ? `stringParam_${r.id}p${x.slice(15)}`
                                          : x;
                            else out[k] = back(x, map);
                        }
                        return { ...SHAPE, extensions: [], ...out };
                    };
                    let found = 0;
                    const cuts = new Map(
                        r.c.map(([id, s, d, map]) => [
                            id,
                            {
                                s,
                                body: () => {
                                    found += 1;
                                    return back(dead[d], map);
                                },
                            },
                        ]),
                    );
                    const literal = new Map(r.i.flatMap(([i, , , ids]) => ids.map((id) => [id, inputs[i]])));
                    const restore = (v) =>
                        mapTree(v, (b) => {
                            const cut = cuts.get(b.id);
                            const ty = literal.get(b.id);
                            if (!cut && !ty) return undefined;
                            const out = { ...b, params: ty ? [] : restore(b.params) };
                            if (ty) out.type = ty;
                            if (cut)
                                out.statements = b.statements.map((s, k) =>
                                    k === cut.s ? cut.body() : restore(s),
                                );
                            else if (Array.isArray(b.statements))
                                out.statements = b.statements.map((s) => restore(s));
                            return out;
                        });
                    const body = restore(content);

                    if (found !== cuts.size) fail('FOLD_CUT_MISSING');
                    byId.set(r.id, {
                        ...f,
                        content: stringify([
                            [
                                { ...body[0][0], params: [fields, ...body[0][0].params.slice(1)] },
                                ...body[0].slice(1),
                            ],
                            ...body.slice(1),
                        ]),
                    });
                    arity.set(r.id, [inputs.length - r.i.length, r.i.map(([i, v, t]) => ({ i, v, t }))]);
                }
                p.functions = p.functions.map((f) => byId.get(f.id) ?? f);

                const unfoldCalls = (tree) =>
                    mapTree(tree, (b) => {
                        if (!b.type.startsWith('func_') || !arity.has(b.type.slice(5))) return undefined;
                        const id = b.type.slice(5);
                        const [n, folded] = arity.get(id);
                        const args = callArgs(b, byId.get(id).type).map((a) => unfoldCalls(a));
                        if (args.length !== n) return { ...b, params: unfoldCalls(b.params) };
                        const saved = info.ownerArgs?.[`fa:${b.id}`] || [];
                        folded.forEach((x, k) =>
                            args.splice(
                                x.i,
                                0,
                                block(saved[k]?.[1] ?? x.t, [x.v], [], saved[k]?.[0] ?? nid()),
                            ),
                        );
                        return { ...b, params: byId.get(id).type === 'value' ? args : [...args, null] };
                    });
                p.functions = p.functions.map((f) => reF(f, unfoldCalls));
                p.objects.forEach((o) => reO(o, unfoldCalls));
                byId = new Map(p.functions.map((f) => [f.id, f]));
            }

            const members = new Map(info.members);
            const bundleFor = new Map();
            for (const b of info.bundles) bundleFor.set(`${b.object}#${b.name.replace(/\d+$/, '')}`, b.id);
            const colOfIndex = (idxBlock) => {
                if (idxBlock?.type !== 'calc_basic' || idxBlock.params?.[1] !== 'PLUS') return null;
                const k = constNumber(idxBlock.params[2]);
                return Number.isInteger(k) ? k - 1 : null;
            };
            const handleStride = Math.max(stride, 1);
            const handleOwnerOf = (h, paramType, currentOwner) => {
                if (paramType && h?.type === paramType) return currentOwner;
                if (h?.type === 'get_variable' && /^erh/.test(String(h.params?.[0])))
                    return String(h.params[0]).slice(3);

                const n = h?.type === 'number' ? constNumber(h) : null;
                if (n !== null && n % handleStride === 0) return info.owners[n / handleStride] ?? null;
                return null;
            };
            const targetIdOf = (m) => (m.o.k === 'w' ? `${m.o.d}o${m.o.n}` : m.o.id);

            const unHandleCalls = (tree, paramType, currentOwner) =>
                mapTree(tree, (b) => {
                    if (!b.type.startsWith('func_') || !members.has(b.type.slice(5))) return undefined;
                    const repId = b.type.slice(5);
                    const rep = byId.get(repId);
                    const args = callArgs(b, rep.type);
                    const handle = args.at(-1);
                    const owner = handleOwnerOf(handle, paramType, currentOwner);
                    const choices = members.get(repId);
                    const m =
                        handle?.type === 'text' && constNumber(handle) === 0
                            ? choices[0]
                            : owner == null
                              ? null
                              : choices.find((item) => item.owner === owner);
                    if (!m) keepEdits();
                    const inner = args.slice(0, -1).map((a) => unHandleCalls(a, paramType, currentOwner));
                    return makeCall(targetIdOf(m), rep.type, inner, b.id);
                });

            const stateBack = (tree, H, owner) =>
                mapTree(tree, (b) => {
                    const read = b.type === 'value_of_index_from_list' && b.params[1] === STATE_LIST;
                    const write = b.type === 'change_value_list_index' && b.params[0] === STATE_LIST;
                    if (!read && !write) return undefined;
                    const idx = read ? b.params[3] : b.params[1];

                    const lit = constNumber(idx);
                    const col = lit !== null && stride ? (lit - 1) % stride : colOfIndex(idx);
                    const colOwner =
                        lit !== null && stride
                            ? (info.owners[Math.floor((lit - 1) / stride)] ?? null)
                            : col === null
                              ? null
                              : handleOwnerOf(idx.params[0], H, owner);
                    if (colOwner === null)
                        fail(`STATE_ACCESS_UNRESOLVED:${String(idx?.params?.[0]?.type ?? idx?.type)}`);
                    const c = info.columns[col];
                    if (c.lift) return block(c.t || 'text', [String(cell(colOwner, col))], [], b.id);
                    const listId = bundleFor.get(`${colOwner}#${c.g}`);
                    if (!listId) fail('BUNDLE_FOR_OWNER_MISSING');
                    const row = block(
                        lit !== null ? idx.type : idx.params[2].type,
                        [String(c.r)],
                        [],
                        idx.id,
                    );
                    return read
                        ? { ...b, params: [null, listId, null, row, null] }
                        : { ...b, params: [listId, row, stateBack(b.params[2], H, owner), null] };
                });
            const specializeMember = (rep, m) => {
                const target = targetIdOf(m);
                const content = contentOf(rep);
                const root = content[0][0];
                const inputs = fieldInputs(root);
                const H = inputs[inputs.length - 1];
                const owner = m.owner;

                const inputName = (k) =>
                    m.o.k === 'b' ? m.o.in[k] : `stringParam_${target}p${k.toString(36)}`;
                const localId = (k) => (m.o.k === 'b' ? m.o.lv[k] : `${target}_${k.toString(36)}`);
                const rename = (v) =>
                    mapTree(v, (b) => {
                        const mm = b.type.match(new RegExp(`^stringParam_${rep.id}p([0-9a-z]+)$`));
                        if (mm) return { ...b, type: inputName(parseInt(mm[1], 36)) };
                        if (LOCAL_BLOCKS.has(b.type) && String(b.params[0]).startsWith(`${rep.id}_`)) {
                            return {
                                ...b,
                                params: [
                                    localId(parseInt(String(b.params[0]).slice(rep.id.length + 1), 36)),
                                    ...rename(b.params.slice(1)),
                                ],
                            };
                        }
                        return undefined;
                    });
                const body = unHandleCalls(stateBack(content, H, owner), H, owner);

                const dropLast = (field) =>
                    !field
                        ? null
                        : field.params?.[1]
                          ? { ...field, params: [field.params[0], dropLast(field.params[1])] }
                          : field.type === 'function_field_string'
                            ? null
                            : field;
                const head = {
                    ...body[0][0],
                    params: [dropLast(body[0][0].params[0]), ...body[0][0].params.slice(1)],
                };
                const renamed = rename([[head, ...body[0].slice(1)], ...body.slice(1)]);

                const exact = m.o.ids ? withIds(renamed, memberIds(m.o)) : null;
                return {
                    ...rep,
                    id: target,
                    localVariables: rep.localVariables.map((l, k) => ({ ...l, id: localId(k) })),
                    content: stringify(exact ?? renamed),
                };
            };
            const perOwner = [];
            for (const [repId, list] of members) {
                const rep = byId.get(repId);
                if (!rep) fail('SHARED_FUNCTION_MISSING');
                for (const m of list) perOwner.push(specializeMember(rep, m));
            }
            const outsideBack = (t) => unHandleCalls(stateBack(t, null, null), null, null);
            p.functions = p.functions.filter((f) => !members.has(f.id)).map((f) => reF(f, outsideBack));
            p.functions.push(...perOwner);
            p.objects.forEach((o) => reO(o, outsideBack));

            byId = new Map(p.functions.map((f) => [f.id, f]));
            const workerOf = new Map();
            const renumbered = new Map();
            for (const c of info.cohorts) {
                const kept = c.o === undefined ? Array.from({ length: c.n }, (_, n) => n) : c.o;
                if (
                    !Array.isArray(kept) ||
                    !kept.length ||
                    kept.some(
                        (n, i) => !Number.isSafeInteger(n) || n < 0 || n >= c.n || (i && n <= kept[i - 1]),
                    )
                ) {
                    fail('COHORT_OWNERS_INVALID');
                }
                if (c.o !== undefined)
                    c.w.forEach((D) => renumbered.set(D, new Map(kept.map((n, i) => [n, i]))));
                const families = c.w.map((D) => kept.map((n) => `${D}o${n}`));

                for (const id of families.flat()) if (!byId.has(id)) fail('COHORT_FUNCTION_MISSING');
                const models = families.flat().map((id) => byId.get(id));
                const out = outline({ functions: models, objects: [] }, families, SCHEMAS, {
                    dispatchWholeBody: true,
                    factorOwnerBodies: true,
                    workerIds: c.w,
                    allowSingleOwner: true,
                });
                const familyIds = new Set(families.flat());
                p.functions = p.functions.filter((f) => !familyIds.has(f.id));
                p.functions.push(...out.project.functions);
                c.w.forEach((D) => kept.forEach((n, i) => workerOf.set(`${D}o${n}`, [D, i])));
            }
            const toWorkerCalls = (tree) =>
                mapTree(tree, (b) => {
                    if (!b.type.startsWith('func_') || !workerOf.has(b.type.slice(5))) return undefined;
                    const [D, n] = workerOf.get(b.type.slice(5));
                    const arg = info.ownerArgs?.[b.id];
                    const owner =
                        arg === undefined
                            ? text(n)
                            : Array.isArray(arg)
                              ? block(arg[1], [String(n)], [], arg[0])
                              : block('text', [String(n)], [], arg);
                    return { ...b, type: `func_${D}`, params: [owner, ...toWorkerCalls(b.params)] };
                });
            p.functions = p.functions.map((f) => reF(f, toWorkerCalls));
            p.objects.forEach((o) => reO(o, toWorkerCalls));

            const colsByGroup = new Map();
            info.columns.forEach((c, i) => {
                if (!c.lift) colsByGroup.set(`${c.g}#${c.r}`, i);
            });
            const bundlesBack = info.bundles.map((b) => {
                const g = b.name.replace(/\d+$/, '');
                return {
                    ...b,
                    array: b.array.map((x, r) => {
                        const col = colsByGroup.get(`${g}#${r + 1}`);
                        return col === undefined ? x : { ...x, data: cell(b.object, col) };
                    }),
                };
            });

            const removeIds = new Set([STATE_LIST, INFO_LIST, RESULT_LIST]);
            const inPlace = new Map(movedBack.filter((x) => x.inPlace).map((x) => [x.v.id, x.v]));
            const vars = p.variables
                .filter((v) => !removeIds.has(v.id) && !(v.object && /^erh/.test(String(v.id))))
                .map((v) => inPlace.get(v.id) || v);
            [
                ...bundlesBack.map((b, i) => [info.bundleAt?.[i] ?? vars.length, b]),
                ...movedBack.filter((x) => !x.inPlace).map((x) => [x.at, x.v]),
            ]
                .sort((x, y) => x[0] - y[0])
                .forEach(([at, b]) => vars.splice(Math.min(Math.max(at, 0), vars.length), 0, b));
            p.variables = vars;

            if (info.sig?.length) {
                const msgs = (p.messages || []).slice();
                info.sig
                    .slice()
                    .sort((x, y) => x.at - y.at)
                    .forEach((s) => msgs.splice(Math.min(Math.max(s.at, 0), msgs.length), 0, s.m));
                p.messages = msgs;
            }

            const all = stringify(p);
            const fnIds = new Set(p.functions.map((f) => f.id));
            for (const m of all.matchAll(/"func_([A-Za-z0-9_]+?)(?=["\\])/g))
                if (!fnIds.has(m[1])) fail(`LIFT_DANGLING_CALL:${m[1].slice(0, 24)}`);
            if (/"erh[A-Za-z0-9]+"/.test(all) || all.includes(`"${STATE_LIST}"`)) fail('LIFT_IDENTITY_LEFT');

            let prof = info.prof;
            if (prof && renumbered.size) {
                prof = {};
                for (const [key, rate] of Object.entries(info.prof)) {
                    const cut = key.lastIndexOf('|');
                    const map = cut > 0 ? renumbered.get(key.slice(0, cut)) : null;
                    if (!map) {
                        prof[key] = rate;
                        continue;
                    }
                    const next = map.get(Number(key.slice(cut + 1)));
                    if (next !== undefined) prof[`${key.slice(0, cut)}|${next}`] = rate;
                }
            }
            return {
                artifact: p,
                changed: true,
                detail: {
                    functions: p.functions.length,
                    bundles: bundlesBack.length,
                    ...(prof ? { prof } : {}),
                    ...(info.names ? { names: info.names } : {}),
                },
            };
        };

        return { lower: withTrees(lower), lift: withTrees(lift) };
    };

    const diag = { lower: 0, lift: 0, lowerMs: 0, liftMs: 0, kept: 0, last: null };

    const isSavedForm = (project) => {
        const vars = project?.variables;
        if (!Array.isArray(vars)) return false;
        const info = vars.find((v) => v?.id === INFO_LIST);
        const data = info?.variableType === 'list' ? info.array?.[0]?.data : null;
        return typeof data === 'string' && /^\{"v":[23][,}]/.test(data);
    };
    const hasFolds = (project) => {
        const data = project?.variables?.find?.((v) => v?.id === INFO_LIST)?.array?.[0]?.data;
        return typeof data === 'string' && data.includes('"folds":{');
    };

    const callTargetsOf = (infoData) => {
        const info = typeof infoData === 'string' ? JSON_.parse(infoData) : infoData;
        const out = new Map();
        for (const [repId, list] of info?.members || []) {
            const m = list?.[0]?.o;
            if (m?.k === 'w' && typeof m.d === 'string') out.set(String(repId), { id: m.d, kind: 'w' });
            else if (m?.k === 'b' && typeof m.id === 'string')
                out.set(String(repId), { id: m.id, kind: 'b' });
        }
        return out;
    };
    const api = Object.freeze({
        contract: CONTRACT,
        create,
        isSavedForm,
        callTargetsOf,
        STATE_LIST,
        INFO_LIST,
        RESULT_LIST,
        diagnostics: () => ({ ...diag }),
    });
    if (typeof module !== 'undefined' && module.exports) module.exports = api;
    if (typeof window === 'undefined') return;

    // 편집기에서만 필요한 이름과 실제로 저장할 식별자를 구분한다.
    const editorSavedForm = () => {
        try {
            return globalThis.localStorage?.getItem('entryroot.editor-saved-form') === 'on';
        } catch {
            return false;
        }
    };

    let expandOnce = false;
    globalThis[KEY] = Object.freeze({
        ...api,
        editorSavedForm,
        requestExpand: () => {
            expandOnce = true;
        },
    });

    const schemaCache = new Map();
    const schemas = new Proxy(
        {},
        {
            get(_, type) {
                if (typeof type !== 'string') return undefined;
                if (schemaCache.has(type)) return schemaCache.get(type);
                const s = globalThis.Entry?.block?.[type];
                const value = s
                    ? {
                          keys: s.paramsKeyMap || {},
                          defaults: (s.params || []).map((q, i) => s.def?.params?.[i] ?? q.value ?? null),
                          blocks: (s.params || []).flatMap((q, i) => (q.type === 'Block' ? [i] : [])),
                          output:
                              s.skeleton === 'basic_string_field'
                                  ? 'value'
                                  : s.skeleton === 'basic'
                                    ? 'statement'
                                    : s.skeleton,
                          menus: (s.params || []).flatMap((q, i) =>
                              q.type === 'DropdownDynamic' ? [i] : [],
                          ),
                      }
                    : undefined;
                if (value) schemaCache.set(type, value);
                return value;
            },
        },
    );
    let engine = null;
    const ready = () => {
        if (engine) return engine;
        const outline = globalThis[Symbol.for('entryroot.block-data.owner-outline/1')];
        if (outline?.contract !== 'entryroot.block-data.owner-outline/1') return null;
        const [outlineFn, , specializeOwner] = outline.create();
        engine = create({ specializeOwner, outline: outlineFn, schemas });
        return engine;
    };

    const switchedOff = () => {
        try {
            return globalThis.localStorage?.getItem('entryroot.saved-identity') === 'off';
        } catch {
            return false;
        }
    };

    const calls = new Map();
    let runMs = 0;
    let wasRunning = false;
    let frozen = null;
    const countCalls = (schema) => {
        if (!schema || typeof schema.func !== 'function' || schema.func.erCounted) return;
        const original = schema.func;
        const counted = function (...args) {
            if (!this?.initiated) {
                try {
                    const id = String(this.block.type).slice(5);
                    const key = id.startsWith('ers0g') ? `${id}|${this.values?.[0]}` : id;
                    calls.set(key, (calls.get(key) || 0) + 1);
                } catch {
                    /* 세기 실패는 실행에 영향 없게 */
                }
            }
            return original.apply(this, args);
        };
        counted.erCounted = true;
        schema.func = counted;
    };
    const freeze = () => {
        const ticks = (runMs * (globalThis.Entry?.FPS || 60)) / 1000;
        if (ticks < 30 || !calls.size) return;
        const out = {};
        for (const key of [...calls.keys()].sort()) {
            const rate = calls.get(key) / ticks;
            if (rate >= 1 / 64) out[key] = 2 ** Math.round(Math.log2(rate));
        }
        if (Object.keys(out).length) frozen = out;
    };
    const resetProfile = (seed) => {
        calls.clear();
        runMs = 0;
        frozen = seed && typeof seed === 'object' ? seed : null;
    };

    const followRenamedPackages = (profile, artifact) => {
        if (!profile || !Array.isArray(artifact?.functions)) return profile;
        const NAME = /^(ers0g?)([0-9a-f]{24})(.+)$/;
        const present = new Set();
        const owners = new Map();
        for (const fn of artifact.functions) {
            const m = String(fn?.id ?? '').match(NAME);
            if (!m) continue;
            present.add(m[2]);
            const tail = `${m[1]}|${m[3]}`;
            if (!owners.has(tail)) owners.set(tail, new Set());
            owners.get(tail).add(m[2]);
        }
        const candidates = new Map();
        for (const key of Object.keys(profile)) {
            const m = key.split('|')[0].match(NAME);
            if (!m || present.has(m[2])) continue;
            const found = owners.get(`${m[1]}|${m[3]}`);
            if (!found) continue;
            const previous = candidates.get(m[2]);
            candidates.set(
                m[2],
                previous ? new Set([...previous].filter((p) => found.has(p))) : new Set(found),
            );
        }
        const moves = new Map(
            [...candidates].filter(([, next]) => next.size === 1).map(([from, next]) => [from, [...next][0]]),
        );
        if (!moves.size) return profile;
        const out = {};
        for (const [key, rate] of Object.entries(profile)) {
            const m = key.match(/^(ers0g?)([0-9a-f]{24})(.*)$/);
            const next = m && moves.has(m[2]) ? `${m[1]}${moves.get(m[2])}${m[3]}` : key;
            if (!Object.hasOwn(out, next) || next === key) out[next] = rate;
        }
        return out;
    };
    const watch = () => {
        const E = globalThis.Entry;
        countCalls(E?.block?.function_general);
        countCalls(E?.block?.function_value);
        const running = Boolean(E?.engine?.isState?.('run'));
        if (running) runMs += 500;
        else if (wasRunning) freeze();
        wasRunning = running;
        setTimeout(watch, 500);
    };
    watch();
    const nameOwner = () => {
        const owner = globalThis[Symbol.for('entryroot.name-choices/1')];
        return owner?.contract === 'entryroot.name-choices/1' ? owner : null;
    };

    const register = () => {
        const owner = globalThis[Symbol.for('entryroot.artifact-compiler/1')];
        if (
            !owner?.register?.({
                id: 'entryroot.saved-identity/v1',
                immutable: true,
                savedForm: true,
                transform: (artifact) => {
                    const e = ready();
                    if (!e || switchedOff()) return { artifact };
                    const t0 = performance.now();
                    diag.lower += 1;
                    frozen = followRenamedPackages(frozen, artifact);
                    const names = nameOwner()?.snapshot?.() || null;
                    try {
                        return e.lower(
                            artifact,
                            frozen || names
                                ? { ...(frozen ? { callProfile: frozen } : {}), ...(names ? { names } : {}) }
                                : undefined,
                        );
                    } finally {
                        diag.lowerMs = Math.round(performance.now() - t0);
                    }
                },
                reproject: (artifact, context) => {
                    const fresh = !context?.deferNativeDefaults;

                    if (fresh) resetProfile(context?.backupNote?.prof ?? null);
                    if (fresh) nameOwner()?.restore?.(context?.backupNote?.names ?? null);
                    const e = ready();
                    if (!e) return { artifact, changed: false };

                    if (!expandOnce && editorSavedForm() && isSavedForm(artifact) && !hasFolds(artifact)) {
                        diag.kept += 1;
                        if (fresh) {
                            try {
                                const info = JSON_.parse(
                                    artifact.variables.find((v) => v.id === INFO_LIST).array[0].data,
                                );
                                if (info?.prof) resetProfile(info.prof);
                                if (info?.names) nameOwner()?.restore?.(info.names);
                            } catch {
                                /* 기록·이름 모음은 묶기와 표시만 바꾼다 */
                            }
                        }
                        return { artifact, changed: false, detail: { savedForm: 'KEPT' } };
                    }
                    expandOnce = false;
                    const t0 = performance.now();
                    diag.lift += 1;
                    try {
                        const out = e.lift(artifact);
                        if (fresh && out?.detail?.prof) resetProfile(out.detail.prof);
                        if (fresh && out?.detail?.names) nameOwner()?.restore?.(out.detail.names);
                        return out;
                    } catch (error) {
                        if (fresh && error?.message === 'IDENTITY_EDITED_STRUCTURE') {
                            try {
                                globalThis.Entry?.toast?.alert?.(
                                    '순정 블록을 유지했습니다',
                                    '보조 함수의 구조가 바뀌어 편집한 내용을 순정 블록으로 열었습니다. 저장 전 사본에서 실행 결과를 확인해 주세요.',
                                    true,
                                );
                            } catch {}
                        }
                        return {
                            artifact,
                            changed: false,
                            detail: { liftFailed: String(error?.message || error).slice(0, 80) },
                        };
                    } finally {
                        diag.liftMs = Math.round(performance.now() - t0);
                    }
                },
                backupNote: () => {
                    const names = nameOwner()?.snapshot?.() || null;
                    return frozen || names
                        ? { ...(frozen ? { prof: frozen } : {}), ...(names ? { names } : {}) }
                        : null;
                },
                report: (event) => {
                    diag.last = {
                        status: event.status,
                        code: event.code ?? null,
                        detail: event.detail ?? null,
                    };
                    if (event.detail?.cache)
                        diag.recentCache = [...(diag.recentCache || []).slice(-5), event.detail.cache];
                },
            })
        )
            setTimeout(register, 100);
        else globalThis[Symbol.for('entryroot.flow-choices/1')]?.enableStoredProjection?.();
    };
    register();
})();
