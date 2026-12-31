'use strict';

const DATABASE = 'entryroot-foundation';
const VERSION = 3;
const PACKAGE_STORE = 'packages';
const SURFACE_SELECTION_STORE = 'surface-selections';
const LEGACY_SETTINGS_STORE = 'settings';
const LEGACY_FOLDER_KEY = 'plugin-folder';
let databasePromise;

function openDatabase() {
    if (databasePromise) return databasePromise;
    databasePromise = new Promise((resolve, reject) => {
        const request = indexedDB.open(DATABASE, VERSION);
        request.onupgradeneeded = () => {
            const database = request.result;
            if (!database.objectStoreNames.contains(PACKAGE_STORE)) {
                database.createObjectStore(PACKAGE_STORE, { keyPath: 'coordinate' });
            }
            if (!database.objectStoreNames.contains(SURFACE_SELECTION_STORE)) {
                database.createObjectStore(SURFACE_SELECTION_STORE, { keyPath: 'slot' });
            }

            if (database.objectStoreNames.contains(LEGACY_SETTINGS_STORE)) {
                request.transaction.objectStore(LEGACY_SETTINGS_STORE).delete(LEGACY_FOLDER_KEY);
            }
        };
        request.onblocked = () => reject(new Error('PACKAGE_STORE_UPGRADE_BLOCKED'));
        request.onerror = () => reject(request.error || new Error('PACKAGE_STORE_OPEN_FAILED'));
        request.onsuccess = () => {
            request.result.onversionchange = () => request.result.close();
            resolve(request.result);
        };
    });
    return databasePromise;
}

function requestResult(request, code) {
    return new Promise((resolve, reject) => {
        request.onerror = () => reject(request.error || new Error(code));
        request.onsuccess = () => resolve(request.result);
    });
}

function bytesOf(record) {
    if (
        !record ||
        typeof record.coordinate !== 'string' ||
        typeof record.sourceDigest !== 'string' ||
        !(record.bytes instanceof ArrayBuffer)
    )
        return null;
    return {
        coordinate: record.coordinate,
        sourceDigest: record.sourceDigest,
        bytes: new Uint8Array(record.bytes.slice(0)),
        ...(record.editorProfile ? { editorProfile: record.editorProfile } : {}),
        ...(typeof record.codeEnabled === 'boolean' ? { codeEnabled: record.codeEnabled } : {}),
        ...(typeof record.codeGrant === 'string' ? { codeGrant: record.codeGrant } : {}),
    };
}

export async function listPackageRecords() {
    const database = await openDatabase();
    const transaction = database.transaction(PACKAGE_STORE, 'readonly');
    const records = await requestResult(
        transaction.objectStore(PACKAGE_STORE).getAll(),
        'PACKAGE_STORE_READ_FAILED',
    );
    return records
        .map(bytesOf)
        .filter(Boolean)
        .sort((left, right) => left.coordinate.localeCompare(right.coordinate, 'en'));
}

export async function readPackageRecord(coordinate) {
    const database = await openDatabase();
    const transaction = database.transaction(PACKAGE_STORE, 'readonly');
    return bytesOf(
        await requestResult(
            transaction.objectStore(PACKAGE_STORE).get(coordinate),
            'PACKAGE_STORE_READ_FAILED',
        ),
    );
}

// 같은 ID의 코드 한 판만 켜지도록 활성화와 다른 판 비활성화를 한 트랜잭션으로 처리한다.
function writePackage(store, record) {
    store.put(record);
    if (record.codeEnabled !== true) return;
    const prefix = record.coordinate.slice(0, record.coordinate.indexOf('@') + 1);
    const siblings = store.getAll(IDBKeyRange.bound(prefix, prefix + '\uffff'));
    siblings.onsuccess = () => {
        for (const other of siblings.result) {
            if (
                other.codeEnabled === true &&
                other.coordinate !== record.coordinate &&
                other.coordinate.startsWith(prefix)
            )
                store.put({ ...other, codeEnabled: false });
        }
    };
}

