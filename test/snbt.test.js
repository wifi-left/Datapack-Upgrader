const test = require("node:test");
const assert = require("node:assert/strict");
const { NBTParser } = require("../src/nbt/NBTParser.js");
const { NBTools, getNbtContent, getNbtType } = require("../src/nbt/snbt.js");

test("SNBT parser preserves quoted and unquoted names/values", () => {
    const parsed = NBTParser('{name:"123",plain:123,unquoted:foo,quoted:"foo"}');
    assert.equal(parsed.name, '"123"');
    assert.equal(parsed.plain, '123');
    assert.equal(parsed.unquoted, 'foo');
    assert.equal(parsed.quoted, '"foo"');
    assert.equal(getNbtType(parsed.name), 'string');
    assert.equal(getNbtType(parsed.plain), 'int');
    assert.equal(getNbtContent(parsed.name), '123');
    assert.equal(getNbtContent(parsed.plain), 123);
});

test("SNBT serializer keeps quoted numeric strings quoted", () => {
    assert.equal(NBTools.ToString({ a: '"123"', b: '123' }), '{a:"123",b:123}');
});

test("unquoted SNBT keys and values are accepted", () => {
    const parsed = NBTParser('{text:hello, count:1b}');
    assert.equal(parsed.text, 'hello');
    assert.equal(parsed.count, '1b');
    assert.equal(NBTools.ToString(parsed), '{text:hello,count:1b}');
});

test("formatted SNBT with spaces and newlines parses", () => {
    const parsed = NBTParser(`{
        "text": "hi",
        "color": "red",
        "list": [
            1,
            2,
            { "nested": true }
        ]
    }`);
    assert.equal(parsed.text, '"hi"');
    assert.equal(parsed.color, '"red"');
    assert.deepEqual(parsed.list, ['1', '2', { nested: true }]);
});

test("whitespace around tokens does not leak into values", () => {
    const parsed = NBTParser('{ a : 1 , b : [ 1, 2, 3 ] , c :\t"x y" }');
    assert.equal(parsed.a, '1');
    assert.deepEqual(parsed.b, ['1', '2', '3']);
    assert.equal(parsed.c, '"x y"');
    assert.deepEqual(NBTParser('\n {a:1} \n'), { a: '1' });
});
