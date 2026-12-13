const test = require("node:test");
const assert = require("node:assert/strict");
const {
    legacyTextToModern,
    modernTextToLegacy,
    parseComponentText
} = require("../src/web/text-components.js");

function legacy(text) {
    return JSON.parse(text);
}

function legacyToModernPlain(component) {
    return parseComponentText(legacyTextToModern(JSON.stringify(component)));
}

function modernToLegacyPlain(component) {
    return JSON.parse(modernTextToLegacy(component));
}

test("bare legacy component becomes canonical modern SNBT", () => {
    const input = JSON.stringify({
        text: "hi",
        color: "red",
        extra: [{ text: "a" }],
        clickEvent: { action: "run_command", value: "/say hi" }
    });
    const output = legacyTextToModern(input);
    assert.equal(
        output,
        '{text:hi,color:red,extra:[{text:a}],click_event:{action:run_command,command:"/say hi"}}'
    );
    assert.deepEqual(parseComponentText(output), {
        text: "hi",
        color: "red",
        extra: [{ text: "a" }],
        click_event: { action: "run_command", command: "/say hi" }
    });
});

test("bare modern component becomes legacy JSON", () => {
    const output = modernTextToLegacy('{text:"hi",click_event:{action:"run_command",command:"/say hi"}}');
    assert.equal(output, '{"text":"hi","clickEvent":{"action":"run_command","value":"/say hi"}}');
});

test("click event fields map in both directions", () => {
    assert.equal(
        legacyTextToModern(JSON.stringify({ clickEvent: { action: "open_url", value: "https://x" } })),
        '{click_event:{action:open_url,url:"https://x"}}'
    );
    assert.equal(
        modernTextToLegacy('{click_event:{action:"open_url",url:"https://x"}}'),
        '{"clickEvent":{"action":"open_url","value":"https://x"}}'
    );
    assert.equal(
        legacyTextToModern(JSON.stringify({ clickEvent: { action: "change_page", value: "2" } })),
        '{click_event:{action:change_page,page:2}}'
    );
    assert.equal(
        modernTextToLegacy('{click_event:{action:"change_page",page:2}}'),
        '{"clickEvent":{"action":"change_page","value":"2"}}'
    );
});

test("hover show_text moves contents to value", () => {
    assert.deepEqual(
        legacyToModernPlain({
            text: "hi",
            hoverEvent: { action: "show_text", contents: { text: "tip" } }
        }),
        { text: "hi", hover_event: { action: "show_text", value: { text: "tip" } } }
    );
    assert.deepEqual(
        modernToLegacyPlain('{text:"hi",hover_event:{action:"show_text",value:{text:"tip"}}}'),
        { text: "hi", hoverEvent: { action: "show_text", value: { text: "tip" } } }
    );
});

test("hover show_item flattens and wraps item stacks", () => {
    const legacyComponent = {
        hoverEvent: {
            action: "show_item",
            contents: {
                id: "minecraft:stone",
                count: 1,
                components: { custom_name: '{"text":"x"}' }
            }
        }
    };
    const modern = legacyToModernPlain(legacyComponent);
    assert.deepEqual(modern, {
        hover_event: {
            action: "show_item",
            id: "minecraft:stone",
            count: 1,
            components: { custom_name: { text: "x" } }
        }
    });
    assert.deepEqual(
        modernToLegacyPlain('{hover_event:{action:"show_item",id:"minecraft:stone",count:1,components:{custom_name:{text:"x"}}}}'),
        {
            hoverEvent: {
                action: "show_item",
                contents: {
                    id: "minecraft:stone",
                    count: 1,
                    components: { custom_name: '{"text":"x"}' }
                }
            }
        }
    );
});

test("hover show_entity flattens and wraps its payload", () => {
    const legacyComponent = {
        hoverEvent: {
            action: "show_entity",
            contents: { name: { text: "Steve" }, id: "123", type: "minecraft:player" }
        }
    };
    assert.deepEqual(legacyToModernPlain(legacyComponent), {
        hover_event: {
            action: "show_entity",
            name: { text: "Steve" },
            id: "123",
            type: "minecraft:player"
        }
    });
    assert.deepEqual(
        modernToLegacyPlain('{hover_event:{action:"show_entity",name:{text:"Steve"},id:"123",type:"minecraft:player"}}'),
        {
            hoverEvent: {
                action: "show_entity",
                contents: { name: { text: "Steve" }, id: "123", type: "minecraft:player" }
            }
        }
    );
});

