'use strict';

globalThis[Symbol.for('entryroot.block-data.editor/1')].define?.('presentation', (bindings) => {
    const {
        artifactCompilerOwner,
        has,
        canonical,
        yieldToBrowser,
        deferListRedraw,
        restoreLoadedValueChoiceBlocks,
        removeUnreadSharedLists,
        projectExistingFlowChoiceBlocks,
        currentPresentationPlans,
        savedIdentityOwner,
        liveSavedForm,
        ensurePluginModelPresentationBoundary,
        ensurePluginIndicatorPresentation,
        ensurePluginFunctionChoicePresentation,
        restorePluginFunctionFacade,
        applyPluginFunctionFacade,
        resolvePluginFunctionFacade,
        reconcilePluginFunctionEditEvents,
        ensurePluginFunctionReferenceBoundary,
        scheduleSaveTextWarmup,
        ensureHiddenFunctionSaveText,
        ensurePluginFunctionEditBoundary,
        ensureSavedFormEditBoundary,
        ensureCallInputBoundary,
        projectExistingPluginFunctionViews,
        bindPluginFunctionCategory,
        ensurePluginFunctionPaletteBoundary,
        samePresentationIdentity,
        capture,
        validatePlan,
        resolveNativeAdapterPlan,
        nativeAdapterConfiguration,
        configureNativeAdapterCompiler,
        inputDefaultCarrier,
        templateInputsOf,
        prepareNativeAdapterRuntime,
        destroyNativeAdapterRuntime,
        linkSelectedScalarImports,
        selectFunctionPlan,
        preparePackageState,
        sharedStateModel,
        localizedServiceLabel,
        ensureServiceLeadOrder,
        ensureHostServiceArtifactMigration,
        materializedPlans,
        refreshNativeAdapterConfiguration,
        ensureNativeAdapterLifecycleBoundary,
        ensureManagedFunctionStopBoundary,
        projectBlockTypes,
        externalPublicReferences,
        restoreMissingProjectService,
        ensureServiceLeadObjects,
        migrateLegacyHostServices,
        rebindLazyImports,
        resetOwnerNormalizer,
        ensurePackageLifecycleBoundary,
        validatePresentation,
        resolveCategoryAppearance,
        warmObjectMetricsOnce,
        ensureObjectMetricLifecycleBoundary,
        ensureAccessOwnerArtifactNormalization,
        healUnboundFunctionBlocks,
        reinstallOldPackages,
        attachFirstUse,
        detachFirstUse,
        normalizePresentedObjectSelection,
        reconcileInternalPresentation,
        schedule,
    } = bindings;

    const refreshPresentationOnly = (placementHistory, current, digests) => {
        if (placementHistory) return true;
        const history = globalThis.Entry?.stateManager;
        return Boolean(
            digests.size &&
            current?.size === digests.size &&
            [...digests].every((key) => current.has(key)) &&
            (history?.undoStack_?.length || history?.redoStack_?.length || history?.isRestoring?.()),
        );
    };
    const samePlacementHistory = (placementHistory, stack) => {
        return Boolean(
            placementHistory?.size &&
            placementHistory.size === stack.length &&
            stack.every((item) => placementHistory.has(item)),
        );
    };
    const restorePresentedProject = async (
        refreshOnly,
        artifactOwner,
        valueOwner,
        plans,
        presentationSources,
    ) => {
        let expanded = false;
        if (!refreshOnly && liveSavedForm()) {
            const current = new Set([...plans.keys()].map((digest) => digest.slice(0, 24)));
            const stale = Object.keys(globalThis.Entry.variableContainer?.functions_ || {}).some((id) => {
                const prefix = id.match(/^ers0[gd]?([0-9a-f]{24})/)?.[1];
                return prefix && !current.has(prefix);
            });
            if (stale) {
                savedIdentityOwner()?.requestExpand?.();
                expanded = await artifactOwner.reconcileLoaded();
                if (expanded === null)
                    return { status: 'NOT_READY', code: 'PRESENT_SAVED_FORM_EXPAND_FAILED' };
            }
        }
        const saved = liveSavedForm();
        if (saved && !ensureSavedFormEditBoundary()) {
            return { status: 'NOT_READY', code: 'PRESENT_SAVED_FORM_BOUNDARY_MISMATCH' };
        }
        if (refreshOnly) return { changed: false };
        const values = restoreLoadedValueChoiceBlocks(valueOwner);
        const flow = values.failed
            ? await artifactOwner.reconcileLoaded()
            : await artifactOwner.reconcileMaterialized();
        if (flow === null) return { status: 'NOT_READY', code: 'PRESENT_FLOW_CHOICE_RESTORE_MISMATCH' };
        const removed = !saved && removeUnreadSharedLists(plans, presentationSources);
        return { changed: Boolean(expanded || flow || values.restored || removed) };
    };

    const presentCategories = async (packages, archives, { placementHistory } = {}) => {
        const isCurrent = artifactCompilerOwner?.watchProject?.() ?? (() => true);
        let presentedPackages;
        let presentedArchives;
        await yieldToBrowser();
        if (!isCurrent()) return { status: 'NO_CHANGE', code: 'PRESENT_PROJECT_CHANGED' };
        try {
            presentedPackages = validatePresentation(packages);
            presentedArchives = validatePresentation(archives);
        } catch (error) {
            const code =
                typeof error?.message === 'string' &&
                /^(?:PRESENTATION|COMMIT)_[A-Z0-9_]+$/.test(error.message)
                    ? error.message
                    : 'PRESENTATION_INVALID';
            return { status: 'NO_CHANGE', code };
        }
        let before = capture('presentation');
        if (before.status !== 'CAPTURED') return before;
        const Entry = globalThis.Entry;
        const menu = Entry?.playground?.blockMenu;
        if (
            !menu ||
            typeof menu.setCategoryData !== 'function' ||
            !Array.isArray(menu._categoryData) ||
            !ensurePluginFunctionPaletteBoundary()
        ) {
            return { status: 'NOT_READY', code: 'PRESENT_PALETTE_BOUNDARY_MISMATCH' };
        }
        if (!ensurePluginModelPresentationBoundary()) {
            return { status: 'NOT_READY', code: 'PRESENT_MODEL_BOUNDARY_MISMATCH' };
        }
        if (!ensurePluginIndicatorPresentation()) {
            return { status: 'NOT_READY', code: 'PRESENT_INDICATOR_ASSET_ADAPTER_MISMATCH' };
        }
        if (!ensurePluginFunctionChoicePresentation()) {
            return { status: 'NOT_READY', code: 'PRESENT_FUNCTION_CHOICE_ADAPTER_MISMATCH' };
        }
        const presentationSources = new Map();
        try {
            presentedPackages = presentedPackages.map((item) => ({
                ...item,
                category: resolveCategoryAppearance(item.category, menu),
            }));

            presentedArchives = presentedArchives.filter((item) =>
                presentedPackages.some((active) => active.plan.package.id === item.plan.package.id),
            );
            let resolvedPlans = new Map();
            presentedPackages = presentedPackages.map((item) => {
                const digestValue = item.plan.package.admittedDigest;
                if (!resolvedPlans.has(digestValue)) {
                    const resolved = resolveNativeAdapterPlan(item.plan, item.inactiveNativeTypes);
                    presentationSources.set(digestValue, resolved);
                    const selected = selectFunctionPlan(resolved);
                    validatePlan(selected);
                    resolvedPlans.set(digestValue, selected);
                }
                return { ...item, plan: resolvedPlans.get(digestValue) };
            });
            resolvedPlans = linkSelectedScalarImports(
                packages.map((item) => item.plan),
                resolvedPlans,
            );
            presentedPackages = presentedPackages.map((item) => {
                const plan = resolvedPlans.get(item.plan.package.admittedDigest);
                validatePlan(plan);
                return { ...item, plan };
            });
        } catch {
            return { status: 'NOT_READY', code: 'PRESENT_APPEARANCE_UNAVAILABLE' };
        }
        await yieldToBrowser();
        let historyBefore = Entry.stateManager.getUndoStack();
        let redoBefore = Entry.stateManager.redoStack_.slice();

        let signature = (() => {
            const text = canonical([presentedPackages, presentedArchives]);
            let a = 0x811c9dc5,
                b = 0x9dc5811c;
            for (let i = 0; i < text.length; i++) {
                const c = text.charCodeAt(i);
                a = Math.imul(a ^ c, 0x01000193);
                b = Math.imul(b ^ c, 0x5bd1e995) ^ (b >>> 15);
            }
            return `${text.length}:${(a >>> 0).toString(16)}:${(b >>> 0).toString(16)}`;
        })();
        let presentedCategories = presentedPackages.map((item) => item.category);
        let presentationChanged = false;
        const nativeReady = presentedCategories.every((category) => {
            const element = menu._categoryElems?.[category.id]?.[0];
            return element && element.parentNode === menu._categoryCol?.[0];
        });
        const desiredDigests = new Set(presentedPackages.map((item) => item.plan.package.admittedDigest));
        const statesReady = [...desiredDigests].every((item) => menu.__entryRootPendingPackages?.has?.(item));
        const previousPackages = menu.__entryRootPendingPackages;
        const refreshOnly = () => refreshPresentationOnly(placementHistory, previousPackages, desiredDigests);
        if (!isCurrent() || Entry.playground?.blockMenu !== menu) {
            return { status: 'NO_CHANGE', code: 'PRESENT_PROJECT_CHANGED' };
        }
        if (menu.__entryRootPresentationSignature !== signature || !nativeReady || !statesReady) {
            presentationChanged = true;
            const packageStates = new Map();
            const plans = new Map(
                presentedPackages.map((item) => [item.plan.package.admittedDigest, item.plan]),
            );
            const flowOwner = globalThis[Symbol.for('entryroot.flow-choices/1')];
            const artifactOwner = globalThis[Symbol.for('entryroot.artifact-compiler/1')];
            if (
                flowOwner?.contract !== 'entryroot.flow-choices/1' ||
                artifactOwner?.contract !== 'entryroot.artifact-compiler/1' ||
                typeof artifactOwner.reconcileMaterialized !== 'function' ||
                typeof flowOwner.configure !== 'function'
            ) {
                return { status: 'NOT_READY', code: 'PRESENT_FLOW_CHOICE_OWNER_MISMATCH' };
            }

            if (
                [...(document.body?.querySelectorAll('[class*="modal_progress__"]') || [])].some(
                    (element) => element.getClientRects().length,
                )
            ) {
                return { status: 'NOT_READY', code: 'PRESENT_ENTRY_LOAD_IN_PROGRESS' };
            }
            menu.__entryRootPresentationSignature = null;
            if (
                !configureNativeAdapterCompiler(
                    nativeAdapterConfiguration(materializedPlans([...plans.values()])),
                )
            ) {
                return { status: 'NOT_READY', code: 'PRESENT_NATIVE_ADAPTER_COMPILER_MISMATCH' };
            }
            for (const packageState of menu.__entryRootPendingPackages?.values?.() || []) {
                destroyNativeAdapterRuntime(packageState);
                for (const model of packageState.plan.functions) {
                    detachFirstUse(`func_${model.id}`);
                }
                for (const adapter of packageState.activeNativeAdapters || []) {
                    detachFirstUse(adapter.nativeType);
                    detachFirstUse(`func_${adapter.function}`);
                }
            }
            const sharedStateModelsByDigest = new Map(
                [...plans].map(([digestValue, plan]) => {
                    const items = [
                        ...new Map(
                            [
                                ...plan.sharedState,
                                ...plan.dependencyState.filter((item) => !item.objectBinding),
                            ].map((item) => [item.entryId, item]),
                        ).values(),
                    ];
                    return [digestValue, items.map(sharedStateModel)];
                }),
            );

            const adapterChoiceTarget = (item, choice) => {
                const source = presentationSources.get(item.plan.package.admittedDigest) || item.plan;
                return (
                    (source.nativeAdapters || []).find((adapter) => {
                        if (adapter.nativeType !== choice.nativeBlock) return false;
                        const model = source.functions.find((candidate) => candidate.id === adapter.function);
                        const call = model?.body?.length === 1 ? model.body[0] : null;
                        return (
                            model?.sourceId === choice.sourceFunction ||
                            (call?.kind === 'call' && call.function === choice.sourceFunction)
                        );
                    }) || null
                );
            };
            const choiceBindings = globalThis[Symbol.for('entryroot.choice-bindings/1')];
            const uniquePackages = [
                ...new Map(
                    presentedPackages.map((item) => [item.plan.package.admittedDigest, item]),
                ).values(),
            ];
            const flowSpecification = uniquePackages.flatMap((item) =>
                (item.flowChoices || [])
                    .filter(
                        (choice) =>
                            !choice.existingOnly &&
                            (choice.kind !== 'adapter' || adapterChoiceTarget(item, choice)),
                    )
                    .map((choice) => {
                        if (choice.kind === 'adapter') {
                            return {
                                ownerKey: item.plan.package.admittedDigest,
                                kind: 'adapter',
                                nativeBlock: choice.nativeBlock,
                                template: choice.template,
                                options: choice.options,
                                fieldType: 'EntryRootAdapterChoice',
                            };
                        }
                        if (choice.kind === 'frame') return choiceBindings.frame(item.plan, choice);
                        const providers = item.plan.provides.filter(
                            (claim) => claim.capability === choice.capability,
                        );
                        const provider = providers.length === 1 ? providers[0] : null;
                        const scaleModel = sharedStateModelsByDigest
                            .get(item.plan.package.admittedDigest)
                            ?.find((model) => String(model?.id) === provider?.entryId);
                        return {
                            ownerKey: item.plan.package.admittedDigest,
                            capability: choice.capability,
                            nativeBlock: choice.nativeBlock,
                            template: choice.template,
                            options: choice.options,
                            scaleEntryId: provider?.entryId,
                            scaleKind: provider?.index === undefined ? 'variable' : 'list',
                            ...(provider?.index === undefined
                                ? {}
                                : {
                                      scaleIndex: provider.index,
                                  }),
                            scaleModel,
                        };
                    }),
            );
            const configuredFlow = flowOwner.configure({ choices: flowSpecification });
            if (!configuredFlow || !Array.isArray(configuredFlow.entries)) {
                return { status: 'NOT_READY', code: 'PRESENT_FLOW_CHOICE_CONFIGURATION_MISMATCH' };
            }

            const valueOwner = globalThis[Symbol.for('entryroot.value-choices/1')];
            const valueSpecification = uniquePackages.flatMap((item) =>
                item.plan.valueChoices?.length
                    ? choiceBindings
                          .values(item.plan, localizedServiceLabel)
                          .map((row) => ({ ...row, providerName: item.category.label }))
                    : [],
            );
            if (
                (valueSpecification.length || valueOwner) &&
                (valueOwner?.contract !== 'entryroot.value-choices/1' ||
                    typeof valueOwner.configure !== 'function' ||
                    !valueOwner.configure({ choices: valueSpecification }))
            ) {
                return { status: 'NOT_READY', code: 'PRESENT_VALUE_CHOICE_CONFIGURATION_MISMATCH' };
            }

            const nameOwner = globalThis[Symbol.for('entryroot.name-choices/1')];
            const nameSpecification = uniquePackages.flatMap((item) =>
                (item.nameCollections || []).map((collection) => ({
                    key: `${item.plan.package.id}:${collection.id}`,
                    labels: collection.labels,
                    ...(collection.max !== undefined ? { max: collection.max } : {}),
                    ...(collection.defaults !== undefined ? { defaults: [...collection.defaults] } : {}),
                    inputs: item.inputWidgets
                        .filter(
                            (descriptor) =>
                                descriptor.widget === 'name' && descriptor.collection === collection.id,
                        )
                        .flatMap((descriptor) => {
                            const model = item.plan.functions.find(
                                (candidate) => candidate.sourceId === descriptor.function,
                            );
                            const ordinal =
                                model?.inputs.findIndex((input) => input.id === descriptor.input) ?? -1;
                            return model && ordinal >= 0
                                ? [
                                      {
                                          functionId: model.id,
                                          boundPrefix:
                                              model.binding === 'object'
                                                  ? item.plan.package.admittedDigest.slice(0, 24)
                                                  : null,
                                          boundSuffix: model.binding === 'object' ? model.id.slice(-4) : null,
                                          ordinal,
                                          fixed: descriptor.fixed || [],
                                      },
                                  ]
                                : [];
                        }),
                })),
            );
            if (
                nameOwner?.contract === 'entryroot.name-choices/1' &&
                typeof nameOwner.configure === 'function'
            ) {
                try {
                    nameOwner.configure({ collections: nameSpecification });
                } catch {}
            }
            await yieldToBrowser();

            ensureAccessOwnerArtifactNormalization();

            if (!isCurrent()) return { status: 'NO_CHANGE', code: 'PRESENT_PROJECT_CHANGED' };
            const restored = await restorePresentedProject(
                refreshOnly(),
                artifactOwner,
                valueOwner,
                plans,
                presentationSources,
            );
            if (restored.status) return restored;
            if (restored.changed) {
                before = capture('presentation');
                if (before.status !== 'CAPTURED') return before;
                historyBefore = Entry.stateManager.getUndoStack();
                redoBefore = Entry.stateManager.redoStack_.slice();
            }
            await yieldToBrowser();
            const flowChoiceTargets = new Map(
                configuredFlow.entries.map((item) => [item.customType, item.nativeBlock]),
            );
            let preparationFailed = false;
            for (const [digestValue, plan] of plans) {
                try {
                    packageStates.set(digestValue, await preparePackageState(plan, null));
                    await yieldToBrowser();
                } catch {
                    preparationFailed = true;
                    break;
                }
            }
            if (preparationFailed || packageStates.size !== plans.size) {
                for (const state of packageStates.values()) {
                    const transientIds = new Set(state.models.map((model) => model.id));
                    for (const [id, func] of state.functions) {
                        if (!transientIds.has(id)) continue;
                        try {
                            func.destroy();
                        } catch {}
                    }
                }
                return { status: 'NOT_READY', code: 'PRESENT_PACKAGE_STATE_MISMATCH' };
            }
            for (const item of presentedPackages) {
                const state = packageStates.get(item.plan.package.admittedDigest);
                if (state) {
                    state.providerName ??= item.category.label;
                    state.functionChoices = item.functionChoices;
                    state.flowChoices = item.flowChoices;
                }
            }
            const adapterClaims = new Map();
            const restoreOnly = new Map(
                uniquePackages.map((item) => [
                    item.plan.package.admittedDigest,
                    new Set(
                        (item.flowChoices || [])
                            .filter((choice) => choice.existingOnly && adapterChoiceTarget(item, choice))
                            .map((choice) => choice.nativeBlock),
                    ),
                ]),
            );
            for (const plan of plans.values()) {
                for (const adapter of plan.nativeAdapters) {
                    const restore = restoreOnly.get(plan.package.admittedDigest)?.has(adapter.nativeType);
                    const owner = plan.package.admittedDigest;
                    const menuChoice = flowSpecification.some(
                        (c) =>
                            c.ownerKey === owner &&
                            c.kind === 'adapter' &&
                            c.nativeBlock === adapter.nativeType,
                    );
                    const key = menuChoice
                        ? owner + ':' + adapter.nativeType
                        : restore
                          ? 'restore:' + adapter.nativeType
                          : adapter.nativeType;
                    if (!adapterClaims.has(key)) {
                        adapterClaims.set(key, []);
                    }
                    adapterClaims.get(key).push({ plan, adapter });
                }
            }
            const activeNativeAdaptersByDigest = new Map(
                [...plans.keys()].map((digestValue) => [digestValue, []]),
            );
            for (const claims of adapterClaims.values()) {
                if (claims.length !== 1) continue;
                const claim = claims[0];
                activeNativeAdaptersByDigest.get(claim.plan.package.admittedDigest)?.push(claim.adapter);
            }

            const adapterChoices = new Map();
            for (const item of presentedPackages) {
                const digestValue = item.plan.package.admittedDigest;
                const active = activeNativeAdaptersByDigest.get(digestValue) || [];
                for (const choice of item.flowChoices || []) {
                    if (choice.kind !== 'adapter') continue;
                    const target = adapterChoiceTarget(item, choice);
                    const index = target
                        ? active.findIndex(
                              (adapter) =>
                                  adapter.function === target.function &&
                                  adapter.nativeType === target.nativeType,
                          )
                        : -1;

                    const customType = choice.existingOnly
                        ? choice.nativeBlock
                        : [...flowChoiceTargets].find(
                              ([type, nativeType]) =>
                                  nativeType === choice.nativeBlock &&
                                  Entry.block[type]?.__entryRootFlowChoice?.ownerKey === digestValue,
                          )?.[0];
                    if (index < 0 || !customType) continue;
                    const [adapter] = active.splice(index, 1);
                    adapterChoices.set(customType, {
                        customType,
                        nativeType: choice.nativeBlock,
                        digest: digestValue,
                        adapter,
                        paletteType: `func_${adapter.function}`,
                        options: choice.options,
                    });
                }
            }
            for (const [digestValue, state] of packageStates) {
                state.activeNativeAdapters = activeNativeAdaptersByDigest.get(digestValue) || [];
            }
            let nativeRuntimeFailed = false;
            for (const state of packageStates.values()) {
                try {
                    state.nativeAdapterRuntime = await prepareNativeAdapterRuntime(state);
                    await yieldToBrowser();
                } catch {
                    nativeRuntimeFailed = true;
                    break;
                }
            }
            if (nativeRuntimeFailed) {
                for (const state of packageStates.values()) {
                    destroyNativeAdapterRuntime(state);
                    const transientIds = new Set(state.models.map((model) => model.id));
                    for (const [id, func] of state.functions) {
                        if (!transientIds.has(id)) continue;
                        try {
                            func.destroy();
                        } catch {}
                    }
                }
                return { status: 'NOT_READY', code: 'PRESENT_NATIVE_RUNTIME_MISMATCH' };
            }
            const previousNativeAdapterTargets =
                menu.__entryRootNativeAdapterTargets instanceof Map
                    ? menu.__entryRootNativeAdapterTargets
                    : new Map();
            const previousFlowChoiceTargets =
                menu.__entryRootFlowChoiceTargets instanceof Map
                    ? menu.__entryRootFlowChoiceTargets
                    : new Map();
            const base = menu._categoryData
                .filter((item) => !String(item?.category || '').startsWith('erplugin_'))
                .map((item) => ({
                    ...item,
                    blocks: (item.blocks || []).map(
                        (type) =>
                            previousNativeAdapterTargets.get(type) ||
                            previousFlowChoiceTargets.get(type) ||
                            type,
                    ),
                }));
            presentedCategories = presentedPackages.map((item) => item.category);

            const nextPackageFunctionIds = new Set(
                presentedPackages.flatMap((item) => item.plan.functions.map((model) => model.id)),
            );
            const nextFacadeByBlockType = new Map();
            for (const item of [...presentedPackages, ...presentedArchives]) {
                const categoriesBySource = new Map(
                    item.plan.package.categories.map((source) => [
                        source.id,
                        presentedPackages.find(
                            (active) =>
                                active.plan.package.id === item.plan.package.id &&
                                active.category.id ===
                                    `erplugin_${active.plan.package.admittedDigest.slice(0, 24)}_${source.id}`,
                        )?.category,
                    ]),
                );
                for (const model of item.plan.functions) {
                    if (model.visibility !== 'public') continue;
                    const category = categoriesBySource.get(model.category);
                    if (!category) continue;
                    let inputIndex = 0;
                    const hiddenInputs = new Set(
                        item.inputWidgets
                            .filter(
                                (descriptor) =>
                                    descriptor.function === model.sourceId && descriptor.widget === 'hidden',
                            )
                            .map((descriptor) => descriptor.input),
                    );
                    const rawSchemaTemplate = model.template
                        .map((segment) => {
                            if (has(segment, 'text')) return ` ${segment.text}`;
                            inputIndex += 1;
                            return hiddenInputs.has(segment.input) ? '' : ` %${inputIndex}`;
                        })
                        .join('');
                    const schemaTemplate = hiddenInputs.size
                        ? rawSchemaTemplate.replace(/ {2,}/g, ' ')
                        : rawSchemaTemplate;
                    let template = schemaTemplate;
                    const functionChoice = item.functionChoices.find((choice) =>
                        choice.options.some((option) => option.sourceId === model.sourceId),
                    );
                    if (functionChoice) template = functionChoice.template;
                    nextFacadeByBlockType.set(`func_${model.id}`, {
                        category: category.id,
                        kind: model.presentation || model.type,
                        template,
                        schemaTemplate,
                        blockColor: category.appearance.blockColor,
                        outerLine: category.appearance.outerLine,
                        emphasizedColor: category.appearance.emphasizedColor,
                        blockIcon: category.blockIcon,

                        dropdownTarget: {
                            plugin: item.plan.package.id,
                            function: model.sourceId,
                            ...(functionChoice ? { group: functionChoice.representative } : {}),
                            inputs: templateInputsOf(model).map((input) => input.id),
                        },
                        inputWidgets: templateInputsOf(model).map((input) => {
                            const descriptor = item.inputWidgets.find(
                                (descriptor) =>
                                    descriptor.function === model.sourceId && descriptor.input === input.id,
                            );
                            if (descriptor?.widget === 'name') {
                                return {
                                    widget: 'name',
                                    collection: `${item.plan.package.id}:${descriptor.collection}`,
                                    fixed: descriptor.fixed || [],
                                };
                            }
                            return descriptor?.widget === 'choice' ? descriptor : descriptor?.widget || null;
                        }),
                        inputDefaults: templateInputsOf(model).map(inputDefaultCarrier),
                        functionChoice: functionChoice
                            ? {
                                  selected: model.sourceId,
                                  options: functionChoice.options,
                              }
                            : null,
                        boundPrefix:
                            model.binding === 'object' ? item.plan.package.admittedDigest.slice(0, 24) : null,
                        boundSuffix: model.binding === 'object' ? model.id.slice(-4) : null,
                    });
                }
                for (const adapter of activeNativeAdaptersByDigest.get(item.plan.package.admittedDigest) ||
                    []) {
                    const model = item.plan.functions.find((candidate) => candidate.id === adapter.function);
                    const nativeCategory = base.find((candidate) =>
                        candidate?.blocks?.includes(adapter.nativeType),
                    )?.category;
                    if (!model || !nativeCategory) {
                        return { status: 'NOT_READY', code: 'PRESENT_NATIVE_ADAPTER_MISMATCH' };
                    }
                    nextFacadeByBlockType.set(`func_${model.id}`, {
                        category: nativeCategory,
                        nativeType: adapter.nativeType,
                        boundPrefix: item.plan.package.admittedDigest.slice(0, 24),
                        boundSuffix: model.id.slice(-4),
                    });
                }
                for (const choice of adapterChoices.values()) {
                    if (choice.digest !== item.plan.package.admittedDigest) continue;
                    const nativeCategory = base.find((candidate) =>
                        candidate?.blocks?.includes(choice.nativeType),
                    )?.category;
                    if (!nativeCategory) {
                        return { status: 'NOT_READY', code: 'PRESENT_NATIVE_ADAPTER_MISMATCH' };
                    }
                    nextFacadeByBlockType.set(choice.paletteType, {
                        category: nativeCategory,
                        nativeType: choice.nativeType,
                        boundPrefix: choice.digest.slice(0, 24),
                        boundSuffix: choice.adapter.function.slice(-4),
                        dropdownTarget: {
                            plugin: item.plan.package.id,
                            function: choice.nativeType,
                            inputs: [],
                        },
                        adapterChoice: {
                            customType: choice.customType,
                            options: choice.options,
                            selected: choice.options[1].value,
                        },
                    });
                }
            }
            if (bindings.request.dropdowns?.length) {
                bindings.joinDropdownChoices(
                    bindings.request.dropdowns,
                    packageStates,
                    nextFacadeByBlockType,
                );
            }
            for (const blockType of menu.__entryRootFacadeByBlockType?.keys?.() || []) {
                if (!nextFacadeByBlockType.has(blockType)) {
                    restorePluginFunctionFacade(blockType);
                }
            }
            menu.__entryRootPackageFunctionIds = nextPackageFunctionIds;
            menu.__entryRootFacadeByBlockType = nextFacadeByBlockType;
            for (const [blockType, config] of nextFacadeByBlockType) {
                if (Entry.block?.[blockType] && !applyPluginFunctionFacade(blockType, config)) {
                    return { status: 'NOT_READY', code: 'PRESENT_FACADE_INITIAL_MISMATCH' };
                }
            }
            const desiredBlockTypes = new Set(presentedCategories.flatMap((item) => item.blocks));
            menu.__entryRootDesiredBlockTypes = desiredBlockTypes;
            const boundBlockTypes = new Set();
            const boundPlans = [
                ...[...packageStates.values()]
                    .filter((state) => state.isObjectBound)
                    .map((state) => state.plan),
                ...presentedArchives.map((item) => item.plan),
            ];
            for (const plan of boundPlans) {
                if (!plan.functions.some((model) => model.binding === 'object')) continue;
                const prefix = plan.package.admittedDigest.slice(0, 24);
                const pattern = new RegExp(`^ers0${prefix}[0-9a-f]{24}[0-9a-z]{4}$`);
                for (const id of Object.keys(Entry.variableContainer.functions_ || {})) {
                    if (pattern.test(id)) boundBlockTypes.add(`func_${id}`);
                }
            }
            menu.__entryRootBoundBlockTypes = boundBlockTypes;
            const nativeAdapterTargets = new Map();
            const nativeAdapterSourceTypes = new Set();
            for (const [digestValue, adapters] of activeNativeAdaptersByDigest) {
                const state = packageStates.get(digestValue);
                if (!state) continue;
                for (const adapter of adapters) {
                    const targetType = `func_${adapter.function}`;
                    nativeAdapterTargets.set(targetType, adapter.nativeType);
                    nativeAdapterSourceTypes.add(adapter.nativeType);
                    for (const category of base) {
                        category.blocks = category.blocks.map((type) =>
                            type === adapter.nativeType ? targetType : type,
                        );
                    }
                }
            }
            for (const [customType, nativeType] of flowChoiceTargets) {
                for (const category of base) {
                    category.blocks = category.blocks.map((type) =>
                        type === nativeType ? customType : type,
                    );
                }
            }
            await yieldToBrowser();
            if (!isCurrent()) return { status: 'NO_CHANGE', code: 'PRESENT_PROJECT_CHANGED' };
            if (
                !(await projectExistingFlowChoiceBlocks(previousFlowChoiceTargets, flowChoiceTargets)) ||
                flowOwner.prune?.() !== true
            ) {
                return { status: 'NOT_READY', code: 'PRESENT_FLOW_CHOICE_PROJECTION_MISMATCH' };
            }
            if (!isCurrent()) return { status: 'NO_CHANGE', code: 'PRESENT_PROJECT_CHANGED' };
            for (const category of presentedCategories) {
                if (globalThis.Lang?.Blocks) {
                    globalThis.Lang.Blocks[category.id.toUpperCase()] = category.label;
                }
                base.push({ category: category.id, blocks: category.blocks.slice() });
            }
            for (const item of presentedPackages) {
                const packageState = packageStates.get(item.plan.package.admittedDigest);
                if (item.plan.functions.some((model) => !Entry.variableContainer.getFunction(model.id))) {
                    const firstUseBlockTypes = new Set([
                        ...item.category.blocks,
                        ...item.functionChoices.flatMap((choice) =>
                            choice.options.map((option) => option.blockType),
                        ),
                    ]);
                    for (const blockType of firstUseBlockTypes) {
                        if (!attachFirstUse(packageState, blockType)) {
                            return { status: 'NOT_READY', code: 'PRESENT_FIRST_USE_MISMATCH' };
                        }
                    }
                    for (const adapter of packageState.activeNativeAdapters || []) {
                        if (!attachFirstUse(packageState, `func_${adapter.function}`)) {
                            return {
                                status: 'NOT_READY',
                                code: 'PRESENT_NATIVE_FIRST_USE_MISMATCH',
                            };
                        }
                    }

                    for (const choice of adapterChoices.values()) {
                        if (choice.digest !== item.plan.package.admittedDigest) continue;
                        if (!attachFirstUse(packageState, choice.paletteType)) {
                            return {
                                status: 'NOT_READY',
                                code: 'PRESENT_NATIVE_FIRST_USE_MISMATCH',
                            };
                        }
                    }
                }
            }
            for (const packageState of packageStates.values()) {
                for (const model of packageState.plan.functions) {
                    if (model.visibility !== 'public') continue;
                    const func = packageState.functions.get(model.id);
                    if (!func) continue;
                    func.blockMenuBlock?.destroy?.();
                    func.blockMenuBlock = null;
                    func.generateBlock?.();
                }
            }

            menu.__entryRootNativeAdapterTargets = nativeAdapterTargets;
            menu.__entryRootNativeAdapterSourceTypes = nativeAdapterSourceTypes;
            menu.__entryRootAdapterChoices = adapterChoices;
            menu.__entryRootFlowChoiceTargets = flowChoiceTargets;
            menu.setCategoryData(base);
            menu.__entryRootPendingPackages = packageStates;

            menu.__entryRootPresentationSources = presentationSources;
            menu.__entryRootPresentationLinkSources = packages.map((item) => item.plan);
            menu.__entryRootPresentationArchivePlans = [
                ...new Map(
                    presentedArchives.map((item) => [item.plan.package.admittedDigest, item.plan]),
                ).values(),
            ];
        }
        menu.__entryRootPresentationSignature = null;
        if (
            !ensurePackageLifecycleBoundary() ||
            !ensureNativeAdapterLifecycleBoundary() ||
            !ensureHostServiceArtifactMigration(menu.__entryRootPendingPackages) ||
            !ensureServiceLeadOrder(menu.__entryRootPendingPackages) ||
            !ensureObjectMetricLifecycleBoundary(menu.__entryRootPendingPackages) ||
            !ensureAccessOwnerArtifactNormalization()
        ) {
            return { status: 'NOT_READY', code: 'PRESENT_LIFECYCLE_BOUNDARY_MISMATCH' };
        }
        let serviceRestored = false;

        let collected = null;
        if (!isCurrent()) return { status: 'NO_CHANGE', code: 'PRESENT_PROJECT_CHANGED' };
        const relink = refreshOnly();
        const groupWithPlacement = samePlacementHistory(placementHistory, Entry.stateManager.undoStack_);
        const releaseServiceListRedraw = deferListRedraw();
        try {
            for (const packageState of liveSavedForm()
                ? []
                : menu.__entryRootPendingPackages?.values?.() || []) {
                if (relink) {
                    if (
                        !Entry.stateManager.redoStack_.length &&
                        rebindLazyImports(packageState, groupWithPlacement || serviceRestored) === 'REBOUND'
                    ) {
                        serviceRestored = true;
                    }
                    continue;
                }

                let references = null;
                const referencesOnce = (state) =>
                    (references ||= externalPublicReferences(state, (collected ||= projectBlockTypes())));
                const migration = migrateLegacyHostServices(packageState, referencesOnce);
                if (migration === 'FAILED') {
                    return { status: 'NOT_READY', code: 'ENTRY_HOST_SERVICE_MIGRATION_FAILED' };
                }
                if (migration === 'MIGRATED') {
                    references = null;
                    collected = null;
                }
                serviceRestored ||= migration === 'MIGRATED';
                const result = restoreMissingProjectService(packageState, false, referencesOnce);

                const lead = ensureServiceLeadObjects(packageState);
                const rebound = rebindLazyImports(packageState);
                serviceRestored ||= result === 'RESTORED' || lead === 'RESTORED' || rebound === 'REBOUND';
                if (serviceRestored) collected = null;
            }
        } finally {
            releaseServiceListRedraw();
        }
        await yieldToBrowser();
        if (!isCurrent()) return { status: 'NO_CHANGE', code: 'PRESENT_PROJECT_CHANGED' };
        if (serviceRestored) {
            before = capture('presentation');
            if (before.status !== 'CAPTURED') return before;
            historyBefore = Entry.stateManager.getUndoStack();
            redoBefore = Entry.stateManager.redoStack_.slice();
            for (const packageState of menu.__entryRootPendingPackages?.values?.() || []) {
                packageState.projectCanonical = null;
            }
        }
        if (
            !ensurePluginFunctionPaletteBoundary() ||
            !ensurePluginFunctionReferenceBoundary() ||
            !ensurePluginFunctionEditBoundary()
        ) {
            return { status: 'NOT_READY', code: 'PRESENT_PALETTE_REBIND_MISMATCH' };
        }

        ensureHiddenFunctionSaveText();
        for (const [blockType, config] of menu.__entryRootFacadeByBlockType || []) {
            if (!Entry.block?.[blockType]) continue;
            if (!applyPluginFunctionFacade(blockType, config)) {
                return { status: 'NOT_READY', code: 'PRESENT_FACADE_REBIND_MISMATCH' };
            }
        }
        for (const blockType of menu.__entryRootBoundBlockTypes || []) {
            const func = Entry.variableContainer.getFunction(blockType.slice(5));
            func?.blockMenuBlock?.destroy?.();
            if (func) func.blockMenuBlock = null;
            const config = resolvePluginFunctionFacade(menu, blockType);
            if (config && !applyPluginFunctionFacade(blockType, config)) {
                return { status: 'NOT_READY', code: 'PRESENT_BOUND_FACADE_MISMATCH' };
            }
            bindPluginFunctionCategory(blockType);
        }
        reconcilePluginFunctionEditEvents(menu);
        if (presentationChanged) {
            projectExistingPluginFunctionViews(Entry.container.getAllObjects?.() || []);
        }
        for (const category of presentedCategories) {
            for (const blockType of category.blocks) {
                if (!bindPluginFunctionCategory(blockType, category.id)) {
                    return { status: 'NOT_READY', code: 'PRESENT_CATEGORY_BIND_MISMATCH' };
                }
            }
        }

        const style =
            document.getElementById('entryroot-plugin-category-style') || document.createElement('style');
        style.id = 'entryroot-plugin-category-style';
        style.textContent = presentedCategories
            .map((category) =>
                [
                    `#entryCategory${category.id} {`,
                    `background-image:${category.appearance.normalIcon} !important;`,
                    'background-repeat:no-repeat !important;',
                    '}',
                    `.entrySelectedCategory#entryCategory${category.id} {`,
                    `background-color:${category.appearance.selectedColor} !important;`,
                    `border-color:${category.appearance.selectedColor} !important;`,
                    'color:#fff !important;',
                    `background-image:${category.appearance.selectedIcon} !important;`,
                    '}',
                ].join(''),
            )
            .join('\n');
        if (!style.parentNode) (document.head || document.documentElement).appendChild(style);
        for (const category of presentedCategories) {
            const element = menu._categoryElems?.[category.id]?.[0];
            if (!element) continue;
            element.textContent = category.label;
            element.title =
                category.title === category.label ? category.label : `${category.label} — ${category.title}`;
            if (element.dataset.entryrootEnsureVisible !== 'true') {
                element.dataset.entryrootEnsureVisible = 'true';
                element.addEventListener('click', () => {
                    requestAnimationFrame(() => {
                        if (element.isConnected && element.classList.contains('entrySelectedCategory')) {
                            element.scrollIntoView({ block: 'nearest' });
                        }
                    });
                });
            }
        }
        if (presentationChanged) {
            reconcileInternalPresentation(menu, currentPresentationPlans(menu));
        }
        if (presentedPackages.length && !ensureManagedFunctionStopBoundary()) {
            return { status: 'NOT_READY', code: 'PRESENT_FUNCTION_STOP_BOUNDARY_MISMATCH' };
        }

        if (!refreshNativeAdapterConfiguration()) {
            return { status: 'NOT_READY', code: 'PRESENT_NATIVE_ADAPTER_RUNTIME_MISMATCH' };
        }

        const inputBindingRules = new Map();
        for (const item of presentedPackages)
            for (const binding of item.inputBindings) {
                const model = item.plan.functions.find(
                    (candidate) => candidate.sourceId === binding.function,
                );
                if (!model) return { status: 'NOT_READY', code: 'PRESENT_INPUT_BINDING_TARGET_MISSING' };
                const blockType = `func_${model.id}`;
                if (!inputBindingRules.has(blockType)) inputBindingRules.set(blockType, []);
                const rules = inputBindingRules.get(blockType);
                if (!rules.some((rule) => rule.input === binding.input))
                    rules.push({
                        input: binding.input,
                        palettePosition: model.template
                            .filter((segment) => has(segment, 'input'))
                            .findIndex((segment) => segment.input === binding.input),
                        position:
                            model.template
                                .filter((segment) => has(segment, 'input'))
                                .findIndex((segment) => segment.input === binding.input) +
                            (model.binding === 'object' ? 1 : 0),
                        owner: item.plan.package.id,
                        resolver: binding.resolver,
                        collection: binding.collection,
                        index: binding.index,
                        boundPrefix:
                            model.binding === 'object' ? item.plan.package.admittedDigest.slice(0, 24) : null,
                        boundSuffix: model.binding === 'object' ? model.id.slice(-4) : null,
                    });
            }
        if (inputBindingRules.size && !ensureCallInputBoundary()) {
            return { status: 'NOT_READY', code: 'PRESENT_INPUT_BINDING_BOUNDARY_MISMATCH' };
        }

        const after = capture('presentation');
        const historyAfter = Entry.stateManager.getUndoStack();
        if (
            after.status !== 'CAPTURED' ||
            !samePresentationIdentity(after.projectIdentity, before.projectIdentity) ||
            after.contractCanonical !== before.contractCanonical ||
            historyAfter.length !== historyBefore.length ||
            historyBefore.some((state, index) => historyAfter[index] !== state) ||
            Entry.stateManager.redoStack_.length !== redoBefore.length ||
            redoBefore.some((state, index) => Entry.stateManager.redoStack_[index] !== state)
        ) {
            return { status: 'UNKNOWN', code: 'PRESENTATION_OUTCOME_UNKNOWN' };
        }
        menu.__entryRootInputBindingRules = inputBindingRules;

        warmObjectMetricsOnce();
        scheduleSaveTextWarmup();

        const initialLoad = artifactCompilerOwner?.watchProject?.() ?? (() => true);
        if (
            !relink &&
            !liveSavedForm() &&
            (await reinstallOldPackages(initialLoad).catch(() => false)) &&
            initialLoad()
        ) {
            return presentCategories(packages, archives);
        }
        const healOpenProject = (preferredId, isCurrent = initialLoad) => {
            if (!isCurrent() || globalThis.Entry?.playground?.blockMenu !== menu) return;
            if (liveSavedForm()) ensureSavedFormEditBoundary();
            normalizePresentedObjectSelection(preferredId);
            if (isCurrent !== initialLoad) {
                ensurePluginFunctionPaletteBoundary();
                reconcileInternalPresentation(menu, currentPresentationPlans(menu));
            }
            void schedule(async () => {
                if (artifactCompilerOwner?.blockDragActive?.())
                    await artifactCompilerOwner.waitForBlockDrop(isCurrent);
                if (!isCurrent() || liveSavedForm() || globalThis.Entry?.playground?.blockMenu !== menu)
                    return;
                resetOwnerNormalizer();
                const container = Entry.container;
                const reloaded = await reinstallOldPackages(isCurrent);
                if (!isCurrent() || globalThis.Entry?.container !== container) return;
                if (reloaded) return presentCategories(packages, archives);
                for (const state of menu.__entryRootPendingPackages?.values?.() || []) {
                    if (!isCurrent()) return;
                    await healUnboundFunctionBlocks(state).catch(() => {});
                }
            }).catch((error) => {
                console.warn('EntryRoot', error?.message || 'ENTRY_PACKAGE_PROJECT_REFRESH_FAILED');
            });
        };
        artifactCompilerOwner?.setAfterProjectLoad?.(healOpenProject);
        if (!relink)
            setTimeout(() => {
                if (!refreshOnly()) healOpenProject();
            }, 0);
        menu.__entryRootPresentationSignature = signature;
        return { status: 'SUCCESS', categories: presentedCategories.map((item) => item.id) };
    };

    return { presentCategories };
});
