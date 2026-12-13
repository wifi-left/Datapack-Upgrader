const test = require("node:test");
const assert = require("node:assert/strict");
const { lineDiff } = require("../src/web/diff-tools.js");

test("lineDiff marks removed and added lines", () => {
    const segments = lineDiff("a\nb\nc", "a\nB\nc");
    assert.deepEqual(segments, [
        { type: "context", text: "a" },
        { type: "removed", text: "b" },
        { type: "added", text: "B" },
        { type: "context", text: "c" }
    ]);
});

test("lineDiff handles appended and deleted lines", () => {
    assert.deepEqual(lineDiff("a\nb", "a\nb\nc"), [
        { type: "context", text: "a" },
        { type: "context", text: "b" },
        { type: "added", text: "c" }
    ]);
    assert.deepEqual(lineDiff("a\nb\nc", "a\nc"), [
        { type: "context", text: "a" },
        { type: "removed", text: "b" },
        { type: "context", text: "c" }
    ]);
});

test("lineDiff handles empty inputs", () => {
    assert.deepEqual(lineDiff("", ""), []);
    assert.deepEqual(lineDiff("", "x"), [{ type: "added", text: "x" }]);
    assert.deepEqual(lineDiff("x", ""), [{ type: "removed", text: "x" }]);
});
