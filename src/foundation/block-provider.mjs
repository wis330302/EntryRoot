'use strict';

import { reviewFeatures } from '../foundations/block-data/editor-tools.mjs';

export const BLOCK_PACKAGE_PROVIDER_ID = 'entryroot.package-provider.function-data';

export function createBlockPackageProvider(options) {
    if (
        typeof options?.admit !== 'function' ||
        typeof options?.trustDigest !== 'function' ||
        typeof options?.publicBlockSummary !== 'function'
    ) {
        throw new TypeError('BLOCK_PACKAGE_PROVIDER_OPTIONS_REQUIRED');
    }
    return Object.freeze({
        id: BLOCK_PACKAGE_PROVIDER_ID,
        matches(document) {
            return (
                document?.format === 'entryroot.erp-data' && ['5', '6', '7'].includes(document?.formatVersion)
            );
        },

        async admit(bytes, context) {
            const admitted = await options.admit(bytes, context?.official === true);
            if (
                admitted.document.functions.some((item) =>
                    item.inputs.some((input) => input.widget === 'hidden'),
                )
            )
                throw new Error('BLOCK_PACKAGE_HIDDEN_INPUT_REQUIRES_BUNDLE');
            return Object.freeze({ ...admitted, providerId: BLOCK_PACKAGE_PROVIDER_ID });
        },
        inventoryState(admitted, sourceKind) {
            if (sourceKind !== 'installed') return '검토 필요';
            return admitted.document.functions.length ? '설치됨 · 블록 탭 사용 가능' : '설치됨 · 편집기 도구';
        },
        buildReview(admitted, context) {
            const document = admitted.document;
            const collisionIds = admitted.summary.functions
                .map((item) => item.id)
                .filter((id) => context.project.functionIds.includes(id));
            return {
                kind: 'function-data',
                features: reviewFeatures(document),
                functions: document.functions.map((item) => ({
                    id: item.id,
                    kind: item.kind,
                    visibility: item.visibility,
                })),
                blocks: options.publicBlockSummary(admitted.usedBlockTypes),
                cost: {
                    nodes: admitted.ledger.nodes,
                    arguments: admitted.ledger.arguments,
                    branches: admitted.ledger.branches,
                },
                delta: admitted.summary.functions,
                collisionIds,
            };
        },
        currentTrustDigest() {
            return options.trustDigest();
        },
    });
}
