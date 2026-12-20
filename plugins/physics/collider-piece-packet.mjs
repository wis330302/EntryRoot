import {
    decomposeEvenOdd,
    flattenColliderPath,
    pointInContours,
    polygonArea,
    validateColliderPath,
} from './collider-path-geometry.mjs';

const SCHEMA = 'entryroot.collider-pieces/1';
const SCALED_SCHEMA = 'entryroot.collider-pieces/2';
const GROUPED_SCHEMA = 'entryroot.collider-pieces/3';
const GROUP_SIZE = 8;
const MIN_GROUPED_PIECES = 32;
const MAX_BYTES = 262144;
const EPSILON = 1e-9;

// 6자 고정폭이라 실행 중에는 토큰을 훑지 않고 위치로 잘라 읽는다. 이전 실행기는 조각 수만큼만 읽어 무시한다.
const DISTANCE_MARKER = 'sdf/1';
const DISTANCE_CELLS = 128;
const DISTANCE_WIDTH = 6;

function fail(code) {
    throw new TypeError(code);
}

function pointOf(value) {
    if (
        !value ||
        typeof value !== 'object' ||
        Array.isArray(value) ||
        Object.keys(value).length !== 2 ||
        !Number.isFinite(value.x) ||
        !Number.isFinite(value.y)
    ) {
        fail('COLLIDER_PIECE_POINT_INVALID');
    }
    return Object.freeze({ x: value.x, y: value.y });
}

function cross(a, b, c) {
    return (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x);
}

function pieceOf(value) {
    if (!Array.isArray(value) || ![3, 4].includes(value.length)) {
        fail('COLLIDER_PIECE_VERTEX_COUNT');
    }
    const points = value.map(pointOf);
    const area = polygonArea(points);
    if (!Number.isFinite(area) || Math.abs(area) <= EPSILON) fail('COLLIDER_PIECE_AREA_EMPTY');
    let sign = 0;
    for (let index = 0; index < points.length; index += 1) {
        const turn = cross(
            points[index],
            points[(index + 1) % points.length],
            points[(index + 2) % points.length],
        );
        if (!Number.isFinite(turn)) fail('COLLIDER_PIECE_NUMBER_INVALID');
        if (Math.abs(turn) <= EPSILON) continue;
        const next = Math.sign(turn);
        if (sign && sign !== next) fail('COLLIDER_PIECE_NOT_CONVEX');
        sign = next;
    }
    return Object.freeze(points);
}

export function decimal(value) {
    const source = String(value === 0 ? 0 : value);
    if (!/[eE]/.test(source)) return source;
    const [coefficient, exponentText] = source.toLowerCase().split('e');
    const negative = coefficient.startsWith('-');
    const unsigned = negative ? coefficient.slice(1) : coefficient;
    const dot = unsigned.indexOf('.');
    const point = (dot < 0 ? unsigned.length : dot) + Number(exponentText);
    const digits = unsigned.replace('.', '');
    const expanded =
        point <= 0
            ? `0.${'0'.repeat(-point)}${digits}`
            : point >= digits.length
              ? `${digits}${'0'.repeat(point - digits.length)}`
              : `${digits.slice(0, point)}.${digits.slice(point)}`;
    return `${negative ? '-' : ''}${expanded}`;
}

function sourceSizeOf(value) {
    if (
        !value ||
        typeof value !== 'object' ||
        Array.isArray(value) ||
        !Number.isFinite(value.width) ||
        !Number.isFinite(value.height) ||
        value.width <= 0 ||
        value.height <= 0 ||
        value.width > 8192 ||
        value.height > 8192
    )
        fail('COLLIDER_PIECE_SOURCE_SIZE_INVALID');
    return Object.freeze({ width: value.width, height: value.height });
}

function header(tokens) {
    if (tokens[0] === SCHEMA) return { countIndex: 1, sourceSize: null };
    if (
        ![SCALED_SCHEMA, GROUPED_SCHEMA].includes(tokens[0]) ||
        !/^(?:0|[1-9]\d*)(?:\.\d+)?$/.test(tokens[1] || '') ||
        !/^(?:0|[1-9]\d*)(?:\.\d+)?$/.test(tokens[2] || '')
    ) {
        fail('COLLIDER_PIECE_PACKET_INVALID');
    }
    return {
        countIndex: 3,
        sourceSize: sourceSizeOf({ width: Number(tokens[1]), height: Number(tokens[2]) }),
    };
}

// 조각(decomposeEvenOdd)과 같은 영역이다. 저장·검증이 같은 문자열을 만들도록 Math.hypot 같은
// 엔진마다 다를 수 있는 함수는 쓰지 않는다(사칙연산·sqrt는 IEEE 정확 반올림).

