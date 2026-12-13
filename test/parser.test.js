const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");
const { spawnSync } = require("node:child_process");

test("unterminated quoted strings do not hang the parser", () => {
    const parserPath = path.join(__dirname, "..", "src", "nbt", "NBTParser.js");
    const code = `const { NBTParser } = require(${JSON.stringify(parserPath)}); try { NBTParser('{\"a'); } catch (e) {}`;
    const result = spawnSync(process.execPath, ["-e", code], { timeout: 2000, encoding: "utf8" });
    assert.equal(result.error, undefined);
    assert.equal(result.status, 0);
});
