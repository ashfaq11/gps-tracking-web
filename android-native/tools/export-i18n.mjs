// Copies the web dashboard's translations (src/app/core/i18n.ts) into the
// native app as JSON, one file per language, so both apps say the same
// thing in the same seven languages and a translation is fixed once.
//
//   node android-native/tools/export-i18n.mjs     (from the repo root)
//
// Uses the repo's own TypeScript (npm ci) to read the .ts file; the output
// is committed, so building the Android app never needs Node.
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import vm from 'node:vm';

const require = createRequire(import.meta.url);
const ts = require('typescript');
const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..', '..');
// Each language lives in its own i18n-xx.ts (the web app loads only the one
// picked); i18n.ts gathers them into DICTS.
function load(file, localRequire) {
  const source = fs.readFileSync(path.join(root, 'src/app/core', file), 'utf8');
  const js = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
  }).outputText;
  const sandbox = { exports: {}, module: { exports: {} }, require: localRequire };
  sandbox.module.exports = sandbox.exports;
  vm.runInNewContext(js, sandbox);
  return sandbox.module.exports;
}
const local = (id) => (id.startsWith('./i18n-') ? load(`${id.slice(2)}.ts`, require) : require(id));
const dicts = load('i18n.ts', local).DICTS;
if (!dicts) throw new Error('DICTS not exported from i18n.ts');

const out = path.join(root, 'android-native/app/src/main/assets/i18n');
fs.mkdirSync(out, { recursive: true });
for (const [lang, dict] of Object.entries(dicts)) {
  const sorted = Object.fromEntries(Object.entries(dict).sort(([a], [b]) => a.localeCompare(b)));
  fs.writeFileSync(path.join(out, `${lang}.json`), JSON.stringify(sorted, null, 1) + '\n');
  console.log(`${lang}: ${Object.keys(dict).length} strings`);
}
