'use strict';

import {
    AdmissionError,
    LIMITS,
    admissionLimits,
    admitPackage,
    boundedDiagnostic,
    canonicalizeJson,
    sha256Hex,
} from './admission.mjs';
import {
    CATALOG,
    SUPPORTED_CATALOGS,
    buildCommitPlan,
    describeCommit,
    publicBlockSummary,
} from './catalog.mjs';
import {
    deletePackageRecord,
    fillSurfaceSelectionRecords,
    listPackageRecords,
    listSurfaceSelectionRecords,
    readBuiltinEditorSettings,
    readPackageRecord,
    setCodeEnabled,
    storePackageRecord,
    writeEditorSettings,
    writeSurfaceSelectionRecord,
} from './package-store.mjs';
import {
    CODE_PACKAGE_PROVIDER_ID,
    createCodePackageProvider,
    canRunCode,
    createCodeSession,
    approvedGrant,
    invalidateCode,
} from './code-plugins.mjs';
import { createProviderRegistry } from './provider-registry.mjs';
import { createDataAdmissions } from './data-admissions.mjs';
import { BLOCK_PACKAGE_PROVIDER_ID, createBlockPackageProvider } from './block-provider.mjs';
import { BUNDLE_PACKAGE_PROVIDER_ID, createBundlePackageProvider } from './bundle-provider.mjs';
import * as officialPackageCatalog from '../official/packages.mjs';
import { modeScripts } from '../official/page-scripts.mjs';
import { readEditorMode } from './editor-mode.mjs';
import { createArchiveReader } from './archive-reader.mjs';
import { OFFICIAL_FOUNDATIONS } from '../official/foundations.mjs';
import {
    collectSurfaceCandidates,
    resolveSurfaceState,
    selectSurface,
} from '../foundations/editor-surface/controller.mjs';
import { EDITOR_SURFACE_FOUNDATION_ID } from '../foundations/editor-surface/provider.mjs';
import { BLOCK_DATA_FOUNDATION_ID } from '../foundations/block-data/provider.mjs';
import { BLOCK_RUNTIME_FOUNDATION_ID } from '../foundations/block-runtime/provider.mjs';
import { BLOCK_AUTHORING_FOUNDATION_ID } from '../foundations/block-authoring/provider.mjs';
import { parseOfficialPresentation } from './presentation.mjs';
import { buildBlockPresentation } from '../foundations/block-data/presentation.mjs';
import {
    nativeContributions,
    nativeOptionSlots,
    sameNativeOption,
} from '../foundations/block-data/native-options.mjs';
import {
    actionPreview,
    editorDefaults,
    editorFacts,
    editorView,
    filterFacts,
    settingsFor,
} from '../foundations/block-data/editor-tools.mjs';

const manifest = chrome.runtime.getManifest();
if (manifest.manifest_version !== 3) throw new Error('ENTRYROOT_FOUNDATION_REQUIRES_MV3');

const SELF_ORIGIN = new URL(chrome.runtime.getURL('/')).origin;
const INDEX_BASE = chrome.runtime.getURL('entry/index.html');
const REVIEW_BASE = chrome.runtime.getURL('entry/review.html');
const WORKER_EPOCH = crypto.randomUUID();
const ENTRY_ORIGIN = 'https://playentry.org';
const panelTargets = new Map();
const inventories = new Map();
const stagedPackages = new Map();
const reviews = new Map();
const reviewsByDocument = new Map();
const portStates = new WeakMap();

class FoundationError extends Error {
    constructor(code) {
        super(code);
        this.name = 'FoundationError';
        this.code = code;
    }
}

function fail(code) {
    throw new FoundationError(code);
}

function panelHash(panelToken, reviewToken) {
    const params = new URLSearchParams({ host: panelToken });
    if (reviewToken) params.set('review', reviewToken);
    return `#${params}`;
}

function parsePanelUrl(value) {
    let url;
    try {
        url = new URL(value);
    } catch {
        return null;
    }
    if (
        url.origin !== SELF_ORIGIN ||
        (url.pathname !== new URL(INDEX_BASE).pathname && url.pathname !== new URL(REVIEW_BASE).pathname)
    ) {
        return null;
    }
    const params = new URLSearchParams(url.hash.slice(1));
    const allowed =
        url.pathname === new URL(INDEX_BASE).pathname ? new Set(['host']) : new Set(['host', 'review']);
    if ([...params.keys()].some((key) => !allowed.has(key))) return null;
    const panelToken = params.get('host');
    const reviewToken = params.get('review');
    if (!/^[0-9a-f-]{36}$/.test(panelToken || '')) return null;
    if (url.pathname === new URL(REVIEW_BASE).pathname && !/^[0-9a-f-]{36}$/.test(reviewToken || ''))
        return null;
    if (url.pathname === new URL(INDEX_BASE).pathname && reviewToken) return null;
    return {
        route: url.pathname === new URL(INDEX_BASE).pathname ? 'index' : 'review',
        panelToken,
        reviewToken,
        exactUrl: url.href,
    };
}

function supportedEntryUrl(value) {
    try {
        const url = new URL(value);
        return url.origin === ENTRY_ORIGIN && /^\/ws(?:\/|$)/.test(url.pathname);
    } catch {
        return false;
    }
}

async function bundledCatalogDigest() {
    const response = await fetch(chrome.runtime.getURL('sdk/catalog.mjs'), {
        cache: 'no-store',
    });
    if (!response.ok) throw new Error('FOUNDATION_CATALOG_BYTES_UNAVAILABLE');
    return sha256Hex(await response.arrayBuffer());
}

const catalogDigestPromise = bundledCatalogDigest();

const providerRegistry = createProviderRegistry();
providerRegistry.registerPackageProvider(
    createBlockPackageProvider({
        admit: async (bytes, official = false) =>
            admitPackage(bytes, {
                catalog: CATALOG,
                catalogs: SUPPORTED_CATALOGS,
                catalogDigest: await catalogDigestPromise,
                describe: describeCommit,
                official,
            }),
        trustDigest: () => catalogDigestPromise,
        publicBlockSummary,
    }),
);
providerRegistry.registerPackageProvider(createBundlePackageProvider());
providerRegistry.registerPackageProvider(createCodePackageProvider());

let officialFoundationError = null;
const providerRegistryReadyPromise = providerRegistry
    .initializeOfficial(OFFICIAL_FOUNDATIONS, {
        async readDescriptor(path) {
            const response = await fetch(chrome.runtime.getURL(path), { cache: 'no-store' });
            if (!response.ok) throw new Error('FOUNDATION_DESCRIPTOR_BYTES_UNAVAILABLE');
            return new Uint8Array(await response.arrayBuffer());
        },
    })
    .catch((error) => {
        officialFoundationError = error;
    });

// 모든 패키지에 같은 제공자 집합과 기반 설명서를 적용한다.
async function readyProviderRegistry() {
    await providerRegistryReadyPromise;
    return providerRegistry;
}

// 목록에는 상태와 식별 정보만 보낸다. 설치할 코드 원문은 검토 화면에서 요청한다.
function publicInventory(snapshot) {
    return {
        editorMode: snapshot.editorMode,
        viewState: snapshot.viewState,
        message: snapshot.message || '',
        surfaceSlots: snapshot.surfaceSlots || [],
        editorTools: snapshot.editorTools || [],
        items: snapshot.items.map((item) => ({
            candidateId: item.candidateId,
            coordinate: item.coordinate,
            name: item.name,
            packageId: item.packageId,
            version: item.version,
            stateLabel: item.stateLabel,
            diagnosticCode: item.diagnosticCode || '',
            reviewable: Boolean(item.reviewable),
            removable: item.sourceKind === 'installed',
            ...(item.code ? { code: item.code } : {}),
        })),
    };
}

function exactObject(value, keys) {
    return Boolean(
        value &&
        typeof value === 'object' &&
        !Array.isArray(value) &&
        Object.keys(value).length === keys.length &&
        keys.every((key) => Object.hasOwn(value, key)),
    );
}

async function admitBytes(bytes, official = false) {
    const registry = await readyProviderRegistry();
    return registry.admit(bytes, { official: official === true });
}

// 확장에 포함된 ERP와 표시 자료는 목록에 기록된 지문을 통과해야 한다.
async function loadOfficialPackageRecords(descriptors = officialPackageCatalog.OFFICIAL_PACKAGES) {
    const records = [];
    const paths = new Set();
    for (const descriptor of descriptors) {
        const hasPresentation = exactObject(descriptor, [
            'path',
            'sourceDigest',
            'presentationPath',
            'presentationDigest',
        ]);
        if (
            (!hasPresentation && !exactObject(descriptor, ['path', 'sourceDigest'])) ||
            typeof descriptor.path !== 'string' ||
            !/^official\/[a-z0-9][a-z0-9._/-]*\.erp$/.test(descriptor.path) ||
            descriptor.path.includes('/../') ||
            paths.has(descriptor.path) ||
            typeof descriptor.sourceDigest !== 'string' ||
            !/^[0-9a-f]{64}$/.test(descriptor.sourceDigest) ||
            (hasPresentation &&
                (typeof descriptor.presentationPath !== 'string' ||
                    !/^official\/[a-z0-9][a-z0-9._/-]*\.json$/.test(descriptor.presentationPath) ||
                    descriptor.presentationPath.includes('/../') ||
                    typeof descriptor.presentationDigest !== 'string' ||
                    !/^[0-9a-f]{64}$/.test(descriptor.presentationDigest)))
        )
            continue;
        paths.add(descriptor.path);
        try {
            const response = await fetch(chrome.runtime.getURL(descriptor.path), {
                cache: 'no-store',
            });
            if (!response.ok) continue;
            const bytes = new Uint8Array(await response.arrayBuffer());

            if (
                !bytes.byteLength ||
                bytes.byteLength > admissionLimits(true).raw.maxRawBytesPerFile ||
                (await sha256Hex(bytes)) !== descriptor.sourceDigest
            )
                continue;
            let presentation = null;
            if (hasPresentation) {
                try {
                    const presentationResponse = await fetch(
                        chrome.runtime.getURL(descriptor.presentationPath),
                        { cache: 'no-store' },
                    );
                    const presentationBytes = presentationResponse.ok
                        ? new Uint8Array(await presentationResponse.arrayBuffer())
                        : null;
                    if (
                        presentationBytes &&
                        (await sha256Hex(presentationBytes)) === descriptor.presentationDigest
                    ) {
                        presentation = parseOfficialPresentation(presentationBytes, descriptor.sourceDigest);
                    }
                } catch {}
            }
            records.push({
                sourceKind: 'official',
                locator: descriptor.path,
                bytes,
                sourceDigest: descriptor.sourceDigest,
                presentation,
            });
        } catch {}
    }
    return records;
}

