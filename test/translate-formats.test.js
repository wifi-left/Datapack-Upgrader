const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");
const { spawnSync } = require("node:child_process");
const { translateText, translateFile, translateFiles } = require("../src/web/translate.js");
const { parseArgs } = require("../src/cli/args.js");

function values(result) {
    return new Set(Object.values(result.result || {}).map((value) => String(value)));
}

function parsedOutput(result) {
    return JSON.parse(result.output);
}

test("legacy tellraw JSON strings parse camelCase events and keep JSON-string output", () => {
    const input = `tellraw @a '{"text":"hi","clickEvent":{"action":"run_command","value":"/say hi"},"hoverEvent":{"action":"show_text","contents":{"text":"tip"}}}'`;
    const result = translateText(input, "reskey", "demo", { format: "legacy" });
    assert.equal(result.output.length, 1);
    const command = result.output[0];
    assert.match(command, /^tellraw @a '.*'$/);
    const json = JSON.parse(command.slice("tellraw @a '".length, -1));
    assert.equal(json.clickEvent.action, "run_command");
    assert.equal(json.clickEvent.value, "/say hi");
    assert.equal(json.hoverEvent.action, "show_text");
    assert.match(json.translate, /^mt\.demo\.key_\d+$/);
    assert.equal(json.fallback, "hi");
    assert.match(json.hoverEvent.contents.translate, /^mt\.demo\.key_\d+$/);
    assert.equal(json.hoverEvent.contents.fallback, "tip");
    assert.deepEqual(values(result), new Set(["hi", "tip"]));
    assert.equal(Object.values(result.result).includes("/say hi"), false);
});

test("legacy get mode extracts only the text inside JSON-string components", () => {
    const input = `tellraw @a '{"text":"hi","hoverEvent":{"action":"show_text","contents":{"text":"tip"}}}'`;
    const result = translateText(input, "get", "demo", { format: "legacy" });
    assert.deepEqual(new Set(result.output), new Set(['"hi"=', '"tip"=']));
});

test("modern mode treats JSON-looking plain strings as text", () => {
    const input = `tellraw @a '{"text":"hi"}'`;
    const result = translateText(input, "reskey", "demo");
    assert.equal(result.output.length, 1);
    assert.equal([...values(result)][0], '{"text":"hi"}');
});

test("legacy item component JSON strings stay JSON strings in commands", () => {
    const input = `give @s stone[custom_name='{"text":"Name"}',lore=['{"text":"Lore"}']]`;
    const result = translateText(input, "reskey", "demo", { format: "legacy" });
    const output = result.output[0];
    assert.match(output, /custom_name='\{.*\}'/);
    assert.match(output, /lore=\['\{.*\}'\]/);
    const name = /custom_name='(.*?)'(?:,|\])/.exec(output);
    const lore = /lore=\['(.*?)'\]/.exec(output);
    assert.equal(JSON.parse(name[1]).fallback, "Name");
    assert.equal(JSON.parse(lore[1]).fallback, "Lore");
    assert.deepEqual(values(result), new Set(["Name", "Lore"]));
    assert.doesNotMatch(output, /custom_name=\{/);
});

test("modern item components stay inline SNBT", () => {
    const input = `give @s stone[custom_name={text:"Name"},lore=[{text:"Lore"}]]`;
    const result = translateText(input, "reskey", "demo");
    const output = result.output[0];
    assert.match(output, /custom_name=\{translate:"mt\.demo\.key_\d+",fallback:Name\}/);
    assert.match(output, /lore=\[\{translate:"mt\.demo\.key_\d+",fallback:Lore\}\]/);
    assert.deepEqual(values(result), new Set(["Name", "Lore"]));
});

