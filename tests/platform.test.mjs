import test from 'node:test';
import { verifyHost, verifySelection, verifyLoadIsolation, verifyManagerLauncher } from './hosts.mjs';
import { runInNewContext } from 'node:vm';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { doublePackage } from '../examples/double.mjs';
import { block, definePackage, imported, literal, serializePackage, state } from '../src/sdk/builder.mjs';
import { admitPackage, sha256Hex } from '../dist/foundation/admission.mjs';
import {
    CATALOG,
    SUPPORTED_CATALOGS,
    describeCommit,
    buildCommitPlan,
    publicBlockSummary,
    resolveCommitPlanImports,
} from '../dist/foundation/catalog.mjs';
import { createProviderRegistry } from '../dist/foundation/provider-registry.mjs';
import { createBlockPackageProvider } from '../dist/foundation/block-provider.mjs';
import { createCodePackageProvider } from '../dist/foundation/code-plugins.mjs';
import { createBundlePackageProvider } from '../dist/foundation/bundle-provider.mjs';
import { parseOfficialPresentation } from '../dist/foundation/presentation.mjs';
import { OFFICIAL_FOUNDATIONS } from '../dist/official/foundations.mjs';
import { OFFICIAL_PACKAGES } from '../dist/official/packages.mjs';
import { contentScriptsManifest, modeScripts } from '../dist/official/page-scripts.mjs';

const read = (path) => readFile(new URL('../dist/' + path, import.meta.url));
test('플러그인 버튼을 다시 그리거나 워커가 재시작해도 열기 요청을 복구한다', () => verifyManagerLauncher(read));
test('라이트 모드에서 워커가 재시작해도 현재 문서의 모드를 유지한다', () => verifyManagerLauncher(read, 'lite'));
const io = { readDescriptor: read };
const digest = await sha256Hex(await read('sdk/catalog.mjs'));
const admit = (bytes, official = false) =>
    admitPackage(bytes, {
        catalog: CATALOG,
        catalogs: SUPPORTED_CATALOGS,
        catalogDigest: digest,
        describe: describeCommit,
        official,
    });
const providers = [
    createBlockPackageProvider({ admit, trustDigest: () => digest, publicBlockSummary }),
    createBundlePackageProvider(),
    createCodePackageProvider(),
];
async function registry(reverse = false) {
    const r = createProviderRegistry();
    for (const p of reverse ? providers.toReversed() : providers) r.registerPackageProvider(p);
    await r.initializeOfficial(reverse ? OFFICIAL_FOUNDATIONS.toReversed() : OFFICIAL_FOUNDATIONS, io);
    return r;
}
async function plan(data) {
    const { document, admittedDigest } = await admit(Buffer.from(serializePackage(data)));
    return buildCommitPlan(document, admittedDigest);
}

test('빈 등록부에서는 빈 실행 계획만 만든다', async () => {
    const r = createProviderRegistry();
    await r.initializeOfficial([], { readDescriptor: () => assert.fail('unexpected descriptor') });
    assert.deepEqual(r.resolveFoundations([]), []);
    assert.deepEqual(resolveCommitPlanImports([]), []);
    await assert.rejects(
        r.admit(Buffer.from(serializePackage(doublePackage()))),
        /PACKAGE_FORMAT_UNSUPPORTED/,
    );
});

test('기반 설명서가 손상되면 부분 등록하지 않고 다시 초기화할 수 있다', async () => {
    const r = createProviderRegistry();
    const last = OFFICIAL_FOUNDATIONS.at(-1);
    await assert.rejects(
        r.initializeOfficial(OFFICIAL_FOUNDATIONS, {
            readDescriptor: (file) => (file === last.descriptorPath ? new Uint8Array(1) : read(file)),
        }),
        /FOUNDATION_DESCRIPTOR_DIGEST_MISMATCH/,
    );
    assert.equal(r.foundationRecords.size, 0);
    await r.initializeOfficial(OFFICIAL_FOUNDATIONS, io);
    assert.equal(r.foundationRecords.size, OFFICIAL_FOUNDATIONS.length);
});

test('같은 형식을 처리하는 제공자가 둘이면 첫 항목을 임의로 선택하지 않는다', async () => {
    const r = await registry();
    const sample = Buffer.from(serializePackage(doublePackage()));
    const before = await r.admit(sample);
    assert.throws(() => r.registerPackageProvider(providers[0]), /PACKAGE_PROVIDER_DUPLICATE/);
    r.registerPackageProvider({ ...providers[2], id: 'org.example.extra' });
    const code = await readFile(new URL('../examples/editor-tab.erp', import.meta.url));
    await assert.rejects(r.admit(code), /PACKAGE_PROVIDER_AMBIGUOUS/);
    assert.equal((await r.admit(sample)).admittedDigest, before.admittedDigest);
});