export async function storePackageRecord(bytes, admitted, codeEnabled, codeGrant, signal) {
    if (
        !(bytes instanceof Uint8Array) ||
        !admitted?.document?.package ||
        typeof admitted.sourceDigest !== 'string'
    ) {
        throw new TypeError('ADMITTED_PACKAGE_BYTES_REQUIRED');
    }
    const coordinate = `${admitted.document.package.id}@${admitted.document.package.version}`;
    const database = await openDatabase();
    signal?.throwIfAborted();
    return new Promise((resolve, reject) => {
        const transaction = database.transaction(PACKAGE_STORE, 'readwrite');
        const store = transaction.objectStore(PACKAGE_STORE);
        const stop = () => {
            try {
                transaction.abort();
            } catch {
                /* 이미 기록이 끝났다. */
            }
        };
        signal?.addEventListener('abort', stop, { once: true });
        let stored;
        let collision = false;
        const read = store.get(coordinate);
        read.onerror = () => transaction.abort();
        read.onsuccess = () => {
            if (signal?.aborted) return stop();
            const current = bytesOf(read.result);
            if (current && current.sourceDigest !== admitted.sourceDigest) {
                collision = true;
                transaction.abort();
                return;
            }
            stored = {
                coordinate,
                sourceDigest: admitted.sourceDigest,
                bytes: bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength),
                ...(current?.editorProfile ? { editorProfile: current.editorProfile } : {}),
                ...(typeof codeEnabled === 'boolean'
                    ? { codeEnabled: current?.codeEnabled ?? codeEnabled }
                    : {}),
                ...(typeof codeGrant === 'string' ? { codeGrant } : {}),
            };
            writePackage(store, stored);
        };
        transaction.onabort = () => {
            signal?.removeEventListener('abort', stop);
            const error = new Error(
                collision ? 'ERP_PACKAGE_COORDINATE_COLLISION' : 'PACKAGE_STORE_WRITE_FAILED',
            );
            error.code = error.message;
            reject(error);
        };
        transaction.onerror = () => {};
        transaction.oncomplete = () => {
            signal?.removeEventListener('abort', stop);
            resolve(bytesOf(stored));
        };
    });
}

// 목록을 연 뒤 동일한 ID와 버전의 파일이 교체됐다면 실행 상태를 바꾸지 않는다.
export async function setCodeEnabled(coordinate, sourceDigest, enabled, codeGrant) {
    if (typeof enabled !== 'boolean') throw new TypeError('CODE_TOGGLE_INVALID');
    const database = await openDatabase();
    return new Promise((resolve, reject) => {
        const transaction = database.transaction(PACKAGE_STORE, 'readwrite');
        const store = transaction.objectStore(PACKAGE_STORE);
        const read = store.get(coordinate);
        let changed = false;
        read.onsuccess = () => {
            const current = read.result;
            if (
                typeof current?.codeEnabled !== 'boolean' ||
                current.sourceDigest !== sourceDigest ||
                typeof codeGrant !== 'string' ||
                current.codeGrant !== codeGrant
            )
                return;
            writePackage(store, { ...current, codeEnabled: enabled });
            changed = true;
        };
        transaction.onabort = () => reject(transaction.error || new Error('PACKAGE_STORE_WRITE_FAILED'));
        transaction.oncomplete = () => resolve(changed);
    });
}

export async function deletePackageRecord(coordinate) {
    if (typeof coordinate !== 'string' || !coordinate) {
        throw new TypeError('PACKAGE_COORDINATE_REQUIRED');
    }
    const database = await openDatabase();
    return new Promise((resolve, reject) => {
        const transaction = database.transaction(PACKAGE_STORE, 'readwrite');
        const store = transaction.objectStore(PACKAGE_STORE);
        let removed = null;
        const read = store.get(coordinate);
        read.onerror = () => transaction.abort();
        read.onsuccess = () => {
            removed = bytesOf(read.result);
            if (removed) store.delete(coordinate);
        };
        transaction.onabort = () => reject(transaction.error || new Error('PACKAGE_STORE_DELETE_FAILED'));
        transaction.onerror = () => {};
        transaction.oncomplete = () => resolve(removed);
    });
}

const editorKey = (digest) => 'editor.settings.' + digest;

export async function readBuiltinEditorSettings(sourceDigest) {
    const database = await openDatabase();
    const store = database
        .transaction(SURFACE_SELECTION_STORE, 'readonly')
        .objectStore(SURFACE_SELECTION_STORE);
    const row = await requestResult(store.get(editorKey(sourceDigest)), 'EDITOR_SETTINGS_READ_FAILED');
    return { revision: row?.revision ?? 0, values: row?.values };
}

