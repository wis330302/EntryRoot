'use strict';

globalThis[Symbol.for('entryroot.block-data.editor/1')].define?.('owner-normalization', (bindings, link) => {
    const {
        artifactCompilerOwner,
        JSON,
        changePresentedFunctionType,
        pluginMenu,
        liveSavedForm,
        internalServiceObject,
        serviceMessageIdPattern,
        OBJECT_OWNER_REBIND_COMMAND,
        PROJECT_SERVICE_ADD_COMMAND,
        ensureOwnerRebindCommand,
        serviceBindsEveryObject,
        packagePrefix,
        refreshLazyPackagePlan,
        bindEveryObjectTargets,
    } = bindings;
    let restoreImportedCells, functionCallerObjects, healUnboundFunctionBlocks;
    link((ports) => {
        ({ restoreImportedCells, functionCallerObjects, healUnboundFunctionBlocks } = ports);
    });

    const FOUNDATION_FUNCTION_ID = /^ers0[0-9a-z]{20,}$/;
    const PLUGIN_BOUND_CALL = /^func_ers0(g?)([0-9a-f]{24})[0-9a-f]{24}([0-9a-z]{4})$/;
    const OWNER_NORMALIZE_DELAY = 120;
    const pendingPackageStates = () => [...(pluginMenu()?.__entryRootPendingPackages?.values?.() || [])];

    const objectCallKinds = (states) => {
        const publicTypes = new Map();
        for (const state of states) {
            const adapterFunctions = new Set(
                (state.plan.nativeAdapters || []).map((adapter) => adapter.function),
            );
            for (const model of state.plan.functions) {
                if (
                    model.binding !== 'object' ||
                    !(model.visibility === 'public' || adapterFunctions.has(model.id))
                )
                    continue;
                publicTypes.set(`${packagePrefix(state.plan)}:${model.id.slice(-4)}`, `func_${model.id}`);
            }
        }
        return { publicTypes, publicSet: new Set(publicTypes.values()) };
    };
    const publicTypeOf = (type, kinds) => {
        if (kinds.publicSet.has(type)) return type;
        const bound = PLUGIN_BOUND_CALL.exec(type);
        return bound ? kinds.publicTypes.get(`${bound[2]}:${bound[3]}`) || null : null;
    };
    const liteBlock = (item, replace = null) => {
        const Entry = globalThis.Entry;
        const swapped = replace?.(item);
        if (swapped) return swapped;
        return {
            type: item.type,
            params: (item.params || []).map((param) =>
                param instanceof Entry.Block ? liteBlock(param, replace) : param,
            ),
            statements: (item.statements || []).map((thread) => liteThread(thread, replace)),
        };
    };
    const liteThread = (item, replace = null) => {
        const Entry = globalThis.Entry;
        const data = item?._data || [];
        const blocks = [];
        for (let index = 0; index < data.length; index += 1)
            if (data[index] instanceof Entry.Block) blocks.push(liteBlock(data[index], replace));
        return blocks;
    };
    const liteThreads = (code) => (code?.getThreads?.() || []).map((thread) => liteThread(thread));

    const invariantContext = () => {
        const Entry = globalThis.Entry;
        const container = Entry.variableContainer;
        return {
            functions: Object.values(container.functions_ || {}).map((func) => {
                let tree;
                return {
                    id: String(func.id),
                    localVariables: func.localVariables || [],
                    get content() {
                        return (tree ??= liteThreads(func.content));
                    },
                };
            }),

            variables: [...(container.variables_ || []), ...(container.lists_ || [])]
                .map((item) => ({ id: String(item.id_), object: item.object_ || null }))
                .concat(
                    (Entry.DataTable?.tables || []).map((table) => ({ id: String(table.id), object: null })),
                ),
            messages: (container.messages_ || []).map((item) => ({ id: String(item.id) })),
        };
    };
    const OWNER_FAULTS = new Set(['foreign-state', 'missing-state', 'binding-ambiguous', 'owner-unknown']);
    const ownerFault = (violation, kinds) =>
        OWNER_FAULTS.has(violation.kind) ||
        (violation.kind === 'missing-function' &&
            (FOUNDATION_FUNCTION_ID.test(String(violation.function)) ||
                kinds.publicSet.has(`func_${violation.function}`)));

    const serviceThreadShape = (blocks, kinds) => {
        const [hat, ...body] = blocks;
        if (!body.length) return false;
        const signal =
            hat?.type === 'when_message_cast' && serviceMessageIdPattern.test(String(hat.params?.[1] || ''));
        if (!signal && hat?.type !== 'when_clone_start') return false;
        return body.every(
            (block) =>
                /^func_ers0/.test(String(block?.type || '')) &&
                (signal || !publicTypeOf(String(block.type), kinds)),
        );
    };

    const ownerFaultsIn = (checker, context, objectId, code, kinds, withServices) => {
        const Entry = globalThis.Entry;
        const nested = (item) =>
            publicTypeOf(String(item.type || ''), kinds)
                ? { type: 'text', params: ['0'], statements: [] }
                : null;
        const wrong = (script) =>
            checker
                .checkInvariants({ ...context, objects: [{ id: objectId, script }] })
                .violations.some((violation) => ownerFault(violation, kinds));
        const calls = [];
        const services = [];
        for (const thread of code?.getThreads?.() || []) {
            const lite = liteThread(thread);
            if (serviceThreadShape(lite, kinds)) {
                if (withServices && wrong([lite])) services.push(thread);
                continue;
            }
            for (const block of thread.getBlockList?.(false) || []) {
                if (!(block instanceof Entry.Block) || !publicTypeOf(String(block.type || ''), kinds))
                    continue;
                const call = {
                    type: block.type,
                    params: (block.params || []).map((param) =>
                        param instanceof Entry.Block ? liteBlock(param, nested) : param,
                    ),
                    statements: [],
                };
                if (wrong([[call]])) calls.push(block);
            }
        }
        return { calls, services };
    };
    const ownerNormalizer = {
        timer: null,
        running: false,
        objects: new Set(),
        functions: new Set(),
        added: new Set(),
        listened: new WeakSet(),
        codeFunctions: new WeakMap(),
        warnedShared: false,
        failed: new Set(),
        last: null,
        runs: 0,
        pendingCells: [],
        applying: false,
        paletteDrops: new WeakSet(),
        firstEdit: null,
        settledTop: null,
    };

    const reconcileAfterPlacement = () => {
        const isCurrent = artifactCompilerOwner?.watchProject?.();
        setTimeout(() => {
            if (isCurrent && !isCurrent()) return;
            void artifactCompilerOwner?.reconcileMaterialized?.({ afterPlacement: true });
        }, 0);
    };

    const noteOwnerFirstEdit = () => {
        const manager = globalThis.Entry?.stateManager;
        if (ownerNormalizer.firstEdit || manager?.isRestoring?.()) return;
        const top = manager?.undoStack_?.[manager.undoStack_.length - 1] || null;
        if (top && top !== ownerNormalizer.settledTop) ownerNormalizer.firstEdit = top;
    };
    const settleOwnerHistory = () => {
        const stack = globalThis.Entry?.stateManager?.undoStack_;
        ownerNormalizer.firstEdit = null;
        ownerNormalizer.settledTop = Array.isArray(stack) ? stack[stack.length - 1] || null : null;
    };
    const ownerNormalizerLoading = () => {
        const Entry = globalThis.Entry;
        return Entry?.isLoadProject === false || Entry?.stateManager?.isIgnoring?.() === true;
    };
    const scheduleOwnerNormalize = (delay = OWNER_NORMALIZE_DELAY) => {
        clearTimeout(ownerNormalizer.timer);
        ownerNormalizer.timer = setTimeout(() => {
            void normalizeObjectOwners();
        }, delay);
    };
    const markOwnerCode = (code) => {
        if (!code || ownerNormalizerLoading()) return;
        if (ownerNormalizer.applying) return;
        const functionId = ownerNormalizer.codeFunctions.get(code);
        if (functionId) ownerNormalizer.functions.add(functionId);
        else if (code.object?.id) ownerNormalizer.objects.add(String(code.object.id));
        else return;
        noteOwnerFirstEdit();
        scheduleOwnerNormalize();
    };
    const notePaletteDrop = (type) => {
        const workspace = globalThis.Entry?.getMainWS?.();
        const board = workspace?.selectedBoard || workspace?.board;
        const view = board?.dragBlock;
        const block = view?.block;
        if (!view?.dragInstance?.isNew || block?.type !== type || block.getCode?.() !== board.code) return;

        ownerNormalizer.paletteDrops.add(block);
        markOwnerCode(board.code);
    };
    const listenOwnerCodes = () => {
        const Entry = globalThis.Entry;
        const listen = (code, functionId) => {
            if (!code?.changeEvent?.attach || ownerNormalizer.listened.has(code)) return;
            ownerNormalizer.listened.add(code);
            if (functionId) ownerNormalizer.codeFunctions.set(code, functionId);
            code.changeEvent.attach(null, () => markOwnerCode(code));
        };
        for (const object of Entry?.container?.getAllObjects?.() || []) listen(object.script, null);
        for (const func of Object.values(Entry?.variableContainer?.functions_ || {})) {
            if (!FOUNDATION_FUNCTION_ID.test(String(func.id))) listen(func.content, String(func.id));
        }
    };
    const markOwnerObjectAdded = (objectId) => {
        if (!objectId || ownerNormalizerLoading()) return;
        ownerNormalizer.added.add(String(objectId));
        ownerNormalizer.objects.add(String(objectId));
        noteOwnerFirstEdit();
        scheduleOwnerNormalize();
    };

    const resetOwnerNormalizer = () => {
        clearTimeout(ownerNormalizer.timer);
        ownerNormalizer.paletteDrops = new WeakSet();
        ownerNormalizer.objects.clear();
        ownerNormalizer.functions.clear();
        ownerNormalizer.added.clear();
        ownerNormalizer.failed.clear();
        ownerNormalizer.pendingCells.length = 0;
        ownerNormalizer.warnedShared = false;
        settleOwnerHistory();
        listenOwnerCodes();
    };
    const onOwnerCodeChanged = () => {
        if (ownerNormalizerLoading()) return;
        const workspace = globalThis.Entry?.getMainWS?.();

        const fresh = [workspace?.board?.code, workspace?.overlayBoard?.code].filter(
            (code) => code && !ownerNormalizer.listened.has(code),
        );
        listenOwnerCodes();
        fresh.forEach(markOwnerCode);
    };

    const warnSharedFunction = (func, callers) => {
        if (ownerNormalizer.warnedShared) return;
        ownerNormalizer.warnedShared = true;
        globalThis.Entry?.toast?.warning?.(
            'EntryRoot 플러그인',
            `함수 '${func.block?.template || func.id}'를 오브젝트 ${callers.length}개가 부릅니다. 그 안 플러그인 블록은 한 오브젝트 몫으로 묶여 있어 다른 오브젝트에서 부르면 그 상태를 씁니다.`,
        );
    };
    const planOwnerFixes = (checker, context, kinds, dirtyObjects, dirtyFunctions) => {
        const Entry = globalThis.Entry;
        const menu = pluginMenu();
        const plans = [];
        const planned = new Set();
        const targets = new Map();
        const planFunction = (func, viaObject) => {
            const id = String(func.id);
            if (planned.has(id)) return;
            planned.add(id);
            const callers = functionCallerObjects(id);
            const shared = callers.length > 1;
            const selected = Entry.playground?.object;
            const object = shared
                ? callers.includes(selected)
                    ? selected
                    : viaObject || callers[0]
                : callers[0] || viaObject;
            if (!object) return;
            const faults = ownerFaultsIn(checker, context, String(object.id), func.content, kinds, false);
            if (shared) {
                const crashing = faults.calls.filter(
                    (block) => !Entry.variableContainer.getFunction(String(block.type).slice(5)),
                );
                if (crashing.length < faults.calls.length) warnSharedFunction(func, callers);
                faults.calls = crashing;
            }
            if (faults.calls.length)
                plans.push({ object, code: func.content, func, calls: faults.calls, services: [] });
        };
        for (const id of dirtyObjects) {
            const object = Entry.container.getObject(id);
            if (object && !internalServiceObject(menu, object)) targets.set(id, object);
        }
        for (const id of dirtyFunctions) {
            const func = Entry.variableContainer.getFunction(id);
            if (func) planFunction(func, null);
        }
        for (const [id, object] of targets) {
            const outcome = checker.checkInvariants({
                ...context,
                objects: [{ id, script: liteThreads(object.script) }],
            });
            const sites = new Set(
                outcome.violations
                    .filter((violation) => ownerFault(violation, kinds))
                    .map((violation) => String(violation.site || id)),
            );
            for (const site of sites) {
                if (site === id) {
                    const faults = ownerFaultsIn(checker, context, id, object.script, kinds, true);
                    if (faults.calls.length || faults.services.length)
                        plans.push({ object, code: object.script, func: null, ...faults });
                    continue;
                }
                const func = FOUNDATION_FUNCTION_ID.test(site)
                    ? null
                    : Entry.variableContainer.getFunction(site);
                if (func) planFunction(func, object);
            }
        }
        return { plans, objects: targets };
    };

    const prepareOwnerChanges = (plans, kinds) => {
        const Entry = globalThis.Entry;
        const touched = [];
        const destroy = plans.flatMap((plan) =>
            plan.services.map((thread) => ({
                objectId: String(plan.object.id),
                blockId: String(thread.getFirstBlock().id),
            })),
        );
        let serviceError = null;
        if (destroy.length) {
            try {
                if (!ensureOwnerRebindCommand()) throw new Error('OWNER_REBIND_COMMAND_UNAVAILABLE');
                Entry.do(OBJECT_OWNER_REBIND_COMMAND, { literals: [], destroy, create: [] });
            } catch (error) {
                serviceError = String(error?.message || error);
            }
        }
        for (const plan of plans) {
            for (const block of plan.calls) {
                const publicType = publicTypeOf(String(block.type), kinds);
                touched.push({
                    block,
                    plan,
                    type: block.type,
                    publicType,
                    params: (block.params || []).map((param) =>
                        param instanceof Entry.Block ? param.toJSON() : param,
                    ),
                });
                if (block.type === publicType) continue;

                const ownerParam = block.params?.[0];
                if (
                    PLUGIN_BOUND_CALL.exec(String(block.type))?.[1] &&
                    ownerParam instanceof Entry.Block &&
                    ['text', 'number'].includes(ownerParam.type)
                )
                    block.set({ params: block.params.slice(1) });
                changePresentedFunctionType(block, publicType);
            }
            if (plan.calls.length) plan.code?.changeEvent?.notify?.();
        }
        return { touched, destroy, serviceError };
    };
    const applyOwnerFixes = async (plans, states, kinds, added, drops, isCurrent, record) => {
        const Entry = globalThis.Entry;
        const prepared = record(() => prepareOwnerChanges(plans, kinds));
        const { touched, destroy } = prepared;
        const outcomes = [];
        for (const state of states) {
            if (!isCurrent()) return null;
            const own = new Set(objectCallKinds([state]).publicSet);
            const mine = touched.filter(
                (item) => own.has(item.publicType) && item.block.type === item.publicType,
            );
            if (!mine.length) continue;
            refreshLazyPackagePlan(state);
            const owners = new Map(
                mine
                    .filter((item) => item.plan.func)
                    .map((item) => [String(item.block.id), String(item.plan.object.id)]),
            );
            const items = mine.map((item) => ({
                block: item.block,
                object: item.plan.func ? null : item.plan.object,
                func: item.plan.func,
            }));
            try {
                await healUnboundFunctionBlocks(state, owners, items, false, record);
            } catch (error) {
                state.lastFirstUseOutcome = String(error?.message || error);
            }
            outcomes.push(state.lastFirstUseOutcome || null);
        }

        const rebindObjects = [...new Set([...destroy.map((item) => item.objectId), ...added])];
        for (const state of states) {
            if (!isCurrent()) return null;
            if (!rebindObjects.length || !serviceBindsEveryObject(state.plan?.projectService)) continue;
            try {
                await bindEveryObjectTargets(state, rebindObjects, record);
            } catch {}
        }

        if (artifactCompilerOwner?.blockDragActive?.())
            await artifactCompilerOwner.waitForBlockDrop(isCurrent);
        if (!isCurrent() || Entry.stateManager?.redoStack_?.length) return null;
        return record(() => finishOwnerChanges(prepared, outcomes, drops));
    };
    const finishOwnerChanges = ({ touched, destroy, serviceError }, outcomes, drops) => {
        const Entry = globalThis.Entry;
        const present = (item) => item.plan.code?.findById?.(String(item.block.id)) === item.block;
        const unbound = touched.filter(
            (item) => present(item) && !Entry.variableContainer.getFunction(String(item.block.type).slice(5)),
        );
        const missing = touched.filter((item) => !present(item)).length;
        const restored = unbound.filter((item) => item.type !== item.publicType);
        for (const item of restored) {
            try {
                item.block.set({ params: item.params });
                changePresentedFunctionType(item.block, item.type);
                item.plan.code?.changeEvent?.notify?.();
            } catch {}
        }

        const fresh = unbound.filter((item) => item.type === item.publicType);
        const workspace = Entry.getMainWS?.();
        const board = workspace?.selectedBoard || workspace?.board;
        let removed = 0;
        for (const item of fresh) {
            if (
                !drops.has(item.block) ||
                item.block.type !== item.type ||
                !board?.code ||
                item.plan.code !== board.code ||
                !present(item)
            )
                continue;
            try {
                Entry.do('destroyBlock', item.block);
                removed += 1;
            } catch {}
        }
        if (fresh.length) {
            const reason =
                outcomes.find(
                    (outcome) => outcome && !['CREATED', 'EXISTING_PLACED', 'PREPARED'].includes(outcome),
                ) || 'FIRST_USE_PREPARE_FAILED';
            Entry.toast?.warning?.('EntryRoot 플러그인', `플러그인 블록을 꺼내지 못했습니다 (${reason}).`);
        }
        if (outcomes.includes('CREATED')) reconcileAfterPlacement();
        return {
            touched: touched.length,
            restored: restored.length,
            unplaced: fresh.length,
            removed,
            missing,
            dropped: destroy.length,
            serviceError,
            outcomes,
        };
    };

    const regroupOwnerHistory = (stack, historyLength, firstEdit = null) => {
        const generated = stack.slice(historyLength);
        if (!generated.length) return;

        const first = firstEdit ? stack.indexOf(firstEdit) : -1;
        let start = first >= 0 && first < historyLength ? first : historyLength - 1;
        while (start > 0 && stack[start].isPass === true) start -= 1;
        const unit = stack.slice(start, historyLength);
        const types = globalThis.Entry?.STATIC?.COMMAND_TYPES;

        const palette =
            types?.addThreadFromBlockMenu != null &&
            unit.some((state) => state.message === types.addThreadFromBlockMenu);
        const edits = generated.filter(
            (state) =>
                state.message === OBJECT_OWNER_REBIND_COMMAND ||
                state.message === types?.destroyBlock ||
                (palette && state.message === PROJECT_SERVICE_ADD_COMMAND),
        );
        const ordered = [...generated.filter((state) => !edits.includes(state)), ...unit, ...edits];
        ordered.forEach((state, index) => {
            state.isPass = index > 0;
        });
        stack.splice(start, stack.length - start, ...ordered);
    };

    const ownerHistoryBatch = (stack, firstEdit) => {
        const before = stack?.slice() || [];
        const created = new Set();
        const record = (operation) => {
            const from = stack?.length;
            ownerNormalizer.applying = true;
            try {
                return operation();
            } finally {
                ownerNormalizer.applying = false;
                for (let i = from; i < stack?.length; i++) created.add(stack[i]);
            }
        };
        const regroup = () => {
            if (
                !before.length ||
                !created.size ||
                globalThis.Entry.stateManager?.undoStack_ !== stack ||
                !before.every((state, index) => stack[index] === state)
            )
                return;
            const pending = stack.slice(before.length);
            const own = pending.filter((state) => created.has(state));
            if (!own.length) return;
            const grouped = before.concat(own);
            regroupOwnerHistory(grouped, before.length, firstEdit);
            grouped.forEach((state, index) => {
                stack[index] = state;
            });
            let at = grouped.length;
            for (const state of pending) if (!created.has(state)) stack[at++] = state;
        };
        return { record, regroup };
    };
    const normalizeObjectOwners = async () => {
        const Entry = globalThis.Entry;
        if (artifactCompilerOwner?.blockDragActive?.()) {
            scheduleOwnerNormalize();
            return;
        }
        const checker = globalThis[Symbol.for('entryroot.block-data.state-invariants/1')];
        const states = pendingPackageStates();

        if (!checker || !states.length || liveSavedForm()) {
            ownerNormalizer.objects.clear();
            ownerNormalizer.functions.clear();
            ownerNormalizer.added.clear();
            return;
        }
        if (
            ownerNormalizer.running ||
            ownerNormalizerLoading() ||
            (Entry.engine?.state && Entry.engine.state !== 'stop') ||
            states.some((state) => state.active)
        ) {
            scheduleOwnerNormalize(300);
            return;
        }

        if (Entry.stateManager?.redoStack_?.length) return;
        const take = (set) => {
            const items = [...set];
            set.clear();
            return items;
        };
        const dirtyObjects = take(ownerNormalizer.objects);
        const dirtyFunctions = take(ownerNormalizer.functions);
        const added = take(ownerNormalizer.added);
        const drops = ownerNormalizer.paletteDrops;
        ownerNormalizer.paletteDrops = new WeakSet();
        const isCurrent = artifactCompilerOwner?.watchProject?.() || (() => Entry === globalThis.Entry);
        const firstEdit = ownerNormalizer.firstEdit;
        if (!dirtyObjects.length && !dirtyFunctions.length) {
            settleOwnerHistory();
            return;
        }
        ownerNormalizer.running = true;
        const started = performance.now();
        try {
            listenOwnerCodes();
            const kinds = objectCallKinds(states);
            const { plans, objects } = planOwnerFixes(
                checker,
                invariantContext(),
                kinds,
                dirtyObjects,
                dirtyFunctions,
            );
            const checkMs = performance.now() - started;
            const everyObject = states.some((state) => serviceBindsEveryObject(state.plan?.projectService));
            if (!plans.length && !(added.length && everyObject)) {
                ownerNormalizer.last = {
                    checkMs,
                    ms: performance.now() - started,
                    objects: objects.size,
                    plans: 0,
                };
                return;
            }
            const batch = ownerHistoryBatch(Entry.stateManager?.undoStack_, firstEdit);
            settleOwnerHistory();
            const cells = ownerNormalizer.pendingCells.splice(0);
            const applied = await applyOwnerFixes(
                plans,
                states,
                kinds,
                added,
                drops,
                isCurrent,
                batch.record,
            );
            if (!applied || !isCurrent()) return;
            try {
                batch.record(() => restoreImportedCells(cells));
            } catch {}
            batch.regroup();
            const context = invariantContext();
            const remaining = [...new Set(plans.map((plan) => plan.object))].flatMap((object) =>
                checker
                    .checkInvariants({
                        ...context,
                        objects: [{ id: String(object.id), script: liteThreads(object.script) }],
                    })
                    .violations.filter(
                        (violation) =>
                            ownerFault(violation, kinds) &&
                            String(violation.site || object.id) === String(object.id),
                    )
                    .map((violation) => ({ ...violation, objectName: object.name })),
            );
            ownerNormalizer.last = {
                checkMs,
                ms: performance.now() - started,
                objects: objects.size,
                plans: plans.length,
                ...applied,
                remaining: remaining.slice(0, 3),
                remainingCount: remaining.length,
            };
            const key = JSON.stringify(remaining.map(({ objectName, ...violation }) => violation));
            if (remaining.length && !ownerNormalizer.failed.has(key)) {
                ownerNormalizer.failed.add(key);
                Entry.toast?.alert?.(
                    'EntryRoot 플러그인',
                    `'${remaining[0].objectName}'의 플러그인 블록을 이 오브젝트에 연결하지 못했습니다. 그 블록을 지우고 팔레트에서 다시 넣어 주세요.`,
                );
            }
        } catch (error) {
            ownerNormalizer.last = {
                error: String(error?.message || error),
                ms: performance.now() - started,
            };
        } finally {
            if (isCurrent() && !ownerNormalizer.objects.size && !ownerNormalizer.functions.size)
                settleOwnerHistory();
            ownerNormalizer.running = false;
            ownerNormalizer.runs += 1;
        }
    };
    const ensureOwnerNormalizer = (Entry) => {
        const event = Entry?.codeChangedEvent;
        if (!event?.attach || event.__entryRootOwnerNormalizer === true) return;
        event.attach(null, onOwnerCodeChanged);
        Object.defineProperty(event, '__entryRootOwnerNormalizer', { value: true });
        listenOwnerCodes();
        Object.defineProperty(globalThis, Symbol.for('entryroot.owner-normalizer/1'), {
            value: Object.freeze({
                facts: () => ({
                    last: ownerNormalizer.last,
                    runs: ownerNormalizer.runs,
                    failed: ownerNormalizer.failed.size,
                    pending: ownerNormalizer.objects.size + ownerNormalizer.functions.size,
                    running: ownerNormalizer.running,
                }),
            }),
            configurable: true,
        });
    };

    return {
        FOUNDATION_FUNCTION_ID,
        PLUGIN_BOUND_CALL,
        pendingPackageStates,
        objectCallKinds,
        invariantContext,
        serviceThreadShape,
        ownerNormalizer,
        markOwnerObjectAdded,
        resetOwnerNormalizer,
        ensureOwnerNormalizer,
        notePaletteDrop,
        reconcileAfterPlacement,
    };
});
