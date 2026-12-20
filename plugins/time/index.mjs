import {
    block,
    call,
    choice,
    defineFunction,
    definePackage,
    imported,
    input,
    literal,
    local,
    readObjectPosition,
    self,
    serializePackage,
    state,
} from '../../src/sdk/builder.mjs';

const SCALE = 'scale';
const RESUME_SCALE = 'resume-scale';
const GAME_TIME = 'game-time';
const PROJECT_TIME = 'project-time';
const ENABLED = 'enabled';
const BROADCAST_RATE = 'broadcast-rate';
const RATE_EPOCH = 'rate-epoch';
const COMMAND_EPOCH = 'command-epoch';
const PAUSED = 'broadcast-paused';
const LAST_ALL = 'last-all-percent';
const OBJECT_RATE_EPOCH = 'time-rate-epoch';
const OBJECT_SCALE = 'time-scale';
const OBJECT_RESUME_SCALE = 'time-resume-scale';
const OBJECT_GAME_TIME = 'time-game-time';
const OBJECT_CLOCK_ANCHOR = 'time-clock-anchor';
const OBJECT_ENABLED = 'time-enabled';
const OBJECT_COMMAND_EPOCH = 'time-command-epoch';
const MOTION_PENDING_X = 'time-motion-pending-x';
const MOTION_PENDING_Y = 'time-motion-pending-y';
const MOTION_PENDING_ROTATION = 'time-motion-pending-rotation';
const MOTION_PENDING_DIRECTION = 'time-motion-pending-direction';
const MOTION_PENDING_UNITS = 'time-motion-pending-units';
const MOTION_INITIALIZED = 'time-motion-initialized';
const MOTION_TARGET_X = 'time-motion-target-x';
const MOTION_TARGET_Y = 'time-motion-target-y';
const MOTION_TARGET_ROTATION = 'time-motion-target-rotation';
const MOTION_TARGET_DIRECTION = 'time-motion-target-direction';
const MOTION_LAST_X = 'time-motion-last-x';
const MOTION_LAST_Y = 'time-motion-last-y';
const MOTION_LAST_ROTATION = 'time-motion-last-rotation';
const MOTION_LAST_DIRECTION = 'time-motion-last-direction';
const TICK_SECONDS = '0.016666666666666666';
const NOMINAL_TICK_IMPORT = 'nominal-tick-seconds';

const value = (number) => literal(String(number));
const readVariable = (id) => block('get_variable', { VARIABLE: state(id) });
const writeVariable = (id, next) =>
    block('set_variable', {
        VARIABLE: state(id),
        VALUE: next,
    });
const writeLocal = (id, next) =>
    block('set_func_variable', {
        VARIABLE: local(id),
        VALUE: next,
    });
const calc = (left, operator, right) =>
    block('calc_basic', {
        LEFTHAND: left,
        OPERATOR: choice(operator),
        RIGHTHAND: right,
    });
const calcOperation = (operand, operator) =>
    block('calc_operation', {
        LEFTHAND: operand,
        VALUE: choice(operator),
    });
const compare = (left, operator, right) =>
    block('boolean_basic_operator', {
        LEFTHAND: left,
        OPERATOR: choice(operator),
        RIGHTHAND: right,
    });
const logical = (left, operator, right) =>
    block('boolean_and_or', {
        LEFTHAND: left,
        OPERATOR: choice(operator),
        RIGHTHAND: right,
    });
const when = (condition, body) => block('_if', { BOOL: condition }, { STACK: body });
const choose = (condition, yes, no) =>
    block(
        'if_else',
        { BOOL: condition },
        {
            STACK_IF: yes,
            STACK_ELSE: no,
        },
    );
const repeatUntil = (condition, body) =>
    block(
        'repeat_while_true',
        {
            BOOL: condition,
            OPTION: choice('until'),
        },
        { DO: body },
    );
const waitRealTick = () => block('wait_second', { SECOND: value(TICK_SECONDS) });
const pendingCommand = () =>
    compare(readVariable(OBJECT_COMMAND_EPOCH), 'NOT_EQUAL', readVariable(COMMAND_EPOCH));
const acknowledge = () => [
    writeVariable(OBJECT_RATE_EPOCH, readVariable(RATE_EPOCH)),
    writeVariable(OBJECT_COMMAND_EPOCH, readVariable(COMMAND_EPOCH)),
];
const localValue = (id, name, initial = '0') => ({
    id,
    name,
    initial: value(initial),
});
const selfCoordinate = (coordinate) =>
    block('coordinate_object', {
        VALUE: self(),
        COORDINATE: choice(coordinate),
    });
const setPosition = (x, y) => block('locate_xy', { VALUE1: x, VALUE2: y });
const setRotation = (rotation) => block('rotate_absolute', { VALUE: rotation });
const setDirection = (direction) => block('direction_absolute', { VALUE: direction });
const scaleValue = () => readVariable(OBJECT_SCALE);
const gameTimeValue = () =>
    calc(
        readVariable(OBJECT_GAME_TIME),
        'PLUS',
        calc(
            calc(readVariable(PROJECT_TIME), 'MINUS', readVariable(OBJECT_CLOCK_ANCHOR)),
            'MULTI',
            scaleValue(),
        ),
    );
const nominalTick = () => imported(NOMINAL_TICK_IMPORT);
const scaledTick = () => calc(nominalTick(), 'MULTI', scaleValue());
const positiveFinite = (candidate) =>
    logical(
        compare(candidate, 'GREATER', value(0)),
        'AND',
        compare(calc(candidate, 'MINUS', candidate), 'EQUAL', value(0)),
    );
const nonnegativeFinite = (candidate) =>
    logical(
        compare(candidate, 'GREATER_OR_EQUAL', value(0)),
        'AND',
        compare(calc(candidate, 'MINUS', candidate), 'EQUAL', value(0)),
    );
// 0%부터 800%까지의 유한한 입력만 허용한다.
const validPercent = (candidate) =>
    logical(nonnegativeFinite(candidate), 'AND', compare(candidate, 'LESS_OR_EQUAL', value(800)));

const TIME_ICONS = Object.freeze({
    normal: {
        layers: [
            {
                kind: 'circle',
                cx: '16',
                cy: '16',
                r: '10',
                fill: 'none',
                stroke: '#31c1ec',
                strokeWidth: '3',
            },
            {
                kind: 'path',
                d: 'M16 10V16L21 19',
                fill: 'none',
                stroke: '#31c1ec',
                strokeWidth: '3',
                lineCap: 'round',
                lineJoin: 'round',
            },
        ],
    },
    selected: {
        layers: [
            {
                kind: 'circle',
                cx: '16',
                cy: '16',
                r: '10',
                fill: 'none',
                stroke: '#ffffff',
                strokeWidth: '3',
            },
            {
                kind: 'path',
                d: 'M16 10V16L21 19',
                fill: 'none',
                stroke: '#ffffff',
                strokeWidth: '3',
                lineCap: 'round',
                lineJoin: 'round',
            },
        ],
    },
    block: {
        layers: [
            {
                kind: 'circle',
                cx: '16',
                cy: '16',
                r: '14',
                fill: '#08acdd',
                stroke: 'none',
            },
            {
                kind: 'path',
                d: 'M16 8V16L22 20',
                fill: 'none',
                stroke: '#4adafb',
                strokeWidth: '3',
                lineCap: 'round',
                lineJoin: 'round',
            },
        ],
    },
});

