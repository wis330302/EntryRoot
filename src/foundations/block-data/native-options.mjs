'use strict';

const prefix = 'entryroot.block.option.';

export function isNativeChoiceTarget(type) {
    return (
        typeof type === 'string' &&
        /^[a-z][a-z0-9_]{0,63}$/.test(type) &&
        !type.startsWith('func_') &&
        !type.startsWith('entryroot_')
    );
}

export function nativeContributions(admitted, document, display) {
    const pkg = document.package;
    const menus = new Set((display?.flowChoices || []).map((item) => item.nativeBlock));
    const result = [];
    const add = (key, label) =>
        result.push({
            slot: prefix + key,
            coordinate: pkg.id + '@' + pkg.version,
            sourceDigest: admitted.sourceDigest,
            contributionId: key,
            label: (label || pkg.name) + ' · ' + pkg.id + ' ' + pkg.version,
        });

    for (const adapter of document.nativeAdapters || []) {
        if (adapter.nativeType && !menus.has(adapter.nativeType)) add(adapter.nativeType);
    }
    for (const item of document.uses || []) result.push({ requires: item.capability });
    for (const item of document.provides || []) add('provider.' + item.capability, pkg.name);
    return result;
}

export function sameNativeOption(a, b) {
    return (
        a?.slot === b?.slot &&
        a?.coordinate === b?.coordinate &&
        a?.contributionId === b?.contributionId &&
        a?.sourceDigest === b?.sourceDigest
    );
}

export function nativeOptionSlots(contributions, selections) {
    const selected = new Map(selections.map((row) => [row.slot, row]));
    const groups = new Map();
    const required = new Set(contributions.map((item) => item.requires).filter(Boolean));
    for (const choice of contributions) {
        if (choice.requires) continue;
        if (
            choice.contributionId.startsWith('provider.') &&
            !required.has(choice.contributionId.slice('provider.'.length))
        )
            continue;
        if (!groups.has(choice.slot)) groups.set(choice.slot, new Map());
        groups.get(choice.slot).set(choice.coordinate, choice);
    }
    const slots = [];
    for (const [slot, group] of groups) {
        if (group.size < 2) continue;
        const choices = [...group.values()].sort((a, b) => a.coordinate.localeCompare(b.coordinate, 'en'));
        const match = choices.find((choice) => sameNativeOption(choice, selected.get(slot)));
        const capability = slot.startsWith(prefix + 'provider.')
            ? slot.slice((prefix + 'provider.').length)
            : '';
        slots.push({
            slot,
            label: capability ? '공유 값 · ' + capability : '블록 선택 · ' + slot.slice(prefix.length),
            ...(capability ? { capability } : {}),
            blockOption: true,
            choices,
            selected: match || null,
        });
    }
    return slots.sort((a, b) => a.slot.localeCompare(b.slot, 'en'));
}

export function resolveNativeOptions(packages, contributions, selections) {
    const options = nativeOptionSlots(contributions, selections);
    const providers = new Map(
        options
            .filter((slot) => slot.capability && slot.selected)
            .map((slot) => [slot.capability, slot.selected.coordinate]),
    );
    const slots = options.filter((slot) => !slot.capability);
    if (!slots.length) return providers;
    for (const item of packages) {
        const pkg = item.plan.package;
        const coordinate = pkg.id + '@' + pkg.version;
        const skipped = new Set(
            slots
                .filter(
                    (slot) =>
                        slot.selected?.coordinate !== coordinate &&
                        slot.choices.some((choice) => choice.coordinate === coordinate),
                )
                .map((slot) => slot.choices[0].contributionId),
        );
        if (!skipped.size) continue;
        item.plan = {
            ...item.plan,
            nativeAdapters: item.plan.nativeAdapters.filter((adapter) => !skipped.has(adapter.nativeType)),
        };
    }
    return providers;
}
