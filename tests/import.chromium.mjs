// Chromium은 별도 프로필에서 실행하고 웹 요청은 편집기 모형으로 대체한다.
import { chromium } from 'playwright';
import assert from 'node:assert/strict';
import path from 'node:path';
import fs from 'node:fs';

const extension = path.resolve(process.argv[2] || 'dist');
const sample = path.resolve('examples/editor-tab.erp');
const pagePlugin = {
    format: 'entryroot.code-plugin', formatVersion: '1',
    package: {id: 'org.example.page-tab', name: '편집기 탭 표시', version: '1.0.0'},
    code: "document.title = '[편집] ' + document.title;",
};
const erp = doc => ({name: 'example.erp', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(doc))});
const output = path.resolve('.cache/import');
fs.mkdirSync(output, { recursive: true });
const fixture =
    '<!doctype html><meta charset="utf-8"><title>예제</title>' +
    '<div id="common_srch"><input type="file" accept=".ent"></div><script>' +
    'const noop=()=>{};const project={objects:[{id:"item",name:"그림",script:"[]"}],functions:[]};window.Entry={exportProject:()=>project,' +
    'container:{getAllObjects:()=>project.objects},scene:{getScenes:()=>[{id:"scene"}]},' +
    'do:noop,Func:noop,STATIC:{COMMAND_TYPES:{funcCreate:1}},Command:{1:{undo:2}},' +
    'variableContainer:{getFunction:noop,removeFunction:noop},stateManager:{undo:noop,getUndoStack:noop,' +
    'cancelLastCommand:noop,undoStack_:[],redoStack_:[]},engine:{isState:s=>s==="stop"}};</script>';
const ctx = await chromium.launchPersistentContext('', {
    headless: true,
    executablePath: chromium.executablePath(),
    ignoreDefaultArgs: ['--disable-extensions'],
    args: ['--disable-extensions-except=' + extension, '--load-extension=' + extension],
    viewport: { width: 1024, height: 740 },
});
const report = { browser: ctx.browser()?.version(), scenario: 'offline-editor-stub', errors: [], stages: [] };
const log = (stage, result) => {
    report.stages.push([stage, result]);
    console.log(stage, result);
};
let probeRequests = 0;
await ctx.route(/^https?:/, (route) => {
    const u = new URL(route.request().url());
    if (u.pathname === '/entryroot-isolation-probe') probeRequests += 1;
    if (u.origin === 'https://playentry.org' && route.request().resourceType() === 'document')
        return route.fulfill({ status: 200, contentType: 'text/html; charset=utf-8', body: fixture });
    return route.abort();
});
ctx.setDefaultTimeout(12000);
const page = await ctx.newPage();
const projectState = () => page.evaluate(() => JSON.stringify(window.Entry.exportProject()));
const panel = page.frameLocator('#entryroot-plugin-manager-surface iframe');
page.on('pageerror', (error) => report.errors.push(error.message.slice(0, 140)));
const snap = async (name) => page.screenshot({ path: path.join(output, name + '.png') });
async function open() {
    await page.locator('#entryroot-plugin-manager-button').click();
    await panel.locator('#choose-files:enabled').waitFor();
}
async function checkFallback(button, glyph) {
    const icon = await panel.locator(button).evaluate(e => ({
        glyph: getComputedStyle(e, '::before').content, image: getComputedStyle(e).backgroundImage,
    }));
    assert.deepEqual(icon, { glyph: '"' + glyph + '"', image: 'none' });
}

