'use strict';

globalThis[Symbol.for('entryroot.block-data.editor/1')].define?.('lowering', (bindings) => {
    const { JSON, has, inputCarrierKind, canonical, jsonClone, internalServiceObject } = bindings;

    const inputDefaultCarrier = (input) =>
        input.default === undefined
            ? undefined
            : input.kind === 'boolean'
              ? { type: input.default.value ? 'True' : 'False', params: [], statements: [] }
              : { type: 'text', params: [input.default.value], statements: [] };
    const templateInputsOf = (model) =>
        model.template
            .filter((segment) => has(segment, 'input'))
            .map((segment) => model.inputs.find((input) => input.id === segment.input))
            .filter(Boolean);
    const prepareFunctionCallSchemas = (plan, displaced = null) => {
        const Entry = globalThis.Entry;
        if (typeof Entry?.Func?._generateFunctionSchema !== 'function') {
            throw new Error('ENTRY_FUNCTION_SCHEMA_UNAVAILABLE');
        }
        for (const model of plan.functions) {
            if (Entry.variableContainer?.functions_?.[model.id]) continue;
            const previous = Entry.block[`func_${model.id}`];
            if (displaced && previous?.__entryRootNativeFacade && !displaced.has(`func_${model.id}`)) {
                displaced.set(`func_${model.id}`, previous);
            }
            Entry.Func._generateFunctionSchema(model.id, model.type, true);
            const schema = Entry.block[`func_${model.id}`];
            if (!schema) throw new Error('ENTRY_FUNCTION_SCHEMA_UNAVAILABLE');
            const inputs = new Map(model.inputs.map((item) => [item.id, item]));
            const params = [];
            let template = '';
            for (const segment of model.template) {
                if (has(segment, 'text')) template += ` ${segment.text}`;
                else {
                    const input = inputs.get(segment.input);
                    if (!input) throw new Error('ENTRY_FUNCTION_TEMPLATE_INVALID');
                    const value = inputDefaultCarrier(input);
                    params.push({
                        type: 'Block',
                        accept: inputCarrierKind(input),
                        ...(value === undefined ? {} : { value }),
                    });
                    template += ` %${params.length}`;
                }
            }
            if (model.type === 'normal') {
                const indicator = Entry.block.function_general?.params?.at(-1);
                if (!indicator) throw new Error('ENTRY_FUNCTION_SCHEMA_UNAVAILABLE');
                params.push({ ...indicator });
                template += ` %${params.length}`;
            }
            schema.template = template;
            schema.params = params;
        }
    };
    const restoreDisplacedFunctionSchemas = (displaced) => {
        const Entry = globalThis.Entry;
        for (const [blockType, schema] of displaced) {
            if (Entry?.block && !Entry.block[blockType]?.__entryRootNativeFacade) {
                Entry.block[blockType] = schema;
            }
        }
        displaced.clear();
    };

    const instantiateObjectPlan = (plan, binding) => {
        if (!binding) return plan;
        const mapFunction = (id) => binding.functionIds.get(id) || id;
        const instantiateNode = (value) => {
            if (Array.isArray(value)) return value.map(instantiateNode);
            if (!value || typeof value !== 'object') return value;
            if (value.kind === 'objectMetric') {
                const measured = binding.objectMetrics?.get(value.metric);
                if (typeof measured !== 'string') {
                    throw new Error('ENTRY_OBJECT_METRIC_UNAVAILABLE');
                }
                return { kind: 'literal', value: measured };
            }

            const copy = {};
            for (const key of Object.keys(value)) {
                const child = instantiateNode(value[key]);
                if (key === '__proto__') {
                    Object.defineProperty(copy, key, {
                        value: child,
                        writable: true,
                        enumerable: true,
                        configurable: true,
                    });
                } else copy[key] = child;
            }
            return copy;
        };
        return {
            ...plan,
            ...(plan.projectService === undefined
                ? {}
                : {
                      projectService: {
                          ...plan.projectService,
                          stepFunction: mapFunction(plan.projectService.stepFunction),
                          sampleFunction: mapFunction(plan.projectService.sampleFunction),
                          applyFunction: mapFunction(plan.projectService.applyFunction),
                          cloneFunction: mapFunction(plan.projectService.cloneFunction),
                          ...(plan.projectService.startFunction === undefined
                              ? {}
                              : {
                                    startFunction: mapFunction(plan.projectService.startFunction),
                                }),
                          ...(plan.projectService.interpolateFunction === undefined
                              ? {}
                              : {
                                    interpolateFunction: mapFunction(plan.projectService.interpolateFunction),
                                }),
                      },
                  }),
            objectState: plan.objectState.map((item) => ({
                ...item,
                entryId: binding.stateIds.get(item.entryId),
            })),
            dependencyState: plan.dependencyState.map((item) => ({
                ...item,
                entryId: binding.dependencyStateIds?.get(item.entryId) || item.entryId,
            })),
            resolvedImports: Object.fromEntries(
                Object.entries(plan.resolvedImports).map(([id, resolution]) => [
                    id,
                    {
                        ...resolution,
                        entryId: binding.dependencyStateIds?.get(resolution.entryId) || resolution.entryId,
                    },
                ]),
            ),
            functions: plan.functions.map((model) => {
                const id = mapFunction(model.id);
                return {
                    ...model,
                    id,
                    inputs: model.inputs.map((item, index) => ({
                        ...item,
                        parameterId: `${id}p${index.toString(36)}`,
                    })),
                    locals: model.locals.map((item, index) => ({
                        ...item,
                        entryId: `${id}_${index.toString(36)}`,
                    })),
                    body: instantiateNode(model.body),
                    ...(model.result === undefined
                        ? {}
                        : {
                              result: instantiateNode(model.result),
                          }),
                };
            }),
        };
    };

    const lowerPlanObjectScope = (targetObjectId = null, receiver = {}) => {
        const Entry = globalThis.Entry;
        const targetObject = targetObjectId ? Entry.container?.getObject?.(targetObjectId) : null;
        const targetSceneId = targetObject?.scene?.id === undefined ? null : String(targetObject.scene.id);
        const currentMenu = Entry.getMainWS?.()?.getBlockMenu?.();

        let sceneObjects = receiver.objects || (targetObject && receiver.sceneCache?.get(targetSceneId));
        if (!sceneObjects && targetObject) {
            sceneObjects = (Entry.container?.getAllObjects?.() || [])
                .filter((item) => targetSceneId === null || String(item?.scene?.id) === targetSceneId)
                .filter((item) => !internalServiceObject(currentMenu, item));
            receiver.sceneCache?.set(targetSceneId, sceneObjects);
        }
        sceneObjects ||= [];
        const objectReferences = [
            ...sceneObjects.map((item) => ({ id: String(item?.id || ''), kind: 'object' })),
            ...(targetObject || receiver.dynamicSelf ? [{ id: 'mouse', kind: 'mouse' }] : []),
        ]
            .filter((item) => item.id)
            .sort((left, right) => left.id.localeCompare(right.id, 'en'));
        return { targetObject, targetSceneId, objectReferences };
    };
    const lowerPlan = (plan, contracts, targetObjectId = null, include = () => true, receiver = {}) => {
        const Entry = globalThis.Entry;
        const contractByType = new Map(contracts.map((item) => [item.type, item]));
        const functionBySource = new Map(plan.functions.map((item) => [item.sourceId, item]));
        const stateBySource = new Map(
            [...plan.sharedState, ...plan.objectState].map((item) => [item.id, item]),
        );
        const { targetObject, objectReferences } = lowerPlanObjectScope(targetObjectId, receiver);
        if (
            objectReferences.length > 256 ||
            new Set(objectReferences.map((item) => item.id)).size !== objectReferences.length
        ) {
            throw new Error('ENTRY_OBJECT_REFERENCE_SET_INVALID');
        }
        const lowered = [];
        for (const model of plan.functions) {
            if (!include(model)) continue;
            const inputById = new Map(model.inputs.map((item) => [item.id, item]));
            const localById = new Map(model.locals.map((item) => [item.id, item]));
            const pendingMenus = [];
            let blockIndex = 0;
            const nextBlockId = () => `${model.id}b${(blockIndex++).toString(36)}`;
            const loopTailTypes = new Set(['repeat_basic', 'repeat_inf', 'repeat_while_true']);
            const plainBlock = (node, type) =>
                node?.kind === 'block' && node.type === type && Object.keys(node.branches || {}).length === 0;
            const isLoopTail = (node) =>
                plainBlock(node, 'wait_until_true') &&
                Object.keys(node.args || {}).length === 1 &&
                plainBlock(node.args.BOOL, 'boolean_not') &&
                Object.keys(node.args.BOOL.args || {}).length === 1 &&
                plainBlock(node.args.BOOL.args.VALUE, 'continue_repeat') &&
                Object.keys(node.args.BOOL.args.VALUE.args || {}).length === 0;
            const nodeShape = (node) => {
                if (node.kind === 'literal') return typeof node.value === 'boolean' ? 'boolean' : 'value';
                if (node.kind === 'input')
                    return inputById.get(node.input)?.kind === 'boolean' ? 'boolean' : 'value';
                if (node.kind === 'local' || node.kind === 'boundObjectReference') return 'value';
                if (node.kind === 'imported') return 'value';
                if (node.kind === 'call')
                    return functionBySource.get(node.function)?.type === 'normal' ? 'statement' : 'value';
                if (node.kind === 'block') return contractByType.get(node.type)?.shape;
                return null;
            };
            const lowerExpression = (node) => {
                if (node.kind === 'boundObjectReference') {
                    if (!targetObjectId) throw new Error('ENTRY_BOUND_OBJECT_REFERENCE_UNAVAILABLE');

                    return {
                        id: `erref1_${nextBlockId()}`,
                        type: 'text',
                        params: [String(targetObjectId)],
                        statements: [],
                    };
                }
                if (node.kind === 'literal') {
                    if (typeof node.value === 'boolean') throw new Error('ENTRY_BOOLEAN_LITERAL_UNAVAILABLE');
                    return { id: nextBlockId(), type: 'text', params: [node.value], statements: [] };
                }
                if (node.kind === 'input') {
                    const input = inputById.get(node.input);
                    if (!input) throw new Error('ENTRY_FUNCTION_INPUT_MISSING');
                    return {
                        id: nextBlockId(),
                        type: `${inputCarrierKind(input)}Param_${input.parameterId}`,
                        params: [],
                        statements: [],
                    };
                }
                if (node.kind === 'local') {
                    const item = localById.get(node.local);
                    if (!item) throw new Error('ENTRY_FUNCTION_LOCAL_MISSING');
                    return {
                        id: nextBlockId(),
                        type: 'get_func_variable',
                        params: [item.entryId],
                        statements: [],
                    };
                }
                if (node.kind === 'imported') {
                    const resolution = plan.resolvedImports[node.import];
                    if (resolution?.index !== undefined) {
                        const contract = contractByType.get('value_of_index_from_list');
                        const schema = Entry.block.value_of_index_from_list;
                        const slots = contract?.params?.filter((item) => item.name) || [];
                        const list = slots.find((item) => item.name === 'LIST');
                        const index = slots.find((item) => item.name === 'INDEX');
                        if (
                            resolution.kind !== 'variable' ||
                            !schema ||
                            contract?.shape !== 'value' ||
                            slots.length !== 2 ||
                            list?.kind !== 'menu' ||
                            list.menuName !== 'lists' ||
                            index?.kind !== 'block'
                        )
                            throw new Error('ENTRY_IMPORTED_STATE_MISSING');
                        const params = (schema.params || []).map((item, i) =>
                            jsonClone(schema.def?.params?.[i] ?? item?.value ?? null),
                        );
                        params[list.index] = resolution.entryId;
                        params[index.index] = lowerExpression({
                            kind: 'literal',
                            value: String(resolution.index),
                        });
                        return {
                            id: nextBlockId(),
                            type: 'value_of_index_from_list',
                            params,
                            statements: [],
                        };
                    }
                    const contract = contractByType.get('get_variable');
                    const schema = Entry.block.get_variable;
                    const slots = contract?.params?.filter((item) => item.name) || [];
                    if (
                        !resolution ||
                        resolution.kind !== 'variable' ||
                        !schema ||
                        contract.shape !== 'value' ||
                        slots.length !== 1 ||
                        slots[0].name !== 'VARIABLE' ||
                        slots[0].kind !== 'menu' ||
                        slots[0].menuName !== 'variables'
                    ) {
                        throw new Error('ENTRY_IMPORTED_STATE_MISSING');
                    }
                    const params = (schema.params || []).map((item, index) => {
                        const fallback = schema.def?.params?.[index];
                        try {
                            return jsonClone(fallback ?? item?.value ?? null);
                        } catch {
                            return null;
                        }
                    });
                    params[slots[0].index] = resolution.entryId;
                    return {
                        id: nextBlockId(),
                        type: 'get_variable',
                        params,
                        statements: [],
                    };
                }
                if (node.kind === 'call') {
                    const target = functionBySource.get(node.function);
                    if (!target) throw new Error('ENTRY_FUNCTION_CALL_MISSING');
                    const targetInputs = new Map(target.inputs.map((item) => [item.id, item]));
                    const ordered = target.template
                        .filter((item) => has(item, 'input'))
                        .map((item) => targetInputs.get(item.input));
                    const params = ordered.map((item) => lowerExpression(node.args[item.id]));
                    if (target.type === 'normal') params.push(null);
                    return {
                        id: nextBlockId(),
                        type: `func_${target.id}`,
                        params,
                        statements: [],
                    };
                }
                if (node.kind === 'block') return lowerNative(node);
                throw new Error('ENTRY_EXPRESSION_INVALID');
            };
            const lowerArgument = (node, slot, rawBlockId) => {
                if (slot.kind === 'block') {
                    const shape = nodeShape(node);
                    const acceptsBoolean = String(slot.accept).toLowerCase() === 'boolean';
                    if ((acceptsBoolean && shape !== 'boolean') || (!acceptsBoolean && shape !== 'value')) {
                        throw new Error('ENTRY_BLOCK_INPUT_SHAPE_MISMATCH');
                    }
                    return lowerExpression(node);
                }
                if (slot.kind === 'choice') {
                    if (node.kind !== 'choice' || !slot.options?.includes(node.value)) {
                        throw new Error('ENTRY_BLOCK_CHOICE_MISMATCH');
                    }
                    const descriptor = Entry.block[slot.owner].params[slot.index];
                    return descriptor.options.find(
                        (item) => Array.isArray(item) && String(item[1]) === node.value,
                    )[1];
                }
                if (slot.kind === 'menu') {
                    if (node.kind === 'boundMenu') {
                        if (
                            slot.menuName !== 'spritesWithSelf' ||
                            !objectReferences.some((item) => item.kind === 'object' && item.id === node.value)
                        ) {
                            throw new Error('ENTRY_BLOCK_BOUND_MENU_MISMATCH');
                        }
                        return node.value;
                    }
                    if (node.kind === 'state') {
                        const item = stateBySource.get(node.state);
                        const expectedMenu =
                            item?.kind === 'variable'
                                ? 'variables'
                                : item?.kind === 'list'
                                  ? 'lists'
                                  : item?.kind === 'table'
                                    ? 'tables'
                                    : null;
                        if (!item || slot.menuName !== expectedMenu) {
                            throw new Error('ENTRY_BLOCK_STATE_KIND_MISMATCH');
                        }
                        return item.entryId;
                    }
                    if (node.kind === 'self' || node.kind === 'runtimeSelf') {
                        if (slot.menuName !== 'spritesWithSelf') {
                            throw new Error('ENTRY_BLOCK_SELF_MENU_MISMATCH');
                        }
                        if (node.kind === 'runtimeSelf') return 'self';
                        return receiver.dynamicSelf ? 'self' : targetObjectId || 'self';
                    }
                    if (node.kind === 'local') {
                        const item = localById.get(node.local);
                        if (!item) throw new Error('ENTRY_FUNCTION_LOCAL_MISSING');
                        return item.entryId;
                    }
                    if (node.kind !== 'menu') throw new Error('ENTRY_BLOCK_MENU_MISMATCH');
                    pendingMenus.push({ blockId: rawBlockId, index: slot.index, labels: node.labels });
                    return null;
                }
                if (node.kind === 'literal' || node.kind === 'choice') return node.value;
                throw new Error('ENTRY_BLOCK_DATA_MISMATCH');
            };
            const lowerNative = (node) => {
                const contract = contractByType.get(node.type);
                const schema = Entry.block[node.type];
                if (!contract || !schema) throw new Error('ENTRY_BLOCK_UNAVAILABLE');
                if (contract.needsLocalVariables && model.locals.length === 0) {
                    throw new Error('ENTRY_LOCAL_VARIABLE_REQUIRED');
                }
                const slots = contract.params.filter((item) => item.name);
                const statements = contract.statements;
                const argKeys = Object.keys(node.args).sort();
                const slotKeys = slots.map((item) => item.name).sort();
                const branchKeys = Object.keys(node.branches).sort();
                const statementKeys = statements.map((item) => item.name).sort();
                if (
                    canonical(argKeys) !== canonical(slotKeys) ||
                    canonical(branchKeys) !== canonical(statementKeys)
                ) {
                    throw new Error('ENTRY_BLOCK_SLOTS_MISMATCH');
                }
                const id = nextBlockId();
                const params = (schema.params || []).map((item, index) => {
                    const fallback = schema.def?.params?.[index];
                    try {
                        return jsonClone(fallback ?? item?.value ?? null);
                    } catch {
                        return null;
                    }
                });
                for (const original of slots) {
                    const slot = { ...original, owner: node.type };
                    params[slot.index] = lowerArgument(node.args[slot.name], slot, id);
                }
                const bodies = (schema.statements || []).map(() => []);
                for (const statement of statements) {
                    const list = node.branches[statement.name];

                    const tail =
                        loopTailTypes.has(node.type) &&
                        statement.name === 'DO' &&
                        list.length > 0 &&
                        isLoopTail(list[list.length - 1]);
                    bodies[statement.index] = (tail ? list.slice(0, -1) : list).flatMap(lowerStatement);
                    if (tail) bodies[statement.index].push(lowerLoopTail());
                }
                return { id, type: node.type, params, statements: bodies };
            };
            const nativeShell = (type) => {
                const schema = Entry.block[type];
                if (!contractByType.get(type) || !schema) throw new Error('ENTRY_BLOCK_UNAVAILABLE');
                return {
                    id: nextBlockId(),
                    type,
                    params: (schema.params || []).map((item, index) => {
                        const fallback = schema.def?.params?.[index];
                        try {
                            return jsonClone(fallback ?? item?.value ?? null);
                        } catch {
                            return null;
                        }
                    }),
                    statements: (schema.statements || []).map(() => []),
                };
            };
            const lowerLoopTail = () => {
                const wait = nativeShell('wait_until_true');
                const not = nativeShell('boolean_not');
                const next = nativeShell('continue_repeat');
                const valueIndex = Entry.block.boolean_not.paramsKeyMap?.VALUE;
                const boolIndex = Entry.block.wait_until_true.paramsKeyMap?.BOOL;
                if (!Number.isInteger(valueIndex) || !Number.isInteger(boolIndex)) {
                    throw new Error('ENTRY_LOOP_TAIL_SCHEMA_CHANGED');
                }
                not.params[valueIndex] = next;
                wait.params[boolIndex] = not;
                return wait;
            };
            const lowerStatement = (node) => {
                if (node.kind === 'objectPosition') {
                    if (
                        (!targetObject && !receiver.dynamicSelf) ||
                        !localById.has(node.xLocal) ||
                        !localById.has(node.yLocal) ||
                        node.xLocal === node.yLocal
                    ) {
                        throw new Error('ENTRY_OBJECT_POSITION_UNAVAILABLE');
                    }
                    const position = (reference, coordinate) =>
                        reference.kind === 'mouse'
                            ? {
                                  kind: 'block',
                                  type: 'coordinate_mouse',
                                  args: { VALUE: { kind: 'choice', value: coordinate } },
                                  branches: {},
                              }
                            : {
                                  kind: 'block',
                                  type: 'coordinate_object',
                                  args: {
                                      VALUE: { kind: 'boundMenu', value: reference.id },
                                      COORDINATE: { kind: 'choice', value: coordinate },
                                  },
                                  branches: {},
                              };
                    return objectReferences.map((reference) =>
                        lowerNative({
                            kind: 'block',
                            type: '_if',
                            args: {
                                BOOL: {
                                    kind: 'block',
                                    type: 'boolean_basic_operator',
                                    args: {
                                        LEFTHAND: node.reference,
                                        OPERATOR: { kind: 'choice', value: 'EQUAL' },
                                        RIGHTHAND: { kind: 'literal', value: reference.id },
                                    },
                                    branches: {},
                                },
                            },
                            branches: {
                                STACK: [
                                    {
                                        kind: 'block',
                                        type: 'set_func_variable',
                                        args: {
                                            VARIABLE: { kind: 'local', local: node.xLocal },
                                            VALUE: position(reference, 'x'),
                                        },
                                        branches: {},
                                    },
                                    {
                                        kind: 'block',
                                        type: 'set_func_variable',
                                        args: {
                                            VARIABLE: { kind: 'local', local: node.yLocal },
                                            VALUE: position(reference, 'y'),
                                        },
                                        branches: {},
                                    },
                                ],
                            },
                        }),
                    );
                }
                const shape = nodeShape(node);
                if (shape !== 'statement') throw new Error('ENTRY_STATEMENT_SHAPE_MISMATCH');
                return [lowerExpression(node)];
            };
            const fields = new Map(model.inputs.map((item) => [item.id, item]));
            let field = null;
            for (let index = model.template.length - 1; index >= 0; index -= 1) {
                const segment = model.template[index];
                if (has(segment, 'text')) {
                    field = {
                        id: nextBlockId(),
                        type: 'function_field_label',
                        params: [segment.text, field],
                        copyable: false,
                    };
                } else {
                    const input = fields.get(segment.input);
                    if (!input) throw new Error('ENTRY_FUNCTION_TEMPLATE_INVALID');
                    const carrierKind = inputCarrierKind(input);
                    const paramType = `${carrierKind}Param_${input.parameterId}`;
                    field = {
                        id: nextBlockId(),
                        type: carrierKind === 'boolean' ? 'function_field_boolean' : 'function_field_string',
                        params: [{ id: nextBlockId(), type: paramType, params: [], statements: [] }, field],
                        copyable: false,
                        assemble: false,
                    };
                }
            }
            const body = model.body.flatMap(lowerStatement);
            const head =
                model.type === 'value'
                    ? {
                          id: nextBlockId(),
                          type: 'function_create_value',
                          params: [field, null, null, lowerExpression(model.result)],
                          statements: [body],
                      }
                    : {
                          id: nextBlockId(),
                          type: 'function_create',
                          params: [field, null],
                          statements: [body],
                      };
            lowered.push({
                source: model,
                model: {
                    id: model.id,
                    type: model.type,
                    content: JSON.stringify([[head]]),
                    useLocalVariables: model.locals.length > 0,
                    localVariables: model.locals.map((item) => ({
                        id: item.entryId,
                        name: item.name,
                        value: item.initial.value,
                    })),
                },
                pendingMenus,
            });
        }
        return lowered;
    };

    return {
        inputDefaultCarrier,
        templateInputsOf,
        prepareFunctionCallSchemas,
        restoreDisplacedFunctionSchemas,
        instantiateObjectPlan,
        lowerPlanObjectScope,
        lowerPlan,
    };
});
