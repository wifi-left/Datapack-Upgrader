const test = require("node:test");
const assert = require("node:assert/strict");
const { parseTyped, toSNBT, toLegacy, isTypedNode } = require("../src/nbt/typed.js");
const { NBTParser } = require("../src/nbt/NBTParser.js");
const { NBTools, getNbtContent, getNbtType } = require("../src/nbt/snbt.js");

function parse(text) {
    return parseTyped(text);
}

function value(text) {
    return parse(text).value;
}

test("hex, binary and underscore integers", () => {
    assert.deepEqual(parse("0x1F"), { type: "int", value: 31 });
    assert.deepEqual(parse("0xbad"), { type: "int", value: 2989 });
    assert.deepEqual(parse("0b1010"), { type: "int", value: 10 });
    assert.deepEqual(parse("0b101"), { type: "int", value: 5 });
    assert.deepEqual(parse("0b"), { type: "byte", value: 0 });
    assert.deepEqual(parse("1_000_000"), { type: "int", value: 1000000 });
    assert.deepEqual(parse("0xFF_FF"), { type: "int", value: 65535 });
    assert.deepEqual(parse("0b10_01"), { type: "int", value: 9 });
    assert.deepEqual(parse("0xAB_CD"), { type: "int", value: 43981 });
    assert.deepEqual(parse("1__2"), { type: "int", value: 12 });
    assert.deepEqual(parse("0x1__2"), { type: "int", value: 18 });
    assert.deepEqual(parse("1_2.3_4__5f"), {
        type: "float",
        value: Math.fround(12.345)
    });
    assert.deepEqual(parse("1_2e3_4"), { type: "double", value: 12e34 });
    assert.deepEqual(parse("0x11ub"), { type: "byte", value: 17 });
    assert.deepEqual(parse("0x11sb"), { type: "byte", value: 17 });
});

test("every suffix maps to its type", () => {
    const cases = [
        ["1b", "byte", 1], ["1sb", "byte", 1], ["1ub", "byte", 1],
        ["1s", "short", 1], ["1ss", "short", 1], ["1us", "short", 1],
        ["1i", "int", 1], ["1si", "int", 1], ["1ui", "int", 1],
        ["1l", "long", 1n], ["1sl", "long", 1n], ["1ul", "long", 1n],
        ["1f", "float", 1], ["1d", "double", 1]
    ];
    for (const [text, type, expected] of cases) {
        assert.deepEqual(parse(text), { type, value: expected }, text);
    }
});

test("signed and unsigned range rules follow two's complement storage", () => {
    assert.deepEqual(parse("240ub"), { type: "byte", value: -16 });
    assert.deepEqual(parse("255ub"), { type: "byte", value: -1 });
    assert.deepEqual(parse("0xFFub"), { type: "byte", value: -1 });
    assert.deepEqual(parse("-128b"), { type: "byte", value: -128 });
    assert.deepEqual(parse("65535us"), { type: "short", value: -1 });
    assert.deepEqual(parse("4294967295ui"), { type: "int", value: -1 });
    assert.deepEqual(parse("2147483648ui"), { type: "int", value: -2147483648 });
    assert.deepEqual(parse("0xFFFFFFFF"), { type: "int", value: -1 });
    assert.deepEqual(parse("18446744073709551615ul"), { type: "long", value: -1n });
    assert.deepEqual(parse("9223372036854775808ul"), { type: "long", value: -9223372036854775808n });
    // Long values stay exact BigInts outside Number.MAX_SAFE_INTEGER.
    assert.deepEqual(parse("9007199254740993ul"), { type: "long", value: 9007199254740993n });
    assert.equal(toLegacy(parse("4294967295ui")), "-1");
    assert.equal(toLegacy(parse("240ub")), "-16b");
    assert.equal(toLegacy(parse("9007199254740993ul")), "9007199254740993L");
    assert.throws(() => parse("240sb"), /out of range/);
    assert.throws(() => parse("-1ub"), /unsigned/);
    assert.throws(() => parse("128b"), /out of range/);
    assert.throws(() => parse("65536us"), /out of range/);
    assert.throws(() => parse("4294967296ui"), /out of range/);
    assert.throws(() => parse("18446744073709551616ul"), /out of range/);
    assert.deepEqual(parse("-1"), { type: "int", value: -1 });
    assert.deepEqual(parse("-1si"), { type: "int", value: -1 });
    assert.deepEqual(parse("-0x1si"), { type: "int", value: -1 });
    assert.throws(() => parse("-0x1"), /unsigned/);
});

