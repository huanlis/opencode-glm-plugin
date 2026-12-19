"use strict"

/**
 * BigModel (GLM Coding Plan) usage endpoints and response shapes.
 * Pure CommonJS: network and credential reads are injected by app.js.
 */

var ZHIPU_BASE = "https://open.bigmodel.cn"
var ZAI_BASE = "https://api.z.ai"
/** Provider ids in auth.json whose key talks to the GLM coding plan. */
var PROVIDER_IDS = ["zhipuai-coding-plan", "zai-coding-plan", "zai-coding-cn"]
var PROVIDER_PATTERN = /z(ai|hipu)/i
var ENV_NAMES = [
  "GLM_API_KEY",
  "ZHIPU_CODING_PLAN_API_KEY",
  "ZHIPUAI_CODING_PLAN_API_KEY",
  "ZAI_CODING_CN_API_KEY",
]

function trimString(value) {
  return typeof value === "string" && value.trim() ? value.trim() : undefined
}

function num(value) {
  return typeof value === "number" && isFinite(value) ? value : undefined
}

function copyInto(target, source) {
  for (var key in source) {
    if (Object.prototype.hasOwnProperty.call(source, key)) target[key] = source[key]
  }
  return target
}

/** Reads the plugin entry's options loosely, so a malformed entry never throws. */
function readOptions(raw) {
  if (!raw || typeof raw !== "object") return {}
  var str = trimString
  var plans = Array.isArray(raw.plans)
    ? raw.plans
        .map(function (entry) {
          if (!entry || typeof entry !== "object") return undefined
          return {
            label: str(entry.label),
            planType: num(entry.planType),
            organization: str(entry.organization),
            project: str(entry.project),
          }
        })
        .filter(function (plan) {
          return plan !== undefined
        })
    : undefined
  return {
    apiKey: str(raw.apiKey),
    baseUrl: str(raw.baseUrl),
    organization: str(raw.organization),
    project: str(raw.project),
    planType: num(raw.planType),
    plans: plans && plans.length > 0 ? plans : undefined,
  }
}

/**
 * Key resolution: plugin options, then environment, then OpenCode's auth.json.
 * `external` is `{ envKey?: string, auth?: { key: string, provider: string } }`.
 */
function resolveConfig(options, external) {
  var ext = external || {}
  var envKey = trimString(ext.envKey)
  var auth = ext.auth && trimString(ext.auth.key) ? ext.auth : undefined
  var apiKey = options.apiKey || envKey || (auth ? trimString(auth.key) : undefined)
  if (!apiKey) return { error: "no-key" }

  var provider
  if (!options.apiKey && !envKey && auth) provider = auth.provider
  var baseUrl = options.baseUrl
  if (!baseUrl) {
    baseUrl = provider && provider.indexOf("zai") === 0 && provider.indexOf("hipu") < 0 ? ZAI_BASE : ZHIPU_BASE
  }

  return {
    baseUrl: String(baseUrl).replace(/\/+$/, ""),
    apiKey: apiKey,
    organization: options.organization,
    project: options.project,
    planType: options.planType,
  }
}

/**
 * Where the API key comes from, for the settings page to display. Only the
 * source is reported, never the key itself.
 */
function keyInfo(rawOptions, external) {
  var options = readOptions(rawOptions)
  if (options.apiKey) return { present: true, source: "options" }
  var ext = external || {}
  if (trimString(ext.envKey)) return { present: true, source: "env" }
  if (ext.auth && trimString(ext.auth.key)) {
    return { present: true, source: "auth", provider: ext.auth.provider }
  }
  return { present: false, source: "none" }
}

/**
 * Layers the settings page's values on top of the file options, field by
 * field: an empty GUI field inherits the file value. A file `plans` array
 * manages plans itself, so the three context fields are not overridden.
 */
function withGuiOverrides(rawOptions, gui) {
  var options = readOptions(rawOptions)
  if (options.plans && options.plans.length > 0) return options
  var g = gui || {}
  return {
    apiKey: options.apiKey,
    baseUrl: options.baseUrl,
    plans: options.plans,
    organization: trimString(g.organization) || options.organization,
    project: trimString(g.project) || options.project,
    planType: g.planType || options.planType,
  }
}