function ensureObjectFunction() {
    return defineFunction({
        id: 'time-ensure-object',
        kind: 'normal',
        visibility: 'private',
        binding: 'object',
        template: [{ text: '오브젝트 시간 준비' }],
        inputs: [],
        locals: [],
        body: [
            when(compare(readVariable(OBJECT_ENABLED), 'EQUAL', value(0)), [
                writeVariable(OBJECT_SCALE, readVariable(SCALE)),
                writeVariable(OBJECT_RESUME_SCALE, readVariable(RESUME_SCALE)),

                writeVariable(OBJECT_GAME_TIME, readVariable(GAME_TIME)),
                writeVariable(OBJECT_CLOCK_ANCHOR, readVariable(PROJECT_TIME)),
                writeVariable(OBJECT_ENABLED, value(1)),
                writeVariable(ENABLED, value(1)),
            ]),
        ],
    });
}

function enableFunction() {
    return defineFunction({
        id: 'time-enable',
        kind: 'normal',
        visibility: 'private',
        binding: 'object',
        template: [{ text: '시간 사용' }],
        inputs: [],
        locals: [],
        body: [choose(pendingCommand(), [call('time-apply-command')], [call('time-ensure-object')])],
    });
}

function resetFunction() {
    return defineFunction({
        id: 'time-reset',
        kind: 'normal',
        visibility: 'private',
        binding: 'package',
        template: [{ text: '시간 초기화' }],
        inputs: [],
        locals: [],

        body: [
            when(compare(readVariable(ENABLED), 'EQUAL', value(0)), [
                writeVariable(SCALE, value(1)),
                writeVariable(RESUME_SCALE, value(1)),
                writeVariable(GAME_TIME, value(0)),
                writeVariable(PROJECT_TIME, value(0)),
                writeVariable(BROADCAST_RATE, value(1)),
                writeVariable(RATE_EPOCH, value(0)),
                writeVariable(COMMAND_EPOCH, value(0)),
                writeVariable(PAUSED, value(0)),
                writeVariable(LAST_ALL, value(-1)),
                writeVariable(ENABLED, value(0)),
            ]),
        ],
    });
}

function stepFunction() {
    return defineFunction({
        id: 'time-step',
        kind: 'normal',
        visibility: 'private',
        binding: 'package',
        template: [{ text: '시간 한 틱' }],
        inputs: [],
        locals: [],
        body: [
            when(compare(readVariable(ENABLED), 'GREATER', value(0)), [
                writeVariable(
                    GAME_TIME,
                    calc(readVariable(GAME_TIME), 'PLUS', calc(nominalTick(), 'MULTI', readVariable(SCALE))),
                ),
                writeVariable(PROJECT_TIME, calc(readVariable(PROJECT_TIME), 'PLUS', nominalTick())),
            ]),
        ],
    });
}

function syncObjectClockFunction() {
    return defineFunction({
        id: 'time-sync-object-clock',
        kind: 'normal',
        visibility: 'private',
        binding: 'object',
        template: [{ text: '오브젝트 시간 기준 맞추기' }],
        inputs: [],
        locals: [],
        body: [
            writeVariable(OBJECT_GAME_TIME, gameTimeValue()),
            writeVariable(OBJECT_CLOCK_ANCHOR, readVariable(PROJECT_TIME)),
        ],
    });
}

function applyObjectActionFunction() {
    const action = () => input('action');
    const next = () => input('value');
    return defineFunction({
        id: 'time-apply-object-action',
        kind: 'normal',
        visibility: 'private',
        binding: 'object',
        template: [
            { text: '오브젝트 시간 동작 ' },
            { input: 'action' },
            { text: ' 값 ' },
            { input: 'value' },
        ],
        inputs: [
            { id: 'action', kind: 'string', default: value(1) },
            { id: 'value', kind: 'string', default: value(1) },
        ],
        locals: [],
        body: [
            call('time-sync-object-clock'),
            choose(
                compare(action(), 'EQUAL', value(3)),
                [writeVariable(OBJECT_SCALE, readVariable(OBJECT_RESUME_SCALE))],
                [
                    writeVariable(OBJECT_SCALE, next()),
                    when(compare(next(), 'GREATER', value(0)), [writeVariable(OBJECT_RESUME_SCALE, next())]),
                ],
            ),
        ],
    });
}

function applyCommandFunction() {
    return defineFunction({
        id: 'time-apply-command',
        kind: 'normal',
        visibility: 'private',
        binding: 'object',
        template: [{ text: '오브젝트 시간 맞추기' }],
        inputs: [],
        locals: [localValue('rate', '재개 배율')],
        body: [
            call('time-ensure-object'),
            call('time-sync-object-clock'),
            choose(
                compare(readVariable(OBJECT_RATE_EPOCH), 'NOT_EQUAL', readVariable(RATE_EPOCH)),
                [
                    writeLocal('rate', readVariable(BROADCAST_RATE)),
                    writeVariable(OBJECT_RESUME_SCALE, local('rate')),
                    writeVariable(OBJECT_RATE_EPOCH, readVariable(RATE_EPOCH)),
                ],
                [writeLocal('rate', readVariable(OBJECT_RESUME_SCALE))],
            ),
            choose(
                compare(readVariable(PAUSED), 'EQUAL', value(1)),
                [writeVariable(OBJECT_SCALE, value(0))],
                [writeVariable(OBJECT_SCALE, local('rate'))],
            ),
            writeVariable(OBJECT_COMMAND_EPOCH, readVariable(COMMAND_EPOCH)),
        ],
    });
}

function ensureMotionFunction() {
    return defineFunction({
        id: 'time-ensure-motion',
        kind: 'normal',
        visibility: 'private',
        binding: 'object',
        template: [{ text: '오브젝트 움직임 시간 준비' }],
        inputs: [],
        locals: [],
        body: [
            when(compare(readVariable(MOTION_INITIALIZED), 'EQUAL', value(0)), [
                writeVariable(MOTION_TARGET_X, selfCoordinate('x')),
                writeVariable(MOTION_TARGET_Y, selfCoordinate('y')),
                writeVariable(MOTION_TARGET_ROTATION, selfCoordinate('rotation')),
                writeVariable(MOTION_TARGET_DIRECTION, selfCoordinate('direction')),
                writeVariable(MOTION_LAST_X, selfCoordinate('x')),
                writeVariable(MOTION_LAST_Y, selfCoordinate('y')),
                writeVariable(MOTION_LAST_ROTATION, selfCoordinate('rotation')),
                writeVariable(MOTION_LAST_DIRECTION, selfCoordinate('direction')),
                writeVariable(MOTION_INITIALIZED, value(1)),
            ]),
        ],
    });
}

