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
  <a href="https://www.npmjs.com/package/dsh-rolegroup"><img src="https://img.shields.io/badge/version-0.21.1-4D6BFE" alt="version 0.21.1"></a>
  <a href="https://www.npmjs.com/package/dsh-rolegroup"><img src="https://img.shields.io/npm/dm/dsh-rolegroup?label=downloads" alt="npm downloads"></a>
  <a href="LICENSE"><img src="https://img.shields.io/npm/l/dsh-rolegroup" alt="MIT"></a>
  <img src="https://img.shields.io/badge/dsh-%E2%89%A50.4.0--rc.1-4D6BFE" alt="dsh >= 0.4.0-rc.1">
  <img src="https://img.shields.io/badge/roles-7-0f766e" alt="7 roles">
</p>

> A community-maintained DeepSeek Harness (dsh) plugin, not an official DeepSeek product.
>
> This README describes **0.21.1**. Requires dsh **≥ 0.4.0-rc.1** (verified on 0.4.0-rc.1).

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

dsh-rolegroup turns task types and model routes into role tools.

- **The role is the tool name**: seven built-in roles, `analyst` / `planner` / `coder` / `reviewer` / `scout` / `vision` / `fallback`; no route is needed at the call site.
- **Two configuration layers**: the built-in table plus optional panel overrides, applied to new sessions.
- **Diagnostics**: `/rolegroup doctor` lists effective routes, availability, and repair hints.
- **No orchestration**: DAGs, multi-round collaboration, and state stay with Agent Teams or other plugins.

## 2. Quick start

Requires dsh ≥ 0.4.0-rc.1; stay on 0.19.x for DSH 0.3.x. The commands below use the `web` profile.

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

Install esbuild first, then symlink the deployment's schemastery; keep that order.

</details>

```sh
dsh --profile web --dump-config | grep -A1 dsh-rolegroup   # should show - id: dsh-rolegroup
```

Restart `dsh web` and open a new session. The seven role tools should be in the tool list; you can also run `/rolegroup doctor`.

```sh
/rg <task>
```

`/rg` lets the main model choose a registered role and delegate the task; `/rolegroup work <task>` is the long alias. Both commands are main-session only and accept images and files.

For attachment rules and failure handling, see [ADVANCED.en.md](ADVANCED.en.md#attachments-and-vision).

## 3. Built-in roles

With no override, the plugin registers these seven roles. The table names models only; the provider comes from your configuration, and `/rolegroup doctor` reports the effective routes.

| Role | Built-in model | Responsibility |
|---|---|---|
| `analyst` | Qwen4 Max | Requirement clarification, path classification, plan review (do it / how), architecture decisions |
| `planner` | Kimi K3.1 Pro | Plan design: file layout, task breakdown, interface contracts, writing the plan document |
| `coder` | Kimi K3.2 Flash | Implementation plus documentation backfill, reports, and spec maintenance: code/tests follow a plan/spec path; documentation-only work uses the brief as its spec |
| `reviewer` | Qwen3.8 Flash | Closing review: check acceptance criteria against evidence (was it actually done) |
| `scout` | DeepSeek V4.1 Flash | Exploration and bulk search (returns `file:line` evidence) |
| `vision` | Qwen3.8 Flash | Vision: image analysis, UI review, prototype reading, OCR (**the bound model must accept images**) |
| `fallback` | DeepSeek V4.1 Flash | Catch-all for unclassified lightweight tasks |

See [MODELS.en.md](./MODELS.en.md) for defaults and rebinding. For delegation briefs, documentation work, and evidence rules, see [ADVANCED.en.md](ADVANCED.en.md#delegation-quality).

## 4. Configuration

There are two layers: the built-in table and panel overrides saved under Settings → Role Routing. With no overrides or after restoring official defaults, the seven built-in roles apply. Previously saved full tables are not migrated automatically, and `rolegroup.jsonc` is no longer read.

Built-in fallback chains use only dsh's bundled `deepseek-account` / `deepseek-official` providers. Team compatibility is off by default, applies to new sessions, and does not enable root Team mode. For permission and runtime limits, see [ADVANCED.en.md](ADVANCED.en.md#advanced-configuration).

## 5. Settings panel

- **Entry and layout**: Settings → Role Routing. The default page has provider-grouped role cards in two columns; click a card for its standalone editor, and returning from the detail page to the list keeps every draft.
- **Editing and management**: edit routes, reasoning effort, summaries, and personas; add, rename, or delete custom roles. Built-in roles have no delete control, and validation or write failures preserve drafts.
- **Catalog and balances**: failed catalog refreshes keep old values and never change drafts or saved bindings. Usage and balances are off by default and read only when enabled and their tab is active; credentials and query results are not persisted, role configuration is not changed, and the plugin never signs in or tops up. See [ADVANCED.en.md](ADVANCED.en.md#settings-panel-details).

### Usage statistics

The Usage statistics tab shows total calls, true failures, active roles, latest delegation, and per-role and effective-route distributions. Entering the tab, saving configuration, or clicking Refresh reads the data; unavailable statistics do not block configuration editing.

Statistics are stored locally in `~/.dsh/plugins/dsh-rolegroup/stats.json`, without task text or tool arguments. For debounce, multi-process limits, permissions, and old-host fallback, see [ADVANCED.en.md](ADVANCED.en.md#usage-statistics).

## 6. Diagnostics

`/rolegroup doctor` reads `$DSH_HOME/plugins/dsh-rolegroup/last-startup.json` and compares it with the live llm service. It lists roles, routes, availability, and repair hints; when a built-in fallback is active, it names both the primary and actual fallback routes.

| Command | What it does |
|---|---|
| `/rolegroup doctor` | Diagnose current bindings and availability; does not accept attachments |
| `/rolegroup stats` | Show local cumulative role-call statistics; does not accept attachments |
| `/rg <task>` | Inject the delegate-by-role directive; accepts images/files |
| `/rolegroup work <task>` | Long alias for `/rg` |

A healthy report starts with `dsh-rolegroup doctor — 7 个在册角色` and ends with `✅ 无异常`.

For an unregistered-provider repair example and snapshot warnings, see [ADVANCED.en.md](ADVANCED.en.md#diagnostic-details).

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
