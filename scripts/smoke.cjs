// Smoke test for the OpenCode 2.6.3 Psychoscript GUI plugin.
// Runs app.js and init.js with a small host stub, exercising the real
// bigmodel parsing and the window contributions end to end.
const assert = require("assert")
const fs = require("fs")
const path = require("path")
const Module = require("module")

const root = path.join(__dirname, "..")
const gui = path.join(root, "gui")

function eventSignal() {
  const listeners = []
  const signal = {
    Connect(callback) {
      listeners.push(callback)
      let connected = true
      return {
        get Connected() {
          return connected
        },
        Disconnect() {
          connected = false
          const index = listeners.indexOf(callback)
          if (index >= 0) listeners.splice(index, 1)
        },
      }
    },
    Once(callback) {
      const connection = signal.Connect(function () {
        connection.Disconnect()
        callback.apply(null, arguments)
      })
      return connection
    },
    Wait() {
      return new Promise(function (resolve) {
        signal.Once(function () {
          resolve(arguments.length > 1 ? Array.prototype.slice.call(arguments) : arguments[0])
        })
      })
    },
    fire() {
      const args = arguments
      for (const callback of listeners.slice()) callback.apply(null, args)
    },
  }
  return signal
}

function scriptSignal() {
  let version = 0
  const listeners = []
  const signal = {
    Version() {
      return version
    },
    Fire() {
      version += 1
      for (const callback of listeners.slice()) callback.apply(null, arguments)
    },
    Connect(callback) {
      listeners.push(callback)
      return { Connected: true, Disconnect() {} }
    },
    Once(callback) {
      const connection = signal.Connect(callback)
      return connection
    },
    Wait() {
      return Promise.resolve()
    },
  }
  return signal
}

function storeSlot(initial) {
  let value = initial
  let version = 0
  const changed = eventSignal()
  return {
    Get() {
      return value
    },
    Set(next) {
      if (JSON.stringify(next) === JSON.stringify(value)) return
      value = next
      version += 1
      changed.fire(next)
    },
    Version() {
      return version
    },
    Changed: changed,
  }
}

