const DEFAULT_LIMITS = Object.freeze({
    maxContours: 64,
    maxSegments: 1024,
    maxFlattenedPoints: 16384,
    maxDepth: 16,
});

const SCHEMA = 'entryroot.collider-path/1';
const EPSILON = 1e-9;

function fail(code) {
    const error = new TypeError(code);
    error.code = code;
    throw error;
}

function finiteNumber(value, code = 'COLLIDER_PATH_NUMBER_INVALID') {
    if (typeof value !== 'number' || !Number.isFinite(value)) fail(code);
    return value;
}

function pointOf(value) {
    if (
        !value ||
        typeof value !== 'object' ||
        Array.isArray(value) ||
        Object.keys(value).length !== 2 ||
        !Object.hasOwn(value, 'x') ||
        !Object.hasOwn(value, 'y')
    ) {
        fail('COLLIDER_PATH_POINT_INVALID');
    }
    return Object.freeze({ x: finiteNumber(value.x), y: finiteNumber(value.y) });
}

function samePoint(left, right, epsilon = EPSILON) {
    return Math.abs(left.x - right.x) <= epsilon && Math.abs(left.y - right.y) <= epsilon;
}

function cloneSegment(value) {
    if (
        !value ||
        typeof value !== 'object' ||
        Array.isArray(value) ||
        !['line', 'cubic'].includes(value.kind)
    ) {
        fail('COLLIDER_PATH_SEGMENT_INVALID');
    }
    if (value.kind === 'line') {
        if (Object.keys(value).length !== 2 || !Object.hasOwn(value, 'to')) {
            fail('COLLIDER_PATH_SEGMENT_INVALID');
        }
        return Object.freeze({ kind: 'line', to: pointOf(value.to) });
    }
    if (Object.keys(value).length !== 4 || !['c1', 'c2', 'to'].every((key) => Object.hasOwn(value, key))) {
        fail('COLLIDER_PATH_SEGMENT_INVALID');
    }
    return Object.freeze({
        kind: 'cubic',
        c1: pointOf(value.c1),
        c2: pointOf(value.c2),
        to: pointOf(value.to),
    });
}

function limitsOf(options = {}) {
    const limits = { ...DEFAULT_LIMITS, ...(options.limits || {}) };
    for (const [name, value] of Object.entries(limits)) {
        if (!Number.isInteger(value) || value < 1) fail(`COLLIDER_PATH_LIMIT_INVALID:${name}`);
    }
    return limits;
}

export function validateColliderPath(value, options = {}) {
    const limits = limitsOf(options);
    if (
        !value ||
        typeof value !== 'object' ||
        Array.isArray(value) ||
        Object.keys(value).length !== 5 ||
        value.schema !== SCHEMA ||
        typeof value.id !== 'string' ||
        !/^[a-z][a-z0-9_-]{0,63}$/.test(value.id) ||
        typeof value.name !== 'string' ||
        !value.name.trim() ||
        value.name.length > 40 ||
        value.fillRule !== 'evenodd' ||
        !Array.isArray(value.contours) ||
        !value.contours.length ||
        value.contours.length > limits.maxContours
    ) {
        fail('COLLIDER_PATH_DOCUMENT_INVALID');
    }
    let segmentCount = 0;
    const contours = value.contours.map((contour) => {
        if (
            !contour ||
            typeof contour !== 'object' ||
            Array.isArray(contour) ||
            Object.keys(contour).length !== 3 ||
            contour.closed !== true ||
            !Array.isArray(contour.segments) ||
            contour.segments.length < 2
        ) {
            fail('COLLIDER_PATH_CONTOUR_INVALID');
        }
        segmentCount += contour.segments.length;
        if (segmentCount > limits.maxSegments) fail('COLLIDER_PATH_SEGMENT_LIMIT');
        const start = pointOf(contour.start);
        const segments = contour.segments.map(cloneSegment);
        if (!samePoint(segments.at(-1).to, start)) fail('COLLIDER_PATH_CONTOUR_OPEN');
        return Object.freeze({ start, segments: Object.freeze(segments), closed: true });
    });
    return Object.freeze({
        schema: SCHEMA,
        id: value.id,
        name: value.name,
        fillRule: 'evenodd',
        contours: Object.freeze(contours),
    });
}

