import assert from 'node:assert/strict';
import test from 'node:test';
import { readFile } from 'node:fs/promises';

const dist = new URL('../dist/', import.meta.url);
const read = name => readFile(new URL(name, dist));

test('한 확장에서 공통 블록 도구와 일반 모드 전용 스크립트를 분리한다', async () => {
    const manifest = JSON.parse(await read('manifest.json'));
    assert.equal(manifest.name, 'EntryRoot');
    assert.equal(manifest.action?.default_popup, 'entry/mode.html');
    assert.deepEqual(manifest.host_permissions, ['https://playentry.org/*']);
    const common = manifest.content_scripts.flatMap(group => group.js);
    const { modeScripts, MAIN_WORLD_SCRIPTS } = await import('../dist/official/page-scripts.mjs');
    assert.ok(common.includes('entry/start.js') && common.includes('entry/host.js'));
    const lite = modeScripts('lite');
    assert.deepEqual(lite.isolated, []);
    assert.ok(lite.main.includes('foundations/block-data/editor/transport.js'));
    assert.ok(![...common, ...lite.main].some(name => name.startsWith('official/') ||
        (name.startsWith('foundations/') && !name.startsWith('foundations/block-data/'))));
    const { main, isolated } = modeScripts('normal');
    assert.ok(lite.main.includes('foundations/block-data/visible-frame.js'));
    assert.ok(lite.main.includes('foundations/block-data/saved-identity.js'));
    assert.ok(!main.some(file => /\/(run-model|saved-run)\.js$/.test(file)));
    for (const name of ['service-inline', 'call-profile', 'function-labels', 'state-list-order']) {
        const file = 'foundations/block-data/' + name + '.js';
        assert.ok(!common.includes(file) && !lite.main.includes(file) && main.includes(file), file);
    }
    assert.deepEqual(manifest.content_scripts[0].js.concat(main), MAIN_WORLD_SCRIPTS.map(row => row.path));
    assert.deepEqual(main.filter(file => lite.main.includes(file)), lite.main);
    assert.throws(() => modeScripts('unknown'), /EDITOR_MODE_INVALID/);
    assert.ok(main.includes('official/physics/displacement.js'));
    assert.ok(main.includes('official/time/portable-repeat.js'));
    const oldTime = ['control-forms', 'control-upgrade'].map(name => 'official/time/' + name + '.js');
    assert.ok(oldTime.every(file => main.includes(file) && !lite.main.includes(file)));
    assert.ok(main.indexOf('foundation/artifact-compiler.js') < main.indexOf(oldTime[0]));
    assert.ok(main.indexOf(oldTime[0]) < main.indexOf(oldTime[1]));
    const codecs = ['choice-bindings', 'stored-choices', 'repeat-compiler', 'flow-choice', 'value-choice']
        .map(name => 'foundations/block-data/' + name + '.js');
    assert.deepEqual(manifest.content_scripts[0].js.slice(-codecs.length), codecs);
    assert.ok(!lite.main.includes('official/time/portable-repeat.js'));
    assert.ok(isolated.includes('foundations/code/host.js'));
    const all = [...common, ...main, ...isolated];
    assert.equal(new Set(all).size, all.length);
    for (const file of all) assert.ok((await read(file)).length > 0);
    assert.ok((await read('entry/index.html')).includes('내 블록 만들기'));
    const { OFFICIAL_PACKAGES } = await import('../dist/official/packages.mjs');
    assert.ok(OFFICIAL_PACKAGES.length > 0);
});

test('직접 만든 명령과 값 블록 모음을 설치용 ERP로 읽을 수 있다', async () => {
    const { makeCollection } = await import('../dist/entry/collection.mjs');
    const { admitPackage, sha256Hex } = await import('../dist/foundation/admission.mjs');
    const { CATALOG, SUPPORTED_CATALOGS, describeCommit } = await import('../dist/foundation/catalog.mjs');
    const rows = [
        { name: '두 배', action: 'value', formula: 'x * 2' },
        { name: '옆으로', action: 'move_x', formula: '(x + 1) * -2' },
        { name: '평균', action: 'value', formula: '(x+y)/2' },
        { name: '한 칸', action: 'move_y', formula: '1' },
    ];
    const bytes = Buffer.from(await makeCollection('내도구', rows));
    const result = await admitPackage(bytes, {
        catalog: CATALOG, catalogs: SUPPORTED_CATALOGS,
        catalogDigest: await sha256Hex(await read('sdk/catalog.mjs')), describe: describeCommit,
    });
    const functions = result.document.functions;
    assert.deepEqual(functions.map(f => f.kind), ['value', 'normal', 'value', 'normal']);
    assert.deepEqual(functions.map(f => f.inputs.length), [1, 1, 2, 0]);
    assert.equal(functions[1].body[0].type, 'move_x');
    assert.equal(functions[1].body[0].args.VALUE.args.LEFTHAND.args.OPERATOR.value, 'PLUS');
    assert.equal(functions[2].result.args.OPERATOR.value, 'DIVIDE');
    assert.deepEqual(Buffer.from(await makeCollection('내도구', rows)), bytes);
    assert.notEqual(JSON.parse(await makeCollection('내도구', rows.slice(1))).package.id,
        result.document.package.id);
    for (const formula of ['', 'Math.random()', 'x;alert(1)', 'x)', 'x +', '(x', 'x y', '1.2.3', 'x'.repeat(600)]) {
        await assert.rejects(async () => makeCollection('내도구', [{ ...rows[0], formula }]));
    }
    for (const rowsBad of [[], [rows[0], rows[0]], [{ ...rows[0], action: 'unknown' }]]) {
        await assert.rejects(async () => makeCollection('내도구', rowsBad));
    }
    await assert.rejects(async () => makeCollection('한도를넘는이름', rows));
});
