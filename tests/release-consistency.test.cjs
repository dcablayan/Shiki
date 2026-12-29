const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const test = require("node:test");

const root = path.resolve(__dirname, "..");
const read = (file) => fs.readFileSync(path.join(root, file), "utf8");
const manifest = JSON.parse(read("manifest.json"));
const pkg = JSON.parse(read("package.json"));
const lock = JSON.parse(read("package-lock.json"));

function loadAdapters() {
  const context = vm.createContext({});
  vm.runInContext(read("provider-adapters.js"), context, { filename: "provider-adapters.js" });
  return context.ShikiProviderAdapters;
}

const adapters = loadAdapters();
const providerEntries = Object.entries(adapters.PROVIDERS).filter(([name]) => name !== "AI");
const adapterHosts = providerEntries.flatMap(([, config]) => Array.from(config.hosts)).sort();
const permissionHosts = manifest.host_permissions.map((pattern) => new URL(pattern.replace("*", "")).hostname).sort();

test("all manifest host lists are identical", () => {
  const contentMatches = manifest.content_scripts[0].matches.slice().sort();
  const resourceMatches = manifest.web_accessible_resources[0].matches.slice().sort();
  assert.deepEqual(contentMatches, manifest.host_permissions.slice().sort());
  assert.deepEqual(resourceMatches, manifest.host_permissions.slice().sort());
});

test("current release metadata is internally consistent", () => {
  const readme = read("README.md");
  assert.match(manifest.version, /^\d+\.\d+\.\d+$/);
  assert.equal(pkg.version, manifest.version);
  assert.equal(lock.version, manifest.version);
  assert.equal(lock.packages[""].version, manifest.version);
  const archive = `dist/shiki-chrome-webstore-v${manifest.version}.zip`;
  assert.ok(readme.includes(`Upload%20candidate-v${manifest.version}`));
  assert.ok(readme.includes(`## What's New In ${manifest.version}`));
  for (const file of ["README.md", "docs/chrome-webstore-listing.md", "docs/chrome-webstore-prep.md"]) {
    assert.ok(read(file).includes(archive), `${file} must point to the current package`);
  }
  assert.doesNotMatch(readme, /## What's New In 1\.[0-6]/);
  const listing = read("docs/chrome-webstore-listing.md");
  assert.equal(listing.match(/Candidate version:\s*(\d+\.\d+\.\d+)/)?.[1], manifest.version);
  const prep = read("docs/chrome-webstore-prep.md");
  assert.equal(prep.match(/Next candidate: `(\d+\.\d+\.\d+)`/)?.[1], manifest.version);
});

test("manifest hosts exactly match provider adapters", () => {
  assert.deepEqual(permissionHosts, adapterHosts);
  assert.equal(providerEntries.length, 14);
  const bridge = read("content.js");
  adapterHosts.forEach((host) => assert.match(bridge, new RegExp(`"${host.replace(/\./g, "\\.")}"\\s*:`)));
});

test("popup exposes every provider and no stale provider", () => {
  const popup = read("popup.js");
  assert.match(popup, /Object\.keys\(PROVIDER_TIERS\)\.forEach/);
  assert.match(popup, /button\.dataset\.provider = provider/);
});

test("shared adapter loads before provider consumers", () => {
  assert.deepEqual(manifest.content_scripts[0].js, ["provider-adapters.js", "chatgpt-controls.js", "meet-skin.js", "content.js"]);
  assert.ok(read("index.html").indexOf('src="provider-adapters.js') < read("index.html").indexOf('src="skin.js'));
  assert.ok(read("index.html").indexOf('src="i18n.js') < read("index.html").indexOf('src="skin.js'));
  assert.ok(read("popup.html").indexOf('src="provider-adapters.js') < read("popup.html").indexOf('src="popup.js'));
  assert.ok(read("popup.html").indexOf('src="i18n.js') < read("popup.html").indexOf('src="popup.js'));
});

test("the reading workspace loads in dependency order and browser checks rebuild the package", () => {
  const workspace = read("index.html");
  const scripts = ["i18n.js", "library.js", "skin.js"].map(name => workspace.indexOf('src="' + name));
  assert.ok(scripts[0] >= 0 && scripts[0] < scripts[1] && scripts[1] < scripts[2]);
  assert.ok(workspace.includes('href="library.css"'));
  for (const resource of ["library.js", "library.css"]) {
    assert.ok(manifest.web_accessible_resources.some(rule => rule.resources.includes(resource)));
  }
  assert.match(pkg.scripts["test:browser"], /^npm run package\s*&&\s*node tests\/library-browser\.cjs$/);
});

test("public disclosures mention every supported host", () => {
  const publicCopy = [read("README.md"), read("PRIVACY.md"), read("docs/chrome-webstore-listing.md")].join("\n");
  adapterHosts.forEach((host) => assert.match(publicCopy, new RegExp(host.replace(/\./g, "\\."))));
});

test("next-batch branding states fourteen AI chats", () => {
  assert.match(read("scripts/generate-store-assets.mjs"), /14 AI chats\. One/);
});

test("all native locales contain the same complete message catalog", () => {
  assert.equal(manifest.default_locale, "en");
  const locales = ["en", "es", "fr", "de", "pt_BR", "ja", "ko", "zh_CN", "zh_TW"];
  const english = JSON.parse(read("_locales/en/messages.json"));
  locales.forEach((locale) => {
    const messages = JSON.parse(read(`_locales/${locale}/messages.json`));
    assert.deepEqual(Object.keys(messages).sort(), Object.keys(english).sort(), `${locale} message keys`);
    Object.entries(messages).forEach(([key, entry]) => {
      assert.ok(entry.message);
      const slots = value => (value.match(/\$\d+/g) || []).sort();
      assert.deepEqual(slots(entry.message), slots(english[key].message), locale + " " + key);
    });
  });
  assert.equal(manifest.name, "__MSG_extensionName__");
  assert.equal(manifest.description, "__MSG_extensionDescription__");

  const referenced = new Set();
  [read("popup.html"), read("index.html")].forEach((html) => {
    for (const match of html.matchAll(/data-i18n(?:-[a-z-]+)?="([^"]+)"/g)) referenced.add(match[1]);
  });
  [read("popup.js"), read("skin.js"), read("library.js")].forEach((source) => {
    for (const match of source.matchAll(/\bt\("([^"]+)"/g)) referenced.add(match[1]);
  });
  referenced.forEach((key) => assert.ok(english[key], `missing locale message ${key}`));
});

test("package includes native localization runtime and catalogs", () => {
  const script = read("scripts/package-webstore.sh");
  assert.match(script, /_locales/);
  assert.match(read("scripts/optimize-webstore.mjs"), /i18n\.js/);
});

test("capability snapshots are cleared on update and versioned in page state", () => {
  assert.match(read("background.js"), /reason === "update"/);
  assert.match(read("background.js"), /remove\("shikiDetectedCapabilities"\)/);
  assert.match(read("content.js"), /schemaVersion:\s*CAPABILITY_SCHEMA_VERSION/);
  assert.match(read("content.js"), /extensionVersion:\s*EXTENSION_VERSION/);
  assert.match(read("skin.js"), /sanitizeCapabilitySnapshot/);
  assert.match(read("popup.js"), /sanitizeCapabilitySnapshot/);
});
