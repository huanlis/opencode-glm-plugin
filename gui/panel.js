"use strict"

const helpers = require("./view")

function card(ui, children) {
  return ui.col(
    { w: "full", pad: 12, gap: 8, fill: "surface-1", border: "border-weak", borderWidth: 1, radius: 8 },
    children,
  )
}

function progressBar(ui, pct, color, height) {
  const value = pct === undefined ? 0 : Math.min(100, Math.max(0, pct))
  const children = []
  if (value > 0) {
    children.push(ui.box({ w: String(value) + "%", h: height, fill: color, radius: height / 2 }))
  }
  return ui.box({ w: "full", h: height, fill: "surface-3", radius: height / 2, clip: height / 2 }, children)
}

function statusCard(view, ui, state, kind, message) {
  const t = state.t
  let title = t("state.error")
  if (kind === "loading") title = t("state.loading")
  else if (kind === "no-key") title = t("state.noKey")
  else if (kind === "empty") title = t("state.empty")
  const hint = kind === "no-key" ? t("state.noKeyHint") : kind === "empty" ? t("state.emptyHint") : undefined
  const children = [
    ui.text(title, { size: 13, weight: "semibold", color: kind === "error" ? "status-danger" : "text-strong" }),
  ]
  if (message) children.push(ui.text(String(message), { size: 12, color: "text-weak" }))
  if (hint) children.push(ui.text(hint, { size: 12, color: "text-weak" }))
  return card(ui, children)
}

function planStatus(view, ui, state, plan) {
  const t = state.t
  const title = plan.status === "empty" ? t("state.empty") : t("state.error")
  const children = [ui.text(title, { size: 12, weight: "semibold", color: plan.status === "error" ? "status-danger" : "text-base" })]
  if (plan.message) children.push(ui.text(String(plan.message), { size: 11, color: "text-weak" }))
  if (plan.hint) children.push(ui.text(t("state.emptyHint"), { size: 11, color: "text-weak" }))
  return ui.col({ w: "full", gap: 4 }, children)
}

function amountsText(t, limit, zh) {
  const pct = limit.percentage
  if (limit.currentValue !== undefined && limit.usage !== undefined && limit.usage > 0) {
    return t("state.used") + " " + helpers.formatTokens(limit.currentValue, zh) + " / " + helpers.formatTokens(limit.usage, zh)
  }
  if (limit.remaining !== undefined && limit.usage !== undefined && limit.usage > 0) {
    return t("state.remaining") + " " + helpers.formatTokens(limit.remaining, zh)
  }
  if (pct !== undefined) return t("state.freePct", { pct: 100 - Math.round(pct) })
  return ""
}

function limitRow(view, ui, state, limit, now) {
  const t = state.t
  const pct = limit.percentage
  const color = helpers.tierColor(helpers.tierOf(pct)) || "accent"
  const reset =
    limit.nextResetTime !== undefined
      ? t("state.resetIn", { time: helpers.formatCountdown(limit.nextResetTime - now, state.zh) })
      : undefined
  return ui.col({ w: "full", gap: 4 }, [
    ui.row({ w: "full", gap: 6, align: "center" }, [
      ui.text(t("limit." + limit.kind), { grow: 1, size: 12, color: "text-base" }),
      ui.text(pct !== undefined ? t("state.usedPct", { pct: Math.round(pct) }) : "—", {
        size: 12,
        weight: "medium",
        color: pct !== undefined ? color : "text-weak",
        tabular: true,
      }),
    ]),
    progressBar(ui, pct, color, 6),
    ui.row({ w: "full", gap: 6, align: "center" }, [
      ui.text(amountsText(t, limit, state.zh) || " ", { grow: 1, size: 11, color: "text-weak" }),
      reset ? ui.text(reset, { size: 11, color: "text-weak" }) : null,
    ]),
  ])
}

