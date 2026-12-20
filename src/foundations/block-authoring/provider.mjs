'use strict';

export const BLOCK_AUTHORING_FOUNDATION_ID = 'org.entryroot.foundation.block-authoring';
export const BLOCK_AUTHORING_PROFILE = 'entryroot.block-authoring/1';

function invalid(code) {
    throw Object.assign(new TypeError(code), { code });
}

export function createFoundationProvider(descriptor) {
    if (
        descriptor?.foundation?.id !== BLOCK_AUTHORING_FOUNDATION_ID ||
        descriptor?.foundation?.apiVersion !== '1'
    )
        invalid('BLOCK_AUTHORING_DESCRIPTOR_INVALID');
    return Object.freeze({
        id: BLOCK_AUTHORING_FOUNDATION_ID,
        apiVersion: '1',
        profiles: Object.freeze([BLOCK_AUTHORING_PROFILE]),
        validateResource(profile, data) {
            if (profile !== BLOCK_AUTHORING_PROFILE) invalid('BLOCK_AUTHORING_PROFILE_INVALID');
            if (
                !data ||
                Array.isArray(data) ||
                Object.keys(data).sort().join(',') !== 'bindings,program' ||
                !Array.isArray(data.bindings) ||
                !data.bindings.length ||
                data.bindings.length > 32 ||
                typeof data.program !== 'string' ||
                !data.program.length ||
                new TextEncoder().encode(data.program).byteLength > 262144 ||
                data.program.includes('\u0000')
            )
                invalid('BLOCK_AUTHORING_RESOURCE_INVALID');
            const seen = new Set();
            for (const binding of data.bindings) {
                if (
                    !binding ||
                    Array.isArray(binding) ||
                    Object.keys(binding).join(',') !== 'function' ||
                    typeof binding.function !== 'string' ||
                    !/^[a-z][a-z0-9]*(?:[-_][a-z0-9]+)*$/.test(binding.function) ||
                    seen.has(binding.function)
                )
                    invalid('BLOCK_AUTHORING_BINDING_INVALID');
                seen.add(binding.function);
            }
            return { bindings: [...seen].sort().map((id) => ({ function: id })), program: data.program };
        },
        validateBundleResources(profile, data, resources, _package, registry) {
            if (profile !== BLOCK_AUTHORING_PROFILE) invalid('BLOCK_AUTHORING_PROFILE_INVALID');
            const block = resources.find((item) => item.foundation === 'org.entryroot.foundation.block-data');
            if (!block || !registry.foundation(block.foundation))
                invalid('BLOCK_AUTHORING_BLOCK_DATA_REQUIRED');
            const functions = new Map(block.data.functions.map((item) => [item.id, item]));
            if (data.bindings.some((item) => functions.get(item.function)?.kind !== 'normal')) {
                invalid('BLOCK_AUTHORING_FUNCTION_INVALID');
            }
        },
        resourceLedger(_profile, data) {
            return {
                functions: data.bindings.length,
                programBytes: new TextEncoder().encode(data.program).byteLength,
            };
        },
        summarizeResource(profile, data) {
            return { foundation: BLOCK_AUTHORING_FOUNDATION_ID, profile, functions: data.bindings.length };
        },
        reviewResource(_profile, data) {
            return [
                {
                    title: '제작 코드',
                    items: [
                        `블록 ${data.bindings.length}개 · 코드 ${new TextEncoder().encode(data.program).byteLength} bytes`,
                        '블록 편집 결과를 격리된 문서에서 처리합니다. 작품 실행 중에는 호출하지 않습니다.',
                    ],
                },
            ];
        },
    });
}