test("get mode extracts item-component text in both formats", () => {
    const legacy = translateText(
        `give @s stone[custom_name='{"text":"Name"}',lore=['{"text":"Lore"}']]`,
        "get",
        "demo",
        { format: "legacy" }
    );
    assert.deepEqual(new Set(legacy.output), new Set(['"Name"=', '"Lore"=']));

    const modern = translateText(
        `give @s stone[custom_name={text:"Name"},lore=[{text:"Lore"}]]`,
        "get",
        "demo"
    );
    assert.deepEqual(new Set(modern.output), new Set(['"Name"=', '"Lore"=']));
});

test("legacy book pages become JSON strings and get extracted", () => {
    const input = `give @s written_book[written_book_content={pages:['{"text":"Page one"}'],title:{raw:'{"text":"Title"}'},author:"a"}]`;
    const result = translateText(input, "reskey", "demo", { format: "legacy" });
    const output = result.output[0];
    assert.match(output, /raw:'\{.*\}'/);
    assert.match(output, /pages:\['\{.*\}'\]/);
    assert.deepEqual(values(result), new Set(["Page one", "Title"]));
});

test("modern dialogs translate component fields and skip schema fields", () => {
    const dialog = {
        type: "minecraft:notice",
        title: { text: "Notice" },
        external_title: { text: "External" },
        body: {
            type: "minecraft:plain_message",
            contents: { text: "Body" }
        },
        inputs: [{
            type: "minecraft:text",
            key: "name",
            label: { text: "Label" },
            options: [{ id: "a", display: { text: "Display" } }]
        }],
        action: {
            label: { text: "OK" },
            tooltip: { text: "Tip" },
            action: { type: "run_command", command: "/say hi" }
        },
        key: "plain-key"
    };
    const result = translateFile("data/demo/dialog/test.json", JSON.stringify(dialog), "reskey");
    assert.equal(result.isJson, true);
    const output = parsedOutput(result);
    assert.match(output.title.translate, /^mt\./);
    assert.equal(output.title.fallback, "Notice");
    assert.equal(output.external_title.fallback, "External");
    assert.equal(output.body.contents.fallback, "Body");
    assert.equal(output.inputs[0].key, "name");
    assert.equal(output.inputs[0].label.fallback, "Label");
    assert.equal(output.inputs[0].options[0].id, "a");
    assert.equal(output.inputs[0].options[0].display.fallback, "Display");
    assert.equal(output.action.label.fallback, "OK");
    assert.equal(output.action.tooltip.fallback, "Tip");
    assert.equal(output.action.action.command, "/say hi");
    assert.equal(output.key, "plain-key");
    assert.equal(output.type, "minecraft:notice");
    assert.deepEqual(
        new Set([...values(result)].sort()),
        new Set(["Notice", "External", "Body", "Label", "Display", "OK", "Tip"].sort())
    );
});

test("dialog body item descriptions and all dialog types are traversed", () => {
    const base = { can_close_with_escape: true, pause: false, after_action: "close" };
    const input = {
        type: "minecraft:dialog_list",
        title: { text: "List" },
        body: [{
            type: "minecraft:item",
            item: { id: "minecraft:stone", count: 1 },
            description: { contents: { text: "Description" } }
        }],
        dialogs: [{
            type: "minecraft:notice",
            title: { text: "Inline" },
            ...base
        }],
        exit_action: { label: { text: "Exit" }, tooltip: { text: "Exit tip" } }
    };
    const result = translateFile("data/demo/dialog/list.json", JSON.stringify(input), "reskey");
    const output = parsedOutput(result);
    assert.equal(output.body[0].description.contents.fallback, "Description");
    assert.equal(output.dialogs[0].title.fallback, "Inline");
    assert.equal(output.exit_action.label.fallback, "Exit");
    assert.equal(output.exit_action.tooltip.fallback, "Exit tip");
    assert.equal(output.body[0].item.id, "minecraft:stone");

    const cases = [
        ["confirmation", { yes: { label: { text: "Yes" } }, no: { label: { text: "No" } } },
            ["Yes", "No"]],
        ["multi_action", {
            actions: [{ label: { text: "One" } }, { label: { text: "Two" }, tooltip: { text: "Two tip" } }],
            exit_action: { label: { text: "Cancel" } }
        }, ["One", "Two", "Two tip", "Cancel"]],
        ["server_links", { exit_action: { label: { text: "Back" } } }, ["Back"]]
    ];
    for (const [type, fields, expected] of cases) {
        const doc = { type: `minecraft:${type}`, title: { text: "Title" }, ...fields };
        const caseResult = translateFile(`data/demo/dialog/${type}.json`, JSON.stringify(doc), "reskey");
        assert.deepEqual(
            new Set([...values(caseResult)].sort()),
            new Set(["Title", ...expected].sort()),
            type
        );
    }
});

