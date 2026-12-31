import {
    block,
    call,
    choice,
    defineFunction,
    definePackage,
    input,
    literal,
    local,
    runtimeSelf,
    serializePackage,
    state,
} from '../../src/sdk/builder.mjs';

const value = (number) => literal(String(number));
const read = (id) => block('get_variable', { VARIABLE: state(id) });
const write = (id, next) => block('set_variable', { VARIABLE: state(id), VALUE: next });
const calc = (left, operator, right) =>
    block('calc_basic', {
        LEFTHAND: left,
        OPERATOR: choice(operator),
        RIGHTHAND: right,
    });
const compare = (left, operator, right) =>
    block('boolean_basic_operator', {
        LEFTHAND: left,
        OPERATOR: choice(operator),
        RIGHTHAND: right,
    });
const when = (condition, body) => block('_if', { BOOL: condition }, { STACK: body });
const either = (condition, yes, no) =>
    block('if_else', { BOOL: condition }, { STACK_IF: yes, STACK_ELSE: no });
const current = (axis) => block('coordinate_object', { VALUE: runtimeSelf(), COORDINATE: choice(axis) });

const AXES = ['x', 'y'];
const CAMERA = { x: 'camera-x', y: 'camera-y' };
const TARGET = { x: 'target-x', y: 'target-y' };
const FRAME = { x: 'frame-x', y: 'frame-y' };
const IS_CAMERA = 'is-camera';
const FIXED = 'fixed';

const ZOOM = 'camera-zoom';
const ZOOM_PERCENT = 'camera-zoom-percent';

const FRAME_ZOOM = 'frame-zoom';
const WORLD_SIZE = 'world-size';
const SEEN_SIZE = 'seen-size';

const POSITION_RATE = 'position-rate';
const ZOOM_POSITION_RATE = 'zoom-position-rate';
const SIZE_RATE = 'size-rate';
const FRAME_SIZE_ZOOM = 'frame-size-zoom';
const CUSTOM = 2;

const LAYER = 3;
const LAYER_ZOOM = 'layer-zoom';
const LAYER_ZOOM_PERCENT = 'layer-zoom-percent';

const CHANGE = 'camera-change';
const CHANGE_SEEN = { x: 'camera-change-x', y: 'camera-change-y' };
const SEEN_CHANGE = 'seen-change';
const bump = () => write(CHANGE, calc(read(CHANGE), 'PLUS', value(1)));
const syncChange = (byStep = false) =>
    when(
        block('boolean_and_or', {
            LEFTHAND: compare(read(CAMERA.x), 'NOT_EQUAL', read(CHANGE_SEEN.x)),
            OPERATOR: choice('OR'),
            RIGHTHAND: compare(read(CAMERA.y), 'NOT_EQUAL', read(CHANGE_SEEN.y)),
        }),
        [bump(), ...rebaseDelta(byStep), ...AXES.map((axis) => write(CHANGE_SEEN[axis], read(CAMERA[axis])))],
    );
const world = (axis) => calc(calc(current(axis), 'DIVIDE', read(FRAME_ZOOM)), 'PLUS', read(FRAME[axis]));
const size = () => block('coordinate_object', { VALUE: runtimeSelf(), COORDINATE: choice('size') });
const ratedZoom = (rate) =>
    calc(value(1), 'PLUS', calc(calc(read(ZOOM), 'MINUS', value(1)), 'MULTI', read(rate)));
const ratedCamera = (axis) => calc(read(CAMERA[axis]), 'MULTI', read(POSITION_RATE));
const any = (...conditions) =>
    conditions.reduce((left, right) =>
        block('boolean_and_or', { LEFTHAND: left, OPERATOR: choice('OR'), RIGHTHAND: right }),
    );
const both = (left, right) =>
    block('boolean_and_or', { LEFTHAND: left, OPERATOR: choice('AND'), RIGHTHAND: right });

function ratedSample() {
    return [
        when(
            any(
                compare(read(FRAME.x), 'NOT_EQUAL', ratedCamera('x')),
                compare(read(FRAME.y), 'NOT_EQUAL', ratedCamera('y')),
                compare(read(FRAME_ZOOM), 'NOT_EQUAL', ratedZoom(ZOOM_POSITION_RATE)),
                compare(read(FRAME_SIZE_ZOOM), 'NOT_EQUAL', ratedZoom(SIZE_RATE)),
            ),
            [
                when(compare(read(FRAME_SIZE_ZOOM), 'NOT_EQUAL', ratedZoom(SIZE_RATE)), [
                    when(compare(size(), 'NOT_EQUAL', read(SEEN_SIZE)), [
                        write(WORLD_SIZE, calc(size(), 'DIVIDE', read(FRAME_SIZE_ZOOM))),
                    ]),
                    when(compare(read(WORLD_SIZE), 'GREATER', value(0)), [
                        block('set_scale_size', {
                            VALUE: calc(read(WORLD_SIZE), 'MULTI', ratedZoom(SIZE_RATE)),
                        }),
                        write(SEEN_SIZE, size()),
                    ]),
                    write(FRAME_SIZE_ZOOM, ratedZoom(SIZE_RATE)),
                ]),
                block('locate_xy', {
                    VALUE1: calc(
                        calc(world('x'), 'MINUS', ratedCamera('x')),
                        'MULTI',
                        ratedZoom(ZOOM_POSITION_RATE),
                    ),
                    VALUE2: calc(
                        calc(world('y'), 'MINUS', ratedCamera('y')),
                        'MULTI',
                        ratedZoom(ZOOM_POSITION_RATE),
                    ),
                }),
                ...AXES.map((axis) => write(FRAME[axis], ratedCamera(axis))),
                write(FRAME_ZOOM, ratedZoom(ZOOM_POSITION_RATE)),
            ],
        ),
    ];
}

function layerSample() {
    return [
        when(compare(read(FRAME_SIZE_ZOOM), 'NOT_EQUAL', read(LAYER_ZOOM)), [
            when(compare(size(), 'NOT_EQUAL', read(SEEN_SIZE)), [
                write(WORLD_SIZE, calc(size(), 'DIVIDE', read(FRAME_SIZE_ZOOM))),
            ]),
            when(compare(read(WORLD_SIZE), 'GREATER', value(0)), [
                block('set_scale_size', { VALUE: calc(read(WORLD_SIZE), 'MULTI', read(LAYER_ZOOM)) }),
                write(SEEN_SIZE, size()),
            ]),
            block('locate_xy', {
                VALUE1: calc(calc(current('x'), 'DIVIDE', read(FRAME_SIZE_ZOOM)), 'MULTI', read(LAYER_ZOOM)),
                VALUE2: calc(calc(current('y'), 'DIVIDE', read(FRAME_SIZE_ZOOM)), 'MULTI', read(LAYER_ZOOM)),
            }),
            write(FRAME_SIZE_ZOOM, read(LAYER_ZOOM)),
        ]),
        ...AXES.map((axis) => write(FRAME[axis], read(CAMERA[axis]))),
        write(FRAME_ZOOM, read(ZOOM)),
    ];
}

const LIMITS = 'camera-limits';
const CELL = {
    any: 1,
    bounds: 2,
    dz: 3,
    dzx: 4,
    dzy: 5,
    lox: 6,
    hix: 7,
    loy: 8,
    hiy: 9,
    lowx: 10,
    highx: 11,
    lowy: 12,
    highy: 13,
    minx: 14,
    maxx: 15,
    miny: 16,
    maxy: 17,
};
const MARK = { [CELL.any]: 'A', [CELL.bounds]: 'B', [CELL.dz]: 'D' };
const HALF = { x: 240, y: 135 };
const has = (index) => compare(cell(index), 'EQUAL', literal(MARK[index]));
const cell = (index) => block('value_of_index_from_list', { LIST: state(LIMITS), INDEX: value(index) });
const setCell = (index, next) =>
    block('change_value_list_index', { LIST: state(LIMITS), INDEX: value(index), DATA: next });
const abs = (number) => block('calc_operation', { LEFTHAND: number, VALUE: choice('abs') });

const MAX_LAYERS = 8;
const LAYER_STRIDE = 11;
const LAYER_FIRST = Object.keys(CELL).length;
const ROW = {
    name: 1,
    own: 2,
    tx: 3,
    ty: 4,
    follow: 5,
    follow1: 6,
    zoomPercent: 7,
    zoom: 8,
    ex: 9,
    ey: 10,
    ez: 11,
};
const ROW_INITIAL = [
    literal(''),
    value(0),
    value(0),
    value(0),
    value(1),
    value(1),
    value(100),
    value(1),
    value(0),
    value(0),
    value(1),
];
const rowBase = (k) => LAYER_FIRST + (k - 1) * LAYER_STRIDE;

const EXT = MAX_LAYERS * LAYER_STRIDE;
const SIZE_ROW = { follow: EXT + 1, zoom: EXT + 2 };
const SIZE_ROW_INITIAL = [value(1), value(1), ...Array.from({ length: LAYER_STRIDE - 2 }, () => value(0))];

const LX = {
    mark: EXT + 3,
    bounds: EXT + 4,
    minx: EXT + 5,
    maxx: EXT + 6,
    miny: EXT + 7,
    maxy: EXT + 8,
    dzx: EXT + 9,
    dzy: EXT + 10,
};

