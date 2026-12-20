import { writeFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import {
    block,
    choice,
    defineFunction,
    definePackage,
    input,
    literal,
    serializePackage,
} from '../src/sdk/builder.mjs';

const blue = '#4f80ff';
function icon(fill) {
    return {
        layers: ['10', '22'].map((cx) => ({ kind: 'circle', cx, cy: '16', r: '5', fill, stroke: 'none' })),
    };
}

export function doublePackage(id = 'org.example.double') {
    return definePackage({
        package: {
            id,
            name: '두 배 계산',
            version: '1.0.0',
            summary: '입력한 수에 2를 곱한 값을 돌려줍니다.',
            categories: [
                {
                    id: 'arithmetic',
                    labels: { ko: '곱셈', en: 'Double' },
                    appearance: {
                        blockColor: blue,
                        emphasizedColor: blue,
                        selectedColor: blue,
                        outerLine: '#1b3ad8',
                    },
                    icons: { normal: icon(blue), selected: icon('#ffffff'), block: icon(blue) },
                },
            ],
        },
        functions: [
            defineFunction({
                id: 'double',
                kind: 'value',
                binding: 'package',
                visibility: 'public',
                category: 'arithmetic',
                template: [{ input: 'number' }, { text: '의 두 배' }],
                inputs: [{ id: 'number', kind: 'string', default: literal('3') }],
                locals: [],
                body: [],
                result: block('calc_basic', {
                    LEFTHAND: input('number'),
                    OPERATOR: choice('MULTI'),
                    RIGHTHAND: literal('2'),
                }),
            }),
        ],
    });
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
    await writeFile(
        new URL('./double.erp', import.meta.url),
        JSON.stringify(JSON.parse(serializePackage(doublePackage())), null, 2) + '\n',
    );
}