function syncMotionAnglesFunction() {
    const currentX = () => selfCoordinate('x');
    const currentY = () => selfCoordinate('y');
    const currentRotation = () => selfCoordinate('rotation');
    const currentDirection = () => selfCoordinate('direction');
    return defineFunction({
        id: 'time-sync-motion-angles',
        kind: 'normal',
        visibility: 'private',
        binding: 'object',
        template: [{ text: '오브젝트 움직임 방향 맞추기' }],
        inputs: [],
        locals: [],
        body: [
            call('time-ensure-motion'),

            when(compare(currentX(), 'NOT_EQUAL', readVariable(MOTION_LAST_X)), [
                writeVariable(
                    MOTION_TARGET_X,
                    calc(
                        readVariable(MOTION_TARGET_X),
                        'PLUS',
                        calc(currentX(), 'MINUS', readVariable(MOTION_LAST_X)),
                    ),
                ),
            ]),
            when(compare(currentY(), 'NOT_EQUAL', readVariable(MOTION_LAST_Y)), [
                writeVariable(
                    MOTION_TARGET_Y,
                    calc(
                        readVariable(MOTION_TARGET_Y),
                        'PLUS',
                        calc(currentY(), 'MINUS', readVariable(MOTION_LAST_Y)),
                    ),
                ),
            ]),
            when(compare(currentRotation(), 'NOT_EQUAL', readVariable(MOTION_LAST_ROTATION)), [
                writeVariable(
                    MOTION_TARGET_ROTATION,
                    calc(
                        readVariable(MOTION_TARGET_ROTATION),
                        'PLUS',
                        calc(currentRotation(), 'MINUS', readVariable(MOTION_LAST_ROTATION)),
                    ),
                ),
            ]),
            when(compare(currentDirection(), 'NOT_EQUAL', readVariable(MOTION_LAST_DIRECTION)), [
                writeVariable(
                    MOTION_TARGET_DIRECTION,
                    calc(
                        readVariable(MOTION_TARGET_DIRECTION),
                        'PLUS',
                        calc(currentDirection(), 'MINUS', readVariable(MOTION_LAST_DIRECTION)),
                    ),
                ),
            ]),
            writeVariable(MOTION_LAST_X, currentX()),
            writeVariable(MOTION_LAST_Y, currentY()),
            writeVariable(MOTION_LAST_ROTATION, currentRotation()),
            writeVariable(MOTION_LAST_DIRECTION, currentDirection()),
        ],
    });
}

// 바뀐 좌표와 각도만 모아 다음 실행 단계에서 반영한다.
function queueMotionFunction() {
    const deltaX = () => input('x');
    const deltaY = () => input('y');
    const deltaRotation = () => input('rotation');
    const deltaDirection = () => input('direction');
    const positionChanges = () =>
        logical(compare(deltaX(), 'NOT_EQUAL', value(0)), 'OR', compare(deltaY(), 'NOT_EQUAL', value(0)));
    const rotationChanges = () => compare(deltaRotation(), 'NOT_EQUAL', value(0));
    const directionChanges = () => compare(deltaDirection(), 'NOT_EQUAL', value(0));
    const changes = () =>
        logical(positionChanges(), 'OR', logical(rotationChanges(), 'OR', directionChanges()));
    const queueIsEmpty = () => compare(readVariable(MOTION_PENDING_UNITS), 'LESS_OR_EQUAL', value(0));
    const immediate = () =>
        logical(compare(scaleValue(), 'GREATER_OR_EQUAL', value(1)), 'AND', queueIsEmpty());
    return defineFunction({
        id: 'time-queue-motion',
        kind: 'normal',
        visibility: 'private',
        binding: 'object',
        template: [
            { text: '상대 움직임 x ' },
            { input: 'x' },
            { text: ' y ' },
            { input: 'y' },
            { text: ' 회전 ' },
            { input: 'rotation' },
            { text: ' 이동 방향 ' },
            { input: 'direction' },
        ],
        inputs: [
            { id: 'x', kind: 'string', default: value(0) },
            { id: 'y', kind: 'string', default: value(0) },
            { id: 'rotation', kind: 'string', default: value(0) },
            { id: 'direction', kind: 'string', default: value(0) },
        ],
        locals: [],
        body: [
            call('time-enable'),
            call('time-sync-motion-angles'),
            when(changes(), [
                choose(
                    immediate(),
                    [
                        when(positionChanges(), [
                            setPosition(
                                calc(selfCoordinate('x'), 'PLUS', deltaX()),
                                calc(selfCoordinate('y'), 'PLUS', deltaY()),
                            ),
                        ]),
                        when(rotationChanges(), [
                            setRotation(calc(selfCoordinate('rotation'), 'PLUS', deltaRotation())),
                        ]),
                        when(directionChanges(), [
                            setDirection(calc(selfCoordinate('direction'), 'PLUS', deltaDirection())),
                        ]),
                    ],
                    [
                        writeVariable(
                            MOTION_PENDING_X,
                            calc(readVariable(MOTION_PENDING_X), 'PLUS', deltaX()),
                        ),
                        writeVariable(
                            MOTION_PENDING_Y,
                            calc(readVariable(MOTION_PENDING_Y), 'PLUS', deltaY()),
                        ),
                        writeVariable(
                            MOTION_PENDING_ROTATION,
                            calc(readVariable(MOTION_PENDING_ROTATION), 'PLUS', deltaRotation()),
                        ),
                        writeVariable(
                            MOTION_PENDING_DIRECTION,
                            calc(readVariable(MOTION_PENDING_DIRECTION), 'PLUS', deltaDirection()),
                        ),
                        writeVariable(
                            MOTION_PENDING_UNITS,
                            calc(readVariable(MOTION_PENDING_UNITS), 'PLUS', value(1)),
                        ),
                    ],
                ),
                writeVariable(MOTION_TARGET_X, calc(readVariable(MOTION_TARGET_X), 'PLUS', deltaX())),
                writeVariable(MOTION_TARGET_Y, calc(readVariable(MOTION_TARGET_Y), 'PLUS', deltaY())),
                writeVariable(
                    MOTION_TARGET_ROTATION,
                    calc(readVariable(MOTION_TARGET_ROTATION), 'PLUS', deltaRotation()),
                ),
                writeVariable(
                    MOTION_TARGET_DIRECTION,
                    calc(readVariable(MOTION_TARGET_DIRECTION), 'PLUS', deltaDirection()),
                ),
                writeVariable(MOTION_LAST_X, selfCoordinate('x')),
                writeVariable(MOTION_LAST_Y, selfCoordinate('y')),
                writeVariable(MOTION_LAST_ROTATION, selfCoordinate('rotation')),
                writeVariable(MOTION_LAST_DIRECTION, selfCoordinate('direction')),
            ]),
        ],
    });
}

