const test = require("node:test");
const assert = require("node:assert/strict");
const { componentKeyWithNamespace } = require("../src/transform/shared/componentKey.js");

test("NBT component keys get the minecraft namespace exactly once", () => {
    assert.equal(componentKeyWithNamespace("custom_name"), "minecraft:custom_name");
    assert.equal(componentKeyWithNamespace("minecraft:custom_name"), "minecraft:custom_name");
    assert.equal(componentKeyWithNamespace("!custom_name"), "!minecraft:custom_name");
    assert.equal(componentKeyWithNamespace("!minecraft:custom_name"), "!minecraft:custom_name");
    assert.equal(componentKeyWithNamespace("custom:custom_name"), "custom:custom_name");
});
