const test = require("node:test");
const assert = require("node:assert/strict");
const { upgradePackMeta, resolveTarget, PACK_META_TARGETS } = require("../src/web/pack-meta.js");

function parse(output) {
    return JSON.parse(output);
}

test("old pack_format upgrades to min_format/max_format for 26.4", () => {
    const input = JSON.stringify({
        pack: {
            pack_format: 61,
            description: "My pack",
            supported_formats: [61, 64]
        },
        extra: { keep: true }
    });
    const output = parse(upgradePackMeta(input, "26.4"));
    assert.deepEqual(output.pack.min_format, [129, 0]);
    assert.deepEqual(output.pack.max_format, [129, 0]);
    assert.equal(output.pack.pack_format, undefined);
    assert.equal(output.pack.supported_formats, undefined);
    assert.equal(output.pack.description, "My pack");
    assert.deepEqual(output.extra, { keep: true });
});

test("already-upgraded min/max files are overwritten for 26.3", () => {
    const input = JSON.stringify({
        pack: { min_format: [100, 1], max_format: [110, 2], description: { text: "x" } }
    });
    const output = parse(upgradePackMeta(input, "26.3"));
    assert.deepEqual(output.pack.min_format, [121, 0]);
    assert.deepEqual(output.pack.max_format, [121, 0]);
    assert.deepEqual(output.pack.description, { text: "x" });
});

test("targets below 82 write an integer pack_format and drop the range fields", () => {
    const input = JSON.stringify({
        pack: {
            min_format: [121, 0],
            max_format: [129, 0],
            supported_formats: [100, 110],
            description: "old"
        }
    });
    const output = parse(upgradePackMeta(input, { major: 81, minor: 5 }));
    assert.equal(output.pack.pack_format, 81);
    assert.equal(output.pack.min_format, undefined);
    assert.equal(output.pack.max_format, undefined);
    assert.equal(output.pack.supported_formats, undefined);
    assert.equal(output.pack.description, "old");
});

test("custom major.minor strings are accepted for both sides of format 82", () => {
    const input = JSON.stringify({ pack: { pack_format: 1 } });
    const modern = parse(upgradePackMeta(input, "82.0"));
    assert.deepEqual(modern.pack.min_format, [82, 0]);
    assert.deepEqual(modern.pack.max_format, [82, 0]);

    const legacy = parse(upgradePackMeta(JSON.stringify({ pack: { min_format: [82, 0] } }), "61.2"));
    assert.equal(legacy.pack.pack_format, 61);
    assert.equal(legacy.pack.min_format, undefined);
});

test("pretty output uses four-space indentation", () => {
    const output = upgradePackMeta(JSON.stringify({ pack: { pack_format: 1 } }), "26.3");
    assert.match(output, /^    "pack": \{/m);
    assert.match(output, /\n {8}"min_format"/);
});

test("invalid JSON, missing pack and unknown targets are rejected", () => {
    assert.throws(() => upgradePackMeta("{", "26.4"), /Invalid pack\.mcmeta JSON/);
    assert.throws(() => upgradePackMeta("[]", "26.4"), /JSON object/);
    assert.throws(() => upgradePackMeta(JSON.stringify({ description: "x" }), "26.4"), /"pack" object/);
    assert.throws(() => upgradePackMeta(JSON.stringify({ pack: {} }), "nope"), /Unknown pack target/);
    assert.throws(() => upgradePackMeta(JSON.stringify({ pack: {} }), { major: -1, minor: 0 }), /non-negative/);
});

test("resolveTarget exposes the UI presets", () => {
    assert.deepEqual(PACK_META_TARGETS.map((target) => target.id), ["26.3", "26.4"]);
    assert.deepEqual(resolveTarget("26.3"), { major: 121, minor: 0 });
    assert.deepEqual(resolveTarget("26.4"), { major: 129, minor: 0 });
    assert.deepEqual(resolveTarget({ major: 90, minor: 3 }), { major: 90, minor: 3 });
});