test("inline show_dialog definitions are traversed", () => {
    const dialog = {
        type: "minecraft:notice",
        title: { text: "Root" },
        action: {
            label: { text: "Open" },
            action: {
                type: "show_dialog",
                dialog: {
                    type: "minecraft:notice",
                    title: { text: "Nested" }
                }
            }
        }
    };
    const result = translateFile("data/demo/dialog/root.json", JSON.stringify(dialog), "reskey");
    assert.deepEqual(new Set([...values(result)].sort()), new Set(["Root", "Nested", "Open"].sort()));
});

test("legacy mode skips dialog JSON with a warning", () => {
    const dialog = JSON.stringify({
        type: "minecraft:notice",
        title: { text: "Notice" }
    });
    const result = translateFile("data/demo/dialog/test.json", dialog, "reskey", { format: "legacy" });
    assert.equal(result.output, dialog);
    assert.deepEqual(result.result, {});
    assert.match(result.rawWarnings, /Dialog JSON is only supported in modern/);
});

test("advancement and loot table JSON translate JSON-string components in legacy mode", () => {
    const advancement = JSON.stringify({
        display: {
            title: { text: "Title" },
            description: "Description"
        }
    });
    const advancementResult = translateFile("adv/demo.json", advancement, "reskey", { format: "legacy" });
    assert.deepEqual(values(advancementResult), new Set(["Title", "Description"]));

    const quotedAdvancement = JSON.stringify({
        display: {
            title: '{"text":"Quoted title"}'
        }
    });
    const quotedResult = translateFile("adv/quoted.json", quotedAdvancement, "reskey", { format: "legacy" });
    const quotedOutput = parsedOutput(quotedResult);
    assert.equal(typeof quotedOutput.display.title, "string");
    assert.equal(JSON.parse(quotedOutput.display.title).fallback, "Quoted title");
    assert.deepEqual(values(quotedResult), new Set(["Quoted title"]));

    const loot = JSON.stringify({
        pools: [{
            name: "minecraft:stone",
            entries: [{
                type: "minecraft:item",
                functions: [{
                    function: "minecraft:set_components",
                    components: {
                        custom_name: '{"text":"Loot name"}',
                        custom_data: { ignore: true }
                    }
                }, {
                    function: "minecraft:set_name",
                    name: '{"text":"Function name"}'
                }, {
                    function: "minecraft:set_lore",
                    lore: ['{"text":"Lore line"}']
                }]
            }]
        }]
    });
    const lootResult = translateFile("loot/demo.json", loot, "reskey", { format: "legacy" });
    const output = parsedOutput(lootResult);
    const functions = output.pools[0].entries[0].functions;
    const components = functions[0].components;
    assert.equal(typeof components.custom_name, "string");
    assert.equal(JSON.parse(components.custom_name).fallback, "Loot name");
    assert.deepEqual(components.custom_data, { ignore: true });
    assert.equal(JSON.parse(functions[1].name).fallback, "Function name");
    assert.equal(JSON.parse(functions[2].lore[0]).fallback, "Lore line");
    assert.deepEqual(values(lootResult), new Set(["Loot name", "Function name", "Lore line"]));
});

