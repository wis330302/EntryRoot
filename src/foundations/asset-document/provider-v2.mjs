'use strict';

import { canonicalizeJson } from '../../foundation/admission.mjs';

export const ASSET_DOCUMENT_PROFILE_V2 = 'entryroot.asset-document/2';

const FOUNDATION_ID = 'org.entryroot.foundation.asset-document';
const HOST_ACTION_SCHEMA = 'entryroot.foundation-host-action/1';
const RESULT_SCHEMA = 'entryroot.asset-document-result/2';
const ID = /^[a-z][a-z0-9]*(?:[._-][a-z0-9][a-z0-9_-]*)*$/;
const LOCALE = /^[a-z]{2,3}(?:-[A-Z]{2})?$/;
const HANDLE = /^asset:[0-9a-f-]{36}$/;
const STAGE = /^stage:[0-9a-f-]{36}$/;
const DIGEST = /^[0-9a-f]{64}$/;
const PUBLICATION_MEDIA = new Set(['image/png', 'image/svg+xml']);
const BLOB_MEDIA = new Set(['application/json', 'application/octet-stream', 'image/png', 'image/svg+xml']);
const MAX_DOCUMENT_BYTES = 1048576;
const MAX_BLOB_BYTES = 3145728;
const MAX_PUBLICATION_BYTES = 4194304;
const MAX_MESSAGE_BYTES = 8388608;
const MAX_PUBLICATIONS = 64;
const MAX_SOURCE_BLOBS = 128;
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

function labelsOf(value) {
    if (!value || typeof value !== 'object' || Array.isArray(value)) {
        fail('ASSET_DOCUMENT_LABELS_INVALID');
    }
    const entries = Object.entries(value);
    if (
        !entries.length ||
        entries.length > 8 ||
        entries.some(
            ([locale, label]) =>
                !LOCALE.test(locale) || typeof label !== 'string' || label.length < 1 || label.length > 80,
        )
    )
        fail('ASSET_DOCUMENT_LABELS_INVALID');
    return Object.fromEntries(entries.sort(([left], [right]) => left.localeCompare(right, 'en')));
}

function localeLabel(labels) {
    return labels.ko || labels.en || Object.values(labels)[0];
}

function deepFreeze(value) {
    if (value && typeof value === 'object' && !Object.isFrozen(value)) {
        Object.freeze(value);
        for (const item of Object.values(value)) deepFreeze(item);
    }
    return value;
}

function cloneJson(value, code, maximum = MAX_DOCUMENT_BYTES) {
    let serialized;
    try {
        serialized = canonicalizeJson(value);
    } catch {
        fail(code);
    }
    if (encoder.encode(serialized).byteLength > maximum) {
        fail(code === 'ASSET_DOCUMENT_DOCUMENT_INVALID' ? 'ASSET_DOCUMENT_DOCUMENT_LIMIT' : code);
    }
    return JSON.parse(serialized);
}

function validBase64(value) {
    if (typeof value !== 'string' || value.length < 4 || value.length % 4 !== 0) return false;
    const padding = value.endsWith('==') ? 2 : value.endsWith('=') ? 1 : 0;
    const contentLength = value.length - padding;
    for (let index = 0; index < contentLength; index += 1) {
        const code = value.charCodeAt(index);
        const allowed =
            (code >= 65 && code <= 90) ||
            (code >= 97 && code <= 122) ||
            (code >= 48 && code <= 57) ||
            code === 43 ||
            code === 47;
        if (!allowed) return false;
    }
    for (let index = contentLength; index < value.length; index += 1) {
        if (value.charCodeAt(index) !== 61) return false;
    }
    return true;
}

function decodeBase64(value, maximum = MAX_BLOB_BYTES) {
    if (
        typeof value !== 'string' ||
        value.length < 4 ||
        value.length > Math.ceil(maximum / 3) * 4 + 8 ||
        !validBase64(value)
    ) {
        fail('ASSET_DOCUMENT_BLOB_INVALID');
    }
    let binary;
    try {
        binary = atob(value);
    } catch {
        fail('ASSET_DOCUMENT_BLOB_INVALID');
    }
    if (!binary.length || binary.length > maximum) fail('ASSET_DOCUMENT_BLOB_LIMIT');
    return Uint8Array.from(binary, (character) => character.charCodeAt(0));
}