async function choose(file) {
    const [dialog] = await Promise.all([
        page.waitForEvent('filechooser'),
        panel.locator('#choose-files').click(),
    ]);
    assert.equal(await dialog.element().getAttribute('accept'), '.erp');
    await dialog.setFiles(file);
    await panel.locator('[data-candidate-id]').first().waitFor();
}
async function state(text) {
    await panel.locator('.plugin-state').filter({ hasText: text }).first().waitFor();
}
async function reload(expected) {
    await page.reload({ waitUntil: 'load' });
    await page.locator('#entryroot-plugin-manager-button').waitFor();
    const title = expected === true ? '[편집] 예제' : expected || '예제';
    if (expected) await page.waitForFunction((t) => document.title === t, title, { timeout: 6000 });
    await open();
    await panel.locator('#close').click();
    await page.locator('#entryroot-plugin-manager-surface iframe').waitFor({ state: 'hidden' });
    assert.equal(await page.title(), title);
}
async function permission(enabled) {
    const worker = ctx.serviceWorkers()[0] || (await ctx.waitForEvent('serviceworker'));
    const detail = await ctx.newPage();
    await detail.goto('chrome://extensions/?id=' + new URL(worker.url()).host);
    const section = detail.locator('extensions-detail-view');
    await section.waitFor();
    const toggles = await section
        .locator('extensions-toggle-row')
        .evaluateAll((a) => a.map((x) => [x.id, x.innerText.slice(0, 60)]));
    const item = toggles.find(
        ([key, label]) => /user.?scripts?/i.test(key) || /User Scripts|사용자 스크립트/i.test(label),
    );
    assert.ok(item, 'USER_SCRIPTS_TOGGLE');
    const button = section.locator('#' + item[0]).locator('cr-toggle');
    if ((await button.getAttribute('aria-pressed')) !== String(enabled)) await button.click();
    await section.locator('#' + item[0] + ' cr-toggle[aria-pressed="' + enabled + '"]').waitFor();
    assert.equal(await button.getAttribute('aria-pressed'), String(enabled));
    await detail.close();
}
try {
    await page.goto('https://playentry.org/ws/entryroot-local-check');
    const initial = await projectState();
    await open();
    await checkFallback('#close', '×');
    await panel.locator('#close').focus();
    const tabOrder = ['#close', '#choose-files', '[data-mode="normal"]', '[data-mode="lite"]',
        '#creator > summary', '#picture-copy > summary', '#upgrade-copy > summary', '#compact-copy > summary', '#code-report > summary'];
    async function verifyTabCycle(order) {
        for (const [key, sequence] of [['Tab', [...order.slice(1), order[0]]],
            ['Shift+Tab', [...order.slice(1).reverse(), order[0]]]]) {
            for (const selector of sequence) {
                await page.keyboard.press(key);
                const focus = await panel.locator(selector).evaluate(item => ({
                    matches: document.activeElement === item,
                    actual: document.activeElement.id || document.activeElement.parentElement?.id || document.activeElement.tagName,
                }));
                assert.equal(focus.matches, true, `DIALOG_TAB_ESCAPED_SURFACE:${key}:${selector}:${focus.actual}`);
            }
        }
    }
    await verifyTabCycle(tabOrder);
    await panel.locator('#picture-copy > summary').press('Enter');
    await panel.locator('#picture-project').waitFor();
    await panel.locator('#close').focus();
    await verifyTabCycle([...tabOrder.slice(0, -3), '#picture-project', ...tabOrder.slice(-3)]);
    await panel.locator('#picture-copy > summary').press('Enter');
    await panel.locator('#picture-project').waitFor({ state: 'hidden' });
    await panel.locator('#upgrade-copy > summary').press('Enter');
    await panel.locator('#upgrade-project').waitFor();
    await panel.locator('#close').focus();
    await verifyTabCycle([...tabOrder.slice(0, -2), '#upgrade-project', ...tabOrder.slice(-2)]);
    await panel.locator('#upgrade-copy > summary').press('Enter');
    await panel.locator('#upgrade-project').waitFor({ state: 'hidden' });
    await panel.locator('#compact-copy > summary').press('Enter');
    await panel.locator('#compact-project').waitFor();
    await panel.locator('#close').focus();
    await verifyTabCycle([...tabOrder.slice(0, -1), '#compact-project', tabOrder.at(-1)]);
    await panel.locator('#compact-copy > summary').press('Enter');
    await panel.locator('#compact-project').waitFor({ state: 'hidden' });
    await panel.locator('#code-report > summary').press('Enter');
    await panel.locator('#report-project').waitFor();
    await panel.locator('#close').focus();
    await verifyTabCycle([...tabOrder, '#report-project']);
    await panel.locator('#code-report > summary').press('Enter');
    await panel.locator('#report-project').waitFor({ state: 'hidden' });
    assert.equal(await panel.locator('#inventory li').count(), 0);
    await panel.locator('#close').click();
    await page.locator('#entryroot-plugin-manager-surface iframe').waitFor({ state: 'hidden' });
    assert.equal(await projectState(), initial);
    log('empty-library', 'unchanged');
    const launcher = page.locator('#entryroot-plugin-manager-button');
    await launcher.evaluate(button => button.replaceWith(button.cloneNode(true)));
    await launcher.press('Enter');
    await panel.locator('#choose-files:enabled').waitFor();
    await panel.locator('#close').click();
    await page.locator('#entryroot-plugin-manager-surface').waitFor({ state: 'detached' });
    assert.ok(await launcher.evaluate(button => document.activeElement === button && !button.disabled));
    assert.equal(await projectState(), initial);
    log('recreated-launcher', 'keyboard, focus, unchanged project');
    const original = JSON.parse(fs.readFileSync(sample));
    await page.addStyleTag({ content: '.imbtn_pop_back__test { background-image: url("data:image/png;base64,YWJj"); }' });
    await open();
    await choose(sample);
    await state('검토 필요');
    await panel.locator('[data-candidate-id]').first().click();
    await panel.locator('#confirm:enabled').waitFor();
    await checkFallback('#back', '←');
    assert.equal(await panel.locator('#confirm').textContent(), '격리 설치');
    assert.equal(await panel.locator('#source-text').textContent(), original.code);
    await snap('isolated-review');
    await panel.locator('#confirm').click();
    await state('격리 실행');
    assert.equal(await page.title(), '예제');
    await reload(true);
    log('isolated-no-page-permission', await page.title());
    await open();
    await panel.locator('[data-mode=normal][aria-pressed=true]').waitFor();
    await panel.locator('[data-mode=lite]').click();
    await panel.locator('[data-mode=lite][aria-pressed=true]').waitFor();
    assert.equal(await page.title(), '[편집] 예제');
    await reload(false);
    await open();
    assert.equal(await panel.locator('#inventory li').count(), 0);
    const worker = ctx.serviceWorkers()[0] || await ctx.waitForEvent('serviceworker');
    const popup = await ctx.newPage();
    await popup.goto(new URL('/entry/mode.html', worker.url()).href);
    await popup.locator('[data-mode=lite][aria-pressed=true]').waitFor();
    await popup.locator('[data-mode=normal]').click();
    await panel.locator('[data-mode=normal][aria-pressed=true]').waitFor();
    await popup.close();
    assert.equal(await page.title(), '예제');
    await reload(true);
    log('lite-preserves-inactive-plugins', await page.title());
    assert.equal(await projectState(), initial);
    assert.equal(await page.locator('iframe[src*="foundations/code/relay"]').count(), 0);
    await open();
    await panel.getByRole('button', { name: '편집기 탭 표시 끄기' }).click();
    await state('꺼짐');
    await page.waitForFunction(() => document.title === '예제');
    log('isolated-revoked', await page.title());
    await panel.getByRole('button', { name: '편집기 탭 표시 제거' }).click();
    await panel.locator('#remove-confirm-button').click();
    await panel.locator('#inventory li').waitFor({ state: 'detached' });
    await panel.locator('#close').click();
    await page.locator('#entryroot-plugin-manager-surface iframe').waitFor({ state: 'hidden' });
    await open();
    const summaryPlugin = {
        ...original,
        package: { id: 'org.example.counts', name: '개수 표시', version: '2.0.0' },
        capabilities: ['editor.tab', 'project.summary'],
        code: [
            "if (typeof document !== 'undefined' || typeof Entry !== 'undefined') throw Error('PAGE');",
            "const counts = EntryRoot.summary;",
            "if (!Object.isFrozen(counts) || Object.keys(counts).sort().join(',') !== 'functions,lists,messages,objects,scenes,variables') throw Error('SUMMARY');",
            "return fetch('https://playentry.org/entryroot-isolation-probe').then(() => { throw Error('NETWORK'); },",
            "    () => EntryRoot.setTabPrefix('[격리 ' + counts.objects + ']'));",
        ].join('\n'),
    };
    await choose(erp(summaryPlugin));
    await panel.locator('[data-candidate-id]').first().click();
    await panel.locator('#confirm:enabled').click();
    await state('격리 실행');
    await reload('[격리 1] 예제');
    assert.equal(probeRequests, 0);
    assert.equal(await projectState(), initial);
    log('isolated-summary', { fields: 6, title: await page.title(), probeRequests });
    await open();
    await panel.getByRole('button', { name: '개수 표시 제거' }).click();
    await panel.locator('#remove-confirm-button').click();
    await panel.locator('#inventory li').waitFor({ state: 'detached' });
    await page.waitForFunction(() => document.title === '예제');
    await panel.locator('#close').click();
    await page.locator('#entryroot-plugin-manager-surface iframe').waitFor({ state: 'hidden' });
    await open();
    await choose(erp(pagePlugin));
    await state('검토 필요');
    await snap('selected');
    await panel.locator('[data-candidate-id]').first().click();
    await panel.locator('#confirm:enabled').waitFor();
    assert.equal(await panel.locator('#confirm').textContent(), '직접 접근 검토');
    await panel.locator('#source-details summary').click();
    assert.equal(await panel.locator('#source-text').textContent(), pagePlugin.code);
    await snap('review');
    assert.equal(await projectState(), initial);
    assert.equal(await page.title(), '예제');
    await panel.locator('#confirm').click();
    await panel.locator('#page-cancel').click();
    assert.equal(await page.title(), '예제');
    assert.equal(await panel.locator('#confirm').isEnabled(), true);
    log('cancel-direct', await page.title());
    await panel.locator('#confirm').click();
    await snap('direct-grant');
    await panel.locator('#page-allow').click();
    await state('허용 대기 중');
    await snap('installed');
    await reload(false);
    log('permission-off', await page.title());
    await permission(true);
    await reload(true);
    log('permission-on', await page.title());
    const outside = await ctx.newPage();
    await outside.goto('https://playentry.org/project/erp-local-check');
    await outside.waitForLoadState('networkidle');
    assert.equal(await outside.title(), '예제');
    assert.equal(await outside.locator('#entryroot-plugin-manager-button').count(), 0);
    log('outside-editor', await outside.title());
    await outside.close();
    await permission(false);
    await reload(false);
    log('permission-revoked', await page.title());
    await permission(true);
    await reload(true);
    await open();
    await state('켜짐');
    await panel.getByRole('button', { name: '편집기 탭 표시 끄기' }).click();
    await state('꺼짐');
    await reload(false);
    log('plugin-off', await page.title());
    await open();
    await panel.getByRole('button', { name: '편집기 탭 표시 켜기' }).click();
    await state('켜짐');
    await reload(true);
    log('plugin-on', await page.title());
    const next = structuredClone(pagePlugin);
    next.package.version = '1.1.0';
    next.code = "document.title = '[신규] ' + document.title;";
    await open();
    await choose({
        name: 'next.erp',
        mimeType: 'application/json',
        buffer: Buffer.from(JSON.stringify(next)),
    });
    await panel.locator('[data-candidate-id]').first().click();
    await panel.locator('#confirm:enabled').waitFor();
    assert.equal(await page.title(), '[편집] 예제');
    await panel.locator('#confirm').click();
    await panel.locator('#page-allow').click();
    await state('꺼짐');
    await state('켜짐');
    await snap('versions');
    await reload('[신규] 예제');
    log('update', await page.title());
    await open();
    await panel.getByRole('button', { name: '편집기 탭 표시 켜기' }).click();
    const newest = panel.locator('#inventory li').filter({ hasText: '@1.1.0' });
    await newest.getByText('꺼짐', { exact: false }).waitFor();
    await reload(true);
    log('rollback', await page.title());
    await open();
    await newest.getByRole('button', { name: '편집기 탭 표시 제거' }).click();
    await panel.locator('#remove-confirm-button').click();
    await newest.waitFor({ state: 'detached' });
    await panel.getByRole('button', { name: '편집기 탭 표시 제거' }).click();
    await panel.locator('#remove-confirm-button').click();
    await panel.locator('#inventory li').waitFor({ state: 'detached' });
    await reload(false);
    log('removed', await page.title());
    await permission(false);
    await reload(false);
    await open();
    await choose(path.resolve('examples/double.erp'));
    await panel.locator('[data-candidate-id]').first().click();
    await panel.locator('#confirm:enabled').waitFor();
    assert.equal(await panel.locator('#confirm').textContent(), '설치');
    assert.equal(await panel.locator('#source-details').isVisible(), false);
    await panel.locator('#confirm').click();
    await state('설치됨');
    await snap('data');
    log('data', await panel.locator('.plugin-state').first().innerText());
    assert.deepEqual(report.errors, []);
    assert.equal(await projectState(), initial);
    await panel.getByRole('button', { name: '두 배 계산 제거' }).click();
    await panel.locator('#remove-confirm-button').click();
    await panel.locator('#inventory li').waitFor({ state: 'detached' });
    assert.equal(await projectState(), initial);
    log('data-removed', 'unchanged');
    report.status = 'PASS';
} catch (error) {
    console.log('page', await page.title());
    for (const frame of page.frames())
        console.log(
            (
                await frame
                    .locator('body')
                    .innerText({ timeout: 350 })
                    .catch(() => '')
            ).slice(0, 270),
        );
    await snap('failure').catch(() => {});
    report.status = 'FAIL';
    console.error(error, report.errors);
    process.exitCode = 1;
} finally {
    fs.writeFileSync(path.join(output, 'report.json'), JSON.stringify(report, null, 2));
    await ctx.close();
}
