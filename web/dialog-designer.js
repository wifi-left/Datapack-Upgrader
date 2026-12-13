// Dialog designer UI: form editor, live mock preview, safe interaction
// simulation, JSON import/export, and a translatable-text sidebar.
//
// The dialog object is the source of truth. The form mutates it in place; the
// JSON pane mirrors it and can replace it. All Minecraft actions are simulated:
// commands are displayed, URLs need confirmation, and nothing executes.

const schema = require("./src/web/dialog-schema.js");
const simulationApi = require("./src/web/dialog-sim.js");
const { parseComponentText } = require("./src/web/text-components.js");
const { componentSegments, componentPlainText: renderPlainText } = require("./src/web/component-render.js");

const ACTION_LABELS = {
    "": "None",
    open_url: "open_url",
    run_command: "run_command",
    suggest_command: "suggest_command",
    change_page: "change_page",
    copy_to_clipboard: "copy_to_clipboard",
    show_dialog: "show_dialog",
    custom: "custom",
    "dynamic/run_command": "dynamic/run_command",
    "dynamic/custom": "dynamic/custom"
};

function defaultAction(type) {
    switch (type) {
        case "open_url":
            return { type, url: "https://example.com" };
        case "run_command":
        case "suggest_command":
            return { type, command: "say hello" };
        case "change_page":
            return { type, page: 1 };
        case "copy_to_clipboard":
            return { type, value: "text" };
        case "show_dialog":
            return { type, dialog: "" };
        case "custom":
            return { type, id: "namespace:custom", payload: "" };
        case "dynamic/run_command":
            return { type, template: "say $(key)" };
        case "dynamic/custom":
            return { type, id: "namespace:custom", additions: {} };
        default:
            return null;
    }
}