test('동봉 패키지와 별도 ERP는 등록 순서와 무관하게 같은 제공자가 처리한다', async () => {
    const [a, b, example, code] = await Promise.all([
        registry(),
        registry(true),
        readFile(new URL('../examples/double.erp', import.meta.url)),
        readFile(new URL('../examples/editor-tab.erp', import.meta.url)),
    ]);
    assert.equal(a.registryDigest, b.registryDigest);
    assert.equal(serializePackage(JSON.parse(example)), serializePackage(doublePackage()));
    const files = await Promise.all(
        OFFICIAL_PACKAGES.map(async (d) => {
            const [bytes, view] = await Promise.all([read(d.path), read(d.presentationPath)]);
            assert.equal(await sha256Hex(bytes), d.sourceDigest);
            assert.equal(await sha256Hex(view), d.presentationDigest);
            assert.ok(parseOfficialPresentation(view, d.sourceDigest));
            return bytes;
        }),
    );
    const formats = new Set();
    for (const bytes of [...files, example, code]) {
        const options = { official: files.includes(bytes) };
        const left = await a.admit(bytes, options);
        const right = await b.admit(bytes, options);
        assert.equal(left.providerId, right.providerId);
        assert.equal(left.sourceDigest, right.sourceDigest);
        assert.equal(left.admittedDigest, right.admittedDigest);
        formats.add(left.providerId);
    }
    assert.deepEqual(formats, new Set(providers.map((p) => p.id)));
});

const capability = 'example.multiplier/v1';
const value = (result) => ({
    id: 'read',
    kind: 'value',
    visibility: 'public',
    category: 'arithmetic',
    binding: 'object',
    template: [{ text: '배수' }],
    inputs: [],
    locals: [],
    body: [],
    result,
});
const provider = (id) =>
    definePackage({
        package: doublePackage(id).package,
        sharedState: [{ id: 'factor', kind: 'variable', name: '배수', initial: literal('2') }],
        provides: [{ capability, state: 'factor' }],
        functions: [value(block('get_variable', { VARIABLE: state('factor') }))],
    });
const consumer = (id, optional) =>
    definePackage({
        package: doublePackage(id).package,
        uses: [
            {
                id: 'source',
                capability,
                kind: 'variable',
                optional,
                ...(optional ? { fallback: literal('1') } : {}),
            },
        ],
        functions: [value(imported('source'))],
    });

test('제공자 추가·순서 변경·교체·중복·제거가 독립 패키지의 결과를 바꾸지 않는다', async () => {
    const [first, second, reader, alone] = await Promise.all([
        plan(provider('org.example.first')),
        plan(provider('org.example.second')),
        plan(consumer('org.example.reader', true)),
        plan(doublePackage()),
    ]);
    const standalone = resolveCommitPlanImports([alone])[0];
    const resolve = (...plans) => {
        const results = resolveCommitPlanImports([...plans, alone]);
        assert.deepEqual(results.at(-1), standalone);
        return results.find((p) => p.package.id === reader.package.id);
    };
    const absent = resolve(reader);
    assert.equal(absent.dependencyStatus, 'READY');
    assert.equal(absent.resolvedImports.source.entryId, reader.uses[0].fallbackState.entryId);
    assert.deepEqual(resolve(first, reader), resolve(reader, first));
    assert.equal(resolve(first, reader).resolvedImports.source.entryId, first.provides[0].entryId);
    assert.equal(resolve(second, reader).resolvedImports.source.entryId, second.provides[0].entryId);
    assert.equal(resolve(first, second, reader).dependencyStatus, 'PROVIDER_AMBIGUOUS');
    assert.deepEqual(resolve(reader), absent);
    const required = await plan(consumer('org.example.required', false));
    assert.equal(resolveCommitPlanImports([required])[0].dependencyStatus, 'PROVIDER_MISSING');
});

test('공식 패키지의 모든 부분집합과 순서에서 의존성을 확인한다', async () => {
    const plans = await Promise.all(
        OFFICIAL_PACKAGES.map(async (item) => {
            const file = JSON.parse(await read(item.path));
            return plan(file.resources?.find((r) => r.foundation.endsWith('.block-data')).data ?? file);
        }),
    );
    let cases = 0;
    function check(order, remaining) {
        cases++;
        const result = resolveCommitPlanImports(order);
        for (const current of result) {
            assert.equal(current.dependencyStatus, 'READY');
            for (const item of current.uses.filter((u) => u.optional)) {
                const actual = order.flatMap((p) => p.provides).find((x) => x.capability === item.capability);
                assert.equal(
                    current.resolvedImports[item.id].entryId,
                    actual?.entryId ?? item.fallbackState.entryId,
                );
            }
        }
        for (const entry of remaining)
            check(
                [...order, entry],
                remaining.filter((p) => p !== entry),
            );
    }
    check([], plans);
    assert.equal(cases, 16);
});

