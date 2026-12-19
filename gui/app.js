"use strict"

const plugin = require("@opencode/plugin")
const bigmodel = require("./bigmodel")
const creds = require("./creds")

const MIN_INTERVAL_MS = 90000
const POLL_INTERVAL_MS = 150

module.exports = plugin.defineApp((ctx) => {
  const Http = ctx.GetService("Http")
  const Store = ctx.GetService("Store")
  const Process = ctx.GetService("Process")
  const App = ctx.GetService("App")

  // Shared between the app half and every window half. The app half has no
  // Store.Changed delivery of its own, so requests are picked up by a timer.
  const settingsStore = Store.Value("guiSettings", { organization: "", project: "", planType: 0 })
  const requestStore = Store.Value("quotaRequest", { refresh: 0, verify: 0 })

  // App -> window state.
  const snapshotStore = Store.Memory("snapshot", null)
  const busyStore = Store.Memory("busy", false)
  const settingsStateStore = Store.Memory("settingsState", null)
  const verifyResultStore = Store.Memory("verifyResult", null)

  let inflight = null
  let loadGeneration = 0
  let lastGuiKey = ""
  let lastRefresh = 0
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

  function guiKey(gui) {
    return JSON.stringify([gui.organization, gui.project, gui.planType])
  }

  function readRequest() {
    const value = requestStore.Get()
    if (!value || typeof value !== "object") return { refresh: 0, verify: 0 }
    return {
      refresh: typeof value.refresh === "number" ? value.refresh : 0,
      verify: typeof value.verify === "number" ? value.verify : 0,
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

  function verifyWith(snapshot, nonce) {
    verifyResultStore.Set(Object.assign({ verify: nonce }, summarize(snapshot)))
  }

  function forceLoadForVerification(nonce) {
    load(true).then(
      function (snapshot) {
        verifyWith(snapshot, nonce)
      },
      function (cause) {
        verifyWith(
          {
            status: "error",
            message: cause && cause.message ? cause.message : String(cause),
            plans: [],
            limits: [],
          },
          nonce,
        )
      },
    )
  }

  // The app half does not receive Store.Value.Changed signals in the current host.
  // Poll the two requested stores on a light timer and act on version changes.
  function pollStores() {
    let needsLoad = false
    let verifyNonce = 0

    const gui = guiSettings()
    const nextGuiKey = guiKey(gui)
    if (nextGuiKey !== lastGuiKey) {
      lastGuiKey = nextGuiKey
      publishSettingsState()
      needsLoad = true
    }

    const request = readRequest()
    if (request.refresh !== lastRefresh) {
      lastRefresh = request.refresh
      needsLoad = true
    }
    if (request.verify !== lastVerify) {
      lastVerify = request.verify
      verifyNonce = request.verify
      needsLoad = true
    }

    if (needsLoad) {
      if (verifyNonce > 0) forceLoadForVerification(verifyNonce)
      else load(true).catch(function () {})
    }
  }

  const initialGui = guiSettings()
  const initialRequest = readRequest()
  lastGuiKey = guiKey(initialGui)
  lastRefresh = initialRequest.refresh
  lastVerify = initialRequest.verify

  publishSettingsState()
  if (!bigmodel.readOptions(rawOptions()).apiKey) ensureExternal()
  load(false).catch(function () {})

  const pollTimer = setInterval(pollStores, POLL_INTERVAL_MS)
  if (ctx.Disposing && typeof ctx.Disposing.Connect === "function") {
    ctx.Disposing.Connect(function () {
      clearInterval(pollTimer)
    })
  }
})