let officialPackageRecordsPromise;
function officialRecords() {
    return (officialPackageRecordsPromise ??= loadOfficialPackageRecords());
}
const readOfficialArchives = createArchiveReader(
    officialPackageCatalog,
    loadOfficialPackageRecords,
    async (asset) => {
        const response = await fetch(chrome.runtime.getURL(asset), { cache: 'no-store' });
        if (!response.ok) fail('OFFICIAL_ARCHIVE_MISSING');
        return new Uint8Array(await response.arrayBuffer());
    },
);

const officialAdmissions = new WeakMap();
const blockAdmissions = new WeakMap();
const dataAdmissions = createDataAdmissions({
    admit: (bytes) => admitBytes(bytes),
    canReuse: (result) =>
        result.providerId === BLOCK_PACKAGE_PROVIDER_ID || result.providerId === BUNDLE_PACKAGE_PROVIDER_ID,
    trustDigest: async (admitted) => (await readyProviderRegistry()).currentTrustDigest(admitted),
});
function admitApprovedRecord(record) {
    if (record.sourceKind !== 'official') return dataAdmissions.read(record);
    let pending = officialAdmissions.get(record);
    if (!pending) {
        pending = admitBytes(record.bytes, true).catch((error) => {
            officialAdmissions.delete(record);
            throw error;
        });
        officialAdmissions.set(record, pending);
    }
    return pending;
}

function blockAdmissionForPresentation(source, admitted, block) {
    if (admitted.providerId === BLOCK_PACKAGE_PROVIDER_ID) return Promise.resolve(block);
    const admit = async () =>
        admitPackage(new TextEncoder().encode(canonicalizeJson(block.data, true)), {
            catalog: CATALOG,
            catalogs: SUPPORTED_CATALOGS,
            catalogDigest: await catalogDigestPromise,
            describe: describeCommit,
            official: source.sourceKind === 'official',
        });
    let pending = blockAdmissions.get(admitted);
    if (!pending) {
        pending = admit().catch((error) => {
            blockAdmissions.delete(admitted);
            throw error;
        });
        blockAdmissions.set(admitted, pending);
    }
    return pending;
}

let presentationWarmup;
async function warmPresentation() {
    const records = await officialRecords();
    for (const record of records) {
        try {
            const admitted = await admitApprovedRecord(record);
            const block =
                admitted.providerId === BLOCK_PACKAGE_PROVIDER_ID
                    ? admitted
                    : admitted.normalizedDocument?.resources?.find(
                          (item) => item.foundation === BLOCK_DATA_FOUNDATION_ID,
                      );
            if (block) await blockAdmissionForPresentation(record, admitted, block);
        } catch {}
    }
}

function isBlockCollection(document) {
    if (
        typeof document?.package?.id !== 'string' ||
        document.package.id.startsWith('org.entryroot.official-')
    )
        return false;
    if (document?.format === 'entryroot.erp-data') return Boolean(document.functions?.length);
    return (
        document?.format === 'entryroot.plugin-bundle' &&
        Array.isArray(document.resources) &&
        document.resources.length > 0 &&
        document.resources.every(
            (r) => r?.foundation === BLOCK_DATA_FOUNDATION_ID && r.data?.functions?.length,
        )
    );
}

function visibleInLite(record) {
    if (!record || typeof record.codeEnabled === 'boolean') return false;
    try {
        return isBlockCollection(JSON.parse(new TextDecoder().decode(record.bytes)));
    } catch {
        return false;
    }
}

async function bundledPackageIds(official) {
    const officialIds = new Set();
    for (const record of official) {
        try {
            const admitted = await admitApprovedRecord(record);
            if (admitted.sourceDigest === record.sourceDigest) {
                officialIds.add(admitted.document.package.id);
            }
        } catch {}
    }
    return officialIds;
}

// 같은 ID의 동봉 패키지와 설치본이 동시에 팔레트에 나타나지 않도록 한다.
async function listApprovedPackageRecords(lite = false) {
    const [official, installed] = await Promise.all([lite ? [] : officialRecords(), listPackageRecords()]);

    const officialIds = await bundledPackageIds(official);
    return [
        ...official,
        ...installed
            .filter((record) => {
                if (lite) return visibleInLite(record);
                if (typeof record.codeEnabled === 'boolean') return false;
                try {
                    const document = JSON.parse(new TextDecoder().decode(record.bytes));
                    return !officialIds.has(document.package?.id);
                } catch {
                    return true;
                }
            })
            .map((record) => ({
                sourceKind: 'installed',
                locator: record.coordinate,
                coordinate: record.coordinate,
                bytes: record.bytes,
                sourceDigest: record.sourceDigest,
                editorProfile: record.editorProfile,
                presentation: null,
            })),
    ];
}

function coordinateOf(admitted) {
    return `${admitted.document.package.id}@${admitted.document.package.version}`;
}

async function editorProfile({ editor, sourceDigest, official, stored }) {
    const { revision = 0, values } = official ? await readBuiltinEditorSettings(sourceDigest) : stored || {};
    try {
        editorDefaults(editor, values);
        return { revision, values: settingsFor(editor, values) };
    } catch {
        return { revision, values: settingsFor(editor) };
    }
}

async function editorToolFacts(target, names, documentId) {
    if (!target.lite && documentId && names.length) {
        try {
            const { value } = await invokeMain(target, { kind: 'EDITOR_TOOL_FACTS', names }, documentId);
            if (value.status === 'READY') return filterFacts(names, value.facts);
        } catch {
            /* 정지된 작품이 없어도 설정은 사용할 수 있다. */
        }
    }
    return {};
}

async function editorToolViews(target, tools) {
    if (target.lite || !tools.length) return [];
    const names = [...new Set(tools.flatMap((tool) => editorFacts(tool.editor)))];
    const facts = await editorToolFacts(target, names, target.documentId);
    return Promise.all(
        tools.map(async (tool) => ({
            name: tool.name,
            coordinate: tool.coordinate,
            sourceDigest: tool.sourceDigest,
            editor: tool.editor,
            facts: filterFacts(editorFacts(tool.editor), facts),
            ...(tool.dropdowns ? { dropdowns: tool.dropdowns } : {}),
            ...(await editorProfile(tool)),
        })),
    );
}

// 선택 기록이 남아 있어도 현재 설치된 패키지에서 제공하는 편집 영역만 연결한다.
async function surfaceStateFromRecords(lite = false) {
    const registry = await readyProviderRegistry();

    const sources = await listApprovedPackageRecords(lite);
    const admissions = [];
    const contributions = [];
    const tools = [];
    const settingMenus = [];
    for (const record of sources) {
        try {
            const admitted = await admitApprovedRecord(record);
            if (
                record.sourceDigest === admitted.sourceDigest &&
                (record.sourceKind === 'official' || record.coordinate === coordinateOf(admitted))
            ) {
                admissions.push(admitted);
                const data =
                    admitted.providerId === BLOCK_PACKAGE_PROVIDER_ID
                        ? admitted.document
                        : admitted.normalizedDocument?.resources?.find(
                              (item) => item.foundation === BLOCK_DATA_FOUNDATION_ID,
                          )?.data;
                if (data)
                    contributions.push(
                        ...nativeContributions(admitted, data, record.presentation || data.presentation),
                    );
                if (!lite && data?.dropdowns) {
                    const rules = data.dropdowns.filter((row) => row.target.setting);
                    if (rules.length)
                        settingMenus.push({
                            packageId: data.package.id,
                            digest: admitted.sourceDigest,
                            rules,
                        });
                }
                if (!lite && data?.editor)
                    tools.push({
                        name: admitted.document.package.name,
                        coordinate: coordinateOf(admitted),
                        sourceDigest: admitted.sourceDigest,
                        editor: data.editor,
                        stored: record.editorProfile,
                        official: record.sourceKind === 'official',
                    });
            }
        } catch {}
    }
    if (settingMenus.length) {
        const menus = globalThis[Symbol.for('entryroot.dropdown-options/1')].ordered(settingMenus);
        for (const tool of tools) {
            const id = tool.coordinate.split('@')[0];
            const sources = menus.filter((s) =>
                s.rules.some((r) => r.target.plugin === id || r.target.plugin === '*'),
            );
            if (sources.length) tool.dropdowns = sources;
        }
    }
    const candidates = collectSurfaceCandidates(admissions, registry);
    const selections = await listSurfaceSelectionRecords();
    const blockOptions = nativeOptionSlots(contributions, selections);
    if (lite) return { blockOptions, selections, slots: [], admissions, candidates, registry, tools };
    const resolved = await resolveSurfaceState(candidates, selections, writeSurfaceSelectionRecord, 'ko');
    return { ...resolved, candidates, admissions, registry, blockOptions, selections, tools };
}

async function refreshSurfaceTarget(target, exactDocumentId) {
    try {
        if (!target.lite) await surfaceStateFromRecords();
    } finally {
        const documentId = exactDocumentId || target.documentId;
        const updates = target.lite
            ? []
            : [chrome.tabs.sendMessage(target.tabId, { kind: 'entryroot/surface-refresh' }, { documentId })];

        for (const peer of panelTargets.values()) {
            if (peer.lite || peer.tabId === target.tabId || !peer.documentId) continue;
            updates.push(
                chrome.tabs.sendMessage(
                    peer.tabId,
                    { kind: 'entryroot/block-refresh' },
                    {
                        documentId: peer.documentId,
                    },
                ),
            );
        }
        await Promise.allSettled(updates);
    }
}

function stagedFor(panelToken) {
    let staged = stagedPackages.get(panelToken);
    if (!staged) {
        staged = new Map();
        stagedPackages.set(panelToken, staged);
    }
    return staged;
}

