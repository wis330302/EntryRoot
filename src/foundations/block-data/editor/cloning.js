'use strict';

globalThis[Symbol.for('entryroot.block-data.editor/1')].define?.('cloning', (bindings, link) => {
    const {
        JSON,
        has,
        jsonClone,
        deferListRedraw,
        pluginMenu,
        internalServiceThreadKey,
        markInternalServiceThread,
        markedServiceThreadIsActive,
        destroyInternalServiceThreadView,
        bindPluginFunctionCategory,
        constructFunctionWithoutMenuRefresh,
        batchFunctionUi,
        randomBindingToken,
        walkData,
        boundFunctionId,
        boundStateId,
        cloneBoundFunction,
        cloneReferencedFunctionIds,
    } = bindings;
    let OBJECT_STATE_ADD_COMMAND,
        OBJECT_STATE_REMOVE_COMMAND,
        OBJECT_FUNCTION_ADD_COMMAND,
        OBJECT_FUNCTION_REMOVE_COMMAND,
        ensureObjectStateCommands,
        ensureObjectFunctionCommands,
        candidateUpdateFunctions,
        candidateOrderFunctions,
        prepareCloneCandidate;
    link((ports) => {
        ({
            OBJECT_STATE_ADD_COMMAND,
            OBJECT_STATE_REMOVE_COMMAND,
            OBJECT_FUNCTION_ADD_COMMAND,
            OBJECT_FUNCTION_REMOVE_COMMAND,
            ensureObjectStateCommands,
            ensureObjectFunctionCommands,
            candidateUpdateFunctions,
            candidateOrderFunctions,
            prepareCloneCandidate,
        } = ports);
    });

    // 복제본은 원본과 같은 스크립트를 공유하므로 실행별 상태를 따로 처리한다.
    const ensureObjectCloneBoundary = () => {
        const Entry = globalThis.Entry;
        const variableContainer = Entry?.variableContainer;
        const current = variableContainer?.addCloneLocalVariables;
        if (typeof current !== 'function') return false;
        if (current.__entryRootObjectCloneBoundary === true) {
            return (
                typeof current.__entryRootOriginalAddCloneLocalVariables === 'function' &&
                ensureContainerCloneHistoryBoundary()
            );
        }
        const wrapped = function (param) {
            const sourceObjectId = String(param?.objectId || '');
            const targetObjectId = String(param?.newObjectId || '');
            const scriptBefore = param?.json?.script;
            if (!sourceObjectId || !targetObjectId || typeof scriptBefore !== 'string') {
                return Reflect.apply(current, this, [param]);
            }

            const origin = Entry.container?.getObject?.(sourceObjectId);
            const media = new Map();
            let script;
            try {
                const original = origin?.getScriptText?.();
                let expected = original;
                if (original && original !== scriptBefore && param.json.id === targetObjectId) {
                    for (const kind of ['sounds', 'pictures']) {
                        const ids = new Map();
                        for (const [index, item] of (origin[kind] || []).entries()) {
                            const next = param.json.sprite?.[kind]?.[index]?.id;
                            if (!item.id || !next) continue;
                            ids.set(item.id, next);
                            expected = expected.replaceAll(item.id, next);
                        }
                        media.set(kind, ids);
                    }
                }
                if (expected !== scriptBefore) media.clear();
                script = JSON.parse(media.size ? original : scriptBefore);
            } catch {
                return Reflect.apply(current, this, [param]);
            }
            const groups = new Map();
            const sharedPrefixes = new Set();
            walkData(script, (node) => {
                const shared =
                    typeof node.type === 'string'
                        ? node.type.match(/^func_ers0g([0-9a-f]{24})[0-9a-f]{24}[0-9a-z]{4}$/)
                        : null;
                if (shared) sharedPrefixes.add(shared[1]);
                const match =
                    typeof node.type === 'string' ? node.type.slice(5).match(boundFunctionId) : null;
                if (!match || !node.type.startsWith('func_')) return;
                const key = `${match[1]}:${match[2]}`;
                if (!groups.has(key)) {
                    groups.set(key, {
                        prefix: match[1],
                        token: match[2],
                        called: new Set(),
                    });
                }
                groups.get(key).called.add(node.type.slice(5));
            });
            const sourceVariables = this.variables_.filter((item) => String(item.object_) === sourceObjectId);
            const sourceLists = this.lists_.filter((item) => String(item.object_) === sourceObjectId);

            for (const resource of [...sourceVariables, ...sourceLists]) {
                const match = String(resource?.id_ || '').match(boundStateId);
                if (!match) continue;
                const key = `${match[1]}:${match[2]}`;
                if (!groups.has(key)) {
                    groups.set(key, {
                        prefix: match[1],
                        token: match[2],
                        called: new Set(),
                    });
                }
            }

            for (const prefix of sharedPrefixes) {
                if (![...groups.values()].some((group) => group.prefix === prefix)) {
                    groups.set(`shared:${prefix}`, { prefix, token: null, called: new Set() });
                }
            }
            if (!groups.size) return Reflect.apply(current, this, [param]);

            const functions = Object.values(this.functions_ || {});
            const packageStates = Entry.getMainWS?.()?.getBlockMenu?.()?.__entryRootPendingPackages;

            const selectableChoices = new Map(
                [...(packageStates?.values?.() || [])]
                    .filter((state) => state.plan && !state.plan.nativeAdapters?.length)
                    .map((state) => [
                        state.plan.package.admittedDigest.slice(0, 24),
                        state.functionChoices || [],
                    ]),
            );
            const requiredFunctions = [...groups.values()].some((group) =>
                selectableChoices.has(group.prefix),
            )
                ? cloneReferencedFunctionIds(script, this.functions_ || {}, selectableChoices)
                : null;
            const reservedTokens = new Set();
            const plans = [];
            for (const group of groups.values()) {
                if (group.token === null) {
                    plans.push({
                        ...group,
                        sourceFunctions: [],
                        sourceStates: [],
                        functionIds: new Map(),
                        stateIds: new Map(),
                    });
                    continue;
                }
                const sourceFunctions = functions.filter((func) => {
                    const match = String(func?.id || '').match(boundFunctionId);
                    return (
                        match &&
                        match[1] === group.prefix &&
                        match[2] === group.token &&
                        (!requiredFunctions ||
                            !selectableChoices.has(group.prefix) ||
                            requiredFunctions.has(func.id))
                    );
                });
                if ([...group.called].some((id) => !sourceFunctions.some((func) => func.id === id)))
                    throw new Error('ENTRY_OBJECT_CLONE_FUNCTION_SET_MISSING');
                const sourceStates = [...sourceVariables, ...sourceLists].filter((resource) => {
                    const match = String(resource?.id_ || '').match(boundStateId);
                    return match && match[1] === group.prefix && match[2] === group.token;
                });
                let token = '';
                let functionIds;
                let stateIds;
                for (let attempt = 0; attempt < 8; attempt += 1) {
                    const candidate = randomBindingToken();
                    if (reservedTokens.has(candidate)) continue;
                    const candidateFunctions = new Map(
                        sourceFunctions.map((func) => [
                            func.id,
                            `ers0${group.prefix}${candidate}${func.id.slice(-4)}`,
                        ]),
                    );
                    const candidateStates = new Map(
                        sourceStates.map((resource) => [
                            resource.id_,
                            `ers0r${group.prefix}${candidate}${resource.id_.slice(-4)}`,
                        ]),
                    );
                    const collision =
                        [...candidateFunctions.values()].some((id) => this.getFunction(id)) ||
                        [...candidateStates.values()].some((id) => this.getVariable(id) || this.getList(id));
                    if (!collision) {
                        token = candidate;
                        functionIds = candidateFunctions;
                        stateIds = candidateStates;
                        reservedTokens.add(candidate);
                        break;
                    }
                }
                if (!token) throw new Error('ENTRY_OBJECT_CLONE_ID_UNAVAILABLE');
                plans.push({ ...group, sourceFunctions, sourceStates, token, functionIds, stateIds });
            }

            const beforeVariables = new Set(this.variables_);
            const beforeLists = new Set(this.lists_);
            const historyBefore = Entry.stateManager.getUndoStack().slice();
            const redoBefore = Entry.stateManager.redoStack_.slice();
            const createdFunctions = [];
            const createdModels = [];
            const createdInternalResources = [];
            let addedVariables = [];
            let addedLists = [];
            const menu = Entry.getMainWS?.()?.getBlockMenu?.();
            if (!menu) throw new Error('ENTRY_OBJECT_CLONE_MENU_MISSING');
            if (!(menu.__entryRootPendingInternalStateModels instanceof Set)) {
                Object.defineProperty(menu, '__entryRootPendingInternalStateModels', {
                    configurable: true,
                    value: new Set(),
                });
            }
            const internalSourceStateIds = new Set(
                plans.flatMap((plan) => plan.sourceStates.map((resource) => String(resource.id_))),
            );
            const addInternalResource = (model, target) => {
                const resource = Entry.Variable.create(model);
                menu.__entryRootPendingInternalStateModels.add(resource);
                createdInternalResources.push(resource);
                resource.generateView(this[target].length);
                this[target].unshift(resource);
            };
            const previousAddVariable = this.addVariable;
            const previousAddList = this.addList;
            const hadOwnAddVariable = has(this, 'addVariable');
            const hadOwnAddList = has(this, 'addList');
            try {
                let result;
                try {
                    this.addVariable = (model, ...args) => {
                        if (!internalSourceStateIds.has(String(model?.originId || ''))) {
                            return Reflect.apply(previousAddVariable, this, [model, ...args]);
                        }
                        return addInternalResource(model, 'variables_');
                    };
                    this.addList = (model, ...args) => {
                        if (!internalSourceStateIds.has(String(model?.originId || ''))) {
                            return Reflect.apply(previousAddList, this, [model, ...args]);
                        }
                        return addInternalResource(model, 'lists_');
                    };
                    result = Reflect.apply(current, this, [param]);
                } finally {
                    if (hadOwnAddVariable) this.addVariable = previousAddVariable;
                    else delete this.addVariable;
                    if (hadOwnAddList) this.addList = previousAddList;
                    else delete this.addList;
                }
                addedVariables = this.variables_
                    .filter((item) => !beforeVariables.has(item) && String(item.object_) === targetObjectId)
                    .reverse();
                addedLists = this.lists_
                    .filter((item) => !beforeLists.has(item) && String(item.object_) === targetObjectId)
                    .reverse();
                if (
                    addedVariables.length !== sourceVariables.length ||
                    addedLists.length !== sourceLists.length
                ) {
                    throw new Error('ENTRY_OBJECT_CLONE_STATE_MAP_MISMATCH');
                }
                const targetResources = new Map([
                    ...sourceVariables.map((item, index) => [item.id_, addedVariables[index]]),
                    ...sourceLists.map((item, index) => [item.id_, addedLists[index]]),
                ]);
                const stateIds = new Map([...targetResources].map(([id, item]) => [id, item.id_]));
                const functionTypes = new Map();
                for (const plan of plans) {
                    for (const [sourceId, targetId] of plan.functionIds) {
                        functionTypes.set(`func_${sourceId}`, `func_${targetId}`);
                    }
                    for (const [sourceId, targetId] of plan.stateIds) {
                        const resource = targetResources.get(sourceId);
                        if (!resource?.id_) {
                            throw new Error('ENTRY_OBJECT_CLONE_BOUND_STATE_MISSING');
                        }
                        resource.setId(targetId);
                        if (!(menu.__entryRootInternalStateIds instanceof Set)) {
                            menu.__entryRootInternalStateIds = new Set();
                        }
                        menu.__entryRootInternalStateIds.add(targetId);
                        menu.__entryRootPendingInternalStateModels.delete(resource);
                        stateIds.set(sourceId, targetId);
                    }
                }
                if (!menu.__entryRootBoundBlockTypes) menu.__entryRootBoundBlockTypes = new Set();
                for (const targetType of functionTypes.values()) {
                    menu.__entryRootBoundBlockTypes.add(targetType);
                }

                walkData(script, (node) => {
                    if (!Array.isArray(node.params)) return;
                    const fields = Entry.block[node.type]?.params;
                    node.params.forEach((value, index) => {
                        if (typeof value !== 'string') return;
                        const menuName = fields?.[index]?.menuName;
                        const ids =
                            menuName === 'variables' || menuName === 'lists' ? stateIds : media.get(menuName);
                        if (ids?.has(value)) node.params[index] = ids.get(value);
                    });
                });
                const candidateClone = prepareCloneCandidate(
                    plans,
                    stateIds,
                    script,
                    sourceObjectId,
                    targetObjectId,
                );
                batchFunctionUi(() => {
                    for (const plan of plans) {
                        for (const source of plan.sourceFunctions) {
                            const targetId = plan.functionIds.get(source.id);
                            const model = cloneBoundFunction(
                                source,
                                targetId,
                                stateIds,
                                functionTypes,
                                sourceObjectId,
                                targetObjectId,
                            );
                            model.content = JSON.stringify(candidateClone.rewrite(JSON.parse(model.content)));
                            const func = constructFunctionWithoutMenuRefresh(model);
                            func.blockMenuBlock?.destroy?.();
                            func.blockMenuBlock = null;
                            createdFunctions.push(func);
                            this.saveFunction(func);
                            Entry.Func.registerFunction(func);
                            func.blockMenuBlock?.destroy?.();
                            func.blockMenuBlock = null;
                            bindPluginFunctionCategory(`func_${targetId}`);
                            createdModels.push(model);
                        }
                    }
                });
                const duplicateScript = candidateClone.rewrite(script);
                walkData(duplicateScript, (node) => {
                    if (functionTypes.has(node.type)) node.type = functionTypes.get(node.type);
                });
                param.json.script = JSON.stringify(duplicateScript);
                if (!(this.__entryRootPendingCloneBundles instanceof Map)) {
                    Object.defineProperty(this, '__entryRootPendingCloneBundles', {
                        value: new Map(),
                    });
                }
                if (this.__entryRootPendingCloneBundles.has(targetObjectId)) {
                    throw new Error('ENTRY_OBJECT_CLONE_PENDING_COLLISION');
                }
                this.__entryRootPendingCloneBundles.set(targetObjectId, {
                    objectId: targetObjectId,
                    historyBefore,
                    redoBefore,
                    candidateUpdates: candidateClone.updates,
                    functionModels: createdModels.map(jsonClone),
                    stateModels: [...addedVariables, ...addedLists].map((resource) => resource.toJSON()),
                    functions: createdFunctions.slice(),
                    resources: [...addedVariables, ...addedLists],
                });
                return result;
            } catch (error) {
                param.json.script = scriptBefore;
                for (const resource of createdInternalResources) {
                    menu.__entryRootPendingInternalStateModels.delete(resource);
                }
                for (const func of createdFunctions.reverse()) {
                    try {
                        if (this.getFunction(func.id) === func) this.removeFunction({ id: func.id });
                        else func.destroy?.();
                    } catch {}
                }

                const added = (items, before) =>
                    items.filter((item) => !before.has(item) && String(item.object_) === targetObjectId);
                for (const resource of [
                    ...added(this.lists_, beforeLists),
                    ...added(this.variables_, beforeVariables),
                ]) {
                    try {
                        if (resource.type === 'list') this.removeList(resource);
                        else this.removeVariable(resource);
                    } catch {}
                }
                if (Array.isArray(Entry.stateManager.undoStack_)) {
                    Entry.stateManager.undoStack_.splice(historyBefore.length);
                }
                Entry.stateManager.redoStack_ = redoBefore.slice();
                throw error;
            }
        };
        Object.defineProperty(wrapped, '__entryRootObjectCloneBoundary', { value: true });
        Object.defineProperty(wrapped, '__entryRootOriginalAddCloneLocalVariables', {
            value: current,
        });

        const methodOwner = Entry.VariableContainer?.prototype;
        if (methodOwner?.addCloneLocalVariables === current) methodOwner.addCloneLocalVariables = wrapped;
        else variableContainer.addCloneLocalVariables = wrapped;
        return ensureContainerCloneHistoryBoundary();
    };
    const discardPendingClone = (pending, removeObject = false) => {
        const Entry = globalThis.Entry;

        if (pending.candidateApplied) {
            candidateUpdateFunctions(
                pending.candidateUpdates
                    .slice()
                    .reverse()
                    .map(({ before, after }) => ({ before: after, after: before })),
            );
            pending.candidateApplied = false;
        }
        if (removeObject && Entry.container.getObject(pending.objectId)) {
            try {
                Entry.container.removeObject(pending.objectId, true);
            } catch {}
        }
        for (const func of pending.functions.slice().reverse()) {
            try {
                if (Entry.variableContainer.getFunction(func.id)) {
                    Entry.variableContainer.removeFunction({ id: func.id });
                }
            } catch {}
        }
        for (const resource of pending.resources.slice().reverse()) {
            try {
                if (resource.type === 'list' && Entry.variableContainer.lists_.includes(resource)) {
                    Entry.variableContainer.removeList(resource);
                } else if (
                    resource.type !== 'list' &&
                    Entry.variableContainer.variables_.includes(resource)
                ) {
                    Entry.variableContainer.removeVariable(resource);
                }
            } catch {}
        }
        if (Array.isArray(Entry.stateManager.undoStack_)) {
            Entry.stateManager.undoStack_.splice(pending.historyBefore.length);
        }
        Entry.stateManager.redoStack_ = pending.redoBefore.slice();
    };
    const ensureContainerCloneHistoryBoundary = () => {
        const Entry = globalThis.Entry;
        const container = Entry?.container;
        const current = container?.addCloneObject;
        if (typeof current !== 'function') return false;
        if (current.__entryRootCloneHistoryBoundary === true) {
            return typeof current.__entryRootOriginalAddCloneObject === 'function';
        }
        const wrapped = function (...args) {
            const sourceThreadKeys = (args[0]?.script?.getThreads?.() || []).map(internalServiceThreadKey);
            const initialPendingMap = Entry.variableContainer.__entryRootPendingCloneBundles;
            const beforePending = new Set(initialPendingMap instanceof Map ? initialPendingMap.keys() : []);

            const id = String(args[0]?.id || '');
            const local = (item) => id && String(item.object_) === id && boundStateId.test(item.id_);
            const vc = Entry.variableContainer;
            const managed =
                sourceThreadKeys.some(Boolean) || vc.lists_?.some(local) || vc.variables_?.some(local);
            const resume = managed ? deferListRedraw() : null;
            let cloned;
            let activePending = null;
            try {
                cloned = Reflect.apply(current, this, args);
                const clonedThreads = cloned?.script?.getThreads?.() || [];
                sourceThreadKeys.forEach((serviceKey, index) => {
                    const thread = clonedThreads[index];
                    if (!serviceKey || !thread) return;
                    markInternalServiceThread(thread, serviceKey);
                    if (markedServiceThreadIsActive(pluginMenu(), thread) && thread.view) {
                        destroyInternalServiceThreadView(thread);
                    }
                });
                const objectId = String(cloned?.id || '');
                const pendingMap = Entry.variableContainer.__entryRootPendingCloneBundles;
                const pending = pendingMap instanceof Map ? pendingMap.get(objectId) : null;
                const finish = () => {
                    const paths = Entry.engine?.fireEvent?.__entryRootObjectMetricController?.samplePaths;
                    if (objectId && paths?.size)
                        for (const route of paths.values()) {
                            if (route.objects.has(id)) route.objects.set(objectId, route.objects.get(id));
                            else route.objects.delete(objectId);
                        }
                    return cloned;
                };
                if (!pending) return finish();
                activePending = pending;
                pendingMap.delete(objectId);
                if (!ensureObjectFunctionCommands() || !ensureObjectStateCommands()) {
                    throw new Error('ENTRY_OBJECT_CLONE_COMMANDS_UNAVAILABLE');
                }
                const stack = Entry.stateManager.undoStack_;
                const start = pending.historyBefore.length;
                if (
                    !Array.isArray(stack) ||
                    stack.length !== start + 1 ||
                    !pending.historyBefore.every((state, index) => stack[index] === state) ||
                    stack[start]?.message !== Entry.STATIC.COMMAND_TYPES.addObject
                ) {
                    throw new Error('ENTRY_OBJECT_CLONE_HISTORY_CHANGED');
                }
                const objectState = stack[start];
                let candidateState = null;
                if (pending.candidateUpdates?.length) {
                    candidateUpdateFunctions(pending.candidateUpdates);
                    pending.candidateApplied = true;
                    candidateState = stack[stack.length - 1];
                }
                const functionState =
                    pending.functionModels.length &&
                    Entry.stateManager.addCommand(
                        OBJECT_FUNCTION_ADD_COMMAND,
                        null,
                        Entry.do,
                        OBJECT_FUNCTION_REMOVE_COMMAND,
                        pending.functionModels,
                    );
                const stateState = pending.stateModels.length
                    ? Entry.stateManager.addCommand(
                          OBJECT_STATE_ADD_COMMAND,
                          null,
                          Entry.do,
                          OBJECT_STATE_REMOVE_COMMAND,
                          pending.stateModels,
                      )
                    : null;
                const grouped = stateState
                    ? [functionState, objectState, stateState].filter(Boolean)
                    : [functionState, objectState].filter(Boolean);
                if (candidateState) grouped.unshift(candidateState);
                if (candidateOrderFunctions()) grouped.push(stack[stack.length - 1]);
                stack.splice(start, stack.length - start, ...grouped);
                grouped.forEach((state, index) => {
                    state.isPass = index > 0;
                });
                return finish();
            } catch (error) {
                if (activePending) discardPendingClone(activePending, Boolean(cloned));
                const map = Entry.variableContainer.__entryRootPendingCloneBundles;
                if (map instanceof Map) {
                    for (const [objectId, pending] of map) {
                        if (beforePending.has(objectId)) continue;
                        map.delete(objectId);
                        discardPendingClone(pending, Boolean(cloned));
                    }
                }
                throw error;
            } finally {
                resume?.();
            }
        };
        Object.defineProperty(wrapped, '__entryRootCloneHistoryBoundary', { value: true });
        Object.defineProperty(wrapped, '__entryRootOriginalAddCloneObject', { value: current });
        const methodOwner = Entry.Container?.prototype;
        if (methodOwner?.addCloneObject === current) methodOwner.addCloneObject = wrapped;
        else container.addCloneObject = wrapped;
        return true;
    };

    return { ensureObjectCloneBoundary };
});