/** Finds the first GLM coding-plan credential entry in a parsed auth.json object. */
function pickAuthEntry(entries) {
  if (!entries || typeof entries !== "object") return undefined
  var ids = PROVIDER_IDS.concat(Object.keys(entries))
  var seen = {}
  for (var i = 0; i < ids.length; i++) {
    var id = ids[i]
    if (seen[id]) continue
    seen[id] = true
    var entry = entries[id]
    var key = entry && typeof entry === "object" && typeof entry.key === "string" ? entry.key.trim() : ""
    if (key && (PROVIDER_IDS.indexOf(id) >= 0 || PROVIDER_PATTERN.test(id))) {
      return { key: key, provider: id }
    }
  }
  return undefined
}

/** A plan to query: `explicit` ones stay in the snapshot even when empty or failed. */
/**
 * Plans to fetch. An explicit `plans` list wins; otherwise auto-discovery asks
 * for the configured type first, then both standard types, and - only when no
 * type is configured - one parameter-less request as a fallback for servers
 * that reject the parameter.
 */
function planQueries(options) {
  if (options.plans) {
    return options.plans.map(function (plan) {
      return {
        label: plan.label,
        planType: plan.planType,
        organization: plan.organization,
        project: plan.project,
        explicit: true,
      }
    })
  }
  var types = [1, 2]
  if (options.planType !== undefined && options.planType !== 1 && options.planType !== 2) types.unshift(options.planType)
  if (options.planType === undefined) types.push(undefined)
  var seen = {}
  var queries = []
  for (var i = 0; i < types.length; i++) {
    var planType = types[i]
    var key = planType === undefined ? "none" : String(planType)
    if (seen[key]) continue
    seen[key] = true
    queries.push({ planType: planType, explicit: planType !== undefined && planType === options.planType })
  }
  return queries
}

function EmptyQuotaError() {
  this.name = "EmptyQuotaError"
  this.message = "no quota limits in response"
}
EmptyQuotaError.prototype = Object.create(Error.prototype)
EmptyQuotaError.prototype.constructor = EmptyQuotaError

function pad(n) {
  return n < 10 ? "0" + n : String(n)
}

/** The endpoints take local time as `yyyy-MM-dd HH:mm:ss`. */
function formatLocal(date) {
  return (
    date.getFullYear() +
    "-" +
    pad(date.getMonth() + 1) +
    "-" +
    pad(date.getDate()) +
    " " +
    pad(date.getHours()) +
    ":" +
    pad(date.getMinutes()) +
    ":" +
    pad(date.getSeconds())
  )
}

function parseBody(response) {
  if (response && response.json !== undefined) return response.json
  if (response && typeof response.text === "string" && response.text) {
    try {
      return JSON.parse(response.text)
    } catch (cause) {
      return undefined
    }
  }
  return undefined
}

async function getJson(config, url, deps) {
  var headers = {
    Authorization: config.apiKey,
    "Content-Type": "application/json",
    "Accept-Language": "zh-CN,zh;q=0.9,en;q=0.8",
  }
  if (config.organization) headers["bigmodel-organization"] = config.organization
  if (config.project) headers["bigmodel-project"] = config.project

  var response = await deps.request(url, headers)
  var body = parseBody(response)

  if (!response || !response.ok) {
    var status = response ? response.status : 0
    var fallback = status ? "HTTP " + status : response && response.error ? String(response.error) : "request failed"
    throw new Error(body && body.msg ? body.msg : fallback)
  }
  if (!body || body.success === false || (typeof body.code === "number" && body.code !== 200)) {
    throw new Error(body && body.msg ? body.msg : "unexpected response")
  }
  return body.data
}

/** `/api/monitor/usage/quota/limit`: every window the plan meters. */
async function fetchQuota(config, deps) {
  var query = config.planType === undefined ? "" : "?type=" + config.planType
  var data = await getJson(config, config.baseUrl + "/api/monitor/usage/quota/limit" + query, deps)
  var raw = data && Array.isArray(data.limits) ? data.limits : []
  if (raw.length === 0) throw new EmptyQuotaError()

  var limits = raw.map(function (entry, index) {
    return toLimit(entry, index)
  })
  var level = data && typeof data.level === "string" ? data.level : undefined
  var fingerprint =
    (level || "-") +
    "|" +
    raw
      .map(function (entry) {
        return String(entry.type) + "|" + String(entry.unit) + "|" + String(entry.number)
      })
      .sort()
      .join(",")
  return { level: level, limits: limits, fingerprint: fingerprint }
}

