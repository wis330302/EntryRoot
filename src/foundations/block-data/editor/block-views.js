'use strict';

globalThis[Symbol.for('entryroot.block-data.editor/1')].define?.('block-views', (bindings, link) => {
    const { artifactCompilerOwner, JSON } = bindings;
    let liveSavedForm,
        unreadSharedLists,
        projectReferencedIds,
        pluginMenu,
        currentPresentationPlans,
        internalFunctionModel,
        hiddenObject;
    link((ports) => {
        ({
            liveSavedForm,
            unreadSharedLists,
            projectReferencedIds,
            pluginMenu,
            currentPresentationPlans,
            internalFunctionModel,
            hiddenObject,
        } = ports);
    });

    const nativeAdapterDispatcherIdPattern = /^ers0d([0-9a-f]{24})[0-9a-f]{24}[0-9a-z]{4}$/;

    const pluginFunctionType =
        /^func_(?:er_s0_[0-9a-f]{24}_[a-z][a-z0-9_-]{0,63}|ers0(?:g[0-9a-f]{48}(?:[0-9a-z]{4}|access[0-9]+)|d[0-9a-f]{48}[0-9a-z]{4}|[0-9a-f]{24}(?:[0-9a-f]{24})?[0-9a-z]{4}))$/;
    const FUNCTION_CHOICE_TYPE_COMMAND = -91007;
    const ADAPTER_CHOICE_TYPE_COMMAND = -91009;
    const DROPDOWN_COMMAND = -91012;

    const withAdapterChoiceField = (template, params) => {
        const count = params.length;
        const last = new RegExp(`%${count}(?!\\d)`);
        return params.at(-1)?.type === 'Indicator' && last.test(template)
            ? template.replace(last, `%${count + 1} %${count}`)
            : `${template} %${count + 1}`;
    };
    const facadeFields = Object.freeze([
        'skeleton',
        'color',
        'outerLine',
        'emphasizedColor',
        'class',
        'params',
        'template',
        'events',
        'isFor',
    ]);
    const prepareBlockViewForTypeChange = (block) => {
        const view = block?.view;
        if (!view) return;

        for (const field of [...(view._contents || []), ...(view._statements || [])]) {
            try {
                field?.destroy?.();
            } catch {}
        }
        view._contents = [];
        view._statements = [];
        view._paramMap = {};
    };
    const changePresentedFunctionType = (block, blockType) => {
        const Entry = globalThis.Entry;
        if (!block?.changeType || !Entry?.Block) {
            throw new Error('PRESENTATION_BLOCK_TYPE_CHANGE_UNAVAILABLE');
        }

        const params = (block.params || []).map((param) => {
            if (!(param instanceof Entry.Block)) return param;
            const model = param.toJSON();
            param.destroyView();
            return model;
        });
        block.set({ params });
        prepareBlockViewForTypeChange(block);
        block.changeType(blockType);
        if (block.view && !syncBlockViewAppearance(block)) {
            throw new Error('PRESENTATION_BLOCK_VIEW_APPEARANCE_UNAVAILABLE');
        }
        const linked = (block.params || []).every(
            (param) => !(param instanceof Entry.Block) || !param.view || param.view.block === param,
        );
        if (!linked) throw new Error('PRESENTATION_BLOCK_PARAM_VIEW_MISMATCH');
    };

    const adapterHasOwner = (type) => /^func_ers0g[0-9a-f]{48}[0-9a-z]{4}$/.test(type);
    const adapterOwner = (block) => {
        if (!adapterHasOwner(block.type)) return null;
        const slot = block.params?.[0];
        return { id: slot?.id, value: String(slot?.params?.[0]) };
    };
    const changeAdapterChoiceType = (block, blockType, nativeType, owner = null) => {
        const Entry = globalThis.Entry;
        const count = Entry?.block?.[nativeType]?.params?.length;
        if (!block?.changeType || !Entry?.Block || !Number.isInteger(count)) {
            throw new Error('PRESENTATION_BLOCK_TYPE_CHANGE_UNAVAILABLE');
        }
        const toFlow = Boolean(Entry.block?.[blockType]?.__entryRootFlowChoice);
        const offset = adapterHasOwner(block.type) ? 1 : 0;
        const shared = adapterHasOwner(blockType);
        if (offset || shared) {
            if (!owner || typeof owner.id !== 'string' || !owner.id || !/^\d+$/.test(owner.value)) {
                throw new Error('PRESENTATION_ADAPTER_OWNER_UNAVAILABLE');
            }
        }
        const params = (block.params || []).slice(offset, offset + count).map((param) => {
            if (!(param instanceof Entry.Block)) return param;
            const model = param.toJSON();
            param.destroyView();
            return model;
        });
        while (params.length < count) params.push(null);
        if (offset) block.params[0]?.destroyView?.();
        if (shared) params.unshift({ id: owner.id, type: 'text', params: [owner.value], statements: [] });
        block.set({ params: toFlow ? [...params, 'default'] : params });
        prepareBlockViewForTypeChange(block);
        block.changeType(blockType);
        if (block.view && !syncBlockViewAppearance(block)) {
            throw new Error('PRESENTATION_BLOCK_VIEW_APPEARANCE_UNAVAILABLE');
        }
    };
    const asElement = (value) => value?.node || value?.[0] || value;
    const syncBlockViewAppearance = (block) => {
        const view = block?.view;
        const schema = view?._schema;
        const path = asElement(view?._path);
        if (!view || !schema || !path || typeof view._updateColor !== 'function') return false;

        view._updateColor();
        const stroke = schema.outerLine || view._skeleton?.outerLine;
        if (stroke) path.setAttribute('stroke', stroke);
        else path.removeAttribute('stroke');
        return true;
    };

    const yieldToBrowser = async () => {
        await new Promise((resolve) => setTimeout(resolve, 0));
        if (artifactCompilerOwner?.blockDragActive?.() && !(await artifactCompilerOwner.waitForBlockDrop())) {
            throw new Error('PRESENTATION_PROJECT_CHANGED');
        }
    };

    const deferListRedraw = () => {
        const container = globalThis.Entry?.variableContainer;
        const original = container?.updateList;
        if (
            typeof original !== 'function' ||
            original.__entryRootListRedrawDeferred === true ||
            original.__entryRootListPaused === true ||
            original.__entryRootFunctionUiBatch === true
        )
            return () => {};
        const ownProperty = Object.prototype.hasOwnProperty.call(container, 'updateList');
        let requested = false;
        const deferred = function () {
            requested = true;
        };
        Object.defineProperty(deferred, '__entryRootListPaused', { value: true });
        container.updateList = deferred;
        let released = false;
        return () => {
            if (released) return;
            released = true;
            if (container.updateList === deferred) {
                if (ownProperty) container.updateList = original;
                else delete container.updateList;
            }
            if (requested) {
                try {
                    Reflect.apply(original, container, []);
                } catch {}
            }
        };
    };

    // 순정 값 블록으로 저장한 선택지를 편집기에 표시할 때만 복원한다.
    const restoreLoadedValueChoiceBlocks = (valueOwner) => {
        const Entry = globalThis.Entry;

        if (
            typeof valueOwner?.restoreLoaded !== 'function' ||
            !Entry?.Block ||
            Entry.engine?.isState?.('run') ||
            liveSavedForm()
        )
            return { restored: 0, failed: 0 };
        return valueOwner.restoreLoaded((block, restored) => {
            if (!Entry.block?.[restored.type] || !Array.isArray(block.params)) {
                throw new Error('PRESENTATION_VALUE_CHOICE_RESTORE_UNAVAILABLE');
            }
            for (const param of block.params) {
                if (!(param instanceof Entry.Block)) continue;
                param.doNotSplice = !(param.thread instanceof Entry.FieldOutput);
                param.destroy(false);
            }
            block.set({ params: restored.params });
            prepareBlockViewForTypeChange(block);
            block.changeType(restored.type);
            if (block.view && !syncBlockViewAppearance(block)) {
                throw new Error('PRESENTATION_BLOCK_VIEW_APPEARANCE_UNAVAILABLE');
            }
        });
    };

    const removeUnreadSharedLists = (selectedPlans, sources) => {
        const Entry = globalThis.Entry;
        const container = Entry?.variableContainer;
        if (!container?.getList || !Array.isArray(container.lists_) || !Entry.engine?.isState?.('stop'))
            return 0;
        const stale = [];
        for (const [digest, plan] of selectedPlans) {
            const kept = new Set(plan.sharedState.map((item) => item.entryId));
            for (const item of unreadSharedLists(sources.get(digest) || plan)) {
                const list = kept.has(item.entryId) ? null : container.getList(item.entryId);
                const values = list
                    ? (list.getArray?.() || list.array_ || []).map((cell) => String(cell?.data ?? cell))
                    : null;
                const initial = item.initial.map((literal) => String(literal.value));
                if (
                    values &&
                    values.length === initial.length &&
                    values.every((value, index) => value === initial[index])
                ) {
                    stale.push(list);
                }
            }
        }
        const referenced = projectReferencedIds(new Set(stale.map((list) => list.id_)));
        const removable = stale.filter((list) => !referenced.has(list.id_));
        for (const list of removable) {
            if (container.selected === list) container.select(null);
            list.remove();
            container.lists_.splice(container.lists_.indexOf(list), 1);
        }
        if (removable.length) {
            Entry.playground?.reloadPlayground?.();
            container.updateList?.();
        }
        return removable.length;
    };
    const projectExistingFlowChoiceBlocks = async (previousTargets, nextTargets) => {
        const Entry = globalThis.Entry;

        if (liveSavedForm()) return true;

        let releaseListRedraw = () => {};
        const holdListRedraw = () => {
            releaseListRedraw = deferListRedraw();
        };
        let sliceStarted = performance.now();
        const yieldAfterTypeChange = async () => {
            if (performance.now() - sliceStarted < 50) return;

            releaseListRedraw();
            await yieldToBrowser();
            holdListRedraw();
            sliceStarted = performance.now();
        };
        holdListRedraw();
        try {
            return await projectFlowChoiceSlices(previousTargets, nextTargets, yieldAfterTypeChange);
        } finally {
            releaseListRedraw();
        }
    };
    const projectFlowChoiceSlices = async (previousTargets, nextTargets, yieldAfterTypeChange) => {
        const Entry = globalThis.Entry;
        const retained = new Set(nextTargets.keys());

        const menu = pluginMenu();
        const plans = currentPresentationPlans(menu);
        const scripts = [
            ...(Entry?.container?.getAllObjects?.() || []).map((object, index) => ({
                code: hiddenObject(menu, object, plans) ? null : object?.script,
                key: `object:${object?.id || index}`,
            })),
            ...Object.values(Entry?.variableContainer?.functions_ || {}).map((model, index) => ({
                code: internalFunctionModel(menu, model) ? null : model?.content,
                key: `function:${model?.id || index}`,
            })),
        ].filter((item) => item.code);
        for (const { code } of scripts) {
            for (const block of code.getBlockList?.(false) || []) {
                const previousNative = previousTargets.get(block.type);
                if (previousNative && !retained.has(block.type)) {
                    const params = (block.params || []).slice(0, -1).map((param) => {
                        if (!(param instanceof Entry.Block)) return param;
                        const model = param.toJSON();
                        param.destroyView();
                        return model;
                    });
                    block.set({ params });
                    prepareBlockViewForTypeChange(block);
                    block.changeType(previousNative);
                    if (block.view && !syncBlockViewAppearance(block)) return false;
                    await yieldAfterTypeChange();
                }
            }
        }
        const nativeTargets = new Map();
        for (const [customType, nativeType] of nextTargets) {
            if (!nativeTargets.has(nativeType)) nativeTargets.set(nativeType, customType);
        }
        const flowOwner = globalThis[Symbol.for('entryroot.flow-choices/1')];
        for (const { code, key } of scripts) {
            const blocks = code.getBlockList?.(false) || [];
            const hasExistingChoice = blocks.some((block) => retained.has(block.type));

            if (!hasExistingChoice && !blocks.some((block) => nativeTargets.has(block.type))) continue;
            const nativeSource = hasExistingChoice ? null : JSON.stringify(code.toJSON());
            let projectedDefaults = 0;
            for (const block of blocks) {
                const customType = nativeTargets.get(block.type);
                if (!customType) continue;
                if (flowOwner?.rememberDefault?.(block, block.type) !== true) return false;
                const params = (block.params || []).map((param) => {
                    if (!(param instanceof Entry.Block)) return param;
                    const model = param.toJSON();
                    param.destroyView();
                    return model;
                });
                params.push('default');
                block.set({ params });
                prepareBlockViewForTypeChange(block);
                block.changeType(customType);
                if (block.view && !syncBlockViewAppearance(block)) return false;
                projectedDefaults += 1;
                await yieldAfterTypeChange();
            }

            if (
                !hasExistingChoice &&
                flowOwner?.primeDefaultScript?.(
                    key,
                    projectedDefaults ? JSON.stringify(code.toJSON()) : nativeSource,
                    nativeSource,
                    projectedDefaults,
                ) !== true
            )
                return false;
            await yieldAfterTypeChange();
        }
        return true;
    };

    return {
        nativeAdapterDispatcherIdPattern,
        pluginFunctionType,
        FUNCTION_CHOICE_TYPE_COMMAND,
        ADAPTER_CHOICE_TYPE_COMMAND,
        DROPDOWN_COMMAND,
        withAdapterChoiceField,
        facadeFields,
        changePresentedFunctionType,
        adapterHasOwner,
        adapterOwner,
        changeAdapterChoiceType,
        asElement,
        syncBlockViewAppearance,
        yieldToBrowser,
        deferListRedraw,
        restoreLoadedValueChoiceBlocks,
        removeUnreadSharedLists,
        projectExistingFlowChoiceBlocks,
    };
});
