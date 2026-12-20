'use strict';

export const AUTHORED_DATA_FOUNDATION_ID = 'org.entryroot.foundation.authored-data';
export const AUTHORED_DATA_PROFILE = 'entryroot.authored-data/1';

export function defineAuthoredDataResource(bundle, specification) {
    const state = bundle?.[Symbol.for('entryroot.plugin-bundle.builder/1')];
    if (
        !state?.resources ||
        state.resources.some((item) => item.foundation === AUTHORED_DATA_FOUNDATION_ID)
    ) {
        throw new TypeError('SDK_AUTHORED_DATA_BUNDLE_INVALID');
    }
    if (
        !specification ||
        Object.keys(specification).some((key) => !['collections', 'bindings'].includes(key)) ||
        !Array.isArray(specification.collections)
    )
        throw new TypeError('SDK_AUTHORED_DATA_RESOURCE_INVALID');

    const collections = specification.collections
        .map((item) => {
            if (
                !item ||
                Object.keys(item).length !== 2 ||
                typeof item.id !== 'string' ||
                !item.labels ||
                Object.values(item.labels).some((label) => typeof label !== 'string')
            ) {
                throw new TypeError('SDK_AUTHORED_DATA_COLLECTION_INVALID');
            }
            return { id: item.id, labels: { ...item.labels } };
        })
        .sort((a, b) => a.id.localeCompare(b.id, 'en'));
    if (specification.bindings !== undefined && !Array.isArray(specification.bindings)) {
        throw new TypeError('SDK_AUTHORED_DATA_BINDING_INVALID');
    }
    const bindings = specification.bindings?.map((item) => {
        if (
            !item ||
            Object.keys(item).length !== 4 ||
            ['function', 'input', 'collection'].some((key) => typeof item[key] !== 'string') ||
            typeof item.index !== 'string' ||
            !/^[1-9][0-9]{0,3}$/.test(item.index) ||
            Number(item.index) > 5000
        ) {
            throw new TypeError('SDK_AUTHORED_DATA_BINDING_INVALID');
        }
        return { function: item.function, input: item.input, collection: item.collection, index: item.index };
    });
    state.resources.push({
        foundation: AUTHORED_DATA_FOUNDATION_ID,
        profile: AUTHORED_DATA_PROFILE,
        data: { collections, ...(bindings === undefined ? {} : { bindings }) },
    });
    return bundle;
}
