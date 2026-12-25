'use strict';

import { showModePicker } from './mode.mjs';

const elements = {
    close: document.getElementById('close'),
    choose: document.getElementById('choose-files'),
    files: document.getElementById('files'),
    status: document.getElementById('status'),
    inventory: document.getElementById('inventory'),
    surfaceSelections: document.getElementById('surface-selections'),
    surfaceSelectionList: document.getElementById('surface-selection-list'),
    removeDialog: document.getElementById('remove-confirm'),
    removeName: document.getElementById('remove-package-name'),
    removeCancel: document.getElementById('remove-cancel'),
    removeConfirm: document.getElementById('remove-confirm-button'),
};

let port;
let nextRequestId = 0;
let pending = new Map();
let busy = false;
let pendingRemoval = null;
const bindingQueue = [];
const bindingWaiters = [];
let activeSurfaceNonce = null;

window.addEventListener('message', (event) => {
    const data = event.data;
    if (
        event.source !== parent ||
        event.origin !== 'https://playentry.org' ||
        !data ||
        typeof data !== 'object' ||
        Array.isArray(data) ||
        Object.keys(data).length !== 2 ||
        typeof data.surfaceNonce !== 'string' ||
        !/^[0-9a-f-]{36}$/.test(data.surfaceNonce)
    )
        return;
    if (data.kind === 'entryroot/surface-visible' && data.surfaceNonce === activeSurfaceNonce) {
        activeSurfaceNonce = null;
        return;
    }
    if (data.kind !== 'entryroot/host-bind') return;
    const waiter = bindingWaiters.shift();
    if (waiter) {
        if (waiter.timer) clearTimeout(waiter.timer);
        waiter.resolve(data.surfaceNonce);
    } else {
        bindingQueue.push(data.surfaceNonce);
    }
});

// 처음 열린 목록과 검토 화면에서 돌아온 목록은 서로 다른 경로로 인증된다.
function nextSurfaceNonce(timeout = 0) {
    if (bindingQueue.length) return Promise.resolve(bindingQueue.shift());
    return new Promise((resolve) => {
        const waiter = { resolve, timer: null };
        bindingWaiters.push(waiter);
        if (timeout > 0) {
            waiter.timer = setTimeout(() => {
                const index = bindingWaiters.indexOf(waiter);
                if (index >= 0) bindingWaiters.splice(index, 1);
                resolve(null);
            }, timeout);
        }
    });
}

async function initialInventory() {
    if (parent !== window)
        parent.postMessage(
            {
                kind: 'entryroot/surface-listening',
            },
            'https://playentry.org',
        );
    let surfaceNonce = await nextSurfaceNonce(100);
    for (;;) {
        try {
            return {
                inventory: await request('INDEX_HELLO', { surfaceNonce }),
                surfaceNonce,
            };
        } catch (error) {
            if (error.code !== 'AUTH_HOST_BINDING_REQUIRED') throw error;
            surfaceNonce = await nextSurfaceNonce();
        }
    }
}

function request(type, payload = {}) {
    if (!port) return Promise.reject(new Error('FOUNDATION_CONNECTION_UNAVAILABLE'));
    const requestId = String(++nextRequestId);
    return new Promise((resolve, reject) => {
        pending.set(requestId, { resolve, reject });
        port.postMessage({ requestId, type, payload });
    });
}

function connect() {
    port = chrome.runtime.connect({ name: 'entryroot.embedded' });
    port.onMessage.addListener((message) => {
        const waiter = message && pending.get(message.requestId);
        if (!waiter) return;
        pending.delete(message.requestId);
        if (message.ok) waiter.resolve(message.result);
        else
            waiter.reject(
                Object.assign(new Error(message.code || 'FOUNDATION_REQUEST_FAILED'), {
                    code: message.code,
                }),
            );
    });
    port.onDisconnect.addListener(() => {
        port = null;
        for (const waiter of pending.values()) waiter.reject(new Error('FOUNDATION_CONNECTION_LOST'));
        pending = new Map();
        busy = false;
        pendingRemoval = null;
        if (elements.removeDialog.open) elements.removeDialog.close();
        elements.close.disabled = true;
        elements.choose.disabled = true;
        elements.status.textContent = '연결이 끊어졌습니다. 화면을 닫고 다시 열어 주세요.';
    });
}

