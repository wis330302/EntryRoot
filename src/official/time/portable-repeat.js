'use strict';

// 일반 모드에서만 실행 중인 스크립트와 신호를 연결한다.
(() => {
    const provider = globalThis[Symbol.for('entryroot.flow-repeat/1')];
    if (!provider) return;
    const {
        cloneLifetime,
        slot,
        literal,
        pairKey,
        parse,
        signalTime,
        signalPlan,
        usesCurrentSpeed,
        contactPlans,
        inspect,
    } = provider.analysis;
    const liveProject = (Entry) => ({
        objects: (Entry.container.getAllObjects?.() || Entry.container.getCurrentObjects()).map((o) => ({
            id: o.id,
            scene: o.scene?.id ?? o.scene,
            script: o.script.toJSON(),
        })),
        functions: Object.entries(Entry.variableContainer.functions_ || {}).map(([id, f]) => ({
            id,
            get content() {
                return f.content.toJSON();
            },
        })),
    });

    const pendingSignals = new WeakMap();
    function trackWait(executor) {
        const execute = executor.execute;
        const arm = {};
        pendingSignals.set(executor, arm);
        // 신호 대기 중 이미 화면에 나온 이동은 되돌리지 않고 복귀한 위치부터 보간한다.
        executor.execute = function (...args) {
            if (arm.waiting) arm.capture();
            const result = Reflect.apply(execute, this, args);
            arm.waiting = Boolean(arm.capture && this.scope?.runningScript);
            return result;
        };
    }

    const installStored = () => globalThis[Symbol.for('entryroot.time-control-upgrade/1')]?.install();
    let resetSignals;
    function connectSignals(choices, stateValue) {
        // 흐름 선택이 연결될 때는 엔트리의 불러오기·저장 함수도 준비돼 있다.
        const motion = globalThis[Symbol.for('entryroot.time-motion/1')];
        if (signalTime(choices)) {
            installStored();
            motion?.install();
        }
        if (resetSignals) return resetSignals();
        const Entry = globalThis.Entry,
            code = Entry?.Code?.prototype;
        const compiler = globalThis[Symbol.for('entryroot.artifact-compiler/1')];
        const raise = code?.raiseEvent;
        if (typeof raise !== 'function' || !signalTime(choices)) return;
        let plan, conf, synchronize;
        resetSignals = () => {
            plan = null;
            conf = signalTime(choices);
            synchronize = motion?.live(Entry);
        };
        resetSignals();
        Entry.addEventListener('beforeStop', resetSignals);
        // 순정 실행기가 고른 수신자와 대기 관계를 유지한다. 복제본을 다시 찾거나 신호를 재발송하지 않는다.
        code.raiseEvent = function (event, entity, ...args) {
            const result = Reflect.apply(raise, this, [event, entity, ...args]);
            if (
                !result?.length ||
                event === 'funcDef' ||
                compiler?.isPlayingSaved?.() ||
                !conf ||
                !entity?.parent ||
                !Entry.variableContainer?.messages_?.length
            )
                return result;
            if (event === 'when_message_cast') synchronize?.(args[0], entity, result);
            if (!plan) {
                const vc = Entry.variableContainer;
                const active =
                    conf.scaleKind === 'list'
                        ? vc.getList?.(conf.scaleEntryId)
                        : vc.getVariable?.(conf.scaleEntryId);
                if (!active) return result;
                plan = signalPlan(liveProject(Entry), choices, conf);
            }
            if (!plan.receivers.size && !plan.senders.size) return result;
            for (const e of result) {
                const key = pairKey(entity.parent.id, e.scope.block);
                const receiver = plan.receivers.has(key);
                const sender = plan.senders.has(key);
                if (!receiver && !sender) continue;
                if (
                    sender &&
                    ['when_message_cast', 'when_clone_start', 'when_run_button_click'].includes(
                        e.scope.block.type,
                    )
                )
                    trackWait(e);
                const paused = e.isPause;
                e.isPause = function () {
                    if (paused.call(this)) return true;
                    if (this.isEnd() || !conf || stateValue(conf)) return false;
                    if (receiver) return true;
                    for (let scope = this.scope; scope; scope = scope.funcExecutor?.scope) {
                        if (scope.runningScript) return true;
                    }
                    return false;
                };
            }
            return result;
        };
    }

    // 호출마다 Scope가 다르다. 같은 블록을 쓰는 함수·복제본도 실행 중인 횟수를 공유하지 않는다.
    function live({ choices, stateValue, frameCalc, frameScope, repeatConditionAllows }) {
        const Entry = globalThis.Entry;
        let effects, analyze, running, pairs;
        const activeControls = new Set();
        // 중단과 계속도 같은 호출에서 이동량을 정산한 다음 원래 실행기로 돌려준다.
        const beginControl = (script, state) => {
            const executor = script.executor;
            const originals = ['breakLoop', 'continueLoop'].map((key) => ({
                key,
                own: Object.hasOwn(executor, key),
                method: executor[key],
            }));
            const restore = () => {
                if (!activeControls.delete(restore)) return;
                for (const { key, own, method, handler } of originals) {
                    if (executor[key] !== handler) continue;
                    if (own) executor[key] = method;
                    else delete executor[key];
                }
                state.restore = null;
            };
            state.restore = restore;
            activeControls.add(restore);
            for (const item of originals) {
                item.handler = function (...args) {
                    const result = Reflect.apply(item.method, this, args);
                    if (this.scope !== script) return result;
                    state.leaving = item.key === 'breakLoop';
                    restore();
                    return state.resume;
                };
                executor[item.key] = item.handler;
            }
        };
        const reset = () => {
            for (const restore of activeControls) restore();
            pairs = null;
            effects = new WeakMap();
            running = new WeakMap();
            analyze = inspect(
                {
                    get variables() {
                        return [
                            ...(Entry.variableContainer?.variables_ || []),
                            ...(Entry.variableContainer?.lists_ || []),
                        ].map((v) => ({
                            id: v.id_,
                            isRealTime: v.isRealTime_,
                            isCloud: v.isCloud_,
                        }));
                    },
                    lookupFunction(id) {
                        const content = Entry.variableContainer?.getFunction?.(id)?.content;
                        return content?.toJSON ? { content: content.toJSON() } : null;
                    },
                },
                choices,
            );
        };
        reset();
        Entry.addEventListener?.('beforeStop', reset);
        const readPose = (entity, axis) => {
            if (axis === 'x') return entity.getX();
            if (axis === 'y') return entity.getY();
            const value = axis === 'r' ? entity.getRotation() : entity.getDirection();
            return Number(value.toFixed(1));
        };
        const setters = { x: 'setX', y: 'setY', r: 'setRotation', d: 'setDirection' };
        const findPair = (sprite, node, effect) => {
            if (!effect?.contact || !effect.axes.size || sprite.isClone) return null;
            if (!pairs) {
                pairs = contactPlans(liveProject(Entry), choices, analyze);
            }
            return pairs.get(pairKey(sprite.parent?.id, node));
        };
        const variableStep = (sprite, script, conf, s) => {
            const { pair, self, other, second } = s.plan;
            const calc = (op, a, b) => frameCalc(sprite, script, op, a, b);
            const add = (a, b) => calc('PLUS', a, b);
            const sub = (a, b) => calc('MINUS', a, b);
            const mul = (a, b) => calc('MULTI', a, b);
            const at = (k) => readPose(sprite, k);
            const put = (k, x) => sprite[setters[k]](x);
            const read = (id) => Entry.variableContainer.getVariable(id).getValue();
            const value = (b) => {
                if (!b || typeof b !== 'object') return b;
                if (b.type === 'number') return literal(b);
                if (b.type === 'get_variable') {
                    const id = slot(b, 'VARIABLE');
                    return other.shadow.has(id) ? other.shadow.get(id) : read(id);
                }
                const schema = Entry.block[b.type];
                if (b.type === 'reach_something') {
                    const scope = frameScope(script, { VALUE: other.id });
                    return Reflect.apply(schema.func, scope, [sprite, scope]);
                }
                const fields = {},
                    values = {};
                for (const [name, index] of Object.entries(schema.paramsKeyMap || {})) {
                    fields[name] = b.params[index];
                    values[name] = value(fields[name]);
                }
                const context = frameScope(script, fields, values);
                context.getValues = (keys) => keys.map((key) => values[key]);
                return Reflect.apply(schema.func, context, [sprite, context]);
            };
            const advance = (blocks) => {
                for (const b of blocks) {
                    if (b.type === '_if' || b.type === 'if_else') {
                        const condition = value(slot(b, 'BOOL'));
                        advance(b.statements[Number(condition) === 0 ? 1 : 0] || []);
                    } else {
                        const id = slot(b, 'VARIABLE'),
                            next = value(slot(b, 'VALUE'));
                        other.shadow.set(
                            id,
                            b.type === 'set_variable' ? next : add(other.shadow.get(id), next),
                        );
                    }
                }
            };
            const shift = () => {
                if (other.route.reacts && s.left === 1) {
                    if (second) for (const k of pair.axes) put(k, at(k) - other.last[k]);
                    return;
                }
                advance(other.route.pre);
                for (const k of pair.axes) {
                    const b = other.moves[k];
                    if (b) put(k, at(k) + sub(0, value(b)));
                }
                advance(other.route.post);
            };
            if (!s.body) {
                if (!second) {
                    const time = pair.time || 0;
                    const end = Math.min(self.limit, add(time, Math.min(8, stateValue(conf))));
                    pair.count = Math.ceil(end) - Math.ceil(time);
                    pair.prev = pair.rest || 0;
                    pair.rest = sub(Math.ceil(end), end);
                    pair.time = end;
                    pair.origin ||= {};
                    for (const actor of [self, other]) {
                        actor.last ||= { x: 0, y: 0 };
                        actor.shadow ||= new Map();
                        for (const id of actor.route.written) {
                            const initial = actor === pair.b && time === 0 && actor.initial.has(id);
                            actor.shadow.set(id, initial ? actor.initial.get(id) : read(id));
                        }
                    }
                }
                s.left = pair.count;
                s.start ||= {};
                for (const k of pair.axes) {
                    if (second) put(k, at(k) + pair.origin[k]);
                    else {
                        s.delta[k] = add(at(k), mul(self.last[k], pair.prev));
                        pair.origin[k] = sub(s.delta[k], mul(other.last[k], pair.prev));
                        put(k, pair.origin[k]);
                    }
                }
            } else {
                for (const k of pair.axes) {
                    if (!self.moves[k]) continue;
                    const input = self.moves[k];
                    self.last[k] =
                        input.type === 'number'
                            ? literal(input)
                            : usesCurrentSpeed(self, input)
                              ? read(slot(input, 'VARIABLE'))
                              : sub(at(k), s.start[k]);
                    if (!second) s.delta[k] = add(s.delta[k], self.last[k]);
                }
                if (!second) shift();
                s.left--;
            }
            if (s.left > 0) {
                if (second) shift();
                for (const k of pair.axes) s.start[k] = at(k);
                s.body = true;
                return script.getStatement('DO', script);
            }
            s.body = false;
            for (const k of pair.axes) {
                if (second) put(k, at(k) + mul(sub(other.last[k], self.last[k]), pair.rest));
                else {
                    put(k, sub(s.delta[k], mul(self.last[k], pair.rest)));
                    pair.origin[k] = sub(at(k), pair.origin[k]);
                }
            }
            if (pair.time < self.limit) return script;
            running.delete(script);
            return script.callReturn();
        };
        const contactStep = (sprite, script, conf, state) => {
            const { pair, self, other, second } = state.plan;
            const calc = (op, a, b) => frameCalc(sprite, script, op, a, b);
            const add = (a, b) => calc('PLUS', a, b);
            const sub = (a, b) => calc('MINUS', a, b);
            const mul = (a, b) => calc('MULTI', a, b);
            const read = (axis) => readPose(sprite, axis);
            const move = (axis, x) => sprite[setters[axis]](x);
            if (state.body) {
                for (const k of pair.axes) {
                    if (other.speed[k]) move(k, read(k) - other.speed[k]);
                }
                state.left -= 1;
            } else {
                const t = self.time || 0;
                const delta = Math.min(
                    8,
                    stateValue(conf),
                    Number.isFinite(self.limit) ? sub(self.limit, t) : 8,
                );
                const end = add(t, delta);
                state.next = end;
                state.left = Math.ceil(end) - Math.ceil(t);
                const gap = sub(other.time || 0, t);
                for (const k of pair.axes) {
                    state.delta[k] = self.speed[k] ? add(read(k), mul(self.speed[k], delta)) : read(k);
                    if (state.left <= 0) continue;
                    const bias = add(
                        mul(sub(self.speed[k], other.speed[k]), sub(Math.ceil(t), t)),
                        mul(other.speed[k], second ? sub(gap, 1) : gap),
                    );
                    move(k, read(k) + bias);
                }
            }
            if (state.left > 0) {
                state.body = true;
                return script.getStatement('DO', script);
            }
            state.body = false;
            for (const k of pair.axes) move(k, state.delta[k]);
            self.time = state.next;
            if (self.time < self.limit) return script;
            running.delete(script);
            return script.callReturn();
        };
        return (sprite, script, conf, fallback) => {
            let s = running.get(script);
            if (!s) {
                const block = script.block;
                if (!effects.has(block)) {
                    const node = block?.toJSON?.(false);
                    const effect = node && analyze(node, conf);
                    if (effect && sprite.isClone && conf.nativeBlock === 'repeat_basic') {
                        effect.lifetime = parse(sprite.parent.script.toJSON()).some(
                            (t) => cloneLifetime(t)?.id === node.id,
                        );
                    }
                    effects.set(block, effect);
                }
                const effect = effects.get(block);
                if (!effect) return fallback(sprite, script, conf, script.executor);
                const finite = conf.nativeBlock === 'repeat_basic';
                const count = finite ? script.getNumberValue('VALUE', script) : -1;
                if (finite && count < 0) throw new Error(globalThis.Lang?.Blocks?.FLOW_repeat_basic_errorMsg);
                const arm = effect.waitAxes && pendingSignals.get(script.executor);
                s = {
                    axes: arm ? effect.waitAxes : effect.axes,
                    arm,
                    controlMotion: effect.controlMotion,
                    remaining: Math.floor(count),
                    balance: 0,
                    delta: {},
                    lifetime: effect.lifetime,
                    plan: findPair(sprite, block, effect),
                    barrier: effect.barrier,
                    body: false,
                };
                running.set(script, s);
            }
            if (!s.body && s.plan && !stateValue(conf)) return script;
            if (s.plan?.pair.variable) return variableStep(sprite, script, conf, s);
            if (s.plan) return contactStep(sprite, script, conf, s);
            const calc = (op, a, b) => frameCalc(sprite, script, op, a, b);
            const apply = (amount) => {
                for (const axis of s.axes) {
                    const part = calc('MULTI', s.delta[axis], amount);
                    sprite[setters[axis]](calc('PLUS', readPose(sprite, axis), part));
                }
            };
            if (s.body) {
                s.restore?.();
                if (s.arm) s.arm.capture = null;
                s.body = false;
                s.balance = calc('MINUS', s.balance, 1);
                if (s.balance < 0 && s.axes.size) {
                    for (const axis of s.axes) {
                        s.delta[axis] = calc('MINUS', readPose(sprite, axis), s.delta[axis]);
                    }
                }
            } else {
                const dt = Math.min(8, stateValue(conf));
                if (!dt && s.remaining !== 0 && s.balance <= 0) return script;
                if (s.balance < 0 && s.axes.size) apply(-s.balance);
                s.balance = calc('PLUS', s.balance, dt);
            }
            if (s.barrier && s.balance > 0 && !stateValue(conf)) s.balance = 0;
            if (s.balance < 0 && s.axes.size) apply(s.balance);
            if (
                (s.leaving && s.balance >= 0) ||
                (s.remaining === 0 && (s.lifetime ? s.balance > 0 : s.balance >= 0)) ||
                (s.balance > 0 && !repeatConditionAllows(script, conf))
            ) {
                running.delete(script);
                return script.callReturn();
            }
            if (s.balance <= 0) return script;
            if (s.balance < 1) {
                for (const axis of s.axes) s.delta[axis] = readPose(sprite, axis);
                if (s.arm && s.axes.size)
                    s.arm.capture = () => {
                        for (const k of s.axes) s.delta[k] = readPose(sprite, k);
                    };
            }
            if (s.remaining > 0) s.remaining -= 1;
            s.body = true;
            if (s.controlMotion) {
                s.resume = script.getStatement('DO', script);
                beginControl(script, s);
                return s.resume;
            }
            // isLooped를 세우면 순정 실행기가 본문에서 돌아오기 전에 한 틱을 더 양보한다.
            return script.getStatement('DO', script);
        };
    }

    provider.attach({ live, connectSignals, installStored });
})();
