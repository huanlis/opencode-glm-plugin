# opencode-glm-plugin

[简体中文](https://github.com/huanlis/opencode-glm-plugin/blob/main/README.md) | **English**

npm: <https://www.npmjs.com/package/opencode-glm-plugin> · License: MIT

Source and issues: <https://github.com/huanlis/opencode-glm-plugin>

A quota panel for the GLM Coding Plan (Zhipu AI), as an OpenCode Desktop plugin.

It adds a **GLM Quota** tab to the right sidebar of the desktop GUI. Tabs at the top switch between **Overview / Personal plan / Team plan**: the overview shows each plan's progress and usage trend as donut and line charts, and every plan gets its own page with limit progress bars, reset countdowns, and its own usage for today and the last 7 / 30 days (tokens, cache hit rate, breakdown by model). Usage trends are smooth curves: hover a chart for the exact token count at that point. It also adds a sidebar + menu launcher and a titlebar usage pill (hover for each plan's percentage, click to open the panel).

![GLM quota panel: overview, personal plan, team plan](https://raw.githubusercontent.com/huanlis/opencode-glm-plugin/main/assets/panel-tabs.en.png)

## Install

```sh
opencode plugin add opencode-glm-plugin@latest
```

Or add `"opencode-glm-plugin@latest"` to `plugins` in the global `~/.config/opencode/opencode.json`.

Once installed, open the desktop app and go to **Settings → GLM Quota**: fill in the organization ID, project ID and plan type and press Save — they take effect immediately, with **no need to edit `opencode.json` by hand**. "Save & verify" fetches quotas with the current config so you can confirm it works, and a link next to the organization ID opens the console's organization page. These settings live in the plugin's database and persist across windows and restarts.

![Configure organization ID, project ID and plan type on Settings → GLM Quota](https://raw.githubusercontent.com/huanlis/opencode-glm-plugin/main/assets/settings-page.png)

`@latest` makes OpenCode check for updates on startup (once every 24 hours); a bare package name stays on the installed version.

After installing, the plugin shows up under **Settings → Extensions → Plugins**. Open the panel from the sidebar **+ menu → GLM Quota**, or by clicking the titlebar pill.

> If you previously loaded it from a local directory (`file://…/opencode-glm-plugin`), remove that entry from `plugins` before adding the npm package, so the same plugin is not loaded twice.

The API key is read automatically from OpenCode's stored credentials (`zhipuai-coding-plan` in `~/.local/share/opencode/auth.json`); it can also come from the `GLM_API_KEY` environment variable or the advanced options below.

## Advanced options (optional)

For everyday use, configure everything in **Settings → GLM Quota**; no config file edit is needed. The `opencode.json` options below are only for overriding the API key / base URL, pinning several teams with `plans`, or automated deployments:

```json
{
  "plugins": [
    {
      "package": "opencode-glm-plugin@latest",
      "options": {
        "apiKey": "optional, overrides auth.json",
        "baseUrl": "optional, defaults to https://open.bigmodel.cn; https://api.z.ai for the international edition",
        "organization": "org-xxx, required by the newer credit-based plans",
        "project": "proj_xxx, required by the newer credit-based plans",
        "planType": 1
      }
    }
  ]
}
```

If the settings page also has an organization ID / project ID / plan type saved, those win over the same fields here. When a `plans` array is present in the file, it owns plan selection and the three fields on the settings page are read-only.

`planType`: the plan-type query for the newer credit-based plans (1 personal / 2 team; shown as "Auto / Personal / Team" on the settings page). If the panel says "No quota data returned", copy the `bigmodel-organization` / `bigmodel-project` headers and the `type` parameter from the `quota/limit` request in the bigmodel.cn console (DevTools) into the settings page (or the options above).

### Multiple plans

When an account has both a personal and a team plan, the plugin finds and shows them all automatically: it queries `type=1` and `type=2` with the current configuration (personal first, then team; any other configured `planType` is queried too), ignores empty responses, and never shows the same plan twice. The team plan needs the organization ID / project ID, which you can fill in on **Settings → GLM Quota**; the personal plan needs no extra configuration.

`organization` is the console's organization ID (「组织ID」) and `project` is the team project's project ID (「项目ID」). Both are on the [organization management page](https://bigmodel.cn/usercenter/proj-mgmt/org-mgmt) — switch to the team's organization at the top left first:

![Organization ID and project ID on the console's organization management page](https://raw.githubusercontent.com/huanlis/opencode-glm-plugin/main/assets/org-mgmt.png)

For full control (several teams, custom names, or only some plans), list them explicitly in a `plans` array in `opencode.json` options. When it is set, nothing is discovered automatically:

```json
{
  "options": {
    "plans": [
      { "label": "Personal", "planType": 1 },
      { "label": "Team", "planType": 2, "organization": "org-xxx", "project": "proj_xxx" }
    ]
  }
}
```

Each entry takes `label` / `planType` / `organization` / `project`; fields you leave out inherit the top-level options. The list is queried exactly as written, and plans that come back empty or failed are still shown so the problem is visible.

Note: usage is fetched per plan — today / 7 days / 30 days on a plan page is that plan's own data, while the overview shows the sum of all plans (labelled "Account-wide"). The usage API does not report call counts, so the panel shows tokens and the cache hit rate instead.

Saving the settings page takes effect immediately; after editing the options in `opencode.json` the plugin reloads automatically. Neither needs an app restart.

## Data sources

- `GET {base}/api/monitor/usage/quota/limit` — plan window limits and reset times
- `GET {base}/api/monitor/token-usage/usage-detail?startTime=&endTime=&type=&usageType=MODEL` — per-plan usage series (personal `type=1`, team `type=3`), per-model totals and the cache hit rate

The two endpoints number the plans differently: `planType` in the options keeps the quota endpoint's meaning (1 personal / 2 team), and the plugin maps team to `type=3` when it fetches usage; the quota endpoint's `type=2` is the enterprise aggregate on the usage endpoint (main accounts only).

Authentication: `Authorization: <raw key>` (no Bearer prefix).

## Compatibility

- Built for OpenCode Desktop **2.6.x** (`@opencode/plugin` 2.6.4, Psychoscript contract `1.22`).
- The migrated code ships `plugin.toml` + CommonJS scripts: no Vite/Solid build and no legacy Electron `.cjs` bundle.
- The GUI plugin API is still marked experimental; update the plugin after a major desktop upgrade.
- On first enable, OpenCode asks for two capabilities: `network` (Zhipu API requests) and `process` (reading environment variables and OpenCode's credential file). It runs after you confirm.
- Only the official GLM Coding Plan from Zhipu AI is supported; third-party relays and unofficial billing channels have no matching usage API.

## Architecture

- `gui/plugin.toml` — plugin manifest (id, version, contract, capabilities, settings search)
- `gui/app.js` — app half: fetches and caches data with `Http.FetchAsync`, reads env / `auth.json` with `Process.RunAsync`, shares data and refresh signals with windows through `Store`
- `gui/init.js` — window half: registers Panel / MenuItem / TitlebarItem / SettingsPage, 1 s ticker and 5 min auto refresh
- `gui/bigmodel.js` — Zhipu endpoints, plan discovery/dedup and usage aggregation
- `gui/panel.js` — quota panel UI (declarative `ui.*` nodes: native tabs, ring progress, bars, smooth curves, model breakdown)
- `gui/settings.js` — settings page UI (organization/project/plan type, save & verify, organization page link)
- `gui/locales/*.json` — Simplified/Traditional Chinese and English catalogs

## Development

```sh
npm install
npm run check    # manifest/locales/syntax checks + host-stub smoke test
npm run smoke    # smoke test only
```

To load it from a local directory while developing, launch Desktop once with `--plugin-dir`, or put `"file://E:/opencodeProject/opencode-glm-plugin"` in `plugins`. There is no build step; reload the plugin in Settings after changes, or use `opencode-desktop --plugin-hot` for hot reload.

## Publishing

```sh
npm whoami       # confirm you are logged in first
npm run check
npm publish      # files ships only gui/
```

`files` only ships `gui`; `package.json`'s `./gui-experimental` export points at `./gui/plugin.toml`.
See `docs/migration-opencode-2.6.3.md` for the migration and troubleshooting log.

## Follow & feedback

Follow the WeChat official account **AI码上到**:

- Articles about this plugin are published there
- You can also follow me and send change requests / feedback through the account

Scan in WeChat, or search for "AI码上到":

![Scan or search WeChat for AI码上到](https://raw.githubusercontent.com/huanlis/opencode-glm-plugin/main/assets/wechat-ai-code.png)

## License

MIT
