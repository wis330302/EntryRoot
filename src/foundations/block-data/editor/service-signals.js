'use strict';

globalThis[Symbol.for('entryroot.block-data.editor/1')].define?.('service-signals', (bindings) => {
    const {
        canonical,
        modelId,
        serviceObjectIdPattern,
        serviceMessageIdPattern,
        nativeAdapterSuffix,
        functionModelIsStored,
        contractsForPlan,
        lowerPlan,
    } = bindings;

    const localizedServiceLabel = (labels) => {
        const language = globalThis.Lang?.type;
        const fallback = globalThis.Lang?.fallbackType;
        return labels?.[language] || labels?.[fallback] || labels?.ko || labels?.en;
    };
    const serviceAppliesBeforeSample = (service) => service.applyDispatch === 'before-sample';
    const serviceStepsEveryEntryTick = (service) => service.stepDispatch === 'entry-tick';
    const serviceTargetsAllObjects = (service) => service?.targetScope === 'all-objects';

    const serviceBindsEveryObject = (service) =>
        serviceTargetsAllObjects(service) && service?.bindingScope === 'every-object';

    const serviceInterpolates = (service) =>
        serviceAppliesBeforeSample(service) &&
        !serviceStepsEveryEntryTick(service) &&
        typeof service?.interpolateFunction === 'string';

    const serviceStepsPresented = (service) => service?.stepDispatch === 'presented';

    const serviceApplyMessageFunctions = (service, sequences) =>
        serviceAppliesBeforeSample(service)
            ? serviceStepsPresented(service)
                ? sequences.apply
                : serviceInterpolates(service)
                  ? sequences.interpolate
                  : []
            : sequences.apply;

    const serviceSampleMessageFunctions = (service, sequences) =>
        serviceAppliesBeforeSample(service) && !serviceStepsPresented(service)
            ? [...sequences.apply, ...sequences.sample]
            : sequences.sample;

    const serviceSignalsSameTick = (service) =>
        service?.signalDelivery === 'same-tick' &&
        ((serviceStepsEveryEntryTick(service) && serviceTargetsAllObjects(service)) ||
            serviceInterpolates(service) ||
            serviceStepsPresented(service));

    const serviceTickSignal = (service, messageId, nextId) =>
        serviceSignalsSameTick(service)
            ? [
                  {
                      id: nextId(),
                      type: 'wait_until_true',
                      params: [
                          {
                              id: nextId(),
                              type: 'message_cast_wait',
                              params: [messageId, null],
                              statements: [],
                          },
                          null,
                      ],
                      statements: [],
                  },
              ]
            : [{ id: nextId(), type: 'message_cast', params: [messageId, null], statements: [] }];
    const serviceTickSignalTypes = (service) =>
        serviceSignalsSameTick(service) ? ['wait_until_true'] : ['message_cast'];

    const serviceTickSignalMatches = (service, blocks, messageId) =>
        serviceSignalsSameTick(service)
            ? blocks.length === 1 &&
              nativeFlowShapeType(blocks[0]) === 'wait_until_true' &&
              blocks[0].params?.[0]?.type === 'message_cast_wait' &&
              blocks[0].params[0].params?.[0] === messageId
            : blocks.length === 1 &&
              blocks[0]?.type === 'message_cast' &&
              blocks[0].params?.[0] === messageId;

    const serviceInterpolateCast = (service, nextId, text) => {
        const signal = serviceTickSignal(service, service.applyMessageId, nextId);
        if (typeof service.interpolateGate !== 'string') return signal;
        return [
            {
                id: nextId(),
                type: '_if',
                params: [
                    {
                        id: nextId(),
                        type: 'boolean_basic_operator',
                        params: [
                            {
                                id: nextId(),
                                type: 'value_of_index_from_list',
                                params: [null, service.interpolateGate, null, text('1'), null],
                                statements: [],
                            },
                            'GREATER',
                            text('0'),
                        ],
                        statements: [],
                    },
                    null,
                ],
                statements: [signal],
            },
        ];
    };
    const serviceInterpolateCastTypes = (service) =>
        typeof service.interpolateGate === 'string' ? ['_if'] : serviceTickSignalTypes(service);

    const serviceInterpolateCastMatches = (service, blocks) => {
        if (typeof service.interpolateGate !== 'string') {
            return serviceTickSignalMatches(service, blocks, service.applyMessageId);
        }
        const [block] = blocks;
        const condition = block?.params?.[0];
        const read = condition?.params?.[0];
        const inner = block?.statements?.[0]?.getBlocks?.() || block?.statements?.[0] || [];
        return (
            blocks.length === 1 &&
            nativeFlowShapeType(block) === '_if' &&
            condition?.type === 'boolean_basic_operator' &&
            condition.params?.[1] === 'GREATER' &&
            read?.type === 'value_of_index_from_list' &&
            read.params?.[1] === service.interpolateGate &&
            serviceTickSignalMatches(service, inner, service.applyMessageId)
        );
    };
    const serviceMessageIds = (service) => [
        ...(serviceAppliesBeforeSample(service) &&
        !serviceInterpolates(service) &&
        !serviceStepsPresented(service)
            ? [service.sampleMessageId]
            : [service.sampleMessageId, service.applyMessageId]),
        ...(serviceGatesSample(service) ? [service.sampleGate.leadMessageId] : []),
    ];

    const serviceGatesSample = (service) =>
        Boolean(service?.sampleGate) &&
        serviceStepsEveryEntryTick(service) &&
        serviceTargetsAllObjects(service) &&
        serviceSignalsSameTick(service);
    const serviceGateRead = (service, index, nextId) => ({
        id: nextId(),
        type: 'value_of_index_from_list',
        params: [
            null,
            service.sampleGate.list,
            null,
            { id: nextId(), type: 'text', params: [String(index)], statements: [] },
            null,
        ],
        statements: [],
    });
    const serviceGateReset = (service, nextId) => ({
        id: nextId(),
        type: 'change_value_list_index',
        params: [
            service.sampleGate.list,
            { id: nextId(), type: 'text', params: [String(service.sampleGate.sent)], statements: [] },

            { id: nextId(), type: 'text', params: ['-1'], statements: [] },
            null,
        ],
        statements: [],
    });
    const serviceGatedSignals = (service, nextId) => [
        ...serviceTickSignal(service, service.sampleGate.leadMessageId, nextId),
        {
            id: nextId(),
            type: '_if',
            params: [
                {
                    id: nextId(),
                    type: 'boolean_basic_operator',
                    params: [
                        serviceGateRead(service, service.sampleGate.version, nextId),
                        'NOT_EQUAL',
                        serviceGateRead(service, service.sampleGate.sent, nextId),
                    ],
                    statements: [],
                },
                null,
            ],
            statements: [
                [
                    {
                        id: nextId(),
                        type: 'change_value_list_index',
                        params: [
                            service.sampleGate.list,
                            {
                                id: nextId(),
                                type: 'text',
                                params: [String(service.sampleGate.sent)],
                                statements: [],
                            },
                            serviceGateRead(service, service.sampleGate.version, nextId),
                            null,
                        ],
                        statements: [],
                    },
                    ...serviceTickSignal(service, service.sampleMessageId, nextId),
                ],
            ],
        },
    ];

    const serviceGatedSignalsMatch = (service, blocks) => {
        const [lead, gated] = blocks;
        const condition = gated?.params?.[0];
        const inner = gated?.statements?.[0]?.getBlocks?.() || gated?.statements?.[0] || [];
        const reads = (block, index) =>
            block?.type === 'value_of_index_from_list' &&
            block.params?.[1] === service.sampleGate.list &&
            String(block.params?.[3]?.params?.[0]) === String(index);
        return (
            blocks.length === 2 &&
            serviceTickSignalMatches(service, [lead], service.sampleGate.leadMessageId) &&
            nativeFlowShapeType(gated) === '_if' &&
            condition?.type === 'boolean_basic_operator' &&
            condition.params?.[1] === 'NOT_EQUAL' &&
            reads(condition.params?.[0], service.sampleGate.version) &&
            reads(condition.params?.[2], service.sampleGate.sent) &&
            inner.length === 2 &&
            inner[0]?.type === 'change_value_list_index' &&
            inner[0].params?.[0] === service.sampleGate.list &&
            String(inner[0].params?.[1]?.params?.[0]) === String(service.sampleGate.sent) &&
            reads(inner[0].params?.[2], service.sampleGate.version) &&
            serviceTickSignalMatches(service, inner.slice(1), service.sampleMessageId)
        );
    };
    const serviceGateResetMatches = (service, block) =>
        block?.type === 'change_value_list_index' &&
        block.params?.[0] === service.sampleGate.list &&
        String(block.params?.[1]?.params?.[0]) === String(service.sampleGate.sent) &&
        block.params?.[2]?.type === 'text' &&
        block.params[2].params?.[0] === '-1';
    const serviceAdapterKinds = (plan) => {
        const sequences = serviceFunctionSequences(plan);
        const beforeSample = serviceAppliesBeforeSample(plan.projectService);
        return [
            [
                'sample',
                beforeSample
                    ? serviceSampleMessageFunctions(plan.projectService, sequences).length
                    : sequences.sample.length,
            ],
            ['apply', serviceApplyMessageFunctions(plan.projectService, sequences).length],
            ['clone', sequences.clone.length],
        ]
            .filter(([, count]) => count > 0)
            .map(([kind]) => kind);
    };
    const serviceFunctionSequence = (plan, functionId, callers) => {
        const model = plan.functions.find((item) => item.id === functionId);
        if (!model || functionModelIsStored(plan, model)) {
            return [functionId];
        }
        if (
            model.type !== 'normal' ||
            model.visibility !== 'private' ||
            model.inputs.length ||
            model.locals.length ||
            !model.body.every((item) => item?.kind === 'call' && Object.keys(item.args || {}).length === 0)
        )
            return [functionId];
        if ([...(callers().get(model.sourceId) || [])].some((owner) => owner !== model)) return [functionId];
        const bySource = new Map(plan.functions.map((item) => [item.sourceId, item]));
        const targets = model.body.map((item) => bySource.get(item.function));
        return targets.every((item) => item?.type === 'normal')
            ? targets.map((item) => item.id)
            : [functionId];
    };

    const directServiceStart = (plan, ids, callers) => {
        const id = plan.projectService.startFunction;
        if (!id || ids.filter((item) => item === id).length !== 1) return null;
        const model = plan.functions.find((item) => item.id === id);
        if (
            !model ||
            model.binding !== 'package' ||
            model.type !== 'normal' ||
            model.visibility !== 'private' ||
            model.inputs.length ||
            model.locals.length ||
            !model.body.length ||
            functionModelIsStored(plan, model) ||
            callers().has(model.sourceId) ||
            plan.nativeAdapters?.some((item) => item.function === id)
        )
            return null;

        const allowed = new Set([
            '_if',
            'boolean_basic_operator',
            'value_of_index_from_list',
            'change_value_list_index',
            'get_variable',
            'set_variable',
            'text',
            'number',
        ]);
        const simple = (node) =>
            !node ||
            typeof node !== 'object' ||
            ((!node.kind || ['block', 'literal', 'choice', 'state'].includes(node.kind)) &&
                (!node.type || allowed.has(node.type)) &&
                Object.values(node).every(simple));
        if (!simple(model.body)) return null;
        const contracts = contractsForPlan({
            functions: [model],
            nativeAdapters: [],
            usedBlockTypes: plan.usedBlockTypes.filter((type) => allowed.has(type)),
        });
        const [lowered] = lowerPlan(plan, contracts, null, (item) => item === model);
        if (!lowered || lowered.pendingMenus.length) return null;
        const body = JSON.parse(lowered.model.content)[0][0].statements[0];
        return simple(body) ? body : null;
    };
    const serviceFunctionSequenceCache = new WeakMap();
    const serviceFunctionSequences = (plan) => {
        const service = plan.projectService;
        if (!service) return null;
        const functionIds = [
            service.stepFunction,
            service.sampleFunction,
            service.applyFunction,
            service.cloneFunction,
            ...(service.startFunction === undefined ? [] : [service.startFunction]),
            ...(service.interpolateFunction === undefined ? [] : [service.interpolateFunction]),
            ...(service.leadFunction === undefined ? [] : [service.leadFunction]),
        ];
        const storedSignature = functionIds
            .map((id) => {
                const model = plan.functions.find((item) => item.id === id);
                return `${id}:${model && functionModelIsStored(plan, model) ? '1' : '0'}`;
            })
            .join('|');
        const cached = serviceFunctionSequenceCache.get(plan);
        if (cached?.storedSignature === storedSignature) return cached.sequences;

        let callerMap = null;
        const callers = () => {
            if (callerMap) return callerMap;
            callerMap = new Map();
            const visit = (value, owner) => {
                if (!value || typeof value !== 'object') return;
                if (value.kind === 'call') {
                    if (!callerMap.has(value.function)) callerMap.set(value.function, new Set());
                    callerMap.get(value.function).add(owner);
                }
                for (const item of Object.values(value)) visit(item, owner);
            };
            for (const owner of plan.functions) {
                visit(owner.body, owner);
                visit(owner.result, owner);
            }
            return callerMap;
        };
        const startBody = directServiceStart(plan, functionIds, callers);
        const sequences = {
            step: serviceFunctionSequence(plan, service.stepFunction, callers),
            sample: serviceFunctionSequence(plan, service.sampleFunction, callers),
            apply: serviceFunctionSequence(plan, service.applyFunction, callers),
            clone: serviceFunctionSequence(plan, service.cloneFunction, callers),
            ...(startBody ? { startBody } : {}),
            start:
                startBody || service.startFunction === undefined
                    ? []
                    : serviceFunctionSequence(plan, service.startFunction, callers),
            interpolate:
                service.interpolateFunction === undefined
                    ? []
                    : serviceFunctionSequence(plan, service.interpolateFunction, callers),
            ...(service.leadFunction === undefined
                ? {}
                : { lead: serviceFunctionSequence(plan, service.leadFunction, callers) }),
        };
        serviceFunctionSequenceCache.set(plan, { storedSignature, sequences });
        return sequences;
    };
    const virtualServiceFunctionIds = (plan) => {
        const service = plan.projectService;
        const sequences = serviceFunctionSequences(plan);
        if (!service || !sequences) return new Set();
        return new Set(
            [
                ['stepFunction', 'step'],
                ['sampleFunction', 'sample'],
                ['applyFunction', 'apply'],
                ['cloneFunction', 'clone'],
                ...(service.startFunction === undefined ? [] : [['startFunction', 'start']]),
                ...(service.interpolateFunction === undefined
                    ? []
                    : [['interpolateFunction', 'interpolate']]),
                ...(service.leadFunction === undefined ? [] : [['leadFunction', 'lead']]),
            ]
                .filter(([field, sequence]) => canonical(sequences[sequence]) !== canonical([service[field]]))
                .map(([field]) => service[field]),
        );
    };
    const serviceObjectPrefix = (service) => service.objectId.slice(0, -4);

    const serviceLeadId = (id) => String(id || '').charAt(String(id || '').length - 4) === 'l';
    const serviceObjectBelongsTo = (object, service) =>
        String(object?.id || '').startsWith(serviceObjectPrefix(service)) &&
        serviceObjectIdPattern.test(String(object?.id || '')) &&
        !serviceLeadId(object?.id);
    const serviceHasLead = (service) => typeof service?.leadFunction === 'string';
    const serviceLeadObjectBelongsTo = (object, service) =>
        serviceHasLead(service) &&
        String(object?.id || '').startsWith(serviceObjectPrefix(service)) &&
        serviceObjectIdPattern.test(String(object?.id || '')) &&
        serviceLeadId(object?.id);

    const serviceIdForScene = (service, sceneId, belongsTo, idAt, limit) => {
        const Entry = globalThis.Entry;
        const scenes = (Entry.scene?.getScenes?.() || []).map((scene) => String(scene?.id || ''));
        const objects = Entry.container.getAllObjects?.() || [];
        const free = (id, taken) => !taken.has(id) && !Entry.container.getObject(id);
        const taken = new Set();
        for (let preferred = 0; preferred < scenes.length; preferred += 1) {
            const candidateScene = scenes[preferred];
            if (
                !candidateScene ||
                objects.some(
                    (object) =>
                        belongsTo(object, service) && String(object?.scene?.id || '') === candidateScene,
                )
            )
                continue;
            let id = null;
            for (let offset = 0; offset < limit && !id; offset += 1) {
                const slotId = idAt((preferred + offset) % limit);
                if (free(slotId, taken)) id = slotId;
            }
            if (!id) break;
            if (candidateScene === String(sceneId)) return id;
            taken.add(id);
        }

        for (let slot = 0; slot < limit; slot += 1) {
            const id = idAt(slot);
            if (free(id, taken)) return id;
        }
        throw new Error('ENTRY_PROJECT_SERVICE_OBJECT_ID_EXHAUSTED');
    };
    const serviceLeadObjectIdForScene = (service, sceneId) => {
        const prefix = serviceObjectPrefix(service);
        return serviceIdForScene(
            service,
            sceneId,
            serviceLeadObjectBelongsTo,
            (slot) => `${prefix}l${slot.toString(36).padStart(3, '0')}`,
            46656,
        );
    };
    const serviceObjectIdForScene = (service, sceneId) => {
        const prefix = serviceObjectPrefix(service);
        return serviceIdForScene(
            service,
            sceneId,
            serviceObjectBelongsTo,
            (slot) => `${prefix}${slot.toString(36).padStart(4, '0')}`,
            1296,
        );
    };
    const hostIdForScene = (baseId, service, sceneId) =>
        `${baseId.slice(0, -4)}${nativeAdapterSuffix(
            [service.capability, service.recipe, String(sceneId)].join('\u0000'),
        )}`;
    const hostServiceIdsForScene = (service, sceneId) => ({
        controllerObjectId: hostIdForScene(service.controllerObjectId, service, sceneId),
        probeObjectId: hostIdForScene(service.probeObjectId, service, sceneId),
        resetMessageId: hostIdForScene(service.resetMessageId, service, sceneId),
        sampleMessageId: hostIdForScene(service.sampleMessageId, service, sceneId),
    });
    const hostMessageBelongsTo = (id, service) => {
        const value = String(id || '');
        return (
            serviceMessageIdPattern.test(value) &&
            [service.resetMessageId, service.sampleMessageId].some((baseId) =>
                value.startsWith(baseId.slice(0, -4)),
            )
        );
    };
    const hostServiceObjectBelongsTo = (object, service) => {
        const id = String(object?.id || '');
        return (
            serviceObjectIdPattern.test(id) &&
            [service.controllerObjectId, service.probeObjectId].some((baseId) =>
                id.startsWith(baseId.slice(0, -4)),
            )
        );
    };
    const hostServiceHasStandaloneResources = (service) =>
        Boolean(
            (globalThis.Entry?.container?.getAllObjects?.() || []).some((object) =>
                hostServiceObjectBelongsTo(object, service),
            ) ||
            (globalThis.Entry?.variableContainer?.messages_ || []).some((message) =>
                hostMessageBelongsTo(modelId(message), service),
            ),
        );
    const hostServiceMatchesLegacyProjectScheduler = (plan, service) =>
        Boolean(
            plan?.projectService &&
            service?.recipe === 'entryroot.host-service.native-motion-first-step/v1' &&
            serviceStepsEveryEntryTick(plan.projectService) &&
            serviceTargetsAllObjects(plan.projectService) &&
            serviceAppliesBeforeSample(plan.projectService) &&
            globalThis.Entry?.block?.wait_second?.skeleton === 'basic' &&
            globalThis.Entry?.block?.wait_second?.paramsKeyMap?.SECOND === 0 &&
            (globalThis.Entry?.block?.stop_object?.params?.[0]?.options || []).some(
                (option) => option?.[1] === 'otherThread',
            ),
        );

    const hostServiceCanUseProjectScheduler = () => false;

    const legacyProjectSampleHostService = (plan, service) =>
        Boolean(
            plan?.projectService &&
            service?.recipe === 'entryroot.host-service.native-motion-first-step/v1' &&
            !serviceStepsEveryEntryTick(plan.projectService) &&
            serviceAppliesBeforeSample(plan.projectService) &&
            serviceMessageIdPattern.test(plan.projectService.sampleMessageId),
        );
    const embeddedHostServices = (plan) =>
        (plan?.hostServices || []).filter(
            (service) =>
                hostServiceCanUseProjectScheduler(plan, service) &&
                !hostServiceHasStandaloneResources(service),
        );
    const legacyEmbeddedHostServices = (plan) =>
        (plan?.hostServices || []).filter((service) =>
            hostServiceMatchesLegacyProjectScheduler(plan, service),
        );
    const nativeFlowShapeType = (value) => {
        const flowChoice = globalThis.Entry?.block?.[value?.type]?.__entryRootFlowChoice;
        const nativeSchema =
            flowChoice?.contract === 'entryroot.flow-choices/1'
                ? globalThis.Entry?.block?.[flowChoice.nativeBlock]
                : null;
        const modeIndex = nativeSchema?.params?.length;
        return Number.isInteger(modeIndex) && value?.params?.[modeIndex] === 'default'
            ? flowChoice.nativeBlock
            : String(value?.type || '');
    };
    const hostScriptShape = (value) => {
        if (Array.isArray(value)) return value.map(hostScriptShape);
        if (!value || typeof value !== 'object') return value;
        if (typeof value.type === 'string') {
            const nativeType = nativeFlowShapeType(value);
            const modeIndex = globalThis.Entry?.block?.[nativeType]?.params?.length;

            if (nativeType !== value.type && Number.isInteger(modeIndex)) {
                return hostScriptShape({
                    ...value,
                    type: nativeType,
                    params: value.params.slice(0, modeIndex),
                });
            }
            return {
                type: value.type,
                params: hostScriptShape(value.params || []),
                statements: hostScriptShape(value.statements || []),
            };
        }
        return Object.fromEntries(
            Object.entries(value)
                .sort(([left], [right]) => left.localeCompare(right, 'en'))
                .map(([key, item]) => [key, hostScriptShape(item)]),
        );
    };

    return {
        localizedServiceLabel,
        serviceAppliesBeforeSample,
        serviceStepsEveryEntryTick,
        serviceTargetsAllObjects,
        serviceBindsEveryObject,
        serviceInterpolates,
        serviceStepsPresented,
        serviceApplyMessageFunctions,
        serviceSampleMessageFunctions,
        serviceSignalsSameTick,
        serviceTickSignal,
        serviceTickSignalTypes,
        serviceTickSignalMatches,
        serviceInterpolateCast,
        serviceInterpolateCastTypes,
        serviceInterpolateCastMatches,
        serviceMessageIds,
        serviceGatesSample,
        serviceGateReset,
        serviceGatedSignals,
        serviceGatedSignalsMatch,
        serviceGateResetMatches,
        serviceAdapterKinds,
        serviceFunctionSequences,
        virtualServiceFunctionIds,
        serviceObjectPrefix,
        serviceLeadId,
        serviceObjectBelongsTo,
        serviceHasLead,
        serviceLeadObjectBelongsTo,
        serviceLeadObjectIdForScene,
        serviceObjectIdForScene,
        hostServiceIdsForScene,
        hostMessageBelongsTo,
        hostServiceObjectBelongsTo,
        hostServiceHasStandaloneResources,
        hostServiceCanUseProjectScheduler,
        legacyProjectSampleHostService,
        embeddedHostServices,
        legacyEmbeddedHostServices,
        nativeFlowShapeType,
        hostScriptShape,
    };
});
