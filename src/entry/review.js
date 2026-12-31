'use strict';

const elements = {
    heading: document.getElementById('review-heading'),
    status: document.getElementById('review-status'),
    content: document.getElementById('review-details'),
    packageDetails: document.getElementById('package-details'),
    digestDetails: document.getElementById('digest-details'),
    exportTitle: document.getElementById('export-title'),
    exports: document.getElementById('export-list'),
    capabilityTitle: document.getElementById('capability-title'),
    capabilities: document.getElementById('capability-list'),
    capabilityIds: document.getElementById('capability-id-list'),
    costs: document.getElementById('cost-details'),
    deltaTitle: document.getElementById('delta-title'),
    delta: document.getElementById('delta-list'),
    reviewDigest: document.getElementById('review-digest'),
    back: document.getElementById('back'),
    confirm: document.getElementById('confirm'),
    pageConfirm: document.getElementById('page-confirm'),
    allowPage: document.getElementById('page-allow'),
    retry: document.getElementById('retry'),
};

let port;
let nextRequestId = 0;
let pending = new Map();
let review;
let committing = false;

function request(type, payload = {}) {
    if (!port) return Promise.reject(new Error('FOUNDATION_CONNECTION_UNAVAILABLE'));
    const requestId = String(++nextRequestId);
    return new Promise((resolve, reject) => {
        pending.set(requestId, { resolve, reject });
        port.postMessage({ requestId, type, payload });
    });
}

function appendDefinition(list, term, value) {
    const dt = document.createElement('dt');
    const dd = document.createElement('dd');
    dt.textContent = term;
    dd.textContent = value;
    list.append(dt, dd);
}

function renderList(list, rows) {
    list.replaceChildren(
        ...rows.map((text) => {
            const item = document.createElement('li');
            item.textContent = text;
            return item;
        }),
    );
}

