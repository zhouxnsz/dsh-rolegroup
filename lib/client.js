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
  return React.createElement(
    g.tag,
    g.props,
    ...g.children.map((c) => React.createElement(c.tag, c.props))
  );
}
function renderNavGlyph(React2, glyph) {
  return React2.createElement(
    glyph.tag,
    glyph.props,
    ...glyph.children.map((c) => React2.createElement(c.tag, c.props))
  );
}
var React, NAV_GLYPH_PATHS, NAV_GLYPH_CIRCLE;
var init_settings_nav_icon = __esm({
  "src/client/settings-nav-icon.js"() {
    React = __toESM(require("react"), 1);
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
    PLUGIN_VERSION = true ? "0.14.0" : "dev";
    PLUGIN_REPO_URL = "https://github.com/zhouxnsz/dsh-rolegroup";
  }
});

// src/client/card.jsx
var card_exports = {};
__export(card_exports, {
  RolegroupCard: () => RolegroupCard
});
function GitHubMark() {
  return /* @__PURE__ */ (0, import_jsx_runtime.jsx)("svg", { width: "14", height: "14", viewBox: "0 0 16 16", "aria-hidden": "true", focusable: "false", children: /* @__PURE__ */ (0, import_jsx_runtime.jsx)(
    "path",
    {
      fill: "currentColor",
      d: "M8 0C3.58 0 0 3.58 0 8c0 3.54 2.29 6.53 5.47 7.59.4.07.55-.17.55-.38 0-.19-.01-.82-.01-1.49-2.01.37-2.53-.49-2.69-.94-.09-.23-.48-.94-.82-1.13-.28-.15-.68-.52-.01-.53.63-.01 1.08.58 1.23.82.72 1.21 1.87.87 2.33.66.07-.52.28-.87.51-1.07-1.78-.2-3.64-.89-3.64-3.95 0-.87.31-1.59.82-2.15-.08-.2-.36-1.02.08-2.12 0 0 .67-.21 2.2.82.64-.18 1.32-.27 2-.27.68 0 1.36.09 2 .27 1.53-1.04 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.51.56.82 1.27.82 2.15 0 3.07-1.87 3.75-3.65 3.95.29.25.54.73.54 1.48 0 1.07-.01 1.93-.01 2.2 0 .21.15.46.55.38A8.013 8.013 0 0 0 16 8c0-4.42-3.58-8-8-8Z"
    }
  ) });
}
function RolegroupCard(props) {
  const { t } = props;
  const state = props.useRolegroupCard((snapshot) => snapshot);
  if (props.view === "summary") return t("description");
  const disabled = !state.available || !state.writable || state.saving;
  const head = /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", { className: "dsh-rg-headBlock", children: [
    /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", { className: "dsh-rg-head", children: [
      /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", { className: "dsh-rg-titleRow", children: [
        /* @__PURE__ */ (0, import_jsx_runtime.jsx)("h2", { className: "dsh-rg-title", children: t("title") }),
        /* @__PURE__ */ (0, import_jsx_runtime.jsx)("span", { className: "dsh-rg-version", children: `v${PLUGIN_VERSION}` })
      ] }),
      /* @__PURE__ */ (0, import_jsx_runtime.jsx)("div", { className: "dsh-rg-headActions", children: /* @__PURE__ */ (0, import_jsx_runtime.jsxs)(
        "a",
        {
          className: "dsh-rg-action",
          href: PLUGIN_REPO_URL,
          target: "_blank",
          rel: "noreferrer",
          "aria-label": t("githubAria"),
          title: t("githubAria"),
          children: [
            /* @__PURE__ */ (0, import_jsx_runtime.jsx)(GitHubMark, {}),
            /* @__PURE__ */ (0, import_jsx_runtime.jsx)("span", { children: t("github") })
          ]
        }
      ) })
    ] }),
    /* @__PURE__ */ (0, import_jsx_runtime.jsx)("p", { className: "dsh-rg-desc", children: t("description") })
  ] });
  if (!state.available && !state.hasDrafts) {
    return /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", { className: "dsh-rg-card", children: [
      head,
      /* @__PURE__ */ (0, import_jsx_runtime.jsx)("p", { className: "dsh-rg-notice", role: "status", children: t("scopeUnavailable") })
    ] });
  }
  const catalogReady = state.catalog.status === "ready";
  const groups = state.catalog.groups;
  const modelsOf = (provider) => groups.find((group) => group.id === provider)?.models ?? [];
  const dirtySummary = state.dirtyRoleCount === 1 ? t("dirtyRoleOne") : `${state.dirtyRoleCount ?? 0} ${t("dirtyRoles")}`;
  const feedbackCopy = {
    saving: t("statusSaving"),
    success: t("statusSuccess"),
    "validation-error": t("validationFailed"),
    "write-error": t("writeFailed"),
    "restore-error": t("restoreFailed"),
    conflict: t("conflicted"),
    dirty: state.dirtyRoleCount > 0 ? dirtySummary : t("statusDirty"),
    clean: t("statusClean")
  }[state.saveFeedback] ?? (state.dirty ? t("statusDirty") : t("statusClean"));
  const feedbackIsAlert = ["validation-error", "write-error", "restore-error", "conflict"].includes(state.saveFeedback);
  const renderFieldError = (row, field) => row.invalidFields.includes(field) ? /* @__PURE__ */ (0, import_jsx_runtime.jsx)("span", { className: "dsh-rg-fieldError", id: `dsh-rg-${row.toolName}-${field}-error`, children: t(ERROR_KEYS[field]) }) : null;
  const describedBy = (row, field, helpId) => [
    helpId,
    row.invalidFields.includes(field) ? `dsh-rg-${row.toolName}-${field}-error` : null
  ].filter(Boolean).join(" ") || void 0;
  const invalidProps = (row, field, helpId) => ({
    "aria-invalid": row.invalidFields.includes(field) ? "true" : void 0,
    "aria-describedby": describedBy(row, field, helpId)
  });
  const sectionHead = (number, key) => /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("h4", { className: "dsh-rg-sectionHead", children: [
    /* @__PURE__ */ (0, import_jsx_runtime.jsx)("span", { className: "dsh-rg-sectionNumber", children: number }),
    /* @__PURE__ */ (0, import_jsx_runtime.jsx)("span", { children: t(key) })
  ] });
  const renderEditor = (row) => {
    const prefix = `dsh-rg-${row.toolName}`;
    const routeHelpId = `${prefix}-route-help`;
    const toolNameHelpId = `${prefix}-toolName-help`;
    const teamCompatibleHelpId = `${prefix}-teamCompatible-help`;
    const modelInfo = modelsOf(row.provider).find((model) => model.id === row.model);
    const efforts = Array.isArray(modelInfo?.reasoning?.efforts) ? modelInfo.reasoning.efforts : [];
    const defaultEffort = modelInfo?.reasoning?.defaultEffort;
    const defaultLabel = defaultEffort === void 0 || defaultEffort === "" ? t("reasoningEffortDefault") : `${t("reasoningEffortDefault")} (${defaultEffort})`;
    const providerOptions = [
      ...row.provider === "" ? [/* @__PURE__ */ (0, import_jsx_runtime.jsx)("option", { value: "", children: t("selectProvider") }, "empty")] : [],
      ...groups.map((group) => /* @__PURE__ */ (0, import_jsx_runtime.jsx)("option", { value: group.id, children: group.name ?? group.id }, group.id))
    ];
    const modelOptions = [
      ...row.model === "" ? [/* @__PURE__ */ (0, import_jsx_runtime.jsx)("option", { value: "", children: t("selectModel") }, "empty")] : [],
      ...modelsOf(row.provider).map((model) => /* @__PURE__ */ (0, import_jsx_runtime.jsx)("option", { value: model.id, children: model.available === false ? `${model.name ?? model.id} (${t("routeUnavailable")})` : model.name ?? model.id }, model.id))
    ];
    const effortOptions = [
      /* @__PURE__ */ (0, import_jsx_runtime.jsx)("option", { value: "", children: defaultLabel }, "default"),
      ...efforts.map((effort) => /* @__PURE__ */ (0, import_jsx_runtime.jsx)("option", { value: effort.id, children: effort.name ?? effort.id }, effort.id)),
      ...row.reasoningEffort !== "" && !efforts.some((effort) => effort.id === row.reasoningEffort) ? [/* @__PURE__ */ (0, import_jsx_runtime.jsx)("option", { value: row.reasoningEffort, children: row.reasoningEffort }, "legacy")] : []
    ];
    return /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", { className: "dsh-rg-editor", children: [
      /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("section", { className: "dsh-rg-formSection", children: [
        sectionHead("01", "sectionIdentity"),
        /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", { className: "dsh-rg-basicFields", children: [
          /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", { className: "dsh-rg-field", children: [
            /* @__PURE__ */ (0, import_jsx_runtime.jsx)("label", { htmlFor: `${prefix}-toolName`, children: t("fieldToolName") }),
            /* @__PURE__ */ (0, import_jsx_runtime.jsx)(
              "input",
              {
                id: `${prefix}-toolName`,
                className: row.invalidFields.includes("toolName") ? "dsh-rg-invalid" : "",
                value: row.toolName,
                readOnly: !row.isCustom,
                autoFocus: row.isCustom && state.focusToolName === row.toolName,
                disabled,
                onChange: (event) => props.editRole(row.toolName, "toolName", event.target.value),
                ...invalidProps(row, "toolName", toolNameHelpId)
              }
            ),
            /* @__PURE__ */ (0, import_jsx_runtime.jsx)("span", { className: "dsh-rg-help", id: toolNameHelpId, children: t("toolNameHelp") }),
            renderFieldError(row, "toolName")
          ] }),
          /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", { className: "dsh-rg-field", children: [
            /* @__PURE__ */ (0, import_jsx_runtime.jsx)("label", { htmlFor: `${prefix}-summary`, children: t("fieldSummary") }),
            /* @__PURE__ */ (0, import_jsx_runtime.jsx)(
              "textarea",
              {
                id: `${prefix}-summary`,
                className: "dsh-rg-summaryInput",
                value: row.summary,
                disabled,
                onChange: (event) => props.editRole(row.toolName, "summary", event.target.value)
              }
            )
          ] })
        ] })
      ] }),
      /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("section", { className: "dsh-rg-formSection", children: [
        sectionHead("02", "sectionRouting"),
        /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", { className: "dsh-rg-routeFields", children: [
          /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", { className: "dsh-rg-field", children: [
            /* @__PURE__ */ (0, import_jsx_runtime.jsx)("label", { htmlFor: `${prefix}-provider`, children: t("fieldProvider") }),
            catalogReady ? /* @__PURE__ */ (0, import_jsx_runtime.jsx)(
              "select",
              {
                id: `${prefix}-provider`,
                className: row.invalidFields.includes("provider") ? "dsh-rg-invalid" : "",
                value: row.provider,
                disabled,
                onChange: (event) => props.editRole(row.toolName, "provider", event.target.value),
                ...invalidProps(row, "provider", routeHelpId),
                children: providerOptions
              }
            ) : /* @__PURE__ */ (0, import_jsx_runtime.jsx)(
              "input",
              {
                id: `${prefix}-provider`,
                className: row.invalidFields.includes("provider") ? "dsh-rg-invalid" : "",
                value: row.provider,
                disabled,
                onChange: (event) => props.editRole(row.toolName, "provider", event.target.value),
                ...invalidProps(row, "provider", routeHelpId)
              }
            ),
            renderFieldError(row, "provider")
          ] }),
          /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", { className: "dsh-rg-field", children: [
            /* @__PURE__ */ (0, import_jsx_runtime.jsx)("label", { htmlFor: `${prefix}-model`, children: t("fieldModel") }),
            catalogReady ? /* @__PURE__ */ (0, import_jsx_runtime.jsx)(
              "select",
              {
                id: `${prefix}-model`,
                className: row.invalidFields.includes("model") ? "dsh-rg-invalid" : "",
                value: row.model,
                disabled,
                onChange: (event) => props.editRole(row.toolName, "model", event.target.value),
                ...invalidProps(row, "model", routeHelpId),
                children: modelOptions
              }
            ) : /* @__PURE__ */ (0, import_jsx_runtime.jsx)(
              "input",
              {
                id: `${prefix}-model`,
                className: row.invalidFields.includes("model") ? "dsh-rg-invalid" : "",
                value: row.model,
                disabled,
                onChange: (event) => props.editRole(row.toolName, "model", event.target.value),
                ...invalidProps(row, "model", routeHelpId)
              }
            ),
            renderFieldError(row, "model")
          ] }),
          /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", { className: "dsh-rg-field", children: [
            /* @__PURE__ */ (0, import_jsx_runtime.jsx)("label", { htmlFor: `${prefix}-reasoningEffort`, children: t("fieldReasoningEffort") }),
            catalogReady && modelInfo !== void 0 && efforts.length > 0 ? /* @__PURE__ */ (0, import_jsx_runtime.jsx)(
              "select",
              {
                id: `${prefix}-reasoningEffort`,
                className: row.invalidFields.includes("reasoningEffort") ? "dsh-rg-invalid" : "",
                value: row.reasoningEffort,
                disabled,
                onChange: (event) => props.editRole(row.toolName, "reasoningEffort", event.target.value),
                ...invalidProps(row, "reasoningEffort", routeHelpId),
                children: effortOptions
              }
            ) : catalogReady && modelInfo !== void 0 ? /* @__PURE__ */ (0, import_jsx_runtime.jsx)(
              "input",
              {
                id: `${prefix}-reasoningEffort`,
                className: row.invalidFields.includes("reasoningEffort") ? "dsh-rg-invalid" : "",
                value: row.reasoningEffort,
                disabled: true,
                placeholder: modelInfo.available === false ? t("modelUnavailable") : t("reasoningEffortUnsupported"),
                ...invalidProps(row, "reasoningEffort", routeHelpId)
              }
            ) : /* @__PURE__ */ (0, import_jsx_runtime.jsx)(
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
            ),
            renderFieldError(row, "reasoningEffort")
          ] })
        ] }),
        /* @__PURE__ */ (0, import_jsx_runtime.jsx)("p", { className: "dsh-rg-help", id: routeHelpId, children: t(catalogReady ? "catalogReadyRoute" : "catalogTextRoute") }),
        /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", { className: "dsh-rg-field", children: [
          /* @__PURE__ */ (0, import_jsx_runtime.jsx)("label", { htmlFor: `${prefix}-teamCompatible`, children: t("fieldTeamCompatible") }),
          /* @__PURE__ */ (0, import_jsx_runtime.jsx)(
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
          /* @__PURE__ */ (0, import_jsx_runtime.jsx)("span", { className: "dsh-rg-help", id: teamCompatibleHelpId, children: t("teamCompatibleHelp") })
        ] })
      ] }),
      /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("section", { className: "dsh-rg-formSection dsh-rg-fallbackSection", children: [
        sectionHead("03", "sectionFallback"),
        /* @__PURE__ */ (0, import_jsx_runtime.jsx)("p", { className: "dsh-rg-help", children: t("fallbackReadOnly") }),
        Array.isArray(row.fallbackModels) && row.fallbackModels.length > 0 ? /* @__PURE__ */ (0, import_jsx_runtime.jsx)("ol", { className: "dsh-rg-fallbackList", children: row.fallbackModels.map((route, index) => /* @__PURE__ */ (0, import_jsx_runtime.jsx)("li", { children: /* @__PURE__ */ (0, import_jsx_runtime.jsx)("code", { children: route }) }, `${index}:${route}`)) }) : /* @__PURE__ */ (0, import_jsx_runtime.jsx)("p", { className: "dsh-rg-empty", children: t("fallbackEmpty") })
      ] }),
      /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("section", { className: "dsh-rg-formSection", children: [
        sectionHead("04", "sectionPersona"),
        /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", { className: "dsh-rg-field", children: [
          /* @__PURE__ */ (0, import_jsx_runtime.jsx)("label", { htmlFor: `${prefix}-persona`, children: t("fieldPersona") }),
          /* @__PURE__ */ (0, import_jsx_runtime.jsx)(
            "textarea",
            {
              id: `${prefix}-persona`,
              className: "dsh-rg-personaInput",
              value: row.persona,
              disabled,
              onChange: (event) => props.editRole(row.toolName, "persona", event.target.value)
            }
          )
        ] })
      ] })
    ] }, row.toolName);
  };
  return /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", { className: "dsh-rg-card", children: [
    head,
    /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", { className: "dsh-rg-statusBlock", children: [
      /* @__PURE__ */ (0, import_jsx_runtime.jsx)("p", { className: `dsh-rg-status${state.mode === "custom" ? " dsh-rg-statusOn" : ""}`, role: "status", children: state.mode === "custom" ? `${t("statusCustom")}\uFF08${state.overrides ?? 0} ${t("overridesCount")}\uFF09` : t("statusOfficial") }),
      state.dirty ? /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("p", { className: "dsh-rg-sourceDirty", children: [
        /* @__PURE__ */ (0, import_jsx_runtime.jsx)("span", { className: "dsh-rg-dirty", children: t("dirtyBadge") }),
        /* @__PURE__ */ (0, import_jsx_runtime.jsx)("span", { children: dirtySummary })
      ] }) : null,
      /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("details", { className: "dsh-rg-layer", children: [
        /* @__PURE__ */ (0, import_jsx_runtime.jsx)("summary", { children: t("layerSummary") }),
        /* @__PURE__ */ (0, import_jsx_runtime.jsx)("p", { children: t("layerNote") }),
        /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("p", { children: [
          t("modelsDocHint"),
          " ",
          /* @__PURE__ */ (0, import_jsx_runtime.jsx)("a", { href: `${PLUGIN_REPO_URL}/blob/main/MODELS.md`, target: "_blank", rel: "noreferrer", children: "MODELS.md" })
        ] })
      ] })
    ] }),
    /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", { className: "dsh-rg-globalNotices", children: [
      !state.writable ? /* @__PURE__ */ (0, import_jsx_runtime.jsx)("p", { className: "dsh-rg-notice", role: "status", children: t("notWritable") }) : null,
      state.catalog.status === "loading" ? /* @__PURE__ */ (0, import_jsx_runtime.jsx)("p", { className: "dsh-rg-notice", role: "status", children: t("catalogLoading") }) : null,
      state.catalog.status === "error" ? /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", { className: "dsh-rg-catalogError", role: "alert", children: [
        /* @__PURE__ */ (0, import_jsx_runtime.jsx)("span", { children: t("catalogError") }),
        /* @__PURE__ */ (0, import_jsx_runtime.jsx)("button", { type: "button", disabled: state.saving, onClick: props.retryCatalog, children: t("retryCatalog") })
      ] }) : null,
      state.catalog.partial ? /* @__PURE__ */ (0, import_jsx_runtime.jsx)("p", { className: "dsh-rg-notice", children: t("catalogPartial") }) : null,
      (state.routeGaps ?? []).length > 0 ? /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", { className: "dsh-rg-gapNotice", role: "status", children: [
        /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("span", { children: [
          state.routeGaps.length,
          " ",
          t("routeGapNotice")
        ] }),
        /* @__PURE__ */ (0, import_jsx_runtime.jsx)("button", { type: "button", disabled, onClick: props.fillUnavailableRoutes, children: t("fillRoutes") })
      ] }) : null
    ] }),
    /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", { className: "dsh-rg-workspace", children: [
      /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("aside", { className: "dsh-rg-sidebar", children: [
        /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", { className: "dsh-rg-sideHead", children: [
          /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", { className: "dsh-rg-sideTitle", children: [
            /* @__PURE__ */ (0, import_jsx_runtime.jsx)("span", { children: t("rolesHeading") }),
            /* @__PURE__ */ (0, import_jsx_runtime.jsx)("span", { className: "dsh-rg-count", children: `${state.rows.length} ${t("roleCount")}` })
          ] }),
          /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("button", { type: "button", className: "dsh-rg-add", disabled, onClick: props.addRole, children: [
            "+ ",
            t("addRole")
          ] })
        ] }),
        /* @__PURE__ */ (0, import_jsx_runtime.jsx)("div", { className: "dsh-rg-roleListScroll", children: /* @__PURE__ */ (0, import_jsx_runtime.jsx)("ul", { className: "dsh-rg-roleList", "aria-label": t("roleListAria"), children: state.rows.map((row) => {
          const selected = row.toolName === state.selectedToolName;
          return /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("li", { className: "dsh-rg-roleItem", children: [
            /* @__PURE__ */ (0, import_jsx_runtime.jsxs)(
              "button",
              {
                type: "button",
                className: `dsh-rg-roleSelect${selected ? " dsh-rg-selected" : ""}`,
                "data-tool-name": row.toolName,
                "aria-current": selected ? "true" : void 0,
                "aria-label": `${t("selectRole")}: ${row.toolName}`,
                disabled: state.saving,
                onClick: () => props.selectRole(row.toolName),
                children: [
                  /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("span", { className: "dsh-rg-roleNameRow", children: [
                    /* @__PURE__ */ (0, import_jsx_runtime.jsx)("span", { className: "dsh-rg-roleName", children: row.toolName }),
                    /* @__PURE__ */ (0, import_jsx_runtime.jsx)("span", { className: "dsh-rg-chip", children: row.isCustom ? t("roleCustom") : t("roleBuiltin") }),
                    row.modified ? /* @__PURE__ */ (0, import_jsx_runtime.jsx)("span", { className: "dsh-rg-dirty dsh-rg-modified", children: t("modifiedBadge") }) : null
                  ] }),
                  /* @__PURE__ */ (0, import_jsx_runtime.jsx)("span", { className: "dsh-rg-routeSummary", children: `${row.provider}/${row.model}` })
                ]
              }
            ),
            row.isCustom ? /* @__PURE__ */ (0, import_jsx_runtime.jsx)(
              "button",
              {
                type: "button",
                className: "dsh-rg-remove dsh-rg-removeList",
                "data-tool-name": row.toolName,
                "aria-label": `${t("removeRole")}: ${row.toolName}`,
                title: t("removeRole"),
                disabled,
                onClick: () => props.removeRole(row.toolName),
                children: /* @__PURE__ */ (0, import_jsx_runtime.jsx)("span", { "aria-hidden": "true", children: "\xD7" })
              }
            ) : null
          ] }, row.toolName);
        }) }) })
      ] }),
      /* @__PURE__ */ (0, import_jsx_runtime.jsx)("section", { className: "dsh-rg-detail", children: state.selectedRow ? /* @__PURE__ */ (0, import_jsx_runtime.jsxs)(import_jsx_runtime.Fragment, { children: [
        /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", { className: "dsh-rg-editorHead", children: [
          /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("h3", { className: "dsh-rg-editorTitle", children: [
            /* @__PURE__ */ (0, import_jsx_runtime.jsx)("span", { children: state.selectedRow.toolName }),
            /* @__PURE__ */ (0, import_jsx_runtime.jsx)("span", { className: "dsh-rg-chip", children: state.selectedRow.isCustom ? t("roleCustom") : t("roleBuiltin") }),
            state.selectedRow.modified ? /* @__PURE__ */ (0, import_jsx_runtime.jsx)("span", { className: "dsh-rg-dirty dsh-rg-modified", children: t("modifiedBadge") }) : null
          ] }),
          state.selectedRow.isCustom ? /* @__PURE__ */ (0, import_jsx_runtime.jsx)(
            "button",
            {
              type: "button",
              className: "dsh-rg-remove dsh-rg-removeEditor",
              disabled,
              onClick: () => props.removeRole(state.selectedRow.toolName),
              children: t("removeRole")
            }
          ) : null
        ] }),
        /* @__PURE__ */ (0, import_jsx_runtime.jsx)("div", { className: "dsh-rg-editorScroll", children: renderEditor(state.selectedRow) }, state.selectedToolName)
      ] }) : /* @__PURE__ */ (0, import_jsx_runtime.jsx)("div", { className: "dsh-rg-editorScroll", children: /* @__PURE__ */ (0, import_jsx_runtime.jsx)("p", { className: "dsh-rg-empty", children: state.takeover ? t("emptyTakeover") : t("emptyNotTakeover") }) }) })
    ] }),
    /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("footer", { className: "dsh-rg-savebar", children: [
      /* @__PURE__ */ (0, import_jsx_runtime.jsx)(
        "p",
        {
          className: "dsh-rg-saveFeedback",
          role: feedbackIsAlert ? "alert" : "status",
          "aria-live": feedbackIsAlert ? "assertive" : "polite",
          children: feedbackCopy
        }
      ),
      /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", { className: "dsh-rg-actions", children: [
        /* @__PURE__ */ (0, import_jsx_runtime.jsx)("button", { type: "button", className: "dsh-rg-save", disabled: disabled || !state.dirty, title: !state.dirty ? t("statusClean") : void 0, onClick: props.save, children: t("save") }),
        /* @__PURE__ */ (0, import_jsx_runtime.jsx)("button", { type: "button", disabled: disabled || !state.dirty, title: !state.dirty ? t("statusClean") : void 0, onClick: props.discard, children: t("discard") }),
        state.mode === "custom" ? /* @__PURE__ */ (0, import_jsx_runtime.jsx)("button", { type: "button", className: "dsh-rg-restore", disabled, onClick: props.restoreOfficial, children: t("restoreOfficial") }) : null
      ] }),
      /* @__PURE__ */ (0, import_jsx_runtime.jsx)("p", { className: "dsh-rg-liveHint", children: t("liveHint") })
    ] })
  ] });
}
var import_jsx_runtime, CSS, CSS_TAG_ID, ERROR_KEYS;
var init_card = __esm({
  "src/client/card.jsx"() {
    init_meta();
    import_jsx_runtime = require("react/jsx-runtime");
    CSS = '.dsh-rg-card{display:flex;flex-direction:column;height:100%;min-height:0;min-width:0;gap:10px;container-type:inline-size}.dsh-rg-headBlock,.dsh-rg-statusBlock,.dsh-rg-globalNotices{min-width:0;flex:none}.dsh-rg-head{display:flex;justify-content:space-between;align-items:center;gap:8px 16px;flex-wrap:wrap}.dsh-rg-titleRow{display:flex;align-items:baseline;gap:8px;min-width:0;flex-wrap:wrap}.dsh-rg-title{margin:0;font-size:20px;line-height:28px;font-weight:600;color:var(--dsw-alias-label-primary)}.dsh-rg-version{font-size:12px;line-height:18px;color:var(--dsw-alias-label-tertiary);font-variant-numeric:tabular-nums;white-space:nowrap}.dsh-rg-desc{margin:6px 0 0;font-size:12px;line-height:1.5;color:var(--dsw-alias-label-tertiary)}.dsh-rg-headActions{display:flex;align-items:center;gap:8px;flex-shrink:0}.dsh-rg-action{display:inline-flex;align-items:center;gap:6px;font-family:inherit;font-size:12px;line-height:18px;font-weight:500;color:var(--dsw-alias-label-primary);text-decoration:none;background:var(--dsw-alias-bg-layer-2);border:.5px solid var(--dsw-alias-border-l3);border-radius:6px;padding:3px 8px;white-space:nowrap;cursor:pointer}.dsh-rg-action:hover{border-color:var(--dsw-alias-brand-primary);color:var(--dsw-alias-brand-primary)}.dsh-rg-action svg{flex:none}.dsh-rg-statusBlock{display:grid;gap:4px;justify-items:start}.dsh-rg-status,.dsh-rg-sourceDirty{margin:0;display:flex;align-items:center;gap:6px;flex-wrap:wrap;font-size:12px;line-height:18px;color:var(--dsw-alias-label-tertiary)}.dsh-rg-status::before{content:"";flex:none;width:6px;height:6px;border-radius:50%;background:var(--dsw-alias-label-tertiary)}.dsh-rg-statusOn::before{background:var(--dsw-alias-state-success-primary)}.dsh-rg-layer{font-size:11px;line-height:1.5;color:var(--dsw-alias-label-tertiary);max-width:100%}.dsh-rg-layer summary{cursor:pointer}.dsh-rg-layer p{margin:4px 0 0;max-width:62em;overflow-wrap:anywhere}.dsh-rg-dirty,.dsh-rg-chip{display:inline-flex;align-items:center;border:.5px solid var(--dsw-alias-border-l3);border-radius:5px;padding:1px 5px;font-size:11px;line-height:16px;font-weight:500;white-space:nowrap}.dsh-rg-dirty,.dsh-rg-modified{color:var(--dsw-alias-label-primary);border-color:var(--dsw-alias-state-warn-label)}.dsh-rg-chip{color:var(--dsw-alias-label-tertiary)}.dsh-rg-globalNotices{display:grid;gap:6px}.dsh-rg-notice,.dsh-rg-empty{margin:0;font-size:12px;line-height:1.5;color:var(--dsw-alias-label-tertiary);overflow-wrap:anywhere}.dsh-rg-catalogError{color:var(--dsw-alias-state-error-primary);display:flex;justify-content:space-between;align-items:center;gap:12px;font-size:12px}.dsh-rg-catalogError button,.dsh-rg-retry{color:var(--dsw-alias-brand-primary);cursor:pointer;background:none;border:0;padding:0;font:inherit}.dsh-rg-gapNotice{display:flex;justify-content:space-between;align-items:center;gap:12px;flex-wrap:wrap;font-size:12px;line-height:1.5;color:var(--dsw-alias-state-warn-label)}.dsh-rg-gapNotice button{flex:none;color:var(--dsw-alias-state-warn-label);cursor:pointer;background:none;border:.5px solid var(--dsw-alias-border-l3);border-radius:6px;padding:2px 8px;font-size:12px}.dsh-rg-workspace{display:grid;grid-template-columns:minmax(220px,264px) minmax(0,1fr);gap:12px;flex:1;min-height:0;min-width:0}.dsh-rg-sidebar{display:flex;flex-direction:column;gap:8px;min-height:0;min-width:0}.dsh-rg-sideHead{display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;min-width:0}.dsh-rg-sideTitle{display:flex;align-items:baseline;gap:6px;color:var(--dsw-alias-label-primary);font-size:12px;font-weight:600}.dsh-rg-count{font-size:11px;font-weight:400;color:var(--dsw-alias-label-tertiary)}.dsh-rg-add{justify-self:start;color:var(--dsw-alias-brand-primary);cursor:pointer;background:var(--dsw-alias-bg-layer-2);border:.5px solid var(--dsw-alias-border-l3);border-radius:6px;padding:3px 9px;font-family:inherit;font-size:11px}.dsh-rg-roleListScroll{flex:1;min-height:0;min-width:0;overflow-y:auto;padding-right:4px}.dsh-rg-roleList{list-style:none;margin:0;padding:0;display:grid;gap:6px}.dsh-rg-roleItem{display:grid;grid-template-columns:minmax(0,1fr) auto;align-items:stretch;gap:3px;min-width:0}.dsh-rg-roleSelect{display:grid;gap:5px;width:100%;max-width:100%;min-width:0;text-align:left;font-family:inherit;color:var(--dsw-alias-label-primary);background:transparent;border:.5px solid transparent;border-radius:8px;padding:9px;cursor:pointer}.dsh-rg-roleSelect:hover{background:var(--dsw-alias-bg-layer-2)}.dsh-rg-roleSelect.dsh-rg-selected{background:var(--dsw-alias-bg-layer-2);border-color:var(--dsw-alias-brand-primary);box-shadow:inset 3px 0 0 var(--dsw-alias-brand-primary)}.dsh-rg-roleNameRow{display:flex;align-items:center;gap:5px;flex-wrap:wrap;min-width:0}.dsh-rg-roleName{font-size:12px;font-weight:600;overflow-wrap:anywhere}.dsh-rg-routeSummary{font-size:11px;line-height:1.45;color:var(--dsw-alias-label-tertiary);overflow-wrap:anywhere}.dsh-rg-remove{align-self:center;color:var(--dsw-alias-state-error-primary);cursor:pointer;background:none;border:.5px solid transparent;border-radius:5px;padding:3px 6px;font-family:inherit;font-size:12px;white-space:nowrap}.dsh-rg-remove:hover{border-color:var(--dsw-alias-state-error-primary)}.dsh-rg-detail{display:flex;flex-direction:column;min-height:0;min-width:0;border:.5px solid var(--dsw-alias-border-l4);border-radius:10px}.dsh-rg-editorHead{display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;flex:none;min-width:0;padding:12px;border-bottom:.5px solid var(--dsw-alias-border-l4)}.dsh-rg-editorTitle{display:flex;align-items:center;gap:6px;flex-wrap:wrap;min-width:0;margin:0;font-size:15px;line-height:22px;color:var(--dsw-alias-label-primary);overflow-wrap:anywhere}.dsh-rg-editorScroll{flex:1;min-height:0;min-width:0;overflow-y:auto;padding:12px}.dsh-rg-editor{display:grid;gap:16px;min-width:0}.dsh-rg-formSection{display:grid;gap:9px;min-width:0}.dsh-rg-sectionHead{display:flex;align-items:baseline;gap:8px;margin:0;min-width:0;font-size:12px;line-height:18px;color:var(--dsw-alias-label-primary)}.dsh-rg-sectionNumber{font-size:10px;font-variant-numeric:tabular-nums;color:var(--dsw-alias-brand-primary)}.dsh-rg-basicFields{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:10px;min-width:0}.dsh-rg-routeFields{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(180px,100%),1fr));gap:10px;min-width:0}.dsh-rg-field{display:grid;align-content:start;gap:4px;min-width:0;font-size:11px;color:var(--dsw-alias-label-tertiary)}.dsh-rg-field input,.dsh-rg-field select,.dsh-rg-field textarea{box-sizing:border-box;width:100%;max-width:100%;min-width:0;font-family:inherit;font-size:13px;line-height:20px;color:var(--dsw-alias-label-primary);background:var(--dsw-alias-bg-layer-2);border:.5px solid var(--dsw-alias-border-l3);border-radius:6px;padding:4px 8px}.dsh-rg-field textarea{min-height:76px;resize:vertical;scrollbar-gutter:stable}.dsh-rg-field textarea.dsh-rg-summaryInput{min-height:140px}@supports (field-sizing: content){.dsh-rg-field textarea.dsh-rg-summaryInput{field-sizing:content;min-height:64px;max-height:220px}}.dsh-rg-field textarea.dsh-rg-personaInput{min-height:150px}.dsh-rg-field input[readonly]{opacity:.8;cursor:default}.dsh-rg-field input.dsh-rg-teamCheckbox{box-sizing:border-box;width:16px;max-width:16px;height:16px;margin:0;padding:0;justify-self:start;accent-color:var(--dsw-alias-brand-primary)}.dsh-rg-field .dsh-rg-invalid{border-color:var(--dsw-alias-state-error-primary)}.dsh-rg-help{margin:0;font-size:11px;line-height:1.5;color:var(--dsw-alias-label-tertiary);overflow-wrap:anywhere}.dsh-rg-fieldError{margin:0;font-size:11px;line-height:1.5;color:var(--dsw-alias-state-error-primary);overflow-wrap:anywhere}.dsh-rg-fallbackSection{min-width:0}.dsh-rg-fallbackList{margin:0;padding-left:24px;display:grid;gap:6px;color:var(--dsw-alias-label-primary);font-size:12px}.dsh-rg-fallbackList li{min-width:0;overflow-wrap:anywhere}.dsh-rg-fallbackList code{font-family:ui-monospace,SFMono-Regular,Consolas,monospace;overflow-wrap:anywhere}.dsh-rg-savebar{display:flex;align-items:center;justify-content:space-between;gap:8px 12px;flex-wrap:wrap;flex:none;min-width:0;border-top:.5px solid var(--dsw-alias-border-l4);padding-top:10px}.dsh-rg-saveFeedback{margin:0;flex:1;min-width:180px;font-size:11px;line-height:1.5;color:var(--dsw-alias-label-tertiary);overflow-wrap:anywhere}.dsh-rg-saveFeedback[role=alert]{color:var(--dsw-alias-state-error-primary)}.dsh-rg-actions{display:flex;gap:8px;flex-wrap:wrap;min-width:0}.dsh-rg-actions button{cursor:pointer;border:.5px solid var(--dsw-alias-border-l3);border-radius:6px;padding:4px 12px;font-family:inherit;font-size:13px;background:var(--dsw-alias-bg-layer-2);color:var(--dsw-alias-label-primary)}.dsh-rg-actions button.dsh-rg-save{background:var(--dsw-alias-brand-primary);color:var(--dsw-alias-bg-layer-2)}.dsh-rg-card .dsh-rg-actions button:disabled{background:transparent;color:var(--dsw-alias-label-primary);border-color:var(--dsw-alias-border-l4);cursor:not-allowed}.dsh-rg-liveHint{margin:0;flex-basis:100%;font-size:11px;line-height:1.5;color:var(--dsw-alias-label-tertiary)}.dsh-rg-card button:disabled{cursor:default;border-color:var(--dsw-alias-border-l4)}.dsh-rg-card input:disabled,.dsh-rg-card select:disabled,.dsh-rg-card textarea:disabled{opacity:.5;cursor:default}.dsh-rg-card :is(a,button,input,select,textarea,summary):focus-visible{outline:2px solid var(--dsw-alias-brand-primary);outline-offset:2px}@container (max-width: 720px){.dsh-rg-workspace{grid-template-columns:minmax(0,1fr);grid-template-rows:auto minmax(0,1fr);gap:10px}.dsh-rg-sidebar{gap:6px}.dsh-rg-roleListScroll{overflow-x:hidden;overflow-y:auto;max-height:104px;padding-right:0;padding-bottom:2px}.dsh-rg-roleList{display:flex;flex-wrap:wrap;gap:6px}.dsh-rg-roleItem{grid-template-columns:auto auto}.dsh-rg-roleSelect{width:auto;padding:5px 8px;white-space:nowrap}.dsh-rg-roleNameRow{flex-wrap:nowrap}.dsh-rg-roleSelect .dsh-rg-chip{display:none}.dsh-rg-routeSummary{display:none}.dsh-rg-basicFields{grid-template-columns:minmax(0,1fr)}.dsh-rg-routeFields{grid-template-columns:repeat(2,minmax(0,1fr))}.dsh-rg-editorScroll{padding:10px}}@container (max-width: 430px){.dsh-rg-head,.dsh-rg-status,.dsh-rg-sourceDirty,.dsh-rg-savebar{align-items:flex-start}.dsh-rg-saveFeedback{min-width:0;flex-basis:100%}.dsh-rg-actions{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));width:100%}.dsh-rg-actions button{width:100%;min-width:0;padding:5px 7px;overflow-wrap:anywhere}.dsh-rg-actions button.dsh-rg-restore{grid-column:1/-1}.dsh-rg-editorHead{padding:10px}.dsh-rg-gapNotice{align-items:flex-start}}';
    CSS_TAG_ID = "dsh-rolegroup/card.jsx";
    if (typeof document !== "undefined" && document.querySelector("style[data-plugin-css=" + JSON.stringify(CSS_TAG_ID) + "]") === null) {
      const tag = document.createElement("style");
      tag.dataset.plugin = "dsh-rolegroup";
      tag.dataset.pluginCss = CSS_TAG_ID;
      tag.textContent = CSS;
      document.head.appendChild(tag);
    }
    ERROR_KEYS = {
      toolName: "fieldToolNameError",
      provider: "fieldProviderError",
      model: "fieldModelError",
      reasoningEffort: "fieldReasoningEffortError"
    };
  }
});

