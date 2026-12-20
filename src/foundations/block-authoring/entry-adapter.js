'use strict';

(() => {
    const ORIGIN = 'https://playentry.org';
    let channel = null,
        configurations = [],
        baseline = '',
        graphBaseline = '',
        revision = 0,
        installed = false;
    let gesture = { at: -Infinity, reason: 'edit' };
    let historyNotification = false;
    let pendingPointerChange = false;
    const activePointers = new Set();
    const events = new Map();

    const readableFields = new Set([
        'number',
        'text',
        'True',
        'False',
        'get_variable',
        'calc_basic',
        'calc_operation',
        'boolean_basic_operator',
    ]);
    function readSampleField(field, entity, register, sample, budget, depth = 0) {
        const Entry = globalThis.Entry;
        if (++budget.nodes > 32768) throw new Error('BLOCK_AUTHORING_FIELD_WORK_LIMIT');
        const scope = new Entry.Scope(field instanceof Entry.Block ? field : sample.call, {
            entity,
            register,
        });
        if (!(field instanceof Entry.Block)) return scope.filterReservedKeywords(field);
        const schema = field.getSchema();
        const parameter =
            /^(string|boolean)Param_/.test(field.type) &&
            register?.paramMap &&
            Object.hasOwn(register.paramMap, field.type);
        if (
            depth > 64 ||
            !(readableFields.has(field.type) || parameter) ||
            (field.type === 'calc_operation' && field.params[schema.paramsKeyMap.VALUE] === 'factorial')
        ) {
            throw new Error('BLOCK_AUTHORING_FIELD_UNSUPPORTED');
        }

        if (
            field.type === 'get_variable' &&
            field.params[schema.paramsKeyMap.VARIABLE] === sample.variableId
        ) {
            return sample.value;
        }
        scope.values = field.params.map((child) =>
            readSampleField(child, entity, register, sample, budget, depth + 1),
        );
        const value = schema.func.call(scope, entity, scope);
        if (
            !['string', 'boolean', 'number'].includes(typeof value) ||
            (typeof value === 'number' && !Number.isFinite(value))
        ) {
            throw new Error('BLOCK_AUTHORING_FIELD_UNSUPPORTED');
        }
        return value;
    }
    function readInputs(block, entity, register, indices, sample, budget) {
        const Entry = globalThis.Entry;
        if (!block) return [];
        const supported = (field, depth = 0) => {
            if (!(field instanceof Entry.Block)) return true;
            const parameter =
                /^(string|boolean)Param_/.test(field.type) &&
                register?.paramMap &&
                Object.hasOwn(register.paramMap, field.type);
            if (
                depth > 64 ||
                !(readableFields.has(field.type) || parameter) ||
                (field.type === 'calc_operation' &&
                    field.params[field.getSchema().paramsKeyMap.VALUE] === 'factorial')
            )
                return false;
            return field.params.every((child) => supported(child, depth + 1));
        };
        const scope = new Entry.Scope(block, { entity, register });

        return (block.getSchema().params || []).flatMap((param, index) => {
            if (param.type !== 'Block' || (indices && !indices.has(index))) return [];
            if (!supported(block.params[index])) return [{ index, status: 'unsupported' }];
            try {
                const value = sample
                    ? readSampleField(block.params[index], entity, register, sample, budget)
                    : scope.getParam(index);
                if (
                    !['string', 'boolean', 'number'].includes(typeof value) ||
                    (typeof value === 'number' && !Number.isFinite(value))
                ) {
                    return [{ index, status: 'unsupported' }];
                }
                const input = { index, status: 'value', value };
                const key = Object.keys(block.getSchema().paramsKeyMap || {}).find(
                    (key) => block.getSchema().paramsKeyMap[key] === index,
                );
                if (param.accept === 'boolean') {
                    input.booleanValue = Boolean(
                        Entry.Scope.prototype.getBooleanValue.call({ getValue: () => value }, key),
                    );
                }
                return [input];
            } catch (error) {
                if (error.message === 'BLOCK_AUTHORING_FIELD_WORK_LIMIT') throw error;
                return [{ index, status: 'unresolved' }];
            }
        });
    }
    function functionParameters(block, entity, inputs) {
        const Entry = globalThis.Entry;
        const parameters = [];
        for (let index = 0; index < block.params.length; index++) {
            const input = inputs.find((input) => input.index === index);
            if (block.params[index] instanceof Entry.Block && input?.status !== 'value') {
                return null;
            }
            parameters[index] = input ? input.value : new Entry.Scope(block, { entity }).getParam(index);
        }
        return parameters;
    }
    function readFunction(block, entity, inputs) {
        const Entry = globalThis.Entry;
        const func = block && Entry.variableContainer?.functions_?.[block.type.slice(5)];
        if (!func?.content?.stringify || !func.content.getBlockList) return null;
        const parameters = functionParameters(block, entity, inputs);
        if (!parameters) return { id: func.id, status: 'unresolved' };
        const register = { params: parameters, paramMap: func.paramMap };
        const blocks = func.content.getBlockList(false);
        const schemas = Object.fromEntries(
            [...new Set(blocks.map((block) => block.type))].map((type) => {
                const schema = Entry.block[type];
                return [
                    type,
                    {
                        paramsKeyMap: schema.paramsKeyMap || {},
                        statementsKeyMap: schema.statementsKeyMap || {},
                    },
                ];
            }),
        );
        return {
            id: func.id,
            status: 'value',
            blocks: JSON.parse(func.content.stringify()),
            schemas,
            fields: blocks.map((block) => ({
                blockId: block.id,
                inputs: readInputs(block, entity, register),
            })),
        };
    }
    for (const type of ['pointerdown', 'pointerup', 'pointercancel', 'input', 'change', 'keydown']) {
        window.addEventListener(
            type,
            (event) => {
                if (!event.isTrusted) return;
                if (event.type === 'pointerdown') activePointers.add(event.pointerId);
                if (event.type === 'pointerup' || event.type === 'pointercancel')
                    activePointers.delete(event.pointerId);
                gesture = {
                    at: performance.now(),
                    reason:
                        event.type === 'keydown' &&
                        (event.ctrlKey || event.metaKey) &&
                        /^(z|y)$/i.test(event.key)
                            ? 'history'
                            : 'edit',
                };

                if (!activePointers.size && pendingPointerChange) {
                    pendingPointerChange = false;
                    changed();
                }
            },
            true,
        );
    }
    window.addEventListener('blur', () => {
        activePointers.clear();
        pendingPointerChange = false;
        gesture = { at: -Infinity, reason: 'edit' };
    });
    function current() {
        const Entry = globalThis.Entry;
        if (!Entry?.engine?.isState?.('stop') || Entry.Func?.isEdit) return null;
        const object = Entry.playground?.object;
        const picture = object?.selectedPicture;
        if (!object?.script?.stringify || !picture) return null;
        const input = {
            objectId: object.id,
            sceneId: object.scene.id,
            pictureId: picture.id,
            script: object.script.stringify(),
            pictureKey: [picture.fileurl, picture.thumbUrl],
            picture: {
                id: picture.id,
                name: picture.name,
                imageType: picture.imageType,
                dimension: picture.dimension,
            },
        };
        input.boundCalls = configurations.map((config) => ({
            coordinate: config.coordinate,
            sourceDigest: config.sourceDigest,
            calls: callsFor(input, config, object),
        }));
        return input;
    }
    function sourceFingerprint(value, isInput = false) {
        if (Array.isArray(value)) return value.map((child) => sourceFingerprint(child, isInput));
        if (!value || typeof value !== 'object') return value;
        const block =
            typeof value.id === 'string' &&
            typeof value.type === 'string' &&
            Array.isArray(value.params) &&
            Array.isArray(value.statements);

        return Object.fromEntries(
            Object.entries(value)
                .filter(([key]) => !(block && isInput && (key === 'x' || key === 'y')))
                .map(([key, child]) => [key, sourceFingerprint(child, block && key === 'params')]),
        );
    }
    function graphParts(input) {
        return [
            input.objectId,
            input.sceneId,
            input.pictureId,
            sourceFingerprint(JSON.parse(input.script)),
            sourceFingerprint(input.boundCalls),
        ];
    }
    function signature(input) {
        return input ? JSON.stringify([...graphParts(input), input.pictureKey]) : '';
    }
    const graphSignature = (input) => (input ? JSON.stringify(graphParts(input)) : '');
    function matches(id, functionId) {
        return (
            id === functionId ||
            (functionId.length === 32 &&
                id.length === 56 &&
                id.slice(0, 28) === functionId.slice(0, 28) &&
                id.slice(52) === functionId.slice(28) &&
                /^[0-9a-f]{24}$/.test(id.slice(28, 52)))
        );
    }
    function callsFor(input, config, object) {
        const calls = [];
        const visit = (value) => {
            if (!value || typeof value !== 'object') return;
            if (typeof value.type === 'string' && value.type.startsWith('func_')) {
                const binding = config.bindings.find((item) => matches(value.type.slice(5), item.functionId));
                if (binding) {
                    const block = object.script.findById(value.id);
                    const inputs = readInputs(block, object.entity);
                    const schemas = {};
                    const readSchema = (field) => {
                        if (!(field instanceof globalThis.Entry.Block)) return;
                        schemas[field.type] = { paramsKeyMap: field.getSchema().paramsKeyMap || {} };
                        field.params.forEach(readSchema);
                    };
                    block.params.forEach(readSchema);
                    calls.push({
                        source: binding.source,
                        block: value,
                        inputs,
                        inputSchemas: schemas,
                        definition: readFunction(block, object.entity, inputs),
                    });
                }
            }
            for (const child of Object.values(value)) {
                if (Array.isArray(child)) child.forEach(visit);
                else if (child && typeof child === 'object') visit(child);
            }
        };
        visit(JSON.parse(input.script));
        return calls;
    }
    function changed() {
        if (globalThis.Entry?.stateManager?.isRestoring?.()) historyNotification = true;
        const ticket = ++revision;
        queueMicrotask(() => {
            if (ticket !== revision) return;

            if (globalThis.Entry?.Func?.isEdit) {
                events.clear();
                return;
            }
            if (activePointers.size) {
                pendingPointerChange = true;
                return;
            }
            const reason = historyNotification ? 'history' : gesture.reason;
            historyNotification = false;

            if (!configurations.length) return;

            const input = current(),
                parts = input ? graphParts(input) : null;
            const value = parts ? JSON.stringify([...parts, input.pictureKey]) : '',
                old = baseline;
            const graph = parts ? JSON.stringify(parts) : '',
                oldGraph = graphBaseline;
            baseline = value;
            graphBaseline = graph;
            if (value !== old) events.clear();

            if (!input || !channel || !value || graph === oldGraph || performance.now() - gesture.at > 1500)
                return;
            for (const config of configurations) {
                const calls =
                    input.boundCalls.find(
                        (item) =>
                            item.coordinate === config.coordinate &&
                            item.sourceDigest === config.sourceDigest,
                    )?.calls || [];
                if (!calls.length) continue;
                const eventId = crypto.randomUUID();
                const context = {
                    objectId: input.objectId,
                    sceneId: input.sceneId,
                    pictureId: input.pictureId,
                };
                events.set(eventId, {
                    signature: value,
                    context,
                    coordinate: config.coordinate,
                    sourceDigest: config.sourceDigest,
                    at: performance.now(),
                });
                window.postMessage(
                    {
                        kind: 'entryroot.block-authoring.changed',
                        channel,
                        eventId,
                        coordinate: config.coordinate,
                        sourceDigest: config.sourceDigest,
                        input: {
                            objectId: input.objectId,
                            sceneId: input.sceneId,
                            pictureId: input.pictureId,
                            script: input.script,
                            picture: input.picture,
                            calls,
                            reason,
                        },
                        context,
                    },
                    ORIGIN,
                );
            }
        });
    }
    function readFunctionFields(record, input, request) {
        if (
            !request ||
            Array.isArray(request) ||
            Object.keys(request).sort().join(',') !== 'callId,fields,parameterIndex,values' ||
            typeof request.callId !== 'string' ||
            !Number.isInteger(request.parameterIndex) ||
            !Array.isArray(request.values) ||
            !request.values.length ||
            request.values.length > 64 ||
            request.values.some(
                (value) =>
                    !['string', 'boolean', 'number'].includes(typeof value) ||
                    (typeof value === 'number' && !Number.isFinite(value)) ||
                    (typeof value === 'string' && value.length > 1024),
            ) ||
            !Array.isArray(request.fields) ||
            !request.fields.length ||
            request.fields.length > 32
        ) {
            throw new Error('BLOCK_AUTHORING_FIELD_REQUEST_INVALID');
        }
        const bound = input.boundCalls.find(
            (item) => item.coordinate === record.coordinate && item.sourceDigest === record.sourceDigest,
        );
        const call = bound?.calls.find((item) => item.block.id === request.callId);
        const Entry = globalThis.Entry,
            object = Entry.playground.object;
        const block = call && object.script.findById(request.callId);
        const func = block && Entry.variableContainer.functions_[block.type.slice(5)];
        if (!func || block.getSchema().params?.[request.parameterIndex]?.type !== 'Block') {
            throw new Error('BLOCK_AUTHORING_FIELD_CALL_INVALID');
        }
        const blocks = func.content.getBlockList(false);
        if (blocks.length > 512) throw new Error('BLOCK_AUTHORING_FIELD_WORK_LIMIT');
        const parameters = functionParameters(block, object.entity, call.inputs);
        if (!parameters) throw new Error('BLOCK_AUTHORING_FIELD_CALL_UNRESOLVED');
        const fields = request.fields.map((field) => {
            const target = field && blocks.find((block) => block.id === field.blockId);
            if (
                !field ||
                Object.keys(field).sort().join(',') !== 'blockId,index' ||
                !Number.isInteger(field.index) ||
                target?.getSchema().params?.[field.index]?.type !== 'Block'
            ) {
                throw new Error('BLOCK_AUTHORING_FIELD_TARGET_INVALID');
            }
            return { field, target };
        });

        const samples = request.values.map((value) => {
            const params = [...parameters];
            params[request.parameterIndex] = value;
            const register = { params, paramMap: func.paramMap };
            return {
                parameter: value,
                fields: fields.map(({ field, target }) => ({
                    blockId: field.blockId,
                    ...readInputs(target, object.entity, register, new Set([field.index]))[0],
                })),
            };
        });
        const result = { functionId: func.id, samples };
        if (new TextEncoder().encode(JSON.stringify(result)).byteLength > 262144) {
            throw new Error('BLOCK_AUTHORING_FIELD_RESULT_LIMIT');
        }
        return result;
    }
    function readCallFields(record, input, request) {
        if (
            !request ||
            Array.isArray(request) ||
            Object.keys(request).sort().join(',') !== 'callId,indices,values,variableId' ||
            typeof request.callId !== 'string' ||
            typeof request.variableId !== 'string' ||
            !request.variableId ||
            request.variableId.length > 1024 ||
            !Array.isArray(request.values) ||
            !request.values.length ||
            request.values.length > 64 ||
            request.values.some((value) => !Number.isFinite(value)) ||
            !Array.isArray(request.indices) ||
            !request.indices.length ||
            request.indices.length > 32 ||
            request.indices.some((index) => !Number.isInteger(index) || index < 0) ||
            new Set(request.indices).size !== request.indices.length
        ) {
            throw new Error('BLOCK_AUTHORING_FIELD_REQUEST_INVALID');
        }
        const bound = input.boundCalls.find(
            (item) => item.coordinate === record.coordinate && item.sourceDigest === record.sourceDigest,
        );
        const call = bound?.calls.find((item) => item.block.id === request.callId);
        const Entry = globalThis.Entry,
            object = Entry.playground.object;
        const block = call && object.script.findById(request.callId);
        if (!block || request.indices.some((index) => block.getSchema().params?.[index]?.type !== 'Block')) {
            throw new Error('BLOCK_AUTHORING_FIELD_CALL_INVALID');
        }
        if (!Entry.variableContainer.getVariable(request.variableId, object.entity)) {
            throw new Error('BLOCK_AUTHORING_FIELD_VARIABLE_INVALID');
        }
        const indices = new Set(request.indices),
            budget = { nodes: 0 };
        const result = {
            callId: block.id,
            variableId: request.variableId,
            samples: request.values.map((value) => ({
                variable: value,
                fields: readInputs(
                    block,
                    object.entity,
                    null,
                    indices,
                    { variableId: request.variableId, value, call: block },
                    budget,
                ),
            })),
        };
        if (new TextEncoder().encode(JSON.stringify(result)).byteLength > 262144) {
            throw new Error('BLOCK_AUTHORING_FIELD_RESULT_LIMIT');
        }
        return result;
    }
    window.addEventListener('message', (event) => {
        const data = event.data;
        if (event.source !== window || event.origin !== ORIGIN || !data) return;
        if (data.kind === 'entryroot.block-authoring.bind' && typeof data.channel === 'string') {
            if (channel && channel !== data.channel) return;
            channel = data.channel;
            return;
        }
        if (!channel || data.channel !== channel) return;
        if (data.kind === 'entryroot.block-authoring.configure' && Array.isArray(data.active)) {
            configurations = data.active;
            events.clear();
            const input = current();
            baseline = signature(input);
            graphBaseline = graphSignature(input);
        }
        if (data.kind === 'entryroot.block-authoring.validate' && typeof data.requestId === 'string') {
            const record = events.get(data.eventId),
                input = current();
            const valid = Boolean(
                record &&
                input &&
                performance.now() - record.at < 30000 &&
                record.signature === signature(input),
            );
            window.postMessage(
                { kind: 'entryroot.block-authoring.validation', channel, requestId: data.requestId, valid },
                ORIGIN,
            );
        }
        if (
            ['entryroot.block-authoring.read-fields', 'entryroot.block-authoring.read-call-fields'].includes(
                data.kind,
            ) &&
            typeof data.requestId === 'string'
        ) {
            try {
                const record = events.get(data.eventId),
                    input = current();
                if (
                    !record ||
                    !input ||
                    performance.now() - record.at >= 30000 ||
                    record.signature !== signature(input)
                )
                    throw new Error('BLOCK_AUTHORING_CHANGE_STALE');
                const result =
                    data.kind === 'entryroot.block-authoring.read-call-fields'
                        ? readCallFields(record, input, data.request)
                        : readFunctionFields(record, input, data.request);
                if (record.signature !== signature(current()))
                    throw new Error('BLOCK_AUTHORING_CHANGE_STALE');
                window.postMessage(
                    {
                        kind: 'entryroot.block-authoring.fields',
                        channel,
                        requestId: data.requestId,
                        ok: true,
                        result,
                    },
                    ORIGIN,
                );
            } catch (error) {
                window.postMessage(
                    {
                        kind: 'entryroot.block-authoring.fields',
                        channel,
                        requestId: data.requestId,
                        ok: false,
                        code: error.message,
                    },
                    ORIGIN,
                );
            }
        }
    });
    const timer = setInterval(() => {
        const Entry = globalThis.Entry;
        if (installed || !Entry?.creationChangedEvent?.attach || !Entry?.commander?.doEvent?.attach) return;
        installed = true;
        clearInterval(timer);
        const input = current();
        baseline = signature(input);
        graphBaseline = graphSignature(input);
        Entry.creationChangedEvent.attach(null, changed);

        Entry.commander.doEvent.attach(null, changed);
    }, 100);
})();
