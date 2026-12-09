<p align="center">
  <img src="assets/banners/rolegroup-en.webp" alt="dsh-rolegroup: bind each kind of work to a model once, then delegate by role name" width="100%">
</p>

<p align="center">
  <a href="README.md">简体中文</a> ·
  <a href="#contents">Contents</a> ·
  <a href="CHANGELOG.md">Changelog</a> ·
  <a href="MODELS.en.md">Models</a> ·
  <a href="LICENSE">MIT</a>
</p>

<p align="center">
  <a href="https://www.npmjs.com/package/dsh-rolegroup"><img src="https://img.shields.io/badge/version-0.16.0-4D6BFE" alt="version 0.16.0"></a>
  <a href="https://www.npmjs.com/package/dsh-rolegroup"><img src="https://img.shields.io/npm/dm/dsh-rolegroup?label=downloads" alt="npm downloads"></a>
  <a href="LICENSE"><img src="https://img.shields.io/npm/l/dsh-rolegroup" alt="MIT"></a>
  <img src="https://img.shields.io/badge/dsh-%E2%89%A50.2.1--rc.1-4D6BFE" alt="dsh >= 0.2.1-rc.1">
  <img src="https://img.shields.io/badge/roles-7-0f766e" alt="7 roles">
</p>

> A community-maintained DeepSeek Harness (dsh) plugin, not an official DeepSeek product.
>
> This README describes **0.16.0**. Requires dsh **≥ 0.2.1-rc.1** (verified on 0.2.2-rc.5). The settings-page nav icon only shows on dsh ≥ 0.2.2-rc.5; everything else works on older releases.

## Contents

