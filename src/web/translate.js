// Browser-safe Translator helpers for get/reskey modes.
const { translationModes } = require("../transform/translate/registry.js");
const { normalizeTranslateFormat } = require("../transform/translate/format.js");
const { Settings } = require("../io/settings.js");

const SETTING_KEYS = [
    "OutputFile", "OutputFilePath", "relativeFilePath", "result", "applyTextMap", "noRepeat",
    "warningMessages", "warningMessagesRaw", "hasLog", "nowLine", "nowFile", "jsonMode",
    "translateFormat"
];
const BINARY_EXTENSIONS = new Set([".dat", ".nbt", ".mca"]);

function saveSettings() {
    const snapshot = {};
    for (const key of SETTING_KEYS) snapshot[key] = Settings[key];
    return snapshot;
}

function restoreSettings(snapshot) {
    for (const key of SETTING_KEYS) Settings[key] = snapshot[key];
}

function resolveMode(modeId) {
    const mode = translationModes[modeId];
    if (mode == null || mode.notImplemented) {
        throw new Error(`Unknown translate mode: ${modeId}. Supported: ${Object.keys(translationModes).filter((id) => !translationModes[id].notImplemented).join(", ")}`);
    }
    return mode;
}

function namespaceFromName(name) {
    const text = String(name || "").replace(/\\/g, "/").replace(/^\.?\//, "");
    const base = text.split("/").pop() || "";
    const dot = base.lastIndexOf(".");
    return dot > 0 ? text.slice(0, text.length - (base.length - dot)) : text;
}

function extensionOf(name) {
    const text = String(name || "").replace(/\\/g, "/");
    const base = text.split("/").pop() || "";
    const dot = base.lastIndexOf(".");
    return dot >= 0 ? base.slice(dot).toLowerCase() : "";
}

function forEachCommand(text, callback) {
    const lines = String(text).replace(/\r/g, "").split("\n");
    for (let i = 0; i < lines.length; i++) {
        let command = lines[i].trim();
        while (command.endsWith("\\")) {
            command = command.slice(0, -1);
            i++;
            if (i >= lines.length) throw new Error("Wrong '\\' at the end of the file.");
            command += lines[i].trim();
        }
        Settings.nowLine = i;
        Settings.hasLog = false;
        callback(command);
    }
}

function beginCapture(namespace, mode, initialResult, textMap) {
    Settings.OutputFile = { write() {} };
    Settings.OutputFilePath = `${namespace}.mcfunction`;
    Settings.relativeFilePath = namespace;
    Settings.result = mode.id === "get"
        ? null
        : (initialResult != null ? initialResult : {});
    Settings.applyTextMap = textMap != null ? textMap : null;
    Settings.noRepeat = false;
    Settings.warningMessages = "";
    Settings.warningMessagesRaw = "";
    Settings.hasLog = false;
    Settings.nowFile = `${namespace}.mcfunction`;
    Settings.nowLine = 0;
}

function captureResult(output) {
    return {
        output,
        result: Settings.result,
        warnings: Settings.warningMessages,
        rawWarnings: Settings.warningMessagesRaw
    };
}

function resolveFormat(options) {
    const value = typeof options === "string" ? options : options && options.format;
    return normalizeTranslateFormat(value);
}

function translateText(text, modeId, namespace = "inline", options = {}) {
    const mode = resolveMode(modeId);
    const format = resolveFormat(options);
    const scope = namespace || "inline";
    const snapshot = saveSettings();

    try {
        Settings.translateFormat = format;
        beginCapture(scope, mode, options.lang, options.textMap);
        return translateTextWithMode(String(text), mode);
    } finally {
        restoreSettings(snapshot);
    }
}

function translateJsonWithMode(text, mode) {
    const chunks = [];
    if (mode.id === "get") {
        Settings.OutputFile = {
            write(chunk) {
                chunks.push(String(chunk));
            }
        };
    }
    const transformed = mode.transformJSON ? mode.transformJSON(text) : text;
    if (mode.id === "get") {
        const templates = chunks.join("")
            .replace(/\r/g, "")
            .split("\n")
            .filter((line) => line !== "" && !line.startsWith("##"));
        return captureResult(templates);
    }
    return captureResult(transformed == null ? text : transformed);
}

function translateFile(name, content, modeId, options = {}) {
    const mode = resolveMode(modeId);
    const format = resolveFormat(options);
    const fileName = name || "input.mcfunction";
    const namespace = namespaceFromName(fileName) || "inline";
    const ext = extensionOf(fileName);
    const snapshot = saveSettings();

    try {
        Settings.translateFormat = format;
        beginCapture(namespace, mode, options.lang, options.textMap);

        if (ext === ".json") {
            const text = String(content);
            const output = translateJsonWithMode(text, mode);
            return {
                ...output,
                isJson: true,
                namespace
            };
        }

        // Reuse the text path without re-saving the settings snapshot.
        const output = translateTextWithMode(String(content), mode);
        return { ...output, isJson: false, namespace };
    } finally {
        restoreSettings(snapshot);
    }
}

function translateTextWithMode(text, mode) {
    const commands = [];
    if (mode.id === "get") {
        const chunks = [];
        Settings.OutputFile = {
            write(chunk) {
                chunks.push(String(chunk));
            }
        };
        forEachCommand(text, (command) => {
            mode.transformCommand(command);
        });
        const templates = chunks.join("")
            .replace(/\r/g, "")
            .split("\n")
            .filter((line) => line !== "" && !line.startsWith("##"));
        return captureResult(templates);
    }

    Settings.OutputFile = { write() {} };
    forEachCommand(text, (command) => {
        const output = mode.transformCommand(command);
        commands.push(output == null ? "" : String(output));
    });
    return captureResult(commands);
}

function isBinaryName(name) {
    return BINARY_EXTENSIONS.has(extensionOf(name));
}

// Multi-file convenience wrapper used by the UI: computes one namespace per
// file, aggregates reskey results, and reports duplicate keys/namespaces.
function translateFiles(files, modeId, options = {}) {
    const mode = resolveMode(modeId);
    resolveFormat(options);
    const results = [];
    const skipped = [];
    const duplicateKeys = [];
    const duplicateNamespaces = [];
    const namespaces = new Set();
    const aggregated = {};
    let warnings = "";
    let rawWarnings = "";

    for (const file of files) {
        const name = file && file.name ? file.name : "input.mcfunction";
        if (isBinaryName(name)) {
            skipped.push({ name, reason: "binary" });
            continue;
        }
        const result = translateFile(name, file.content, modeId, options);
        if (namespaces.has(result.namespace)) duplicateNamespaces.push(result.namespace);
        namespaces.add(result.namespace);
        warnings += result.warnings || "";
        rawWarnings += result.rawWarnings || "";
        if (mode.id === "reskey" && result.result != null) {
            for (const key of Object.keys(result.result)) {
                if (Object.prototype.hasOwnProperty.call(aggregated, key)) duplicateKeys.push(key);
                aggregated[key] = result.result[key];
            }
        }
        results.push({ name, ...result });
    }

    return {
        files: results,
        result: mode.id === "reskey" ? aggregated : null,
        duplicateKeys,
        duplicateNamespaces,
        skipped,
        warnings,
        rawWarnings
    };
}

module.exports = {
    translateText,
    translateFile,
    translateFiles,
    namespaceFromName,
    isBinaryName
};
