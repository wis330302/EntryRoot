'use strict';

globalThis[Symbol.for('entryroot.block-data.editor/1')].define?.('adapter-lifecycle', (bindings, link) => {
    const {
        pluginFunctionType,
        liveSavedForm,
        logicalCadenceGeneratedFunction,
        logicalCadenceFunctionId,
        NATIVE_ADAPTER_ARTIFACT_ID,
        compileNativeAdapterProject,
    } = bindings;
    let nativeAdapterRuntimeObjects,
        nativeAdapterRuntimeObjectSignature,
        nativeAdapterRuntimeUsage,
        prepareNativeAdapterRuntime,
        destroyNativeAdapterRuntime,
        stateResource,
        stateResourceMatches,
        hostServiceIdsForScene,
        hostServiceHasStandaloneResources,
        hostServiceCanUseProjectScheduler,
        hostServiceObjectMatches,
        hostServiceMessageName,
        hostServiceHasProjectScheduler,
        serviceObjectMatches;
    link((ports) => {
        ({
            nativeAdapterRuntimeObjects,
            nativeAdapterRuntimeObjectSignature,
            nativeAdapterRuntimeUsage,
            prepareNativeAdapterRuntime,
            destroyNativeAdapterRuntime,
            stateResource,
            stateResourceMatches,
            hostServiceIdsForScene,
            hostServiceHasStandaloneResources,
            hostServiceCanUseProjectScheduler,
            hostServiceObjectMatches,
            hostServiceMessageName,
            hostServiceHasProjectScheduler,
            serviceObjectMatches,
        } = ports);
    });

    const configureNativeAdapterCompiler = (configuration) => {
        const Entry = globalThis.Entry;
        const key = '__entryRootNativeAdapterCompiler';
        const implementation = 'native-adapters/1';

        Entry?.engine?.__entryRootLogicalCadenceController?.configure?.(null);

        const engineController = Entry?.engine?.[key];
        const scopeController = Entry?.Scope?.prototype?.run?.__entryRootNativeAdapterController;
        if (engineController && scopeController && engineController !== scopeController) {
            return false;
        }
        const existing = engineController || scopeController;
        if (existing?.configure) {
            if (existing.implementation !== implementation) return false;
            existing.configure(configuration);
            return configuration ? existing.attachEngine?.() === true : existing.detach?.() === true;
        }
        if (!configuration) return true;
        const originalScopeRun = Entry?.Scope?.prototype?.run;
        const artifactOwner = globalThis[Symbol.for('entryroot.artifact-compiler/1')];
        if (
            !Entry?.engine ||
            typeof originalScopeRun !== 'function' ||
            originalScopeRun.__entryRootNativeAdapterRuntime === true ||
            artifactOwner?.contract !== 'entryroot.artifact-compiler/1' ||
            typeof artifactOwner.register !== 'function'
        )
            return false;
        const nativeTypesFor = (value) =>
            new Set(
                (value?.nativePlans || []).flatMap((plan) =>
                    plan.nativeAdapters.map((adapter) => adapter.nativeType),
                ),
            );
        const runtime = {
            configuration,
            nativeTypes: nativeTypesFor(configuration),
            adapterDepth: 0,
            preparedObjects: new Set(),
            preparedStates: new Map(),
            targetReadiness: new WeakMap(),
        };
        let activeCalls = new WeakMap();
        const storedFunction = (id) => Entry.variableContainer?.functions_?.[String(id || '')];
        const virtualFunction = (id) => {
            const keyId = String(id || '');
            const menu = Entry.getMainWS?.()?.getBlockMenu?.();
            const matches = [];
            for (const state of menu?.__entryRootPendingPackages?.values?.() || []) {
                const func = state.nativeAdapterRuntime?.functions?.get?.(keyId);
                if (func) matches.push(func);
            }
            return matches.length === 1 ? matches[0] : undefined;
        };
        const invokeOriginal = (scope, args) => {
            const container = Entry.variableContainer;
            const previous = container?.getFunction;
            if (typeof previous !== 'function') {
                return Reflect.apply(originalScopeRun, scope, args);
            }
            const getFunction = function (id, ...rest) {
                return Reflect.apply(previous, this, [id, ...rest]) || virtualFunction(id);
            };
            container.getFunction = getFunction;
            try {
                return Reflect.apply(originalScopeRun, scope, args);
            } finally {
                if (container.getFunction === getFunction) container.getFunction = previous;
            }
        };
        const runtimePackageReady = (state, runtimeTarget, runtimeObject) => {
            if (
                state?.plan?.dependencyStatus !== 'READY' ||
                !state.nativeAdapterRuntime?.models
                    ?.filter((model) => model.binding === 'package')
                    .every(
                        (model) =>
                            storedFunction(model.id) ||
                            state.nativeAdapterRuntime?.functions?.has?.(model.id),
                    ) ||
                !state.sharedStateItems.every((item) =>
                    stateResourceMatches(stateResource(item), { ...item, objectId: null }),
                )
            )
                return false;
            if (runtimeTarget?.objectId) {
                const objectId = String(runtimeObject?.id || '');
                if (
                    objectId !== runtimeTarget.objectId ||
                    !runtimeTarget.requiredFunctionIds.every(
                        (id) => storedFunction(id) || state.nativeAdapterRuntime?.functions?.has?.(id),
                    ) ||
                    !runtimeTarget.objectStateItems.every((item) =>
                        stateResourceMatches(stateResource(item), { ...item, objectId }),
                    )
                )
                    return false;
            }
            const sceneId = String(Entry.scene?.selectedScene?.id || '');
            if (!sceneId) return false;
            for (const service of state.plan.hostServices || []) {
                if (
                    (hostServiceCanUseProjectScheduler(state.plan, service) ||
                        hostServiceHasProjectScheduler(service, sceneId)) &&
                    !hostServiceHasStandaloneResources(service)
                )
                    continue;
                const ids = hostServiceIdsForScene(service, sceneId);
                const controller = Entry.container?.getObject?.(ids.controllerObjectId);
                const probe = Entry.container?.getObject?.(ids.probeObjectId);
                const reset = Entry.variableContainer?.getMessage?.(ids.resetMessageId);
                const sample = Entry.variableContainer?.getMessage?.(ids.sampleMessageId);
                if (
                    !hostServiceObjectMatches(controller, service) ||
                    !hostServiceObjectMatches(probe, service) ||
                    reset?.name !== hostServiceMessageName(service, 'reset') ||
                    sample?.name !== hostServiceMessageName(service, 'sample')
                )
                    return false;
            }
            if (state.plan.projectService) {
                const service = state.plan.projectService;
                const matches = (Entry.container?.getAllObjects?.() || []).filter(
                    (object) =>
                        String(object?.scene?.id || '') === sceneId &&
                        serviceObjectMatches(object, state.plan),
                );
                if (matches.length !== 1) return false;
            }
            return true;
        };
        const resolveRuntimeCall = (scope) => {
            const sourceBlock = scope?.block;
            const sourceType = String(sourceBlock?.type || '');
            if (!sourceType || pluginFunctionType.test(sourceType)) return null;
            if (!runtime.nativeTypes.has(sourceType)) return null;
            let ownerExecutor = scope?.executor;
            while (ownerExecutor) {
                if (ownerExecutor.__entryRootNativeAdapter === true) return null;
                ownerExecutor = ownerExecutor.parentExecutor;
            }
            if (runtime.adapterDepth > 0) return null;
            const menu = Entry.getMainWS?.()?.getBlockMenu?.();
            const runtimeObject = scope?.executor?.entity?.parent || scope?.executor?.entity;

            if (!runtime.preparedObjects.has(runtimeObject)) return null;
            const parentFunctionId = logicalCadenceFunctionId(scope?.executor?.parentScope?.block);
            if (
                scope?.executor?.isFuncExecutor &&
                logicalCadenceGeneratedFunction(runtime.configuration, parentFunctionId)
            )
                return null;
            const claims = [];
            for (const state of menu?.__entryRootPendingPackages?.values?.() || []) {
                if (
                    !state.nativeAdapterRuntime ||
                    runtime.preparedStates.get(state) !== state.nativeAdapterRuntime
                )
                    continue;
                for (const adapter of state.activeNativeAdapters || []) {
                    const configured = state.nativeAdapterRuntime?.targets?.get?.(sourceType);
                    const target =
                        configured instanceof Map
                            ? configured.get(String(runtimeObject?.id || ''))
                            : configured;
                    if (adapter.nativeType === sourceType && target) claims.push({ state, target });
                }
            }
            if (claims.length !== 1) return null;
            const { state, target: runtimeTarget } = claims[0];

            let scenes = runtime.targetReadiness.get(runtimeTarget);
            if (!scenes) {
                scenes = new Map();
                runtime.targetReadiness.set(runtimeTarget, scenes);
            }
            const sceneId = String(Entry.scene?.selectedScene?.id || '');
            if (!scenes.has(sceneId))
                scenes.set(sceneId, runtimePackageReady(state, runtimeTarget, runtimeObject));
            if (!scenes.get(sceneId)) return null;
            const { contract, target, targetId } = runtimeTarget;
            const schema = Entry.block?.[`func_${targetId}`];
            if (!target || !schema || !state.nativeAdapterRuntime.functions.has(targetId)) return null;
            const params = contract.params
                .filter((slot) => slot.name)
                .map((slot) => sourceBlock.params?.[slot.index]);
            if (target.type === 'normal') params.push(null);
            const block = {
                type: `func_${targetId}`,
                params,
                statements: [],
                view: sourceBlock.view,
                data: sourceBlock.data,
                getSchema: () => schema,
                getFuncId: () => targetId,
                getNextBlock: () => sourceBlock.getNextBlock?.() || null,
                getCode: () => sourceBlock.getCode?.(),
                getThread: () => sourceBlock.getThread?.(),
            };
            return { sourceBlock, block };
        };
        const nativeAdapterRun = function (...args) {
            const blockType = this.block?.type;
            if (
                typeof blockType === 'string' &&
                !runtime.nativeTypes.has(blockType) &&
                !blockType.startsWith('func_')
            ) {
                return Reflect.apply(originalScopeRun, this, args);
            }
            let call = activeCalls.get(this);
            if (!call || call.sourceBlock !== this.block) {
                call = resolveRuntimeCall(this);
                if (!call) {
                    const functionId = logicalCadenceFunctionId(this.block);
                    return functionId && !storedFunction(functionId) && virtualFunction(functionId)
                        ? invokeOriginal(this, args)
                        : Reflect.apply(originalScopeRun, this, args);
                }
                activeCalls.set(this, call);
            }
            const sourceBlock = this.block;
            const sourceType = this.type;
            const sourceSchema = this._schema;
            const restore = () => {
                this.block = sourceBlock;
                this.type = sourceType;
                this._schema = sourceSchema;
            };
            this.block = call.block;
            this.type = call.block.type;
            this._schema = undefined;
            let result;
            runtime.adapterDepth += 1;
            try {
                result = invokeOriginal(this, args);
            } catch (error) {
                throw error;
            } finally {
                if (this.funcExecutor) this.funcExecutor.__entryRootNativeAdapter = true;
                runtime.adapterDepth -= 1;
                restore();
            }
            return result;
        };
        Object.defineProperty(nativeAdapterRun, '__entryRootNativeAdapterRuntime', {
            value: true,
        });
        const prepareForRun = () => {
            const menu = Entry.getMainWS?.()?.getBlockMenu?.();
            activeCalls = new WeakMap();
            runtime.preparedObjects = new Set(nativeAdapterRuntimeObjects());
            runtime.preparedStates = new Map();
            runtime.targetReadiness = new WeakMap();
            if (liveSavedForm()) return;
            for (const state of menu?.__entryRootPendingPackages?.values?.() || []) {
                const objectSignature = nativeAdapterRuntimeObjectSignature(state.plan);
                const usage = nativeAdapterRuntimeUsage(state);
                if (
                    state.nativeAdapterRuntime?.objectSignature !== objectSignature ||
                    state.nativeAdapterRuntime?.usageSignature !== usage.signature
                ) {
                    const previousRuntime = state.nativeAdapterRuntime;
                    const nextRuntime = prepareNativeAdapterRuntime(state, usage);
                    state.nativeAdapterRuntime = previousRuntime;
                    destroyNativeAdapterRuntime(state);
                    state.nativeAdapterRuntime = nextRuntime;
                }
                runtime.preparedStates.set(state, state.nativeAdapterRuntime);
            }
        };
        const controller = {
            implementation,
            lastCompilation: { status: 'UNCHANGED', adapters: 0 },
            configure(next) {
                runtime.configuration = next;
                runtime.nativeTypes = nativeTypesFor(next);
            },
            detach() {
                activeCalls = new WeakMap();
                runtime.preparedObjects.clear();
                runtime.preparedStates.clear();
                runtime.targetReadiness = new WeakMap();
                const engine = Entry.engine;
                const currentToggleRun = engine?.toggleRun;
                if (currentToggleRun?.__entryRootNativeAdapterController === this) {
                    const original = currentToggleRun.__entryRootOriginalToggleRun;
                    if (typeof original === 'function') engine.toggleRun = original;
                }
                if (Entry.Scope?.prototype?.run === nativeAdapterRun) {
                    Entry.Scope.prototype.run = originalScopeRun;
                }
                return (
                    Entry.Scope?.prototype?.run === originalScopeRun &&
                    Entry.engine?.toggleRun?.__entryRootNativeAdapterController !== this
                );
            },
            attachEngine() {
                const engine = Entry.engine;
                if (!engine || typeof engine.toggleRun !== 'function') return false;
                if (Entry.Scope?.prototype?.run !== nativeAdapterRun) {
                    if (Entry.Scope?.prototype?.run !== originalScopeRun) return false;
                    Entry.Scope.prototype.run = nativeAdapterRun;
                }
                const currentToggleRun = engine.toggleRun;
                if (currentToggleRun.__entryRootNativeAdapterRuntime === true) {
                    if (currentToggleRun.__entryRootNativeAdapterController !== this) {
                        return false;
                    }
                } else {
                    const nativeAdapterToggleRun = function (...args) {
                        if (!engine.isState?.('run')) prepareForRun();
                        return Reflect.apply(currentToggleRun, this, args);
                    };
                    Object.defineProperty(nativeAdapterToggleRun, '__entryRootNativeAdapterRuntime', {
                        value: true,
                    });
                    Object.defineProperty(nativeAdapterToggleRun, '__entryRootNativeAdapterController', {
                        value: controller,
                    });
                    Object.defineProperty(nativeAdapterToggleRun, '__entryRootOriginalToggleRun', {
                        value: currentToggleRun,
                    });
                    engine.toggleRun = nativeAdapterToggleRun;
                }
                Object.defineProperty(engine, key, {
                    configurable: true,
                    value: this,
                });
                return engine[key] === this && engine.toggleRun.__entryRootNativeAdapterRuntime === true;
            },
            facts() {
                return {
                    implementation,
                    active: Boolean(runtime.configuration),
                    runtimeDispatch: Entry.Scope.prototype.run === nativeAdapterRun,
                    runDispatch: Entry.engine?.toggleRun?.__entryRootNativeAdapterController === this,
                    lastCompilation: { ...this.lastCompilation },
                };
            },
        };
        Object.defineProperty(nativeAdapterRun, '__entryRootNativeAdapterController', {
            value: controller,
        });
        const artifactRegistered = artifactOwner.register({
            id: NATIVE_ADAPTER_ARTIFACT_ID,
            immutable: true,
            transform(source) {
                const compiled = compileNativeAdapterProject(source, runtime.configuration);
                return {
                    artifact: compiled.project,
                    detail: {
                        status: compiled.changed ? 'COMPILED' : 'UNCHANGED',
                        adapters: compiled.adapters,
                    },
                };
            },
            report(event) {
                if (event?.status === 'APPLIED' && event.detail) {
                    controller.lastCompilation = { ...event.detail };
                } else if (event?.status === 'FAILED') {
                    controller.lastCompilation = {
                        status: 'FAILED',
                        code: event.code || 'ENTRY_NATIVE_ADAPTER_COMPILE_FAILED',
                        adapters: 0,
                    };
                }
            },
        });
        if (!artifactRegistered) return false;
        return controller.attachEngine();
    };

    return { configureNativeAdapterCompiler };
});
