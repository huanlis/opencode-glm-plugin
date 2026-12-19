"use strict"

const bigmodel = require("./bigmodel")

/**
 * Reads the GLM credential sources that live outside the plugin options:
 * the environment variables and OpenCode's auth.json. Both halves may call
 * this; the plugin declares the `process` capability for it.
 */

const WINDOWS_PROBE = [
  "$ErrorActionPreference='SilentlyContinue';",
  "$names=@('GLM_API_KEY','ZHIPU_CODING_PLAN_API_KEY','ZHIPUAI_CODING_PLAN_API_KEY','ZAI_CODING_CN_API_KEY');",
  "foreach($n in $names){$v=[Environment]::GetEnvironmentVariable($n);if($v -and $v.Trim()){Write-Output ('ENV|'+$n+'|'+$v.Trim());break}};",
  "$paths=@((Join-Path $env:USERPROFILE '.local\\share\\opencode\\auth.json'),(Join-Path $env:APPDATA 'opencode\\auth.json'));",
  "foreach($f in $paths){if(Test-Path -LiteralPath $f){try{",
  "$raw=Get-Content -Raw -Encoding UTF8 -LiteralPath $f;",
  "if($raw){Write-Output 'AUTH_BEGIN';Write-Output $raw;Write-Output 'AUTH_END'}",
  "}catch{}}}",
].join("")

const POSIX_PROBE = [
  "if [ -n \"$GLM_API_KEY\" ]; then printf 'ENV|GLM_API_KEY|%s\\n' \"$GLM_API_KEY\";",
  "elif [ -n \"$ZHIPU_CODING_PLAN_API_KEY\" ]; then printf 'ENV|ZHIPU_CODING_PLAN_API_KEY|%s\\n' \"$ZHIPU_CODING_PLAN_API_KEY\";",
  "elif [ -n \"$ZHIPUAI_CODING_PLAN_API_KEY\" ]; then printf 'ENV|ZHIPUAI_CODING_PLAN_API_KEY|%s\\n' \"$ZHIPUAI_CODING_PLAN_API_KEY\";",
  "elif [ -n \"$ZAI_CODING_CN_API_KEY\" ]; then printf 'ENV|ZAI_CODING_CN_API_KEY|%s\\n' \"$ZAI_CODING_CN_API_KEY\"; fi;",
  "for f in \"$HOME/.local/share/opencode/auth.json\" \"$HOME/Library/Application Support/opencode/auth.json\"; do",
  "if [ -f \"$f\" ]; then printf 'AUTH_BEGIN\\n'; cat \"$f\"; printf '\\nAUTH_END\\n'; fi; done",
].join(" ")

const EMPTY = { envKey: undefined, auth: undefined }

function parseProbe(text) {
  const result = { envKey: undefined, auth: undefined }
  if (!text) return result
  const normalized = String(text).replace(/\r\n/g, "\n").replace(/\r/g, "\n")
  const lines = normalized.split("\n")
  let inAuth = false
  let buffer = []

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]
    if (line.indexOf("ENV|") === 0) {
      const parts = line.split("|")
      if (parts.length >= 3 && !result.envKey) {
        const value = parts.slice(2).join("|").trim()
        if (value) result.envKey = value
      }
    } else if (line === "AUTH_BEGIN") {
      inAuth = true
      buffer = []
    } else if (line === "AUTH_END") {
      if (inAuth) {
        let parsed
        try {
          parsed = JSON.parse(buffer.join("\n"))
        } catch (cause) {
          parsed = undefined
        }
        const entry = bigmodel.pickAuthEntry(parsed)
        if (entry && !result.auth) result.auth = entry
        inAuth = false
        buffer = []
      }
    } else if (inAuth) {
      buffer.push(line)
    }
  }
  return result
}

async function runProbe(Process, program, args) {
  try {
    const output = await Process.RunAsync({ program: program, args: args, timeout: 8 })
    if (!output || !output.ok) return ""
    return output.stdout || ""
  } catch (cause) {
    return ""
  }
}

/** Resolves `{ envKey, auth }`; never rejects. */
async function readExternal(Process, App) {
  const platform = App && App.Platform ? App.Platform : ""
  if (platform === "windows") {
    return parseProbe(await runProbe(Process, "powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", WINDOWS_PROBE]))
  }
  if (platform === "macos" || platform === "linux") {
    return parseProbe(await runProbe(Process, "/bin/sh", ["-c", POSIX_PROBE]))
  }
  return EMPTY
}

module.exports = {
  EMPTY: EMPTY,
  parseProbe: parseProbe,
  readExternal: readExternal,
}
