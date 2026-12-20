'use strict';

globalThis[Symbol.for('entryroot.block-data.editor/1')].define?.('service-host', (bindings, link) => {
    const {
        canonical,
        jsonClone,
        modelId,
        pluginMenu,
        currentPresentationPlans,
        planMaterializedByIds,
        stateResource,
        localizedServiceLabel,
        serviceMessageIds,
        serviceObjectBelongsTo,
        hostServiceIdsForScene,
        hostMessageBelongsTo,
        hostServiceObjectBelongsTo,
        hostServiceHasStandaloneResources,
        hostServiceCanUseProjectScheduler,
        legacyProjectSampleHostService,
        legacyEmbeddedHostServices,
        HOST_CLOCK_NOMINAL,
        HOST_CLOCK_RETIRED_SHAPES,
        HOST_CLOCK_REPLACEABLE,
        hostServiceObjectModel,
        hostServiceObjectMatches,
        clockShapeOf,
    } = bindings;
    let serviceObjectModel,
        serviceRuntimeContractReady,
        serviceObjectMatches,
        legacyEmbeddedServiceObjectMatches;
    link((ports) => {
        ({
            serviceObjectModel,
            serviceRuntimeContractReady,
            serviceObjectMatches,
            legacyEmbeddedServiceObjectMatches,
        } = ports);
    });

    const hostRuntimeContractReady = (service) => {
        const block = globalThis.Entry?.block;
        const sameMap = (schema, expected) => canonical(schema?.paramsKeyMap || {}) === canonical(expected);
        const stopOptions = block?.stop_object?.params?.[0]?.options || [];
        return (
            service.recipe === 'entryroot.host-service.native-motion-first-step/v1' &&
            block?.when_run_button_click?.event === 'start' &&
            block?.when_scene_start?.event === 'when_scene_start' &&
            block?.when_message_cast?.event === 'when_message_cast' &&
            block?.repeat_inf?.skeleton === 'basic_loop' &&
            block?.boolean_basic_operator?.skeleton === 'basic_boolean_field' &&
            block?.message_cast?.skeleton === 'basic' &&
            block?.message_cast_wait?.skeleton === 'basic' &&
            block?.stop_object?.skeleton === 'basic' &&
            stopOptions.some((option) => option?.[1] === 'thisOnly') &&
            sameMap(block.message_cast, { VALUE: 0 }) &&
            sameMap(block.message_cast_wait, { VALUE: 0 }) &&
            sameMap(block.stop_object, { TARGET: 0 }) &&
            sameMap(block.locate_xy, { VALUE1: 0, VALUE2: 1 }) &&
            sameMap(block.move_xy_time, { VALUE1: 0, VALUE2: 1, VALUE3: 2 }) &&
            sameMap(block.set_variable, { VARIABLE: 0, VALUE: 1 }) &&
            sameMap(block.coordinate_object, { VALUE: 1, COORDINATE: 3 }) &&
            sameMap(block.quotient_and_mod, { LEFTHAND: 1, RIGHTHAND: 3, OPERATOR: 5 }) &&
            sameMap(block.direction_absolute, { VALUE: 0 })
        );
    };
    const hostStateResourceMatches = (resource, state) => {
        const model = resource?.toJSON?.() || resource;
        return Boolean(
            model &&
            (model.object ?? resource?.object_) == null &&
            String(model.id ?? resource?.id_ ?? '') === state.entryId &&
            String(model.name ?? resource?.name_ ?? '') === state.name &&
            String(model.variableType ?? resource?.variableType_ ?? '') === state.kind,
        );
    };
    const hostServiceMessageName = (service, role) =>
        `${localizedServiceLabel(service.labels)} · ${role === 'reset' ? '재설정' : '측정'}`;
    const sameHostService = (left, right) =>
        [
            'capability',
            'recipe',
            'stateEntryId',
            'controllerObjectId',
            'probeObjectId',
            'resetMessageId',
            'sampleMessageId',
        ].every((key) => left?.[key] === right?.[key]);
    const hostServiceHasProjectScheduler = (service, sceneId) => {
        const Entry = globalThis.Entry;
        const functionIds = Object.keys(Entry?.variableContainer?.functions_ || {});
        return currentPresentationPlans(pluginMenu()).some((plan) => {
            const provided = plan.hostServices.find((item) => sameHostService(item, service));
            if (
                !provided ||
                !hostServiceCanUseProjectScheduler(plan, provided) ||
                !planMaterializedByIds(plan, functionIds) ||
                !serviceRuntimeContractReady(plan.projectService)
            )
                return false;
            const messagesReady = serviceMessageIds(plan.projectService).every((id) =>
                Entry.variableContainer.getMessage(id),
            );
            const objects = (Entry.container.getAllObjects?.() || []).filter(
                (object) =>
                    String(object?.scene?.id || '') === String(sceneId) && serviceObjectMatches(object, plan),
            );
            return messagesReady && objects.length === 1;
        });
    };
    const missingHostServices = (packageState, allowProjectScheduler) => {
        const Entry = globalThis.Entry;
        const services = packageState.plan.hostServices;
        if (!services.length) return [];
        const selectedSceneId = String(Entry.scene?.selectedScene?.id || '');
        if (!selectedSceneId) throw new Error('ENTRY_HOST_SERVICE_SCENE_NOT_SELECTED');
        const scenes = (Entry.scene?.getScenes?.() || [])
            .map((scene) => String(scene?.id || ''))
            .filter(Boolean);
        if (!scenes.includes(selectedSceneId)) {
            throw new Error('ENTRY_HOST_SERVICE_SCENE_NOT_SELECTED');
        }
        const missing = [];
        for (const service of services) {
            if (!hostRuntimeContractReady(service)) {
                throw new Error('ENTRY_HOST_SERVICE_CONTRACT_CHANGED');
            }
            const state = packageState.plan.dependencyState.find(
                (item) => item.entryId === service.stateEntryId,
            );
            const stateResourceValue = state && stateResource(state);
            if (stateResourceValue && !hostStateResourceMatches(stateResourceValue, state)) {
                throw new Error('ENTRY_HOST_SERVICE_STATE_CHANGED');
            }
            const relatedObjects = (Entry.container.getAllObjects?.() || []).filter((object) =>
                hostServiceObjectBelongsTo(object, service),
            );
            const relatedMessages = (Entry.variableContainer.messages_ || []).filter((message) =>
                hostMessageBelongsTo(modelId(message), service),
            );
            if (
                allowProjectScheduler &&
                (hostServiceCanUseProjectScheduler(packageState.plan, service) ||
                    hostServiceHasProjectScheduler(service, selectedSceneId)) &&
                !relatedObjects.length &&
                !relatedMessages.length
            )
                continue;
            if (relatedObjects.some((object) => !hostServiceObjectMatches(object, service))) {
                throw new Error('ENTRY_HOST_SERVICE_OBJECT_CHANGED');
            }

            const checked = new Set(relatedObjects);
            const matches = (object) => checked.has(object) || hostServiceObjectMatches(object, service);
            let completeScenes = 0;
            for (const sceneId of scenes) {
                const ids = hostServiceIdsForScene(service, sceneId);
                const controller = Entry.container.getObject(ids.controllerObjectId);
                const probe = Entry.container.getObject(ids.probeObjectId);
                const reset = Entry.variableContainer.getMessage(ids.resetMessageId);
                const sample = Entry.variableContainer.getMessage(ids.sampleMessageId);
                const present = [controller, probe, reset, sample].filter(Boolean).length;
                if (present && present !== 4) {
                    throw new Error('ENTRY_HOST_SERVICE_PARTIAL');
                }
                if (!present) continue;
                if (
                    !matches(controller) ||
                    !matches(probe) ||
                    reset.name !== hostServiceMessageName(service, 'reset') ||
                    sample.name !== hostServiceMessageName(service, 'sample')
                ) {
                    throw new Error('ENTRY_HOST_SERVICE_CHANGED');
                }
                completeScenes += 1;
            }
            const allowedObjectIds = new Set(
                scenes.flatMap((sceneId) => {
                    const ids = hostServiceIdsForScene(service, sceneId);
                    return [ids.controllerObjectId, ids.probeObjectId];
                }),
            );
            const allowedMessageIds = new Set(
                scenes.flatMap((sceneId) => {
                    const ids = hostServiceIdsForScene(service, sceneId);
                    return [ids.resetMessageId, ids.sampleMessageId];
                }),
            );
            if (
                relatedObjects.some((object) => !allowedObjectIds.has(String(object.id))) ||
                relatedMessages.some((message) => !allowedMessageIds.has(modelId(message)))
            ) {
                throw new Error('ENTRY_HOST_SERVICE_CHANGED');
            }
            if ((stateResourceValue && completeScenes === 0) || (!stateResourceValue && completeScenes > 0)) {
                throw new Error('ENTRY_HOST_SERVICE_PARTIAL');
            }
            const selectedIds = hostServiceIdsForScene(service, selectedSceneId);
            const selectedPresent = [
                Entry.container.getObject(selectedIds.controllerObjectId),
                Entry.container.getObject(selectedIds.probeObjectId),
                Entry.variableContainer.getMessage(selectedIds.resetMessageId),
                Entry.variableContainer.getMessage(selectedIds.sampleMessageId),
            ].filter(Boolean).length;
            if (selectedPresent === 4) continue;
            if (selectedPresent) throw new Error('ENTRY_HOST_SERVICE_PARTIAL');
            missing.push({ service, selectedIds, selectedSceneId });
        }
        return missing;
    };
    const prepareHostServiceBundle = (packageState, allowProjectScheduler = false) => {
        const Entry = globalThis.Entry;
        const messages = [];
        const objects = [];
        for (const { service, selectedIds, selectedSceneId } of missingHostServices(
            packageState,
            allowProjectScheduler,
        )) {
            messages.push(
                {
                    id: selectedIds.resetMessageId,
                    name: hostServiceMessageName(service, 'reset'),
                },
                {
                    id: selectedIds.sampleMessageId,
                    name: hostServiceMessageName(service, 'sample'),
                },
            );
            const index = Entry.container.objects_?.length || 0;
            objects.push(
                {
                    model: hostServiceObjectModel(service, 'controller', selectedSceneId),
                    index,
                },
                {
                    model: hostServiceObjectModel(service, 'probe', selectedSceneId),
                    index: index + 1,
                },
            );
        }
        return messages.length || objects.length ? { messages, objects, adapters: [] } : null;
    };
    const hostSignalsMatch = (messages, service, ids) => {
        const matches = (id, role) => {
            const rows = messages.filter((item) => modelId(item) === id);
            return rows.length === 1 && rows[0].name === hostServiceMessageName(service, role);
        };
        return matches(ids.resetMessageId, 'reset') && matches(ids.sampleMessageId, 'sample');
    };

    const upgradeStoredClocks = (artifact, states) => {
        const clocks = new Set();
        const functionIds = (artifact.functions || []).map((f) => f.id);
        let changed = false;
        for (const { plan } of states) {
            if (!plan?.hostServices?.length || !planMaterializedByIds(plan, functionIds)) continue;
            for (const service of plan.hostServices) {
                if (clocks.has(service.stateEntryId)) continue;
                const state = plan.dependencyState.find((item) => item.entryId === service.stateEntryId);
                const variables = (artifact.variables || []).filter(
                    (item) => item.id === service.stateEntryId,
                );
                if (!state || variables.length !== 1 || !hostStateResourceMatches(variables[0], state))
                    continue;
                clocks.add(service.stateEntryId);
                const byScene = new Map();
                for (const object of artifact.objects) {
                    if (!hostServiceObjectBelongsTo(object, service)) continue;
                    if (!byScene.has(object.scene)) byScene.set(object.scene, []);
                    byScene.get(object.scene).push(object);
                }
                for (const [scene, pair] of byScene) {
                    if (pair.length !== 2 || !scene || !artifact.scenes?.some((s) => s.id === scene))
                        continue;
                    const ids = hostServiceIdsForScene(service, scene);
                    const probe = pair.find((obj) => obj.id === ids.probeObjectId);
                    const controller = pair.find((obj) => obj.id === ids.controllerObjectId);
                    if (!probe || !controller || !hostSignalsMatch(artifact.messages, service, ids)) continue;
                    const sample = clockShapeOf(probe, service, ids);
                    const known = Object.values(HOST_CLOCK_RETIRED_SHAPES).filter(
                        (row) => row.probe === sample,
                    );
                    if (!known.length) continue;
                    const main = clockShapeOf(controller, service, ids);
                    if (!known.some((row) => row.controller === main)) continue;
                    const a = hostServiceObjectModel(service, 'controller', scene);
                    const b = hostServiceObjectModel(service, 'probe', scene);
                    controller.script = a.script;
                    probe.script = b.script;
                    changed = true;
                }
            }
        }
        return changed;
    };
    const prepareLegacyHostServiceMigration = (packageState) => {
        const Entry = globalThis.Entry;
        const remove = { messages: [], objects: [], adapters: [] };
        const add = { messages: [], objects: [], adapters: [] };
        for (const service of packageState.plan.hostServices) {
            if (!legacyProjectSampleHostService(packageState.plan, service)) continue;
            const relatedObjects = (Entry.container.getAllObjects?.() || []).filter((object) =>
                hostServiceObjectBelongsTo(object, service),
            );
            const relatedMessages = (Entry.variableContainer.messages_ || []).filter((message) =>
                hostMessageBelongsTo(modelId(message), service),
            );

            const legacy = relatedObjects.filter(
                (object) =>
                    String(object.id) ===
                        hostServiceIdsForScene(service, String(object.scene?.id || '')).probeObjectId &&
                    hostServiceObjectMatches(
                        object,
                        service,
                        packageState.plan.projectService.sampleMessageId,
                        HOST_CLOCK_NOMINAL,
                    ),
            );
            if (!legacy.length) continue;
            if (relatedMessages.length || legacy.length !== relatedObjects.length) {
                throw new Error('ENTRY_HOST_SERVICE_LEGACY_MIXED');
            }
            const state = packageState.plan.dependencyState.find(
                (item) => item.entryId === service.stateEntryId,
            );
            if (!state || !hostStateResourceMatches(stateResource(state), state)) {
                throw new Error('ENTRY_HOST_SERVICE_LEGACY_STATE_CHANGED');
            }
            const scenes = new Set();
            for (const object of legacy.slice().sort((left, right) => left.getIndex() - right.getIndex())) {
                const model = jsonClone(object.toJSON());
                const sceneId = String(object.scene?.id || model.scene || '');
                const ids = hostServiceIdsForScene(service, sceneId);
                if (
                    !sceneId ||
                    scenes.has(sceneId) ||
                    String(object.id) !== ids.probeObjectId ||
                    Entry.container.getObject(ids.controllerObjectId) ||
                    Entry.variableContainer.getMessage(ids.resetMessageId) ||
                    Entry.variableContainer.getMessage(ids.sampleMessageId)
                ) {
                    throw new Error('ENTRY_HOST_SERVICE_LEGACY_CHANGED');
                }
                scenes.add(sceneId);
                const index = object.getIndex();
                remove.objects.push({ model, index });
                add.messages.push(
                    { id: ids.resetMessageId, name: hostServiceMessageName(service, 'reset') },
                    { id: ids.sampleMessageId, name: hostServiceMessageName(service, 'sample') },
                );
                add.objects.push(
                    { model: hostServiceObjectModel(service, 'controller', sceneId), index },
                    { model: hostServiceObjectModel(service, 'probe', sceneId), index: index + 1 },
                );
            }
        }

        for (const service of packageState.plan.hostServices) {
            const relatedObjects = (Entry.container.getAllObjects?.() || []).filter((object) =>
                hostServiceObjectBelongsTo(object, service),
            );
            const byScene = new Map();
            for (const object of relatedObjects) {
                const sceneId = String(object.scene?.id || '');
                if (!byScene.has(sceneId)) byScene.set(sceneId, []);
                byScene.get(sceneId).push(object);
            }
            const replacements = [];
            for (const [sceneId, objects] of byScene) {
                if (!sceneId || objects.length !== 2) continue;
                const ids = hostServiceIdsForScene(service, sceneId);
                const controller = objects.find((object) => String(object.id) === ids.controllerObjectId);
                const probe = objects.find((object) => String(object.id) === ids.probeObjectId);
                if (
                    !controller ||
                    !probe ||
                    hostServiceObjectMatches(controller, service) ||
                    !hostSignalsMatch(Entry.variableContainer.messages_ || [], service, ids)
                )
                    continue;
                if (
                    !HOST_CLOCK_REPLACEABLE.some(
                        (variant) =>
                            hostServiceObjectMatches(controller, service, null, variant) &&
                            (hostServiceObjectMatches(probe, service, null, variant) ||
                                (HOST_CLOCK_RETIRED_SHAPES[variant] &&
                                    hostServiceObjectMatches(probe, service))),
                    )
                )
                    continue;
                replacements.push(['controller', controller, sceneId], ['probe', probe, sceneId]);
            }
            if (!replacements.length) continue;
            const state = packageState.plan.dependencyState.find(
                (item) => item.entryId === service.stateEntryId,
            );
            if (!state || !hostStateResourceMatches(stateResource(state), state)) {
                throw new Error('ENTRY_HOST_SERVICE_LEGACY_STATE_CHANGED');
            }

            for (const [role, object, sceneId] of replacements.sort(
                (left, right) => left[1].getIndex() - right[1].getIndex(),
            )) {
                const index = object.getIndex();
                remove.objects.push({ model: jsonClone(object.toJSON()), index });
                add.objects.push({ model: hostServiceObjectModel(service, role, sceneId), index });
            }
        }
        const embedded = legacyEmbeddedHostServices(packageState.plan);
        if (embedded.length) {
            const service = packageState.plan.projectService;
            const serviceObjects = (Entry.container.getAllObjects?.() || []).filter((object) =>
                serviceObjectBelongsTo(object, service),
            );
            const legacy = serviceObjects
                .filter((object) => legacyEmbeddedServiceObjectMatches(object, packageState.plan))
                .sort((left, right) => left.getIndex() - right.getIndex());
            if (legacy.length && legacy.length !== serviceObjects.length) {
                throw new Error('ENTRY_HOST_SERVICE_LEGACY_MIXED');
            }
            if (legacy.length && embedded.some(hostServiceHasStandaloneResources)) {
                throw new Error('ENTRY_HOST_SERVICE_LEGACY_MIXED');
            }
            for (const hostService of legacy.length ? embedded : []) {
                const state = packageState.plan.dependencyState.find(
                    (item) => item.entryId === hostService.stateEntryId,
                );
                if (!state || !hostStateResourceMatches(stateResource(state), state)) {
                    throw new Error('ENTRY_HOST_SERVICE_LEGACY_STATE_CHANGED');
                }
            }
            legacy.forEach((object, objectIndex) => {
                const model = jsonClone(object.toJSON());
                const sceneId = String(object.scene?.id || model.scene || '');
                if (!sceneId) throw new Error('ENTRY_HOST_SERVICE_LEGACY_CHANGED');
                const index = object.getIndex() + objectIndex * embedded.length * 2;
                remove.objects.push({ model, index: object.getIndex() });
                add.objects.push({
                    model: serviceObjectModel(packageState.plan, String(object.id), sceneId),
                    index,
                });
                embedded.forEach((hostService, hostIndex) => {
                    const ids = hostServiceIdsForScene(hostService, sceneId);
                    add.messages.push(
                        { id: ids.resetMessageId, name: hostServiceMessageName(hostService, 'reset') },
                        { id: ids.sampleMessageId, name: hostServiceMessageName(hostService, 'sample') },
                    );
                    add.objects.push(
                        {
                            model: hostServiceObjectModel(hostService, 'controller', sceneId),
                            index: index + 1 + hostIndex * 2,
                        },
                        {
                            model: hostServiceObjectModel(hostService, 'probe', sceneId),
                            index: index + 2 + hostIndex * 2,
                        },
                    );
                });
            });
        }
        return remove.objects.length ? { remove, add } : null;
    };

    return {
        hostServiceMessageName,
        hostServiceHasProjectScheduler,
        missingHostServices,
        prepareHostServiceBundle,
        upgradeStoredClocks,
        prepareLegacyHostServiceMigration,
    };
});
