'use strict';

import './project-structure.js';
import './project-format.js';

const structure = globalThis[Symbol.for('entryroot.project-structure/1')];
const storage = globalThis[Symbol.for('entryroot.project-format/1')];

export function partitionEntryProject(source) {
    const input = source?.project?.objects ? source.project : source;
    const { project, summary } = storage.restore(input);
    const result = structure.partition(project === input ? structuredClone(input) : project);
    if (summary) result.map.storage = summary;
    return result;
}

export function upgradeEntryProject(source) {
    return storage.upgrade(source);
}

export function restoreEntryProject(source) {
    return storage.restore(source).project;
}

export async function bindOriginMap(map, file) {
    const digest = await crypto.subtle.digest('SHA-256', await file.arrayBuffer());
    const sha256 = [...new Uint8Array(digest)].map((n) => n.toString(16).padStart(2, '0')).join('');
    return { ...map, source: { sha256, bytes: file.size } };
}

export async function originReport(project, file) {
    return bindOriginMap(partitionEntryProject(project).map, file);
}

export async function reviewEntryFile(project, file) {
    const { map, review: code } = partitionEntryProject(project);
    const report = await bindOriginMap(map, file);
    const review = {
        entryRootReview: {
            schema: 'entryroot.review/1',
            executable: false,
            source: report.source,
            summary: report.summary,
            unresolved: report.unresolved,
        },
    };
    for (const key of ['objects', 'scenes', 'functions', 'variables', 'messages', 'tables', 'speed']) {
        if (Object.hasOwn(code, key)) review[key] = code[key];
    }
    return { report, review };
}
