const test = require("node:test");
const assert = require("node:assert/strict");
const schema = require("../src/web/dialog-schema.js");
const simulationApi = require("../src/web/dialog-sim.js");

function errorPaths(result) {
    return result.errors.map((error) => error.path);
}

function assertInvalid(dialog, path) {
    const result = schema.validateDialog(dialog);
    assert.equal(result.ok, false, "expected the dialog to be invalid");
    assert.ok(
        errorPaths(result).some((errorPath) => errorPath === path || errorPath.startsWith(path)),
        `expected an error at ${path}, got ${JSON.stringify(result.errors)}`
    );
}

test("factory creates a valid dialog for all five types", () => {
    for (const type of schema.DIALOG_TYPES) {
        const dialog = schema.createDialog(type);
        assert.equal(schema.normalizeType(dialog.type), type);
        const result = schema.validateDialog(dialog);
        assert.equal(result.ok, true, `${type}: ${JSON.stringify(result.errors)}`);
    }
});

test("unknown dialog type is rejected", () => {
    assertInvalid({ type: "minecraft:unknown", title: "x" }, "type");
});

test("title is required and must be a component", () => {
    assertInvalid({ type: "minecraft:notice" }, "title");
    assertInvalid({ type: "minecraft:notice", title: 12 }, "title");
    assert.equal(schema.validateDialog({ type: "minecraft:notice", title: { text: "hi" } }).ok, true);
});

test("confirmation requires yes and no buttons", () => {
    assertInvalid({ type: "minecraft:confirmation", title: "x" }, "yes");
    assertInvalid({ type: "minecraft:confirmation", title: "x", yes: { label: "y" } }, "no");
});

test("multi_action requires a non-empty actions list and positive columns", () => {
    assertInvalid({ type: "minecraft:multi_action", title: "x", actions: [] }, "actions");
    const dialog = schema.createDialog("multi_action");
    dialog.columns = 0;
    assertInvalid(dialog, "columns");
});

test("dialog_list requires dialogs and accepts ids, tags, and inline dialogs", () => {
    assertInvalid({ type: "minecraft:dialog_list", title: "x" }, "dialogs");
    const dialog = schema.createDialog("dialog_list");
    dialog.dialogs = ["minecraft:foo", "#minecraft:pause_screen_additions", schema.createDialog("notice")];
    assert.equal(schema.validateDialog(dialog).ok, true);
    dialog.dialogs = [42];
    assertInvalid(dialog, "dialogs[0]");
});

test("button labels are required text components", () => {
    const dialog = schema.createDialog("notice");
    dialog.action = { tooltip: "tip" };
    assertInvalid(dialog, "action.label");
    dialog.action = { label: "ok", width: 0 };
    assertInvalid(dialog, "action.width");
});

test("plain_message body requires contents and respects width", () => {
    const dialog = schema.createDialog("notice");
    dialog.body = [{ type: "minecraft:plain_message" }];
    assertInvalid(dialog, "body[0].contents");
    dialog.body = [{ type: "minecraft:plain_message", contents: "hi", width: 1025 }];
    assertInvalid(dialog, "body[0].width");
});

test("item body validates the item stack and description", () => {
    const dialog = schema.createDialog("notice");
    dialog.body = [{ type: "minecraft:item" }];
    assertInvalid(dialog, "body[0].item");
    dialog.body = [{ type: "minecraft:item", item: { id: "minecraft:stone", count: 1.5 } }];
    assertInvalid(dialog, "body[0].item.count");
    dialog.body = [{ type: "minecraft:item", item: { id: "minecraft:stone", count: 0 } }];
    assert.equal(schema.validateDialog(dialog).ok, true);
    dialog.body = [{
        type: "minecraft:item",
        item: { id: "minecraft:stone" },
        description: { contents: "desc", width: 100 },
        width: 16,
        height: 16,
        show_decoration: false,
        show_tooltip: true
    }];
    assert.equal(schema.validateDialog(dialog).ok, true);
});

