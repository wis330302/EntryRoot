'use strict';

import { admissionLimits, canonicalizeJson } from '../../foundation/admission.mjs';
import { buildCommitPlan, resolveCommitPlanImports } from '../../foundation/catalog.mjs';
import { BUNDLE_PACKAGE_PROVIDER_ID } from '../../foundation/bundle-provider.mjs';
import {
    NEUTRAL_ICON_ASSETS,
    extensionAssetUrls,
    vectorIconDataUrl,
} from '../../foundation/presentation.mjs';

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

export function buildBlockPresentation(byCoordinate, providerRegistry) {
    const packages = [];
    const archivePackages = [];
    for (const record of [...byCoordinate.values()].filter(Boolean)) {
        try {
            const { admitted, blockAdmission } = record;
            const blockDocument = blockAdmission.document;
            const plan = buildCommitPlan(blockDocument, blockAdmission.admittedDigest);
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
            const inputWidgets = [
                ...(officialPresentation.size ? record.presentation.inputWidgets || [] : []),
            ];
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
            const functionChoices = officialPresentation.size
                ? record.presentation.functionChoices || []
                : admitted.providerId === BUNDLE_PACKAGE_PROVIDER_ID
                  ? admitted.normalizedDocument.package.presentation?.functionChoices || []
                  : [];
            const flowChoices = officialPresentation.size ? record.presentation.flowChoices || [] : [];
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

            const palette =
                officialPresentation.size && Array.isArray(record.presentation.palette)
                    ? [...record.presentation.palette]
                    : null;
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
            const nameCollections = officialPresentation.size
                ? record.presentation.nameCollections || []
                : [];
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
    const resolvedPlans = resolveCommitPlanImports(packages.map((item) => item.plan));
    packages.forEach((item, index) => {
        item.plan = resolvedPlans[index];
    });
    return { packages, archives: approvedArchives };
}
