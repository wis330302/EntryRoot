'use strict';

globalThis[Symbol.for('entryroot.block-data.editor/1')].define?.('import-lifecycle', (bindings, link) => {
    const {
        JSON,
        jsonClone,
        ensureObjectCloneBoundary,
        OBJECT_STATE_ADD_COMMAND,
        OBJECT_STATE_REMOVE_COMMAND,
        ensureObjectStateCommands,
        serviceObjectBelongsTo,
        publicBlockBinding,
        publicReferencesInObject,
        externalPublicReferences,
        ownedStateModels,
        lifecycleCommandTrigger,
        queuePackageCleanup,
        queueProjectServiceRestore,
        FOUNDATION_FUNCTION_ID,
        PLUGIN_BOUND_CALL,
        pendingPackageStates,
        objectCallKinds,
        serviceThreadShape,
        ownerNormalizer,
        markOwnerObjectAdded,
        ensureOwnerNormalizer,
    } = bindings;
    let adapterChoiceFor;
    link((ports) => {
        ({ adapterChoiceFor } = ports);
    });

    const IMPORT_OBJECT_FUNCTION =
        /^ers0(?:g[0-9a-f]{48}(?:[0-9a-z]{4}|access[0-9]+)|d[0-9a-f]{48}[0-9a-z]{4}|[0-9a-f]{48}[0-9a-z]{4})$/;
    const IMPORT_FOUNDATION_STATE = /^(?:ers0[a-z]?[0-9a-f]{24}[0-9a-z]*|erstate|erinfo|erret)$/;
    const IMPORT_OWN_LIST = /^ers0r([0-9a-f]{24})[0-9a-f]{24}([0-9a-z]{4})$/;
    const unbindImportedBlocks = (value, kinds, outcome) => {
        if (Array.isArray(value)) return value.map((item) => unbindImportedBlocks(item, kinds, outcome));
        if (!value || typeof value !== 'object') return value;
        const out = {};
        for (const [key, item] of Object.entries(value))
            out[key] = unbindImportedBlocks(item, kinds, outcome);
        if (typeof value.type !== 'string' || !value.type.startsWith('func_')) return out;
        const match = PLUGIN_BOUND_CALL.exec(value.type);
        const publicType = match && kinds.publicTypes.get(`${match[2]}:${match[3]}`);
        if (publicType) {
            out.type = publicType;

            if (match[1] && Array.isArray(out.params) && ['text', 'number'].includes(out.params[0]?.type))
                out.params = out.params.slice(1);
            outcome.unbound += 1;
        } else if (IMPORT_OBJECT_FUNCTION.test(value.type.slice(5))) outcome.unmapped += 1;
        return out;
    };
    const containsImportReference = (value, ids) =>
        typeof value === 'string'
            ? ids.has(value)
            : Boolean(
                  value &&
                  typeof value === 'object' &&
                  Object.values(value).some((item) => containsImportReference(item, ids)),
              );
    const parseImportJSON = (text) => {
        if (typeof text !== 'string') return Array.isArray(text) ? text : null;
        try {
            const value = JSON.parse(text);
            return Array.isArray(value) ? value : null;
        } catch {
            return null;
        }
    };

    const prepareImportedItem = (item, scripts) => {
        const states = pendingPackageStates();
        if (!states.length || !Array.isArray(item?.variables) || scripts.some((script) => !script))
            return null;
        const kinds = objectCallKinds(states);
        const outcome = { unbound: 0, unmapped: 0 };
        const service = (thread) => serviceThreadShape(Array.isArray(thread) ? thread : [], kinds);
        const rewrittenScripts = scripts.map((script) =>
            unbindImportedBlocks(
                Array.isArray(script) ? script.filter((thread) => !service(thread)) : script,
                kinds,
                outcome,
            ),
        );
        const functions = (Array.isArray(item.functions) ? item.functions : []).map((model) => {
            if (FOUNDATION_FUNCTION_ID.test(String(model?.id || ''))) return model;
            const content = parseImportJSON(model?.content);
            return content
                ? { ...model, content: JSON.stringify(unbindImportedBlocks(content, kinds, outcome)) }
                : model;
        });
        if (!outcome.unbound || outcome.unmapped) return null;
        const dropped = new Set();
        const droppedLists = [];
        const variables = item.variables.filter((model) => {
            const id = String(model?.id || '');
            if (!model?.object || !IMPORT_FOUNDATION_STATE.test(id)) return true;
            dropped.add(id);
            const own = IMPORT_OWN_LIST.exec(id);
            if (own && Array.isArray(model.array)) {
                droppedLists.push({
                    object: String(model.object),
                    prefix: own[1],
                    suffix: own[2],
                    cells: model.array.map((cell) => cell?.data),
                });
            }
            return false;
        });
        let kept = functions;
        for (let changed = true; changed;) {
            const ids = new Set([...dropped].map((id) => `func_${id}`).concat([...dropped]));
            const next = kept.filter((model) => {
                const id = String(model?.id || '');
                if (
                    IMPORT_OBJECT_FUNCTION.test(id) ||
                    (FOUNDATION_FUNCTION_ID.test(id) &&
                        containsImportReference(parseImportJSON(model.content), ids))
                ) {
                    dropped.add(id);
                    return false;
                }
                return true;
            });
            changed = next.length !== kept.length;
            kept = next;
        }
        const references = new Set([...dropped].flatMap((id) => [id, `func_${id}`]));
        if (
            rewrittenScripts.some((script) => containsImportReference(script, references)) ||
            kept.some((model) => containsImportReference(parseImportJSON(model.content), references))
        )
            return null;
        return { scripts: rewrittenScripts, functions: kept, variables, droppedLists };
    };

    const restoreImportedCells = (restores) => {
        const lists = globalThis.Entry?.variableContainer?.lists_ || [];
        for (const { objectId, prefix, suffix, cells } of restores) {
            const target = lists.find(
                (list) =>
                    String(list.object_ || '') === objectId &&
                    new RegExp(`^ers0r${prefix}[0-9a-f]{24}${suffix}$`).test(String(list.id_ || '')),
            );
            const array = target?.array_;
            if (!Array.isArray(array)) continue;
            for (let index = 0; index + 1 < cells.length; index += 2) {
                const at = array.findIndex(
                    (cell, position) => position % 2 === 0 && cell?.data === cells[index],
                );
                if (at >= 0 && array[at + 1]) array[at + 1].data = cells[index + 1];
            }
            try {
                target.updateView?.();
            } catch {}
        }
    };
    const importBoundary = {
        addNewObject(item) {
            const objects = Array.isArray(item?.objects) ? item.objects : null;
            if (!objects) return null;
            const prepared = prepareImportedItem(
                item,
                objects.map((object) => parseImportJSON(object?.script)),
            );
            if (!prepared) return null;
            const models = objects.map((object, index) => ({
                ...object,
                script:
                    typeof object.script === 'string'
                        ? JSON.stringify(prepared.scripts[index])
                        : prepared.scripts[index],
            }));
            const sources = models.map((model) => String(model.id || ''));
            return {
                item: {
                    ...item,
                    objects: models,
                    functions: prepared.functions,
                    variables: prepared.variables,
                },

                finish: () =>
                    ownerNormalizer.pendingCells.push(
                        ...prepared.droppedLists.flatMap((list) => {
                            const index = sources.indexOf(list.object);
                            return index < 0 ? [] : [{ ...list, objectId: String(models[index].id || '') }];
                        }),
                    ),
            };
        },
        addNewBlock(item) {
            const script = parseImportJSON(item?.script);
            const prepared = script && prepareImportedItem(item, [script]);
            if (!prepared) return null;
            return {
                item: {
                    ...item,
                    script: JSON.stringify(prepared.scripts[0]),
                    functions: prepared.functions,
                    variables: prepared.variables,
                },
                finish: () => {},
            };
        },
    };
    const ensureImportBoundary = (Entry) => {
        for (const name of Object.keys(importBoundary)) {
            const current = Entry?.Utils?.[name];
            if (typeof current !== 'function' || current.__entryRootImportBoundary === true) continue;
            const wrapped = function (item, ...rest) {
                let prepared = null;
                try {
                    prepared = importBoundary[name](item);
                } catch {
                    prepared = null;
                }
                const result = Reflect.apply(current, this, [prepared ? prepared.item : item, ...rest]);
                if (prepared) prepared.finish();
                return result;
            };
            Object.defineProperty(wrapped, '__entryRootImportBoundary', { value: true });
            Object.defineProperty(wrapped, '__entryRootOriginalImport', { value: current });
            Entry.Utils[name] = wrapped;
        }
    };
    const ensurePackageLifecycleBoundary = () => {
        const Entry = globalThis.Entry;
        const blockDestroy = Entry?.Block?.prototype?.destroy;
        const removeObject = Entry?.container?.removeObject;
        if (
            typeof blockDestroy !== 'function' ||
            typeof removeObject !== 'function' ||
            !ensureObjectCloneBoundary()
        )
            return false;
        if (blockDestroy.__entryRootPackageLifecycle !== true) {
            const wrappedDestroy = function (...args) {
                const menu = Entry.getMainWS?.()?.getBlockMenu?.();
                const historyBefore = Entry.stateManager?.getUndoStack?.() || [];
                const trigger = lifecycleCommandTrigger(historyBefore, [
                    'destroyBlock',
                    'destroyBlockBelow',
                    'destroyThreads',
                ]);
                const isPalette = Boolean(this?.view?.isInBlockMenu);
                const states =
                    isPalette || !trigger
                        ? []
                        : [...(menu?.__entryRootPendingPackages?.values?.() || [])].filter(
                              (state) =>
                                  !state.active &&
                                  (publicBlockBinding(state.plan, this?.type) ||
                                      adapterChoiceFor(this?.type)?.digest ===
                                          state.plan.package.admittedDigest),
                          );
                const result = Reflect.apply(blockDestroy, this, args);
                for (const state of states) queuePackageCleanup(state, historyBefore, trigger);
                return result;
            };
            Object.defineProperty(wrappedDestroy, '__entryRootPackageLifecycle', { value: true });
            Object.defineProperty(wrappedDestroy, '__entryRootOriginalDestroy', {
                value: blockDestroy,
            });
            Entry.Block.prototype.destroy = wrappedDestroy;
        }
        if (Entry.container.removeObject.__entryRootPackageLifecycle !== true) {
            const current = Entry.container.removeObject;
            const wrappedRemoveObject = function (...args) {
                const targetId = String(args[0]?.id || args[0] || '');
                const target = Entry.container.getObject(targetId);
                const menu = Entry.getMainWS?.()?.getBlockMenu?.();
                const historyBefore = Entry.stateManager?.getUndoStack?.() || [];
                const trigger = lifecycleCommandTrigger(historyBefore, ['removeObject', 'sceneRemove']);
                const states = trigger
                    ? [...(menu?.__entryRootPendingPackages?.values?.() || [])].filter(
                          (state) => !state.active,
                      )
                    : [];
                const removedStateModels = [
                    ...new Map(
                        states
                            .flatMap((state) =>
                                ownedStateModels(state).filter(
                                    (model) => String(model.object || '') === targetId,
                                ),
                            )
                            .map((model) => [model.id, model]),
                    ).values(),
                ];
                if (removedStateModels.length && !ensureObjectStateCommands()) {
                    throw new Error('ENTRY_OBJECT_REMOVE_STATE_COMMAND_UNAVAILABLE');
                }
                const cleanupStates = states.filter(
                    (state) => publicReferencesInObject(state.plan, target) > 0,
                );
                const restoreStates = states.filter(
                    (state) =>
                        state.plan.projectService &&
                        serviceObjectBelongsTo(target, state.plan.projectService) &&
                        externalPublicReferences(state).count > 0,
                );
                const result = Reflect.apply(current, this, args);
                let cleanupHistory = historyBefore;
                let cleanupTrigger = trigger;

                const missingStateModels = removedStateModels.filter(
                    (model) =>
                        !(model.variableType === 'list'
                            ? Entry.variableContainer.getList(model.id)
                            : Entry.variableContainer.getVariable(model.id)),
                );
                if (missingStateModels.length) {
                    const stack = Entry.stateManager?.undoStack_;
                    const triggerIndex = stack?.indexOf?.(trigger) ?? -1;
                    if (!Array.isArray(stack) || triggerIndex !== stack.length - 1) {
                        throw new Error('ENTRY_OBJECT_REMOVE_HISTORY_CHANGED');
                    }
                    const previous = stack[triggerIndex - 1];
                    const stateState = Entry.stateManager.addCommand(
                        OBJECT_STATE_REMOVE_COMMAND,
                        null,
                        Entry.do,
                        OBJECT_STATE_ADD_COMMAND,
                        missingStateModels.map(jsonClone),
                    );
                    Object.defineProperty(stateState, '__entryRootRemovedObjectState', {
                        value: true,
                    });
                    stack.splice(triggerIndex, 2, stateState, trigger);
                    stateState.isPass = previous?.__entryRootRemovedObjectState === true;
                    trigger.isPass = true;
                    cleanupHistory = Entry.stateManager.getUndoStack();
                    cleanupTrigger = trigger;
                }
                for (const state of cleanupStates) {
                    queuePackageCleanup(state, cleanupHistory, cleanupTrigger);
                }
                for (const state of restoreStates) {
                    queueProjectServiceRestore(state, cleanupHistory, cleanupTrigger);
                }
                return result;
            };
            Object.defineProperty(wrappedRemoveObject, '__entryRootPackageLifecycle', {
                value: true,
            });
            Object.defineProperty(wrappedRemoveObject, '__entryRootOriginalRemoveObject', {
                value: current,
            });
            Entry.container.removeObject = wrappedRemoveObject;
        }

        if (
            typeof Entry.container.addObject === 'function' &&
            Entry.container.addObject.__entryRootEveryObjectBinding !== true
        ) {
            const currentAdd = Entry.container.addObject;
            const wrappedAddObject = function (...args) {
                const result = Reflect.apply(currentAdd, this, args);
                try {
                    const trigger = lifecycleCommandTrigger(Entry.stateManager?.getUndoStack?.() || [], [
                        'addObject',
                    ]);
                    const objectId = String(args[0]?.id || '');
                    if (trigger && objectId) markOwnerObjectAdded(objectId);
                } catch {}
                return result;
            };
            Object.defineProperty(wrappedAddObject, '__entryRootEveryObjectBinding', { value: true });
            Object.defineProperty(wrappedAddObject, '__entryRootOriginalAddObject', { value: currentAdd });
            Entry.container.addObject = wrappedAddObject;
        }
        ensureImportBoundary(Entry);
        ensureOwnerNormalizer(Entry);
        return (
            Entry.Block.prototype.destroy.__entryRootPackageLifecycle === true &&
            Entry.container.removeObject.__entryRootPackageLifecycle === true &&
            Entry.variableContainer.addCloneLocalVariables.__entryRootObjectCloneBoundary === true &&
            Entry.container.addCloneObject.__entryRootCloneHistoryBoundary === true
        );
    };

    return { restoreImportedCells, ensurePackageLifecycleBoundary };
});