test("input keys and labels are validated for every input type", () => {
    const dialog = schema.createDialog("notice");
    dialog.inputs = [{ type: "minecraft:text", key: "bad key", label: "x" }];
    assertInvalid(dialog, "inputs[0].key");
    dialog.inputs = [{ type: "minecraft:text", key: "ok" }];
    assertInvalid(dialog, "inputs[0].label");

    dialog.inputs = [{ type: "minecraft:boolean", key: "ok", label: "x", initial: "yes" }];
    assertInvalid(dialog, "inputs[0].initial");

    dialog.inputs = [{ type: "minecraft:single_option", key: "ok", label: "x", options: [] }];
    assertInvalid(dialog, "inputs[0].options");
    dialog.inputs = [{
        type: "minecraft:single_option",
        key: "ok",
        label: "x",
        options: [{ id: "a", initial: true }, { id: "b", initial: true }]
    }];
    assertInvalid(dialog, "inputs[0].options");

    dialog.inputs = [{ type: "minecraft:number_range", key: "ok", label: "x" }];
    assertInvalid(dialog, "inputs[0].start");
    assertInvalid(dialog, "inputs[0].end");
    dialog.inputs = [{
        type: "minecraft:number_range",
        key: "ok",
        label: "x",
        start: 0,
        end: 10,
        step: -1
    }];
    assertInvalid(dialog, "inputs[0].step");
});

test("action objects validate their required fields", () => {
    const cases = [
        [{ type: "open_url" }, "action.action.url"],
        [{ type: "run_command" }, "action.action.command"],
        [{ type: "suggest_command" }, "action.action.command"],
        [{ type: "change_page", page: "one" }, "action.action.page"],
        [{ type: "copy_to_clipboard" }, "action.action.value"],
        [{ type: "show_dialog" }, "action.action.dialog"],
        [{ type: "custom" }, "action.action.id"],
        [{ type: "custom", id: "ns:x" }, "action.action.payload"],
        [{ type: "dynamic/run_command" }, "action.action.template"],
        [{ type: "dynamic/custom" }, "action.action.id"],
        [{ type: "unknown" }, "action.action.type"]
    ];
    for (const [action, path] of cases) {
        const dialog = schema.createDialog("notice");
        dialog.action = { label: "ok", action };
        assertInvalid(dialog, path);
    }
});

test("show_dialog accepts an id or an inline dialog object", () => {
    const dialog = schema.createDialog("notice");
    dialog.action = { label: "ok", action: { type: "show_dialog", dialog: "minecraft:foo" } };
    assert.equal(schema.validateDialog(dialog).ok, true);
    dialog.action.action.dialog = schema.createDialog("confirmation");
    assert.equal(schema.validateDialog(dialog).ok, true);
    dialog.action.action.dialog = { title: "x" };
    assertInvalid(dialog, "action.action.dialog");
});

test("after_action none requires pause false", () => {
    const dialog = schema.createDialog("notice");
    dialog.after_action = "none";
    assertInvalid(dialog, "after_action");
    dialog.pause = false;
    assert.equal(schema.validateDialog(dialog).ok, true);
    dialog.after_action = "sometimes";
    assertInvalid(dialog, "after_action");
});

test("JSON import/export round-trips and reports invalid input", () => {
    const dialog = schema.createDialog("multi_action");
    const text = schema.dialogToJson(dialog);
    assert.deepEqual(schema.parseDialogJson(text), dialog);
    assert.throws(() => schema.parseDialogJson("{oops"), /Invalid dialog JSON/);
    assert.throws(() => schema.parseDialogJson("[]"), /must be an object/);
});

