'use strict';

const MiB = 1024 * 1024;
const maxFile = 32 * MiB,
    maxExpanded = 64 * MiB,
    maxPicture = 16 * MiB;
const encode = new TextEncoder();
const decode = new TextDecoder('utf-8', { fatal: true });
const projectDirectory = 'temp';
const entryPath = (...parts) => [projectDirectory, ...parts].join('/');
const projectPath = entryPath('project.json');

function check(ok, message = '이 작품 파일의 구조를 읽을 수 없습니다.') {
    if (!ok) throw new Error(message);
}

async function decompress(file) {
    check(file?.size > 0 && file.size <= maxFile, '32MB 이하의 작품 파일을 선택해 주세요.');
    const stream = file.stream().pipeThrough(new DecompressionStream('gzip'));
    const reader = stream.getReader();
    const pieces = [];
    let length = 0;
    try {
        while (true) {
            const { value, done } = await reader.read();
            if (done) break;
            length += value.length;
            check(length <= maxExpanded, '압축을 풀면 64MB가 넘는 작품입니다.');
            pieces.push(value);
        }
    } finally {
        await reader.cancel().catch(() => {});
    }
    return new Uint8Array(await new Blob(pieces).arrayBuffer());
}

const field = (header, start, end) => {
    const bytes = header.subarray(start, end);
    const zero = bytes.indexOf(0);
    if (zero < 0) return decode.decode(bytes);
    check(bytes.subarray(zero + 1).every((byte) => byte === 0 || byte === 32));
    return decode.decode(bytes.subarray(0, zero));
};
const octal = (header, start, end) => {
    const value = field(header, start, end).trim();
    check(/^[0-7]+$/.test(value));
    return Number.parseInt(value, 8);
};
const checksum = (header) => header.reduce((sum, byte, i) => sum + (i >= 148 && i < 156 ? 32 : byte), 0);

function entries(bytes, projectLimit = 16 * MiB) {
    const files = new Map(),
        paths = new Set();
    let offset = 0;
    while (offset + 512 <= bytes.length) {
        const header = bytes.subarray(offset, offset + 512);
        if (!header.some(Boolean)) break;
        check(checksum(header) === octal(header, 148, 156));
        const path = field(header, 0, 100),
            folder = header[156] === 53;
        check(!field(header, 157, 257) && !field(header, 345, 500));
        check(folder || header[156] === 0 || header[156] === 48);
        const length = octal(header, 124, 136);
        check(!folder || length === 0);
        check(path.startsWith(entryPath('')) && folder === path.endsWith('/'));
        const key = path.replace(/\/$/, '').toLowerCase();
        check(key.split('/').every((item) => /^[a-z0-9_-][a-z0-9_.-]*$/.test(item) && !item.endsWith('.')));
        check(files.size < 4096 && !paths.has(key));
        paths.add(key);
        const end = offset + 512 + Math.ceil(length / 512) * 512;
        check(end <= bytes.length);
        files.set(path, {
            raw: bytes.subarray(offset, end),
            data: bytes.subarray(offset + 512, offset + 512 + length),
        });
        offset = end;
    }
    check(bytes.length - offset >= 1024 && bytes.length % 512 === 0 && !bytes.subarray(offset).some(Boolean));
    check(files.get(projectPath)?.data.length > 0 && files.get(projectPath).data.length <= projectLimit);
    return files;
}

function record(path, data = new Uint8Array()) {
    const header = new Uint8Array(512),
        folder = path.endsWith('/');
    const write = (index, value) => header.set(encode.encode(value), index);
    check(path.length < 100);
    write(0, path);
    write(100, folder ? '0000755' : '0000644');
    write(108, '0000000');
    write(116, '0000000');
    write(124, data.length.toString(8).padStart(11, '0'));
    write(136, '00000000000');
    write(156, folder ? '5' : '0');
    write(257, 'ustar\0' + '00');
    write(148, checksum(header).toString(8).padStart(6, '0') + '\0 ');
    return new Blob([header, data, new Uint8Array((512 - (data.length % 512)) % 512)]);
}

