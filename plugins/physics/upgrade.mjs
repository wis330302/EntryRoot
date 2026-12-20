import { restoreLists } from './pictures.mjs';

// 저장된 호출의 공개 슬롯만 해석한다. 이전 계산 함수의 본문은 실행하지 않는다.
const local = '89e0d9777a064ac1263b756b';
const first = '8a1691a2aa18be92e20cfd10';
const camera = '6800582c328bf4824282487a';
const terrain = 'ea5c857a8831e891df612154';
const falling = 'f7f3af78826a7dd133424bee';
const linked = 'eaf7262451c3d92858a96945';
const previous = '971d54aa1d18b317a59e68c5';
const gated = '5515081e098ff697d96a3d08';
const timed = '5b325e71d455388bfac7590b';
const rebound = '9eca7aa28a1f18e650425b4f';
const hollow = '2c771d2d5f69b69ff2f3c08b';
const secondsClock = 'a24b0a4fe06996c0e2b46af7';
const isolatedClock = '41427852c7f99f41a1daa286';
const ledgeClock = 'a1a25215d0d3fe01e59f567a';
const windowClock = '07dd4d92ea613a9043a4ecb2';
const bandClock = '8594763b5d30dc6c8cebaed7';
const contourClock = '25f5cb41fdef07d73e29c4ff';
const stateClock = '2187dc81e5cd8c786a727182';
const contactClock = 'c57aa16260c2ba54da4b68e7';
const sizeClock = 'b4cedc0a9e19a707b009e331';
const landingClock = 'afb1fd675bc931b96521505d';
const valleyClock = 'f00b696ae3e1ff3903260480';
const vertexClock = '7845f40ade330ad370ad14a6';
const stackClock = '9ca649ddfad11a3958d9ace3';
const ridgeClock = '9b948f06898eee4b872325d6';
const rangeClock = 'b3d1c8161c1a955da8dd8353';
const smoothClock = 'af2b8861b17b868d2b5a05dc';
const cornerPrior = 'a9bc5f74b9011fdb81cf8a3f';
const segmentClock = '96615be396d852d355203963';
const usesExactSize = (key) =>
    key === cornerPrior ||
    key === segmentClock ||
    key === sizeClock ||
    key === landingClock ||
    key === valleyClock ||
    key === vertexClock ||
    key === stackClock ||
    key === ridgeClock ||
    key === rangeClock ||
    key === smoothClock;
const readsSeconds = (key) =>
    usesExactSize(key) ||
    key === contactClock ||
    key === stateClock ||
    key === contourClock ||
    key === bandClock ||
    key === windowClock ||
    key === ledgeClock ||
    key === isolatedClock ||
    key === secondsClock;
const withClock = (key) => readsSeconds(key) || key === hollow || key === rebound || key === timed;
const displacement = (key) =>
    withClock(key) ||
    key === gated ||
    key === previous ||
    key === local ||
    key === first ||
    key === camera ||
    key === terrain ||
    key === falling ||
    key === linked;
