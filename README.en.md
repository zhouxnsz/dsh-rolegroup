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
  <img src="https://img.shields.io/badge/dsh-%E2%89%A50.3.0--rc.1-4D6BFE" alt="dsh >= 0.3.0-rc.1">
  <img src="https://img.shields.io/badge/roles-7-0f766e" alt="7 roles">
</p>

> A community-maintained DeepSeek Harness (dsh) plugin, not an official DeepSeek product.
>
> This README describes **0.16.0**. Requires dsh **≥ 0.3.0-rc.1** (verified on 0.3.0-rc.1).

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

dsh-rolegroup is a quick way to put "which model should handle which kind of work" into practice. In real engineering work, choosing models by task type usually has more potential than using one model for everything — analysis, planning, coding, review, and visual understanding each demand distinctly different capabilities.

- **The role is the tool name**: seven built-in roles, `analyst` / `planner` / `coder` / `reviewer` / `scout` / `vision` / `fallback`; no route is needed at the call site.
- **Two configuration layers**: the built-in table plus optional panel overrides. A role can carry a primary route, reasoning effort, DeepSeek fallback chain, and persona; panel saves apply to new sessions.
- **Diagnostics**: `/rolegroup doctor` lists effective routes, availability, and repair hints.
- **No orchestration**: DAGs, multi-round collaboration, and state stay with Agent Teams or other plugins.

## 2. Quick start

Requires dsh ≥ 0.3.0-rc.1; the commands below use the `web` profile.

```sh
dsh plugin --profile web add dsh-rolegroup
```

<details>
<summary>Install from source (for development or local changes)</summary>

```sh
git clone https://github.com/zhouxnsz/dsh-rolegroup.git
cd dsh-rolegroup
npm install --omit=peer
npm run link:deps
dsh plugin --profile web add "link:$PWD"
```

Install esbuild first, then symlink the deployment's schemastery; keep that order. See [CONTRIBUTING.md](CONTRIBUTING.md) for dependency troubleshooting.

</details>

```sh
dsh --profile web --dump-config | grep -A1 dsh-rolegroup   # should show - id: dsh-rolegroup
```

Restart `dsh web` and open a new session. The seven role tools should be in the tool list; you can also run `/rolegroup doctor`.

```sh
/rg <task>
```

`/rg` injects the task and a delegate-by-role directive into the main session; the main model picks a registered role, writes a brief, and dispatches. `/rolegroup work <task>` is the long alias. Both commands are main-session only, and the main model still decides whether to dispatch.