test("mixed legacy and modern files in one reskey run keep duplicate reporting", () => {
    const legacy = `tellraw @a '{"text":"legacy"}'`;
    const modern = `tellraw @a {"text":"modern"}`;
    const bulk = translateFiles([
        { name: "a.mcfunction", content: legacy },
        { name: "b.mcfunction", content: modern },
        { name: "a.mcfunction", content: legacy }
    ], "reskey", { format: "legacy" });
    assert.deepEqual(bulk.duplicateNamespaces, ["a"]);
    assert.deepEqual(new Set(Object.values(bulk.result)), new Set(["legacy", "modern"]));
    assert.ok(bulk.warnings === "" || typeof bulk.warnings === "string");
});

test("CLI --format defaults to modern, accepts legacy, and rejects unknown values", () => {
    const root = path.join(__dirname, "..");
    const modern = spawnSync(
        process.execPath,
        ["index.js", "translate", "reskey", "-c", `tellraw @a '{"text":"hi"}'`],
        { cwd: root, encoding: "utf8", timeout: 10000 }
    );
    assert.equal(modern.status, 0, modern.stderr);
    assert.match(modern.stdout, /mt\.command\.key_\d+/);

    const legacy = spawnSync(
        process.execPath,
        ["index.js", "translate", "reskey", "--format", "legacy", "-c", `tellraw @a '{"text":"hi"}'`],
        { cwd: root, encoding: "utf8", timeout: 10000 }
    );
    assert.equal(legacy.status, 0, legacy.stderr);
    assert.match(legacy.stdout, /"translate":"mt\.command\.key_\d+"/);
    assert.match(legacy.stdout, /"mt\.command\.key_\d+": "hi"/);

    const unknown = spawnSync(
        process.execPath,
        ["index.js", "translate", "reskey", "--format", "nope", "-c", "say hi"],
        { cwd: root, encoding: "utf8", timeout: 10000 }
    );
    assert.equal(unknown.status, 1);
    assert.match(unknown.stderr, /Unknown text format/);

    const parsed = parseArgs(["translate", "get", "--format", "legacy", "-i", "a", "-o", "b"]);
    assert.equal(parsed.options.format, "legacy");
});

test("filtered data paths translate component values in modern mode", () => {
    const input = `data modify entity @s Items[{id:"minecraft:stone"}].components."minecraft:custom_name" set value ["x","b","c",{"text":"hello"}]`;
    const got = translateText(input, "get", "demo");
    assert.deepEqual(new Set(got.output), new Set(['"x"=', '"b"=', '"c"=', '"hello"=']));

    const replaced = translateText(input, "reskey", "demo");
    assert.match(replaced.output[0], /Items\[\{id:"minecraft:stone"\}\]/);
    assert.match(replaced.output[0], /components\."minecraft:custom_name" set value \[/);
    assert.match(replaced.output[0], /translate:"mt\.demo\.key_/);
    assert.deepEqual(values(replaced), new Set(["x", "b", "c", "hello"]));
});

test("filtered data paths translate legacy JSON-string component values", () => {
    const input = `data modify entity @s Items[{id:"minecraft:stone"}].components."minecraft:custom_name" set value '["x","b","c",{"text":"hello"}]'`;
    const got = translateText(input, "get", "demo", { format: "legacy" });
    assert.deepEqual(new Set(got.output), new Set(['"x"=', '"b"=', '"c"=', '"hello"=']));

    const replaced = translateText(input, "reskey", "demo", { format: "legacy" });
    const match = /set value '(.*)'$/.exec(replaced.output[0]);
    assert.ok(match);
    const decoded = JSON.parse(match[1]);
    assert.equal(decoded.length, 4);
    assert.equal(decoded[0].fallback, "x");
    assert.match(decoded[0].translate, /^mt\.demo\.key_/);
    assert.deepEqual(values(replaced), new Set(["x", "b", "c", "hello"]));
});