function card(item, resultCoordinate, resultLabel) {
    const row = document.createElement('li');
    const thumbnail = document.createElement('div');
    thumbnail.className = 'plugin-thumbnail';

    const body = document.createElement('div');
    body.className = 'plugin-body';
    const heading = document.createElement('h3');
    heading.textContent = item.name || '확인할 수 없는 플러그인';
    const coordinate = document.createElement('p');
    coordinate.className = 'muted coordinate';
    coordinate.textContent =
        item.packageId && item.version
            ? `${item.packageId}@${item.version}`
            : '패키지 정보를 확인할 수 없습니다.';
    const state = document.createElement('p');
    state.className = 'plugin-state';
    state.textContent =
        `${item.packageId}@${item.version}` === resultCoordinate ? resultLabel : item.stateLabel;
    if (item.code && item.removable) {
        const mode = item.code.page ? '페이지 직접 접근' : '격리 실행';
        state.textContent =
            mode +
            ' · ' +
            (item.code.needsReview
                ? '다시 검토 필요'
                : !item.code.enabled
                  ? '꺼짐'
                  : item.code.available
                    ? '켜짐'
                    : '크롬 허용 대기 중');
    }
    body.append(heading, coordinate, state);

    if (item.diagnosticCode) {
        const diagnostic = document.createElement('code');
        diagnostic.textContent = item.diagnosticCode;
        body.append(diagnostic);
    }
    const actions = document.createElement('div');
    actions.className = 'plugin-actions';
    if (item.reviewable) {
        const button = document.createElement('button');
        button.className = 'secondary-button';
        button.type = 'button';
        button.textContent = '검토';
        button.dataset.candidateId = item.candidateId;
        button.dataset.focusCoordinate = `${item.packageId}@${item.version}`;
        button.addEventListener('click', openReview);
        actions.append(button);
    }
    if (item.code && item.removable && !item.code.needsReview) {
        const toggle = document.createElement('button');
        toggle.className = 'secondary-button';
        toggle.type = 'button';
        toggle.textContent = item.code.enabled ? '끄기' : '켜기';
        toggle.setAttribute('aria-label', item.name + ' ' + toggle.textContent);
        toggle.addEventListener('click', async (event) => {
            if (!event.isTrusted || !navigator.userActivation.isActive || busy) return;
            busy = true;
            toggle.disabled = elements.choose.disabled = true;
            try {
                render(
                    await request('TOGGLE_CODE', {
                        candidateId: item.candidateId,
                        enabled: !item.code.enabled,
                    }),
                );
            } catch {
                elements.status.textContent = '설정을 바꾸지 못했습니다. 목록을 다시 열어 주세요.';
                toggle.disabled = false;
            } finally {
                busy = elements.choose.disabled = false;
            }
        });
        actions.append(toggle);
    }
    if (item.removable) {
        const button = document.createElement('button');
        button.className = 'secondary-button';
        button.type = 'button';
        button.textContent = '제거';
        button.title = '확장 내부 플러그인 목록에서 제거';
        button.setAttribute('aria-label', `${item.name || '확인할 수 없는 플러그인'} 제거`);
        button.dataset.coordinate = item.coordinate;
        button.addEventListener('click', openRemove);
        actions.append(button);
    }
    if (actions.childElementCount) body.append(actions);
    row.append(thumbnail, body);
    return row;
}

async function changeSurfaceSelection(event) {
    if (!event.isTrusted || busy) return;
    const select = event.currentTarget;
    const choices = select.entryrootChoices || [];
    const choice = select.value === '' ? null : choices[Number(select.value)] || null;
    if (!choice) return;
    busy = true;
    elements.choose.disabled = true;
    for (const field of elements.surfaceSelectionList.querySelectorAll('select')) {
        field.disabled = true;
    }
    try {
        const selection = {
            slot: select.dataset.slot,
            native: false,
            coordinate: choice.coordinate,
            contributionId: choice.contributionId,
            sourceDigest: choice.sourceDigest,
        };
        render(await request('SELECT_SURFACE', { selection }));
        elements.status.textContent = `${choice.label} 편집 영역을 사용합니다.`;
    } catch (error) {
        elements.status.textContent =
            error.code === 'SURFACE_SELECTION_STALE'
                ? '선택할 플러그인이 바뀌었습니다. 목록을 다시 확인해 주세요.'
                : '편집 영역 선택을 저장하지 못했습니다.';
    } finally {
        elements.choose.disabled = false;
        busy = false;
    }
}

