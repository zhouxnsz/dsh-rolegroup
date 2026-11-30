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
  <a href="https://www.npmjs.com/package/dsh-rolegroup"><img src="https://img.shields.io/badge/version-0.14.0-4D6BFE" alt="version 0.14.0"></a>
  <a href="https://www.npmjs.com/package/dsh-rolegroup"><img src="https://img.shields.io/npm/dm/dsh-rolegroup?label=downloads" alt="npm downloads"></a>
  <a href="LICENSE"><img src="https://img.shields.io/npm/l/dsh-rolegroup" alt="MIT"></a>
  <img src="https://img.shields.io/badge/dsh-%E2%89%A50.2.1--rc.1-4D6BFE" alt="dsh >= 0.2.1-rc.1">
  <img src="https://img.shields.io/badge/roles-7-0f766e" alt="7 roles">
</p>

> A community-maintained DeepSeek Harness (dsh) plugin, not an official DeepSeek product.
>
> This README describes **0.14.0**. Requires dsh **≥ 0.2.1-rc.1** (verified on 0.2.2-rc.5). The settings-page nav icon only shows on dsh ≥ 0.2.2-rc.5; everything else works on older releases.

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
- **Delegation only, no orchestration**: one-off specialist delegation; DAGs, multi-round collaboration, and state stay with Agent Teams or other plugins.

| | Input | It handles | Limit |
|---|---|---|---|
| Bare `subagent` | Inherits the parent route by default; provider/model optional | nothing | custom routes must be selected again for each call |
| **Agent Teams** (official; 智能体团队) | task DAG / roster | who does what, dependencies, multi-round work | per-member provider/model requires Subagent model selection and session-allowed routes |
| **dsh-rolegroup** | roles, defined once | which model this kind of work uses | one-off specialist delegation; no orchestration |

rolegroup packages a fixed route, persona/preset, fallback chain, and diagnostics under each role name, so later calls reuse them without another round of model selection. They solve different problems. Agent Teams coordinates the work; rolegroup picks the model for a single delegation. The two can coexist in one deployment. A common pattern is to split expensive and cheap work: `reviewer` on a cheap model, `coder` on a strong one, with Agent Teams still doing the coordination.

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

If a third-party market rewrite drops the plugin, add it again. You can also search for `dsh-rolegroup` in the Plugin Market and install it — same flow underneath.

### From source

For development or local changes:

```sh
git clone https://github.com/zhouxnsz/dsh-rolegroup.git
cd dsh-rolegroup
npm install --omit=peer
npm run link:deps
dsh plugin --profile web add "link:$PWD"
```

`--omit=peer` installs the esbuild devDependency without pulling the peer `@deepseek-ai/schemastery` in as a real copy; `link:deps` then symlinks the deployment's schemastery into this repo, which the Settings panel needs for source installs. The reverse order breaks: a plain `npm install` puts a real copy there first, and `link:deps` **does not overwrite** an existing real directory. If you already have one, delete `node_modules/@deepseek-ai/schemastery` and rerun `link:deps`.

<details>
<summary>Alternative install: mount on the home layer (only to survive profile rewrites)</summary>

```sh
ln -sfn "$PWD" ~/.dsh/profiles/web/node_modules/dsh-rolegroup
cat >> ~/.dsh/cordis.patch.yml <<'YAML'
- insert:
    - id: dsh-rolegroup
      name: 'dsh-rolegroup'
YAML
```

The home layer survives profile rewrites, but it does not show up under "Installed" and has no toggle. Pick one; do not use both.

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

Fallback chains apply only when a role configuration provides fallbackModels; an explicitly configured role without that field does not inherit the built-in chain. The degraded and model-unadvertised warnings can coexist, and preflight risk names the actual fallback route.

Use `scout` for code location and fact-finding, `reviewer` for acceptance-criteria closing review, and `analyst` for design judgement. For code and tests, use `coder` when a structured plan or spec already exists (with its path supplied in the brief); if no implementation plan has been formed, you may delegate to `planner` first.

Documentation backfill, reports, and spec maintenance also go to `coder`; a documentation-only brief is the spec, no separate plan file is required, and the brief must name target files, factual sources, and style requirements. Do not route documentation-only work through `planner` first. It must not change code; mixed work stays within the files allowed by the plan or brief.

#### Working with specification-driven workflows

These are usage conventions, not a built-in OpenSpec integration.

- For OpenSpec, the main session should pass `coder` the `changeRoot` returned by `status`, plus the `contextFiles`, required context, and each task's `sourcePath` / `line` returned by `instructions apply`, rather than only the change name;
- When several `coder` agents run in parallel, only the main session checks off items in task status files; each `coder` changes code and tests only. With one `coder` working serially, it can check items off as directed by the apply skill;
- `openspec validate <change> --strict` checks structure. It does not replace verify or prove that specs were left unchanged; inspect `git diff` for spec changes.

## 4. Configuration

Two layers: the built-in table (factory defaults) and panel overrides (optional). A panel save applies to new sessions; `rolegroup.jsonc` is no longer a configuration source.

| Layer | What it is | When to use it |
|---|---|---|
| Built-in table | The seven factory bindings | Works with no configuration |
| Panel override | The table saved under Settings → 角色配置 | Change provider/model/persona |