const FOLLOW_Y = EXT + 11;

const SMOOTH = MAX_LAYERS * LAYER_STRIDE * 2 + Object.keys(CELL).length + 1;
const smoothIndexOfRow = (k) => SMOOTH + k;

const LAYER_VERSION = SMOOTH + MAX_LAYERS;
const LAYER_SEEN = LAYER_VERSION + MAX_LAYERS;

const GATE_VERSION = LAYER_SEEN + MAX_LAYERS + 1;
const GATE_SENT = GATE_VERSION + 1;
const SCALED_ROWS = GATE_SENT + 1;
const STEP_NEXT = 'next';
const STEP_OLD = { x: 'old-x', y: 'old-y' };
const LAYER_MARK = 'L';
const ALL = '전체';
const HUD = 'HUD';

const SCREEN = '화면';

const RESERVED = [ALL, SCREEN];
const at = (base, offset) => calc(base, 'PLUS', value(offset));
const followedZoom = (rate, layerZoom) =>
    calc(
        calc(value(1), 'PLUS', calc(calc(read(ZOOM), 'MINUS', value(1)), 'MULTI', rate)),
        'MULTI',
        layerZoom,
    );
const cellAt = (index) => block('value_of_index_from_list', { LIST: state(LIMITS), INDEX: index });
const setCellAt = (index, next) =>
    block('change_value_list_index', { LIST: state(LIMITS), INDEX: index, DATA: next });
const LAYER_COUNT = 'layer-count';
const LAYER_CACHE_NAME = 'layer-cache-name';
const LAYER_CACHE_BASE = 'layer-cache-base';
const LAYER_AT = 'layer-at';
const CAMERA_LAYER_AT = 'camera-layer-at';
const LAYERED = 4;
const LAYER_VERSION_AT = 'layer-version-at';
const SEEN_LAYER = 'seen-layer';
const layerKey = (name) => block('combine_something', { VALUE1: literal('#'), VALUE2: name });
const found = () => compare(read(LAYER_CACHE_BASE), 'GREATER', value(-1));
const foundCell = (offset) => cellAt(at(read(LAYER_CACHE_BASE), offset));
const setFoundCell = (offset, next) => setCellAt(at(read(LAYER_CACHE_BASE), offset), next);

const foundRegionIndex = (region) =>
    calc(
        value(region + 1),
        'PLUS',
        calc(calc(read(LAYER_CACHE_BASE), 'MINUS', value(LAYER_FIRST)), 'DIVIDE', value(LAYER_STRIDE)),
    );

function layerFindBody(create) {
    const key = () => layerKey(input('name'));
    const make = both(
        compare(read(LAYER_CACHE_BASE), 'EQUAL', value(-1)),
        both(
            compare(read(LAYER_COUNT), 'LESS', value(MAX_LAYERS)),
            both(...RESERVED.map((name) => compare(input('name'), 'NOT_EQUAL', literal(name)))),
        ),
    );
    return [
        when(compare(key(), 'NOT_EQUAL', read(LAYER_CACHE_NAME)), [
            write(LAYER_CACHE_BASE, value(-1)),
            ...Array.from({ length: MAX_LAYERS }, (_, i) =>
                when(compare(cell(rowBase(i + 1) + ROW.name), 'EQUAL', key()), [
                    write(LAYER_CACHE_BASE, value(rowBase(i + 1))),
                ]),
            ),
            ...(create
                ? [
                      when(make, [
                          write(
                              LAYER_CACHE_BASE,
                              calc(
                                  value(LAYER_FIRST),
                                  'PLUS',
                                  calc(read(LAYER_COUNT), 'MULTI', value(LAYER_STRIDE)),
                              ),
                          ),
                          setFoundCell(ROW.name, key()),
                          ...ROW_INITIAL.slice(1, ROW.ex - 1).map((initial, i) =>
                              setFoundCell(i + 2, initial),
                          ),
                          setFoundCell(ROW.ex, read(CAMERA.x)),
                          setFoundCell(ROW.ey, read(CAMERA.y)),
                          setFoundCell(ROW.ez, read(ZOOM)),
                          setFoundCell(SIZE_ROW.follow, value(1)),
                          setFoundCell(SIZE_ROW.zoom, read(ZOOM)),
                          setFoundCell(FOLLOW_Y, value(1)),

                          when(compare(input('name'), 'EQUAL', literal(HUD)), [
                              ...[ROW.follow, ROW.follow1, SIZE_ROW.follow, FOLLOW_Y, ROW.ex, ROW.ey].map(
                                  (offset) => setFoundCell(offset, value(0)),
                              ),
                              setFoundCell(ROW.ez, value(1)),
                              setFoundCell(SIZE_ROW.zoom, value(1)),
                          ]),

                          setCellAt(foundRegionIndex(LAYER_SEEN), value(-1)),
                          write(LAYER_COUNT, calc(read(LAYER_COUNT), 'PLUS', value(1))),
                      ]),
                  ]
                : []),
            either(found(), [write(LAYER_CACHE_NAME, key())], [write(LAYER_CACHE_NAME, literal(''))]),
        ]),
    ];
}
const layerFindFunction = (id, create) =>
    defineFunction({
        id,
        kind: 'normal',
        binding: 'package',
        visibility: 'private',
        template: [{ text: `${id} ` }, { input: 'name' }],
        inputs: [{ id: 'name', kind: 'string', default: literal('') }],
        locals: [],
        body: layerFindBody(create),
    });

const putter = (get, set, bump) => (offset, next) => [
    block('set_func_variable', { VARIABLE: local(STEP_NEXT), VALUE: next() }),
    when(compare(local(STEP_NEXT), 'NOT_EQUAL', get(offset)), [set(offset, local(STEP_NEXT)), bump()]),
];
const layerSource = (get, axis) =>
    calc(
        read(CAMERA[axis]),
        'PLUS',
        calc(get(ROW.own), 'MULTI', calc(get(axis === 'x' ? ROW.tx : ROW.ty), 'MINUS', read(CAMERA[axis]))),
    );

const layerScale = (get, put, step) => {
    const scale = [
        ...put(ROW.ez, () => followedZoom(get(ROW.follow1), get(ROW.zoom))),
        ...put(SIZE_ROW.zoom, () => followedZoom(get(SIZE_ROW.follow), get(ROW.zoom))),
    ];

    return step ? [when(compare(cell(SCALED_ROWS), 'NOT_EQUAL', read(LAYER_COUNT)), scale)] : scale;
};
const plainLayerRow = (get, put, step = false) => [
    ...put(ROW.ex, () => calc(layerSource(get, 'x'), 'MULTI', get(ROW.follow))),
    ...put(ROW.ey, () => calc(layerSource(get, 'y'), 'MULTI', get(FOLLOW_Y))),
    ...layerScale(get, put, step),
];

const plainMotion = () => [
    when(compare(read(FRAME_ZOOM), 'NOT_EQUAL', read(ZOOM)), [
        when(compare(size(), 'NOT_EQUAL', read(SEEN_SIZE)), [
            write(WORLD_SIZE, calc(size(), 'DIVIDE', read(FRAME_ZOOM))),
        ]),
        when(compare(read(WORLD_SIZE), 'GREATER', value(0)), [
            block('set_scale_size', { VALUE: calc(read(WORLD_SIZE), 'MULTI', read(ZOOM)) }),
            write(SEEN_SIZE, size()),
        ]),
    ]),
    block('locate_xy', {
        VALUE1: calc(calc(world('x'), 'MINUS', read(CAMERA.x)), 'MULTI', read(ZOOM)),
        VALUE2: calc(calc(world('y'), 'MINUS', read(CAMERA.y)), 'MULTI', read(ZOOM)),
    }),
    ...AXES.map((axis) => write(FRAME[axis], read(CAMERA[axis]))),
    write(FRAME_ZOOM, read(ZOOM)),
    write(SEEN_CHANGE, read(CHANGE)),
];
const changed = () => compare(read(SEEN_CHANGE), 'NOT_EQUAL', read(CHANGE));
const plainSample = () => [when(changed(), plainMotion())];
const fixedSample = () => [
    ...AXES.map((axis) => write(FRAME[axis], read(CAMERA[axis]))),
    write(FRAME_ZOOM, read(ZOOM)),
];

const APPLIED = { x: 'camera-applied-x', y: 'camera-applied-y' };
const APPLIED_ZOOM = 'camera-applied-zoom';
const APPLIED_CHANGE = 'camera-applied-change';
const DELTA_R = 'camera-delta-r';
const DELTA = { x: 'camera-delta-x', y: 'camera-delta-y' };
const DELTA_FROM = 'camera-delta-from';
const ZOOM_DELTA_FROM = 'camera-zoom-delta-from';

const SLOT_FROM = 'camera-slot-from';
const SLOT_R = 'camera-slot-r';
const SLOT = { x: 'camera-slot-x', y: 'camera-slot-y' };
const COMPOSED_FROM = 'camera-composed-from';
const COMPOSED_R = 'camera-composed-r';
const COMPOSED = { x: 'camera-composed-x', y: 'camera-composed-y' };
const zoomRatio = () => calc(read(ZOOM), 'DIVIDE', read(APPLIED_ZOOM));
const appliedShift = (axis) =>
    calc(calc(read(APPLIED[axis]), 'MINUS', read(CAMERA[axis])), 'MULTI', read(ZOOM));

