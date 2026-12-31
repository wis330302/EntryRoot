'use strict';

(() => {
    const data = globalThis[Symbol.for('entryroot.layer-update-data/1')];
    const compiler = globalThis[Symbol.for('entryroot.artifact-compiler/1')];
    if (!data || !compiler?.register) return;
    const { from, to } = data;
    const JSON = compiler.ownJSON ?? globalThis.JSON;
    const matches = (text, mark) => text.length === mark[0] && hash(text) === mark[1];
    const sameModel = (model, mark) => model && matches(semantic(model, JSON.parse(model.content)), mark);
    const active = (context) =>
        context.plans?.find(
            (p) => p.packageId === data.packageId && p.functions.some((f) => f.id === 'ers0' + to + '0000'),
        );
    const needsReinstall = (entry, context) =>
        Boolean(active(context) && entry.variableContainer?.functions_?.['ers0' + from + '0000']);

    const DEFAULTS = Object.freeze({
        movable: null,
        deletable: 1,
        emphasized: false,
        readOnly: null,
        copyable: true,
        assemble: true,
    });
    const normalize = (value) => {
        if (Array.isArray(value)) return value.map(normalize);
        if (!value || typeof value !== 'object') return value;
        const output = Object.create(null);
        for (const key of Object.keys(value).sort()) {
            const item = value[key];
            if (key === 'id' || key === 'x' || key === 'y') continue;
            if (Object.hasOwn(DEFAULTS, key) && item === DEFAULTS[key]) continue;
            if (key === 'extensions' && Array.isArray(item) && item.length === 0) continue;
            output[key] = normalize(item);
        }
        return output;
    };
    const semantic = (model, content) =>
        JSON.stringify({
            type: model.type,
            useLocalVariables: model.useLocalVariables === true,
            localVariables: (model.localVariables || []).map((item) => ({
                id: item?.id,
                name: item?.name,
                value: String(item?.value ?? ''),
            })),
            content: normalize(content),
        });
    const hash = (text) => {
        let left = 0x811c9dc5;
        let right = 0x01000193 ^ text.length;
        for (let index = 0; index < text.length; index += 1) {
            const code = text.charCodeAt(index);
            left = Math.imul(left ^ code, 0x01000193) >>> 0;
            right = Math.imul(right ^ (code + index), 0x5bd1e995) >>> 0;
        }
        return left.toString(16).padStart(8, '0') + right.toString(16).padStart(8, '0');
    };

    const REFERENCE_SLOTS = new Map(
        Object.entries({
            get_variable: 0,
            change_variable: 0,
            set_variable: 0,
            show_variable: 0,
            hide_variable: 0,
            value_of_index_from_list: 1,
            add_value_to_list: 1,
            remove_value_from_list: 1,
            insert_value_to_list: 1,
            change_value_list_index: 0,
            length_of_list: 1,
            is_included_in_list: 1,
            show_list: 0,
            hide_list: 0,
            when_message_cast: 1,
            message_cast: 0,
            message_cast_wait: 0,
            coordinate_object: 1,
            distance_something: 1,
            create_clone: 0,
            reach_something: 1,
            locate: 0,
            locate_object_time: 1,
            see_angle_object: 0,
            check_object_property: 0,
            check_block_execution: 0,
            switch_scope: 0,
            get_func_variable: 0,
            set_func_variable: 0,
            get_value_from_table: 0,
        }),
    );
    const renamer = (from, to) => {
        const part = new RegExp(`(ers0[a-z]?)${from}`, 'g');
        const own = new RegExp(`^ers0[a-z]?${from}`);
        return (artifact) => {
            const names = new Set();
            const note = (id) => {
                if (typeof id === 'string' && own.test(id)) names.add(id);
            };
            for (const item of artifact.variables || []) note(item?.id);
            for (const item of artifact.tables || []) note(item?.id);
            for (const item of artifact.messages || []) note(item?.id);
            for (const item of artifact.objects || []) note(item?.id);
            for (const item of artifact.functions || [])
                for (const local of item?.localVariables || []) note(local?.id);
            const rename = (text) => text.replace(part, `$1${to}`);
            const walk = (value) => {
                if (Array.isArray(value)) return value.map(walk);
                if (!value || typeof value !== 'object') return value;
                const output = Object.create(null);
                for (const [key, item] of Object.entries(value)) {
                    if ((key === 'id' || key === 'type') && typeof item === 'string')
                        output[key] = rename(item);
                    else if (key === 'object' && typeof item === 'string')
                        output[key] = names.has(item) ? rename(item) : item;
                    else if (key === 'params' && Array.isArray(item)) {
                        output[key] = item.map((param, index) =>
                            typeof param === 'string'
                                ? REFERENCE_SLOTS.get(value.type) === index && names.has(param)
                                    ? rename(param)
                                    : param
                                : walk(param),
                        );
                    } else output[key] = walk(item);
                }
                return output;
            };
            const code = (text) => JSON.stringify(walk(JSON.parse(text)));
            const entity = (item, codeKey) =>
                Object.fromEntries(
                    Object.entries(item).map(([key, value]) => [
                        key,
                        key === codeKey && typeof value === 'string'
                            ? code(value)
                            : walk({ [key]: value })[key],
                    ]),
                );
            return renamed(artifact, entity, part, to, names);
        };
    };
    const renamed = (artifact, entity, part, to, names) => ({
        ...artifact,
        functions: artifact.functions.map((item) => entity(item, 'content')),
        objects: Array.isArray(artifact.objects)
            ? artifact.objects.map((item) => entity(item, 'script'))
            : artifact.objects,
        variables: Array.isArray(artifact.variables)
            ? artifact.variables.map((item) => ({
                  ...item,
                  ...(typeof item?.id === 'string' ? { id: item.id.replace(part, `$1${to}`) } : {}),
                  ...(typeof item?.object === 'string' && names.has(item.object)
                      ? { object: item.object.replace(part, `$1${to}`) }
                      : {}),
              }))
            : artifact.variables,
        messages: Array.isArray(artifact.messages)
            ? artifact.messages.map((item) => ({
                  ...item,
                  ...(typeof item?.id === 'string' ? { id: item.id.replace(part, `$1${to}`) } : {}),
              }))
            : artifact.messages,
        ...(Array.isArray(artifact.tables)
            ? {
                  tables: artifact.tables.map((item) => ({
                      ...item,
                      ...(typeof item?.id === 'string' ? { id: item.id.replace(part, `$1${to}`) } : {}),
                  })),
              }
            : {}),
    });
    const keepPlacement = (oldContent, newText) => {
        const next = JSON.parse(newText);
        if (!Array.isArray(oldContent) || !Array.isArray(next)) return newText;
        next.forEach((thread, index) => {
            const before = oldContent[index]?.[0];
            const after = Array.isArray(thread) ? thread[0] : null;
            if (!before || !after || typeof after !== 'object') return;
            for (const key of ['x', 'y']) if (Object.hasOwn(before, key)) after[key] = before[key];
        });
        return JSON.stringify(next);
    };

    const relayoutBundle = (item, layout) => {
        const cells = Array.isArray(item?.array) ? item.array : null;
        if (!cells || cells.length !== layout.from.length * 2) return null;
        const values = new Map();
        for (let at = 0; at < layout.from.length; at += 1) {
            if (cells[at * 2]?.data !== layout.from[at]) return null;
            values.set(layout.from[at], cells[at * 2 + 1]);
        }
        return {
            ...item,
            array: layout.to.flatMap(([name, initial]) => [
                { data: name },
                values.has(name) ? values.get(name) : { data: initial },
            ]),
        };
    };

    const rebindOwners = (model, known) => {
        const fx = model.id;
        const record = JSON.parse(model.content);
        const head = record?.[0]?.[0];
        if (record.length !== 1 || record[0].length !== 1 || head?.type !== 'function_create') return null;
        const pattern = new RegExp('ers0r' + to + '[0-9a-f]{24}' + data.objectBundle.anchor, 'g');
        let serial = 0;
        const visit = (list) => {
            if (list.length === 1 && list[0]?.type === 'if_else') {
                const test = list[0].params?.[0];
                if (
                    test?.type === 'boolean_basic_operator' &&
                    test.params[0]?.type === 'stringParam_' + fx + 'p0' &&
                    test.params[1] === 'LESS_OR_EQUAL' &&
                    /^\d+$/.test(String(test.params[2]?.params?.[0])) &&
                    list[0].statements?.length === 2
                ) {
                    return [{ ...list[0], statements: list[0].statements.map(visit) }];
                }
            }
            const raw = JSON.stringify(list);
            const bundles = [...new Set(raw.match(pattern) || [])];
            const text = JSON.stringify(
                normalize(JSON.parse(raw.replaceAll(fx, '@F').replace(pattern, '@O').replaceAll(to, '@P'))),
            );
            if (bundles.length !== 1 || !known.has(bundles[0]) || !matches(text, data.assignment.old)) {
                throw Error('LAYER_ASSIGNMENT_CHANGED');
            }
            return JSON.parse(
                JSON.stringify(data.assignment.leaf)
                    .replaceAll('@F', fx)
                    .replaceAll('@O', bundles[0])
                    .replaceAll('@P', to),
                (k, v) =>
                    v && typeof v === 'object' && typeof v.type === 'string'
                        ? { id: fx.slice(-16) + 'cb' + (serial++).toString(36), ...v }
                        : v,
            );
        };
        head.statements[0] = visit(head.statements[0]);
        return { ...model, content: JSON.stringify(record) };
    };
    const change = (source, plan) => {
        if (JSON.stringify(source).includes(to)) throw Error('LAYER_TARGET_IN_USE');
        const prefix = 'ers0' + to,
            shared = 'ers0s' + to;
        const owners = new RegExp('^ers0g' + to + '[0-9a-f]{24}000m$');
        const bundled = new RegExp('^ers0r' + to + '[0-9a-f]{24}' + data.objectBundle.anchor + '$');
        const next = renamer(from, to)(source);
        const known = new Set();
        let limits = false,
            state = false;
        next.variables = next.variables.map((v) => {
            if (v.id === shared + data.list.suffix) {
                if (limits || v.variableType !== 'list' || v.array?.length !== data.list.length)
                    throw Error('LAYER_LIST_CHANGED');
                limits = true;
                return { ...v, array: [...v.array, { data: data.list.append }] };
            }
            const global = v.id === shared + data.sharedBundle.suffix;
            if (!global && !bundled.test(v.id)) return v;
            const result = relayoutBundle(v, global ? data.sharedBundle : data.objectBundle);
            if (!result || known.has(v.id) || v.variableType !== 'list') throw Error('LAYER_STATE_CHANGED');
            known.add(v.id);
            state ||= global;
            return result;
        });
        if (!limits || !state) throw Error('LAYER_LIST_INCOMPLETE');
        const placed = new Set();
        next.functions = next.functions.map((model, i) => {
            if (owners.test(model.id)) {
                const fresh = rebindOwners(model, known);
                if (!fresh) throw Error('LAYER_OWNERS_UNKNOWN');
                return fresh;
            }
            const suffix = model.id.slice(-4);
            if (model.id !== prefix + suffix || !Object.hasOwn(data.replace, suffix)) return model;
            const [before, after] = data.replace[suffix];
            if (placed.has(model.id) || !sameModel(source.functions[i], before))
                throw Error('LAYER_SOURCE_CHANGED_' + suffix);
            placed.add(model.id);
            const fresh = plan.preparedModel(model.id);
            if (!sameModel(fresh, after)) throw Error('LAYER_TEMPLATE_CHANGED_' + suffix);
            return { ...model, ...fresh, content: keepPlacement(JSON.parse(model.content), fresh.content) };
        });
        if (!placed.has(prefix + '0000')) throw Error('LAYER_STEP_MISSING');
        const helper = prefix + '0011';
        if (next.functions.some((model) => model.content.includes('"func_' + helper + '"'))) {
            const fresh = plan.preparedModel(helper);
            if (!sameModel(fresh, data.helper)) throw Error('LAYER_REFRESH_MISSING');
            next.functions.push(fresh);
        }
        return next;
    };
    const reinstall = (source, context) => {
        const plan = active(context);
        const original = { artifact: source, changed: false, detail: { status: 'UNCHANGED' } };
        if (
            !plan ||
            typeof context.approved !== 'function' ||
            !context.approved() ||
            !source.functions?.some((m) => m.id === 'ers0' + from + '0000')
        )
            return original;
        try {
            const artifact = change(source, plan);
            return { artifact, changed: true, detail: { status: 'UPGRADED', from: [from] } };
        } catch (error) {
            return {
                ...original,
                detail: {
                    status: 'BLOCKED',
                    code: error.message,
                    notice: '카메라 블록과 저장한 설정을 모두 확인할 수 없어 이전 버전을 유지했습니다.',
                },
            };
        }
    };

    const specification = {
        id: 'entryroot.camera-layer-update/v1',
        immutable: true,
        transform: (artifact) => ({ artifact }),
        needsReinstall,
        reinstall,
    };
    let attempts = 0;
    const attach = () => {
        if (compiler.register(specification) || ++attempts > 1200) return;
        setTimeout(attach, 25);
    };
    attach();
})();
