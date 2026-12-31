'use strict';

globalThis[Symbol.for('entryroot.block-data.editor/1')].define?.('native-contracts', (bindings) => {
    const {
        has,
        canonical,
        nativeAdapterDispatcherIdPattern,
        pluginFunctionType,
        modelId,
        nativeSemanticPattern,
        validatePlan,
    } = bindings;

    const blockShape = (skeleton) => {
        if (skeleton === 'basic_string_field') return 'value';
        if (skeleton === 'basic_boolean_field') return 'boolean';
        if (['basic', 'basic_loop', 'basic_double_loop', 'basic_without_next'].includes(skeleton)) {
            return 'statement';
        }
        return null;
    };
    let paletteCategoryData = null;
    let paletteBlockTypes = new Set();
    const currentPaletteBlockTypes = (menu) => {
        const categoryData = menu?._categoryData;
        if (categoryData !== paletteCategoryData) {
            paletteCategoryData = categoryData;
            paletteBlockTypes = new Set((categoryData || []).flatMap((item) => item?.blocks || []));
        }
        return paletteBlockTypes;
    };
    const contractForBlock = (type) => {
        const Entry = globalThis.Entry;
        const menu = Entry?.getMainWS?.()?.getBlockMenu?.();
        const palette = currentPaletteBlockTypes(menu);
        const preservedNativeSource = menu?.__entryRootNativeAdapterSourceTypes?.has?.(type);
        const preservedFlowSource = [...(menu?.__entryRootFlowChoiceTargets?.values?.() || [])].includes(
            type,
        );
        const schema = Entry?.block?.[type];
        const shape = schema && blockShape(schema.skeleton);
        if (
            !schema ||
            (!palette.has(type) && !preservedNativeSource && !preservedFlowSource) ||
            !shape ||
            (schema.isNotFor || []).includes('functionInit')
        ) {
            throw new Error('ENTRY_BLOCK_UNAVAILABLE');
        }
        const byParamIndex = new Map();
        for (const [name, index] of Object.entries(schema.paramsKeyMap || {})) {
            if (Number.isInteger(index) && index >= 0 && !byParamIndex.has(index)) {
                byParamIndex.set(index, name);
            }
        }
        const decoration = new Set(['Indicator', 'LineBreak', 'Text', 'TextDynamic', 'Output']);
        let unnamed = 0;
        const params = (schema.params || []).map((param, index) => {
            const typeName = typeof param?.type === 'string' ? param.type : null;
            let name = byParamIndex.get(index) || null;
            if (!name && !decoration.has(typeName)) name = `INPUT_${++unnamed}`;
            let kind = 'data';
            if (!name) kind = 'decoration';
            else if (typeName === 'Block') kind = 'block';
            else if (typeName === 'DropdownDynamic') kind = 'menu';
            else if (typeName === 'Dropdown') kind = 'choice';
            const options =
                kind === 'choice' && Array.isArray(param?.options)
                    ? param.options
                          .filter((item) => Array.isArray(item) && item.length > 1)
                          .map((item) => String(item[1]))
                    : null;
            return {
                index,
                name,
                kind,
                type: typeName,
                accept: typeof param?.accept === 'string' ? param.accept : null,
                menuName: kind === 'menu' && typeof param?.menuName === 'string' ? param.menuName : null,
                options,
            };
        });
        const byStatementIndex = new Map();
        for (const [name, index] of Object.entries(schema.statementsKeyMap || {})) {
            if (Number.isInteger(index) && index >= 0 && !byStatementIndex.has(index)) {
                byStatementIndex.set(index, name);
            }
        }
        const statements = (schema.statements || []).map((statement, index) => ({
            index,
            name: byStatementIndex.get(index) || `DO_${index + 1}`,
            accept: typeof statement?.accept === 'string' ? statement.accept : null,
        }));
        return {
            type,
            skeleton: schema.skeleton,
            shape,
            needsLocalVariables: (schema.isNotFor || []).includes('useLocalVariables'),
            params,
            statements,
        };
    };
    const nativeAdapterContract = (plan, adapter) => {
        if (pluginFunctionType.test(adapter.nativeType)) {
            throw new Error('ENTRY_NATIVE_ADAPTER_SOURCE_INVALID');
        }
        const contract = contractForBlock(adapter.nativeType);
        const target = plan.functions.find((model) => model.id === adapter.function);
        const slots = contract.params.filter((item) => item.name);
        const slotNames = slots.map((item) => item.name).sort();
        const mappedNames = Object.keys(adapter.inputs).sort();
        const orderedTargetInputs =
            target?.template.filter((segment) => has(segment, 'input')).map((segment) => segment.input) || [];
        const orderedMappedInputs = slots.map((slot) => adapter.inputs[slot.name]);
        const expectedShape = target?.type === 'normal' ? 'statement' : 'value';
        if (
            !target ||
            target.visibility !== 'private' ||
            target.binding !== 'object' ||
            contract.shape !== expectedShape ||
            contract.statements.length ||
            slots.some((slot) => !['block', 'choice', 'menu'].includes(slot.kind)) ||
            canonical(slotNames) !== canonical(mappedNames) ||
            canonical(orderedTargetInputs) !== canonical(orderedMappedInputs)
        ) {
            throw new Error('ENTRY_NATIVE_ADAPTER_CONTRACT_MISMATCH');
        }
        return contract;
    };
    const nativeSemanticCalls = (schema) => {
        const calls = new Set();
        const visit = (value) => {
            if (typeof value === 'string') {
                const match = /^\s*([A-Za-z_$][A-Za-z0-9_$]*(?:\.[A-Za-z_$][A-Za-z0-9_$]*)+)\s*\(/.exec(
                    value,
                );
                if (match && nativeSemanticPattern.test(match[1])) calls.add(match[1]);
                return;
            }
            if (Array.isArray(value)) {
                value.forEach(visit);
                return;
            }
            if (value && typeof value === 'object') visit(value.syntax);
        };
        visit(schema?.syntax?.js);
        visit(schema?.syntax?.py);
        return [...calls].sort((left, right) => left.localeCompare(right, 'en'));
    };
    const nativePaletteBlockTypes = () => {
        const menu = globalThis.Entry?.getMainWS?.()?.getBlockMenu?.();
        const previousTargets =
            menu?.__entryRootNativeAdapterTargets instanceof Map
                ? menu.__entryRootNativeAdapterTargets
                : new Map();

        const previousFlowTargets =
            menu?.__entryRootFlowChoiceTargets instanceof Map ? menu.__entryRootFlowChoiceTargets : new Map();
        const types = new Set();
        for (const category of menu?._categoryData || []) {
            if (String(category?.category || '').startsWith('erplugin_')) continue;
            for (const type of category?.blocks || []) {
                const sourceType = previousTargets.get(type) || previousFlowTargets.get(type) || type;
                if (globalThis.Entry?.block?.[sourceType]) types.add(sourceType);
            }
        }
        return [...types].sort((left, right) => left.localeCompare(right, 'en'));
    };
    const nativeAdapterSuffix = (value) => {
        let hash = 2166136261;
        for (let index = 0; index < value.length; index += 1) {
            hash ^= value.charCodeAt(index);
            hash = Math.imul(hash, 16777619);
        }
        return ((hash >>> 0) % 36 ** 4).toString(36).padStart(4, '0');
    };
    const semanticAdapterWrapper = (plan, adapter, nativeType, occupiedIds, occupiedSources) => {
        const target = plan.functions.find((model) => model.id === adapter.function);
        if (!target) return null;
        const suffix = nativeAdapterSuffix(`${adapter.nativeSemantic}\u0000${nativeType}`);
        const id = `ers0${plan.package.admittedDigest.slice(0, 24)}${suffix}`;
        const sourceId = `native-${suffix}`;
        if (occupiedIds.has(id) || occupiedSources.has(sourceId)) return null;
        const invocation = {
            kind: 'call',
            function: target.sourceId,
            args: Object.fromEntries(
                target.inputs.map((item) => [item.id, { kind: 'input', input: item.id }]),
            ),
        };
        return {
            id,
            sourceId,
            type: target.type,
            visibility: 'private',
            binding: 'object',
            template: target.template,
            inputs: target.inputs.map((item, index) => ({
                ...item,
                parameterId: `${id}p${index.toString(36)}`,
            })),
            locals: [],
            body: target.type === 'normal' ? [invocation] : [],
            ...(target.type === 'value' ? { result: invocation } : {}),
        };
    };
    // 어댑터는 대상 블록의 입력과 문장 구조가 선언과 일치할 때만 적용한다.
    const resolveNativeAdapterPlan = (plan, inactiveNativeTypes = []) => {
        validatePlan(plan);
        const claims = new Map();
        const addClaim = (nativeType, adapter) => {
            if (inactiveNativeTypes.includes(nativeType)) return;
            if (!claims.has(nativeType)) claims.set(nativeType, []);
            claims.get(nativeType).push(adapter);
        };
        const paletteTypes = nativePaletteBlockTypes();
        for (const adapter of plan.nativeAdapters) {
            if (has(adapter, 'nativeType')) {
                addClaim(adapter.nativeType, adapter);
                continue;
            }
            for (const nativeType of paletteTypes) {
                if (
                    nativeSemanticCalls(globalThis.Entry?.block?.[nativeType]).includes(
                        adapter.nativeSemantic,
                    )
                )
                    addClaim(nativeType, adapter);
            }
        }
        const functions = plan.functions.slice();
        const concrete = [];
        const occupiedIds = new Set(functions.map((model) => model.id));
        const occupiedSources = new Set(functions.map((model) => model.sourceId));
        for (const nativeType of [...claims.keys()].sort((left, right) => left.localeCompare(right, 'en'))) {
            const candidates = claims.get(nativeType);
            if (candidates.length !== 1) continue;
            const adapter = candidates[0];
            if (has(adapter, 'nativeType')) {
                const candidatePlan = { ...plan, functions, nativeAdapters: [...concrete, adapter] };
                try {
                    nativeAdapterContract(candidatePlan, adapter);
                } catch {
                    continue;
                }
                concrete.push(adapter);
                continue;
            }
            if (functions.length >= 256) continue;
            const contract = (() => {
                try {
                    return contractForBlock(nativeType);
                } catch {
                    return null;
                }
            })();
            const slots = contract?.params?.filter((item) => item.name) || [];
            if (
                !contract ||
                contract.statements.length ||
                slots.some((slot) => !['block', 'choice', 'menu'].includes(slot.kind)) ||
                slots.length !== adapter.inputs.length
            )
                continue;
            const wrapper = semanticAdapterWrapper(plan, adapter, nativeType, occupiedIds, occupiedSources);
            if (!wrapper) continue;
            const resolved = {
                nativeType,
                function: wrapper.id,
                sourceFunction: wrapper.sourceId,
                inputs: Object.fromEntries(slots.map((slot, index) => [slot.name, adapter.inputs[index]])),
            };
            const candidatePlan = {
                ...plan,
                functions: [...functions, wrapper],
                nativeAdapters: [...concrete, resolved],
            };
            try {
                nativeAdapterContract(candidatePlan, resolved);
            } catch {
                continue;
            }
            functions.push(wrapper);
            occupiedIds.add(wrapper.id);
            occupiedSources.add(wrapper.sourceId);
            concrete.push(resolved);
        }
        return { ...plan, functions, nativeAdapters: concrete };
    };

    const planReadsObjectPosition = new WeakMap();
    const contractsForPlan = (plan) => {
        const usedBlockTypes = new Set(plan.usedBlockTypes);
        const known = planReadsObjectPosition.get(plan.functions);
        let reads = known?.length === plan.functions.length ? known.reads : undefined;
        if (reads === undefined) {
            reads = false;
            const visit = (value) => {
                if (reads) return;
                if (Array.isArray(value)) {
                    value.forEach(visit);
                    return;
                }
                if (!value || typeof value !== 'object') return;
                if (value.kind === 'objectPosition') {
                    reads = true;
                    return;
                }
                Object.values(value).forEach(visit);
            };
            plan.functions.forEach(visit);
            planReadsObjectPosition.set(plan.functions, { length: plan.functions.length, reads });
        }
        if (reads) {
            for (const type of [
                '_if',
                'boolean_basic_operator',
                'coordinate_mouse',
                'coordinate_object',
                'set_func_variable',
            ])
                usedBlockTypes.add(type);
        }
        const contracts = new Map([...usedBlockTypes].map((type) => [type, contractForBlock(type)]));
        for (const adapter of plan.nativeAdapters) {
            const contract = nativeAdapterContract(plan, adapter);
            contracts.set(contract.type, contract);
        }
        return [...contracts.values()].sort((left, right) => left.type.localeCompare(right.type, 'en'));
    };
    const sameContracts = (left, right) => canonical(left) === canonical(right);
    const LOGICAL_CADENCE_BLOCK_PREFIX = 'ersc';
    const logicalCadenceStableHex = (source) => {
        const text = String(source);
        let output = '';
        for (let lane = 0; lane < 6; lane += 1) {
            let hash = (2166136261 ^ Math.imul(lane + 1, 2654435761)) >>> 0;
            for (let index = 0; index < text.length; index += 1) {
                hash ^= text.charCodeAt(index) + lane;
                hash = Math.imul(hash, 16777619) >>> 0;
            }
            output += hash.toString(16).padStart(8, '0');
        }
        return output;
    };
    const logicalCadenceFunctionDescriptors = (plans) =>
        plans.map((plan) => ({
            prefix: plan.package.admittedDigest.slice(0, 24),
            packageIds: plan.functions
                .filter((model) => model.binding === 'package')
                .map((model) => model.id),
            objectSuffixes: plan.functions
                .filter((model) => model.binding === 'object')
                .map((model) => model.id.slice(-4)),
        }));
    const logicalCadenceGeneratedFunction = (configuration, functionId) => {
        const id = String(functionId || '');
        const dispatcher = id.match(nativeAdapterDispatcherIdPattern);
        if (
            dispatcher &&
            configuration?.generatedFunctions?.some((descriptor) => descriptor.prefix === dispatcher[1])
        )
            return true;
        for (const descriptor of configuration?.generatedFunctions || []) {
            if (descriptor.packageIds.includes(id)) return true;
            if (!id.startsWith(`ers0${descriptor.prefix}`) || id.length !== 56) continue;
            if (descriptor.objectSuffixes.includes(id.slice(-4))) return true;
        }
        return false;
    };
    const logicalCadenceCompiledBlock = (block) =>
        String(block?.id || '').startsWith(LOGICAL_CADENCE_BLOCK_PREFIX);
    const logicalCadenceFunctionId = (block) => {
        const type = String(block?.type || '');
        if (!type.startsWith('func_')) return '';
        if (typeof block?.getFuncId === 'function') return String(block.getFuncId() || '');
        return type.slice(5);
    };
    const logicalCadenceInternalFunctionModel = (_menu, value) => {
        const id = modelId(value);
        return /^ers0[0-9a-f]{48}cadr$/.test(id);
    };

    return {
        nativeAdapterContract,
        nativeAdapterSuffix,
        resolveNativeAdapterPlan,
        contractsForPlan,
        sameContracts,
        LOGICAL_CADENCE_BLOCK_PREFIX,
        logicalCadenceStableHex,
        logicalCadenceFunctionDescriptors,
        logicalCadenceGeneratedFunction,
        logicalCadenceCompiledBlock,
        logicalCadenceFunctionId,
        logicalCadenceInternalFunctionModel,
    };
});