function decodeImport(payload) {
    if (
        !exactObject(payload, ['name', 'size', 'base64']) ||
        typeof payload.name !== 'string' ||
        payload.name.length < 1 ||
        payload.name.length > 255 ||
        !payload.name.toLowerCase().endsWith('.erp') ||
        !Number.isSafeInteger(payload.size) ||
        payload.size < 1 ||
        payload.size > LIMITS.raw.maxRawBytesPerFile ||
        typeof payload.base64 !== 'string' ||
        payload.base64.length > Math.ceil(LIMITS.raw.maxRawBytesPerFile / 3) * 4 + 8
    ) {
        fail(
            payload?.size > LIMITS.raw.maxRawBytesPerFile
                ? 'ERP_FILE_BYTES_LIMIT'
                : 'ERP_SOURCE_UNREADABLE_OR_STALE',
        );
    }
    let binary;
    try {
        binary = atob(payload.base64);
    } catch {
        fail('ERP_SOURCE_UNREADABLE_OR_STALE');
    }
    if (binary.length !== payload.size) fail('ERP_SOURCE_UNREADABLE_OR_STALE');
    const bytes = new Uint8Array(binary.length);
    for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index);
    return bytes;
}

// 후보 ID는 이 목록에서만 유효하다. 목록을 갱신하면 이전 화면에서 보낸 변경 요청은 거절한다.
async function scanLibrary(panelToken, revalidate = null) {
    const target = panelTargets.get(panelToken);
    if (!target) fail('AUTH_REVIEW_SOURCE_CHANGED');

    const records = await listPackageRecords();
    const staged = stagedFor(panelToken);
    const sourceCount =
        records.length +
        [...staged.keys()].filter((coordinate) => !records.some((item) => item.coordinate === coordinate))
            .length;
    const aggregateBytes =
        records.reduce((sum, item) => sum + item.bytes.byteLength, 0) +
        [...staged.values()].reduce((sum, item) => sum + item.bytes.byteLength, 0);
    if (sourceCount > LIMITS.folder.maxCandidateFiles) fail('ERP_FOLDER_CANDIDATE_LIMIT');
    if (aggregateBytes > LIMITS.folder.maxAggregateEligibleRawBytes) {
        fail('ERP_FOLDER_AGGREGATE_BYTES_LIMIT');
    }

    const sources = new Map(
        records.map((record) => [
            record.coordinate,
            {
                sourceKind: 'installed',
                locator: record.coordinate,
                bytes: record.bytes,
                sourceDigest: record.sourceDigest,
                codeEnabled: record.codeEnabled,
                codeGrant: record.codeGrant,
            },
        ]),
    );
    for (const [coordinate, item] of staged) sources.set(coordinate, item);

    const items = [];
    let codeAvailable;
    for (const [coordinate, source] of [...sources].sort((left, right) =>
        left[0].localeCompare(right[0], 'en'),
    )) {
        if (target.lite && !visibleInLite(source)) continue;
        const candidateId = crypto.randomUUID();
        try {
            const admitted = await dataAdmissions.read(source, coordinate === revalidate);
            if (coordinate !== coordinateOf(admitted) || source.sourceDigest !== admitted.sourceDigest) {
                fail('ERP_SOURCE_UNREADABLE_OR_STALE');
            }
            const registry = await readyProviderRegistry();
            let code;
            if (admitted.providerId === CODE_PACKAGE_PROVIDER_ID) {
                if (source.sourceKind === 'installed' && typeof source.codeEnabled !== 'boolean') {
                    fail('ERP_SOURCE_UNREADABLE_OR_STALE');
                }
                const page = admitted.document.formatVersion === '1';
                const needsReview =
                    source.sourceKind === 'installed' && source.codeGrant !== admitted.codeGrant;
                if (page) codeAvailable ??= await canRunCode();
                code = {
                    page,
                    needsReview,
                    available: !page || codeAvailable,
                    enabled: !needsReview && source.codeEnabled === true,
                };
            }
            items.push({
                code,
                candidateId,
                locator: source.locator,
                sourceKind: source.sourceKind,
                bytes: source.bytes,
                name: admitted.document.package.name,
                packageId: admitted.document.package.id,
                version: admitted.document.package.version,
                coordinate,
                stateLabel: registry.inventoryState(admitted, source.sourceKind),
                diagnosticCode: '',
                reviewable: source.sourceKind === 'selected' || code?.needsReview === true,
                admitted,
            });
        } catch (error) {
            const diagnostic =
                error instanceof AdmissionError
                    ? boundedDiagnostic(error)
                    : { code: error.code || 'ERP_SOURCE_UNREADABLE_OR_STALE' };
            items.push({
                candidateId,
                locator: source.locator,
                sourceKind: source.sourceKind,
                name: '',
                packageId: '',
                version: '',
                coordinate,
                stateLabel: '사용할 수 없음',
                diagnosticCode: diagnostic.code,
                reviewable: false,
            });
        }
    }

    let surfaceSlots = [];
    let editorTools = [];
    try {
        const resolved = await surfaceStateFromRecords(target.lite);
        surfaceSlots = [...resolved.slots, ...resolved.blockOptions];
        editorTools = await editorToolViews(target, resolved.tools);
    } catch {}
    const snapshot = {
        editorMode: target.lite ? 'lite' : 'normal',
        viewState: 'INVENTORY_READY',
        bindingRevision: target.bindingRevision,
        surfaceSlots,
        editorTools,
        items,
        candidates: new Map(items.map((item) => [item.candidateId, item])),
    };
    inventories.set(panelToken, snapshot);
    return snapshot;
}

async function importPackage(panelToken, payload) {
    const target = panelTargets.get(panelToken);
    if (!target) fail('AUTH_REVIEW_SOURCE_CHANGED');
    const bytes = decodeImport(payload);
    let admitted;
    try {
        admitted = await dataAdmissions.read({ bytes }, true);
    } catch (error) {
        if (error instanceof AdmissionError) fail(boundedDiagnostic(error).code);
        if (typeof error?.code === 'string') fail(error.code);
        throw error;
    }
    if (target.lite && !isBlockCollection(admitted.document)) fail('LITE_BLOCKS_ONLY');
    if (
        !target.lite &&
        (await bundledPackageIds(await officialRecords())).has(admitted.document.package.id)
    ) {
        fail('ERP_PACKAGE_ID_BUNDLED');
    }
    const coordinate = coordinateOf(admitted);

    const installed = await readPackageRecord(coordinate);
    const staged = stagedFor(panelToken);
    const previous = staged.get(coordinate);
    if (
        (installed && installed.sourceDigest !== admitted.sourceDigest) ||
        (previous && previous.sourceDigest !== admitted.sourceDigest)
    ) {
        fail('ERP_PACKAGE_COORDINATE_COLLISION');
    }
    if (!installed) {
        staged.set(coordinate, {
            sourceKind: 'selected',
            locator: payload.name,
            bytes,
            sourceDigest: admitted.sourceDigest,
        });
        target.bindingRevision += 1;
        invalidateAllReviews();
    }
    return publicInventory(await scanLibrary(panelToken));
}

async function resolvePanelTarget(panelToken) {
    const target = panelTargets.get(panelToken);
    if (!target) fail('AUTH_REVIEW_SOURCE_CHANGED');
    let tab;
    try {
        tab = await chrome.tabs.get(target.tabId);
    } catch {
        fail('AUTH_ENTRY_DOCUMENT_CHANGED');
    }
    if (!supportedEntryUrl(tab.url) || tab.id !== target.tabId) {
        fail('AUTH_ENTRY_DOCUMENT_CHANGED');
    }
    return target;
}

// 탭뿐 아니라 발신 프레임과 문서도 대조해 페이지 전환 전에 열린 요청을 구분한다.
async function establishPort(port, message) {
    const sender = port.sender || {};
    if (
        sender.id !== chrome.runtime.id ||
        sender.origin !== SELF_ORIGIN ||
        typeof sender.url !== 'string' ||
        !sender.tab ||
        !Number.isInteger(sender.tab.id) ||
        !Number.isInteger(sender.frameId) ||
        sender.frameId < 1 ||
        typeof sender.documentId !== 'string'
    ) {
        fail('AUTH_UNTRUSTED_SOURCE');
    }
    const parsed = parsePanelUrl(sender.url);
    if (!parsed) fail('AUTH_UNTRUSTED_SOURCE');
    const contexts = await chrome.runtime.getContexts({
        contextTypes: ['TAB'],
        documentIds: [sender.documentId],
        documentUrls: [parsed.exactUrl],
    });
    if (contexts.length !== 1) fail('AUTH_REVIEW_SOURCE_CHANGED');
    const context = contexts[0];
    if (
        context.documentId !== sender.documentId ||
        context.documentOrigin !== SELF_ORIGIN ||
        context.documentUrl !== parsed.exactUrl ||
        context.contextType !== 'TAB' ||
        context.tabId !== sender.tab.id ||
        context.frameId !== sender.frameId
    ) {
        fail('AUTH_UNTRUSTED_SOURCE');
    }
    const target = await resolvePanelTarget(parsed.panelToken);
    if (target.tabId !== sender.tab.id) fail('AUTH_REVIEW_SOURCE_CHANGED');
    if (parsed.route === 'index') {
        if (!exactObject(message?.payload, ['surfaceNonce'])) fail('AUTH_UNTRUSTED_SOURCE');
        const opening =
            typeof message.payload.surfaceNonce === 'string' &&
            message.payload.surfaceNonce === target.surfaceNonce;
        const returning =
            message.payload.surfaceNonce === null && target.returnIndexFrameId === sender.frameId;
        if (!opening && !returning) fail('AUTH_HOST_BINDING_REQUIRED');
        target.surfaceNonce = null;
        target.returnIndexFrameId = null;
        target.indexFrameId = sender.frameId;
    } else {
        const session = reviews.get(parsed.reviewToken);
        if (
            !session ||
            session.panelToken !== parsed.panelToken ||
            session.reviewUrl !== parsed.exactUrl ||
            session.expectedReviewFrameId !== sender.frameId
        ) {
            fail('AUTH_REVIEW_SOURCE_CHANGED');
        }
    }
    return {
        ...parsed,
        contextId: context.contextId,
        documentId: context.documentId,
        frameId: context.frameId,
        target,
    };
}

// 문서마다 등록된 편집기 모듈에 요청을 넘긴다. 이 함수만 호출할 때마다 페이지로 전달된다.
async function entryRootMainBridge(request) {
    'use strict';
    const contract = 'entryroot.block-data.editor/1';
    const editor = globalThis[Symbol.for(contract)];
    if (editor?.contract !== contract || typeof editor.receive !== 'function') {
        return { status: 'NOT_READY', code: 'ENTRY_EDITOR_ADAPTER_NOT_READY' };
    }
    return editor.receive(request);
}

