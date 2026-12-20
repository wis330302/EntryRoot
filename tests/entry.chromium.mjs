// 새 익명 프로필 두 개에서 같은 작품을 편집하고 실행한다. 사이트나 계정 저장은 호출하지 않는다.
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

const workspace = 'https://playentry.org/ws/new?type=normal&mode=block&lang=ko';
const extension = path.resolve(process.argv[2] || 'dist');
const contexts = [];
const errors = [];
const marker = 'erWorkspaceCount';
const report = { runs: [], exports: [] };

async function open(enabled) {
    const context = await chromium.launchPersistentContext('', {
        headless: true,
        executablePath: chromium.executablePath(),
        viewport: { width: 1440, height: 1000 },
        ignoreDefaultArgs: enabled ? ['--disable-extensions'] : [],
        args: enabled ? ['--disable-extensions-except=' + extension, '--load-extension=' + extension]
            : ['--disable-extensions'],
    });
    contexts.push(context);
    report.chromium = context.browser().version();
    const page = context.pages()[0] || await context.newPage();
    page.on('pageerror', error => errors.push(error.message.slice(0, 160)));
    await page.goto(workspace, { waitUntil: 'domcontentloaded', timeout: 60000 });
    await page.waitForFunction(() => window.Entry?.exportProject && Entry.container?.getAllObjects?.().length
        && Entry.getMainWS?.()?.getBlockMenu?.(), null, { timeout: 60000 });
    const guide = page.locator('.tooltipGuide:visible').first();
    await page.addLocatorHandler(guide, () => guide.locator('.close').first().click());
    if (enabled) {
        await page.waitForFunction(() => {
            const menu = Entry.getMainWS().getBlockMenu();
            return menu.__entryRootFlowChoiceTargets?.size && [...menu.__entryRootPendingPackages.values()]
                .some(p => p.plan?.provides?.some(v => v.capability === 'entryroot.time.scale/v1'));
        });
        for (const label of ['시간', '카메라', '물리']) {
            await page.locator('.entryCategoryElementWorkspace').filter({ hasText: label }).first().waitFor();
        }
    }
    assert.equal(await page.evaluate(() => !!Entry.exportProject.__entryRootArtifactCompiler), enabled);
    return page;
}

async function checkManager(page) {
    const icons = await page.evaluate(() => {
        const found = {};
        for (const sheet of document.styleSheets) {
            let rules;
            try { rules = sheet.cssRules; } catch { continue; }
            for (const rule of rules) {
                for (const id of ['close', 'back']) {
                    if (!found[id] && rule.selectorText?.includes('imbtn_pop_' + id + '__'))
                        found[id] = rule.style.backgroundImage;
                }
            }
        }
        return found;
    });
    const frame = page.frameLocator('#entryroot-plugin-manager-surface iframe');
    const check = async id => {
        assert.ok(icons[id]?.startsWith('url('), id);
        const button = frame.locator('#' + id + '[data-entry-icon]');
        await button.waitFor({ state: 'visible', timeout: 10000 });
        const image = await button.evaluate(b => getComputedStyle(b).backgroundImage);
        assert.equal(image, icons[id]);
    };
    await page.locator('#entryroot-plugin-manager-button').click();
    await check('close');
    const [chooser] = await Promise.all([page.waitForEvent('filechooser'), frame.locator('#choose-files').click()]);
    assert.equal(await chooser.element().getAttribute('accept'), '.erp');
    await chooser.setFiles(fileURLToPath(new URL('../examples/double.erp', import.meta.url)));
    await frame.locator('[data-candidate-id]').first().click();
    await check('back');
    await frame.locator('#back').click();
    await check('close');
    await frame.locator('#close').click();
    await page.locator('#entryroot-plugin-manager-surface').waitFor({ state: 'hidden' });
    report.icons = ['close', 'back', 'close'];
}