function toLimit(entry, index) {
  var type = typeof entry.type === "string" ? entry.type : ""
  var unit = typeof entry.unit === "number" ? entry.unit : undefined
  var usage = num(entry.usage)
  var current = num(entry.currentValue)
  var remaining = num(entry.remaining)
  var reported = num(entry.percentage)
  var percentage = reported !== undefined ? reported : usage && usage > 0 && current !== undefined ? (current / usage) * 100 : undefined

  var kind = "other"
  if (type === "TOKENS_LIMIT") kind = "tokens-5h"
  else if (type === "CREDIT_LIMIT") kind = unit === 6 ? "credit-week" : unit === 5 ? "credit-month" : "credit-5h"
  else if (type === "TIME_LIMIT") kind = "time-month"

  return {
    id: (type || "limit") + "-" + (unit === undefined ? "x" : unit) + "-" + index,
    kind: kind,
    percentage: percentage,
    usage: usage,
    currentValue: current,
    remaining: remaining,
    nextResetTime: num(entry.nextResetTime),
  }
}

/**
 * The usage endpoint's plan selector: 1 personal, 3 team. 2 is the enterprise
 * aggregate and only answers for the main account, so it is never used.
 */
function usageTypeOf(planType) {
  return planType === 2 ? 3 : 1
}

/** `/api/monitor/token-usage/usage-detail`: one plan's tokens, per model, day or hour buckets. */
async function fetchUsageBetween(config, start, end, deps) {
  var query =
    "startTime=" +
    encodeURIComponent(formatLocal(start)) +
    "&endTime=" +
    encodeURIComponent(formatLocal(end)) +
    "&type=" +
    usageTypeOf(config.planType) +
    "&usageType=MODEL"
  var data = await getJson(config, config.baseUrl + "/api/monitor/token-usage/usage-detail?" + query, deps)

  var usage = (data && data.modelUsage) || {}
  var times = Array.isArray(usage.xTime) ? usage.xTime : []
  var details = Array.isArray(usage.modelDataList) ? usage.modelDataList : []

  // One total per bucket, the sum across models.
  var summed = new Array(times.length).fill(0)
  for (var i = 0; i < details.length; i++) {
    var detail = details[i] || {}
    var series = Array.isArray(detail.totalTokensUsage) ? detail.totalTokensUsage : []
    for (var j = 0; j < summed.length; j++) {
      summed[j] += Number(series[j] || 0)
    }
  }
  var buckets = times.map(function (time, index) {
    return { time: time, tokens: summed[index] || 0 }
  })

  var models = Array.isArray(usage.modelSummaryList)
    ? usage.modelSummaryList
        .map(function (model) {
          return { name: String((model && model.modelName) || "?"), tokens: Number((model && model.totalTokens) || 0) }
        })
        .sort(function (a, b) {
          return b.tokens - a.tokens
        })
    : []

  var reportedTotal = data && data.summary && data.summary.totalTokens ? Number(data.summary.totalTokens.value) : NaN
  var totalTokens = isFinite(reportedTotal)
    ? reportedTotal
    : usage.totalUsage && typeof usage.totalUsage.totalTokens === "number"
      ? usage.totalUsage.totalTokens
      : buckets.reduce(function (total, bucket) {
          return total + bucket.tokens
        }, 0)

  // Cache rate and raw input totals come per model; the ratio needs both.
  var inputTokens = 0
  var cachedInputTokens = 0
  for (var k = 0; k < details.length; k++) {
    var item = details[k] || {}
    var input = Array.isArray(item.inputTokensUsage) ? item.inputTokensUsage : []
    var cached = Array.isArray(item.cachedInputTokensUsage) ? item.cachedInputTokensUsage : []
    for (var a = 0; a < input.length; a++) inputTokens += Number(input[a] || 0)
    for (var b = 0; b < cached.length; b++) cachedInputTokens += Number(cached[b] || 0)
  }
  var reportedRate = data && data.summary && data.summary.cacheHitRate ? Number(data.summary.cacheHitRate.value) : NaN
  var cacheHitRate = isFinite(reportedRate)
    ? reportedRate
    : inputTokens > 0
      ? cachedInputTokens / inputTokens
      : undefined

  return {
    totalTokens: totalTokens,
    granularity: data && data.granularity === "DAY" ? "daily" : "hourly",
    buckets: buckets,
    models: models,
    cacheHitRate: cacheHitRate,
    inputTokens: inputTokens,
    cachedInputTokens: cachedInputTokens,
  }
}