function planCard(view, ui, state, plan, now) {
  const t = state.t
  const titleChildren = [
    ui.text(helpers.planTitle(t, plan), { size: 13, weight: "semibold", color: "text-strong" }),
  ]
  if (plan.level) titleChildren.push(ui.pill({ text: plan.level, tone: "accent" }))
  if (helpers.isLimitedOf(plan)) titleChildren.push(ui.pill({ text: t("state.limited"), tone: "danger" }))

  const children = [ui.row({ w: "full", gap: 6, align: "center", wrap: true }, titleChildren)]
  if (plan.status === "ok") {
    const limits = plan.limits || []
    for (let i = 0; i < limits.length; i++) children.push(limitRow(view, ui, state, limits[i], now))
  } else {
    children.push(planStatus(view, ui, state, plan))
  }
  return card(ui, children)
}

function donut(view, ui, state, plan, index) {
  const t = state.t
  const pct = helpers.primaryPercentageOf(plan)
  const color = pct !== undefined ? helpers.tierColor(helpers.tierOf(pct)) || "accent" : "surface-4"
  const percentage = pct === undefined ? 0 : Math.min(100, Math.max(0, pct))
  return ui.col({ key: "donut-" + index, w: 96, align: "center", gap: 6 }, [
    ui.box({ w: 64, h: 64 }, [
      ui.progressCircle({
        percentage: percentage,
        appearance: "indicator",
        size: 64,
        strokeWidth: 3,
        progress: color,
        track: "surface-3",
      }),
      ui.col(
        {
          pin: { left: 0, top: 0, right: 0, bottom: 0 },
          align: "center",
          justify: "center",
        },
        [
          ui.text(pct !== undefined ? Math.round(pct) + "%" : "—", {
            size: 13,
            weight: "semibold",
            color: "text-strong",
            tabular: true,
          }),
        ],
      ),
    ]),
    ui.text(helpers.planTitle(t, plan), { size: 11, color: "text-weak", maxW: 92, truncate: true }),
  ])
}

function modelRow(view, ui, state, model, total, index) {
  const pct = total > 0 ? Math.max(2, (model.tokens / total) * 100) : 0
  return ui.col({ key: "model-" + index + "-" + model.name, w: "full", gap: 2 }, [
    ui.row({ w: "full", gap: 6, align: "center" }, [
      ui.text(model.name, { grow: 1, size: 11, color: "text-weak", truncate: true }),
      ui.text(helpers.formatTokens(model.tokens, state.zh), { size: 11, color: "text-weaker", tabular: true }),
    ]),
    progressBar(ui, pct, "accent", 3),
  ])
}

function barChart(view, ui, state, buckets, hourTicks) {
  if (!buckets || buckets.length === 0) return ui.box({ w: "full", h: 4 })
  let max = 1
  for (let i = 0; i < buckets.length; i++) {
    if (buckets[i].tokens > max) max = buckets[i].tokens
  }
  const bars = []
  for (let i = 0; i < buckets.length; i++) {
    const bucket = buckets[i]
    const height = bucket.tokens > 0 ? Math.max(3, Math.round((bucket.tokens / max) * 72)) : 1
    bars.push(
      ui.col(
        {
          key: "bar-" + i,
          grow: 1,
          minW: 1,
          h: 76,
          justify: "end",
          align: "stretch",
          help: bucket.time + " · " + helpers.formatTokens(bucket.tokens, state.zh),
        },
        [
          ui.box({
            w: "full",
            h: height,
            fill: bucket.tokens > 0 ? "accent" : "surface-4",
            radius: 2,
          }),
        ],
      ),
    )
  }

  const n = buckets.length
  const labels = [
    ui.text(helpers.tickLabel(buckets[0].time, hourTicks), { size: 10, color: "text-weaker" }),
  ]
  if (n > 2) {
    labels.push(
      ui.text(helpers.tickLabel(buckets[Math.floor((n - 1) / 2)].time, hourTicks), { size: 10, color: "text-weaker" }),
    )
  }
  if (n > 1) {
    labels.push(ui.text(helpers.tickLabel(buckets[n - 1].time, hourTicks), { size: 10, color: "text-weaker" }))
  }

  return ui.col({ w: "full", gap: 4 }, [
    ui.row({ w: "full", h: 76, gap: 2, align: "end", justify: "start" }, bars),
    ui.row({ w: "full", gap: 4, justify: "between" }, labels),
  ])
}