function distanceToLineSquared(point, start, end) {
    const dx = end.x - start.x;
    const dy = end.y - start.y;
    const lengthSquared = dx * dx + dy * dy;
    if (lengthSquared <= EPSILON) {
        const px = point.x - start.x;
        const py = point.y - start.y;
        return px * px + py * py;
    }
    const area = dy * point.x - dx * point.y + end.x * start.y - end.y * start.x;
    return (area * area) / lengthSquared;
}

function midpoint(left, right) {
    return { x: (left.x + right.x) / 2, y: (left.y + right.y) / 2 };
}

function flattenCubic(start, c1, c2, end, toleranceSquared, depth, maxDepth, output) {
    const flatness = Math.max(distanceToLineSquared(c1, start, end), distanceToLineSquared(c2, start, end));
    if (flatness <= toleranceSquared || depth >= maxDepth) {
        output.push({ x: end.x, y: end.y });
        return;
    }
    const a = midpoint(start, c1);
    const b = midpoint(c1, c2);
    const c = midpoint(c2, end);
    const d = midpoint(a, b);
    const e = midpoint(b, c);
    const split = midpoint(d, e);
    flattenCubic(start, a, d, split, toleranceSquared, depth + 1, maxDepth, output);
    flattenCubic(split, e, c, end, toleranceSquared, depth + 1, maxDepth, output);
}

export function flattenColliderPath(source, options = {}) {
    const path = validateColliderPath(source, options);
    const limits = limitsOf(options);
    const tolerance =
        options.tolerance === undefined
            ? 0.25
            : finiteNumber(options.tolerance, 'COLLIDER_PATH_TOLERANCE_INVALID');
    if (tolerance <= 0) fail('COLLIDER_PATH_TOLERANCE_INVALID');
    const contours = [];
    let pointCount = 0;
    for (const contour of path.contours) {
        const points = [{ x: contour.start.x, y: contour.start.y }];
        let cursor = contour.start;
        for (const segment of contour.segments) {
            if (segment.kind === 'line') {
                points.push({ x: segment.to.x, y: segment.to.y });
            } else {
                flattenCubic(
                    cursor,
                    segment.c1,
                    segment.c2,
                    segment.to,
                    tolerance * tolerance,
                    0,
                    limits.maxDepth,
                    points,
                );
            }
            cursor = segment.to;
            if (pointCount + points.length > limits.maxFlattenedPoints) {
                fail('COLLIDER_PATH_FLATTENED_POINT_LIMIT');
            }
        }
        if (!samePoint(points[0], points.at(-1))) points.push({ ...points[0] });
        const compact = points.filter((point, index) => index === 0 || !samePoint(point, points[index - 1]));
        if (compact.length < 4) fail('COLLIDER_PATH_CONTOUR_DEGENERATE');
        pointCount += compact.length;
        contours.push(compact);
    }
    assertSimpleContours(contours);
    return Object.freeze(
        contours.map((contour) => Object.freeze(contour.map((point) => Object.freeze(point)))),
    );
}

function orientation(a, b, c) {
    return (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x);
}

function within(value, left, right) {
    return value >= Math.min(left, right) - EPSILON && value <= Math.max(left, right) + EPSILON;
}

