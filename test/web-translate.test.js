const test = require("node:test");
const assert = require("node:assert/strict");
const { translateText, translateFile, translateFiles } = require("../src/web/translate.js");

test("get mode extracts template lines and leaves commands unchanged", () => {
    const result = translateText(
        'tellraw @a {"text":"hi"}\ntellraw @a {"text":"bye"}',
        "get",
        "demo"
    );
    assert.deepEqual(result.output, ['"hi"=', '"bye"=']);
    assert.equal(result.result, null);
});

test("reskey mode replaces text with keys and returns the language object", () => {
    const result = translateText('tellraw @a {"text":"hi"}', "reskey", "demo");
    assert.equal(result.output.length, 1);
    assert.match(result.output[0], /translate:"mt\.demo\.key_\d+"/);
    const keys = Object.keys(result.result);
    assert.equal(keys.length, 1);
    assert.match(keys[0], /^mt\.demo\.key_\d+$/);
    assert.equal(result.result[keys[0]], "hi");
});

test("translateFile uses the file path without extension as its namespace", () => {
    const result = translateFile("nested/path/foo.mcfunction", 'tellraw @a {"text":"hi"}', "reskey");
    assert.equal(result.namespace, "nested/path/foo");
    assert.equal(result.isJson, false);
    const keys = Object.keys(result.result);
    assert.equal(keys.length, 1);
    assert.match(keys[0], /^mt\.nested\.path\.foo\.key_\d+$/);
});

test("translateFile handles advancement JSON in reskey mode", () => {
    const json = JSON.stringify({ display: { title: "Hello", description: "World" } });
    const result = translateFile("adv/loot.json", json, "reskey");
    assert.equal(result.isJson, true);
    assert.match(result.output, /"translate": "mt\.adv\.loot\.key_\d+"/);
    assert.deepEqual(new Set(Object.values(result.result)), new Set(["Hello", "World"]));
});

test("multi-file translation aggregates keys and reports duplicates", () => {
    const result = translateFiles([
        { name: "a.mcfunction", content: 'tellraw @a {"text":"hi"}' },
        { name: "a.mcfunction", content: 'tellraw @a {"text":"there"}' },
        { name: "b.mcfunction", content: 'tellraw @a {"text":"bye"}' },
        { name: "x.dat", content: "" }
    ], "reskey");
    assert.equal(result.files.length, 3);
    assert.ok(Object.keys(result.result).length >= 3);
    assert.deepEqual(result.duplicateNamespaces, ["a"]);
    assert.deepEqual(result.skipped, [{ name: "x.dat", reason: "binary" }]);
});

test("unknown translation modes are rejected", () => {
    assert.throws(() => translateText("say hi", "badmode", "demo"), /Unknown translate mode/);
});

test("apply mode replaces translate keys using the language map", () => {
    const result = translateText(
        'tellraw @a {translate:"mt.k",fallback:Hi,color:red}',
        "apply",
        "demo",
        { lang: { "mt.k": "你好" } }
    );
    assert.equal(result.output[0], 'tellraw @a {color:red,text:"你好"}');
    assert.deepEqual(result.result, { "mt.k": "你好" });
});

test("apply mode keeps missing keys and substitutes with arguments", () => {
    const missing = translateText(
        'tellraw @a {translate:"mt.missing",fallback:Hi}',
        "apply",
        "demo",
        { lang: {} }
    );
    assert.equal(missing.output[0], 'tellraw @a {translate:"mt.missing",fallback:Hi}');

    const withArgs = translateText(
        'tellraw @a {translate:"mt.greet",with:["Alex"]}',
        "apply",
        "demo",
        { lang: { "mt.greet": "Hello %s!" } }
    );
    assert.equal(withArgs.output[0], 'tellraw @a {text:"Hello Alex!"}');
});

test("apply mode keeps legacy JSON-string representation", () => {
    const result = translateText(
        'tellraw @a {"translate":"mt.k","fallback":"Hi","color":"red"}',
        "apply",
        "demo",
        { format: "legacy", lang: { "mt.k": "你好" } }
    );
    assert.equal(result.output[0], 'tellraw @a {"color":"red","text":"你好"}');
});

test("apply mode accepts get template maps", () => {
    const result = translateText(
        'tellraw @a {"text":"Hi","extra":[{"text":"Bye"}]}',
        "apply",
        "demo",
        { textMap: { Hi: "你好", Bye: "再见" } }
    );
    assert.equal(result.output[0], 'tellraw @a {text:"你好",extra:[{text:"再见"}]}');
});

test("apply mode accepts get template maps in legacy mode", () => {
    const result = translateText(
        'tellraw @a {"text":"Hi"}',
        "apply",
        "demo",
        { format: "legacy", textMap: { Hi: "你好" } }
    );
    assert.equal(result.output[0], 'tellraw @a {"text":"你好"}');
});
