import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { createContext, runInContext } from 'node:vm';

const settle = () => new Promise(resolve => setImmediate(resolve));

export async function verifyHost(read, name) {
    const [router, host] = await Promise.all([
        read('foundation/host-action-router.js'), read('foundations/' + name + '/host.js'),
    ]);
    const origin = 'https://playentry.org';
    const ports = [], events = new Map(), listeners = [], messages = [], frames = [];
    const timers = new Map(), intervals = [];
    const listen = (type, fn) => events.set(type, [...(events.get(type) || []), fn]);
    const dispatch = (type, data) => events.get(type)?.forEach(fn => fn(data));
    const signal = (kind, id = 'local') => listeners.forEach(fn => fn({ kind }, { id }));
    const runtime = {
        id: 'local',
        getURL: path => 'chrome-extension://local/' + path,
        onMessage: { addListener: fn => listeners.push(fn) },
        connect() {
            const port = {
                onMessage: { addListener(fn) { port.receive = fn; } },
                onDisconnect: { addListener(fn) { port.close = fn; } },
                postMessage(data) { port.request = data; },
                disconnect() { port.disconnected = true; },
            };
            ports.push(port);
            return port;
        },
    };
    const sandbox = {
        chrome: { runtime }, crypto: { randomUUID }, TextEncoder, URL,
        setTimeout(fn, ms) { timers.set(fn, ms); return fn; },
        clearTimeout(handle) { timers.delete(handle); },
        setInterval(fn, ms) { intervals.push(ms); return fn; },
        clearInterval() {},
        addEventListener: listen, postMessage: data => messages.push(data),
        document: {
            visibilityState: 'visible', addEventListener: listen,
            documentElement: { dataset: {}, appendChild: frame => frames.push(frame) },
            createElement: () => ({
                setAttribute() {}, addEventListener(type, fn) { this[type] = fn; },
                remove() { this.removed = true; },
            }),
        },
    };
    sandbox.window = sandbox;
    const context = createContext(sandbox);
    runInContext(router.toString(), context);
    runInContext(host.toString(), context);
    const updates = () => messages.filter(m => m.kind.endsWith('.configure'));
    const answer = async digest => {
        const port = ports.at(-1);
        assert.ok(!port.disconnected);
        const active = digest ? [{ coordinate: 'org.example.tool@1.0.0', sourceDigest: digest,
            bindings: [{ functionId: 'sample' }], program: { digest } }] : [];
        port.receive({ requestId: port.request.requestId, ok: true,
            result: { schema: 'entryroot.' + name + '/1', active } });
        await settle();
    };
    await settle();
    assert.equal(ports.length, 1);
    signal('entryroot/surface-refresh', 'unknown');
    signal('unknown');
    await answer(null);
    assert.equal(ports.length, 1);
    assert.equal(timers.size, 0);
    assert.deepEqual(intervals, []);
    assert.equal(updates().length, 1);
    const refresh = () => signal('entryroot/surface-refresh');
    refresh();
    await settle();
    refresh();
    signal('entryroot/block-refresh');
    refresh();
    assert.equal(ports.length, 2);
    await answer('discard');
    assert.equal(frames.length, 0);
    assert.equal(ports.length, 3);
    await answer('first');
    assert.equal(frames.length, 1);
    const before = updates().length;
    signal('entryroot/block-refresh');
    await settle();
    await answer('first');
    assert.equal(frames.length, 1);
    assert.equal(updates().length, before);

    if (name === 'block-runtime') {
        dispatch('message', { source: runInContext('window', context), origin,
            data: { kind: 'entryroot.block-runtime.invoke', channel: messages[0].channel,
                callId: 'old-call', functionId: 'sample', source: 'data:image/png;base64,AA==',
                values: [], width: 1, height: 1 } });
        await settle();
        assert.equal(timers.size, 1);
    }
    refresh();
    await settle();
    await answer('replacement');
    assert.equal(frames.length, 2);
    assert.ok(frames[0].removed);
    assert.equal(timers.size, 0);
    if (name === 'block-runtime') {
        assert.deepEqual(messages.filter(m => m.callId === 'old-call').map(m => m.image), [undefined]);
    }
    frames[0].load();
    dispatch('pageshow', { persisted: true });
    await settle();
    await answer(null);
    assert.ok(frames[1].removed);
    refresh();
    await settle();
    ports.at(-1).close();
    await settle();
    assert.equal(timers.size, 1);
    refresh();
    await settle();
    await answer(null);
    assert.equal(timers.size, 0);
    assert.equal(frames.length, 2);
    return { name, queries: ports.length, changes: updates().length, pending: timers.size };
}

