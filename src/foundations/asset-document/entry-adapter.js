'use strict';

(() => {
    const ENTRY_ORIGIN = 'https://playentry.org';
    const DOCUMENT_SCHEMA = 'entryroot.asset-document-instance/1';
    const RESULT_SCHEMA = 'entryroot.asset-document-result/1';
    const MARKER = '#entryroot-document-v1=';
    const HANDLE = /^asset:[0-9a-f-]{36}$/;
    const DIGEST = /^[0-9a-f]{64}$/;
    const MAX_DOCUMENT_BYTES = 1048576;
    const MAX_ENVELOPE_TEXT = 2097152;
    const MAX_ASSET_BYTES = 4194304;
    const MEDIA_BY_KIND = Object.freeze({
        'entry.picture': new Set(['image/png']),
    });
    const EXTENSION_BY_MEDIA = Object.freeze({
        'image/png': 'png',
    });
    const encoder = new TextEncoder();
    const decoder = new TextDecoder('utf-8', { fatal: true });
    const handlesByKey = new Map();
    const keysByHandle = new Map();
    let channel = null;
    let chain = Promise.resolve();

    function fail(code) {
        const error = new Error(code);
        error.code = code;
        throw error;
    }

    function exactObject(value, keys) {
        return Boolean(
            value &&
            typeof value === 'object' &&
            !Array.isArray(value) &&
            Object.keys(value).length === keys.length &&
            keys.every((key) => Object.hasOwn(value, key)),
        );
    }

    function canonicalize(value, seen = new Set()) {
        if (value === null || typeof value === 'boolean' || typeof value === 'string') {
            return JSON.stringify(value);
        }
        if (typeof value === 'number') {
            if (!Number.isFinite(value)) fail('ASSET_DOCUMENT_DOCUMENT_INVALID');
            return JSON.stringify(value);
        }
        if (!value || typeof value !== 'object' || seen.has(value)) {
            fail('ASSET_DOCUMENT_DOCUMENT_INVALID');
        }
        seen.add(value);
        let result;
        if (Array.isArray(value)) {
            result = `[${value.map((item) => canonicalize(item, seen)).join(',')}]`;
        } else {
            const prototype = Object.getPrototypeOf(value);
            if (prototype !== Object.prototype && prototype !== null) {
                fail('ASSET_DOCUMENT_DOCUMENT_INVALID');
            }
            result = `{${Object.keys(value)
                .sort()
                .map((key) => `${JSON.stringify(key)}:${canonicalize(value[key], seen)}`)
                .join(',')}}`;
        }
        seen.delete(value);
        return result;
    }

    async function sha256Hex(value) {
        const digest = await crypto.subtle.digest('SHA-256', encoder.encode(value));
        return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, '0')).join('');
    }

    function utf8ToBase64Url(value) {
        const bytes = encoder.encode(value);
        const chunks = [];
        for (let offset = 0; offset < bytes.length; offset += 32768) {
            chunks.push(String.fromCharCode(...bytes.subarray(offset, offset + 32768)));
        }
        return btoa(chunks.join('')).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
    }

    function base64UrlToUtf8(value) {
        if (typeof value !== 'string' || !/^[A-Za-z0-9_-]+$/.test(value) || value.length > MAX_ENVELOPE_TEXT)
            fail('ASSET_DOCUMENT_METADATA_INVALID');
        const padded = value.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (value.length % 4)) % 4);
        let binary;
        try {
            binary = atob(padded);
        } catch {
            fail('ASSET_DOCUMENT_METADATA_INVALID');
        }
        const bytes = Uint8Array.from(binary, (character) => character.charCodeAt(0));
        try {
            return decoder.decode(bytes);
        } catch {
            fail('ASSET_DOCUMENT_METADATA_INVALID');
        }
    }

    function keyOf(objectId, kind, assetId) {
        return `${objectId}\u0000${kind}\u0000${assetId}`;
    }

    function handleFor(objectId, kind, assetId) {
        const key = keyOf(objectId, kind, assetId);
        if (!handlesByKey.has(key)) {
            const handle = `asset:${crypto.randomUUID()}`;
            handlesByKey.set(key, handle);
            keysByHandle.set(handle, key);
        }
        return handlesByKey.get(key);
    }

    function currentObject(context) {
        if (
            !exactObject(context, ['objectId', 'sceneId']) ||
            typeof context.objectId !== 'string' ||
            !context.objectId
        ) {
            fail('ASSET_DOCUMENT_OBJECT_REQUIRED');
        }
        const Entry = globalThis.Entry;
        const selected = Entry?.container?.selectedObject || Entry?.playground?.object;
        const object = Entry?.container?.getObject?.(context.objectId);
        if (
            !Entry ||
            !object ||
            selected?.id !== context.objectId ||
            Entry.playground?.object?.id !== context.objectId
        ) {
            fail('ASSET_DOCUMENT_CONTEXT_CHANGED');
        }
        if (context.sceneId !== null && object.scene?.id !== context.sceneId) {
            fail('ASSET_DOCUMENT_CONTEXT_CHANGED');
        }
        return object;
    }

    async function envelopeFor(operation) {
        const documentCanonical = canonicalize(operation.document);
        if (encoder.encode(documentCanonical).byteLength > MAX_DOCUMENT_BYTES) {
            fail('ASSET_DOCUMENT_DOCUMENT_LIMIT');
        }
        const revision = await sha256Hex(documentCanonical);
        return {
            envelope: {
                schema: DOCUMENT_SCHEMA,
                owner: operation.owner,
                documentType: operation.documentType,
                writerVersion: operation.writerVersion,
                sourceDigest: operation.sourceDigest,
                revision,
                document: JSON.parse(documentCanonical),
            },
            revision,
        };
    }

    async function parseEnvelope(url) {
        if (typeof url !== 'string') return null;
        const index = url.lastIndexOf(MARKER);
        if (index < 0) return null;
        let envelope;
        try {
            envelope = JSON.parse(base64UrlToUtf8(url.slice(index + MARKER.length)));
        } catch {
            return null;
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
            ]) ||
            envelope.schema !== DOCUMENT_SCHEMA ||
            typeof envelope.owner !== 'string' ||
            !envelope.owner ||
            typeof envelope.documentType !== 'string' ||
            !envelope.documentType ||
            typeof envelope.writerVersion !== 'string' ||
            typeof envelope.sourceDigest !== 'string' ||
            !DIGEST.test(envelope.sourceDigest) ||
            typeof envelope.revision !== 'string' ||
            !DIGEST.test(envelope.revision) ||
            !envelope.document ||
            typeof envelope.document !== 'object' ||
            Array.isArray(envelope.document)
        )
            return null;
        try {
            const canonical = canonicalize(envelope.document);
            if (
                encoder.encode(canonical).byteLength > MAX_DOCUMENT_BYTES ||
                (await sha256Hex(canonical)) !== envelope.revision
            )
                return null;
        } catch {
            return null;
        }
        return envelope;
    }

    function assetsOf(object) {
        return (object.pictures || []).map((asset) => ({ kind: 'entry.picture', asset }));
    }

    function metadataUrlOf(asset) {
        if (typeof asset.thumbUrl === 'string' && asset.thumbUrl.includes(MARKER)) {
            return asset.thumbUrl;
        }
        return asset.fileurl;
    }

    function referenceFor(object, handle) {
        if (typeof handle !== 'string' || !HANDLE.test(handle)) {
            fail('ASSET_DOCUMENT_HANDLE_INVALID');
        }
        const expectedKey = keysByHandle.get(handle);
        if (!expectedKey) fail('ASSET_DOCUMENT_HANDLE_STALE');
        const found = assetsOf(object).find(
            ({ kind, asset }) => keyOf(object.id, kind, asset.id) === expectedKey,
        );
        if (!found) fail('ASSET_DOCUMENT_HANDLE_STALE');
        return found;
    }

    function resultItem(object, kind, asset, envelope) {
        return {
            handle: handleFor(object.id, kind, asset.id),
            kind,
            name: String(asset.name || ''),
            revision: envelope.revision,
            writerVersion: envelope.writerVersion,
        };
    }

    async function listDocuments(operation, context) {
        const object = currentObject(context);
        const items = [];
        for (const { kind, asset } of assetsOf(object)) {
            const envelope = await parseEnvelope(metadataUrlOf(asset));
            if (
                !envelope ||
                envelope.owner !== operation.owner ||
                envelope.documentType !== operation.documentType
            )
                continue;
            items.push(resultItem(object, kind, asset, envelope));
        }
        return { schema: RESULT_SCHEMA, operation: 'list', items };
    }

    async function readDocument(operation, context) {
        const object = currentObject(context);
        const { kind, asset } = referenceFor(object, operation.handle);
        const envelope = await parseEnvelope(metadataUrlOf(asset));
        if (
            !envelope ||
            envelope.owner !== operation.owner ||
            envelope.documentType !== operation.documentType
        ) {
            fail('ASSET_DOCUMENT_HANDLE_STALE');
        }
        return {
            schema: RESULT_SCHEMA,
            operation: 'read',
            item: resultItem(object, kind, asset, envelope),
            document: envelope.document,
        };
    }

    function decodeAssetBytes(base64) {
        if (
            typeof base64 !== 'string' ||
            base64.length < 4 ||
            base64.length > 5592408 ||
            !/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(base64)
        ) {
            fail('ASSET_DOCUMENT_ASSET_INVALID');
        }
        let binary;
        try {
            binary = atob(base64);
        } catch {
            fail('ASSET_DOCUMENT_ASSET_INVALID');
        }
        if (!binary.length || binary.length > MAX_ASSET_BYTES) {
            fail('ASSET_DOCUMENT_ASSET_LIMIT');
        }
        return Uint8Array.from(binary, (character) => character.charCodeAt(0));
    }

    function baseAssetUrl(asset) {
        return `data:${asset.mediaType};base64,${asset.base64}`;
    }

    function loadImage(url) {
        return new Promise((resolve, reject) => {
            const image = new Image();
            const timer = setTimeout(() => reject(new Error('ASSET_DOCUMENT_IMAGE_TIMEOUT')), 5000);
            image.onload = () => {
                clearTimeout(timer);
                resolve({ width: image.naturalWidth, height: image.naturalHeight });
            };
            image.onerror = () => {
                clearTimeout(timer);
                reject(new Error('ASSET_DOCUMENT_IMAGE_INVALID'));
            };
            image.src = url;
        });
    }

    async function validateAsset(asset) {
        if (
            !asset ||
            typeof asset !== 'object' ||
            Array.isArray(asset) ||
            !MEDIA_BY_KIND[asset.kind]?.has(asset.mediaType) ||
            typeof asset.name !== 'string' ||
            !asset.name ||
            typeof asset.base64 !== 'string' ||
            !asset.base64
        ) {
            fail('ASSET_DOCUMENT_ASSET_INVALID');
        }
        const bytes = decodeAssetBytes(asset.base64);
        const url = baseAssetUrl(asset);
        if (
            !exactObject(asset, ['kind', 'name', 'mediaType', 'base64', 'width', 'height']) ||
            asset.name.length > 80 ||
            !Number.isInteger(asset.width) ||
            asset.width < 1 ||
            asset.width > 8192 ||
            !Number.isInteger(asset.height) ||
            asset.height < 1 ||
            asset.height > 8192 ||
            ![137, 80, 78, 71, 13, 10, 26, 10].every((value, index) => bytes[index] === value)
        ) {
            fail('ASSET_DOCUMENT_ASSET_INVALID');
        }
        const dimensions = await loadImage(url);
        if (dimensions.width !== asset.width || dimensions.height !== asset.height) {
            fail('ASSET_DOCUMENT_DIMENSION_MISMATCH');
        }
        return { bytes, url };
    }

    function uploadedFileName(asset) {
        return `entryroot-asset.${EXTENSION_BY_MEDIA[asset.mediaType]}`;
    }

    async function uploadAsset(asset, bytes) {
        const form = new FormData();
        form.append('type', 'user');
        form.append(
            'uploadFile0',
            new File([bytes], uploadedFileName(asset), {
                type: asset.mediaType,
            }),
        );
        let response;
        try {
            response = await fetch('/rest/picture/upload', {
                method: 'POST',
                credentials: 'same-origin',
                body: form,
            });
        } catch {
            fail('ASSET_DOCUMENT_UPLOAD_FAILED');
        }
        if (!response.ok) fail('ASSET_DOCUMENT_UPLOAD_FAILED');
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
            (record._id !== undefined && typeof record._id !== 'string')
        ) {
            fail('ASSET_DOCUMENT_UPLOAD_RESPONSE_INVALID');
        }
        if (
            !record.dimension ||
            typeof record.dimension !== 'object' ||
            !Number.isFinite(record.dimension.width) ||
            !Number.isFinite(record.dimension.height) ||
            record.dimension.width !== asset.width ||
            record.dimension.height !== asset.height ||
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

    function rollbackPublication(Entry, object, kind, assetId, historyBefore, redoBefore) {
        try {
            if (object.getPicture?.(assetId)) object.removePicture(assetId);
        } catch {}
        if (Array.isArray(Entry.stateManager?.undoStack_)) {
            Entry.stateManager.undoStack_.splice(historyBefore.length);
        }
        if (Array.isArray(Entry.stateManager?.redoStack_)) {
            Entry.stateManager.redoStack_ = redoBefore;
        }
    }

    async function publishDocument(operation, context) {
        const Entry = globalThis.Entry;
        const objectBeforeUpload = currentObject(context);
        if (
            !Entry.engine?.isState?.('stop') ||
            !Entry.stateManager ||
            typeof Entry.do !== 'function' ||
            typeof Entry.generateHash !== 'function'
        ) {
            fail('ASSET_DOCUMENT_ENTRY_BUSY');
        }
        const validated = await validateAsset(operation.asset);
        const { envelope, revision } = await envelopeFor(operation);
        const uploaded = await uploadAsset(operation.asset, validated.bytes);
        const object = currentObject(context);
        if (object !== objectBeforeUpload || !Entry.engine?.isState?.('stop')) {
            fail('ASSET_DOCUMENT_CONTEXT_CHANGED');
        }
        const metadata = `${MARKER}${utf8ToBase64Url(canonicalize(envelope))}`;
        const id = Entry.generateHash();
        const kind = operation.asset.kind;
        const model = {
            _id: uploaded._id,
            id,
            name: operation.asset.name,
            filename: uploaded.filename,
            fileurl: picturePath(uploaded, 'image'),
            thumbUrl: `${picturePath(uploaded, 'thumb')}${metadata}`,
            imageType: uploaded.imageType,
            dimension: {
                width: uploaded.dimension.width,
                height: uploaded.dimension.height,
            },
        };
        const metadataUrl = model.thumbUrl;
        const historyBefore = Entry.stateManager.getUndoStack();
        const redoBefore = Entry.stateManager.redoStack_.slice();
        try {
            Entry.playground.addPicture(model, false, true);
            const stack = Entry.stateManager.getUndoStack();
            const inserted = object.getPicture?.(id);
            const expectedType = Entry.STATIC?.COMMAND_TYPES?.objectAddPicture;
            if (
                !inserted ||
                stack.length !== historyBefore.length + 1 ||
                historyBefore.some((state, index) => stack[index] !== state) ||
                stack.at(-1)?.message !== expectedType ||
                inserted.thumbUrl !== metadataUrl
            ) {
                rollbackPublication(Entry, object, kind, id, historyBefore, redoBefore);
                fail('ASSET_DOCUMENT_ENTRY_OUTCOME_UNKNOWN');
            }
            const item = resultItem(object, kind, inserted, envelope);
            return {
                schema: RESULT_SCHEMA,
                operation: 'publish',
                item: { ...item, revision },
            };
        } catch (error) {
            const exists = object.getPicture?.(id);
            if (exists || Entry.stateManager.getUndoStack().length !== historyBefore.length) {
                rollbackPublication(Entry, object, kind, id, historyBefore, redoBefore);
            }
            throw error;
        }
    }

    function validateOperation(operation) {
        if (
            !operation ||
            typeof operation !== 'object' ||
            Array.isArray(operation) ||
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
        if (
            operation.operation === 'list' &&
            exactObject(operation, ['operation', 'documentType', 'owner', 'writerVersion', 'sourceDigest'])
        )
            return;
        if (
            operation.operation === 'read' &&
            exactObject(operation, [
                'operation',
                'documentType',
                'handle',
                'owner',
                'writerVersion',
                'sourceDigest',
            ]) &&
            typeof operation.handle === 'string' &&
            HANDLE.test(operation.handle)
        )
            return;
        if (
            operation.operation === 'publish' &&
            exactObject(operation, [
                'operation',
                'documentType',
                'document',
                'asset',
                'owner',
                'writerVersion',
                'sourceDigest',
            ])
        )
            return;
        fail('ASSET_DOCUMENT_REQUEST_INVALID');
    }

    async function execute(operation, context) {
        if (operation?.contractVersion === '2') {
            const runtime = globalThis.__entryRootAssetDocumentV2;
            if (!runtime || typeof runtime.execute !== 'function') {
                fail('ASSET_DOCUMENT_V2_RUNTIME_UNAVAILABLE');
            }
            return runtime.execute(operation, context);
        }
        validateOperation(operation);
        const legacyContext = {
            objectId: context?.objectId ?? null,
            sceneId: context?.sceneId ?? null,
        };
        if (operation.operation === 'list') return listDocuments(operation, legacyContext);
        if (operation.operation === 'read') return readDocument(operation, legacyContext);
        return publishDocument(operation, legacyContext);
    }

    function respond(requestId, ok, value) {
        if (!channel) return;
        window.postMessage(
            ok
                ? {
                      kind: 'entryroot.asset-document.response',
                      channel,
                      requestId,
                      ok: true,
                      result: value,
                  }
                : {
                      kind: 'entryroot.asset-document.response',
                      channel,
                      requestId,
                      ok: false,
                      code:
                          typeof value?.code === 'string'
                              ? value.code
                              : typeof value?.message === 'string'
                                ? value.message
                                : 'ASSET_DOCUMENT_ENTRY_FAILED',
                  },
            ENTRY_ORIGIN,
        );
    }

    window.addEventListener('message', (event) => {
        const message = event.data;
        if (
            event.source !== window ||
            event.origin !== ENTRY_ORIGIN ||
            !message ||
            typeof message !== 'object' ||
            Array.isArray(message)
        )
            return;
        if (
            message.kind === 'entryroot.asset-document.bind' &&
            typeof message.channel === 'string' &&
            /^[0-9a-f-]{36}$/.test(message.channel)
        ) {
            channel = message.channel;
            return;
        }
        if (
            message.kind !== 'entryroot.asset-document.request' ||
            message.channel !== channel ||
            typeof message.requestId !== 'string' ||
            !message.operation ||
            !message.context
        )
            return;
        chain = chain.then(async () => {
            try {
                respond(message.requestId, true, await execute(message.operation, message.context));
                document.documentElement.dataset.entryrootAssetDocumentCode = '';
            } catch (error) {
                document.documentElement.dataset.entryrootAssetDocumentCode =
                    error.code || error.message || 'ASSET_DOCUMENT_ENTRY_FAILED';
                respond(message.requestId, false, error);
            }
        });
    });
})();
