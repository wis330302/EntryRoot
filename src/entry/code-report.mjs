'use strict';

import { readProjectForReview } from './picture-file.mjs';
import { reviewEntryFile } from '../sdk/code-origin.mjs';

const failure = '코드를 구분할 수 없습니다. 원본 작품 파일을 확인해 주세요.';
if (typeof window === 'undefined' && typeof globalThis.postMessage === 'function') {
    globalThis.onmessage = async ({ data }) => {
        try {
            const project = await readProjectForReview(data);
            const { report, review } = await reviewEntryFile(project, data);
            const json = (value) => new Blob([JSON.stringify(value)], { type: 'application/json' });
            globalThis.postMessage({
                origin: json(report),
                review: json(review),
                summary: report.summary,
                hash: report.source.sha256,
                unknown: report.unresolved.length,
            });
        } catch {
            globalThis.postMessage({ error: failure });
        }
    };
}

export function connectCodeReport(root) {
    if (!root || !globalThis.Worker || !globalThis.DecompressionStream || !globalThis.crypto?.subtle) return;
    const input = root.querySelector('#report-project');
    const status = root.querySelector('#report-status');
    const download = root.querySelector('#report-download');
    const reviewButton = root.querySelector('#review-download');
    const format = (n) => n.toLocaleString('ko-KR');
    let files, filename;
    input.addEventListener('change', () => {
        files = null;
        download.disabled = reviewButton.disabled = true;
        const source = input.files[0];
        input.value = '';
        status.textContent = '';
        if (!source) return;
        status.textContent = '작품의 블록과 플러그인 연결을 확인하고 있습니다.';
        input.disabled = true;
        let worker,
            timer,
            done = false;
        const finish = ({ origin, review, summary, hash, unknown, error } = {}) => {
            if (done) return;
            done = true;
            worker?.terminate();
            clearTimeout(timer);
            input.disabled = false;
            if (!origin || !review) {
                status.textContent = error || failure;
                return;
            }
            status.textContent =
                source.name +
                ' 전체 ' +
                format(summary.totalBlocks) +
                '개 중 자동 생성으로 구분한 블록 ' +
                format(summary.generatedBlocks) +
                '개, 검토할 블록 ' +
                format(summary.reviewBlocks) +
                '개.' +
                (unknown ? ' 출처가 불분명한 항목 ' + format(unknown) + '곳은 검토에 남겼습니다.' : '');
            filename = 'EntryRoot-' + hash.slice(0, 12);
            files = { origin, review };
            download.disabled = reviewButton.disabled = false;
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
    function save(key) {
        if (!files) return;
        const link = document.createElement('a');
        link.download = filename + '.' + key + '.json';
        link.href = URL.createObjectURL(files[key]);
        link.click();
        setTimeout(() => URL.revokeObjectURL(link.href), 30000);
    }
    download.addEventListener('click', () => save('origin'));
    reviewButton.addEventListener('click', () => save('review'));
    root.hidden = false;
}
