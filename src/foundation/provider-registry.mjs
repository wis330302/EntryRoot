'use strict';

import {
    AdmissionError,
    LIMITS,
    admissionLimits,
    canonicalizeJson,
    parseStrictJson,
    sha256Hex,
} from './admission.mjs';

const FOUNDATION_ID = /^[a-z][a-z0-9]*(?:\.[a-z][a-z0-9-]*)+$/;
const VERSION = /^[1-9][0-9]{0,7}$/;
const PRODUCT_PATH = /^[a-z0-9][a-z0-9._/-]*\.(?:json|mjs)$/;
const DEFAULT_MESSAGE_LIMIT = 65536;
const MAX_MESSAGE_LIMIT = 8388608;

function registryError(code) {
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

function descriptorOf(bytes) {
    const parsed = parseStrictJson(bytes).value;
    if (
        !exactObject(parsed, ['format', 'formatVersion', 'foundation', 'requires']) ||
        parsed.format !== 'entryroot.foundation-descriptor' ||
        parsed.formatVersion !== '1' ||
        !exactObject(parsed.foundation, ['id', 'apiVersion', 'profiles']) ||
        typeof parsed.foundation.id !== 'string' ||
        !FOUNDATION_ID.test(parsed.foundation.id) ||
        typeof parsed.foundation.apiVersion !== 'string' ||
        !VERSION.test(parsed.foundation.apiVersion) ||
        !Array.isArray(parsed.foundation.profiles) ||
        !parsed.foundation.profiles.length ||
        parsed.foundation.profiles.length > 16 ||
        parsed.foundation.profiles.some(
            (profile) => typeof profile !== 'string' || profile.length < 3 || profile.length > 128,
        ) ||
        new Set(parsed.foundation.profiles).size !== parsed.foundation.profiles.length ||
        !exactObject(parsed.requires, ['foundations']) ||
        !Array.isArray(parsed.requires.foundations) ||
        parsed.requires.foundations.length > 16
    ) {
        registryError('FOUNDATION_DESCRIPTOR_INVALID');
    }
    for (const requirement of parsed.requires.foundations) {
        if (
            !exactObject(requirement, ['id', 'apiVersion']) ||
            typeof requirement.id !== 'string' ||
            !FOUNDATION_ID.test(requirement.id) ||
            typeof requirement.apiVersion !== 'string' ||
            !VERSION.test(requirement.apiVersion)
        ) {
            registryError('FOUNDATION_DESCRIPTOR_INVALID');
        }
    }
    if (
        new Set(parsed.requires.foundations.map((item) => item.id)).size !==
        parsed.requires.foundations.length
    ) {
        registryError('FOUNDATION_DESCRIPTOR_DEPENDENCY_DUPLICATE');
    }
    return parsed;
}

// 설명서를 모두 읽은 뒤 의존성을 확인하므로 등록 순서에 의존하지 않는다.
function assertAcyclic(records) {
    const state = new Map();
    const visit = (id) => {
        if (state.get(id) === 'visiting') registryError('FOUNDATION_DEPENDENCY_CYCLE');
        if (state.get(id) === 'done') return;
        const record = records.get(id);
        if (!record) registryError('FOUNDATION_DEPENDENCY_UNREGISTERED');
        state.set(id, 'visiting');
        for (const requirement of record.descriptor.requires.foundations) {
            const dependency = records.get(requirement.id);
            if (!dependency || dependency.descriptor.foundation.apiVersion !== requirement.apiVersion) {
                registryError('FOUNDATION_DEPENDENCY_VERSION_MISMATCH');
            }
            visit(requirement.id);
        }
        state.set(id, 'done');
    };
    for (const id of records.keys()) visit(id);
}

function assertFoundationProvider(provider, descriptor) {
    if (
        !provider ||
        typeof provider !== 'object' ||
        provider.id !== descriptor.foundation.id ||
        provider.apiVersion !== descriptor.foundation.apiVersion ||
        typeof provider.validateResource !== 'function'
    ) {
        registryError('FOUNDATION_MODULE_CONTRACT_INVALID');
    }
    const declared = new Set(descriptor.foundation.profiles);
    if (
        !Array.isArray(provider.profiles) ||
        provider.profiles.length !== declared.size ||
        provider.profiles.some((profile) => !declared.has(profile))
    ) {
        registryError('FOUNDATION_MODULE_PROFILE_MISMATCH');
    }
    if (
        provider.messageLimits !== undefined &&
        (!exactObject(provider.messageLimits, ['requestBytes', 'responseBytes']) ||
            !Number.isInteger(provider.messageLimits.requestBytes) ||
            provider.messageLimits.requestBytes < DEFAULT_MESSAGE_LIMIT ||
            provider.messageLimits.requestBytes > MAX_MESSAGE_LIMIT ||
            !Number.isInteger(provider.messageLimits.responseBytes) ||
            provider.messageLimits.responseBytes < DEFAULT_MESSAGE_LIMIT ||
            provider.messageLimits.responseBytes > MAX_MESSAGE_LIMIT)
    ) {
        registryError('FOUNDATION_MODULE_MESSAGE_LIMIT_INVALID');
    }
}

function assertPackageProvider(provider) {
    if (
        !provider ||
        typeof provider !== 'object' ||
        typeof provider.id !== 'string' ||
        !provider.id ||
        typeof provider.matches !== 'function' ||
        typeof provider.admit !== 'function' ||
        typeof provider.buildReview !== 'function' ||
        typeof provider.inventoryState !== 'function' ||
        typeof provider.currentTrustDigest !== 'function'
    ) {
        registryError('PACKAGE_PROVIDER_CONTRACT_INVALID');
    }
    if (
        provider.maxRawNestingDepth !== undefined &&
        (!Number.isInteger(provider.maxRawNestingDepth) ||
            provider.maxRawNestingDepth < LIMITS.raw.maxNestingDepth ||
            provider.maxRawNestingDepth > LIMITS.raw.maxNestingDepth + 3)
    ) {
        registryError('PACKAGE_PROVIDER_NESTING_LIMIT_INVALID');
    }
}

export class ProviderRegistry {
    constructor() {
        this.packageProviders = new Map();
        this.foundationRecords = new Map();
        this.officialInitialized = false;
        this.registryDigest = null;
    }

    registerPackageProvider(provider) {
        assertPackageProvider(provider);
        if (this.packageProviders.has(provider.id)) registryError('PACKAGE_PROVIDER_DUPLICATE');
        this.packageProviders.set(provider.id, provider);
        return provider;
    }

    // 초기화가 끝나기 전까지 제공자 목록을 지역 변수에 두어 일부만 등록되는 상황을 피한다.
    async initializeOfficial(entries, io) {
        if (this.officialInitialized || !Array.isArray(entries) || typeof io?.readDescriptor !== 'function') {
            registryError('FOUNDATION_REGISTRY_INITIALIZATION_INVALID');
        }
        const paths = new Set();
        const modules = new Set();
        const records = new Map();
        for (const entry of entries) {
            if (
                !exactObject(entry, ['descriptorPath', 'descriptorDigest', 'modulePath', 'createProvider']) ||
                typeof entry.descriptorPath !== 'string' ||
                !PRODUCT_PATH.test(entry.descriptorPath) ||
                entry.descriptorPath.includes('/../') ||
                typeof entry.modulePath !== 'string' ||
                !PRODUCT_PATH.test(entry.modulePath) ||
                entry.modulePath.includes('/../') ||
                typeof entry.createProvider !== 'function' ||
                typeof entry.descriptorDigest !== 'string' ||
                !/^[0-9a-f]{64}$/.test(entry.descriptorDigest) ||
                paths.has(entry.descriptorPath) ||
                modules.has(entry.modulePath)
            ) {
                registryError('FOUNDATION_PRODUCT_REGISTRY_INVALID');
            }
            paths.add(entry.descriptorPath);
            modules.add(entry.modulePath);
            const bytes = await io.readDescriptor(entry.descriptorPath);
            if (!(bytes instanceof Uint8Array) || (await sha256Hex(bytes)) !== entry.descriptorDigest) {
                registryError('FOUNDATION_DESCRIPTOR_DIGEST_MISMATCH');
            }
            const descriptor = descriptorOf(bytes);
            const id = descriptor.foundation.id;
            if (records.has(id)) registryError('FOUNDATION_DESCRIPTOR_DUPLICATE');
            records.set(
                id,
                Object.freeze({
                    descriptor,
                    descriptorDigest: entry.descriptorDigest,
                    descriptorPath: entry.descriptorPath,
                    modulePath: entry.modulePath,
                    provider: null,
                }),
            );
        }
        assertAcyclic(records);
        for (const [id, record] of [...records].sort(([left], [right]) => left.localeCompare(right, 'en'))) {
            const entry = entries.find((item) => item.modulePath === record.modulePath);
            const provider = entry.createProvider(record.descriptor);
            assertFoundationProvider(provider, record.descriptor);
            records.set(id, Object.freeze({ ...record, provider }));
        }
        this.foundationRecords = records;
        this.registryDigest = await sha256Hex(
            canonicalizeJson({
                schema: 'entryroot.foundation-registry/1',
                foundations: [...records]
                    .sort(([left], [right]) => left.localeCompare(right, 'en'))
                    .map(([id, record]) => ({
                        id,
                        apiVersion: record.descriptor.foundation.apiVersion,
                        descriptorDigest: record.descriptorDigest,
                    })),
            }),
        );
        this.officialInitialized = true;
        return this.registryDigest;
    }

    foundation(id) {
        return this.foundationRecords.get(id) || null;
    }

    resolveFoundations(requirements) {
        if (!this.officialInitialized || !Array.isArray(requirements)) {
            registryError('FOUNDATION_REQUIREMENTS_INVALID');
        }
        const resolved = [];
        const seen = new Set();
        for (const requirement of requirements) {
            if (
                !exactObject(requirement, ['id', 'apiVersion']) ||
                typeof requirement.id !== 'string' ||
                typeof requirement.apiVersion !== 'string' ||
                seen.has(requirement.id)
            ) {
                registryError('FOUNDATION_REQUIREMENTS_INVALID');
            }
            seen.add(requirement.id);
            const record = this.foundationRecords.get(requirement.id);
            if (!record) registryError('FOUNDATION_NOT_REGISTERED');
            if (record.descriptor.foundation.apiVersion !== requirement.apiVersion) {
                registryError('FOUNDATION_API_VERSION_MISMATCH');
            }
            resolved.push(record);
        }
        return resolved;
    }

    async trustDigestFor(requirements) {
        const records = this.resolveFoundations(requirements);
        return sha256Hex(
            canonicalizeJson({
                schema: 'entryroot.foundation-trust/1',
                foundations: records
                    .map((record) => ({
                        id: record.descriptor.foundation.id,
                        apiVersion: record.descriptor.foundation.apiVersion,
                        descriptorDigest: record.descriptorDigest,
                    }))
                    .sort((left, right) => left.id.localeCompare(right.id, 'en')),
            }),
        );
    }

    // 하나의 문서를 두 제공자가 처리할 수 있으면 등록 순서에 따라 결과가 달라지므로 거부한다.
    async admit(bytes, options = {}) {
        const official = options.official === true;
        const base = admissionLimits(official).raw.maxNestingDepth;
        const depthOf = () => base + 3;
        const maxNestingDepth = Math.max(base, ...[...this.packageProviders.values()].map(depthOf));
        const parsed = parseStrictJson(bytes, maxNestingDepth, official);
        const document = parsed.value;
        const providers = [...this.packageProviders.values()].filter((provider) =>
            provider.matches(document),
        );
        if (providers.length !== 1)
            registryError(providers.length ? 'PACKAGE_PROVIDER_AMBIGUOUS' : 'PACKAGE_FORMAT_UNSUPPORTED');
        if (parsed.ledger.maxDepth > depthOf(providers[0])) {
            throw new AdmissionError('ERP_STRUCTURE_LIMIT', '', 0);
        }
        return providers[0].admit(bytes, { registry: this, parsedDocument: document, official });
    }

    packageProvider(admitted) {
        const provider = this.packageProviders.get(admitted?.providerId);
        if (!provider) registryError('PACKAGE_PROVIDER_NOT_REGISTERED');
        return provider;
    }

    inventoryState(admitted, sourceKind) {
        return this.packageProvider(admitted).inventoryState(admitted, sourceKind);
    }

    buildReview(admitted, context) {
        return this.packageProvider(admitted).buildReview(admitted, context);
    }

    currentTrustDigest(admitted) {
        return this.packageProvider(admitted).currentTrustDigest(admitted, this);
    }

    messageLimitsFor(packageAdmission, foundationId) {
        const requirement = packageAdmission?.normalizedDocument?.requires?.foundations?.find(
            (item) => item.id === foundationId,
        );
        if (!requirement) registryError('FOUNDATION_REQUEST_NOT_DECLARED');
        const record = this.foundationRecords.get(requirement.id);
        if (!record) registryError('FOUNDATION_REQUEST_UNAVAILABLE');
        return (
            record.provider.messageLimits ||
            Object.freeze({
                requestBytes: DEFAULT_MESSAGE_LIMIT,
                responseBytes: DEFAULT_MESSAGE_LIMIT,
            })
        );
    }

    async requestFoundation(packageAdmission, request) {
        const requirement = packageAdmission?.normalizedDocument?.requires?.foundations?.find(
            (item) => item.id === request?.foundation,
        );
        if (!requirement) registryError('FOUNDATION_REQUEST_NOT_DECLARED');
        const record = this.foundationRecords.get(requirement.id);
        if (!record || typeof record.provider.handleRequest !== 'function') {
            registryError('FOUNDATION_REQUEST_UNAVAILABLE');
        }
        return record.provider.handleRequest(request, { packageAdmission });
    }
}

export function createProviderRegistry() {
    return new ProviderRegistry();
}