// src/client/index.js
var index_exports = {};
__export(index_exports, {
  apply: () => apply,
  inject: () => inject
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
      "\u4EFB\u52A1\u7C92\u5EA6\u4EE5\u300C\u4E00\u4E2A coder \u4E00\u8F6E\u80FD\u95ED\u73AF\u300D\u4E3A\u51C6\u3002"
    ].join("\n")
  },
  coder: {
    provider: "kimi-coding",
    model: "k3.1-pro",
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

// src/client/controller.js
var TEXT_FIELDS = ["provider", "model", "reasoningEffort", "persona", "summary"];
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
function invalidFieldsOf(row, allowedEfforts) {
  const fields = [];
  if (!TOOL_NAME_RE.test(row.toolName ?? "")) fields.push("toolName");
  if (String(row.provider ?? "").trim() === "") fields.push("provider");
  if (String(row.model ?? "").trim() === "") fields.push("model");
  const effort = String(row.reasoningEffort ?? "").trim();
  if (effort !== "" && allowedEfforts !== void 0 && !allowedEfforts.includes(effort)) fields.push("reasoningEffort");
  return fields;
}
function createSnapshotStore(getProjection, onFirstSubscribe) {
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
      return () => listeners.delete(cb);
    },
    clear() {
      listeners.clear();
    }
  };
}
var RolegroupCardController = class {
  /** @param scope `ctx.configForms.get('dsh-rolegroup')`（面：getSnapshot/subscribe/mutate/unset）  @param ctx 浏览器插件 ctx（remote.session） */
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
    this.catalogGroups = [];
    this.catalogDefault = void 0;
    this.catalogPartial = false;
    this.catalogStatus = "idle";
    this.lastTakeover = this.scope.getSnapshot().value?.enabled === true;
    this.saveGeneration = 0;
    this.catalogGeneration = 0;
    this.disposed = false;
    this.store = createSnapshotStore(() => this.projection(), () => {
      if (this.catalogStatus === "idle") this.loadCatalog();
    });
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
      fillUnavailableRoutes: () => this.fillUnavailableRoutes()
    };
  }
  /** 停止观察 scope 并压制迟到的写/目录/配置结算。 */
  dispose() {
    this.disposed = true;
    this.saveGeneration += 1;
    this.catalogGeneration += 1;
    this.unsubscribeScope?.();
    this.store.clear();
  }
  // --- 读取面 ---
  /** host 侧 `enabled` 位：true = 本面板接管生效表。 */
  isTakeover() {
    return this.scope.getSnapshot().value?.enabled === true;
  }
  /**
   * 当前生效行（未被草稿覆盖时的基准）。
   * 面板已接管（或面板层已存了行）时用 settings 层的 roles；否则用内置表
   * （客户端已打包 DEFAULT_ROLES，不请求宿主）。
   */
  effectiveRows() {
    const snapshot = this.scope.getSnapshot();
    const panelRows = Array.isArray(snapshot.value?.roles) ? snapshot.value.roles : [];
    if (snapshot.value?.enabled === true) return fillBuiltinRows(panelRows);
    if (panelRows.length > 0) return panelRows;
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
  onScopeChange() {
    if (this.disposed) return;
    if (!this.saving && this.drafts !== void 0 && this.scope.getSnapshot().revision !== this.draftRevision) {
      this.succeeded = false;
      if (serializeRows(this.effectiveRows()) === serializeRows(this.draftRows())) this.clearDraft();
      else {
        this.conflicted = true;
        this.failed = false;
        this.failureKind = null;
      }
    }
    this.lastTakeover = this.isTakeover();
    this.repairSelection();
    this.publish();
  }
  /**
   * 模型目录里该路由声明的推理档位 id 列表。
   * @returns {string[] | undefined} undefined = 目录未就绪 / 模型未知（不校验）；
   *   [] = 模型明确声明不支持推理档位。
   */
  effortsOf(provider, model) {
    if (this.catalogStatus !== "ready") return void 0;
    const group = this.catalogGroups.find((candidate) => candidate.id === provider);
    const entry = group?.models?.find((candidate) => candidate.id === model);
    if (entry === void 0) return void 0;
    const efforts = entry.reasoning?.efforts;
    return Array.isArray(efforts) ? efforts.map((effort) => effort.id) : [];
  }
  /** 目录就绪时，provider 不在已注册清单里的角色行（「按可用模型补齐」的作用对象）。 */
  routeGapsOf(rows) {
    if (this.catalogStatus !== "ready") return [];
    const registered = new Set(this.catalogGroups.map((group) => group.id));
    return rows.filter((row) => typeof row.provider === "string" && row.provider.trim() !== "" && !registered.has(row.provider)).map((row) => ({ toolName: row.toolName, provider: row.provider }));
  }
  /**
   * 一键补齐：把 provider 未注册的行改成当前可用路由。
   * 优先用部署默认路由（modelCatalog.default），否则取第一个可用 provider 的第一个模型。
   * 只改草稿，用户仍需点「保存」才生效。
   */
  fillUnavailableRoutes() {
    if (!this.editable() || this.catalogStatus !== "ready") return;
    const gaps = this.routeGapsOf(this.drafts !== void 0 ? this.draftRows() : this.effectiveRows());
    if (gaps.length === 0) return;
    const registered = new Set(this.catalogGroups.map((group) => group.id));
    let target = this.catalogDefault;
    if (target === void 0 || !registered.has(target.provider)) {
      const group = this.catalogGroups.find((candidate) => (candidate.models ?? []).length > 0);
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
      ]);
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
    return this.loadCatalog();
  }
  async loadCatalog() {
    if (this.disposed || this.catalogStatus === "loading") return;
    const generation = this.catalogGeneration;
    this.catalogStatus = "loading";
    this.catalogPartial = false;
    this.publish();
    try {
      const response = await this.ctx.remote.session.modelCatalog();
      if (generation !== this.catalogGeneration || this.disposed) return;
      if (response && response.ok) {
        this.catalogGroups = response.value?.groups ?? [];
        this.catalogDefault = response.value?.default;
        this.catalogPartial = (response.value?.failures ?? []).length > 0;
        this.catalogStatus = "ready";
      } else {
        this.catalogStatus = "error";
      }
    } catch {
      if (generation !== this.catalogGeneration || this.disposed) return;
      this.catalogStatus = "error";
    }
    this.publish();
  }
  /**
   * 目录合并（对齐 C8 subagentModelCandidates）：目录内路由标 available:true；
   * 已存/草稿路由不在目录 → 保留为 available:false 的选项（不静默丢配置）。
   */
  mergedGroups(rows) {
    if (this.catalogStatus !== "ready") return [];
    const seen = /* @__PURE__ */ new Set();
    const keyOf = (provider, model) => `${provider}\0${model}`;
    const groups = this.catalogGroups.map((group) => ({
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
      catalog: { status: this.catalogStatus, groups: this.mergedGroups(rows), partial: this.catalogPartial },
      /** provider 未注册的行（catalog 就绪才计算）。 */
      routeGaps: this.routeGapsOf(this.drafts !== void 0 ? this.draftRows() : rows),
      basePresent: Array.isArray(snapshot.base?.roles)
    };
  }
};

// src/client/locales.js
var zh = {
  title: "\u89D2\u8272\u914D\u7F6E",
  description: "\u53EF\u89C6\u5316\u7F16\u8F91\u89D2\u8272 \u2194 \u6A21\u578B\u8DEF\u7531\u3002",
  dirtyBadge: "\u672A\u4FDD\u5B58",
  save: "\u4FDD\u5B58",
  discard: "\u653E\u5F03",
  restoreOfficial: "\u6062\u590D\u5B98\u65B9\u63A8\u8350",
  addRole: "\u65B0\u589E\u89D2\u8272",
  removeRole: "\u5220\u9664",
  retryCatalog: "\u91CD\u8BD5",
  routeGapNotice: "\u4E2A\u89D2\u8272\u7684 provider \u5728\u672C\u673A\u672A\u6CE8\u518C\uFF0C\u4FDD\u5B58\u540E\u4E0D\u4F1A\u751F\u6548",
  fillRoutes: "\u6309\u5F53\u524D\u53EF\u7528\u6A21\u578B\u8865\u9F50",
  fieldToolName: "\u5DE5\u5177\u540D",
  fieldProvider: "\u63D0\u4F9B\u65B9",
  fieldModel: "\u6A21\u578B",
  fieldReasoningEffort: "\u63A8\u7406\u6863\u4F4D",
  fieldTeamCompatible: "Team \u517C\u5BB9",
  teamCompatibleHelp: "\u9ED8\u8BA4\u5173\u95ED\u3002\u4EC5\u5F53\u9ED8\u8BA4 Agent \u9884\u8BBE\u7684 delegation \u7EC4\u76F4\u63A5\u5305\u542B @deepseek-ai/dsh-tool-subagent-control \u65F6\u5F00\u542F\uFF1B\u7F3A\u5C11 control \u7684\u89D2\u8272\u4F1A\u6CE8\u518C\u5931\u8D25\u3002team_task_* \u4EC5\u5728\u6839\u4F1A\u8BDD Team mode \u4E0B\u7531 Host \u63D0\u4F9B\uFF1B\u975E Team \u4F1A\u8BDD\u4E5F\u4F1A\u627F\u62C5 control schema \u6210\u672C\u3002",
  reasoningEffortDefault: "\u9ED8\u8BA4",
  reasoningEffortUnsupported: "\u8BE5\u6A21\u578B\u4E0D\u652F\u6301\u63A8\u7406\u6863\u4F4D",
  modelUnavailable: "\u6A21\u578B\u4E0D\u53EF\u7528",
  fieldPersona: "\u4EBA\u683C\u8BBE\u5B9A",
  fieldSummary: "\u804C\u8D23\u6458\u8981",
  rolesHeading: "\u89D2\u8272",
  roleCount: "\u4E2A\u89D2\u8272",
  roleListAria: "\u89D2\u8272\u5217\u8868",
  roleBuiltin: "\u5185\u7F6E\u89D2\u8272",
  roleCustom: "\u81EA\u5B9A\u4E49\u89D2\u8272",
  modifiedBadge: "\u5DF2\u4FEE\u6539",
  selectRole: "\u9009\u62E9\u89D2\u8272",
  dirtyRoles: "\u4E2A\u89D2\u8272\u6709\u672A\u4FDD\u5B58\u4FEE\u6539",
  dirtyRoleOne: "1 \u4E2A\u89D2\u8272\u6709\u672A\u4FDD\u5B58\u4FEE\u6539",
  sectionIdentity: "\u57FA\u672C\u4FE1\u606F",
  sectionRouting: "\u4E3B\u8DEF\u7531",
  sectionFallback: "\u5907\u7528\u8DEF\u7531",
  sectionPersona: "\u4EBA\u683C\u8BBE\u5B9A",
  fallbackReadOnly: "\u6309\u914D\u7F6E\u987A\u5E8F\u53EA\u8BFB\u5C55\u793A\uFF1B\u8FD9\u4E9B\u914D\u7F6E\u4E0D\u4EE3\u8868\u8FD0\u884C\u671F\u5B9E\u9645\u8DEF\u7531\u3002",
  fallbackEmpty: "\u672A\u914D\u7F6E\u5907\u7528\u8DEF\u7531\u3002",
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
  saveFailed: "\u4FDD\u5B58\u5931\u8D25\uFF1A\u8BF7\u68C0\u67E5\u6807\u7EA2\u5B57\u6BB5\u540E\u91CD\u8BD5",
  catalogLoading: "\u6B63\u5728\u62C9\u53D6\u6A21\u578B\u76EE\u5F55\u2026",
  catalogError: "\u6A21\u578B\u76EE\u5F55\u62C9\u53D6\u5931\u8D25",
  catalogPartial: "\u90E8\u5206\u63D0\u4F9B\u65B9\u4E0D\u53EF\u7528\uFF0C\u5019\u9009\u53EF\u80FD\u4E0D\u5B8C\u6574",
  routeUnavailable: "\u4E0D\u53EF\u7528",
  selectProvider: "\u9009\u62E9\u63D0\u4F9B\u65B9",
  selectModel: "\u9009\u62E9\u6A21\u578B",
  scopeUnavailable: "\u9762\u677F\u6682\u4E0D\u53EF\u7528\uFF1A\u8BBE\u7F6E\u670D\u52A1\u672A\u5C31\u7EEA\u6216\u4E0D\u53EF\u5199",
  // 页面只保留一行状态；层级语义收进 <details> 折叠块（2026-10-21 用户：说明文字太长，直接用户不会看）。
  statusOfficial: "\u5F53\u524D\u751F\u6548\uFF1A\u5B98\u65B9\u63A8\u8350\uFF08\u5185\u7F6E\u8868\uFF09",
  statusCustom: "\u5F53\u524D\u751F\u6548\uFF1A\u9762\u677F\u81EA\u5B9A\u4E49",
  overridesCount: "\u884C\u8986\u76D6",
  modelsDocHint: "\u5185\u7F6E\u8868\u7684\u51FA\u5382\u7ED1\u5B9A\u89C1",
  emptyNotTakeover: "\u6CA1\u6709\u53EF\u7F16\u8F91\u7684\u89D2\u8272\uFF1B\u70B9\u300C\u65B0\u589E\u89D2\u8272\u300D\u624B\u52A8\u6DFB\u52A0\u3002",
  emptyTakeover: "\u6CA1\u6709\u8986\u76D6\u9879\uFF1A\u5168\u90E8\u89D2\u8272\u4F7F\u7528\u5185\u7F6E\u8868\u3002",
  layerSummary: "\u914D\u7F6E\u5C42\u7EA7\u8BF4\u660E",
  // 这里是 UI 文案（React 按**纯文本**渲染，不解析 markdown）——强调只能用「」，
  // 写 **xxx** 会被原样显示成星号（2026-10-20 真机截图发现）。默认折叠，不占版面。
  layerNote: "\u4E24\u5C42\uFF1A\u672C\u9762\u677F\u7684\u8986\u76D6 > \u5185\u7F6E\u8868\u3002\u9762\u677F\u6CA1\u6709\u8986\u76D6\u65F6\uFF0C\u751F\u6548\u7684\u5C31\u662F\u5185\u7F6E\u8868\uFF1B\u300C\u6062\u590D\u5B98\u65B9\u63A8\u8350\u300D\u4F1A\u6E05\u7A7A\u6240\u6709\u8986\u76D6\u3002\u5B8C\u6574\u751F\u6548\u8868\u89C1 /rolegroup doctor\u3002"
};
var en = {
  title: "Role Routing",
  description: "Edit role \u2194 model routes visually.",
  dirtyBadge: "Unsaved",
  save: "Save",
  discard: "Discard",
  restoreOfficial: "Restore official defaults",
  addRole: "Add role",
  removeRole: "Remove",
  retryCatalog: "Retry",
  routeGapNotice: "roles use a provider that is not registered on this machine and will not take effect after saving",
  fillRoutes: "Fill with available models",
  fieldToolName: "Tool name",
  fieldProvider: "Provider",
  fieldModel: "Model",
  fieldReasoningEffort: "Reasoning effort",
  fieldTeamCompatible: "Team compatibility",
  teamCompatibleHelp: "Off by default. Enable only when the default Agent preset has @deepseek-ai/dsh-tool-subagent-control as a direct child of its delegation group; a role without that control row fails to register. team_task_* tools are provided by the Host only in root session Team mode; non-Team sessions still pay the control schema cost.",
  reasoningEffortDefault: "Default",
  reasoningEffortUnsupported: "This model has no reasoning levels",
  modelUnavailable: "Model unavailable",
  fieldPersona: "Persona",
  fieldSummary: "Summary",
  rolesHeading: "Roles",
  roleCount: "roles",
  roleListAria: "Role list",
  roleBuiltin: "Built-in role",
  roleCustom: "Custom role",
  modifiedBadge: "Modified",
  selectRole: "Select role",
  dirtyRoles: "roles have unsaved changes",
  dirtyRoleOne: "1 role has unsaved changes",
  sectionIdentity: "Identity",
  sectionRouting: "Primary route",
  sectionFallback: "Fallback routes",
  sectionPersona: "Persona",
  fallbackReadOnly: "Read-only in configuration order; these entries do not show the route in use at runtime.",
  fallbackEmpty: "No fallback routes configured.",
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
  saveFailed: "Save failed: fix the flagged fields and retry",
  catalogLoading: "Loading model catalog\u2026",
  catalogError: "Failed to load the model catalog",
  catalogPartial: "Some providers failed; candidates may be incomplete",
  routeUnavailable: "unavailable",
  selectProvider: "Select provider",
  selectModel: "Select model",
  scopeUnavailable: "Panel unavailable: the settings service is not ready or not writable",
  // One status line stays visible; the layer semantics live in a collapsed <details> block.
  statusOfficial: "Active: official defaults (built-in table)",
  statusCustom: "Active: panel overrides",
  overridesCount: "overrides",
  modelsDocHint: "Factory bindings for the built-in table:",
  emptyNotTakeover: "No editable roles; add one manually.",
  emptyTakeover: "No overrides: every role uses the built-in table.",
  layerSummary: "How the layers work",
  layerNote: 'Two layers: panel overrides > built-in table. With no override in the panel, the built-in table applies; "Restore official defaults" clears every override. See /rolegroup doctor for the effective table.'
};

// src/client/index.js
var ROLEGROUP_CLIENT_NS = "dsh-rolegroup";
var inject = ["slots", "locale", "remote", "remote.session", "configForms"];
function apply(ctx) {
  ctx.effect(() => ctx.locale.register("rolegroup", { zh, en }), "dsh-rolegroup: dictionaries");
  const t = ctx.locale.bind("rolegroup");
  ctx.effect(() => {
    const loadNavGlyph = globalThis.__dshRgStubImport ?? (() => Promise.resolve().then(() => (init_settings_nav_icon(), settings_nav_icon_exports)));
    return loadNavGlyph().catch(() => void 0).then((mod) => mod === void 0 ? void 0 : ctx.slots.register({
      name: "settings.section.icon",
      id: "rolegroup",
      order: 30,
      label: () => t("title")
    }, mod.NavGlyph));
  }, "dsh-rolegroup: settings nav icon");
  const controller = new RolegroupCardController(ctx.configForms.get(ROLEGROUP_CLIENT_NS), ctx);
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