/** Today since local midnight, padded to the full 24-hour axis. */
async function fetchToday(config, deps) {
  var now = new Date()
  var start = new Date(now.getFullYear(), now.getMonth(), now.getDate())
  var end = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 23, 59, 59)
  var range = await fetchUsageBetween(config, start, end, deps)
  var padHours = 24 - range.buckets.length
  if (padHours <= 0) return range
  var extra = []
  for (var i = 0; i < padHours; i++) {
    var at = new Date(start.getFullYear(), start.getMonth(), start.getDate(), range.buckets.length + i)
    extra.push({ time: formatLocal(at), tokens: 0 })
  }
  return copyInto(copyInto({}, range), { buckets: range.buckets.concat(extra) })
}

/** The last `days` days, including today. */
async function fetchUsage(config, days, deps) {
  var now = new Date()
  var start = new Date(now.getFullYear(), now.getMonth(), now.getDate() - (days - 1))
  var end = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 23, 59, 59)
  return fetchUsageBetween(config, start, end, deps)
}

/** Adds ranges up by bucket index: the account total the overview shows. */
function sumUsage(ranges) {
  var present = ranges.filter(function (range) {
    return range !== undefined
  })
  if (present.length === 0) return undefined
  if (present.length === 1) return present[0]

  var length = Math.max.apply(
    null,
    present.map(function (range) {
      return range.buckets.length
    }),
  )
  var buckets = []
  for (var i = 0; i < length; i++) {
    var time = ""
    for (var t = 0; t < present.length; t++) {
      if (present[t].buckets[i]) {
        time = present[t].buckets[i].time
        break
      }
    }
    var tokens = 0
    for (var j = 0; j < present.length; j++) {
      if (present[j].buckets[i]) tokens += present[j].buckets[i].tokens
    }
    buckets.push({ time: time, tokens: tokens })
  }

  var merged = new Map()
  for (var r = 0; r < present.length; r++) {
    var models = present[r].models || []
    for (var m = 0; m < models.length; m++) {
      merged.set(models[m].name, (merged.get(models[m].name) || 0) + models[m].tokens)
    }
  }
  var modelList = []
  merged.forEach(function (tokens, name) {
    modelList.push({ name: name, tokens: tokens })
  })
  modelList.sort(function (a, b) {
    return b.tokens - a.tokens
  })

  var inputTokens = 0
  var cachedInputTokens = 0
  var totalTokens = 0
  for (var p = 0; p < present.length; p++) {
    totalTokens += present[p].totalTokens
    inputTokens += present[p].inputTokens || 0
    cachedInputTokens += present[p].cachedInputTokens || 0
  }

  return {
    totalTokens: totalTokens,
    granularity: present[0].granularity,
    buckets: buckets,
    models: modelList,
    cacheHitRate: inputTokens > 0 ? cachedInputTokens / inputTokens : undefined,
    inputTokens: inputTokens,
    cachedInputTokens: cachedInputTokens,
  }
}

/** One plan's config: the query's overrides on top of the account-level defaults. */
function planConfigOf(config, query) {
  return {
    baseUrl: config.baseUrl,
    apiKey: config.apiKey,
    organization: query.organization || config.organization,
    project: query.project || config.project,
    planType: query.planType === undefined ? config.planType : query.planType,
  }
}

