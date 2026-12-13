const test = require("node:test");
const assert = require("node:assert/strict");
const { parseBlockArg } = require("../src/command/mccommand.js");
const { ERROR_MESSAGES } = require("../src/io/messages.js");
const NBTStream = require("../src/nbt/nbtstream.js");

test("block arguments with only an NBT compound parse", () => {
    assert.doesNotThrow(() => parseBlockArg("chest{Items:[]}"));
});

test("syntax errors use the prefix the warning collector recognizes", () => {
    assert.match(ERROR_MESSAGES.NOT_ENOUGHT_ARGUMENTS, /^## SyntaxError: /);
    assert.match(ERROR_MESSAGES.UNKNOWN_ARGUMENTS, /^## SyntaxError: /);
});

test("an empty NBT stream returns a zero-length buffer", () => {
    const stream = new NBTStream();
    stream.end();
    assert.equal(stream.getBuffer().length, 0);
});
