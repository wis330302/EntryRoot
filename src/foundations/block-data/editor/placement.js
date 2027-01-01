'use strict';

globalThis[Symbol.for('entryroot.block-data.editor/1')].define?.('placement', (bindings) => {
    const {
        artifactCompilerOwner,
        JSON,
        exactKeys,
        jsonClone,
        ADAPTER_CHOICE_TYPE_COMMAND,
        DROPDOWN_COMMAND,
        changePresentedFunctionType,
        pluginMenu,
        ensurePluginFunctionPaletteBoundary,
        capture,
        logicalCadenceGeneratedFunction,
        nativeAdapterConfiguration,
        batchFunctionUi,
        preparePackageState,
        walkData,
        stateResource,
        stateResourceMatches,
        OBJECT_STATE_ADD_COMMAND,
        PROJECT_SERVICE_ADD_COMMAND,
        ensureObjectStateCommands,
        ensureProjectServiceCommands,
        serviceBindsEveryObject,
        projectServiceBundleIsPresent,
        refreshNativeAdapterConfiguration,
        foreignOwnerAliases,
        prepareFirstUseObjectBindings,
        packagePrefix,
        projectBlockTypes,
        scheduleLazyImportRepresent,
        refreshLazyPackagePlan,
        restoreFirstUse,
        preserveFirstUseFunctionHistory,
        materializeFirstUse,
        prepareObjectFirstUseOriginal,
        candidateConstruct,
        candidateUpdateFunctions,
        candidateOrderFunctions,
        prepareCandidate,
        savedAliases,
        migrateLegacyHostServices,
    } = bindings;

    const reconnectUse = function reconnectUse(use) {
        if (!use) return use;
        const aliases = new Map(use.objectBindings.flatMap((b) => [...(b.candidateAliases || [])]));
        if (!aliases.size || !use.missing.length) return use;
        const rewrite = (value) => {
            if (Array.isArray(value)) return value.map(rewrite);
            if (!value || typeof value !== 'object') return value;
            const out = Object.fromEntries(Object.entries(value).map(([k, v]) => [k, rewrite(v)]));
            const alias = value.type?.startsWith('func_') && aliases.get(value.type.slice(5));
            if (alias) {
                out.type = `func_${alias.id}`;
                out.params.unshift({
                    id: `oc${crypto.randomUUID().replaceAll('-', '')}`,
                    x: 0,
                    y: 0,
                    type: 'text',
                    params: [String(alias.owner)],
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
        const models = use.missing.map((m) => {
            const f = use.functions.get(m.id);
            return {
                id: f.id,
                type: f.type,
                useLocalVariables: f.useLocalVariables,
                localVariables: JSON.parse(JSON.stringify(f.localVariables)),
                content: JSON.stringify(rewrite(f.content.toJSON())),
            };
        });
        const functions = candidateConstruct(models.map((model) => ({ model })));
        if (!use.candidateTransientFunctions) use.candidateTransientFunctions = [];
        use.candidateTransientFunctions.push(...functions.values());
        return { ...use, functions: new Map([...use.functions, ...functions]) };
    };
    const discardPreparedObjectUse = (use) => {
        if (!use) return;
        const Entry = globalThis.Entry;
        const stored = Entry?.variableContainer?.functions_ || {};
        const transient = new Set([
            ...(use.objectBindings || []).flatMap((binding) => [...(binding.functions?.values?.() || [])]),
            ...(use.candidateTransientFunctions || []),
        ]);
        for (const func of transient) {
            if (!func || stored[func.id] === func) continue;
            try {
                func.destroy?.();
            } catch {}
        }
        const ids = new Set([
            ...(use.objectBindings || []).flatMap((binding) =>
                (binding.models || []).map((model) => model.id),
            ),
            ...(use.candidateTransientFunctions || []).map((func) => func?.id).filter(Boolean),
        ]);
        for (const id of ids) {
            if (!stored[id]) delete Entry.block[`func_${id}`];
        }
        for (const binding of use.objectBindings || []) {
            use.packageState.objectBindings.delete(binding.objectId);
        }
    };

    const withAliasOwner = (use) => {
        if (
            !use ||
            Number.isInteger(use.candidatePublicOwner) ||
            !/^func_ers0g/.test(String(use.blockType || ''))
        )
            return use;
        const id = use.blockType.slice(5);
        const alias = (use.objectBindings || [])
            .flatMap((binding) => [...(binding.candidateAliases || [])])
            .find(([, candidate]) => candidate.id === id)?.[1];
        return alias ? { ...use, candidatePublicOwner: alias.owner } : use;
    };
    const prepareObjectFirstUse = (...args) => {
        const use = prepareObjectFirstUseOriginal(...args);
        try {
            return withAliasOwner(prepareCandidate(reconnectUse(use)));
        } catch (error) {
            if (use) {
                discardPreparedObjectUse(use);
                use.packageState.active = false;
                use.packageState.lastFirstUseOutcome = error.message;
            }
            return null;
        }
    };
    const bindPresentedCall = (block, paletteType, targetType, owner) => {
        if (Number.isInteger(owner)) {
            const params = block.params.map((param) =>
                param instanceof globalThis.Entry.Block ? param.toJSON() : param,
            );
            params.unshift({
                id: 'oc' + crypto.randomUUID().replaceAll('-', ''),
                type: 'text',
                params: [String(owner)],
                statements: [],
            });
            block.set({ params });
        }
        if (block.type === paletteType) {
            changePresentedFunctionType(block, targetType);
            block.getCode()?.changeEvent?.notify?.();
        }
    };

    const finishObjectFirstUse = (use) => {
        if (!use) return;
        const Entry = globalThis.Entry;
        if (!use.existing && Entry.stateManager.redoStack_.length) {
            use.packageState.lastFirstUseOutcome = 'UNDONE_BEFORE_FINISH';
            use.packageState.active = false;
            return;
        }
        const droppedBlock = use.healBlock;
        if (!droppedBlock || capture('presentation').status !== 'CAPTURED') {
            use.packageState.lastFirstUseOutcome = 'DROP_NOT_PRESENT';
            use.packageState.active = false;
            return;
        }

        const historyKept = () => {
            const stack = Entry.stateManager.undoStack_;
            return (
                Array.isArray(stack) &&
                stack.length >= use.historyBefore.length &&
                use.historyBefore.every((state, index) => stack[index] === state)
            );
        };
        try {
            bindPresentedCall(
                droppedBlock,
                use.paletteBlockType,
                use.blockType,
                use.adapterOwnerApplied ? null : use.candidatePublicOwner,
            );
        } catch {
            restoreFirstUse(use);
            for (const binding of use.objectBindings || [use.objectBinding]) {
                use.packageState.objectBindings.delete(binding.objectId);
            }
            use.packageState.lastFirstUseOutcome = 'REBIND_FAILED';
            use.packageState.active = false;
            return;
        }
        if (use.existing) {
            if (capture('presentation').status !== 'CAPTURED' || droppedBlock.type !== use.blockType) {
                restoreFirstUse(use);
                use.packageState.lastFirstUseOutcome = 'REBIND_FAILED';
            } else {
                use.packageState.lastFirstUseOutcome = 'EXISTING_PLACED';
            }
            use.packageState.active = false;
            return;
        }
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
        try {
            for (const item of use.paletteHandOff || [])
                use.packageState.functions.handOff?.(item.id, item.func, item.model);
            if (
                use.missing.some(
                    ({ id }) =>
                        use.functions.get(id) &&
                        Map.prototype.get.call(use.packageState.functions, id) === use.functions.get(id),
                )
            ) {
                use.packageState.borrowedFunctions = true;
            }
            batchFunctionUi(() => {
                if (use.missingState.length) {
                    if (!ensureObjectStateCommands()) {
                        throw new Error('ENTRY_OBJECT_STATE_COMMAND_UNAVAILABLE');
                    }
                    Entry.do(OBJECT_STATE_ADD_COMMAND, use.missingState.map(jsonClone)).isPass(true);
                }
                for (const model of use.missing) {
                    const func = use.functions.get(model.id);
                    if (!func) throw new Error('FIRST_USE_FUNCTION_MISSING');
                    Entry.do('funcCreate', func).isPass(true);
                }

                if (use.candidateUpdates?.length) candidateUpdateFunctions(use.candidateUpdates);

                if (use.orderBatch) use.orderBatch.pending = true;
                else candidateOrderFunctions();
                if (use.serviceBundle) {
                    if (!ensureProjectServiceCommands()) {
                        throw new Error('ENTRY_PROJECT_SERVICE_COMMAND_UNAVAILABLE');
                    }
                    Entry.do(PROJECT_SERVICE_ADD_COMMAND, jsonClone(use.serviceBundle)).isPass(true);
                }
            });
            const added = Entry.stateManager.getUndoStack().slice(use.historyBefore.length);
            const stateCommandCount = added.filter(
                (state) => state.message === OBJECT_STATE_ADD_COMMAND,
            ).length;
            const functionsKept = use.expectedFunctionIds.every((id) =>
                Entry.variableContainer.getFunction(id),
            );
            const stateKept = use.expectedState.every((item) => {
                const resource = stateResource({ entryId: item.id, kind: item.kind });
                return stateResourceMatches(resource, item);
            });
            const serviceKept = projectServiceBundleIsPresent(use.serviceBundle);
            const stillPlaced =
                capture('presentation').status === 'CAPTURED' && droppedBlock.type === use.blockType;
            if (
                added.length <
                    use.missing.length + (use.missingState.length ? 1 : 0) + (use.serviceBundle ? 1 : 0) ||
                (use.missingState.length && stateCommandCount !== 1) ||
                use.missing.some((model) => !added.some((state) => stateMatches(state, model))) ||
                (use.serviceBundle &&
                    !added.some((state) => state.message === PROJECT_SERVICE_ADD_COMMAND)) ||
                !functionsKept ||
                !stateKept ||
                !serviceKept ||
                !stillPlaced ||
                !ensurePluginFunctionPaletteBoundary()
            ) {
                throw new Error('FIRST_USE_OBJECT_COMMIT_FAILED');
            }
            preserveFirstUseFunctionHistory(use);
            if (!historyKept()) throw new Error('FIRST_USE_HISTORY_CHANGED');

            const stack = Entry.stateManager.undoStack_;
            const first = use.historyBefore.length;
            if ([ADAPTER_CHOICE_TYPE_COMMAND, DROPDOWN_COMMAND].includes(stack[first]?.message)) {
                stack.push(...stack.splice(first, 1));
            }
            stack.slice(first).forEach((state, index) => {
                state.isPass = index > 0;
            });
            if (!refreshNativeAdapterConfiguration()) {
                throw new Error('RUNTIME_CONFIGURATION_FAILED');
            }
            use.packageState.lastFirstUseOutcome = 'CREATED';
            use.committed = true;
            scheduleLazyImportRepresent(use.packageState);
        } catch (error) {
            use.packageState.lastFirstUseOutcome = error?.message || 'CREATE_FAILED';
            restoreFirstUse(use);
            for (const binding of use.objectBindings || [use.objectBinding]) {
                use.packageState.objectBindings.delete(binding.objectId);
            }
            refreshNativeAdapterConfiguration();
        }
        use.packageState.active = false;
    };

    const functionCallerObject = (functionId) => functionCallerObjects(functionId)[0] || null;
    const functionCallerObjects = (functionId) => {
        const Entry = globalThis.Entry;
        const reached = new Set([String(functionId)]);
        const functions = Object.values(Entry.variableContainer.functions_ || {});
        for (let grew = true; grew;) {
            grew = false;
            for (const func of functions) {
                if (reached.has(String(func.id))) continue;
                if ([...reached].some((id) => func.content?.getBlockList?.(false, `func_${id}`)?.length)) {
                    reached.add(String(func.id));
                    grew = true;
                }
            }
        }
        return (Entry.container?.getAllObjects?.() || []).filter((object) =>
            [...reached].some((id) => object?.script?.getBlockList?.(false, `func_${id}`)?.length),
        );
    };

    const dropBindingObject = () => {
        const Entry = globalThis.Entry;
        const selected = Entry.playground?.object || null;
        const func = Entry.Func?.isEdit ? Entry.Func.targetFunc : null;
        const callers = func ? functionCallerObjects(func.id) : [];
        if (!callers.length) return selected;
        const chosen = callers.includes(selected) ? selected : callers[0];
        const menu = pluginMenu();
        const warned = menu && (menu.__entryRootWarnedCallerFunctions ||= new Set());
        if (callers.length > 1 && warned && !warned.has(String(func.id))) {
            warned.add(String(func.id));
            Entry.toast?.warning?.(
                'EntryRoot 플러그인',
                `이 함수는 오브젝트 ${callers.length}개가 부릅니다. 플러그인 블록은 '${chosen.name}' 몫으로 넣었으니 다른 오브젝트에서 부르면 '${chosen.name}'의 상태를 씁니다.`,
            );
        }
        return chosen;
    };

    const warnBrokenOwnerCalls = (object, blockIds = null) => {
        if (!object || (blockIds && !blockIds.length)) return;
        const menu = pluginMenu();
        if (!menu) return;
        const warned = (menu.__entryRootWarnedOwnerCalls ||= new Set());
        const key = `${object.id}:${(blockIds || ['?']).join(',')}`;
        if (warned.has(key)) return;
        warned.add(key);
        globalThis.Entry?.toast?.warning?.(
            'EntryRoot 플러그인',
            `'${object.name}' 오브젝트에 대상 번호가 깨진 플러그인 블록이 있어 그 블록은 건너뛰었습니다. 그 블록을 지우고 팔레트에서 다시 넣어 주세요.`,
        );
    };
    const unboundBlocks = (packageState) => {
        const Entry = globalThis.Entry;
        const adapterFunctions = new Set(
            (packageState.plan.nativeAdapters || []).map((adapter) => adapter.function),
        );
        const publicTypes = new Set(
            packageState.plan.functions
                .filter(
                    (model) =>
                        model.binding === 'object' &&
                        (model.visibility === 'public' || adapterFunctions.has(model.id)),
                )
                .map((model) => `func_${model.id}`),
        );
        const stale = (code) =>
            (code?.getBlockList?.(false) || []).filter(
                (block) =>
                    publicTypes.has(block.type) && !Entry.variableContainer.getFunction(block.type.slice(5)),
            );
        return [
            ...(Entry.container?.getAllObjects?.() || []).flatMap((object) =>
                stale(object.script).map((block) => ({ block, object })),
            ),
            ...Object.values(Entry.variableContainer.functions_ || {}).flatMap((func) =>
                stale(func.content).map((block) => ({ block, func })),
            ),
        ];
    };

    const healUnboundFunctionBlocks = async (
        packageState,
        blockOwners = new Map(),
        items = unboundBlocks(packageState),
        reinstall = false,
        record = (operation) => operation(),
    ) => {
        const Entry = globalThis.Entry;
        const isCurrent = artifactCompilerOwner?.watchProject?.() || (() => Entry === globalThis.Entry);
        const assigned = new Map();
        const orderBatch = reinstall ? { pending: false } : null;
        const pending = new Map();
        if (
            reinstall &&
            packageState.isObjectBound &&
            !serviceBindsEveryObject(packageState.plan.projectService)
        ) {
            for (const { object, block } of items) {
                if (!object) continue;
                if (!pending.has(object)) pending.set(object, new Set());
                pending.get(object).add(block.type);
            }
        }

        const sameTarget = (object, type, prior) => {
            if (!prior || Entry.variableContainer.getFunction(prior.type.slice(5)) !== prior.func)
                return false;
            if (!Number.isInteger(prior.owner)) return true;
            const maps = packageState.objectBindings.get(String(object.id))?.maps;
            const id = maps?.functionIds.get(type.slice(5));
            if (!id) return false;
            const aliases = savedAliases(packageState, maps, object, type.slice(5));
            const alias = aliases.get(id);
            if (
                alias?.id !== prior.func.id ||
                alias.owner !== prior.owner ||
                aliases.skippedOwnerCalls.length
            )
                return false;
            return !foreignOwnerAliases(object, new Map([[id, alias]])).length;
        };
        for (const { block: original, object: scriptObject, func } of items) {
            if (artifactCompilerOwner?.blockDragActive?.())
                await artifactCompilerOwner.waitForBlockDrop(isCurrent);
            if (!isCurrent()) return;

            const code = scriptObject?.script || func?.content;
            const block = code?.findById ? code.findById(original.id) : original;
            if (!block || block.type !== original.type) continue;
            const object =
                scriptObject ||
                Entry.container?.getObject?.(blockOwners.get(String(block.id))) ||
                functionCallerObject(func.id) ||
                Entry.playground?.object;
            if (!object || packageState.active) continue;

            const type = block.type;
            const prior = assigned.get(object)?.get(type);
            if (sameTarget(object, type, prior)) {
                bindPresentedCall(block, type, prior.type, prior.owner);
                if (block.type !== prior.type) throw new Error('REINSTALL_CALL_CHANGED');
                continue;
            }
            const group = pending.get(object);
            pending.delete(object);
            const bindings = await prepareFirstUseObjectBindings(packageState, object, block.type, group);

            if (artifactCompilerOwner?.blockDragActive?.())
                await artifactCompilerOwner.waitForBlockDrop(isCurrent);
            if (!isCurrent()) return;
            if (
                packageState.active ||
                block.type !== type ||
                (code?.findById && code.findById(block.id) !== block) ||
                (scriptObject?.script || func?.content) !== code ||
                (Entry.container?.getObject && Entry.container.getObject(object.id) !== object) ||
                (func && Entry.variableContainer?.getFunction?.(func.id) !== func) ||
                (!reinstall && Entry.stateManager?.redoStack_?.length)
            )
                continue;
            for (const binding of bindings) packageState.objectBindings.set(binding.objectId, binding);
            const use = prepareObjectFirstUse(packageState, block.type, block.type, bindings);
            if (use) record(() => finishObjectFirstUse({ ...use, healBlock: block, orderBatch }));
            if (
                !reinstall ||
                !use ||
                use.blockType !== block.type ||
                use.adapterOwnerApplied ||
                /^func_ers0g/.test(block.type) !== Number.isInteger(use.candidatePublicOwner) ||
                !['CREATED', 'EXISTING_PLACED'].includes(packageState.lastFirstUseOutcome)
            )
                continue;
            const target = Entry.variableContainer.getFunction(block.type.slice(5));
            if (!target) continue;
            if (!assigned.has(object)) assigned.set(object, new Map());
            assigned
                .get(object)
                .set(type, { type: block.type, func: target, owner: use.candidatePublicOwner });
            if (group?.size > 1) {
                const maps = bindings[0].maps;
                const aliases = savedAliases(packageState, maps, object);
                for (const other of group) {
                    if (type === other) continue;
                    const id = maps.functionIds.get(other.slice(5));
                    if (!id) continue;
                    const alias = aliases.get(id);
                    const func = Entry.variableContainer.getFunction(alias?.id || id);
                    if (func)
                        assigned.get(object).set(other, {
                            type: 'func_' + func.id,
                            func,
                            owner: alias?.owner,
                        });
                }
            }
        }
        if (orderBatch?.pending) candidateOrderFunctions();
        if (assigned.size && capture('presentation').status !== 'CAPTURED')
            throw new Error('REINSTALL_CAPTURE_FAILED');
    };

    // 다시 설치한 패키지의 기존 호출을 찾아 중복 생성을 피한다.
    const restoreReinstalledCalls = (states, details) => {
        const pending = new Set(details.flatMap((detail) => detail.packageCalls || []));
        if (!pending.size) return true;
        const { objects, functions } = projectBlockTypes();
        const calls = new Set([...objects, ...functions.map((item) => item.types)].flat());
        const container = globalThis.Entry.variableContainer;
        for (const state of states) {
            for (const model of state.plan.functions) {
                if (model.binding !== 'package' || !pending.has(model.id)) continue;
                const type = `func_${model.id}`;
                if (!calls.has(type)) return false;
                if (!container.getFunction(model.id)) {
                    const use = materializeFirstUse(state, type);
                    if (!use) return false;

                    if (!use.existing) state.active = false;
                    if (!container.getFunction(model.id)) return false;
                }
                pending.delete(model.id);
            }
        }
        return !pending.size;
    };

    const reinstallOldPackages = async (isCurrent = () => true, approved = null) => {
        const menu = globalThis.Entry?.getMainWS?.()?.getBlockMenu?.();
        const states = [...(menu?.__entryRootPendingPackages?.values?.() || [])];
        const context = {
            approved,
            plans: states.map((state) => ({
                packageId: state.plan.package.id,
                prefix: packagePrefix(state.plan),

                preparedModel:
                    approved &&
                    ((id) => {
                        const model = state.models?.find((item) => item.id === id);
                        const content = model && state.functions.get(id)?.content?.toJSON?.();
                        return content ? { ...model, content: JSON.stringify(content) } : null;
                    }),
                functions: state.plan.functions.map((model) => ({
                    id: model.id,
                    sourceId: model.sourceId,
                    visibility: model.visibility,
                    binding: model.binding,
                    inputs: model.inputs.map((input) => ({
                        id: input.id,
                        default: input.default?.value ?? '',
                    })),
                })),
            })),
        };

        const refreshProjectFunctions = async () => {
            if (!isCurrent()) return;
            const registry = globalThis.Entry?.variableContainer?.functions_;
            for (const state of states) {
                if (state.functionRegistry === registry) continue;
                if (state.active) throw new Error('ENTRY_PACKAGE_FIRST_USE_IN_PROGRESS');
                if (!state.borrowedFunctions && !state.objectBindings?.size && !unboundBlocks(state).length) {
                    state.functionRegistry = registry;
                    continue;
                }
                const fresh = await preparePackageState(state.sourcePlan || state.plan, null);
                if (!isCurrent()) return;
                if (
                    state.active ||
                    registry !== globalThis.Entry?.variableContainer?.functions_ ||
                    menu.__entryRootPendingPackages?.get(state.plan.package.admittedDigest) !== state
                ) {
                    throw new Error('ENTRY_PACKAGE_PROJECT_CHANGED');
                }
                Object.assign(state, fresh);
            }
        };
        const install = () =>
            artifactCompilerOwner?.reinstallLoaded?.(context, async (details) => {
                await refreshProjectFunctions();
                const owners = new Map(details.flatMap((detail) => detail.owners || []));
                for (const state of states) {
                    if (!isCurrent()) return false;
                    const items = unboundBlocks(state);
                    if (!items.length) continue;

                    if (refreshLazyPackagePlan(state) === 'FAILED') return false;

                    const migration = state.plan.hostServices?.length
                        ? migrateLegacyHostServices(state)
                        : 'NO_CHANGE';
                    if (migration === 'FAILED') return false;
                    await healUnboundFunctionBlocks(
                        state,
                        owners,
                        migration === 'MIGRATED' ? unboundBlocks(state) : items,
                        true,
                    );
                }
                return (
                    isCurrent() &&
                    states.every((state) => !unboundBlocks(state).length) &&
                    restoreReinstalledCalls(states, details)
                );
            });
        const resume = globalThis[Symbol.for('entryroot.name-choices/1')]?.deferRows?.();
        try {
            const changed = (await install()) === true;
            await refreshProjectFunctions();
            return changed;
        } finally {
            resume?.();
        }
    };

    const nativeAdapterCallerConflict = (project, plans) => {
        const configuration = nativeAdapterConfiguration(plans);
        if (!configuration) return null;
        const claims = new Map();
        for (const plan of configuration.nativePlans)
            for (const adapter of plan.nativeAdapters) {
                const items = claims.get(adapter.nativeType) || [];
                items.push(plan);
                claims.set(adapter.nativeType, items);
            }
        const affectedTypes = new Set(
            [...claims]
                .filter(([, items]) => items.length === 1 && items[0].objectState.length > 0)
                .map(([type]) => type),
        );
        if (!affectedTypes.size) return null;
        for (const model of project.functions) {
            if (logicalCadenceGeneratedFunction(configuration, model.id)) continue;
            let affected = false;
            walkData(JSON.parse(model.content), (node) => {
                affected ||= affectedTypes.has(node.type);
            });
            if (affected) return String(model.id);
        }
        return null;
    };

    return {
        reconnectUse,
        discardPreparedObjectUse,
        prepareObjectFirstUse,
        finishObjectFirstUse,
        functionCallerObjects,
        dropBindingObject,
        warnBrokenOwnerCalls,
        healUnboundFunctionBlocks,
        reinstallOldPackages,
    };
});