async function executeInEditor(tabId, documentId, script) {
    const target = { tabId };
    if (documentId) target.documentIds = [documentId];
    const results = await chrome.scripting.executeScript({ ...script, target });
    if (
        !Array.isArray(results) ||
        results.length !== 1 ||
        results[0].frameId !== 0 ||
        !results[0].documentId ||
        (documentId && results[0].documentId !== documentId)
    ) {
        fail('AUTH_ENTRY_DOCUMENT_CHANGED');
    }
    return results[0];
}

// 문서 ID를 지정하면 탭을 이동한 뒤 이전 요청이 새 작품에 적용되지 않는다.
async function invokeMain(target, request, exactDocumentId) {
    const response = await executeInEditor(target.tabId, exactDocumentId, {
        world: 'MAIN',
        func: entryRootMainBridge,
        args: [request],
    });
    if (!response.result) fail('AUTH_ENTRY_DOCUMENT_CHANGED');
    return { documentId: response.documentId, value: response.result };
}

async function captureProject(target, exactDocumentId) {
    let result;
    try {
        result = await invokeMain(target, { kind: 'SNAPSHOT' }, exactDocumentId);
    } catch {
        fail('AUTH_ENTRY_DOCUMENT_CHANGED');
    }
    if (result.value.status !== 'READY') {
        fail(`AUTH_ENTRY_SNAPSHOT_${result.value.code || 'FAILED'}`);
    }
    return { documentId: result.documentId, ...result.value };
}

const presentationQueue = new WeakMap();
// 목록이 바뀌어도 같은 문서에서 앞선 표시 요청을 추월하지 않도록 한다.
function presentApprovedCategories(target, exactDocumentId, onStarted) {
    const previous = presentationQueue.get(target) || Promise.resolve();
    const next = previous.then(() => presentCurrentLibrary(target, exactDocumentId, onStarted));
    presentationQueue.set(
        target,
        next.catch(() => {}),
    );
    return next;
}

async function presentCurrentLibrary(target, exactDocumentId, onStarted) {
    let cloneBoundaryRequested = false;
    const byCoordinate = new Map();
    const prefixes = [];
    target.codeSession?.observe(null);
    const activeSources = await listApprovedPackageRecords(target.lite);
    let archives = [];
    if (!target.lite) {
        const saved = await invokeMain(target, { kind: 'PRESENTATION_FUNCTION_IDS' }, exactDocumentId);
        if (saved.value.status !== 'READY' || !Array.isArray(saved.value.functionIds)) {
            fail(`AUTH_ENTRY_PRESENTATION_FUNCTION_IDS_${saved.value.code || 'FAILED'}`);
        }
        target.codeSession?.observe(saved.value.summary);
        const savedPrefixes = new Set(
            saved.value.functionIds
                .map((id) => /^ers0g?([0-9a-f]{24})(?:[0-9a-f]{24})?[0-9a-z]{4}$/.exec(id)?.[1])
                .filter(Boolean),
        );
        archives = await readOfficialArchives(savedPrefixes, activeSources);
    } else if (!activeSources.length) {
        const { value } = await invokeMain(target, { kind: 'PREPARE_EMPTY_PRESENTATION' }, exactDocumentId);
        if (value.status !== 'READY') fail('AUTH_ENTRY_PRESENTATION_NOT_READY');
        if (value.active === false) return { status: 'PRESENTED', count: 0 };
    }
    const sources = [...activeSources, ...archives];
    const archiveSources = new Set(archives);
    if (sources.length) onStarted?.();
    for (const source of sources) {
        if (archiveSources.has(source)) await new Promise((resolve) => setTimeout(resolve, 0));
        try {
            const admitted = await admitApprovedRecord(source);
            const block =
                admitted.providerId === BLOCK_PACKAGE_PROVIDER_ID
                    ? admitted
                    : admitted.normalizedDocument?.resources?.find(
                          (item) => item.foundation === BLOCK_DATA_FOUNDATION_ID,
                      );
            if (!block) continue;
            const coordinate = coordinateOf(admitted);
            if (
                source.sourceDigest !== admitted.sourceDigest ||
                (source.sourceKind === 'installed' && source.locator !== coordinate)
            )
                continue;
            const data = admitted.providerId === BLOCK_PACKAGE_PROVIDER_ID ? admitted.document : block.data;
            let editorSettings;
            if (!target.lite && !archiveSources.has(source) && data.editor) {
                const editor = data.editor;
                const profile = await editorProfile({
                    editor,
                    sourceDigest: admitted.sourceDigest,
                    official: source.sourceKind === 'official',
                    stored: source.editorProfile,
                });
                editorSettings = profile.values;
                if (editor.tabPrefix)
                    prefixes.push({
                        editor,
                        editorSettings,
                        names: editorFacts({ tabPrefix: editor.tabPrefix }),
                    });
            }
            if (!data.functions.length && !data.dropdowns?.length) continue;
            if (data.functions.length && !cloneBoundaryRequested && !archiveSources.has(source)) {
                cloneBoundaryRequested = true;
                try {
                    await invokeMain(target, { kind: 'PREPARE_CLONE_BOUNDARY' }, exactDocumentId);
                } catch {
                    /* 문서 변경은 표시 직전에 다시 확인한다. */
                }
            }
            const blockAdmission = await blockAdmissionForPresentation(source, admitted, block);
            const expectedArchivePrefix =
                officialPackageCatalog.OFFICIAL_PRESENTATION_ARCHIVE_PREFIXES?.[source.sourceDigest];
            if (
                archiveSources.has(source) &&
                expectedArchivePrefix &&
                expectedArchivePrefix !== blockAdmission.admittedDigest.slice(0, 24)
            ) {
                fail('OFFICIAL_ARCHIVE_PREFIX_MISMATCH');
            }

            const key = archiveSources.has(source) ? coordinate + '#' + source.sourceDigest : coordinate;
            const current = byCoordinate.get(key);
            if (current === null) continue;
            if (current && !sameAdmission(current.admitted, admitted)) {
                if (
                    current.blockAdmission.admittedDigest !== blockAdmission.admittedDigest ||
                    current.blockAdmission.catalogDigest !== blockAdmission.catalogDigest
                ) {
                    byCoordinate.set(key, null);
                }
            } else if (!current) {
                byCoordinate.set(key, {
                    admitted,
                    blockAdmission,
                    editorSettings,
                    presentation: source.presentation,
                    presentationArchive: archiveSources.has(source),
                    official: source.sourceKind === 'official',
                });
            }
        } catch (error) {
            if (error?.code === 'OFFICIAL_ARCHIVE_PREFIX_MISMATCH') throw error;
        }
    }

    if (!target.lite && exactDocumentId && chrome.tabs?.sendMessage) {
        const names = [...new Set(prefixes.flatMap((prefix) => prefix.names))];
        const facts = await editorToolFacts(target, names, exactDocumentId);
        const labels = prefixes
            .map(
                (prefix) =>
                    editorView(prefix.editor, prefix.editorSettings, filterFacts(prefix.names, facts))
                        .tabPrefix,
            )
            .filter(Boolean);
        await chrome.tabs
            .sendMessage(
                target.tabId,
                { kind: 'entryroot/editor-labels', labels },
                {
                    documentId: exactDocumentId,
                },
            )
            .catch(() => {});
    }
    const choices = byCoordinate.size > 1 ? await listSurfaceSelectionRecords() : [];
    const {
        packages,
        archives: approvedArchives,
        dropdowns,
    } = buildBlockPresentation(byCoordinate, providerRegistry, choices);

    const presentRequest = {
        kind: 'PRESENT',
        packages,
        archives: approvedArchives,
        ...(dropdowns ? { dropdowns } : {}),
    };
    const payload = JSON.stringify(presentRequest);
    const cacheKey = await sha256Hex(new TextEncoder().encode(payload));
    let result;
    try {
        result = await invokeMain(target, { kind: 'PRESENT_CACHED', cacheKey }, exactDocumentId);
        if (result.value?.status === 'CACHE_MISS') {
            result = await invokeMain(target, { kind: 'PRESENT_JSON', payload, cacheKey }, exactDocumentId);
        }
    } catch {
        fail('AUTH_ENTRY_DOCUMENT_CHANGED');
    }
    if (result.value.status !== 'SUCCESS') {
        fail(`AUTH_ENTRY_PRESENT_${result.value.code || 'FAILED'}`);
    }
    target.documentId = result.documentId;
    return {
        status: 'PRESENTED',
        count: Array.isArray(result.value.categories) ? result.value.categories.length : 0,
    };
}

function sameAdmission(left, right) {
    return Boolean(
        left &&
        right &&
        left.providerId === right.providerId &&
        left.sourceDigest === right.sourceDigest &&
        left.admittedDigest === right.admittedDigest &&
        left.catalogDigest === right.catalogDigest &&
        left.document.package.id === right.document.package.id &&
        left.document.package.version === right.document.package.version,
    );
}

async function currentCandidate(panelToken, source, expectedBindingRevision) {
    const snapshot = await scanLibrary(panelToken, source.coordinate);
    if (snapshot.viewState !== 'INVENTORY_READY' || snapshot.bindingRevision !== expectedBindingRevision) {
        fail('AUTH_CARRIER_CHANGED_OR_UNAVAILABLE');
    }
    const candidate = snapshot.items.find((item) => item.coordinate === source.coordinate);
    if (!candidate || !candidate.reviewable || !candidate.admitted) {
        fail('AUTH_PACKAGE_SOURCE_CHANGED');
    }
    if (candidate.admitted.sourceDigest !== source.admitted.sourceDigest) {
        fail('AUTH_PACKAGE_SOURCE_CHANGED');
    }
    if (candidate.admitted.admittedDigest !== source.admitted.admittedDigest) {
        fail('AUTH_PACKAGE_SEMANTICS_CHANGED');
    }
    if (candidate.admitted.catalogDigest !== source.admitted.catalogDigest) {
        fail('AUTH_CATALOG_CHANGED');
    }
    return candidate;
}

function invalidateReview(session, state = 'INVALIDATED') {
    if (!session) return;
    session.state = state;
    session.cancel?.abort();
    if (session.reviewSourceDocumentId) reviewsByDocument.delete(session.reviewSourceDocumentId);
    reviews.delete(session.reviewToken);
}

