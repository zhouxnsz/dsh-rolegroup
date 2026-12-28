# Advanced usage and troubleshooting

For installation, the role table, and common commands, see [README.en.md](README.en.md). This page covers attachments, delegation briefs, fallback chains, Team compatibility, catalog freshness, balances, statistics, and diagnostic details.

## Attachments and vision

`/rg` and `/rolegroup work` accept both images and files, including an attachment-only call with no task text. The original attachment blocks are injected in submission order with the delegation directive. Its manifest lists each display name, type-specific metadata, and the host path mapped for the current execution environment; the main model should copy the relevant path verbatim into the child role's brief. With no task text, the directive asks for clarification from the attachments and, when needed, a user question instead of guessing.

Stored copies are read-only: copy an attachment to a writable location before modifying it. Only child roles sharing this execution environment can read the manifest paths, and a child that cannot read one should report the limitation.

The configurable defaults of the local attachment backend are 20 images per message, 50 MiB per image, 200 MiB total image bytes, 64,000,000 pixels, and 65,535 pixels per side. Files are stored as their original bytes, with no byte limit on files. The `/rg` handler does not repeat these checks.

A normal prompt containing an image preflights the main route's image capability and rejects a text-only route. `/rg` uses command injection and skips that prompt preflight. A text-only main route receives `sha8` placeholder text containing only the first 8 characters of the image sha; the manifest's mediaType, dimensions, and mapped paths can still be delegated to an image-capable registered role. A child role that reads an image must have `image` in its effective route's declared inputs, or `read_image` fails with `IMAGE_UNSUPPORTED_MODEL`. For example, the maintainer's default `qwen4-max` route is text-only; check your effective route with `/rolegroup doctor` and the model catalog.

In a session's `context` node, image and file blocks currently render as generic JSON blocks. This presentation does not change the content injected into the model.

A turn injected by `rolegroup` has no Retry button after it fails. `UNSUPPORTED_CONTENT` is not automatically retried either, so submit the command again. Other error codes follow the upstream retry policy.

## Delegation quality

Roles do not inherit the parent session's conversation history or the bodies of skills already loaded there. The role preset recomposes the project `AGENTS.md` instructions and skill catalog for the child session's cwd, so the brief still needs to be self-contained. The plugin gives the main model a fixed template in the system prompt:

- A brief should state: background, goal, constraints, acceptance, known facts (`file:line`), claims to verify;
- Factual conclusions need verifiable evidence: `file:line` for code, command and output for runtime results, region/coordinates for images, and original sources for external facts; quote verbatim, and unreproducible facts are marked UNVERIFIED;
- Do not prescribe the expected verdict distribution ("should be all true / should find problems"); ask for itemized judgements and evidence;
- A subagent's conclusion is input, not a verdict. Spot-check quotes; do not adopt a confident report that cannot show evidence.

Documentation backfill, reports, and spec maintenance also go to `coder`; a documentation-only brief is the spec, no separate plan file is required, and the brief must name target files, factual sources, and style requirements. Documentation-only work must not change code; mixed work stays within the files allowed by the plan or brief.

Delegation is not the default action. Delegate only when the deliverable, write ownership, acceptance, and benefit from the role's model are explicit; if there is no clear benefit, keep the work in the main session. The main session owns execution batches, dependencies, integration, the final diff, and stopping. Continue the same implementation through `send_message`, keep one writer for a shared file, and involve reviewers at frozen integration or high-risk checkpoints. Stop on repeated failures, transport errors, or a lack of new evidence; never retry automatically. The main session reads the on-disk state before taking over. Do not start new child tasks after the user questions scope or elapsed time.

### Working with specification-driven workflows

These are usage conventions, not a built-in OpenSpec integration.

- OpenSpec checkboxes are acceptance items, not a delegation count. The main session first forms independently deliverable execution batches. Small edits, repeated iteration in the same files, or work needing continuous coordination can stay in the main session; use `coder` only when its model offers a real benefit;
- For OpenSpec, the main session should pass `coder` the `changeRoot` returned by `status`, plus the `contextFiles`, required context, and each task's `sourcePath` / `line` returned by `instructions apply`, rather than only the change name;
- When several `coder` agents run in parallel, only the main session checks off items in task status files; each `coder` changes code and tests only. With one `coder` working serially, it can check items off as directed by the apply skill;
- `openspec validate <change> --strict` checks structure. It does not replace verify or prove that specs were left unchanged; inspect `git diff` for spec changes.

