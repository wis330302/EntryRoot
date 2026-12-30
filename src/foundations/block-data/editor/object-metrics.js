'use strict';

globalThis[Symbol.for('entryroot.block-data.editor/1')].define?.('object-metrics', (bindings) => {
    const {
        JSON,
        canonical,
        jsonClone,
        liveSavedForm,
        metricFunctionText,
        instantiateObjectPlan,
        lowerPlanObjectScope,
        lowerPlan,
        batchFunctionUi,
        walkData,
        objectScriptData,
        bindingTokenInObject,
        bindingMaps,
        objectMetricsFor,
        candidateOutline,
        candidateSpecializeOwner,
        candidateInitialAccessOwners,
        candidateRestoreAccessCalls,
        candidateStoredOwnerCount,
        selectStateWorker,
    } = bindings;

    const planUsesObjectMetrics = (plan, receiver = null) => {
        let found = false;
        if (receiver) receiver.sceneDependent = false;
        for (const model of plan.functions) {
            walkData([model.body, model.result], (node) => {
                found ||= node.kind === 'objectMetric';
                if (receiver && (node.kind === 'objectPosition' || node.kind === 'boundMenu')) {
                    receiver.sceneDependent = true;
                }
            });
            if (found && (!receiver || receiver.sceneDependent)) break;
        }
        return found;
    };
    const storedFunctionModel = (func) => ({
        id: String(func.id),
        type: func.type,
        useLocalVariables: Boolean(func.useLocalVariables),
        localVariables: jsonClone(func.localVariables || []),
        content: metricFunctionText(func),
    });
    const projectAliases = (packageState, maps, object, functions) => {
        const prefix = `ers0g${packageState.plan.package.admittedDigest.slice(0, 24)}`;
        const workers = [...functions.values()].filter(
            (model) =>
                model.id.startsWith(prefix) &&
                /^[0-9a-f]{24}[0-9a-z]{4}$/.test(model.id.slice(prefix.length)),
        );
        if (!workers.length) return new Map();
        const byId = new Map(workers.map((model) => [model.id, model]));
        const owners = new Map();
        const called = new Set();
        const ownStates = new Set(maps.stateIds?.values() || []);
        const scan = (value) => {
            if (!value || typeof value !== 'object') return;
            if (value.type?.startsWith('func_') && byId.has(value.type.slice(5))) {
                const id = value.type.slice(5),
                    input = value.params?.[0];
                const owner = ['text', 'number'].includes(input?.type) ? Number(input.params?.[0]) : NaN;
                if (!Number.isSafeInteger(owner) || owner < 0) {
                    throw new Error('ENTRY_OBJECT_METRIC_OWNER_INVALID');
                }
                const cohort = id.slice(0, -4);
                if (owners.has(cohort) && owners.get(cohort) !== owner) {
                    throw new Error('ENTRY_OBJECT_METRIC_OWNER_AMBIGUOUS');
                }
                owners.set(cohort, owner);
                called.add(id);
            }
            Object.values(value).forEach(scan);
        };
        scan(objectScriptData(object));
        for (const id of maps.functionIds.values()) {
            const model = functions.get(id);
            if (model) scan(JSON.parse(model.content));
        }
        const aliases = new Map();
        for (const source of packageState.plan.functions.filter(
            (model) =>
                model.binding === 'object' && (model.visibility === 'private' || model.type === 'normal'),
        )) {
            const matches = workers.filter(
                (model) => model.id.endsWith(source.id.slice(-4)) && owners.has(model.id.slice(0, -4)),
            );
            const worker = selectStateWorker(
                matches,
                owners,
                ownStates,
                called,
                (item) => JSON.parse(item.content),
                'ENTRY_OBJECT_METRIC_FUNCTION_AMBIGUOUS',
            );
            if (worker)
                aliases.set(maps.functionIds.get(source.id) || source.id, {
                    id: worker.id,
                    owner: owners.get(worker.id.slice(0, -4)),
                });
        }
        return aliases;
    };
    const objectMetricSchemas = (models) => {
        const Entry = globalThis.Entry;
        const types = new Set([
            'if_else',
            'boolean_basic_operator',
            'get_func_variable',
            'set_func_variable',
        ]);
        const visit = (value) => {
            if (!value || typeof value !== 'object') return;
            if (value.type && !value.type.startsWith('func_') && !value.type.startsWith('stringParam_'))
                types.add(value.type);
            Object.values(value).forEach(visit);
        };
        models.forEach((model) => visit(JSON.parse(model.content)));
        return Object.fromEntries(
            [...types].map((type) => {
                const schema = Entry.block[type];
                if (!schema) throw new Error(`ENTRY_OBJECT_METRIC_SCHEMA_MISSING:${type}`);
                return [
                    type,
                    {
                        keys: schema.paramsKeyMap || {},
                        defaults: (schema.params || []).map(
                            (param, index) => schema.def?.params?.[index] ?? param.value ?? null,
                        ),
                        blocks: (schema.params || []).flatMap((param, index) =>
                            param.type === 'Block' ? [index] : [],
                        ),
                        output:
                            schema.skeleton === 'basic_string_field'
                                ? 'value'
                                : schema.skeleton === 'basic'
                                  ? 'statement'
                                  : schema.skeleton,
                        menus: (schema.params || []).flatMap((param, index) =>
                            param.type === 'DropdownDynamic' ? [index] : [],
                        ),
                    },
                ];
            }),
        );
    };
    const patchObjectMetricModel = (actual, expected, replacements) => {
        const actualRoot = JSON.parse(actual.content)?.[0]?.[0];
        const expectedRoot = JSON.parse(expected.content)?.[0]?.[0];
        if (!actualRoot || !expectedRoot || actualRoot.type !== expectedRoot.type) {
            throw new Error(
                `ENTRY_OBJECT_METRIC_FUNCTION_CHANGED:root:${actualRoot?.type || '-'}:${expectedRoot?.type || '-'}`,
            );
        }
        let seen = 0;
        let changed = false;

        const carries = new WeakMap();
        const hasMetric = (template) => {
            if (typeof template === 'string') return replacements.has(template);
            if (!template || typeof template !== 'object') return false;
            if (!carries.has(template)) {
                carries.set(
                    template,
                    (Array.isArray(template) ? template : Object.values(template)).some(hasMetric),
                );
            }
            return carries.get(template);
        };
        const patch = (current, template, path = 'root') => {
            if (!hasMetric(template)) return current;
            if (typeof template === 'string' && replacements.has(template)) {
                const value = replacements.get(template);
                if (current !== value) changed = true;
                seen += 1;
                return value;
            }
            if (Array.isArray(template)) {
                if (!Array.isArray(current) || current.length < template.length) {
                    throw new Error(
                        `ENTRY_OBJECT_METRIC_FUNCTION_CHANGED:${path}:array:` +
                            `${Array.isArray(current) ? current.length : typeof current}:` +
                            `${template.length}`,
                    );
                }
                return current.map((value, index) =>
                    index < template.length ? patch(value, template[index], `${path}/${index}`) : value,
                );
            }
            if (!template || typeof template !== 'object') return current;
            if (
                !current ||
                typeof current !== 'object' ||
                Array.isArray(current) ||
                (template.type && current.type !== template.type)
            ) {
                throw new Error(
                    `ENTRY_OBJECT_METRIC_FUNCTION_CHANGED:${path}:type:` +
                        `${current?.type || typeof current}:${template.type || typeof template}`,
                );
            }
            const next = { ...current };
            if (Object.hasOwn(template, 'params')) {
                next.params = patch(
                    current.params,
                    template.params,
                    `${path}/${template.type || 'object'}/params`,
                );
            }
            if (Object.hasOwn(template, 'statements')) {
                next.statements = patch(
                    current.statements,
                    template.statements,
                    `${path}/${template.type || 'object'}/statements`,
                );
            }
            return next;
        };
        const root = jsonClone(actualRoot);
        root.statements[0] = patch(root.statements[0], expectedRoot.statements[0]);
        if (actual.type === 'value') root.params[3] = patch(root.params[3], expectedRoot.params[3]);
        return {
            model: changed ? { ...actual, content: JSON.stringify([[root]]) } : actual,
            seen,
            changed,
        };
    };
    const normalizeCandidateBlocks = (value) => {
        if (Array.isArray(value)) return value.map(normalizeCandidateBlocks);
        if (!value || typeof value !== 'object') return value;
        const next = Object.fromEntries(
            Object.entries(value).map(([key, child]) => [key, normalizeCandidateBlocks(child)]),
        );
        return value.type && /^(lsb|mergeRead)/.test(String(value.id))
            ? {
                  id: next.id,
                  x: 0,
                  y: 0,
                  type: next.type,
                  params: next.params,
                  statements: next.statements,
                  movable: null,
                  deletable: 1,
                  emphasized: false,
                  readOnly: null,
                  copyable: true,
                  assemble: true,
                  extensions: [],
                  ...next,
              }
            : next;
    };

    const objectMetricMemo = {
        enabled: true,
        entries: new WeakMap(),
        serial: 0,
        verified: new Map(),
        cohorts: new Map(),
    };
    const objectMetricExpectation = (packageState, object, project, nonce, receiver) => {
        const resources = [...(project.variables || []), ...(project.lists || [])];
        const token = bindingTokenInObject(packageState.plan, object, resources);
        if (!token) return null;
        const maps = bindingMaps(packageState.plan, token, object, resources);
        const actualMetrics = objectMetricsFor(object);
        const scope = lowerPlanObjectScope(String(object.id), receiver);
        const refs = scope.objectReferences.map((item) => item.id);
        if (refs.length > 256 || new Set(refs).size !== refs.length) {
            throw new Error('ENTRY_OBJECT_REFERENCE_SET_INVALID');
        }

        const key = JSON.stringify([
            String(object.id),
            token,
            [...maps.dependencyStateIds],
            [...actualMetrics.keys()],
            Boolean(scope.targetObject),
            scope.targetSceneId,
            receiver?.sceneDependent === false ? null : refs,
        ]);
        let byKey = objectMetricMemo.entries.get(packageState.plan);
        if (!byKey) objectMetricMemo.entries.set(packageState.plan, (byKey = new Map()));
        let entry = objectMetricMemo.enabled ? byKey.get(key) : null;
        if (!entry || entry.contracts !== packageState.contracts) {
            const sentinels = new Map(
                [...actualMetrics.keys()].map((metric) => [
                    metric,
                    `__entryroot_metric_${nonce}_${metric}__`,
                ]),
            );
            maps.objectMetrics = new Map(sentinels);
            const plan = instantiateObjectPlan(packageState.plan, maps);
            const lowered = lowerPlan(
                plan,
                packageState.contracts,
                String(object.id),
                (model) => model.binding === 'object',
                receiver,
            );
            entry = {
                contracts: packageState.contracts,
                sentinels,
                models: new Map(lowered.map((item) => [item.model.id.slice(-4), item.model])),
                serial: objectMetricMemo.enabled ? ++objectMetricMemo.serial : null,
            };
            if (objectMetricMemo.enabled) byKey.set(key, entry);
        }
        maps.objectMetrics = new Map(entry.sentinels);
        const replacements = new Map(
            [...entry.sentinels].map(([metric, sentinel]) => [sentinel, actualMetrics.get(metric)]),
        );
        return { maps, replacements, models: entry.models, serial: entry.serial };
    };

    const objectMetricMemoKey = (expected) =>
        objectMetricMemo.enabled && expected?.serial
            ? `${expected.serial}|${[...expected.replacements.values()].join('|')}`
            : null;

    const unservedReadSpecs = (packageStates) => {
        const specs = [];
        for (const provider of packageStates) {
            const plan = provider?.plan;
            if (!plan?.projectService || !Array.isArray(plan.valueChoices)) continue;
            const prefix = plan.package.admittedDigest.slice(0, 24);

            const ownPattern = new RegExp(`^ers0r${prefix}[0-9a-z]{4}$`);
            const claim = (capability, binding) => {
                const found = (plan.provides || []).filter(
                    (item) => item.capability === capability && item.binding === binding,
                );
                return found.length === 1 ? found[0] : null;
            };
            const pairs = new Map();
            for (const option of plan.valueChoices.flatMap((item) => item?.options || [])) {
                for (const [self, shared] of [
                    [option.selfCapability, option.sharedCapability],
                    [option.selfScaleCapability, option.sharedScaleCapability],
                ]) {
                    const own = self ? claim(self, 'object') : null;
                    const common = shared ? claim(shared, 'package') : null;
                    if (
                        !own ||
                        !common ||
                        pairs.has(self) ||
                        !ownPattern.test(String(own.entryId)) ||
                        Number.isInteger(own.index) !== Number.isInteger(common.index)
                    )
                        continue;
                    pairs.set(self, { shared, own, common });
                }
            }
            if (!pairs.size) continue;
            const sharedCapabilities = new Set([...pairs.values()].map((pair) => pair.shared));

            const readers = packageStates
                .filter((state) => state !== provider && state?.plan?.package?.admittedDigest)
                .map((state) => ({
                    prefix: state.plan.package.admittedDigest.slice(0, 24),
                    reversible: !(state.plan.uses || []).some((use) =>
                        sharedCapabilities.has(use.capability),
                    ),
                }));
            if (readers.length) specs.push({ prefix, pairs: [...pairs.values()], readers });
        }
        return specs;
    };

    const providerServesObject = (object, prefix) => {
        const message = `ers0m${prefix}`,
            ownState = `"ers0r${prefix}`;
        const text =
            typeof object?.script === 'string' ? object.script : JSON.stringify(objectScriptData(object));
        if (text.includes(ownState)) return true;
        if (!text.includes(message)) return false;
        return objectScriptData(object).some(
            (thread) =>
                Array.isArray(thread) &&
                thread[0]?.type === 'when_message_cast' &&
                String(thread[0].params?.[1] ?? '').startsWith(message) &&
                [`func_ers0g${prefix}`, `func_ers0${prefix}`].some((head) =>
                    String(thread[1]?.type ?? '').startsWith(head),
                ),
        );
    };

    const alignUnservedProviderReads = (project, packageStates) => {
        const Entry = globalThis.Entry;
        const listKeys = Entry?.block?.value_of_index_from_list?.paramsKeyMap;
        const variableKey = Entry?.block?.get_variable?.paramsKeyMap?.VARIABLE;
        const specs = unservedReadSpecs(packageStates);
        if (
            !specs.length ||
            !Array.isArray(project?.functions) ||
            !Array.isArray(project?.objects) ||
            !Number.isInteger(listKeys?.LIST) ||
            !Number.isInteger(listKeys?.INDEX) ||
            !Number.isInteger(variableKey)
        )
            return { project, changed: 0 };
        const resources = Array.isArray(project.variables) ? project.variables : [];
        const resourceIds = new Set(resources.map((item) => String(item?.id ?? '')));
        const objects = new Map(project.objects.map((object) => [String(object?.id ?? ''), object]));
        const address = (id, index) => (index === undefined ? String(id) : `${id}\u0000${index}`);
        let functions = project.functions;
        let changed = 0;
        for (const spec of specs) {
            const selfCells = new Map();
            const ownerCells = new Map();
            const ownPattern = new RegExp(`^ers0r${spec.prefix}[0-9a-f]{24}([0-9a-z]{4})$`);
            for (const item of resources) {
                const id = String(item?.id ?? ''),
                    owner = String(item?.object ?? '');
                const match = id.match(ownPattern);
                if (!match || !owner) continue;
                for (const pair of spec.pairs.filter((entry) => entry.own.entryId.endsWith(match[1]))) {
                    selfCells.set(address(id, pair.own.index), { pair, owner });
                    if (!ownerCells.has(owner)) ownerCells.set(owner, new Map());
                    ownerCells.get(owner).set(pair, id);
                }
            }
            const sharedCells = new Map(
                spec.pairs
                    .filter((pair) => resourceIds.has(String(pair.common.entryId)))
                    .map((pair) => [address(pair.common.entryId, pair.common.index), pair]),
            );
            if (!selfCells.size || !sharedCells.size) continue;
            const served = new Map();

            const isServed = (owner) => {
                if (served.has(owner)) return served.get(owner);
                const object = objects.get(owner);
                const result = !object || providerServesObject(object, spec.prefix);
                served.set(owner, result);
                return result;
            };

            if (![...objects.keys()].some((owner) => isServed(owner))) continue;
            const bundleReference = new RegExp(`ers0r${spec.prefix}[0-9a-f]{24}[0-9a-z]{4}`, 'g');
            const sharedIds = [
                ...new Set([...sharedCells.values()].map((pair) => String(pair.common.entryId))),
            ];
            for (const reader of spec.readers) {
                const tokenPattern = new RegExp(`^ers0r${reader.prefix}([0-9a-f]{24})[0-9a-z]{4}$`);
                const tokenOwners = new Map();
                for (const item of resources) {
                    const match = String(item?.id ?? '').match(tokenPattern);
                    if (!match || !item?.object) continue;
                    const owners = tokenOwners.get(match[1]) || new Set();
                    tokenOwners.set(match[1], owners.add(String(item.object)));
                }
                const boundFunction = new RegExp(`^ers0${reader.prefix}([0-9a-f]{24})[0-9a-z]{4}$`);
                functions.forEach((model, index) => {
                    const id = String(model?.id ?? '');
                    if (
                        typeof model?.content !== 'string' ||
                        !(id.startsWith(`ers0${reader.prefix}`) || id.startsWith(`ers0g${reader.prefix}`))
                    )
                        return;
                    const forward = (model.content.match(bundleReference) || []).some((list) =>
                        [...spec.pairs].some((pair) => {
                            const hit = selfCells.get(address(list, pair.own.index));
                            return hit && !isServed(hit.owner);
                        }),
                    );
                    const owners = tokenOwners.get(id.match(boundFunction)?.[1]);
                    const soleOwner = reader.reversible && owners?.size === 1 ? [...owners][0] : null;
                    const backward =
                        soleOwner &&
                        sharedIds.some((shared) => model.content.includes(shared)) &&
                        ownerCells.has(soleOwner) &&
                        isServed(soleOwner);
                    if (!forward && !backward) return;
                    const content = JSON.parse(model.content);
                    let edits = 0;
                    walkData(content, (node) => {
                        const list = node.type === 'value_of_index_from_list';
                        if (!list && node.type !== 'get_variable') return;
                        const indexBlock = list ? node.params?.[listKeys.INDEX] : null;
                        const literal =
                            list && ['text', 'number'].includes(indexBlock?.type)
                                ? Number(indexBlock.params?.[0])
                                : undefined;
                        if (list && !Number.isInteger(literal)) return;
                        const slot = list ? listKeys.LIST : variableKey;
                        const key = address(node.params?.[slot], literal);
                        const hit = selfCells.get(key);
                        let target = null;
                        if (hit && !isServed(hit.owner)) target = hit.pair.common;
                        const pair = !hit && soleOwner ? sharedCells.get(key) : null;
                        const own = pair && isServed(soleOwner) ? ownerCells.get(soleOwner)?.get(pair) : null;
                        if (own) target = { entryId: own, index: pair.own.index };
                        if (!target) return;
                        node.params[slot] = target.entryId;
                        if (list) indexBlock.params[0] = String(target.index);
                        edits += 1;
                    });
                    if (!edits) return;
                    if (functions === project.functions) functions = [...functions];
                    functions[index] = { ...model, content: JSON.stringify(content) };
                    changed += 1;
                });
            }
        }
        return { project: changed ? { ...project, functions } : project, changed };
    };

    const alignUnservedProviderReadsSafely = (project, packageStates) => {
        try {
            return alignUnservedProviderReads(project, packageStates);
        } catch (error) {
            return { project, changed: 0, failed: error?.message || 'ENTRY_UNSERVED_READ_ALIGN_FAILED' };
        }
    };
    const synchronizeObjectMetricProject = (project, packageStates) => {
        if (!Array.isArray(project?.objects) || !Array.isArray(project?.functions)) {
            throw new Error('ENTRY_OBJECT_METRIC_PROJECT_INVALID');
        }
        let functions = project.functions.map((model) => ({ ...model }));
        let functionMap = new Map(functions.map((model) => [String(model.id), model]));
        const receiver = { sceneCache: new Map() };
        let changed = 0;
        for (const packageState of packageStates) {
            if (!planUsesObjectMetrics(packageState.plan, receiver)) continue;
            const prefix = packageState.plan.package.admittedDigest.slice(0, 24);
            if (
                !functions.some(
                    (model) =>
                        String(model.id).startsWith(`ers0${prefix}`) ||
                        String(model.id).startsWith(`ers0g${prefix}`),
                )
            )
                continue;
            const nonce = crypto.randomUUID().replaceAll('-', '');
            const ownersByCohort = new Map();
            const objectExpectations = [];
            for (const object of project.objects) {
                const expected = objectMetricExpectation(packageState, object, project, nonce, receiver);
                if (!expected) continue;
                const aliases = projectAliases(packageState, expected.maps, object, functionMap);
                const info = { object, expected, aliases };
                objectExpectations.push(info);
                for (const alias of aliases.values()) {
                    const cohort = alias.id.slice(0, -4);
                    if (!ownersByCohort.has(cohort)) ownersByCohort.set(cohort, new Map());
                    const owners = ownersByCohort.get(cohort);
                    const previous = owners.get(alias.owner);
                    if (previous && String(previous.object.id) !== String(object.id)) {
                        throw new Error('ENTRY_OBJECT_METRIC_OWNER_AMBIGUOUS');
                    }
                    owners.set(alias.owner, info);
                }
            }
            for (const { expected, aliases } of objectExpectations) {
                const memoKey = objectMetricMemoKey(expected);
                for (const [suffix, model] of expected.models) {
                    if (aliases.has(model.id)) continue;
                    const actual = functionMap.get(model.id);
                    if (!actual) continue;
                    const verified = memoKey && objectMetricMemo.verified.get(model.id);
                    if (verified && verified.key === memoKey && verified.content === actual.content) continue;
                    const patched = patchObjectMetricModel(actual, model, expected.replacements);
                    if (!patched.seen || !patched.changed) {
                        if (memoKey)
                            objectMetricMemo.verified.set(model.id, {
                                key: memoKey,
                                content: actual.content,
                            });
                        continue;
                    }
                    functions[functions.findIndex((item) => String(item.id) === model.id)] = patched.model;
                    functionMap.set(model.id, patched.model);
                    changed += 1;
                }
            }
            for (const [cohort, observedOwners] of ownersByCohort) {
                const workers = functions.filter(
                    (model) =>
                        String(model.id).startsWith(cohort) && String(model.id).length === cohort.length + 4,
                );
                if (!workers.length) continue;
                const helpers = functions.filter((model) => String(model.id).startsWith(`${cohort}access`));
                const ownerCount = candidateStoredOwnerCount(workers, observedOwners.keys());

                const ownerKeys = [...observedOwners]
                    .sort((a, b) => a[0] - b[0])
                    .map(([owner, info]) => [
                        owner,
                        String(info.object.id),
                        objectMetricMemoKey(info.expected),
                    ]);
                const cohortKey = ownerKeys.every((item) => item[2])
                    ? JSON.stringify([ownerCount, ownerKeys])
                    : null;
                const members = [...workers, ...helpers];
                const rememberedCohort = cohortKey && objectMetricMemo.cohorts.get(cohort);
                if (
                    rememberedCohort &&
                    rememberedCohort.key === cohortKey &&
                    rememberedCohort.members.length === members.length &&
                    rememberedCohort.members.every(
                        ([id, content], index) =>
                            id === members[index].id && content === members[index].content,
                    )
                )
                    continue;
                const schemas = objectMetricSchemas(members);
                const expanded = [];
                const families = workers.map(() => []);
                let cohortChanged = false;
                for (let owner = 0; owner < ownerCount; owner += 1) {
                    const info = observedOwners.get(owner);
                    const targets = new Map(
                        workers.map((worker, index) => {
                            const expected = info?.expected.models.get(worker.id.slice(-4));
                            return [worker.id, expected?.id || `${cohort}metric${owner}f${index}`];
                        }),
                    );
                    helpers.forEach((helper, index) => {
                        targets.set(helper.id, `${cohort}metric${owner}h${index}`);
                    });
                    const selected = candidateSpecializeOwner(
                        [...workers, ...helpers],
                        owner,
                        targets,
                        schemas,
                    );
                    const restored = candidateRestoreAccessCalls(
                        selected.slice(0, workers.length),
                        selected.slice(workers.length),
                        schemas,
                    );
                    for (let index = 0; index < workers.length; index += 1) {
                        const model = restored[index];
                        if (info) {
                            const expected = info.expected.models.get(workers[index].id.slice(-4));
                            if (!expected) throw new Error('ENTRY_OBJECT_METRIC_FUNCTION_MISSING');
                            const patched = patchObjectMetricModel(
                                model,
                                expected,
                                info.expected.replacements,
                            );
                            restored[index] = patched.model;
                            cohortChanged ||= patched.changed;
                        }
                        families[index].push(restored[index].id);
                    }
                    expanded.push(...restored);
                }
                if (!cohortChanged) {
                    if (cohortKey) {
                        objectMetricMemo.cohorts.set(cohort, {
                            key: cohortKey,
                            members: members.map((model) => [model.id, model.content]),
                        });
                    }
                    continue;
                }
                const outlined = helpers.length
                    ? candidateInitialAccessOwners(
                          { functions: expanded, objects: [] },
                          families,
                          schemas,
                          workers.map((model) => model.id),
                      )
                    : candidateOutline({ functions: expanded, objects: [] }, families, schemas, {
                          workerIds: workers.map((model) => model.id),
                          allowSingleOwner: true,
                          dispatchWholeBody: true,
                          factorOwnerBodies: true,
                      });
                const nextModels = outlined.project.functions.map((model) => ({
                    ...model,
                    content: JSON.stringify(normalizeCandidateBlocks(JSON.parse(model.content))),
                }));
                const oldIds = new Set([...workers, ...helpers].map((model) => String(model.id)));
                const nextIds = new Set(nextModels.map((model) => String(model.id)));
                if (oldIds.size !== nextIds.size || [...oldIds].some((id) => !nextIds.has(id))) {
                    throw new Error('ENTRY_OBJECT_METRIC_FUNCTION_TOPOLOGY_CHANGED');
                }
                const insertion = Math.min(
                    ...functions.map((model, index) => (oldIds.has(String(model.id)) ? index : Infinity)),
                );
                functions = functions.filter((model) => !oldIds.has(String(model.id)));
                functions.splice(insertion, 0, ...nextModels);
                functionMap = new Map(functions.map((model) => [String(model.id), model]));
                changed += nextModels.length;
            }
        }
        return {
            project: changed ? { ...project, functions } : project,
            changed,
        };
    };

    const liveObjectMetricProject = (states) => {
        const Entry = globalThis.Entry;
        const prefixes = states.map((state) => state.plan.package.admittedDigest.slice(0, 24));
        const readBySync = (id) =>
            prefixes.some(
                (prefix) =>
                    id.startsWith(`ers0g${prefix}`) || (id.startsWith(`ers0${prefix}`) && id.length !== 32),
            );
        return {
            objects: (Entry.container?.getAllObjects?.() || []).map((object) => object.toJSON()),
            functions: Object.values(Entry.variableContainer?.functions_ || {})
                .filter((func) => readBySync(String(func.id)))
                .map(storedFunctionModel),
            variables: [
                ...(Entry.variableContainer?.variables_ || []),
                ...(Entry.variableContainer?.lists_ || []),
            ].map((item) => item.toJSON?.() || item),
        };
    };

    const withoutBlockIds = (value) => {
        if (Array.isArray(value)) return value.map(withoutBlockIds);
        if (!value || typeof value !== 'object') return value;
        const out = {};
        for (const [key, child] of Object.entries(value)) {
            if (key === 'id' && typeof value.type === 'string') continue;
            out[key] = withoutBlockIds(child);
        }
        return out;
    };
    const sameFunctionBehavior = (left, right) => {
        if (left.content === right.content) {
            const { content: leftBody, ...leftFields } = left;
            const { content: rightBody, ...rightFields } = right;
            return canonical(leftFields) === canonical(rightFields);
        }
        try {
            return (
                canonical({ ...left, content: withoutBlockIds(JSON.parse(left.content)) }) ===
                canonical({ ...right, content: withoutBlockIds(JSON.parse(right.content)) })
            );
        } catch {
            return false;
        }
    };
    const synchronizeLiveObjectMetrics = (packageStates) => {
        const Entry = globalThis.Entry;

        if (liveSavedForm()) return { status: 'UNCHANGED', changed: 0 };

        const storedIds = Object.keys(Entry.variableContainer?.functions_ || {});
        const materializedStates = packageStates.filter((packageState) => {
            if (!planUsesObjectMetrics(packageState.plan)) return false;
            const prefix = packageState.plan.package.admittedDigest.slice(0, 24);
            return storedIds.some((id) => id.startsWith(`ers0${prefix}`) || id.startsWith(`ers0g${prefix}`));
        });
        const readerPrefixes = new Set(
            unservedReadSpecs(packageStates).flatMap((spec) => spec.readers.map((reader) => reader.prefix)),
        );
        const readerStates = packageStates.filter((packageState) => {
            const prefix = packageState.plan.package.admittedDigest.slice(0, 24);
            return (
                readerPrefixes.has(prefix) &&
                storedIds.some((id) => id.startsWith(`ers0${prefix}`) || id.startsWith(`ers0g${prefix}`))
            );
        });
        if (!materializedStates.length && !readerStates.length) return { status: 'UNCHANGED', changed: 0 };
        const before = liveObjectMetricProject([...new Set([...materializedStates, ...readerStates])]);
        const synced = synchronizeObjectMetricProject(before, materializedStates);
        const aligned = alignUnservedProviderReadsSafely(synced.project, packageStates);
        const outcome = { project: aligned.project, changed: synced.changed + aligned.changed };
        const alignment = aligned.failed ? { alignment: aligned.failed } : {};
        if (!outcome.changed) return { status: 'UNCHANGED', changed: 0, ...alignment };
        const current = new Map(
            Object.values(Entry.variableContainer.functions_ || {}).map((func) => [String(func.id), func]),
        );
        const models = outcome.project.functions.filter((model) => {
            const func = current.get(String(model.id));
            return func && !sameFunctionBehavior(storedFunctionModel(func), model);
        });
        const history = Entry.stateManager.getUndoStack();
        const redo = Entry.stateManager.redoStack_.slice();
        const previous = models.map((model) => storedFunctionModel(current.get(String(model.id))));
        const load = (model) => {
            const func = current.get(String(model.id));
            func.content.load(JSON.parse(model.content));
            func.localVariables = jsonClone(model.localVariables);
            func.useLocalVariables = model.useLocalVariables;
            func.generateBlock();
        };
        try {
            batchFunctionUi(() => models.forEach(load));
            const after = Entry.stateManager.getUndoStack();
            if (
                after.length !== history.length ||
                history.some((state, index) => after[index] !== state) ||
                Entry.stateManager.redoStack_.length !== redo.length ||
                redo.some((state, index) => Entry.stateManager.redoStack_[index] !== state)
            ) {
                throw new Error('ENTRY_OBJECT_METRIC_HISTORY_CHANGED');
            }
            return {
                status: 'SYNCHRONIZED',
                changed: models.length,
                ids: models.map((model) => String(model.id)),
                aligned: aligned.changed,
                ...alignment,
            };
        } catch (error) {
            try {
                batchFunctionUi(() => previous.forEach(load));
            } catch {}
            throw error;
        }
    };

    const liveMetricStamp = (states) => {
        const Entry = globalThis.Entry;
        try {
            const container = Entry.variableContainer;

            const readByMetricSync = /^func_ers0g?[0-9a-f]{48}[0-9a-z]{4}$/;
            const pluginCalls = (script) => {
                const calls = new Set();
                walkData(script, (node) => {
                    if (typeof node.type === 'string' && readByMetricSync.test(node.type)) {
                        calls.add(JSON.stringify([node.type, node.params?.[0]?.params?.[0] ?? null]));
                    }
                });
                return [...calls].sort();
            };
            const functions = Object.entries(container?.functions_ || {});
            return JSON.stringify([
                states.map((state) => state.plan.package.admittedDigest),
                (Entry.container?.getAllObjects?.() || []).map((object) => [
                    String(object.id),
                    [...objectMetricsFor(object)],
                    pluginCalls(objectScriptData(object)),
                ]),
                [...(container?.variables_ || []), ...(container?.lists_ || [])]
                    .map((item) => [
                        String(item?.id_ ?? item?.id ?? ''),
                        String(item?.object_ ?? item?.object ?? ''),
                    ])
                    .filter(([id]) => id.startsWith('ers0r')),

                functions.map(([id, func]) => [
                    id,
                    id.startsWith('ers0') ? func?.content?.getThreads?.().length : 0,
                ]),
            ]);
        } catch {
            return null;
        }
    };

    const warmObjectMetricsOnce = () => {
        const Entry = globalThis.Entry;
        const controller = Entry?.engine?.fireEvent?.__entryRootObjectMetricController;
        const functions = Entry?.variableContainer?.functions_;
        if (
            !controller ||
            !functions ||
            controller.warmedFunctions === functions ||
            Entry.engine.state !== 'stop'
        )
            return;
        controller.warmedFunctions = functions;
        const stamp = liveMetricStamp(controller.states);
        try {
            controller.last = synchronizeLiveObjectMetrics(controller.states);
            controller.syncedStamp = stamp;
        } catch (error) {
            controller.syncedStamp = null;
            controller.last = { status: 'FAILED', code: error?.message || 'ENTRY_OBJECT_METRIC_SYNC_FAILED' };
        }
    };

    return {
        objectMetricSchemas,
        normalizeCandidateBlocks,
        objectMetricMemo,
        alignUnservedProviderReadsSafely,
        synchronizeObjectMetricProject,
        synchronizeLiveObjectMetrics,
        liveMetricStamp,
        warmObjectMetricsOnce,
    };
});
