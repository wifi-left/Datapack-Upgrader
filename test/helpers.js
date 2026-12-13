const { Settings } = require("../src/io/settings.js");

function resetSettings() {
    Object.assign(Settings, {
        OutputFile: null,
        OutputFilePath: "test://file",
        debugMode: false,
        jsonMode: false,
        warningMessages: "",
        nowLine: 0,
        nowFile: "test://file",
        noWarnings: false,
        beforeLog_once: null,
        result: null,
        warningMessagesRaw: "",
        relativeFilePath: null,
        noRepeat: false,
        enableBinary: false,
        hasLog: false
    });
}

function captureWith(transformFn, command, setup = () => {}) {
    resetSettings();
    setup(Settings);
    const written = [];
    Settings.OutputFile = {
        write(chunk) {
            written.push(String(chunk));
        }
    };
    const output = transformFn(command);
    return {
        output,
        warnings: Settings.warningMessages,
        rawWarnings: Settings.warningMessagesRaw,
        written: written.join("")
    };
}

function capture(transformFn, command) {
    return captureWith(transformFn, command);
}

module.exports = { resetSettings, capture, captureWith };
