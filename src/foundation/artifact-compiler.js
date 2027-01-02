'use strict';

(() => {
    const CONTRACT = 'entryroot.artifact-compiler/1';
    const KEY = Symbol.for(CONTRACT);
    if (typeof window !== 'undefined' && globalThis.location?.protocol === 'chrome-extension:') return;
    const currentOwner = globalThis[KEY];
    if (currentOwner?.contract === CONTRACT) return;

    const transforms = new Map();
    const ownedArtifacts = new WeakSet();
    let installedEntry = null;
    let rawExport = null;
    let wrappedExport = null;
    let rawLoad = null;
    let wrappedLoad = null;

    const nativeStringify = JSON.stringify;
    let stringifySwapped = false;

    const ownJSON = Object.freeze({
        parse: (...args) => Reflect.apply(globalThis.JSON.parse, globalThis.JSON, args),
        stringify: nativeStringify,
    });

    // 변환 중 직렬화가 다시 저장 경로로 들어오지 않도록 원래 함수를 사용한다.
    const withNativeStringify = (run) => {
        const host = globalThis.JSON;
        const current = host?.stringify;
        if (stringifySwapped || typeof current !== 'function' || current === nativeStringify) return run();
        try {
            host.stringify = nativeStringify;
        } catch {
            return run();
        }
        stringifySwapped = true;

        try {
            return run();
        } finally {
            if (host.stringify === nativeStringify) host.stringify = current;
            stringifySwapped = false;
        }
    };

    let loadPassDepth = 0;
    let beforeProjectLoad = null;
    let afterProjectLoad = null;
    let loadRevision = 0;

    const watchProject =
        (entry = globalThis.Entry, revision = loadRevision) =>
        () =>
            revision === loadRevision && entry === globalThis.Entry;

    const blockDragActive = () => {
        const workspace = globalThis.Entry?.getMainWS?.();
        return Boolean(
            workspace?.board?.dragBlock ||
            workspace?.overlayBoard?.dragBlock ||
            workspace?.selectedBoard?.dragBlock ||
            workspace?.getBlockMenu?.()?.dragBlock,
        );
    };
    const waitForBlockDrop = async (isCurrent = watchProject()) => {
        while (isCurrent() && blockDragActive()) {
            await new Promise((resolve) => setTimeout(resolve, 80));
        }
        return isCurrent();
    };

    const picturesLoading = (entry) => entry.Loader?.isLoaded?.() === false;
    const waitForPictures = async (entry, restoring = null) => {
        const isCurrent = restoring || watchProject(entry);
        let queued = entry.Loader?.queueCount;
        let changedAt = Date.now();
        while (isCurrent() && picturesLoading(entry)) {
            if (queued !== entry.Loader?.queueCount) {
                queued = entry.Loader?.queueCount;
                changedAt = Date.now();
            }

            const stalled = Date.now() - changedAt >= 60000;
            if (stalled && !restoring) return false;
            await new Promise((resolve) => setTimeout(resolve, stalled ? 1000 : 40));
        }
        return isCurrent();
    };
    const notifyLoaded = (entry, revision, preferredId, result) => {
        const isCurrent = watchProject(entry, revision);
        const ready = () => {
            if (!isCurrent()) return;
            setTimeout(() => {
                if (!isCurrent() || verbatimEntry === entry) return;
                try {
                    afterProjectLoad?.(preferredId, isCurrent);
                } catch {}
            }, 0);
        };

        if (typeof result?.then === 'function') result.then(ready, () => {});
        else ready();
        return result;
    };
    let reinstallRefused = null;
    let reinstallStatus = [];
    let exportPassDepth = 0;

    let verbatimEntry = null;
    const passLoad = (run) => {
        loadPassDepth += 1;
        try {
            return run();
        } finally {
            loadPassDepth -= 1;
        }
    };
    const passExport = (run) => {
        exportPassDepth += 1;
        try {
            return run();
        } finally {
            exportPassDepth -= 1;
        }
    };
    const clone = (value) => JSON.parse(nativeStringify(value));
    const siteSaving = () => {
        try {
            return [...document.querySelectorAll('[class*="title___"]')].some(
                (element) => /저장 중/.test(element.textContent || '') && element.getClientRects().length > 0,
            );
        } catch {
            return true;
        }
    };

    const findAppController = () => {
        try {
            const input = [...document.querySelectorAll('input[type="file"][accept=".ent"]')].find((item) =>
                Object.keys(item).some((key) => key.startsWith('__reactFiber$')),
            );
            const key = input && Object.keys(input).find((name) => name.startsWith('__reactFiber$'));
            for (
                let fiber = key ? input[key] : null, depth = 0;
                fiber && depth < 200;
                fiber = fiber.return, depth += 1
            ) {
                const value = fiber.dependencies?.firstContext?.memoizedValue;
                if (
                    typeof value?.reloadEntry === 'function' &&
                    typeof value.saveProject === 'function' &&
                    typeof value.exportProjectData === 'function'
                )
                    return value;
            }
        } catch {}
        return null;
    };

    const exportIntent = () => {
        const app = findAppController();
        return app && app.isSaving !== true ? 'backup' : 'save';
    };

    const deferredRedraws = new WeakSet();
    const withListRedrawDeferred = (run, strict = false) => {
        const container = globalThis.Entry?.variableContainer;
        const original = container?.updateList;
        if (typeof original !== 'function' || original.__entryRootListRedrawDeferred === true) return run();
        const ownProperty = Object.prototype.hasOwnProperty.call(container, 'updateList');
        let requested = false;
        const deferred = function () {
            requested = true;
        };
        deferredRedraws.add(deferred);
        Object.defineProperty(deferred, '__entryRootListRedrawDeferred', { value: true });
        container.updateList = deferred;
        try {
            return run();
        } finally {
            if (container.updateList === deferred) {
                if (ownProperty) container.updateList = original;
                else delete container.updateList;
            }
            if (requested) {
                if (strict) Reflect.apply(original, container, []);
                else {
                    try {
                        Reflect.apply(original, container, []);
                    } catch {}
                }
            }
        }
    };
    const validId = (value) =>
        typeof value === 'string' &&
        /^[a-z][a-z0-9.-]*(?:\.[a-z0-9-]+)*\/v[1-9][0-9]*$/.test(value) &&
        value.length <= 160;
    const report = (record, event) => {
        try {
            record.report?.(Object.freeze(event));
        } catch {}
    };
    const checkOutput = (artifact, mode) => {
        for (const [id, record] of transforms) {
            try {
                record.finalCheck?.(artifact, mode);
            } catch {
                report(record, { status: 'FAILED', id, code: 'ARTIFACT_FINAL_CHECK_FAILED' });
            }
        }
    };
    const BACKUP_NOTES = 'entryRootBackupNotes';

    const savedFormActive = (artifact) => {
        const owner = globalThis[Symbol.for('entryroot.block-data.saved-identity/1')];
        try {
            return Boolean(owner?.editorSavedForm?.() && owner.isSavedForm?.(artifact));
        } catch {
            return false;
        }
    };
    const runsOn = (record, artifact) => record.savedForm || !savedFormActive(artifact);
    const reprojectArtifact = (
        source,
        sourceOwned = false,
        deferNativeDefaults = false,
        afterPlacement = false,
    ) => {
        let artifact;
        let changed = false;
        const pendingReports = [];
        try {
            artifact = clone(source);
            const notes =
                artifact?.[BACKUP_NOTES] && typeof artifact[BACKUP_NOTES] === 'object'
                    ? artifact[BACKUP_NOTES]
                    : null;
            if (notes) delete artifact[BACKUP_NOTES];
            const filled = new Map();
            const seen = { decoded: false };
            eachScript(artifact, (text) => fillMissingStatements(text, filled, seen));
            changed = seen.decoded;

            lowerFlowBlocks(artifact, false);
            for (const [id, record] of [...transforms.entries()].sort((left, right) =>
                right[0].localeCompare(left[0], 'en'),
            )) {
                if (
                    (afterPlacement && !record.afterPlacement) ||
                    typeof record.reproject !== 'function' ||
                    !runsOn(record, artifact)
                )
                    continue;
                const outcome = record.reproject(
                    artifact,
                    Object.freeze({
                        sourceOwned,
                        deferNativeDefaults,
                        backupNote: notes?.[id] ?? null,
                    }),
                );
                if (
                    !outcome ||
                    typeof outcome !== 'object' ||
                    !Object.hasOwn(outcome, 'artifact') ||
                    !outcome.artifact ||
                    typeof outcome.artifact !== 'object' ||
                    typeof outcome.changed !== 'boolean'
                ) {
                    throw new Error('ARTIFACT_REPROJECT_RESULT_INVALID');
                }
                artifact = outcome.artifact;
                changed ||= outcome.changed;
                pendingReports.push([
                    record,
                    {
                        status: 'REPROJECTED',
                        id,
                        detail:
                            outcome.detail && typeof outcome.detail === 'object'
                                ? clone(outcome.detail)
                                : null,
                    },
                ]);
            }
            if (filled.size) eachScript(artifact, (text) => unfillStatements(text, filled));
        } catch (error) {
            const code =
                typeof error?.message === 'string' && /^[A-Z][A-Z0-9_]{0,95}$/.test(error.message)
                    ? error.message
                    : 'ARTIFACT_REPROJECT_FAILED';
            for (const [id, record] of transforms) {
                report(record, { status: 'REPROJECT_FAILED', id, code });
            }

            const plain = withDecodedBlockIds(source);
            return { artifact: plain, changed: plain !== source, failed: true };
        }
        for (const [record, event] of pendingReports) report(record, event);
        return { artifact, changed, failed: false };
    };

    const COMPACT_DEFAULTS = Object.freeze({
        movable: null,
        deletable: 1,
        emphasized: false,
        readOnly: null,
        copyable: true,
        assemble: true,
    });
    const COMPACT_CACHE_CHARS = 64 * 1024 * 1024;
    const compaction = { state: 'unchecked', reason: '', scripts: 0, reused: 0, kept: 0, savedChars: 0 };
    const compactCache = new Map();
    let compactCacheChars = 0;
    const resetCompactionCache = () => {
        compactCache.clear();
        compactCacheChars = 0;
    };

    const isBlockNode = (value) =>
        value && typeof value === 'object' && !Array.isArray(value) && typeof value.type === 'string';
    const walkBlocks = (threads, visit) => {
        const step = (block, nested) => {
            if (!isBlockNode(block)) return;
            visit(block, nested);
            if (Array.isArray(block.params)) block.params.forEach((param) => step(param, true));
            if (Array.isArray(block.statements)) {
                block.statements.forEach(
                    (thread) => Array.isArray(thread) && thread.forEach((child) => step(child, true)),
                );
            }
        };
        threads.forEach(
            (thread) => Array.isArray(thread) && thread.forEach((block, index) => step(block, index > 0)),
        );
    };
    const stripDefaults = (block, nested) => {
        for (const [key, value] of Object.entries(COMPACT_DEFAULTS)) {
            if (Object.hasOwn(block, key) && block[key] === value) delete block[key];
        }
        if (Array.isArray(block.extensions) && block.extensions.length === 0) delete block.extensions;
        if (Array.isArray(block.params) && Array.isArray(block.statements) && block.statements.length === 0)
            delete block.statements;

        if (nested) for (const key of ['x', 'y']) if (block[key] === 0) delete block[key];
    };
    // 생략한 기본값은 편집기에 다시 표시하기 전에 복원한다.
    const restoreDefaults = (block, nested) => {
        for (const [key, value] of Object.entries(COMPACT_DEFAULTS)) {
            if (!Object.hasOwn(block, key)) block[key] = value;
        }
        if (!Object.hasOwn(block, 'extensions')) block.extensions = [];
        if (Array.isArray(block.params) && !Object.hasOwn(block, 'statements')) block.statements = [];
        if (nested) for (const key of ['x', 'y']) if (!Object.hasOwn(block, key)) block[key] = 0;
    };

    const fillMissingStatements = (text, filled, seen) => {
        if (typeof text !== 'string' || text.length < 2) return text;
        try {
            const threads = JSON.parse(text);
            if (!Array.isArray(threads)) return text;
            const decoded = decodeBlockIds(threads);
            let added = 0;
            walkBlocks(threads, (block) => {
                if (Array.isArray(block.params) && !Object.hasOwn(block, 'statements')) {
                    block.statements = [];
                    added += 1;
                }
            });
            if (!added && !decoded) return text;
            const out = nativeStringify(threads);
            if (decoded) seen.decoded = true;
            else filled.set(out, text);
            return out;
        } catch {
            return text;
        }
    };

    const ID_MARK = '~';
    const LONG_ID = 24;
    const ID_DEF = /^~([0-9a-z]+)=([^.=~]+)\.([\s\S]*)$/;
    const ID_USE = /^~([0-9a-z]+)\.([\s\S]*)$/;

    const compactScripts = (artifact) => {
        const jobs = [];
        const reserved = new Set();
        const prepare = (item, field) => {
            const text = item?.[field];
            if (typeof text !== 'string' || text.length < 2) return;
            jobs.push({ item, field, text });
            if (!text.includes(ID_MARK) && !/\\u007e/i.test(text)) return;
            let threads;
            try {
                threads = JSON.parse(text);
            } catch {
                return;
            }
            if (!Array.isArray(threads)) return;
            walkBlocks(threads, (block) => {
                if (typeof block.id !== 'string' || !block.id.startsWith(ID_MARK)) return;
                const key = /^~([0-9a-z]+)[=.]/.exec(block.id);
                if (key) reserved.add(key[1]);
            });
        };
        for (const item of Array.isArray(artifact.objects) ? artifact.objects : []) prepare(item, 'script');
        for (const item of Array.isArray(artifact.functions) ? artifact.functions : [])
            prepare(item, 'content');

        jobs.sort(
            (a, b) =>
                b.text.length - a.text.length || (a.item.id < b.item.id ? -1 : a.item.id > b.item.id ? 1 : 0),
        );
        const space = { next: 0, reserved };
        for (const { item, field, text } of jobs) item[field] = compactScript(text, space);
    };
    const encodeBlockIds = (threads, space) => {
        const long = [];
        let marked = false;
        walkBlocks(threads, (block) => {
            if (typeof block.id !== 'string') return;
            if (block.id[0] === ID_MARK) marked = true;
            else if (block.id.length >= LONG_ID) long.push(block);
        });
        if (marked || long.length < 2) return space.next;
        const plan = (width) => {
            let next = space.next;
            const groups = new Map();
            for (const block of long) {
                const key = block.id.slice(0, block.id.length > width + 1 ? width : LONG_ID);
                if (!groups.has(key)) groups.set(key, []);
                groups.get(key).push(block);
            }
            const codes = [];
            let reduction = 0;
            for (const list of groups.values()) {
                if (list.length < 2) continue;
                let prefix = list[0].id;
                for (const { id } of list) {
                    let i = 0;
                    while (i < prefix.length && i < id.length && prefix[i] === id[i]) i += 1;
                    prefix = prefix.slice(0, i);
                }
                let length = prefix.length;
                for (const block of list) length = Math.min(length, block.id.length - 1);
                prefix = prefix.slice(0, length);
                if (/[.=~]/.test(prefix)) continue;
                if (length < LONG_ID) continue;
                while (space.reserved.has(next.toString(36))) next += 1;
                const key = (next++).toString(36);
                reduction += list.length * (length - key.length - 2) - length - 1;
                codes.push({ list, key, prefix });
            }
            return { codes, reduction, next };
        };

        let best = plan(LONG_ID);
        if (
            long.length >= 128 &&
            long.some((block) => block.id.length > 57) &&
            long.every((block) => /^[0-9A-Za-z_-]+$/.test(block.id))
        ) {
            const split = plan(56);
            if (split.reduction > best.reduction) best = split;
        }
        for (const { list, key, prefix } of best.codes) {
            list.forEach((block, index) => {
                const tail = block.id.slice(prefix.length);
                block.id = index === 0 ? `${ID_MARK}${key}=${prefix}.${tail}` : `${ID_MARK}${key}.${tail}`;
            });
        }
        return best.next;
    };
    const decodeBlockIds = (threads) => {
        const defs = new Map();
        const refs = [];
        let conflict = false;
        walkBlocks(threads, (block) => {
            if (typeof block.id !== 'string' || block.id[0] !== ID_MARK) return;
            const def = ID_DEF.exec(block.id);
            if (def) {
                if (defs.has(def[1]) || def[2].length < LONG_ID - 1 || !def[3]) conflict = true;
                defs.set(def[1], def[2]);
                refs.push([block, def[1], def[3]]);
            } else {
                const use = ID_USE.exec(block.id);
                if (use) refs.push([block, use[1], use[2]]);
            }
        });
        if (conflict || !defs.size) return false;

        const ids = new Set();
        for (const [, key, tail] of refs) {
            if (!defs.has(key) || !tail) return false;
            const id = defs.get(key) + tail;
            if (ids.has(id)) return false;
            ids.add(id);
        }
        walkBlocks(threads, (block) => {
            if (ids.has(block.id)) conflict = true;
        });
        if (conflict) return false;
        for (const [block, key, tail] of refs) block.id = defs.get(key) + tail;
        return true;
    };
    const unfillStatements = (text, filled) => (filled.has(text) ? filled.get(text) : text);
    const withDecodedBlockIds = (source) => {
        const scripts = [
            ...(Array.isArray(source.objects) ? source.objects.map((o) => o?.script) : []),
            ...(Array.isArray(source.functions) ? source.functions.map((f) => f?.content) : []),
        ];
        if (!scripts.some((text) => typeof text === 'string' && /"id"\s*:\s*"~/.test(text))) return source;
        const artifact = clone(source);
        eachScript(artifact, (text) => {
            try {
                const threads = JSON.parse(text);
                return Array.isArray(threads) && decodeBlockIds(threads) ? nativeStringify(threads) : text;
            } catch {
                return text;
            }
        });
        return artifact;
    };
    const eachScript = (artifact, change) => {
        for (const object of Array.isArray(artifact?.objects) ? artifact.objects : []) {
            if (object && typeof object.script === 'string') object.script = change(object.script);
        }
        for (const fn of Array.isArray(artifact?.functions) ? artifact.functions : []) {
            if (fn && typeof fn.content === 'string') fn.content = change(fn.content);
        }
    };
    const sameJson = (left, right) => {
        if (left === right) return true;
        if (Array.isArray(left)) {
            return (
                Array.isArray(right) &&
                left.length === right.length &&
                left.every((item, index) => sameJson(item, right[index]))
            );
        }
        if (!left || !right || typeof left !== 'object' || typeof right !== 'object' || Array.isArray(right))
            return false;
        const keys = Object.keys(left);
        return (
            keys.length === Object.keys(right).length &&
            keys.every((key) => Object.hasOwn(right, key) && sameJson(left[key], right[key]))
        );
    };
    const liveBlockSchema = (Entry) => {
        for (const object of Entry?.container?.getAllObjects?.() || []) {
            const threads = object?.script?.getThreads?.() || [];
            for (const thread of threads) {
                const block = thread?.getFirstBlock?.() || thread?.getBlockList?.()?.[0];
                if (block?.schema && typeof block.schema === 'object') return block.schema;
            }
        }
        return null;
    };
    const compactionReady = (Entry) => {
        if (compaction.state === 'enabled') return true;
        if (compaction.state === 'disabled') return false;
        try {
            if (globalThis.localStorage?.getItem('entryroot.save-compaction') === 'off') {
                Object.assign(compaction, { state: 'disabled', reason: 'USER_DISABLED' });
                return false;
            }
        } catch {}
        const schema = liveBlockSchema(Entry);

        if (!schema) return false;
        const expected = { ...COMPACT_DEFAULTS, x: 0, y: 0 };
        for (const [key, value] of Object.entries(expected)) {
            if (!Object.is(schema[key], value)) {
                Object.assign(compaction, {
                    state: 'disabled',
                    reason: 'ENTRY_BLOCK_DEFAULT_CHANGED:' + key,
                });
                return false;
            }
        }
        for (const key of ['extensions', 'statements']) {
            if (!Array.isArray(schema[key]) || schema[key].length !== 0) {
                Object.assign(compaction, {
                    state: 'disabled',
                    reason: 'ENTRY_BLOCK_DEFAULT_CHANGED:' + key,
                });
                return false;
            }
        }
        compaction.state = 'enabled';
        return true;
    };

    const rememberCompacted = (text, result, start, next) => {
        const chars = text.length + (result === text ? 0 : result.length) + 32;
        if (chars > COMPACT_CACHE_CHARS) return;
        if (compactCacheChars + chars > COMPACT_CACHE_CHARS) resetCompactionCache();
        compactCacheChars -= compactCache.get(text)?.chars ?? 0;
        compactCache.set(text, { result, start, next, chars });
        compactCacheChars += chars;
    };
    const compactScript = (text, space) => {
        const start = space.next;
        const cached = space.reserved.size ? null : compactCache.get(text);
        if (cached && (cached.start === start || cached.start === cached.next)) {
            compaction.reused += 1;
            space.next += cached.next - cached.start;
            return cached.result;
        }
        let result = text;
        try {
            const original = JSON.parse(text);
            if (Array.isArray(original)) {
                const stripped = JSON.parse(text);
                walkBlocks(stripped, stripDefaults);
                const next = encodeBlockIds(stripped, space);
                const candidate = nativeStringify(stripped);
                const restored = JSON.parse(candidate);
                decodeBlockIds(restored);
                walkBlocks(restored, restoreDefaults);
                if (sameJson(restored, original)) {
                    result = candidate;
                    space.next = next;
                } else compaction.kept += 1;
            }
        } catch {
            compaction.kept += 1;
        }
        compaction.scripts += 1;
        compaction.savedChars += text.length - result.length;
        if (!space.reserved.size) rememberCompacted(text, result, start, space.next);
        return result;
    };
    const compactArtifact = (artifact) => {
        try {
            if (!compactionReady(globalThis.Entry)) return artifact;
            compactScripts(artifact);
        } catch {
            Object.assign(compaction, { state: 'disabled', reason: 'COMPACTION_FAILED' });
        }
        return artifact;
    };

    const keepNativeStringify = () => {
        const host = globalThis.JSON;
        if (!host || stringifySwapped || host.stringify === nativeStringify) return;
        try {
            host.stringify = nativeStringify;
        } catch {}
    };

    const BLOCK_PICK = ['x', 'y', 'movable', 'deletable', 'emphasized', 'readOnly'];

    const BLOCK_SOURCE_HASH = '15a35d4b';
    const sourceHash = (fn) => {
        const text = Function.prototype.toString.call(fn).replace(/(?<![\w$."'])[A-Za-z_$](?![\w$])/g, '_');
        let hash = 0x811c9dc5;
        for (let i = 0; i < text.length; i += 1)
            hash = Math.imul(hash ^ text.charCodeAt(i), 0x01000193) >>> 0;
        return hash.toString(16);
    };
    const fastBlockJSON = () => {
        const Block = globalThis.Entry?.Block;
        const original = Block?.prototype?.toJSON;
        if (typeof original !== 'function' || original.__entryRootFastJSON) return;
        if (sourceHash(original) !== BLOCK_SOURCE_HASH) return;

        const skipKept = new Set(['view', 'thread', 'events']);
        const skipNew = new Set([...skipKept, 'id']);
        const fast = function toJSON(isNew, excludeData = [], option = {}) {
            if (
                !Array.isArray(excludeData) ||
                excludeData.some((key) => typeof key !== 'string' || /[.[\]]/.test(key))
            ) {
                return Reflect.apply(original, this, arguments);
            }
            const Entry = globalThis.Entry;
            const json = this._toJSON();
            const view = this.view;
            json.params = json.params.map((param, index) =>
                param instanceof Entry.Block
                    ? param.toJSON(isNew, excludeData, option)
                    : option.captureDynamic && view.getParam(index) instanceof Entry.FieldDropdownDynamic
                      ? view.getParam(index).getTextValue()
                      : param,
            );
            const args = [isNew, undefined, excludeData, option];
            json.statements = json.statements.map((thread) => thread.toJSON(...args));
            if (this._backupParams) {
                json._backupParams = this._backupParams.map((param) =>
                    param instanceof Entry.Block ? param.toJSON() : param,
                );
            }
            if (this._comment) {
                let comment = this._comment;
                if (this._comment instanceof Entry.Comment) {
                    comment = this._comment.toJSON();
                    delete comment.id;
                }
                json.comment = comment;
            }
            const skip = excludeData.length
                ? new Set(['view', 'thread', 'events', ...(isNew ? ['id'] : []), ...excludeData])
                : isNew
                  ? skipNew
                  : skipKept;
            const out = {};
            for (const key in json) if (!skip.has(key)) out[key] = json[key];
            for (const key of BLOCK_PICK) if (key in this) out[key] = this[key];
            return out;
        };
        Object.defineProperty(fast, '__entryRootFastJSON', { value: true });
        Object.defineProperty(fast, '__entryRootOriginal', { value: original });
        try {
            Block.prototype.toJSON = fast;
        } catch {}
    };

    const BLOCK_LIST_HASH = '31abfa72';
    const THREAD_LIST_HASH = '8379ffd0';
    const blockListOriginals = new WeakMap();
    const fastBlockList = () => {
        const Entry = globalThis.Entry;
        const Block = Entry?.Block;
        const Thread = Entry?.Thread;
        const blockOriginal = Block?.prototype?.getBlockList;
        const threadOriginal = Thread?.prototype?.getBlockList;
        if (
            typeof blockOriginal !== 'function' ||
            typeof threadOriginal !== 'function' ||
            blockOriginal.__entryRootFastList ||
            threadOriginal.__entryRootFastList
        )
            return;
        if (sourceHash(blockOriginal) !== BLOCK_LIST_HASH || sourceHash(threadOriginal) !== THREAD_LIST_HASH)
            return;
        let fastBlock = null;
        let fastThread = null;

        const add = (out, list, compact) => {
            if (!Array.isArray(list)) {
                if (!compact || list) out.push(list);
                return;
            }
            for (let i = 0; i < list.length; i += 1) if (!compact || list[i]) out.push(list[i]);
        };
        const walkThread = (thread, primitive, type, out) => {
            const data = thread._data;
            for (let i = 0, length = data.length; i < length; i += 1) {
                const item = data[i];
                if (item.constructor !== Block) continue;
                if (item.getBlockList === fastBlock) walkBlock(item, primitive, type, out, true);
                else add(out, item.getBlockList(primitive, type), true);
            }
        };
        const walkBlock = (block, primitive, type, out, compact) => {
            if (!block._schema && !block.loadSchema()) return;
            if (primitive && block._schema.isPrimitive) return;
            if ((type || block.type) === block.type) out.push(block);
            for (const values of [block.params, block.statements]) {
                for (const value of values) {
                    const kind = value && value.constructor;
                    if (kind === Block) {
                        if (value.getBlockList === fastBlock) walkBlock(value, primitive, type, out, compact);
                        else add(out, value.getBlockList(primitive, type), compact);
                    } else if (kind === Thread) {
                        if (value.getBlockList === fastThread) walkThread(value, primitive, type, out);
                        else add(out, value.getBlockList(primitive, type), compact);
                    }
                }
            }
        };
        fastBlock = function getBlockList(primitive, type) {
            if (Array.isArray(type)) return Reflect.apply(blockOriginal, this, arguments);
            const out = [];
            walkBlock(this, primitive, type, out, false);
            return out;
        };
        fastThread = function getBlockList(primitive, type) {
            if (Array.isArray(type)) return Reflect.apply(threadOriginal, this, arguments);
            const out = [];
            walkThread(this, primitive, type, out);
            return out;
        };
        for (const [owner, fast, original] of [
            [Block.prototype, fastBlock, blockOriginal],
            [Thread.prototype, fastThread, threadOriginal],
        ]) {
            Object.defineProperty(fast, '__entryRootFastList', { value: true });
            Object.defineProperty(fast, '__entryRootOriginal', { value: original });
            blockListOriginals.set(fast, original);
            try {
                owner.getBlockList = fast;
            } catch {}
        }
    };
    let clearProject = (entry, run) => run();
    let clearBoundaryInstalled = false;
    const clearLoadedProject = (entry) =>
        clearProject(entry, () => Reflect.apply(entry.clearProject, entry, []));

    const BOARD_REDRAW_HASH = 'ac18a8b7';
    const CODE_VIEW_REDRAW_HASH = '55772f7c';
    const CODE_MAP_HASH = '800e8194';
    const COLLECTION_MAP_HASH = 'bb8c03ba';
    const MOUSE_WHEEL_HASH = 'b2ab68e9';
    const SCROLL_HASH = '80908430';
    const REDRAW_SLICE_MS = 24;
    const WHEEL_CLAMP_MARGIN = 32;
    let pendingRedraw = null;
    let redrawRunning = false;
    const sourceVerdicts = new WeakMap();
    const sameSource = (fn, hash) => {
        if (typeof fn !== 'function') return false;
        if (!sourceVerdicts.has(fn)) sourceVerdicts.set(fn, sourceHash(fn) === hash);
        return sourceVerdicts.get(fn);
    };
    const splitVisible = (threads, root, byRoot) => {
        const area = root?.ownerSVGElement?.getBoundingClientRect?.();
        const front = [];
        const back = [];
        for (const thread of threads) {
            const group = thread.view ? thread.getFirstBlock?.()?.view?.svgGroup : null;
            if (group && byRoot) byRoot.set(group, thread);

            if (group?.closest?.('[data-parked]')) {
                back.push(thread);
                continue;
            }
            const box = area && group?.getBoundingClientRect?.();
            const shown =
                box &&
                box.width + box.height > 0 &&
                box.right > area.left &&
                box.left < area.right &&
                box.bottom > area.top &&
                box.top < area.bottom;
            (shown ? front : back).push(thread);
        }
        return { front, back };
    };
    const redrawThread = (state, thread) => {
        state.done.add(thread);
        if (thread.view) thread.view.reDraw();
        else thread.createView(state.view.board);
    };

    const SPLIT_MIN_BLOCKS = 200;
    const SPLIT_PAUSE_MS = 80;
    let collecting = null;
    let pointerHeld = false;
    const seamedPrototypes = new WeakSet();
    const installRedrawSeams = (Entry) => {
        const seams = [
            [Entry.ThreadView?.prototype, 'thread'],
            [Entry.BlockView?.prototype, 'block'],
        ];
        if (seams.some(([owner]) => typeof owner?.reDraw !== 'function')) return false;
        for (const [owner, kind] of seams) {
            if (seamedPrototypes.has(owner)) continue;
            seamedPrototypes.add(owner);
            const original = owner.reDraw;
            const seam = function reDraw() {
                if (collecting?.kind === kind) {
                    collecting.items.push({ kind, view: this });
                    return undefined;
                }
                return Reflect.apply(original, this, arguments);
            };
            Object.defineProperty(seam, '__entryRootOriginal', { value: original });
            owner.reDraw = seam;
        }
        return true;
    };

    const splittable = (thread) => {
        try {
            if (!thread.view || typeof thread.getBlockList !== 'function') return false;
            const blocks = thread.getBlockList(false);
            return (
                blocks.length >= SPLIT_MIN_BLOCKS &&
                !blocks.some((block) => block.comment || block._comment || block.extensions?.length)
            );
        } catch {
            return false;
        }
    };
    const orderRedraw = (front, back, split) => {
        const small = front.filter((thread) => !split.has(thread));
        return {
            small: small.length,
            order: [...small, ...front.filter((thread) => split.has(thread)), ...back],
        };
    };
    const redrawUnit = ({ kind, view }) => {
        const model = kind === 'thread' ? view.thread : view.block;
        if (!model || model.view !== view) return [];
        const items = [];
        collecting = { kind: kind === 'thread' ? 'block' : 'thread', items };
        try {
            view.reDraw();
        } finally {
            collecting = null;
        }
        return items;
    };
    const runRedrawUnit = (state) => {
        const items = redrawUnit(state.work.pop());
        for (let i = items.length - 1; i >= 0; i -= 1) state.work.push(items[i]);
    };

    const runRedrawSlice = (state, minimum, deadline) => {
        redrawRunning = true;
        let drawn = 0;
        try {
            while (state.work.length || state.index < state.order.length) {
                if (state.work.length) {
                    runRedrawUnit(state);
                } else {
                    const thread = state.order[state.index];
                    state.index += 1;
                    if (state.done.has(thread)) continue;
                    if (state.split.has(thread)) {
                        state.done.add(thread);
                        if (thread.view) state.work.push({ kind: 'thread', view: thread.view });
                    } else {
                        redrawThread(state, thread);
                    }
                }
                drawn += 1;
                if (drawn >= minimum && performance.now() >= deadline) break;
            }
        } catch (error) {
            state.index = state.order.length;
            state.work.length = 0;
            throw error;
        } finally {
            redrawRunning = false;
            if (!state.work.length && state.index >= state.order.length && pendingRedraw === state)
                pendingRedraw = null;
        }
    };

    const finishForInput = () => {
        const state = pendingRedraw;
        if (!state || redrawRunning) return;
        if (state.deferred && state.restart) {
            clearTimeout(state.timer);
            pendingRedraw = null;
            state.restart();
            return;
        }
        if (!state.split?.size) {
            finishBoardRedraw();
            return;
        }
        redrawRunning = true;
        try {
            for (let i = state.index; i < state.order.length; i += 1) {
                const thread = state.order[i];
                if (!state.done.has(thread) && !state.split.has(thread)) redrawThread(state, thread);
            }
        } catch (error) {
            state.index = state.order.length;
            state.work.length = 0;
            pendingRedraw = null;
            throw error;
        } finally {
            redrawRunning = false;
        }
    };

    const finishBoardRedraw = () => {
        const state = pendingRedraw;
        if (!state || redrawRunning) return false;
        clearTimeout(state.timer);
        if (state.deferred) {
            pendingRedraw = null;
            Reflect.apply(state.original, state.deferred, []);
            return true;
        }
        runRedrawSlice(state, Infinity, Infinity);
        return true;
    };
    const dropBoardRedraw = () => {
        const state = pendingRedraw;
        if (!state || redrawRunning) return;
        clearTimeout(state.timer);
        pendingRedraw = null;
    };

    const finishRedrawAt = (target, pressed = false) => {
        const state = pendingRedraw;
        if (!state?.byRoot || redrawRunning || !target) return;

        if (!pressed && redrawMustWait(state)) return;
        let nearest = null;
        for (let node = target; node && node !== state.root; node = node.parentNode) {
            nearest ||= node.blockView || null;
            const thread = state.byRoot.get(node);
            if (!thread) continue;
            if (state.split.has(thread)) {
                if (!nearest || state.touched.has(nearest)) return;
                state.touched.add(nearest);
                redrawRunning = true;
                try {
                    redrawUnit({ kind: 'block', view: nearest });
                } finally {
                    redrawRunning = false;
                }
                return;
            }
            if (state.done.has(thread)) return;
            redrawRunning = true;
            try {
                redrawThread(state, thread);
            } finally {
                redrawRunning = false;
            }
            if (!state.work.length && state.done.size >= state.order.length && pendingRedraw === state) {
                clearTimeout(state.timer);
                pendingRedraw = null;
            }
            return;
        }
    };
    const redrawMustWait = (state) => {
        if (!state.split.size) return false;
        if (pointerHeld) return true;
        try {
            return globalThis[Symbol.for('entryroot.editor-scale/1')]?.busy?.() === true;
        } catch {
            return false;
        }
    };
    const scheduleRedrawSlice = (state, delay = 0) => {
        state.timer = setTimeout(() => {
            if (pendingRedraw !== state || redrawRunning) return;
            if (redrawMustWait(state)) {
                scheduleRedrawSlice(state, SPLIT_PAUSE_MS);
                return;
            }
            let minimum = 1;
            if (state.resort) {
                state.resort = false;
                const rest = state.order.slice(state.index).filter((thread) => !state.done.has(thread));
                const { front, back } = splitVisible(rest, state.root);
                const next = orderRedraw(front, back, state.split);

                const finished = state.order.slice(state.index).filter((thread) => state.done.has(thread));
                state.order = state.order.slice(0, state.index).concat(finished, next.order);
                state.index += finished.length;
                minimum = Math.max(1, next.small);
            }
            runRedrawSlice(state, minimum, performance.now() + REDRAW_SLICE_MS);
            if (pendingRedraw === state) scheduleRedrawSlice(state);
        }, delay);
    };

    const scrollUnclamped = (board, dx, dy) => {
        const rect = board.getSvgDomRect();
        const box = board.svgBlockGroup.getBoundingClientRect();
        const offset = board.offset();
        if (!(box.width && box.height)) return true;
        const clamp = (value, start, size, span) =>
            span / 2 > size
                ? Math.min(span - size - start - 1, Math.max(1 - start, value))
                : Math.min(span / 2 - start, Math.max(span / 2 - start - size, value));
        const left = box.left - offset.left;
        const top = box.top - offset.top;
        for (const shift of [-WHEEL_CLAMP_MARGIN, 0, WHEEL_CLAMP_MARGIN]) {
            for (const grow of [-WHEEL_CLAMP_MARGIN, 0, WHEEL_CLAMP_MARGIN]) {
                if (clamp(dx, left + shift, box.width + grow, rect.width) !== dx) return false;
                if (clamp(dy, top + shift, box.height + grow, rect.height) !== dy) return false;
            }
        }
        return true;
    };

    const keepOnWheel = (event) => {
        const state = pendingRedraw;
        if (!state?.byRoot || redrawRunning) return false;
        const board = state.board;
        const svg = board?.svgDom?.[0];
        const target = event?.target;
        if (!svg || !target || typeof svg.contains !== 'function') return false;
        if (!svg.contains(target)) return true;
        if (
            !sameSource(board.mouseWheel, MOUSE_WHEEL_HASH) ||
            !sameSource(board.scroller?.scroll, SCROLL_HASH)
        )
            return false;
        const dx = event.wheelDeltaX || -event.deltaX;
        const dy = event.wheelDeltaY || -event.deltaY;
        if (dx !== 0 || !Number.isFinite(dy) || !scrollUnclamped(board, dx, dy)) return false;
        state.resort = true;
        return true;
    };
    const runBefore = (owner, name, first) => {
        const original = owner?.[name];
        if (typeof original !== 'function' || original.__entryRootFinishRedraw) return;
        const wrapped = function (...args) {
            first(args);
            return Reflect.apply(original, this, args);
        };
        Object.defineProperty(wrapped, '__entryRootFinishRedraw', { value: true });
        Object.defineProperty(wrapped, '__entryRootOriginal', { value: original });
        try {
            owner[name] = wrapped;
        } catch {}
    };
    let redrawInputsBound = false;
    const sliceBoardRedraw = () => {
        const Entry = globalThis.Entry;
        const boardPrototype = Entry?.Board?.prototype;
        const original = boardPrototype?.reDraw;
        const codeViewRedraw = Entry?.CodeView?.prototype?.reDraw;
        const codeMap = Entry?.Code?.prototype?.map;
        const Collection = Entry?.Collection;
        const collectionMap = Collection?.prototype?.map;
        if (
            typeof original !== 'function' ||
            original.__entryRootSlicedRedraw ||
            typeof codeViewRedraw !== 'function' ||
            typeof codeMap !== 'function' ||
            typeof collectionMap !== 'function'
        )
            return;
        if (
            sourceHash(original) !== BOARD_REDRAW_HASH ||
            sourceHash(codeViewRedraw) !== CODE_VIEW_REDRAW_HASH ||
            sourceHash(codeMap) !== CODE_MAP_HASH ||
            sourceHash(collectionMap) !== COLLECTION_MAP_HASH
        )
            return;
        let seamed = false;
        try {
            seamed = installRedrawSeams(Entry);
        } catch {}
        const sliced = function reDraw() {
            if (pendingRedraw && !redrawRunning) {
                const previous = pendingRedraw;
                const divided = Boolean(previous.split?.size || previous.restart);
                if (divided) {
                    if (previous.deferred) clearTimeout(previous.timer);
                    else {
                        finishForInput();
                        dropBoardRedraw();
                    }
                } else {
                    finishBoardRedraw();
                }
                const state = { deferred: this, original, timer: 0 };
                if (divided) state.restart = () => sliced.call(state.deferred);
                state.timer = setTimeout(() => {
                    if (pendingRedraw !== state) return;
                    pendingRedraw = null;
                    sliced.call(state.deferred);
                }, 0);
                pendingRedraw = state;
                return;
            }
            const code = this.code;
            const view = code && code.view;
            const root = this.svgBlockGroup;
            const area = root?.ownerSVGElement?.getBoundingClientRect?.();
            const threads = code?._data;
            if (
                !view ||
                redrawRunning ||
                !area ||
                view.reDraw !== codeViewRedraw ||
                code.map !== codeMap ||
                view.code !== code ||
                !(threads instanceof Collection) ||
                threads.map !== collectionMap ||
                this !== Entry.getMainWS?.()?.board ||
                globalThis.document?.fonts?.status !== 'loaded' ||
                Entry.engine?.isState?.('run') ||
                this.workspace?.widgetUpdateEveryTime
            ) {
                return Reflect.apply(original, this, arguments);
            }
            const list = [];
            for (let i = 0, length = threads.length; i < length; i += 1) list.push(threads[i]);
            const byRoot = new Map();
            const { front, back } = splitVisible(list, root, byRoot);
            const split = new Set(seamed ? list.filter(splittable) : []);
            const { order, small } = orderRedraw(front, back, split);
            const state = {
                board: this,
                view,
                root,
                order,
                index: 0,
                done: new Set(),
                byRoot,
                split,
                work: [],
                touched: new WeakSet(),
                timer: 0,
                resort: false,
            };
            pendingRedraw = state;
            runRedrawSlice(state, small, performance.now() + REDRAW_SLICE_MS);
            if (pendingRedraw === state) scheduleRedrawSlice(state);
        };
        Object.defineProperty(sliced, '__entryRootSlicedRedraw', { value: true });
        Object.defineProperty(sliced, '__entryRootOriginal', { value: original });
        try {
            boardPrototype.reDraw = sliced;
        } catch {
            return;
        }
        runBefore(boardPrototype, 'changeCode', dropBoardRedraw);

        runBefore(Entry.Commander?.prototype, 'do', ([type, , , isPass]) => {
            if (
                isPass === true &&
                (type === 'scrollBoard' || type === globalThis.Entry?.STATIC?.COMMAND_TYPES?.scrollBoard)
            )
                return;
            finishForInput();
        });
        runBefore(Entry.Engine?.prototype, 'toggleRun', finishBoardRedraw);
        if (redrawInputsBound || typeof globalThis.addEventListener !== 'function') return;
        redrawInputsBound = true;
        const PRESSES = new Set(['pointerdown', 'mousedown', 'touchstart']);
        // 입력 이벤트가 진행 중인 다시 그리기와 겹치면 편집 대상부터 갱신한다.
        const finishOnInput = (event) => {
            const pressed = PRESSES.has(event?.type);
            if (pressed) pointerHeld = true;
            finishForInput();
            if (pressed && pendingRedraw?.split?.size) finishRedrawAt(event.target, true);
        };
        for (const type of [
            'pointerdown',
            'mousedown',
            'touchstart',
            'keydown',
            'contextmenu',
            'dragstart',
        ]) {
            globalThis.addEventListener(type, finishOnInput, { capture: true, passive: true });
        }
        for (const type of ['pointerup', 'pointercancel', 'mouseup', 'touchend', 'dragend', 'blur']) {
            globalThis.addEventListener(
                type,
                (event) => {
                    if (type !== 'blur' || event?.target === globalThis) pointerHeld = false;
                },
                { capture: true, passive: true },
            );
        }
        globalThis.addEventListener(
            'wheel',
            (event) => {
                if (!keepOnWheel(event)) finishForInput();
            },
            { capture: true, passive: true },
        );
        globalThis.addEventListener('mouseover', (event) => finishRedrawAt(event.target), {
            capture: true,
            passive: true,
        });
    };

    const FLOW_TYPE = /^entryroot_flow_[0-9a-f]{24}_([a-z][a-z0-9_]*)$/;
    const FLOW_TOKEN = /entryroot_flow_[0-9a-f]{24}_[a-z][a-z0-9_]*/g;
    const flowHolders = (artifact) =>
        [
            ...(Array.isArray(artifact?.objects) ? artifact.objects : []).map((item) => [item, 'script']),
            ...(Array.isArray(artifact?.functions) ? artifact.functions : []).map((item) => [
                item,
                'content',
            ]),
        ].filter(([holder]) => holder && typeof holder === 'object');

    const lowerFlowBlocks = (artifact, onlyMissing, pending) => {
        const blocks = globalThis.Entry?.block || {};
        let lowered = 0;
        const visit = (value) => {
            if (Array.isArray(value)) {
                for (const item of value) visit(item);
                return;
            }
            if (!value || typeof value !== 'object') return;
            const match = typeof value.type === 'string' ? FLOW_TYPE.exec(value.type) : null;
            if (
                match &&
                blocks[match[1]] &&
                (!onlyMissing || !blocks[value.type]) &&
                Array.isArray(value.params) &&
                value.params[value.params.length - 1] === 'default'
            ) {
                value.type = match[1];
                value.params = value.params.slice(0, -1);
                lowered += 1;
            } else if (match && (!onlyMissing || !blocks[value.type])) {
                pending?.push(value);
            }
            if (Array.isArray(value.params)) visit(value.params);
            if (Array.isArray(value.statements)) visit(value.statements);
            if (Array.isArray(value._backupParams)) visit(value._backupParams);
        };
        for (const [holder, key] of flowHolders(artifact)) {
            const current = holder[key];
            if (typeof current === 'string') {
                if (!current.includes('entryroot_flow_')) continue;
                let parsed;
                try {
                    parsed = JSON.parse(current);
                } catch {
                    continue;
                }
                const before = lowered;
                visit(parsed);
                if (lowered !== before) holder[key] = nativeStringify(parsed);
            } else if (current && typeof current === 'object') {
                visit(current);
            }
        }
        return lowered;
    };

    // 자동 백업과 저장본, 편집 도구가 준비되기 전에 여는 작품에도 같은 선택 규칙을 적용한다.
    const lowerEditorChoices = (source, opening = false) => {
        const blocks = globalThis.Entry?.block || {};
        let flows = false,
            fields = false;
        for (const [holder, key] of flowHolders(source)) {
            const raw = holder[key];
            const text = typeof raw === 'string' ? raw : raw ? nativeStringify(raw) : '';
            if (!text.includes('entryroot_')) continue;
            if (!flows && text.includes('entryroot_flow_')) {
                flows = !opening || [...text.matchAll(FLOW_TOKEN)].some((match) => !blocks[match[0]]);
            }
            fields ||= /"entryroot_(?!flow_)[a-z][a-z0-9_]*"/.test(text);
            if (flows && fields) break;
        }
        let artifact = source;
        if (fields) {
            const values = globalThis[Symbol.for('entryroot.value-choices/1')];
            artifact = values?.recoverUncompiled?.(source) ?? source;
        }
        if (!flows) return artifact;
        const work = opening ? clone(artifact) : artifact;
        const pending = [];
        const lowered = lowerFlowBlocks(work, opening, pending);
        if (pending.length) {
            const owner = globalThis[Symbol.for('entryroot.flow-choices/1')];
            const output = owner?.recoverUncompiled?.(work, pending);
            if (output && output !== work) return output;
        }
        return lowered ? work : artifact;
    };
    const projectFormat = () => globalThis[Symbol.for('entryroot.project-format/1')];
    let storageStatus = 'idle';
    const finishExport = (source, mode, failed = false) => {
        let artifact = lowerEditorChoices(source);
        if (mode === 'save' && !failed) compactArtifact(artifact);
        if (mode === 'save' || failed || artifact !== source) checkOutput(artifact, mode);

        if (mode === 'save' && !failed && projectFormat() && !verbatimEntry) {
            try {
                const saved = projectFormat().upgrade(artifact);
                artifact = saved.project;
                storageStatus = saved.status;
            } catch {
                storageStatus = 'kept-original';
            }
        }
        ownedArtifacts.add(artifact);
        return artifact;
    };

    const backupNotes = () => {
        let notes = null;
        for (const [id, record] of transforms) {
            if (typeof record.backupNote !== 'function') continue;
            try {
                const note = record.backupNote();
                if (note != null) (notes ||= {})[id] = note;
            } catch {}
        }
        return notes;
    };
    const install = () => {
        const Entry = globalThis.Entry;
        if (!Entry || typeof Entry.exportProject !== 'function' || typeof Entry.loadProject !== 'function')
            return false;
        keepNativeStringify();
        fastBlockJSON();
        fastBlockList();
        sliceBoardRedraw();
        globalThis[Symbol.for('entryroot.editor-scale/1')]?.install?.(Entry);
        if (
            installedEntry === Entry &&
            Entry.exportProject === wrappedExport &&
            Entry.loadProject === wrappedLoad
        )
            return true;

        const exportCandidate = Entry.exportProject;
        const loadCandidate = Entry.loadProject;
        const nextRawExport =
            exportCandidate?.__entryRootArtifactCompiler === true
                ? exportCandidate.__entryRootRawExport
                : exportCandidate;
        const nextRawLoad =
            loadCandidate?.__entryRootArtifactLoader === true
                ? loadCandidate.__entryRootRawLoad
                : loadCandidate;
        if (typeof nextRawExport !== 'function' || typeof nextRawLoad !== 'function') return false;
        rawExport = nextRawExport;
        rawLoad = nextRawLoad;
        installedEntry = Entry;

        const baseExport = nextRawExport;
        const baseLoad = nextRawLoad;

        wrappedExport = function (...args) {
            if (exportPassDepth) return Reflect.apply(baseExport, this, args);
            const source = withNativeStringify(() => passExport(() => Reflect.apply(baseExport, this, args)));
            if (!source || typeof source !== 'object') return source;
            if (verbatimEntry === Entry && storageStatus === 'invalid-map') return source;

            if (!siteSaving() && exportIntent() === 'backup') {
                let backup = source;
                let failed = false;
                for (const [id, record] of [...transforms.entries()].sort((left, right) =>
                    left[0].localeCompare(right[0], 'en'),
                )) {
                    if (typeof record.backup !== 'function' || !runsOn(record, backup)) continue;
                    try {
                        const next = record.backup(backup);
                        if (!Array.isArray(next?.objects)) throw new Error('ARTIFACT_BACKUP_INVALID');
                        backup = next;
                    } catch {
                        failed = true;
                        report(record, { status: 'FAILED', id, code: 'ARTIFACT_BACKUP_FAILED' });
                    }
                }
                const notes = backupNotes();
                if (notes) backup[BACKUP_NOTES] = notes;
                return finishExport(backup, 'backup', failed);
            }
            if (!transforms.size) return finishExport(source, 'save');

            let artifact;
            const pendingReports = [];
            try {
                artifact = [...transforms.values()].every((record) => record.immutable)
                    ? source
                    : clone(source);
                for (const [id, record] of [...transforms.entries()].sort((left, right) =>
                    left[0].localeCompare(right[0], 'en'),
                )) {
                    if (!runsOn(record, artifact)) continue;
                    let outcome;
                    try {
                        outcome = record.transform(artifact);
                        if (
                            !outcome ||
                            typeof outcome !== 'object' ||
                            !Object.hasOwn(outcome, 'artifact') ||
                            !outcome.artifact ||
                            typeof outcome.artifact !== 'object'
                        ) {
                            throw new Error('ARTIFACT_TRANSFORM_RESULT_INVALID');
                        }
                    } catch (error) {
                        if (!record.immutable) throw error;
                        const message = typeof error?.message === 'string' ? error.message : '';
                        const prefix = message.split(':')[0];
                        pendingReports.push([
                            record,
                            {
                                status: 'FAILED',
                                id,
                                code: /^[A-Z][A-Z0-9_]{0,95}$/.test(prefix)
                                    ? prefix
                                    : 'ARTIFACT_TRANSFORM_FAILED',
                                detail: message ? { message: message.slice(0, 300) } : null,
                            },
                        ]);
                        continue;
                    }
                    artifact = outcome.artifact;
                    pendingReports.push([
                        record,
                        {
                            status: 'APPLIED',
                            id,
                            detail:
                                outcome.detail && typeof outcome.detail === 'object'
                                    ? clone(outcome.detail)
                                    : null,
                        },
                    ]);
                }
            } catch (error) {
                const code =
                    typeof error?.message === 'string' && /^[A-Z][A-Z0-9_]{0,95}$/.test(error.message)
                        ? error.message
                        : 'ARTIFACT_TRANSFORM_FAILED';
                for (const [id, record] of transforms) {
                    report(record, { status: 'FAILED', id, code });
                }
                return finishExport(source, 'save', true);
            }
            for (const [record, event] of pendingReports) report(record, event);
            return finishExport(artifact, 'save');
        };
        Object.defineProperty(wrappedExport, '__entryRootArtifactCompiler', { value: true });
        Object.defineProperty(wrappedExport, '__entryRootRawExport', { value: baseExport });

        wrappedLoad = function (input, ...args) {
            dropBoardRedraw();
            keepNativeStringify();

            if (!loadPassDepth) {
                resetCompactionCache();
                verbatimEntry = null;
                reinstallRefused = null;
                reinstallStatus = [];
            }
            const revision = loadPassDepth ? 0 : ++loadRevision;
            if (revision && projectFormat() && input && typeof input === 'object') {
                try {
                    const restored = projectFormat().restore(input);
                    if (restored.project !== input) {
                        if (ownedArtifacts.delete(input)) ownedArtifacts.add(restored.project);
                        input = restored.project;
                        storageStatus = 'restored';
                    } else storageStatus = 'original';
                } catch {
                    storageStatus = 'invalid-map';
                    verbatimEntry = Entry;
                    return withListRedrawDeferred(() =>
                        withNativeStringify(() =>
                            passLoad(() => Reflect.apply(baseLoad, this, [input, ...args])),
                        ),
                    );
                }
            }
            if (revision && beforeProjectLoad) {
                try {
                    beforeProjectLoad(input);
                } catch {}
            }
            const preferredId = typeof input?.interface?.object === 'string' ? input.interface.object : null;
            const finish = (result) =>
                revision && afterProjectLoad ? notifyLoaded(Entry, revision, preferredId, result) : result;
            const source = loadPassDepth ? input : lowerEditorChoices(input, true);
            if (loadPassDepth || !source || typeof source !== 'object' || !transforms.size) {
                const plain =
                    loadPassDepth || !source || typeof source !== 'object'
                        ? source
                        : withDecodedBlockIds(source);
                return finish(
                    withListRedrawDeferred(() =>
                        withNativeStringify(() => Reflect.apply(baseLoad, this, [plain, ...args])),
                    ),
                );
            }
            const sourceOwned = ownedArtifacts.has(source);
            if (sourceOwned) ownedArtifacts.delete(source);
            const outcome = reprojectArtifact(source, sourceOwned);
            return finish(
                withListRedrawDeferred(() =>
                    withNativeStringify(() =>
                        passLoad(() =>
                            Reflect.apply(baseLoad, this, [
                                outcome.changed ? outcome.artifact : source,
                                ...args,
                            ]),
                        ),
                    ),
                ),
            );
        };
        Object.defineProperty(wrappedLoad, '__entryRootArtifactLoader', { value: true });
        Object.defineProperty(wrappedLoad, '__entryRootRawLoad', { value: baseLoad });
        Entry.exportProject = wrappedExport;
        Entry.loadProject = wrappedLoad;
        return Entry.exportProject === wrappedExport && Entry.loadProject === wrappedLoad;
    };

    const owner = Object.freeze({
        contract: CONTRACT,
        register(specification) {
            if (
                !specification ||
                Object.keys(specification).some(
                    (key) =>
                        ![
                            'id',
                            'transform',
                            'reproject',
                            'needsReconcile',
                            'afterPlacement',
                            'report',
                            'immutable',
                            'backupNote',
                            'finalCheck',
                            'reinstall',
                            'needsReinstall',
                            'backup',
                            'savedForm',
                        ].includes(key),
                ) ||
                !validId(specification.id) ||
                (specification.backup !== undefined &&
                    (typeof specification.backup !== 'function' || specification.immutable !== true)) ||
                (specification.reinstall !== undefined && typeof specification.reinstall !== 'function') ||
                (specification.needsReinstall !== undefined &&
                    typeof specification.needsReinstall !== 'function') ||
                typeof specification.transform !== 'function' ||
                (specification.finalCheck !== undefined && typeof specification.finalCheck !== 'function') ||
                (specification.reproject !== undefined && typeof specification.reproject !== 'function') ||
                (specification.backupNote !== undefined && typeof specification.backupNote !== 'function') ||
                (specification.needsReconcile !== undefined &&
                    typeof specification.needsReconcile !== 'function') ||
                (specification.afterPlacement !== undefined &&
                    typeof specification.afterPlacement !== 'boolean') ||
                (specification.afterPlacement &&
                    (!specification.needsReconcile || !specification.reproject)) ||
                (specification.report !== undefined && typeof specification.report !== 'function') ||
                (specification.immutable !== undefined && typeof specification.immutable !== 'boolean') ||
                (specification.savedForm !== undefined && typeof specification.savedForm !== 'boolean')
            )
                return false;
            transforms.set(
                specification.id,
                Object.freeze({
                    transform: specification.transform,
                    reproject: specification.reproject,
                    needsReconcile: specification.needsReconcile,
                    afterPlacement: specification.afterPlacement === true,
                    report: specification.report,
                    immutable: specification.immutable === true,
                    backupNote: specification.backupNote,
                    backup: specification.backup,
                    finalCheck: specification.finalCheck,
                    reinstall: specification.reinstall,
                    needsReinstall: specification.needsReinstall,
                    savedForm: specification.savedForm === true,
                }),
            );
            if (install()) return true;
            transforms.delete(specification.id);
            return false;
        },
        unregister(id) {
            if (!validId(id)) return false;
            return transforms.delete(id);
        },

        loadVerbatim(project, ...args) {
            const Entry = globalThis.Entry;
            if (typeof Entry?.loadProject !== 'function')
                throw new Error('ARTIFACT_VERBATIM_LOAD_UNAVAILABLE');
            const previous = verbatimEntry;
            const isCurrent = watchProject(Entry, ++loadRevision);
            const priorStatus = reinstallStatus,
                priorRefusal = reinstallRefused;
            const undo = () => {
                if (!isCurrent()) return;
                verbatimEntry = previous;
                reinstallStatus = priorStatus;
                reinstallRefused = priorRefusal;
            };
            reinstallStatus = [];
            reinstallRefused = null;
            verbatimEntry = Entry;
            try {
                const result = passLoad(() =>
                    Reflect.apply(Entry.loadProject, Entry, [lowerEditorChoices(project, true), ...args]),
                );
                if (typeof result?.then === 'function') result.then(undefined, undo);
                return result;
            } catch (error) {
                undo();
                throw error;
            }
        },
        watchProject,
        blockDragActive,
        waitForBlockDrop,
        releaseVerbatim() {
            if (verbatimEntry) loadRevision++;
            verbatimEntry = null;
        },

        setBeforeProjectLoad(listener) {
            beforeProjectLoad = typeof listener === 'function' ? listener : null;
        },
        setAfterProjectLoad(listener) {
            afterProjectLoad = typeof listener === 'function' ? listener : null;
        },
        async reconcileMaterialized({ afterPlacement = false } = {}) {
            const Entry = globalThis.Entry;
            if (!Entry) return null;
            if (verbatimEntry === Entry) return false;
            if (blockDragActive() && !(await waitForBlockDrop())) return false;
            try {
                if (
                    ![...transforms.values()].some(
                        (record) =>
                            (!afterPlacement || record.afterPlacement) && record.needsReconcile?.(Entry),
                    )
                )
                    return false;
            } catch {
                return null;
            }
            return owner.reconcileLoaded({ afterPlacement });
        },
        async reconcileLoaded({ afterPlacement = false } = {}) {
            const Entry = globalThis.Entry;
            if (!install() || typeof Entry?.clearProject !== 'function') return null;
            if (verbatimEntry === Entry) return false;
            if (blockDragActive() && !(await waitForBlockDrop())) return false;
            if (picturesLoading(Entry) && !(await waitForPictures(Entry))) return false;
            if (
                blockDragActive() ||
                Entry.playground?.viewMode_ === 'picture' ||
                (Entry.engine?.state && Entry.engine.state !== 'stop')
            )
                return false;
            dropBoardRedraw();
            let source;
            try {
                source = passExport(() => Reflect.apply(rawExport, Entry, []));
            } catch {
                return null;
            }
            if (!source || typeof source !== 'object') return null;

            const outcome = reprojectArtifact(source, false, true, afterPlacement);
            if (outcome.failed) return null;
            if (!outcome.changed) return false;

            if (Entry.playground?.viewMode_ === 'picture') return false;
            const stateManager = Entry.stateManager;
            if (!Array.isArray(stateManager?.undoStack_) || !Array.isArray(stateManager?.redoStack_))
                return null;
            const undo = stateManager.undoStack_.slice();
            const redo = stateManager.redoStack_.slice();
            const isCurrent = watchProject(Entry);
            const restoreHistory = () => {
                if (!isCurrent()) return false;
                const current = Entry.stateManager;
                if (!Array.isArray(current?.undoStack_) || !Array.isArray(current?.redoStack_)) return false;
                current.undoStack_.splice(0, current.undoStack_.length, ...undo);
                current.redoStack_.splice(0, current.redoStack_.length, ...redo);
                return true;
            };
            try {
                await Promise.resolve(
                    withListRedrawDeferred(() => {
                        clearLoadedProject(Entry);
                        return withNativeStringify(() =>
                            passLoad(() => Reflect.apply(rawLoad, Entry, [outcome.artifact])),
                        );
                    }),
                );
            } catch {
                if (!isCurrent()) return null;
                try {
                    if (picturesLoading(Entry) && !(await waitForPictures(Entry, isCurrent))) return null;
                    await Promise.resolve(
                        withListRedrawDeferred(() => {
                            clearLoadedProject(Entry);
                            return withNativeStringify(() =>
                                passLoad(() => Reflect.apply(rawLoad, Entry, [source])),
                            );
                        }),
                    );
                } catch {}
                restoreHistory();
                return null;
            }
            return restoreHistory() ? true : null;
        },
        packageUpdatePending(plan) {
            if (!reinstallStatus.length || reinstallStatus.at(-1) === 'DONE' || !plan?.package?.id)
                return false;
            const context = { plans: [{ packageId: plan.package.id, functions: plan.functions }] };
            return [...transforms.values()].some((record) => {
                try {
                    return record.reinstall && record.needsReinstall?.(globalThis.Entry, context);
                } catch {
                    return false;
                }
            });
        },

        async reinstallLoaded(context, finish) {
            const Entry = globalThis.Entry;
            if (blockDragActive() && !(await waitForBlockDrop())) return false;
            if (
                !install() ||
                typeof Entry?.clearProject !== 'function' ||
                verbatimEntry === Entry ||
                reinstallRefused === Entry ||
                Entry.playground?.viewMode_ === 'picture' ||
                (Entry.engine?.state && Entry.engine.state !== 'stop')
            )
                return false;
            let records;
            try {
                records = [...transforms.values()].filter(
                    (record) => record.reinstall && record.needsReinstall?.(Entry, context),
                );
                if (!records.length) return false;
            } catch {
                return false;
            }

            if (typeof context?.approved !== 'function') {
                if (!reinstallStatus.length) {
                    reinstallStatus = ['AVAILABLE'];
                    Entry.toast?.warning?.(
                        'EntryRoot 플러그인',
                        '이전 버전의 블록을 유지했습니다. 새 버전으로 바꾸려면 플러그인 관리에서 업데이트를 선택하세요.',
                    );
                }
                return false;
            }
            if (!context.approved()) return false;
            if (picturesLoading(Entry)) {
                if (!(await waitForPictures(Entry))) return false;
                if (
                    blockDragActive() ||
                    reinstallRefused === Entry ||
                    Entry.playground?.viewMode_ === 'picture' ||
                    (Entry.engine?.state && Entry.engine.state !== 'stop')
                )
                    return false;
            }
            if (!context.approved()) return false;
            dropBoardRedraw();
            let source;
            try {
                source = passExport(() => Reflect.apply(rawExport, Entry, []));
            } catch {
                return false;
            }

            if (savedFormActive(source)) return false;
            let artifact = source;
            const details = [],
                notices = [],
                statuses = [];

            for (const record of records) {
                const outcome = record.reinstall(artifact, context);
                statuses.push(outcome.detail?.status ?? 'BLOCKED');
                if (!outcome.changed && /^[A-Z][A-Z_0-9]{2,80}$/.test(outcome.detail?.code))
                    statuses.push(outcome.detail.code);
                if (!outcome.changed) {
                    if (outcome.detail?.notice) notices.push(String(outcome.detail.notice));
                    continue;
                }
                artifact = outcome.artifact;
                details.push(outcome.detail);
            }
            if (!context.approved()) return false;
            reinstallStatus = statuses;
            if (details.length !== records.length) {
                reinstallRefused = Entry;

                if (notices.length) Entry.toast?.warning?.('EntryRoot 플러그인', notices[0]);
                return false;
            }
            const stateManager = Entry.stateManager;
            const undo = stateManager.undoStack_.slice();
            const redo = stateManager.redoStack_.slice();
            const isCurrent = watchProject(Entry);
            const load = (project) =>
                Promise.resolve(
                    withListRedrawDeferred(() => {
                        clearLoadedProject(Entry);
                        return withNativeStringify(() =>
                            passLoad(() => Reflect.apply(rawLoad, Entry, [project])),
                        );
                    }),
                );
            try {
                await load(artifact);
                if (!isCurrent()) return false;
                if (!(await finish(details))) throw new Error('REINSTALL_BIND_FAILED');
                if (!isCurrent()) return false;
                reinstallStatus.push('DONE');
            } catch (error) {
                if (!isCurrent()) return false;
                reinstallRefused = Entry;
                reinstallStatus.push(error?.message || 'REINSTALL_FAILED');
                try {
                    if (picturesLoading(Entry) && !(await waitForPictures(Entry, isCurrent))) return false;
                    await load(source);
                    if (!isCurrent()) return false;
                } catch {
                    if (!isCurrent()) return false;

                    reinstallStatus.push('REINSTALL_RESTORE_FAILED');
                    Entry.toast?.alert?.(
                        'EntryRoot 플러그인',
                        '작품 형식을 변환하지 못했습니다. 저장하지 말고 작품을 다시 열어 주세요.',
                    );
                }
            }
            const current = Entry.stateManager;
            current.undoStack_.splice(0, current.undoStack_.length, ...undo);
            current.redoStack_.splice(0, current.redoStack_.length, ...redo);
            return true;
        },
        ensureInstalled: install,
        ...(typeof window === 'undefined'
            ? {
                  compactCopy(project) {
                      eachScript(project, (text) => {
                          if (!text) return text;
                          const threads = JSON.parse(text);
                          if (!Array.isArray(threads) || nativeStringify(threads) !== text) return text;

                          const copy = JSON.parse(text),
                              changed = new Set();
                          let index = 0;
                          walkBlocks(copy, (block, nested) => {
                              index++;

                              const full = { ...block };
                              restoreDefaults(full, nested);
                              if (Object.keys(full).length !== Object.keys(block).length) return;
                              stripDefaults(block, nested);
                              changed.add(index);
                          });
                          const candidate = nativeStringify(copy);
                          if (candidate.length >= text.length) return text;
                          const restored = JSON.parse(candidate);
                          index = 0;
                          walkBlocks(restored, (block, nested) => {
                              if (changed.has(++index)) restoreDefaults(block, nested);
                          });
                          return sameJson(threads, restored) ? candidate : text;
                      });
                  },
              }
            : {}),
        finishBoardRedraw,
        isPointerHeld: () => pointerHeld,
        ownJSON,
        withNativeStringify,
        installClearBoundary(create) {
            if (clearBoundaryInstalled || typeof create !== 'function') return false;
            const invoke = create(
                Object.freeze({
                    sourceHash,
                    originalHash: (fn) => sourceHash(blockListOriginals.get(fn) || fn),
                    isRedrawDeferred: (fn) => deferredRedraws.has(fn),
                    withListRedrawDeferred,
                }),
            );
            if (typeof invoke !== 'function') return false;
            clearProject = invoke;
            clearBoundaryInstalled = true;
            return true;
        },
        facts() {
            return Object.freeze({
                contract: CONTRACT,
                installed: Boolean(
                    installedEntry &&
                    installedEntry.exportProject === wrappedExport &&
                    installedEntry.loadProject === wrappedLoad,
                ),
                holdingVerbatim: Boolean(verbatimEntry && verbatimEntry === globalThis.Entry),
                reinstall: reinstallStatus.slice(),
                transforms: [...transforms.keys()].sort((left, right) => left.localeCompare(right, 'en')),
                cloneFreeExport: Boolean(
                    transforms.size && [...transforms.values()].every((record) => record.immutable),
                ),
                saveCompaction: Object.freeze({ ...compaction }),
                projectFormat: storageStatus,
            });
        },
    });
    Object.defineProperty(globalThis, KEY, { value: owner });

    if (typeof window !== 'undefined') {
        let attempts = 0;
        const installSoon = () => {
            if (install() || ++attempts > 1200) return;
            setTimeout(installSoon, 25);
        };
        installSoon();
    }
})();
