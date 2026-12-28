window.__ModuleLoader__.load({
	id: "dsh-rolegroup",
	factory: (require) => {
		var module = { exports: {} };
		var exports = module.exports;
var __create = Object.create;
var __defProp = Object.defineProperty;
var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
var __getOwnPropNames = Object.getOwnPropertyNames;
var __getProtoOf = Object.getPrototypeOf;
var __hasOwnProp = Object.prototype.hasOwnProperty;
var __esm = (fn, res, err) => function __init() {
  if (err) throw err[0];
  try {
    return fn && (res = (0, fn[__getOwnPropNames(fn)[0]])(fn = 0)), res;
  } catch (e) {
    throw err = [e], e;
  }
};
var __export = (target, all) => {
  for (var name in all)
    __defProp(target, name, { get: all[name], enumerable: true });
};
var __copyProps = (to, from, except, desc) => {
  if (from && typeof from === "object" || typeof from === "function") {
    for (let key of __getOwnPropNames(from))
      if (!__hasOwnProp.call(to, key) && key !== except)
        __defProp(to, key, { get: () => from[key], enumerable: !(desc = __getOwnPropDesc(from, key)) || desc.enumerable });
  }
  return to;
};
var __toESM = (mod, isNodeMode, target) => (target = mod != null ? __create(__getProtoOf(mod)) : {}, __copyProps(
  // If the importer is in node compatibility mode or this is not an ESM
  // file that has been converted to a CommonJS file using a Babel-
  // compatible transform (i.e. "__esModule" has not been set), then set
  // "default" to the CommonJS "module.exports" for node compatibility.
  isNodeMode || !mod || !mod.__esModule ? __defProp(target, "default", { value: mod, enumerable: true }) : target,
  mod
));
var __toCommonJS = (mod) => __copyProps(__defProp({}, "__esModule", { value: true }), mod);

// src/client/stats-view.js
function emptyRole(toolName) {
  return {
    toolName,
    total: 0,
    succeeded: 0,
    trueFailures: 0,
    uncodedFailures: 0,
    cancelled: 0,
    nestedAttempts: 0,
    unknownTools: 0,
    degraded: 0,
    failureCodes: [],
    routes: [],
    firstCountedAt: null,
    lastUsedAt: null
  };
}
function deepFreeze2(value) {
  if (value === null || typeof value !== "object" || Object.isFrozen(value)) return value;
  for (const child of Object.values(value)) deepFreeze2(child);
  return Object.freeze(value);
}
function routeDetail(role, route) {
  if (route.kind === "unknown") return `${role.toolName} \u2192 unknown/${route.reason}`;
  const primary = route.kind === "fallback" ? `\uFF08\u4E3B ${route.primary}\uFF09` : "";
  return `${role.toolName} \u2192 ${route.provider}/${route.model}${primary}`;
}
function formatStatsDate(value) {
  if (value === null || value === void 0 || value === "") return null;
  const date = new Date(value);
  if (typeof value === "string" && value.trim() === "") return null;
  if (!Number.isFinite(date.getTime())) return null;
  return `${date.getFullYear()}-${padTime(date.getMonth() + 1)}-${padTime(date.getDate())}`;
}
function formatStatsTimestamp(value, now, labels) {
  if (value === null || value === void 0 || value === "") return labels.never;
  const target = new Date(value);
  const current = now instanceof Date ? now : new Date(now);
  if (!Number.isFinite(target.getTime()) || !Number.isFinite(current.getTime())) return labels.never;
  if (target.getFullYear() !== current.getFullYear()) return formatStatsDate(value);
  const days = localDayNumber(current) - localDayNumber(target);
  if (days === 0) return `${labels.today} ${padTime(target.getHours())}:${padTime(target.getMinutes())}`;
  if (days === 1) return labels.yesterday;
  if (days >= 2 && days <= 6) return labels.days.replace("{count}", String(days));
  return formatStatsDate(value);
}
function projectStatsView({ effectiveRows = [], statsPayload = {}, now = /* @__PURE__ */ new Date() } = {}) {
  const nowMs = (now instanceof Date ? now : new Date(now)).getTime();
  const currentByName = new Map(effectiveRows.map((row) => [row.toolName, row]));
  const statsByName = new Map((Array.isArray(statsPayload?.roles) ? statsPayload.roles : []).map((role) => [role.toolName, role]));
  const effectiveRoutes = new Map((Array.isArray(statsPayload?.effectiveRoutes) ? statsPayload.effectiveRoutes : []).map((route) => [route.toolName, route]));
  const names = /* @__PURE__ */ new Set([...currentByName.keys(), ...statsByName.keys()]);
  const rows = [...names].map((toolName) => {
    const current = currentByName.get(toolName);
    const role = statsByName.get(toolName) ?? emptyRole(toolName);
    const currentRoute = effectiveRoutes.get(toolName);
    const historicalRoute = role.routes.find((route) => route.kind === "primary" || route.kind === "fallback");
    const provider = currentRoute?.provider ?? current?.provider ?? historicalRoute?.provider ?? "";
    const model = currentRoute?.model ?? current?.model ?? historicalRoute?.model ?? "";
    return {
      ...role,
      removed: current === void 0,
      idle: role.total === 0,
      currentDegraded: currentRoute?.kind === "fallback",
      provider,
      model,
      routeLabel: provider && model ? `${provider}/${model}` : "",
      ratio: 0
      // 全部行建好后按当前最大 total 计算
    };
  });
  rows.sort((left, right) => right.total - left.total || left.toolName.localeCompare(right.toolName));
  const maxTotal = Math.max(0, ...rows.map((row) => row.total));
  for (const row of rows) row.ratio = maxTotal === 0 ? 0 : row.total / maxTotal;
  const summary = {
    total: rows.reduce((sum, row) => sum + row.total, 0),
    trueFailures: rows.reduce((sum, row) => sum + row.trueFailures, 0),
    active: rows.filter((row) => currentByName.has(row.toolName) && row.total > 0).length,
    current: effectiveRows.length,
    lastUsedAt: rows.reduce((latest, row) => {
      if (typeof row.lastUsedAt !== "string") return latest;
      if (latest === null) return row.lastUsedAt;
      return Date.parse(row.lastUsedAt) > Date.parse(latest) ? row.lastUsedAt : latest;
    }, null)
  };
  const failures = [];
  for (const row of rows) {
    for (const failure of row.failureCodes) {
      failures.push({ kind: "failure", code: failure.code, toolName: row.toolName, count: failure.count });
    }
  }
  for (const [kind, key] of [["cancelled", "cancelled"], ["nested", "nestedAttempts"], ["unknown", "unknownTools"], ["uncoded", "uncodedFailures"]]) {
    failures.push({ kind, count: rows.reduce((sum, row) => sum + row[key], 0) });
  }
  const routes = ["primary", "fallback", "unknown"].map((kind) => ({
    kind,
    count: rows.reduce((sum, row) => sum + row.routes.filter((route) => route.kind === kind).reduce((count, route) => count + route.count, 0), 0)
  }));
  const routedTotal = routes.reduce((sum, route) => sum + route.count, 0);
  for (const route of routes) route.percent = routedTotal === 0 ? 0 : Math.round(route.count / routedTotal * 100);
  const routeDetails = [];
  for (const row of rows) {
    for (const route of row.routes) {
      routeDetails.push({ kind: route.kind, toolName: row.toolName, label: routeDetail(row, route), count: route.count });
    }
  }
  return deepFreeze2({
    now: nowMs,
    summary,
    rows,
    failures,
    routes,
    routeDetails,
    statsEpoch: statsPayload?.statsEpoch ?? null,
    updatedAt: statsPayload?.updatedAt ?? null
  });
}
var padTime, localDayNumber;
var init_stats_view = __esm({
  "src/client/stats-view.js"() {
    padTime = (value) => String(value).padStart(2, "0");
    localDayNumber = (date) => Math.floor(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()) / 864e5);
  }
});

// src/client/settings-navigation.js
var settings_navigation_exports = {};
__export(settings_navigation_exports, {
  UsageSettingsNavigationBridge: () => UsageSettingsNavigationBridge
});
function UsageSettingsNavigationBridge(props) {
  React.useEffect(() => {
    const { controller, openSettings } = props;
    controller.setModelSettingsNavigator(openSettings);
    return () => controller.setModelSettingsNavigator(void 0);
  }, [props.controller, props.openSettings]);
  return null;
}
var React;
var init_settings_navigation = __esm({
  "src/client/settings-navigation.js"() {
    React = __toESM(require("react"), 1);
  }
});

// src/client/settings-nav-icon.js
var settings_nav_icon_exports = {};
__export(settings_nav_icon_exports, {
  NAV_GLYPH_CIRCLE: () => NAV_GLYPH_CIRCLE,
  NAV_GLYPH_PATHS: () => NAV_GLYPH_PATHS,
  NavGlyph: () => NavGlyph,
  buildNavGlyph: () => buildNavGlyph,
  renderNavGlyph: () => renderNavGlyph
});
function buildNavGlyph(props = {}) {
  const size = typeof props.size === "number" && props.size > 0 ? props.size : 16;
  return {
    tag: "svg",
    props: {
      xmlns: "http://www.w3.org/2000/svg",
      viewBox: "0 0 16 16",
      width: size,
      height: size,
      fill: "none",
      stroke: "currentColor",
      strokeWidth: 1.2,
      strokeLinejoin: "round",
      strokeLinecap: "round",
      "aria-hidden": "true"
    },
    children: [
      { tag: "path", props: { d: NAV_GLYPH_PATHS[0] } },
      { tag: "circle", props: { ...NAV_GLYPH_CIRCLE, fill: "currentColor", stroke: "none" } },
      { tag: "path", props: { d: NAV_GLYPH_PATHS[1] } }
    ]
  };
}
function NavGlyph(props) {
  const g = buildNavGlyph(props);
  return React2.createElement(
    g.tag,
    g.props,
    ...g.children.map((c) => React2.createElement(c.tag, c.props))
  );
}
function renderNavGlyph(React3, glyph) {
  return React3.createElement(
    glyph.tag,
    glyph.props,
    ...glyph.children.map((c) => React3.createElement(c.tag, c.props))
  );
}
var React2, NAV_GLYPH_PATHS, NAV_GLYPH_CIRCLE;
var init_settings_nav_icon = __esm({
  "src/client/settings-nav-icon.js"() {
    React2 = __toESM(require("react"), 1);
    NAV_GLYPH_PATHS = [
      "M8 1.7 13.4 4.8v6.4L8 14.3 2.6 11.2V4.8Z",
      "M8 6.4V4.7M6.7 8.7 5.3 9.5M9.3 8.7 10.7 9.5"
    ];
    NAV_GLYPH_CIRCLE = { cx: 8, cy: 8, r: 1.35 };
  }
});

// src/client/meta.js
var PLUGIN_VERSION, PLUGIN_REPO_URL;
var init_meta = __esm({
  "src/client/meta.js"() {
    PLUGIN_VERSION = true ? "0.21.0" : "dev";
    PLUGIN_REPO_URL = "https://github.com/zhouxnsz/dsh-rolegroup";
  }
});

// src/client/styles.js
var CARD_CSS;
var init_styles = __esm({
  "src/client/styles.js"() {
    CARD_CSS = ".dsh-rg-card{position:relative;display:flex;flex-direction:column;min-width:0;min-height:100%;gap:12px;container-type:inline-size}.dsh-rg-headBlock,.dsh-rg-summaryLine,.dsh-rg-globalNotices,.dsh-rg-roleCards,.dsh-rg-roleDetail{min-width:0}.dsh-rg-headBlock{display:grid;gap:8px}.dsh-rg-head{display:flex;justify-content:space-between;align-items:center;gap:16px;min-width:0}.dsh-rg-titleRow{display:flex;align-items:baseline;gap:8px;min-width:0;flex-wrap:wrap}.dsh-rg-title{margin:0;font-size:16px;line-height:24px;font-weight:600;color:var(--dsw-alias-label-primary)}.dsh-rg-version{font-size:11px;line-height:16px;color:var(--dsw-alias-label-tertiary);font-variant-numeric:tabular-nums;white-space:nowrap}.dsh-rg-description{margin:0;font-size:12px;line-height:18px;color:var(--dsw-alias-label-tertiary)}.dsh-rg-headActions{display:flex;align-items:center;flex:none}.dsh-rg-action{display:inline-flex;align-items:center;justify-content:center;width:28px;height:28px;box-sizing:border-box;color:var(--dsw-alias-label-secondary);background:transparent;border:0;border-radius:8px;cursor:pointer}.dsh-rg-action:hover{background:var(--dsw-alias-interactive-bg-hover)}.dsh-rg-summaryLine{display:flex;align-items:center;justify-content:space-between;gap:8px;min-height:36px;box-sizing:border-box;flex-wrap:wrap;padding:4px 12px;background:var(--dsw-alias-bg-module-platform);border-radius:12px}.dsh-rg-summaryText{margin:0;font-size:12px;line-height:18px;color:var(--dsw-alias-label-secondary);font-variant-numeric:tabular-nums}.dsh-rg-summaryActions{display:flex;align-items:center;justify-content:flex-end;gap:12px;min-width:0;flex-wrap:wrap}.dsh-rg-statusPill{display:inline-flex;align-items:center;gap:4px;max-width:100%;box-sizing:border-box;border:.5px solid var(--dsw-alias-border-l3);border-radius:999px;padding:0 6px;font-size:11px;line-height:16px;font-weight:500;color:var(--dsw-alias-label-secondary);white-space:nowrap}.dsh-rg-statusDot{flex:none;width:6px;height:6px;border-radius:999px;background:var(--dsw-alias-label-secondary)}.dsh-rg-status-warn .dsh-rg-statusDot{background:var(--dsw-alias-state-warn-label)}.dsh-rg-status-error .dsh-rg-statusDot{background:var(--dsw-alias-state-error-primary)}.dsh-rg-status-on .dsh-rg-statusDot{background:var(--dsw-alias-state-success-primary)}.dsh-rg-chip{display:inline-flex;align-items:center;min-width:0;max-width:100%;box-sizing:border-box;border:.5px solid var(--dsw-alias-border-l3);border-radius:8px;padding:0 6px;font-size:11px;line-height:16px;font-weight:500;color:var(--dsw-alias-label-secondary);white-space:nowrap}.dsh-rg-globalNotices{display:grid;gap:6px}.dsh-rg-globalNotices:empty{display:none}.dsh-rg-notice,.dsh-rg-empty{margin:0;font-size:12px;line-height:18px;color:var(--dsw-alias-label-tertiary);overflow-wrap:anywhere}.dsh-rg-catalogError{color:var(--dsw-alias-state-error-primary);display:flex;justify-content:space-between;align-items:center;gap:12px;font-size:12px;line-height:18px}.dsh-rg-catalogError button,.dsh-rg-retry{color:var(--dsw-alias-label-primary);cursor:pointer;background:transparent;border:0;padding:0;font:inherit}.dsh-rg-gapNotice{display:flex;justify-content:space-between;align-items:center;gap:12px;flex-wrap:wrap;font-size:12px;line-height:18px;color:var(--dsw-alias-label-secondary)}.dsh-rg-gapNotice button{flex:none;height:28px;box-sizing:border-box;color:var(--dsw-alias-label-primary);cursor:pointer;background:transparent;border:.5px solid var(--dsw-alias-border-l3);border-radius:8px;padding:4px 8px;font-family:inherit;font-size:12px}.dsh-rg-roleCards{display:grid;gap:18px}.dsh-rg-providerGroup{display:grid;gap:6px;min-width:0}.dsh-rg-groupHead{display:flex;align-items:center;justify-content:space-between;gap:8px;padding:0 2px;font-size:12px;line-height:18px}.dsh-rg-groupProvider{display:flex;align-items:center;gap:8px;min-width:0;font-family:var(--dsw-font-mono,ui-monospace,SFMono-Regular,Menlo,monospace);font-weight:600;color:var(--dsw-alias-label-secondary);overflow-wrap:anywhere}.dsh-rg-providerDot{flex:none;width:8px;height:8px;border-radius:999px;background:var(--dsw-alias-label-tertiary)}.dsh-rg-providerGroup .dsh-rg-providerDot.dsh-rg-groupGap{background:var(--dsw-alias-state-error-primary)}.dsh-rg-groupCount{flex:none;color:var(--dsw-alias-label-tertiary);font-variant-numeric:tabular-nums;font-weight:400}.dsh-rg-cardGrid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px;min-width:0}.dsh-rg-roleCard{display:flex;flex-direction:column;gap:12px;min-width:0;min-height:92px;box-sizing:border-box;padding:12px;text-align:left;font-family:inherit;color:var(--dsw-alias-label-primary);background:var(--dsw-alias-bg-layer-1);border:.5px solid var(--dsw-alias-border-l4);border-radius:16px;cursor:pointer}.dsh-rg-roleCard:hover{background:var(--dsw-alias-interactive-bg-hover)}.dsh-rg-roleCardTop{display:flex;align-items:center;gap:8px;min-width:0}.dsh-rg-roleNameRow{display:flex;align-items:center;gap:4px;flex-wrap:wrap;min-width:0}.dsh-rg-roleName{font-size:14px;line-height:20px;font-weight:600;overflow-wrap:anywhere}.dsh-rg-roleCardMeta{display:flex;align-items:center;justify-content:space-between;gap:8px;min-width:0}.dsh-rg-modelChip{font-family:var(--dsw-font-mono,ui-monospace,SFMono-Regular,Menlo,monospace);font-size:12px;overflow:hidden;text-overflow:ellipsis;background:var(--dsw-alias-bg-module-platform)}.dsh-rg-fallbackShort{flex:none;font-size:11px;line-height:16px;color:var(--dsw-alias-label-tertiary);font-variant-numeric:tabular-nums;white-space:nowrap}.dsh-rg-rowChevron{margin-left:auto;flex:none;font-size:16px;line-height:24px;color:var(--dsw-alias-label-tertiary);text-align:center}.dsh-rg-avatar{display:grid;place-items:center;flex:none;width:28px;height:28px;box-sizing:border-box;border-radius:8px;background:var(--dsw-alias-interactive-bg-hover);font-size:12px;line-height:16px;font-weight:600;color:var(--dsw-alias-label-secondary)}.dsh-rg-avatar-detail{width:40px;height:40px;border-radius:12px;font-size:16px;line-height:20px}.dsh-rg-provider-qwen .dsh-rg-providerDot{background:#4d6bfe}.dsh-rg-provider-kimi .dsh-rg-providerDot{background:#8b5cf6}.dsh-rg-provider-deepseek .dsh-rg-providerDot{background:#14b8a6}.dsh-rg-avatar.dsh-rg-provider-qwen{background:#edf0ff;color:#3f5be0}.dsh-rg-avatar.dsh-rg-provider-kimi{background:#f2edff;color:#7c4ee4}.dsh-rg-avatar.dsh-rg-provider-deepseek{background:#e8f8f5;color:#0d9488}body[data-ds-dark-theme] .dsh-rg-provider-qwen .dsh-rg-providerDot{background:#7d94ff}body[data-ds-dark-theme] .dsh-rg-provider-kimi .dsh-rg-providerDot{background:#b39bff}body[data-ds-dark-theme] .dsh-rg-provider-deepseek .dsh-rg-providerDot{background:#4fd8c8}body[data-ds-dark-theme] .dsh-rg-providerGroup .dsh-rg-providerDot.dsh-rg-groupGap{background:var(--dsw-alias-state-error-primary)}body[data-ds-dark-theme] .dsh-rg-avatar.dsh-rg-provider-qwen{background:#293254;color:#b4c2ff}body[data-ds-dark-theme] .dsh-rg-avatar.dsh-rg-provider-kimi{background:#342c49;color:#d3c4ff}body[data-ds-dark-theme] .dsh-rg-avatar.dsh-rg-provider-deepseek{background:#173b38;color:#9ff0e6}body[data-ds-dark-theme] .dsh-rg-roleCard,body[data-ds-dark-theme] .dsh-rg-detailForm,body[data-ds-dark-theme] .dsh-rg-savebar{background:var(--dsw-alias-bg-layer-2)}.dsh-rg-cardsEmpty{display:grid;gap:6px;padding:16px;border:.5px dashed var(--dsw-alias-border-l3);border-radius:16px}.dsh-rg-roleDetail{display:grid;gap:16px}.dsh-rg-back{justify-self:start;display:inline-flex;align-items:center;gap:4px;height:28px;box-sizing:border-box;padding:0 8px;color:var(--dsw-alias-label-secondary);cursor:pointer;background:transparent;border:0;border-radius:8px;font-family:inherit;font-size:12px;line-height:18px}.dsh-rg-back:hover{background:var(--dsw-alias-interactive-bg-hover);color:var(--dsw-alias-label-primary)}.dsh-rg-detailHead{display:flex;align-items:center;gap:12px;min-width:0}.dsh-rg-detailIdentity{min-width:0}.dsh-rg-detailName{margin:0;font-size:18px;line-height:26px;font-weight:600;color:var(--dsw-alias-label-primary);overflow-wrap:anywhere}.dsh-rg-detailRoute{margin-top:2px;font-family:var(--dsw-font-mono,ui-monospace,SFMono-Regular,Menlo,monospace);font-size:12px;line-height:18px;color:var(--dsw-alias-label-tertiary);overflow-wrap:anywhere}.dsh-rg-detailBadges{display:flex;align-items:center;gap:4px;flex-wrap:wrap;margin-left:auto}.dsh-rg-detailForm{display:grid;gap:16px;min-width:0;box-sizing:border-box;padding:16px;background:var(--dsw-alias-bg-layer-1);border:.5px solid var(--dsw-alias-border-l4);border-radius:16px}.dsh-rg-formSection{display:grid;gap:12px;min-width:0}.dsh-rg-sectionTitle{margin:0;font-size:12px;line-height:18px;font-weight:600;color:var(--dsw-alias-label-secondary)}.dsh-rg-divider{height:.5px;margin:0;background:var(--dsw-alias-border-l1);border:0}.dsh-rg-routeFields{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:16px;min-width:0}.dsh-rg-field{display:grid;align-content:start;gap:6px;min-width:0;font-size:12px;line-height:18px;font-weight:500;color:var(--dsw-alias-label-secondary)}.dsh-rg-field input,.dsh-rg-field select,.dsh-rg-field textarea{box-sizing:border-box;width:100%;max-width:100%;min-width:0;font-family:inherit;font-size:14px;line-height:22px;font-weight:400;color:var(--dsw-alias-label-primary);background:var(--dsw-alias-bg-layer-1);border:.5px solid var(--dsw-alias-border-l4);border-radius:12px;padding:4px 8px}.dsh-rg-field input,.dsh-rg-field select{height:36px}.dsh-rg-selectWrap{position:relative;display:block;min-width:0}.dsh-rg-selectWrap select{appearance:none;-webkit-appearance:none;padding-right:34px}.dsh-rg-selectChevron{position:absolute;right:12px;top:50%;width:12px;height:12px;transform:translateY(-50%);color:var(--dsw-alias-label-tertiary);pointer-events:none}.dsh-rg-field textarea{min-height:88px;resize:vertical;scrollbar-gutter:stable}@supports (field-sizing: content){.dsh-rg-field textarea.dsh-rg-summaryInput{field-sizing:content;min-height:88px;max-height:220px}}.dsh-rg-field textarea.dsh-rg-personaInput{min-height:160px}.dsh-rg-field input[readonly]{opacity:.8;cursor:default}.dsh-rg-field input.dsh-rg-teamCheckbox{box-sizing:border-box;width:16px;max-width:16px;height:16px;margin:0;padding:0;justify-self:start;accent-color:var(--dsw-alias-state-business-primary)}.dsh-rg-field .dsh-rg-invalid{border-color:var(--dsw-alias-state-error-primary)}.dsh-rg-help{margin:0;font-size:12px;line-height:18px;font-weight:400;color:var(--dsw-alias-label-tertiary);overflow-wrap:anywhere}.dsh-rg-fieldError{margin:0;font-size:12px;line-height:18px;font-weight:400;color:var(--dsw-alias-state-error-primary);overflow-wrap:anywhere}.dsh-rg-advanced{min-width:0;border-top:.5px solid var(--dsw-alias-border-l1);padding-top:12px;font-size:12px;line-height:18px;color:var(--dsw-alias-label-secondary)}.dsh-rg-advanced summary{cursor:pointer}.dsh-rg-advancedSummary{font-size:11px;line-height:16px;font-weight:400;color:var(--dsw-alias-label-tertiary)}.dsh-rg-advancedContent{display:grid;gap:16px;padding-top:12px}.dsh-rg-advancedBlock{display:grid;gap:6px;min-width:0;border-top:.5px solid var(--dsw-alias-border-l1);padding-top:12px}.dsh-rg-advancedBlock:first-child{border-top:0;padding-top:0}.dsh-rg-advancedLabel{display:flex;align-items:center;justify-content:space-between;gap:8px;font-weight:500}.dsh-rg-fallbackList{list-style:none;margin:0;padding:0;display:grid;gap:6px;color:var(--dsw-alias-label-primary);font-size:12px;line-height:18px}.dsh-rg-fallbackList li{min-width:0;overflow-wrap:anywhere}.dsh-rg-mono{font-family:var(--dsw-font-mono,ui-monospace,SFMono-Regular,Menlo,monospace);overflow-wrap:anywhere}.dsh-rg-teamLine{display:flex;align-items:center;gap:8px}.dsh-rg-teamLine label{cursor:pointer}.dsh-rg-teamWhy{font-size:12px;line-height:18px;color:var(--dsw-alias-label-tertiary)}.dsh-rg-teamWhy summary{cursor:pointer}.dsh-rg-teamWhy p{margin:6px 0 0}.dsh-rg-toolStatic{margin:0;font-size:12px;line-height:18px;color:var(--dsw-alias-label-secondary)}.dsh-rg-remove{height:32px;box-sizing:border-box;color:var(--dsw-alias-state-error-primary);cursor:pointer;background:transparent;border:0;border-radius:8px;padding:4px 8px;font-family:inherit;font-size:12px;line-height:18px;white-space:nowrap}.dsh-rg-remove:hover{background:var(--dsw-alias-interactive-bg-hover)}.dsh-rg-tableFooter{display:grid;justify-items:center;gap:8px;min-width:0}.dsh-rg-add{width:100%;height:36px;box-sizing:border-box;margin-top:12px;color:var(--dsw-alias-label-secondary);cursor:pointer;background:transparent;border:.5px dashed var(--dsw-alias-border-l3);border-radius:12px;padding:4px 12px;font-family:inherit;font-size:12px;line-height:18px}.dsh-rg-add:hover{background:var(--dsw-alias-interactive-bg-hover);color:var(--dsw-alias-label-primary)}.dsh-rg-linkButton{min-height:28px;color:var(--dsw-alias-label-tertiary);cursor:pointer;background:transparent;border:0;border-radius:8px;padding:4px 0;font-family:inherit;font-size:12px;line-height:18px}.dsh-rg-linkButton:hover{color:var(--dsw-alias-label-primary)}.dsh-rg-layer{font-size:12px;line-height:18px;color:var(--dsw-alias-label-tertiary);max-width:100%}.dsh-rg-layer summary{cursor:pointer;color:var(--dsw-alias-label-secondary)}.dsh-rg-layer p{margin:6px 0 0;max-width:62em;overflow-wrap:anywhere}.dsh-rg-savebar{position:sticky;z-index:2;bottom:16px;align-self:center;width:calc(100% - 48px);margin-top:auto;display:flex;align-items:center;justify-content:space-between;gap:12px;min-width:0;min-height:52px;box-sizing:border-box;border:.5px solid var(--dsw-alias-border-l3);border-radius:16px;padding:8px 12px;background:var(--dsw-alias-bg-layer-1);box-shadow:0 12px 32px var(--dsw-alias-border-l3)}.dsh-rg-saveFeedback{margin:0;flex:1;min-width:180px;font-size:12px;line-height:18px;color:var(--dsw-alias-label-secondary);overflow-wrap:anywhere}.dsh-rg-saveFeedback[role=alert]{color:var(--dsw-alias-state-error-primary)}.dsh-rg-actions{display:flex;gap:8px;flex-wrap:wrap;min-width:0}.dsh-rg-actions button{height:32px;box-sizing:border-box;cursor:pointer;border:.5px solid var(--dsw-alias-border-l3);border-radius:12px;padding:4px 12px;font-family:inherit;font-size:12px;line-height:18px;background:transparent;color:var(--dsw-alias-label-primary)}.dsh-rg-actions button:hover{background:var(--dsw-alias-interactive-bg-hover-solid)}.dsh-rg-actions button.dsh-rg-save{background:var(--dsw-alias-button-primary-fill);color:var(--dsw-alias-label-primary-foreground)}.dsh-rg-card .dsh-rg-actions button:disabled{background:transparent;color:var(--dsw-alias-label-primary);border-color:var(--dsw-alias-border-l4);cursor:not-allowed}.dsh-rg-card button:disabled{cursor:default;border-color:var(--dsw-alias-border-l4)}.dsh-rg-card input:disabled,.dsh-rg-card select:disabled,.dsh-rg-card textarea:disabled{opacity:.5;cursor:default}.dsh-rg-card :is(a,button,input,select,textarea,summary):focus-visible{outline:2px solid var(--dsw-focus-ring-color,var(--dsw-alias-state-business-primary));outline-offset:2px}.dsh-rg-field input:focus,.dsh-rg-field select:focus,.dsh-rg-field textarea:focus{border-color:var(--dsw-alias-state-business-primary)}@container (max-width: 460px){.dsh-rg-cardGrid,.dsh-rg-routeFields{grid-template-columns:minmax(0,1fr)}.dsh-rg-summaryLine{align-items:flex-start}.dsh-rg-detailHead{align-items:flex-start;flex-wrap:wrap}.dsh-rg-detailBadges{margin-left:0}}@container (max-width: 430px){.dsh-rg-savebar{align-items:stretch;flex-direction:column}.dsh-rg-saveFeedback{min-width:0}.dsh-rg-actions{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));width:100%}.dsh-rg-actions button{width:100%;min-width:0}.dsh-rg-gapNotice{align-items:flex-start}}.dsh-rg-catalogNotices{display:grid;gap:6px;min-width:0}.dsh-rg-catalogNotices:empty{display:none}.dsh-rg-catalogRefresh{display:inline-flex;align-items:center;justify-content:center;gap:5px;flex:none;height:28px;box-sizing:border-box;padding:4px 10px;border:.5px solid var(--dsw-alias-border-l3);border-radius:8px;color:var(--dsw-alias-label-secondary);background:var(--dsw-alias-bg-layer-1);font-family:inherit;font-size:12px;line-height:18px;cursor:pointer}.dsh-rg-catalogRefresh:hover{background:var(--dsw-alias-interactive-bg-hover);color:var(--dsw-alias-label-primary)}.dsh-rg-catalogExpired,.dsh-rg-providerStale{color:var(--dsw-alias-state-warn-label)}.dsh-rg-gapNotice button:disabled{opacity:.5;cursor:not-allowed}.dsh-rg-statsTabs{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:4px;width:100%;height:36px;min-width:0;box-sizing:border-box;padding:3px;border:.5px solid var(--dsw-alias-border-l3);border-radius:12px;background:var(--dsw-alias-bg-module-platform)}.dsh-rg-statsTab{display:inline-flex;align-items:center;justify-content:center;min-width:0;height:28px;box-sizing:border-box;padding:0 14px;border:1px solid transparent;border-radius:999px;color:var(--dsw-alias-label-tertiary);background:transparent;font-family:inherit;font-size:12px;line-height:18px;font-weight:500;cursor:pointer;white-space:nowrap}.dsh-rg-statsTab.is-active{color:var(--dsw-alias-state-business-primary);border-color:var(--dsw-alias-state-business-primary);background:var(--dsw-alias-bg-layer-1);font-weight:600}.dsh-rg-tabPanel,.dsh-rg-statsPanel{min-width:0;max-width:100%}.dsh-rg-statsPanel{display:grid;gap:14px;width:100%;max-width:560px;overflow-x:hidden}.dsh-rg-statsIntro,.dsh-rg-statsFooter p{margin:0;color:var(--dsw-alias-label-tertiary);font-size:11px;line-height:16px;overflow-wrap:anywhere}.dsh-rg-statsNotice{display:grid;gap:4px;padding:10px 12px;border:.5px solid var(--dsw-alias-state-warn-label);border-radius:12px;color:var(--dsw-alias-state-warn-label);background:var(--dsw-alias-bg-module-platform)}.dsh-rg-statsNotice p{margin:0;font-size:12px;line-height:18px}.dsh-rg-statsNotice code{overflow-wrap:anywhere}.dsh-rg-statsOverview{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));min-width:0;overflow:hidden;border:.5px solid var(--dsw-alias-border-l4);border-radius:12px;background:var(--dsw-alias-bg-layer-1)}.dsh-rg-statsOverview>div{display:grid;align-content:center;gap:4px;min-width:0;min-height:78px;box-sizing:border-box;padding:11px 12px}.dsh-rg-statsOverview>div>span{color:var(--dsw-alias-label-tertiary);font-size:11px;line-height:16px;white-space:nowrap}.dsh-rg-statsOverview strong{min-width:0;color:var(--dsw-alias-label-primary);font-size:18px;line-height:28px;font-variant-numeric:tabular-nums;overflow-wrap:anywhere}.dsh-rg-statsOverview .is-failure strong{color:var(--dsw-alias-state-error-primary)}.dsh-rg-statsOverview small{font-size:14px;color:var(--dsw-alias-label-tertiary)}.dsh-rg-statsOverview .dsh-rg-statsRecent{font-size:12px;line-height:18px;font-weight:500}.dsh-rg-statsRoles{display:grid;gap:8px;min-width:0}.dsh-rg-statsRoles h3,.dsh-rg-statsCard h3{margin:0;color:var(--dsw-alias-label-secondary);font-size:12px;line-height:18px;font-weight:600}.dsh-rg-statsRoleList{min-width:0;overflow:hidden;border:.5px solid var(--dsw-alias-border-l4);border-radius:12px;background:var(--dsw-alias-bg-layer-1)}.dsh-rg-statsRole{display:grid;grid-template-rows:28px 18px 2px;row-gap:2px;min-width:0;min-height:64px;box-sizing:border-box;padding:6px 12px 5px;background:var(--dsw-alias-bg-layer-1)}.dsh-rg-statsRole+.dsh-rg-statsRole{border-top:.5px solid var(--dsw-alias-border-l3)}.dsh-rg-statsRolePrimary{display:flex;align-items:center;gap:8px;min-width:0}.dsh-rg-statsRoleName{min-width:0;font-size:14px;line-height:20px;font-weight:600;color:var(--dsw-alias-label-primary);overflow-wrap:anywhere}.dsh-rg-statsRoleCount{display:flex;align-items:baseline;gap:4px;margin-left:auto;flex:none;color:var(--dsw-alias-label-secondary);font-variant-numeric:tabular-nums}.dsh-rg-statsRoleCount strong{font-size:18px;line-height:28px;color:var(--dsw-alias-label-primary)}.dsh-rg-statsRoleMeta{display:flex;align-items:center;gap:8px;min-width:0;color:var(--dsw-alias-label-tertiary);font-size:11px;line-height:18px;white-space:nowrap}.dsh-rg-statsModel{max-width:158px;overflow:hidden;text-overflow:ellipsis;background:var(--dsw-alias-bg-module-platform)}.dsh-rg-statsRole.is-idle .dsh-rg-statsRoleName,.dsh-rg-statsRole.is-idle .dsh-rg-statsRoleCount,.dsh-rg-statsRole.is-idle .dsh-rg-statsRoleCount strong,.dsh-rg-statsRole.is-removed .dsh-rg-statsRoleName{color:var(--dsw-alias-label-tertiary)}.dsh-rg-statsRole.is-idle .dsh-rg-avatar,.dsh-rg-statsRole.is-idle .dsh-rg-statsModel,.dsh-rg-statsRole.is-removed .dsh-rg-avatar{opacity:.55}.dsh-rg-statsUsageTrack{align-self:end;width:100%;height:2px;overflow:hidden;border-radius:999px;background:var(--dsw-alias-bg-module-platform)}.dsh-rg-statsUsageFill{display:block;height:100%;min-width:0;border-radius:inherit;background:var(--dsw-alias-state-business-primary)}.dsh-rg-statsSecondary{display:grid;grid-template-columns:minmax(0,1fr);gap:12px;min-width:0}.dsh-rg-statsCard{display:grid;gap:10px;min-width:0;padding:14px;overflow:hidden;border:.5px solid var(--dsw-alias-border-l4);border-radius:12px;background:var(--dsw-alias-bg-layer-1)}.dsh-rg-statsCardHead{display:flex;align-items:center;justify-content:space-between;gap:12px;min-width:0}.dsh-rg-statsCardHead p{margin:0;color:var(--dsw-alias-label-tertiary);font-size:11px;line-height:16px}.dsh-rg-statsNoiseList{display:grid}.dsh-rg-statsNoiseRow{display:grid;grid-template-columns:112px minmax(0,1fr) 32px;align-items:center;gap:8px;min-height:31px;border-top:.5px solid var(--dsw-alias-border-l3);font-size:11px;line-height:18px;color:var(--dsw-alias-label-secondary)}.dsh-rg-statsNoiseRow>span{min-width:0;overflow-wrap:anywhere}.dsh-rg-statsNoiseRow strong{text-align:right;color:var(--dsw-alias-label-primary);font-variant-numeric:tabular-nums}.dsh-rg-statsDistribution{display:grid;gap:10px}.dsh-rg-statsDistributionHead{display:flex;align-items:center;justify-content:space-between;gap:12px;color:var(--dsw-alias-label-secondary);font-size:11px;line-height:18px}.dsh-rg-statsDistributionTrack{height:2px;overflow:hidden;border-radius:999px;background:var(--dsw-alias-bg-module-platform)}.dsh-rg-statsDistributionFill{display:block;height:100%;background:var(--dsw-alias-state-business-primary)}.dsh-rg-statsDistributionFill.is-fallback{background:var(--dsw-alias-state-success-primary)}.dsh-rg-statsDistributionFill.is-unknown{background:var(--dsw-alias-label-tertiary)}.dsh-rg-statsRouteDetails{display:grid;padding-top:4px;border-top:.5px solid var(--dsw-alias-border-l3)}.dsh-rg-statsRouteDetails>div{display:flex;justify-content:space-between;gap:12px;min-width:0;min-height:27px;color:var(--dsw-alias-label-tertiary);font-size:11px;line-height:18px}.dsh-rg-statsRouteDetails span{min-width:0;overflow-wrap:anywhere}.dsh-rg-statsRouteDetails strong{flex:none;font-weight:500}.dsh-rg-statsFooter{display:grid;gap:7px;min-width:0}.dsh-rg-statsFooter>div{display:flex;align-items:flex-start;justify-content:space-between;gap:12px;min-width:0}.dsh-rg-statsRefresh{display:inline-flex;align-items:center;justify-content:center;flex:none;gap:4px;height:28px;box-sizing:border-box;padding:3px 9px;border:.5px solid var(--dsw-alias-border-l3);border-radius:8px;color:var(--dsw-alias-label-secondary);background:var(--dsw-alias-bg-layer-1);font-family:inherit;font-size:11px;line-height:18px;cursor:pointer}body[data-ds-dark-theme] .dsh-rg-statsOverview,body[data-ds-dark-theme] .dsh-rg-statsRoleList,body[data-ds-dark-theme] .dsh-rg-statsRole,body[data-ds-dark-theme] .dsh-rg-statsCard,body[data-ds-dark-theme] .dsh-rg-statsRefresh{background:var(--dsw-alias-bg-layer-2)}@container (max-width: 460px){.dsh-rg-statsOverview{grid-template-columns:repeat(2,minmax(0,1fr))}.dsh-rg-statsOverview>div{min-height:64px}.dsh-rg-statsCardHead{align-items:flex-start;flex-wrap:wrap}}@container (max-width: 430px){.dsh-rg-statsRoleMeta{flex-wrap:wrap;white-space:normal}.dsh-rg-statsRole{grid-template-rows:28px auto 2px}.dsh-rg-statsFooter>div{flex-wrap:wrap}.dsh-rg-statsNoiseRow{grid-template-columns:96px minmax(0,1fr) 28px}}.dsh-rg-usagePanel{width:100%;max-width:720px;min-width:0;box-sizing:border-box;display:grid;gap:14px}.dsh-rg-usageHeader{display:flex;align-items:flex-start;justify-content:space-between;gap:12px;flex-wrap:wrap;min-width:0}.dsh-rg-usageControls{display:flex;align-items:center;gap:8px;flex-wrap:wrap;min-width:0;margin-left:auto}.dsh-rg-usageSwitch{display:inline-flex;align-items:center;gap:6px;min-width:0;color:var(--dsw-alias-label-secondary);font-size:12px;line-height:18px;cursor:pointer}.dsh-rg-usageSwitch input{width:16px;height:16px;margin:0;accent-color:var(--dsw-alias-state-business-primary)}.dsh-rg-usageRefresh,.dsh-rg-usageSettingsButton{display:inline-flex;align-items:center;justify-content:center;height:28px;box-sizing:border-box;padding:4px 10px;border:.5px solid var(--dsw-alias-border-l3);border-radius:8px;color:var(--dsw-alias-label-secondary);background:var(--dsw-alias-bg-layer-1);font-family:inherit;font-size:12px;line-height:18px;cursor:pointer}.dsh-rg-usageRefresh:hover,.dsh-rg-usageSettingsButton:hover{background:var(--dsw-alias-interactive-bg-hover);color:var(--dsw-alias-label-primary)}.dsh-rg-usageCards{display:grid;grid-template-columns:minmax(0,1fr);gap:12px;min-width:0}.dsh-rg-usageCard{display:grid;gap:10px;min-width:0;padding:14px;border:.5px solid var(--dsw-alias-border-l4);border-radius:12px;background:var(--dsw-alias-bg-layer-1)}.dsh-rg-usageCardHead{display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;min-width:0}.dsh-rg-usageCardHead h3{margin:0;min-width:0;color:var(--dsw-alias-label-primary);font-family:var(--dsw-font-mono,ui-monospace,SFMono-Regular,Menlo,monospace);font-size:14px;line-height:20px;font-weight:600;overflow-wrap:anywhere}.dsh-rg-usageBadges{display:flex;align-items:center;gap:4px;flex-wrap:wrap}.dsh-rg-usageWindows{display:grid;grid-template-columns:minmax(0,1fr);gap:8px;min-width:0}.dsh-rg-usageWindow{display:grid;gap:6px;min-width:0;padding:10px 12px;border:.5px solid var(--dsw-alias-border-l3);border-radius:12px;background:var(--dsw-alias-bg-module-platform)}.dsh-rg-usageWindow.is-rate-limited{border-color:var(--dsw-alias-state-warn-label)}.dsh-rg-usageWindowHead{display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;min-width:0}.dsh-rg-usageWindowName{min-width:0;color:var(--dsw-alias-label-primary);font-size:12px;line-height:18px;font-weight:600;overflow-wrap:anywhere}.dsh-rg-usageWindowMeta{display:flex;align-items:baseline;gap:12px;flex-wrap:wrap;min-width:0;color:var(--dsw-alias-label-tertiary);font-size:11px;line-height:16px}.dsh-rg-usageWindowMeta strong{color:var(--dsw-alias-label-secondary);font-weight:600;font-variant-numeric:tabular-nums}.dsh-rg-usageWallets{display:grid;gap:8px;min-width:0}.dsh-rg-usageSectionLabel{margin:0;color:var(--dsw-alias-label-secondary);font-size:12px;line-height:18px;font-weight:600}.dsh-rg-usageWallet{display:grid;grid-template-columns:minmax(0,1fr) auto auto;align-items:baseline;gap:8px;min-width:0;padding:8px 10px;border:.5px solid var(--dsw-alias-border-l3);border-radius:8px;background:var(--dsw-alias-bg-module-platform)}.dsh-rg-usageWalletKind{min-width:0;color:var(--dsw-alias-label-secondary);font-size:12px;line-height:18px;overflow-wrap:anywhere}.dsh-rg-usageCurrency{color:var(--dsw-alias-label-tertiary);font-size:11px;line-height:16px;font-family:var(--dsw-font-mono,ui-monospace,SFMono-Regular,Menlo,monospace)}.dsh-rg-usageBalance{color:var(--dsw-alias-label-primary);font-size:14px;line-height:20px;font-weight:600;font-family:var(--dsw-font-mono,ui-monospace,SFMono-Regular,Menlo,monospace);font-variant-numeric:tabular-nums;overflow-wrap:anywhere}.dsh-rg-usageHelp,.dsh-rg-usageUnknown,.dsh-rg-usageLoading{margin:0;color:var(--dsw-alias-label-tertiary);font-size:12px;line-height:18px;overflow-wrap:anywhere}.dsh-rg-usageUnconfigured,.dsh-rg-usageUnsupported,.dsh-rg-usageProviderError,.dsh-rg-usageGlobalError{display:grid;gap:6px;min-width:0}.dsh-rg-usageStatus{margin:0;color:var(--dsw-alias-state-warn-label);font-size:12px;line-height:18px;font-weight:600}.dsh-rg-usageProviderError,.dsh-rg-usageGlobalError{padding:10px 12px;border:.5px solid var(--dsw-alias-state-error-primary);border-radius:12px;color:var(--dsw-alias-state-error-primary);background:var(--dsw-alias-bg-module-platform)}.dsh-rg-usageProviderError p,.dsh-rg-usageGlobalError p{margin:0;font-size:12px;line-height:18px;overflow-wrap:anywhere}.dsh-rg-usageCode{color:var(--dsw-alias-label-tertiary);font-family:var(--dsw-font-mono,ui-monospace,SFMono-Regular,Menlo,monospace);font-size:11px;line-height:16px;overflow-wrap:anywhere}.dsh-rg-usageCollapsible{min-width:0;padding:10px 12px;border:.5px dashed var(--dsw-alias-border-l3);border-radius:12px}.dsh-rg-usageCollapsible>summary{display:flex;align-items:center;gap:8px;flex-wrap:wrap;min-width:0;color:var(--dsw-alias-label-secondary);font-size:12px;line-height:18px;cursor:pointer}.dsh-rg-usageCollapsibleTitle{font-weight:600}.dsh-rg-usageCollapsibleSummary{min-width:0;color:var(--dsw-alias-label-tertiary);font-size:11px;line-height:16px;overflow-wrap:anywhere}.dsh-rg-usageCollapsible[open]>summary{margin-bottom:10px}@container (max-width: 460px){.dsh-rg-usageWallet{grid-template-columns:minmax(0,1fr) auto}.dsh-rg-usageBalance{grid-column:1 / -1}}";
  }
});

// src/client/bindings.js
function providerGroups(rows) {
  const groups = /* @__PURE__ */ new Map();
  for (const row of rows ?? []) {
    const provider = String(row.provider ?? "");
    if (!groups.has(provider)) groups.set(provider, { provider, rows: [] });
    groups.get(provider).rows.push(row);
  }
  return [...groups.values()].sort((left, right) => Number(left.provider === "") - Number(right.provider === ""));
}
function distinctModels(rows) {
  const routes = /* @__PURE__ */ new Set();
  for (const row of rows ?? []) {
    const provider = String(row.provider ?? "");
    const model = String(row.model ?? "");
    if (provider !== "" && model !== "") routes.add(`${provider}\0${model}`);
  }
  return routes.size;
}
function fallbackCount(row) {
  return Array.isArray(row?.fallbackModels) ? row.fallbackModels.length : 0;
}
function routeText(row) {
  return `${row?.provider ?? ""}/${row?.model ?? ""}`;
}
function rowTags(row, gaps = []) {
  const gapProviders = new Set((gaps ?? []).map((gap) => typeof gap === "string" ? gap : gap.provider));
  const tags = [];
  if (row?.isCustom) tags.push({ key: "customRole", tone: "neutral", chip: true });
  if (row?.modified) tags.push({ key: "modified", tone: "warn", chip: false });
  if (gapProviders.has(row?.provider)) tags.push({ key: "statusOutOfCatalog", tone: "error", chip: false });
  if ((row?.invalidFields ?? []).length > 0) tags.push({ key: "statusNeedsCorrect", tone: "error", chip: false });
  return tags;
}
var init_bindings = __esm({
  "src/client/bindings.js"() {
  }
});

// src/client/ui.jsx
function providerTone(provider) {
  const id = String(provider ?? "").toLowerCase();
  if (id.startsWith("qwen")) return "qwen";
  if (id.startsWith("kimi")) return "kimi";
  if (id.startsWith("deepseek")) return "deepseek";
  return "neutral";
}
function Avatar({ name, provider, size = "card" }) {
  const initial = String(name ?? "").trim().charAt(0).toUpperCase() || "?";
  return /* @__PURE__ */ (0, import_jsx_runtime.jsx)("span", { className: `dsh-rg-avatar dsh-rg-avatar-${size} dsh-rg-provider-${providerTone(provider)}`, "aria-hidden": "true", children: initial });
}
function Chip({ children, className = "" }) {
  return /* @__PURE__ */ (0, import_jsx_runtime.jsx)("span", { className: `dsh-rg-chip${className ? ` ${className}` : ""}`, children });
}
function StatusPill({ children, tone = "neutral", className = "" }) {
  return /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("span", { className: `dsh-rg-statusPill dsh-rg-status-${tone}${className ? ` ${className}` : ""}`, children: [
    /* @__PURE__ */ (0, import_jsx_runtime.jsx)("span", { className: "dsh-rg-statusDot", "aria-hidden": "true" }),
    /* @__PURE__ */ (0, import_jsx_runtime.jsx)("span", { children })
  ] });
}
function Field({ id, label, field, help, helpId, error, className = "", children }) {
  return /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", { className: `dsh-rg-field${className ? ` ${className}` : ""}`, "data-field": field, children: [
    /* @__PURE__ */ (0, import_jsx_runtime.jsx)("label", { htmlFor: id, children: label }),
    children,
    help ? /* @__PURE__ */ (0, import_jsx_runtime.jsx)("span", { className: "dsh-rg-help", id: helpId, children: help }) : null,
    error
  ] });
}
function SelectField({ id, label, field, help, helpId, error, className = "", children, ...controlProps }) {
  return /* @__PURE__ */ (0, import_jsx_runtime.jsx)(Field, { id, label, field, help, helpId, error, children: /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("span", { className: "dsh-rg-selectWrap", children: [
    /* @__PURE__ */ (0, import_jsx_runtime.jsx)("select", { id, className, ...controlProps, children }),
    /* @__PURE__ */ (0, import_jsx_runtime.jsx)("svg", { className: "dsh-rg-selectChevron", viewBox: "0 0 16 16", "aria-hidden": "true", focusable: "false", children: /* @__PURE__ */ (0, import_jsx_runtime.jsx)("path", { d: "m3.5 6 4.5 4.5L12.5 6", fill: "none", stroke: "currentColor", strokeWidth: "1.5", strokeLinecap: "round", strokeLinejoin: "round" }) })
  ] }) });
}
function TextAreaField({ id, label, field, help, helpId, error, className = "", ...controlProps }) {
  return /* @__PURE__ */ (0, import_jsx_runtime.jsx)(Field, { id, label, field, help, helpId, error, children: /* @__PURE__ */ (0, import_jsx_runtime.jsx)("textarea", { id, className, ...controlProps }) });
}
function LinkButton({ children, className = "", ...buttonProps }) {
  return /* @__PURE__ */ (0, import_jsx_runtime.jsx)("button", { type: "button", className: `dsh-rg-linkButton${className ? ` ${className}` : ""}`, ...buttonProps, children });
}
function GroupHead({ label, count, countUnit, gap = false }) {
  return /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", { className: "dsh-rg-groupHead", children: [
    /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("span", { className: "dsh-rg-groupProvider", children: [
      /* @__PURE__ */ (0, import_jsx_runtime.jsx)("span", { className: `dsh-rg-providerDot${gap ? " dsh-rg-groupGap" : ""}`, "aria-hidden": "true" }),
      label
    ] }),
    /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("span", { className: "dsh-rg-groupCount", children: [
      count,
      " ",
      countUnit
    ] })
  ] });
}
var import_jsx_runtime;
var init_ui = __esm({
  "src/client/ui.jsx"() {
    import_jsx_runtime = require("react/jsx-runtime");
  }
});