function createDialogDesigner(options) {
    const tr = options.tr;
    const element = options.element;
    const buttonElement = options.buttonElement;
    const editor = options.editor;
    const toast = options.toast || function () {};
    const copyText = options.copyText || function () {};
    const downloadTextFile = options.downloadTextFile || function () {};
    const readFileAsText = options.readFileAsText;

    const $ = (id) => document.getElementById(id);

    let dialog = schema.createDialog("notice");
    let simulation = simulationApi.createSimulation(dialog);
    let uiLog = [];
    let dirtyInputs = new Set();
    let dialogStack = [];

    function el(tag, className, text) {
        return element(tag, className, text);
    }

    function makeButton(text, handler, className) {
        return buttonElement(text, handler, className);
    }

    function status(message, tone) {
        const node = $("dialog-status");
        node.textContent = message || "";
        node.classList.remove("error", "ok");
        if (tone === "error") node.classList.add("error");
        else if (tone === "ok") node.classList.add("ok");
    }

    function appendComponent(host, component, baseStyle) {
        const segments = componentSegments(component, baseStyle || {});
        for (const segment of segments) {
            const span = el("span", null, segment.text);
            const style = segment.style || {};
            if (style.color) span.style.color = style.color;
            if (style.bold) span.style.fontWeight = "700";
            if (style.italic) span.style.fontStyle = "italic";
            const decorations = [];
            if (style.underlined) decorations.push("underline");
            if (style.strikethrough) decorations.push("line-through");
            if (decorations.length > 0) span.style.textDecoration = decorations.join(" ");
            if (style.obfuscated) span.classList.add("mc-obfuscated");
            if (segment.title) span.title = segment.title;
            if (segment.click != null) {
                span.classList.add("mock-clickable");
                span.addEventListener("click", (event) => {
                    event.stopPropagation();
                    const result = simulationApi.clickButton(simulation, {
                        label: segment.text,
                        action: segment.click
                    }, {});
                    handleSimulationResult(result);
                });
            }
            host.appendChild(span);
        }
        return segments.map((segment) => segment.text).join("");
    }

    function componentEditorText(value) {
        if (value == null) return "";
        if (typeof value === "string") return value;
        try {
            return JSON.stringify(value);
        } catch (e) {
            return String(value);
        }
    }

    function parseComponentEditorText(text) {
        const trimmed = String(text == null ? "" : text).trim();
        if (trimmed === "") return null;
        try {
            // Accept plain text, JSON components, and SNBT components such as
            // {text:"hi",color:red} from the shared component parser.
            return parseComponentText(trimmed);
        } catch (e) {
            // Keep partially typed input as plain text so the user can keep editing.
            return String(text);
        }
    }

    function setOptional(object, key, value) {
        if (value === null || value === undefined) delete object[key];
        else object[key] = value;
    }

    function isCompoundDescription(value) {
        return schema.isPlainObject(value) &&
            Object.prototype.hasOwnProperty.call(value, "contents");
    }

    function bodyList() {
        if (Array.isArray(dialog.body)) return dialog.body;
        if (dialog.body != null) dialog.body = [dialog.body];
        else dialog.body = [];
        return dialog.body;
    }

    function dialogsList() {
        if (Array.isArray(dialog.dialogs)) return dialog.dialogs;
        if (dialog.dialogs != null) dialog.dialogs = [dialog.dialogs];
        else dialog.dialogs = [];
        return dialog.dialogs;
    }

    function field(labelText, control, extraClass) {
        const label = el("label", "field dialog-field" + (extraClass ? " " + extraClass : ""));
        label.appendChild(el("span", null, labelText));
        label.appendChild(control);
        return label;
    }

    function checkbox(labelText, checked, onChange) {
        const label = el("label", "checkbox");
        const input = el("input");
        input.type = "checkbox";
        input.checked = Boolean(checked);
        input.addEventListener("change", () => onChange(input.checked));
        label.appendChild(input);
        label.appendChild(el("span", null, labelText));
        return label;
    }

    function textInput(value, onChange, placeholder) {
        const input = el("input");
        input.type = "text";
        if (value != null) input.value = value;
        if (placeholder) input.placeholder = placeholder;
        input.addEventListener("input", () => onChange(input.value));
        return input;
    }

    function numberInput(value, onChange) {
        const input = el("input");
        input.type = "number";
        input.value = value == null ? "" : String(value);
        input.addEventListener("change", () => {
            const raw = input.value.trim();
            if (raw === "") {
                onChange(null);
                return;
            }
            const number = Number(raw);
            if (Number.isFinite(number)) onChange(number);
        });
        return input;
    }

    function textArea(value, onChange, rows) {
        const area = el("textarea", "dialog-textarea");
        area.rows = rows || 2;
        if (value != null) area.value = value;
        area.addEventListener("input", () => onChange(area.value));
        return area;
    }

    function componentControl(object, key, required, onChanged) {
        const area = textArea(componentEditorText(object[key]), (text) => {
            const parsed = parseComponentEditorText(text);
            if (parsed == null && required) object[key] = "";
            else setOptional(object, key, parsed);
            onChanged();
        }, 2);
        area.placeholder = tr("dialog.fieldHint");
        return area;
    }

    function selectControl(value, entries, onChange) {
        const select = el("select");
        for (const entry of entries) {
            const option = el("option", null, entry.label);
            option.value = entry.value;
            select.appendChild(option);
        }
        select.value = value == null ? "" : value;
        select.addEventListener("change", () => onChange(select.value));
        return select;
    }

    function removeButton(handler) {
        return makeButton(tr("common.remove"), handler, "small");
    }

    function syncJson() {
        if (editor != null) editor.setValue(schema.dialogToJson(dialog));
    }

    function syncSimulation() {
        const defaults = simulationApi.inputDefaults(dialog);
        const values = {};
        for (const key of Object.keys(defaults)) {
            values[key] = dirtyInputs.has(key) &&
                Object.prototype.hasOwnProperty.call(simulation.values, key)
                ? simulation.values[key]
                : defaults[key];
        }
        simulation.dialog = dialog;
        simulation.values = values;
    }

    function edited() {
        syncSimulation();
        renderPreview();
        renderTextList();
        syncJson();
    }

    function structural() {
        renderForm();
        edited();
    }

    function showDialog(next, keepStack) {
        dialog = next;
        if (!keepStack) dialogStack = [];
        simulation = simulationApi.createSimulation(dialog);
        uiLog = [];
        dirtyInputs = new Set();
        $("dialog-type").value = schema.normalizeType(dialog.type || "notice");
        renderForm();
        renderPreview();
        renderTextList();
        renderLog();
        syncJson();
    }

    function replaceDialog(next) {
        showDialog(next, false);
    }

    function editInlineDialog(target) {
        if (!schema.isDialogDocument(target)) return;
        dialogStack.push(dialog);
        showDialog(target, true);
    }

    function leaveInlineDialog() {
        if (dialogStack.length === 0) return;
        const parent = dialogStack.pop();
        showDialog(parent, true);
    }

    function changeDialogType(type) {
        const next = schema.createDialog(type);
        if (dialogStack.length > 0) {
            for (const key of Object.keys(dialog)) delete dialog[key];
            Object.assign(dialog, next);
            showDialog(dialog, true);
        } else {
            replaceDialog(next);
        }
    }

    // ---------- form ----------

    function renderForm() {
        const host = $("dialog-form");
        host.textContent = "";
        if (dialogStack.length > 0) {
            const bar = el("div", "dialog-subhead");
            bar.appendChild(makeButton(tr("dialog.backToParent"), leaveInlineDialog, "small"));
            host.appendChild(bar);
        }
        host.appendChild(commonSection());
        const specific = specificSection();
        if (specific != null) host.appendChild(specific);
        host.appendChild(inputSection());
    }

    function commonSection() {
        const box = el("fieldset", "dialog-section");
        box.appendChild(el("legend", null, tr("dialog.common")));

        box.appendChild(field(tr("dialog.title"), componentControl(dialog, "title", true, edited)));
        box.appendChild(field(tr("dialog.externalTitle"),
            componentControl(dialog, "external_title", false, edited)));

        const bodyBox = el("div", "dialog-subsection");
        const head = el("div", "dialog-subhead");
        head.appendChild(el("strong", null, tr("dialog.body")));
        head.appendChild(makeButton(tr("dialog.addMessage"), () => {
            bodyList().push({ type: "minecraft:plain_message", contents: "Message" });
            structural();
        }, "small"));
        head.appendChild(makeButton(tr("dialog.addItem"), () => {
            bodyList().push({
                type: "minecraft:item",
                item: { id: "minecraft:stone", count: 1 },
                description: "Item"
            });
            structural();
        }, "small"));
        bodyBox.appendChild(head);

        const list = bodyList();
        list.forEach((bodyElement, index) => {
            bodyBox.appendChild(bodyEditor(bodyElement, index, list));
        });
        box.appendChild(bodyBox);

        const flags = el("div", "dialog-flags");
        flags.appendChild(checkbox(tr("dialog.canClose"),
            dialog.can_close_with_escape !== false,
            (checked) => {
                if (checked) delete dialog.can_close_with_escape;
                else dialog.can_close_with_escape = false;
                edited();
            }));
        flags.appendChild(checkbox(tr("dialog.pause"),
            dialog.pause !== false,
            (checked) => {
                if (checked) delete dialog.pause;
                else dialog.pause = false;
                edited();
            }));
        flags.appendChild(field(tr("dialog.afterAction"), selectControl(
            dialog.after_action == null ? "close" : dialog.after_action,
            [
                { value: "close", label: tr("dialog.afterClose") },
                { value: "none", label: tr("dialog.afterNone") },
                { value: "wait_for_response", label: tr("dialog.afterWait") }
            ],
            (value) => {
                setOptional(dialog, "after_action", value === "close" ? null : value);
                edited();
            }
        )));
        box.appendChild(flags);
        return box;
    }

    function bodyEditor(bodyElement, index, list) {
        if (bodyElement == null || typeof bodyElement !== "object" || Array.isArray(bodyElement)) {
            bodyElement = { type: "minecraft:plain_message", contents: "" };
            list[index] = bodyElement;
        }
        const row = el("div", "dialog-array-row");
        const head = el("div", "dialog-array-head");
        head.appendChild(selectControl(schema.normalizeType(bodyElement.type), [
            { value: "plain_message", label: "plain_message" },
            { value: "item", label: "item" }
        ], (value) => {
            list[index] = value === "item"
                ? {
                    type: "minecraft:item",
                    item: { id: "minecraft:stone", count: 1 },
                    description: "Item"
                }
                : { type: "minecraft:plain_message", contents: "Message" };
            structural();
        }));
        head.appendChild(removeButton(() => {
            list.splice(index, 1);
            structural();
        }));
        row.appendChild(head);

        if (schema.normalizeType(bodyElement.type) === "item") {
            const stringItem = typeof bodyElement.item === "string";
            const item = stringItem
                ? null
                : (bodyElement.item && typeof bodyElement.item === "object"
                    ? bodyElement.item
                    : (bodyElement.item = { id: "minecraft:stone" }));
            row.appendChild(field(tr("dialog.itemId"),
                textInput(stringItem ? bodyElement.item : item.id, (value) => {
                    if (stringItem) bodyElement.item = value;
                    else setOptional(item, "id", value === "" ? null : value);
                    edited();
                })));
            if (stringItem) {
                row.appendChild(makeButton(tr("dialog.useItemObject"), () => {
                    bodyElement.item = { id: bodyElement.item, count: 1 };
                    structural();
                }, "small"));
            } else {
                row.appendChild(field(tr("dialog.itemCount"),
                    numberInput(item.count, (value) => {
                        setOptional(item, "count", value);
                        edited();
                    })));
                row.appendChild(field(tr("dialog.itemComponents"), textArea(
                    item.components == null ? "" : JSON.stringify(item.components, null, 2),
                    (text) => {
                        if (text.trim() === "") {
                            delete item.components;
                            edited();
                            return;
                        }
                        try {
                            const parsed = JSON.parse(text);
                            if (parsed != null && typeof parsed === "object" && !Array.isArray(parsed)) {
                                item.components = parsed;
                                edited();
                            }
                        } catch (e) {
                            // Keep the previous components until the JSON is valid.
                        }
                    }, 3)));
            }
            if (isCompoundDescription(bodyElement.description)) {
                row.appendChild(field(tr("dialog.description"),
                    componentControl(bodyElement.description, "contents", false, edited)));
                row.appendChild(field(tr("dialog.descriptionWidth"),
                    numberInput(bodyElement.description.width, (value) => {
                        setOptional(bodyElement.description, "width", value);
                        edited();
                    })));
                row.appendChild(makeButton(tr("dialog.usePlainDescription"), () => {
                    bodyElement.description = bodyElement.description.contents;
                    structural();
                }, "small"));
            } else {
                row.appendChild(field(tr("dialog.description"),
                    componentControl(bodyElement, "description", false, edited)));
                row.appendChild(makeButton(tr("dialog.useCompoundDescription"), () => {
                    bodyElement.description = {
                        contents: bodyElement.description == null ? "" : bodyElement.description,
                        width: 200
                    };
                    structural();
                }, "small"));
            }
            row.appendChild(checkbox(tr("dialog.showDecoration"),
                bodyElement.show_decorations !== false && bodyElement.show_decoration !== false,
                (checked) => {
                    delete bodyElement.show_decoration;
                    setOptional(bodyElement, "show_decorations", checked ? null : false);
                    edited();
                }));
            row.appendChild(checkbox(tr("dialog.showTooltip"),
                bodyElement.show_tooltip !== false,
                (checked) => {
                    setOptional(bodyElement, "show_tooltip", checked ? null : false);
                    edited();
                }));
            row.appendChild(field(tr("dialog.width"),
                numberInput(bodyElement.width, (value) => {
                    setOptional(bodyElement, "width", value);
                    edited();
                })));
            row.appendChild(field(tr("dialog.height"),
                numberInput(bodyElement.height, (value) => {
                    setOptional(bodyElement, "height", value);
                    edited();
                })));
        } else {
            row.appendChild(field(tr("dialog.contents"),
                componentControl(bodyElement, "contents", true, edited)));
            row.appendChild(field(tr("dialog.width"),
                numberInput(bodyElement.width, (value) => {
                    setOptional(bodyElement, "width", value);
                    edited();
                })));
        }
        return row;
    }

    function inputSection() {
        const box = el("fieldset", "dialog-section");
        const legend = el("legend", null, tr("dialog.inputs"));
        box.appendChild(legend);
        box.appendChild(makeButton(tr("dialog.addInput"), () => {
            dialog.inputs = Array.isArray(dialog.inputs) ? dialog.inputs : [];
            dialog.inputs.push({
                type: "minecraft:text",
                key: "key" + (dialog.inputs.length + 1),
                label: "Input"
            });
            structural();
        }, "small"));

        const list = Array.isArray(dialog.inputs) ? dialog.inputs : [];
        list.forEach((input, index) => box.appendChild(inputEditor(input, index, list)));
        return box;
    }

    function inputEditor(input, index, list) {
        if (input == null || typeof input !== "object" || Array.isArray(input)) {
            input = { type: "minecraft:text", key: "key", label: "" };
            list[index] = input;
        }
        const row = el("div", "dialog-array-row");
        const head = el("div", "dialog-array-head");
        head.appendChild(selectControl(schema.normalizeType(input.type), [
            { value: "text", label: "text" },
            { value: "boolean", label: "boolean" },
            { value: "single_option", label: "single_option" },
            { value: "number_range", label: "number_range" }
        ], (value) => {
            dirtyInputs.delete(input.key);
            list[index] = inputDefaultsFor(value, input.key);
            structural();
        }));
        head.appendChild(removeButton(() => {
            dirtyInputs.delete(input.key);
            list.splice(index, 1);
            structural();
        }));
        row.appendChild(head);

        row.appendChild(field(tr("dialog.key"), textInput(input.key, (value) => {
            dirtyInputs.delete(input.key);
            input.key = value;
            dirtyInputs.delete(value);
            edited();
        })));
        row.appendChild(field(tr("dialog.label"), componentControl(input, "label", true, edited)));

        const type = schema.normalizeType(input.type);
        if (type === "text") {
            row.appendChild(field(tr("dialog.initial"), textInput(input.initial, (value) => {
                setOptional(input, "initial", value === "" ? null : value);
                edited();
            })));
            row.appendChild(field(tr("dialog.maxLength"), numberInput(input.max_length, (value) => {
                setOptional(input, "max_length", value);
                edited();
            })));
            row.appendChild(field(tr("dialog.width"), numberInput(input.width, (value) => {
                setOptional(input, "width", value);
                edited();
            })));
            row.appendChild(checkbox(tr("dialog.labelVisible"), input.label_visible !== false,
                (checked) => {
                    setOptional(input, "label_visible", checked ? null : false);
                    edited();
                }));
            row.appendChild(checkbox(tr("dialog.multiline"), input.multiline != null,
                (checked) => {
                    if (checked) input.multiline = { height: 40, max_lines: 4 };
                    else delete input.multiline;
                    structural();
                }));
            if (input.multiline != null && typeof input.multiline === "object") {
                row.appendChild(field(tr("dialog.maxLines"),
                    numberInput(input.multiline.max_lines, (value) => {
                        setOptional(input.multiline, "max_lines", value);
                        edited();
                    })));
                row.appendChild(field(tr("dialog.inputHeight"),
                    numberInput(input.multiline.height, (value) => {
                        setOptional(input.multiline, "height", value);
                        edited();
                    })));
            }
        } else if (type === "boolean") {
            row.appendChild(checkbox(tr("dialog.initial"), input.initial === true, (checked) => {
                setOptional(input, "initial", checked ? true : null);
                edited();
            }));
            row.appendChild(field(tr("dialog.onTrue"), textInput(input.on_true, (value) => {
                setOptional(input, "on_true", value === "" ? null : value);
                edited();
            })));
            row.appendChild(field(tr("dialog.onFalse"), textInput(input.on_false, (value) => {
                setOptional(input, "on_false", value === "" ? null : value);
                edited();
            })));
        } else if (type === "single_option") {
            row.appendChild(field(tr("dialog.width"), numberInput(input.width, (value) => {
                setOptional(input, "width", value);
                edited();
            })));
            row.appendChild(checkbox(tr("dialog.labelVisible"), input.label_visible !== false,
                (checked) => {
                    setOptional(input, "label_visible", checked ? null : false);
                    edited();
                }));
            const optionsBox = el("div", "dialog-subsection");
            const optionsHead = el("div", "dialog-subhead");
            optionsHead.appendChild(el("strong", null, tr("dialog.options")));
            optionsHead.appendChild(makeButton(tr("dialog.addOption"), () => {
                input.options = Array.isArray(input.options) ? input.options : [];
                input.options.push({ id: "option" + (input.options.length + 1), display: "Option" });
                structural();
            }, "small"));
            optionsBox.appendChild(optionsHead);
            const options = Array.isArray(input.options) ? input.options : [];
            options.forEach((option, optionIndex) => {
                const optionRow = el("div", "dialog-array-row");
                const optionHead = el("div", "dialog-array-head");
                if (typeof option === "string") {
                    optionHead.appendChild(makeButton(tr("dialog.useOptionObject"), () => {
                        options[optionIndex] = { id: option };
                        structural();
                    }, "small"));
                    optionHead.appendChild(removeButton(() => {
                        options.splice(optionIndex, 1);
                        structural();
                    }));
                    optionRow.appendChild(optionHead);
                    optionRow.appendChild(field(tr("dialog.optionId"), textInput(option, (value) => {
                        options[optionIndex] = value;
                        edited();
                    })));
                } else {
                    optionHead.appendChild(checkbox(tr("dialog.initial"), option.initial === true,
                        (checked) => {
                            options.forEach((candidate) => {
                                if (candidate != null && typeof candidate === "object") {
                                    delete candidate.initial;
                                }
                            });
                            if (checked) option.initial = true;
                            edited();
                        }));
                    optionHead.appendChild(removeButton(() => {
                        options.splice(optionIndex, 1);
                        structural();
                    }));
                    optionRow.appendChild(optionHead);
                    optionRow.appendChild(field(tr("dialog.optionId"), textInput(option.id, (value) => {
                        option.id = value;
                        edited();
                    })));
                    optionRow.appendChild(field(tr("dialog.display"),
                        componentControl(option, "display", false, edited)));
                }
                optionsBox.appendChild(optionRow);
            });
            row.appendChild(optionsBox);
        } else if (type === "number_range") {
            row.appendChild(field(tr("dialog.start"), numberInput(input.start, (value) => {
                setOptional(input, "start", value);
                edited();
            })));
            row.appendChild(field(tr("dialog.end"), numberInput(input.end, (value) => {
                setOptional(input, "end", value);
                edited();
            })));
            row.appendChild(field(tr("dialog.step"), numberInput(input.step, (value) => {
                setOptional(input, "step", value);
                edited();
            })));
            row.appendChild(field(tr("dialog.initial"), numberInput(input.initial, (value) => {
                setOptional(input, "initial", value);
                edited();
            })));
            row.appendChild(field(tr("dialog.width"), numberInput(input.width, (value) => {
                setOptional(input, "width", value);
                edited();
            })));
            row.appendChild(field(tr("dialog.labelFormat"),
                textInput(input.label_format, (value) => {
                    setOptional(input, "label_format", value === "" ? null : value);
                    edited();
                })));
        }
        return row;
    }

    function inputDefaultsFor(type, key) {
        switch (type) {
            case "boolean":
                return { type: "minecraft:boolean", key, label: "Flag", initial: false };
            case "single_option":
                return {
                    type: "minecraft:single_option",
                    key,
                    label: "Option",
                    options: [{ id: "a", display: "A", initial: true }]
                };
            case "number_range":
                return { type: "minecraft:number_range", key, label: "Number", start: 0, end: 10 };
            case "text":
            default:
                return { type: "minecraft:text", key, label: "Text" };
        }
    }

    function buttonEditor(button, onRemove) {
        if (button == null || typeof button !== "object" || Array.isArray(button)) {
            button = { label: "" };
        }
        const box = el("div", "dialog-array-row");
        const head = el("div", "dialog-array-head");
        head.appendChild(el("strong", null, tr("dialog.button")));
        if (onRemove) head.appendChild(removeButton(onRemove));
        box.appendChild(head);
        box.appendChild(field(tr("dialog.label"), componentControl(button, "label", true, edited)));
        box.appendChild(field(tr("dialog.tooltip"), componentControl(button, "tooltip", false, edited)));
        box.appendChild(field(tr("dialog.width"), numberInput(button.width, (value) => {
            setOptional(button, "width", value);
            edited();
        })));
        box.appendChild(actionEditor(button));
        return box;
    }

    function actionEditor(container) {
        const box = el("div", "dialog-subsection");
        box.appendChild(field(tr("dialog.actionType"), selectControl(
            container.action == null ? "" : schema.normalizeType(container.action.type),
            Object.keys(ACTION_LABELS).map((value) => ({
                value,
                label: value === "" ? tr("dialog.actionNone") : ACTION_LABELS[value]
            })),
            (value) => {
                const action = defaultAction(value);
                if (action == null) delete container.action;
                else container.action = action;
                structural();
            }
        )));
        const action = container.action;
        if (!action || typeof action !== "object") return box;
        const type = schema.normalizeType(action.type);

        if (type === "open_url") {
            box.appendChild(field(tr("dialog.url"), textInput(action.url, (value) => {
                action.url = value;
                edited();
            })));
        } else if (type === "run_command" || type === "suggest_command") {
            box.appendChild(field(tr("dialog.command"), textInput(action.command, (value) => {
                action.command = value;
                edited();
            })));
        } else if (type === "change_page") {
            box.appendChild(field(tr("dialog.page"), numberInput(action.page, (value) => {
                action.page = value;
                edited();
            })));
        } else if (type === "copy_to_clipboard") {
            box.appendChild(field(tr("dialog.value"), textInput(action.value, (value) => {
                action.value = value;
                edited();
            })));
        } else if (type === "show_dialog") {
            box.appendChild(field(tr("dialog.dialog"), textArea(
                typeof action.dialog === "string" ? action.dialog : JSON.stringify(action.dialog, null, 2),
                (text) => {
                    const trimmed = text.trim();
                    if (trimmed === "") action.dialog = "";
                    else if (trimmed.startsWith("{")) {
                        try {
                            action.dialog = JSON.parse(trimmed);
                        } catch (e) {
                            action.dialog = text;
                        }
                    } else {
                        action.dialog = text;
                    }
                    edited();
                }, 3)));
            if (schema.isDialogDocument(action.dialog)) {
                box.appendChild(makeButton(tr("dialog.editInline"), () => {
                    editInlineDialog(action.dialog);
                }, "small"));
            }
        } else if (type === "custom") {
            box.appendChild(field(tr("dialog.customId"), textInput(action.id, (value) => {
                action.id = value;
                edited();
            })));
            box.appendChild(field(tr("dialog.payload"), textArea(
                action.payload == null ? "" : String(action.payload),
                (value) => {
                    setOptional(action, "payload", value === "" ? null : value);
                    edited();
                }, 2)));
        } else if (type === "dynamic/run_command") {
            box.appendChild(field(tr("dialog.template"), textArea(
                action.template == null ? "" : String(action.template),
                (value) => {
                    action.template = value;
                    edited();
                }, 2)));
        } else if (type === "dynamic/custom") {
            box.appendChild(field(tr("dialog.customId"), textInput(action.id, (value) => {
                action.id = value;
                edited();
            })));
            box.appendChild(field(tr("dialog.additions"), textArea(
                JSON.stringify(action.additions || {}, null, 2),
                (value) => {
                    try {
                        const parsed = JSON.parse(value);
                        if (parsed != null && typeof parsed === "object" && !Array.isArray(parsed)) {
                            action.additions = parsed;
                            edited();
                        }
                    } catch (e) {
                        // Keep the previous additions until the JSON is valid.
                    }
                }, 3)));
        }
        return box;
    }

    function optionalButton(container, key, label) {
        if (container[key] != null) {
            return buttonEditor(container[key], () => {
                delete container[key];
                structural();
            });
        }
        return makeButton(tr("dialog.addButton"), () => {
            container[key] = { label };
            structural();
        }, "small");
    }

    function specificSection() {
        const type = schema.normalizeType(dialog.type);
        if (type === "confirmation") {
            const box = el("fieldset", "dialog-section");
            box.appendChild(el("legend", null, tr("dialog.button")));
            if (dialog.yes == null) {
                box.appendChild(makeButton(tr("dialog.addButton") + " (yes)", () => {
                    dialog.yes = { label: "Yes" };
                    structural();
                }, "small"));
            } else {
                box.appendChild(buttonEditor(dialog.yes, () => {
                    delete dialog.yes;
                    structural();
                }));
            }
            if (dialog.no == null) {
                box.appendChild(makeButton(tr("dialog.addButton") + " (no)", () => {
                    dialog.no = { label: "No" };
                    structural();
                }, "small"));
            } else {
                box.appendChild(buttonEditor(dialog.no, () => {
                    delete dialog.no;
                    structural();
                }));
            }
            return box;
        }
        if (type === "multi_action") {
            const box = el("fieldset", "dialog-section");
            box.appendChild(el("legend", null, tr("dialog.actions")));
            box.appendChild(makeButton(tr("dialog.addAction"), () => {
                dialog.actions = Array.isArray(dialog.actions) ? dialog.actions : [];
                dialog.actions.push({ label: "Action" });
                structural();
            }, "small"));
            const actions = Array.isArray(dialog.actions) ? dialog.actions : [];
            actions.forEach((actionButton, index) => {
                box.appendChild(buttonEditor(actionButton, () => {
                    actions.splice(index, 1);
                    structural();
                }));
            });
            box.appendChild(field(tr("dialog.columns"), numberInput(dialog.columns, (value) => {
                setOptional(dialog, "columns", value);
                edited();
            })));
            box.appendChild(optionalButton(dialog, "exit_action", "Cancel"));
            return box;
        }
        if (type === "server_links") {
            const box = el("fieldset", "dialog-section");
            box.appendChild(el("legend", null, tr("dialog.button")));
            box.appendChild(field(tr("dialog.columns"), numberInput(dialog.columns, (value) => {
                setOptional(dialog, "columns", value);
                edited();
            })));
            box.appendChild(field(tr("dialog.buttonWidth"), numberInput(dialog.button_width, (value) => {
                setOptional(dialog, "button_width", value);
                edited();
            })));
            box.appendChild(optionalButton(dialog, "exit_action", "Back"));
            return box;
        }
        if (type === "dialog_list") {
            const box = el("fieldset", "dialog-section");
            box.appendChild(el("legend", null, tr("dialog.dialogs")));
            const add = el("div", "dialog-subhead");
            add.appendChild(makeButton(tr("dialog.addDialogId"), () => {
                dialogsList().push("namespace:dialog");
                structural();
            }, "small"));
            add.appendChild(makeButton(tr("dialog.addDialogTag"), () => {
                dialogsList().push("#minecraft:pause_screen_additions");
                structural();
            }, "small"));
            add.appendChild(makeButton(tr("dialog.addInline"), () => {
                dialogsList().push(schema.createDialog("notice"));
                structural();
            }, "small"));
            box.appendChild(add);

            const entries = dialogsList();
            entries.forEach((entry, index) => {
                const row = el("div", "dialog-array-row");
                const head = el("div", "dialog-array-head");
                head.appendChild(el("strong", null,
                    typeof entry === "string" ? tr("dialog.dialog") : tr("dialog.inlineDialog")));
                if (typeof entry !== "string" && schema.isDialogDocument(entry)) {
                    head.appendChild(makeButton(tr("dialog.editInline"), () => {
                        editInlineDialog(entry);
                    }, "small"));
                }
                head.appendChild(removeButton(() => {
                    entries.splice(index, 1);
                    structural();
                }));
                row.appendChild(head);
                if (typeof entry === "string") {
                    row.appendChild(field(tr("dialog.dialog"), textInput(entry, (value) => {
                        entries[index] = value;
                        edited();
                    })));
                } else {
                    row.appendChild(field(tr("dialog.inlineDialog"), textArea(
                        JSON.stringify(entry, null, 2),
                        (value) => {
                            try {
                                const parsed = JSON.parse(value);
                                if (parsed != null && typeof parsed === "object" && !Array.isArray(parsed)) {
                                    entries[index] = parsed;
                                    edited();
                                }
                            } catch (e) {
                                // Keep the previous inline dialog until the JSON is valid.
                            }
                        }, 5)));
                }
                box.appendChild(row);
            });
            box.appendChild(field(tr("dialog.columns"), numberInput(dialog.columns, (value) => {
                setOptional(dialog, "columns", value);
                edited();
            })));
            box.appendChild(field(tr("dialog.buttonWidth"), numberInput(dialog.button_width, (value) => {
                setOptional(dialog, "button_width", value);
                edited();
            })));
            box.appendChild(optionalButton(dialog, "exit_action", "Back"));
            return box;
        }
        if (type === "notice") {
            const box = el("fieldset", "dialog-section");
            box.appendChild(el("legend", null, tr("dialog.button")));
            box.appendChild(optionalButton(dialog, "action", "OK"));
            return box;
        }
        return null;
    }

    // ---------- preview ----------

    function renderPreview() {
        const host = $("dialog-preview");
        host.textContent = "";
        const current = simulation.dialog || dialog;
        const mock = el("div", "mock-dialog");
        if (!current || typeof current !== "object") {
            mock.appendChild(el("p", "hint", tr("dialog.empty")));
            host.appendChild(mock);
            return;
        }

        const header = el("div", "mock-header");
        if (simulation.stack.length > 0) {
            header.appendChild(makeButton(tr("dialog.previewBack"), () => {
                simulationApi.navigateBack(simulation);
                renderPreview();
            }, "small"));
        }
        const titleNode = el("strong", "mock-title");
        if (appendComponent(titleNode, current.title) === "") {
            titleNode.textContent = tr("dialog.empty");
        }
        header.appendChild(titleNode);
        mock.appendChild(header);

        if (current.body != null) {
            const body = el("div", "mock-body");
            const elements = Array.isArray(current.body) ? current.body : [current.body];
            let rendered = 0;
            elements.forEach((bodyElement) => {
                if (bodyElement == null || typeof bodyElement !== "object") return;
                rendered += 1;
                if (schema.normalizeType(bodyElement.type) === "item") {
                    const item = el("div", "mock-item");
                    item.style.minWidth = String(bodyElement.width == null ? 16 : bodyElement.width) + "px";
                    item.style.minHeight = String(bodyElement.height == null ? 16 : bodyElement.height) + "px";
                    const itemValue = bodyElement.item;
                    const itemStack = itemValue && typeof itemValue === "object" ? itemValue : null;
                    const decorations = bodyElement.show_decorations !== false &&
                        bodyElement.show_decoration !== false;
                    item.appendChild(el("span", "mock-item-icon", "▣"));
                    item.appendChild(el("span", null, itemStack != null
                        ? `${itemStack.id || "minecraft:air"}${decorations && itemStack.count != null ? " × " + itemStack.count : ""}`
                        : String(itemValue == null ? "minecraft:air" : itemValue)));
                    const description = isCompoundDescription(bodyElement.description)
                        ? bodyElement.description.contents
                        : bodyElement.description;
                    if (description != null) {
                        const descriptionNode = el("span", "mock-item-description");
                        appendComponent(descriptionNode, description);
                        if (isCompoundDescription(bodyElement.description) &&
                            bodyElement.description.width != null) {
                            descriptionNode.style.maxWidth =
                                String(bodyElement.description.width) + "px";
                        }
                        item.appendChild(descriptionNode);
                        if (bodyElement.show_tooltip !== false) {
                            item.title = descriptionNode.textContent;
                        }
                    }
                    body.appendChild(item);
                } else {
                    const message = el("p", "mock-message");
                    if (appendComponent(message, bodyElement.contents) === "") {
                        message.textContent = tr("dialog.empty");
                    }
                    if (bodyElement.width != null) {
                        message.style.maxWidth = String(bodyElement.width) + "px";
                    }
                    body.appendChild(message);
                }
            });
            if (rendered === 0) body.appendChild(el("p", "hint", tr("dialog.previewNoBody")));
            mock.appendChild(body);
        }

        if (Array.isArray(current.inputs) && current.inputs.length > 0) {
            const inputs = el("div", "mock-inputs");
            current.inputs.forEach((input) => {
                if (input == null || typeof input !== "object") return;
                inputs.appendChild(inputPreview(input));
            });
            mock.appendChild(inputs);
        }

        const actionsArea = el("div", "mock-actions");
        const footer = el("div", "mock-footer");
        const type = schema.normalizeType(current.type);
        const columns = Number.isInteger(current.columns) && current.columns > 0
            ? current.columns
            : 2;
        const makeGrid = () => {
            const grid = el("div", "mock-actions-grid");
            grid.style.gridTemplateColumns = `repeat(${columns}, minmax(0, 1fr))`;
            return grid;
        };

        if (type === "notice") {
            if (current.action != null) {
                footer.appendChild(previewButton(current.action, simulation));
            } else {
                footer.appendChild(makeButton(tr("dialog.ok"), () => {
                    simulation.closed = true;
                    renderPreview();
                }));
            }
        } else if (type === "confirmation") {
            if (current.no != null) footer.appendChild(previewButton(current.no, simulation));
            if (current.yes != null) footer.appendChild(previewButton(current.yes, simulation));
        } else if (type === "multi_action") {
            const grid = makeGrid();
            const list = Array.isArray(current.actions) ? current.actions : [];
            list.forEach((actionButton) => {
                if (actionButton != null) grid.appendChild(previewButton(actionButton, simulation));
            });
            if (grid.childNodes.length > 0) actionsArea.appendChild(grid);
            if (current.exit_action != null) {
                footer.appendChild(previewButton(current.exit_action, simulation));
            }
        } else if (type === "server_links") {
            actionsArea.appendChild(el("p", "hint", tr("dialog.previewServerLinks")));
            if (current.exit_action != null) {
                footer.appendChild(previewButton(current.exit_action, simulation));
            }
        } else if (type === "dialog_list") {
            const entries = Array.isArray(current.dialogs)
                ? current.dialogs
                : (current.dialogs == null ? [] : [current.dialogs]);
            const grid = makeGrid();
            entries.forEach((entry) => {
                if (typeof entry === "string") {
                    const label = entry.startsWith("#") ? `# ${entry}` : entry;
                    grid.appendChild(makeButton(label, () => {
                        addUiLog(`${tr("dialog.logMissing")}: ${entry}`);
                        renderLog();
                    }, "mock-button"));
                } else if (entry != null && typeof entry === "object") {
                    const entryButton = makeButton("", () => {
                        simulationApi.navigateTo(simulation, entry);
                        addUiLog(tr("dialog.logNavigate", {
                            title: renderPlainText(entry.external_title || entry.title)
                        }));
                        renderPreview();
                        renderLog();
                    }, "mock-button");
                    const titleComponent = entry.external_title != null
                        ? entry.external_title
                        : entry.title;
                    if (appendComponent(entryButton, titleComponent) === "") {
                        entryButton.textContent = tr("dialog.empty");
                    }
                    const buttonWidth = current.button_width == null ? 150 : current.button_width;
                    entryButton.style.minWidth = String(buttonWidth) + "px";
                    grid.appendChild(entryButton);
                }
            });
            if (grid.childNodes.length > 0) actionsArea.appendChild(grid);
            if (current.exit_action != null) {
                footer.appendChild(previewButton(current.exit_action, simulation));
            }
        }
        if (current.can_close_with_escape !== false) {
            footer.appendChild(makeButton(tr("dialog.previewEscape"), () => {
                const result = simulationApi.pressEscape(simulation, {});
                if (result.kind === "blocked") addUiLog(tr("dialog.logEscapeBlocked"));
                renderPreview();
                renderLog();
            }, "mock-button mock-escape"));
        }
        if (actionsArea.childNodes.length > 0) mock.appendChild(actionsArea);
        if (footer.childNodes.length > 0) mock.appendChild(footer);

        if (simulation.waiting) {
            const overlay = el("div", "mock-overlay");
            overlay.appendChild(el("span", null, tr("dialog.previewWaiting")));
            overlay.appendChild(makeButton(tr("dialog.previewReturn"), () => {
                simulation = simulationApi.createSimulation(dialog);
                dirtyInputs = new Set();
                renderPreview();
                renderLog();
            }));
            mock.appendChild(overlay);
        } else if (simulation.closed) {
            const overlay = el("div", "mock-overlay");
            overlay.appendChild(el("span", null, tr("dialog.previewClosed")));
            overlay.appendChild(makeButton(tr("dialog.previewReopen"), () => {
                simulation = simulationApi.createSimulation(dialog);
                dirtyInputs = new Set();
                renderPreview();
                renderLog();
            }));
            mock.appendChild(overlay);
        }

        host.appendChild(mock);
    }

    function inputPreview(input) {
        const type = schema.normalizeType(input.type);
        const row = el("div", "mock-input");
        const labelNode = el("span", "mock-input-label");
        const labelText = appendComponent(labelNode, input.label);
        if (input.label_visible !== false && labelText) {
            row.appendChild(labelNode);
        }
        const key = input.key;
        if (type === "boolean") {
            const checkboxInput = el("input");
            checkboxInput.type = "checkbox";
            checkboxInput.checked = simulation.values[key] === true;
            checkboxInput.addEventListener("change", () => {
                dirtyInputs.add(key);
                simulationApi.setInput(simulation, key, checkboxInput.checked);
            });
            row.appendChild(checkboxInput);
        } else if (type === "single_option") {
            const select = el("select");
            select.style.flex = "0 0 auto";
            select.style.width = String(input.width == null ? 200 : input.width) + "px";
            const options = Array.isArray(input.options) ? input.options : [];
            options.forEach((option) => {
                const id = typeof option === "string" ? option : option.id;
                const display = typeof option === "string"
                    ? option
                    : (renderPlainText(option.display) || option.id);
                const optionNode = el("option", null, display);
                optionNode.value = id;
                select.appendChild(optionNode);
            });
            select.value = simulation.values[key];
            select.addEventListener("change", () => {
                dirtyInputs.add(key);
                simulationApi.setInput(simulation, key, select.value);
            });
            row.appendChild(select);
        } else if (type === "number_range") {
            const range = el("input");
            range.type = "range";
            const rangeStart = input.start == null ? 0 : Number(input.start);
            const rangeEnd = input.end == null ? 100 : Number(input.end);
            range.min = String(Math.min(rangeStart, rangeEnd));
            range.max = String(Math.max(rangeStart, rangeEnd));
            range.style.flex = "0 0 auto";
            range.style.width = String(input.width == null ? 200 : input.width) + "px";
            range.value = String(simulation.values[key]);
            const display = el("span", "mock-range-value", String(simulation.values[key]));
            range.addEventListener("input", () => {
                const snapped = simulationApi.snapNumberRange(input, Number(range.value));
                range.value = String(snapped);
                dirtyInputs.add(key);
                simulationApi.setInput(simulation, key, snapped);
                display.textContent = String(snapped);
            });
            row.appendChild(range);
            row.appendChild(display);
        } else {
            const multiline = input.multiline != null && typeof input.multiline === "object";
            const text = el(multiline ? "textarea" : "input");
            if (!multiline) text.type = "text";
            text.style.flex = "0 0 auto";
            text.style.width = String(input.width == null ? 200 : input.width) + "px";
            if (multiline) {
                text.rows = input.multiline.max_lines == null ? 4 : input.multiline.max_lines;
                text.style.height = String(input.multiline.height == null ? 40 : input.multiline.height) + "px";
            }
            text.value = simulation.values[key] == null ? "" : String(simulation.values[key]);
            text.maxLength = input.max_length == null ? 32 : input.max_length;
            const updateEmailWarning = () => {
                const warning = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(text.value);
                text.classList.toggle("mock-input-warning", warning);
                text.title = warning ? tr("dialog.emailWarning") : "";
            };
            updateEmailWarning();
            text.addEventListener("input", () => {
                dirtyInputs.add(key);
                simulationApi.setInput(simulation, key, text.value);
                updateEmailWarning();
            });
            row.appendChild(text);
        }
        return row;
    }

    function previewButton(button, state) {
        const node = makeButton("", () => {
            const result = simulationApi.clickButton(state, button, {});
            handleSimulationResult(result);
        }, "mock-button");
        if (appendComponent(node, button.label) === "") {
            node.textContent = tr("dialog.empty");
        }
        if (button.width != null) node.style.minWidth = String(button.width) + "px";
        if (button.tooltip != null) node.title = renderPlainText(button.tooltip);
        return node;
    }

    function addUiLog(text, copyValue) {
        uiLog.push({ text, copyValue: copyValue == null ? null : copyValue });
        if (uiLog.length > 30) uiLog.shift();
    }

    function handleSimulationResult(result) {
        const type = result.kind;
        if (type === "command") {
            addUiLog(
                `${result.suggested ? tr("dialog.logSuggested") : tr("dialog.logCommand")} ${result.command}`,
                result.command
            );
        } else if (type === "clipboard") {
            addUiLog(`${tr("dialog.logClipboard")} ${result.value}`, result.value);
            copyText(result.value);
            toast(tr("common.copied"));
        } else if (type === "url") {
            addUiLog(`${tr("dialog.logUrl")} ${result.url}`);
            const confirmed = window.confirm(tr("dialog.confirmUrl", { url: result.url }));
            if (confirmed && result.url) {
                window.open(result.url, "_blank", "noopener");
                addUiLog(tr("dialog.logUrlOpened"));
            } else {
                addUiLog(tr("dialog.logUrlCancelled"));
            }
        } else if (type === "page") {
            addUiLog(tr("dialog.logPage", { page: result.page }));
        } else if (type === "custom") {
            addUiLog(`${tr("dialog.logCustom")} ${result.id} ${result.payload == null ? "" : JSON.stringify(result.payload)}`);
        } else if (type === "navigate") {
            if (result.loaded) {
                addUiLog(tr("dialog.logNavigate", {
                    title: renderPlainText(result.dialog && result.dialog.title) || result.reference
                }));
            } else {
                addUiLog(tr("dialog.logMissing", { id: result.reference || "" }));
            }
        } else if (type === "unknown") {
            addUiLog(tr("dialog.logUnknown", { type: result.type }));
        } else if (type === "none") {
            addUiLog(tr("dialog.logNoAction"));
        }
        renderPreview();
        renderLog();
    }

    function renderLog() {
        const host = $("dialog-log");
        host.textContent = "";
        if (uiLog.length === 0) return;
        host.appendChild(el("div", "dialog-subhead", tr("dialog.simLog")));
        uiLog.forEach((entry) => {
            const row = el("div", "sim-log-row");
            row.appendChild(el("span", "sim-log-text", entry.text));
            if (entry.copyValue != null) {
                row.appendChild(makeButton(tr("common.copy"), () => copyText(entry.copyValue), "small"));
            }
            host.appendChild(row);
        });
    }

    // ---------- translatable text ----------

    function renderTextList() {
        const host = $("dialog-text-list");
        host.textContent = "";
        const fields = schema.listTranslatableFields(dialog);
        if (fields.length === 0) {
            host.appendChild(el("p", "hint", tr("dialog.noText")));
            return;
        }
        for (const fieldEntry of fields) {
            const row = el("div", "dialog-text-row");
            row.appendChild(el("code", "dialog-text-path", fieldEntry.path));
            row.appendChild(el("span", "dialog-text-value", fieldEntry.text || "∅"));
            host.appendChild(row);
        }
    }

    function copyTextList() {
        const fields = schema.listTranslatableFields(dialog);
        const text = fields.map((fieldEntry) => `${fieldEntry.path}: ${fieldEntry.text}`).join("\n");
        copyText(text);
        toast(tr("dialog.copyTextDone", { count: fields.length }));
    }

    // ---------- JSON ----------

    function showErrors(errors) {
        const lines = errors.slice(0, 8).map((error) =>
            `${error.path || "dialog"}: ${error.message}`);
        status(lines.join("\n"), "error");
    }

    function applyJson() {
        let parsed;
        try {
            parsed = schema.parseDialogJson(editor.getValue());
        } catch (e) {
            status(e.message, "error");
            return;
        }
        if (dialogStack.length > 0) {
            for (const key of Object.keys(dialog)) delete dialog[key];
            Object.assign(dialog, parsed);
            showDialog(dialog, true);
        } else {
            replaceDialog(parsed);
        }
        const result = schema.validateDialog(dialog);
        if (result.ok) status(tr("dialog.loaded"), "ok");
        else showErrors(result.errors);
    }

    function validateCurrent() {
        const result = schema.validateDialog(dialog);
        if (result.ok) status(tr("dialog.valid"), "ok");
        else showErrors(result.errors);
    }

    async function importFile() {
        const input = $("dialog-import");
        const file = input.files && input.files[0];
        input.value = "";
        if (file == null || readFileAsText == null) return;
        try {
            const text = await readFileAsText(file);
            editor.setValue(text);
            applyJson();
            status(tr("dialog.imported", { name: file.name }), "ok");
        } catch (e) {
            status(e.message || String(e), "error");
        }
    }

    function exportFile() {
        const type = schema.normalizeType(dialog.type);
        const name = `${type || "dialog"}.json`;
        downloadTextFile(name, schema.dialogToJson(dialog), "application/json;charset=utf-8");
        status(tr("dialog.exported", { name }), "ok");
    }

    function newDialog() {
        replaceDialog(schema.createDialog($("dialog-type").value));
        status(tr("common.ready"));
    }

    // ---------- wiring ----------

    function wire() {
        $("dialog-type").addEventListener("change", (event) => {
            changeDialogType(event.target.value);
            status(tr("common.ready"));
        });
        $("dialog-new").addEventListener("click", newDialog);
        $("dialog-import").addEventListener("change", importFile);
        $("dialog-export").addEventListener("click", exportFile);
        $("dialog-copy").addEventListener("click", () => {
            copyText(schema.dialogToJson(dialog));
        });
        $("dialog-apply-json").addEventListener("click", applyJson);
        $("dialog-refresh-json").addEventListener("click", syncJson);
        $("dialog-validate").addEventListener("click", validateCurrent);
        $("dialog-text-copy").addEventListener("click", copyTextList);
    }

    function refresh() {
        renderForm();
        renderPreview();
        renderTextList();
        renderLog();
    }

    wire();
    replaceDialog(dialog);

    return {
        refresh,
        getDialog: () => dialog,
        setDialog: replaceDialog
    };
}

module.exports = { createDialogDesigner };