function invalidatePanel(panelToken) {
    inventories.delete(panelToken);
    for (const record of stagedPackages.get(panelToken)?.values() || [])
        dataAdmissions.forget(record.sourceDigest);
    stagedPackages.delete(panelToken);
    for (const session of [...reviews.values()]) {
        if (session.panelToken === panelToken) invalidateReview(session);
    }
}

function invalidateAllReviews() {
    for (const session of [...reviews.values()]) invalidateReview(session);
}

function invalidateTab(tabId) {
    for (const [panelToken, target] of [...panelTargets]) {
        if (target.tabId === tabId) {
            target.codeSession?.close();
            invalidatePanel(panelToken);
            panelTargets.delete(panelToken);
        }
    }
}

// 검토 화면을 여는 시점의 파일과 작품을 함께 기록한다.
async function openReview(state, candidateId) {
    const inventory = inventories.get(state.panelToken);
    const source = inventory && inventory.candidates.get(candidateId);
    if (!source || !source.reviewable) fail('REVIEW_STALE');
    const candidate = await currentCandidate(state.panelToken, source, inventory.bindingRevision);
    const project = await captureProject(state.target, state.target.documentId);
    const registry = await readyProviderRegistry();
    const reviewModel = await registry.buildReview(candidate.admitted, { project, registry });
    const reviewToken = crypto.randomUUID();
    const reviewUrl = `${REVIEW_BASE}${panelHash(state.panelToken, reviewToken)}`;
    const session = {
        workerEpoch: WORKER_EPOCH,
        state: 'PENDING_DOCUMENT',
        cancel: new AbortController(),
        panelToken: state.panelToken,
        reviewToken,
        reviewUrl,
        target: state.target,
        targetDocumentId: project.documentId,
        projectDigest: project.projectDigest,
        entryContractFingerprint: project.entryContractFingerprint,
        targetLabel: project.targetLabel,
        candidateId,
        locator: candidate.locator,
        coordinate: candidate.coordinate,
        sourceKind: candidate.sourceKind,
        bytes: candidate.bytes,
        bindingRevision: inventories.get(state.panelToken).bindingRevision,
        admitted: candidate.admitted,
        reviewModel,
        reviewMode:
            reviewModel.kind === 'user-script'
                ? 'APPROVE_USER_SCRIPT'
                : reviewModel.kind === 'isolated-code'
                  ? 'APPROVE_ISOLATED_CODE'
                  : 'APPROVE_PACKAGE',
        reviewSourceDocumentId: null,
        reviewSourceFrameId: null,
        reviewDigest: null,
        expectedReviewFrameId: state.frameId,
    };
    reviews.set(reviewToken, session);
    return { reviewUrl };
}

async function reviewDigestFor(session) {
    const payload = {
        schema: 'entryroot.review/1',
        workerEpoch: session.workerEpoch,
        reviewToken: session.reviewToken,
        reviewSourceDocumentId: session.reviewSourceDocumentId,
        target: {
            tabId: String(session.target.tabId),
            documentId: session.targetDocumentId,
            origin: ENTRY_ORIGIN,
        },
        projectDigest: session.projectDigest,
        package: {
            id: session.admitted.document.package.id,
            version: session.admitted.document.package.version,
        },
        providerId: session.admitted.providerId,
        sourceDigest: session.admitted.sourceDigest,
        admittedDigest: session.admitted.admittedDigest,
        catalogDigest: session.admitted.catalogDigest,
        operation: session.reviewMode,
        carrierBindingRevision: String(session.bindingRevision),
    };
    return sha256Hex(canonicalizeJson(payload));
}

async function reviewHello(state) {
    const session = reviews.get(state.reviewToken);
    if (
        !session ||
        session.state !== 'PENDING_DOCUMENT' ||
        session.panelToken !== state.panelToken ||
        session.workerEpoch !== WORKER_EPOCH
    ) {
        fail('AUTH_REVIEW_SESSION_MISSING');
    }
    session.state = 'BINDING_DOCUMENT';
    try {
        if (session.reviewUrl !== state.exactUrl) fail('AUTH_REVIEW_SOURCE_CHANGED');
        session.reviewSourceDocumentId = state.documentId;
        session.reviewSourceFrameId = state.frameId;
        session.reviewDigest = await reviewDigestFor(session);
        await assertReviewSource(state, session);
        const document = session.admitted.document;
        const result = {
            targetLabel: session.targetLabel,
            package: {
                name: document.package.name,
                id: document.package.id,
                version: document.package.version,
            },
            sourceDigest: session.admitted.sourceDigest,
            admittedDigest: session.admitted.admittedDigest,
            catalogDigest: session.admitted.catalogDigest,
            ...session.reviewModel,
            operation: session.reviewMode,
            confirmable: true,
            reviewDigest: session.reviewDigest,
            backUrl: session.target.indexUrl,
        };
        session.state = 'REVIEW_READY';
        reviewsByDocument.set(state.documentId, session);
        return result;
    } catch (error) {
        invalidateReview(session);
        throw error;
    }
}

// 목록을 연 뒤 파일 또는 작품이 바뀌었으면 다시 검토해야 한다.
async function assertReviewSource(state, session) {
    if (
        state.route !== 'review' ||
        state.documentId !== session.reviewSourceDocumentId ||
        state.frameId !== session.reviewSourceFrameId ||
        state.exactUrl !== session.reviewUrl
    )
        fail('AUTH_REVIEW_SOURCE_CHANGED');
    const contexts = await chrome.runtime.getContexts({
        contextTypes: ['TAB'],
        documentIds: [session.reviewSourceDocumentId],
        documentUrls: [session.reviewUrl],
    });
    if (
        contexts.length !== 1 ||
        contexts[0].contextType !== 'TAB' ||
        contexts[0].documentOrigin !== SELF_ORIGIN ||
        contexts[0].tabId !== session.target.tabId ||
        contexts[0].frameId !== session.reviewSourceFrameId
    ) {
        fail('AUTH_REVIEW_SOURCE_CHANGED');
    }
}

// 승인 직전에 파일과 작품을 다시 대조한다. 검토가 취소되면 진행 중인 기록도 중단한다.
async function confirmReview(state, payload) {
    const session = reviewsByDocument.get(state.documentId);
    if (!session || session.state !== 'REVIEW_READY') fail('AUTH_REVIEW_SESSION_MISSING');

    session.state = 'VALIDATING';
    let stored;

    try {
        await assertReviewSource(state, session);
        const current = await currentCandidate(
            session.panelToken,
            {
                locator: session.locator,
                coordinate: session.coordinate,
                admitted: session.admitted,
            },
            session.bindingRevision,
        );
        if (!sameAdmission(current.admitted, session.admitted)) {
            fail('AUTH_PACKAGE_SEMANTICS_CHANGED');
        }
        const inventory = inventories.get(session.panelToken);
        if (!inventory || inventory.bindingRevision !== session.bindingRevision) {
            fail('AUTH_CARRIER_CHANGED_OR_UNAVAILABLE');
        }
        const registry = await readyProviderRegistry();
        const catalogDigest = await registry.currentTrustDigest(session.admitted);
        if (catalogDigest !== session.admitted.catalogDigest) fail('AUTH_CATALOG_CHANGED');
        if ((await reviewDigestFor(session)) !== session.reviewDigest) fail('AUTH_PLAN_CHANGED');
        const project = await captureProject(session.target, session.targetDocumentId);
        if (
            project.projectDigest !== session.projectDigest ||
            project.entryContractFingerprint !== session.entryContractFingerprint
        )
            fail('AUTH_PROJECT_CHANGED');
        await assertReviewSource(state, session);
        if (session.state !== 'VALIDATING') fail('AUTH_REVIEW_SESSION_MISSING');

        const code = session.admitted.providerId === CODE_PACKAGE_PROVIDER_ID;
        const grant = code ? approvedGrant(session, payload) : undefined;
        if (!code && !exactObject(payload, [])) fail('AUTH_UNTRUSTED_SOURCE');
        try {
            stored = await storePackageRecord(
                session.bytes,
                session.admitted,
                code ? true : undefined,
                grant,
                session.cancel.signal,
            );
        } catch (error) {
            fail(
                error.code === 'ERP_PACKAGE_COORDINATE_COLLISION'
                    ? error.code
                    : 'AUTH_CARRIER_CHANGED_OR_UNAVAILABLE',
            );
        }
        if (session.sourceKind === 'selected' || code) {
            stagedFor(session.panelToken).delete(session.coordinate);
            session.target.bindingRevision += 1;
            inventories.delete(session.panelToken);
        }
    } catch (error) {
        invalidateReview(session);
        throw error;
    }
    session.state = 'RESOLVED';
    reviews.delete(session.reviewToken);
    reviewsByDocument.delete(session.reviewSourceDocumentId);
    if (session.admitted.providerId === CODE_PACKAGE_PROVIDER_ID) {
        if (stored.codeEnabled) await invalidateCode(session.admitted.document.package.id).catch(() => {});
        return {
            outcome: 'APPROVAL_SUCCESS',
            codeEnabled: stored.codeEnabled,
            codeAvailable: session.reviewMode === 'APPROVE_ISOLATED_CODE' || (await canRunCode()),
        };
    }
    let presentation = 'PRESENTATION_PENDING';
    try {
        await presentApprovedCategories(session.target, session.targetDocumentId);
        presentation = 'PRESENTED';
    } catch {}
    let surfaces = 'SURFACE_PENDING';
    try {
        await refreshSurfaceTarget(session.target, session.targetDocumentId);
        surfaces = 'SURFACE_READY';
    } catch {}
    return { outcome: 'APPROVAL_SUCCESS', presentation, surfaces };
}