const LAST_BY = 'camera-last-rebase-by';
const composeZoom = () => [
    write(COMPOSED_FROM, calc(calc(read(DELTA_FROM), 'PLUS', read(ZOOM_DELTA_FROM)), 'PLUS', value(3))),
    write(COMPOSED_R, calc(read(DELTA_R), 'MULTI', zoomRatio())),
    ...AXES.map((axis) =>
        write(
            COMPOSED[axis],
            calc(calc(read(DELTA[axis]), 'MULTI', zoomRatio()), 'PLUS', appliedShift(axis)),
        ),
    ),
];
const rebaseDelta = (byStep) => [
    either(
        compare(read(ZOOM), 'EQUAL', read(APPLIED_ZOOM)),
        [
            either(
                compare(read(ZOOM_DELTA_FROM), 'NOT_EQUAL', value(-3)),
                [
                    write(SLOT_FROM, read(ZOOM_DELTA_FROM)),
                    write(SLOT_R, read(DELTA_R)),
                    ...AXES.map((axis) =>
                        write(SLOT[axis], calc(read(DELTA[axis]), 'PLUS', appliedShift(axis))),
                    ),
                ],
                [write(SLOT_FROM, value(-3))],
            ),
            write(COMPOSED_FROM, value(-3)),
            write(DELTA_FROM, read(APPLIED_CHANGE)),
            write(ZOOM_DELTA_FROM, value(-3)),
            write(DELTA_R, zoomRatio()),
            ...AXES.map((axis) => write(DELTA[axis], appliedShift(axis))),
        ],
        [
            ...(byStep
                ? composeZoom()
                : [
                      either(
                          compare(read(LAST_BY), 'EQUAL', value(0)),
                          [write(COMPOSED_FROM, value(-3))],
                          composeZoom(),
                      ),
                  ]),
            write(DELTA_FROM, value(-3)),
            write(ZOOM_DELTA_FROM, read(APPLIED_CHANGE)),
            write(DELTA_R, zoomRatio()),
            ...AXES.map((axis) => write(DELTA[axis], appliedShift(axis))),
            write(SLOT_FROM, read(ZOOM_DELTA_FROM)),
            write(SLOT_R, read(DELTA_R)),
            ...AXES.map((axis) => write(SLOT[axis], read(DELTA[axis]))),
        ],
    ),
    ...AXES.map((axis) => write(APPLIED[axis], read(CAMERA[axis]))),
    write(APPLIED_ZOOM, read(ZOOM)),
    write(APPLIED_CHANGE, read(CHANGE)),
    write(LAST_BY, value(byStep ? 1 : 0)),
];
const sharedDelta = () => when(compare(read(CHANGE), 'NOT_EQUAL', read(APPLIED_CHANGE)), rebaseDelta(true));

const zoomShift = (ratio, shift) => [
    block('locate_xy', {
        VALUE1: calc(calc(current('x'), 'MULTI', read(ratio)), 'PLUS', read(shift.x)),
        VALUE2: calc(calc(current('y'), 'MULTI', read(ratio)), 'PLUS', read(shift.y)),
    }),
    when(compare(size(), 'NOT_EQUAL', read(SEEN_SIZE)), [
        write(WORLD_SIZE, calc(size(), 'DIVIDE', read(FRAME_ZOOM))),
    ]),
    when(compare(read(WORLD_SIZE), 'GREATER', value(0)), [
        block('set_scale_size', { VALUE: calc(read(WORLD_SIZE), 'MULTI', read(APPLIED_ZOOM)) }),
        write(SEEN_SIZE, size()),
    ]),
    write(FRAME_ZOOM, read(APPLIED_ZOOM)),
    ...AXES.map((axis) => write(FRAME[axis], read(APPLIED[axis]))),
    write(SEEN_CHANGE, read(APPLIED_CHANGE)),
];
const exactPlainSample = () => [
    either(
        compare(read(SEEN_CHANGE), 'EQUAL', read(DELTA_FROM)),
        [
            block('locate_xy', {
                VALUE1: calc(current('x'), 'PLUS', read(DELTA.x)),
                VALUE2: calc(current('y'), 'PLUS', read(DELTA.y)),
            }),
            ...AXES.map((axis) => write(FRAME[axis], read(APPLIED[axis]))),
            write(SEEN_CHANGE, read(APPLIED_CHANGE)),
        ],
        [
            when(changed(), [
                either(compare(read(SEEN_CHANGE), 'EQUAL', read(SLOT_FROM)), zoomShift(SLOT_R, SLOT), [
                    either(
                        compare(read(SEEN_CHANGE), 'EQUAL', read(COMPOSED_FROM)),
                        zoomShift(COMPOSED_R, COMPOSED),
                        plainMotion(),
                    ),
                ]),
            ]),
        ],
    ),
];

const projectionStamp = (count) =>
    setCell(
        GATE_VERSION,
        count === 0
            ? calc(read(CHANGE), 'PLUS', value(0))
            : Array.from({ length: count }, (_, i) => cell(LAYER_VERSION + i + 1)).reduce(
                  (sum, next) => calc(sum, 'PLUS', next),
                  read(CHANGE),
              ),
    );

function layerStep() {
    const row = (k) => {
        const b = rowBase(k);
        const get = (offset) => cell(b + offset);
        const bump = () => setCell(LAYER_VERSION + k, calc(cell(LAYER_VERSION + k), 'PLUS', value(1)));
        const put = putter(get, (offset, next) => setCell(b + offset, next), bump);
        const seen = (next) => setCell(LAYER_SEEN + k, next);

        const limited = [
            ...AXES.map((axis) =>
                block('set_func_variable', {
                    VARIABLE: local(STEP_OLD[axis]),
                    VALUE: get(axis === 'x' ? ROW.ex : ROW.ey),
                }),
            ),
            ...limitedLayerRow(
                get,
                put,
                () => cell(smoothIndexOfRow(k)),
                true,
                (offset, next) => [setCell(b + offset, next())],
            ),
            when(
                any(
                    compare(local(STEP_OLD.x), 'NOT_EQUAL', get(ROW.ex)),
                    compare(local(STEP_OLD.y), 'NOT_EQUAL', get(ROW.ey)),
                ),
                [bump()],
            ),
            seen(value(-1)),
        ];

        const plain = [
            when(compare(cell(LAYER_SEEN + k), 'NOT_EQUAL', read(CHANGE)), [
                ...plainLayerRow(get, put, true),
                either(compare(get(ROW.own), 'EQUAL', value(1)), [seen(value(-1))], [seen(read(CHANGE))]),
            ]),
        ];
        return either(compare(get(LX.mark), 'EQUAL', literal(LAYER_MARK)), limited, plain);
    };
    const next = (k) =>
        k > MAX_LAYERS
            ? projectionStamp(MAX_LAYERS)
            : either(
                  compare(read(LAYER_COUNT), 'GREATER_OR_EQUAL', value(k)),
                  [row(k), next(k + 1)],
                  [projectionStamp(k - 1)],
              );
    return [
        either(
            compare(read(LAYER_COUNT), 'GREATER', value(0)),
            [row(1), next(2), setCell(SCALED_ROWS, read(LAYER_COUNT))],
            [projectionStamp(0)],
        ),
    ];
}

function limitedLayerRow(get, put, smooth, step, move = put) {
    const view = (axis) => (axis === 'x' ? ROW.ex : ROW.ey);
    const followOf = (axis) => get(axis === 'x' ? ROW.follow : FOLLOW_Y);
    const moveTo = (axis, next) =>
        step
            ? either(
                  compare(smooth(), 'GREATER', value(0)),
                  [
                      ...move(view(axis), () =>
                          calc(
                              get(view(axis)),
                              'PLUS',
                              calc(
                                  calc(next(), 'MINUS', get(view(axis))),
                                  'MULTI',
                                  calc(value(1), 'MINUS', smooth()),
                              ),
                          ),
                      ),
                  ],
                  [...move(view(axis), next)],
              )
            : when(compare(smooth(), 'EQUAL', value(0)), [...move(view(axis), next)]);
    const follow = (axis) => {
        const raw = () => calc(layerSource(get, axis), 'MULTI', followOf(axis));
        const desired = () => local(STEP_NEXT);
        const d = () => get(axis === 'x' ? LX.dzx : LX.dzy);
        const adjust = when(compare(abs(calc(desired(), 'MINUS', get(view(axis)))), 'GREATER', d()), [
            either(
                compare(desired(), 'GREATER', get(view(axis))),
                [moveTo(axis, () => calc(desired(), 'MINUS', d()))],
                [moveTo(axis, () => calc(desired(), 'PLUS', d()))],
            ),
        ]);
        return [block('set_func_variable', { VARIABLE: local(STEP_NEXT), VALUE: raw() }), adjust];
    };
    const clamp = (axis) => {
        const [min, max] =
            axis === 'x'
                ? [() => get(LX.minx), () => get(LX.maxx)]
                : [() => get(LX.miny), () => get(LX.maxy)];
        const half = () => calc(value(HALF[axis]), 'DIVIDE', get(ROW.ez));
        return either(
            compare(calc(max(), 'MINUS', min()), 'LESS', calc(value(HALF[axis] * 2), 'DIVIDE', get(ROW.ez))),
            [...move(view(axis), () => calc(calc(min(), 'PLUS', max()), 'DIVIDE', value(2)))],
            [
                when(compare(get(view(axis)), 'GREATER', calc(max(), 'MINUS', half())), [
                    ...move(view(axis), () => calc(max(), 'MINUS', half())),
                ]),
                when(compare(get(view(axis)), 'LESS', calc(min(), 'PLUS', half())), [
                    ...move(view(axis), () => calc(min(), 'PLUS', half())),
                ]),
            ],
        );
    };
    return [
        ...layerScale(get, put, step),
        either(
            compare(get(ROW.own), 'EQUAL', value(1)),
            [...follow('x'), ...follow('y')],
            AXES.map((axis) => moveTo(axis, () => calc(read(CAMERA[axis]), 'MULTI', followOf(axis)))),
        ),
        when(compare(get(LX.bounds), 'EQUAL', value(1)), [clamp('x'), clamp('y')]),
    ];
}
const foundSmoothIndex = () => foundRegionIndex(SMOOTH);
const bumpFound = () =>
    setCellAt(
        foundRegionIndex(LAYER_VERSION),
        calc(cellAt(foundRegionIndex(LAYER_VERSION)), 'PLUS', value(1)),
    );

