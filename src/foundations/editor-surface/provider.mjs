'use strict';

export const EDITOR_SURFACE_FOUNDATION_ID = 'org.entryroot.foundation.editor-surface';
export const EDITOR_SURFACE_API_VERSION = '1';
export const EDITOR_SURFACE_PROFILE = 'entryroot.editor-surface/1';
export const EDITOR_SURFACE_PROFILE_V2 = 'entryroot.editor-surface/2';
export const EDITOR_SURFACE_PROFILE_V3 = 'entryroot.editor-surface/3';
export const NATIVE_PAINTER_SLOT = 'entry.playground.picture.native-painter';

export const EDITOR_SURFACE_SLOTS = Object.freeze([
    Object.freeze({
        id: 'entry.playground.picture.content',
        selectionGroup: 'entry.playground.picture.editor',
        labels: Object.freeze({ ko: '모양', en: 'Picture' }),
    }),
    Object.freeze({
        id: 'entry.playground.picture.painter',
        selectionGroup: 'entry.playground.picture.editor',
        labels: Object.freeze({ ko: '모양 그리기', en: 'Picture painter' }),
    }),
    Object.freeze({
        id: 'entry.playground.picture.painter-tools',
        selectionGroup: 'entry.playground.picture.editor',
        labels: Object.freeze({ ko: '모양 그리기 보조 패널', en: 'Picture painter companion' }),
    }),
    Object.freeze({
        id: NATIVE_PAINTER_SLOT,
        selectionGroup: 'entry.playground.picture.editor',
        labels: Object.freeze({ ko: '모양 그리기 모드', en: 'Picture painter mode' }),
    }),
    Object.freeze({
        id: 'entry.playground.sound.content',
        labels: Object.freeze({ ko: '소리', en: 'Sound' }),
    }),
    Object.freeze({
        id: 'entry.property.mode',
        labels: Object.freeze({ ko: '속성 모드', en: 'Property mode' }),
    }),
]);

const SLOT_IDS = new Set(EDITOR_SURFACE_SLOTS.map((slot) => slot.id));
const ID = /^[a-z][a-z0-9]*(?:[._-][a-z0-9][a-z0-9_-]*)*$/;
const LOCALE = /^[a-z]{2,3}(?:-[A-Z]{2})?$/;
const MEDIA_TYPES = new Set(['image/png', 'image/jpeg', 'image/gif', 'image/webp']);
const PROFILES = Object.freeze([
    EDITOR_SURFACE_PROFILE,
    EDITOR_SURFACE_PROFILE_V2,
    EDITOR_SURFACE_PROFILE_V3,
]);
const encoder = new TextEncoder();

