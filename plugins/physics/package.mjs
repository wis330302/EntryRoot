import { definePackage, literal } from '../../src/sdk/builder.mjs';
import { api, signature, categories, summary } from './interface.mjs';
import { programs, initial, shared } from './kernel.mjs';
import { clock } from './motion.mjs';
import { compile } from './compiler.mjs';
export function createDocument() {
    const signatures = new Map(api);
    for (const id of ['publish', 'seal', 'commit', 'spawn', 'world-distance']) {
        signatures.set(
            id,
            signature(
                id,
                id === 'world-distance' ? '거리 {x} {y} {direction} {distance}' : id,
                'private',
                id === 'seal' || id === 'world-distance' ? 'package' : 'object',
            ),
        );
    }
    const nativeAdapters = ['change', 'set', 'stretch'].map((mode) => {
        const id = 'physics-native-' + mode + '-size';
        const stretch = mode === 'stretch';
        signatures.set(
            id,
            signature(
                id,
                stretch ? '크기 늘리기 {dimension} {amount}' : '크기 ' + mode + ' {amount}',
                'private',
            ),
        );
        return {
            nativeType: mode + '_scale_size',
            function: id,
            inputs: { ...(stretch ? { DIMENSION: 'dimension' } : {}), VALUE: 'amount' },
        };
    });
    const reset = 'physics-native-reset-size';
    signatures.set(reset, signature(reset, '크기 초기화', 'private'));
    nativeAdapters.push({ nativeType: 'reset_scale_size', function: reset, inputs: {} });
    signatures.set(
        'trace-ray',
        signature('trace-ray', '교점 {x} {y} {direction} {distance} {except} {field}', 'private', 'package'),
    );
    signatures.set('pulse', signature('pulse', '물리 순서', 'private', 'package'));
    signatures.set('receive', signature('receive', '물리 신호', 'private', 'object'));
    // 상태 이름을 오브젝트와 복제본마다 중복 저장하지 않고 선언 순서로 읽는다.
    const fieldIndex = new Map(Object.keys(initial).map((name, i) => [name, i + 1]));
    const functions = Array.from(signatures.values(), (spec) =>
        compile(programs[spec.id] ?? clock[spec.id], spec, signatures, fieldIndex),
    );
    functions.push({
        ...signature('skip', '대기', 'private', 'object'),
        kind: 'normal',
        body: [],
        locals: [],
    });
    const value = (x) => literal(String(x));
    return definePackage({
        package: {
            id: 'org.entryroot.official-physics',
            name: 'EntryRoot Physics',
            version: '1.1.31',
            categories,
            summary,
        },
        objectState: [
            {
                id: 'body-state',
                kind: 'list',
                name: '물리 물체 · 상태 묶음',
                initial: Object.values(initial).map(value),
            },
        ],
        sharedState: [
            ...Object.entries(shared).map(([id, x]) => ({
                id,
                kind: 'list',
                initial: x.map(value),
                name: '물리 기록 ' + id,
            })),
            ...Object.entries({ book: 11, catalog: 9, lookup: 3, sky: 11 }).map(([id, n]) => ({
                id,
                kind: 'table',
                name: '물리 경계 ' + id,
                initial: [],
                columns: String(n),
            })),
        ],
        uses: [
            {
                id: 'period',
                capability: 'entryroot.host.nominal-tick-seconds/v1',
                kind: 'variable',
                optional: false,
            },
            ...['frame-x', 'frame-y', 'frame-zoom'].map((id) => ({
                id,
                capability: 'entryroot.camera.' + id + '/v1',
                kind: 'variable',
                binding: 'object',
                optional: true,
                fallback: value(id === 'frame-zoom' ? 1 : 0),
            })),
            {
                id: 'rate',
                capability: 'entryroot.game-time.object-scale/v1',
                kind: 'variable',
                binding: 'object',
                optional: true,
                fallback: value(1),
            },
        ],
        projectService: {
            labels: { ko: '물리 시스템', en: 'Physics System' },
            stepFunction: 'pulse',
            sampleFunction: 'receive',
            applyFunction: 'skip',
            cloneFunction: 'spawn',
            applyDispatch: 'before-sample',
            stepDispatch: 'entry-tick',
            targetScope: 'all-objects',
            signalDelivery: 'same-tick',
            sampleGate: { state: 'cursor', version: '21', sent: '23', lead: 'receive' },
        },
        nativeAdapters,
        functions,
    });
}
