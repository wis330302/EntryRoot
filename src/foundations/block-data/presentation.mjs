'use strict';

import { admissionLimits, canonicalizeJson } from '../../foundation/admission.mjs';
import { buildCommitPlan, resolveCommitPlanImports } from '../../foundation/catalog.mjs';
import { BUNDLE_PACKAGE_PROVIDER_ID } from '../../foundation/bundle-provider.mjs';
import {
    displayFields,
    NEUTRAL_ICON_ASSETS,
    extensionAssetUrls,
    vectorIconDataUrl,
} from '../../foundation/presentation.mjs';
import { nativeContributions, resolveNativeOptions } from './native-options.mjs';
import { applyEditorDefaults } from './editor-tools.mjs';

const inputWidgetKind = (input) => (['object', 'choice'].includes(input?.kind) ? input.kind : input?.widget);

function categoryIconUrls(category, officialCategory) {
    if (officialCategory) {
        return extensionAssetUrls(officialCategory.icons, (asset) => chrome.runtime.getURL(asset));
    }
    if (category.icons) {
        return Object.freeze({
            normal: vectorIconDataUrl(category.icons.normal),
            selected: vectorIconDataUrl(category.icons.selected),
            block: vectorIconDataUrl(category.icons.block),
        });
    }
    return extensionAssetUrls(NEUTRAL_ICON_ASSETS, (asset) => chrome.runtime.getURL(asset));
}

export function buildBlockPresentation(byCoordinate, providerRegistry, selections = []) {
    const packages = [];
    const archivePackages = [];
    const contributions = [];
    const dropdowns = [];
    for (const record of [...byCoordinate.values()].filter(Boolean)) {
        try {
            const { admitted, blockAdmission } = record;
            const blockDocument = blockAdmission.document;
            if (!record.presentationArchive && blockDocument.dropdowns?.length) {
                dropdowns.push({
                    packageId: blockDocument.package.id,
                    digest: blockAdmission.admittedDigest,
                    name: globalThis[Symbol.for('entryroot.dropdown-options/1')].displayName(
                        blockDocument.package.name,
                        blockDocument.package.id,
                    ),
                    rules: blockDocument.dropdowns,
                });
            }
            if (!blockDocument.functions.length) continue;
            const basePlan = buildCommitPlan(blockDocument, blockAdmission.admittedDigest);
            const plan = applyEditorDefaults(basePlan, blockDocument.editor, record.editorSettings);
            const planCanonical = canonicalizeJson(plan);
            if (
                new TextEncoder().encode(planCanonical).byteLength >
                admissionLimits(record.official).output.maxDryRunArtifactBytesPerPackage
            )
                continue;
            const sourceCategoryIds = blockDocument.package.categories.map((item) => item.id);
            const officialPresentation =
                record.presentation &&
                record.presentation.sourceDigest === admitted.sourceDigest &&
                canonicalizeJson(record.presentation.categories.map((item) => item.id)) ===
                    canonicalizeJson(sourceCategoryIds)
                    ? new Map(record.presentation.categories.map((item) => [item.id, item]))
                    : new Map();
            const display = officialPresentation.size
                ? record.presentation
                : displayFields(blockDocument.presentation);
            const inputWidgets = [...(display.inputWidgets || [])];
            for (const model of blockDocument.functions) {
                for (const input of model.inputs) {
                    const widget = inputWidgetKind(input);
                    if (
                        widget &&
                        !inputWidgets.some((item) => item.function === model.id && item.input === input.id)
                    )
                        inputWidgets.push({
                            function: model.id,
                            input: input.id,
                            widget,
                            ...(input.choices ? { choices: input.choices } : {}),
                        });
                }
            }
            const functionChoices =
                display.functionChoices ||
                (!officialPresentation.size && admitted.providerId === BUNDLE_PACKAGE_PROVIDER_ID
                    ? admitted.normalizedDocument.package.presentation?.functionChoices
                    : null) ||
                [];
            const flowChoices = display.flowChoices || [];
            const inputBindings =
                admitted.normalizedDocument?.resources?.flatMap(
                    (resource) =>
                        providerRegistry
                            .foundation(resource.foundation)
                            ?.provider?.blockInputBindings?.(resource.profile, resource.data) || [],
                ) || [];
            const hiddenChoiceFunctions = new Set(
                functionChoices.flatMap((descriptor) =>
                    descriptor.options
                        .map((option) => option.function)
                        .filter((id) => id !== descriptor.representative),
                ),
            );

            const palette = display.palette || null;
            const paletteOrder = (items) =>
                palette
                    ? palette.map((id) => items.find((item) => item.sourceId === id)).filter(Boolean)
                    : items;
            const categories = blockDocument.package.categories
                .map((source) => ({
                    id: `erplugin_${blockAdmission.admittedDigest.slice(0, 24)}_${source.id}`,
                    labels: source.labels,
                    title: blockDocument.package.name,
                    ...(source.color === undefined ? {} : { color: source.color }),
                    ...(source.icon === undefined ? {} : { icon: source.icon }),
                    ...(source.appearance === undefined ? {} : { appearance: source.appearance }),
                    ...(source.icons === undefined ? {} : { icons: source.icons }),
                    iconUrls: categoryIconUrls(source, officialPresentation.get(source.id)),
                    blocks: paletteOrder(
                        blockAdmission.summary.functions.filter(
                            (item) =>
                                item.visibility === 'public' &&
                                item.category === source.id &&
                                !hiddenChoiceFunctions.has(item.sourceId),
                        ),
                    ).map((item) => `func_${item.id}`),
                }))
                .filter((item) => item.blocks.length > 0);
            const nameCollections = display.nameCollections || [];
            const presentationPackage = {
                categories,
                plan,
                inputWidgets,
                functionChoices,
                flowChoices,
                inputBindings,
                ...(nameCollections.length ? { nameCollections } : {}),
                ...(palette ? { palette } : {}),
            };
            if (!record.presentationArchive) {
                contributions.push(...nativeContributions(admitted, blockDocument, display));
            }
            (record.presentationArchive ? archivePackages : packages).push(presentationPackage);
        } catch {}
    }
    packages.sort(
        (left, right) =>
            left.plan.package.id.localeCompare(right.plan.package.id, 'en') ||
            left.plan.package.version.localeCompare(right.plan.package.version, 'en') ||
            left.plan.package.admittedDigest.localeCompare(right.plan.package.admittedDigest, 'en'),
    );
    const activeIds = new Set(packages.map((item) => item.plan.package.id));
    const approvedArchives = archivePackages.filter((item) => activeIds.has(item.plan.package.id));
    const providers = resolveNativeOptions(packages, contributions, selections);
    const resolvedPlans = resolveCommitPlanImports(
        packages.map((item) => item.plan),
        providers,
    );
    packages.forEach((item, index) => {
        item.plan = resolvedPlans[index];
    });
    return {
        packages,
        archives: approvedArchives,
        ...(dropdowns.length
            ? { dropdowns: globalThis[Symbol.for('entryroot.dropdown-options/1')].ordered(dropdowns) }
            : {}),
    };
}