async function removeInstalledPackage(state, payload) {
    if (
        !exactObject(payload, ['coordinate']) ||
        typeof payload.coordinate !== 'string' ||
        !payload.coordinate
    ) {
        fail('AUTH_UNTRUSTED_SOURCE');
    }
    if (state.target.lite && !visibleInLite(await readPackageRecord(payload.coordinate))) {
        fail('ERP_PACKAGE_NOT_INSTALLED');
    }
    for (const session of [...reviews.values()]) {
        if (session.coordinate === payload.coordinate) invalidateReview(session);
    }
    const removed = await deletePackageRecord(payload.coordinate);
    if (!removed) fail('ERP_PACKAGE_NOT_INSTALLED');
    dataAdmissions.forget(removed.sourceDigest);
    invalidateAllReviews();
    inventories.delete(state.panelToken);
    if (typeof removed.codeEnabled === 'boolean') {
        if (removed.codeEnabled) await invalidateCode(removed.coordinate.split('@')[0]).catch(() => {});
        return {
            ...publicInventory(await scanLibrary(state.panelToken)),
            message: '코드 플러그인을 제거했습니다. 이미 열어 둔 편집기는 작업을 저장한 뒤 새로 고쳐 주세요.',
        };
    }
    try {
        await presentApprovedCategories(state.target, state.target.documentId);
    } catch {}
    try {
        await refreshSurfaceTarget(state.target, state.target.documentId);
    } catch {}
    return {
        ...publicInventory(await scanLibrary(state.panelToken)),
        message: '플러그인을 제거했습니다. 작품에 이미 추가된 블록은 유지됩니다.',
    };
}

async function refreshBlockOptions(state) {
    inventories.delete(state.panelToken);
    let message = '';
    try {
        await presentApprovedCategories(state.target, state.target.documentId);
    } catch {
        message = '선택을 저장했습니다. 편집기를 다시 열 때 적용됩니다.';
    }
    await refreshSurfaceTarget(state.target, state.target.documentId);
    return { ...publicInventory(await scanLibrary(state.panelToken)), message };
}

async function fillBlockOptions(state, payload) {
    if (
        !exactObject(payload, ['coordinate', 'sourceDigest', 'slots']) ||
        !Array.isArray(payload.slots) ||
        payload.slots.length < 2 ||
        typeof payload.coordinate !== 'string' ||
        typeof payload.sourceDigest !== 'string'
    )
        fail('AUTH_UNTRUSTED_SOURCE');
    const { blockOptions, selections } = await surfaceStateFromRecords(state.target.lite);

    const rows = blockOptions
        .filter((slot) => !slot.selected)
        .flatMap((slot) =>
            slot.choices.filter(
                (choice) =>
                    choice.coordinate === payload.coordinate && choice.sourceDigest === payload.sourceDigest,
            ),
        );
    if (rows.length !== payload.slots.length || rows.some((row, i) => row.slot !== payload.slots[i])) {
        fail('SURFACE_SELECTION_STALE');
    }
    try {
        await fillSurfaceSelectionRecords(
            rows.map((row) => ({ ...row, native: false })),
            selections,
        );
    } catch (error) {
        if (error.message === 'SURFACE_SELECTION_STALE') fail(error.message);
        throw error;
    }
    return refreshBlockOptions(state);
}

async function selectInstalledSurface(state, payload) {
    if (
        !exactObject(payload, ['selection']) ||
        !payload.selection ||
        typeof payload.selection !== 'object' ||
        Array.isArray(payload.selection)
    ) {
        fail('AUTH_UNTRUSTED_SOURCE');
    }
    if (
        typeof payload.selection.slot === 'string' &&
        payload.selection.slot.startsWith('entryroot.block.option.')
    ) {
        const selection = payload.selection;
        const { blockOptions } = await surfaceStateFromRecords(state.target.lite);
        if (
            !exactObject(selection, ['slot', 'native', 'coordinate', 'contributionId', 'sourceDigest']) ||
            selection.native !== false ||
            !blockOptions.some((slot) => slot.choices.some((choice) => sameNativeOption(choice, selection)))
        )
            fail('SURFACE_SELECTION_STALE');
        await writeSurfaceSelectionRecord(selection);
        return refreshBlockOptions(state);
    }
    if (state.target.lite) fail('LITE_BLOCKS_ONLY');
    try {
        const surfaceState = await surfaceStateFromRecords();
        await selectSurface(surfaceState.candidates, payload.selection, writeSurfaceSelectionRecord);
    } catch (error) {
        fail(
            error?.message === 'SURFACE_SELECTION_STALE'
                ? 'SURFACE_SELECTION_STALE'
                : 'AUTH_UNTRUSTED_SOURCE',
        );
    }
    inventories.delete(state.panelToken);
    await refreshSurfaceTarget(state.target, state.target.documentId);
    return publicInventory(await scanLibrary(state.panelToken));
}

async function saveEditorSettings(state, payload) {
    if (state.target.lite) fail('LITE_BLOCKS_ONLY');
    if (
        !exactObject(payload, ['sourceDigest', 'coordinate', 'revision', 'values']) ||
        !Number.isSafeInteger(payload.revision) ||
        payload.revision < 0
    )
        fail('AUTH_UNTRUSTED_SOURCE');
    const stored = inventories
        .get(state.panelToken)
        ?.editorTools.find(
            (tool) => tool.sourceDigest === payload.sourceDigest && tool.coordinate === payload.coordinate,
        );
    if (!stored || stored.revision !== payload.revision) fail('EDITOR_SETTINGS_STALE');
    const { tools } = await surfaceStateFromRecords();
    const tool = tools.find(
        (item) => item.sourceDigest === payload.sourceDigest && item.coordinate === payload.coordinate,
    );
    if (!tool?.editor.fields?.length) fail('EDITOR_SETTINGS_STALE');
    let values;
    try {
        values = settingsFor(tool.editor, payload.values);
        editorDefaults(tool.editor, values);
    } catch {
        fail('ERP_EDITOR_INVALID');
    }
    if (!(await writeEditorSettings({ ...payload, values }, tool.official))) fail('EDITOR_SETTINGS_STALE');
    inventories.delete(state.panelToken);
    let message = '설정을 저장했습니다. 작품에 놓인 블록은 그대로 유지됩니다.';
    try {
        await presentApprovedCategories(state.target, state.target.documentId);
    } catch {
        message = '설정을 저장했습니다. 적용하려면 작품을 멈춘 뒤 편집기를 다시 열어 주세요.';
    }
    await refreshSurfaceTarget(state.target, state.target.documentId);
    return { ...publicInventory(await scanLibrary(state.panelToken)), message };
}

async function currentEditorTool(state, key) {
    if (
        state.target.lite ||
        !state.target.documentId ||
        state.target.indexFrameId !== state.frameId ||
        panelTargets.get(state.panelToken) !== state.target
    )
        fail('AUTH_UNTRUSTED_SOURCE');
    const matches = (item) => item.coordinate === key.coordinate && item.sourceDigest === key.sourceDigest;
    const current = inventories.get(state.panelToken)?.editorTools.find(matches);
    if (!current || current.revision !== key.revision) fail('EDITOR_SETTINGS_STALE');
    const { tools } = await surfaceStateFromRecords();
    const tool = tools.find(matches);
    if (!tool || (await editorProfile(tool)).revision !== key.revision) fail('EDITOR_SETTINGS_STALE');
    return tool;
}

async function previewEditorAction(state, payload) {
    state.pendingEdit = null;
    if (!exactObject(payload, ['coordinate', 'sourceDigest', 'revision', 'action', 'values'])) {
        fail('AUTH_UNTRUSTED_SOURCE');
    }
    const { coordinate, sourceDigest, revision } = payload;
    const key = { coordinate, sourceDigest, revision };
    const tool = await currentEditorTool(state, key);
    const action = tool.editor.actions?.find((row) => row.id === payload.action);
    if (!action) fail('AUTH_UNTRUSTED_SOURCE');
    let values;
    try {
        values = settingsFor(tool.editor, payload.values);
    } catch {
        fail('ERP_EDITOR_INVALID');
    }
    const { value, documentId } = await invokeMain(
        state.target,
        {
            kind: 'EDITOR_TOOL_PREVIEW',
            names: editorFacts(tool.editor, action),
            target: action.target,
        },
        state.target.documentId,
    );
    if (value.status !== 'READY' || typeof value.token !== 'string') fail('EDITOR_SELECTION_UNAVAILABLE');
    const change = actionPreview(tool.editor, action, values, value.facts);
    if (!change) fail('ERP_EDITOR_INVALID');
    const ticket = crypto.randomUUID();
    if (change.before !== change.after)
        state.pendingEdit = {
            key,
            documentId,
            ticket,
            token: value.token,
            value: change.after,
            until: Date.now() + 60000,
        };
    return { ...change, ticket };
}

async function applyEditorAction(state, payload) {
    const pending = state.pendingEdit;
    state.pendingEdit = null;
    if (
        !pending ||
        !exactObject(payload, ['ticket']) ||
        payload.ticket !== pending.ticket ||
        Date.now() > pending.until ||
        pending.documentId !== state.target.documentId
    )
        fail('EDITOR_CHANGE_STALE');
    await currentEditorTool(state, pending.key);
    const { value } = await invokeMain(
        state.target,
        {
            kind: 'EDITOR_TOOL_APPLY',
            token: pending.token,
            value: pending.value,
        },
        pending.documentId,
    );
    if (value.status === 'STALE') fail('EDITOR_CHANGE_STALE');
    if (value.status !== 'APPLIED') fail('EDITOR_CHANGE_UNCONFIRMED');
    return { status: 'APPLIED' };
}

async function toggleInstalledCode(state, payload) {
    if (!exactObject(payload, ['candidateId', 'enabled']) || typeof payload.enabled !== 'boolean') {
        fail('AUTH_UNTRUSTED_SOURCE');
    }
    const item = inventories.get(state.panelToken)?.candidates.get(payload.candidateId);
    if (
        item?.sourceKind !== 'installed' ||
        !item.code ||
        item.code.needsReview ||
        !(await setCodeEnabled(
            item.coordinate,
            item.admitted.sourceDigest,
            payload.enabled,
            item.admitted.codeGrant,
        ))
    ) {
        fail('AUTH_PACKAGE_SOURCE_CHANGED');
    }
    if (item.code.enabled || payload.enabled) await invalidateCode(item.packageId).catch(() => {});
    return {
        ...publicInventory(await scanLibrary(state.panelToken)),
        message:
            (payload.enabled ? '선택한 버전만 켰습니다. ' : '플러그인을 껐습니다. ') +
            '작업을 저장한 뒤 편집기를 새로 고쳐 주세요.',
    };
}

