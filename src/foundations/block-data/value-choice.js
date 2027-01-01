'use strict';

(() => {
    const JSON = globalThis[Symbol.for('entryroot.artifact-compiler/1')]?.ownJSON ?? globalThis.JSON;

    const CONTRACT = 'entryroot.value-choices/1';
    const KEY = Symbol.for(CONTRACT);
    if (globalThis[KEY]?.contract === CONTRACT) return;

    const ARTIFACT_ID = 'entryroot.block-value-choices.artifact/v1';
    const NATIVE = Object.freeze({
        coordinate_object: Object.freeze({
            target: 'VALUE',
            param: 'COORDINATE',
            bases: Object.freeze(['x', 'y']),
        }),
    });

    const FALLBACK_KEYS = Object.freeze({
        coordinate_object: Object.freeze({ VALUE: 1, COORDINATE: 3 }),
        calc_basic: Object.freeze({ LEFTHAND: 0, OPERATOR: 1, RIGHTHAND: 2 }),
        value_of_index_from_list: Object.freeze({ LIST: 1, INDEX: 3 }),
        get_variable: Object.freeze({ VARIABLE: 0 }),
        number: Object.freeze({ NUM: 0 }),
    });
    const FALLBACK_PARAM_COUNTS = Object.freeze({
        calc_basic: 3,
        value_of_index_from_list: 5,
        get_variable: 2,
        number: 1,
    });

    const MARK = Object.freeze({
        base: 'erw0',
        read: 'erw1',
        index: 'erw2',
        scale: 'erw3',
        scaleRead: 'erw4',
        scaleIndex: 'erw5',
    });
    const OFFSET_MARKS = Object.freeze({ read: MARK.read, index: MARK.index, fallback: '0' });
    const SCALE_MARKS = Object.freeze({ read: MARK.scaleRead, index: MARK.scaleIndex, fallback: '1' });

    const BLOCK_DEFAULTS = Object.freeze({
        x: 0,
        y: 0,
        movable: null,
        deletable: 1,
        emphasized: false,
        readOnly: null,
        copyable: true,
        assemble: true,
    });
    const generatedBlock = (id, type, params) => ({
        id,
        ...BLOCK_DEFAULTS,
        type,
        params,
        statements: [],
        extensions: [],
    });
    const choices = new Map();

    const known = new Map();
    const patched = new Map();
    let registered = false;
    let lastArtifactEvent = null;
    let lastRejected = Object.freeze([]);

    const clone = (value) => JSON.parse(JSON.stringify(value));
    const isBlock = (value) =>
        value && typeof value === 'object' && !Array.isArray(value) && typeof value.type === 'string';
    const keysOf = (type) => {
        const keyMap = globalThis.Entry?.block?.[type]?.paramsKeyMap;
        const fallback = FALLBACK_KEYS[type];
        return Object.fromEntries(
            Object.entries(fallback).map(([key, index]) => [
                key,
                Number.isInteger(keyMap?.[key]) ? keyMap[key] : index,
            ]),
        );
    };
    const paramCount = (type) => {
        const params = globalThis.Entry?.block?.[type]?.params;
        return Array.isArray(params) ? params.length : FALLBACK_PARAM_COUNTS[type];
    };
    const emptyParams = (type) => new Array(paramCount(type)).fill(null);

    const resolveCell = (self, selfPattern, shared, objectId, targetId, lookup) => {
        const own = objectId && (targetId === 'self' || String(targetId) === objectId);
        if (lookup?.cell) return lookup.cell(self, selfPattern, shared, own ? objectId : null);
        if (self && own) {
            const scalar = self.kind === 'variable';
            const ids = lookup.ownIds(objectId, selfPattern, scalar);
            if (ids.length === 1)
                return scalar
                    ? { kind: 'variable', id: ids[0] }
                    : { kind: 'list', id: ids[0], index: self.index };
        }
        if (shared && lookup.has(shared.kind, shared.entryId)) {
            return shared.kind === 'list'
                ? { kind: 'list', id: shared.entryId, index: shared.index }
                : { kind: 'variable', id: shared.entryId };
        }
        return null;
    };
    const resolveSource = (configuration, objectId, targetId, lookup) =>
        configuration
            ? resolveCell(
                  configuration.self,
                  configuration.selfPattern,
                  configuration.shared,
                  objectId,
                  targetId,
                  lookup,
              )
            : null;

    const scaledChoice = (configuration) =>
        Boolean(configuration && Object.hasOwn(configuration, 'selfScale'));
    const resolveScale = (configuration, objectId, targetId, lookup) =>
        scaledChoice(configuration)
            ? resolveCell(
                  configuration.selfScale,
                  configuration.selfScalePattern,
                  configuration.sharedScale,
                  objectId,
                  targetId,
                  lookup,
              )
            : null;
    const artifactLookup = (artifact) => {
        const lookup = globalThis[Symbol.for('entryroot.choice-bindings/1')]?.addresses(artifact);
        if (lookup) return lookup;
        const variables = Array.isArray(artifact?.variables) ? artifact.variables : [];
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
    const runtimeLookup = () => {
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

    const scriptObjectId = (script) => {
        try {
            const code = script?.block?.getCode?.();
            const object = code?.object;
            return object && object.script === code && object.id !== undefined ? String(object.id) : null;
        } catch {
            return null;
        }
    };

    const scopeWith = (script, fields, values = {}) => {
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
    const readSource = (sprite, script, source) => {
        const Entry = globalThis.Entry;
        if (source.kind === 'list') {
            const scope = scopeWith(script, { LIST: source.id }, { INDEX: String(source.index) });
            return Reflect.apply(Entry.block.value_of_index_from_list.func, scope, [sprite, scope]);
        }
        const scope = scopeWith(script, { VARIABLE: source.id });
        return Reflect.apply(Entry.block.get_variable.func, scope, [sprite, scope]);
    };
    const runtimeValue = (nativeBlock, original, self, sprite, script) => {
        const native = NATIVE[nativeBlock];
        const value = script.getField(native.param, script);
        const record = known.get(value);
        if (!record || record.nativeBlock !== nativeBlock) {
            return Reflect.apply(original, self, [sprite, script]);
        }
        const targetId = script.getField(native.target, script);
        const baseScope = scopeWith(script, { [native.target]: targetId, [native.param]: record.base });
        let left = Reflect.apply(original, baseScope, [sprite, baseScope]);
        const configuration = choices.get(value);
        const objectId = scriptObjectId(script);
        const lookup = runtimeLookup();

        if (scaledChoice(configuration)) {
            const scaleSource = resolveScale(configuration, objectId, targetId, lookup);
            const scale = scaleSource ? readSource(sprite, script, scaleSource) : '1';
            const divideScope = scopeWith(
                script,
                { OPERATOR: 'DIVIDE' },
                { LEFTHAND: left, RIGHTHAND: scale },
            );
            left = Reflect.apply(globalThis.Entry.block.calc_basic.func, divideScope, [sprite, divideScope]);
        }
        const source = resolveSource(configuration, objectId, targetId, lookup);

        const right = source ? readSource(sprite, script, source) : '0';
        const calcScope = scopeWith(script, { OPERATOR: 'PLUS' }, { LEFTHAND: left, RIGHTHAND: right });
        return Reflect.apply(globalThis.Entry.block.calc_basic.func, calcScope, [sprite, calcScope]);
    };

    const installNative = (nativeBlock) => {
        const schema = globalThis.Entry?.block?.[nativeBlock];
        const native = NATIVE[nativeBlock];
        const param = schema?.params?.[keysOf(nativeBlock)[native.param]];
        if (
            !schema ||
            typeof schema.func !== 'function' ||
            param?.type !== 'Dropdown' ||
            !Array.isArray(param.options)
        )
            return false;
        const previous = patched.get(nativeBlock);
        if (previous?.schema === schema && previous.param === param && schema.func === previous.wrapped)
            return true;
        const original = schema.func.__entryRootValueChoiceOriginal || schema.func;
        const wrapped = function (sprite, script) {
            return runtimeValue(nativeBlock, original, this, sprite, script);
        };
        Object.defineProperty(wrapped, '__entryRootValueChoiceOriginal', { value: original });
        schema.func = wrapped;
        patched.set(nativeBlock, {
            schema,
            param,
            wrapped,
            func: original,
            options: previous?.param === param ? previous.options : param.options.slice(),
        });
        return true;
    };
    const applyOptions = () => {
        for (const [nativeBlock, record] of patched) {
            const added = [...choices.values()]
                .filter((item) => item.nativeBlock === nativeBlock)
                .map((item) => [item.label, item.value]);

            record.param.options = [...record.options, ...added];
        }
    };

    const numberBlock = (id, text) => {
        const params = emptyParams('number');
        params[keysOf('number').NUM] = String(text);
        return generatedBlock(id, 'number', params);
    };
    const readBlock = (id, source, marks = OFFSET_MARKS) => {
        if (!source) return numberBlock(`${id}${marks.read}`, marks.fallback);
        if (source.kind === 'list') {
            const keys = keysOf('value_of_index_from_list');
            const params = emptyParams('value_of_index_from_list');
            params[keys.LIST] = source.id;
            params[keys.INDEX] = numberBlock(`${id}${marks.index}`, String(source.index));
            return generatedBlock(`${id}${marks.read}`, 'value_of_index_from_list', params);
        }
        const params = emptyParams('get_variable');
        params[keysOf('get_variable').VARIABLE] = source.id;
        return generatedBlock(`${id}${marks.read}`, 'get_variable', params);
    };
    const scaledBase = (id, base, scaleSource) => {
        const calcKeys = keysOf('calc_basic');
        const params = emptyParams('calc_basic');
        params[calcKeys.LEFTHAND] = base;
        params[calcKeys.OPERATOR] = 'DIVIDE';
        params[calcKeys.RIGHTHAND] = readBlock(id, scaleSource, SCALE_MARKS);
        return generatedBlock(`${id}${MARK.scale}`, 'calc_basic', params);
    };
    const sameRead = (actual, expected) => {
        if (
            !isBlock(actual) ||
            actual.type !== expected.type ||
            actual.id !== expected.id ||
            !Array.isArray(actual.params)
        )
            return false;
        if (expected.type === 'number') {
            const at = keysOf('number').NUM;
            return String(actual.params[at]) === String(expected.params[at]);
        }
        if (expected.type === 'get_variable') {
            const at = keysOf('get_variable').VARIABLE;
            return actual.params[at] === expected.params[at];
        }
        const keys = keysOf('value_of_index_from_list');
        return (
            actual.params[keys.LIST] === expected.params[keys.LIST] &&
            sameRead(actual.params[keys.INDEX], expected.params[keys.INDEX])
        );
    };
    const origin = (item) => item.ownerKey.slice(0, 24) + '_' + (item.original || item.value).slice(10);
    const markedBase = (id, tag) => id + (tag ? 'erv_' + tag + '_' : '') + MARK.base;

    const visit = (value, rewrite) => {
        if (Array.isArray(value)) {
            for (let index = 0; index < value.length; index += 1) {
                value[index] = visit(value[index], rewrite);
            }
            return value;
        }
        if (!isBlock(value)) return value;
        if (Array.isArray(value.params)) visit(value.params, rewrite);
        if (Array.isArray(value.statements)) visit(value.statements, rewrite);

        if (Array.isArray(value._backupParams)) visit(value._backupParams, rewrite);
        return rewrite(value);
    };
    const bindValue = (item) => {
        const configuration = clone(item);
        const pattern = (cell) =>
            cell ? new RegExp(`^ers0r${cell.prefix}[0-9a-f]{24}${cell.suffix}$`) : null;
        return Object.freeze({
            ...configuration,
            selfPattern: pattern(configuration.self),
            ...(Object.hasOwn(configuration, 'selfScale')
                ? { selfScalePattern: pattern(configuration.selfScale) }
                : {}),
        });
    };
    const stored = new Map(
        (globalThis[Symbol.for('entryroot.stored-choices/1')]?.values || []).map((item) => [
            item.value,
            bindValue(item),
        ]),
    );
    const compileRewrite = (objectId, lookup, stats) => (block) => {
        if (!Object.hasOwn(NATIVE, block.type) || !Array.isArray(block.params)) return block;
        const native = NATIVE[block.type];
        const keys = keysOf(block.type);
        const value = block.params[keys[native.param]];
        const saved = stored.get(value);
        const record = known.get(value) || saved;
        if (!record || record.nativeBlock !== block.type) return block;
        const id = String(block.id ?? `ervc${stats.compiled}`);
        const configuration = choices.get(value) || saved;
        const targetId = block.params[keys[native.target]];
        const source = resolveSource(configuration, objectId, targetId, lookup);

        const tag = record.competing || !configuration ? origin(record) : '';
        const base = { ...block, id: markedBase(id, tag), params: block.params.slice() };
        base.params[keys[native.param]] = record.base;
        const calcKeys = keysOf('calc_basic');
        const params = emptyParams('calc_basic');
        params[calcKeys.LEFTHAND] = scaledChoice(configuration)
            ? scaledBase(id, base, resolveScale(configuration, objectId, targetId, lookup))
            : base;
        params[calcKeys.OPERATOR] = 'PLUS';
        params[calcKeys.RIGHTHAND] = readBlock(id, source);
        stats.compiled += 1;
        return { ...block, id, type: 'calc_basic', params };
    };
    const reprojectRewrite = (objectId, lookup, stats) => (block) => {
        if (block.type !== 'calc_basic' || !Array.isArray(block.params) || typeof block.id !== 'string') {
            return block;
        }
        const calcKeys = keysOf('calc_basic');
        const outerLeft = block.params[calcKeys.LEFTHAND];
        const right = block.params[calcKeys.RIGHTHAND];
        if (block.params[calcKeys.OPERATOR] !== 'PLUS' || !isBlock(outerLeft)) return block;

        const scaled = outerLeft.id === `${block.id}${MARK.scale}`;
        const left =
            scaled &&
            outerLeft.type === 'calc_basic' &&
            Array.isArray(outerLeft.params) &&
            outerLeft.params[calcKeys.OPERATOR] === 'DIVIDE'
                ? outerLeft.params[calcKeys.LEFTHAND]
                : outerLeft;
        if (!isBlock(left) || !Object.hasOwn(NATIVE, left.type) || !Array.isArray(left.params)) return block;
        const native = NATIVE[left.type];
        const keys = keysOf(left.type);
        const targetId = left.params[keys[native.target]];
        const tagged = left.id !== markedBase(block.id);
        const readMatches = (actual, expectedSource, marks) =>
            sameRead(actual, readBlock(block.id, expectedSource, marks)) ||
            sameRead(actual, readBlock(block.id, null, marks));
        let value;
        for (const configuration of choices.values()) {
            if (
                configuration.nativeBlock !== left.type ||
                configuration.base !== left.params[keys[native.param]] ||
                (tagged && left.id !== markedBase(block.id, origin(configuration)))
            )
                continue;
            if (!readMatches(right, resolveSource(configuration, objectId, targetId, lookup), OFFSET_MARKS))
                continue;
            if (
                scaled &&
                (!scaledChoice(configuration) ||
                    !readMatches(
                        outerLeft.params[calcKeys.RIGHTHAND],
                        resolveScale(configuration, objectId, targetId, lookup),
                        SCALE_MARKS,
                    ))
            )
                continue;

            if (value !== undefined) return block;
            value = configuration.value;
        }
        if (value === undefined) return block;
        const params = left.params.slice();
        params[keys[native.param]] = value;
        stats.restored += 1;
        return { ...block, type: left.type, params };
    };

    // 드롭다운에서 선택한 읽기 방식을 저장용 블록에 반영한다.
    const rewriteArtifact = (artifact, makeRewrite, probe) => {
        const lookup = artifactLookup(artifact);
        const stats = { compiled: 0, restored: 0 };
        const rewriteCode = (code, objectId) => {
            const text = typeof code === 'string' ? code : JSON.stringify(code ?? null);
            if (!text.includes(probe)) return null;
            const parsed = JSON.parse(text);
            const before = stats.compiled + stats.restored;
            visit(parsed, makeRewrite(objectId, lookup, stats));
            if (stats.compiled + stats.restored === before) return null;
            return typeof code === 'string' ? JSON.stringify(parsed) : parsed;
        };
        let objects = artifact?.objects;
        if (Array.isArray(objects)) {
            let changed = false;
            const next = objects.map((object) => {
                const script = rewriteCode(
                    object?.script,
                    object?.id === undefined ? null : String(object.id),
                );
                if (script === null) return object;
                changed = true;
                return { ...object, script };
            });
            if (changed) objects = next;
        }
        let functions = artifact?.functions;
        if (Array.isArray(functions)) {
            let changed = false;
            const next = functions.map((model) => {
                const content = rewriteCode(model?.content, null);
                if (content === null) return model;
                changed = true;
                return { ...model, content };
            });
            if (changed) functions = next;
        }
        if (objects === artifact?.objects && functions === artifact?.functions) {
            return { artifact, stats, changed: false };
        }
        return {
            artifact: {
                ...artifact,
                ...(objects === undefined ? {} : { objects }),
                ...(functions === undefined ? {} : { functions }),
            },
            stats,
            changed: true,
        };
    };

    const liveCodes = (Entry) => {
        const codes = [];
        for (const object of Entry?.container?.getAllObjects?.() || []) {
            if (object?.script)
                codes.push([object.script, object.id === undefined ? null : String(object.id)]);
        }
        for (const func of Object.values(Entry?.variableContainer?.functions_ || {})) {
            if (func?.content) codes.push([func.content, null]);
        }
        return codes;
    };

    const restoredLiveBlock = (block, objectId, lookup) => {
        const calcKeys = keysOf('calc_basic');
        const leftId = block?.params?.[calcKeys.LEFTHAND]?.id;
        if (
            block?.type !== 'calc_basic' ||
            typeof block.id !== 'string' ||
            (leftId !== markedBase(block.id) &&
                leftId !== block.id + MARK.scale &&
                !String(leftId).startsWith(block.id + 'erv_'))
        )
            return null;
        try {
            const stats = { compiled: 0, restored: 0 };
            const restored = reprojectRewrite(objectId, lookup, stats)(clone(block.toJSON()));
            return stats.restored > 0 &&
                restored?.id === block.id &&
                Object.hasOwn(NATIVE, restored.type) &&
                Array.isArray(restored.params)
                ? restored
                : null;
        } catch {
            return null;
        }
    };

    const compile = (source) =>
        known.size || stored.size
            ? rewriteArtifact(source, compileRewrite, '"entryroot_')
            : { artifact: source, changed: false, stats: { compiled: 0 } };
    const ensureRegistered = () => {
        if (registered) return true;
        const artifactOwner = globalThis[Symbol.for('entryroot.artifact-compiler/1')];
        if (artifactOwner?.contract !== 'entryroot.artifact-compiler/1') return false;
        registered = artifactOwner.register({
            id: ARTIFACT_ID,
            immutable: true,

            backup: (source) => compile(source).artifact,
            transform(source) {
                const outcome = compile(source);
                return {
                    artifact: outcome.artifact,
                    detail: { changed: outcome.changed, compiled: outcome.stats.compiled },
                };
            },
            reproject(artifact) {
                if (!choices.size) return { artifact, changed: false };
                const outcome = rewriteArtifact(artifact, reprojectRewrite, `${MARK.base}"`);
                return {
                    artifact: outcome.artifact,
                    changed: outcome.changed,
                    detail: { changed: outcome.changed, restored: outcome.stats.restored },
                };
            },

            needsReconcile(Entry) {
                if (!choices.size) return false;
                const lookup = runtimeLookup();

                return liveCodes(Entry).some(([code, objectId]) =>
                    (code.getBlockList?.(false, 'calc_basic') || []).some((block) =>
                        Boolean(restoredLiveBlock(block, objectId, lookup)),
                    ),
                );
            },
            report(event) {
                lastArtifactEvent = event && typeof event === 'object' ? clone(event) : null;
            },
        });
        return registered;
    };

    const validObjectCell = (cell) =>
        cell === null ||
        Boolean(
            cell &&
            typeof cell === 'object' &&
            /^[0-9a-f]{24}$/.test(String(cell.prefix)) &&
            /^[0-9a-z]{4}$/.test(String(cell.suffix)) &&
            ((cell.kind === 'variable' && cell.index === undefined) ||
                (cell.kind === undefined && Number.isInteger(cell.index) && cell.index >= 1)),
        );
    const validSharedCell = (cell) =>
        cell === null ||
        Boolean(
            cell &&
            typeof cell === 'object' &&
            typeof cell.entryId === 'string' &&
            cell.entryId.length > 0 &&
            cell.entryId.length <= 128 &&
            ((cell.kind === 'list' && Number.isInteger(cell.index) && cell.index >= 1) ||
                (cell.kind === 'variable' && cell.index === undefined)),
        );
    const validConfiguration = (item) =>
        Boolean(
            item &&
            typeof item.ownerKey === 'string' &&
            /^[0-9a-f]{64}$/.test(item.ownerKey) &&
            (item.packageId === undefined ||
                (typeof item.packageId === 'string' &&
                    item.packageId.length <= 128 &&
                    /^[a-z][a-z0-9.-]+$/.test(item.packageId))) &&
            Object.hasOwn(NATIVE, item.nativeBlock) &&
            typeof item.value === 'string' &&
            /^entryroot_[a-z][a-z0-9_]{0,31}$/.test(item.value) &&
            typeof item.label === 'string' &&
            item.label.length > 0 &&
            item.label.length <= 64 &&
            NATIVE[item.nativeBlock].bases.includes(item.base) &&
            validObjectCell(item.self) &&
            validSharedCell(item.shared) &&
            Object.hasOwn(item, 'selfScale') === Object.hasOwn(item, 'sharedScale') &&
            (!Object.hasOwn(item, 'selfScale') ||
                (validObjectCell(item.selfScale) && validSharedCell(item.sharedScale))),
        );
    const owner = Object.freeze({
        contract: CONTRACT,
        recoverUncompiled: (source) => compile(source).artifact,
        configure(specification) {
            if (
                !specification ||
                !Array.isArray(specification.choices) ||
                specification.choices.length > 4096
            )
                return null;
            if (specification.choices.some((item) => !validConfiguration(item))) return null;
            const next = new Map();
            const rejected = [];
            const counts = new Map();
            const group = (item) => item.nativeBlock + '.' + item.base;
            const ordered = specification.choices
                .slice()
                .sort(
                    (a, b) =>
                        a.ownerKey.localeCompare(b.ownerKey, 'en') || a.value.localeCompare(b.value, 'en'),
                );
            const captions = new Set();
            for (const item of ordered) counts.set(group(item), (counts.get(group(item)) || 0) + 1);
            for (const item of ordered) {
                const owner = item.packageId || item.ownerKey;
                const previous = known.get(item.value) || next.get(item.value) || stored.get(item.value);
                const scoped = item.value + ':' + owner;
                const conflict =
                    previous && previous.ownerKey !== item.ownerKey && previous.packageId !== owner;
                const value = conflict || known.has(scoped) ? scoped : item.value;
                const record = known.get(value);
                const code = next.has(value)
                    ? 'DUPLICATE_VALUE'
                    : record && (record.nativeBlock !== item.nativeBlock || record.base !== item.base)
                      ? 'MEANING_CHANGED'
                      : null;
                if (code) {
                    rejected.push(Object.freeze({ ownerKey: item.ownerKey, value: item.value, code }));
                    continue;
                }
                const competes = counts.get(group(item)) > 1;
                const id = item.packageId || item.ownerKey.slice(0, 8);
                const source = globalThis[Symbol.for('entryroot.dropdown-options/1')]?.displayName(
                    item.providerName,
                    id,
                );
                const base = competes ? item.label + ' · ' + (source || id) : item.label;
                let label = base;
                for (let n = 2; captions.has(label); n++) label = '(' + n + ') ' + base;
                captions.add(label);
                next.set(value, bindValue({ ...item, value, label, competes, original: item.value }));
            }
            if ((next.size || known.size) && !ensureRegistered()) return null;
            const nativeBlocks = new Set([
                ...[...next.values()].map((item) => item.nativeBlock),
                ...[...known.values()].map((item) => item.nativeBlock),
            ]);
            for (const nativeBlock of nativeBlocks) {
                if (!installNative(nativeBlock)) return null;
            }
            choices.clear();
            for (const [value, configuration] of next) {
                choices.set(value, configuration);
                known.set(
                    value,
                    Object.freeze({
                        nativeBlock: configuration.nativeBlock,
                        base: configuration.base,
                        ownerKey: configuration.ownerKey,
                        packageId: configuration.packageId,
                        original: configuration.original,
                        competing: configuration.competes || !!known.get(value)?.competing,
                    }),
                );
            }
            applyOptions();
            lastRejected = Object.freeze(rejected);
            return Object.freeze({
                entries: Object.freeze(
                    [...choices.values()].map((item) =>
                        Object.freeze({
                            nativeBlock: item.nativeBlock,
                            value: item.value,
                            base: item.base,
                        }),
                    ),
                ),
                rejected: lastRejected,
            });
        },

        restoreLoaded(convert) {
            const Entry = globalThis.Entry;
            const outcome = { restored: 0, failed: 0 };
            if (!choices.size || typeof convert !== 'function') return outcome;
            const lookup = runtimeLookup();
            for (const [code, objectId] of liveCodes(Entry)) {
                const targets = (code.getBlockList?.() || [])
                    .map((block) => [block, restoredLiveBlock(block, objectId, lookup)])
                    .filter(([, restored]) => restored);
                for (const [block, restored] of targets) {
                    try {
                        convert(block, restored);
                        outcome.restored += 1;
                    } catch {
                        outcome.failed += 1;
                    }
                }
            }
            return outcome;
        },
        facts() {
            return Object.freeze({
                contract: CONTRACT,
                configured: Object.freeze([...choices.keys()].sort()),
                rejected: lastRejected,
                known: Object.freeze([...known.keys()].sort()),
                patched: Object.freeze([...patched.keys()].sort()),
                artifactRegistered: registered,
                lastArtifactEvent: lastArtifactEvent ? clone(lastArtifactEvent) : null,
            });
        },
    });
    Object.defineProperty(globalThis, KEY, { value: owner });
})();