// nx·ny·h만 읽으므로 그대로다. cells를 주면 그 칸 수로 만든다(저장된 문서 검증용).
const DISTANCE_CELL_STEPS = [64, 80, 96, DISTANCE_CELLS];
const DISTANCE_TOLERANCE = 0.5;
function distanceGeometry(contours) {
    const points = contours.flat();
    const min = (axis) => Math.min(...points.map((point) => point[axis]));
    const max = (axis) => Math.max(...points.map((point) => point[axis]));
    const edges = contours.flatMap((contour) => contour.slice(1).map((to, index) => [contour[index], to]));
    const exact = (x, y) => {
        let best = Infinity;
        for (const [a, b] of edges) {
            const ex = b.x - a.x,
                ey = b.y - a.y,
                length = ex * ex + ey * ey;
            const t = length > 0 ? Math.max(0, Math.min(1, ((x - a.x) * ex + (y - a.y) * ey) / length)) : 0;
            const dx = x - (a.x + t * ex),
                dy = y - (a.y + t * ey);
            best = Math.min(best, dx * dx + dy * dy);
        }
        return Math.sqrt(best) * (pointInContours({ x, y }, contours) ? -1 : 1);
    };
    return {
        minX: min('x'),
        maxX: max('x'),
        minY: min('y'),
        maxY: max('y'),
        extent: Math.max(max('x') - min('x'), max('y') - min('y')),
        exact,
    };
}
function distanceGrid(geometry, cells) {
    const margin = geometry.extent * 0.25;
    const round = (value) => Math.round(value * 1000) / 1000;
    const x0 = round(geometry.minX - margin),
        y0 = round(geometry.minY - margin);
    const step = Math.max(0.001, round((geometry.extent * 1.5) / cells));
    const nx = Math.ceil((geometry.maxX + margin - x0) / step) + 1;
    const ny = Math.ceil((geometry.maxY + margin - y0) / step) + 1;
    const tenths = new Array(nx * ny);
    for (let j = 0; j < ny; j += 1) {
        for (let i = 0; i < nx; i += 1) {
            tenths[j * nx + i] = Math.max(
                -99999,
                Math.min(999999, Math.round(geometry.exact(x0 + i * step, y0 + j * step) * 10)),
            );
        }
    }
    return { x0, y0, step, nx, ny, tenths };
}
function distanceError(geometry, grid) {
    // 경계 근처(모서리 값 중 하나라도 |φ| ≤ 2칸) 칸의 중심에서 쌍선형 보간과 정확한 거리의 차이 p95
    const { x0, y0, step, nx, ny, tenths } = grid,
        errors = [];
    for (let j = 0; j < ny - 1; j += 1) {
        for (let i = 0; i < nx - 1; i += 1) {
            const corners = [
                tenths[j * nx + i],
                tenths[j * nx + i + 1],
                tenths[(j + 1) * nx + i],
                tenths[(j + 1) * nx + i + 1],
            ];
            if (Math.min(...corners.map(Math.abs)) > step * 20) continue;
            const interpolated = (corners[0] + corners[1] + corners[2] + corners[3]) / 40;
            errors.push(
                Math.abs(interpolated - geometry.exact(x0 + (i + 0.5) * step, y0 + (j + 0.5) * step)),
            );
        }
    }
    errors.sort((left, right) => left - right);
    return errors.length ? errors[Math.floor(0.95 * (errors.length - 1))] : 0;
}
function distanceSection(contours, cells = null) {
    const geometry = distanceGeometry(contours);
    let grid = null;
    for (const candidate of cells === null ? DISTANCE_CELL_STEPS : [cells]) {
        grid = distanceGrid(geometry, candidate);
        if (cells !== null || distanceError(geometry, grid) <= DISTANCE_TOLERANCE) break;
    }
    const { x0, y0, step, nx, ny, tenths } = grid,
        rows = [];
    for (let j = 0; j < ny; j += 1) {
        let row = '';
        for (let i = 0; i < nx; i += 1) {
            const tenth = tenths[j * nx + i];
            row +=
                tenth < 0
                    ? `-${String(-tenth).padStart(DISTANCE_WIDTH - 1, '0')}`
                    : String(tenth).padStart(DISTANCE_WIDTH, '0');
        }
        rows.push(row);
    }
    return [DISTANCE_MARKER, String(nx), String(ny), decimal(x0), decimal(y0), decimal(step), ...rows].join(
        ';',
    );
}
// 저장된 거리 지도의 칸 수를 칸 간격에서 되찾는다(64·80·96·128 중 하나여야 한다).
function storedDistanceCells(contours, section) {
    const step = Number(section.split(';')[5]);
    const cells = Math.round((distanceGeometry(contours).extent * 1.5) / step);
    return DISTANCE_CELL_STEPS.includes(cells) ? cells : null;
}

// 맞닿은 이음매(같은 직선 위, 바깥 법선이 반대)와 겹치는 조각 안쪽을 뺀다. 아래 윤곽이 이것으로 조각 합집합의 경계를 만든다.
export function exposedEdges(pieces) {
    const orientation = (piece) => (polygonArea(piece) < 0 ? -1 : 1);
    const edgesOf = (piece, o) =>
        piece.map((a, index) => {
            const b = piece[(index + 1) % piece.length];
            const dx = b.x - a.x,
                dy = b.y - a.y,
                length = Math.sqrt(dx * dx + dy * dy);
            return {
                a,
                b,
                dx,
                dy,
                length,
                ux: dx / length,
                uy: dy / length,
                nx: (o * dy) / length,
                ny: (-o * dx) / length,
            };
        });
    const shapes = pieces.map((piece) => ({
        piece,
        o: orientation(piece),
        edges: edgesOf(piece, orientation(piece)),
    }));
    return shapes.map(({ o, edges }, index) => ({
        o,
        edges: edges.map((edge) => {
            let spans = [[0, 1]];
            const cut = (t0, t1) => {
                if (t1 <= t0 + EPSILON) return;
                spans = spans.flatMap(([s0, s1]) => {
                    if (t1 <= s0 + EPSILON || t0 >= s1 - EPSILON) return [[s0, s1]];
                    const out = [];
                    if (t0 > s0 + EPSILON) out.push([s0, t0]);
                    if (t1 < s1 - EPSILON) out.push([t1, s1]);
                    return out;
                });
            };
            for (const [other, shape] of shapes.entries()) {
                if (other === index) continue;
                for (const face of shape.edges) {
                    // 맞닿은 이음매: 같은 직선 위, 바깥 법선이 반대. 겹친 조각의 같은 방향 변은 경계에 한 번만 남도록 앞 조각 것만 둔다.
                    if (Math.abs(edge.ux * face.uy - edge.uy * face.ux) > 1e-6) continue;
                    const facing = edge.nx * face.nx + edge.ny * face.ny;
                    if (facing > -1 + 1e-6 && !(facing > 0 && other < index)) continue;
                    if (Math.abs(edge.ux * (face.a.y - edge.a.y) - edge.uy * (face.a.x - edge.a.x)) > 1e-6)
                        continue;
                    const t0 =
                        ((face.a.x - edge.a.x) * edge.ux + (face.a.y - edge.a.y) * edge.uy) / edge.length;
                    const t1 =
                        ((face.b.x - edge.a.x) * edge.ux + (face.b.y - edge.a.y) * edge.uy) / edge.length;
                    cut(Math.max(0, Math.min(t0, t1)), Math.min(1, Math.max(t0, t1)));
                }
                // 다른 조각 안쪽에 든 부분(겹치는 조각): 선분을 그 조각의 반평면들로 자른다
                let low = 0,
                    high = 1;
                for (const face of shape.edges) {
                    const s0 = (edge.a.x - face.a.x) * face.nx + (edge.a.y - face.a.y) * face.ny;
                    const s1 = (edge.b.x - face.a.x) * face.nx + (edge.b.y - face.a.y) * face.ny;
                    if (s0 >= -EPSILON && s1 >= -EPSILON) {
                        low = 1;
                        high = 0;
                        break;
                    }
                    if (s0 < -EPSILON && s1 < -EPSILON) continue;
                    const t = s0 / (s0 - s1);
                    if (s0 >= -EPSILON) low = Math.max(low, t);
                    else high = Math.min(high, t);
                }
                if (high > low + EPSILON) cut(low, high);
            }
            return { edge, spans };
        }),
    }));
}