function createEnv() {
  const state = {
    locale: "zh",
    stdout:
      "AUTH_BEGIN\n" +
      JSON.stringify({ "zhipuai-coding-plan": { type: "api", key: "auth-test-key" } }) +
      "\nAUTH_END\n",
    processCalls: [],
    httpCalls: [],
    openedPanels: [],
    externalUrls: [],
    editors: [],
  }

  const stores = new Map()
  const memory = new Map()
  const contract = {
    value: null,
    gen: 0,
    changed: eventSignal(),
  }
  const live = {
    State() {
      return contract.value ? "active" : "inactive"
    },
    Get() {
      return contract.value
    },
    Generation() {
      return contract.gen
    },
    Changed: contract.changed,
  }

  const Contracts = {
    Provide(id, value) {
      assert.strictEqual(id, "opencode-glm-plugin.quota")
      contract.value = value
      contract.gen += 1
      contract.changed.fire("active")
      return {
        Withdraw() {
          contract.value = null
          contract.gen += 1
          contract.changed.fire("inactive")
        },
        Refresh() {},
      }
    },
    Use(id) {
      assert.strictEqual(id, "opencode-glm-plugin.quota")
      return live
    },
    Summary() {
      return { "opencode-glm-plugin.quota": "active" }
    },
  }

  const Store = {
    Value(name, initial) {
      if (!stores.has(name)) stores.set(name, storeSlot(JSON.parse(JSON.stringify(initial))))
      return stores.get(name)
    },
    Memory(name, initial) {
      if (!memory.has(name)) memory.set(name, storeSlot(JSON.parse(JSON.stringify(initial))))
      return memory.get(name)
    },
  }

  function quotaFor(type, headers) {
    if (type === "2") {
      if (!headers["bigmodel-organization"] || !headers["bigmodel-project"]) {
        return { success: true, code: 200, data: { limits: [] } }
      }
      return {
        success: true,
        code: 200,
        data: {
          level: "team-pro",
          limits: [
            {
              type: "CREDIT_LIMIT",
              unit: 6,
              number: 1,
              usage: 1000,
              currentValue: 780,
              percentage: 78,
              nextResetTime: Date.now() + 7200000,
            },
          ],
        },
      }
    }
    return {
      success: true,
      code: 200,
      data: {
        level: "pro",
        limits: [
          {
            type: "TOKENS_LIMIT",
            unit: 3,
            number: 5,
            usage: 1000,
            currentValue: 120,
            percentage: 12,
            nextResetTime: Date.now() + 3600000,
          },
          {
            type: "CREDIT_LIMIT",
            unit: 6,
            number: 1,
            usage: 500,
            currentValue: 40,
            percentage: 8,
            nextResetTime: Date.now() + 7200000,
          },
        ],
      },
    }
  }

  function usageFor(type) {
    const total = type === "3" ? 900 : 500
    const buckets = [0.2, 0.3, 0.5].map(function (ratio) {
      return Math.round(total * ratio)
    })
    return {
      success: true,
      code: 200,
      data: {
        granularity: "DAY",
        summary: { totalTokens: { value: total }, cacheHitRate: { value: 0.42 } },
        modelUsage: {
          totalUsage: { totalTokens: total },
          xTime: ["2026-12-16 00:00", "2026-12-17 00:00", "2026-12-18 00:00"],
          modelSummaryList: [
            { modelName: "glm-5.3", totalTokens: total },
            { modelName: "glm-4.7", totalTokens: 0 },
          ],
          modelDataList: [
            {
              modelName: "glm-5.3",
              totalTokensUsage: buckets,
              inputTokensUsage: [100, 200, 300],
              cachedInputTokensUsage: [40, 80, 100],
            },
          ],
        },
      },
    }
  }

  const Http = {
    async FetchAsync(request) {
      state.httpCalls.push(request)
      assert.strictEqual(request.headers.Authorization, "auth-test-key", "auth probe key reached the request")
      assert(
        request.headers["bigmodel-organization"] === "org-test" || request.headers["bigmodel-organization"] === "org-ui",
        "organization header",
      )
      assert(
        request.headers["bigmodel-project"] === "proj-test" || request.headers["bigmodel-project"] === "proj-ui",
        "project header",
      )
      const url = new URL(request.url)
      let body
      if (url.pathname === "/api/monitor/usage/quota/limit") {
        body = quotaFor(url.searchParams.get("type"), request.headers)
      } else if (url.pathname === "/api/monitor/token-usage/usage-detail") {
        body = usageFor(url.searchParams.get("type"))
      } else {
        throw new Error("unexpected URL " + request.url)
      }
      return { ok: true, status: 200, headers: {}, text: JSON.stringify(body), json: body }
    },
  }

  const Process = {
    async RunAsync(spec) {
      state.processCalls.push(spec)
      return { ok: true, stdout: state.stdout, stderr: "", timedOut: false }
    },
  }

  const catalogs = {
    en: JSON.parse(fs.readFileSync(path.join(gui, "locales", "en.json"), "utf8")),
    zh: JSON.parse(fs.readFileSync(path.join(gui, "locales", "zh.json"), "utf8")),
  }
  const i18nChanged = eventSignal()
  const I18n = {
    T(key, args) {
      const lang = state.locale.toLowerCase().indexOf("zh") === 0 ? "zh" : "en"
      let text = catalogs[lang][key]
      if (text === undefined) text = catalogs.en[key]
      if (text === undefined) return key
      if (args) {
        for (const name of Object.keys(args)) text = text.split("{{" + name + "}}").join(String(args[name]))
      }
      return text
    },
    Locale() {
      return { id: state.locale }
    },
    Changed: i18nChanged,
    setLocale(next) {
      state.locale = next
      i18nChanged.fire({ id: next })
    },
  }

  const App = {
    Platform: "windows",
    Locale() {
      return state.locale
    },
  }

  const Layout = {
    OpenPanel(id, options) {
      state.openedPanels.push({ id: id, options: options })
    },
    PanelState() {
      return "closed"
    },
  }

  const System = {
    OpenExternal(url) {
      state.externalUrls.push(url)
    },
  }

  const disposable = eventSignal()
  const appDisposable = eventSignal()

  const appCtx = {
    options: { organization: "org-test", project: "proj-test", planType: 2 },
    Disposing: appDisposable,
    GetService(name) {
      const map = { Http: Http, Store: Store, Contracts: Contracts, Process: Process, App: App }
      if (!map[name]) throw new Error("app: unknown service " + name)
      return map[name]
    },
  }

  const contributions = { panels: [], titlebars: [], menus: [], settings: [] }
  function contribution() {
    return {
      refreshes: 0,
      Withdraw() {},
      Refresh() {
        this.refreshes += 1
      },
    }
  }

  const winCtx = {
    GetService(name) {
      const map = {
        Layout: Layout,
        Store: Store,
        Contracts: Contracts,
        I18n: I18n,
        App: App,
        System: System,
      }
      if (!map[name]) throw new Error("window: unknown service " + name)
      return map[name]
    },
    CreateSignal: scriptSignal,
    CreateEditor(initial) {
      let text = initial || ""
      let version = 0
      const changed = eventSignal()
      const editor = {
        Text() {
          return text
        },
        SetText(next) {
          text = String(next)
          version += 1
          changed.fire(text)
        },
        Version() {
          return version
        },
        Changed: changed,
        Submitted: eventSignal(),
        FocusChanged: eventSignal(),
        KeyPressed: eventSignal(),
        Focus() {},
        Blur() {},
        SelectAll() {},
        Focused() {
          return false
        },
        Selection() {
          return { start: 0, stop: 0 }
        },
        SetSelection() {},
        Insert(next) {
          text += next
        },
        Undo() {},
        Redo() {},
      }
      state.editors.push(editor)
      return editor
    },
    AddPanel(spec) {
      contributions.panels.push(spec)
      return contribution()
    },
    AddMenuItem(spec) {
      contributions.menus.push(spec)
      return contribution()
    },
    AddTitlebarItem(spec) {
      contributions.titlebars.push(spec)
      return contribution()
    },
    AddSettingsPage(spec) {
      contributions.settings.push(spec)
      return contribution()
    },
    Disposing: disposable,
  }

  return {
    state: state,
    appCtx: appCtx,
    winCtx: winCtx,
    contributions: contributions,
    Stores: {
      guiSettings: function () { return stores.get("guiSettings") },
      snapshot: function () { return memory.get("snapshot") },
      busy: function () { return memory.get("busy") },
      settingsState: function () { return memory.get("settingsState") },
      quotaRequest: function () { return stores.get("quotaRequest") },
      verifyResult: function () { return memory.get("verifyResult") },
    },
    contract: contract,
    disposeApp() {
      appDisposable.fire("quit")
    },
    disposeWindow() {
      disposable.fire("window-close")
    },
  }
}