function relativeMotionFunctions() {
    const amount = () => input('amount');
    const directionAngle = () =>
        calc(
            calc(readVariable(MOTION_TARGET_ROTATION), 'PLUS', readVariable(MOTION_TARGET_DIRECTION)),
            'MINUS',
            value(90),
        );
    const motion = (id, label, args) =>
        defineFunction({
            id,
            kind: 'normal',
            visibility: 'private',
            binding: 'object',
            template: [{ text: label + ' ' }, { input: 'amount' }],
            inputs: [{ id: 'amount', kind: 'string', default: value(10) }],
            locals: [],
            body: [call('time-sync-motion-angles'), call('time-queue-motion', args())],
        });
    return [
        motion('native-move-direction', '이동 방향 상대 움직임', () => ({
            x: calc(amount(), 'MULTI', calcOperation(directionAngle(), 'cos')),
            y: calc(value(0), 'MINUS', calc(amount(), 'MULTI', calcOperation(directionAngle(), 'sin'))),
            rotation: value(0),
            direction: value(0),
        })),
        motion('native-move-x', 'x 상대 움직임', () => ({
            x: amount(),
            y: value(0),
            rotation: value(0),
            direction: value(0),
        })),
        motion('native-move-y', 'y 상대 움직임', () => ({
            x: value(0),
            y: amount(),
            rotation: value(0),
            direction: value(0),
        })),
        motion('native-rotate-relative', '상대 회전', () => ({
            x: value(0),
            y: value(0),
            rotation: amount(),
            direction: value(0),
        })),
        motion('native-direction-relative', '이동 방향 상대 회전', () => ({
            x: value(0),
            y: value(0),
            rotation: value(0),
            direction: amount(),
        })),
    ];
}

function advanceMotionFunction() {
    const budget = () => local('budget');
    const step = () => local('step');
    const ratio = () => local('ratio');
    const units = () => readVariable(MOTION_PENDING_UNITS);
    const hasPending = () =>
        logical(compare(units(), 'GREATER', value(0)), 'AND', compare(budget(), 'GREATER', value(0)));
    const positionChanges = () =>
        logical(
            compare(readVariable(MOTION_PENDING_X), 'NOT_EQUAL', value(0)),
            'OR',
            compare(readVariable(MOTION_PENDING_Y), 'NOT_EQUAL', value(0)),
        );
    const applyPending = (factor) => [
        when(positionChanges(), [
            setPosition(
                calc(selfCoordinate('x'), 'PLUS', calc(readVariable(MOTION_PENDING_X), 'MULTI', factor)),
                calc(selfCoordinate('y'), 'PLUS', calc(readVariable(MOTION_PENDING_Y), 'MULTI', factor)),
            ),
        ]),
        when(compare(readVariable(MOTION_PENDING_ROTATION), 'NOT_EQUAL', value(0)), [
            setRotation(
                calc(
                    selfCoordinate('rotation'),
                    'PLUS',
                    calc(readVariable(MOTION_PENDING_ROTATION), 'MULTI', factor),
                ),
            ),
        ]),
        when(compare(readVariable(MOTION_PENDING_DIRECTION), 'NOT_EQUAL', value(0)), [
            setDirection(
                calc(
                    selfCoordinate('direction'),
                    'PLUS',
                    calc(readVariable(MOTION_PENDING_DIRECTION), 'MULTI', factor),
                ),
            ),
        ]),
    ];
    const applyExactTarget = () => [
        when(positionChanges(), [setPosition(readVariable(MOTION_TARGET_X), readVariable(MOTION_TARGET_Y))]),
        when(compare(readVariable(MOTION_PENDING_ROTATION), 'NOT_EQUAL', value(0)), [
            setRotation(readVariable(MOTION_TARGET_ROTATION)),
        ]),
        when(compare(readVariable(MOTION_PENDING_DIRECTION), 'NOT_EQUAL', value(0)), [
            setDirection(readVariable(MOTION_TARGET_DIRECTION)),
        ]),
    ];
    const clearPending = () => [
        writeVariable(MOTION_PENDING_X, value(0)),
        writeVariable(MOTION_PENDING_Y, value(0)),
        writeVariable(MOTION_PENDING_ROTATION, value(0)),
        writeVariable(MOTION_PENDING_DIRECTION, value(0)),
        writeVariable(MOTION_PENDING_UNITS, value(0)),
    ];
    const retainPending = () => {
        const remaining = () => calc(value(1), 'MINUS', ratio());
        return [
            writeVariable(MOTION_PENDING_X, calc(readVariable(MOTION_PENDING_X), 'MULTI', remaining())),
            writeVariable(MOTION_PENDING_Y, calc(readVariable(MOTION_PENDING_Y), 'MULTI', remaining())),
            writeVariable(
                MOTION_PENDING_ROTATION,
                calc(readVariable(MOTION_PENDING_ROTATION), 'MULTI', remaining()),
            ),
            writeVariable(
                MOTION_PENDING_DIRECTION,
                calc(readVariable(MOTION_PENDING_DIRECTION), 'MULTI', remaining()),
            ),
            writeVariable(MOTION_PENDING_UNITS, calc(units(), 'MINUS', step())),
        ];
    };
    const advance = () =>
        when(hasPending(), [
            writeLocal('step', budget()),
            when(compare(step(), 'GREATER', units()), [writeLocal('step', units())]),
            writeLocal('ratio', calc(step(), 'DIVIDE', units())),
            choose(
                compare(step(), 'GREATER_OR_EQUAL', units()),
                [...applyExactTarget(), ...clearPending()],
                [...applyPending(ratio()), ...retainPending()],
            ),

            writeVariable(MOTION_LAST_X, selfCoordinate('x')),
            writeVariable(MOTION_LAST_Y, selfCoordinate('y')),
            writeVariable(MOTION_LAST_ROTATION, selfCoordinate('rotation')),
            writeVariable(MOTION_LAST_DIRECTION, selfCoordinate('direction')),
        ]);
    return defineFunction({
        id: 'time-advance-motion',
        kind: 'normal',
        visibility: 'private',
        binding: 'object',
        template: [{ text: '오브젝트 움직임 시간 진행' }],
        inputs: [],
        locals: [
            localValue('budget', '이번 틱 움직임 진행량'),
            localValue('step', '현재 움직임 적용량'),
            localValue('ratio', '현재 움직임 적용 비율'),
        ],
        body: [call('time-sync-motion-angles'), writeLocal('budget', scaleValue()), advance()],
    });
}