// 조각 숫자 뒤에 `;outline/1;` + 실행기가 그대로 표에 옮기는 덩어리
//   [선분 수 n; 묶음 수 G; 묶음 위치 5; 선분 위치 5+6G] + 묶음 [x0;x1;y0;y1;첫 선분 위치;선분 수]×G(선분 4개씩)
//   + 선분 [ax;ay;bx;by;nx;ny;x0;x1;y0;y1;볼록 시작;0]×n   (위치는 덩어리 첫 칸이 1인 상대 위치, 모양 로컬 소스 단위)
// 선분 = 조각 합집합의 경계(노출 구간)를 이어 붙인 닫힌 고리들. 고체는 진행 방향 왼쪽이고 n = (dy, −dx)/길이가 바깥 법선,
// 같은 직선으로 이어지는 선분은 하나로 합친다. 볼록 시작 = 앞 선분에서 왼쪽으로 꺾임(그 꼭짓점이 상대 안에 들면 꼭짓점 접촉).
// 조각에서 결정적으로 다시 계산되므로 문서 변환은 다시 만들어 비교한다. 고리를 닫지 못하면(수치 틈) null — 구역을 붙이지 않고

const OUTLINE_MARKER = 'outline/1';
const OUTLINE_GROUP_SIZE = 4;
const OUTLINE_ROUND = 1e6;
const OUTLINE_SNAP = 1e-5;
const OUTLINE_COLLINEAR = 1e-5;
function outlineLoops(pieces) {
    const round = (value) => Math.round(value * OUTLINE_ROUND) / OUTLINE_ROUND;
    const vertices = [];
    // 조각마다 따로 계산한 끝점이 같은 점이 되도록 가까운 점을 하나로 모은다.
    const vertexOf = (point) => {
        let index = vertices.findIndex(
            (vertex) =>
                Math.abs(vertex.x - point.x) <= OUTLINE_SNAP && Math.abs(vertex.y - point.y) <= OUTLINE_SNAP,
        );
        if (index < 0) index = vertices.push(point) - 1;
        return index;
    };
    const segments = [];
    for (const { o, edges } of exposedEdges(pieces)) {
        for (const { edge, spans } of edges) {
            for (const [t0, t1] of spans) {
                const from = vertexOf({
                    x: round(edge.a.x + edge.dx * t0),
                    y: round(edge.a.y + edge.dy * t0),
                });
                const to = vertexOf({ x: round(edge.a.x + edge.dx * t1), y: round(edge.a.y + edge.dy * t1) });
                if (from !== to) segments.push(o > 0 ? { from, to } : { from: to, to: from });
            }
        }
    }
    const direction = (segment) => ({
        x: vertices[segment.to].x - vertices[segment.from].x,
        y: vertices[segment.to].y - vertices[segment.from].y,
    });
    const outgoing = new Map();
    for (const segment of segments) {
        if (!outgoing.has(segment.from)) outgoing.set(segment.from, []);
        outgoing.get(segment.from).push(segment);
    }

    // 가장 왼쪽으로 꺾는 선분(같은 고체를 계속 감싸는 쪽)을 고른다.
    const used = new Set(),
        loops = [];
    for (const first of segments) {
        if (used.has(first)) continue;
        const loop = [];
        for (let current = first; current;) {
            used.add(current);
            loop.push(current);
            const d = direction(current);
            let best = null,
                bestTurn = -Infinity;
            for (const next of outgoing.get(current.to) || []) {
                if (used.has(next)) continue;
                const e = direction(next);
                const turn = Math.atan2(d.x * e.y - d.y * e.x, d.x * e.x + d.y * e.y);
                if (turn > bestTurn) {
                    best = next;
                    bestTurn = turn;
                }
            }
            current = best;
        }
        if (loop.at(-1).to !== loop[0].from) return null;
        // 같은 직선으로 이어지는 선분 합치기(띠 분해가 변을 가로로 잘라 놓은 것)
        const collinear = (left, right) => {
            const d = direction(left),
                e = direction(right);
            return (
                d.x * e.x + d.y * e.y > 0 &&
                Math.abs(d.x * e.y - d.y * e.x) <=
                    OUTLINE_COLLINEAR * Math.sqrt((d.x * d.x + d.y * d.y) * (e.x * e.x + e.y * e.y))
            );
        };
        const merged = [];
        for (const segment of loop) {
            const last = merged.at(-1);
            if (last && collinear(last, segment)) last.to = segment.to;
            else merged.push({ ...segment });
        }
        if (merged.length > 1 && collinear(merged.at(-1), merged[0])) merged[0].from = merged.pop().from;
        if (merged.length < 3) return null;
        loops.push(merged.map((segment) => [vertices[segment.from], vertices[segment.to]]));
    }
    return loops.length ? loops : null;
}
function outlineSection(pieces) {
    const loops = outlineLoops(pieces);
    if (loops === null) return null;
    const records = loops.flatMap((loop) =>
        loop.map(([a, b], index) => {
            const previous = loop[(index + loop.length - 1) % loop.length][0];
            const dx = b.x - a.x,
                dy = b.y - a.y,
                length = Math.sqrt(dx * dx + dy * dy);
            const convex = (a.x - previous.x) * dy - (a.y - previous.y) * dx > 1e-9 ? 1 : 0;
            return [
                a.x,
                a.y,
                b.x,
                b.y,
                dy / length,
                -dx / length,
                Math.min(a.x, b.x),
                Math.max(a.x, b.x),
                Math.min(a.y, b.y),
                Math.max(a.y, b.y),
                convex,
                0,
            ];
        }),
    );
    const count = records.length,
        groups = Math.ceil(count / OUTLINE_GROUP_SIZE);
    const segmentsAt = 5 + 6 * groups;
    const groupRecords = [];
    for (let group = 0; group < groups; group += 1) {
        const part = records.slice(group * OUTLINE_GROUP_SIZE, (group + 1) * OUTLINE_GROUP_SIZE);
        groupRecords.push(
            Math.min(...part.map((record) => record[6])),
            Math.max(...part.map((record) => record[7])),
            Math.min(...part.map((record) => record[8])),
            Math.max(...part.map((record) => record[9])),
            segmentsAt + group * OUTLINE_GROUP_SIZE * 12,
            part.length,
        );
    }
    return [
        OUTLINE_MARKER,
        ...[count, groups, 5, segmentsAt, ...groupRecords, ...records.flat()].map(decimal),
    ].join(';');
}