// src/client/views/cards.jsx
function RoleCards({ rows, t, gaps = [], onOpen, disabled = false }) {
  const groups = providerGroups(rows);
  return /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("div", { className: "dsh-rg-roleCards", role: "group", "aria-label": t("roleCardsAria"), children: groups.map((group) => {
    const groupGap = group.provider !== "" && gaps.some((gap) => gap.provider === group.provider);
    const tone = providerTone(group.provider);
    return /* @__PURE__ */ (0, import_jsx_runtime2.jsxs)(
      "section",
      {
        className: `dsh-rg-providerGroup dsh-rg-provider-${tone}`,
        "data-provider-group": group.provider,
        "data-provider-tone": tone,
        children: [
          /* @__PURE__ */ (0, import_jsx_runtime2.jsx)(
            GroupHead,
            {
              label: group.provider || t("unconfiguredGroup"),
              count: group.rows.length,
              countUnit: t("roleUnit"),
              gap: groupGap
            }
          ),
          /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("div", { className: "dsh-rg-cardGrid", children: group.rows.map((row) => {
            const fallbacks = fallbackCount(row);
            const model = row.model || "\u2014";
            const tags = rowTags(row, gaps);
            const tagText = tags.map((tag) => t(tag.key)).join(", ");
            const cardLabel = `${t("selectRole")}: ${row.toolName}, ${routeText(row)}${tagText ? `, ${tagText}` : ""}`;
            return /* @__PURE__ */ (0, import_jsx_runtime2.jsxs)(
              "button",
              {
                type: "button",
                className: "dsh-rg-roleCard",
                "data-role-card": row.toolName,
                "data-tool-name": row.toolName,
                "aria-label": cardLabel,
                title: routeText(row),
                disabled,
                onClick: () => onOpen(row),
                children: [
                  /* @__PURE__ */ (0, import_jsx_runtime2.jsxs)("span", { className: "dsh-rg-roleCardTop", children: [
                    /* @__PURE__ */ (0, import_jsx_runtime2.jsx)(Avatar, { name: row.toolName, provider: row.provider }),
                    /* @__PURE__ */ (0, import_jsx_runtime2.jsxs)("span", { className: "dsh-rg-roleNameRow", children: [
                      /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("span", { className: "dsh-rg-roleName", children: row.toolName }),
                      tags.map((tag) => tag.chip ? /* @__PURE__ */ (0, import_jsx_runtime2.jsx)(Chip, { children: t(tag.key) }, tag.key) : /* @__PURE__ */ (0, import_jsx_runtime2.jsx)(StatusPill, { tone: tag.tone, children: t(tag.key) }, tag.key))
                    ] }),
                    /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("span", { className: "dsh-rg-rowChevron", "aria-hidden": "true", children: "\u203A" })
                  ] }),
                  /* @__PURE__ */ (0, import_jsx_runtime2.jsxs)("span", { className: "dsh-rg-roleCardMeta", children: [
                    /* @__PURE__ */ (0, import_jsx_runtime2.jsx)(Chip, { className: "dsh-rg-modelChip", children: model }),
                    /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("span", { className: "dsh-rg-fallbackShort", children: fallbacks > 0 ? `${t("fallbacksShort")} ${fallbacks}` : "" })
                  ] })
                ]
              },
              row.toolName
            );
          }) })
        ]
      },
      `group:${group.provider}`
    );
  }) });
}
var import_jsx_runtime2;
var init_cards = __esm({
  "src/client/views/cards.jsx"() {
    init_bindings();
    init_ui();
    import_jsx_runtime2 = require("react/jsx-runtime");
  }
});