async function handleIndexRequest(state, type, payload) {
    if (type === 'INDEX_HELLO') return publicInventory(await scanLibrary(state.panelToken));
    if (type === 'IMPORT_FILE') return importPackage(state.panelToken, payload);
    if (type === 'REMOVE_PACKAGE') return removeInstalledPackage(state, payload);
    if (state.target.lite && type === 'TOGGLE_CODE') fail('LITE_BLOCKS_ONLY');
    if (type === 'TOGGLE_CODE') return toggleInstalledCode(state, payload);
    if (type === 'SELECT_SURFACE') return selectInstalledSurface(state, payload);
    if (type === 'FILL_BLOCK_OPTIONS') return fillBlockOptions(state, payload);
    if (type === 'SAVE_EDITOR_SETTINGS') return saveEditorSettings(state, payload);
    if (type === 'EDITOR_ACTION_PREVIEW') return previewEditorAction(state, payload);
    if (type === 'EDITOR_ACTION_APPLY') return applyEditorAction(state, payload);
    if (type === 'BLOCK_UPDATE_PREVIEW' && exactObject(payload, [])) {
        state.blockUpdate = null;
        if (state.target.lite) return { available: false };
        const { value, documentId } = await invokeMain(state.target, { kind: type }, state.target.documentId);
        if (value.status !== 'AVAILABLE' || typeof value.token !== 'string') return { available: false };
        state.blockUpdate = { token: value.token, documentId, revision: state.target.bindingRevision };
        return { available: true };
    }
    if (type === 'BLOCK_UPDATE_APPLY' && exactObject(payload, [])) {
        const update = state.blockUpdate;
        state.blockUpdate = null;
        if (
            state.target.lite ||
            !update ||
            update.revision !== state.target.bindingRevision ||
            update.documentId !== state.target.documentId
        )
            return { status: 'STALE' };
        const { value } = await invokeMain(
            state.target,
            { kind: type, token: update.token },
            update.documentId,
        );
        return {
            status: ['APPLIED', 'STALE', 'PRESERVED', 'RESTORE_FAILED'].includes(value.status)
                ? value.status
                : 'UNKNOWN',
        };
    }
    if (type === 'EDITOR_TOOL_REFRESH' && exactObject(payload, [])) {
        const { tools } = await surfaceStateFromRecords(state.target.lite);
        return { editorTools: await editorToolViews(state.target, tools) };
    }
    if (type === 'OPEN_REVIEW') {
        if (typeof payload.candidateId !== 'string') fail('REVIEW_STALE');
        return openReview(state, payload.candidateId);
    }
    if (type === 'CLOSE_UI') {
        state.target.surfaceNonce = null;
        state.target.returnIndexFrameId = null;
        state.target.indexFrameId = null;
        invalidatePanel(state.panelToken);
        await chrome.tabs
            .sendMessage(
                state.target.tabId,
                { kind: 'entryroot/close-ui' },
                {
                    documentId: state.target.documentId,
                },
            )
            .catch(() => {});
        return { closed: true };
    }
    fail('AUTH_UNTRUSTED_SOURCE');
}

async function handleReviewRequest(state, type, payload) {
    if (type === 'REVIEW_HELLO') return reviewHello(state);
    const session = reviewsByDocument.get(state.documentId);
    if (type === 'DESTROY_REVIEW') {
        state.target.returnIndexFrameId = state.frameId;
        invalidateReview(session);
        return { destroyed: true };
    }
    if (type === 'CONFIRM_REVIEW') return confirmReview(state, payload);
    fail('AUTH_UNTRUSTED_SOURCE');
}

async function dispatchPortMessage(port, message) {
    if (
        !message ||
        typeof message.requestId !== 'string' ||
        message.requestId.length > 64 ||
        typeof message.type !== 'string' ||
        !message.payload ||
        typeof message.payload !== 'object' ||
        Array.isArray(message.payload)
    ) {
        fail('AUTH_UNTRUSTED_SOURCE');
    }
    let state = portStates.get(port);
    if (!state) {
        state = await establishPort(port, message);
        portStates.set(port, state);
    }
    if (state.route === 'index') {
        return handleIndexRequest(state, message.type, message.payload);
    }
    return handleReviewRequest(state, message.type, message.payload);
}

async function surfaceRuntimeSnapshot() {
    await providerRegistryReadyPromise;
    if (officialFoundationError) {
        const error = new FoundationError(officialFoundationError.code || 'FOUNDATION_REGISTRY_UNAVAILABLE');
        throw error;
    }
    const state = await surfaceStateFromRecords();
    return {
        schema: 'entryroot.editor-surface-runtime/1',
        registryDigest: state.registry.registryDigest,
        active: state.active,
    };
}

async function blockRuntimeSnapshot(foundationId = BLOCK_RUNTIME_FOUNDATION_ID) {
    await providerRegistryReadyPromise;
    if (officialFoundationError) fail('FOUNDATION_REGISTRY_UNAVAILABLE');
    const active = [];
    for (const source of await listApprovedPackageRecords()) {
        try {
            const admitted = await admitApprovedRecord(source);
            if (admitted.providerId !== BUNDLE_PACKAGE_PROVIDER_ID) continue;
            const resources = admitted.normalizedDocument.resources;
            const runtime = resources.find((item) => item.foundation === foundationId);
            const block = resources.find((item) => item.foundation === BLOCK_DATA_FOUNDATION_ID);
            if (!runtime || !block) continue;
            const blockAdmission = await blockAdmissionForPresentation(source, admitted, block);
            const plan = buildCommitPlan(blockAdmission.document, blockAdmission.admittedDigest);
            const bindings = runtime.data.bindings.map((binding) => {
                const model = plan.functions.find((item) => item.sourceId === binding.function);
                if (!model) fail('BLOCK_RUNTIME_FUNCTION_INVALID');
                return { source: binding.function, functionId: model.id };
            });
            active.push({
                coordinate: coordinateOf(admitted),
                sourceDigest: admitted.sourceDigest,
                bindings,
                program: runtime.data.program,
            });
        } catch {
            /* 손상된 패키지는 실행하지 않는다. */
        }
    }
    return {
        schema:
            foundationId === BLOCK_AUTHORING_FOUNDATION_ID
                ? 'entryroot.block-authoring/1'
                : 'entryroot.block-runtime/1',
        active,
    };
}

async function handleBlockAuthoringRequest(type, payload) {
    if (type === 'BLOCK_AUTHORING_HELLO' && exactObject(payload, [])) {
        return blockRuntimeSnapshot(BLOCK_AUTHORING_FOUNDATION_ID);
    }
    if (
        type !== 'BLOCK_AUTHORING_FOUNDATION_REQUEST' ||
        !exactObject(payload, ['coordinate', 'sourceDigest', 'foundation', 'profile', 'data']) ||
        payload.foundation === BLOCK_AUTHORING_FOUNDATION_ID ||
        payload.foundation === BLOCK_RUNTIME_FOUNDATION_ID
    )
        fail('FOUNDATION_REQUEST_INVALID');
    const state = await surfaceStateFromRecords();
    const admitted = state.admissions.find(
        (candidate) =>
            coordinateOf(candidate) === payload.coordinate &&
            candidate.sourceDigest === payload.sourceDigest &&
            candidate.normalizedDocument.resources.some(
                (resource) => resource.foundation === BLOCK_AUTHORING_FOUNDATION_ID,
            ),
    );
    if (!admitted) fail('BLOCK_AUTHORING_ADMISSION_STALE');
    const limits = state.registry.messageLimitsFor(admitted, payload.foundation);
    if (new TextEncoder().encode(canonicalizeJson(payload.data)).byteLength > limits.requestBytes) {
        fail('FOUNDATION_REQUEST_LIMIT');
    }
    const result = await state.registry.requestFoundation(admitted, {
        foundation: payload.foundation,
        profile: payload.profile,
        data: payload.data,
    });
    if (new TextEncoder().encode(canonicalizeJson(result)).byteLength > limits.responseBytes) {
        fail('FOUNDATION_RESPONSE_LIMIT');
    }
    return result;
}

async function handleSurfaceHostRequest(type, payload) {
    if (type === 'SURFACE_HELLO') {
        if (!exactObject(payload, [])) fail('AUTH_UNTRUSTED_SOURCE');
        return surfaceRuntimeSnapshot();
    }
    if (
        type !== 'SURFACE_FOUNDATION_REQUEST' ||
        !exactObject(payload, [
            'slot',
            'coordinate',
            'sourceDigest',
            'contributionId',
            'foundation',
            'profile',
            'data',
        ])
    ) {
        fail('AUTH_UNTRUSTED_SOURCE');
    }
    const serialized = canonicalizeJson(payload.data);
    const requestBytes = new TextEncoder().encode(serialized).byteLength;
    if (requestBytes > 8388608 || payload.foundation === EDITOR_SURFACE_FOUNDATION_ID) {
        fail('FOUNDATION_REQUEST_INVALID');
    }
    const state = await surfaceStateFromRecords();
    const active = state.active.find(
        (candidate) =>
            candidate.slot === payload.slot &&
            candidate.coordinate === payload.coordinate &&
            candidate.sourceDigest === payload.sourceDigest &&
            candidate.contribution.id === payload.contributionId,
    );
    const admitted = state.admissions.find(
        (candidate) =>
            coordinateOf(candidate) === payload.coordinate && candidate.sourceDigest === payload.sourceDigest,
    );
    if (!active || !admitted) fail('SURFACE_SELECTION_STALE');
    const messageLimits = state.registry.messageLimitsFor(admitted, payload.foundation);
    if (requestBytes > messageLimits.requestBytes) fail('FOUNDATION_REQUEST_LIMIT');
    const result = await state.registry.requestFoundation(admitted, {
        foundation: payload.foundation,
        profile: payload.profile,
        data: payload.data,
    });
    if (new TextEncoder().encode(canonicalizeJson(result)).byteLength > messageLimits.responseBytes) {
        fail('FOUNDATION_RESPONSE_LIMIT');
    }
    return result;
}

async function startEditor(sender) {
    const mode = await readEditorMode();
    const { main, isolated } = modeScripts(mode);
    if (mode === 'normal') void officialRecords().catch(() => {});
    if (main.length)
        await executeInEditor(sender.tab.id, sender.documentId, {
            world: 'MAIN',
            files: main,
            injectImmediately: true,
        });
    if (isolated.length)
        await executeInEditor(sender.tab.id, sender.documentId, {
            world: 'ISOLATED',
            files: isolated,
        });
    return mode;
}

const PANEL_AWAKE_MS = 20000;
const openPanelPorts = new Set();
let panelAwakeTimer = null;

