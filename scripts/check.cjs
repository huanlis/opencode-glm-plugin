// Static checks for the OpenCode 2.6.3 Psychoscript GUI plugin, then the smoke test.
const assert = require("assert")
const fs = require("fs")
const path = require("path")
const { spawnSync } = require("child_process")

const root = path.join(__dirname, "..")
const gui = path.join(root, "gui")
const pkg = JSON.parse(fs.readFileSync(path.join(root, "package.json"), "utf8"))
const manifestText = fs.readFileSync(path.join(gui, "plugin.toml"), "utf8")
const manifest = parseToml(manifestText)

assert.strictEqual(pkg.exports["./gui-experimental"], "./gui/plugin.toml", "exports points at gui/plugin.toml")
assert(pkg.files.includes("gui"), "files ships the gui folder")
assert(!("dependencies" in pkg) || Object.keys(pkg.dependencies || {}).length === 0, "no runtime dependencies")

assert(/^[a-z][a-z0-9-]{0,63}$/.test(manifest.id), "manifest id syntax")
assert.strictEqual(manifest.id, pkg.name, "manifest id matches package name")
assert.strictEqual(manifest.name, pkg.name, "manifest display name matches package name")
assert.strictEqual(manifest.version, pkg.version, "manifest version matches package version")
assert(/^\d+\.\d+$/.test(manifest.contract), "manifest contract syntax")
assert(/^\d+\.\d+\.\d+([-+][0-9A-Za-z.-]+)?$/.test(manifest.version), "manifest version syntax")
assert.strictEqual(manifest.entry, "init.js", "manifest entry")
assert.strictEqual(manifest.app, "app.js", "manifest app")
assert(fs.existsSync(path.join(gui, manifest.entry)), "entry file exists")
assert(fs.existsSync(path.join(gui, manifest.app)), "app file exists")
assert(Array.isArray(manifest.capabilities), "capabilities list")
assert(manifest.capabilities.includes("network"), "network capability")
assert(manifest.capabilities.includes("process"), "process capability")
assert(manifest.stores.some((store) => store.name === "guiSettings"), "persistent store declared")
assert(manifest.settings_search.length > 0, "settings search entries")

const settingsVersion = require(path.join(gui, "settings.js")).PLUGIN_VERSION
assert.strictEqual(settingsVersion, pkg.version, "settings page version matches package version")

const localeFiles = fs.readdirSync(path.join(gui, "locales")).filter((name) => name.endsWith(".json"))
assert(localeFiles.includes("en.json") && localeFiles.includes("zh.json") && localeFiles.includes("zht.json"), "locales present")
let baseKeys
for (const file of localeFiles) {
  const data = JSON.parse(fs.readFileSync(path.join(gui, "locales", file), "utf8"))
  assert(data && typeof data === "object" && !Array.isArray(data), file + " is a flat object")
  const keys = Object.keys(data).sort()
  if (!baseKeys) baseKeys = keys
  else assert.deepStrictEqual(keys, baseKeys, file + " has the same keys as en.json")
}

for (const file of fs.readdirSync(gui).filter((name) => name.endsWith(".js"))) {
  const result = spawnSync(process.execPath, ["--check", path.join(gui, file)], { encoding: "utf8" })
  assert.strictEqual(result.status, 0, "syntax check failed for " + file + "\n" + result.stderr)
}

const smoke = spawnSync(process.execPath, [path.join(__dirname, "smoke.cjs")], { encoding: "utf8" })
assert.strictEqual(smoke.status, 0, "smoke test failed\n" + smoke.stdout + smoke.stderr)
console.log("CHECK OK")

// A small TOML subset parser: top-level key = value lines and [[array]] tables.
function parseToml(text) {
  const result = {}
  let current = result
  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.replace(/#.*$/, "").trim()
    if (!line) continue
    if (line.startsWith("[[") && line.endsWith("]]")) {
      const name = line.slice(2, -2).trim()
      if (!Array.isArray(result[name])) result[name] = []
      const table = {}
      result[name].push(table)
      current = table
      continue
    }
    const eq = line.indexOf("=")
    if (eq < 0) throw new Error("unsupported TOML line: " + rawLine)
    const key = line.slice(0, eq).trim()
    const rawValue = line.slice(eq + 1).trim()
    current[key] = parseValue(rawValue)
  }
  return result
}

function parseValue(raw) {
  if (raw.startsWith('"') && raw.endsWith('"')) return JSON.parse(raw)
  if (raw.startsWith("[") && raw.endsWith("]")) {
    const inner = raw.slice(1, -1).trim()
    if (!inner) return []
    return inner.split(",").map((part) => parseValue(part.trim()))
  }
  if (raw === "true") return true
  if (raw === "false") return false
  if (/^-?\d+(\.\d+)?$/.test(raw)) return Number(raw)
  throw new Error("unsupported TOML value: " + raw)
}
