'use strict';

const BUTTON_ID = 'entryroot-plugin-manager-button';
const STYLE_ID = 'entryroot-plugin-manager-host-style';
const SURFACE_ID = 'entryroot-plugin-manager-surface';
const ERROR_ID = 'entryroot-plugin-manager-error';
const MANAGER_TIMEOUT_MS = 10000;

const MANAGER_REOPEN_GAP_MS = 30000;
const MANAGER_OPEN_FAILED = 'EntryRoot를 열 수 없습니다. 작업을 저장한 뒤 편집기를 새로 고쳐 주세요.';
const MANAGER_LOST = 'EntryRoot 연결이 자꾸 끊어집니다. 잠시 뒤 창을 다시 열어 주세요.';
const ENTRY_FILE_INPUT = '#common_srch input[type="file"][accept=".ent"]';
const ENTRY_BLOCK_CATEGORY_ANCHOR = '#entryCategorystart';
const PRESENTATION_SETTLE_MS = 400;
const PRESENTATION_RETRY_MS = 800;
const PRESENTATION_RETRY_MAX_MS = 4000;
const PRESENTATION_RETRY_LIMIT = 5;
const PLUGIN_PROGRESS_DELAY_MS = 120;
const PLUGIN_PROGRESS_MAX_MS = 9000;

const PLUGIN_PROGRESS_PRESENTING_MAX_MS = 60000;
const PLUGIN_PROGRESS_SHOW = 'entryroot/plugin-progress-show';
const PLUGIN_PROGRESS_HIDE = 'entryroot/plugin-progress-hide';
const MANAGER_PROGRESS_SHOW = 'entryroot/manager-progress-show';
const MANAGER_PROGRESS_HIDE = 'entryroot/manager-progress-hide';
const PLUGIN_PRESENTATION_START = 'entryroot/plugin-presentation-start';
const PLUGIN_PRESENTATION_END = 'entryroot/plugin-presentation-end';
const PACKAGE_ICON_URL = chrome.runtime.getURL('entry/plugin-package-on.svg');

let port;
let nextRequestId = 0;
let pending = new Map();
let hostPromise;
let presentedCategoryCount = 0;

let presentationStanding = false;
let ensureScheduled = false;
let presentationTimer = null;
let priorFocus = null;
let priorBodyInert = null;
let openingSurface = null;
let managerOpening = false;
let managerReopenedAt = -Infinity;
let errorReturnFocus = null;
let errorBodyInert = null;
let contextInvalid = false;
let observer = null;
let pluginProgressTimer = null;
let pluginProgressHideTimer = null;
let pluginProgressLimitTimer = null;
let pluginProgressVisible = false;
let pluginPresentationRunning = false;
let pluginPresentationRetrying = false;
let pluginProgressShownForProject = false;
let entryLoadVisible = false;
let entryLoadElement = null;
let handoverPending = false;
let handoverPresentationSeen = false;

function hidePluginProgress() {
    clearTimeout(pluginProgressTimer);
    clearTimeout(pluginProgressHideTimer);
    clearTimeout(pluginProgressLimitTimer);
    pluginProgressTimer = null;
    pluginProgressHideTimer = null;
    pluginProgressLimitTimer = null;
    if (pluginProgressVisible) window.dispatchEvent(new Event(PLUGIN_PROGRESS_HIDE));
    pluginProgressVisible = false;
}

function startPluginProgress() {
    if (!document.querySelector('#entryCodeTab.entryTabSelected')) return;
    clearTimeout(pluginProgressHideTimer);
    pluginProgressHideTimer = null;
    if (pluginProgressVisible) return;
    if (pluginProgressShownForProject) return;
    clearTimeout(pluginProgressTimer);
    pluginProgressTimer = setTimeout(() => {
        pluginProgressTimer = null;
        showPluginProgress();
    }, PLUGIN_PROGRESS_DELAY_MS);
}