test("componentPlainText renders text, translate, and extras", () => {
    assert.equal(schema.componentPlainText("hello"), "hello");
    assert.equal(schema.componentPlainText([{ text: "a" }, "b"]), "ab");
    assert.equal(schema.componentPlainText({
        text: "hi ",
        extra: [{ text: "there" }, { translate: "key", with: ["x"] }]
    }), "hi therekey(x)");
});

test("translatable fields list only component fields", () => {
    const dialog = {
        type: "minecraft:multi_action",
        title: "Title",
        external_title: { text: "External" },
        body: [
            { type: "minecraft:plain_message", contents: "Body text", width: 100 },
            {
                type: "minecraft:item",
                item: { id: "minecraft:stone", count: 2 },
                description: { contents: "Item description", width: 80 }
            }
        ],
        inputs: [
            { type: "minecraft:text", key: "name", label: "Name", initial: "Alex" },
            {
                type: "minecraft:single_option",
                key: "mode",
                label: "Mode",
                options: [
                    { id: "a", display: "Option A", initial: true },
                    { id: "b", display: "Option B" }
                ]
            }
        ],
        actions: [{
            label: "Run",
            tooltip: "Tip",
            action: { type: "run_command", command: "say hi" }
        }],
        exit_action: { label: "Cancel" }
    };
    const fields = schema.listTranslatableFields(dialog);
    const paths = fields.map((field) => field.path);
    assert.deepEqual(paths, [
        "title",
        "external_title",
        "body[0].contents",
        "body[1].description.contents",
        "inputs[0].label",
        "inputs[1].label",
        "inputs[1].options[0].display",
        "inputs[1].options[1].display",
        "exit_action.label",
        "actions[0].label",
        "actions[0].tooltip"
    ]);
    for (const forbidden of ["initial", "key", "id", "command", "width", "count"]) {
        assert.ok(paths.every((path) => !path.endsWith(forbidden)), `${forbidden} leaked`);
    }
});

test("translatable fields recurse into inline dialogs", () => {
    const inline = {
        type: "minecraft:notice",
        title: "Inline title",
        action: { label: "Inline button" }
    };
    const dialog = schema.createDialog("notice");
    dialog.action = { label: "Open", action: { type: "show_dialog", dialog: inline } };
    dialog.type = "minecraft:dialog_list";
    dialog.dialogs = [inline, "minecraft:other"];
    const paths = schema.listTranslatableFields(dialog).map((field) => field.path);
    assert.ok(paths.includes("action.action.dialog.title"));
    assert.ok(paths.includes("action.action.dialog.action.label"));
    assert.ok(paths.includes("dialogs[0].title"));
    assert.ok(paths.includes("dialogs[0].action.label"));
});

test("input defaults cover all four input types", () => {
    assert.equal(simulationApi.initialInputValue({ type: "minecraft:text", key: "k", initial: "x" }), "x");
    assert.equal(simulationApi.initialInputValue({ type: "minecraft:boolean", key: "k" }), false);
    assert.equal(simulationApi.initialInputValue({ type: "minecraft:boolean", key: "k", initial: true }), true);
    assert.equal(simulationApi.initialInputValue({
        type: "minecraft:single_option",
        key: "k",
        options: [{ id: "a" }, { id: "b", initial: true }]
    }), "b");
    assert.equal(simulationApi.initialInputValue({
        type: "minecraft:single_option",
        key: "k",
        options: [{ id: "a" }]
    }), "a");
    assert.equal(simulationApi.initialInputValue({
        type: "minecraft:number_range",
        key: "k",
        start: 0,
        end: 10
    }), 5);
    assert.equal(simulationApi.initialInputValue({
        type: "minecraft:number_range",
        key: "k",
        start: 0,
        end: 10,
        step: 4
    }), 5);
});

