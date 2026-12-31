import { stageFiles } from './index.js';
import { actions, arity, makeCollection } from './collection.mjs';
import { formulaFunctions } from '../sdk/formula.mjs';
import { admitPackage } from '../foundation/admission.mjs';
import { CATALOG, describeCommit } from '../foundation/catalog.mjs';

const get = (id) => document.getElementById(id);
const form = get('collection');
const rows = get('block-rows');
const title = get('collection-name');
const status = get('creator-status');
const draftKey = 'entryroot.collection.draft';
const readStep = (row) => ({
    action: row.querySelector('[name=action]').value,
    formula: row.querySelector('[name=formula]').value,
});
const readRows = () =>
    Array.from(rows.children, (row) => {
        const first = readStep(row);
        return {
            name: row.querySelector('[name=name]').value,
            ...first,
            ...(first.action === 'value'
                ? {}
                : {
                      steps: Array.from(row.querySelector('[data-steps]').children, readStep),
                      otherwise: Array.from(row.querySelector('[data-otherwise]').children, readStep),
                      condition: row.querySelector('[name=condition]').value,
                      times: row.querySelector('[name=times]').value,
                  }),
        };
    });

get('formula-help').addEventListener('click', (event) => {
    const help = get('formula-list');
    help.hidden = !help.hidden;
    event.currentTarget.setAttribute('aria-expanded', String(!help.hidden));
});
get('formula-functions').textContent = formulaFunctions
    .map((item) => item.name + '(' + ['x', 'y', 'z'].slice(0, item.arguments).join(', ') + ')')
    .join(' · ');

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

const sections = new Map([
    ['move_direction', '움직임과 대기'],
    ['show', '생김새'],
    ['speak', '대화와 글상자'],
    ['brush_stamp', '붓'],
    ['sound_something_with_block', '소리'],
    ['timer_start', '초시계'],
    ['remember', '모음 데이터'],
    ['wait_until', '조건 대기'],
]);

function stepFields(node, step, first, update) {
    const action = node.querySelector('[name=action]');
    const formula = node.querySelector('[name=formula]');
    let parent = action;
    for (const [value, label] of actions) {
        if (!first && value === 'value') continue;
        if (sections.has(value)) {
            parent = document.createElement('optgroup');
            parent.label = sections.get(value);
            action.append(parent);
        }
        parent.append(new Option(label, value));
    }
    [action, formula].forEach(styleField);
    action.value =
        actions.has(step.action) && (first || step.action !== 'value')
            ? step.action
            : action.options[0].value;
    formula.value = step.formula || '';
    const sync = () => {
        const size = arity(action.value);
        formula.required = size > 0;
        formula.disabled = !size;
        if (!size) formula.value = '';
        formula.placeholder =
            action.value === 'wait_until' ? 'x > 0' : ['입력 없음', 'x * 2', 'x, y', '1, x, y'][size];
        update?.(action.value);
    };
    action.addEventListener('input', sync);
    action.addEventListener('change', () => {
        sync();
        draft();
    });
    sync();
    return action;
}

function add(row) {
    const group = get('block-row').content.firstElementChild.cloneNode(true);
    const name = group.querySelector('[name=name]');
    const remove = group.querySelector('[name=remove]');
    const more = group.querySelector('[name=add-step]');
    const alternative = group.querySelector('[name=add-else]');
    const steps = group.querySelector('[data-steps]');
    const otherwise = group.querySelector('[data-otherwise]');
    const command = group.querySelector('[data-command]');
    styleField(name);
    name.value = row.name;
    for (const key of ['times', 'condition']) {
        const field = group.querySelector('[name=' + key + ']');
        field.value = row[key] || '';
        styleField(field);
    }
    const checkLimit = () => {
        more.disabled = alternative.disabled = steps.childElementCount + otherwise.childElementCount >= 31;
        group.querySelector('[name=condition]').required = !command.hidden && otherwise.childElementCount > 0;
    };
    const addStep = (step, list = steps) => {
        const el = get('block-step').content.firstElementChild.cloneNode(true);
        const select = stepFields(el, step, false);
        const other = list === otherwise;
        if (other) select.parentElement.firstChild.textContent = '다른 경우';
        el.querySelector('button').addEventListener('click', () => {
            el.remove();
            checkLimit();
            (other ? alternative : more).focus();
            draft();
        });
        list.append(el);
        checkLimit();
        return select;
    };
    for (const step of row.steps || []) addStep(step);
    for (const step of row.otherwise || []) addStep(step, otherwise);
    stepFields(group, row, true, (action) => {
        command.hidden = steps.hidden = otherwise.hidden = action === 'value';
        checkLimit();
        for (const field of group.querySelectorAll('[data-steps] input, [data-otherwise] input')) {
            field.required = !command.hidden && !field.disabled;
        }
    });
    more.addEventListener('click', () => {
        addStep({ action: 'move_x', formula: 'x' }).focus();
        draft();
    });
    alternative.addEventListener('click', () => {
        addStep({ action: 'move_y', formula: 'y' }, otherwise).focus();
        draft();
    });
    remove.addEventListener('click', () => {
        if (rows.childElementCount < 2) return;
        const focus = group.nextElementSibling || group.previousElementSibling;
        group.remove();
        rows.querySelector('[name=remove]').disabled = rows.childElementCount === 1;
        focus.querySelector('[name=name]').focus();
        draft();
    });
    rows.append(group);
    rows.querySelector('[name=remove]').disabled = rows.childElementCount === 1;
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
