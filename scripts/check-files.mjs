import { parse } from 'acorn';
import path from 'node:path';

const js = (name) => /\.(?:js|mjs)$/.test(name);

export function checkFiles(files, manifest, standard, development = []) {
    const worker = manifest.background.service_worker;
    // 같은 진입 경로를 재사용하면 업데이트 후에도 이전 파일 목록이 실행될 수 있다.
    if (worker !== `foundation/worker-${manifest.version}.mjs` || manifest.background.type !== 'module') {
        throw Error('WORKER_VERSION');
    }
    const modules = new Set([worker]);
    const content = [...manifest.content_scripts.flatMap(group => group.js), ...standard.main, ...standard.isolated];
    if (new Set(content).size !== content.length) throw Error('DUPLICATE_PAGE_SCRIPT');
    const pending = new Set([
        worker,
        ...Object.values(manifest.icons || {}),
        manifest.action.default_popup,
        'official/page-scripts.mjs',
        ...content,
        ...manifest.content_scripts.flatMap((group) => group.css || []),
        ...manifest.web_accessible_resources.flatMap((group) => group.resources),
        ...manifest.sandbox.pages,
    ]);
    for (const name of pending) {
        if (!files.has(name)) throw Error('MISSING_RESOURCE: ' + name);
        const load = (file, asModule = false) => {
            if (file.startsWith('/') || /[:\\]/.test(file)) throw Error('INVALID_SOURCE: ' + file);
            const next = path.posix.join(path.posix.dirname(name), file);
            if (next.startsWith('../')) throw Error('INVALID_SOURCE: ' + file);
            if (asModule) modules.add(next);
            pending.add(next);
        };
        const body = files.get(name).toString('utf8');
        if (name.endsWith('.html')) {
            for (const [tag, src] of body.matchAll(/<script\b[^>]*\bsrc=["']([^"']+)["'][^>]*>/gi)) {
                load(src, /\btype=["']module["']/i.test(tag));
            }
        } else if (js(name)) {
            const sourceType = name.endsWith('.mjs') || modules.has(name) ? 'module' : 'script';
            const program = parse(body, { sourceType, ecmaVersion: 'latest' });
            for (const item of program.body) if (item.source?.value) load(item.source.value, true);
        }
    }
    const excluded = new Set(development);
    for (const name of excluded) {
        if (!files.has(name) || pending.has(name)) throw Error('SOURCE_CLASSIFICATION: ' + name);
    }
    for (const name of files.keys()) {
        if (js(name) && !pending.has(name) && !excluded.has(name)) throw Error('UNREFERENCED_SCRIPT: ' + name);
    }
    return [...pending].filter(js);
}