function refreshFoundLayer() {
    const put = putter(foundCell, setFoundCell, bumpFound);
    return [
        either(
            compare(foundCell(LX.mark), 'EQUAL', literal(LAYER_MARK)),
            limitedLayerRow(foundCell, put, () => cellAt(foundSmoothIndex()), false),
            plainLayerRow(foundCell, put),
        ),
    ];
}

function cameraLayerFollowFunction() {
    const percent = () => input('percent');
    const rate = () => calc(percent(), 'DIVIDE', value(100));
    return defineFunction({
        id: 'camera-layers-follow-part',
        kind: 'normal',
        binding: 'package',
        visibility: 'public',
        category: 'camera',
        template: [
            { input: 'name' },
            { text: ' 레이어의 카메라 ' },
            { input: 'target' },
            { text: ' 따라가기를 ' },
            { input: 'percent' },
            { text: ' %로 정하기' },
        ],
        inputs: [
            { id: 'name', kind: 'string', default: literal('배경') },

            {
                id: 'target',
                kind: 'choice',
                default: literal('좌표와 크기'),
                choices: ['좌표와 크기', '좌표', 'x 좌표', 'y 좌표', '크기'],
            },
            { id: 'percent', kind: 'string', default: value(50) },
        ],
        locals: [],
        body: [
            call('camera-layers-find', { name: input('name') }),
            when(found(), [
                when(
                    both(
                        compare(input('target'), 'NOT_EQUAL', literal('크기')),
                        compare(input('target'), 'NOT_EQUAL', literal('y 좌표')),
                    ),
                    [
                        either(
                            compare(percent(), 'GREATER', value(0)),
                            [setFoundCell(ROW.follow, rate())],
                            [setFoundCell(ROW.follow, value(0))],
                        ),
                        either(
                            compare(foundCell(ROW.follow), 'GREATER', value(1)),
                            [setFoundCell(ROW.follow1, value(1))],
                            [setFoundCell(ROW.follow1, foundCell(ROW.follow))],
                        ),
                    ],
                ),
                when(
                    both(
                        compare(input('target'), 'NOT_EQUAL', literal('크기')),
                        compare(input('target'), 'NOT_EQUAL', literal('x 좌표')),
                    ),
                    [
                        either(
                            compare(percent(), 'GREATER', value(0)),
                            [setFoundCell(FOLLOW_Y, rate())],
                            [setFoundCell(FOLLOW_Y, value(0))],
                        ),
                    ],
                ),
                when(
                    any(
                        compare(input('target'), 'EQUAL', literal('좌표와 크기')),
                        compare(input('target'), 'EQUAL', literal('크기')),
                    ),
                    [
                        either(
                            compare(percent(), 'GREATER', value(0)),
                            [setFoundCell(SIZE_ROW.follow, rate())],
                            [setFoundCell(SIZE_ROW.follow, value(0))],
                        ),
                        when(compare(foundCell(SIZE_ROW.follow), 'GREATER', value(1)), [
                            setFoundCell(SIZE_ROW.follow, value(1)),
                        ]),
                    ],
                ),
                call('camera-layers-refresh'),
            ]),
        ],
    });
}

const LAYER_MEMO = 'layer-index-base';
const LAYER_INDEX = {
    [ROW.ex]: 'layer-index-x',
    [ROW.ey]: 'layer-index-y',
    [ROW.ez]: 'layer-index-zoom',
    [SIZE_ROW.zoom]: 'layer-index-size',
};
function layeredSample(direct = false) {
    const mine = (offset) => cellAt(direct ? read(LAYER_INDEX[offset]) : at(read(LAYER_AT), offset));

    const indices = direct
        ? [
              when(compare(read(LAYER_MEMO), 'NOT_EQUAL', read(LAYER_AT)), [
                  ...Object.entries(LAYER_INDEX).map(([offset, key]) =>
                      write(key, at(read(LAYER_AT), Number(offset))),
                  ),
                  write(LAYER_MEMO, read(LAYER_AT)),
              ]),
          ]
        : [];
    const version = () => cellAt(read(LAYER_VERSION_AT));
    return [
        when(compare(read(SEEN_LAYER), 'NOT_EQUAL', version()), [
            when(compare(read(SEEN_LAYER), 'EQUAL', value(-1)), [
                write(
                    LAYER_VERSION_AT,
                    calc(
                        value(LAYER_VERSION + 1),
                        'PLUS',
                        calc(
                            calc(read(LAYER_AT), 'MINUS', value(LAYER_FIRST)),
                            'DIVIDE',
                            value(LAYER_STRIDE),
                        ),
                    ),
                ),
            ]),
            ...indices,
            write(SEEN_LAYER, version()),
            when(compare(read(FRAME_SIZE_ZOOM), 'NOT_EQUAL', mine(SIZE_ROW.zoom)), [
                when(compare(size(), 'NOT_EQUAL', read(SEEN_SIZE)), [
                    write(WORLD_SIZE, calc(size(), 'DIVIDE', read(FRAME_SIZE_ZOOM))),
                ]),
                when(compare(read(WORLD_SIZE), 'GREATER', value(0)), [
                    block('set_scale_size', { VALUE: calc(read(WORLD_SIZE), 'MULTI', mine(SIZE_ROW.zoom)) }),
                    write(SEEN_SIZE, size()),
                ]),
                write(FRAME_SIZE_ZOOM, mine(SIZE_ROW.zoom)),
            ]),
            block('locate_xy', {
                VALUE1: calc(calc(world('x'), 'MINUS', mine(ROW.ex)), 'MULTI', mine(ROW.ez)),
                VALUE2: calc(calc(world('y'), 'MINUS', mine(ROW.ey)), 'MULTI', mine(ROW.ez)),
            }),
            write(FRAME.x, mine(ROW.ex)),
            write(FRAME.y, mine(ROW.ey)),
            write(FRAME_ZOOM, mine(ROW.ez)),
        ]),
    ];
}

const setLayerZoom = (percent) => [
    either(
        compare(percent, 'GREATER_OR_EQUAL', value(1)),
        [setFoundCell(ROW.zoomPercent, percent)],
        [setFoundCell(ROW.zoomPercent, value(1))],
    ),
    setFoundCell(ROW.zoom, calc(foundCell(ROW.zoomPercent), 'DIVIDE', value(100))),
    call('camera-layers-refresh'),
];

