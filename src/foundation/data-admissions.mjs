'use strict';

export function createDataAdmissions({ admit, canReuse, trustDigest }) {
    const records = new Map();
    const maxBytes = 8 * 1024 * 1024;
    let used = 0;

    function forget(key) {
        const item = records.get(key);
        if (item) used -= item.bytes.byteLength;
        records.delete(key);
    }

    function sameBytes(a, b) {
        if (a.byteLength !== b.byteLength) return false;
        for (let i = 0; i < a.byteLength; i++) if (a[i] !== b[i]) return false;
        return true;
    }

    async function read({ bytes, sourceDigest }, fresh = false) {
        const known = records.get(sourceDigest);
        if (
            !fresh &&
            known &&
            sameBytes(known.bytes, bytes) &&
            known.admitted.catalogDigest === (await trustDigest(known.admitted))
        ) {
            if (records.get(sourceDigest) === known) {
                records.delete(sourceDigest);
                records.set(sourceDigest, known);
            }
            return known.admitted;
        }
        if (known) forget(sourceDigest);

        if (bytes.byteLength > maxBytes) return admit(bytes);
        const snapshot = new Uint8Array(bytes);
        const admitted = await admit(snapshot);
        if (
            admitted.state !== 'ADMITTED_FOR_REVIEW' ||
            !canReuse(admitted) ||
            !Object.isFrozen(admitted) ||
            (sourceDigest && admitted.sourceDigest !== sourceDigest)
        )
            return admitted;
        const key = admitted.sourceDigest;
        forget(key);
        while (records.size >= 16 || used + snapshot.byteLength > maxBytes) {
            forget(records.keys().next().value);
        }
        records.set(key, { admitted, bytes: snapshot });
        used += snapshot.byteLength;
        return admitted;
    }

    return Object.freeze({ read, forget });
}
