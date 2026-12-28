<div align="center">

<img src="./assets/icon.svg" alt="Better DSH logo" width="128" />
<br /><br />

# Better DSH

**Interface and feature enhancements for DeepSeek Harness**

**English** · [简体中文](./README.md)

![Version](https://img.shields.io/badge/version-1.15.0-4c6ef5?style=flat-square)
![DSH](https://img.shields.io/badge/DSH-0.4.0--rc.1-5f3dc4?style=flat-square)

</div>

You can install, enable, or disable each plugin independently in [DeepSeek Harness](https://www.deepseek.com) (DSH). Plugins are **disabled after installation**; enable only the ones you need on the Plugins page.

## Plugins

| Plugin | What it does |
| --- | --- |
| <img src="./packages/rewind-silicon-based/icon.svg" width="20" height="20" alt="" /> [Rewind](./packages/rewind-silicon-based/) | Rewind to a message and optionally restore files. **Discarded messages are permanently deleted.** |
| <img src="./packages/gen-ui-silicon-based/icon.svg" width="20" height="20" alt="" /> [\[Silicon-based\] Generative UI](./packages/gen-ui-silicon-based/) | Present replies with structured layouts, data charts, and Mermaid diagrams, with source viewing, zoom previews, and SVG and PNG export. |
| <img src="./packages/model-picker-silicon-based/icon.svg" width="20" height="20" alt="" /> [Model picker](./packages/model-picker-silicon-based/) | Filter by provider, search and switch models in a split view, and adjust reasoning effort with a slider. |
| <img src="./packages/subagents-silicon-based/icon.svg" width="20" height="20" alt="" /> [Better subagents](./packages/subagents-silicon-based/) | Build reusable templates with a prompt, model, avatar and permissions in the **Subagents** sidebar. Manage global policy in DSH settings. |
| <img src="./packages/prompt-optimizer-silicon-based/icon.svg" width="20" height="20" alt="" /> [Prompt optimizer](./packages/prompt-optimizer-silicon-based/) | Click the wand to the right of the model picker to rewrite the prompt in your composer more clearly. |
| <img src="./packages/wake-lock-silicon-based/icon.svg" width="20" height="20" alt="" /> [\[Silicon-based\] Keep awake](./packages/wake-lock-silicon-based/) | Keep the computer or display awake when needed. |
| <img src="./packages/composer-predict-silicon-based/icon.svg" width="20" height="20" alt="" /> [Composer Predict](./packages/composer-predict-silicon-based/) | Preview a suggested follow-up after a reply when the draft is empty (no attachments). Press `Tab` to edit it. |
| <img src="./packages/composer-effects-silicon-based/icon.svg" width="20" height="20" alt="" /> [Atmosphere](./packages/composer-effects-silicon-based/) | Add animated snow, frost and other effects to the composer. |
| <img src="./packages/settings-silicon-based/icon.svg" width="20" height="20" alt="" /> [DSH Silicon-based settings](./packages/settings-silicon-based/) | Customize fonts and menu preferences. Use **Edit workspace appearance…** for workspace icons and colors. |
| <img src="./packages/delete-session-silicon-based/icon.svg" width="20" height="20" alt="" /> [Delete session](./packages/delete-session-silicon-based/) | Permanently delete a local session, including its subagents and side chats. **This cannot be undone.** |
| <img src="./packages/notifications-silicon-based/icon.svg" width="20" height="20" alt="" /> [System notifications](./packages/notifications-silicon-based/) | Notify when an agent needs input, completes a task or fails, with configurable switches and sound. |
| <img src="./packages/workspace-relink-silicon-based/icon.svg" width="20" height="20" alt="" /> [Workspace relink](./packages/workspace-relink-silicon-based/) | Find a moved folder, relink its old path and keep existing sessions usable; tell you when manual migration is needed. |

<details>
<summary>Rewind behavior and file recovery</summary>

- Click **Rewind to here** beside a message. Selecting your own message removes it and returns its text to the composer by default. Selecting an AI reply (including a tool-calling step) keeps that reply's step and cuts later steps. When refill is enabled, the original user text replaces an existing draft if available. Otherwise the draft is preserved. Reattach files manually.
- Rewind changes the session ID and deletes the original log without keeping an archive or branch. Restoring files removes files created after the checkpoint. Review the diff and explicitly skip conflicts to proceed.
- By default, Rewind keeps 100 file checkpoints per session and up to 1 GiB of snapshots overall. Adjust these limits on the Rewind plugin page.

</details>

<details>
<summary>Mermaid shortcuts</summary>

- In chat, hold `⌘` (`Ctrl` on Windows and Linux) and scroll to zoom. Drag to pan. With the diagram focused, use `+` / `-` to zoom, `0` to reset, `←` / `→` to pan horizontally and `Shift + ↑` / `Shift + ↓` to pan vertically.
- Click a diagram to open the preview. Press `W` to fit the width, `0` to fit the window, `1` for actual size or `Esc` to close.

</details>

<details>
<summary>System notification behavior and limits</summary>

- Agent-needs-input (approval or question requests) notifies only if the request is still unanswered after about half a second. Task completion means one top-level session turn ended normally and is not reported between automatic goal rounds. Failures, plus a token-limit stop, a blocked user message, or a stopped goal, use the task-failure switch and say "Task stopped".
- The **System notifications** plugin page has, in order: enable notifications, agent task completion, agent needs input, task failure, notify when focused, and notification sound (Off / System default / Silicon-based). Notifications are never written to the session log or sent to the model.
- By default notifications are suppressed while the DSH window is focused; **Notify when focused** enables them then too. The page reports its focus state only to the local Host, with no network traffic.
- Notifications come from system commands: on macOS the plugin prefers the optional `terminal-notifier` (`brew install terminal-notifier`, then allow it under System Settings → Notifications the first time; clicking a notification returns to DSH) and falls back to `osascript` when it is missing or not allowed (the system may show Script Editor as the sender, and clicking opens it). Windows uses PowerShell and Linux uses `notify-send`. Allow notifications for that application in your OS. System default uses the OS notification sound; Silicon-based plays a short bundled chime (`afplay` on macOS, SoundPlayer on Windows, `paplay` on Linux).
- The plugin only observes; it never changes an approval or question result. Subagent completions are not announced separately.

</details>

<details>
<summary>Workspace relink</summary>

- On plugin activation or DSH startup, the plugin checks workspaces whose folder is missing and only looks for same-named direct children of drive or user roots; with exactly one match it creates a directory link at the old path and moves the affected sessions into the new workspace — no new conversation required. Startup never auto-adopts a nested same-named folder, so backups or eval artifacts are not mistaken for the original project. When you continue an old conversation whose original project folder is gone, it also searches common locations, restores the path the same way and updates that session’s working directory to the new location. On Linux and macOS the search roots also include the user home directory and mounted volumes under `/Volumes`, `/mnt`, `/media`, `/run/media`, plus other available volumes listed in the system mount table.
- With several same-named folders, no match, an occupied old path or a failed link (for example, the parent directory is not writable or the filesystem does not support links), nothing is changed; continuing an old conversation shows a notice to migrate manually.
- Matching is by folder name only and applies to the session’s original working directory. The directory link stays at the old location (a junction on Windows, a symbolic link elsewhere); removing it does not remove files at the new location.

</details>

## Preview

| Generative UI · Inline diagram |
| :---: |
| <img src="./assets/mermaid.png" alt="A light-theme Mermaid sequence diagram showing how the chat and local renderer interact, with source, copy, export and preview controls" width="800" /> |

## Compatibility

- All plugins require DSH `^0.4.0-rc.1`. Rewind and deletion of open sessions must release the writer lock. This has been verified only with DSH `0.4.0-rc.1` and Cordis `4.3.0`. Both operations stop on a version mismatch or if writer ownership cannot be verified, even when the plugins are enabled.
- Restart DSH after updating linked packages so the Host and the client load together. The old deletion request cannot confirm the new scope. Remove any old standalone prediction plugin before enabling this one.
- For DSH's Web interface, including the Web interface inside the desktop app.

## Installation

Each plugin is a standalone package; install the ones you need. The repository root is not a DSH bundle. Run `npm ci` in the repository root before installing DSH Silicon-based settings or Rewind from a local checkout.

1. Open **Plugins → Add plugin** and choose the plugin directories you want, or call `plugin_manager`'s `install_bundle` with a directory's absolute path as `target`:
   - `packages/delete-session-silicon-based`
   - `packages/rewind-silicon-based`
   - `packages/model-picker-silicon-based`
   - `packages/subagents-silicon-based`
   - `packages/prompt-optimizer-silicon-based`
   - `packages/wake-lock-silicon-based`
   - `packages/composer-predict-silicon-based`
   - `packages/composer-effects-silicon-based`
   - `packages/settings-silicon-based`
   - `packages/gen-ui-silicon-based`
   - `packages/notifications-silicon-based`
   - `packages/workspace-relink-silicon-based`
2. **Plugins are disabled after installation** and do nothing until you opt in. Enable only what you need on the **Plugins** page; each package has its own switch. Install everything first and turn plugins on one at a time, so a new install never conflicts with your existing plugins.
3. Refresh the interface to see each package's name and description.

When installing directly from Git, point each package at its own subdirectory in this repository and pin a full commit. Installing the repository root gives you no plugin.

When upgrading from the former Mermaid plugin, disable `mermaid-silicon-based` first, then install and enable **[Silicon-based] Generative UI**, so both plugins do not claim `mermaid` code blocks at the same time; the new plugin does not modify the old plugin instance automatically. The plugin does not read the old plugin's display preferences or Host config (old storage keys and config files are kept), so diagram display preferences start from defaults and must be chosen again.

## Data and boundaries

The plugins add no third-party service, account or telemetry. One line per plugin:

- **Rewind**: snapshots stay local under `rewind-silicon-based` and may contain sensitive text, covering regular UTF-8 files up to 4 MiB that DSH file tools changed in the current workspace.
- **Generative UI**: Mermaid and OpenUI render locally and fall back to native source blocks when a limit is exceeded or parsing fails (OpenUI enforces limits at the entry check rather than silently truncating data: tables up to 100 rows × 12 columns, charts up to 1000 data points × 12 series, HtmlView HTML up to 65,536 characters, Image URLs restricted to credential-free https URLs, and form `pattern` rules capped at 120 characters without backreferences or repeated quantifiers over branches/nested quantifiers). Images and links make no request before you click, and manual layout sends only that reply. Form `@ToAssistant` appends form field values as `field: value` lines to the draft message (fills draft only, never sends); source-view toggles are isolated per block or per reply.
- **Delete session** uses the DSH workspace registry for local JSONL sessions. The target must be idle. DSH can stop and delete descendant subagents and side chats, including nested ones. Ordinary forks and rewound sessions remain. A timeout after 60 seconds or a partial failure calls for checking the session list. The plugin never automatically resends the request.
- **Model picker** opens a split view from the composer model button. Filter providers on the left and select a model on the right. The panel stays open so you can adjust reasoning effort when supported. Select the current model again or press Esc to close. Selections stay in sync with `/model`. The adjacent Team button also sets the default for new root sessions. Pickers in plugin preferences and subagent templates update only their own settings.
- **Better subagents** stores templates in `~/.dsh/silicon-based/config-subagents-silicon-based.json`. Choose a model in **Subagents → Default subagent → Edit**. Delegation uses this template when none is specified. Choose **Use DSH settings** to restore the usual model selection rules. Standard, Cordis and PTC support templates for both new sessions and forks. DSH manages the global default model, limits and authorization.
- **Prompt optimizer**: sends the draft to the chosen model on click, plus the last few turns of plain text when **Use conversation context** is on (messages over the character budget drop oldest whole messages first and count XML wrapper overhead; only a single newest message exceeding the budget is truncated at full code points with an ellipsis). Before filling the composer, one outer code fence and a brief leading preamble are stripped; the result never overwrites edits made while waiting. Optimizer model and context options are under **Plugins → [Silicon-based] Prompt optimizer → Settings**.
- **Keep awake**: blocks idle sleep or display sleep locally with macOS `caffeinate`. macOS only. Unexpected `caffeinate` exits retry with backoff, pause automatic restarts after repeated rapid crashes with a failure state, and retry when you switch options again. Network failures show a retryable sync error instead of being misreported as unsupported, and mode follows Host state rather than pushing stale local cache on session switches.
- **Composer Predict**: each prediction sends recent user and assistant text in one extra model call. It follows the session model unless you choose another model and how many recent messages to use as context under **Plugins → [Silicon-based] Composer Predict → Settings**. No prediction runs while the session is running, input is queued, or the draft has attachments; concurrent identical requests across windows are coalesced into one model call on the Host, and stale cached suggestions are dropped once the session advances. Failed predictions are skipped and suggestions are never sent automatically.
- **Atmosphere**: local animation only, no network. Holiday atmosphere and ambient effect are under **Plugins → [Silicon-based] Atmosphere → Settings**.
- **Workspace appearance** uses a separate context menu and keeps existing icons and colors in `config-workspace-editor.json`. Use the built-in **Edit workspace…** dialog for the name, folders and main folder.
- **DSH Silicon-based settings** stores preferences in `~/.dsh/silicon-based/settings-silicon-based/` with a local cache. The input menu and `/permission` use DSH confirmations. The option to skip Auto review confirmation has been removed. Font downloads use pinned releases of Source Han Serif (`2.003R`) and LXGW WenKai (`v1.530`). Chinese browser locales try `gh-proxy.com` first. Other locales try GitHub first. The alternate route is a fallback. Both verify SHA-256 and the font header before saving.
- **System notifications**: reads DSH events and the window focus state locally, then raises notifications through system commands; the body only carries the session title, tool, question or error summary, never the agent's reply text, and is not written to the log, sent to the model, or sent over the network.
- **Workspace relink**: stores no extra data and uploads nothing; only when the original working directory is missing and exactly one same-named candidate folder is found does it create a directory link at the old path and account the affected sessions in a new Workspace, never rewriting session logs. Several candidates, no candidate, an occupied old path or a failed link only show a notice and change no files. Matching is by folder name and applies to the session’s original working directory; the old-path link remains until you remove it.

## Project structure

```text
dsh-enhance-silicon-based/
├── package.json          private workspace manifest, not a DSH bundle
├── assets/               project logo and UI previews
├── shared/               shared cross-plugin source (Host config bridge, model catalog, model picker components)
├── packages/
│   ├── rewind-silicon-based/           [Silicon-based] Rewind
│   ├── delete-session-silicon-based/   [Silicon-based] Delete session
│   ├── model-picker-silicon-based/     [Silicon-based] Model picker
│   ├── subagents-silicon-based/        [Silicon-based] Better subagents
│   ├── prompt-optimizer-silicon-based/ [Silicon-based] Prompt optimizer
│   ├── wake-lock-silicon-based/        [Silicon-based] Keep awake
│   ├── composer-predict-silicon-based/ [Silicon-based] Composer Predict
│   ├── settings-silicon-based/         DSH Silicon-based settings
│   ├── gen-ui-silicon-based/           Generative UI
│   ├── composer-effects-silicon-based/ [Silicon-based] Atmosphere
│   ├── notifications-silicon-based/    [Silicon-based] System notifications
│   └── workspace-relink-silicon-based/ [Silicon-based] Workspace relink
└── scripts/              client build, package contract checks and plugin tests
```

Each `packages/<name>/` directory is a complete DSH bundle with its own `package.json`, Host entry, Client entry, `cordis.patch.yml`, locale and icon. `packages/` contains plugin bundles only: shared cross-plugin source lives in the root `shared/` directory, and importing another plugin's private files directly is rejected by `node scripts/checks/packages.mjs`.

## Development

Use Node.js 22.13 or later for the test suite, which imports `node:sqlite`.

```sh
npm ci
npm run build
npm test
```

`npm test` runs the client build check, package/slot contract checks and Node unit tests. Integration tests that depend on Electron and the real DSH runtime (permanent session log replacement, delete-session file locks, live subagent tool takeover) are skipped by default and run against the locally installed DSH desktop app with:

```sh
npm run test:runtime
```

On macOS the script automatically locates Electron and the bundled DSH runtime inside `/Applications/DeepSeek Harness.app` (or `~/Applications/DeepSeek Harness.app`). Every test uses an isolated temporary `DSH_HOME` and never touches live session data. For other locations or platforms, set `DSH_APP_PATH` to the `.app`/install root, or `ELECTRON` plus `DSH_INSTALL_DIR` explicitly; extra CLI arguments are treated as specific test file paths to run.

Use `npm run dev` to watch client sources. Commit the generated `client.js` bundles and the copies of `host/lifecycle.js` built from `shared/agent-lifecycle.js` for Rewind and Delete session.

The prompt optimizer ships a 28-draft evaluation set with `list`, `dump` and `score` subcommands (`node scripts/prompt-optimizer-eval.mjs <list|dump|score>`). The script does not call a model: `dump` exports the drafts, fill `output` with the real model’s rewrites, then run `score`.

### Register plugin settings

In `apply(ctx)`, register your preference store and setters through the optional `siliconSettings` service; DSH Silicon-based settings renders the whole page. See the [integration guide](docs/settings.md).

```js
ctx.inject(['siliconSettings'], child => {
  child.effect(() => child.siliconSettings.registerGeneralSection({
    id: 'example-plugin', order: 10, title: () => t('title'),
    store: { subscribe, getSnapshot },
    rows: [{ field: 'enabled', label: () => t('enabled'), onChange: setEnabled }],
  }))
})
```

Use `registerTab` for a dedicated tab and `form` with `switches` for host settings; `child.effect` removes registrations on unload.

## Acknowledgements · Open-source projects

This project uses or redistributes the following open-source projects:

- [Mermaid](https://github.com/mermaid-js/mermaid) (including [@mermaid-js/diagram-sankey](https://github.com/mermaid-js/mermaid/tree/develop/packages/diagram-sankey)): conversation diagram rendering
- [DOMPurify](https://github.com/cure53/DOMPurify): rendered-content sanitization
- [Source Han Serif](https://github.com/adobe-fonts/source-han-serif): on-demand font style (SIL OFL 1.1)
- [LXGW WenKai](https://github.com/lxgw/LxgwWenKai): on-demand font style (SIL OFL 1.1)

Font licenses: [Source Han Serif](./packages/settings-silicon-based/assets/SourceHanSerif-LICENSE.txt) and [LXGW WenKai](./packages/settings-silicon-based/assets/LXGWWenKai-LICENSE.txt). Other projects use the licenses in their repositories.

## Special thanks

- [Y1X1n](https://github.com/Y1X1n): provided a large amount of token support for this project’s development.

## License

[MIT](./LICENSE)
