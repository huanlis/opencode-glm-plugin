"use strict"

const view = require("./view")

const PLUGIN_VERSION = "1.3.0"
const ORG_PAGE = "https://bigmodel.cn/usercenter/proj-mgmt/org-mgmt"
const MASKED_ID = "••••••••••••"

function errorText(cause) {
  if (cause && cause.message) return String(cause.message)
  return String(cause)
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

  function sourceLine(state) {
    if (!state || !state.effective || !state.gui) return ""
    if (state.effective.plansManaged) return t("settings.source.plans")
    if (state.gui.organization || state.gui.project || state.gui.planType) return t("settings.source.gui")
    return t("settings.source.file")
  }

  function syncFromState(force) {
    const state = settingsStateStore.Get()
    if (!state || !state.gui) return
    if (initialized && !force) return
    const effective = state.effective || {}
    const gui = state.gui || {}
    const guiOrg = typeof gui.organization === "string" ? gui.organization : ""
    const guiProject = typeof gui.project === "string" ? gui.project : ""
    const effectiveOrg = typeof effective.organization === "string" ? effective.organization : ""
    const effectiveProject = typeof effective.project === "string" ? effective.project : ""
    orgEditor.SetText(guiOrg.trim() ? guiOrg : effectiveOrg)
    projectEditor.SetText(guiProject.trim() ? guiProject : effectiveProject)
    planChoice = gui.planType === 1 ? "1" : gui.planType === 2 ? "2" : "auto"
    initialized = true
  }

  function persist() {
    const planType = planChoice === "1" ? 1 : planChoice === "2" ? 2 : 0
    const next = {
      organization: orgEditor.Text().trim(),
      project: projectEditor.Text().trim(),
      planType: planType,
    }
    settingsStore.Set(next)
    orgEditor.SetText(next.organization)
    projectEditor.SetText(next.project)
    planChoice = planType === 1 ? "1" : planType === 2 ? "2" : "auto"
    verified = false
    verifyRows = []
    status = { ok: true, text: t("settings.saved") }
    signal.Fire()
    return true
  }

  function waitForVerifyResult(nonce) {
    return new Promise(function (resolve, reject) {
      const deadline = Date.now() + 30000
      function check() {
        const result = verifyResultStore.Get()
        if (result && result.verify === nonce) {
          resolve(result)
          return
        }
        if (Date.now() > deadline) {
          reject(new Error("verify timeout"))
          return
        }
        setTimeout(check, 100)
      }
      check()
    })
  }

  async function verify() {
    if (!persist()) return
    const req = requestStore.Get() || { refresh: 0, verify: 0 }
    const nonce = (req.verify || 0) + 1
    busy = true
    signal.Fire()
    try {
      requestStore.Set({ refresh: req.refresh || 0, verify: nonce })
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
      if (result.status !== "ok") {
        status = {
          ok: false,
          text: t("settings.verify.error") + (result.message ? ": " + result.message : result.status ? ": " + result.status : ""),
        }
      }
    } catch (cause) {
      status = { ok: false, text: t("settings.verify.error") + ": " + errorText(cause) }
    } finally {
      busy = false
      signal.Fire()
    }
  }

  function renderSelect(viewObj, plansManaged) {
    return ui.select({
      value: planChoice,
      label: t("settings.planType"),
      disabled: plansManaged,
      options: [
        { value: "auto", label: t("settings.planType.auto") },
        { value: "1", label: t("settings.planType.personal") },
        { value: "2", label: t("settings.planType.team") },
      ],
      onChange: viewObj.Handler(function (event) {
        const value = event && typeof event.value === "string" ? event.value : "auto"
        planChoice = value === "1" || value === "2" ? value : "auto"
        signal.Fire()
      }),
    })
  }

  function build(viewObj) {
    const state = settingsStateStore.Get()
    const effective = state && state.effective ? state.effective : {}
    const gui = state && state.gui ? state.gui : {}
    const keyInfo = state && state.key ? state.key : null
    const plansManaged = !!effective.plansManaged
    const loadingEditors = !state

    const orgEffective = effective.organization ? String(effective.organization) : ""
    const projectEffective = effective.project ? String(effective.project) : ""
    const orgTyped = !!(orgEditor.Text() && orgEditor.Text().trim())
    const projectTyped = !!(projectEditor.Text() && projectEditor.Text().trim())
    const orgHasValue = orgTyped || !!orgEffective || !!(gui.organization && String(gui.organization).trim())
    const projectHasValue = projectTyped || !!projectEffective || !!(gui.project && String(gui.project).trim())
    const orgHidden = orgHasValue && !showOrg
    const projectHidden = projectHasValue && !showProject

    function idField(kind, editor, hidden, width, placeholder, label, disabled) {
      if (hidden) {
        return ui.row(
          {
            key: kind + "-hidden",
            w: width,
            h: 34,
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
        key: kind + "-shown",
        editor: editor,
        w: width,
        placeholder: placeholder,
        label: label,
        mono: true,
      }
      if (disabled) field.disabled = true
      return ui.field(field)
    }

    const contextRows = [
      ui.settingsRow(
        { id: "quota-org", title: t("settings.org"), description: t("settings.org.hint") },
        ui.row({ gap: 4, align: "center", justify: "end" }, [
          idField(
            "quota-org-field",
            orgEditor,
            orgHidden,
            orgHasValue ? 238 : 270,
            orgHasValue && showOrg ? orgEffective || "org-…" : "org-…",
            t("settings.org"),
            plansManaged,
          ),
          orgHasValue
            ? ui.iconButton({
                icon: showOrg ? "outline-eye-slash" : "outline-eye",
                label: showOrg ? t("settings.hide") : t("settings.show"),
                help: showOrg ? t("settings.hide") : t("settings.show"),
                variant: "ghost",
                size: "small",
                onPress: viewObj.Handler(function () {
                  showOrg = !showOrg
                  if (showOrg) orgEditor.Focus()
                  signal.Fire()
                }),
              })
            : null,
        ]),
      ),
      ui.settingsRow(
        { id: "quota-project", title: t("settings.project"), description: t("settings.project.hint") },
        ui.row({ gap: 4, align: "center", justify: "end" }, [
          idField(
            "quota-project-field",
            projectEditor,
            projectHidden,
            projectHasValue ? 238 : 270,
            projectHasValue && showProject ? projectEffective || "proj_…" : "proj_…",
            t("settings.project"),
            plansManaged,
          ),
          projectHasValue
            ? ui.iconButton({
                icon: showProject ? "outline-eye-slash" : "outline-eye",
                label: showProject ? t("settings.hide") : t("settings.show"),
                help: showProject ? t("settings.hide") : t("settings.show"),
                variant: "ghost",
                size: "small",
                onPress: viewObj.Handler(function () {
                  showProject = !showProject
                  if (showProject) projectEditor.Focus()
                  signal.Fire()
                }),
              })
            : null,
        ]),
      ),
      ui.settingsRow(
        { id: "quota-plantype", title: t("settings.planType"), description: t("settings.planType.hint") },
        renderSelect(viewObj, plansManaged),
      ),
      ui.settingsRow(
        { id: "quota-org-page", title: t("settings.org.pageTitle"), description: t("settings.org.pageHint") },
        ui.button({
          text: t("settings.org.page"),
          variant: "ghost",
          size: "small",
          onPress: viewObj.Handler(function () {
            System.OpenExternal(ORG_PAGE)
          }),
        }),
      ),
    ]

    const actions = ui.row({ w: "full", gap: 8, wrap: true, align: "center" }, [
      ui.button({
        text: t("settings.verify"),
        variant: "contrast",
        loading: busy,
        disabled: plansManaged || busy,
        onPress: viewObj.Handler(function () {
          return verify()
        }),
      }),
      ui.button({
        text: t("settings.save"),
        loading: busy,
        disabled: plansManaged || busy,
        onPress: viewObj.Handler(function () {
          return persist()
        }),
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
      const rows = verifyRows.map(function (row, index) {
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
      feedback.push(ui.col({ w: "full", gap: 2 }, rows))
    }

    const versionRow = ui.settingsRow({
      id: "quota-version",
      title: t("settings.version.label"),
      description: PLUGIN_VERSION,
    })

    const inner = ui.col({ w: "full", maxW: 760, pad: 20, gap: 14 }, [
      loadingEditors && !status
        ? ui.row({ gap: 8, align: "center" }, [
            ui.loader({}),
            ui.text(t("state.loading"), { size: 12, color: "text-weak" }),
          ])
        : null,
      ui.settingsList({ title: t("settings.context.title") }, contextRows),
      ui.col({ w: "full", gap: 8 }, feedback),
      ui.settingsList({ title: t("settings.version.title") }, [versionRow]),
    ])

    return ui.col({ w: "full", align: "center" }, [inner])
  }

  function render(viewObj) {
    return viewObj.Memo(
      "opencode-glm-quota-settings",
      String(signal.Version()) +
        ":" +
        settingsStateStore.Version() +
        ":" +
        orgEditor.Version() +
        ":" +
        projectEditor.Version(),
      function () {
        try {
          return build(viewObj)
        } catch (cause) {
          return ui.col({ w: "full", pad: 20, gap: 6 }, [
            ui.text("GLM 设置页渲染失败", { size: 13, weight: "semibold", color: "status-danger" }),
            ui.text(cause && cause.message ? String(cause.message) : String(cause), { size: 12, color: "text-weak" }),
          ])
        }
      },
    )
  }

  I18n.Changed.Connect(function () {
    signal.Fire()
  })
  settingsStateStore.Changed.Connect(function () {
    syncFromState(false)
    signal.Fire()
  })
  orgEditor.Changed.Connect(function () {
    signal.Fire()
  })
  projectEditor.Changed.Connect(function () {
    signal.Fire()
  })

  syncFromState(false)

  return { render: render }
}

module.exports = {
  createSettingsController: createSettingsController,
  PLUGIN_VERSION: PLUGIN_VERSION,
  ORG_PAGE: ORG_PAGE,
}
