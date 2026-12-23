import { readEditorMode, writeEditorMode } from '../foundation/editor-mode.mjs';

const labels = new Map([
    ['normal', '일반 모드'],
    ['lite', '라이트 모드'],
]);

export function showModePicker(container, active) {
    const choices = document.createElement('div');
    choices.style.cssText = 'display:flex;gap:4px;flex-wrap:wrap';
    choices.setAttribute('role', 'group');
    choices.setAttribute('aria-label', '엔트리루트 모드');
    const help = document.createElement('p');
    help.className = 'notice';
    help.style.cssText = 'margin:12px 0 0;word-break:keep-all';
    const status = document.createElement('p');
    status.id = 'mode-status';
    status.className = 'status';
    status.setAttribute('role', 'status');
    status.style.cssText = 'margin:4px 0 0;word-break:keep-all';
    const channel = new BroadcastChannel('entryroot.editor-mode');
    let revision = 0;
    let writing = false;
    const buttons = [];
    function display(mode, changed) {
        for (const button of buttons) {
            const selected = button.value === mode;
            button.className = selected ? 'primary-button' : 'secondary-button';
            button.setAttribute('aria-pressed', String(selected));
            button.disabled = false;
        }
        help.textContent =
            mode === 'lite'
                ? '직접 만든 블록과 .erp 블록 모음만 사용합니다. 기본 플러그인과 코드 플러그인은 불러오지 않습니다.'
                : '카메라, 물리, 시간 등 기본 플러그인과 직접 설치한 플러그인을 함께 사용합니다.';
        if (active && active !== mode) {
            status.textContent =
                '현재 탭은 ' +
                labels.get(active) +
                '입니다. 작업을 저장한 뒤 새로 고치면 ' +
                labels.get(mode) +
                '로 바뀝니다.';
        } else if (active) {
            status.textContent = '현재 탭과 다음에 여는 편집기 모두 ' + labels.get(mode) + '입니다.';
        } else {
            status.textContent =
                (changed ? labels.get(mode) + '로 저장했습니다. ' : '') +
                '새로 여는 편집기부터 적용됩니다. 열린 작품은 저장 후 새로 고쳐 주세요.';
        }
    }
    async function refresh() {
        if (writing) return;
        const current = ++revision;
        try {
            const mode = await readEditorMode();
            if (current === revision) display(mode, false);
        } catch {
            if (current === revision)
                status.textContent = '모드를 확인할 수 없습니다. 창을 다시 열어 주세요.';
        }
    }
    async function select(event) {
        if (writing || !event.isTrusted) return;
        const mode = event.currentTarget.value;
        writing = true;
        revision++;
        try {
            await writeEditorMode(mode);
            display(mode, true);
            channel.postMessage('changed');
        } catch {
            status.textContent = '모드를 저장하지 못했습니다. 다시 선택해 주세요.';
        } finally {
            writing = false;
        }
    }
    for (const [mode, name] of labels) {
        const button = document.createElement('button');
        button.type = 'button';
        button.className = 'secondary-button';
        button.value = mode;
        button.dataset.mode = mode;
        button.disabled = true;
        button.style.cssText = 'position:static;flex:1';
        button.textContent = name;
        button.addEventListener('click', select);
        choices.appendChild(button);
        buttons.push(button);
    }
    container.append(choices, help, status);
    container.hidden = false;
    channel.onmessage = refresh;
    window.addEventListener('focus', refresh);
    window.addEventListener('pagehide', () => channel.close(), { once: true });
    void refresh();
}

const popup = document.getElementById('mode-popup');
if (popup && window.top === window) showModePicker(popup);
