'use strict';

globalThis[Symbol.for('entryroot.block-data.editor/1')].seal?.((open) => {
    let active = false;
    let owner = null;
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
        const watchStoredModels = () => {
            if (!active) artifactCompilerOwner?.setAfterProjectLoad?.(presentStoredModels);
            return presentStoredModels();
        };
        if (request?.kind === 'PREPARE_EMPTY_PRESENTATION' && exactKeys(request, ['kind'])) {
            if (!active && (await artifactCompilerOwner?.reconcileMaterialized?.()) === null) {
                return { status: 'NOT_READY', code: 'ENTRY_CONTRACT_MISMATCH' };
            }
            if (!watchStoredModels()) return { status: 'NOT_READY', code: 'PRESENT_MODEL_BOUNDARY_MISMATCH' };
            return { status: 'READY', active };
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
            if (!exactKeys(decoded, ['kind', 'packages', 'archives']) || decoded.kind !== 'PRESENT') {
                return invalid;
            }
            request = { ...decoded, cacheKey: request.cacheKey };
        }
        const requestKeys =
            request?.kind === 'PRESENT'
                ? ['kind', 'packages', 'archives', 'cacheKey']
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

            request = {
                kind: 'PRESENT',
                packages: cached.packages,
                archives: cached.archives,
                cacheKey: request.cacheKey,
            };
        }
        if (request.kind === 'PRESENT') {
            const cache = presentationRequestCache();
            cache.delete(request.cacheKey);
            cache.set(request.cacheKey, { packages: request.packages, archives: request.archives });
            while (cache.size > 2) cache.delete(cache.keys().next().value);
        }
        if (request.kind === 'SNAPSHOT') return snapshot();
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
            if (
                !active &&
                Array.isArray(request.packages) &&
                !request.packages.length &&
                Array.isArray(request.archives) &&
                !request.archives.length
            ) {
                return watchStoredModels()
                    ? { status: 'SUCCESS', categories: [] }
                    : { status: 'NOT_READY', code: 'PRESENT_MODEL_BOUNDARY_MISMATCH' };
            }
            active = true;
            const token = owner?.key === request.cacheKey ? owner : { key: request.cacheKey };
            const schedule = (operation) => enqueue(() => (owner === token ? operation() : undefined));
            const editor = bind(request, schedule);
            const result = await editor.presentCategories(request.packages, request.archives);
            if (result.status === 'SUCCESS') owner = token;
            else if (globalThis.Entry?.playground?.blockMenu?.__entryRootPresentationSignature === null)
                owner = null;
            return result;
        }
        return { status: 'NOT_READY', code: 'ENTRY_CONTRACT_MISMATCH' };
    }

    return (request) => enqueue(() => dispatch(request));
});