function segmentsIntersect(a, b, c, d) {
    const abC = orientation(a, b, c);
    const abD = orientation(a, b, d);
    const cdA = orientation(c, d, a);
    const cdB = orientation(c, d, b);
    if (
        ((abC > EPSILON && abD < -EPSILON) || (abC < -EPSILON && abD > EPSILON)) &&
        ((cdA > EPSILON && cdB < -EPSILON) || (cdA < -EPSILON && cdB > EPSILON))
    ) {
        return true;
    }
    const on = (p, q, r) =>
        Math.abs(orientation(p, q, r)) <= EPSILON && within(r.x, p.x, q.x) && within(r.y, p.y, q.y);
    return on(a, b, c) || on(a, b, d) || on(c, d, a) || on(c, d, b);
}

function assertSimpleContours(contours) {
    const edges = [];
    contours.forEach((contour, contourIndex) => {
        for (let index = 0; index < contour.length - 1; index += 1) {
            edges.push({
                contourIndex,
                index,
                count: contour.length - 1,
                a: contour[index],
                b: contour[index + 1],
            });
        }
    });
    for (let left = 0; left < edges.length; left += 1) {
        for (let right = left + 1; right < edges.length; right += 1) {
            const a = edges[left];
            const b = edges[right];
            if (a.contourIndex === b.contourIndex) {
                const distance = Math.abs(a.index - b.index);
                if (distance === 1 || distance === a.count - 1) continue;
            }
            if (segmentsIntersect(a.a, a.b, b.a, b.b)) fail('COLLIDER_PATH_SELF_INTERSECTION');
        }
    }
}

function xAt(edge, y) {
    const dy = edge.b.y - edge.a.y;
    if (Math.abs(dy) <= EPSILON) return Math.min(edge.a.x, edge.b.x);
    return edge.a.x + ((y - edge.a.y) * (edge.b.x - edge.a.x)) / dy;
}

function compactPolygon(points) {
    const output = points.filter((point, index) => index === 0 || !samePoint(point, points[index - 1]));
    if (output.length > 1 && samePoint(output[0], output.at(-1))) output.pop();
    return output;
}

export function polygonArea(points) {
    let twice = 0;
    for (let index = 0; index < points.length; index += 1) {
        const next = points[(index + 1) % points.length];
        twice += points[index].x * next.y - next.x * points[index].y;
    }
    return twice / 2;
}

// 기본값(false)은 이전 저장 문서를 같은 결과로 검증하기 위한 원래 분해다.
// 경계선을 지날 때마다 내부와 외부를 번갈아 선택해 구멍이 있는 윤곽도 분할한다.
export function decomposeEvenOdd(flattenedContours, options = {}) {
    if (!Array.isArray(flattenedContours) || !flattenedContours.length) {
        fail('COLLIDER_PATH_FLATTENED_INVALID');
    }
    const merge = options.merge === true;
    const edges = [];
    const levels = new Set();
    for (const contour of flattenedContours) {
        if (!Array.isArray(contour) || contour.length < 4 || !samePoint(contour[0], contour.at(-1))) {
            fail('COLLIDER_PATH_FLATTENED_INVALID');
        }
        for (let index = 0; index < contour.length - 1; index += 1) {
            const a = pointOf(contour[index]);
            const b = pointOf(contour[index + 1]);
            levels.add(a.y);
            levels.add(b.y);
            if (Math.abs(a.y - b.y) > EPSILON) edges.push({ a, b });
        }
    }
    const sortedLevels = [...levels].sort((left, right) => left - right);
    const pieces = [];
    const emit = (left, right, y0, y1) => {
        const polygon = compactPolygon([
            { x: xAt(left, y0), y: y0 },
            { x: xAt(right, y0), y: y0 },
            { x: xAt(right, y1), y: y1 },
            { x: xAt(left, y1), y: y1 },
        ]);
        if (polygon.length >= 3 && Math.abs(polygonArea(polygon)) > EPSILON) {
            pieces.push(Object.freeze(polygon.map((point) => Object.freeze(point))));
        }
    };
    // 합치기 모드: 같은 (왼쪽 변, 오른쪽 변) 쌍이 바로 위 띠에서 이어지면 윗변 높이만 늘린다.
    let open = new Map();
    for (let index = 0; index < sortedLevels.length - 1; index += 1) {
        const y0 = sortedLevels[index];
        const y1 = sortedLevels[index + 1];
        if (y1 - y0 <= EPSILON) continue;
        const middle = (y0 + y1) / 2;
        const active = edges
            .filter((edge) => middle > Math.min(edge.a.y, edge.b.y) && middle < Math.max(edge.a.y, edge.b.y))
            .sort((left, right) => xAt(left, middle) - xAt(right, middle));
        if (active.length % 2) fail('COLLIDER_PATH_FILL_AMBIGUOUS');
        const next = new Map();
        for (let edgeIndex = 0; edgeIndex < active.length; edgeIndex += 2) {
            const left = active[edgeIndex];
            const right = active[edgeIndex + 1];
            if (!merge) {
                emit(left, right, y0, y1);
                continue;
            }
            const key = `${edges.indexOf(left)}:${edges.indexOf(right)}`;
            const previous = open.get(key);
            if (previous && Math.abs(previous.y1 - y0) <= EPSILON) {
                previous.y1 = y1;
                open.delete(key);
                next.set(key, previous);
            } else {
                next.set(key, { left, right, y0, y1 });
            }
        }
        for (const band of open.values()) emit(band.left, band.right, band.y0, band.y1);
        open = next;
    }
    for (const band of open.values()) emit(band.left, band.right, band.y0, band.y1);
    if (!pieces.length) fail('COLLIDER_PATH_AREA_EMPTY');
    return Object.freeze(pieces);
}