function makeUi() {
  function node(type, props, children) {
    return { type: type, props: props || {}, children: children || [] }
  }
  function boxNode(type, props, children) {
    const list = []
    if (Array.isArray(children)) {
      for (const child of children) {
        if (child) list.push(child)
        else if (child === 0) list.push(child)
      }
    } else if (children !== undefined) list.push(children)
    return node(type, props, list)
  }
  return {
    box: (props, children) => boxNode("box", props, children),
    row: (props, children) => boxNode("row", props, children),
    col: (props, children) => boxNode("col", props, children),
    frame: (props, children) => boxNode("frame", props, children),
    text: (content, props) => node("text", Object.assign({ content: content }, props || {})),
    rich: (items, props) => node("rich", Object.assign({ items: items }, props || {})),
    icon: (name, props) => node("icon", Object.assign({ name: name }, props || {})),
    divider: (props) => node("divider", props),
    spacer: (props) => node("spacer", props),
    button: (props) => node("button", props),
    iconButton: (props) => node("iconButton", props),
    field: (props) => node("field", props),
    select: (props) => node("select", props),
    tabs: (props) => node("tabs", props),
    chart: (props) => node("chart", props),
    canvas: (props) => node("canvas", props),
    badge: (props) => node("badge", props),
    progressCircle: (props) => node("progressCircle", props),
    metric: (props) => node("metric", props),
    pill: (props) => node("pill", props),
    badge: (props) => node("badge", props),
    loader: (props) => node("loader", props),
    settingsRow: (props, control) => node("settingsRow", props, control ? [control] : []),
    settingsList: (props, rows) => boxNode("settingsList", props, rows),
    hex: (value) => value,
  }
}