function cameraLayerAllFunctions() {
    const isAll = () => compare(input('name'), 'EQUAL', literal(ALL));
    const find = () => call('camera-layers-find', { name: input('name') });

    const lookup = () => call('camera-layers-lookup', { name: input('name') });
    const nameInput = { id: 'name', kind: 'string', default: literal(ALL) };
    const numberInput = (id, fallback) => ({ id, kind: 'string', default: value(fallback) });
    const layerFunction = (spec, all, layer) =>
        defineFunction({
            kind: 'normal',
            binding: 'package',
            visibility: 'public',
            category: 'camera',
            locals: [],
            ...spec,
            body: [either(isAll(), all, [find(), when(found(), layer)])],
        });
    const passAll = (id, names) => [call(id, Object.fromEntries(names.map((name) => [name, input(name)])))];

    const markLayer = () =>
        either(
            any(
                compare(foundCell(LX.bounds), 'EQUAL', value(1)),
                compare(calc(foundCell(LX.dzx), 'PLUS', foundCell(LX.dzy)), 'GREATER', value(0)),
                compare(cellAt(foundSmoothIndex()), 'GREATER', value(0)),
            ),
            [setFoundCell(LX.mark, literal(LAYER_MARK))],
            [setFoundCell(LX.mark, value(0))],
        );

    const smoothOf = (write) =>
        either(
            compare(input('percent'), 'GREATER', value(0)),
            [
                either(
                    compare(input('percent'), 'GREATER', value(99)),
                    [write(value(0.99))],
                    [write(calc(input('percent'), 'DIVIDE', value(100)))],
                ),
            ],
            [write(value(0))],
        );
    const halfOf = (offset, name) =>
        either(
            compare(input(name), 'GREATER', value(0)),
            [setFoundCell(offset, calc(input(name), 'DIVIDE', value(2)))],
            [setFoundCell(offset, value(0))],
        );
    const BOUNDS = ['min-x', 'max-x', 'min-y', 'max-y'];
    const part = (label) => compare(input('part'), 'EQUAL', literal(label));
    const PARTS = ['x 좌표', 'y 좌표', '확대 배율'];
    const pick = (values) =>
        PARTS.map((label, at) =>
            when(part(label), [block('set_func_variable', { VARIABLE: local('result'), VALUE: values[at] })]),
        );
    return [
        layerFunction(
            {
                id: 'camera-layers-set-bounds',
                template: [
                    { input: 'name' },
                    { text: ' 레이어의 카메라 이동 범위를 x ' },
                    { input: 'min-x' },
                    { text: ' ~ ' },
                    { input: 'max-x' },
                    { text: ', y ' },
                    { input: 'min-y' },
                    { text: ' ~ ' },
                    { input: 'max-y' },
                    { text: ' 로 정하기' },
                ],
                inputs: [
                    nameInput,
                    numberInput('min-x', -480),
                    numberInput('max-x', 480),
                    numberInput('min-y', -270),
                    numberInput('max-y', 270),
                ],
            },
            passAll('camera-set-bounds', BOUNDS),
            [
                setFoundCell(LX.minx, input('min-x')),
                setFoundCell(LX.maxx, input('max-x')),
                setFoundCell(LX.miny, input('min-y')),
                setFoundCell(LX.maxy, input('max-y')),
                setFoundCell(LX.bounds, value(1)),
                markLayer(),
                call('camera-layers-refresh'),
            ],
        ),
        layerFunction(
            {
                id: 'camera-layers-clear-bounds',
                template: [{ input: 'name' }, { text: ' 레이어의 카메라 이동 범위 없애기' }],
                inputs: [nameInput],
            },
            passAll('camera-clear-bounds', []),
            [setFoundCell(LX.bounds, value(0)), markLayer(), call('camera-layers-refresh')],
        ),

        layerFunction(
            {
                id: 'camera-layers-set-deadzone',
                template: [
                    { input: 'name' },
                    { text: ' 레이어의 카메라 따라가기 여유를 가로 ' },
                    { input: 'width' },
                    { text: ' 세로 ' },
                    { input: 'height' },
                    { text: ' 로 정하기' },
                ],
                inputs: [nameInput, numberInput('width', 100), numberInput('height', 60)],
            },
            passAll('camera-set-deadzone', ['width', 'height']),
            [halfOf(LX.dzx, 'width'), halfOf(LX.dzy, 'height'), markLayer(), call('camera-layers-refresh')],
        ),

        layerFunction(
            {
                id: 'camera-layers-set-smooth',
                template: [
                    { input: 'name' },
                    { text: ' 레이어의 카메라 부드럽기를 ' },
                    { input: 'percent' },
                    { text: ' %로 정하기' },
                ],
                inputs: [nameInput, numberInput('percent', 50)],
            },
            [smoothOf((next) => setCell(SMOOTH, next)), refreshAnyFlag()],
            [smoothOf((next) => setCellAt(foundSmoothIndex(), next)), markLayer()],
        ),
        layerFunction(
            {
                id: 'camera-layers-change-zoom',
                template: [
                    { input: 'name' },
                    { text: ' 레이어의 확대 배율을 ' },
                    { input: 'percent' },
                    { text: ' %만큼 바꾸기' },
                ],
                inputs: [nameInput, numberInput('percent', 10)],
            },
            passAll('camera-change-zoom', ['percent']),
            setLayerZoom(calc(foundCell(ROW.zoomPercent), 'PLUS', input('percent'))),
        ),

        defineFunction({
            id: 'camera-layers-value',
            kind: 'value',
            binding: 'package',
            visibility: 'public',
            category: 'camera',
            template: [{ input: 'name' }, { text: ' 레이어의 카메라 ' }, { input: 'part' }],
            inputs: [nameInput, { id: 'part', kind: 'choice', default: literal(PARTS[0]), choices: PARTS }],
            locals: [{ id: 'result', name: '고른 값', initial: value(0) }],
            body: [
                either(isAll(), pick([read(CAMERA.x), read(CAMERA.y), read(ZOOM_PERCENT)]), [
                    lookup(),
                    when(found(), pick([foundCell(ROW.ex), foundCell(ROW.ey), foundCell(ROW.zoomPercent)])),
                ]),
            ],
            result: local('result'),
        }),
    ];
}

function cameraLayerPublicFunctions() {
    const find = () => call('camera-layers-find', { name: input('name') });
    const nameInput = (fallback) => ({ id: 'name', kind: 'string', default: literal(fallback) });
    const percentInput = (fallback) => ({ id: 'percent', kind: 'string', default: value(fallback) });
    const publish = (offsetOf) =>
        AXES.map((axis) => setCellAt(at(offsetOf(), axis === 'x' ? ROW.tx : ROW.ty), world(axis)));

    const leaveLayer = (condition) =>
        when(condition(), [setCellAt(at(read(CAMERA_LAYER_AT), ROW.own), value(0))]);
    return [
        defineFunction({
            id: 'camera-layers-add',
            kind: 'normal',
            binding: 'object',
            visibility: 'public',
            category: 'camera',
            template: [{ text: '이 오브젝트를 ' }, { input: 'name' }, { text: ' 레이어에 넣기' }],
            inputs: [nameInput('게임')],
            locals: [],

            body: [
                either(
                    compare(input('name'), 'EQUAL', literal(SCREEN)),
                    [write(FIXED, value(1))],
                    [
                        either(
                            compare(input('name'), 'EQUAL', literal(ALL)),
                            [
                                when(compare(read(FIXED), 'NOT_EQUAL', value(0)), [
                                    ...AXES.map((axis) => write(FRAME[axis], read(CAMERA[axis]))),
                                    write(FRAME_ZOOM, read(ZOOM)),
                                    write(WORLD_SIZE, calc(size(), 'DIVIDE', read(ZOOM))),
                                    write(SEEN_SIZE, size()),
                                    write(SEEN_CHANGE, read(CHANGE)),
                                    write(FIXED, value(0)),
                                ]),
                            ],
                            [
                                find(),
                                when(found(), [
                                    call('camera-layers-refresh'),
                                    write(LAYER_AT, read(LAYER_CACHE_BASE)),
                                    write(LAYER_VERSION_AT, foundRegionIndex(LAYER_VERSION)),
                                    write(SEEN_LAYER, cellAt(read(LAYER_VERSION_AT))),
                                    write(FRAME.x, foundCell(ROW.ex)),
                                    write(FRAME.y, foundCell(ROW.ey)),
                                    write(FRAME_ZOOM, foundCell(ROW.ez)),
                                    write(FRAME_SIZE_ZOOM, foundCell(SIZE_ROW.zoom)),
                                    write(WORLD_SIZE, calc(size(), 'DIVIDE', foundCell(SIZE_ROW.zoom))),
                                    write(SEEN_SIZE, size()),
                                    write(FIXED, value(LAYERED)),
                                ]),
                            ],
                        ),
                    ],
                ),
            ],
        }),

        retiredFunction('camera-layers-follow'),

        defineFunction({
            id: 'camera-layers-set-zoom',
            kind: 'normal',
            binding: 'package',
            visibility: 'public',
            category: 'camera',
            template: [
                { input: 'name' },
                { text: ' 레이어의 확대 배율을 ' },
                { input: 'percent' },
                { text: ' %로 정하기' },
            ],

            inputs: [nameInput(ALL), percentInput(100)],
            locals: [],
            body: [
                either(
                    compare(input('name'), 'EQUAL', literal(ALL)),
                    [call('camera-set-zoom', { percent: input('percent') })],
                    [find(), when(found(), setLayerZoom(input('percent')))],
                ),
            ],
        }),
        defineFunction({
            id: 'camera-layers-zoom',
            kind: 'value',
            binding: 'package',
            visibility: 'public',
            category: 'camera',
            template: [{ input: 'name' }, { text: ' 레이어의 확대 배율' }],
            inputs: [nameInput('HUD')],
            locals: [],
            body: [call('camera-layers-lookup', { name: input('name') })],
            result: foundCell(ROW.zoomPercent),
        }),

        defineFunction({
            id: 'camera-layers-camera',
            kind: 'normal',
            binding: 'object',
            visibility: 'public',
            category: 'camera',
            template: [{ text: '이 오브젝트를 ' }, { input: 'name' }, { text: ' 레이어의 카메라로 정하기' }],
            inputs: [nameInput('전체')],
            locals: [],
            body: [
                either(
                    compare(input('name'), 'EQUAL', literal('전체')),
                    [
                        leaveLayer(() => compare(read(CAMERA_LAYER_AT), 'GREATER', value(-1))),
                        write(IS_CAMERA, value(1)),
                        write(CAMERA_LAYER_AT, value(-1)),
                        ...AXES.map((axis) => write(TARGET[axis], world(axis))),
                    ],
                    [
                        find(),
                        when(found(), [
                            leaveLayer(() =>
                                both(
                                    compare(read(CAMERA_LAYER_AT), 'GREATER', value(-1)),
                                    compare(read(CAMERA_LAYER_AT), 'NOT_EQUAL', read(LAYER_CACHE_BASE)),
                                ),
                            ),
                            write(IS_CAMERA, value(1)),
                            write(CAMERA_LAYER_AT, read(LAYER_CACHE_BASE)),
                            setFoundCell(ROW.own, value(1)),
                            ...publish(() => read(LAYER_CACHE_BASE)),
                            setCellAt(foundRegionIndex(LAYER_SEEN), value(-1)),
                        ]),
                    ],
                ),
            ],
        }),
    ];
}