function render(data) {
    review = data;
    const collisions = new Set(data.collisionIds || []);
    elements.status.textContent = data.confirmable
        ? `「${data.package.name}」 설치 전 내용을 확인해 주세요. 설치 단계에서는 작품을 변경하지 않습니다.`
        : '설치할 수 없습니다. 파일과 현재 작품을 확인해 주세요.';
    elements.content.hidden = false;

    elements.packageDetails.replaceChildren();
    appendDefinition(elements.packageDetails, '이름', data.package.name);
    appendDefinition(elements.packageDetails, 'ID', data.package.id);
    appendDefinition(elements.packageDetails, '버전', data.package.version);
    appendDefinition(elements.packageDetails, '현재 작품', data.targetLabel);

    const direct = data.kind === 'user-script';
    const code = direct || data.kind === 'isolated-code';
    document.getElementById('source-details').hidden = !code;
    if (code && !direct) {
        elements.status.textContent = '편집기와 분리된 환경에서 실행합니다. 사용할 기능과 코드를 확인하세요.';
        elements.exportTitle.textContent = '코드 플러그인 · 격리 실행';
        elements.capabilityTitle.textContent = '허용할 기능';
        elements.deltaTitle.textContent = '설치 후';
        renderList(elements.exports, ['편집기 페이지와 외부 네트워크에 직접 접근할 수 없습니다.']);
        const labels = {
            'editor.tab': '브라우저 탭 제목에 짧은 문구 추가',
            'project.summary': '처음 연 작품의 오브젝트·장면·함수·변수·리스트·신호 개수 읽기',
        };
        renderList(
            elements.capabilities,
            data.codePermissions.length ? data.codePermissions.map((id) => labels[id]) : ['요청한 기능 없음'],
        );
        renderList(elements.delta, [
            '편집기를 다시 열면 한 번 실행됩니다. 크롬 사용자 스크립트 권한은 필요 없습니다.',
            '이 버전을 켜면 같은 ID의 다른 버전은 꺼집니다.',
        ]);
        document.getElementById('source-text').textContent = data.code;
    } else if (direct) {
        elements.status.textContent = '이 파일에는 실행할 코드가 있습니다. 출처를 신뢰할 때만 설치하세요.';
        elements.exportTitle.textContent = '코드 플러그인 · 페이지 직접 접근';
        elements.capabilityTitle.textContent = '실행 범위';
        elements.deltaTitle.textContent = '설치 후';
        renderList(elements.exports, ['이 코드는 작품을 읽고 바꾸거나 외부로 보낼 수 있습니다.']);
        renderList(elements.capabilities, ['이 브라우저로 여는 모든 엔트리 편집기(' + data.scope + ')']);
        renderList(elements.delta, [
            '크롬에서 사용자 스크립트를 허용하면 다음에 편집기를 열 때 실행됩니다.',
            '이 버전을 켜면 같은 ID의 다른 버전은 꺼집니다. 끄거나 제거한 뒤에는 편집기를 새로 고쳐 주세요.',
            '플러그인 목록에서 끄거나 제거할 수 있습니다. 이미 열린 편집기는 새로 고쳐야 합니다.',
        ]);
        document.getElementById('source-text').textContent = data.code;
    } else if (data.kind === 'function-data') {
        const hasBlocks = data.functions.length > 0;
        elements.exportTitle.textContent = hasBlocks ? '추가할 블록' : '편집기 도구';
        elements.capabilityTitle.textContent = '사용하는 기능';
        elements.deltaTitle.textContent = hasBlocks ? '블록을 처음 사용할 때 생길 변경' : '설치 후';
        renderList(
            elements.exports,
            hasBlocks
                ? data.functions.map((item) => `${item.id} · ${item.kind} · ${item.visibility}`)
                : [data.package.name],
        );
        renderList(elements.capabilities, [
            ...(data.features || []),
            ...data.blocks.map((item) => item.meaning),
        ]);
        renderList(
            elements.delta,
            hasBlocks
                ? data.delta.map((item) =>
                      collisions.has(item.id)
                          ? `${item.type} 함수 ${item.id} · 작품의 기존 함수 유지`
                          : `${item.type} 함수 ${item.id} · 블록을 처음 사용할 때 생성`,
                  )
                : ['플러그인 목록에서 사용할 수 있습니다. 작품에 블록이나 함수를 추가하지 않습니다.'],
        );
    } else {
        const [primary, ...additional] = data.sections || [];
        elements.exportTitle.textContent = primary?.title || '제공 기능';
        elements.capabilityTitle.textContent = '요구하는 Foundation';
        elements.deltaTitle.textContent = additional.length ? 'UI 구성' : '설치 영향';
        renderList(elements.exports, primary?.items || []);
        renderList(
            elements.capabilities,
            (data.requirements || []).map((item) => `${item.id} · API ${item.apiVersion}`),
        );
        renderList(
            elements.delta,
            additional.length
                ? additional.flatMap((section) => section.items.map((item) => `${section.title} · ${item}`))
                : ['설치만으로 작품 데이터는 바뀌지 않음'],
        );
    }

    elements.digestDetails.replaceChildren();
    renderList(
        elements.capabilityIds,
        data.kind === 'function-data'
            ? data.blocks.map((item) => item.id)
            : code
              ? data.codePermissions
              : (data.requirements || []).map((item) => item.id),
    );
    appendDefinition(elements.digestDetails, '원본', data.sourceDigest);
    appendDefinition(elements.digestDetails, '해석 결과', data.admittedDigest);
    appendDefinition(
        elements.digestDetails,
        code ? '실행 범위 확인값' : 'Foundation 카탈로그',
        data.catalogDigest,
    );
    elements.costs.replaceChildren();
    if (data.kind === 'function-data') {
        appendDefinition(elements.costs, '노드', String(data.cost.nodes));
        appendDefinition(elements.costs, '입력', String(data.cost.arguments));
        appendDefinition(elements.costs, '본문 슬롯', String(data.cost.branches));
    } else {
        appendDefinition(elements.costs, '원본 크기', String(data.cost.rawBytes));
        appendDefinition(elements.costs, '정규화 크기', String(data.cost.canonicalBytes));
        if (!code) appendDefinition(elements.costs, 'Foundation resource', String(data.cost.resources));
    }
    elements.reviewDigest.textContent = data.reviewDigest;
    elements.confirm.textContent = direct ? '직접 접근 검토' : code ? '격리 설치' : '설치';
    elements.confirm.disabled = !data.confirmable;
}

// 검토한 내용과 현재 설치 대상을 더 이상 대조할 수 없으면 승인을 막는다.
function invalidate(message = '파일이나 작품이 바뀌어 다시 검토해야 합니다.') {
    committing = false;
    elements.pageConfirm.close();
    elements.confirm.disabled = true;
    elements.retry.hidden = false;
    elements.status.textContent = message;
    elements.heading.focus();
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
        invalidate(committing ? '결과를 확인할 수 없습니다. 자동으로 다시 시도하지 않습니다.' : undefined);
    });
}