With no overrides, or after "Restore official defaults" writes `enabled=true` + `roles=[]`, the current built-in table contains seven roles. A previously saved full table is not rewritten automatically: its `scribe` row remains a custom role with its route, persona, summary, and fallback chain intact; an old coder persona is not updated automatically.

### Fallback chains

Built-in roles ship a chain that only targets the two DeepSeek providers dsh bundles: **`deepseek-account` (account login) first**, since that is what most users have, then `deepseek-official` (API key):

```jsonc
"analyst": {
  "provider": "qwen-token-plan-cn",
  "model": "qwen4-max",
  "fallbackModels": ["deepseek-account/deepseek-flash", "deepseek-official/deepseek-flash", "deepseek-official/deepseek-v4-pro"]
}
```

The primary route and `fallbackModels` are resolved at startup or when a panel change triggers recomposition; selecting a fallback remounts the role tool and preset. Once a subtask has started, a 429, timeout, or interrupted stream does not automatically switch models and retry.

### Team compatibility (per-role opt-in)

`teamCompatible` is a per-role opt-in and is off by default; leave it off for ordinary one-off delegation and enable it per role only when you actually use root session Team mode. Select "Team compatibility" in the role editor under Settings → 角色配置 and save; the change applies to new sessions. It neither enables root session Team mode nor installs a Team package.

When enabled, the role preset keeps only the direct `@deepseek-ai/dsh-tool-subagent-control` child of the `delegation` group and forces `interrupt:false`. Derived tools such as `subagent`, `subagent_fork`, `workflow`, and `interrupt_agent` are removed, while `maxDepth:1` stays unchanged. The Host decides whether the four `team_task_*` tools appear based on root session Team mode. A non-Team root session does not gain task tools but still pays the control schema cost.

If the default preset has no control row (for example, `minimal`), the plugin does not add one: only that role fails registration, the log and `/rolegroup doctor` provide a diagnosis, and the other roles continue. Turn off Team compatibility for that role, or choose a default preset whose `delegation.config[]` directly contains control.

An opted-in role's child session can continue through messages, but persona read-only constraints apply to messages too. A message must not ask another session to bypass write constraints; writes still require the target session's own permissions and user authorization. The session permission preset is the hard boundary.

UNVERIFIED: the full root Team mode task and messaging flow has not been verified on a live installation.

## 5. Settings panel

- **Entry**: Settings → 角色配置.
- **Layout**: role list on the left, one-role editor on the right; one role at a time.
- **Drafts**: switching roles keeps every draft; only Save writes the table, and saved routes apply to new sessions.
- **Disabled state**: Save and Discard are disabled while there are no unsaved changes; edit any field to enable them. Use the X in the top-right to close the panel.
- **Custom roles**: removable from the list or the editor; built-in roles have no remove control.
- **Fallback routes**: read-only in configured order, with an explicit empty-chain message; they show saved configuration, not the route actually used at runtime.
- **Team compatibility**: the one-role editor has a checkbox. Checking it and saving writes `teamCompatible:true` on that row; unchecking it and saving removes the key, whose absence is equivalent to `false`. Toggling the checkbox only changes the draft until Save, and saved changes apply to new sessions.
- **Failures**: validation, write, and conflict failures keep the draft so you can fix it and retry, or discard it explicitly.

<p align="center">
  <img src="assets/screenshots/rolegroup-settings-panel.png" alt="Settings → 角色配置: role list on the left, one-role editor on the right, persistent save bar at the bottom" width="820">
</p>

<sub><i>Settings → 角色配置: one role at a time; switching keeps every draft, and the save bar stays visible.</i></sub>

## 6. Diagnostics

`/rolegroup doctor` reads the `$DSH_HOME/plugins/dsh-rolegroup/last-startup.json` snapshot and compares it with the live llm service. It lists each role's name, bound model, provider, and whether the model is available, with repair hints when something is wrong. When a built-in fallback is in effect it says so ("primary X unavailable, using built-in fallback Y").

| Command | What it does |
|---|---|
| `/rolegroup doctor` | Diagnose the current bindings and availability |
| `/rolegroup init` | Print the current effective bindings as JSONC (nothing written) |
| `/rg <task>` | Inject the delegate-by-role directive (main session) |

After installing, run `/rolegroup doctor` first. Healthy primary routes need no changes. A report that a built-in fallback is in use means the role works but is degraded; decide whether rebinding it in the panel is worthwhile. If a route is invalid or a role is pruned, open Settings → 角色配置 and fix the binding.

`/rolegroup init` only exports a JSONC snapshot of the current effective bindings for archiving or comparison. It writes no file, installs or migrates no configuration, does not enable Team, and is not a rebinding step. Entries with explicit `teamCompatible:true` include that key in the snapshot; missing or `false` values omit it.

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

For the install order and why, see §2 "From source". Without `npm install`, `npm test` fails with `ERR_MODULE_NOT_FOUND: esbuild`. Without `link:deps`, dsh prints `无法使用部署树的 @deepseek-ai/schemastery …` at startup and the plugin runs host-only: role tools still work, but the Settings section is missing. `pretest` runs `link:deps` automatically, but it likewise does not overwrite an existing real copy.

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