const errorPng = '한 장짜리 PNG를 선택해 주세요. 변의 길이는 4096픽셀, 전체는 4194304픽셀까지입니다.';
export function pngDimensions(bytes) {
    check(bytes?.length > 32 && bytes.length <= maxPicture, errorPng);
    const data = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    check(
        data.getUint32(0) === 0x89504e47 &&
            data.getUint32(4) === 0x0d0a1a0a &&
            data.getUint32(8) === 13 &&
            data.getUint32(12) === 0x49484452,
        errorPng,
    );
    const width = data.getUint32(16),
        height = data.getUint32(20);
    check(width > 0 && height > 0 && width <= 4096 && height <= 4096 && width * height <= 4194304, errorPng);
    let offset = 8,
        ended = false,
        content = false;
    while (offset + 12 <= bytes.length && !ended) {
        const size = data.getUint32(offset),
            type = data.getUint32(offset + 4);
        check(type !== 0x6163544c && (type !== 0x49484452 || offset === 8), errorPng);
        if (type === 0x49444154) content = true;
        ended = type === 0x49454e44;
        offset += size + 12;
    }
    check(offset === bytes.length && ended && content, errorPng);
    return { width, height };
}

const safeTitle = (value) =>
    String(value || '')
        .replace(/[\x00-\x1f\u202a-\u202e\u2066-\u2069]/gu, '')
        .slice(0, 38);

function parameters(block) {
    const params = block.params;
    if (!Array.isArray(params) || !(params.length === 6 || (params.length === 7 && params[6] === null)))
        return;
    const values = [];
    for (const v of params.slice(0, 6)) {
        if (
            !['text', 'number'].includes(v?.type) ||
            !Array.isArray(v.params) ||
            v.params.length !== 1 ||
            !['string', 'number'].includes(typeof v.params[0]) ||
            !/^-?\d{1,4}$/.test(v.params[0])
        )
            return;
        values.push(Number(v.params[0]));
    }
    if (
        values.slice(0, 2).some((v) => Math.abs(v) > 4096) ||
        values.slice(2, 5).some((v) => Math.abs(v) > 255) ||
        values[5] < 0 ||
        values[5] > 100
    )
        return;
    return values;
}

export function pictureCalls(project) {
    check(Array.isArray(project?.objects) && Array.isArray(project.functions));
    const functions = new Map(project.functions.map((fn) => [fn.id, fn]));
    const calls = [],
        labels = new Map();
    let seen = 0;
    for (const object of project.objects) {
        const images = object.sprite?.pictures;
        if (!images?.length || !object.script) continue;
        const picture = images.find((p) => p.id === object.selectedPictureId);
        if (!picture) continue;
        const queue = [JSON.parse(object.script)];
        while (queue.length) {
            const block = queue.pop();
            check(++seen <= 500000, '한 작품에서 읽을 수 있는 블록 수를 넘었습니다.');
            if (Array.isArray(block)) {
                for (let i = block.length - 1; i >= 0; --i) queue.push(block[i]);
                continue;
            }
            if (!block || typeof block.type !== 'string') continue;
            if (Array.isArray(block.statements)) queue.push(block.statements);
            if (!block.type.startsWith('func_')) continue;
            const fn = functions.get(block.type.slice(5));
            const values = parameters(block);
            if (!fn || !values) continue;
            if (!labels.has(fn)) {
                const title = JSON.parse(fn.content)?.[0]?.[0]?.params?.[0];
                labels.set(fn, title?.type === 'function_field_label' ? safeTitle(title.params[0]) : '');
            }
            const label = labels.get(fn);
            check(calls.length < 256, '효과 후보가 256개를 넘습니다.');
            calls.push({
                object,
                picture,
                values,
                title: [safeTitle(object.name), safeTitle(picture.name), label || safeTitle(block.type)].join(
                    ' · ',
                ),
            });
        }
    }
    return calls;
}

async function writeCopy(parts) {
    const tar = new Blob([...parts, new Uint8Array(1024)]);
    check(tar.size <= maxExpanded, '사본이 64MB를 넘습니다.');
    const compressed = await new Response(tar.stream().pipeThrough(new CompressionStream('gzip'))).blob();
    check(compressed.size <= maxFile, '압축한 사본이 32MB를 넘습니다.');
    return compressed;
}

export async function readProjectForReview(file) {
    const files = entries(await decompress(file), 48 * MiB);
    const project = JSON.parse(decode.decode(files.get(projectPath).data));
    check(Array.isArray(project?.objects));
    return project;
}

async function projectCopy(file, rewrite) {
    const files = entries(await decompress(file), 48 * MiB);
    const input = files.get(projectPath).data;
    const source = decode.decode(input);
    const project = JSON.parse(source);
    check(Array.isArray(project?.objects) && Array.isArray(project.functions));
    check(
        JSON.stringify(project) === source,
        '원래 데이터를 그대로 보존할 수 없어 사본을 만들지 않았습니다.',
    );
    const { text, summary } = rewrite(project, source);
    const updated = encode.encode(text);
    check(updated.length <= 48 * MiB, '변환한 작품 데이터가 48MB를 넘습니다.');
    if (!summary) check(updated.length < input.length, '생략할 수 있는 블록 기본값이 없습니다.');
    const parts = [];
    for (const [name, entry] of files) {
        parts.push(name === projectPath ? record(name, updated) : entry.raw);
    }
    return {
        copy: await writeCopy(parts),
        beforeBytes: input.length,
        afterBytes: updated.length,
        ...(summary ? { summary } : {}),
    };
}

