"use strict"

const plugin = require("@opencode/plugin")
const bigmodel = require("./bigmodel")
const creds = require("./creds")

const MIN_INTERVAL_MS = 90000

module.exports = plugin.defineApp((ctx) => {
  const Http = ctx.GetService("Http")
  const Store = ctx.GetService("Store")
  const Process = ctx.GetService("Process")
  const App = ctx.GetService("App")

  // Window -> app requests go through persisted Store.Value entries: a window
  // write is visible to this half, while Store.Memory writes are window-local.
  const settingsStore = Store.Value("guiSettings", { organization: "", project: "", planType: 0 })
  const requestStore = Store.Value("quotaRequest", { refresh: 0, verify: 0 })

  // App -> window state: written here, read by every window.
  const snapshotStore = Store.Memory("snapshot", null)
  const busyStore = Store.Memory("busy", false)
  const settingsStateStore = Store.Memory("settingsState", null)
  const verifyResultStore = Store.Memory("verifyResult", null)

  let inflight = null
  let loadGeneration = 0
  let lastVerify = 0
  let externalPromise = null
  let externalResult = creds.EMPTY

  function guiSettings() {
    const value = settingsStore.Get()
    if (!value || typeof value !== "object") return { organization: "", project: "", planType: 0 }
    return {
      organization: typeof value.organization === "string" ? value.organization : "",
      project: typeof value.project === "string" ? value.project : "",
      planType: typeof value.planType === "number" ? value.planType : 0,
    }
  }

  function rawOptions() {
    return ctx.options || {}
  }

  function effectiveOptions() {
    return bigmodel.withGuiOverrides(rawOptions(), guiSettings())
  }

  function computeSettingsState() {
    const file = bigmodel.readOptions(rawOptions())
    const gui = guiSettings()
    const effective = {
      organization: (gui.organization && gui.organization.trim()) || file.organization,
      project: (gui.project && gui.project.trim()) || file.project,
      planType: gui.planType || file.planType,
      plansManaged: !!(file.plans && file.plans.length > 0),
    }
    return {
      gui: gui,
      file: {
        organization: file.organization,
        project: file.project,
        planType: file.planType,
        plans: file.plans || [],
      },
      effective: effective,
      key: bigmodel.keyInfo(rawOptions(), externalResult),
    }
  }

  function publishSettingsState() {
    settingsStateStore.Set(computeSettingsState())
  }

  function ensureExternal() {
    if (!externalPromise) {
      externalPromise = creds.readExternal(Process, App).then(
        function (value) {
          externalResult = value || creds.EMPTY
          return externalResult
        },
        function () {
          externalResult = creds.EMPTY
          return externalResult
        },
      )
      externalPromise.then(function (result) {
        // Do not cache a miss forever: the user may sign in while the app stays open.
        if (!result.envKey && !result.auth) externalPromise = null
        publishSettingsState()
      })
    }
    return externalPromise
  }

  const runtime = {
    request: function (url, headers) {
      return Http.FetchAsync({ url: url, method: "GET", headers: headers, timeout: 30 })
    },
    external: ensureExternal,
    now: function () {
      return Date.now()
    },
  }

  function summarize(snapshot) {
    return {
      status: snapshot && snapshot.status ? snapshot.status : "error",
      message: snapshot && snapshot.message ? snapshot.message : undefined,
      plans:
        snapshot && Array.isArray(snapshot.plans)
          ? snapshot.plans.map(function (plan) {
              return {
                label: plan.label,
                planType: plan.planType,
                status: plan.status,
                level: plan.level,
                message: plan.message,
              }
            })
          : [],
      at: Date.now(),
    }
  }

  function load(force) {
    const cached = snapshotStore.Get()
    const age = cached && typeof cached.fetchedAt === "number" ? Date.now() - cached.fetchedAt : Infinity
    if (!force && cached && age < MIN_INTERVAL_MS) return Promise.resolve(cached)
    if (!force && inflight) return inflight

    const generation = ++loadGeneration
    busyStore.Set(true)
    const promise = bigmodel.fetchSnapshot(effectiveOptions(), runtime).then(
      function (next) {
        if (generation === loadGeneration) snapshotStore.Set(next)
        return next
      },
      function (cause) {
        const failure = {
          status: "error",
          message: cause && cause.message ? cause.message : String(cause),
          plans: [],
          limits: [],
          fetchedAt: Date.now(),
        }
        if (generation === loadGeneration) snapshotStore.Set(failure)
        return failure
      },
    )
    inflight = promise
    promise.then(
      function () {
        if (generation === loadGeneration) {
          inflight = null
          busyStore.Set(false)
        }
      },
      function () {
        if (generation === loadGeneration) {
          inflight = null
          busyStore.Set(false)
        }
      },
    )
    return promise
  }

  // The settings page saved new values: publish the state and reload the quota.
  settingsStore.Changed.Connect(function () {
    publishSettingsState()
    load(true).catch(function () {})
  })

  // A window asked for a refresh or a save-and-verify run.
  requestStore.Changed.Connect(function () {
    const request = requestStore.Get() || {}
    const verify = typeof request.verify === "number" ? request.verify : 0
    const verifyRun = verify > lastVerify
    if (verifyRun) lastVerify = verify
    load(true).then(
      function (snapshot) {
        if (verifyRun) verifyResultStore.Set(Object.assign({ verify: verify }, summarize(snapshot)))
      },
      function (cause) {
        if (verifyRun) {
          verifyResultStore.Set({
            verify: verify,
            status: "error",
            message: cause && cause.message ? cause.message : String(cause),
            plans: [],
            at: Date.now(),
          })
        }
      },
    )
  })

  publishSettingsState()
  if (!bigmodel.readOptions(rawOptions()).apiKey) ensureExternal()
  load(false).catch(function () {})
})
