import { markInteriors } from './inner-ray.mjs';

// 사용자 그림의 좌표를 읽는다. 실행 코드나 함수 본문은 입력으로 받지 않는다.
export function parsePicture(data) {
    if (!data) return [];
    const words = data.split(';');
    if (!/^entryroot\.collider-pieces\/[23]$/.test(words[0])) throw Error('UNKNOWN_PICTURE');
    const w = Number(words[1]),
        h = Number(words[2]),
        count = Number(words[3]);
    if (!(
        w > 0 &&
        h > 0 &&
        Number.isFinite(w + h) &&
        Number.isSafeInteger(count) &&
        count >= 0 &&
        count <= words.length
    ))
        throw Error('PICTURE_DIMENSION');
    let i = 4;
    const paths = [];
    for (let k = 0; k < count; k++) {
        const n = Number(words[i++]);
        if (n === 0 && words[0].endsWith('/3')) {
            i += 5;
            continue;
        }
        if (!(Number.isSafeInteger(n) && n >= 3 && i + 2 * n <= words.length)) throw Error('PICTURE_COUNT');
        const p = [];
        for (let j = 0; j < n; j++) {
            const x = Number(words[i++]) / w,
                y = Number(words[i++]) / h;
            if (!Number.isFinite(x + y)) throw Error('PICTURE_POINT');
            p.push([x, y]);
        }
        paths.push(p);
    }
    return paths;
}
import { readColliderValues, placeColliderShapes, exposedEdges } from './collider-piece-packet.mjs';

export function contours({ cells = [], pictures = [] }) {
    const ids = pictures.map((p) => String(p.id ?? p));
    const { common, scope, shapes } = readColliderValues(cells);
    // 공통 적용 중에도 편집기는 모양별 문서를 지우지 않는다.
    const map = new Map(
        scope === 'shape' ? placeColliderShapes(shapes, ids).map((s) => [s.picture, s.document]) : [],
    );
    return ids.map((id) => map.get(id) ?? common ?? '');
}
const bounds = (edges) =>
    [0, 1].flatMap((d) => {
        const xs = edges.flatMap((row) => [row[0][d], row[1][d]]);
        return [Math.min(...xs), Math.max(...xs)];
    });
