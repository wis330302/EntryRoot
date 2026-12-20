'use strict';

globalThis[Symbol.for('entryroot.block-data.editor/1')].define?.('function-editing', (bindings, link) => {
    const {
        request,
        JSON,
        jsonClone,
        pluginFunctionType,
        syncBlockViewAppearance,
        pluginMenu,
        currentPresentationPlans,
        nativeAdapterDispatcherOwnedByPlans,
        visibleFrameFunctionType,
        savedIdentityOwner,
        liveSavedForm,
        restorePluginFunctionFacade,
        applyPluginFunctionFacade,
        resolvePluginFunctionFacade,
        suppressPluginFunctionEditEvent,
        reconcilePluginFunctionEditEvents,
        schedule,
    } = bindings;
    let ownedFunctionId, dropBindingObject, presentCategories;
    link((ports) => {
        ({ ownedFunctionId, dropBindingObject, presentCategories } = ports);
    });

    const SAVE_TEXT_SOURCES = '22b15490,6b00823a,abbe0f61,15a35d4b,86d424c8,34f8387';

    const SAVE_TEXT_PICK = ['x', 'y', 'movable', 'deletable', 'emphasized', 'readOnly'];
    const SAVE_TEXT_MARK = Object.freeze({
        array: Symbol('array'),
        object: Symbol('object'),
        block: Symbol('block'),
        thread: Symbol('thread'),
        end: Symbol('end'),
    });
    const saveTextSourceHash = (fn) => {
        const text = Function.prototype.toString.call(fn).replace(/(?<![\w$."'])[A-Za-z_$](?![\w$])/g, '_');
        let hash = 0x811c9dc5;
        for (let i = 0; i < text.length; i += 1)
            hash = Math.imul(hash ^ text.charCodeAt(i), 0x01000193) >>> 0;
        return hash.toString(16);
    };

    const walkSaveTextInputs = (code, emit, pinned) => {
        const { Block, Thread, Comment } = globalThis.Entry;
        const blockJSON = Block.prototype.toJSON;
        const isRawJSON = JSON.isRawJSON;
        const value = (item) => {
            if (item === null || (typeof item !== 'object' && typeof item !== 'function')) {
                return typeof item !== 'symbol' && typeof item !== 'bigint' && emit(item);
            }
            if (item instanceof Block) return emit(SAVE_TEXT_MARK.block) && block(item);

            if (item.toJSON !== undefined || (isRawJSON && isRawJSON(item))) return false;
            const prototype = typeof item === 'object' ? Object.getPrototypeOf(item) : undefined;
            if (Array.isArray(item)) {
                if (prototype !== Array.prototype || !emit(SAVE_TEXT_MARK.array) || !emit(item.length))
                    return false;
                for (let i = 0; i < item.length; i += 1) if (!value(item[i])) return false;
                return true;
            }
            if ((prototype !== Object.prototype && prototype !== null) || !emit(SAVE_TEXT_MARK.object))
                return false;
            for (const key of Object.keys(item)) {
                const descriptor = Object.getOwnPropertyDescriptor(item, key);
                if (!descriptor || !('value' in descriptor) || !emit(key) || !value(descriptor.value))
                    return false;
            }
            return emit(SAVE_TEXT_MARK.end);
        };
        const thread = (item) => {
            const data =
                item instanceof Thread &&
                Object.getPrototypeOf(item) === pinned.threadPrototype &&
                item.toJSON === pinned.threadJSON
                    ? item._data
                    : null;
            if (
                !data ||
                typeof data.length !== 'number' ||
                !emit(SAVE_TEXT_MARK.thread) ||
                !emit(data.length)
            )
                return false;
            for (let i = 0; i < data.length; i += 1) {
                const element = data[i];
                if (element instanceof Block) {
                    if (!block(element)) return false;
                } else if (element instanceof Comment || !emit(SAVE_TEXT_MARK.end)) return false;
            }
            return true;
        };
        const block = (item) => {
            const data = item.data;
            if (
                Object.getPrototypeOf(item) !== pinned.blockPrototype ||
                item.toJSON !== blockJSON ||
                item._comment ||
                item._toJSON !== pinned.modelJSON ||
                !data ||
                typeof data !== 'object'
            )
                return false;
            for (const key in data) {
                if (key === 'view' || key === 'thread' || key === 'events') continue;
                const field = data[key];
                if (!emit(key)) return false;
                if (key !== 'statements') {
                    if (!value(field)) return false;
                    continue;
                }
                if (!Array.isArray(field) || !emit(SAVE_TEXT_MARK.array) || !emit(field.length)) return false;
                for (const statement of field) if (!thread(statement)) return false;
            }
            const backup = item._backupParams;
            if (!emit(SAVE_TEXT_MARK.end) || !emit(Boolean(backup))) return false;
            if (backup && (!Array.isArray(backup) || !value(backup))) return false;
            return emit(SAVE_TEXT_MARK.end);
        };
        const threads = code.getThreads();
        if (!emit(threads.length)) return false;
        for (const item of threads) if (!thread(item)) return false;
        return true;
    };
    const sameSaveTextEnvironment = (left, right) =>
        left.length === right.length && left.every((item, index) => item === right[index]);
    const savedFunctionText = new WeakMap();
    let reusableSaveTextCodes = null;
    let saveTextWarmup = null;
    let saveTextWarmupTimer = null;

    const saveTextPointerDown = () =>
        globalThis[Symbol.for('entryroot.artifact-compiler/1')]?.isPointerHeld?.() === true;

    const scheduleSaveTextWarmup = () => {
        if (!saveTextWarmup || saveTextWarmupTimer !== null || typeof requestIdleCallback !== 'function')
            return;
        let queue = null;
        const step = (deadline) => {
            saveTextWarmupTimer = null;
            if (saveTextPointerDown() || !globalThis.Entry?.engine?.isState?.('stop')) {
                saveTextWarmupTimer = requestIdleCallback(step, { timeout: 2000 });
                return;
            }
            queue ??= saveTextWarmup.pending();
            let done = 0;
            while (queue.length && (done === 0 || deadline.timeRemaining() > 4)) {
                saveTextWarmup.record(queue.shift());
                done += 1;
            }
            if (queue.length) saveTextWarmupTimer = requestIdleCallback(step, { timeout: 2000 });
        };
        saveTextWarmupTimer = requestIdleCallback(step, { timeout: 2000 });
    };
    // 활성 편집 대상이 아닌 내부 함수의 직렬화 결과만 재사용한다.
    const ensureHiddenFunctionSaveText = () => {
        const Entry = globalThis.Entry;
        const container = Entry?.variableContainer;
        const containerPrototype = container && Object.getPrototypeOf(container);
        const codePrototype = Entry?.Code?.prototype;
        const exportFunctions = containerPrototype?.getFunctionJSON;
        const codeStringify = codePrototype?.stringify;
        if (typeof exportFunctions !== 'function' || typeof codeStringify !== 'function') return false;
        if (
            exportFunctions.__entryRootHiddenSaveText === true &&
            codeStringify.__entryRootHiddenSaveText === true
        )
            return true;
        if (
            exportFunctions.__entryRootHiddenSaveText === true ||
            codeStringify.__entryRootHiddenSaveText === true
        )
            return false;
        const codeJSON = codePrototype.toJSON;
        const threadJSON = Entry.Thread?.prototype?.toJSON;
        const blockJSON = Entry.Block?.prototype?.toJSON;
        const sources = [
            codeStringify,
            codeJSON,
            threadJSON,
            blockJSON?.__entryRootOriginal || blockJSON,
            Entry.Model?.generateSchema,
            Entry.Model?._toJSON,
        ];
        if (
            sources.some((fn) => typeof fn !== 'function') ||
            sources.map(saveTextSourceHash).join() !== SAVE_TEXT_SOURCES
        )
            return false;

        let pickVerdict = null;
        const pickReady = (functions) => {
            if (pickVerdict !== null) return pickVerdict;
            let sample = null;
            for (const func of Object.values(functions || {})) {
                const first = func?.content?.getBlockList?.(false)?.[0];
                if (first instanceof Entry.Block) {
                    sample = first;
                    break;
                }
            }
            if (!sample) return false;
            pickVerdict = SAVE_TEXT_PICK.every((key) => {
                const descriptor = Object.getOwnPropertyDescriptor(sample, key);
                return (
                    descriptor &&
                    typeof descriptor.get === 'function' &&
                    !descriptor.set &&
                    !descriptor.configurable &&
                    key in sample.data
                );
            });
            return pickVerdict;
        };
        const pinned = Object.freeze({
            blockPrototype: Entry.Block.prototype,
            threadPrototype: Entry.Thread.prototype,
            threadJSON,
            modelJSON: Entry.Model._toJSON,
        });
        const blockOriginal = blockJSON?.__entryRootOriginal || blockJSON;
        const generateSchema = Entry.Model.generateSchema;
        const getThreads = codePrototype.getThreads;

        const unchanged = () =>
            globalThis.Entry === Entry &&
            codePrototype.toJSON === codeJSON &&
            codePrototype.getThreads === getThreads &&
            Entry.Thread.prototype.toJSON === threadJSON &&
            Entry.Model._toJSON === pinned.modelJSON &&
            Entry.Model.generateSchema === generateSchema &&
            Object.prototype.toJSON === undefined &&
            Array.prototype.toJSON === undefined &&
            (Entry.Block.prototype.toJSON === blockOriginal ||
                Entry.Block.prototype.toJSON?.__entryRootOriginal === blockOriginal);

        const environment = () => [
            JSON.stringify,
            globalThis._?.omit,
            globalThis._?.pick,
            Entry.Block.prototype.toJSON,
        ];

        const hiddenContents = (functions) => {
            const menu = pluginMenu();
            if (!menu?.__entryRootFacadeByBlockType?.size || !unchanged() || !pickReady(functions))
                return null;
            const contents = [];
            for (const func of Object.values(functions || {})) {
                const type = `func_${func?.id}`;
                if (
                    func?.content &&
                    !func.blockMenuBlock &&
                    pluginFunctionType.test(type) &&
                    !resolvePluginFunctionFacade(menu, type)
                )
                    contents.push(func.content);
            }
            return contents;
        };
        const reusable = (code) =>
            Object.getPrototypeOf(code) === codePrototype &&
            code.toJSON === codeJSON &&
            code.getThreads === getThreads;

        const savedTextFor = (code, args) => {
            const current = environment();
            let inputs = null;
            try {
                const saved = savedFunctionText.get(code);
                if (saved && sameSaveTextEnvironment(saved.environment, current)) {
                    const before = saved.inputs;
                    let index = 0;
                    const same = walkSaveTextInputs(code, (item) => before[index++] === item, pinned);
                    if (same && index === before.length) return saved.text;
                }
                const record = [];
                if (
                    walkSaveTextInputs(
                        code,
                        (item) => {
                            record.push(item);
                            return true;
                        },
                        pinned,
                    )
                )
                    inputs = record;
            } catch {
                inputs = null;
            }
            if (!inputs) {
                savedFunctionText.delete(code);
                return Reflect.apply(codeStringify, code, args);
            }
            const text = Reflect.apply(codeStringify, code, args);
            savedFunctionText.set(code, { inputs, text, environment: current });
            return text;
        };
        const wrappedExport = function getFunctionJSON(...args) {
            const previous = reusableSaveTextCodes;
            const contents = hiddenContents(this.functions_);
            reusableSaveTextCodes = contents ? new Set(contents) : null;
            try {
                return Reflect.apply(exportFunctions, this, args);
            } finally {
                reusableSaveTextCodes = previous;
            }
        };
        const wrappedStringify = function stringify(...args) {
            if (args.length || !reusableSaveTextCodes?.has(this) || !reusable(this)) {
                return Reflect.apply(codeStringify, this, args);
            }
            return savedTextFor(this, args);
        };

        saveTextWarmup = {
            pending: () =>
                (hiddenContents(globalThis.Entry?.variableContainer?.functions_) || []).filter(
                    (code) => reusable(code) && !savedFunctionText.has(code),
                ),
            record: (code) => {
                if (unchanged() && reusable(code) && !savedFunctionText.has(code)) savedTextFor(code, []);
            },
        };
        for (const [wrapped, original] of [
            [wrappedExport, exportFunctions],
            [wrappedStringify, codeStringify],
        ]) {
            Object.defineProperties(wrapped, {
                __entryRootHiddenSaveText: { value: true },
                __entryRootOriginal: { value: original },
            });
        }
        containerPrototype.getFunctionJSON = wrappedExport;
        codePrototype.stringify = wrappedStringify;
        return true;
    };
    const ensurePluginFunctionEditBoundary = () => {
        const Entry = globalThis.Entry;
        const commandType = Entry?.STATIC?.COMMAND_TYPES?.funcEditStart;
        const prototype = Entry?.Commander?.prototype;
        if (
            typeof Entry?.do !== 'function' ||
            typeof prototype?.do !== 'function' ||
            commandType === undefined
        )
            return false;
        const guard = (current) => {
            if (current.__entryRootPluginFunctionEditBoundary === true) return current;
            const wrapped = function (type, ...args) {
                const normalized = typeof type === 'string' ? Entry.STATIC.COMMAND_TYPES[type] : type;
                const functionId = String(args[0] || '').replace(/^func_/, '');
                if (
                    normalized === commandType &&
                    resolvePluginFunctionFacade(pluginMenu(), `func_${functionId}`)
                ) {
                    return { value: undefined, isPass() {} };
                }
                return Reflect.apply(current, this, [type, ...args]);
            };
            Object.defineProperties(wrapped, {
                __entryRootPluginFunctionEditBoundary: { value: true },
                __entryRootOriginal: { value: current },
            });
            return wrapped;
        };
        prototype.do = guard(prototype.do);
        Entry.do = guard(Entry.do);
        return (
            prototype.do.__entryRootPluginFunctionEditBoundary === true &&
            Entry.do.__entryRootPluginFunctionEditBoundary === true
        );
    };

    const SAVED_FORM_SAFE_COMMANDS = [
        'scrollBoard',
        'selectBlockMenu',
        'selectObject',
        'containerSelectObject',
        'toggleRun',
        'toggleStop',
        'playgroundChangeViewMode',
        'playgroundClickAddPictureCancel',
        'playgroundClickAddSoundCancel',
        'playgroundClickAddTableCancel',
        'variableContainerSelectFilter',
        'sceneSelect',
        'objectEditButtonClick',
        'funcEditEnd',
    ];
    let savedFormExpansion = null;
    // 압축된 호출을 편집 가능한 형태로 복원한 다음 수정 사항을 반영한다.
    const expandSavedFormForEdit = () => {
        if (savedFormExpansion) return savedFormExpansion;
        const Entry = globalThis.Entry;
        const compiler = globalThis[Symbol.for('entryroot.artifact-compiler/1')];
        const owner = savedIdentityOwner();
        if (!owner?.requestExpand || typeof compiler?.reconcileLoaded !== 'function')
            return Promise.resolve(null);
        Entry?.toast?.warning?.(
            'EntryRoot 플러그인',
            '편집에 필요한 블록을 복원하고 있습니다. 복원이 끝나면 다시 시도해 주세요.',
        );
        owner.requestExpand();
        savedFormExpansion = Promise.resolve()
            .then(() => compiler.reconcileLoaded())
            .then(async (reloaded) => {
                if (reloaded !== true) {
                    Entry?.toast?.alert?.(
                        'EntryRoot 플러그인',
                        '편집할 블록을 복원하지 못했습니다. 저장하지 말고 작품을 다시 열어 주세요.',
                    );
                    return reloaded;
                }

                try {
                    await schedule(() => presentCategories(request.packages, request.archives));
                } catch {}
                return reloaded;
            })
            .finally(() => {
                savedFormExpansion = null;
            });
        return savedFormExpansion;
    };
    const ensureSavedFormEditBoundary = () => {
        const Entry = globalThis.Entry;
        const prototype = Entry?.Commander?.prototype;
        if (typeof Entry?.do !== 'function' || typeof prototype?.do !== 'function') return false;
        const safe = new Set(
            SAVED_FORM_SAFE_COMMANDS.map((name) => Entry.STATIC?.COMMAND_TYPES?.[name]).filter(
                (type) => type !== undefined,
            ),
        );
        const guard = (current) => {
            for (let at = current; at; at = at.__entryRootOriginal)
                if (at.__entryRootSavedFormEditBoundary === true) return current;
            const wrapped = function (type, ...args) {
                const normalized = typeof type === 'string' ? Entry.STATIC.COMMAND_TYPES[type] : type;
                if (!safe.has(normalized) && liveSavedForm()) {
                    void expandSavedFormForEdit();
                    return { value: undefined, isPass() {} };
                }
                return Reflect.apply(current, this, [type, ...args]);
            };
            Object.defineProperties(wrapped, {
                __entryRootSavedFormEditBoundary: { value: true },
                __entryRootOriginal: { value: current },
            });
            return wrapped;
        };
        prototype.do = guard(prototype.do);
        Entry.do = guard(Entry.do);
        const guarded = (fn) => {
            for (let at = fn; at; at = at.__entryRootOriginal)
                if (at.__entryRootSavedFormEditBoundary === true) return true;
            return false;
        };
        return guarded(prototype.do) && guarded(Entry.do);
    };
    const ensureCallInputBoundary = () => {
        const Entry = globalThis.Entry;
        if (typeof Entry?.do !== 'function') return false;
        let current = Entry.do;
        while (current) {
            if (current.__entryRootCallInputBoundary === true) return true;
            current = current.__entryRootOriginal;
        }
        const original = Entry.do;
        const wrapped = function (type, datum, ...rest) {
            const command = typeof type === 'string' ? Entry.STATIC.COMMAND_TYPES[type] : type;
            const rules =
                command === Entry.STATIC.COMMAND_TYPES.addThreadFromBlockMenu &&
                Array.isArray(datum) &&
                datum.length === 1
                    ? Entry.getMainWS?.()?.getBlockMenu?.()?.__entryRootInputBindingRules?.get(datum[0]?.type)
                    : null;
            if (!rules?.length) return Reflect.apply(original, this, [type, datum, ...rest]);
            const selected = Entry.container?.selectedObject;
            if (!selected || Entry.playground?.object !== selected || !Entry.engine?.isState?.('stop')) {
                return Reflect.apply(original, this, [type, datum, ...rest]);
            }

            if ((dropBindingObject() || selected) !== selected)
                return Reflect.apply(original, this, [type, datum, ...rest]);
            const object = selected;
            let bound = null;
            for (const rule of rules) {
                const param = datum[0]?.params?.[rule.palettePosition];

                if (param?.type !== 'text' || param.params?.[0] !== '') continue;
                const resolver = globalThis[Symbol.for('entryroot.foundation-call-input-resolvers/1')]?.get?.(
                    rule.resolver,
                );
                let listId;
                try {
                    listId = resolver?.({
                        owner: rule.owner,
                        collection: rule.collection,
                        objectId: object.id,
                    });
                } catch {
                    Entry.toast?.warning?.(
                        'EntryRoot 플러그인',
                        '작성 데이터가 둘 이상이거나 선택 대상이 바뀌어 블록 입력을 연결하지 않았습니다.',
                    );
                    continue;
                }
                if (!listId) continue;
                if (!bound) bound = jsonClone(datum);
                const choice = resolver.bindingDefault?.(rule, rule.palettePosition, bound[0].params);
                if (choice) bound[0].params[choice.position] = choice.after;
                bound[0].params[rule.palettePosition] = {
                    id: Entry.generateHash(),
                    type: 'value_of_index_from_list',
                    params: [
                        null,
                        listId,
                        null,
                        {
                            id: Entry.generateHash(),
                            type: 'number',
                            params: [String(rule.index)],
                            statements: [],
                        },
                        null,
                    ],
                    statements: [],
                };
            }
            return Reflect.apply(original, this, [type, bound || datum, ...rest]);
        };
        Object.defineProperties(wrapped, {
            __entryRootCallInputBoundary: { value: true },
            __entryRootOriginal: { value: original },
        });
        Entry.do = wrapped;
        return true;
    };
    const projectExistingPluginFunctionViews = (objects) => {
        const Entry = globalThis.Entry;
        const menu = globalThis.Entry?.getMainWS?.()?.getBlockMenu?.();
        let projected = 0;
        for (const object of objects || []) {
            for (const block of object?.script?.getBlockList?.(false) || []) {
                const blockType = String(block?.type || '');
                if (!pluginFunctionType.test(blockType)) continue;
                const config = resolvePluginFunctionFacade(menu, blockType);
                const schema = Entry?.block?.[blockType];
                if (config) applyPluginFunctionFacade(blockType, config);
                else if (schema?.__entryRootNativeFacade) {
                    restoreNativeFunctionCategory(blockType);
                }
                if (!block?.view || !Entry?.block?.[blockType]) continue;
                block._schema = Entry.block[blockType];
                if (config) suppressPluginFunctionEditEvent(block);

                for (const [index, param] of (block._schema.params || []).entries()) {
                    if (!['object', 'choice', 'name'].includes(param?.entryRootInputWidget)) continue;
                    const inputCarrier = block.params?.[index];
                    if (param.entryRootInputWidget === 'name' && inputCarrier?.type !== 'text') continue;
                    if (inputCarrier instanceof Entry.Block && inputCarrier.view) {
                        inputCarrier.destroyView();
                    }
                }
                block.view.changeType(blockType);
                if (!syncBlockViewAppearance(block)) {
                    throw new Error('PRESENTATION_BLOCK_VIEW_APPEARANCE_UNAVAILABLE');
                }
                projected += 1;
            }
        }
        return projected;
    };
    const bindPluginFunctionCategory = (blockType, preferredCategory) => {
        const Entry = globalThis.Entry;
        const menu = Entry?.getMainWS?.()?.getBlockMenu?.();
        const schema = Entry?.block?.[blockType];
        if (!menu || !schema || !pluginFunctionType.test(blockType)) return false;
        const category =
            preferredCategory ||
            resolvePluginFunctionFacade(menu, blockType)?.category ||
            menu._categoryData?.find(
                (item) =>
                    String(item?.category || '').startsWith('erplugin_') && item.blocks?.includes(blockType),
            )?.category ||
            'entryroot_plugin_unavailable';
        schema.isFor = [`category_${category}`];
        return true;
    };
    const isPresentedPluginFunction = (menu, blockType) =>
        Boolean(
            menu?.__entryRootBoundBlockTypes?.has(blockType) ||
            menu?.__entryRootBoundFunctionIds?.has(blockType.slice(5)) ||
            menu?.__entryRootPackageFunctionIds?.has(blockType.slice(5)) ||
            menu?.__entryRootDesiredBlockTypes?.has(blockType) ||
            resolvePluginFunctionFacade(menu, blockType) ||
            menu?._categoryData?.some(
                (item) =>
                    String(item?.category || '').startsWith('erplugin_') && item.blocks?.includes(blockType),
            ) ||
            nativeAdapterDispatcherOwnedByPlans(menu, blockType.slice(5)) ||
            currentPresentationPlans(menu).some((plan) => ownedFunctionId(plan, blockType.slice(5))),
        );
    const restoreNativeFunctionCategory = (blockType) => {
        const schema = globalThis.Entry?.block?.[blockType];
        if (!schema || !pluginFunctionType.test(blockType)) return false;
        restorePluginFunctionFacade(blockType);
        delete schema.isFor;
        return true;
    };

    const PRESENTED_FUNCTION_PREFIXES = Symbol.for('entryroot.presented-function-prefixes/1');
    const DEFERRED_PALETTE_FUNCTIONS = Symbol.for('entryroot.deferred-palette-functions/1');
    const expectedPresentedFunction = (blockType) => {
        const prefixes = globalThis[PRESENTED_FUNCTION_PREFIXES];
        if (!(prefixes instanceof Set) || !prefixes.size) return false;
        const id = blockType.slice(5);
        for (const prefix of prefixes) {
            if (
                id.startsWith(`ers0${prefix}`) ||
                id.startsWith(`ers0g${prefix}`) ||
                id.startsWith(`ers0d${prefix}`) ||
                id.startsWith(`er_s0_${prefix}_`)
            )
                return true;
        }
        return false;
    };

    const deferredPalette = (menu, blockType) =>
        !(menu?.__entryRootPendingPackages instanceof Map) && expectedPresentedFunction(blockType);
    const restoreDeferredPaletteFunctions = () => {
        const pending = globalThis[DEFERRED_PALETTE_FUNCTIONS];
        if (!pending) return;
        pending.timer = null;

        if (
            Date.now() < pending.deadline &&
            [...document.querySelectorAll('[class*="modal_progress__"]')].some(
                (element) => element.getClientRects().length,
            )
        ) {
            pending.timer = setTimeout(restoreDeferredPaletteFunctions, 3000);
            return;
        }
        const Entry = globalThis.Entry;
        const register = Entry?.Func?.registerFunction?.__entryRootOriginalRegisterFunction;
        const menu = Entry?.getMainWS?.()?.getBlockMenu?.();
        let changed = false;
        for (const func of [...pending.functions]) {
            pending.functions.delete(func);
            const id = String(func?.id || '');
            if (
                typeof register !== 'function' ||
                Entry?.variableContainer?.functions_?.[id] !== func ||
                func.blockMenuBlock ||
                isPresentedPluginFunction(menu, `func_${id}`)
            )
                continue;
            try {
                Reflect.apply(register, Entry.Func, [func]);
                changed = true;
            } catch {}
        }
        if (changed && menu?.lastSelector === 'func' && typeof menu.align === 'function') menu.align();
    };
    const deferPaletteFunction = (func) => {
        if (!globalThis[DEFERRED_PALETTE_FUNCTIONS]) {
            globalThis[DEFERRED_PALETTE_FUNCTIONS] = { functions: new Set(), timer: null, deadline: 0 };
        }
        const pending = globalThis[DEFERRED_PALETTE_FUNCTIONS];
        pending.functions.add(func);
        if (pending.timer === null) {
            pending.deadline = Date.now() + 120000;
            pending.timer = setTimeout(restoreDeferredPaletteFunctions, 20000);
        }
    };
    const ensurePluginFunctionPaletteBoundary = () => {
        const Entry = globalThis.Entry;
        const current = Entry?.Func?.registerFunction;
        const menu = Entry?.getMainWS?.()?.getBlockMenu?.();
        if (typeof current !== 'function' || !menu?.code?.getThreadsByCategory) return false;
        if (
            current.__entryRootPluginPaletteBoundary === true &&
            typeof current.__entryRootOriginalRegisterFunction !== 'function'
        )
            return false;
        if (current.__entryRootPluginPaletteBoundary !== true) {
            const guarded = function (func, ...args) {
                const blockType = `func_${String(func?.id || '')}`;
                if (visibleFrameFunctionType(blockType)) {
                    func.blockMenuBlock = null;
                    return undefined;
                }
                const activeMenu = Entry?.getMainWS?.()?.getBlockMenu?.();
                const presented =
                    pluginFunctionType.test(blockType) && isPresentedPluginFunction(activeMenu, blockType);
                if (pluginFunctionType.test(blockType) && !presented) {
                    restoreNativeFunctionCategory(blockType);
                    if (func && typeof func === 'object' && deferredPalette(activeMenu, blockType)) {
                        func.blockMenuBlock = null;
                        deferPaletteFunction(func);
                        return undefined;
                    }
                }
                if (!presented) return Reflect.apply(current, this, [func, ...args]);
                const config = resolvePluginFunctionFacade(activeMenu, blockType);
                if (config && !applyPluginFunctionFacade(blockType, config)) {
                    return Reflect.apply(current, this, [func, ...args]);
                }

                func.blockMenuBlock = null;
                bindPluginFunctionCategory(blockType);
                reconcilePluginFunctionEditEvents(activeMenu, blockType);
                return undefined;
            };
            Object.defineProperty(guarded, '__entryRootPluginPaletteBoundary', {
                value: true,
            });
            Object.defineProperty(guarded, '__entryRootOriginalRegisterFunction', {
                value: current,
            });
            Entry.Func.registerFunction = guarded;
        }

        const currentEndEdit = Entry.Func.endEdit;
        if (typeof currentEndEdit !== 'function') return false;
        if (currentEndEdit.__entryRootPluginParamsCleanup !== true) {
            const guardedEndEdit = function (message, ...args) {
                const blockType = `func_${String(this?.targetFunc?.id || '')}`;
                const activeMenu = Entry?.getMainWS?.()?.getBlockMenu?.();
                const previousSchema = Entry?.block?.[blockType];
                const previousCleanup =
                    message === 'cancelEdit' &&
                    pluginFunctionType.test(blockType) &&
                    isPresentedPluginFunction(activeMenu, blockType)
                        ? previousSchema?.destroyParamsBackupEvent
                        : null;
                const result = Reflect.apply(currentEndEdit, this, [message, ...args]);
                if (
                    previousCleanup &&
                    previousSchema !== Entry?.block?.[blockType] &&
                    typeof previousCleanup.notify === 'function'
                ) {
                    previousCleanup.notify();
                }
                return result;
            };
            Object.defineProperty(guardedEndEdit, '__entryRootPluginParamsCleanup', {
                value: true,
            });
            Entry.Func.endEdit = guardedEndEdit;
        }

        const originalRegister = Entry.Func.registerFunction.__entryRootOriginalRegisterFunction;
        if (typeof originalRegister !== 'function') return false;
        const functions = Entry.variableContainer?.functions_ || {};
        const functionByType = new Map(
            Object.values(functions).map((func) => [`func_${String(func?.id || '')}`, func]),
        );

        let changed = false;
        const survivingNativeThreads = new Map();
        for (const thread of [...(menu.code.getThreadsByCategory('func') || [])]) {
            const block = thread.getFirstBlock?.();
            const blockType = String(block?.type || '');
            if (!functionByType.has(blockType) && !pluginFunctionType.test(blockType)) continue;
            const remove =
                (pluginFunctionType.test(blockType) && isPresentedPluginFunction(menu, blockType)) ||
                visibleFrameFunctionType(blockType) ||
                !functionByType.has(blockType) ||
                survivingNativeThreads.has(blockType);
            if (remove && typeof block.destroy === 'function') {
                block.destroy();
                changed = true;
            } else if (!remove) {
                survivingNativeThreads.set(blockType, thread);
            }
        }
        for (const func of Object.values(functions)) {
            const blockType = `func_${String(func?.id || '')}`;
            if (visibleFrameFunctionType(blockType)) {
                func.blockMenuBlock = null;
            } else if (pluginFunctionType.test(blockType) && isPresentedPluginFunction(menu, blockType)) {
                func.blockMenuBlock = null;
                const config = resolvePluginFunctionFacade(menu, blockType);
                if (config && !applyPluginFunctionFacade(blockType, config)) return false;
                if (!bindPluginFunctionCategory(blockType)) return false;
            } else {
                if (pluginFunctionType.test(blockType) && !restoreNativeFunctionCategory(blockType))
                    return false;
                const thread = survivingNativeThreads.get(blockType);
                if (thread) func.blockMenuBlock = thread;
                else if (pluginFunctionType.test(blockType) && deferredPalette(menu, blockType)) {
                    func.blockMenuBlock = null;
                    deferPaletteFunction(func);
                } else {
                    Reflect.apply(originalRegister, Entry.Func, [func]);
                    changed = true;
                }
            }
        }
        if (changed && menu.lastSelector === 'func' && typeof menu.align === 'function') menu.align();
        const counts = new Map();
        for (const thread of menu.code.getThreadsByCategory('func') || []) {
            const blockType = String(thread.getFirstBlock?.()?.type || '');
            if (functionByType.has(blockType)) {
                counts.set(blockType, (counts.get(blockType) || 0) + 1);
            }
        }
        const ownershipInvalid = [...functionByType].some(([blockType, func]) => {
            const presented =
                pluginFunctionType.test(blockType) && isPresentedPluginFunction(menu, blockType);

            const hidden =
                presented ||
                visibleFrameFunctionType(blockType) ||
                (pluginFunctionType.test(blockType) &&
                    !counts.get(blockType) &&
                    deferredPalette(menu, blockType));
            return (
                (counts.get(blockType) || 0) !== (hidden ? 0 : 1) || Boolean(func.blockMenuBlock) === hidden
            );
        });
        return Entry.Func.registerFunction.__entryRootPluginPaletteBoundary === true && !ownershipInvalid;
    };

    return {
        saveTextSourceHash,
        scheduleSaveTextWarmup,
        ensureHiddenFunctionSaveText,
        ensurePluginFunctionEditBoundary,
        expandSavedFormForEdit,
        ensureSavedFormEditBoundary,
        ensureCallInputBoundary,
        projectExistingPluginFunctionViews,
        bindPluginFunctionCategory,
        isPresentedPluginFunction,
        restoreNativeFunctionCategory,
        PRESENTED_FUNCTION_PREFIXES,
        ensurePluginFunctionPaletteBoundary,
    };
});
