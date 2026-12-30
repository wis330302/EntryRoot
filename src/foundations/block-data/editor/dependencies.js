'use strict';

globalThis[Symbol.for('entryroot.block-data.editor/1')].define?.('dependencies', (bindings, link) => {
    const {
        artifactCompilerOwner,
        request,
        JSON,
        codeText,
        objectJSON,
        canonical,
        jsonClone,
        modelId,
        internalServiceObject,
        validatePlan,
        contractsForPlan,
        batchFunctionUi,
        linkSelectedScalarImports,
        LAZY_OPTIONAL_IMPORTS,
        lazyImportSwaps,
        lazyFallbackName,
        ownFunctionPrefixes,
        selectFunctionPlan,
        walkData,
        walkCodeData,
        bindingTokenInObject,
        stateResource,
        stateResourceMatches,
        OBJECT_STATE_ADD_COMMAND,
        OBJECT_STATE_REMOVE_COMMAND,
        OBJECT_FUNCTION_REMOVE_COMMAND,
        PROJECT_SERVICE_ADD_COMMAND,
        PROJECT_SERVICE_REMOVE_COMMAND,
        OBJECT_STATE_COLLECTION_INDEX,
        ensureObjectStateCommands,
        ensureObjectFunctionCommands,
        OBJECT_FUNCTION_CONTENT_COMMAND,
        ensureObjectFunctionContentCommand,
        ensureProjectServiceCommands,
        objectStateModel,
        serviceBindsEveryObject,
        virtualServiceFunctionIds,
        hostMessageBelongsTo,
        hostServiceObjectBelongsTo,
        legacyProjectSampleHostService,
        HOST_CLOCK_NOMINAL,
        HOST_CLOCK_KNOWN,
        hostServiceObjectMatches,
        hostServiceMessageName,
        projectServiceBundleIsPresent,
        refreshNativeAdapterConfiguration,
        prepareObjectBinding,
        OBJECT_BINDING_STATE_ERRORS,
        ownedFunctionId,
        externalPublicReferences,
        ownedFunctionModels,
        ownedStateModels,
        captureOwnedServiceBundle,
        restoreMissingProjectService,
        rollbackLifecycleCommands,
        schedule,
    } = bindings;
    let restoreFirstUse,
        preserveFirstUseFunctionHistory,
        candidateUpdateFunctions,
        candidateOrderFunctions,
        discardPreparedObjectUse,
        prepareObjectFirstUse,
        presentCategories;
    link((ports) => {
        ({
            restoreFirstUse,
            preserveFirstUseFunctionHistory,
            candidateUpdateFunctions,
            candidateOrderFunctions,
            discardPreparedObjectUse,
            prepareObjectFirstUse,
            presentCategories,
        } = ports);
    });

    const rebindLazyImports = (packageState, groupWithPrevious = false) => {
        const Entry = globalThis.Entry;
        if (!LAZY_OPTIONAL_IMPORTS || packageState.active || Entry.engine?.isState?.('run'))
            return 'NO_CHANGE';
        const plan = packageState.plan;
        const prefix = plan.package.admittedDigest.slice(0, 24);
        const own = ownFunctionPrefixes(plan);
        const keyMap = Entry.block?.value_of_index_from_list?.paramsKeyMap || {};
        const LIST = Number.isInteger(keyMap.LIST) ? keyMap.LIST : 1;
        const INDEX = Number.isInteger(keyMap.INDEX) ? keyMap.INDEX : 3;
        const lists = Entry.variableContainer.lists_ || [];
        const ownListPattern = new RegExp(`^ers0r${prefix}([0-9a-f]{24})([0-9a-z]{4})$`);
        const rewrites = [];
        const addStates = [];
        for (const use of plan.uses) {
            const resolution = plan.resolvedImports[use.id];
            if (
                !use.optional ||
                !use.fallbackState ||
                use.binding !== 'object' ||
                !resolution ||
                resolution.index === undefined ||
                resolution.entryId === use.fallbackState.entryId
            )
                continue;
            const dependency = plan.dependencyState.find(
                (item) => item.entryId === resolution.entryId && item.objectBinding,
            );
            if (!dependency) continue;
            const fallbackName = lazyFallbackName(use);
            const providerPrefix = dependency.objectBinding.ownerDigest.slice(0, 24);
            const anchorSuffix = resolution.entryId.slice(-4);
            const providerPattern = new RegExp(`^ers0r${providerPrefix}([0-9a-f]{24})${anchorSuffix}$`);
            for (const list of lists) {
                const match = String(list?.id_ || '').match(ownListPattern);
                if (!match) continue;
                const at = (list.array_ || []).findIndex((cell) => cell?.data === fallbackName);
                if (at < 0) continue;
                const objectId = String(list.object_ ?? '');
                const existing = lists.find(
                    (item) =>
                        String(item?.object_ ?? '') === objectId &&
                        providerPattern.test(String(item?.id_ || '')),
                );
                const providerListId = existing
                    ? String(existing.id_)
                    : `ers0r${providerPrefix}${match[1]}${anchorSuffix}`;
                if (!existing && !addStates.some((model) => model.id === providerListId)) {
                    addStates.push(objectStateModel({ ...dependency, entryId: providerListId }, objectId));
                }
                rewrites.push({
                    ownListId: String(list.id_),
                    index: String(at + 2),
                    providerListId,
                    providerIndex: String(resolution.index),
                });
            }
        }
        if (!rewrites.length) return 'NO_CHANGE';

        const mayRewrite = (func) => {
            if (typeof func?.content?.getThreads !== 'function') return true;
            let found = false;
            try {
                walkCodeData(func.content, (node) => {
                    if (found || node.type !== 'value_of_index_from_list' || !Array.isArray(node.params))
                        return;
                    const indexBlock = node.params[INDEX];
                    found = rewrites.some(
                        (item) =>
                            node.params[LIST] === item.ownListId &&
                            String(indexBlock?.params?.[0]) === item.index,
                    );
                });
            } catch {
                return true;
            }
            return found;
        };
        const changes = [];
        for (const [id, func] of Object.entries(Entry.variableContainer.functions_ || {})) {
            if (!own.some((item) => id.startsWith(item))) continue;
            if (!mayRewrite(func)) continue;
            const before = codeText(func.content);
            const content = JSON.parse(before);
            let changed = false;
            walkData(content, (node) => {
                if (node.type !== 'value_of_index_from_list' || !Array.isArray(node.params)) return;
                const indexBlock = node.params[INDEX];
                const rewrite = rewrites.find(
                    (item) =>
                        node.params[LIST] === item.ownListId &&
                        String(indexBlock?.params?.[0]) === item.index,
                );
                if (!rewrite) return;
                node.params[LIST] = rewrite.providerListId;
                indexBlock.params[0] = rewrite.providerIndex;
                changed = true;
            });
            if (changed) changes.push({ id, before, after: JSON.stringify(content) });
        }
        if (!changes.length) return 'NO_CHANGE';
        if (!ensureObjectFunctionContentCommand() || (addStates.length && !ensureObjectStateCommands()))
            return 'FAILED';
        const historyBefore = Entry.stateManager.getUndoStack();
        const redoBefore = Entry.stateManager.redoStack_.slice();
        packageState.active = true;
        try {
            if (addStates.length) {
                Entry.do(OBJECT_STATE_ADD_COMMAND, addStates.map(jsonClone))?.isPass?.(groupWithPrevious);
            }
            Entry.do(OBJECT_FUNCTION_CONTENT_COMMAND, changes)?.isPass?.(
                addStates.length > 0 || groupWithPrevious,
            );
            const statesReady = addStates.every((model) => Entry.variableContainer.getList(model.id));
            const rebound = changes.every(
                (change) =>
                    (Entry.variableContainer.getFunction(change.id)?.content?.stringify
                        ? codeText(Entry.variableContainer.getFunction(change.id).content)
                        : undefined) !== change.before,
            );
            if (
                !statesReady ||
                !rebound ||
                Entry.stateManager.getUndoStack().length !== historyBefore.length + (addStates.length ? 2 : 1)
            ) {
                throw new Error('ENTRY_LAZY_IMPORT_REBIND_INCOMPLETE');
            }
            packageState.lastLifecycleOutcome = 'LAZY_IMPORTS_REBOUND';
            return 'REBOUND';
        } catch {
            rollbackLifecycleCommands(historyBefore, redoBefore);
            packageState.lastLifecycleOutcome = 'LAZY_IMPORTS_REBIND_FAILED';
            return 'FAILED';
        } finally {
            packageState.active = false;
        }
    };

    const scheduleLazyImportRepresent = (providerState) => {
        if (!LAZY_OPTIONAL_IMPORTS || request?.kind !== 'PRESENT') return;
        const Entry = globalThis.Entry;
        const menu = Entry?.playground?.blockMenu;
        const providerPrefix = providerState?.plan?.package?.admittedDigest?.slice(0, 24);
        const waiting = [...(menu?.__entryRootPendingPackages?.values?.() || [])].some(
            (state) =>
                state !== providerState &&
                (lazyImportSwaps.get(state.plan) || []).some(
                    (swap) => swap.providerPrefix === providerPrefix,
                ) &&
                Object.keys(Entry.variableContainer?.functions_ || {}).some((id) =>
                    ownFunctionPrefixes(state.plan).some((prefix) => id.startsWith(prefix)),
                ),
        );
        if (!waiting || menu.__entryRootLazyRebindQueued) return;
        menu.__entryRootLazyRebindQueued = true;
        const history = new Set(Entry.stateManager.getUndoStack());
        const isCurrent = artifactCompilerOwner?.watchProject?.() || (() => Entry === globalThis.Entry);
        setTimeout(async () => {
            try {
                await schedule(async () => {
                    if (artifactCompilerOwner?.blockDragActive?.())
                        await artifactCompilerOwner.waitForBlockDrop(isCurrent);
                    if (
                        !isCurrent() ||
                        Entry.playground?.blockMenu !== menu ||
                        Entry.stateManager.redoStack_.length ||
                        !providerPrefixPresent(providerPrefix)
                    )
                        return;
                    await presentCategories(request.packages, request.archives, {
                        placementHistory: history,
                    });
                });
            } catch (error) {
                console.warn('EntryRoot', error?.message || 'ENTRY_LAZY_IMPORT_REBIND_FAILED');
            } finally {
                menu.__entryRootLazyRebindQueued = false;
            }
        }, 0);
    };

    const providerPrefixPresent = (prefix) => {
        const vc = globalThis.Entry?.variableContainer;
        if (!vc || !prefix) return false;
        return (
            Object.keys(vc.functions_ || {}).some(
                (id) => id.startsWith(`ers0${prefix}`) || id.startsWith(`ers0g${prefix}`),
            ) ||
            [...(vc.variables_ || []), ...(vc.lists_ || [])].some((item) => {
                const id = String(item?.id_ || '');
                return id.startsWith(`ers0r${prefix}`) || id.startsWith(`ers0s${prefix}`);
            })
        );
    };
    const refreshLazyPackagePlan = (packageState) => {
        if (!LAZY_OPTIONAL_IMPORTS || packageState.active) return 'NO_CHANGE';
        const swaps = lazyImportSwaps.get(packageState.plan) || [];
        if (!swaps.some((swap) => providerPrefixPresent(swap.providerPrefix))) return 'NO_CHANGE';

        const own = ownFunctionPrefixes(packageState.plan);
        if (
            Object.keys(globalThis.Entry?.variableContainer?.functions_ || {}).some((id) =>
                own.some((prefix) => id.startsWith(prefix)),
            )
        )
            return 'NO_CHANGE';
        const menu = globalThis.Entry?.getMainWS?.()?.getBlockMenu?.();
        const digest = packageState.plan.package.admittedDigest;
        const source = menu?.__entryRootPresentationSources?.get?.(digest);
        const linkSources = menu?.__entryRootPresentationLinkSources;
        const states = menu?.__entryRootPendingPackages;
        if (!source || !Array.isArray(linkSources) || states?.get?.(digest) !== packageState) return 'FAILED';
        try {
            const selected = new Map(
                [...states].map(([key, state]) => [
                    key,
                    key === digest ? selectFunctionPlan(source) : state.plan,
                ]),
            );
            validatePlan(selected.get(digest));
            const linked = linkSelectedScalarImports(linkSources, selected).get(digest);
            validatePlan(linked);
            const plan = selectFunctionPlan(linked);
            validatePlan(plan);
            const virtualServiceFunctions = virtualServiceFunctionIds(plan);
            const packageModels = plan.functions.filter(
                (item) => item.binding === 'package' && !virtualServiceFunctions.has(item.id),
            );

            if (canonical(packageModels) !== canonical(packageState.packageModels)) return 'FAILED';
            packageState.plan = plan;
            packageState.objectModels = plan.functions.filter((item) => item.binding === 'object');
            packageState.isObjectBound = packageState.objectModels.length > 0;
            if (packageState.contracts) packageState.contracts = contractsForPlan(plan);
            packageState.lastLifecycleOutcome = 'LAZY_PLAN_REFRESHED';
            return 'REFRESHED';
        } catch {
            packageState.lastLifecycleOutcome = 'LAZY_PLAN_REFRESH_FAILED';
            return 'FAILED';
        }
    };

    const bindEveryObjectTargets = async (packageState, objectIds, record = (operation) => operation()) => {
        const isCurrent = artifactCompilerOwner?.watchProject?.();
        const Entry = globalThis.Entry;
        const service = packageState.plan?.projectService;
        if (
            !serviceBindsEveryObject(service) ||
            packageState.active ||
            Entry.engine?.isState?.('run') ||
            !externalPublicReferences(packageState).count
        )
            return 'NO_CHANGE';
        const menu = Entry.getMainWS?.()?.getBlockMenu?.();
        const objects = objectIds
            .map((id) => Entry.container.getObject(id))
            .filter(
                (object) =>
                    object &&
                    !internalServiceObject(menu, object) &&
                    !bindingTokenInObject(packageState.plan, object),
            );
        if (!objects.length) return 'NO_CHANGE';
        const blockType = `func_${service.sampleFunction}`;
        const bindings = [];
        try {
            for (const object of objects) {
                try {
                    bindings.push(await prepareObjectBinding(packageState, object, blockType));
                } catch (error) {
                    if (!OBJECT_BINDING_STATE_ERRORS.has(error?.message)) throw error;
                }
            }
            if (!bindings.length) return 'NO_CHANGE';
        } catch (error) {
            packageState.lastLifecycleOutcome = error?.message || 'EVERY_OBJECT_BIND_PREPARE_FAILED';
            return 'FAILED';
        }

        if (artifactCompilerOwner?.blockDragActive?.())
            await artifactCompilerOwner.waitForBlockDrop(isCurrent);
        if (
            (isCurrent && !isCurrent()) ||
            packageState.active ||
            Entry.engine?.isState?.('run') ||
            Entry.stateManager?.redoStack_?.length ||
            objects.some((object) => Entry.container.getObject(object.id) !== object)
        )
            return 'NO_CHANGE';
        return record(() => finishEveryObjectTargets(packageState, blockType, bindings));
    };
    const finishEveryObjectTargets = (packageState, blockType, bindings) => {
        const Entry = globalThis.Entry;
        for (const binding of bindings) packageState.objectBindings.set(binding.objectId, binding);
        const use = prepareObjectFirstUse(packageState, blockType, blockType, bindings);
        if (!use) {
            for (const binding of bindings) packageState.objectBindings.delete(binding.objectId);
            packageState.lastLifecycleOutcome = 'EVERY_OBJECT_BIND_PREPARE_FAILED';
            return 'FAILED';
        }
        try {
            if (use.existing) return 'NO_CHANGE';
            for (const item of use.paletteHandOff || [])
                packageState.functions.handOff?.(item.id, item.func, item.model);
            if (
                use.missing.some(
                    ({ id }) =>
                        use.functions.get(id) &&
                        Map.prototype.get.call(packageState.functions, id) === use.functions.get(id),
                )
            ) {
                packageState.borrowedFunctions = true;
            }
            batchFunctionUi(() => {
                if (use.missingState.length) {
                    if (!ensureObjectStateCommands())
                        throw new Error('ENTRY_OBJECT_STATE_COMMAND_UNAVAILABLE');
                    Entry.do(OBJECT_STATE_ADD_COMMAND, use.missingState.map(jsonClone)).isPass(true);
                }
                for (const model of use.missing) {
                    const func = use.functions.get(model.id);
                    if (!func) throw new Error('FIRST_USE_FUNCTION_MISSING');
                    Entry.do('funcCreate', func).isPass(true);
                }
                if (use.candidateUpdates?.length) candidateUpdateFunctions(use.candidateUpdates);
                candidateOrderFunctions();
                if (use.serviceBundle) {
                    if (!ensureProjectServiceCommands())
                        throw new Error('ENTRY_PROJECT_SERVICE_COMMAND_UNAVAILABLE');
                    Entry.do(PROJECT_SERVICE_ADD_COMMAND, jsonClone(use.serviceBundle)).isPass(true);
                }
            });
            const functionsKept = use.expectedFunctionIds.every((id) =>
                Entry.variableContainer.getFunction(id),
            );
            const stateKept = use.expectedState.every((item) =>
                stateResourceMatches(stateResource({ entryId: item.id, kind: item.kind }), item),
            );
            if (!functionsKept || !stateKept || !projectServiceBundleIsPresent(use.serviceBundle)) {
                throw new Error('EVERY_OBJECT_BIND_INCOMPLETE');
            }
            preserveFirstUseFunctionHistory(use);
            Entry.stateManager
                .getUndoStack()
                .slice(use.historyBefore.length)
                .forEach((state, index) => {
                    state.isPass = index > 0;
                });
            if (!refreshNativeAdapterConfiguration()) throw new Error('RUNTIME_CONFIGURATION_FAILED');
            packageState.lastLifecycleOutcome = 'EVERY_OBJECT_BOUND';
            return 'BOUND';
        } catch (error) {
            packageState.lastLifecycleOutcome = error?.message || 'EVERY_OBJECT_BIND_FAILED';
            restoreFirstUse(use);
            discardPreparedObjectUse(use);
            refreshNativeAdapterConfiguration();
            return 'FAILED';
        } finally {
            packageState.active = false;
        }
    };
    const lifecycleCommandTrigger = (history, names) => {
        const Entry = globalThis.Entry;
        if (Entry?.isLoadProject === false || Entry?.stateManager?.isIgnoring?.()) return null;
        const trigger = history.at(-1);
        if (!trigger) return null;

        const primary = Entry?.STATIC?.COMMAND_TYPES_ALWAYS;
        const override = Entry?.STATIC?.COMMAND_TYPES_NOT_ALWAYS;
        if (
            primary &&
            override &&
            names.every((name) => Object.hasOwn(override, name) || Object.hasOwn(primary, name))
        ) {
            return names.some(
                (name) =>
                    trigger.message === (Object.hasOwn(override, name) ? override[name] : primary[name]),
            )
                ? trigger
                : null;
        }
        const types = Entry?.STATIC?.COMMAND_TYPES;
        return names.some((name) => trigger.message === types?.[name]) ? trigger : null;
    };
    const cleanupHasExternalReferences = (functions, states, service) => {
        const Entry = globalThis.Entry;
        const functionIds = new Set(functions.map((model) => String(model.id)));
        const objectIds = new Set((service?.objects || []).map((item) => String(item.model.id)));
        const references = new Set([
            ...states.map((model) => String(model.id)),
            ...[...functionIds].map((id) => `func_${id}`),
            ...(service?.messages || []).map((model) => String(model.id)),
            ...objectIds,
        ]);
        const containsReference = (value) =>
            typeof value === 'string'
                ? references.has(value)
                : Boolean(value && typeof value === 'object' && Object.values(value).some(containsReference));

        try {
            for (const object of Entry.container?.getAllObjects?.() || []) {
                if (objectIds.has(String(object.id))) continue;
                const roots = new Set(
                    (service?.adapters || [])
                        .filter((item) => item.objectId === String(object.id))
                        .flatMap((item) => item.threads.map((thread) => thread[0]?.id)),
                );
                const script = objectJSON(object).script;
                const threads = typeof script === 'string' ? JSON.parse(script) : script;
                if (!Array.isArray(threads)) return true;
                for (const thread of threads) {
                    if (!roots.has(thread[0]?.id) && containsReference(thread)) return true;
                }
            }
            for (const func of Object.values(Entry.variableContainer?.functions_ || {})) {
                if (functionIds.has(String(func?.id || ''))) continue;
                const content = JSON.parse(codeText(func.content));
                if (!Array.isArray(content) || containsReference(content)) return true;
            }
        } catch {
            return true;
        }
        return false;
    };
    const cleanupUnusedDependencies = (plan, run) => {
        const Entry = globalThis.Entry;
        const snapshot = (item) => {
            const resource = stateResource(item);
            if (!resource) return null;
            const model = resource.toJSON();
            if (model.name !== item.name || model.variableType !== item.kind) return null;
            const collection =
                item.kind === 'list' ? Entry.variableContainer.lists_ : Entry.variableContainer.variables_;
            return { ...model, [OBJECT_STATE_COLLECTION_INDEX]: collection.indexOf(resource) };
        };

        for (const service of plan.hostServices) {
            const objects = (Entry.container.getAllObjects?.() || []).filter((object) =>
                hostServiceObjectBelongsTo(object, service),
            );
            if (
                objects.some(
                    (object) =>
                        !HOST_CLOCK_KNOWN.some((variant) =>
                            hostServiceObjectMatches(object, service, null, variant),
                        ) &&
                        !(
                            legacyProjectSampleHostService(plan, service) &&
                            hostServiceObjectMatches(
                                object,
                                service,
                                plan.projectService.sampleMessageId,
                                HOST_CLOCK_NOMINAL,
                            )
                        ),
                )
            )
                continue;
            const messages = (Entry.variableContainer.messages_ || []).filter((message) =>
                hostMessageBelongsTo(modelId(message), service),
            );
            const allowedNames = new Set(
                ['reset', 'sample'].map((role) => hostServiceMessageName(service, role)),
            );
            if (messages.some((message) => !allowedNames.has(message.name))) continue;
            const item = plan.dependencyState.find((state) => state.entryId === service.stateEntryId);
            const state = item && snapshot(item);
            if (!state) continue;
            const bundle = {
                objects: objects.map((object) => ({
                    model: jsonClone(object.toJSON()),
                    index: object.getIndex(),
                })),
                messages: messages.map(({ id, name }) => ({ id, name })),
                adapters: [],
            };
            if (cleanupHasExternalReferences([], [state], bundle)) continue;
            if (objects.length || messages.length) run(PROJECT_SERVICE_REMOVE_COMMAND, bundle);
            run(OBJECT_STATE_REMOVE_COMMAND, [state]);
        }
        const hostStateIds = new Set(plan.hostServices.map((service) => service.stateEntryId));
        for (const item of plan.dependencyState) {
            if (hostStateIds.has(item.entryId)) continue;
            const pattern = item.objectBinding
                ? new RegExp(
                      `^ers0r${item.objectBinding.ownerDigest.slice(0, 24)}[0-9a-f]{24}${item.entryId.slice(-4)}$`,
                  )
                : null;
            const candidates = (Entry.variableContainer.getVariableJSON?.() || []).filter((model) =>
                pattern ? pattern.test(String(model.id)) : model.id === item.entryId,
            );
            for (const candidate of candidates) {
                const state = snapshot({ ...item, entryId: candidate.id });
                if (state && !cleanupHasExternalReferences([], [state], null)) {
                    run(OBJECT_STATE_REMOVE_COMMAND, [state]);
                }
            }
        }
    };
    const cleanupUnusedPackage = (packageState, groupWithPrevious) => {
        const Entry = globalThis.Entry;
        if (packageState.active || externalPublicReferences(packageState).count) return 'NO_CHANGE';
        const functions = ownedFunctionModels(packageState);
        const states = ownedStateModels(packageState);
        const service = captureOwnedServiceBundle(packageState);
        if (!functions.length && !states.length && !service) return 'NO_CHANGE';
        if (cleanupHasExternalReferences(functions, states, service)) return 'NO_CHANGE';
        if (
            (functions.length && !ensureObjectFunctionCommands()) ||
            (states.length && !ensureObjectStateCommands()) ||
            (service && !ensureProjectServiceCommands())
        )
            return 'FAILED';
        const historyBefore = Entry.stateManager.getUndoStack();
        const redoBefore = Entry.stateManager.redoStack_.slice();
        const generated = [];
        const run = (command, payload) => {
            const beforeCount = Entry.stateManager.getUndoStack().length;
            Entry.do(command, jsonClone(payload));
            const stack = Entry.stateManager.getUndoStack();
            if (stack.length !== beforeCount + 1) {
                throw new Error('ENTRY_PLUGIN_LIFECYCLE_HISTORY_CHANGED');
            }
            generated.push(stack.at(-1));
        };
        packageState.active = true;
        try {
            if (service) run(PROJECT_SERVICE_REMOVE_COMMAND, service);
            if (functions.length) run(OBJECT_FUNCTION_REMOVE_COMMAND, functions);
            if (states.length) run(OBJECT_STATE_REMOVE_COMMAND, states);
            cleanupUnusedDependencies(packageState.plan, run);
            if (
                externalPublicReferences(packageState).count ||
                ownedFunctionModels(packageState).length ||
                ownedStateModels(packageState).length ||
                captureOwnedServiceBundle(packageState)
            ) {
                throw new Error('ENTRY_PLUGIN_LIFECYCLE_CLEANUP_INCOMPLETE');
            }
            generated.forEach((state, index) => {
                state.isPass = index > 0 || Boolean(groupWithPrevious);
            });
            packageState.objectBindings.clear();
            const menu = Entry.getMainWS?.()?.getBlockMenu?.();
            if (menu?.__entryRootBoundBlockTypes) {
                for (const blockType of [...menu.__entryRootBoundBlockTypes]) {
                    if (ownedFunctionId(packageState.plan, blockType.slice(5))) {
                        menu.__entryRootBoundBlockTypes.delete(blockType);
                    }
                }
            }
            packageState.lastLifecycleOutcome = 'CLEANED';
            return 'CLEANED';
        } catch {
            rollbackLifecycleCommands(historyBefore, redoBefore);
            packageState.lastLifecycleOutcome = 'CLEANUP_FAILED';
            return 'FAILED';
        } finally {
            packageState.active = false;
        }
    };
    const cleanupHistoryOwners = new WeakMap();

    const queueLifecycleChange = (packageState, field, trigger, apply) => {
        if (packageState[field] || packageState.active) return;
        const Entry = globalThis.Entry;
        const isCurrent = artifactCompilerOwner?.watchProject?.() || (() => globalThis.Entry === Entry);
        packageState[field] = true;
        setTimeout(async () => {
            try {
                if (artifactCompilerOwner?.blockDragActive?.())
                    await artifactCompilerOwner.waitForBlockDrop(isCurrent);
                if (
                    !isCurrent() ||
                    packageState.active ||
                    Entry.stateManager?.redoStack_?.length ||
                    Entry.stateManager?.isRestoring?.() ||
                    Entry.engine?.isState?.('run')
                )
                    return;
                const stack = Entry.stateManager?.getUndoStack?.() || [];
                if (trigger && !stack.includes(trigger)) return;
                apply(stack);
            } finally {
                packageState[field] = false;
            }
        }, 0);
    };
    const queuePackageCleanup = (packageState, historyBefore, trigger) => {
        queueLifecycleChange(packageState, 'cleanupQueued', trigger, (stack) => {
            const groupWithPrevious = Boolean(
                trigger &&
                historyBefore.at(-1) === trigger &&
                stack.length >= historyBefore.length &&
                historyBefore.every((state, index) => stack[index] === state) &&
                stack
                    .slice(historyBefore.length)
                    .every((state) => cleanupHistoryOwners.get(state) === trigger),
            );
            const outcome = cleanupUnusedPackage(packageState, groupWithPrevious);

            if (groupWithPrevious && outcome === 'CLEANED') {
                const after = globalThis.Entry.stateManager.getUndoStack();
                if (stack.every((state, index) => after[index] === state)) {
                    for (const state of after.slice(stack.length)) cleanupHistoryOwners.set(state, trigger);
                }
            }
        });
    };
    const queueProjectServiceRestore = (packageState, historyBefore, trigger) => {
        queueLifecycleChange(packageState, 'serviceRestoreQueued', trigger, (stack) => {
            const groupWithPrevious = Boolean(
                trigger &&
                historyBefore.at(-1) === trigger &&
                stack.length === historyBefore.length &&
                historyBefore.every((state, index) => stack[index] === state),
            );
            restoreMissingProjectService(packageState, groupWithPrevious);
        });
    };

    return {
        rebindLazyImports,
        scheduleLazyImportRepresent,
        refreshLazyPackagePlan,
        bindEveryObjectTargets,
        lifecycleCommandTrigger,
        queuePackageCleanup,
        queueProjectServiceRestore,
    };
});