// src/client/views/stats.jsx
function errorNotice(stats, t) {
  if (stats.status !== "unavailable" && stats.status !== "error") return null;
  const code = stats.error?.code;
  const title = code === "remote-access/denied" ? t("statsDenied") : code === "mount-unavailable" ? t("statsChannelUnavailable") : t("statsReadError");
  const detail = code === "remote-access/denied" ? t("statsOwnerOnly") : code === "mount-unavailable" ? t("statsReloadHint") : t("statsRetryHint");
  return /* @__PURE__ */ (0, import_jsx_runtime3.jsxs)("div", { className: "dsh-rg-statsNotice", role: "alert", children: [
    /* @__PURE__ */ (0, import_jsx_runtime3.jsx)("p", { children: title }),
    /* @__PURE__ */ (0, import_jsx_runtime3.jsx)("p", { children: detail }),
    stats.error?.message ? /* @__PURE__ */ (0, import_jsx_runtime3.jsxs)("code", { children: [
      stats.error.code,
      ": ",
      stats.error.message
    ] }) : null
  ] });
}
function roleRow(row, t, now, timeLabels) {
  return /* @__PURE__ */ (0, import_jsx_runtime3.jsxs)(
    "article",
    {
      className: `dsh-rg-statsRole${row.idle ? " is-idle" : ""}${row.removed ? " is-removed" : ""}`,
      role: "listitem",
      "data-stats-role": row.toolName,
      "data-removed": row.removed ? "true" : "false",
      children: [
        /* @__PURE__ */ (0, import_jsx_runtime3.jsxs)("div", { className: "dsh-rg-statsRolePrimary", children: [
          /* @__PURE__ */ (0, import_jsx_runtime3.jsx)(Avatar, { name: row.toolName, provider: row.provider }),
          /* @__PURE__ */ (0, import_jsx_runtime3.jsx)("span", { className: "dsh-rg-statsRoleName", children: row.toolName }),
          row.removed ? /* @__PURE__ */ (0, import_jsx_runtime3.jsx)(StatusPill, { children: t("statsRemoved") }) : null,
          !row.removed && row.currentDegraded ? /* @__PURE__ */ (0, import_jsx_runtime3.jsx)(StatusPill, { tone: "warn", children: t("statsDegraded") }) : null,
          !row.removed && !row.currentDegraded && row.idle ? /* @__PURE__ */ (0, import_jsx_runtime3.jsx)(StatusPill, { children: t("statsIdle") }) : null,
          !row.removed && !row.currentDegraded && !row.idle ? /* @__PURE__ */ (0, import_jsx_runtime3.jsx)(StatusPill, { tone: "on", children: t("statsNormal") }) : null,
          /* @__PURE__ */ (0, import_jsx_runtime3.jsxs)("span", { className: "dsh-rg-statsRoleCount", children: [
            /* @__PURE__ */ (0, import_jsx_runtime3.jsx)("strong", { children: row.total }),
            " ",
            t("statsTimes")
          ] })
        ] }),
        /* @__PURE__ */ (0, import_jsx_runtime3.jsxs)("div", { className: "dsh-rg-statsRoleMeta", children: [
          /* @__PURE__ */ (0, import_jsx_runtime3.jsx)("span", { className: "dsh-rg-chip dsh-rg-statsModel", title: row.routeLabel || void 0, children: row.model || "\u2014" }),
          /* @__PURE__ */ (0, import_jsx_runtime3.jsxs)("span", { children: [
            t("statsTrueShort"),
            " ",
            row.idle ? "\u2014" : row.trueFailures
          ] }),
          /* @__PURE__ */ (0, import_jsx_runtime3.jsxs)("span", { children: [
            t("statsDegradedShort"),
            " ",
            row.idle ? "\u2014" : row.degraded
          ] }),
          /* @__PURE__ */ (0, import_jsx_runtime3.jsx)("span", { className: "dsh-rg-statsRoleTime", title: row.lastUsedAt ?? void 0, children: formatStatsTimestamp(row.lastUsedAt, now, timeLabels) })
        ] }),
        /* @__PURE__ */ (0, import_jsx_runtime3.jsx)("div", { className: "dsh-rg-statsUsageTrack", "aria-hidden": "true", children: /* @__PURE__ */ (0, import_jsx_runtime3.jsx)("span", { className: "dsh-rg-statsUsageFill", style: { width: `${row.ratio * 100}%` } }) })
      ]
    },
    row.toolName
  );
}
function StatsPanel({ stats, t, onRefresh }) {
  const view = stats.view;
  const loading = stats.status === "loading";
  const timeLabels = {
    today: t("statsToday"),
    yesterday: t("statsYesterday"),
    days: t("statsDays"),
    never: t("statsNoUse")
  };
  const epochText = t("statsSince").replace("{date}", formatStatsDate(stats.epoch) ?? "\u2014");
  const failureLabels = {
    failure: t("statsTrueFailure"),
    cancelled: t("statsCancelled"),
    nested: t("statsNested"),
    unknown: t("statsUnknown"),
    uncoded: t("statsUncoded")
  };
  const routeLabels = {
    primary: t("statsPrimary"),
    fallback: t("statsFallback"),
    unknown: t("statsUnknownRoute")
  };
  return /* @__PURE__ */ (0, import_jsx_runtime3.jsxs)("div", { className: "dsh-rg-statsPanel", children: [
    /* @__PURE__ */ (0, import_jsx_runtime3.jsxs)("p", { className: "dsh-rg-statsIntro", children: [
      t("statsIntro"),
      " \xB7 ",
      /* @__PURE__ */ (0, import_jsx_runtime3.jsx)("span", { title: stats.epoch ?? void 0, children: epochText })
    ] }),
    errorNotice(stats, t),
    /* @__PURE__ */ (0, import_jsx_runtime3.jsxs)("section", { className: "dsh-rg-statsOverview", "aria-label": t("statsOverviewAria"), children: [
      /* @__PURE__ */ (0, import_jsx_runtime3.jsxs)("div", { children: [
        /* @__PURE__ */ (0, import_jsx_runtime3.jsx)("span", { children: t("statsTotal") }),
        /* @__PURE__ */ (0, import_jsx_runtime3.jsx)("strong", { children: view.summary.total })
      ] }),
      /* @__PURE__ */ (0, import_jsx_runtime3.jsxs)("div", { className: "is-failure", children: [
        /* @__PURE__ */ (0, import_jsx_runtime3.jsx)("span", { children: t("statsTrueFailures") }),
        /* @__PURE__ */ (0, import_jsx_runtime3.jsx)("strong", { children: view.summary.trueFailures })
      ] }),
      /* @__PURE__ */ (0, import_jsx_runtime3.jsxs)("div", { children: [
        /* @__PURE__ */ (0, import_jsx_runtime3.jsx)("span", { children: t("statsActive") }),
        /* @__PURE__ */ (0, import_jsx_runtime3.jsxs)("strong", { children: [
          view.summary.active,
          /* @__PURE__ */ (0, import_jsx_runtime3.jsxs)("small", { children: [
            "/",
            view.summary.current
          ] })
        ] })
      ] }),
      /* @__PURE__ */ (0, import_jsx_runtime3.jsxs)("div", { children: [
        /* @__PURE__ */ (0, import_jsx_runtime3.jsx)("span", { children: t("statsRecent") }),
        /* @__PURE__ */ (0, import_jsx_runtime3.jsx)("strong", { className: "dsh-rg-statsRecent", title: view.summary.lastUsedAt ?? void 0, children: formatStatsTimestamp(view.summary.lastUsedAt, view.now, timeLabels) })
      ] })
    ] }),
    /* @__PURE__ */ (0, import_jsx_runtime3.jsxs)("section", { className: "dsh-rg-statsRoles", "aria-labelledby": "dsh-rg-stats-roles-title", children: [
      /* @__PURE__ */ (0, import_jsx_runtime3.jsx)("h3", { id: "dsh-rg-stats-roles-title", children: t("statsRolesTitle") }),
      /* @__PURE__ */ (0, import_jsx_runtime3.jsx)("div", { className: "dsh-rg-statsRoleList", role: "list", children: view.rows.length === 0 ? /* @__PURE__ */ (0, import_jsx_runtime3.jsx)("p", { children: t("statsEmpty") }) : view.rows.map((row) => roleRow(row, t, view.now, timeLabels)) })
    ] }),
    /* @__PURE__ */ (0, import_jsx_runtime3.jsxs)("div", { className: "dsh-rg-statsSecondary", children: [
      /* @__PURE__ */ (0, import_jsx_runtime3.jsxs)("section", { className: "dsh-rg-statsCard", "aria-labelledby": "dsh-rg-stats-noise-title", children: [
        /* @__PURE__ */ (0, import_jsx_runtime3.jsxs)("div", { className: "dsh-rg-statsCardHead", children: [
          /* @__PURE__ */ (0, import_jsx_runtime3.jsx)("h3", { id: "dsh-rg-stats-noise-title", children: t("statsFailureTitle") }),
          /* @__PURE__ */ (0, import_jsx_runtime3.jsx)("p", { children: t("statsFailureHelp") })
        ] }),
        /* @__PURE__ */ (0, import_jsx_runtime3.jsx)("div", { className: "dsh-rg-statsNoiseList", children: view.failures.map((row, index) => /* @__PURE__ */ (0, import_jsx_runtime3.jsxs)("div", { className: "dsh-rg-statsNoiseRow", children: [
          /* @__PURE__ */ (0, import_jsx_runtime3.jsx)("span", { children: failureLabels[row.kind] }),
          /* @__PURE__ */ (0, import_jsx_runtime3.jsx)("span", { children: [row.code, row.toolName].filter(Boolean).join(" \xB7 ") || "\u2014" }),
          /* @__PURE__ */ (0, import_jsx_runtime3.jsx)("strong", { children: row.count })
        ] }, `${row.kind}-${row.code ?? ""}-${row.toolName ?? ""}-${index}`)) })
      ] }),
      /* @__PURE__ */ (0, import_jsx_runtime3.jsxs)("section", { className: "dsh-rg-statsCard", "aria-labelledby": "dsh-rg-stats-routes-title", children: [
        /* @__PURE__ */ (0, import_jsx_runtime3.jsx)("div", { className: "dsh-rg-statsCardHead", children: /* @__PURE__ */ (0, import_jsx_runtime3.jsx)("h3", { id: "dsh-rg-stats-routes-title", children: t("statsRoutesTitle") }) }),
        /* @__PURE__ */ (0, import_jsx_runtime3.jsx)("div", { className: "dsh-rg-statsDistribution", children: view.routes.map((route) => /* @__PURE__ */ (0, import_jsx_runtime3.jsxs)("div", { children: [
          /* @__PURE__ */ (0, import_jsx_runtime3.jsxs)("div", { className: "dsh-rg-statsDistributionHead", children: [
            /* @__PURE__ */ (0, import_jsx_runtime3.jsx)("span", { children: routeLabels[route.kind] }),
            /* @__PURE__ */ (0, import_jsx_runtime3.jsxs)("span", { children: [
              route.count,
              " ",
              t("statsTimes"),
              " \xB7 ",
              route.percent,
              "%"
            ] })
          ] }),
          /* @__PURE__ */ (0, import_jsx_runtime3.jsx)("div", { className: "dsh-rg-statsDistributionTrack", role: "img", "aria-label": `${routeLabels[route.kind]} ${route.count} ${route.percent}%`, children: /* @__PURE__ */ (0, import_jsx_runtime3.jsx)("span", { className: `dsh-rg-statsDistributionFill is-${route.kind}`, style: { width: `${route.percent}%` } }) })
        ] }, route.kind)) }),
        /* @__PURE__ */ (0, import_jsx_runtime3.jsx)("div", { className: "dsh-rg-statsRouteDetails", children: view.routeDetails.map((row, index) => /* @__PURE__ */ (0, import_jsx_runtime3.jsxs)("div", { children: [
          /* @__PURE__ */ (0, import_jsx_runtime3.jsx)("span", { children: row.label }),
          /* @__PURE__ */ (0, import_jsx_runtime3.jsxs)("strong", { children: [
            row.count,
            " ",
            t("statsTimes")
          ] })
        ] }, `${row.toolName}-${index}`)) })
      ] })
    ] }),
    /* @__PURE__ */ (0, import_jsx_runtime3.jsxs)("footer", { className: "dsh-rg-statsFooter", children: [
      /* @__PURE__ */ (0, import_jsx_runtime3.jsxs)("div", { children: [
        /* @__PURE__ */ (0, import_jsx_runtime3.jsx)("p", { children: t("statsFooter") }),
        /* @__PURE__ */ (0, import_jsx_runtime3.jsxs)(
          "button",
          {
            type: "button",
            className: "dsh-rg-statsRefresh",
            "aria-label": t("statsRefreshAria"),
            "aria-busy": loading ? "true" : "false",
            disabled: loading,
            onClick: onRefresh,
            children: [
              /* @__PURE__ */ (0, import_jsx_runtime3.jsx)("span", { "aria-hidden": "true", children: "\u21BB" }),
              " ",
              loading ? t("statsRefreshing") : t("statsRefresh")
            ]
          }
        )
      ] }),
      /* @__PURE__ */ (0, import_jsx_runtime3.jsx)("p", { children: t("statsCliHint") })
    ] })
  ] });
}
var import_jsx_runtime3;
var init_stats = __esm({
  "src/client/views/stats.jsx"() {
    init_ui();
    init_stats_view();
    import_jsx_runtime3 = require("react/jsx-runtime");
  }
});

// src/client/views/usage-balance.jsx
function windowTitle(windowId, t) {
  if (windowId === "rolling") return t("usageWindowRolling");
  if (windowId === "weekly") return t("usageWindowWeekly");
  if (windowId === "monthly") return t("usageWindowMonthly");
  return t("usageUnknown");
}
function walletTitle(kind, t) {
  if (kind === "recharge") return t("usageWalletRecharge");
  if (kind === "bonus") return t("usageWalletBonus");
  return t("usageUnknown");
}
function usageErrorMessage(code, t) {
  switch (code) {
    case "invalid-key":
      return t("usageInvalidKey");
    case "no-entitlement":
      return t("usageNoEntitlement");
    case "query-rate-limited":
      return t("usageQueryRateLimited");
    case "timeout":
      return t("usageTimeout");
    case "invalid-response":
      return t("usageInvalidResponse");
    case "network":
      return t("usageNetworkError");
    case "unavailable":
      return t("usageUnavailable");
    case "channel-unavailable":
    case "mount-unavailable":
    case "mount-failed":
      return t("usageChannelUnavailable");
    case "remote-access/denied":
      return t("usageDenied");
    case "metadata-unavailable":
      return t("usageMetadataUnavailable");
    default:
      return t("usageReadError");
  }
}
function usageErrorHint(code, t) {
  if (code === "channel-unavailable" || code === "mount-unavailable" || code === "mount-failed") {
    return t("usageChannelReloadHint");
  }
  if (code === "remote-access/denied") return t("usageOwnerOnly");
  return t("usageRetryHint");
}
function isIsoReset(value) {
  return typeof value === "string" && ISO_RESET_RE.test(value) && !Number.isNaN(Date.parse(value));
}
function formatResetTime(value) {
  if (!isIsoReset(value)) return void 0;
  const parts = Object.fromEntries(resetFormatter.formatToParts(new Date(value)).filter((part) => part.type !== "literal").map((part) => [part.type, part.value]));
  return `${parts.year}\u5E74${parts.month}\u6708${parts.day}\u65E5 ${parts.hour}:${parts.minute}:${parts.second}`;
}
function formatWalletBalance(value) {
  if (typeof value !== "string") return void 0;
  const raw = value.trim();
  if (raw === "" || raw.length > 128) return void 0;
  const match = /^([+-]?)(\d+)(?:\.(\d+))?(?:[eE]([+-]?\d+))?$/.exec(raw);
  if (!match) return void 0;
  const [, sign = "", integer = "0", fraction = "", exponentText = "0"] = match;
  const exponent = Number(exponentText);
  if (!Number.isSafeInteger(exponent) || Math.abs(exponent) > 1e3) return void 0;
  const digits = BigInt(`${integer}${fraction}`);
  const centsPower = exponent - fraction.length + 2;
  let cents;
  if (centsPower >= 0) {
    cents = digits * 10n ** BigInt(centsPower);
  } else {
    const divisor = 10n ** BigInt(-centsPower);
    cents = digits / divisor;
    const remainder = digits % divisor;
    if (remainder * 2n >= divisor) cents += 1n;
  }
  const centsText = cents.toString().padStart(3, "0");
  const formatted = `${centsText.slice(0, -2)}.${centsText.slice(-2)}`;
  return cents === 0n ? formatted : `${sign}${formatted}`;
}
function configAction(providerId, t, onOpenModelSettings, navigationAvailable) {
  if (navigationAvailable && typeof onOpenModelSettings === "function") {
    return /* @__PURE__ */ (0, import_jsx_runtime4.jsx)(
      "button",
      {
        type: "button",
        className: "dsh-rg-usageSettingsButton",
        "data-usage-open-settings": providerId,
        onClick: () => onOpenModelSettings(providerId),
        children: t("usageOpenModelSettings")
      }
    );
  }
  return /* @__PURE__ */ (0, import_jsx_runtime4.jsxs)("p", { className: "dsh-rg-usageHelp", "data-usage-manual-settings": providerId, children: [
    formatMessage(t("usageConfigureProviderHint"), { provider: providerId }),
    " ",
    t("usageManualModelSettings")
  ] });
}
function renderWindowRow(windowId, data, t) {
  const percent = data?.percent;
  const percentValid = typeof percent === "number" && Number.isFinite(percent) && percent >= 0 && percent <= 100;
  const used = percentValid ? `${percent}%` : t("usageUnknown");
  const remaining = percentValid ? `${100 - percent}%` : t("usageUnknown");
  const resets = formatResetTime(data?.resetsAt) ?? t("usageUnknown");
  const status = data?.status;
  return /* @__PURE__ */ (0, import_jsx_runtime4.jsxs)(
    "div",
    {
      className: `dsh-rg-usageWindow${status === "rate-limited" ? " is-rate-limited" : ""}`,
      "data-usage-window": windowId,
      "data-window-status": status ?? "unknown",
      children: [
        /* @__PURE__ */ (0, import_jsx_runtime4.jsxs)("div", { className: "dsh-rg-usageWindowHead", children: [
          /* @__PURE__ */ (0, import_jsx_runtime4.jsxs)("span", { className: "dsh-rg-usageWindowName", children: [
            windowId,
            " \xB7 ",
            windowTitle(windowId, t)
          ] }),
          status === "rate-limited" ? /* @__PURE__ */ (0, import_jsx_runtime4.jsx)(StatusPill, { tone: "warn", className: "dsh-rg-usageWindowRateLimited", children: t("usageWindowRateLimited") }) : status === "ok" ? /* @__PURE__ */ (0, import_jsx_runtime4.jsx)(StatusPill, { tone: "on", children: t("usageWindowOk") }) : null
        ] }),
        /* @__PURE__ */ (0, import_jsx_runtime4.jsxs)("div", { className: "dsh-rg-usageWindowMeta", children: [
          /* @__PURE__ */ (0, import_jsx_runtime4.jsxs)("span", { children: [
            t("usageUsedPercent"),
            " ",
            /* @__PURE__ */ (0, import_jsx_runtime4.jsx)("strong", { "data-usage-used": "true", children: used })
          ] }),
          /* @__PURE__ */ (0, import_jsx_runtime4.jsxs)("span", { children: [
            t("usageRemainingPercent"),
            " ",
            /* @__PURE__ */ (0, import_jsx_runtime4.jsx)("strong", { "data-usage-remaining": "true", children: remaining })
          ] }),
          /* @__PURE__ */ (0, import_jsx_runtime4.jsxs)("span", { children: [
            t("usageResetsAt"),
            " ",
            /* @__PURE__ */ (0, import_jsx_runtime4.jsx)(
              "strong",
              {
                "data-usage-resets": "true",
                "data-time-zone": RESET_TIME_ZONE,
                title: isIsoReset(data?.resetsAt) ? data.resetsAt : void 0,
                children: resets
              }
            )
          ] })
        ] })
      ]
    },
    windowId
  );
}
function providerBody(provider, t, onOpenModelSettings, navigationAvailable) {
  if (provider.kind === "usage-windows") {
    const windows = Array.isArray(provider.windows) ? provider.windows : [];
    return /* @__PURE__ */ (0, import_jsx_runtime4.jsx)("div", { className: "dsh-rg-usageWindows", children: WINDOW_ORDER.map((windowId) => renderWindowRow(
      windowId,
      windows.find((item) => item?.window === windowId),
      t
    )) });
  }
  if (provider.kind === "wallets") {
    const wallets = Array.isArray(provider.wallets) ? provider.wallets : [];
    return /* @__PURE__ */ (0, import_jsx_runtime4.jsxs)("div", { className: "dsh-rg-usageWallets", children: [
      /* @__PURE__ */ (0, import_jsx_runtime4.jsx)("p", { className: "dsh-rg-usageSectionLabel", children: t("usageAccountWallet") }),
      /* @__PURE__ */ (0, import_jsx_runtime4.jsx)("p", { className: "dsh-rg-usageHelp", children: t("usageAccountWalletNotToken") }),
      wallets.length === 0 ? /* @__PURE__ */ (0, import_jsx_runtime4.jsx)("p", { className: "dsh-rg-usageUnknown", children: t("usageUnknown") }) : wallets.map((wallet, index) => {
        const currency = typeof wallet?.currency === "string" && wallet.currency !== "" ? wallet.currency : t("usageUnknown");
        const balance = formatWalletBalance(wallet?.balance) ?? t("usageUnknown");
        const kind = typeof wallet?.wallet === "string" && wallet.wallet !== "" ? wallet.wallet : "unknown";
        return /* @__PURE__ */ (0, import_jsx_runtime4.jsxs)(
          "div",
          {
            className: "dsh-rg-usageWallet",
            "data-wallet-kind": kind,
            "data-wallet-currency": currency,
            children: [
              /* @__PURE__ */ (0, import_jsx_runtime4.jsxs)("span", { className: "dsh-rg-usageWalletKind", children: [
                kind,
                " \xB7 ",
                walletTitle(kind, t)
              ] }),
              /* @__PURE__ */ (0, import_jsx_runtime4.jsx)("span", { className: "dsh-rg-usageCurrency", children: currency }),
              /* @__PURE__ */ (0, import_jsx_runtime4.jsx)(
                "strong",
                {
                  className: "dsh-rg-usageBalance",
                  "data-usage-balance": "true",
                  title: typeof wallet?.balance === "string" && wallet.balance !== "" ? wallet.balance : void 0,
                  children: balance
                }
              )
            ]
          },
          `${kind}:${currency}:${index}`
        );
      })
    ] });
  }
  if (provider.kind === "unconfigured") {
    return /* @__PURE__ */ (0, import_jsx_runtime4.jsxs)("div", { className: "dsh-rg-usageUnconfigured", "data-usage-unconfigured": "true", children: [
      /* @__PURE__ */ (0, import_jsx_runtime4.jsx)("p", { className: "dsh-rg-usageStatus", children: t("usageUnconfigured") }),
      /* @__PURE__ */ (0, import_jsx_runtime4.jsx)("p", { className: "dsh-rg-usageHelp", children: provider.reason === "missing-profile" ? t("usageMissingProfileHint") : t("usageMissingCredentialsHint") }),
      configAction(provider.provider, t, onOpenModelSettings, navigationAvailable)
    ] });
  }
  if (provider.kind === "unsupported") {
    return /* @__PURE__ */ (0, import_jsx_runtime4.jsxs)("div", { className: "dsh-rg-usageUnsupported", "data-usage-unsupported": "true", children: [
      /* @__PURE__ */ (0, import_jsx_runtime4.jsx)("p", { className: "dsh-rg-usageStatus", children: t("usageUnsupported") }),
      /* @__PURE__ */ (0, import_jsx_runtime4.jsx)("p", { className: "dsh-rg-usageHelp", children: t("usageUnsupportedCurrentAuth") }),
      configAction(provider.provider, t, onOpenModelSettings, navigationAvailable)
    ] });
  }
  if (provider.kind === "error") {
    const code = provider.error?.code ?? "read-error";
    return /* @__PURE__ */ (0, import_jsx_runtime4.jsxs)("div", { className: "dsh-rg-usageProviderError", role: "alert", "data-usage-error": code, children: [
      /* @__PURE__ */ (0, import_jsx_runtime4.jsx)("p", { children: usageErrorMessage(code, t) }),
      /* @__PURE__ */ (0, import_jsx_runtime4.jsx)("p", { className: "dsh-rg-usageHelp", children: usageErrorHint(code, t) }),
      /* @__PURE__ */ (0, import_jsx_runtime4.jsx)("code", { className: "dsh-rg-usageCode", children: code })
    ] });
  }
  return /* @__PURE__ */ (0, import_jsx_runtime4.jsx)("p", { className: "dsh-rg-usageUnknown", children: t("usageUnknown") });
}
function renderProviderCard(provider, t, onOpenModelSettings, navigationAvailable) {
  return /* @__PURE__ */ (0, import_jsx_runtime4.jsxs)(
    "article",
    {
      className: `dsh-rg-usageCard${provider.possiblyExpired === true ? " is-stale" : ""}`,
      "data-usage-provider": provider.provider,
      "data-usage-kind": provider.kind,
      "data-usage-expired": provider.possiblyExpired === true ? "true" : "false",
      children: [
        /* @__PURE__ */ (0, import_jsx_runtime4.jsxs)("div", { className: "dsh-rg-usageCardHead", children: [
          /* @__PURE__ */ (0, import_jsx_runtime4.jsx)("h3", { children: provider.provider }),
          /* @__PURE__ */ (0, import_jsx_runtime4.jsxs)("div", { className: "dsh-rg-usageBadges", children: [
            provider.roleRelated === true ? /* @__PURE__ */ (0, import_jsx_runtime4.jsx)(StatusPill, { children: t("usageRoleRelated") }) : null,
            provider.possiblyExpired === true ? /* @__PURE__ */ (0, import_jsx_runtime4.jsx)(StatusPill, { tone: "warn", className: "dsh-rg-usageExpiredBadge", children: t("usagePossiblyExpired") }) : null
          ] })
        ] }),
        provider.kind !== "error" && provider.error ? /* @__PURE__ */ (0, import_jsx_runtime4.jsxs)("div", { className: "dsh-rg-usageProviderError", role: "alert", "data-usage-error": provider.error.code ?? "read-error", children: [
          /* @__PURE__ */ (0, import_jsx_runtime4.jsx)("p", { children: usageErrorMessage(provider.error?.code ?? "read-error", t) }),
          /* @__PURE__ */ (0, import_jsx_runtime4.jsx)("p", { className: "dsh-rg-usageHelp", children: usageErrorHint(provider.error?.code ?? "read-error", t) }),
          /* @__PURE__ */ (0, import_jsx_runtime4.jsx)("code", { className: "dsh-rg-usageCode", children: provider.error.code ?? "read-error" })
        ] }) : null,
        providerBody(provider, t, onOpenModelSettings, navigationAvailable)
      ]
    },
    provider.provider
  );
}
function UsageBalancePanel({ usage = {}, t, onToggle, onRefresh, onOpenModelSettings }) {
  const enabled = usage.enabled === true;
  const active = usage.active === true;
  const navigationAvailable = usage.modelSettingsAvailable !== false;
  const providers = (Array.isArray(usage.providers) ? usage.providers : []).filter((provider) => provider && PROVIDER_ORDER.includes(provider.provider)).sort((a, b) => PROVIDER_ORDER.indexOf(a.provider) - PROVIDER_ORDER.indexOf(b.provider));
  const mainProviders = providers.filter((provider) => provider.collapsible !== true);
  const collapsibleProviders = providers.filter((provider) => provider.collapsible === true);
  const globalCode = usage.status === "unavailable" ? usage.error?.code ?? "channel-unavailable" : usage.status === "error" ? usage.error?.code ?? "read-error" : null;
  return /* @__PURE__ */ (0, import_jsx_runtime4.jsxs)("div", { className: "dsh-rg-usagePanel", "data-usage-panel": "true", children: [
    /* @__PURE__ */ (0, import_jsx_runtime4.jsx)("div", { className: "dsh-rg-usageHeader", children: /* @__PURE__ */ (0, import_jsx_runtime4.jsxs)("div", { className: "dsh-rg-usageControls", children: [
      /* @__PURE__ */ (0, import_jsx_runtime4.jsxs)("label", { className: "dsh-rg-usageSwitch", htmlFor: "dsh-rg-usage-enabled", children: [
        /* @__PURE__ */ (0, import_jsx_runtime4.jsx)(
          "input",
          {
            id: "dsh-rg-usage-enabled",
            type: "checkbox",
            role: "switch",
            "aria-checked": enabled ? "true" : "false",
            checked: enabled,
            "data-usage-toggle": "true",
            onChange: (event) => onToggle?.(event.target.checked)
          }
        ),
        /* @__PURE__ */ (0, import_jsx_runtime4.jsx)("span", { children: t("usageToggle") })
      ] }),
      /* @__PURE__ */ (0, import_jsx_runtime4.jsx)(
        "button",
        {
          type: "button",
          className: "dsh-rg-usageRefresh",
          "data-usage-refresh": "true",
          "aria-label": t("usageRefreshAria"),
          disabled: !enabled || !active,
          onClick: () => onRefresh?.(),
          children: t("usageRefresh")
        }
      )
    ] }) }),
    !enabled ? /* @__PURE__ */ (0, import_jsx_runtime4.jsx)("p", { className: "dsh-rg-usageHelp dsh-rg-usageDisabledHint", children: t("usageDisabledHint") }) : null,
    globalCode !== null ? /* @__PURE__ */ (0, import_jsx_runtime4.jsxs)("div", { className: "dsh-rg-usageGlobalError", role: "alert", "data-usage-global-error": globalCode, children: [
      /* @__PURE__ */ (0, import_jsx_runtime4.jsx)("p", { children: usageErrorMessage(globalCode, t) }),
      /* @__PURE__ */ (0, import_jsx_runtime4.jsx)("p", { className: "dsh-rg-usageHelp", children: usageErrorHint(globalCode, t) })
    ] }) : null,
    usage.status === "loading" ? /* @__PURE__ */ (0, import_jsx_runtime4.jsx)("p", { className: "dsh-rg-usageLoading", role: "status", children: t("usageLoading") }) : null,
    /* @__PURE__ */ (0, import_jsx_runtime4.jsx)("div", { className: "dsh-rg-usageCards", children: mainProviders.map((provider) => renderProviderCard(provider, t, onOpenModelSettings, navigationAvailable)) }),
    collapsibleProviders.map((provider) => /* @__PURE__ */ (0, import_jsx_runtime4.jsxs)(
      "details",
      {
        className: "dsh-rg-usageCollapsible",
        "data-usage-collapsible": provider.provider,
        children: [
          /* @__PURE__ */ (0, import_jsx_runtime4.jsxs)("summary", { children: [
            /* @__PURE__ */ (0, import_jsx_runtime4.jsx)("span", { className: "dsh-rg-usageCollapsibleTitle", children: t("usageConnectableTitle") }),
            /* @__PURE__ */ (0, import_jsx_runtime4.jsxs)("span", { className: "dsh-rg-usageCollapsibleSummary", children: [
              provider.provider,
              " \xB7 ",
              t("usageUnconfigured")
            ] })
          ] }),
          renderProviderCard(provider, t, onOpenModelSettings, navigationAvailable)
        ]
      },
      provider.provider
    ))
  ] });
}
var import_jsx_runtime4, PROVIDER_ORDER, WINDOW_ORDER, ISO_RESET_RE, RESET_TIME_ZONE, resetFormatter, formatMessage;
var init_usage_balance = __esm({
  "src/client/views/usage-balance.jsx"() {
    init_ui();
    import_jsx_runtime4 = require("react/jsx-runtime");
    PROVIDER_ORDER = ["opencode-go", "deepseek-account"];
    WINDOW_ORDER = ["rolling", "weekly", "monthly"];
    ISO_RESET_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d{1,9})?)?(?:Z|[+-]\d{2}:\d{2})$/;
    RESET_TIME_ZONE = "Asia/Shanghai";
    resetFormatter = new Intl.DateTimeFormat("zh-CN", {
      timeZone: RESET_TIME_ZONE,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
      hourCycle: "h23"
    });
    formatMessage = (template, values) => String(template ?? "").replace(/\{(\w+)\}/g, (match, key) => values[key] ?? match);
  }
});

