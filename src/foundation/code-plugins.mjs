'use strict';

import { canonicalizeJson, parseStrictJson, sha256Hex, validateCodePackage } from './admission.mjs';
import { listPackageRecords, readPackageRecord } from './package-store.mjs';

export const CODE_PACKAGE_PROVIDER_ID = 'entryroot.package-provider.code';
const scope = 'https://playentry.org/ws/*';
const direct = (document) => document.formatVersion === '1';
const trust = (document) =>
    sha256Hex(
        canonicalizeJson({
            schema: 'entryroot.code-execution/2',
            scope,
            runAt: 'document_idle',
            world: direct(document) ? 'MAIN' : 'sandbox-worker',
            capabilities: direct(document) ? ['page'] : [...document.capabilities].sort(),
        }),
    );

// 파일 원본과 허용 범위를 함께 검증해 이전 승인을 다른 파일에 재사용하지 못하게 한다.
async function admitCode(bytes, { parsedDocument: document }) {
    validateCodePackage(document);
    const canonical = canonicalizeJson(document);
    const [sourceDigest, admittedDigest, catalogDigest] = await Promise.all([
        sha256Hex(bytes),
        sha256Hex(canonical),
        trust(document),
    ]);

    const codeGrant = await sha256Hex(sourceDigest + ':' + catalogDigest);
    return Object.freeze({
        providerId: CODE_PACKAGE_PROVIDER_ID,
        document,
        sourceDigest,
        admittedDigest,
        catalogDigest,
        codeGrant,
        cost: { rawBytes: bytes.byteLength, canonicalBytes: new TextEncoder().encode(canonical).length },
    });
}

export function createCodePackageProvider() {
    return Object.freeze({
        id: CODE_PACKAGE_PROVIDER_ID,
        matches: (d) => d?.format === 'entryroot.code-plugin' && ['1', '2'].includes(d.formatVersion),
        admit: admitCode,
        inventoryState: (a) =>
            direct(a.document)
                ? '코드 플러그인 · 페이지 직접 접근 검토 필요'
                : '코드 플러그인 · 격리 실행 검토 필요',
        buildReview: (a) => ({
            kind: direct(a.document) ? 'user-script' : 'isolated-code',
            code: a.document.code,
            scope,
            cost: a.cost,
            codePermissions: direct(a.document) ? ['page'] : [...a.document.capabilities],
        }),
        currentTrustDigest: (a) => trust(a.document),
    });
}

// 페이지에 직접 접근하는 코드만 브라우저의 사용자 스크립트 설정을 확인한다.
export async function canRunCode() {
    try {
        if (typeof chrome.userScripts?.execute !== 'function') return false;
        await chrome.userScripts.getScripts();
        return true;
    } catch {
        return false;
    }
}

export function approvedGrant(session, payload) {
    const page = direct(session.admitted.document);
    const ok = page
        ? Object.keys(payload).length === 1 && payload.allowPage === session.reviewDigest
        : Object.keys(payload).length === 0;
    if (!ok) throw new Error('CODE_APPROVAL_REQUIRED');
    return session.admitted.codeGrant;
}

export async function isCodeActive(coordinate, grant) {
    const current = await readPackageRecord(coordinate);
    return (
        current?.codeEnabled === true &&
        typeof grant === 'string' &&
        current.codeGrant === grant &&
        current.sourceDigest === (await sha256Hex(current.bytes))
    );
}

const sessions = new Set();
const fields = ['objects', 'scenes', 'functions', 'variables', 'lists', 'messages'];

