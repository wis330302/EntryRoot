'use strict';

(() => {
    const ENTRY_ORIGIN = 'https://playentry.org';
    const MODE = 'entryrootSurface';
    const PROPERTY_ANCHOR_ID = 'entryroot-editor-surface-property-anchor';
    let channel = null;
    let boundEntry = null;
    let resizeBinding = null;
    let themeCache = null;
    let propertyBinding = null;
    let nativeSession = null;

    const nodeOf = (value) => value?.node || value?.[0] || value || null;
    const plainStyle = (node, names) => {
        if (!(node instanceof Element)) return null;
        const style = getComputedStyle(node);
        return Object.fromEntries(names.map((name) => [name, style[name]]));
    };

    function measuredTheme(Entry) {
        const playground = Entry?.playground;

        if (
            themeCache &&
            playground?.viewMode_ !== 'picture' &&
            Object.entries(themeCache).every(([key, value]) => value || key === 'painterOptions')
        )
            return themeCache;
        const root = nodeOf(playground?.view_);
        const runButton = document.querySelector('.entryRunButtonWorkspace_w');
        const input =
            document.querySelector('.selectedObject .entryObjectNameWorkspace') ||
            document.querySelector('.entryObjectNameWorkspace');
        const tab = document.querySelector('#entryPictureTab');
        const selectedTab = document.querySelector('.entryTabListItemWorkspace.entryTabSelected');
        const list = document.querySelector('#entryPictureList');
        const panel = document.querySelector('.propertyContent');
        const surface = nodeOf(playground?.pictureView_);
        const painterOptions = document.querySelector('#entryPainter .bottom_area');

        if (![root, tab, list, surface].every((node) => node instanceof Element)) return themeCache;
        themeCache = {
            root: plainStyle(root, [
                'fontFamily',
                'fontSize',
                'fontWeight',
                'lineHeight',
                'color',
                'backgroundColor',
            ]),
            button: plainStyle(runButton, [
                'height',
                'padding',
                'border',
                'borderRadius',
                'backgroundColor',
                'color',
                'fontFamily',
                'fontSize',
                'fontWeight',
                'lineHeight',
            ]),
            input: plainStyle(input, [
                'height',
                'padding',
                'border',
                'borderRadius',
                'backgroundColor',
                'color',
                'fontFamily',
                'fontSize',
                'fontWeight',
                'lineHeight',
            ]),
            tab: plainStyle(tab, [
                'height',
                'padding',
                'border',
                'borderRadius',
                'backgroundColor',
                'color',
                'fontFamily',
                'fontSize',
                'fontWeight',
                'lineHeight',
            ]),
            selectedTab: plainStyle(selectedTab, [
                'height',
                'padding',
                'border',
                'borderRadius',
                'backgroundColor',
                'color',
                'fontFamily',
                'fontSize',
                'fontWeight',
                'lineHeight',
            ]),
            list: plainStyle(list, [
                'padding',
                'border',
                'borderRadius',
                'backgroundColor',
                'color',
                'fontFamily',
                'fontSize',
                'fontWeight',
                'lineHeight',
            ]),
            panel: plainStyle(panel, [
                'padding',
                'border',
                'borderRadius',
                'backgroundColor',
                'color',
                'fontFamily',
                'fontSize',
                'fontWeight',
                'lineHeight',
            ]),
            surface: plainStyle(surface, ['backgroundColor', 'color']),
            painterOptions: plainStyle(painterOptions, ['backgroundColor']),
        };
        return themeCache;
    }

    function statePacket() {
        const Entry = globalThis.Entry;
        bindEntryEvents(Entry);
        const playground = Entry?.playground;
        const propertyPanel = Entry?.propertyPanel;
        const picture = nodeOf(playground?.pictureView_);
        const painter = document.querySelector('#entryPainter');
        const sound = nodeOf(playground?.soundView_);
        const panel = nodeOf(propertyPanel?._view);
        const selectedObject = Entry?.container?.selectedObject || playground?.object || null;
        const selectedScene = Entry?.scene?.selectedScene || selectedObject?.scene || null;
        const selectedPicture = selectedObject?.selectedPicture || null;
        const pictureWidth = Math.max(0, Math.round(Number(selectedPicture?.dimension?.width) || 0));
        const pictureHeight = Math.max(0, Math.round(Number(selectedPicture?.dimension?.height) || 0));
        const imageType =
            typeof selectedPicture?.imageType === 'string' ? selectedPicture.imageType.toLowerCase() : 'png';
        const theme = measuredTheme(Entry);
        return {
            ready: Boolean(Entry && playground && picture && painter && theme),
            contract: 'entryroot.entry-editor-surface/1',
            viewMode: typeof playground?.viewMode_ === 'string' ? playground.viewMode_ : 'default',
            propertyMode: typeof propertyPanel?.selected === 'string' ? propertyPanel.selected : '',
            objectId: typeof selectedObject?.id === 'string' ? selectedObject.id : null,
            sceneId: typeof selectedScene?.id === 'string' ? selectedScene.id : null,
            pictureId: typeof selectedPicture?.id === 'string' ? selectedPicture.id : null,
            selectedPicture: selectedPicture
                ? {
                      name: String(selectedPicture.name || ''),
                      mediaType: imageType === 'svg' ? 'image/svg+xml' : `image/${imageType}`,
                      width: pictureWidth,
                      height: pictureHeight,
                  }
                : null,
            locale: document.documentElement.lang || 'ko',
            viewport: {
                width: Math.max(0, Math.round(document.documentElement.clientWidth)),
                height: Math.max(0, Math.round(document.documentElement.clientHeight)),
                scale: Number.isFinite(devicePixelRatio) ? devicePixelRatio : 1,
            },
            theme,
            anchors: {
                picture: picture?.id === 'entryPicture',
                painter: painter?.id === 'entryPainter',
                sound: sound?.id === 'entrySound',

                property: Boolean(propertyPanel?.modes?.[MODE]),
            },
        };
    }

    function emitState() {
        if (!channel) return;
        window.postMessage(
            {
                kind: 'entryroot.surface.main-state',
                channel,
                state: statePacket(),
            },
            ENTRY_ORIGIN,
        );
    }

    function bindEntryEvents(Entry) {
        if (!Entry || Entry === boundEntry) return;
        boundEntry = Entry;
        for (const name of ['workspaceChangeMode', 'pictureSelected', 'run', 'stop']) {
            Entry.addEventListener?.(name, emitState);
        }
        resizeBinding?.destroy?.();
        resizeBinding = Entry.windowResized?.attach?.({}, emitState) || null;
    }

    function removePropertyMode() {
        const panel = globalThis.Entry?.propertyPanel;
        if (!panel?.modes?.[MODE]) {
            propertyBinding = null;
            return;
        }
        const selected = panel.selected;
        panel.removeMode(MODE);
        delete panel.modes[MODE];
        if (selected !== MODE && panel.modes[selected]) panel.select(selected);
        if (propertyBinding?.hadLabel) globalThis.Lang.Menus[MODE] = propertyBinding.previousLabel;
        else if (globalThis.Lang?.Menus) delete globalThis.Lang.Menus[MODE];
        propertyBinding = null;
    }

    function configurePropertyMode(command) {
        const Entry = globalThis.Entry;
        const panel = Entry?.propertyPanel;
        if (
            !command ||
            typeof command.enabled !== 'boolean' ||
            (command.enabled &&
                (typeof command.coordinate !== 'string' ||
                    typeof command.sourceDigest !== 'string' ||
                    typeof command.contributionId !== 'string' ||
                    typeof command.label !== 'string' ||
                    typeof command.iconUrl !== 'string'))
        )
            return;
        if (!command.enabled) {
            removePropertyMode();
            emitState();
            return;
        }
        if (
            !panel ||
            typeof panel.addMode !== 'function' ||
            typeof panel.removeMode !== 'function' ||
            typeof panel.select !== 'function'
        )
            return;
        const key = `${command.coordinate}\u0000${command.sourceDigest}\u0000${command.contributionId}`;
        if (propertyBinding?.key === key && panel.modes[MODE]) {
            const existing = nodeOf(panel.modes[MODE].contentDom);
            if (existing) existing.dataset.entryrootSurfaceKey = key;
            emitState();
            return;
        }
        const selected = panel.selected;
        if (panel.modes[MODE]) removePropertyMode();
        const hadLabel = Object.hasOwn(globalThis.Lang?.Menus || {}, MODE);
        const previousLabel = globalThis.Lang?.Menus?.[MODE];
        if (globalThis.Lang?.Menus) globalThis.Lang.Menus[MODE] = command.label;
        const view = document.createElement('div');
        view.id = PROPERTY_ANCHOR_ID;
        view.dataset.entryrootSurfaceKey = key;
        const content = {
            visible: false,
            getView: () => view,
            resize: emitState,
        };
        panel.addMode(MODE, content);
        const mode = panel.modes[MODE];
        const tab = nodeOf(mode?.tabDom);
        if (tab) {
            tab.title = command.label;
            tab.setAttribute('aria-label', command.label);
            tab.style.backgroundImage = `url("${command.iconUrl.replace(/["\\]/g, '')}")`;
            tab.style.backgroundRepeat = 'no-repeat';
            tab.style.backgroundPosition = '50% 50%';

            tab.addEventListener(
                'click',
                (event) => {
                    if (panel.selected !== MODE) return;
                    event.preventDefault();
                    event.stopImmediatePropagation();
                },
                true,
            );
        }
        if (selected && selected !== MODE && panel.modes[selected]) panel.select(selected);
        propertyBinding = { key, hadLabel, previousLabel };
        emitState();
    }

    window.addEventListener('message', (event) => {
        if (
            event.source !== window ||
            event.origin !== ENTRY_ORIGIN ||
            !event.data ||
            typeof event.data !== 'object' ||
            Array.isArray(event.data)
        )
            return;
        const message = event.data;
        if (
            message.kind === 'entryroot.surface.bind' &&
            typeof message.channel === 'string' &&
            /^[0-9a-f-]{36}$/.test(message.channel)
        ) {
            channel = message.channel;
            emitState();
            return;
        }
        if (message.kind === 'entryroot.surface.request-state' && message.channel === channel) {
            emitState();
            return;
        }
        if (
            message.kind === 'entryroot.surface.property-mode' &&
            message.channel === channel &&
            message.command &&
            typeof message.command === 'object'
        ) {
            configurePropertyMode(message.command);
        }
        if (message.kind === 'entryroot.surface.editor-release' && message.channel === channel) {
            if (!nativeSession?.hasUnsavedDraft()) {
                nativeSession?.dispose();
                nativeSession = null;
            }
        }
        if (message.kind === 'entryroot.surface.editor-realign' && message.channel === channel) {
            requestAnimationFrame(() => globalThis.Entry?.playground?.painter?.entryPaint?.realign());
        }
        if (
            message.kind === 'entryroot.surface.editor-request' &&
            message.channel === channel &&
            typeof message.requestId === 'string'
        ) {
            try {
                nativeSession ||= globalThis.__entryRootCreateNativePainterSession((value) => {
                    window.postMessage(
                        { kind: 'entryroot.surface.editor-event', channel, value },
                        ENTRY_ORIGIN,
                    );
                });
                const result = nativeSession.request(message.data, message.context);
                if (result && typeof result.then === 'function') {
                    result.then(
                        (value) =>
                            window.postMessage(
                                {
                                    kind: 'entryroot.surface.editor-response',
                                    channel,
                                    requestId: message.requestId,
                                    ok: true,
                                    result: value,
                                },
                                ENTRY_ORIGIN,
                            ),
                        (error) =>
                            window.postMessage(
                                {
                                    kind: 'entryroot.surface.editor-response',
                                    channel,
                                    requestId: message.requestId,
                                    ok: false,
                                    code: error.message,
                                },
                                ENTRY_ORIGIN,
                            ),
                    );
                } else {
                    window.postMessage(
                        {
                            kind: 'entryroot.surface.editor-response',
                            channel,
                            requestId: message.requestId,
                            ok: true,
                            result,
                        },
                        ENTRY_ORIGIN,
                    );
                }
            } catch (error) {
                window.postMessage(
                    {
                        kind: 'entryroot.surface.editor-response',
                        channel,
                        requestId: message.requestId,
                        ok: false,
                        code: error.message,
                    },
                    ENTRY_ORIGIN,
                );
            }
        }
    });
})();
