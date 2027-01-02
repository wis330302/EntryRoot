'use strict';

import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '..');
const sdkSource = path.join(root, 'src', 'sdk');
const packageIdPattern = /^[a-z][a-z0-9]*(?:[.-][a-z0-9][a-z0-9-]*)+$/;

function fail(code) {
    const error = new Error(code);
    error.code = code;
    throw error;
}

function sha256(bytes) {
    return crypto.createHash('sha256').update(bytes).digest('hex');
}

function authorSource(packageId, packageName) {
    return `import fs from 'node:fs/promises';
import path from 'node:path';

import { definePackage, input, serializePackage } from './sdk/builder.mjs';
import { action } from './sdk/actions.mjs';
import { category, command, parameter } from './sdk/kit.mjs';
import { checkData } from './check.mjs';

const output = process.argv[2] && path.resolve(process.argv[2]);
if (!output) throw new Error('OUTPUT_PATH_REQUIRED');

const document = definePackage({
    package: {
        id: ${JSON.stringify(packageId)},
        version: '1.0.0',
        name: ${JSON.stringify(packageName)},
        categories: [category('custom', { ko: '도구', en: 'Tools' })],
    },
    functions: [
        command('sample-command', '{seconds}초 기다리기', [parameter('seconds', 1)],
            [action('wait_second', input('seconds'))]),
    ],
});

const bytes = Buffer.from(serializePackage(document));
await checkData(bytes);
await fs.mkdir(path.dirname(output), { recursive: true });
await fs.writeFile(output, bytes);
console.log(output);
`;
}

const verifySource = `import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createHash } from 'node:crypto';

const project = path.dirname(fileURLToPath(import.meta.url));
const lock = JSON.parse(await fs.readFile(path.join(project, 'sdk-lock.json'), 'utf8'));
for (const [name, expected] of Object.entries(lock.files)) {
    const file = path.join(project, name);
    assert.equal(createHash('sha256').update(await fs.readFile(file)).digest('hex'), expected, name);
}
for (const name of Object.keys(lock.files)) await import(pathToFileURL(path.join(project, name)));
const { checkData } = await import('./check.mjs');
const temporary = await fs.mkdtemp(path.join(os.tmpdir(), 'entryroot-erp-check-'));
const first = path.join(temporary, 'first.erp');
const second = path.join(temporary, 'second.erp');
try {
    for (const output of [first, second]) {
        const result = spawnSync(process.execPath, [path.join(project, 'author.mjs'), output], {
            cwd: project,
            encoding: 'utf8',
            windowsHide: true,
        });
        assert.equal(result.status, 0, result.stderr || result.stdout);
    }
    const firstBytes = await fs.readFile(first);
    const secondBytes = await fs.readFile(second);
    assert.deepEqual(secondBytes, firstBytes, 'ERP_BUILD_NOT_DETERMINISTIC');
    const document = JSON.parse(firstBytes.toString('utf8'));
    assert.equal(document.format, 'entryroot.erp-data');
    assert.equal(document.formatVersion, '7');
    const report = await checkData(firstBytes);
    assert.equal(report.status, 'ADMITTED_FOR_REVIEW');
    const samples = await import('./examples/plugins.mjs');
    for (const create of Object.values(samples)) {
        const { serializePackage } = await import('./sdk/builder.mjs');
        const one = serializePackage(create());
        assert.equal(one, serializePackage(create()));
        await checkData(Buffer.from(one));
    }
    console.log(JSON.stringify({ status: 'PASS', package: document.package.id }));
} finally {
    await fs.rm(temporary, { recursive: true, force: true });
}
`;

const readmeSource = (packageId) => `# EntryRoot 외부 ERP 프로젝트

이 폴더는 EntryRoot 저장소 밖으로 옮겨도 동작한다.

\`author.mjs\`에서는 일반 JavaScript로 함수·반복·매크로를 자유롭게 작성하고, 최종 결과만
데이터 전용 \`.erp\`로 생성한다. 이 JavaScript는 개발자의 Node.js에서만 실행되며 Chrome
확장이나 Entry 작품에서 실행되지 않는다.

\`\`\`powershell
npm run check
npm run build
npm run examples
npm run validate -- examples/grid.erp
\`\`\`

내 플러그인은 \`dist/${packageId}.erp\`에 생성된다.

- [SDK 사용법](./ERP_SDK_GUIDE.md)과 [예제 소스](./examples/plugins.mjs)를 함께 참고한다.
- 일반 데이터의 형식 검사를 통과한 파일도 실제 블록 호환성은 대상 엔트리에서 확인한다.
- 새 블록과 알고리즘은 \`author.mjs\`에만 추가한다.
- \`sdk/\`는 프로젝트를 만든 시점의 공개 SDK 사본이다. \`sdk-lock.json\`에 해시가 있다.
- Entry 기본 블록으로 표현 가능한 기능에는 Foundation 수정이 필요 없다.
- 새 Chrome 권한, 네트워크, 기기 접근, 순정 Entry에 없는 실행 의미는 ERP에서 임의로 열지
  않는다. 그런 능력은 별도 Foundation/API 버전과 제품 검증 대상이다.
`;

