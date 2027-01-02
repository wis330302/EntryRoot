'use strict';

import '../foundation/artifact-compiler.js';
import { compactProjectFile, upgradeProjectFile } from './picture-file.mjs';

const failure = '작품 파일을 확인해 주세요. 사본을 만들지 못했습니다.';
if (typeof window === 'undefined' && typeof globalThis.postMessage === 'function') {
    const { compactCopy } = globalThis[Symbol.for('entryroot.artifact-compiler/1')];
    globalThis.onmessage = async ({ data }) => {
        try {
            globalThis.postMessage(
                data?.mode === 'upgrade'
                    ? await upgradeProjectFile(data.file, { offerPrevious: true })
                    : await compactProjectFile(data, compactCopy),
            );
        } catch (error) {
            globalThis.postMessage({ error: error.constructor === Error ? error.message : failure });
        }
    };
}

export function connectCompactCopy(root, mode = 'compact') {
    if (!root || !globalThis.Worker || !globalThis.DecompressionStream || !globalThis.CompressionStream)
        return;
    const input = root.querySelector('#' + mode + '-project');
    const status = root.querySelector('#' + mode + '-status');
    const download = root.querySelector('#' + mode + '-download');
    const previous = root.querySelector('#previous-download');
    let file, filename;
    input.addEventListener('change', () => {
        file = null;
        download.disabled = true;
        download.hidden = false;
        if (previous) previous.hidden = previous.disabled = true;
        const source = input.files[0];
        input.value = '';
        status.textContent = '';
        if (!source) return;
        status.textContent = '블록과 원본 데이터를 비교하고 있습니다.';
        input.disabled = true;
        let worker, timer;
        const finish = ({ copy, summary, beforeBytes, afterBytes, error } = {}) => {
            worker?.terminate();
            clearTimeout(timer);
            input.disabled = false;
            if (!copy) {
                status.textContent = error || failure;
                return;
            }
            const size = (bytes) => bytes.toLocaleString('ko-KR') + '바이트';
            if (summary?.previous && previous) {
                filename = source.name.replace(/\.ent$/i, '') + ' (EntryRoot 이전 형식).ent';
                status.textContent =
                    source.name +
                    ' 파일은 이미 새 저장 형식입니다. 구버전 확장에서 편집하려면 이전 형식 사본을 받으세요.';
                download.hidden = true;
                previous.hidden = previous.disabled = false;
                file = copy;
                return;
            }
            if (mode === 'upgrade') {
                filename = source.name.replace(/\.ent$/i, '') + ' (EntryRoot 업그레이드).ent';
                status.textContent =
                    source.name +
                    ' 파일의 생성 블록 ID ' +
                    summary.blockIds.toLocaleString('ko-KR') +
                    '개와 내부 항목 ID ' +
                    summary.models.toLocaleString('ko-KR') +
                    '개를 바꿨습니다. 사본에서 복원한 데이터가 원본과 일치합니다.';
            } else {
                filename = 'EntryRoot-compact.ent';
                status.textContent =
                    '압축 전 작품 데이터가 ' +
                    size(beforeBytes) +
                    '에서 ' +
                    size(afterBytes) +
                    '로 줄었습니다. 원본을 보관하고 사본을 엔트리에서 열어 확인하세요.';
            }
            file = copy;
            download.disabled = false;
        };
        try {
            worker = new Worker(import.meta.url, { type: 'module' });
            worker.onmessage = (event) => finish(event.data);
            worker.onerror = worker.onmessageerror = () => finish();
            timer = setTimeout(() => finish({ error: '처리 시간이 길어 작업을 중단했습니다.' }), 60000);
            worker.postMessage(mode === 'upgrade' ? { mode, file: source } : source);
        } catch {
            finish();
        }
    });
    const save = () => {
        if (!file) return;
        const link = document.createElement('a');
        link.download = filename;
        link.href = URL.createObjectURL(file);
        link.click();
        setTimeout(() => URL.revokeObjectURL(link.href), 30000);
    };
    download.addEventListener('click', save);
    previous?.addEventListener('click', save);
    root.hidden = false;
}
