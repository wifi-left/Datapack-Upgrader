// Browser-safe upgrade helpers. Both functions run synchronously and restore
// the global Settings object before returning.
const { upgraderVersions } = require("../registry.js");
const { Settings } = require("../io/settings.js");

const SETTING_KEYS = [
    "OutputFile", "OutputFilePath", "warningMessages", "warningMessagesRaw",
    "hasLog", "nowLine", "nowFile", "jsonMode"
];

function saveSettings() {
    const snapshot = {};
    for (const key of SETTING_KEYS) snapshot[key] = Settings[key];
    return snapshot;
}

function restoreSettings(snapshot) {
    for (const key of SETTING_KEYS) Settings[key] = snapshot[key];
}

function beginCapture(filePath) {
    Settings.OutputFile = { write() {} };
    Settings.OutputFilePath = filePath;
    Settings.warningMessages = "";
    Settings.warningMessagesRaw = "";
    Settings.hasLog = false;
    Settings.nowFile = filePath;
    Settings.nowLine = 0;
}

function captureResult(output) {
    return {
        output,
        warnings: Settings.warningMessages,
        rawWarnings: Settings.warningMessagesRaw
    };
}

function resolveProfile(profileId) {
    const profile = upgraderVersions[profileId];
    if (profile == null) {
        throw new Error(`Unknown upgrade profile: ${profileId}. Supported: ${Object.keys(upgraderVersions).join(", ")}`);
    }
    return profile;
}

function warningComments(rawWarnings) {
    return String(rawWarnings || "")
        .replace(/\r/g, "")
        .split("\n")
        .map((line) => line.replace(/\s+in file .*$/, "").trim())
        .filter((line) => line !== "");
}

function transformLines(text, profile, filePath) {
    const lines = String(text).replace(/\r/g, "").split("\n");
    const output = [];
    for (let i = 0; i < lines.length; i++) {
        let command = lines[i].trim();
        while (command.endsWith("\\")) {
            command = command.slice(0, -1);
            i++;
            if (i >= lines.length) throw new Error("Wrong '\\' at the end of the file.");
            command += lines[i].trim();
        }
        Settings.nowLine = i;
        Settings.nowFile = filePath;
        Settings.hasLog = false;
        const warningStart = Settings.warningMessagesRaw.length;
        const transformed = profile.transformCommand(command);
        const emitted = Settings.warningMessagesRaw.slice(warningStart);
        for (const comment of warningComments(emitted)) {
            output.push(comment);
        }
        output.push(transformed);
    }
    return output.join("\n");
}

function upgradeText(text, profileId) {
    const profile = resolveProfile(profileId);
    const snapshot = saveSettings();
    try {
        beginCapture("inline.mcfunction");
        const output = transformLines(text, profile, "inline.mcfunction");
        return captureResult(output);
    } finally {
        restoreSettings(snapshot);
    }
}

function upgradeFile(name, content, profileId) {
    const profile = resolveProfile(profileId);
    const fileName = name || "input.mcfunction";
    const isJson = /\.json$/i.test(fileName);
    const snapshot = saveSettings();

    try {
        beginCapture(fileName);
        if (isJson) {
            const text = String(content);
            const transformed = profile.transformJSON ? profile.transformJSON(text) : text;
            return { ...captureResult(transformed == null ? text : transformed), isJson: true };
        }
        const output = transformLines(content, profile, fileName);
        return { ...captureResult(output), isJson: false };
    } finally {
        restoreSettings(snapshot);
    }
}

module.exports = { upgradeText, upgradeFile };