// 조각 숫자에 윤곽 구역을 붙인다. 윤곽이 없거나(고리를 닫지 못함) 붙이면 크기 상한을 넘으면 조각 숫자만 둔다.
function withOutline(piecesPacket, pieces) {
    const outline = outlineSection(pieces);
    const packet = outline === null ? piecesPacket : `${piecesPacket};${outline}`;
    return new TextEncoder().encode(packet).length > MAX_BYTES ? piecesPacket : packet;
}

// 뒤에 붙는 실행용 구역(거리 지도 또는 윤곽)을 떼어 낸다.
function splitSections(packet) {
    const at = packet.indexOf(`;${OUTLINE_MARKER};`);
    if (at >= 0) return { pieces: packet.slice(0, at), distance: null, outline: packet.slice(at + 1) };
    return { ...splitDistance(packet), outline: null };
}

// 거리 지도 구간의 모양만 확인한다(값의 정확성은 문서 검증에서 다시 계산해 비교한다).
function splitDistance(packet) {
    const at = packet.indexOf(`;${DISTANCE_MARKER};`);
    if (at < 0) return { pieces: packet, distance: null };
    const distance = packet.slice(at + 1);
    const tokens = distance.split(';');
    const nx = Number(tokens[1]),
        ny = Number(tokens[2]);
    if (
        !Number.isSafeInteger(nx) ||
        !Number.isSafeInteger(ny) ||
        nx < 2 ||
        ny < 2 ||
        tokens.length !== 6 + ny ||
        ![tokens[3], tokens[4], tokens[5]].every((value) => /^-?(?:0|[1-9]\d*)(?:\.\d+)?$/.test(value)) ||
        !(Number(tokens[5]) > 0) ||
        tokens.slice(6).some((row) => row.length !== nx * DISTANCE_WIDTH || !/^[-0-9]+$/.test(row))
    ) {
        fail('COLLIDER_DISTANCE_INVALID');
    }
    return { pieces: packet.slice(0, at), distance };
}

// 실행기의 실제 충돌 연결은 별도로 검증해야 한다.
export function encodeColliderPieces(pieces, sourceSize = null, grouped = undefined) {
    if (!Array.isArray(pieces) || !pieces.length) fail('COLLIDER_PIECES_INVALID');
    grouped ??= Boolean(sourceSize && pieces.length >= MIN_GROUPED_PIECES);
    const size = sourceSize === null ? null : sourceSizeOf(sourceSize);
    if (grouped && !size) fail('COLLIDER_PIECE_SOURCE_SIZE_INVALID');
    const tokens = size
        ? [
              grouped ? GROUPED_SCHEMA : SCALED_SCHEMA,
              decimal(size.width),
              decimal(size.height),
              String(pieces.length + (grouped ? Math.ceil(pieces.length / GROUP_SIZE) : 0)),
          ]
        : [SCHEMA, String(pieces.length)];
    for (let start = 0; start < pieces.length; start += grouped ? GROUP_SIZE : 1) {
        const group = pieces.slice(start, start + (grouped ? GROUP_SIZE : 1)).map(pieceOf);
        const encoded = group.map((piece) => [
            String(piece.length),
            ...piece.flatMap((point) => [decimal(point.x), decimal(point.y)]),
        ]);
        if (grouped) {
            const points = group.flat();
            const bounds = [
                Math.min(...points.map((point) => point.y)),
                Math.max(...points.map((point) => point.y)),
            ];
            const maxAbsX = Math.max(...points.map((point) => Math.abs(point.x)));
            const payloadLength =
                encoded.flat().join(';').length + (start + group.length < pieces.length ? 1 : 0);
            tokens.push(
                '0',
                String(group.length),
                String(payloadLength),
                ...bounds.map(decimal),
                decimal(maxAbsX),
            );
        }
        for (const item of encoded) tokens.push(...item);
    }
    const packet = tokens.join(';');
    if (new TextEncoder().encode(packet).length > MAX_BYTES) fail('COLLIDER_PIECE_PACKET_LIMIT');
    return packet;
}