async function example(page) {
    return page.evaluate(marker => {
        const menu = Entry.getMainWS().getBlockMenu();
        const choices = [...menu.__entryRootFlowChoiceTargets];
        const packages = [...menu.__entryRootPendingPackages.values()];
        const state = packages.find(p => p.plan?.provides?.some(v => v.capability === 'entryroot.time.scale/v1'));
        const provider = state.plan.provides.find(v => v.capability === 'entryroot.time.scale/v1');
        const scale = JSON.parse(JSON.stringify(state.sharedStateModels.find(v => v.id === provider.entryId)));
        if (scale.variableType === 'list') scale.array[provider.index - 1].data = 0.5;
        else scale.value = 0.5;
        const emit = (native, args = {}, body, timed = false) => {
            const type = timed ? choices.find(([, name]) => name === native)[0] : native;
            const schema = Entry.block[native];
            const params = JSON.parse(JSON.stringify(schema.def.params));
            while (params.length < schema.params.length) params.push(null);
            for (const [name, value] of Object.entries(args)) {
                const index = schema.paramsKeyMap[name];
                if (!Number.isInteger(index)) throw Error(native + '.' + name);
                params[index] = value;
            }
            if (timed) params.push('scaled');
            return { id: Entry.generateHash(), type, params, statements: body ? [body] : [] };
        };
        const num = n => emit('number', { NUM: String(n) });
        const inc = n => emit('change_variable', { VARIABLE: marker, VALUE: num(n) });
        const start = { ...emit('when_run_button_click'), x: 80, y: 80, params: [null] };
        const repeat = emit('repeat_basic', { VALUE: num(4) }, [inc(1)], true);
        const delay = () => emit('wait_second', { SECOND: num(0.05) }, null, true);
        const project = Entry.exportProject();
        const actor = project.objects[0];
        actor.script = JSON.stringify([[start, repeat, delay(), inc(100)]]);
        project.variables = project.variables.filter(v => ![marker, scale.id].includes(v.id));
        project.variables.push(scale, { id: marker, name: '실행 횟수', variableType: 'variable', value: 0,
            visible: false, object: null, isCloud: false, isRealTime: false, cloudDate: false, x: 0, y: 0 });
        const example = { project, actor: actor.id, extra: [delay(), inc(1)], edit: inc(10) };
        // 두 보조 함수를 한 묶음으로 저장해 순정에서 분기와 본문을 따로 편집한다.
        const grouped = JSON.parse(JSON.stringify(project));
        grouped.variables = grouped.variables.filter(v => v.id !== scale.id);
        const ids = [1, 2, 3].map(i => 'ers0' + 'c'.repeat(24) + '001' + i);
        const block = (type, params, statements = []) => ({ id: Entry.generateHash(), type, params, statements });
        const fn = (id, name, body) => ({
            id, type: 'normal', useLocalVariables: false, localVariables: [],
            content: JSON.stringify([[{ ...block('function_create', [
                block('function_field_label', [name, null]), null,
            ], [body]), x: 40, y: 40 }]]),
        });
        const assign = n => emit('set_variable', { VARIABLE: marker, VALUE: num(n) });
        const call = id => block('func_' + id, [null]);
        grouped.functions.push(fn(ids[0], '첫째', [assign(10)]), fn(ids[1], '둘째', [assign(100)]),
            fn(ids[2], '두 번 쓰기', [call(ids[0]), call(ids[1])]));
        grouped.objects[0].script = JSON.stringify([[start, call(ids[2])]]);
        const identity = globalThis[Symbol.for('entryroot.block-data.saved-identity/1')];
        const compact = identity.create({ schemas: {} }).lower(grouped);
        if (!compact.changed) throw Error('보조 함수를 묶지 못했습니다.');
        const motion = JSON.parse(JSON.stringify(project));
        const move = x => emit('move_x', { VALUE: num(x) });
        const signal = Entry.generateHash();
        motion.messages.push({ id: signal, name: '이동' });
        motion.objects[0].entity.x = 0;
        motion.objects[0].script = JSON.stringify([
            [start, emit('repeat_basic', { VALUE: num(2) }, [
                move(10), emit('message_cast_wait', { VALUE: signal }), move(6),
            ], true), inc(100)],
            [{ ...emit('when_message_cast', { VALUE: signal }), x: 600, y: 80 }, move(100)],
        ]);
        return { ...example, grouped: compact.artifact, replacement: assign(777), motion };
    }, marker);
}

async function load(page, project) {
    await page.evaluate(async project => {
        Entry.clearProject();
        await Entry.loadProject(project);
    }, project);
    await page.waitForFunction(id => !!Entry.variableContainer.getVariable(id), marker);
}

async function run(page, mode, expected) {
    await page.locator('button.entryRunButtonWorkspace_w:visible').first().click({ timeout: 15000 });
    await page.waitForFunction(({ marker, expected }) =>
        Number(Entry.variableContainer.getVariable(marker).getValue()) === expected,
        { marker, expected }, { timeout: 8000 });
    const result = await page.evaluate(async marker => {
        const value = Number(Entry.variableContainer.getVariable(marker).getValue());
        await Entry.engine.toggleStop();
        return value;
    }, marker);
    assert.equal(result, expected);
    report.runs.push({ mode, result });
}

// 신호를 기다리는 사이의 이동은 마지막 좌표만 비교하면 되돌림을 놓친다.
async function checkMotion(page, actor, mode) {
    const observations = await page.evaluateHandle(actor => {
        const { container, engine } = Entry;
        const map = container.mapObjectOnScene;
        const values = [];
        container.mapObjectOnScene = function (fn, ...args) {
            const tick = fn === engine.computeFunction && engine.state === 'run';
            const result = Reflect.apply(map, this, [fn, ...args]);
            if (tick) {
                const x = Number(container.getObject(actor).entity.x);
                if (values.at(-1) !== x) values.push(x);
            }
            return result;
        };
        return () => {
            container.mapObjectOnScene = map;
            return values;
        };
    }, actor);
    try {
        await run(page, mode, 100);
    } finally {
        const values = await observations.evaluate(read => read());
        await observations.dispose();
        (report.motion ??= {})[mode] = values;
    }
    assert.deepEqual(report.motion[mode], [110, 113, 116, 226, 229, 232]);
}