export function pointInContours(point, contours) {
    const target = pointOf(point);
    let inside = false;
    for (const contour of contours) {
        for (let index = 0; index < contour.length - 1; index += 1) {
            const a = contour[index];
            const b = contour[index + 1];
            if (
                Math.abs(orientation(a, b, target)) <= EPSILON &&
                within(target.x, a.x, b.x) &&
                within(target.y, a.y, b.y)
            )
                return true;
            if (
                a.y > target.y !== b.y > target.y &&
                target.x < ((b.x - a.x) * (target.y - a.y)) / (b.y - a.y) + a.x
            ) {
                inside = !inside;
            }
        }
    }
    return inside;
}

export function pointInConvexPiece(point, piece) {
    const target = pointOf(point);
    let sign = 0;
    for (let index = 0; index < piece.length; index += 1) {
        const cross = orientation(piece[index], piece[(index + 1) % piece.length], target);
        if (Math.abs(cross) <= EPSILON) continue;
        const next = Math.sign(cross);
        if (sign && sign !== next) return false;
        sign = next;
    }
    return true;
}

export function pointInPieces(point, pieces) {
    return pieces.some((piece) => pointInConvexPiece(point, piece));
}

// 월드 y-up 좌표에서는 -rotation을 적용한다.
export function transformLocalPoint(point, transform) {
    const source = pointOf(point);
    if (!transform || typeof transform !== 'object' || Array.isArray(transform)) {
        fail('COLLIDER_PATH_TRANSFORM_INVALID');
    }
    const x = finiteNumber(transform.x);
    const y = finiteNumber(transform.y);
    const scaleX = finiteNumber(transform.scaleX);
    const scaleY = finiteNumber(transform.scaleY);
    const rotation = finiteNumber(transform.rotation);
    const radians = (rotation * Math.PI) / 180;
    const cosine = Math.cos(radians);
    const sine = Math.sin(radians);
    const localX = source.x * scaleX;
    const localY = source.y * scaleY;
    return Object.freeze({
        x: x + localX * cosine + localY * sine,
        y: y - localX * sine + localY * cosine,
    });
}

export function canonicalColliderPath(source, options = {}) {
    const value = validateColliderPath(source, options);
    return JSON.stringify(value);
}

export const COLLIDER_PATH_SCHEMA = SCHEMA;