async function confirm(event) {
    if (
        !event.isTrusted ||
        !navigator.userActivation.isActive ||
        committing ||
        !review ||
        !review.confirmable
    )
        return;
    const direct = review.kind === 'user-script';
    if (direct && event.currentTarget !== elements.allowPage) {
        document.getElementById('page-package').textContent =
            review.package.name + ' ' + review.package.version;
        elements.pageConfirm.showModal();
        document.getElementById('page-cancel').focus();
        return;
    }
    if (direct && !elements.pageConfirm.open) return;
    if (direct) elements.pageConfirm.close();
    committing = true;
    elements.confirm.disabled = true;
    elements.status.textContent = '패키지를 다시 확인하고 있습니다.';
    try {
        const result = await request('CONFIRM_REVIEW', direct ? { allowPage: review.reviewDigest } : {});
        committing = false;
        if (result.outcome === 'APPROVAL_SUCCESS') {
            const message =
                result.codeEnabled === false
                    ? '승인했습니다. 꺼진 상태를 유지합니다. 목록에서 켜면 다음에 편집기를 열 때 실행됩니다.'
                    : review.kind === 'isolated-code'
                      ? '격리 실행을 승인했습니다. 작업을 저장한 뒤 편집기를 다시 열어 주세요.'
                      : review.kind === 'user-script'
                        ? result.codeAvailable
                            ? '코드 플러그인을 설치했습니다. 작업을 저장한 뒤 편집기를 새로 고쳐 주세요.'
                            : '설치했습니다. 크롬에서 사용자 스크립트를 허용하기 전에는 실행되지 않습니다.'
                        : review.kind === 'function-data' && !review.functions.length
                          ? '설치했습니다. 설치한 도구와 설정에서 열어 보세요.'
                          : review.kind === 'function-data'
                            ? result.presentation === 'PRESENTED'
                                ? '플러그인을 설치했습니다. 블록 탭이 준비됐습니다.'
                                : '설치했지만 블록 탭을 표시하지 못했습니다. 작업을 저장한 뒤 편집기를 다시 열어 주세요.'
                            : result.surfaces === 'SURFACE_READY'
                              ? '플러그인을 설치했습니다. 편집 영역 선택이 준비됐습니다.'
                              : '설치했지만 편집 영역을 준비하지 못했습니다. 작업을 저장한 뒤 편집기를 다시 열어 주세요.';
            sessionStorage.setItem(
                'entryroot.resultCoordinate',
                `${review.package.id}@${review.package.version}`,
            );
            sessionStorage.setItem('entryroot.resultLabel', '설치됨');
            sessionStorage.setItem('entryroot.resultMessage', message);
            await goBack();
        } else if (result.outcome === 'REVIEW_INVALIDATED') {
            invalidate();
        } else {
            invalidate('결과를 확인할 수 없습니다. 자동으로 다시 시도하지 않습니다.');
        }
    } catch (error) {
        invalidate(
            error.code?.startsWith('AUTH_')
                ? undefined
                : '결과를 확인할 수 없습니다. 자동으로 다시 시도하지 않습니다.',
        );
    }
}

function indexUrl() {
    const params = new URLSearchParams(location.hash.slice(1));
    const host = params.get('host');
    return host ? `${chrome.runtime.getURL('entry/index.html')}#host=${encodeURIComponent(host)}` : '';
}

function trapTab(event) {
    if (event.key !== 'Tab') return;
    const buttons = [...document.querySelectorAll('button:not([disabled]):not([hidden])')].filter(
        (button) => button.offsetParent !== null,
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

async function goBack() {
    if (port) await request('DESTROY_REVIEW').catch(() => {});
    const target = review?.backUrl || indexUrl();
    if (target) location.replace(target);
}

document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') void goBack();
    else trapTab(event);
});
elements.confirm.addEventListener('click', confirm);
elements.allowPage.addEventListener('click', confirm);
document.getElementById('page-cancel').addEventListener('click', () => elements.pageConfirm.close());
elements.back.addEventListener('click', goBack);
elements.retry.addEventListener('click', goBack);

try {
    connect();
    render(await request('REVIEW_HELLO'));
    elements.back.focus();
} catch (error) {
    document.body.dataset.entryrootError = error.code || 'FOUNDATION_CONNECTION_UNAVAILABLE';
    invalidate();
}