function renderSurfaceSelections(slots) {
    const groupChoiceCount = new Map();
    for (const slot of slots || []) {
        const group = slot.group || slot.slot;
        groupChoiceCount.set(group, (groupChoiceCount.get(group) || 0) + slot.choices.length);
    }
    const visible = (slots || []).filter(
        (slot) => slot.choices.length && groupChoiceCount.get(slot.group || slot.slot) > 1,
    );
    elements.surfaceSelections.hidden = visible.length === 0;
    elements.surfaceSelectionList.replaceChildren(
        ...visible.map((slot) => {
            const row = document.createElement('label');
            const title = document.createElement('span');
            title.textContent = slot.label;
            const select = document.createElement('select');
            select.dataset.slot = slot.slot;
            select.setAttribute('aria-label', `${slot.label} 편집 영역`);
            const choices = slot.choices;
            select.entryrootChoices = choices;
            if (!slot.selected) {
                const placeholder = document.createElement('option');
                placeholder.value = '';
                placeholder.textContent = '다른 편집 영역 사용 중';
                placeholder.disabled = true;
                placeholder.hidden = true;
                placeholder.selected = true;
                select.append(placeholder);
            }
            select.append(
                ...choices.map((choice, index) => {
                    const option = document.createElement('option');
                    option.value = String(index);
                    option.textContent = choice.label;
                    if (
                        slot.selected &&
                        choice.coordinate === slot.selected.coordinate &&
                        choice.contributionId === slot.selected.contributionId &&
                        choice.sourceDigest === slot.selected.sourceDigest
                    )
                        option.selected = true;
                    return option;
                }),
            );
            select.addEventListener('change', changeSurfaceSelection);
            row.append(title, select);
            return row;
        }),
    );
}

function render(result) {
    const resultCoordinate = sessionStorage.getItem('entryroot.resultCoordinate');
    const resultLabel = sessionStorage.getItem('entryroot.resultLabel');
    const resultMessage = sessionStorage.getItem('entryroot.resultMessage');
    sessionStorage.removeItem('entryroot.resultCoordinate');
    sessionStorage.removeItem('entryroot.resultLabel');
    sessionStorage.removeItem('entryroot.resultMessage');
    elements.inventory.replaceChildren(
        ...result.items.map((item) => card(item, resultCoordinate, resultLabel)),
    );
    document.getElementById('code-permission').hidden = !result.items.some(
        (item) => item.code?.page && !item.code.available && (item.reviewable || item.code.enabled),
    );
    renderSurfaceSelections(result.surfaceSlots || []);
    if (resultMessage) elements.status.textContent = resultMessage;
    else if (result.message) elements.status.textContent = result.message;
    else if (!result.items.length) {
        elements.status.textContent = '불러온 플러그인이 없습니다. .erp 파일을 불러와 주세요.';
    } else {
        elements.status.textContent = `${result.items.length}개 플러그인을 확인했습니다.`;
    }
    const focusCoordinate = sessionStorage.getItem('entryroot.focusCoordinate');
    let restoredFocus = false;
    if (focusCoordinate) {
        sessionStorage.removeItem('entryroot.focusCoordinate');
        const target = [...elements.inventory.querySelectorAll('[data-focus-coordinate]')].find(
            (button) => button.dataset.focusCoordinate === focusCoordinate,
        );
        if (target) {
            target.focus();
            restoredFocus = true;
        }
    }
    return restoredFocus;
}

function trapTab(event) {
    if (event.key !== 'Tab') return;
    const scope = elements.removeDialog.open ? elements.removeDialog : document;
    const buttons = [...scope.querySelectorAll('button, input, select, summary, a[href]')].filter(
        (button) =>
            button.tabIndex >= 0 &&
            !button.matches(':disabled, [hidden]') &&
            button.getClientRects().length &&
            button.checkVisibility?.({ visibilityProperty: true }) !== false,
    );
    if (!buttons.length) return;
    const first = buttons[0];
    const last = buttons[buttons.length - 1];
    if (
        buttons.length === 1 ||
        (event.shiftKey && document.activeElement === first) ||
        (!event.shiftKey && document.activeElement === last)
    ) {
        event.preventDefault();
        (event.shiftKey ? last : first).focus();
    }
}

function bytesToBase64(buffer) {
    const bytes = new Uint8Array(buffer);
    let binary = '';
    const chunkSize = 32768;
    for (let offset = 0; offset < bytes.length; offset += chunkSize) {
        binary += String.fromCharCode(...bytes.subarray(offset, offset + chunkSize));
    }
    return btoa(binary);
}

// 파일 선택은 검토 대상을 만든다. 설치는 검토 화면에서 별도로 승인한다.
async function chooseFiles(event) {
    if (!event.isTrusted || !navigator.userActivation.isActive || busy) return;

    elements.files.click();
}

