'use strict';

globalThis[Symbol.for('entryroot.block-data.editor/1')].define?.('project-ownership', (bindings, link) => {
    const { nativeAdapterDispatcherIdPattern, pluginFunctionType } = bindings;
    let serviceObjectIdPattern,
        serviceMessageIdPattern,
        sharedStateIdPattern,
        stateIdPattern,
        saveTextSourceHash,
        logicalCadenceInternalFunctionModel,
        serviceMessageIds,
        hostMessageBelongsTo,
        legacyProjectSampleHostService,
        HOST_CLOCK_NOMINAL,
        HOST_CLOCK_KNOWN,
        hostServiceObjectMatches,
        serviceLeadObjectMatches,
        serviceObjectMatches;
    link((ports) => {
        ({
            serviceObjectIdPattern,
            serviceMessageIdPattern,
            sharedStateIdPattern,
            stateIdPattern,
            saveTextSourceHash,
            logicalCadenceInternalFunctionModel,
            serviceMessageIds,
            hostMessageBelongsTo,
            legacyProjectSampleHostService,
            HOST_CLOCK_NOMINAL,
            HOST_CLOCK_KNOWN,
            hostServiceObjectMatches,
            serviceLeadObjectMatches,
            serviceObjectMatches,
        } = ports);
    });

    const modelId = (value) => String(value?.id ?? value?.id_ ?? '');
    const pluginMenu = () => globalThis.Entry?.getMainWS?.()?.getBlockMenu?.();
    const currentPresentationPlans = (menu) =>
        [...(menu?.__entryRootPendingPackages?.values?.() || [])]
            .map((state) => state?.plan)
            .filter(Boolean)
            .concat(menu?.__entryRootPresentationArchivePlans || []);
    const nativeAdapterDispatcherOwnedByPlans = (menu, value) => {
        const match = String(value || '').match(nativeAdapterDispatcherIdPattern);
        return Boolean(
            match &&
            currentPresentationPlans(menu).some(
                (plan) => plan.package.admittedDigest.slice(0, 24) === match[1],
            ),
        );
    };

    const visibleFrame = () => globalThis[Symbol.for('entryroot.block-data.visible-frame/1')];
    const visibleFrameObject = (value) => visibleFrame()?.isLiveDrawer?.(value) === true;
    const visibleFrameFunctionType = (blockType) =>
        visibleFrame()?.isLiveFrameFunction?.({ id: String(blockType || '').replace(/^func_/, '') }) === true;

    const savedIdentityOwner = () => globalThis[Symbol.for('entryroot.block-data.saved-identity/1')];
    let liveSavedFormCache;
    const storedInfo = () => {
        try {
            const data = globalThis.Entry?.variableContainer?.getList?.('erinfo')?.array_?.[0]?.data;
            if (typeof data === 'string' && /^\{"v":[123][,}]/.test(data)) return data;
        } catch {}
        return null;
    };
    const liveSavedFormInfo = () => {
        if (liveSavedFormCache !== undefined) return liveSavedFormCache;
        liveSavedFormCache = savedIdentityOwner()?.editorSavedForm?.() ? storedInfo() : null;
        Promise.resolve().then(() => {
            liveSavedFormCache = undefined;
        });
        return liveSavedFormCache;
    };
    const liveSavedForm = () => liveSavedFormInfo() !== null;

    let savedFormTargets = { data: null, map: new Map() };
    // 편집기에서 표시하는 호출과 실제 저장 함수가 가리키는 대상을 구분한다.
    const savedFormCallTargets = () => {
        const data = liveSavedFormInfo();
        if (!data) return new Map();
        if (savedFormTargets.data !== data) {
            let map = new Map();
            try {
                map = savedIdentityOwner().callTargetsOf(data);
            } catch {}
            savedFormTargets = { data, map };
        }
        return savedFormTargets.map;
    };
    const SAVED_FORM_LISTS = new Set(['erstate', 'erinfo', 'erret']);

    const SAVED_FORM_FUNCTION = /^er[ei][0-9a-z]{3,}$/;

    const savedFormInternalFunction = (id) =>
        (SAVED_FORM_FUNCTION.test(id) && storedInfo() !== null) ||
        (liveSavedForm() && savedFormCallTargets().has(id));
    const specializedWorker = /^ers0g[0-9a-f]{48}[0-9a-z]{4}o[0-9]+$/;
    const boundState = /^ers0r[0-9a-f]{48}[0-9a-z]{4}$/;
    const internalFunctionModel = (menu, value) => {
        const id = modelId(value);
        const blockType = `func_${id}`;
        const flowOwner = globalThis[Symbol.for('entryroot.flow-choices/1')];
        return (
            pluginFunctionType.test(blockType) ||
            specializedWorker.test(id) ||
            savedFormInternalFunction(id) ||
            visibleFrameFunctionType(blockType) ||
            nativeAdapterDispatcherOwnedByPlans(menu, id) ||
            logicalCadenceInternalFunctionModel(menu, value) ||
            flowOwner?.isInternalFunction?.(id) === true
        );
    };

    const statePatterns = new Map();
    const statePattern = (digest) => {
        let pattern = statePatterns.get(digest);
        if (!pattern) {
            pattern = new RegExp(`^ers0r${digest}[0-9a-f]{24}([0-9a-z]{4})$`);
            statePatterns.set(digest, pattern);
        }
        return pattern;
    };

    const walkStateSources = (plans, emit) => {
        if (!emit(plans.length)) return false;
        for (const plan of plans) {
            if (
                !emit(plan.package.admittedDigest) ||
                !emit(plan.sharedState.length) ||
                !emit(plan.dependencyState.length) ||
                !emit(plan.objectState.length)
            )
                return false;
            for (const item of plan.sharedState) if (!emit(item.entryId)) return false;
            for (const item of plan.objectState) if (!emit(item.entryId)) return false;
            for (const item of plan.dependencyState) {
                if (!emit(item.entryId) || !emit(item.objectBinding?.ownerDigest)) return false;
            }
        }
        return true;
    };
    const INDEX_PREFIX = /^[0-9a-f]{24}$/;

    const buildStateIndex = (plans) => {
        const entryIds = new Set();
        const suffixes = new Map();
        const addSuffix = (digest, entryId) => {
            if (typeof digest !== 'string' || typeof entryId !== 'string') return false;
            const prefix = digest.slice(0, 24);
            if (!INDEX_PREFIX.test(prefix)) return false;
            if (!suffixes.has(prefix)) suffixes.set(prefix, new Set());
            suffixes.get(prefix).add(entryId.slice(-4));
            return true;
        };
        for (const plan of plans) {
            for (const item of plan.sharedState) entryIds.add(item.entryId);
            for (const item of plan.objectState)
                if (!addSuffix(plan.package.admittedDigest, item.entryId)) return null;
            for (const item of plan.dependencyState) {
                entryIds.add(item.entryId);
                const owner = item.objectBinding?.ownerDigest;
                if (owner && !addSuffix(owner, item.entryId)) return null;
            }
        }
        return { entryIds, suffixes };
    };
    let lastStateIndex = null;
    const checkedStateIndexes = new WeakMap();

    const stateIndexOf = (plans) => {
        if (checkedStateIndexes.has(plans)) return checkedStateIndexes.get(plans);
        const last = lastStateIndex;
        let at = 0;
        if (
            !last ||
            !walkStateSources(plans, (item) => last.sources[at++] === item) ||
            at !== last.sources.length
        ) {
            const sources = [];
            walkStateSources(plans, (item) => {
                sources.push(item);
                return true;
            });
            lastStateIndex = { sources, index: buildStateIndex(plans) };
        }
        checkedStateIndexes.set(plans, lastStateIndex.index);
        return lastStateIndex.index;
    };

    const internalStateModel = (menu, value, plans) => {
        if (menu?.__entryRootPendingInternalStateModels?.has(value) === true) return true;
        const id = modelId(value);
        if (!id) return false;
        if (sharedStateIdPattern.test(id) || stateIdPattern.test(id) || boundState.test(id)) return true;
        if (SAVED_FORM_LISTS.has(id) && storedInfo() !== null) return true;
        if (value?.object_ && id === 'erh' + value.object_ && storedInfo() !== null) return true;
        const flowOwner = globalThis[Symbol.for('entryroot.flow-choices/1')];
        if (flowOwner?.isInternalState?.(id) === true) return true;
        const current = plans || currentPresentationPlans(menu);
        const index = stateIndexOf(current);
        if (index) {
            if (index.entryIds.has(id)) return true;
            if (!id.startsWith('ers0r')) return false;
            const prefix = id.slice(5, 29);
            const suffixes = index.suffixes.get(prefix);
            const match = suffixes && id.match(statePattern(prefix));
            return Boolean(match) && suffixes.has(match[1]);
        }
        return current.some((plan) => {
            if (
                plan.sharedState.some((item) => item.entryId === id) ||
                plan.dependencyState.some((item) => item.entryId === id)
            )
                return true;
            const prefix = plan.package.admittedDigest.slice(0, 24);
            const match = id.match(statePattern(prefix));
            if (match && plan.objectState.some((item) => item.entryId.slice(-4) === match[1])) return true;
            return plan.dependencyState.some((item) => {
                const owner = item.objectBinding?.ownerDigest;
                if (!owner) return false;
                const dependencyMatch = id.match(statePattern(owner.slice(0, 24)));
                return dependencyMatch && item.entryId.slice(-4) === dependencyMatch[1];
            });
        });
    };

    const STATE_LOOKUP_SOURCES = { getVariable: '417ebb6', getList: '917f3752' };
    const firstByIdTables = new WeakMap();

    const firstById = (items) => {
        const last = firstByIdTables.get(items);
        if (last && last.items.length === items.length) {
            let at = 0;
            while (at < items.length && items[at] === last.items[at] && items[at]?.id_ === last.ids[at])
                at += 1;
            if (at === items.length) return last.found;
        }
        const found = new Map();
        const ids = [];
        for (const item of items) {
            ids.push(item?.id_);
            if (item == null) continue;
            if (!found.has(item.id_)) found.set(item.id_, item);
        }
        firstByIdTables.set(items, { items: items.slice(), ids, found });
        return found;
    };

    const lookupSourceHashes = new WeakMap();
    const lookupSourceHash = (fn) => {
        if (!lookupSourceHashes.has(fn)) lookupSourceHashes.set(fn, saveTextSourceHash(fn));
        return lookupSourceHashes.get(fn);
    };
    const stateLookup = (container) => {
        const prototype = container && Object.getPrototypeOf(container);
        for (const [name, hash] of Object.entries(STATE_LOOKUP_SOURCES)) {
            if (
                !prototype ||
                Object.prototype.hasOwnProperty.call(container, name) ||
                container[name] !== prototype[name] ||
                typeof container[name] !== 'function' ||
                lookupSourceHash(container[name]) !== hash
            )
                return null;
        }
        if (!Array.isArray(container.variables_) || !Array.isArray(container.lists_)) return null;
        return { variables: firstById(container.variables_), lists: firstById(container.lists_) };
    };
    const internalMessageModel = (menu, value) => {
        const id = modelId(value);
        if (serviceMessageIdPattern.test(id)) return true;
        return Boolean(
            id &&
            currentPresentationPlans(menu).some(
                (plan) =>
                    (plan.projectService && serviceMessageIds(plan.projectService).includes(id)) ||
                    plan.hostServices.some((service) => hostMessageBelongsTo(id, service)),
            ),
        );
    };
    const internalServiceObject = (menu, value, plans) =>
        visibleFrameObject(value) ||
        (plans || currentPresentationPlans(menu)).some(
            (plan) =>
                (plan.projectService &&
                    (serviceObjectMatches(value, plan) || serviceLeadObjectMatches(value, plan))) ||
                plan.hostServices.some(
                    (service) =>
                        HOST_CLOCK_KNOWN.some((variant) =>
                            hostServiceObjectMatches(value, service, null, variant),
                        ) ||
                        (legacyProjectSampleHostService(plan, service) &&
                            hostServiceObjectMatches(
                                value,
                                service,
                                plan.projectService.sampleMessageId,
                                HOST_CLOCK_NOMINAL,
                            )),
                ),
        );
    const hiddenObject = (menu, value, plans) =>
        serviceObjectIdPattern.test(modelId(value)) || internalServiceObject(menu, value, plans);
    const hasGeneratedModels = (source) => {
        const entry = globalThis.Entry;
        const container = entry?.variableContainer;
        if (!container) return false;
        const menu = pluginMenu();
        const plans = currentPresentationPlans(menu);
        if (source) {
            const contains = (items, test) =>
                Array.isArray(items) && items.some((item) => test(menu, item, plans));
            return (
                contains(source.functions, internalFunctionModel) ||
                contains(source.objects, hiddenObject) ||
                contains(source.messages, internalMessageModel) ||
                contains(source.variables, internalStateModel) ||
                contains(source.tables, internalStateModel)
            );
        }
        return (
            Object.values(container.functions_ || {}).some((item) => internalFunctionModel(menu, item)) ||
            (entry.container?.getAllObjects?.() || []).some((item) => hiddenObject(menu, item, plans)) ||
            (container.messages_ || []).some((item) => internalMessageModel(menu, item)) ||
            [container.lists_, container.variables_, entry.DataTable?.tables].some((items) =>
                items?.some((item) => internalStateModel(menu, item, plans)),
            )
        );
    };
    const internalServiceThreadKey = (thread) =>
        typeof thread?.__entryRootInternalServiceThread === 'string'
            ? thread.__entryRootInternalServiceThread
            : '';
    const markInternalServiceThread = (thread, serviceKey) => {
        if (!thread || typeof serviceKey !== 'string' || !serviceKey) return false;
        Object.defineProperty(thread, '__entryRootInternalServiceThread', {
            configurable: true,
            writable: true,
            value: serviceKey,
        });
        return true;
    };
    const markedServiceThreadIsActive = (menu, thread) => {
        const serviceKey = internalServiceThreadKey(thread);
        if (!serviceKey) return false;
        return [...(menu?.__entryRootPendingPackages?.values?.() || [])].some(
            (state) => state?.plan?.projectService?.sampleMessageId === serviceKey,
        );
    };

    return {
        modelId,
        pluginMenu,
        currentPresentationPlans,
        nativeAdapterDispatcherOwnedByPlans,
        visibleFrameFunctionType,
        savedIdentityOwner,
        liveSavedForm,
        savedFormCallTargets,
        internalFunctionModel,
        internalStateModel,
        stateLookup,
        internalMessageModel,
        internalServiceObject,
        hiddenObject,
        hasGeneratedModels,
        internalServiceThreadKey,
        markInternalServiceThread,
        markedServiceThreadIsActive,
    };
});
