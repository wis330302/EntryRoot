'use strict';

globalThis[Symbol.for('entryroot.block-data.editor/1')].define?.('sample-analysis', (bindings, link) => {
    const {
        JSON,
        jsonClone,
        instantiateObjectPlan,
        lowerPlan,
        bindingTokenInObject,
        bindingMaps,
        serviceGatesSample,
    } = bindings;
    let shortcutGuardIn;
    link((ports) => {
        ({ shortcutGuardIn } = ports);
    });

    const SHORTCUT_ID = 'ershc';
    const sampleShortcutRun = { swaps: [] };

    const shortcutFacts = new WeakMap();
    const conditionFacts = (plan, functionId) => {
        if (!shortcutFacts.has(plan)) shortcutFacts.set(plan, new Map());
        const memo = shortcutFacts.get(plan);
        if (memo.has(functionId)) return memo.get(functionId);
        const model = plan.functions.find((item) => item.id === functionId);
        const cells = new Map();
        const visit = (node, onBlock) => {
            if (Array.isArray(node)) {
                node.forEach((item) => visit(item, onBlock));
                return;
            }
            if (!node || typeof node !== 'object') return;
            if (node.kind === 'block') onBlock(node);
            for (const item of Object.values(node)) visit(item, onBlock);
        };
        const cellOf = (node) =>
            node.args?.LIST?.kind === 'state' && node.args?.INDEX?.kind === 'literal'
                ? `${node.args.LIST.state}#${node.args.INDEX.value}`
                : null;
        visit(model?.body?.[0]?.args, (node) => {
            const cell = node.type === 'value_of_index_from_list' ? cellOf(node) : null;
            if (cell) cells.set(cell, { state: node.args.LIST.state, index: Number(node.args.INDEX.value) });
        });
        const writers = new Set();
        for (const item of plan.functions) {
            if (item === model || item.binding !== 'object') continue;
            visit(item.body, (node) => {
                if (node.type === 'change_value_list_index' && cells.has(cellOf(node)))
                    writers.add(item.id.slice(-4));
            });
        }
        const initial = new Map(
            [...cells].map(([cell, { state, index }]) => {
                const anchor = plan.objectState.find((entry) => entry.id === state);
                return [
                    cell,
                    {
                        suffix: String(anchor?.entryId || '').slice(-4),
                        index,
                        value: String(anchor?.initial?.[index - 1]?.value ?? ''),
                    },
                ];
            }),
        );

        const direct = new Map();
        const literals = new Map();
        const callees = new Map();
        for (const item of plan.functions) {
            if (item === model) continue;
            const wrote = new Set();
            const values = new Map();
            const called = new Set();
            visit(item.body, (node) => {
                const cell = node.type === 'change_value_list_index' ? cellOf(node) : null;
                if (!cell || !cells.has(cell)) return;
                wrote.add(cell);
                const known = values.has(cell) ? values.get(cell) : new Set();
                values.set(
                    cell,
                    known && node.args?.DATA?.kind === 'literal'
                        ? known.add(String(node.args.DATA.value))
                        : null,
                );
            });
            literals.set(item.id, values);
            const calls = (node) => {
                if (Array.isArray(node)) {
                    node.forEach(calls);
                    return;
                }
                if (!node || typeof node !== 'object') return;
                if (node.kind === 'call' && typeof node.function === 'string') called.add(node.function);
                for (const value of Object.values(node)) calls(value);
            };
            calls(item.body);
            direct.set(item.id, wrote);
            callees.set(item.id, called);
        }

        const idOf = new Map();
        for (const item of plan.functions) {
            idOf.set(item.id, item.id);
            if (item.sourceId) idOf.set(item.sourceId, item.id);
        }
        const writersByCell = new Map([...cells.keys()].map((cell) => [cell, new Set()]));
        const valuesBySuffix = new Map();
        for (const id of direct.keys()) {
            const seen = new Set([id]);
            const stack = [id];
            const merged = new Map();
            while (stack.length) {
                const next = stack.pop();
                for (const cell of direct.get(next) || []) writersByCell.get(cell).add(id.slice(-4));
                for (const [cell, values] of literals.get(next) || []) {
                    const known = merged.has(cell) ? merged.get(cell) : new Set();
                    merged.set(cell, known && values ? new Set([...known, ...values]) : null);
                }
                for (const name of callees.get(next) || []) {
                    const callee = idOf.get(name) ?? name;
                    if (!seen.has(callee)) {
                        seen.add(callee);
                        stack.push(callee);
                    }
                }
            }
            valuesBySuffix.set(id.slice(-4), merged);
        }
        const facts = {
            writers,
            writersByCell,
            valuesBySuffix,
            initial,
            prefix: plan.package.admittedDigest.slice(0, 24),
        };
        memo.set(functionId, facts);
        return facts;
    };

    const sampleShortcutMayApply = (plan, threads, functionContent, cellValue) =>
        serviceGatesSample(plan.projectService) ||
        conditionMayApply(plan, plan.projectService?.sampleShortcut, threads, functionContent, cellValue);
    const sampleLeadMayApply = (plan, threads, functionContent, cellValue) =>
        serviceGatesSample(plan.projectService) &&
        conditionMayApply(
            plan,
            plan.projectService.sampleGate.leadFunction,
            threads,
            functionContent,
            cellValue,
        );
    const conditionMayApply = (plan, functionId, threads, functionContent, cellValue) => {
        const { writers, initial, prefix } = conditionFacts(plan, functionId);
        for (const { suffix, index, value } of initial.values()) {
            const listPattern = new RegExp(`^ers0r${prefix}[0-9a-f]{24}${suffix}$`);
            if (suffix && String(cellValue(listPattern, index) ?? value) !== value) return true;
        }
        const pattern = new RegExp(`^func_ers0g?${prefix}(?:[0-9a-f]{24})?([0-9a-z]{4})(?:o\\d+)?$`);
        const seen = new Set();
        const stack = [threads];
        while (stack.length) {
            const value = stack.pop();
            if (Array.isArray(value)) {
                stack.push(...value);
                continue;
            }
            if (!value || typeof value !== 'object') continue;
            if (typeof value.type === 'string' && value.type.startsWith('func_')) {
                const match = value.type.match(pattern);
                if (match && writers.has(match[1])) return true;
                const id = value.type.slice(5);
                if (!id.startsWith('ers0') && !seen.has(id)) {
                    seen.add(id);
                    stack.push(functionContent(id));
                }
            }
            for (const item of Object.values(value)) if (item && typeof item === 'object') stack.push(item);
        }
        return false;
    };

    const PACKAGE_CALL = /^func_ers0g?([0-9a-f]{24})(?:[0-9a-f]{24})?([0-9a-z]{4})(?:o\d+)?$/;
    const scriptReach = (threads, functionContent) => {
        const calls = new Set();
        const strings = new Set();
        const seen = new Set();
        const stack = [threads];
        while (stack.length) {
            const value = stack.pop();
            if (Array.isArray(value)) {
                stack.push(...(shortcutGuardIn(value) ? [value[0], ...value.slice(2)] : value));
                continue;
            }
            if (typeof value === 'string') {
                if (value.startsWith('ers0r')) strings.add(value);
                continue;
            }
            if (!value || typeof value !== 'object') continue;
            if (typeof value.type === 'string' && value.type.startsWith('func_')) {
                const match = value.type.match(PACKAGE_CALL);
                if (match) calls.add(`${match[1]}:${match[2]}`);
                const id = value.type.slice(5);
                if (!id.startsWith('ers0') && !seen.has(id)) {
                    seen.add(id);
                    stack.push(functionContent(id));
                }
            }
            for (const item of Object.values(value))
                if ((item && typeof item === 'object') || typeof item === 'string') stack.push(item);
        }
        return { calls, strings };
    };

    const shortcutConstantCells = (
        plan,
        threads,
        functionContent,
        cellValue,
        functionId = plan.projectService?.sampleShortcut,
        reach = scriptReach(threads, functionContent),
    ) => {
        const { writersByCell, valuesBySuffix, initial, prefix } = conditionFacts(plan, functionId);
        const { calls, strings } = reach;
        const constant = new Map();
        for (const [cell, { suffix, index, value }] of initial) {
            if (!suffix) continue;
            const listPattern = new RegExp(`^ers0r${prefix}[0-9a-f]{24}${suffix}$`);
            if ([...strings].some((item) => listPattern.test(item))) continue;
            const values = new Set([value, String(cellValue(listPattern, index) ?? value)]);
            const written = [...(writersByCell.get(cell) || [])]
                .filter((writer) => calls.has(`${prefix}:${writer}`))
                .map((writer) => valuesBySuffix.get(writer)?.get(cell));
            if (written.some((item) => !item)) continue;
            for (const item of written) for (const next of item) values.add(next);
            constant.set(cell, values);
        }
        return constant;
    };

    const lightReaders = new WeakMap();
    const lightReaderFacts = (plan) => {
        if (lightReaders.has(plan)) return lightReaders.get(plan);
        const service = plan.projectService;
        const light = service?.sampleShortcutLight;
        const cells = new Set();
        for (const capability of light?.unread || []) {
            const provided = (plan.provides || []).find(
                (item) => item.capability === capability && item.binding === 'object',
            );
            const anchor =
                provided && (plan.objectState || []).find((item) => item.entryId === provided.entryId);
            if (!anchor || !Number.isInteger(provided.index)) {
                lightReaders.set(plan, null);
                return null;
            }
            cells.add(`${anchor.id}#${provided.index}`);
        }
        if (!cells.size || !plan.functions.some((item) => item.id === light.function)) {
            lightReaders.set(plan, null);
            return null;
        }
        const machinery = new Set([
            service.sampleFunction,
            service.sampleShortcut,
            light.function,
            service.sampleGate?.leadFunction,
        ]);
        const idOf = new Map();
        for (const item of plan.functions) {
            idOf.set(item.id, item.id);
            if (item.sourceId) idOf.set(item.sourceId, item.id);
        }
        const reads = new Map();
        const callees = new Map();
        for (const item of plan.functions) {
            let read = false;
            const called = new Set();
            const walk = (node) => {
                if (Array.isArray(node)) {
                    node.forEach(walk);
                    return;
                }
                if (!node || typeof node !== 'object') return;
                if (node.kind === 'call' && typeof node.function === 'string')
                    called.add(idOf.get(node.function) ?? node.function);
                if (
                    node.type === 'value_of_index_from_list' &&
                    node.args?.LIST?.kind === 'state' &&
                    node.args?.INDEX?.kind === 'literal' &&
                    cells.has(`${node.args.LIST.state}#${node.args.INDEX.value}`)
                )
                    read = true;
                for (const value of Object.values(node)) walk(value);
            };
            walk([item.body, item.result]);
            reads.set(item.id, read);
            callees.set(item.id, called);
        }
        const readers = new Set();
        for (const item of plan.functions) {
            if (machinery.has(item.id)) continue;
            const seen = new Set([item.id]);
            const stack = [item.id];
            while (stack.length) {
                const next = stack.pop();
                if (reads.get(next)) {
                    readers.add(item.id.slice(-4));
                    break;
                }
                for (const callee of callees.get(next) || [])
                    if (!seen.has(callee)) {
                        seen.add(callee);
                        stack.push(callee);
                    }
            }
        }
        const facts = {
            light: light.function,
            unread: new Set(light.unread),
            readers,
            prefix: plan.package.admittedDigest.slice(0, 24),
        };
        lightReaders.set(plan, facts);
        return facts;
    };

    const worldChoiceOnSelf = (threads, objectId, functionContent = () => null) => {
        const stack = [threads];
        const seen = new Set();
        while (stack.length) {
            const value = stack.pop();
            if (Array.isArray(value)) {
                stack.push(...value);
                continue;
            }
            if (!value || typeof value !== 'object') continue;
            if (typeof value.type === 'string' && value.type.startsWith('func_')) {
                const id = value.type.slice(5);
                if (!id.startsWith('ers0') && !seen.has(id)) {
                    seen.add(id);
                    stack.push(functionContent(id));
                }
            }
            const params = Array.isArray(value.params) ? value.params : [];
            if (
                String(value.type || '').startsWith('entryroot_flow_') &&
                params.some((item) => typeof item === 'string' && item !== 'default')
            )
                return true;
            if (
                params.some((item) => typeof item === 'string' && item.startsWith('entryroot_world_')) &&
                params.some((item) => item === 'self' || (objectId && String(item) === String(objectId)))
            )
                return true;
            for (const item of Object.values(value)) if (item && typeof item === 'object') stack.push(item);
        }
        return false;
    };

    const LIST_WRITE_TYPES = new Set([
        'add_value_to_list',
        'remove_value_from_list',
        'insert_value_to_list',
        'change_value_list_index',
    ]);
    const ownStateWritten = (prefix, threads, functionContent) => {
        const head = `ers0r${prefix}`;
        const seen = new Set();
        const stack = [threads];
        while (stack.length) {
            const value = stack.pop();
            if (Array.isArray(value)) {
                stack.push(...(shortcutGuardIn(value) ? [value[0], ...value.slice(2)] : value));
                continue;
            }
            if (!value || typeof value !== 'object') continue;
            if (
                LIST_WRITE_TYPES.has(value.type) &&
                Array.isArray(value.params) &&
                value.params.some((item) => typeof item === 'string' && item.startsWith(head))
            )
                return true;
            if (typeof value.type === 'string' && value.type.startsWith('func_')) {
                const id = value.type.slice(5);
                if (!id.startsWith('ers0') && !seen.has(id)) {
                    seen.add(id);
                    stack.push(functionContent(id));
                }
            }
            for (const item of Object.values(value)) if (item && typeof item === 'object') stack.push(item);
        }
        return false;
    };

    const lightShortcutVerdict = (plan, packageStates, objectId, threads, functionContent, reach = null) => {
        const facts = lightReaderFacts(plan);
        if (!facts) return { light: false, reasons: ['NO_LIGHT_SHORTCUT'] };
        const reasons = [];
        const { calls, strings } = reach || scriptReach(threads, functionContent);
        if ([...strings].some((item) => item.startsWith(`ers0r${facts.prefix}`)))
            reasons.push('OWN_STATE_REFERENCED');
        if (worldChoiceOnSelf(threads, objectId, functionContent)) reasons.push('WORLD_CHOICE_ON_SELF');
        for (const suffix of facts.readers)
            if (calls.has(`${facts.prefix}:${suffix}`)) reasons.push(`READER_CALLED:${suffix}`);
        for (const state of packageStates?.values?.() || []) {
            const other = state?.plan;
            const prefix = String(other?.package?.admittedDigest || '').slice(0, 24);
            if (
                !other ||
                prefix === facts.prefix ||
                !(other.uses || []).some((use) => facts.unread.has(use.capability))
            )
                continue;
            if ([...calls].some((call) => call.startsWith(`${prefix}:`)))
                reasons.push(`IMPORTER_CALLED:${prefix}`);
        }
        return { light: reasons.length === 0, reasons };
    };

    const entryCompare = (left, operator, right) => {
        const number = (item) =>
            typeof item === 'string' && item.length && !Number.isNaN(Number(item)) ? Number(item) : item;
        const [a, b] = [number(left), number(right)];
        switch (operator) {
            case 'EQUAL':
                return a === b;
            case 'NOT_EQUAL':
                return a != b;
            case 'GREATER':
                return a > b;
            case 'LESS':
                return a < b;
            case 'GREATER_OR_EQUAL':
                return a >= b;
            case 'LESS_OR_EQUAL':
                return a <= b;
            default:
                return undefined;
        }
    };
    const foldConstantBranches = (body, constant) => {
        const cellOf = (node) =>
            node?.type === 'value_of_index_from_list' &&
            node.args?.LIST?.kind === 'state' &&
            node.args?.INDEX?.kind === 'literal'
                ? `${node.args.LIST.state}#${node.args.INDEX.value}`
                : null;
        const split = (condition, previous) => {
            if (condition?.type !== 'boolean_basic_operator') return null;
            const cell = cellOf(condition.args?.LEFTHAND);
            const right = condition.args?.RIGHTHAND;
            const operator = condition.args?.OPERATOR;
            if (!cell || !constant.has(cell) || right?.kind !== 'literal' || operator?.kind !== 'choice')
                return null;
            const values = previous?.cell === cell ? previous.values : constant.get(cell);
            const yes = [],
                no = [];
            for (const value of values) {
                const answer = entryCompare(value, operator.value, String(right.value));
                if (answer === undefined) return null;
                (answer ? yes : no).push(value);
            }
            const exact = (x) => Number.isSafeInteger(Number(x)) && String(Number(x)) === String(x);
            const refine =
                (operator.value === 'EQUAL' || operator.value === 'NOT_EQUAL') &&
                exact(right.value) &&
                yes.every(exact) &&
                no.every(exact);
            return { cell, yes, no, refine };
        };
        const fold = (list, previous) =>
            list.flatMap((node, index) => {
                if (node?.kind !== 'block') return [node];
                const branches = node.branches || {};

                const known =
                    (node.type === '_if' || node.type === 'if_else') &&
                    split(node.args?.BOOL, index === 0 ? previous : null);
                const branch = (key, items = branches[key] || []) => {
                    const values = key === 'STACK_ELSE' ? known?.no : known?.yes;
                    return fold(items, known?.refine && values?.length ? { cell: known.cell, values } : null);
                };
                if (known) {
                    if (!known.no.length && known.yes.length)
                        return branch(node.type === '_if' ? 'STACK' : 'STACK_IF');
                    if (!known.yes.length && known.no.length)
                        return node.type === '_if' ? [] : branch('STACK_ELSE');
                }
                return [
                    {
                        ...node,
                        branches: Object.fromEntries(
                            Object.entries(branches).map(([key, items]) => [key, branch(key, items)]),
                        ),
                    },
                ];
            });
        return fold(body);
    };
    const sampleShortcutGuard = (packageState, object, constant = new Map(), light = false) => {
        const plan = packageState.plan;
        const shortcut = light
            ? plan.projectService?.sampleShortcutLight?.function
            : plan.projectService?.sampleShortcut;
        const model = shortcut && plan.functions.find((item) => item.id === shortcut);
        if (!model) return null;
        const token = bindingTokenInObject(plan, object);
        if (!token) return null;
        const maps = bindingMaps(plan, token, object);
        const folded = constant.size ? foldConstantBranches(model.body, constant) : model.body;

        const rootKept =
            folded.length === 1 &&
            folded[0]?.type === '_if' &&
            model.body[0]?.type === '_if' &&
            JSON.stringify(folded[0].args) === JSON.stringify(model.body[0].args);
        const usable =
            rootKept || (folded.length === 1 && folded[0]?.type === 'if_else') ? folded : model.body;
        const bound = instantiateObjectPlan({ ...plan, functions: [{ ...model, body: usable }] }, maps);
        const [lowered] = lowerPlan(bound, packageState.contracts, String(object.id), () => true);
        const root = JSON.parse(lowered?.model?.content || 'null')?.[0]?.[0];
        const body = root?.type === 'function_create' ? root.statements?.[0] : null;
        const stacks = body?.[0]?.type === 'if_else' ? [0, 1] : [0];
        if (
            !Array.isArray(body) ||
            body.length !== 1 ||
            !['_if', 'if_else'].includes(body[0]?.type) ||
            stacks.some((at) => !Array.isArray(body[0].statements?.[at]))
        )
            return null;
        const stopSchema = globalThis.Entry?.block?.stop_object;
        const targetAt = stopSchema?.paramsKeyMap?.TARGET;
        if (!Number.isInteger(targetAt)) return null;
        const stopParams = (stopSchema.params || []).map((item, index) =>
            jsonClone(stopSchema.def?.params?.[index] ?? item?.value ?? null),
        );
        stopParams[targetAt] = 'thisThread';
        let serial = 0;
        const renumber = (value) => {
            if (Array.isArray(value)) return value.map(renumber);
            if (!value || typeof value !== 'object') return value;
            const copy = Object.fromEntries(
                Object.entries(value).map(([key, item]) => [key, renumber(item)]),
            );
            if (typeof copy.type === 'string')
                copy.id = `${SHORTCUT_ID}${object.id}_${(serial++).toString(36)}`;
            return copy;
        };
        const guard = renumber(body[0]);
        for (const at of stacks)
            guard.statements[at].push(renumber({ type: 'stop_object', params: stopParams, statements: [] }));
        return guard;
    };

    const shortcutGuardFor = (packageState, packageStates, object, threads, contentOf, cellOf) => {
        const plan = packageState.plan;
        const reach = scriptReach(threads, contentOf);
        const verdict = lightShortcutVerdict(plan, packageStates, object.id, threads, contentOf, reach);
        if (ownStateWritten(plan.package.admittedDigest.slice(0, 24), threads, contentOf)) {
            return {
                guard: null,
                degradable: false,
                verdict: { light: false, reasons: [...verdict.reasons, 'OWN_STATE_WRITTEN'] },
            };
        }
        for (const light of verdict.light ? [true, false] : [false]) {
            const functionId = light
                ? plan.projectService.sampleShortcutLight.function
                : plan.projectService.sampleShortcut;
            const constant = shortcutConstantCells(plan, threads, contentOf, cellOf, functionId, reach);
            let guard = null;
            try {
                guard = sampleShortcutGuard(packageState, object, constant, light);
            } catch {
                guard = null;
            }
            if (guard)
                return {
                    guard,
                    degradable: light || constant.size > 0,
                    verdict: light ? verdict : { light: false, reasons: verdict.reasons },
                };
        }
        return { guard: null, degradable: false, verdict };
    };

    return {
        SHORTCUT_ID,
        sampleShortcutRun,
        sampleShortcutMayApply,
        sampleLeadMayApply,
        ownStateWritten,
        sampleShortcutGuard,
        shortcutGuardFor,
    };
});