const localNames = [
    'set_gravity_direction',
    'set_gravity',
    'apply_force',
    'set_velocity',
    'friction',
    'make_body',
    'make_static',
    'get_speed',
    'get_gravity',
    'get_gravity_direction',
    'get_friction',
    'bounce',
    'collision',
    'set_density',
    'set-velocity-axis',
    'set-physics-position',
    'get-velocity-axis',
    'set_collider_size',
    'set_collider_offset',
    'collider-touching-object',
    'collider-touching-side',
    'collider-contact-object',
    'collider-contact-count',
    'collider-contact-direction',
    'collider-side-contact-direction',
    'collider-raycast-hit',
    'collider-raycast-result',
    'add-collider',
    'collider-fix-angle',
    'collider-follow-angle',
    'collider-disable',
    'collider-enable',
    'collider-fit-picture',
    'collider-one-way',
    'collider-step-assist',
    'publish',
    'seal',
    'commit',
    'spawn',
    'world-distance',
    'physics-native-change-size',
    'physics-native-set-size',
    'physics-native-stretch-size',
];
export const releases = new Map([
    [local, '1.0.0'],
    [first, '1.0.0'],
    [camera, '1.0.1'],
    [terrain, '1.0.2'],
    [falling, '1.0.3'],
    [linked, '1.0.4'],
    [previous, '1.1.0'],
    [gated, '1.1.1'],
    [timed, '1.1.2'],
    [rebound, '1.1.3'],
    [hollow, '1.1.4'],
    [secondsClock, '1.1.5'],
    [isolatedClock, '1.1.6'],
    [ledgeClock, '1.1.7'],
    [windowClock, '1.1.8'],
    [bandClock, '1.1.9'],
    [contourClock, '1.1.10'],
    [stateClock, '1.1.11'],
    [contactClock, '1.1.12'],
    [sizeClock, '1.1.13'],
    [landingClock, '1.1.14'],
    [valleyClock, '1.1.15'],
    [vertexClock, '1.1.16'],
    [stackClock, '1.1.17'],
    [ridgeClock, '1.1.18'],
    [rangeClock, '1.1.19'],
    [smoothClock, '1.1.20'],
    [segmentClock, '1.1.21'],
    [cornerPrior, '1.1.25'],
    ['6f819eae0764d47e6eebce49', '0.14.71'],
    ['a2c9827ad847e58990c9afad', '0.15.0'],
    ['b0b8589f3889d44fe6070624', '0.15.1'],
    ['6c4a9edbb8dc203fd1f55d87', '0.15.2'],
    ['0acb22d9d6d3ab3866f29465', '0.15.2'],
    ['80daf9f7866f2694d4595308', '0.15.3'],
]);
const signature = (key) => new RegExp('^ers0[gsrom]?' + key + '(?:[a-f0-9]{24})?[a-z0-9]{4}$');
const signedRelease = signature('(?:' + [...releases.keys()].join('|') + ')');
export function needsUpgrade(lists) {
    return lists.some((v) => signedRelease.test(v.id ?? v.id_));
}
export const slots = {
    '000a': 'physics-native-change-size',
    '000b': 'physics-native-set-size',
    '000c': 'physics-native-stretch-size',
    '000g': 'set_velocity',
    '000o': 'get_gravity_direction',
    '000p': 'get_friction',
    '000t': 'collision',
    '000w': 'set_density',
    '0013': 'collider-touching-object',
    '0015': 'collider-contact-object',
    '0016': 'collider-contact-count',
    '0017': 'collider-contact-direction',
    '0018': 'collider-side-contact-direction',
    '003f': 'collider-follow-angle',
    '0046': 'collider-fit-picture',
    '000i': 'make_body',
    '000j': 'make_static',
    '0030': 'add-collider',
    '0048': 'collider-step-assist',
    '000q': 'bounce',
    '000e': 'set_gravity',
    '000h': 'friction',
    '000u': 'set_collider_size',
    '000v': 'set_collider_offset',
    '000z': 'get-velocity-axis',
    '003e': 'collider-fix-angle',
    '000d': 'set_gravity_direction',
    '000m': 'get_speed',
    '000x': 'set-velocity-axis',
    '000y': 'set-physics-position',
    '0014': 'collider-touching-side',
    '0044': 'collider-disable',
    '0045': 'collider-enable',
    '0047': 'collider-one-way',
    '000n': 'get_gravity',
    '000f': 'apply_force',
    '001a': 'collider-raycast-hit',
    '001b': 'collider-raycast-result',
};
const firstNames = localNames.slice();
firstNames.splice(
    13,
    6,
    'set_collider_size',
    'set_collider_offset',
    'set_density',
    'set-velocity-axis',
    'set-physics-position',
    'get-velocity-axis',
);
const sizeNames = [...firstNames, 'physics-native-reset-size'];
const namesFor = (key) => (key === local ? localNames : usesExactSize(key) ? sizeNames : firstNames);
export const portsFor = (key) =>
    displacement(key)
        ? Object.fromEntries(
              namesFor(key).flatMap((name, i) =>
                  i < 35 || i >= 40 ? [[i.toString(36).padStart(4, '0'), name]] : [],
              ),
          )
        : slots;
