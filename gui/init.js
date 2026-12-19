"use strict"

const plugin = require("@opencode/plugin")
const ui = require("@opencode/ui")
const view = require("./view")
const panel = require("./panel")
const settings = require("./settings")

const REFRESH_MS = 5 * 60 * 1000
const STALE_MS = 60 * 1000

module.exports = plugin.defineWindow((ctx) => {
  const Layout = ctx.GetService("Layout")
  const Store = ctx.GetService("Store")
  const I18n = ctx.GetService("I18n")
  const App = ctx.GetService("App")

  const settingsStore = Store.Value("guiSettings", { organization: "", project: "", planType: 0 })
  const requestStore = Store.Value("quotaRequest", { refresh: 0, verify: 0 })
  const snapshotStore = Store.Memory("snapshot", null)
  const busyStore = Store.Memory("busy", false)

  const tabSignal = ctx.CreateSignal()
  const chartHoverSignal = ctx.CreateSignal()
  const nowSignal = ctx.CreateSignal()
  const localeSignal = ctx.CreateSignal()

  let tab = 0
  let chartHover = { key: "", index: -1 }
  let nowMs = Date.now()
  let titleContribution = null

  function t(key, args) {
    return I18n.T(key, args)
  }

  function isZh() {
    let locale = ""
    if (App && typeof App.Locale === "function") locale = String(App.Locale() || "")
    if (!locale && I18n && typeof I18n.Locale === "function") {
      const info = I18n.Locale()
      locale = info && info.id ? String(info.id) : ""
    }
    return locale.toLowerCase().indexOf("zh") === 0
  }

  function refresh() {
    const req = requestStore.Get() || { refresh: 0, verify: 0 }
    requestStore.Set({ refresh: (req.refresh || 0) + 1, verify: req.verify || 0 })
  }

  function openPanel(sessionId) {
    if (typeof sessionId === "string" && sessionId) Layout.OpenPanel("quota", { sessionId: sessionId })
    else Layout.OpenPanel("quota")
  }

  function summaryText(headlines) {
    const parts = []
    for (let i = 0; i < headlines.length; i++) {
      const entry = headlines[i]
      parts.push(view.planTag(t, entry.plan) + " " + Math.round(entry.percentage) + "%")
    }
    return parts.join(" · ")
  }

  function renderPanel(viewObj) {
    return panel.renderPanel(viewObj, ui, {
      version: [
        snapshotStore.Version(),
        busyStore.Version(),
        settingsStore.Version(),
        tabSignal.Version(),
        chartHoverSignal.Version(),
        nowSignal.Version(),
        localeSignal.Version(),
      ].join("|"),
      t: t,
      zh: isZh(),
      snapshot: snapshotStore.Get(),
      busy: !!busyStore.Get(),
      now: nowMs,
      tab: tab,
      chartHover: chartHover,
      onChartHover: function (key, index) {
        const nextIndex = typeof index === "number" && index >= 0 ? index : -1
        if (chartHover.key === key && chartHover.index === nextIndex) return
        chartHover.key = key
        chartHover.index = nextIndex
        chartHoverSignal.Fire()
      },
      onSelectTab: function (index) {
        tab = index
        chartHover.key = ""
        chartHover.index = -1
        tabSignal.Fire()
      },
      onRefresh: refresh,
    })
  }

  ctx.AddPanel({
    id: "quota",
    title: t("panel.title"),
    description: t("panel.description"),
    icon: "status",
    order: 20,
    width: view.PANEL_WIDTH,
    pane: "side",
    // The Plugin menu item below is the single + menu entry (with live plan percentages).
    launcher: false,
    mobile: { title: t("panel.title"), order: 20, kind: "drawer", icon: "status" },
    render: renderPanel,
    onFocus: function () {
      const snapshot = snapshotStore.Get()
      if (!snapshot || !snapshot.fetchedAt || Date.now() - snapshot.fetchedAt > STALE_MS) refresh()
    },
  })

  titleContribution = ctx.AddTitlebarItem({
    id: "quota",
    show: function () {
      const snapshot = snapshotStore.Get()
      const busy = !!busyStore.Get()
      const headlines = view.planHeadlines(snapshot)
      if (headlines.length === 0) {
        if (busy && !snapshot) {
          return { label: t("pill.loading"), title: t("panel.title"), icon: "status", busy: true }
        }
        return undefined
      }
      const label =
        headlines.length === 1
          ? t("pill.label", { pct: Math.round(headlines[0].percentage) })
          : t("pill.labelMulti", { items: summaryText(headlines) })
      return { label: label, title: t("panel.title"), icon: "status", busy: busy }
    },
    run: function () {
      openPanel()
    },
  })

  ctx.AddMenuItem({
    menu: "session.panel",
    id: "open",
    title: t("menu.open"),
    icon: "status",
    order: 20,
    detail: function () {
      const headlines = view.planHeadlines(snapshotStore.Get())
      if (headlines.length === 0) return undefined
      if (headlines.length === 1) return t("state.usedPct", { pct: Math.round(headlines[0].percentage) })
      return summaryText(headlines)
    },
    opened: function (sessionId) {
      return Layout.PanelState("quota", sessionId) !== "closed"
    },
    run: function (target) {
      const sessionId = typeof target === "string" && target ? target : undefined
      openPanel(sessionId)
    },
  })

  const settingsController = settings.createSettingsController(ctx, ui)
  ctx.AddSettingsPage({
    id: "quota",
    title: t("settings.title"),
    description: t("settings.description"),
    icon: "status",
    entries: [
      { id: "quota-org", title: t("settings.org"), description: t("settings.org.hint"), keywords: "glm quota org organization" },
      {
        id: "quota-project",
        title: t("settings.project"),
        description: t("settings.project.hint"),
        keywords: "glm quota project",
      },
      {
        id: "quota-plantype",
        title: t("settings.planType"),
        description: t("settings.planType.hint"),
        keywords: "glm quota plan type",
      },
      {
        id: "quota-org-page",
        title: t("settings.org.pageTitle"),
        description: t("settings.org.pageHint"),
        keywords: "glm quota console organization page",
      },
      {
        id: "quota-version",
        title: t("settings.version.label"),
        description: t("settings.version.title"),
        keywords: "glm quota version",
      },
    ],
    render: function (viewObj) {
      return settingsController.render(viewObj)
    },
  })

  I18n.Changed.Connect(function () {
    localeSignal.Fire()
    if (titleContribution) titleContribution.Refresh()
  })
  snapshotStore.Changed.Connect(function () {
    if (titleContribution) titleContribution.Refresh()
  })
  busyStore.Changed.Connect(function () {
    if (titleContribution) titleContribution.Refresh()
  })
  settingsStore.Changed.Connect(function () {
    if (titleContribution) titleContribution.Refresh()
  })

  const tickTimer = setInterval(function () {
    nowMs = Date.now()
    nowSignal.Fire()
  }, 1000)
  const refreshTimer = setInterval(function () {
    refresh()
  }, REFRESH_MS)

  function cleanup() {
    clearInterval(tickTimer)
    clearInterval(refreshTimer)
  }
  if (ctx.Disposing && typeof ctx.Disposing.Connect === "function") ctx.Disposing.Connect(cleanup)
})