export async function stageFiles(files) {
    if (busy || !files?.length || !port) return false;
    busy = true;
    elements.choose.disabled = true;
    const failures = [];
    try {
        for (const file of files) {
            elements.status.textContent = `${file.name}을 확인하고 있습니다.`;
            try {
                const buffer = await file.arrayBuffer();
                render(
                    await request('IMPORT_FILE', {
                        name: file.name,
                        size: file.size,
                        base64: bytesToBase64(buffer),
                    }),
                );
            } catch (error) {
                const reason =
                    error.code === 'LITE_BLOCKS_ONLY'
                        ? '라이트 모드에서는 데이터형 블록 모음만 불러올 수 있습니다. 다른 플러그인은 일반 모드에서 설치하세요.'
                        : error.code || '불러올 수 없음';
                failures.push(`${file.name}: ${reason}`);
            }
        }
        if (failures.length) elements.status.textContent = failures.join(' · ');
        return !failures.length;
    } finally {
        elements.files.value = '';
        elements.choose.disabled = !port;
        busy = false;
    }
}

async function openReview(event) {
    if (busy) return;
    const button = event.currentTarget;
    button.disabled = true;
    try {
        const result = await request('OPEN_REVIEW', { candidateId: button.dataset.candidateId });
        sessionStorage.setItem('entryroot.focusCoordinate', button.dataset.focusCoordinate);
        location.assign(result.reviewUrl);
    } catch (error) {
        elements.status.textContent =
            error.code === 'REVIEW_STALE'
                ? '목록이 바뀌었습니다. 다시 불러와 주세요.'
                : '검토 정보를 준비하지 못했습니다.';
        button.disabled = false;
    }
}

function openRemove(event) {
    if (!event.isTrusted || !navigator.userActivation.isActive || busy) return;
    const button = event.currentTarget;
    pendingRemoval = {
        button,
        coordinate: button.dataset.coordinate,
        name: button.getAttribute('aria-label')?.replace(/ 제거$/, '') || '이 플러그인',
    };
    elements.removeName.textContent = pendingRemoval.name;
    elements.removeDialog.showModal();
    elements.removeCancel.focus({ preventScroll: true });
}

function cancelRemoval() {
    const button = pendingRemoval?.button;
    pendingRemoval = null;
    if (elements.removeDialog.open) elements.removeDialog.close();
    if (button?.isConnected) button.focus();
}

async function confirmRemoval(event) {
    if (!event.isTrusted || !navigator.userActivation.isActive || busy || !pendingRemoval) return;
    const { button, coordinate } = pendingRemoval;
    pendingRemoval = null;
    elements.removeDialog.close();
    busy = true;
    button.disabled = true;
    elements.choose.disabled = true;
    try {
        render(await request('REMOVE_PACKAGE', { coordinate }));
        elements.choose.focus();
    } catch (error) {
        elements.status.textContent =
            error.code === 'ERP_PACKAGE_NOT_INSTALLED'
                ? '이미 제거된 플러그인입니다. 목록을 다시 열어 주세요.'
                : '플러그인을 제거하지 못했습니다.';
        button.disabled = false;
    } finally {
        elements.choose.disabled = false;
        busy = false;
    }
}

async function close() {
    if (busy) return;
    await request('CLOSE_UI').catch(() => {});
}

document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && elements.removeDialog.open) {
        event.preventDefault();
        cancelRemoval();
    } else if (event.key === 'Escape') void close();
    else trapTab(event);
});
elements.close.addEventListener('click', close);
elements.choose.addEventListener('click', chooseFiles);
elements.files.addEventListener('change', () => stageFiles([...elements.files.files]));
elements.removeCancel.addEventListener('click', cancelRemoval);
elements.removeConfirm.addEventListener('click', confirmRemoval);
elements.removeDialog.addEventListener('cancel', (event) => {
    event.preventDefault();
    cancelRemoval();
});

try {
    connect();
    const initial = await initialInventory();
    showModePicker(document.getElementById('editor-mode'), initial.inventory.editorMode);
    document.getElementById('creator').hidden = false;
    if (initial.inventory.editorMode === 'lite') {
        document.getElementById('file-help').textContent =
            '내 블록을 만들거나 .erp 블록 모음을 불러온 뒤 검토하고 설치하세요.';
    }
    const restoredFocus = render(initial.inventory);
    elements.close.disabled = false;
    elements.choose.disabled = false;
    if (initial.surfaceNonce) {
        activeSurfaceNonce = initial.surfaceNonce;
        parent.postMessage(
            {
                kind: 'entryroot/surface-ready',
                surfaceNonce: activeSurfaceNonce,
            },
            'https://playentry.org',
        );
    } else if (!restoredFocus) {
        elements.close.focus();
    }
} catch {
    elements.choose.disabled = true;
    elements.status.textContent = '플러그인 목록을 확인할 수 없습니다.';
}