test("template substitution uses each input type's output value", () => {
    const dialog = schema.createDialog("notice");
    dialog.inputs = [
        { type: "minecraft:text", key: "name", label: "Name", initial: "Alex" },
        { type: "minecraft:boolean", key: "flag", label: "Flag", initial: true, on_true: "yes", on_false: "no" },
        {
            type: "minecraft:single_option",
            key: "mode",
            label: "Mode",
            options: [{ id: "a" }, { id: "b", initial: true }]
        },
        { type: "minecraft:number_range", key: "amount", label: "Amount", start: 0, end: 10, initial: 3 }
    ];
    const state = simulationApi.createSimulation(dialog);
    assert.equal(
        simulationApi.substituteTemplate("say $(name) $(flag) $(mode) $(amount)", state),
        "say Alex yes b 3"
    );
    simulationApi.setInput(state, "flag", false);
    assert.equal(simulationApi.substituteTemplate("$(flag)", state), "no");
    assert.equal(simulationApi.substituteTemplate("$(missing)", state), "");
    assert.equal(simulationApi.substituteTemplate("say $(missing)x", state), "say x");
});

test("template substitution applies dynamic action output", () => {
    const dialog = schema.createDialog("notice");
    dialog.inputs = [{ type: "minecraft:text", key: "message", label: "Message", initial: "hi" }];
    const state = simulationApi.createSimulation(dialog);
    const result = simulationApi.simulateAction(state, {
        type: "dynamic/run_command",
        template: "say $(message)"
    });
    assert.deepEqual(result, { kind: "command", command: "say hi", suggested: false, dynamic: true });
});

test("static actions produce safe results", () => {
    const state = simulationApi.createSimulation(schema.createDialog("notice"));
    assert.deepEqual(simulationApi.simulateAction(state, { type: "run_command", command: "say hi" }), {
        kind: "command", command: "say hi", suggested: false, dynamic: false
    });
    assert.deepEqual(simulationApi.simulateAction(state, { type: "suggest_command", command: "say hi" }), {
        kind: "command", command: "say hi", suggested: true, dynamic: false
    });
    assert.deepEqual(simulationApi.simulateAction(state, { type: "copy_to_clipboard", value: "text" }), {
        kind: "clipboard", value: "text"
    });
    const url = simulationApi.simulateAction(state, { type: "open_url", url: "https://example.com" });
    assert.equal(url.kind, "url");
    assert.equal(url.requiresConfirmation, true);
    assert.equal(url.url, "https://example.com");
    assert.deepEqual(simulationApi.simulateAction(state, { type: "custom", id: "ns:x", payload: "p" }), {
        kind: "custom", id: "ns:x", payload: "p"
    });
    assert.deepEqual(simulationApi.simulateAction(state, { type: "what" }), {
        kind: "unknown", type: "what"
    });
});

test("dynamic/custom payload merges additions with input values", () => {
    const dialog = schema.createDialog("notice");
    dialog.inputs = [
        { type: "minecraft:text", key: "name", label: "Name", initial: "Alex" },
        { type: "minecraft:boolean", key: "flag", label: "Flag", initial: true }
    ];
    const state = simulationApi.createSimulation(dialog);
    const result = simulationApi.simulateAction(state, {
        type: "dynamic/custom",
        id: "ns:action",
        additions: { extra: 1 }
    });
    assert.equal(result.kind, "custom");
    assert.equal(result.id, "ns:action");
    assert.deepEqual(result.payload, { extra: 1, name: "Alex", flag: true });
});

test("change_page updates the mock page", () => {
    const state = simulationApi.createSimulation(schema.createDialog("notice"));
    const result = simulationApi.simulateAction(state, { type: "change_page", page: 3 });
    assert.deepEqual(result, { kind: "page", page: 3 });
    assert.equal(state.page, 3);
});

test("show_dialog resolves inline dialogs and reports missing ids", () => {
    const state = simulationApi.createSimulation(schema.createDialog("notice"));
    const inline = schema.createDialog("notice");
    const loaded = simulationApi.simulateAction(state, { type: "show_dialog", dialog: inline });
    assert.equal(loaded.kind, "navigate");
    assert.equal(loaded.loaded, true);
    assert.equal(loaded.dialog, inline);

    const missing = simulationApi.simulateAction(state, {
        type: "show_dialog",
        dialog: "minecraft:missing"
    });
    assert.equal(missing.kind, "navigate");
    assert.equal(missing.loaded, false);
    assert.equal(missing.reference, "minecraft:missing");
});