function emitCommandFunction() {
    return defineFunction({
        id: 'time-emit-command',
        kind: 'normal',
        visibility: 'private',
        binding: 'object',
        template: [
            { text: '시간 대상 ' },
            { input: 'scope' },
            { text: ' 동작 ' },
            { input: 'action' },
            { text: ' 값 ' },
            { input: 'value' },
        ],
        inputs: [
            { id: 'scope', kind: 'string', default: value(1) },
            { id: 'action', kind: 'string', default: value(1) },
            { id: 'value', kind: 'string', default: value(1) },
        ],
        locals: [localValue('revision', '변경 번호')],
        body: [
            writeLocal('revision', calc(readVariable(COMMAND_EPOCH), 'PLUS', value(1))),
            choose(
                compare(input('value'), 'GREATER', value(0)),
                [
                    writeVariable(BROADCAST_RATE, input('value')),
                    writeVariable(RATE_EPOCH, local('revision')),
                    writeVariable(PAUSED, value(0)),
                ],
                [
                    choose(
                        compare(input('action'), 'EQUAL', value(3)),
                        [writeVariable(PAUSED, value(0))],
                        [writeVariable(PAUSED, value(1))],
                    ),
                ],
            ),
            writeVariable(COMMAND_EPOCH, local('revision')),

            choose(compare(input('scope'), 'EQUAL', value(1)), [call('time-apply-command')], acknowledge()),
        ],
    });
}

function sampleFunction() {
    return defineFunction({
        id: 'time-sample',
        kind: 'normal',
        visibility: 'private',
        binding: 'object',
        template: [{ text: '오브젝트 시간 진행' }],
        inputs: [],
        locals: [],
        body: [when(pendingCommand(), [call('time-apply-command')]), call('time-advance-motion')],
    });
}

function cloneFunction() {
    return defineFunction({
        id: 'time-clone',
        kind: 'normal',
        visibility: 'private',
        binding: 'object',
        template: [{ text: '복제 오브젝트 시간 준비' }],
        inputs: [],
        locals: [],
        body: [
            writeVariable(MOTION_PENDING_X, value(0)),
            writeVariable(MOTION_PENDING_Y, value(0)),
            writeVariable(MOTION_PENDING_ROTATION, value(0)),
            writeVariable(MOTION_PENDING_DIRECTION, value(0)),
            writeVariable(MOTION_PENDING_UNITS, value(0)),
            writeVariable(MOTION_INITIALIZED, value(0)),
        ],
    });
}

function publicTimeFunctions() {
    const command = (id, template, body, inputs = [], locals = []) =>
        defineFunction({
            id,
            kind: 'normal',
            visibility: 'public',
            binding: 'object',
            category: 'time',
            template,
            inputs,
            locals,
            body: [
                call('time-enable'),
                ...(id === 'set-time-scale'
                    ? [when(compare(input('scale'), 'NOT_EQUAL', readVariable(LAST_ALL)), body)]
                    : [writeVariable(LAST_ALL, value(-1)), ...body]),
            ],
        });
    const reporter = (id, label, result) =>
        defineFunction({
            id,
            kind: 'value',
            visibility: 'public',
            binding: 'object',
            category: 'time',
            template: [{ text: label }],
            inputs: [],
            locals: [],
            body: [call('time-enable')],
            result,
        });
    const candidate = () => local('candidate');
    const setScaleBody = (scope) => [
        writeLocal('candidate', input('scale')),
        when(validPercent(candidate()), [
            ...(scope === 'all'
                ? [
                      writeVariable(LAST_ALL, candidate()),
                      writeVariable(SCALE, calc(candidate(), 'DIVIDE', value(100))),
                      when(compare(candidate(), 'GREATER', value(0)), [
                          writeVariable(RESUME_SCALE, readVariable(SCALE)),
                      ]),
                  ]
                : []),
            ...(scope === 'self'
                ? [
                      call('time-apply-object-action', {
                          action: value(1),
                          value: calc(candidate(), 'DIVIDE', value(100)),
                      }),
                  ]
                : [
                      call('time-emit-command', {
                          scope: value(scope === 'all' ? 1 : 2),
                          action: value(1),
                          value:
                              scope === 'all' ? readVariable(SCALE) : calc(candidate(), 'DIVIDE', value(100)),
                      }),
                  ]),
        ]),
    ];
    const pauseBody = (scope) => [
        ...(scope === 'all'
            ? [
                  when(positiveFinite(readVariable(SCALE)), [
                      writeVariable(RESUME_SCALE, readVariable(SCALE)),
                  ]),
                  writeVariable(SCALE, value(0)),
              ]
            : []),
        ...(scope === 'self'
            ? [
                  call('time-apply-object-action', {
                      action: value(2),
                      value: value(0),
                  }),
              ]
            : [
                  call('time-emit-command', {
                      scope: value(scope === 'all' ? 1 : 2),
                      action: value(2),
                      value: value(0),
                  }),
              ]),
    ];
    const resumeBody = (scope) => [
        ...(scope === 'all'
            ? [
                  choose(
                      positiveFinite(readVariable(RESUME_SCALE)),
                      [writeVariable(SCALE, readVariable(RESUME_SCALE))],
                      [writeVariable(RESUME_SCALE, value(1)), writeVariable(SCALE, value(1))],
                  ),
              ]
            : []),
        ...(scope === 'self'
            ? [
                  call('time-apply-object-action', {
                      action: value(3),
                      value: value(0),
                  }),
              ]
            : [
                  call('time-emit-command', {
                      scope: value(scope === 'all' ? 1 : 2),
                      action: value(3),
                      value: value(0),
                  }),
              ]),
    ];
    return [
        command(
            'set-time-scale',
            [{ text: '모든 오브젝트의 시간 배율을 ' }, { input: 'scale' }, { text: ' %로 정하기' }],
            setScaleBody('all'),
            [{ id: 'scale', kind: 'string', default: value(100) }],
            [localValue('candidate', '입력 시간 배율')],
        ),
        command(
            'set-time-scale-self',
            [{ text: '자신의 시간 배율을 ' }, { input: 'scale' }, { text: ' %로 정하기' }],
            setScaleBody('self'),
            [{ id: 'scale', kind: 'string', default: value(100) }],
            [localValue('candidate', '입력 시간 배율')],
        ),
        command(
            'set-time-scale-others',
            [{ text: '다른 오브젝트의 시간 배율을 ' }, { input: 'scale' }, { text: ' %로 정하기' }],
            setScaleBody('others'),
            [{ id: 'scale', kind: 'string', default: value(100) }],
            [localValue('candidate', '입력 시간 배율')],
        ),
        command('pause-time', [{ text: '모든 오브젝트의 시간 일시정지하기' }], pauseBody('all')),
        command('pause-time-self', [{ text: '자신의 시간 일시정지하기' }], pauseBody('self')),
        command('pause-time-others', [{ text: '다른 오브젝트의 시간 일시정지하기' }], pauseBody('others')),
        command('resume-time', [{ text: '모든 오브젝트의 시간 다시 흐르게 하기' }], resumeBody('all')),
        command('resume-time-self', [{ text: '자신의 시간 다시 흐르게 하기' }], resumeBody('self')),
        command(
            'resume-time-others',
            [{ text: '다른 오브젝트의 시간 다시 흐르게 하기' }],
            resumeBody('others'),
        ),
        scaledWaitFunction(),
        reporter('get-time-scale', '시간 배율(%)', calc(scaleValue(), 'MULTI', value(100))),
        reporter('get-game-time', '조절된 시간(초)', gameTimeValue()),
        reporter('get-delta-time', '조절된 시간 간격(초)', scaledTick()),

        reporter('get-real-delta-time', '실제 시간 간격(초)', nominalTick()),
    ];
}

