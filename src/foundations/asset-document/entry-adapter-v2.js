'use strict';

((root, factory) => {
    const exported = factory(root?.__entryRootAssetDocumentCodecV2);
    if (typeof module === 'object' && module?.exports) module.exports = exported;
    if (root?.document) root.__entryRootAssetDocumentV2 = exported.createRuntime();
})(typeof globalThis === 'object' ? globalThis : this, (codec) => {
    if (!codec && typeof require === 'function') codec = require('./entry-adapter-v2-codec.js');
    if (!codec) throw new Error('ASSET_DOCUMENT_V2_CODEC_REQUIRED');

    const {
        MAX_BLOB_BYTES,
        HIDDEN_PART_BYTES,
        PNG_SIGNATURE,
        canonicalize,
        decodeBase64,
        encodeBase64,
        utf8ToBase64Url,
        base64UrlToUtf8,
        packBlob,
        packSvgBlob,
        unpackBlob,
        unpackSvgBlob,
    } = codec;
    const RESULT_SCHEMA = 'entryroot.asset-document-result/2';
    const DOCUMENT_SCHEMA = 'entryroot.asset-document-instance/2';
    const SIGNATURE_SCHEMA = 'entryroot.asset-document-signature/2';
    const MARKER = '#entryroot-document-v2=';
    const INLINE_SIGNATURE = /^data:image\/svg\+xml;entryroot-document-v2=([A-Za-z0-9_-]+);base64,/;
    const HANDLE = /^asset:[0-9a-f-]{36}$/;
    const STAGE = /^stage:[0-9a-f-]{36}$/;
    const DIGEST = /^[0-9a-f]{64}$/;
    const MAX_TOTAL_SOURCE_BYTES = 33554432;
    const MAX_PUBLICATION_BYTES = 4194304;
    const MAX_ROOT_BYTES = 1048576;
    const MAX_HIDDEN_FILE_BYTES = Math.ceil(HIDDEN_PART_BYTES / 3) * 4 + 4096;

    const MAX_SIGNATURE_BYTES = Math.ceil(MAX_HIDDEN_FILE_BYTES / 3) * 4 + 65536;
    const PUBLICATION_UPLOAD_CONCURRENCY = 4;
    const STAGE_TTL_MS = 300000;
    const PUBLICATION_MEDIA = new Set(['image/png', 'image/svg+xml']);
    const SOURCE_MEDIA = new Set([
        'application/json',
        'application/octet-stream',
        'image/png',
        'image/svg+xml',
    ]);
    const encoder = new TextEncoder();
    const decoder = new TextDecoder('utf-8', { fatal: true });

    function fail(code) {
        const error = new Error(code);
        error.code = code;
        throw error;
    }

    function exactObject(value, required, optional = []) {
        if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
        const keys = Object.keys(value);
        return (
            required.every((key) => Object.hasOwn(value, key)) &&
            keys.every((key) => required.includes(key) || optional.includes(key))
        );
    }

    function cloneJson(value) {
        return JSON.parse(canonicalize(value));
    }

    function cloneEntrySnapshot(value) {
        let serialized;
        try {
            serialized = JSON.stringify(value, function replacer(key, item) {
                if (item === undefined) {
                    if (Array.isArray(this)) fail('ASSET_DOCUMENT_DOCUMENT_INVALID');
                    return undefined;
                }
                if (typeof item === 'number' && !Number.isFinite(item)) {
                    fail('ASSET_DOCUMENT_DOCUMENT_INVALID');
                }
                if (['function', 'symbol', 'bigint'].includes(typeof item)) {
                    fail('ASSET_DOCUMENT_DOCUMENT_INVALID');
                }
                return item;
            });
        } catch (error) {
            if (error?.code === 'ASSET_DOCUMENT_DOCUMENT_INVALID') throw error;
            fail('ASSET_DOCUMENT_DOCUMENT_INVALID');
        }
        if (serialized === undefined) fail('ASSET_DOCUMENT_DOCUMENT_INVALID');
        return JSON.parse(serialized);
    }

    function createRuntime(environment = {}) {
        const now = environment.now || (() => Date.now());
        const randomUUID = environment.randomUUID || (() => crypto.randomUUID());
        const getEntry = environment.getEntry || (() => globalThis.Entry);
        const fetchValue = environment.fetch || ((...args) => fetch(...args));
        const stages = new Map();
        const handlesByKey = new Map();
        const keysByHandle = new Map();
        const readSnapshots = new Map();
        const pictureVersion = (picture) =>
            JSON.stringify([
                picture.id,
                picture.filename,
                picture.fileurl,
                picture.thumbUrl,
                picture.imageType,
                picture.dimension,
            ]);

        async function sha256Hex(bytes) {
            if (environment.sha256Hex) return environment.sha256Hex(bytes);
            const digest = await crypto.subtle.digest('SHA-256', bytes);
            return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, '0')).join('');
        }

        async function imageFingerprint(bytes, mediaType, fragmentId, thumbnail = false) {
            if (environment.imageFingerprint) {
                return environment.imageFingerprint(bytes, mediaType, fragmentId, thumbnail);
            }
            if (environment.imageInfo) {
                return {
                    ...(await environment.imageInfo(bytes, mediaType)),
                    digest: await sha256Hex(bytes),
                };
            }
            return new Promise((resolve, reject) => {
                const url = URL.createObjectURL(new Blob([bytes], { type: mediaType }));
                const image = new Image();
                const done = (callback, value) => {
                    clearTimeout(timer);
                    URL.revokeObjectURL(url);
                    callback(value);
                };
                const timer = setTimeout(() => done(reject, new Error('ASSET_DOCUMENT_IMAGE_TIMEOUT')), 5000);
                image.onload = async () => {
                    try {
                        const canvas = document.createElement('canvas');
                        canvas.width = image.naturalWidth;
                        canvas.height = image.naturalHeight;
                        const context = canvas.getContext('2d', { willReadFrequently: true });
                        context.drawImage(image, 0, 0);
                        const pixels = context.getImageData(0, 0, canvas.width, canvas.height).data;
                        const digest = await sha256Hex(
                            new Uint8Array(pixels.buffer, pixels.byteOffset, pixels.byteLength),
                        );
                        let thumbUrl;
                        if (thumbnail) {
                            const preview = document.createElement('canvas');
                            const scale = Math.min(1, 128 / Math.max(canvas.width, canvas.height));
                            preview.width = Math.max(1, Math.round(canvas.width * scale));
                            preview.height = Math.max(1, Math.round(canvas.height * scale));
                            preview.getContext('2d').drawImage(canvas, 0, 0, preview.width, preview.height);
                            thumbUrl = preview.toDataURL('image/png');
                        }
                        done(resolve, {
                            width: image.naturalWidth,
                            height: image.naturalHeight,
                            digest,
                            ...(thumbUrl ? { thumbUrl } : {}),
                        });
                    } catch (error) {
                        done(reject, error);
                    }
                };
                image.onerror = () => done(reject, new Error('ASSET_DOCUMENT_IMAGE_INVALID'));
                image.src = url + (fragmentId ? `#${fragmentId}` : '');
            });
        }

        function validateSvg(bytes) {
            let text;
            try {
                text = decoder.decode(bytes);
            } catch {
                fail('ASSET_DOCUMENT_BLOB_INVALID');
            }
            if (typeof DOMParser === 'undefined') {
                if (!/^\s*<svg(?:\s|>)/i.test(text) || !/<\/svg>\s*$/i.test(text)) {
                    fail('ASSET_DOCUMENT_BLOB_SIGNATURE_INVALID');
                }
                return;
            }
            const documentNode = new DOMParser().parseFromString(text, 'image/svg+xml');
            if (
                documentNode.querySelector('parsererror') ||
                documentNode.documentElement?.localName !== 'svg' ||
                documentNode.querySelector('script')
            ) {
                fail('ASSET_DOCUMENT_BLOB_SIGNATURE_INVALID');
            }
            for (const element of documentNode.querySelectorAll('*')) {
                for (const attribute of element.attributes) {
                    if (
                        /^on/i.test(attribute.name) ||
                        (/^(?:href|xlink:href)$/i.test(attribute.name) &&
                            /^(?:https?:|\/\/)/i.test(attribute.value))
                    ) {
                        fail('ASSET_DOCUMENT_BLOB_SIGNATURE_INVALID');
                    }
                }
            }
        }

        function validateBytes(bytes, mediaType, publication = false) {
            const allowed = publication ? PUBLICATION_MEDIA : SOURCE_MEDIA;
            const maximum = publication ? MAX_PUBLICATION_BYTES : MAX_BLOB_BYTES;
            if (
                !(bytes instanceof Uint8Array) ||
                !bytes.length ||
                bytes.length > maximum ||
                !allowed.has(mediaType)
            )
                fail('ASSET_DOCUMENT_BLOB_INVALID');
            if (mediaType === 'image/png' && !PNG_SIGNATURE.every((value, index) => bytes[index] === value)) {
                fail('ASSET_DOCUMENT_BLOB_SIGNATURE_INVALID');
            }
            if (mediaType === 'image/svg+xml') validateSvg(bytes);
            if (mediaType === 'application/json') {
                try {
                    JSON.parse(decoder.decode(bytes));
                } catch {
                    fail('ASSET_DOCUMENT_BLOB_SIGNATURE_INVALID');
                }
            }
        }

        function currentObject(context) {
            if (
                !exactObject(context, ['objectId', 'sceneId', 'pictureId']) ||
                typeof context.objectId !== 'string' ||
                !context.objectId ||
                typeof context.pictureId !== 'string' ||
                !context.pictureId
            ) {
                fail('ASSET_DOCUMENT_OBJECT_REQUIRED');
            }
            const Entry = getEntry();
            const selected = Entry?.container?.selectedObject || Entry?.playground?.object;
            const object = Entry?.container?.getObject?.(context.objectId);
            if (
                !Entry ||
                !object ||
                selected?.id !== context.objectId ||
                Entry.playground?.object?.id !== context.objectId ||
                object.selectedPicture?.id !== context.pictureId
            ) {
                fail('ASSET_DOCUMENT_CONTEXT_CHANGED');
            }
            if (context.sceneId !== null && object.scene?.id !== context.sceneId) {
                fail('ASSET_DOCUMENT_CONTEXT_CHANGED');
            }
            return object;
        }

        function validateOperation(operation) {
            if (
                !operation ||
                typeof operation !== 'object' ||
                Array.isArray(operation) ||
                operation.contractVersion !== '2' ||
                typeof operation.operation !== 'string' ||
                typeof operation.documentType !== 'string' ||
                !operation.documentType ||
                typeof operation.owner !== 'string' ||
                !operation.owner ||
                typeof operation.writerVersion !== 'string' ||
                typeof operation.sourceDigest !== 'string' ||
                !DIGEST.test(operation.sourceDigest)
            ) {
                fail('ASSET_DOCUMENT_REQUEST_INVALID');
            }
        }

        function keyOf(objectId, pictureId) {
            return `${objectId}\u0000${pictureId}`;
        }

        function handleFor(objectId, pictureId) {
            const key = keyOf(objectId, pictureId);
            if (!handlesByKey.has(key)) {
                const handle = `asset:${randomUUID()}`;
                handlesByKey.set(key, handle);
                keysByHandle.set(handle, key);
            }
            return handlesByKey.get(key);
        }

        function referenceFor(object, handle) {
            if (typeof handle !== 'string' || !HANDLE.test(handle)) {
                fail('ASSET_DOCUMENT_HANDLE_INVALID');
            }
            const key = keysByHandle.get(handle);
            const picture = object.pictures?.find((item) => keyOf(object.id, item.id) === key);
            if (!key || !picture) fail('ASSET_DOCUMENT_HANDLE_STALE');
            return picture;
        }

        async function stageBlob(operation, context) {
            const object = currentObject(context);
            const blob = operation.blob;
            if (
                !blob ||
                typeof blob.mediaType !== 'string' ||
                typeof blob.base64 !== 'string' ||
                !Number.isInteger(blob.bytes) ||
                !['source', 'publication'].includes(blob.role)
            ) {
                fail('ASSET_DOCUMENT_BLOB_INVALID');
            }
            const publication = blob.role === 'publication';
            const bytes = decodeBase64(blob.base64, publication ? MAX_PUBLICATION_BYTES : MAX_BLOB_BYTES);
            validateBytes(bytes, blob.mediaType, publication);
            if (bytes.length !== blob.bytes) fail('ASSET_DOCUMENT_BLOB_INVALID');
            const digest = await sha256Hex(bytes);
            const stageId = `stage:${randomUUID()}`;
            const expiresAt = now() + STAGE_TTL_MS;
            stages.set(stageId, {
                stageId,
                expiresAt,
                bytes,
                digest,
                mediaType: blob.mediaType,
                role: blob.role,
                owner: operation.owner,
                sourceDigest: operation.sourceDigest,
                documentType: operation.documentType,
                objectId: object.id,
                pictureId: context.pictureId,
            });
            return {
                schema: RESULT_SCHEMA,
                operation: 'stageBlob',
                stage: {
                    stageId,
                    digest,
                    mediaType: blob.mediaType,
                    role: blob.role,
                    bytes: bytes.length,
                    expiresAt,
                },
            };
        }

        function stagedRecord(stageId, operation, object, context) {
            if (typeof stageId !== 'string' || !STAGE.test(stageId)) {
                fail('ASSET_DOCUMENT_STAGE_MISSING');
            }
            const record = stages.get(stageId);
            if (!record) fail('ASSET_DOCUMENT_STAGE_MISSING');
            if (record.expiresAt <= now()) {
                stages.delete(stageId);
                fail('ASSET_DOCUMENT_STAGE_EXPIRED');
            }
            if (
                record.owner !== operation.owner ||
                record.sourceDigest !== operation.sourceDigest ||
                record.documentType !== operation.documentType ||
                record.objectId !== object.id ||
                record.pictureId !== context.pictureId
            )
                fail('ASSET_DOCUMENT_STAGE_STALE');
            return record;
        }

        function pictureMediaType(picture) {
            return String(picture.imageType || 'png').toLowerCase() === 'svg' ? 'image/svg+xml' : 'image/png';
        }

        function pictureUrl(picture) {
            if (typeof picture.fileurl === 'string' && picture.fileurl) return picture.fileurl;
            const filename = String(picture.filename || '');
            const imageType = String(picture.imageType || 'png');
            if (!/^[A-Za-z0-9_-]{16,128}$/.test(filename)) {
                fail('ASSET_DOCUMENT_PUBLICATION_MISSING');
            }
            return (
                `/uploads/${filename.slice(0, 2)}/${filename.slice(2, 4)}` + `/image/${filename}.${imageType}`
            );
        }

        async function fetchBytes(url, maximum, missingCode, corruptCode) {
            if (
                typeof url === 'string' &&
                (/^data:image\/(?:png|svg\+xml);base64,/.test(url) || INLINE_SIGNATURE.test(url))
            ) {
                const body = url.split('#', 1)[0];
                let bytes;
                try {
                    bytes = decodeBase64(body.slice(body.indexOf(',') + 1), maximum);
                } catch {
                    fail(corruptCode);
                }
                if (!bytes.length || bytes.length > maximum) fail(corruptCode);
                return bytes;
            }
            const sameOriginPath = typeof url === 'string' && url.startsWith('/') && !url.startsWith('//');
            const entryAbsolute = typeof url === 'string' && url.startsWith('https://playentry.org/');
            if (!sameOriginPath && !entryAbsolute) fail(missingCode);
            const fetchUrl = url.split('#', 1)[0];

            for (let attempt = 0; attempt < 2; attempt += 1) {
                const controller = new AbortController();
                const timer = setTimeout(() => controller.abort(), environment.readTimeoutMs || 10000);
                try {
                    let response;
                    try {
                        response = await fetchValue(fetchUrl, {
                            credentials: 'same-origin',
                            cache: 'no-store',
                            signal: controller.signal,
                        });
                    } catch (error) {
                        if (controller.signal.aborted) throw error;
                        fail(missingCode);
                    }
                    if (!response?.ok) fail(missingCode);
                    let bytes;
                    try {
                        bytes = new Uint8Array(await response.arrayBuffer());
                    } catch (error) {
                        if (controller.signal.aborted) throw error;
                        fail(corruptCode);
                    }
                    if (!bytes.length || bytes.length > maximum) fail(corruptCode);
                    return bytes;
                } catch (error) {
                    if (!controller.signal.aborted) throw error;
                    if (attempt) fail('ASSET_DOCUMENT_READ_TIMEOUT');
                } finally {
                    clearTimeout(timer);
                }
            }
        }

        async function readPictureBytes(picture) {
            return fetchBytes(
                pictureUrl(picture),
                MAX_PUBLICATION_BYTES,
                'ASSET_DOCUMENT_PUBLICATION_MISSING',
                'ASSET_DOCUMENT_PUBLICATION_CORRUPT',
            );
        }

        function parseSignature(picture) {
            const url = typeof picture?.thumbUrl === 'string' ? picture.thumbUrl : '';
            const markerIndex = url.lastIndexOf(MARKER);
            let value;
            try {
                const inline = url.match(INLINE_SIGNATURE);
                if (inline) {
                    const group = JSON.parse(base64UrlToUtf8(inline[1], MAX_SIGNATURE_BYTES));
                    if (
                        !exactObject(group, ['schema', 'signature', 'frames']) ||
                        group.schema !== 'entryroot.asset-document-inline-svg/2' ||
                        !Array.isArray(group.frames) ||
                        !group.frames.length ||
                        group.frames.length > 64 ||
                        !group.frames.every(
                            (frame) =>
                                exactObject(frame, ['pictureId', 'frameId', 'index']) &&
                                typeof frame.pictureId === 'string' &&
                                frame.pictureId &&
                                typeof frame.frameId === 'string' &&
                                frame.frameId &&
                                Number.isInteger(frame.index) &&
                                frame.index >= 0,
                        ) ||
                        new Set(group.frames.map((frame) => frame.pictureId)).size !== group.frames.length
                    )
                        return null;
                    const frame = group.frames.find((item) => item.pictureId === picture.id);
                    if (!frame) return null;
                    value = { ...group.signature, frameId: frame.frameId, index: frame.index };
                } else {
                    if (markerIndex < 0) return null;
                    value = JSON.parse(
                        base64UrlToUtf8(url.slice(markerIndex + MARKER.length), MAX_SIGNATURE_BYTES),
                    );
                }
            } catch {
                return null;
            }
            if (
                !exactObject(value, [
                    'schema',
                    'owner',
                    'documentType',
                    'writerVersion',
                    'sourceDigest',
                    'revision',
                    'groupId',
                    'frameId',
                    'index',
                    'count',
                    'publicationDigest',
                    'rootUrl',
                    'rootDigest',
                ]) ||
                value.schema !== SIGNATURE_SCHEMA ||
                typeof value.owner !== 'string' ||
                !value.owner ||
                typeof value.documentType !== 'string' ||
                !value.documentType ||
                typeof value.writerVersion !== 'string' ||
                typeof value.sourceDigest !== 'string' ||
                !DIGEST.test(value.sourceDigest) ||
                typeof value.revision !== 'string' ||
                !DIGEST.test(value.revision) ||
                typeof value.groupId !== 'string' ||
                !/^[0-9a-f-]{36}$/.test(value.groupId) ||
                typeof value.frameId !== 'string' ||
                !value.frameId ||
                !Number.isInteger(value.index) ||
                value.index < 0 ||
                !Number.isInteger(value.count) ||
                value.count < 1 ||
                value.count > 64 ||
                value.index >= value.count ||
                typeof value.publicationDigest !== 'string' ||
                !DIGEST.test(value.publicationDigest) ||
                !storedBlobUrl(value.rootUrl) ||
                typeof value.rootDigest !== 'string' ||
                !DIGEST.test(value.rootDigest)
            )
                return null;
            return value;
        }

        async function inspectPicture(picture, operation) {
            const bytes = await readPictureBytes(picture);
            const signature = parseSignature(picture);
            if (
                !signature ||
                signature.owner !== operation.owner ||
                signature.documentType !== operation.documentType ||
                (await imageFingerprint(bytes, pictureMediaType(picture))).digest !==
                    signature.publicationDigest
            ) {
                return { managed: false, bytes, signature: null };
            }
            return { managed: true, bytes, signature };
        }

        function resultItem(object, picture, inspection) {
            const signature = inspection.signature;
            return {
                handle: handleFor(object.id, picture.id),
                kind: 'entry.picture',
                name: String(picture.name || ''),
                mediaType: pictureMediaType(picture),
                width: Math.max(0, Math.round(Number(picture.dimension?.width) || 0)),
                height: Math.max(0, Math.round(Number(picture.dimension?.height) || 0)),
                managed: inspection.managed,
                ...(signature
                    ? {
                          revision: signature.revision,
                          groupId: signature.groupId,
                          frameId: signature.frameId,
                          index: signature.index,
                          count: signature.count,
                      }
                    : {}),
            };
        }

        async function readRoot(signature) {
            const packed = await fetchBytes(
                signature.rootUrl,
                MAX_HIDDEN_FILE_BYTES,
                'ASSET_DOCUMENT_BLOB_MISSING',
                'ASSET_DOCUMENT_BLOB_CORRUPT',
            );
            let bytes;
            try {
                bytes = unpackSvgBlob(packed);
            } catch (error) {
                fail(error.code || 'ASSET_DOCUMENT_BLOB_CORRUPT');
            }
            if ((await sha256Hex(bytes)) !== signature.rootDigest) {
                fail('ASSET_DOCUMENT_BLOB_CORRUPT');
            }
            let envelope;
            try {
                envelope = JSON.parse(decoder.decode(bytes));
            } catch {
                fail('ASSET_DOCUMENT_BLOB_CORRUPT');
            }
            if (
                !exactObject(envelope, [
                    'schema',
                    'owner',
                    'documentType',
                    'writerVersion',
                    'sourceDigest',
                    'revision',
                    'document',
                    'blobs',
                ]) ||
                envelope.schema !== DOCUMENT_SCHEMA ||
                envelope.owner !== signature.owner ||
                envelope.documentType !== signature.documentType ||
                envelope.revision !== signature.revision ||
                envelope.sourceDigest !== signature.sourceDigest ||
                !envelope.document ||
                typeof envelope.document !== 'object' ||
                Array.isArray(envelope.document) ||
                !Array.isArray(envelope.blobs)
            ) {
                fail('ASSET_DOCUMENT_BLOB_CORRUPT');
            }
            const documentCanonical = canonicalize(envelope.document);
            if (
                encoder.encode(documentCanonical).byteLength > MAX_ROOT_BYTES ||
                (await sha256Hex(encoder.encode(documentCanonical))) !== envelope.revision
            ) {
                fail('ASSET_DOCUMENT_BLOB_CORRUPT');
            }
            let total = encoder.encode(documentCanonical).byteLength;
            const digests = new Set();
            for (const blob of envelope.blobs) {
                if (
                    !exactObject(blob, ['digest', 'mediaType', 'bytes', 'parts']) ||
                    typeof blob.digest !== 'string' ||
                    !DIGEST.test(blob.digest) ||
                    digests.has(blob.digest) ||
                    !SOURCE_MEDIA.has(blob.mediaType) ||
                    !Number.isInteger(blob.bytes) ||
                    blob.bytes < 1 ||
                    blob.bytes > MAX_BLOB_BYTES ||
                    !Array.isArray(blob.parts) ||
                    !blob.parts.length ||
                    blob.parts.length > Math.ceil(MAX_BLOB_BYTES / HIDDEN_PART_BYTES) ||
                    blob.parts.some(
                        (part) =>
                            !exactObject(part, ['digest', 'bytes', 'url']) ||
                            typeof part.digest !== 'string' ||
                            !DIGEST.test(part.digest) ||
                            !Number.isInteger(part.bytes) ||
                            part.bytes < 1 ||
                            part.bytes > HIDDEN_PART_BYTES ||
                            !storedBlobUrl(part.url),
                    ) ||
                    blob.parts.reduce((sum, part) => sum + part.bytes, 0) !== blob.bytes
                ) {
                    fail('ASSET_DOCUMENT_BLOB_CORRUPT');
                }
                digests.add(blob.digest);
                total += blob.bytes;
            }
            if (total > MAX_TOTAL_SOURCE_BYTES) fail('ASSET_DOCUMENT_BLOB_CORRUPT');
            return envelope;
        }

        async function mapConcurrent(values, concurrency, callback) {
            const results = new Array(values.length);
            let cursor = 0;
            let failure = null;
            const worker = async () => {
                while (!failure) {
                    const index = cursor;
                    cursor += 1;
                    if (index >= values.length) return;
                    try {
                        results[index] = await callback(values[index], index);
                    } catch (error) {
                        failure ||= error;
                    }
                }
            };
            await Promise.all(
                Array.from(
                    {
                        length: Math.min(concurrency, values.length),
                    },
                    worker,
                ),
            );
            if (failure) throw failure;
            return results;
        }

        async function managedGroup(object, inspection, operation) {
            const signature = inspection.signature;
            const candidates = object.pictures
                .map((picture) => ({
                    picture,
                    signature: parseSignature(picture),
                }))
                .filter((candidate) => candidate.signature?.groupId === signature.groupId);
            if (candidates.length !== signature.count) return null;

            const indices = new Set();
            for (const candidate of candidates) {
                const value = candidate.signature;
                if (
                    value.owner !== operation.owner ||
                    value.documentType !== operation.documentType ||
                    value.writerVersion !== signature.writerVersion ||
                    value.sourceDigest !== signature.sourceDigest ||
                    value.revision !== signature.revision ||
                    value.count !== signature.count ||
                    value.rootUrl !== signature.rootUrl ||
                    value.rootDigest !== signature.rootDigest ||
                    indices.has(value.index)
                )
                    return null;
                indices.add(value.index);
            }
            if (indices.size !== signature.count) return null;

            const unique = new Map();
            for (const candidate of candidates) {
                const key =
                    `${pictureUrl(candidate.picture)}\u0000${pictureMediaType(candidate.picture)}` +
                    `\u0000${candidate.signature.publicationDigest}`;
                if (!unique.has(key)) unique.set(key, candidate);
            }
            const checks = await mapConcurrent(
                [...unique.values()],
                PUBLICATION_UPLOAD_CONCURRENCY,
                async (candidate) => (await inspectPicture(candidate.picture, operation)).managed,
            );
            if (checks.some((managed) => !managed)) return null;

            return candidates
                .sort((left, right) => left.signature.index - right.signature.index)
                .map((candidate) => candidate.picture);
        }

        async function upload(bytes, mediaType, width, height) {
            const extension = mediaType === 'image/svg+xml' ? 'svg' : 'png';
            const form = new FormData();
            form.append('type', 'user');
            form.append(
                'uploadFile0',
                new File([bytes], `entryroot-asset.${extension}`, {
                    type: mediaType,
                }),
            );
            let response;
            try {
                response = await fetchValue('/rest/picture/upload', {
                    method: 'POST',
                    credentials: 'same-origin',
                    body: form,
                });
            } catch {
                fail('ASSET_DOCUMENT_UPLOAD_FAILED');
            }
            if (!response?.ok) fail('ASSET_DOCUMENT_UPLOAD_FAILED');
            let payload;
            try {
                payload = await response.json();
            } catch {
                fail('ASSET_DOCUMENT_UPLOAD_FAILED');
            }
            const record = payload?.uploads?.[0];
            if (
                !record ||
                typeof record !== 'object' ||
                Array.isArray(record) ||
                typeof record.filename !== 'string' ||
                !/^[A-Za-z0-9_-]{16,128}$/.test(record.filename) ||
                (record._id !== undefined && typeof record._id !== 'string') ||
                !record.dimension ||
                !Number.isFinite(record.dimension.width) ||
                !Number.isFinite(record.dimension.height) ||
                Math.round(record.dimension.width) !== width ||
                Math.round(record.dimension.height) !== height ||
                typeof record.imageType !== 'string' ||
                !/^[a-z0-9]+$/.test(record.imageType)
            ) {
                fail('ASSET_DOCUMENT_UPLOAD_RESPONSE_INVALID');
            }
            return record;
        }

        function picturePath(record, area) {
            const extension = area === 'thumb' ? 'png' : record.imageType;
            return (
                `/uploads/${record.filename.slice(0, 2)}/${record.filename.slice(2, 4)}` +
                `/${area}/${record.filename}.${extension}`
            );
        }

        function storedBlobUrl(url) {
            return (
                typeof url === 'string' &&
                (url.startsWith('/uploads/') || url.startsWith('data:image/svg+xml;base64,'))
            );
        }

        function inlineUrl(bytes, mediaType) {
            return `data:${mediaType};base64,${encodeBase64(bytes)}`;
        }

        async function uploadHidden(record, storage) {
            const parts = [];
            for (let offset = 0; offset < record.bytes.length; offset += HIDDEN_PART_BYTES) {
                const source = record.bytes.slice(
                    offset,
                    Math.min(record.bytes.length, offset + HIDDEN_PART_BYTES),
                );
                const sourceDigest = await sha256Hex(source);
                const packed = packSvgBlob(source);
                const url =
                    storage === 'local'
                        ? inlineUrl(packed, 'image/svg+xml')
                        : picturePath(await upload(packed, 'image/svg+xml', 1, 1), 'image');
                const remote = await fetchBytes(
                    url,
                    MAX_HIDDEN_FILE_BYTES,
                    'ASSET_DOCUMENT_BLOB_MISSING',
                    'ASSET_DOCUMENT_BLOB_CORRUPT',
                );
                let restored;
                try {
                    restored = unpackSvgBlob(remote);
                } catch (error) {
                    fail(error.code || 'ASSET_DOCUMENT_BLOB_CORRUPT');
                }
                if (restored.length !== source.length || (await sha256Hex(restored)) !== sourceDigest) {
                    fail('ASSET_DOCUMENT_BLOB_CORRUPT');
                }
                parts.push({ digest: sourceDigest, bytes: source.length, url });
            }
            return {
                digest: record.digest,
                mediaType: record.mediaType,
                bytes: record.bytes.length,
                parts,
            };
        }

        async function uploadPublication(stage, specification, storage) {
            validateBytes(stage.bytes, stage.mediaType, true);
            const expected = await imageFingerprint(stage.bytes, stage.mediaType);
            if (expected.width !== specification.width || expected.height !== specification.height) {
                fail('ASSET_DOCUMENT_DIMENSION_MISMATCH');
            }
            if (storage === 'local') {
                const url = inlineUrl(stage.bytes, stage.mediaType);
                return {
                    uploaded: {
                        filename: `entryrootlocal${stage.digest}`,
                        imageType: stage.mediaType === 'image/svg+xml' ? 'svg' : 'png',
                    },
                    url,
                    thumbUrl: url + (specification.fragmentId ? `#${specification.fragmentId}` : ''),
                    digest: expected.digest,
                };
            }
            const uploaded = await upload(
                stage.bytes,
                stage.mediaType,
                specification.width,
                specification.height,
            );
            const url = picturePath(uploaded, 'image');
            const remote = await fetchBytes(
                url,
                MAX_PUBLICATION_BYTES,
                'ASSET_DOCUMENT_PUBLICATION_MISSING',
                'ASSET_DOCUMENT_PUBLICATION_CORRUPT',
            );
            const observed = await imageFingerprint(remote, stage.mediaType);
            if (
                observed.width !== expected.width ||
                observed.height !== expected.height ||
                observed.digest !== expected.digest
            ) {
                fail('ASSET_DOCUMENT_PUBLICATION_CORRUPT');
            }
            return { uploaded, url, digest: observed.digest };
        }

        async function uploadPublications(records, specifications, storage) {
            const keys = [];
            const unique = new Map();
            for (let index = 0; index < records.length; index += 1) {
                const record = records[index];
                const specification = specifications[index];
                const key =
                    `${record.digest}\u0000${record.mediaType}` +
                    `\u0000${specification.width}\u0000${specification.height}`;
                keys.push(key);
                if (!unique.has(key)) unique.set(key, { key, record, specification });
            }
            const queue = [...unique.values()];
            const completed = new Map();
            await mapConcurrent(queue, PUBLICATION_UPLOAD_CONCURRENCY, async (item) => {
                completed.set(item.key, await uploadPublication(item.record, item.specification, storage));
            });
            return keys.map((key) => completed.get(key));
        }

        function snapshotOf(Entry, object) {
            const pictures =
                typeof Entry.getPicturesJSON === 'function'
                    ? Entry.getPicturesJSON(object.pictures, false)
                    : object.pictures.map((picture) => ({
                          _id: picture._id,
                          id: picture.id,
                          dimension: picture.dimension,
                          filename: picture.filename,
                          fileurl: picture.fileurl,
                          thumbUrl: picture.thumbUrl,
                          name: picture.name,
                          scale: picture.scale,
                          imageType: picture.imageType || 'png',
                      }));

            return cloneEntrySnapshot({
                objectId: object.id,
                selectedPictureId: object.selectedPicture?.id || pictures[0]?.id || null,
                pictures,
            });
        }

        function removePictureViews(object) {
            for (const picture of object.pictures || []) {
                const view = picture.view?.node || picture.view?.[0] || picture.view;
                view?.remove?.();
            }
        }

        function applySnapshot(snapshot) {
            const Entry = getEntry();
            const object = Entry?.container?.getObject?.(snapshot.objectId);
            if (!object || !Array.isArray(snapshot.pictures) || !snapshot.pictures.length) {
                fail('ASSET_DOCUMENT_ENTRY_OUTCOME_UNKNOWN');
            }
            removePictureViews(object);
            object.pictures = snapshot.pictures.map((picture) => ({
                ...cloneJson(picture),
                objectId: object.id,
            }));
            object.selectedPicture =
                object.pictures.find((picture) => picture.id === snapshot.selectedPictureId) ||
                object.pictures[0];
            if (Entry.playground?.object === object) {
                Entry.playground.injectPicture(false);
                Entry.playground.selectPicture(object.selectedPicture);
            } else {
                object.entity?.setImage?.(object.selectedPicture);
            }
        }

        const historyBridge = {
            restore(next, inverse) {
                const Entry = getEntry();
                Entry.stateManager.addCommand(
                    'entryrootAssetDocumentSave',
                    historyBridge,
                    historyBridge.restore,
                    inverse,
                    next,
                );
                applySnapshot(next);
                return { isPass() {} };
            },
        };

        function sameReferences(left, right) {
            return left.length === right.length && left.every((item, index) => item === right[index]);
        }

        function orderedName(Entry, requested, pictures) {
            return typeof Entry.getOrderedName === 'function'
                ? Entry.getOrderedName(requested, pictures)
                : requested;
        }

        function encodeSignature(value) {
            const serialized = canonicalize(value);
            if (encoder.encode(serialized).length > MAX_SIGNATURE_BYTES) {
                fail('ASSET_DOCUMENT_METADATA_INVALID');
            }
            return utf8ToBase64Url(serialized);
        }

        function signatureUrl(thumbUrl, signature) {
            const base = String(thumbUrl || '').split(MARKER)[0];
            return `${base}${MARKER}${encodeSignature(signature)}`;
        }

        function publicationModel(uploaded, specification, identity, signature) {
            const fileurl =
                (uploaded.inlineDocumentUrl || uploaded.url) +
                (specification.fragmentId ? `#${specification.fragmentId}` : '');
            return {
                ...(uploaded.uploaded._id === undefined ? {} : { _id: uploaded.uploaded._id }),
                id: identity.id,
                name: identity.name,
                filename: uploaded.uploaded.filename,
                fileurl,
                thumbUrl: uploaded.inlineDocumentUrl
                    ? fileurl
                    : signatureUrl(uploaded.thumbUrl || picturePath(uploaded.uploaded, 'thumb'), signature),
                imageType: uploaded.uploaded.imageType,
                dimension: {
                    ...(identity.dimension || {}),
                    width: specification.width,
                    height: specification.height,
                },
                ...(identity.scale === undefined ? {} : { scale: identity.scale }),
            };
        }

        function buildAfterSnapshot(input) {
            const {
                Entry,
                before,
                targetPictures,
                publications,
                uploads,
                rootRecord,
                revision,
                groupId,
                mode,
                currentPictureId,
                operation,
                explicitTargets,
            } = input;
            const targetIds = new Set(targetPictures.map((picture) => picture.id));
            const targetModels = targetPictures
                .map((picture) => before.pictures.find((item) => item.id === picture.id))
                .filter(Boolean);
            const namingPictures = before.pictures.filter((picture) => !targetIds.has(picture.id));
            const identities = publications.map((publication, index) => {
                const existing = mode === 'update' ? targetModels[index] : null;
                const identity = existing
                    ? {
                          id: existing.id,
                          name: existing.name,
                          scale: existing.scale,
                          dimension: existing.dimension,
                      }
                    : {
                          id: Entry.generateHash(),
                          name: orderedName(Entry, publication.name, namingPictures),
                      };
                namingPictures.push({ id: identity.id, name: identity.name });
                return identity;
            });
            const signatures = publications.map((publication, index) => ({
                schema: SIGNATURE_SCHEMA,
                owner: operation.owner,
                documentType: operation.documentType,
                writerVersion: operation.writerVersion,
                sourceDigest: operation.sourceDigest,
                revision,
                groupId,
                frameId: publication.frameId,
                index,
                count: publications.length,
                publicationDigest: uploads[index].digest,
                rootUrl: rootRecord.parts[0].url,
                rootDigest: rootRecord.digest,
            }));
            const inlineGroups = new Map();
            uploads.forEach((upload, index) => {
                if (!upload.url.startsWith('data:image/svg+xml;base64,')) return;
                if (!inlineGroups.has(upload.url)) inlineGroups.set(upload.url, []);
                inlineGroups.get(upload.url).push(index);
            });
            const inlineUrls = new Map();
            for (const [url, indices] of inlineGroups) {
                const metadata = {
                    schema: 'entryroot.asset-document-inline-svg/2',
                    signature: signatures[indices[0]],
                    frames: indices.map((index) => ({
                        pictureId: identities[index].id,
                        frameId: publications[index].frameId,
                        index,
                    })),
                };
                inlineUrls.set(
                    url,
                    url.replace(';base64,', `;entryroot-document-v2=${encodeSignature(metadata)};base64,`),
                );
            }
            const models = publications.map((publication, index) => {
                return publicationModel(
                    { ...uploads[index], inlineDocumentUrl: inlineUrls.get(uploads[index].url) },
                    publication,
                    identities[index],
                    signatures[index],
                );
            });
            let pictures;
            if (mode === 'copy') {
                pictures = before.pictures.slice();
                const selectedIndex = pictures.findIndex((picture) => picture.id === currentPictureId);
                pictures.splice(selectedIndex < 0 ? pictures.length : selectedIndex + 1, 0, ...models);
            } else if (explicitTargets) {
                const replacements = new Map(
                    targetPictures.map((picture, index) => [picture.id, models[index]]),
                );
                pictures = before.pictures.map((picture) => replacements.get(picture.id) || picture);
            } else {
                pictures = [];
                let replacementIndex = 0;
                const lastTargetId = targetPictures.at(-1)?.id;
                for (const picture of before.pictures) {
                    if (!targetIds.has(picture.id)) {
                        pictures.push(picture);
                        continue;
                    }
                    if (replacementIndex < models.length) pictures.push(models[replacementIndex++]);
                    if (picture.id === lastTargetId) {
                        while (replacementIndex < models.length) {
                            pictures.push(models[replacementIndex++]);
                        }
                    }
                }
            }
            const currentFrameIndex = Math.max(
                0,
                targetPictures.findIndex((picture) => picture.id === currentPictureId),
            );
            const selectedPictureId =
                mode === 'copy'
                    ? models[0].id
                    : explicitTargets
                      ? before.selectedPictureId
                      : models[Math.min(currentFrameIndex, models.length - 1)].id;
            return {
                snapshot: cloneJson({ objectId: before.objectId, selectedPictureId, pictures }),
                models,
            };
        }

        async function inspectCurrent(operation, context) {
            const object = currentObject(context);
            const picture = object.selectedPicture;
            const inspection = await inspectPicture(picture, operation);
            return {
                schema: RESULT_SCHEMA,
                operation: 'inspectCurrent',
                item: resultItem(object, picture, inspection),
            };
        }

        async function listPictures(operation, context) {
            const object = currentObject(context);
            return {
                schema: RESULT_SCHEMA,
                operation: 'listPictures',
                items: object.pictures.map((picture) => ({
                    handle: handleFor(object.id, picture.id),
                    kind: 'entry.picture',
                    name: String(picture.name || ''),
                    mediaType: pictureMediaType(picture),
                    width: Math.max(0, Math.round(Number(picture.dimension?.width) || 0)),
                    height: Math.max(0, Math.round(Number(picture.dimension?.height) || 0)),
                })),
            };
        }

        async function readDocument(operation, context) {
            const object = currentObject(context);
            const picture = referenceFor(object, operation.handle);
            const inspection = await inspectPicture(picture, operation);
            readSnapshots.delete(operation.handle);
            const item = resultItem(object, picture, inspection);
            if (!inspection.managed) {
                return {
                    schema: RESULT_SCHEMA,
                    operation: 'read',
                    item,
                    document: null,
                    blobs: [],
                    publications: [item],
                    flatPublication: {
                        mediaType: pictureMediaType(picture),
                        base64: encodeBase64(inspection.bytes),
                    },
                };
            }
            const envelope = await readRoot(inspection.signature);
            const group = await managedGroup(object, inspection, operation);
            if (!group) {
                return {
                    schema: RESULT_SCHEMA,
                    operation: 'read',
                    item: { ...item, managed: false },
                    document: null,
                    blobs: [],
                    publications: [{ ...item, managed: false }],
                    flatPublication: {
                        mediaType: pictureMediaType(picture),
                        base64: encodeBase64(inspection.bytes),
                    },
                };
            }

            const publications = group.map((candidate) =>
                resultItem(object, candidate, {
                    managed: true,
                    signature: parseSignature(candidate),
                }),
            );

            if (readSnapshots.size >= 16) readSnapshots.delete(readSnapshots.keys().next().value);
            readSnapshots.set(operation.handle, {
                object,
                picture,
                version: pictureVersion(picture),
                owner: operation.owner,
                sourceDigest: operation.sourceDigest,
                documentType: operation.documentType,
                expires: now() + 60000,
                inspection,
                envelope,
                remaining: new Set(envelope.blobs.map((blob) => blob.digest)),
            });
            return {
                schema: RESULT_SCHEMA,
                operation: 'read',
                item,
                document: envelope.document,
                blobs: envelope.blobs.map(({ digest, mediaType, bytes }) => ({
                    digest,
                    mediaType,
                    bytes,
                })),
                publications,
                flatPublication: null,
            };
        }

        async function readBlob(operation, context) {
            const object = currentObject(context);
            const picture = referenceFor(object, operation.handle);
            const snapshot = readSnapshots.get(operation.handle);
            const reusable =
                snapshot &&
                snapshot.object === object &&
                snapshot.picture === picture &&
                snapshot.version === pictureVersion(picture) &&
                snapshot.expires >= now() &&
                snapshot.owner === operation.owner &&
                snapshot.sourceDigest === operation.sourceDigest &&
                snapshot.documentType === operation.documentType &&
                snapshot.remaining.has(operation.digest);
            if (snapshot && !reusable) readSnapshots.delete(operation.handle);
            const inspection = reusable ? snapshot.inspection : await inspectPicture(picture, operation);
            if (!inspection.managed) fail('ASSET_DOCUMENT_BLOB_MISSING');
            const envelope = reusable ? snapshot.envelope : await readRoot(inspection.signature);
            const reference = envelope.blobs.find((blob) => blob.digest === operation.digest);
            if (!reference) fail('ASSET_DOCUMENT_BLOB_MISSING');
            const restoredParts = [];
            for (const part of reference.parts) {
                const packed = await fetchBytes(
                    part.url,
                    MAX_HIDDEN_FILE_BYTES,
                    'ASSET_DOCUMENT_BLOB_MISSING',
                    'ASSET_DOCUMENT_BLOB_CORRUPT',
                );
                let restored;
                try {
                    restored = unpackSvgBlob(packed);
                } catch (error) {
                    fail(error.code || 'ASSET_DOCUMENT_BLOB_CORRUPT');
                }
                if (restored.length !== part.bytes || (await sha256Hex(restored)) !== part.digest) {
                    fail('ASSET_DOCUMENT_BLOB_CORRUPT');
                }
                restoredParts.push(restored);
            }
            const bytes = new Uint8Array(restoredParts.reduce((sum, part) => sum + part.length, 0));
            let cursor = 0;
            for (const part of restoredParts) {
                bytes.set(part, cursor);
                cursor += part.length;
            }
            if (bytes.length !== reference.bytes || (await sha256Hex(bytes)) !== reference.digest) {
                fail('ASSET_DOCUMENT_BLOB_CORRUPT');
            }
            if (reusable) {
                if (snapshot.version !== pictureVersion(picture))
                    fail('ASSET_DOCUMENT_ENTRY_CONTEXT_CHANGED');
                snapshot.remaining.delete(operation.digest);
                if (!snapshot.remaining.size) readSnapshots.delete(operation.handle);
            }
            return {
                schema: RESULT_SCHEMA,
                operation: 'readBlob',
                blob: {
                    digest: reference.digest,
                    mediaType: reference.mediaType,
                    bytes: reference.bytes,
                    base64: encodeBase64(bytes),
                },
            };
        }

        async function selectPublication(operation, context) {
            const object = currentObject(context);
            const picture = referenceFor(object, operation.handle);
            const Entry = getEntry();
            Entry.playground.selectPicture(picture);
            if (object.selectedPicture?.id !== picture.id) {
                fail('ASSET_DOCUMENT_ENTRY_OUTCOME_UNKNOWN');
            }
            const inspection = await inspectPicture(picture, operation);
            return {
                schema: RESULT_SCHEMA,
                operation: 'selectPublication',
                item: resultItem(object, picture, inspection),
            };
        }

        async function saveDocument(operation, context) {
            const Entry = getEntry();
            const object = currentObject(context);
            if (operation.storage !== undefined && !['uploaded', 'local'].includes(operation.storage)) {
                fail('ASSET_DOCUMENT_REQUEST_INVALID');
            }
            if (
                !Entry.engine?.isState?.('stop') ||
                !Entry.stateManager ||
                typeof Entry.generateHash !== 'function' ||
                !Array.isArray(operation.sourceBlobs) ||
                !Array.isArray(operation.publications) ||
                !operation.publications.length ||
                operation.publications.length > 64 ||
                !['update', 'copy'].includes(operation.mode)
            ) {
                fail('ASSET_DOCUMENT_ENTRY_BUSY');
            }
            const explicitTargets = operation.targetHandles !== undefined;
            if (
                explicitTargets &&
                (operation.mode !== 'update' ||
                    !Array.isArray(operation.targetHandles) ||
                    operation.targetHandles.length !== operation.publications.length ||
                    new Set(operation.targetHandles).size !== operation.targetHandles.length)
            ) {
                fail('ASSET_DOCUMENT_REQUEST_INVALID');
            }
            const documentCanonical = canonicalize(operation.document);
            const documentBytes = encoder.encode(documentCanonical);
            if (!documentBytes.length || documentBytes.length > MAX_ROOT_BYTES) {
                fail('ASSET_DOCUMENT_DOCUMENT_LIMIT');
            }
            const sourceRecords = operation.sourceBlobs.map((stageId) =>
                stagedRecord(stageId, operation, object, context),
            );
            const publicationRecords = operation.publications.map((publication) =>
                stagedRecord(publication.stageId, operation, object, context),
            );
            if (
                sourceRecords.some((record) => record.role !== 'source') ||
                publicationRecords.some((record) => record.role !== 'publication')
            ) {
                fail('ASSET_DOCUMENT_STAGE_ROLE_INVALID');
            }
            publicationRecords.forEach((record) => validateBytes(record.bytes, record.mediaType, true));
            const usedFragments = new Map();
            operation.publications.forEach((publication, index) => {
                const record = publicationRecords[index];
                if (
                    publication.fragmentId !== undefined &&
                    (record.mediaType !== 'image/svg+xml' ||
                        !/^[A-Za-z][A-Za-z0-9_-]{0,63}$/.test(publication.fragmentId))
                ) {
                    fail('ASSET_DOCUMENT_PUBLICATION_INVALID');
                }
                if (publication.fragmentId) {
                    const ids = decoder.decode(record.bytes).matchAll(/\bid\s*=\s*["']([^"']+)["']/g);
                    if (![...ids].some((match) => match[1] === publication.fragmentId)) {
                        fail('ASSET_DOCUMENT_FRAGMENT_MISSING');
                    }
                }
                const sameStage = usedFragments.get(publication.stageId) || [];
                if (
                    sameStage.length &&
                    (!publication.fragmentId ||
                        sameStage.some(
                            (item) =>
                                !item.fragmentId ||
                                item.fragmentId === publication.fragmentId ||
                                item.width !== publication.width ||
                                item.height !== publication.height,
                        ))
                ) {
                    fail('ASSET_DOCUMENT_PUBLICATION_DUPLICATE');
                }
                sameStage.push(publication);
                usedFragments.set(publication.stageId, sameStage);
            });
            const sourceBytes =
                sourceRecords.reduce((sum, record) => sum + record.bytes.length, 0) + documentBytes.length;
            if (sourceBytes > MAX_TOTAL_SOURCE_BYTES) fail('ASSET_DOCUMENT_DOCUMENT_LIMIT');

            const currentPicture = object.selectedPicture;
            const currentInspection = await inspectPicture(currentPicture, operation);
            const existingGroup = currentInspection.managed
                ? await managedGroup(object, currentInspection, operation)
                : null;
            const targetPictures = explicitTargets
                ? operation.targetHandles.map((handle) => referenceFor(object, handle))
                : operation.mode === 'copy'
                  ? []
                  : existingGroup || [currentPicture];
            if (explicitTargets) {
                const ids = new Set(targetPictures.map((picture) => picture.id));
                const groups = new Set(
                    targetPictures.map((picture) => parseSignature(picture)?.groupId).filter(Boolean),
                );
                if (
                    object.pictures.some(
                        (picture) => groups.has(parseSignature(picture)?.groupId) && !ids.has(picture.id),
                    )
                )
                    fail('ASSET_DOCUMENT_GROUP_PARTIAL');
            }
            const groupId =
                operation.mode === 'update' && existingGroup && !explicitTargets
                    ? currentInspection.signature.groupId
                    : randomUUID();
            const before = snapshotOf(Entry, object);
            const undoBefore = Entry.stateManager.getUndoStack().slice();
            const redoBefore = Array.isArray(Entry.stateManager.redoStack_)
                ? Entry.stateManager.redoStack_.slice()
                : [];

            const sourceReferences = [];
            const sourceDigests = new Set();
            for (const record of sourceRecords) {
                if (sourceDigests.has(record.digest)) continue;
                sourceDigests.add(record.digest);
                sourceReferences.push(await uploadHidden(record, operation.storage));
            }
            const revision = await sha256Hex(documentBytes);
            const envelope = {
                schema: DOCUMENT_SCHEMA,
                owner: operation.owner,
                documentType: operation.documentType,
                writerVersion: operation.writerVersion,
                sourceDigest: operation.sourceDigest,
                revision,
                document: JSON.parse(documentCanonical),
                blobs: sourceReferences,
            };
            const rootBytes = encoder.encode(canonicalize(envelope));
            if (rootBytes.length > MAX_ROOT_BYTES) fail('ASSET_DOCUMENT_DOCUMENT_LIMIT');
            const rootRecord = await uploadHidden(
                {
                    bytes: rootBytes,
                    digest: await sha256Hex(rootBytes),
                    mediaType: 'application/json',
                },
                operation.storage,
            );
            const uploads = await uploadPublications(
                publicationRecords,
                operation.publications,
                operation.storage,
            );

            const current = currentObject(context);
            if (
                current !== object ||
                !Entry.engine?.isState?.('stop') ||
                !sameReferences(Entry.stateManager.getUndoStack(), undoBefore) ||
                !sameReferences(Entry.stateManager.redoStack_ || [], redoBefore) ||
                (explicitTargets && canonicalize(snapshotOf(Entry, object)) !== canonicalize(before))
            ) {
                fail('ASSET_DOCUMENT_CONTEXT_CHANGED');
            }
            const built = buildAfterSnapshot({
                Entry,
                before,
                targetPictures,
                publications: operation.publications,
                uploads,
                rootRecord,
                revision,
                groupId,
                mode: operation.mode,
                currentPictureId: context.pictureId,
                operation,
                explicitTargets,
            });
            let mutationStarted = false;
            try {
                mutationStarted = true;
                applySnapshot(built.snapshot);
                Entry.stateManager.addCommand(
                    'entryrootAssetDocumentSave',
                    historyBridge,
                    historyBridge.restore,
                    before,
                    built.snapshot,
                );
                const stack = Entry.stateManager.getUndoStack();
                if (
                    stack.length !== undoBefore.length + 1 ||
                    !sameReferences(stack.slice(0, undoBefore.length), undoBefore) ||
                    object.pictures.length !== built.snapshot.pictures.length ||
                    object.pictures.some((picture, index) => picture.id !== built.snapshot.pictures[index].id)
                )
                    fail('ASSET_DOCUMENT_ENTRY_OUTCOME_UNKNOWN');
            } catch (error) {
                if (mutationStarted) {
                    try {
                        applySnapshot(before);
                    } catch {}
                    if (Array.isArray(Entry.stateManager.undoStack_)) {
                        Entry.stateManager.undoStack_.splice(
                            0,
                            Entry.stateManager.undoStack_.length,
                            ...undoBefore,
                        );
                    }
                    if (Array.isArray(Entry.stateManager.redoStack_)) {
                        Entry.stateManager.redoStack_.splice(
                            0,
                            Entry.stateManager.redoStack_.length,
                            ...redoBefore,
                        );
                    }
                }
                throw error;
            }
            for (const stageId of new Set([
                ...operation.sourceBlobs,
                ...operation.publications.map((publication) => publication.stageId),
            ]))
                stages.delete(stageId);
            const items = [];
            for (const model of built.models) {
                const picture = object.pictures.find((candidate) => candidate.id === model.id);
                items.push(
                    resultItem(object, picture, {
                        managed: true,
                        signature: parseSignature(picture),
                    }),
                );
            }
            return {
                schema: RESULT_SCHEMA,
                operation: 'save',
                revision,
                items,
            };
        }

        async function execute(operation, context) {
            validateOperation(operation);
            if (operation.operation === 'stageBlob') return stageBlob(operation, context);
            if (operation.operation === 'inspectCurrent') return inspectCurrent(operation, context);
            if (operation.operation === 'listPictures') return listPictures(operation, context);
            if (operation.operation === 'read') return readDocument(operation, context);
            if (operation.operation === 'readBlob') return readBlob(operation, context);
            if (operation.operation === 'selectPublication') {
                return selectPublication(operation, context);
            }
            if (operation.operation === 'save') return saveDocument(operation, context);
            fail('ASSET_DOCUMENT_OPERATION_UNSUPPORTED');
        }

        return Object.freeze({ execute });
    }

    return Object.freeze({ createRuntime });
});
