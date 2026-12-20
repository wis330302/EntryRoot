import { readFileSync } from 'node:fs';
import { literal } from '../../src/sdk/builder.mjs';
const spec = JSON.parse(readFileSync(new URL('./interface.json', import.meta.url), 'utf8'));
export const { categories, summary } = spec;
export const api = new Map(spec.functions.map((item) => [item.id, item]));
export const uiResource = (foundation) => spec.resources[foundation];
export function signature(id, template, visibility, binding = 'object') {
    const parts = [],
        inputs = [];
    for (const piece of template.split(/(\{[^}]+\})/).filter(Boolean)) {
        if (!piece.startsWith('{')) {
            parts.push({ text: piece });
            continue;
        }
        const key = piece.slice(1, -1);
        inputs.push({ id: key, kind: 'string', default: literal('0') });
        parts.push({ input: key });
    }
    return { id, binding, visibility, inputs, template: parts };
}
