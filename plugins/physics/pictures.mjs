import { parsePicture } from './boundaries.mjs';

// 편집용 윤곽은 꼭짓점 본문과 별도로 저장된다. 행 번호를 문서 안의 칸 번호로 되돌린다.
function outline(tables, index) {
    const sources = tables.filter((t) => t.fields?.length === 12 && t.data?.[index - 2]?.[11] === -1);
    if (sources.length !== 1) throw Error('OUTLINE_SOURCE ' + index);
    const data = sources[0].data;
    const [edges, groups, start, first] = data[index - 2];
    if (
        start !== 2 ||
        first !== groups + 2 ||
        !Number.isSafeInteger(edges) ||
        !Number.isSafeInteger(groups) ||
        groups < 0 ||
        edges < 0 ||
        index - 1 + edges + groups > data.length
    )
        throw Error('OUTLINE_HEADER');
    const base = 5 + 6 * groups;
    const words = ['outline/1', edges, groups, 5, base];
    for (let j = 0; j < groups; j++) {
        const [a, b, c, d, offset, n] = data[index - 1 + j];
        words.push(a, b, c, d, base + (offset - first) * 12, n);
    }
    for (let j = 0; j < edges; j++) {
        const r = data[index - 1 + groups + j];
        for (let k = 0; k < 12; k++) words.push(r[k] ?? 0);
    }
    return words.join(';');
}
function polygon(ref, tables, grouped) {
    const i = Number(ref.split(';')[1]) - 2;
    const matches = tables.filter((t) => t.data?.[i]?.[3] === ref);
    if (matches.length !== 1) throw Error('REFERENCE_TABLE ' + ref);
    const data = matches[0].data,
        head = data[i],
        rows = [];
    let at = i + 4;
    while (at < head[11] - 2) {
        const r = data[at],
            len = 1 + 2 * r[0];
        if (!Number.isSafeInteger(len) || len < 7 || len > head[11] - 2 - at) throw Error('PICTURE_VERTEX');
        rows.push(Array.from({ length: len }, (_, j) => r[j] ?? 0).join(';'));
        at += len;
    }
    if (rows.length !== head[0]) throw Error('PICTURE_ROWS ' + ref);
    const groups = [];
    for (let pos = 0; pos < rows.length; at += 6) {
        const [xmin, xmax, ymin, ymax, , n] = data[at];
        if (!Number.isSafeInteger(n) || n <= 0 || pos + n > rows.length) throw Error('PICTURE_GROUP');
        const body = rows.slice(pos, pos + n).join(';');
        const length = body.length + (pos + n < rows.length ? 1 : 0);
        groups.push([0, n, length, ymin, ymax, Math.max(Math.abs(xmin), Math.abs(xmax)), body].join(';'));
        pos += n;
    }
    const pack = grouped && groups.length > 1;
    const contents = pack ? groups : rows;
    const words = [
        'entryroot.collider-pieces/' + (pack ? 3 : 2),
        head[1],
        head[2],
        rows.length + (pack ? groups.length : 0),
        ...contents,
    ];
    if (data[at]?.[0] === 'outline/2') words.push(outline(tables, data[at][1] + 1));
    const result = words.join(';');
    parsePicture(result);
    return result;
}
function expand(text, tables, grouped) {
    const match = /^entryroot\.pieces-ref\/1;\d+$/.exec(text);
    if (match) return polygon(text, tables, grouped);
    return text.replace(/;outline\/T;(\d+)/g, (_, i) => ';' + outline(tables, Number(i)));
}
// 모양마다 문서 길이가 바뀌므로 뒤쪽 모양을 읽기 전에 원래 길이로 경계를 나눈다.
function rebuildSet(source, tables, grouped, common) {
    const parts = /^([\s\S]*?);set\/1;(\d+);(\d+);([\s\S]*)$/.exec(source);
    if (!parts) return expand(source, tables, grouped);
    let tail = parts[4];
    const words = [common ?? expand(parts[1], tables, grouped), 'set/1', parts[2], parts[3]];
    for (let i = 0; i < Number(parts[3]); i++) {
        const m = /^(\d+);(\d+);/.exec(tail);
        if (!m) throw Error('PICTURE_SET');
        const n = Number(m[2]),
            from = m[0].length;
        if (n > tail.length - from) throw Error('PICTURE_LENGTH');
        const value = expand(tail.slice(from, from + n), tables, grouped);
        words.push(m[1], value.length, value);
        tail = tail.slice(from + n);
        if (i + 1 < Number(parts[3])) {
            if (!tail.startsWith(';')) throw Error('PICTURE_SEPARATOR');
            tail = tail.slice(1);
        }
    }
    return words.join(';') + (Number(parts[3]) === 0 ? ';' : '') + tail;
}
export function restoreLists(variables, sourceTables) {
    // 편집기가 내보낸 행은 배열을 value에 감싸므로 모든 도형 읽기에 같은 뷰를 쓴다.
    const tables = sourceTables.map((t) => ({
        ...t,
        data: t.data?.map((row) => (Array.isArray(row?.value) ? row.value : row)),
    }));
    const originals = new Map();
    for (const table of tables) {
        if (table.fields?.length !== 18) continue;
        for (const row of table.data ?? []) {
            if (typeof row[15] === 'string' && typeof row[17] === 'string')
                originals.set(row[15] + '#' + row[16], row[17]);
        }
    }
    return variables.map((v) => {
        if (!Array.isArray(v.array)) return v;
        const saved = originals.get(v.id + '#1');
        const set = saved?.startsWith('\x01set') ? JSON.parse(saved.slice(4)) : null;
        return {
            ...v,
            array: v.array.map((cell, j) => {
                const value = cell.data;
                if (
                    typeof value !== 'string' ||
                    !/^(shape:[^:]+:\d+\/\d+:)?\x01?entryroot\.(pieces-ref|collider-pieces)\//.test(value)
                )
                    return cell;
                const meta = originals.get(v.id + '#' + (j + 1));
                const prefix = /^shape:[^:]+:\d+\/\d+:/.exec(value)?.[0] ?? '';
                const text = meta?.startsWith('entryroot.collider-pieces/')
                    ? meta
                    : value.slice(prefix.length).replace(/^\x01/, '');
                const suffix = meta?.startsWith('\x01doc') ? meta.slice(4) : '';
                const doc = rebuildSet(text, tables, set?.group === 1, j === 0 ? set?.common : null);
                return { ...cell, data: prefix + doc + suffix };
            }),
        };
    });
}
