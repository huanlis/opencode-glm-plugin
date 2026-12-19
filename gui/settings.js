"use strict"

const view = require("./view")

const PLUGIN_VERSION = "1.4.0"
const ORG_PAGE = "https://bigmodel.cn/usercenter/proj-mgmt/org-mgmt"
const MASKED_ID = "••••••••••••"
const VERIFY_TIMEOUT_MS = 45000

function errorText(cause) {
  if (cause && cause.message) return String(cause.message)
  return String(cause)
}

function trim(value) {
  return typeof value === "string" ? value.trim() : ""
}

function createSettingsController(ctx, ui) {
  const I18n = ctx.GetService("I18n")
  const System = ctx.GetService("System")
  const Store = ctx.GetService("Store")
  const settingsStore = Store.Value("guiSettings", { organization: "", project: "", planType: 0 })
  const requestStore = Store.Value("quotaRequest", { refresh: 0, verify: 0 })
  const settingsStateStore = Store.Memory("settingsState", null)
  const verifyResultStore = Store.Memory("verifyResult", null)

  const signal = ctx.CreateSignal()
  const orgEditor = ctx.CreateEditor("")
  const projectEditor = ctx.CreateEditor("")

  let initialized = false
  let lastSyncedGuiKey = null
  let planChoice = "auto"
  let busy = false
  let status = null
  let verified = false
  let verifyRows = []
  let showOrg = false
  let showProject = false

  function t(key, args) {
    return I18n.T(key, args)
  }

  function planTypeText(value) {
    if (value === 1) return t("settings.state.planType.personal")
    if (value === 2) return t("settings.state.planType.team")
    return t("settings.state.planType.auto")
  }

  function planChoiceOf(value) {
    if (value === 1 || value === "1") return "1"
    if (value === 2 || value === "2") return "2"
    return "auto"
  }

  function planTypeOf(choice) {
    return choice === "1" ? 1 : choice === "2" ? 2 : 0
  }

  function sourceLine(state) {
    if (!state || !state.effective || !state.gui) return ""
    if (state.effective.plansManaged) return t("settings.source.plans")
    if (state.gui.organization || state.gui.project || state.gui.planType) return t("settings.source.gui")
    return t("settings.source.file")
  }

  function syncFromState(force) {
    const state = settingsStateStore.Get()
    if (!state || !state.gui) return
    const effective = state.effective || {}
    const gui = state.gui || {}
    const stateKey = JSON.stringify([gui.organization || "", gui.project || "", gui.planType || 0])
    if (!force && initialized && stateKey === lastSyncedGuiKey) return
    const nextOrg = trim(gui.organization) || trim(effective.organization)
    const nextProject = trim(gui.project) || trim(effective.project)

    if (force || !initialized) {
      if (orgEditor.Text() !== nextOrg) orgEditor.SetText(nextOrg)
      if (projectEditor.Text() !== nextProject) projectEditor.SetText(nextProject)
      planChoice = planChoiceOf(gui.planType)
    } else {
      // A state refresh from the app half can arrive while the user is typing.
      // Never overwrite a focused field or an unsaved plan selection.
      if (!orgEditor.Focused() && orgEditor.Text() !== nextOrg) orgEditor.SetText(nextOrg)
      if (!projectEditor.Focused() && projectEditor.Text() !== nextProject) projectEditor.SetText(nextProject)
      planChoice = planChoiceOf(gui.planType)
    }
    lastSyncedGuiKey = stateKey
    initialized = true
  }

  function readForm() {
    return {
      organization: trim(orgEditor.Text()),
      project: trim(projectEditor.Text()),
      planType: planTypeOf(planChoice),
    }
  }

  function persist(showSaved) {
    const next = readForm()
    const current = settingsStore.Get()
    const changed =
      !current ||
      current.organization !== next.organization ||
      current.project !== next.project ||
      current.planType !== next.planType

    if (changed) settingsStore.Set(next)
    if (orgEditor.Text() !== next.organization) orgEditor.SetText(next.organization)
    if (projectEditor.Text() !== next.project) projectEditor.SetText(next.project)
    planChoice = planChoiceOf(next.planType)
    verified = false
    verifyRows = []
    if (showSaved !== false) status = { ok: true, text: t("settings.saved") }
    signal.Fire()
    return true
  }

  function waitForVerifyResult(nonce) {
    return new Promise(function (resolve, reject) {
      let settled = false
      let timer = null
      let connection = null

      function cleanup() {
        if (timer !== null) {
          clearInterval(timer)
          timer = null
        }
        if (connection && typeof connection.Disconnect === "function") {
          try {
            connection.Disconnect()
          } catch (_) {}
        }
        connection = null
      }

      function check() {
        if (settled) return
        const result = verifyResultStore.Get()
        if (result && result.verify === nonce) {
          settled = true
          cleanup()
          resolve(result)
          return
        }
        if (Date.now() > deadline) {
          settled = true
          cleanup()
          reject(new Error("verify timeout"))
        }
      }

      const deadline = Date.now() + VERIFY_TIMEOUT_MS
      timer = setInterval(check, 100)
      if (verifyResultStore.Changed && typeof verifyResultStore.Changed.Connect === "function") {
        connection = verifyResultStore.Changed.Connect(function () {
          check()
        })
      }
      check()
    })
  }

  async function verify() {
    if (busy) return
    persist(false)
    const req = requestStore.Get() || { refresh: 0, verify: 0 }
    const nonce = (typeof req.verify === "number" ? req.verify : 0) + 1
    const refresh = typeof req.refresh === "number" ? req.refresh : 0

    busy = true
    status = null
    verified = false
    verifyRows = []
    signal.Fire()

    try {
      requestStore.Set({ refresh: refresh, verify: nonce })
      const result = await waitForVerifyResult(nonce)
      const plans = result && Array.isArray(result.plans) ? result.plans : []
      verifyRows = plans.map(function (plan) {
        return {
          title: view.planTitle(t, plan),
          level: plan.level,
          ok: plan.status === "ok",
          message: plan.message,
        }
      })
      verified = true
      if (result.status === "ok") {
        status = { ok: true, text: t("settings.saved") }
      } else {
        status = {
          ok: false,
          text:
            t("settings.verify.error") +
            (result.message ? ": " + result.message : result.status ? ": " + result.status : ""),
        }
      }
    } catch (cause) {
      status = { ok: false, text: t("settings.verify.error") + ": " + errorText(cause) }
    } finally {
      busy = false
      signal.Fire()
    }
  }

  function renderSelect(plansManaged) {
    return ui.select({
      key: "quota-plan-type",
      value: planChoice,
      label: t("settings.planType"),
      disabled: plansManaged,
      options: [
        { value: "auto", label: t("settings.planType.auto") },
        { value: "1", label: t("settings.planType.personal") },
        { value: "2", label: t("settings.planType.team") },
      ],
      onChange: function (event) {
        const value = event && typeof event.value === "string" ? event.value : "auto"
        planChoice = value === "1" || value === "2" ? value : "auto"
        signal.Fire()
      },
    })
  }

  function renderField(kind, editor, hidden, width, placeholder, label, disabled) {
    if (hidden) {
      return ui.row(
        {
          key: kind + "-masked",
          w: width,
          h: 28,
          px: 10,
          align: "center",
          fill: "surface-1",
          border: "border-weak",
          borderWidth: 1,
          radius: 6,
        },
        [ui.text(MASKED_ID, { size: 12, color: "text-weak", mono: true })],
      )
    }
    const field = {
      key: kind + "-input",
      editor: editor,
      w: width,
      placeholder: placeholder,
      label: label,
      mono: true,
    }
    if (disabled) field.disabled = true
    return ui.field(field)
  }

  function renderIdRow(options) {
    const hasValue = options.hasValue
    const shown = options.shown
    const hidden = hasValue && !shown
    const control = ui.row({ key: options.id + "-control", gap: 4, align: "center", justify: "end" }, [
      renderField(
        options.id,
        options.editor,
        hidden,
        hasValue ? 238 : 270,
        hasValue && shown ? options.placeholder : options.placeholder,
        options.title,
        options.disabled,
      ),
      hasValue
        ? ui.iconButton({
            key: options.id + "-toggle",
            icon: shown ? "outline-eye-slash" : "outline-eye",
            label: shown ? t("settings.hide") : t("settings.show"),
            help: shown ? t("settings.hide") : t("settings.show"),
            variant: "ghost",
            size: "small",
            onPress: function () {
              options.onToggle()
              if (!shown) options.editor.Focus()
              signal.Fire()
            },
          })
        : null,
    ])
    return ui.settingsRow(
      {
        id: options.id,
        title: options.title,
        description: options.description,
      },
      control,
    )
  }

  function build() {
    const state = settingsStateStore.Get()
    const effective = state && state.effective ? state.effective : {}
    const gui = state && state.gui ? state.gui : {}
    const keyInfo = state && state.key ? state.key : null
    const plansManaged = !!effective.plansManaged
    const loading = !state

    const orgText = trim(orgEditor.Text())
    const projectText = trim(projectEditor.Text())
    const orgEffective = trim(effective.organization)
    const projectEffective = trim(effective.project)
    const orgHasValue = !!orgText || !!orgEffective || !!trim(gui.organization)
    const projectHasValue = !!projectText || !!projectEffective || !!trim(gui.project)

    const rows = [
      renderIdRow({
        id: "quota-org",
        title: t("settings.org"),
        description: t("settings.org.hint"),
        placeholder: orgEffective || "org-…",
        editor: orgEditor,
        hasValue: orgHasValue,
        shown: showOrg,
        disabled: plansManaged,
        onToggle: function () {
          showOrg = !showOrg
        },
      }),
      renderIdRow({
        id: "quota-project",
        title: t("settings.project"),
        description: t("settings.project.hint"),
        placeholder: projectEffective || "proj_…",
        editor: projectEditor,
        hasValue: projectHasValue,
        shown: showProject,
        disabled: plansManaged,
        onToggle: function () {
          showProject = !showProject
        },
      }),
      ui.settingsRow(
        { id: "quota-plantype", title: t("settings.planType"), description: t("settings.planType.hint") },
        renderSelect(plansManaged),
      ),
      ui.settingsRow(
        { id: "quota-org-page", title: t("settings.org.pageTitle"), description: t("settings.org.pageHint") },
        ui.button({
          key: "quota-org-page-button",
          text: t("settings.org.page"),
          variant: "ghost",
          size: "small",
          onPress: function () {
            System.OpenExternal(ORG_PAGE)
          },
        }),
      ),
    ]

    const actions = ui.row({ key: "quota-actions", w: "full", gap: 8, wrap: true, align: "center" }, [
      ui.button({
        key: "quota-verify",
        text: t("settings.verify"),
        variant: "contrast",
        loading: busy,
        disabled: plansManaged || busy,
        onPress: function () {
          return verify()
        },
      }),
      ui.button({
        key: "quota-save",
        text: t("settings.save"),
        loading: busy,
        disabled: plansManaged || busy,
        onPress: function () {
          return persist(true)
        },
      }),
    ])

    const feedback = [actions]
    if (status) {
      feedback.push(ui.text(status.text, { size: 12, color: status.ok ? "text-weak" : "status-danger" }))
    }
    if (keyInfo && !keyInfo.present) {
      feedback.push(ui.text(t("settings.key.none"), { size: 12, color: "status-danger" }))
    }
    const line = sourceLine(state)
    const effectiveType = effective.planType !== undefined ? planTypeText(effective.planType) : ""
    if (line) {
      feedback.push(ui.text(line + (effectiveType ? " · " + effectiveType : ""), { size: 11, color: "text-weaker" }))
    }
    if (plansManaged) {
      feedback.push(ui.text(t("settings.source.plans"), { size: 11, color: "text-weaker" }))
    }
    if (verified && verifyRows.length > 0) {
      const resultRows = verifyRows.map(function (row, index) {
        const suffix = row.level ? " " + row.level : ""
        const message = row.message ? "：" + row.message : ""
        return ui.row({ key: "verify-" + index, w: "full", gap: 4, align: "center" }, [
          ui.text(row.ok ? "✓" : "✗", {
            size: 12,
            weight: "bold",
            color: row.ok ? "status-success" : "status-danger",
          }),
          ui.text(row.title + suffix + message, { size: 12, color: "text-weak" }),
        ])
      })
      feedback.push(ui.col({ key: "verify-results", w: "full", gap: 2 }, resultRows))
    }

    const versionRow = ui.settingsRow({
      id: "quota-version",
      title: t("settings.version.label"),
      description: PLUGIN_VERSION,
    })

    const content = ui.col({ key: "quota-settings-content", w: "full", maxW: 760, pad: 20, gap: 14 }, [
      loading && !status
        ? ui.row({ key: "quota-loading", gap: 8, align: "center" }, [
            ui.loader({}),
            ui.text(t("state.loading"), { size: 12, color: "text-weak" }),
          ])
        : null,
      ui.settingsList({ key: "quota-context", title: t("settings.context.title") }, rows),
      ui.col({ key: "quota-feedback", w: "full", gap: 8 }, feedback),
      ui.settingsList({ key: "quota-version-list", title: t("settings.version.title") }, [versionRow]),
    ])

    return ui.col({ key: "quota-settings-page", w: "full", align: "center" }, [content])
  }

  function render() {
    try {
      return build()
    } catch (cause) {
      return ui.col({ key: "quota-settings-error", w: "full", pad: 20, gap: 6 }, [
        ui.text("GLM 设置页渲染失败", { size: 13, weight: "semibold", color: "status-danger" }),
        ui.text(cause && cause.message ? String(cause.message) : String(cause), { size: 12, color: "text-weak" }),
      ])
    }
  }

  I18n.Changed.Connect(function () {
    signal.Fire()
  })
  settingsStateStore.Changed.Connect(function () {
    syncFromState(false)
    signal.Fire()
  })

  syncFromState(true)

  return { render: render, version: PLUGIN_VERSION }
}

module.exports = {
  createSettingsController: createSettingsController,
  PLUGIN_VERSION: PLUGIN_VERSION,
  ORG_PAGE: ORG_PAGE,
}