test("clickButton applies after_action close, none, and wait_for_response", () => {
    const dialog = schema.createDialog("notice");
    dialog.action = { label: "OK", action: { type: "copy_to_clipboard", value: "x" } };
    let state = simulationApi.createSimulation(dialog);
    simulationApi.clickButton(state, dialog.action, {});
    assert.equal(state.closed, true);

    dialog.after_action = "none";
    state = simulationApi.createSimulation(dialog);
    simulationApi.clickButton(state, dialog.action, {});
    assert.equal(state.closed, false);
    assert.equal(state.waiting, false);

    dialog.after_action = "wait_for_response";
    state = simulationApi.createSimulation(dialog);
    simulationApi.clickButton(state, dialog.action, {});
    assert.equal(state.closed, false);
    assert.equal(state.waiting, true);
});

test("clicking a show_dialog button navigates instead of closing", () => {
    const inline = schema.createDialog("confirmation");
    const dialog = schema.createDialog("notice");
    dialog.action = { label: "Open", action: { type: "show_dialog", dialog: inline } };
    const state = simulationApi.createSimulation(dialog);
    const result = simulationApi.clickButton(state, dialog.action, {});
    assert.equal(result.kind, "navigate");
    assert.equal(state.closed, false);
    assert.equal(state.dialog, inline);
    assert.equal(state.stack.length, 1);
    assert.equal(simulationApi.navigateBack(state), true);
    assert.equal(state.dialog, dialog);
});

test("escape respects can_close_with_escape and exit_action", () => {
    const blocked = schema.createDialog("notice");
    blocked.can_close_with_escape = false;
    let state = simulationApi.createSimulation(blocked);
    assert.deepEqual(simulationApi.pressEscape(state, {}), { kind: "blocked", reason: "escape" });
    assert.equal(state.closed, false);

    const withExit = schema.createDialog("multi_action");
    state = simulationApi.createSimulation(withExit);
    const result = simulationApi.pressEscape(state, {});
    assert.equal(result.kind, "none");
    assert.equal(state.closed, true);
});

test("item body accepts both show_decorations spellings and 26.1 string item ids", () => {
    const dialog = schema.createDialog("notice");
    dialog.body = [{ type: "minecraft:item", item: "minecraft:stone" }];
    assert.equal(schema.validateDialog(dialog).ok, true);
    dialog.body[0].show_decorations = true;
    assert.equal(schema.validateDialog(dialog).ok, true);
    dialog.body[0].show_decorations = "yes";
    assertInvalid(dialog, "body[0].show_decorations");

    dialog.body = [{
        type: "minecraft:item",
        item: { id: "minecraft:stone" },
        show_decoration: false
    }];
    assert.equal(schema.validateDialog(dialog).ok, true);
    dialog.body[0].show_decoration = 1;
    assertInvalid(dialog, "body[0].show_decoration");
    dialog.body = [{ type: "minecraft:item", item: "" }];
    assertInvalid(dialog, "body[0].item");
});

test("open_url only accepts http and https URLs", () => {
    const dialog = schema.createDialog("notice");
    dialog.action = { label: "ok", action: { type: "open_url", url: "file:///etc/passwd" } };
    assertInvalid(dialog, "action.action.url");
    dialog.action.action.url = "https://example.com";
    assert.equal(schema.validateDialog(dialog).ok, true);
});

