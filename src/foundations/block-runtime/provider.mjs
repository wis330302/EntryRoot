'use strict';

export const BLOCK_RUNTIME_FOUNDATION_ID = 'org.entryroot.foundation.block-runtime';
export const BLOCK_RUNTIME_PROFILE = 'entryroot.block-runtime/1';

function invalid(code) {
    const error = new Error(code);
    error.code = code;
    throw error;
}

export function createFoundationProvider(descriptor) {
    if (
        descriptor?.foundation?.id !== BLOCK_RUNTIME_FOUNDATION_ID ||
        descriptor?.foundation?.apiVersion !== '1'
    )
        invalid('BLOCK_RUNTIME_DESCRIPTOR_INVALID');
    return Object.freeze({
        id: BLOCK_RUNTIME_FOUNDATION_ID,
        apiVersion: '1',
        profiles: Object.freeze([BLOCK_RUNTIME_PROFILE]),
        validateResource(profile, data) {
            if (profile !== BLOCK_RUNTIME_PROFILE) invalid('BLOCK_RUNTIME_PROFILE_INVALID');
            if (
                !data ||
                typeof data !== 'object' ||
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
                invalid('BLOCK_RUNTIME_RESOURCE_INVALID');
            const seen = new Set();
            for (const binding of data.bindings) {
                if (
                    !binding ||
                    typeof binding !== 'object' ||
                    Array.isArray(binding) ||
                    Object.keys(binding).join(',') !== 'function' ||
                    typeof binding.function !== 'string' ||
                    !/^[a-z][a-z0-9]*(?:[-_][a-z0-9]+)*$/.test(binding.function) ||
                    seen.has(binding.function)
                )
                    invalid('BLOCK_RUNTIME_BINDING_INVALID');
                seen.add(binding.function);
            }
            return {
                bindings: [...seen].sort().map((functionId) => ({ function: functionId })),
                program: data.program,
            };
        },
        validateBundleResources(profile, data, resources, _package, registry) {
            if (profile !== BLOCK_RUNTIME_PROFILE) invalid('BLOCK_RUNTIME_PROFILE_INVALID');
            const block = resources.find(
                (resource) => resource.foundation === 'org.entryroot.foundation.block-data',
            );
            if (!block || !registry.foundation(block.foundation)) {
                invalid('BLOCK_RUNTIME_BLOCK_DATA_REQUIRED');
            }
            const functions = new Map(block.data.functions.map((item) => [item.id, item]));
            if (
                data.bindings.some(
                    (binding) =>
                        !functions.has(binding.function) || functions.get(binding.function).kind !== 'normal',
                )
            ) {
                invalid('BLOCK_RUNTIME_FUNCTION_INVALID');
            }
        },
        resourceLedger(profile, data) {
            if (profile !== BLOCK_RUNTIME_PROFILE) invalid('BLOCK_RUNTIME_PROFILE_INVALID');
            return {
                functions: data.bindings.length,
                programBytes: new TextEncoder().encode(data.program).byteLength,
            };
        },
        summarizeResource(profile, data) {
            return { foundation: BLOCK_RUNTIME_FOUNDATION_ID, profile, functions: data.bindings.length };
        },
        reviewResource(profile, data) {
            return [
                {
                    title: '실행 코드',
                    items: [
                        `블록 ${data.bindings.length}개 · 코드 ${new TextEncoder().encode(data.program).byteLength} bytes`,
                        '격리된 문서에서 실행하고, 결과 이미지만 엔트리에 전달합니다.',
                        '실행 중의 이미지 효과는 미리보기입니다. 확장 없이 작품을 열면 이 코드가 실행되지 않습니다.',
                    ],
                },
            ];
        },
    });
}
