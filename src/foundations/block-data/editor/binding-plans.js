'use strict';

globalThis[Symbol.for('entryroot.block-data.editor/1')].define?.('binding-plans', (bindings, link) => {
    const {
        JSON,
        jsonClone,
        pluginFunctionType,
        modelId,
        contractsForPlan,
        sameContracts,
        prepareFunctionCallSchemas,
        restoreDisplacedFunctionSchemas,
        instantiateObjectPlan,
        lowerPlan,
        constructTransientFunctions,
        nativeAdapterRuntimeObjects,
        randomBindingToken,
        walkCodeData,
        walkObjectScriptTypes,
        bindingTokenInObject,
        bindingMaps,
        objectMetricsFor,
        tableResource,
        stateResource,
        OBJECT_STATE_COLLECTION_INDEX,
        objectStateModel,
        serviceBindsEveryObject,
        serviceFunctionSequences,
        beginStateReads,
        beginInputReads,
        messageMiss,
    } = bindings;
    let invariantContext, savedAliases, warnBrokenOwnerCalls;
    link((ports) => {
        ({ invariantContext, savedAliases, warnBrokenOwnerCalls } = ports);
    });

    const firstUseFunctionModels = (plan, targetFunctionId, includeProjectService) => {
        const byId = new Map(plan.functions.map((model) => [model.id, model]));
        const bySource = new Map(plan.functions.map((model) => [model.sourceId, model]));
        const service = plan.projectService;
        const sequences = serviceFunctionSequences(plan);
        const serviceSequence = (id) => {
            if (!service || !sequences) return [id];
            for (const [field, sequence] of [
                ['stepFunction', 'step'],
                ['sampleFunction', 'sample'],
                ['applyFunction', 'apply'],
                ['cloneFunction', 'clone'],
                ...(service.startFunction === undefined ? [] : [['startFunction', 'start']]),
                ...(service.interpolateFunction === undefined
                    ? []
                    : [['interpolateFunction', 'interpolate']]),
                ...(service.leadFunction === undefined ? [] : [['leadFunction', 'lead']]),
            ]) {
                if (service[field] === id) return sequences[sequence];
            }
            return [id];
        };
        const pending = serviceSequence(targetFunctionId).slice();
        if (includeProjectService && plan.projectService) {
            pending.push(
                ...sequences.step,
                ...sequences.sample,
                ...sequences.apply,
                ...sequences.clone,
                ...sequences.start,
                ...sequences.interpolate,
                ...(sequences.lead || []),
            );
        }
        const required = new Set();
        const visit = (value) => {
            if (!value || typeof value !== 'object') return;
            if (Array.isArray(value)) {
                value.forEach(visit);
                return;
            }
            if (value.kind === 'call') {
                const dependency = bySource.get(value.function);
                if (!dependency) throw new Error('ENTRY_FUNCTION_CALL_MISSING');
                pending.push(dependency.id);
            }
            Object.values(value).forEach(visit);
        };
        while (pending.length) {
            const id = pending.shift();
            if (required.has(id)) continue;
            const model = byId.get(id);
            if (!model) throw new Error('ENTRY_FUNCTION_DEPENDENCY_MISSING');
            required.add(id);
            if (globalThis.Entry?.variableContainer?.functions_?.[id]) continue;
            visit(model.body);
            if (model.type === 'value') visit(model.result);
        }
        return plan.functions.filter((model) => required.has(model.id));
    };

    const groupedFirstUseFunctionModels = (packageState, plan, targetFunctionId, includeProjectService) => {
        void packageState;

        return firstUseFunctionModels(plan, targetFunctionId, includeProjectService);
    };

    const objectPlanMemo = new WeakMap();
    const memoObjectPlan = (plan, maps) => {
        const signature = JSON.stringify([[...maps.dependencyStateIds], [...(maps.objectMetrics || [])]]);
        let byToken = objectPlanMemo.get(plan);
        if (!byToken) {
            byToken = new Map();
            objectPlanMemo.set(plan, byToken);
        }
        const hit = byToken.get(maps.token);
        if (hit?.signature === signature) return hit.boundPlan;
        const boundPlan = instantiateObjectPlan(plan, maps);
        byToken.set(maps.token, { signature, boundPlan });
        return boundPlan;
    };

    const foreignOwnerAliases = (object, aliases) => {
        const checker = globalThis[Symbol.for('entryroot.block-data.state-invariants/1')];
        if (!checker || !aliases?.size) return [];
        const context = invariantContext();
        const objectId = String(object.id);
        return [...aliases]
            .filter(([, alias]) => {
                const script = [
                    [
                        {
                            type: `func_${alias.id}`,
                            params: [{ type: 'text', params: [String(alias.owner)], statements: [] }],
                            statements: [],
                        },
                    ],
                ];
                const outcome = checker.checkInvariants({ ...context, objects: [{ id: objectId, script }] });
                return outcome.violations.some((violation) => violation.kind === 'foreign-state');
            })
            .map(([id]) => id);
    };
    const prepareObjectBinding = async (packageState, object, blockType, pendingTypes) => {
        const Entry = globalThis.Entry;
        const objectId = String(object?.id || '');
        if (!packageState.isObjectBound || !objectId || !pluginFunctionType.test(blockType || '')) {
            throw new Error('ENTRY_OBJECT_BINDING_TARGET_MISSING');
        }
        let token = bindingTokenInObject(packageState.plan, object);
        let maps;
        if (!token) {
            for (let attempt = 0; attempt < 8; attempt += 1) {
                const candidate = randomBindingToken();
                const candidateMaps = bindingMaps(packageState.plan, candidate, object);
                const functionCollision = [...candidateMaps.functionIds.values()].some((id) =>
                    Entry.variableContainer.getFunction(id),
                );
                const stateCollision =
                    packageState.plan.objectState.some((item) =>
                        stateResource({ ...item, entryId: candidateMaps.stateIds.get(item.entryId) }),
                    ) ||
                    packageState.plan.dependencyState.some((item) => {
                        if (!item.objectBinding) return false;
                        const resource = stateResource({
                            ...item,
                            entryId: candidateMaps.dependencyStateIds.get(item.entryId),
                        });

                        return Boolean(
                            resource &&
                            (String(resource.object_) !== objectId || resource.type !== item.kind),
                        );
                    });
                if (!functionCollision && !stateCollision) {
                    token = candidate;
                    maps = candidateMaps;
                    break;
                }
            }
            if (!maps) throw new Error('ENTRY_OBJECT_BINDING_ID_UNAVAILABLE');
        } else {
            maps = bindingMaps(packageState.plan, token, object);
        }
        maps.objectMetrics = objectMetricsFor(object);
        const boundPlan = memoObjectPlan(packageState.plan, maps);
        const sourceFunctionId = blockType.slice(5);
        const targetFunctionId = maps.functionIds.get(sourceFunctionId) || sourceFunctionId;
        const requiredIds = new Set(
            groupedFirstUseFunctionModels(packageState, boundPlan, targetFunctionId, true).map(
                (model) => model.id,
            ),
        );

        for (const type of pendingTypes || []) {
            const id = maps.functionIds.get(type.slice(5));
            if (!id || id === targetFunctionId) continue;
            for (const model of groupedFirstUseFunctionModels(packageState, boundPlan, id, true)) {
                requiredIds.add(model.id);
            }
        }
        const sourceModel = boundPlan.functions.find((model) => model.id === targetFunctionId);
        const choice = packageState.functionChoices?.find((item) =>
            item.options.some((option) => option.sourceId === sourceModel?.sourceId),
        );
        const preparedIds = new Set(requiredIds);
        for (const option of choice?.options || []) {
            const target = boundPlan.functions.find((model) => model.sourceId === option.sourceId);
            if (!target) continue;
            for (const model of firstUseFunctionModels(boundPlan, target.id, false)) {
                if (model.binding === 'object') preparedIds.add(model.id);
            }
        }
        const objectBlockTypes = new Set();
        walkObjectScriptTypes(object, (node) => {
            if (typeof node.type === 'string') objectBlockTypes.add(node.type);
        });
        for (const adapter of packageState.activeNativeAdapters || []) {
            if (!objectBlockTypes.has(adapter.nativeType)) continue;
            const adapterFunctionId = maps.functionIds.get(adapter.function) || adapter.function;
            for (const model of firstUseFunctionModels(boundPlan, adapterFunctionId, false)) {
                requiredIds.add(model.id);
                preparedIds.add(model.id);
            }
        }
        const requiredModels = boundPlan.functions.filter((model) => requiredIds.has(model.id));
        const objectModels = boundPlan.functions.filter((model) => model.binding === 'object');
        const functions = new Map(
            objectModels
                .map((model) => [model.id, Entry.variableContainer.getFunction(model.id)])
                .filter(([, func]) => Boolean(func)),
        );
        let candidateAliases;
        try {
            candidateAliases = savedAliases(packageState, maps, object, sourceFunctionId);
        } catch (error) {
            if (error?.message === 'CANDIDATE_SAVED_OWNER_NOT_LITERAL') warnBrokenOwnerCalls(object);
            throw error;
        }
        warnBrokenOwnerCalls(object, candidateAliases.skippedOwnerCalls);
        const replaceOwners = foreignOwnerAliases(object, candidateAliases).map((id) => {
            const alias = candidateAliases.get(id);
            candidateAliases.delete(id);
            return { workerId: alias.id, owner: alias.owner };
        });

        Object.defineProperty(boundPlan, '__candidateAliases', {
            value: candidateAliases,
            configurable: true,
            writable: true,
        });
        for (const [id, alias] of candidateAliases) {
            if (!functions.has(id)) functions.set(id, Entry.variableContainer.getFunction(alias.id));
        }
        const objectStateItems = [
            ...boundPlan.objectState,
            ...boundPlan.dependencyState.filter((item) => item.objectBinding),
        ];
        const resources = objectStateItems.map(stateResource);
        const resourceCount = resources.filter(Boolean).length;
        const ownResourceCount = resources.slice(0, boundPlan.objectState.length).filter(Boolean).length;
        const resourcesMatch = resources.every((resource, index) =>
            Boolean(
                resource
                    ? String(resource.object_) === objectId && resource.type === objectStateItems[index].kind
                    : true,
            ),
        );
        const providedObjectStateIds = new Set(
            packageState.plan.provides
                .filter((item) => item.binding === 'object')
                .map((item) => item.entryId),
        );
        const reusableProvidedSeed =
            !functions.size &&
            ownResourceCount > 0 &&
            resources.slice(0, boundPlan.objectState.length).every((resource, index) => {
                if (!resource) return true;
                const source = packageState.plan.objectState[index];
                const model = resource.toJSON?.() || resource;
                return (
                    providedObjectStateIds.has(source.entryId) &&
                    String(model.name ?? resource.name_ ?? '') === source.name &&
                    String(model.variableType ?? resource.variableType_ ?? resource.type ?? '') ===
                        source.kind
                );
            });
        if (
            (functions.size && ownResourceCount !== boundPlan.objectState.length) ||
            (!functions.size && ownResourceCount && !reusableProvidedSeed) ||
            !resourcesMatch
        ) {
            throw new Error('ENTRY_OBJECT_BINDING_PARTIAL');
        }
        if (
            !packageState.contracts ||
            !sameContracts(contractsForPlan(packageState.plan), packageState.contracts)
        ) {
            throw new Error('ENTRY_OBJECT_BINDING_CONTRACT_CHANGED');
        }
        const missingIds = new Set(
            boundPlan.functions
                .filter(
                    (model) =>
                        preparedIds.has(model.id) && model.binding === 'object' && !functions.has(model.id),
                )
                .map((model) => model.id),
        );
        let lowered = [];
        let transient = new Map();
        if (missingIds.size) {
            const displaced = new Map();
            try {
                prepareFunctionCallSchemas(boundPlan, displaced);
                lowered = lowerPlan(boundPlan, packageState.contracts, objectId, (model) =>
                    missingIds.has(model.id),
                );
                transient = await constructTransientFunctions(lowered);
                prepareFunctionCallSchemas(boundPlan, displaced);
            } finally {
                restoreDisplacedFunctionSchemas(displaced);
            }
        }
        return {
            objectId,
            token,
            maps,
            plan: boundPlan,
            existing: !missingIds.size && resourceCount === resources.length,
            functions: new Map([...functions, ...transient]),
            models: lowered.map((item) => item.model),
            stateModels: objectStateItems
                .filter((item) => !stateResource(item))
                .map((item) => objectStateModel(item, objectId)),
            candidateAliases,
            replaceOwners,
            requiredModels: requiredModels.map((model) =>
                candidateAliases.has(model.id) ? { ...model, id: candidateAliases.get(model.id).id } : model,
            ),
        };
    };

    const OBJECT_BINDING_STATE_ERRORS = new Set([
        'ENTRY_OBJECT_BINDING_PARTIAL',
        'ENTRY_OBJECT_BINDING_AMBIGUOUS',
        'ENTRY_DEPENDENCY_BINDING_AMBIGUOUS',
        'ENTRY_OBJECT_BINDING_ID_UNAVAILABLE',
        'CANDIDATE_SAVED_OWNER_NOT_LITERAL',
        'CANDIDATE_SAVED_OWNER_AMBIGUOUS',
        'CANDIDATE_SAVED_FUNCTION_AMBIGUOUS',
    ]);
    const prepareFirstUseObjectBindings = async (
        packageState,
        primaryObject,
        requestedBlockType,
        pendingTypes,
    ) => {
        const primaryId = String(primaryObject?.id || '');
        if (!primaryId) throw new Error('ENTRY_OBJECT_BINDING_TARGET_MISSING');

        const service = packageState.plan.projectService;
        const ordered = serviceBindsEveryObject(service)
            ? [primaryObject, ...nativeAdapterRuntimeObjects()]
            : [primaryObject];
        const seen = new Set();
        const bindings = [];
        for (const object of ordered) {
            const objectId = String(object?.id || '');
            if (!objectId || seen.has(objectId)) continue;
            seen.add(objectId);
            const blockType = objectId === primaryId ? requestedBlockType : `func_${service.sampleFunction}`;
            try {
                bindings.push(
                    await prepareObjectBinding(
                        packageState,
                        object,
                        blockType,
                        objectId === primaryId ? pendingTypes : undefined,
                    ),
                );
            } catch (error) {
                if (objectId === primaryId || !OBJECT_BINDING_STATE_ERRORS.has(error?.message)) throw error;
            }
        }
        if (!bindings.length || bindings[0].objectId !== primaryId) {
            throw new Error('ENTRY_OBJECT_BINDING_TARGET_MISSING');
        }

        if (
            bindings.every(
                (binding) =>
                    !binding.existing &&
                    binding.stateModels.length > 0 &&
                    binding.requiredModels.every(
                        (model) => !globalThis.Entry.variableContainer.getFunction(model.id),
                    ),
            )
        ) {
            const suffixes = new Set(
                bindings[0].requiredModels
                    .filter((model) => model.binding === 'object' && model.visibility === 'private')
                    .map((model) => model.id.slice(-4)),
            );
            for (const binding of bindings.slice(1)) {
                const wanted = binding.plan.functions.filter(
                    (model) =>
                        model.binding === 'object' &&
                        model.visibility === 'private' &&
                        suffixes.has(model.id.slice(-4)) &&
                        !binding.requiredModels.some((item) => item.id === model.id),
                );
                if (!wanted.length) continue;
                const ids = new Set(wanted.map((model) => model.id));
                const lowered = lowerPlan(binding.plan, packageState.contracts, binding.objectId, (model) =>
                    ids.has(model.id),
                );
                const prepared = await constructTransientFunctions(lowered);
                binding.functions = new Map([...binding.functions, ...prepared]);
                binding.models.push(...lowered.map((item) => item.model));
                binding.requiredModels.push(...wanted);
            }
        }
        return bindings;
    };

    const packagePrefix = (plan) => plan.package.admittedDigest.slice(0, 24);
    const ownedFunctionId = (plan, functionId) => {
        const access = String(functionId).match(
            new RegExp('^(ers0g' + packagePrefix(plan) + '[0-9a-f]{24})access[0-9]+$'),
        );
        if (access) {
            return Object.values(globalThis.Entry?.variableContainer?.functions_ || {}).some((func) => {
                if (
                    !String(func.id).startsWith(access[1]) ||
                    String(func.id).slice(access[1].length).startsWith('access') ||
                    !ownedFunctionId(plan, func.id)
                )
                    return false;
                const calls = (value) =>
                    value &&
                    typeof value === 'object' &&
                    (value.type === 'func_' + functionId || Object.values(value).some(calls));
                return calls(func.content.toJSON());
            });
        }
        const shared = String(functionId).match(
            new RegExp('^ers0g' + packagePrefix(plan) + '[0-9a-f]{24}([0-9a-z]{4})$'),
        );
        if (shared)
            return plan.functions.some(
                (model) =>
                    model.binding === 'object' &&
                    (model.visibility === 'private' || model.type === 'normal') &&
                    model.id.slice(-4) === shared[1],
            );
        if (plan.functions.some((model) => model.binding === 'package' && model.id === functionId))
            return true;
        const match = String(functionId).match(
            new RegExp(`^ers0${packagePrefix(plan)}[0-9a-f]{24}([0-9a-z]{4})$`),
        );
        return Boolean(
            match &&
            plan.functions.some((model) => model.binding === 'object' && model.id.slice(-4) === match[1]),
        );
    };
    const stopManagedFunctionExecutors = (Entry, owns) => {
        const functions = Object.values(Entry?.variableContainer?.functions_ || {});
        const managedCodes = new Set(
            functions
                .filter((func) => owns(String(func?.id || '')))
                .map((func) => func?.content)
                .filter(Boolean),
        );
        const candidates = new Set();
        const visited = new Set();
        const visitExecutor = (executor) => {
            if (!executor || visited.has(executor)) return;
            visited.add(executor);
            const scopes = [executor.scope, ...(executor._callStack || [])];
            for (const scope of scopes) {
                const nested = scope?.funcExecutor;
                if (nested && managedCodes.has(scope?.funcCode)) candidates.add(nested);
                visitExecutor(nested);
            }
        };
        for (const func of functions) {
            for (const executor of func?.content?.executors || []) visitExecutor(executor);
        }
        for (const object of Entry?.container?.getAllObjects?.() || []) {
            for (const executor of object?.script?.executors || []) visitExecutor(executor);
        }
        for (const content of managedCodes) {
            for (const executor of content?.executors || []) candidates.add(executor);
        }
        const active = [...candidates].filter((executor) => !executor?.isEnd?.());
        for (const executor of active) {
            executor.result = {
                values: [],
                getParams: () => [],
                getValue: () => undefined,
            };
            executor.execute = () => undefined;
        }
        for (const content of managedCodes) content.clearExecutors?.();
        for (const executor of active) {
            if (!executor?.isEnd?.()) executor.end?.();
        }
        return active.length;
    };
    const ensureManagedFunctionStopBoundary = () => {
        const Entry = globalThis.Entry;
        const key = Symbol.for('entryroot.managed-function-stop-boundary/2');
        const implementation = 'managed-functions-before-stop/2';
        const existing = Entry?.Code?.[key];
        if (existing) {
            existing.refresh?.();
            return (
                existing.implementation === implementation &&
                Entry.Code.prototype.raiseEvent?.__entryRootManagedStopBoundary === existing &&
                Entry.Executor.prototype.execute?.__entryRootManagedStopBoundary === existing
            );
        }
        if (
            typeof Entry?.addEventListener !== 'function' ||
            typeof Entry?.Code !== 'function' ||
            typeof Entry.Code.prototype?.raiseEvent !== 'function' ||
            typeof Entry?.Executor !== 'function' ||
            typeof Entry.Executor.prototype?.execute !== 'function'
        )
            return false;
        let knownCodes = new WeakSet();
        let managedCodes = new WeakSet();
        const refresh = () => {
            knownCodes = new WeakSet();
            managedCodes = new WeakSet();
            let managedCount = 0;
            for (const func of Object.values(Entry.variableContainer?.functions_ || {})) {
                const code = func?.content;
                if (!code || (typeof code !== 'object' && typeof code !== 'function')) continue;
                knownCodes.add(code);
                if (!pluginFunctionType.test(`func_${String(func?.id || '')}`)) continue;
                managedCodes.add(code);
                managedCount += 1;
            }
            controller.managedCodeCount = managedCount;
        };
        const controller = {
            implementation,
            stopCount: 0,
            clearedExecutors: 0,
            blockedStarts: 0,
            blockedExecutions: 0,
            managedCodeCount: 0,
            refresh,
            isManagedCode(code) {
                if (code && !knownCodes.has(code)) refresh();
                return Boolean(code && managedCodes.has(code));
            },
            facts() {
                return {
                    implementation,
                    stopCount: this.stopCount,
                    clearedExecutors: this.clearedExecutors,
                    blockedStarts: this.blockedStarts,
                    blockedExecutions: this.blockedExecutions,
                    managedCodeCount: this.managedCodeCount,
                };
            },
        };
        const originalRaiseEvent = Entry.Code.prototype.raiseEvent;
        let misses;
        const guardedRaiseEvent = function (eventType, entity, value) {
            if (eventType === 'when_message_cast' && misses?.(this, value)) return [];
            if (
                eventType === 'funcDef' &&
                !Entry.engine?.isState?.('run') &&
                controller.isManagedCode(this)
            ) {
                controller.blockedStarts += 1;
                const scope = {
                    block: null,
                    values: [],
                    getParams: () => [],
                    getValue: () => undefined,
                };
                return [
                    {
                        scope,
                        result: scope,
                        register: {},
                        localVariables: [],
                        execute: () => ({ promises: [], blocks: [] }),
                        isEnd: () => true,
                        end: () => undefined,
                    },
                ];
            }
            return Reflect.apply(originalRaiseEvent, this, arguments);
        };
        Object.defineProperty(guardedRaiseEvent, '__entryRootManagedStopBoundary', {
            value: controller,
        });
        Entry.Code.prototype.raiseEvent = guardedRaiseEvent;
        const originalExecute = Entry.Executor.prototype.execute;
        const guardedExecute = function () {
            if (!Entry.engine?.isState?.('run') && controller.isManagedCode(this.code)) {
                controller.blockedExecutions += 1;
                this.result = {
                    values: [],
                    getParams: () => [],
                    getValue: () => undefined,
                };
                if (!this.isEnd?.()) this.end?.();
                return undefined;
            }
            return Reflect.apply(originalExecute, this, arguments);
        };
        Object.defineProperty(guardedExecute, '__entryRootManagedStopBoundary', {
            value: controller,
        });
        Entry.Executor.prototype.execute = guardedExecute;
        refresh();
        let restoreReads, restoreInputs, restoreLayer;
        Entry.addEventListener('run', () => {
            restoreLayer?.();
            restoreLayer = null;
            restoreInputs?.();
            restoreInputs = null;
            misses = null;
            refresh();
            if (controller.managedCodeCount && Entry.type === 'workspace') {
                restoreLayer = globalThis[Symbol.for('entryroot.editor-scale/1')]?.beginPlayback?.();
                restoreReads ||= beginStateReads(Entry.variableContainer);
                const project = new WeakSet();
                for (const func of Object.values(Entry.variableContainer?.functions_ || {})) {
                    if (func?.content instanceof Entry.Code) project.add(func.content);
                }
                for (const object of Entry.container?.getAllObjects?.() || []) {
                    if (object?.script instanceof Entry.Code) project.add(object.script);
                }
                restoreInputs = beginInputReads(Entry, project);
                misses = messageMiss(Entry, originalRaiseEvent);
            }
        });
        Entry.addEventListener('beforeStop', () => {
            misses = null;
            restoreLayer?.();
            restoreLayer = null;
            restoreInputs?.();
            restoreInputs = null;
            restoreReads?.();
            restoreReads = null;
            refresh();
            controller.stopCount += 1;
            controller.clearedExecutors += stopManagedFunctionExecutors(
                Entry,

                (functionId) => pluginFunctionType.test(`func_${functionId}`),
            );
        });
        Object.defineProperty(Entry.Code, key, { value: controller });
        return Entry.Code[key] === controller;
    };
    const publicBlockBinding = (plan, blockType) => {
        const functionId = String(blockType).startsWith('func_') ? String(blockType).slice(5) : '';
        if (!functionId) return null;
        const direct = plan.functions.find(
            (model) => model.visibility === 'public' && model.id === functionId,
        );
        if (direct) return { model: direct, token: null };
        const shared = functionId.match(new RegExp(`^ers0g${packagePrefix(plan)}[0-9a-f]{24}([0-9a-z]{4})$`));
        if (shared) {
            const model = plan.functions.find(
                (item) =>
                    item.binding === 'object' &&
                    item.visibility === 'public' &&
                    item.type === 'normal' &&
                    item.id.slice(-4) === shared[1],
            );

            return model ? { model, token: null } : null;
        }
        const match = functionId.match(new RegExp(`^ers0${packagePrefix(plan)}([0-9a-f]{24})([0-9a-z]{4})$`));
        if (!match) return null;
        const model = plan.functions.find(
            (item) =>
                item.binding === 'object' && item.visibility === 'public' && item.id.slice(-4) === match[2],
        );
        return model ? { model, token: match[1] } : null;
    };
    const publicReferencesInObject = (plan, object) => {
        let count = 0;
        walkObjectScriptTypes(object, (node) => {
            if (publicBlockBinding(plan, node.type)) count += 1;
        });
        return count;
    };

    const projectBlockTypes = () => {
        const Entry = globalThis.Entry;
        const objects = (Entry.container?.getAllObjects?.() || []).map((object) => {
            const types = [];
            walkObjectScriptTypes(object, (node) => types.push(node.type));
            return types;
        });
        const functions = Object.values(Entry.variableContainer?.functions_ || {}).map((func) => {
            const types = [];
            try {
                walkCodeData(func.content, (node) => types.push(node.type));
            } catch {
                types.length = 0;
            }
            return { id: String(func?.id || ''), types };
        });
        return { objects, functions };
    };
    const externalPublicReferences = (packageState, collected = projectBlockTypes()) => {
        const plan = packageState.plan;
        const tokens = new Set();
        let count = 0;
        const countType = (type) => {
            const binding = publicBlockBinding(plan, type);
            if (!binding) return;
            count += 1;
            if (binding.token) tokens.add(binding.token);
        };
        for (const types of collected.objects) types.forEach(countType);
        for (const { id, types } of collected.functions) {
            if (ownedFunctionId(plan, id)) continue;
            types.forEach(countType);
        }
        return { count, tokens };
    };
    const ownedFunctionModels = (packageState) =>
        (globalThis.Entry?.variableContainer?.getFunctionJSON?.() || []).filter((model) =>
            ownedFunctionId(packageState.plan, model.id),
        );
    const ownedStateModels = (packageState) => {
        const plan = packageState.plan;
        const sharedIds = new Set(plan.sharedState.map((item) => item.entryId));
        const suffixes = new Set(plan.objectState.map((item) => item.entryId.slice(-4)));
        const pattern = new RegExp(`^ers0r${packagePrefix(plan)}[0-9a-f]{24}([0-9a-z]{4})$`);
        const Entry = globalThis.Entry;
        return (Entry?.variableContainer?.getVariableJSON?.() || [])
            .filter((model) => {
                if (sharedIds.has(model.id)) return true;
                const match = String(model.id).match(pattern);
                return Boolean(match && suffixes.has(match[1]));
            })
            .map((model) => {
                const resources =
                    model.variableType === 'list'
                        ? Entry.variableContainer.lists_
                        : Entry.variableContainer.variables_;
                const index = resources.findIndex((resource) => modelId(resource) === model.id);
                return { ...model, [OBJECT_STATE_COLLECTION_INDEX]: index };
            })
            .concat(
                plan.sharedState
                    .filter((item) => item.kind === 'table')
                    .map((item) => tableResource(item.entryId))

                    .filter(Boolean)
                    .map((table) => ({
                        id: table.id,
                        name: table.name,
                        fields: jsonClone(table.fields),
                        data: jsonClone(table.origin),
                        variableType: 'table',
                        object: null,
                    })),
            );
    };

    return {
        firstUseFunctionModels,
        groupedFirstUseFunctionModels,
        foreignOwnerAliases,
        prepareObjectBinding,
        OBJECT_BINDING_STATE_ERRORS,
        prepareFirstUseObjectBindings,
        packagePrefix,
        ownedFunctionId,
        ensureManagedFunctionStopBoundary,
        publicBlockBinding,
        publicReferencesInObject,
        projectBlockTypes,
        externalPublicReferences,
        ownedFunctionModels,
        ownedStateModels,
    };
});