// `;set/1;`은 시작 때 전부 표에 굽는 꼴, `;set/2;`는 표에 다 못 넣는 모음을 글자로 두고 쪽 자리에 번갈아 불러오는 꼴이다.
const SET_MARKER = ';set/';
const SET_ALL = ';set/1;';
const SET_PAGED = ';set/2;';
export const COLLIDER_SET_TABLE_LIMIT = 4800;
// 쪽 자리 전체 크기(모양 표 칸, 광선·닿음 줄, 광선 항목) — 실행기가 시작 때 이만큼 잡아 둔다. 나머지 표는 다른 콜라이더 몫이다.
export const COLLIDER_PAGE_CELLS = 4400;
export const COLLIDER_PAGE_ROWS = 480;
export const COLLIDER_PAGE_ENTRIES = 1440;
export const COLLIDER_PAGE_SLOTS = 12;
const SHAPE_ITEM = /^shape:([^:|;]+):(\d+)\/(\d+):/;

const setAt = (source) => {
    const at = source.indexOf(SET_MARKER),
        separator = source.indexOf('|');
    return source.startsWith('{') || (separator >= 0 && separator < at) ? -1 : at;
};
const withoutSet = (source) => {
    const at = setAt(source);
    if (at < 0) return source;
    const separator = source.indexOf('|', at);
    return source.slice(0, at) + (separator < 0 ? '' : source.slice(separator));
};
const runtimePacket = (document) => withoutSet(document).split('|', 1)[0];

// 작성 자료 칸 → 공통 문서·적용 범위·모양별 문서
export function readColliderValues(values) {
    const first = typeof values?.[0] === 'string' ? values[0] : null;
    const shapes = [];
    for (const item of (values || []).slice(1)) {
        const match = typeof item === 'string' ? SHAPE_ITEM.exec(item) : null;
        if (match)
            shapes.push({
                picture: match[1],
                index: Number(match[2]),
                total: Number(match[3]),
                document: item.slice(match[0].length),
            });
    }
    const at = first === null ? -1 : setAt(first);
    const group =
        at >= 0 && first.startsWith(SET_PAGED, at)
            ? Number(first.slice(at + SET_PAGED.length).split(';', 5)[4])
            : 1;
    return {
        common: first === null ? null : withoutSet(first),
        scope: at >= 0 ? 'shape' : 'object',
        shapes,
        ...(group > 1 ? { group } : {}),
    };
}

// 오브젝트를 복사하면 모양 번호(id)가 모두 새로 매겨진다 — 아는 번호가 없고 모양 수가 같을 때만 자리로 다시 잇는다(모양을 지운 경우와 가른다)
export function placeColliderShapes(shapes, pictures) {
    const known = new Set(pictures);
    const copied =
        shapes.length &&
        !shapes.some((item) => known.has(item.picture)) &&
        shapes.every((item) => item.total === pictures.length);
    const placed = copied ? shapes.map((item) => ({ ...item, picture: pictures[item.index - 1] })) : shapes;
    return placed.map((item) =>
        known.has(item.picture)
            ? { ...item, index: pictures.indexOf(item.picture) + 1, total: pictures.length }
            : item,
    );
}

// 패킷 → 모양 표에 들어갈 칸 그대로(physics-shape-bake가 만드는 것과 같은 값). 표 위치는 첫 칸이 1인 상대 위치, 글자 칸은 0으로 두고 불러올 때 채운다.
function pageImage(packet) {
    const { pieces: piecesPart, outline } = splitSections(packet);
    const pieces = decodeColliderPieces(piecesPart);
    const { sourceSize } = header(piecesPart.split(';'));
    const cells = [];
    const groups = [];
    let cursor = 9;
    for (let start = 0; start < pieces.length; start += 8) {
        const group = pieces.slice(start, start + 8),
            points = group.flat();
        const xs = points.map((point) => point.x),
            ys = points.map((point) => point.y);
        groups.push(
            ...[Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys), cursor, group.length].map(
                decimal,
            ),
        );
        for (const piece of group) {
            cells.push(
                String(piece.length),
                ...piece.flatMap((point) => [decimal(point.x), decimal(point.y)]),
            );
            cursor += 1 + piece.length * 2;
        }
    }
    const points = pieces.flat();
    const tokens = outline?.split(';') ?? [];
    const outlined = tokens.length === 5 + 6 * Number(tokens[2]) + 12 * Number(tokens[1]);
    const image = [
        '0',
        decimal(cursor),
        decimal(Math.max(...points.map((point) => Math.abs(point.x)))),
        decimal(Math.max(...points.map((point) => Math.abs(point.y)))),
        String(pieces.length),
        decimal(sourceSize?.width ?? 0),
        decimal(sourceSize?.height ?? 0),
        '0',
        ...cells,
        ...groups,
        outlined ? '1' : '0',
        ...(outlined ? tokens.slice(1) : []),
    ];
    // 광선 열 색인에 들어갈 항목 수의 위 끝(열 경계 반올림 차이를 양쪽 한 칸씩 잡는다)
    const columns = Math.min(8, Math.max(1, Math.floor((pieces.length + 2) / 3)));
    const left = Math.min(...points.map((point) => point.x)) - 0.01;
    const width = (Math.max(...points.map((point) => point.x)) + 0.01 - left) / columns;
    const entries = pieces.reduce((sum, piece) => {
        const xs = piece.map((point) => point.x);
        const from = Math.max(0, Math.floor((Math.min(...xs) - left) / width) - 1);
        const to = Math.min(columns - 1, Math.floor((Math.max(...xs) - left) / width) + 1);
        return sum + Math.max(1, to - from + 1);
    }, 0);
    return { text: image.join(';'), cells: image.length, pieces: pieces.length, entries };
}

// 쪽 자리 수: 한 쪽에 가장 큰 문서가 들어가야 한다. 2 미만이면 쪽을 바꿀 자리가 없어 쓸 수 없다.
function pageSlots(images) {
    const most = (key) => Math.max(...images.map((image) => image[key]));
    return Math.min(
        COLLIDER_PAGE_SLOTS,
        Math.floor(COLLIDER_PAGE_CELLS / most('cells')),
        Math.floor(COLLIDER_PAGE_ROWS / most('pieces')),
        Math.floor(COLLIDER_PAGE_ENTRIES / most('entries')),
    );
}

