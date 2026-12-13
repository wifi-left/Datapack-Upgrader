const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");
const { spawnSync } = require("node:child_process");
const { parseArgs } = require("../src/cli/args.js");

test("CLI upgrade -c transforms a command", () => {
    const result = spawnSync(
        process.execPath,
        ["index.js", "upgrade", "-c", `give @s diamond_sword{Enchantments:[{id:"minecraft:sharpness",lvl:3}]}`],
        { cwd: path.join(__dirname, ".."), encoding: "utf8", timeout: 10000 }
    );
    assert.equal(result.status, 0, result.stderr);
    assert.match(result.stdout, /enchantments=\{levels:/);
});

test("CLI translate reskey -c emits a key and language JSON", () => {
    const result = spawnSync(
        process.execPath,
        ["index.js", "translate", "reskey", "-c", `tellraw @a {"text":"hi"}`],
        { cwd: path.join(__dirname, ".."), encoding: "utf8", timeout: 10000 }
    );
    assert.equal(result.status, 0, result.stderr);
    assert.match(result.stdout, /translate:"mt\.command\.key_\d+"/);
    assert.match(result.stdout, /"mt\.command\.key_\d+": "hi"/);
});

test("repeatable -i is collected", () => {
    const parsed = parseArgs(["upgrade", "-i", "a", "-i", "b", "-o", "out"]);
    assert.equal(parsed.action, "upgrade");
    assert.deepEqual(parsed.options.inputs, ["a", "b"]);
    assert.equal(parsed.options.output, "out");
});

test("translate mode is positional", () => {
    const parsed = parseArgs(["translate", "get", "-i", "a", "-o", "keys.txt"]);
    assert.equal(parsed.action, "translate");
    assert.equal(parsed.options.mode, "get");
});

test("--interactive without a command asks for one", () => {
    const parsed = parseArgs(["--interactive"]);
    assert.equal(parsed.action, "interactive");
    assert.equal(parsed.options.interactive, true);
});

test("unknown options are rejected", () => {
    assert.throws(() => parseArgs(["upgrade", "--nope"]), /Unknown option/);
});
