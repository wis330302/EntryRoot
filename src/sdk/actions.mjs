'use strict';

import { block, choice, literal, local, state } from './builder.mjs';

export function asValue(value) {
    if (typeof value === 'number' && Number.isFinite(value)) return literal(String(value));
    if (typeof value === 'string') return literal(value);
    if (typeof value === 'boolean')
        return block('boolean_basic_operator', {
            LEFTHAND: literal('1'),
            OPERATOR: choice('EQUAL'),
            RIGHTHAND: literal(value ? '1' : '0'),
        });
    if (!value || typeof value !== 'object' || typeof value.kind !== 'string') {
        throw new TypeError('SDK_VALUE_REQUIRED');
    }
    return value;
}

const commands = new Map();
function register(id, label, fields = [], type = id, fixed = {}) {
    commands.set(
        id,
        Object.freeze({ label, fields: Object.freeze(fields), type, fixed: Object.freeze(fixed) }),
    );
}
const single = (id, label, field = 'VALUE') => register(id, label, [field]);
const option = (id, label, type, key, value, fields = []) =>
    register(id, label, fields, type, { [key]: choice(value) });

single('move_direction', '이동 방향으로 움직이기');
single('move_x', 'x 좌표에 더하기');
single('move_y', 'y 좌표에 더하기');
single('rotate_relative', '회전하기');
single('locate_x', 'x 좌표 정하기');
single('locate_y', 'y 좌표 정하기');
register('locate_xy', '위치 정하기 (x, y)', ['VALUE1', 'VALUE2']);
register('move_to_angle', '각도로 움직이기 (각도, 거리)', ['ANGLE', 'VALUE']);
register('move_xy_time', '시간 동안 움직이기 (초, x, y)', ['VALUE1', 'VALUE2', 'VALUE3']);
register('locate_xy_time', '시간 동안 이동하기 (초, x, y)', ['VALUE1', 'VALUE2', 'VALUE3']);
register('rotate_by_time', '시간 동안 회전하기 (초, 각도)', ['VALUE', 'ANGLE']);
register('direction_relative_duration', '이동 방향 돌리기 (초, 각도)', ['DURATION', 'AMOUNT']);
single('rotate_absolute', '방향 정하기');
single('direction_relative', '이동 방향 바꾸기');
single('direction_absolute', '이동 방향 정하기');
register('bounce_wall', '화면 끝에서 튕기기');
single('wait_second', '초 기다리기', 'SECOND');

register('show', '모양 보이기');
register('hide', '모양 숨기기');
single('change_to_some_shape', '모양 바꾸기');
option('next_shape', '다음 모양', 'change_to_next_shape', 'DRIECTION', 'next');
option('previous_shape', '이전 모양', 'change_to_next_shape', 'DRIECTION', 'prev');
single('set_scale_size', '크기 정하기');
single('change_scale_size', '크기 바꾸기');
register('reset_scale_size', '원래 크기로 되돌리기');
option('stretch_x', '가로 늘이기', 'stretch_scale_size', 'DIMENSION', 'WIDTH', ['VALUE']);
option('stretch_y', '세로 늘이기', 'stretch_scale_size', 'DIMENSION', 'HEIGHT', ['VALUE']);
register('flip_x', '상하 뒤집기');
register('flip_y', '좌우 뒤집기');
for (const [key, label] of [
    ['color', '색깔'],
    ['brightness', '밝기'],
    ['transparency', '투명도'],
]) {
    option('set_' + key + '_effect', label + ' 효과 정하기', 'change_effect_amount', 'EFFECT', key, [
        'VALUE',
    ]);
    option('add_' + key + '_effect', label + ' 효과 바꾸기', 'add_effect_amount', 'EFFECT', key, ['VALUE']);
}
register('erase_all_effects', '효과 모두 지우기');
for (const [where, label] of [
    ['FRONT', '맨 앞으로'],
    ['FORWARD', '한 칸 앞으로'],
    ['BACKWARD', '한 칸 뒤로'],
    ['BACK', '맨 뒤로'],
]) {
    option('layer_' + where.toLowerCase(), label + ' 보내기', 'change_object_index', 'LOCATION', where);
}
for (const [mode, label] of [
    ['speak', '말하기'],
    ['think', '생각하기'],
]) {
    option(mode, label, 'dialog', 'OPTION', mode, ['VALUE']);
    option(mode + '_time', label + ' (내용, 초)', 'dialog_time', 'OPTION', mode, ['VALUE', 'SECOND']);
}
register('remove_dialog', '말풍선 지우기');
single('text_write', '글상자에 쓰기');
single('text_append', '글상자 뒤에 추가하기');
single('text_prepend', '글상자 앞에 추가하기');
register('text_flush', '글상자 지우기');