Both commands accept images and files, including attachment-only calls. The manifest lists display names, metadata, and host paths mapped for the execution environment. Stored copies are read-only, and only child roles sharing that environment can read the paths. For attachment limits, text-only main routes, and failure handling, see [ADVANCED.en.md](ADVANCED.en.md#attachments-and-vision).

## 3. Built-in roles

With no override, the plugin registers these seven roles. The table names models only; the provider comes from your configuration, and `/rolegroup doctor` reports the effective routes.

| Role | Built-in model | Responsibility |
|---|---|---|
| `analyst` | Qwen4 Max | Requirement clarification, path classification, plan review (do it / how), architecture decisions |
| `planner` | Kimi K3.1 Pro | Plan design: file layout, task breakdown, interface contracts, writing the plan document |
| `coder` | Kimi K3.1 Pro | Implementation plus documentation backfill, reports, and spec maintenance: code/tests follow a plan/spec path; documentation-only work uses the brief as its spec |
| `reviewer` | Qwen3.8 Flash | Closing review: check acceptance criteria against evidence (was it actually done) |
| `scout` | DeepSeek V4.1 Flash | Exploration and bulk search (returns `file:line` evidence) |
| `vision` | Qwen3.8 Flash | Vision: image analysis, UI review, prototype reading, OCR (**the bound model must accept images**) |
| `fallback` | DeepSeek V4.1 Flash | Catch-all for unclassified lightweight tasks |

See [MODELS.en.md](./MODELS.en.md) for the built-in default model per role and how to rebind it.

### Delegation quality

Roles do not inherit the parent conversation or loaded skill bodies, so make each brief self-contained. Include background, goal, constraints, acceptance, known facts (`file:line`), and claims to verify. Facts need sources, and unreproducible facts are marked UNVERIFIED. A subagent's conclusion is input; the main model should spot-check quotes.

Documentation backfill, reports, and spec maintenance also go to `coder`; a documentation-only brief is the spec, no separate plan file is required, and the brief must name target files, factual sources, and style requirements. Do not route documentation-only work through `planner` first. It must not change code; mixed work stays within the files allowed by the plan or brief.

For the complete evidence rules and OpenSpec conventions, see [ADVANCED.en.md](ADVANCED.en.md#delegation-quality).

## 4. Configuration

There are two layers: the built-in table and panel overrides saved under Settings → Role Routing. With no overrides, or after "Restore official defaults" writes `enabled=true` + `roles=[]`, the seven built-in roles apply. Previously saved full tables are not migrated automatically. `rolegroup.jsonc` is no longer a configuration source.

### Fallback chains

Built-in roles fall back only to the two DeepSeek providers bundled with dsh: `deepseek-account` (account login, first) and `deepseek-official` (API key). For explicit configuration, resolution timing, and runtime limits, see [ADVANCED.en.md](ADVANCED.en.md#fallback-chains).

### Team compatibility (per-role opt-in)

`teamCompatible` is off by default. Enable it per role only when that role needs Team messages or shared tasks. Saving does not affect in-flight sessions or turn on Team mode for the root session. Prerequisites and permission boundaries are in [ADVANCED.en.md](ADVANCED.en.md#team-compatibility-per-role-opt-in).

## 5. Settings panel

- **Entry and layout**: Settings → Role Routing. The default page has provider-grouped role cards in two columns; click a card for its standalone editor, and returning from the detail page to the list keeps every draft. Narrow containers use one column.
- **Editing**: provider, model, reasoning effort, and summary stay up front; fallback routes, Team compatibility, persona, and tool name are under Advanced, closed by default. The save bar appears only with unsaved changes or save feedback.
- **Role management**: custom roles can be added, renamed, and deleted; built-in roles have no delete control. "Restore official defaults" appears only while the panel overrides the built-in table.
- **Failures**: validation, write, and conflict failures keep the draft so you can fix it and retry, or discard it explicitly.

### Usage statistics

The Usage statistics tab shows total calls, true failures, active roles, latest delegation, and per-role and effective-route distributions. Entering the tab, saving configuration, or clicking Refresh reads the data; unavailable statistics do not block configuration editing.

Statistics are stored locally in `~/.dsh/plugins/dsh-rolegroup/stats.json`, without task text or tool arguments. For debounce, multi-process limits, permissions, and old-host fallback, see [ADVANCED.en.md](ADVANCED.en.md#usage-statistics).

<p align="center">
  <img src="assets/screenshots/rolegroup-settings-panel.png" alt="Settings → Role Routing: role cards grouped by provider" width="820">
</p>

## 6. Diagnostics

`/rolegroup doctor` reads `$DSH_HOME/plugins/dsh-rolegroup/last-startup.json` and compares it with the live llm service. It lists roles, routes, availability, and repair hints; when a built-in fallback is active, it names both the primary and actual fallback routes.

| Command | What it does |
|---|---|
| `/rolegroup doctor` | Diagnose current bindings and availability; does not accept attachments |
| `/rolegroup init` | Print effective bindings as JSONC (nothing written); does not accept attachments |
| `/rolegroup stats` | Show local cumulative role-call statistics; does not accept attachments |
| `/rg <task>` | Inject the delegate-by-role directive; accepts images/files |
| `/rolegroup work <task>` | Long alias for `/rg` |

A healthy report starts with `dsh-rolegroup doctor — 7 个在册角色` and ends with `✅ 无异常`.

For an unregistered-provider repair example, snapshot warnings, and `init` export rules, see [ADVANCED.en.md](ADVANCED.en.md#diagnostic-details).

## 7. Development

```sh
npm install --omit=peer  # esbuild, without schemastery as a real copy
npm run link:deps        # symlink the deployment's schemastery
npm test                 # offline smoke suite; pretest runs link:deps
npm run build:client     # after editing src/client/** or lib/roles.js
```

Without `npm install`, tests fail with `ERR_MODULE_NOT_FOUND: esbuild`. Without `link:deps`, the plugin runs host-only and its Settings section is missing. See [CONTRIBUTING.md](CONTRIBUTING.md).

## 8. Credits

The role-to-model binding, persona convention, and rule that role subagents cannot delegate again are inspired by [oh-my-openagent](https://github.com/code-yeongyu/oh-my-openagent). Model pairings follow this plugin's own configuration and evaluation. More dsh plugins: [Awesome DSH Plugin](https://github.com/awesome-dsh-plugin/awesome-dsh-plugin).

## 9. License

MIT © Zhou.XiaoNing. See [LICENSE](LICENSE).
