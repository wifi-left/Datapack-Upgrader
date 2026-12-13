const test = require("node:test");
const assert = require("node:assert/strict");
const t120 = require("../src/transform/versions/transformation_1_20.js");
const { capture } = require("./helpers");

const cases = [
    [
        "enchantments use the levels map",
        `give @s diamond_sword{Enchantments:[{id:"minecraft:sharpness",lvl:3}]}`,
        `give @s diamond_sword[enchantments={levels:{"minecraft:sharpness":3}}]`
    ],
    [
        "display name and lore become components",
        `give @s stone{display:{Name:'"x"',Lore:['"a"']}}`,
        `give @s stone[custom_name='"x"',lore=['"a"']]`
    ],
    [
        "quoted numeric strings stay strings",
        `give @s stone{display:{Name:'"123"',Lore:['"456"']}}`,
        `give @s stone[custom_name='"123"',lore=['"456"']]`
    ],
    [
        "damage and unbreakable become components",
        `give @s diamond_sword{Damage:5,Unbreakable:1b}`,
        `give @s diamond_sword[damage=5,unbreakable={}]`
    ],
    [
        "attribute modifiers keep the 1.21 shape",
        `give @s diamond_sword{AttributeModifiers:[{AttributeName:"minecraft:generic.attack_damage",Name:"x",Amount:1.0,Operation:0,UUID:[I;1,2,3,4],Slot:"mainhand"}]}`,
        `give @s diamond_sword[attribute_modifiers={modifiers:[{type:"minecraft:generic.attack_damage",slot:"mainhand",id:i1234,name:"x",amount:1.0,operation:add_value}]}]`
    ],
    [
        "player head uses the profile component",
        `give @s player_head{SkullOwner:{Name:"x"}}`,
        `give @s player_head[profile={name:"x"}]`
    ],
    [
        "written book pages are raw entries",
        `give @s written_book{pages:["a"]}`,
        `give @s written_book[written_book_content={pages:[{raw:"a"}]}]`
    ],
    [
        "legacy sweeping id is renamed",
        `give @s diamond_sword{Enchantments:[{id:"sweeping",lvl:1s}]}`,
        `give @s diamond_sword[enchantments={levels:{"minecraft:sweeping_edge":1s}}]`
    ],
    [
        "dust particle is rewritten",
        `particle dust 1.0 0.0 0.0 1.0 ~ ~ ~`,
        `particle dust{color:[1.0d, 0.0d, 0.0d],scale:1.0} ~ ~ ~`
    ],
    [
        "execute if block is left intact",
        `execute if block 0 0 0 minecraft:stone run say hi`,
        `execute if block 0 0 0 minecraft:stone run say hi`
    ],
    [
        "simple data path is left intact",
        `data get entity @s Health`,
        `data get entity @s Health`
    ],
    [
        "compound data payload is left intact",
        `data get entity @s {Health:20.0f}`,
        `data get entity @s {Health:20.0f}`
    ],
    [
        "unrelated entity tags are left intact",
        `summon armor_stand ~ ~ ~ {NoAI:1b}`,
        `summon armor_stand ~ ~ ~ {NoAI:1b}`
    ]
];

for (const [name, input, expected] of cases) {
    test(name, () => {
        const { output } = capture(t120.transformCommand, input);
        assert.equal(output, expected);
    });
}

// Known bugs confirmed in .scratch/refactor/bug-audit.md. Remove the skip
// option when the corresponding fix lands.
test("bucket_entity_data is created from NoAI", () => {
    const { output } = capture(t120.transformCommand, `give @s axolotl_bucket{NoAI:1b}`);
    assert.equal(output, `give @s axolotl_bucket[bucket_entity_data={NoAI:1b}]`);
});

test("FlowerPos and HivePos are not swapped", () => {
    const { output } = capture(t120.transformCommand, `summon bee ~ ~ ~ {FlowerPos:{X:1,Y:2,Z:3},HivePos:{X:4,Y:5,Z:6}}`);
    assert.equal(output, `summon bee ~ ~ ~ {flower_pos:[I;1,2,3],hive_pos:[I;4,5,6]}`);
});

test("deep data paths keep their suffix", () => {
    const { output } = capture(t120.transformCommand, `data get entity @s SelectedItem.tag.display.Name`);
    assert.equal(output, `data get entity @s SelectedItem.components."minecraft:custom_name"`);
});

test("filtered data paths are transformed", () => {
    const { output } = capture(t120.transformCommand, `data get entity @s Items[{id:"minecraft:stone",Count:1b,tag:{display:{Name:'"x"'}}}]`);
    assert.equal(output, `data get entity @s Items[{id:"minecraft:stone",count:1,components:{"minecraft:custom_name":'"x"'}}]`);
});

test("data modify set value does not log a missing import", () => {
    const { output, warnings } = capture(t120.transformCommand, `data modify entity @s Health set value 10`);
    assert.equal(output, `data modify entity @s Health set value 10`);
    assert.doesNotMatch(warnings, /getNbtType/);
});

test("item path suffixes after a filter are rewritten", () => {
    const { output } = capture(
        t120.transformCommand,
        `data modify entity @s Items[{id:"minecraft:stone"}].tag.display.Name set value '"x"'`
    );
    assert.equal(
        output,
        `data modify entity @s Items[{id:"minecraft:stone"}].components."minecraft:custom_name" set value '"x"'`
    );
});

test("trial chambers map decorations are mapped", () => {
    const { output } = capture(
        t120.transformCommand,
        `give @s filled_map{Decorations:[{id:"a",type:34b,x:1.0,z:2.0,rot:0.0}]}`
    );
    assert.match(output, /type:trial_chambers/);
});
