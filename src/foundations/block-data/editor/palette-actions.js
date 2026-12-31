'use strict';

globalThis[Symbol.for('entryroot.block-data.editor/1')].define?.('palette-actions', (bindings) => {
    const {
        ADAPTER_CHOICE_TYPE_COMMAND,
        adapterHasOwner,
        changeAdapterChoiceType,
        asElement,
        modelId,
        pluginMenu,
        liveSavedForm,
        internalFunctionModel,
        internalStateModel,
        internalMessageModel,
        hiddenObject,
        detachModelRow,
        serviceThreadPresentationIsInternal,
        restoreReleasedServiceThreadView,
        destroyInternalServiceThreadView,
        applyPluginFunctionFacade,
        resolvePluginFunctionFacade,
        capture,
        refreshPendingMenus,
        tableResource,
        serviceApplyMessageFunctions,
        serviceSampleMessageFunctions,
        serviceMessageIds,
        serviceFunctionSequences,
        serviceObjectBelongsTo,
        serviceLeadObjectMatches,
        serviceObjectMatches,
        prepareFirstUseObjectBindings,
        refreshLazyPackagePlan,
        artifactCompilerOwner,
        notePaletteDrop,
        reconcileAfterPlacement,
        materializeFirstUse,
        finishFirstUse,
        discardPreparedObjectUse,
        prepareObjectFirstUse,
        finishObjectFirstUse,
        missingHostServices,
    } = bindings;

    const attachFirstUse = (packageState, paletteBlockType, targetBlockType = paletteBlockType) => {
        const Entry = globalThis.Entry;
        const schema = Entry.block?.[paletteBlockType];
        if (!schema) return false;
        const sourceModel = packageState.plan.functions.find(
            (model) => model.id === targetBlockType.slice(5),
        );
        if (!sourceModel) return false;
        const needsObjectBinding = sourceModel.binding === 'object';
        const previous = schema.__entryRootFirstUseHandler;
        const events = { ...(schema.events || {}) };
        const mouseDown = Array.isArray(events.mousedown) ? events.mousedown.slice() : [];
        if (previous) {
            const index = mouseDown.indexOf(previous);
            if (index >= 0) mouseDown.splice(index, 1);
        }
        const handler = (blockView) => {
            if (
                !blockView?.isInBlockMenu ||
                packageState.active ||
                (!needsObjectBinding &&
                    packageState.packageModels.every((model) =>
                        Entry.variableContainer.getFunction(model.id),
                    ))
            )
                return;

            if (liveSavedForm()) return;

            packageState.lastFirstUseOutcome = null;

            refreshLazyPackagePlan(packageState);
            let use = null;
            let failed = packageState.plan.dependencyStatus !== 'READY';
            let refreshReady = true;

            const current = capture(needsObjectBinding ? 'presentation' : 'canonical');
            const pendingCount = [...packageState.pendingMenus.values()].reduce(
                (count, items) => count + items.length,
                0,
            );

            let failureShown = failed;
            const showFailure = () => {
                if (failureShown) return;
                failureShown = true;
                const outcome = packageState.lastFirstUseOutcome;
                const recorded = outcome && !['PREPARED', 'CREATED', 'EXISTING_PLACED'].includes(outcome);
                const reason =
                    (current.status !== 'CAPTURED' && current.code) ||
                    (recorded ? outcome : 'FIRST_USE_PREPARE_FAILED');
                if (
                    reason === 'ENTRY_PACKAGE_UPDATE_PENDING' ||
                    (reason === 'ENTRY_HOST_SERVICE_OBJECT_CHANGED' &&
                        artifactCompilerOwner?.facts?.().reinstall?.[0] === 'AVAILABLE')
                ) {
                    Entry.toast?.warning?.(
                        'EntryRoot 플러그인',
                        '저장된 버전과 함께 쓸 수 없는 블록입니다. 원본을 저장한 뒤 플러그인 관리에서 블록 업데이트를 선택하세요.',
                    );
                    return;
                }
                Entry.toast?.warning?.(
                    'EntryRoot 플러그인',
                    `플러그인 블록을 꺼내지 못했습니다 (${reason}).`,
                );
            };
            if (failed) {
                const messages = {
                    PROVIDER_AMBIGUOUS:
                        '같은 값을 제공하는 플러그인이 여러 개입니다. 플러그인 관리에서 공유 값에 사용할 플러그인을 선택하세요.',
                    PROVIDER_KIND_MISMATCH: '공유 기능의 값 종류가 맞지 않아 원래 블록을 유지했습니다.',
                    PROVIDER_MISSING: '필요한 공유 기능을 찾지 못해 원래 블록을 유지했습니다.',
                };
                Entry.toast?.warning?.(
                    'EntryRoot 플러그인',
                    messages[packageState.plan.dependencyStatus] ||
                        '플러그인 연결을 확인하지 못해 원래 블록을 유지했습니다.',
                );
            } else if (current.status !== 'CAPTURED') {
                refreshReady = false;
                failed = true;
            } else if (
                !needsObjectBinding &&
                pendingCount &&
                current.projectCanonical !== packageState.projectCanonical
            ) {
                refreshReady = false;
                void refreshPendingMenus(packageState).then((ready) => {
                    refreshReady = ready;
                    failed = !ready;
                });
            }
            const point = (event) => event.touches?.[0] || event.changedTouches?.[0] || event;
            const stopMove = () => {
                document.removeEventListener('mousemove', move, true);
                document.removeEventListener('touchmove', move, true);
            };
            const cleanup = () => {
                stopMove();
                document.removeEventListener('mouseup', end, true);
                document.removeEventListener('touchend', end, true);
                document.removeEventListener('touchcancel', end, true);
                window.removeEventListener('blur', end);
            };
            const move = (event) => {
                if (failed || use) {
                    if (failed) {
                        showFailure();
                        event.preventDefault();
                        event.stopImmediatePropagation();
                    }
                    return;
                }
                if (!refreshReady) {
                    event.preventDefault();
                    event.stopImmediatePropagation();
                    return;
                }
                const origin = blockView.mouseDownCoordinate;
                const current = point(event);
                if (!origin || !current) return;
                const distance = Math.hypot(current.pageX - origin.x, current.pageY - origin.y);
                if (distance <= Entry.BlockView.DRAG_RADIUS) return;

                if (artifactCompilerOwner?.packageUpdatePending?.(packageState.plan)) {
                    packageState.lastFirstUseOutcome = 'ENTRY_PACKAGE_UPDATE_PENDING';
                    failed = true;
                    showFailure();
                    event.preventDefault();
                    event.stopImmediatePropagation();
                    return;
                }
                if (needsObjectBinding) {
                    try {
                        missingHostServices(packageState, true);
                    } catch (error) {
                        packageState.lastFirstUseOutcome = error?.message || 'SERVICE_PREPARE_FAILED';
                        failed = true;
                        showFailure();
                        event.preventDefault();
                        event.stopImmediatePropagation();
                        return;
                    }
                    stopMove();
                    return;
                }
                use = materializeFirstUse(packageState, targetBlockType);
                if (!use) {
                    failed = true;
                    showFailure();
                    event.preventDefault();
                    event.stopImmediatePropagation();
                } else {
                    if (use.blockType !== paletteBlockType) {
                        const block = blockView.block;
                        const originalType = block.type;
                        block.type = use.blockType;
                        setTimeout(() => {
                            if (block.type === use.blockType) block.type = originalType;
                        }, 0);
                    }
                    stopMove();
                }
            };
            const isCurrent = artifactCompilerOwner?.watchProject?.() || (() => globalThis.Entry === Entry);
            const end = (event) => {
                cleanup();
                if (!isCurrent()) return;
                if (needsObjectBinding) {
                    if (!failed && (event.type === 'mouseup' || event.type === 'touchend'))
                        notePaletteDrop(paletteBlockType);
                    return;
                }
                if (!use) return;

                setTimeout(async () => {
                    if (artifactCompilerOwner?.blockDragActive?.())
                        await artifactCompilerOwner.waitForBlockDrop(isCurrent);
                    if (!isCurrent()) return;
                    finishFirstUse(use);
                    if (use.committed) reconcileAfterPlacement();
                }, 0);
            };
            document.addEventListener('mousemove', move, true);
            document.addEventListener('touchmove', move, { capture: true, passive: false });
            document.addEventListener('mouseup', end, { capture: true, once: true });
            document.addEventListener('touchend', end, { capture: true, once: true });
            document.addEventListener('touchcancel', end, { capture: true, once: true });
            window.addEventListener('blur', end, { once: true });
        };
        Object.defineProperty(handler, '__entryRootFirstUseHandler', { value: true });
        mouseDown.push(handler);
        schema.events = { ...events, mousedown: mouseDown };
        schema.__entryRootFirstUseHandler = handler;
        return true;
    };

    const detachFirstUse = (blockType) => {
        const schema = globalThis.Entry?.block?.[blockType];
        const handler = schema?.__entryRootFirstUseHandler;
        if (!schema || !handler) return;
        const events = { ...(schema.events || {}) };
        const mouseDown = Array.isArray(events.mousedown)
            ? events.mousedown.filter((item) => item !== handler)
            : [];
        if (mouseDown.length) events.mousedown = mouseDown;
        else delete events.mousedown;
        schema.events = events;
        delete schema.__entryRootFirstUseHandler;
    };

    const adapterChoiceFor = (blockType) => {
        const Entry = globalThis.Entry;
        const choices = pluginMenu()?.__entryRootAdapterChoices;
        if (!(choices instanceof Map)) return null;
        const flow = Entry?.block?.[blockType]?.__entryRootFlowChoice;
        if (flow?.kind === 'adapter') return choices.get(String(blockType)) || null;
        const marker = Entry?.block?.[blockType]?.__entryRootAdapterChoice;
        return marker ? choices.get(marker.customType) || null : null;
    };
    const switchAdapterChoicePaletteBlock = (block, choice, toFunction) => {
        const Entry = globalThis.Entry;
        const targetType = toFunction ? choice.paletteType : choice.customType;
        if (toFunction) {
            const config = resolvePluginFunctionFacade(pluginMenu(), targetType);
            if (!Entry.block?.[targetType] || !config || !applyPluginFunctionFacade(targetType, config)) {
                throw new Error('PRESENTATION_ADAPTER_CHOICE_TARGET_UNAVAILABLE');
            }
        } else {
            const mouseDown = block.events?.mousedown;
            if (Array.isArray(mouseDown)) {
                block.events.mousedown = mouseDown.filter(
                    (handler) => handler?.__entryRootFirstUseHandler !== true,
                );
            }
        }
        changeAdapterChoiceType(block, targetType, choice.nativeType);
    };

    const attachAdapterChoice = async (block, choice, code) => {
        const Entry = globalThis.Entry;
        const packageState = pluginMenu()?.__entryRootPendingPackages?.get?.(choice.digest);
        const fail = (reason) => {
            if (packageState) packageState.lastFirstUseOutcome = reason;
            Entry.toast?.warning?.('EntryRoot 플러그인', '플러그인을 연결하지 못해 기본으로 두었습니다.');
            return false;
        };
        const object = (Entry.container?.getAllObjects?.() || []).find((item) => item?.script === code);
        if (!packageState || !object || packageState.active) return fail('ADAPTER_CHOICE_UNAVAILABLE');
        refreshLazyPackagePlan(packageState);
        if (packageState.plan.dependencyStatus !== 'READY') return fail('ADAPTER_CHOICE_DEPENDENCY');
        let bindings;
        try {
            bindings = await prepareFirstUseObjectBindings(packageState, object, choice.paletteType);
        } catch (error) {
            return fail(error?.message || 'OBJECT_BINDING_PREPARE_FAILED');
        }
        if (code.findById?.(String(block.id)) !== block || block.type !== choice.customType) {
            return fail('ADAPTER_CHOICE_BLOCK_CHANGED');
        }
        for (const binding of bindings) packageState.objectBindings.set(binding.objectId, binding);
        const use = prepareObjectFirstUse(packageState, choice.paletteType, choice.paletteType, bindings);
        if (!use) return fail(packageState.lastFirstUseOutcome || 'ADAPTER_CHOICE_PREPARE_FAILED');
        try {
            Entry.do(
                ADAPTER_CHOICE_TYPE_COMMAND,
                {
                    blockId: String(block.id),
                    fromType: choice.customType,
                    toType: use.blockType,
                    nativeType: choice.nativeType,
                    owner: Number.isInteger(use.candidatePublicOwner)
                        ? {
                              id: 'oc' + crypto.randomUUID().replaceAll('-', ''),
                              value: String(use.candidatePublicOwner),
                          }
                        : null,
                },
                code,
            );
        } catch (error) {
            discardPreparedObjectUse(use);
            use.packageState.active = false;
            return fail(error?.message || 'ADAPTER_CHOICE_TYPE_FAILED');
        }
        finishObjectFirstUse({
            ...use,
            healBlock: block,
            adapterOwnerApplied: adapterHasOwner(use.blockType),
        });
        if (!Entry.variableContainer.getFunction(use.blockType.slice(5))) {
            return fail(packageState.lastFirstUseOutcome || 'ADAPTER_CHOICE_COMMIT_FAILED');
        }
        reconcileAfterPlacement();
        return true;
    };

    const normalizePresentedObjectSelection = (preferredId = null) => {
        const Entry = globalThis.Entry;
        const menu = pluginMenu();
        const current = Entry?.container?.getCurrentObjects?.() || Entry?.container?.getAllObjects?.() || [];

        const title = asElement(Entry?.getMainWS?.()?.board?.svgObjectTitle?.thumbnail);
        if (title?.getAttribute?.('href') === 'undefined') title.removeAttribute('href');
        const selected = [Entry?.playground?.object, Entry?.container?.selectedObject].filter(Boolean);
        if (!selected.length) return false;
        const liveById = new Map(current.map((object) => [modelId(object), object]));
        const visible = (object) => object && !hiddenObject(menu, object);
        const active = selected.map((object) => liveById.get(modelId(object))).filter(visible);
        if (active.length === selected.length) return false;

        const preferred = liveById.get(preferredId);
        const replacement = active[0] || (visible(preferred) ? preferred : current.find(visible));
        if (replacement) {
            Entry.container.selectObject(replacement.id);
            return true;
        }
        for (const object of Entry.container.getAllObjects?.() || []) {
            object.isSelected_ = false;
            object.view_?.removeClass?.('selectedObject');
            asElement(object.view_)?.classList?.remove?.('selectedObject');
        }
        Entry.container.selectedObject = null;
        Entry.stage?.selectObject?.(null);
        Entry.playground?.flushPlayground?.();
        return true;
    };

    const reconcileInternalPresentation = (menu, plans) => {
        const Entry = globalThis.Entry;
        const previousFunctionIds = new Set(menu.__entryRootBoundFunctionIds || []);
        const previousStateIds = new Set(menu.__entryRootInternalStateIds || []);
        const previousMessageIds = new Set(menu.__entryRootInternalMessageIds || []);
        const previousServiceObjectIds = new Set(menu.__entryRootInternalServiceObjectIds || []);
        const functionIds = new Set();
        const stateIds = new Set();
        const serviceSpecs = [];
        const stateResources = [
            ...(Entry.variableContainer.variables_ || []),
            ...(Entry.variableContainer.lists_ || []),
        ];
        for (const plan of plans) {
            const prefix = plan.package.admittedDigest.slice(0, 24);
            for (const model of plan.functions) {
                const suffix = model.id.slice(-4);
                const pattern = new RegExp(`^ers0${prefix}[0-9a-f]{24}${suffix}$`);
                for (const id of Object.keys(Entry.variableContainer.functions_ || {})) {
                    if (pattern.test(id)) functionIds.add(id);
                }
            }
            for (const item of plan.sharedState) {
                const resource =
                    Entry.variableContainer.getVariable(item.entryId) ||
                    Entry.variableContainer.getList(item.entryId) ||
                    tableResource(item.entryId);
                if (resource) stateIds.add(item.entryId);
            }
            for (const item of plan.dependencyState) {
                const owner = item.objectBinding?.ownerDigest;
                if (!owner) {
                    const resource =
                        Entry.variableContainer.getVariable(item.entryId) ||
                        Entry.variableContainer.getList(item.entryId);
                    if (resource) stateIds.add(item.entryId);
                    continue;
                }
                const pattern = new RegExp(
                    `^ers0r${owner.slice(0, 24)}[0-9a-f]{24}${item.entryId.slice(-4)}$`,
                );
                for (const resource of stateResources) {
                    if (pattern.test(String(resource?.id_ || ''))) stateIds.add(resource.id_);
                }
            }
            for (const item of plan.objectState) {
                const suffix = item.entryId.slice(-4);
                const pattern = new RegExp(`^ers0r${prefix}[0-9a-f]{24}${suffix}$`);
                for (const resource of stateResources) {
                    if (pattern.test(String(resource?.id_ || ''))) stateIds.add(resource.id_);
                }
            }
            if (plan.projectService) {
                const service = plan.projectService;
                const sequences = serviceFunctionSequences(plan);
                serviceSpecs.push({
                    objectId: service.objectId,
                    sampleMessageId: service.sampleMessageId,
                    applyMessageId: service.applyMessageId,
                    sampleFunctions: serviceSampleMessageFunctions(service, sequences),
                    applyFunctions: serviceApplyMessageFunctions(service, sequences),
                    cloneFunctions: sequences.clone,
                    plan,
                    source: service,
                });
            }
        }

        const allObjects = Entry.container.getAllObjects?.() || [];
        const ownedServiceSpecs = serviceSpecs.filter((service) =>
            allObjects
                .filter((object) => serviceObjectBelongsTo(object, service.source))
                .every((object) => serviceObjectMatches(object, service.plan)),
        );
        const messageIds = new Set(ownedServiceSpecs.flatMap((service) => serviceMessageIds(service.source)));
        const serviceObjectIds = new Set(
            ownedServiceSpecs.flatMap((service) =>
                allObjects
                    .filter(
                        (object) =>
                            serviceObjectMatches(object, service.plan) ||
                            serviceLeadObjectMatches(object, service.plan),
                    )
                    .map((object) => String(object.id)),
            ),
        );
        const variableRowsNeedRestore = [
            [previousFunctionIds, functionIds],
            [previousStateIds, stateIds],
            [previousMessageIds, messageIds],
        ].some(([before, after]) => [...before].some((id) => !after.has(id)));
        const objectRowsNeedRestore = [...previousServiceObjectIds].some((id) => !serviceObjectIds.has(id));
        menu.__entryRootBoundFunctionIds = functionIds;
        menu.__entryRootInternalStateIds = stateIds;
        menu.__entryRootInternalMessageIds = messageIds;
        menu.__entryRootInternalServiceObjectIds = serviceObjectIds;
        menu.__entryRootInternalServiceSpecs = ownedServiceSpecs;
        normalizePresentedObjectSelection();

        for (const func of Object.values(Entry.variableContainer.functions_ || {})) {
            if (internalFunctionModel(menu, func)) detachModelRow(Entry.variableContainer, func);
        }
        for (const resource of [
            ...(Entry.variableContainer.variables_ || []),
            ...(Entry.variableContainer.lists_ || []),
        ]) {
            if (internalStateModel(menu, resource)) {
                detachModelRow(Entry.variableContainer, resource);
            }
        }
        for (const message of Entry.variableContainer.messages_ || []) {
            if (internalMessageModel(menu, message)) {
                detachModelRow(Entry.variableContainer, message);
            }
        }
        for (const object of Entry.container.getAllObjects?.() || []) {
            if (hiddenObject(menu, object)) asElement(object.view_)?.remove?.();
            for (const thread of object.script?.getThreads?.() || []) {
                if (serviceThreadPresentationIsInternal(thread) && thread.view) {
                    destroyInternalServiceThreadView(thread);
                } else restoreReleasedServiceThreadView(thread, Entry.getMainWS?.()?.board);
            }
        }
        if (variableRowsNeedRestore) Entry.variableContainer.updateList?.();
        if (objectRowsNeedRestore) Entry.container.updateListView?.();
    };

    return {
        attachFirstUse,
        detachFirstUse,
        adapterChoiceFor,
        switchAdapterChoicePaletteBlock,
        attachAdapterChoice,
        normalizePresentedObjectSelection,
        reconcileInternalPresentation,
    };
});
