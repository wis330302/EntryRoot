'use strict';

globalThis[Symbol.for('entryroot.block-data.editor/1')].define?.('first-use', (bindings, link) => {
    const {
        JSON,
        codeText,
        exactKeys,
        jsonClone,
        ensurePluginFunctionPaletteBoundary,
        capture,
        contractsForPlan,
        sameContracts,
        batchFunctionUi,
        stateResource,
        stateResourceMatches,
        OBJECT_STATE_ADD_COMMAND,
        OBJECT_FUNCTION_ADD_COMMAND,
        OBJECT_FUNCTION_REMOVE_COMMAND,
        PROJECT_SERVICE_ADD_COMMAND,
        ensureObjectStateCommands,
        ensureObjectFunctionCommands,
        ensureProjectServiceCommands,
        prepareHostServiceBundle,
        prepareProjectServiceBundle,
        mergeProjectServiceBundles,
        projectServiceBundleIsPresent,
        refreshNativeAdapterConfiguration,
        groupedFirstUseFunctionModels,
    } = bindings;
    let reconnectUse, scheduleLazyImportRepresent;
    link((ports) => {
        ({ reconnectUse, scheduleLazyImportRepresent } = ports);
    });

    const resolveCategoryAppearance = (category, menu) => {
        const declaredAppearance = category.appearance;
        const source = declaredAppearance
            ? null
            : menu._categoryData.find(
                  (item) =>
                      item?.category === category.color && !String(item.category).startsWith('erplugin_'),
              );
        const sourceSchema = source?.blocks
            ?.map((type) => globalThis.Entry?.block?.[type])
            .find((schema) => typeof schema?.color === 'string' && typeof schema?.outerLine === 'string');
        const colorElement = declaredAppearance ? null : menu._categoryElems?.[category.color]?.[0];
        if (
            (!declaredAppearance &&
                (!sourceSchema || !colorElement?.classList || !colorElement.isConnected)) ||
            !category.iconUrls
        ) {
            throw new Error('PRESENTATION_APPEARANCE_UNAVAILABLE');
        }
        const readAppearance = (element, selected) => {
            const originalClass = element.getAttribute('class') || '';
            try {
                element.classList.toggle('entrySelectedCategory', selected);
                element.classList.toggle('entryUnSelectedCategory', !selected);
                const style = getComputedStyle(element);
                return { image: style.backgroundImage, color: style.backgroundColor };
            } finally {
                element.setAttribute('class', originalClass);
            }
        };
        const selectedColor = declaredAppearance?.selectedColor || readAppearance(colorElement, true).color;
        const normal = { image: `url("${category.iconUrls.normal}")` };
        const selected = {
            image: `url("${category.iconUrls.selected}")`,
            color: selectedColor,
        };
        if (
            !normal.image ||
            normal.image === 'none' ||
            !selected.image ||
            selected.image === 'none' ||
            !selected.color ||
            selected.color === 'rgba(0, 0, 0, 0)'
        ) {
            throw new Error('PRESENTATION_APPEARANCE_UNAVAILABLE');
        }
        const blockColor = declaredAppearance?.blockColor || sourceSchema.color;
        const emphasizedColor =
            declaredAppearance?.emphasizedColor ||
            (!declaredAppearance &&
                (sourceSchema.emphasizedColor || globalThis.Entry?.Utils?.getEmphasizeColor?.(blockColor))) ||
            blockColor;
        return {
            ...category,
            blockIcon: category.iconUrls.block,
            appearance: {
                blockColor,
                outerLine: declaredAppearance?.outerLine || sourceSchema.outerLine,
                emphasizedColor,
                normalIcon: normal.image,
                selectedIcon: selected.image,
                selectedColor,
            },
        };
    };

    const countBlockType = (projectCanonical, blockType, ownFunctionIds) => {
        const visit = (value) => {
            if (!value) return 0;
            if (typeof value === 'string') {
                const text = value.trim();
                if (!text.startsWith('[') && !text.startsWith('{')) return 0;
                try {
                    return visit(JSON.parse(text));
                } catch {
                    return 0;
                }
            }
            if (Array.isArray(value)) {
                return value.reduce((total, item) => total + visit(item), 0);
            }
            if (typeof value !== 'object') return 0;
            return (
                (value.type === blockType ? 1 : 0) +
                Object.values(value).reduce((total, item) => total + visit(item), 0)
            );
        };
        try {
            const { objects, functions = [] } = JSON.parse(projectCanonical);
            return (
                visit(objects) +
                functions.reduce(
                    (total, item) => (ownFunctionIds.includes(item.id) ? total : total + visit(item.content)),
                    0,
                )
            );
        } catch {
            return 0;
        }
    };

    const editingFunctionCode = () => {
        const Func = globalThis.Entry?.Func;
        return Func?.isEdit ? Func.targetFunc?.content || null : null;
    };

    const dropScopeFingerprint = (objectId) => {
        const Entry = globalThis.Entry;
        const codes = [
            Entry.getMainWS?.()?.getBoard?.()?.code,
            Entry.container?.getObject?.(objectId)?.script,
            editingFunctionCode(),
        ];
        return JSON.stringify(
            codes.map((code) =>
                (code?.getThreads?.() || []).map((thread) =>
                    (thread.getBlockList?.(false) || []).map((block) => `${block.id}:${block.type}`),
                ),
            ),
        );
    };

    // 첫 배치에 실패했을 때 생성한 함수와 상태가 작품에 남지 않도록 한다.
    const restoreFirstUse = (use) => {
        const Entry = globalThis.Entry;
        const stateManager = Entry.stateManager;
        let stack = stateManager.getUndoStack();
        if (
            stack.length < use.historyBefore.length ||
            use.historyBefore.some((state, index) => stack[index] !== state)
        )
            return false;
        const added = stack.slice(use.historyBefore.length);
        if (!added.length) return false;
        added.forEach((state, index) => {
            state.isPass = index > 0;
        });
        stateManager.undo();
        stateManager.redoStack_ = use.redoBefore.slice();
        stack = stateManager.getUndoStack();
        const restored = use.beforeProjectCanonical == null ? null : capture();
        return (
            stack.length === use.historyBefore.length &&
            use.historyBefore.every((state, index) => stack[index] === state) &&
            stateManager.redoStack_.length === use.redoBefore.length &&
            use.redoBefore.every((state, index) => stateManager.redoStack_[index] === state) &&
            (restored
                ? restored.status === 'CAPTURED' && restored.projectCanonical === use.beforeProjectCanonical
                : dropScopeFingerprint(use.objectId) === use.beforeDropScope)
        );
    };

    const preserveFirstUseFunctionHistory = (use) => {
        if (!use.missing.length) return;
        const Entry = globalThis.Entry;
        if (!ensureObjectFunctionCommands()) throw new Error('FIRST_USE_FUNCTION_COMMAND_MISSING');
        const stack = Entry.stateManager.undoStack_;
        const ids = new Set(use.missing.map((model) => model.id));
        const states = stack
            .slice(use.historyBefore.length)
            .filter(
                (state) =>
                    state.message === Entry.STATIC.COMMAND_TYPES.funcCreate && ids.has(state.params?.[1]?.id),
            );
        const at = stack.indexOf(states[0]);
        if (states.length !== ids.size || states.some((state, index) => stack[at + index] !== state)) {
            throw new Error('FIRST_USE_FUNCTION_HISTORY_CHANGED');
        }
        const models = use.missing.map((model) => {
            const func = Entry.variableContainer.functions_[model.id];
            if (!func) throw new Error('FIRST_USE_FUNCTION_MISSING');
            return {
                id: func.id,
                type: func.type,
                localVariables: jsonClone(func.localVariables),
                useLocalVariables: func.useLocalVariables,
                content: codeText(func.content),
            };
        });

        const state = Entry.stateManager.addCommand(
            OBJECT_FUNCTION_ADD_COMMAND,
            null,
            Entry.do,
            OBJECT_FUNCTION_REMOVE_COMMAND,
            models,
        );
        stack.splice(stack.indexOf(state), 1);
        stack.splice(at, states.length, state);
    };

    const paletteFunctionsFor = (packageState, models) =>
        models
            .filter((model) => packageState.functions.has(model.id))
            .map((model) => [model.id, packageState.functions.get(model.id)])
            .filter(([, func]) => func);

    // 설치와 첫 사용을 구분해, 사용하기 전에는 작품에 실행용 자원을 추가하지 않는다.
    const materializeFirstUse = (packageState, blockType, objectBinding = null) => {
        const Entry = globalThis.Entry;
        const before = capture();
        if (before.status !== 'CAPTURED' || packageState.active) return null;
        if (packageState.contracts) {
            try {
                if (!sameContracts(contractsForPlan(packageState.plan), packageState.contracts)) {
                    return null;
                }
            } catch {
                return null;
            }
            const hasDynamicSelection = [...packageState.pendingMenus.values()].some(
                (items) => items.length > 0,
            );
            if (hasDynamicSelection && before.projectCanonical !== packageState.projectCanonical) return null;
        }
        const activePlan = objectBinding?.plan || packageState.plan;
        const sourceFunctionId = blockType.slice(5);
        const targetFunctionId = objectBinding?.maps.functionIds.get(sourceFunctionId) || sourceFunctionId;
        const targetBlockType = `func_${targetFunctionId}`;
        if (!Entry.block[targetBlockType]) return null;

        const selectedModels = groupedFirstUseFunctionModels(
            packageState,
            activePlan,
            targetFunctionId,
            true,
        ).filter((model) => objectBinding || model.binding !== 'object');
        const activeModels = objectBinding
            ? selectedModels.map((model) => {
                  const alias = objectBinding.candidateAliases?.get(model.id);
                  return alias ? { ...model, id: alias.id } : model;
              })
            : selectedModels;
        const missing = activeModels.filter((model) => !Entry.variableContainer.getFunction(model.id));
        const availableFunctions = new Map([
            ...paletteFunctionsFor(packageState, missing),
            ...(objectBinding?.functions || []),
        ]);
        const missingState = packageState.sharedStateModels.filter(
            (model) => !stateResource({ entryId: model.id, kind: model.variableType }),
        );
        let serviceBundle;
        try {
            serviceBundle = prepareHostServiceBundle(packageState, Boolean(objectBinding));
        } catch (error) {
            packageState.lastFirstUseOutcome = error?.message || 'HOST_SERVICE_PREPARE_FAILED';
            return null;
        }
        if (!missing.length && !missingState.length && !serviceBundle) {
            return { existing: true, blockType: targetBlockType };
        }
        const expectedFunctionIds = activeModels.map((model) => model.id);
        const stateManager = Entry.stateManager;
        const historyBefore = stateManager.getUndoStack();
        const redoBefore = stateManager.redoStack_.slice();
        const funcCreateType = Entry.STATIC.COMMAND_TYPES.funcCreate;
        const funcCreateUndo = Entry.Command[funcCreateType].undo;
        const stateMatches = (state, model) =>
            Boolean(
                state &&
                state.message === funcCreateType &&
                Array.isArray(state.params) &&
                state.params.length === 2 &&
                state.params[0] === funcCreateUndo &&
                exactKeys(state.params[1], ['id']) &&
                state.params[1].id === model.id,
            );
        packageState.active = true;
        const activeObjectState = objectBinding
            ? [...activePlan.objectState, ...activePlan.dependencyState.filter((item) => item.objectBinding)]
            : [];
        let use = {
            packageState,
            objectBinding,
            objectBindings: objectBinding ? [objectBinding] : [],
            blockType: targetBlockType,
            beforeBlockCount: countBlockType(before.projectCanonical, targetBlockType, expectedFunctionIds),
            beforeProjectCanonical: before.projectCanonical,
            historyBefore,
            redoBefore,
            missing,
            missingState,
            functions: availableFunctions,
            serviceBundle,
            expectedFunctionIds,
            expectedState: [...packageState.sharedStateItems, ...activeObjectState].map((item) => ({
                id: item.entryId,
                kind: item.kind,
                objectId: activeObjectState.includes(item) ? objectBinding?.objectId || null : null,
            })),
        };
        if (objectBinding) use = reconnectUse(use);
        try {
            if (objectBinding) {
                const menu = Entry.getMainWS?.()?.getBlockMenu?.();
                if (!menu) throw new Error('FIRST_USE_BLOCK_MENU_MISSING');
                if (!menu.__entryRootBoundBlockTypes) {
                    menu.__entryRootBoundBlockTypes = new Set();
                }
                for (const model of activeModels.filter((item) => item.binding === 'object')) {
                    menu.__entryRootBoundBlockTypes.add(`func_${model.id}`);
                }
            }
            let operationIndex = 0;
            const stateOperationCount = missingState.length ? 1 : 0;
            batchFunctionUi(() => {
                if (missingState.length) {
                    if (!ensureObjectStateCommands()) {
                        throw new Error('ENTRY_OBJECT_STATE_COMMAND_UNAVAILABLE');
                    }
                    Entry.do(OBJECT_STATE_ADD_COMMAND, missingState.map(jsonClone));
                    operationIndex += 1;
                }
                for (let index = 0; index < missing.length; index += 1) {
                    const model = missing[index];
                    const func = use.functions.get(model.id);
                    if (!func) throw new Error('FIRST_USE_FUNCTION_MISSING');
                    if (packageState.functions.get(model.id) === func) packageState.borrowedFunctions = true;
                    const result = Entry.do('funcCreate', func);
                    if (operationIndex++ > 0) result?.isPass?.(true);
                }
                if (serviceBundle) {
                    if (!ensureProjectServiceCommands()) {
                        throw new Error('ENTRY_PROJECT_SERVICE_COMMAND_UNAVAILABLE');
                    }
                    const result = Entry.do(PROJECT_SERVICE_ADD_COMMAND, jsonClone(serviceBundle));
                    if (operationIndex++ > 0) result?.isPass?.(true);
                }
            });
            const added = stateManager.getUndoStack().slice(historyBefore.length);
            const functionStates = added.slice(stateOperationCount, stateOperationCount + missing.length);
            const stateReady = use.expectedState.every((item) => {
                const resource = stateResource({ entryId: item.id, kind: item.kind });
                return stateResourceMatches(resource, item);
            });
            const creationChecks = {
                historyCount: added.length === missing.length + stateOperationCount + (serviceBundle ? 1 : 0),
                stateCommand: !stateOperationCount || added[0]?.message === OBJECT_STATE_ADD_COMMAND,
                functionCommands: !functionStates.some(
                    (state, index) => !stateMatches(state, missing[index]),
                ),
                functionsPresent: !missing.some((model) => !Entry.variableContainer.getFunction(model.id)),
                serviceCommand:
                    !serviceBundle || added.some((state) => state.message === PROJECT_SERVICE_ADD_COMMAND),
                servicePresent: projectServiceBundleIsPresent(serviceBundle),
                stateReady,
                paletteReady: ensurePluginFunctionPaletteBoundary(),
            };
            const failedCreationChecks = Object.entries(creationChecks)
                .filter(([, ready]) => !ready)
                .map(([name]) => name);
            if (failedCreationChecks.length) {
                throw new Error(`FIRST_USE_FUNCTION_CREATE_FAILED:${failedCreationChecks.join(',')}`);
            }
            preserveFirstUseFunctionHistory(use);
            return use;
        } catch (error) {
            packageState.lastFirstUseOutcome = error?.message || 'FIRST_USE_FUNCTION_CREATE_FAILED';
            restoreFirstUse(use);
            packageState.active = false;
            return null;
        }
    };

    const finishFirstUse = (use) => {
        if (!use || use.existing) return;
        const Entry = globalThis.Entry;

        if (Entry.stateManager.redoStack_.length) {
            use.packageState.lastFirstUseOutcome = 'UNDONE_BEFORE_FINISH';
            use.packageState.active = false;
            return;
        }
        const after = capture();
        const stack = Entry.stateManager.getUndoStack();
        const placed =
            after.status === 'CAPTURED' &&
            countBlockType(after.projectCanonical, use.blockType, use.expectedFunctionIds) >
                use.beforeBlockCount;
        const prefixKept =
            stack.length > use.historyBefore.length &&
            use.historyBefore.every((state, index) => stack[index] === state);
        const functionsKept = use.expectedFunctionIds.every((id) => Entry.variableContainer.getFunction(id));
        const stateKept = use.expectedState.every((item) => {
            const resource = stateResource({ entryId: item.id, kind: item.kind });
            return stateResourceMatches(resource, item);
        });
        if (
            !placed ||
            !prefixKept ||
            !functionsKept ||
            !stateKept ||
            !projectServiceBundleIsPresent(use.serviceBundle)
        ) {
            restoreFirstUse(use);
            if (use.objectBinding) {
                for (const binding of use.objectBindings || [use.objectBinding]) {
                    use.packageState.objectBindings.delete(binding.objectId);
                }
            }
            refreshNativeAdapterConfiguration();
        } else if (!refreshNativeAdapterConfiguration()) {
            restoreFirstUse(use);
            use.packageState.lastFirstUseOutcome = 'RUNTIME_CONFIGURATION_FAILED';
            refreshNativeAdapterConfiguration();
        } else {
            stack.slice(use.historyBefore.length).forEach((state, index) => {
                state.isPass = index > 0;
            });
            use.committed = true;
        }
        use.packageState.active = false;

        if (use.committed) scheduleLazyImportRepresent(use.packageState);
    };

    const prepareObjectFirstUseOriginal = (
        packageState,
        paletteBlockType,
        requestedBlockType,
        objectBindings,
    ) => {
        const Entry = globalThis.Entry;
        const ready = capture('presentation');
        const bindings = Array.isArray(objectBindings) ? objectBindings : [objectBindings];
        const objectBinding = bindings[0];
        if (!objectBinding || ready.status !== 'CAPTURED' || packageState.active) return null;
        try {
            if (
                !packageState.contracts ||
                !sameContracts(contractsForPlan(packageState.plan), packageState.contracts)
            ) {
                return null;
            }
        } catch (error) {
            packageState.lastFirstUseOutcome = error?.message || 'SERVICE_PREPARE_FAILED';
            return null;
        }
        const sourceFunctionId = requestedBlockType.slice(5);
        const mappedTargetFunctionId =
            objectBinding.maps.functionIds.get(sourceFunctionId) || sourceFunctionId;

        const targetFunctionId =
            objectBinding.candidateAliases?.get(mappedTargetFunctionId)?.id || mappedTargetFunctionId;
        const targetBlockType = targetFunctionId ? `func_${targetFunctionId}` : '';
        if (!targetFunctionId || !Entry.block[targetBlockType]) return null;
        const object = Entry.container?.getObject?.(objectBinding.objectId);
        const code = object?.script;
        if (!code?.getBlockList) return null;
        const activeModels = [
            ...new Map(
                bindings
                    .flatMap(
                        (binding) =>
                            binding.requiredModels ||
                            groupedFirstUseFunctionModels(
                                packageState,
                                binding.plan,
                                binding.objectId === objectBinding.objectId
                                    ? targetFunctionId
                                    : binding.plan.projectService.sampleFunction,
                                true,
                            ),
                    )
                    .map((model) => [model.id, model]),
            ).values(),
        ];
        const missing = activeModels.filter((model) => !Entry.variableContainer.getFunction(model.id));
        const missingState = [
            ...new Map(
                [
                    ...packageState.sharedStateModels,
                    ...bindings.flatMap((binding) => binding.stateModels),
                ].map((model) => [model.id, model]),
            ).values(),
        ].filter((model) => !stateResource({ entryId: model.id, kind: model.variableType }));
        const menu = Entry.getMainWS?.()?.getBlockMenu?.();
        if (!menu) return null;
        if (!menu.__entryRootBoundBlockTypes) menu.__entryRootBoundBlockTypes = new Set();
        for (const model of activeModels.filter((item) => item.binding === 'object')) {
            menu.__entryRootBoundBlockTypes.add(`func_${model.id}`);
        }
        let serviceBundle;
        try {
            serviceBundle = mergeProjectServiceBundles(
                prepareHostServiceBundle(packageState, true),
                ...bindings.map((binding) => prepareProjectServiceBundle(packageState, binding)),
            );
        } catch (error) {
            packageState.lastFirstUseOutcome = error?.message || 'SERVICE_PREPARE_FAILED';
            return null;
        }
        const existing = !missing.length && !missingState.length && !serviceBundle;

        const availableFunctions = new Map([
            ...paletteFunctionsFor(packageState, missing),
            ...bindings.flatMap((binding) => [...binding.functions]),
        ]);
        packageState.active = true;
        packageState.lastFirstUseOutcome = 'PREPARED';
        return {
            packageState,
            objectBinding,
            objectBindings: bindings,
            objectId: objectBinding.objectId,
            blockType: targetBlockType,
            paletteBlockType,
            beforeProjectCanonical: null,
            beforeDropScope: dropScopeFingerprint(objectBinding.objectId),
            historyBefore: Entry.stateManager.getUndoStack(),
            redoBefore: Entry.stateManager.redoStack_.slice(),
            missing,
            missingState,
            functions: availableFunctions,
            expectedFunctionIds: activeModels.map((model) => model.id),
            expectedState: [
                ...packageState.sharedStateItems.map((item) => ({
                    id: item.entryId,
                    kind: item.kind,
                    objectId: null,
                })),
                ...bindings.flatMap((binding) => [
                    ...binding.plan.objectState.map((item) => ({
                        id: item.entryId,
                        kind: item.kind,
                        objectId: binding.objectId,
                    })),
                    ...binding.plan.dependencyState
                        .filter((item) => item.objectBinding)
                        .map((item) => ({
                            id: item.entryId,
                            kind: item.kind,
                            objectId: binding.objectId,
                        })),
                ]),
            ],
            serviceBundle,
            existing,
        };
    };

    return {
        resolveCategoryAppearance,
        restoreFirstUse,
        preserveFirstUseFunctionHistory,
        materializeFirstUse,
        finishFirstUse,
        prepareObjectFirstUseOriginal,
    };
});