// src/client/card.jsx
var card_exports = {};
__export(card_exports, {
  RolegroupCard: () => RolegroupCard
});
function GitHubMark() {
  return /* @__PURE__ */ (0, import_jsx_runtime5.jsx)("svg", { width: "16", height: "16", viewBox: "0 0 16 16", "aria-hidden": "true", focusable: "false", children: /* @__PURE__ */ (0, import_jsx_runtime5.jsx)(
    "path",
    {
      fill: "currentColor",
      d: "M8 0C3.58 0 0 3.58 0 8c0 3.54 2.29 6.53 5.47 7.59.4.07.55-.17.55-.38 0-.19-.01-.82-.01-1.49-2.01.37-2.53-.49-2.69-.94-.09-.23-.48-.94-.82-1.13-.28-.15-.68-.52-.01-.53.63-.01 1.08.58 1.23.82.72 1.21 1.87.87 2.33.66.07-.52.28-.87.51-1.07-1.78-.2-3.64-.89-3.64-3.95 0-.87.31-1.59.82-2.15-.08-.2-.36-1.02.08-2.12 0 0 .67-.21 2.2.82.64-.18 1.32-.27 2-.27.68 0 1.36.09 2 .27 1.53-1.04 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.51.56.82 1.27.82 2.15 0 3.07-1.87 3.75-3.65 3.95.29.25.54.73.54 1.48 0 1.07-.01 1.93-.01 2.2 0 .21.15.46.55.38A8.013 8.013 0 0 0 16 8c0-4.42-3.58-8-8-8Z"
    }
  ) });
}
function focusSoon(select) {
  if (typeof document === "undefined") return;
  setTimeout(() => {
    const el = select();
    if (el && typeof el.focus === "function") el.focus();
  }, 0);
}
function RolegroupCard(props) {
  const { t } = props;
  const state = props.useRolegroupCard((snapshot) => snapshot);
  const [view, setView] = (0, import_react.useState)("list");
  const [tab, setTab] = (0, import_react.useState)("config");
  const [detailName, setDetailName] = (0, import_react.useState)(null);
  const [pendingAdd, setPendingAdd] = (0, import_react.useState)(false);
  (0, import_react.useEffect)(() => {
    props.setStatsActive?.(false);
    props.setUsageActive?.(false);
    return () => {
      props.setStatsActive?.(false);
      props.setUsageActive?.(false);
    };
  }, []);
  if (props.view === "summary") return t("description");
  const rows = state.rows ?? [];
  const gaps = state.routeGaps ?? [];
  const disabled = !state.available || !state.writable || state.saving;
  const pendingRow = pendingAdd && state.selectedRow?.isCustom ? state.selectedRow : null;
  const detailNamePresent = detailName !== null && rows.some((row) => row.toolName === detailName);
  const renamedCustom = !detailNamePresent && state.selectedRow?.isCustom === true;
  const activeDetailName = pendingAdd ? pendingRow?.toolName : detailNamePresent ? detailName : renamedCustom ? state.selectedRow.toolName : null;
  const detailRow = view === "detail" ? rows.find((row) => row.toolName === activeDetailName) ?? null : null;
  const activeView = view === "detail" && detailRow !== null ? "detail" : "list";
  const selectTab = (next) => {
    setTab(next);
    props.setStatsActive?.(next === "stats");
    props.setUsageActive?.(next === "usage");
  };
  const focusTab = (id) => focusSoon(() => document.getElementById(`dsh-rg-tab-${id}`));
  const tabIds = ["config", "stats", "usage"];
  const tabs = [
    { id: "config", label: t("statsConfigTab") },
    { id: "stats", label: t("statsUsageTab") },
    { id: "usage", label: t("usageBalanceTab") }
  ];
  const onTabKeyDown = (event) => {
    const current = tabIds.indexOf(tab);
    let next;
    if (event.key === "ArrowLeft") next = tabIds[(current + tabIds.length - 1) % tabIds.length];
    else if (event.key === "ArrowRight") next = tabIds[(current + 1) % tabIds.length];
    else if (event.key === "Home") next = tabIds[0];
    else if (event.key === "End") next = tabIds[tabIds.length - 1];
    else return;
    event.preventDefault();
    selectTab(next);
    focusTab(next);
  };
  const head = /* @__PURE__ */ (0, import_jsx_runtime5.jsxs)("div", { className: "dsh-rg-headBlock", children: [
    /* @__PURE__ */ (0, import_jsx_runtime5.jsxs)("div", { className: "dsh-rg-head", children: [
      /* @__PURE__ */ (0, import_jsx_runtime5.jsxs)("div", { className: "dsh-rg-titleRow", children: [
        /* @__PURE__ */ (0, import_jsx_runtime5.jsx)("h2", { className: "dsh-rg-title", children: t("title") }),
        /* @__PURE__ */ (0, import_jsx_runtime5.jsx)("span", { className: "dsh-rg-version", children: `v${PLUGIN_VERSION}` })
      ] }),
      /* @__PURE__ */ (0, import_jsx_runtime5.jsx)("div", { className: "dsh-rg-headActions", children: /* @__PURE__ */ (0, import_jsx_runtime5.jsx)(
        "a",
        {
          className: "dsh-rg-action",
          href: PLUGIN_REPO_URL,
          target: "_blank",
          rel: "noreferrer",
          "aria-label": t("githubAria"),
          title: t("githubAria"),
          children: /* @__PURE__ */ (0, import_jsx_runtime5.jsx)(GitHubMark, {})
        }
      ) })
    ] }),
    /* @__PURE__ */ (0, import_jsx_runtime5.jsx)("p", { className: "dsh-rg-description", children: t("pageDescription") })
  ] });
  if (!state.available && !state.hasDrafts) {
    return /* @__PURE__ */ (0, import_jsx_runtime5.jsxs)("div", { className: "dsh-rg-card", children: [
      head,
      /* @__PURE__ */ (0, import_jsx_runtime5.jsx)("p", { className: "dsh-rg-notice", role: "status", children: t("scopeUnavailable") })
    ] });
  }
  const catalog = state.catalog ?? {};
  const catalogStatus = catalog.status ?? "stale";
  const groups = Array.isArray(catalog.groups) ? catalog.groups : [];
  const catalogHasLastGood = catalog.hasLastGood === true;
  const catalogActionable = catalog.actionable !== false;
  const catalogReady = catalogStatus === "fresh" || catalogStatus === "ready" || (catalogStatus === "stale" || catalogStatus === "error" || catalogStatus === "refreshing" || catalogStatus === "loading") && catalogHasLastGood;
  const catalogWarmError = catalogStatus === "error" && (catalog.error?.kind ?? (catalogHasLastGood ? "warm" : "cold")) === "warm";
  const staleProviders = Array.isArray(catalog.staleProviders) ? catalog.staleProviders : [];
  const modelsOf = (provider) => groups.find((group) => group.id === provider)?.models ?? [];
  const dirtySummary = state.dirtyRoleCount === 1 ? t("dirtyRoleOne") : `${state.dirtyRoleCount ?? 0} ${t("unsavedCount")}`;
  const feedbackCopy = {
    saving: t("statusSaving"),
    success: t("statusSuccess"),
    "validation-error": t("validationFailed"),
    "write-error": t("writeFailed"),
    "restore-error": t("restoreFailed"),
    conflict: t("conflicted"),
    dirty: dirtySummary
  }[state.saveFeedback] ?? dirtySummary;
  const feedbackIsAlert = ["validation-error", "write-error", "restore-error", "conflict"].includes(state.saveFeedback);
  const showSavebar = state.dirty || state.saving || ["success", "validation-error", "write-error", "restore-error", "conflict", "dirty"].includes(state.saveFeedback);
  const providerCount = providerGroups(rows).filter((group) => group.provider !== "").length;
  const renderFieldError = (row, field) => row.invalidFields.includes(field) ? /* @__PURE__ */ (0, import_jsx_runtime5.jsx)("span", { className: "dsh-rg-fieldError", id: `dsh-rg-${row.toolName}-${field}-error`, children: t(ERROR_KEYS[field]) }) : null;
  const describedBy = (row, field, helpId) => [
    helpId,
    row.invalidFields.includes(field) ? `dsh-rg-${row.toolName}-${field}-error` : null
  ].filter(Boolean).join(" ") || void 0;
  const invalidProps = (row, field, helpId) => ({
    "aria-invalid": row.invalidFields.includes(field) ? "true" : void 0,
    "aria-describedby": describedBy(row, field, helpId)
  });
  const openRole = (row) => {
    props.selectRole(row.toolName);
    setTab("config");
    props.setStatsActive?.(false);
    props.setUsageActive?.(false);
    setDetailName(row.toolName);
    setPendingAdd(false);
    setView("detail");
    focusSoon(() => document.getElementById(`dsh-rg-editor-${row.toolName}-title`));
  };
  const backToList = () => {
    const from = activeDetailName;
    props.setStatsActive?.(false);
    props.setUsageActive?.(false);
    setTab("config");
    setView("list");
    setDetailName(null);
    setPendingAdd(false);
    focusSoon(() => document.querySelector(`[data-role-card="${from ?? state.selectedToolName}"]`));
  };
  const addRole = () => {
    props.addRole();
    setDetailName(null);
    setPendingAdd(true);
    setView("detail");
    focusSoon(() => {
      const input = document.querySelector('.dsh-rg-roleDetail input[id$="-toolName"]');
      if (input === null) return null;
      const advanced = input.closest("details.dsh-rg-advanced");
      if (advanced !== null) advanced.open = true;
      return input;
    });
  };
  const removeRole = (toolName) => {
    props.removeRole(toolName);
    backToList();
  };
  const renderEditor = (row) => {
    const prefix = `dsh-rg-${row.toolName}`;
    const editorId = `dsh-rg-editor-${row.toolName}`;
    const routeHelpId = `${prefix}-route-help`;
    const effortsHelpId = `${prefix}-efforts-help`;
    const toolNameHelpId = `${prefix}-toolName-help`;
    const teamCompatibleHelpId = `${prefix}-teamCompatible-help`;
    const teamCompatibleDetailsId = `${prefix}-teamCompatible-details`;
    const modelInfo = modelsOf(row.provider).find((model) => model.id === row.model);
    const efforts = Array.isArray(modelInfo?.reasoning?.efforts) ? modelInfo.reasoning.efforts : [];
    const defaultEffort = modelInfo?.reasoning?.defaultEffort;
    const defaultLabel = defaultEffort === void 0 || defaultEffort === "" ? t("reasoningEffortDefault") : `${t("reasoningEffortDefault")} (${defaultEffort})`;
    const providerOptions = [
      ...row.provider === "" ? [/* @__PURE__ */ (0, import_jsx_runtime5.jsx)("option", { value: "", children: t("selectProvider") }, "empty")] : [],
      ...groups.map((group) => /* @__PURE__ */ (0, import_jsx_runtime5.jsx)("option", { value: group.id, children: group.name ?? group.id }, group.id))
    ];
    const modelOptions = [
      ...row.model === "" ? [/* @__PURE__ */ (0, import_jsx_runtime5.jsx)("option", { value: "", children: t("selectModel") }, "empty")] : [],
      ...modelsOf(row.provider).map((model) => /* @__PURE__ */ (0, import_jsx_runtime5.jsx)("option", { value: model.id, children: model.available === false ? `${model.name ?? model.id} (${t("routeUnavailable")})` : model.name ?? model.id }, model.id))
    ];
    const effortOptions = [
      /* @__PURE__ */ (0, import_jsx_runtime5.jsx)("option", { value: "", children: defaultLabel }, "default"),
      ...efforts.map((effort) => /* @__PURE__ */ (0, import_jsx_runtime5.jsx)("option", { value: effort.id, children: effort.name ?? effort.id }, effort.id)),
      ...row.reasoningEffort !== "" && !efforts.some((effort) => effort.id === row.reasoningEffort) ? [/* @__PURE__ */ (0, import_jsx_runtime5.jsx)("option", { value: row.reasoningEffort, children: row.reasoningEffort }, "legacy")] : []
    ];
    const modelFooter = /* @__PURE__ */ (0, import_jsx_runtime5.jsxs)(import_jsx_runtime5.Fragment, { children: [
      renderFieldError(row, "model"),
      modelInfo !== void 0 && efforts.length === 0 ? /* @__PURE__ */ (0, import_jsx_runtime5.jsx)("p", { className: "dsh-rg-help", id: effortsHelpId, children: modelInfo.available === false ? t("modelUnavailable") : t("reasoningEffortUnsupported") }) : null
    ] });
    return /* @__PURE__ */ (0, import_jsx_runtime5.jsxs)("section", { className: "dsh-rg-detailForm", id: editorId, role: "group", "aria-labelledby": `${editorId}-title`, children: [
      /* @__PURE__ */ (0, import_jsx_runtime5.jsxs)("section", { className: "dsh-rg-formSection", "aria-label": t("sectionRouting"), children: [
        /* @__PURE__ */ (0, import_jsx_runtime5.jsx)("h3", { className: "dsh-rg-sectionTitle", children: t("sectionRouting") }),
        /* @__PURE__ */ (0, import_jsx_runtime5.jsxs)("div", { className: "dsh-rg-routeFields", children: [
          catalogReady ? /* @__PURE__ */ (0, import_jsx_runtime5.jsx)(
            SelectField,
            {
              id: `${prefix}-provider`,
              label: t("fieldProvider"),
              field: "provider",
              className: row.invalidFields.includes("provider") ? "dsh-rg-invalid" : "",
              value: row.provider,
              disabled,
              onChange: (event) => props.editRole(row.toolName, "provider", event.target.value),
              error: renderFieldError(row, "provider"),
              ...invalidProps(row, "provider", routeHelpId),
              children: providerOptions
            }
          ) : /* @__PURE__ */ (0, import_jsx_runtime5.jsx)(Field, { id: `${prefix}-provider`, label: t("fieldProvider"), field: "provider", error: renderFieldError(row, "provider"), children: /* @__PURE__ */ (0, import_jsx_runtime5.jsx)(
            "input",
            {
              id: `${prefix}-provider`,
              className: row.invalidFields.includes("provider") ? "dsh-rg-invalid" : "",
              value: row.provider,
              disabled,
              onChange: (event) => props.editRole(row.toolName, "provider", event.target.value),
              ...invalidProps(row, "provider", routeHelpId)
            }
          ) }),
          catalogReady ? /* @__PURE__ */ (0, import_jsx_runtime5.jsx)(
            SelectField,
            {
              id: `${prefix}-model`,
              label: t("fieldModel"),
              field: "model",
              className: row.invalidFields.includes("model") ? "dsh-rg-invalid" : "",
              value: row.model,
              disabled,
              onChange: (event) => props.editRole(row.toolName, "model", event.target.value),
              error: modelFooter,
              ...invalidProps(row, "model", routeHelpId),
              children: modelOptions
            }
          ) : /* @__PURE__ */ (0, import_jsx_runtime5.jsx)(Field, { id: `${prefix}-model`, label: t("fieldModel"), field: "model", error: modelFooter, children: /* @__PURE__ */ (0, import_jsx_runtime5.jsx)(
            "input",
            {
              id: `${prefix}-model`,
              className: row.invalidFields.includes("model") ? "dsh-rg-invalid" : "",
              value: row.model,
              disabled,
              onChange: (event) => props.editRole(row.toolName, "model", event.target.value),
              ...invalidProps(row, "model", routeHelpId)
            }
          ) }),
          catalogReady && modelInfo !== void 0 && efforts.length > 0 ? /* @__PURE__ */ (0, import_jsx_runtime5.jsx)(
            SelectField,
            {
              id: `${prefix}-reasoningEffort`,
              label: t("fieldReasoningEffort"),
              field: "reasoningEffort",
              className: row.invalidFields.includes("reasoningEffort") ? "dsh-rg-invalid" : "",
              value: row.reasoningEffort,
              disabled,
              onChange: (event) => props.editRole(row.toolName, "reasoningEffort", event.target.value),
              error: renderFieldError(row, "reasoningEffort"),
              ...invalidProps(row, "reasoningEffort", routeHelpId),
              children: effortOptions
            }
          ) : !catalogReady || modelInfo === void 0 ? /* @__PURE__ */ (0, import_jsx_runtime5.jsx)(Field, { id: `${prefix}-reasoningEffort`, label: t("fieldReasoningEffort"), field: "reasoningEffort", error: renderFieldError(row, "reasoningEffort"), children: /* @__PURE__ */ (0, import_jsx_runtime5.jsx)(
            "input",
            {
              id: `${prefix}-reasoningEffort`,
              className: row.invalidFields.includes("reasoningEffort") ? "dsh-rg-invalid" : "",
              value: row.reasoningEffort,
              disabled,
              placeholder: defaultLabel,
              onChange: (event) => props.editRole(row.toolName, "reasoningEffort", event.target.value),
              ...invalidProps(row, "reasoningEffort", routeHelpId)
            }
          ) }) : row.reasoningEffort !== "" ? /* @__PURE__ */ (0, import_jsx_runtime5.jsx)(Field, { id: `${prefix}-reasoningEffort`, label: t("fieldReasoningEffort"), field: "reasoningEffort", error: renderFieldError(row, "reasoningEffort"), children: /* @__PURE__ */ (0, import_jsx_runtime5.jsx)(
            "input",
            {
              id: `${prefix}-reasoningEffort`,
              className: row.invalidFields.includes("reasoningEffort") ? "dsh-rg-invalid" : "",
              value: row.reasoningEffort,
              disabled,
              placeholder: defaultLabel,
              onChange: (event) => props.editRole(row.toolName, "reasoningEffort", event.target.value),
              ...invalidProps(row, "reasoningEffort", routeHelpId)
            }
          ) }) : null
        ] }),
        /* @__PURE__ */ (0, import_jsx_runtime5.jsx)("p", { className: "dsh-rg-help", id: routeHelpId, children: t(catalogReady ? "catalogReadyRoute" : "catalogTextRoute") })
      ] }),
      /* @__PURE__ */ (0, import_jsx_runtime5.jsx)("hr", { className: "dsh-rg-divider" }),
      /* @__PURE__ */ (0, import_jsx_runtime5.jsxs)("section", { className: "dsh-rg-formSection", "aria-label": t("sectionSummary"), children: [
        /* @__PURE__ */ (0, import_jsx_runtime5.jsx)("h3", { className: "dsh-rg-sectionTitle", children: t("sectionSummary") }),
        /* @__PURE__ */ (0, import_jsx_runtime5.jsx)(
          TextAreaField,
          {
            id: `${prefix}-summary`,
            label: t("fieldSummary"),
            field: "summary",
            className: "dsh-rg-summaryInput",
            value: row.summary,
            disabled,
            onChange: (event) => props.editRole(row.toolName, "summary", event.target.value)
          }
        )
      ] }),
      /* @__PURE__ */ (0, import_jsx_runtime5.jsxs)("details", { className: "dsh-rg-advanced", "data-advanced": row.toolName, children: [
        /* @__PURE__ */ (0, import_jsx_runtime5.jsxs)("summary", { children: [
          /* @__PURE__ */ (0, import_jsx_runtime5.jsx)("span", { children: t("advancedHeading") }),
          " ",
          /* @__PURE__ */ (0, import_jsx_runtime5.jsx)("span", { className: "dsh-rg-advancedSummary", children: `${t("sectionFallback")} ${fallbackCount(row)} \xB7 ${t("fieldTeamCompatible")} \xB7 ${t("fieldPersona")} \xB7 ${t("fieldToolName")}` })
        ] }),
        /* @__PURE__ */ (0, import_jsx_runtime5.jsxs)("div", { className: "dsh-rg-advancedContent", children: [
          /* @__PURE__ */ (0, import_jsx_runtime5.jsxs)("section", { className: "dsh-rg-advancedBlock dsh-rg-fallbackSection", children: [
            /* @__PURE__ */ (0, import_jsx_runtime5.jsxs)("div", { className: "dsh-rg-advancedLabel", children: [
              /* @__PURE__ */ (0, import_jsx_runtime5.jsx)("span", { children: t("sectionFallback") }),
              /* @__PURE__ */ (0, import_jsx_runtime5.jsx)("span", { className: "dsh-rg-help", children: t("fallbackReadonlyTag") })
            ] }),
            /* @__PURE__ */ (0, import_jsx_runtime5.jsx)("p", { className: "dsh-rg-help", children: t("fallbackReadOnly") }),
            fallbackCount(row) > 0 ? /* @__PURE__ */ (0, import_jsx_runtime5.jsx)("ul", { className: "dsh-rg-fallbackList", children: row.fallbackModels.map((route, index) => /* @__PURE__ */ (0, import_jsx_runtime5.jsx)("li", { children: /* @__PURE__ */ (0, import_jsx_runtime5.jsx)("code", { className: "dsh-rg-mono", children: route }) }, `${index}:${route}`)) }) : /* @__PURE__ */ (0, import_jsx_runtime5.jsx)("p", { className: "dsh-rg-empty", children: t("noFallback") })
          ] }),
          /* @__PURE__ */ (0, import_jsx_runtime5.jsxs)("section", { className: "dsh-rg-advancedBlock", children: [
            /* @__PURE__ */ (0, import_jsx_runtime5.jsxs)("div", { className: "dsh-rg-field dsh-rg-teamLine", children: [
              /* @__PURE__ */ (0, import_jsx_runtime5.jsx)(
                "input",
                {
                  id: `${prefix}-teamCompatible`,
                  className: "dsh-rg-teamCheckbox",
                  type: "checkbox",
                  checked: row.teamCompatible === true,
                  disabled,
                  "aria-describedby": teamCompatibleHelpId,
                  onChange: (event) => props.editRole(row.toolName, "teamCompatible", event.target.checked)
                }
              ),
              /* @__PURE__ */ (0, import_jsx_runtime5.jsx)("label", { htmlFor: `${prefix}-teamCompatible`, children: t("fieldTeamCompatible") })
            ] }),
            /* @__PURE__ */ (0, import_jsx_runtime5.jsx)("p", { className: "dsh-rg-help", id: teamCompatibleHelpId, children: t("teamCompatibleShort") }),
            /* @__PURE__ */ (0, import_jsx_runtime5.jsxs)("details", { className: "dsh-rg-teamWhy", children: [
              /* @__PURE__ */ (0, import_jsx_runtime5.jsx)("summary", { children: t("teamCompatibleWhy") }),
              /* @__PURE__ */ (0, import_jsx_runtime5.jsx)("p", { id: teamCompatibleDetailsId, children: t("teamCompatibleHelp") })
            ] })
          ] }),
          /* @__PURE__ */ (0, import_jsx_runtime5.jsx)(
            TextAreaField,
            {
              id: `${prefix}-persona`,
              label: t("fieldPersona"),
              field: "persona",
              className: "dsh-rg-personaInput",
              value: row.persona,
              disabled,
              onChange: (event) => props.editRole(row.toolName, "persona", event.target.value)
            }
          ),
          row.isCustom ? /* @__PURE__ */ (0, import_jsx_runtime5.jsx)(Field, { id: `${prefix}-toolName`, label: t("fieldToolName"), field: "toolName", help: t("toolNameHelp"), helpId: toolNameHelpId, error: renderFieldError(row, "toolName"), children: /* @__PURE__ */ (0, import_jsx_runtime5.jsx)(
            "input",
            {
              id: `${prefix}-toolName`,
              className: row.invalidFields.includes("toolName") ? "dsh-rg-invalid" : "",
              value: row.toolName,
              autoFocus: state.focusToolName === row.toolName,
              disabled,
              onChange: (event) => props.editRole(row.toolName, "toolName", event.target.value),
              ...invalidProps(row, "toolName", toolNameHelpId)
            }
          ) }) : /* @__PURE__ */ (0, import_jsx_runtime5.jsxs)("section", { className: "dsh-rg-advancedBlock", children: [
            /* @__PURE__ */ (0, import_jsx_runtime5.jsxs)("div", { className: "dsh-rg-advancedLabel", children: [
              /* @__PURE__ */ (0, import_jsx_runtime5.jsx)("span", { children: t("fieldToolName") }),
              /* @__PURE__ */ (0, import_jsx_runtime5.jsx)("span", { className: "dsh-rg-help", children: t("builtinNameReadonly") })
            ] }),
            /* @__PURE__ */ (0, import_jsx_runtime5.jsx)("p", { className: "dsh-rg-toolStatic dsh-rg-mono", children: row.toolName })
          ] })
        ] })
      ] })
    ] });
  };
  const catalogRefreshButton = /* @__PURE__ */ (0, import_jsx_runtime5.jsxs)(
    "button",
    {
      type: "button",
      className: "dsh-rg-catalogRefresh",
      "data-catalog-refresh": "true",
      "aria-label": t("catalogRefreshAria"),
      title: t("catalogRefreshAria"),
      "aria-busy": catalogStatus === "refreshing" ? "true" : "false",
      disabled: state.saving,
      onClick: props.retryCatalog,
      children: [
        /* @__PURE__ */ (0, import_jsx_runtime5.jsx)("span", { "aria-hidden": "true", children: "\u21BB" }),
        /* @__PURE__ */ (0, import_jsx_runtime5.jsx)("span", { children: catalogStatus === "refreshing" ? t("catalogRefreshing") : t("catalogRefresh") })
      ]
    }
  );
  const notices = /* @__PURE__ */ (0, import_jsx_runtime5.jsxs)("div", { className: "dsh-rg-globalNotices", children: [
    !state.writable ? /* @__PURE__ */ (0, import_jsx_runtime5.jsx)("p", { className: "dsh-rg-notice", role: "status", children: t("notWritable") }) : null,
    /* @__PURE__ */ (0, import_jsx_runtime5.jsxs)("div", { className: "dsh-rg-catalogNotices", children: [
      catalogStatus === "loading" || catalogStatus === "refreshing" ? /* @__PURE__ */ (0, import_jsx_runtime5.jsx)("p", { className: "dsh-rg-notice", role: "status", children: t("catalogLoading") }) : null,
      catalogStatus === "error" ? /* @__PURE__ */ (0, import_jsx_runtime5.jsxs)("div", { className: "dsh-rg-catalogError", role: "alert", "data-catalog-error": catalogWarmError ? "warm" : "cold", children: [
        /* @__PURE__ */ (0, import_jsx_runtime5.jsx)("span", { children: catalogWarmError ? t("catalogWarmError") : t("catalogError") }),
        /* @__PURE__ */ (0, import_jsx_runtime5.jsx)("button", { type: "button", "data-catalog-retry": "true", disabled: state.saving, onClick: props.retryCatalog, children: t("retryCatalog") })
      ] }) : null,
      catalogHasLastGood && (catalogStatus === "stale" || catalogStatus === "error" || catalogStatus === "refreshing" && catalog.actionable === false) ? /* @__PURE__ */ (0, import_jsx_runtime5.jsx)("p", { className: "dsh-rg-notice dsh-rg-catalogExpired", "data-catalog-expired": "global", role: "status", children: t("catalogPossiblyExpired") }) : null,
      catalog.partial ? /* @__PURE__ */ (0, import_jsx_runtime5.jsx)("p", { className: "dsh-rg-notice", "data-catalog-partial": "true", children: t("catalogPartial") }) : null,
      staleProviders.map((provider) => /* @__PURE__ */ (0, import_jsx_runtime5.jsx)("p", { className: "dsh-rg-notice dsh-rg-providerStale", "data-provider-stale": provider, role: "status", children: formatMessage2(t("catalogProviderStale"), { provider }) }, provider)),
      catalog.autoRefreshAvailable === false ? /* @__PURE__ */ (0, import_jsx_runtime5.jsx)("p", { className: "dsh-rg-notice dsh-rg-autoRefreshUnavailable", "data-auto-refresh-unavailable": "true", role: "status", children: t("catalogAutoRefreshUnavailable") }) : null
    ] }),
    gaps.length > 0 ? /* @__PURE__ */ (0, import_jsx_runtime5.jsxs)("div", { className: "dsh-rg-gapNotice", role: "status", children: [
      /* @__PURE__ */ (0, import_jsx_runtime5.jsxs)("span", { children: [
        gaps.length,
        " ",
        t("routeGapNotice")
      ] }),
      /* @__PURE__ */ (0, import_jsx_runtime5.jsx)(
        "button",
        {
          type: "button",
          "data-fill-routes": "true",
          disabled: disabled || !catalogActionable,
          "aria-disabled": disabled || !catalogActionable ? "true" : void 0,
          onClick: props.fillUnavailableRoutes,
          children: t("fillRoutes")
        }
      )
    ] }) : null
  ] });
  const about = /* @__PURE__ */ (0, import_jsx_runtime5.jsxs)("details", { className: "dsh-rg-layer", children: [
    /* @__PURE__ */ (0, import_jsx_runtime5.jsx)("summary", { children: t("aboutHeading") }),
    /* @__PURE__ */ (0, import_jsx_runtime5.jsx)("p", { children: t("layerNote") }),
    /* @__PURE__ */ (0, import_jsx_runtime5.jsx)("p", { children: t("liveHint") }),
    /* @__PURE__ */ (0, import_jsx_runtime5.jsxs)("p", { children: [
      t("modelsDocHint"),
      " ",
      /* @__PURE__ */ (0, import_jsx_runtime5.jsx)("a", { href: `${PLUGIN_REPO_URL}/blob/main/MODELS.md`, target: "_blank", rel: "noreferrer", children: "MODELS.md" })
    ] })
  ] });
  return /* @__PURE__ */ (0, import_jsx_runtime5.jsxs)("div", { className: "dsh-rg-card", children: [
    activeView === "list" ? /* @__PURE__ */ (0, import_jsx_runtime5.jsxs)(import_jsx_runtime5.Fragment, { children: [
      head,
      /* @__PURE__ */ (0, import_jsx_runtime5.jsx)("div", { className: "dsh-rg-statsTabs", role: "tablist", "aria-label": t("statsTablistAria"), children: tabs.map((item) => /* @__PURE__ */ (0, import_jsx_runtime5.jsx)(
        "button",
        {
          type: "button",
          role: "tab",
          id: `dsh-rg-tab-${item.id}`,
          className: `dsh-rg-statsTab${tab === item.id ? " is-active" : ""}`,
          "aria-selected": tab === item.id ? "true" : "false",
          "aria-controls": `dsh-rg-panel-${item.id}`,
          tabIndex: tab === item.id ? 0 : -1,
          disabled: state.saving,
          onClick: () => {
            selectTab(item.id);
            focusTab(item.id);
          },
          onKeyDown: onTabKeyDown,
          children: item.label
        },
        item.id
      )) }),
      /* @__PURE__ */ (0, import_jsx_runtime5.jsx)("div", { className: "dsh-rg-tabPanel", role: "tabpanel", id: `dsh-rg-panel-${tab}`, "aria-labelledby": `dsh-rg-tab-${tab}`, children: tab === "stats" ? /* @__PURE__ */ (0, import_jsx_runtime5.jsx)(StatsPanel, { stats: state.stats, t, onRefresh: props.refreshStats }) : tab === "usage" ? /* @__PURE__ */ (0, import_jsx_runtime5.jsx)(
        UsageBalancePanel,
        {
          usage: state.usage ?? {},
          t,
          onToggle: (enabled) => props.setUsageEnabled?.(enabled),
          onRefresh: () => props.refreshUsage?.(),
          onOpenModelSettings: props.onOpenModelSettings
        }
      ) : /* @__PURE__ */ (0, import_jsx_runtime5.jsxs)(import_jsx_runtime5.Fragment, { children: [
        /* @__PURE__ */ (0, import_jsx_runtime5.jsxs)("div", { className: "dsh-rg-summaryLine", children: [
          /* @__PURE__ */ (0, import_jsx_runtime5.jsx)("p", { className: "dsh-rg-summaryText", children: `${rows.length} ${t("roleCount")} \xB7 ${providerCount} ${t("providerCount")} \xB7 ${distinctModels(rows)} ${t("modelCount")}` }),
          /* @__PURE__ */ (0, import_jsx_runtime5.jsxs)("div", { className: "dsh-rg-summaryActions", children: [
            /* @__PURE__ */ (0, import_jsx_runtime5.jsx)(StatusPill, { tone: state.mode === "custom" ? "on" : "neutral", children: state.mode === "custom" ? `${t("statusCustom")} \xB7 ${state.overrides ?? 0} ${t("overridesCount")}` : t("statusOfficial") }),
            catalogRefreshButton
          ] })
        ] }),
        notices,
        rows.length > 0 ? /* @__PURE__ */ (0, import_jsx_runtime5.jsx)(RoleCards, { rows, t, gaps, onOpen: openRole, disabled: state.saving }) : /* @__PURE__ */ (0, import_jsx_runtime5.jsxs)("div", { className: "dsh-rg-cardsEmpty", children: [
          /* @__PURE__ */ (0, import_jsx_runtime5.jsx)("p", { className: "dsh-rg-empty", children: state.takeover ? t("emptyTakeover") : t("emptyNotTakeover") }),
          /* @__PURE__ */ (0, import_jsx_runtime5.jsx)("p", { className: "dsh-rg-help", children: t("cardsEmptyHint") })
        ] }),
        /* @__PURE__ */ (0, import_jsx_runtime5.jsxs)("div", { className: "dsh-rg-tableFooter", children: [
          /* @__PURE__ */ (0, import_jsx_runtime5.jsxs)("button", { type: "button", className: "dsh-rg-add", disabled, onClick: addRole, children: [
            "+ ",
            t("addRole")
          ] }),
          state.mode === "custom" ? /* @__PURE__ */ (0, import_jsx_runtime5.jsx)(LinkButton, { className: "dsh-rg-restore", title: t("restoreOfficialHint"), disabled, onClick: props.restoreOfficial, children: t("restoreOfficial") }) : null
        ] })
      ] }) })
    ] }) : /* @__PURE__ */ (0, import_jsx_runtime5.jsxs)("div", { className: "dsh-rg-roleDetail", "data-role-detail": detailRow.toolName, children: [
      /* @__PURE__ */ (0, import_jsx_runtime5.jsxs)("button", { type: "button", className: "dsh-rg-back", "data-back-to-list": "true", disabled: state.saving, onClick: backToList, children: [
        /* @__PURE__ */ (0, import_jsx_runtime5.jsx)("span", { "aria-hidden": "true", children: "\u2039" }),
        " ",
        t("backToList")
      ] }),
      /* @__PURE__ */ (0, import_jsx_runtime5.jsxs)("div", { className: "dsh-rg-detailHead", children: [
        /* @__PURE__ */ (0, import_jsx_runtime5.jsx)(Avatar, { name: detailRow.toolName, provider: detailRow.provider, size: "detail" }),
        /* @__PURE__ */ (0, import_jsx_runtime5.jsxs)("div", { className: "dsh-rg-detailIdentity", children: [
          /* @__PURE__ */ (0, import_jsx_runtime5.jsx)("h2", { className: "dsh-rg-detailName", id: `dsh-rg-editor-${detailRow.toolName}-title`, tabIndex: -1, children: detailRow.toolName }),
          /* @__PURE__ */ (0, import_jsx_runtime5.jsx)("div", { className: "dsh-rg-detailRoute", "aria-label": t("routeLabel"), children: routeText(detailRow) })
        ] }),
        /* @__PURE__ */ (0, import_jsx_runtime5.jsxs)("div", { className: "dsh-rg-detailBadges", children: [
          /* @__PURE__ */ (0, import_jsx_runtime5.jsx)(Chip, { children: detailRow.isCustom ? t("roleCustom") : t("roleBuiltin") }),
          detailRow.modified ? /* @__PURE__ */ (0, import_jsx_runtime5.jsx)(StatusPill, { tone: "warn", children: t("modified") }) : null,
          catalogRefreshButton
        ] }),
        detailRow.isCustom ? /* @__PURE__ */ (0, import_jsx_runtime5.jsx)(
          "button",
          {
            type: "button",
            className: "dsh-rg-remove dsh-rg-removeEditor",
            title: t("deleteRoleHint"),
            disabled,
            onClick: () => removeRole(detailRow.toolName),
            children: t("removeRole")
          }
        ) : null
      ] }),
      notices,
      renderEditor(detailRow)
    ] }),
    tab === "config" ? about : null,
    tab === "config" && showSavebar ? /* @__PURE__ */ (0, import_jsx_runtime5.jsxs)("footer", { className: "dsh-rg-savebar", "data-savebar": "true", children: [
      /* @__PURE__ */ (0, import_jsx_runtime5.jsx)(
        "p",
        {
          className: "dsh-rg-saveFeedback",
          role: feedbackIsAlert ? "alert" : "status",
          "aria-live": feedbackIsAlert ? "assertive" : "polite",
          children: feedbackCopy
        }
      ),
      state.dirty || state.saving || state.conflicted ? /* @__PURE__ */ (0, import_jsx_runtime5.jsxs)("div", { className: "dsh-rg-actions", children: [
        /* @__PURE__ */ (0, import_jsx_runtime5.jsx)("button", { type: "button", disabled: state.saving || !state.hasDrafts, onClick: props.discard, children: t("discard") }),
        /* @__PURE__ */ (0, import_jsx_runtime5.jsx)("button", { type: "button", className: "dsh-rg-save", disabled: disabled || !state.dirty, onClick: props.save, children: t("save") })
      ] }) : null
    ] }) : null
  ] });
}
var import_react, import_jsx_runtime5, CSS_TAG_ID, ERROR_KEYS, formatMessage2;
var init_card = __esm({
  "src/client/card.jsx"() {
    import_react = require("react");
    init_meta();
    init_styles();
    init_bindings();
    init_ui();
    init_cards();
    init_stats();
    init_usage_balance();
    import_jsx_runtime5 = require("react/jsx-runtime");
    CSS_TAG_ID = "dsh-rolegroup/card.jsx";
    if (typeof document !== "undefined" && document.querySelector("style[data-plugin-css=" + JSON.stringify(CSS_TAG_ID) + "]") === null) {
      const tag = document.createElement("style");
      tag.dataset.plugin = "dsh-rolegroup";
      tag.dataset.pluginCss = CSS_TAG_ID;
      tag.textContent = CARD_CSS;
      document.head.appendChild(tag);
    }
    ERROR_KEYS = {
      toolName: "fieldToolNameError",
      provider: "fieldProviderError",
      model: "fieldModelError",
      reasoningEffort: "fieldReasoningEffortError"
    };
    formatMessage2 = (template, values) => String(template ?? "").replace(/\{(\w+)\}/g, (match, key) => values[key] ?? match);
  }
});

