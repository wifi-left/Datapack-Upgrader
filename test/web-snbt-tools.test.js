const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const {
    textToTyped,
    typedToText,
    typedToPrettyText,
    formatText,
    compressText,
    typedToPlainJson,
    plainJsonToTyped,
    typedToTypedJson,
    typedJsonToTyped,
    importBinary,
    exportBinary
} = require("../src/web/snbt-tools.js");

const SAMPLE_DIR = path.join(__dirname, "..", "sample", "nbtfile");

test("SNBT text and typed tree round-trip", () => {
    const text = '{a:1b,b:"123",c:true,d:[1,{text:"b"},"c"],e:[I;1,2],f:1.5f,g:1L}';
    const node = textToTyped(text);
    assert.equal(node.type, "compound");
    assert.equal(node.value.b.value, "123");
    assert.equal(typedToText(node), '{a:1b,b:"123",c:true,d:[1,{text:b},c],e:[I;1,2],f:1.5f,g:1L}');
    assert.deepEqual(textToTyped(typedToText(node)), node);
});

test("formatted SNBT (spaces and newlines) parses", () => {
    const node = textToTyped(`{
        "a": 1,
        "b": [
            2,
            3
        ],
        "c": { "nested": true }
    }`);
    assert.equal(typedToText(node), '{a:1,b:[2,3],c:{nested:true}}');
});

test("pretty formatter indents nested SNBT and compresses back", () => {
    const text = '{a:1,b:[1,{c:true}],d:{e:"hello world"},f:[I;1,2]}';
    const pretty = typedToPrettyText(textToTyped(text));
    assert.equal(pretty, [
        "{",
        "    a: 1,",
        "    b: [",
        "        1,",
        "        {",
        "            c: true",
        "        }",
        "    ],",
        "    d: {",
        '        e: "hello world"',
        "    },",
        "    f: [I;1,2]",
        "}"
    ].join("\n"));
    assert.deepEqual(textToTyped(pretty), textToTyped(text));
    assert.equal(compressText(pretty), text);
    assert.equal(formatText(text), pretty);
});

test("pretty formatter keeps empty containers compact", () => {
    assert.equal(typedToPrettyText(textToTyped("{}")), "{}");
    assert.equal(typedToPrettyText(textToTyped("[]")), "[]");
    assert.equal(typedToPrettyText(textToTyped("[B;]")), "[B;]");
    assert.equal(typedToPrettyText(textToTyped("5")), "5");
});

test("plain JSON conversion is lossy and reports null", () => {
    const node = textToTyped('{a:1b,b:"txt",c:1.5d,d:[I;1,2],e:1L}');
    const plain = typedToPlainJson(node);
    assert.deepEqual(plain, { a: 1, b: "txt", c: 1.5, d: [1, 2], e: 1 });

    const warnings = [];
    const back = plainJsonToTyped({ i: 1, d: 1.5, s: "x", b: true, l: [1, "2"], o: { k: 3 }, n: null }, warnings);
    assert.deepEqual(back.value.i, { type: "int", value: 1 });
    assert.deepEqual(back.value.d, { type: "double", value: 1.5 });
    assert.deepEqual(back.value.l, {
        type: "list",
        value: [{ type: "int", value: 1 }, { type: "string", value: "2" }]
    });
    assert.deepEqual(back.value.o, { type: "compound", value: { k: { type: "int", value: 3 } } });
    assert.deepEqual(back.value.n, { type: "string", value: "null" });
    assert.deepEqual(warnings, ["json.nullWarning"]);
});

test("typed JSON keeps long values as decimal strings", () => {
    const node = textToTyped("{big:9223372036854775807L,arr:[L;1L,2L]}");
    const json = typedToTypedJson(node);
    assert.equal(json.value.big.value, "9223372036854775807");
    assert.deepEqual(json.value.arr, { type: "long_array", value: ["1", "2"] });
    assert.deepEqual(typedJsonToTyped(JSON.parse(JSON.stringify(json))), node);
});

test("typed JSON validation rejects bad values", () => {
    assert.throws(() => typedJsonToTyped({ type: "long", value: 12 }), /decimal string/);
    assert.throws(() => typedJsonToTyped({ type: "byte", value: 200 }), /out of range/);
    assert.throws(() => typedJsonToTyped({ type: "list", value: [{ type: "nope", value: 1 }] }), /unknown type/);
    assert.throws(() => typedJsonToTyped({ type: "compound", value: [] }), /compound value/);
    assert.throws(() => typedJsonToTyped({ value: 1 }), /missing type/);
});

test("binary import/export round-trips level.dat in gzip and raw form", () => {
    const gz = fs.readFileSync(path.join(SAMPLE_DIR, "level.dat"));
    const imported = importBinary(gz);
    assert.equal(imported.gzipped, true);
    assert.equal(imported.typed.type, "compound");
    assert.ok(imported.snbt.length > 0);

    const raw = exportBinary(imported.typed, { gzip: false });
    assert.ok(raw instanceof Uint8Array);
    assert.notEqual(raw[0], 0x1f);
    const rawImported = importBinary(raw);
    assert.equal(rawImported.gzipped, false);
    assert.deepEqual(rawImported.typed, imported.typed);

    const regzipped = exportBinary(imported.typed, { gzip: true });
    assert.equal(regzipped[0], 0x1f);
    assert.equal(regzipped[1], 0x8b);
    assert.deepEqual(importBinary(regzipped).typed, imported.typed);
});

test("binary import rejects region files and non-compound roots", () => {
    const mca = fs.readFileSync(path.join(SAMPLE_DIR, "r.0.0.mca"));
    assert.throws(() => importBinary(mca), /region|\.mca/i);
    assert.throws(() => exportBinary({ type: "list", value: [] }), /compound/);
});

test("binary import rejects corrupt data with a clear message", () => {
    assert.throws(() => importBinary(new Uint8Array([1, 2, 3, 4])), /valid .*NBT/i);
    assert.throws(() => importBinary(new Uint8Array([0x1f, 0x8b, 1, 2, 3])), /gzip/i);
});
