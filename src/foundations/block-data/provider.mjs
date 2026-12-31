'use strict';

import { admitPackage, canonicalizeJson } from '../../foundation/admission.mjs';
import { CATALOG, describeCommit } from '../../foundation/catalog.mjs';
import { reviewFeatures } from './editor-tools.mjs';

export const BLOCK_DATA_FOUNDATION_ID = 'org.entryroot.foundation.block-data';
export const BLOCK_DATA_PROFILE = 'entryroot.block-data/1';

function invalid(code) {
    const error = new Error(code);
    error.code = code;
    throw error;
}

export function createFoundationProvider(descriptor) {
    if (
        descriptor?.foundation?.id !== BLOCK_DATA_FOUNDATION_ID ||
        descriptor?.foundation?.apiVersion !== '1'
    ) {
        invalid('BLOCK_DATA_DESCRIPTOR_INVALID');
    }
    return Object.freeze({
        id: BLOCK_DATA_FOUNDATION_ID,
        apiVersion: '1',
        profiles: Object.freeze([BLOCK_DATA_PROFILE]),
        async validateResource(profile, data, context) {
            if (profile !== BLOCK_DATA_PROFILE) invalid('BLOCK_DATA_PROFILE_INVALID');
            const outer = context?.package;
            if (
                !data ||
                typeof data !== 'object' ||
                Array.isArray(data) ||
                data.format !== 'entryroot.erp-data' ||
                data.formatVersion !== '7' ||
                data.package?.id !== outer?.id ||
                data.package?.version !== outer?.version ||
                data.package?.name !== outer?.name
            ) {
                invalid('BLOCK_DATA_PACKAGE_MISMATCH');
            }
            const admitted = await admitPackage(new TextEncoder().encode(canonicalizeJson(data, true)), {
                catalog: CATALOG,
                catalogDigest: '',
                describe: describeCommit,
                official: context?.official === true,
            });
            return admitted.document;
        },
        validateBundleResources(_profile, data, resources, _package, registry) {
            const boundInputs = new Set(
                resources
                    .flatMap(
                        (resource) =>
                            registry
                                .foundation(resource.foundation)
                                ?.provider?.blockInputBindings?.(resource.profile, resource.data) || [],
                    )
                    .map((binding) => `${binding.function}\u0000${binding.input}`),
            );
            for (const model of data.functions) {
                for (const input of model.inputs) {
                    if (input.widget === 'hidden' && !boundInputs.has(`${model.id}\u0000${input.id}`)) {
                        invalid('BLOCK_DATA_HIDDEN_INPUT_UNBOUND');
                    }
                }
            }
        },
        resourceLedger(profile, data) {
            if (profile !== BLOCK_DATA_PROFILE) invalid('BLOCK_DATA_PROFILE_INVALID');
            return { functions: data.functions.length, categories: data.package.categories.length };
        },
        summarizeResource(profile, data) {
            if (profile !== BLOCK_DATA_PROFILE) invalid('BLOCK_DATA_PROFILE_INVALID');
            return {
                foundation: BLOCK_DATA_FOUNDATION_ID,
                profile,
                functions: data.functions.length,
                categories: data.package.categories.length,
            };
        },
        reviewResource(profile, data) {
            if (profile !== BLOCK_DATA_PROFILE) invalid('BLOCK_DATA_PROFILE_INVALID');
            const features = reviewFeatures(data);
            if (!data.functions.length) return [{ title: '편집기 도구', items: features }];
            return [
                {
                    title: '제공할 블록',
                    items: data.functions
                        .filter((item) => item.visibility === 'public')
                        .map((item) => `${item.id} · ${item.kind}`),
                },
                {
                    title: '작품에 반영되는 시점',
                    items: [
                        '설치와 탭 열기는 작품을 바꾸지 않습니다. 첫 블록 배치에서 필요한 순정 함수가 만들어집니다.',
                    ],
                },
                ...(features.length ? [{ title: '사용하는 기능', items: features }] : []),
            ];
        },
    });
}
