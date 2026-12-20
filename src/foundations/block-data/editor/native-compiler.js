'use strict';

globalThis[Symbol.for('entryroot.block-data.editor/1')].define?.('native-compiler', (bindings, link) => {
    const {
        JSON,
        canonical,
        jsonClone,
        nativeAdapterContract,
        nativeAdapterSuffix,
        contractsForPlan,
        LOGICAL_CADENCE_BLOCK_PREFIX,
        logicalCadenceStableHex,
        logicalCadenceFunctionDescriptors,
        logicalCadenceGeneratedFunction,
        logicalCadenceCompiledBlock,
        logicalCadenceFunctionId,
    } = bindings;
    let instantiateObjectPlan,
        lowerPlan,
        walkData,
        bindingMaps,
        objectMetricsFor,
        objectStateModel,
        serviceTargetsAllObjects,
        firstUseFunctionModels;
    link((ports) => {
        ({
            instantiateObjectPlan,
            lowerPlan,
            walkData,
            bindingMaps,
            objectMetricsFor,
            objectStateModel,
            serviceTargetsAllObjects,
            firstUseFunctionModels,
        } = ports);
    });

    const NATIVE_ADAPTER_ARTIFACT_ID = 'entryroot.native-adapters/v1';
    const nativeAdapterStatementShape = (value, includeIds = true) => {
        if (Array.isArray(value)) return value.map((item) => nativeAdapterStatementShape(item, includeIds));
        if (!value || typeof value !== 'object') return value;
        return {
            ...(includeIds ? { id: value.id } : {}),
            type: value.type,
            params: nativeAdapterStatementShape(value.params || [], includeIds),
            statements: nativeAdapterStatementShape(value.statements || [], includeIds),
        };
    };
    const sameNativeAdapterStatement = (left, right, includeIds = true) =>
        Boolean(
            left &&
            right &&
            canonical(nativeAdapterStatementShape(left, includeIds)) ===
                canonical(nativeAdapterStatementShape(right, includeIds)),
        );
    const reusableNativeContextLocal = (model, content, expectedForLocal) => {
        const heads = content
            .flat()
            .filter((node) => ['function_create', 'function_create_value'].includes(node?.type));
        if (heads.length !== 1) return null;
        for (const node of heads[0].statements?.[0] || []) {
            if (!logicalCadenceCompiledBlock(node) || node.type !== 'set_func_variable') break;
            const localId = node.params?.[0];

            if (
                !(model.localVariables || []).some((local) => local.id === localId) ||
                !sameNativeAdapterStatement(node, expectedForLocal(localId), false)
            )
                continue;
            let writes = 0;
            walkData(content, (item) => {
                if (item.type === 'set_func_variable' && item.params?.[0] === localId) writes += 1;
            });

            if (writes === 1) return localId;
        }
        return null;
    };
    const nativeAdapterBlockIds = (content) => {
        const ids = new Set();
        walkData(content, (node) => {
            if (node.type && node.id) ids.add(node.id);
        });
        return ids;
    };
    const freshNativeAdapterPrelude = (node, occupied) => {
        walkData(node, (item) => {
            if (!item.type || !item.id) return;
            const original = item.id;
            let attempt = 0;
            while (occupied.has(item.id)) {
                attempt += 1;
                item.id = `${LOGICAL_CADENCE_BLOCK_PREFIX}${logicalCadenceStableHex(
                    `${original}\u0000prelude\u0000${attempt}`,
                ).slice(0, 20)}`;
            }
            occupied.add(item.id);
        });
        return node;
    };
    const nativeAdapterBindingToken = (plan) =>
        logicalCadenceStableHex(
            `${NATIVE_ADAPTER_ARTIFACT_ID}\u0000${plan.package.admittedDigest}\u0000native`,
        ).slice(0, 24);
    const nativeAdapterProjectBindingToken = (plan, project, object) => {
        if (!object) return null;
        const prefix = plan.package.admittedDigest.slice(0, 24);
        const tokens = new Set();
        const functionPattern = new RegExp(`^func_ers0${prefix}([0-9a-f]{24})[0-9a-z]{4}$`);
        walkData(
            typeof object.script === 'string' ? JSON.parse(object.script) : object.script || [],
            (node) => {
                const match = typeof node.type === 'string' ? node.type.match(functionPattern) : null;
                if (match) tokens.add(match[1]);
            },
        );
        const stateSuffixes = new Set(plan.objectState.map((item) => item.entryId.slice(-4)));
        const statePattern = new RegExp(`^ers0r${prefix}([0-9a-f]{24})([0-9a-z]{4})$`);
        for (const resource of project.variables || []) {
            if (String(resource?.object ?? '') !== String(object?.id ?? '')) continue;
            const match = String(resource?.id || '').match(statePattern);
            if (match && stateSuffixes.has(match[2])) tokens.add(match[1]);
        }
        if (tokens.size > 1) throw new Error('ENTRY_NATIVE_ARTIFACT_BINDING_AMBIGUOUS');
        return [...tokens][0] || null;
    };
    const compileNativeAdapters = (project, configuration) => {
        return 0;
        const Entry = globalThis.Entry;
        const claims = new Map();
        for (const plan of configuration.nativePlans || []) {
            for (const adapter of plan.nativeAdapters) {
                const candidates = claims.get(adapter.nativeType) || [];
                candidates.push({ plan, adapter });
                claims.set(adapter.nativeType, candidates);
            }
        }
        const available = new Map(
            [...claims].filter(([, items]) => items.length === 1).map(([type, items]) => [type, items[0]]),
        );
        const models = new Map(project.functions.map((model) => [String(model.id), model]));
        const pending = new Map();
        const prepared = new Map();
        const boundPlans = new Map();
        const dispatchers = new Map();
        let count = 0;

        // 여러 오브젝트가 같은 함수를 쓰더라도 각 오브젝트의 상태 참조는 분리한다.
        const prepareBoundPlan = (plan, token, object, maps = null) => {
            const key = `${plan.package.admittedDigest}:${token}:${object?.id || ''}`;
            if (boundPlans.has(key)) return boundPlans.get(key);
            const binding = maps || bindingMaps(plan, token, object);
            if (object) binding.objectMetrics = objectMetricsFor(object);
            const result = { binding, bound: instantiateObjectPlan(plan, binding) };
            boundPlans.set(key, result);
            return result;
        };
        const prepare = ({ plan, adapter }, object = null) => {
            const objectToken = plan.objectState.length
                ? nativeAdapterProjectBindingToken(plan, project, object)
                : null;
            if (plan.objectState.length && !objectToken) return null;
            const key = `${plan.package.admittedDigest}:${adapter.function}:${objectToken || ''}`;
            if (prepared.has(key)) return prepared.get(key);
            const contract = nativeAdapterContract(plan, adapter);
            const required = firstUseFunctionModels(plan, adapter.function, false);
            if (
                !plan.objectState.length &&
                required.some((model) => {
                    let metrics = false;
                    walkData(model, (node) => {
                        metrics ||= node.kind === 'objectMetric';
                    });
                    return metrics;
                })
            )
                return null;
            const token = objectToken || nativeAdapterBindingToken(plan);
            const { binding, bound } = prepareBoundPlan(plan, token, object);
            const ids = new Set(required.map((model) => binding.functionIds.get(model.id) || model.id));
            const lowered = lowerPlan(
                bound,
                contractsForPlan(plan),
                object?.id || null,
                (model) => ids.has(model.id) && !models.has(model.id) && !pending.has(model.id),
                {
                    dynamicSelf: !object,
                    objects: project.objects,
                },
            );
            if (lowered.some((item) => item.pendingMenus.length)) {
                throw new Error('ENTRY_NATIVE_ARTIFACT_MENU_UNRESOLVED');
            }
            for (const item of lowered) {
                if (!models.has(item.model.id)) pending.set(item.model.id, item.model);
            }
            const target = bound.functions.find(
                (model) => model.id === binding.functionIds.get(adapter.function),
            );
            const result = { contract, target };
            prepared.set(key, result);
            return result;
        };

        const userObjects = project.objects.filter((object) => !String(object?.id || '').startsWith('ers0o'));
        const userFunctions = project.functions.filter(
            (model) => !logicalCadenceGeneratedFunction(configuration, model.id),
        );
        const userFunctionIds = new Set(userFunctions.map((model) => String(model.id)));
        const parsedFunctions = new Map();
        const callsByFunction = new Map();
        const plansByFunction = new Map();
        let hasNativeWork = false;
        for (const model of userFunctions) {
            let content;
            try {
                content = JSON.parse(model.content);
            } catch {
                throw new Error('ENTRY_NATIVE_ARTIFACT_FUNCTION_INVALID');
            }
            parsedFunctions.set(String(model.id), content);
            const calls = new Set();
            const plans = new Map();
            walkData(content, (node) => {
                const functionId = logicalCadenceFunctionId(node);
                if (userFunctionIds.has(functionId)) calls.add(functionId);
                const claim = available.get(node?.type);
                if (claim && !logicalCadenceCompiledBlock(node)) hasNativeWork = true;
                if (claim?.plan?.objectState?.length) {
                    plans.set(claim.plan.package.admittedDigest, claim.plan);
                }
            });
            callsByFunction.set(String(model.id), calls);
            plansByFunction.set(String(model.id), plans);
        }
        let propagated = true;
        while (propagated) {
            propagated = false;
            for (const [functionId, calls] of callsByFunction) {
                const plans = plansByFunction.get(functionId);
                for (const calledId of calls) {
                    for (const [digest, plan] of plansByFunction.get(calledId) || []) {
                        if (plans.has(digest)) continue;
                        plans.set(digest, plan);
                        propagated = true;
                    }
                }
            }
        }

        const plansByObject = new Map();
        for (const object of userObjects) {
            const plans = new Map();
            const script =
                typeof object.script === 'string' ? JSON.parse(object.script) : object.script || [];
            walkData(script, (node) => {
                const claim = available.get(node?.type);
                if (claim && !logicalCadenceCompiledBlock(node)) hasNativeWork = true;
                if (claim?.plan?.objectState?.length) {
                    plans.set(claim.plan.package.admittedDigest, claim.plan);
                }
                const functionId = logicalCadenceFunctionId(node);
                for (const [digest, plan] of plansByFunction.get(functionId) || []) {
                    plans.set(digest, plan);
                }
            });
            for (const plan of configuration.nativePlans || []) {
                if (plan.objectState.length && serviceTargetsAllObjects(plan.projectService)) {
                    plans.set(plan.package.admittedDigest, plan);
                }
            }
            plansByObject.set(String(object.id), plans);
        }

        if (!hasNativeWork) return 0;

        const artifactBindingToken = (plan, object, attempt) =>
            logicalCadenceStableHex(
                `${NATIVE_ADAPTER_ARTIFACT_ID}\u0000${plan.package.admittedDigest}` +
                    `\u0000${String(object.id)}\u0000object-binding\u0000${attempt}`,
            ).slice(0, 24);
        const stateShape = (item) => ({
            id: String(item?.id || ''),
            name: String(item?.name || ''),
            variableType: item?.variableType,
            visible: Boolean(item?.visible),
            object: item?.object == null ? null : String(item.object),
        });
        const ensureArtifactObjectBinding = (plan, object) => {
            let token = nativeAdapterProjectBindingToken(plan, project, object);
            let maps = token ? bindingMaps(plan, token, object) : null;
            let created = false;
            if (!maps) {
                for (let attempt = 0; attempt < 8; attempt += 1) {
                    const candidate = artifactBindingToken(plan, object, attempt);
                    const candidateMaps = bindingMaps(plan, candidate, object);
                    const functionCollision = [...candidateMaps.functionIds.values()].some(
                        (id) => models.has(id) || pending.has(id),
                    );
                    const stateCollision = [
                        ...candidateMaps.stateIds.values(),
                        ...candidateMaps.dependencyStateIds.values(),
                    ].some((id) => project.variables.some((item) => String(item?.id) === id));
                    if (functionCollision || stateCollision) continue;
                    token = candidate;
                    maps = candidateMaps;
                    created = true;
                    break;
                }
            }
            if (!maps || !token) throw new Error('ENTRY_NATIVE_ARTIFACT_BINDING_UNAVAILABLE');
            const { bound } = prepareBoundPlan(plan, token, object, maps);
            const expected = [
                ...bound.objectState,
                ...bound.dependencyState.filter((item) => item.objectBinding),
            ].map((item) => objectStateModel(item, object.id));
            for (const model of expected) {
                const existing = project.variables.find(
                    (item) => String(item?.id || '') === String(model.id),
                );
                if (!existing) {
                    if (!created) throw new Error('ENTRY_NATIVE_ARTIFACT_BINDING_PARTIAL');
                    project.variables.push(model);
                    continue;
                }
                if (canonical(stateShape(existing)) !== canonical(stateShape(model))) {
                    throw new Error('ENTRY_NATIVE_ARTIFACT_BINDING_CHANGED');
                }
            }
            return token;
        };
        const boundObjectsByPlan = new Map();
        for (const object of userObjects) {
            for (const [digest, plan] of plansByObject.get(String(object.id)) || []) {
                ensureArtifactObjectBinding(plan, object);
                if (!boundObjectsByPlan.has(digest)) boundObjectsByPlan.set(digest, []);
                boundObjectsByPlan.get(digest).push(object);
            }
        }

        const compiledBlockId = (source) =>
            `${LOGICAL_CADENCE_BLOCK_PREFIX}${logicalCadenceStableHex(source).slice(0, 20)}`;
        const rawText = (source, value) => ({
            id: compiledBlockId(`${source}\u0000text`),
            type: 'text',
            params: [String(value)],
            statements: [],
        });
        const rawBlock = (source, type, args = {}) => {
            const schema = Entry?.block?.[type];
            if (!schema || !Array.isArray(schema.params)) {
                throw new Error('ENTRY_NATIVE_ARTIFACT_BLOCK_UNAVAILABLE');
            }
            const params = schema.params.map((item, index) => {
                const fallback = schema.def?.params?.[index];
                try {
                    return jsonClone(fallback ?? item?.value ?? null);
                } catch {
                    return null;
                }
            });
            for (const [name, value] of Object.entries(args)) {
                const index = schema.paramsKeyMap?.[name];
                if (!Number.isInteger(index)) {
                    throw new Error('ENTRY_NATIVE_ARTIFACT_BLOCK_INPUT_CHANGED');
                }
                params[index] = value;
            }
            return {
                id: compiledBlockId(`${source}\u0000${type}`),
                type,
                params,
                statements: (schema.statements || []).map(() => []),
            };
        };
        const contextByPlan = new Map();
        const contextFor = (plan) => {
            const digest = plan.package.admittedDigest;
            if (contextByPlan.has(digest)) return contextByPlan.get(digest);
            const id = `ers0s${digest.slice(0, 24)}${nativeAdapterSuffix(
                `${NATIVE_ADAPTER_ARTIFACT_ID}\u0000${digest}\u0000function-context`,
            )}`;
            const expected = {
                id,
                name: `EntryRoot 함수 대상 ${digest.slice(0, 6)}`,
                variableType: 'variable',
                value: '',
                visible: false,
                object: null,
            };
            const existing = project.variables.find((item) => String(item?.id || '') === id);
            if (existing) {
                const shape = ({ id: itemId, name, variableType, visible, object }) => ({
                    id: itemId,
                    name,
                    variableType,
                    visible,
                    object: object ?? null,
                });
                if (canonical(shape(existing)) !== canonical(shape(expected))) {
                    throw new Error('ENTRY_NATIVE_ARTIFACT_CONTEXT_COLLISION');
                }
            } else {
                project.variables.push(expected);
            }
            const result = { id, plan };
            contextByPlan.set(digest, result);
            return result;
        };
        for (const plans of plansByFunction.values()) {
            for (const plan of plans.values()) contextFor(plan);
        }
        const objectContextToken = (plan, object) => {
            const token = nativeAdapterProjectBindingToken(plan, project, object);
            if (!token) throw new Error('ENTRY_NATIVE_ARTIFACT_BINDING_MISSING');
            return `object-${token}`;
        };
        const contextSetter = (source, context, next) =>
            rawBlock(source, 'set_variable', {
                VARIABLE: context.id,
                VALUE: next,
            });
        const localReader = (source, localId) =>
            rawBlock(source, 'get_func_variable', {
                VARIABLE: localId,
            });
        const localWriter = (source, localId, next) =>
            rawBlock(source, 'set_func_variable', {
                VARIABLE: localId,
                VALUE: next,
            });
        const sharedDispatcher = (claim) => {
            const { plan, adapter } = claim;
            const key = `${plan.package.admittedDigest}:${adapter.function}`;
            if (dispatchers.has(key)) return dispatchers.get(key);
            const routes = (boundObjectsByPlan.get(plan.package.admittedDigest) || []).map((object) => {
                const result = prepare(claim, object);
                if (!result?.target) throw new Error('ENTRY_NATIVE_ARTIFACT_BINDING_MISSING');
                return {
                    object,
                    token: objectContextToken(plan, object),
                    target: result.target,
                };
            });
            if (!routes.length) throw new Error('ENTRY_NATIVE_ARTIFACT_TARGET_MISSING');
            const signature = routes
                .map(({ object, token }) => `${String(object.id)}:${token}`)
                .sort()
                .join('|');
            const targetSuffix = adapter.function.slice(-4);
            const id = `ers0d${plan.package.admittedDigest.slice(0, 24)}${logicalCadenceStableHex(
                `${key}\u0000${signature}\u0000shared-dispatch`,
            ).slice(0, 24)}${targetSuffix}`;
            const sourceId = `native-dispatch-${nativeAdapterSuffix(`${key}\u0000${signature}`)}`;
            const base = routes[0].target;
            const contextInput = 'entryroot-context';
            const inputs = [
                ...base.inputs.map((item, index) => ({
                    ...item,
                    parameterId: `${id}p${index.toString(36)}`,
                })),
                {
                    id: contextInput,
                    kind: 'string',
                    parameterId: `${id}p${base.inputs.length.toString(36)}`,
                },
            ];
            const dispatcher = {
                id,
                sourceId,
                type: base.type,
                visibility: 'private',
                binding: 'package',
                template: [...base.template, { text: ' 대상 ' }, { input: contextInput }],
                inputs,
                locals: [],
                body: routes.map(({ target, token }, index) => {
                    const routeSource = `native-route-${index.toString(36)}`;
                    return {
                        kind: 'block',
                        type: '_if',
                        args: {
                            BOOL: {
                                kind: 'block',
                                type: 'boolean_basic_operator',
                                args: {
                                    LEFTHAND: { kind: 'input', input: contextInput },
                                    OPERATOR: { kind: 'choice', value: 'EQUAL' },
                                    RIGHTHAND: { kind: 'literal', value: token },
                                },
                                branches: {},
                            },
                        },
                        branches: {
                            STACK: [
                                {
                                    kind: 'call',
                                    function: routeSource,
                                    args: Object.fromEntries(
                                        base.inputs.map((inputModel) => [
                                            inputModel.id,
                                            { kind: 'input', input: inputModel.id },
                                        ]),
                                    ),
                                },
                            ],
                        },
                    };
                }),
            };
            const routeModels = routes.map(({ target }, index) => ({
                ...target,
                sourceId: `native-route-${index.toString(36)}`,
            }));

            const dispatcherPlan = {
                ...plan,
                functions: [...routeModels, dispatcher],
                usedBlockTypes: [...new Set([...plan.usedBlockTypes, '_if', 'boolean_basic_operator'])],
            };
            const lowered = lowerPlan(
                dispatcherPlan,
                contractsForPlan({ ...plan, usedBlockTypes: dispatcherPlan.usedBlockTypes }),
                null,
                (model) => model.id === id,
                { dynamicSelf: true, objects: project.objects },
            );
            const item = lowered[0];
            if (!item || item.pendingMenus.length) {
                throw new Error('ENTRY_NATIVE_ARTIFACT_DISPATCHER_INVALID');
            }
            if (!models.has(item.model.id)) pending.set(item.model.id, item.model);
            const result = { contract: nativeAdapterContract(plan, adapter), target: dispatcher };
            dispatchers.set(key, result);
            return result;
        };
        const adapterParams = (value, next, contract, target, contextNode = null) => {
            if (!Array.isArray(next.params) || !target) {
                throw new Error('ENTRY_NATIVE_ARTIFACT_INPUT_INVALID');
            }
            const params = contract.params
                .filter((slot) => slot.name)
                .map((slot) => {
                    const inputValue = next.params[slot.index];
                    if (slot.kind === 'block') return inputValue;
                    return {
                        id: compiledBlockId(`${value.id}\u0000value\u0000${slot.index}`),
                        type: 'text',
                        params: [inputValue],
                        statements: [],
                    };
                });
            if (contextNode) params.push(contextNode);
            if (target.type === 'normal') params.push(null);
            return params;
        };
        const rewriteNode = (value, context) => {
            if (!value || typeof value !== 'object') return value;
            if (Array.isArray(value)) return value.map((item) => rewriteNode(item, context));
            const next = { ...value };
            if (Array.isArray(value.params)) {
                next.params = value.params.map((item) => rewriteNode(item, context));
            }
            if (Array.isArray(value.statements)) {
                next.statements = value.statements.map((body) => rewriteSequence(body, context));
            }
            const claim = available.get(value.type);
            if (!claim || logicalCadenceCompiledBlock(value)) return next;
            const digest = claim.plan.package.admittedDigest;
            const localId = context.locals?.get(digest);
            const result = claim.plan.objectState.length
                ? context.object
                    ? prepare(claim, context.object)
                    : localId
                      ? sharedDispatcher(claim)
                      : null
                : prepare(claim, null);
            if (!result) return next;
            const { contract, target } = result;
            const contextNode = localId ? localReader(`${value.id}\u0000context`, localId) : null;
            const params = adapterParams(value, next, contract, target, contextNode);
            count += 1;
            return { ...next, type: `func_${target.id}`, params, statements: [] };
        };
        const functionPrefix = (value, context) => {
            const calledId = logicalCadenceFunctionId(value);
            const plans = plansByFunction.get(calledId);
            if (!plans?.size || logicalCadenceCompiledBlock(value)) return [];
            return [...plans]
                .sort(([left], [right]) => left.localeCompare(right, 'en'))
                .map(([digest, plan]) => {
                    const service = contextFor(plan);
                    if (context.object) {
                        return contextSetter(
                            `${value.id}\u0000${digest}\u0000object-context`,
                            service,
                            rawText(
                                `${value.id}\u0000${digest}\u0000object-token`,
                                objectContextToken(plan, context.object),
                            ),
                        );
                    }
                    const localId = context.locals?.get(digest);
                    if (!localId) {
                        throw new Error('ENTRY_NATIVE_ARTIFACT_FUNCTION_CONTEXT_MISSING');
                    }
                    return contextSetter(
                        `${value.id}\u0000${digest}\u0000function-context`,
                        service,
                        localReader(`${value.id}\u0000${digest}\u0000local-context`, localId),
                    );
                });
        };
        function rewriteSequence(value, context) {
            if (!Array.isArray(value)) return [];
            const output = [];
            for (const item of value) {
                if (item && typeof item === 'object') {
                    const prefix = functionPrefix(item, context);
                    const previous = output.slice(-prefix.length);
                    if (
                        prefix.length &&
                        !prefix.every((node, index) => sameNativeAdapterStatement(previous[index], node))
                    )
                        output.push(
                            ...prefix.map((node) => freshNativeAdapterPrelude(node, context.blockIds)),
                        );
                }
                output.push(rewriteNode(item, context));
            }
            return output;
        }
        for (const object of project.objects) {
            if (String(object.id || '').startsWith('ers0o')) continue;
            const scripts =
                typeof object.script === 'string' ? JSON.parse(object.script) : object.script || [];
            const blockIds = plansByObject.get(String(object.id))?.size
                ? nativeAdapterBlockIds(scripts)
                : null;
            object.script = JSON.stringify(
                scripts.map((thread) => rewriteSequence(thread, { object, locals: null, blockIds })),
            );
        }
        for (const model of userFunctions) {
            const plans = plansByFunction.get(String(model.id)) || new Map();
            if (plans.size && String(model.id).includes('_')) {
                throw new Error('ENTRY_NATIVE_ARTIFACT_FUNCTION_ID_UNSUPPORTED');
            }
            const locals = new Map();
            const content = parsedFunctions.get(String(model.id));
            const reused = new Set();
            const captureFor = (digest, plan, localId) =>
                localWriter(
                    `${model.id}\u0000${digest}\u0000capture`,
                    localId,
                    rawBlock(`${model.id}\u0000${digest}\u0000context-read`, 'get_variable', {
                        VARIABLE: contextFor(plan).id,
                    }),
                );
            const occupied = new Set((model.localVariables || []).map((item) => String(item.id)));
            for (const [digest, plan] of [...plans].sort(([left], [right]) =>
                left.localeCompare(right, 'en'),
            )) {
                const existingLocal = reusableNativeContextLocal(model, content, (localId) =>
                    captureFor(digest, plan, localId),
                );
                if (existingLocal) {
                    locals.set(digest, existingLocal);
                    reused.add(digest);
                    continue;
                }
                let localId = `${model.id}_ern${logicalCadenceStableHex(
                    `${NATIVE_ADAPTER_ARTIFACT_ID}\u0000${model.id}\u0000${digest}`,
                ).slice(0, 10)}`;
                let attempt = 0;
                while (occupied.has(localId)) {
                    attempt += 1;
                    localId = `${model.id}_ern${logicalCadenceStableHex(`${digest}\u0000${attempt}`).slice(
                        0,
                        10,
                    )}`;
                }
                occupied.add(localId);
                locals.set(digest, localId);
                model.localVariables = [
                    ...(model.localVariables || []),
                    {
                        id: localId,
                        name: `EntryRoot 함수 대상 ${digest.slice(0, 6)}`,
                        value: '',
                    },
                ];
                model.useLocalVariables = true;
            }
            const blockIds = plans.size ? nativeAdapterBlockIds(content) : null;
            for (const thread of content) {
                const head = thread?.[0];
                if (!['function_create', 'function_create_value'].includes(head?.type)) continue;
                const sourceBody = head.statements?.[0] || [];
                const body = rewriteSequence(sourceBody, { object: null, locals, blockIds });
                const prelude = [...plans]
                    .sort(([left], [right]) => left.localeCompare(right, 'en'))
                    .filter(([digest]) => !reused.has(digest))
                    .map(([digest, plan]) =>
                        freshNativeAdapterPrelude(captureFor(digest, plan, locals.get(digest)), blockIds),
                    );
                head.statements[0] = [...prelude, ...body];
                if (head.type === 'function_create_value' && head.params?.[3]) {
                    head.params[3] = rewriteNode(head.params[3], { object: null, locals, blockIds });
                }
            }
            model.content = JSON.stringify(content);
        }

        for (const model of pending.values()) {
            const code = new Entry.Code(model.content);
            try {
                project.functions.push({ ...model, content: JSON.stringify(code.toJSON()) });
            } finally {
                code.destroy();
            }
        }
        return count;
    };

    const planMaterializedByIds = (plan, functionIds) => {
        const prefix = plan.package.admittedDigest.slice(0, 24);
        const functions = new Set(functionIds.map(String));
        const objectFunctionSuffixes = new Set(
            plan.functions.filter((model) => model.binding === 'object').map((model) => model.id.slice(-4)),
        );

        return (
            plan.functions.some((model) => model.binding === 'package' && functions.has(model.id)) ||
            [...functions].some(
                (id) =>
                    ((id.startsWith(`ers0${prefix}`) && id.length === 56) ||
                        (id.startsWith(`ers0g${prefix}`) && id.length === 57)) &&
                    objectFunctionSuffixes.has(id.slice(-4)),
            )
        );
    };
    const planIsMaterializedInProject = (plan, project) =>
        planMaterializedByIds(
            plan,
            (project?.functions || []).map((item) => item?.id),
        );

    const nativeAdapterConfiguration = () => null;

    // 저장용 프로젝트에서 변환할 호출을 먼저 찾은 뒤 순정 블록을 생성한다.
    const compileNativeAdapterProject = (sourceProject, configuration) => {
        if (
            !configuration ||
            !sourceProject ||
            !Array.isArray(sourceProject.objects) ||
            !Array.isArray(sourceProject.functions) ||
            !Array.isArray(sourceProject.variables)
        ) {
            return { project: sourceProject, changed: false, adapters: 0 };
        }
        const activePlans = configuration.nativePlans.filter((plan) =>
            planIsMaterializedInProject(plan, sourceProject),
        );
        if (!activePlans.length) {
            return { project: sourceProject, changed: false, adapters: 0 };
        }

        const project = {
            ...sourceProject,
            objects: sourceProject.objects.map((object) => ({ ...object })),
            functions: sourceProject.functions.map((model) => ({ ...model })),
            variables: [...sourceProject.variables],
        };
        const adapters = compileNativeAdapters(project, {
            nativePlans: activePlans,
            generatedFunctions: logicalCadenceFunctionDescriptors(activePlans),
        });

        return { project: adapters > 0 ? project : sourceProject, changed: adapters > 0, adapters };
    };

    return {
        NATIVE_ADAPTER_ARTIFACT_ID,
        nativeAdapterBindingToken,
        planMaterializedByIds,
        nativeAdapterConfiguration,
        compileNativeAdapterProject,
    };
});
