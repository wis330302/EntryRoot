'use strict';

export const BLOCK_RUNTIME_FOUNDATION_ID = 'org.entryroot.foundation.block-runtime';
export const BLOCK_RUNTIME_PROFILE = 'entryroot.block-runtime/1';

export function defineBlockRuntimeResource(bundle, specification) {
    const state = bundle?.[Symbol.for('entryroot.plugin-bundle.builder/1')];
    if (!state || !Array.isArray(state.resources)) {
        throw new TypeError('BLOCK_RUNTIME_BUNDLE_INVALID');
    }
    if (state.resources.some((item) => item.foundation === BLOCK_RUNTIME_FOUNDATION_ID)) {
        throw new TypeError('SDK_FOUNDATION_RESOURCE_DUPLICATE');
    }
    state.resources.push({
        foundation: BLOCK_RUNTIME_FOUNDATION_ID,
        profile: BLOCK_RUNTIME_PROFILE,
        data: { bindings: structuredClone(specification?.bindings), program: specification?.program },
    });
    return bundle;
}
