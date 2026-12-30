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
    const nativeStateReaders = (container) => {
        const prototype = container && Object.getPrototypeOf(container);
        for (const [name, hash] of Object.entries(STATE_LOOKUP_SOURCES)) {
            if (
                !prototype ||
                Object.prototype.hasOwnProperty.call(container, name) ||
                container[name] !== prototype[name] ||
                typeof container[name] !== 'function' ||
                lookupSourceHash(container[name]) !== hash
            )
                return false;
        }
        return Array.isArray(container.variables_) && Array.isArray(container.lists_);
    };
    const stateLookup = (container) => {
        if (!nativeStateReaders(container)) return null;
        return { variables: firstById(container.variables_), lists: firstById(container.lists_) };
    };

    const findState = (rows, id) => {
        for (let i = 0, end = rows.length; i < end; i += 1) {
            const item = rows[i];
            if (item?.id_ === id) return item;
        }
    };
    const beginStateReads = (container) => {
        if (!nativeStateReaders(container) || !Object.isExtensible(container)) return null;
        const variable = container.getVariable,
            list = container.getList;
        function getVariable(id, entity = {}) {
            if (this !== container || typeof id !== 'string' || !Array.isArray(this.variables_)) {
                return Reflect.apply(variable, this, arguments);
            }
            const item = findState(this.variables_, id);
            if (!entity.isClone || !item.object_) return item;
            const local = entity.variables;
            return Array.isArray(local) ? findState(local, id) : Reflect.apply(variable, this, arguments);
        }
        function getList(id, entity = {}) {
            if (this !== container || typeof id !== 'string' || !Array.isArray(this.lists_)) {
                return Reflect.apply(list, this, arguments);
            }
            const { isClone, lists } = entity;
            const item = findState(this.lists_, id);
            if (!isClone || !item.object_) return item;
            return Array.isArray(lists) ? findState(lists, id) : Reflect.apply(list, this, arguments);
        }
        Object.defineProperties(container, {
            getVariable: { value: getVariable, configurable: true, writable: true },
            getList: { value: getList, configurable: true, writable: true },
        });
        return () => {
            if (container.getVariable === getVariable) delete container.getVariable;
            if (container.getList === getList) delete container.getList;
        };
    };
    const knownReader = (fn, hash) => typeof fn === 'function' && lookupSourceHash(fn) === hash;

    const messageMiss = (Entry, raise) => {
        const events = Entry.Code?.prototype?.getEventMap;
        const pointer = Entry.Block?.prototype?.pointer;
        const threadPointer = Entry.Thread?.prototype?.pointer;
        if (
            !knownReader(raise?.__entryRootSignalSource || raise, '3324971d') ||
            !knownReader(events, '22f90d03') ||
            !knownReader(pointer, '8d100e1') ||
            !knownReader(threadPointer, '79ee98c5')
        )
            return null;
        return (code, value) => {
            if (typeof value !== 'string' || code.getEventMap !== events) return false;
            const hats = events.call(code, 'when_message_cast');
            if (!Array.isArray(hats)) return false;
            for (let i = 0; i < hats.length; i += 1) {
                const hat = hats[i];
                if (
                    hat?.pointer !== pointer ||
                    hat.thread?.pointer !== threadPointer ||
                    !Array.isArray(hat.params) ||
                    hat.params.indexOf(value) !== -1
                )
                    return false;
            }
            return true;
        };
    };

    const INPUT_READERS = {
        get_variable: '61c77cef',
        get_func_variable: '4bd982ef',
        value_of_index_from_list: '67e9eba6',
        boolean_basic_operator: 'eb2e96a7',
        boolean_and_or: '1e1ae9d',
        calc_basic: 'fbfe7af4',
        calc_operation: '3732257d',
        quotient_and_mod: 'a7cd254c',
    };
    const beginInputReads = (Entry, project) => {
        const Scope = Entry.Scope,
            Block = Entry.Block;
        const proto = Scope?.prototype;
        const text = Entry.block?.text,
            number = Entry.block?.number;
        const getParams = proto?.getParams,
            run = proto?.run,
            field = proto?.getField;
        const index = proto?._getParamIndex,
            filter = proto?.filterReservedKeywords;
        const schema = Block?.prototype?.getSchema;
        if (
            !knownReader(getParams, '46b5ad9b') ||
            !knownReader(run, '288ba83b') ||
            !knownReader(field, 'b0e38c3') ||
            !knownReader(index, 'e0edab50') ||
            !knownReader(filter, 'e6d5fad4') ||
            !knownReader(schema, 'f2f12a00') ||
            !knownReader(text?.func, 'cf4c7b3e') ||
            !knownReader(number?.func, '7c3ecbf3') ||
            !knownReader(Scope, 'a6de58e3') ||
            !knownReader(proto.getValue, '8f9b403b') ||
            !knownReader(proto.getValues, '23261051') ||
            !knownReader(proto.getNumberValue, '4c267d10') ||
            !Object.getOwnPropertyDescriptor(proto, 'getParams')?.writable
        )
            return null;
        const readers = new Map([
            [text, text.func],
            [number, number.func],
        ]);
        for (const [key, hash] of Object.entries(INPUT_READERS)) {
            const kind = Entry.block[key];
            if (knownReader(kind?.func, hash)) readers.set(kind, kind.func);
        }

        const models = new WeakSet();
        const nativeKey = (block, key) => {
            const prop = Object.getOwnPropertyDescriptor(block, key);
            return prop?.configurable === false && knownReader(prop.get, '4c034c4a');
        };
        const model = (block) => {
            if (models.has(block)) return block.data;
            if (block.getSchema !== schema || !nativeKey(block, 'params') || !nativeKey(block, 'type'))
                return block;
            models.add(block);
            return block.data;
        };
        const plain = (array) =>
            Array.isArray(array) && array.constructor === Array && array.map === Array.prototype.map;
        class InputScope extends Scope {
            constructor(block, data, kind, executor) {
                super(null, executor);
                this.block = block;
                this.type = data.type;
                this._schema = kind;
            }
            getField(key) {
                return this.filterReservedKeywords(this.block.data.params[this._schema.paramsKeyMap[key]]);
            }
            getValue(key) {
                return this.values[this._schema.paramsKeyMap[key]];
            }
        }
        const inputs = (scope, params) => {
            const length = params.length;
            const values = new Array(length);
            for (let i = 0; i < length; i += 1) {
                if (!(i in params)) continue;
                const param = params[i];
                if (!(param instanceof Block)) {
                    values[i] = scope.filterReservedKeywords(param);
                    continue;
                }
                const kind = param._schema,
                    fn = kind?.func;
                const data = model(param);
                if (
                    data !== param &&
                    param.getSchema === schema &&
                    fn &&
                    readers.get(kind) === fn &&
                    Entry.block[data.type] === kind &&
                    plain(data.params)
                ) {
                    const fields = data.params;
                    if (kind === text || kind === number) {
                        const raw = fields.length === 1 ? fields[0] : undefined;
                        if (
                            (kind === text ? kind.paramsKeyMap?.NAME : kind.paramsKeyMap?.NUM) === 0 &&
                            (typeof raw === 'string' || typeof raw === 'number')
                        ) {
                            values[i] = filter.call(scope, raw);
                            continue;
                        }
                    } else {
                        const child = new InputScope(param, data, kind, scope.executor);
                        const args = inputs(child, fields);
                        if (kind.func === fn && !args.some(isPromise)) {
                            child.values = args;
                            values[i] = fn.call(child, scope.entity, child);
                        } else {
                            const next = new Scope(param, scope.executor);
                            next.getParams = function () {
                                delete this.getParams;
                                return args;
                            };
                            values[i] = run.call(next, scope.entity, true);
                        }
                        continue;
                    }
                }
                values[i] = new Entry.Scope(param, scope.executor).run(scope.entity, true);
            }
            return values;
        };
        const isPromise = (value) => value instanceof Promise;
        function readInputs() {
            if (
                !project.has(this.executor?.code) ||
                !(this.block instanceof Block) ||
                Scope !== Entry.Scope ||
                Block !== Entry.Block ||
                proto.run !== run ||
                proto.getField !== field ||
                proto._getParamIndex !== index ||
                proto.filterReservedKeywords !== filter ||
                proto.getParams !== readInputs
            ) {
                return Reflect.apply(getParams, this, arguments);
            }
            const params = model(this.block).params;
            return plain(params) ? inputs(this, params) : Reflect.apply(getParams, this, arguments);
        }
        proto.getParams = readInputs;
        return () => {
            if (proto.getParams === readInputs) proto.getParams = getParams;
        };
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
        beginStateReads,
        beginInputReads,
        messageMiss,
        internalMessageModel,
        internalServiceObject,
        hiddenObject,
        hasGeneratedModels,
        internalServiceThreadKey,
        markInternalServiceThread,
        markedServiceThreadIsActive,
    };
});
