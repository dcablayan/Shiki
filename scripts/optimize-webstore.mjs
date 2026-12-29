import assert from "node:assert/strict";
import { mkdir, readFile, readdir, stat, writeFile } from "node:fs/promises";
import { join } from "node:path";
import vm from "node:vm";
import { transform } from "esbuild";

const [root, stage] = process.argv.slice(2);
if (!root || !stage) throw new Error("Usage: node optimize-webstore.mjs <root> <stage>");

const jsFiles = ["background.js", "provider-adapters.js", "i18n.js", "chatgpt-controls.js", "meet-skin.js", "content.js", "skin.js", "popup.js", "library.js", "shield.js"];
const htmlFiles = ["index.html", "popup.html"];
let sourceBytes = 0;
let optimizedBytes = 0;

async function recordWrite(path, source, output) {
  sourceBytes += Buffer.byteLength(source);
  optimizedBytes += Buffer.byteLength(output);
  await writeFile(path, output);
}

for (const file of jsFiles) {
  const source = await readFile(join(root, file), "utf8");
  const result = await transform(source, {
    charset: "utf8",
    format: "iife",
    legalComments: "none",
    minify: true,
    target: "chrome110"
  });
  await recordWrite(join(stage, file), source, result.code.trimEnd() + "\n");
}

for (const file of ["shield.css", "library.css"]) {
  const source = await readFile(join(root, file), "utf8");
  const result = await transform(source, { loader: "css", minify: true, target: "chrome110" });
  await recordWrite(join(stage, file), source, result.code);
}

async function minifyInlineStyles(html) {
  const pattern = /<style([^>]*)>([\s\S]*?)<\/style>/gi;
  let output = "";
  let offset = 0;
  for (let match = pattern.exec(html); match; match = pattern.exec(html)) {
    const css = await transform(match[2], { loader: "css", minify: true, target: "chrome110" });
    output += html.slice(offset, match.index);
    output += `<style${match[1]}>${css.code.trim()}</style>`;
    offset = match.index + match[0].length;
  }
  return (output + html.slice(offset))
    .replace(/^\s+/gm, "")
    .replace(/\n{2,}/g, "\n")
    .trim() + "\n";
}

for (const file of htmlFiles) {
  const source = await readFile(join(root, file), "utf8");
  await recordWrite(join(stage, file), source, await minifyInlineStyles(source));
}

const manifestSource = await readFile(join(root, "manifest.json"), "utf8");
const manifestOutput = JSON.stringify(JSON.parse(manifestSource)) + "\n";
await recordWrite(join(stage, "manifest.json"), manifestSource, manifestOutput);

const localesRoot = join(root, "_locales");
for (const locale of await readdir(localesRoot)) {
  const sourcePath = join(localesRoot, locale, "messages.json");
  if (!(await stat(sourcePath)).isFile()) continue;
  const destination = join(stage, "_locales", locale);
  await mkdir(destination, { recursive: true });
  const source = await readFile(sourcePath, "utf8");
  const output = JSON.stringify(JSON.parse(source)) + "\n";
  await recordWrite(join(destination, "messages.json"), source, output);
}

function loadAdapters(source, path) {
  const context = vm.createContext({});
  vm.runInContext(source, context, { filename: path });
  return context.ShikiProviderAdapters;
}

const sourceAdapterPath = join(root, "provider-adapters.js");
const stageAdapterPath = join(stage, "provider-adapters.js");
const sourceAdapters = loadAdapters(await readFile(sourceAdapterPath, "utf8"), sourceAdapterPath);
const stageAdapters = loadAdapters(await readFile(stageAdapterPath, "utf8"), stageAdapterPath);
assert.deepEqual(
  JSON.parse(JSON.stringify(stageAdapters.PROVIDERS)),
  JSON.parse(JSON.stringify(sourceAdapters.PROVIDERS)),
  "optimized provider catalog changed"
);

const adapterChecks = [
  ["chatGPTBadge", ["6.3 Pro · XHigh"]],
  ["chatGPTEffort", ["Extra High"]],
  ["liveOnlyModel", ["ChatGPT", "GPT Ada"]],
  ["providerForHost", ["www.kimi.com"]],
  ["recognizeModels", ["ChatGPT", ["GPT-5.5", "GPT-5.6 Sol"]]],
  ["recognizeModels", ["Qwen", ["Qwen3.6 Max Preview"]]],
  ["recognizeEfforts", ["Kimi", ["Standard", "High"]]],
  ["modelOptionScore", ["Gemini 3.1 Pro", "3.1 Pro Advanced math and code"]],
  ["inferPlan", ["ChatGPT", { modelSelector: true, efforts: ["Extra High"], texts: [] }]]
];
for (const [method, args] of adapterChecks) {
  assert.deepEqual(
    JSON.parse(JSON.stringify(stageAdapters[method](...args))),
    JSON.parse(JSON.stringify(sourceAdapters[method](...args))),
    `optimized ${method} behavior changed`
  );
}

const saved = sourceBytes - optimizedBytes;
const percent = sourceBytes ? ((saved / sourceBytes) * 100).toFixed(1) : "0.0";
console.log(`Optimized runtime payload: ${sourceBytes} -> ${optimizedBytes} bytes (${percent}% smaller)`);
