'use strict';

(() => {
    const ENTRY_ORIGIN = 'https://playentry.org';
    const SANDBOX_URL = chrome.runtime.getURL('foundations/editor-surface/sandbox.html');
    const PROPERTY_ICON_URL = chrome.runtime.getURL('entry/plugin-package.svg');
    const CHANNEL = crypto.randomUUID();
    const DOCUMENT_HANDLE = `document:${crypto.randomUUID()}`;
    const COMPANION_SLOT = 'entry.playground.picture.painter-tools';
    const NATIVE_SLOT = 'entry.playground.picture.native-painter';
    const editorPending = new Map();
    const saveGrants = new Map();
    const actionGrants = new Map();
    const ACTION_GRANT_TTL_MS = 120000;
    const SLOT_ANCHORS = Object.freeze({
        'entry.playground.picture.content': '#entryPicture',
        'entry.playground.picture.painter': '#entryPainter',
        'entry.playground.picture.painter-tools': '#entryPainter',
        'entry.playground.picture.native-painter': '#entryPainter',
        'entry.playground.sound.content': '#entrySound',
        'entry.property.mode': '#entryroot-editor-surface-property-anchor',
    });
    const transientStates = new Map();
    const objectHandles = new Map();
    const sceneHandles = new Map();
    const pictureHandles = new Map();
    const instances = new Map();
    const failedInstances = new Map();
    const failureAttempts = new Map();
    const retryTimers = new Map();
    let workerPort = null;
    let nextRequestId = 0;
    let pending = new Map();
    let runtimeSnapshot = null;
    let mainState = null;
    let scheduled = false;
    let refreshPromise = null;
    let propertyCommandKey = null;
    let contextInvalid = false;
    let observer = null;
    let nativeSelectionPending = false;
    let refreshRetryTimer = null;
    let refreshRetryDelay = 500;
    let workerDisconnected = false;

    function exactObject(value, keys) {
        return Boolean(
            value &&
            typeof value === 'object' &&
            !Array.isArray(value) &&
            Object.keys(value).length === keys.length &&
            keys.every((key) => Object.hasOwn(value, key)),
        );
    }

    function diagnostic(code = '') {
        document.documentElement.dataset.entryrootSurfaceCode = code;
    }

    function isContextInvalidError(error) {
        return String(error?.message || error || '').includes('Extension context invalidated');
    }

    function contextInvalidError() {
        return Object.assign(new Error('FOUNDATION_CONTEXT_INVALIDATED'), {
            code: 'FOUNDATION_CONTEXT_INVALIDATED',
        });
    }

    function stopInvalidContext(error) {
        if (contextInvalid) return;
        contextInvalid = true;
        observer?.disconnect();
        for (const timer of retryTimers.values()) clearTimeout(timer);
        retryTimers.clear();
        clearTimeout(refreshRetryTimer);
        refreshRetryTimer = null;
        scheduled = false;
        workerPort = null;
        runtimeSnapshot = null;
        refreshPromise = null;
        const failure = contextInvalidError();
        if (error) failure.cause = error;
        for (const waiter of pending.values()) waiter.reject(failure);
        pending = new Map();
        propertyCommandKey = null;
        postPropertyCommand(null);
        for (const instance of [...instances.values()]) disposeInstance(instance);
        diagnostic(failure.code);
    }

    function handleWorkerDisconnect(port, error) {
        if (workerPort !== port) return;
        if (isContextInvalidError(error)) {
            stopInvalidContext(error);
            return;
        }
        workerPort = null;
        workerDisconnected = true;
        for (const waiter of pending.values()) waiter.reject(new Error('FOUNDATION_CONNECTION_LOST'));
        pending = new Map();

        diagnostic('FOUNDATION_CONNECTION_LOST');
        scheduleReconcile(false);
    }

    function scheduleRefreshRetry() {
        if (contextInvalid || refreshRetryTimer) return;
        refreshRetryTimer = setTimeout(() => {
            refreshRetryTimer = null;
            if (!contextInvalid) void refreshConfiguration();
        }, refreshRetryDelay);
        refreshRetryDelay = Math.min(refreshRetryDelay * 2, 5000);
    }

    function connectWorker() {
        if (contextInvalid) throw contextInvalidError();
        if (workerPort) return workerPort;
        let port;
        try {
            port = chrome.runtime.connect({ name: 'entryroot.surface-host' });
        } catch (error) {
            if (isContextInvalidError(error)) stopInvalidContext(error);
            throw error;
        }
        workerPort = port;
        port.onMessage.addListener((message) => {
            const waiter = pending.get(message?.requestId);
            if (!waiter) return;
            pending.delete(message.requestId);
            if (message.ok) waiter.resolve(message.result);
            else
                waiter.reject(
                    Object.assign(new Error(message.code || 'FOUNDATION_REQUEST_FAILED'), {
                        code: message.code,
                    }),
                );
        });
        port.onDisconnect.addListener(() => {
            let disconnectMessage = '';
            try {
                disconnectMessage = chrome.runtime.lastError?.message || '';
            } catch {}
            handleWorkerDisconnect(port, disconnectMessage && new Error(disconnectMessage));
        });
        return port;
    }

    function workerRequest(type, payload = {}) {
        return new Promise((resolve, reject) => {
            let port;
            try {
                port = connectWorker();
            } catch (error) {
                if (isContextInvalidError(error)) stopInvalidContext(error);
                reject(contextInvalid ? contextInvalidError() : error);
                return;
            }
            const requestId = String(++nextRequestId);
            pending.set(requestId, { resolve, reject });
            try {
                port.postMessage({ requestId, type, payload });
            } catch (error) {
                pending.delete(requestId);
                if (isContextInvalidError(error)) stopInvalidContext(error);
                else handleWorkerDisconnect(port, error);
                reject(contextInvalid ? contextInvalidError() : error);
            }
        });
    }

    async function refreshConfiguration() {
        if (contextInvalid) return;
        if (refreshPromise) return refreshPromise;
        refreshPromise = workerRequest('SURFACE_HELLO')
            .then((snapshot) => {
                if (
                    !snapshot ||
                    snapshot.schema !== 'entryroot.editor-surface-runtime/1' ||
                    !Array.isArray(snapshot.active)
                )
                    throw new Error('SURFACE_SNAPSHOT_INVALID');
                runtimeSnapshot = snapshot;
                if (workerDisconnected && nativeSelectionPending && failedInstances.has(NATIVE_SLOT)) {
                    failedInstances.delete(NATIVE_SLOT);
                    failureAttempts.delete(NATIVE_SLOT);
                    clearTimeout(retryTimers.get(NATIVE_SLOT));
                    retryTimers.delete(NATIVE_SLOT);
                }
                workerDisconnected = false;
                clearTimeout(refreshRetryTimer);
                refreshRetryTimer = null;
                refreshRetryDelay = 500;
                if (!failedInstances.size) diagnostic('');
                scheduleReconcile(false);
                const native = instances.get(NATIVE_SLOT);
                if (
                    native?.needsWorkerRetry &&
                    native.ready &&
                    !native.disposed &&
                    !native.nativeModePaused &&
                    visibilityFor(NATIVE_SLOT)
                ) {
                    native.needsWorkerRetry = false;
                    native.port?.postMessage({ type: 'VISIBILITY', visible: true });
                }
            })
            .catch((error) => {
                if (contextInvalid) return;
                diagnostic(error.code || error.message || 'SURFACE_SNAPSHOT_UNAVAILABLE');

                scheduleRefreshRetry();
            })
            .finally(() => {
                refreshPromise = null;
            });
        return refreshPromise;
    }

    function rawHandle(map, kind, value) {
        if (value === null) return null;
        if (!map.has(value)) map.set(value, `${kind}:${crypto.randomUUID()}`);
        return map.get(value);
    }

    function contextPacket() {
        const picture = mainState?.selectedPicture || null;
        return Object.freeze({
            document: DOCUMENT_HANDLE,
            scene: rawHandle(sceneHandles, 'scene', mainState?.sceneId ?? null),
            object: rawHandle(objectHandles, 'object', mainState?.objectId ?? null),
            picture: picture
                ? Object.freeze({
                      handle: rawHandle(pictureHandles, 'picture', mainState.pictureId),
                      name: picture.name,
                      mediaType: picture.mediaType,
                      width: picture.width,
                      height: picture.height,
                  })
                : null,
        });
    }

    function stateIsValid(state) {
        return Boolean(
            state &&
            typeof state === 'object' &&
            !Array.isArray(state) &&
            state.contract === 'entryroot.entry-editor-surface/1' &&
            typeof state.ready === 'boolean' &&
            typeof state.viewMode === 'string' &&
            typeof state.propertyMode === 'string' &&
            (state.objectId === null || typeof state.objectId === 'string') &&
            (state.sceneId === null || typeof state.sceneId === 'string') &&
            (state.pictureId === null || typeof state.pictureId === 'string') &&
            (state.selectedPicture === null ||
                (state.selectedPicture &&
                    typeof state.selectedPicture === 'object' &&
                    typeof state.selectedPicture.name === 'string' &&
                    typeof state.selectedPicture.mediaType === 'string' &&
                    Number.isInteger(state.selectedPicture.width) &&
                    Number.isInteger(state.selectedPicture.height))) &&
            typeof state.locale === 'string' &&
            state.viewport &&
            typeof state.viewport === 'object' &&
            state.theme &&
            typeof state.theme === 'object' &&
            state.anchors &&
            typeof state.anchors === 'object',
        );
    }

    function requestMainState() {
        window.postMessage(
            {
                kind: 'entryroot.surface.request-state',
                channel: CHANNEL,
            },
            ENTRY_ORIGIN,
        );
    }

    function postPropertyCommand(config) {
        const icon = config?.contribution.iconAsset
            ? config.ui.assets.find((asset) => asset.id === config.contribution.iconAsset)
            : null;
        const command = config
            ? {
                  enabled: true,
                  coordinate: config.coordinate,
                  sourceDigest: config.sourceDigest,
                  contributionId: config.contribution.id,
                  label:
                      config.contribution.labels[mainState?.locale] ||
                      config.contribution.labels.ko ||
                      config.contribution.labels.en ||
                      Object.values(config.contribution.labels)[0],

                  iconUrl: icon ? `data:${icon.mediaType};base64,${icon.base64}` : PROPERTY_ICON_URL,
              }
            : { enabled: false };
        window.postMessage(
            {
                kind: 'entryroot.surface.property-mode',
                channel: CHANNEL,
                command,
            },
            ENTRY_ORIGIN,
        );
    }

    function configurationKey(config) {
        return `${config.coordinate}\u0000${config.sourceDigest}\u0000${config.contribution.id}`;
    }

    function transientKey(config) {
        return `${config.slot}\u0000${configurationKey(config)}`;
    }

    function nativeSnapshot(node) {
        return {
            className: node.getAttribute('class'),
            style: node.getAttribute('style'),
            hidden: node.hidden,
            inert: node.inert,
            ariaHidden: node.getAttribute('aria-hidden'),
        };
    }

    function restoreAttribute(node, name, value) {
        if (value === null) node.removeAttribute(name);
        else node.setAttribute(name, value);
    }

    function hideNativeChildren(instance) {
        if (instance.config.slot === COMPANION_SLOT || instance.config.slot === NATIVE_SLOT) return;
        if (instance.config.slot === 'entry.property.mode') return;
        for (const node of [...instance.anchor.children]) {
            if (node === instance.shell) continue;
            let snapshot = instance.nativeNodes.get(node);
            if (!snapshot) {
                snapshot = nativeSnapshot(node);
                instance.nativeNodes.set(node, snapshot);
            } else {
                snapshot.className = node.getAttribute('class');
                snapshot.style = node.getAttribute('style');
            }
            if (node.contains(document.activeElement)) instance.priorFocus = document.activeElement;
            node.hidden = true;
            node.inert = true;
            node.setAttribute('aria-hidden', 'true');
        }
    }

    function restoreNativeChildren(instance) {
        for (const [node, snapshot] of instance.nativeNodes) {
            if (!node.isConnected) continue;
            restoreAttribute(node, 'class', snapshot.className);
            restoreAttribute(node, 'style', snapshot.style);
            node.hidden = snapshot.hidden;
            node.inert = snapshot.inert;
            restoreAttribute(node, 'aria-hidden', snapshot.ariaHidden);
        }
        if (instance.priorFocus?.isConnected) instance.priorFocus.focus({ preventScroll: true });
        instance.nativeNodes.clear();
        instance.priorFocus = null;
    }

    function setInstanceVisible(instance, visible) {
        const next = Boolean(
            visible && instance.ready && !(instance.config.slot === NATIVE_SLOT && instance.nativeModePaused),
        );
        if (instance.visible === next) return;
        instance.visible = next;
        if (instance.config.slot === COMPANION_SLOT) {
            instance.port?.postMessage({ type: 'VISIBILITY', visible: next });
            layoutCompanion(instance);
            return;
        }
        if (instance.config.slot === NATIVE_SLOT) {
            instance.port?.postMessage({ type: 'VISIBILITY', visible: next });
            layoutNativePanel(instance);
            return;
        }
        instance.shell.hidden = !next;
        instance.shell.inert = !next;
        instance.shell.setAttribute('aria-hidden', String(!next));
        instance.frame.tabIndex = next ? 0 : -1;
        instance.port?.postMessage({ type: 'VISIBILITY', visible: next });
    }

    function visibilityFor(slot) {
        if (document.visibilityState !== 'visible') return false;
        if (
            slot === 'entry.playground.picture.content' ||
            slot === 'entry.playground.picture.painter' ||
            slot === COMPANION_SLOT ||
            slot === NATIVE_SLOT
        ) {
            return mainState?.viewMode === 'picture';
        }
        if (slot === 'entry.playground.picture.painter') return mainState?.viewMode === 'picture';
        if (slot === 'entry.playground.sound.content') return mainState?.viewMode === 'sound';
        return mainState?.propertyMode === 'entryrootSurface';
    }

    function offerNativeTab(instance) {
        if (
            instance.config.slot === NATIVE_SLOT &&
            mainState?.viewMode === 'picture' &&
            !instance.offerPending &&
            !document.querySelector('[data-entryroot-native-painter-tab]')
        ) {
            instance.offerPending = true;
            const contribution = instance.config.contribution;
            const label =
                contribution.labels[mainState.locale] ||
                contribution.labels.ko ||
                contribution.labels.en ||
                Object.values(contribution.labels)[0];
            void editorRequest(
                instance,
                {
                    operation: 'offer-tab',
                    modeTab: {
                        id: contribution.id,
                        label,
                        ...(contribution.iconPath ? { iconPath: contribution.iconPath } : {}),
                    },
                },
                { objectId: mainState?.objectId, pictureId: mainState?.pictureId },
            )
                .then((result) => {
                    if (instance.disposed || !result?.active) return;
                    instance.nativeModePaused = false;
                    if (instance.ready) setInstanceVisible(instance, visibilityFor(NATIVE_SLOT));
                })
                .catch(() => {})
                .finally(() => {
                    instance.offerPending = false;
                });
        }
    }

    function sendCurrentState(instance) {
        if (!instance.ready || !instance.port) return;
        const context = contextPacket();
        const contextCanonical = JSON.stringify(context);
        if (contextCanonical !== instance.contextCanonical) {
            revokeActionGrants(instance);
            instance.contextCanonical = contextCanonical;
            instance.port.postMessage({ type: 'CONTEXT', context });
        }
        const viewportCanonical = JSON.stringify(mainState.viewport);
        if (viewportCanonical !== instance.viewportCanonical) {
            instance.viewportCanonical = viewportCanonical;
            instance.port.postMessage({ type: 'VIEWPORT', viewport: mainState.viewport });
        }
        setInstanceVisible(instance, visibilityFor(instance.config.slot));
    }

    function disposeInstance(instance, releaseEditor = true) {
        if (!instance || instance.disposed) return;
        instance.disposed = true;
        clearTimeout(instance.timer);
        clearTimeout(instance.loadTimer);
        for (const [id, item] of editorPending)
            if (item.instance === instance) {
                clearTimeout(item.timer);
                editorPending.delete(id);
                item.reject(new Error('SURFACE_EDITOR_DISPOSED'));
            }
        for (const [id, item] of saveGrants)
            if (item.instance === instance) {
                clearTimeout(item.timer);
                saveGrants.delete(id);
            }
        revokeActionGrants(instance);
        if (instances.get(instance.config.slot) === instance) instances.delete(instance.config.slot);
        try {
            instance.port?.postMessage({ type: 'DISPOSE' });
        } catch {}
        instance.port?.close?.();
        restoreNativeChildren(instance);
        if (instance.config.slot === COMPANION_SLOT) {
            instance.resizeObserver?.disconnect();
            instance.toggleHost?.remove();
            window.postMessage({ kind: 'entryroot.surface.editor-release', channel: CHANNEL }, ENTRY_ORIGIN);
        }
        if (instance.config.slot === NATIVE_SLOT) {
            instance.resizeObserver?.disconnect();
            if (releaseEditor)
                window.postMessage(
                    {
                        kind: 'entryroot.surface.editor-release',
                        channel: CHANNEL,
                    },
                    ENTRY_ORIGIN,
                );
        }
        instance.shell.remove();
    }

    function layoutNativePanel(instance) {
        if (instance.disposed) return;
        if (instance.config.contribution.panel === 'bottom-area-full') {
            const bottom = instance.anchor.querySelector('.bottom_area');
            const active = instance.anchor.querySelector(
                '[data-entryroot-native-painter-tab][data-entryroot-native-painter-state="active"]',
            );
            const bounds = bottom?.getBoundingClientRect();
            const open = Boolean(instance.visible && active && bounds?.width > 0 && bounds?.height > 0);
            instance.shell.hidden = !open;
            instance.shell.inert = !open;
            instance.shell.setAttribute('aria-hidden', String(!open));
            instance.frame.tabIndex = open ? 0 : -1;
            if (open)
                Object.assign(instance.shell.style, {
                    position: 'fixed',
                    left: `${Math.floor(bounds.left)}px`,
                    top: `${Math.floor(bounds.top)}px`,
                    width: `${Math.ceil(bounds.width)}px`,
                    height: `${Math.ceil(bounds.height)}px`,
                    zIndex: '100',
                });
            return;
        }
        if (instance.config.contribution.panel !== 'bottom-area') return;
        const bottom = instance.anchor.querySelector('.bottom_area');
        if (bottom && instance.nativeBottom !== bottom) {
            if (instance.nativeBottom) instance.resizeObserver?.unobserve(instance.nativeBottom);
            for (const node of instance.nativeObservedNodes || []) instance.resizeObserver?.unobserve(node);
            instance.nativeObservedNodes = new Set();
            instance.nativeBottom = bottom;
            instance.resizeObserver?.observe(bottom);
        }
        const activeTab = document.querySelector(
            '[data-entryroot-native-painter-tab][data-entryroot-native-painter-state="active"]',
        );
        const bounds = bottom?.getBoundingClientRect();
        const controls = bottom?.firstElementChild;
        const controlBounds = controls?.getBoundingClientRect();
        const nativeTitle = controls?.querySelector('.ToolTitleComp');
        const observed = new Set(controls?.children || []);
        for (const node of instance.nativeObservedNodes || []) {
            if (!observed.has(node)) instance.resizeObserver?.unobserve(node);
        }
        for (const node of observed) {
            if (!instance.nativeObservedNodes?.has(node)) instance.resizeObserver?.observe(node);
        }
        instance.nativeObservedNodes = observed;
        let occupiedRight = bounds?.left || 0;
        for (const node of controls?.children || []) {
            const box = node.getBoundingClientRect();
            if (box.width > 1 && box.height > 1 && getComputedStyle(node).visibility !== 'hidden') {
                occupiedRight = Math.max(occupiedRight, box.right);
            }
        }
        const left = Math.ceil(occupiedRight + 8);
        const width = Math.floor((bounds?.right || 0) - left - 8);
        const height = Math.floor(Math.min(bounds?.height || 0, controlBounds?.height || 0));
        const open = Boolean(
            instance.visible &&
            activeTab &&
            nativeTitle &&
            bottom?.isConnected &&
            bounds?.width > 0 &&
            width >= 160 &&
            height >= 32,
        );
        if (!open && !instance.shell.hidden && document.activeElement === instance.frame) {
            activeTab?.focus({ preventScroll: true });
        }
        instance.shell.hidden = !open;
        instance.shell.inert = !open;
        instance.shell.setAttribute('aria-hidden', String(!open));
        instance.frame.tabIndex = open ? 0 : -1;
        if (open)
            Object.assign(instance.shell.style, {
                position: 'fixed',
                left: `${left}px`,
                top: `${Math.ceil(bounds.top)}px`,
                width: `${width}px`,
                height: `${height}px`,
                zIndex: '100',
            });
    }

    function layoutCompanion(instance) {
        if (instance.disposed) return;
        const main = instance.anchor.querySelector('.MainContainer');
        const common = main?.querySelector('.CommonPanel');
        const controls = main?.querySelector('.ControlPanel');
        const canvas = main?.querySelector('.canvas_area');
        const template = common?.querySelector('.BaseCommonBtn');
        const templateHost = template?.parentElement;
        const actionArea = templateHost?.parentElement;
        if (
            !main ||
            !common ||
            !controls ||
            !canvas ||
            !template ||
            !templateHost ||
            !actionArea ||
            !common.contains(actionArea)
        ) {
            instance.toggleHost.hidden = true;
            instance.shell.hidden = true;
            return;
        }

        instance.toggle.className = template.className;
        instance.toggleHost.className = templateHost.className;
        if (instance.toggle.parentElement !== instance.toggleHost) {
            instance.toggleHost.replaceChildren(instance.toggle);
        }
        if (
            instance.toggleHost.parentElement !== actionArea ||
            instance.toggleHost.nextElementSibling !== templateHost
        ) {
            actionArea.insertBefore(instance.toggleHost, templateHost);
        }
        const bounds = instance.anchor.getBoundingClientRect();
        const controlsBounds = controls.getBoundingClientRect();
        const canvasBounds = canvas.getBoundingClientRect();
        const listWidth = document.querySelector('#entryPictureList')?.getBoundingClientRect().width;
        if (!listWidth) return;
        const open = Boolean(instance.visible && instance.expanded);
        const top = controlsBounds.bottom + 4;
        const width = Math.round(listWidth);
        const height = Math.max(0, Math.min(canvasBounds.height, bounds.bottom - top - 4));
        const left = Math.max(bounds.left + 4, bounds.right - width - 8);
        Object.assign(instance.shell.style, {
            position: 'fixed',
            left: `${left}px`,
            top: `${top}px`,
            width: `${width}px`,
            height: `${height}px`,
            zIndex: '100',
        });
        instance.shell.hidden = !open;
        instance.shell.inert = !open;
        instance.shell.setAttribute('aria-hidden', String(!open));
        instance.frame.hidden = !open;
        instance.frame.style.display = open ? 'block' : 'none';
        instance.frame.tabIndex = open ? 0 : -1;
        instance.toggleHost.hidden = !instance.visible;
        instance.toggle.hidden = false;
        const label = instance.frame.title;
        instance.toggle.textContent = label;
        instance.toggle.title = open ? `${label} 닫기` : `${label} 열기`;
        instance.toggle.setAttribute('aria-label', instance.toggle.title);
        instance.toggle.setAttribute('aria-expanded', String(open));
    }

    function failInstance(instance, code) {
        if (instance.disposed) return;
        const slot = instance.config.slot;
        const failureCode = code || 'SURFACE_RUNTIME_ERROR';

        if (slot === NATIVE_SLOT && !document.documentElement.dataset.entryrootNativeSurfaceFailure) {
            document.documentElement.dataset.entryrootNativeSurfaceFailure = failureCode;
        }
        diagnostic(failureCode);
        const prior = failureAttempts.get(slot);
        const attempts =
            prior?.key === instance.key && prior.anchor === instance.anchor ? prior.count + 1 : 1;
        failureAttempts.set(slot, { key: instance.key, anchor: instance.anchor, count: attempts });
        failedInstances.set(instance.config.slot, {
            key: instance.key,
            anchor: instance.anchor,
        });
        disposeInstance(instance, false);
        clearTimeout(retryTimers.get(slot));
        retryTimers.delete(slot);

        if (attempts <= 3) {
            const timer = setTimeout(
                () => {
                    retryTimers.delete(slot);
                    const failed = failedInstances.get(slot);
                    if (contextInvalid || failed?.key !== instance.key || failed.anchor !== instance.anchor)
                        return;
                    failedInstances.delete(slot);
                    scheduleReconcile(false);
                },
                250 * 2 ** (attempts - 1),
            );
            retryTimers.set(slot, timer);
        }
    }

    function editorRequest(instance, data, entryContext) {
        if (editorPending.size >= 32) return Promise.reject(new Error('SURFACE_EDITOR_BUSY'));
        const requestId = crypto.randomUUID();
        return new Promise((resolve, reject) => {
            const timer = setTimeout(() => {
                editorPending.delete(requestId);
                reject(new Error('SURFACE_EDITOR_TIMEOUT'));
            }, 10000);
            editorPending.set(requestId, { instance, resolve, reject, timer });
            window.postMessage(
                {
                    kind: 'entryroot.surface.editor-request',
                    channel: CHANNEL,
                    requestId,
                    data,
                    context: entryContext,
                },
                ENTRY_ORIGIN,
            );
        });
    }

    async function foundationRequest(
        instance,
        payload,
        userInitiated,
        expectedContext = null,
        requireWrite = false,
    ) {
        const config = instance.config;
        const requestContext = contextPacket();
        if (expectedContext && JSON.stringify(requestContext) !== JSON.stringify(expectedContext)) {
            throw new Error('SURFACE_REQUEST_CONTEXT_CHANGED');
        }
        const entryContext = {
            objectId: mainState?.objectId ?? null,
            sceneId: mainState?.sceneId ?? null,
            pictureId: mainState?.pictureId ?? null,
        };
        let result = await workerRequest('SURFACE_FOUNDATION_REQUEST', {
            slot: config.slot,
            coordinate: config.coordinate,
            sourceDigest: config.sourceDigest,
            contributionId: config.contribution.id,
            foundation: payload.foundation,
            profile: payload.profile,
            data: payload.data,
        });
        if (
            requireWrite &&
            (result?.schema !== 'entryroot.foundation-host-action/1' || result.userWorkMutation !== true)
        ) {
            throw new Error('SURFACE_EDITOR_WRITE_ACTION_REQUIRED');
        }
        if (result?.schema === 'entryroot.foundation-host-action/1') {
            if (
                instances.get(config.slot) !== instance ||
                JSON.stringify(contextPacket()) !== JSON.stringify(requestContext)
            ) {
                throw new Error('SURFACE_REQUEST_CONTEXT_CHANGED');
            }
            const router = globalThis.__entryRootFoundationHostActionRouter;
            if (!router || typeof router.execute !== 'function') {
                throw new Error('FOUNDATION_HOST_ROUTER_UNAVAILABLE');
            }
            result = await router.execute(result, {
                context: requestContext,
                entry: entryContext,
                userInitiated,
            });
        }
        return { result, entryContext };
    }

    function revokeActionGrants(instance) {
        for (const [id, grant] of actionGrants)
            if (grant.instance === instance) {
                clearTimeout(grant.timer);
                actionGrants.delete(id);
            }
    }

    function activeSurfaceInput(instance) {
        return (
            navigator.userActivation?.isActive === true &&
            document.activeElement === instance.frame &&
            instance.ready &&
            !instance.disposed &&
            !instance.shell.hidden &&
            !instance.shell.inert
        );
    }

    function takeActionGrant(instance, token, payload) {
        if (token === undefined) return false;
        const grant = actionGrants.get(token);
        if (grant) {
            clearTimeout(grant.timer);
            actionGrants.delete(token);
        }
        if (
            !grant ||
            grant.instance !== instance ||
            grant.foundation !== payload.foundation ||
            grant.profile !== payload.profile ||
            grant.context !== JSON.stringify(contextPacket())
        ) {
            throw new Error('SURFACE_ACTION_GRANT_INVALID');
        }
        return true;
    }

    function createInstance(config, anchor) {
        const shell = document.createElement('div');
        shell.dataset.entryrootSurfaceSlot = config.slot;
        shell.hidden = true;
        shell.inert = true;
        shell.setAttribute('aria-hidden', 'true');
        shell.style.cssText = 'width:100%;height:100%;margin:0;padding:0;border:0;overflow:hidden';
        const frame = document.createElement('iframe');
        frame.title =
            config.contribution.labels[mainState.locale] ||
            config.contribution.labels.ko ||
            config.contribution.labels.en ||
            Object.values(config.contribution.labels)[0];
        frame.setAttribute('sandbox', 'allow-scripts');
        frame.setAttribute('referrerpolicy', 'no-referrer');
        frame.style.cssText = 'display:block;width:100%;height:100%;margin:0;padding:0;border:0';
        frame.src = SANDBOX_URL;
        const instance = {
            config,
            key: configurationKey(config),
            anchor,
            shell,
            frame,
            port: null,
            timer: null,
            loadTimer: null,
            ready: false,
            visible: null,
            disposed: false,
            nativeNodes: new Map(),
            priorFocus: null,
            contextCanonical: '',
            viewportCanonical: '',
            nativeModePaused: config.slot === NATIVE_SLOT && !nativeSelectionPending,
            needsWorkerRetry: false,
        };
        instances.set(config.slot, instance);
        if (config.slot === COMPANION_SLOT) {
            instance.toggleHost = document.createElement('div');
            instance.toggle = document.createElement('button');
            instance.toggle.type = 'button';
            instance.toggle.dataset.entryrootPainterTools = 'toggle';
            instance.toggle.addEventListener('click', (event) => {
                event.stopPropagation();
                instance.expanded = !instance.expanded;
                layoutCompanion(instance);
                if (instance.expanded) instance.frame.focus({ preventScroll: true });
            });
            instance.resizeObserver = new ResizeObserver(() => layoutCompanion(instance));
            instance.resizeObserver.observe(anchor);
        }
        if (config.slot === NATIVE_SLOT && config.contribution.panel) {
            instance.resizeObserver = new ResizeObserver(() => layoutNativePanel(instance));
            instance.resizeObserver.observe(anchor);
        }
        const nonce = crypto.randomUUID();
        const armReadyTimeout = () => {
            clearTimeout(instance.timer);
            instance.timer = setTimeout(() => failInstance(instance, 'SURFACE_READY_TIMEOUT'), 10000);
        };
        frame.addEventListener('load', () => {
            if (instance.disposed || !frame.contentWindow) return;
            clearTimeout(instance.loadTimer);
            instance.loadTimer = null;

            try {
                instance.port?.postMessage({ type: 'VISIBILITY', visible: false });
            } catch {}
            instance.port?.close?.();
            instance.port = null;
            instance.ready = false;
            revokeActionGrants(instance);
            restoreNativeChildren(instance);
            shell.hidden = true;
            shell.inert = true;
            shell.setAttribute('aria-hidden', 'true');
            armReadyTimeout();
            const channel = new MessageChannel();
            instance.port = channel.port1;
            channel.port1.onmessage = async (event) => {
                if (instance.disposed || instance.port !== channel.port1) return;
                const message = event.data;
                if (!message || typeof message !== 'object' || Array.isArray(message)) return;
                if (message.type === 'CONNECTED' && message.nonce === nonce) {
                    const saved = transientStates.has(transientKey(config))
                        ? transientStates.get(transientKey(config))
                        : null;
                    instance.port.postMessage({
                        type: 'INIT',
                        payload: {
                            slot: config.slot,
                            contribution: config.contribution,
                            ui: config.ui,
                            locale: mainState.locale,
                            viewport: mainState.viewport,
                            theme: mainState.theme,
                            context: contextPacket(),
                            transientState: saved,
                        },
                    });
                } else if (message.type === 'READY') {
                    clearTimeout(instance.timer);
                    instance.ready = true;
                    if (config.slot === NATIVE_SLOT) {
                        delete document.documentElement.dataset.entryrootNativeSurfaceFailure;
                    }
                    failureAttempts.delete(config.slot);
                    failedInstances.delete(config.slot);
                    clearTimeout(retryTimers.get(config.slot));
                    retryTimers.delete(config.slot);
                    hideNativeChildren(instance);
                    sendCurrentState(instance);
                    diagnostic('');
                } else if (message.type === 'ERROR') {
                    if (
                        config.slot === NATIVE_SLOT &&
                        instance.ready &&
                        message.code === 'FOUNDATION_CONNECTION_LOST'
                    ) {
                        instance.needsWorkerRetry = true;
                        scheduleRefreshRetry();
                    } else failInstance(instance, message.code);
                } else if (message.type === 'TRANSIENT_STATE') {
                    try {
                        const serialized = JSON.stringify(message.value);
                        if (
                            serialized === undefined ||
                            new TextEncoder().encode(serialized).byteLength > 65536
                        ) {
                            throw new Error('SURFACE_TRANSIENT_STATE_LIMIT');
                        }
                        transientStates.set(transientKey(config), JSON.parse(serialized));
                    } catch (error) {
                        failInstance(instance, error.message);
                    }
                } else if (message.type === 'EDITOR_REQUEST' && typeof message.requestId === 'string') {
                    if (![COMPANION_SLOT, NATIVE_SLOT].includes(config.slot)) {
                        instance.port.postMessage({
                            type: 'EDITOR_RESPONSE',
                            requestId: message.requestId,
                            ok: false,
                            code: 'SURFACE_EDITOR_SLOT_REQUIRED',
                        });
                        return;
                    }
                    if (
                        config.slot === COMPANION_SLOT &&
                        message.data?.operation === 'open' &&
                        message.data.history === 'deferred'
                    ) {
                        instance.port.postMessage({
                            type: 'EDITOR_RESPONSE',
                            requestId: message.requestId,
                            ok: false,
                            code: 'SURFACE_EDITOR_HISTORY_UNAVAILABLE',
                        });
                        return;
                    }
                    if (
                        config.slot === NATIVE_SLOT &&
                        ['saved', 'save-failed'].includes(message.data?.operation)
                    ) {
                        instance.port.postMessage({
                            type: 'EDITOR_RESPONSE',
                            requestId: message.requestId,
                            ok: false,
                            code: 'SURFACE_EDITOR_SAVE_GRANT_REQUIRED',
                        });
                        return;
                    }
                    const data =
                        config.slot === NATIVE_SLOT && message.data?.operation === 'open'
                            ? {
                                  ...message.data,
                                  history: 'deferred',
                                  reference: 'current-picture',
                                  modeTab: {
                                      id: config.contribution.id,
                                      label:
                                          config.contribution.labels[mainState.locale] ||
                                          config.contribution.labels.ko ||
                                          config.contribution.labels.en ||
                                          Object.values(config.contribution.labels)[0],
                                      ...(config.contribution.iconPath
                                          ? { iconPath: config.contribution.iconPath }
                                          : {}),
                                  },
                              }
                            : message.data;
                    editorRequest(instance, data, {
                        objectId: mainState?.objectId,
                        pictureId: mainState?.pictureId,
                    })
                        .then((result) =>
                            instance.port?.postMessage({
                                type: 'EDITOR_RESPONSE',
                                requestId: message.requestId,
                                ok: true,
                                result,
                            }),
                        )
                        .catch((error) =>
                            instance.port?.postMessage({
                                type: 'EDITOR_RESPONSE',
                                requestId: message.requestId,
                                ok: false,
                                code: error.message,
                            }),
                        );
                } else if (message.type === 'ACTION_GRANT_REQUEST' && typeof message.requestId === 'string') {
                    try {
                        if (
                            message.userInitiated !== true ||
                            !activeSurfaceInput(instance) ||
                            typeof message.foundation !== 'string' ||
                            typeof message.profile !== 'string' ||
                            message.foundation.length > 128 ||
                            message.profile.length > 128 ||
                            actionGrants.size >= 16
                        ) {
                            throw new Error('SURFACE_USER_ACTION_REQUIRED');
                        }
                        const token = crypto.randomUUID();
                        const timer = setTimeout(() => actionGrants.delete(token), ACTION_GRANT_TTL_MS);
                        actionGrants.set(token, {
                            instance,
                            foundation: message.foundation,
                            profile: message.profile,
                            context: JSON.stringify(contextPacket()),
                            timer,
                        });
                        instance.port.postMessage({
                            type: 'ACTION_GRANT_RESPONSE',
                            requestId: message.requestId,
                            ok: true,
                            result: token,
                        });
                    } catch (error) {
                        instance.port.postMessage({
                            type: 'ACTION_GRANT_RESPONSE',
                            requestId: message.requestId,
                            ok: false,
                            code: error.message,
                        });
                    }
                } else if (
                    message.type === 'FOUNDATION_REQUEST' &&
                    typeof message.requestId === 'string' &&
                    exactObject(message.payload, ['foundation', 'profile', 'data'])
                ) {
                    try {
                        const userInitiated =
                            takeActionGrant(instance, message.actionGrant, message.payload) ||
                            (message.userInitiated === true && activeSurfaceInput(instance));
                        const { result } = await foundationRequest(instance, message.payload, userInitiated);
                        instance.port.postMessage({
                            type: 'FOUNDATION_RESPONSE',
                            requestId: message.requestId,
                            ok: true,
                            result,
                        });
                    } catch (error) {
                        instance.port.postMessage({
                            type: 'FOUNDATION_RESPONSE',
                            requestId: message.requestId,
                            ok: false,
                            code: error.code || error.message,
                        });
                    }
                } else if (message.type === 'EDITOR_SAVE' && typeof message.requestId === 'string') {
                    const grant = saveGrants.get(message.grant);
                    if (grant) {
                        clearTimeout(grant.timer);
                        saveGrants.delete(message.grant);
                    }
                    let result;
                    try {
                        if (
                            config.slot !== NATIVE_SLOT ||
                            !grant ||
                            grant.instance !== instance ||
                            !exactObject(message.payload, ['foundation', 'profile', 'data'])
                        ) {
                            throw new Error('SURFACE_EDITOR_SAVE_GRANT_INVALID');
                        }
                        const action = await foundationRequest(
                            instance,
                            message.payload,
                            true,
                            grant.context,
                            true,
                        );
                        result = action.result;
                        const acknowledgement = await editorRequest(
                            instance,
                            { operation: 'saved', ticket: grant.ticket, result },
                            {
                                objectId: grant.entry.objectId,
                                pictureId: grant.entry.pictureId,
                            },
                        );
                        instance.port?.postMessage({
                            type: 'EDITOR_SAVE_RESPONSE',
                            requestId: message.requestId,
                            ok: true,
                            result: { ...result, editorCurrent: acknowledgement?.current === true },
                        });
                    } catch (error) {
                        if (grant && grant.instance === instance) {
                            await editorRequest(
                                instance,
                                { operation: 'save-failed', ticket: grant.ticket },
                                {
                                    objectId: grant.entry.objectId,
                                    pictureId: grant.entry.pictureId,
                                },
                            ).catch(() => {});
                        }
                        instance.port?.postMessage({
                            type: 'EDITOR_SAVE_RESPONSE',
                            requestId: message.requestId,
                            ok: false,
                            code: error.code || error.message,
                        });
                    }
                } else if (message.type === 'EDITOR_SAVE_CANCEL' && typeof message.requestId === 'string') {
                    const grant = saveGrants.get(message.grant);
                    if (grant && grant.instance === instance) {
                        clearTimeout(grant.timer);
                        saveGrants.delete(message.grant);
                    }
                    try {
                        if (config.slot !== NATIVE_SLOT || !grant || grant.instance !== instance) {
                            throw new Error('SURFACE_EDITOR_SAVE_GRANT_INVALID');
                        }

                        await editorRequest(
                            instance,
                            { operation: 'save-failed', ticket: grant.ticket },
                            { objectId: grant.entry.objectId, pictureId: grant.entry.pictureId },
                        );
                        instance.port?.postMessage({
                            type: 'EDITOR_SAVE_RESPONSE',
                            requestId: message.requestId,
                            ok: true,
                            result: { cancelled: true },
                        });
                    } catch (error) {
                        instance.port?.postMessage({
                            type: 'EDITOR_SAVE_RESPONSE',
                            requestId: message.requestId,
                            ok: false,
                            code: error.code || error.message,
                        });
                    }
                }
            };
            channel.port1.onmessageerror = () => {
                if (instance.port === channel.port1) {
                    failInstance(instance, 'SURFACE_MESSAGE_INVALID');
                }
            };
            channel.port1.start();
            frame.contentWindow.postMessage(
                {
                    kind: 'entryroot.surface.connect',
                    nonce,
                },
                '*',
                [channel.port2],
            );
        });
        frame.addEventListener('error', () => failInstance(instance, 'SURFACE_DOCUMENT_LOAD_FAILED'), {
            once: true,
        });

        instance.loadTimer = setTimeout(() => failInstance(instance, 'SURFACE_DOCUMENT_LOAD_TIMEOUT'), 30000);
        shell.appendChild(frame);
        if (config.slot === COMPANION_SLOT || config.slot === NATIVE_SLOT) document.body.appendChild(shell);
        else anchor.appendChild(shell);
        return instance;
    }

    function reconcile() {
        if (contextInvalid) return;
        if (!runtimeSnapshot || !mainState?.ready) return;
        const active = new Map(runtimeSnapshot.active.map((config) => [config.slot, config]));
        const property = active.get('entry.property.mode') || null;
        const propertyKey = property ? configurationKey(property) : 'native';
        if (propertyCommandKey !== propertyKey || (property && mainState.anchors.property !== true)) {
            propertyCommandKey = propertyKey;
            postPropertyCommand(property);
        }
        for (const [slot, instance] of [...instances]) {
            const config = active.get(slot);
            const anchor = document.querySelector(SLOT_ANCHORS[slot]);
            if (
                !config ||
                instance.key !== configurationKey(config) ||
                instance.anchor !== anchor ||
                !instance.anchor.isConnected ||
                !instance.shell.isConnected ||
                instance.shell.parentElement !==
                    (slot === COMPANION_SLOT || slot === NATIVE_SLOT ? document.body : anchor)
            ) {
                disposeInstance(instance);
            }
        }
        for (const [slot, config] of active) {
            const anchor = document.querySelector(SLOT_ANCHORS[slot]);
            if (!anchor) continue;
            if (slot === NATIVE_SLOT && mainState.viewMode !== 'picture') continue;
            if ((slot === COMPANION_SLOT || slot === NATIVE_SLOT) && !anchor.querySelector('.MainContainer'))
                continue;
            const failed = failedInstances.get(slot);
            if (failed?.key === configurationKey(config) && failed.anchor === anchor) continue;
            if (failed) {
                failedInstances.delete(slot);
                failureAttempts.delete(slot);
                clearTimeout(retryTimers.get(slot));
                retryTimers.delete(slot);
            }
            let instance = instances.get(slot);
            if (!instance) instance = createInstance(config, anchor);
            if (slot === NATIVE_SLOT) offerNativeTab(instance);
            if (instance.ready) {
                hideNativeChildren(instance);
                sendCurrentState(instance);
                if (slot === COMPANION_SLOT) layoutCompanion(instance);
                if (slot === NATIVE_SLOT) layoutNativePanel(instance);
            }
        }
    }

    function scheduleReconcile(requestState = true) {
        if (contextInvalid) return;
        if (requestState) requestMainState();
        if (scheduled) return;
        scheduled = true;
        requestAnimationFrame(() => {
            scheduled = false;
            if (contextInvalid) return;
            reconcile();
            if (!workerPort && !refreshPromise && !refreshRetryTimer) void refreshConfiguration();
        });
    }

    window.addEventListener('message', (event) => {
        if (contextInvalid) return;
        const message = event.data;
        if (event.source === window && event.origin === ENTRY_ORIGIN && message?.channel === CHANNEL) {
            if (message.kind === 'entryroot.surface.editor-response') {
                const item = editorPending.get(message.requestId);
                if (!item) return;
                editorPending.delete(message.requestId);
                clearTimeout(item.timer);
                if (message.ok) item.resolve(message.result);
                else item.reject(new Error(message.code || 'SURFACE_EDITOR_FAILED'));
                return;
            }
            if (message.kind === 'entryroot.surface.editor-event') {
                const native = instances.get(NATIVE_SLOT);
                if (message.value?.type === 'mode-tab-selected') {
                    nativeSelectionPending = true;
                    if (!native || native.disposed) {
                        failedInstances.delete(NATIVE_SLOT);
                        failureAttempts.delete(NATIVE_SLOT);
                        clearTimeout(retryTimers.get(NATIVE_SLOT));
                        retryTimers.delete(NATIVE_SLOT);
                        scheduleReconcile(false);
                        void refreshConfiguration();
                        return;
                    }
                    native.nativeModePaused = false;
                    if (native.ready) {
                        native.port?.postMessage({ type: 'EDITOR_EVENT', value: message.value });
                        native.port?.postMessage({ type: 'CONTEXT', context: contextPacket() });
                        if (native.visible) {
                            native.port?.postMessage({
                                type: 'VISIBILITY',
                                visible: visibilityFor(NATIVE_SLOT),
                            });
                        } else setInstanceVisible(native, visibilityFor(NATIVE_SLOT));
                    }
                    return;
                }
                if (native?.ready && !native.disposed) {
                    let value = message.value;
                    if (
                        value?.type === 'save' &&
                        typeof value.ticket === 'string' &&
                        value.userInitiated === true
                    ) {
                        const grantId = crypto.randomUUID();
                        const timer = setTimeout(() => saveGrants.delete(grantId), 14000);
                        saveGrants.set(grantId, {
                            instance: native,
                            ticket: value.ticket,
                            timer,
                            context: contextPacket(),
                            entry: { objectId: mainState?.objectId, pictureId: mainState?.pictureId },
                        });
                        value = { ...value, saveGrant: grantId };
                    }
                    if (value?.type === 'save' && typeof value.ticket === 'string' && !value.saveGrant) {
                        void editorRequest(
                            native,
                            { operation: 'save-failed', ticket: value.ticket },
                            {
                                objectId: mainState?.objectId,
                                pictureId: mainState?.pictureId,
                            },
                        ).catch(() => {});
                    }
                    native.port?.postMessage({ type: 'EDITOR_EVENT', value });
                    if (value?.type === 'exit' && value.reason === 'native-mode') {
                        nativeSelectionPending = false;
                        native.nativeModePaused = true;
                        setInstanceVisible(native, false);
                        native.port?.postMessage({ type: 'CONTEXT', context: contextPacket() });
                    }
                } else {
                    instances
                        .get(COMPANION_SLOT)
                        ?.port?.postMessage({ type: 'EDITOR_EVENT', value: message.value });
                }
                return;
            }
        }
        if (
            event.source !== window ||
            event.origin !== ENTRY_ORIGIN ||
            !message ||
            typeof message !== 'object' ||
            Array.isArray(message) ||
            message.kind !== 'entryroot.surface.main-state' ||
            message.channel !== CHANNEL ||
            !stateIsValid(message.state)
        )
            return;
        const returningToPicture = mainState?.viewMode !== 'picture' && message.state.viewMode === 'picture';
        mainState = message.state;
        if (mainState.viewMode !== 'picture') nativeSelectionPending = false;
        if (returningToPicture && failedInstances.has(NATIVE_SLOT)) {
            failedInstances.delete(NATIVE_SLOT);
            failureAttempts.delete(NATIVE_SLOT);
            clearTimeout(retryTimers.get(NATIVE_SLOT));
            retryTimers.delete(NATIVE_SLOT);
        }
        scheduleReconcile(false);
    });

    chrome.runtime.onMessage.addListener((message, sender) => {
        if (contextInvalid) return;
        if (sender.id === chrome.runtime.id && message?.kind === 'entryroot/surface-refresh') {
            void refreshConfiguration();
        }
    });

    observer = new MutationObserver(() => scheduleReconcile());
    observer.observe(document.documentElement, {
        childList: true,
        subtree: true,
        attributes: true,
        attributeFilter: ['class', 'hidden', 'aria-hidden'],
    });
    document.addEventListener('visibilitychange', () => scheduleReconcile());
    window.addEventListener('resize', () => scheduleReconcile());
    window.postMessage({ kind: 'entryroot.surface.bind', channel: CHANNEL }, ENTRY_ORIGIN);
    void refreshConfiguration();
})();
