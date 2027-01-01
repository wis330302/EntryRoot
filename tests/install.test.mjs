// 브라우저 포트와 저장소를 모사하고 빌드한 워커에 검토 요청을 보낸다.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test, { after } from 'node:test';
import { checkFiles } from '../scripts/check-files.mjs';

const base = new URL('../dist/', import.meta.url);
test('데이터 검토 결과는 파일과 검사 기준이 같을 때만 재사용한다', async () => {
    const { createDataAdmissions } = await import(new URL('foundation/data-admissions.mjs', base));
    let catalog = 'first', calls = 0;
    const cache = createDataAdmissions({
        canReuse: result => result.kind === 'data',
        trustDigest: async () => catalog,
        admit: async bytes => {
            calls++;
            if (bytes[1] === 99) throw Error('invalid');
            return Object.freeze({ state: 'ADMITTED_FOR_REVIEW', kind: bytes[1] === 77 ? 'code' : 'data',
                sourceDigest: String(bytes[0]), catalogDigest: catalog, calls });
        },
    });
    const source = (n, flag = 0) => ({ bytes: Uint8Array.of(n, flag), sourceDigest: String(n) });
    const file = source(1);
    const first = await cache.read(file);
    assert.equal(await cache.read(source(1)), first);
    file.bytes[1] = 99;
    await assert.rejects(cache.read(file), /invalid/);
    await assert.rejects(cache.read(file), /invalid/);
    assert.equal(calls, 3);
    const next = await cache.read(source(1));
    assert.notEqual(next, first);
    const checked = await cache.read(source(1), true);
    assert.notEqual(checked, next);
    catalog = 'second';
    const current = await cache.read(source(1));
    assert.notEqual(current, checked);
    assert.equal(current.catalogDigest, catalog);
    cache.forget('1');
    assert.notEqual(await cache.read(source(1)), current);
    assert.notEqual(await cache.read(source(2, 77)), await cache.read(source(2, 77)));
    const old = await cache.read(source(3));
    for (let i = 4; i <= 19; i++) await cache.read(source(i));
    assert.notEqual(await cache.read(source(3)), old);
    const large = { bytes: new Uint8Array(8 * 1024 * 1024 + 1), sourceDigest: '0' };
    assert.notEqual(await cache.read(large), await cache.read(large));
    const mutable = source(20);
    const pending = cache.read(mutable);
    mutable.bytes[1] = 99;
    const prior = await pending;
    assert.equal(await cache.read(source(20)), prior);
    await assert.rejects(cache.read(mutable), /invalid/);
});
const read = (file) => readFileSync(new URL(file, base));
const manifest = JSON.parse(read('manifest.json'));
assert.ok(!manifest.options_ui && !manifest.options_page);
assert.match(read('entry/index.html').toString(), /accept="\.erp"/);
assert.ok(!read('entry/index.html').toString().includes('accept=".js'));
const pagePlugin = {
    format: 'entryroot.code-plugin', formatVersion: '1',
    package: {id: 'org.example.page-tab', name: '편집기 탭 표시', version: '1.0.0'},
    code: "document.title = '[편집] ' + document.title;",
};
const sample = Buffer.from(JSON.stringify(pagePlugin));
const data = readFileSync(new URL('../examples/double.erp', import.meta.url));
const document = JSON.parse(sample);
const coordinate = document.package.id + '@' + document.package.version;