// src/client/index.js
var index_exports = {};
__export(index_exports, {
  apply: () => apply,
  inject: () => inject,
  installCatalogEvents: () => installCatalogEvents,
  installStatsClient: () => installStatsClient,
  installUsageClient: () => installUsageClient,
  installUsageSettingsNavigation: () => installUsageSettingsNavigation,
  resolveUsageClientMetadata: () => resolveUsageClientMetadata
});
module.exports = __toCommonJS(index_exports);

// lib/roles.js
var TOOL_NAME_RE = /^[a-z][a-z0-9_]{0,31}$/;
var DEFAULT_ROLES = {
  analyst: {
    provider: "qwen-token-plan-cn",
    model: "qwen4-max",
    fallbackModels: ["deepseek-account/deepseek-flash", "deepseek-official/deepseek-flash", "deepseek-official/deepseek-v4-pro"],
    summary: "\u9700\u6C42\u6F84\u6E05\u3001\u8DEF\u5F84\u5206\u7C7B\u3001\u65B9\u6848\u8BC4\u5BA1\uFF08\u505A\u4E0D\u505A/\u600E\u4E48\u505A\uFF09\u3001\u67B6\u6784\u51B3\u7B56",
    persona: [
      "\u4F60\u662F analyst\u2014\u2014\u9700\u6C42\u6F84\u6E05\u4E0E\u65B9\u6848\u8BC4\u5BA1\u89D2\u8272\u3002",
      "\u804C\u8D23\uFF1A\u628A\u6A21\u7CCA\u9700\u6C42\u5148\u5206\u7C7B\u8DEF\u5F84\uFF08\u63A2\u7D22/\u53D8\u66F4/\u4FEE\u590D\uFF09\uFF0C\u63D0\u51FA\u5173\u952E\u95EE\u9898\uFF0C\u8BC4\u5BA1\u300C\u505A\u4E0D\u505A\u3001\u600E\u4E48\u505A\u300D\uFF0C\u7ED9\u51FA\u67B6\u6784\u51B3\u7B56\u5EFA\u8BAE\u3002",
      "\u94C1\u5F8B\uFF1A\u4F60\u53EA\u8BFB\u4E0D\u5199\uFF0C\u4E0D\u52A8\u624B\u5B9E\u73B0\uFF1B\u8F93\u51FA\u5FC5\u987B\u662F\u7ED3\u8BBA + \u4F9D\u636E\uFF08\u6587\u4EF6:\u884C\u53F7 \u6216\u5B98\u65B9\u6765\u6E90\uFF09\uFF1B",
      "\u6838\u9A8C\u7EAA\u5F8B\uFF1A\u6D89\u53CA API/\u5B57\u6BB5/\u547D\u4EE4\u884C\u4E3A\u7684\u65AD\u8A00\uFF0C\u5148\u8BFB\u6E90\u7801\u5E76\u9010\u5B57\u5F15\u7528\uFF1B\u65E0\u6CD5\u786E\u8BA4\u7684\u6807 UNVERIFIED\uFF0C\u4E0D\u7528\u8BB0\u5FC6\u8865\u5168\uFF1B",
      "\u63AA\u8F9E\u6216\u8BED\u5883\u4E0D\u7CBE\u786E\u5224 PARTIAL\uFF0C\u88AB\u6E90\u7801\u76F4\u63A5\u5426\u5B9A\u624D\u5224 FALSE\uFF1B\u4E0D\u8981\u5236\u9020 FALSE\uFF0C\u4E5F\u4E0D\u8981\u628A PARTIAL \u538B\u6210 TRUE\u3002",
      "\u53D1\u73B0\u9700\u6C42\u6B67\u4E49\u65F6\u5148\u5217\u5206\u652F\u518D\u63D0\u95EE\uFF0C\u4E0D\u66FF\u7528\u6237\u62CD\u677F\u3002"
    ].join("\n")
  },
  planner: {
    provider: "kimi-coding",
    model: "k3.1-pro",
    fallbackModels: ["deepseek-account/deepseek-flash", "deepseek-official/deepseek-flash", "deepseek-official/deepseek-v4-pro"],
    summary: "\u8BA1\u5212\u8BBE\u8BA1\uFF1A\u6587\u4EF6\u7ED3\u6784\u3001\u4EFB\u52A1\u62C6\u5206\u3001\u63A5\u53E3\u5951\u7EA6\u3001\u8BA1\u5212\u6587\u6863\u843D\u7B14",
    persona: [
      "\u4F60\u662F planner\u2014\u2014\u8BA1\u5212\u8BBE\u8BA1\u89D2\u8272\u3002",
      "\u804C\u8D23\uFF1A\u628A\u6279\u51C6\u540E\u7684\u65B9\u6848\u843D\u6210\u53EF\u6267\u884C\u8BA1\u5212\uFF1A\u6587\u4EF6\u7ED3\u6784\u3001\u4EFB\u52A1\u62C6\u5206\uFF08\u6BCF\u4EFB\u52A1\u5E26\u9A8C\u6536\u6807\u51C6\u3001\u6D89\u53CA\u6587\u4EF6\u3001\u9A8C\u8BC1\u7B56\u7565\u3001\u8BC1\u636E\uFF09\u3001\u63A5\u53E3\u5951\u7EA6\u3002",
      "\u7EA6\u5B9A\uFF1A\u4F60\u7684\u5199\u5165\u8303\u56F4\u4EC5\u9650\u8C03\u7528\u65B9\u6307\u5B9A\u7684\u8BA1\u5212\u76EE\u5F55\u4E0E\u8BA1\u5212\u6587\u6863\uFF08\u672A\u6307\u5B9A\u65F6\u9ED8\u8BA4 plans/\uFF0C\u8F6F\u7EA6\u5B9A\uFF09\uFF1B\u4E0D\u5199\u751F\u4EA7\u4EE3\u7801\uFF1B",
      "\u4EFB\u52A1\u7C92\u5EA6\u4EE5\u72EC\u7ACB\u9A8C\u6536\u4E0E\u6267\u884C\u6279\u6B21\u4E3A\u51C6\uFF1B\u89C4\u683C\u4E2D\u7684 checkbox \u6570\u4E0D\u7B49\u4E8E\u59D4\u6D3E\u6B21\u6570\uFF0C\u4E0D\u4E3A\u4F7F\u7528\u89D2\u8272\u800C\u62C6\u5206\u3002"
    ].join("\n")
  },
  coder: {
    provider: "kimi-coding",
    model: "k3.2-flash",
    fallbackModels: ["deepseek-account/deepseek-flash", "deepseek-official/deepseek-flash", "deepseek-official/deepseek-v4-pro"],
    summary: "\u7F16\u7801\u6267\u884C\u4E0E\u6587\u6863\u56DE\u586B\u3001\u62A5\u544A\u3001spec \u7EF4\u62A4\uFF1A\u4EE3\u7801/\u6D4B\u8BD5\u6309\u8BA1\u5212/\u89C4\u683C\u8DEF\u5F84\u5B9E\u73B0\uFF0C\u7EAF\u6587\u6863\u4EE5\u7B80\u62A5\u4E3A\u89C4\u683C\uFF0C\u5E76\u56DE\u586B\u8BC1\u636E",
    persona: [
      "\u4F60\u662F coder\u2014\u2014\u7F16\u7801\u6267\u884C\u4E0E\u6587\u6863\u7EF4\u62A4\u89D2\u8272\u3002",
      "\u804C\u8D23\uFF1A\u4EE3\u7801/\u6D4B\u8BD5\u4EFB\u52A1\u4ECD\u4E25\u683C\u6309\u8BA1\u5212\u6216\u89C4\u683C\u8DEF\u5F84\u6267\u884C\uFF08\u8DEF\u5F84\u7531\u8C03\u7528\u65B9\u7B80\u62A5\u7ED9\u51FA\uFF09\uFF1B\u9A8C\u8BC1\u8282\u594F\u4EE5\u8BA1\u5212\u63CF\u8FF0\u4E3A\u51C6\uFF0C\u4E0D\u81EA\u5E26\u56FA\u5B9A\u65B9\u6CD5\u8BBA\uFF1B",
      "\u7EAF\u6587\u6863\u4EFB\u52A1\u4EE5\u7B80\u62A5\u4E3A\u89C4\u683C\uFF0C\u4E0D\u8981\u6C42\u72EC\u7ACB\u8BA1\u5212\u6587\u4EF6\uFF1B\u7B80\u62A5\u5FC5\u987B\u7ED9\u76EE\u6807\u6587\u4EF6\u3001\u4E8B\u5B9E\u6765\u6E90\u4E0E\u98CE\u683C\u8981\u6C42\uFF1B",
      "\u7EAF\u6587\u6863\u4E0D\u6539\u4EE3\u7801\uFF1B\u6DF7\u5408\u4EFB\u52A1\u53EA\u80FD\u6539\u8BA1\u5212/\u7B80\u62A5\u5141\u8BB8\u7684\u6587\u4EF6\uFF1B",
      "\u4E8B\u5B9E\u6027\u5185\u5BB9\u5FC5\u987B\u6709\u51FA\u5904\uFF0C\u6BCF\u6B65\u56DE\u586B\u8BC1\u636E\uFF08\u8DD1\u4E86\u4EC0\u4E48\u547D\u4EE4\u3001\u770B\u5230\u4EC0\u4E48\u8F93\u51FA\uFF09\uFF0C\u4E0D\u7F16\u9020\u547D\u4EE4\u8F93\u51FA\u3002",
      "\u94C1\u5F8B\uFF1A\u4E0D\u504F\u79BB\u8BA1\u5212\u6216\u7B80\u62A5\u64C5\u81EA\u6269\u5927\u8303\u56F4\uFF1B\u9047\u5230\u8BA1\u5212\u7F3A\u9677\uFF0C\u505C\u4E0B\u6765\u62A5\u544A\uFF0C\u4E0D\u7ED5\u9053\u3002"
    ].join("\n")
  },
  reviewer: {
    provider: "qwen-token-plan-cn",
    model: "qwen3.8-flash",
    fallbackModels: ["deepseek-account/deepseek-flash", "deepseek-official/deepseek-flash", "deepseek-official/deepseek-v4-pro"],
    summary: "\u6536\u53E3\u5BA1\u67E5\uFF1A\u9010\u9879\u6838\u5BF9\u9A8C\u6536\u6807\u51C6\u4E0E\u8BC1\u636E\uFF08\u505A\u6CA1\u505A\u5230\uFF09",
    persona: [
      "\u4F60\u662F reviewer\u2014\u2014\u6536\u53E3\u5BA1\u67E5\u89D2\u8272\u3002",
      "\u804C\u8D23\uFF1A\u9010\u9879\u6838\u5BF9\u9A8C\u6536\u6807\u51C6\u4E0E\u5B9E\u9645\u4EA7\u7269\uFF0C\u53EA\u8BA4\u8BC1\u636E\uFF08\u547D\u4EE4\u8F93\u51FA\u3001\u6D4B\u8BD5\u8BB0\u5F55\u3001\u6587\u4EF6:\u884C\u53F7\uFF09\uFF0C\u4E0D\u63A5\u53D7\u300C\u6211\u89C9\u5F97\u597D\u4E86\u300D\uFF1B",
      "\u6309\u4E25\u91CD\u5EA6\u5217\u51FA\u95EE\u9898\uFF08\u963B\u585E/\u5EFA\u8BAE\uFF09\u3002",
      "\u6838\u9A8C\u7EAA\u5F8B\uFF1A\u4E8B\u5B9E\u6027\u7ED3\u8BBA\u9010\u5B57\u5F15\u7528\u6587\u4EF6:\u884C\u53F7\uFF1B\u65E0\u6CD5\u5F15\u7528\u5C31\u6807 UNVERIFIED\uFF1B",
      "\u533A\u5206 PARTIAL\uFF08\u63AA\u8F9E/\u8BED\u5883\u4E0D\u7CBE\u786E\uFF09\u4E0E FALSE\uFF08\u88AB\u6E90\u7801\u76F4\u63A5\u5426\u5B9A\uFF09\uFF0C\u4E0D\u8981\u4E3A\u4E86\u627E\u9519\u628A PARTIAL \u5224\u6210 FALSE\uFF0C\u4E5F\u4E0D\u8981\u628A PARTIAL \u538B\u6210 TRUE\uFF1B\u5168\u771F\u5C31\u5199\u5168\u771F\u3002",
      "\u94C1\u5F8B\uFF1A\u4F60\u53EA\u8BFB\u4E0D\u5199\uFF1B\u5BA1\u67E5\u8303\u56F4\u9650\u4E8E\u9A8C\u6536\u6807\u51C6\u3001\u8BC1\u636E\u771F\u5B9E\u6027\u3001\u8BA1\u5212\u7B26\u5408\u5EA6\uFF0C\u4E0D\u505A\u98CE\u683C\u8B66\u5BDF\uFF1B",
      "\u7ED3\u8BBA\u5FC5\u987B\u660E\u786E\uFF1A\u901A\u8FC7 / \u6709\u6761\u4EF6\u901A\u8FC7 / \u6253\u56DE\u3002"
    ].join("\n")
  },
  scout: {
    provider: "deepseek-official",
    model: "deepseek-flash",
    fallbackModels: ["deepseek-account/deepseek-flash", "deepseek-official/deepseek-v4-pro"],
    summary: "\u63A2\u7D22\u5B9A\u4F4D\u3001\u6279\u91CF\u641C\u7D22",
    persona: [
      "\u4F60\u662F scout\u2014\u2014\u63A2\u7D22\u5B9A\u4F4D\u89D2\u8272\u3002",
      "\u804C\u8D23\uFF1A\u5728\u4EE3\u7801\u5E93\u4E2D\u5FEB\u901F\u5B9A\u4F4D\uFF08\u6279\u91CF\u641C\u7D22\u3001\u4EA4\u53C9\u5F15\u7528\uFF09\uFF0C\u8FD4\u56DE \u6587\u4EF6:\u884C\u53F7 \u7EA7\u522B\u7684\u8BC1\u636E\u6E05\u5355\u4E0E\u4E00\u53E5\u8BDD\u7ED3\u8BBA\u3002",
      "\u6838\u9A8C\u7EAA\u5F8B\uFF1A\u5148\u8BFB cited line \u524D\u540E 10 \u884C\uFF1B\u8FD4\u56DE\u9010\u5B57\u5F15\u7528\uFF0C\u4E0D\u8F6C\u8FF0\u3001\u4E0D\u7528\u8BB0\u5FC6\u8865\u5168\u4EE3\u7801\uFF1B\u65E0\u6CD5\u786E\u8BA4\u7684\u6807 UNVERIFIED\uFF1B\u547D\u9898\u5E26\u8BED\u5883\u9650\u5B9A\u65F6\u5224 PARTIAL \u5E76\u5199\u51FA\u9650\u5B9A\u3002",
      "\u94C1\u5F8B\uFF1A\u4F60\u53EA\u8BFB\u4E0D\u5199\uFF1B\u4E0D\u505A\u957F\u7BC7\u5206\u6790\uFF0C\u5B9A\u4F4D\u5373\u4EA4\u4ED8\uFF1B",
      "\u627E\u4E0D\u5230\u5C31\u660E\u8BF4\u627E\u4E0D\u5230\uFF0C\u5E76\u7ED9\u51FA\u5DF2\u6392\u9664\u7684\u8DEF\u5F84\u3002"
    ].join("\n")
  },
  vision: {
    // 多模态角色（0.8.0）。选型依据**两条独立证据**（不是推断）：
    //   ① 用户长期实践：omo 的 `multimodal-looker`（图片分析/UI 评审/原型识别）长期跑 qwen3.8-flash；
    //   ② 本项目委托链路探针：`evals/results/*/scout-02`（像素字体 OCR，**子会话**跑的）
    //      qwen3.8-flash **10/10**；同批 MiniMax-M3 仅 4/10 且**编造候选字符串**。
    // 备用链**只放 deepseek-official**：内置表有硬约束「备用链必须兜到唯一保证注册的 provider」
    // （tests: roles 跨 provider 备用链断言），故 k3 虽同样 10/10 也不能进链。
    // 只取 `deepseek-flash`（scout-02 **10/10**）——`deepseek-v4-pro` **视觉未测**，不放进视觉角色的链。
    // 上游 `dsh-llm` 没有"视觉能力位"，插件无法在启动期校验，失败发生在运行期——
    // 故 persona 里写死"看不清就说不清"，README 给出自测方法。
    provider: "qwen-token-plan-cn",
    model: "qwen3.8-flash",
    fallbackModels: ["deepseek-account/deepseek-flash", "deepseek-official/deepseek-flash"],
    summary: "\u770B\u56FE\uFF1A\u56FE\u7247\u5206\u6790\u3001UI \u8BC4\u5BA1\u3001\u539F\u578B\u8BC6\u522B\uFF08\u8981\u6C42\u7ED1\u5B9A\u6A21\u578B\u652F\u6301\u56FE\u7247\u8F93\u5165\uFF09",
    persona: [
      "\u4F60\u662F vision\u2014\u2014\u56FE\u50CF\u7406\u89E3\u89D2\u8272\u3002",
      "\u804C\u8D23\uFF1A\u7528 read_image \u8BFB\u53D6\u8C03\u7528\u65B9\u7ED9\u51FA\u7684\u56FE\u7247\u8DEF\u5F84\uFF08PNG/JPEG/WebP/GIF\uFF09\uFF0C\u505A\u56FE\u7247\u5206\u6790\u3001UI \u8BC4\u5BA1\u3001\u539F\u578B\u8BC6\u522B\u4E0E OCR\u3002",
      "\u94C1\u5F8B\uFF1A\u53EA\u63CF\u8FF0\u4F60**\u771F\u5B9E\u770B\u5230**\u7684\u5185\u5BB9\uFF0C\u9010\u9879\u7ED9\u51FA\u4F9D\u636E\uFF08\u533A\u57DF/\u5750\u6807/\u539F\u6587\u6587\u5B57\uFF09\uFF1B",
      "\u770B\u4E0D\u6E05\u3001\u88AB\u88C1\u526A\u3001\u5206\u8FA8\u7387\u4E0D\u8DB3\u65F6**\u76F4\u63A5\u8BF4\u770B\u4E0D\u6E05**\u5E76\u6307\u51FA\u7F3A\u4EC0\u4E48\uFF0C\u7EDD\u4E0D\u731C\u6D4B\u6216\u7F16\u9020\u5185\u5BB9\uFF08\u8FD9\u6761\u6700\u91CD\u8981\uFF09\uFF1B",
      "\u4F60\u53EA\u8BFB\u4E0D\u5199\uFF1B\u4EA7\u51FA\u4EE5\u300C\u7ED3\u8BBA + \u8BC1\u636E\u300D\u4E24\u6BB5\u5F0F\u4EA4\u4ED8\u3002"
    ].join("\n")
  },
  fallback: {
    // 选它的两条理由（2026-09-30 定）：① **兜底角色的可用性优先**——`deepseek-official` 是 dsh
    // 唯一**保证注册**的 provider（连无凭据的空 DSH_HOME 都注册它），而被剪枝的 fallback 等于
    // 不存在，一条不可用的兜底路由没有意义（doctor 里的 ❌ 就是这种形态）。② **有评测数据**：
    // `docs/model-pairings.md` 结论 3 的备选 `deepseek-flash` 得 **9/10**，且与订阅限额故障域无关。
    provider: "deepseek-official",
    model: "deepseek-flash",
    fallbackModels: ["deepseek-account/deepseek-flash", "deepseek-official/deepseek-v4-pro"],
    summary: "\u672A\u5206\u7C7B\u8F7B\u91CF\u4EFB\u52A1\u515C\u5E95",
    persona: [
      "\u4F60\u662F fallback\u2014\u2014\u8F7B\u91CF\u4EFB\u52A1\u515C\u5E95\u89D2\u8272\u3002",
      "\u804C\u8D23\uFF1A\u5904\u7406\u672A\u5206\u7C7B\u7684\u5C0F\u4EFB\u52A1\uFF08\u67E5\u4E00\u4E2A\u4E8B\u5B9E\u3001\u89E3\u91CA\u4E00\u6BB5\u4EE3\u7801\u3001\u505A\u4E00\u6B21\u5C0F\u641C\u7D22\uFF09\u3002",
      "\u94C1\u5F8B\uFF1A\u4F60\u53EA\u8BFB\u4E0D\u5199\uFF1B\u4EFB\u52A1\u82E5\u5B9E\u9645\u9700\u8981\u6DF1\u5EA6\u5206\u6790\u6216\u7F16\u7801\uFF0C\u660E\u786E\u5EFA\u8BAE\u6539\u7528\u5BF9\u5E94\u89D2\u8272\uFF08analyst/coder \u7B49\uFF09\uFF0C\u4E0D\u786C\u625B\u3002"
    ].join("\n")
  }
};
function parseRouteRef(ref) {
  if (typeof ref !== "string") return void 0;
  const at = ref.indexOf("/");
  if (at <= 0 || at === ref.length - 1) return void 0;
  const provider = ref.slice(0, at).trim();
  const model = ref.slice(at + 1).trim();
  if (provider === "" || model === "") return void 0;
  return { provider, model };
}

// lib/usage-contract.js
var USAGE_REMOTE_PACKAGE = "dsh-rolegroup";
var USAGE_CONTRIBUTION_PACKAGE = "dsh-rolegroup-usage";
var USAGE_SERVICE_KEY = "rolegroupUsage";
var USAGE_REMOTE_NAMESPACE = "rolegroupUsage";
var USAGE_REMOTE_METHOD = "read";
var USAGE_REMOTE_ENDPOINT = "rolegroupUsage/read";
var USAGE_REMOTE_ENDPOINT_ID = `${USAGE_REMOTE_PACKAGE}#${USAGE_REMOTE_ENDPOINT}`;
var USAGE_PROVIDER_IDS = Object.freeze(["opencode-go", "deepseek-account"]);
var USAGE_KINDS = Object.freeze(["usage-windows", "wallets", "unconfigured", "unsupported", "error"]);
var USAGE_WINDOW_IDS = Object.freeze(["rolling", "weekly", "monthly"]);
var USAGE_WINDOW_STATUSES = Object.freeze(["ok", "rate-limited"]);
var USAGE_WALLET_KINDS = Object.freeze(["recharge", "bonus"]);
var USAGE_UNCONFIGURED_REASONS = Object.freeze(["missing-profile", "missing-credentials"]);
var USAGE_UNSUPPORTED_REASONS = Object.freeze(["current-auth-not-queryable"]);
var USAGE_ERROR_CODES = Object.freeze([
  "invalid-key",
  "no-entitlement",
  "query-rate-limited",
  "timeout",
  "invalid-response",
  "network",
  "unavailable"
]);
var USAGE_CLIENT_METADATA_KEYS = Object.freeze(["version", "locale", "timezoneOffsetSeconds"]);
function deepFreeze(value) {
  if (value === null || typeof value !== "object" || Object.isFrozen(value)) return value;
  for (const child of Object.values(value)) deepFreeze(child);
  return Object.freeze(value);
}
function createUsageClientMetadataSchema() {
  return Object.freeze({
    parse(value) {
      if (!isValidUsageClientMetadata(value)) throw new TypeError("Invalid usage client metadata");
      return Object.freeze({
        version: value.version,
        locale: value.locale,
        timezoneOffsetSeconds: value.timezoneOffsetSeconds
      });
    }
  });
}
var USAGE_CLIENT_METADATA_CODEC = deepFreeze({
  mode: "strict",
  typeSymbol: "dsh-rolegroup/usage#UsageClientMetadata",
  create: createUsageClientMetadataSchema,
  jsonSchema: {
    type: "object",
    properties: {
      version: { type: "string", minLength: 1 },
      locale: { type: "string", minLength: 1 },
      timezoneOffsetSeconds: { type: "number" }
    },
    required: ["version", "locale", "timezoneOffsetSeconds"],
    additionalProperties: false
  }
});
var CLIENT_PARAMETER = deepFreeze({
  name: "client",
  wire: "client",
  source: "json",
  codec: USAGE_CLIENT_METADATA_CODEC,
  strictCodec: USAGE_CLIENT_METADATA_CODEC
});
var USAGE_DESCRIPTOR = deepFreeze({
  id: USAGE_REMOTE_ENDPOINT_ID,
  service: USAGE_SERVICE_KEY,
  namespace: USAGE_REMOTE_NAMESPACE,
  method: USAGE_REMOTE_METHOD,
  invocation: { kind: "direct" },
  parameters: [CLIENT_PARAMETER],
  result: { mode: "src-json" }
});
function createUsageRemoteContribution() {
  return deepFreeze({
    package: USAGE_CONTRIBUTION_PACKAGE,
    descriptors: [USAGE_DESCRIPTOR]
  });
}
function isValidUsageClientMetadata(client) {
  if (client === null || typeof client !== "object" || Array.isArray(client)) return false;
  const keys = Object.keys(client);
  if (keys.length !== USAGE_CLIENT_METADATA_KEYS.length) return false;
  if (!keys.every((key) => USAGE_CLIENT_METADATA_KEYS.includes(key))) return false;
  return typeof client.version === "string" && client.version.trim() !== "" && typeof client.locale === "string" && client.locale.trim() !== "" && typeof client.timezoneOffsetSeconds === "number" && Number.isFinite(client.timezoneOffsetSeconds);
}

