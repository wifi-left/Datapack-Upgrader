const test = require("node:test");
const assert = require("node:assert/strict");
const {
    componentSegments,
    componentPlainText,
    resolveColor
} = require("../src/web/component-render.js");

test("resolveColor handles names, hex, shorthand hex, and invalid values", () => {
    assert.equal(resolveColor("red"), "#ff5555");
    assert.equal(resolveColor("dark_blue"), "#0000aa");
    assert.equal(resolveColor("#12ABEF"), "#12abef");
    assert.equal(resolveColor("#abc"), "#aabbcc");
    assert.equal(resolveColor("not_a_color"), null);
});

test("plain strings and lists render as text", () => {
    assert.deepEqual(componentSegments("hello"), [
        { text: "hello", style: {} }
    ]);
    assert.equal(componentPlainText(["a", { text: "b" }, "c"]), "abc");
});

test("object colors and styles produce styled segments", () => {
    const segments = componentSegments({
        text: "hi",
        color: "red",
        bold: true,
        italic: true,
        underlined: true,
        strikethrough: true
    });
    assert.deepEqual(segments, [{
        text: "hi",
        style: {
            color: "#ff5555",
            bold: true,
            italic: true,
            underlined: true,
            strikethrough: true
        }
    }]);
});

test("extra children inherit and can override parent styles", () => {
    const segments = componentSegments({
        text: "a",
        color: "gold",
        bold: true,
        extra: [
            { text: "b" },
            { text: "c", color: "blue", bold: false },
            "d"
        ]
    });
    assert.deepEqual(segments.map((segment) => segment.text), ["a", "b", "c", "d"]);
    assert.equal(segments[0].style.color, "#ffaa00");
    assert.equal(segments[1].style.bold, true);
    assert.equal(segments[2].style.color, "#5555ff");
    assert.equal(segments[2].style.bold, false);
});

test("legacy section-sign codes are parsed into styled segments", () => {
    const segments = componentSegments("\u00a7cRed \u00a7lBold \u00a7rPlain");
    assert.deepEqual(segments.map((segment) => segment.text), ["Red ", "Bold ", "Plain"]);
    assert.equal(segments[0].style.color, "#ff5555");
    assert.equal(segments[1].style.bold, true);
    assert.equal(segments[2].style.bold, undefined);
});

test("translate uses fallback and appends arguments", () => {
    assert.equal(componentPlainText({ translate: "key" }), "key");
    assert.equal(componentPlainText({ translate: "key", fallback: "Fallback" }), "Fallback");
    assert.equal(componentPlainText({ translate: "key", with: ["a", { text: "b" }] }), "key(a, b)");
});

test("hover show_text becomes a segment title", () => {
    const segments = componentSegments({
        text: "hover",
        hover_event: { action: "show_text", value: { text: "tip" } }
    });
    assert.equal(segments[0].title, "tip");
});

test("legacy codes inside object text are parsed", () => {
    const segments = componentSegments({ text: "\u00a7aGreen", color: "gold" });
    assert.equal(segments[0].style.color, "#55ff55");
    assert.equal(segments[0].text, "Green");
});

test("legacy hover show_item uses value.contents", () => {
    const segments = componentSegments({
        text: "hover",
        hoverEvent: { action: "show_item", value: { id: "minecraft:stone" } }
    });
    assert.equal(segments[0].title, "minecraft:stone");
});

test("modern and legacy click events normalize to actions", () => {
    const { clickAction } = require("../src/web/component-render.js");
    assert.deepEqual(clickAction({
        click_event: { action: "run_command", command: "say hi" }
    }), { type: "run_command", command: "say hi" });
    assert.deepEqual(clickAction({
        clickEvent: { action: "open_url", value: "https://example.com" }
    }), { type: "open_url", url: "https://example.com" });
    assert.deepEqual(clickAction({
        clickEvent: { action: "change_page", value: "2" }
    }), { type: "change_page", page: "2" });
    assert.equal(clickAction({ click_event: { action: "open_file" } }), null);
});
