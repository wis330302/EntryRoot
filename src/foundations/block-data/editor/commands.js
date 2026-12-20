'use strict';

globalThis[Symbol.for('entryroot.block-data.editor/1')].define?.('commands', (bindings, link) => {
    const {
        JSON,
        codeText,
        has,
        exactKeys,
        canonical,
        jsonClone,
        changePresentedFunctionType,
        pluginMenu,
        markInternalServiceThread,
        bindPluginFunctionCategory,
        serviceObjectIdPattern,
        serviceMessageIdPattern,
        constructFunctionWithoutMenuRefresh,
        batchFunctionUi,
        materializedListData,
    } = bindings;
    let normalizePresentedObjectSelection;
    link((ports) => {
        ({ normalizePresentedObjectSelection } = ports);
    });

    const tableResource = (id) =>
        (globalThis.Entry?.DataTable?.tables || []).find((table) => table?.id === id) || null;
    const stateResource = (item) =>
        item.kind === 'table'
            ? tableResource(item.entryId)
            : item.kind === 'variable'
              ? globalThis.Entry?.variableContainer?.getVariable?.(item.entryId)
              : globalThis.Entry?.variableContainer?.getList?.(item.entryId);
    const stateResourceMatches = (resource, item) =>
        Boolean(
            resource &&
            (item.objectId === null ? resource.object_ == null : String(resource.object_) === item.objectId),
        );
    const OBJECT_STATE_ADD_COMMAND = -91001;
    const OBJECT_STATE_REMOVE_COMMAND = -91002;
    const OBJECT_FUNCTION_ADD_COMMAND = -91003;
    const OBJECT_FUNCTION_REMOVE_COMMAND = -91004;
    const PROJECT_SERVICE_ADD_COMMAND = -91005;
    const PROJECT_SERVICE_REMOVE_COMMAND = -91006;
    const OBJECT_OWNER_REBIND_COMMAND = -91011;
    const OBJECT_STATE_COLLECTION_INDEX = '__entryRootCollectionIndex';
    const ensureObjectStateCommands = () => {
        const Entry = globalThis.Entry;
        const currentAdd = Entry?.Command?.[OBJECT_STATE_ADD_COMMAND];
        const currentRemove = Entry?.Command?.[OBJECT_STATE_REMOVE_COMMAND];
        if (currentAdd || currentRemove) {
            return (
                currentAdd?.__entryRootObjectStateCommand === true &&
                currentRemove?.__entryRootObjectStateCommand === true
            );
        }
        if (
            !Entry?.Command ||
            !Entry?.Variable?.create ||
            !Entry?.variableContainer ||
            !Entry?.STATIC?.RECORDABLE
        )
            return false;
        const resourceFor = (model) =>
            model.variableType === 'table'
                ? tableResource(model.id)
                : model.variableType === 'variable'
                  ? Entry.variableContainer.getVariable(model.id)
                  : Entry.variableContainer.getList(model.id);
        const validateModels = (models) => {
            if (
                !Array.isArray(models) ||
                !models.length ||
                models.some(
                    (model) =>
                        !model ||
                        typeof model !== 'object' ||
                        Array.isArray(model) ||
                        typeof model.id !== 'string' ||
                        typeof model.name !== 'string' ||
                        !['variable', 'list', 'table'].includes(model.variableType) ||
                        (model.variableType === 'table' &&
                            (!Array.isArray(model.fields) ||
                                !Array.isArray(model.data) ||
                                !Entry.DataTable?.addSource)) ||
                        (model.object !== null && typeof model.object !== 'string') ||
                        (model.variableType === 'list' && !Array.isArray(model.array)) ||
                        (has(model, OBJECT_STATE_COLLECTION_INDEX) &&
                            (!Number.isInteger(model[OBJECT_STATE_COLLECTION_INDEX]) ||
                                model[OBJECT_STATE_COLLECTION_INDEX] < 0)),
                )
            )
                throw new Error('ENTRY_OBJECT_STATE_MODELS_INVALID');
        };
        const add = (models) => {
            validateModels(models);
            if (models.some(resourceFor)) throw new Error('ENTRY_OBJECT_STATE_COLLISION');
            const added = [];
            try {
                const ordered = models
                    .slice()
                    .sort(
                        (a, b) =>
                            (a[OBJECT_STATE_COLLECTION_INDEX] ?? Infinity) -
                            (b[OBJECT_STATE_COLLECTION_INDEX] ?? Infinity),
                    );
                for (const model of ordered) {
                    const source = jsonClone(model);
                    const originalIndex = source[OBJECT_STATE_COLLECTION_INDEX];
                    delete source[OBJECT_STATE_COLLECTION_INDEX];
                    if (model.variableType === 'table') {
                        const { variableType, object, ...table } = source;
                        Entry.DataTable.addSource({ ...table, chart: [] }, false);
                        const resource = tableResource(model.id);
                        if (!resource) throw new Error('ENTRY_OBJECT_STATE_TABLE_ADD');
                        added.push(resource);
                        continue;
                    }
                    const resource = Entry.Variable.create(source);
                    const target =
                        model.variableType === 'list'
                            ? Entry.variableContainer.lists_
                            : Entry.variableContainer.variables_;
                    if (Number.isInteger(originalIndex) && originalIndex > target.length) {
                        throw new Error('ENTRY_OBJECT_STATE_INDEX_CHANGED');
                    }
                    resource.generateView(target.length);

                    if (Number.isFinite(source.x)) resource.setX(source.x);
                    if (Number.isFinite(source.y)) resource.setY(source.y);
                    if (Number.isInteger(originalIndex)) {
                        target.splice(originalIndex, 0, resource);
                    } else {
                        target.unshift(resource);
                    }
                    added.push(resource);
                }
                Entry.playground?.blockMenu?.deleteRendered?.('variable');
                Entry.playground?.reloadPlayground?.();
                Entry.variableContainer.updateList?.();
            } catch (error) {
                for (const resource of added.reverse()) {
                    try {
                        if (Entry.DataTable?.tables?.includes(resource)) {
                            Entry.DataTable.tables.splice(Entry.DataTable.tables.indexOf(resource), 1);
                        } else if (resource.type === 'list') Entry.variableContainer.removeList(resource);
                        else Entry.variableContainer.removeVariable(resource);
                    } catch {}
                }
                throw error;
            }
        };
        const remove = (models) => {
            validateModels(models);

            const tables = models.filter((model) => model.variableType === 'table').map(resourceFor);
            models = models.filter((model) => model.variableType !== 'table');
            const resources = models.map(resourceFor);
            if (
                tables.some((resource) => !resource) ||
                resources.some(
                    (resource, index) =>
                        !resource ||
                        resource.type !== models[index].variableType ||
                        (models[index].object === null
                            ? resource.object_ != null
                            : String(resource.object_) !== models[index].object),
                )
            ) {
                throw new Error('ENTRY_OBJECT_STATE_CHANGED');
            }
            for (const resource of tables)
                Entry.DataTable.tables.splice(Entry.DataTable.tables.indexOf(resource), 1);
            for (const resource of resources) {
                if (resource.type === 'list') Entry.variableContainer.removeList(resource);
                else Entry.variableContainer.removeVariable(resource);
            }
        };
        const command = (operation, undo) => {
            const value = {
                do(models) {
                    operation(models);
                },
                state(models) {
                    return [
                        models.map((model) => {
                            const resource = resourceFor(model);
                            if (!resource) return jsonClone(model);
                            if (model.variableType === 'table') {
                                return {
                                    id: resource.id,
                                    name: resource.name,
                                    fields: jsonClone(resource.fields),
                                    data: jsonClone(resource.origin),
                                    variableType: 'table',
                                    object: null,
                                };
                            }
                            const target =
                                resource.type === 'list'
                                    ? Entry.variableContainer.lists_
                                    : Entry.variableContainer.variables_;
                            return {
                                ...jsonClone(resource.toJSON()),
                                [OBJECT_STATE_COLLECTION_INDEX]: target.indexOf(resource),
                            };
                        }),
                    ];
                },
                log() {
                    return [];
                },
                recordable: Entry.STATIC.RECORDABLE.SUPPORT,
                validate: false,
                undo,
            };
            Object.defineProperty(value, '__entryRootObjectStateCommand', { value: true });
            return value;
        };
        Entry.Command[OBJECT_STATE_ADD_COMMAND] = command(add, OBJECT_STATE_REMOVE_COMMAND);
        Entry.Command[OBJECT_STATE_REMOVE_COMMAND] = command(remove, OBJECT_STATE_ADD_COMMAND);
        return true;
    };
    const ensureObjectFunctionCommands = () => {
        const Entry = globalThis.Entry;
        const currentAdd = Entry?.Command?.[OBJECT_FUNCTION_ADD_COMMAND];
        const currentRemove = Entry?.Command?.[OBJECT_FUNCTION_REMOVE_COMMAND];
        if (currentAdd || currentRemove) {
            return (
                currentAdd?.__entryRootObjectFunctionCommand === true &&
                currentRemove?.__entryRootObjectFunctionCommand === true
            );
        }
        if (!Entry?.Command || !Entry?.Func || !Entry?.variableContainer || !Entry?.STATIC?.RECORDABLE)
            return false;
        const validateModels = (models) => {
            if (
                !Array.isArray(models) ||
                !models.length ||
                models.some(
                    (model) =>
                        !model ||
                        typeof model !== 'object' ||
                        Array.isArray(model) ||
                        typeof model.id !== 'string' ||
                        !['normal', 'value'].includes(model.type) ||
                        typeof model.content !== 'string' ||
                        !Array.isArray(model.localVariables) ||
                        typeof model.useLocalVariables !== 'boolean',
                )
            )
                throw new Error('ENTRY_OBJECT_FUNCTION_MODELS_INVALID');
        };
        const add = (models) => {
            validateModels(models);
            if (models.some((model) => Entry.variableContainer.getFunction(model.id))) {
                throw new Error('ENTRY_OBJECT_FUNCTION_COLLISION');
            }
            const menu = Entry.getMainWS?.()?.getBlockMenu?.();
            if (!menu) throw new Error('ENTRY_OBJECT_FUNCTION_MENU_MISSING');
            if (!menu.__entryRootBoundBlockTypes) menu.__entryRootBoundBlockTypes = new Set();
            const added = [];
            try {
                batchFunctionUi(() => {
                    for (const model of models) {
                        menu.__entryRootBoundBlockTypes.add(`func_${model.id}`);
                        const func = constructFunctionWithoutMenuRefresh(model);
                        func.blockMenuBlock?.destroy?.();
                        func.blockMenuBlock = null;
                        Entry.variableContainer.saveFunction(func);
                        Entry.Func.registerFunction(func);
                        func.blockMenuBlock?.destroy?.();
                        func.blockMenuBlock = null;
                        bindPluginFunctionCategory(`func_${model.id}`);
                        added.push(func);
                    }
                });
            } catch (error) {
                for (const func of added.reverse()) {
                    try {
                        Entry.variableContainer.removeFunction({ id: func.id });
                    } catch {}
                }
                throw error;
            }
        };
        const remove = (models) => {
            validateModels(models);
            const functions = models.map((model) => Entry.variableContainer.getFunction(model.id));
            if (functions.some((func) => !func)) {
                throw new Error('ENTRY_OBJECT_FUNCTION_CHANGED');
            }
            const ids = functions.reverse().map((func) => func.id);
            const scan = globalThis[Symbol.for('entryroot.block-data.function-scan/1')];
            if (typeof scan?.removeObjectFunctions === 'function') return scan.removeObjectFunctions(ids);
            for (const id of ids) Entry.variableContainer.removeFunction({ id });
        };
        const command = (operation, undo) => {
            const value = {
                do(models) {
                    operation(models);
                },
                state(models) {
                    return [jsonClone(models)];
                },
                log() {
                    return [];
                },
                recordable: Entry.STATIC.RECORDABLE.SUPPORT,
                validate: false,
                undo,
            };
            Object.defineProperty(value, '__entryRootObjectFunctionCommand', { value: true });
            return value;
        };
        Entry.Command[OBJECT_FUNCTION_ADD_COMMAND] = command(add, OBJECT_FUNCTION_REMOVE_COMMAND);
        Entry.Command[OBJECT_FUNCTION_REMOVE_COMMAND] = command(remove, OBJECT_FUNCTION_ADD_COMMAND);
        return true;
    };

    const OBJECT_FUNCTION_CONTENT_COMMAND = -91008;
    const ensureObjectFunctionContentCommand = () => {
        const Entry = globalThis.Entry;
        const current = Entry?.Command?.[OBJECT_FUNCTION_CONTENT_COMMAND];
        if (current) return current.__entryRootObjectFunctionContentCommand === true;
        if (!Entry?.Command || !Entry?.Code || !Entry?.variableContainer || !Entry?.STATIC?.RECORDABLE)
            return false;
        const apply = (changes) => {
            if (
                !Array.isArray(changes) ||
                !changes.length ||
                changes.some(
                    (change) => !change || typeof change.id !== 'string' || typeof change.after !== 'string',
                )
            )
                throw new Error('ENTRY_FUNCTION_CONTENT_INVALID');

            if (Entry.engine?.isState?.('run')) throw new Error('ENTRY_FUNCTION_CONTENT_RUNNING');
            const functions = changes.map((change) => Entry.variableContainer.getFunction(change.id));
            if (functions.some((func, index) => !func || codeText(func.content) !== changes[index].before)) {
                throw new Error('ENTRY_FUNCTION_CONTENT_CHANGED');
            }
            functions.forEach((func, index) => {
                func.content = new Entry.Code(JSON.parse(changes[index].after));
            });
        };
        const value = {
            do(changes) {
                apply(changes);
            },
            state(changes) {
                return [
                    changes.map((change) => ({ id: change.id, before: change.after, after: change.before })),
                ];
            },
            log() {
                return [];
            },
            recordable: Entry.STATIC.RECORDABLE.SUPPORT,
            validate: false,
            undo: OBJECT_FUNCTION_CONTENT_COMMAND,
        };
        Object.defineProperty(value, '__entryRootObjectFunctionContentCommand', { value: true });
        Entry.Command[OBJECT_FUNCTION_CONTENT_COMMAND] = value;
        return true;
    };
    const ensureProjectServiceCommands = () => {
        const Entry = globalThis.Entry;
        const currentAdd = Entry?.Command?.[PROJECT_SERVICE_ADD_COMMAND];
        const currentRemove = Entry?.Command?.[PROJECT_SERVICE_REMOVE_COMMAND];
        if (currentAdd || currentRemove) {
            return (
                currentAdd?.__entryRootProjectServiceCommand === true &&
                currentRemove?.__entryRootProjectServiceCommand === true
            );
        }
        if (!Entry?.Command || !Entry?.container || !Entry?.variableContainer || !Entry?.STATIC?.RECORDABLE)
            return false;
        const validateThread = (thread) => {
            if (
                !Array.isArray(thread) ||
                thread.length < 2 ||
                thread.some(
                    (block) =>
                        !block ||
                        typeof block !== 'object' ||
                        typeof block.id !== 'string' ||
                        typeof block.type !== 'string' ||
                        !Array.isArray(block.params) ||
                        !Array.isArray(block.statements),
                )
            ) {
                throw new Error('ENTRY_PROJECT_SERVICE_THREAD_INVALID');
            }
        };
        const validateModel = (bundle) => {
            if (
                !exactKeys(bundle, ['messages', 'objects', 'adapters']) ||
                !Array.isArray(bundle.messages) ||
                !Array.isArray(bundle.objects) ||
                !Array.isArray(bundle.adapters) ||
                bundle.messages.some(
                    (message) =>
                        !(
                            exactKeys(message, ['id', 'name']) ||
                            (exactKeys(message, ['id', 'name', 'index']) &&
                                Number.isInteger(message.index) &&
                                message.index >= 0)
                        ) ||
                        !serviceMessageIdPattern.test(message.id) ||
                        typeof message.name !== 'string' ||
                        !message.name,
                ) ||
                bundle.adapters.some(
                    (adapter) =>
                        !(
                            exactKeys(adapter, ['objectId', 'threads']) ||
                            (exactKeys(adapter, ['objectId', 'threads', 'serviceKey']) &&
                                serviceMessageIdPattern.test(adapter.serviceKey))
                        ) ||
                        typeof adapter.objectId !== 'string' ||
                        !adapter.objectId ||
                        !Array.isArray(adapter.threads) ||
                        !adapter.threads.length,
                )
            ) {
                throw new Error('ENTRY_PROJECT_SERVICE_MODEL_INVALID');
            }
            for (const adapter of bundle.adapters) adapter.threads.forEach(validateThread);
            for (const object of bundle.objects) {
                if (
                    !exactKeys(object, ['model', 'index']) ||
                    !Number.isInteger(object.index) ||
                    object.index < 0 ||
                    !object.model ||
                    typeof object.model !== 'object' ||
                    !serviceObjectIdPattern.test(object.model.id) ||
                    object.model.objectType !== 'textBox' ||
                    !object.model.sprite ||
                    !Array.isArray(object.model.sprite.pictures) ||
                    !Array.isArray(object.model.sprite.sounds) ||
                    typeof object.model.script !== 'string'
                ) {
                    throw new Error('ENTRY_PROJECT_SERVICE_MODEL_INVALID');
                }
                let threads;
                try {
                    threads = JSON.parse(object.model.script);
                } catch {}
                if (!Array.isArray(threads) || threads.length < 2) {
                    throw new Error('ENTRY_PROJECT_SERVICE_MODEL_INVALID');
                }
                threads.forEach(validateThread);
            }
            return bundle;
        };
        const createThread = (objectId, source, serviceKey) => {
            const code = Entry.container.getObject(objectId)?.script;
            if (!code?.createThread || source.some((block) => code.findById?.(block.id))) {
                throw new Error('ENTRY_PROJECT_SERVICE_THREAD_COLLISION');
            }
            const menu = pluginMenu();
            if (menu?.__entryRootPendingServiceThread) {
                throw new Error('ENTRY_PROJECT_SERVICE_THREAD_PENDING');
            }
            if (menu) {
                menu.__entryRootPendingServiceThread = {
                    objectId: String(objectId),
                    blockIds: canonical(source.map((block) => block.id)),
                };
            }
            let thread;
            try {
                thread = code.createThread(jsonClone(source));
            } finally {
                if (menu) delete menu.__entryRootPendingServiceThread;
            }
            const blocks = thread?.getBlocks?.() || [];
            if (
                blocks.length !== source.length ||
                blocks.some(
                    (block, index) => block.id !== source[index].id || block.type !== source[index].type,
                )
            ) {
                try {
                    thread?.destroy?.(false, true);
                } catch {}
                throw new Error('ENTRY_PROJECT_SERVICE_THREAD_CREATE_FAILED');
            }
            if (!markInternalServiceThread(thread, serviceKey)) {
                try {
                    thread?.destroy?.(false, true);
                } catch {}
                throw new Error('ENTRY_PROJECT_SERVICE_THREAD_OWNERSHIP_FAILED');
            }
            return thread;
        };
        const findThread = (objectId, source) => {
            const code = Entry.container.getObject(objectId)?.script;
            const blocks = source.map((item) => code?.findById?.(item.id));
            const thread = blocks[0]?.thread;
            return code &&
                thread &&
                blocks.every((block) => block?.thread === thread) &&
                canonical(thread.getBlocks().map((block) => block.id)) ===
                    canonical(source.map((block) => block.id))
                ? thread
                : null;
        };
        const add = (source) => {
            const bundle = validateModel(source);
            const createdMessages = [];
            const createdThreads = [];
            const createdObjects = [];
            try {
                const serviceKey = String(
                    bundle.adapters
                        .flatMap((adapter) => adapter.threads)
                        .map((thread) => thread[0])
                        .find((event) => event?.type === 'when_message_cast')?.params?.[1] || '',
                );
                if (
                    bundle.adapters.some(
                        (adapter) => !serviceMessageIdPattern.test(adapter.serviceKey || serviceKey),
                    )
                ) {
                    throw new Error('ENTRY_PROJECT_SERVICE_THREAD_OWNERSHIP_INVALID');
                }
                for (const message of bundle.messages
                    .slice()
                    .sort((a, b) => (a.index ?? Infinity) - (b.index ?? Infinity))) {
                    if (Entry.variableContainer.getMessage(message.id)) {
                        throw new Error('ENTRY_PROJECT_SERVICE_MESSAGE_COLLISION');
                    }
                    const storedMessage = { id: message.id, name: message.name };
                    if (Number.isInteger(message.index)) {
                        if (message.index > Entry.variableContainer.messages_.length) {
                            throw new Error('ENTRY_PROJECT_SERVICE_MESSAGE_INDEX_CHANGED');
                        }
                        Entry.variableContainer.messages_.splice(message.index, 0, storedMessage);
                    } else Entry.variableContainer.messages_.unshift(storedMessage);
                    createdMessages.push(storedMessage);
                }
                if (bundle.messages.length) Entry.playground?.reloadPlayground?.();
                for (const object of bundle.objects) {
                    if (Entry.container.getObject(object.model.id)) {
                        throw new Error('ENTRY_PROJECT_SERVICE_OBJECT_COLLISION');
                    }

                    if (!Entry.scene?.getSceneById?.(String(object.model.scene || ''))) {
                        throw new Error('ENTRY_PROJECT_SERVICE_SCENE_MISSING');
                    }
                    const created = new Entry.EntryObject(jsonClone(object.model));
                    Entry.container.objects_.splice(object.index, 0, created);
                    createdObjects.push(created);
                    if (!created || String(created.scene?.id || '') !== String(object.model.scene || '')) {
                        throw new Error('ENTRY_PROJECT_SERVICE_OBJECT_CREATE_FAILED');
                    }
                }
                for (const adapter of bundle.adapters) {
                    for (const thread of adapter.threads) {
                        createdThreads.push(
                            createThread(adapter.objectId, thread, adapter.serviceKey || serviceKey),
                        );
                    }
                }
                Entry.container.setCurrentObjects?.();
            } catch (error) {
                for (const thread of createdThreads.reverse()) {
                    try {
                        thread.destroy(false, true);
                    } catch {}
                }
                for (const object of createdObjects.reverse()) {
                    try {
                        Entry.container.removeObject(object.id, true);
                    } catch {}
                }
                for (const message of createdMessages.reverse()) {
                    try {
                        Entry.variableContainer.removeMessage(message);
                    } catch {}
                }
                throw error;
            }
        };
        const remove = (source) => {
            const bundle = validateModel(source);
            const threads = [];
            for (const adapter of bundle.adapters) {
                for (const sourceThread of adapter.threads) {
                    const thread = findThread(adapter.objectId, sourceThread);
                    if (!thread) throw new Error('ENTRY_PROJECT_SERVICE_THREAD_CHANGED');
                    threads.push(thread);
                }
            }
            if (bundle.objects.some((object) => !Entry.container.getObject(object.model.id))) {
                throw new Error('ENTRY_PROJECT_SERVICE_OBJECT_CHANGED');
            }
            const messages = bundle.messages.map((message) => Entry.variableContainer.getMessage(message.id));
            if (messages.some((message, index) => !message || message.name !== bundle.messages[index].name)) {
                throw new Error('ENTRY_PROJECT_SERVICE_MESSAGE_CHANGED');
            }
            for (const thread of threads.reverse()) thread.destroy(false, true);
            for (const object of bundle.objects.slice().reverse()) {
                Entry.container.removeObject(object.model.id, true);
            }
            for (const message of messages.reverse()) Entry.variableContainer.removeMessage(message);
            Entry.container.setCurrentObjects?.();

            normalizePresentedObjectSelection();
        };
        const command = (operation, undo) => {
            const value = {
                do(bundle) {
                    operation(bundle);
                },
                state(bundle) {
                    const snapshot = jsonClone(bundle);
                    snapshot.messages = snapshot.messages.map((message) => {
                        const index = Entry.variableContainer.messages_.findIndex(
                            (item) => item.id === message.id,
                        );
                        return index < 0 ? message : { ...message, index };
                    });
                    return [snapshot];
                },
                log() {
                    return [];
                },
                recordable: Entry.STATIC.RECORDABLE.SUPPORT,
                validate: false,
                undo,
            };
            Object.defineProperty(value, '__entryRootProjectServiceCommand', { value: true });
            return value;
        };
        Entry.Command[PROJECT_SERVICE_ADD_COMMAND] = command(add, PROJECT_SERVICE_REMOVE_COMMAND);
        Entry.Command[PROJECT_SERVICE_REMOVE_COMMAND] = command(remove, PROJECT_SERVICE_ADD_COMMAND);
        return true;
    };

    const ensureOwnerRebindCommand = () => {
        const Entry = globalThis.Entry;
        const current = Entry?.Command?.[OBJECT_OWNER_REBIND_COMMAND];
        if (current) return current.__entryRootOwnerRebindCommand === true;
        if (!Entry?.Command || !Entry?.STATIC?.RECORDABLE) return false;
        const codeOf = (objectId) => Entry.container.getObject(objectId)?.script || null;
        const threadOf = (objectId, blockId) => codeOf(objectId)?.findById?.(blockId)?.thread || null;
        const inverse = (payload) => ({
            literals: payload.literals.map((item) => ({
                ...item,
                from: item.to,
                to: item.from,
                fromType: item.toType,
                toType: item.fromType,
            })),
            destroy: payload.create.map((item) => ({ objectId: item.objectId, blockId: item.thread[0].id })),
            create: payload.destroy.flatMap((item) => {
                const thread = threadOf(item.objectId, item.blockId);
                return thread
                    ? [
                          {
                              objectId: item.objectId,
                              index: codeOf(item.objectId).getThreadIndex(thread),
                              thread: thread.toJSON(),
                              serviceKey: thread.__entryRootInternalServiceThread || '',
                          },
                      ]
                    : [];
            }),
        });
        const apply = (payload) => {
            for (const item of payload.create) {
                const thread = codeOf(item.objectId)?.createThread?.(jsonClone(item.thread), item.index);
                if (thread && item.serviceKey) markInternalServiceThread(thread, item.serviceKey);
            }

            for (const item of payload.destroy)
                threadOf(item.objectId, item.blockId)?.destroy?.(false, false);
            for (const item of payload.literals) {
                const call = item.callId ? codeOf(item.objectId)?.findById?.(item.callId) : null;
                if (call && item.toType && call.type !== item.toType)
                    changePresentedFunctionType(call, item.toType);
                const block = codeOf(item.objectId)?.findById?.(item.blockId);
                if (!block) continue;
                const field = (block.view?._contents || []).find(
                    (content) => content?._index === 0 && typeof content.setValue === 'function',
                );
                if (field) field.setValue(item.to, true);
                block.params[0] = item.to;
            }
            Entry.container.getAllObjects?.().forEach((object) => {
                if (
                    payload.literals
                        .concat(payload.destroy, payload.create)
                        .some((item) => item.objectId === String(object.id))
                ) {
                    object.script?.changeEvent?.notify?.();
                }
            });
        };
        const value = {
            do(payload) {
                apply(payload);
            },
            state(payload) {
                return [inverse(payload)];
            },
            log() {
                return [];
            },
            recordable: Entry.STATIC.RECORDABLE.SUPPORT,
            validate: false,
            undo: OBJECT_OWNER_REBIND_COMMAND,
        };
        Object.defineProperty(value, '__entryRootOwnerRebindCommand', { value: true });
        Entry.Command[OBJECT_OWNER_REBIND_COMMAND] = value;
        return true;
    };
    const objectStateModel = (item, objectId) => ({
        id: item.entryId,
        name: item.name,
        variableType: item.kind,
        value: item.kind === 'variable' ? item.initial.value : 0,
        ...(item.kind === 'list'
            ? { array: item.initial.map((value) => ({ data: materializedListData(value) })) }
            : {}),
        visible: false,
        object: String(objectId),
    });
    const sharedStateModel = (item) =>
        item.kind === 'table'
            ? {
                  id: item.entryId,
                  name: item.name,
                  variableType: 'table',
                  fields: Array.from({ length: Number(item.columns) }, (_, index) => String(index + 1)),
                  data: [],
                  object: null,
              }
            : {
                  id: item.entryId,
                  name: item.name,
                  variableType: item.kind,
                  value: item.kind === 'variable' ? item.initial.value : 0,
                  ...(item.kind === 'list'
                      ? { array: item.initial.map((value) => ({ data: materializedListData(value) })) }
                      : {}),
                  visible: false,
                  object: null,
              };

    return {
        tableResource,
        stateResource,
        stateResourceMatches,
        OBJECT_STATE_ADD_COMMAND,
        OBJECT_STATE_REMOVE_COMMAND,
        OBJECT_FUNCTION_ADD_COMMAND,
        OBJECT_FUNCTION_REMOVE_COMMAND,
        PROJECT_SERVICE_ADD_COMMAND,
        PROJECT_SERVICE_REMOVE_COMMAND,
        OBJECT_OWNER_REBIND_COMMAND,
        OBJECT_STATE_COLLECTION_INDEX,
        ensureObjectStateCommands,
        ensureObjectFunctionCommands,
        OBJECT_FUNCTION_CONTENT_COMMAND,
        ensureObjectFunctionContentCommand,
        ensureProjectServiceCommands,
        ensureOwnerRebindCommand,
        objectStateModel,
        sharedStateModel,
    };
});
