const DATABASE = 'entryroot-editor-mode';
const STORE = 'preferences';
const KEY = 'mode';

function preference(value) {
    return new Promise((resolve, reject) => {
        const open = indexedDB.open(DATABASE, 1);
        open.onupgradeneeded = () => open.result.createObjectStore(STORE, { keyPath: 'slot' });
        open.onerror = () => reject(open.error);
        open.onsuccess = () => {
            const db = open.result;
            const tx = db.transaction(STORE, value ? 'readwrite' : 'readonly');
            const store = tx.objectStore(STORE);
            const request = value ? store.put({ slot: KEY, value }) : store.get(KEY);
            tx.oncomplete = () => resolve(value || (request.result?.value === 'lite' ? 'lite' : 'normal'));
            tx.onabort = () => reject(tx.error || new Error('EDITOR_MODE_FAILED'));
            db.close();
        };
    });
}

export const readEditorMode = () => preference();
export function writeEditorMode(mode) {
    if (mode !== 'lite' && mode !== 'normal') throw Error('EDITOR_MODE_INVALID');
    return preference(mode);
}
