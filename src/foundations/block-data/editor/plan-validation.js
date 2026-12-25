'use strict';

globalThis[Symbol.for('entryroot.block-data.editor/1')].define?.('plan-validation', (bindings, link) => {
    const { has, inputWidgetKind, exactKeys } = bindings;
    let serviceStepsEveryEntryTick, serviceSignalsSameTick;
    link((ports) => {
        ({ serviceStepsEveryEntryTick, serviceSignalsSameTick } = ports);
    });

    const exactOptionalKeys = (value, required, optional) =>
        Boolean(
            value &&
            typeof value === 'object' &&
            !Array.isArray(value) &&
            required.every((key) => has(value, key)) &&
            Object.keys(value).every((key) => required.includes(key) || optional.includes(key)),
        );
    const localIdPattern = /^[a-z][a-z0-9_-]{0,63}$/;

    const paletteOrder = (models, palette) =>
        Array.isArray(palette)
            ? palette.map((id) => models.find((model) => model.sourceId === id)).filter(Boolean)
            : models;
    const blockTypePattern = /^[A-Za-z_][A-Za-z0-9_.:-]{0,127}$/;
    const nativeSemanticPattern = /^[A-Za-z_$][A-Za-z0-9_$]{0,63}(?:\.[A-Za-z_$][A-Za-z0-9_$]{0,63}){1,7}$/;
    const functionIdPattern = /^ers0[0-9a-f]{24}[0-9a-z]{4}$/;
    const stateIdPattern = /^ers0r[0-9a-f]{24}[0-9a-z]{4}$/;
    const sharedStateIdPattern = /^ers0s[0-9a-f]{24}[0-9a-z]{4}$/;
    const serviceObjectBaseIdPattern = /^ers0o[0-9a-f]{24}0000$/;
    const serviceObjectIdPattern = /^ers0o[0-9a-f]{24}[0-9a-z]{4}$/;
    const serviceMessageIdPattern = /^ers0m[0-9a-f]{24}[0-9a-z]{4}$/;

    const scalarAddressMatches = (address, target) =>
        Boolean(
            target &&
            (address.index === undefined
                ? target.kind === address.kind
                : target.kind === 'list' &&
                  Number.isInteger(address.index) &&
                  address.index >= 1 &&
                  Array.isArray(target.initial) &&
                  address.index <= target.initial.length),
        );
    const validatePlan = (plan) => {
        if (
            !exactOptionalKeys(
                plan,
                [
                    'schema',
                    'package',
                    'usedBlockTypes',
                    'sharedState',
                    'objectState',
                    'provides',
                    'uses',
                    'resolvedImports',
                    'dependencyState',
                    'dependencyStatus',
                    'hostServices',
                    'nativeAdapters',
                    'functions',
                ],
                ['projectService', 'valueChoices'],
            ) ||
            (plan.valueChoices !== undefined &&
                (!Array.isArray(plan.valueChoices) || plan.valueChoices.length > 8)) ||
            plan.schema !== 'entryroot.commit-functions/10' ||
            !exactKeys(plan.package, ['id', 'version', 'admittedDigest', 'categories']) ||
            !/^[0-9a-f]{64}$/.test(plan.package.admittedDigest) ||
            !Array.isArray(plan.package.categories) ||
            plan.package.categories.length < 1 ||
            !Array.isArray(plan.usedBlockTypes) ||
            !Array.isArray(plan.sharedState) ||
            plan.sharedState.length > 256 ||
            !Array.isArray(plan.objectState) ||
            plan.objectState.length > 256 ||
            !Array.isArray(plan.provides) ||
            plan.provides.length > 256 ||
            !Array.isArray(plan.uses) ||
            plan.uses.length > 256 ||
            !plan.resolvedImports ||
            typeof plan.resolvedImports !== 'object' ||
            Array.isArray(plan.resolvedImports) ||
            !Array.isArray(plan.dependencyState) ||
            plan.dependencyState.length > 256 ||
            ![
                'UNRESOLVED',
                'READY',
                'PROVIDER_MISSING',
                'PROVIDER_AMBIGUOUS',
                'PROVIDER_KIND_MISMATCH',
            ].includes(plan.dependencyStatus) ||
            !Array.isArray(plan.hostServices) ||
            plan.hostServices.length > 16 ||
            !Array.isArray(plan.nativeAdapters) ||
            plan.nativeAdapters.length > 256 ||
            !Array.isArray(plan.functions) ||
            plan.functions.length < 1 ||
            plan.functions.length > 256
        ) {
            throw new Error('COMMIT_PLAN_INVALID');
        }
        const usedBlockTypes = new Set();
        for (const type of plan.usedBlockTypes) {
            if (typeof type !== 'string' || !blockTypePattern.test(type) || usedBlockTypes.has(type))
                throw new Error('COMMIT_BLOCK_TYPES_INVALID');
            usedBlockTypes.add(type);
        }
        const stateBySource = new Map();
        const stateByEntryId = new Map();
        const validateStateItems = (items, entryIdPattern, code) => {
            for (const item of items) {
                const variableInitial =
                    item?.kind === 'variable' &&
                    exactKeys(item.initial, ['kind', 'value']) &&
                    item.initial.kind === 'literal' &&
                    typeof item.initial.value === 'string';
                const listInitial =
                    item?.kind === 'list' &&
                    Array.isArray(item.initial) &&
                    item.initial.every(
                        (value) =>
                            exactKeys(value, ['kind', 'value']) &&
                            value.kind === 'literal' &&
                            typeof value.value === 'string',
                    );
                const table =
                    item?.kind === 'table' &&
                    code === 'COMMIT_SHARED_STATE_INVALID' &&
                    exactKeys(item, ['id', 'kind', 'name', 'columns', 'initial', 'entryId']) &&
                    typeof item.columns === 'string' &&
                    /^(?:[1-9]\d?|100)$/.test(item.columns) &&
                    Array.isArray(item.initial) &&
                    !item.initial.length;
                if (
                    (!table && !exactKeys(item, ['id', 'kind', 'name', 'initial', 'entryId'])) ||
                    !localIdPattern.test(item.id) ||
                    (!['variable', 'list'].includes(item.kind) && !table) ||
                    typeof item.name !== 'string' ||
                    !entryIdPattern.test(item.entryId) ||
                    (!variableInitial && !listInitial && !table) ||
                    stateBySource.has(item.id) ||
                    stateByEntryId.has(item.entryId)
                ) {
                    throw new Error(code);
                }
                stateBySource.set(item.id, item);
                stateByEntryId.set(item.entryId, item);
            }
        };
        validateStateItems(plan.sharedState, sharedStateIdPattern, 'COMMIT_SHARED_STATE_INVALID');
        validateStateItems(plan.objectState, stateIdPattern, 'COMMIT_OBJECT_STATE_INVALID');
        const dependencyEntryIds = new Set();
        for (const item of plan.dependencyState) {
            const objectDependency = item?.objectBinding;
            const variableInitial =
                item?.kind === 'variable' &&
                exactKeys(item.initial, ['kind', 'value']) &&
                item.initial.kind === 'literal' &&
                typeof item.initial.value === 'string';
            const listInitial =
                item?.kind === 'list' &&
                Array.isArray(item.initial) &&
                item.initial.every(
                    (value) =>
                        exactKeys(value, ['kind', 'value']) &&
                        value.kind === 'literal' &&
                        typeof value.value === 'string',
                );
            if (
                !exactOptionalKeys(item, ['id', 'kind', 'name', 'initial', 'entryId'], ['objectBinding']) ||
                !localIdPattern.test(item.id) ||
                !['variable', 'list'].includes(item.kind) ||
                typeof item.name !== 'string' ||
                (objectDependency
                    ? !exactKeys(objectDependency, ['ownerDigest']) ||
                      !/^[0-9a-f]{64}$/.test(objectDependency.ownerDigest) ||
                      !stateIdPattern.test(item.entryId)
                    : !sharedStateIdPattern.test(item.entryId)) ||
                (!variableInitial && !listInitial) ||
                dependencyEntryIds.has(item.entryId)
            ) {
                throw new Error('COMMIT_DEPENDENCY_STATE_INVALID');
            }
            dependencyEntryIds.add(item.entryId);
        }
        const capabilityPattern = /^[a-z][a-z0-9-]*(?:\.[a-z0-9][a-z0-9-]*)*\/v[1-9]\d*$/;
        const providedCapabilities = new Set();
        for (const item of plan.provides) {
            const states = item?.binding === 'object' ? plan.objectState : plan.sharedState;
            const target = states.find((state) => state.entryId === item?.entryId);
            if (
                !exactOptionalKeys(item, ['capability', 'kind', 'entryId', 'binding'], ['index']) ||
                !capabilityPattern.test(item.capability) ||
                item.capability.startsWith('entryroot.host.') ||
                item.kind !== 'variable' ||
                !['package', 'object'].includes(item.binding) ||
                !scalarAddressMatches(item, target) ||
                providedCapabilities.has(item.capability)
            ) {
                throw new Error('COMMIT_PROVIDES_INVALID');
            }
            providedCapabilities.add(item.capability);
        }
        const usesById = new Map();
        for (const item of plan.uses) {
            if (
                !exactOptionalKeys(
                    item,
                    ['id', 'capability', 'kind', 'optional', 'binding'],
                    ['fallbackState'],
                ) ||
                !localIdPattern.test(item.id) ||
                !capabilityPattern.test(item.capability) ||
                item.kind !== 'variable' ||
                !['package', 'object'].includes(item.binding) ||
                typeof item.optional !== 'boolean' ||
                item.optional !== has(item, 'fallbackState') ||
                usesById.has(item.id)
            ) {
                throw new Error('COMMIT_USES_INVALID');
            }
            if (
                item.fallbackState &&
                (!exactOptionalKeys(
                    item.fallbackState,
                    ['id', 'kind', 'name', 'initial', 'entryId'],
                    ['objectBinding'],
                ) ||
                    item.fallbackState.id !== item.id ||
                    item.fallbackState.kind !== item.kind ||
                    typeof item.fallbackState.name !== 'string' ||
                    (item.binding === 'object'
                        ? !exactKeys(item.fallbackState.objectBinding, ['ownerDigest']) ||
                          !/^[0-9a-f]{64}$/.test(item.fallbackState.objectBinding.ownerDigest) ||
                          !stateIdPattern.test(item.fallbackState.entryId)
                        : item.fallbackState.objectBinding !== undefined ||
                          !sharedStateIdPattern.test(item.fallbackState.entryId)) ||
                    !exactKeys(item.fallbackState.initial, ['kind', 'value']) ||
                    item.fallbackState.initial.kind !== 'literal' ||
                    typeof item.fallbackState.initial.value !== 'string')
            ) {
                throw new Error('COMMIT_USES_INVALID');
            }
            usesById.set(item.id, item);
        }
        for (const [id, resolution] of Object.entries(plan.resolvedImports)) {
            const use = usesById.get(id);
            if (
                !use ||
                !exactOptionalKeys(resolution, ['kind', 'entryId', 'binding'], ['index']) ||
                resolution.kind !== use.kind ||
                resolution.binding !== use.binding ||
                (resolution.binding === 'object'
                    ? !stateIdPattern.test(resolution.entryId)
                    : !sharedStateIdPattern.test(resolution.entryId)) ||
                !scalarAddressMatches(
                    resolution,
                    plan.dependencyState.find((item) => item.entryId === resolution.entryId),
                )
            ) {
                throw new Error('COMMIT_IMPORT_RESOLUTION_INVALID');
            }
        }
        if (
            (plan.dependencyStatus === 'UNRESOLVED' &&
                (Object.keys(plan.resolvedImports).length || plan.dependencyState.length)) ||
            (plan.dependencyStatus === 'READY' &&
                plan.uses.some((item) => !has(plan.resolvedImports, item.id)))
        ) {
            throw new Error('COMMIT_IMPORT_RESOLUTION_INVALID');
        }
        const hostCapabilities = new Set();
        const hostRequiredBlocks = [
            'boolean_basic_operator',
            'coordinate_object',
            'locate_xy',
            'message_cast',
            'message_cast_wait',
            'move_xy_time',
            'repeat_inf',
            'set_variable',
            'stop_object',
        ];
        for (const service of plan.hostServices) {
            const labels = service?.labels;
            const matchingUse = plan.uses.find((item) => item.capability === service?.capability);
            const resolution = matchingUse && plan.resolvedImports[matchingUse.id];
            if (
                !exactKeys(service, [
                    'capability',
                    'recipe',
                    'stateEntryId',
                    'controllerObjectId',
                    'probeObjectId',
                    'resetMessageId',
                    'sampleMessageId',
                    'labels',
                ]) ||
                service.capability !== 'entryroot.host.nominal-tick-seconds/v1' ||
                service.recipe !== 'entryroot.host-service.native-motion-first-step/v1' ||
                !labels ||
                typeof labels !== 'object' ||
                Array.isArray(labels) ||
                typeof labels.ko !== 'string' ||
                !labels.ko ||
                typeof labels.en !== 'string' ||
                !labels.en ||
                Object.keys(labels).some((key) => !['ko', 'en', 'jp', 'vn'].includes(key)) ||
                Object.values(labels).some((value) => typeof value !== 'string' || !value) ||
                !sharedStateIdPattern.test(service.stateEntryId) ||
                !serviceObjectBaseIdPattern.test(service.controllerObjectId) ||
                !serviceObjectBaseIdPattern.test(service.probeObjectId) ||
                service.controllerObjectId === service.probeObjectId ||
                !serviceMessageIdPattern.test(service.resetMessageId) ||
                !serviceMessageIdPattern.test(service.sampleMessageId) ||
                service.resetMessageId === service.sampleMessageId ||
                !matchingUse ||
                matchingUse.kind !== 'variable' ||
                resolution?.entryId !== service.stateEntryId ||
                !plan.dependencyState.some(
                    (item) => item.entryId === service.stateEntryId && item.kind === 'variable',
                ) ||
                hostRequiredBlocks.some((type) => !usedBlockTypes.has(type)) ||
                hostCapabilities.has(service.capability)
            ) {
                throw new Error('COMMIT_HOST_SERVICE_INVALID');
            }
            hostCapabilities.add(service.capability);
        }
        const bySource = new Map();
        const functionIds = new Set();
        for (const model of plan.functions) {
            if (
                !exactOptionalKeys(
                    model,
                    [
                        'id',
                        'sourceId',
                        'type',
                        'visibility',
                        'binding',
                        'template',
                        'inputs',
                        'locals',
                        'body',
                    ],
                    ['category', 'result', 'presentation'],
                ) ||
                !functionIdPattern.test(model.id) ||
                !localIdPattern.test(model.sourceId) ||
                !['normal', 'value'].includes(model.type) ||
                !['public', 'private'].includes(model.visibility) ||
                !['package', 'object'].includes(model.binding) ||
                (model.visibility === 'public') !== (typeof model.category === 'string') ||
                (model.type === 'value') !== has(model, 'result') ||
                (model.presentation !== undefined &&
                    (model.presentation !== 'boolean' ||
                        model.type !== 'value' ||
                        model.visibility !== 'public')) ||
                !Array.isArray(model.template) ||
                !Array.isArray(model.inputs) ||
                !Array.isArray(model.locals) ||
                !Array.isArray(model.body) ||
                functionIds.has(model.id) ||
                bySource.has(model.sourceId)
            ) {
                throw new Error('COMMIT_FUNCTION_INVALID');
            }
            functionIds.add(model.id);
            bySource.set(model.sourceId, model);
            const inputIds = new Set();
            for (const input of model.inputs) {
                const widget = inputWidgetKind(input);
                if (
                    !exactOptionalKeys(
                        input,
                        ['id', 'kind', 'parameterId'],
                        ['default', 'widget', 'choices'],
                    ) ||
                    (input.widget !== undefined &&
                        (input.kind !== 'string' ||
                            model.visibility !== 'public' ||
                            !['angle', 'object', 'choice', 'collision', 'hidden'].includes(input.widget))) ||
                    (['object', 'choice'].includes(input.kind) &&
                        (model.visibility !== 'public' || input.widget !== undefined)) ||
                    (widget === 'choice'
                        ? !Array.isArray(input.choices) ||
                          !input.choices.length ||
                          input.choices.length > 32 ||
                          new Set(input.choices).size !== input.choices.length ||
                          input.choices.some(
                              (v) =>
                                  typeof v !== 'string' ||
                                  !v.length ||
                                  v.length > 64 ||
                                  /[\u0000-\u001f\u007f]/u.test(v),
                          )
                        : input.choices !== undefined) ||
                    !localIdPattern.test(input.id) ||
                    !['string', 'boolean', 'object', 'choice'].includes(input.kind) ||
                    typeof input.parameterId !== 'string' ||
                    !input.parameterId.startsWith(model.id + 'p') ||
                    inputIds.has(input.id)
                )
                    throw new Error('COMMIT_FUNCTION_INPUT_INVALID');
                inputIds.add(input.id);
            }
            const localIds = new Set();
            for (const item of model.locals) {
                if (
                    !exactKeys(item, ['id', 'name', 'initial', 'entryId']) ||
                    !localIdPattern.test(item.id) ||
                    typeof item.name !== 'string' ||
                    typeof item.entryId !== 'string' ||
                    !item.entryId.startsWith(model.id + '_') ||
                    localIds.has(item.id)
                )
                    throw new Error('COMMIT_FUNCTION_LOCAL_INVALID');
                localIds.add(item.id);
            }
        }
        const visit = (node, model, context, depth = 0) => {
            if (!node || typeof node !== 'object' || Array.isArray(node) || depth > 256) {
                throw new Error('COMMIT_NODE_INVALID');
            }
            if (node.kind === 'literal') {
                if (
                    !exactKeys(node, ['kind', 'value']) ||
                    (typeof node.value !== 'string' && typeof node.value !== 'boolean')
                ) {
                    throw new Error('COMMIT_NODE_INVALID');
                }
                return;
            }
            if (node.kind === 'input') {
                if (
                    !exactKeys(node, ['kind', 'input']) ||
                    !model.inputs.some((item) => item.id === node.input)
                ) {
                    throw new Error('COMMIT_NODE_INVALID');
                }
                return;
            }
            if (node.kind === 'local') {
                if (
                    !exactKeys(node, ['kind', 'local']) ||
                    !model.locals.some((item) => item.id === node.local)
                ) {
                    throw new Error('COMMIT_NODE_INVALID');
                }
                return;
            }
            if (node.kind === 'state') {
                if (
                    !exactKeys(node, ['kind', 'state']) ||
                    context !== 'argument' ||
                    !stateBySource.has(node.state) ||
                    (model.binding === 'package' && plan.objectState.some((item) => item.id === node.state))
                ) {
                    throw new Error('COMMIT_NODE_INVALID');
                }
                return;
            }
            if (node.kind === 'imported') {
                const importedUse = usesById.get(node.import);
                if (
                    !exactKeys(node, ['kind', 'import']) ||
                    context === 'statement' ||
                    !importedUse ||
                    (importedUse.binding === 'object' && model.binding !== 'object') ||
                    (plan.dependencyStatus !== 'UNRESOLVED' && !has(plan.resolvedImports, node.import))
                ) {
                    throw new Error('COMMIT_NODE_INVALID');
                }
                return;
            }
            if (node.kind === 'self' || node.kind === 'runtimeSelf') {
                if (!exactKeys(node, ['kind']) || context !== 'argument' || model.binding !== 'object') {
                    throw new Error('COMMIT_NODE_INVALID');
                }
                return;
            }
            if (node.kind === 'boundObjectReference') {
                if (!exactKeys(node, ['kind']) || context === 'statement' || model.binding !== 'object') {
                    throw new Error('COMMIT_NODE_INVALID');
                }
                return;
            }
            if (node.kind === 'objectMetric') {
                if (
                    !exactKeys(node, ['kind', 'metric']) ||
                    context === 'statement' ||
                    model.binding !== 'object' ||
                    ![
                        'renderedWidth',
                        'renderedHeight',
                        'pictureIndex',
                        'pictureCount',
                        'pictureSizes',
                    ].includes(node.metric)
                ) {
                    throw new Error('COMMIT_NODE_INVALID');
                }
                return;
            }
            if (node.kind === 'objectPosition') {
                if (
                    !exactKeys(node, ['kind', 'reference', 'xLocal', 'yLocal']) ||
                    context !== 'statement' ||
                    model.binding !== 'object' ||
                    node.xLocal === node.yLocal ||
                    !model.locals.some((item) => item.id === node.xLocal) ||
                    !model.locals.some((item) => item.id === node.yLocal)
                ) {
                    throw new Error('COMMIT_NODE_INVALID');
                }
                visit(node.reference, model, 'expression', depth + 1);
                return;
            }
            if (node.kind === 'choice') {
                if (!exactKeys(node, ['kind', 'value']) || typeof node.value !== 'string') {
                    throw new Error('COMMIT_NODE_INVALID');
                }
                return;
            }
            if (node.kind === 'menu') {
                if (
                    !exactKeys(node, ['kind', 'labels']) ||
                    !node.labels ||
                    typeof node.labels !== 'object' ||
                    Array.isArray(node.labels) ||
                    typeof node.labels.ko !== 'string' ||
                    typeof node.labels.en !== 'string'
                ) {
                    throw new Error('COMMIT_NODE_INVALID');
                }
                return;
            }
            if (node.kind === 'call') {
                if (
                    !exactKeys(node, ['kind', 'function', 'args']) ||
                    !bySource.has(node.function) ||
                    !node.args ||
                    typeof node.args !== 'object' ||
                    Array.isArray(node.args)
                ) {
                    throw new Error('COMMIT_CALL_INVALID');
                }
                const target = bySource.get(node.function);
                const keys = Object.keys(node.args);
                if (
                    keys.length !== target.inputs.length ||
                    keys.some((key) => !target.inputs.some((item) => item.id === key)) ||
                    (model.binding === 'package' && target.binding === 'object') ||
                    (context === 'statement' && target.type !== 'normal') ||
                    (context === 'expression' && target.type !== 'value')
                ) {
                    throw new Error('COMMIT_CALL_INVALID');
                }
                for (const value of Object.values(node.args)) visit(value, model, 'expression', depth + 1);
                return;
            }
            if (
                !exactKeys(node, ['kind', 'type', 'args', 'branches']) ||
                node.kind !== 'block' ||
                !usedBlockTypes.has(node.type) ||
                !node.args ||
                Array.isArray(node.args) ||
                !node.branches ||
                Array.isArray(node.branches)
            ) {
                throw new Error('COMMIT_BLOCK_INVALID');
            }
            for (const value of Object.values(node.args)) visit(value, model, 'argument', depth + 1);
            for (const branch of Object.values(node.branches)) {
                if (!Array.isArray(branch)) throw new Error('COMMIT_BLOCK_INVALID');
                for (const child of branch) visit(child, model, 'statement', depth + 1);
            }
        };
        for (const model of plan.functions) {
            for (const node of model.body) visit(node, model, 'statement');
            if (model.type === 'value') visit(model.result, model, 'expression');
        }
        const adapterSelectors = new Set();
        const adapterFunctions = new Set();
        for (const adapter of plan.nativeAdapters) {
            const target = plan.functions.find((model) => model.id === adapter?.function);
            const byType = has(adapter, 'nativeType');
            const bySemantic = has(adapter, 'nativeSemantic');
            const validShape =
                byType !== bySemantic &&
                exactKeys(adapter, [
                    byType ? 'nativeType' : 'nativeSemantic',
                    'function',
                    'sourceFunction',
                    'inputs',
                ]);
            const selector = byType ? `type:${adapter.nativeType}` : `semantic:${adapter.nativeSemantic}`;
            if (
                !validShape ||
                (byType
                    ? !blockTypePattern.test(adapter.nativeType)
                    : !nativeSemanticPattern.test(adapter.nativeSemantic)) ||
                !functionIdPattern.test(adapter.function) ||
                !localIdPattern.test(adapter.sourceFunction) ||
                !target ||
                target.sourceId !== adapter.sourceFunction ||
                target.visibility !== 'private' ||
                target.binding !== 'object' ||
                adapterSelectors.has(selector) ||
                adapterFunctions.has(adapter.function)
            ) {
                throw new Error('COMMIT_NATIVE_ADAPTER_INVALID');
            }
            const mapped =
                byType &&
                adapter.inputs &&
                typeof adapter.inputs === 'object' &&
                !Array.isArray(adapter.inputs)
                    ? Object.values(adapter.inputs)
                    : bySemantic && Array.isArray(adapter.inputs)
                      ? adapter.inputs
                      : null;
            if (
                !mapped ||
                (byType &&
                    Object.keys(adapter.inputs).some((key) => !/^[A-Za-z][A-Za-z0-9_]{0,63}$/.test(key))) ||
                mapped.some((id) => !localIdPattern.test(id)) ||
                new Set(mapped).size !== mapped.length ||
                mapped.length !== target.inputs.length ||
                mapped.some((id) => !target.inputs.some((input) => input.id === id))
            ) {
                throw new Error('COMMIT_NATIVE_ADAPTER_INVALID');
            }
            adapterSelectors.add(selector);
            adapterFunctions.add(adapter.function);
        }
        if (plan.projectService !== undefined) {
            const service = plan.projectService;
            const labels = service?.labels;
            if (
                !exactOptionalKeys(
                    service,
                    [
                        'labels',
                        'objectId',
                        'sampleMessageId',
                        'applyMessageId',
                        'stepFunction',
                        'sampleFunction',
                        'applyFunction',
                        'cloneFunction',
                    ],
                    [
                        'applyDispatch',
                        'startFunction',
                        'stepDispatch',
                        'targetScope',
                        'bindingScope',
                        'interpolateFunction',
                        'interpolateGate',
                        'signalDelivery',
                        'leadFunction',
                        'sampleShortcut',
                        'sampleShortcutLight',
                        'sampleGate',
                    ],
                ) ||
                !labels ||
                typeof labels !== 'object' ||
                Array.isArray(labels) ||
                typeof labels.ko !== 'string' ||
                !labels.ko ||
                typeof labels.en !== 'string' ||
                !labels.en ||
                Object.keys(labels).some((key) => !['ko', 'en', 'jp', 'vn'].includes(key)) ||
                Object.values(labels).some((value) => typeof value !== 'string' || !value) ||
                (service.applyDispatch !== undefined &&
                    !['wait', 'before-sample'].includes(service.applyDispatch)) ||
                (service.stepDispatch !== undefined &&
                    !['entry-tick', 'presented'].includes(service.stepDispatch)) ||
                (service.stepDispatch === 'presented' &&
                    (service.applyDispatch !== 'before-sample' ||
                        service.signalDelivery !== 'same-tick' ||
                        service.interpolateFunction !== undefined)) ||
                (service.targetScope !== undefined && service.targetScope !== 'all-objects') ||
                (service.bindingScope !== undefined &&
                    (service.bindingScope !== 'every-object' || service.targetScope !== 'all-objects')) ||
                !serviceObjectBaseIdPattern.test(service.objectId) ||
                !serviceMessageIdPattern.test(service.sampleMessageId) ||
                !serviceMessageIdPattern.test(service.applyMessageId) ||
                service.sampleMessageId === service.applyMessageId
            ) {
                throw new Error('COMMIT_PROJECT_SERVICE_INVALID');
            }
            const expected = [
                ['stepFunction', 'package'],
                ['sampleFunction', 'object'],
                ['applyFunction', 'object'],
                ['cloneFunction', 'object'],
                ...(service.startFunction === undefined ? [] : [['startFunction', 'package']]),
                ...(service.interpolateFunction === undefined ? [] : [['interpolateFunction', 'object']]),
                ...(service.leadFunction === undefined ? [] : [['leadFunction', 'package']]),
                ...(service.sampleShortcut === undefined ? [] : [['sampleShortcut', 'object']]),
            ];
            if (
                service.interpolateFunction !== undefined &&
                (service.applyDispatch !== 'before-sample' || service.stepDispatch !== undefined)
            ) {
                throw new Error('COMMIT_PROJECT_SERVICE_INVALID');
            }

            if (service.leadFunction !== undefined && service.interpolateFunction === undefined) {
                throw new Error('COMMIT_PROJECT_SERVICE_INVALID');
            }

            if (
                service.interpolateGate !== undefined &&
                ((service.interpolateFunction === undefined && service.stepDispatch !== 'presented') ||
                    !(plan.sharedState || []).some(
                        (item) => item.entryId === service.interpolateGate && item.kind === 'list',
                    ))
            ) {
                throw new Error('COMMIT_PROJECT_SERVICE_INVALID');
            }

            if (
                service.signalDelivery !== undefined &&
                (service.signalDelivery !== 'same-tick' ||
                    !(
                        (service.stepDispatch === 'entry-tick' && service.targetScope === 'all-objects') ||
                        service.interpolateFunction !== undefined ||
                        service.stepDispatch === 'presented'
                    ))
            ) {
                throw new Error('COMMIT_PROJECT_SERVICE_INVALID');
            }

            const gate = service.sampleGate;
            if (
                gate !== undefined &&
                (!exactOptionalKeys(gate, ['list', 'version', 'sent', 'leadFunction', 'leadMessageId'], []) ||
                    !serviceSignalsSameTick(service) ||
                    !serviceStepsEveryEntryTick(service) ||
                    !(plan.sharedState || []).some(
                        (item) =>
                            item.entryId === gate.list &&
                            item.kind === 'list' &&
                            Array.isArray(item.initial) &&
                            [gate.version, gate.sent].every(
                                (index) =>
                                    Number.isInteger(index) && index >= 1 && index <= item.initial.length,
                            ),
                    ) ||
                    gate.version === gate.sent ||
                    !serviceMessageIdPattern.test(gate.leadMessageId) ||
                    [service.sampleMessageId, service.applyMessageId].includes(gate.leadMessageId) ||
                    !plan.functions.some(
                        (item) =>
                            item.id === gate.leadFunction &&
                            item.binding === 'object' &&
                            item.visibility === 'private',
                    ))
            ) {
                throw new Error('COMMIT_PROJECT_SERVICE_INVALID');
            }
            const light = service.sampleShortcutLight;
            const lightModel = light && plan.functions.find((item) => item.id === light.function);
            if (
                light !== undefined &&
                (!exactOptionalKeys(light, ['function', 'unread'], []) ||
                    service.sampleShortcut === undefined ||
                    !lightModel ||
                    lightModel.type !== 'normal' ||
                    lightModel.visibility !== 'private' ||
                    lightModel.binding !== 'object' ||
                    lightModel.inputs.length !== 0 ||
                    expected.some(([key]) => service[key] === light.function) ||
                    !Array.isArray(light.unread) ||
                    !light.unread.length ||
                    new Set(light.unread).size !== light.unread.length ||
                    light.unread.some(
                        (capability) =>
                            !(plan.provides || []).some(
                                (item) => item.capability === capability && item.binding === 'object',
                            ),
                    ))
            ) {
                throw new Error('COMMIT_PROJECT_SERVICE_INVALID');
            }
            const serviceFunctions = expected.map(([key]) =>
                plan.functions.find((item) => item.id === service[key]),
            );
            if (
                serviceFunctions.some(
                    (item, index) =>
                        !item ||
                        item.type !== 'normal' ||
                        item.visibility !== 'private' ||
                        item.binding !== expected[index][1] ||
                        item.inputs.length !== 0,
                ) ||
                new Set(serviceFunctions).size !== serviceFunctions.length
            ) {
                throw new Error('COMMIT_PROJECT_SERVICE_INVALID');
            }
        }
    };

    return {
        exactOptionalKeys,
        localIdPattern,
        paletteOrder,
        nativeSemanticPattern,
        serviceObjectIdPattern,
        serviceMessageIdPattern,
        sharedStateIdPattern,
        stateIdPattern,
        validatePlan,
    };
});