test("decimal integers are signed and suffix-less integers are ints", () => {
    assert.deepEqual(parse("-12"), { type: "int", value: -12 });
    assert.deepEqual(parse("+12"), { type: "int", value: 12 });
    assert.throws(() => parse("2147483648"), /out of range/);
    assert.deepEqual(parse("2147483647"), { type: "int", value: 2147483647 });
});

test("booleans are case-insensitive and string values stay quoted", () => {
    assert.deepEqual(parse("true"), { type: "boolean", value: true });
    assert.deepEqual(parse("FALSE"), { type: "boolean", value: false });
    assert.deepEqual(parse("TrUe"), { type: "boolean", value: true });
    assert.deepEqual(parse('"true"'), { type: "string", value: "true" });
    assert.deepEqual(parse("'False'"), { type: "string", value: "False" });
    assert.equal(toSNBT(parse('{a:"True",b:"false"}')), '{a:"True",b:"false"}');
});

test("floats and doubles accept omitted parts and exponents", () => {
    assert.deepEqual(parse(".5"), { type: "double", value: 0.5 });
    assert.deepEqual(parse("-.5"), { type: "double", value: -0.5 });
    assert.deepEqual(parse("1."), { type: "double", value: 1 });
    assert.deepEqual(parse("1e3"), { type: "double", value: 1000 });
    assert.deepEqual(parse("1.25e-2"), { type: "double", value: 0.0125 });
    assert.deepEqual(parse("1.5f"), { type: "float", value: 1.5 });
    assert.deepEqual(parse("1d"), { type: "double", value: 1 });
    assert.deepEqual(parse("12000e-1"), { type: "double", value: 1200 });
    assert.deepEqual(parse("1.2E+3"), { type: "double", value: 1200 });
    assert.deepEqual(parse("NaN"), { type: "string", value: "NaN" });
    assert.deepEqual(parse("Inf"), { type: "string", value: "Inf" });
    assert.deepEqual(parse("0.1f"), { type: "float", value: Math.fround(0.1) });
    assert.throws(() => parse("1e400"), /overflows|finite/);
    assert.throws(() => parse("3.5e39f"), /overflows/);
    assert.throws(() => parse("1eb"), /exponent/);
    assert.throws(() => parse("1e"), /exponent/);
    assert.throws(() => parse("1.0b"), /fractional|exponent/);
    assert.throws(() => parse("0x1p3"), /after number|suffix/);
    assert.throws(() => parse("0x1.8p3"), /after number|suffix/);
});

test("quoted strings support every escape", () => {
    const escapes = [
        [String.raw`"\b\f\n\r\s\t\\\'\"` + '"', "\b\f\n\r \t\\'\""],
        [String.raw`"\x41\u0042\U0001F600"`, "AB\u{1F600}"],
        ["'single \"double\" inside'", 'single "double" inside'],
        ['"double \'single\' inside"', "double 'single' inside"]
    ];
    for (const [text, expected] of escapes) {
        assert.deepEqual(parse(text), { type: "string", value: expected });
    }
    assert.throws(() => parse(String.raw`"\q"`), /Unknown escape/);
    assert.throws(() => parse(String.raw`"\x1"`), /hexadecimal escape/);
    assert.throws(() => parse(String.raw`"\U00110000"`), /out of range/);
    assert.throws(() => parse('"unterminated'), /Unterminated string/);
});

test("Unicode character names resolve irregular and algorithmic names", () => {
    assert.deepEqual(parse(String.raw`"\N{LATIN CAPITAL LETTER A}"`), { type: "string", value: "A" });
    assert.deepEqual(parse(String.raw`"\N{GRINNING FACE}"`), { type: "string", value: "\u{1F600}" });
    assert.deepEqual(parse(String.raw`"\N{NULL}"`), { type: "string", value: "\u0000" });
    assert.deepEqual(parse(String.raw`"\N{CJK UNIFIED IDEOGRAPH-4E00}"`), { type: "string", value: "\u4E00" });
    assert.deepEqual(parse(String.raw`"\N{HANGUL SYLLABLE GA}"`), { type: "string", value: "\uAC00" });
    assert.deepEqual(parse(String.raw`"\N{TANGUT IDEOGRAPH-17000}"`), { type: "string", value: "\u{17000}" });
    assert.throws(() => parse(String.raw`"\N{NOT A REAL NAME}"`), /Unknown Unicode character name/);
    assert.throws(() => parse(String.raw`"\N{lowercase}"`), /Unknown Unicode character name/);
});