const axisParts = (axis) => {
    const x = axis === 'x';
    return {
        camera: CAMERA[axis],
        target: TARGET[axis],
        d: () => cell(x ? CELL.dzx : CELL.dzy),
        lo: () => cell(x ? CELL.lox : CELL.loy),
        hi: () => cell(x ? CELL.hix : CELL.hiy),
        low: () => cell(x ? CELL.lowx : CELL.lowy),
        high: () => cell(x ? CELL.highx : CELL.highy),
    };
};

function cameraStep() {
    const followTarget = AXES.map((axis) => write(CAMERA[axis], read(TARGET[axis])));
    const far = (p) => compare(abs(calc(read(p.target), 'MINUS', read(p.camera))), 'GREATER', p.d());
    const ahead = (p) => compare(read(p.target), 'GREATER', read(p.camera));

    const follow = (axis) => {
        const p = axisParts(axis);
        return when(far(p), [
            either(
                ahead(p),
                [write(p.camera, calc(read(p.target), 'MINUS', p.d()))],
                [write(p.camera, calc(read(p.target), 'PLUS', p.d()))],
            ),
        ]);
    };

    const followInside = (axis) => {
        const p = axisParts(axis);
        return when(far(p), [
            either(
                ahead(p),
                [
                    either(
                        compare(read(p.target), 'GREATER', p.high()),
                        [write(p.camera, p.hi())],
                        [write(p.camera, calc(read(p.target), 'MINUS', p.d()))],
                    ),
                ],
                [
                    either(
                        compare(read(p.target), 'LESS', p.low()),
                        [write(p.camera, p.lo())],
                        [write(p.camera, calc(read(p.target), 'PLUS', p.d()))],
                    ),
                ],
            ),
        ]);
    };

    const clampOnly = (axis) => {
        const p = axisParts(axis);
        return either(
            compare(read(p.target), 'GREATER', p.hi()),
            [write(p.camera, p.hi())],
            [
                either(
                    compare(read(p.target), 'LESS', p.lo()),
                    [write(p.camera, p.lo())],
                    [write(p.camera, read(p.target))],
                ),
            ],
        );
    };

    const smooth = () => cell(SMOOTH);
    const blend = AXES.map((axis) =>
        write(
            CAMERA[axis],
            calc(
                read(CHANGE_SEEN[axis]),
                'PLUS',
                calc(
                    calc(read(CAMERA[axis]), 'MINUS', read(CHANGE_SEEN[axis])),
                    'MULTI',
                    calc(value(1), 'MINUS', smooth()),
                ),
            ),
        ),
    );
    return [
        either(
            has(CELL.any),
            [
                either(
                    has(CELL.bounds),
                    [
                        either(
                            has(CELL.dz),
                            [followInside('x'), followInside('y')],
                            [clampOnly('x'), clampOnly('y')],
                        ),
                    ],
                    [follow('x'), follow('y')],
                ),
                when(compare(smooth(), 'GREATER', value(0)), blend),
            ],
            followTarget,
        ),
    ];
}

const refreshAnyFlag = () =>
    either(
        any(has(CELL.bounds), has(CELL.dz), compare(cell(SMOOTH), 'GREATER', value(0))),
        [setCell(CELL.any, literal(MARK[CELL.any]))],
        [setCell(CELL.any, value(0))],
    );

function cameraLimitFunctions() {
    const publicFunction = (spec) =>
        defineFunction({
            kind: 'normal',
            binding: 'package',
            visibility: 'public',
            category: 'camera',
            locals: [],
            ...spec,
        });
    const flag = (index, on) => setCell(index, on ? literal(MARK[index]) : value(0));

    const halfOf = (index, name) =>
        either(
            compare(input(name), 'GREATER', value(0)),
            [setCell(index, calc(input(name), 'DIVIDE', value(2)))],
            [setCell(index, value(0))],
        );
    const edges = () => [
        setCell(CELL.lowx, calc(cell(CELL.lox), 'MINUS', cell(CELL.dzx))),
        setCell(CELL.highx, calc(cell(CELL.hix), 'PLUS', cell(CELL.dzx))),
        setCell(CELL.lowy, calc(cell(CELL.loy), 'MINUS', cell(CELL.dzy))),
        setCell(CELL.highy, calc(cell(CELL.hiy), 'PLUS', cell(CELL.dzy))),
    ];
    const anyFlag = refreshAnyFlag;

    // 카메라 중심의 이동 한계는 확대 배율에 따라 달라지는 화면 범위를 반영한다.
    const clampCamera = (axis) => {
        const p = axisParts(axis);
        return [
            when(compare(read(p.camera), 'GREATER', p.hi()), [write(p.camera, p.hi())]),
            when(compare(read(p.camera), 'LESS', p.lo()), [write(p.camera, p.lo())]),
        ];
    };

    const centerBounds = (axis) => {
        const [min, max] =
            axis === 'x' ? [cell(CELL.minx), cell(CELL.maxx)] : [cell(CELL.miny), cell(CELL.maxy)];
        const [lo, hi] = axis === 'x' ? [CELL.lox, CELL.hix] : [CELL.loy, CELL.hiy];
        const half = () => calc(value(HALF[axis]), 'DIVIDE', read(ZOOM));
        const middle = () => calc(calc(min, 'PLUS', max), 'DIVIDE', value(2));
        return either(
            compare(calc(max, 'MINUS', min), 'LESS', calc(value(HALF[axis] * 2), 'DIVIDE', read(ZOOM))),
            [setCell(lo, middle()), setCell(hi, middle())],
            [setCell(lo, calc(min, 'PLUS', half())), setCell(hi, calc(max, 'MINUS', half()))],
        );
    };

    const setZoom = (percent) => [
        either(
            compare(percent, 'GREATER_OR_EQUAL', value(1)),
            [write(ZOOM_PERCENT, percent)],
            [write(ZOOM_PERCENT, value(1))],
        ),

        when(compare(calc(read(ZOOM_PERCENT), 'DIVIDE', value(100)), 'NOT_EQUAL', read(ZOOM)), [
            write(ZOOM, calc(read(ZOOM_PERCENT), 'DIVIDE', value(100))),
            setCell(SCALED_ROWS, value(-1)),
            bump(),
            ...rebaseDelta(false),
        ]),
        write(ZOOM, calc(read(ZOOM_PERCENT), 'DIVIDE', value(100))),

        when(has(CELL.bounds), [write(LAST_BY, value(1)), call('camera-fit-bounds')]),
    ];
    return [
        publicFunction({
            id: 'camera-set-bounds',
            template: [
                { text: '카메라 이동 범위를 x ' },
                { input: 'min-x' },
                { text: ' ~ ' },
                { input: 'max-x' },
                { text: ', y ' },
                { input: 'min-y' },
                { text: ' ~ ' },
                { input: 'max-y' },
                { text: ' 로 정하기' },
            ],
            inputs: [
                { id: 'min-x', kind: 'string', default: value(-480) },
                { id: 'max-x', kind: 'string', default: value(480) },
                { id: 'min-y', kind: 'string', default: value(-270) },
                { id: 'max-y', kind: 'string', default: value(270) },
            ],
            body: [
                setCell(CELL.minx, input('min-x')),
                setCell(CELL.maxx, input('max-x')),
                setCell(CELL.miny, input('min-y')),
                setCell(CELL.maxy, input('max-y')),
                call('camera-fit-bounds'),
                flag(CELL.bounds, true),
                flag(CELL.any, true),
            ],
        }),
        publicFunction({
            id: 'camera-clear-bounds',
            template: [{ text: '카메라 이동 범위 없애기' }],
            inputs: [],
            body: [flag(CELL.bounds, false), anyFlag()],
        }),
        publicFunction({
            id: 'camera-set-deadzone',
            template: [
                { text: '카메라 따라가기 여유를 가로 ' },
                { input: 'width' },
                { text: ' 세로 ' },
                { input: 'height' },
                { text: ' 로 정하기' },
            ],
            inputs: [
                { id: 'width', kind: 'string', default: value(100) },
                { id: 'height', kind: 'string', default: value(60) },
            ],
            body: [
                halfOf(CELL.dzx, 'width'),
                halfOf(CELL.dzy, 'height'),
                either(
                    compare(calc(cell(CELL.dzx), 'PLUS', cell(CELL.dzy)), 'GREATER', value(0)),
                    [flag(CELL.dz, true)],
                    [flag(CELL.dz, false)],
                ),
                ...edges(),
                anyFlag(),
            ],
        }),

        defineFunction({
            id: 'camera-fit-bounds',
            kind: 'normal',
            binding: 'package',
            visibility: 'private',
            template: [{ text: 'camera-fit-bounds' }],
            inputs: [],
            locals: [],

            body: [
                centerBounds('x'),
                centerBounds('y'),
                ...edges(),
                ...clampCamera('x'),
                ...clampCamera('y'),
                syncChange(),
            ],
        }),
        publicFunction({
            id: 'camera-set-zoom',
            template: [{ text: '카메라 확대 배율을 ' }, { input: 'percent' }, { text: ' %로 정하기' }],
            inputs: [{ id: 'percent', kind: 'string', default: value(100) }],
            body: setZoom(input('percent')),
        }),
        publicFunction({
            id: 'camera-change-zoom',
            template: [{ text: '카메라 확대 배율을 ' }, { input: 'percent' }, { text: ' %만큼 바꾸기' }],
            inputs: [{ id: 'percent', kind: 'string', default: value(10) }],
            body: setZoom(calc(read(ZOOM_PERCENT), 'PLUS', input('percent'))),
        }),
        defineFunction({
            id: 'camera-zoom',
            kind: 'value',
            binding: 'package',
            visibility: 'public',
            category: 'camera',
            template: [{ text: '카메라 확대 배율' }],
            inputs: [],
            locals: [],
            body: [],
            result: read(ZOOM_PERCENT),
        }),
    ];
}