function scaledWaitFunction() {
    const duration = () => local('duration');
    const elapsed = () => local('elapsed');
    return defineFunction({
        id: 'wait-game-seconds',
        kind: 'normal',
        visibility: 'private',
        binding: 'object',
        template: [{ text: '조절된 시간으로 ' }, { input: 'seconds' }, { text: ' 초 기다리기' }],
        inputs: [{ id: 'seconds', kind: 'string', default: value(2) }],
        locals: [
            localValue('duration', '대기 시간'),
            localValue('elapsed', '대기 진행 시간'),
            localValue('started-at', '시작 시간'),
        ],
        body: [
            call('time-enable'),
            writeLocal('duration', input('seconds')),
            writeLocal('elapsed', value(0)),
            writeLocal('started-at', gameTimeValue()),
            choose(
                positiveFinite(duration()),
                [
                    repeatUntil(compare(elapsed(), 'GREATER_OR_EQUAL', duration()), [
                        writeLocal('elapsed', elapsedFromClock()),
                        when(compare(elapsed(), 'GREATER_OR_EQUAL', duration()), [
                            writeLocal('elapsed', duration()),
                        ]),
                    ]),
                ],
                [block('wait_second', { SECOND: value(0) })],
            ),
        ],
    });
}

function elapsedFromClock() {
    return calc(gameTimeValue(), 'MINUS', local('started-at'));
}

function progressLoop(duration, elapsed, apply, finish) {
    return repeatUntil(compare(elapsed(), 'GREATER_OR_EQUAL', duration()), [
        writeLocal('elapsed', elapsedFromClock()),

        choose(compare(elapsed(), 'GREATER_OR_EQUAL', duration()), finish, [
            ...apply(calc(elapsed(), 'DIVIDE', duration())),
        ]),
    ]);
}

function xyAdapter(id, relative) {
    const duration = () => local('duration');
    const elapsed = () => local('elapsed');
    const startX = () => local('start-x');
    const startY = () => local('start-y');
    const endX = () => local('end-x');
    const endY = () => local('end-y');
    const xValue = () => local('x-value');
    const yValue = () => local('y-value');
    const apply = (ratio) => [
        setPosition(
            calc(startX(), 'PLUS', calc(calc(endX(), 'MINUS', startX()), 'MULTI', ratio)),
            calc(startY(), 'PLUS', calc(calc(endY(), 'MINUS', startY()), 'MULTI', ratio)),
        ),
    ];
    return defineFunction({
        id,
        kind: 'normal',
        visibility: 'private',
        binding: 'object',
        template: [{ input: 'seconds' }, { text: ' 초 x ' }, { input: 'x' }, { text: ' y ' }, { input: 'y' }],
        inputs: [
            { id: 'seconds', kind: 'string', default: value(2) },
            { id: 'x', kind: 'string', default: value(10) },
            { id: 'y', kind: 'string', default: value(10) },
        ],
        locals: [
            localValue('duration', '이동 시간'),
            localValue('elapsed', '이동 진행 시간'),
            localValue('started-at', '시작 시간'),
            localValue('start-x', '시작 x'),
            localValue('start-y', '시작 y'),
            localValue('end-x', '목표 x'),
            localValue('end-y', '목표 y'),
            localValue('x-value', '입력 x'),
            localValue('y-value', '입력 y'),
        ],
        body: [
            call('time-enable'),
            writeLocal('duration', input('seconds')),
            writeLocal('x-value', input('x')),
            writeLocal('y-value', input('y')),
            writeLocal('start-x', selfCoordinate('x')),
            writeLocal('start-y', selfCoordinate('y')),
            writeLocal('end-x', relative ? calc(startX(), 'PLUS', xValue()) : xValue()),
            writeLocal('end-y', relative ? calc(startY(), 'PLUS', yValue()) : yValue()),
            writeLocal('elapsed', value(0)),
            writeLocal('started-at', gameTimeValue()),
            choose(
                positiveFinite(duration()),
                [progressLoop(duration, elapsed, apply, [setPosition(endX(), endY())])],
                [setPosition(endX(), endY())],
            ),
        ],
    });
}

function objectTargetAdapter() {
    const duration = () => local('duration');
    const elapsed = () => local('elapsed');
    const target = () => local('target');
    const startX = () => local('start-x');
    const startY = () => local('start-y');
    const endX = () => local('end-x');
    const endY = () => local('end-y');
    const frameCount = () => local('frame-count');
    const stepX = () => local('step-x');
    const stepY = () => local('step-y');
    const apply = (ratio) => [
        setPosition(
            calc(startX(), 'PLUS', calc(calc(endX(), 'MINUS', startX()), 'MULTI', ratio)),
            calc(startY(), 'PLUS', calc(calc(endY(), 'MINUS', startY()), 'MULTI', ratio)),
        ),
    ];
    return defineFunction({
        id: 'native-locate-object-time',
        kind: 'normal',
        visibility: 'private',
        binding: 'object',
        template: [
            { input: 'seconds' },
            { text: ' 초 동안 ' },
            { input: 'target' },
            { text: ' 위치로 이동' },
        ],
        inputs: [
            { id: 'seconds', kind: 'string', default: value(2) },
            { id: 'target', kind: 'string', default: value('mouse') },
        ],
        locals: [
            localValue('duration', '이동 시간'),
            localValue('elapsed', '이동 진행 시간'),
            localValue('started-at', '시작 시간'),
            localValue('target', '이동 대상'),
            localValue('start-x', '시작 x'),
            localValue('start-y', '시작 y'),
            localValue('end-x', '목표 x'),
            localValue('end-y', '목표 y'),
            localValue('frame-count', '원본 프레임 수'),
            localValue('step-x', '원본 틱 x 이동량'),
            localValue('step-y', '원본 틱 y 이동량'),
        ],
        body: [
            call('time-enable'),
            writeLocal('duration', input('seconds')),
            writeLocal('target', input('target')),
            writeLocal('start-x', selfCoordinate('x')),
            writeLocal('start-y', selfCoordinate('y')),
            writeLocal('end-x', startX()),
            writeLocal('end-y', startY()),
            readObjectPosition(target(), 'end-x', 'end-y'),
            writeLocal('elapsed', value(0)),
            writeLocal('started-at', gameTimeValue()),
            choose(
                positiveFinite(duration()),
                [progressLoop(duration, elapsed, apply, [setPosition(endX(), endY())])],
                [
                    choose(
                        compare(duration(), 'LESS', value(0)),
                        [
                            writeLocal(
                                'frame-count',
                                calcOperation(calc(duration(), 'DIVIDE', nominalTick()), 'floor'),
                            ),
                            writeLocal(
                                'step-x',
                                calc(calc(endX(), 'MINUS', startX()), 'DIVIDE', frameCount()),
                            ),
                            writeLocal(
                                'step-y',
                                calc(calc(endY(), 'MINUS', startY()), 'DIVIDE', frameCount()),
                            ),
                            repeatUntil(compare(value(0), 'EQUAL', value(1)), [
                                when(compare(scaleValue(), 'GREATER', value(0)), [
                                    setPosition(
                                        calc(
                                            selfCoordinate('x'),
                                            'PLUS',
                                            calc(stepX(), 'MULTI', scaleValue()),
                                        ),
                                        calc(
                                            selfCoordinate('y'),
                                            'PLUS',
                                            calc(stepY(), 'MULTI', scaleValue()),
                                        ),
                                    ),
                                ]),
                                waitRealTick(),
                            ]),
                        ],
                        [setPosition(endX(), endY())],
                    ),
                ],
            ),
        ],
    });
}

