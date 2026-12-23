import { stageFiles } from './index.js';
import { actions, makeCollection } from './collection.mjs';
import { admitPackage } from '../foundation/admission.mjs';
import { CATALOG, describeCommit } from '../foundation/catalog.mjs';

const get = (id) => document.getElementById(id);
const form = get('collection');
const rows = get('block-rows');
const title = get('collection-name');
const status = get('creator-status');
const draftKey = 'entryroot.collection.draft';
const readRows = () =>
    Array.from(rows.children, (row) =>
        Object.fromEntries([...row.querySelectorAll('input, select')].map((el) => [el.name, el.value])),
    );

function styleField(field) {
    field.style.cssText =
        'display:block;box-sizing:border-box;width:100%;height:36px;padding:0 12px;' +
        'font:inherit;font-size:14px;background:#fff;color:#2c313d;border:1px solid #4f80ff;border-radius:4px';
}

function draft() {
    status.hidden = true;
    try {
        sessionStorage.setItem(draftKey, JSON.stringify({ name: title.value, rows: readRows() }));
    } catch {
        show('이 탭에 임시 저장할 수 없어요. 닫기 전에 .erp로 저장해 주세요.');
    }
}

function show(message) {
    status.textContent = message;
    status.hidden = false;
}

function add(row) {
    const group = get('block-row').content.firstElementChild.cloneNode(true);
    const name = group.querySelector('[name=name]');
    const action = group.querySelector('[name=action]');
    const formula = group.querySelector('[name=formula]');
    const remove = group.querySelector('button');
    for (const [value, label] of actions) action.add(new Option(label, value));
    name.value = row.name;
    action.value = row.action;
    formula.value = row.formula;
    [name, action, formula].forEach(styleField);
    remove.addEventListener('click', () => {
        if (rows.childElementCount < 2) return;
        const focus = group.nextElementSibling || group.previousElementSibling;
        group.remove();
        rows.querySelector('button').disabled = rows.childElementCount === 1;
        focus.querySelector('input').focus();
        draft();
    });
    rows.append(group);
    rows.querySelector('button').disabled = rows.childElementCount === 1;
    return name;
}

styleField(title);
let initial;
try {
    initial = JSON.parse(sessionStorage.getItem(draftKey));
} catch {}
if (initial?.rows?.length) {
    title.value = initial.name;
    for (const row of initial.rows) add(row);
} else add({ name: '두 배', action: 'value', formula: 'x * 2' });
form.addEventListener('input', draft);
get('add-block').addEventListener('click', () => {
    add({ name: '', action: 'value', formula: 'x' }).focus();
    draft();
});
form.addEventListener('submit', async (event) => {
    event.preventDefault();
    const buttons = [...form.querySelectorAll('button[type=submit]')];
    if (buttons.some((button) => button.disabled)) return;
    buttons.forEach((button) => {
        button.disabled = true;
    });
    try {
        const source = await makeCollection(title.value, readRows());
        const file = new File([source], title.value.trim() + '.erp', { type: 'application/json' });
        if (event.submitter === get('export-blocks')) {
            await admitPackage(new TextEncoder().encode(source), {
                catalog: CATALOG,
                describe: describeCommit,
            });
            const link = document.createElement('a');
            link.href = URL.createObjectURL(file);
            link.download = file.name;
            link.click();
            setTimeout(() => URL.revokeObjectURL(link.href), 1000);
            show('파일 다운로드를 요청했습니다. 다른 편집기에서도 이 파일을 불러올 수 있어요.');
        } else if (await stageFiles([file])) {
            get('creator').open = false;
            const pkg = JSON.parse(source).package;
            const review = document.querySelector(
                '[data-focus-coordinate="' + pkg.id + '@' + pkg.version + '"]',
            );
            (review || get('choose-files')).focus();
        } else {
            show(get('status').textContent);
        }
    } catch (error) {
        show(error.code ? '블록 이름과 계산식을 확인해 주세요. (' + error.code + ')' : error.message);
    } finally {
        buttons.forEach((button) => {
            button.disabled = false;
        });
    }
});