function showPluginProgress() {
    if (
        contextInvalid ||
        pluginProgressShownForProject ||
        !document.querySelector(ENTRY_BLOCK_CATEGORY_ANCHOR) ||
        !document.querySelector('#entryCodeTab.entryTabSelected')
    )
        return false;
    window.dispatchEvent(new Event(PLUGIN_PROGRESS_SHOW));
    pluginProgressVisible = true;
    pluginProgressShownForProject = true;

    pluginProgressLimitTimer = setTimeout(limitPluginProgress, PLUGIN_PROGRESS_MAX_MS);
    return true;
}

function limitPluginProgress() {
    pluginProgressLimitTimer = null;
    if (!pluginPresentationRunning && !pluginPresentationRetrying) {
        hidePluginProgress();
        return;
    }
    pluginProgressLimitTimer = setTimeout(
        hidePluginProgress,
        PLUGIN_PROGRESS_PRESENTING_MAX_MS - PLUGIN_PROGRESS_MAX_MS,
    );
}

function continueEntryLoadProgress() {
    entryLoadElement = visibleEntryLoadModal();
    const visible = Boolean(entryLoadElement);
    const closed = entryLoadVisible && !visible;
    entryLoadVisible = visible;
    if (
        !closed ||
        pluginProgressVisible ||
        presentedCategoryCount < 1 ||
        document.querySelectorAll('[id^="entryCategoryerplugin_"]').length >= presentedCategoryCount
    )
        return;
    if (!showPluginProgress()) return;
    handoverPending = true;
    handoverPresentationSeen = false;
    clearTimeout(presentationTimer);
    presentationTimer = null;
    schedulePresentation(0);
}

function settleHandover(startedAfterHandover) {
    if (!startedAfterHandover || !handoverPending) return;
    handoverPending = false;
    if (!handoverPresentationSeen) finishPluginProgress();
}

function finishPluginProgress() {
    clearTimeout(pluginProgressTimer);
    pluginProgressTimer = null;
    if (pluginProgressVisible) {
        clearTimeout(pluginProgressHideTimer);

        pluginProgressHideTimer = setTimeout(hidePluginProgress, 250);
    }
}

function isContextInvalidError(error) {
    return String(error?.message || error || '').includes('Extension context invalidated');
}

function contextInvalidError() {
    return Object.assign(new Error('FOUNDATION_CONTEXT_INVALIDATED'), {
        code: 'FOUNDATION_CONTEXT_INVALIDATED',
    });
}

function stopInvalidContext(error) {
    if (contextInvalid) return;
    contextInvalid = true;
    pluginPresentationRunning = false;
    pluginPresentationRetrying = false;
    hidePluginProgress();
    observer?.disconnect();
    ensureScheduled = false;
    clearTimeout(presentationTimer);
    presentationTimer = null;
    port = null;
    hostPromise = null;
    presentedCategoryCount = 0;
    presentationStanding = false;
    const failure = contextInvalidError();
    if (error) failure.cause = error;
    for (const waiter of pending.values()) waiter.reject(failure);
    pending = new Map();
    closeSurface(failure);
    document.documentElement.dataset.entryrootPresentationCode = failure.code;
}

