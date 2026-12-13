const test = require("node:test");
const assert = require("node:assert/strict");
const reskey = require("../src/transform/translate/translation_reskey.js");
const { captureWith } = require("./helpers");

test("reskey folder mode emits a key for text", () => {
    const { output } = captureWith(
        reskey.transformCommand,
        `tellraw @a {"text":"hi"}`,
        (settings) => {
            settings.relativeFilePath = "a.mcfunction";
            settings.result = {};
        }
    );
    assert.match(output, /translate:"mt\.a\.key_\d+"/);
    assert.ok(Object.values(reskeySettings()).includes("hi"));
});

function reskeySettings() {
    return require("../src/io/settings.js").Settings.result;
}

test("single-file reskey does not crash", () => {
    const { warnings } = captureWith(
        reskey.transformCommand,
        `tellraw @a {"text":"hi"}`,
        (settings) => {
            settings.relativeFilePath = null;
            settings.result = {};
        }
    );
    assert.doesNotMatch(warnings, /path/i);
});

test("hover show_text value is translated", () => {
    captureWith(
        reskey.transformCommand,
        `tellraw @a {"text":"hi","hover_event":{"action":"show_text","value":"tip"}}`,
        (settings) => {
            settings.relativeFilePath = "a.mcfunction";
            settings.result = {};
        }
    );
    assert.ok(Object.values(reskeySettings()).includes("tip"));
});
