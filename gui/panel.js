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
  if (plan.level) titleChildren.push(ui.badge({ key: "plan-level", text: plan.level, variant: "neutral" }))
  if (helpers.isLimitedOf(plan)) titleChildren.push(ui.badge({ key: "plan-limited", text: t("state.limited"), variant: "danger" }))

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

function chartScale(buckets, zh) {
  let max = 0
  for (let i = 0; i < buckets.length; i++) {
    const tokens = buckets[i] && typeof buckets[i].tokens === "number" ? buckets[i].tokens : 0
    if (tokens > max) max = tokens
  }
  let unit = 1
  let suffix = ""
  if (zh) {
    if (max >= 1e8) {
      unit = 1e8
      suffix = "亿"
    } else if (max >= 1e4) {
      unit = 1e4
      suffix = "万"
    }
  } else if (max >= 1e9) {
    unit = 1e9
    suffix = "B"
  } else if (max >= 1e6) {
    unit = 1e6
    suffix = "M"
  } else if (max >= 1e3) {
    unit = 1e3
    suffix = "K"
  }
  return { unit: unit, suffix: suffix }
}

const CHART_W = 350
const CHART_H = 100
const CHART_TOP = 6
const CHART_BOTTOM = 90

function round2(value) {
  return Math.round(value * 100) / 100
}

function smoothPath(points, closeArea) {
  if (points.length === 0) return ""
  let d = "M " + round2(points[0].x) + " " + round2(points[0].y)
  for (let i = 0; i < points.length - 1; i++) {
    const p0 = points[i - 1] || points[i]
    const p1 = points[i]
    const p2 = points[i + 1]
    const p3 = points[i + 2] || p2
    let c1x = p1.x + (p2.x - p0.x) / 6
    let c1y = p1.y + (p2.y - p0.y) / 6
    let c2x = p2.x - (p3.x - p1.x) / 6
    let c2y = p2.y - (p3.y - p1.y) / 6
    if (c1y < CHART_TOP) c1y = CHART_TOP
    if (c1y > CHART_BOTTOM) c1y = CHART_BOTTOM
    if (c2y < CHART_TOP) c2y = CHART_TOP
    if (c2y > CHART_BOTTOM) c2y = CHART_BOTTOM
    d +=
      " C " +
      round2(c1x) +
      " " +
      round2(c1y) +
      " " +
      round2(c2x) +
      " " +
      round2(c2y) +
      " " +
      round2(p2.x) +
      " " +
      round2(p2.y)
  }
  if (closeArea) {
    const last = points[points.length - 1]
    const first = points[0]
    d += " L " + round2(last.x) + " " + CHART_BOTTOM + " L " + round2(first.x) + " " + CHART_BOTTOM + " Z"
  }
  return d
}

function pointerIndex(event, count) {
  if (!event || event.inside === false) return -1
  let nx
  if (typeof event.nx === "number" && isFinite(event.nx)) {
    nx = event.nx
  } else if (typeof event.x === "number" && typeof event.width === "number" && event.width > 0) {
    nx = event.x / event.width
  } else {
    return -1
  }
  if (nx < 0) nx = 0
  if (nx > 0.999999) nx = 0.999999
  if (count <= 1) return 0
  return Math.min(count - 1, Math.floor(nx * count))
}

