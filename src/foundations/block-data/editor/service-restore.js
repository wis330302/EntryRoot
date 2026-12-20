'use strict';

globalThis[Symbol.for('entryroot.block-data.editor/1')].define?.('service-restore', (bindings, link) => {
    const {
        JSON,
        jsonClone,
        withoutSampleShortcut,
        sampleEventMessage,
        instantiateObjectPlan,
        walkData,
        bindingTokenInObject,
        bindingMaps,
        objectMetricsFor,
        stateResource,
        PROJECT_SERVICE_ADD_COMMAND,
        PROJECT_SERVICE_REMOVE_COMMAND,
        ensureProjectServiceCommands,
        localizedServiceLabel,
        serviceApplyMessageFunctions,
        serviceSampleMessageFunctions,
        serviceMessageIds,
        serviceFunctionSequences,
        serviceLeadId,
        serviceObjectBelongsTo,
        serviceHasLead,
        serviceLeadObjectBelongsTo,
        serviceLeadObjectIdForScene,
        hostServiceIdsForScene,
        hostServiceObjectBelongsTo,
        legacyProjectSampleHostService,
        HOST_CLOCK_NOMINAL,
        HOST_CLOCK_REPLACEABLE,
        hostServiceObjectMatches,
        prepareLegacyHostServiceMigration,
        serviceLeadObjectModel,
        serviceLeadObjectMatches,
        serviceObjectMatches,
        legacyEmbeddedServiceObjectMatches,
        prepareProjectServiceBundle,
        projectServiceBundleIsPresent,
        packagePrefix,
        externalPublicReferences,
    } = bindings;
    let savedAliases;
    link((ports) => {
        ({ savedAliases } = ports);
    });

    const serviceCallMatches = (plan, blockType, functionId) => {
        if (blockType === 'func_' + functionId) return true;
        const shared = String(blockType).match(
            new RegExp('^func_ers0g' + packagePrefix(plan) + '[0-9a-f]{24}([0-9a-z]{4})$'),
        );
        if (shared && functionId.endsWith(shared[1]))
            return plan.functions.some(
                (model) =>
                    model.binding === 'object' &&
                    model.visibility === 'private' &&
                    model.id.slice(-4) === shared[1],
            );
        const model = plan.functions.find((item) => item.id === functionId);
        if (!model || model.binding !== 'object') return false;
        return new RegExp(`^func_ers0${packagePrefix(plan)}[0-9a-f]{24}${model.id.slice(-4)}$`).test(
            String(blockType),
        );
    };
    const ownedServiceAdapterKind = (plan, thread) => {
        const service = plan.projectService;
        if (!service) return null;
        const sequences = serviceFunctionSequences(plan);
        const blocks = withoutSampleShortcut(thread?.getBlocks?.() || []);
        const [event, ...calls] = blocks;
        if (!event) return null;
        const expected = (functionIds) =>
            functionIds.length > 0 &&
            calls.length === functionIds.length &&
            calls.every((call, index) => serviceCallMatches(plan, call?.type, functionIds[index]));
        if (
            event.type === 'when_message_cast' &&
            sampleEventMessage(event, service) === service.sampleMessageId &&
            expected(serviceSampleMessageFunctions(service, sequences))
        )
            return 'sample';
        if (
            event.type === 'when_message_cast' &&
            event.params?.[1] === service.applyMessageId &&
            expected(serviceApplyMessageFunctions(service, sequences))
        )
            return 'apply';
        if (event.type === 'when_clone_start' && expected(sequences.clone)) return 'clone';
        return null;
    };
    const captureOwnedServiceBundle = (packageState) => {
        const Entry = globalThis.Entry;
        const plan = packageState.plan;
        const service = plan.projectService;
        if (!service) return null;
        const messages = serviceMessageIds(service)
            .map((id) => Entry.variableContainer.getMessage?.(id))
            .filter(Boolean)
            .map(({ id, name }) => ({ id, name }));
        const objects = (Entry.container.getAllObjects?.() || [])
            .filter(
                (object) =>
                    serviceObjectMatches(object, plan) ||
                    serviceLeadObjectMatches(object, plan) ||
                    plan.hostServices.some(
                        (hostService) =>
                            legacyProjectSampleHostService(plan, hostService) &&
                            hostServiceObjectMatches(
                                object,
                                hostService,
                                service.sampleMessageId,
                                HOST_CLOCK_NOMINAL,
                            ),
                    ),
            )
            .map((object) => ({
                model: jsonClone(object.toJSON()),
                index: object.getIndex(),
            }));
        const adapters = [];
        for (const target of Entry.container.getAllObjects?.() || []) {
            const threads = [];
            for (const thread of target.script?.getThreads?.() || []) {
                if (!ownedServiceAdapterKind(plan, thread)) continue;

                const source = thread.toJSON?.();
                if (Array.isArray(source)) threads.push(jsonClone(source));
            }
            if (threads.length)
                adapters.push({
                    objectId: String(target.id),
                    serviceKey: plan.projectService.sampleMessageId,
                    threads,
                });
        }
        return messages.length || objects.length || adapters.length ? { messages, objects, adapters } : null;
    };
    const serviceBindingFor = (packageState, tokens, sceneId = null) => {
        const Entry = globalThis.Entry;
        const plan = packageState.plan;
        const candidates = new Set(tokens);
        for (const object of Entry.container.getAllObjects?.() || []) {
            try {
                const token = bindingTokenInObject(plan, object);
                if (token) candidates.add(token);
            } catch {}
        }
        for (const token of candidates) {
            const maps = bindingMaps(plan, token);
            const owners = new Set();
            for (const item of plan.objectState) {
                const resource = stateResource({
                    ...item,
                    entryId: maps.stateIds.get(item.entryId),
                });
                if (resource?.object_) owners.add(String(resource.object_));
            }
            if (!owners.size) {
                for (const object of Entry.container.getAllObjects?.() || []) {
                    try {
                        if (bindingTokenInObject(plan, object) === token) {
                            owners.add(String(object.id));
                        }
                    } catch {}
                }
            }
            if (owners.size !== 1) continue;
            const [objectId] = owners;
            const object = Entry.container.getObject(objectId);
            if (!object) continue;
            if (sceneId !== null && String(object.scene?.id || '') !== String(sceneId)) continue;
            maps.objectMetrics = objectMetricsFor(object);
            const boundServicePlan = instantiateObjectPlan(plan, maps);
            Object.defineProperty(boundServicePlan, '__candidateAliases', {
                value: savedAliases(packageState, maps, object),
            });
            return {
                objectId,
                token,
                maps,
                plan: boundServicePlan,
                existing: true,
            };
        }
        return null;
    };
    const restoredServiceMessage = (label) => {
        const language = globalThis.Lang?.type;
        const messages = {
            ko: `${label} 오브젝트는 플러그인 블록이 남아 있어 복원했습니다.`,
            en: `${label} was restored because plugin blocks still use it.`,
            jp: `プラグインブロックが使用中のため、${label}を復元しました。`,
            vn: `${label} đã được khôi phục vì khối plugin vẫn đang sử dụng.`,
        };
        return messages[language] || messages.ko;
    };
    const restoreMissingProjectService = (
        packageState,
        groupWithPrevious = false,
        referencesOf = externalPublicReferences,
    ) => {
        const Entry = globalThis.Entry;
        const service = packageState.plan.projectService;
        if (!service || packageState.active) return 'NO_CHANGE';
        const references = referencesOf(packageState);
        if (!references.count) return 'NO_CHANGE';
        const selectedSceneId = String(Entry.scene?.selectedScene?.id || '');
        if (!selectedSceneId) return 'NO_CHANGE';

        let objectBinding;
        try {
            objectBinding = serviceBindingFor(packageState, references.tokens, selectedSceneId);
        } catch {
            packageState.lastLifecycleOutcome = 'SERVICE_RESTORE_BINDING_UNREADABLE';
            return 'FAILED';
        }
        if (!objectBinding) return 'NO_CHANGE';
        if (!ensureProjectServiceCommands()) return 'FAILED';
        let bundle;
        try {
            bundle = prepareProjectServiceBundle(packageState, objectBinding);
        } catch {
            return 'FAILED';
        }
        if (!bundle) return 'NO_CHANGE';

        let missingFunction = false;
        const inspect = (node) => {
            if (
                typeof node.type === 'string' &&
                node.type.startsWith('func_') &&
                !Entry.variableContainer.getFunction(node.type.slice(5))
            )
                missingFunction = true;
        };
        for (const adapter of bundle.adapters) walkData(adapter.threads, inspect);
        for (const object of bundle.objects) walkData(JSON.parse(object.model.script), inspect);
        if (missingFunction) {
            packageState.lastLifecycleOutcome = 'SERVICE_RESTORE_DEPENDENCY_MISSING';
            return 'FAILED';
        }
        const historyBefore = Entry.stateManager.getUndoStack();
        const redoBefore = Entry.stateManager.redoStack_.slice();
        packageState.active = true;
        try {
            const result = Entry.do(PROJECT_SERVICE_ADD_COMMAND, jsonClone(bundle));
            result?.isPass?.(groupWithPrevious);
            if (
                bundle.objects.some((object) => !Entry.container.getObject(object.model.id)) ||
                Entry.stateManager.getUndoStack().length !== historyBefore.length + 1
            ) {
                throw new Error('ENTRY_PROJECT_SERVICE_RESTORE_FAILED');
            }

            const leadOnly =
                !bundle.messages.length &&
                !bundle.adapters.length &&
                bundle.objects.every((object) => serviceLeadId(object.model.id));
            const label = localizedServiceLabel(service.labels);
            if (!leadOnly) Entry.toast?.warning?.(label, restoredServiceMessage(label));
            packageState.lastLifecycleOutcome = leadOnly ? 'SERVICE_LEAD_ADDED' : 'SERVICE_RESTORED';
            return 'RESTORED';
        } catch {
            const stack = Entry.stateManager.getUndoStack();
            if (
                stack.length === historyBefore.length + 1 &&
                historyBefore.every((state, index) => stack[index] === state)
            ) {
                stack.at(-1).isPass = false;
                Entry.stateManager.undo();
                Entry.stateManager.redoStack_ = redoBefore;
            }
            packageState.lastLifecycleOutcome = 'SERVICE_RESTORE_FAILED';
            return 'FAILED';
        } finally {
            packageState.active = false;
        }
    };

    const ensureServiceLeadObjects = (packageState) => {
        const Entry = globalThis.Entry;
        const plan = packageState.plan;
        const service = plan?.projectService;
        if (!serviceHasLead(service) || packageState.active) return 'NO_CHANGE';
        const sequences = serviceFunctionSequences(plan);
        if (
            !sequences?.lead?.length ||
            sequences.lead.some((id) => !Entry.variableContainer.getFunction?.(id))
        )
            return 'NO_CHANGE';
        const all = Entry.container.getAllObjects?.() || [];
        const sceneOf = (object) => String(object?.scene?.id || '');
        const scenes = [
            ...new Set(all.filter((object) => serviceObjectMatches(object, plan)).map(sceneOf)),
        ].filter(Boolean);
        const missing = scenes.filter(
            (sceneId) =>
                !all.some(
                    (object) => serviceLeadObjectBelongsTo(object, service) && sceneOf(object) === sceneId,
                ),
        );
        if (!missing.length) return 'NO_CHANGE';
        if (!ensureProjectServiceCommands()) return 'FAILED';
        const objects = Entry.container.objects_ || [];
        const placed = missing
            .map((sceneId) => [sceneId, objects.findIndex((object) => sceneOf(object) === sceneId)])
            .filter(([, index]) => index >= 0)
            .sort((left, right) => left[1] - right[1]);

        const bundle = {
            messages: [],
            adapters: [],
            objects: placed.map(([sceneId, index], order) => ({
                model: serviceLeadObjectModel(plan, serviceLeadObjectIdForScene(service, sceneId), sceneId),
                index: index + order,
            })),
        };
        if (
            !bundle.objects.length ||
            new Set(bundle.objects.map((item) => item.model.id)).size !== bundle.objects.length
        )
            return 'NO_CHANGE';
        const historyBefore = Entry.stateManager.getUndoStack();
        const redoBefore = Entry.stateManager.redoStack_.slice();
        packageState.active = true;
        try {
            const result = Entry.do(PROJECT_SERVICE_ADD_COMMAND, jsonClone(bundle));
            result?.isPass?.(false);
            if (
                bundle.objects.some((object) => !Entry.container.getObject(object.model.id)) ||
                Entry.stateManager.getUndoStack().length !== historyBefore.length + 1
            ) {
                throw new Error('ENTRY_PROJECT_SERVICE_LEAD_FAILED');
            }
            packageState.lastLifecycleOutcome = 'SERVICE_LEAD_ADDED';
            return 'RESTORED';
        } catch {
            const stack = Entry.stateManager.getUndoStack();
            if (
                stack.length === historyBefore.length + 1 &&
                historyBefore.every((state, index) => stack[index] === state)
            ) {
                stack.at(-1).isPass = false;
                Entry.stateManager.undo();
                Entry.stateManager.redoStack_ = redoBefore;
            }
            packageState.lastLifecycleOutcome = 'SERVICE_LEAD_FAILED';
            return 'FAILED';
        } finally {
            packageState.active = false;
        }
    };
    const rollbackLifecycleCommands = (historyBefore, redoBefore) => {
        const Entry = globalThis.Entry;
        const stack = Entry.stateManager.undoStack_;
        if (
            !Array.isArray(stack) ||
            stack.length < historyBefore.length ||
            historyBefore.some((state, index) => stack[index] !== state)
        )
            return false;
        while (stack.length > historyBefore.length) {
            stack.at(-1).isPass = false;
            Entry.stateManager.undo();
        }
        Entry.stateManager.redoStack_ = redoBefore.slice();
        return true;
    };
    const migrateLegacyHostServices = (packageState, referencesOf = externalPublicReferences) => {
        const Entry = globalThis.Entry;
        if (packageState.active || !referencesOf(packageState).count) return 'NO_CHANGE';
        let migration;
        try {
            migration = prepareLegacyHostServiceMigration(packageState);
        } catch {
            packageState.lastLifecycleOutcome = 'HOST_SERVICE_MIGRATION_FAILED';
            return 'FAILED';
        }
        if (!migration) return 'NO_CHANGE';
        if (!ensureProjectServiceCommands()) return 'FAILED';
        const historyBefore = Entry.stateManager.getUndoStack();
        const redoBefore = Entry.stateManager.redoStack_.slice();
        packageState.active = true;
        try {
            Entry.do(PROJECT_SERVICE_REMOVE_COMMAND, jsonClone(migration.remove));
            const result = Entry.do(PROJECT_SERVICE_ADD_COMMAND, jsonClone(migration.add));
            result?.isPass?.(true);
            const history = Entry.stateManager.getUndoStack();
            const legacyRemains = migration.remove.objects.some((item) => {
                const service = packageState.plan.hostServices.find((candidate) =>
                    hostServiceObjectBelongsTo(item.model, candidate),
                );
                const object = Entry.container.getObject(item.model.id);
                const sampleMessageId = packageState.plan.projectService?.sampleMessageId;

                if (!service || !object) return false;
                const isProbe =
                    String(object.id || '') ===
                    hostServiceIdsForScene(service, String(object.scene?.id || '')).probeObjectId;
                return (
                    HOST_CLOCK_REPLACEABLE.some((variant) =>
                        hostServiceObjectMatches(object, service, null, variant),
                    ) ||
                    Boolean(
                        sampleMessageId &&
                        isProbe &&
                        hostServiceObjectMatches(object, service, sampleMessageId, HOST_CLOCK_NOMINAL),
                    )
                );
            });
            const embeddedLegacyRemains = migration.remove.objects.some((item) => {
                const object = Entry.container.getObject(item.model.id);
                return (
                    object &&
                    serviceObjectBelongsTo(item.model, packageState.plan.projectService) &&
                    legacyEmbeddedServiceObjectMatches(object, packageState.plan)
                );
            });
            if (
                history.length !== historyBefore.length + 2 ||
                legacyRemains ||
                embeddedLegacyRemains ||
                !projectServiceBundleIsPresent(migration.add)
            ) {
                throw new Error('ENTRY_HOST_SERVICE_MIGRATION_INCOMPLETE');
            }
            packageState.lastLifecycleOutcome = 'HOST_SERVICE_MIGRATED';
            return 'MIGRATED';
        } catch {
            rollbackLifecycleCommands(historyBefore, redoBefore);
            packageState.lastLifecycleOutcome = 'HOST_SERVICE_MIGRATION_FAILED';
            return 'FAILED';
        } finally {
            packageState.active = false;
        }
    };

    return {
        serviceCallMatches,
        captureOwnedServiceBundle,
        restoreMissingProjectService,
        ensureServiceLeadObjects,
        rollbackLifecycleCommands,
        migrateLegacyHostServices,
    };
});