// group 2: 그림이 둘씩 한 구간(고리 앞뒤처럼 번갈아 쓰는 짝)이라 이웃이 짝 + 다음 구간이다
function pagedTail(common, used, total, group) {
    const documents = [],
        order = new Map();
    const docOf = (packet) => {
        if (!order.has(packet)) {
            documents.push(packet);
            order.set(packet, documents.length);
        }
        return order.get(packet);
    };
    const own = new Map(used.map((item) => [item.index, runtimePacket(item.document)]));
    const map = Array.from({ length: total }, (_, index) => docOf(own.get(index + 1) ?? common));
    const images = documents.map(pageImage);
    const slots = pageSlots(images);
    if (slots < 2) return null;
    return `${SET_PAGED}${total};${documents.length};${slots};${order.get(common) ?? 0};${group};${map.join(';')};${images
        .map((image) => `${image.cells};${image.pieces};${image.text.length};${image.text};`)
        .join('')}`;
}

// 표에 다 못 넣는 모음이 쪽으로도 안 되면(문서 하나가 너무 큼) false
export function colliderSetFits(documents) {
    const packets = [...new Set(documents.map(runtimePacket))];
    if (colliderTableCells(packets) <= COLLIDER_SET_TABLE_LIMIT) return true;
    try {
        return pageSlots(packets.map(pageImage)) >= 2;
    } catch {
        return false;
    }
}

export function writeColliderValues({ common, scope, shapes, group = 1 }, pictures) {
    if (typeof common !== 'string') fail('COLLIDER_COMMON_MISSING');
    if (common.startsWith('{')) fail('COLLIDER_COMMON_LEGACY');
    const placed = placeColliderShapes(shapes, pictures);
    const known = new Set(pictures);
    const used = placed.filter((item) => known.has(item.picture)).sort((a, b) => a.index - b.index);
    const whole = () =>
        `${SET_ALL}${pictures.length};${used.length};${used
            .map((item) => {
                const packet = runtimePacket(item.document);
                return `${item.index};${packet.length};${packet};`;
            })
            .join('')}`;
    const paged = () => {
        if (colliderTableCells([common, ...used.map((item) => item.document)]) <= COLLIDER_SET_TABLE_LIMIT)
            return null;
        try {
            return pagedTail(runtimePacket(common), used, pictures.length, group);
        } catch {
            return null;
        }
    };
    const tail = scope === 'shape' ? (paged() ?? whole()) : '';
    const clean = withoutSet(common);
    const separator = clean.indexOf('|');
    const head = separator < 0 ? clean : clean.slice(0, separator);
    return [
        `${head}${tail}${separator < 0 ? '' : clean.slice(separator)}`,
        ...placed.map(
            (item) => `shape:${item.picture}:${item.index}/${item.total ?? pictures.length}:${item.document}`,
        ),
    ];
}

// 모양 표가 쓸 칸 수(겹치는 패킷은 한 번만). 표는 5000칸을 넘으면 앞이 잘려 모든 몸체의 모양이 어긋난다.
export function colliderTableCells(documents) {
    const packets = new Set(documents.map(runtimePacket));
    let cells = 0;
    for (const packet of packets) {
        const pieces = packet.split(';').length;
        cells += pieces + 8 + 6 * Math.ceil(pieces / 16);
    }
    return cells;
}

export function decodeColliderPieces(source) {
    if (typeof source !== 'string' || new TextEncoder().encode(source).length > MAX_BYTES) {
        fail('COLLIDER_PIECE_PACKET_INVALID');
    }
    const sections = splitSections(source);
    const packet = sections.pieces;
    const tokens = packet.split(';');
    const { countIndex, sourceSize } = header(tokens);
    const grouped = tokens[0] === GROUPED_SCHEMA;
    const count = Number(tokens[countIndex]);
    if (!Number.isSafeInteger(count) || count < 1 || count > Math.floor(tokens.length / (grouped ? 5 : 7))) {
        fail('COLLIDER_PIECE_PACKET_INVALID');
    }
    const pieces = [];
    let cursor = countIndex + 1;
    for (let index = 0; index < count; index += 1) {
        const length = Number(tokens[cursor++]);
        if (grouped && length === 0) {
            if (cursor + 5 > tokens.length) fail('COLLIDER_PIECE_PACKET_INVALID');
            cursor += 5;
            continue;
        }
        if (![3, 4].includes(length) || cursor + length * 2 > tokens.length) {
            fail('COLLIDER_PIECE_PACKET_INVALID');
        }
        const points = [];
        for (let vertex = 0; vertex < length; vertex += 1) {
            const x = tokens[cursor++],
                y = tokens[cursor++];
            if (!/^-?(?:0|[1-9]\d*)(?:\.\d+)?$/.test(x) || !/^-?(?:0|[1-9]\d*)(?:\.\d+)?$/.test(y)) {
                fail('COLLIDER_PIECE_PACKET_INVALID');
            }
            points.push({ x: Number(x), y: Number(y) });
        }
        pieces.push(pieceOf(points));
    }
    if (cursor !== tokens.length) fail('COLLIDER_PIECE_PACKET_INVALID');

    if (grouped && encodeColliderPieces(pieces, sourceSize, true) !== packet) {
        fail('COLLIDER_PIECE_PACKET_INVALID');
    }

    // 원본으로 읽는다(거부하면 편집기 열기가 멈춤 — 코덱스 교차 검토 cr-20261010025749-ngmx 반례). 어긋난 윤곽은
    // upgradeColliderPacket이 다시 계산한다.
    return Object.freeze(pieces);
}

