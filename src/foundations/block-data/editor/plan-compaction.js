'use strict';

globalThis[Symbol.for('entryroot.block-data.editor/1')].define?.('plan-compaction', (bindings) => {
    const { jsonClone } = bindings;
    const lazyImportSwaps = new WeakMap();

    const compactPrivateFunctionPlan = (sourcePlan) => {
        let functions = sourcePlan.functions.slice();
        const removed = [];
        const usesExecutorControl = (body) => {
            const pending = [body];
            while (pending.length) {
                const node = pending.pop();
                if (!node || typeof node !== 'object') continue;

                if (
                    node.kind === 'block' &&
                    (node.type === 'stop_object' ||
                        node.type === 'stop_repeat' ||
                        node.type === 'continue_repeat')
                )
                    return true;
                pending.push(...Object.values(node));
            }
            return false;
        };
        const externallyReferencedFunctions = new Set([
            ...(sourcePlan.projectService
                ? [
                      sourcePlan.projectService.stepFunction,
                      sourcePlan.projectService.sampleFunction,
                      sourcePlan.projectService.applyFunction,
                      sourcePlan.projectService.cloneFunction,
                      ...(sourcePlan.projectService.startFunction === undefined
                          ? []
                          : [sourcePlan.projectService.startFunction]),
                      ...(sourcePlan.projectService.interpolateFunction === undefined
                          ? []
                          : [sourcePlan.projectService.interpolateFunction]),
                  ]
                : []),
            ...(sourcePlan.nativeAdapters || []).map((adapter) => adapter.function),
        ]);
        const statementCalls = (models) => {
            const calls = new Map();
            const visit = (value, context, owner, branchDepth = 0) => {
                if (!value || typeof value !== 'object') return;
                if (Array.isArray(value)) {
                    value.forEach((item) => visit(item, 'statement', owner, branchDepth));
                    return;
                }
                if (value.kind === 'call') {
                    if (!calls.has(value.function)) calls.set(value.function, []);
                    calls.get(value.function).push({ context, owner, branchDepth, call: value });
                    for (const item of Object.values(value.args || {})) {
                        visit(item, 'expression', owner, branchDepth);
                    }
                    return;
                }
                if (value.kind === 'block') {
                    for (const item of Object.values(value.args || {})) {
                        visit(item, 'expression', owner, branchDepth);
                    }
                    for (const item of Object.values(value.branches || {})) {
                        visit(item, 'statement', owner, branchDepth + 1);
                    }
                    return;
                }
                for (const item of Object.values(value)) {
                    visit(item, context, owner, branchDepth);
                }
            };
            for (const model of models) {
                visit(model.body, 'statement', model);
                if (model.result !== undefined) visit(model.result, 'expression', model);
            }
            return calls;
        };
        const reaches = (models, sourceId, targetId) => {
            const bySource = new Map(models.map((model) => [model.sourceId, model]));
            const pending = [];
            const visited = new Set();
            const seed = bySource.get(sourceId);
            const enqueue = (value) => {
                if (!value || typeof value !== 'object') return;
                if (value.kind === 'call') pending.push(value.function);
                for (const item of Object.values(value)) enqueue(item);
            };
            enqueue(seed?.body);
            enqueue(seed?.result);
            while (pending.length) {
                const id = pending.shift();
                if (id === targetId) return true;
                if (visited.has(id)) continue;
                visited.add(id);
                const model = bySource.get(id);
                if (model) {
                    enqueue(model.body);
                    enqueue(model.result);
                }
            }
            return false;
        };
        const substitute = (value, inputs, locals) => {
            if (!value || typeof value !== 'object') return value;
            if (Array.isArray(value)) {
                return value.map((item) => substitute(item, inputs, locals));
            }
            if (value.kind === 'input' && inputs.has(value.input)) {
                return jsonClone(inputs.get(value.input));
            }
            if (value.kind === 'local' && locals.has(value.local)) {
                return { ...value, local: locals.get(value.local) };
            }
            if (value.kind === 'objectPosition') {
                return {
                    ...value,
                    reference: substitute(value.reference, inputs, locals),
                    xLocal: locals.get(value.xLocal) || value.xLocal,
                    yLocal: locals.get(value.yLocal) || value.yLocal,
                };
            }
            return Object.fromEntries(
                Object.entries(value).map(([key, item]) => [key, substitute(item, inputs, locals)]),
            );
        };
        const replaceStatementCall = (value, candidate, locals) => {
            if (!Array.isArray(value)) return value;
            return value.flatMap((item) => {
                if (item?.kind === 'call' && item.function === candidate.sourceId) {
                    const inputs = new Map(candidate.inputs.map((input) => [input.id, item.args[input.id]]));
                    return substitute(candidate.body, inputs, locals);
                }
                if (!item || typeof item !== 'object') return [item];
                if (item.kind === 'block') {
                    return [
                        {
                            ...item,
                            args: Object.fromEntries(
                                Object.entries(item.args || {}).map(([key, child]) => [key, child]),
                            ),
                            branches: Object.fromEntries(
                                Object.entries(item.branches || {}).map(([key, child]) => [
                                    key,
                                    replaceStatementCall(child, candidate, locals),
                                ]),
                            ),
                        },
                    ];
                }
                return [item];
            });
        };
        const stableCallArgument = (argument, owner) => {
            if (!argument || typeof argument !== 'object') return false;
            if (argument.kind === 'literal' || argument.kind === 'choice') return true;
            if (argument.kind === 'input') {
                return owner.inputs.some((item) => item.id === argument.input);
            }
            if (argument.kind === 'local') {
                return owner.locals.some((item) => item.id === argument.local);
            }

            if (
                argument.kind === 'block' &&
                ['calc_basic', 'calc_operation'].includes(argument.type) &&
                Object.values(argument.branches || {}).every(
                    (branch) => Array.isArray(branch) && branch.length === 0,
                )
            ) {
                return Object.values(argument.args || {}).every((item) => stableCallArgument(item, owner));
            }
            return false;
        };

        while (true) {
            const calls = statementCalls(functions);
            const candidate = functions.find((model) => {
                const sites = calls.get(model.sourceId) || [];
                const owner = sites[0]?.owner;
                const ownerLocalIds = new Set(owner?.locals?.map((item) => item.id) || []);
                const inlinedLocalIds = model.locals.map(
                    (item, index) => `entryroot-inline-${model.id.slice(-4)}-${index.toString(36)}`,
                );
                return (
                    model.visibility === 'private' &&
                    model.type === 'normal' &&
                    !externallyReferencedFunctions.has(model.id) &&
                    !usesExecutorControl(model.body) &&
                    sites.length >= 1 &&
                    sites.every(
                        (site) =>
                            site.context === 'statement' &&
                            (model.binding === 'package' || site.owner.binding === 'object'),
                    ) &&
                    (sites.length === 1 || model.locals.length === 0) &&
                    sites.every((site) =>
                        model.inputs.every((input) => {
                            const argument = site.call.args[input.id];
                            return stableCallArgument(argument, site.owner);
                        }),
                    ) &&
                    sites.every((site) => model.locals.length === 0 || site.branchDepth === 0) &&
                    owner &&
                    inlinedLocalIds.every((id) => !ownerLocalIds.has(id)) &&
                    !reaches(functions, model.sourceId, model.sourceId)
                );
            });
            if (!candidate) break;
            const sites = calls.get(candidate.sourceId);
            const owners = new Set(sites.map((site) => site.owner));
            const site = sites[0];
            const owner = site.owner;
            const ownerLocalIds = new Set(owner.locals.map((item) => item.id));
            const localIds = new Map(
                candidate.locals.map((item, index) => [
                    item.id,
                    `entryroot-inline-${candidate.id.slice(-4)}-${index.toString(36)}`,
                ]),
            );
            functions = functions
                .filter((model) => model !== candidate)
                .map((model) => {
                    if (!owners.has(model)) return model;
                    const locals = [
                        ...model.locals,
                        ...candidate.locals.map((item, index) => ({
                            ...item,
                            id: localIds.get(item.id),
                            entryId: `${model.id}_${(model.locals.length + index).toString(36)}`,
                        })),
                    ];
                    return {
                        ...model,
                        locals,
                        body: replaceStatementCall(model.body, candidate, localIds),
                    };
                });
            removed.push(candidate);
        }
        return removed.length
            ? {
                  removed,
                  plan: { ...sourcePlan, functions },
              }
            : { removed, plan: sourcePlan };
    };

    const functionModelIsStored = (plan, model) => {
        const Entry = globalThis.Entry;
        if (model.binding === 'package') {
            return Boolean(Entry.variableContainer?.getFunction?.(model.id));
        }
        const prefix = plan.package.admittedDigest.slice(0, 24);
        const pattern = new RegExp(`^ers0${prefix}[0-9a-f]{24}${model.id.slice(-4)}$`);
        return Object.keys(Entry.variableContainer?.functions_ || {}).some((id) => pattern.test(id));
    };

    const scalarInitialLiterals = new WeakSet();

    const materializedListData = (literal) => {
        if (!scalarInitialLiterals.has(literal)) return literal.value;
        const parsed = globalThis.Entry.parseNumber(literal.value);
        return typeof parsed === 'number' ? parsed : literal.value || 0;
    };
    const compactScalarStatePlan = (sourcePlan, includeProvided = false) => {
        const providedEntryIds = new Set((sourcePlan.provides || []).map((item) => item.entryId));
        const ownVariables = new Map(
            [...sourcePlan.sharedState, ...sourcePlan.objectState]
                .filter(
                    (item) =>
                        item.kind === 'variable' && (includeProvided || !providedEntryIds.has(item.entryId)),
                )
                .map((item) => [item.id, item]),
        );
        const uses = new Map(
            [...ownVariables.keys()].map((id) => [
                id,
                {
                    count: 0,
                    supported: true,
                },
            ]),
        );
        const inspect = (value, argumentOwner = null, argumentName = '') => {
            if (!value || typeof value !== 'object') return;
            if (Array.isArray(value)) {
                value.forEach((item) => inspect(item));
                return;
            }
            if (value.kind === 'state' && uses.has(value.state)) {
                const usage = uses.get(value.state);
                usage.count += 1;
                usage.supported &&= Boolean(
                    argumentOwner?.kind === 'block' &&
                    ['get_variable', 'set_variable'].includes(argumentOwner.type) &&
                    argumentName === 'VARIABLE',
                );
                return;
            }
            if (value.kind === 'block') {
                for (const [key, item] of Object.entries(value.args || {})) {
                    inspect(item, value, key);
                }
                for (const item of Object.values(value.branches || {})) inspect(item);
                return;
            }
            for (const item of Object.values(value)) inspect(item);
        };
        for (const model of sourcePlan.functions) {
            inspect(model.body);
            inspect(model.result);
        }
        const groups = [
            {
                binding: 'package',
                items: sourcePlan.sharedState.filter(
                    (item) => uses.get(item.id)?.count > 0 && uses.get(item.id).supported,
                ),
            },
            {
                binding: 'object',
                items: sourcePlan.objectState.filter(
                    (item) => uses.get(item.id)?.count > 0 && uses.get(item.id).supported,
                ),
            },
        ].filter((group) => group.items.length > 1);
        if (!groups.length) return { plan: sourcePlan, packs: [] };

        if (includeProvided)
            for (const group of groups) {
                group.items.sort(
                    (a, b) =>
                        Number(providedEntryIds.has(b.entryId)) - Number(providedEntryIds.has(a.entryId)),
                );
            }
        const packedBySource = new Map();
        const packs = groups.map((group) => {
            const anchor = group.items[0];
            const pack = {
                binding: group.binding,
                anchorId: anchor.id,
                anchorEntryId: anchor.entryId,
                memberIds: group.items.map((item) => item.id),
                memberEntryIds: group.items.map((item) => item.entryId),
            };
            group.items.forEach((item, index) =>
                packedBySource.set(item.id, {
                    pack,
                    index: 2 * index + 2,
                }),
            );
            return pack;
        });
        const transform = (value) => {
            if (!value || typeof value !== 'object') return value;
            if (Array.isArray(value)) return value.map(transform);
            if (value.kind === 'block' && ['get_variable', 'set_variable'].includes(value.type)) {
                const packed = packedBySource.get(value.args?.VARIABLE?.state);
                if (packed) {
                    const list = { kind: 'state', state: packed.pack.anchorId };
                    const index = { kind: 'literal', value: String(packed.index) };
                    if (value.type === 'get_variable') {
                        return {
                            kind: 'block',
                            type: 'value_of_index_from_list',
                            args: { LIST: list, INDEX: index },
                            branches: {},
                        };
                    }
                    return {
                        kind: 'block',
                        type: 'change_value_list_index',
                        args: { LIST: list, INDEX: index, DATA: transform(value.args.VALUE) },
                        branches: {},
                    };
                }
            }
            return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, transform(item)]));
        };
        const packedState = (items) => {
            const packed = new Set(items.flatMap((group) => group.items));
            const anchors = new Map(
                items.map((group) => [
                    group.items[0],
                    {
                        ...group.items[0],
                        kind: 'list',
                        name: `${group.items[0].name} · 상태 묶음`,
                        initial: group.items.flatMap((item) => {
                            scalarInitialLiterals.add(item.initial);
                            return [{ kind: 'literal', value: item.name }, item.initial];
                        }),
                    },
                ]),
            );
            return (source) =>
                source.flatMap((item) =>
                    anchors.has(item) ? [anchors.get(item)] : packed.has(item) ? [] : [item],
                );
        };
        const packageGroups = groups.filter((group) => group.binding === 'package');
        const objectGroups = groups.filter((group) => group.binding === 'object');
        return {
            packs,
            plan: {
                ...sourcePlan,
                usedBlockTypes: [
                    ...new Set([
                        ...sourcePlan.usedBlockTypes,
                        'value_of_index_from_list',
                        'change_value_list_index',
                    ]),
                ].sort(),
                provides: (sourcePlan.provides || []).map((item) => {
                    const state = [...ownVariables.values()].find((v) => v.entryId === item.entryId);
                    const packed = state && packedBySource.get(state.id);
                    return packed
                        ? { ...item, entryId: packed.pack.anchorEntryId, index: packed.index }
                        : item;
                }),
                sharedState: packedState(packageGroups)(sourcePlan.sharedState),
                objectState: packedState(objectGroups)(sourcePlan.objectState),
                functions: sourcePlan.functions.map((model) => ({
                    ...model,
                    body: transform(model.body),
                    ...(model.result === undefined ? {} : { result: transform(model.result) }),
                })),
            },
        };
    };

    const compactAppendOnlyStateListPlan = (sourcePlan, packs) => {
        const pack = packs.find((item) => item.binding === 'package');
        if (!pack) return { plan: sourcePlan, merged: null };
        const anchor = sourcePlan.sharedState.find(
            (item) => item.kind === 'list' && item.entryId === pack.anchorEntryId,
        );
        if (!anchor) return { plan: sourcePlan, merged: null };
        const provided = new Set((sourcePlan.provides || []).map((item) => item.entryId));
        const candidates = sourcePlan.sharedState.filter(
            (item) => item.kind === 'list' && item !== anchor && !provided.has(item.entryId),
        );
        const allowed = new Set(['add_value_to_list', 'length_of_list', 'value_of_index_from_list']);
        const uses = new Map(
            candidates.map((item) => [
                item.id,
                {
                    count: 0,
                    supported: true,
                },
            ]),
        );
        const inspect = (value, argumentOwner = null, argumentName = '') => {
            if (!value || typeof value !== 'object') return;
            if (Array.isArray(value)) {
                value.forEach((item) => inspect(item));
                return;
            }
            if (value.kind === 'state' && uses.has(value.state)) {
                const usage = uses.get(value.state);
                usage.count += 1;
                usage.supported &&= Boolean(
                    argumentOwner?.kind === 'block' &&
                    allowed.has(argumentOwner.type) &&
                    argumentName === 'LIST',
                );
                return;
            }
            if (value.kind === 'block') {
                for (const [key, item] of Object.entries(value.args || {})) {
                    inspect(item, value, key);
                }
                for (const item of Object.values(value.branches || {})) inspect(item);
                return;
            }
            for (const item of Object.values(value)) inspect(item);
        };
        for (const model of sourcePlan.functions) {
            inspect(model.body);
            inspect(model.result);
        }
        const safe = candidates.filter((item) => uses.get(item.id)?.count > 0 && uses.get(item.id).supported);
        if (safe.length !== 1) return { plan: sourcePlan, merged: null };
        const tail = safe[0];
        const offset = anchor.initial.length;
        const list = { kind: 'state', state: anchor.id };
        const literal = { kind: 'literal', value: String(offset) };
        const transform = (value) => {
            if (!value || typeof value !== 'object') return value;
            if (Array.isArray(value)) return value.map(transform);
            if (
                value.kind === 'block' &&
                value.args?.LIST?.kind === 'state' &&
                value.args.LIST.state === tail.id &&
                allowed.has(value.type)
            ) {
                const block = {
                    ...value,
                    args: Object.fromEntries(
                        Object.entries(value.args).map(([key, item]) => [
                            key,
                            key === 'LIST' ? list : transform(item),
                        ]),
                    ),
                    branches: transform(value.branches || {}),
                };
                if (value.type === 'value_of_index_from_list') {
                    block.args.INDEX = {
                        kind: 'block',
                        type: 'calc_basic',
                        args: {
                            LEFTHAND: block.args.INDEX,
                            OPERATOR: { kind: 'choice', value: 'PLUS' },
                            RIGHTHAND: literal,
                        },
                        branches: {},
                    };
                }
                if (value.type === 'length_of_list') {
                    return {
                        kind: 'block',
                        type: 'calc_basic',
                        args: {
                            LEFTHAND: block,
                            OPERATOR: { kind: 'choice', value: 'MINUS' },
                            RIGHTHAND: literal,
                        },
                        branches: {},
                    };
                }
                return block;
            }
            return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, transform(item)]));
        };
        return {
            merged: {
                anchorEntryId: anchor.entryId,
                tailEntryId: tail.entryId,
                offset,
            },
            plan: {
                ...sourcePlan,
                usedBlockTypes: [...new Set([...sourcePlan.usedBlockTypes, 'calc_basic'])].sort(),
                sharedState: sourcePlan.sharedState.flatMap((item) => {
                    if (item === anchor)
                        return [{ ...anchor, initial: [...anchor.initial, ...tail.initial] }];
                    return item === tail ? [] : [item];
                }),
                functions: sourcePlan.functions.map((model) => ({
                    ...model,
                    body: transform(model.body),
                    ...(model.result === undefined ? {} : { result: transform(model.result) }),
                })),
            },
        };
    };

    const selectAppendOnlyStateListPlan = (sourcePlan, packs) => {
        const compact = compactAppendOnlyStateListPlan(sourcePlan, packs);
        if (!compact.merged) return sourcePlan;
        const Entry = globalThis.Entry;
        const separate = Entry.variableContainer.getList(compact.merged.tailEntryId);
        if (separate) return sourcePlan;
        const anchor = Entry.variableContainer.getList(compact.merged.anchorEntryId);
        if (!anchor && sourcePlan.functions.some((model) => functionModelIsStored(sourcePlan, model)))
            return sourcePlan;
        return compact.plan;
    };

    const selectedProvidedScalarPlan = (sourcePlan, withPacks = false) => {
        if ((sourcePlan.provides || []).some((item) => item.index !== undefined)) {
            return withPacks ? { plan: sourcePlan, packs: [] } : sourcePlan;
        }
        const compact = compactScalarStatePlan(sourcePlan, true);
        const provided = new Set((sourcePlan.provides || []).map((item) => item.entryId));
        const packs = compact.packs.filter((pack) => provided.has(pack.anchorEntryId));
        if (!packs.length) return null;
        const prefix = sourcePlan.package.admittedDigest.slice(0, 24);
        const vc = globalThis.Entry.variableContainer;
        const exists = (items, pack, ids) =>
            items.some((item) => {
                const id = String(item?.id_ || '');
                if (pack.binding === 'package') return ids.includes(id);
                return (
                    id.startsWith('ers0r' + prefix) &&
                    id.length === 57 &&
                    /^[0-9a-f]{24}$/.test(id.slice(29, 53)) &&
                    ids.some((base) => base.slice(-4) === id.slice(-4))
                );
            });
        let old = false,
            current = false;
        for (const pack of packs) {
            old ||=
                exists(vc.variables_ || [], pack, pack.memberEntryIds) ||
                exists(
                    vc.lists_ || [],
                    pack,
                    pack.memberEntryIds.filter((id) => id !== pack.anchorEntryId),
                );
            current ||= exists(vc.lists_ || [], pack, [pack.anchorEntryId]);
        }
        if (old && current) throw new Error('ENTRY_STATE_STORAGE_PROFILE_MIXED');
        if (
            old ||
            (!current && sourcePlan.functions.some((model) => functionModelIsStored(sourcePlan, model)))
        ) {
            return null;
        }
        return withPacks ? compact : compact.plan;
    };
    const linkSelectedScalarImports = (sourcePlans, selectedPlans) => {
        const addresses = new Map();
        for (const source of sourcePlans) {
            const plan = selectedPlans.get(source.package.admittedDigest);
            for (const old of source.provides || []) {
                const next = plan.provides.find((item) => item.capability === old.capability);
                if (next?.index === undefined) continue;
                const state = [...plan.sharedState, ...plan.objectState].find(
                    (item) => item.entryId === next.entryId,
                );
                if (!state) throw new Error('ENTRY_PROVIDED_STORAGE_MISSING');
                addresses.set(old.entryId, { next, state, ownerDigest: source.package.admittedDigest });
            }
        }
        return new Map(
            [...selectedPlans].map(([digest, plan]) => {
                const dependencyState = new Map(plan.dependencyState.map((item) => [item.entryId, item]));
                let changed = false;
                const resolvedImports = Object.fromEntries(
                    Object.entries(plan.resolvedImports).map(([id, old]) => {
                        const address = addresses.get(old.entryId);
                        if (!address) return [id, old];
                        const { next, state, ownerDigest } = address;
                        changed = true;
                        dependencyState.delete(old.entryId);
                        dependencyState.set(next.entryId, {
                            ...state,
                            ...(next.binding === 'object' ? { objectBinding: { ownerDigest } } : {}),
                        });
                        return [
                            id,
                            {
                                kind: old.kind,
                                binding: old.binding,
                                entryId: next.entryId,
                                index: next.index,
                            },
                        ];
                    }),
                );
                if (!changed) return [digest, plan];
                const linked = {
                    ...plan,
                    resolvedImports,
                    dependencyState: [...dependencyState.values()],
                    usedBlockTypes: [...new Set([...plan.usedBlockTypes, 'value_of_index_from_list'])].sort(),
                };

                if (lazyImportSwaps.has(plan)) lazyImportSwaps.set(linked, lazyImportSwaps.get(plan));
                return [digest, linked];
            }),
        );
    };
    const selectScalarStatePlan = (sourcePlan) => {
        const selected = selectedProvidedScalarPlan(sourcePlan, true);
        if (selected) return selectAppendOnlyStateListPlan(selected.plan, selected.packs);
        const compact = compactScalarStatePlan(sourcePlan);
        if (!compact.packs.length) return sourcePlan;
        const Entry = globalThis.Entry;
        const prefix = sourcePlan.package.admittedDigest.slice(0, 24);
        let legacy = false;
        let packed = false;
        const boundSuffix = (id, expected) => {
            const match = String(id || '').match(new RegExp(`^ers0r${prefix}[0-9a-f]{24}([0-9a-z]{4})$`));
            return Boolean(match && expected.has(match[1]));
        };
        for (const pack of compact.packs) {
            if (pack.binding === 'package') {
                legacy ||= pack.memberEntryIds.some((id) => Entry.variableContainer.getVariable(id));
                packed ||= Boolean(Entry.variableContainer.getList(pack.anchorEntryId));
                continue;
            }
            const memberSuffixes = new Set(pack.memberEntryIds.map((id) => id.slice(-4)));
            const anchorSuffix = new Set([pack.anchorEntryId.slice(-4)]);
            legacy ||= (Entry.variableContainer.variables_ || []).some((item) =>
                boundSuffix(item?.id_, memberSuffixes),
            );
            packed ||= (Entry.variableContainer.lists_ || []).some((item) =>
                boundSuffix(item?.id_, anchorSuffix),
            );
        }
        if (legacy && packed) throw new Error('ENTRY_STATE_STORAGE_PROFILE_MIXED');

        if (!packed && sourcePlan.functions.some((model) => functionModelIsStored(sourcePlan, model))) {
            return sourcePlan;
        }
        return legacy ? sourcePlan : selectAppendOnlyStateListPlan(compact.plan, compact.packs);
    };

    return {
        compactPrivateFunctionPlan,
        functionModelIsStored,
        materializedListData,
        linkSelectedScalarImports,
        selectScalarStatePlan,
        lazyImportSwaps,
    };
});