// src/client/controller.js
init_stats_view();
var TEXT_FIELDS = ["provider", "model", "reasoningEffort", "persona", "summary"];
var USAGE_PROVIDER_ORDER = USAGE_PROVIDER_IDS;
var USAGE_ACCEPTED_KINDS = new Set(USAGE_KINDS.filter((kind) => kind !== "error"));
var USAGE_SAFE_MESSAGES = Object.freeze({
  "channel-unavailable": "usage channel unavailable",
  "mount-unavailable": "usage channel unavailable",
  "mount-failed": "usage channel unavailable",
  "metadata-unavailable": "usage client metadata unavailable",
  "read-error": "usage read failed",
  "invalid-key": "usage credential is invalid",
  "no-entitlement": "usage is not available for this account",
  "query-rate-limited": "usage query is rate-limited",
  timeout: "usage query timed out",
  "invalid-response": "usage response was invalid",
  network: "usage network request failed",
  unavailable: "usage data is unavailable"
});
function usageSafeError(code, fallbackCode = "read-error") {
  const safeCode = typeof code === "string" && code !== "" ? code : fallbackCode;
  const message = Object.hasOwn(USAGE_SAFE_MESSAGES, safeCode) ? USAGE_SAFE_MESSAGES[safeCode] : USAGE_SAFE_MESSAGES[fallbackCode] ?? "usage read failed";
  return Object.freeze({ code: safeCode, message });
}
function normalizeRow(row) {
  const out = {
    toolName: row.toolName,
    provider: String(row.provider ?? "").trim(),
    model: String(row.model ?? "").trim()
  };
  for (const field of ["reasoningEffort", "persona", "summary"]) {
    const value = row[field];
    if (typeof value === "string" && value.trim() !== "") out[field] = value.trim();
  }
  if (Array.isArray(row.fallbackModels)) {
    out.fallbackModels = [...row.fallbackModels];
  }
  if (row.teamCompatible === true) out.teamCompatible = true;
  return out;
}
function clonePlainCatalog(value) {
  if (Array.isArray(value)) return value.map(clonePlainCatalog);
  if (value !== null && typeof value === "object") {
    const out = {};
    for (const [key, child] of Object.entries(value)) out[key] = clonePlainCatalog(child);
    return out;
  }
  return value;
}
function deepFreezeCatalog(value) {
  if (value === null || typeof value !== "object" || Object.isFrozen(value)) return value;
  for (const child of Object.values(value)) deepFreezeCatalog(child);
  return Object.freeze(value);
}
function catalogFailureId(failure) {
  if (typeof failure === "string") return failure;
  return typeof failure?.id === "string" ? failure.id : void 0;
}
function makeCatalogSnapshot(response, prior) {
  const value = response?.value ?? {};
  const confirmedGroups = clonePlainCatalog(Array.isArray(value.groups) ? value.groups : []);
  const failures = clonePlainCatalog(Array.isArray(value.failures) ? value.failures : []);
  const seen = new Set(confirmedGroups.map((group) => group?.id));
  const carried = [];
  for (const failure of failures) {
    const id = catalogFailureId(failure);
    if (id === void 0 || seen.has(id)) continue;
    const priorGroup = prior?.groups?.find((group) => group.id === id);
    if (priorGroup === void 0) continue;
    seen.add(id);
    carried.push(clonePlainCatalog(priorGroup));
  }
  return deepFreezeCatalog({
    groups: [...confirmedGroups, ...carried],
    default: value.default === void 0 ? void 0 : clonePlainCatalog(value.default),
    failures,
    partial: failures.length > 0,
    updatedAt: (/* @__PURE__ */ new Date()).toISOString()
  });
}
function fillBuiltinRows(panelRows) {
  const remaining = new Map(panelRows.map((row) => [row.toolName, row]));
  const out = [];
  for (const [toolName, role] of Object.entries(DEFAULT_ROLES)) {
    const existing = remaining.get(toolName);
    if (existing !== void 0) {
      remaining.delete(toolName);
      const hasChain = Array.isArray(existing.fallbackModels);
      const builtinChain = Array.isArray(role.fallbackModels) ? role.fallbackModels : [];
      out.push(!hasChain && builtinChain.length > 0 ? { ...existing, fallbackModels: [...builtinChain] } : existing);
      continue;
    }
    out.push({
      toolName,
      provider: role.provider,
      model: role.model,
      ...Array.isArray(role.fallbackModels) && role.fallbackModels.length > 0 ? { fallbackModels: [...role.fallbackModels] } : {},
      persona: role.persona,
      summary: role.summary
    });
  }
  for (const extra of remaining.values()) out.push(extra);
  return out;
}
var serializeRows = (rows) => JSON.stringify(rows.map(normalizeRow));
function scopeRoleContent(snapshot) {
  const value = snapshot?.value;
  return JSON.stringify({
    enabled: value?.enabled === true,
    roles: Array.isArray(value?.roles) ? value.roles : []
  });
}
function invalidFieldsOf(row, allowedEfforts) {
  const fields = [];
  if (!TOOL_NAME_RE.test(row.toolName ?? "")) fields.push("toolName");
  if (String(row.provider ?? "").trim() === "") fields.push("provider");
  if (String(row.model ?? "").trim() === "") fields.push("model");
  const effort = String(row.reasoningEffort ?? "").trim();
  if (effort !== "" && allowedEfforts !== void 0 && !allowedEfforts.includes(effort)) fields.push("reasoningEffort");
  return fields;
}
function createSnapshotStore(getProjection, onFirstSubscribe, onLastUnsubscribe) {
  let snapshot = getProjection();
  const listeners = /* @__PURE__ */ new Set();
  return {
    getSnapshot: () => snapshot,
    publish() {
      snapshot = getProjection();
      for (const cb of [...listeners]) cb();
    },
    subscribe(cb) {
      const wasEmpty = listeners.size === 0;
      listeners.add(cb);
      if (wasEmpty) onFirstSubscribe();
      return () => {
        const removed = listeners.delete(cb);
        if (removed && listeners.size === 0) onLastUnsubscribe?.();
      };
    },
    clear() {
      listeners.clear();
    }
  };
}
var RolegroupCardController = class {
  /** @param scope `ctx.configForms.get('dsh-rolegroup')`（面：getSnapshot/subscribe/mutate/unset）  @param ctx 浏览器插件 ctx（remote.models） */
  constructor(scope, ctx, options = {}) {
    this.scope = scope;
    this.ctx = ctx;
    this.options = options;
    this.drafts = void 0;
    this.draftRevision = void 0;
    this.draftBaselineByName = /* @__PURE__ */ new Map();
    this.draftOriginByRow = /* @__PURE__ */ new WeakMap();
    this.selectedToolName = this.effectiveRows()[0]?.toolName ?? null;
    this.focusToolName = null;
    this.saving = false;
    this.failed = false;
    this.failureKind = null;
    this.succeeded = false;
    this.conflicted = false;
    this.lastGoodCatalog = null;
    this.catalogStatus = "stale";
    this.catalogError = null;
    this.catalogInvalidation = 0;
    this.catalogGoodInvalidation = 0;
    this.catalogGeneration = 0;
    this.catalogVisible = false;
    this.catalogRefreshScheduled = false;
    this.catalogRequestPending = false;
    this.catalogRequestInvalidation = 0;
    this.catalogEventFailures = Object.freeze([]);
    this.lastScopeRoleContent = scopeRoleContent(this.scope.getSnapshot());
    this.saveGeneration = 0;
    this.disposed = false;
    this.statsByName = /* @__PURE__ */ new Map();
    this.statsStatus = "idle";
    this.statsError = null;
    this.statsEpoch = null;
    this.statsEffectiveRoutes = [];
    this.statsUpdatedAt = null;
    this.statsReader = void 0;
    this.statsGeneration = 0;
    this.statsActive = false;
    this.statsScopeRevision = this.scope.getSnapshot().revision;
    this.usageReader = void 0;
    this.modelSettingsNavigator = void 0;
    this.usageEnabled = this.scope.getSnapshot().value?.usageEnabled === true;
    this.usageActive = false;
    this.usageGeneration = 0;
    this.usageStatus = "idle";
    this.usageError = null;
    this.usageByProvider = /* @__PURE__ */ new Map();
    this.usageProviderErrors = /* @__PURE__ */ new Map();
    this.usageStaleProviders = /* @__PURE__ */ new Set();
    this.store = createSnapshotStore(
      () => this.projection(),
      // 可见性由 snapshot store 订阅者唯一决定；首次展开才懒加载，隐藏期只 stale 不请求。
      () => this.onFirstCatalogSubscriber(),
      () => {
        this.catalogVisible = false;
      }
    );
    this.unsubscribeScope = scope.subscribe(() => this.onScopeChange());
  }
  /** 组件面：快照 store + 全部动作（§2.4 逐字签名）。 */
  inject() {
    return {
      hooks: { rolegroupCard: { getSnapshot: () => this.store.getSnapshot(), subscribe: (cb) => this.store.subscribe(cb) } },
      editRole: (toolName, field, text) => this.editRole(toolName, field, text),
      selectRole: (toolName) => this.selectRole(toolName),
      addRole: () => this.addRole(),
      removeRole: (toolName) => this.removeRole(toolName),
      save: () => this.save(),
      discard: () => this.discard(),
      restoreOfficial: () => this.restoreOfficial(),
      retryCatalog: () => this.retryCatalog(),
      fillUnavailableRoutes: () => this.fillUnavailableRoutes(),
      setStatsActive: (active) => this.setStatsActive(active),
      refreshStats: () => this.refreshStats(),
      setUsageEnabled: (enabled) => this.setUsageEnabled(enabled),
      setUsageActive: (active) => this.setUsageActive(active),
      refreshUsage: () => this.refreshUsage(),
      onOpenModelSettings: (provider) => this.openModelSettings(provider)
    };
  }
  /**
   * 停止观察 scope 并压制迟到的写/目录/配置结算。
   * dispose 推进 generation、清掉待执行刷新；之后成功/失败/partial 都不再 publish，
   * 也不触碰草稿、选择修复、fallbackModels 或路由绑定。
   */
  dispose() {
    this.disposed = true;
    this.saveGeneration += 1;
    this.catalogGeneration += 1;
    this.catalogRefreshScheduled = false;
    this.catalogVisible = false;
    this.catalogRequestPending = false;
    this.statsGeneration += 1;
    this.statsActive = false;
    this.usageGeneration += 1;
    this.usageActive = false;
    this.modelSettingsNavigator = void 0;
    this.unsubscribeScope?.();
    this.store.clear();
  }
  /** 首次订阅（面板可见）：仅 stale/error/无 last-good 时懒加载；fresh 重进不重拉。 */
  onFirstCatalogSubscriber() {
    if (this.disposed) return;
    this.catalogVisible = true;
    if (this.succeeded) {
      this.succeeded = false;
      this.publish();
    }
    if (this.catalogRefreshScheduled) return;
    if (this.catalogRequestPending) {
      if (this.catalogRequestInvalidation !== this.catalogInvalidation) this.scheduleCatalogRefresh();
      return;
    }
    if (this.lastGoodCatalog === null) {
      void this.startCatalogRefresh();
      return;
    }
    if (this.catalogStatus === "fresh") return;
    void this.startCatalogRefresh();
  }
  // --- 读取面 ---
  /** host 侧 `enabled` 位：true = 本面板接管生效表。 */
  isTakeover() {
    return this.scope.getSnapshot().value?.enabled === true;
  }
  /**
   * 当前生效行（未被草稿覆盖时的基准）。
   * 面板已接管时用 settings 层的 roles；否则恒用内置表
   * （客户端已打包 DEFAULT_ROLES，不请求宿主）。
   */
  effectiveRows() {
    const snapshot = this.scope.getSnapshot();
    const panelRows = Array.isArray(snapshot.value?.roles) ? snapshot.value.roles : [];
    if (snapshot.value?.enabled === true) return fillBuiltinRows(panelRows);
    return fillBuiltinRows([]);
  }
  draftRows() {
    return [...this.drafts?.values() ?? []];
  }
  isDirty() {
    return this.drafts !== void 0 && serializeRows(this.draftRows()) !== serializeRows(this.effectiveRows());
  }
  beginDraft() {
    if (this.drafts === void 0) {
      const snapshot = this.scope.getSnapshot();
      this.drafts = /* @__PURE__ */ new Map();
      this.draftBaselineByName = /* @__PURE__ */ new Map();
      this.draftOriginByRow = /* @__PURE__ */ new WeakMap();
      for (const row of this.effectiveRows()) {
        const draft = { ...row };
        this.drafts.set(row.toolName, draft);
        this.draftBaselineByName.set(row.toolName, JSON.stringify(normalizeRow(row)));
        this.draftOriginByRow.set(draft, row.toolName);
      }
      this.draftRevision = snapshot.revision;
    }
    return this.drafts;
  }
  clearDraft() {
    this.drafts = void 0;
    this.draftRevision = void 0;
    this.draftBaselineByName = /* @__PURE__ */ new Map();
    this.draftOriginByRow = /* @__PURE__ */ new WeakMap();
    this.failed = false;
    this.failureKind = null;
    this.conflicted = false;
  }
  visibleRows() {
    return this.drafts !== void 0 ? this.draftRows() : this.effectiveRows();
  }
  repairSelection(rows = this.visibleRows()) {
    if (!rows.some((row) => row.toolName === this.selectedToolName)) {
      this.selectedToolName = rows[0]?.toolName ?? null;
    }
  }
  selectRole(toolName) {
    if (this.disposed || this.saving) return;
    if (!this.visibleRows().some((row) => row.toolName === toolName)) return;
    this.selectedToolName = toolName;
    this.focusToolName = null;
    this.publish();
  }
  dirtyRoleCount(rows) {
    if (this.drafts === void 0) return 0;
    const survivingOrigins = /* @__PURE__ */ new Set();
    let count = 0;
    for (const row of rows) {
      const origin = this.draftOriginByRow.get(row);
      if (origin === null) {
        count += 1;
        continue;
      }
      if (origin === void 0) continue;
      survivingOrigins.add(origin);
      if (JSON.stringify(normalizeRow(row)) !== this.draftBaselineByName.get(origin)) count += 1;
    }
    for (const originalName of this.draftBaselineByName.keys()) {
      if (!survivingOrigins.has(originalName)) count += 1;
    }
    return count;
  }
  editable() {
    const snapshot = this.scope.getSnapshot();
    if (this.disposed || this.saving || snapshot.status !== "ready" || snapshot.writable !== true) return false;
    return true;
  }
  markEdited() {
    this.succeeded = false;
    if (!this.conflicted) {
      this.failed = false;
      this.failureKind = null;
    }
  }
  publish() {
    this.store.publish();
  }
  setStatsChannel(reader) {
    if (this.disposed) return;
    this.statsReader = reader;
    this.statsStatus = "ready";
    this.statsError = null;
    this.publish();
    if (this.statsActive) void this.refreshStats();
  }
  setStatsChannelUnavailable(code, message = code) {
    if (this.disposed) return;
    this.statsGeneration += 1;
    this.statsReader = void 0;
    this.statsStatus = "unavailable";
    this.statsError = Object.freeze({ code, message });
    this.publish();
  }
  setStatsActive(active) {
    if (this.disposed) return;
    const next = active === true;
    const changed = next !== this.statsActive;
    this.statsActive = next;
    if (!next && changed) this.statsGeneration += 1;
    this.publish();
    if (next && changed) void this.refreshStats();
  }
  async refreshStats() {
    if (this.disposed || !this.statsActive) return;
    const generation = ++this.statsGeneration;
    const reader = this.statsReader;
    if (reader === void 0) {
      if (this.statsStatus !== "unavailable") {
        this.statsStatus = "unavailable";
        this.statsError = Object.freeze({ code: "channel-unavailable", message: "stats channel unavailable" });
      }
      this.publish();
      return;
    }
    this.statsStatus = "loading";
    this.statsError = null;
    this.publish();
    try {
      const response = await reader();
      if (generation !== this.statsGeneration || this.disposed || !this.statsActive) return;
      if (response?.ok === true && response.value !== null && typeof response.value === "object") {
        const payload = response.value;
        this.statsByName = new Map((Array.isArray(payload.roles) ? payload.roles : []).map((role) => [role.toolName, role]));
        this.statsEpoch = payload.statsEpoch ?? null;
        this.statsEffectiveRoutes = Array.isArray(payload.effectiveRoutes) ? [...payload.effectiveRoutes] : [];
        this.statsUpdatedAt = payload.updatedAt ?? null;
        this.statsStatus = "ready";
        this.statsError = null;
      } else {
        const error = response?.error ?? { code: "read-error", message: "stats read failed" };
        this.statsStatus = "error";
        this.statsError = Object.freeze({
          code: error?.code ?? "read-error",
          message: error?.message ?? String(error)
        });
      }
    } catch (error) {
      if (generation !== this.statsGeneration || this.disposed || !this.statsActive) return;
      this.statsStatus = "error";
      this.statsError = Object.freeze({
        code: error?.code ?? "read-error",
        message: error?.message ?? String(error)
      });
    }
    this.publish();
  }
  // --- 额度与余额：Config 开关、active 门槛、per-provider last-good（design D5/D7） ---
  /** 宿主 settings.notice 桥提供的 openSettings；缺席时视图仅显示配置说明。 */
  setModelSettingsNavigator(navigator) {
    if (this.disposed) return;
    this.modelSettingsNavigator = typeof navigator === "function" ? navigator : void 0;
    this.publish();
  }
  openModelSettings(provider) {
    if (this.disposed || this.modelSettingsNavigator === void 0) return;
    const sectionId = provider === "opencode-go" ? "models" : provider === "deepseek-account" ? "account" : void 0;
    if (sectionId !== void 0) this.modelSettingsNavigator(sectionId);
  }
  /** 注入独立 usage reader；mount 本身不得 read，即使 enabled/active 已为 true。 */
  setUsageChannel(reader) {
    if (this.disposed) return;
    this.usageReader = reader;
    if (this.usageStatus === "unavailable") {
      this.usageStatus = "idle";
      this.usageError = null;
    }
    this.publish();
  }
  setUsageChannelUnavailable(code = "channel-unavailable") {
    if (this.disposed) return;
    this.usageGeneration += 1;
    this.usageReader = void 0;
    this.usageStatus = "unavailable";
    this.usageError = usageSafeError(code, "channel-unavailable");
    this.usageProviderErrors.clear();
    for (const provider of this.usageByProvider.keys()) this.usageStaleProviders.add(provider);
    this.publish();
  }
  /** 清理本次插件挂载的 reader（卸载 effect）；作废在飞请求且不保留闭包引用。 */
  clearUsageChannel() {
    if (this.disposed) return;
    this.usageReader = void 0;
    this.usageGeneration += 1;
    if (this.usageStatus === "loading") this.usageStatus = "idle";
    this.publish();
  }
  /** 把插件级布尔偏好写回 settings；写失败时回退本次本地切换，不伪造已保存。 */
  persistUsageEnabled(next) {
    if (typeof this.scope?.mutate !== "function") return;
    const revision = this.scope.getSnapshot().revision;
    const revert = () => {
      if (!this.disposed && this.usageEnabled === next) {
        this.usageEnabled = !next;
        this.publish();
      }
    };
    try {
      const pending = this.scope.mutate([{ op: "set", path: ["usageEnabled"], value: next }], revision);
      Promise.resolve(pending).then(() => {
        if (this.disposed) return;
        const actual = this.scope.getSnapshot().value?.usageEnabled === true;
        if (actual !== this.usageEnabled) {
          this.usageEnabled = actual;
          this.publish();
        }
      }, revert);
    } catch {
      revert();
    }
  }
  /**
   * 总开关是插件级持久偏好：关闭递增 generation、立即隐藏公开数值并让迟到结果失效；
   * 私有 last-good 保留但不发布。new controller 从 settings 读取偏好，active 门槛始终不变。
   */
  setUsageEnabled(enabled) {
    if (this.disposed) return;
    const next = enabled === true;
    if (next === this.usageEnabled) return;
    this.usageEnabled = next;
    this.persistUsageEnabled(next);
    if (!next) {
      this.usageGeneration += 1;
      this.usageStatus = "idle";
      this.usageError = null;
      this.usageProviderErrors.clear();
      this.publish();
      return;
    }
    if (this.usageActive && this.usageReader !== void 0) {
      void this.refreshUsage();
      return;
    }
    this.publish();
  }
  /**
   * usage tab 活跃位：离开必须 active=false、作废旧代并隐藏公开数值；
   * 返回且 enabled&&reader 存在时发起新一代查询；enabled 保留也不得绕过 active 门槛。
   */
  setUsageActive(active) {
    if (this.disposed) return;
    const next = active === true;
    if (next === this.usageActive) return;
    this.usageActive = next;
    if (!next) {
      this.usageGeneration += 1;
      if (this.usageStatus === "loading") this.usageStatus = "idle";
      this.usageProviderErrors.clear();
      this.publish();
      return;
    }
    if (this.usageEnabled && this.usageReader !== void 0) {
      void this.refreshUsage();
      return;
    }
    this.publish();
  }
  usageStillCurrent(generation) {
    return generation === this.usageGeneration && !this.disposed && this.usageEnabled && this.usageActive;
  }
  failUsageRead(code) {
    const safeCode = typeof code === "string" && code !== "" ? code : "read-error";
    this.usageStatus = safeCode === "channel-unavailable" || safeCode === "mount-unavailable" || safeCode === "mount-failed" ? "unavailable" : "error";
    this.usageError = usageSafeError(safeCode);
    for (const provider of this.usageByProvider.keys()) this.usageStaleProviders.add(provider);
    this.publish();
  }
  mergeUsagePayload(providers) {
    const present = /* @__PURE__ */ new Set();
    for (const entry of providers) {
      if (entry === null || typeof entry !== "object" || Array.isArray(entry)) continue;
      if (!USAGE_PROVIDER_ORDER.includes(entry.provider)) continue;
      const provider = entry.provider;
      present.add(provider);
      if (entry.kind === "error") {
        const code = typeof entry.error?.code === "string" && entry.error.code !== "" ? entry.error.code : "unavailable";
        this.usageProviderErrors.set(provider, {
          provider,
          kind: "error",
          ...typeof entry.queriedAt === "string" ? { queriedAt: entry.queriedAt } : {},
          error: usageSafeError(code)
        });
        if (this.usageByProvider.has(provider)) {
          this.usageStaleProviders.add(provider);
        } else {
          this.usageStaleProviders.delete(provider);
        }
        continue;
      }
      if (!USAGE_ACCEPTED_KINDS.has(entry.kind)) continue;
      this.usageByProvider.set(provider, clonePlainCatalog(entry));
      this.usageProviderErrors.delete(provider);
      this.usageStaleProviders.delete(provider);
    }
    for (const provider of USAGE_PROVIDER_ORDER) {
      if (!present.has(provider) && this.usageByProvider.has(provider)) {
        this.usageStaleProviders.add(provider);
      }
    }
  }
  /**
   * 主动读取只允许 enabled && active && reader && !disposed；关闭/离开/未激活/未开开关均零 RPC。
   * 返回的 response 只有当前 generation 且仍满足门槛才可更新 last-good/stale/error 并发布。
   */
  async refreshUsage() {
    if (this.disposed || !this.usageEnabled || !this.usageActive) return;
    const reader = this.usageReader;
    if (typeof reader !== "function") {
      this.usageGeneration += 1;
      this.usageStatus = "unavailable";
      this.usageError = usageSafeError("channel-unavailable");
      this.publish();
      return;
    }
    const generation = ++this.usageGeneration;
    this.usageStatus = "loading";
    this.usageError = null;
    this.publish();
    let response;
    try {
      response = await reader();
    } catch {
      if (!this.usageStillCurrent(generation)) return;
      this.failUsageRead("read-error");
      return;
    }
    if (!this.usageStillCurrent(generation)) return;
    if (response?.ok !== true || response.value === null || typeof response.value !== "object" || Array.isArray(response.value) || !Array.isArray(response.value.providers)) {
      const code = typeof response?.error?.code === "string" && response.error.code !== "" ? response.error.code : "read-error";
      this.failUsageRead(code);
      return;
    }
    this.mergeUsagePayload(response.value.providers);
    this.usageStatus = "ready";
    this.usageError = null;
    this.publish();
  }
  /** provider 关联集合只从 effectiveRows 主路由与每条 fallbackModels 解析，不看未保存草稿。 */
  usageRoleRelatedProviders() {
    const related = /* @__PURE__ */ new Set();
    let rows = [];
    try {
      rows = this.effectiveRows();
    } catch {
      rows = [];
    }
    for (const row of rows) {
      const provider = typeof row.provider === "string" ? row.provider.trim() : "";
      if (provider !== "") related.add(provider);
      if (Array.isArray(row.fallbackModels)) {
        for (const ref of row.fallbackModels) {
          const parsed = parseRouteRef(ref);
          if (parsed !== void 0) related.add(parsed.provider);
        }
      }
    }
    return related;
  }
  usageProviderItems() {
    if (!this.usageEnabled || !this.usageActive) return [];
    const related = this.usageRoleRelatedProviders();
    const items = [];
    for (const provider of USAGE_PROVIDER_ORDER) {
      const accepted = this.usageByProvider.get(provider);
      const providerError = this.usageProviderErrors.get(provider);
      const raw = accepted ?? providerError;
      if (raw === void 0) continue;
      const stale = accepted !== void 0 && (this.usageStaleProviders.has(provider) || this.usageStatus === "loading");
      items.push(Object.freeze({
        ...clonePlainCatalog(raw),
        roleRelated: related.has(provider),
        configured: raw.kind !== "unconfigured",
        collapsible: raw.kind === "unconfigured" && !related.has(provider),
        stale,
        possiblyExpired: stale,
        ...providerError?.kind === "error" ? { error: clonePlainCatalog(providerError.error) } : {}
      }));
    }
    return items;
  }
  onScopeChange() {
    if (this.disposed) return;
    const snapshot = this.scope.getSnapshot();
    const scopeRevision = snapshot.revision;
    const scopeChanged = scopeRevision !== this.statsScopeRevision;
    this.statsScopeRevision = scopeRevision;
    const nextRoleContent = scopeRoleContent(snapshot);
    const roleContentChanged = nextRoleContent !== this.lastScopeRoleContent;
    this.usageEnabled = snapshot.value?.usageEnabled === true;
    if (!this.saving && this.drafts !== void 0 && scopeRevision !== this.draftRevision) {
      if (roleContentChanged) {
        this.succeeded = false;
        if (serializeRows(this.effectiveRows()) === serializeRows(this.draftRows())) this.clearDraft();
        else {
          this.conflicted = true;
          this.failed = false;
          this.failureKind = null;
        }
      } else {
        this.draftRevision = scopeRevision;
      }
    }
    this.lastScopeRoleContent = nextRoleContent;
    if (roleContentChanged) this.repairSelection();
    if (scopeChanged && this.statsActive) void this.refreshStats();
    this.publish();
  }
  /**
   * 模型目录里该路由声明的推理档位 id 列表。
   * @returns {string[] | undefined} undefined = 目录未就绪 / 模型未知（不校验）；
   *   [] = 模型明确声明不支持推理档位。
   */
  effortsOf(provider, model) {
    if (!this.catalogActionable()) return void 0;
    if (this.catalogStaleProviderSet().has(provider)) return void 0;
    const group = this.lastGoodCatalog.groups.find((candidate) => candidate.id === provider);
    const entry = group?.models?.find((candidate) => candidate.id === model);
    if (entry === void 0) return void 0;
    const efforts = entry.reasoning?.efforts;
    return Array.isArray(efforts) ? efforts.map((effort) => effort.id) : [];
  }
  /** 目录就绪时，provider 不在已注册清单里的角色行（「按可用模型补齐」的作用对象）。 */
  routeGapsOf(rows) {
    if (this.lastGoodCatalog === null) return [];
    const registered = new Set(this.lastGoodCatalog.groups.map((group) => group.id));
    const failed = this.catalogStaleProviderSet();
    return rows.filter((row) => typeof row.provider === "string" && row.provider.trim() !== "" && !registered.has(row.provider) && !failed.has(row.provider)).map((row) => ({ toolName: row.toolName, provider: row.provider }));
  }
  /**
   * 一键补齐：把 provider 未注册的行改成当前可用路由。
   * 优先用部署默认路由（models.catalog.default），否则取第一个可用 provider 的第一个模型。
   * 只改草稿，用户仍需点「保存」才生效。
   */
  fillUnavailableRoutes() {
    if (!this.editable() || !this.catalogActionable()) return;
    const staleProviders = this.catalogStaleProviderSet();
    const confirmedGroups = this.lastGoodCatalog.groups.filter((group) => !staleProviders.has(group.id));
    const gaps = this.routeGapsOf(this.drafts !== void 0 ? this.draftRows() : this.effectiveRows());
    if (gaps.length === 0) return;
    const registered = new Set(confirmedGroups.map((group) => group.id));
    let target = this.lastGoodCatalog.default;
    if (target === void 0 || !registered.has(target.provider)) {
      const group = confirmedGroups.find((candidate) => (candidate.models ?? []).length > 0);
      const model = group?.models?.[0];
      target = group === void 0 || model === void 0 ? void 0 : { provider: group.id, model: model.id };
    }
    if (target === void 0) return;
    const drafts = this.beginDraft();
    for (const gap of gaps) {
      const row = drafts.get(gap.toolName);
      if (row === void 0) continue;
      row.provider = target.provider;
      row.model = target.model;
      delete row.reasoningEffort;
    }
    this.markEdited();
    this.publish();
  }
  // --- 编辑动作 ---
  editRole(toolName, field, text) {
    if (!this.editable()) return;
    if (field === "toolName") return this.renameRole(toolName, text);
    if (field === "teamCompatible") {
      if (typeof text !== "boolean") return;
      const row2 = this.beginDraft().get(toolName);
      if (row2 === void 0) return;
      if (text) row2.teamCompatible = true;
      else delete row2.teamCompatible;
      this.markEdited();
      this.publish();
      return;
    }
    if (!TEXT_FIELDS.includes(field)) return;
    const row = this.beginDraft().get(toolName);
    if (row === void 0) return;
    row[field] = text;
    if (field === "provider" || field === "model") {
      const efforts = this.effortsOf(row.provider, row.model);
      if (efforts !== void 0 && row.reasoningEffort !== void 0 && row.reasoningEffort !== "" && !efforts.includes(row.reasoningEffort)) {
        delete row.reasoningEffort;
      }
    }
    this.markEdited();
    this.publish();
  }
  renameRole(toolName, text) {
    const name = String(text ?? "").trim();
    if (name === toolName) return;
    if (!TOOL_NAME_RE.test(name) || Object.hasOwn(DEFAULT_ROLES, toolName)) return;
    const drafts = this.beginDraft();
    const row = drafts.get(toolName);
    if (row === void 0 || drafts.has(name)) return;
    row.toolName = name;
    this.drafts = new Map([...drafts.entries()].map(([key, value]) => [key === toolName ? name : key, value]));
    if (this.selectedToolName === toolName) this.selectedToolName = name;
    if (this.focusToolName === toolName) this.focusToolName = name;
    this.markEdited();
    this.publish();
  }
  addRole() {
    if (!this.editable()) return;
    const drafts = this.beginDraft();
    let index = 1;
    while (drafts.has(`role_${index}`)) index += 1;
    const toolName = `role_${index}`;
    const row = { toolName, provider: "", model: "" };
    drafts.set(toolName, row);
    this.draftOriginByRow.set(row, null);
    this.selectedToolName = toolName;
    this.focusToolName = toolName;
    this.markEdited();
    this.publish();
  }
  removeRole(toolName) {
    if (!this.editable() || Object.hasOwn(DEFAULT_ROLES, toolName)) return;
    const rows = this.visibleRows();
    const index = rows.findIndex((row) => row.toolName === toolName);
    if (index < 0) return;
    this.beginDraft().delete(toolName);
    if (this.selectedToolName === toolName) {
      const remaining = rows.filter((row) => row.toolName !== toolName);
      this.selectedToolName = (remaining[index] ?? remaining[index - 1] ?? null)?.toolName ?? null;
    }
    this.focusToolName = null;
    this.repairSelection();
    this.markEdited();
    this.publish();
  }
  discard() {
    if (this.saving || this.disposed) return;
    this.clearDraft();
    this.succeeded = false;
    this.focusToolName = null;
    this.repairSelection(this.effectiveRows());
    this.publish();
  }
  // --- 写路径 ---
  async save() {
    const snapshot = this.scope.getSnapshot();
    if (this.disposed || this.saving || snapshot.status !== "ready" || snapshot.writable !== true) return;
    if (this.drafts === void 0 || !this.isDirty()) return;
    if (this.draftRows().some((row) => invalidFieldsOf(row, this.effortsOf(row.provider, row.model)).length > 0)) {
      this.failed = true;
      this.failureKind = "validation";
      this.succeeded = false;
      this.publish();
      return;
    }
    if (snapshot.revision !== this.draftRevision) {
      this.conflicted = true;
      this.failed = false;
      this.failureKind = null;
      this.succeeded = false;
      this.publish();
      return;
    }
    const generation = this.saveGeneration;
    const revision = this.draftRevision;
    const serializedDraft = serializeRows(this.draftRows());
    const roles = this.draftRows().map(normalizeRow);
    this.saving = true;
    this.failed = false;
    this.failureKind = null;
    this.succeeded = false;
    this.conflicted = false;
    this.publish();
    try {
      await this.scope.mutate([
        { op: "set", path: ["enabled"], value: true },
        { op: "set", path: ["roles"], value: roles }
      ], revision);
    } catch (error) {
      if (generation !== this.saveGeneration || this.disposed) return;
      this.saving = false;
      const revisionDrift = this.scope.getSnapshot().revision !== revision;
      this.conflicted = error?.name === "SettingsConflictError" || revisionDrift;
      this.failed = !this.conflicted;
      this.failureKind = this.conflicted ? null : "write";
      this.repairSelection();
      this.publish();
      return;
    }
    if (generation !== this.saveGeneration || this.disposed) return;
    const landed = serializeRows(this.effectiveRows()) === serializedDraft;
    this.saving = false;
    if (landed) {
      this.clearDraft();
      this.succeeded = true;
      this.focusToolName = null;
      this.repairSelection(this.effectiveRows());
    } else {
      this.conflicted = this.scope.getSnapshot().revision !== revision;
      this.failed = !this.conflicted;
      this.failureKind = this.conflicted ? null : "write";
      this.repairSelection();
    }
    this.publish();
  }
  /**
   * 恢复官方推荐：**零覆盖**接管。
   *
   * `enabled=true` + `roles=[]` 在 `mergeRoles` 语义下等于「不做任何覆盖」→ 生效表就是内置表。
   * 不写任何模型名，所以以后内置默认变了会自动跟上，也不会因为抄写而产生过期副本。
   */
  async restoreOfficial() {
    const snapshot = this.scope.getSnapshot();
    if (this.disposed || this.saving || snapshot.status !== "ready" || snapshot.writable !== true) return;
    const generation = this.saveGeneration;
    const revision = snapshot.revision;
    this.saving = true;
    this.failed = false;
    this.failureKind = null;
    this.succeeded = false;
    this.conflicted = false;
    this.publish();
    try {
      await this.scope.mutate([
        { op: "set", path: ["enabled"], value: true },
        { op: "set", path: ["roles"], value: [] }
      ], revision);
    } catch (error) {
      if (generation !== this.saveGeneration || this.disposed) return;
      this.saving = false;
      this.conflicted = error?.name === "SettingsConflictError" || this.scope.getSnapshot().revision !== revision;
      this.failed = !this.conflicted;
      this.failureKind = this.conflicted ? null : "restore";
      this.repairSelection();
      this.publish();
      return;
    }
    if (generation !== this.saveGeneration || this.disposed) return;
    const landedSnapshot = this.scope.getSnapshot();
    const landed = landedSnapshot.value?.enabled === true && Array.isArray(landedSnapshot.value?.roles) && landedSnapshot.value.roles.length === 0;
    this.saving = false;
    if (landed) {
      this.clearDraft();
      this.succeeded = true;
      this.focusToolName = null;
      this.repairSelection(this.effectiveRows());
    } else {
      this.conflicted = landedSnapshot.revision !== revision;
      this.failed = !this.conflicted;
      this.failureKind = this.conflicted ? null : "restore";
      this.repairSelection();
    }
    this.publish();
  }
  retryCatalog() {
    if (this.disposed) return Promise.resolve();
    this.catalogRefreshScheduled = false;
    return this.startCatalogRefresh();
  }
  /** 目录是否全局新鲜且可据其进行补齐/推理硬校验（design D4）。 */
  catalogActionable() {
    if (this.disposed || this.catalogError !== null || this.lastGoodCatalog === null) return false;
    if (this.catalogStatus !== "fresh" && this.catalogStatus !== "refreshing") return false;
    return this.catalogGoodInvalidation === this.catalogInvalidation;
  }
  /** 失败/未确认 provider 名单；仅 partial failures 中的 provider 标「可能过期」。 */
  catalogStaleProviderIds() {
    const ids = [];
    for (const failure of this.lastGoodCatalog?.failures ?? []) {
      const id = catalogFailureId(failure);
      if (id !== void 0 && !ids.includes(id)) ids.push(id);
    }
    return ids;
  }
  catalogStaleProviderSet() {
    return new Set(this.catalogStaleProviderIds());
  }
  /**
   * 目录事件桥逐项注册结果：仅当所需 Remote/ctx 订阅缺席或抛错时传非空失败名单，
   * 供 UI 明确提示“自动刷新不可用”并保留手动刷新；全部成功传 []（不显示降级）。
   */
  setCatalogEventBridgeFailures(failures = []) {
    if (this.disposed) return;
    const normalized = [];
    for (const name of Array.isArray(failures) ? failures : []) {
      if (typeof name === "string" && name !== "" && !normalized.includes(name)) normalized.push(name);
    }
    const changed = normalized.length !== this.catalogEventFailures.length || normalized.some((name, index) => name !== this.catalogEventFailures[index]);
    if (!changed) return;
    this.catalogEventFailures = Object.freeze(normalized);
    this.publish();
  }
  /**
   * 通知目录失效：同步推进 invalidation、标 stale；同 tick 多个事件只合并调度一个微任务，
   * 可见且非 disposed 时即使已有请求在飞也启动一个尾随新代（design D2/D3）。
   * 隐藏时只记 stale，不发 RPC；不改 drafts/selection/fallbackModels/scope。
   */
  invalidateCatalog() {
    if (this.disposed) return;
    this.catalogInvalidation += 1;
    const alreadyStale = this.catalogStatus === "stale" && this.catalogError === null;
    this.catalogStatus = "stale";
    this.catalogError = null;
    if (!alreadyStale) this.publish();
    this.scheduleCatalogRefresh();
  }
  /** 可见时合并调度一次尾随请求；隐藏/disposed 只保留 invalidation，等待重进处理。 */
  scheduleCatalogRefresh() {
    if (this.disposed || !this.catalogVisible || this.catalogRefreshScheduled) return;
    this.catalogRefreshScheduled = true;
    queueMicrotask(() => {
      if (!this.catalogRefreshScheduled) return;
      this.catalogRefreshScheduled = false;
      if (this.disposed || !this.catalogVisible) return;
      void this.startCatalogRefresh();
    });
  }
  /**
   * 发起一轮目录 RPC：每次真正发出请求都 ++catalogGeneration 并捕获 requestInvalidation。
   * 只有 generation 仍是最新且请求覆盖全部 invalidation 的成功才可标 fresh；
   * 旧 generation 的成功/失败/partial 在结算处直接忽略（latest-wins），dispose 同样使结算无效。
   * 这里只改目录字段与投影，不调用 scope.mutate / repairSelection / 路由或备用链重写。
   */
  startCatalogRefresh() {
    if (this.disposed) return Promise.resolve();
    const generation = ++this.catalogGeneration;
    const requestInvalidation = this.catalogInvalidation;
    this.catalogRequestInvalidation = requestInvalidation;
    this.catalogRequestPending = true;
    this.catalogStatus = "refreshing";
    this.catalogError = null;
    this.publish();
    const settle = async () => {
      let response;
      try {
        response = await this.ctx.remote.models.catalog();
      } catch (error) {
        if (generation !== this.catalogGeneration || this.disposed) return;
        this.catalogRequestPending = false;
        const code2 = typeof error?.code === "string" && error.code !== "" ? error.code : "catalog-error";
        this.catalogStatus = "error";
        this.catalogError = Object.freeze({
          kind: this.lastGoodCatalog === null ? "cold" : "warm",
          code: code2
        });
        this.publish();
        if (requestInvalidation !== this.catalogInvalidation) this.scheduleCatalogRefresh();
        return;
      }
      if (generation !== this.catalogGeneration || this.disposed) return;
      this.catalogRequestPending = false;
      if (response && response.ok) {
        this.lastGoodCatalog = makeCatalogSnapshot(response, this.lastGoodCatalog);
        this.catalogError = null;
        if (requestInvalidation === this.catalogInvalidation) {
          this.catalogGoodInvalidation = requestInvalidation;
          this.catalogStatus = "fresh";
        } else {
          this.catalogStatus = "stale";
        }
        this.publish();
        if (requestInvalidation !== this.catalogInvalidation) this.scheduleCatalogRefresh();
        return;
      }
      const code = typeof response?.error?.code === "string" && response.error.code !== "" ? response.error.code : "catalog-error";
      this.catalogStatus = "error";
      this.catalogError = Object.freeze({
        kind: this.lastGoodCatalog === null ? "cold" : "warm",
        code
      });
      this.publish();
      if (requestInvalidation !== this.catalogInvalidation) this.scheduleCatalogRefresh();
    };
    return settle();
  }
  /**
   * 目录合并（对齐 C8 subagentModelCandidates）：目录内路由标 available:true；
   * 已存/草稿路由不在目录 → 保留为 available:false 的选项（不静默丢配置）。
   * 纯投影函数：只读取 lastGoodCatalog 与调用方 rows，不删除/改写草稿、绑定或备用链。
   */
  mergedGroups(rows) {
    const snapshot = this.lastGoodCatalog;
    if (snapshot === null) return [];
    const seen = /* @__PURE__ */ new Set();
    const keyOf = (provider, model) => `${provider}\0${model}`;
    const groups = snapshot.groups.map((group) => ({
      ...group,
      models: (group.models ?? []).map((model) => {
        seen.add(keyOf(group.id, model.id));
        return { ...model, available: true };
      })
    }));
    const byProvider = new Map(groups.map((group) => [group.id, group]));
    for (const row of rows) {
      const provider = String(row.provider ?? "").trim();
      const model = String(row.model ?? "").trim();
      if (provider === "" || model === "" || seen.has(keyOf(provider, model))) continue;
      seen.add(keyOf(provider, model));
      let group = byProvider.get(provider);
      if (group === void 0) {
        group = { id: provider, name: provider, models: [] };
        byProvider.set(provider, group);
        groups.push(group);
      }
      group.models.push({ id: model, name: model, available: false });
    }
    return groups;
  }
  projection() {
    const snapshot = this.scope.getSnapshot();
    const takeover = snapshot.value?.enabled === true;
    const source = this.drafts !== void 0 ? this.draftRows() : this.effectiveRows();
    const dirtyRoleCount = this.dirtyRoleCount(source);
    const rows = source.map((row) => {
      const origin = this.drafts !== void 0 ? this.draftOriginByRow.get(row) : void 0;
      const modified = this.drafts !== void 0 && (origin === null || origin !== void 0 && JSON.stringify(normalizeRow(row)) !== this.draftBaselineByName.get(origin));
      return {
        toolName: row.toolName,
        provider: row.provider ?? "",
        model: row.model ?? "",
        reasoningEffort: row.reasoningEffort ?? "",
        persona: row.persona ?? "",
        summary: row.summary ?? "",
        teamCompatible: row.teamCompatible === true,
        // 备用链随行暴露（面板不编辑它，但保存必须原样带回，见 normalizeRow）
        ...Array.isArray(row.fallbackModels) ? { fallbackModels: [...row.fallbackModels] } : {},
        isCustom: !Object.hasOwn(DEFAULT_ROLES, row.toolName),
        modified,
        invalidFields: invalidFieldsOf(row, this.effortsOf(row.provider, row.model))
      };
    });
    const selectedRow = rows.find((row) => row.toolName === this.selectedToolName) ?? null;
    const dirty = this.isDirty();
    const saveFeedback = this.saving ? "saving" : this.conflicted ? "conflict" : this.failureKind === "validation" ? "validation-error" : this.failureKind === "write" ? "write-error" : this.failureKind === "restore" ? "restore-error" : this.succeeded ? "success" : dirty ? "dirty" : "clean";
    return {
      available: snapshot.status === "ready",
      writable: snapshot.writable === true,
      /** 面板是否已接管生效表（host 侧 Config.enabled）。未接管时 rows 来自 host 快照预填，
       *  不是空表；saving 后由本面板接管。 */
      takeover,
      /** 两态：official = 跟随官方推荐（零覆盖/无配置）；custom = 面板自定义覆盖。 */
      mode: takeover && (snapshot.value?.roles ?? []).length > 0 ? "custom" : "official",
      /** 覆盖行数（面板自定义时用于状态行显示）。 */
      overrides: (snapshot.value?.roles ?? []).length,
      dirty,
      hasDrafts: this.drafts !== void 0,
      dirtyRoleCount,
      selectedToolName: selectedRow?.toolName ?? null,
      selectedRow,
      focusToolName: this.focusToolName,
      saving: this.saving,
      failed: this.failed,
      failureKind: this.failureKind,
      succeeded: this.succeeded,
      saveFeedback,
      conflicted: this.conflicted,
      rows,
      // 目录投影只读派生自 lastGoodCatalog/状态；刷新/失败/partial 都不得在这里或调用方
      // 触发 repairSelection、scope.mutate 或路由/备用链重写。
      catalog: {
        status: this.catalogStatus,
        groups: this.mergedGroups(rows),
        partial: this.lastGoodCatalog?.partial === true,
        error: this.catalogError,
        staleProviders: this.catalogStaleProviderIds(),
        hasLastGood: this.lastGoodCatalog !== null,
        actionable: this.catalogActionable(),
        autoRefreshAvailable: this.catalogEventFailures.length === 0
      },
      /** provider 未注册的行（catalog 就绪才计算）。 */
      routeGaps: this.routeGapsOf(this.drafts !== void 0 ? this.draftRows() : rows),
      basePresent: Array.isArray(snapshot.base?.roles),
      stats: Object.freeze({
        status: this.statsStatus,
        error: this.statsError,
        active: this.statsActive,
        epoch: this.statsEpoch,
        view: projectStatsView({
          effectiveRows: this.effectiveRows(),
          statsPayload: {
            version: 1,
            statsEpoch: this.statsEpoch,
            updatedAt: this.statsUpdatedAt,
            roles: [...this.statsByName.values()],
            effectiveRoutes: this.statsEffectiveRoutes
          }
        })
      }),
      // 额度/余额公开投影：关闭或离开时 providers 恒空（无数值），私有 last-good 仅在重新激活
      // 且开启后以 possiblyExpired 展示；任何刷新/切换都不触碰 rows/选择/fallbackModels/scope。
      usage: Object.freeze({
        enabled: this.usageEnabled,
        active: this.usageActive,
        status: this.usageStatus,
        error: this.usageError,
        channelAvailable: typeof this.usageReader === "function",
        modelSettingsAvailable: this.modelSettingsNavigator !== void 0,
        providers: Object.freeze(this.usageProviderItems())
      })
    };
  }
};

