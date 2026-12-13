const test = require("node:test");
const assert = require("node:assert/strict");
const {
    parseTyped,
    toSNBT,
    toLegacy,
    fromLegacy,
    isTypedNode
} = require("../src/nbt/typed.js");
const { toMCNBT, fromMCNBT } = require("../src/nbt/typed-binary.js");
const { NBTFILE_SAVER, NBTFILE_PARSER } = require("../src/nbt/nbtfile_lib.js");
const { NBTools } = require("../src/nbt/snbt.js");

const SAMPLE = '{a:1b,b:"123",c:true,d:[1,{text:"b"},"c"],e:[I;1,2],f:1.5f,g:1L}';

test("parseTyped builds one unified node tree", () => {
    const node = parseTyped(SAMPLE);
    assert.equal(isTypedNode(node), true);
    assert.equal(node.type, "compound");
    assert.deepEqual(node.value.a, { type: "byte", value: 1 });
    assert.deepEqual(node.value.b, { type: "string", value: "123" });
    assert.deepEqual(node.value.c, { type: "boolean", value: true });
    assert.deepEqual(node.value.d, {
        type: "list",
        value: [
            { type: "int", value: 1 },
            { type: "compound", value: { text: { type: "string", value: "b" } } },
            { type: "string", value: "c" }
        ]
    });
    assert.deepEqual(node.value.e, { type: "int_array", value: [1, 2] });
    assert.deepEqual(node.value.f, { type: "float", value: 1.5 });
    assert.deepEqual(node.value.g, { type: "long", value: BigInt(1) });
});

test("toSNBT round-trips through the typed tree", () => {
    const node = parseTyped(SAMPLE);
    const text = toSNBT(node);
    assert.equal(text, '{a:1b,b:"123",c:true,d:[1,{text:b},c],e:[I;1,2],f:1.5f,g:1L}');
    assert.deepEqual(parseTyped(text), node);
});

test("quoted numeric and boolean-looking strings stay strings", () => {
    const node = parseTyped('{a:"123",b:123,c:"true",d:true,e:"1b"}');
    assert.deepEqual(node.value.a, { type: "string", value: "123" });
    assert.deepEqual(node.value.b, { type: "int", value: 123 });
    assert.deepEqual(node.value.c, { type: "string", value: "true" });
    assert.deepEqual(node.value.d, { type: "boolean", value: true });
    assert.deepEqual(node.value.e, { type: "string", value: "1b" });
    assert.equal(toSNBT(node), '{a:"123",b:123,c:"true",d:true,e:"1b"}');
});

test("unquoted SNBT names and values are accepted", () => {
    const node = parseTyped("{text:hello,count:1b}");
    assert.deepEqual(node.value.text, { type: "string", value: "hello" });
    assert.deepEqual(node.value.count, { type: "byte", value: 1 });
    assert.equal(toSNBT(node), "{text:hello,count:1b}");
});

test("typed arrays round-trip, including empty arrays", () => {
    const node = parseTyped("{b:[B;1b,2b],i:[I;1,2],l:[L;1L,2L],e:[B;]}");
    assert.deepEqual(node.value.b, { type: "byte_array", value: [1, 2] });
    assert.deepEqual(node.value.i, { type: "int_array", value: [1, 2] });
    assert.deepEqual(node.value.l, { type: "long_array", value: [BigInt(1), BigInt(2)] });
    assert.deepEqual(node.value.e, { type: "byte_array", value: [] });
    assert.equal(
        toSNBT(node),
        "{b:[B;1b,2b],i:[I;1,2],l:[L;1L,2L],e:[B;]}"
    );
});

test("heterogeneous lists survive the MCNBT bridge", () => {
    const node = parseTyped('["a",{text:"b"},"c"]');
    const round = fromMCNBT(toMCNBT(node));
    assert.deepEqual(round, node);
    assert.equal(toSNBT(round), "[a,{text:b},c]");
});

test("booleans become bytes through the binary bridge", () => {
    const node = parseTyped("{a:true}");
    const round = fromMCNBT(toMCNBT(node));
    assert.deepEqual(round, {
        type: "compound",
        value: { a: { type: "byte", value: 1 } }
    });
    assert.equal(toSNBT(round), "{a:1b}");
});

test("typed trees survive binary save and parse", () => {
    const node = parseTyped('{a:1b,b:"123",d:[1,{text:"b"},"c"],e:[I;1,2],g:1L}');
    const saver = new NBTFILE_SAVER();
    saver.fromMCNBT(toMCNBT(node));

    const parser = new NBTFILE_PARSER();
    parser.load_from_raw_data(saver.get_raw());
    const round = fromMCNBT(parser.parse());
    assert.deepEqual(round, node);
});

test("legacy adapters preserve type suffixes and quoted strings", () => {
    const node = parseTyped('{a:1b,b:"123",c:true,d:1.5f,e:1L}');
    const legacy = toLegacy(node);
    assert.deepEqual(legacy, {
        a: "1b",
        b: '"123"',
        c: true,
        d: "1.5f",
        e: "1L"
    });
    assert.deepEqual(fromLegacy(legacy), node);
});

test("the old NBTools API keeps its legacy shape", () => {
    assert.deepEqual(NBTools.ParseNBT("{a:1b}"), { a: "1b" });
    assert.equal(NBTools.ToString({ a: "1b" }), "{a:1b}");
});

test("NBTParser edge cases feed the typed tree", () => {
    const cases = [
        ["{a:1,}", "{a:1}"],
        ["[1,]", "[1]"],
        ['{a:"}"}', '{a:"}"}'],
        ['{"a:b":1}', '{"a:b":1}'],
        ["[B;1b,2b]", "[B;1b,2b]"],
        ["{a:true,b:false,c:\"true\"}", "{a:true,b:false,c:\"true\"}"],
        ["{a:-1,b:1.5f,c:.5,d:1L}", "{a:-1,b:1.5f,c:0.5d,d:1L}"],
        ["{a:{b:[1,{c:2}]}}", "{a:{b:[1,{c:2}]}}"],
        ["{a:{},b:[]}", "{a:{},b:[]}"],
        ["[\"a\",{text:\"b\"},\"c\"]", "[a,{text:b},c]"],
        ["{a:'hello world'}", '{a:"hello world"}']
    ];
    for (const [input, expected] of cases) {
        assert.equal(toSNBT(parseTyped(input)), expected, input);
    }
});
