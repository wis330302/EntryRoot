'use strict';

import { LIMITS, admissionLimits, canonicalizeJson, parseStrictJson, sha256Hex } from './admission.mjs';
import { validateFunctionChoices } from './presentation.mjs';

export const BUNDLE_PACKAGE_PROVIDER_ID = 'entryroot.package-provider.bundle';

const encoder = new TextEncoder();
const PACKAGE_ID = /^[a-z][a-z0-9]*(?:[.-][a-z0-9][a-z0-9-]*)+$/;
const FOUNDATION_ID = /^[a-z][a-z0-9]*(?:\.[a-z][a-z0-9-]*)+$/;
const VERSION = /^[0-9]+\.[0-9]+\.[0-9]+(?:-[0-9A-Za-z.-]+)?$/;
const API_VERSION = /^[1-9][0-9]{0,7}$/;

function bundleError(code, pointer = '') {
    const error = new Error(code);
    error.code = code;
    error.pointer = pointer;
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

function validateOpaquePresentation(value, depth = 0, ledger = { nodes: 0, bytes: 0 }) {
    ledger.nodes += 1;
    if (ledger.nodes > 512 || depth > 8) bundleError('BUNDLE_PRESENTATION_LIMIT');
    if (value === null || typeof value === 'boolean') return value;
    if (typeof value === 'string') {
        ledger.bytes += encoder.encode(value).byteLength;
        if (ledger.bytes > 16384) bundleError('BUNDLE_PRESENTATION_LIMIT');
        return value;
    }
    if (Array.isArray(value)) {
        if (value.length > 128) bundleError('BUNDLE_PRESENTATION_LIMIT');
        return value.map((item) => validateOpaquePresentation(item, depth + 1, ledger));
    }
    if (
        !value ||
        typeof value !== 'object' ||
        ![Object.prototype, null].includes(Object.getPrototypeOf(value))
    ) {
        bundleError('BUNDLE_PRESENTATION_INVALID');
    }
    const keys = Object.keys(value);
    if (keys.length > 64 || keys.some((key) => key.length > 64 || key === '__proto__')) {
        bundleError('BUNDLE_PRESENTATION_LIMIT');
    }
    return Object.fromEntries(
        keys.map((key) => [key, validateOpaquePresentation(value[key], depth + 1, ledger)]),
    );
}

function validatePackage(value) {
    if (
        !exactObject(value, ['id', 'version', 'name'], ['summary', 'presentation']) ||
        typeof value.id !== 'string' ||
        value.id.length > 128 ||
        !PACKAGE_ID.test(value.id) ||
        typeof value.version !== 'string' ||
        value.version.length > 64 ||
        !VERSION.test(value.version) ||
        typeof value.name !== 'string' ||
        value.name.length < 1 ||
        value.name.length > 80 ||
        (Object.hasOwn(value, 'summary') && (typeof value.summary !== 'string' || value.summary.length > 240))
    ) {
        bundleError('BUNDLE_PACKAGE_INVALID', '/package');
    }
    return {
        id: value.id,
        version: value.version,
        name: value.name,
        ...(Object.hasOwn(value, 'summary') ? { summary: value.summary } : {}),
        ...(Object.hasOwn(value, 'presentation')
            ? { presentation: validateOpaquePresentation(value.presentation) }
            : {}),
    };
}

function validateRequirements(value) {
    if (
        !exactObject(value, ['sdkVersion', 'foundations']) ||
        value.sdkVersion !== '1' ||
        !Array.isArray(value.foundations) ||
        !value.foundations.length ||
        value.foundations.length > 16
    ) {
        bundleError('BUNDLE_REQUIREMENTS_INVALID', '/requires');
    }
    const seen = new Set();
    const foundations = value.foundations.map((item, index) => {
        if (
            !exactObject(item, ['id', 'apiVersion']) ||
            typeof item.id !== 'string' ||
            !FOUNDATION_ID.test(item.id) ||
            typeof item.apiVersion !== 'string' ||
            !API_VERSION.test(item.apiVersion) ||
            seen.has(item.id)
        ) {
            bundleError(
                seen.has(item?.id) ? 'BUNDLE_FOUNDATION_DUPLICATE' : 'BUNDLE_REQUIREMENTS_INVALID',
                `/requires/foundations/${index}`,
            );
        }
        seen.add(item.id);
        return { id: item.id, apiVersion: item.apiVersion };
    });
    foundations.sort((left, right) => left.id.localeCompare(right.id, 'en'));
    return { sdkVersion: '1', foundations };
}

async function validateResources(value, requirements, registry, packageData, official = false) {
    if (!Array.isArray(value) || value.length !== requirements.foundations.length) {
        bundleError('BUNDLE_RESOURCE_SET_INVALID', '/resources');
    }
    const requirementById = new Map(requirements.foundations.map((item) => [item.id, item]));
    const seen = new Set();
    const resources = await Promise.all(
        value.map(async (resource, index) => {
            if (
                !exactObject(resource, ['foundation', 'profile', 'data']) ||
                typeof resource.foundation !== 'string' ||
                typeof resource.profile !== 'string' ||
                !requirementById.has(resource.foundation)
            ) {
                bundleError('BUNDLE_RESOURCE_INVALID', `/resources/${index}`);
            }
            if (seen.has(resource.foundation)) {
                bundleError('BUNDLE_RESOURCE_DUPLICATE', `/resources/${index}/foundation`);
            }
            seen.add(resource.foundation);
            const record = registry.foundation(resource.foundation);
            if (!record || !record.descriptor.foundation.profiles.includes(resource.profile)) {
                bundleError('BUNDLE_RESOURCE_PROFILE_MISMATCH', `/resources/${index}/profile`);
            }
            return {
                foundation: resource.foundation,
                profile: resource.profile,
                data: await record.provider.validateResource(resource.profile, resource.data, {
                    package: packageData,
                    official,
                }),
            };
        }),
    );
    resources.sort((left, right) => left.foundation.localeCompare(right.foundation, 'en'));
    for (const resource of resources) {
        const provider = registry.foundation(resource.foundation)?.provider;
        await provider?.validateBundleResources?.(
            resource.profile,
            resource.data,
            resources,
            packageData,
            registry,
        );
    }
    return resources;
}

function validateBundleFunctionChoices(packageData, resources) {
    const presentation = packageData.presentation;
    if (!presentation || typeof presentation !== 'object' || !Object.hasOwn(presentation, 'functionChoices'))
        return;
    const choices = presentation.functionChoices;
    try {
        validateFunctionChoices(choices);
    } catch {
        bundleError('BUNDLE_PRESENTATION_INVALID', '/package/presentation/functionChoices');
    }
    const blockDocument = resources.find(
        (resource) => resource.foundation === 'org.entryroot.foundation.block-data',
    )?.data;
    if (!blockDocument || !Array.isArray(blockDocument.functions)) {
        bundleError('BUNDLE_PRESENTATION_REQUIRES_BLOCK_DATA', '/package/presentation/functionChoices');
    }
    if (blockDocument.presentation) {
        bundleError('BUNDLE_PRESENTATION_AMBIGUOUS', '/package/presentation/functionChoices');
    }
    const byId = new Map(blockDocument.functions.map((model) => [model.id, model]));
    for (const [index, group] of choices.entries()) {
        const models = group.options.map((option) => byId.get(option.function));
        const representative = byId.get(group.representative);
        const inputShape = (model) =>
            canonicalizeJson(
                model.inputs.map((input) => ({
                    kind: input.kind,
                    ...(input.default === undefined ? {} : { default: input.default }),
                })),
            );
        if (
            !representative ||
            representative.visibility !== 'public' ||
            !['normal', 'value'].includes(representative.kind) ||
            representative.presentation === 'boolean' ||
            models.some(
                (model) =>
                    !model ||
                    model.visibility !== 'public' ||
                    model.presentation === 'boolean' ||
                    model.category !== representative.category ||
                    model.binding !== representative.binding ||
                    model.kind !== representative.kind ||
                    inputShape(model) !== inputShape(representative) ||
                    blockDocument.editor?.defaults?.some((row) => row.function === model.id) ||
                    model.inputs.some((input) => input.widget === 'hidden'),
            )
        ) {
            bundleError(
                'BUNDLE_PRESENTATION_FUNCTION_MISMATCH',
                `/package/presentation/functionChoices/${index}`,
            );
        }
        const count = representative.inputs.length + (representative.kind === 'normal' ? 1 : 0) + 1;
        const expected = Array.from({ length: count }, (_, offset) => offset + 1);
        if (
            Object.values(group.template).some((template) => {
                const fields = [...template.matchAll(/%([1-9]\d*)/g)]
                    .map((match) => Number(match[1]))
                    .sort((a, b) => a - b);
                return canonicalizeJson(fields) !== canonicalizeJson(expected);
            })
        ) {
            bundleError(
                'BUNDLE_PRESENTATION_TEMPLATE_MISMATCH',
                `/package/presentation/functionChoices/${index}/template`,
            );
        }
    }
}

function deepFreeze(value) {
    if (value && typeof value === 'object' && !Object.isFrozen(value)) {
        Object.freeze(value);
        for (const item of Object.values(value)) deepFreeze(item);
    }
    return value;
}

export function createBundlePackageProvider() {
    return Object.freeze({
        id: BUNDLE_PACKAGE_PROVIDER_ID,

        maxRawNestingDepth: LIMITS.raw.maxNestingDepth + 3,
        matches(document) {
            return document?.format === 'entryroot.plugin-bundle' && document?.formatVersion === '1';
        },
        async admit(bytes, context) {
            const official = context.official === true;
            const source = parseStrictJson(
                bytes,
                admissionLimits(official).raw.maxNestingDepth + 3,
                official,
            );
            const document = source.value;
            if (
                !exactObject(document, ['format', 'formatVersion', 'package', 'requires', 'resources']) ||
                document.format !== 'entryroot.plugin-bundle' ||
                document.formatVersion !== '1'
            ) {
                bundleError('BUNDLE_DOCUMENT_INVALID');
            }
            const packageData = validatePackage(document.package);
            const requires = validateRequirements(document.requires);
            context.registry.resolveFoundations(requires.foundations);
            const resources = await validateResources(
                document.resources,
                requires,
                context.registry,
                packageData,
                official,
            );
            validateBundleFunctionChoices(packageData, resources);
            const normalizedDocument = {
                format: 'entryroot.plugin-bundle',
                formatVersion: '1',
                package: packageData,
                requires,
                resources,
            };
            const canonical = canonicalizeJson(normalizedDocument, true);
            const resourceLedgers = resources.map((resource) => {
                const record = context.registry.foundation(resource.foundation);
                return record.provider.resourceLedger(resource.profile, resource.data);
            });
            const summary = {
                foundations: resources.map((resource) => {
                    const record = context.registry.foundation(resource.foundation);
                    return record.provider.summarizeResource(resource.profile, resource.data);
                }),
            };
            return deepFreeze({
                state: 'ADMITTED_FOR_REVIEW',
                providerId: BUNDLE_PACKAGE_PROVIDER_ID,
                document,
                normalizedDocument,
                sourceDigest: await sha256Hex(bytes),
                admittedDigest: await sha256Hex(canonical),
                catalogDigest: await context.registry.trustDigestFor(requires.foundations),
                summary,
                ledger: {
                    rawBytes: bytes.byteLength,
                    canonicalBytes: encoder.encode(canonical).byteLength,
                    resources: resources.length,
                    resourceLedgers,
                },
                usedBlockTypes: [],
            });
        },
        inventoryState(admitted, sourceKind) {
            const count = admitted.normalizedDocument.resources.length;
            return sourceKind === 'installed' ? `설치됨 · 구성 ${count}개 제공` : '검토 필요';
        },
        buildReview(admitted, context) {
            const sections = [];
            for (const resource of admitted.normalizedDocument.resources) {
                const record = context.registry.foundation(resource.foundation);
                sections.push(...record.provider.reviewResource(resource.profile, resource.data));
            }
            const choiceGroups = admitted.normalizedDocument.package.presentation?.functionChoices || [];
            if (choiceGroups.length)
                sections.push({
                    title: '선택형 블록 표시',
                    items: choiceGroups.map(
                        (group) =>
                            `${group.representative} · ${group.options.map((option) => option.function).join(', ')}`,
                    ),
                });
            return {
                kind: 'plugin-bundle',
                sections,
                requirements: admitted.normalizedDocument.requires.foundations,
                cost: admitted.ledger,
                collisionIds: [],
            };
        },
        currentTrustDigest(admitted, registry) {
            return registry.trustDigestFor(admitted.normalizedDocument.requires.foundations);
        },
    });
}
