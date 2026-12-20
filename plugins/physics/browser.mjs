import { rayReads } from './ray-reads.mjs';
import { playReads } from './play-reads.mjs';
import { adapter } from './project.mjs';
import { contours } from './boundaries.mjs';
import { needsUpgrade } from './upgrade.mjs';

const plan = __DISPLACEMENT_PLAN__;
const collider = plan.functions.find((f) => f.sourceId === 'add-collider');
const fields = collider.template.filter((t) => t.input).map((t) => t.input);
globalThis[Symbol.for('entryroot.binding-default/' + plan.package.id)] = (rule) => {
    if (
        rule.collection !== 'collider-paths' ||
        rule.input !== 'shape-data' ||
        collider.id !== 'ers0' + rule.boundPrefix + rule.boundSuffix
    )
        return;
    return { offset: fields.indexOf('shape') - fields.indexOf(rule.input), from: '사각', to: '커스텀' };
};
const { transform, reinstall, run } = adapter(plan);
const compiler = globalThis[Symbol.for('entryroot.artifact-compiler/1')];
const needsReinstall = (entry, context) =>
    context.plans.some((p) => p.functions.some((f) => f.id === plan.functions[0].id)) &&
    (needsUpgrade(entry.variableContainer.lists_ ?? []) ||
        needsUpgrade(Object.values(entry.variableContainer.functions_ ?? {})));
function attach() {
    const entry = globalThis.Entry;
    const engine = entry?.Engine?.prototype ?? entry?.engine;
    if (typeof engine?.toggleRun !== 'function') return false;
    const reads = rayReads(plan, entry);
    if (!compiler?.register(reads)) return false;
    let stopReads;
    if (
        !compiler.register({
            id: 'entryroot.displacement/v1',
            immutable: true,
            // 첫 실행 전에는 순정 테이블이 비어 있으므로 복구본도 저장 때의 그림을 반영한다.
            backup(source) {
                return transform(source).artifact;
            },
            transform,
            needsReinstall,
            reinstall(source, context) {
                try {
                    return reinstall(source, context);
                } catch (error) {
                    console.error('EntryRoot 물리 이전 중단', error);
                    return {
                        artifact: source,
                        changed: false,
                        detail: {
                            status: 'BLOCKED',
                            notice: '물리 블록 또는 그림을 모두 옮길 수 없어 원래 작품을 유지했습니다.',
                        },
                    };
                }
            },
        })
    )
        return false;
    const packets = new Map();
    const outline = (row) => packets.get(row);
    // 정지 화면도 저장과 같은 그림 번호 및 복사본의 그림 순서로 윤곽을 고른다.
    outline.forPicture = (object, literal) => {
        const pictures = object.pictures ?? object.sprite?.pictures ?? [];
        const index = pictures.findIndex(
            (p) => (p.id ?? p) === (object.entity?.picture?.id ?? object.selectedPictureId),
        );
        if (index < 0) return;
        const selected = String(literal).startsWith('entryroot.collider-pieces/');
        let cells;
        for (const list of entry.variableContainer?.lists_ ?? []) {
            const owner = list.object_ ?? list.object;
            if (owner && owner !== object.id) continue;
            if (!owner && !selected) continue;
            const values = list.getArray?.();
            if (!owner) {
                if (values?.some((v) => v.data === literal)) return literal;
            } else if (String(values?.[0]?.data).startsWith('entryroot.collider-pieces/')) {
                cells = values.map((v) => v.data);
            }
        }
        if (cells) return contours({ cells, pictures })[index];
    };
    globalThis[Symbol.for('entryroot.displacement.outline/1')] = outline;
    // Entry.init은 먼저 등록한 이벤트를 지우고 run 신호는 첫 update 뒤에 보낼 수 있다.
    function hook(target) {
        const toggle = target.toggleRun;
        target.toggleRun = function (...args) {
            if (this === entry.engine && this.state === 'stop') {
                packets.clear();
                stopReads?.();
                run(entry, packets);
                stopReads = playReads(entry, plan, reads);
            }
            return Reflect.apply(toggle, this, args);
        };
    }
    // 이미 엔진 인스턴스에서 원본을 캡처한 경우에도 첫 실행을 놓치지 않는다.
    if (entry.engine && entry.engine !== engine && Object.hasOwn(entry.engine, 'toggleRun'))
        hook(entry.engine);
    hook(engine);
    return true;
}
if (!attach()) {
    let attempts = 300;
    const timer = setInterval(() => {
        if (attach() || !--attempts) clearInterval(timer);
    }, 200);
}