function connect() {
    if (contextInvalid) throw contextInvalidError();
    if (port) return port;
    let connection;
    try {
        connection = chrome.runtime.connect({
            name: activeMode === 'lite' ? 'entryroot.lite-host' : 'entryroot.host',
        });
    } catch (error) {
        if (isContextInvalidError(error)) stopInvalidContext(error);
        throw error;
    }
    port = connection;
    connection.onMessage.addListener((message) => {
        if (message?.kind === 'entryroot/project-presentation-start') {
            handoverPresentationSeen = true;
            pluginPresentationRunning = true;
            startPluginProgress();
            window.dispatchEvent(new Event(PLUGIN_PRESENTATION_START));
            return;
        }
        if (message?.kind === 'entryroot/project-presentation-end') {
            pluginPresentationRunning = false;
            finishPluginProgress();
            window.dispatchEvent(new Event(PLUGIN_PRESENTATION_END));
            return;
        }
        if (message?.kind === 'entryroot/code-task') {
            globalThis.__entryRootIsolatedCode?.run(message.job, (job) =>
                request('HOST_CODE_APPLY', { coordinate: job.coordinate, grant: job.grant }),
            );
            return;
        }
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
    connection.onDisconnect.addListener(() => {
        if (port !== connection) return;
        let disconnectMessage = '';
        try {
            disconnectMessage = chrome.runtime.lastError?.message || '';
        } catch {}
        const interrupted = !managerOpening && Boolean(document.getElementById(SURFACE_ID));
        const returnFocus = priorFocus;
        if (isContextInvalidError(disconnectMessage)) {
            stopInvalidContext(new Error(disconnectMessage));
            if (interrupted) showHostError(returnFocus);
            return;
        }
        port = null;
        hostPromise = null;
        if (!presentationStanding) presentedCategoryCount = 0;
        pluginPresentationRunning = false;
        pluginPresentationRetrying = false;
        hidePluginProgress();
        for (const waiter of pending.values()) {
            waiter.reject(new Error('FOUNDATION_CONNECTION_LOST'));
        }
        pending = new Map();
        closeSurface(new Error('FOUNDATION_CONNECTION_LOST'));
        if (!interrupted) return;
        const now = Date.now();
        if (now - managerReopenedAt < MANAGER_REOPEN_GAP_MS) {
            showHostError(returnFocus, MANAGER_LOST);
            return;
        }
        managerReopenedAt = now;
        void openManager(returnFocus);
    });
    return connection;
}

let activeMode;
function request(type, payload = {}) {
    if (!activeMode && typeof entryRootEditorStart !== 'undefined') {
        let timer;
        const startup = entryRootEditorStart;
        const ready =
            type === 'HOST_OPEN'
                ? Promise.race([
                      startup,
                      new Promise((resolve) => {
                          timer = setTimeout(resolve, MANAGER_TIMEOUT_MS);
                      }),
                  ])
                : startup;
        return ready
            .then((mode) => {
                if (mode !== 'lite' && mode !== 'normal') throw new Error('FOUNDATION_START_FAILED');
                activeMode = mode;
                return request(type, payload);
            })
            .finally(() => clearTimeout(timer));
    }
    let timer;
    const response = new Promise((resolve, reject) => {
        let connection;
        try {
            connection = connect();
        } catch (error) {
            if (isContextInvalidError(error)) stopInvalidContext(error);
            reject(contextInvalid ? contextInvalidError() : error);
            return;
        }
        const requestId = String(++nextRequestId);
        pending.set(requestId, { resolve, reject });
        if (type === 'HOST_OPEN') {
            timer = setTimeout(() => {
                if (pending.delete(requestId)) reject(new Error('FOUNDATION_OPEN_TIMEOUT'));
            }, MANAGER_TIMEOUT_MS);
        }
        try {
            connection.postMessage({ requestId, type, payload });
        } catch (error) {
            pending.delete(requestId);
            if (isContextInvalidError(error)) stopInvalidContext(error);
            else if (port === connection) {
                port = null;
                hostPromise = null;
            }
            reject(contextInvalid ? contextInvalidError() : error);
        }
    });
    return timer === undefined ? response : response.finally(() => clearTimeout(timer));
}

let helloInFlight = false;
let helloAgain = false;

function visibleEntryLoadModal() {
    return (
        [...(document.body?.querySelectorAll('[class*="modal_progress__"]') || [])].find(
            (element) => element.getClientRects().length,
        ) || null
    );
}

function entryLoadInProgress() {
    return Boolean(visibleEntryLoadModal());
}

function ensureHost() {
    if (!hostPromise) {
        helloInFlight = true;
        hostPromise = request('HOST_HELLO')
            .then((result) => {
                if (Number.isInteger(result?.presentationCount)) {
                    presentedCategoryCount = result.presentationCount;
                }
                document.documentElement.dataset.entryrootPresentationCode =
                    typeof result?.presentationCode === 'string' ? result.presentationCode : '';
                presentationStanding = result?.presentation === 'PRESENTED';
                if (result?.presentation === 'NOT_READY') hostPromise = null;
                return result;
            })
            .catch((error) => {
                document.documentElement.dataset.entryrootPresentationCode =
                    typeof error?.code === 'string'
                        ? error.code
                        : typeof error?.message === 'string'
                          ? error.message
                          : 'HOST_REQUEST_FAILED';
                hostPromise = null;
                throw error;
            })
            .finally(() => {
                helloInFlight = false;
                if (helloAgain) {
                    helloAgain = false;
                    schedulePresentation();
                }
            });
    }
    return hostPromise;
}

// 엔트리가 작품을 교체하는 동안에는 이전 문서의 표시 요청을 다시 보내지 않는다.
function schedulePresentation(delay = PRESENTATION_SETTLE_MS, attempt = 0) {
    const pictureSelected = Boolean(document.querySelector('#entryPictureTab.entryTabSelected'));
    if (contextInvalid || (!pictureSelected && !document.querySelector(ENTRY_BLOCK_CATEGORY_ANCHOR))) return;
    const currentCategoryCount = document.querySelectorAll('[id^="entryCategoryerplugin_"]').length;
    if (currentCategoryCount > presentedCategoryCount) {
        presentedCategoryCount = currentCategoryCount;
    }
    if (
        (hostPromise || presentationStanding) &&
        (pictureSelected || currentCategoryCount >= presentedCategoryCount)
    ) {
        clearTimeout(presentationTimer);
        presentationTimer = null;
        return;
    }

    if (presentationTimer !== null) return;
    presentationTimer = setTimeout(() => {
        presentationTimer = null;
        const pictureStillSelected = Boolean(document.querySelector('#entryPictureTab.entryTabSelected'));
        if (contextInvalid || (!pictureStillSelected && !document.querySelector(ENTRY_BLOCK_CATEGORY_ANCHOR)))
            return;
        const settledCategoryCount = document.querySelectorAll('[id^="entryCategoryerplugin_"]').length;
        if (
            (hostPromise || presentationStanding) &&
            (pictureStillSelected || settledCategoryCount >= presentedCategoryCount)
        )
            return;
        if (!pictureStillSelected && entryLoadInProgress()) return;
        if (helloInFlight) {
            helloAgain = true;
            return;
        }
        if (!pictureStillSelected && settledCategoryCount < presentedCategoryCount) {
            hostPromise = null;
            presentationStanding = false;
        }
        const startedAfterHandover = handoverPending;
        void ensureHost()
            .then((result) => {
                if (result?.presentation === 'NOT_READY' && attempt < PRESENTATION_RETRY_LIMIT) {
                    pluginPresentationRetrying = true;
                    if (pluginProgressVisible) {
                        clearTimeout(pluginProgressHideTimer);
                        pluginProgressHideTimer = null;
                    }
                    schedulePresentation(
                        Math.min(PRESENTATION_RETRY_MS * 2 ** attempt, PRESENTATION_RETRY_MAX_MS),
                        attempt + 1,
                    );
                    return;
                }
                if (pluginPresentationRetrying) {
                    pluginPresentationRetrying = false;
                    finishPluginProgress();
                }
                settleHandover(startedAfterHandover);
            })
            .catch(() => {
                pluginPresentationRetrying = false;
                settleHandover(startedAfterHandover);
            });
    }, delay);
}

function closeSurface(error) {
    openingSurface?.abort(error || new Error('FOUNDATION_SURFACE_CLOSED'));
    document.getElementById(SURFACE_ID)?.remove();
    if (priorBodyInert !== null && document.body) document.body.inert = priorBodyInert;
    priorBodyInert = null;
    if (priorFocus?.isConnected) priorFocus.focus();
    else if (priorFocus?.id === BUTTON_ID) document.getElementById(BUTTON_ID)?.focus();
    priorFocus = null;
}

function closeHostError() {
    document.getElementById(ERROR_ID)?.remove();
    if (errorBodyInert !== null && document.body) document.body.inert = errorBodyInert;
    errorBodyInert = null;
    if (errorReturnFocus?.isConnected) errorReturnFocus.focus();
    errorReturnFocus = null;
}

function showHostError(returnFocus, text = MANAGER_OPEN_FAILED) {
    closeHostError();
    errorReturnFocus = returnFocus?.isConnected ? returnFocus : document.activeElement;
    const curtain = document.createElement('div');
    curtain.id = ERROR_ID;
    curtain.setAttribute('role', 'alertdialog');
    curtain.setAttribute('aria-modal', 'true');
    curtain.setAttribute('aria-labelledby', `${ERROR_ID}-title`);
    curtain.setAttribute('aria-describedby', `${ERROR_ID}-message`);
    const dialog = document.createElement('section');
    const title = document.createElement('h2');
    title.id = `${ERROR_ID}-title`;
    title.textContent = 'EntryRoot 플러그인';
    const message = document.createElement('p');
    message.id = `${ERROR_ID}-message`;
    message.textContent = text;
    const confirm = document.createElement('button');
    confirm.type = 'button';
    confirm.textContent = '확인';
    confirm.addEventListener('click', closeHostError, { once: true });
    dialog.append(title, message, confirm);
    curtain.append(dialog);
    document.documentElement.appendChild(curtain);
    if (document.body) {
        errorBodyInert = document.body.inert;
        document.body.inert = true;
    }
    confirm.focus();
}

function popupIcons() {
    const icons = {};
    for (const sheet of document.styleSheets || []) {
        let rules;
        try {
            rules = sheet.cssRules;
        } catch {
            continue;
        }
        for (const rule of rules) {
            const match = /\.imbtn_pop_(close|back)__/.exec(rule.selectorText || '');
            if (!match || icons[match[1]]) continue;
            const value = rule.style?.backgroundImage;
            if (value?.length > 2048) continue;
            const src = /^url\("(data:image\/(?:svg\+xml|png);base64,[a-zA-Z0-9+/]+=*)"\)$/.exec(value)?.[1];
            if (src) icons[match[1]] = src;
            if (icons.close && icons.back) return icons;
        }
    }
    return icons;
}

function openSurface(url, surfaceNonce, returnFocus) {
    if (document.getElementById(SURFACE_ID)) return Promise.resolve();
    if (!/^[0-9a-f-]{36}$/.test(surfaceNonce || '')) {
        throw new Error('FOUNDATION_SURFACE_BINDING_INVALID');
    }
    const targetOrigin = new URL(url).origin;
    priorFocus = returnFocus?.isConnected ? returnFocus : document.activeElement;
    const surface = document.createElement('div');
    surface.id = SURFACE_ID;
    surface.setAttribute('role', 'dialog');
    surface.setAttribute('aria-modal', 'true');
    surface.setAttribute('aria-label', 'EntryRoot 플러그인');
    surface.style.cssText = [
        'position:fixed',
        'inset:0',
        'z-index:9991',
        'margin:0',
        'padding:0',
        'background:#ecf8ff',
        'display:none',
    ].join(';');
    const frame = document.createElement('iframe');
    frame.title = 'EntryRoot 플러그인';
    frame.tabIndex = -1;
    frame.src = url;
    frame.style.cssText = [
        'display:block',
        'width:100%',
        'height:100%',
        'border:0',
        'background:#ecf8ff',
    ].join(';');
    let icons;
    frame.addEventListener('load', () => {
        if (!surface.isConnected || frame.parentElement !== surface || !frame.contentWindow) return;
        icons ??= popupIcons();
        if (icons.close || icons.back)
            frame.contentWindow.postMessage({ kind: 'entryroot/popup-icons', icons }, targetOrigin);
    });
    const sendBinding = () => {
        if (!surface.isConnected || frame.parentElement !== surface || !frame.contentWindow) return;
        frame.contentWindow.postMessage(
            {
                kind: 'entryroot/host-bind',
                surfaceNonce,
            },
            targetOrigin,
        );
    };

    return new Promise((resolve, reject) => {
        const cleanup = () => {
            clearTimeout(timer);
            window.removeEventListener('message', onReady);
            frame.removeEventListener('error', onError);
        };
        const abort = (error) => {
            if (openingSurface?.surface !== surface) return;
            openingSurface = null;
            cleanup();
            surface.remove();
            reject(error);
        };
        const onError = () => abort(new Error('FOUNDATION_SURFACE_LOAD_FAILED'));
        const onReady = (event) => {
            const data = event.data;
            if (
                event.source !== frame.contentWindow ||
                event.origin !== targetOrigin ||
                !data ||
                typeof data !== 'object' ||
                Array.isArray(data)
            )
                return;
            if (Object.keys(data).length === 1 && data.kind === 'entryroot/surface-listening') {
                sendBinding();
                return;
            }
            if (
                Object.keys(data).length !== 2 ||
                data.kind !== 'entryroot/surface-ready' ||
                data.surfaceNonce !== surfaceNonce
            )
                return;
            openingSurface = null;
            cleanup();
            surface.style.display = 'block';
            if (document.body) {
                priorBodyInert = document.body.inert;
                document.body.inert = true;
            }

            frame.focus({ preventScroll: true });
            frame.contentWindow.postMessage(
                {
                    kind: 'entryroot/surface-visible',
                    surfaceNonce,
                },
                targetOrigin,
            );
            resolve();
        };
        const timer = setTimeout(
            () => abort(new Error('FOUNDATION_SURFACE_READY_TIMEOUT')),
            MANAGER_TIMEOUT_MS,
        );
        openingSurface = { surface, abort };
        frame.addEventListener('error', onError, { once: true });
        window.addEventListener('message', onReady);
        surface.appendChild(frame);
        document.documentElement.appendChild(surface);
    });
}

function syncManagerButton(button) {
    if (!button || button.disabled === managerOpening) return;
    button.disabled = managerOpening;
    if (managerOpening) button.setAttribute('aria-busy', 'true');
    else button.removeAttribute('aria-busy');
}

async function activate(event) {
    if (!event.isTrusted || managerOpening || document.getElementById(SURFACE_ID)) return;
    const button = event.target;
    if (
        button.tagName !== 'BUTTON' ||
        button !== document.getElementById(BUTTON_ID) ||
        button.parentElement !== document.querySelector(ENTRY_FILE_INPUT)?.parentElement
    )
        return;
    if (contextInvalid) {
        showHostError(button);
        return;
    }
    await openManager(button);
}

async function openManager(button) {
    managerOpening = true;
    syncManagerButton(document.getElementById(BUTTON_ID));
    let progressTimer = setTimeout(() => {
        progressTimer = null;
        window.dispatchEvent(new Event(MANAGER_PROGRESS_SHOW));
    }, PLUGIN_PROGRESS_DELAY_MS);
    try {
        for (let attempt = 0; ; attempt++) {
            try {
                const result = await request('HOST_OPEN');
                await openSurface(result.indexUrl, result.surfaceNonce, document.getElementById(BUTTON_ID));
                break;
            } catch (error) {
                if (attempt || contextInvalid || port) throw error;
            }
        }
    } catch {
        closeSurface();
        showHostError(document.getElementById(BUTTON_ID) || button);
    } finally {
        if (progressTimer === null) window.dispatchEvent(new Event(MANAGER_PROGRESS_HIDE));
        else clearTimeout(progressTimer);
        managerOpening = false;
        syncManagerButton(document.getElementById(BUTTON_ID));
    }
}

function ensureStyle() {
    if (document.getElementById(STYLE_ID)) return;
    const style = document.createElement('style');
    style.id = STYLE_ID;
    style.textContent = `
#${BUTTON_ID} {
    width: 32px;
    height: 32px;
    margin: 0 0 0 10px;
    padding: 0;
    border: 0;
    border-radius: 0;
    background-color: transparent;
    background-image: url("${PACKAGE_ICON_URL}");
    background-repeat: no-repeat;
    background-position: 50% 50%;
    background-size: 32px 32px;
    cursor: pointer;
}
#${BUTTON_ID}:focus-visible {
    border-radius: 4px;
    outline: 2px solid #fff;
    outline-offset: 2px;
}
#${BUTTON_ID}:disabled {
    cursor: progress;
}
#${ERROR_ID} {
    position: fixed;
    inset: 0;
    z-index: 10002;
    display: flex;
    align-items: center;
    justify-content: center;
    background: rgba(59, 59, 59, .7);
    font-family: NanumGothic, HelveticaNeue, AppleSDGothicNeo-Regular, sans-serif;
}
#${ERROR_ID} > section {
    width: 388px;
    height: 260px;
    overflow: hidden;
    border-radius: 4px;
    background: #fff;
    color: #2c313d;
    text-align: center;
}
#${ERROR_ID} h2 {
    height: 54px;
    margin: 0;
    background: #4f80ff;
    color: #fff;
    font-size: 20px;
    font-weight: 700;
    line-height: 54px;
}
#${ERROR_ID} p {
    height: 108px;
    margin: 0;
    padding: 28px 28px 0;
    font-size: 18px;
    font-weight: 700;
    line-height: 26px;
}
#${ERROR_ID} button {
    width: 146px;
    height: 48px;
    border: 1px solid #4f80ff;
    border-radius: 4px;
    background: #4f80ff;
    color: #fff;
    font-size: 14px;
    font-weight: 700;
}
`;
    (document.head || document.documentElement).appendChild(style);
}

// 편집기 탭이 다시 만들어지면 기존 플러그인 버튼의 연결도 확인한다.
function ensureButton() {
    if (contextInvalid) return false;

    schedulePresentation();
    const input = document.querySelector(ENTRY_FILE_INPUT);
    if (!input?.parentElement) return false;
    ensureStyle();
    let button = document.getElementById(BUTTON_ID);
    if (!button) {
        button = document.createElement('button');
        button.id = BUTTON_ID;
        button.type = 'button';
        button.title = '플러그인 파일 관리 (.erp)';
        button.setAttribute('aria-label', '플러그인 파일 관리 (.erp)');
        input.insertAdjacentElement('afterend', button);
    }
    if (button.tagName !== 'BUTTON' || button.parentElement !== input.parentElement) return false;
    syncManagerButton(button);
    return true;
}

function scheduleEnsure() {
    if (contextInvalid || ensureScheduled) return;
    ensureScheduled = true;
    requestAnimationFrame(() => {
        ensureScheduled = false;
        if (contextInvalid) return;
        continueEntryLoadProgress();
        ensureButton();
    });
}

chrome.runtime.onMessage.addListener((message, sender) => {
    if (contextInvalid) return;
    if (sender.id === chrome.runtime.id && message?.kind === 'entryroot/close-ui') {
        closeSurface();
    }
    if (sender.id === chrome.runtime.id && message?.kind === 'entryroot/block-refresh') {
        hostPromise = null;
        presentationStanding = false;
        schedulePresentation(0);
    }
});

const SVG_NAMESPACE = 'http://www.w3.org/2000/svg';
const onlyDrawingChanges = (records) =>
    records.every((record) => record.target?.namespaceURI === SVG_NAMESPACE);

observer = new MutationObserver((records) => {
    if (onlyDrawingChanges(records)) return;
    if (entryLoadElement && !entryLoadElement.isConnected && !contextInvalid) continueEntryLoadProgress();
    scheduleEnsure();
});
observer.observe(document.documentElement, { childList: true, subtree: true });
document.addEventListener(
    'change',
    (event) => {
        if (!(event.target instanceof Element) || !event.target.matches('input[type="file"][accept=".ent"]'))
            return;

        hidePluginProgress();
        pluginPresentationRetrying = false;
        pluginProgressShownForProject = false;
        handoverPending = false;
        hostPromise = null;
        presentationStanding = false;
        schedulePresentation();
    },
    true,
);
document.addEventListener(
    'click',
    (event) => {
        if (!(event.target instanceof Element)) return;

        if (event.target.id === BUTTON_ID) return activate(event);
        if (!event.target.closest('#entryPictureTab, #entryCodeTab')) return;

        setTimeout(() => schedulePresentation(0), 0);
    },
    true,
);
window.addEventListener('pagehide', hidePluginProgress);
scheduleEnsure();

void request('HOST_CODE_READY').catch(() => {});
