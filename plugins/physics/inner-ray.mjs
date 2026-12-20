// 가로 구간 하나에 내접한 띠를 구한다. 그림과 다른 종횡비, 모서리와 동점은 원래 탐색을 거친다.
function supportEdges(points, ratio) {
    return points.map((pair) => {
        const [[a, b], [x, y]] = pair,
            u = x - a,
            v = y - b;
        const tx = ratio ** 2 * u,
            ty = v,
            r2 = u * tx + v * ty;
        return {
            a,
            b,
            u,
            v,
            tx,
            ty,
            r2,
            len: Math.sqrt(r2),
            right: Math.max(a, x),
            bottom: Math.min(b, y),
            top: Math.max(b, y),
            pair,
        };
    });
}

function closestBand(edges, x0, x1, y0, y1, splits) {
    const pad = 1e-8,
        slack = 1e-8,
        lo = x0 - pad,
        hi = x1 + pad;
    const mid = (lo + hi) / 2;
    const ystep = (y1 - y0) / splits;
    let best = null,
        previous = null;
    const certificate = (floor, ceiling) => {
        let winding = 0,
            nearest,
            score = Infinity;
        const y = (floor + ceiling) * 0.5;
        for (const e of edges) {
            const { a, b, u, v, r2, len, tx, ty } = e;
            const t = tx * (mid - a) + ty * (y - b);
            const side = u * (y - b) - v * (mid - a);
            if (b > y !== b + v > y && side * v > 0) winding += Math.sign(v);
            if (t > 0 && t < r2 && side > 0 && side / len < score) {
                nearest = e;
                score = side / len;
            }
        }
        if (!winding || !nearest) return;
        // 네 꼭짓점에서 투영이 선분 안쪽이고 같은 한 면이 가장 가까워야 한다.
        const out = [];
        const { a, b, u, v, r2, len, tx, ty } = nearest;
        for (const x of [lo, hi])
            for (const h of [floor, ceiling]) {
                const t = tx * (x - a) + ty * (h - b);
                const side = u * (h - b) - v * (x - a);
                if (t <= slack || t >= r2 - slack || side <= slack) return;
                out.push([x, h, side / len]);
            }
        for (const e of edges) {
            if (e === nearest) continue;
            const { a, b, u, v, len, r2, tx, ty } = e;
            let max = -Infinity,
                first = Infinity,
                last = -Infinity,
                apart = true;
            for (const [x, h, score] of out) {
                const t = tx * (x - a) + ty * (h - b);
                const side = u * (h - b) - v * (x - a);
                if (side / len <= score * (1 + 0.000001) + slack) apart = false;
                max = Math.max(max, side);
                first = Math.min(first, t);
                last = Math.max(last, t);
            }
            if (apart || max < -slack) continue;
            // 오른쪽 교점으로 먼저 잡힌 면은 수직 투영이 밖에 있을 때도 기준이 될 수 있다.
            const behind = last < -slack || first > r2 + slack;
            const right = v > 0 && e.right >= lo && e.bottom <= ceiling && e.top >= floor;
            if (!behind || right) return;
        }
        return nearest;
    };
    for (let i = 0; i < splits; i++) {
        const low = y0 + ystep * i,
            high = low + ystep;
        const e = certificate(low - pad, high + pad);
        if (!e) {
            previous = null;
            continue;
        }
        const run = { low: previous?.e === e ? previous.low : low, high, e };
        if (!best || run.high - run.low > best.high - best.low) best = run;
        previous = run;
    }
    return best;
}

export function markInteriors(edges, source, entryRows, rows, roof, budget) {
    if (!source || edges.length < 5 || edges.length > 64) return;
    const [first, left, scale, top, bins] = roof;
    const splits = 32,
        work = edges.length * bins * splits;
    if (work > budget.left || !(scale > 0)) return;
    const [, w, h] = source.split(';', 3).map(Number),
        ratio = w / h;
    if (!(ratio >= 0.0625 && ratio <= 16)) return;
    const parts = supportEdges(edges, ratio);
    if (parts.some((e) => e.len < 1e-8 || Math.abs(e.a) > 1 || Math.abs(e.b) > 1)) return;
    const bottom = Math.min(...parts.map((e) => e.bottom));
    budget.left -= work;
    for (let i = 0; i < bins; i++) {
        const key = first - 2 + i,
            data = rows[key];
        if (data[7] !== 0 || data[8] !== 0) continue;
        const band = closestBand(parts, left + i / scale, left + (i + 1) / scale, bottom, top, splits);
        if (!band || !(band.high > band.low)) continue;
        const edge = entryRows.get(band.e.pair);
        if (!edge) continue;
        // 수평 통로와 반대 순서로 넣어 기존 바닥 판정에서 빈 구간으로 남긴다.
        data[7] = band.high;
        data[8] = band.low;
        data[9] = ratio;
        data[10] = edge;
    }
}
