'use strict';

export const AUTHORED_DATA_FOUNDATION_ID = 'org.entryroot.foundation.authored-data';
export const AUTHORED_DATA_PROFILE = 'entryroot.authored-data/1';
const ID = /^[a-z][a-z0-9]*(?:[._-][a-z0-9]+)*$/;
const TOKEN = /^[0-9a-f-]{36}$/;
const MAX_BYTES = 8388608;

function fail(code) {
    throw Object.assign(new Error(code), { code });
}
function exact(value, keys) {
    return (
        value &&
        typeof value === 'object' &&
        !Array.isArray(value) &&
        Object.keys(value).length === keys.length &&
        keys.every((key) => Object.hasOwn(value, key))
    );
}
function valuesOf(values) {
    if (
        !Array.isArray(values) ||
        values.length > 5000 ||
        values.some((value) => typeof value !== 'string') ||
        new TextEncoder().encode(JSON.stringify(values)).length > MAX_BYTES
    ) {
        fail('AUTHORED_DATA_VALUES_INVALID');
    }
    return values.slice();
}
function validateResource(profile, data) {
    if (
        profile !== AUTHORED_DATA_PROFILE ||
        !data ||
        !['collections', 'bindings,collections'].includes(Object.keys(data).sort().join(',')) ||
        !Array.isArray(data.collections) ||
        !data.collections.length ||
        data.collections.length > 32
    ) {
        fail('AUTHORED_DATA_RESOURCE_INVALID');
    }
    const ids = new Set();
    const collections = data.collections.map((item) => {
        if (
            !exact(item, ['id', 'labels']) ||
            typeof item.id !== 'string' ||
            item.id.length > 64 ||
            !ID.test(item.id) ||
            ids.has(item.id) ||
            !item.labels ||
            typeof item.labels !== 'object' ||
            Array.isArray(item.labels) ||
            !Object.keys(item.labels).length ||
            Object.keys(item.labels).length > 8 ||
            Object.entries(item.labels).some(
                ([locale, label]) =>
                    !/^[a-z]{2,3}(?:-[A-Z]{2})?$/.test(locale) ||
                    typeof label !== 'string' ||
                    !label.length ||
                    label.length > 80,
            )
        )
            fail('AUTHORED_DATA_COLLECTION_INVALID');
        ids.add(item.id);
        return { id: item.id, labels: { ...item.labels } };
    });
    if (data.bindings !== undefined && !Array.isArray(data.bindings)) {
        fail('AUTHORED_DATA_BINDING_INVALID');
    }
    const bindings = data.bindings?.map((item) => {
        if (
            !exact(item, ['function', 'input', 'collection', 'index']) ||
            !['function', 'input', 'collection'].every((key) => ID.test(item[key])) ||
            !ids.has(item.collection) ||
            typeof item.index !== 'string' ||
            !/^[1-9][0-9]{0,3}$/.test(item.index) ||
            Number(item.index) > 5000
        ) {
            fail('AUTHORED_DATA_BINDING_INVALID');
        }
        return { function: item.function, input: item.input, collection: item.collection, index: item.index };
    });
    if (
        bindings &&
        (bindings.length > 32 ||
            new Set(bindings.map((item) => `${item.function}\u0000${item.input}`)).size !== bindings.length)
    )
        fail('AUTHORED_DATA_BINDING_INVALID');
    return {
        collections: collections.sort((a, b) => a.id.localeCompare(b.id, 'en')),
        ...(bindings === undefined ? {} : { bindings }),
    };
}
function handleRequest(request, { packageAdmission }) {
    const admitted = packageAdmission?.normalizedDocument;
    const resource = admitted?.resources?.find((item) => item.foundation === AUTHORED_DATA_FOUNDATION_ID);
    if (
        !exact(request, ['foundation', 'profile', 'data']) ||
        request.foundation !== AUTHORED_DATA_FOUNDATION_ID ||
        request.profile !== AUTHORED_DATA_PROFILE ||
        !resource ||
        resource.profile !== AUTHORED_DATA_PROFILE ||
        !resource.data.collections.some((item) => item.id === request.data?.collection)
    ) {
        fail('AUTHORED_DATA_REQUEST_INVALID');
    }
    const data = request.data;
    const keys = ['operation', 'collection'];
    if (data.operation !== 'list') keys.push('session');
    if (data.operation === 'create') keys.push('name', 'values');
    else if (data.operation === 'read') keys.push('handle');
    else if (data.operation === 'replace') keys.push('handle', 'revision', 'values');
    else if (data.operation !== 'list') fail('AUTHORED_DATA_OPERATION_INVALID');
    if (
        !exact(data, keys) ||
        (data.operation !== 'list' && !TOKEN.test(data.session || '')) ||
        (keys.includes('handle') && !TOKEN.test(data.handle || '')) ||
        (keys.includes('revision') && !/^[0-9a-f]{64}$/.test(data.revision || '')) ||
        (data.operation === 'create' &&
            (typeof data.name !== 'string' || !data.name.trim() || data.name.length > 10))
    )
        fail('AUTHORED_DATA_REQUEST_INVALID');
    const operation = { ...data, owner: admitted.package.id };
    if (keys.includes('values')) operation.values = valuesOf(data.values);
    return {
        schema: 'entryroot.foundation-host-action/1',
        foundation: AUTHORED_DATA_FOUNDATION_ID,
        responseLimitBytes: MAX_BYTES,
        operation,
        ...(data.operation === 'create' || data.operation === 'replace' ? { userWorkMutation: true } : {}),
    };
}
export function createFoundationProvider(descriptor) {
    if (
        descriptor?.foundation?.id !== AUTHORED_DATA_FOUNDATION_ID ||
        descriptor.foundation.apiVersion !== '1'
    )
        fail('AUTHORED_DATA_DESCRIPTOR_INVALID');
    return Object.freeze({
        id: AUTHORED_DATA_FOUNDATION_ID,
        apiVersion: '1',
        profiles: [AUTHORED_DATA_PROFILE],
        messageLimits: { requestBytes: MAX_BYTES, responseBytes: MAX_BYTES },
        validateResource,
        handleRequest,
        validateBundleResources(_profile, data, resources) {
            if (!data.bindings?.length) return;
            const block = resources.find(
                (item) => item.foundation === 'org.entryroot.foundation.block-data',
            )?.data;
            if (!block) fail('AUTHORED_DATA_BINDING_BLOCK_RESOURCE_MISSING');
            for (const binding of data.bindings) {
                const model = block.functions.find((item) => item.id === binding.function);
                const input = model?.inputs?.find((item) => item.id === binding.input);
                if (
                    model?.visibility !== 'public' ||
                    model?.kind !== 'normal' ||
                    (model.binding && !['package', 'object'].includes(model.binding)) ||
                    input?.kind !== 'string' ||
                    input?.default?.kind !== 'literal' ||
                    input.default.value !== ''
                )
                    fail('AUTHORED_DATA_BINDING_TARGET_INVALID');
            }
        },
        blockInputBindings(_profile, data) {
            return (data.bindings || []).map((item) => ({ ...item, resolver: AUTHORED_DATA_FOUNDATION_ID }));
        },
        resourceLedger(_profile, data) {
            return { collections: data.collections.length };
        },
        summarizeResource(profile, data) {
            return { foundation: AUTHORED_DATA_FOUNDATION_ID, profile, collections: data.collections };
        },
        reviewResource(_profile, data) {
            return [
                {
                    title: '순정 리스트로 보관할 작성 데이터',
                    items: data.collections.map(
                        (item) => item.labels.ko || item.labels.en || Object.values(item.labels)[0],
                    ),
                },
                {
                    title: '저장 동작',
                    items: [
                        '명시적 편집에서만 현재 오브젝트의 순정 리스트를 만들거나 변경합니다.',
                        '확장 OFF에서도 리스트 항목을 편집하고 순정 블록에서 읽을 수 있습니다.',
                        '플러그인 제거와 마지막 블록 삭제는 작성 데이터를 삭제하지 않습니다.',
                    ],
                },
            ];
        },
    });
}
