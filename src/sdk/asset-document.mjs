'use strict';

export const ASSET_DOCUMENT_FOUNDATION_ID = 'org.entryroot.foundation.asset-document';
export const ASSET_DOCUMENT_API_VERSION = '1';
export const ASSET_DOCUMENT_PROFILE = 'entryroot.asset-document/1';
export const ASSET_DOCUMENT_PROFILE_V2 = 'entryroot.asset-document/2';

const BUILDER = Symbol.for('entryroot.plugin-bundle.builder/1');

function sdkError(code) {
    const error = new TypeError(code);
    error.code = code;
    throw error;
}

function cloneData(value, seen = new Set()) {
    if (value === null || typeof value === 'boolean' || typeof value === 'string') return value;
    if (typeof value === 'number') sdkError('SDK_JSON_NUMBER_FORBIDDEN');
    if (!value || typeof value !== 'object') sdkError('SDK_DATA_ONLY_REQUIRED');
    if (seen.has(value)) sdkError('SDK_CYCLE_FORBIDDEN');
    const prototype = Object.getPrototypeOf(value);
    if (!Array.isArray(value) && prototype !== Object.prototype && prototype !== null) {
        sdkError('SDK_DATA_ONLY_REQUIRED');
    }
    seen.add(value);
    const output = Array.isArray(value) ? [] : {};
    for (const key of Object.keys(value)) output[key] = cloneData(value[key], seen);
    seen.delete(value);
    return output;
}

function deepFreeze(value) {
    if (value && typeof value === 'object' && !Object.isFrozen(value)) {
        Object.freeze(value);
        for (const item of Object.values(value)) deepFreeze(item);
    }
    return value;
}

function stateOf(bundle) {
    const state = bundle?.[BUILDER];
    if (!state || !Array.isArray(state.foundations) || !Array.isArray(state.resources)) {
        sdkError('SDK_PLUGIN_BUNDLE_REQUIRED');
    }
    return state;
}

export function defineAssetDocumentType(specification) {
    return deepFreeze(cloneData(specification));
}

export function defineAssetDocumentResource(bundle, specification) {
    const state = stateOf(bundle);
    if (state.resources.some((item) => item.foundation === ASSET_DOCUMENT_FOUNDATION_ID)) {
        sdkError('SDK_FOUNDATION_RESOURCE_DUPLICATE');
    }
    const documentTypes = cloneData(specification?.documentTypes);
    if (!Array.isArray(documentTypes)) sdkError('SDK_ASSET_DOCUMENT_RESOURCE_INVALID');
    documentTypes.sort((left, right) => String(left?.id || '').localeCompare(String(right?.id || ''), 'en'));
    for (const type of documentTypes) {
        if (Array.isArray(type?.publications)) {
            type.publications.sort((left, right) => String(left).localeCompare(String(right), 'en'));
        }
    }
    state.resources.push({
        foundation: ASSET_DOCUMENT_FOUNDATION_ID,
        profile: ASSET_DOCUMENT_PROFILE,
        data: { documentTypes },
    });
    return bundle;
}

export function defineAssetDocumentResourceV2(bundle, specification) {
    const state = stateOf(bundle);
    if (state.resources.some((item) => item.foundation === ASSET_DOCUMENT_FOUNDATION_ID)) {
        sdkError('SDK_FOUNDATION_RESOURCE_DUPLICATE');
    }
    const documentTypes = cloneData(specification?.documentTypes);
    if (!Array.isArray(documentTypes)) sdkError('SDK_ASSET_DOCUMENT_RESOURCE_INVALID');
    documentTypes.sort((left, right) => String(left?.id || '').localeCompare(String(right?.id || ''), 'en'));
    for (const type of documentTypes) {
        if (Array.isArray(type?.publications)) {
            type.publications.sort((left, right) => String(left).localeCompare(String(right), 'en'));
        }
    }
    state.resources.push({
        foundation: ASSET_DOCUMENT_FOUNDATION_ID,
        profile: ASSET_DOCUMENT_PROFILE_V2,
        data: { documentTypes },
    });
    return bundle;
}
