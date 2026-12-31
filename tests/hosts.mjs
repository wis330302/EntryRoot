import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { createContext, runInContext } from 'node:vm';

const settle = () => new Promise(resolve => setImmediate(resolve));

export async function verifyManagerLauncher(read, mode = 'normal') {
    const source = await read('entry/host.js');
    const nodes = new Map(), ports = [], timers = new Map(), progress = [];
    const id = 'entryroot-plugin-manager-button';
    const attach = node => {
        nodes.set(node.id, node);
        node.isConnected = true;
        return node;
    };
    class Element {
        constructor(tag) {
            this.tagName = tag.toUpperCase();
            this.events = new Map();
            this.dataset = {};
            this.style = {};
        }
        setAttribute(key, value) { this[key] = value; }
        removeAttribute(key) { delete this[key]; }
        addEventListener(type, fn) { this.events.set(type, fn); }
        insertAdjacentElement(where, node) {
            assert.equal(where, 'afterend');
            node.parentElement = this.parentElement;
            node.previousElementSibling = this;
            attach(node);
        }
        appendChild(node) { return attach(node); }
        append() {}
        remove() { nodes.delete(this.id); this.isConnected = false; }
        focus() { document.activeElement = this; }
    }
    const input = new Element('input');
    input.parentElement = new Element('div');
    const documentListeners = new Map();
    const document = {
        body: { inert: false, querySelectorAll: () => [] },
        head: new Element('head'), documentElement: new Element('html'),
        getElementById: key => nodes.get(key), createElement: tag => new Element(tag),
        querySelector: selector => selector.startsWith('#common_srch') ? input : null,
        querySelectorAll: () => [],
        addEventListener(type, fn) { documentListeners.set(type, fn); },
    };
    let redraw;
    const runtime = {
        id: 'local', getURL: name => 'https://extension.test/' + name,
        onMessage: { addListener() {} },
        connect({ name }) {
            if (name === 'entryroot.start') {
                return {
                    onMessage: { addListener(fn) { queueMicrotask(() => fn({ mode })); } },
                    onDisconnect: { addListener() {} }, disconnect() {},
                };
            }
            assert.equal(name, mode === 'lite' ? 'entryroot.lite-host' : 'entryroot.host');
            const port = {
                sent: [], postMessage: data => port.sent.push(data),
                onMessage: { addListener(fn) { port.receive = fn; } },
                onDisconnect: { addListener(fn) { port.close = fn; } },
            };
            ports.push(port);
            return port;
        },
    };
    const progressEvents = new Map();
    class ModalProgress {
        constructor({ props }) {
            this.container = new Element('div');
            this.container.id = 'progress';
            const title = { textContent: props.title, style: {} };
            this.container.querySelector = selector => selector.includes('title') ? title : this.container;
        }
        remove() { this.container.remove(); }
    }
    const progressWindow = { addEventListener(type, fn) { progressEvents.set(type, fn); } };
    runInContext((await read('entry/progress-main.js')).toString(),
        createContext({ document, Element, window: progressWindow, EntryTool: { ModalProgress } }));
    const title = () => nodes.get('progress')?.querySelector('title').textContent;
    const context = createContext({
        document, chrome: { runtime }, Element, URL, Event,
        window: { addEventListener() {}, dispatchEvent(e) {
            progress.push(e.type);
            progressEvents.get(e.type)?.();
        } },
        requestAnimationFrame: fn => fn(),
        setTimeout(fn, ms) { timers.set(fn, ms); return fn; },
        clearTimeout(fn) { timers.delete(fn); },
        MutationObserver: class { constructor(fn) { redraw = () => fn([{ target: input }]); } observe() {} },
    });
    runInContext((await read('entry/start.js')).toString(), context);
    runInContext(source.toString(), context);
    await settle();
    const click = (trusted = true, target = nodes.get(id)) =>
        documentListeners.get('click')({ isTrusted: trusted, currentTarget: document, target });
    const actions = () => ports.flatMap(p => p.sent.map(m => m.type));
    const replace = (frame = true) => {
        const old = nodes.get(id);
        old.remove();
        const copy = new Element('button');
        copy.id = id;
        copy.disabled = old.disabled;
        input.insertAdjacentElement('afterend', copy);
        if (frame) redraw();
    };
    await click(false);
    const duplicate = new Element('button');
    duplicate.id = id;
    duplicate.parentElement = input.parentElement;
    await click(true, duplicate);
    assert.deepEqual(actions(), ['HOST_CODE_READY']);
    ports[0].close();
    const opening = click();
    await settle();
    assert.deepEqual(actions(), ['HOST_CODE_READY', 'HOST_OPEN'], '관리 창을 열 때 작품을 다시 표시하지 않습니다.');
    assert.ok(nodes.get(id).disabled);
    const [show, delay] = [...timers].sort((a, b) => a[1] - b[1])[0];
    assert.ok(delay <= 250, '응답이 지연될 때 진행 표시가 떠야 합니다.');
    timers.delete(show);
    show();
    assert.deepEqual(progress, ['entryroot/manager-progress-show']);
    assert.match(title(), /관리 창/);
    progressEvents.get('entryroot/plugin-progress-show')();
    assert.match(title(), /적용/);
    progressEvents.get('entryroot/plugin-progress-hide')();
    assert.match(title(), /관리 창/);
    replace();
    await click();
    assert.equal(actions().length, 2, '연속 클릭은 같은 열기 요청을 공유합니다.');
    const first = ports.at(-1);
    first.close();
    await settle();
    assert.deepEqual(actions().slice(1), ['HOST_OPEN', 'HOST_OPEN'], '연결이 끊긴 열기 요청만 한 번 다시 보냅니다.');
    assert.equal(timers.size, 1);
    const [expire, limit] = [...timers][0];
    assert.ok(limit > 0 && limit <= 10000);
    progressEvents.get('entryroot/plugin-progress-show')();
    timers.delete(expire);
    expire();
    await opening;
    assert.equal(nodes.get(id).disabled, false);
    assert.ok(nodes.has('entryroot-plugin-manager-error'));
    assert.equal(runInContext('pending.size', context), 0);
    assert.equal(actions().length, 3);
    assert.deepEqual(progress, ['entryroot/manager-progress-show', 'entryroot/manager-progress-hide']);
    assert.match(title(), /적용/);
    progressEvents.get('entryroot/plugin-progress-hide')();
    assert.equal(title(), undefined);
    runInContext('closeHostError()', context);
    assert.equal(document.body.inert, false);
    replace(false);
    const again = click();
    await settle();
    const last = ports.at(-1);
    assert.equal(actions().length, 4, '버튼을 교체한 뒤 첫 화면 갱신 전의 클릭도 처리합니다.');
    redraw();
    const respond = (msg, code) => last.receive({ requestId: msg.requestId, ok: false, code });
    respond(last.sent.at(-2), 'OLD_RESPONSE');
    await settle();
    assert.ok(nodes.get(id).disabled);
    respond(last.sent.at(-1), 'AUTH_UNTRUSTED_SOURCE');
    await again;
    assert.equal(actions().length, 4);
    assert.equal(nodes.get(id).disabled, false);
    assert.equal(timers.size, 0);
    assert.equal(progress.length, 2);
    return { name: 'manager-launcher', mode, cases: 12 };
}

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
                hiddenObject: (_, o) => o === internal,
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
        if (kind === 'reinstall') {
            assert.equal(await compiler.reinstallLoaded({}, finish), false);
            assert.equal(compiler.facts().reinstall[0], 'AVAILABLE');
            assert.deepEqual([visible, cleared, finished], ['old', 0, 0]);
        }
        const result = verbatim ? compiler.loadVerbatim(doc('pending'))
            : kind === 'reproject' ? compiler.reconcileLoaded() : compiler.reinstallLoaded({ approved: () => true }, finish);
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
