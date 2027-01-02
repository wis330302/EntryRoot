'use strict';

(() => {
    const copy = (value) => JSON.parse(JSON.stringify(value));
    const fail = (code) => {
        throw new Error(code);
    };
    const MAX_BYTES = 8 * 1024 * 1024;
    const SAVE_ACK_TIMEOUT_MS = 15000;

    const SAVE_PROGRESS_SHOW = 'entryroot/save-progress-show';
    const SAVE_PROGRESS_HIDE = 'entryroot/save-progress-hide';
    let savesInFlight = 0;

    const OUTLINE_LIMITS = Object.freeze({ maxContours: 60, maxPoints: 960 });
    const DRAFT_TAB_ID = 'entryroot.native-painter.tab/1';
    const DRAFT_PREFIX = 'entryroot.native-painter.draft/1:';
    const UNSAVED_DRAFT_PREFIX = 'entryroot.native-painter.draft/2:';
    const UNSAVED_PROJECT_SCOPE = 'entryroot.native-painter.project/2';
    const DRAFT_OWNER_LOCK = 'entryroot.native-painter.owner/1:';
    const DRAFT_DATABASE = 'entryroot.native-painter.drafts/1';

    const ARCHIVED_DRAFT_PREFIX = 'entryroot.native-painter.archived-draft/1:';
    const pageRunId = crypto.randomUUID();
    let tabLease = null;
    let tabLeaseReady = null;
    let draftDatabasePromise = null;
    let nativeReferenceCache = null;
    let watchedProject = null;
    const classes = new Set([
        'Layer',
        'Group',
        'Path',
        'CompoundPath',
        'Shape',
        'PointText',
        'Raster',
        'SymbolItem',
        'SymbolDefinition',
        'Color',
        'Gradient',
        'GradientStop',
        'Point',
        'Size',
        'Rectangle',
        'Matrix',
        'Segment',
        'dictionary',
    ]);

    function validateScene(scene) {
        if (
            !scene ||
            typeof scene.key !== 'string' ||
            scene.key.length > 100 ||
            !Number.isInteger(scene.width) ||
            scene.width < 1 ||
            scene.width > 8192 ||
            !Number.isInteger(scene.height) ||
            scene.height < 1 ||
            scene.height > 8192 ||
            typeof scene.json !== 'string' ||
            new TextEncoder().encode(JSON.stringify(scene)).length > MAX_BYTES
        ) {
            fail('NATIVE_EDITOR_SCENE_INVALID');
        }
        const value = JSON.parse(scene.json);
        if (
            !Array.isArray(value) ||
            !(
                value[0] === 'Layer' ||
                (value.length === 2 && value[0]?.[0] === 'dictionary' && value[1]?.[0] === 'Layer')
            )
        ) {
            fail('NATIVE_EDITOR_CONTENT_INVALID');
        }
        let count = 0;
        function walk(node, depth = 0) {
            if (++count > 200000 || depth > 64) fail('NATIVE_EDITOR_CONTENT_LIMIT');
            if (!node || typeof node !== 'object') return;
            if (
                Array.isArray(node) &&
                typeof node[0] === 'string' &&
                node.length === 2 &&
                node[1] &&
                typeof node[1] === 'object' &&
                !classes.has(node[0])
            ) {
                fail('NATIVE_EDITOR_ITEM_INVALID');
            }
            for (const [key, child] of Object.entries(node)) {
                if (['__proto__', 'prototype', 'constructor'].includes(key))
                    fail('NATIVE_EDITOR_KEY_INVALID');
                if (
                    key === 'source' &&
                    (typeof child !== 'string' || !/^data:image\/png;base64,[A-Za-z0-9+/=]+$/.test(child))
                ) {
                    fail('NATIVE_EDITOR_IMAGE_INVALID');
                }
                walk(child, depth + 1);
            }
        }
        walk(value);
        if (
            scene.matrix != null &&
            (!Array.isArray(scene.matrix) ||
                scene.matrix.length !== 6 ||
                scene.matrix.some((value) => !Number.isFinite(value)) ||
                Math.abs(scene.matrix[0] * scene.matrix[3] - scene.matrix[1] * scene.matrix[2]) < 1e-8)
        ) {
            fail('NATIVE_EDITOR_TRANSFORM_INVALID');
        }
        if (
            scene.opacity != null &&
            (!Number.isFinite(scene.opacity) || scene.opacity < 0 || scene.opacity > 1)
        ) {
            fail('NATIVE_EDITOR_OPACITY_INVALID');
        }
        for (const image of [scene.underlay, scene.overlay, scene.mask]) {
            if (image != null && !/^data:image\/png;base64,[A-Za-z0-9+/=]+$/.test(image)) {
                fail('NATIVE_EDITOR_IMAGE_INVALID');
            }
        }
        return copy(scene);
    }

    function acquireTabLease(tab) {
        if (!navigator.locks?.request) return Promise.resolve(null);
        return new Promise((resolve) => {
            navigator.locks
                .request(DRAFT_OWNER_LOCK + tab, { ifAvailable: true }, (lock) => {
                    if (!lock) {
                        resolve(null);
                        return;
                    }
                    return new Promise((release) => resolve({ tab, release }));
                })
                .catch(() => resolve(null));
        });
    }

    function ensureTabLease() {
        if (tabLeaseReady) return tabLeaseReady;
        tabLeaseReady = (async () => {
            try {
                let tab = sessionStorage.getItem(DRAFT_TAB_ID) || crypto.randomUUID();
                tabLease = await acquireTabLease(tab);
                if (!tabLease && navigator.locks?.request) {
                    tab = crypto.randomUUID();
                    tabLease = await acquireTabLease(tab);
                }
                if (tabLease) sessionStorage.setItem(DRAFT_TAB_ID, tab);
            } catch {
                tabLease?.release();
                tabLease = null;
            }
        })();
        return tabLeaseReady;
    }

    function unsavedProjectScope(Entry) {
        if (watchedProject !== Entry) {
            watchedProject = Entry;

            for (const name of ['clearProject', 'loadProject']) {
                const original = Entry[name];
                if (typeof original !== 'function') continue;
                Entry[name] = function (...args) {
                    sessionStorage.setItem(
                        UNSAVED_PROJECT_SCOPE,
                        JSON.stringify({
                            page: performance.timeOrigin,
                            token: crypto.randomUUID(),
                            startedUnsaved: false,
                            savedId: null,
                        }),
                    );
                    return original.apply(this, args);
                };
            }
            window.addEventListener('pagehide', () => {
                try {
                    const scope = JSON.parse(sessionStorage.getItem(UNSAVED_PROJECT_SCOPE));
                    if (scope?.startedUnsaved && Entry.projectId) {
                        scope.savedId = Entry.projectId;
                        sessionStorage.setItem(UNSAVED_PROJECT_SCOPE, JSON.stringify(scope));
                    }
                } catch {
                    /* 저장소를 사용할 수 없는 경우 초안 경로에서 처리한다. */
                }
            });
        }
        const navigation = performance.getEntriesByType('navigation')[0]?.type;
        let stored;
        try {
            stored = JSON.parse(sessionStorage.getItem(UNSAVED_PROJECT_SCOPE));
        } catch {
            /* 손상된 범위 기록은 새 범위로 교체한다. */
        }
        const sameSavedProject = Boolean(
            stored?.startedUnsaved && stored.savedId && Entry.projectId && stored.savedId === Entry.projectId,
        );
        if (
            !stored ||
            typeof stored.token !== 'string' ||
            (stored.page !== performance.timeOrigin && navigation !== 'reload' && !sameSavedProject) ||
            (stored.savedId && Entry.projectId && stored.savedId !== Entry.projectId)
        ) {
            stored = {
                page: performance.timeOrigin,
                token: crypto.randomUUID(),
                startedUnsaved: !Entry.projectId,
                savedId: Entry.projectId || null,
            };
        } else if (stored.page !== performance.timeOrigin) {
            stored.page = performance.timeOrigin;
        }
        if (stored.startedUnsaved && Entry.projectId) stored.savedId = Entry.projectId;
        sessionStorage.setItem(UNSAVED_PROJECT_SCOPE, JSON.stringify(stored));
        return stored;
    }

    function draftKey(found, modeTab) {
        if (!modeTab) return null;
        try {
            let tab = sessionStorage.getItem(DRAFT_TAB_ID);
            if (!tab) {
                tab = crypto.randomUUID();
                sessionStorage.setItem(DRAFT_TAB_ID, tab);
            }
            const scoped = unsavedProjectScope(found.Entry);

            const saved = Boolean(found.Entry.projectId) && !scoped.startedUnsaved;
            const scope = saved ? found.Entry.projectId : scoped.token;
            return (
                (saved ? DRAFT_PREFIX : UNSAVED_DRAFT_PREFIX) +
                JSON.stringify([
                    tab,
                    scope,
                    found.Entry.scene?.selectedScene?.id || '',
                    found.objectId,
                    found.pictureId,
                ])
            );
        } catch {
            return null;
        }
    }

    function draftDatabase() {
        if (!draftDatabasePromise) {
            const opening = new Promise((resolve, reject) => {
                const request = indexedDB.open(DRAFT_DATABASE, 1);
                request.onupgradeneeded = () => request.result.createObjectStore('drafts');
                request.onerror = () => reject(request.error);
                request.onblocked = () => reject(new Error('NATIVE_EDITOR_DRAFT_DATABASE_BLOCKED'));
                request.onsuccess = () => {
                    const database = request.result;
                    if (draftDatabasePromise !== opening) {
                        database.close();
                        return;
                    }
                    database.onversionchange = () => {
                        database.close();
                        if (draftDatabasePromise === opening) draftDatabasePromise = null;
                    };
                    resolve(database);
                };
            });
            draftDatabasePromise = opening;

            opening.catch(() => {
                if (draftDatabasePromise === opening) draftDatabasePromise = null;
            });
        }
        return draftDatabasePromise;
    }

    async function draftTransaction(mode, operation) {
        const database = await draftDatabase();
        return new Promise((resolve, reject) => {
            const transaction = database.transaction('drafts', mode);
            const request = operation(transaction.objectStore('drafts'));
            transaction.oncomplete = () => resolve(request.result);
            transaction.onerror = () => reject(transaction.error);
            transaction.onabort = () => reject(transaction.error);
        });
    }

    // 그림판을 닫거나 전환하기 전에 편집 중인 초안을 복구할 수 있도록 한다.
    const durableDraft = (key) => draftTransaction('readonly', (store) => store.get(key));
    const durableDraftKeys = () => draftTransaction('readonly', (store) => store.getAllKeys());
    const putDurableDraft = (key, value) => draftTransaction('readwrite', (store) => store.put(value, key));

    function authoredValues(s) {
        const values = new Map();
        for (const list of s.Entry.variableContainer?.lists_ || []) {
            if (list.object_ !== s.objectId) continue;
            try {
                const marker = JSON.parse(list.getValue());
                if (marker.schema === 'entryroot.authored-data/1' && typeof marker.record === 'string') {
                    values.set(
                        marker.record,
                        list.getArray().map((item) => String(item.data)),
                    );
                }
            } catch {
                /* 다른 목록의 값은 이 기록에 관계없다. */
            }
        }
        return values;
    }

    async function sceneDigest(scene) {
        const bytes = new TextEncoder().encode(JSON.stringify(scene));
        const digest = await crypto.subtle.digest('SHA-256', bytes);
        return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('');
    }

    async function setAsideDraft(s, key, raw) {
        const label = s.modeTab?.descriptor?.label || '추가';
        const accepted = await s.Entry.modal.confirm(
            `이 그림에 저장하지 않은 이전 ${label} 편집이 있지만 지금 그림과 맞지 않아 열 수 없습니다. 이전 편집은 지우지 않고 따로 보관한 뒤 현재 작품 기준으로 열까요? 취소하면 기존 모양 편집 화면으로 돌아갑니다.`,
        );
        if (!accepted) fail('NATIVE_EDITOR_DRAFT_CONFLICT');
        try {
            await putDurableDraft(
                ARCHIVED_DRAFT_PREFIX + JSON.stringify([key, new Date().toISOString()]),
                raw,
            );
        } catch {
            fail('NATIVE_EDITOR_DRAFT_STORAGE_UNAVAILABLE');
        }
        try {
            sessionStorage.removeItem(key);
            localStorage.removeItem(key);
            await draftTransaction('readwrite', (store) => store.delete(key));
        } catch {
            fail('NATIVE_EDITOR_DRAFT_STORAGE_UNAVAILABLE');
        }
        return null;
    }

    async function storedDraft(s) {
        if (!s.draftKey) return null;
        let raw = null;
        let rawKey = s.draftKey;
        try {
            let storageError = null;
            const readDurable = async (key) => {
                try {
                    return await durableDraft(key);
                } catch (error) {
                    storageError = error;
                    return null;
                }
            };
            raw = sessionStorage.getItem(s.draftKey);
            let crossScopeRecovery = false;
            if (!raw) raw = (await readDurable(s.draftKey)) || localStorage.getItem(s.draftKey);
            if (!raw && tabLease) {
                const prefix = s.draftKey.startsWith(UNSAVED_DRAFT_PREFIX)
                    ? UNSAVED_DRAFT_PREFIX
                    : DRAFT_PREFIX;
                const context = JSON.parse(s.draftKey.slice(prefix.length));
                let durableKeys = [];
                try {
                    durableKeys = await durableDraftKeys();
                } catch (error) {
                    storageError = error;
                }
                let candidates = [...new Set([...durableKeys, ...Object.keys(localStorage)])].filter(
                    (key) => {
                        if (!key.startsWith(prefix)) return false;
                        try {
                            const parts = JSON.parse(key.slice(prefix.length));
                            return (
                                Array.isArray(parts) &&
                                parts.length === 5 &&
                                parts[0] !== context[0] &&
                                JSON.stringify(parts.slice(1)) === JSON.stringify(context.slice(1))
                            );
                        } catch {
                            return false;
                        }
                    },
                );
                if (!candidates.length && prefix === UNSAVED_DRAFT_PREFIX) {
                    const authored = authoredValues(s);
                    const possible = [];
                    for (const key of new Set([...durableKeys, ...Object.keys(localStorage)])) {
                        if (!key.startsWith(prefix)) continue;
                        let parts;
                        try {
                            parts = JSON.parse(key.slice(prefix.length));
                        } catch {
                            continue;
                        }
                        if (
                            !Array.isArray(parts) ||
                            parts.length !== 5 ||
                            parts[0] === context[0] ||
                            parts[1] === context[1] ||
                            JSON.stringify(parts.slice(2)) !== JSON.stringify(context.slice(2))
                        ) {
                            continue;
                        }
                        const candidate = (await readDurable(key)) || localStorage.getItem(key);
                        if (!candidate) continue;
                        let record;
                        try {
                            record = JSON.parse(candidate);
                        } catch {
                            continue;
                        }
                        const receipt = record?.receipt;
                        if (
                            record.schema !== 'entryroot.native-painter.draft/1' ||
                            record.reference !== s.referenceType ||
                            (record.modeTab?.id || null) !== (s.modeTab?.descriptor.id || null) ||
                            record.scene?.width !== s.scene.width ||
                            record.scene?.height !== s.scene.height ||
                            receipt?.dirtyAfterSave !== true ||
                            typeof receipt.record !== 'string' ||
                            JSON.stringify(authored.get(receipt.record) ?? null) !==
                                JSON.stringify(receipt.after)
                        )
                            continue;
                        possible.push({ key, candidate });
                    }
                    if (possible.length > 1) fail('NATIVE_EDITOR_DRAFT_AMBIGUOUS');
                    if (
                        possible.length === 1 &&
                        (await s.Entry.modal.confirm(
                            '현재 작품과 저장된 콜라이더 기록이 같은 이전 미저장 편집이 있습니다. 이 작품에 복원할까요?',
                        ))
                    ) {
                        raw = possible[0].candidate;
                        rawKey = possible[0].key;
                        crossScopeRecovery = true;
                    }
                }
                if (candidates.length > 1) fail('NATIVE_EDITOR_DRAFT_AMBIGUOUS');
                if (!raw && candidates.length === 1) {
                    const oldTab = JSON.parse(candidates[0].slice(prefix.length))[0];
                    const oldLease = await acquireTabLease(oldTab);
                    if (oldLease) {
                        raw = (await readDurable(candidates[0])) || localStorage.getItem(candidates[0]);
                        if (raw) {
                            sessionStorage.setItem(DRAFT_TAB_ID, oldTab);
                            tabLease.release();
                            tabLease = oldLease;
                            s.draftKey = candidates[0];
                            rawKey = candidates[0];
                        } else oldLease.release();
                    }
                }
            }
            if (!raw) {
                if (storageError) fail('NATIVE_EDITOR_DRAFT_STORAGE_UNAVAILABLE');
                return null;
            }
            const record = JSON.parse(raw);
            const sameMode = (before, now) =>
                before &&
                now &&
                (before.id && now.id
                    ? before.id === now.id
                    : before.label === now.label &&
                      before.icon === now.icon &&
                      before.iconPath === now.iconPath);
            if (
                record.schema !== 'entryroot.native-painter.draft/1' ||
                record.reference !== s.referenceType ||
                !sameMode(record.modeTab, s.modeTab?.descriptor)
            ) {
                fail('NATIVE_EDITOR_DRAFT_CONTEXT_CHANGED');
            }
            validateScene(record.scene);
            const receipt = record.receipt;
            if (receipt) {
                if (
                    typeof receipt.record !== 'string' ||
                    !Array.isArray(receipt.after) ||
                    (receipt.before !== null && !Array.isArray(receipt.before)) ||
                    typeof receipt.page !== 'string' ||
                    typeof receipt.dirtyAfterSave !== 'boolean' ||
                    !/^[0-9a-f]{64}$/.test(receipt.sceneDigest || '')
                ) {
                    fail('NATIVE_EDITOR_DRAFT_RECEIPT_INVALID');
                }
                const current = authoredValues(s).get(receipt.record) ?? null;
                const same = (left, right) => JSON.stringify(left) === JSON.stringify(right);
                const sameScene = (await sceneDigest(record.scene)) === receipt.sceneDigest;
                let recoveredConflict = false;
                if (same(current, receipt.after)) {
                    if (!receipt.dirtyAfterSave && sameScene) {
                        s.restoredCommitted = true;
                    }
                } else if (!same(current, receipt.before)) {
                    if (
                        !receipt.dirtyAfterSave &&
                        sameScene &&
                        (receipt.page === pageRunId || current?.length > 1)
                    )
                        return null;

                    const restore = await s.Entry.modal.confirm(
                        '현재 작품의 콜라이더 기록과 이전 임시 편집이 다릅니다. 이전 콜라이더 편집을 복원할까요? 취소하면 임시 편집을 보존하고 기존 모양 편집 화면으로 돌아갑니다.',
                    );
                    if (!restore) fail('NATIVE_EDITOR_DRAFT_CONFLICT');
                    recoveredConflict = true;
                }
                if (!recoveredConflict) {
                    s.receipt = receipt;
                    s.receiptScene = receipt.dirtyAfterSave ? null : copy(record.scene);
                }
            }
            if (record.scene.width !== s.scene.width || record.scene.height !== s.scene.height) {
                if (s.restoredCommitted) return null;
                fail('NATIVE_EDITOR_DRAFT_CONTEXT_CHANGED');
            }
            if (crossScopeRecovery) {
                sessionStorage.setItem(s.draftKey, raw);
                s.draftWrite = putDurableDraft(s.draftKey, raw);
                await s.draftWrite;
            }
            return record.scene;
        } catch (error) {
            if (error?.message === 'NATIVE_EDITOR_DRAFT_CONFLICT') throw error;
            if (error?.message === 'NATIVE_EDITOR_DRAFT_STORAGE_UNAVAILABLE') throw error;

            if (typeof raw === 'string' && rawKey && error?.message !== 'NATIVE_EDITOR_DRAFT_AMBIGUOUS') {
                return setAsideDraft(s, rawKey, raw);
            }
            fail('NATIVE_EDITOR_DRAFT_INVALID');
        }
    }

    function draftStoreFailed(s, notify) {
        if (s.draftStorageError) return;
        s.draftStorageError = true;
        notify({ type: 'draft-store-failed', code: 'NATIVE_EDITOR_DRAFT_STORAGE_UNAVAILABLE' });

        void s.Entry.modal.alert(
            '콜라이더 편집 기록을 안전하게 보관하지 못했습니다. 페이지를 닫기 전에 콜라이더를 저장하세요.',
        );
    }

    function storeDraft(s, scene, notify) {
        if (!s.draftKey) {
            if (s.modeTab) draftStoreFailed(s, notify);
            return false;
        }
        try {
            if (s.receipt && s.receiptScene && JSON.stringify(scene) !== JSON.stringify(s.receiptScene)) {
                s.receipt.dirtyAfterSave = true;
            }
            const value = JSON.stringify({
                schema: 'entryroot.native-painter.draft/1',
                reference: s.referenceType,
                modeTab: s.modeTab?.descriptor,
                scene,
                receipt: s.receipt || null,
            });

            sessionStorage.setItem(s.draftKey, value);
            s.draftWrite = (s.draftWrite || Promise.resolve())
                .then(() => putDurableDraft(s.draftKey, value))
                .then(
                    () => {
                        s.draftStorageError = false;
                        return true;
                    },
                    () => {
                        draftStoreFailed(s, notify);
                        return false;
                    },
                );
            return true;
        } catch {
            draftStoreFailed(s, notify);
            return false;
        }
    }

    function clearStoredDraft(s, notify) {
        if (!s.draftKey) return true;
        try {
            sessionStorage.removeItem(s.draftKey);
            localStorage.removeItem(s.draftKey);
            s.draftWrite = (s.draftWrite || Promise.resolve()).then(() =>
                draftTransaction('readwrite', (store) => store.delete(s.draftKey)),
            );
            return true;
        } catch {
            draftStoreFailed(s, notify);
            return false;
        }
    }

    function discardUnsaved(s, notify) {
        s.documentDirty = false;
        if (s.receipt && s.receiptScene) {
            s.receipt.dirtyAfterSave = false;
            return storeDraft(s, s.receiptScene, notify);
        }
        return clearStoredDraft(s, notify);
    }

    function create(notify) {
        let session = null;
        let standbyTab = null;
        let opening = null;

        function removeStandbyTab() {
            if (!standbyTab) return;
            releaseModeTabLayout(standbyTab);
            standbyTab.button.removeEventListener('click', standbyTab.onClick, true);
            standbyTab.button.remove();

            standbyTab = null;
        }

        function releaseModeTabLayout(tab) {
            cancelAnimationFrame(tab.layoutFrame);
            tab.modeObserver?.disconnect();
            tab.sizeObserver?.disconnect();
            tab.visibilityObserver?.disconnect();
            window.removeEventListener('resize', tab.scheduleLayout);
            window.removeEventListener('scroll', tab.scheduleLayout, true);
            restoreNativeModeButtons(tab);
        }

        function nativeModeButtons(space) {
            return [...(space?.children || [])].filter(
                (node) =>
                    node.tagName === 'BUTTON' && !node.hasAttribute('data-entryroot-native-painter-tab'),
            );
        }

        function modeClass(value, position) {
            return [value.replace(/\b(?:left|right)\b/g, '').trim(), position].filter(Boolean).join(' ');
        }

        function nativeModeClasses(buttons, mode) {
            const signatures = buttons.map((button) => modeClass(button.className, ''));
            const unique = buttons.filter(
                (button, index) => signatures.filter((value) => value === signatures[index]).length === 1,
            );
            const selected =
                unique.length === 1
                    ? unique[0]
                    : buttons.length === 2 && mode === 'BITMAP'
                      ? buttons[0]
                      : buttons.length === 2 && mode === 'VECTOR'
                        ? buttons[1]
                        : null;
            const inactive = buttons.find(
                (button) =>
                    button !== selected &&
                    (buttons.length === 2 ||
                        signatures.filter((value) => value === modeClass(button.className, '')).length > 1),
            );
            if (!selected || !inactive) fail('NATIVE_EDITOR_TAB_ANCHOR_CHANGED');
            return {
                selected: modeClass(selected.className, 'right'),
                inactive: modeClass(inactive.className, 'right'),
                selectedButton: selected,
            };
        }

        function restoreNativeModeButtons(tab) {
            for (const [button, className] of tab.nativeClasses || []) {
                if (button.isConnected) button.className = className;
            }
            tab.nativeClasses?.clear();
            for (const [icon, fill] of tab.nativeIcons || []) {
                if (icon.isConnected && icon.style.fill === 'currentcolor') icon.style.fill = fill;
            }
            tab.nativeIcons?.clear();
            if (tab.lastNative?.isConnected) {
                tab.lastNative.style.borderTopRightRadius = tab.lastNativeRadius?.top || '';
                tab.lastNative.style.borderBottomRightRadius = tab.lastNativeRadius?.bottom || '';
            }
            tab.lastNative = null;
            tab.lastNativeRadius = null;
        }

        function validateModeTab(tab) {
            if (tab == null) return null;
            if (
                !tab ||
                typeof tab !== 'object' ||
                Array.isArray(tab) ||
                Object.keys(tab).some((key) => !['id', 'label', 'icon', 'iconPath'].includes(key)) ||
                (tab.id !== undefined &&
                    (typeof tab.id !== 'string' || !/^[a-zA-Z0-9._/-]{1,160}$/.test(tab.id))) ||
                typeof tab.label !== 'string' ||
                !tab.label.trim() ||
                tab.label.length > 40 ||
                (tab.icon !== undefined && tab.iconPath !== undefined) ||
                (tab.icon !== undefined &&
                    (typeof tab.icon !== 'string' ||
                        tab.icon.length > 131072 ||
                        !/^data:image\/png;base64,[A-Za-z0-9+/=]+$/.test(tab.icon))) ||
                (tab.iconPath !== undefined &&
                    (typeof tab.iconPath !== 'string' ||
                        tab.iconPath.length > 2048 ||
                        !/^[MmLlHhVvCcSsQqTtAaZz0-9.,+\-\s]+$/.test(tab.iconPath)))
            ) {
                fail('NATIVE_EDITOR_TAB_INVALID');
            }
            return {
                id: tab.id || null,
                label: tab.label.trim(),
                icon: tab.icon || null,
                iconPath: tab.iconPath || null,
            };
        }

        function enterVectorMode(s) {
            if (s.ep.mode === 'VECTOR') return;
            if (typeof s.ep.setPaperJSON !== 'function') fail('NATIVE_EDITOR_MODE_SWITCH_UNAVAILABLE');
            s.painter.isImport = true;
            s.ep.setPaperJSON(s.layer.exportJSON() + 'GraphicsMode.VECTOR');
            if (s.ep.mode !== 'VECTOR') fail('NATIVE_EDITOR_MODE_SWITCH_FAILED');
            s.vectorSwitched = true;
        }

        function leaveVectorMode(s) {
            if (!s.vectorSwitched) return;
            s.vectorSwitched = false;
            s.layer.removeChildren();
            s.painter.isImport = true;
            s.ep.setPaperJSON(s.nativeJSON);

            s.layer.removeChildren();
        }

        function validStyleColor(value) {
            if (typeof value === 'string') return /^#[0-9a-f]{6}$/i.test(value);
            return (
                Array.isArray(value) &&
                (value.length === 3 || value.length === 4) &&
                value.every((n) => typeof n === 'number' && Number.isFinite(n) && n >= 0 && n <= 1)
            );
        }

        function validPaletteStyle(style) {
            const keys =
                style && typeof style === 'object' && !Array.isArray(style) ? Object.keys(style) : [];
            return (
                keys.length > 0 &&
                keys.every((key) => ['fillColor', 'strokeColor', 'strokeWidth'].includes(key)) &&
                (style.fillColor === undefined || validStyleColor(style.fillColor)) &&
                (style.strokeColor === undefined || validStyleColor(style.strokeColor)) &&
                (style.strokeWidth === undefined ||
                    (typeof style.strokeWidth === 'number' &&
                        Number.isFinite(style.strokeWidth) &&
                        style.strokeWidth >= 0 &&
                        style.strokeWidth <= 64))
            );
        }

        function validateToolPalette(palette) {
            if (palette == null) return null;
            if (
                !palette ||
                typeof palette !== 'object' ||
                Array.isArray(palette) ||
                Object.keys(palette).some(
                    (key) => !['visible', 'activate', 'hiddenOptions', 'style'].includes(key),
                ) ||
                (palette.style !== undefined && !validPaletteStyle(palette.style)) ||
                !Array.isArray(palette.visible) ||
                !palette.visible.length ||
                palette.visible.length > 16 ||
                palette.visible.some(
                    (label) => typeof label !== 'string' || !label.trim() || label.length > 40,
                ) ||
                new Set(palette.visible).size !== palette.visible.length ||
                typeof palette.activate !== 'string' ||
                !palette.visible.includes(palette.activate) ||
                (palette.hiddenOptions !== undefined &&
                    (!Array.isArray(palette.hiddenOptions) ||
                        palette.hiddenOptions.length > 16 ||
                        palette.hiddenOptions.some(
                            (label) => typeof label !== 'string' || !label.trim() || label.length > 40,
                        ) ||
                        new Set(palette.hiddenOptions).size !== palette.hiddenOptions.length))
            ) {
                fail('NATIVE_EDITOR_TOOL_PALETTE_INVALID');
            }
            return copy(palette);
        }

        function applyToolPalette(s, palette, root = s.root) {
            if (!palette) return;
            const tools = [...root.querySelectorAll('.side_area > .ToolButtonWrapper')];
            const labels = tools.map((tool) => tool.textContent.trim());
            if (
                !tools.length ||
                new Set(labels).size !== labels.length ||
                palette.visible.some((label) => !labels.includes(label))
            ) {
                fail('NATIVE_EDITOR_TOOLBAR_CHANGED');
            }

            tools[labels.indexOf(palette.activate)].click();
            const currentTools = [...root.querySelectorAll('.side_area > .ToolButtonWrapper')];
            if (
                currentTools.length !== tools.length ||
                currentTools.some((tool, index) => tool.textContent.trim() !== labels[index])
            ) {
                fail('NATIVE_EDITOR_TOOLBAR_CHANGED');
            }
            const options = [...root.querySelectorAll('.bottom_area .OptionCompWrapper')];
            const hiddenOptions = palette.hiddenOptions || [];
            const matchingOptions = options.filter((option) =>
                hiddenOptions.includes(option.querySelector('.label')?.textContent.trim()),
            );
            if (
                hiddenOptions.some(
                    (label) =>
                        !matchingOptions.some(
                            (option) => option.querySelector('.label')?.textContent.trim() === label,
                        ),
                )
            ) {
                fail('NATIVE_EDITOR_OPTIONS_CHANGED');
            }
            s.toolStyles = currentTools.map((tool) => ({
                tool,
                display: tool.style.getPropertyValue('display'),
                priority: tool.style.getPropertyPriority('display'),
                inert: tool.inert,
                ariaHidden: tool.getAttribute('aria-hidden'),
            }));
            s.optionStyles = matchingOptions.map((option) => ({
                option,
                display: option.style.getPropertyValue('display'),
                priority: option.style.getPropertyPriority('display'),
                inert: option.inert,
                ariaHidden: option.getAttribute('aria-hidden'),
            }));
            for (const tool of currentTools) {
                if (palette.visible.includes(tool.textContent.trim())) continue;
                tool.style.setProperty('display', 'none', 'important');
                tool.inert = true;
                tool.setAttribute('aria-hidden', 'true');
            }
            for (const option of matchingOptions) {
                option.style.setProperty('display', 'none', 'important');
                option.inert = true;
                option.setAttribute('aria-hidden', 'true');
            }
        }

        function setSurfaceTools(s, tools, active, notify) {
            if (
                !Array.isArray(tools) ||
                tools.length < 1 ||
                tools.length > 8 ||
                tools.some(
                    (tool) =>
                        !tool ||
                        typeof tool !== 'object' ||
                        Object.keys(tool).some((key) => !['id', 'label'].includes(key)) ||
                        !/^[a-z][a-z0-9-]{0,31}$/.test(tool.id) ||
                        typeof tool.label !== 'string' ||
                        !tool.label.trim() ||
                        tool.label.length > 20,
                ) ||
                new Set(tools.map((tool) => tool.id)).size !== tools.length ||
                !tools.some((tool) => tool.id === active)
            )
                fail('NATIVE_EDITOR_TOOLS_INVALID');
            const side = s.root.querySelector('.side_area');
            const template = side?.querySelector('.ToolButtonWrapper');
            if (!template) fail('NATIVE_EDITOR_TOOLBAR_CHANGED');
            s.surfaceTools?.forEach((button) => button.remove());
            s.surfaceTools = tools.map((tool) => {
                const button = template.cloneNode(false);
                button.dataset.entryrootSurfaceTool = tool.id;
                button.setAttribute('role', 'button');
                button.setAttribute('tabindex', '0');
                button.setAttribute('aria-label', tool.label);
                button.title = tool.label;
                const symbol = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
                symbol.setAttribute('width', '40');
                symbol.setAttribute('height', '40');
                symbol.setAttribute('viewBox', '0 0 40 40');
                symbol.setAttribute('aria-hidden', 'true');
                const line = document.createElementNS('http://www.w3.org/2000/svg', 'path');
                line.setAttribute(
                    'd',
                    'M12 28L27 12M12 28m-4 0a4 4 0 1 0 8 0a4 4 0 1 0-8 0M27 12m-4 0a4 4 0 1 0 8 0a4 4 0 1 0-8 0',
                );
                line.setAttribute('fill', 'none');
                line.setAttribute('stroke', '#4f80ff');
                line.setAttribute('stroke-width', '2');
                symbol.append(line);
                button.append(symbol, document.createElement('br'), tool.label);
                button.addEventListener('click', (event) => {
                    event.stopPropagation();
                    s.activeSurfaceTool = tool.id;
                    for (const item of s.surfaceTools)
                        item.setAttribute('aria-pressed', String(item === button));
                    notify({ type: 'tool', id: tool.id });
                });
                button.addEventListener('keydown', (event) => {
                    if (event.key === 'Enter' || event.key === ' ') {
                        event.preventDefault();
                        button.click();
                    }
                });
                side.append(button);
                return button;
            });
            s.activeSurfaceTool = active;
            for (const item of s.surfaceTools)
                item.setAttribute('aria-pressed', String(item.dataset.entryrootSurfaceTool === active));
            return { count: s.surfaceTools.length };
        }

        function showSurfacePreview(s, image) {
            if (image === null) {
                s.previewGeneration = (s.previewGeneration || 0) + 1;
                s.surfacePreview?.remove();
                s.surfacePreview = null;
                if (s.reference) s.reference.visible = true;
                s.ep.paper.view.update();
                return { ok: true };
            }
            if (
                typeof image !== 'string' ||
                image.length > 6 * 1024 * 1024 ||
                !/^data:image\/png;base64,[A-Za-z0-9+/=]+$/.test(image)
            ) {
                fail('NATIVE_EDITOR_PREVIEW_INVALID');
            }
            const generation = (s.previewGeneration = (s.previewGeneration || 0) + 1);
            const raster = new s.ep.paper.Raster({ source: image, insert: false });
            raster.onLoad = () => {
                if (session !== s || generation !== s.previewGeneration || !current(s)) {
                    raster.remove();
                    return;
                }
                raster.size = new s.ep.paper.Size(s.scene.width, s.scene.height);
                raster.position = origin(s).add([s.scene.width / 2, s.scene.height / 2]);
                raster.locked = true;
                raster.insertAbove(s.layer);
                s.surfacePreview?.remove();
                s.surfacePreview = raster;
                if (s.reference) s.reference.visible = false;
                s.ep.paper.view.update();
            };
            raster.onError = () => raster.remove();
            return { ok: true };
        }

        function attachModeTab(s, tab, active = true) {
            const space = s.root.querySelector('.CommonPanel .modeSpace');
            const buttons = nativeModeButtons(space);
            if (buttons.length < 2 || buttons.some((node) => !node.querySelector('.label'))) {
                fail('NATIVE_EDITOR_TAB_ANCHOR_CHANGED');
            }
            const last = buttons.at(-1);
            const mode = (s.nativeEp || s.ep).mode;
            const classes =
                active && s.modeSelectedClass && s.modeInactiveClass
                    ? {
                          selected: s.modeSelectedClass,
                          inactive: s.modeInactiveClass,
                          selectedButton: s.originNativeButton,
                      }
                    : nativeModeClasses(buttons, mode);
            if (!classes.selected || !classes.inactive) fail('NATIVE_EDITOR_TAB_ANCHOR_CHANGED');

            const button = document.createElement('button');
            button.type = 'button';
            button.className = active ? s.modeSelectedClass || classes.selected : classes.inactive;
            const labelTemplate = last.querySelector('.label');
            const label = document.createElement(labelTemplate.tagName.toLowerCase());
            label.className = labelTemplate.className;
            label.textContent = tab.label;
            button.dataset.entryrootNativePainterTab = 'true';
            button.dataset.entryrootNativePainterState = active ? 'active' : 'standby';
            if (tab.id) button.dataset.entryrootEditorMode = tab.id;
            if (tab.icon) {
                const image = document.createElement('img');
                image.alt = '';
                image.src = tab.icon;
                image.width = 18;
                image.height = 18;
                button.appendChild(image);
            } else if (tab.iconPath) {
                const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
                svg.setAttribute('width', '18');
                svg.setAttribute('height', '18');
                svg.setAttribute('viewBox', '0 0 18 18');
                svg.setAttribute('aria-hidden', 'true');
                const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
                path.setAttribute('d', tab.iconPath);
                path.setAttribute('fill', 'none');
                path.setAttribute('stroke', 'currentColor');
                path.setAttribute('stroke-width', '1.7');
                path.setAttribute('stroke-linecap', 'round');
                svg.appendChild(path);
                button.appendChild(svg);
            }
            button.appendChild(label);
            space.appendChild(button);
            const modeTab = {
                root: s.root,
                space,
                button,
                descriptor: tab,
                inactiveClass: classes.inactive,
                selectedClass: s.modeSelectedClass || classes.selected,
                originNativeButton: classes.selectedButton,
                nativeClasses: new Map(),
                nativeIcons: new Map(),
            };
            modeTab.scheduleLayout = () => {
                if (modeTab.layoutFrame) return;
                modeTab.layoutFrame = requestAnimationFrame(() => {
                    modeTab.layoutFrame = 0;
                    layoutModeTab(modeTab);
                });
            };
            modeTab.modeObserver = new MutationObserver(modeTab.scheduleLayout);
            modeTab.modeObserver.observe(s.root, {
                childList: true,
                subtree: true,
                attributes: true,
                attributeFilter: ['class', 'style', 'hidden'],
            });
            modeTab.sizeObserver = new ResizeObserver(modeTab.scheduleLayout);
            modeTab.sizeObserver.observe(s.root);
            modeTab.visibilityObserver = new IntersectionObserver(modeTab.scheduleLayout);
            modeTab.visibilityObserver.observe(s.root);
            window.addEventListener('resize', modeTab.scheduleLayout);
            window.addEventListener('scroll', modeTab.scheduleLayout, true);
            if (active) {
                modeTab.onActiveClick = (event) => {
                    event.preventDefault();
                    event.stopImmediatePropagation();
                    notify({ type: 'mode-tab-selected' });
                };
                button.addEventListener('click', modeTab.onActiveClick, true);
            }
            s.modeTab = modeTab;
            layoutModeTab(modeTab);
        }

        function layoutModeTab(tab) {
            const space = tab.root.querySelector('.CommonPanel .modeSpace');
            const buttons = nativeModeButtons(space);
            if (buttons.length < 2 || !tab.root.getClientRects().length) {
                tab.button.style.display = 'none';
                return;
            }
            if (tab.space !== space) {
                restoreNativeModeButtons(tab);
                tab.space = space;
            }
            if (tab.button.parentElement !== space || tab.button !== space.lastElementChild) {
                space.appendChild(tab.button);
            }
            const active = tab.button.dataset.entryrootNativePainterState === 'active';
            if (active) {
                const inactiveBase = modeClass(tab.inactiveClass, '');
                for (const native of buttons) {
                    if (!tab.nativeClasses.has(native)) {
                        tab.nativeClasses.set(native, native.className);
                    }
                    const original = tab.nativeClasses.get(native);
                    const position = /\bleft\b/.test(original)
                        ? 'left'
                        : /\bright\b/.test(original)
                          ? 'right'
                          : '';
                    const inactive = modeClass(inactiveBase, position);
                    if (native.className !== inactive) native.className = inactive;

                    const icon = native.querySelector('svg');
                    if (icon && icon.style.fill !== 'currentcolor') {
                        tab.nativeIcons.set(icon, icon.style.fill);
                        icon.style.fill = 'currentcolor';
                    }
                }
            } else if (tab.nativeClasses.size) {
                restoreNativeModeButtons(tab);
            }
            const last = buttons.at(-1);
            if (tab.lastNative !== last) {
                if (tab.lastNative?.isConnected) {
                    tab.lastNative.style.borderTopRightRadius = tab.lastNativeRadius?.top || '';
                    tab.lastNative.style.borderBottomRightRadius = tab.lastNativeRadius?.bottom || '';
                }
                tab.lastNative = last;
                tab.lastNativeRadius = {
                    top: last.style.borderTopRightRadius,
                    bottom: last.style.borderBottomRightRadius,
                };
            }
            if (last.style.borderTopRightRadius !== '0px') last.style.borderTopRightRadius = '0px';
            if (last.style.borderBottomRightRadius !== '0px') last.style.borderBottomRightRadius = '0px';
            tab.button.style.display = '';
            if (session?.modeTab === tab) layoutSurfaceActions(session);
        }

        const GUIDE_COLOR = '#ff7a1a';
        const ENTRY_FONT = 'NanumGothic, HelveticaNeue, AppleSDGothicNeo-Regular, sans-serif';
        const COLLIDER_MARK =
            '<path fill="#FFF" stroke="#4F80FF" d="M12.5 12.5h11v11h-11z"></path>' +
            '<path stroke="#4F80FF" stroke-linecap="round" d="M15.5 15.5l5 5M20.5 15.5l-5 5"></path>';
        const ACTION_ICONS = {
            scope:
                '<path fill="#FFF" stroke="#4F80FF" stroke-dasharray="2,1,2,1" stroke-width="0.5" d="M6 1h14v14H6z"></path>' +
                '<path fill="#FFB500" stroke="#4F80FF" stroke-dasharray="2,1,2,1" stroke-width="0.5" d="M1 5h14v14H1z"></path>',
            import:
                '<path fill="#FFF" stroke="#4F80FF" d="M1.5 2.5h17v14h-17z"></path>' +
                '<path fill="#FFB500" d="M3 15l4.5-6 3 3.5 2-2L17 15zM12.5 5.5a1.5 1.5 0 1 1 0 3 1.5 1.5 0 0 1 0-3z"></path>',
        };
        function actionButton(section, name, run) {
            const item = section.cloneNode(true);
            const button = item.querySelector('button');
            item.dataset.entryrootSurfaceAction = name;
            button.type = 'button';
            button.removeAttribute('disabled');
            button.querySelector('.icon').innerHTML =
                '<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24">' +
                `<g fill="none" fill-rule="nonzero">${ACTION_ICONS[name]}${COLLIDER_MARK}</g></svg>`;
            const label = button.querySelector('.label');
            label.style.whiteSpace = 'nowrap';
            button.addEventListener('click', (event) => {
                event.preventDefault();
                event.stopPropagation();
                run();
            });
            return { item, button, label };
        }
        function labelAction({ item, button, label }, value) {
            const display = value ? '' : 'none';
            if (item.style.display !== display) item.style.display = display;
            if (!value || (label.textContent === value && button.style.width)) return;
            label.textContent = value;

            const before = parseFloat(button.style.width) || 0;
            button.style.width = item.style.width = label.style.width = '';
            const width = Math.max(before, button.offsetWidth, label.scrollWidth + 12);
            button.style.width = `${width}px`;
            item.style.width = `${width + 1}px`;
            button.querySelector('.icon').style.width = label.style.width = '100%';
        }
        function layoutSurfaceActions(s) {
            if (!s.modeTab || (!s.importLabel && !s.guideCaption && !s.scopeLabel)) {
                s.actionsUi?.status.remove();
                s.actionsUi?.group.remove();
                s.actionsUi = null;
                return;
            }
            const anchor = [...s.root.querySelectorAll('.top_area button.BaseCommonBtn')].find(
                (item) => item.getClientRects().length && !item.closest('[data-entryroot-surface-action]'),
            );
            if (!anchor?.parentElement?.parentElement) return;
            const wrapper = anchor.parentElement;
            const native = s.root.querySelector(
                '.top_area .ControlPanel .btn_group:not([data-entryroot-surface-actions])',
            );
            const section = native?.querySelector('.section');
            if (!section?.querySelector('button .icon') || !section.querySelector('button .label')) return;
            if (!s.actionsUi) {
                const status = wrapper.cloneNode(false);
                status.dataset.entryrootSurfaceAction = 'status';
                status.style.cssText =
                    'position:absolute;right:16px;bottom:8px;align-items:center;margin:0;padding:0;';
                const text = document.createElement('span');
                text.style.cssText =
                    `display:inline-flex;align-items:center;height:18px;font-family:${ENTRY_FONT};` +
                    'font-size:12px;color:#2c313d;white-space:nowrap;';
                status.append(text);
                const group = native.cloneNode(false);
                group.dataset.entryrootSurfaceActions = 'true';
                group.style.cssText = 'flex:none;order:-1;width:auto;white-space:nowrap;';
                const scope = actionButton(section, 'scope', () => changeScope(s));
                scope.button.title = '누르면 바뀝니다';
                const picture = actionButton(section, 'import', () => importPicture(s));
                group.append(scope.item, picture.item);
                s.actionsUi = { status, text, group, scope, picture };
            }
            const ui = s.actionsUi;
            if (ui.group.parentElement !== native.parentElement) native.parentElement.append(ui.group);

            const caption = s.guideCaption || '';
            if (ui.text.textContent !== caption) ui.text.textContent = caption;
            const display = caption ? 'flex' : 'none';
            if (ui.status.style.display !== display) ui.status.style.display = display;
            labelAction(ui.scope, s.scopeLabel);
            labelAction(ui.picture, s.importLabel);

            const bottom = s.root.querySelector('.bottom_area');
            if (bottom && ui.status.parentElement !== bottom) bottom.append(ui.status);
        }

        function changeScope(s) {
            if (session !== s || !current(s)) return;
            if (s.documentDirty) {
                s.Entry.toast?.alert?.(
                    globalThis.Lang?.Msgs?.warn || '경고',
                    '그린 모양을 먼저 저장해 주세요.',
                );
                return;
            }
            s.surfaceAction = 'scope';
            s.saveGesture = true;
            s.save.call(s.painter, false);
        }

        function showGuide(s, json, caption) {
            if (
                json !== null &&
                (typeof json !== 'string' || new TextEncoder().encode(json).length > MAX_BYTES)
            ) {
                fail('NATIVE_EDITOR_GUIDE_INVALID');
            }
            if (typeof caption !== 'string' || caption.length > 80) fail('NATIVE_EDITOR_GUIDE_INVALID');
            s.guide?.remove();
            s.guide = null;
            if (json !== null) {
                const imported = new s.ep.paper.Layer({ insert: false });
                imported.importJSON(json);
                if (s.scene.matrix) imported.transform(new s.ep.paper.Matrix(s.scene.matrix));
                imported.translate(origin(s));
                const guide = new s.ep.paper.Group({ insert: false });
                guide.addChildren(imported.removeChildren());
                for (const item of guide.getItems({ recursive: true })) {
                    item.fillColor = null;
                    item.strokeColor = GUIDE_COLOR;
                    item.strokeWidth = 2;
                    item.dashArray = [8, 6];
                    item.selected = false;
                    item.locked = true;
                }
                guide.locked = true;
                guide.insertAbove(s.layer);
                s.guide = guide;
            }
            s.guideCaption = caption;
            layoutSurfaceActions(s);
            s.ep.paper.view.update();
            return { ok: true };
        }

        function commitLayerEdit(s) {
            applyPaletteStyle(s);
            const before = copy(s.scene);
            const after = picture(s);
            if (!storeDraft(s, after, notify)) {
                paint(s, before);
                return false;
            }
            const ticket = String(++s.serial);
            s.tickets.set(ticket, record(s, before, after, 0));
            s.scene = after;
            s.editRevision += 1;
            s.documentDirty = true;
            s.painter.file.modified = true;
            notify({ type: 'change', ticket, scene: after });
            return true;
        }

        function importPicture(s) {
            if (session !== s || !current(s) || !s.deferredHistory || !s.originalContent?.children.length)
                return;
            const clones = s.originalContent.children.map((item) => {
                const clone = item.clone({ insert: false });
                for (const part of [clone, ...(clone.getItems?.({ recursive: true }) ?? [])]) {
                    part.locked = false;
                    part.selected = false;
                }
                return clone;
            });
            s.layer.addChildren(clones);
            commitLayerEdit(s);
            s.ep.paper.view.update();
        }

        function offerModeTab(found, tab) {
            if (!tab) fail('NATIVE_EDITOR_TAB_INVALID');
            if (session && current(session)) {
                if (session.modeTab?.button.parentElement !== session.modeTab?.space) {
                    session.modeTab?.button.remove();
                    attachModeTab(session, tab);
                } else layoutModeTab(session.modeTab);
                return { active: true };
            }
            if (
                standbyTab &&
                standbyTab.space.isConnected &&
                standbyTab.space ===
                    document.getElementById('entryPainter')?.querySelector('.CommonPanel .modeSpace') &&
                standbyTab.button.parentElement === standbyTab.space &&
                standbyTab.objectId === found.objectId &&
                standbyTab.pictureId === found.pictureId &&
                (standbyTab.descriptor.id || null) === (tab.id || null) &&
                standbyTab.descriptor.label === tab.label &&
                standbyTab.descriptor.icon === (tab.icon || null) &&
                standbyTab.descriptor.iconPath === (tab.iconPath || null)
            ) {
                layoutModeTab(standbyTab);
                return { active: false };
            }
            removeStandbyTab();
            const offered = { root: document.getElementById('entryPainter'), ep: found.ep };
            attachModeTab(offered, tab, false);
            standbyTab = offered.modeTab;
            standbyTab.objectId = found.objectId;
            standbyTab.pictureId = found.pictureId;
            standbyTab.onClick = (event) => selectStandbyTab(event, standbyTab);
            standbyTab.button.addEventListener('click', standbyTab.onClick, true);
            return { active: false };
        }

        function selectStandbyTab(event, tab) {
            event.stopImmediatePropagation();
            let found;
            try {
                found = identify();
            } catch (error) {
                if (error.message !== 'NATIVE_EDITOR_NOT_READY') throw error;
                if (tab.readyPending) return;
                tab.readyPending = true;
                void offerWhenReady(
                    tab.descriptor,
                    {
                        objectId: tab.objectId,
                        pictureId: tab.pictureId,
                    },
                    true,
                )
                    .then(() => {
                        tab.readyPending = false;
                        if (standbyTab === tab && tab.button.isConnected) {
                            selectStandbyTab({ stopImmediatePropagation() {} }, tab);
                        }
                    })
                    .catch((error) => {
                        tab.readyPending = false;
                        document.documentElement.dataset.entryrootNativePainterTabFailure =
                            error?.message || 'NATIVE_EDITOR_NOT_READY';
                    });
                return;
            }
            if (tab.savePending) return;
            const select = () => {
                const selected = identify();
                tab.objectId = selected.objectId;
                tab.pictureId = selected.pictureId;
                tab.ep = selected.ep;
                tab.originMode = selected.ep.mode;
                tab.originModified = selected.painter.file.modified;
                notify({ type: 'mode-tab-selected' });
            };
            if (!found.painter.file.modified) return select();

            tab.savePending = true;
            found.Entry.modal
                .confirm(globalThis.Lang.Menus.save_modified_shape)
                .then((accepted) => {
                    if (!accepted || !tab.space.isConnected) return;
                    const beforeSave = identify();
                    if (
                        beforeSave.ep !== found.ep ||
                        beforeSave.objectId !== found.objectId ||
                        beforeSave.pictureId !== found.pictureId
                    )
                        return;
                    const picture = found.Entry.container.selectedObject.selectedPicture;
                    const version = (value) =>
                        JSON.stringify([
                            value?.filename || null,
                            value?.fileurl || null,
                            value?.dimension?.width || null,
                            value?.dimension?.height || null,
                        ]);
                    const previousVersion = version(picture);
                    found.painter.fileSave(false);

                    return new Promise((resolve, reject) => {
                        const deadline = performance.now() + 10000;
                        const waitForPicture = () => {
                            if (!tab.space.isConnected) return resolve();
                            let selected;
                            try {
                                selected = identify();
                            } catch {
                                return resolve();
                            }
                            if (
                                selected.ep !== found.ep ||
                                selected.objectId !== found.objectId ||
                                selected.pictureId !== found.pictureId
                            )
                                return resolve();
                            const updated = found.Entry.container.selectedObject.selectedPicture;
                            if (!found.painter.file.modified && version(updated) !== previousVersion) {
                                select();
                                return resolve();
                            }
                            if (performance.now() >= deadline) {
                                return reject(new Error('NATIVE_PICTURE_SAVE_NOT_APPLIED'));
                            }
                            requestAnimationFrame(waitForPicture);
                        };
                        requestAnimationFrame(waitForPicture);
                    });
                })
                .catch((error) =>
                    notify({ type: 'save-blocked', code: error?.message || 'NATIVE_BITMAP_SAVE_FAILED' }),
                )
                .finally(() => {
                    tab.savePending = false;
                });
        }

        function identifyTab() {
            const Entry = globalThis.Entry;
            const painter = Entry?.playground?.painter;
            const ep = painter?.entryPaint;
            const object = Entry?.container?.selectedObject || Entry?.playground?.object;
            if (!ep || !object?.selectedPicture) fail('NATIVE_EDITOR_NOT_READY');
            return { Entry, painter, ep, objectId: object.id, pictureId: object.selectedPicture.id };
        }

        function identify() {
            const found = identifyTab();
            const { ep } = found;
            if (!ep.project || !ep.paper) fail('NATIVE_EDITOR_NOT_READY');
            const candidates = ep.project
                .getItems({ class: ep.paper.Layer })
                .filter(
                    (layer) =>
                        layer.parent?.className === 'Layer' &&
                        layer.parent.children.some((sibling) => sibling.className === 'Shape'),
                );
            if (candidates.length !== 1) fail('NATIVE_EDITOR_STRUCTURE_CHANGED');
            return { ...found, layer: candidates[0] };
        }

        function offerWhenReady(tab, context, requireProject = false) {
            const deadline = Date.now() + 9000;
            return new Promise((resolve, reject) => {
                const attempt = () => {
                    const object =
                        globalThis.Entry?.container?.selectedObject || globalThis.Entry?.playground?.object;
                    if (
                        object &&
                        (object.id !== context?.objectId ||
                            (object.selectedPicture && object.selectedPicture.id !== context?.pictureId))
                    ) {
                        reject(new Error('NATIVE_EDITOR_CONTEXT_CHANGED'));
                        return;
                    }
                    try {
                        const found = requireProject ? identify() : identifyTab();
                        if (found.objectId !== context?.objectId || found.pictureId !== context?.pictureId) {
                            fail('NATIVE_EDITOR_CONTEXT_CHANGED');
                        }
                        resolve(offerModeTab(found, tab));
                    } catch (error) {
                        if (error.message === 'NATIVE_EDITOR_NOT_READY' && Date.now() < deadline)
                            setTimeout(attempt, 50);
                        else reject(error);
                    }
                };
                setTimeout(attempt, 50);
            });
        }

        function current(s) {
            if (s.Entry.container?.selectedObject !== s.Entry.playground?.object) return false;
            const value = identify();
            return (
                value.ep === (s.nativeEp || s.ep) &&
                value.objectId === s.objectId &&
                value.pictureId === s.pictureId &&
                (!s.modeTab || draftKey(value, s.modeTab.descriptor) === s.draftKey)
            );
        }

        async function setupEntryPaintIndependent(s) {
            const create = globalThis.__entryrootCreateColliderEntryPaint;
            if (typeof create !== 'function') fail('COLLIDER_ENTRYPAINT_MODULE_MISSING');
            const realm = await create(s.root);
            try {
                const ep = realm.instance;
                const layers = ep.project
                    .getItems({ class: ep.paper.Layer })
                    .filter(
                        (layer) =>
                            layer.parent?.className === 'Layer' &&
                            layer.parent.children.some((sibling) => sibling.className === 'Shape'),
                    );
                if (layers.length !== 1 || ep.mode !== 'VECTOR') {
                    fail('COLLIDER_ENTRYPAINT_STRUCTURE_CHANGED');
                }
                s.editorRealm = realm;
                s.independent = true;
                s.ep = ep;
                s.layer = layers[0];

                s.layer.removeChildren();
                s.nativeCenter = layers[0].parent.children
                    .find((item) => item.className === 'Shape')
                    .bounds.center.clone();
                s.undo = ep.undo.bind(ep);
                s.redo = ep.redo.bind(ep);
            } catch (error) {
                realm.close();
                throw error;
            }
        }

        async function showNativeReference(s) {
            if (s.referenceType !== 'current-picture' || !s.independent) return;
            const picture = s.Entry.container.selectedObject.selectedPicture;
            const stablePicture = !s.painter.file.modified && Boolean(picture?.filename || picture?.fileurl);
            const version = stablePicture
                ? JSON.stringify([
                      s.Entry.scene?.selectedScene?.id || '',
                      s.objectId,
                      s.pictureId,
                      picture.filename || null,
                      picture.fileurl || null,
                      picture.dimension?.width || null,
                      picture.dimension?.height || null,
                      s.nativeEp.mode,
                  ])
                : null;

            const canvas = s.editorRealm.frame.contentDocument.createElement('canvas');
            canvas.width = s.scene.width;
            canvas.height = s.scene.height;
            const image = new s.editorRealm.frame.contentWindow.Image();
            const loaded = new Promise((resolve, reject) => {
                image.onload = resolve;
                image.onerror = () => reject(new Error('NATIVE_EDITOR_REFERENCE_LOAD_FAILED'));
            });

            const pixels =
                version && nativeReferenceCache?.version === version
                    ? nativeReferenceCache.pixels
                    : s.nativeEp.getDataURL();
            image.src = pixels;
            await loaded;
            if (!current(s)) fail('NATIVE_EDITOR_CONTEXT_CHANGED');
            if (version) nativeReferenceCache = { version, pixels };
            canvas.getContext('2d').drawImage(image, 0, 0, canvas.width, canvas.height);

            s.reference = new s.ep.paper.Raster({ canvas, insert: false });
            s.reference.position = s.nativeCenter;
            s.reference.locked = true;
            s.reference.insertBelow(s.layer);
            s.ep.paper.view.update();
        }

        function origin(s, scene = s.scene) {
            const center = s.independent
                ? s.nativeCenter
                : s.layer.parent.children.find((item) => item.className === 'Shape').bounds.center;
            return new s.ep.paper.Point(center.x - scene.width / 2, center.y - scene.height / 2);
        }

        function uniteCrossing(s, layer) {
            const shapes = layer.children.slice();
            if (
                shapes.length < 2 ||
                shapes.some((item) => item.className !== 'Path' || !item.closed || item.segments.length < 2)
            )
                return;
            const group = shapes.map((shape, index) => index);
            const root = (index) => (group[index] === index ? index : (group[index] = root(group[index])));
            const crossing = shapes.map(() => new Set());
            for (let left = 0; left < shapes.length; left += 1) {
                for (let right = left + 1; right < shapes.length; right += 1) {
                    if (!shapes[left].intersects(shapes[right])) continue;
                    crossing[left].add(right);
                    crossing[right].add(left);
                    group[root(right)] = root(left);
                }
            }
            const groups = new Map();
            shapes.forEach((shape, index) => {
                if (!crossing[index].size) return;
                if (!groups.has(root(index))) groups.set(root(index), []);
                groups.get(root(index)).push(index);
            });

            const depthOf = (index) =>
                shapes.filter(
                    (other, at) =>
                        at !== index &&
                        !crossing[index].has(at) &&
                        other.contains(shapes[index].firstSegment.point),
                ).length;
            for (const members of groups.values()) {
                const depth = new Map(members.map((index) => [index, depthOf(index)]));
                const base = Math.min(...depth.values());
                const order = members.slice().sort((a, b) => depth.get(a) - depth.get(b) || a - b);
                let region = null;
                for (const index of order) {
                    if ((depth.get(index) - base) % 2 === 0) {
                        region = region
                            ? region.unite(shapes[index], { insert: false })
                            : shapes[index].clone({ insert: false });
                    } else if (region) region = region.subtract(shapes[index], { insert: false });
                }
                const parts = !region
                    ? []
                    : region.className === 'CompoundPath'
                      ? region.children.slice()
                      : [region];
                const paths = [];
                for (const part of parts) {
                    if (Math.abs(part.area) < 0.5) continue;
                    const path = new s.ep.paper.Path({
                        segments: part.segments.map((segment) => segment.clone()),
                        closed: true,
                        insert: false,
                    });

                    for (let step = 0; path.segments.length < 3 && step < 2; step += 1)
                        path.curves[0]?.divideAtTime(0.5);
                    if (path.segments.length < 3) continue;
                    path.style = shapes[order[0]].style;
                    paths.push(path);
                }
                layer.insertChildren(shapes[Math.min(...members)].index, paths);
                for (const index of members) shapes[index].remove();
            }
        }

        function traceOutline(paper, items, limits) {
            const group = new paper.Group({ insert: false });
            group.addChildren(items);
            const bounds = group.strokeBounds;
            if (!(bounds.width > 0) || !(bounds.height > 0)) return null;
            const side = Math.max(bounds.width, bounds.height);
            const traceAt = (resolution) => {
                const raster = group.rasterize({ resolution, insert: false });
                try {
                    const canvas = raster.canvas;
                    const w = canvas.width,
                        h = canvas.height;
                    if (!w || !h) return [];
                    const alpha = canvas.getContext('2d').getImageData(0, 0, w, h).data;
                    const W = w + 2,
                        H = h + 2;
                    const inside = new Uint8Array(W * H);
                    for (let y = 0; y < h; y += 1) {
                        for (let x = 0; x < w; x += 1)
                            inside[(y + 1) * W + x + 1] = alpha[(y * w + x) * 4 + 3] >= 128 ? 1 : 0;
                    }

                    const table = {
                        1: ['LB'],
                        2: ['BR'],
                        3: ['LR'],
                        4: ['TR'],
                        5: ['TR', 'LB'],
                        6: ['TB'],
                        7: ['TL'],
                        8: ['TL'],
                        9: ['TB'],
                        10: ['TL', 'BR'],
                        11: ['TR'],
                        12: ['LR'],
                        13: ['RB'],
                        14: ['LB'],
                    };
                    const nodes = new Map();
                    const link = (p, q) => {
                        for (const [a, b] of [
                            [p, q],
                            [q, p],
                        ]) {
                            const key = a[1] * (2 * W + 2) + a[0];
                            if (!nodes.has(key)) nodes.set(key, { point: a, next: [] });
                            nodes.get(key).next.push(b[1] * (2 * W + 2) + b[0]);
                        }
                    };
                    for (let j = 0; j < H - 1; j += 1) {
                        for (let i = 0; i < W - 1; i += 1) {
                            const code =
                                inside[j * W + i] * 8 +
                                inside[j * W + i + 1] * 4 +
                                inside[(j + 1) * W + i + 1] * 2 +
                                inside[(j + 1) * W + i];
                            if (!table[code]) continue;
                            const mid = {
                                T: [2 * i + 1, 2 * j],
                                R: [2 * i + 2, 2 * j + 1],
                                B: [2 * i + 1, 2 * j + 2],
                                L: [2 * i, 2 * j + 1],
                            };
                            for (const pair of table[code]) link(mid[pair[0]], mid[pair[1]]);
                        }
                    }

                    const scale = w / raster.bounds.width;
                    const place = ([x2, y2]) => [
                        raster.bounds.x + (x2 / 2 - 0.5) / scale,
                        raster.bounds.y + (y2 / 2 - 0.5) / scale,
                    ];

                    const turn = (a, b, c) => (b[0] - a[0]) * (c[1] - b[1]) - (b[1] - a[1]) * (c[0] - b[0]);
                    const merge = (loop) => {
                        const out = [];
                        for (const point of loop) {
                            while (
                                out.length >= 2 &&
                                turn(out[out.length - 2], out[out.length - 1], point) === 0
                            )
                                out.pop();
                            out.push(point);
                        }
                        for (let changed = true; changed && out.length > 3;) {
                            changed = false;
                            if (turn(out[out.length - 2], out[out.length - 1], out[0]) === 0) {
                                out.pop();
                                changed = true;
                            } else if (turn(out[out.length - 1], out[0], out[1]) === 0) {
                                out.shift();
                                changed = true;
                            }
                        }
                        return out;
                    };
                    const seen = new Set();
                    const loops = [];
                    for (const [start] of nodes) {
                        if (seen.has(start)) continue;
                        const loop = [];
                        let previous = null;
                        let cursor = start;
                        while (!seen.has(cursor)) {
                            seen.add(cursor);
                            const node = nodes.get(cursor);
                            loop.push(node.point);
                            const next = node.next[0] === previous ? node.next[1] : node.next[0];
                            previous = cursor;
                            cursor = next;
                        }
                        loops.push(merge(loop).map(place));
                    }
                    return loops;
                } finally {
                    raster.remove();
                }
            };
            const area = (points) =>
                points.reduce((sum, a, index) => {
                    const b = points[(index + 1) % points.length];
                    return sum + a[0] * b[1] - b[0] * a[1];
                }, 0) / 2;
            const distance = (p, a, b) => {
                const dx = b[0] - a[0],
                    dy = b[1] - a[1];
                return Math.abs(dx * (a[1] - p[1]) - dy * (a[0] - p[0])) / (Math.hypot(dx, dy) || 1e-12);
            };
            const reduceOpen = (points, tolerance) => {
                const keep = new Uint8Array(points.length);
                keep[0] = keep[points.length - 1] = 1;
                const stack = [[0, points.length - 1]];
                while (stack.length) {
                    const [first, last] = stack.pop();
                    let far = -1,
                        at = -1;
                    for (let index = first + 1; index < last; index += 1) {
                        const d = distance(points[index], points[first], points[last]);
                        if (d > far) {
                            far = d;
                            at = index;
                        }
                    }
                    if (far > tolerance) {
                        keep[at] = 1;
                        stack.push([first, at], [at, last]);
                    }
                }
                return points.filter((point, index) => keep[index]);
            };
            const reduce = (points, tolerance) => {
                let split = 0,
                    far = -1;
                points.forEach((point, index) => {
                    const d = Math.hypot(point[0] - points[0][0], point[1] - points[0][1]);
                    if (d > far) {
                        far = d;
                        split = index;
                    }
                });
                const head = reduceOpen(points.slice(0, split + 1), tolerance);
                const tail = reduceOpen([...points.slice(split), points[0]], tolerance);
                return [...head.slice(0, -1), ...tail.slice(0, -1)];
            };

            const orient = (a, b, c) => (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
            const on = (a, b, c) =>
                Math.abs(orient(a, b, c)) <= 1e-9 &&
                c[0] >= Math.min(a[0], b[0]) - 1e-9 &&
                c[0] <= Math.max(a[0], b[0]) + 1e-9 &&
                c[1] >= Math.min(a[1], b[1]) - 1e-9 &&
                c[1] <= Math.max(a[1], b[1]) + 1e-9;
            const meets = (a, b, c, d) => {
                const d1 = orient(a, b, c),
                    d2 = orient(a, b, d),
                    d3 = orient(c, d, a),
                    d4 = orient(c, d, b);
                return (
                    (((d1 > 1e-9 && d2 < -1e-9) || (d1 < -1e-9 && d2 > 1e-9)) &&
                        ((d3 > 1e-9 && d4 < -1e-9) || (d3 < -1e-9 && d4 > 1e-9))) ||
                    on(a, b, c) ||
                    on(a, b, d) ||
                    on(c, d, a) ||
                    on(c, d, b)
                );
            };
            const boxOf = (points) =>
                points.reduce(
                    (box, [x, y]) => [
                        Math.min(box[0], x),
                        Math.min(box[1], y),
                        Math.max(box[2], x),
                        Math.max(box[3], y),
                    ],
                    [Infinity, Infinity, -Infinity, -Infinity],
                );
            const overlap = (a, b) =>
                a[0] <= b[2] + 1e-9 && b[0] <= a[2] + 1e-9 && a[1] <= b[3] + 1e-9 && b[1] <= a[3] + 1e-9;
            const selfSimple = (points) => {
                for (let left = 0; left < points.length; left += 1) {
                    for (let right = left + 2; right < points.length; right += 1) {
                        if (left === 0 && right === points.length - 1) continue;
                        if (
                            meets(
                                points[left],
                                points[(left + 1) % points.length],
                                points[right],
                                points[(right + 1) % points.length],
                            )
                        )
                            return false;
                    }
                }
                return true;
            };
            const apart = (a, b) =>
                a.every((p, i) =>
                    b.every((q, j) => !meets(p, a[(i + 1) % a.length], q, b[(j + 1) % b.length])),
                );

            const tolerance = Math.min(4, Math.max(1, side / 300));
            let scale = Math.min(4, Math.max(1, 1024 / side));
            for (let pass = 0; pass < 6; pass += 1, scale /= 2) {
                const traced = traceAt(72 * scale)
                    .filter((points) => points.length >= 3)
                    .map((points) => ({ points, size: Math.abs(area(points)) }));
                const largest = Math.max(0, ...traced.map((item) => item.size));
                const loops = traced
                    .filter(
                        (item) => item.size >= Math.max(2 / (scale * scale), Math.min(largest * 0.002, 16)),
                    )
                    .sort((a, b) => b.size - a.size)
                    .slice(0, limits.maxContours)
                    .map((item) => item.points);
                if (!loops.length) return null;
                const result = loops.slice();
                const boxes = result.map(boxOf);
                for (let index = 0; index < result.length; index += 1) {
                    for (const step of [tolerance, tolerance / 2, tolerance / 4]) {
                        const candidate = reduce(loops[index], step);
                        if (candidate.length < 3 || candidate.length >= result[index].length) continue;
                        const box = boxOf(candidate);
                        if (
                            !selfSimple(candidate) ||
                            result.some(
                                (other, at) =>
                                    at !== index && overlap(box, boxes[at]) && !apart(candidate, other),
                            )
                        )
                            continue;
                        result[index] = candidate;
                        boxes[index] = box;
                        break;
                    }
                }
                if (result.reduce((sum, points) => sum + points.length, 0) <= limits.maxPoints) {
                    return result.map(
                        (points) => new paper.Path({ segments: points, closed: true, insert: false }),
                    );
                }
            }
            return null;
        }

        // 화면에 보이는 편집용 윤곽과 충돌 계산에 쓰는 경로를 분리한다.
        function simplifyForCollision(s, layer) {
            const paper = s.ep.paper;
            const readable = (item) =>
                item.className === 'Path' &&
                item.matrix.isIdentity() &&
                item.closed &&
                item.segments.length >= 3;
            const drawn = new paper.Layer({ insert: false });
            drawn.addChildren(layer.children.filter(readable));
            const foreign = layer.removeChildren();
            for (const item of [
                ...foreign,
                ...foreign.flatMap((entry) => entry.getItems?.({ recursive: true }) ?? []),
            ]) {
                if (item.opacity > 0 && item.opacity < 1) item.opacity = 1;
                if (['Group', 'Layer'].includes(item.className)) continue;
                for (const key of ['fillColor', 'strokeColor']) {
                    const color = item[key];
                    if (!color || !(color.alpha > 0) || color.alpha >= 1) continue;
                    const solid = color.clone();
                    solid.alpha = 1;
                    item[key] = solid;
                }
            }
            const parts = [...foreign];
            if (drawn.children.length) {
                uniteCrossing(s, drawn);
                parts.unshift(
                    new paper.CompoundPath({
                        children: drawn.removeChildren(),
                        fillRule: 'evenodd',
                        fillColor: 'black',
                        insert: false,
                    }),
                );
            }
            const paths = parts.length ? traceOutline(paper, parts, OUTLINE_LIMITS) : null;
            if (!paths) fail('NATIVE_EDITOR_COLLISION_OUTLINE_FAILED');
            layer.addChildren(paths);
        }

        function readJSON(s, mode = null) {
            const layer = s.layer.clone({ insert: false });
            try {
                layer.opacity = 1;
                layer.visible = true;
                layer.translate(origin(s).negate());
                if (s.scene.matrix) layer.transform(new s.ep.paper.Matrix(s.scene.matrix).inverted());

                for (const item of layer.getItems({ recursive: true })) {
                    item.selected = false;
                    for (const key of ['guideItem', 'selected']) delete item.data[key];
                }
                if (mode === 'unite') uniteCrossing(s, layer);
                else if (mode === 'collision') simplifyForCollision(s, layer);
                return layer.exportJSON({ precision: 8 });
            } finally {
                layer.remove();
            }
        }

        function picture(s, mode = null) {
            return { ...copy(s.scene), json: readJSON(s, mode), graphicsMode: s.ep.mode };
        }

        function applyPaletteStyle(s) {
            const style = s.toolPalette?.style;
            if (!style) return;
            const color = (value) =>
                typeof value === 'string' ? new s.ep.paper.Color(value) : new s.ep.paper.Color(...value);
            const fill = style.fillColor === undefined ? null : color(style.fillColor);
            const stroke = style.strokeColor === undefined ? null : color(style.strokeColor);
            for (const item of s.layer.children) {
                if (!['Path', 'CompoundPath'].includes(item.className)) continue;
                if (fill && !item.fillColor?.equals(fill)) item.fillColor = fill.clone();
                if (stroke && !item.strokeColor?.equals(stroke)) item.strokeColor = stroke.clone();
                if (style.strokeWidth !== undefined && item.strokeWidth !== style.strokeWidth) {
                    item.strokeWidth = style.strokeWidth;
                }
            }
        }

        function maskedPreview(s) {
            if (!s.maskImage || !s.scene.mask || !current(s)) return;
            const scene = s.scene;
            const canvas = s.independent
                ? s.editorRealm.frame.contentDocument.createElement('canvas')
                : document.createElement('canvas');
            canvas.width = scene.width;
            canvas.height = scene.height;
            const ctx = canvas.getContext('2d');
            s.layer.opacity = scene.opacity ?? 1;
            const raster = s.layer.rasterize({ resolution: 72, insert: false });
            try {
                const offset = origin(s);
                ctx.drawImage(raster.canvas, raster.bounds.x - offset.x, raster.bounds.y - offset.y);
                ctx.globalCompositeOperation = 'destination-in';
                if (scene.matrix) ctx.transform(...scene.matrix);
                ctx.drawImage(s.maskImage, 0, 0);
            } finally {
                raster.remove();
                s.layer.opacity = 0;
            }
            s.maskPreview?.remove();
            s.maskPreview = new s.ep.paper.Raster({ canvas, insert: false });
            s.maskPreview.position = origin(s).add([scene.width / 2, scene.height / 2]);
            s.maskPreview.locked = true;
            s.maskPreview.insertAbove(s.layer);
            s.ep.paper.view.update();
        }

        function paint(s, scene, deselect = false, preserveContent = false) {
            if (!current(s)) fail('NATIVE_EDITOR_CONTEXT_CHANGED');
            if (deselect) s.ep.getPaperJSON();
            if (!preserveContent) {
                s.layer.removeChildren();
                s.layer.importJSON(scene.json);
                if (scene.matrix) s.layer.transform(new s.ep.paper.Matrix(scene.matrix));
                s.layer.translate(origin(s, scene));
            }
            s.layer.opacity = scene.opacity == null ? 1 : scene.opacity;
            s.layer.visible = scene.visible !== false;
            for (const raster of s.layer.getItems({ class: s.ep.paper.Raster })) {
                raster.smoothing = scene.sampling === 'nearest' ? 'off' : 'medium';
            }
            s.scene = copy(scene);
            s.maskPreview?.remove();
            s.maskPreview = null;
            if (s.maskSource !== scene.mask) {
                s.maskSource = scene.mask;
                s.maskImage = null;
                if (scene.mask) {
                    const image = s.independent ? new s.editorRealm.frame.contentWindow.Image() : new Image();
                    image.onload = () => {
                        if (session === s && s.maskSource === image.src) {
                            s.maskImage = image;
                            maskedPreview(s);
                        }
                    };
                    image.src = scene.mask;
                }
            } else if (scene.mask) maskedPreview(s);
            for (const [key, before] of [
                ['underlay', true],
                ['overlay', false],
            ]) {
                s[key]?.remove();
                s[key] = null;
                if (!scene[key]) continue;
                const raster = new s.ep.paper.Raster({ source: scene[key], insert: false });
                raster.smoothing = scene.sampling === 'nearest' ? 'off' : 'medium';
                raster.locked = true;
                raster.onLoad = () => {
                    raster.size = new s.ep.paper.Size(scene.width, scene.height);
                    raster.position = origin(s, scene).add([scene.width / 2, scene.height / 2]);
                    s.ep.paper.view.update();
                };
                if (before) raster.insertBelow(s.layer);
                else raster.insertAbove(s.layer);
                s[key] = raster;
            }
            s.ep.paper.view.update();
        }

        function record(s, before, after, nativeSteps = 0) {
            if (s.deferredHistory) {
                const command = { before, after, nativeSteps };
                s.localHistory.splice(s.localIndex);
                s.localHistory.push(command);
                s.localIndex += 1;
                return command;
            }
            const command = {
                restore(next, inverse, direction) {
                    if (session !== s || !current(s)) {
                        s.Entry.stateManager.addCommand(
                            s.Entry.STATIC.COMMAND_TYPES.editPicture,
                            command,
                            command.restore,
                            inverse,
                            next,
                            -direction,
                        );
                        return { isPass() {} };
                    }

                    s.ep.getPaperJSON();
                    for (let i = 0; i < Math.abs(direction); i += 1) {
                        if (direction < 0) s.undo();
                        else s.redo();
                    }
                    paint(s, next);
                    s.Entry.stateManager.addCommand(
                        s.Entry.STATIC.COMMAND_TYPES.editPicture,
                        command,
                        command.restore,
                        inverse,
                        next,
                        -direction,
                    );
                    s.editRevision += 1;
                    s.documentDirty = true;
                    s.painter.file.modified = true;
                    storeDraft(s, picture(s), notify);
                    notify({ type: 'restore', scene: picture(s) });
                    return { isPass() {} };
                },
            };
            s.Entry.stateManager.addCommand(
                s.Entry.STATIC.COMMAND_TYPES.editPicture,
                command,
                command.restore,
                before,
                after,
                -nativeSteps,
            );
            return { before, after };
        }

        function restoreLocal(s, undo) {
            const command = undo ? s.localHistory[s.localIndex - 1] : s.localHistory[s.localIndex];
            if (!command) return picture(s);
            const next = undo ? command.before : command.after;

            if (s.modeTab && !storeDraft(s, next, notify)) return picture(s);
            s.suppressSnapshot = true;
            try {
                s.ep.getPaperJSON();
                for (let index = 0; index < command.nativeSteps; index += 1) {
                    if (undo) s.undo();
                    else s.redo();
                }
                paint(s, next);
                s.localIndex += undo ? -1 : 1;
            } finally {
                s.suppressSnapshot = false;
            }
            s.editRevision += 1;
            s.documentDirty = true;
            s.painter.file.modified = true;
            notify({ type: 'restore', scene: picture(s) });
            return picture(s);
        }

        function removeIndependent(s) {
            if (!s.independent) return;
            s.editorRealm?.close();
        }

        function dispose(keepModeTab = false) {
            const s = session;
            if (!s) {
                removeStandbyTab();
                return;
            }
            for (const state of s.toolStyles || []) {
                if (state.display) state.tool.style.setProperty('display', state.display, state.priority);
                else state.tool.style.removeProperty('display');
                state.tool.inert = state.inert;
                if (state.ariaHidden == null) state.tool.removeAttribute('aria-hidden');
                else state.tool.setAttribute('aria-hidden', state.ariaHidden);
            }
            for (const state of s.optionStyles || []) {
                if (state.display) state.option.style.setProperty('display', state.display, state.priority);
                else state.option.style.removeProperty('display');
                state.option.inert = state.inert;
                if (state.ariaHidden == null) state.option.removeAttribute('aria-hidden');
                else state.option.setAttribute('aria-hidden', state.ariaHidden);
            }
            if (s.modeTab) {
                if (keepModeTab && s.modeTab.space.isConnected) {
                    s.modeTab.button.removeEventListener('click', s.modeTab.onActiveClick, true);
                    restoreNativeModeButtons(s.modeTab);
                    s.modeTab.button.className = s.modeTab.inactiveClass;
                    s.modeTab.button.dataset.entryrootNativePainterState = 'standby';
                    s.modeTab.selectedClass = s.modeSelectedClass || s.modeTab.selectedClass;
                    s.modeTab.objectId = s.objectId;
                    s.modeTab.pictureId = s.pictureId;
                    s.modeTab.onClick = (event) => selectStandbyTab(event, s.modeTab);
                    s.modeTab.button.addEventListener('click', s.modeTab.onClick, true);
                    standbyTab = s.modeTab;
                    layoutModeTab(s.modeTab);
                } else {
                    releaseModeTabLayout(s.modeTab);
                    s.modeTab.button.removeEventListener('click', s.modeTab.onActiveClick, true);
                    s.modeTab.button.remove();
                }
            }
            s.ep.removeListener(s.ep.events.SNAPSHOT_SAVED, s.onSnapshot);
            s.root.removeEventListener('click', s.onClick, true);
            document.removeEventListener('click', s.onSaveGesture, true);
            document.removeEventListener('keydown', s.onSaveGesture, true);
            s.root.removeEventListener('pointermove', s.onMove, true);
            s.root.removeEventListener('pointerdown', s.onDown, true);
            s.root.removeEventListener('mousedown', s.onDown, true);
            for (const type of ['pointerdown', 'pointermove', 'pointerup', 'pointercancel']) {
                s.root.removeEventListener(type, s.onSurfacePointer, true);
            }
            s.surfaceTools?.forEach((button) => button.remove());
            document.removeEventListener('click', s.onPictureClick, true);
            document.removeEventListener('click', s.onConfirmClick, true);
            document.removeEventListener('keydown', s.onConfirmKey, true);
            window.removeEventListener('beforeunload', s.onBeforeUnload);
            cancelAnimationFrame(s.maskFrame);
            clearTimeout(s.saveGestureTimer);
            clearTimeout(s.confirmedSaveTimer);
            clearTimeout(s.pictureGestureTimer);
            if (s.painter.fileSave === s.save) s.painter.fileSave = s.originalSave;
            if (s.painter.hide === s.hide) s.painter.hide = s.originalHide;
            if (s.Entry.playground.selectPicture === s.selectPicture)
                s.Entry.playground.selectPicture = s.originalSelect;
            if (s.Entry.container.selectObject === s.selectObject) {
                s.Entry.container.selectObject = s.originalSelectObject;
            }
            if (s.dispatch && s.Entry.dispatchEvent === s.dispatch) {
                s.Entry.dispatchEvent = s.originalDispatch;
            }
            for (const pending of s.saves.values()) {
                clearTimeout(pending.timer);
                pending.resolve(false);
            }
            s.saves.clear();
            s.underlay?.remove();
            s.overlay?.remove();
            s.maskPreview?.remove();
            s.previewGeneration = (s.previewGeneration || 0) + 1;
            s.surfacePreview?.remove();
            s.reference?.remove();
            s.guide?.remove();
            s.guide = null;
            s.actionsUi?.status.remove();
            s.actionsUi?.group.remove();
            s.actionsUi = null;
            if (s.independent) {
                removeIndependent(s);
                if (s.Entry.playground?.painter?.entryPaint === s.nativeEp) {
                    s.painter.file.modified = s.originalModified;
                }
                session = null;
                return;
            }

            const samePicture =
                s.Entry.playground?.painter?.entryPaint === s.ep &&
                s.Entry.playground?.object?.id === s.objectId &&
                s.Entry.playground.object.selectedPicture?.id === s.pictureId;
            let rewindError = null;
            try {
                if (samePicture) {
                    if (s.deferredHistory) {
                        const steps = s.localHistory
                            .slice(0, s.localIndex)
                            .reduce((count, item) => count + item.nativeSteps, s.pendingSteps);
                        try {
                            for (let step = 0; step < steps; step += 1) s.undo();
                        } catch (error) {
                            rewindError = error;
                        }
                    }
                    s.layer.removeChildren();
                    leaveVectorMode(s);
                    s.layer.addChildren(s.originalContent.removeChildren());
                    s.layer.opacity = s.originalOpacity;
                    s.layer.visible = s.originalVisible;
                    s.ep.paper.view.update();
                    s.painter.file.modified = s.originalModified;
                }
            } finally {
                s.originalContent.remove();
                session = null;
            }
            if (rewindError) throw rewindError;
        }

        async function openCore(
            width,
            height,
            deferredHistory = false,
            reference = null,
            modeTab = null,
            toolPalette = null,
        ) {
            let found = identify();

            const requestedMode = modeTab ? standbyTab?.originMode || found.ep.mode : found.ep.mode;
            if (modeTab && found.ep.mode !== requestedMode) {
                notify({ type: 'exit', reason: 'native-mode' });
                fail('NATIVE_EDITOR_MODE_CHANGED');
            }
            await ensureTabLease();
            const afterLease = identify();
            if (
                found.ep !== afterLease.ep ||
                found.objectId !== afterLease.objectId ||
                found.pictureId !== afterLease.pictureId
            )
                fail('NATIVE_EDITOR_CONTEXT_CHANGED');
            if (modeTab && afterLease.ep.mode !== requestedMode) {
                notify({ type: 'exit', reason: 'native-mode' });
                fail('NATIVE_EDITOR_MODE_CHANGED');
            }
            if (modeTab) {
                const dimension = afterLease.Entry.container.selectedObject.selectedPicture.dimension;
                width = Math.round(Number(dimension?.width));
                height = Math.round(Number(dimension?.height));
                if (![width, height].every((n) => Number.isInteger(n) && n > 0 && n <= 8192)) {
                    fail('NATIVE_EDITOR_SIZE_INVALID');
                }
            }
            if (
                session &&
                current(session) &&
                session.deferredHistory &&
                (session.scene.width !== width || session.scene.height !== height)
            ) {
                if (session.documentDirty) fail('NATIVE_EDITOR_SIZE_MISMATCH');
                dispose(true);
            }
            if (session && current(session)) {
                if (session.deferredHistory !== deferredHistory) fail('NATIVE_EDITOR_HISTORY_MISMATCH');
                if (session.referenceType !== reference) fail('NATIVE_EDITOR_REFERENCE_MISMATCH');
                if (JSON.stringify(session.modeTab?.descriptor || null) !== JSON.stringify(modeTab)) {
                    fail('NATIVE_EDITOR_TAB_MISMATCH');
                }
                if (JSON.stringify(session.toolPalette) !== JSON.stringify(toolPalette)) {
                    fail('NATIVE_EDITOR_TOOL_PALETTE_MISMATCH');
                }

                return { ...picture(session), draftDirty: session.documentDirty };
            }
            found = afterLease;
            const modeSelectedClass = standbyTab?.selectedClass || null;
            const modeInactiveClass = standbyTab?.inactiveClass || null;
            const originNativeButton = standbyTab?.originNativeButton || null;
            const originMode = standbyTab?.originMode || found.ep.mode;
            const originModified = standbyTab?.originModified ?? found.painter.file.modified;

            if (!modeTab || session) dispose();
            const s = {
                ...found,
                root: document.getElementById('entryPainter'),
                scene: { key: '', width, height, json: '["Layer",{}]', underlay: null, overlay: null },
                undo: found.ep.undo.bind(found.ep),
                redo: found.ep.redo.bind(found.ep),
                originalSave: found.painter.fileSave,
                originalHide: found.painter.hide,
                originalSelect: found.Entry.playground.selectPicture,
                originalSelectObject: found.Entry.container.selectObject,
                originalDispatch: found.Entry.dispatchEvent,
                originalModified: originModified,
                originMode,
                originalOpacity: found.layer.opacity,
                originalVisible: found.layer.visible,
                modeSelectedClass,
                modeInactiveClass,
                originNativeButton,
                deferredHistory,
                referenceType: reference,
                toolPalette,
                draftKey: draftKey(found, modeTab),
                draftStorageError: false,
                localHistory: [],
                localIndex: 0,
                suppressSnapshot: false,
                documentDirty: false,
                editRevision: 0,
                pendingSteps: 0,
                tickets: new Map(),
                serial: 0,
                saves: new Map(),
                saveSerial: 0,
            };
            const restoreStandby = () => {
                if (!modeTab || standbyTab) return;
                try {
                    const selected = identify();
                    if (
                        selected.ep === found.ep &&
                        selected.objectId === s.objectId &&
                        selected.pictureId === s.pictureId
                    )
                        offerModeTab(selected, modeTab);
                } catch {
                    /* 이미 다른 그림을 연 경우 이전 탭을 만들지 않는다. */
                }
            };
            {
                s.originalContent = new s.ep.paper.Group({ insert: false });
                try {
                    s.nativeJSON = s.ep.getPaperJSON();
                    s.originalContent.addChildren(s.layer.removeChildren());
                    s.scene.json = readJSON(s);
                    if (reference === 'current-picture') {
                        const group = new s.ep.paper.Group({ insert: false });
                        for (const child of s.originalContent.children) {
                            group.addChild(child.clone({ insert: false }));
                        }
                        for (const item of group.getItems({ recursive: true })) {
                            item.selected = false;
                            item.locked = true;
                        }
                        group.locked = true;
                        group.insertBelow(s.layer);
                        s.reference = group;
                    }
                    if (modeTab) enterVectorMode(s);
                } catch (error) {
                    s.reference?.remove();
                    if (s.vectorSwitched) leaveVectorMode(s);
                    s.layer.addChildren(s.originalContent.removeChildren());
                    s.originalContent.remove();
                    throw error;
                }
            }
            s.onSnapshot = () => {
                if (!current(s) || s.suppressSnapshot) return;
                if (!s.independent && s.painter.isImport) {
                    queueMicrotask(() => {
                        if (session === s) notify({ type: 'reload', graphicsMode: s.ep.mode });
                    });
                    return;
                }
                if (!s.independent) s.painter.isImport = true;
                if (s.modeSwitch) {
                    s.pendingSteps += 1;
                    notify({ type: 'mode', graphicsMode: s.ep.mode });
                    return;
                }
                applyPaletteStyle(s);
                const before = copy(s.scene);
                const after = picture(s);

                if (!storeDraft(s, after, notify)) {
                    s.suppressSnapshot = true;
                    try {
                        for (let step = 0; step < s.pendingSteps + 1; step += 1) s.undo();
                        paint(s, before);
                    } finally {
                        s.suppressSnapshot = false;
                        s.pendingSteps = 0;
                    }
                    notify({ type: 'restore', scene: before });
                    return;
                }
                const ticket = String(++s.serial);
                s.tickets.set(ticket, record(s, before, after, s.pendingSteps + 1));
                s.pendingSteps = 0;
                s.scene = after;
                s.editRevision += 1;
                s.documentDirty = true;
                s.painter.file.modified = true;
                notify({ type: 'change', ticket, scene: after });
            };
            s.onClick = (event) => {
                if (s.modeTab && event.target.closest('[data-entryroot-native-painter-tab]')) {
                    event.stopPropagation();
                    notify({ type: 'mode-tab-selected' });
                    return;
                }
                const button = event.target.closest('.CommonPanel .modeSpace > button');
                if (!button || button.hasAttribute('data-entryroot-native-painter-tab')) return;
                const sameNativeMode = button === s.modeTab?.originNativeButton;
                if (s.modeTab) {
                    if (s.documentDirty) {
                        event.preventDefault();
                        event.stopImmediatePropagation();
                        const revision = s.editRevision;

                        const draftReady =
                            s.draftWrite ||
                            (async () => {
                                const raw =
                                    sessionStorage.getItem(s.draftKey) ||
                                    (await durableDraft(s.draftKey)) ||
                                    localStorage.getItem(s.draftKey);
                                if (!raw) return false;
                                await putDurableDraft(s.draftKey, raw);
                                return true;
                            })();
                        void Promise.resolve(draftReady)
                            .then((written) => {
                                if (session !== s || !current(s) || revision !== s.editRevision) return;
                                if (!s.draftKey || s.draftStorageError || written === false) {
                                    notify({
                                        type: 'mode-exit-blocked',
                                        code: 'NATIVE_EDITOR_DRAFT_STORAGE_UNAVAILABLE',
                                    });
                                    return;
                                }
                                dispose(true);
                                notify({ type: 'exit', reason: 'native-mode' });
                                if (!sameNativeMode) button.click();
                            })
                            .catch(() =>
                                notify({
                                    type: 'mode-exit-blocked',
                                    code: 'NATIVE_EDITOR_DRAFT_STORAGE_UNAVAILABLE',
                                }),
                            );
                        return;
                    }
                    if (sameNativeMode) {
                        event.preventDefault();
                        event.stopImmediatePropagation();
                        dispose(true);
                        notify({ type: 'exit', reason: 'native-mode' });
                        return;
                    }
                    dispose(true);
                    notify({ type: 'exit', reason: 'native-mode' });
                    return;
                }
                s.modeSwitch = true;
                requestAnimationFrame(() => {
                    s.modeSwitch = false;
                    notify({ type: 'mode', graphicsMode: s.ep.mode });
                });
            };
            s.onSaveGesture = (event) => {
                if (
                    !event.isTrusted ||
                    (event.type === 'keydown' && !['Enter', ' '].includes(event.key)) ||
                    !event.target.closest?.('[value="SAVE_PICTURE"], [value="SAVE_NEW_PICTURE"]')
                )
                    return;

                s.saveGesture = true;
                clearTimeout(s.saveGestureTimer);
                s.saveGestureTimer = setTimeout(() => {
                    s.saveGesture = false;
                }, 0);
            };
            s.onPictureClick = (event) => {
                if (!event.isTrusted) return;
                const row = event.target.closest('#entryPictureList .entryPlaygroundPictureElement');
                if (!row) return;
                s.pictureGesture = row.id;
                clearTimeout(s.pictureGestureTimer);
                s.pictureGestureTimer = setTimeout(() => {
                    s.pictureGesture = null;
                }, 0);
            };
            s.onConfirmClick = (event) => {
                if (
                    !event.isTrusted ||
                    !s.documentDirty ||
                    !event.target.closest('#EntryModal .entry-modal-button[data-value="ok"]')
                )
                    return;
                s.confirmedSaveGesture = true;
                clearTimeout(s.confirmedSaveTimer);
                s.confirmedSaveTimer = setTimeout(() => {
                    s.confirmedSaveGesture = false;
                }, 0);
                if (s.objectSelectPending) s.confirmedObjectGesture = true;
            };
            s.onConfirmKey = (event) => {
                if (
                    !event.isTrusted ||
                    !s.documentDirty ||
                    !['Enter', ' '].includes(event.key) ||
                    !event.target.closest('#EntryModal .entry-modal-button[data-value="ok"]')
                )
                    return;
                s.confirmedSaveGesture = true;
                clearTimeout(s.confirmedSaveTimer);
                s.confirmedSaveTimer = setTimeout(() => {
                    s.confirmedSaveGesture = false;
                }, 0);
                if (s.objectSelectPending) s.confirmedObjectGesture = true;
            };
            s.onMove = (event) => {
                if (!event.buttons || !s.scene.mask || s.maskFrame) return;
                s.maskFrame = requestAnimationFrame(() => {
                    s.maskFrame = null;
                    maskedPreview(s);
                });
            };
            s.onDown = (event) => {
                if (event.button !== 0 || s.scene.editable !== false || !event.target.closest('.canvas_area'))
                    return;
                event.preventDefault();
                event.stopImmediatePropagation();
                notify({ type: 'not-editable' });
            };
            s.onSurfacePointer = (event) => {
                if (!s.activeSurfaceTool || !current(s)) return;
                const canvas = s.root.querySelector('.canvas_area #paint_canvas');
                if (!canvas || !(event.target === canvas || s.surfacePointerId === event.pointerId)) return;
                if (event.type === 'pointerdown' && event.button !== 0) return;
                const rect = canvas.getBoundingClientRect();
                const size = s.ep.paper.view.viewSize;
                if (!rect.width || !rect.height || !size) return;
                const viewPoint = new s.ep.paper.Point(
                    ((event.clientX - rect.left) * size.width) / rect.width,
                    ((event.clientY - rect.top) * size.height) / rect.height,
                );
                const position = s.ep.paper.view.viewToProject(viewPoint).subtract(origin(s));
                if (event.type === 'pointerdown') {
                    s.surfacePointerId = event.pointerId;
                    try {
                        canvas.setPointerCapture(event.pointerId);
                    } catch {}
                }
                event.preventDefault();
                event.stopImmediatePropagation();
                if (event.type === 'pointermove' && s.surfacePointerId !== event.pointerId) return;
                notify({
                    type: 'pointer',
                    phase: event.type.slice(7),
                    tool: s.activeSurfaceTool,
                    x: position.x,
                    y: position.y,
                });
                if (event.type === 'pointerup' || event.type === 'pointercancel') {
                    s.surfacePointerId = null;
                }
            };
            s.onBeforeUnload = (event) => {
                if (session !== s || !s.documentDirty) return;
                event.preventDefault();
                event.returnValue = '';
            };
            s.save = function (isForce) {
                if (!current(s)) {
                    notify({ type: 'save-blocked', code: 'NATIVE_EDITOR_CONTEXT_CHANGED' });
                    return false;
                }

                applyPaletteStyle(s);
                const ticket = String(++s.saveSerial);
                const pending = new Promise((resolve) => {
                    const timer = setTimeout(() => {
                        if (session !== s || !s.saves.has(ticket)) return;
                        s.saves.delete(ticket);
                        resolve(false);
                        notify({ type: 'save-blocked', code: 'NATIVE_EDITOR_SAVE_TIMEOUT', ticket });
                    }, SAVE_ACK_TIMEOUT_MS);
                    s.saves.set(ticket, {
                        resolve,
                        timer,
                        revision: s.editRevision,
                        authoredBefore: authoredValues(s),
                    });
                });

                savesInFlight += 1;
                if (savesInFlight === 1) window.dispatchEvent(new Event(SAVE_PROGRESS_SHOW));
                pending.then(() => {
                    savesInFlight -= 1;
                    if (savesInFlight === 0) window.dispatchEvent(new Event(SAVE_PROGRESS_HIDE));
                });
                const userInitiated =
                    s.saveGesture === true ||
                    s.confirmedPictureGesture === true ||
                    s.confirmedObjectGesture === true ||
                    s.confirmedSaveGesture === true;
                s.saveGesture = false;
                s.confirmedSaveGesture = false;
                s.saves.get(ticket).userInitiated = userInitiated;
                const action = s.surfaceAction;
                s.surfaceAction = null;
                notify({
                    type: 'save',
                    ticket,
                    mode: this.file.mode === 'new' ? 'copy' : 'update',
                    userInitiated,
                    ...(action ? { action } : {}),
                });
                return pending;
            };
            s.hide = function () {
                if (session !== s || !current(s)) return s.originalHide.call(this);
                if (!s.documentDirty) {
                    dispose(true);
                    notify({ type: 'exit', reason: 'view-switch' });
                    return s.originalHide.call(this);
                }

                s.Entry.windowResized.detach(this.realign);
                if (s.hidePending) return;
                s.hidePending = true;
                s.Entry.modal
                    .confirm(globalThis.Lang.Menus.save_modified_shape)
                    .then(async (result) => {
                        if (session !== s) return;
                        if (!result) {
                            if (s.Entry.playground.viewMode_ === 'picture') return;
                            discardUnsaved(s, notify);
                            dispose(true);
                            notify({ type: 'exit', reason: 'view-switch' });
                            if (s.originalModified) s.originalHide.call(s.painter);
                            return;
                        }
                        const saved = await s.save.call(s.painter, true);
                        if (!saved || session !== s) return;
                        if (s.Entry.playground.viewMode_ !== 'picture') {
                            dispose(true);
                            notify({ type: 'exit', reason: 'view-switch' });
                            if (s.originalModified) s.originalHide.call(s.painter);
                        }
                    })
                    .catch(() => {
                        if (session === s)
                            notify({ type: 'save-blocked', code: 'NATIVE_EDITOR_VIEW_SAVE_FAILED' });
                    })
                    .finally(() => {
                        s.hidePending = false;
                    });
            };
            s.selectPicture = function (picture, removed) {
                if (!current(s) || removed || picture?.id === s.pictureId) {
                    return s.originalSelect.call(this, picture, removed);
                }
                if (!s.documentDirty) {
                    dispose();
                    return s.originalSelect.call(this, picture, removed);
                }
                if (s.selectPending) return;
                s.selectPending = true;
                const pictureGesture = s.pictureGesture === picture?.id;

                s.Entry.modal
                    .confirm(globalThis.Lang.Menus.save_modified_shape)
                    .then(async (result) => {
                        if (session !== s || !current(s)) return;

                        if (!result) {
                            discardUnsaved(s, notify);
                            dispose();
                            return s.originalSelect.call(this, picture, removed);
                        }
                        let pending;
                        s.confirmedPictureGesture = pictureGesture;
                        try {
                            pending = s.save.call(s.painter, true);
                        } finally {
                            s.confirmedPictureGesture = false;
                        }
                        if (!(await pending)) return;
                        dispose();
                        s.originalSelect.call(this, picture, removed);
                    })
                    .finally(() => {
                        s.selectPending = false;
                    });
            };
            s.selectObject = function (objectId, changeScene) {
                if (session !== s || !current(s) || !objectId || objectId === s.objectId) {
                    return s.originalSelectObject.call(this, objectId, changeScene);
                }
                if (s.objectSelectPending) return;
                const proceed = () => {
                    if (session !== s || !current(s)) return;
                    dispose();
                    const result = s.originalSelectObject.call(this, objectId, changeScene);
                    notify({ type: 'exit', reason: 'object-switch' });
                    return result;
                };
                if (!s.documentDirty) return proceed();

                s.objectSelectPending = true;
                s.Entry.modal
                    .confirm(globalThis.Lang.Menus.save_modified_shape)
                    .then(async (result) => {
                        if (session !== s || !current(s)) return;

                        if (!result) {
                            discardUnsaved(s, notify);
                            return proceed();
                        }
                        const saved = await s.save.call(s.painter, true);
                        if (!saved) return;
                        proceed();
                    })
                    .catch(() => {
                        if (session === s)
                            notify({ type: 'save-blocked', code: 'NATIVE_EDITOR_SWITCH_FAILED' });
                    })
                    .finally(() => {
                        s.objectSelectPending = false;
                        s.confirmedObjectGesture = false;
                    });
            };
            s.ep.prependListener(s.ep.events.SNAPSHOT_SAVED, s.onSnapshot);
            s.root.addEventListener('click', s.onClick, true);
            document.addEventListener('click', s.onSaveGesture, true);
            document.addEventListener('keydown', s.onSaveGesture, true);
            s.root.addEventListener('pointermove', s.onMove, true);
            s.root.addEventListener('pointerdown', s.onDown, true);
            s.root.addEventListener('mousedown', s.onDown, true);
            for (const type of ['pointerdown', 'pointermove', 'pointerup', 'pointercancel']) {
                s.root.addEventListener(type, s.onSurfacePointer, true);
            }
            document.addEventListener('click', s.onPictureClick, true);
            document.addEventListener('click', s.onConfirmClick, true);
            document.addEventListener('keydown', s.onConfirmKey, true);
            window.addEventListener('beforeunload', s.onBeforeUnload);
            s.painter.fileSave = s.save;
            s.painter.hide = s.hide;
            s.Entry.playground.selectPicture = s.selectPicture;
            s.Entry.container.selectObject = s.selectObject;
            if (s.deferredHistory) {
                s.dispatch = function (type, ...args) {
                    if (
                        session === s &&
                        (type === 'undo' || type === 'redo') &&
                        s.root.getClientRects().length &&
                        current(s) &&
                        (document.activeElement === document.body || s.root.contains(document.activeElement))
                    ) {
                        return restoreLocal(s, type === 'undo');
                    }
                    return s.originalDispatch.call(this, type, ...args);
                };
                s.Entry.dispatchEvent = s.dispatch;
            }
            session = s;
            try {
                if (modeTab) {
                    removeStandbyTab();
                    attachModeTab(s, modeTab);
                }
                applyToolPalette(s, toolPalette, s.independent ? s.editorRealm.appRoot : s.root);
                const draft = await storedDraft(s);
                if (session !== s || !current(s)) fail('NATIVE_EDITOR_CONTEXT_CHANGED');
                if (draft) {
                    paint(s, draft);
                    s.documentDirty = !s.restoredCommitted;
                    s.painter.file.modified = s.restoredCommitted ? s.originalModified : true;
                    s.editorRealm?.reveal();
                }
            } catch (error) {
                dispose(Boolean(modeTab));
                restoreStandby();

                if (error?.message === 'NATIVE_EDITOR_DRAFT_CONFLICT' && modeTab) {
                    notify({ type: 'exit', reason: 'native-mode' });
                }
                throw error;
            }
            return { ...picture(s), draftDirty: s.documentDirty };
        }

        async function open(
            width,
            height,
            deferredHistory = false,
            reference = null,
            modeTab = null,
            toolPalette = null,
        ) {
            return openCore(width, height, deferredHistory, reference, modeTab, toolPalette);
        }

        return Object.freeze({
            dispose,
            hasUnsavedDraft() {
                return Boolean(session?.documentDirty);
            },
            request(data, context) {
                if (!data || typeof data.operation !== 'string') fail('NATIVE_EDITOR_REQUEST_INVALID');
                let found;
                try {
                    found = data.operation === 'offer-tab' ? identifyTab() : identify();
                } catch (error) {
                    if (data.operation === 'offer-tab' && error.message === 'NATIVE_EDITOR_NOT_READY') {
                        return offerWhenReady(validateModeTab(data.modeTab), context);
                    }
                    throw error;
                }
                if (context?.objectId !== found.objectId || context?.pictureId !== found.pictureId) {
                    fail('NATIVE_EDITOR_CONTEXT_CHANGED');
                }
                if (data.operation === 'offer-tab') {
                    return offerModeTab(found, validateModeTab(data.modeTab));
                }
                if (data.operation === 'open') {
                    if (![data.width, data.height].every((n) => Number.isInteger(n) && n > 0 && n <= 8192)) {
                        fail('NATIVE_EDITOR_SIZE_INVALID');
                    }
                    if (data.history !== undefined && data.history !== 'deferred') {
                        fail('NATIVE_EDITOR_HISTORY_INVALID');
                    }
                    if (data.reference !== undefined && data.reference !== 'current-picture') {
                        fail('NATIVE_EDITOR_REFERENCE_INVALID');
                    }
                    const modeTab = validateModeTab(data.modeTab);
                    const toolPalette = validateToolPalette(data.toolPalette);
                    const prior = opening || Promise.resolve();
                    const pending = prior.then(() => {
                        const selected = identify();
                        if (
                            selected.objectId !== context.objectId ||
                            selected.pictureId !== context.pictureId
                        ) {
                            fail('NATIVE_EDITOR_CONTEXT_CHANGED');
                        }
                        return open(
                            data.width,
                            data.height,
                            data.history === 'deferred',
                            data.reference || null,
                            modeTab,
                            toolPalette,
                        );
                    });
                    opening = pending.catch(() => {});
                    return pending;
                }
                const s = session;
                if (!s || !current(s)) fail('NATIVE_EDITOR_SESSION_REQUIRED');
                if (data.operation === 'tools') {
                    if (!s.modeTab) fail('NATIVE_EDITOR_MODE_REQUIRED');
                    return setSurfaceTools(s, data.items, data.active, notify);
                }
                if (data.operation === 'preview') {
                    if (!s.modeTab) fail('NATIVE_EDITOR_MODE_REQUIRED');
                    return showSurfacePreview(s, data.image);
                }
                if (data.operation === 'guide') {
                    if (!s.modeTab) fail('NATIVE_EDITOR_MODE_REQUIRED');
                    return showGuide(s, data.json ?? null, data.caption ?? '');
                }
                if (data.operation === 'actions') {
                    if (!s.modeTab) fail('NATIVE_EDITOR_MODE_REQUIRED');
                    if (
                        data.importLabel !== null &&
                        (typeof data.importLabel !== 'string' ||
                            !data.importLabel ||
                            data.importLabel.length > 20)
                    )
                        fail('NATIVE_EDITOR_ACTIONS_INVALID');
                    if (
                        data.scopeLabel !== undefined &&
                        (typeof data.scopeLabel !== 'string' ||
                            !data.scopeLabel ||
                            data.scopeLabel.length > 20)
                    )
                        fail('NATIVE_EDITOR_ACTIONS_INVALID');
                    s.importLabel = data.importLabel;
                    s.scopeLabel = data.scopeLabel ?? null;
                    layoutSurfaceActions(s);
                    return { ok: true };
                }
                if (data.operation === 'read') {
                    if (data.crossing !== undefined && data.crossing !== 'unite')
                        fail('NATIVE_EDITOR_READ_INVALID');
                    if (
                        data.simplify !== undefined &&
                        (data.simplify !== 'collision' || data.crossing !== undefined)
                    ) {
                        fail('NATIVE_EDITOR_READ_INVALID');
                    }
                    return picture(
                        s,
                        data.simplify === 'collision'
                            ? 'collision'
                            : data.crossing === 'unite'
                              ? 'unite'
                              : null,
                    );
                }
                if (data.operation === 'viewport') {
                    if (!Number.isInteger(data.zoom) || data.zoom < 1 || data.zoom > 32)
                        fail('NATIVE_EDITOR_ZOOM_INVALID');
                    s.ep.project.view.zoom = data.zoom;
                    s.ep.project.view.update();
                    return { zoom: s.ep.project.view.zoom };
                }
                if (data.operation === 'undo' || data.operation === 'redo') {
                    if (s.deferredHistory) {
                        return restoreLocal(s, data.operation === 'undo');
                    }
                    s.Entry.stateManager[data.operation]();
                    return { ok: true };
                }
                if (data.operation === 'saved' || data.operation === 'save-failed') {
                    const pending = s.saves.get(data.ticket);
                    if (!pending) fail('NATIVE_EDITOR_TICKET_INVALID');
                    clearTimeout(pending.timer);
                    s.saves.delete(data.ticket);

                    if (data.operation === 'save-failed' && pending.userInitiated) {
                        s.Entry.toast?.alert?.(
                            globalThis.Lang?.Msgs?.warn || '경고',
                            '모양을 저장하지 못했습니다. 그린 모양을 확인해 주세요.',
                        );
                    }
                    const saved = data.operation === 'saved';
                    return (async () => {
                        try {
                            let currentSave = saved && pending.revision === s.editRevision;
                            if (currentSave && s.modeTab) {
                                const item = data.result?.item;
                                const scene = picture(s);
                                const digest = await sceneDigest(scene);
                                if (session !== s || !current(s)) fail('NATIVE_EDITOR_CONTEXT_CHANGED');
                                currentSave =
                                    pending.revision === s.editRevision &&
                                    typeof item?.record === 'string' &&
                                    Array.isArray(item.values);
                                if (currentSave) {
                                    s.receipt = {
                                        page: pageRunId,
                                        record: item.record,
                                        before: pending.authoredBefore.get(item.record) ?? null,
                                        after: item.values,
                                        sceneDigest: digest,
                                        dirtyAfterSave: false,
                                    };
                                    s.receiptScene = scene;

                                    currentSave = storeDraft(s, scene, notify) && (await s.draftWrite);
                                }
                            } else if (currentSave) currentSave = clearStoredDraft(s, notify);

                            currentSave = currentSave && pending.revision === s.editRevision;
                            if (currentSave) {
                                s.documentDirty = false;
                                s.painter.file.modified = false;
                                s.painter.isUpdate = false;
                            }
                            pending.resolve(currentSave);
                            return { ok: true, current: currentSave };
                        } catch (error) {
                            pending.resolve(false);
                            throw error;
                        }
                    })();
                }
                if (['present', 'commit', 'ack'].includes(data.operation)) {
                    const scene = validateScene(data.scene);
                    const command = data.operation === 'ack' ? s.tickets.get(data.ticket) : null;
                    if (data.operation === 'ack' && !command) fail('NATIVE_EDITOR_TICKET_INVALID');
                    const latestAck = data.operation === 'ack' && Number(data.ticket) >= s.serial;
                    const sceneChanged = JSON.stringify(scene) !== JSON.stringify(s.scene);

                    if (
                        s.modeTab &&
                        (data.operation === 'commit' ||
                            (data.operation === 'present' && s.documentDirty) ||
                            (latestAck && sceneChanged)) &&
                        !storeDraft(s, scene, notify)
                    ) {
                        fail('NATIVE_EDITOR_DRAFT_STORAGE_UNAVAILABLE');
                    }
                    if (data.operation === 'commit') {
                        record(s, copy(s.scene), scene);
                        s.editRevision += 1;
                    }
                    if (data.operation === 'ack') {
                        Object.assign(command.after, scene);
                        s.tickets.delete(data.ticket);
                        const following = s.tickets.get(String(Number(data.ticket) + 1));
                        if (following) Object.assign(following.before, scene);

                        if (Number(data.ticket) < s.serial) return picture(s);
                        if (sceneChanged) {
                            s.editRevision += 1;
                            s.documentDirty = true;
                            s.painter.file.modified = true;
                        }
                    }
                    paint(s, scene, data.operation !== 'ack', data.operation === 'ack' && !scene.normalize);
                    if (data.operation === 'present') s.editorRealm?.reveal();
                    if (data.operation === 'commit') {
                        s.documentDirty = true;
                        s.painter.file.modified = true;
                    }
                    if (s.documentDirty) storeDraft(s, picture(s), notify);
                    return picture(s);
                }
                fail('NATIVE_EDITOR_OPERATION_INVALID');
            },
        });
    }
    Object.defineProperty(globalThis, '__entryRootCreateNativePainterSession', { value: create });
})();