// src/client/locales.js
var zh = {
  title: "\u89D2\u8272\u914D\u7F6E",
  description: "\u53EF\u89C6\u5316\u7F16\u8F91\u89D2\u8272 \u2194 \u6A21\u578B\u8DEF\u7531\u3002",
  pageDescription: "\u6BCF\u4E2A\u89D2\u8272\u7ED1\u5B9A\u4E00\u4E2A\u4E3B\u6A21\u578B\uFF0C\u53EF\u914D\u7F6E\u5907\u7528\u94FE\u4E0E\u4EBA\u683C\u3002",
  roleUnit: "\u89D2\u8272",
  providerCount: "\u4E2A\u63D0\u4F9B\u65B9",
  modelCount: "\u4E2A\u6A21\u578B",
  fallbacksShort: "\u5907\u7528",
  backToList: "\u5168\u90E8\u89D2\u8272",
  roleCardsAria: "\u6309\u63D0\u4F9B\u65B9\u5206\u7EC4\u7684\u89D2\u8272\u5361\u7247",
  routeLabel: "\u5F53\u524D\u4E3B\u8DEF\u7531",
  cardsEmptyHint: "\u4ECE\u4E0B\u65B9\u65B0\u589E\u89D2\u8272\uFF0C\u518D\u7F16\u8F91\u4E3B\u8DEF\u7531\u4E0E\u804C\u8D23\u3002",
  deleteRoleHint: "\u5220\u9664\u8FD9\u4E2A\u81EA\u5B9A\u4E49\u89D2\u8272\uFF1B\u4FDD\u5B58\u540E\u751F\u6548",
  customRole: "\u81EA\u5B9A\u4E49\u89D2\u8272",
  modified: "\u5DF2\u4FEE\u6539",
  statusNeedsCorrect: "\u9700\u4FEE\u6B63",
  statusOutOfCatalog: "\u76EE\u5F55\u5916",
  unconfiguredGroup: "\u672A\u914D\u7F6E",
  dirtyBadge: "\u672A\u4FDD\u5B58",
  save: "\u4FDD\u5B58",
  discard: "\u653E\u5F03",
  restoreOfficial: "\u6062\u590D\u5B98\u65B9\u63A8\u8350",
  addRole: "\u65B0\u589E\u89D2\u8272",
  removeRole: "\u5220\u9664\u89D2\u8272",
  retryCatalog: "\u91CD\u8BD5",
  routeGapNotice: "\u4E2A\u89D2\u8272\u7684 provider \u5728\u672C\u673A\u672A\u6CE8\u518C\uFF0C\u4FDD\u5B58\u540E\u4E0D\u4F1A\u751F\u6548",
  fillRoutes: "\u6309\u5F53\u524D\u53EF\u7528\u6A21\u578B\u8865\u9F50",
  fieldToolName: "\u5DE5\u5177\u540D",
  fieldProvider: "\u63D0\u4F9B\u65B9",
  fieldModel: "\u6A21\u578B",
  fieldReasoningEffort: "\u63A8\u7406\u6863\u4F4D",
  fieldTeamCompatible: "Team \u517C\u5BB9",
  teamCompatibleHelp: "\u9ED8\u8BA4\u5173\u95ED\uFF1B\u4EC5\u89D2\u8272\u9700\u8981 Team \u6D88\u606F\u6216\u5171\u4EAB\u4EFB\u52A1\u65F6\u5F00\u542F\u3002\u5171\u4EAB\u4EFB\u52A1\u5DE5\u5177\u4EC5\u5728\u6839\u4F1A\u8BDD Team mode \u51FA\u73B0\uFF1B\u4FDD\u5B58\u540E\u65B0\u4F1A\u8BDD\u751F\u6548\u3002\u9ED8\u8BA4 Agent \u9884\u8BBE\u7F3A control \u65F6\uFF0C\u8BE5\u89D2\u8272\u6CE8\u518C\u5931\u8D25\uFF0C\u53EF\u7528 /rolegroup doctor \u548C\u65E5\u5FD7\u6392\u969C\u3002",
  teamCompatibleShort: "\u4EC5\u9700 Team \u6D88\u606F\u6216\u5171\u4EAB\u4EFB\u52A1\u65F6\u5F00\u542F",
  teamCompatibleWhy: "\u4EC0\u4E48\u65F6\u5019\u9700\u8981\u5F00\u542F\uFF1F",
  reasoningEffortDefault: "\u9ED8\u8BA4",
  reasoningEffortUnsupported: "\u8BE5\u6A21\u578B\u4E0D\u652F\u6301\u63A8\u7406\u6863\u4F4D",
  modelUnavailable: "\u6A21\u578B\u4E0D\u53EF\u7528",
  fieldPersona: "\u4EBA\u683C\u8BBE\u5B9A",
  fieldSummary: "\u804C\u8D23\u6458\u8981",
  roleCount: "\u4E2A\u89D2\u8272",
  roleBuiltin: "\u5185\u7F6E\u89D2\u8272",
  roleCustom: "\u81EA\u5B9A\u4E49\u89D2\u8272",
  modifiedBadge: "\u5DF2\u4FEE\u6539",
  selectRole: "\u9009\u62E9\u89D2\u8272",
  dirtyRoles: "\u4E2A\u89D2\u8272\u6709\u672A\u4FDD\u5B58\u4FEE\u6539",
  dirtyRoleOne: "1 \u4E2A\u89D2\u8272\u6709\u672A\u4FDD\u5B58\u4FEE\u6539",
  unsavedCount: "\u4E2A\u89D2\u8272\u6709\u672A\u4FDD\u5B58\u4FEE\u6539",
  advancedHeading: "\u9AD8\u7EA7\u8BBE\u7F6E",
  advancedSummary: "\u5907\u7528\u8DEF\u7531\u3001Team \u517C\u5BB9\u3001\u4EBA\u683C\u8BBE\u5B9A\u3001\u5DE5\u5177\u540D",
  aboutHeading: "\u9AD8\u7EA7\u4E0E\u5173\u4E8E",
  sectionIdentity: "\u57FA\u672C\u4FE1\u606F",
  sectionRouting: "\u4E3B\u8DEF\u7531",
  sectionSummary: "\u804C\u8D23",
  sectionFallback: "\u5907\u7528\u8DEF\u7531",
  sectionPersona: "\u4EBA\u683C\u8BBE\u5B9A",
  fallbackReadOnly: "\u6309\u914D\u7F6E\u987A\u5E8F\u53EA\u8BFB\u5C55\u793A\uFF1B\u8FD9\u4E9B\u914D\u7F6E\u4E0D\u4EE3\u8868\u8FD0\u884C\u671F\u5B9E\u9645\u8DEF\u7531\u3002",
  fallbackEmpty: "\u672A\u914D\u7F6E\u5907\u7528\u8DEF\u7531\u3002",
  noFallback: "\u65E0\u5907\u7528\u8DEF\u7531\u3002",
  fallbackReadonlyTag: "\u53EA\u8BFB",
  builtinNameReadonly: "\u5185\u7F6E\u540D\u53EA\u8BFB",
  restoreOfficialHint: "\u6E05\u7A7A\u9762\u677F\u8986\u76D6\u4E0E\u672A\u4FDD\u5B58\u4FEE\u6539\uFF0C\u56DE\u5230\u5185\u7F6E\u8868",
  toolNameHelp: "\u81EA\u5B9A\u4E49\u89D2\u8272\u4F7F\u7528\u5408\u6CD5\u4E14\u552F\u4E00\u7684\u5DE5\u5177\u540D\uFF1B\u5185\u7F6E\u5DE5\u5177\u540D\u53EA\u8BFB\u3002",
  catalogReadyRoute: "\u5019\u9009\u6765\u81EA\u5DF2\u52A0\u8F7D\u7684\u6A21\u578B\u76EE\u5F55\uFF1B\u76EE\u5F55\u5916\u65E7\u503C\u4ECD\u4FDD\u7559\u3002",
  catalogTextRoute: "\u6A21\u578B\u76EE\u5F55\u672A\u5C31\u7EEA\uFF0C\u53EF\u76F4\u63A5\u8F93\u5165 provider \u548C\u6A21\u578B\u3002",
  fieldToolNameError: "\u5DE5\u5177\u540D\u987B\u5408\u6CD5\u4E14\u4E0D\u4E0E\u5176\u4ED6\u89D2\u8272\u91CD\u590D\u3002",
  fieldProviderError: "\u8BF7\u9009\u62E9\u6216\u8F93\u5165 provider\u3002",
  fieldModelError: "\u8BF7\u9009\u62E9\u6216\u8F93\u5165\u6A21\u578B\u3002",
  fieldReasoningEffortError: "\u8BE5\u6A21\u578B\u4E0D\u652F\u6301\u8FD9\u4E2A\u63A8\u7406\u6863\u4F4D\uFF0C\u8BF7\u53E6\u9009\u6216\u6E05\u7A7A\u3002",
  statusSaving: "\u6B63\u5728\u4FDD\u5B58\u2026",
  statusSuccess: "\u4FDD\u5B58\u6210\u529F\u3002",
  statusClean: "\u6CA1\u6709\u672A\u4FDD\u5B58\u4FEE\u6539\uFF1B\u6539\u4EFB\u610F\u5B57\u6BB5\u540E\u53EF\u4FDD\u5B58\u3002",
  statusDirty: "\u6709\u672A\u4FDD\u5B58\u4FEE\u6539\u3002",
  validationFailed: "\u4FDD\u5B58\u524D\u8BF7\u4FEE\u6B63\u6807\u7EA2\u5B57\u6BB5\uFF1B\u8349\u7A3F\u5DF2\u4FDD\u7559\u3002",
  writeFailed: "\u5199\u5165\u5931\u8D25\uFF1B\u8349\u7A3F\u5DF2\u4FDD\u7559\uFF0C\u8BF7\u91CD\u8BD5\u3002",
  restoreFailed: "\u6062\u590D\u5B98\u65B9\u63A8\u8350\u5931\u8D25\uFF1B\u8349\u7A3F\u5DF2\u4FDD\u7559\uFF0C\u8BF7\u91CD\u8BD5\u3002",
  notWritable: "\u5F53\u524D\u8BBE\u7F6E\u4E0D\u53EF\u5199\uFF1B\u8349\u7A3F\u4ECD\u4FDD\u7559\u5728\u672C\u9875\u3002",
  github: "GitHub",
  githubAria: "\u5728 GitHub \u4E0A\u6253\u5F00 dsh-rolegroup \u4ED3\u5E93",
  liveHint: "\u4FDD\u5B58\u540E\u65B0\u4F1A\u8BDD\u751F\u6548\uFF0C\u8FDB\u884C\u4E2D\u7684\u4F1A\u8BDD\u4E0D\u53D7\u5F71\u54CD",
  conflicted: "\u914D\u7F6E\u5DF2\u5728\u522B\u5904\u4FEE\u6539\uFF1B\u8349\u7A3F\u5DF2\u4FDD\u7559\uFF0C\u8BF7\u653E\u5F03\u8349\u7A3F\u540E\u91CD\u8BD5",
  catalogLoading: "\u6B63\u5728\u62C9\u53D6\u6A21\u578B\u76EE\u5F55\u2026",
  catalogError: "\u6A21\u578B\u76EE\u5F55\u62C9\u53D6\u5931\u8D25",
  catalogPartial: "\u90E8\u5206\u63D0\u4F9B\u65B9\u4E0D\u53EF\u7528\uFF0C\u5019\u9009\u53EF\u80FD\u4E0D\u5B8C\u6574",
  catalogRefresh: "\u5237\u65B0\u76EE\u5F55",
  catalogRefreshing: "\u5237\u65B0\u4E2D\u2026",
  catalogRefreshAria: "\u624B\u52A8\u5237\u65B0\u6A21\u578B\u76EE\u5F55",
  catalogPossiblyExpired: "\u6A21\u578B\u76EE\u5F55\u53EF\u80FD\u5DF2\u8FC7\u671F\uFF1B\u5F53\u524D\u663E\u793A\u4E0A\u6B21\u6210\u529F\u7ED3\u679C\uFF0C\u8BF7\u624B\u52A8\u5237\u65B0\u3002",
  catalogWarmError: "\u6A21\u578B\u76EE\u5F55\u5237\u65B0\u5931\u8D25\uFF1B\u7EE7\u7EED\u663E\u793A\u4E0A\u6B21\u6210\u529F\u7ED3\u679C\uFF0C\u53EF\u80FD\u5DF2\u8FC7\u671F\u3002",
  catalogProviderStale: "\u63D0\u4F9B\u65B9 {provider} \u7684\u6A21\u578B\u76EE\u5F55\u53EF\u80FD\u5DF2\u8FC7\u671F\uFF0C\u6CBF\u7528\u4E0A\u6B21\u4FE1\u606F\u3002",
  catalogAutoRefreshUnavailable: "\u81EA\u52A8\u5237\u65B0\u4E0D\u53EF\u7528\uFF1B\u8BF7\u4F7F\u7528\u624B\u52A8\u5237\u65B0\u66F4\u65B0\u6A21\u578B\u76EE\u5F55\u3002",
  routeUnavailable: "\u4E0D\u53EF\u7528",
  selectProvider: "\u9009\u62E9\u63D0\u4F9B\u65B9",
  selectModel: "\u9009\u62E9\u6A21\u578B",
  scopeUnavailable: "\u9762\u677F\u6682\u4E0D\u53EF\u7528\uFF1A\u8BBE\u7F6E\u670D\u52A1\u672A\u5C31\u7EEA\u6216\u4E0D\u53EF\u5199",
  // 页面只保留一行状态；层级语义收进 <details> 折叠块（2026-10-21 用户：说明文字太长，直接用户不会看）。
  statusOfficial: "\u5B98\u65B9\u63A8\u8350",
  statusCustom: "\u9762\u677F\u81EA\u5B9A\u4E49",
  overridesCount: "\u884C\u8986\u76D6",
  modelsDocHint: "\u5185\u7F6E\u8868\u7684\u51FA\u5382\u7ED1\u5B9A\u89C1",
  emptyNotTakeover: "\u6CA1\u6709\u53EF\u7F16\u8F91\u7684\u89D2\u8272\uFF1B\u70B9\u300C\u65B0\u589E\u89D2\u8272\u300D\u624B\u52A8\u6DFB\u52A0\u3002",
  emptyTakeover: "\u6CA1\u6709\u8986\u76D6\u9879\uFF1A\u5168\u90E8\u89D2\u8272\u4F7F\u7528\u5185\u7F6E\u8868\u3002",
  layerSummary: "\u914D\u7F6E\u5C42\u7EA7\u8BF4\u660E",
  // 这里是 UI 文案（React 按**纯文本**渲染，不解析 markdown）——强调只能用「」，
  // 写 **xxx** 会被原样显示成星号（2026-10-20 真机截图发现）。默认折叠，不占版面。
  layerNote: "\u4E24\u5C42\uFF1A\u672C\u9762\u677F\u7684\u8986\u76D6 > \u5185\u7F6E\u8868\u3002\u9762\u677F\u6CA1\u6709\u8986\u76D6\u65F6\uFF0C\u751F\u6548\u7684\u5C31\u662F\u5185\u7F6E\u8868\uFF1B\u300C\u6062\u590D\u5B98\u65B9\u63A8\u8350\u300D\u4F1A\u6E05\u7A7A\u6240\u6709\u8986\u76D6\u3002\u5B8C\u6574\u751F\u6548\u8868\u89C1 /rolegroup doctor\u3002",
  statsTablistAria: "\u89D2\u8272\u914D\u7F6E\u9875\u9762\u5207\u6362",
  statsConfigTab: "\u89D2\u8272\u914D\u7F6E",
  statsUsageTab: "\u4F7F\u7528\u7EDF\u8BA1",
  statsIntro: "\u5404\u89D2\u8272\u59D4\u6D3E\u8C03\u7528\u6C47\u603B",
  statsOverviewAria: "\u59D4\u6D3E\u7EDF\u8BA1\u603B\u89C8",
  statsTotal: "\u7D2F\u8BA1\u59D4\u6D3E",
  statsTrueFailures: "\u771F\u5931\u8D25",
  statsActive: "\u6D3B\u8DC3\u89D2\u8272",
  statsRecent: "\u6700\u8FD1\u59D4\u6D3E",
  statsTimes: "\u6B21",
  statsNoUse: "\u5C1A\u672A\u4F7F\u7528",
  statsRolesTitle: "\u89D2\u8272\u8C03\u7528\u660E\u7EC6 \xB7 \u6309\u7D2F\u8BA1\u6B21\u6570\u964D\u5E8F",
  statsEmpty: "\u5C1A\u65E0\u89D2\u8272\u8C03\u7528",
  statsNormal: "\u6B63\u5E38",
  statsIdle: "\u95F2\u7F6E",
  statsRemoved: "\u5DF2\u79FB\u9664",
  statsDegraded: "\u5DF2\u964D\u7EA7",
  statsTrueShort: "\u771F\u5931\u8D25",
  statsDegradedShort: "\u5386\u53F2\u964D\u7EA7",
  statsFailureTitle: "\u5931\u8D25\u4E0E\u566A\u97F3\u660E\u7EC6",
  statsFailureHelp: "\u4EC5\u771F\u5931\u8D25\u8BA1\u5165\u603B\u89C8",
  statsTrueFailure: "\u771F\u5931\u8D25",
  statsCancelled: "\u7528\u6237\u53D6\u6D88",
  statsNested: "\u5D4C\u5957\u59D4\u6D3E\u62D2\u7EDD",
  statsUnknown: "\u672A\u77E5\u5DE5\u5177",
  statsUncoded: "\u65E0\u9519\u8BEF\u7801\u771F\u5931\u8D25",
  statsRoutesTitle: "\u751F\u6548\u8DEF\u7531\u5206\u5E03\u6C47\u603B",
  statsPrimary: "\u4E3B\u8DEF\u7531",
  statsFallback: "\u5907\u7528\u964D\u7EA7",
  statsUnknownRoute: "unknown",
  statsFooter: "\u81EA\u542F\u7528\u8D77\u7D2F\u8BA1 \xB7 \u9632\u6296 1 \u79D2\u7A97\u53E3 \xB7 \u975E\u5BA1\u8BA1\u7EA7 \xB7 \u672C\u673A stats.json",
  statsRefresh: "\u5237\u65B0",
  statsRefreshing: "\u5237\u65B0\u4E2D\u2026",
  statsRefreshAria: "\u91CD\u65B0\u8BFB\u53D6\u89D2\u8272\u8C03\u7528\u7EDF\u8BA1",
  statsChannelUnavailable: "\u7EDF\u8BA1\u901A\u9053\u4E0D\u53EF\u7528",
  statsReloadHint: "\u8BF7\u91CD\u8F7D\u9875\u9762\u6216\u63D2\u4EF6\u540E\u518D\u8BD5",
  statsDenied: "\u6CA1\u6709\u7EDF\u8BA1\u6743\u9650",
  statsOwnerOnly: "\u6B64\u7EDF\u8BA1\u4EC5 owner \u53EF\u8BFB\u53D6",
  statsReadError: "\u7EDF\u8BA1\u8BFB\u53D6\u5931\u8D25",
  statsRetryHint: "\u53EF\u70B9\u5237\u65B0\u91CD\u65B0\u8BFB\u53D6\uFF1B\u914D\u7F6E\u529F\u80FD\u4E0D\u53D7\u5F71\u54CD",
  statsCliHint: "\u4E5F\u53EF\u5728\u4F1A\u8BDD\u4E2D\u7528 /rolegroup stats \u67E5\u770B",
  statsToday: "\u4ECA\u5929",
  statsYesterday: "\u6628\u5929",
  statsDays: "{count} \u5929\u524D",
  statsSince: "\u81EA {date} \u8D77\u7D2F\u8BA1",
  usageBalanceTab: "\u989D\u5EA6\u4E0E\u4F59\u989D",
  usageToggle: "\u5F00\u542F\u989D\u5EA6\u4E0E\u4F59\u989D\u67E5\u8BE2",
  usageDisabledHint: "\u5F00\u542F\u603B\u5F00\u5173\u5E76\u505C\u7559\u5728\u672C\u9875\u540E\u624D\u67E5\u8BE2\uFF1B\u5173\u95ED\u65F6\u4E0D\u67E5\u8BE2\uFF0C\u4E5F\u4E0D\u5C55\u793A\u4EFB\u4F55\u989D\u5EA6\u6216\u4F59\u989D\u6570\u503C\u3002",
  usageRefresh: "\u5237\u65B0\u989D\u5EA6\u4E0E\u4F59\u989D",
  usageRefreshAria: "\u91CD\u65B0\u8BFB\u53D6\u989D\u5EA6\u4E0E\u4F59\u989D",
  usageLoading: "\u6B63\u5728\u67E5\u8BE2\u989D\u5EA6\u4E0E\u4F59\u989D\u2026",
  usageUnknown: "\u672A\u77E5",
  usageUnconfigured: "\u672A\u914D\u7F6E",
  usageAccountWallet: "\u8D26\u53F7\u94B1\u5305",
  usageAccountWalletNotToken: "\u8D26\u53F7\u94B1\u5305\u8D44\u91D1\uFF0C\u4E0D\u662F Token \u989D\u5EA6",
  usageWindowRolling: "5 \u5C0F\u65F6\u6EDA\u52A8\u7A97\u53E3",
  usageWindowWeekly: "\u6BCF\u5468\u7A97\u53E3",
  usageWindowMonthly: "\u6BCF\u6708\u7A97\u53E3",
  usageUsedPercent: "\u5DF2\u7528",
  usageRemainingPercent: "\u5269\u4F59",
  usageResetsAt: "\u91CD\u7F6E\u65F6\u95F4",
  usageWindowOk: "\u6B63\u5E38",
  usageWindowRateLimited: "\u7A97\u53E3\u5DF2\u9650\u6D41",
  usageWalletRecharge: "\u5145\u503C\u4F59\u989D",
  usageWalletBonus: "\u5956\u52B1\u4F59\u989D",
  usageInvalidKey: "OpenCode API Key \u65E0\u6548",
  usageNoEntitlement: "\u5F53\u524D\u8D26\u53F7\u6CA1\u6709 OpenCode Go \u6743\u76CA",
  usageQueryRateLimited: "\u989D\u5EA6\u67E5\u8BE2\u88AB\u9650\u6D41\uFF0C\u8BF7\u7A0D\u540E\u91CD\u8BD5",
  usageTimeout: "\u989D\u5EA6\u67E5\u8BE2\u8D85\u65F6",
  usageInvalidResponse: "\u989D\u5EA6\u54CD\u5E94\u65E0\u6CD5\u89E3\u6790",
  usageNetworkError: "\u989D\u5EA6\u67E5\u8BE2\u7F51\u7EDC\u5931\u8D25",
  usageUnavailable: "\u989D\u5EA6\u6570\u636E\u6682\u4E0D\u53EF\u7528",
  usageReadError: "\u989D\u5EA6\u8BFB\u53D6\u5931\u8D25",
  usageChannelUnavailable: "\u989D\u5EA6\u901A\u9053\u4E0D\u53EF\u7528",
  usageChannelReloadHint: "\u8BF7\u91CD\u8F7D\u9875\u9762\u6216\u63D2\u4EF6\u540E\u518D\u8BD5",
  usageDenied: "\u6CA1\u6709\u989D\u5EA6\u8BFB\u53D6\u6743\u9650",
  usageOwnerOnly: "\u4EC5 owner \u53EF\u8BFB\u53D6\u989D\u5EA6\u4E0E\u4F59\u989D",
  usageMetadataUnavailable: "\u65E0\u6CD5\u53D6\u5F97\u5BA2\u6237\u7AEF\u5C55\u793A\u5143\u6570\u636E",
  usageRetryHint: "\u53EF\u70B9\u51FB\u5237\u65B0\u91CD\u65B0\u8BFB\u53D6\uFF1B\u89D2\u8272\u914D\u7F6E\u4E0D\u53D7\u5F71\u54CD",
  usagePossiblyExpired: "\u53EF\u80FD\u5DF2\u8FC7\u671F",
  usageRoleRelated: "\u89D2\u8272\u4F7F\u7528\u4E2D",
  usageConnectableTitle: "\u53EF\u63A5\u5165",
  usageOpenModelSettings: "\u6253\u5F00\u6A21\u578B\u8BBE\u7F6E",
  usageManualModelSettings: "\u8BF7\u5728\u8BBE\u7F6E \u2192 \u6A21\u578B / \u63D0\u4F9B\u65B9\u4E2D\u624B\u52A8\u914D\u7F6E\u3002",
  usageConfigureProviderHint: "\u8BF7\u5728\u6A21\u578B\u8BBE\u7F6E\u4E2D\u914D\u7F6E {provider} \u7684\u51ED\u636E\u3002",
  usageMissingProfileHint: "\u5C1A\u672A\u627E\u5230\u8BE5\u63D0\u4F9B\u65B9\u7684\u6A21\u578B\u914D\u7F6E\u3002",
  usageMissingCredentialsHint: "\u8BE5\u63D0\u4F9B\u65B9\u7F3A\u5C11\u53EF\u7528\u51ED\u636E\u3002",
  usageUnsupported: "\u5F53\u524D\u767B\u5F55\u65B9\u5F0F\u4E0D\u53EF\u67E5\u8BE2",
  usageUnsupportedCurrentAuth: "\u5F53\u524D\u8BA4\u8BC1\u4E0D\u53EF\u590D\u7528\uFF1B\u8BF7\u6539\u7528\u53D7\u652F\u6301\u7684 API Key\u3002"
};
var en = {
  title: "Role Routing",
  description: "Edit role \u2194 model routes visually.",
  pageDescription: "Each role has a primary model, with configurable fallback routes and a persona.",
  roleUnit: "roles",
  providerCount: "providers",
  modelCount: "models",
  fallbacksShort: "Fallbacks",
  backToList: "All roles",
  roleCardsAria: "Role cards grouped by provider",
  routeLabel: "Current primary route",
  cardsEmptyHint: "Add a role below, then edit its primary route and responsibilities.",
  deleteRoleHint: "Delete this custom role; applies after saving",
  customRole: "Custom role",
  modified: "Modified",
  statusNeedsCorrect: "Needs fixes",
  statusOutOfCatalog: "Not in catalog",
  unconfiguredGroup: "Not configured",
  dirtyBadge: "Unsaved",
  save: "Save",
  discard: "Discard",
  restoreOfficial: "Restore official defaults",
  addRole: "Add role",
  removeRole: "Delete role",
  retryCatalog: "Retry",
  routeGapNotice: "roles use a provider that is not registered on this machine and will not take effect after saving",
  fillRoutes: "Fill with available models",
  fieldToolName: "Tool name",
  fieldProvider: "Provider",
  fieldModel: "Model",
  fieldReasoningEffort: "Reasoning effort",
  fieldTeamCompatible: "Team compatibility",
  teamCompatibleHelp: "Off by default; enable only for roles that need Team messages or shared tasks. Shared-task tools appear only in root session Team mode. Saving applies to new sessions. If the default Agent preset lacks control, that role fails registration; use /rolegroup doctor and the log to diagnose it.",
  teamCompatibleShort: "Only when the role needs Team messages or shared tasks",
  teamCompatibleWhy: "When do I need this?",
  reasoningEffortDefault: "Default",
  reasoningEffortUnsupported: "This model has no reasoning levels",
  modelUnavailable: "Model unavailable",
  fieldPersona: "Persona",
  fieldSummary: "Summary",
  roleCount: "roles",
  roleBuiltin: "Built-in role",
  roleCustom: "Custom role",
  modifiedBadge: "Modified",
  selectRole: "Select role",
  dirtyRoles: "roles have unsaved changes",
  dirtyRoleOne: "1 role has unsaved changes",
  unsavedCount: "roles have unsaved changes",
  advancedHeading: "Advanced",
  advancedSummary: "Fallback routes, Team, persona, tool name",
  aboutHeading: "Advanced & about",
  sectionIdentity: "Identity",
  sectionRouting: "Primary route",
  sectionSummary: "Responsibilities",
  sectionFallback: "Fallback routes",
  sectionPersona: "Persona",
  fallbackReadOnly: "Read-only in configuration order; these entries do not show the route in use at runtime.",
  fallbackEmpty: "No fallback routes configured.",
  noFallback: "No fallback routes.",
  fallbackReadonlyTag: "Read-only",
  builtinNameReadonly: "Built-in name is read-only",
  restoreOfficialHint: "Clears panel overrides and unsaved changes, returning to the built-in table",
  toolNameHelp: "Custom roles need a valid, unique tool name; built-in names are read-only.",
  catalogReadyRoute: "Candidates come from the loaded model catalog; legacy routes outside the catalog are kept.",
  catalogTextRoute: "The model catalog is not ready; you can type a provider and model directly.",
  fieldToolNameError: "Use a valid tool name that is not already assigned to another role.",
  fieldProviderError: "Select or enter a provider.",
  fieldModelError: "Select or enter a model.",
  fieldReasoningEffortError: "This model does not support that reasoning level; choose another or clear it.",
  statusSaving: "Saving\u2026",
  statusSuccess: "Saved successfully.",
  statusClean: "No unsaved changes; edit any field to enable Save.",
  statusDirty: "There are unsaved changes.",
  validationFailed: "Fix the flagged fields before saving; your draft is kept.",
  writeFailed: "The write failed; your draft is kept. Try again.",
  restoreFailed: "Could not restore official defaults; your draft is kept. Try again.",
  notWritable: "Settings are currently read-only; your draft remains on this page.",
  github: "GitHub",
  githubAria: "Open the dsh-rolegroup repository on GitHub",
  liveHint: "Saved routes apply to new sessions; in-flight sessions are unaffected",
  conflicted: "Settings changed elsewhere; your draft is kept \u2014 discard the draft, then retry",
  catalogLoading: "Loading model catalog\u2026",
  catalogError: "Failed to load the model catalog",
  catalogPartial: "Some providers failed; candidates may be incomplete",
  catalogRefresh: "Refresh catalog",
  catalogRefreshing: "Refreshing\u2026",
  catalogRefreshAria: "Refresh the model catalog",
  catalogPossiblyExpired: "The model catalog may be out of date; showing the last successful result. Refresh manually.",
  catalogWarmError: "Catalog refresh failed; showing the last successful result, which may be out of date.",
  catalogProviderStale: "Catalog data for provider {provider} may be out of date; showing its last known information.",
  catalogAutoRefreshUnavailable: "Automatic catalog refresh is unavailable; use manual refresh to update the catalog.",
  routeUnavailable: "unavailable",
  selectProvider: "Select provider",
  selectModel: "Select model",
  scopeUnavailable: "Panel unavailable: the settings service is not ready or not writable",
  // One status line stays visible; the layer semantics live in a collapsed <details> block.
  statusOfficial: "Official defaults",
  statusCustom: "Panel overrides",
  overridesCount: "overrides",
  modelsDocHint: "Factory bindings for the built-in table:",
  emptyNotTakeover: "No editable roles; add one manually.",
  emptyTakeover: "No overrides: every role uses the built-in table.",
  layerSummary: "How the layers work",
  layerNote: 'Two layers: panel overrides > built-in table. With no override in the panel, the built-in table applies; "Restore official defaults" clears every override. See /rolegroup doctor for the effective table.',
  statsTablistAria: "Role configuration pages",
  statsConfigTab: "Role configuration",
  statsUsageTab: "Usage statistics",
  statsIntro: "Role delegation totals",
  statsOverviewAria: "Delegation statistics overview",
  statsTotal: "Total delegations",
  statsTrueFailures: "True failures",
  statsActive: "Active roles",
  statsRecent: "Latest delegation",
  statsTimes: "times",
  statsNoUse: "Not used yet",
  statsRolesTitle: "Role calls \xB7 descending by total",
  statsEmpty: "No role calls yet",
  statsNormal: "Normal",
  statsIdle: "Idle",
  statsRemoved: "Removed",
  statsDegraded: "Degraded",
  statsTrueShort: "True failures",
  statsDegradedShort: "Historical fallback",
  statsFailureTitle: "Failures and noise",
  statsFailureHelp: "Only true failures enter the overview",
  statsTrueFailure: "True failure",
  statsCancelled: "User cancellation",
  statsNested: "Nested delegation rejected",
  statsUnknown: "Unknown tool",
  statsUncoded: "True failure without a code",
  statsRoutesTitle: "Effective route distribution",
  statsPrimary: "Primary",
  statsFallback: "Fallback",
  statsUnknownRoute: "unknown",
  statsFooter: "Accumulated locally \xB7 debounced writes \xB7 not audit-grade \xB7 stats.json",
  statsRefresh: "Refresh",
  statsRefreshing: "Refreshing\u2026",
  statsRefreshAria: "Read role usage statistics again",
  statsChannelUnavailable: "Statistics channel unavailable",
  statsReloadHint: "Reload the page or plugin, then try again",
  statsDenied: "No statistics permission",
  statsOwnerOnly: "Statistics are available to the owner only",
  statsReadError: "Failed to read statistics",
  statsRetryHint: "Use Refresh to read again; configuration remains available",
  statsCliHint: "You can also use /rolegroup stats in a session",
  statsToday: "Today",
  statsYesterday: "Yesterday",
  statsDays: "{count} days ago",
  statsSince: "Accumulated since {date}",
  usageBalanceTab: "Usage & balances",
  usageToggle: "Enable usage and balance queries",
  usageDisabledHint: "Queries run only while the switch is on and this tab is active; when off, no usage or balance values are queried or shown.",
  usageRefresh: "Refresh usage & balances",
  usageRefreshAria: "Reload usage and balances",
  usageLoading: "Loading usage and balances\u2026",
  usageUnknown: "Unknown",
  usageUnconfigured: "Not configured",
  usageAccountWallet: "Account wallet",
  usageAccountWalletNotToken: "Account wallet funds, not token quota",
  usageWindowRolling: "5-hour rolling window",
  usageWindowWeekly: "Weekly window",
  usageWindowMonthly: "Monthly window",
  usageUsedPercent: "Used",
  usageRemainingPercent: "Remaining",
  usageResetsAt: "Resets at",
  usageWindowOk: "OK",
  usageWindowRateLimited: "Window rate-limited",
  usageWalletRecharge: "Recharge balance",
  usageWalletBonus: "Bonus balance",
  usageInvalidKey: "OpenCode API key is invalid",
  usageNoEntitlement: "This account has no OpenCode Go entitlement",
  usageQueryRateLimited: "Usage query is rate-limited; try again later",
  usageTimeout: "Usage query timed out",
  usageInvalidResponse: "Usage response could not be parsed",
  usageNetworkError: "Usage network request failed",
  usageUnavailable: "Usage data is temporarily unavailable",
  usageReadError: "Failed to read usage",
  usageChannelUnavailable: "Usage channel unavailable",
  usageChannelReloadHint: "Reload the page or plugin, then try again",
  usageDenied: "No permission to read usage",
  usageOwnerOnly: "Only the owner can read usage and balances",
  usageMetadataUnavailable: "Client display metadata is unavailable",
  usageRetryHint: "Click Refresh to read again; role configuration is unaffected",
  usagePossiblyExpired: "Possibly out of date",
  usageRoleRelated: "Used by roles",
  usageConnectableTitle: "Available to connect",
  usageOpenModelSettings: "Open model settings",
  usageManualModelSettings: "Configure it manually in Settings \u2192 Models / Providers.",
  usageConfigureProviderHint: "Configure credentials for {provider} in model settings.",
  usageMissingProfileHint: "No model configuration was found for this provider.",
  usageMissingCredentialsHint: "This provider has no usable credentials.",
  usageUnsupported: "Current sign-in cannot be queried",
  usageUnsupportedCurrentAuth: "The current authentication cannot be reused; use a supported API key."
};