function angleAdapter(id, coordinate, setter, inputId) {
    const duration = () => local('duration');
    const elapsed = () => local('elapsed');
    const start = () => local('start');
    const end = () => local('end');
    const amount = () => local('amount');
    const apply = (ratio) => [
        setter(calc(start(), 'PLUS', calc(calc(end(), 'MINUS', start()), 'MULTI', ratio))),
    ];
    return defineFunction({
        id,
        kind: 'normal',
        visibility: 'private',
        binding: 'object',
        template: [{ input: 'seconds' }, { text: ' 초 각도 ' }, { input: inputId }],
        inputs: [
            { id: 'seconds', kind: 'string', default: value(2) },
            { id: inputId, kind: 'string', default: value(90) },
        ],
        locals: [
            localValue('duration', '회전 시간'),
            localValue('elapsed', '회전 진행 시간'),
            localValue('started-at', '시작 시간'),
            localValue('start', '시작 각도'),
            localValue('end', '목표 각도'),
            localValue('amount', '입력 각도'),
        ],
        body: [
            call('time-enable'),
            writeLocal('duration', input('seconds')),
            writeLocal('amount', input(inputId)),
            writeLocal('start', selfCoordinate(coordinate)),
            writeLocal('end', calc(start(), 'PLUS', amount())),
            writeLocal('elapsed', value(0)),
            writeLocal('started-at', gameTimeValue()),
            choose(
                positiveFinite(duration()),
                [progressLoop(duration, elapsed, apply, [setter(end())])],
                [setter(end())],
            ),
        ],
    });
}

function dialogAdapter() {
    return defineFunction({
        id: 'native-dialog-time',
        kind: 'normal',
        visibility: 'private',
        binding: 'object',
        template: [
            { input: 'message' },
            { text: ' 을 ' },
            { input: 'seconds' },
            { text: ' 초 ' },
            { input: 'option' },
        ],
        inputs: [
            { id: 'message', kind: 'string', default: literal('안녕!') },
            { id: 'seconds', kind: 'string', default: value(4) },
            { id: 'option', kind: 'string', default: literal('speak') },
        ],
        locals: [
            localValue('message', '말할 내용'),
            localValue('seconds', '말할 시간'),
            localValue('option', '말풍선 종류', 'speak'),
        ],
        body: [
            call('time-enable'),
            writeLocal('message', input('message')),
            writeLocal('seconds', input('seconds')),
            writeLocal('option', input('option')),
            choose(
                compare(local('option'), 'EQUAL', literal('think')),
                [block('dialog', { VALUE: local('message'), OPTION: choice('think') })],
                [block('dialog', { VALUE: local('message'), OPTION: choice('speak') })],
            ),
            call('wait-game-seconds', { seconds: local('seconds') }),
            block('remove_dialog'),
        ],
    });
}