export async function createErpProject({ directory, packageId, packageName }) {
    if (typeof directory !== 'string' || !directory.trim()) fail('ERP_PROJECT_PATH_REQUIRED');
    if (typeof packageId !== 'string' || packageId.length > 128 || !packageIdPattern.test(packageId))
        fail('ERP_PROJECT_PACKAGE_ID_INVALID');
    if (typeof packageName !== 'string' || packageName.length < 1 || packageName.length > 80) {
        fail('ERP_PROJECT_PACKAGE_NAME_INVALID');
    }
    const target = path.resolve(directory);
    try {
        if ((await fs.readdir(target)).length) fail('ERP_PROJECT_TARGET_NOT_EMPTY');
    } catch (error) {
        if (error?.code !== 'ENOENT') throw error;
    }
    const sdkTarget = path.join(target, 'sdk');
    await fs.mkdir(sdkTarget, { recursive: true });
    const lock = { schema: 'entryroot.external-sdk-lock/1', files: {} };
    for (const name of [
        'builder.mjs',
        'catalog.mjs',
        'actions.mjs',
        'formula.mjs',
        'kit.mjs',
        'code-origin.mjs',
        'project-structure.js',
        'project-format.js',
        'asset-document.mjs',
        'authored-data.mjs',
        'block-authoring.mjs',
        'block-runtime.mjs',
        'editor-surface.mjs',
    ]) {
        const bytes = await fs.readFile(path.join(sdkSource, name));
        await fs.writeFile(path.join(sdkTarget, name), bytes);
        lock.files[`sdk/${name}`] = sha256(bytes);
    }
    const examples = path.join(root, 'examples', 'sdk');
    await fs.mkdir(path.join(target, 'checks'));
    await fs.mkdir(path.join(target, 'examples'));
    const modules = [
        ['checks/admission.mjs', 'src/foundation/admission.mjs'],
        ['checks/presentation.mjs', 'src/foundation/presentation.mjs'],
        ['checks/catalog.mjs', 'src/foundation/catalog.mjs'],
        ['checks/dropdown-spec.js', 'src/foundations/block-data/dropdown-spec.js'],
        ['checks/editor-tools.mjs', 'src/foundations/block-data/editor-tools.mjs'],
        ['checks/native-options.mjs', 'src/foundations/block-data/native-options.mjs'],
        ['check.mjs', 'tools/check_erp_data.mjs'],
    ];
    for (const [name, origin] of modules) {
        const source = (await fs.readFile(path.join(root, origin), 'utf8'))
            .replaceAll('../src/foundation/', './checks/')
            .replaceAll('../src/foundations/block-data/', './checks/')
            .replaceAll('../foundations/block-data/', './');
        await fs.writeFile(path.join(target, name), source, 'utf8');
        lock.files[name] = sha256(source);
    }
    for (const name of ['plugins.mjs', 'build.mjs']) {
        const source = (await fs.readFile(path.join(examples, name), 'utf8'))
            .replaceAll('../../src/sdk/', '../sdk/')
            .replaceAll('../../tools/check_erp_data.mjs', '../check.mjs');
        await fs.writeFile(path.join(target, 'examples', name), source, 'utf8');
    }
    await fs.copyFile(path.join(root, 'docs', 'ERP_SDK_GUIDE.md'), path.join(target, 'ERP_SDK_GUIDE.md'));
    const safeOutputName = packageId.replaceAll('.', '-');
    await Promise.all([
        fs.writeFile(path.join(target, 'author.mjs'), authorSource(packageId, packageName), 'utf8'),
        fs.writeFile(path.join(target, 'verify.mjs'), verifySource, 'utf8'),
        fs.writeFile(path.join(target, 'README.md'), readmeSource(safeOutputName), 'utf8'),
        fs.writeFile(path.join(target, 'sdk-lock.json'), `${JSON.stringify(lock, null, 2)}\n`, 'utf8'),
        fs.writeFile(
            path.join(target, 'package.json'),
            `${JSON.stringify(
                {
                    name: safeOutputName,
                    version: '1.0.0',
                    private: true,
                    type: 'module',
                    scripts: {
                        build: `node author.mjs dist/${safeOutputName}.erp`,
                        check: 'node verify.mjs',
                        examples: 'node examples/build.mjs',
                        validate: 'node check.mjs',
                    },
                },
                null,
                2,
            )}\n`,
            'utf8',
        ),
    ]);
    return { target, packageId, sdkLock: lock };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
    const [directory, packageId, packageName] = process.argv.slice(2);
    createErpProject({ directory, packageId, packageName })
        .then((result) => {
            console.log(JSON.stringify({ status: 'CREATED', ...result }, null, 2));
        })
        .catch((error) => {
            console.error(error?.code || error?.message || String(error));
            process.exitCode = 1;
        });
}