register('brush_stamp', '도장 찍기');
register('start_drawing', '그리기 시작하기');
register('stop_drawing', '그리기 멈추기');
register('start_fill', '채우기 시작하기');
register('stop_fill', '채우기 멈추기');
single('set_color', '붓 색 정하기');
single('set_fill_color', '채우기 색 정하기');
single('set_thickness', '붓 굵기 정하기');
single('change_thickness', '붓 굵기 바꾸기');
single('set_brush_tranparency', '붓 투명도 정하기');
single('change_brush_transparency', '붓 투명도 바꾸기');
register('brush_erase_all', '모든 붓 지우기');

single('sound_something_with_block', '소리 재생하기');
single('sound_something_wait_with_block', '소리 끝까지 재생하기');
register('sound_something_second_with_block', '소리 재생하기 (소리, 초)', ['VALUE', 'SECOND']);
single('sound_volume_set', '소리 크기 정하기');
single('sound_volume_change', '소리 크기 바꾸기');
single('sound_speed_set', '소리 빠르기 정하기');
single('sound_speed_change', '소리 빠르기 바꾸기');
option('stop_sound', '자신의 소리 멈추기', 'sound_silent_all', 'TARGET', 'thisOnly');
for (const [key, label] of [
    ['START', '시작하기'],
    ['STOP', '멈추기'],
    ['RESET', '초기화하기'],
]) {
    option('timer_' + key.toLowerCase(), '초시계 ' + label, 'choose_project_timer_action', 'ACTION', key);
}

export const actions = new Map([...commands].map(([id, item]) => [id, item.label]));

export function actionArity(id) {
    const definition = commands.get(id);
    if (!definition) throw new TypeError('SDK_ACTION_UNKNOWN');
    return definition.fields.length;
}

export function action(id, ...args) {
    const count = actionArity(id);
    if (args.length !== count) throw new TypeError('SDK_ACTION_ARITY:' + id + ':' + count);
    const { fields, type, fixed } = commands.get(id);
    const values = Object.fromEntries(fields.map((key, i) => [key, asValue(args[i])]));
    return block(type, { ...fixed, ...values });
}

function initialValue(value) {
    const node = asValue(value);
    if (node.kind !== 'literal' || typeof node.value !== 'string')
        throw new TypeError('SDK_STATE_LITERAL_REQUIRED');
    return node;
}
export const variable = (id, initial = '0', name = id) => ({
    id,
    name,
    kind: 'variable',
    initial: initialValue(initial),
});
export function list(id, values = [], name = id) {
    if (!Array.isArray(values) || values.length > 4096) throw new RangeError('SDK_LIST_LENGTH');
    return { id, name, kind: 'list', initial: values.map(initialValue) };
}
export const get = (id) => block('get_variable', { VARIABLE: state(id) });
export const set = (id, value) => block('set_variable', { VARIABLE: state(id), VALUE: asValue(value) });
export const change = (id, value) => block('change_variable', { VARIABLE: state(id), VALUE: asValue(value) });
export const setLocal = (id, value) =>
    block('set_func_variable', { VARIABLE: local(id), VALUE: asValue(value) });
export const count = (id) => block('length_of_list', { LIST: state(id) });
export const append = (id, value) => block('add_value_to_list', { LIST: state(id), VALUE: asValue(value) });
export const contains = (id, value) =>
    block('is_included_in_list', { LIST: state(id), DATA: asValue(value) });
function indexNode(index) {
    if (typeof index === 'number' && (!Number.isInteger(index) || index < 1 || index > 5000)) {
        throw new RangeError('SDK_LIST_INDEX');
    }
    return asValue(index);
}
export const at = (id, index) =>
    block('value_of_index_from_list', { LIST: state(id), INDEX: indexNode(index) });
export const insert = (id, index, value) =>
    block('insert_value_to_list', { LIST: state(id), INDEX: indexNode(index), DATA: asValue(value) });
export const replace = (id, index, value) =>
    block('change_value_list_index', { LIST: state(id), INDEX: indexNode(index), DATA: asValue(value) });
export const remove = (id, index) =>
    block('remove_value_from_list', { LIST: state(id), VALUE: indexNode(index) });

function bodyOf(nodes) {
    if (!Array.isArray(nodes) || !nodes.length) throw new TypeError('SDK_NONEMPTY_BODY_REQUIRED');
    return nodes;
}
export const repeat = (times, body) => block('repeat_basic', { VALUE: asValue(times) }, { DO: bodyOf(body) });
export const waitUntil = (condition) => block('wait_until_true', { BOOL: asValue(condition) });
export function when(condition, body, otherwise) {
    const args = { BOOL: asValue(condition) };
    return otherwise?.length
        ? block('if_else', args, { STACK_IF: bodyOf(body), STACK_ELSE: bodyOf(otherwise) })
        : block('_if', args, { STACK: bodyOf(body) });
}