let projectDigest = '1'.repeat(64);
const db = new Map();
const selections = new Map();
globalThis.IDBKeyRange = { bound: (lower, upper) => ({ lower, upper }) };
function complete(result, transaction) {
    const request = { result };
    queueMicrotask(() => {
        request.onsuccess?.();
        if (transaction) queueMicrotask(() => transaction.oncomplete?.());
    });
    return request;
}
globalThis.indexedDB = {
    open: () =>
        complete({
            transaction(name) {
                const table = name === 'packages' ? db : name === 'surface-selections' ? selections : new Map();
                const tx = {
                    objectStore: () => ({
                        getAll: (range) =>
                            complete(
                                [...table.values()].filter(
                                    (row) =>
                                        !range ||
                                        (row.coordinate >= range.lower && row.coordinate <= range.upper),
                                ),
                            ),
                        get: (k) => complete(table.get(k), tx),
                        put(r) {
                            table.set(name === 'surface-selections' ? r.slot : r.coordinate, structuredClone(r));
                            if (name !== 'packages') queueMicrotask(() => tx.oncomplete?.());
                        },
                        delete: (k) => table.delete(k),
                    }),
                    abort: () => tx.onabort?.(),
                };
                return tx;
            },
        }),
};
test('다른 탭이 선택한 값이 있으면 일괄 적용으로 나머지 항목도 덮지 않는다', async () => {
    const { fillSurfaceSelectionRecords, writeSurfaceSelectionRecord, listSurfaceSelectionRecords } =
        await import(new URL('foundation/package-store.mjs', base));
    const choice = name => ({
        slot: 'entryroot.block.option.' + name, native: false, coordinate: 'dev.example.a@1.0.0',
        contributionId: name, sourceDigest: '2'.repeat(64),
    });
    const rows = [choice('locate_x'), choice('locate_y')];
    await assert.rejects(fillSurfaceSelectionRecords([rows[0], rows[0]], []), /INVALID/);
    await assert.rejects(fillSurfaceSelectionRecords([{ ...rows[0], slot: 'other' }], []), /INVALID/);
    const other = { ...rows[1], coordinate: 'dev.example.b@1.0.0', sourceDigest: '3'.repeat(64) };
    await writeSurfaceSelectionRecord(other);
    await assert.rejects(fillSurfaceSelectionRecords(rows, []), /STALE/);
    assert.deepEqual(await listSurfaceSelectionRecords(), [other]);
    selections.clear();
    await fillSurfaceSelectionRecords(rows, []);
    assert.deepEqual(await listSurfaceSelectionRecords(), rows);
    selections.clear();
});
const root = new URL('chrome-extension://' + 'a'.repeat(32) + '/');
const tab = { id: 7, windowId: 2, url: 'https://playentry.org/ws/new' };
let bind,
    current,
    available = false,
    denied = false;
const notices = [];
const calls = [],
    requests = [];
const noop = { addListener() {} };
const api = {
    async getScripts() {
        if (denied) throw Error('disabled');
        return [];
    },
    async execute(spec) {
        calls.push(spec);
    },
};
globalThis.chrome = {
    runtime: {
        id: 'local',
        getManifest: () => manifest,
        getURL: (p) => new URL(p, root).href,
        getPlatformInfo: async () => ({}),
        getContexts: async () => [current],
        onConnect: {
            addListener(fn) {
                bind = fn;
            },
        },
    },
    tabs: {
        get: async () => tab, onRemoved: noop,
        sendMessage: async (id, data, target) => notices.push({ id, data, target }),
    },
    get userScripts() {
        return available ? api : undefined;
    },
    scripting: {
        async executeScript({ args: [request], target }) {
            requests.push(request.kind);
            const result = {
                status: 'READY',
                functionIds: [],
                targetLabel: '예제',
                projectDigest,
                entryContractFingerprint: '2'.repeat(64),
            };
            return [{ frameId: 0, documentId: target.documentIds[0], result }];
        },
    },
};
globalThis.fetch = async (url) => {
    const asset = new URL(url);
    assert.equal(asset.hostname, root.hostname);
    return new Response(read(asset.pathname.slice(1)));
};
test('업데이트 때 이전 버전의 워커 경로를 재사용하면 빌드를 거부한다', () => {
    const outdated = { ...manifest, version: manifest.version + '.1' };
    assert.throws(() => checkFiles(new Map(), outdated, {}), /WORKER_VERSION/);
});
assert.equal(manifest.background.service_worker, `foundation/worker-${manifest.version}.mjs`);
assert.equal(read(manifest.background.service_worker).toString().trim(), "import './bootstrap.js';");
await import(new URL(manifest.background.service_worker, base));
const panels = [];
after(() => panels.forEach((close) => close()));
function connect(name, url, frameId, documentId, senderTab = tab) {
    const origin = new URL(url).origin;
    let receive,
        reply,
        invalid = false;
    bind({
        name,
        sender: { id: 'local', tab: senderTab, url, origin, frameId, documentId },
        onDisconnect: { addListener: (fn) => panels.push(fn) },
        disconnect() {
            invalid = true;
        },
        onMessage: {
            addListener(f) {
                receive = f;
            },
        },
        postMessage(msg) {
            if (msg.requestId) reply(msg);
        },
    });
    if (invalid) return null;
    if (frameId)
        current = {
            documentUrl: url,
            contextType: 'TAB',
            contextId: 'ctx',
            documentId,
            documentOrigin: origin,
            tabId: tab.id,
            frameId,
        };
    return (type, payload = {}) =>
        new Promise((resolve) => {
            reply = resolve;
            receive({ type, payload, requestId: crypto.randomUUID() });
        });
}

