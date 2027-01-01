'use strict';

globalThis[Symbol.for('entryroot.block-data.editor/1')].seal?.((open) => {
    let active = false;
    let menusActive = false;
    const dropdownHost = { installed: new Map(), issued: new WeakMap(), controller: null };
    let owner = null;
    let edit = null;
    let update = null;
    let sequence = Promise.resolve();
    const enqueue = (operation) => {
        const result = sequence.then(operation);
        sequence = result.then(
            () => {},
            () => {},
        );
        return result;
    };
    const attachStored = (editor) => {
        if (!editor.pluginMenu() || !editor.ensurePluginModelPresentationBoundary()) return false;
        editor.ensurePluginFunctionReferenceBoundary();
        editor.ensurePluginFunctionEditBoundary();
        return editor.ensurePluginFunctionPaletteBoundary();
    };
    globalThis[Symbol.for('entryroot.artifact-compiler/1')]?.setBeforeProjectLoad?.((project) => {
        if (active || !project || !globalThis.Entry?.variableContainer) return;
        const editor = open().bind({}, enqueue);
        if (editor.hasGeneratedModels(project)) attachStored(editor);
    });
    async function dispatch(request) {
        const { artifactCompilerOwner, JSON, exactKeys, capture, snapshot, bind } = open();

        const presentStoredModels = () => {
            if (active || !globalThis.Entry?.variableContainer) return true;
            const editor = bind(request, enqueue);
            if (!editor.hasGeneratedModels()) return true;
            const menu = editor.pluginMenu();
            const late =
                globalThis.Entry.Block?.prototype.createView?.__entryRootModelPresentationBoundary !== true;
            if (!attachStored(editor)) return false;
            editor.reconcileInternalPresentation(menu, []);
            editor.reconcilePluginFunctionEditEvents(menu);
            if (late)
                editor.projectExistingPluginFunctionViews(globalThis.Entry.container.getAllObjects?.() || []);
            return true;
        };

        const prepareEmpty = async () => {
            if (!active && (await artifactCompilerOwner?.reconcileMaterialized?.()) === null) {
                return { status: 'NOT_READY', code: 'ENTRY_CONTRACT_MISMATCH' };
            }
            if (!active) artifactCompilerOwner?.setAfterProjectLoad?.(presentStoredModels);
            if (!presentStoredModels())
                return { status: 'NOT_READY', code: 'PRESENT_MODEL_BOUNDARY_MISMATCH' };
            return { status: 'READY', active: active || menusActive };
        };
        if (request?.kind === 'PREPARE_EMPTY_PRESENTATION' && exactKeys(request, ['kind'])) {
            return prepareEmpty();
        }
        for (let round = 0; round < 5 && artifactCompilerOwner?.finishBoardRedraw?.() === true; round += 1) {
            await new Promise((resolve) => setTimeout(resolve, 0));
        }

        if (request?.kind === 'PRESENT_JSON') {
            const invalid = { status: 'NOT_READY', code: 'ENTRY_REQUEST_INVALID' };
            if (!exactKeys(request, ['kind', 'cacheKey', 'payload']) || typeof request.payload !== 'string')
                return invalid;
            let decoded;
            try {
                decoded = JSON.parse(request.payload);
            } catch {
                return invalid;
            }
            if (
                (!exactKeys(decoded, ['kind', 'packages', 'archives']) &&
                    !exactKeys(decoded, ['kind', 'packages', 'archives', 'dropdowns'])) ||
                decoded.kind !== 'PRESENT'
            ) {
                return invalid;
            }
            request = { ...decoded, cacheKey: request.cacheKey };
        }
        const requestKeys =
            request?.kind === 'EDITOR_TOOL_FACTS'
                ? ['kind', 'names']
                : request?.kind === 'EDITOR_TOOL_PREVIEW'
                  ? ['kind', 'names', 'target']
                  : request?.kind === 'BLOCK_UPDATE_APPLY'
                    ? ['kind', 'token']
                    : request?.kind === 'EDITOR_TOOL_APPLY'
                      ? ['kind', 'token', 'value']
                      : request?.kind === 'PRESENT'
                        ? [
                              'kind',
                              'packages',
                              'archives',
                              'cacheKey',
                              ...(Object.hasOwn(request, 'dropdowns') ? ['dropdowns'] : []),
                          ]
                        : request?.kind === 'PRESENT_CACHED'
                          ? ['kind', 'cacheKey']
                          : ['kind'];
        if (
            !exactKeys(request, requestKeys) ||
            (requestKeys.includes('cacheKey') && !/^[0-9a-f]{64}$/.test(String(request.cacheKey)))
        ) {
            return { status: 'NOT_READY', code: 'ENTRY_REQUEST_INVALID' };
        }

        // 같은 문서에서 같은 표시 자료를 재사용할 때 요청 전체를 다시 전송하지 않는다.
        const presentationRequestCache = () => {
            const key = Symbol.for('entryroot.presentation-request-cache/1');
            if (!(globalThis[key] instanceof Map)) {
                Object.defineProperty(globalThis, key, { value: new Map(), configurable: true });
            }
            return globalThis[key];
        };
        if (request.kind === 'PRESENT_CACHED') {
            const cached = presentationRequestCache().get(request.cacheKey);
            if (!cached) return { status: 'CACHE_MISS', code: 'PRESENT_REQUEST_NOT_CACHED' };

            request = { kind: 'PRESENT', ...cached, cacheKey: request.cacheKey };
        }
        if (request.kind === 'PRESENT') {
            const sources = request.dropdowns;
            const spec = globalThis[Symbol.for('entryroot.dropdown-options/1')];
            if (
                sources !== undefined &&
                (!Array.isArray(sources) ||
                    !spec ||
                    !sources.every(spec.sourceValid) ||
                    new Set(sources.map((s) => s.digest)).size !== sources.length)
            ) {
                return { status: 'NOT_READY', code: 'PRESENTATION_DROPDOWN_INVALID' };
            }
            const cache = presentationRequestCache();
            cache.delete(request.cacheKey);
            cache.set(request.cacheKey, {
                packages: request.packages,
                archives: request.archives,
                ...(sources ? { dropdowns: sources } : {}),
            });
            while (cache.size > 2) cache.delete(cache.keys().next().value);
        }
        if (request.kind === 'SNAPSHOT') return snapshot();
        if (request.kind === 'BLOCK_UPDATE_PREVIEW') {
            update = null;
            const entry = globalThis.Entry;
            const available = () => artifactCompilerOwner?.facts?.().reinstall?.[0] === 'AVAILABLE';
            if (!owner?.upgrade || !available() || !entry?.engine || !entry?.stateManager)
                return { status: 'NONE' };
            const current = artifactCompilerOwner.watchProject();
            const apply = owner.upgrade;
            const history = entry.stateManager;
            const undo = history.undoStack_?.at(-1),
                redo = history.redoStack_?.at(-1);
            const container = entry.container,
                registry = entry.variableContainer?.functions_;
            const token = crypto.randomUUID(),
                until = Date.now() + 120000;
            const approved = () =>
                current() &&
                owner?.upgrade === apply &&
                Date.now() <= until &&
                container === entry.container &&
                registry === entry.variableContainer?.functions_ &&
                history === entry.stateManager &&
                undo === history.undoStack_?.at(-1) &&
                redo === history.redoStack_?.at(-1) &&
                entry.engine.state === 'stop' &&
                !entry.Func?.isEdit &&
                entry.playground?.viewMode_ !== 'picture' &&
                !artifactCompilerOwner.blockDragActive() &&
                available();
            update = { token, approved, apply, current };
            setTimeout(() => {
                if (update?.token === token) update = null;
            }, 120000);
            return { status: 'AVAILABLE', token };
        }
        if (request.kind === 'BLOCK_UPDATE_APPLY') {
            if (!update || request.token !== update.token) return { status: 'STALE' };
            const pending = update;
            update = null;
            if (!pending.approved()) return { status: 'STALE' };
            return pending.apply(pending.current, pending.approved);
        }
        if (request.kind === 'EDITOR_TOOL_FACTS') {
            const result = bind(request, enqueue).readToolFacts?.(request.names);
            return result ? { status: 'READY', facts: result.facts } : { status: 'NOT_READY' };
        }
        if (request.kind === 'EDITOR_TOOL_PREVIEW') {
            edit = null;
            const preview = bind(request, enqueue).prepareToolEdit?.(request.names, request.target);
            if (!preview) return { status: 'NOT_READY' };
            const token = crypto.randomUUID();
            edit = { token, commit: preview.commit, until: Date.now() + 60000 };
            setTimeout(() => {
                if (edit?.token === token) edit = null;
            }, 60000);
            return { status: 'READY', facts: preview.facts, token };
        }
        if (request.kind === 'EDITOR_TOOL_APPLY') {
            if (!edit || request.token !== edit.token) return { status: 'STALE' };
            const current = edit;
            edit = null;
            return { status: Date.now() > current.until ? 'STALE' : current.commit(request.value) };
        }
        if (request.kind === 'PRESENTATION_FUNCTION_IDS') {
            const captured = capture('presentation');
            return captured.status === 'CAPTURED'
                ? {
                      status: 'READY',
                      functionIds: captured.projectIdentity.functions.map(([id]) => id),
                      summary: Object.fromEntries(
                          ['objects', 'scenes', 'functions', 'variables', 'lists', 'messages'].map((key) => [
                              key,
                              captured.projectIdentity[key].length,
                          ]),
                      ),
                  }
                : { status: 'NOT_READY', code: captured.code };
        }
        if (request.kind === 'PREPARE_CLONE_BOUNDARY') {
            const ready = bind(request).ensureObjectCloneBoundary();
            return {
                status: ready ? 'READY' : 'NOT_READY',
                code: ready ? '' : 'ENTRY_CLONE_BOUNDARY_NOT_READY',
            };
        }
        if (request.kind === 'PRESENT') {
            const applyMenus = (editor) => {
                const sources = request.dropdowns || [];
                const targets = editor.pluginMenu?.()?.__entryRootFlowChoiceTargets;
                const grouped = targets && new Set(targets.values()).size < targets.size;
                if (!menusActive && !sources.length && !grouped) return true;
                if (!editor.configureDropdowns?.(sources, grouped, dropdownHost)) return false;
                menusActive = Boolean(sources.length || grouped);
                return true;
            };

            if (
                !active &&
                Array.isArray(request.packages) &&
                !request.packages.length &&
                Array.isArray(request.archives) &&
                !request.archives.length
            ) {
                const ready = await prepareEmpty();
                if (ready.status !== 'READY') return ready;
                if ((menusActive || request.dropdowns?.length) && !applyMenus(bind(request, enqueue))) {
                    return { status: 'NOT_READY', code: 'PRESENTATION_DROPDOWN_UNAVAILABLE' };
                }
                return { status: 'SUCCESS', categories: [] };
            }
            active = true;
            const token = owner?.key === request.cacheKey ? owner : { key: request.cacheKey };
            const schedule = (operation) => enqueue(() => (owner === token ? operation() : undefined));
            const editor = bind(request, schedule);
            const result = await editor.presentCategories(request.packages, request.archives);
            if (result.status === 'SUCCESS') {
                if (!applyMenus(editor))
                    return { status: 'NOT_READY', code: 'PRESENTATION_DROPDOWN_UNAVAILABLE' };
                owner = token;
                token.upgrade = async (current, approved) => {
                    const changed = await editor.reinstallOldPackages(current, approved);
                    if (!current()) return { status: 'STALE' };
                    const status = artifactCompilerOwner.facts().reinstall.at(-1);
                    if (status === 'REINSTALL_RESTORE_FAILED') return { status: 'RESTORE_FAILED' };
                    if (!changed) return { status: status === 'AVAILABLE' ? 'STALE' : 'PRESERVED' };
                    const painted = await editor.presentCategories(request.packages, request.archives);
                    if (!current() || painted.status !== 'SUCCESS') return { status: 'UNKNOWN' };
                    return { status: status === 'DONE' ? 'APPLIED' : 'PRESERVED' };
                };
            } else if (globalThis.Entry?.playground?.blockMenu?.__entryRootPresentationSignature === null)
                owner = null;
            return result;
        }
        return { status: 'NOT_READY', code: 'ENTRY_CONTRACT_MISMATCH' };
    }

    return (request) => enqueue(() => dispatch(request));
});