test("unquoted strings follow the SNBT character rules", () => {
    assert.deepEqual(parse("hello-world"), { type: "string", value: "hello-world" });
    assert.deepEqual(parse("_name.with.dots+plus"), { type: "string", value: "_name.with.dots+plus" });
    assert.throws(() => parse("a/b"), /Invalid character/);
    assert.throws(() => parse("a b"), /trailing content/);
    assert.throws(() => parse("+abc"), /digits|number|suffix/);
});

test("compounds allow trailing commas and last-key-wins duplicates", () => {
    assert.deepEqual(value("{}"), {});
    assert.deepEqual(value("{a:1,}"), { a: { type: "int", value: 1 } });
    assert.deepEqual(value("{a:1,a:2}"), { a: { type: "int", value: 2 } });
    assert.deepEqual(value("{a:{b:[1,2,]},}").a.value.b.value.length, 2);
    assert.throws(() => parse("{,}"), /Expected/);
    assert.throws(() => parse("{a:1"), /Unterminated compound/);
    assert.throws(() => parse("{a}"), /Expected ":"/);
    assert.throws(() => parse("{true:1}"), /must be quoted/);
});

test("lists are heterogeneous and allow one trailing comma", () => {
    assert.deepEqual(value("[]"), []);
    assert.deepEqual(
        parse('[1,"a",true,{x:1},[2,]]').value.map((node) => node.type),
        ["int", "string", "boolean", "compound", "list"]
    );
    assert.throws(() => parse("[,]"), /Unexpected/);
    assert.throws(() => parse("[1,,]"), /Unexpected/);
    assert.throws(() => parse("[1"), /Unterminated list/);
});

test("typed arrays coerce smaller integer element types", () => {
    assert.deepEqual(parse("[B;]"), { type: "byte_array", value: [] });
    assert.deepEqual(parse("[B;1b,2b,3b]"), { type: "byte_array", value: [1, 2, 3] });
    assert.deepEqual(parse("[B;1,2,3]"), { type: "byte_array", value: [1, 2, 3] });
    assert.deepEqual(parse("[I;1b,2s,3]"), { type: "int_array", value: [1, 2, 3] });
    assert.deepEqual(parse("[L;1,2b,3s]"), { type: "long_array", value: [1n, 2n, 3n] });
    assert.deepEqual(parse("[I;1,2,]"), { type: "int_array", value: [1, 2] });
    assert.deepEqual(parse("[B;0xF0]"), { type: "byte_array", value: [-16] });
    assert.deepEqual(parse("[I;0xFFFFFFFF]"), { type: "int_array", value: [-1] });
    assert.deepEqual(parse("[L;4294967296]"), { type: "long_array", value: [4294967296n] });
    assert.deepEqual(parse("[B;240ub]"), { type: "byte_array", value: [-16] });
    assert.deepEqual(parse("[B;true,false]"), { type: "byte_array", value: [1, 0] });
    assert.deepEqual(parse("[I;true,false]"), { type: "int_array", value: [1, 0] });
    assert.deepEqual(parse("[L;true]"), { type: "long_array", value: [1n] });
    assert.deepEqual(parse("[L;1b,2s,3i]"), { type: "long_array", value: [1n, 2n, 3n] });
    assert.throws(() => parse("[B;128]"), /out of range/);
    assert.throws(() => parse("[B;1s]"), /must be integers|larger|byte/);
    assert.throws(() => parse("[B;1i]"), /must be integers|larger|byte/);
    assert.throws(() => parse("[I;1L]"), /must be integers|larger|int/);
    assert.throws(() => parse("[I;1.5]"), /must be integers/);
    assert.throws(() => parse('[I;"1"]'), /must be integers/);
    assert.throws(() => parse("[I;{}]"), /must be integers/);
});

test("bool() and uuid() operations evaluate during parsing", () => {
    assert.deepEqual(parse("bool(0)"), { type: "boolean", value: false });
    assert.deepEqual(parse("bool(1)"), { type: "boolean", value: true });
    assert.deepEqual(parse("bool(-2.5)"), { type: "boolean", value: true });
    assert.deepEqual(parse("bool(true)"), { type: "boolean", value: true });
    assert.deepEqual(parse("bool(bool(0))"), { type: "boolean", value: false });
    assert.deepEqual(parse('uuid("123e4567-e89b-12d3-a456-426614174000")'), {
        type: "int_array",
        value: [306070887, -392490285, -1537850778, 337068032]
    });
    assert.throws(() => parse("bool()"), /exactly one/);
    assert.throws(() => parse("bool(1,2)"), /exactly one/);
    assert.throws(() => parse('bool("x")'), /boolean or number/);
    assert.throws(() => parse("uuid(1)"), /expects a string/);
    assert.throws(() => parse('uuid("nope")'), /hyphenated UUID/);
});