const visit = (id) => connect('entryroot.host', tab.url, 0, id);
async function enter(id) {
    const client = visit(id);
    for (let i = 0; i < 2; i++) assert.ok((await client('HOST_CODE_READY')).ok);
}
await test('ERP를 검토하고 승인한 후에만 해당 편집기에서 실행한다', async () => {
    assert.equal(connect('entryroot.host', 'https://playentry.org/project/a', 0, 'outside'), null);
    assert.equal(connect('entryroot.host', tab.url, 1, 'sub'), null);
    const host = visit('editor');
    const open = async () => {
        const { indexUrl, surfaceNonce } = (await host('HOST_OPEN')).result;
        const index = connect('entryroot.embedded', indexUrl, 1, crypto.randomUUID());
        const initial = await index('INDEX_HELLO', { surfaceNonce });
        assert.equal(initial.ok, true, initial.code);
        return { index, items: initial.result.items };
    };
    const upload = (index, bytes, name = 'sample.erp') =>
        index('IMPORT_FILE', {
            name,
            size: bytes.length,
            base64: bytes.toString('base64'),
        });
    const command = async (index, selected) => {
        const ticket = await index('OPEN_REVIEW', { candidateId: selected.candidateId });
        assert.equal(ticket.ok, true, ticket.code);
        const review = connect('entryroot.embedded', ticket.result.reviewUrl, 1, crypto.randomUUID());
        const hello = await review('REVIEW_HELLO');
        assert.ok(hello.ok, hello.code);
        return { review, info: hello.result };
    };

    const first = await open();
    assert.deepEqual(first.items, []);
    const { index } = await open();
    assert.equal((await index('HOST_CODE_READY')).ok, false);
    assert.equal((await index('CONFIRM_REVIEW')).ok, false);
    assert.equal((await upload(index, sample, 'raw.js')).ok, false);
    for (const bad of [
        document.code,
        JSON.stringify({ ...document, code: '' }),
        JSON.stringify({ ...document, code: false }),
        JSON.stringify({ ...document, url: 'ignored' }),
        JSON.stringify({ ...document, formatVersion: '2' }),
        JSON.stringify({ ...document, package: { ...document.package, id: 'invalid' } }),
        JSON.stringify({ ...JSON.parse(data), code: document.code }),
        sample.toString().replace('"code":', '"code":"dup","code":'),
    ])
        assert.equal((await upload(index, Buffer.from(bad))).ok, false);
    const old = await upload(index, data);
    assert.ok(old.ok, old.code);
    assert.equal(old.result.items[0].code, undefined);
    const loaded = await upload(index, sample);
    assert.ok(loaded.ok, loaded.code);
    assert.equal(loaded.result.items.length, 2);
    const selected = loaded.result.items.find((i) => i.coordinate === coordinate);
    assert.ok(selected.reviewable && !selected.code.available);
    assert.ok(!JSON.stringify(loaded).includes(document.code));
    assert.equal(
        (await upload(index, Buffer.from(JSON.stringify({ ...document, code: 'void 2;' })))).code,
        'ERP_PACKAGE_COORDINATE_COLLISION',
    );
    const { review, info } = await command(index, selected);
    assert.equal(info.kind, 'user-script');
    assert.equal(info.code, document.code);
    assert.equal(info.operation, 'APPROVE_USER_SCRIPT');
    assert.equal(db.size, 0);
    assert.equal(calls.length, 0);
    assert.equal((await review('CONFIRM_REVIEW')).ok, false);
    assert.equal(db.size, 0);
    const renewed = await open();
    const offered = await upload(renewed.index, sample);
    const grant = await command(renewed.index, offered.result.items.find(i => i.coordinate === coordinate));
    assert.equal((await grant.review('CONFIRM_REVIEW', {allowPage: grant.info.reviewDigest})).result.codeAvailable, false);
    assert.equal((await review('CONFIRM_REVIEW')).ok, false);
    assert.equal(calls.length, 0);
    assert.equal(db.size, 1);
    await enter('disabled');
    assert.equal(calls.length, 0);
    available = true;
    await enter('enabled');
    assert.deepEqual(calls, [
        { target: { tabId: 7, documentIds: ['enabled'] }, world: 'MAIN', js: [{ code: document.code }] },
    ]);
    denied = true;
    await enter('revoked');
    assert.equal(calls.length, 1);
    const toggle = async (enabled) => {
        const stage = await open();
        const candidateId = stage.items.find((i) => i.coordinate === coordinate).candidateId;
        const result = await stage.index('TOGGLE_CODE', { candidateId, enabled });
        assert.equal(result.result.items.find((i) => i.coordinate === coordinate).code.enabled, enabled);
        assert.ok(!(await stage.index('TOGGLE_CODE', { candidateId, enabled: !enabled })).ok);
    };
    await toggle(false);
    denied = false;
    await enter('off');
    assert.equal(calls.length, 1);
    await toggle(true);
    await enter('on');
    assert.equal(calls.length, 2);
    const nextDoc = { ...document, package: { ...document.package, version: '1.1.0' }, code: 'void 7;' };
    const nextCoord = nextDoc.package.id + '@1.1.0';
    const upgrade = await open();
    const updates = await upload(upgrade.index, Buffer.from(JSON.stringify(nextDoc)));
    const nextReview = await command(
        upgrade.index,
        updates.result.items.find((i) => i.coordinate === nextCoord),
    );
    assert.equal(db.get(coordinate).codeEnabled, true);
    assert.ok((await nextReview.review('CONFIRM_REVIEW', {allowPage: nextReview.info.reviewDigest})).ok);
    assert.equal(db.get(coordinate).codeEnabled, false, '새 버전을 켜면 같은 ID의 이전 버전이 꺼져야 한다');
    assert.equal(db.get(nextCoord).codeEnabled, true);
    await enter('updated');
    assert.equal(calls.length, 3);
    assert.equal(calls.at(-1).js[0].code, nextDoc.code);
    await toggle(true);
    assert.equal(db.get(nextCoord).codeEnabled, false);
    assert.ok((await (await open()).index('REMOVE_PACKAGE', { coordinate: nextCoord })).ok);
    const oldGrant = db.get(coordinate).codeGrant;
    delete db.get(coordinate).codeGrant;
    await enter('unreviewed');
    assert.equal(calls.length, 3);
    const formerlyEnabled = await open();
    assert.equal(formerlyEnabled.items.find(item => item.coordinate === coordinate).code.needsReview, true);
    assert.equal(formerlyEnabled.items.find(item => item.coordinate === coordinate).code.enabled, false);
    const v1again = await command(formerlyEnabled.index, formerlyEnabled.items.find(item => item.coordinate === coordinate));
    assert.equal((await v1again.review('CONFIRM_REVIEW', { allowPage: v1again.info.reviewDigest })).result.codeEnabled, true);
    assert.equal(db.get(coordinate).codeGrant, oldGrant);
    db.get(coordinate).codeGrant = 'b'.repeat(64);
    db.get(coordinate).codeEnabled = false;
    const formerlyDisabled = await open();
    const keptOff = await command(formerlyDisabled.index, formerlyDisabled.items.find(item => item.coordinate === coordinate));
    assert.equal((await keptOff.review('CONFIRM_REVIEW', { allowPage: keptOff.info.reviewDigest })).result.codeEnabled, false);
    await enter('kept-off');
    assert.equal(calls.length, 3);
    await toggle(true);
    const saved = structuredClone(db.get(coordinate));
    db.get(coordinate).sourceDigest = '0'.repeat(64);
    await enter('tampered');
    assert.equal(calls.length, 3);
    db.set(coordinate, saved);
    assert.ok((await (await open()).index('REMOVE_PACKAGE', { coordinate })).ok);
    await enter('removed');
    assert.equal(calls.length, 3);
    assert.ok(requests.includes('SNAPSHOT'));
    const isolated = {
        format: 'entryroot.code-plugin', formatVersion: '2',
        package: { id: 'org.example.isolated', name: '요약', version: '2.0.0' },
        capabilities: ['project.summary', 'editor.tab'],
        code: "EntryRoot.setTabPrefix(String(EntryRoot.summary.objects));",
    };
    const coordinate2 = isolated.package.id + '@' + isolated.package.version;
    const staging = await open();
    for (const capabilities of [['page'], ['editor.tab', 'editor.tab'], null]) {
        assert.equal((await upload(staging.index, Buffer.from(JSON.stringify({ ...isolated, capabilities })))).ok, false);
    }
    const chooseIsolated = async () => {
        const stage = await open();
        const selected = await upload(stage.index, Buffer.from(JSON.stringify(isolated)));
        return command(stage.index, selected.result.items.find(item => item.coordinate === coordinate2));
    };
    const stale = await chooseIsolated();
    projectDigest = '3'.repeat(64);
    assert.equal((await stale.review('CONFIRM_REVIEW')).code, 'AUTH_PROJECT_CHANGED');
    assert.equal(db.size, 0);
    const approve = await chooseIsolated();
    assert.equal(approve.info.kind, 'isolated-code');
    assert.ok((await approve.review('CONFIRM_REVIEW')).ok);
    assert.equal(db.get(coordinate2).codeEnabled, true);
    const { createCodeSession, invalidateCode } = await import(new URL('foundation/code-plugins.mjs', base));
    const summary = { objects: 1, scenes: 1, variables: 0, lists: 0, messages: 0, functions: 0 };
    const pause = () => new Promise(resolve => setImmediate(resolve));
    const delivered = [];
    const session = (read = async () => null) => createCodeSession(
        { tabId: 7, documentId: 'probe' }, job => delivered.push(job), read,
    );
    const before = session();
    before.observe({ ...summary, privateField: 'hidden' });
    await before.start();
    await before.start();
    assert.equal(delivered.length, 1);
    assert.deepEqual(delivered[0].summary, summary);
    const job = delivered.pop();
    assert.equal(await before.apply({ ...job, grant: 'abc' }), false);
    assert.equal(await before.apply(job), true);
    assert.equal(await before.apply(job), false);
    before.close();
    const after = session();
    await after.start();
    after.observe({ objects: 2 });
    await pause();
    assert.equal(delivered.length, 0);
    after.observe(summary);
    for (let i = 0; i < 30 && !delivered.length; i++) await new Promise(resolve => setTimeout(resolve, 2));
    assert.equal(delivered.length, 1);
    const pending = delivered.pop();
    db.get(coordinate2).codeEnabled = false;
    assert.equal(await after.apply(pending), false);
    db.get(coordinate2).codeEnabled = true;
    after.close();
    let release;
    const waiting = session(() => new Promise(resolve => { release = resolve; }));
    await waiting.start();
    assert.equal(typeof release, 'function');
    await invalidateCode(isolated.package.id);
    release(summary);
    waiting.observe(summary);
    await new Promise(resolve => setTimeout(resolve, 15));
    assert.equal(delivered.length, 0);
    waiting.close();
    assert.ok((await (await open()).index('REMOVE_PACKAGE', { coordinate: coordinate2 })).ok);
    const peer = connect('entryroot.host', tab.url, 0, 'second-editor', { ...tab, id: 8 });
    assert.ok((await peer('HOST_CODE_READY')).ok);
    notices.length = 0;
    const ordinary = await open();
    const result = await upload(ordinary.index, data);
    const dataReview = await command(ordinary.index, result.result.items[0]);
    assert.equal(dataReview.info.kind, 'function-data');
    assert.ok((await dataReview.review('CONFIRM_REVIEW')).ok);
    assert.deepEqual(notices, [
        { id: 7, data: { kind: 'entryroot/editor-labels', labels: [] }, target: { documentId: 'editor' } },
        { id: 7, data: { kind: 'entryroot/surface-refresh' }, target: { documentId: 'editor' } },
        { id: 8, data: { kind: 'entryroot/block-refresh' }, target: { documentId: 'second-editor' } },
    ]);
    assert.equal((await open()).items[0].code, undefined);
    await enter('data-only');
    assert.equal(calls.length, 3);
    const stored = [...db.values()][0];
    const original = stored.bytes.slice(0);
    new Uint8Array(stored.bytes)[0] = 0;
    const broken = (await open()).items[0];
    assert.ok(broken.diagnosticCode);
    assert.equal(broken.reviewable, false);
    stored.bytes = original;
    assert.equal((await open()).items[0].diagnosticCode, '');
    assert.ok((await (await open()).index('REMOVE_PACKAGE', { coordinate: stored.coordinate })).ok);
    assert.equal((await open()).items.length, 0);
    const reindex = (await open()).index;
    const reinstall = await command(reindex, (await upload(reindex, data)).result.items[0]);
    assert.ok((await reinstall.review('CONFIRM_REVIEW')).ok);
    assert.deepEqual(Buffer.from(db.get(stored.coordinate).bytes), data);
});