test("number_range allows reversed bounds and keeps initial inside them", () => {
    const dialog = schema.createDialog("notice");
    dialog.inputs = [{
        type: "minecraft:number_range",
        key: "value",
        label: "Value",
        start: 10,
        end: 0
    }];
    assert.equal(schema.validateDialog(dialog).ok, true);
    dialog.inputs[0].initial = 20;
    assertInvalid(dialog, "inputs[0].initial");
    dialog.inputs[0].initial = 4;
    assert.equal(schema.validateDialog(dialog).ok, true);
    dialog.inputs[0].start = 0;
    dialog.inputs[0].end = 10;
    dialog.inputs[0].initial = 20;
    assertInvalid(dialog, "inputs[0].initial");
    dialog.inputs[0].initial = 5;
    assert.equal(schema.validateDialog(dialog).ok, true);
});

test("single_option accepts the string shorthand and picks defaults", () => {
    const dialog = schema.createDialog("notice");
    dialog.inputs = [{
        type: "minecraft:single_option",
        key: "mode",
        label: "Mode",
        options: ["first", "second"]
    }];
    assert.equal(schema.validateDialog(dialog).ok, true);
    assert.equal(simulationApi.initialInputValue(dialog.inputs[0]), "first");
    const state = simulationApi.createSimulation(dialog);
    assert.equal(simulationApi.substituteTemplate("$(mode)", state), "first");
    dialog.inputs[0].options = ["", "second"];
    assertInvalid(dialog, "inputs[0].options[0]");
});

test("dynamic/run_command templates must contain a valid macro and no prefix", () => {
    const dialog = schema.createDialog("notice");
    dialog.action = { label: "ok", action: { type: "dynamic/run_command", template: "say hi" } };
    assertInvalid(dialog, "action.action.template");
    dialog.action.action.template = "/say $(name)";
    assertInvalid(dialog, "action.action.template");
    dialog.action.action.template = "say $(bad name)";
    assertInvalid(dialog, "action.action.template");
    dialog.action.action.template = "say $(name)";
    assert.equal(schema.validateDialog(dialog).ok, true);
});

test("server_links button_width is only required to be positive", () => {
    const dialog = schema.createDialog("server_links");
    dialog.button_width = 4096;
    assert.equal(schema.validateDialog(dialog).ok, true);
    dialog.button_width = 0;
    assertInvalid(dialog, "button_width");
});

test("confirmation Escape uses the no button", () => {
    const dialog = schema.createDialog("confirmation");
    dialog.no.action = { type: "copy_to_clipboard", value: "declined" };
    const state = simulationApi.createSimulation(dialog);
    const result = simulationApi.pressEscape(state, {});
    assert.equal(result.kind, "clipboard");
    assert.equal(result.value, "declined");
    assert.equal(state.closed, true);
});

test("number_range snapping uses the initial value as its anchor", () => {
    const input = {
        type: "minecraft:number_range",
        key: "value",
        label: "Value",
        start: 0,
        end: 10,
        initial: 2,
        step: 4
    };
    assert.equal(simulationApi.snapNumberRange(input, 5), 6);
    assert.equal(simulationApi.snapNumberRange(input, 9), 10);
    assert.equal(simulationApi.snapNumberRange(input, -5), 0);
    assert.equal(simulationApi.snapNumberRange({
        type: "minecraft:number_range",
        key: "value",
        label: "Value",
        start: 10,
        end: 0,
        step: 2
    }, 0), 1);
});

test("text input values are escaped for SNBT substitution", () => {
    assert.equal(simulationApi.escapeTextInput('a"b\\c'), 'a\\"b\\\\c');
    assert.equal(simulationApi.escapeTextInput("line\nnext\ttab"), "line\\nnext\\ttab");
    const dialog = schema.createDialog("notice");
    dialog.inputs = [{ type: "minecraft:text", key: "value", label: "Value", initial: 'a"b' }];
    const state = simulationApi.createSimulation(dialog);
    assert.equal(simulationApi.substituteTemplate('tellraw @s "$(value)"', state),
        'tellraw @s "a\\"b"');
});
