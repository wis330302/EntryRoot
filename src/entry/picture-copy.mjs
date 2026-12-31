'use strict';

import { openPictureProject, paintCopy } from './picture-file.mjs';

async function render(model, slot, png) {
    const source = await model.source(slot, png);
    const bitmap = await createImageBitmap(source.blob);
    const canvas = document.createElement('canvas');
    try {
        canvas.width = source.width;
        canvas.height = source.height;
        const ctx = canvas.getContext('2d');
        ctx.drawImage(bitmap, 0, 0);
        const data = ctx.getImageData(0, 0, canvas.width, canvas.height);
        const result = ctx.createImageData(canvas.width, canvas.height);
        paintCopy(data, result, model.options[slot].values);
        ctx.putImageData(result, 0, 0);
    } finally {
        bitmap.close();
    }
    const image = await new Promise((resolve) => canvas.toBlob(resolve, 'image/png'));
    const copy = await model.copy(slot, image);
    return { copy, canvas };
}

export function connectPictureCopy(root) {
    if (!root || !globalThis.DecompressionStream || !globalThis.CompressionStream) return;
    const el = (name) => root.querySelector('#picture-' + name);
    const project = el('project'),
        source = el('source'),
        options = el('options');
    const note = el('status'),
        output = el('output'),
        preview = el('preview'),
        download = el('download');
    let current,
        file,
        revision = 0;

    const reset = () => {
        file = null;
        download.disabled = true;
        preview.disabled = true;
        output.replaceChildren();
        return ++revision;
    };
    const fail = (error) => {
        note.textContent =
            error.constructor === Error && /[가-힣]/.test(error.message)
                ? error.message
                : '작품이나 모양을 열지 못했습니다. 원본 파일을 확인해 주세요.';
    };
    const select = () => {
        reset();
        const item = current?.options[options.selectedIndex];
        if (!item) return;
        source.disabled = !item.needsPng;
        el('source-row').hidden = !item.needsPng;
        preview.disabled = item.needsPng && !source.files.length;
        const [x, y, r, g, b, a] = item.values;
        note.textContent =
            '오른쪽 ' +
            x +
            'px · 아래 ' +
            y +
            'px · 빨강 ' +
            r +
            ' · 초록 ' +
            g +
            ' · 파랑 ' +
            b +
            ' · 불투명도 ' +
            a +
            '%' +
            (preview.disabled ? ' — 작품에 PNG가 없어 원본 모양을 선택해야 합니다.' : '');
    };
    project.addEventListener('change', async () => {
        const request = reset();
        current = null;
        options.replaceChildren();
        options.disabled = true;
        source.value = '';
        source.disabled = true;
        el('source-row').hidden = true;
        const selected = project.files[0];
        note.textContent = selected ? '블록과 모양을 확인하고 있습니다.' : '';
        if (!selected) return;
        project.disabled = true;
        try {
            const model = await openPictureProject(selected);
            if (request !== revision) return;
            current = model;
            model.options.forEach((item, index) =>
                options.append(
                    new Option(
                        index + 1 + '. ' + item.title + ' (' + item.values.join(', ') + ')',
                        String(index),
                    ),
                ),
            );
            options.disabled = false;
            select();
        } catch (error) {
            if (revision === request) fail(error);
        } finally {
            project.disabled = false;
        }
    });
    options.addEventListener('change', () => {
        source.value = '';
        select();
    });
    source.addEventListener('change', select);
    preview.addEventListener('click', async () => {
        const snapshot = current,
            index = options.selectedIndex,
            request = reset();
        note.textContent = '미리보기를 준비하고 있습니다.';
        try {
            const result = await render(snapshot, index, source.files[0]);
            if (revision !== request) return;
            file = result.copy;
            result.canvas.style.cssText = 'display:block;max-width:100%;height:auto';
            result.canvas.setAttribute('aria-label', '사본에 저장할 모양');
            output.append(result.canvas);
            note.textContent = '선택한 모양의 효과가 사본에 고정됩니다. 원본 파일은 따로 보관하세요.';
            download.disabled = false;
        } catch (error) {
            if (revision === request) fail(error);
        } finally {
            if (revision === request) preview.disabled = false;
        }
    });
    download.addEventListener('click', () => {
        if (!file) return;
        const link = document.createElement('a');
        link.download = 'EntryRoot-picture.ent';
        link.href = URL.createObjectURL(file);
        link.click();
        setTimeout(() => URL.revokeObjectURL(link.href), 30000);
    });
    root.hidden = false;
}
