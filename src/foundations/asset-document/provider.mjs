'use strict';

import { canonicalizeJson } from '../../foundation/admission.mjs';
import {
    ASSET_DOCUMENT_PROFILE_V2,
    handleRequestV2,
    resourceLedgerV2,
    reviewResourceV2,
    summarizeResourceV2,
    validateResourceV2,
} from './provider-v2.mjs';

export { ASSET_DOCUMENT_PROFILE_V2 } from './provider-v2.mjs';

export const ASSET_DOCUMENT_FOUNDATION_ID = 'org.entryroot.foundation.asset-document';
export const ASSET_DOCUMENT_API_VERSION = '1';
export const ASSET_DOCUMENT_PROFILE = 'entryroot.asset-document/1';

const HOST_ACTION_SCHEMA = 'entryroot.foundation-host-action/1';
const RESULT_SCHEMA = 'entryroot.asset-document-result/1';
const ID = /^[a-z][a-z0-9]*(?:[._-][a-z0-9][a-z0-9_-]*)*$/;
const LOCALE = /^[a-z]{2,3}(?:-[A-Z]{2})?$/;
const HANDLE = /^asset:[0-9a-f-]{36}$/;
const PUBLICATION_KINDS = new Set(['entry.picture']);
const MEDIA_BY_KIND = Object.freeze({
    'entry.picture': new Set(['image/png']),
});
const MAX_DOCUMENT_BYTES = 1048576;
const MAX_ASSET_BYTES = 4194304;
const MAX_MESSAGE_BYTES = 8388608;
const encoder = new TextEncoder();

function resourceError(code) {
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
        resourceError('ASSET_DOCUMENT_LABELS_INVALID');
    }
    const entries = Object.entries(value);
    if (
        !entries.length ||
        entries.length > 8 ||
        entries.some(
            ([locale, label]) =>
                !LOCALE.test(locale) || typeof label !== 'string' || label.length < 1 || label.length > 80,
        )
    ) {
        resourceError('ASSET_DOCUMENT_LABELS_INVALID');
    }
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

function cloneJson(value, code, maxBytes = MAX_DOCUMENT_BYTES) {
    let serialized;
    try {
        serialized = canonicalizeJson(value);
    } catch {
        resourceError(code);
    }
    if (encoder.encode(serialized).byteLength > maxBytes) {
        resourceError(code === 'ASSET_DOCUMENT_DOCUMENT_INVALID' ? 'ASSET_DOCUMENT_DOCUMENT_LIMIT' : code);
    }
    return JSON.parse(serialized);
}

function validateData(data) {
    if (
        !exactObject(data, ['documentTypes']) ||
        !Array.isArray(data.documentTypes) ||
        !data.documentTypes.length ||
        data.documentTypes.length > 32
    ) {
        resourceError('ASSET_DOCUMENT_RESOURCE_INVALID');
    }
    const ids = new Set();
    const documentTypes = data.documentTypes
        .map((item) => {
            if (
                !exactObject(item, ['id', 'labels', 'publications']) ||
                typeof item.id !== 'string' ||
                item.id.length > 64 ||
                !ID.test(item.id) ||
                ids.has(item.id) ||
                !Array.isArray(item.publications) ||
                !item.publications.length ||
                item.publications.length > PUBLICATION_KINDS.size ||
                item.publications.some((kind) => typeof kind !== 'string' || !PUBLICATION_KINDS.has(kind)) ||
                new Set(item.publications).size !== item.publications.length
            ) {
                resourceError(
                    ids.has(item?.id) ? 'ASSET_DOCUMENT_TYPE_DUPLICATE' : 'ASSET_DOCUMENT_TYPE_INVALID',
                );
            }
            ids.add(item.id);
            return {
                id: item.id,
                labels: labelsOf(item.labels),
                publications: item.publications
                    .slice()
                    .sort((left, right) => left.localeCompare(right, 'en')),
            };
        })
        .sort((left, right) => left.id.localeCompare(right.id, 'en'));
    return { documentTypes };
}