function usageSection(view, ui, state, title, range, options) {
  const t = state.t
  const opts = options || {}
  const has = !!range && range.totalTokens > 0
  const byDay = !!range && range.granularity === "daily"
  const headerChildren = [ui.text(title, { grow: 1, size: 12, weight: "semibold", color: "text-strong" })]
  if (has) {
    const prefix = opts.scope ? opts.scope + " · " : ""
    headerChildren.push(ui.text(prefix + t(byDay ? "chart.byDay" : "chart.byHour"), { size: 11, color: "text-weak" }))
  }
  const children = [ui.row({ w: "full", gap: 6, align: "center" }, headerChildren)]

  if (!has) {
    children.push(ui.text(t("usage.empty"), { size: 12, color: "text-weak" }))
  } else {
    const totals = [
      ui.col({ gap: 1 }, [
        ui.metric({
          value: range.totalTokens,
          text: helpers.formatTokens(range.totalTokens, state.zh),
          size: 16,
          weight: "semibold",
          color: "text-strong",
        }),
        ui.text(t("usage.tokens"), { size: 11, color: "text-weak" }),
      ]),
    ]
    if (range.cacheHitRate !== undefined) {
      const rate = Math.round(range.cacheHitRate * 100)
      totals.push(
        ui.col({ gap: 1 }, [
          ui.metric({ value: rate, text: rate + "%", size: 16, weight: "semibold", color: "text-strong" }),
          ui.text(t("usage.cacheRate"), { size: 11, color: "text-weak" }),
        ]),
      )
    }
    children.push(ui.row({ w: "full", gap: 18, align: "end" }, totals))
    children.push(barChart(view, ui, state, range.buckets || [], !!opts.hourTicks))

    const models = range.models || []
    if (opts.showModels !== false && models.length > 0) {
      const modelChildren = [ui.text(t("usage.models"), { size: 11, weight: "medium", color: "text-weak" })]
      const limit = Math.min(5, models.length)
      for (let i = 0; i < limit; i++) {
        modelChildren.push(modelRow(view, ui, state, models[i], range.totalTokens, i))
      }
      children.push(ui.col({ w: "full", gap: 6 }, modelChildren))
    }
  }
  return card(ui, children)
}

function overviewCard(view, ui, state, snapshot) {
  const t = state.t
  const plans = snapshot.plans || []
  const donuts = []
  for (let i = 0; i < plans.length; i++) donuts.push(donut(view, ui, state, plans[i], i))
  return ui.col(
    { w: "full", pad: 12, gap: 8, fill: "surface-1", border: "border-weak", borderWidth: 1, radius: 8 },
    [
      ui.text(t("section.quota"), { size: 12, weight: "semibold", color: "text-weak" }),
      ui.row({ w: "full", gap: 16, wrap: true, justify: "center", align: "start" }, donuts),
    ],
  )
}

function renderOverview(view, ui, state, snapshot) {
  return [
    overviewCard(view, ui, state, snapshot),
    usageSection(view, ui, state, state.t("section.today"), snapshot.usageToday, {
      hourTicks: true,
      showModels: false,
      scope: state.t("usage.account"),
    }),
    usageSection(view, ui, state, state.t("section.7d"), snapshot.usage7d, {
      showModels: false,
      scope: state.t("usage.account"),
    }),
  ]
}

