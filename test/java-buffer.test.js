const test = require("node:test");
const assert = require("node:assert/strict");
const {
    JavaBufferUtils,
    readBigInt64BE,
    writeBigInt64BE
} = require("../src/nbt/java_buffer_utils.js");

test("long round-trips through the Node Buffer implementation", () => {
    for (const value of [0n, 1n, -1n, 1234567890123n, -1234567890123n,
        (BigInt(1) << BigInt(63)) - BigInt(1), -(BigInt(1) << BigInt(63))]) {
        const buffer = JavaBufferUtils.toLong(value);
        assert.equal(JavaBufferUtils.fromLong(buffer), value);
    }
});

test("long reads fall back when readBigInt64BE is unavailable", () => {
    const buffer = {
        readInt32BE: () => -1,
        readUInt32BE: () => 0xFFFFFFFF
    };
    assert.equal(readBigInt64BE(buffer, 0), -1n);
    const positive = {
        readInt32BE: () => 0,
        readUInt32BE: () => 1
    };
    assert.equal(readBigInt64BE(positive, 0), 1n);
});

test("long writes fall back when writeBigInt64BE is unavailable", () => {
    let high = null;
    let low = null;
    const buffer = {
        writeInt32BE(value) {
            high = value;
        },
        writeUInt32BE(value) {
            low = value;
        }
    };
    writeBigInt64BE(buffer, -1n, 0);
    assert.equal(high, -1);
    assert.equal(low, 0xFFFFFFFF);

    writeBigInt64BE(buffer, 1n, 0);
    assert.equal(high, 0);
    assert.equal(low, 1);
});

test("long writes reject values outside signed 64-bit", () => {
    const buffer = {
        writeInt32BE() {},
        writeUInt32BE() {}
    };
    assert.throws(
        () => writeBigInt64BE(buffer, BigInt(1) << BigInt(63), 0),
        /out of range/
    );
});