async function save(page, actor) {
    const project = await page.evaluate(() => Entry.exportProject());
    const functions = new Set(project.functions.map(f => f.id));
    const scripts = [...project.objects, ...project.functions].map(item => JSON.parse(item.script ?? item.content));
    function visit(node) {
        if (Array.isArray(node)) return node.forEach(visit);
        if (!node || typeof node !== 'object') return;
        assert.doesNotMatch(node.type, /^entryroot_flow_/);
        if (node.type.startsWith('func_')) assert.ok(functions.has(node.type.slice(5)), node.type);
        visit(node.params);
        visit(node.statements);
    }
    visit(scripts);
    report.exports.push({ objects: project.objects.length, functions: functions.size });
    const thread = JSON.parse(project.objects.find(o => o.id === actor).script)[0];
    return { project, thread };
}

async function checkEditor(page, actor, count) {
    await page.waitForFunction(({ actor, count }) => {
        const targets = Entry.getMainWS().getBlockMenu().__entryRootFlowChoiceTargets;
        const blocks = Entry.container.getObject(actor).script.getBlockList(false);
        return blocks.filter(b => targets?.has(b.type) && b.params.at(-1) === 'scaled').length === count;
    }, { actor, count }, { timeout: 12000 });
}

try {
    const editor = await open(true);
    const stock = await open(false);
    await checkManager(editor);
    const { project, actor, extra, edit, grouped, replacement, motion } = await example(editor);
    await load(editor, project);
    await checkEditor(editor, actor, 2);
    await run(editor, 'editor', 104);
    const backup = await save(editor, actor);
    await load(stock, backup.project);
    await run(stock, 'stock', 104);
    const copy = await save(stock, actor);
    await load(editor, copy.project);
    await checkEditor(editor, actor, 2);

    // 순정에서 대기 함수에 새 명령을 넣은 뒤 확장으로 같은 종류를 하나 더 쓴다.
    const old = copy.thread.at(-2).type.slice(5);
    const helper = copy.project.functions.find(f => f.id === old);
    const body = JSON.parse(helper.content);
    body[0][0].statements[0].push(edit);
    helper.content = JSON.stringify(body);
    copy.thread.push(...extra);
    copy.project.objects.find(o => o.id === actor).script = JSON.stringify([copy.thread]);
    await load(editor, copy.project);
    await checkEditor(editor, actor, 1);
    const mixed = await save(editor, actor);
    assert.equal(mixed.thread.at(-4).type, 'func_' + old);
    assert.match(mixed.thread.at(-2).type, /^func_/);
    assert.notEqual(mixed.thread.at(-2).type, 'func_' + old);
    await run(editor, 'edited', 115);
    await load(stock, mixed.project);
    await run(stock, 'stock-edited', 115);
    const again = await save(stock, actor);
    await load(editor, again.project);
    await checkEditor(editor, actor, 1);
    await run(editor, 'reopened', 115);
    for (const [mode, expected] of [['original', 100], ['condition', 10], ['body', 777]]) {
        const doc = structuredClone(grouped);
        const helper = doc.functions.find(f => f.id.startsWith('eren'));
        assert.ok(helper);
        const tree = JSON.parse(helper.content);
        const branch = tree[0][0].statements[0][0];
        assert.equal(branch.type, 'if_else');
        if (mode === 'condition') branch.params[0].params[1] = 'GREATER';
        if (mode === 'body') branch.statements[1][0] = replacement;
        helper.content = JSON.stringify(tree);
        await load(stock, doc);
        await run(stock, mode + '-stock', expected);
        const saved = await save(stock, actor);
        await load(editor, saved.project);
        await run(editor, mode + '-opened', expected);
        const exported = await save(editor, actor);
        if (mode === 'condition') assert.ok(exported.project.functions.some(f => f.content.includes('"GREATER"')));
        await load(stock, exported.project);
        await run(stock, mode + '-saved', expected);
    }
    await load(editor, motion);
    await checkEditor(editor, actor, 1);
    await checkMotion(editor, actor, 'signal');
    const sent = await save(editor, actor);
    await load(stock, sent.project);
    await checkMotion(stock, actor, 'signal-stock');
    const stockCopy = await save(stock, actor);
    await load(editor, stockCopy.project);
    await checkEditor(editor, actor, 1);
    await checkMotion(editor, actor, 'signal-reopened');
    assert.deepEqual(errors, []);
    console.log(JSON.stringify(report));
} finally {
    if (errors.length) console.error(errors);
    await Promise.all(contexts.map(context => context.close()));
}