function resourceError(code) {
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

function labelsOf(value) {
    if (!value || typeof value !== 'object' || Array.isArray(value)) {
        resourceError('EDITOR_SURFACE_LABELS_INVALID');
    }
    const entries = Object.entries(value);
    if (
        !entries.length ||
        entries.length > 8 ||
        entries.some(
            ([locale, label]) =>
                !LOCALE.test(locale) || typeof label !== 'string' || label.length < 1 || label.length > 80,
        )
    ) {
        resourceError('EDITOR_SURFACE_LABELS_INVALID');
    }
    return Object.fromEntries(entries.sort(([left], [right]) => left.localeCompare(right, 'en')));
}

function decodedAsset(asset) {
    if (
        !exactObject(asset, ['id', 'mediaType', 'base64']) ||
        typeof asset.id !== 'string' ||
        asset.id.length > 64 ||
        !ID.test(asset.id) ||
        !MEDIA_TYPES.has(asset.mediaType) ||
        typeof asset.base64 !== 'string' ||
        asset.base64.length > 90000 ||
        !/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(asset.base64)
    ) {
        resourceError('EDITOR_SURFACE_ASSET_INVALID');
    }
    let binary;
    try {
        binary = atob(asset.base64);
    } catch {
        resourceError('EDITOR_SURFACE_ASSET_INVALID');
    }
    if (!binary.length || binary.length > 65536) resourceError('EDITOR_SURFACE_ASSET_LIMIT');
    const bytes = Uint8Array.from(binary, (character) => character.charCodeAt(0));
    const signatures = {
        'image/png':
            bytes.length >= 8 &&
            [137, 80, 78, 71, 13, 10, 26, 10].every((item, index) => bytes[index] === item),
        'image/jpeg': bytes.length >= 3 && bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255,
        'image/gif':
            bytes.length >= 6 && ['GIF87a', 'GIF89a'].includes(String.fromCharCode(...bytes.slice(0, 6))),
        'image/webp':
            bytes.length >= 12 &&
            String.fromCharCode(...bytes.slice(0, 4)) === 'RIFF' &&
            String.fromCharCode(...bytes.slice(8, 12)) === 'WEBP',
    };
    if (!signatures[asset.mediaType]) resourceError('EDITOR_SURFACE_ASSET_SIGNATURE_INVALID');
    return { asset: { id: asset.id, mediaType: asset.mediaType, base64: asset.base64 }, bytes: bytes.length };
}

function validateDataV1(data) {
    if (
        !exactObject(data, ['contributions', 'ui']) ||
        !Array.isArray(data.contributions) ||
        !data.contributions.length ||
        data.contributions.length > 16 ||
        !exactObject(data.ui, ['program', 'stylesheet', 'assets']) ||
        typeof data.ui.program !== 'string' ||
        encoder.encode(data.ui.program).byteLength < 1 ||
        encoder.encode(data.ui.program).byteLength > 262144 ||
        data.ui.program.includes('\u0000') ||
        (data.ui.program.match(/\bEntryRootSurface\s*\.\s*register\s*\(/g) || []).length !== 1 ||
        typeof data.ui.stylesheet !== 'string' ||
        encoder.encode(data.ui.stylesheet).byteLength > 65536 ||
        /@import\b|\burl\s*\(|\bexpression\s*\(/i.test(data.ui.stylesheet) ||
        !Array.isArray(data.ui.assets) ||
        data.ui.assets.length > 32
    ) {
        resourceError('EDITOR_SURFACE_RESOURCE_INVALID');
    }
    const contributionIds = new Set();
    const contributions = data.contributions
        .map((item) => {
            if (
                !exactObject(item, ['id', 'slot', 'labels'], ['iconAsset']) ||
                typeof item.id !== 'string' ||
                item.id.length > 64 ||
                !ID.test(item.id) ||
                contributionIds.has(item.id) ||
                typeof item.slot !== 'string' ||
                !SLOT_IDS.has(item.slot) ||
                item.slot === NATIVE_PAINTER_SLOT ||
                (item.iconAsset !== undefined &&
                    (item.slot !== 'entry.property.mode' ||
                        typeof item.iconAsset !== 'string' ||
                        !ID.test(item.iconAsset)))
            ) {
                resourceError(
                    contributionIds.has(item?.id)
                        ? 'EDITOR_SURFACE_CONTRIBUTION_DUPLICATE'
                        : 'EDITOR_SURFACE_CONTRIBUTION_INVALID',
                );
            }
            contributionIds.add(item.id);
            return {
                id: item.id,
                slot: item.slot,
                labels: labelsOf(item.labels),
                ...(item.iconAsset === undefined ? {} : { iconAsset: item.iconAsset }),
            };
        })
        .sort((left, right) => left.id.localeCompare(right.id, 'en'));
    const assetIds = new Set();
    let assetBytes = 0;
    const assets = data.ui.assets
        .map((item) => {
            const decoded = decodedAsset(item);
            if (assetIds.has(decoded.asset.id)) resourceError('EDITOR_SURFACE_ASSET_DUPLICATE');
            assetIds.add(decoded.asset.id);
            assetBytes += decoded.bytes;
            if (assetBytes > 262144) resourceError('EDITOR_SURFACE_ASSET_LIMIT');
            return decoded.asset;
        })
        .sort((left, right) => left.id.localeCompare(right.id, 'en'));
    if (contributions.some((item) => item.iconAsset && !assetIds.has(item.iconAsset))) {
        resourceError('EDITOR_SURFACE_CONTRIBUTION_ICON_INVALID');
    }
    return {
        contributions,
        ui: {
            program: data.ui.program,
            stylesheet: data.ui.stylesheet,
            assets,
        },
    };
}

function validateDataV2(data, nativePainter = false) {
    if (
        !exactObject(data, ['contributions', 'ui']) ||
        !Array.isArray(data.contributions) ||
        !data.contributions.length ||
        data.contributions.length > 16 ||
        !exactObject(data.ui, ['programChunks', 'stylesheet', 'assets']) ||
        !Array.isArray(data.ui.programChunks) ||
        !data.ui.programChunks.length ||
        data.ui.programChunks.length > 64 ||
        typeof data.ui.stylesheet !== 'string' ||
        encoder.encode(data.ui.stylesheet).byteLength > 65536 ||
        /@import\b|\burl\s*\(|\bexpression\s*\(/i.test(data.ui.stylesheet) ||
        !Array.isArray(data.ui.assets) ||
        data.ui.assets.length > 32
    ) {
        resourceError('EDITOR_SURFACE_RESOURCE_INVALID');
    }
    let programBytes = 0;
    for (const chunk of data.ui.programChunks) {
        if (typeof chunk !== 'string' || !chunk.length || chunk.includes('\u0000')) {
            resourceError('EDITOR_SURFACE_PROGRAM_CHUNK_INVALID');
        }
        const bytes = encoder.encode(chunk).byteLength;
        if (bytes > 65536) resourceError('EDITOR_SURFACE_PROGRAM_CHUNK_LIMIT');
        programBytes += bytes;
        if (programBytes > 786432) resourceError('EDITOR_SURFACE_PROGRAM_LIMIT');
    }
    const program = data.ui.programChunks.join('');
    if ((program.match(/\bEntryRootSurface\s*\.\s*register\s*\(/g) || []).length !== 1) {
        resourceError('EDITOR_SURFACE_RESOURCE_INVALID');
    }
    const contributionIds = new Set();
    const contributions = data.contributions
        .map((item) => {
            if (
                !exactObject(
                    item,
                    ['id', 'slot', 'labels'],
                    nativePainter ? ['iconPath', 'panel'] : ['iconAsset'],
                ) ||
                typeof item.id !== 'string' ||
                item.id.length > 64 ||
                !ID.test(item.id) ||
                contributionIds.has(item.id) ||
                typeof item.slot !== 'string' ||
                !SLOT_IDS.has(item.slot) ||
                (nativePainter ? item.slot !== NATIVE_PAINTER_SLOT : item.slot === NATIVE_PAINTER_SLOT) ||
                (!nativePainter &&
                    item.iconAsset !== undefined &&
                    (item.slot !== 'entry.property.mode' ||
                        typeof item.iconAsset !== 'string' ||
                        !ID.test(item.iconAsset))) ||
                (nativePainter &&
                    item.iconPath !== undefined &&
                    (typeof item.iconPath !== 'string' ||
                        item.iconPath.length > 2048 ||
                        !/^[MmLlHhVvCcSsQqTtAaZz0-9.,+\-\s]+$/.test(item.iconPath))) ||
                (nativePainter &&
                    item.panel !== undefined &&
                    !['bottom-area', 'bottom-area-full'].includes(item.panel))
            ) {
                resourceError(
                    contributionIds.has(item?.id)
                        ? 'EDITOR_SURFACE_CONTRIBUTION_DUPLICATE'
                        : 'EDITOR_SURFACE_CONTRIBUTION_INVALID',
                );
            }
            contributionIds.add(item.id);
            return {
                id: item.id,
                slot: item.slot,
                labels: labelsOf(item.labels),
                ...(nativePainter && item.iconPath !== undefined ? { iconPath: item.iconPath } : {}),
                ...(nativePainter && item.panel !== undefined ? { panel: item.panel } : {}),
                ...(!nativePainter && item.iconAsset !== undefined ? { iconAsset: item.iconAsset } : {}),
            };
        })
        .sort((left, right) => left.id.localeCompare(right.id, 'en'));
    const assetIds = new Set();
    let assetBytes = 0;
    const assets = data.ui.assets
        .map((item) => {
            const decoded = decodedAsset(item);
            if (assetIds.has(decoded.asset.id)) resourceError('EDITOR_SURFACE_ASSET_DUPLICATE');
            assetIds.add(decoded.asset.id);
            assetBytes += decoded.bytes;
            if (assetBytes > 262144) resourceError('EDITOR_SURFACE_ASSET_LIMIT');
            return decoded.asset;
        })
        .sort((left, right) => left.id.localeCompare(right.id, 'en'));
    if (contributions.some((item) => item.iconAsset && !assetIds.has(item.iconAsset))) {
        resourceError('EDITOR_SURFACE_CONTRIBUTION_ICON_INVALID');
    }
    return {
        contributions,
        ui: {
            programChunks: data.ui.programChunks.slice(),
            stylesheet: data.ui.stylesheet,
            assets,
        },
    };
}

function validateData(profile, data) {
    if (profile === EDITOR_SURFACE_PROFILE) return validateDataV1(data);
    if (profile === EDITOR_SURFACE_PROFILE_V2) return validateDataV2(data);
    if (profile === EDITOR_SURFACE_PROFILE_V3) return validateDataV2(data, true);
    resourceError('EDITOR_SURFACE_PROFILE_INVALID');
}

function programBytesOf(profile, ui) {
    return profile !== EDITOR_SURFACE_PROFILE
        ? ui.programChunks.reduce((sum, chunk) => sum + encoder.encode(chunk).byteLength, 0)
        : encoder.encode(ui.program).byteLength;
}

function localeLabel(labels) {
    return labels.ko || labels.en || Object.values(labels)[0];
}

export function createFoundationProvider(descriptor) {
    if (
        descriptor?.foundation?.id !== EDITOR_SURFACE_FOUNDATION_ID ||
        descriptor?.foundation?.apiVersion !== EDITOR_SURFACE_API_VERSION
    ) {
        resourceError('EDITOR_SURFACE_DESCRIPTOR_INVALID');
    }
    return Object.freeze({
        id: EDITOR_SURFACE_FOUNDATION_ID,
        apiVersion: EDITOR_SURFACE_API_VERSION,
        profiles: PROFILES,
        validateResource(profile, data) {
            return validateData(profile, data);
        },
        resourceLedger(profile, data) {
            if (!PROFILES.includes(profile)) {
                resourceError('EDITOR_SURFACE_PROFILE_INVALID');
            }
            return {
                contributions: data.contributions.length,
                programBytes: programBytesOf(profile, data.ui),
                ...(profile !== EDITOR_SURFACE_PROFILE
                    ? { programChunks: data.ui.programChunks.length }
                    : {}),
                stylesheetBytes: encoder.encode(data.ui.stylesheet).byteLength,
                assets: data.ui.assets.length,
                assetBytes: data.ui.assets.reduce((sum, asset) => sum + atob(asset.base64).length, 0),
            };
        },
        summarizeResource(profile, data) {
            if (!PROFILES.includes(profile)) {
                resourceError('EDITOR_SURFACE_PROFILE_INVALID');
            }
            return {
                foundation: EDITOR_SURFACE_FOUNDATION_ID,
                profile,
                contributions: data.contributions.map((item) => ({
                    id: item.id,
                    slot: item.slot,
                    label: localeLabel(item.labels),
                })),
            };
        },
        reviewResource(profile, data) {
            if (!PROFILES.includes(profile)) {
                resourceError('EDITOR_SURFACE_PROFILE_INVALID');
            }
            const ledger = this.resourceLedger(profile, data);
            return [
                {
                    title: '제공할 편집 영역',
                    items: data.contributions.map((item) => `${localeLabel(item.labels)} · ${item.slot}`),
                },
                {
                    title: '격리 UI 구성',
                    items: [
                        `program ${ledger.programBytes} bytes`,
                        `stylesheet ${ledger.stylesheetBytes} bytes`,
                        `image assets ${ledger.assets}개 · ${ledger.assetBytes} bytes`,
                    ],
                },
            ];
        },
        runtimeContributions(profile, data) {
            if (!PROFILES.includes(profile)) {
                resourceError('EDITOR_SURFACE_PROFILE_INVALID');
            }
            return data.contributions.map((contribution) => ({
                contribution,
                ui:
                    profile !== EDITOR_SURFACE_PROFILE
                        ? {
                              program: data.ui.programChunks.join(''),
                              stylesheet: data.ui.stylesheet,
                              assets: data.ui.assets,
                          }
                        : data.ui,
            }));
        },
    });
}
