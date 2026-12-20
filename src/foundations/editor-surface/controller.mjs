'use strict';

import {
    EDITOR_SURFACE_FOUNDATION_ID,
    EDITOR_SURFACE_PROFILE,
    EDITOR_SURFACE_PROFILE_V2,
    EDITOR_SURFACE_PROFILE_V3,
    EDITOR_SURFACE_SLOTS,
} from './provider.mjs';

const SLOT_IDS = new Set(EDITOR_SURFACE_SLOTS.map((slot) => slot.id));
const SLOT_BY_ID = new Map(EDITOR_SURFACE_SLOTS.map((slot) => [slot.id, slot]));

function groupOf(slot) {
    const descriptor = SLOT_BY_ID.get(slot);
    return descriptor?.selectionGroup || descriptor?.id || slot;
}

function coordinateOf(admitted) {
    return `${admitted.normalizedDocument.package.id}@${admitted.normalizedDocument.package.version}`;
}

function labelOf(labels, locale = 'ko') {
    return labels[locale] || labels.ko || labels.en || Object.values(labels)[0];
}

export function collectSurfaceCandidates(admissions, registry) {
    const candidates = [];
    for (const admitted of admissions) {
        if (admitted?.normalizedDocument?.format !== 'entryroot.plugin-bundle') continue;
        const resource = admitted.normalizedDocument.resources.find(
            (item) =>
                item.foundation === EDITOR_SURFACE_FOUNDATION_ID &&
                [EDITOR_SURFACE_PROFILE, EDITOR_SURFACE_PROFILE_V2, EDITOR_SURFACE_PROFILE_V3].includes(
                    item.profile,
                ),
        );
        if (!resource) continue;
        const record = registry?.foundation?.(EDITOR_SURFACE_FOUNDATION_ID);
        const provider = record?.provider;
        if (!provider || typeof provider.runtimeContributions !== 'function') continue;
        for (const item of provider.runtimeContributions(resource.profile, resource.data)) {
            candidates.push({
                slot: item.contribution.slot,
                coordinate: coordinateOf(admitted),
                sourceDigest: admitted.sourceDigest,
                package: admitted.normalizedDocument.package,
                requires: admitted.normalizedDocument.requires.foundations,
                contribution: item.contribution,
                ui: item.ui,
            });
        }
    }
    return candidates.sort(
        (left, right) =>
            left.slot.localeCompare(right.slot, 'en') ||
            left.coordinate.localeCompare(right.coordinate, 'en') ||
            left.contribution.id.localeCompare(right.contribution.id, 'en'),
    );
}

function matchesSelection(candidate, record) {
    return Boolean(
        record &&
        !record.native &&
        candidate.slot === record.slot &&
        candidate.coordinate === record.coordinate &&
        candidate.contribution.id === record.contributionId &&
        candidate.sourceDigest === record.sourceDigest,
    );
}

function packageIdOf(coordinate) {
    return coordinate.slice(0, coordinate.lastIndexOf('@'));
}

function succeedsSelection(candidate, record) {
    return Boolean(
        record &&
        !record.native &&
        candidate.slot === record.slot &&
        candidate.contribution.id === record.contributionId &&
        packageIdOf(candidate.coordinate) === packageIdOf(record.coordinate),
    );
}

async function writeGroupSelection(peers, chosen, writeSelection) {
    for (const descriptor of peers) {
        await writeSelection(
            descriptor.id === chosen.slot
                ? {
                      slot: descriptor.id,
                      native: false,
                      coordinate: chosen.coordinate,
                      contributionId: chosen.contribution.id,
                      sourceDigest: chosen.sourceDigest,
                  }
                : {
                      slot: descriptor.id,
                      native: true,
                      coordinate: null,
                      contributionId: null,
                      sourceDigest: null,
                  },
        );
    }
}

export async function resolveSurfaceState(candidates, records, writeSelection, locale = 'ko') {
    const bySlot = new Map(EDITOR_SURFACE_SLOTS.map((slot) => [slot.id, []]));
    for (const candidate of candidates) bySlot.get(candidate.slot)?.push(candidate);
    const recordBySlot = new Map(records.map((record) => [record.slot, record]));
    const active = [];
    const groupChoices = new Map();
    const groupDescriptors = new Map();
    for (const descriptor of EDITOR_SURFACE_SLOTS) {
        const group = groupOf(descriptor.id);
        if (!groupChoices.has(group)) groupChoices.set(group, []);
        if (!groupDescriptors.has(group)) groupDescriptors.set(group, []);
        groupChoices.get(group).push(...(bySlot.get(descriptor.id) || []));
        groupDescriptors.get(group).push(descriptor);
    }
    const chosenByGroup = new Map();
    for (const [group, descriptors] of groupDescriptors) {
        const choices = groupChoices.get(group) || [];
        const groupRecords = descriptors.map((item) => recordBySlot.get(item.id)).filter(Boolean);
        const matches = choices.filter((candidate) =>
            groupRecords.some((record) => matchesSelection(candidate, record)),
        );
        let chosen = matches[0] || null;

        if (!chosen && choices.length) {
            chosen =
                choices.find((candidate) =>
                    groupRecords.some((record) => succeedsSelection(candidate, record)),
                ) || choices[0];
            await writeGroupSelection(descriptors, chosen, writeSelection);
        }
        if (chosen) active.push(chosen);
        chosenByGroup.set(group, chosen);
    }
    const slots = EDITOR_SURFACE_SLOTS.map((descriptor) => {
        const choices = bySlot.get(descriptor.id) || [];
        const chosen = chosenByGroup.get(groupOf(descriptor.id));
        return {
            slot: descriptor.id,
            group: groupOf(descriptor.id),
            label: labelOf(descriptor.labels, locale),
            selected:
                chosen?.slot === descriptor.id
                    ? {
                          coordinate: chosen.coordinate,
                          contributionId: chosen.contribution.id,
                          sourceDigest: chosen.sourceDigest,
                      }
                    : null,
            choices: choices.map((candidate) => ({
                coordinate: candidate.coordinate,
                contributionId: candidate.contribution.id,
                sourceDigest: candidate.sourceDigest,
                label: `${candidate.package.name} · ${labelOf(candidate.contribution.labels, locale)}`,
            })),
        };
    });
    return { slots, active };
}

export async function selectSurface(candidates, selection, writeSelection) {
    if (
        !selection ||
        typeof selection !== 'object' ||
        Array.isArray(selection) ||
        !SLOT_IDS.has(selection.slot)
    )
        throw new Error('SURFACE_SELECTION_INVALID');

    if (selection.native !== false) throw new Error('SURFACE_SELECTION_INVALID');
    const group = groupOf(selection.slot);
    const peers = EDITOR_SURFACE_SLOTS.filter((item) => groupOf(item.id) === group);
    const candidate = candidates.find(
        (item) =>
            item.slot === selection.slot &&
            item.coordinate === selection.coordinate &&
            item.contribution.id === selection.contributionId &&
            item.sourceDigest === selection.sourceDigest,
    );
    if (!candidate) throw new Error('SURFACE_SELECTION_STALE');
    await writeGroupSelection(peers, candidate, writeSelection);
    return {
        slot: candidate.slot,
        native: false,
        coordinate: candidate.coordinate,
        contributionId: candidate.contribution.id,
        sourceDigest: candidate.sourceDigest,
    };
}