test('확장 프로그램의 주입 목록과 권한을 대조한다', async () => {
    const manifest = JSON.parse(await read('manifest.json'));
    assert.deepEqual(manifest.content_scripts, JSON.parse(JSON.stringify(contentScriptsManifest())));
    assert.deepEqual(manifest.permissions, ['scripting', 'userScripts']);
    assert.deepEqual(manifest.host_permissions, ['https://playentry.org/*']);
    for (const group of manifest.content_scripts)
        assert.deepEqual(group.matches, ['https://playentry.org/ws/*']);
    assert.equal(manifest.options_page ?? manifest.options_ui, undefined);
});

async function frameOwner() {
    const module = { exports: {} };
    runInNewContext((await read('foundations/block-data/visible-frame.js')).toString(), { module });
    return module.exports;
}

async function exampleProject() {
    const { functions: [fn] } = await plan(doublePackage());
    const input = { type: 'stringParam_' + fn.inputs[0].parameterId, params: [] };
    const field = { type: 'function_field_string', params: [input, { type: 'function_field_label', params: ['의 두 배', null] }] };
    const calc = { type: 'calc_basic', params: [input, 'MULTI', { type: 'text', params: ['2'] }] };
    const content = JSON.stringify([[{
        type: 'function_create_value', params: [field, null, null, calc], statements: [[]],
    }]]);
    const distance = { type: 'func_' + fn.id, params: [{ type: 'text', params: ['3'] }] };
    return {
        scenes: [{ id: 'first' }, { id: 'second' }],
        objects: ['first', 'second'].map(scene => ({
            id: 'actor-' + scene,
            scene,
            script: JSON.stringify([[
                { type: 'when_run_button_click', params: [null] },
                { type: 'move_direction', params: [distance, null] },
            ]]),
        })),
        functions: [{ id: fn.id, type: fn.type, content }],
    };
}

test('계산 전용 값 함수는 화면 갱신용 객체나 함수를 만들지 않는다', async () => {
    const [frame, project] = await Promise.all([frameOwner(), exampleProject()]);
    const original = structuredClone(project);
    assert.equal(frame.addDrawers(project), project);
    assert.deepEqual(project, original);
});

test('대기 전용 명령은 장면에 갱신 코드를 추가하지 않고 위치 변경은 반영한다', async () => {
    const [frame, project] = await Promise.all([frameOwner(), exampleProject()]);
    const fn = project.functions[0];
    fn.type = 'normal';
    const definition = JSON.parse(fn.content);
    const header = definition[0][0];
    header.type = 'function_create';
    header.params = [header.params[0], null];
    const arg = header.params[0].params[0];
    header.statements = [[{ type: 'wait_second', params: [arg, null] }]];
    fn.content = JSON.stringify(definition);
    for (const obj of project.objects) {
        const [start, movement] = JSON.parse(obj.script)[0];
        obj.script = JSON.stringify([[start, movement.params[0]]]);
    }
    assert.equal(frame.addDrawers(project), project);
    header.statements[0].push({ type: 'move_x', params: [{ type: 'number', params: ['1'] }, null] });
    fn.content = JSON.stringify(definition);
    assert.equal(frame.addDrawers(project).objects.filter(frame.isDrawer).length, 2);
});

test('갱신 동작은 필요한 장면에만 남기고 다른 장면에서 편집한 값은 보존한다', async () => {
    const [frame, project] = await Promise.all([frameOwner(), exampleProject()]);
    const fn = project.functions[0];
    const body = JSON.parse(fn.content);
    body[0][0].statements[0].push({ type: 'locate_y', params: [{ type: 'number', params: ['2'] }, null] });
    fn.content = JSON.stringify(body);
    const active = frame.addDrawers(project);
    const boxes = active.objects.filter(frame.isDrawer);
    assert.equal(boxes.length, 2);
    for (const { id } of project.scenes) {
        const original = project.objects.filter(item => item.scene === id);
        const saved = active.objects.filter(item => item.scene === id);
        assert.equal(saved[0], original[0]);
        assert.ok(frame.isDrawer(saved[1]));
        assert.deepEqual(Array.from(saved).filter(item => !frame.isDrawer(item)), original);
    }
    assert.equal(active.functions.length, 2);
    const old = { ...active, objects: [...boxes, ...project.objects] };
    const migrated = frame.reprojectDrawers(old);
    assert.deepEqual(Array.from(migrated.objects, o => o.id), Array.from(active.objects, o => o.id));
    assert.equal(frame.reprojectDrawers(migrated), migrated);
    const services = ['0000', '0001'].map(suffix => ({
        id: 'ers0o' + 'a'.repeat(24) + suffix, scene: 'first', script: project.objects[0].script,
    }));
    const users = [project.objects[0], { ...project.objects[0], id: 'back' }];
    const tail = { ...active, objects: [...users, ...services, boxes[0]] };
    const ordered = frame.reprojectDrawers(tail);
    assert.deepEqual(Array.from(ordered.objects), [...users, boxes[0], ...services]);
    assert.equal(frame.reprojectDrawers(ordered), ordered);
    assert.deepEqual(Array.from(frame.addDrawers(ordered).objects, o => o.id), Array.from(ordered.objects, o => o.id));
    boxes[0].script = boxes[0].script.replace('"1"', '"9"');
    const saved = frame.addDrawers(active);
    assert.ok(saved.objects.includes(boxes[0]));
    assert.equal(saved.objects.filter(frame.isDrawer).length, 1);
    assert.equal(saved.objects.find(frame.isDrawer).scene, 'second');
    assert.equal(saved.functions.length, 2);
    const single = structuredClone(project);
    single.objects[0].script = '[]';
    const reduced = frame.addDrawers(single);
    assert.equal(reduced.objects.filter(frame.isDrawer).length, 1);
    assert.equal(reduced.objects.find(frame.isDrawer).scene, 'second');
    assert.deepEqual(structuredClone(frame.strip(reduced)), single);
});

