import { checkFiles } from './check-files.mjs';
import { createHash } from 'node:crypto';
import { mkdir, readFile, readdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { contentScriptsManifest, modeScripts } from '../src/official/page-scripts.mjs';
import { OFFICIAL_FOUNDATIONS } from '../src/official/foundations.mjs';
import { parseOfficialPresentation } from '../src/foundation/presentation.mjs';
import { serializeOfficialTimePackage } from '../plugins/time/index.mjs';
import { serializeOfficialCameraPackage } from '../plugins/camera/index.mjs';
import { buildPhysics } from '../plugins/physics/index.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const source = path.join(root, 'src');
const output = path.join(root, 'dist');
const sha = (bytes) => createHash('sha256').update(bytes).digest('hex');
const json = (value) => JSON.stringify(value, null, 2) + '\n';

async function list(dir, base = '') {
    const rows = await readdir(dir, { withFileTypes: true });
    return (
        await Promise.all(
            rows.map(async (entry) => {
                const name = base + entry.name;
                if (entry.isDirectory()) return list(path.join(dir, entry.name), name + '/');
                if (!entry.isFile()) throw Error('UNSUPPORTED_FILE: ' + name);
                return [name];
            }),
        )
    )
        .flat()
        .sort();
}

const runtimeSdk = new Set(['sdk/catalog.mjs', 'sdk/builder.mjs', 'sdk/actions.mjs', 'sdk/formula.mjs', 'sdk/kit.mjs',
    'sdk/code-origin.mjs', 'sdk/project-structure.js', 'sdk/project-format.js']);
const input = (await list(source)).filter(name => !name.startsWith('sdk/') || runtimeSdk.has(name));
const files = new Map(
    await Promise.all(input.map(async (name) => [name, await readFile(path.join(source, name))])),
);
const manifest = JSON.parse(files.get('manifest.base.json'));
files.delete('manifest.base.json');
files.set('LICENSE', await readFile(path.join(root, 'LICENSE')));
manifest.content_scripts = contentScriptsManifest();
files.set('manifest.json', json(manifest));
for (const { descriptorDigest, descriptorPath } of OFFICIAL_FOUNDATIONS) {
    if (sha(files.get(descriptorPath)) !== descriptorDigest)
        throw Error('FOUNDATION_DIGEST: ' + descriptorPath);
}

const physics = await buildPhysics();
files.set('official/physics/displacement.js', physics.script);
const packages = await Promise.all(
    [
        ['time', serializeOfficialTimePackage(), 'presentation.json'],
        ['physics', physics.data, 'bundle-presentation.json'],
        ['camera', serializeOfficialCameraPackage(), 'presentation.json'],
    ].map(async ([id, data, view]) => {
        const file = 'official/' + id + '.erp';
        const presentationPath = 'official/' + id + '/' + view;
        const sourceDigest = sha(data);
        const template = await readFile(path.join(root, 'plugins', id, 'presentation.json'), 'utf8');
        // 표시 자료와 블록 정의가 항상 같은 빌드를 가리키도록 배포할 바이트에서 지문을 계산한다.
        const display = Buffer.from(template.replace('"@SOURCE_SHA256@"', JSON.stringify(sourceDigest)));
        parseOfficialPresentation(display, sourceDigest);
        files.set(file, data);
        files.set(presentationPath, display);
        return { path: file, sourceDigest, presentationPath, presentationDigest: sha(display) };
    }),
);

const compatibility = 'official/compat/index.json';
const history = files.has(compatibility) ? JSON.parse(files.get(compatibility)) : {};
files.delete(compatibility);
const catalog = {
    OFFICIAL_PACKAGES: packages,
    OFFICIAL_PRESENTATION_ARCHIVES: [],
    OFFICIAL_PRESENTATION_ARCHIVE_PREFIXES: history.OFFICIAL_PRESENTATION_ARCHIVE_PREFIXES ?? {},
    OFFICIAL_PRESENTATION_DELTAS: history.OFFICIAL_PRESENTATION_DELTAS ?? [],
};
files.set(
    'official/packages.mjs',
    Object.entries(catalog)
        .map(([key, value]) => 'export const ' + key + ' = Object.freeze(' + JSON.stringify(value) + ');')
        .join('\n') + '\n',
);

checkFiles(files, manifest, modeScripts('normal'));

await mkdir(output, { recursive: true });
const existing = await list(output);
const extra = existing.filter((file) => !files.has(file) && !file.startsWith('_metadata/'));
if (extra.length) throw Error('빌드 폴더에서 출처를 확인할 파일이 있습니다. ' + extra.join(', '));
await Promise.all(
    [...files].map(async ([name, data]) => {
        const target = path.join(output, name);
        await mkdir(path.dirname(target), { recursive: true });
        await writeFile(target, data);
    }),
);
console.log('dist/ · ' + files.size + '개 파일 · 공식 ERP ' + packages.length + '개');