function matchLabel(source, id, functions, arity) {
    const declarations = source.functions.filter((f) => f.id === id);
    if (declarations.length !== 1) return;
    const field = JSON.parse(declarations[0].content)?.[0]?.[0]?.params?.[0];
    let title = '';
    JSON.stringify(field, (k, v) => {
        if (v?.type === 'function_field_label') title += v.params[0];
        return v;
    });
    const clean = (s) => s.replace(/\s/g, '');
    const choices = functions.filter(
        (f) =>
            f.visibility === 'public' &&
            f.inputs.length + (f.type === 'normal' ? 1 : 0) === arity &&
            clean(f.template.map((t) => t.text ?? '').join('')) === clean(title),
    );
    if (choices.length === 1 && title.trim()) return choices[0].sourceId;
}
function service(t, owner, key, call) {
    const [event, guard] = t;
    if (!event || !guard) return false;
    let body = t.slice(1);
    if (event.type === 'when_scene_start') {
        const cond = guard.params?.[0];
        if (
            t.length !== 2 ||
            guard.type !== '_if' ||
            cond?.type !== 'boolean_not' ||
            !cond.id?.startsWith('fs' + owner + '_') ||
            cond.params?.[1]?.type !== 'True' ||
            guard.statements?.length !== 1
        )
            return false;
        body = guard.statements[0];
    } else if (event.type === 'when_message_cast') {
        if (!event.params.some((v) => String(v).startsWith('ers0m' + key))) return false;
    } else if (event.type !== 'when_clone_start') return false;
    const services = usesExactSize(key)
        ? ['0012', '001a']
        : key === gated || withClock(key)
          ? ['0012', '0019']
          : displacement(key)
            ? ['000z', '0010', '0011', '0012']
            : ['0007', '0008', '0009', '003g'];
    return (
        body.length > 0 &&
        body.every(
            (b) =>
                services.includes(call.exec(b.type)?.[3]) &&
                !b.statements?.flat().length &&
                b.params.every((x) => x == null || ['text', 'number'].includes(x.type)),
        )
    );
}
// 같은 시계로 움직이던 작품의 초기값은 순정 저장본과 편집 실행에서 같은 공유 목록으로 읽는다.
function cadence(keys, source) {
    const modes = new Set(
        keys.map((k) => {
            if (withClock(k)) {
                const record = source.variables.find((v) => v.id === 'ers0s' + k + '0000');
                if (!record) return 0;
                const mode = record.array?.[24]?.data;
                if (readsSeconds(k) && (mode === -1 || mode === '-1')) return -1;
                if (![0, 1, 2, '0', '1', '2'].includes(mode)) throw Error('UNKNOWN_PHYSICS_CLOCK');
                return Number(mode);
            }
            if (k === local || k === first || k === camera || k === terrain) return -1;
            return releases.get(k) === '0.14.71' ? 1 : releases.get(k)?.startsWith('0.15.') ? 2 : 0;
        }),
    );
    if (modes.size > 1) throw Error('MIXED_PHYSICS_CLOCKS');
    return [...modes][0] ?? 0;
}
function seedTime(artifact, shared, mode, roundedSize) {
    if (!mode && !roundedSize) return artifact;
    const ids = new Set(shared.map((v) => v.entryId));
    if (artifact.variables.some((v) => ids.has(v.id)) || artifact.tables.some((v) => ids.has(v.id)))
        throw Error('MIXED_PHYSICS_STATE');
    const tables = [...artifact.tables],
        variables = [...artifact.variables];
    for (const { entryId: id, name, kind, initial, columns, id: key } of shared) {
        if (kind === 'table') {
            tables.push({
                id,
                name,
                variableType: kind,
                fields: Array.from({ length: Number(columns) }, (_, i) => String(i + 1)),
                data: [],
                origin: [],
                chart: [],
                object: null,
            });
        } else if (kind === 'list') {
            const array = initial.map((v) => ({ data: v.value }));
            if (key === 'cursor') {
                if (array.length < 25) throw Error('MISSING_TIME_FIELD');
                array[24] = { data: String(mode) };
                if (array.length < 26) throw Error('MISSING_SIZE_FIELD');
                array[25] = { data: roundedSize ? '1' : '0' };
            }
            variables.push({ id, name, variableType: kind, value: 0, array, visible: false, object: null });
        } else throw Error('UNKNOWN_PHYSICS_STATE');
    }
    return { ...artifact, variables, tables };
}
export function upgrade(source, plan) {
    const keys = [...releases.keys()].filter((k) => {
        const re = signature(k);
        return source.functions.some((f) => re.test(f.id));
    });
    if (!keys.length) return { artifact: source, changed: false };
    let artifact = source,
        blocks = 0;
    const owners = [],
        counts = {},
        sizeModes = new Set();
    for (const key of keys) {
        const result = convertRelease(artifact, plan, key);
        const usesScale = ['change', 'set', 'stretch'].some(
            (mode) => result.detail.counts['physics-native-' + mode + '-size'] > 0,
        );
        // 두 축의 실제 배율을 쓰는 작품도 예전 반올림 규칙을 이어받았을 수 있다.
        if (usesExactSize(key)) {
            const previous = source.variables.find((v) => v.id === 'ers0s' + key + '0000');
            const flag = previous ? previous.array?.[25]?.data : 0;
            if (![0, 1, '0', '1'].includes(flag)) throw Error('UNKNOWN_PHYSICS_SIZE_RULE');
            if (usesScale || Number(flag)) sizeModes.add(Number(flag));
        } else if (usesScale) {
            sizeModes.add(1);
        }
        artifact = result.artifact;
        blocks += result.detail.blocks;
        owners.push(...result.detail.owners);
        for (const [name, n] of Object.entries(result.detail.counts)) counts[name] = (counts[name] ?? 0) + n;
    }
    if (JSON.stringify(artifact).includes('entryroot.pieces-ref/')) throw Error('UNRESOLVED_PICTURE');
    const mode = cadence(keys, source);
    if (sizeModes.size > 1) throw Error('MIXED_PHYSICS_SIZE_RULES');
    const roundedSize = sizeModes.has(1);
    artifact = seedTime(artifact, plan.sharedState, mode, roundedSize);
    const packageCalls = plan.functions
        .filter((f) => f.binding === 'package' && counts[f.sourceId])
        .map((f) => f.id);
    return {
        artifact,
        changed: true,
        detail: { status: 'REINSTALL', from: keys, owners, counts, blocks, packageCalls, mode, roundedSize },
    };
}
function convertRelease(source, plan, key) {
    const signed = signature(key);
    const call = new RegExp('^func_ers0(g?)' + key + '([a-f0-9]{24})?([a-z0-9]{4})$');
    if (plan.packageId !== 'org.entryroot.official-physics') throw Error('TARGET');
    const targets = new Map(plan.functions.map((f) => [f.sourceId, f]));
    const tokens = new Map();
    for (const v of source.variables) {
        if (v.id.startsWith('ers0r' + key) && v.object) tokens.set(v.id.slice(-28, -4), v.object);
    }
    const next = { ...source },
        owners = [],
        counts = {};
    // 저장된 호출 빈도에는 제거한 함수의 ID와 인자 번호가 남는다.
    const notes = source.entryRootBackupNotes,
        identity = 'entryroot.saved-identity/v1';
    const saved = notes?.[identity];
    if (saved?.prof) {
        const prof = Object.fromEntries(
            Object.entries(saved.prof).filter(([id]) => !signed.test(id.replace(/\|\d+$/, ''))),
        );
        next.entryRootBackupNotes = { ...notes, [identity]: { ...saved, prof } };
    }
    for (const field of ['objects', 'functions', 'tables', 'variables', 'messages']) {
        next[field] = source[field].filter((o) => !signed.test(o.id));
    }
    const tables = source.tables.filter((t) => signed.test(t.id));
    next.variables = next.variables.filter((v) => {
        if (!signed.test(v.object)) return true;
        if (
            !v.id.startsWith('ers0r') ||
            v.variableType !== 'list' ||
            JSON.stringify(source).split(v.id).length !== 2
        )
            throw Error('DEPENDENCY ' + v.id);
        return false;
    });
    if (!displacement(key)) next.variables = restoreLists(next.variables, tables);
    const ports = portsFor(key);
    const objectIds = new Set(next.objects.map((o) => o.id));
    function convert(o, field) {
        if (!o[field].includes(key)) return o;
        const threads = JSON.parse(o[field]).filter((t) => !service(t, o.id, key, call));
        const value = JSON.stringify(threads, (k, b) => {
            const match = call.exec(b?.type);
            if (!match) return b;
            const [, group, token, slot] = match;
            let params = b.params.slice(),
                name = ports[slot];
            if (displacement(key) && slot === '0013' && !token) name = 'world-distance';
            if (group) {
                if (params[0]?.type !== 'text' || !token) throw Error('OWNER_ARGUMENT ' + slot);
                params.shift();
            }
            if (
                !displacement(key) &&
                slot === '0019' &&
                !token &&
                params.length === 9 &&
                [0, 3, 5, 6, 7, 8].every(
                    (i, n) =>
                        ['number', 'text'].includes(params[i]?.type) &&
                        Number(params[i].params[0]) === [0, 180, 2, 0, 0, 0.0001][n],
                )
            ) {
                name = 'world-distance';
                params = params.slice(1, 5);
            }
            if (!name) name = matchLabel(source, b.type.slice(5), plan.functions, params.length);
            const f = targets.get(name);
            if (!f) throw Error('UNKNOWN_CALL ' + slot);
            if (params.length !== f.inputs.length + (f.type === 'normal' ? 1 : 0))
                throw Error('INPUT_COUNT ' + name);
            if (f.binding === 'object') {
                const owner = (group || !token) && field === 'script' ? o.id : tokens.get(token);
                if (!objectIds.has(owner)) throw Error('MISSING_OWNER ' + slot + ' ' + o.id);
                owners.push([b.id, owner]);
            }
            counts[name] = (counts[name] || 0) + 1;
            return { ...b, type: 'func_' + f.id, params };
        });
        return { ...o, [field]: value };
    }
    next.objects = next.objects.map((o) => convert(o, 'script'));
    next.functions = next.functions.map((o) => convert(o, 'content'));
    const json = JSON.stringify(next);
    const i = json.indexOf(key);
    if (i >= 0) throw Error('UNRESOLVED ' + json.slice(i - 16, i + 56));
    return {
        artifact: next,
        changed: true,
        detail: {
            status: 'REINSTALL',
            from: [key],
            owners,
            counts,
            blocks: Object.values(counts).reduce((s, n) => s + n, 0),
        },
    };
}
