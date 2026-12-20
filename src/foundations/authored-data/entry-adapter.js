'use strict';

(() => {
    const origin = 'https://playentry.org';
    const prefix = 'entryroot.authored-data.';
    const schema = 'entryroot.authored-data/1';
    const replaceCommand = -91021;
    const createCommand = -91022;
    const removeCommand = -91023;
    const createBoundCommand = -91024;
    const removeBoundCommand = -91025;
    const sessions = new Map();
    const handles = new Map();
    const token = /^[0-9a-f-]{36}$/;
    const encoder = new TextEncoder();
    let channel;
    let chain = Promise.resolve();
    function fail(code) {
        throw new Error(code);
    }
    const clone = (value) => JSON.parse(JSON.stringify(value));
    function exact(value, keys) {
        return (
            value &&
            typeof value === 'object' &&
            !Array.isArray(value) &&
            Object.keys(value).length === keys.length &&
            keys.every((key) => Object.hasOwn(value, key))
        );
    }
    function valuesOf(values) {
        if (
            !Array.isArray(values) ||
            values.length > 5000 ||
            values.some((value) => typeof value !== 'string') ||
            encoder.encode(JSON.stringify(values)).length > 8388608
        )
            fail('AUTHORED_DATA_VALUES_INVALID');
        return values;
    }
    function arrayOf(array) {
        if (
            !Array.isArray(array) ||
            array.length > 5000 ||
            array.some(
                (item) =>
                    !exact(item, ['data']) ||
                    !['string', 'number', 'boolean'].includes(typeof item.data) ||
                    (typeof item.data === 'number' && !Number.isFinite(item.data)),
            ) ||
            encoder.encode(JSON.stringify(array)).length > 16777216
        )
            fail('AUTHORED_DATA_ARRAY_INVALID');
        return clone(array);
    }
    function current(context) {
        const Entry = globalThis.Entry;
        const object = Entry?.container?.getObject?.(context?.objectId);
        if (
            !object ||
            Entry.isLoadProject === false ||
            !Entry.engine?.isState?.('stop') ||
            Entry.stateManager?.isIgnoring?.() ||
            Entry.stateManager?.isRestoring?.() ||
            Entry.container.selectedObject !== object ||
            Entry.playground?.object !== object ||
            object.scene?.id !== context.sceneId
        )
            fail('AUTHORED_DATA_CONTEXT_CHANGED');
        return object;
    }
    function metadataValue(value) {
        if (typeof value !== 'string' || value.length > 1024) return null;
        try {
            const data = JSON.parse(value);
            return exact(data, ['schema', 'owner', 'collection', 'record']) &&
                data.schema === schema &&
                typeof data.owner === 'string' &&
                typeof data.collection === 'string' &&
                token.test(data.record)
                ? data
                : null;
        } catch {
            return null;
        }
    }
    function metadata(list) {
        if (!list || list.type !== 'list' || list.isCloud_ || list.isRealTime_) return null;
        return metadataValue(list.getValue());
    }

    const resolverKey = Symbol.for('entryroot.foundation-call-input-resolvers/1');
    const resolvers = globalThis[resolverKey] || new Map();
    if (!(resolvers instanceof Map) || resolvers.has('org.entryroot.foundation.authored-data')) {
        fail('AUTHORED_DATA_RESOLVER_COLLISION');
    }
    globalThis[resolverKey] = resolvers;
    resolvers.set('org.entryroot.foundation.authored-data', ({ owner, collection, objectId }) => {
        const Entry = globalThis.Entry;
        const object = Entry?.container?.getObject?.(objectId);
        if (
            !object ||
            Entry.container.selectedObject !== object ||
            Entry.playground?.object !== object ||
            !Entry.engine?.isState?.('stop')
        ) {
            fail('AUTHORED_DATA_BINDING_CONTEXT_CHANGED');
        }
        const matches = Entry.variableContainer.lists_.filter((list) => {
            const marker = metadata(list);
            return list.object_ === object.id && marker?.owner === owner && marker.collection === collection;
        });
        if (matches.length > 1) fail('AUTHORED_DATA_BINDING_AMBIGUOUS');
        return matches[0]?.id_ || null;
    });

    function bindingDefault(rule, position, params) {
        const spec = globalThis[Symbol.for('entryroot.binding-default/' + rule.owner)]?.(rule);
        if (!spec) return;
        const index = position + spec.offset;
        const input = params[index];
        const before = input instanceof Entry.Block ? input.toJSON() : input;
        if (before?.type !== 'text' || before.params?.[0] !== spec.from) return;
        return { position: index, before, after: { ...before, params: [spec.to] } };
    }
    resolvers.get('org.entryroot.foundation.authored-data').bindingDefault = bindingDefault;
    function snapshot(list) {
        return JSON.stringify({ name: list.getName(), value: list.getValue(), array: list.getArray() });
    }
    function pendingBindings(object, owner, collection, listId) {
        const rules = Entry.getMainWS?.()?.getBlockMenu?.()?.__entryRootInputBindingRules;
        if (!(rules instanceof Map)) return [];
        const bindings = [];
        const seen = new Set();
        for (const block of object.script.getBlockList(false)) {
            if (seen.has(block.id)) continue;
            seen.add(block.id);
            const bound = String(block.type).match(/^func_ers0g?([0-9a-f]{24})[0-9a-f]{24}([0-9a-z]{4})$/);
            const applicable =
                rules.get(block.type) ||
                (bound
                    ? [...rules.values()]
                          .flat()
                          .filter((rule) => rule.boundPrefix === bound[1] && rule.boundSuffix === bound[2])
                    : []);
            for (const rule of applicable) {
                if (rule.owner !== owner || rule.collection !== collection) continue;
                const position =
                    block.params[rule.position] instanceof Entry.Block ? rule.position : rule.palettePosition;
                const input = block.params[position];
                const before = input instanceof Entry.Block ? input.toJSON() : null;

                const empty = before?.type === 'text' && before.params?.[0] === '';
                const dangling =
                    before?.type === 'value_of_index_from_list' &&
                    typeof before.params?.[1] === 'string' &&
                    !Entry.variableContainer.getList(before.params[1]);
                if (!empty && !dangling) continue;
                bindings.push({
                    blockId: block.id,
                    blockType: block.type,
                    position,
                    before,
                    after: {
                        id: before.id,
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
                    },
                });
                const choice = empty && bindingDefault(rule, position, block.params);
                if (choice) bindings.push({ blockId: block.id, blockType: block.type, ...choice });
            }
        }
        return bindings;
    }
    function applyBindings(object, bindings, from, to) {
        const blocks = new Map(object.script.getBlockList(false).map((block) => [block.id, block]));
        const canonical = (datum) =>
            datum && typeof datum === 'object' && !Array.isArray(datum) && typeof datum.type === 'string'
                ? { id: datum.id, type: datum.type, params: (datum.params || []).map(canonical) }
                : datum;
        const targets = bindings.map((binding) => {
            const block = blocks.get(binding.blockId);
            const input = block?.type === binding.blockType ? block.params[binding.position] : null;
            if (
                !(input instanceof Entry.Block) ||
                JSON.stringify(canonical(input.toJSON())) !== JSON.stringify(canonical(binding[from]))
            ) {
                fail('AUTHORED_DATA_BINDING_CHANGED');
            }
            return { input, datum: binding[to] };
        });
        for (const { input, datum } of targets) {
            for (const child of input.params)
                if (child instanceof Entry.Block) {
                    child.doNotSplice = true;
                    child.destroy();
                }
            input.set({ params: clone(datum.params) });
            input.changeType(datum.type);
            input.getCode()?.changeEvent?.notify?.();
        }
    }
    async function revision(source) {
        const bytes = await crypto.subtle.digest('SHA-256', encoder.encode(source));
        return [...new Uint8Array(bytes)].map((value) => value.toString(16).padStart(2, '0')).join('');
    }
    function sessionFor(object) {
        for (const [id, value] of sessions) {
            if (globalThis.Entry.container.getObject(value.id) !== value) sessions.delete(id);
            else if (value === object) return id;
        }
        const id = crypto.randomUUID();
        sessions.set(id, object);
        return id;
    }
    function resolve(operation, object) {
        if (sessions.get(operation.session) !== object) fail('AUTHORED_DATA_SESSION_STALE');
        const item = handles.get(operation.handle);
        const list = item?.list;
        if (
            !list ||
            item.object !== object ||
            Entry.variableContainer.getList(list.id_) !== list ||
            list.object_ !== object.id
        )
            fail('AUTHORED_DATA_HANDLE_STALE');
        const marker = metadata(list);
        if (!marker || marker.owner !== operation.owner || marker.collection !== operation.collection) {
            fail('AUTHORED_DATA_OWNER_CHANGED');
        }
        return list;
    }
    async function describe(object, list, includeValues = true) {
        let handle;
        for (const [id, item] of handles) {
            if (
                Entry.container.getObject(item.object.id) !== item.object ||
                Entry.variableContainer.getList(item.list.id_) !== item.list
            )
                handles.delete(id);
            else if (item.list === list) handle = id;
        }
        if (!handle) {
            handle = crypto.randomUUID();
            handles.set(handle, { object, list });
        }

        if (!includeValues) {
            const record = metadata(list)?.record;
            if (!record) fail('AUTHORED_DATA_OWNER_CHANGED');
            return { handle, record, name: list.getName(), count: list.getArray().length };
        }

        const source = snapshot(list);
        const saved = JSON.parse(source);
        const record = metadataValue(saved.value)?.record;
        if (!record) fail('AUTHORED_DATA_OWNER_CHANGED');
        const name = saved.name;
        const values = valuesOf(saved.array.map((item) => String(item.data)));
        return { handle, record, name, revision: await revision(source), values };
    }
    function ensureCommand() {
        const Entry = globalThis.Entry;
        if (Entry.Command[replaceCommand]) {
            if (
                ![replaceCommand, createCommand, removeCommand, createBoundCommand, removeBoundCommand].every(
                    (id) => Entry.Command[id]?.__entryRootAuthoredData === true,
                )
            )
                fail('AUTHORED_DATA_COMMAND_COLLISION');
            return;
        }
        if (
            [createCommand, removeCommand, createBoundCommand, removeBoundCommand].some(
                (id) => Entry.Command[id],
            )
        )
            fail('AUTHORED_DATA_COMMAND_COLLISION');
        const replaying = () => Entry.stateManager.isRestoring() || Entry.stateManager._isRedoing === true;
        function target(owner, id, marker, array) {
            if (owner === null && replaying()) return null;
            arrayOf(array);
            const list = Entry.variableContainer.getList(id);
            if (
                !Entry.engine.isState('stop') ||
                !Entry.container.getObject(owner) ||
                !list ||
                list.object_ !== owner ||
                list.getValue() !== marker ||
                !metadata(list)
            ) {
                if (replaying()) return null;
                fail('AUTHORED_DATA_TARGET_CHANGED');
            }
            return list;
        }
        Entry.Command[replaceCommand] = {
            __entryRootAuthoredData: true,
            state(owner, id, marker, array) {
                const list = target(owner, id, marker, array);
                return list ? [owner, id, marker, arrayOf(list.getArray())] : [null];
            },
            do(owner, id, marker, array) {
                const list = target(owner, id, marker, array);
                if (!list) return;
                const before = clone(list.getArray());
                try {
                    list.setArray(clone(array));
                } catch (error) {
                    list.setArray(before);
                    throw error;
                }
            },
            undo: replaceCommand,
            log() {
                return [];
            },
            recordable: Entry.STATIC.RECORDABLE.SUPPORT,
            validate: false,
        };

        const types = Entry.STATIC.COMMAND_TYPES;
        const remove = Entry.Command[types.variableContainerRemoveList];
        function modelValid(model) {
            if (model === null && replaying()) return false;
            if (
                !model ||
                model.variableType !== 'list' ||
                typeof model.id !== 'string' ||
                !Entry.engine.isState('stop') ||
                typeof model.value !== 'string' ||
                !Array.isArray(model.array)
            )
                fail('AUTHORED_DATA_MODEL_INVALID');
            arrayOf(model.array);
            if (!Entry.container.getObject(model.object)) {
                if (replaying()) return false;
                fail('AUTHORED_DATA_MODEL_INVALID');
            }
            return true;
        }
        Entry.Command[createCommand] = {
            __entryRootAuthoredData: true,
            state(model) {
                if (!modelValid(model) || (replaying() && Entry.variableContainer.getList(model.id)))
                    return [null];
                return [clone(model)];
            },
            do(model) {
                if (!modelValid(model)) return;
                if (Entry.variableContainer.getList(model.id)) {
                    if (replaying()) return;
                    fail('AUTHORED_DATA_ID_EXISTS');
                }

                const container = Entry.variableContainer;
                const list = Entry.Variable.create(clone(model));
                try {
                    list.generateView(container.lists_.length);
                    container.lists_.unshift(list);
                    Entry.playground.blockMenu.deleteRendered('variable');
                    Entry.playground.reloadPlayground();
                    container.updateList();
                } catch (error) {
                    if (container.lists_.includes(list)) container.removeList(list);
                    else list.remove();
                    throw error;
                }
            },
            undo: removeCommand,
            log() {
                return [];
            },
            recordable: Entry.STATIC.RECORDABLE.SUPPORT,
            validate: false,
        };
        Entry.Command[removeCommand] = {
            __entryRootAuthoredData: true,
            state(model) {
                if (!modelValid(model)) return [null];
                const list = target(model.object, model.id, model.value, []);
                return [list ? clone(list.toJSON()) : null];
            },
            do(model) {
                if (!modelValid(model)) return;
                const list = target(model.object, model.id, model.value, []);
                if (list) return remove.do.call(this, list);
            },
            undo: createCommand,
            log() {
                return [];
            },
            recordable: Entry.STATIC.RECORDABLE.SUPPORT,
            validate: false,
        };

        Entry.Command[createBoundCommand] = {
            __entryRootAuthoredData: true,
            state(model, bindings) {
                if (!modelValid(model) || (replaying() && Entry.variableContainer.getList(model.id)))
                    return [null];
                return [clone(model), clone(bindings)];
            },
            do(model, bindings) {
                if (!modelValid(model)) return;
                const object = Entry.container.getObject(model.object);
                Entry.Command[createCommand].do(model);
                try {
                    applyBindings(object, bindings, 'before', 'after');
                } catch (error) {
                    Entry.Command[removeCommand].do(model);
                    throw error;
                }
            },
            undo: removeBoundCommand,
            log() {
                return [];
            },
            recordable: Entry.STATIC.RECORDABLE.SUPPORT,
            validate: false,
        };
        Entry.Command[removeBoundCommand] = {
            __entryRootAuthoredData: true,
            state(model, bindings) {
                if (!modelValid(model)) return [null];
                const list = target(model.object, model.id, model.value, []);
                return [list ? clone(list.toJSON()) : null, clone(bindings)];
            },
            do(model, bindings) {
                if (!modelValid(model)) return;
                const object = Entry.container.getObject(model.object);
                applyBindings(object, bindings, 'after', 'before');
                try {
                    Entry.Command[removeCommand].do(model);
                } catch (error) {
                    applyBindings(object, bindings, 'before', 'after');
                    throw error;
                }
            },
            undo: createBoundCommand,
            log() {
                return [];
            },
            recordable: Entry.STATIC.RECORDABLE.SUPPORT,
            validate: false,
        };
    }
    function commit(command, ...args) {
        const manager = Entry.stateManager;
        const before = manager.getUndoStack();
        const redo = manager.redoStack_.slice();
        try {
            Entry.do(command, ...args);
        } catch (error) {
            const after = manager.getUndoStack();
            if (
                after.length === before.length + 1 &&
                after.at(-1).message === command &&
                before.every((item, index) => item === after[index])
            ) {
                manager.undoStack_.pop();
                manager.redoStack_ = redo;
            }
            throw error;
        }
    }
    async function execute(operation, context) {
        if (
            !operation ||
            typeof operation.owner !== 'string' ||
            operation.owner.length > 128 ||
            typeof operation.collection !== 'string' ||
            operation.collection.length > 64
        ) {
            fail('AUTHORED_DATA_REQUEST_INVALID');
        }
        const object = current(context);
        const Entry = globalThis.Entry;
        if (operation.operation === 'list') {
            const lists = Entry.variableContainer.lists_.filter((list) => {
                const marker = metadata(list);
                return (
                    list.object_ === object.id &&
                    marker?.owner === operation.owner &&
                    marker.collection === operation.collection
                );
            });
            const items = await Promise.all(lists.map((list) => describe(object, list, false)));
            if (current(context) !== object) fail('AUTHORED_DATA_CONTEXT_CHANGED');

            return {
                session: sessionFor(object),
                items,
                pictures: object.pictures.map((item) => item.id),
                picture: object.selectedPicture?.id ?? null,
            };
        }
        if (sessions.get(operation.session) !== object) fail('AUTHORED_DATA_SESSION_STALE');
        if (operation.operation === 'create') {
            const values = valuesOf(operation.values);
            if (typeof operation.name !== 'string' || !operation.name.trim() || operation.name.length > 10) {
                fail('AUTHORED_DATA_NAME_INVALID');
            }

            if (
                Entry.variableContainer.lists_.some(
                    (list) => list.object_ === object.id && list.getName() === operation.name,
                )
            ) {
                fail('AUTHORED_DATA_NAME_EXISTS');
            }

            const model = {
                id: Entry.generateHash(),
                name: operation.name,
                object: object.id,
                variableType: 'list',
                visible: false,
                isCloud: false,
                isRealTime: false,
                value: JSON.stringify({
                    schema,
                    owner: operation.owner,
                    collection: operation.collection,
                    record: crypto.randomUUID(),
                }),
                array: values.map((data) => ({ data })),
            };
            ensureCommand();

            const existing = Entry.variableContainer.lists_.some((list) => {
                const marker = metadata(list);
                return (
                    list.object_ === object.id &&
                    marker?.owner === operation.owner &&
                    marker.collection === operation.collection
                );
            });
            const bindings = existing
                ? []
                : pendingBindings(object, operation.owner, operation.collection, model.id);
            if (bindings.length) commit(createBoundCommand, model, bindings);
            else commit(createCommand, model);
            return {
                session: operation.session,
                item: await describe(object, Entry.variableContainer.getList(model.id)),
            };
        }
        const list = resolve(operation, object);
        if (operation.operation === 'read') {
            const item = await describe(object, list);
            if (current(context) !== object) fail('AUTHORED_DATA_CONTEXT_CHANGED');
            resolve(operation, object);
            return { session: operation.session, item };
        }
        if (operation.operation !== 'replace') fail('AUTHORED_DATA_OPERATION_INVALID');
        const values = valuesOf(operation.values);
        const before = snapshot(list);
        if ((await revision(before)) !== operation.revision) fail('AUTHORED_DATA_REVISION_CHANGED');

        if (current(context) !== object || resolve(operation, object) !== list || snapshot(list) !== before) {
            fail('AUTHORED_DATA_REVISION_CHANGED');
        }
        const equal =
            JSON.stringify(values) === JSON.stringify(list.getArray().map((item) => String(item.data)));
        if (!equal) {
            ensureCommand();
            commit(
                replaceCommand,
                object.id,
                list.id_,
                list.getValue(),
                values.map((data) => ({ data })),
            );
        }
        return { session: operation.session, changed: !equal, item: await describe(object, list) };
    }
    window.addEventListener('message', (event) => {
        const message = event.data;
        if (event.source !== window || event.origin !== origin || !message) return;
        if (message.kind === `${prefix}bind` && token.test(message.channel || '') && !channel) {
            channel = message.channel;
            return;
        }
        if (
            !channel ||
            message.kind !== `${prefix}request` ||
            message.channel !== channel ||
            !token.test(message.requestId || '')
        )
            return;
        chain = chain.then(async () => {
            let response;
            try {
                response = { ok: true, result: await execute(message.operation, message.context) };
            } catch (error) {
                response = { ok: false, code: error.message || 'AUTHORED_DATA_ENTRY_FAILED' };
            }
            window.postMessage(
                { kind: `${prefix}response`, channel, requestId: message.requestId, ...response },
                origin,
            );
        });
    });
})();