export async function verifySelection(read) {
    const files = await Promise.all(['foundation/artifact-compiler.js',
        'foundations/block-data/editor/palette-actions.js'].map(read));
    const internal = { id: 'frame' }, a = { id: 'a' }, b = { id: 'b' };
    let scene = [internal, a, b], pending;
    const queue = [];
    const settleLoad = () => { for (const callback of queue.splice(0)) callback(); };
    const selection = [];
    const Entry = {
        playground: { flushPlayground() { this.object = null; } },
        container: {
            getCurrentObjects: () => scene,
            getAllObjects: () => scene,
            selectObject(id) {
                selection.push(id);
                this.selectedObject = Entry.playground.object = scene.find(o => o.id === id);
            },
        },
        loadProject() {
            Entry.playground.object = Entry.container.selectedObject = internal;
            return pending;
        },
        exportProject: () => ({}),
    };
    const env = { Entry, setTimeout(fn) { queue.push(fn); }, clearTimeout() {}, structuredClone };
    env.window = env;
    let normalize;
    env[Symbol.for('entryroot.block-data.editor/1')] = {
        define(name, factory) {
            assert.equal(name, 'palette-actions');
            normalize = factory({
                modelId: o => o.id, pluginMenu: () => null, asElement: v => v,
                internalServiceObject: (_, o) => o === internal,
            }).normalizePresentedObjectSelection;
        },
    };
    const page = createContext(env);
    for (const source of files) runInContext(source.toString(), page);
    const compiler = page[Symbol.for('entryroot.artifact-compiler/1')];
    compiler.setAfterProjectLoad(normalize);
    const load = id => Entry.loadProject({ interface: { object: id }, objects: [] });
    load('b');
    settleLoad();
    assert.deepEqual(selection, ['b']);
    load('b');
    Entry.container.selectObject('a');
    settleLoad();
    assert.deepEqual(selection, ['b', 'a']);
    Entry.playground.object = internal;
    normalize('b');
    assert.equal(Entry.playground.object, a);
    let finish;
    pending = new Promise(resolve => { finish = resolve; });
    assert.equal(load('a'), pending);
    settleLoad();
    assert.equal(Entry.playground.object, internal);
    const delayed = pending;
    pending = undefined;
    load('b');
    finish();
    await delayed;
    settleLoad();
    assert.equal(Entry.playground.object, b);
    load('elsewhere');
    settleLoad();
    assert.equal(Entry.playground.object, a);
    scene = [internal];
    load('b');
    settleLoad();
    assert.equal(Entry.container.selectedObject, null);
    assert.equal(Entry.playground.object, null);
    assert.deepEqual(selection, ['b', 'a', 'a', 'b', 'a']);
    return { name: 'selection', cases: 6 };
}

export async function verifyLoadIsolation(read) {
    const code = await read('foundation/artifact-compiler.js');
    const cases = [];
    for (const kind of ['reproject', 'reinstall', 'binding', 'normal', 'rollback', 'verbatim', 'replaced']) {
        const doc = id => ({ id, objects: [], functions: [], variables: [] });
        let visible = 'old', cleared = 0, finished = 0, signal;
        const wait = new Promise((resolve, reject) => { signal = { resolve, reject }; });
        const history = { undoStack_: ['old'], redoStack_: ['old'] };
        const Entry = {
            stateManager: history,
            exportProject: () => doc(visible),
            clearProject() { cleared++; visible = null; },
            loadProject(p) {
                visible = p.id;
                history.undoStack_ = history.redoStack_ = [visible];
                if (p.id === 'pending' && !['normal', 'rollback', 'binding'].includes(kind)) return wait;
            },
        };
        const env = { Entry, setTimeout, clearTimeout, structuredClone };
        env.window = env;
        const page = createContext(env);
        runInContext(code.toString(), page);
        const compiler = page[Symbol.for('entryroot.artifact-compiler/1')];
        const project = p => p.id === 'old'
            ? { artifact: doc('pending'), changed: true } : { artifact: p, changed: false };
        assert.ok(compiler.register({ id: 'example.test/v1', transform: project, reproject: project,
            needsReinstall: () => true, reinstall: project }));
        const finish = () => { finished++; return kind === 'binding' ? wait : kind !== 'rollback'; };
        const verbatim = kind === 'verbatim' || kind === 'replaced';
        const result = verbatim ? compiler.loadVerbatim(doc('pending'))
            : kind === 'reproject' ? compiler.reconcileLoaded() : compiler.reinstallLoaded({}, finish);
        await settle();
        if (kind === 'normal' || kind === 'rollback') {
            assert.equal(await result, true);
        } else {
            if (kind === 'replaced') compiler.loadVerbatim(doc('new'));
            else if (!verbatim) Entry.loadProject(doc('new'));
            signal.reject(new Error('TEST_OLD_PROJECT_REJECTED'));
            if (verbatim) await assert.rejects(result, /TEST_OLD_PROJECT_REJECTED/);
            else await result;
        }
        cases.push([kind, visible, history.undoStack_[0], history.redoStack_[0], cleared, finished,
            compiler.facts().holdingVerbatim]);
    }
    assert.deepEqual(cases, [
        ['reproject', 'new', 'new', 'new', 1, 0, false],
        ['reinstall', 'new', 'new', 'new', 1, 0, false],
        ['binding', 'new', 'new', 'new', 1, 1, false],
        ['normal', 'pending', 'old', 'old', 1, 1, false],
        ['rollback', 'old', 'old', 'old', 2, 1, false],
        ['verbatim', 'pending', 'pending', 'pending', 0, 0, false],
        ['replaced', 'new', 'new', 'new', 0, 0, true],
    ]);
    return { name: 'load-isolation', cases: cases.length };
}
