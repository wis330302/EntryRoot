'use strict';

import { CATALOG, CATALOG_V5, CATALOG_V6 } from './catalog.mjs';

export { CATALOG } from './catalog.mjs';

function fail(code) {
    const error = new TypeError(code);
    error.code = code;
    throw error;
}

function cloneData(value, seen = new Set()) {
    if (value === null || typeof value === 'boolean' || typeof value === 'string') return value;
    if (typeof value === 'number') fail('SDK_JSON_NUMBER_FORBIDDEN');
    if (!value || typeof value !== 'object') fail('SDK_DATA_ONLY_REQUIRED');
    if (seen.has(value)) fail('SDK_CYCLE_FORBIDDEN');
    seen.add(value);
    const output = Array.isArray(value) ? [] : {};
    if (!Array.isArray(value)) {
        const prototype = Object.getPrototypeOf(value);
        if (prototype !== Object.prototype && prototype !== null) fail('SDK_DATA_ONLY_REQUIRED');
    }
    for (const key of Object.keys(value)) {
        Object.defineProperty(output, key, {
            value: cloneData(value[key], seen),
            enumerable: true,
            configurable: true,
            writable: true,
        });
    }
    seen.delete(value);
    return output;
}

function frozen(value) {
    if (value && typeof value === 'object' && !Object.isFrozen(value)) {
        Object.freeze(value);
        for (const item of Object.values(value)) frozen(item);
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

function definePackageForCatalog(specification, catalog) {
    const allowed = [
        'package',
        'sharedState',
        'objectState',
        'projectService',
        'functions',
        ...(catalog.formatVersion === '7'
            ? ['provides', 'uses', 'nativeAdapters', 'valueChoices', 'presentation', 'editor', 'dropdowns']
            : []),
    ];
    if (
        !specification ||
        typeof specification !== 'object' ||
        Array.isArray(specification) ||
        !['package', 'functions'].every((key) => Object.hasOwn(specification, key)) ||
        Object.keys(specification).some((key) => !allowed.includes(key))
    ) {
        fail('SDK_PACKAGE_SPEC_INVALID');
    }
    return frozen(
        cloneData({
            format: catalog.format,
            formatVersion: catalog.formatVersion,
            package: specification.package,
            requires: {
                sdkVersion: catalog.sdkVersion,
                resourceProfile: catalog.resourceProfile,
            },
            ...(Object.hasOwn(specification, 'sharedState')
                ? { sharedState: specification.sharedState }
                : {}),
            ...(Object.hasOwn(specification, 'objectState')
                ? { objectState: specification.objectState }
                : {}),
            ...(Object.hasOwn(specification, 'projectService')
                ? { projectService: specification.projectService }
                : {}),
            ...(Object.hasOwn(specification, 'provides') ? { provides: specification.provides } : {}),
            ...(Object.hasOwn(specification, 'uses') ? { uses: specification.uses } : {}),
            ...(Object.hasOwn(specification, 'nativeAdapters')
                ? { nativeAdapters: specification.nativeAdapters }
                : {}),
            ...(Object.hasOwn(specification, 'valueChoices')
                ? { valueChoices: specification.valueChoices }
                : {}),
            ...(Object.hasOwn(specification, 'dropdowns') ? { dropdowns: specification.dropdowns } : {}),
            ...(Object.hasOwn(specification, 'presentation')
                ? { presentation: specification.presentation }
                : {}),
            ...(Object.hasOwn(specification, 'editor') ? { editor: specification.editor } : {}),
            functions: specification.functions,
        }),
    );
}

export function definePackage(specification) {
    return definePackageForCatalog(specification, CATALOG);
}

export function defineDropdownPackage(metadata, dropdowns) {
    if (metadata?.categories !== undefined) fail('SDK_DROPDOWN_METADATA_INVALID');
    return definePackage({ package: { ...metadata, categories: [] }, functions: [], dropdowns });
}

export function defineEditorPackage(metadata, editor) {
    if (metadata?.categories !== undefined) fail('SDK_EDITOR_METADATA_INVALID');
    return definePackage({ package: { ...metadata, categories: [] }, functions: [], editor });
}

export const setting = (id) => frozen({ setting: id });
export const fact = (name) => frozen({ fact: name });
export const compute = (op, ...args) => frozen(cloneData({ op, args }));

// 기존 패키지를 재생성할 때 사용한다. 새 패키지는 definePackage를 사용한다.
export function defineLegacyPackageV5(specification) {
    return definePackageForCatalog(specification, CATALOG_V5);
}

export function defineLegacyPackageV6(specification) {
    return definePackageForCatalog(specification, CATALOG_V6);
}

function node(kind, fields) {
    return frozen(cloneData({ kind, ...fields }));
}

export function literal(value) {
    if (typeof value !== 'string' && typeof value !== 'boolean') fail('SDK_LITERAL_INVALID');
    return node('literal', { value });
}

export function input(id) {
    return node('input', { input: id });
}

export function local(id) {
    return node('local', { local: id });
}

export function state(id) {
    return node('state', { state: id });
}

export function imported(id) {
    return node('imported', { import: id });
}

export function self() {
    return node('self', {});
}

export function runtimeSelf() {
    return node('runtimeSelf', {});
}

export function boundObjectReference() {
    return node('boundObjectReference', {});
}

const OBJECT_METRICS = new Set([
    'renderedWidth',
    'renderedHeight',
    'pictureIndex',
    'pictureCount',
    'pictureSizes',
]);

// 오브젝트에 함수를 연결할 때 확정할 수 있는 값만 리터럴로 변환한다.
export function objectMetric(metric) {
    if (!OBJECT_METRICS.has(metric)) fail('SDK_OBJECT_METRIC_INVALID');
    return node('objectMetric', { metric });
}

// 작품마다 대상 ID가 다르므로 위치를 읽는 블록은 오브젝트 연결 시 구성한다.
export function readObjectPosition(reference, xLocal, yLocal) {
    if (
        !reference ||
        typeof reference !== 'object' ||
        Array.isArray(reference) ||
        typeof xLocal !== 'string' ||
        typeof yLocal !== 'string' ||
        !xLocal ||
        !yLocal ||
        xLocal === yLocal
    ) {
        fail('SDK_OBJECT_POSITION_INVALID');
    }
    return node('objectPosition', { reference, xLocal, yLocal });
}

export function choice(value) {
    if (typeof value !== 'string') fail('SDK_CHOICE_INVALID');
    return node('choice', { value });
}

export function menu(labels) {
    return node('menu', { labels });
}

export function block(type, args = {}, branches = {}) {
    return node('block', { type, args, branches });
}

export function call(functionId, args = {}) {
    return node('call', { function: functionId, args });
}

export function defineFunction(specification) {
    return frozen(cloneData(specification));
}

export function serializePackage(document) {
    return `${canonicalize(cloneData(document))}\n`;
}