test("nesting is limited to 512 levels", () => {
    const ok = "[".repeat(512) + "1" + "]".repeat(512);
    assert.doesNotThrow(() => parse(ok));
    const tooDeep = "[".repeat(513) + "1" + "]".repeat(513);
    assert.throws(() => parse(tooDeep), /nesting depth/);
});

test("errors carry offset, line and column", () => {
    try {
        parse("{\n  a: @\n}");
        assert.fail("expected a SyntaxError");
    } catch (error) {
        assert.ok(error instanceof SyntaxError);
        assert.equal(error.line, 2);
        assert.equal(typeof error.column, "number");
        assert.equal(typeof error.offset, "number");
        assert.match(error.message, /line 2 column/);
    }
});

test("numeric tokens parse as numbers first and text keeps precision", () => {
    assert.deepEqual(parse("1e3"), { type: "double", value: 1000 });
    assert.deepEqual(parse('"1e3"'), { type: "string", value: "1e3" });
    assert.deepEqual(parse('{a:"9007199254740993",b:9007199254740993L,c:"true",d:true}'), {
        type: "compound",
        value: {
            a: { type: "string", value: "9007199254740993" },
            b: { type: "long", value: 9007199254740993n },
            c: { type: "string", value: "true" },
            d: { type: "boolean", value: true }
        }
    });

    const node = parse("{a:9007199254740993L,b:9007199254740993ul,c:1.2345678901234567}");
    assert.equal(node.value.a.value, 9007199254740993n);
    assert.equal(node.value.b.value, 9007199254740993n);
    assert.equal(toSNBT(node), "{a:9007199254740993L,b:9007199254740993L,c:1.2345678901234567d}");
    assert.deepEqual(parse(toSNBT(node)), node);
    const legacy = toLegacy(node);
    assert.equal(legacy.a, "9007199254740993L");
    assert.equal(legacy.b, "9007199254740993L");
    assert.equal(legacy.c, "1.2345678901234567");
    assert.equal(typeof legacy.a, "string");
    assert.equal(typeof legacy.b, "string");

    assert.throws(() => parse("1e"), SyntaxError);
    assert.throws(() => parse("1_"), SyntaxError);
});

test("legacy retrieval parses full SNBT and converts unsigned to signed", () => {
    assert.equal(getNbtContent("240ub"), -16);
    assert.equal(getNbtType("240ub"), "byte");
    assert.equal(getNbtContent("65535us"), -1);
    assert.equal(getNbtType("65535us"), "short");
    assert.equal(getNbtContent("4294967295ui"), -1);
    assert.equal(getNbtType("4294967295ui"), "int");
    assert.equal(getNbtContent("18446744073709551615ul"), -1n);
    assert.equal(getNbtType("18446744073709551615ul"), "long");
    assert.equal(getNbtContent("9223372036854775808ul"), -9223372036854775808n);
    assert.equal(getNbtContent("9007199254740993ul"), 9007199254740993n);
    assert.equal(getNbtContent("1L"), 1n);
    assert.equal(getNbtType("1L"), "long");

    assert.equal(getNbtContent("0x10"), 16);
    assert.equal(getNbtType("0x10"), "int");
    assert.equal(getNbtContent("0b101"), 5);
    assert.equal(getNbtContent("1_000"), 1000);
    assert.equal(getNbtType("1_000"), "int");
    assert.equal(getNbtContent(".1f"), Math.fround(0.1));
    assert.equal(getNbtContent("-.5f"), -0.5);
    assert.equal(getNbtContent("+.5f"), 0.5);
    assert.equal(getNbtContent("1.0"), 1);
    assert.equal(getNbtType("1.0"), "double");

    assert.equal(getNbtContent("true"), true);
    assert.equal(getNbtType("TRUE"), "boolean");
    assert.equal(getNbtContent('"true"'), "true");
    assert.equal(getNbtContent('"240ub"'), "240ub");
    assert.equal(getNbtType('"240ub"'), "string");
    assert.equal(getNbtContent('"1e3"'), "1e3");
    assert.equal(getNbtContent("1e3"), 1000);

    assert.equal(getNbtContent("NaN"), "NaN");
    assert.equal(getNbtContent("minecraft:stone"), "minecraft:stone");
    assert.equal(getNbtContent("##!##FLAG##!##"), "##!##FLAG##!##");
    assert.equal(getNbtContent("-"), "-");
    assert.equal(getNbtContent("."), ".");
    assert.equal(getNbtContent("-abc"), "-abc");
    assert.equal(getNbtContent("+"), "+");
    assert.equal(getNbtType(""), "string");
    assert.equal(getNbtType("-"), "string");

    assert.throws(() => getNbtContent("1abc"), SyntaxError);
    assert.throws(() => getNbtContent("-1abc"), SyntaxError);
    assert.equal(getNbtType("1abc"), "string");
    assert.equal(getNbtType("1_"), "string");

    assert.deepEqual(NBTools.ParseNBT("{a:240ub,b:18446744073709551615ul}"), {
        a: "-16b",
        b: "-1L"
    });
    assert.equal(NBTools.ToString(123n), "123L");
    assert.equal(NBTools.ToString(NBTools.ParseNBT("{a:1e3}")), "{a:1e3}");
});

