'use strict';

(() => {
    const JSON = globalThis[Symbol.for('entryroot.artifact-compiler/1')]?.ownJSON ?? globalThis.JSON;
    const CONTRACT = 'entryroot.flow-choices/1';
    const KEY = Symbol.for(CONTRACT);
    if (globalThis[KEY]?.contract === CONTRACT) return;

    const ARTIFACT_ID = 'entryroot.flow-choices.artifact/v1';
    const repeatProvider = globalThis[Symbol.for('entryroot.flow-repeat/1')];
    const repeatIdentities = (configuration, identify = contextIdentity) => {
        const role = flowRole(configuration.nativeBlock);
        const result = [{ configuration, role, identity: identify(configuration, role) }];
        if (repeatProvider?.handles(configuration)) {
            for (const localRole of repeatProvider.roles(configuration)) {
                result.push({
                    configuration,
                    role: localRole,
                    portable: true,
                    identity: identify(configuration, localRole),
                });
            }
        }
        return result;
    };
    const choices = new Map();

    const restored = new Map();
    const activeChoices = new Map();
    const paletteHas = (type) => choices.has(type);
    let storedProjection = false;

    const retained = new Map();
    const addresses = (project) => globalThis[Symbol.for('entryroot.choice-bindings/1')]?.addresses(project);
    const installedTypes = new Set();
    const defaultOrigins = new Map();
    const EAGER_REPROJECT_LIMIT = 64;
    const SCRIPT_CACHE_LIMIT = 512;

    const SCRIPT_CACHE_CHAR_LIMIT = 64 * 1024 * 1024;
    const defaultScriptCache = new Map();
    let defaultScriptCacheChars = 0;
    let compilerPattern = null;
    const compilerCacheFacts = {
        clears: 0,
        clearReasons: {},
        irrelevant: 0,
        exactHits: 0,
        coordinateHits: 0,
        misses: 0,
        invalidations: 0,
        invalidatedEntries: 0,
        invalidationReasons: {},
        mismatches: [],
    };
    let lastArtifactEvent = null;
    let registered = false;

    const clone = (value) => JSON.parse(JSON.stringify(value));
    const clearCompilerCache = (reason = 'unknown') => {
        defaultScriptCache.clear();
        defaultScriptCacheChars = 0;
        compilerPattern = null;
        compilerCacheFacts.clears += 1;
        compilerCacheFacts.clearReasons[reason] = (compilerCacheFacts.clearReasons[reason] || 0) + 1;
    };

    const cachedBlockIds = new WeakMap();
    const blockIdsOf = (cached) => {
        let ids = cachedBlockIds.get(cached);
        if (!ids) {
            ids = new Set();
            for (const match of cached.source.matchAll(/"id"\s*:\s*("(?:[^"\\]|\\.)*")/g)) ids.add(match[1]);
            cachedBlockIds.set(cached, ids);
        }
        return ids;
    };
    const invalidateCompilerCacheForToken = (value, reason) => {
        const token = JSON.stringify(String(value));
        let invalidated = 0;
        for (const [key, cached] of defaultScriptCache) {
            if (!blockIdsOf(cached).has(token)) continue;
            defaultScriptCache.delete(key);
            defaultScriptCacheChars -= cached.chars;
            invalidated += 1;
        }
        compilerPattern = null;
        compilerCacheFacts.invalidations += 1;
        compilerCacheFacts.invalidatedEntries += invalidated;
        compilerCacheFacts.invalidationReasons[reason] =
            (compilerCacheFacts.invalidationReasons[reason] || 0) + 1;
    };
    const escapePattern = (value) => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const scriptMayNeedRewrite = (value) => {
        if (!compilerPattern) {
            const tokens = [
                ...(activeChoices.size ? ['"entryroot_flow_'] : []),
                ...defaultOrigins.keys(),
            ].map((item) =>
                item.startsWith('"') ? escapePattern(item) : escapePattern(JSON.stringify(String(item))),
            );
            compilerPattern = tokens.length ? new RegExp(tokens.join('|')) : /$a/;
        }
        return compilerPattern.test(value);
    };
    const cachedDefaultScript = (key) => {
        const cached = defaultScriptCache.get(key);
        if (!cached) return null;
        defaultScriptCache.delete(key);
        defaultScriptCache.set(key, cached);
        return cached;
    };
    const rememberDefaultScript = (key, source, normalized, output, defaults) => {
        const chars = source.length + (normalized?.length || 0) + (output === source ? 0 : output.length);
        if (chars > SCRIPT_CACHE_CHAR_LIMIT) return;
        const previous = defaultScriptCache.get(key);
        if (previous) {
            defaultScriptCacheChars -= previous.chars;
            defaultScriptCache.delete(key);
        }
        while (
            defaultScriptCache.size >= SCRIPT_CACHE_LIMIT ||
            defaultScriptCacheChars + chars > SCRIPT_CACHE_CHAR_LIMIT
        ) {
            const oldest = defaultScriptCache.entries().next().value;
            if (!oldest) break;
            defaultScriptCache.delete(oldest[0]);
            defaultScriptCacheChars -= oldest[1].chars;
        }
        defaultScriptCache.set(
            key,
            Object.freeze({
                source,
                normalized,
                output,
                defaults,
                chars,
            }),
        );
        defaultScriptCacheChars += chars;
    };
    const coordinateIndependentScript = (scripts) =>
        JSON.stringify(
            (scripts || []).map((thread) => {
                if (!Array.isArray(thread) || !thread[0] || typeof thread[0] !== 'object') {
                    return thread;
                }
                const head = { ...thread[0] };
                delete head.x;
                delete head.y;
                return [head, ...thread.slice(1)];
            }),
        );
    const applyThreadCoordinates = (output, source) => {
        for (let index = 0; index < Math.min(output?.length || 0, source?.length || 0); index += 1) {
            const target = output[index]?.[0];
            const origin = source[index]?.[0];
            if (!target || typeof target !== 'object' || !origin || typeof origin !== 'object') {
                continue;
            }
            if (Object.hasOwn(origin, 'x')) target.x = origin.x;
            else delete target.x;
            if (Object.hasOwn(origin, 'y')) target.y = origin.y;
            else delete target.y;
        }
        return output;
    };
    const canonical = (value, cache = null) => {
        if (value === null || typeof value === 'boolean' || typeof value === 'string') {
            return JSON.stringify(value);
        }
        if (typeof value === 'number' && Number.isFinite(value)) return JSON.stringify(value);
        if (value && typeof value === 'object' && cache?.has(value)) return cache.get(value);
        if (Array.isArray(value)) {
            const result = `[${value.map((item) => canonical(item, cache)).join(',')}]`;
            cache?.set(value, result);
            return result;
        }
        if (!value || typeof value !== 'object') throw new Error('FLOW_CHOICE_VALUE_UNSUPPORTED');
        const result = `{${Object.keys(value)
            .sort()
            .map((key) => `${JSON.stringify(key)}:${canonical(value[key], cache)}`)
            .join(',')}}`;
        cache?.set(value, result);
        return result;
    };
    const blockContentCanonical = (value, cache = null) => {
        if (!value || typeof value !== 'object' || Array.isArray(value)) {
            return canonical(value, cache);
        }
        const content = { ...value };
        delete content.x;
        delete content.y;
        return canonical(content, cache);
    };
    const blockContentString = (value) => {
        if (!value || typeof value !== 'object' || Array.isArray(value)) {
            return JSON.stringify(value);
        }
        const content = { ...value };
        delete content.x;
        delete content.y;
        return JSON.stringify(content);
    };
    const firstContentDifference = (left, right, path = '$', root = true) => {
        if (Object.is(left, right)) return null;
        if (Array.isArray(left) !== Array.isArray(right)) {
            return {
                path,
                left: Array.isArray(left) ? 'array' : typeof left,
                right: Array.isArray(right) ? 'array' : typeof right,
            };
        }
        if (!left || !right || typeof left !== 'object' || typeof right !== 'object') {
            return { path, left: String(left).slice(0, 120), right: String(right).slice(0, 120) };
        }
        const keys = [...new Set([...Object.keys(left), ...Object.keys(right)])].sort();
        for (const key of keys) {
            if (root && (key === 'x' || key === 'y')) continue;
            const difference = firstContentDifference(left[key], right[key], `${path}.${key}`, false);
            if (difference) return difference;
        }
        return null;
    };
    const entryNativeBlockDefaults = Object.freeze({
        x: 0,
        y: 0,
        movable: null,
        deletable: 1,
        emphasized: false,
        readOnly: null,
        copyable: true,
        assemble: true,
        extensions: Object.freeze([]),
        statements: Object.freeze([]),
    });
    const normalizeGeneratedBlockShape = (value) => {
        if (Array.isArray(value)) return value.map(normalizeGeneratedBlockShape);
        if (!value || typeof value !== 'object') return value;
        const output = Object.fromEntries(
            Object.entries(value).map(([key, item]) => [key, normalizeGeneratedBlockShape(item)]),
        );
        if (typeof value.type !== 'string') return output;

        for (const [key, defaultValue] of Object.entries(entryNativeBlockDefaults)) {
            if (Object.hasOwn(output, key) && canonical(output[key]) === canonical(defaultValue))
                delete output[key];
        }

        if (
            Object.hasOwn(output, '_backupParams') &&
            canonical(output._backupParams) === canonical(output.params)
        ) {
            delete output._backupParams;
        }
        return output;
    };
    const roundTripComparable = (source, peer, helperIds, resourceIds) => {
        const output = clone(source);
        const contents = new Map(peer.functions.map((f) => [f.id, f.content]));
        for (const object of output.objects || []) {
            try {
                const scripts = typeof object.script === 'string' ? JSON.parse(object.script) : object.script;
                object.script = normalizeGeneratedBlockShape(scripts);
            } catch {}
        }
        for (const model of output.functions || []) {
            if (!helperIds.has(String(model?.id))) {
                if (typeof model.content === 'string' && contents.get(model.id) === model.content) continue;

                try {
                    const content =
                        typeof model.content === 'string' ? JSON.parse(model.content) : model.content;
                    model.content = normalizeGeneratedBlockShape(content);
                } catch {}
                continue;
            }

            if (
                model.name === null ||
                model.name === undefined ||
                model.name === 'EntryRoot 조절 반복' ||
                model.name === 'EntryRoot 조절 대기'
            )
                delete model.name;
            try {
                const content = typeof model.content === 'string' ? JSON.parse(model.content) : model.content;

                const head = content?.[0]?.[0];
                if (head?.type === 'function_create' || head?.type === 'function_create_value') {
                    if (Number.isFinite(head.x)) delete head.x;
                    if (Number.isFinite(head.y)) delete head.y;
                }
                model.content = normalizeGeneratedBlockShape(content);
            } catch {}
        }

        if (helperIds.size) {
            const owned = (model) => helperIds.has(String(model?.id));
            const generated = output.functions.filter(owned).sort((a, b) => a.id.localeCompare(b.id, 'en'));
            output.functions = [...output.functions.filter((f) => !owned(f)), ...generated];
        }
        for (const model of output.variables || []) {
            if (!resourceIds.has(String(model?.id))) continue;

            for (const key of ['x', 'y', 'width', 'height']) delete model[key];
            if (model.variableType === 'list' && model.value === 0) delete model.value;
        }
        const externalVariables = (output.variables || []).filter(
            (model) => !resourceIds.has(String(model?.id)),
        );
        const generatedVariables = (output.variables || [])
            .filter((model) => resourceIds.has(String(model?.id)))
            .sort((left, right) => String(left?.id).localeCompare(String(right?.id), 'en'));
        output.variables = [...externalVariables, ...generatedVariables];
        return output;
    };
    const stableHex = (value) => {
        const text = String(value);
        let result = '';
        for (let lane = 0; lane < 6; lane += 1) {
            let hash = (2166136261 ^ Math.imul(lane + 1, 2654435761)) >>> 0;
            for (let index = lane; index < text.length; index += 6) {
                hash ^= text.charCodeAt(index) + lane;
                hash = Math.imul(hash, 16777619) >>> 0;
            }
            result += hash.toString(16).padStart(8, '0');
        }
        return result;
    };
    const contextIdentity = (configuration, role, discriminator = '', digest = stableHex) => {
        const owner = repeatProvider?.identity(configuration, role) || configuration.ownerKey;
        const key = `${owner}\u0000${configuration.capability}\u0000${role}`;
        const qualify = (id) =>
            discriminator ? id.slice(0, 8) + discriminator + id.slice(8 + discriminator.length) : id;
        const hash = qualify(digest(key));
        const prefix = `ersfc${hash.slice(0, 20)}`;
        const functionId = `ers0${qualify(digest(`${key}\u0000function`))}cadr`;
        return {
            functionId,
            counterId: `${prefix}counter`,
            flowId: `${prefix}flow`,
            creditId: `${prefix}credit`,
            remainingId: `${prefix}remaining`,
            preparedId: `${prefix}prepared`,
            appliedId: `${prefix}applied`,
            startXId: `${prefix}startx`,
            startYId: `${prefix}starty`,
            startRotationId: `${prefix}startr`,
            startDirectionId: `${prefix}startd`,
            targetXId: `${prefix}targetx`,
            targetYId: `${prefix}targety`,
            targetRotationId: `${prefix}targetr`,
            targetDirectionId: `${prefix}targetd`,
            localTokenId: `${functionId}_token`,
            modeParamId: `${prefix}mode`,
            tokenParamId: `${prefix}call`,
            bodyParamId: `${prefix}body`,
            countParamId: `${prefix}count`,
        };
    };
    const generated = (id, type, params = [], statements = [], source = null) => {
        if (source && typeof source === 'object') {
            const result = clone(source);

            if (
                source.type?.startsWith('func_') &&
                type.startsWith('entryroot_flow_') &&
                Array.isArray(source._backupParams) &&
                canonical(source._backupParams) === canonical(source.params)
            ) {
                delete result._backupParams;
            }
            result.id = id;
            result.type = type;
            result.params = params;
            result.statements = statements;
            return result;
        }
        return { id, type, params, statements };
    };
    const rememberDefaultModel = (model, nativeBlock) => {
        if (!model || model.type !== nativeBlock || typeof model.id !== 'string' || !model.id) {
            return false;
        }
        try {
            const source = clone(model);

            const shared = new WeakMap();
            const sourceCanonical = canonical(source, shared);
            const contentCanonical = blockContentCanonical(source, shared);
            const contentString = blockContentString(source);
            const previous = defaultOrigins.get(model.id);
            if (
                previous?.nativeBlock === nativeBlock &&
                previous.canonical === sourceCanonical &&
                previous.contentCanonical === contentCanonical &&
                previous.contentString === contentString
            )
                return true;
            defaultOrigins.set(
                model.id,
                Object.freeze({
                    nativeBlock,
                    model: source,
                    canonical: sourceCanonical,
                    contentCanonical,
                    contentString,
                }),
            );
            invalidateCompilerCacheForToken(model.id, 'default-origin');
            return true;
        } catch {
            return false;
        }
    };
    const stateValue = (configuration) => {
        const Entry = globalThis.Entry;
        const resource =
            configuration.scaleKind === 'list'
                ? Entry?.variableContainer?.getList?.(configuration.scaleEntryId)
                : Entry?.variableContainer?.getVariable?.(configuration.scaleEntryId);
        const raw =
            configuration.scaleKind === 'list'
                ? resource?.getArray?.()?.[configuration.scaleIndex - 1]?.data
                : resource?.getValue?.();
        const value = Number(raw);
        return Number.isFinite(value) && value >= 0 ? value : 1;
    };
    const modeOf = (script, configuration) => script?.block?.params?.[configuration.modeIndex] ?? 'default';

    const FRAME_KEYS = Object.freeze({
        calc_basic: Object.freeze({ LEFTHAND: 0, OPERATOR: 1, RIGHTHAND: 2 }),
        value_of_index_from_list: Object.freeze({ LIST: 1, INDEX: 3 }),
        get_variable: Object.freeze({ VARIABLE: 0 }),
        number: Object.freeze({ NUM: 0 }),
    });
    const FRAME_PARAM_COUNTS = Object.freeze({
        calc_basic: 3,
        value_of_index_from_list: 5,
        get_variable: 2,
        number: 1,
    });

    const FRAME_BLOCK_DEFAULTS = Object.freeze({
        x: 0,
        y: 0,
        movable: null,
        deletable: 1,
        emphasized: false,
        readOnly: null,
        copyable: true,
        assemble: true,
    });
    const frameKeys = (type) => {
        const keyMap = globalThis.Entry?.block?.[type]?.paramsKeyMap;
        return Object.fromEntries(
            Object.entries(FRAME_KEYS[type]).map(([key, index]) => [
                key,
                Number.isInteger(keyMap?.[key]) ? keyMap[key] : index,
            ]),
        );
    };
    const frameBlock = (id, type, args) => {
        const schemaParams = globalThis.Entry?.block?.[type]?.params;
        const params = new Array(
            Array.isArray(schemaParams) ? schemaParams.length : FRAME_PARAM_COUNTS[type],
        ).fill(null);
        const keys = frameKeys(type);
        for (const [key, value] of Object.entries(args)) params[keys[key]] = value;
        return { id, ...FRAME_BLOCK_DEFAULTS, type, params, statements: [], extensions: [] };
    };
    const framePatterns = new Map();
    const ownListPattern = (cell) => {
        const key = `${cell.prefix}${cell.suffix}`;
        if (!framePatterns.has(key)) {
            framePatterns.set(key, new RegExp(`^ers0r${cell.prefix}[0-9a-f]{24}${cell.suffix}$`));
        }
        return framePatterns.get(key);
    };
    const frameCell = (pair, objectId, lookup) => {
        if (!pair) return null;
        if (lookup?.cell)
            return lookup.cell(pair.self, pair.self && ownListPattern(pair.self), pair.shared, objectId);
        if (pair.self && objectId) {
            const scalar = pair.self.kind === 'variable';
            const ids = lookup.ownIds(objectId, ownListPattern(pair.self), scalar);
            if (ids.length === 1)
                return scalar
                    ? { kind: 'variable', id: ids[0] }
                    : { kind: 'list', id: ids[0], index: pair.self.index };
        }
        if (pair.shared && lookup.has(pair.shared.kind, pair.shared.entryId)) {
            return pair.shared.kind === 'list'
                ? { kind: 'list', id: pair.shared.entryId, index: pair.shared.index }
                : { kind: 'variable', id: pair.shared.entryId };
        }
        return null;
    };
    const frameArtifactLookup = (project) => {
        const lookup = addresses(project);
        if (lookup) return lookup;
        const variables = Array.isArray(project?.variables) ? project.variables : [];
        return {
            ownIds: (objectId, pattern, scalar) =>
                variables
                    .filter(
                        (item) =>
                            item?.variableType === (scalar ? 'variable' : 'list') &&
                            String(item.object ?? '') === objectId &&
                            pattern.test(String(item.id ?? '')),
                    )
                    .map((item) => String(item.id)),
            has: (kind, id) =>
                variables.some(
                    (item) =>
                        String(item?.id ?? '') === id &&
                        item.variableType === (kind === 'list' ? 'list' : 'variable'),
                ),
        };
    };
    const frameRuntimeLookup = () => {
        const container = globalThis.Entry?.variableContainer;
        const lists = Array.isArray(container?.lists_) ? container.lists_ : [];
        const variables = Array.isArray(container?.variables_) ? container.variables_ : [];
        return {
            ownIds: (objectId, pattern, scalar) =>
                (scalar ? variables : lists)
                    .filter(
                        (item) =>
                            String(item?.object_ ?? '') === objectId && pattern.test(String(item?.id_ ?? '')),
                    )
                    .map((item) => String(item.id_)),
            has: (kind, id) =>
                (kind === 'list' ? lists : variables).some((item) => String(item?.id_ ?? '') === id),
        };
    };

    const frameScriptObjectId = (script) => {
        try {
            const code = script?.block?.getCode?.();
            const object = code?.object;
            return object && object.script === code && object.id !== undefined ? String(object.id) : null;
        } catch {
            return null;
        }
    };
    const frameRead = (id, indexId, cell, fallback) => {
        if (!cell) return frameBlock(id, 'number', { NUM: fallback });
        if (cell.kind === 'list') {
            return frameBlock(id, 'value_of_index_from_list', {
                LIST: cell.id,
                INDEX: frameBlock(indexId, 'number', { NUM: String(cell.index) }),
            });
        }
        return frameBlock(id, 'get_variable', { VARIABLE: cell.id });
    };

    const frameInput = (value, blockId, order, input, objectId, lookup) => {
        const mark = `${blockId}erf${order}`;
        let current = value;
        if (input.offset) {
            current = frameBlock(`${mark}m`, 'calc_basic', {
                LEFTHAND: current,
                OPERATOR: 'MINUS',
                RIGHTHAND: frameRead(`${mark}o`, `${mark}p`, frameCell(input.offset, objectId, lookup), '0'),
            });
        }
        if (input.scale) {
            current = frameBlock(`${mark}x`, 'calc_basic', {
                LEFTHAND: current,
                OPERATOR: 'MULTI',
                RIGHTHAND: frameRead(`${mark}s`, `${mark}t`, frameCell(input.scale, objectId, lookup), '1'),
            });
        }
        return current;
    };

    const frameUnwrap = (param, blockId, order, input, objectId, lookup) => {
        const mark = `${blockId}erf${order}`;
        const left = frameKeys('calc_basic').LEFTHAND;
        let current = param;
        const peel = (id) => {
            if (
                !current ||
                typeof current !== 'object' ||
                current.type !== 'calc_basic' ||
                current.id !== id ||
                !Array.isArray(current.params)
            )
                return false;
            current = current.params[left];
            return true;
        };
        if (input.scale && !peel(`${mark}x`)) return undefined;
        if (input.offset && !peel(`${mark}m`)) return undefined;
        try {
            const expected = frameInput(current, blockId, order, input, objectId, lookup);
            return canonical(normalizeGeneratedBlockShape(expected)) ===
                canonical(normalizeGeneratedBlockShape(param))
                ? current
                : undefined;
        } catch {
            return undefined;
        }
    };
    const frameScope = (script, fields, values = {}) => {
        const scope = Object.create(Object.getPrototypeOf(script) || Object.prototype);
        scope.getField = (key) => fields[key];
        scope.getValue = (key) => values[key];
        if (typeof scope.getNumberValue !== 'function') {
            scope.getNumberValue = (key) => parseFloat(values[key]) || 0;
        }
        if (typeof scope.getStringValue !== 'function') {
            scope.getStringValue = (key) => String(values[key]);
        }
        return scope;
    };
    const frameReadValue = (sprite, script, cell, fallback) => {
        const Entry = globalThis.Entry;
        if (!cell) return fallback;
        if (cell.kind === 'list') {
            const scope = frameScope(script, { LIST: cell.id }, { INDEX: String(cell.index) });
            return Reflect.apply(Entry.block.value_of_index_from_list.func, scope, [sprite, scope]);
        }
        const scope = frameScope(script, { VARIABLE: cell.id });
        return Reflect.apply(Entry.block.get_variable.func, scope, [sprite, scope]);
    };
    const frameCalc = (sprite, script, operator, left, right) => {
        const scope = frameScope(script, { OPERATOR: operator }, { LEFTHAND: left, RIGHTHAND: right });
        return Reflect.apply(globalThis.Entry.block.calc_basic.func, scope, [sprite, scope]);
    };

    const applyFrameValues = (sprite, script, configuration) => {
        if (!Array.isArray(script?.values)) return;
        const values = script.values.slice();
        const objectId = frameScriptObjectId(script);
        const lookup = frameRuntimeLookup();
        for (const input of configuration.inputs) {
            let current = values[input.index];
            if (input.offset) {
                current = frameCalc(
                    sprite,
                    script,
                    'MINUS',
                    current,
                    frameReadValue(sprite, script, frameCell(input.offset, objectId, lookup), '0'),
                );
            }
            if (input.scale) {
                current = frameCalc(
                    sprite,
                    script,
                    'MULTI',
                    current,
                    frameReadValue(sprite, script, frameCell(input.scale, objectId, lookup), '1'),
                );
            }
            values[input.index] = current;
        }
        script.values = values;
    };
    const FRAME_SAVED_MARK = /erf[0-9][mx]"/;

    const liveFrameRestorable = (Entry) => {
        const frames = new Map(
            [...activeChoices.values()]
                .filter((item) => item.kind === 'frame')
                .map((item) => [item.nativeBlock, item]),
        );
        if (!frames.size) return false;
        const lookup = frameRuntimeLookup();
        const codes = [
            ...(Entry?.container?.getAllObjects?.() || []).map((object) => [
                object?.script,
                object?.id === undefined ? null : String(object.id),
            ]),
            ...Object.values(Entry?.variableContainer?.functions_ || {}).map((model) => [
                model?.content,
                null,
            ]),
        ];
        for (const [code, objectId] of codes) {
            for (const block of code?.getBlockList?.(false) || []) {
                const configuration = frames.get(block?.type);
                if (!configuration || typeof block.id !== 'string') continue;
                const first = block.params?.[configuration.inputs[0].index];
                if (!String(first?.id || '').startsWith(block.id + 'erf0')) continue;
                try {
                    const model = clone(block.toJSON());
                    if (
                        configuration.inputs.every(
                            (input, order) =>
                                frameUnwrap(
                                    model.params?.[input.index],
                                    block.id,
                                    order,
                                    input,
                                    objectId,
                                    lookup,
                                ) !== undefined,
                        )
                    )
                        return true;
                } catch {}
            }
        }
        return false;
    };
    const motionManagers = new WeakMap();
    const activeRepeats = new Set();
    const codeTickSerials = new WeakMap();
    let repeatDriverInstalled = false;
    const ensureRepeatDriver = () => {
        if (repeatDriverInstalled) return true;
        const Entry = globalThis.Entry;
        const originalTick = Entry?.Code?.prototype?.tick;
        if (typeof originalTick !== 'function') return false;

        Entry.Code.prototype.tick = function (...args) {
            codeTickSerials.set(this, (codeTickSerials.get(this) || 0) + 1);
            const result = Reflect.apply(originalTick, this, args);
            if (!activeRepeats.size) return result;
            for (const script of [...activeRepeats]) {
                const executor = script?.executor;
                if (executor?.code !== this) continue;
                for (let step = 0; step < 64; step += 1) {
                    if (
                        executor.scope !== script ||
                        executor.isPause?.() ||
                        executor.isEnd?.() ||
                        !script.__entryRootFlowBodyRunning ||
                        (script.__entryRootFlowCredit || 0) < 1
                    )
                        break;
                    const execution = executor.execute(true);
                    if (execution?.promises?.length) {
                        Entry.engine.addPromiseExecutor(execution.promises);
                    }
                }
            }
            return result;
        };
        Entry.addEventListener('beforeStop', () => {
            for (const script of [...activeRepeats]) {
                clearRepeatState(script, script.__entryRootFlowSprite);
            }
        });
        repeatDriverInstalled = true;
        return true;
    };
    // 한 프레임에 다 쓰지 않은 반복량을 다음 프레임에 합산한다.
    const accrueRepeatCredit = (script, configuration) => {
        const code = script?.executor?.code;
        const serial = codeTickSerials.get(code) || 0;
        if (script.__entryRootFlowCreditTick === serial) return;
        script.__entryRootFlowCreditTick = serial;
        script.__entryRootFlowCredit = Math.min(
            64,
            (script.__entryRootFlowCredit || 0) + stateValue(configuration),
        );
    };
    // 반복을 벗어난 뒤 같은 블록을 다시 실행할 때 이전 진행량이 섞이지 않게 한다.
    const clearRepeatState = (script, sprite) => {
        script.__entryRootFlowMotionFacade?.cancel?.();
        const entity = motionEntity(sprite);
        const manager = entity && motionManagers.get(entity);
        manager?.active?.delete(script);
        if (manager && manager.active.size === 0 && manager.sessions.length === 0) {
            motionManagers.delete(entity);
        }
        delete script.__entryRootFlowRepeatWaiting;
        delete script.__entryRootFlowCredit;
        delete script.__entryRootFlowCreditTick;
        delete script.__entryRootFlowBodyRunning;
        delete script.__entryRootFlowPrepared;
        delete script.__entryRootFlowStart;
        delete script.__entryRootFlowTarget;
        delete script.__entryRootFlowDelta;
        delete script.__entryRootFlowApplied;
        delete script.__entryRootFlowMotionFacade;
        delete script.__entryRootFlowSprite;
        delete script.isLooped;
        delete script.iterCount;
        activeRepeats.delete(script);
    };
    const motionEntity = (sprite) => sprite?.entity || sprite;
    const motionSnapshot = (sprite) => {
        const entity = motionEntity(sprite);
        return {
            x: Number(entity?.getX?.()),
            y: Number(entity?.getY?.()),
            rotation: Number(entity?.getRotation?.()),
            direction: Number(entity?.getDirection?.()),
        };
    };
    const applyMotionSnapshot = (sprite, value) => {
        const entity = motionEntity(sprite);
        if (!entity || !value) return;
        if (Number.isFinite(value.x)) entity.setX?.(value.x);
        if (Number.isFinite(value.y)) entity.setY?.(value.y);
        if (Number.isFinite(value.rotation)) entity.setRotation?.(value.rotation);
        if (Number.isFinite(value.direction)) entity.setDirection?.(value.direction);
    };
    const motionManagerFor = (sprite) => {
        const entity = motionEntity(sprite);
        let manager = motionManagers.get(entity);
        if (!manager) {
            manager = {
                logical: motionSnapshot(sprite),
                active: new Set(),
                sessions: [],
                originals: null,
            };
            motionManagers.set(entity, manager);
        }
        return manager;
    };
    const installMotionManager = (sprite, manager) => {
        if (manager.originals) return;
        const entity = motionEntity(sprite);
        const originals = new Map();
        const install = (name, replacement) => {
            originals.set(name, {
                own: Object.prototype.hasOwnProperty.call(entity, name),
                value: entity[name],
            });
            entity[name] = replacement;
        };
        const currentSession = () => {
            const session = manager.sessions[0];
            if (!session) return null;
            if (!session.start) {
                session.start = { ...manager.logical };
                session.target = { ...session.start };
            }
            return session;
        };
        const originalCall = (name, value) => {
            const original = originals.get(name)?.value;
            return typeof original === 'function' ? original.call(entity, value) : undefined;
        };
        for (const [name, key] of [
            ['getX', 'x'],
            ['getY', 'y'],
            ['getRotation', 'rotation'],
            ['getDirection', 'direction'],
        ])
            install(name, () => {
                const session = currentSession();
                return session ? session.target[key] : originalCall(name);
            });
        for (const [name, key] of [
            ['setX', 'x'],
            ['setY', 'y'],
            ['setRotation', 'rotation'],
            ['setDirection', 'direction'],
        ])
            install(name, (value) => {
                const session = currentSession();
                if (session) {
                    session.target[key] = Number(value);
                    return undefined;
                }
                return originalCall(name, value);
            });
        manager.originals = originals;
    };
    const restoreMotionManager = (sprite, manager) => {
        if (!manager.originals || manager.sessions.length) return;
        const entity = motionEntity(sprite);
        for (const [name, original] of manager.originals) {
            if (original.own) entity[name] = original.value;
            else delete entity[name];
        }
        manager.originals = null;
    };
    const beginMotionFacade = (sprite, script, executor) => {
        const manager = motionManagerFor(sprite);

        if (!manager.sessions.length) manager.logical = motionSnapshot(sprite);
        const session = { script, start: null, target: null, finished: false, commit: false };
        manager.sessions.push(session);
        installMotionManager(sprite, manager);
        const finish = (commit) => {
            if (session.finished) return;
            if (!session.start) {
                session.start = { ...manager.logical };
                session.target = { ...session.start };
            }
            session.finished = true;
            session.commit = commit;
            while (manager.sessions[0]?.finished) {
                const next = manager.sessions.shift();
                if (next.commit) manager.logical = { ...next.target };
            }
            restoreMotionManager(sprite, manager);
        };
        const watchStop = () => {
            if (session.finished) return;
            if (globalThis.Entry?.engine?.isState?.('stop')) {
                finish(false);

                clearRepeatState(script, sprite);
                return;
            }
            if (executor && executor.scope !== script && !(executor._callStack || []).includes(script)) {
                const target = { ...(session.target || session.start || manager.logical) };
                finish(true);
                applyMotionSnapshot(sprite, target);
                clearRepeatState(script, sprite);
                return;
            }
            globalThis.requestAnimationFrame?.(watchStop);
        };
        globalThis.requestAnimationFrame?.(watchStop);
        return {
            get start() {
                if (!session.start) {
                    session.start = { ...manager.logical };
                    session.target = { ...session.start };
                }
                return session.start;
            },
            get target() {
                return session.target || this.start;
            },
            restore() {
                finish(true);
            },
            cancel() {
                finish(false);
            },
        };
    };
    const motionDelta = (start, target) =>
        Object.fromEntries(
            ['x', 'y', 'rotation', 'direction'].map((key) => [
                key,
                Number.isFinite(start?.[key]) && Number.isFinite(target?.[key])
                    ? target[key] - start[key]
                    : 0,
            ]),
        );
    const applyMotionIncrement = (sprite, delta, amount) => {
        const current = motionSnapshot(sprite);
        applyMotionSnapshot(
            sprite,
            Object.fromEntries(
                ['x', 'y', 'rotation', 'direction'].map((key) => [
                    key,
                    Number.isFinite(current[key])
                        ? current[key] + (delta?.[key] || 0) * amount
                        : current[key],
                ]),
            ),
        );
    };
    const finiteRepeat = (configuration) => configuration.nativeBlock === 'repeat_basic';

    const scaledChoice = (configuration) => !configuration.kind;
    const flowRole = (nativeBlock) => (nativeBlock === 'wait_second' ? 'wait' : `repeat-${nativeBlock}`);
    const repeatConditionAllows = (script, configuration) => {
        if (configuration.nativeBlock !== 'repeat_while_true') return true;
        const value = script.getBooleanValue('BOOL', script);
        return script.getField('OPTION', script) === 'until' ? !value : value;
    };
    let liveRepeat;
    const scaledRepeat = (sprite, script, configuration, executor) => {
        ensureRepeatDriver();
        if (!script.isLooped) {
            const count = finiteRepeat(configuration) ? script.getNumberValue('VALUE', script) : -1;
            if (finiteRepeat(configuration) && count < 0) {
                throw new Error(globalThis.Lang?.Blocks?.FLOW_repeat_basic_errorMsg);
            }
            script.isLooped = true;
            script.iterCount = finiteRepeat(configuration) ? Math.floor(count) : -1;
            script.__entryRootFlowCredit = 0;
            script.__entryRootFlowSprite = sprite;
            motionManagerFor(sprite).active.add(script);
            activeRepeats.add(script);
        }
        accrueRepeatCredit(script, configuration);

        if (script.__entryRootFlowBodyRunning) {
            const facade = script.__entryRootFlowMotionFacade;
            facade?.restore?.();
            script.__entryRootFlowStart = facade?.start || motionSnapshot(sprite);
            script.__entryRootFlowTarget = facade?.target || motionSnapshot(sprite);
            script.__entryRootFlowDelta = motionDelta(
                script.__entryRootFlowStart,
                script.__entryRootFlowTarget,
            );
            script.__entryRootFlowApplied = 0;
            delete script.__entryRootFlowMotionFacade;
            script.__entryRootFlowBodyRunning = false;
            script.__entryRootFlowPrepared = true;
            if (finiteRepeat(configuration)) script.iterCount -= 1;
        }

        if (script.__entryRootFlowPrepared) {
            const manager = motionManagerFor(sprite);
            if (manager.sessions.length) {
                return script;
            }
            const credit = script.__entryRootFlowCredit || 0;
            if (credit >= 1) {
                applyMotionIncrement(
                    sprite,
                    script.__entryRootFlowDelta,
                    1 - (script.__entryRootFlowApplied || 0),
                );
                script.__entryRootFlowCredit = credit - 1;
                script.__entryRootFlowPrepared = false;
                delete script.__entryRootFlowStart;
                delete script.__entryRootFlowTarget;
                delete script.__entryRootFlowDelta;
                delete script.__entryRootFlowApplied;
                if (finiteRepeat(configuration) && !(script.iterCount > 0)) {
                    clearRepeatState(script, sprite);
                    return script.callReturn();
                }
            } else {
                applyMotionIncrement(
                    sprite,
                    script.__entryRootFlowDelta,
                    credit - (script.__entryRootFlowApplied || 0),
                );
                script.__entryRootFlowApplied = credit;
                return script;
            }
        }

        if (finiteRepeat(configuration) && !(script.iterCount > 0)) {
            clearRepeatState(script, sprite);
            return script.callReturn();
        }
        if (stateValue(configuration) > 0) {
            if (!repeatConditionAllows(script, configuration)) {
                clearRepeatState(script, sprite);
                return script.callReturn();
            }
            const facade = beginMotionFacade(sprite, script, executor);
            script.__entryRootFlowMotionFacade = facade;
            script.__entryRootFlowBodyRunning = true;
            return script.getStatement('DO', script);
        }
        return script;
    };
    const WAIT_SECONDS = 1 / 60;
    let waitSerial = 0;
    const scaledWait = (sprite, script, configuration) => {
        const Entry = globalThis.Entry;
        const wait = (script.__entryRootFlowWait ??= {
            duration: script.getNumberValue('SECOND', script),
            elapsed: 0,
            scope: null,
        });
        if (!wait.scope) {
            if (!(wait.elapsed < wait.duration)) {
                delete script.__entryRootFlowWait;
                return script.callReturn();
            }

            const rate = stateValue(configuration);
            if (rate > 0) {
                const delta = frameCalc(sprite, script, 'MULTI', WAIT_SECONDS, rate);
                wait.elapsed = frameCalc(sprite, script, 'PLUS', wait.elapsed, delta);
            }
            wait.scope = frameScope(script, {}, { SECOND: WAIT_SECONDS });

            wait.scope.block = { id: `${script.block.id}:Wait:${++waitSerial}` };
        }

        const result = Reflect.apply(Entry.block.wait_second.func, wait.scope, [sprite, wait.scope]);
        if (result !== wait.scope) wait.scope = null;
        return script;
    };
    const installSchema = (configuration) => {
        const Entry = globalThis.Entry;
        const source = Entry?.block?.[configuration.nativeBlock];
        if (!source || !Array.isArray(source.params) || !Array.isArray(source.statements)) {
            return false;
        }
        const dropdown = {
            type: configuration.fieldType || 'Dropdown',
            options: configuration.options.map((item) => [item.label, item.value]),
            value: 'default',
            fontSize: 10,
            bgColor: source.outerLine,
            arrowColor: globalThis.EntryStatic?.colorSet?.arrow?.default?.DEFAULT || '#FFFFFF',
            roundValue: 2,
        };
        const defaultParams = clone(source.def?.params || []);
        while (defaultParams.length < source.params.length) defaultParams.push(null);
        const pyHelpParams = clone(source.pyHelpDef?.params || []);
        while (pyHelpParams.length < source.params.length) pyHelpParams.push(null);
        const schema = {
            ...source,
            template: configuration.template,
            params: [...source.params.map((item) => ({ ...item })), dropdown],
            statements: source.statements.map((item) => ({ ...item })),
            events: {},
            def: {
                ...clone(source.def || { type: configuration.nativeBlock, params: [] }),
                type: configuration.customType,
                params: [...defaultParams, 'default'],
            },
            pyHelpDef: source.pyHelpDef
                ? {
                      ...clone(source.pyHelpDef),
                      type: configuration.customType,
                      params: [...pyHelpParams, 'default'],
                  }
                : undefined,
            paramsKeyMap: {
                ...(source.paramsKeyMap || {}),
                ENTRYROOT_FLOW_MODE: source.params.length,
            },
            func(sprite, script) {
                if (configuration.kind === 'frame') {
                    if (modeOf(script, configuration) === configuration.selected) {
                        applyFrameValues(sprite, script, configuration);
                    }
                    return Reflect.apply(source.func, this, [sprite, script]);
                }

                if (configuration.kind === 'adapter' || modeOf(script, configuration) !== 'scaled') {
                    return Reflect.apply(source.func, this, [sprite, script]);
                }
                if (['repeat_basic', 'repeat_inf', 'repeat_while_true'].includes(configuration.nativeBlock)) {
                    if (repeatProvider?.live && repeatProvider.handles(configuration)) {
                        liveRepeat ||= repeatProvider.live({
                            choices: activeChoices,
                            stateValue,
                            frameCalc,
                            frameScope,
                            repeatConditionAllows,
                        });
                        return liveRepeat(sprite, script, configuration, scaledRepeat);
                    }
                    return scaledRepeat(sprite, script, configuration, this.executor);
                }
                if (configuration.nativeBlock === 'wait_second') {
                    return scaledWait(sprite, script, configuration);
                }
                return Reflect.apply(source.func, this, [sprite, script]);
            },
        };
        Object.defineProperty(schema, '__entryRootFlowChoice', {
            value: Object.freeze({
                contract: CONTRACT,
                nativeBlock: configuration.nativeBlock,
                capability: configuration.capability,
                kind: configuration.kind || 'scale',
                ownerKey: configuration.ownerKey,
            }),
        });
        Entry.block[configuration.customType] = schema;
        installedTypes.add(configuration.customType);
        return true;
    };

    const LEGACY_FLOW_TYPE = /^entryroot_flow_[0-9a-f]{24}_([a-z][a-z0-9_]*)$/;
    const scaleType = ({ ownerKey, capability, nativeBlock }) =>
        'entryroot_flow_' +
        stableHex([ownerKey, capability, nativeBlock].join('\u0000')).slice(0, 24) +
        '_' +
        nativeBlock;
    const legacyChoiceFor = (node) => {
        const type = String(node?.type || '');
        const match = LEGACY_FLOW_TYPE.exec(type);
        if (!match || choices.has(type) || globalThis.Entry?.block?.[type] || !Array.isArray(node.params))
            return null;
        for (const configuration of choices.values()) {
            if (configuration.nativeBlock !== match[1]) continue;
            if (configuration.kind === 'adapter' || node.params.length !== configuration.modeIndex + 1)
                return null;
            const mode = node.params[configuration.modeIndex];
            return mode === 'default' ||
                mode === (configuration.kind === 'frame' ? configuration.selected : 'scaled')
                ? configuration
                : null;
        }
        return null;
    };

    // 저장된 흐름 블록의 형식을 식별한 뒤 현재 형식으로 옮긴다.
    const renameLegacyFlowTypes = (project) => {
        let renamed = 0;
        const visit = (value) => {
            if (Array.isArray(value)) {
                value.forEach(visit);
                return;
            }
            if (!value || typeof value !== 'object') return;
            const configuration = legacyChoiceFor(value);
            if (configuration) {
                value.type = configuration.customType;
                renamed += 1;
            }
            if (Array.isArray(value.params)) visit(value.params);
            if (Array.isArray(value.statements)) visit(value.statements);
        };
        const rewrite = (holder, key) => {
            const current = holder?.[key];
            const text = typeof current === 'string' ? current : null;
            if (text !== null && !text.includes('entryroot_flow_')) return holder;
            let parsed;
            try {
                parsed = text !== null ? JSON.parse(text) : clone(current);
            } catch {
                return holder;
            }
            const before = renamed;
            visit(parsed);
            if (renamed === before) return holder;
            return { ...holder, [key]: text !== null ? JSON.stringify(parsed) : parsed };
        };
        if (!project || !Array.isArray(project.objects) || !Array.isArray(project.functions)) {
            return { project, renamed };
        }
        const objects = project.objects.map((object) => rewrite(object, 'script'));
        const functions = project.functions.map((model) => rewrite(model, 'content'));
        return renamed ? { project: { ...project, objects, functions }, renamed } : { project, renamed };
    };

    const historicalIdentity = (descriptor, source) => {
        const current = contextIdentity(descriptor.configuration, descriptor.role);
        const content = typeof source.content === 'string' ? JSON.parse(source.content) : source.content;
        const root = content[0][0];
        const prefix = JSON.stringify(root.params).match(/"(ersfc[0-9a-f]{20})(?:mode|body|count)"/)?.[1];
        const blockPrefix = String(root.id).slice(0, 20);
        if (!prefix || !/^ers0[0-9a-f]{16}$/.test(blockPrefix)) {
            throw new Error('ENTRY_FLOW_HELPER_SIGNATURE');
        }
        const identity = { blockPrefix };
        for (const [key, id] of Object.entries(current)) {
            identity[key] = id
                .replace(current.functionId, source.id)
                .replace(current.creditId.slice(0, 25), prefix);
        }
        return identity;
    };
    const flowHelper = /^ers0[0-9a-f]{48}cadr$/;
    const localCredit = /_ertr[0-9a-f]{48}credit$/;

    const hasSavedRepeat = (functions, variables) =>
        functions.some(
            (f) => flowHelper.test(f?.id) || f?.localVariables?.some?.((v) => localCredit.test(v?.id)),
        ) || variables.some((v) => /^ersfc[0-9a-f]{20}credit$/.test(v?.id_ ?? v?.id));
    const savedSelections = (project) => {
        const functions = project?.functions || [];
        const match = (code) =>
            FRAME_SAVED_MARK.test(typeof code === 'string' ? code : JSON.stringify(code ?? null));
        return {
            repeat: hasSavedRepeat(functions, project?.variables || []),
            frame:
                (project?.objects || []).some((o) => match(o?.script)) ||
                functions.some((f) => match(f?.content)),
        };
    };

    const helperScope = (project, writing) => {
        let last = -1;
        for (const fn of project.functions) {
            if (!writing && fn?.localVariables?.length) {
                for (const v of fn.localVariables) {
                    const scoped = /_ertr[0-9a-f]{40}ef10([0-9a-f]{4})credit$/.exec(v?.id);
                    if (!scoped) continue;
                    const token = scoped[0].slice(5, -6);
                    const code = typeof fn.content === 'string' ? fn.content : JSON.stringify(fn.content);
                    if (code?.includes(token + '"')) last = Math.max(last, parseInt(scoped[1], 16));
                }
            }
            if (!flowHelper.test(fn?.id)) continue;
            const match = /ef10([0-9a-f]{4})cadr$/.exec(fn.id);
            last = Math.max(last, match ? parseInt(match[1], 16) : 0);
        }
        const group = last + Number(writing);
        if (group <= 0) return { hash: stableHex, identity: contextIdentity, tag: '' };
        if (group > 65535) throw new Error('ENTRY_FLOW_GROUP_EXHAUSTED');
        const tag = 'ef10' + group.toString(16).padStart(4, '0');
        const hash = (value) => {
            const key = stableHex(tag + '/' + value);

            const first = (parseInt(key.slice(0, 8), 16) ^ parseInt(key.slice(-8), 16)) >>> 0;
            return first.toString(16).padStart(8, '0') + key.slice(8, -8) + tag;
        };
        const identity = (conf, role, slot) => contextIdentity(conf, role, slot, hash);
        return { hash, identity, tag };
    };
    const compiler = (
        sourceProject,
        classic = false,
        replay = null,
        current = true,
        board = null,
        choices = activeChoices,
        scope = null,
    ) => {
        const Entry = globalThis.Entry;
        if (
            !sourceProject ||
            !Array.isArray(sourceProject.objects) ||
            !Array.isArray(sourceProject.functions) ||
            !Array.isArray(sourceProject.variables)
        ) {
            return { artifact: sourceProject, detail: { status: 'UNCHANGED', choices: 0 } };
        }

        const project = {
            ...sourceProject,
            objects: sourceProject.objects.map((object) => ({ ...object })),
            functions: sourceProject.functions.map((model) => ({ ...model })),
            variables: [...sourceProject.variables],
        };
        const group = scope || helperScope(sourceProject, true);
        let serial = 0;
        const contexts = new Map();
        const bodyCases = new Map();
        let selectedRepeats = 0;
        let selectedWaits = 0;
        let selectedFrames = 0;
        let defaults = 0;
        const canonicalCache = new WeakMap();
        const frameLookup = frameArtifactLookup(project);

        const scaleAddress = (configuration) =>
            frameLookup.moved?.(configuration.scaleEntryId)
                ? frameLookup.locate(configuration.scaleEntryId, configuration.scaleIndex)
                : null;
        let frameObjectId = null;

        const contextFor = (configuration, role) => {
            const key = `${configuration.ownerKey}\u0000${configuration.capability}\u0000${role}`;
            if (contexts.has(key)) return contexts.get(key);
            const context = {
                configuration,
                role,
                ...(replay?.get(configuration.customType + '/' + role) ||
                    group.identity(configuration, role)),
            };
            contexts.set(key, context);
            return context;
        };
        const serialFor = (context) =>
            (context.serial === undefined ? serial++ : context.serial++).toString(36);
        const raw = (context, type, params = [], statements = [], fixedId = null) =>
            generated(
                fixedId || `${context.blockPrefix || context.functionId.slice(0, 20)}b${serialFor(context)}`,
                type,
                params,
                statements,
            );
        const defaultsFor = (schema) =>
            (schema.params || []).map((item, index) => {
                try {
                    return clone(schema.def?.params?.[index] ?? item?.value ?? null);
                } catch {
                    return null;
                }
            });
        const emit = (context, type, args = {}, branches = {}, fixedId = null) => {
            const schema = Entry?.block?.[type];
            if (!schema || !Array.isArray(schema.params) || !Array.isArray(schema.statements)) {
                throw new Error('ENTRY_FLOW_CHOICE_SCHEMA_MISSING');
            }
            const params = defaultsFor(schema);
            for (const [name, value] of Object.entries(args)) {
                const index = schema.paramsKeyMap?.[name];
                if (!Number.isInteger(index)) throw new Error('ENTRY_FLOW_CHOICE_INPUT_CHANGED');
                params[index] = value;
            }
            const statements = schema.statements.map(() => []);
            for (const [name, value] of Object.entries(branches)) {
                const mapped = schema.statementsKeyMap?.[name];
                const index = Number.isInteger(mapped)
                    ? mapped
                    : name === 'DO' && statements.length === 1
                      ? 0
                      : undefined;
                if (!Number.isInteger(index) || !Array.isArray(value)) {
                    throw new Error('ENTRY_FLOW_CHOICE_BRANCH_CHANGED');
                }
                statements[index] = value;
            }
            return raw(context, type, params, statements, fixedId);
        };
        const num = (context, value) => raw(context, 'number', [String(value)]);
        const param = (context, id) => raw(context, `stringParam_${id}`);
        const read = (context) => {
            const config = context.configuration;
            const addr = scaleAddress(config);
            return (addr?.kind ?? config.scaleKind) === 'list'
                ? emit(context, 'value_of_index_from_list', {
                      LIST: addr?.id ?? config.scaleEntryId,
                      INDEX: num(context, addr?.index ?? config.scaleIndex),
                  })
                : emit(context, 'get_variable', { VARIABLE: config.scaleEntryId });
        };
        const change = (context, id, value) =>
            emit(context, 'change_variable', {
                VARIABLE: id,
                VALUE: value,
            });
        const local = (context, id) => emit(context, 'get_func_variable', { VARIABLE: id });
        const setLocal = (context, id, value) =>
            emit(context, 'set_func_variable', {
                VARIABLE: id,
                VALUE: value,
            });
        const calc = (context, left, operator, right) =>
            emit(context, 'calc_basic', {
                LEFTHAND: left,
                OPERATOR: operator,
                RIGHTHAND: right,
            });
        const operation = (context, value, operator) =>
            emit(context, 'calc_operation', {
                LEFTHAND: value,
                VALUE: operator,
            });
        const compare = (context, left, operator, right) =>
            emit(context, 'boolean_basic_operator', { LEFTHAND: left, OPERATOR: operator, RIGHTHAND: right });
        const logical = (context, left, operator, right) =>
            emit(context, 'boolean_and_or', {
                LEFTHAND: left,
                OPERATOR: operator,
                RIGHTHAND: right,
            });
        const when = (context, condition, body, fixedId = null) =>
            emit(context, '_if', { BOOL: condition }, { DO: body }, fixedId);
        const listRead = (context, listId, index) =>
            emit(context, 'value_of_index_from_list', {
                LIST: listId,
                INDEX: index,
            });
        const listAdd = (context, listId, value) =>
            emit(context, 'add_value_to_list', {
                LIST: listId,
                VALUE: value,
            });
        const listSet = (context, listId, index, value) =>
            emit(context, 'change_value_list_index', { LIST: listId, INDEX: index, DATA: value });
        const functionCall = (context, values, source = null) =>
            generated(
                source?.id ||
                    `${context.blockPrefix || context.functionId.slice(0, 20)}c${serialFor(context)}`,
                `func_${context.functionId}`,
                [...values, null],
                [],
                source,
            );
        const mode = (context) => param(context, context.modeParamId);
        const tokenParam = (context) => param(context, context.tokenParamId);
        const bodyParam = (context) => param(context, context.bodyParamId);
        const countParam = (context) => param(context, context.countParamId);
        const token = (context) => local(context, context.localTokenId);
        const flow = (context) => listRead(context, context.flowId, token(context));
        const credit = (context) => listRead(context, context.creditId, token(context));
        const remaining = (context) => listRead(context, context.remainingId, token(context));
        const prepared = (context) => listRead(context, context.preparedId, token(context));
        const applied = (context) => listRead(context, context.appliedId, token(context));
        const currentX = (context) => emit(context, 'get_x_coordinate');
        const currentY = (context) => emit(context, 'get_y_coordinate');
        const currentAngle = (context, operator) =>
            emit(context, 'get_rotation_direction', {
                OPERATOR: operator,
            });
        const setPosition = (context, x, y) =>
            emit(context, 'locate_xy', {
                VALUE1: x,
                VALUE2: y,
            });
        const setAngle = (context, type, value) => emit(context, type, { VALUE: value });
        const motionValue = (context, id) => listRead(context, id, token(context));
        const setMotionValue = (context, id, value) => listSet(context, id, token(context), value);

        const rewriteFlowControl = (sequence, context, loopDepth = 0) =>
            (sequence || []).flatMap((node) => {
                if (!node || typeof node !== 'object') return [node];
                if (!loopDepth && ['continue_repeat', 'stop_repeat'].includes(node.type)) {
                    return [
                        listSet(
                            context,
                            context.flowId,
                            token(context),
                            num(context, node.type === 'stop_repeat' ? 2 : 1),
                        ),
                        emit(context, 'stop_object', { TARGET: 'thisThread' }),
                    ];
                }
                const next = clone(node);
                const nested = ['repeat_basic', 'repeat_inf', 'repeat_while_true'].includes(next.type)
                    ? loopDepth + 1
                    : loopDepth;
                next.statements = (next.statements || []).map((body) =>
                    rewriteFlowControl(body, context, nested),
                );
                return [next];
            });
        const dispatch = (context, indices) => {
            if (indices.length === 1) {
                const index = indices[0];
                return [
                    when(
                        context,
                        context.portable
                            ? emit(context, 'True')
                            : compare(context, bodyParam(context), 'EQUAL', num(context, index)),
                        context.portable
                            ? bodyCases.get(context.functionId)[index]
                            : rewriteFlowControl(bodyCases.get(context.functionId)[index], context),
                        `ersfc-body-${index}${group.tag}`,
                    ),
                ];
            }
            const split = Math.ceil(indices.length / 2);
            const left = indices.slice(0, split);
            const right = indices.slice(split);
            return [
                emit(
                    context,
                    'if_else',
                    {
                        BOOL: compare(
                            context,
                            bodyParam(context),
                            'LESS_OR_EQUAL',
                            num(context, left.at(-1)),
                        ),
                    },
                    {
                        STACK_IF: dispatch(context, left),
                        STACK_ELSE: dispatch(context, right),
                    },
                ),
            ];
        };
        const field = (context, definitions) => {
            let tail = null;
            for (let index = definitions.length - 1; index >= 0; index -= 1) {
                const definition = definitions[index];
                const input = definition.id
                    ? raw(context, 'function_field_string', [
                          { id: definition.id, type: `stringParam_${definition.id}`, params: [] },
                          tail,
                      ])
                    : tail;
                tail = raw(context, 'function_field_label', [index ? ' ' : definition.label, input]);
            }
            return tail;
        };
        const model = (context, inputs, locals, body, name) => ({
            id: context.functionId,
            ...(inputs.length && name ? { name } : {}),
            type: 'normal',
            useLocalVariables: locals.length > 0,
            localVariables: locals,
            content: JSON.stringify([
                [
                    raw(
                        context,
                        'function_create',
                        [field(context, inputs.length ? inputs : [{ label: name }]), null],
                        [body],
                    ),
                ],
            ]),
        });
        const resource = (id, name, type) => ({
            id,
            name,
            variableType: type,
            ...(type === 'list' ? { array: [] } : { value: 0 }),
            object: null,
            visible: false,
            isCloud: false,
            isRealTime: false,
            cloudDate: false,
            x: 0,
            y: 0,
        });
        const ensureResource = (candidate) => {
            const current = project.variables.find((item) => String(item?.id) === candidate.id);
            if (current) {
                if (current.variableType !== candidate.variableType) {
                    throw new Error('ENTRY_FLOW_CHOICE_RESOURCE_COLLISION');
                }
                return;
            }
            project.variables.push(candidate);
        };
        const ensureFunction = (candidate) => {
            const current = project.functions.find((item) => String(item?.id) === candidate.id);
            if (current) {
                if (JSON.stringify(current) !== JSON.stringify(candidate)) {
                    throw new Error('ENTRY_FLOW_CHOICE_FUNCTION_COLLISION');
                }
                return;
            }
            project.functions.push(candidate);
        };
        const ensureScale = (configuration) => {
            if (scaleAddress(configuration)) return;
            const current = project.variables.find((item) => String(item?.id) === configuration.scaleEntryId);
            if (current) return;
            const candidate = clone(configuration.scaleModel);
            if (!candidate || String(candidate.id) !== configuration.scaleEntryId) {
                throw new Error('ENTRY_FLOW_CHOICE_SCALE_MISSING');
            }
            project.variables.push(candidate);
        };

        const portable =
            !classic && repeatProvider
                ? repeatProvider.create({
                      project,
                      choices,
                      contextIdentity: group.identity,
                      contextFor,
                      emit,
                      num,
                      read,
                      local,
                      setLocal,
                      param,
                      current,
                      source: sourceProject,
                      calc,
                      compare,
                      operation,
                      when,
                      model,
                      resource,
                      ensureResource,
                      generated,
                      stableHex: group.hash,
                      functionCall,
                      dispatch,
                      ensureFunction,
                      board,
                      tag: group.tag,
                      isHelper: (id) => flowHelper.test(id),
                  })
                : null;
        const rewriteNode = (node) => {
            if (!node || typeof node !== 'object') return node;
            const held = group.alreadyOpen?.get(node.type)?.has(node.id);
            let configuration =
                !held &&
                (choices.get(String(node.type || '')) || (!group.recovering && legacyChoiceFor(node)));
            if (group.recovering && configuration && !acceptsStored(node, configuration))
                configuration = null;
            if (Array.isArray(node._backupParams)) node._backupParams = node._backupParams.map(rewriteNode);
            const origin = !scope && defaultOrigins.get(String(node.id || ''));
            const selected = !configuration
                ? null
                : configuration.kind === 'adapter'
                  ? 'default'
                  : node.params?.[configuration.modeIndex] || 'default';
            let nativeDefault = null;
            if (configuration && selected === 'default') {
                node.type = configuration.nativeBlock;
                node.params = (node.params || [])
                    .slice(0, configuration.modeIndex)
                    .map((value) => (value && typeof value === 'object' ? rewriteNode(value) : value));
                node.statements = (node.statements || []).map((body) => body.map(rewriteNode));
                nativeDefault = node;
            }
            if (origin) {
                let native = null;
                const comparable = Boolean(configuration) || node.type === origin.nativeBlock;
                if (nativeDefault) native = nativeDefault;
                else if (node.type === origin.nativeBlock) {
                    native = node;
                }
                if (
                    native &&
                    (blockContentString(native) === origin.contentString ||
                        blockContentCanonical(native, canonicalCache) === origin.contentCanonical)
                ) {
                    defaults += 1;

                    if (
                        native.x === origin.model.x &&
                        native.y === origin.model.y &&
                        Object.hasOwn(native, 'x') === Object.hasOwn(origin.model, 'x') &&
                        Object.hasOwn(native, 'y') === Object.hasOwn(origin.model, 'y')
                    ) {
                        canonicalCache.set(native, origin.canonical);
                    }
                    return native;
                }

                if (comparable) {
                    if (compilerCacheFacts.mismatches.length < 8) {
                        compilerCacheFacts.mismatches.push(
                            Object.freeze({
                                id: String(node.id || ''),
                                type: String(node.type || ''),
                                nativeBlock: origin.nativeBlock,
                                difference: firstContentDifference(native, origin.model),
                            }),
                        );
                    }
                    const id = String(node.id || '');
                    defaultOrigins.delete(id);

                    invalidateCompilerCacheForToken(id, 'default-mismatch');
                }
            }
            if (configuration) {
                const modeIndex = configuration.modeIndex;
                if (selected === 'default') {
                    defaults += 1;
                    return nativeDefault;
                }
                if (configuration.kind === 'frame') {
                    if (selected !== configuration.selected) {
                        throw new Error('ENTRY_FLOW_CHOICE_VALUE_INVALID');
                    }
                    const id = String(node.id ?? '');
                    if (!id) throw new Error('ENTRY_FLOW_CHOICE_BLOCK_ID_MISSING');
                    node.type = configuration.nativeBlock;
                    node.params = (node.params || [])
                        .slice(0, modeIndex)
                        .map((value) => (value && typeof value === 'object' ? rewriteNode(value) : value));
                    configuration.inputs.forEach((input, order) => {
                        node.params[input.index] = frameInput(
                            node.params[input.index],
                            id,
                            order,
                            input,
                            frameObjectId,
                            frameLookup,
                        );
                    });
                    node.statements = (node.statements || []).map((body) => body.map(rewriteNode));
                    selectedFrames += 1;
                    return node;
                }
                if (selected !== 'scaled') throw new Error('ENTRY_FLOW_CHOICE_VALUE_INVALID');
                ensureScale(configuration);
                if (configuration.nativeBlock === 'wait_second') {
                    const context = contextFor(configuration, 'wait');
                    selectedWaits += 1;
                    return functionCall(context, [rewriteNode(clone(node.params?.[0]))], node);
                }
                if (['repeat_basic', 'repeat_inf', 'repeat_while_true'].includes(configuration.nativeBlock)) {
                    if (configuration.nativeBlock !== 'repeat_inf') {
                        node.params[0] = rewriteNode(node.params[0]);
                    }
                    const inline = portable?.inline(node, configuration, rewriteNode);
                    if (inline) {
                        selectedRepeats += 1;
                        return inline;
                    }
                    const context =
                        portable?.select(node, configuration) ||
                        contextFor(configuration, flowRole(configuration.nativeBlock));

                    const bodies = bodyCases.get(context.functionId) || [];
                    bodyCases.set(context.functionId, bodies);
                    const bodyIndex = bodies.push(null) - 1;
                    let body = clone(node.statements?.[0] || []).map(rewriteNode);
                    if (context.portable && portable.prepareBody) body = portable.prepareBody(context, body);
                    if (configuration.nativeBlock === 'repeat_while_true') {
                        const option = node.params?.[1];
                        if (!['until', 'while'].includes(option)) {
                            throw new Error('ENTRY_FLOW_CHOICE_CONDITION_INVALID');
                        }
                        const stop = context.portable
                            ? portable.endCondition(context)
                            : [
                                  emit(
                                      context,
                                      'change_value_list_index',
                                      {
                                          LIST: context.flowId,
                                          INDEX: token(context),
                                          DATA: num(context, 2),
                                      },
                                      {},
                                      `ersfc-condition-stop-${bodyIndex}`,
                                  ),
                                  emit(
                                      context,
                                      'stop_object',
                                      {
                                          TARGET: 'thisThread',
                                      },
                                      {},
                                      `ersfc-condition-thread-${bodyIndex}`,
                                  ),
                              ];
                        body = [
                            emit(
                                context,
                                'if_else',
                                {
                                    BOOL: clone(node.params?.[0]),
                                },
                                option === 'until'
                                    ? {
                                          STACK_IF: stop,
                                          STACK_ELSE: body,
                                      }
                                    : {
                                          STACK_IF: body,
                                          STACK_ELSE: stop,
                                      },
                                `ersfc-condition-${option}-${bodyIndex}${group.tag}`,
                            ),
                        ];
                    }
                    bodies[bodyIndex] = body;
                    selectedRepeats += 1;
                    if (context.portable) return portable.call(context, bodyIndex, node);
                    return functionCall(
                        context,
                        [
                            num(context, 0),
                            num(context, 0),
                            num(context, bodyIndex),
                            configuration.nativeBlock === 'repeat_basic'
                                ? clone(node.params?.[0])
                                : num(context, -1),
                        ],
                        node,
                    );
                }
                throw new Error('ENTRY_FLOW_CHOICE_NATIVE_UNSUPPORTED');
            }
            if (Array.isArray(node.params)) node.params = node.params.map(rewriteNode);
            if (Array.isArray(node.statements))
                node.statements = node.statements.map((body) => body.map(rewriteNode));
            return node;
        };
        let previousObjectId;
        const rewriteScripts = (value) => {
            portable?.prepare(value || [], frameObjectId, previousObjectId);
            const next = (value || []).map((thread) => thread.map(rewriteNode));
            return portable?.arrange?.(next) ?? next;
        };
        const rewriteSerialized = (value, key) => {
            if (scope) {
                return value.includes('entryroot_flow_')
                    ? JSON.stringify(rewriteScripts(JSON.parse(value)))
                    : value;
            }
            const cached = cachedDefaultScript(key);
            if (cached?.source === value) {
                compilerCacheFacts.exactHits += 1;
                defaults += cached.defaults;
                return cached.output;
            }
            if (!scriptMayNeedRewrite(value)) {
                compilerCacheFacts.irrelevant += 1;

                rememberDefaultScript(key, value, null, value, 0);
                return value;
            }
            const parsed = JSON.parse(value);
            const normalized = coordinateIndependentScript(parsed);
            if (cached?.normalized === normalized) {
                compilerCacheFacts.coordinateHits += 1;
                const output = JSON.stringify(applyThreadCoordinates(JSON.parse(cached.output), parsed));
                defaults += cached.defaults;
                rememberDefaultScript(key, value, normalized, output, cached.defaults);
                return output;
            }
            compilerCacheFacts.misses += 1;
            const repeatsBefore = selectedRepeats;
            const waitsBefore = selectedWaits;
            const framesBefore = selectedFrames;
            const defaultsBefore = defaults;
            const output = JSON.stringify(rewriteScripts(parsed));

            if (
                selectedRepeats === repeatsBefore &&
                selectedWaits === waitsBefore &&
                selectedFrames === framesBefore
            ) {
                rememberDefaultScript(key, value, normalized, output, defaults - defaultsBefore);
            }
            return output;
        };
        for (const [index, object] of project.objects.entries()) {
            const string = typeof object.script === 'string';
            previousObjectId = frameObjectId;
            frameObjectId = object.id === undefined ? null : String(object.id);
            object.script = string
                ? rewriteSerialized(object.script, `object:${object.id || index}`)
                : rewriteScripts(clone(object.script));
        }
        frameObjectId = null;
        for (const [index, functionModel] of project.functions.slice().entries()) {
            portable?.enterFunction(functionModel);
            const string = typeof functionModel.content === 'string';
            functionModel.content = string
                ? rewriteSerialized(functionModel.content, `function:${functionModel.id || index}`)
                : rewriteScripts(clone(functionModel.content));
        }

        for (const context of contexts.values()) {
            if (context.role === 'wait') {
                const durationId = `${context.functionId}_duration`;
                const elapsedId = `${context.functionId}_elapsed`;
                const duration = () => local(context, durationId);
                const elapsed = () => local(context, elapsedId);
                const body = [
                    setLocal(context, durationId, param(context, context.countParamId)),
                    setLocal(context, elapsedId, num(context, 0)),
                    emit(
                        context,
                        'repeat_while_true',
                        {
                            BOOL: compare(context, elapsed(), 'GREATER_OR_EQUAL', duration()),
                            OPTION: 'until',
                        },
                        {
                            DO: [
                                when(context, compare(context, read(context), 'GREATER', num(context, 0)), [
                                    setLocal(
                                        context,
                                        elapsedId,
                                        calc(
                                            context,
                                            elapsed(),
                                            'PLUS',
                                            calc(context, num(context, WAIT_SECONDS), 'MULTI', read(context)),
                                        ),
                                    ),
                                ]),
                                emit(context, 'wait_second', { SECOND: num(context, WAIT_SECONDS) }),
                            ],
                        },
                    ),
                ];
                ensureFunction(
                    model(
                        context,
                        [{ id: context.countParamId, label: 'EntryRoot 조절 대기 ' }],
                        [
                            { id: durationId, name: '대기 시간', value: '0' },
                            { id: elapsedId, name: '흐른 시간', value: '0' },
                        ],
                        body,
                        'EntryRoot 조절 대기',
                    ),
                );
                continue;
            }
            const bodies = bodyCases.get(context.functionId) || [];
            if (!bodies.length) continue;
            if (context.portable) {
                ensureFunction(portable.build(context, bodies.length));
                continue;
            }
            ensureResource(resource(context.counterId, 'EntryRoot 반복 호출 번호', 'variable'));
            ensureResource(resource(context.flowId, 'EntryRoot 반복 흐름', 'list'));
            ensureResource(resource(context.creditId, 'EntryRoot 반복 진행량', 'list'));
            ensureResource(resource(context.remainingId, 'EntryRoot 반복 남은 횟수', 'list'));
            ensureResource(resource(context.preparedId, 'EntryRoot 반복 표시 준비', 'list'));
            ensureResource(resource(context.appliedId, 'EntryRoot 반복 표시 비율', 'list'));
            ensureResource(resource(context.startXId, 'EntryRoot 반복 시작 X', 'list'));
            ensureResource(resource(context.startYId, 'EntryRoot 반복 시작 Y', 'list'));
            ensureResource(resource(context.startRotationId, 'EntryRoot 반복 시작 회전', 'list'));
            ensureResource(resource(context.startDirectionId, 'EntryRoot 반복 시작 방향', 'list'));
            ensureResource(resource(context.targetXId, 'EntryRoot 반복 목표 X', 'list'));
            ensureResource(resource(context.targetYId, 'EntryRoot 반복 목표 Y', 'list'));
            ensureResource(resource(context.targetRotationId, 'EntryRoot 반복 목표 회전', 'list'));
            ensureResource(resource(context.targetDirectionId, 'EntryRoot 반복 목표 방향', 'list'));
            const modeIs = (value) => compare(context, mode(context), 'EQUAL', num(context, value));
            const isFinite = finiteRepeat(context.configuration);
            const active = () =>
                logical(
                    context,
                    compare(context, flow(context), 'NOT_EQUAL', num(context, 2)),
                    'AND',
                    logical(
                        context,
                        compare(context, remaining(context), 'NOT_EQUAL', num(context, 0)),
                        'OR',
                        compare(context, prepared(context), 'EQUAL', num(context, 1)),
                    ),
                );
            const interpolate = (startId, targetId, ratio) =>
                calc(
                    context,
                    motionValue(context, startId),
                    'PLUS',
                    calc(
                        context,
                        calc(context, motionValue(context, targetId), 'MINUS', motionValue(context, startId)),
                        'MULTI',
                        ratio,
                    ),
                );
            const motionIncrement = (startId, targetId, ratio) =>
                calc(
                    context,
                    calc(context, motionValue(context, targetId), 'MINUS', motionValue(context, startId)),
                    'MULTI',
                    calc(context, ratio, 'MINUS', applied(context)),
                );
            const applyMotion = (ratio) => [
                setPosition(
                    context,
                    calc(
                        context,
                        currentX(context),
                        'PLUS',
                        motionIncrement(context.startXId, context.targetXId, ratio),
                    ),
                    calc(
                        context,
                        currentY(context),
                        'PLUS',
                        motionIncrement(context.startYId, context.targetYId, ratio),
                    ),
                ),
                setAngle(
                    context,
                    'rotate_absolute',
                    calc(
                        context,
                        currentAngle(context, 'ROTATION'),
                        'PLUS',
                        motionIncrement(context.startRotationId, context.targetRotationId, ratio),
                    ),
                ),
                setAngle(
                    context,
                    'direction_absolute',
                    calc(
                        context,
                        currentAngle(context, 'DIRECTION'),
                        'PLUS',
                        motionIncrement(context.startDirectionId, context.targetDirectionId, ratio),
                    ),
                ),
                listSet(context, context.appliedId, token(context), ratio),
            ];
            const restoreMotion = () => [
                setPosition(
                    context,
                    motionValue(context, context.startXId),
                    motionValue(context, context.startYId),
                ),
                setAngle(context, 'rotate_absolute', motionValue(context, context.startRotationId)),
                setAngle(context, 'direction_absolute', motionValue(context, context.startDirectionId)),
            ];
            const prepareMotion = () => [
                listSet(context, context.flowId, token(context), num(context, 0)),
                setMotionValue(context, context.startXId, currentX(context)),
                setMotionValue(context, context.startYId, currentY(context)),
                setMotionValue(context, context.startRotationId, currentAngle(context, 'ROTATION')),
                setMotionValue(context, context.startDirectionId, currentAngle(context, 'DIRECTION')),
                functionCall(context, [
                    num(context, 2),
                    token(context),
                    bodyParam(context),
                    countParam(context),
                ]),
                setMotionValue(context, context.targetXId, currentX(context)),
                setMotionValue(context, context.targetYId, currentY(context)),
                setMotionValue(context, context.targetRotationId, currentAngle(context, 'ROTATION')),
                setMotionValue(context, context.targetDirectionId, currentAngle(context, 'DIRECTION')),
                ...restoreMotion(),
                listSet(context, context.appliedId, token(context), num(context, 0)),
                listSet(context, context.preparedId, token(context), num(context, 1)),
                ...(isFinite
                    ? [
                          listSet(
                              context,
                              context.remainingId,
                              token(context),
                              calc(context, remaining(context), 'MINUS', num(context, 1)),
                          ),
                      ]
                    : []),
            ];
            const advanceMotion = () =>
                emit(
                    context,
                    'if_else',
                    {
                        BOOL: compare(context, credit(context), 'GREATER_OR_EQUAL', num(context, 1)),
                    },
                    {
                        STACK_IF: [
                            ...applyMotion(num(context, 1)),
                            listSet(
                                context,
                                context.creditId,
                                token(context),
                                calc(context, credit(context), 'MINUS', num(context, 1)),
                            ),
                            listSet(context, context.preparedId, token(context), num(context, 0)),
                            when(context, compare(context, remaining(context), 'EQUAL', num(context, 0)), [
                                listSet(context, context.flowId, token(context), num(context, 2)),
                            ]),
                            when(
                                context,
                                logical(
                                    context,
                                    compare(context, credit(context), 'GREATER', num(context, 0)),
                                    'AND',
                                    active(),
                                ),
                                [
                                    functionCall(context, [
                                        num(context, 1),
                                        token(context),
                                        bodyParam(context),
                                        countParam(context),
                                    ]),
                                ],
                            ),
                        ],
                        STACK_ELSE: applyMotion(credit(context)),
                    },
                );
            const settleStoppedMotion = () =>
                emit(
                    context,
                    'if_else',
                    {
                        BOOL: compare(context, flow(context), 'EQUAL', num(context, 2)),
                    },
                    {
                        STACK_IF: [
                            ...applyMotion(num(context, 1)),
                            listSet(context, context.preparedId, token(context), num(context, 0)),
                        ],
                        STACK_ELSE: [advanceMotion()],
                    },
                );
            const body = [
                when(
                    context,
                    modeIs(2),
                    [
                        setLocal(context, context.localTokenId, tokenParam(context)),
                        ...dispatch(
                            context,
                            bodies.map((_, index) => index),
                        ),
                    ],
                    'ersfc-mode-body',
                ),
                when(
                    context,
                    modeIs(1),
                    [
                        setLocal(context, context.localTokenId, tokenParam(context)),
                        when(
                            context,
                            logical(
                                context,
                                compare(context, credit(context), 'GREATER', num(context, 0)),
                                'AND',
                                active(),
                            ),
                            [
                                when(
                                    context,
                                    compare(context, prepared(context), 'EQUAL', num(context, 0)),
                                    prepareMotion(),
                                ),
                                settleStoppedMotion(),
                            ],
                        ),
                    ],
                    'ersfc-mode-step',
                ),
                when(
                    context,
                    modeIs(0),
                    [
                        ...(isFinite
                            ? [
                                  when(
                                      context,
                                      compare(context, countParam(context), 'LESS', num(context, 0)),
                                      [
                                          emit(
                                              context,
                                              'repeat_basic',
                                              {
                                                  VALUE: countParam(context),
                                              },
                                              { DO: [] },
                                          ),
                                      ],
                                  ),
                              ]
                            : []),
                        change(context, context.counterId, num(context, 1)),
                        setLocal(
                            context,
                            context.localTokenId,
                            emit(context, 'get_variable', {
                                VARIABLE: context.counterId,
                            }),
                        ),
                        listAdd(context, context.flowId, num(context, 0)),
                        listAdd(context, context.creditId, num(context, 0)),
                        listAdd(
                            context,
                            context.remainingId,
                            isFinite ? operation(context, countParam(context), 'floor') : num(context, -1),
                        ),
                        listAdd(context, context.preparedId, num(context, 0)),
                        listAdd(context, context.appliedId, num(context, 0)),
                        listAdd(context, context.startXId, currentX(context)),
                        listAdd(context, context.startYId, currentY(context)),
                        listAdd(context, context.startRotationId, currentAngle(context, 'ROTATION')),
                        listAdd(context, context.startDirectionId, currentAngle(context, 'DIRECTION')),
                        listAdd(context, context.targetXId, currentX(context)),
                        listAdd(context, context.targetYId, currentY(context)),
                        listAdd(context, context.targetRotationId, currentAngle(context, 'ROTATION')),
                        listAdd(context, context.targetDirectionId, currentAngle(context, 'DIRECTION')),
                        ...(isFinite
                            ? [
                                  when(
                                      context,
                                      compare(context, remaining(context), 'EQUAL', num(context, 0)),
                                      [listSet(context, context.flowId, token(context), num(context, 2))],
                                  ),
                              ]
                            : []),
                        emit(
                            context,
                            'repeat_inf',
                            {},
                            {
                                DO: [
                                    listSet(
                                        context,
                                        context.creditId,
                                        token(context),
                                        calc(context, credit(context), 'PLUS', read(context)),
                                    ),
                                    when(context, active(), [
                                        functionCall(context, [
                                            num(context, 1),
                                            token(context),
                                            bodyParam(context),
                                            countParam(context),
                                        ]),
                                    ]),
                                    when(context, compare(context, flow(context), 'EQUAL', num(context, 2)), [
                                        emit(context, 'stop_repeat'),
                                    ]),
                                ],
                            },
                        ),
                    ],
                    'ersfc-mode-start',
                ),
            ];
            ensureFunction(
                model(
                    context,
                    [
                        { id: context.modeParamId, label: 'EntryRoot 조절 반복 ' },
                        { id: context.tokenParamId, label: '' },
                        { id: context.bodyParamId, label: '' },
                        { id: context.countParamId, label: '' },
                    ],
                    [{ id: context.localTokenId, name: '호출 토큰', value: '0' }],
                    body,
                    'EntryRoot 조절 반복',
                ),
            );
        }
        if (current && (selectedRepeats || selectedWaits)) portable?.finish?.(sourceProject);
        const total = defaults + selectedRepeats + selectedWaits + selectedFrames;
        return {
            artifact: total ? project : sourceProject,
            detail: {
                status: total ? 'COMPILED' : 'UNCHANGED',
                choices: total,
                defaults,
                repeats: selectedRepeats,
                waits: selectedWaits,
                frames: selectedFrames,
                helpers: project.functions.length - sourceProject.functions.length,
            },
        };
    };

    const editableScripts = (project) =>
        globalThis[Symbol.for('entryroot.block-data.visible-frame/1')]?.strip?.(project) ?? project;

    const openSelections = (project, choices) => {
        const found = new Map();
        const visit = (b) => {
            if (Array.isArray(b)) return b.forEach(visit);
            if (!b || typeof b !== 'object') return;
            if (choices.has(b.type)) {
                if (!found.has(b.type)) found.set(b.type, new Set());
                found.get(b.type).add(b.id);
            }
            visit(b.params);
            visit(b.statements);
            visit(b._backupParams);
        };
        for (const model of [...project.objects, ...project.functions]) {
            const data = model.script ?? model.content;
            if (typeof data !== 'string') visit(data);
            else if (data.includes('entryroot_flow_')) visit(JSON.parse(data));
        }
        return found;
    };
    const projectGroup = (sourceProject, verifyRoundTrip, projectNativeDefaults, choices) => {
        if (
            !sourceProject ||
            !Array.isArray(sourceProject.objects) ||
            !Array.isArray(sourceProject.functions) ||
            !Array.isArray(sourceProject.variables)
        ) {
            return { project: sourceProject, changed: false, code: 'PROJECT_SHAPE_UNSUPPORTED' };
        }
        try {
            const project = clone(sourceProject);
            const group = helperScope(project, false);
            group.alreadyOpen = openSelections(project, choices);
            const retainedHelper = (id) =>
                group.tag && flowHelper.test(id) && !id.endsWith(group.tag + 'cadr');
            const signals = repeatProvider?.stripSignals?.(project, group.hash, group.tag);
            let current = !!signals?.current;
            const removedLocals = new Set();
            const helperIds = new Map();
            const configurations = [...choices.values()];
            const opened = repeatProvider?.openBoard?.(
                project,
                configurations,
                group.hash,
                group.identity,
                group.tag,
            );
            const board = opened?.sites ?? new Map();
            if (signals) board.signals = { ...signals, alreadyOpen: group.alreadyOpen };
            current ||= board.size > 0;
            for (const configuration of configurations) {
                if (!scaledChoice(configuration)) continue;
                for (const descriptor of repeatIdentities(configuration, group.identity)) {
                    helperIds.set(descriptor.identity.functionId, descriptor);
                }
            }
            const models = new Map(project.functions.map((model) => [String(model?.id), model]));

            for (const model of project.functions) {
                const functionId = String(model?.id || '');
                if (
                    retainedHelper(functionId) ||
                    helperIds.has(functionId) ||
                    opened?.helpers.has(functionId) ||
                    !/^ers0[0-9a-f]{48}cadr$/.test(functionId)
                )
                    continue;
                let content;
                try {
                    content = typeof model.content === 'string' ? JSON.parse(model.content) : model.content;
                } catch {
                    continue;
                }
                const nodes = [];
                const collectNodes = (value) => {
                    if (Array.isArray(value)) return value.forEach(collectNodes);
                    if (!value || typeof value !== 'object') return;
                    nodes.push(value);
                    Object.values(value).forEach(collectNodes);
                };
                collectNodes(content);
                const compact = repeatProvider?.identify(model, content, configurations);
                if (compact) {
                    helperIds.set(functionId, {
                        ...compact,
                        portable: true,
                        legacy: true,
                        identity: { functionId },
                    });
                    continue;
                }

                if (
                    model.type === 'normal' &&
                    model.useLocalVariables &&
                    model.localVariables?.length === 2 &&
                    model.localVariables[0]?.id === functionId + '_duration' &&
                    model.localVariables[1]?.id === functionId + '_elapsed'
                ) {
                    const candidates = configurations.filter((c) => c.nativeBlock === 'wait_second');
                    if (candidates.length === 1)
                        helperIds.set(functionId, {
                            configuration: candidates[0],
                            role: 'wait',
                            legacy: true,
                            identity: { functionId },
                        });
                    continue;
                }
                if (
                    !['ersfc-mode-body', 'ersfc-mode-step', 'ersfc-mode-start'].every((id) =>
                        nodes.some((node) => node?.id === id),
                    ) ||
                    !nodes.some((node) => /^ersfc-body-\d+$/.test(String(node?.id || '')))
                ) {
                    continue;
                }
                const conditional = nodes.some((node) =>
                    /^ersfc-condition-(?:until|while)-\d+$/.test(String(node?.id || '')),
                );
                const modeStart = nodes.find((node) => node?.id === 'ersfc-mode-start');
                let finite = false;
                const inspectControl = (value) => {
                    if (Array.isArray(value)) return value.forEach(inspectControl);
                    if (
                        !value ||
                        typeof value !== 'object' ||
                        /^ersfc-body-\d+$/.test(String(value.id || ''))
                    )
                        return;
                    if (value.type === 'repeat_basic') finite = true;
                    Object.values(value).forEach(inspectControl);
                };
                inspectControl(modeStart);
                const nativeBlock = conditional
                    ? 'repeat_while_true'
                    : finite
                      ? 'repeat_basic'
                      : 'repeat_inf';
                const serialized = JSON.stringify(content);
                const candidates = configurations.filter(
                    (configuration) =>
                        configuration.nativeBlock === nativeBlock &&
                        serialized.includes(`\"${configuration.scaleEntryId}\"`),
                );
                if (candidates.length !== 1) continue;
                const resources = {};
                for (const match of serialized.matchAll(
                    /\"(ersfc[0-9a-f]{20}(?:counter|flow|credit|remaining|prepared|applied|startx|starty|startr|startd|targetx|targety|targetr|targetd))\"/g,
                )) {
                    const suffix = match[1].slice(25);
                    resources[suffix] = match[1];
                }
                if (!resources.flow || !resources.counter || !resources.credit) continue;
                const identity = {
                    functionId,
                    localTokenId: model.localVariables?.[0]?.id || `${functionId}_token`,
                    counterId: resources.counter,
                    flowId: resources.flow,
                    creditId: resources.credit,
                    remainingId: resources.remaining,
                    preparedId: resources.prepared,
                    appliedId: resources.applied,
                    startXId: resources.startx,
                    startYId: resources.starty,
                    startRotationId: resources.startr,
                    startDirectionId: resources.startd,
                    targetXId: resources.targetx,
                    targetYId: resources.targety,
                    targetRotationId: resources.targetr,
                    targetDirectionId: resources.targetd,
                };
                helperIds.set(functionId, {
                    configuration: candidates[0],
                    role: flowRole(nativeBlock),
                    identity,
                    legacy: true,
                });
            }
            const repeatBodies = new Map();
            const visit = (value, callback) => {
                if (Array.isArray(value)) return value.forEach((item) => visit(item, callback));
                if (!value || typeof value !== 'object') return;
                callback(value);
                Object.values(value).forEach((item) => visit(item, callback));
            };
            for (const [functionId, descriptor] of helperIds) {
                if (!descriptor.role.startsWith('repeat-') || !models.has(functionId)) continue;
                const content =
                    typeof models.get(functionId).content === 'string'
                        ? JSON.parse(models.get(functionId).content)
                        : models.get(functionId).content;
                const bodies = [];
                let invalid = false;
                visit(content, (node) => {
                    const match = /^ersfc-body-(\d+)(ef10[0-9a-f]{4})?$/.exec(node?.id || '');
                    if (!match || (match[2] || '') !== group.tag) return;
                    const index = Number(match[1]);
                    if (
                        !Number.isSafeInteger(index) ||
                        index > 100000 ||
                        !Array.isArray(node.statements?.[0]) ||
                        bodies[index]
                    )
                        invalid = true;
                    else bodies[index] = clone(node.statements[0]);
                });
                if (!invalid && bodies.length && Object.keys(bodies).length === bodies.length) {
                    repeatBodies.set(functionId, bodies);
                }
            }
            const usedHelpers = opened?.helpers ?? new Set();
            const expanding = new Set();
            const inlineResources = opened?.fields ?? new Set();
            let usedPortable = board.size > 0;
            let projected = board.size;
            let projectedDefaults = 0;
            const nativeChoices = new Map(
                configurations.map((configuration) => [configuration.nativeBlock, configuration]),
            );
            const frameChoices = new Map(
                configurations
                    .filter((configuration) => configuration.kind === 'frame')
                    .map((configuration) => [configuration.nativeBlock, configuration]),
            );
            const frameLookup = frameArtifactLookup(project);
            let frameObjectId = null;
            const numberLiteral = (node) =>
                node?.type === 'number' && Array.isArray(node.params) ? Number(node.params[0]) : Number.NaN;
            const restoreFlowControl = (sequence, descriptor, loopDepth = 0) => {
                const output = [];
                const listSchema = globalThis.Entry?.block?.change_value_list_index;
                const stopSchema = globalThis.Entry?.block?.stop_object;
                for (let index = 0; index < sequence.length; index += 1) {
                    const node = sequence[index];
                    const stop = sequence[index + 1];
                    const listId = node?.params?.[listSchema?.paramsKeyMap?.LIST];
                    const data = node?.params?.[listSchema?.paramsKeyMap?.DATA];
                    const target = stop?.params?.[stopSchema?.paramsKeyMap?.TARGET];
                    if (
                        !loopDepth &&
                        !String(node?.id || '').startsWith('ersfc-condition-') &&
                        node?.type === 'change_value_list_index' &&
                        stop?.type === 'stop_object' &&
                        listId === descriptor.identity.flowId &&
                        target === 'thisThread' &&
                        [1, 2].includes(numberLiteral(data))
                    ) {
                        output.push(
                            generated(
                                node.id,
                                numberLiteral(data) === 2 ? 'stop_repeat' : 'continue_repeat',
                                [null],
                            ),
                        );
                        index += 1;
                        continue;
                    }
                    const next = clone(node);
                    const nested = ['repeat_basic', 'repeat_inf', 'repeat_while_true'].includes(next?.type)
                        ? loopDepth + 1
                        : loopDepth;
                    next.statements = (next.statements || []).map((body) =>
                        restoreFlowControl(body, descriptor, nested),
                    );
                    output.push(next);
                }
                return output;
            };
            const restoreRepeat = (descriptor, node, index, body) => {
                const nativeBlock = descriptor.configuration.nativeBlock;
                const source = globalThis.Entry?.block?.[nativeBlock];
                if (!source || !Array.isArray(source.params)) return null;
                const params = clone(source.def?.params || []);
                while (params.length < source.params.length) params.push(null);
                if (nativeBlock === 'repeat_basic') {
                    params[0] = clone(node.params[descriptor.portable ? 1 : 3]);
                } else if (!descriptor.portable && numberLiteral(node.params[3]) !== -1) {
                    return null;
                }
                let restoredBody = clone(body);
                if (nativeBlock === 'repeat_while_true') {
                    const wrapper = body.length === 1 ? body[0] : null;
                    const match = String(wrapper?.id || '').match(
                        new RegExp(`^ersfc-condition-(until|while)-${index}${group.tag}$`),
                    );
                    const boolIndex = globalThis.Entry?.block?.if_else?.paramsKeyMap?.BOOL;
                    if (
                        !match ||
                        wrapper.type !== 'if_else' ||
                        !Number.isInteger(boolIndex) ||
                        !Array.isArray(wrapper.statements) ||
                        wrapper.statements.length !== 2
                    )
                        return null;
                    const option = match[1];
                    const stopIndex = option === 'until' ? 0 : 1;
                    const bodyIndex = option === 'until' ? 1 : 0;
                    const stop = wrapper.statements[stopIndex];
                    if (!Array.isArray(stop) || stop.length !== 2) return null;
                    if (descriptor.portable) {
                        if (stop[0]?.type !== 'set_func_variable' || stop[1]?.type !== 'stop_repeat')
                            return null;
                    } else if (
                        stop[0]?.id !== `ersfc-condition-stop-${index}` ||
                        stop[0]?.type !== 'change_value_list_index' ||
                        stop[1]?.id !== `ersfc-condition-thread-${index}` ||
                        stop[1]?.type !== 'stop_object'
                    )
                        return null;
                    params[0] = clone(wrapper.params?.[boolIndex]);
                    params[1] = option;
                    restoredBody = clone(wrapper.statements[bodyIndex]);
                }
                if (!descriptor.portable) restoredBody = restoreFlowControl(restoredBody, descriptor);
                else if (repeatProvider?.restoreBody) {
                    restoredBody = repeatProvider.restoreBody(descriptor, node, restoredBody, board);
                }
                params.push('scaled');
                return generated(node.id, descriptor.configuration.customType, params, [restoredBody], node);
            };
            let functionOwner = null;
            const rewrite = (node) => {
                if (!node || typeof node !== 'object') return node;
                const native = nativeChoices.get(node.type);
                const inline = repeatProvider?.recover(node, native, nativeChoices, functionOwner, group.tag);
                if (inline) {
                    current ||= !!inline.current;
                    for (const id of inline.fields) inlineResources.add(id);
                    for (const id of inline.locals || []) removedLocals.add(id);
                    projected += 1;
                    usedPortable = true;
                    return generated(
                        node.id,
                        (inline.config || native).customType,
                        [...(inline.params || node.params), 'scaled'],
                        [inline.body.map(rewrite)],
                        node,
                    );
                }
                const call = String(node.type || '').match(/^func_(.+)$/);
                const descriptor = call ? helperIds.get(call[1]) : null;
                if (
                    descriptor?.role === 'wait' &&
                    Array.isArray(node.params) &&
                    node.params.length === 2 &&
                    node.params[1] === null &&
                    models.has(call[1])
                ) {
                    usedHelpers.add(call[1]);
                    projected += 1;
                    return generated(
                        node.id,
                        descriptor.configuration.customType,
                        [rewrite(clone(node.params[0])), null, 'scaled'],
                        [],
                        node,
                    );
                }
                const localCall =
                    descriptor?.portable &&
                    Array.isArray(node.params) &&
                    node.params.length === (finiteRepeat(descriptor.configuration) ? 3 : 2) &&
                    node.params.at(-1) === null;
                if (
                    localCall ||
                    (descriptor?.role.startsWith('repeat-') &&
                        !descriptor.portable &&
                        Array.isArray(node.params) &&
                        node.params.length === 5 &&
                        numberLiteral(node.params[0]) === 0 &&
                        numberLiteral(node.params[1]) === 0 &&
                        node.params[4] === null)
                ) {
                    const index = numberLiteral(node.params[localCall ? 0 : 2]);
                    const body = repeatBodies.get(call[1])?.[index];
                    if (Number.isInteger(index) && body) {
                        const restored = restoreRepeat(descriptor, node, index, body);
                        if (restored) {
                            usedHelpers.add(call[1]);
                            projected += 1;
                            usedPortable ||= descriptor.portable === true;

                            const expansion = call[1] + ':' + index;
                            if (expanding.has(expansion)) throw new Error('ENTRY_FLOW_RECURSIVE_BODY');
                            expanding.add(expansion);
                            try {
                                return rewrite(restored);
                            } finally {
                                expanding.delete(expansion);
                            }
                        }
                    }
                }
                const frameConfiguration = frameChoices.get(String(node.type || ''));
                const frameSource = frameConfiguration
                    ? globalThis.Entry?.block?.[frameConfiguration.nativeBlock]
                    : null;
                if (
                    frameConfiguration &&
                    typeof node.id === 'string' &&
                    node.id &&
                    Array.isArray(node.params) &&
                    Array.isArray(frameSource?.params) &&
                    node.params.length === frameSource.params.length
                ) {
                    const unwrapped = frameConfiguration.inputs.map((input, order) =>
                        frameUnwrap(
                            node.params[input.index],
                            node.id,
                            order,
                            input,
                            frameObjectId,
                            frameLookup,
                        ),
                    );
                    if (unwrapped.every((value) => value !== undefined)) {
                        const params = node.params.slice();
                        frameConfiguration.inputs.forEach((input, order) => {
                            params[input.index] = unwrapped[order];
                        });
                        node.type = frameConfiguration.customType;
                        node.params = [
                            ...params.map((value) =>
                                value && typeof value === 'object' ? rewrite(value) : value,
                            ),
                            frameConfiguration.selected,
                        ];
                        node.statements = (node.statements || []).map((body) => body.map(rewrite));
                        projected += 1;
                        return node;
                    }
                }
                const defaultConfiguration = nativeChoices.get(String(node.type || ''));

                if (
                    defaultConfiguration &&
                    projectNativeDefaults &&
                    !group.tag &&
                    paletteHas(defaultConfiguration.customType) &&
                    typeof node.id === 'string' &&
                    node.id
                ) {
                    const source = globalThis.Entry?.block?.[defaultConfiguration.nativeBlock];
                    if (source && Array.isArray(source.params)) {
                        const original = clone(node);
                        const params = (node.params || []).map((value) =>
                            value && typeof value === 'object' ? rewrite(value) : value,
                        );
                        const defaults = clone(source.def?.params || []);
                        while (params.length < source.params.length) {
                            params.push(defaults[params.length] ?? null);
                        }
                        const statements = (node.statements || []).map((body) => body.map(rewrite));
                        if (!rememberDefaultModel(original, defaultConfiguration.nativeBlock)) {
                            throw new Error('ENTRY_FLOW_CHOICE_DEFAULT_ORIGIN_UNAVAILABLE');
                        }
                        projectedDefaults += 1;
                        node.type = defaultConfiguration.customType;
                        node.params = [...params, 'default'];
                        node.statements = statements;
                        return node;
                    }
                }
                if (Array.isArray(node.params)) node.params = node.params.map(rewrite);
                if (Array.isArray(node.statements))
                    node.statements = node.statements.map((body) => body.map(rewrite));
                return node;
            };
            const rewriteScripts = (value) => (value || []).map((thread) => thread.map(rewrite));
            const editable = editableScripts(project);
            for (const object of editable.objects) {
                const string = typeof object.script === 'string';
                const scripts = string ? JSON.parse(object.script) : object.script;
                frameObjectId = object.id === undefined ? null : String(object.id);
                const next = rewriteScripts(scripts);
                object.script = string ? JSON.stringify(next) : next;
            }
            frameObjectId = null;
            for (const functionModel of editable.functions) {
                if (
                    retainedHelper(functionModel.id) ||
                    helperIds.has(String(functionModel.id)) ||
                    usedHelpers.has(String(functionModel.id))
                )
                    continue;
                functionOwner = functionModel;
                const string = typeof functionModel.content === 'string';
                const content = string ? JSON.parse(functionModel.content) : functionModel.content;
                const next = rewriteScripts(content);
                functionModel.content = string ? JSON.stringify(next) : next;
            }
            if (!projected && !projectedDefaults) {
                return { project: sourceProject, changed: false, code: 'NO_EXACT_HELPER_CALL' };
            }
            const countBefore = project.functions.length;
            project.functions = project.functions.filter((model) => !usedHelpers.has(String(model?.id)));
            if (
                project.functions.length + usedHelpers.size !== countBefore ||
                [...usedHelpers].some((id) => !models.has(id))
            )
                throw new Error('ENTRY_FLOW_HELPER_COUNT');
            const internalResources = inlineResources;
            for (const functionId of usedHelpers) {
                const descriptor = helperIds.get(functionId);
                if (descriptor?.portable || !descriptor?.role.startsWith('repeat-')) continue;
                for (const key of [
                    'counterId',
                    'flowId',
                    'creditId',
                    'remainingId',
                    'preparedId',
                    'appliedId',
                    'startXId',
                    'startYId',
                    'startRotationId',
                    'startDirectionId',
                    'targetXId',
                    'targetYId',
                    'targetRotationId',
                    'targetDirectionId',
                ])
                    internalResources.add(descriptor.identity[key]);
            }
            project.variables = project.variables.filter(
                (model) => !internalResources.has(String(model?.id)),
            );

            const retained = (node) => {
                if (typeof node.type !== 'string') return;
                if (
                    (node.type.startsWith('func_') && usedHelpers.has(node.type.slice(5))) ||
                    node.params?.some?.(
                        (p) => typeof p === 'string' && (internalResources.has(p) || removedLocals.has(p)),
                    )
                ) {
                    throw new Error('ENTRY_FLOW_HELPER_STILL_REFERENCED');
                }
            };
            if (usedHelpers.size || internalResources.size || removedLocals.size) {
                for (const entry of [...project.objects, ...project.functions]) {
                    const data = entry.script ?? entry.content;
                    visit(typeof data === 'string' ? JSON.parse(data) : data, retained);
                }
            }

            const replay = new Map();
            for (const id of usedHelpers) {
                const descriptor = helperIds.get(id);
                if (!descriptor?.legacy) continue;
                const key = descriptor.configuration.customType + '/' + descriptor.role;
                if (replay.has(key)) throw new Error('ENTRY_FLOW_DUPLICATE_HELPER');
                replay.set(key, historicalIdentity(descriptor, models.get(id)));
            }

            const generatedIds = signals?.copies.size
                ? new Set([...usedHelpers, ...signals.copies.keys()])
                : usedHelpers;
            const compareBuild = () => {
                const result = compiler(
                    clone(project),
                    !usedPortable && !current,
                    replay,
                    current,
                    board,
                    choices,
                    group,
                );
                const { repeats, waits, frames } = result.detail;
                if (repeats + waits + frames !== projected) throw new Error('ENTRY_FLOW_CHOICE_COUNT');
                if (!verifyRoundTrip) return null;
                const rebuilt = roundTripComparable(
                    result.artifact,
                    sourceProject,
                    generatedIds,
                    internalResources,
                );
                const original = roundTripComparable(
                    sourceProject,
                    result.artifact,
                    generatedIds,
                    internalResources,
                );
                return firstContentDifference(rebuilt, original, '$', false);
            };
            const difference = compareBuild();
            let matches = !difference;
            if (!matches && usedPortable && !board.historical) {
                board.previousCapture = true;
                matches = !compareBuild();
            }
            if (!matches) {
                return {
                    project: sourceProject,
                    changed: false,
                    code: 'ROUND_TRIP_MISMATCH',
                    difference,
                };
            }
            return {
                project,
                changed: true,
                tag: group.tag,
                code: 'EXACT_ROUND_TRIP',
                projected: projected + projectedDefaults,
                scaledProjected: projected,
                defaultProjected: projectedDefaults,
            };
        } catch (error) {
            const reason = /^ENTRY_FLOW_[A-Z_]+$/.test(error?.message) ? error.message : null;
            return { project: sourceProject, changed: false, code: 'PROJECTION_FAILED', reason };
        }
    };

    const projector = (source, verify = true, defaults = true, table = activeChoices) => {
        let result = projectGroup(source, verify, defaults, table);

        while (result.tag && hasSavedRepeat(result.project.functions, result.project.variables)) {
            const prior = projectGroup(result.project, verify, defaults, table);
            if (!prior.scaledProjected || prior.tag >= result.tag) {
                result.code = 'PARTIAL_ROUND_TRIP';
                result.retained = { code: prior.code, reason: prior.reason, path: prior.difference?.path };
                break;
            }
            prior.scaledProjected += result.scaledProjected;
            prior.defaultProjected += result.defaultProjected;
            prior.projected += result.projected;
            result = prior;
        }
        delete result.tag;
        return result;
    };

    const backup = (source) => {
        const pending = (code) =>
            typeof code === 'string' ? code.includes('"entryroot_flow_') : Array.isArray(code);
        if (
            !source?.objects?.some((o) => pending(o.script)) &&
            !source?.functions?.some((f) => pending(f.content))
        )
            return source;
        return compiler(source).artifact;
    };

    const ensureRegistered = () => {
        if (registered) return true;
        const artifactOwner = globalThis[Symbol.for('entryroot.artifact-compiler/1')];
        if (artifactOwner?.contract !== 'entryroot.artifact-compiler/1') return false;
        registered = artifactOwner.register({
            id: ARTIFACT_ID,
            immutable: true,
            transform: compiler,
            backup,
            needsReconcile(Entry) {
                const container = Entry?.variableContainer;
                const functions = container?.functions_ || {};
                return (
                    Object.keys(functions).some((id) => flowHelper.test(id)) ||
                    hasSavedRepeat(Object.values(functions), Object.values(container?.variables_ || {})) ||
                    liveFrameRestorable(Entry)
                );
            },
            reproject(source, context) {
                if (restored.size && !context?.sourceOwned && !context?.deferNativeDefaults) {
                    restored.clear();
                    refreshChoices();
                }
                if (context?.sourceOwned !== true && defaultOrigins.size) {
                    defaultOrigins.clear();
                    clearCompilerCache('external-reproject');
                }
                const { project: artifact, renamed } = renameLegacyFlowTypes(source);
                const saved = savedSelections(artifact);
                const table = projectionTable(artifact, saved);
                if (!table.size) return { artifact, changed: renamed > 0 };

                const nativeTypes = new Set(
                    [...choices.values()]
                        .filter((item) => item.kind !== 'frame')
                        .map((item) => item.nativeBlock),
                );
                let targetCount = 0;
                const pending = [];
                const inspectNative = context?.sourceOwned !== true && !saved.repeat && !saved.frame;
                const editable = inspectNative ? editableScripts(artifact) : null;
                for (const object of editable?.objects || []) {
                    try {
                        pending.push(
                            typeof object?.script === 'string' ? JSON.parse(object.script) : object?.script,
                        );
                    } catch {}
                }
                for (const model of editable?.functions || []) {
                    try {
                        pending.push(
                            typeof model?.content === 'string' ? JSON.parse(model.content) : model?.content,
                        );
                    } catch {}
                }
                while (pending.length && targetCount <= EAGER_REPROJECT_LIMIT) {
                    const value = pending.pop();
                    if (Array.isArray(value)) {
                        for (const item of value) pending.push(item);
                    } else if (value && typeof value === 'object') {
                        if (nativeTypes.has(value.type)) targetCount += 1;
                        for (const item of Object.values(value)) pending.push(item);
                    }
                }

                if (targetCount > EAGER_REPROJECT_LIMIT) {
                    return {
                        artifact,
                        changed: renamed > 0,
                        detail: {
                            changed: renamed > 0,
                            code: 'DEFERRED_LARGE_NATIVE_LOAD',
                            targets: targetCount,
                            renamed,
                        },
                    };
                }
                const outcome = projector(artifact, true, context?.deferNativeDefaults !== true, table);
                if (outcome.scaledProjected && table !== choices) retainProjection(table);
                return {
                    artifact: outcome.changed ? outcome.project : artifact,
                    changed: outcome.changed || renamed > 0,
                    detail: {
                        changed: outcome.changed || renamed > 0,
                        code: outcome.code,
                        ...(outcome.reason ? { reason: outcome.reason } : {}),
                        ...(outcome.difference ? { path: outcome.difference.path } : {}),
                        ...(outcome.retained ? { retained: outcome.retained } : {}),
                        selected: outcome.scaledProjected || 0,
                        projected: outcome.projected || 0,
                        renamed,
                    },
                };
            },
            report(event) {
                lastArtifactEvent = event && typeof event === 'object' ? clone(event) : null;
            },
        });
        return registered;
    };
    const validObjectCell = (cell) =>
        Boolean(
            cell &&
            typeof cell === 'object' &&
            /^[0-9a-f]{24}$/.test(String(cell.prefix)) &&
            /^[0-9a-z]{4}$/.test(String(cell.suffix)) &&
            ((cell.kind === 'variable' && cell.index === undefined) ||
                (cell.kind === undefined && Number.isInteger(cell.index) && cell.index >= 1)),
        );
    const validSharedCell = (cell) =>
        Boolean(
            cell &&
            typeof cell === 'object' &&
            typeof cell.entryId === 'string' &&
            cell.entryId.length > 0 &&
            cell.entryId.length <= 128 &&
            ((cell.kind === 'list' && Number.isInteger(cell.index) && cell.index >= 1) ||
                (cell.kind === 'variable' && cell.index === undefined)),
        );
    const validFramePair = (pair) =>
        pair === null ||
        Boolean(
            pair &&
            typeof pair === 'object' &&
            (pair.self === null || validObjectCell(pair.self)) &&
            (pair.shared === null || validSharedCell(pair.shared)),
        );
    const validFrameConfiguration = (item) =>
        Boolean(
            item &&
            typeof item.ownerKey === 'string' &&
            /^[0-9a-f]{64}$/.test(item.ownerKey) &&
            typeof item.nativeBlock === 'string' &&
            /^[a-z][a-z0-9_]{0,63}$/.test(item.nativeBlock) &&
            typeof item.template === 'string' &&
            Array.isArray(item.options) &&
            item.options.length === 2 &&
            item.options.some((option) => option?.value === 'default') &&
            typeof item.selected === 'string' &&
            item.selected !== 'default' &&
            item.options.some((option) => option?.value === item.selected) &&
            Array.isArray(item.inputs) &&
            item.inputs.length >= 1 &&
            item.inputs.length <= 4 &&
            item.inputs.every(
                (input) =>
                    input &&
                    typeof input.name === 'string' &&
                    Object.hasOwn(input, 'offset') &&
                    Object.hasOwn(input, 'scale') &&
                    Boolean(input.offset || input.scale) &&
                    validFramePair(input.offset) &&
                    validFramePair(input.scale),
            ),
        );

    const frameConfigurationFor = (item) => {
        const schema = globalThis.Entry?.block?.[item.nativeBlock];
        if (
            !schema ||
            !Array.isArray(schema.params) ||
            !Array.isArray(schema.statements) ||
            schema.statements.length !== 0
        )
            return null;
        const inputs = item.inputs.map((input) => ({
            ...clone(input),
            index: schema.paramsKeyMap?.[input.name],
        }));
        if (
            inputs.some(
                (input) => !Number.isInteger(input.index) || schema.params[input.index]?.type !== 'Block',
            ) ||
            new Set(inputs.map((input) => input.index)).size !== inputs.length
        )
            return null;
        return Object.freeze({
            ...clone(item),
            inputs,
            customType: `entryroot_flow_${stableHex(
                `${item.ownerKey}\u0000frame\u0000${item.nativeBlock}`,
            ).slice(0, 24)}_${item.nativeBlock}`,
            modeIndex: schema.params.length,
        });
    };
    const validConfiguration = (item) =>
        Boolean(
            item &&
            typeof item.ownerKey === 'string' &&
            /^[0-9a-f]{64}$/.test(item.ownerKey) &&
            typeof item.capability === 'string' &&
            ['repeat_basic', 'repeat_inf', 'repeat_while_true', 'wait_second'].includes(item.nativeBlock) &&
            typeof item.template === 'string' &&
            Array.isArray(item.options) &&
            item.options.some((option) => option?.value === 'default') &&
            item.options.some((option) => option?.value === 'scaled') &&
            typeof item.scaleEntryId === 'string' &&
            ['variable', 'list'].includes(item.scaleKind) &&
            (item.scaleKind === 'variable' || Number.isInteger(item.scaleIndex)) &&
            item.scaleModel &&
            typeof item.scaleModel === 'object',
        );

    const validAdapterConfiguration = (item) =>
        Boolean(
            item &&
            typeof item.ownerKey === 'string' &&
            /^[0-9a-f]{64}$/.test(item.ownerKey) &&
            typeof item.nativeBlock === 'string' &&
            /^[a-z][a-z0-9_]{0,63}$/.test(item.nativeBlock) &&
            typeof item.template === 'string' &&
            Array.isArray(item.options) &&
            item.options.length >= 2 &&
            item.options.some((option) => option?.value === 'default') &&
            typeof item.fieldType === 'string' &&
            /^EntryRoot[A-Za-z]{1,48}$/.test(item.fieldType),
        );
    const validChoice = (item) =>
        item?.kind === 'frame'
            ? validFrameConfiguration(item)
            : item?.kind === 'adapter'
              ? validAdapterConfiguration(item)
              : validConfiguration(item);

    const acceptsStored = (node, choice) => {
        const schema = globalThis.Entry?.block?.[choice.nativeBlock];
        const index = schema?.params?.length;
        if (
            !Number.isInteger(index) ||
            choice.modeIndex !== index ||
            !Array.isArray(node.params) ||
            node.params.length !== index + 1 ||
            (node.statements?.length || 0) !== (schema.statements?.length || 0) ||
            (node.statements != null &&
                (!Array.isArray(node.statements) || node.statements.some((body) => !Array.isArray(body))))
        )
            return false;
        const mode = node.params[index];
        return (
            mode === 'default' ||
            (mode === (choice.kind === 'frame' ? choice.selected : 'scaled') &&
                choice.kind !== 'adapter' &&
                (choice.nativeBlock !== 'repeat_while_true' || ['until', 'while'].includes(node.params[1])))
        );
    };
    const catalog = globalThis[Symbol.for('entryroot.stored-choices/1')];
    const scaleConfigurationFor = (item) =>
        Object.freeze({
            ...clone(item),
            customType: scaleType(item),
            modeIndex: globalThis.Entry?.block?.[item.nativeBlock]?.params?.length,
        });
    const storedConfiguration = (native, project) => {
        const frame = catalog?.frames?.find((c) => c.nativeBlock === native);
        if (frame && validFrameConfiguration(frame)) return frameConfigurationFor(frame);
        const item = repeatProvider?.storedChoice?.(native, project);
        return item ? scaleConfigurationFor(item) : null;
    };
    const savedChoice = (type, project) => {
        if (retained.has(type)) return retained.get(type);
        const native = LEGACY_FLOW_TYPE.exec(type)?.[1];
        const configuration = native && storedConfiguration(native, project);
        return configuration?.customType === type ? configuration : null;
    };
    const usable = (project, choice) => {
        if (choice.kind) return true;
        const existing = project.variables?.find((v) => v?.id === choice.scaleEntryId);
        return (
            !existing ||
            (existing.object == null &&
                existing.variableType === choice.scaleKind &&
                (choice.scaleKind !== 'list' ||
                    (Array.isArray(existing.array) && existing.array.length >= choice.scaleIndex)))
        );
    };
    const refreshChoices = () => {
        activeChoices.clear();
        for (const [type, config] of [...restored, ...choices]) {
            activeChoices.set(type, config);
            retained.set(type, config);
        }
        repeatProvider?.connectSignals?.(activeChoices, stateValue);
        clearCompilerCache('configuration');
    };

    const projectionTable = (project, saved) => {
        if (!storedProjection || !catalog || !(saved.repeat || saved.frame)) return choices;
        const claimed = new Set([...choices.values()].map((item) => item.nativeBlock));
        let table = choices;
        const candidates = [
            ...(saved.repeat ? catalog.scale?.nativeBlocks || [] : []),
            ...(saved.frame ? (catalog.frames || []).map((item) => item.nativeBlock) : []),
        ];
        for (const native of candidates) {
            if (claimed.has(native)) continue;
            const item = storedConfiguration(native, project);
            if (
                !item ||
                !validChoice(item) ||
                !Number.isInteger(item.modeIndex) ||
                !usable(project, item) ||
                !ensureRepeatDriver()
            )
                continue;
            if (table === choices) table = new Map(choices);
            table.set(item.customType, item);
        }
        return table;
    };
    const retainProjection = (table) => {
        let changed = false;
        for (const [type, config] of table) {
            if (choices.has(type) || restored.has(type)) continue;
            if (!installSchema(config)) throw new Error('ENTRY_FLOW_CHOICE_SCHEMA_MISSING');
            restored.set(type, config);
            changed = true;
        }
        if (changed) refreshChoices();
    };
    const recoverUncompiled = (project, pending) => {
        const table = new Map();
        for (const node of pending) {
            if (table.has(node.type)) continue;
            const choice = savedChoice(node.type, project);
            if (choice && acceptsStored(node, choice) && usable(project, choice))
                table.set(node.type, choice);
        }
        if (!table.size) return project;
        const source = { functions: [], variables: [], ...project };
        const scope = { ...helperScope(source, true), recovering: true };
        return compiler(source, false, null, true, null, table, scope).artifact;
    };
    const owner = Object.freeze({
        contract: CONTRACT,
        recoverUncompiled,
        enableStoredProjection() {
            storedProjection = true;
            repeatProvider?.installStored?.();
            return ensureRegistered();
        },
        configure(specification) {
            if (
                !specification ||
                !Array.isArray(specification.choices) ||
                specification.choices.some((item) => !validChoice(item))
            )
                return null;
            if (!ensureRegistered()) return null;
            if (!ensureRepeatDriver()) return null;
            const next = new Map();
            const claimedNatives = new Set();
            for (const item of specification.choices) {
                if (item.kind === 'frame') {
                    if (claimedNatives.has(item.nativeBlock)) continue;
                    const configuration = frameConfigurationFor(item);
                    if (!configuration || next.has(configuration.customType) || !installSchema(configuration))
                        return null;
                    claimedNatives.add(item.nativeBlock);
                    next.set(configuration.customType, configuration);
                    continue;
                }
                if (item.kind === 'adapter') {
                    if (claimedNatives.has(item.nativeBlock)) continue;
                    const configuration = Object.freeze({
                        ...clone(item),
                        customType: `entryroot_flow_${stableHex(
                            `${item.ownerKey}\u0000adapter\u0000${item.nativeBlock}`,
                        ).slice(0, 24)}_${item.nativeBlock}`,
                        modeIndex: globalThis.Entry?.block?.[item.nativeBlock]?.params?.length,
                    });
                    if (
                        !Number.isInteger(configuration.modeIndex) ||
                        next.has(configuration.customType) ||
                        !installSchema(configuration)
                    )
                        return null;
                    claimedNatives.add(item.nativeBlock);
                    next.set(configuration.customType, configuration);
                    continue;
                }
                claimedNatives.add(item.nativeBlock);
                const configuration = scaleConfigurationFor(item);
                const { customType } = configuration;
                if (next.has(customType)) return null;
                if (!Number.isInteger(configuration.modeIndex) || !installSchema(configuration)) {
                    return null;
                }
                next.set(customType, configuration);
            }
            const changed =
                next.size !== choices.size ||
                [...next].some(
                    ([type, configuration]) =>
                        !choices.has(type) || canonical(choices.get(type)) !== canonical(configuration),
                );
            if (changed) {
                choices.clear();
                for (const [type, configuration] of next) {
                    choices.set(type, configuration);
                }
                refreshChoices();
            }
            return Object.freeze({
                entries: Object.freeze(
                    [...choices.values()].map((item) =>
                        Object.freeze({
                            nativeBlock: item.nativeBlock,
                            customType: item.customType,
                        }),
                    ),
                ),
            });
        },
        prune() {
            let changed = false;
            for (const type of [...installedTypes]) {
                if (activeChoices.has(type)) continue;
                if (globalThis.Entry?.block?.[type]?.__entryRootFlowChoice?.contract === CONTRACT) {
                    delete globalThis.Entry.block[type];
                }
                installedTypes.delete(type);
                changed = true;
            }
            if (changed) clearCompilerCache('prune');
            return true;
        },
        isInternalFunction(id) {
            return /^ers0[0-9a-f]{48}cadr$/.test(String(id || ''));
        },
        isInternalState(id) {
            return /^ersfc[0-9a-f]{20}(?:counter|flow|credit|remaining|prepared|applied|startx|starty|startr|startd|targetx|targety|targetr|targetd)$/.test(
                String(id || ''),
            );
        },
        reproject(project) {
            return projector(project, true, true, projectionTable(project, savedSelections(project)));
        },
        reprojectPrevious(project, currentId, previousModel, previousKey) {
            const current = projectionTable(project, { repeat: true, frame: savedSelections(project).frame });
            const table = new Map(current);
            let found = false;
            for (const [type, c] of current) {
                if (c.scaleEntryId !== currentId || c.scaleKind !== previousModel.variableType) continue;
                found = true;
                table.set(type, {
                    ...c,
                    ownerKey: previousKey,
                    scaleEntryId: previousModel.id,
                    scaleModel: previousModel,
                });
            }
            if (!found) return null;
            const result = projector(project, true, false, table);
            if (result.retained) return { changed: false, code: 'PREVIOUS_HELPER_UNVERIFIED' };
            if (!result.changed && result.code !== 'NO_EXACT_HELPER_CALL') return result;

            return {
                ...result,
                compileCurrent: (updated) =>
                    compiler(updated, false, null, true, null, current, helperScope(updated, true)).artifact,
            };
        },
        rememberDefault(block, nativeBlock) {
            if (
                !block ||
                typeof block.toJSON !== 'function' ||
                block.type !== nativeBlock ||
                typeof block.id !== 'string' ||
                !block.id
            )
                return false;
            try {
                return rememberDefaultModel(block.toJSON(), nativeBlock);
            } catch {
                return false;
            }
        },
        primeDefaultScript(key, source, output, defaults = 0) {
            if (
                typeof key !== 'string' ||
                !key ||
                typeof source !== 'string' ||
                typeof output !== 'string' ||
                !Number.isInteger(defaults) ||
                defaults < 0
            )
                return false;

            rememberDefaultScript(key, source, null, output, defaults);
            return true;
        },
        facts() {
            return Object.freeze({
                contract: CONTRACT,
                configured: choices.size,
                types: Object.freeze([...choices.keys()].sort()),
                artifactRegistered: registered,
                rememberedDefaults: defaultOrigins.size,
                compilerCache: Object.freeze({
                    ...compilerCacheFacts,
                    clearReasons: Object.freeze({ ...compilerCacheFacts.clearReasons }),
                    invalidationReasons: Object.freeze({
                        ...compilerCacheFacts.invalidationReasons,
                    }),
                    mismatches: Object.freeze(compilerCacheFacts.mismatches.slice()),
                    entries: defaultScriptCache.size,
                    chars: defaultScriptCacheChars,
                }),
                lastArtifactEvent: lastArtifactEvent ? clone(lastArtifactEvent) : null,
            });
        },
    });
    Object.defineProperty(globalThis, KEY, { value: owner });
})();