let presetCircle = null;
function presetCirclePacket() {
    if (presetCircle === null) {
        const points = Array.from({ length: 16 }, (_, index) => {
            const angle = (index * Math.PI) / 8;
            return {
                x: Math.round(50 * Math.cos(angle) * 1e6) / 1e6,
                y: Math.round(50 * Math.sin(angle) * 1e6) / 1e6,
            };
        });
        presetCircle = encodeColliderDocument(
            {
                schema: 'entryroot.collider-path/1',
                id: 'preset-circle',
                name: '원형',
                fillRule: 'evenodd',
                contours: [
                    {
                        start: points[0],
                        closed: true,
                        segments: [...points.slice(1), points[0]].map((to) => ({ kind: 'line', to })),
                    },
                ],
            },
            'evenodd',
            { width: 100, height: 100 },
        ).split('|')[0];
    }
    return presetCircle;
}

export function encodeColliderRuntimePacket(pieces, sourceSize = null) {
    return withOutline(encodeColliderPieces(pieces, sourceSize), pieces.map(pieceOf));
}

// 부분과 편집 정보('|' 뒤)는 바이트 그대로 둔다. 원형 프리셋(바이트로 알아봄)·이미 맞는 패킷·읽을 수 없는 패킷은 null(그대로 둠).
export function upgradeColliderPacket(source) {
    if (typeof source !== 'string' || source.startsWith('{') || setAt(source) >= 0) return null;
    const separator = source.indexOf('|');
    const packet = separator < 0 ? source : source.slice(0, separator);
    if (packet === presetCirclePacket()) return null;
    let pieces;
    try {
        pieces = decodeColliderPieces(packet);
    } catch {
        return null;
    }
    const piecesOnly = splitSections(packet).pieces;
    const next = withOutline(piecesOnly, pieces);
    if (next === packet) return null;
    const withEditing = (body) => (separator < 0 ? body : `${body}${source.slice(separator)}`);
    const upgraded = withEditing(next);
    if (new TextEncoder().encode(upgraded).length <= MAX_BYTES) return upgraded;

    // 거절해 편집할 수 없게 되고(코덱스 반례 cr-20261011021940-72n1: 262,100 → 262,384바이트), 원본을 그대로 두면 OFF에서 조각을
    // 고친 패킷의 어긋난 옛 윤곽이 실행기로 그대로 넘어가 충돌이 틀린다(반례 cr-20261011024340-lea3: 조각 최대 x 4000·윤곽 최대 x 40).
    // ① 편집 정보가 조각과 맞지 않는 문서(OFF에서 고침 — decodeColliderDocument가 편집 정보를 버리고 조각으로 편집한다)는 쓰이지 않는
    // 편집 정보를 빼고 새 윤곽을 붙인다(정확·빠름). ② 맞는 작성 문서는 사용자가 그린 곡선(편집 정보)을 지키고 윤곽을 뺀다 — 실행기는
    // 윤곽이 없으면 조각 합집합으로 정확히 계산한다(느림, official_physics_shape_collision.mjs '윤곽 없음 = 합집합').
    let authored = false;
    try {
        authored = decodeColliderDocument(source).format === 'authored';
    } catch {
        authored = false;
    }
    if (!authored && separator >= 0 && new TextEncoder().encode(next).length <= MAX_BYTES) return next;
    const fallback = withEditing(piecesOnly);
    return fallback === source ? null : fallback;
}

// 윤곽이 빠진 저장본은 실행기가 조각 합집합으로 계산해 느려진다. 옛 JSON·묶음·원형 프리셋은 윤곽을 쓰지 않으므로 해당 없음.
export function colliderOutlineMissing(source) {
    if (typeof source !== 'string' || source.startsWith('{') || setAt(source) >= 0) return false;
    const separator = source.indexOf('|');
    const packet = separator < 0 ? source : source.slice(0, separator);
    return packet !== presetCirclePacket() && !packet.includes(`;${OUTLINE_MARKER};`);
}

// 이전 문서(버전 표기 없음)는 원래 분해·허용오차로만 다시 계산해 저장 조각과 일치를 확인한다.
export const COLLIDER_DECOMPOSITION = 2;
function piecesFromPath(path, mode, tolerance = 0.25, decomposition = 1) {
    const options = { merge: decomposition >= 2 };
    if (mode === 'evenodd') return decomposeEvenOdd(flattenColliderPath(path, { tolerance }), options);
    if (mode !== 'piece-union') fail('COLLIDER_DOCUMENT_MODE_INVALID');
    return path.contours.flatMap((contour) =>
        decomposeEvenOdd(
            flattenColliderPath(
                {
                    ...path,
                    contours: [contour],
                },
                { tolerance },
            ),
            options,
        ),
    );
}

// 허용오차는 윤곽 제어점 범위의 0.5%로 하되 1보다 작게 하지 않는다(작은 윤곽은 이전과 같다).
function authoringTolerance(path) {
    const points = path.contours.flatMap((contour) => [
        contour.start,
        ...contour.segments.flatMap((segment) =>
            segment.kind === 'line' ? [segment.to] : [segment.c1, segment.c2, segment.to],
        ),
    ]);
    const xs = points.map((point) => point.x),
        ys = points.map((point) => point.y);
    const size = Math.max(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys));
    return Math.max(1, Math.round(size * 0.005 * 1000) / 1000);
}

//  모양에서 단순화해 얻었을 때, 화면 장면(Paper JSON)을 gzip + base64로 편집 정보에 함께 둔다. 실행기는 첫 구분자 앞 조각만 읽는다.
//  base64에는 ';'·'|'·따옴표가 없어 실행기의 토큰 읽기·작성 자료 JSON 크기에 영향이 적다.
const EDITOR_SCENE = /^gz64:[A-Za-z0-9+/]+={0,2}$/;

