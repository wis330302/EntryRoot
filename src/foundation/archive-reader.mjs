'use strict';

import { sha256Hex } from './admission.mjs';
import { parseOfficialPresentation } from './presentation.mjs';

export const MAX_ARCHIVE_DEPTH = 3;
const encoder = new TextEncoder();
const hex = /^[0-9a-f]{64}$/;
const decode = (bytes) => new TextDecoder('utf-8', { fatal: true }).decode(bytes);

function valid(condition) {
    if (!condition) throw new Error('OFFICIAL_ARCHIVE_DATA_INVALID');
}

// 복사 구간은 문자열 인덱스로 해석한다. 복원이 끝나면 UTF-8 바이트의 해시를 대조한다.
export async function restoreArchive(meta, current, packed) {
    valid(
        hex.test(meta.sourceDigest) &&
            hex.test(meta.baseDigest) &&
            hex.test(meta.patchDigest) &&
            Number.isSafeInteger(meta.length) &&
            meta.length > 0,
    );
    const [base, patch] = await Promise.all([sha256Hex(current), sha256Hex(packed)]);
    valid(base === meta.baseDigest && patch === meta.patchDigest);
    const stream = new Blob([packed]).stream().pipeThrough(new DecompressionStream('gzip'));
    const { chunks, display } = JSON.parse(await new Response(stream).text());
    const text = decode(current);
    let length = 0;
    valid(Array.isArray(chunks));
    const parts = chunks.map((piece) => {
        if (typeof piece === 'string') {
            length += piece.length;
            return piece;
        }
        valid(Array.isArray(piece) && piece.length === 2);
        const [start, count] = piece;
        valid(
            Number.isSafeInteger(start) &&
                start >= 0 &&
                Number.isSafeInteger(count) &&
                count > 0 &&
                start + count <= text.length &&
                length + count <= meta.length,
        );
        length += count;
        return text.slice(start, start + count);
    });
    valid(length === meta.length);
    const bytes = encoder.encode(parts.join(''));
    valid((await sha256Hex(bytes)) === meta.sourceDigest);
    let presentation = null;
    if (meta.presentationDigest) {
        valid(typeof display === 'string' && (await sha256Hex(display)) === meta.presentationDigest);
        presentation = parseOfficialPresentation(encoder.encode(display), meta.sourceDigest);
    } else valid(display === null);
    return {
        sourceKind: 'official',
        locator: meta.patchDigest,
        bytes,
        sourceDigest: meta.sourceDigest,
        presentation,
    };
}

// 작품에 저장된 함수 ID와 일치하는 표시 자료만 읽고 나머지 캐시는 해제한다.
export function createArchiveReader(catalog, loadRecords, readPacked) {
    const cache = new Map();
    const prefixes = catalog.OFFICIAL_PRESENTATION_ARCHIVE_PREFIXES || {};
    const plain = catalog.OFFICIAL_PRESENTATION_ARCHIVES || [];
    const patches = catalog.OFFICIAL_PRESENTATION_DELTAS || [];
    const parents = new Map(patches.map((meta) => [meta.sourceDigest, meta]));
    return async (used, sources) => {
        const reads = new Map(),
            restored = new Map();
        async function load(meta) {
            if (!parents.has(meta.sourceDigest)) return (await loadRecords([meta]))[0];
            const key = meta.pack;
            valid(hex.test(key));
            const current = sources.find((s) => s.sourceKind === 'official' && s.sourceDigest === key);
            valid(current);
            const chain = [];
            for (let step = meta; step; step = parents.get(step.baseDigest)) {
                valid(chain.length < MAX_ARCHIVE_DEPTH && step.pack === key);
                chain.push(step);
                if (step.baseDigest === key) break;
            }
            valid(chain.at(-1).baseDigest === key);
            if (!reads.has(key)) reads.set(key, readPacked('official/compat/' + key + '.pack'));
            const pack = await reads.get(key);
            let base = current;
            for (const step of chain.reverse()) {
                const { offset, size } = step;
                valid(
                    Number.isSafeInteger(offset) &&
                        offset >= 0 &&
                        Number.isSafeInteger(size) &&
                        size > 0 &&
                        offset + size <= pack.length,
                );

                if (!restored.has(step))
                    restored.set(
                        step,
                        restoreArchive(step, base.bytes, pack.subarray(offset, offset + size)),
                    );
                base = await restored.get(step);
            }
            return base;
        }
        const matches = (meta) => used.has(prefixes[meta.sourceDigest]);

        for (const meta of cache.keys()) if (!matches(meta)) cache.delete(meta);
        const records = await Promise.all(
            [...plain, ...patches].filter(matches).map((meta) => {
                if (!cache.has(meta))
                    cache.set(
                        meta,
                        load(meta).then(
                            (record) => {
                                if (!record) cache.delete(meta);
                                return record;
                            },
                            () => {
                                cache.delete(meta);
                            },
                        ),
                    );
                return cache.get(meta);
            }),
        );
        return records.filter(Boolean);
    };
}
