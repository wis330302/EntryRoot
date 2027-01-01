import {
    compute,
    defineDropdownPackage,
    defineEditorPackage,
    definePackage,
    fact,
    imported,
    input,
    setting,
} from '../../src/sdk/builder.mjs';
import { action, append, at, change, count, get, list, set, variable, when } from '../../src/sdk/actions.mjs';
import { formula } from '../../src/sdk/formula.mjs';
import {
    blockDropdown,
    collectionDropdown,
    dropdown,
    dropdownOption,
    menuDropdown,
    pluginDropdown,
    settingDropdown,
    adapterChoice,
    category,
    choiceField,
    command,
    defaultFor,
    editSelected,
    functionChoice,
    nameCollection,
    coordinateChoice,
    coordinateChoices,
    nameInput,
    numberField,
    parameter,
    projectService,
    provide,
    reporter,
    textField,
    toggleField,
    transformChoice,
    useVariable,
} from '../../src/sdk/kit.mjs';

const metadata = (id, name) => ({ id: 'dev.example.' + id, name, version: '1.0.0' });
const blocks = (id, name, tab) => ({ ...metadata(id, name), categories: [category('custom', tab)] });

export function shortcuts() {
    return defineDropdownPackage(metadata('shortcuts', '블록 빠른 선택'), [
        dropdown(menuDropdown('pictures'), dropdownOption('step', '다음 모양', { shift: 1 })),
        dropdown(blockDropdown('locate', 'VALUE'), dropdownOption('cursor', '커서 위치', 'mouse')),
        dropdown(
            pluginDropdown('dev.example.waypoints', 'sign', 'word'),
            dropdownOption('place', '중간 지점', { text: '중간' }),
        ),
        dropdown(
            collectionDropdown('dev.example.grid', 'landmarks'),
            dropdownOption('mark', '체크포인트', { text: '체크포인트' }),
        ),
        dropdown(
            pluginDropdown('dev.example.grid', 'horizontal', '@choice'),
            dropdownOption('up', '위아래 방향', 'vertical'),
        ),
        dropdown(settingDropdown('dev.example.grid', 'multiplier'), dropdownOption('twice', '두 배로', '2')),
    ]);
}

export function waypoints() {
    const center = command('center', '화면 가운데로 이동하기', [], [action('locate_xy', 0, 0)]);
    const diagonal = command(
        'diagonal',
        '대각선으로 {delta} 이동',
        [parameter('delta', 10)],
        [action('move_x', input('delta')), action('move_y', input('delta'))],
    );
    return definePackage({
        package: blocks('waypoints', '이동과 표지판', '이동도구'),
        functions: [
            center,
            diagonal,
            reporter('sign', '표지판 {word}', [parameter('word', '출발', ['출발', '도착'])], input('word')),
        ],
        dropdowns: [
            dropdown(
                blockDropdown('get_pictures', 'VALUE'),
                dropdownOption('step', '이전 모양', { shift: -1 }),
            ),
            dropdown(
                blockDropdown('locate', 'VALUE'),
                dropdownOption('center', '화면 가운데', { call: center }),
            ),
            dropdown(
                pluginDropdown('dev.example.grid', 'horizontal', '@choice'),
                dropdownOption('diagonal', '대각 경로', { call: diagonal }),
            ),
            dropdown(
                pluginDropdown('dev.example.waypoints', 'sign', 'word'),
                dropdownOption('place', '갈림길', { text: '갈림길' }),
            ),
            dropdown(
                collectionDropdown('dev.example.grid', 'landmarks'),
                dropdownOption('mark', '돌아올 곳', { text: '귀환' }),
            ),
            dropdown(
                settingDropdown('dev.example.grid', 'multiplier'),
                dropdownOption('triple', '세 배로', '3'),
            ),
        ],
    });
}

export function picture() {
    return definePackage({
        package: {
            ...blocks('picture', '그림 효과 사본', '그림사본'),
            summary: '블록에 효과를 적고 PC로 저장한 뒤, 관리자에서 그림 효과 사본을 만드세요.',
        },
        functions: [
            command(
                'color',
                '사본 x {x} y {y} R {red} G {green} B {blue} 불투명도 {alpha}%',
                [
                    parameter('x', 10),
                    parameter('y', 0),
                    parameter('red', 40),
                    parameter('green', 0),
                    parameter('blue', 0),
                    parameter('alpha', 70),
                ],
                [],
            ),
        ],
    });
}

