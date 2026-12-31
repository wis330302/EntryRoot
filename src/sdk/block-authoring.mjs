'use strict';

export const BLOCK_AUTHORING_FOUNDATION_ID = 'org.entryroot.foundation.block-authoring';
export const BLOCK_AUTHORING_PROFILE = 'entryroot.block-authoring/1';

export function defineBlockAuthoringResource(bundle, specification) {
    const state = bundle?.[Symbol.for('entryroot.plugin-bundle.builder/1')];
    if (!state || !Array.isArray(state.resources)) throw new TypeError('SDK_PLUGIN_BUNDLE_REQUIRED');
    if (state.resources.some((item) => item.foundation === BLOCK_AUTHORING_FOUNDATION_ID)) {
        throw new TypeError('SDK_FOUNDATION_RESOURCE_DUPLICATE');
    }
    state.resources.push({
        foundation: BLOCK_AUTHORING_FOUNDATION_ID,
        profile: BLOCK_AUTHORING_PROFILE,
        data: { bindings: structuredClone(specification.bindings), program: specification.program },
    });
    return bundle;
}