export async function compactProjectFile(file, compact) {
    return projectCopy(file, (project) => {
        compact(project);
        return { text: JSON.stringify(project) };
    });
}

export async function upgradeProjectFile(file, { offerPrevious = false } = {}) {
    const { upgradeEntryProject, restoreEntryProject } = await import('../sdk/code-origin.mjs');
    return projectCopy(file, (project, source) => {
        if (offerPrevious) {
            const previous = restoreEntryProject(project);
            if (previous !== project) return { text: JSON.stringify(previous), summary: { previous: true } };
        }
        const result = upgradeEntryProject(project);
        check(result.status !== 'current', '이미 새 저장 형식을 쓰는 작품입니다.');
        check(result.status === 'upgraded', '업그레이드할 엔트리루트 생성 코드를 확인할 수 없습니다.');
        const text = JSON.stringify(result.project);

        check(
            JSON.stringify(restoreEntryProject(JSON.parse(text))) === source,
            '이전 작품을 똑같이 복원할 수 없어 사본을 만들지 않았습니다.',
        );
        return { text, summary: result.summary };
    });
}

export async function openPictureProject(file) {
    const files = entries(await decompress(file));
    const project = JSON.parse(decode.decode(files.get(projectPath).data));
    const calls = pictureCalls(project);
    check(calls.length, '여섯 칸에 정수를 적은 그림 효과 블록을 찾지 못했습니다.');
    return {
        options: calls.map(({ title, values, picture }) => ({
            title,
            values: values.slice(),
            needsPng: !files.has(picture.fileurl) || picture.imageType !== 'png',
        })),
        async source(index, png) {
            const { picture } = calls[index];
            const embedded = picture.imageType === 'png' && files.get(picture.fileurl)?.data;
            if (!embedded)
                check(
                    png?.size > 0 && png.size <= maxPicture,
                    '원본 모양의 PNG 파일을 선택해 주세요. 최대 16MB입니다.',
                );
            const bytes = embedded || new Uint8Array(await png.arrayBuffer());
            const size = pngDimensions(bytes);
            return { ...size, blob: new Blob([bytes], { type: 'image/png' }) };
        },
        async copy(index, image) {
            check(image?.size > 0 && image.size <= maxPicture, errorPng);
            const png = new Uint8Array(await image.arrayBuffer());
            pngDimensions(png);
            const { picture, object } = calls[index];
            const filename = crypto.randomUUID().replaceAll('-', '');
            const parent = entryPath(filename.slice(0, 2), '');
            const folder = parent + filename.slice(2, 4) + '/';
            const fileurl = folder + 'image/' + filename + '.png';
            const thumbUrl = folder + 'thumb/' + filename + '.png';
            check(!files.has(fileurl) && !files.has(thumbUrl));

            const replacement = { ...picture, filename, fileurl, imageType: 'png' };
            delete replacement.thumbUrl;
            const pictures = object.sprite.pictures.map((p) => (p === picture ? replacement : p));
            const objects = project.objects.map((o) =>
                o === object ? { ...o, sprite: { ...object.sprite, pictures } } : o,
            );
            const updated = encode.encode(JSON.stringify({ ...project, objects }));
            const parts = [];
            for (const [name, entry] of files) {
                parts.push(name === projectPath ? record(name, updated) : entry.raw);
            }
            for (const dir of [parent, folder, folder + 'image/', folder + 'thumb/']) {
                if (!files.has(dir)) parts.push(record(dir));
            }
            parts.push(record(fileurl, png), record(thumbUrl, png));
            return writeCopy(parts);
        },
    };
}

export function paintCopy(source, target, [x, y, red, green, blue, alpha]) {
    const { width, height, data } = source;
    const pixels = target.data;
    for (let row = Math.max(0, -y); row < Math.min(height, height - y); row++) {
        for (let col = Math.max(0, -x); col < Math.min(width, width - x); col++) {
            const i = (row * width + col) * 4;
            const j = ((row + y) * width + col + x) * 4;
            if (data[i + 3] === 0) continue;
            pixels[j] = data[i] + red;
            pixels[j + 1] = data[i + 1] + green;
            pixels[j + 2] = data[i + 2] + blue;
            pixels[j + 3] = Math.round((data[i + 3] * alpha) / 100);
        }
    }
}
