// Shared text-component format rules for the Translator and the Tools pages.
//
// Modern (1.21.5+/26.x): snake_case click_event/hover_event, inline SNBT
// components, dialogs.
// Legacy (1.21–1.21.4): camelCase clickEvent/hoverEvent, JSON-string
// components, old value/contents event fields.

const { parseSnbtTyped } = require("../../nbt/snbt-parser.js");

const TRANSLATE_FORMATS = ["modern", "legacy"];
const DEFAULT_TRANSLATE_FORMAT = "modern";

const LEGACY_TO_MODERN_FIELDS = {
    clickEvent: "click_event",
    hoverEvent: "hover_event"
};
const MODERN_TO_LEGACY_FIELDS = {
    click_event: "clickEvent",
    hover_event: "hoverEvent"
};

// Click-event action fields that moved between 1.21–1.21.4 and 1.21.5+.
// `numeric` means the modern field is an integer (change_page).
const CLICK_ACTION_FIELDS = {
    run_command: { legacy: "value", modern: "command" },
    suggest_command: { legacy: "value", modern: "command" },
    open_url: { legacy: "value", modern: "url" },
    change_page: { legacy: "value", modern: "page", numeric: true },
    show_dialog: { legacy: "value", modern: "dialog" }
};

// Keys that make a JSON object recognizable as a text component. A string that
// parses to an object with none of these stays plain text in legacy mode.
const COMPONENT_KEYS = new Set([
    "text", "translate", "fallback", "extra", "with",
    "click_event", "clickEvent", "hover_event", "hoverEvent",
    "score", "selector", "keybind", "nbt", "interpret",
    "font", "color", "bold", "italic", "underlined", "strikethrough",
    "obfuscated", "shadow_color", "insertion"
]);

const DIALOG_TYPES = new Set(["notice", "confirmation", "multi_action", "server_links", "dialog_list"]);
const DIALOG_SHAPE_KEYS = [
    "title", "external_title", "body", "inputs", "actions", "yes", "no",
    "action", "exit_action", "dialogs"
];

function normalizeTranslateFormat(value) {
    const format = value == null || value === "" ? DEFAULT_TRANSLATE_FORMAT : String(value).toLowerCase();
    if (!TRANSLATE_FORMATS.includes(format)) {
        throw new Error(`Unknown text format '${value}'. Supported: ${TRANSLATE_FORMATS.join(", ")}`);
    }
    return format;
}

function stripNamespace(value) {
    const text = String(value);
    return text.startsWith("minecraft:") ? text.slice("minecraft:".length) : text;
}

function isPlainObject(value) {
    return value != null && typeof value === "object" && !Array.isArray(value);
}

function isTextComponentObject(value) {
    if (!isPlainObject(value)) return false;
    for (const key of Object.keys(value)) {
        if (COMPONENT_KEYS.has(key)) return true;
    }
    return false;
}

// A parsed JSON value counts as a component when it is an object with component
// fields, or an array of components/strings.
function isTextComponent(value) {
    if (Array.isArray(value)) {
        return value.length > 0 && value.every((element) =>
            typeof element === "string" || isTextComponent(element)
        );
    }
    return isTextComponentObject(value);
}

function normalizePathForDialogCheck(relativePath) {
    return String(relativePath || "").replace(/\\/g, "/");
}

function isDialogPath(relativePath) {
    const parts = normalizePathForDialogCheck(relativePath).split("/");
    const index = parts.indexOf("dialog");
    return index > 0 && index < parts.length - 1;
}

function isDialogDocument(value) {
    if (!isPlainObject(value)) return false;
    if (typeof value.type !== "string" || !DIALOG_TYPES.has(stripNamespace(value.type))) {
        return false;
    }
    return DIALOG_SHAPE_KEYS.some((key) => Object.prototype.hasOwnProperty.call(value, key));
}

// Decode an SNBT quoted string literal only. Returns { value, quote } or null.
function parseQuotedSnbtString(text) {
    if (typeof text !== "string") return null;
    const trimmed = text.trim();
    if (trimmed.length < 2) return null;
    const quote = trimmed[0];
    if (quote !== '"' && quote !== "'") return null;
    try {
        const node = parseSnbtTyped(trimmed);
        if (node.type !== "string") return null;
        return { value: node.value, quote };
    } catch (e) {
        return null;
    }
}

// Legacy item components and command arguments can carry a component as a JSON
// string. Returns the parsed component and the SNBT quote style to restore.
function decodeLegacyJsonComponent(text) {
    const literal = parseQuotedSnbtString(text);
    if (literal == null) return null;
    let parsed;
    try {
        parsed = JSON.parse(literal.value);
    } catch (e) {
        return null;
    }
    if (!isTextComponent(parsed)) return null;
    return { component: parsed, quote: literal.quote };
}

function escapeSnbtQuoted(value, quote) {
    if (quote === "'") {
        return value.replace(/\\/g, "\\\\").replace(/'/g, "\\'");
    }
    return JSON.stringify(value).slice(1, -1);
}

// Encode a component back into the original legacy representation: a single- or
// double-quoted SNBT string containing JSON, or raw JSON when the input was not
// quoted.
function encodeLegacyJsonComponent(component, quote = "'") {
    const json = JSON.stringify(component);
    if (quote == null) return json;
    return quote + escapeSnbtQuoted(json, quote) + quote;
}

module.exports = {
    TRANSLATE_FORMATS,
    DEFAULT_TRANSLATE_FORMAT,
    LEGACY_TO_MODERN_FIELDS,
    MODERN_TO_LEGACY_FIELDS,
    CLICK_ACTION_FIELDS,
    COMPONENT_KEYS,
    DIALOG_TYPES,
    normalizeTranslateFormat,
    stripNamespace,
    isPlainObject,
    isTextComponentObject,
    isTextComponent,
    isDialogPath,
    isDialogDocument,
    parseQuotedSnbtString,
    decodeLegacyJsonComponent,
    encodeLegacyJsonComponent
};
