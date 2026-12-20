import { build } from 'esbuild';
import { fileURLToPath } from 'node:url';
import { createDocument } from './package.mjs';
import { uiResource } from './interface.mjs';
import { initial } from './kernel.mjs';
import { rayMemo } from './ray.mjs';
import { admitErpBlockData } from './admit.mjs';
import {
    definePluginBundle,
    requireFoundation,
    BLOCK_DATA_FOUNDATION_ID,
    defineBlockDataResource,
    EDITOR_SURFACE_FOUNDATION_ID,
    defineNativePainterResource,
    serializePackage,
} from '../../src/sdk/editor-surface.mjs';
import { AUTHORED_DATA_FOUNDATION_ID, defineAuthoredDataResource } from '../../src/sdk/authored-data.mjs';

export async function buildPhysics() {
    const document = createDocument();
    const { id, version, name } = document.package;
    const bundle = definePluginBundle({ id, version, name });
    requireFoundation(bundle, BLOCK_DATA_FOUNDATION_ID, '1');
    requireFoundation(bundle, AUTHORED_DATA_FOUNDATION_ID, '1');
    defineBlockDataResource(bundle, document);
    defineAuthoredDataResource(bundle, uiResource(AUTHORED_DATA_FOUNDATION_ID));
    requireFoundation(bundle, EDITOR_SURFACE_FOUNDATION_ID, '1');
    const painter = uiResource(EDITOR_SURFACE_FOUNDATION_ID);
    defineNativePainterResource(bundle, { contributions: painter.contributions, ...painter.ui });
    const data = serializePackage(bundle);
    const { plan } = await admitErpBlockData(JSON.parse(data));
    // 화면 쪽 코드도 컴파일러의 필드 순서와 엔트리의 1부터 시작하는 리스트 인덱스를 사용한다.
    const fields = Object.keys(initial);
    const bodyFields = {
        length: fields.length,
        slot: fields.indexOf('slot') + 1,
        ticket: fields.indexOf('ticket') + 1,
        before: fields.indexOf('before') + 1,
    };
    if (!bodyFields.slot || !bodyFields.ticket || !bodyFields.before) throw Error('MISSING_RAY_FIELDS');
    const metadata = {
        package: { id },
        bodyFields,
        rayMemo,
        functions: plan.functions.map(({ id, type, sourceId, binding, inputs, visibility, template }) => ({
            id,
            type,
            sourceId,
            binding,
            inputs: inputs.map((x) => x.id),
            visibility,
            template,
        })),
        sharedState: plan.sharedState.map(({ entryId, id, name, kind, initial, columns }) => ({
            entryId,
            id,
            name,
            kind,
            initial,
            columns,
        })),
    };
    const output = await build({
        absWorkingDir: fileURLToPath(new URL('../../', import.meta.url)),
        entryPoints: ['plugins/physics/browser.mjs'],
        format: 'iife',
        bundle: true,
        write: false,
        charset: 'utf8',
        define: { __DISPLACEMENT_PLAN__: JSON.stringify(metadata) },
    });
    return { data, script: output.outputFiles[0].contents };
}
