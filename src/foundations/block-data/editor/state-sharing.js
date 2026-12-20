'use strict';

globalThis[Symbol.for('entryroot.block-data.editor/1')].define?.('state-sharing', (bindings, link) => {
    const {
        JSON,
        canonical,
        jsonClone,
        pluginFunctionType,
        objectHasSameThread,
        constructFunctionWithoutMenuRefresh,
        PaletteFunctions,
        walkCodeData,
        serviceApplyMessageFunctions,
        serviceSampleMessageFunctions,
        serviceFunctionSequences,
    } = bindings;
    let warnBrokenOwnerCalls;
    link((ports) => {
        ({ warnBrokenOwnerCalls } = ports);
    });

    const candidateConstruct = (lowered) => {
        const functions = new Map();
        try {
            for (const { model } of lowered) {
                const func = constructFunctionWithoutMenuRefresh(model);
                functions.set(model.id, func);
                if (func.blockMenuBlock) {
                    func.blockMenuBlock.destroy();
                    func.blockMenuBlock = null;
                }
                func.generateBlock();
            }
            return functions;
        } catch (error) {
            for (const func of functions.values()) {
                try {
                    func.destroy();
                } catch {}
            }
            throw error;
        }
    };

    const [
        candidateOutline,
        candidateAppendOwner,
        candidateSpecializeOwner,
        candidateAppendAccessOwner,
        candidateInitialAccessOwners,
        candidateRestoreAccessCalls,
        candidateNormalizeAccessCohorts,
        candidateReplaceAccessOwner,
    ] = (() => {
        const owner = globalThis[Symbol.for('entryroot.block-data.owner-outline/1')];
        if (owner?.contract === 'entryroot.block-data.owner-outline/1') return owner.create();
        const missing = () => {
            throw new Error('BLOCK_DATA_OWNER_OUTLINE_MISSING');
        };
        return [missing, missing, missing, missing, missing, missing, missing, missing];
    })();
    const candidateUpdateFunctions = (changes) => {
        const Entry = globalThis.Entry,
            id = -91990;
        if (Entry.Command[id] && !Entry.Command[id].ownerCandidate)
            throw Error('CANDIDATE_COMMAND_COLLISION');
        const model = (f) => ({
            id: f.id,
            type: f.type,
            useLocalVariables: f.useLocalVariables,
            localVariables: jsonClone(f.localVariables),
            content: JSON.stringify(f.content.toJSON()),
        });
        const load = (f, value) => {
            f.content.load(JSON.parse(value.content));
            f.localVariables = jsonClone(value.localVariables);
            f.useLocalVariables = value.useLocalVariables;
            f.generateBlock();
        };
        Entry.Command[id] ||= {
            ownerCandidate: true,
            validate: false,
            recordable: Entry.STATIC.RECORDABLE.SUPPORT,
            undo: id,
            log() {
                return [];
            },
            state(items) {
                return [items.map(({ before, after }) => ({ before: after, after: before }))];
            },
            do(items) {
                const targets = items.map((item) => {
                    const f = Entry.variableContainer.getFunction(item.before.id);
                    if (
                        !f ||
                        canonical(model(f)) !== canonical(item.before) ||
                        item.before.id !== item.after.id ||
                        item.before.type !== item.after.type
                    ) {
                        throw Error('CANDIDATE_SAVED_FUNCTION_CHANGED');
                    }
                    return f;
                });
                let last = -1;
                try {
                    items.forEach((item, i) => {
                        last = i;
                        load(targets[i], item.after);
                    });
                } catch (error) {
                    for (let i = last; i >= 0; i--) load(targets[i], items[i].before);
                    throw error;
                }
            },
        };
        Entry.do(id, changes.map(jsonClone)).isPass(true);
    };
    const candidateOrderFunctions = () => {
        const Entry = globalThis.Entry,
            id = -91991;
        if (Entry.Command[id] && !Entry.Command[id].ownerCandidate)
            throw Error('CANDIDATE_COMMAND_COLLISION');

        const functions = Entry.variableContainer.functions_;
        const beforeOrder = Object.keys(functions);
        const owned = new Set(
            beforeOrder.filter(
                (key) =>
                    pluginFunctionType.test('func_' + key) ||
                    /^ers0g[0-9a-f]{48}(?:[0-9a-z]{4}|access[0-9]+)$/.test(key),
            ),
        );
        const visited = new Set(),
            sorted = [];
        const add = (key) => {
            if (visited.has(key)) return;
            visited.add(key);
            const walk = (value) => {
                if (!value || typeof value !== 'object') return;
                const target = value.type?.startsWith('func_') ? value.type.slice(5) : '';
                if (owned.has(target)) add(target);
                Object.values(value).forEach(walk);
            };

            const visit = (value) => {
                if (!(value instanceof Entry.Block)) {
                    walk(value);
                    return;
                }
                const target = value.type?.startsWith('func_') ? value.type.slice(5) : '';
                if (owned.has(target)) add(target);
                value.params.forEach(visit);
                value.statements.forEach((thread) =>
                    thread.getBlocks().forEach((block) => {
                        if (block instanceof Entry.Block) visit(block);
                    }),
                );
                walk(value.extensions);
                (value._backupParams || []).forEach(visit);
            };
            functions[key].content.getThreads().forEach((thread) =>
                thread.getBlocks().forEach((block) => {
                    if (block instanceof Entry.Block) visit(block);
                }),
            );
            sorted.push(key);
        };
        beforeOrder.filter((key) => owned.has(key)).forEach(add);
        let position = 0;
        const order = beforeOrder.map((key) => (owned.has(key) ? sorted[position++] : key));
        if (order.every((key, index) => key === beforeOrder[index])) return false;
        Entry.Command[id] ||= {
            ownerCandidate: true,
            validate: false,
            recordable: Entry.STATIC.RECORDABLE.SUPPORT,
            undo: id,
            log() {
                return [];
            },
            state() {
                return [Object.keys(Entry.variableContainer.functions_)];
            },
            do(nextOrder) {
                const map = Entry.variableContainer.functions_,
                    keys = Object.keys(map);
                if (
                    !Array.isArray(nextOrder) ||
                    nextOrder.length !== keys.length ||
                    new Set(nextOrder).size !== keys.length ||
                    nextOrder.some((key) => !map[key])
                ) {
                    throw Error('CANDIDATE_FUNCTION_ORDER_CHANGED');
                }
                const entries = nextOrder.map((key) => [key, map[key]]);
                keys.forEach((key) => {
                    delete map[key];
                });
                entries.forEach(([key, value]) => {
                    map[key] = value;
                });
            },
        };
        Entry.do(id, order).isPass(true);
        return true;
    };
    const prepareCloneCandidate = function prepareCloneCandidate(
        plans,
        stateIds,
        script,
        sourceObjectId,
        targetObjectId,
    ) {
        const Entry = globalThis.Entry;
        const model = (f, content) => ({
            id: f.id,
            type: f.type,
            useLocalVariables: f.useLocalVariables,
            localVariables: JSON.parse(JSON.stringify(f.localVariables)),
            content: JSON.stringify(content),
        });
        const functions = Object.values(Entry.variableContainer.functions_);
        const sourceBodies = new Map();
        const replacements = new Map(),
            updates = [];
        const jobs = [];
        const walk = (v, fn) => {
            if (v && typeof v === 'object') {
                fn(v);
                Object.values(v).forEach((x) => walk(x, fn));
            }
        };
        for (const plan of plans) {
            const prefix = `ers0g${plan.prefix}`;
            const owners = new Map();
            const scan = (v) =>
                walk(v, (n) => {
                    if (!n.type?.startsWith(`func_${prefix}`)) return;
                    const cohort = n.type.slice(5, -4),
                        owner = Number(n.params?.[0]?.params?.[0]);
                    if (
                        n.params?.[0]?.type !== 'text' ||
                        !Number.isInteger(owner) ||
                        owner < 0 ||
                        (owners.has(cohort) && owners.get(cohort) !== owner)
                    )
                        throw Error('CANDIDATE_CLONE_OWNER_INVALID');
                    owners.set(cohort, owner);
                });
            scan(script);
            for (const f of plan.sourceFunctions) {
                if (!sourceBodies.has(f)) sourceBodies.set(f, f.content.toJSON());
                scan(sourceBodies.get(f));
            }
            for (const [cohort, sourceOwner] of owners) {
                jobs.push({ cohort, type: 'func_' + cohort, sourceOwner, saved: [], domain: new Set() });
            }
        }

        if (jobs.length) {
            const include = (n) => {
                if (!n.type?.startsWith('func_ers0g') || n.params?.[0]?.type !== 'text') return;
                for (const job of jobs) {
                    if (n.type.startsWith(job.type)) job.domain.add(Number(n.params[0].params[0]));
                }
            };

            const visit = (v) => {
                if (!v || typeof v !== 'object') return;
                if (!(v instanceof Entry.Block)) return walk(v, include);
                if (v._comment || v.toJSON !== Entry.Block.prototype.toJSON) return walk(v.toJSON(), include);
                include(v);
                v.params.forEach(visit);
                v.statements.forEach(visitThread);
                walk(v.extensions, include);
                (v._backupParams || []).forEach(visit);
            };
            const visitThread = (thread) =>
                thread.getBlocks().forEach((block) => {
                    if (block instanceof Entry.Block) visit(block);
                    else if (typeof Entry.Comment === 'function' && block instanceof Entry.Comment)
                        walk(block.toJSON(), include);
                });
            const scanCode = (code) => {
                if (
                    typeof Entry.Block === 'function' &&
                    typeof code.getThreads === 'function' &&
                    !Object.hasOwn(code, 'toJSON')
                )
                    code.getThreads().forEach(visitThread);
                else walk(code.toJSON(), include);
            };
            for (const f of functions) {
                let content = sourceBodies.get(f);
                for (const job of jobs) {
                    if (!f.id.startsWith(job.cohort)) continue;
                    content ??= f.content.toJSON();
                    job.saved.push(model(f, content));
                }
                if (content) walk(content, include);
                else scanCode(f.content);
            }
            Entry.container.getAllObjects().forEach((o) => scanCode(o.script));
            for (const job of jobs) {
                const { saved, domain, sourceOwner } = job;
                if (!domain.size || [...domain].some((n) => !Number.isSafeInteger(n) || n < 0)) {
                    throw Error('CANDIDATE_CLONE_OWNER_DOMAIN_INVALID');
                }

                const owner = candidateStoredOwnerCount(saved, domain);
                job.owner = owner;
                saved.forEach((f) => replacements.set(f.id, { sourceOwner, owner }));
            }
        }
        const rewrite = (v) => {
            if (Array.isArray(v)) return v.map(rewrite);
            if (!v || typeof v !== 'object') return v;
            const out = Object.fromEntries(Object.entries(v).map(([k, x]) => [k, rewrite(x)]));
            const target = v.type?.startsWith('func_') && replacements.get(v.type.slice(5));
            if (target) {
                if (v.params?.[0]?.type !== 'text' || Number(v.params[0].params[0]) !== target.sourceOwner) {
                    throw Error('CANDIDATE_CLONE_CALL_OWNER_CHANGED');
                }
                out.params[0].params[0] = String(target.owner);
            }
            return out;
        };
        for (const { saved, owner, sourceOwner } of jobs) {
            const types = new Set([
                'if_else',
                'boolean_basic_operator',
                'get_func_variable',
                'set_func_variable',
            ]);
            saved.forEach((f) =>
                walk(JSON.parse(f.content), (n) => {
                    if (n.type && !n.type.startsWith('func_') && !n.type.startsWith('stringParam_'))
                        types.add(n.type);
                }),
            );
            const schemas = Object.fromEntries(
                [...types].map((type) => {
                    const s = Entry.block[type];
                    if (!s) throw Error(`CANDIDATE_CLONE_SCHEMA_MISSING:${type}`);
                    return [
                        type,
                        {
                            keys: s.paramsKeyMap || {},
                            defaults: (s.params || []).map((p, i) => s.def?.params?.[i] ?? p.value ?? null),
                            menus: (s.params || []).flatMap((p, i) =>
                                p.type === 'DropdownDynamic' ? [i] : [],
                            ),
                        },
                    ];
                }),
            );
            const targets = new Map(saved.map((f) => [f.id, `oc${crypto.randomUUID().replaceAll('-', '')}`]));

            const captures = new Map(stateIds);
            captures.set(sourceObjectId, targetObjectId);
            const incoming = candidateSpecializeOwner(saved, sourceOwner, targets, schemas, captures);

            incoming.forEach((f) => {
                f.content = JSON.stringify(rewrite(JSON.parse(f.content)));
            });
            const result = candidateAppendOwner(saved, owner, incoming, schemas);

            const normalize = (v) => {
                if (Array.isArray(v)) return v.map(normalize);
                if (!v || typeof v !== 'object') return v;
                const out = Object.fromEntries(Object.entries(v).map(([k, x]) => [k, normalize(x)]));
                return v.type && String(v.id).startsWith('lsb')
                    ? {
                          id: out.id,
                          x: 0,
                          y: 0,
                          type: out.type,
                          params: out.params,
                          statements: out.statements,
                          movable: null,
                          deletable: 1,
                          emphasized: false,
                          readOnly: null,
                          copyable: true,
                          assemble: true,
                          extensions: [],
                          ...out,
                      }
                    : out;
            };
            result.project.functions.forEach((f) => {
                f.content = JSON.stringify(normalize(JSON.parse(f.content)));
            });
            saved.forEach((before) =>
                updates.push({ before, after: result.project.functions.find((f) => f.id === before.id) }),
            );
        }
        return { updates, rewrite };
    };
    const candidateStoredOwnerCount = function candidateStoredOwnerCount(models, observedOwners) {
        let structuralCount = 1;
        for (const model of models) {
            const ownerParameter = `stringParam_${model.id}p0`;
            const scan = (value) => {
                if (!value || typeof value !== 'object') return;
                if (
                    value.type === 'boolean_basic_operator' &&
                    value.params?.[0]?.type === ownerParameter &&
                    value.params?.[1] === 'LESS_OR_EQUAL'
                ) {
                    const raw = String(value.params?.[2]?.params?.[0] ?? '');
                    if (!/^\d+$/.test(raw) || !Number.isSafeInteger(Number(raw))) {
                        throw new Error('CANDIDATE_OWNER_DOMAIN_INVALID');
                    }
                    structuralCount = Math.max(structuralCount, Number(raw) + 2);
                }
                Object.values(value).forEach(scan);
            };
            scan(JSON.parse(model.content));
        }
        const owners = [...observedOwners];
        if (owners.some((owner) => !Number.isSafeInteger(owner) || owner < 0)) {
            throw new Error('CANDIDATE_OWNER_DOMAIN_INVALID');
        }

        return Math.max(structuralCount, owners.length ? Math.max(...owners) + 1 : 1);
    };
    const prepareCandidate = function prepareCandidate(use) {
        if (use?.existing) {
            const blockFunctionId = use.blockType.slice(5);
            const alias = use.objectBindings
                .flatMap((binding) => [...(binding.candidateAliases || [])])
                .find(([id, candidate]) => id === blockFunctionId || candidate.id === blockFunctionId)?.[1];
            if (alias) {
                const blockType = `func_${alias.id}`;
                return { ...use, blockType, candidatePublicOwner: alias.owner };
            }
        }
        if (!use || use.existing || !use.objectBindings.length) return use;
        const Entry = globalThis.Entry;
        const missing = new Set(use.missing.map((m) => m.id));
        const publicIds = new Set(
            use.packageState.plan.functions.filter((m) => m.visibility !== 'private').map((m) => m.id),
        );
        const availableFamilies = use.packageState.plan.functions
            .filter((m) => m.binding === 'object' && (!publicIds.has(m.id) || m.type === 'normal'))
            .map((m) =>
                use.objectBindings
                    .map((b, index) => ({ index, id: b.maps.functionIds.get(m.id) }))
                    .filter((item) => item.id && missing.has(item.id)),
            )
            .filter((items) => items.length);

        const domain = availableFamilies[0]?.map((item) => item.index).join(',');
        const selected = availableFamilies.filter(
            (items) => items.map((item) => item.index).join(',') === domain,
        );
        const families = selected.map((items) => items.map((item) => item.id));
        if (!families.length) return use;
        const models = use.missing.map((m) => {
            const func = use.functions.get(m.id);
            if (!func) throw new Error(`CANDIDATE_MISSING_FUNCTION:${m.id}`);
            return {
                id: m.id,
                type: func.type,
                useLocalVariables: func.useLocalVariables,
                localVariables: JSON.parse(JSON.stringify(func.localVariables)),
                content: JSON.stringify(func.content.toJSON()),
            };
        });
        if (models.length !== missing.size) throw new Error('CANDIDATE_MISSING_MODEL');

        const arrived = new Map(
            models.map((m) => [
                m.id,
                {
                    type: m.type,
                    useLocalVariables: m.useLocalVariables,
                    localVariables: JSON.stringify(m.localVariables),
                    content: m.content,
                },
            ]),
        );
        const asArrived = (m) => {
            const before = arrived.get(m.id);
            return (
                Boolean(before) &&
                before.content === m.content &&
                before.type === m.type &&
                before.useLocalVariables === m.useLocalVariables &&
                before.localVariables === JSON.stringify(m.localVariables)
            );
        };
        const prefix = `ers0g${use.packageState.plan.package.admittedDigest.slice(0, 24)}`;
        const existing = Object.values(Entry.variableContainer.functions_).filter((f) =>
            f.id.startsWith(prefix),
        );
        let saved = [],
            ownerCount = 0;
        if (families[0].length === 1 && existing.length) {
            const matches = families.map((ids) => existing.filter((f) => f.id.endsWith(ids[0].slice(-4))));
            if (
                matches.every((items) => items.length === 1) &&
                new Set(matches.map((items) => items[0].id.slice(0, -4))).size === 1
            ) {
                saved = matches.map(([f]) => ({
                    id: f.id,
                    type: f.type,
                    useLocalVariables: f.useLocalVariables,
                    localVariables: JSON.parse(JSON.stringify(f.localVariables)),
                    content: JSON.stringify(f.content.toJSON()),
                }));
                const owners = new Set();
                for (const object of Entry.container.getAllObjects()) {
                    let aliases;
                    try {
                        aliases = savedAliases(
                            use.packageState,
                            { functionIds: new Map() },
                            object,
                            null,
                            saved[0].id.slice(0, -4),
                        );
                    } catch {
                        warnBrokenOwnerCalls(object);
                        continue;
                    }
                    warnBrokenOwnerCalls(object, aliases.skippedOwnerCalls);
                    for (const alias of aliases.values())
                        if (saved.some((f) => f.id === alias.id)) owners.add(alias.owner);
                }

                ownerCount = candidateStoredOwnerCount(saved, owners);
            }
        }
        const savedHelpers = saved.length
            ? existing
                  .filter((f) => f.id.startsWith(`${saved[0].id.slice(0, -4)}access`))
                  .map((f) => ({
                      id: f.id,
                      type: f.type,
                      useLocalVariables: f.useLocalVariables,
                      localVariables: JSON.parse(JSON.stringify(f.localVariables)),
                      content: JSON.stringify(f.content.toJSON()),
                  }))
            : [];
        if (savedHelpers.length) {
            const helperIds = new Set(savedHelpers.map((f) => `func_${f.id}`));
            const internalIds = new Set([...saved, ...savedHelpers].map((f) => f.id));
            const check = (v) => {
                if (!v || typeof v !== 'object') return;
                if (helperIds.has(v.type)) throw Error('CANDIDATE_ACCESS_HAS_EXTERNAL_CALLER');
                Object.values(v).forEach(check);
            };
            Entry.container.getAllObjects().forEach((o) => check(o.script.toJSON()));
            Object.values(Entry.variableContainer.functions_)
                .filter((f) => !internalIds.has(f.id))
                .forEach((f) => check(f.content.toJSON()));
        }
        const types = new Set([
            'if_else',
            'boolean_basic_operator',
            'get_func_variable',
            'set_func_variable',
        ]);
        const visit = (value) => {
            if (!value || typeof value !== 'object') return;
            if (value.type && !value.type.startsWith('func_') && !value.type.startsWith('stringParam_'))
                types.add(value.type);
            Object.values(value).forEach(visit);
        };
        [...models, ...saved, ...savedHelpers].forEach((m) => visit(JSON.parse(m.content)));
        const schemas = Object.fromEntries(
            [...types].map((type) => {
                const s = Entry.block[type];
                if (!s) throw new Error(`CANDIDATE_SCHEMA_MISSING:${type}`);
                return [
                    type,
                    {
                        keys: s.paramsKeyMap || {},
                        defaults: (s.params || []).map((p, i) => s.def?.params?.[i] ?? p.value ?? null),
                        blocks: (s.params || []).flatMap((p, i) => (p.type === 'Block' ? [i] : [])),
                        output:
                            s.skeleton === 'basic_string_field'
                                ? 'value'
                                : s.skeleton === 'basic'
                                  ? 'statement'
                                  : s.skeleton,
                        menus: (s.params || []).flatMap((p, i) => (p.type === 'DropdownDynamic' ? [i] : [])),
                    },
                ];
            }),
        );
        const cohort = crypto.randomUUID().replaceAll('-', '').slice(0, 24);
        const workerIds = families.map((ids) => `ers0g${ids[0].slice(4, 28)}${cohort}${ids[0].slice(-4)}`);

        const replace =
            saved.length &&
            use.objectBindings[0]?.replaceOwners?.find((item) => saved.some((f) => f.id === item.workerId));
        const incoming = families.map((ids) => models.find((m) => m.id === ids[0]));
        const result = !saved.length
            ? candidateInitialAccessOwners({ functions: models, objects: [] }, families, schemas, workerIds)
            : replace
              ? candidateReplaceAccessOwner(
                    saved,
                    savedHelpers,
                    Math.max(ownerCount, replace.owner + 1),
                    replace.owner,
                    incoming,
                    schemas,
                )
              : candidateAppendAccessOwner(saved, savedHelpers, ownerCount, incoming, schemas);
        if (saved.length) {
            const privateIds = new Set(families.flat());
            result.project.functions.unshift(...models.filter((m) => !privateIds.has(m.id)));
        }

        const normalize = (value) => {
            if (Array.isArray(value)) return value.map(normalize);
            if (!value || typeof value !== 'object') return value;
            const out = Object.fromEntries(Object.entries(value).map(([k, v]) => [k, normalize(v)]));
            return value.type && /^(lsb|mergeRead)/.test(String(value.id))
                ? {
                      id: out.id,
                      x: 0,
                      y: 0,
                      type: out.type,
                      params: out.params,
                      statements: out.statements,
                      movable: null,
                      deletable: 1,
                      emphasized: false,
                      readOnly: null,
                      copyable: true,
                      assemble: true,
                      extensions: [],
                      ...out,
                  }
                : out;
        };

        result.project.functions.forEach((m) => {
            if (asArrived(m) && !m.content.includes('"id":"lsb') && !m.content.includes('"id":"mergeRead'))
                return;
            m.content = JSON.stringify(normalize(JSON.parse(m.content)));
        });
        const selectedWorkerIds = saved.length ? saved.map((f) => f.id) : workerIds;
        const workers = selectedWorkerIds.map((id) => result.project.functions.find((f) => f.id === id));
        const calls = new Map(
            families.flatMap((ids, i) =>
                ids.map((id, owner) => [
                    id,
                    {
                        id: workers[i].id,
                        owner: saved.length ? (replace ? replace.owner : ownerCount) : owner,
                    },
                ]),
            ),
        );
        const rewrite = (value) => {
            if (Array.isArray(value)) return value.map(rewrite);
            if (!value || typeof value !== 'object') return value;
            const out = Object.fromEntries(Object.entries(value).map(([k, v]) => [k, rewrite(v)]));
            const call = value.type?.startsWith('func_') && calls.get(value.type.slice(5));
            if (call) {
                out.type = `func_${call.id}`;
                out.params.unshift({
                    id: `oc${crypto.randomUUID().replaceAll('-', '')}`,
                    x: 0,
                    y: 0,
                    type: 'text',
                    params: [String(call.owner)],
                    statements: [],
                    movable: null,
                    deletable: 1,
                    emphasized: false,
                    readOnly: null,
                    copyable: true,
                    assemble: true,
                    extensions: [],
                });
            }
            return out;
        };
        let bundle = use.serviceBundle && JSON.parse(JSON.stringify(use.serviceBundle));
        if (saved.length)
            for (const model of result.project.functions.filter((f) => !selectedWorkerIds.includes(f.id))) {
                model.content = JSON.stringify(rewrite(JSON.parse(model.content)));
            }
        if (bundle) {
            bundle.objects.forEach((item) => {
                item.model.script = JSON.stringify(rewrite(JSON.parse(item.model.script)));
            });
            bundle.adapters.forEach((item) => {
                item.threads = rewrite(item.threads);
            });

            const service = use.packageState.plan.projectService;
            bundle.adapters = bundle.adapters
                .map((item) => ({
                    ...item,
                    threads: item.threads.filter(
                        (thread) => !objectHasSameThread(item.objectId, thread, service),
                    ),
                }))
                .filter((item) => item.threads.length);
            if (!bundle.messages.length && !bundle.objects.length && !bundle.adapters.length) bundle = null;
        }

        const savedById = new Map([...saved, ...savedHelpers].map((f) => [f.id, f]));
        const updates = result.project.functions
            .filter((f) => savedById.has(f.id))
            .map((after) => ({ before: savedById.get(after.id), after }));
        const created = result.project.functions.filter((f) => !savedById.has(f.id));
        const palette =
            use.packageState.functions instanceof PaletteFunctions ? use.packageState.functions : null;
        const handOff = new Map((use.paletteHandOff || []).map((item) => [item.id, item]));
        const reused = new Map();
        for (const m of created) {
            const func = use.functions.get(m.id);
            if (
                !palette ||
                !func ||
                palette.get(m.id) !== func ||
                !asArrived(m) ||
                use.packageState.pendingMenus?.get(m.id)?.length
            )
                continue;
            const before = arrived.get(m.id);
            func.generateBlock();
            reused.set(m.id, func);
            handOff.set(m.id, {
                id: m.id,
                func,
                model: {
                    id: m.id,
                    type: before.type,
                    useLocalVariables: before.useLocalVariables,
                    localVariables: JSON.parse(before.localVariables),
                    content: before.content,
                },
            });
        }
        const constructed = candidateConstruct(
            created.filter((m) => !reused.has(m.id)).map((model) => ({ model, pendingMenus: [] })),
        );
        const functions = new Map(created.map((m) => [m.id, reused.get(m.id) || constructed.get(m.id)]));
        if (!use.candidateTransientFunctions) use.candidateTransientFunctions = [];
        use.candidateTransientFunctions.push(...constructed.values());
        const next = {
            ...use,
            missing: created,
            candidateUpdates: [...(use.candidateUpdates || []), ...updates],
            serviceBundle: bundle,
            paletteHandOff: [...handOff.values()],
            functions: new Map([...use.functions, ...functions]),
            expectedFunctionIds: [
                ...use.expectedFunctionIds.filter((id) => !missing.has(id)),
                ...result.project.functions.map((m) => m.id),
            ],
        };
        const primary = calls.get(use.blockType.slice(5));
        if (primary) {
            next.blockType = `func_${primary.id}`;
            next.candidatePublicOwner = primary.owner;
        }
        return availableFamilies.length > families.length ? prepareCandidate(next) : next;
    };

    const ownerOfStateBranch = (content, stateIds) => {
        const found = new Set();
        const walk = (node, low) => {
            if (Array.isArray(node)) {
                node.forEach((item) => walk(item, low));
                return;
            }
            if (typeof node === 'string') {
                if (stateIds.has(node)) found.add(low);
                return;
            }
            if (!node || typeof node !== 'object') return;
            const test = node.type === 'if_else' ? node.params?.[0] : null;
            const limit =
                test?.type === 'boolean_basic_operator' &&
                test.params?.[1] === 'LESS_OR_EQUAL' &&
                /^stringParam_.+p0$/.test(String(test.params?.[0]?.type || '')) &&
                test.params?.[2]?.type === 'text'
                    ? Number(test.params[2].params?.[0])
                    : NaN;
            if (Number.isInteger(limit)) {
                walk(node.statements?.[0], low);
                walk(node.statements?.[1], limit + 1);
                return;
            }
            Object.values(node).forEach((item) => walk(item, low));
        };
        walk(content, 0);
        return found.size === 1 ? [...found][0] : null;
    };

    const selectStateWorker = (matches, owners, states, called, content, reason) => {
        if (matches.length < 2) return matches[0];
        const mine = matches.filter(
            (worker) => ownerOfStateBranch(content(worker), states) === owners.get(worker.id.slice(0, -4)),
        );
        if (mine.length !== 1 || matches.some((worker) => called.has(worker.id) && worker !== mine[0])) {
            throw new Error(reason);
        }
        return mine[0];
    };
    const savedAliases = function savedAliases(
        packageState,
        maps,
        object,
        requested = null,
        onlyCohort = null,
    ) {
        const Entry = globalThis.Entry;
        const prefix = `ers0g${packageState.plan.package.admittedDigest.slice(0, 24)}`;
        const workers = Object.values(Entry.variableContainer.functions_ || {}).filter(
            (m) =>
                m.id.startsWith(prefix) &&
                /^[0-9a-f]{24}[0-9a-z]{4}$/.test(m.id.slice(prefix.length)) &&
                (!onlyCohort || m.id.slice(0, -4) === onlyCohort),
        );
        if (!workers.length) return Object.defineProperty(new Map(), 'skippedOwnerCalls', { value: [] });
        const byId = new Map(workers.map((m) => [m.id, m]));
        const ownStates = new Set(maps.stateIds?.values() || []);
        const hasOwnState = [
            ...(Entry.variableContainer.variables_ || []),
            ...(Entry.variableContainer.lists_ || []),
        ].some(
            (resource) =>
                ownStates.has(String(resource.id_)) && String(resource.object_) === String(object.id),
        );
        const owners = new Map();
        const unread = new Map();
        const called = new Set();
        const inspect = (value) => {
            if (!value || typeof value !== 'object') return;
            if (value.type?.startsWith('func_') && byId.has(value.type.slice(5))) {
                const id = value.type.slice(5),
                    input = value.params?.[0];
                const owner = ['text', 'number'].includes(input?.type) ? Number(input.params?.[0]) : NaN;
                const cohort = id.slice(0, -4);
                called.add(id);

                if (!Number.isInteger(owner) || owner < 0) unread.set(String(value.id), cohort);
                else {
                    if (!owners.has(cohort)) owners.set(cohort, new Set());
                    owners.get(cohort).add(owner);
                }
            }
        };
        const scan = (value) => {
            if (!value || typeof value !== 'object') return;
            inspect(value);
            Object.values(value).forEach(scan);
        };
        const readCalls = (code) => {
            if (
                Entry.Code &&
                code?.constructor === Entry.Code &&
                code.toJSON === Entry.Code.prototype.toJSON
            ) {
                walkCodeData(code, inspect);
            } else scan(code.toJSON());
        };
        readCalls(object.script);
        for (const id of maps.functionIds.values()) {
            const func = Entry.variableContainer.getFunction(id);
            if (func) readCalls(func.content);
        }

        if (ownStates.size && !hasOwnState) {
            owners.clear();
            unread.clear();
        }

        for (const [cohort, found] of owners) {
            if (found.size === 1) {
                owners.set(cohort, [...found][0]);
                continue;
            }
            const mine = new Set(
                workers
                    .filter((worker) => worker.id.startsWith(cohort))
                    .map((worker) => ownerOfStateBranch(worker.content.toJSON(), ownStates))
                    .filter((owner) => owner !== null && found.has(owner)),
            );
            if (mine.size !== 1) throw new Error('CANDIDATE_SAVED_OWNER_AMBIGUOUS');
            owners.set(cohort, [...mine][0]);
        }
        if ([...unread.values()].some((cohort) => !owners.has(cohort)))
            throw new Error('CANDIDATE_SAVED_OWNER_NOT_LITERAL');

        const service = packageState.plan.projectService;
        if (service && (Entry.variableContainer.lists_ || []).some((list) => ownStates.has(list.id_))) {
            const sequences = serviceFunctionSequences(packageState.plan);

            const restore = hasOwnState && maps.functionIds.has(requested) ? [requested] : [];
            for (const id of [
                ...serviceSampleMessageFunctions(service, sequences),
                ...serviceApplyMessageFunctions(service, sequences),
                ...sequences.clone,
                ...restore,
            ]) {
                const candidates = workers.filter((worker) => worker.id.endsWith(id.slice(-4)));
                if (
                    Entry.variableContainer.getFunction(maps.functionIds.get(id) || id) ||
                    candidates.some((worker) => owners.has(worker.id.slice(0, -4)))
                )
                    continue;
                for (const worker of candidates) {
                    const owner = ownerOfStateBranch(worker.content.toJSON(), ownStates);
                    if (owner !== null) owners.set(worker.id.slice(0, -4), owner);
                }
            }
        }
        const aliases = new Map();
        for (const source of packageState.plan.functions.filter(
            (m) => m.binding === 'object' && (m.visibility === 'private' || m.type === 'normal'),
        )) {
            const matches = workers.filter(
                (m) => m.id.endsWith(source.id.slice(-4)) && owners.has(m.id.slice(0, -4)),
            );
            const worker = selectStateWorker(
                matches,
                owners,
                ownStates,
                called,
                (item) => item.content.toJSON(),
                'CANDIDATE_SAVED_FUNCTION_AMBIGUOUS',
            );
            if (worker)
                aliases.set(maps.functionIds.get(source.id) || source.id, {
                    id: worker.id,
                    owner: owners.get(worker.id.slice(0, -4)),
                });
        }
        Object.defineProperty(aliases, 'skippedOwnerCalls', { value: [...unread.keys()] });
        return aliases;
    };

    return {
        candidateConstruct,
        candidateOutline,
        candidateSpecializeOwner,
        candidateInitialAccessOwners,
        candidateRestoreAccessCalls,
        candidateNormalizeAccessCohorts,
        candidateUpdateFunctions,
        candidateOrderFunctions,
        prepareCloneCandidate,
        candidateStoredOwnerCount,
        prepareCandidate,
        selectStateWorker,
        savedAliases,
    };
});
