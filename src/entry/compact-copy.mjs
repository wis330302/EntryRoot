'use strict';

import '../foundation/artifact-compiler.js';
import { compactProjectFile } from './picture-file.mjs';

const failure = '작품 파일을 확인해 주세요. 사본을 만들지 못했습니다.';
if (typeof window === 'undefined' && typeof globalThis.postMessage === 'function') {
    const { compactCopy } = globalThis[Symbol.for('entryroot.artifact-compiler/1')];
    globalThis.onmessage = async ({ data }) => {
        try {
            globalThis.postMessage(await compactProjectFile(data, compactCopy));
        } catch (error) {
            globalThis.postMessage({ error: error.constructor === Error ? error.message : failure });
        }
    };
}

export function connectCompactCopy(root) {
    if (!root || !globalThis.Worker || !globalThis.DecompressionStream || !globalThis.CompressionStream)
        return;
    const input = root.querySelector('#compact-project');
    const status = root.querySelector('#compact-status');
    const download = root.querySelector('#compact-download');
    let file;
    input.addEventListener('change', () => {
        file = null;
        download.disabled = true;
        const source = input.files[0];
        input.value = '';
        status.textContent = '';
        if (!source) return;
        status.textContent = '블록과 원본 데이터를 비교하고 있습니다.';
        input.disabled = true;
        let worker, timer;
        const finish = ({ copy, beforeBytes, afterBytes, error } = {}) => {
            worker?.terminate();
            clearTimeout(timer);
            input.disabled = false;
            if (!copy) {
                status.textContent = error || failure;
                return;
            }
            const size = (bytes) => bytes.toLocaleString('ko-KR') + '바이트';
            status.textContent =
                '압축 전 작품 데이터가 ' +
                size(beforeBytes) +
                '에서 ' +
                size(afterBytes) +
                '로 줄었습니다. 원본을 보관하고 사본을 엔트리에서 열어 확인하세요.';
            file = copy;
            download.disabled = false;
        };
        try {
            worker = new Worker(import.meta.url, { type: 'module' });
            worker.onmessage = (event) => finish(event.data);
            worker.onerror = worker.onmessageerror = () => finish();
            timer = setTimeout(() => finish({ error: '처리 시간이 길어 작업을 중단했습니다.' }), 60000);
            worker.postMessage(source);
        } catch {
            finish();
        }
    });
    download.addEventListener('click', () => {
        if (!file) return;
        const link = document.createElement('a');
        link.download = 'EntryRoot-compact.ent';
        link.href = URL.createObjectURL(file);
        link.click();
        setTimeout(() => URL.revokeObjectURL(link.href), 30000);
    });
    root.hidden = false;
}