// 선분 양 끝에서 위로 벌어지는 두 직선 안에 다른 경계가 없도록 기울기 한계를 구한다.
function clearance(line, edges) {
    const { u, x, at, slope } = line;
    let limit = 1 / (1 + Math.abs(slope));
    for (const [[a, b], [c, d]] of edges) {
        if (a === x && c === u && b === line.y && d === line.v) continue;
        for (const [p, q] of [
            [a, b],
            [c, d],
        ]) {
            const t = Math.max(u, Math.min(x, p));
            const rise = q - at(t);
            if (rise > 0) {
                if (t === p) return 0;
                limit = Math.min(limit, Math.abs(t - p) / rise);
            }
        }
        for (const t of [u, x]) {
            if ((a < t && t < c) || (c < t && t < a)) {
                if (b + ((d - b) * (t - a)) / (c - a) > at(t)) return 0;
            }
        }
    }
    return limit;
}
// 수평면의 열린 구간 전체에서 가장 낮은 장애물까지의 빈 공간만 보증한다.
function passage(line, edges, ceiling) {
    const { u, x, y } = line;
    const mid = (u + x) / 2;
    let top = Math.max(y, ceiling) + 1,
        winding = 0;
    for (const [[a, b], [c, d]] of edges) {
        if (Math.max(a, c) <= u || Math.min(a, c) >= x) continue;
        if (a === x && c === u && b === y && d === y) continue;
        if (Math.max(b, d) <= y) {
            if (b === y && d === y) return null;
            continue;
        }
        const at = (t) => b + (d - b) * ((t - a) / (c - a));
        const low =
            a === c
                ? Math.min(b, d)
                : Math.min(at(Math.max(u, Math.min(a, c))), at(Math.min(x, Math.max(a, c))));
        if (low <= y) return null;
        top = Math.min(top, low);
        if (a <= mid && mid < c) winding++;
        if (c <= mid && mid < a) winding--;
    }
    return winding === 0 ? [u, x, y, top] : null;
}
// 수직선이 위쪽 면을 한 번만 지나는 구간을 찾는다. 동굴, 단차, 끊어진 윤곽은 포함하지 않는다.
function slopes(lines, edges) {
    const sorted = lines.toSorted((a, b) => a.u - b.u),
        paths = [];
    let trail = [];
    for (const l of sorted) {
        const last = trail.at(-1);
        if (last && (Math.abs(last.x - l.u) > 1e-13 || Math.abs(last.y - l.v) > 1e-13)) trail = [];
        if (
            !Number.isFinite(l.slope) ||
            l.x - l.u < 1e-12 ||
            sorted.some((q) => q !== l && q.u < l.x - 1e-13 && q.x > l.u + 1e-13) ||
            edges.some(([[x, y], [u, v]]) => x === u && x > l.u && x < l.x && Math.max(y, v) > l.at(x))
        ) {
            trail = [];
            continue;
        }
        if (!trail.length) paths.push(trail);
        trail.push(l);
    }
    return paths.filter((trail) => trail.some((r) => r.slope !== 0));
}
function roof(edges, rows) {
    if (!edges.length) return [0, 0, 0, 0, 0];
    const [left, right, , ceiling] = bounds(edges);
    // 각 칸은 후보일 뿐이다. 선분 범위를 벗어나면 원래 경계를 읽으므로 저장 표를 작게 유지한다.
    const bins = edges.length > 512 ? 2048 : 2 ** Math.ceil(Math.log2(edges.length));
    const scale = bins / (right - left),
        first = rows.length + 2;
    if (!Number.isFinite(scale)) throw Error('BOUNDS');
    const lines = edges
        .filter(([[x], [u]]) => x > u)
        .map(([[x, y], [u, v]]) => {
            const slope = (v - y) / (u - x);
            return { x, y, u, v, slope, at: (t) => (t === u ? v : y + (t - x) * slope) };
        });
    for (const l of lines) if (l.y === l.v) l.free = passage(l, edges, ceiling);
    for (let i = 0; i < bins; i++) {
        const a = left + i / scale,
            b = left + (i + 1) / scale;
        const region = lines.filter((l) => l.u <= b && l.x >= a);
        const top = region.find(
            (l) =>
                l.u <= a &&
                l.x >= b &&
                region.every((r) => {
                    const lo = Math.max(a, r.u),
                        hi = Math.min(b, r.x);
                    return l === r || (l.at(lo) > r.at(lo) && l.at(hi) > r.at(hi));
                }),
        );
        const mid = (a + b) / 2;
        let seed = top;
        if (!seed)
            for (const r of region) {
                if (r.u <= mid && mid <= r.x && (!seed || r.at(mid) > seed.at(mid))) seed = r;
            }
        if (seed) seed.limit ??= clearance(seed, edges);
        const row = seed
            ? [top ? 1 : 0, seed.slope, seed.at(0), seed.at(mid), seed.u, seed.x, seed.limit]
            : [0, 0, 0, ceiling, 0, 0, 0];
        let widest;
        for (const l of region)
            if (l.free && l.u < mid && mid < l.x && (!widest || l.x - l.u > widest.x - widest.u)) widest = l;
        rows.push([...row, ...(widest?.free ?? [0, 0, 0, 0])]);
    }
    const paths = slopes(lines, edges);
    if (paths.length) {
        const index = [];
        for (const trail of paths) {
            const low = trail[0].u,
                high = trail.at(-1).x;
            for (const [i, l] of trail.entries()) {
                const next = trail[i + 1];
                const summit = next && l.slope >= 0 && next.slope <= 0 ? 1 : 0;
                index.push([l.x, rows.length + 2]);
                rows.push([
                    low,
                    high,
                    l.u,
                    l.x,
                    l.v,
                    l.y,
                    l.slope,
                    summit,
                    l.u - l.x,
                    l.v - l.y,
                    l.limit ?? 0,
                ]);
            }
        }
        // 원래 부호는 수직 광선의 사용 가능 여부, 절댓값은 가장 왼쪽 후보 행이다.
        let p = 0;
        for (let i = 0; i < bins; i++) {
            const start = left + i / scale,
                row = rows[first - 2 + i];
            while (p < index.length && index[p][0] < start - 1e-13) p++;
            if (p < index.length) row[0] = row[0] ? index[p][1] : -index[p][1];
        }
    }
    return [first, left, scale, ceiling, bins];
}
// 편집 자료의 조각이 바로 원본이다. 예전 윤곽 구역의 좌표가 달라도 안쪽 이음새를 다시 제거한다.
function exterior(points, source) {
    const [, w, h] = source.split(';', 3).map(Number);
    const pieces = points.map((poly) => poly.map(([x, y]) => ({ x: x * w, y: y * h })));
    const sides = [];
    for (const { o, edges } of exposedEdges(pieces)) {
        for (const { edge, spans } of edges) {
            const at = (t) => [(edge.a.x + edge.dx * t) / w, (edge.a.y + edge.dy * t) / h];
            for (const [lo, hi] of spans) {
                const a = at(lo),
                    b = at(hi);
                if (a[0] !== b[0] || a[1] !== b[1]) sides.push(o > 0 ? [a, b] : [b, a]);
            }
        }
    }
    return sides;
}
// 축에 나란한 폐곡선에서 맨 바깥 변이 한쪽 끝까지 이어질 때만 첫 안쪽 꼭짓점까지 채워져 있다.
function solidRims(edges, row) {
    if (edges.some(([[x, y], [a, b]]) => x !== a && y !== b)) return;
    for (const [axis, dir, start, slot] of [
        [0, 1, 0, 6],
        [0, -1, 1, 7],
        [1, 1, 2, 8],
        [1, -1, 3, 9],
    ]) {
        const side = 1 - axis,
            plane = row[start],
            pieces = [];
        let depth = Infinity;
        for (const [a, b] of edges) {
            if (a[axis] === plane && b[axis] === plane) {
                pieces.push([Math.min(a[side], b[side]), Math.max(a[side], b[side])]);
            }
            for (const v of [a, b]) if (v[axis] !== plane) depth = Math.min(depth, dir * (v[axis] - plane));
        }
        let next = row[side * 2];
        for (const [lo, hi] of pieces.sort((a, b) => a[0] - b[0])) {
            if (next !== lo) break;
            next = hi;
        }
        if (next === row[side * 2 + 1] && Number.isFinite(depth) && depth > 0) row[slot] = depth;
    }
}
import { decomposeEvenOdd } from './collider-path-geometry.mjs';