// 문서가 바뀌거나 승인이 철회되면 대기 중인 작업과 결과를 모두 폐기한다.
export function createCodeSession({ tabId, documentId }, send, readSummary) {
    const waiting = new Map();
    const pending = new Map();
    const revoked = new Set();
    let closed = false,
        requested = false,
        summary = null;

    let observation = 0,
        loading = false;
    function defer(job) {
        waiting.set(job.coordinate, job);
        if (loading || closed) return;

        loading = true;
        const generation = observation;
        void readSummary()
            .then((data) => {
                if (!closed && generation === observation && data) observe(data);
            })
            .catch(() => {})
            .finally(() => {
                loading = false;
            });
    }
    const valid = (job) => !closed && !revoked.has(job.coordinate.split('@')[0]);
    async function deliver(job) {
        if (!valid(job)) return;
        const needsSummary = job.capabilities.includes('project.summary');
        if (needsSummary && !summary) return defer(job);
        if (!(await isCodeActive(job.coordinate, job.grant)) || !valid(job)) return;
        if (needsSummary && !summary) return defer(job);
        pending.set(job.coordinate, job.grant);
        send(needsSummary ? { ...job, summary } : job);
    }
    function observe(data) {
        observation++;
        if (closed) return;
        summary =
            data && fields.every((k) => Number.isSafeInteger(data[k]) && data[k] >= 0)
                ? Object.fromEntries(fields.map((k) => [k, data[k]]))
                : null;
        if (!summary) return;
        for (const job of waiting.values()) void deliver(job).catch(() => {});
        waiting.clear();
    }
    async function apply(job) {
        if (!valid(job) || pending.get(job.coordinate) !== job.grant) return false;
        pending.delete(job.coordinate);
        return (await isCodeActive(job.coordinate, job.grant)) && valid(job);
    }
    function revoke(id) {
        revoked.add(id);
        for (const map of [waiting, pending]) {
            for (const key of map.keys()) if (key.startsWith(id + '@')) map.delete(key);
        }
    }
    function close() {
        closed = true;
        sessions.delete(revoke);
        waiting.clear();
        pending.clear();
        summary = null;
    }
    async function start() {
        if (closed || requested) return;
        requested = true;
        sessions.add(revoke);
        await runInstalledCode({ tabId, documentId }, deliver, valid);
    }
    return Object.freeze({ start, apply, observe, close });
}

// 지속 등록을 남기지 않고 요청을 보낸 편집기 문서에만 설치된 코드를 전달한다.
async function runInstalledCode({ tabId, documentId }, sendIsolated, valid) {
    const records = await listPackageRecords();
    let allowed;
    for (const record of records) {
        if (record.codeEnabled !== true || !record.codeGrant || !valid(record)) continue;
        try {
            const document = parseStrictJson(record.bytes).value;
            const admitted = await admitCode(record.bytes, { parsedDocument: document });
            if (
                record.coordinate !== document.package.id + '@' + document.package.version ||
                admitted.sourceDigest !== record.sourceDigest ||
                admitted.codeGrant !== record.codeGrant
            )
                continue;
            if (!direct(document)) {
                await sendIsolated({
                    coordinate: record.coordinate,
                    grant: admitted.codeGrant,
                    program: document.code,
                    capabilities: [...document.capabilities],
                });
                continue;
            }
            allowed ??= await canRunCode();
            if (!allowed || !(await isCodeActive(record.coordinate, admitted.codeGrant)) || !valid(record))
                continue;

            void chrome.userScripts
                .execute({
                    target: { tabId, documentIds: [documentId] },
                    world: 'MAIN',
                    js: [{ code: document.code }],
                })
                .catch(() => {});
        } catch {
            /* 한 설치본 오류가 나머지 도구를 막지 않게 한다. */
        }
    }
}

export async function invalidateCode(packageId) {
    for (const revoke of sessions) revoke(packageId);
    if (typeof chrome.tabs.query !== 'function') return;
    const tabs = await chrome.tabs.query({ url: scope });
    await Promise.allSettled(
        tabs
            .filter((tab) => Number.isInteger(tab.id))
            .map((tab) =>
                chrome.tabs.sendMessage(
                    tab.id,
                    { kind: 'entryroot/code-invalidated', packageId },
                    { frameId: 0 },
                ),
            ),
    );
}
