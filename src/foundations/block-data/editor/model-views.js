'use strict';

globalThis[Symbol.for('entryroot.block-data.editor/1')].define?.('model-views', (bindings, link) => {
    const {
        JSON,
        canonical,
        asElement,
        pluginMenu,
        currentPresentationPlans,
        internalFunctionModel,
        internalStateModel,
        stateLookup,
        internalMessageModel,
        hiddenObject,
        savedFormCallTargets,
        markInternalServiceThread,
        markedServiceThreadIsActive,
    } = bindings;
    let applyPluginFunctionFacade,
        resolvePluginFunctionFacade,
        isPresentedPluginFunction,
        restoreNativeFunctionCategory,
        serviceApplyMessageFunctions,
        serviceSampleMessageFunctions,
        serviceFunctionSequences,
        serviceObjectBelongsTo,
        serviceObjectMatches,
        serviceCallMatches;
    link((ports) => {
        ({
            applyPluginFunctionFacade,
            resolvePluginFunctionFacade,
            isPresentedPluginFunction,
            restoreNativeFunctionCategory,
            serviceApplyMessageFunctions,
            serviceSampleMessageFunctions,
            serviceFunctionSequences,
            serviceObjectBelongsTo,
            serviceObjectMatches,
            serviceCallMatches,
        } = ports);
    });

    const detachModelRow = (container, model) => {
        if (!model?.listElement) return false;
        if (container.selected === model && typeof container.select === 'function') {
            container.select(null);
        }
        asElement(model.listElement)?.remove?.();
        model.listElement = null;
        return true;
    };

    const withoutSampleShortcut = (blocks) =>
        ['_if', 'if_else'].includes(String(blocks?.[1]?.type)) &&
        String(blocks[1]?.id || '').startsWith('ershc')
            ? [blocks[0], ...blocks.slice(2)]
            : blocks;

    const sampleEventMessage = (event, service) => {
        const message = event?.params?.[1];
        return message !== undefined && message === service?.sampleGate?.leadMessageId
            ? service.sampleMessageId
            : message;
    };

    const sampleThreadShape = (blocks, service) => {
        const params = (list) => {
            const out = (list || []).map(shape);
            while (out.length && out.at(-1) === null) out.pop();
            return out;
        };
        const shape = (block) => {
            if (!block || typeof block !== 'object') return block ?? null;
            if (typeof block.type !== 'string') return null;
            if (block.type === 'text' || block.type === 'number')
                return ['value', String(block.params?.[0] ?? '')];
            return [
                block.type,
                params(block.params),
                (block.statements || []).map((stack) => (stack || []).map(shape)),
            ];
        };
        const [event, ...rest] = withoutSampleShortcut(Array.isArray(blocks) ? blocks : []);
        if (!event) return null;
        const head = shape(event);
        if (event.type === 'when_message_cast') head[1] = [null, sampleEventMessage(event, service) ?? null];
        return JSON.stringify([head, ...rest.map(shape)]);
    };
    const objectHasSameThread = (objectId, source, service) => {
        const key = sampleThreadShape(source, service);
        return (
            Boolean(key) &&
            (globalThis.Entry?.container?.getObject?.(objectId)?.script?.getThreads?.() || []).some(
                (thread) => sampleThreadShape(thread.toJSON?.() || [], service) === key,
            )
        );
    };
    const presentationServiceThreadKind = (thread, service) => {
        const blocks = withoutSampleShortcut(thread?.getBlocks?.() || []);
        const [event, ...calls] = blocks;
        if (!event) return null;
        const expected = (functionIds) =>
            functionIds.length > 0 &&
            calls.length === functionIds.length &&
            calls.every((call, index) => serviceCallMatches(service.plan, call?.type, functionIds[index]));
        if (
            event.type === 'when_message_cast' &&
            sampleEventMessage(event, service.source) === service.sampleMessageId &&
            expected(service.sampleFunctions)
        )
            return 'sample';
        if (
            event.type === 'when_message_cast' &&
            event.params?.[1] === service.applyMessageId &&
            expected(service.applyFunctions)
        )
            return 'apply';
        if (event.type === 'when_clone_start' && expected(service.cloneFunctions)) return 'clone';
        return null;
    };
    const currentPresentationServiceSpecs = (menu) => {
        const allObjects = globalThis.Entry?.container?.getAllObjects?.() || [];
        return currentPresentationPlans(menu).flatMap((plan) => {
            const service = plan.projectService;
            if (!service) return [];
            const related = allObjects.filter((object) => serviceObjectBelongsTo(object, service));
            if (related.some((object) => !serviceObjectMatches(object, plan))) return [];
            const sequences = serviceFunctionSequences(plan);
            return [
                {
                    objectId: service.objectId,
                    sampleMessageId: service.sampleMessageId,
                    applyMessageId: service.applyMessageId,
                    sampleFunctions: serviceSampleMessageFunctions(service, sequences),
                    applyFunctions: serviceApplyMessageFunctions(service, sequences),
                    cloneFunctions: sequences.clone,
                    plan,
                    source: service,
                },
            ];
        });
    };
    const pendingServiceThreadPresentationIsInternal = (thread) => {
        const reserved = thread?._code?.__entryRootSampleThreadViews;
        if (reserved) {
            const blocks = thread.getBlocks?.() || [];
            if (
                blocks.length &&
                reserved.some(
                    (ids) =>
                        ids.length === blocks.length &&
                        blocks.every((block, index) => block.id === ids[index]),
                )
            )
                return true;
        }
        const menu = pluginMenu();
        const objectId = String(thread?._code?.object?.id || '');
        const pending = menu?.__entryRootPendingServiceThread;
        if (!pending || pending.objectId !== objectId) return false;
        const blocks = thread.getBlocks?.() || [];
        return canonical(blocks.map((block) => block.id)) === pending.blockIds;
    };
    const storedCloneThread = ([event, ...body]) => {
        if (event?.type !== 'when_clone_start' || !body.length) return false;
        const owner = /^ersc([0-9a-f]{24})_/.exec(event.id)?.[1];
        const calls = globalThis[Symbol.for('entryroot.stored-choices/1')]?.cloneCalls;
        return body.every((block) => {
            if (!block?.type?.startsWith('func_')) return false;
            const id = block.type.slice(5);
            const target = /^er[ei]/.test(id) ? savedFormCallTargets().get(id)?.id : id;
            const parts = /^ers0g?([0-9a-f]{24})[0-9a-f]{24}([0-9a-z]{4})$/.exec(target);
            if (!parts) return false;
            if (owner) return owner === parts[1];
            return body.length === 1 && calls?.[parts[1]] === parts[2];
        });
    };
    const serviceThreadPresentationIsInternal = (thread) => {
        const menu = pluginMenu();
        const objectId = String(thread?._code?.object?.id || '');
        if (!menu || !objectId) return false;
        if (markedServiceThreadIsActive(menu, thread)) return true;
        if (hiddenObject(menu, thread?._code?.object)) return true;
        if (pendingServiceThreadPresentationIsInternal(thread)) return true;
        const blocks = thread.getBlocks?.() || [];

        if (
            blocks.length < 2 ||
            (blocks[0]?.type !== 'when_message_cast' && blocks[0]?.type !== 'when_clone_start')
        )
            return false;
        if (storedCloneThread(blocks)) return true;
        if (
            blocks[0].type === 'when_message_cast' &&
            internalMessageModel(menu, { id: blocks[0].params?.[1] })
        )
            return true;
        const matches = [];
        for (const service of currentPresentationServiceSpecs(menu)) {
            const kind = presentationServiceThreadKind(thread, service);
            if (kind) matches.push({ service, kind });
        }
        if (matches.length !== 1) return false;
        const { service, kind } = matches[0];
        const peers = (thread._code?.getThreads?.() || []).filter(
            (candidate) => presentationServiceThreadKind(candidate, service) === kind,
        );
        if (peers.length !== 1 || peers[0] !== thread) return false;
        markInternalServiceThread(thread, service.source.sampleMessageId);
        return true;
    };
    const markSuppressedServiceThreadView = (thread) => {
        Object.defineProperty(thread, '__entryRootSuppressedServiceView', {
            configurable: true,
            value: true,
        });
    };
    const restoreReleasedServiceThreadView = (thread, board) => {
        if (
            !thread?.__entryRootSuppressedServiceView ||
            thread.view ||
            !board ||
            board.code !== thread._code ||
            serviceThreadPresentationIsInternal(thread)
        )
            return false;

        thread.createView(board);
        if (!thread.view) return false;
        delete thread.__entryRootSuppressedServiceView;
        return true;
    };
    const destroyInternalServiceThreadView = (thread) => {
        if (!thread?.view) return false;
        markSuppressedServiceThreadView(thread);

        for (const block of thread.getBlocks?.() || []) {
            block?.view?._lazyUpdatePos?.cancel?.();
            block?._updatePos?.();
        }
        thread.destroyView();
        return true;
    };
    const ensureTablePresentation = (tables) => {
        const view = tables?.dataAnalytics;
        if (!view || view.show?.__entryRootModelPresentationBoundary) return true;
        const show = view.show;
        const remove = tables.removeTable;
        if (
            typeof show !== 'function' ||
            !view.listeners?.('removeTable')?.includes(remove) ||
            typeof view.removeListener !== 'function' ||
            typeof view.on !== 'function'
        )
            return false;
        let displayed = null;
        const wrapped = function (data, ...args) {
            displayed = null;
            if (!Array.isArray(data?.list)) return Reflect.apply(show, this, [data, ...args]);
            const menu = pluginMenu();
            const plans = currentPresentationPlans(menu);
            const list = data.list.filter((table) => !internalStateModel(menu, table, plans));
            if (list.length === data.list.length) return Reflect.apply(show, this, [data, ...args]);
            displayed = list.map((table) => table.id);
            const selectedIndex = Math.max(0, list.indexOf(data.list[data.selectedIndex]));
            return Reflect.apply(show, this, [{ ...data, list, selectedIndex }, ...args]);
        };
        Object.defineProperties(wrapped, {
            __entryRootModelPresentationBoundary: { value: true },
            __entryRootOriginal: { value: show },
        });

        view.removeListener('removeTable', remove);
        view.on('removeTable', (index) => {
            if (!displayed) return remove(index);
            const id = displayed[index];
            if (!id) return;
            const actual = tables.tables.findIndex((table) => table.id === id);
            if (actual < 0 || internalStateModel(pluginMenu(), tables.tables[actual])) return;
            displayed.splice(index, 1);
            return remove(actual);
        });
        view.show = wrapped;
        return true;
    };
    const ensurePluginModelPresentationBoundary = () => {
        const Entry = globalThis.Entry;
        const container = Entry?.variableContainer;
        const objectContainer = Entry?.container;
        const objectPrototype = Entry?.EntryObject?.prototype;
        const blockPrototype = Entry?.Block?.prototype;
        const threadPrototype = Entry?.Thread?.prototype;
        const boardPrototype = Entry?.Board?.prototype;
        const prerequisites = {
            makeChildVariableViews: container?.makeChildVariableViews,
            updateVariableTab: container?.updateVariableTab,
            updateListTab: container?.updateListTab,
            createFunctionView: container?.createFunctionView,
            createVariableView: container?.createVariableView,
            createListView: container?.createListView,
            createMessageView: container?.createMessageView,
            generateView: objectPrototype?.generateView,
            loadBlockSchema: blockPrototype?.loadSchema,
            createBlockView: blockPrototype?.createView,
            createView: threadPrototype?.createView,
            alignThreads: boardPrototype?.alignThreads,
            getCodeBlocks: boardPrototype?._getCodeBlocks,
            adjustThreadsPosition: boardPrototype?.adjustThreadsPosition,
            sortableObjectList: objectContainer?._getSortableObjectList,
            moveObject: objectContainer?.moveElement,
            dropdownList: objectContainer?.getDropdownList,
        };
        const missing = [
            ...(!container ? ['container'] : []),
            ...(!objectContainer ? ['objectContainer'] : []),
            ...(!objectPrototype ? ['objectPrototype'] : []),
            ...(!blockPrototype ? ['blockPrototype'] : []),
            ...(!threadPrototype ? ['threadPrototype'] : []),
            ...(!boardPrototype ? ['boardPrototype'] : []),
            ...Object.entries(prerequisites)
                .filter(([, value]) => typeof value !== 'function')
                .map(([key]) => key),
        ];
        if (missing.length) {
            document.documentElement.dataset.entryrootModelBoundaryMissing = missing.join(',');
            return false;
        }
        delete document.documentElement.dataset.entryrootModelBoundaryMissing;
        if (!ensureTablePresentation(Entry.DataTable)) return false;

        const wrapContainerMethod = (name, predicate) => {
            const current = container[name];
            if (current.__entryRootModelPresentationBoundary === true) return true;
            const wrapped = function (model, ...args) {
                if (predicate(pluginMenu(), model)) return undefined;
                return Reflect.apply(current, this, [model, ...args]);
            };
            Object.defineProperties(wrapped, {
                __entryRootModelPresentationBoundary: { value: true },
                __entryRootOriginal: { value: current },
            });
            container[name] = wrapped;
            return true;
        };
        wrapContainerMethod('createFunctionView', internalFunctionModel);
        wrapContainerMethod('createVariableView', internalStateModel);
        wrapContainerMethod('createListView', internalStateModel);
        wrapContainerMethod('createMessageView', internalMessageModel);

        const projectModels = (items) => {
            const menu = pluginMenu();
            const visible = (item) =>
                !internalFunctionModel(menu, item) &&
                !internalStateModel(menu, item) &&
                !internalMessageModel(menu, item);
            if (Array.isArray(items)) return items.filter(visible);
            if (items && typeof items === 'object') {
                return Object.fromEntries(Object.entries(items).filter(([, item]) => visible(item)));
            }
            return items;
        };

        const wrapProjectedTab = (name, field, predicate) => {
            const current = container[name];
            if (current.__entryRootModelPresentationBoundary === true) return;
            const wrapped = function (...args) {
                const source = this[field];
                const projected = Array.isArray(source)
                    ? source.filter((item) => !predicate(pluginMenu(), item))
                    : source;
                if (projected === source || projected.length === source.length) {
                    return Reflect.apply(current, this, args);
                }

                this[field] = projected;
                try {
                    return Reflect.apply(current, this, args);
                } finally {
                    this[field] = source;
                }
            };
            Object.defineProperties(wrapped, {
                __entryRootModelPresentationBoundary: { value: true },
                __entryRootOriginal: { value: current },
            });
            container[name] = wrapped;
        };
        wrapProjectedTab('updateVariableTab', 'variables_', internalStateModel);
        wrapProjectedTab('updateListTab', 'lists_', internalStateModel);

        const currentChildren = container.makeChildVariableViews;
        if (currentChildren.__entryRootModelPresentationBoundary !== true) {
            const wrappedChildren = function (items, viewFactory, parent) {
                const projected = projectModels(items);
                return Reflect.apply(currentChildren, this, [projected, viewFactory, parent]);
            };
            Object.defineProperties(wrappedChildren, {
                __entryRootModelPresentationBoundary: { value: true },
                __entryRootOriginal: { value: currentChildren },
            });
            container.makeChildVariableViews = wrappedChildren;
        }

        const currentObjectView = objectPrototype.generateView;
        if (currentObjectView.__entryRootModelPresentationBoundary !== true) {
            const wrappedObjectView = function (...args) {
                if (hiddenObject(pluginMenu(), this)) return this.view_;
                return Reflect.apply(currentObjectView, this, args);
            };
            Object.defineProperties(wrappedObjectView, {
                __entryRootModelPresentationBoundary: { value: true },
                __entryRootOriginal: { value: currentObjectView },
            });
            objectPrototype.generateView = wrappedObjectView;
        }

        const currentSortable = objectContainer?._getSortableObjectList;
        if (currentSortable.__entryRootModelPresentationBoundary !== true) {
            const wrappedSortable = function (objects) {
                const source = objects || this.currentObjects_ || [];
                const projected = source.filter((item) => !hiddenObject(pluginMenu(), item));
                return Reflect.apply(currentSortable, this, [projected]);
            };
            Object.defineProperties(wrappedSortable, {
                __entryRootModelPresentationBoundary: { value: true },
                __entryRootOriginal: { value: currentSortable },
            });
            objectContainer._getSortableObjectList = wrappedSortable;
        }

        const currentMove = objectContainer.moveElement;
        if (currentMove.__entryRootModelPresentationBoundary !== true) {
            const wrappedMove = function (end, start, ...rest) {
                const current = this.getCurrentObjects?.() || [];
                const menu = pluginMenu();
                const plans = currentPresentationPlans(menu);
                const visible = current.filter((item) => !hiddenObject(menu, item, plans));
                if (visible.length === current.length || !visible[end] || !visible[start]) {
                    return Reflect.apply(currentMove, this, [end, start, ...rest]);
                }
                return Reflect.apply(currentMove, this, [
                    current.indexOf(visible[end]),
                    current.indexOf(visible[start]),
                    ...rest,
                ]);
            };
            Object.defineProperties(wrappedMove, {
                __entryRootModelPresentationBoundary: { value: true },
                __entryRootOriginal: { value: currentMove },
            });
            objectContainer.moveElement = wrappedMove;
        }

        const currentDropdown = objectContainer?.getDropdownList;
        if (currentDropdown.__entryRootModelPresentationBoundary !== true) {
            const wrappedDropdown = async function (...args) {
                const result = await Reflect.apply(currentDropdown, this, args);
                if (!Array.isArray(result)) return result;
                const menu = pluginMenu();
                const plans = currentPresentationPlans(menu);
                const lookup = ['variables', 'lists'].includes(args[0]) ? stateLookup(container) : null;
                return result.filter((item) => {
                    const id = String(item?.[1] || '');
                    if (args[0] === 'messages') return !internalMessageModel(menu, { id });
                    if (args[0] === 'tables') return !internalStateModel(menu, { id }, plans);
                    if (['variables', 'lists'].includes(args[0])) {
                        const resource = (lookup ? lookup.variables.get(id) : container.getVariable?.(id)) ||
                            (lookup ? lookup.lists.get(id) : container.getList?.(id)) || { id_: id };
                        return !internalStateModel(menu, resource, plans);
                    }
                    const objectId = id.replace(/^object-/, '');
                    const object = objectContainer.getObject?.(objectId);
                    return !object || !hiddenObject(menu, object, plans);
                });
            };
            Object.defineProperties(wrappedDropdown, {
                __entryRootModelPresentationBoundary: { value: true },
                __entryRootOriginal: { value: currentDropdown },
            });
            objectContainer.getDropdownList = wrappedDropdown;
        }

        const currentThreadView = threadPrototype.createView;
        const currentBlockSchema = blockPrototype.loadSchema;
        if (currentBlockSchema.__entryRootModelPresentationBoundary !== true) {
            const wrappedBlockSchema = function (...args) {
                const menu = pluginMenu();
                const blockType = String(this?.type || '');
                const config = resolvePluginFunctionFacade(menu, blockType);
                const schema = Entry?.block?.[blockType];
                if (config) applyPluginFunctionFacade(blockType, config);
                else if (schema?.__entryRootNativeFacade && !isPresentedPluginFunction(menu, blockType)) {
                    restoreNativeFunctionCategory(blockType);
                }

                if (config?.nativeType && Array.isArray(this.params)) {
                    for (const [i, item] of (schema?.params || []).entries()) {
                        if (item?.type !== 'Dropdown' && item?.type !== 'DropdownDynamic') continue;
                        const raw = this.params[i];
                        if (
                            raw?.type === 'text' &&
                            Array.isArray(raw.params) &&
                            !(raw instanceof Entry.Block)
                        ) {
                            this.params[i] = new Entry.Block(raw, this.thread);
                        }
                    }
                }
                return Reflect.apply(currentBlockSchema, this, args);
            };
            Object.defineProperties(wrappedBlockSchema, {
                __entryRootModelPresentationBoundary: { value: true },
                __entryRootOriginal: { value: currentBlockSchema },
            });
            blockPrototype.loadSchema = wrappedBlockSchema;
        }

        const currentBlockView = blockPrototype.createView;
        if (currentBlockView.__entryRootModelPresentationBoundary !== true) {
            const wrappedBlockView = function (...args) {
                const menu = pluginMenu();
                const blockType = String(this?.type || '');
                const config = resolvePluginFunctionFacade(menu, blockType);
                const schema = Entry?.block?.[blockType];
                const hadNativeFacade = Boolean(schema?.__entryRootNativeFacade);
                if (config) applyPluginFunctionFacade(blockType, config);
                else if (hadNativeFacade && !isPresentedPluginFunction(menu, blockType)) {
                    restoreNativeFunctionCategory(blockType);
                }
                return Reflect.apply(currentBlockView, this, args);
            };
            Object.defineProperties(wrappedBlockView, {
                __entryRootModelPresentationBoundary: { value: true },
                __entryRootOriginal: { value: currentBlockView },
            });
            blockPrototype.createView = wrappedBlockView;
        }

        if (currentThreadView.__entryRootModelPresentationBoundary !== true) {
            const wrappedThreadView = function (...args) {
                if (
                    pendingServiceThreadPresentationIsInternal(this) ||
                    serviceThreadPresentationIsInternal(this)
                ) {
                    markSuppressedServiceThreadView(this);
                    return undefined;
                }
                return Reflect.apply(currentThreadView, this, args);
            };
            Object.defineProperties(wrappedThreadView, {
                __entryRootModelPresentationBoundary: { value: true },
                __entryRootOriginal: { value: currentThreadView },
            });
            threadPrototype.createView = wrappedThreadView;
        }

        const withPresentedBoardThreads = (board, callback) => {
            const code = board?.code;
            const currentGetThreads = code?.getThreads;
            if (
                typeof currentGetThreads !== 'function' ||
                currentGetThreads.__entryRootPresentedThreadProjection === true
            ) {
                return callback();
            }
            const hadOwnGetThreads = Object.prototype.hasOwnProperty.call(code, 'getThreads');
            const internalThreads = new Set(
                Reflect.apply(currentGetThreads, code, []).filter(serviceThreadPresentationIsInternal),
            );
            for (const thread of Reflect.apply(currentGetThreads, code, [])) {
                if (!internalThreads.has(thread)) restoreReleasedServiceThreadView(thread, board);
            }
            const projectedGetThreads = function (...args) {
                return Reflect.apply(currentGetThreads, this, args).filter(
                    (thread) => !internalThreads.has(thread),
                );
            };
            Object.defineProperty(projectedGetThreads, '__entryRootPresentedThreadProjection', {
                value: true,
            });
            code.getThreads = projectedGetThreads;
            try {
                return callback();
            } finally {
                if (code.getThreads === projectedGetThreads) {
                    if (hadOwnGetThreads) code.getThreads = currentGetThreads;
                    else delete code.getThreads;
                }
            }
        };
        const threadBlocks = (threads) => threads.flatMap((thread) => thread?.getBlocks?.() || []);
        const commitThreadViewPositions = (threads) => {
            for (const block of threadBlocks(threads)) {
                block?.view?._lazyUpdatePos?.cancel?.();
                block?._updatePos?.();
            }
        };
        const withoutThreadPositionWrites = (threads, callback) => {
            const restorations = [];
            for (const block of threadBlocks(threads)) {
                const view = block?.view;
                if (!view || typeof view._lazyUpdatePos !== 'function') continue;
                restorations.push([view, view._lazyUpdatePos]);
                view._lazyUpdatePos = () => {};
            }
            try {
                return callback();
            } finally {
                for (const [view, update] of restorations) view._lazyUpdatePos = update;
            }
        };
        const hideTransientThreadView = (thread) => {
            const groups = [
                thread?.view?.svgGroup,
                ...threadBlocks([thread]).flatMap((block) => [
                    block?.view?.svgGroup,
                    block?.view?.svgCommentGroup,
                ]),
            ];
            for (const group of groups) {
                asElement(group)?.setAttribute?.('visibility', 'hidden');
            }
        };
        const createNativeThreadView = (thread, board) => {
            const installed = threadPrototype.createView;

            threadPrototype.createView = currentThreadView;
            try {
                return Reflect.apply(currentThreadView, thread, [board]);
            } finally {
                if (threadPrototype.createView === currentThreadView) {
                    threadPrototype.createView = installed;
                }
            }
        };
        const withNativeServiceThreadViews = (board, callback) => {
            const code = board?.code;
            const allThreads = code?.getThreads?.() || [];
            for (const thread of allThreads) restoreReleasedServiceThreadView(thread, board);
            const internalThreads = allThreads.filter(serviceThreadPresentationIsInternal);
            if (!internalThreads.length) {
                return callback({ allThreads, internalThreads, presentedThreads: allThreads });
            }
            for (const thread of internalThreads) {
                if (!thread.view) createNativeThreadView(thread, board);
                hideTransientThreadView(thread);
            }
            const presentedThreads = allThreads.filter((thread) => !internalThreads.includes(thread));
            try {
                return callback({ allThreads, internalThreads, presentedThreads });
            } finally {
                for (const thread of internalThreads) destroyInternalServiceThreadView(thread);
            }
        };
        const wrapBoardThreadConsumer = (name) => {
            const current = boardPrototype[name];
            if (current.__entryRootPresentedThreadBoundary === true) return;
            const wrapped = function (...args) {
                if (name === '_getCodeBlocks') {
                    return withPresentedBoardThreads(this, () => Reflect.apply(current, this, args));
                }

                if (name === 'adjustThreadsPosition') {
                    return withNativeServiceThreadViews(this, ({ allThreads }) => {
                        const result = Reflect.apply(current, this, args);
                        commitThreadViewPositions(allThreads);
                        return result;
                    });
                }
                if (Entry.isLoadProject !== false) {
                    return withPresentedBoardThreads(this, () => Reflect.apply(current, this, args));
                }

                return withNativeServiceThreadViews(
                    this,
                    ({ allThreads, internalThreads, presentedThreads }) => {
                        const result = Reflect.apply(current, this, args);
                        commitThreadViewPositions(allThreads);
                        if (internalThreads.length && presentedThreads.length) {
                            withPresentedBoardThreads(this, () =>
                                withoutThreadPositionWrites(presentedThreads, () =>
                                    Reflect.apply(current, this, args),
                                ),
                            );
                        }
                        return result;
                    },
                );
            };
            Object.defineProperties(wrapped, {
                __entryRootPresentedThreadBoundary: { value: true },
                __entryRootOriginal: { value: current },
            });
            boardPrototype[name] = wrapped;
        };
        ['alignThreads', '_getCodeBlocks', 'adjustThreadsPosition'].forEach(wrapBoardThreadConsumer);
        return true;
    };
    const ensurePluginIndicatorPresentation = () => {
        const Entry = globalThis.Entry;
        if (!Entry?.FieldIndicator) return false;
        if (!Entry.FieldEntryRootIndicator?.__entryRootPresentationField) {
            class FieldEntryRootIndicator extends Entry.FieldIndicator {
                setValue(value, reDraw) {
                    if (this.value === value) return;
                    this.value = value;
                    if (reDraw) this._blockView.reDraw();
                }

                renderStart(...args) {
                    const result = super.renderStart(...args);
                    if (this._imgUrl && this._imgElement && typeof this._imgElement.attr === 'function') {
                        this._imgElement.attr({ href: this._imgUrl });
                    }
                    return result;
                }
            }
            Object.defineProperty(FieldEntryRootIndicator, '__entryRootPresentationField', {
                value: true,
            });
            Entry.FieldEntryRootIndicator = FieldEntryRootIndicator;
        }
        return true;
    };

    return {
        detachModelRow,
        withoutSampleShortcut,
        sampleEventMessage,
        sampleThreadShape,
        objectHasSameThread,
        serviceThreadPresentationIsInternal,
        restoreReleasedServiceThreadView,
        destroyInternalServiceThreadView,
        ensurePluginModelPresentationBoundary,
        ensurePluginIndicatorPresentation,
    };
});
