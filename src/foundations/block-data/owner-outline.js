'use strict';

(() => {
    const JSON = globalThis[Symbol.for('entryroot.artifact-compiler/1')]?.ownJSON ?? globalThis.JSON;
    const CONTRACT = 'entryroot.block-data.owner-outline/1';

    const LEGACY_LABEL = '공유 연결';
    const KEY = Symbol.for(CONTRACT);
    if (globalThis[KEY]?.contract === CONTRACT) return;

    const create = () => {
        const clone = (value) => JSON.parse(JSON.stringify(value));
        const key = JSON.stringify;
        const identities = new Map();
        const digest = (value) => {
            const serialized = key(value);
            if (!identities.has(serialized))
                identities.set(serialized, crypto.randomUUID().replaceAll('-', '').slice(0, 20));
            return identities.get(serialized);
        };
        const assert = {
            ok(value, message) {
                if (!value) throw new Error(message || 'CANDIDATE_ASSERT');
            },
            equal(a, b, message) {
                this.ok(a === b, message);
            },
            deepEqual(a, b, message) {
                this.ok(key(a) === key(b), message);
            },
        };
        const Buffer = { byteLength: (value) => new TextEncoder().encode(value).length };
        const outline = function outline(project, families, schemas, options = {}) {
            if (options.workerIds)
                assert.ok(
                    Array.isArray(options.workerIds) &&
                        options.workerIds.length === families.length &&
                        options.workerIds.every((id) => typeof id === 'string' && id.length > 0) &&
                        new Set(options.workerIds).size === options.workerIds.length,
                    'WORKER_IDENTITIES_INVALID',
                );
            assert.ok(
                !options.mergeSignatures || options.dispatchWholeBody === true,
                'MERGED_SIGNATURE_REQUIRES_WHOLE_BODY',
            );
            assert.ok(
                !options.factorOwnerBodies || (options.dispatchWholeBody && !options.mergeSignatures),
                'FACTOR_REQUIRES_UNIFORM_SIGNATURES',
            );

            const inputText = key(project);
            const byId = new Map(project.functions.map((f) => [f.id, f]));
            assert.equal(byId.size, project.functions.length, 'DUPLICATE_SOURCE_FUNCTION_ID');
            const identity = (value) =>
                digest(options.namespace === undefined ? value : [options.namespace, value]);
            const members = new Map();
            const groups = families.map((ids, index) => {
                assert.ok(ids.length > 1 || (options.allowSingleOwner === true && ids.length === 1));
                const models = ids.map((id) => {
                    assert.ok(byId.has(id), `MISSING_FUNCTION:${id}`);
                    return byId.get(id);
                });
                const group = { index, ids, models, id: options.workerIds?.[index] || `ls${identity(ids)}` };
                assert.ok(!byId.has(group.id), 'GENERATED_FUNCTION_ID_COLLISION');
                ids.forEach((id, owner) => {
                    assert.ok(!members.has(id));
                    members.set(id, { group, owner });
                });
                return group;
            });
            const count = groups[0].ids.length;
            assert.ok(
                groups.every((g) => g.ids.length === count),
                'OWNER_DOMAIN_MISMATCH',
            );
            const helpers = new Map();
            let serial = 0;
            const blockPrefix = `lsb${identity(families).slice(0, 12)}`;
            const node = (type, params = [], statements = []) => ({
                id: `${blockPrefix}${++serial}`,
                type,
                params,
                statements,
            });
            const text = (value) => node('text', [String(value)]);
            const param = (id, n) => node(`stringParam_${id}p${n.toString(36)}`);
            const call = (id, args, type = 'normal') =>
                node(`func_${id}`, type === 'normal' ? [...args, null] : args);
            const native = (type, args, statements = []) => {
                const schema = schemas[type];
                assert.ok(schema, `SCHEMA_MISSING:${type}`);
                const params = clone(schema.defaults);
                for (const [name, value] of Object.entries(args)) {
                    assert.ok(Number.isInteger(schema.keys[name]), `SLOT_MISSING:${type}:${name}`);
                    params[schema.keys[name]] = value;
                }
                return node(type, params, statements);
            };
            const local = (id) => native('get_func_variable', { VARIABLE: `${id}_0` });
            const setLocal = (id, value) =>
                native('set_func_variable', { VARIABLE: `${id}_0`, VALUE: value });
            const resultValue = (id) =>
                options.resultList
                    ? native('value_of_index_from_list', {
                          LIST: options.resultList,
                          INDEX: text(options.resultIndex),
                      })
                    : local(id);
            const setResult = (id, value) =>
                options.resultList
                    ? native('change_value_list_index', {
                          LIST: options.resultList,
                          INDEX: text(options.resultIndex),
                          DATA: value,
                      })
                    : setLocal(id, value);

            const shapeOf = (model) => {
                const parts = [];
                for (let f = JSON.parse(model.content)[0][0].params[0]; f; f = f.params[1]) {
                    parts.push(f.type === 'function_field_label' ? { label: f.params[0] } : { input: true });
                }
                return parts;
            };
            const legacyShape = (parts) =>
                parts.length > 0 && parts.every((p) => p.input || p.label === LEGACY_LABEL);
            const shapeFor = (models) => {
                const most = Math.max(...models.map((m) => shapeOf(m).filter((p) => p.input).length));
                const full = models.map(shapeOf).filter((s) => s.filter((p) => p.input).length === most);
                return full.find((s) => !legacyShape(s)) || full[0];
            };
            const define = (
                id,
                inputs,
                body,
                result = null,
                locals = [],
                shape = [{ label: LEGACY_LABEL }],
            ) => {
                const parts = [];
                let next = 1,
                    owner = false;
                for (const part of shape) {
                    if (!part.input) {
                        parts.push(part);
                        continue;
                    }
                    if (!owner) {
                        parts.push({ param: 0 });
                        owner = true;
                    }
                    if (next < inputs) parts.push({ param: next++ });
                }
                if (!owner) parts.push({ param: 0 });
                while (next < inputs) parts.push({ param: next++ });
                let fields = null;
                for (let i = parts.length - 1; i >= 0; i--) {
                    fields =
                        parts[i].param === undefined
                            ? node('function_field_label', [parts[i].label, fields])
                            : node('function_field_string', [param(id, parts[i].param), fields]);
                }
                return {
                    id,
                    type: result ? 'value' : 'normal',
                    useLocalVariables: locals.length > 0,
                    localVariables: locals,
                    content: key([
                        [
                            result
                                ? node('function_create_value', [fields, null, null, result], [body])
                                : node('function_create', [fields, null], [body]),
                        ],
                    ]),
                };
            };
            const dispatch = (id, start, end, leaf) => {
                if (start === end) return leaf(start);
                const middle = Math.floor((start + end) / 2);
                return [
                    native(
                        'if_else',
                        {
                            BOOL: native('boolean_basic_operator', {
                                LEFTHAND: param(id, 0),
                                OPERATOR: 'LESS_OR_EQUAL',
                                RIGHTHAND: text(middle),
                            }),
                        },
                        [dispatch(id, start, middle, leaf), dispatch(id, middle + 1, end, leaf)],
                    ),
                ];
            };

            const executionKey = (value) => {
                if (Array.isArray(value)) return value.map(executionKey);
                if (!value || typeof value !== 'object') return value;
                if (value.type)
                    return {
                        type: value.type,
                        params: executionKey(value.params),
                        statements: executionKey(value.statements || []),
                    };
                return value;
            };
            let factoredBlocks = 0;
            const factoredDispatch = (id, bodies, start = 0) => {
                if (bodies.length === 1) return bodies[0];
                const same = (values) =>
                    values.every((v) => key(executionKey(v)) === key(executionKey(values[0])));
                const remaining = bodies.map((body) => body.slice()),
                    prefix = [],
                    suffix = [];
                while (remaining.every((body) => body.length) && same(remaining.map((body) => body[0]))) {
                    prefix.push(remaining[0][0]);
                    remaining.forEach((body) => body.shift());
                    factoredBlocks += remaining.length - 1;
                }
                while (remaining.every((body) => body.length) && same(remaining.map((body) => body.at(-1)))) {
                    suffix.unshift(remaining[0].at(-1));
                    remaining.forEach((body) => body.pop());
                    factoredBlocks += remaining.length - 1;
                }
                if (remaining.every((body) => body.length === 0)) return [...prefix, ...suffix];

                if (remaining.every((body) => body.length === remaining[0].length)) {
                    const anchor = remaining[0].findIndex((_, i) => same(remaining.map((body) => body[i])));
                    if (anchor >= 0) {
                        factoredBlocks += remaining.length - 1;
                        return [
                            ...prefix,
                            ...factoredDispatch(
                                id,
                                remaining.map((body) => body.slice(0, anchor)),
                                start,
                            ),
                            remaining[0][anchor],
                            ...factoredDispatch(
                                id,
                                remaining.map((body) => body.slice(anchor + 1)),
                                start,
                            ),
                            ...suffix,
                        ];
                    }
                }
                const leftCount = Math.ceil(remaining.length / 2),
                    middle = start + leftCount - 1;
                return [
                    ...prefix,
                    native(
                        'if_else',
                        {
                            BOOL: native('boolean_basic_operator', {
                                LEFTHAND: param(id, 0),
                                OPERATOR: 'LESS_OR_EQUAL',
                                RIGHTHAND: text(middle),
                            }),
                        },
                        [
                            factoredDispatch(id, remaining.slice(0, leftCount), start),
                            factoredDispatch(id, remaining.slice(leftCount), start + leftCount),
                        ],
                    ),
                    ...suffix,
                ];
            };
            const bodyOnly = (model) => {
                const content = JSON.parse(model.content);
                assert.equal(content.length, 1, 'EXTRA_FUNCTION_THREAD');
                assert.equal(content[0].length, 1, 'EXTRA_FUNCTION_ROOT');
                assert.ok(model.type === 'normal' || model.type === 'value', 'FUNCTION_KIND_UNCLASSIFIED');
                assert.equal(
                    content[0][0].type,
                    model.type === 'value' ? 'function_create_value' : 'function_create',
                    'FUNCTION_ROOT_KIND_DIFFERS',
                );
                return content[0][0].statements[0];
            };
            const inputIds = (model) => {
                const ids = [];
                let field = JSON.parse(model.content)[0][0].params[0];
                while (field) {
                    if (field.type === 'function_field_string')
                        ids.push(field.params[0].type.slice('stringParam_'.length));
                    else assert.equal(field.type, 'function_field_label', 'STRING_INPUTS_ONLY');
                    field = field.params[1];
                }
                return ids;
            };
            for (const group of groups) {
                assert.ok(
                    group.models.every((model) => model.type === group.models[0].type),
                    'FUNCTION_KINDS_DIFFER',
                );
                group.value = group.models[0].type === 'value';
                assert.ok(
                    !group.value || (options.dispatchWholeBody === true && !options.mergeSignatures),
                    'VALUE_REQUIRES_UNIFORM_WHOLE_BODY',
                );
                group.inputs = group.models.map(inputIds);
                if (!options.mergeSignatures) {
                    assert.ok(
                        group.inputs.every((i) => i.length === group.inputs[0].length),
                        'INPUT_COUNT_DIFFERS',
                    );
                    group.models.forEach((model) =>
                        assert.deepEqual(
                            model.localVariables.map(({ id, ...rest }) => rest),
                            group.models[0].localVariables.map(({ id, ...rest }) => rest),
                            'LOCAL_DEFINITIONS_DIFFER',
                        ),
                    );
                }
                group.inputCount = Math.max(...group.inputs.map((inputs) => inputs.length));
                group.locals = [];
                group.localMaps = group.models.map(
                    (model) =>
                        new Map(
                            model.localVariables.map((local, index) => {
                                const mapped = `${group.id}_${(options.mergeSignatures ? group.locals.length : index).toString(36)}`;
                                if (options.mergeSignatures) group.locals.push({ ...local, id: mapped });
                                return [local.id, mapped];
                            }),
                        ),
                );
                if (!options.mergeSignatures)
                    group.locals = group.models[0].localVariables.map((local, index) => ({
                        ...local,
                        id: `${group.id}_${index.toString(36)}`,
                    }));
                group.bodies = group.models.map(bodyOnly);
                group.shape = shapeFor(group.models);
            }
            const callParams = (target, params) => {
                if (!options.mergeSignatures) return [text(target.owner), ...params];
                assert.equal(
                    params.length,
                    target.group.inputs[target.owner].length + 1,
                    'CALL_ARITY_DIFFERS',
                );
                assert.equal(params.at(-1), null, 'CALL_TERMINATOR_DIFFERS');

                return [
                    text(target.owner),
                    ...params.slice(0, -1),
                    ...Array.from({ length: target.group.inputCount - params.length + 1 }, () => text(0)),
                    null,
                ];
            };
            const workers = groups.map((group) => {
                if (options.dispatchWholeBody === true || options.wholeBodyGroups?.includes(group.index)) {
                    assert.ok(!byId.has(group.id), 'GENERATED_FUNCTION_ID_COLLISION');

                    const bind = (value, owner) => {
                        if (!value || typeof value !== 'object') return value;
                        if (Array.isArray(value)) return value.map((v) => bind(v, owner));
                        const out = Object.fromEntries(
                            Object.entries(value).map(([k, v]) => [k, bind(v, owner)]),
                        );
                        if (!value.type) return out;
                        out.id =
                            (value.type === 'text' && String(value.id).startsWith('erref1_')
                                ? 'erref1_'
                                : '') + `${blockPrefix}${++serial}`;
                        if (value.type.startsWith('stringParam_')) {
                            const index = group.inputs[owner].indexOf(
                                value.type.slice('stringParam_'.length),
                            );
                            assert.ok(index >= 0, 'PARAMETER_OWNER_UNKNOWN');
                            out.type = `stringParam_${group.id}p${(index + 1).toString(36)}`;
                        } else if (value.type.startsWith('func_') && members.has(value.type.slice(5))) {
                            const target = members.get(value.type.slice(5));
                            out.type = `func_${target.group.id}`;
                            out.params = callParams(target, out.params);
                            if (options.factorOwnerBodies && target.owner === owner)
                                out.params[0] = param(group.id, 0);
                        } else if (
                            ['get_func_variable', 'set_func_variable', 'change_func_variable'].includes(
                                value.type,
                            )
                        ) {
                            const slot = schemas[value.type].keys.VARIABLE;
                            const index = group.models[owner].localVariables.findIndex(
                                (l) => l.id === value.params[slot],
                            );
                            assert.ok(index >= 0, 'LOCAL_OWNER_UNKNOWN');
                            out.params[slot] = group.localMaps[owner].get(value.params[slot]);
                        }
                        return out;
                    };
                    let result = null;
                    if (group.value) {
                        const results = group.models.map((model, owner) =>
                            bind(JSON.parse(model.content)[0][0].params[3], owner),
                        );
                        assert.ok(
                            results[0] &&
                                results.every(
                                    (value) => key(executionKey(value)) === key(executionKey(results[0])),
                                ),
                            'VALUE_RETURNS_DIFFER',
                        );
                        result = results[0];
                    }
                    return define(
                        group.id,
                        group.inputCount + 1,
                        options.factorOwnerBodies
                            ? factoredDispatch(
                                  group.id,
                                  group.bodies.map((body, owner) => bind(body, owner)),
                              )
                            : dispatch(group.id, 0, count - 1, (owner) => bind(group.bodies[owner], owner)),
                        result,
                        group.locals,
                        group.shape,
                    );
                }
                const zip = (values) => {
                    const first = values[0];
                    if (Array.isArray(first)) {
                        assert.ok(
                            values.every((v) => Array.isArray(v) && v.length === first.length),
                            'ARRAY_SHAPE_DIFFERS',
                        );
                        return first.map((_, i) => zip(values.map((v) => v[i])));
                    }
                    if (!first || typeof first !== 'object') {
                        assert.ok(
                            values.every((v) => key(v) === key(first)),
                            `UNPROVEN_LITERAL_DIFFERENCE:${String(first)}`,
                        );
                        return first;
                    }
                    assert.ok(first.type, 'NON_BLOCK_OBJECT');

                    if (
                        options.ownerLiteralParameter === true &&
                        values.every(
                            (v, owner) =>
                                v.type === 'text' && v.params?.length === 1 && v.params[0] === String(owner),
                        )
                    )
                        return param(group.id, 0);
                    if (first.type.startsWith('stringParam_')) {
                        const indices = values.map((v, owner) =>
                            group.inputs[owner].indexOf(v.type.slice('stringParam_'.length)),
                        );
                        assert.ok(
                            indices[0] >= 0 && indices.every((i) => i === indices[0]),
                            'PARAMETER_MAP_DIFFERS',
                        );
                        return param(group.id, indices[0] + 1);
                    }
                    if (first.type.startsWith('func_') && members.has(first.type.slice(5))) {
                        const called = values.map((v) => members.get(v.type.slice(5)));
                        assert.ok(
                            called.every((c, owner) => c && c.group === called[0].group && c.owner === owner),
                            'CALL_BINDING_DIFFERS',
                        );
                        return call(called[0].group.id, [
                            param(group.id, 0),
                            ...zip(values.map((v) => v.params)).slice(0, -1),
                        ]);
                    }
                    assert.ok(
                        values.every((v) => v.type === first.type),
                        `BLOCK_TYPE_DIFFERS:${first.type}`,
                    );
                    if (
                        ['get_func_variable', 'set_func_variable', 'change_func_variable'].includes(
                            first.type,
                        )
                    ) {
                        const slot = schemas[first.type].keys.VARIABLE;
                        const indices = values.map((v, owner) =>
                            group.models[owner].localVariables.findIndex((l) => l.id === v.params[slot]),
                        );
                        assert.ok(
                            indices[0] >= 0 && indices.every((i) => i === indices[0]),
                            'LOCAL_MAP_DIFFERS',
                        );
                        const replaced = values.map((v) => ({
                            ...v,
                            params: v.params.map((p, i) =>
                                i === slot ? `${group.id}_${indices[0].toString(36)}` : p,
                            ),
                        }));
                        return node(
                            first.type,
                            zip(replaced.map((v) => v.params)),
                            zip(values.map((v) => v.statements)),
                        );
                    }
                    const schema = schemas[first.type];
                    const differingMenus = (schema?.menus || []).filter((i) =>
                        values.some((v) => v.params[i] !== first.params[i]),
                    );
                    if (differingMenus.length) {
                        assert.ok(
                            values.every((v) => v.statements.length === 0),
                            'CAPTURED_BRANCH_NOT_SUPPORTED',
                        );
                        const blocks = schema.blocks;
                        const template = values.map((v) =>
                            v.params.map((p, i) =>
                                blocks.includes(i) ? { argument: blocks.indexOf(i) + 1 } : p,
                            ),
                        );
                        const helperKey = key({ type: first.type, params: template });
                        let helper = helpers.get(helperKey);
                        if (!helper) {
                            const id = `la${identity(helperKey)}`;
                            assert.ok(!byId.has(id), 'GENERATED_FUNCTION_ID_COLLISION');
                            const isValue = schema.output === 'value';
                            assert.ok(
                                isValue || schema.output === 'statement',
                                `OUTPUT_SHAPE_UNPROVEN:${first.type}`,
                            );
                            const body = dispatch(id, 0, count - 1, (owner) => {
                                const raw = node(
                                    first.type,
                                    clone(values[owner].params).map((p, i) =>
                                        blocks.includes(i) ? param(id, blocks.indexOf(i) + 1) : p,
                                    ),
                                );
                                return [isValue ? setResult(id, raw) : raw];
                            });
                            helper = define(
                                id,
                                blocks.length + 1,
                                body,
                                isValue ? resultValue(id) : null,
                                isValue && !options.resultList
                                    ? [{ id: `${id}_0`, name: '반환값', value: '0' }]
                                    : [],
                                group.shape.filter((part) => !part.input),
                            );
                            helpers.set(helperKey, helper);
                        }
                        return call(
                            helper.id,
                            [param(group.id, 0), ...blocks.map((i) => zip(values.map((v) => v.params[i])))],
                            helper.type,
                        );
                    }
                    const merged = node(
                        first.type,
                        zip(values.map((v) => v.params)),
                        zip(values.map((v) => v.statements)),
                    );
                    if (first.type === 'text' && values.every((v) => String(v.id).startsWith('erref1_'))) {
                        merged.id = `erref1_${merged.id}`;
                    }
                    return merged;
                };
                return define(
                    group.id,
                    group.inputs[0].length + 1,
                    zip(group.bodies),
                    null,
                    group.models[0].localVariables.map((l, i) => ({
                        ...l,
                        id: `${group.id}_${i.toString(36)}`,
                    })),
                    group.shape,
                );
            });
            const rewriteCalls = (value) => {
                if (Array.isArray(value)) return value.map(rewriteCalls);
                if (!value || typeof value !== 'object') return value;
                const rewritten = Object.fromEntries(
                    Object.entries(value).map(([k, v]) => [k, rewriteCalls(v)]),
                );
                const target = members.get(String(value.type || '').slice(5));
                if (value.type?.startsWith('func_') && target) {
                    rewritten.type = `func_${target.group.id}`;
                    rewritten.params = callParams(target, rewritten.params);
                }
                return rewritten;
            };
            const result = clone(project);
            result.functions = result.functions
                .filter((f) => !members.has(f.id))
                .map((f) => ({ ...f, content: key(rewriteCalls(JSON.parse(f.content))) }));
            result.functions.push(...workers, ...helpers.values());
            result.objects.forEach((o) => {
                o.script = key(rewriteCalls(JSON.parse(o.script)));
            });
            assert.equal(key(project), inputText, 'SOURCE_CHANGED');
            return {
                project: result,
                facts: {
                    removed: members.size,
                    workers: workers.length,
                    accessors: helpers.size,
                    factoredBlocks,
                    selection:
                        options.dispatchWholeBody === true
                            ? 'whole-body'
                            : options.wholeBodyGroups?.length
                              ? 'mixed-boundary'
                              : 'per-access',
                    beforeFunctionBytes: Buffer.byteLength(key(project.functions)),
                    afterFunctionBytes: Buffer.byteLength(key(result.functions)),
                    beforeFunctions: project.functions.length,
                    afterFunctions: result.functions.length,
                    scope: 'Frozen owner cohort, native references retained; not product lowering, migration, incremental binding or full equivalence proof.',
                },
            };
        };
        const specializeOwner = function specializeOwner(
            models,
            owner,
            targets,
            schemas,
            captures = new Map(),
            verifySource = true,
            readSource = (model) => JSON.parse(model.content),
        ) {
            assert.ok(Number.isInteger(owner) && owner >= 0, 'OWNER_INVALID');
            const before = verifySource ? key(models) : null;
            const byId = new Map(models.map((model) => [model.id, model]));
            const output = [];
            for (const [id, targetId] of targets) {
                assert.ok(byId.has(id) && !byId.has(targetId), 'SPECIALIZATION_ID_INVALID');
                const model = byId.get(id),
                    root = readSource(model);
                assert.ok(
                    root.length === 1 &&
                        root[0].length === 1 &&
                        root[0][0].type ===
                            (model.type === 'value' ? 'function_create_value' : 'function_create'),
                    'FUNCTION_ROOT_REQUIRED',
                );
                const inputs = [];
                for (let field = root[0][0].params[0]; field; field = field.params[1]) {
                    assert.ok(
                        ['function_field_string', 'function_field_label'].includes(field.type),
                        'INPUT_KIND_UNCLASSIFIED',
                    );
                    if (field.type === 'function_field_string') inputs.push(field.params[0].type);
                }
                assert.ok(inputs.length, 'OWNER_INPUT_MISSING');
                const locals = new Map(
                    model.localVariables.map((v, i) => [v.id, `${targetId}_${i.toString(36)}`]),
                );
                let serial = 0;
                const nodeId = () => `${targetId}b${++serial}`;
                const constant = (n) => ({ id: nodeId(), type: 'text', params: [String(n)], statements: [] });
                const ownerArgument = (v) =>
                    v?.type === inputs[0] || (v?.type === 'text' && String(v.params?.[0]) === String(owner));
                const rewrite = (value, statement = false) => {
                    if (Array.isArray(value)) {
                        const out = [];
                        for (const v of value) {
                            const next = rewrite(v, statement);
                            if (statement && !Array.isArray(v) && Array.isArray(next)) {
                                for (const item of next) out.push(item);
                            } else out.push(next);
                        }
                        return out;
                    }
                    if (!value || typeof value !== 'object') return value;
                    if (statement && value.type === 'if_else') {
                        const condition = value.params[schemas.if_else.keys.BOOL],
                            keys = schemas.boolean_basic_operator.keys;
                        const right = condition?.params?.[keys.RIGHTHAND];
                        if (
                            condition?.type === 'boolean_basic_operator' &&
                            condition.params[keys.LEFTHAND]?.type === inputs[0] &&
                            condition.params[keys.OPERATOR] === 'LESS_OR_EQUAL' &&
                            right?.type === 'text' &&
                            /^\d+$/.test(String(right.params?.[0]))
                        ) {
                            return rewrite(value.statements[owner <= Number(right.params[0]) ? 0 : 1], true);
                        }
                    }
                    if (value.type === inputs[0]) return constant(owner);
                    if (value.type === 'function_field_string' && value.params[0].type === inputs[0])
                        return rewrite(value.params[1]);

                    const out = { ...value };
                    for (const k of Object.keys(value)) out[k] = rewrite(value[k], k === 'statements');
                    if (!value.type) return out;
                    out.id = nodeId();
                    if (value.type === 'text' && String(value.id).startsWith('erref1_')) {
                        out.id = `erref1_${out.id}`;
                        if (captures.has(value.params[0])) out.params[0] = captures.get(value.params[0]);
                    }
                    const inputIndex = inputs.indexOf(value.type);
                    if (inputIndex > 0) out.type = `stringParam_${targetId}p${(inputIndex - 1).toString(36)}`;
                    if (
                        value.type.startsWith('func_') &&
                        targets.has(value.type.slice(5)) &&
                        ownerArgument(value.params[0])
                    ) {
                        out.type = `func_${targets.get(value.type.slice(5))}`;
                        out.params = out.params.slice(1);
                    }
                    if (
                        ['get_func_variable', 'set_func_variable', 'change_func_variable'].includes(
                            value.type,
                        )
                    ) {
                        const slot = schemas[value.type].keys.VARIABLE;
                        assert.ok(locals.has(value.params[slot]), 'LOCAL_REFERENCE_UNCLASSIFIED');
                        out.params[slot] = locals.get(value.params[slot]);
                    }
                    for (const slot of schemas[value.type]?.menus || []) {
                        if (captures.has(value.params[slot]))
                            out.params[slot] = captures.get(value.params[slot]);
                    }
                    return out;
                };

                output.push({
                    ...model,
                    id: targetId,
                    localVariables: model.localVariables.map((v) => ({ ...clone(v), id: locals.get(v.id) })),
                    content: key(rewrite(root)),
                });
            }
            if (verifySource) assert.equal(key(models), before, 'SAVED_SOURCE_CHANGED');
            assert.equal(
                new Set(output.map((model) => model.id)).size,
                output.length,
                'DUPLICATE_SPECIALIZATION_ID',
            );
            return output;
        };
        const appendOwner = function appendOwner(saved, ownerCount, incoming, schemas) {
            assert.ok(Number.isInteger(ownerCount) && ownerCount > 0, 'OWNER_COUNT_INVALID');
            assert.equal(saved.length, incoming.length, 'FAMILY_COUNT_CHANGED');
            assert.ok(saved.length > 0, 'EMPTY_FAMILIES');
            const before = key({ saved, incoming });

            const beforeIdentity = digest(before);
            const occupied = new Set([...saved, ...incoming].map((model) => model.id));
            assert.equal(occupied.size, saved.length + incoming.length, 'APPEND_ID_COLLISION');
            const families = saved.map(() => []),
                expanded = [];
            for (let owner = 0; owner < ownerCount; owner++) {
                const targets = new Map(
                    saved.map((model, i) => {
                        const id = `oa${digest([model.id, owner, beforeIdentity])}`;
                        assert.ok(!occupied.has(id), 'APPEND_TEMP_COLLISION');
                        occupied.add(id);
                        families[i].push(id);
                        return [model.id, id];
                    }),
                );

                expanded.push(...specializeOwner(saved, owner, targets, schemas, new Map(), false));
            }
            incoming.forEach((model, i) => families[i].push(model.id));
            expanded.push(...clone(incoming));
            const result = outline({ functions: expanded, objects: [] }, families, schemas, {
                dispatchWholeBody: true,
                factorOwnerBodies: true,
                workerIds: saved.map((model) => model.id),
            });
            assert.equal(key({ saved, incoming }), before, 'APPEND_SOURCE_CHANGED');
            return { ...result, owner: ownerCount };
        };
        const restoreAccessCalls = function restoreAccessCalls(workers, helpers, schemas) {
            const before = JSON.stringify({ workers, helpers });
            const byId = new Map(helpers.map((f) => [f.id, f]));
            let serial = 0;
            const copy = (value) => JSON.parse(JSON.stringify(value));
            const walk = (value) => {
                if (Array.isArray(value)) return value.map(walk);
                if (!value || typeof value !== 'object') return value;
                const out = Object.fromEntries(Object.entries(value).map(([k, v]) => [k, walk(v)]));
                let helper = byId.get(String(value.type || '').slice(5));
                if (!value.type?.startsWith('func_') || !helper) return out;
                let args = out.params.slice(0, helper.type === 'normal' ? -1 : undefined);

                let root = JSON.parse(helper.content)[0][0];
                while (root.statements[0]?.some((b) => b.type === 'if_else')) {
                    assert.ok(
                        args[0]?.type === 'text' && /^\d+$/.test(String(args[0].params[0])),
                        'ACCESS_SELECTOR_NOT_LITERAL',
                    );
                    const selected = specializeOwner(
                        [helper],
                        Number(args[0].params[0]),
                        new Map([[helper.id, `accessRestore${++serial}`]]),
                        schemas,
                    );
                    helper = selected[0];
                    args = args.slice(1);
                    root = JSON.parse(helper.content)[0][0];
                }
                assert.equal(root.statements[0].length, 1, 'ACCESS_EDITED_BODY_NOT_SINGLE');
                let raw = root.statements[0][0];
                if (helper.type === 'value') {
                    assert.equal(raw.type, 'set_func_variable', 'ACCESS_EDITED_RETURN_ASSIGNMENT');
                    assert.equal(root.params[3]?.type, 'get_func_variable', 'ACCESS_EDITED_RETURN');
                    assert.equal(
                        raw.params[schemas.set_func_variable.keys.VARIABLE],
                        root.params[3].params[schemas.get_func_variable.keys.VARIABLE],
                        'ACCESS_RETURN_BINDING_CHANGED',
                    );
                    raw = raw.params[schemas.set_func_variable.keys.VALUE];
                }
                const inputs = [];
                for (let f = root.params[0]; f; f = f.params[1]) {
                    if (f.type === 'function_field_string') inputs.push(f.params[0].type);
                }
                assert.equal(args.length, inputs.length, 'ACCESS_ARGUMENT_COUNT_CHANGED');
                const used = [];
                const replace = (v) => {
                    if (Array.isArray(v)) return v.map(replace);
                    if (!v || typeof v !== 'object') return v;
                    const i = inputs.indexOf(v.type);
                    if (i >= 0) {
                        used.push(i);
                        return copy(args[i]);
                    }
                    assert.ok(
                        !v.type?.startsWith('func_') && !v.type?.includes('func_variable'),
                        'ACCESS_BODY_NOT_NATIVE',
                    );
                    return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, replace(x)]));
                };
                const replacement = replace(raw);
                assert.ok(
                    used.every((v, i) => i === 0 || used[i - 1] < v),
                    'ACCESS_ARGUMENT_ORDER_CHANGED',
                );
                args.forEach((arg, i) => {
                    assert.ok(used.includes(i) || arg?.type === 'text', 'ACCESS_UNUSED_EFFECTFUL_ARGUMENT');
                });
                let nodeSerial = 0;
                const freshIds = (v) => {
                    if (!v || typeof v !== 'object') return;
                    if (v.type)
                        v.id =
                            (v.type === 'text' && String(v.id).startsWith('erref1_') ? 'erref1_' : '') +
                            `${out.id}access${++nodeSerial}`;
                    Object.values(v).forEach(freshIds);
                };
                freshIds(replacement);
                replacement.id = out.id;
                return replacement;
            };
            const result = workers.map((f) => ({
                ...copy(f),
                content: JSON.stringify(walk(JSON.parse(f.content))),
            }));
            assert.equal(JSON.stringify({ workers, helpers }), before, 'SAVED_ACCESS_SOURCE_CHANGED');
            return result;
        };

        const outlineAccessOwners = function outlineAccessOwners(project, families, schemas, workerIds) {
            assert.ok(families.length > 0, 'ACCESS_FAMILY_BOUND_REQUIRED');
            return outline(project, families, schemas, {
                workerIds,
                allowSingleOwner: true,
                dispatchWholeBody: true,
                factorOwnerBodies: true,
            });
        };
        const nameAccessHelpers = function nameAccessHelpers(result, ids) {
            const workerIds = new Set(ids);
            const generated = result.project.functions.filter((f) => !workerIds.has(f.id));
            const names = new Map(generated.map((f, i) => [f.id, `${ids[0].slice(0, -4)}access${i}`]));
            const rename = (value) => {
                if (Array.isArray(value)) return value.map(rename);
                if (typeof value === 'string') {
                    for (const [old, next] of names) {
                        if (value === old) return next;
                        if (value === `func_${old}`) return `func_${next}`;
                        if (value.startsWith(`stringParam_${old}p`))
                            return value.replace(`stringParam_${old}p`, `stringParam_${next}p`);
                        if (value.startsWith(`${old}_`)) return value.replace(`${old}_`, `${next}_`);
                    }
                    return value;
                }
                if (!value || typeof value !== 'object') return value;
                return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, rename(v)]));
            };
            result.project.functions = result.project.functions.map((f) => ({
                ...rename(f),
                content: JSON.stringify(rename(JSON.parse(f.content))),
            }));
            return result;
        };
        const appendAccessOwner = function appendAccessOwner(saved, helpers, ownerCount, incoming, schemas) {
            assert.ok(Number.isSafeInteger(ownerCount) && ownerCount > 0, 'ACCESS_OWNER_DOMAIN_REQUIRED');
            assert.equal(saved.length, incoming.length, 'ACCESS_FAMILY_COUNT_CHANGED');
            const before = JSON.stringify({ saved, helpers, incoming });
            const families = saved.map(() => []),
                functions = [];
            for (let owner = 0; owner < ownerCount; owner++) {
                const targets = new Map([...saved, ...helpers].map((f, i) => [f.id, `restore${owner}f${i}`]));
                const selected = specializeOwner([...saved, ...helpers], owner, targets, schemas);
                functions.push(
                    ...restoreAccessCalls(
                        selected.slice(0, saved.length),
                        selected.slice(saved.length),
                        schemas,
                    ),
                );
                saved.forEach((f, i) => families[i].push(targets.get(f.id)));
            }
            functions.push(...incoming);
            incoming.forEach((f, i) => families[i].push(f.id));
            const result = outlineAccessOwners(
                { functions, objects: [] },
                families,
                schemas,
                saved.map((f) => f.id),
            );
            nameAccessHelpers(
                result,
                saved.map((f) => f.id),
            );
            assert.equal(
                JSON.stringify({ saved, helpers, incoming }),
                before,
                'ACCESS_APPEND_SOURCE_CHANGED',
            );
            return { ...result, owner: ownerCount };
        };

        const replaceAccessOwner = function replaceAccessOwner(
            saved,
            helpers,
            ownerCount,
            owner,
            incoming,
            schemas,
        ) {
            assert.ok(
                Number.isSafeInteger(owner) &&
                    owner >= 0 &&
                    Number.isSafeInteger(ownerCount) &&
                    ownerCount > owner,
                'ACCESS_OWNER_DOMAIN_REQUIRED',
            );
            assert.equal(saved.length, incoming.length, 'ACCESS_FAMILY_COUNT_CHANGED');
            const before = JSON.stringify({ saved, helpers, incoming });
            const families = saved.map(() => []),
                functions = [];
            for (let index = 0; index < ownerCount; index++) {
                if (index === owner) {
                    functions.push(...incoming);
                    incoming.forEach((f, i) => families[i].push(f.id));
                    continue;
                }
                const targets = new Map([...saved, ...helpers].map((f, i) => [f.id, `restore${index}f${i}`]));
                const selected = specializeOwner([...saved, ...helpers], index, targets, schemas);
                functions.push(
                    ...restoreAccessCalls(
                        selected.slice(0, saved.length),
                        selected.slice(saved.length),
                        schemas,
                    ),
                );
                saved.forEach((f, i) => families[i].push(targets.get(f.id)));
            }
            const result = outlineAccessOwners(
                { functions, objects: [] },
                families,
                schemas,
                saved.map((f) => f.id),
            );
            nameAccessHelpers(
                result,
                saved.map((f) => f.id),
            );
            assert.equal(
                JSON.stringify({ saved, helpers, incoming }),
                before,
                'ACCESS_REPLACE_SOURCE_CHANGED',
            );
            return { ...result, owner };
        };

        const normalizeAccessCohorts = function normalizeAccessCohorts(project, schemas) {
            const helperPattern = /^ers0g.+access\d+$/;
            const functions = Array.isArray(project?.functions) ? project.functions : [];
            const prefixes = [
                ...new Set(
                    functions
                        .map((f) => String(f.id))
                        .filter((id) => helperPattern.test(id))
                        .map((id) => id.replace(/access\d+$/, '')),
                ),
            ];
            const cohorts = [];
            let next = project;
            for (const prefix of prefixes) {
                try {
                    const all = next.functions;
                    const workers = all.filter(
                        (f) => String(f.id).startsWith(prefix) && String(f.id).length === prefix.length + 4,
                    );
                    const helpers = all.filter(
                        (f) => String(f.id).startsWith(`${prefix}access`) && helperPattern.test(String(f.id)),
                    );
                    assert.ok(workers.length > 0 && helpers.length > 0, 'ACCESS_COHORT_INCOMPLETE');
                    const members = new Set([...workers, ...helpers].map((f) => String(f.id)));
                    const helperCalls = new Set(helpers.map((f) => `func_${f.id}`));
                    const workerCalls = new Set(workers.map((f) => `func_${f.id}`));
                    let owners = 0;
                    const scanOutside = (value) => {
                        if (Array.isArray(value)) {
                            value.forEach(scanOutside);
                            return;
                        }
                        if (!value || typeof value !== 'object') return;
                        assert.ok(!helperCalls.has(value.type), 'ACCESS_HAS_EXTERNAL_CALLER');
                        const owner = workerCalls.has(value.type) ? value.params?.[0] : null;
                        if (
                            ['text', 'number'].includes(owner?.type) &&
                            /^\d+$/.test(String(owner.params?.[0]))
                        ) {
                            owners = Math.max(owners, Number(owner.params[0]) + 1);
                        }
                        Object.values(value).forEach(scanOutside);
                    };
                    all.filter((f) => !members.has(String(f.id))).forEach((f) =>
                        scanOutside(JSON.parse(f.content)),
                    );
                    (next.objects || []).forEach((o) =>
                        scanOutside(typeof o.script === 'string' ? JSON.parse(o.script) : o.script),
                    );
                    const scanDispatch = (value) => {
                        if (Array.isArray(value)) {
                            value.forEach(scanDispatch);
                            return;
                        }
                        if (!value || typeof value !== 'object') return;
                        if (
                            value.type === 'boolean_basic_operator' &&
                            value.params?.[1] === 'LESS_OR_EQUAL' &&
                            /^stringParam_.+p0$/.test(String(value.params?.[0]?.type || '')) &&
                            value.params?.[2]?.type === 'text' &&
                            /^\d+$/.test(String(value.params[2].params?.[0]))
                        ) {
                            owners = Math.max(owners, Number(value.params[2].params[0]) + 2);
                        }
                        Object.values(value).forEach(scanDispatch);
                    };
                    helpers.forEach((f) => scanDispatch(JSON.parse(f.content)));
                    assert.ok(owners > 0, 'ACCESS_OWNER_DOMAIN_REQUIRED');
                    const expanded = [],
                        families = workers.map(() => []);
                    for (let owner = 0; owner < owners; owner++) {
                        const targets = new Map(
                            [...workers, ...helpers].map((f, i) => [f.id, `normalize${owner}f${i}`]),
                        );
                        const selected = specializeOwner([...workers, ...helpers], owner, targets, schemas);
                        const restored = restoreAccessCalls(
                            selected.slice(0, workers.length),
                            selected.slice(workers.length),
                            schemas,
                        );
                        restored.forEach((model, i) => families[i].push(model.id));
                        expanded.push(...restored);
                    }
                    const outlined = outline({ functions: expanded, objects: [] }, families, schemas, {
                        workerIds: workers.map((f) => f.id),
                        allowSingleOwner: true,
                        dispatchWholeBody: true,
                        factorOwnerBodies: true,
                    });
                    assert.ok(
                        outlined.project.functions.length === workers.length &&
                            outlined.project.functions.every((f, i) => f.id === workers[i].id),
                        'ACCESS_NORMALIZE_TOPOLOGY_CHANGED',
                    );

                    const inputs = (root) => {
                        let n = 0;
                        for (let f = root?.params?.[0]; f; f = f.params?.[1])
                            if (f.type === 'function_field_string') n++;
                        return n;
                    };
                    const replacement = new Map(
                        outlined.project.functions.map((model, i) => {
                            const original = workers[i];
                            const before = JSON.parse(original.content),
                                after = JSON.parse(model.content);
                            const oldRoot = before?.[0]?.[0],
                                newRoot = after?.[0]?.[0];
                            assert.ok(
                                before.length === 1 &&
                                    before[0].length === 1 &&
                                    after.length === 1 &&
                                    after[0].length === 1 &&
                                    oldRoot?.type === newRoot?.type,
                                'ACCESS_NORMALIZE_ROOT_CHANGED',
                            );
                            assert.equal(inputs(oldRoot), inputs(newRoot), 'ACCESS_NORMALIZE_INPUTS_CHANGED');
                            after[0][0] = {
                                ...oldRoot,
                                params: [oldRoot.params[0], ...newRoot.params.slice(1)],
                                statements: newRoot.statements,
                            };
                            return [model.id, { ...model, content: JSON.stringify(after) }];
                        }),
                    );

                    const helperIds = new Set(helpers.map((f) => String(f.id)));
                    next = {
                        ...next,
                        functions: all
                            .filter((f) => !helperIds.has(String(f.id)))
                            .map((f) => replacement.get(f.id) || f),
                    };
                    cohorts.push({
                        status: 'NORMALIZED',
                        owners,
                        workers: workers.map((f) => f.id),
                        helpers: helpers.length,
                    });
                } catch (error) {
                    cohorts.push({ status: 'SKIPPED', code: String(error?.message || error).slice(0, 80) });
                }
            }
            return {
                project: next,
                changed: cohorts.filter((c) => c.status === 'NORMALIZED').length,
                cohorts,
            };
        };
        const initial = (project, families, schemas, ids) => {
            const members = new Set(families.flat());
            const untouched = project.functions.filter((f) => !members.has(f.id));
            const result = nameAccessHelpers(
                outlineAccessOwners(
                    { ...project, functions: project.functions.filter((f) => members.has(f.id)) },
                    families,
                    schemas,
                    ids,
                ),
                ids,
            );

            const calls = (f) => [...members].some((id) => f.content.includes(`"func_${id}"`));
            const linked = outline(
                { ...project, functions: project.functions.filter((f) => members.has(f.id) || calls(f)) },
                families,
                schemas,
                { dispatchWholeBody: true, factorOwnerBodies: true, workerIds: ids, allowSingleOwner: true },
            );
            const rewritten = new Map(linked.project.functions.map((f) => [f.id, f]));
            const kept = (f) => {
                const copy = clone({ ...f, content: '' });
                copy.content = f.content;
                return copy;
            };
            result.project.functions.unshift(
                ...untouched.map((f) => (calls(f) ? rewritten.get(f.id) : kept(f))),
            );
            return result;
        };
        return [
            outline,
            appendOwner,
            specializeOwner,
            appendAccessOwner,
            initial,
            restoreAccessCalls,
            normalizeAccessCohorts,
            replaceAccessOwner,
        ];
    };

    Object.defineProperty(globalThis, KEY, { value: Object.freeze({ contract: CONTRACT, create }) });
})();
