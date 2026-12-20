import { makeBook } from './boundaries.mjs';
import { upgrade } from './upgrade.mjs';

export function prepare(objects, variables, packets) {
    const people = [],
        byOwner = new Map();
    for (const v of variables) {
        if (!v.object || !String(v.array?.[0]?.data).startsWith('entryroot.collider-pieces/')) continue;
        if (!byOwner.has(v.object)) byOwner.set(v.object, []);
        byOwner.get(v.object).push(v);
    }
    for (const o of objects) {
        const shapes = byOwner.get(o.id) ?? [];
        if (shapes.length > 1) throw Error('MULTIPLE_OUTLINES ' + o.id);
        if (shapes.length)
            people.push({
                id: o.id,
                pictures: o.sprite?.pictures ?? o.pictures,
                scene: o.scene,
                cells: shapes[0].array.map((c) => c.data),
            });
    }
    const choices = new Set();
    for (const v of variables) {
        if (v.object) continue;
        for (const c of v.array ?? []) {
            if (String(c.data).startsWith('entryroot.collider-pieces/')) choices.add(c.data);
        }
    }
    for (const match of choices) people.push({ id: '*', match, cells: [match], pictures: ['*'] });
    return { tables: makeBook(people, packets) };
}
// 엔트리는 불러올 때 data로 origin을 다시 만든다. 이전 실행의 행을 함께 저장하지 않는다.
const table = (record, data) => ({
    ...record,
    data,
    origin: [],
    fields: Array.from({ length: data[0].length }, (_, i) => String(i + 1)),
    chart: [],
});
export function adapter(plan) {
    const ids = new Map(plan.sharedState.map((item) => [item.entryId, item.id]));
    const lookup = plan.sharedState.find((x) => x.id === 'lookup').entryId;
    function transform(p) {
        if (!p.tables?.some((t) => t.id === lookup)) return { artifact: p, changed: false };
        const baked = prepare(p.objects, p.variables);
        if (Object.keys(baked.tables).some((key) => !p.tables.some((t) => ids.get(t.id) === key)))
            throw Error('MISSING_GEOMETRY');
        const tables = p.tables.map((t) =>
            baked.tables[ids.get(t.id)] ? table(t, baked.tables[ids.get(t.id)]) : t,
        );
        return { artifact: { ...p, tables }, changed: true };
    }
    function run(entry, packets) {
        if (!entry.DataTable?.tables?.some((t) => (t.id ?? t.id_) === lookup)) return;
        const lists = entry.variableContainer.lists_;
        const baked = prepare(
            entry.container.getAllObjects(),
            lists.map((v) => ({ object: v.object_ ?? v.object, array: v.getArray() })),
            packets,
        );
        for (const [k, data] of Object.entries(baked.tables)) {
            const source = entry.DataTable.getSource(plan.sharedState.find((item) => item.id === k).entryId);
            source.setArray(table({ name: source.name ?? source.name_ ?? k }, data));
        }
    }
    function reinstall(p, context) {
        const installed = context.plans.find(
            (q) => q.packageId === plan.package.id && q.functions.some((f) => f.id === plan.functions[0].id),
        );
        return installed
            ? upgrade(p, {
                  packageId: plan.package.id,
                  functions: plan.functions,
                  sharedState: plan.sharedState,
              })
            : { artifact: p, changed: false };
    }
    return { run, transform, reinstall };
}
