'use strict';

import {
    editorDefaults,
    editorFacts,
    editorView,
    settingsFor,
} from '../foundations/block-data/editor-tools.mjs';

function element(tag, text, style) {
    const node = document.createElement(tag);
    if (text !== undefined) node.textContent = text;
    if (style) node.style.cssText = style;
    return node;
}

function button(label, onClick) {
    const node = element('button', label);
    node.type = 'button';
    node.className = 'secondary-button';
    node.addEventListener('click', (event) => {
        if (event.isTrusted && navigator.userActivation.isActive) onClick();
    });
    return node;
}

function control(field, value, tool) {
    const input = element(field.kind === 'choice' ? 'select' : 'input');
    if (field.kind === 'toggle') {
        input.type = 'checkbox';
        input.checked = value;
    } else {
        if (field.kind === 'choice') {
            for (const choice of field.choices) input.append(new Option(choice, choice));
            if (tool.dropdowns?.length) {
                const slot = { plugin: tool.coordinate.split('@')[0], setting: field.id };
                const pairs = field.choices.map((choice) => [choice, choice]);
                const menu = globalThis[Symbol.for('entryroot.dropdown-options/1')];
                const update = () => {
                    const selected = input.value;
                    for (const o of [...input.options].slice(pairs.length)) o.remove();
                    input.value = selected;
                    for (const row of menu.options(tool.dropdowns, slot, pairs, selected)) {
                        input.append(new Option(row.label + ' → ' + row.pair[0], row.pair[1]));
                    }
                };
                input.value = value;
                update();
                input.addEventListener('pointerdown', update);
                input.addEventListener('focus', update);
                input.addEventListener('change', update);
            }
        } else if (field.kind === 'text') {
            input.type = 'text';
            input.autocomplete = 'off';
            input.maxLength = 64;
            input.required = true;
        } else {
            input.type = 'number';
            input.step = 'any';
            input.min = field.min;
            input.max = field.max;
            input.required = true;
        }
        input.value = value;
    }
    return input;
}