function renderFoot(ui, state, fetchedAt) {
  return ui.text(state.t("foot.updated", { time: helpers.formatClock(fetchedAt) }) + " · " + state.t("foot.auto"), {
    size: 10,
    color: "text-weaker",
  })
}

function renderHeader(view, ui, state, plans, activeTab) {
  const t = state.t
  const tabs = []
  if (state.snapshot && state.snapshot.status === "ok" && plans.length > 0) {
    tabs.push(
      ui.button({
        key: "tab-overview",
        text: t("tab.overview"),
        size: "small",
        variant: activeTab === 0 ? "primary" : "ghost",
        pressed: activeTab === 0,
        onPress: view.Handler(function () {
          state.onSelectTab(0)
        }),
      }),
    )
    for (let i = 0; i < plans.length; i++) {
      const index = i + 1
      tabs.push(
        ui.button({
          key: "tab-plan-" + i,
          text: helpers.planTabName(t, plans[i]),
          size: "small",
          variant: activeTab === index ? "primary" : "ghost",
          pressed: activeTab === index,
          onPress: view.Handler(function () {
            state.onSelectTab(index)
          }),
        }),
      )
    }
  }

  const left = ui.row({ grow: 1, align: "center", justify: "start" }, [
    ui.text(t("panel.title"), { size: 14, weight: "semibold", color: "text-strong" }),
  ])
  const right = ui.row({ grow: 1, align: "center", justify: "end" }, [
    ui.iconButton({
      icon: "refresh",
      label: t("panel.refresh"),
      help: t("panel.refresh"),
      variant: "ghost",
      size: "small",
      disabled: state.busy,
      onPress: view.Handler(function () {
        state.onRefresh()
      }),
    }),
  ])

  const headerChildren = [left]
  if (tabs.length > 0) {
    headerChildren.push(ui.row({ gap: 4, align: "center", justify: "center", wrap: true }, tabs))
  }
  headerChildren.push(right)
  return ui.row({ w: "full", px: 12, py: 10, gap: 8, align: "center" }, headerChildren)
}

function build(view, ui, state) {
  const snapshot = state.snapshot
  const plans = snapshot && snapshot.plans ? snapshot.plans : []
  let activeTab = state.tab || 0
  if (activeTab < 0 || activeTab > plans.length) activeTab = 0
  const selected = activeTab >= 1 ? plans[activeTab - 1] : undefined

  const body = []
  if (!snapshot) {
    body.push(statusCard(view, ui, state, "loading", undefined))
  } else if (snapshot.status !== "ok") {
    body.push(statusCard(view, ui, state, snapshot.status, snapshot.message))
  } else if (selected) {
    body.push(planCard(view, ui, state, selected, state.now))
    body.push(
      usageSection(view, ui, state, state.t("section.today"), selected.usageToday, {
        hourTicks: true,
        showModels: true,
      }),
    )
    body.push(usageSection(view, ui, state, state.t("section.7d"), selected.usage7d, { showModels: true }))
    body.push(usageSection(view, ui, state, state.t("section.30d"), selected.usage30d, { showModels: true }))
    body.push(renderFoot(ui, state, snapshot.fetchedAt))
  } else {
    const overview = renderOverview(view, ui, state, snapshot)
    for (let i = 0; i < overview.length; i++) body.push(overview[i])
    body.push(renderFoot(ui, state, snapshot.fetchedAt))
  }

  return ui.col({ w: "full", h: "full", fill: "bg-base" }, [
    renderHeader(view, ui, state, plans, activeTab),
    ui.divider({}),
    ui.col({ w: "full", grow: 1, scrollY: true, px: 12, py: 10, gap: 10 }, body),
  ])
}

function renderPanel(viewObj, ui, state) {
  return viewObj.Memo("opencode-glm-quota-panel", state.version, function () {
    return build(viewObj, ui, state)
  })
}

module.exports = {
  renderPanel: renderPanel,
}