function xmlName(token) {
    const match = /^<\/?\s*([A-Za-z_][A-Za-z0-9_.:-]*)/.exec(token);
    return match?.[1] || null;
}

function validSvgText(text) {
    if (
        !/^\s*<svg(?:\s|>)/i.test(text) ||
        !/<\/svg>\s*$/i.test(text) ||
        /<!DOCTYPE|<!ENTITY|<script(?:\s|>)/i.test(text)
    )
        return false;
    const stack = [];
    let index = 0;
    while (index < text.length) {
        const start = text.indexOf('<', index);
        if (start < 0) break;
        if (text.startsWith('<!--', start)) {
            const end = text.indexOf('-->', start + 4);
            if (end < 0) return false;
            index = end + 3;
            continue;
        }
        let end = start + 1;
        let quote = '';
        for (; end < text.length; end += 1) {
            const character = text[end];
            if (quote) {
                if (character === quote) quote = '';
            } else if (character === '"' || character === "'") quote = character;
            else if (character === '>') break;
        }
        if (end >= text.length || quote) return false;
        const token = text.slice(start, end + 1);
        index = end + 1;
        if (/^<\?|^<!\[CDATA\[/i.test(token)) continue;
        const name = xmlName(token);
        if (!name) return false;
        if (/^<\//.test(token)) {
            if (stack.pop() !== name) return false;
        } else if (!/\/\s*>$/.test(token)) stack.push(name);
    }
    return stack.length === 0;
}

function validateBlob(mediaType, base64, role = 'source') {
    if (
        !['source', 'publication'].includes(role) ||
        typeof mediaType !== 'string' ||
        !(role === 'publication' ? PUBLICATION_MEDIA : BLOB_MEDIA).has(mediaType)
    ) {
        fail('ASSET_DOCUMENT_BLOB_INVALID');
    }
    const bytes = decodeBase64(base64, role === 'publication' ? MAX_PUBLICATION_BYTES : MAX_BLOB_BYTES);
    if (
        mediaType === 'image/png' &&
        ![137, 80, 78, 71, 13, 10, 26, 10].every((value, index) => bytes[index] === value)
    ) {
        fail('ASSET_DOCUMENT_BLOB_SIGNATURE_INVALID');
    }
    if (mediaType === 'image/svg+xml' || mediaType === 'application/json') {
        let text;
        try {
            text = decoder.decode(bytes);
        } catch {
            fail('ASSET_DOCUMENT_BLOB_INVALID');
        }
        if (mediaType === 'image/svg+xml' && !validSvgText(text)) {
            fail('ASSET_DOCUMENT_BLOB_SIGNATURE_INVALID');
        }
        if (mediaType === 'application/json') {
            try {
                JSON.parse(text);
            } catch {
                fail('ASSET_DOCUMENT_BLOB_SIGNATURE_INVALID');
            }
        }
    }
    return { role, mediaType, base64, bytes: bytes.byteLength };
}

export function validateResourceV2(data) {
    if (
        !exactObject(data, ['documentTypes']) ||
        !Array.isArray(data.documentTypes) ||
        !data.documentTypes.length ||
        data.documentTypes.length > 32
    ) {
        fail('ASSET_DOCUMENT_RESOURCE_INVALID');
    }
    const ids = new Set();
    return {
        documentTypes: data.documentTypes
            .map((item) => {
                if (
                    !exactObject(item, ['id', 'labels', 'publications']) ||
                    typeof item.id !== 'string' ||
                    item.id.length > 64 ||
                    !ID.test(item.id) ||
                    ids.has(item.id) ||
                    !Array.isArray(item.publications) ||
                    item.publications.length !== 1 ||
                    item.publications[0] !== 'entry.picture'
                ) {
                    fail(ids.has(item?.id) ? 'ASSET_DOCUMENT_TYPE_DUPLICATE' : 'ASSET_DOCUMENT_TYPE_INVALID');
                }
                ids.add(item.id);
                return {
                    id: item.id,
                    labels: labelsOf(item.labels),
                    publications: ['entry.picture'],
                };
            })
            .sort((left, right) => left.id.localeCompare(right.id, 'en')),
    };
}

function resourceFor(admitted) {
    return admitted?.normalizedDocument?.resources?.find(
        (item) => item.foundation === FOUNDATION_ID && item.profile === ASSET_DOCUMENT_PROFILE_V2,
    );
}

function documentTypeFor(admitted, id) {
    if (typeof id !== 'string') fail('ASSET_DOCUMENT_REQUEST_INVALID');
    const result = resourceFor(admitted)?.data?.documentTypes?.find((item) => item.id === id);
    if (!result) fail('ASSET_DOCUMENT_TYPE_NOT_DECLARED');
    return result;
}

function hostAction(admitted, operation) {
    const packageData = admitted.normalizedDocument.package;
    return deepFreeze({
        schema: HOST_ACTION_SCHEMA,
        foundation: FOUNDATION_ID,
        responseLimitBytes: MAX_MESSAGE_BYTES,
        ...(operation.operation === 'save' ? { userWorkMutation: true } : {}),
        operation: {
            ...operation,
            contractVersion: '2',
            owner: packageData.id,
            writerVersion: packageData.version,
            sourceDigest: admitted.sourceDigest,
        },
    });
}

function publicationOf(value) {
    if (
        !exactObject(value, ['stageId', 'frameId', 'name', 'width', 'height'], ['fragmentId']) ||
        typeof value.stageId !== 'string' ||
        !STAGE.test(value.stageId) ||
        typeof value.frameId !== 'string' ||
        value.frameId.length > 64 ||
        !ID.test(value.frameId) ||
        typeof value.name !== 'string' ||
        value.name.length < 1 ||
        value.name.length > 80 ||
        !Number.isInteger(value.width) ||
        value.width < 1 ||
        value.width > 8192 ||
        !Number.isInteger(value.height) ||
        value.height < 1 ||
        value.height > 8192 ||
        (value.fragmentId !== undefined &&
            (typeof value.fragmentId !== 'string' || !/^[A-Za-z][A-Za-z0-9_-]{0,63}$/.test(value.fragmentId)))
    ) {
        fail('ASSET_DOCUMENT_PUBLICATION_INVALID');
    }
    return { ...value };
}

function validateSave(data, admitted, type) {
    if (
        !exactObject(
            data,
            ['operation', 'documentType', 'mode', 'document', 'sourceBlobs', 'publications'],
            ['targetHandles', 'storage'],
        ) ||
        !['update', 'copy'].includes(data.mode) ||
        (data.storage !== undefined && !['uploaded', 'local'].includes(data.storage)) ||
        !data.document ||
        typeof data.document !== 'object' ||
        Array.isArray(data.document) ||
        !Array.isArray(data.sourceBlobs) ||
        data.sourceBlobs.length > MAX_SOURCE_BLOBS ||
        data.sourceBlobs.some((id) => typeof id !== 'string' || !STAGE.test(id)) ||
        new Set(data.sourceBlobs).size !== data.sourceBlobs.length ||
        !Array.isArray(data.publications) ||
        !data.publications.length ||
        data.publications.length > MAX_PUBLICATIONS ||
        (data.targetHandles !== undefined &&
            (data.mode !== 'update' ||
                !Array.isArray(data.targetHandles) ||
                data.targetHandles.length !== data.publications.length ||
                data.targetHandles.some((handle) => typeof handle !== 'string' || !HANDLE.test(handle)) ||
                new Set(data.targetHandles).size !== data.targetHandles.length))
    ) {
        fail('ASSET_DOCUMENT_REQUEST_INVALID');
    }
    const publications = data.publications.map(publicationOf);
    const stageIds = publications.map((item) => item.stageId);
    if (new Set(publications.map((item) => item.frameId)).size !== publications.length) {
        fail('ASSET_DOCUMENT_PUBLICATION_DUPLICATE');
    }
    for (const stageId of new Set(stageIds)) {
        const shared = publications.filter((item) => item.stageId === stageId);
        if (
            shared.length > 1 &&
            (shared.some((item) => !item.fragmentId) ||
                new Set(shared.map((item) => item.fragmentId)).size !== shared.length ||
                shared.some((item) => item.width !== shared[0].width || item.height !== shared[0].height))
        ) {
            fail('ASSET_DOCUMENT_PUBLICATION_DUPLICATE');
        }
    }
    return hostAction(admitted, {
        operation: 'save',
        documentType: type.id,
        mode: data.mode,
        document: cloneJson(data.document, 'ASSET_DOCUMENT_DOCUMENT_INVALID'),
        sourceBlobs: data.sourceBlobs.slice(),
        publications,
        ...(data.storage === undefined ? {} : { storage: data.storage }),
        ...(data.targetHandles === undefined ? {} : { targetHandles: data.targetHandles.slice() }),
    });
}

export function handleRequestV2(request, admitted) {
    if (
        !exactObject(request, ['foundation', 'profile', 'data']) ||
        request.foundation !== FOUNDATION_ID ||
        request.profile !== ASSET_DOCUMENT_PROFILE_V2 ||
        !request.data ||
        typeof request.data !== 'object' ||
        Array.isArray(request.data) ||
        typeof request.data.operation !== 'string'
    )
        fail('ASSET_DOCUMENT_REQUEST_INVALID');
    const data = request.data;
    const type = documentTypeFor(admitted, data.documentType);
    if (data.operation === 'inspectCurrent' && exactObject(data, ['operation', 'documentType'])) {
        return hostAction(admitted, { operation: 'inspectCurrent', documentType: type.id });
    }
    if (data.operation === 'listPictures' && exactObject(data, ['operation', 'documentType'])) {
        return hostAction(admitted, { operation: 'listPictures', documentType: type.id });
    }
    if (
        data.operation === 'read' &&
        exactObject(data, ['operation', 'documentType', 'handle']) &&
        typeof data.handle === 'string' &&
        HANDLE.test(data.handle)
    ) {
        return hostAction(admitted, {
            operation: 'read',
            documentType: type.id,
            handle: data.handle,
        });
    }
    if (
        data.operation === 'stageBlob' &&
        exactObject(data, ['operation', 'documentType', 'mediaType', 'base64'], ['role'])
    ) {
        return hostAction(admitted, {
            operation: 'stageBlob',
            documentType: type.id,
            blob: validateBlob(data.mediaType, data.base64, data.role || 'source'),
        });
    }
    if (data.operation === 'save') return validateSave(data, admitted, type);
    if (
        data.operation === 'readBlob' &&
        exactObject(data, ['operation', 'documentType', 'handle', 'digest']) &&
        typeof data.handle === 'string' &&
        HANDLE.test(data.handle) &&
        typeof data.digest === 'string' &&
        DIGEST.test(data.digest)
    ) {
        return hostAction(admitted, {
            operation: 'readBlob',
            documentType: type.id,
            handle: data.handle,
            digest: data.digest,
        });
    }
    if (
        data.operation === 'selectPublication' &&
        exactObject(data, ['operation', 'documentType', 'handle']) &&
        typeof data.handle === 'string' &&
        HANDLE.test(data.handle)
    ) {
        return hostAction(admitted, {
            operation: 'selectPublication',
            documentType: type.id,
            handle: data.handle,
        });
    }
    fail('ASSET_DOCUMENT_OPERATION_UNSUPPORTED');
}

export function resourceLedgerV2(data) {
    return { documentTypes: data.documentTypes.length, publicationKinds: 1 };
}

export function summarizeResourceV2(data) {
    return {
        foundation: FOUNDATION_ID,
        profile: ASSET_DOCUMENT_PROFILE_V2,
        documentTypes: data.documentTypes.map((item) => ({
            id: item.id,
            label: localeLabel(item.labels),
            publications: item.publications,
        })),
    };
}

export function reviewResourceV2(data) {
    return [
        {
            title: '작품에 보관할 편집 원본과 모양',
            items: data.documentTypes.map(
                (item) => `${localeLabel(item.labels)} · PNG/SVG · 최대 ${MAX_PUBLICATIONS}프레임`,
            ),
        },
        {
            title: '저장 동작',
            items: [
                '발행물과 편집 원본을 모두 확인한 뒤 모양 목록을 한 번에 갱신합니다.',
                '저장 한 번은 Entry 되돌리기 한 번으로 복구됩니다.',
            ],
        },
    ];
}

export const ASSET_DOCUMENT_V2_LIMITS = Object.freeze({
    maxBlobBytes: MAX_BLOB_BYTES,
    maxPublicationBytes: MAX_PUBLICATION_BYTES,
    maxDocumentBytes: MAX_DOCUMENT_BYTES,
    maxPublications: MAX_PUBLICATIONS,
    maxSourceBlobs: MAX_SOURCE_BLOBS,
    maxMessageBytes: MAX_MESSAGE_BYTES,
});

export const ASSET_DOCUMENT_V2_PUBLICATION_MEDIA = PUBLICATION_MEDIA;
export const ASSET_DOCUMENT_V2_RESULT_SCHEMA = RESULT_SCHEMA;