export function dashboard() {
    const rows = {
        scenes: '장면',
        objects: '오브젝트',
        functions: '함수',
        variables: '변수',
        lists: '리스트',
        messages: '신호',
        x: '선택한 x좌표',
        y: '선택한 y좌표',
        rotation: '회전각',
        direction: '이동 방향',
        size: '크기',
    };
    return defineEditorPackage(metadata('dashboard', '작품 계기판'), {
        fields: [
            numberField('goal', '목표 오브젝트 수', 20, 1, 5000),
            toggleField('show', '탭에 개수 표시', true),
        ],
        outputs: [
            ...Object.entries(rows).map(([key, label]) => ({ label, value: fact(key) })),
            {
                label: '목표까지 남은 수',
                value: compute('max', '0', compute('sub', setting('goal'), fact('objects'))),
            },
            {
                label: '원점까지 거리',
                value: compute(
                    'round',
                    compute(
                        'sqrt',
                        compute(
                            'add',
                            compute('mul', fact('x'), fact('x')),
                            compute('mul', fact('y'), fact('y')),
                        ),
                    ),
                ),
            },
        ],
        tabPrefix: compute('if', setting('show'), compute('join', '[', fact('objects'), '개]'), ''),
    });
}

export function alignment() {
    const snapTo = (key, step) => compute('mul', step, compute('round', compute('div', fact(key), step)));
    return defineEditorPackage(metadata('alignment', '선택 오브젝트 정렬'), {
        fields: [
            numberField('cell', '격자 간격', 10, 1, 240),
            numberField('unit', '각도 간격', 15, 1, 180),
            numberField('ratio', '크기 배율', 2, 0.1, 10),
        ],
        outputs: [
            { label: '현재 x좌표', value: fact('x') },
            { label: '현재 y좌표', value: fact('y') },
        ],
        actions: [
            editSelected('align-x', '가로 맞추기', 'x', snapTo('x', setting('cell'))),
            editSelected('align-y', '세로 맞추기', 'y', snapTo('y', setting('cell'))),
            editSelected('turn', '회전각 맞추기', 'rotation', snapTo('rotation', setting('unit'))),
            editSelected('aim', '이동 방향 맞추기', 'direction', snapTo('direction', setting('unit'))),
            editSelected('resize', '크기 조절', 'size', compute('mul', fact('size'), setting('ratio'))),
        ],
    });
}

export function grid() {
    const steps = [parameter('delta', 10)];
    const horizontal = command('horizontal', '가로로 {delta} 이동', steps, [
        action('move_x', input('delta')),
    ]);
    const vertical = command('vertical', '세로로 {delta} 이동', steps, [action('move_y', input('delta'))]);
    const angle = command(
        'angle',
        '{angle}도 방향으로 {length} 이동',
        [parameter('angle', 90, 'angle'), parameter('length', 20)],
        [action('move_to_angle', input('angle'), input('length'))],
    );
    const history = command(
        'log',
        '기록에 {tag} 추가',
        [parameter('tag', '출발')],
        [append('tags', input('tag'))],
    );
    const equals = reporter(
        'is-last',
        '마지막 기록이 {tag}인가?',
        [parameter('tag', '출발')],
        formula('last == tag', { last: at('tags', count('tags')), tag: input('tag') }),
        { boolean: true },
    );
    return definePackage({
        package: blocks('grid', '모눈 이동과 기록', '모눈이동'),
        sharedState: [list('tags', ['시작'], '이동 기록')],
        functions: [
            horizontal,
            vertical,
            angle,
            history,
            equals,
            reporter('count', '기록 개수', [], count('tags')),
        ],
        presentation: {
            palette: ['angle', 'horizontal', 'log', 'count', 'is-last'],
            functionChoices: [
                functionChoice(horizontal, '{choice}로 {delta} 이동', {
                    horizontal: '가로',
                    vertical: '세로',
                }),
            ],
            nameCollections: [nameCollection('landmarks', '지점', ['출발', '도착'])],
            inputWidgets: [nameInput('log', 'tag', 'landmarks'), nameInput('is-last', 'tag', 'landmarks')],
        },
        editor: {
            fields: [
                numberField('cell', '한 칸 크기', 20, 1, 240),
                choiceField('multiplier', '한 번에 갈 칸 수', ['1', '2', '3']),
            ],
            presets: [
                { label: '작은 칸', values: { cell: '8', multiplier: '1' } },
                { label: '두 칸씩', values: { cell: '16', multiplier: '2' } },
            ],
            defaults: [defaultFor('angle', 'length', compute('mul', setting('cell'), setting('multiplier')))],
        },
    });
}