const icons = {
    normal: {
        layers: [
            {
                kind: 'circle',
                cx: '16',
                cy: '16',
                r: '11',
                fill: 'none',
                stroke: '#4f80ff',
                strokeWidth: '3',
            },
            { kind: 'circle', cx: '16', cy: '16', r: '3', fill: '#4f80ff', stroke: 'none' },
        ],
    },
    selected: {
        layers: [
            {
                kind: 'circle',
                cx: '16',
                cy: '16',
                r: '11',
                fill: 'none',
                stroke: '#ffffff',
                strokeWidth: '3',
            },
            { kind: 'circle', cx: '16', cy: '16', r: '3', fill: '#ffffff', stroke: 'none' },
        ],
    },
    block: {
        layers: [
            { kind: 'circle', cx: '16', cy: '16', r: '13', fill: '#4f80ff', stroke: 'none' },
            { kind: 'circle', cx: '16', cy: '16', r: '5', fill: '#ffffff', stroke: 'none' },
        ],
    },
};

const privateFunction = (id, binding, body) =>
    defineFunction({
        id,
        kind: 'normal',
        binding,
        visibility: 'private',
        template: [{ text: id }],
        inputs: [],
        locals: [],
        body,
    });

const retiredFunction = (id) => privateFunction(id, 'package', []);

const sampleShortcut = (light) => [
    when(compare(read(FIXED), 'NOT_EQUAL', value(CUSTOM)), [
        either(compare(read(FIXED), 'EQUAL', value(0)), exactPlainSample(), [
            either(compare(read(FIXED), 'EQUAL', value(LAYERED)), layeredSample(true), [
                either(compare(read(FIXED), 'EQUAL', value(1)), light ? [] : fixedSample(), layerSample()),
            ]),
        ]),
    ]),
];
function cameraFunctions() {
    const publishTarget = AXES.map((axis) => write(TARGET[axis], world(axis)));
    return [
        defineFunction({
            id: 'camera-step',
            kind: 'normal',
            binding: 'package',
            visibility: 'private',
            template: [{ text: 'camera-step' }],
            inputs: [],
            locals: [
                { id: STEP_NEXT, name: '새 값', initial: value(0) },
                ...AXES.map((axis) => ({ id: STEP_OLD[axis], name: `처음 ${axis}`, initial: value(0) })),
            ],
            body: [...cameraStep(), syncChange(true), ...layerStep(), sharedDelta()],
        }),
        privateFunction('camera-start', 'package', []),

        privateFunction('camera-sample', 'object', [
            when(compare(read(IS_CAMERA), 'EQUAL', value(1)), [
                either(compare(read(CAMERA_LAYER_AT), 'LESS', value(0)), publishTarget, [
                    ...AXES.map((axis) =>
                        setCellAt(at(read(CAMERA_LAYER_AT), axis === 'x' ? ROW.tx : ROW.ty), world(axis)),
                    ),

                    when(compare(cellAt(at(read(CAMERA_LAYER_AT), ROW.own)), 'EQUAL', value(0)), [
                        setCellAt(at(read(CAMERA_LAYER_AT), ROW.own), value(1)),
                        setCellAt(
                            calc(
                                value(LAYER_SEEN + 1),
                                'PLUS',
                                calc(
                                    calc(read(CAMERA_LAYER_AT), 'MINUS', value(LAYER_FIRST)),
                                    'DIVIDE',
                                    value(LAYER_STRIDE),
                                ),
                            ),
                            value(-1),
                        ),
                    ]),
                ]),
            ]),
            block(
                'if_else',
                { BOOL: compare(read(FIXED), 'EQUAL', value(0)) },
                {
                    STACK_IF: plainSample(),
                    STACK_ELSE: [
                        either(compare(read(FIXED), 'EQUAL', value(1)), fixedSample(), [
                            either(compare(read(FIXED), 'EQUAL', value(LAYERED)), layeredSample(), [
                                either(
                                    compare(read(FIXED), 'EQUAL', value(CUSTOM)),
                                    ratedSample(),
                                    layerSample(),
                                ),
                            ]),
                        ]),
                    ],
                },
            ),
        ]),
        privateFunction('camera-apply', 'object', []),

        privateFunction('camera-clone', 'object', []),
        defineFunction({
            id: 'camera-use-object',
            kind: 'normal',
            binding: 'object',
            visibility: 'public',
            category: 'camera',
            template: [{ text: '이 오브젝트를 카메라로 정하기' }],
            inputs: [],
            locals: [],
            body: [write(IS_CAMERA, value(1)), ...publishTarget],
        }),
        defineFunction({
            id: 'camera-fix-screen',
            kind: 'normal',
            binding: 'object',
            visibility: 'public',
            category: 'camera',
            template: [{ text: '이 오브젝트를 화면에 고정하기' }],
            inputs: [],
            locals: [],
            body: [write(FIXED, value(1))],
        }),
        ...AXES.map((axis) =>
            defineFunction({
                id: `camera-${axis}`,
                kind: 'value',
                binding: 'package',
                visibility: 'public',
                category: 'camera',
                template: [{ text: `카메라 ${axis} 좌표` }],
                inputs: [],
                locals: [],
                body: [],
                result: read(CAMERA[axis]),
            }),
        ),
        ...cameraLimitFunctions(),

        privateFunction('camera-sample-fixed', 'object', sampleShortcut(false)),

        retiredFunction('camera-set-rate'),
        retiredFunction('camera-layer-object'),
        retiredFunction('camera-set-layer-zoom'),

        privateFunction('camera-layer-zoom', 'package', [
            write(LAYER_ZOOM_PERCENT, read(LAYER_ZOOM_PERCENT)),
        ]),
        layerFindFunction('camera-layers-find', true),
        ...cameraLayerPublicFunctions(),

        cameraLayerFollowFunction(),

        ...cameraLayerAllFunctions(),

        layerFindFunction('camera-layers-lookup', false),

        privateFunction('camera-sample-lead', 'object', [
            when(compare(read(IS_CAMERA), 'EQUAL', value(1)), []),
        ]),

        privateFunction('camera-sample-fixed-light', 'object', sampleShortcut(true)),

        defineFunction({
            id: 'camera-layers-refresh',
            kind: 'normal',
            binding: 'package',
            visibility: 'private',
            template: [{ text: 'camera-layers-refresh' }],
            inputs: [],
            locals: [{ id: STEP_NEXT, name: '새 값', initial: value(0) }],
            body: refreshFoundLayer(),
        }),
    ];
}