// 볼록 조각마다 분리축 검사용 꼭짓점을 한 행으로 쓴다. 축소나 회전은 실행 시 적용한다.
function facets(source) {
    const path = source.map(([x, y]) => ({ x, y }));
    const pieces = decomposeEvenOdd([[...path, path[0]]], { merge: true });
    return pieces.map((points) => {
        const vertices = points.flatMap((p) => [p.x, p.y]);
        if (points.length === 3) vertices.push(points[2].x, points[2].y);
        return vertices;
    });
}

export function makeBook(people, packets) {
    const groups = [];
    const budget = { left: 131072 };
    const book = [],
        catalog = [],
        lookup = [['count', people.length, '']],
        sky = [],
        seen = new Map();
    function record(points, source) {
        const multiple = points.length > 1;
        const list = multiple ? exterior(points, source) : [];
        if (!multiple)
            for (const polygon of points) {
                const area = polygon.reduce((s, [x, y], i) => {
                    const [a, b] = polygon[(i + 1) % polygon.length];
                    return s + x * b - y * a;
                }, 0);
                if (!area) throw Error('EMPTY_OUTLINE');
                const p = area > 0 ? polygon : [...polygon].reverse();
                for (let i = 0; i < p.length; i++) {
                    const a = p[i],
                        b = p[(i + 1) % p.length];
                    if (a[0] !== b[0] || a[1] !== b[1]) list.push([a, b]);
                }
            }
        const root = book.length + 2;
        // 건너뛸 행을 기록하면 엔트리 함수 재귀 없이 한 방향으로 읽는다.
        const entryRows = new Map();
        function write(items, parent) {
            if (!items.length) return;
            const row = [...bounds(items), 0, 0, 0, 0, 0, 0, 0];
            // 상위 경계와 같은 영역을 한 번 더 검사하는 중간 행만 접는다. 선분 순서는 그대로 둔다.
            const save =
                !parent ||
                items.length === 1 ||
                (items.length > 4 && row.slice(0, 4).some((n, i) => n !== parent[i]));
            if (save) book.push(row);
            if (items.length > 1) {
                const axis = row[1] - row[0] >= row[3] - row[2] ? 0 : 1;
                items.sort((a, b) => a[0][axis] + a[1][axis] - b[0][axis] - b[1][axis]);
                const mid = items.length >> 1;
                const span = save ? row : parent;
                write(items.slice(0, mid), span);
                write(items.slice(mid), span);
            } else {
                const [[x, y], [u, v]] = items[0];
                entryRows.set(items[0], book.length + 1);
                row.splice(5, 6, 1, x, y, u - x, v - y, 1 / ((u - x) ** 2 + (v - y) ** 2));
            }
            row[4] = book.length + 2;
        }
        write(list);
        // 내부 노드의 마지막 칸은 빈 자리다. 단일 볼록 윤곽만 분리축 검사로 보낸다.
        if (list.length > 2 && points.length === 1) {
            const p = points[0];
            const turns = p.map(([x, y], i) => {
                const [u, v] = p[(i + 1) % p.length],
                    [a, b] = p[(i + 2) % p.length];
                return (u - x) * (b - v) - (v - y) * (a - u);
            });
            if (turns.every((v) => v >= 0) || turns.every((v) => v <= 0)) book[root - 2][10] = 1;
        }
        if (list.length > 2 && !book[root - 2][10]) solidRims(list, book[root - 2]);
        const [l, r, b, t] = list.length ? book[root - 2] : [0, 0, 0, 0];
        if (list.length > 2) groups.push([book[root - 2], points]);
        const bands = roof(list, sky);
        markInteriors(list, source, entryRows, sky, bands, budget);
        return [
            root,
            book.length + 2,
            ...bands,
            Math.max(Math.abs(l), Math.abs(r)),
            Math.max(Math.abs(b), Math.abs(t)),
        ];
    }
    catalog.push(
        record([
            [
                [-0.5, -0.5],
                [0.5, -0.5],
                [0.5, 0.5],
                [-0.5, 0.5],
            ],
        ]),
    );
    // 원과 타원은 해석적으로 풀고 모양 번호만 유지한다.
    catalog.push([2, 2, 0, 0, 0, 0, 0, 0.5, 0.5]);
    for (const item of people) {
        const frames = contours(item);
        lookup.push([item.id, catalog.length + 1, item.match ?? String(item.scene?.id ?? item.scene ?? '')]);
        for (const picture of frames) {
            const key = picture.split('|')[0];
            if (!seen.has(key)) seen.set(key, record(parsePicture(key), key));
            packets?.set(catalog.length + 2, key);
            catalog.push(seen.get(key));
        }
    }
    if (groups.some(([row]) => row[10] !== 1)) {
        for (const [row, points] of groups) {
            const parts = points.flatMap(facets);
            if (!parts.length) continue;
            const start = book.length + 2;
            row[5] = -start;
            // 볼록 조각 행의 남은 두 칸은 회전하지 않은 지형의 가로 범위다.
            for (const p of parts) {
                const xs = [p[0], p[2], p[4], p[6]];
                book.push([...p, start + parts.length, Math.min(...xs), Math.max(...xs)]);
            }
        }
    }
    return { book, catalog, lookup, sky };
}
