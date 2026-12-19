# opencode-glm-plugin

**简体中文** | [English](https://github.com/huanlis/opencode-glm-plugin/blob/main/README.en.md)

npm：<https://www.npmjs.com/package/opencode-glm-plugin> · License：MIT

源码与 issue：<https://github.com/huanlis/opencode-glm-plugin>

GLM Coding Plan（智谱）额度面板，OpenCode Desktop 插件。

在桌面端 GUI 的右侧边栏添加「GLM 额度」标签页：顶部「总览 / 个人套餐 / 团队套餐」页签切换，总览用环形图与曲线图展示各套餐进度和用量趋势；每个套餐有独立页面，含限额进度条、重置倒计时、该套餐自己的今天 / 最近 7 天 / 30 天用量（Token、缓存命中率、按模型分解）。用量趋势为平滑曲线，鼠标悬停可查看具体时间点的 Token 数。另附侧边栏 + 菜单启动项与标题栏用量徽标（悬停显示各套餐百分比，点击打开面板）。

![GLM 额度面板：总览 / 个人套餐 / 团队套餐](https://raw.githubusercontent.com/huanlis/opencode-glm-plugin/main/assets/panel-tabs.png)

## 安装

```sh
opencode plugin add opencode-glm-plugin@latest
```

也可以在全局 `~/.config/opencode/opencode.json` 的 `plugins` 中写 `"opencode-glm-plugin@latest"`。

装好后打开桌面端，在 **设置 → GLM 额度** 页面直接配置即可：填写组织 ID、项目 ID、套餐类型，保存后立即生效，**不需要手动编辑 `opencode.json`**。点「保存并验证」会按当前配置实际拉一次额度，当场确认配置是否正确；组织 ID 旁还有控制台「组织管理」页的直达链接。这些配置保存在插件数据库里，跨窗口、跨重启保留。

![在 设置 → GLM 额度 页面配置组织 ID、项目 ID 与套餐类型](https://raw.githubusercontent.com/huanlis/opencode-glm-plugin/main/assets/settings-page.png)

`@latest` 让 OpenCode 在启动时检查更新（每 24 小时一次）；只写包名则会停在已安装的版本。

装好后在 **设置 → 扩展 → 插件** 里能看到它；打开面板可点侧边栏 **+ 菜单 → GLM 额度**，或点标题栏徽标。

> 如果之前用本地目录（`file://…/opencode-glm-plugin`）加载过，先把那一项从 `plugins` 里删掉，再添加 npm 包，避免同一个插件被加载两次。

API Key 自动从 OpenCode 登录凭据读取（`~/.local/share/opencode/auth.json` 的 `zhipuai-coding-plan`），也可用环境变量 `GLM_API_KEY` 或下面的高级 options 覆盖。

## 高级配置（可选）

平时只需在 **设置 → GLM 额度** 页面配置，不需要改配置文件。以下 `opencode.json` 选项仅用于覆盖 API Key / Base URL、使用 `plans` 精确控制多个团队，或做自动化部署：

```json
{
  "plugins": [
    {
      "package": "opencode-glm-plugin@latest",
      "options": {
        "apiKey": "可选，覆盖 auth.json",
        "baseUrl": "可选，默认 https://open.bigmodel.cn；国际版 https://api.z.ai",
        "organization": "org-xxx，新版积分套餐需要",
        "project": "proj_xxx，新版积分套餐需要",
        "planType": 1
      }
    }
  ]
}
```

如果在设置页也填了组织 ID / 项目 ID / 套餐类型，以设置页保存的值为准；文件里的 `plans` 数组存在时由它接管套餐，设置页三项为只读。

`planType`：新版积分套餐查询参数（1 个人 / 2 团队，设置页里对应「自动 / 个人 / 团队」）。若面板提示「服务端未返回额度数据」，请到 bigmodel.cn 控制台（DevTools 里 `quota/limit` 请求）抄下 `bigmodel-organization` / `bigmodel-project` 头与 `type` 参数，填到设置页（或上面的 options）即可。

### 多套餐

账号下同时有个人套餐和团队套餐时，插件会自动把它们都查出来分组显示：用当前配置分别请求 `type=1` 和 `type=2`（个人在前、团队在后；配置了其他 `planType` 值时一并查询），返回空的结果自动忽略，同一个套餐只显示一份。团队套餐需要组织 ID / 项目 ID，在 **设置 → GLM 额度** 填好即可；个人套餐无需额外配置。

`organization` 填控制台里的「组织ID」，`project` 填团队项目的「项目ID」，都在[组织管理页](https://bigmodel.cn/usercenter/proj-mgmt/org-mgmt)查看（页面左上角先切换到团队所在组织）：

![在控制台组织管理页查看组织ID与项目ID](https://raw.githubusercontent.com/huanlis/opencode-glm-plugin/main/assets/org-mgmt.png)

需要精确控制时（多个团队、自定义名称、只看某个套餐），在 `opencode.json` 的 options 里用 `plans` 数组显式列出，写了它就不再自动发现：

```json
{
  "options": {
    "plans": [
      { "label": "个人", "planType": 1 },
      { "label": "团队", "planType": 2, "organization": "org-xxx", "project": "proj_xxx" }
    ]
  }
}
```

每项可写 `label` / `planType` / `organization` / `project`，未写的字段继承顶层 options；列表严格按条目查询，空或失败的套餐也会显示出来方便排查。

注意：用量按套餐分别取数——每个套餐页的今天 / 7 天 / 30 天是该套餐自己的数据，总览页显示各套餐合计（标注「账号总用量」）。用量接口不返回调用次数，面板展示 Token 与缓存命中率。

修改设置页后保存即生效；修改 `opencode.json` 的 options 后插件会自动重载，均不需要重启应用。

## 数据源

- `GET {base}/api/monitor/usage/quota/limit` — 套餐窗口限额与重置时间
- `GET {base}/api/monitor/token-usage/usage-detail?startTime=&endTime=&type=&usageType=MODEL` — 按套餐的用量序列（个人 `type=1`，团队 `type=3`）、按模型汇总与缓存命中率

两个接口的 type 编号不同：options 里的 `planType` 沿用额度接口的语义（1 个人 / 2 团队），查用量时插件内部把团队换算成 `type=3`；额度接口的 `type=2` 在用量接口里是企业汇总（只有企业主账号可查）。

鉴权：`Authorization: <裸 key>`（无 Bearer 前缀）。

## 兼容性

- 面向 OpenCode Desktop **2.6.x**（`@opencode/plugin` 2.6.4，Psychoscript 契约 `1.22`）。
- 迁移后的代码已改用 `plugin.toml` + CommonJS 脚本，不再需要 Vite/Solid 构建，也不再提供旧 Electron `.cjs` 入口。
- GUI 插件 API 仍标注 experimental，桌面端大版本升级后建议先更新插件。
- 首次启用时，OpenCode 会请求两项能力：`network`（请求智谱接口）与 `process`（读取环境变量和 OpenCode 登录凭据文件）；确认后才会运行。
- 只支持智谱官方的 GLM Coding Plan 套餐；第三方中转或非官方计费渠道没有对应的用量接口。

## 架构

- `gui/plugin.toml` — 插件清单（id、版本、契约、权限能力、设置搜索项）
- `gui/app.js` — 应用半部：用 `Http.FetchAsync` 拉取并缓存数据，用 `Process.RunAsync` 读取环境变量 / `auth.json`，通过 `Store` 与窗口共享数据和刷新信号
- `gui/init.js` — 窗口半部：注册 Panel / MenuItem / TitlebarItem / SettingsPage，1 秒倒计时与 5 分钟自动刷新
- `gui/bigmodel.js` — 智谱接口协议、套餐发现/去重、用量聚合
- `gui/panel.js` — 额度面板 UI（声明式 `ui.*` 节点：原生页签、环形进度、进度条、平滑曲线图、模型分解）
- `gui/settings.js` — 设置页 UI（组织/项目/套餐类型、保存并验证、组织管理页入口）
- `gui/locales/*.json` — 中文（简/繁）与英文文案

## 开发

```sh
npm install
npm run check    # 校验清单/文案/语法，并运行宿主 stub 冒烟测试
npm run smoke    # 仅运行冒烟测试
```

本地目录加载（开发时）：用 Desktop 的 `--plugin-dir` 启动一次，或在 `plugins` 里写 `"file://E:/opencodeProject/opencode-glm-plugin"`。源码无需构建；修改后在设置里重新加载插件，或使用 `opencode-desktop --plugin-hot` 热重载。

## 发布

```sh
npm whoami       # 先确认已登录
npm run check
npm publish      # files 只带 gui 目录
```

`files` 只发布 `gui`；`package.json` 的 `./gui-experimental` 导出指向 `./gui/plugin.toml`。
迁移背景与排查记录见 `docs/migration-opencode-2.6.3.md`。

## 关注与反馈

欢迎关注微信公众号 **AI码上到**：

- 插件相关的文章会发布在这个公众号
- 也可以通过公众号关注我、联系我，提修改意见

微信扫码或搜一搜「AI码上到」：

![微信扫码或搜索关注 AI码上到](https://raw.githubusercontent.com/huanlis/opencode-glm-plugin/main/assets/wechat-ai-code.png)

## License

MIT
