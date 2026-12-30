'use strict';

// 일반 모드에서만 실행 중인 스크립트와 신호를 연결한다.
(() => {
    const provider = globalThis[Symbol.for('entryroot.flow-repeat/1')];
    if (!provider) return;
    const { pairKey, signalTime, liveSignalPlan } = provider.analysis;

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
        code.raiseEvent = function (event, entity, value) {
            const result = Reflect.apply(raise, this, arguments);
            if (
                !result?.length ||
                event === 'funcDef' ||
                !conf ||
                !entity?.parent ||
                !Entry.variableContainer?.messages_?.length
            )
                return result;
            if (event === 'when_message_cast') synchronize?.(value, entity, result);
            if (!plan) {
                const vc = Entry.variableContainer;
                const active =
                    conf.scaleKind === 'list'
                        ? vc.getList?.(conf.scaleEntryId)
                        : vc.getVariable?.(conf.scaleEntryId);
                if (!active) return result;
                plan = liveSignalPlan(Entry, choices, conf);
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
        Object.defineProperty(code.raiseEvent, '__entryRootSignalSource', { value: raise });
    }

    provider.attach({ pendingSignals, connectSignals, installStored });
})();
