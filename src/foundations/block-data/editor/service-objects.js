'use strict';

globalThis[Symbol.for('entryroot.block-data.editor/1')].define?.('service-objects', (bindings) => {
    const {
        JSON,
        canonical,
        jsonClone,
        withoutSampleShortcut,
        sampleEventMessage,
        serviceMessageIdPattern,
        localizedServiceLabel,
        serviceAppliesBeforeSample,
        serviceStepsEveryEntryTick,
        serviceTargetsAllObjects,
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
        serviceGatesSample,
        serviceGateReset,
        serviceGatedSignals,
        serviceGatedSignalsMatch,
        serviceGateResetMatches,
        serviceFunctionSequences,
        serviceObjectPrefix,
        serviceObjectBelongsTo,
        serviceHasLead,
        serviceLeadObjectBelongsTo,
        embeddedHostServices,
        legacyEmbeddedHostServices,
        nativeFlowShapeType,
        hostScriptShape,
        serviceBlockIds,
    } = bindings;

    const serviceObjectModel = (plan, objectId, sceneId) => {
        const nextId = serviceBlockIds();
        const service = plan.projectService;
        const sequences = serviceFunctionSequences(plan);
        const hostServices = Array.isArray(plan.__entryRootServiceObjectHostServices)
            ? plan.__entryRootServiceObjectHostServices
            : embeddedHostServices(plan);
        const number = (input) => ({
            id: nextId(),
            type: 'text',
            params: [input],
            statements: [],
        });
        const calls = (functionIds) =>
            functionIds.map((functionId) => ({
                id: nextId(),
                type: `func_${functionId}`,
                params: [null],
                statements: [],
            }));
        const startBlocks = () => {
            if (!sequences.startBody) return calls(sequences.start);
            const body = jsonClone(sequences.startBody);
            const rekey = (node) => {
                if (!node || typeof node !== 'object') return;
                if (node.type) node.id = nextId();
                Object.values(node).forEach(rekey);
            };
            rekey(body);
            return body;
        };
        const runner = (eventType, y) => {
            const frame = serviceStepsPresented(service)
                ? [
                      ...serviceInterpolateCast(service, nextId, number),
                      ...calls(sequences.step),
                      ...serviceTickSignal(service, service.sampleMessageId, nextId),
                  ]
                : serviceStepsEveryEntryTick(service)
                  ? [
                        ...calls(sequences.step),
                        ...(serviceGatesSample(service)
                            ? serviceGatedSignals(service, nextId)
                            : serviceTargetsAllObjects(service)
                              ? serviceTickSignal(service, service.sampleMessageId, nextId)
                              : []),
                    ]
                  : [
                        {
                            id: nextId(),
                            type: 'message_cast_wait',
                            params: [service.sampleMessageId, null],
                            statements: [],
                        },
                        ...calls(sequences.step),

                        ...(serviceInterpolates(service)
                            ? serviceInterpolateCast(service, nextId, number)
                            : []),
                    ];
            if (!serviceAppliesBeforeSample(service))
                frame.push({
                    id: nextId(),
                    type: 'message_cast_wait',
                    params: [service.applyMessageId, null],
                    statements: [],
                });
            if (hostServices.length) {
                frame.unshift({
                    id: nextId(),
                    type: 'stop_object',
                    params: ['otherThread', null],
                    statements: [],
                });
                frame.push({
                    id: nextId(),
                    type: 'wait_second',
                    params: [number('0'), null],
                    statements: [],
                });
            }
            return [
                {
                    id: nextId(),
                    type: eventType,
                    params: [null],
                    statements: [],
                    x: 50,
                    y,
                },
                ...(eventType === 'when_run_button_click' ? startBlocks() : []),
                ...(serviceGatesSample(service) ? [serviceGateReset(service, nextId)] : []),

                ...(serviceStepsPresented(service)
                    ? [
                          {
                              id: nextId(),
                              type: 'message_cast_wait',
                              params: [service.sampleMessageId, null],
                              statements: [],
                          },
                      ]
                    : []),
                {
                    id: nextId(),
                    type: 'repeat_inf',
                    params: [
                        null,
                        {
                            id: nextId(),
                            type: 'boolean_basic_operator',
                            params: [number('0'), 'EQUAL', number('1')],
                            statements: [],
                        },
                    ],
                    statements: [frame],
                },
            ];
        };
        const hostThreads = hostServices.flatMap((hostService, index) => [
            [
                {
                    id: nextId(),
                    type: 'when_message_cast',
                    params: [null, service.sampleMessageId],
                    statements: [],
                    x: 50,
                    y: 254 + index * 224,
                },
                {
                    id: nextId(),
                    type: 'locate_xy',
                    params: [number('0'), number('0'), null],
                    statements: [],
                },
                {
                    id: nextId(),
                    type: 'move_xy_time',
                    params: [number('1'), number('1'), number('0'), null],
                    statements: [],
                },
            ],
            [
                {
                    id: nextId(),
                    type: 'when_message_cast',
                    params: [null, service.sampleMessageId],
                    statements: [],
                    x: 50,
                    y: 366 + index * 224,
                },
                {
                    id: nextId(),
                    type: 'set_variable',
                    params: [
                        hostService.stateEntryId,
                        {
                            id: nextId(),
                            type: 'coordinate_object',
                            params: [null, 'self', null, 'x'],
                            statements: [],
                        },
                        null,
                    ],
                    statements: [],
                },
            ],
        ]);
        return {
            id: objectId,
            name: localizedServiceLabel(service.labels),
            text: '',
            objectType: 'textBox',
            scene: sceneId,
            lock: true,
            sprite: { pictures: [], sounds: [] },
            options: {},
            entity: {
                x: 0,
                y: 0,
                regX: 0,
                regY: 0,
                scaleX: 1,
                scaleY: 1,
                rotation: 0,
                direction: 90,
                width: 1,
                height: 1,
                visible: false,
            },
            script: JSON.stringify([
                runner('when_run_button_click', 30),
                runner('when_scene_start', 142),
                ...hostThreads,
            ]),
        };
    };
    const serviceObjectModelForHostServices = (plan, objectId, sceneId, hostServices) =>
        serviceObjectModel(
            {
                ...plan,
                __entryRootServiceObjectHostServices: hostServices,
            },
            objectId,
            sceneId,
        );

    const serviceLeadObjectModel = (plan, objectId, sceneId) => {
        const nextId = serviceBlockIds();
        const service = plan.projectService;
        const sequences = serviceFunctionSequences(plan);
        const loop = (eventType, y) => [
            {
                id: nextId(),
                type: eventType,
                params: [null],
                statements: [],
                x: 50,
                y,
            },
            {
                id: nextId(),
                type: 'repeat_inf',
                params: [
                    null,
                    {
                        id: nextId(),
                        type: 'boolean_basic_operator',
                        params: [
                            { id: nextId(), type: 'text', params: ['0'], statements: [] },
                            'EQUAL',
                            { id: nextId(), type: 'text', params: ['1'], statements: [] },
                        ],
                        statements: [],
                    },
                ],
                statements: [
                    (sequences.lead || []).map((functionId) => ({
                        id: nextId(),
                        type: `func_${functionId}`,
                        params: [null],
                        statements: [],
                    })),
                ],
            },
        ];
        return {
            id: objectId,
            name: `${localizedServiceLabel(service.labels)} · 앞`,
            text: '',
            objectType: 'textBox',
            scene: sceneId,
            lock: true,
            sprite: { pictures: [], sounds: [] },
            options: {},
            entity: {
                x: 0,
                y: 0,
                regX: 0,
                regY: 0,
                scaleX: 1,
                scaleY: 1,
                rotation: 0,
                direction: 90,
                width: 1,
                height: 1,
                visible: false,
            },
            script: JSON.stringify([loop('when_run_button_click', 30), loop('when_scene_start', 142)]),
        };
    };
    const serviceLeadScriptShape = (script) =>
        (Array.isArray(script) ? script : []).map((thread) =>
            (Array.isArray(thread) ? thread : []).map((block) => [
                block?.type,
                (block?.statements || []).map((list) => (list || []).map((inner) => inner?.type)),
            ]),
        );

    const serviceLeadModelMatches = (model, plan) => {
        if (
            !model ||
            model.objectType !== 'textBox' ||
            model.entity?.visible !== false ||
            !serviceLeadObjectBelongsTo(model, plan.projectService)
        )
            return false;
        try {
            const script = typeof model.script === 'string' ? JSON.parse(model.script) : model.script;
            const expected = JSON.parse(
                serviceLeadObjectModel(plan, String(model.id), String(model.scene || '')).script,
            );
            return canonical(serviceLeadScriptShape(script)) === canonical(serviceLeadScriptShape(expected));
        } catch {
            return false;
        }
    };
    const serviceLeadObjectMatches = (object, plan) => {
        if (
            !object ||
            object.objectType !== 'textBox' ||
            !serviceLeadObjectBelongsTo(object, plan.projectService)
        )
            return false;
        try {
            return serviceLeadModelMatches(
                { ...object.toJSON(), scene: String(object.scene?.id || '') },
                plan,
            );
        } catch {
            return false;
        }
    };

    const leadServicesOf = (packageStates) =>
        [...(packageStates?.values?.() || [])]
            .map((state) => state?.plan?.projectService)
            .filter(serviceHasLead);
    const moveServiceLeadsFirst = (objects, services, sceneOf) => {
        let moved = 0;
        for (const service of services) {
            for (const lead of objects.filter((object) => serviceLeadObjectBelongsTo(object, service))) {
                const sceneId = sceneOf(lead);
                const first = objects.findIndex((object) => sceneOf(object) === sceneId);
                const at = objects.indexOf(lead);
                if (first < 0 || at <= first) continue;
                objects.splice(at, 1);
                objects.splice(first, 0, lead);
                moved += 1;
            }
        }
        return moved;
    };
    const keepServiceLeadsFirst = (packageStates) => {
        const container = globalThis.Entry?.container;
        if (!Array.isArray(container?.objects_)) return 0;
        const moved = moveServiceLeadsFirst(container.objects_, leadServicesOf(packageStates), (object) =>
            String(object?.scene?.id || ''),
        );
        if (moved) container.setCurrentObjects?.();
        return moved;
    };
    const ensureServiceLeadOrder = (packageStates) => {
        const owner = globalThis[Symbol.for('entryroot.artifact-compiler/1')];
        if (owner?.contract !== 'entryroot.artifact-compiler/1' || typeof owner.register !== 'function')
            return false;
        const reorder = (artifact) => {
            const services = leadServicesOf(packageStates);
            if (!services.length || !Array.isArray(artifact?.objects)) return { artifact, changed: false };
            const objects = artifact.objects.slice();
            const moved = moveServiceLeadsFirst(objects, services, (object) => String(object?.scene || ''));
            return moved
                ? { artifact: { ...artifact, objects }, changed: true }
                : { artifact, changed: false };
        };
        return owner.register({
            id: 'entryroot.project-service-lead-order/v1',
            immutable: true,
            transform(artifact) {
                const { artifact: next, changed } = reorder(artifact);
                return { artifact: next, detail: { status: changed ? 'REORDERED' : 'UNCHANGED' } };
            },
            reproject(artifact) {
                const { artifact: next, changed } = reorder(artifact);
                return { artifact: next, changed, detail: { status: changed ? 'REORDERED' : 'UNCHANGED' } };
            },
        });
    };
    const serviceAdapterModel = (plan, objectId) => {
        const Entry = globalThis.Entry;
        const service = plan.projectService;
        const sequences = serviceFunctionSequences(plan);
        const code = Entry.container?.getObject?.(objectId)?.script;
        const nextId = serviceBlockIds(code);

        const roots = (code?.getThreads?.() || [])
            .map((thread) => thread.getFirstBlock?.())
            .filter((block) => Number.isFinite(block?.x) && Number.isFinite(block?.y));
        const anchor = roots.reduce((left, block) => (!left || block.x < left.x ? block : left), null);

        const origin = anchor
            ? {
                  x:
                      Math.max(
                          ...roots.map(
                              (block) =>
                                  block.x +
                                  (block.view?.svgGroup?.getBBox?.().width || 0) *
                                      (block.view?.board?.scale || 1),
                          ),
                      ) + 10,
                  y: anchor.y,
              }
            : { x: 50, y: 30 };

        const clonePrefix = 'ersc' + plan.package.admittedDigest.slice(0, 24) + '_';
        const callThread = (eventType, params, functionIds) => [
            {
                id: nextId(eventType === 'when_clone_start' ? clonePrefix : ''),
                type: eventType,
                params,
                statements: [],
                x: origin.x,
                y: origin.y,
            },
            ...functionIds.map((functionId) => {
                const alias = plan.__candidateAliases?.get(functionId);
                return {
                    id: nextId(),
                    type: `func_${alias?.id || functionId}`,
                    params: alias
                        ? [
                              {
                                  id: nextId(),
                                  type: 'text',
                                  params: [String(alias.owner)],
                                  statements: [],
                              },
                          ]
                        : [null],
                    statements: [],
                };
            }),
        ];
        const sampleFunctions = serviceSampleMessageFunctions(service, sequences);
        return {
            objectId: String(objectId),

            serviceKey: service.sampleMessageId,
            threads: [
                callThread('when_message_cast', [null, service.sampleMessageId], sampleFunctions),
                ...(serviceApplyMessageFunctions(service, sequences).length
                    ? [
                          callThread(
                              'when_message_cast',
                              [null, service.applyMessageId],
                              serviceApplyMessageFunctions(service, sequences),
                          ),
                      ]
                    : []),
                callThread('when_clone_start', [null], sequences.clone),
            ]
                .filter((thread) => thread.length > 1)
                .map((thread, index) => {
                    thread[0].y = origin.y + index * 112;
                    return thread;
                }),
        };
    };

    const serviceRuntimeContractReady = (service) => {
        const block = globalThis.Entry?.block;
        return (
            block?.when_run_button_click?.event === 'start' &&
            block?.when_scene_start?.event === 'when_scene_start' &&
            block?.when_message_cast?.event === 'when_message_cast' &&
            block?.when_clone_start?.event === 'when_clone_start' &&
            block?.message_cast?.skeleton === 'basic' &&
            block?.message_cast_wait?.skeleton === 'basic' &&
            block?.repeat_inf?.skeleton === 'basic_loop' &&
            block?.boolean_basic_operator?.skeleton === 'basic_boolean_field' &&
            (!serviceSignalsSameTick(service) || typeof block?.wait_until_true?.func === 'function')
        );
    };
    const serviceSourceThread = (objectId, source) => {
        const code = globalThis.Entry?.container?.getObject?.(objectId)?.script;
        const blocks = source.map((item) => code?.findById?.(item.id));
        const thread = blocks[0]?.thread;
        return code &&
            thread &&
            blocks.every((block) => block?.thread === thread) &&
            canonical(thread.getBlocks().map((block) => block.id)) ===
                canonical(source.map((block) => block.id))
            ? thread
            : null;
    };
    const serviceThreadKind = (thread, plan) => {
        const service = plan.projectService;
        const sequences = serviceFunctionSequences(plan);
        const blocks = withoutSampleShortcut(thread?.getBlocks?.() || []);
        const [event, ...calls] = blocks;
        if (!event) return null;
        const types = calls.map((item) => item.type);
        const expected = (ids) =>
            ids.length > 0 &&
            calls.length === ids.length &&
            calls.every((call, index) => {
                const alias = plan.__candidateAliases?.get(ids[index]);
                if (!alias) return call.type === 'func_' + ids[index];
                const input = call.params?.[0];
                return (
                    call.type === 'func_' + alias.id &&
                    ['text', 'number'].includes(input?.type) &&
                    Number(input.params?.[0]) === alias.owner
                );
            });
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

    const foreignBindingThread = (thread, service) => {
        const blocks = thread?.getBlocks?.() || [];
        const message = String(blocks[0]?.params?.[1] || '');
        if (
            blocks.length !== 2 ||
            blocks[0]?.type !== 'when_message_cast' ||
            !serviceMessageIdPattern.test(message)
        )
            return false;
        const owner = message.slice(5, 29);
        const call = String(blocks[1]?.type || '');
        return (
            owner !== serviceObjectPrefix(service).slice(5) &&
            (call.startsWith(`func_ers0g${owner}`) || call.startsWith(`func_ers0${owner}`))
        );
    };
    const serviceObjectMatches = (object, plan, legacyHostServices = null) => {
        const service = plan.projectService;
        if (!object || object.objectType !== 'textBox') return false;
        if (!serviceObjectBelongsTo(object, service)) return false;
        const threads = (object.script?.getThreads?.() || []).filter(
            (thread) => !foreignBindingThread(thread, service),
        );
        const hostServices = legacyHostServices || embeddedHostServices(plan);
        if (threads.length !== 2 + hostServices.length * 2) return false;
        const sequences = serviceFunctionSequences(plan);
        const expectedEvents = new Set(['when_run_button_click', 'when_scene_start']);
        const runnerThreads = threads.filter((thread) =>
            expectedEvents.has(thread?.getBlocks?.()?.[0]?.type),
        );
        if (runnerThreads.length !== 2) return false;
        for (const thread of runnerThreads) {
            const blocks = thread?.getBlocks?.() || [];
            const onStart = blocks[0]?.type === 'when_run_button_click';
            const inline = onStart && sequences.startBody;
            const start = onStart ? inline || sequences.start : [];
            const matchesStart = inline
                ? canonical(hostScriptShape(jsonClone(thread.toJSON().slice(1, 1 + start.length)))) ===
                  canonical(hostScriptShape(inline))
                : start.every((id, i) => blocks[i + 1]?.type === 'func_' + id);
            const presented = serviceStepsPresented(service);

            const lead = presented ? 1 : 0;

            const reset = serviceGatesSample(service) ? 1 : 0;
            const repeatIndex = 1 + start.length + reset + lead;
            const body =
                blocks[repeatIndex]?.statements?.[0]?.getBlocks?.() ||
                blocks[repeatIndex]?.statements?.[0]?.getBlockList?.() ||
                [];
            const bodyTypes = body.map(nativeFlowShapeType);
            const coreBodyTypes = presented
                ? [
                      ...serviceInterpolateCastTypes(service),
                      ...sequences.step.map((id) => `func_${id}`),
                      ...serviceTickSignalTypes(service),
                  ]
                : serviceStepsEveryEntryTick(service)
                  ? [
                        ...sequences.step.map((id) => `func_${id}`),
                        ...(serviceGatesSample(service)
                            ? [...serviceTickSignalTypes(service), '_if']
                            : serviceTargetsAllObjects(service)
                              ? serviceTickSignalTypes(service)
                              : []),
                    ]
                  : serviceAppliesBeforeSample(service)
                    ? [
                          'message_cast_wait',
                          ...sequences.step.map((id) => `func_${id}`),
                          ...(serviceInterpolates(service) ? serviceInterpolateCastTypes(service) : []),
                      ]
                    : ['message_cast_wait', ...sequences.step.map((id) => `func_${id}`), 'message_cast_wait'];
            const expectedBodyTypes = hostServices.length
                ? ['stop_object', ...coreBodyTypes, 'wait_second']
                : coreBodyTypes;
            const coreOffset = hostServices.length ? 1 : 0;
            if (
                serviceInterpolates(service) &&
                !serviceInterpolateCastMatches(
                    service,
                    body.slice(
                        coreOffset + 1 + sequences.step.length,
                        body.length - (hostServices.length ? 1 : 0),
                    ),
                )
            )
                return false;

            if (
                presented &&
                (!serviceInterpolateCastMatches(service, body.slice(coreOffset, coreOffset + 1)) ||
                    !serviceTickSignalMatches(
                        service,
                        body.slice(
                            coreOffset + 1 + sequences.step.length,
                            body.length - (hostServices.length ? 1 : 0),
                        ),
                        service.sampleMessageId,
                    ))
            )
                return false;
            const expectedLength = repeatIndex + 1;
            if (
                blocks.length !== expectedLength ||
                !expectedEvents.delete(blocks[0]?.type) ||
                !matchesStart ||
                (reset && !serviceGateResetMatches(service, blocks[1 + start.length])) ||
                (presented &&
                    (blocks[repeatIndex - 1]?.type !== 'message_cast_wait' ||
                        blocks[repeatIndex - 1]?.params?.[0] !== service.sampleMessageId)) ||
                nativeFlowShapeType(blocks[repeatIndex]) !== 'repeat_inf' ||
                canonical(bodyTypes) !== canonical(expectedBodyTypes) ||
                (!serviceStepsEveryEntryTick(service) &&
                    !presented &&
                    body[coreOffset]?.params?.[0] !== service.sampleMessageId) ||
                (serviceStepsEveryEntryTick(service) &&
                    serviceTargetsAllObjects(service) &&
                    !(serviceGatesSample(service)
                        ? serviceGatedSignalsMatch(
                              service,
                              body.slice(
                                  coreOffset + sequences.step.length,
                                  body.length - (hostServices.length ? 1 : 0),
                              ),
                          )
                        : serviceTickSignalMatches(
                              service,
                              body.slice(
                                  coreOffset + sequences.step.length,
                                  body.length - (hostServices.length ? 1 : 0),
                              ),
                              service.sampleMessageId,
                          ))) ||
                (!serviceStepsEveryEntryTick(service) &&
                    !serviceAppliesBeforeSample(service) &&
                    body[coreOffset + 1 + sequences.step.length]?.params?.[0] !== service.applyMessageId)
            )
                return false;
        }
        if (expectedEvents.size !== 0) return false;
        if (!hostServices.length) return true;
        const hostThreads = threads.filter((thread) => !runnerThreads.includes(thread));
        const actualHostShapes = hostThreads
            .map((thread) => canonical(hostScriptShape(jsonClone(thread.toJSON?.() || []))))
            .sort();
        let expectedHostShapes;
        try {
            expectedHostShapes = JSON.parse(
                serviceObjectModelForHostServices(
                    plan,
                    String(object.id),
                    String(object.scene?.id || ''),
                    hostServices,
                ).script,
            )
                .slice(2)
                .map((thread) => canonical(hostScriptShape(thread)))
                .sort();
        } catch {
            return false;
        }
        return canonical(actualHostShapes) === canonical(expectedHostShapes);
    };
    const legacyEmbeddedServiceObjectMatches = (object, plan) => {
        const hostServices = legacyEmbeddedHostServices(plan);
        return hostServices.length > 0 && serviceObjectMatches(object, plan, hostServices);
    };
    const artifactServiceObjectMatches = (model, plan, hostServices) => {
        if (
            !model ||
            model.objectType !== 'textBox' ||
            model.lock !== true ||
            model.entity?.visible !== false ||
            !serviceObjectBelongsTo(model, plan.projectService)
        )
            return false;
        try {
            const expected = serviceObjectModelForHostServices(
                plan,
                String(model.id),
                String(model.scene || ''),
                hostServices,
            );
            return (
                canonical(hostScriptShape(JSON.parse(model.script))) ===
                canonical(hostScriptShape(JSON.parse(expected.script)))
            );
        } catch {
            return false;
        }
    };

    return {
        serviceObjectModel,
        serviceLeadObjectModel,
        serviceLeadObjectMatches,
        keepServiceLeadsFirst,
        ensureServiceLeadOrder,
        serviceAdapterModel,
        serviceRuntimeContractReady,
        serviceSourceThread,
        serviceThreadKind,
        serviceObjectMatches,
        legacyEmbeddedServiceObjectMatches,
        artifactServiceObjectMatches,
    };
});