/** One plan's quota and usage; failures become per-plan status, never a throw. */
async function fetchPlan(config, query, deps) {
  var planConfig = planConfigOf(config, query)
  var base = { label: query.label, planType: planConfig.planType }
  try {
    var results = await Promise.all([
      fetchQuota(planConfig, deps),
      fetchToday(planConfig, deps).catch(function () {
        return undefined
      }),
      fetchUsage(planConfig, 7, deps).catch(function () {
        return undefined
      }),
      fetchUsage(planConfig, 30, deps).catch(function () {
        return undefined
      }),
    ])
    var quota = results[0]
    var plan = copyInto(copyInto({}, base), {
      status: "ok",
      level: quota.level,
      limits: quota.limits,
      usageToday: results[1],
      usage7d: results[2],
      usage30d: results[3],
    })
    return { fingerprint: quota.fingerprint, usageType: usageTypeOf(planConfig.planType), plan: plan }
  } catch (cause) {
    var empty = cause instanceof EmptyQuotaError || (cause && cause.name === "EmptyQuotaError")
    var planError = copyInto(copyInto({}, base), {
      status: empty ? "empty" : "error",
      message: empty ? undefined : cause && cause.message ? cause.message : String(cause),
      hint: empty ? "org-project" : undefined,
      limits: [],
    })
    return { usageType: usageTypeOf(planConfig.planType), plan: planError }
  }
}

/**
 * Fetches everything the panel shows. Never rejects: failures become a status.
 * deps: { request(url, headers): Promise<response>, external(): Promise<external>, now?() }
 */
async function fetchSnapshot(rawOptions, deps) {
  var options = readOptions(rawOptions)
  var fetchedAt = deps && deps.now ? deps.now() : Date.now()
  try {
    var external = {}
    if (!options.apiKey && deps && deps.external) {
      try {
        external = (await deps.external()) || {}
      } catch (cause) {
        external = {}
      }
    }
    var config = resolveConfig(options, external)
    if (config.error) {
      return { status: "no-key", plans: [], limits: [], fetchedAt: fetchedAt }
    }

    var queries = planQueries(options)
    var results = await Promise.all(
      queries.map(function (query) {
        return fetchPlan(config, query, deps)
      }),
    )

    // The same plan often answers for several type values; keep the first hit.
    // Only auto discovery dedupes - an explicit `plans` list is taken as-is.
    var seen = options.plans ? undefined : new Set()
    var anyOk = results.some(function (result) {
      return result.plan.status === "ok"
    })
    var plans = []
    for (var i = 0; i < results.length; i++) {
      var result = results[i]
      if (seen && result.fingerprint) {
        if (seen.has(result.fingerprint)) continue
        seen.add(result.fingerprint)
      }
      var query = queries[i]
      if (query.explicit || result.plan.status === "ok" || (!anyOk && result.plan.status === "error")) {
        plans.push(result.plan)
      }
    }

    var okPlans = plans.filter(function (plan) {
      return plan.status === "ok"
    })
    var status = okPlans.length > 0 ? "ok" : plans.some(function (plan) {
      return plan.status === "error"
    })
      ? "error"
      : "empty"
    var errorPlan = plans.find(function (plan) {
      return plan.status === "error"
    })

    var limits = []
    for (var p = 0; p < okPlans.length; p++) {
      for (var l = 0; l < okPlans[p].limits.length; l++) limits.push(okPlans[p].limits[l])
    }

    return {
      status: status,
      message: status === "error" && errorPlan ? errorPlan.message : undefined,
      hint: status === "empty" ? "org-project" : undefined,
      plans: plans,
      limits: limits,
      usageToday: sumUsage(
        plans.map(function (plan) {
          return plan.usageToday
        }),
      ),
      usage7d: sumUsage(
        plans.map(function (plan) {
          return plan.usage7d
        }),
      ),
      usage30d: sumUsage(
        plans.map(function (plan) {
          return plan.usage30d
        }),
      ),
      fetchedAt: fetchedAt,
    }
  } catch (cause) {
    return {
      status: "error",
      message: cause && cause.message ? cause.message : String(cause),
      plans: [],
      limits: [],
      fetchedAt: fetchedAt,
    }
  }
}

module.exports = {
  PROVIDER_IDS: PROVIDER_IDS,
  ENV_NAMES: ENV_NAMES,
  readOptions: readOptions,
  resolveConfig: resolveConfig,
  keyInfo: keyInfo,
  withGuiOverrides: withGuiOverrides,
  pickAuthEntry: pickAuthEntry,
  fetchSnapshot: fetchSnapshot,
}