function lineChart(view, ui, state, buckets, hourTicks, chartKey) {
  if (!buckets || buckets.length === 0) return ui.box({ key: chartKey + "-empty", w: "full", h: 4 })
  const units = chartScale(buckets, state.zh)
  const labels = []
  const points = []
  let maxTokens = 0
  for (let i = 0; i < buckets.length; i++) {
    const bucket = buckets[i] || {}
    const tokens = typeof bucket.tokens === "number" && isFinite(bucket.tokens) ? bucket.tokens : 0
    if (tokens > maxTokens) maxTokens = tokens
    labels.push(helpers.tickLabel(bucket.time, hourTicks))
  }
  const maxValue = Math.max(maxTokens / units.unit, 0.0001) * 1.08
  for (let i = 0; i < buckets.length; i++) {
    const bucket = buckets[i] || {}
    const tokens = typeof bucket.tokens === "number" && isFinite(bucket.tokens) ? bucket.tokens : 0
    const value = tokens / units.unit
    const x = ((i + 0.5) / buckets.length) * CHART_W
    const y = CHART_BOTTOM - (value / maxValue) * (CHART_BOTTOM - CHART_TOP)
    points.push({ x: x, y: y })
  }

  let hovered = -1
  if (state.chartHover && state.chartHover.key === chartKey) {
    const index = state.chartHover.index
    if (typeof index === "number" && index >= 0 && index < buckets.length) hovered = index
  }

  const shapes = [
    { kind: "line", from: [0, CHART_TOP], to: [CHART_W, CHART_TOP], color: "border-weak", width: 1 },
    {
      kind: "line",
      from: [0, (CHART_TOP + CHART_BOTTOM) / 2],
      to: [CHART_W, (CHART_TOP + CHART_BOTTOM) / 2],
      color: "border-weak",
      width: 1,
    },
    { kind: "line", from: [0, CHART_BOTTOM], to: [CHART_W, CHART_BOTTOM], color: "border-weak", width: 1 },
    { kind: "path", d: smoothPath(points, true), fill: "accent-subtle" },
    { kind: "path", d: smoothPath(points, false), stroke: "accent", strokeWidth: 2.2, cap: "round", join: "round" },
  ]

  const bands = []
  for (let i = 0; i < buckets.length; i++) {
    if (i !== hovered) {
      bands.push(ui.box({ key: "chart-" + chartKey + "-band-" + i, grow: 1, minW: 0, h: 84 }))
      continue
    }
    const yPts = (points[i].y / CHART_H) * 84
    const dotTop = Math.max(0, Math.min(84 - 14, yPts - 7))
    const dotChildren = []
    if (dotTop > 0) dotChildren.push(ui.box({ key: "dot-spacer", w: 14, h: dotTop }))
    dotChildren.push(
      ui.box({ key: "dot-halo", w: 14, h: 14, radius: 7, fill: "accent-subtle" }, [
        ui.box({ key: "dot-core", w: 8, h: 8, radius: 4, fill: "accent", pin: { left: 3, top: 3 } }),
      ]),
    )
    bands.push(
      ui.box({ key: "chart-" + chartKey + "-band-" + i, grow: 1, minW: 0, h: 84 }, [
        ui.col({ key: "hover-guide", pin: { left: 0, top: 0, right: 0, bottom: 0 }, align: "center" }, [
          ui.box({ key: "guide-line", w: 1, h: 84, fill: "border-base", opacity: 0.65 }),
        ]),
        ui.col({ key: "hover-dot", pin: { left: 0, top: 0, right: 0, bottom: 0 }, align: "center" }, dotChildren),
      ]),
    )
  }

  const hoveredBucket = hovered >= 0 ? buckets[hovered] || {} : null
  const readout = ui.row(
    {
      key: "chart-" + chartKey + "-readout",
      w: "full",
      h: 14,
      gap: 6,
      align: "center",
      opacity: hovered >= 0 ? 1 : 0,
    },
    [
      ui.text(hovered >= 0 ? labels[hovered] : " ", { key: "chart-readout-label", size: 10, color: "text-weak" }),
      ui.text(" ", { grow: 1, size: 10, color: "text-weak" }),
      ui.text(
        hovered >= 0 ? helpers.formatTokens(typeof hoveredBucket.tokens === "number" ? hoveredBucket.tokens : 0, state.zh) : " ",
        { key: "chart-readout-value", size: 10, weight: "medium", color: "text-strong", tabular: true },
      ),
    ],
  )

  const canvas = ui.canvas({
    key: "chart-" + chartKey,
    w: "full",
    h: 84,
    viewBox: [CHART_W, CHART_H],
    shapes: shapes,
    cursor: "crosshair",
    onPointerMove: view.Handler(function (event) {
      const index = pointerIndex(event, buckets.length)
      if (state.onChartHover) state.onChartHover(chartKey, index)
    }),
    onPointerDown: view.Handler(function (event) {
      const index = pointerIndex(event, buckets.length)
      if (state.onChartHover) state.onChartHover(chartKey, index)
    }),
    onHover: view.Handler(function (event) {
      if (!event || event.entered === false) {
        if (state.onChartHover) state.onChartHover(chartKey, -1)
      }
    }),
  })

  const axis = ui.col({ key: "chart-" + chartKey + "-axis", w: 38, h: 84, gap: 0, pt: 5, pb: 8, justify: "between", align: "end" }, [
    ui.text(helpers.formatTokens(maxTokens, state.zh), { size: 10, color: "text-weaker", tabular: true }),
    ui.text(helpers.formatTokens(maxTokens / 2, state.zh), { size: 10, color: "text-weaker", tabular: true }),
    ui.text("0", { size: 10, color: "text-weaker", tabular: true }),
  ])

  const tickLabels = [ui.text(labels[0], { key: "tick-0", size: 10, color: "text-weaker" })]
  if (buckets.length > 2) {
    tickLabels.push(
      ui.text(labels[Math.floor((buckets.length - 1) / 2)], {
        key: "tick-mid",
        size: 10,
        color: "text-weaker",
      }),
    )
  }
  if (buckets.length > 1) {
    tickLabels.push(ui.text(labels[buckets.length - 1], { key: "tick-last", size: 10, color: "text-weaker" }))
  }

  const plot = ui.box({ key: "chart-" + chartKey + "-plot-area", grow: 1, minW: 0, h: 84, clip: true }, [
    canvas,
    ui.row(
      {
        key: "chart-" + chartKey + "-overlay",
        pin: { left: 0, top: 0, right: 0, bottom: 0 },
        h: 84,
        align: "stretch",
      },
      bands,
    ),
  ])

  return ui.col({ key: "chart-" + chartKey + "-wrap", w: "full", gap: 2 }, [
    readout,
    ui.row({ key: "chart-" + chartKey + "-plot", w: "full", gap: 6, align: "center" }, [axis, plot]),
    ui.row({ key: "chart-" + chartKey + "-ticks", w: "full", pl: 44, gap: 4, justify: "between" }, tickLabels),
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
    children.push(lineChart(view, ui, state, range.buckets || [], !!opts.hourTicks, opts.chartKey || "usage"))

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
      chartKey: "overview-today",
    }),
    usageSection(view, ui, state, state.t("section.7d"), snapshot.usage7d, {
      showModels: false,
      scope: state.t("usage.account"),
      chartKey: "overview-7d",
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
  let tabs = null
  if (state.snapshot && state.snapshot.status === "ok" && plans.length > 0) {
    const items = [{ id: "overview", label: t("tab.overview") }]
    for (let i = 0; i < plans.length; i++) {
      items.push({ id: "plan-" + i, label: helpers.planTabName(t, plans[i]) })
    }
    const activeId = activeTab >= 1 && activeTab <= plans.length ? "plan-" + (activeTab - 1) : "overview"
    tabs = ui.tabs({
      key: "quota-tabs",
      items: items,
      value: activeId,
      variant: "pill",
      size: "small",
      onChange: view.Handler(function (event) {
        const value = event && typeof event.value === "string" ? event.value : "overview"
        if (value === "overview") {
          state.onSelectTab(0)
          return
        }
        if (value.indexOf("plan-") === 0) {
          const index = parseInt(value.slice(5), 10)
          if (isFinite(index) && index >= 0 && index < plans.length) state.onSelectTab(index + 1)
        }
      }),
    })
  }

  const refresh = ui.iconButton({
    key: "quota-refresh",
    icon: "refresh",
    label: t("panel.refresh"),
    help: t("panel.refresh"),
    variant: "ghost",
    size: "small",
    disabled: state.busy,
    onPress: view.Handler(function () {
      state.onRefresh()
    }),
  })

  const headerChildren = [
    ui.row({ key: "quota-title", grow: 1, minW: 0, align: "center", justify: "start" }, [
      ui.text(t("panel.title"), { size: 14, weight: "semibold", color: "text-strong", truncate: true }),
    ]),
  ]
  if (tabs) {
    headerChildren.push(ui.row({ key: "quota-tabs", align: "center", justify: "center" }, [tabs]))
  }
  headerChildren.push(
    ui.row({ key: "quota-refresh-wrap", grow: 1, align: "center", justify: "end" }, [refresh]),
  )
  return ui.row({ key: "quota-header", w: "full", px: 12, py: 8, gap: 8, align: "center", wrap: false }, headerChildren)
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
        chartKey: "plan-" + activeTab + "-today",
      }),
    )
    body.push(
      usageSection(view, ui, state, state.t("section.7d"), selected.usage7d, {
        showModels: true,
        chartKey: "plan-" + activeTab + "-7d",
      }),
    )
    body.push(
      usageSection(view, ui, state, state.t("section.30d"), selected.usage30d, {
        showModels: true,
        chartKey: "plan-" + activeTab + "-30d",
      }),
    )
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