test('저장한 함수마다 지역 변수 블록의 ID가 다르고 불러올 때 원래 ID로 돌아온다', async () => {
    const schema = {
        id: null, x: 0, y: 0, type: null, params: [], statements: [], movable: null, deletable: 1,
        emphasized: false, readOnly: null, copyable: true, assemble: true, extensions: [],
    };
    const functions = Array.from({ length: 40 }, (_, index) => {
        const id = 'f' + index.toString(36).padStart(3, '0');
        const blocks = Array.from({ length: 4 }, (_, n) => ({
            ...schema, id: id + '_local_'.repeat(6) + n, type: 'get_func_variable', params: [id + '_0', null],
        }));
        return { id, type: 'normal', content: JSON.stringify([blocks]) };
    });
    const project = { objects: [], variables: [], functions, messages: [] };
    let loaded;
    const Entry = {
        exportProject: () => structuredClone(project),
        loadProject: value => { loaded = value; return true; },
        clearProject: () => true,
        container: { getAllObjects: () => [{ script: { getThreads: () => [{ getFirstBlock: () => ({ schema }) }] } }] },
    };
    const context = { Entry, JSON, localStorage: { getItem: () => null } };
    runInNewContext((await read('foundation/artifact-compiler.js')).toString(), context);
    assert.ok(context[Symbol.for('entryroot.artifact-compiler/1')].ensureInstalled());
    const ids = value => value.functions.flatMap(f => JSON.parse(f.content)[0].map(b => b.id));
    const saved = Entry.exportProject();
    const compact = ids(saved);
    assert.equal(compact.length, 160);
    assert.equal(new Set(compact).size, compact.length);
    assert.ok(compact.every(id => id.startsWith('~')));
    assert.ok(JSON.stringify(saved).length < JSON.stringify(project).length);
    Entry.loadProject(saved);
    assert.deepEqual(ids(loaded), ids(project));
});

test('라이트 모드의 편집기 모듈은 초기화 뒤 요청 처리 함수만 공개한다', async () => {
    const manifest = JSON.parse(await read('manifest.json'));
    const paths = manifest.content_scripts.filter(row => row.world === 'MAIN').flatMap(row => row.js)
        .concat(modeScripts('lite').main)
        .filter(file => file.startsWith('foundations/block-data/editor/'));
    const page = { setTimeout, clearTimeout, TextEncoder, URL };
    const scripts = await Promise.all(paths.map(read));
    for (const source of scripts) runInNewContext(source.toString(), page);
    const editor = page[Symbol.for('entryroot.block-data.editor/1')];
    assert.ok(Object.isFrozen(editor));
    assert.deepEqual(Object.keys(editor).sort(), ['contract', 'receive']);
    assert.equal((await editor.receive({ kind: 'PREPARE_EMPTY_PRESENTATION' })).active, false);
    const reply = await editor.receive({ kind: 'PRESENT_JSON', cacheKey: '0'.repeat(64), payload: '{' });
    assert.equal(reply.code, 'ENTRY_REQUEST_INVALID');
});

for (const name of ['block-runtime', 'block-authoring']) {
    test(name + ' 설정 변경 시 최신 승인만 적용하고 유휴 조회를 종료한다', async () => {
        await verifyHost(read, name);
    });
}

test('불러온 장면의 사용자 선택을 보존하고 늦게 도착한 이전 요청을 버린다', async () => {
    await verifySelection(read);
});

test('다른 작품을 연 다음에는 이전 복구 작업이 편집 내용과 이력을 바꾸지 않는다', async () => {
    await verifyLoadIsolation(read);
});
