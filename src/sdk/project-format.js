'use strict';

(() => {
    const symbol = Symbol.for('entryroot.project-format/1');
    if (globalThis[symbol]) return;
    const structure = globalThis[Symbol.for('entryroot.project-structure/1')];
    if (!structure) return;
    const JSON = globalThis[Symbol.for('entryroot.artifact-compiler/1')]?.ownJSON || globalThis.JSON;
    const schema = 'entryroot.saved-source/1';
    const prefix = '{"schema":"' + schema + '",';
    const collections = ['functions', 'objects', 'variables', 'messages', 'tables'];
    const native = /^[0-9a-z]{4}$/;
    const token = /^(?:string|boolean)Param_(.+)$/;
    const internal = /^(?:ers0|ersfc|er(?:state|info|ret)$|er[ei][nv0-9a-z]|erfp)/;
    const generated =
        /^(?:ers(?:0|fc|hc|c)|erpt1[0-9a-f]{24}[0-9a-z]+$|ertr|erref|lsb|mergeRead\d+$|oc[0-9a-f]{32}$|(?:zcol)?zs_|zsr_)|er(?:f\d[mxospt]|w[0-5])$/;
    const local = /^(?:ers0[\w]+|er[ie][0-9a-z]+|erfpfn)_[\w-]+$|^[\w-]+_ertr[0-9a-f]{48}[a-z]+$/;
    const limit = 500000;
    const requireValid = (ok) => {
        if (!ok) throw new Error('EntryRoot 생성 정보와 작품이 일치하지 않습니다. 원본을 확인해 주세요.');
    };
    const list = (value) => (typeof value === 'string' ? (value === '' ? [] : JSON.parse(value)) : value);
    const asStored = (before, value) => (typeof before === 'string' ? JSON.stringify(value) : value);
    const validId = (value) => typeof value === 'string' && value.length <= 220 && /^[\w.=~-]+$/.test(value);
    const short = (value) => typeof value === 'string' && native.test(value);
    const hash = (text) => {
        let h = 2166136261;
        for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619);
        return h >>> 0;
    };
    const base = 10 * 36 ** 3,
        width = 26 * 36 ** 3;
    const preferred = (key) => (base + (hash(key) % width)).toString(36);
    const blockKey = (owner, id) => 'block/' + owner + '/' + id;

    const slots = new Map();
    function fields(collection, index, names) {
        for (const name of names.split(' ')) slots.set(name, { collection, index });
    }
    fields(
        'variables',
        0,
        'get_variable change_variable set_variable show_variable hide_variable change_value_list_index show_list hide_list',
    );
    fields(
        'variables',
        1,
        'value_of_index_from_list add_value_to_list remove_value_from_list insert_value_to_list length_of_list is_included_in_list',
    );
    fields('messages', 0, 'message_cast message_cast_wait');
    fields('messages', 1, 'when_message_cast');
    fields('objects', 0, 'create_clone is_object_clicked see_angle_object get_block_count');
    fields('objects', 1, 'coordinate_object distance_something locate_object_time');
    fields(
        'tables',
        0,
        'append_row_to_table insert_row_to_table delete_row_from_table set_value_from_table save_current_table get_table_count get_value_from_table calc_values_from_table open_table open_table_wait open_table_chart',
    );
    fields('locals', 0, 'get_func_variable set_func_variable');

    function materialize(source) {
        const project = { ...source };
        for (const key of collections) {
            if (source[key] == null) continue;
            const rows = list(source[key]);
            requireValid(Array.isArray(rows));
            project[key] = rows.map((v) => ({ ...v }));
        }
        return project;
    }
    function finish(project, source) {
        for (const key of collections)
            if (typeof source[key] === 'string') {
                project[key] = asStored(source[key], project[key]);
            }
        return project;
    }
    function marker(project) {
        if (typeof project?.variables === 'string' && !project.variables.includes(schema)) return;
        const variables = list(project?.variables);
        if (!Array.isArray(variables)) return;
        let found;
        for (const item of variables) {
            if (
                item?.variableType !== 'list' ||
                !Array.isArray(item.array) ||
                !short(item.id) ||
                (item.name !== 'EntryRoot 생성 정보' && !item.array[0]?.data?.startsWith?.('{"v":'))
            )
                continue;
            const data = item.array.at(-1)?.data;
            if (typeof data !== 'string' || !data.startsWith(prefix)) continue;
            requireValid(!found && data.length <= 16 * 1024 * 1024);
            const record = JSON.parse(data);
            requireValid(
                record.schema === schema &&
                    record.carrier === item.id &&
                    !item.object &&
                    !item.isCloud &&
                    !item.isRealTime &&
                    record.check === hash(JSON.stringify(record.map)),
            );
            found = record;
        }
        return found;
    }
    function store(project, map, carrier) {
        const data = JSON.stringify({ schema, carrier, map, check: hash(JSON.stringify(map)) });
        requireValid(data.length <= 16 * 1024 * 1024);
        if (map.extra === 'embedded') {
            const item = project.variables.find((v) => v.id === carrier);
            requireValid(item?.variableType === 'list' && item.array.length === 1);
            item.array = [...item.array, { data }];
        } else {
            (project.variables ??= []).push({
                id: carrier,
                name: 'EntryRoot 생성 정보',
                variableType: 'list',
                value: 0,
                object: null,
                visible: false,
                isCloud: false,
                isRealTime: false,
                x: 0,
                y: 0,
                width: 100,
                height: 120,
                array: [{ data }],
            });
        }
    }
    function detach(project, record) {
        const found = project.variables.filter((v) => v.id === record.carrier);
        const { extra } = record.map;
        requireValid(found.length === 1 && ['embedded', 'added', 'absent', 'null'].includes(extra));
        const item = found[0];
        if (extra === 'embedded') {
            requireValid(
                item.array.length === 2 &&
                    record.map.models.some(
                        ([k, id, before]) =>
                            k === 'variables' && id === record.carrier && before === 'erinfo',
                    ),
            );
            item.array = item.array.slice(0, 1);
        } else {
            requireValid(item.array.length === 1 && item.name === 'EntryRoot 생성 정보' && !item.visible);
            project.variables.splice(project.variables.indexOf(item), 1);
            if (!project.variables.length) {
                if (extra === 'absent') delete project.variables;
                else if (extra === 'null') project.variables = null;
            }
        }
    }
    const endings = {
        messages: / · (동기화|적용|매 틱|측정|재설정|복제본 준비)(\d*)$/,
        objects: / · (앞)(\d*)$/,
        variables: / · (상태 묶음)(\d*)$/,
    };
    const display = (key, name) =>
        typeof name === 'string' && endings[key] ? name.replace(endings[key], ' $1$2') : name;
    const fallback = /^EntryRoot 공유 기본값 · [a-z][a-z0-9._-]{0,63}$/;
    function labelCandidates(rows) {
        const groups = new Map();
        for (const { role, collection, model, id } of rows) {
            if (
                role !== 'package-state' ||
                collection !== 'variables' ||
                model.variableType !== 'list' ||
                !model.object ||
                model.name !== 'EntryRoot 상태' ||
                !Array.isArray(model.array)
            )
                continue;
            const labels = new Map();
            for (let i = 0; i + 1 < model.array.length; i++) {
                const name = model.array[i]?.data;
                if (typeof name !== 'string' || !fallback.test(name)) continue;
                if ([-2, 2].some((d) => fallback.test(model.array[i + d]?.data))) labels.set(i, name);
            }
            if (labels.size) groups.set(id, labels);
        }
        return groups;
    }

    function protectData(groups, id, type, params) {
        const index =
            type === 'value_of_index_from_list'
                ? params[3]
                : type === 'change_value_list_index'
                  ? params[1]
                  : null;
        if (
            (index?.type === 'number' || index?.type === 'text') &&
            index.params?.length === 1 &&
            /^[1-9]\d*$/.test(index.params[0]) &&
            !index.statements?.length
        ) {
            groups.get(id).delete(Number(index.params[0]) - 1);
        } else groups.delete(id);
    }

    function forNodes(row, accept) {
        const visit = (node, depth = 0) => {
            requireValid(depth < 40);
            accept(node);
            if (Array.isArray(node._backupParams))
                structure.visit(node._backupParams, (b) => visit(b, depth + 1));
        };
        for (const b of row.nodes) visit(b);
    }
    function reserve(ctx, project) {
        const taken = new Set([
            'self',
            'last',
            'none',
            'true',
            'null',
            'list',
            'next',
            'prev',
            'this',
            'stop',
        ]);
        const blocked = new Set();
        const labels = labelCandidates(ctx.rows);
        const add = (id) => {
            if (short(id)) taken.add(id);
        };
        add(project.interface?.object);
        for (const s of project.scenes || []) add(s.id);
        for (const row of ctx.rows) {
            add(row.id);
            add(row.model.object);
            for (const item of [...(row.model.sprite?.pictures || []), ...(row.model.sprite?.sounds || [])])
                add(item.id);
            for (const v of list(row.model.localVariables) || []) add(v.id?.split('_').at(-1));
            forNodes(row, (b) => {
                add(b.id);
                if (b.type.startsWith('func_')) add(b.type.slice(5));
                const m = token.exec(b.type);
                if (m) add(m[1]);
                const slot = slots.get(b.type);
                for (const params of [b.params, b._backupParams]) {
                    if (!Array.isArray(params)) continue;
                    for (let i = 0; i < params.length; i++) {
                        const p = params[i];
                        if (typeof p !== 'string') continue;
                        add(p);
                        if (['text', 'number', 'function_field_label'].includes(b.type)) continue;
                        const target = ctx.byId.get(p);
                        if (target?.role && (slot?.index !== i || slot.collection !== target.collection))
                            blocked.add(p);
                        if (labels.has(p)) protectData(labels, p, b.type, params);
                    }
                }
            });
        }

        function issue(key) {
            let i = hash(key) % width;
            for (let tries = 0; tries < width; tries++) {
                const id = (base + i).toString(36);
                i = (i + 1) % width;
                if (taken.has(id)) continue;
                taken.add(id);
                return id;
            }
            throw new Error('이 작품에 쓸 수 있는 식별자가 부족합니다.');
        }
        return { blocked, issue, labels };
    }

    function parts(id) {
        const match = /^(.+?)([1-9a-z][0-9a-z]{0,6}|0)$/.exec(id);
        return match ? [match[1], parseInt(match[2], 36)] : [id, -1];
    }
    function blockRuns(row, ctx, omitted, issue, changes, owner) {
        const group = [];
        for (const b of row.nodes) {
            if (!omitted.has(b) || !validId(b.id) || short(b.id) || !generated.test(ctx.readId(b))) continue;
            const [stem, n] = parts(b.id);
            group.push({ b, stem, n });
        }
        group.sort((a, b) => (a.stem < b.stem ? -1 : a.stem > b.stem ? 1 : a.n - b.n));
        const runs = [];
        let last;
        for (const { b, stem, n } of group) {
            const key = blockKey(owner, b.id);
            const id = issue(key);
            if (last && n > 0 && last.stem === stem && last.n + 1 === n && id === preferred(key)) {
                runs.at(-1)[2]++;
            } else runs.push([id, b.id, 1]);
            changes.set(b, id);
            last = { stem, n };
        }
        return runs;
    }

    function plan(project, ctx, omitted) {
        const { blocked, issue, labels } = reserve(ctx, project);
        const map = {
            extra: 'added',
            strategy: 'owner',
            models: [],
            locals: [],
            parameters: [],
            blocks: [],
            labels: [],
        };
        const blocks = new Map(),
            models = new Map(),
            seen = new Set();
        const ordered = ctx.rows
            .filter((r) => ctx.unique(r) && validId(r.id))
            .sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
        let carrier;
        for (const row of ordered) {
            if (!row.role || !internal.test(row.id) || short(row.id) || blocked.has(row.id)) continue;
            const id = issue(row.collection + '/' + row.id);
            const link = [row.collection, id, row.id];
            const name = row.model.name;
            if (display(row.collection, name) !== name) link.push(name);
            map.models.push(link);
            models.set(row.id, id);
            for (const [index, label] of labels.get(row.id) || []) map.labels.push([row.id, index, label]);
            if (row.id === 'erinfo') carrier = id;
        }
        for (const row of ordered) {
            if (!row.key) continue;
            const owner = models.get(row.id) || row.id;
            const runs = blockRuns(row, ctx, omitted, issue, blocks, owner);
            if (runs.length) map.blocks.push([row.collection, owner, runs]);
            if (row.collection !== 'functions') continue;
            const variables = list(row.model.localVariables) || [];
            for (let i = 0; i < variables.length; i++) {
                const id = variables[i].id;
                if (
                    (!models.has(row.id) && !row.localIndices?.includes(i)) ||
                    !validId(id) ||
                    !id.startsWith(row.id + '_') ||
                    !local.test(id)
                )
                    continue;
                map.locals.push([owner + '_' + issue('local/' + id), id]);
            }
            if (!models.has(row.id)) continue;
            for (const b of row.nodes) {
                const id = token.exec(b.type)?.[1];
                if (
                    !id ||
                    short(id) ||
                    !validId(id) ||
                    seen.has(id) ||
                    !omitted.has(b) ||
                    !(id.startsWith(row.id + 'p') || /^ersfc[0-9a-f]{20}(?:body|count)$/.test(id))
                )
                    continue;
                seen.add(id);
                map.parameters.push([issue('parameter/' + id), id]);
            }
        }
        if (carrier) map.extra = 'embedded';
        else {
            carrier = issue('EntryRoot/metadata');
            if (!Object.hasOwn(project, 'variables')) map.extra = 'absent';
            else if (project.variables === null) map.extra = 'null';
        }
        return { map, blocks, carrier };
    }

    function restoreBlocks(map, ctx) {
        const changes = new Map(),
            seen = new Set();
        requireValid(map.strategy === undefined || map.strategy === 'owner');
        let count = 0,
            characters = 0;
        for (const [collection, owner, runs] of map.blocks) {
            const row = ctx.byId.get(owner);
            requireValid(
                (collection === 'objects' || collection === 'functions') &&
                    validId(owner) &&
                    Array.isArray(runs) &&
                    !seen.has(owner) &&
                    (!ctx.byId.has(owner) || row?.collection === collection),
            );
            seen.add(owner);
            const table = new Map();
            for (const [start, id, length] of runs) {
                requireValid(
                    short(start) &&
                        validId(id) &&
                        (generated.test(id) || /^~[0-9a-z]+[=.]/.test(id)) &&
                        Number.isSafeInteger(length) &&
                        length > 0,
                );
                const [stem, n] = parts(id);
                const pos = parseInt(start, 36);
                count += length;
                characters += (id.length + 6) * length;
                requireValid(
                    count <= limit &&
                        characters <= 64 * 1024 * 1024 &&
                        (map.strategy === 'owner' || pos + length <= 36 ** 4) &&
                        (length === 1 || n >= 0),
                );
                if (!row) continue;
                for (let i = 0; i < length; i++) {
                    const oldId = i ? stem + (n + i).toString(36) : id;
                    const key =
                        map.strategy === 'owner'
                            ? i
                                ? preferred(blockKey(owner, oldId))
                                : start
                            : (pos + i).toString(36).padStart(4, '0');
                    requireValid(!table.has(key));
                    table.set(key, oldId);
                }
            }
            for (const b of row?.nodes || []) {
                if (!table.has(b.id)) continue;
                const previous = table.get(b.id);
                requireValid(previous !== null);
                changes.set(b, previous);
                table.set(b.id, null);
            }
        }
        return changes;
    }
    function links(map, ctx, reverse) {
        const references = new Map(),
            params = new Map();
        const aliases = new Set(),
            originals = new Set();
        function add(collection, key, id, name) {
            requireValid(validId(id) && validId(key) && !aliases.has(key) && !originals.has(id));
            aliases.add(key);
            originals.add(id);
            const from = reverse ? key : id,
                to = reverse ? id : key;
            if (collection === 'parameters') {
                requireValid(short(key) && internal.test(id));
                params.set(from, to);
                return;
            }
            if (collection === 'locals') {
                requireValid(/^[\w-]+_[0-9a-z]{4}$/.test(key) && local.test(id));
            } else {
                requireValid(
                    short(key) &&
                        internal.test(id) &&
                        collections.includes(collection) &&
                        !ctx.byId.has(to) &&
                        ctx.byId.get(from)?.collection === collection &&
                        (name == null ||
                            (typeof name === 'string' &&
                                name.length < 1024 &&
                                display(collection, name) !== name)),
                );
            }
            references.set(from, { to, collection, name });
        }
        for (const [collection, key, id, name] of map.models) add(collection, key, id, name);
        for (const [key, id] of map.locals) add('locals', key, id);
        for (const [key, id] of map.parameters) add('parameters', key, id);
        return { references, params };
    }

    function translate(project, ctx, map, blocks, reverse) {
        const { references, params } = links(map, ctx, reverse);
        const labels = new Map();
        for (const [id, index, name] of map.labels || []) {
            requireValid(
                validId(id) &&
                    Number.isSafeInteger(index) &&
                    index >= 0 &&
                    typeof name === 'string' &&
                    fallback.test(name),
            );
            if (!labels.has(id)) labels.set(id, new Map());
            requireValid(!labels.get(id).has(index));
            labels.get(id).set(index, name);
        }
        const resolve = (collection, value) => {
            const entry = references.get(value);
            return entry?.collection === collection ? entry.to : value;
        };
        if (project.interface?.object) {
            project.interface = {
                ...project.interface,
                object: resolve('objects', project.interface.object),
            };
        }
        for (const row of ctx.rows) {
            const { model, id, key, collection } = row;
            const entry = references.get(id);
            if (entry?.collection === collection) {
                model.id = entry.to;
                const cells = labels.get(reverse ? model.id : id);
                if (cells) {
                    requireValid(
                        collection === 'variables' &&
                            model.variableType === 'list' &&
                            Array.isArray(model.array),
                    );
                    model.array = model.array.slice();
                    for (const [index, name] of cells) {
                        const value = name.replace(' · ', ' ');
                        if (model.array[index]?.data === (reverse ? value : name)) {
                            model.array[index] = { ...model.array[index], data: reverse ? name : value };
                        }
                    }
                    labels.delete(reverse ? model.id : id);
                }
                if (entry.name != null) {
                    const label = display(collection, entry.name);
                    if (model.name === (reverse ? label : entry.name))
                        model.name = reverse ? entry.name : label;
                }
            }
            if ((collection === 'variables' || collection === 'tables') && model.object) {
                model.object = resolve('objects', model.object);
            }
            if (!key) continue;
            if (collection === 'functions' && model.localVariables != null) {
                const locals = list(model.localVariables).map((v) => {
                    const next = resolve('locals', v.id);
                    if (next === v.id) return v;
                    requireValid(v.id.startsWith(id + '_') && next.startsWith(model.id + '_'));
                    return { ...v, id: next };
                });
                model.localVariables = asStored(model.localVariables, locals);
            }
            let changed = false;
            forNodes(row, (b) => {
                if (blocks.has(b)) {
                    b.id = blocks.get(b);
                    changed = true;
                }
                if (b.type.startsWith('func_')) {
                    const target = b.type.slice(5);
                    const next = resolve('functions', target);
                    if (target !== next) {
                        b.type = 'func_' + next;
                        changed = true;
                    }
                } else {
                    const m = token.exec(b.type);
                    if (m && params.has(m[1])) {
                        b.type = b.type.slice(0, -m[1].length) + params.get(m[1]);
                        changed = true;
                    }
                }
                const slot = slots.get(b.type);
                if (!slot) return;
                for (const values of [b.params, b._backupParams]) {
                    if (!Array.isArray(values)) continue;
                    const original = values[slot.index];
                    const next = resolve(slot.collection, original);
                    if (next === original) continue;
                    values[slot.index] = next;
                    changed = true;
                }
            });
            if (changed) model[key] = asStored(model[key], row.threads);
        }
        requireValid(!labels.size);
    }

    function summary(map) {
        return {
            schema,
            models: map.models.length,
            names: map.models.filter((v) => v.length === 4).length + (map.labels?.length || 0),
            locals: map.locals.length,
            parameters: map.parameters.length,
            blockIds: map.blocks.reduce((n, row) => n + row[2].reduce((sum, r) => sum + r[2], 0), 0),
        };
    }
    function restore(source) {
        const record = marker(source);
        if (!record) return { project: source };
        const { map } = record;
        requireValid(
            map &&
                [map.models, map.locals, map.parameters, map.blocks, map.labels ?? []].every(
                    (values) => Array.isArray(values) && values.length <= limit,
                ),
        );
        const project = materialize(source);
        detach(project, record);
        const ctx = structure.indexProject(project);
        const blocks = restoreBlocks(map, ctx);
        translate(project, ctx, map, blocks, true);

        const verified = structure.analyze(project);
        for (const [key, , id] of map.models) {
            const row = verified.ctx.byId.get(id);
            requireValid(row?.collection === key && row.role);
        }
        ctx.rows.forEach((row, i) => {
            if (!row.key) return;
            const after = verified.ctx.rows[i];
            row.nodes.forEach((b, j) => {
                if (blocks.has(b)) requireValid(verified.omitted.has(after.nodes[j]));
            });
        });
        return { project: finish(project, source), summary: summary(map) };
    }

    function upgrade(source) {
        if (marker(source)) {
            const { summary } = restore(source);
            return { project: source, status: 'current', summary };
        }
        const possible = collections.some((key) =>
            list(source?.[key])?.some(
                (v) =>
                    internal.test(v?.id) ||
                    ((key === 'objects' || key === 'functions') &&
                        (Array.isArray(v?.script || v?.content) ||
                            /ertr|ershc|erv_|erf\d|erw\d/.test(v?.script || v?.content))),
            ),
        );
        if (!possible) return { project: source, status: 'unchanged' };
        const project = materialize(source);
        const { ctx, omitted } = structure.analyze(project);
        const { map, blocks, carrier } = plan(project, ctx, omitted);
        if (!map.models.length && !blocks.size && !map.locals.length)
            return { project: source, status: 'unchanged' };
        translate(project, ctx, map, blocks, false);
        store(project, map, carrier);
        return { project: finish(project, source), status: 'upgraded', summary: summary(map) };
    }

    Object.defineProperty(globalThis, symbol, { value: Object.freeze({ upgrade, restore }) });
})();