export function snap() {
    const rotate = command(
        'snap',
        '15도 단위로 {angle}도 정하기',
        [parameter('angle')],
        [action('rotate_absolute', formula('round(degrees / 15) * 15', { degrees: input('angle') }))],
        { private: true, binding: 'object' },
    );
    return definePackage({
        package: blocks('snap', '회전 눈금', '회전눈금'),
        functions: [
            rotate,
            reporter(
                'round-angle',
                '{angle}도에 가까운 눈금',
                [parameter('angle', 32, 'angle')],
                formula('round(degrees / 15) * 15', { degrees: input('angle') }),
            ),
        ],
        ...adapterChoice('rotate_absolute', rotate, { VALUE: 'angle' }, '15도 눈금'),
    });
}

export function counter() {
    const service = projectService('counter', '누적 횟수', {
        start: [set('ticks', 0)],
        step: [when(formula('enabled == 1', { enabled: get('enabled') }), [change('ticks', 1)])],
    });
    return definePackage({
        package: blocks('counter', '실행 횟수 세기', '횟수세기'),
        sharedState: [variable('enabled', 0), variable('ticks', 0)],
        projectService: service.projectService,
        functions: [
            command('start', '횟수 세기 시작하기', [], [set('enabled', 1)]),
            command('pause', '횟수 세기 멈추기', [], [set('enabled', 0)]),
            reporter('elapsed', '누적 실행 횟수', [], get('ticks')),
            ...service.functions,
        ],
    });
}

export function dialogue() {
    return definePackage({
        package: blocks('dialogue', '대사 준비', '대사'),
        functions: [
            command(
                'say',
                '{line} 대사를 {seconds}초 동안 말하기',
                [parameter('line', '안녕'), parameter('seconds', 2)],
                [action('speak_time', input('line'), input('seconds'))],
            ),
        ],
        editor: {
            fields: [textField('phrase', '새 대사', '안녕'), numberField('speed', '초당 글자 수', 4, 1, 20)],
            outputs: [{ label: '글자 수', value: compute('length', setting('phrase')) }],
            defaults: [
                defaultFor('say', 'line', setting('phrase')),
                defaultFor(
                    'say',
                    'seconds',
                    compute(
                        'max',
                        '1',
                        compute(
                            'ceil',
                            compute('div', compute('length', setting('phrase')), setting('speed')),
                        ),
                    ),
                ),
            ],
        },
    });
}

const offset = { self: 'dev.example.ruler.local/v1', shared: 'dev.example.ruler.base/v1' };

export function ruler() {
    const amount = [parameter('offset', 30)];
    return definePackage({
        package: blocks('ruler', '가로 눈금자', '눈금자'),
        sharedState: [variable('origin', 0, '공통 눈금 보정')],
        objectState: [variable('own', 0, '개별 눈금 보정')],
        provides: [provide(offset.shared, 'origin'), provide(offset.self, 'own')],
        functions: [
            command(
                'common',
                '공통 눈금 보정을 {offset}로 정하기',
                amount,
                [set('origin', input('offset'))],
                { binding: 'package' },
            ),
            command('self', '내 눈금 보정을 {offset}로 정하기', amount, [set('own', input('offset'))], {
                binding: 'object',
            }),
            reporter('read', '공통 눈금 보정', [], get('origin'), { binding: 'package' }),
        ],
        presentation: { flowChoices: [transformChoice('locate_x', [{ input: 'VALUE', offset }], '눈금자')] },
        valueChoices: coordinateChoices(coordinateChoice('x', 'entryroot_ruler_x', '눈금자 x좌표', offset)),
    });
}

export function reading() {
    return definePackage({
        package: blocks('reading', '눈금 환산기', '환산기'),
        uses: [useVariable('origin', offset.shared, 0)],
        functions: [
            reporter(
                'adjust',
                '{distance}에 공통 눈금 보정 더하기',
                [parameter('distance', 12)],
                formula('distance + offset', { distance: input('distance'), offset: imported('origin') }),
            ),
        ],
    });
}