function toolPanel(tool, { save, refresh, run }, previous) {
    const { editor, sourceDigest, coordinate, revision } = tool;
    const fields = editor.fields || [];
    const panel = element('details', undefined, 'margin-top:12px;overflow-wrap:anywhere');
    panel.dataset.digest = sourceDigest;
    panel.open = previous?.open || false;
    panel.append(element('summary', tool.name), element('p', coordinate, 'margin:8px 0;font-size:13px'));
    const form = element('form');
    const inputs = new Map();
    const outputs = element('dl', undefined, 'grid-template-columns:minmax(0,1fr) minmax(0,2fr)');
    const note = element('p', undefined, 'margin:12px 0 0;font-size:13px');
    note.setAttribute('role', 'status');
    const actions = element('div', undefined, 'display:flex;flex-wrap:wrap;gap:4px;margin-top:12px');
    const submit = element('button', '설정 저장', 'position:static');
    submit.type = 'submit';
    submit.className = 'primary-button';
    const values = () =>
        Object.fromEntries(
            [...inputs].map(([key, field]) => [key, field.type === 'checkbox' ? field.checked : field.value]),
        );
    const ready = () => editorFacts(editor).every((key) => Object.hasOwn(tool.facts, key));
    const update = () => {
        outputs.replaceChildren();
        const show = (label, value) =>
            outputs.append(
                element('dt', label),
                element('dd', value === true ? '예' : value === false ? '아니요' : (value ?? '—')),
            );
        try {
            const view = editorView(editor, values(), tool.facts);
            const defaults = editorDefaults(editor, view.settings);
            for (const row of view.outputs) show(row.label, row.value);
            if (editor.tabPrefix !== undefined) show('탭 표시', view.tabPrefix || '—');
            for (const [key, value] of defaults) show('새 블록 기본값 · ' + key, value);
            submit.disabled = fields.every((field) => view.settings[field.id] === tool.values[field.id]);
            note.textContent = [
                ready() ? '' : '작품을 정지하고 오브젝트를 선택한 뒤 값을 새로 읽어 주세요.',
                submit.disabled ? '' : '미리 보는 중입니다. 저장하면 이 브라우저에 적용됩니다.',
            ]
                .filter(Boolean)
                .join(' ');
        } catch {
            note.textContent = '허용 범위와 계산 결과를 확인해 주세요.';
            submit.disabled = true;
        }
    };
    const apply = (next) => {
        for (const [key, field] of inputs) {
            if (field.type === 'checkbox') field.checked = next[key];
            else field.value = next[key];
        }
        update();
    };
    if (fields.length) {
        if (fields.some((field) => field.kind === 'text')) {
            form.append(
                element('p', '비밀번호나 개인정보를 입력하지 마세요.', 'margin:8px 0;font-size:13px'),
            );
        }
        const controls = element('div');
        controls.className = 'tool-fields';
        for (const field of fields) {
            const input = control(field, tool.values[field.id], tool);
            const row = element('label');
            const range = field.kind === 'number' ? ' (' + field.min + ' ~ ' + field.max + ')' : '';
            row.append(element('span', field.label + range), input);
            controls.append(row);
            inputs.set(field.id, input);
        }
        form.append(controls);
        actions.append(
            submit,
            button('초기값', () => apply(settingsFor(editor))),
        );
        for (const preset of editor.presets || [])
            actions.append(button(preset.label, () => apply(preset.values)));
    }
    const refreshFacts = async () => {
        const result = await refresh();
        const current = result.editorTools.find((row) => row.sourceDigest === sourceDigest);
        if (!current || current.revision !== revision) throw new Error('EDITOR_SETTINGS_STALE');
        tool.facts = current.facts;
        update();
    };
    if (editorFacts(editor).length)
        actions.append(
            button('값 새로 읽기', async () => {
                try {
                    await refreshFacts();
                } catch {
                    note.textContent = '플러그인 목록을 다시 열어 주세요.';
                }
            }),
        );
    for (const action of editor.actions || []) {
        actions.append(
            button(action.label + ' · 미리보기', async () => {
                if (!form.reportValidity()) return;
                try {
                    const status = await run({
                        coordinate,
                        sourceDigest,
                        revision,
                        action: action.id,
                        values: values(),
                    });
                    if (status === 'CANCELLED') note.textContent = '변경을 취소했습니다.';
                    else if (status === 'NO_CHANGE') note.textContent = '이미 같은 값입니다.';
                    else if (status === 'APPLIED') {
                        try {
                            await refreshFacts();
                            note.textContent = '적용했습니다. 엔트리에서 실행 취소할 수 있습니다.';
                        } catch {
                            note.textContent = '적용했습니다. 최신 값을 보려면 목록을 다시 열어 주세요.';
                        }
                    }
                } catch (error) {
                    const messages = {
                        EDITOR_SELECTION_UNAVAILABLE:
                            '작품을 정지하고 잠기지 않은 편집 가능한 오브젝트를 선택해 주세요.',
                        EDITOR_CHANGE_STALE: '선택이나 값이 바뀌었거나 시간이 지났습니다. 다시 미리 보세요.',
                        EDITOR_SETTINGS_STALE: '플러그인이나 설정이 바뀌었습니다. 목록을 다시 열어 주세요.',
                        ERP_EDITOR_INVALID: '입력값이나 계산 결과가 허용 범위를 벗어났습니다.',
                    };
                    note.textContent =
                        messages[error.code] ||
                        '처리 결과를 확인하지 못했습니다. 작품에서 값을 확인해 주세요.';
                }
            }),
        );
    }
    form.addEventListener('input', update);
    form.addEventListener('submit', async (event) => {
        event.preventDefault();
        if (submit.disabled || !event.isTrusted || !navigator.userActivation.isActive) return;
        submit.disabled = true;
        try {
            await save({ coordinate, sourceDigest, revision, values: values() });
        } catch (error) {
            note.textContent =
                error.code === 'EDITOR_SETTINGS_STALE'
                    ? '다른 편집기에서 설정이 바뀌었습니다. 목록을 다시 열어 주세요.'
                    : '저장하지 못했습니다. 입력값을 확인하고 다시 시도해 주세요.';
            submit.disabled = false;
        }
    });
    form.append(outputs, note, actions);
    panel.append(form);
    panel.readDraft = () => ({ revision, open: panel.open, values: values() });
    if (previous?.revision === revision) apply(previous.values);
    else update();
    return panel;
}

export function renderEditorTools(tools, handlers) {
    const container = document.getElementById('editor-tools');
    const list = document.getElementById('tool-list');
    const drafts = new Map(Array.from(list.children, (panel) => [panel.dataset.digest, panel.readDraft()]));
    container.hidden = !tools.length;
    list.replaceChildren(...tools.map((tool) => toolPanel(tool, handlers, drafts.get(tool.sourceDigest))));
}
