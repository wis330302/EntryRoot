import { readFile, writeFile } from 'node:fs/promises';
import { parseArgs } from 'node:util';
import { parseStrictJson, validateCodePackage } from '../src/foundation/admission.mjs';

const fields = ['input', 'output', 'id', 'name', 'version'];
const { values } = parseArgs({
    options: {
        ...Object.fromEntries([...fields, 'capabilities'].map((key) => [key, { type: 'string' }])),
        page: { type: 'boolean', default: false },
    },
});
if (
    fields.some((key) => !values[key]) ||
    !/\.erp$/i.test(values.output) ||
    (values.page && values.capabilities !== undefined)
) {
    throw new Error(
        '사용법  npm run plugin:pack -- --input tool.js --output tool.erp --id org.example.tool --name 도구 --version 1.0.0 [--capabilities editor.tab,project.summary | --page]',
    );
}
const { input, output, id, name, version } = values;
const code = new TextDecoder('utf-8', { fatal: true }).decode(await readFile(input));
const data = {
    format: 'entryroot.code-plugin',
    formatVersion: values.page ? '1' : '2',
    package: { id, name, version },
    ...(values.page ? {} : { capabilities: values.capabilities?.split(',').map((id) => id.trim()) ?? [] }),
    code,
};
const bytes = Buffer.from(JSON.stringify(data, null, 2) + '\n');
validateCodePackage(parseStrictJson(bytes).value);
await writeFile(output, bytes, { flag: 'wx' });
console.log(JSON.stringify({ output, id, version, bytes: bytes.length }));
