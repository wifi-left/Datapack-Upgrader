const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");
const zlib = require("node:zlib");
const { NBTFILE_PARSER, NBTFILE_SAVER, NBTFILE_SNBT_TOOL } = require("../src/nbt/nbtfile_lib.js");
const { decodeBlockStream } = require("../src/nbt/lz4.js");

function parseLevelDat() {
    const parser = new NBTFILE_PARSER();
    parser.try_load_file_with_gzip(path.join(__dirname, "..", "sample", "nbtfile", "level.dat"));
    return parser.parse();
}

function dataField(root, key) {
    return root.getValue()["Data"].getValue()[key].getValue();
}

test("level.dat survives a gzip parse/save round-trip", () => {
    const original = parseLevelDat();
    const saver = new NBTFILE_SAVER();
    saver.fromMCNBT(original);

    const parser = new NBTFILE_PARSER();
    parser.load_from_raw_data(zlib.gunzipSync(saver.getGzipRaw()));
    const restored = parser.parse();

    assert.equal(dataField(restored, "DataVersion"), dataField(original, "DataVersion"));
    assert.equal(dataField(restored, "LevelName"), dataField(original, "LevelName"));
    assert.equal(dataField(restored, "version"), dataField(original, "version"));
});

test("nbtfile_lib loads without the native lz4 addon", () => {
    assert.doesNotThrow(() => require("../src/nbt/nbtfile_lib.js"));
});

test("empty typed arrays round-trip", () => {
    const { NBTFILE_SNBT_TOOL } = require("../src/nbt/nbtfile_lib.js");
    for (const marker of ["B;", "I;", "L;"]) {
        const once = NBTFILE_SNBT_TOOL.ToSNBT(NBTFILE_SNBT_TOOL.ToMCNBT({ a: [marker] }));
        assert.deepEqual(once, { a: [marker] });
    }
});

test("truncated NBT throws instead of silently zero-filling", () => {
    const parser = new NBTFILE_PARSER();
    // root compound with an empty name, then a byte-array tag with no length
    parser.load_from_raw_data(Buffer.from([10, 0, 0, 7]));
    assert.throws(() => parser.parse(), /Unexpected end of NBT data|Invalid NBT/);
});

function lz4Block(token, payload, originalLength) {
    const header = Buffer.alloc(21);
    header.write("LZ4Block", 0, "ascii");
    header[8] = token;
    header.writeUInt32LE(payload.length, 9);
    header.writeUInt32LE(originalLength, 13);
    header.writeUInt32LE(0, 17);
    return Buffer.concat([header, payload]);
}

test("LZ4 block streams decode raw and compressed blocks", () => {
    const rawPayload = Buffer.from("hello");
    const raw = lz4Block(0x10, rawPayload, rawPayload.length);
    // token 0x10: one literal ('a'), then a match of length 4 at offset 1
    const compressedPayload = Buffer.from([0x10, 0x61, 0x01, 0x00]);
    const compressed = lz4Block(0x20, compressedPayload, 5);
    const decoded = decodeBlockStream(Buffer.concat([raw, compressed]));
    assert.equal(decoded.toString(), "helloaaaaa");
});

test("heterogeneous SNBT lists survive the binary bridge", () => {
    const input = { list: ['"a"', { text: '"b"' }, '"c"'] };
    const expected = JSON.parse(JSON.stringify(input));

    const mcnbt = NBTFILE_SNBT_TOOL.ToMCNBT(JSON.parse(JSON.stringify(input)));
    const saver = new NBTFILE_SAVER();
    saver.fromMCNBT(mcnbt);

    const parser = new NBTFILE_PARSER();
    parser.load_from_raw_data(saver.get_raw());
    const out = NBTFILE_SNBT_TOOL.ToSNBT(parser.parse());
    assert.deepEqual(out, expected);
});