export async function writeEditorSettings({ coordinate, sourceDigest, revision, values }, official) {
    const database = await openDatabase();
    return new Promise((resolve, reject) => {
        const name = official === true ? SURFACE_SELECTION_STORE : PACKAGE_STORE;
        const transaction = database.transaction(name, 'readwrite');
        const store = transaction.objectStore(name);
        const slot = editorKey(sourceDigest);
        let changed = false;
        const read = store.get(official === true ? slot : coordinate);
        read.onsuccess = () => {
            const row = read.result;
            if (official !== true && (row?.sourceDigest !== sourceDigest || row.codeEnabled !== undefined))
                return;
            const current = official === true ? row : row.editorProfile;
            if ((current?.revision ?? 0) !== revision) return;
            const editorProfile = { revision: revision + 1, values };
            store.put(official === true ? { slot, ...editorProfile } : { ...row, editorProfile });
            changed = true;
        };
        transaction.onabort = () => reject(transaction.error || new Error('EDITOR_SETTINGS_WRITE_FAILED'));
        transaction.oncomplete = () => resolve(changed);
    });
}

function surfaceSelectionOf(record) {
    if (!record || typeof record.slot !== 'string' || typeof record.native !== 'boolean') {
        return null;
    }
    if (record.native) {
        return {
            slot: record.slot,
            native: true,
            coordinate: null,
            contributionId: null,
            sourceDigest: null,
        };
    }
    if (
        typeof record.coordinate !== 'string' ||
        !record.coordinate ||
        typeof record.contributionId !== 'string' ||
        !record.contributionId ||
        typeof record.sourceDigest !== 'string' ||
        !/^[0-9a-f]{64}$/.test(record.sourceDigest)
    ) {
        return null;
    }
    return {
        slot: record.slot,
        native: false,
        coordinate: record.coordinate,
        contributionId: record.contributionId,
        sourceDigest: record.sourceDigest,
    };
}

export async function listSurfaceSelectionRecords() {
    const database = await openDatabase();
    const transaction = database.transaction(SURFACE_SELECTION_STORE, 'readonly');
    const records = await requestResult(
        transaction.objectStore(SURFACE_SELECTION_STORE).getAll(),
        'SURFACE_SELECTION_STORE_READ_FAILED',
    );
    return records
        .map(surfaceSelectionOf)
        .filter(Boolean)
        .sort((left, right) => left.slot.localeCompare(right.slot, 'en'));
}

export async function writeSurfaceSelectionRecord(record) {
    const normalized = surfaceSelectionOf(record);
    if (!normalized) throw new TypeError('SURFACE_SELECTION_RECORD_INVALID');
    const database = await openDatabase();
    return new Promise((resolve, reject) => {
        const transaction = database.transaction(SURFACE_SELECTION_STORE, 'readwrite');
        transaction.objectStore(SURFACE_SELECTION_STORE).put(normalized);
        transaction.onabort = () =>
            reject(transaction.error || new Error('SURFACE_SELECTION_STORE_WRITE_FAILED'));
        transaction.onerror = () => {};
        transaction.oncomplete = () => resolve({ ...normalized });
    });
}

export async function fillSurfaceSelectionRecords(records, previous) {
    const expected = new Map(previous.map((row) => [row.slot, row]));
    const rows = records.map(surfaceSelectionOf);
    if (
        !rows.length ||
        rows.some((row) => !row || row.native || !row.slot.startsWith('entryroot.block.option.')) ||
        new Set(rows.map((row) => row.slot)).size !== rows.length
    ) {
        throw new TypeError('SURFACE_SELECTION_RECORD_INVALID');
    }
    const database = await openDatabase();
    return new Promise((resolve, reject) => {
        const transaction = database.transaction(SURFACE_SELECTION_STORE, 'readwrite');
        const store = transaction.objectStore(SURFACE_SELECTION_STORE);
        const request = store.getAll();
        request.onsuccess = () => {
            const current = new Map(
                request.result
                    .map(surfaceSelectionOf)
                    .filter(Boolean)
                    .map((row) => [row.slot, row]),
            );
            if (
                rows.some(
                    (row) => JSON.stringify(current.get(row.slot)) !== JSON.stringify(expected.get(row.slot)),
                )
            ) {
                transaction.abort();
                return;
            }
            for (const row of rows) store.put(row);
        };
        transaction.onabort = () => reject(transaction.error || new Error('SURFACE_SELECTION_STALE'));
        transaction.onerror = () => {};
        transaction.oncomplete = () => resolve();
    });
}
