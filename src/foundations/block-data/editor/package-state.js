'use strict';

globalThis[Symbol.for('entryroot.block-data.editor/1')].define?.('package-state', (bindings, link) => {
    const {
        codeText,
        capture,
        validatePlan,
        contractsForPlan,
        sameContracts,
        prepareFunctionCallSchemas,
        lowerPlan,
        resolveMenus,
        constructFunctionWithoutMenuRefresh,
        constructTransientFunctions,
        compactPrivateFunctionPlan,
        functionModelIsStored,
        selectScalarStatePlan,
    } = bindings;
    let stateResource, sharedStateModel, virtualServiceFunctionIds;
    link((ports) => {
        ({ stateResource, sharedStateModel, virtualServiceFunctionIds } = ports);
    });

    const LAZY_OPTIONAL_IMPORTS = true;
    const lazyImportSwaps = new WeakMap();
    const lazyFallbackName = (use) => `${use.fallbackState.name} · ${use.id}`;
    const ownFunctionPrefixes = (plan) => {
        const prefix = plan.package.admittedDigest.slice(0, 24);
        return [`ers0${prefix}`, `ers0g${prefix}`];
    };
    const providerPresentInEntry = (providerPrefix, resolution, dependency) => {
        const vc = globalThis.Entry?.variableContainer;

        if (!vc) return true;
        if (
            Object.keys(vc.functions_ || {}).some(
                (id) => id.startsWith(`ers0${providerPrefix}`) || id.startsWith(`ers0g${providerPrefix}`),
            )
        )
            return true;
        const stateIds = [...(vc.variables_ || []), ...(vc.lists_ || [])].map((item) =>
            String(item?.id_ || ''),
        );
        return dependency.objectBinding
            ? stateIds.some((id) => id.startsWith(`ers0r${providerPrefix}`))
            : stateIds.includes(resolution.entryId) ||
                  stateIds.some((id) => id.startsWith(`ers0s${providerPrefix}`));
    };
    const storedFunctionsReference = (plan, providerPrefix) => {
        const own = ownFunctionPrefixes(plan);
        for (const [id, func] of Object.entries(globalThis.Entry?.variableContainer?.functions_ || {})) {
            if (!own.some((prefix) => id.startsWith(prefix))) continue;
            let text;
            try {
                text = codeText(func.content);
            } catch {
                return true;
            }
            if (text.includes(`ers0r${providerPrefix}`) || text.includes(`ers0s${providerPrefix}`)) {
                return true;
            }
        }
        return false;
    };
    const selectImportBindingPlan = (sourcePlan) => {
        if (!LAZY_OPTIONAL_IMPORTS) return sourcePlan;
        const ownPrefix = sourcePlan.package.admittedDigest.slice(0, 24);
        const hostStates = new Set((sourcePlan.hostServices || []).map((service) => service.stateEntryId));
        const swaps = [];
        for (const use of sourcePlan.uses) {
            const resolution = sourcePlan.resolvedImports[use.id];
            if (
                !use.optional ||
                !use.fallbackState ||
                !resolution ||
                use.binding !== 'object' ||
                hostStates.has(resolution.entryId) ||
                resolution.entryId === use.fallbackState.entryId
            )
                continue;
            const dependency = sourcePlan.dependencyState.find((item) => item.entryId === resolution.entryId);
            if (!dependency) continue;
            const providerPrefix = dependency.objectBinding
                ? dependency.objectBinding.ownerDigest.slice(0, 24)
                : resolution.entryId.slice(5, 29);
            if (
                providerPrefix === ownPrefix ||
                providerPresentInEntry(providerPrefix, resolution, dependency) ||
                storedFunctionsReference(sourcePlan, providerPrefix)
            )
                continue;
            swaps.push({ use, dependency, providerPrefix });
        }
        if (!swaps.length) return sourcePlan;
        const taken = new Set([...sourcePlan.sharedState, ...sourcePlan.objectState].map((item) => item.id));
        const stateIdByUse = new Map();
        const addedObject = [];
        for (const { use } of swaps) {
            let id = use.id;
            for (let n = 2; taken.has(id); n += 1) id = `${use.id}-${n}`;
            taken.add(id);
            stateIdByUse.set(use.id, id);
            addedObject.push({
                id,
                kind: use.kind,

                name: lazyFallbackName(use),
                initial: { ...use.fallbackState.initial },
                entryId: use.fallbackState.entryId,
            });
        }

        const transform = (value) => {
            if (!value || typeof value !== 'object') return value;
            if (Array.isArray(value)) return value.map(transform);
            if (value.kind === 'imported' && stateIdByUse.has(value.import)) {
                return {
                    kind: 'block',
                    type: 'get_variable',
                    args: { VARIABLE: { kind: 'state', state: stateIdByUse.get(value.import) } },
                    branches: {},
                };
            }
            return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, transform(item)]));
        };
        const swapped = new Set(stateIdByUse.keys());
        const resolvedImports = Object.fromEntries(
            Object.entries(sourcePlan.resolvedImports).filter(([id]) => !swapped.has(id)),
        );
        const keptEntryIds = new Set(Object.values(resolvedImports).map((item) => item.entryId));
        const swappedEntryIds = new Set(swaps.map((swap) => swap.dependency.entryId));
        const plan = {
            ...sourcePlan,
            usedBlockTypes: [...new Set([...sourcePlan.usedBlockTypes, 'get_variable'])].sort(),
            objectState: [...sourcePlan.objectState, ...addedObject],
            uses: sourcePlan.uses.filter((use) => !swapped.has(use.id)),
            resolvedImports,
            dependencyState: sourcePlan.dependencyState.filter(
                (item) => !swappedEntryIds.has(item.entryId) || keptEntryIds.has(item.entryId),
            ),
            functions: sourcePlan.functions.map((model) => ({
                ...model,
                body: transform(model.body),
                ...(model.result === undefined ? {} : { result: transform(model.result) }),
            })),
        };
        lazyImportSwaps.set(
            plan,
            swaps.map((swap) => ({
                useId: swap.use.id,
                stateId: stateIdByUse.get(swap.use.id),
                binding: swap.use.binding,
                providerPrefix: swap.providerPrefix,
                providerEntryId: swap.dependency.entryId,
            })),
        );
        return plan;
    };

    const unreadSharedLists = (sourcePlan) => {
        const candidates = new Map();
        for (const item of sourcePlan.sharedState) {
            if (item.kind !== 'list') continue;
            candidates.set(item.id, item);
            candidates.set(item.entryId, item);
        }
        const read = new Set();
        const walk = (value) => {
            if (typeof value === 'string') {
                if (candidates.has(value)) read.add(candidates.get(value));
                return;
            }
            if (!value || typeof value !== 'object') return;
            if (Array.isArray(value)) {
                for (const item of value) walk(item);
                return;
            }
            for (const [key, item] of Object.entries(value)) {
                if (candidates.has(key)) read.add(candidates.get(key));
                walk(item);
            }
        };
        for (const [key, value] of Object.entries(sourcePlan)) {
            if (key !== 'sharedState') walk(value);
        }
        return sourcePlan.sharedState.filter((item) => item.kind === 'list' && !read.has(item));
    };

    const projectReferencedIds = (ids) => {
        const Entry = globalThis.Entry;
        const found = new Set();
        if (!ids.size) return found;
        const codes = [
            ...(Entry?.container?.getAllObjects?.() || []).map((object) => object?.script),
            ...Object.values(Entry?.variableContainer?.functions_ || {}).map((func) => func?.content),
        ];
        for (const code of codes) {
            for (const block of code?.getBlockList?.(false) || []) {
                for (const param of block?.params || []) {
                    if (typeof param === 'string' && ids.has(param)) found.add(param);
                }
            }
        }
        return found;
    };
    const omitUnreadSharedLists = (sourcePlan) => {
        const container = globalThis.Entry?.variableContainer;
        if (!container?.getList) return sourcePlan;
        const unread = unreadSharedLists(sourcePlan);
        if (!unread.length) return sourcePlan;
        const stored = new Set(
            unread.filter((item) => container.getList(item.entryId)).map((item) => item.entryId),
        );
        const referenced = projectReferencedIds(stored);
        const omitted = new Set(unread.filter((item) => !referenced.has(item.entryId)));
        if (!omitted.size) return sourcePlan;
        return { ...sourcePlan, sharedState: sourcePlan.sharedState.filter((item) => !omitted.has(item)) };
    };
    const selectStoredFunctionPlan = (sourcePlan) => {
        sourcePlan = selectScalarStatePlan(sourcePlan);
        const compact = compactPrivateFunctionPlan(sourcePlan);
        if (!compact.removed.length) return omitUnreadSharedLists(sourcePlan);
        return omitUnreadSharedLists(
            compact.removed.some((model) => functionModelIsStored(sourcePlan, model))
                ? sourcePlan
                : compact.plan,
        );
    };
    const selectFunctionPlan = (sourcePlan) => {
        const bound = selectImportBindingPlan(sourcePlan);
        const plan = selectStoredFunctionPlan(bound);

        if (lazyImportSwaps.has(bound)) lazyImportSwaps.set(plan, lazyImportSwaps.get(bound));
        return plan;
    };

    class PaletteFunctions extends Map {
        handedOff = new Map();
        refillQueued = false;
        handOff(id, func, model) {
            this.handedOff.set(id, { func, model });
            this.queueRefill();
        }
        refill(id) {
            const item = this.handedOff.get(id);
            this.handedOff.delete(id);
            if (!item || super.get(id) !== item.func) return;
            try {
                const fresh = constructFunctionWithoutMenuRefresh(item.model);
                if (fresh.blockMenuBlock && typeof fresh.blockMenuBlock.destroy === 'function') {
                    fresh.blockMenuBlock.destroy();
                    fresh.blockMenuBlock = null;
                }
                if (typeof fresh.generateBlock === 'function') fresh.generateBlock();
                super.set(id, fresh);
            } catch {
                super.delete(id);
            }
        }
        flush() {
            for (const id of [...this.handedOff.keys()]) this.refill(id);
        }
        queueRefill() {
            if (this.refillQueued || typeof requestIdleCallback !== 'function') return;
            this.refillQueued = true;
            const run = (deadline) => {
                this.refillQueued = false;
                let done = 0;
                for (const id of this.handedOff.keys()) {
                    if (done > 0 && deadline.timeRemaining() <= 4) break;
                    done += 1;
                    this.refill(id);
                }
                if (this.handedOff.size) this.queueRefill();
            };
            requestIdleCallback(run, { timeout: 2000 });
        }

        get(id) {
            if (this.handedOff.has(id)) this.refill(id);
            return super.get(id);
        }
        has(id) {
            if (this.handedOff.has(id)) this.refill(id);
            return super.has(id);
        }
        keys() {
            if (this.handedOff.size) this.flush();
            return super.keys();
        }
        values() {
            if (this.handedOff.size) this.flush();
            return super.values();
        }
        entries() {
            if (this.handedOff.size) this.flush();
            return super.entries();
        }
        forEach(callback, thisArg) {
            if (this.handedOff.size) this.flush();
            return super.forEach(callback, thisArg);
        }
        [Symbol.iterator]() {
            if (this.handedOff.size) this.flush();
            return super[Symbol.iterator]();
        }
    }

    const preparePackageState = async (sourcePlan, projectCanonical) => {
        validatePlan(sourcePlan);
        const plan = selectFunctionPlan(sourcePlan);
        validatePlan(plan);
        const Entry = globalThis.Entry;
        const virtualServiceFunctions = virtualServiceFunctionIds(plan);
        const packageModels = plan.functions.filter(
            (item) => item.binding === 'package' && !virtualServiceFunctions.has(item.id),
        );
        const objectModels = plan.functions.filter((item) => item.binding === 'object');
        const isObjectBound = objectModels.length > 0;
        const existing = packageModels.map((item) => Entry.variableContainer.getFunction(item.id));
        const existingCount = existing.filter(Boolean).length;
        const functionRegistry = Entry.variableContainer.functions_;
        const borrowedFunctions = existingCount > 0;
        const sharedStateItems = [
            ...new Map(
                [...plan.sharedState, ...plan.dependencyState.filter((item) => !item.objectBinding)].map(
                    (item) => [item.entryId, item],
                ),
            ).values(),
        ];
        const sharedStateModels = sharedStateItems.map(sharedStateModel);
        const sharedResources = sharedStateItems.map(stateResource);
        const existingSharedCount = sharedResources.filter(Boolean).length;
        const ownSharedResources = plan.sharedState.map(stateResource);
        const existingOwnSharedCount = ownSharedResources.filter(Boolean).length;
        if (existingOwnSharedCount && existingOwnSharedCount !== ownSharedResources.length) {
            throw new Error('ENTRY_SHARED_STATE_PARTIAL');
        }
        if (
            !isObjectBound &&
            existingCount === packageModels.length &&
            existingSharedCount === sharedResources.length
        ) {
            return {
                active: false,
                plan,
                isObjectBound,
                contracts: null,
                models: [],
                pendingMenus: new Map(),
                projectCanonical,
                sourcePlan,
                functionRegistry,
                borrowedFunctions,
                functions: new Map(existing.map((func) => [func.id, func])),
                sharedStateItems,
                sharedStateModels,
                packageModels,
                objectModels,
                objectBindings: new Map(),
            };
        }
        const contracts = contractsForPlan(plan);
        prepareFunctionCallSchemas(plan);
        const lowered = lowerPlan(
            plan,
            contracts,
            null,
            (model) =>
                model.binding === 'package' &&
                !virtualServiceFunctions.has(model.id) &&
                !Entry.variableContainer.functions_[model.id],
        );
        const functions = new PaletteFunctions([
            ...existing.filter(Boolean).map((func) => [func.id, func]),
            ...(await constructTransientFunctions(lowered)),
        ]);
        prepareFunctionCallSchemas(plan);
        return {
            active: false,
            plan,
            isObjectBound,
            contracts,
            models: lowered.map((item) => item.model),
            pendingMenus: new Map(lowered.map((item) => [item.model.id, item.pendingMenus])),
            projectCanonical,
            sourcePlan,
            functionRegistry,
            borrowedFunctions,
            functions,
            sharedStateItems,
            sharedStateModels,
            packageModels,
            objectModels,
            objectBindings: new Map(),
        };
    };

    const refreshPendingMenus = async (packageState) => {
        const before = capture();
        if (before.status !== 'CAPTURED') return false;
        const pendingCount = [...packageState.pendingMenus.values()].reduce(
            (count, items) => count + items.length,
            0,
        );
        if (!pendingCount || before.projectCanonical === packageState.projectCanonical) return true;
        try {
            if (
                !packageState.contracts ||
                !sameContracts(contractsForPlan(packageState.plan), packageState.contracts)
            ) {
                return false;
            }
            for (const [functionId, pendingMenus] of packageState.pendingMenus) {
                if (!pendingMenus?.length) continue;
                const func = packageState.functions.get(functionId);
                if (!func) return false;
                await resolveMenus(func, pendingMenus);
            }
            const after = capture();
            if (after.status !== 'CAPTURED' || after.projectCanonical !== before.projectCanonical)
                return false;
            packageState.projectCanonical = before.projectCanonical;
            return true;
        } catch {
            return false;
        }
    };

    return {
        LAZY_OPTIONAL_IMPORTS,
        lazyImportSwaps,
        lazyFallbackName,
        ownFunctionPrefixes,
        unreadSharedLists,
        projectReferencedIds,
        selectFunctionPlan,
        PaletteFunctions,
        preparePackageState,
        refreshPendingMenus,
    };
});
