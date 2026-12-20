'use strict';

globalThis[Symbol.for('entryroot.block-data.editor/1')].define?.('runtime-functions', (bindings, link) => {
    const {
        JSON,
        has,
        inputCarrierKind,
        canonical,
        jsonClone,
        internalServiceObject,
        serviceObjectIdPattern,
        nativeAdapterContract,
        contractsForPlan,
        nativeAdapterBindingToken,
        prepareFunctionCallSchemas,
        restoreDisplacedFunctionSchemas,
        instantiateObjectPlan,
        lowerPlan,
    } = bindings;
    let walkData, bindingTokenInObject, bindingMaps, objectMetricsFor, firstUseFunctionModels;
    link((ports) => {
        ({ walkData, bindingTokenInObject, bindingMaps, objectMetricsFor, firstUseFunctionModels } = ports);
    });

    const resolveMenus = async (func, pendingMenus) => {
        const Entry = globalThis.Entry;
        for (const pending of pendingMenus) {
            const block = func.getBlockById(pending.blockId);
            const descriptor = block?._schema?.params?.[pending.index];
            if (!block || !descriptor) throw new Error('ENTRY_BLOCK_MENU_MISSING');
            let options = [];
            if (typeof descriptor.menuName === 'function') {
                options = await descriptor.menuName(block);
            } else if (typeof descriptor.menuName === 'string') {
                const object = block.getCode?.()?.object || Entry.playground?.object;
                options = await Entry.container?.getDropdownList?.(descriptor.menuName, object);
            } else if (Array.isArray(descriptor.options)) options = descriptor.options;
            const language = globalThis.Lang?.type;
            const fallback = globalThis.Lang?.fallbackType;
            const label = pending.labels[language] ?? pending.labels[fallback];
            const matches = Array.isArray(options)
                ? options.filter((item) => Array.isArray(item) && String(item[0]) === label)
                : [];
            if (typeof label !== 'string' || matches.length !== 1) {
                throw new Error('ENTRY_BLOCK_MENU_OPTION_MISSING');
            }
            block.params[pending.index] = matches[0][1];
        }
    };

    const constructFunctionWithoutMenuRefresh = (model) => {
        const Entry = globalThis.Entry;
        const previous = Entry?.Func?.updateMenu;
        if (typeof previous !== 'function') throw new Error('ENTRY_FUNCTION_MENU_MISSING');
        const codePrototype = Entry?.Code?.prototype;
        const previousLoad = codePrototype?.load;
        const running = Entry?.engine?.isState?.('run') === true;
        if (running && typeof previousLoad !== 'function') {
            throw new Error('ENTRY_FUNCTION_CODE_LOAD_MISSING');
        }

        if (running)
            codePrototype.load = function (code) {
                let header;
                try {
                    header = (Array.isArray(code) ? code : JSON.parse(code))?.[0]?.[0]?.type;
                } catch {}
                if (
                    !['function_create', 'function_create_value'].includes(header) ||
                    !Entry.engine.isState('run')
                ) {
                    return Reflect.apply(previousLoad, this, [code]);
                }
                const originalIsState = Entry.engine.isState;
                Entry.engine.isState = function (state) {
                    return state === 'run' ? false : Reflect.apply(originalIsState, this, [state]);
                };
                try {
                    return Reflect.apply(previousLoad, this, [code]);
                } finally {
                    Entry.engine.isState = originalIsState;
                }
            };
        const paused = () => {};
        Object.defineProperty(paused, '__entryRootFunctionUiBatch', { value: true });
        try {
            if (previous.__entryRootFunctionUiBatch !== true) Entry.Func.updateMenu = paused;
            return new Entry.Func(jsonClone(model));
        } finally {
            Entry.Func.updateMenu = previous;
            if (running) codePrototype.load = previousLoad;
        }
    };

    const batchFunctionUi = (operation) => {
        const Entry = globalThis.Entry;
        const container = Entry?.variableContainer;
        const previousMenu = Entry?.Func?.updateMenu;
        const previousList = container?.updateList;
        if (
            typeof operation !== 'function' ||
            typeof previousMenu !== 'function' ||
            typeof previousList !== 'function'
        ) {
            throw new Error('ENTRY_FUNCTION_UI_MISSING');
        }
        if (
            previousMenu.__entryRootFunctionUiBatch === true &&
            previousList.__entryRootFunctionUiBatch === true
        )
            return operation();
        if (
            previousMenu.__entryRootFunctionUiBatch === true ||
            previousList.__entryRootFunctionUiBatch === true
        ) {
            throw new Error('ENTRY_FUNCTION_UI_BATCH_CHANGED');
        }
        const pausedMenu = () => {};
        const pausedList = () => {};
        Object.defineProperty(pausedMenu, '__entryRootFunctionUiBatch', { value: true });
        Object.defineProperty(pausedList, '__entryRootFunctionUiBatch', { value: true });
        Entry.Func.updateMenu = pausedMenu;
        container.updateList = pausedList;
        let succeeded = false;
        try {
            const result = operation();
            succeeded = true;
            return result;
        } finally {
            Entry.Func.updateMenu = previousMenu;
            container.updateList = previousList;
            if (succeeded) {
                previousList.call(container);
                previousMenu.call(Entry.Func);
            }
        }
    };

    const constructTransientFunctions = async (lowered) => {
        const Entry = globalThis.Entry;
        const functions = new Map();
        try {
            for (const item of lowered) {
                const func = constructFunctionWithoutMenuRefresh(item.model);
                if (func.blockMenuBlock && typeof func.blockMenuBlock.destroy === 'function') {
                    func.blockMenuBlock.destroy();
                    func.blockMenuBlock = null;
                }
                await resolveMenus(func, item.pendingMenus);
                if (typeof func.generateBlock === 'function') func.generateBlock();
                functions.set(item.model.id, func);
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

    const constructRuntimeFunctionWithoutWorkspaceView = (model, source) => {
        const Entry = globalThis.Entry;

        const { content, ...descriptor } = model;
        const func = constructFunctionWithoutMenuRefresh(descriptor);
        func.content = new Entry.Code(content);
        const inputs = new Map(source.inputs.map((input) => [input.id, input]));
        let parameterIndex = 0;
        for (const segment of source.template) {
            if (!has(segment, 'input')) continue;
            const input = inputs.get(segment.input);
            if (!input) throw new Error('ENTRY_NATIVE_RUNTIME_INPUT_MISSING');
            func.paramMap[`${inputCarrierKind(input)}Param_${input.parameterId}`] = parameterIndex;
            parameterIndex += 1;
        }
        for (const block of Object.values(func.content?._blockMap || {})) {
            Entry.Func.registerParamBlock(block.type);
        }

        if (Entry.variableContainer?.functions_?.[model.id] === func) {
            delete Entry.variableContainer.functions_[model.id];
        }
        return func;
    };

    const nativeAdapterRuntimeObjects = () => {
        const Entry = globalThis.Entry;
        const menu = Entry.getMainWS?.()?.getBlockMenu?.();

        return (Entry.container?.getAllObjects?.() || []).filter(
            (object) =>
                !serviceObjectIdPattern.test(String(object?.id || '')) &&
                !internalServiceObject(menu, object),
        );
    };
    const nativeAdapterRuntimeObjectSignature = (plan = null) =>
        canonical(
            nativeAdapterRuntimeObjects()
                .map((object) => ({
                    id: String(object?.id || ''),
                    token: plan?.objectState?.length ? bindingTokenInObject(plan, object) : null,
                }))
                .sort((left, right) => left.id.localeCompare(right.id, 'en')),
        );
    const nativeAdapterRuntimeUsage = (packageState) => {
        const Entry = globalThis.Entry;
        const nativeTypes = new Set(
            (packageState.activeNativeAdapters || []).map((adapter) => adapter.nativeType),
        );
        const byObject = new Map();
        if (!nativeTypes.size) return { byObject, signature: canonical([]) };
        const codeTypes = new Map();
        const typesIn = (code) => {
            if (!code || typeof code.getThreads !== 'function') return null;
            if (!codeTypes.has(code)) {
                const types = new Set();
                const pending = code.getThreads();
                while (pending.length) {
                    const node = pending.pop();
                    if (!node || typeof node !== 'object') continue;
                    if (Array.isArray(node)) {
                        for (const child of node) pending.push(child);
                    } else if (typeof node.getBlocks === 'function') {
                        for (const child of node.getBlocks()) pending.push(child);
                    } else {
                        if (typeof node.type === 'string') types.add(node.type);
                        for (const child of node.params || []) pending.push(child);
                        for (const child of node.statements || []) pending.push(child);
                    }
                }
                codeTypes.set(code, types);
            }
            return codeTypes.get(code);
        };
        for (const object of nativeAdapterRuntimeObjects()) {
            const used = new Set();
            const visited = new Set();
            const pending = [object.script];
            while (pending.length) {
                const code = pending.pop();
                if (visited.has(code)) continue;
                visited.add(code);
                const types = typesIn(code);

                if (!types) {
                    nativeTypes.forEach((type) => used.add(type));
                    continue;
                }
                for (const type of types) {
                    if (nativeTypes.has(type)) used.add(type);
                    if (!type.startsWith('func_')) continue;
                    const id = type.slice(5);
                    const func =
                        Entry.variableContainer?.functions_?.[id] || packageState.functions?.get?.(id);
                    pending.push(func?.content);
                }
            }
            byObject.set(String(object.id), used);
        }
        return {
            byObject,
            signature: canonical(
                [...byObject]
                    .map(([id, types]) => [id, [...types].sort()])
                    .sort(([left], [right]) => left.localeCompare(right, 'en')),
            ),
        };
    };
    const prepareNativeAdapterRuntime = (packageState, usage = nativeAdapterRuntimeUsage(packageState)) => {
        const displaced = new Map();
        try {
            return prepareNativeAdapterRuntimeSchemas(packageState, usage, displaced);
        } finally {
            restoreDisplacedFunctionSchemas(displaced);
        }
    };
    // 실행기가 참조하는 블록 정의는 현재 프로젝트에 필요한 것만 준비한다.
    const prepareNativeAdapterRuntimeSchemas = (packageState, usage, displaced) => {
        const Entry = globalThis.Entry;
        const plan = packageState.plan;
        const lowerRequired = (boundPlan, requiredIds, objectId, receiver) => {
            const existing = (id) =>
                Entry.variableContainer?.functions_?.[id] || packageState.functions.get(id);
            const required = boundPlan.functions.filter((model) => requiredIds.has(model.id));

            const missing = new Set(required.filter((model) => !existing(model.id)).map((model) => model.id));
            const lowered = missing.size
                ? lowerPlan(
                      boundPlan,
                      contractsForPlan(plan),
                      objectId,
                      (model) => missing.has(model.id),
                      receiver,
                  )
                : [];
            const byId = new Map(lowered.map((item) => [item.model.id, item]));
            return required.map(
                (model) =>
                    byId.get(model.id) || {
                        source: model,
                        model: { id: model.id, type: model.type },
                        pendingMenus: [],
                    },
            );
        };
        const supported = [];
        for (const adapter of packageState.activeNativeAdapters || []) {
            const contract = nativeAdapterContract(plan, adapter);
            const required = firstUseFunctionModels(plan, adapter.function, false);
            let needsObjectMetric = false;
            for (const model of required) {
                walkData(model, (node) => {
                    needsObjectMetric ||= node.kind === 'objectMetric';
                });
            }

            if (!plan.objectState.length && needsObjectMetric) continue;
            supported.push({ adapter, contract, required });
        }
        if (!supported.length) {
            return {
                functions: new Map(),
                models: [],
                persistedIds: new Set(),
                targets: new Map(),
                transientIds: new Set(),
                objectSignature: nativeAdapterRuntimeObjectSignature(plan),
                usageSignature: usage.signature,
            };
        }
        if (plan.objectState.length) {
            const objects = nativeAdapterRuntimeObjects();
            const objectSignature = nativeAdapterRuntimeObjectSignature(plan);
            const functions = new Map();
            const models = [];
            const persistedIds = new Set();
            const transientIds = new Set();
            const targets = new Map(supported.map(({ adapter }) => [adapter.nativeType, new Map()]));
            try {
                for (const object of objects) {
                    const objectId = String(object?.id || '');
                    const token = bindingTokenInObject(plan, object);
                    if (!objectId || !token) continue;
                    const objectAdapters = supported.filter(({ adapter }) =>
                        usage.byObject.get(objectId)?.has(adapter.nativeType),
                    );
                    if (!objectAdapters.length) continue;
                    const maps = bindingMaps(plan, token, object);
                    maps.objectMetrics = objectMetricsFor(object);

                    const neededSourceIds = new Set(
                        objectAdapters.flatMap(({ required }) => required.map((model) => model.id)),
                    );
                    const boundPlan = instantiateObjectPlan(
                        {
                            ...plan,
                            functions: plan.functions.filter((model) => neededSourceIds.has(model.id)),
                        },
                        maps,
                    );
                    const requiredIds = new Set(
                        objectAdapters.flatMap(({ required }) =>
                            required.map((model) => maps.functionIds.get(model.id) || model.id),
                        ),
                    );
                    prepareFunctionCallSchemas(boundPlan, displaced);
                    const lowered = lowerRequired(boundPlan, requiredIds, objectId, { objects });
                    if (lowered.some((item) => item.pendingMenus.length)) {
                        throw new Error('ENTRY_NATIVE_RUNTIME_MENU_UNRESOLVED');
                    }
                    for (const item of lowered) {
                        const stored = Entry.variableContainer?.functions_?.[item.model.id];
                        const prepared = packageState.functions.get(item.model.id);
                        let func = stored || prepared;
                        if (stored) persistedIds.add(item.model.id);
                        if (!func) {
                            try {
                                func = constructRuntimeFunctionWithoutWorkspaceView(item.model, item.source);
                            } catch (error) {
                                throw new Error(
                                    `ENTRY_NATIVE_RUNTIME_FUNCTION_CREATE:${item.model.id}` +
                                        `:${error?.message || error}`,
                                    { cause: error },
                                );
                            }
                            func.blockMenuBlock?.destroy?.();
                            func.blockMenuBlock = null;
                            func.generateBlock?.();
                            transientIds.add(item.model.id);
                        }
                        functions.set(item.model.id, func);
                        models.push(item.model);
                    }
                    const objectStateItems = [
                        ...boundPlan.objectState,
                        ...boundPlan.dependencyState.filter((item) => item.objectBinding),
                    ];
                    for (const { adapter, contract } of objectAdapters) {
                        const targetId = maps.functionIds.get(adapter.function) || adapter.function;
                        const target = boundPlan.functions.find((model) => model.id === targetId);
                        if (!target || !functions.has(targetId)) {
                            throw new Error('ENTRY_NATIVE_RUNTIME_TARGET_MISSING');
                        }
                        targets.get(adapter.nativeType).set(objectId, {
                            adapter,
                            contract,
                            target,
                            targetId,
                            objectId,
                            objectStateItems,
                            requiredFunctionIds: [...requiredIds],
                        });
                    }
                }
                return {
                    functions,
                    models,
                    persistedIds,
                    targets,
                    transientIds,
                    objectSignature,
                    usageSignature: usage.signature,
                };
            } catch (error) {
                for (const id of transientIds) {
                    const func = functions.get(id);
                    try {
                        func?.destroy?.();
                    } catch {}
                }
                throw error;
            }
        }
        const requiredSourceIds = new Set(
            supported.flatMap(({ required }) => required.map((model) => model.id)),
        );
        const maps = bindingMaps(plan, nativeAdapterBindingToken(plan));
        const boundPlan = instantiateObjectPlan(plan, maps);
        const requiredIds = new Set([...requiredSourceIds].map((id) => maps.functionIds.get(id) || id));
        const objects = nativeAdapterRuntimeObjects();
        const objectSignature = nativeAdapterRuntimeObjectSignature(plan);
        prepareFunctionCallSchemas(boundPlan, displaced);
        const lowered = lowerRequired(boundPlan, requiredIds, null, { dynamicSelf: true, objects });
        if (lowered.some((item) => item.pendingMenus.length)) {
            throw new Error('ENTRY_NATIVE_RUNTIME_MENU_UNRESOLVED');
        }
        const functions = new Map();
        const persistedIds = new Set();
        const missing = [];
        for (const item of lowered) {
            const stored = Entry.variableContainer?.functions_?.[item.model.id];
            const prepared = packageState.functions.get(item.model.id);
            const func = stored || prepared;
            if (stored) persistedIds.add(item.model.id);
            if (func) functions.set(item.model.id, func);
            else missing.push(item);
        }
        const transient = new Map();
        try {
            for (const item of missing) {
                let func;
                try {
                    func = constructRuntimeFunctionWithoutWorkspaceView(item.model, item.source);
                } catch (error) {
                    throw new Error(
                        `ENTRY_NATIVE_RUNTIME_FUNCTION_CREATE:${item.model.id}:${error?.message || error}`,
                        { cause: error },
                    );
                }
                func.blockMenuBlock?.destroy?.();
                func.blockMenuBlock = null;
                func.generateBlock?.();
                transient.set(item.model.id, func);
            }
        } catch (error) {
            for (const func of transient.values()) {
                try {
                    func.destroy();
                } catch {}
            }
            throw error;
        }
        for (const [id, func] of transient) functions.set(id, func);
        prepareFunctionCallSchemas(boundPlan, displaced);
        const targets = new Map(
            supported.map(({ adapter, contract }) => {
                const targetId = maps.functionIds.get(adapter.function) || adapter.function;
                const target = boundPlan.functions.find((model) => model.id === targetId);
                if (!target || !functions.has(targetId)) {
                    throw new Error('ENTRY_NATIVE_RUNTIME_TARGET_MISSING');
                }
                return [adapter.nativeType, { adapter, contract, target, targetId }];
            }),
        );
        return {
            functions,
            models: lowered.map((item) => item.model),
            persistedIds,
            targets,
            transientIds: new Set(missing.map((item) => item.model.id)),
            objectSignature,
            usageSignature: usage.signature,
        };
    };
    const destroyNativeAdapterRuntime = (packageState) => {
        const runtimeState = packageState?.nativeAdapterRuntime;
        if (!runtimeState) return;
        for (const id of runtimeState.transientIds || []) {
            const func = runtimeState.functions.get(id);

            if (!func || globalThis.Entry?.variableContainer?.functions_?.[id] !== func) continue;
            try {
                func.destroy();
            } catch {}
        }
        packageState.nativeAdapterRuntime = null;
    };

    return {
        resolveMenus,
        constructFunctionWithoutMenuRefresh,
        batchFunctionUi,
        constructTransientFunctions,
        nativeAdapterRuntimeObjects,
        nativeAdapterRuntimeObjectSignature,
        nativeAdapterRuntimeUsage,
        prepareNativeAdapterRuntime,
        destroyNativeAdapterRuntime,
    };
});
