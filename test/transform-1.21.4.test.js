const test = require("node:test");
const assert = require("node:assert/strict");
const t1214 = require("../src/transform/versions/transformation_1_21_4.js");
const { capture } = require("./helpers");

const cases = [
    [
        "armor items are merged into equipment",
        `summon armor_stand ~ ~ ~ {ArmorItems:[{id:"minecraft:diamond_helmet",count:1,components:{custom_name:'{"text":"x"}'}}]}`,
        `summon armor_stand ~ ~ ~ {equipment:{feet:{id:"minecraft:diamond_helmet",count:1,components:{"minecraft:custom_name":{text:"x"}}}}}`
    ],
    [
        "hoverEvent contents become hover_event value",
        `tellraw @a {"text":"hi","hoverEvent":{"action":"show_text","contents":"tip"}}`,
        `tellraw @a {"text":"hi","hover_event":{"action":"show_text","value":"tip"}}`
    ],
    [
        "clickEvent value becomes click_event command",
        `tellraw @a {"text":"hi","clickEvent":{"action":"suggest_command","value":"/say hi"}}`,
        `tellraw @a {"text":"hi","click_event":{"action":"suggest_command","command":"/say hi"}}`
    ],
    [
        "enchantments use the simplified 1.21.5 form",
        `give @s diamond_sword[enchantments={levels:{sharpness:2}}]`,
        `give @s diamond_sword[enchantments={sharpness:2}]`
    ],
    [
        "custom_name JSON becomes an NBT component",
        `give @s stone[custom_name='{"text":"x"}']`,
        `give @s stone[custom_name={text:"x"}]`
    ],
    [
        "entity CustomName JSON becomes an NBT component",
        `summon armor_stand ~ ~ ~ {CustomName:'{"text":"hi"}'}`,
        `summon armor_stand ~ ~ ~ {CustomName:{text:"hi"}}`
    ],
    [
        "simple data path is left intact",
        `data get entity @s Health`,
        `data get entity @s Health`
    ]
];

for (const [name, input, expected] of cases) {
    test(name, () => {
        const { output } = capture(t1214.transformCommand, input);
        assert.equal(output, expected);
    });
}

test("an NBT CustomName is left intact without errors", () => {
    const { output, warnings } = capture(t1214.transformCommand, `summon armor_stand ~ ~ ~ {CustomName:{text:"hi"}}`);
    assert.equal(output, `summon armor_stand ~ ~ ~ {CustomName:{text:"hi"}}`);
    assert.doesNotMatch(warnings, /is not valid JSON|Error while transform/);
});

test("quoted numeric CustomName stays a string", () => {
    const { output } = capture(t1214.transformCommand, `summon armor_stand ~ ~ ~ {CustomName:'"123"'}`);
    assert.equal(output, `summon armor_stand ~ ~ ~ {CustomName:"123"}`);
});

test("SNBT-style tellraw names and values are accepted", () => {
    const { output } = capture(t1214.transformCommand, `tellraw @a {text:hello}`);
    assert.equal(output, `tellraw @a {"text":"hello"}`);
});

// Known bugs confirmed in .scratch/refactor/bug-audit.md.
test("single-quoted JSON tellraw is upgraded", () => {
    const { output } = capture(t1214.transformCommand, `tellraw @a '{"text":"hello world"}'`);
    assert.equal(output, `tellraw @a {"text":"hello world"}`);
});

test("show_item payload is inlined", () => {
    const { output } = capture(t1214.transformCommand, `tellraw @a {"text":"hi","hoverEvent":{"action":"show_item","contents":{"id":"minecraft:stone"}}}`);
    assert.equal(output, `tellraw @a {"text":"hi","hover_event":{"action":"show_item","id":"minecraft:stone"}}`);
});

test("book raw pages become NBT components", () => {
    const { output } = capture(t1214.transformCommand, `give @s written_book[written_book_content={pages:[{raw:'{"text":"hi"}'}],title:{raw:"t"},author:"a"}]`);
    assert.match(output, /raw:\{text:"hi"\}/);
});

test("weapon renames the nested field", () => {
    const { output } = capture(t1214.transformCommand, `give @s netherite_sword[weapon={damage_per_attack:2}]`);
    assert.equal(output, `give @s netherite_sword[weapon={item_damage_per_attack:2}]`);
});

test("filtered data paths transform component values", () => {
    const base = `data modify entity @s Items[{id:"minecraft:stone"}].components."minecraft:custom_name" set value`;
    assert.equal(
        capture(t1214.transformCommand, `${base} '"x"'`).output,
        `${base} "x"`
    );
    assert.equal(
        capture(t1214.transformCommand, `${base} '{"text":"x"}'`).output,
        `${base} {text:"x"}`
    );
    assert.equal(
        capture(t1214.transformCommand, `${base} {text:"x"}`).output,
        `${base} {text:"x"}`
    );

    const lore = `data modify entity @s Items[{id:"minecraft:stone"}].components."minecraft:lore" set value`;
    assert.equal(
        capture(t1214.transformCommand, `${lore} ['"a"']`).output,
        `${lore} ["a"]`
    );
    assert.equal(
        capture(t1214.transformCommand, `${lore} [{text:"a"}]`).output,
        `${lore} [{text:"a"}]`
    );

    const components = `data modify entity @s Items[{id:"minecraft:stone"}].components set value`;
    assert.equal(
        capture(t1214.transformCommand, `${components} {"minecraft:custom_name":'"x"'}`).output,
        `${components} {"minecraft:custom_name":"x"}`
    );

    const damage = `data modify entity @s Items[{id:"minecraft:stone"}].components."minecraft:damage" set value`;
    assert.equal(capture(t1214.transformCommand, `${damage} 5`).output, `${damage} 5`);
});

test("filtered data path JSON array components convert click events", () => {
    const base = `data modify entity @s Items[{id:"minecraft:stone"}].components."minecraft:custom_name" set value`;
    const value = `'["x","b","c",{"text":"hello","clickEvent":{"action":"run_command","value":"say hi"}}]'`;
    assert.equal(
        capture(t1214.transformCommand, `${base} ${value}`).output,
        `${base} ["x","b","c",{text:"hello",click_event:{action:"run_command",command:"say hi"}}]`
    );
});

test("malformed filtered component values report a parse warning", () => {
    const input = `data modify entity @s Items[{id:"minecraft:stone"}].components."minecraft:custom_name" set value '["x",'`;
    const { output, rawWarnings } = capture(t1214.transformCommand, input);
    assert.equal(output, input);
    assert.match(rawWarnings, /Failed to parse text component value/);
});

test("trailing data after modern component values is reported", () => {
    const input = `data modify entity @s Items[{id:"minecraft:stone"}].components."minecraft:custom_name" set value {text:"x"}1222`;
    const { output, rawWarnings } = capture(t1214.transformCommand, input);
    assert.equal(output, input);
    assert.match(rawWarnings, /Unexpected data after text component value: 1222/);
});