## Advanced configuration

Restore official defaults writes `enabled=true` + `roles=[]`: zero overrides fall back to the built-in table, and a previously saved explicit table is not migrated automatically by a new release.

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

## Settings panel details

### Panel behavior

- **Layout**: each card shows the role name, model, and fallback count. "‹ All roles" returns to the card wall.
- **Summary**: the list header shows "7 roles · 3 providers · 4 models" plus the configuration source (official defaults or panel overrides); the detail page does not repeat these statistics.
- **Common vs advanced**: the detail page keeps provider, model, reasoning effort (the control is hidden when the model declares none), and summary up front; fallback routes, Team compatibility, persona, and the tool name live under Advanced, closed by default.
- **Drafts and disabled state**: the save bar works in both views and takes no space while clean; Discard and Save become available once a field changes. Returning to the list remains available when settings are read-only. Use the X in the top-right to close the panel.
- **Custom roles**: adding one opens its detail page directly. Delete a custom role from its detail page to return to the list; built-in roles have no delete control. Restore official defaults appears only at the end of the list while the panel overrides the built-in table.
- **Fallback routes**: read-only in configured order, with an explicit empty-chain message; they show saved configuration, not the route actually used at runtime.
- **Team compatibility**: opt in per role; see the prerequisites and limits above.
- **Failures**: validation, write, and conflict failures keep the draft so you can fix it and retry, or discard it explicitly.

### Model catalog freshness

Six signals drive the model catalog: five Remote events `llm/adapters-updated`, `llm/models-updated`, `settings/document-updated`, `credentials/record-updated`, `credentials/reference-updated`, plus connection reset `connection/reset`. While the panel is visible, any signal triggers a refresh; while hidden, it only marks the catalog stale without sending a request. Reopening the panel does not refetch when fresh; stale, cold/warm error, or a missing last-successful catalog each refetch once. The manual Refresh catalog control stays available in fresh, stale, and error states and starts one request immediately; there is no TTL, polling, or background prefetch.

During a refresh the last successful catalog stays visible (SWR). A failed refresh keeps old values and marks them possibly out of date; an initial failure shows a cold error and never presents an empty catalog as success. A partial snapshot is still a success: successful providers use new values, while failed providers keep their previous information and are marked possibly out of date individually, not confirmed unregistered. Refreshes and failures never change unsaved drafts, saved bindings, the current selection, primary routes, or fallback chains; old references outside the catalog stay marked unavailable. When stale or a provider may be out of date, Fill with available models stays visible but disabled, old reasoning metadata is display-only and does not add save errors, and only fresh confirmed providers regain fill and hard validation.

If the host omits a catalog signal or subscription fails, the panel says automatic refresh is unavailable; the other events, statistics tab, settings section, and manual refresh keep working. Client delivery of some events has not been verified in real hosts and depends on the host version.

### Usage and balances

Usage and balances is the third tab, after Role configuration and Usage statistics. Its master switch is off by default. Once enabled, the independent `usageEnabled` boolean preference is saved through the plugin's settings Config and survives Cmd+R, new controllers, and plugin reloads until the user turns it off and the preference is removed. This plugin-level field stays separate from role rows and uses the Host settings channel shared by Web and Desktop. No usage values, balances, credentials, or query results are persisted. Reads require both an enabled switch and an active usage tab; mounting, staying on another tab, or being switched off sends no query. Turning it off or leaving the tab hides values immediately and invalidates in-flight responses. Returning to an enabled tab starts a fresh query, and manual Refresh remains available while enabled and active.

The page shows only the OpenCode Go plan-window card and the DeepSeek account-wallet card. Its content is capped at 720px on wide screens and naturally fills 100% of narrower containers; rolling, weekly, and monthly windows stack vertically in that order. Reset times use `yyyy年MM月dd日 HH:mm:ss` in Asia/Shanghai (UTC+8), with the original ISO value preserved in the tooltip. When a provider's latest read fails, its previous values and the new safe error appear together until a later success clears the error. Unconfigured providers say so. Through the official `settings.notice` `openSettings` bridge, OpenCode opens `models` and a DeepSeek account opens `account`; if navigation is unavailable, only configuration guidance is shown. Role-related or configured providers stay in the main list; only unused, unconfigured providers get individual collapsible Connectable sections whose summaries still say Not configured.

