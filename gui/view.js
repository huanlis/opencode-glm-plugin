"use strict"

/** Pure view helpers shared by the window shell, the panel and the settings page. */

var PANEL_WIDTH = 340

function tierOf(percentage) {
  if (percentage === undefined || percentage === null) return undefined
  if (percentage >= 95) return "danger"
  if (percentage >= 80) return "warn"
  return "ok"
}

/** Semantic color token for a tier. */
function tierColor(tier) {
  if (tier === "danger") return "status-danger"
  if (tier === "warn") return "status-warning"
  if (tier === "ok") return "status-success"
  return undefined
}

/** The card title of a plan: the user's label wins, else a name from its type. */
function planTitle(t, plan) {
  if (plan && plan.label) return plan.label
  if (plan && plan.planType === 1) return t("plan.personal")
  if (plan && plan.planType === 2) return t("plan.team")
  return t("plan.unnamed")
}

/** The short name for the pill and menu, resolved like planTitle. */
function planTag(t, plan) {
  if (plan && plan.label) return plan.label
  if (plan && plan.planType === 1) return t("plan.tagPersonal")
  if (plan && plan.planType === 2) return t("plan.tagTeam")
  return t("plan.tagOther")
}

/** The tab label of a plan. */
function planTabName(t, plan) {
  if (plan && plan.label) return plan.label
  if (plan && plan.planType === 1) return t("tab.personal")
  if (plan && plan.planType === 2) return t("tab.team")
  return t("plan.tagOther")
}

/** Headlines for the pill and the + menu: one entry per ok plan, in snapshot order. */
function planHeadlines(snapshot) {
  var headlines = []
  var plans = snapshot && snapshot.plans ? snapshot.plans : []
  for (var i = 0; i < plans.length; i++) {
    var plan = plans[i]
    var percentage = primaryPercentageOf(plan)
    if (percentage !== undefined) headlines.push({ plan: plan, percentage: percentage })
  }
  return headlines
}

/**
 * A plan's headline percentage: the first limit that reports one, preferring
 * the 5-hour window, then credit windows, then anything else.
 */
function primaryPercentageOf(plan) {
  if (!plan || plan.status !== "ok" || !plan.limits) return undefined
  var order = ["tokens-5h", "credit-5h", "credit-week", "credit-month", "time-month", "other"]
  for (var i = 0; i < order.length; i++) {
    var kind = order[i]
    for (var j = 0; j < plan.limits.length; j++) {
      var limit = plan.limits[j]
      if (limit.kind === kind && limit.percentage !== undefined) return limit.percentage
    }
  }
  for (var k = 0; k < plan.limits.length; k++) {
    if (plan.limits[k].percentage !== undefined) return plan.limits[k].percentage
  }
  return undefined
}

/** Whether a plan has run out of any window. */
function isLimitedOf(plan) {
  if (!plan || !plan.limits) return false
  return plan.limits.some(function (limit) {
    return (limit.percentage || 0) >= 100
  })
}

/** Humanizes token counts per locale: 万/亿 for zh, K/M/B otherwise. */
function formatTokens(value, zh) {
  if (typeof value !== "number" || !isFinite(value)) return "0"
  if (zh) {
    if (value >= 1e8) return strip(value / 1e8) + " 亿"
    if (value >= 1e4) return strip(value / 1e4) + " 万"
    return String(Math.round(value))
  }
  if (value >= 1e9) return strip(value / 1e9) + "B"
  if (value >= 1e6) return strip(value / 1e6) + "M"
  if (value >= 1e3) return strip(value / 1e3) + "K"
  return String(Math.round(value))
}

function strip(value) {
  return value >= 100 ? String(Math.round(value)) : value.toFixed(1).replace(/\.0$/, "")
}

/** Humanizes a duration for the reset countdown, in whole units. */
function formatCountdown(ms, zh) {
  if (ms <= 0) return zh ? "即将重置" : "any moment"
  var minutes = Math.round(ms / 60000)
  if (minutes < 60) return zh ? Math.max(1, minutes) + " 分钟" : Math.max(1, minutes) + " min"
  var hours = Math.round(minutes / 60)
  if (hours < 48) return zh ? hours + " 小时" : hours + " h"
  var days = Math.round(hours / 24)
  return zh ? days + " 天" : days + " d"
}

function pad2(value) {
  return value < 10 ? "0" + value : String(value)
}

function formatClock(at) {
  var date = new Date(at)
  return pad2(date.getHours()) + ":" + pad2(date.getMinutes())
}

/** Hour ticks read "2026-11-22 13:00" as "13:00"; day ticks as "11/22". */
function tickLabel(time, hourTicks) {
  var text = String(time || "")
  if (hourTicks) {
    var hour = text.slice(11, 16)
    if (hour) return hour
  }
  return shortDate(text)
}

/** "2026-11-16 00:00" -> "11/16". */
function shortDate(time) {
  var day = String(time || "").slice(5, 10)
  return day.indexOf("-") >= 0 ? day.replace("-", "/") : day
}

module.exports = {
  PANEL_WIDTH: PANEL_WIDTH,
  tierOf: tierOf,
  tierColor: tierColor,
  planTitle: planTitle,
  planTag: planTag,
  planTabName: planTabName,
  planHeadlines: planHeadlines,
  primaryPercentageOf: primaryPercentageOf,
  isLimitedOf: isLimitedOf,
  formatTokens: formatTokens,
  formatCountdown: formatCountdown,
  formatClock: formatClock,
  tickLabel: tickLabel,
  shortDate: shortDate,
}
