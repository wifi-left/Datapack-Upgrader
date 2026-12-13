const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { upgradeText, upgradeFile } = require("../src/web/upgrade.js");

test("upgradeText transforms 1.20.4 commands without a header", () => {
    const input = "give @s diamond_sword{Enchantments:[{id:\"minecraft:sharpness\",lvl:3}]}";
    const result = upgradeText(input, "1.20.4");
    assert.match(result.output, /diamond_sword\[enchantments=/);
    assert.doesNotMatch(result.output, /^##/);
    assert.equal(result.warnings, "");
});

test("upgradeText transforms 1.21.4 summon NBT", () => {
    const input = "summon oak_chest_boat ~ ~ ~ {Items:[{id:\"acacia_boat\",Slot:1,count:1,components:{custom_name:'\"eee\"'}}]}";
    const result = upgradeText(input, "1.21.4");
    assert.match(result.output, /"minecraft:custom_name":\{text:"eee"\}/);
    assert.match(result.output, /Slot:1/);
});

test("upgradeText joins commands split with trailing backslashes", () => {
    const result = upgradeText("say hello \\\nworld", "1.20.4");
    assert.equal(result.output, "say hello world");
});

test("upgradeText reports unknown profiles", () => {
    assert.throws(() => upgradeText("say hi", "9.9.9"), /Unknown upgrade profile/);
});

test("upgradeFile transforms loot table JSON", () => {
    const loot = {
        pools: [{
            entries: [{
                type: "minecraft:item",
                name: "minecraft:stone",
                functions: [{ function: "set_nbt", tag: "{CustomName:'{\"text\":\"Hi\"}'}" }]
            }]
        }]
    };
    const result = upgradeFile("loot.json", JSON.stringify(loot, null, 2), "1.20.4");
    assert.equal(result.isJson, true);
    assert.match(result.output, /"function": "set_components"/);
    assert.match(result.output, /minecraft:custom_data/);
});

test("upgradeFile keeps mcfunction output header-free", () => {
    const input = fs.readFileSync(path.join(__dirname, "..", "sample", "updater_1_20", "test.mcfunction"), "utf8");
    const result = upgradeFile("test.mcfunction", input, "1.20.4");
    assert.equal(result.isJson, false);
    assert.match(result.output, /^# sample commands/);
    assert.doesNotMatch(result.output, /Datapack Upgrader v/);
});

test("warnings appear as comments above the affected line", () => {
    const result = upgradeText("data get storage test:demo foo", "1.20.4");
    assert.equal(
        result.output,
        "## WARNING: 'storage' will not be transformed because we don't know what to do with it.\ndata get storage test:demo foo"
    );
    assert.match(result.rawWarnings, /storage/);
});

test("trailing data after a component value is reported above the line", () => {
    const input = `data modify entity @s Items[{id:"minecraft:stone"}].components."minecraft:custom_name" set value '["x"]'1222`;
    const result = upgradeText(input, "1.21.4");
    assert.equal(
        result.output,
        `## WARNING: Unexpected data after text component value: 1222\n${input}`
    );
    assert.match(result.rawWarnings, /Unexpected data after text component value: 1222/);
});
