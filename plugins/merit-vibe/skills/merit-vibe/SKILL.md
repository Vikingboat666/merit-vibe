---
name: merit-vibe
description: Manage the Merit Vibe wooden-fish desktop companion, merit, sound and display language when the user asks to manage this companion. Supports 简体中文、繁體中文、English、日本語、한국어.
---

Use the bundled CLI at `../../bin/merit-vibe.mjs` relative to this skill's directory.
Resolve its absolute path from this installed SKILL.md; do not assume the user's cwd is the plugin root.
Requires Node.js 20+. No npm install, API key, MCP connection, or desktop installer is needed.
On first setup, check `node --version`. If it is missing or below 20, explain that Node.js 20+ must be installed and the host restarted so it sees the updated PATH; do not report setup success or download a runtime automatically.

- Open/setup/reopen on Windows: run `node "<absolute CLI path>" pet`. This resumes counting and opens the native wooden-fish companion, including after it was hidden or exited. No browser or panel is required. Confirm the command's readiness response; do not treat a launched process as proof of a visible pet.
- Do not open the legacy web viewer unless the user explicitly requests that page. Other platforms do not yet support the desktop companion.
- Preview sound: run `node "<absolute CLI path>" demo 30000`. Preview never increases merit.
- Count: `status` returns real local totals and any diagnostic. Do not invent a count or treat demo events as tasks.
- Sound: `mute`, `unmute`, or `volume <number 0..1>`.
- Change display language with `language <auto|en|zh-Hans|zh-Hant|ja|ko>`. Query the current selection with `language`. The native companion updates while running and saves one shared preference across Codex, Claude Code, WorkBuddy and DSH. `auto` follows the Windows display language and falls back to English when unsupported.
- For requests about this companion, recognize phrases such as “切换到英文”, “切換為繁體中文”, “Switch Merit Vibe to English”, “日本語に切り替えて” and “한국어로 바꿔 줘”. Map the requested language to the codes above. Keep task titles and the Merit Vibe brand as supplied, and respond to the user in their conversational language.
- Hide: `pet-hide` keeps the pet in the Windows notification area. Sound, merit and unread tracking continue; click the small fish icon to restore it, or run `pet`.
- Exit: `pet-stop` closes the companion and pauses new merit and automatic notifications globally across connected tools. Existing merit and unread messages are preserved. Re-enable with `pet`; tasks completed while exited are not backfilled. Exit does not uninstall host plugins or erase the preferred sound setting.
- Troubleshooting: `doctor`, then `status`. Inspect `pet-status.json` and `pet-launch.log` in the data directory; process success alone does not prove that the user can see the pet.
- Browser full-screen automatically hides the companion on the same monitor, independently of manual hiding. Sound and merit continue. An open command may confirm that the companion is enabled but temporarily hidden; communicate that response accurately.
- After updating this plugin, exit and reopen the companion from the updated host to load the new desktop runtime. Merely opening an already-running companion reuses its process.

On first setup, enable the plugin through the current host's own plugin manager. For Codex, also explain its bundled-hook trust review (`/hooks` or the host hook-review UI). Do not write trust hashes or bypass review. A new chat/reload may be required.

Automatic counting is handled by the plugin's lifecycle hooks; never manually call the hook or add merit just because you finished a reply. A counted round means Codex ended execution, not that code passed acceptance tests. Only the main session's reported tokens are included; subagent coverage is not guaranteed. Missing usage is shown as unavailable.

Data defaults to `~/.merit-vibe`, or `MERIT_VIBE_HOME` when explicitly set. Keep the same environment across hosts. Hiding the companion keeps counting and sound active; explicitly exiting pauses them globally until the user opens it again.
