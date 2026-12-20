'use strict';

globalThis[Symbol.for('entryroot.block-data.editor/1')].define?.('object-bindings', (bindings) => {
    const { JSON, codeText, objectJSON, jsonClone, functionChoiceTargetType, logicalCadenceFunctionId } =
        bindings;

    const randomBindingToken = () => {
        const bytes = crypto.getRandomValues(new Uint8Array(12));
        return [...bytes].map((item) => item.toString(16).padStart(2, '0')).join('');
    };
    const walkData = (value, visit) => {
        if (Array.isArray(value)) {
            for (const item of value) walkData(item, visit);
            return;
        }
        if (!value || typeof value !== 'object') return;
        visit(value);
        for (const item of Object.values(value)) walkData(item, visit);
    };

    const walkCodeData = (code, visit) => {
        const Entry = globalThis.Entry;

        const walkPlain = (value, key) => {
            let current = value;

            if (
                ((typeof current === 'object' && current !== null) || typeof current === 'bigint') &&
                typeof current.toJSON === 'function'
            ) {
                current = current.toJSON(key);
            }

            if (typeof current === 'bigint') throw new TypeError('ENTRY_CODE_DATA_BIGINT');
            if (Array.isArray(current)) {
                current.forEach((item, index) => walkPlain(item, String(index)));
                return;
            }
            if (!current || typeof current !== 'object') return;
            visit(current);
            for (const [name, item] of Object.entries(current)) walkPlain(item, name);
        };
        const visitThread = (thread) => {
            const data = thread?._data || [];
            for (let index = 0; index < data.length; index += 1) {
                const item = data[index];
                if (item instanceof Entry.Block) visitBlock(item);
                else if (item instanceof Entry.Comment) walkPlain(item.toJSON(), String(index));
            }
        };
        const visitBlock = (block) => {
            const data = block.data || {};
            visit(data);
            for (const [key, value] of Object.entries(data)) {
                if (['view', 'thread', 'events', 'params', 'statements'].includes(key)) continue;
                walkPlain(value, key);
            }
            (data.params || []).forEach((param, index) => {
                if (param instanceof Entry.Block) visitBlock(param);
                else walkPlain(param, String(index));
            });
            for (const thread of data.statements || []) visitThread(thread);
            (block._backupParams || []).forEach((param, index) => {
                if (param instanceof Entry.Block) visitBlock(param);
                else walkPlain(param, String(index));
            });
            if (block._comment) {
                walkPlain(
                    block._comment instanceof Entry.Comment ? block._comment.toJSON() : block._comment,
                    'comment',
                );
            }
        };
        for (const thread of code?.getThreads?.() || []) visitThread(thread);
    };
    const objectScriptData = (object) => {
        const script = typeof object?.toJSON === 'function' ? objectJSON(object)?.script : undefined;
        if (Array.isArray(script)) return script;
        const stored = script ?? object?.script;
        if (Array.isArray(stored)) return stored;
        if (typeof stored !== 'string') return [];
        try {
            return JSON.parse(stored);
        } catch {
            return [];
        }
    };

    const walkObjectScriptTypes = (object, visit) => {
        const code = object?.script;
        if (code && typeof code.getThreads === 'function' && globalThis.Entry?.Block)
            walkCodeData(code, visit);
        else walkData(objectScriptData(object), visit);
    };
    const bindingTokenInObject = (plan, object, resources = null) => {
        const prefix = plan.package.admittedDigest.slice(0, 24);
        const pattern = new RegExp(`^func_ers0${prefix}([0-9a-f]{24})[0-9a-z]{4}$`);
        const tokens = new Set();
        walkObjectScriptTypes(object, (node) => {
            const match = typeof node.type === 'string' ? node.type.match(pattern) : null;
            if (match) tokens.add(match[1]);
        });
        const stateSuffixes = new Set(plan.objectState.map((item) => item.entryId.slice(-4)));
        const statePattern = new RegExp(`^ers0r${prefix}([0-9a-f]{24})([0-9a-z]{4})$`);
        for (const resource of resources || [
            ...(globalThis.Entry?.variableContainer?.variables_ || []),
            ...(globalThis.Entry?.variableContainer?.lists_ || []),
        ]) {
            if (String(resource?.object ?? resource?.object_ ?? '') !== String(object?.id ?? '')) continue;
            const match = String(resource?.id ?? resource?.id_ ?? '').match(statePattern);
            if (match && stateSuffixes.has(match[2])) tokens.add(match[1]);
        }
        if (tokens.size > 1) throw new Error('ENTRY_OBJECT_BINDING_AMBIGUOUS');
        return [...tokens][0] || null;
    };
    const dependencyBindingTokens = (plan, token, object, resources = null) => {
        const result = new Map();
        const groups = new Map();
        for (const item of plan.dependencyState.filter((state) => state.objectBinding)) {
            const owner = item.objectBinding.ownerDigest;
            if (!groups.has(owner)) groups.set(owner, []);
            groups.get(owner).push(item);
        }
        for (const [owner, items] of groups) {
            const prefix = owner.slice(0, 24);
            const suffixes = new Set(items.map((item) => item.entryId.slice(-4)));
            const pattern = new RegExp(`^ers0r${prefix}([0-9a-f]{24})([0-9a-z]{4})$`);
            const found = new Set();
            for (const resource of resources || [
                ...(globalThis.Entry?.variableContainer?.variables_ || []),
                ...(globalThis.Entry?.variableContainer?.lists_ || []),
            ]) {
                if (String(resource?.object ?? resource?.object_ ?? '') !== String(object?.id ?? ''))
                    continue;
                const match = String(resource?.id ?? resource?.id_ ?? '').match(pattern);
                if (match && suffixes.has(match[2])) found.add(match[1]);
            }
            if (found.size > 1) throw new Error('ENTRY_DEPENDENCY_BINDING_AMBIGUOUS');
            result.set(owner, [...found][0] || token);
        }
        return result;
    };
    const bindingMaps = (plan, token, object = null, resources = null) => {
        const prefix = plan.package.admittedDigest.slice(0, 24);
        const dependencyTokens = dependencyBindingTokens(plan, token, object, resources);
        return {
            token,
            functionIds: new Map(
                plan.functions
                    .filter((model) => model.binding === 'object')
                    .map((model) => [model.id, `ers0${prefix}${token}${model.id.slice(-4)}`]),
            ),
            stateIds: new Map(
                plan.objectState.map((item) => [
                    item.entryId,
                    `ers0r${prefix}${token}${item.entryId.slice(-4)}`,
                ]),
            ),
            dependencyStateIds: new Map(
                plan.dependencyState
                    .filter((item) => item.objectBinding)
                    .map((item) => {
                        const owner = item.objectBinding.ownerDigest;
                        return [
                            item.entryId,
                            `ers0r${owner.slice(0, 24)}${dependencyTokens.get(owner)}` +
                                item.entryId.slice(-4),
                        ];
                    }),
            ),
        };
    };
    const objectMetricsFor = (object) => {
        const entity = object?.entity;
        const width = Number(entity?.getWidth?.() ?? entity?.width);
        const height = Number(entity?.getHeight?.() ?? entity?.height);
        const scaleX = Number(entity?.getScaleX?.() ?? entity?.scaleX);
        const scaleY = Number(entity?.getScaleY?.() ?? entity?.scaleY);
        const renderedWidth = Math.abs(width * scaleX);
        const renderedHeight = Math.abs(height * scaleY);
        if (![renderedWidth, renderedHeight].every(Number.isFinite)) {
            throw new Error('ENTRY_OBJECT_METRIC_UNAVAILABLE');
        }
        const text = (value) => String(Object.is(value, -0) ? 0 : value);

        const pictures = Array.isArray(object?.pictures)
            ? object.pictures
            : Array.isArray(object?.sprite?.pictures)
              ? object.sprite.pictures
              : [];
        const shown = entity?.picture ?? object?.selectedPicture;
        let selected = shown ? pictures.indexOf(shown) : -1;
        if (selected < 0) {
            const id = shown?.id ?? object?.selectedPictureId;
            selected = pictures.findIndex((picture) => picture?.id === id);
        }
        const field = (value) =>
            Math.min(Math.max(Number.isFinite(value) ? value : 0, 0), 99999.9999)
                .toFixed(4)
                .padStart(10, '0');
        const pictureSizes = pictures
            .map((picture) => {
                const dimension = picture?.dimension;
                const w = Number(dimension?.width),
                    h = Number(dimension?.height);
                return Number.isFinite(w) && Number.isFinite(h)
                    ? field(Math.abs(w * scaleX)) + field(Math.abs(h * scaleY))
                    : field(renderedWidth) + field(renderedHeight);
            })
            .join('');
        return new Map([
            ['renderedWidth', text(renderedWidth)],
            ['renderedHeight', text(renderedHeight)],
            ['pictureIndex', String(selected + 1)],
            ['pictureCount', String(pictures.length)],
            ['pictureSizes', pictureSizes],
        ]);
    };
    const boundFunctionId = /^ers0([0-9a-f]{24})([0-9a-f]{24})([0-9a-z]{4})$/;
    const boundStateId = /^ers0r([0-9a-f]{24})([0-9a-f]{24})([0-9a-z]{4})$/;
    const cloneBoundFunction = (
        source,
        targetId,
        stateIds,
        functionTypes,
        sourceObjectId,
        targetObjectId,
    ) => {
        const Entry = globalThis.Entry;
        const content = JSON.parse(codeText(source.content));
        const localVariables = jsonClone(source.localVariables || []);
        const localIds = new Map();
        for (const item of localVariables) {
            if (typeof item.id !== 'string') continue;
            const next = `${targetId}_${localIds.size.toString(36).padStart(4, '0')}`;
            localIds.set(item.id, next);
            item.id = next;
        }
        const parameterTypes = new Map();
        let parameterIndex = 0;
        walkData(content, (node) => {
            if (typeof node.type === 'string') {
                if (functionTypes.has(node.type)) {
                    node.type = functionTypes.get(node.type);
                } else {
                    const match = node.type.match(/^(string|boolean)Param_(.+)$/);
                    if (match) {
                        if (!parameterTypes.has(node.type)) {
                            parameterTypes.set(
                                node.type,
                                `${match[1]}Param_${targetId}p${(parameterIndex++).toString(36)}`,
                            );
                        }
                        node.type = parameterTypes.get(node.type);
                    }
                }
            }
            if (Array.isArray(node.params)) {
                node.params = node.params.map((value, index) => {
                    if (typeof value !== 'string') return value;
                    const objectSlot =
                        Entry.block[node.type]?.params?.[index]?.type === 'DropdownDynamic' ||
                        (node.type === 'text' && index === 0 && String(node.id).startsWith('erref1_'));
                    if (!objectSlot) return value;
                    return (
                        stateIds.get(value) ||
                        localIds.get(value) ||
                        (value === sourceObjectId ? targetObjectId : value)
                    );
                });
            }
        });
        let index = 0;
        walkData(content, (node) => {
            if (typeof node.id === 'string')
                node.id =
                    (node.type === 'text' && node.id.startsWith('erref1_') ? 'erref1_' : '') +
                    targetId +
                    'b' +
                    (index++).toString(36);
        });
        return {
            id: targetId,
            type: source.type,
            content: JSON.stringify(content),
            useLocalVariables: source.useLocalVariables,
            localVariables,
        };
    };
    const cloneReferencedFunctionIds = (script, functions, choicesByPrefix = new Map()) => {
        const pending = [];
        const required = new Set();
        const collect = (node) => {
            const id = logicalCadenceFunctionId(node);
            if (id) pending.push(id);
        };
        walkData(script, collect);
        while (pending.length) {
            const id = pending.pop();
            if (required.has(id)) continue;
            const func = functions[id];

            if (!func?.content?.stringify) return null;
            let content;
            try {
                content = JSON.parse(codeText(func.content));
            } catch {
                return null;
            }
            required.add(id);
            walkData(content, collect);
            const bound = String(id).match(boundFunctionId);
            for (const choice of choicesByPrefix.get(bound?.[1]) || []) {
                if (!Array.isArray(choice.options)) return null;
                const alternatives = choice.options.map((option) =>
                    functionChoiceTargetType(`func_${id}`, option).slice(5),
                );

                if (alternatives.includes(id)) pending.push(...alternatives);
            }
        }
        return required;
    };

    return {
        randomBindingToken,
        walkData,
        walkCodeData,
        objectScriptData,
        walkObjectScriptTypes,
        bindingTokenInObject,
        bindingMaps,
        objectMetricsFor,
        boundFunctionId,
        boundStateId,
        cloneBoundFunction,
        cloneReferencedFunctionIds,
    };
});
