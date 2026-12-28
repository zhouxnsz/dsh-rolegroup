# Roles and recommended models

This page lists the officially recommended model for each role.

| Role | Recommended model |
|---|---|
| `analyst` | `qwen4-max` |
| `planner` | `k3.1-pro` |
| `coder` | `k3.2-flash` |
| `reviewer` | `qwen3.8-flash` |
| `scout` | `deepseek-flash` |
| `vision` | `qwen3.8-flash` |
| `fallback` | `deepseek-flash` |

That table is the plugin's built-in default; with no override in the panel, it is what applies. To get back to
these values, click "Restore official defaults" in the panel.

The same model usually has several routes (subscription plan, pay-as-you-go, gateway), so the provider is up to
your configuration — `/rolegroup doctor` shows which route this machine actually uses.

## DeepSeek only

Without a qwen or kimi subscription none of the models above are reachable, and built-in roles fall back along
their chain to `deepseek-account/deepseek-flash` (account login; `deepseek-official` when there is no login).
`doctor` marks each such row as using a built-in fallback — that is a downgrade, not an error.

To put `analyst` / `reviewer` on the stronger `deepseek-v4-pro`, change **provider** to `deepseek-account` and
**model** to `deepseek-v4-pro` for those two rows in the panel, then save.

## Using your own provider

The provider dropdown only lists providers **registered on this machine**. After you configure a new one (own key
or login) and restart `dsh web`, it appears in the dropdown: pick it, pick a model, save — the change applies to
new sessions.

To add a role that the built-in table does not have, click "+ Add role"; the tool name is the role name.

## Model catalog freshness

The model catalog follows six signals: `llm/adapters-updated`, `llm/models-updated`, `settings/document-updated`, `credentials/record-updated`, `credentials/reference-updated`, and connection reset `connection/reset`. While the role settings panel is visible, a signal triggers a refresh; while hidden, it only marks the catalog stale without sending requests. Reopening does not refetch when fresh; stale, failed, or missing last-good catalogs refetch exactly once. The Refresh catalog control works in fresh, stale, and error states.

During a refresh and after a failure the last successful catalog stays visible (SWR) and is marked possibly out of date; an initial failure shows an error instead of an empty success. A partial snapshot is a success: successful providers take the new values, failed providers keep their last information and are marked possibly out of date individually, not confirmed unregistered. Refreshes, failures, and fills never change unsaved drafts, saved bindings, the current selection, primary routes, or fallback chains; old references outside the catalog stay marked unavailable. When stale, Fill with available models stays visible but disabled, and old reasoning metadata is display-only and does not raise save errors. There is no TTL, polling, or background prefetch. If event subscription fails, the panel says automatic refresh is unavailable and manual refresh remains.

## Usage and balance support matrix

| provider | Data | Source and boundary |
|---|---|---|
| opencode-go | Plan windows `rolling` / `weekly` / `monthly` | Official read-only usage; the Host resolves the key per read from the configured profile and credentials; reset times display in UTC+8 with the original ISO in a tooltip, and missing values stay unknown |
| deepseek-account | Account wallets: recharge and bonus balances | Reuses account `getBalance`; the Remote keeps original amount strings per currency, while the page shows two decimals and preserves the raw value in a tooltip; account funds, not token quota |
| qwen-token-plan-cn, deepseek-official, unknown providers | No entry | Not supported in this version; no placeholder or 0 |

The interface is owner-only and read-only, adds no HTTP route, and changes no role routes or fallback chains; credentials stay on the Host. OpenCode live responses and 401/403/429 semantics, plus DeepSeek live multi-currency balances, remain UNVERIFIED until an authorized read-only probe.

The usage page's master switch is off by default. Enabling it stores only the independent `usageEnabled` boolean preference in the plugin's settings Config, using the Host channel shared by Web and Desktop. It survives reloads and plugin reloads until manual removal. Queries run only while it is enabled and that tab is active; data and credentials are not persisted. Only the two card types above appear, with a 720px content cap on wide screens; unconfigured entries never show 0, and only unused, unconfigured providers are placed in individual collapsible sections.