function decodeBase64(value) {
    if (
        typeof value !== 'string' ||
        value.length < 4 ||
        value.length > 5592408 ||
        !/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(value)
    ) {
        resourceError('ASSET_DOCUMENT_ASSET_INVALID');
    }
    let binary;
    try {
        binary = atob(value);
    } catch {
        resourceError('ASSET_DOCUMENT_ASSET_INVALID');
    }
    if (!binary.length || binary.length > MAX_ASSET_BYTES) {
        resourceError('ASSET_DOCUMENT_ASSET_LIMIT');
    }
    return Uint8Array.from(binary, (character) => character.charCodeAt(0));
}

function signatureMatches(kind, mediaType, bytes) {
    if (kind !== 'entry.picture') return false;
    if (mediaType === 'image/png') {
        return (
            bytes.length >= 8 &&
            [137, 80, 78, 71, 13, 10, 26, 10].every((value, index) => bytes[index] === value)
        );
    }
    return false;
}

function assetOf(value, allowedKinds) {
    if (
        !value ||
        typeof value !== 'object' ||
        Array.isArray(value) ||
        typeof value.kind !== 'string' ||
        !allowedKinds.has(value.kind) ||
        typeof value.name !== 'string' ||
        value.name.length < 1 ||
        value.name.length > 80 ||
        typeof value.mediaType !== 'string' ||
        !MEDIA_BY_KIND[value.kind]?.has(value.mediaType)
    ) {
        resourceError('ASSET_DOCUMENT_ASSET_INVALID');
    }
    if (
        !exactObject(value, ['kind', 'name', 'mediaType', 'base64', 'width', 'height']) ||
        !Number.isInteger(value.width) ||
        value.width < 1 ||
        value.width > 8192 ||
        !Number.isInteger(value.height) ||
        value.height < 1 ||
        value.height > 8192
    ) {
        resourceError('ASSET_DOCUMENT_ASSET_INVALID');
    }
    const bytes = decodeBase64(value.base64);
    if (!signatureMatches(value.kind, value.mediaType, bytes)) {
        resourceError('ASSET_DOCUMENT_ASSET_SIGNATURE_INVALID');
    }
    return {
        kind: value.kind,
        name: value.name,
        mediaType: value.mediaType,
        base64: value.base64,
        width: value.width,
        height: value.height,
    };
}

function resourceFor(admitted) {
    return admitted?.normalizedDocument?.resources?.find(
        (item) => item.foundation === ASSET_DOCUMENT_FOUNDATION_ID && item.profile === ASSET_DOCUMENT_PROFILE,
    );
}

function documentTypeFor(admitted, id) {
    if (typeof id !== 'string') resourceError('ASSET_DOCUMENT_REQUEST_INVALID');
    const type = resourceFor(admitted)?.data?.documentTypes?.find((item) => item.id === id);
    if (!type) resourceError('ASSET_DOCUMENT_TYPE_NOT_DECLARED');
    return type;
}

function hostAction(admitted, operation) {
    const packageData = admitted.normalizedDocument.package;
    return deepFreeze({
        schema: HOST_ACTION_SCHEMA,
        foundation: ASSET_DOCUMENT_FOUNDATION_ID,
        responseLimitBytes: MAX_MESSAGE_BYTES,
        ...(operation.operation === 'publish' ? { userWorkMutation: true } : {}),
        operation: {
            ...operation,
            owner: packageData.id,
            writerVersion: packageData.version,
            sourceDigest: admitted.sourceDigest,
        },
    });
}

function handleRequest(request, admitted) {
    if (
        !exactObject(request, ['foundation', 'profile', 'data']) ||
        request.foundation !== ASSET_DOCUMENT_FOUNDATION_ID ||
        request.profile !== ASSET_DOCUMENT_PROFILE ||
        !request.data ||
        typeof request.data !== 'object' ||
        Array.isArray(request.data) ||
        typeof request.data.operation !== 'string'
    ) {
        resourceError('ASSET_DOCUMENT_REQUEST_INVALID');
    }
    const data = request.data;
    const type = documentTypeFor(admitted, data.documentType);
    if (data.operation === 'list') {
        if (!exactObject(data, ['operation', 'documentType'])) {
            resourceError('ASSET_DOCUMENT_REQUEST_INVALID');
        }
        return hostAction(admitted, {
            operation: 'list',
            documentType: type.id,
        });
    }
    if (data.operation === 'read') {
        if (
            !exactObject(data, ['operation', 'documentType', 'handle']) ||
            typeof data.handle !== 'string' ||
            !HANDLE.test(data.handle)
        ) {
            resourceError('ASSET_DOCUMENT_REQUEST_INVALID');
        }
        return hostAction(admitted, {
            operation: 'read',
            documentType: type.id,
            handle: data.handle,
        });
    }
    if (data.operation === 'publish') {
        if (
            !exactObject(data, ['operation', 'documentType', 'document', 'asset']) ||
            !data.document ||
            typeof data.document !== 'object' ||
            Array.isArray(data.document)
        ) {
            resourceError('ASSET_DOCUMENT_REQUEST_INVALID');
        }
        return hostAction(admitted, {
            operation: 'publish',
            documentType: type.id,
            document: cloneJson(data.document, 'ASSET_DOCUMENT_DOCUMENT_INVALID'),
            asset: assetOf(data.asset, new Set(type.publications)),
        });
    }
    resourceError('ASSET_DOCUMENT_OPERATION_UNSUPPORTED');
}