test("invalid leading zeros, separators and trailing garbage are rejected", () => {
    for (const text of ["01", "00", "-01", "1_", "1__", "1_.0", "1._0", "0_1"]) {
        assert.throws(() => parse(text), SyntaxError, text);
    }
    assert.throws(() => parse("1x"), /suffix|after number/);
    assert.throws(() => parse("-"), /digits/);
    assert.throws(() => parse("+"), /digits/);
    assert.throws(() => parse("{}x"), /trailing content/);
});

test("serializer emits canonical SNBT for every type", () => {
    const cases = [
        ["1b", "1b"], ["1s", "1s"], ["1", "1"], ["1L", "1L"],
        ["1f", "1.0f"], ["1d", "1.0d"], [".5", "0.5d"], ["1e3", "1000.0d"],
        ["true", "true"], ['"true"', '"true"'], ['"1b"', '"1b"'],
        ["[B;1b,2b]", "[B;1b,2b]"], ["[I;1,2]", "[I;1,2]"], ["[L;1L,2L]", "[L;1L,2L]"],
        ['["a",{text:"b"},"c"]', "[a,{text:b},c]"],
        ['{"a:b":1,"A B":"x y"}', '{"a:b":1,"A B":"x y"}']
    ];
    for (const [input, expected] of cases) {
        assert.equal(toSNBT(parse(input)), expected, input);
    }
});

test("serializer round-trips values, including negative zero", () => {
    const samples = [
        "{a:1b,b:2s,c:3,d:4L,e:1.5f,f:2.5d,g:true,h:\"x\",i:[1,2b,{text:hi}]}",
        "[B;1b,2b]", "[I;1,-2]", "[L;1L,2L]", "[]", "{}",
        "-0.0d", "-0.0f"
    ];
    for (const sample of samples) {
        const node = parse(sample);
        assert.deepEqual(parse(toSNBT(node)), node, sample);
    }
    assert.equal(toSNBT(parse("-0.0d")), "-0.0d");
    assert.equal(toSNBT(parse("-0.0f")), "-0.0f");
});

test("NBTParser keeps the legacy string-shaped output", () => {
    assert.deepEqual(NBTParser('{a:1b,b:"123",c:true,d:1.0,e:[I;1,2]}'), {
        a: "1b",
        b: '"123"',
        c: true,
        d: "1.0",
        e: ["I;1", "2"]
    });
    assert.deepEqual(NBTParser("{text:hello}"), { text: "hello" });
    assert.deepEqual(NBTParser("{a:'x y'}"), { a: "'x y'" });
    assert.deepEqual(NBTParser("{a:0x10}"), { a: "16" });
    assert.equal(NBTParser(""), "");
    assert.deepEqual(NBTools.ParseNBT("{a:1b}"), { a: "1b" });
    assert.equal(NBTools.ToString({ a: "1b" }), "{a:1b}");
});

test("typed AST nodes are plain { type, value } objects", () => {
    const node = parse("{a:1}");
    assert.equal(isTypedNode(node), true);
    assert.deepEqual(Object.keys(node), ["type", "value"]);
    assert.deepEqual(Object.keys(node.value.a), ["type", "value"]);
    assert.equal(Object.keys(node.value.a).includes("raw"), false);
});
