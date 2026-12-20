'use strict';

globalThis[Symbol.for('entryroot.block-data.editor/1')].define?.('service-lifecycle', (bindings) => {
    const {
        JSON,
        canonical,
        jsonClone,
        objectHasSameThread,
        planMaterializedByIds,
        nativeAdapterConfiguration,
        configureNativeAdapterCompiler,
        localizedServiceLabel,
        serviceMessageIds,
        serviceAdapterKinds,
        serviceObjectBelongsTo,
        serviceHasLead,
        serviceLeadObjectBelongsTo,
        serviceLeadObjectIdForScene,
        serviceObjectIdForScene,
        hostServiceIdsForScene,
        hostMessageBelongsTo,
        hostServiceObjectBelongsTo,
        legacyEmbeddedHostServices,
        hostScriptShape,
        hostServiceObjectModel,
        hostServiceMessageName,
        upgradeStoredClocks,
        serviceObjectModel,
        serviceLeadObjectModel,
        serviceAdapterModel,
        serviceRuntimeContractReady,
        serviceSourceThread,
        serviceThreadKind,
        serviceObjectMatches,
        artifactServiceObjectMatches,
    } = bindings;

    const ensureHostServiceArtifactMigration = (packageStates) => {
        const owner = globalThis[Symbol.for('entryroot.artifact-compiler/1')];
        if (owner?.contract !== 'entryroot.artifact-compiler/1' || typeof owner.register !== 'function')
            return false;
        const states = [...(packageStates?.values?.() || [])];
        return owner.register({
            id: 'entryroot.host-service-artifact-migration/v1',
            immutable: true,
            transform(artifact) {
                return { artifact, detail: { status: 'UNCHANGED' } };
            },
            reproject(artifact) {
                if (!Array.isArray(artifact?.objects) || !Array.isArray(artifact?.messages)) {
                    return { artifact, changed: false, detail: { status: 'UNCHANGED' } };
                }
                let changed = upgradeStoredClocks(artifact, states);
                for (const packageState of states) {
                    const plan = packageState.plan;
                    const hostServices = legacyEmbeddedHostServices(plan);
                    if (!plan?.projectService || !hostServices.length) continue;
                    const serviceIndexes = artifact.objects
                        .map((object, index) =>
                            serviceObjectBelongsTo(object, plan.projectService) ? index : -1,
                        )
                        .filter((index) => index >= 0);
                    const legacyIndexes = serviceIndexes.filter((index) =>
                        artifactServiceObjectMatches(artifact.objects[index], plan, hostServices),
                    );
                    if (!legacyIndexes.length) continue;
                    if (legacyIndexes.length !== serviceIndexes.length) {
                        throw new Error('ENTRY_HOST_SERVICE_LEGACY_MIXED');
                    }
                    if (
                        hostServices.some(
                            (hostService) =>
                                artifact.objects.some((object) =>
                                    hostServiceObjectBelongsTo(object, hostService),
                                ) ||
                                artifact.messages.some((message) =>
                                    hostMessageBelongsTo(message.id, hostService),
                                ),
                        )
                    )
                        throw new Error('ENTRY_HOST_SERVICE_LEGACY_MIXED');
                    let inserted = 0;
                    for (const originalIndex of legacyIndexes) {
                        const index = originalIndex + inserted;
                        const legacy = artifact.objects[index];
                        const sceneId = String(legacy.scene || '');
                        if (!sceneId) throw new Error('ENTRY_HOST_SERVICE_LEGACY_CHANGED');
                        artifact.objects[index] = serviceObjectModel(plan, String(legacy.id), sceneId);
                        const addedObjects = [];
                        for (const hostService of hostServices) {
                            const ids = hostServiceIdsForScene(hostService, sceneId);
                            if (
                                artifact.objects.some((object) =>
                                    [ids.controllerObjectId, ids.probeObjectId].includes(object.id),
                                ) ||
                                artifact.messages.some((message) =>
                                    [ids.resetMessageId, ids.sampleMessageId].includes(message.id),
                                )
                            )
                                throw new Error('ENTRY_HOST_SERVICE_LEGACY_MIXED');
                            artifact.messages.push(
                                {
                                    id: ids.resetMessageId,
                                    name: hostServiceMessageName(hostService, 'reset'),
                                },
                                {
                                    id: ids.sampleMessageId,
                                    name: hostServiceMessageName(hostService, 'sample'),
                                },
                            );
                            addedObjects.push(
                                hostServiceObjectModel(hostService, 'controller', sceneId),
                                hostServiceObjectModel(hostService, 'probe', sceneId),
                            );
                        }
                        artifact.objects.splice(index + 1, 0, ...addedObjects);
                        inserted += addedObjects.length;
                    }
                    changed = true;
                }
                return {
                    artifact,
                    changed,
                    detail: { status: changed ? 'MIGRATED' : 'UNCHANGED' },
                };
            },
        });
    };
    // 서비스에 필요한 객체와 신호는 현재 장면을 기준으로 묶는다.
    const prepareProjectServiceBundle = (packageState, objectBinding) => {
        const Entry = globalThis.Entry;
        const plan = objectBinding?.plan || packageState.plan;
        const service = plan.projectService;
        if (!service) return null;
        if (!objectBinding || !serviceRuntimeContractReady(service)) {
            throw new Error('ENTRY_PROJECT_SERVICE_CONTRACT_CHANGED');
        }
        const messageIds = serviceMessageIds(service);
        const existingMessages = messageIds.map((id) => Entry.variableContainer.getMessage(id));
        if (existingMessages.some(Boolean) && !existingMessages.every(Boolean)) {
            throw new Error('ENTRY_PROJECT_SERVICE_PARTIAL');
        }
        const target = Entry.container.getObject(objectBinding.objectId);
        if (!target?.script?.getThreads) {
            throw new Error('ENTRY_PROJECT_SERVICE_TARGET_MISSING');
        }
        const sceneId = String(target.scene?.id || '');
        if (!sceneId) throw new Error('ENTRY_PROJECT_SERVICE_SCENE_MISSING');
        const serviceObjects = (Entry.container.getAllObjects?.() || []).filter((candidate) =>
            serviceObjectBelongsTo(candidate, service),
        );
        if (serviceObjects.some((candidate) => !serviceObjectMatches(candidate, plan))) {
            throw new Error('ENTRY_PROJECT_SERVICE_OBJECT_CHANGED');
        }
        const object = serviceObjects.find((candidate) => String(candidate.scene?.id || '') === sceneId);
        if (serviceObjects.filter((candidate) => String(candidate.scene?.id || '') === sceneId).length > 1)
            throw new Error('ENTRY_PROJECT_SERVICE_OBJECT_AMBIGUOUS');
        const kinds = new Map();
        for (const thread of target.script.getThreads()) {
            const kind = serviceThreadKind(thread, plan);
            if (!kind) continue;
            if (kinds.has(kind)) throw new Error('ENTRY_PROJECT_SERVICE_ADAPTER_AMBIGUOUS');
            kinds.set(kind, thread);
        }
        const expectedKinds = serviceAdapterKinds(plan);
        const needsAdapter = expectedKinds.some((kind) => !kinds.has(kind));
        if (kinds.size && needsAdapter) throw new Error('ENTRY_PROJECT_SERVICE_ADAPTER_PARTIAL');
        const labels = service.labels;
        const serviceName = localizedServiceLabel(labels);
        const messages = existingMessages.every(Boolean)
            ? []
            : messageIds.map((id) => ({
                  id,
                  name:
                      id === service.sampleMessageId
                          ? `${serviceName} · 동기화`
                          : id === service.sampleGate?.leadMessageId
                            ? `${serviceName} · 매 틱`
                            : `${serviceName} · 적용`,
              }));

        const lead =
            serviceHasLead(service) &&
            !(Entry.container.getAllObjects?.() || []).some(
                (candidate) =>
                    serviceLeadObjectBelongsTo(candidate, service) &&
                    String(candidate.scene?.id || '') === sceneId,
            );
        const leadIndex = (Entry.container.objects_ || []).findIndex(
            (candidate) => String(candidate.scene?.id || '') === sceneId,
        );
        const bundle = {
            messages,
            objects: [
                ...(object
                    ? []
                    : [
                          {
                              model: serviceObjectModel(
                                  plan,
                                  serviceObjectIdForScene(service, sceneId),
                                  sceneId,
                              ),
                              index: Entry.container.objects_?.length || 0,
                          },
                      ]),
                ...(lead
                    ? [
                          {
                              model: serviceLeadObjectModel(
                                  plan,
                                  serviceLeadObjectIdForScene(service, sceneId),
                                  sceneId,
                              ),
                              index: Math.max(0, leadIndex),
                          },
                      ]
                    : []),
            ],
            adapters: (needsAdapter ? [serviceAdapterModel(plan, objectBinding.objectId)] : [])
                .map((adapter) => ({
                    ...adapter,
                    threads: adapter.threads.filter(
                        (thread) => !objectHasSameThread(adapter.objectId, thread, service),
                    ),
                }))
                .filter((adapter) => adapter.threads.length),
        };
        return bundle.messages.length || bundle.objects.length || bundle.adapters.length ? bundle : null;
    };
    const mergeProjectServiceBundles = (...candidates) => {
        const sources = candidates.filter(Boolean);
        if (!sources.length) return null;
        const unique = (items, keyOf, comparable = (item) => item) => {
            const result = new Map();
            for (const item of items) {
                const key = keyOf(item);
                const previous = result.get(key);
                if (previous && canonical(comparable(previous)) !== canonical(comparable(item))) {
                    throw new Error('ENTRY_PROJECT_SERVICE_BUNDLE_COLLISION');
                }
                if (!previous) result.set(key, item);
            }
            return [...result.values()];
        };
        const serviceObjectShape = (item) => {
            const comparable = jsonClone(item);
            try {
                comparable.model.script = hostScriptShape(JSON.parse(comparable.model.script));
            } catch {}
            return comparable;
        };
        const bundle = {
            messages: unique(
                sources.flatMap((item) => item.messages),
                (item) => item.id,
            ),

            objects: unique(
                sources.flatMap((item) => item.objects),
                (item) => item.model.id,
                serviceObjectShape,
            ),
            adapters: unique(
                sources.flatMap((item) => item.adapters),
                (item) => item.objectId,
            ),
        };
        return bundle;
    };
    const projectServiceBundleIsPresent = (bundle) =>
        !bundle ||
        (bundle.messages.every((message) => globalThis.Entry.variableContainer.getMessage(message.id)) &&
            bundle.objects.every((object) => globalThis.Entry.container.getObject(object.model.id)) &&
            bundle.adapters.every((adapter) =>
                adapter.threads.every((thread) => serviceSourceThread(adapter.objectId, thread)),
            ));

    const planIsMaterializedInEntry = (plan) => {
        const Entry = globalThis.Entry;
        return planMaterializedByIds(plan, Object.keys(Entry?.variableContainer?.functions_ || {}));
    };
    const materializedPlans = (plans) => plans.filter(planIsMaterializedInEntry);
    const refreshNativeAdapterConfiguration = () => {
        const states = globalThis.Entry?.getMainWS?.()?.getBlockMenu?.()?.__entryRootPendingPackages;
        const plans = [...(states?.values?.() || [])].map((state) => state.plan);
        return configureNativeAdapterCompiler(nativeAdapterConfiguration(materializedPlans(plans)));
    };
    const ensureNativeAdapterLifecycleBoundary = () => {
        const manager = globalThis.Entry?.stateManager;
        if (!manager || typeof manager.undo !== 'function' || typeof manager.redo !== 'function')
            return false;
        const wrap = (name) => {
            const current = manager[name];
            if (current.__entryRootNativeAdapterLifecycle === true) return true;
            const wrapped = function (...args) {
                const result = Reflect.apply(current, this, args);
                queueMicrotask(refreshNativeAdapterConfiguration);
                return result;
            };
            Object.defineProperty(wrapped, '__entryRootNativeAdapterLifecycle', {
                value: true,
            });
            Object.defineProperty(wrapped, '__entryRootOriginalStateChange', {
                value: current,
            });
            manager[name] = wrapped;
            return manager[name] === wrapped;
        };
        return wrap('undo') && wrap('redo');
    };

    return {
        ensureHostServiceArtifactMigration,
        prepareProjectServiceBundle,
        mergeProjectServiceBundles,
        projectServiceBundleIsPresent,
        materializedPlans,
        refreshNativeAdapterConfiguration,
        ensureNativeAdapterLifecycleBoundary,
    };
});