// 시간의 단위는 호스트가 제공하는 틱 간격과 오브젝트별 배율로 정한다.
export function buildOfficialTimePackage() {
    return definePackage({
        package: {
            id: 'org.entryroot.official-time',
            version: '3.7.0',
            name: 'EntryRoot Time',
            categories: [
                {
                    id: 'time',
                    labels: { ko: '시간', en: 'Time', jp: '時間', vn: 'Thời gian' },
                    appearance: {
                        blockColor: '#31c1ec',
                        outerLine: '#08acdd',
                        emphasizedColor: '#62a5f4',
                        selectedColor: '#31c1ec',
                    },
                    icons: TIME_ICONS,
                },
            ],
            summary:
                '기존 Entry 실행 시간을 보존하면서 시간 속도 조절, 대기, 시간 간격과 흐른 시간을 제공하는 패키지.',
        },
        sharedState: [
            { id: SCALE, kind: 'variable', name: 'EntryRoot 시간 배율', initial: value(1) },
            {
                id: RESUME_SCALE,
                kind: 'variable',
                name: 'EntryRoot 재개 시간 배율',
                initial: value(1),
            },
            { id: GAME_TIME, kind: 'variable', name: 'EntryRoot 흐른 시간', initial: value(0) },
            {
                id: PROJECT_TIME,
                kind: 'variable',
                name: 'EntryRoot 작품 기준 시간',
                initial: value(0),
            },
            { id: ENABLED, kind: 'variable', name: 'EntryRoot 시간 사용', initial: value(0) },
            { id: BROADCAST_RATE, kind: 'variable', name: 'EntryRoot 전달 배율', initial: value(1) },
            { id: RATE_EPOCH, kind: 'variable', name: 'EntryRoot 배율 변경 번호', initial: value(0) },
            { id: COMMAND_EPOCH, kind: 'variable', name: 'EntryRoot 시간 명령 번호', initial: value(0) },
            { id: PAUSED, kind: 'variable', name: 'EntryRoot 전달 정지 상태', initial: value(0) },
            { id: LAST_ALL, kind: 'variable', name: 'EntryRoot 마지막 전체 배율(%)', initial: value(-1) },
        ],
        objectState: [
            {
                id: OBJECT_RATE_EPOCH,
                kind: 'variable',
                name: 'EntryRoot 오브젝트 배율 변경 번호',
                initial: value(0),
            },
            { id: OBJECT_SCALE, kind: 'variable', name: 'EntryRoot 오브젝트 시간 배율', initial: value(1) },
            {
                id: OBJECT_RESUME_SCALE,
                kind: 'variable',
                name: 'EntryRoot 오브젝트 재개 시간 배율',
                initial: value(1),
            },
            { id: OBJECT_GAME_TIME, kind: 'variable', name: 'EntryRoot 오브젝트 시간', initial: value(0) },
            {
                id: OBJECT_CLOCK_ANCHOR,
                kind: 'variable',
                name: 'EntryRoot 오브젝트 시간 기준점',
                initial: value(0),
            },
            { id: OBJECT_ENABLED, kind: 'variable', name: 'EntryRoot 오브젝트 시간 사용', initial: value(0) },
            {
                id: OBJECT_COMMAND_EPOCH,
                kind: 'variable',
                name: 'EntryRoot 오브젝트 시간 명령 번호',
                initial: value(0),
            },
            {
                id: MOTION_PENDING_X,
                kind: 'variable',
                name: 'EntryRoot 오브젝트 남은 x 움직임',
                initial: value(0),
            },
            {
                id: MOTION_PENDING_Y,
                kind: 'variable',
                name: 'EntryRoot 오브젝트 남은 y 움직임',
                initial: value(0),
            },
            {
                id: MOTION_PENDING_ROTATION,
                kind: 'variable',
                name: 'EntryRoot 오브젝트 남은 회전',
                initial: value(0),
            },
            {
                id: MOTION_PENDING_DIRECTION,
                kind: 'variable',
                name: 'EntryRoot 오브젝트 남은 이동 방향',
                initial: value(0),
            },
            {
                id: MOTION_PENDING_UNITS,
                kind: 'variable',
                name: 'EntryRoot 오브젝트 남은 움직임 시간',
                initial: value(0),
            },
            {
                id: MOTION_INITIALIZED,
                kind: 'variable',
                name: 'EntryRoot 오브젝트 움직임 준비',
                initial: value(0),
            },
            {
                id: MOTION_TARGET_X,
                kind: 'variable',
                name: 'EntryRoot 오브젝트 목표 x',
                initial: value(0),
            },
            {
                id: MOTION_TARGET_Y,
                kind: 'variable',
                name: 'EntryRoot 오브젝트 목표 y',
                initial: value(0),
            },
            {
                id: MOTION_TARGET_ROTATION,
                kind: 'variable',
                name: 'EntryRoot 오브젝트 목표 회전',
                initial: value(0),
            },
            {
                id: MOTION_TARGET_DIRECTION,
                kind: 'variable',
                name: 'EntryRoot 오브젝트 목표 이동 방향',
                initial: value(90),
            },
            {
                id: MOTION_LAST_X,
                kind: 'variable',
                name: 'EntryRoot 오브젝트 마지막 x',
                initial: value(0),
            },
            {
                id: MOTION_LAST_Y,
                kind: 'variable',
                name: 'EntryRoot 오브젝트 마지막 y',
                initial: value(0),
            },
            {
                id: MOTION_LAST_ROTATION,
                kind: 'variable',
                name: 'EntryRoot 오브젝트 마지막 회전',
                initial: value(0),
            },
            {
                id: MOTION_LAST_DIRECTION,
                kind: 'variable',
                name: 'EntryRoot 오브젝트 마지막 이동 방향',
                initial: value(90),
            },
        ],
        provides: [
            { capability: 'entryroot.time.scale/v1', state: SCALE },
            { capability: 'entryroot.game-time.scale/v1', state: SCALE },
            {
                capability: 'entryroot.game-time.object-scale/v1',
                state: OBJECT_SCALE,
            },
        ],
        uses: [
            {
                id: NOMINAL_TICK_IMPORT,
                capability: 'entryroot.host.nominal-tick-seconds/v1',
                kind: 'variable',
                optional: false,
            },
        ],
        projectService: {
            applyDispatch: 'before-sample',
            stepDispatch: 'entry-tick',
            targetScope: 'all-objects',
            labels: {
                ko: '시간 시스템',
                en: 'Time System',
                jp: '時間システム',
                vn: 'Hệ thống thời gian',
            },
            startFunction: 'time-reset',
            stepFunction: 'time-step',
            sampleFunction: 'time-sample',
            applyFunction: 'time-apply',
            cloneFunction: 'time-clone',
        },
        nativeAdapters: [
            {
                nativeSemantic: 'Entry.print_for_sec',
                function: 'native-dialog-time',
                inputs: ['message', 'seconds', 'option'],
            },
            {
                nativeSemantic: 'Entry.add_xy_for_sec',
                function: 'native-move-xy-time',
                inputs: ['seconds', 'x', 'y'],
            },
            {
                nativeSemantic: 'Entry.set_xy_for_sec',
                function: 'native-locate-xy-time',
                inputs: ['seconds', 'x', 'y'],
            },
            {
                nativeSemantic: 'Entry.move_to_for_sec',
                function: 'native-locate-object-time',
                inputs: ['seconds', 'target'],
            },
            {
                nativeSemantic: 'Entry.add_rotation_for_sec',
                function: 'native-rotate-by-time',
                inputs: ['seconds', 'angle'],
            },
            {
                nativeSemantic: 'Entry.add_direction_for_sec',
                function: 'native-direction-relative-duration',
                inputs: ['seconds', 'amount'],
            },
            {
                nativeSemantic: 'Entry.move_to_direction',
                function: 'native-move-direction',
                inputs: ['amount'],
            },
            {
                nativeSemantic: 'Entry.add_x',
                function: 'native-move-x',
                inputs: ['amount'],
            },
            {
                nativeSemantic: 'Entry.add_y',
                function: 'native-move-y',
                inputs: ['amount'],
            },
            {
                nativeSemantic: 'Entry.add_rotation',
                function: 'native-rotate-relative',
                inputs: ['amount'],
            },
            {
                nativeSemantic: 'Entry.add_direction',
                function: 'native-direction-relative',
                inputs: ['amount'],
            },
        ],
        functions: [
            ensureObjectFunction(),
            enableFunction(),
            resetFunction(),
            stepFunction(),
            syncObjectClockFunction(),
            applyObjectActionFunction(),
            applyCommandFunction(),
            emitCommandFunction(),
            ensureMotionFunction(),
            syncMotionAnglesFunction(),
            queueMotionFunction(),
            advanceMotionFunction(),
            sampleFunction(),
            defineFunction({
                id: 'time-apply',
                kind: 'normal',
                visibility: 'private',
                binding: 'object',
                template: [{ text: '시간 대상 적용 완료' }],
                inputs: [],
                locals: [],
                body: [],
            }),
            cloneFunction(),
            dialogAdapter(),
            xyAdapter('native-move-xy-time', true),
            xyAdapter('native-locate-xy-time', false),
            objectTargetAdapter(),
            angleAdapter('native-rotate-by-time', 'rotation', setRotation, 'angle'),
            angleAdapter('native-direction-relative-duration', 'direction', setDirection, 'amount'),
            ...relativeMotionFunctions(),
            ...publicTimeFunctions(),
        ],
    });
}

export function serializeOfficialTimePackage() {
    return serializePackage(buildOfficialTimePackage());
}