function flatten(tree, out) {
  if (!tree) return
  if (Array.isArray(tree)) {
    for (const item of tree) flatten(item, out)
    return
  }
  out.push(tree)
  if (tree.children) flatten(tree.children, out)
}

function texts(tree) {
  const all = []
  flatten(tree, all)
  const out = []
  for (const node of all) {
    if (node.type === "text") out.push(String(node.props.content))
    if (node.props && typeof node.props.text === "string") out.push(node.props.text)
    if (node.props && typeof node.props.title === "string") out.push(node.props.title)
    if (node.props && typeof node.props.description === "string") out.push(node.props.description)
  }
  return out
}

function hasText(tree, needle) {
  return texts(tree).some(function (text) {
    return text.indexOf(needle) >= 0
  })
}

function findNode(tree, predicate) {
  const all = []
  flatten(tree, all)
  for (const node of all) if (predicate(node)) return node
  return undefined
}

function flush() {
  return new Promise(function (resolve) {
    setTimeout(resolve, 0)
  })
}

async function waitFor(check, timeoutMs) {
  const start = Date.now()
  while (Date.now() - start < (timeoutMs || 2000)) {
    if (check()) return
    await new Promise(function (resolve) {
      setTimeout(resolve, 10)
    })
  }
  throw new Error("timeout waiting for condition")
}