export async function packEditorScene(json) {
    if (typeof json !== 'string' || !json) fail('COLLIDER_EDITOR_SCENE_INVALID');
    const stream = new Blob([new TextEncoder().encode(json)])
        .stream()
        .pipeThrough(new CompressionStream('gzip'));
    const bytes = new Uint8Array(await new Response(stream).arrayBuffer());
    let binary = '';
    for (let index = 0; index < bytes.length; index += 0x8000)
        binary += String.fromCharCode(...bytes.subarray(index, index + 0x8000));
    return `gz64:${btoa(binary)}`;
}

export async function unpackEditorScene(text) {
    if (typeof text !== 'string' || !EDITOR_SCENE.test(text)) fail('COLLIDER_EDITOR_SCENE_INVALID');
    const binary = atob(text.slice(5));
    const bytes = Uint8Array.from(binary, (char) => char.charCodeAt(0));
    const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'));
    return new TextDecoder().decode(await new Response(stream).arrayBuffer());
}

// 뒤의 곡선은 그 숫자 윤곽과 다시 계산해 일치할 때만 편집 정보로 신뢰한다.

// 옛 문서 검증(decodeColliderDocument)에서만 다시 계산한다.

// 편집용 윤곽은 실행 시 충돌 계산에 사용하는 조각과 별도로 보존한다.
export function encodeColliderDocument(source, mode = 'evenodd', sourceSize = null, options = {}) {
    const path = validateColliderPath(source);
    if (
        options.editor !== undefined &&
        (typeof options.editor !== 'string' || !EDITOR_SCENE.test(options.editor))
    ) {
        fail('COLLIDER_EDITOR_SCENE_INVALID');
    }

    const tolerance = authoringTolerance(path);
    const decomposition = COLLIDER_DECOMPOSITION;
    const pieces = piecesFromPath(path, mode, tolerance, decomposition);
    const piecesPacket = encodeColliderPieces(pieces, sourceSize);
    const packet = options.outline ? withOutline(piecesPacket, pieces.map(pieceOf)) : piecesPacket;
    const metadata =
        options.editor === undefined
            ? { mode, path, tolerance, decomposition }
            : { mode, path, tolerance, decomposition, editor: options.editor };
    const document = `${packet}|${JSON.stringify(metadata)}`;
    if (new TextEncoder().encode(document).length > MAX_BYTES) fail('COLLIDER_DOCUMENT_LIMIT');
    return document;
}

function pathFromPieces(pieces) {
    if (pieces.length > 64) fail('COLLIDER_DOCUMENT_EDITOR_CONTOUR_LIMIT');
    return validateColliderPath({
        schema: 'entryroot.collider-path/1',
        id: 'body',
        name: '콜라이더',
        fillRule: 'evenodd',
        contours: pieces.map((piece) => ({
            start: piece[0],
            closed: true,
            segments: [...piece.slice(1), piece[0]].map((to) => ({ kind: 'line', to })),
        })),
    });
}

export function decodeColliderDocument(whole) {
    if (typeof whole !== 'string' || new TextEncoder().encode(whole).length > MAX_BYTES) {
        fail('COLLIDER_DOCUMENT_INVALID');
    }
    const source = withoutSet(whole);

    if (source.startsWith('{')) {
        const path = validateColliderPath(JSON.parse(source));
        const pieces = piecesFromPath(path, 'evenodd');
        return { path, pieces, mode: 'evenodd', format: 'legacy', sourceSize: null };
    }
    const separator = source.indexOf('|');
    const packet = separator < 0 ? source : source.slice(0, separator);
    const pieces = decodeColliderPieces(packet);
    const { sourceSize } = header(packet.split(';'));
    if (separator >= 0) {
        try {
            const metadata = JSON.parse(source.slice(separator + 1));
            const path = validateColliderPath(metadata.path);
            const decomposition =
                metadata.decomposition === COLLIDER_DECOMPOSITION ? COLLIDER_DECOMPOSITION : 1;
            if (metadata.decomposition !== undefined && decomposition === 1) {
                fail('COLLIDER_DOCUMENT_DECOMPOSITION_INVALID');
            }
            const tolerance =
                decomposition === 1 ? (metadata.tolerance === 1 ? 1 : 0.25) : metadata.tolerance;
            if (decomposition === 1 && metadata.tolerance !== undefined && metadata.tolerance !== 1) {
                fail('COLLIDER_DOCUMENT_TOLERANCE_INVALID');
            }
            if (decomposition === 2 && !(Number.isFinite(tolerance) && tolerance >= 1 && tolerance <= 1000)) {
                fail('COLLIDER_DOCUMENT_TOLERANCE_INVALID');
            }

            // 거리 지도가 다른 모양을 가리키게 되므로 아래 edited-off로 떨어진다.
            // 윤곽은 조각에서 다시 계산되는 값이라 여기서 보지 않는다(어긋나면 upgradeColliderPacket이 다시 만든다).
            const parts = splitSections(packet);
            if (
                encodeColliderPieces(
                    piecesFromPath(path, metadata.mode, tolerance, decomposition),
                    sourceSize,
                    packet.startsWith(GROUPED_SCHEMA + ';'),
                ) === parts.pieces &&
                (parts.distance === null ||
                    (metadata.mode === 'evenodd' &&
                        (() => {
                            const contours = flattenColliderPath(path, { tolerance });
                            const cells = storedDistanceCells(contours, parts.distance);
                            return cells !== null && distanceSection(contours, cells) === parts.distance;
                        })()))
            ) {
                // 편집 화면 원본은 충돌 경로가 검증된 작성 문서에서만 믿는다(OFF에서 조각을 고쳤으면 버린다)
                const editor =
                    typeof metadata.editor === 'string' && EDITOR_SCENE.test(metadata.editor)
                        ? metadata.editor
                        : null;
                return { path, pieces, mode: metadata.mode, format: 'authored', sourceSize, editor };
            }
        } catch {
            /* OFF에서 숫자를 바꾼 경우 과거 곡선 정보는 사용하지 않는다. */
        }
    }
    return { path: pathFromPieces(pieces), pieces, mode: 'piece-union', format: 'edited-off', sourceSize };
}