export function createFoundationProvider(descriptor) {
    if (
        descriptor?.foundation?.id !== ASSET_DOCUMENT_FOUNDATION_ID ||
        descriptor?.foundation?.apiVersion !== ASSET_DOCUMENT_API_VERSION
    ) {
        resourceError('ASSET_DOCUMENT_DESCRIPTOR_INVALID');
    }
    return Object.freeze({
        id: ASSET_DOCUMENT_FOUNDATION_ID,
        apiVersion: ASSET_DOCUMENT_API_VERSION,
        profiles: Object.freeze([ASSET_DOCUMENT_PROFILE, ASSET_DOCUMENT_PROFILE_V2]),
        messageLimits: Object.freeze({
            requestBytes: MAX_MESSAGE_BYTES,
            responseBytes: MAX_MESSAGE_BYTES,
        }),
        validateResource(profile, data) {
            if (profile === ASSET_DOCUMENT_PROFILE_V2) return validateResourceV2(data);
            if (profile !== ASSET_DOCUMENT_PROFILE) {
                resourceError('ASSET_DOCUMENT_PROFILE_INVALID');
            }
            return validateData(data);
        },
        resourceLedger(profile, data) {
            if (profile === ASSET_DOCUMENT_PROFILE_V2) return resourceLedgerV2(data);
            if (profile !== ASSET_DOCUMENT_PROFILE) resourceError('ASSET_DOCUMENT_PROFILE_INVALID');
            return {
                documentTypes: data.documentTypes.length,
                publicationKinds: new Set(data.documentTypes.flatMap((item) => item.publications)).size,
            };
        },
        summarizeResource(profile, data) {
            if (profile === ASSET_DOCUMENT_PROFILE_V2) return summarizeResourceV2(data);
            if (profile !== ASSET_DOCUMENT_PROFILE) resourceError('ASSET_DOCUMENT_PROFILE_INVALID');
            return {
                foundation: ASSET_DOCUMENT_FOUNDATION_ID,
                profile,
                documentTypes: data.documentTypes.map((item) => ({
                    id: item.id,
                    label: localeLabel(item.labels),
                    publications: item.publications,
                })),
            };
        },
        reviewResource(profile, data) {
            if (profile === ASSET_DOCUMENT_PROFILE_V2) return reviewResourceV2(data);
            if (profile !== ASSET_DOCUMENT_PROFILE) resourceError('ASSET_DOCUMENT_PROFILE_INVALID');
            return [
                {
                    title: '작품에 보관할 문서와 자산',
                    items: data.documentTypes.map(
                        (item) => `${localeLabel(item.labels)} · ${item.publications.join(', ')}`,
                    ),
                },
                {
                    title: '저장 동작',
                    items: [
                        '사용자가 발행할 때만 현재 오브젝트에 순정 Entry 자산을 추가합니다.',
                        '플러그인을 제거해도 발행한 자산과 그 원본 문서는 작품에 남습니다.',
                    ],
                },
            ];
        },
        handleRequest(request, { packageAdmission }) {
            if (request?.profile === ASSET_DOCUMENT_PROFILE_V2) {
                return handleRequestV2(request, packageAdmission);
            }
            return handleRequest(request, packageAdmission);
        },
        resultSchema: RESULT_SCHEMA,
    });
}