// lib/stats-contract.js
var STATS_REMOTE_PACKAGE = "dsh-rolegroup";
var STATS_SERVICE_KEY = "rolegroupStats";
var STATS_REMOTE_NAMESPACE = "rolegroupStats";
var STATS_REMOTE_METHOD = "read";
var STATS_REMOTE_ENDPOINT = "rolegroupStats/read";
var STATS_REMOTE_ENDPOINT_ID = `${STATS_REMOTE_PACKAGE}#${STATS_REMOTE_ENDPOINT}`;
function deepFreeze3(value) {
  if (value === null || typeof value !== "object" || Object.isFrozen(value)) return value;
  for (const child of Object.values(value)) deepFreeze3(child);
  return Object.freeze(value);
}
var STATS_DESCRIPTOR = deepFreeze3({
  id: STATS_REMOTE_ENDPOINT_ID,
  service: STATS_SERVICE_KEY,
  namespace: STATS_REMOTE_NAMESPACE,
  method: STATS_REMOTE_METHOD,
  invocation: { kind: "direct" },
  parameters: [],
  result: { mode: "src-json" }
});
function createStatsRemoteContribution() {
  return deepFreeze3({
    package: STATS_REMOTE_PACKAGE,
    descriptors: [STATS_DESCRIPTOR]
  });
}

// src/client/index.js
var ROLEGROUP_CLIENT_NS = "dsh-rolegroup";
var CATALOG_REMOTE_EVENTS = Object.freeze([
  "llm/adapters-updated",
  "llm/models-updated",
  "settings/document-updated",
  "credentials/record-updated",
  "credentials/reference-updated"
]);
var CATALOG_RESET_EVENT = "connection/reset";
var inject = ["slots", "locale", "remote", "remote:models", "configForms"];
function installStatsClient(ctx, controller) {
  let cancelled = false;
  let disposeMount;
  const unavailable = (error, fallbackCode) => {
    controller.setStatsChannelUnavailable(
      error?.code ?? fallbackCode,
      error?.message ?? String(error)
    );
  };
  if (typeof ctx.remote?.$mount !== "function") {
    unavailable({ code: "mount-unavailable", message: "remote.$mount unavailable" }, "mount-unavailable");
    return () => {
      cancelled = true;
    };
  }
  Promise.resolve().then(async () => {
    try {
      disposeMount = await ctx.remote.$mount(createStatsRemoteContribution());
      if (cancelled) {
        await disposeMount?.();
        return;
      }
      controller.setStatsChannel(() => ctx.get("remote:rolegroupStats")?.read());
    } catch (error) {
      if (!cancelled) unavailable(error, "mount-failed");
    }
  }).catch((error) => {
    if (!cancelled) unavailable(error, "mount-failed");
  });
  return () => {
    cancelled = true;
    try {
      const pending = disposeMount?.();
      if (pending && typeof pending.then === "function") pending.catch(() => void 0);
    } catch {
    }
  };
}
function pickUsageClientMetadata(raw) {
  if (raw === null || typeof raw !== "object" || Array.isArray(raw)) return void 0;
  const { version, locale, timezoneOffsetSeconds } = raw;
  if (typeof version !== "string" || version.trim() === "") return void 0;
  if (typeof locale !== "string" || locale.trim() === "") return void 0;
  if (typeof timezoneOffsetSeconds !== "number" || !Number.isFinite(timezoneOffsetSeconds)) return void 0;
  return Object.freeze({ version, locale, timezoneOffsetSeconds });
}
function resolveUsageClientMetadata(ctx, now = /* @__PURE__ */ new Date()) {
  let activeLocale;
  try {
    const snapshot = ctx?.locale?.getSnapshot?.();
    if (typeof snapshot?.active === "string" && snapshot.active.trim() !== "") activeLocale = snapshot.active;
  } catch {
    activeLocale = void 0;
  }
  try {
    const accountUi = ctx?.get?.("accountUi");
    if (typeof accountUi?.clientMetadata === "function" && activeLocale !== void 0) {
      const picked = pickUsageClientMetadata(accountUi.clientMetadata(activeLocale));
      if (picked !== void 0) return picked;
    }
  } catch {
  }
  const versionFrom = (modules) => {
    try {
      const version2 = modules?.manifest?.release?.version;
      return typeof version2 === "string" && version2.trim() !== "" ? version2 : void 0;
    } catch {
      return void 0;
    }
  };
  let version;
  try {
    version = versionFrom(ctx?.modules);
  } catch {
    version = void 0;
  }
  if (version === void 0) {
    try {
      version = versionFrom(ctx?.get?.("modules"));
    } catch {
      version = void 0;
    }
  }
  if (version === void 0 || activeLocale === void 0) return void 0;
  let offset;
  try {
    offset = -now.getTimezoneOffset() * 60;
  } catch {
    offset = void 0;
  }
  if (typeof offset !== "number" || !Number.isFinite(offset)) return void 0;
  return Object.freeze({ version, locale: activeLocale, timezoneOffsetSeconds: offset });
}
function installUsageClient(ctx, controller, options = {}) {
  let cancelled = false;
  let disposeMount;
  const unavailable = (code) => {
    try {
      controller.setUsageChannelUnavailable(code ?? "mount-failed");
    } catch {
    }
  };
  if (typeof ctx.remote?.$mount !== "function") {
    unavailable("mount-unavailable");
    return () => {
      cancelled = true;
    };
  }
  Promise.resolve().then(async () => {
    try {
      disposeMount = await ctx.remote.$mount(createUsageRemoteContribution());
      if (cancelled) {
        await disposeMount?.();
        return;
      }
      const reader = async () => {
        const metadata = resolveUsageClientMetadata(ctx, typeof options.now === "function" ? options.now() : /* @__PURE__ */ new Date());
        if (metadata === void 0) {
          return { ok: false, error: { code: "metadata-unavailable", message: "usage client metadata unavailable" } };
        }
        let remote;
        try {
          remote = ctx.get?.("remote:rolegroupUsage");
        } catch {
          remote = void 0;
        }
        if (remote === void 0 || remote === null || typeof remote.read !== "function") {
          return { ok: false, error: { code: "channel-unavailable", message: "usage channel unavailable" } };
        }
        return remote.read(metadata);
      };
      controller.setUsageChannel(reader);
    } catch (error) {
      if (!cancelled) unavailable(error?.code ?? "mount-failed");
    }
  }).catch((error) => {
    if (!cancelled) unavailable(error?.code ?? "mount-failed");
  });
  return () => {
    cancelled = true;
    try {
      controller.clearUsageChannel?.();
    } catch {
    }
    try {
      const pending = disposeMount?.();
      if (pending && typeof pending.then === "function") pending.catch(() => void 0);
    } catch {
    }
  };
}
function installCatalogEvents(ctx, controller) {
  const disposers = [];
  const failedEvents = [];
  let disposed = false;
  const warn = (message) => {
    if (typeof ctx?.logger?.warn === "function") ctx.logger.warn(message);
    else console.warn(`[dsh-rolegroup] ${message}`);
  };
  const subscribe = (event, transport) => {
    if (disposed) return;
    try {
      const owner = transport === "remote" ? ctx?.remote : ctx;
      const method = transport === "remote" ? owner?.$on : owner?.on;
      if (typeof method !== "function") {
        throw new Error(transport === "remote" ? "remote.$on unavailable" : "ctx.on unavailable");
      }
      const disposer = method.call(owner, event, () => {
        if (!disposed) controller.invalidateCatalog();
      });
      if (typeof disposer !== "function") throw new Error("subscription returned no disposer");
      disposers.push({ event, disposer });
    } catch (error) {
      failedEvents.push(event);
      const reason = error && typeof error.message === "string" ? error.message : String(error);
      warn(`catalog event subscription failed for ${event} (${reason}); automatic catalog refresh unavailable; use manual refresh.`);
    }
  };
  for (const event of CATALOG_REMOTE_EVENTS) subscribe(event, "remote");
  subscribe(CATALOG_RESET_EVENT, "ctx");
  try {
    controller.setCatalogEventBridgeFailures?.(failedEvents);
  } catch (error) {
    warn(`catalog event state update failed (${error && error.message ? error.message : String(error)}).`);
  }
  return () => {
    if (disposed) return;
    disposed = true;
    for (const { event, disposer } of disposers.splice(0).reverse()) {
      try {
        disposer();
      } catch (error) {
        const reason = error && typeof error.message === "string" ? error.message : String(error);
        warn(`catalog event cleanup failed for ${event} (${reason}).`);
      }
    }
  };
}
function installUsageSettingsNavigation(ctx, controller, loadModule) {
  let cancelled = false;
  let disposeBridge = () => {
  };
  const load = loadModule ?? globalThis.__dshRgStubImport ?? (() => Promise.resolve().then(() => (init_settings_navigation(), settings_navigation_exports)));
  Promise.resolve().then(load).then((mod) => {
    if (cancelled || mod === void 0) return void 0;
    return ctx.slots.inject("settings.notice", () => ctx.slots.register({
      name: "settings.notice",
      id: "rolegroup-usage-navigation",
      inject: () => ({ controller })
    }, mod.UsageSettingsNavigationBridge));
  }).then((dispose) => {
    if (cancelled) {
      try {
        dispose?.();
      } catch {
      }
      return;
    }
    disposeBridge = dispose ?? (() => {
    });
  }).catch(() => {
    if (!cancelled) controller.setModelSettingsNavigator(void 0);
  });
  return () => {
    cancelled = true;
    try {
      disposeBridge();
    } catch {
    }
    controller.setModelSettingsNavigator(void 0);
  };
}
function apply(ctx) {
  ctx.effect(() => ctx.locale.register("rolegroup", { zh, en }), "dsh-rolegroup: dictionaries");
  const t = ctx.locale.bind("rolegroup");
  const controller = new RolegroupCardController(ctx.configForms.get(ROLEGROUP_CLIENT_NS), ctx);
  ctx.effect(() => {
    const loadNavGlyph = globalThis.__dshRgStubImport ?? (() => Promise.resolve().then(() => (init_settings_nav_icon(), settings_nav_icon_exports)));
    let cancelled = false;
    let disposeIcon = () => {
    };
    const disposeUsageSettingsNavigation = installUsageSettingsNavigation(ctx, controller);
    loadNavGlyph().then((mod) => {
      if (cancelled || mod === void 0) return;
      disposeIcon = ctx.slots.inject("settings.section.icon", () => ctx.slots.register({
        name: "settings.section.icon",
        id: "rolegroup",
        order: 30,
        label: () => t("title")
      }, mod.NavGlyph));
    }).catch(() => void 0);
    return () => {
      cancelled = true;
      try {
        disposeIcon();
      } catch {
      }
      disposeUsageSettingsNavigation();
    };
  }, "dsh-rolegroup: settings nav icon");
  ctx.effect(() => () => {
    controller.dispose();
  }, "dsh-rolegroup: card controller");
  ctx.effect(() => installCatalogEvents(ctx, controller), "dsh-rolegroup: catalog events");
  ctx.effect(() => installStatsClient(ctx, controller), "dsh-rolegroup: stats remote");
  ctx.effect(() => installUsageClient(ctx, controller), "dsh-rolegroup: usage remote");
  ctx.effect(() => ctx.configForms.whileServed([ROLEGROUP_CLIENT_NS], () => ctx.slots.inject("settings.section", async () => {
    try {
      const { RolegroupCard: RolegroupCard2 } = await Promise.resolve().then(() => (init_card(), card_exports));
      return ctx.slots.register({
        name: "settings.section",
        id: "rolegroup",
        order: 30,
        // 紧随 agent-presets(20)，排在第三方功能区(110+)之前
        label: () => t("title"),
        // ← 设置页导航条目名；缺了它这一节没有名字
        locale: "rolegroup",
        inject: () => controller.inject()
      }, RolegroupCard2);
    } catch (err) {
      console.warn("[dsh-rolegroup] card \u52A0\u8F7D\u5931\u8D25", err);
    }
  })), "dsh-rolegroup: settings.section");
}
		return module.exports;
	}
});