function keepAwakeWhileOpen(port) {
    openPanelPorts.add(port);
    panelAwakeTimer ??= setInterval(() => {
        void chrome.runtime.getPlatformInfo().catch(() => {});
    }, PANEL_AWAKE_MS);
    port.onDisconnect.addListener(() => {
        openPanelPorts.delete(port);
        if (openPanelPorts.size) return;
        clearInterval(panelAwakeTimer);
        panelAwakeTimer = null;
    });
}

chrome.runtime.onConnect.addListener((port) => {
    if (port.name === 'entryroot.block-authoring') {
        const sender = port.sender || {};
        if (
            sender.id !== chrome.runtime.id ||
            sender.origin !== ENTRY_ORIGIN ||
            !supportedEntryUrl(sender.url) ||
            !sender.tab ||
            !Number.isInteger(sender.tab.id) ||
            sender.frameId !== 0 ||
            typeof sender.documentId !== 'string'
        ) {
            port.disconnect();
            return;
        }
        port.onMessage.addListener(async (message) => {
            try {
                if (typeof message?.requestId !== 'string' || message.requestId.length > 64) {
                    fail('AUTH_UNTRUSTED_SOURCE');
                }
                const result = await handleBlockAuthoringRequest(message.type, message.payload);
                port.postMessage({ requestId: message.requestId, ok: true, result });
            } catch (error) {
                port.postMessage({
                    requestId: message?.requestId,
                    ok: false,
                    code: error?.code || 'BLOCK_AUTHORING_UNAVAILABLE',
                });
            }
        });
        return;
    }
    if (port.name === 'entryroot.block-runtime') {
        const sender = port.sender || {};
        if (
            sender.id !== chrome.runtime.id ||
            sender.origin !== ENTRY_ORIGIN ||
            !supportedEntryUrl(sender.url) ||
            !sender.tab ||
            !Number.isInteger(sender.tab.id) ||
            sender.frameId !== 0 ||
            typeof sender.documentId !== 'string'
        ) {
            port.disconnect();
            return;
        }
        port.onMessage.addListener(async (message) => {
            try {
                if (
                    message?.type !== 'BLOCK_RUNTIME_HELLO' ||
                    typeof message.requestId !== 'string' ||
                    !exactObject(message.payload, [])
                )
                    fail('AUTH_UNTRUSTED_SOURCE');
                const result = await blockRuntimeSnapshot();
                port.postMessage({ requestId: message.requestId, ok: true, result });
            } catch (error) {
                port.postMessage({
                    requestId: message?.requestId,
                    ok: false,
                    code: error?.code || 'BLOCK_RUNTIME_UNAVAILABLE',
                });
            }
        });
        return;
    }
    if (port.name === 'entryroot.surface-host') {
        const sender = port.sender || {};
        if (
            sender.id !== chrome.runtime.id ||
            sender.origin !== ENTRY_ORIGIN ||
            !supportedEntryUrl(sender.url) ||
            !sender.tab ||
            !Number.isInteger(sender.tab.id) ||
            sender.frameId !== 0 ||
            typeof sender.documentId !== 'string'
        ) {
            port.disconnect();
            return;
        }
        let chain = Promise.resolve();
        port.onMessage.addListener((message) => {
            chain = chain.then(async () => {
                try {
                    if (
                        !message ||
                        typeof message.requestId !== 'string' ||
                        message.requestId.length > 64 ||
                        typeof message.type !== 'string' ||
                        !message.payload ||
                        typeof message.payload !== 'object' ||
                        Array.isArray(message.payload)
                    )
                        fail('AUTH_UNTRUSTED_SOURCE');
                    const result = await handleSurfaceHostRequest(message.type, message.payload);
                    port.postMessage({ requestId: message.requestId, ok: true, result });
                } catch (error) {
                    port.postMessage({
                        requestId: message?.requestId,
                        ok: false,
                        code: typeof error?.code === 'string' ? error.code : 'FOUNDATION_INTERNAL_FAILURE',
                    });
                }
            });
        });
        return;
    }
    if (['entryroot.start', 'entryroot.host', 'entryroot.lite-host'].includes(port.name)) {
        const sender = port.sender || {};
        if (
            sender.id !== chrome.runtime.id ||
            sender.origin !== ENTRY_ORIGIN ||
            !supportedEntryUrl(sender.url) ||
            !sender.tab ||
            !Number.isInteger(sender.tab.id) ||
            sender.frameId !== 0 ||
            typeof sender.documentId !== 'string'
        ) {
            port.disconnect();
            return;
        }
        if (port.name === 'entryroot.start') {
            void startEditor(sender)
                .then(
                    (mode) => port.postMessage({ mode }),
                    () => port.postMessage({ error: 'START_FAILED' }),
                )
                .catch(() => {});
            return;
        }
        let state;
        let chain = Promise.resolve();
        port.onMessage.addListener((message) => {
            chain = chain.then(async () => {
                try {
                    if (message?.type === 'HOST_CODE_APPLY' && state?.codeSession) {
                        const { payload } = message;
                        if (
                            typeof message.requestId !== 'string' ||
                            !exactObject(payload, ['coordinate', 'grant']) ||
                            typeof payload.coordinate !== 'string' ||
                            typeof payload.grant !== 'string'
                        ) {
                            fail('AUTH_UNTRUSTED_SOURCE');
                        }
                        const active = await state.codeSession.apply(payload);
                        port.postMessage({ requestId: message.requestId, ok: true, result: { active } });
                        return;
                    }
                    if (
                        !message ||
                        typeof message.requestId !== 'string' ||
                        !exactObject(message.payload, []) ||
                        !['HOST_HELLO', 'HOST_OPEN', 'HOST_CODE_READY'].includes(message.type)
                    ) {
                        fail('AUTH_UNTRUSTED_SOURCE');
                    }
                    if (!state) {
                        for (const [token, target] of [...panelTargets]) {
                            if (target.tabId === sender.tab.id && target.documentId === sender.documentId) {
                                target.codeSession?.close();
                                invalidatePanel(token);
                                panelTargets.delete(token);
                            }
                        }
                        const panelToken = crypto.randomUUID();
                        state = {
                            lite: port.name === 'entryroot.lite-host',
                            tabId: sender.tab.id,
                            windowId: sender.tab.windowId,
                            documentId: sender.documentId,
                            panelToken,
                            bindingRevision: 0,
                            indexUrl: `${INDEX_BASE}${panelHash(panelToken)}`,
                            surfaceNonce: null,
                            indexFrameId: null,
                            returnIndexFrameId: null,
                            presentation: { status: 'NOT_READY', count: 0, code: '' },
                        };
                        if (!state.lite) {
                            state.codeSession = createCodeSession(
                                state,
                                (job) => port.postMessage({ kind: 'entryroot/code-task', job }),
                                async () => {
                                    const response = await invokeMain(
                                        state,
                                        { kind: 'PRESENTATION_FUNCTION_IDS' },
                                        state.documentId,
                                    );
                                    return response.value.status === 'READY' ? response.value.summary : null;
                                },
                            );
                        }
                        panelTargets.set(panelToken, state);
                    }
                    if (message.type === 'HOST_CODE_READY') {
                        state.codeReady ??= state.codeSession?.start() ?? Promise.resolve();
                        const { requestId } = message;
                        void state.codeReady
                            .then(
                                () => port.postMessage({ requestId, ok: true, result: {} }),
                                () =>
                                    port.postMessage({
                                        requestId,
                                        ok: false,
                                        code: 'FOUNDATION_INTERNAL_FAILURE',
                                    }),
                            )
                            .catch(() => {});
                        if (!state.lite) {
                            presentationWarmup ??= state.codeReady
                                .then(warmPresentation, warmPresentation)
                                .catch(() => {});
                        }
                        return;
                    }
                    if (message.type === 'HOST_HELLO') {
                        let presentationStarted = false;
                        try {
                            const presented = await presentApprovedCategories(state, state.documentId, () => {
                                presentationStarted = true;
                                try {
                                    port.postMessage({ kind: 'entryroot/project-presentation-start' });
                                } catch {}
                            });
                            state.presentation = {
                                status: presented.status,
                                count: presented.count,
                                code: presented.code || '',
                            };
                        } catch (error) {
                            state.presentation = {
                                status: 'NOT_READY',
                                count: 0,
                                code:
                                    error instanceof FoundationError
                                        ? error.code
                                        : 'FOUNDATION_INTERNAL_FAILURE',
                            };
                        } finally {
                            if (presentationStarted) {
                                try {
                                    port.postMessage({ kind: 'entryroot/project-presentation-end' });
                                } catch {}
                            }
                        }
                    }
                    if (message.type === 'HOST_OPEN') {
                        state.surfaceNonce = crypto.randomUUID();
                        state.indexFrameId = null;
                        state.returnIndexFrameId = null;
                    }
                    port.postMessage({
                        requestId: message.requestId,
                        ok: true,
                        result: {
                            indexUrl: state.indexUrl,
                            presentation: state.presentation.status,
                            presentationCount: state.presentation.count,
                            presentationCode: state.presentation.code,
                            surfaceNonce: message.type === 'HOST_OPEN' ? state.surfaceNonce : null,
                        },
                    });
                } catch (error) {
                    port.postMessage({
                        requestId: message && message.requestId,
                        ok: false,
                        code: error instanceof FoundationError ? error.code : 'FOUNDATION_INTERNAL_FAILURE',
                    });
                }
            });
        });
        port.onDisconnect.addListener(() => {
            if (!state) return;
            state.codeSession?.close();
            invalidatePanel(state.panelToken);
            panelTargets.delete(state.panelToken);
        });
        return;
    }
    if (port.name !== 'entryroot.embedded') {
        port.disconnect();
        return;
    }
    keepAwakeWhileOpen(port);
    let chain = Promise.resolve();
    port.onMessage.addListener((message) => {
        chain = chain.then(async () => {
            try {
                const result = await dispatchPortMessage(port, message);
                port.postMessage({ requestId: message.requestId, ok: true, result });
            } catch (error) {
                port.postMessage({
                    requestId: message && message.requestId,
                    ok: false,
                    code: error instanceof FoundationError ? error.code : 'FOUNDATION_INTERNAL_FAILURE',
                });
            }
        });
    });
    port.onDisconnect.addListener(() => {
        const state = portStates.get(port);
        portStates.delete(port);
        if (!state || state.route !== 'review') return;
        const session = reviewsByDocument.get(state.documentId);
        if (session) invalidateReview(session);
    });
});

chrome.tabs.onRemoved.addListener((tabId) => {
    invalidateTab(tabId);
});