- [1. Overview](#1-overview)
- [2. Quick start](#2-quick-start)
- [3. Built-in roles](#3-built-in-roles)
- [4. Configuration](#4-configuration)
- [5. Settings panel](#5-settings-panel)
- [6. Diagnostics](#6-diagnostics)
- [7. Development](#7-development)
- [8. Credits](#8-credits)
- [9. License](#9-license)

## 1. Overview

dsh-rolegroup takes the question "which model should this kind of work use?" out of each delegation and turns it into a role: name, provider/model, persona. Define it once, then call the role name.

- **The role is the tool name**: seven built-in roles, `analyst` / `planner` / `coder` / `reviewer` / `scout` / `vision` / `fallback`; call the role name instead of writing `provider`/`model`.
- **Bind once, reuse everywhere**: a role carries its primary route, reasoning effort, fallback chain, and persona; changing the model is a configuration change, not a call-site change.
- **Two configuration layers**: the built-in table (factory defaults) and optional panel overrides; a panel save applies to new sessions, not in-flight work.
- **Fallbacks and diagnostics**: built-in roles carry DeepSeek fallback chains; `/rolegroup doctor` lists each effective route, availability, and repair hints.
- **Delegation only, no orchestration**: role delegation does not orchestrate work; DAGs, multi-round collaboration, and state stay with Agent Teams or other plugins.

| | Input | It handles | Limit |
|---|---|---|---|
| Bare `subagent` | Inherits the parent route by default; provider/model optional | nothing | custom routes must be selected again for each call |
| **Agent Teams** (official; 智能体团队) | task DAG / roster | who does what, dependencies, multi-round work | per-member provider/model requires Subagent model selection and session-allowed routes |
| **dsh-rolegroup** | roles, defined once | which model this kind of work uses | role delegation; no orchestration |

The two can coexist in one deployment. A common split is `reviewer` on a cheap model and `coder` on a strong one, with Agent Teams doing the orchestration.

<details>
<summary><b>Scope: what we deliberately do not do</b></summary>

| We do not | Why |
|---|---|
| **Register an MCP server** | Dozens of tools inflate the tool list, the permission surface, and the prompt budget |
| **Write a project-level state directory** (`.rolegroup/`) | We route work; we are not a runtime state machine — state belongs to the orchestration layer |
| **Take over the main session's Agent Preset** | An explicit preset replaces the parent composition; taking over means choosing for the user |

When you need orchestration, state, or an MCP tool chain, compose other plugins — they do not replace this one.

</details>

## 2. Quick start

Requires dsh ≥ 0.2.1-rc.1; the commands below use the `web` profile.

### Official plugin manager

```sh
dsh plugin --profile web add dsh-rolegroup
```

You can also open the Plugins page, click "Add plugin", choose "Install a third-party plugin", enter `dsh-rolegroup`, and click "Install". Restart `dsh web` after installing.

<details>
<summary>Install from source (for development or local changes)</summary>

```sh
git clone https://github.com/zhouxnsz/dsh-rolegroup.git
cd dsh-rolegroup
npm install --omit=peer
npm run link:deps
dsh plugin --profile web add "link:$PWD"
```

Run `npm install --omit=peer` for esbuild first, then `npm run link:deps` to symlink the deployment's schemastery; keep that order. See [CONTRIBUTING.md](CONTRIBUTING.md) for dependency details and troubleshooting.

</details>

### Verify

```sh
dsh --profile web --dump-config | grep -A1 dsh-rolegroup   # should show - id: dsh-rolegroup
```

Restart `dsh web` and open a new session. The seven role tools should be in the tool list; you can also run `/rolegroup doctor` from the new session.

### Delegate by role

Type:

```
/rg <task>
```

The plugin injects the task plus a "delegate by role" directive into the main session; the main model then picks from the roles registered on this machine, writes briefs, and dispatches. `/rolegroup work <task>` is the long alias. `/rg` is main-session only — child sessions get an error. It only triggers; whether to dispatch is still the main model's call.

`/rg` and `/rolegroup work` accept both images and files, including an attachment-only call with no task text. The original attachment blocks are injected in submission order with the delegation directive. Its manifest lists each display name, type-specific metadata, and the host path mapped for the current execution environment; the main model should copy the relevant path verbatim into the child role's brief. With no task text, the directive asks for clarification from the attachments and, when needed, a user question instead of guessing. Stored copies are read-only: copy an attachment to a writable location before modifying it. Only child roles sharing this execution environment can read the manifest paths, and a child that cannot read one should report the limitation.

The configurable defaults of the local attachment backend are 20 images per message, 50 MiB per image, 200 MiB total image bytes, 64,000,000 pixels, and 65,535 pixels per side. Files are stored as their original bytes, with no byte limit on files. The `/rg` handler does not repeat these checks.

A normal prompt containing an image preflights the main route's image capability and rejects a text-only route. `/rg` uses command injection and skips that prompt preflight. A text-only main route receives `sha8` placeholder text containing only the first 8 characters of the image sha; the manifest's mediaType, dimensions, and mapped paths can still be delegated to an image-capable registered role. A child role that reads an image must have `image` in its effective route's declared inputs, or `read_image` fails with `IMAGE_UNSUPPORTED_MODEL`. For example, the maintainer's default `qwen4-max` route is text-only; check your effective route with `/rolegroup doctor` and the model catalog.

In a session's `context` node, image and file blocks currently render as generic JSON blocks. This presentation does not change the content injected into the model.

A turn injected by `rolegroup` has no Retry button after it fails. `UNSUPPORTED_CONTENT` is not automatically retried either, so submit the command again. Other error codes follow the upstream retry policy.

After changing code, restart and open a new session. For panel saves, see §5.

## 3. Built-in roles

With no override, the plugin registers these seven roles. The table shows the built-in initial values; the panel can override them.

The table names models only: one model usually has several routes (subscription plan, pay-as-you-go, gateway), and the provider is up to your configuration. The built-in default points at the built-in table's providers (the author's subscriptions); edit them in the panel for your machine. Model ids and the effective routes are whatever `/rolegroup doctor` prints.

| Role | Built-in model | Responsibility |
|---|---|---|
| `analyst` | Qwen4 Max | Requirement clarification, path classification, plan review (do it / how), architecture decisions |
| `planner` | Kimi K3.1 Pro | Plan design: file layout, task breakdown, interface contracts, writing the plan document |
| `coder` | Kimi K3.1 Pro | Implementation plus documentation backfill, reports, and spec maintenance: code/tests follow a plan/spec path; documentation-only work uses the brief as its spec |
| `reviewer` | Qwen3.8 Flash | Closing review: check acceptance criteria against evidence (was it actually done) |
| `scout` | DeepSeek V4.1 Flash | Exploration and bulk search (returns `file:line` evidence) |
| `vision` | Qwen3.8 Flash | Vision: image analysis, UI review, prototype reading, OCR (**the bound model must accept images**) |
| `fallback` | DeepSeek V4.1 Flash | Catch-all for unclassified lightweight tasks |

### Recommended bindings

See **[MODELS.en.md](./MODELS.en.md)** for the built-in default model per role.

### Delegation quality

Roles do not inherit the parent session's conversation history or the bodies of skills already loaded there. The role preset recomposes the project `AGENTS.md` instructions and skill catalog for the child session's cwd, so the brief still needs to be self-contained. The more specific the brief, the more usable the result. The plugin gives the main model a fixed template in the system prompt:

- A brief should state: background, goal, constraints, acceptance, known facts (`file:line`), claims to verify;
- Factual conclusions need verifiable evidence: `file:line` for code, command and output for runtime results, region/coordinates for images, and original sources for external facts; quote verbatim, and unreproducible facts are marked UNVERIFIED;
- Do not prescribe the expected verdict distribution ("should be all true / should find problems"); ask for itemized judgements and evidence.
- A subagent's conclusion is input, not a verdict. Spot-check quotes; do not adopt a confident report that cannot show evidence.

Documentation backfill, reports, and spec maintenance also go to `coder`; a documentation-only brief is the spec, no separate plan file is required, and the brief must name target files, factual sources, and style requirements. Do not route documentation-only work through `planner` first. It must not change code; mixed work stays within the files allowed by the plan or brief.

<details>
<summary><b>Working with specification-driven workflows</b></summary>

These are usage conventions, not a built-in OpenSpec integration.

- For OpenSpec, the main session should pass `coder` the `changeRoot` returned by `status`, plus the `contextFiles`, required context, and each task's `sourcePath` / `line` returned by `instructions apply`, rather than only the change name;
- When several `coder` agents run in parallel, only the main session checks off items in task status files; each `coder` changes code and tests only. With one `coder` working serially, it can check items off as directed by the apply skill;
- `openspec validate <change> --strict` checks structure. It does not replace verify or prove that specs were left unchanged; inspect `git diff` for spec changes.

</details>

## 4. Configuration

Two layers: the built-in table (factory defaults) and panel overrides (optional). A panel save applies to new sessions; `rolegroup.jsonc` is no longer a configuration source.

| Layer | What it is | When to use it |
|---|---|---|
| Built-in table | The seven factory bindings | Works with no configuration |
| Panel override | The table saved under Settings → Role Routing | Change provider/model/persona |

With no overrides, or after "Restore official defaults" writes `enabled=true` + `roles=[]`, the current built-in table contains seven roles. Previously saved full tables are not migrated automatically.

### Fallback chains

Built-in roles ship a chain that only targets the two DeepSeek providers dsh bundles: **`deepseek-account` (account login) first**, since that is what most users have, then `deepseek-official` (API key):

```jsonc
"analyst": {
  "provider": "qwen-token-plan-cn",
  "model": "qwen4-max",
  "fallbackModels": ["deepseek-account/deepseek-flash", "deepseek-official/deepseek-flash", "deepseek-official/deepseek-v4-pro"]
}
```

Fallback chains apply only when a role configuration provides fallbackModels; an explicitly configured role without that field does not inherit the built-in chain. The degraded and model-unadvertised warnings can coexist, and preflight risk names the actual fallback route.

The primary route and `fallbackModels` are resolved at startup or when a panel change triggers recomposition; selecting a fallback remounts the role tool and preset. Once a subtask has started, a 429, timeout, or interrupted stream does not automatically switch models and retry.

### Team compatibility (per-role opt-in)

`teamCompatible` is off by default; leave it off for ordinary delegation. Enable "Team compatibility" per role under Settings → Role Routing only when that role needs Team messages or shared tasks. Saving applies to new sessions and does not turn on Team mode for the root session.

Shared-task tools (`team_task_*`) appear only in root session Team mode. An opted-in role's child session can continue through messages, but roles still cannot spawn child sessions. Messages do not bypass write constraints; the session permission preset remains the hard boundary for writes.

The default Agent preset must include control; in the tested environment, `standard` works and `minimal` lacks control. If control is missing, only that role fails registration. The log states the reason, `/rolegroup doctor` reports the failure, and the other roles continue.

## 5. Settings panel

- **Entry**: Settings → Role Routing.
- **Layout**: the default page is a two-column wall of provider-grouped role cards, each showing the role name, model, and fallback count. Click a card to open its standalone editor; "‹ All roles" returns to the card wall. Narrow containers use one column.
- **Summary**: the list header shows "7 roles · 3 providers · 4 models" plus the configuration source (official defaults or panel overrides); the detail page does not repeat these statistics.
- **Common vs advanced**: the detail page keeps provider, model, reasoning effort (the control is hidden when the model declares none), and summary up front; fallback routes, Team compatibility, persona, and the tool name live under Advanced, closed by default.
- **Drafts**: returning from the detail page to the list keeps every draft. The save bar works in both views and appears only with unsaved changes or save feedback; it takes no space while clean.
- **Disabled state**: no save bar while clean; Discard and Save become available once a field changes. Returning to the list remains available when settings are read-only. Use the X in the top-right to close the panel.
- **Custom roles**: adding one opens its detail page directly. Delete a custom role from its detail page to return to the list; built-in roles have no delete control. Restore official defaults appears only at the end of the list while the panel overrides the built-in table.
- **Fallback routes**: read-only in configured order, with an explicit empty-chain message; they show saved configuration, not the route actually used at runtime.
- **Team compatibility**: opt in per role; see [§4](#4-configuration) for when to enable it and the limits.
- **Failures**: validation, write, and conflict failures keep the draft so you can fix it and retry, or discard it explicitly.

### Usage statistics

The Role Routing page has two segmented tabs: Role configuration and Usage statistics. The statistics page shows four totals: calls, true failures, active roles, and latest delegation. Two-line role rows are sorted by call count and include the model chip, true failures, historical fallback count, latest use, and a proportional bar. Separate sections list failures and noise (true failures by code/role, user cancellation, nested delegation rejection, unknown tools, and uncoded failures; only true failures enter the overview) and effective route distribution (primary, fallback, unknown, and per-route details).

Entering the statistics tab reads once, a configuration save triggers another read, and Refresh reads on demand. Channel-unavailable, permission-denied, and read-failure states have distinct notices without affecting configuration editing or saving. Roles removed from the current configuration keep their history and appear greyed out as “Removed”.

Accumulation starts when this feature is enabled, with `statsEpoch` as the starting point. Disk writes have a multi-second debounce window; this is local, non-audit-grade accounting. Concurrent processes sharing one `DSH_HOME` may undercount, an accepted limitation. The file is `~/.dsh/plugins/dsh-rolegroup/stats.json`. It stores role names, counts, routes, and timestamps, never task text or tool arguments; a damaged snapshot starts again from zero.

The settings page reads through the Typert Remote endpoint `rolegroupStats/read`: zero arguments, `src-json`, owner-only, and not an HTTP route. The liveshare viewer's fixed action list excludes this endpoint, so the upstream policy is expected to deny it automatically; live viewer verification is UNVERIFIED. On older hosts without the typert surface, statistics fall back to the `/rolegroup stats` command and role functionality is unaffected.

<p align="center">
  <img src="assets/screenshots/rolegroup-settings-panel.png" alt="Settings → Role Routing: role cards grouped by provider" width="820">
</p>

<sub><i>Settings → Role Routing: seven role cards grouped by provider; click a card for its standalone editor, return without losing drafts, and see the save bar only with unsaved changes or save feedback.</i></sub>

## 6. Diagnostics

`/rolegroup doctor` reads the `$DSH_HOME/plugins/dsh-rolegroup/last-startup.json` snapshot and compares it with the live llm service. It lists each role's name, bound model, provider, and whether the model is available, with repair hints when something is wrong. When a built-in fallback is in effect it says so ("primary X unavailable, using built-in fallback Y").

| Command | What it does |
|---|---|
| `/rolegroup doctor` | Diagnose the current bindings and availability; does not accept attachments |
| `/rolegroup init` | Print the current effective bindings as JSONC (nothing written); does not accept attachments |
| `/rolegroup stats` | Show local cumulative role-call statistics; does not accept attachments |
| `/rg <task>` | Inject the delegate-by-role directive (main session); accepts images/files, and task text is optional for attachment-only calls |
| `/rolegroup work <task>` | Long alias for `/rg`; accepts the same attachments |

`/rolegroup stats` and the settings statistics tab read the same in-memory statistics; the command does not reread `stats.json`.

After installing, run `/rolegroup doctor` first. Healthy primary routes need no changes. A report that a built-in fallback is in use means the role works but is degraded; decide whether rebinding it in the panel is worthwhile. If a route is invalid or a role is pruned, open Settings → Role Routing and fix the binding.

`/rolegroup init` prints a JSONC snapshot of the current effective bindings for archiving or comparison; it writes no file. Explicit `teamCompatible:true` is exported; missing or `false` values omit the key.

Example:

> If a role's provider is not registered, an error block is appended below the table and the provider is marked ❌. The role is not registered. This matters most for a fallback role: a skipped fallback route does not exist. The built-in `fallback` role uses `deepseek-official` because that provider is always registered:

```
❌ fallback：provider "example-provider" 当前未注册（在用：deepseek-official, kimi-coding, qwen-token-plan-cn）
   修复：① 检查该适配器的 key/额度；② 或在面板里把 fallback 改用已注册 provider。
```

```
dsh-rolegroup doctor — 7 个在册角色
analyst  qwen-token-plan-cn/qwen4-max    ✅  ✅
planner  kimi-coding/k3.1-pro              ✅  ✅
…
✅ 无异常
```

Also: a snapshot older than 7 days, or one that looks hand-edited, gets a ⚠️ but the table is still printed; when the llm service is down the availability column shows ➖.

## 7. Development

```sh
npm install --omit=peer  # esbuild devDependency, without schemastery as a real copy
npm run link:deps        # symlink the deployment's schemastery into this repo
npm test                 # offline smoke suite (plain Node); pretest runs link:deps
npm run build:client     # after editing src/client/** or lib/roles.js
```

For the install order and why, see §2. Without `npm install`, `npm test` fails with `ERR_MODULE_NOT_FOUND: esbuild`. Without `link:deps`, dsh prints `无法使用部署树的 @deepseek-ai/schemastery …` at startup and the plugin runs host-only: role tools still work, but the Settings section is missing. `pretest` runs `link:deps` automatically, but it likewise does not overwrite an existing real copy.

Layout:

| Path | Contents |
|---|---|
| `lib/` | Host side: `index.js` (composition/recomposition), `roles.js` (role table and merge), `config.js` (settings `Config`), `settings-table.js` (override table ↔ section), `init.js` (`/rolegroup init` export), `doctor.js`, `command.js` |
| `src/client/` | Client sources (`controller.js` / `card.jsx` / `locales.js` / `meta.js`); `lib/client.js` is the esbuild artifact and must be rebuilt after edits |
| `tests/` | Offline smoke suite (plain Node, no browser) |
| `scripts/` | `build-client.mjs` (esbuild bundle; injects the `package.json` version) and `link-deployment-deps.mjs` (environment symlink) |
| `locale/` | Plugin metadata: `meta.title` and `meta.description` in `en.json` / `zh.json`, shown by the Plugins page and the Plugin Market |

## 8. Credits

The role (category) to model binding, the persona convention, and the rule that role subagents cannot delegate again are inspired by [oh-my-openagent](https://github.com/code-yeongyu/oh-my-openagent) ("omo"). The model pairings are not copied from omo; this plugin's bindings are decided by its own configuration and evaluation.

More dsh plugins: [Awesome DSH Plugin](https://github.com/awesome-dsh-plugin/awesome-dsh-plugin).

## 9. License

MIT © Zhou.XiaoNing. See [LICENSE](LICENSE).