async function main() {
  const env = createEnv()
  const ui = makeUi()
  const pluginStub = {
    contract: "1.20",
    defineApp(setup) {
      return { kind: "app", setup: setup }
    },
    defineWindow(setup) {
      return { kind: "window", setup: setup }
    },
  }

  const originalLoad = Module._load
  Module._load = function (request, parent, isMain) {
    if (request === "@opencode/plugin") return pluginStub
    if (request === "@opencode/ui") return ui
    return originalLoad.call(this, request, parent, isMain)
  }

  try {
    for (const file of ["bigmodel.js", "app.js", "view.js", "panel.js", "settings.js", "init.js"]) {
      delete require.cache[require.resolve(path.join(gui, file))]
    }

    const appHalf = require(path.join(gui, "app.js"))
    assert.strictEqual(appHalf.kind, "app")
    appHalf.setup(env.appCtx)

    await waitFor(function () {
      return env.Stores.snapshot().Get() !== null
    })
    await waitFor(function () {
      return env.Stores.busy().Get() === false
    })
    await waitFor(function () {
      const state = env.Stores.settingsState().Get()
      return state !== null && state.key && state.key.present
    })

    const snapshot = env.Stores.snapshot().Get()
    assert.strictEqual(snapshot.status, "ok")
    assert.strictEqual(snapshot.plans.length, 2, "personal and team plans are both discovered")
    assert.strictEqual(snapshot.plans[0].level, "pro")
    assert.strictEqual(snapshot.plans[1].level, "team-pro")
    assert.strictEqual(snapshot.plans[0].usageToday.totalTokens, 500)
    assert.strictEqual(snapshot.plans[1].usageToday.totalTokens, 900)
    assert.strictEqual(snapshot.usageToday.totalTokens, 1400)
    assert.strictEqual(env.state.processCalls.length, 1, "external key probe is cached")
    assert.strictEqual(env.state.processCalls[0].program, "powershell.exe")
    assert.strictEqual(env.state.httpCalls.length, 8, "2 quota calls + 2 plans x 3 usage calls")

    const settings0 = env.Stores.settingsState().Get()
    assert.strictEqual(settings0.key.present, true)
    assert.strictEqual(settings0.key.source, "auth")
    assert.strictEqual(settings0.key.provider, "zhipuai-coding-plan")
    assert.strictEqual(settings0.effective.organization, "org-test")
    assert.strictEqual(settings0.effective.planType, 2)

    const windowHalf = require(path.join(gui, "init.js"))
    assert.strictEqual(windowHalf.kind, "window")
    windowHalf.setup(env.winCtx)
    await flush()
    await flush()

    assert.strictEqual(env.contributions.panels.length, 1)
    assert.strictEqual(env.contributions.panels[0].id, "quota")
    assert.strictEqual(env.contributions.panels[0].width, 340)
    assert.strictEqual(env.contributions.titlebars.length, 1)
    assert.strictEqual(env.contributions.menus.length, 1)
    assert.strictEqual(env.contributions.settings.length, 1)

    const viewObj = {
      Memo(key, version, build) {
        return build()
      },
      Handler(callback) {
        return callback
      },
    }
    const panelProps = { sessionId: "ses_test", directory: "/tmp", active: true, placement: "side", width: 340, height: 800 }

    const panelTree = env.contributions.panels[0].render(viewObj, panelProps)
    assert(hasText(panelTree, "GLM 额度"), "panel title")
    assert(hasText(panelTree, "12%"), "personal percentage")
    assert(hasText(panelTree, "78%"), "team percentage")
    const tabsNode = findNode(panelTree, function (node) {
      return node.type === "tabs"
    })
    assert(tabsNode, "tabs use ui.tabs")
    assert.deepStrictEqual(
      tabsNode.props.items.map(function (item) {
        return item.label
      }),
      ["总览", "个人套餐", "团队套餐"],
      "tab labels",
    )
    assert.strictEqual(tabsNode.props.value, "overview", "overview tab selected")
    assert.strictEqual(tabsNode.props.variant, "pill", "tabs are pills")
    const overviewCharts = []
    flatten(panelTree, overviewCharts)
    assert(
      overviewCharts.some(function (node) {
        return node.type === "canvas" && Array.isArray(node.props.shapes)
      }),
      "usage charts are smooth canvas curves",
    )

    tabsNode.props.onChange({ value: "plan-1" })
    const teamTree = env.contributions.panels[0].render(viewObj, panelProps)
    assert(hasText(teamTree, "每周积分"), "team limit kind")
    assert(hasText(teamTree, "已用 78%"), "team limit percentage")
    assert(hasText(teamTree, "今天"), "today section on plan page")
    assert(hasText(teamTree, "最近 7 天"), "7d section on plan page")
    assert(hasText(teamTree, "最近 30 天"), "30d section on plan page")
    assert(hasText(teamTree, "缓存命中率"), "cache hit rate metric")
    assert(hasText(teamTree, "按模型"), "model breakdown")
    assert(hasText(teamTree, "glm-5.3"), "model name")
    const levelBadge = findNode(teamTree, function (node) {
      return node.type === "badge" && node.props.text === "team-pro"
    })
    assert(levelBadge, "plan level renders as a badge, not a button")
    assert.strictEqual(
      findNode(teamTree, function (node) {
        return node.type === "pill"
      }),
      undefined,
      "plan level is no longer ui.pill",
    )
    const teamTabs = findNode(teamTree, function (node) {
      return node.type === "tabs"
    })
    assert.strictEqual(teamTabs.props.value, "plan-1", "team tab selected")
    const chart = findNode(teamTree, function (node) {
      return node.type === "canvas" && node.props.key === "chart-plan-2-today"
    })
    assert(chart, "smooth curve chart present")
    const curve = chart.props.shapes.find(function (shape) {
      return shape.kind === "path" && shape.stroke === "accent"
    })
    assert(curve && curve.d.indexOf(" C ") >= 0, "curve uses cubic bezier path")
    assert(typeof chart.props.onPointerMove === "function", "chart pointer handler")
    const baseShapeCount = chart.props.shapes.length
    chart.props.onPointerMove({ nx: 0.5, ny: 0.5, inside: true })
    const teamHoverTree = env.contributions.panels[0].render(viewObj, panelProps)
    const hoveredChart = findNode(teamHoverTree, function (node) {
      return node.type === "canvas" && node.props.key === "chart-plan-2-today"
    })
    assert.strictEqual(hoveredChart.props.shapes.length, baseShapeCount, "hover dot is drawn outside the stretched canvas")
    const dot = findNode(teamHoverTree, function (node) {
      return node.type === "box" && node.props.key === "dot-core"
    })
    assert(dot, "hover dot rendered as fixed-size DOM circle")
    assert.strictEqual(dot.props.w, 8, "hover dot width fixed")
    assert.strictEqual(dot.props.h, 8, "hover dot height fixed")
    assert.strictEqual(dot.props.radius, 4, "hover dot stays round")
    const hoveredReadout = findNode(teamHoverTree, function (node) {
      return node.type === "row" && node.props.key === "chart-plan-2-today-readout"
    })
    assert.strictEqual(hoveredReadout.props.opacity, 1, "hover readout visible")
    hoveredChart.props.onHover({ entered: false })

    const titlebar = env.contributions.titlebars[0]
    const pill = titlebar.show()
    assert(pill && pill.label.indexOf("GLM 个人 12% · 团队 78%") >= 0, "titlebar summary: " + (pill && pill.label))
    assert.strictEqual(pill.busy, false)
    titlebar.run()
    assert.strictEqual(env.state.openedPanels.pop().id, "quota")

    const menu = env.contributions.menus[0]
    assert.strictEqual(menu.opened("ses_test"), false)
    assert.strictEqual(menu.detail("ses_test"), "个人 12% · 团队 78%")
    menu.run("ses_other")
    assert.deepStrictEqual(env.state.openedPanels.pop(), { id: "quota", options: { sessionId: "ses_other" } })

    const page = env.contributions.settings[0]
    let settingsTree = page.render(viewObj)
    assert(hasText(settingsTree, "套餐参数"), "settings section")
    assert(hasText(settingsTree, "组织 ID"), "org row")
    assert(hasText(settingsTree, "保存并验证"), "verify button")
    assert(hasText(settingsTree, "1.3.0"), "version row")
    assert(hasText(settingsTree, "••••••••••••"), "IDs start masked")

    const orgEditor = env.state.editors[0]
    const projectEditor = env.state.editors[1]
    assert(orgEditor && projectEditor, "two editors created")
    assert.strictEqual(orgEditor.Text(), "org-test", "org editor synced from state")
    assert.strictEqual(projectEditor.Text(), "proj-test", "project editor synced from state")
    assert(
      !findNode(settingsTree, function (node) {
        return node.type === "field" && node.props.editor === orgEditor
      }),
      "ID field is masked until revealed",
    )

    const orgToggle = findNode(settingsTree, function (node) {
      return node.type === "iconButton" && node.props.key === "quota-org-toggle"
    })
    assert(orgToggle && typeof orgToggle.props.onPress === "function", "org reveal toggle")
    orgToggle.props.onPress({})
    settingsTree = page.render(viewObj)
    const orgField = findNode(settingsTree, function (node) {
      return node.type === "field" && node.props.editor === orgEditor
    })
    assert(orgField, "revealed org ID renders a ui.field")
    assert.strictEqual(orgField.props.disabled, undefined, "revealed org field is editable")
    assert.strictEqual(orgField.props.readOnly, undefined, "revealed org field is not read-only")
    assert.strictEqual(orgField.props.editor, orgEditor, "revealed field uses the host editor")

    orgEditor.SetText(" org-ui ")
    projectEditor.SetText(" proj-ui ")
    const select = findNode(settingsTree, function (node) {
      return node.type === "select"
    })
    assert(select, "plan type select")
    select.props.onChange({ value: "1" })
    const verifyButton = findNode(settingsTree, function (node) {
      return node.type === "button" && node.props.text === "保存并验证"
    })
    assert(verifyButton, "verify button exists")
    await verifyButton.props.onPress({})
    await waitFor(function () {
      return env.Stores.guiSettings().Get().organization === "org-ui"
    })
    await waitFor(function () {
      return env.Stores.snapshot().Get() && env.Stores.snapshot().Get().status === "ok" && env.Stores.busy().Get() === false
    })

    const saved = env.Stores.guiSettings().Get()
    assert.deepStrictEqual(saved, { organization: "org-ui", project: "proj-ui", planType: 1 })
    await waitFor(function () {
      const state = env.Stores.settingsState().Get()
      return state && state.gui.organization === "org-ui" && state.effective.planType === 1
    })
    const settings1 = env.Stores.settingsState().Get()
    assert.strictEqual(settings1.gui.organization, "org-ui")
    assert.strictEqual(settings1.effective.organization, "org-ui")
    assert.strictEqual(settings1.key.present, true)

    settingsTree = page.render(viewObj)
    assert(hasText(settingsTree, "已保存"), "save status")
    assert(hasText(settingsTree, "✓"), "verification result")

    const orgPageButton = findNode(settingsTree, function (node) {
      return node.type === "button" && node.props.text === "组织管理"
    })
    assert(orgPageButton, "org page button")
    orgPageButton.props.onPress({})
    assert(env.state.externalUrls.includes("https://bigmodel.cn/usercenter/proj-mgmt/org-mgmt"))

    // Verifying again without changing any setting must still force a refresh.
    const httpBefore = env.state.httpCalls.length
    const verifyAgain = findNode(settingsTree, function (node) {
      return node.type === "button" && node.props.text === "保存并验证"
    })
    await verifyAgain.props.onPress({})
    assert(env.state.httpCalls.length > httpBefore, "unchanged settings still refresh on verify")
    assert(env.Stores.quotaRequest().Get().verify >= 1, "verify bumps quotaRequest.verify")
    const verifyResult = env.Stores.verifyResult().Get()
    assert(verifyResult && verifyResult.status === "ok" && verifyResult.plans.length === 2, "verify result published")
    assert.strictEqual(verifyResult.verify, env.Stores.quotaRequest().Get().verify, "verify result matches request")
    const settingsTree2 = page.render(viewObj)
    assert(hasText(settingsTree2, "✓"), "second verification result")

    env.state.locale = "en"
    const enTree = env.contributions.panels[0].render(viewObj, panelProps)
    assert(hasText(enTree, "GLM Quota"), "English panel title")
    const enTabs = findNode(enTree, function (node) {
      return node.type === "tabs"
    })
    assert(
      enTabs &&
        enTabs.props.items.some(function (item) {
          return item.label === "Overview"
        }),
      "English overview tab",
    )

    env.disposeWindow()
    env.disposeApp()
    console.log("SMOKE TEST OK")
  } finally {
    Module._load = originalLoad
  }
}

main().catch(function (error) {
  console.error("SMOKE TEST FAILED:", error)
  process.exit(1)
})