test("nested extras are converted recursively", () => {
    const output = legacyTextToModern(JSON.stringify({
        text: "a",
        extra: [{
            text: "b",
            extra: [{ text: "c", clickEvent: { action: "suggest_command", value: "/x" } }]
        }]
    }));
    assert.deepEqual(parseComponentText(output), {
        text: "a",
        extra: [{
            text: "b",
            extra: [{ text: "c", click_event: { action: "suggest_command", command: "/x" } }]
        }]
    });
});

test("item component wrappers convert custom_name and lore", () => {
    assert.equal(legacyTextToModern(`custom_name='{"text":"x"}'`), "custom_name={text:x}");
    assert.equal(modernTextToLegacy('custom_name={text:"x"}'), `custom_name='{"text":"x"}'`);
    assert.equal(
        legacyTextToModern(`!minecraft:custom_name='{"text":"x"}'`),
        "!minecraft:custom_name={text:x}"
    );
    assert.equal(
        legacyTextToModern(`lore=['{"text":"a"}','{"text":"b"}']`),
        "lore=[{text:a},{text:b}]"
    );
    assert.equal(
        modernTextToLegacy('lore=[{text:"a"},{text:"b"}]'),
        `lore=['{"text":"a"}','{"text":"b"}']`
    );
});

test("supported commands convert their component argument", () => {
    const legacyJSON = JSON.stringify({
        text: "hi",
        clickEvent: { action: "open_url", value: "https://x" }
    });
    assert.equal(
        legacyTextToModern(`tellraw @a ${legacyJSON}`),
        'tellraw @a {text:hi,click_event:{action:open_url,url:"https://x"}}'
    );
    assert.equal(
        modernTextToLegacy('tellraw @a {text:"hi",click_event:{action:"open_url",url:"https://x"}}'),
        `tellraw @a {"text":"hi","clickEvent":{"action":"open_url","value":"https://x"}}`
    );
    assert.equal(
        modernTextToLegacy('title @a title {text:"hi"}'),
        'title @a title {"text":"hi"}'
    );
    assert.equal(
        modernTextToLegacy('bossbar demo set name {text:"hi"}'),
        'bossbar demo set name {"text":"hi"}'
    );
    assert.equal(
        modernTextToLegacy('team modify red prefix {text:"RD "}'),
        'team modify red prefix {"text":"RD "}'
    );
    assert.equal(
        modernTextToLegacy('scoreboard players display name obj {text:"Hi"}'),
        'scoreboard players display name obj {"text":"Hi"}'
    );
    assert.equal(
        modernTextToLegacy('/tellraw @a {text:"hi"}'),
        '/tellraw @a {"text":"hi"}'
    );
});

test("string components are preserved", () => {
    assert.equal(legacyTextToModern('"hello"'), "hello");
    assert.equal(modernTextToLegacy("hello"), '"hello"');
    assert.equal(legacyTextToModern('"say \\"hi\\""'), '"say \\"hi\\""');
    assert.equal(modernTextToLegacy('{text:"say \\"hi\\""}'), '{"text":"say \\"hi\\""}');
});

test("round-trips preserve component semantics", () => {
    const legacyCases = [
        { text: "hi", color: "red", extra: [{ text: "a", bold: true }] },
        { translate: "key", fallback: "fallback", with: ["x", { text: "y" }] },
        { text: "a", clickEvent: { action: "run_command", value: "/say a" } },
        { text: "a", hoverEvent: { action: "show_text", value: { text: "tip" } } },
        { hoverEvent: { action: "show_item", contents: { id: "minecraft:stone" } } },
        { hoverEvent: { action: "show_entity", contents: { name: "Steve", type: "minecraft:player" } } }
    ];
    for (const component of legacyCases) {
        const modern = legacyTextToModern(JSON.stringify(component));
        const back = modernTextToLegacy(modern);
        assert.deepEqual(legacy(back), component);
    }
});

test("invalid inputs are rejected with a clear error", () => {
    assert.throws(() => legacyTextToModern(""), /No input/);
    assert.throws(() => legacyTextToModern("{broken"), /Invalid text component/);
    assert.throws(() => legacyTextToModern("1"), /not a text component/);
    assert.throws(() => modernTextToLegacy("custom_name="), /missing a value/);
});