// 화면 좌표는 월드 좌표에서 카메라 위치를 뺀 값에 확대 배율을 곱해 구한다.
export function buildOfficialCameraPackage() {
    return definePackage({
        package: {
            id: 'org.entryroot.official-camera',
            version: '0.3.10',
            name: 'EntryRoot Camera',
            summary:
                '카메라 오브젝트가 있는 곳이 화면 가운데가 되게 모든 오브젝트를 밀고(확대 배율만큼 키우고), 화면에 고정한 오브젝트는 그대로 둔다.',
            categories: [
                {
                    id: 'camera',
                    labels: { ko: '카메라', en: 'Camera', jp: 'カメラ', vn: 'Máy ảnh' },
                    appearance: {
                        blockColor: '#4f80ff',
                        outerLine: '#1b3ad8',
                        emphasizedColor: '#4f80ff',
                        selectedColor: '#4f80ff',
                    },
                    icons,
                },
            ],
        },
        sharedState: [
            ...AXES.map((axis) => ({
                id: CAMERA[axis],
                kind: 'variable',
                name: `EntryRoot 카메라 ${axis}`,
                initial: value(0),
            })),
            ...AXES.map((axis) => ({
                id: TARGET[axis],
                kind: 'variable',
                name: `EntryRoot 카메라 목표 ${axis}`,
                initial: value(0),
            })),
            {
                id: LIMITS,
                kind: 'list',
                name: 'EntryRoot 카메라 범위',
                initial: [
                    ...Object.values(CELL).map(() => value(0)),
                    ...Array.from({ length: MAX_LAYERS }, () => ROW_INITIAL).flat(),
                    ...Array.from({ length: MAX_LAYERS }, () => SIZE_ROW_INITIAL).flat(),

                    ...Array.from({ length: MAX_LAYERS + 1 }, () => value(0)),

                    ...Array.from({ length: MAX_LAYERS }, () => value(0)),
                    ...Array.from({ length: MAX_LAYERS }, () => value(-1)),

                    value(0),
                    value(-1),
                    value(-1),
                ],
            },

            { id: ZOOM, kind: 'variable', name: 'EntryRoot 카메라 확대 배율', initial: value(1) },
            {
                id: ZOOM_PERCENT,
                kind: 'variable',
                name: 'EntryRoot 카메라 확대 배율(%)',
                initial: value(100),
            },

            { id: LAYER_ZOOM, kind: 'variable', name: 'EntryRoot 화면 고정 층 확대 배율', initial: value(1) },
            {
                id: LAYER_ZOOM_PERCENT,
                kind: 'variable',
                name: 'EntryRoot 화면 고정 층 확대 배율(%)',
                initial: value(100),
            },

            { id: LAYER_COUNT, kind: 'variable', name: 'EntryRoot 카메라 레이어 수', initial: value(0) },
            {
                id: LAYER_CACHE_NAME,
                kind: 'variable',
                name: 'EntryRoot 카메라 레이어 찾은 이름',
                initial: literal(''),
            },
            {
                id: LAYER_CACHE_BASE,
                kind: 'variable',
                name: 'EntryRoot 카메라 레이어 찾은 칸',
                initial: value(-1),
            },

            { id: CHANGE, kind: 'variable', name: 'EntryRoot 카메라 바뀜 번호', initial: value(0) },
            ...AXES.map((axis) => ({
                id: CHANGE_SEEN[axis],
                kind: 'variable',
                name: `EntryRoot 카메라 바뀜 ${axis}`,
                initial: value(0),
            })),

            ...AXES.map((axis) => ({
                id: APPLIED[axis],
                kind: 'variable',
                name: `EntryRoot 카메라 맞춘 ${axis}`,
                initial: value(0),
            })),
            { id: APPLIED_ZOOM, kind: 'variable', name: 'EntryRoot 카메라 맞춘 배율', initial: value(1) },
            { id: APPLIED_CHANGE, kind: 'variable', name: 'EntryRoot 카메라 맞춘 번호', initial: value(-2) },
            { id: DELTA_R, kind: 'variable', name: 'EntryRoot 카메라 배율비', initial: value(1) },
            ...AXES.map((axis) => ({
                id: DELTA[axis],
                kind: 'variable',
                name: `EntryRoot 카메라 이동량 ${axis}`,
                initial: value(0),
            })),
            { id: DELTA_FROM, kind: 'variable', name: 'EntryRoot 카메라 이동 기준 번호', initial: value(-3) },

            {
                id: ZOOM_DELTA_FROM,
                kind: 'variable',
                name: 'EntryRoot 카메라 배율 기준 번호',
                initial: value(-3),
            },

            {
                id: SLOT_FROM,
                kind: 'variable',
                name: 'EntryRoot 카메라 배율 갈래 기준 번호',
                initial: value(-3),
            },
            { id: SLOT_R, kind: 'variable', name: 'EntryRoot 카메라 배율 갈래 배율비', initial: value(1) },
            ...AXES.map((axis) => ({
                id: SLOT[axis],
                kind: 'variable',
                name: `EntryRoot 카메라 배율 갈래 이동량 ${axis}`,
                initial: value(0),
            })),
            {
                id: COMPOSED_FROM,
                kind: 'variable',
                name: 'EntryRoot 카메라 이은 기준 번호',
                initial: value(-3),
            },
            { id: COMPOSED_R, kind: 'variable', name: 'EntryRoot 카메라 이은 배율비', initial: value(1) },
            ...AXES.map((axis) => ({
                id: COMPOSED[axis],
                kind: 'variable',
                name: `EntryRoot 카메라 이은 이동량 ${axis}`,
                initial: value(0),
            })),
            { id: LAST_BY, kind: 'variable', name: 'EntryRoot 카메라 마지막 다시 계산', initial: value(1) },
        ],
        objectState: [
            ...AXES.map((axis) => ({
                id: FRAME[axis],
                kind: 'variable',
                name: `EntryRoot 맞춘 카메라 ${axis}`,
                initial: value(0),
            })),
            { id: IS_CAMERA, kind: 'variable', name: 'EntryRoot 카메라 오브젝트', initial: value(0) },
            { id: FIXED, kind: 'variable', name: 'EntryRoot 화면 고정', initial: value(0) },
            { id: FRAME_ZOOM, kind: 'variable', name: 'EntryRoot 맞춘 확대 배율', initial: value(1) },
            { id: WORLD_SIZE, kind: 'variable', name: 'EntryRoot 원래 크기', initial: value(0) },
            { id: SEEN_SIZE, kind: 'variable', name: 'EntryRoot 맞춘 크기', initial: value(0) },

            { id: POSITION_RATE, kind: 'variable', name: 'EntryRoot 좌표 적용 배율', initial: value(1) },
            {
                id: ZOOM_POSITION_RATE,
                kind: 'variable',
                name: 'EntryRoot 확대 위치 적용 배율',
                initial: value(1),
            },
            { id: SIZE_RATE, kind: 'variable', name: 'EntryRoot 크기 적용 배율', initial: value(1) },
            { id: FRAME_SIZE_ZOOM, kind: 'variable', name: 'EntryRoot 맞춘 크기 배율', initial: value(1) },

            { id: LAYER_AT, kind: 'variable', name: 'EntryRoot 레이어 칸', initial: value(0) },
            { id: CAMERA_LAYER_AT, kind: 'variable', name: 'EntryRoot 카메라 레이어 칸', initial: value(-1) },

            { id: SEEN_CHANGE, kind: 'variable', name: 'EntryRoot 본 카메라 번호', initial: value(-1) },

            {
                id: LAYER_VERSION_AT,
                kind: 'variable',
                name: 'EntryRoot 레이어 번호 칸',
                initial: value(LAYER_VERSION + 1),
            },
            { id: SEEN_LAYER, kind: 'variable', name: 'EntryRoot 본 레이어 번호', initial: value(-1) },
            { id: LAYER_MEMO, kind: 'variable', name: 'EntryRoot 맞춘 레이어 칸', initial: value(-1) },
            ...Object.entries(LAYER_INDEX).map(([offset, id]) => ({
                id,
                kind: 'variable',
                name: `EntryRoot 레이어 참조 ${offset}`,
                initial: value(0),
            })),
        ],
        provides: [
            ...AXES.map((axis) => ({ capability: `entryroot.camera.frame-${axis}/v1`, state: FRAME[axis] })),

            ...AXES.map((axis) => ({ capability: `entryroot.camera.view-${axis}/v1`, state: CAMERA[axis] })),

            { capability: 'entryroot.camera.frame-zoom/v1', state: FRAME_ZOOM },
            { capability: 'entryroot.camera.view-zoom/v1', state: ZOOM },
        ],

        valueChoices: [
            {
                nativeBlock: 'coordinate_object',
                param: 'COORDINATE',
                options: AXES.map((axis) => ({
                    value: `entryroot_world_${axis}`,
                    labels: {
                        ko: `월드 ${axis} 좌푯값`,
                        en: `world ${axis} coordinate`,
                        jp: `ワールド${axis}座標`,
                        vn: `tọa độ ${axis} thế giới`,
                    },
                    base: axis,
                    selfCapability: `entryroot.camera.frame-${axis}/v1`,
                    sharedCapability: `entryroot.camera.view-${axis}/v1`,

                    selfScaleCapability: 'entryroot.camera.frame-zoom/v1',
                    sharedScaleCapability: 'entryroot.camera.view-zoom/v1',
                })),
            },
        ],
        projectService: {
            applyDispatch: 'before-sample',
            stepDispatch: 'entry-tick',
            targetScope: 'all-objects',

            bindingScope: 'every-object',

            signalDelivery: 'same-tick',
            labels: {
                ko: '카메라 시스템',
                en: 'Camera System',
                jp: 'カメラシステム',
                vn: 'Hệ thống máy ảnh',
            },
            startFunction: 'camera-start',
            stepFunction: 'camera-step',
            sampleFunction: 'camera-sample',
            applyFunction: 'camera-apply',
            cloneFunction: 'camera-clone',

            sampleShortcut: 'camera-sample-fixed',

            sampleShortcutLight: {
                function: 'camera-sample-fixed-light',
                unread: [
                    'entryroot.camera.frame-x/v1',
                    'entryroot.camera.frame-y/v1',
                    'entryroot.camera.frame-zoom/v1',
                ],
            },

            sampleGate: {
                state: LIMITS,
                version: String(GATE_VERSION),
                sent: String(GATE_SENT),
                lead: 'camera-sample-lead',
            },
        },
        functions: cameraFunctions(),
    });
}

export const serializeOfficialCameraPackage = () => serializePackage(buildOfficialCameraPackage());