The Host exposes a read-only `rolegroupUsage/read` (Typert child fiber) only to owner callers, checking the call principal inside the method; it registers no non-owner policy or HTTP route and never changes role routes, drafts, bindings, or fallback chains. Results contain only `opencode-go` and `deepseek-account`, discriminated as `usage-windows`, `wallets`, `unconfigured`, `unsupported`, or `error`; Qwen and `deepseek-official` produce no entry.

Each OpenCode Go read locates `apiKeyEnv` in the `opencode-go` settings profile; when absent, only the documented `OPENCODE_API_KEY` default is used through the credentials service, and a missing explicit reference never falls back to that default. The Host calls the fixed `GET https://opencode.ai/inference/go/v1/usage` with a Host-side Bearer header, `redirect:'error'`, and an AbortController timeout; missing percentages or reset times remain unknown, never 0 or fabricated times. DeepSeek only reuses `deepseek-account`'s `getBalance`. The Remote preserves original amount strings per recharge/bonus wallet and currency; the page rounds to two decimal places with string arithmetic, and the full original value remains in the amount's tooltip. These are account funds, not token quota, and the integration never signs in, out, or tops up. Missing configuration or credentials returns `unconfigured` without external queries. One provider's failure leaves the other's success intact; errors carry only fixed codes and safe messages, and credentials, masked previews, or paths never enter results or logs. OpenCode's live response and 401/403/429 semantics and DeepSeek's live multi-currency balances remain UNVERIFIED until a separate authorized read-only probe.

### Usage statistics

The Role Routing page has three segmented tabs: Role configuration, Usage statistics, and Usage and balances. The statistics page shows four totals: calls, true failures, active roles, and latest delegation. Two-line role rows are sorted by call count and include the model chip, true failures, historical fallback count, latest use, and a proportional bar. Separate sections list failures and noise (true failures by code/role, user cancellation, nested delegation rejection, unknown tools, and uncoded failures; only true failures enter the overview) and effective route distribution (primary, fallback, unknown, and per-route details).

Entering the statistics tab reads once, a configuration save triggers another read, and Refresh reads on demand. Channel-unavailable, permission-denied, and read-failure states have distinct notices without affecting configuration editing or saving. Roles removed from the current configuration keep their history and appear greyed out as “Removed”.

Accumulation starts when this feature is enabled, with `statsEpoch` as the starting point. Disk writes have a one-second debounce window; this is local, non-audit-grade accounting. Concurrent processes sharing one `DSH_HOME` may undercount, an accepted limitation. The file is `~/.dsh/plugins/dsh-rolegroup/stats.json`. It stores role names, counts, routes, and timestamps, never task text or tool arguments; a damaged snapshot starts again from zero.

The settings page reads through the Typert Remote endpoint `rolegroupStats/read`: zero arguments, `src-json`, owner-only, and not an HTTP route. The liveshare viewer's fixed action list excludes this endpoint, so the upstream policy is expected to deny it automatically; live viewer verification is UNVERIFIED. On older hosts without the typert surface, statistics fall back to the `/rolegroup stats` command and role functionality is unaffected.

`/rolegroup stats` and the settings statistics tab read the same in-memory statistics; the command does not reread `stats.json`.

## Diagnostic details

If a role's provider is not registered, an error block is appended below the table and the provider is marked ❌. The role is not registered. This matters most for a fallback role: a skipped fallback route does not exist. The built-in `fallback` role uses `deepseek-official` because that provider is always registered:

```text
❌ fallback：provider "example-provider" 当前未注册（在用：deepseek-official, kimi-coding, qwen-token-plan-cn）
   修复：① 检查该适配器的 key/额度；② 或在面板里把 fallback 改用已注册 provider。
```

A snapshot older than 7 days, or one that looks hand-edited, gets a ⚠️ but the table is still printed; when the llm service is down the availability column shows ➖.
