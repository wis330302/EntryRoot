'use strict';

export const EDITOR_SURFACE_FOUNDATION_ID = 'org.entryroot.foundation.editor-surface';
export const EDITOR_SURFACE_API_VERSION = '1';
export const EDITOR_SURFACE_PROFILE = 'entryroot.editor-surface/1';
export const EDITOR_SURFACE_PROFILE_V2 = 'entryroot.editor-surface/2';
export const EDITOR_SURFACE_PROFILE_V3 = 'entryroot.editor-surface/3';
export const NATIVE_PAINTER_SLOT = 'entry.playground.picture.native-painter';
export const BLOCK_DATA_FOUNDATION_ID = 'org.entryroot.foundation.block-data';
export const BLOCK_DATA_PROFILE = 'entryroot.block-data/1';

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

function canonicalize(value) {
    if (value === null || typeof value === 'boolean' || typeof value === 'string') {
        return JSON.stringify(value);
    }
    if (Array.isArray(value)) return `[${value.map(canonicalize).join(',')}]`;
    return `{${Object.keys(value)
        .sort()
        .map((key) => `${JSON.stringify(key)}:${canonicalize(value[key])}`)
        .join(',')}}`;
}

function stateOf(bundle) {
    const state = bundle?.[BUILDER];
    if (!state || !Array.isArray(state.foundations) || !Array.isArray(state.resources)) {
        sdkError('SDK_PLUGIN_BUNDLE_REQUIRED');
    }
    return state;
}

export function definePluginBundle(packageDefinition) {
    const bundle = {};
    Object.defineProperty(bundle, BUILDER, {
        value: {
            package: cloneData(packageDefinition),
            foundations: [],
            resources: [],
        },
    });
    return bundle;
}

export function requireFoundation(bundle, requirement, apiVersion) {
    const state = stateOf(bundle);
    const normalized =
        typeof requirement === 'string' ? { id: requirement, apiVersion } : cloneData(requirement);
    if (
        !normalized ||
        typeof normalized.id !== 'string' ||
        typeof normalized.apiVersion !== 'string' ||
        state.foundations.some((item) => item.id === normalized.id)
    ) {
        sdkError('SDK_FOUNDATION_REQUIREMENT_INVALID');
    }
    state.foundations.push(normalized);
    return bundle;
}

export function defineSurfaceContribution(specification) {
    return deepFreeze(cloneData(specification));
}

export function defineEditorSurfaceResource(bundle, specification) {
    const state = stateOf(bundle);
    if (state.resources.some((item) => item.foundation === EDITOR_SURFACE_FOUNDATION_ID)) {
        sdkError('SDK_FOUNDATION_RESOURCE_DUPLICATE');
    }
    const data = cloneData({
        contributions: specification?.contributions,
        ui: {
            program: specification?.program,
            stylesheet: specification?.stylesheet || '',
            assets: specification?.assets || [],
        },
    });
    state.resources.push({
        foundation: EDITOR_SURFACE_FOUNDATION_ID,
        profile: EDITOR_SURFACE_PROFILE,
        data,
    });
    return bundle;
}

export function defineEditorSurfaceResourceV2(bundle, specification) {
    const state = stateOf(bundle);
    if (state.resources.some((item) => item.foundation === EDITOR_SURFACE_FOUNDATION_ID)) {
        sdkError('SDK_FOUNDATION_RESOURCE_DUPLICATE');
    }
    const data = cloneData({
        contributions: specification?.contributions,
        ui: {
            programChunks: specification?.programChunks,
            stylesheet: specification?.stylesheet || '',
            assets: specification?.assets || [],
        },
    });
    state.resources.push({
        foundation: EDITOR_SURFACE_FOUNDATION_ID,
        profile: EDITOR_SURFACE_PROFILE_V2,
        data,
    });
    return bundle;
}

export function defineNativePainterResource(bundle, specification) {
    const state = stateOf(bundle);
    if (state.resources.some((item) => item.foundation === EDITOR_SURFACE_FOUNDATION_ID)) {
        sdkError('SDK_FOUNDATION_RESOURCE_DUPLICATE');
    }
    state.resources.push({
        foundation: EDITOR_SURFACE_FOUNDATION_ID,
        profile: EDITOR_SURFACE_PROFILE_V3,
        data: cloneData({
            contributions: specification?.contributions,
            ui: {
                programChunks: specification?.programChunks,
                stylesheet: specification?.stylesheet || '',
                assets: specification?.assets || [],
            },
        }),
    });
    return bundle;
}

export function defineBlockDataResource(bundle, blockDocument) {
    const state = stateOf(bundle);
    if (state.resources.some((item) => item.foundation === BLOCK_DATA_FOUNDATION_ID)) {
        sdkError('SDK_FOUNDATION_RESOURCE_DUPLICATE');
    }
    state.resources.push({
        foundation: BLOCK_DATA_FOUNDATION_ID,
        profile: BLOCK_DATA_PROFILE,
        data: cloneData(blockDocument),
    });
    return bundle;
}

export function serializePackage(bundle) {
    const state = stateOf(bundle);
    const document = cloneData({
        format: 'entryroot.plugin-bundle',
        formatVersion: '1',
        package: state.package,
        requires: {
            sdkVersion: '1',
            foundations: state.foundations
                .slice()
                .sort((left, right) => left.id.localeCompare(right.id, 'en')),
        },
        resources: state.resources
            .slice()
            .sort((left, right) => left.foundation.localeCompare(right.foundation, 'en'))
            .map((resource) => ({
                ...resource,

                data:
                    resource.foundation === EDITOR_SURFACE_FOUNDATION_ID
                        ? {
                              ...resource.data,
                              contributions: resource.data.contributions
                                  .slice()
                                  .sort((left, right) => left.id.localeCompare(right.id, 'en')),
                              ui: {
                                  ...resource.data.ui,
                                  assets: resource.data.ui.assets
                                      .slice()
                                      .sort((left, right) => left.id.localeCompare(right.id, 'en')),
                              },
                          }
                        : resource.data,
            })),
    });
    return `${canonicalize(document)}\n`;
}
