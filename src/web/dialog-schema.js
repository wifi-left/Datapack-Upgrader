// Dialog JSON schema helpers for the Tools dialog designer.
//
// The schema follows the 1.21.6+ dialog format (unchanged through 26.3/26.4):
// five dialog types, two body element types, four input types, and static plus
// dynamic click actions. Pure module shared by the browser UI and Node tests.

const DIALOG_TYPES = ["notice", "confirmation", "multi_action", "server_links", "dialog_list"];
const BODY_TYPES = ["plain_message", "item"];
const INPUT_TYPES = ["text", "boolean", "single_option", "number_range"];
const ACTION_TYPES = [
    "open_url",
    "run_command",
    "suggest_command",
    "change_page",
    "copy_to_clipboard",
    "show_dialog",
    "custom",
    "dynamic/run_command",
    "dynamic/custom"
];
const AFTER_ACTIONS = ["close", "none", "wait_for_response"];

const DIALOG_TYPE_SET = new Set(DIALOG_TYPES);
const BODY_TYPE_SET = new Set(BODY_TYPES);
const INPUT_TYPE_SET = new Set(INPUT_TYPES);
const ACTION_TYPE_SET = new Set(ACTION_TYPES);
const AFTER_ACTION_SET = new Set(AFTER_ACTIONS);

function isPlainObject(value) {
    return value != null && typeof value === "object" && !Array.isArray(value);
}

function stripNamespace(value) {
    const text = String(value == null ? "" : value);
    return text.startsWith("minecraft:") ? text.slice("minecraft:".length) : text;
}

function normalizeType(value) {
    return stripNamespace(value);
}

function isComponent(value) {
    if (typeof value === "string") return true;
    if (Array.isArray(value)) return value.every((item) => isComponent(item));
    return isPlainObject(value);
}

function isDialogDocument(value) {
    if (!isPlainObject(value)) return false;
    if (typeof value.type !== "string" || !DIALOG_TYPE_SET.has(normalizeType(value.type))) {
        return false;
    }
    return ["title", "body", "inputs", "actions", "yes", "no", "action", "exit_action", "dialogs"]
        .some((key) => Object.prototype.hasOwnProperty.call(value, key));
}

function isActionObject(value) {
    return isPlainObject(value) && typeof value.type === "string" &&
        ACTION_TYPE_SET.has(normalizeType(value.type));
}

function plainMessageBody(contents, width) {
    const body = { type: "minecraft:plain_message", contents };
    if (width != null) body.width = width;
    return body;
}

function button(label, action) {
    const value = { label };
    if (action != null) value.action = action;
    return value;
}

function createDialog(type) {
    const id = normalizeType(type || "notice");
    switch (id) {
        case "confirmation":
            return {
                type: "minecraft:confirmation",
                title: "Confirm",
                body: [plainMessageBody("Are you sure?")],
                yes: button("Yes"),
                no: button("No")
            };
        case "multi_action":
            return {
                type: "minecraft:multi_action",
                title: "Actions",
                body: [plainMessageBody("Choose an action.")],
                actions: [
                    button("Run", { type: "run_command", command: "say hello" }),
                    button("Close")
                ],
                columns: 2,
                exit_action: button("Cancel")
            };
        case "server_links":
            return {
                type: "minecraft:server_links",
                title: "Server links",
                columns: 2,
                button_width: 150,
                exit_action: button("Back")
            };
        case "dialog_list":
            return {
                type: "minecraft:dialog_list",
                title: "Dialogs",
                dialogs: [],
                columns: 2,
                button_width: 150,
                exit_action: button("Back")
            };
        case "notice":
        default:
            return {
                type: "minecraft:notice",
                title: "Notice",
                body: [plainMessageBody("Hello!")],
                action: button("OK")
            };
    }
}

function pushError(errors, path, message) {
    errors.push({ path, message });
}

function validateRange(errors, path, value, min, max) {
    if (value == null) return;
    if (!Number.isInteger(value) || value < min || value > max) {
        pushError(errors, path, `must be an integer between ${min} and ${max}`);
    }
}

function validateComponent(errors, path, value, required) {
    if (value == null) {
        if (required) pushError(errors, path, "is required");
        return;
    }
    if (!isComponent(value)) {
        pushError(errors, path, "must be a text component (string, list, or object)");
    }
}

function validateBoolean(errors, path, value) {
    if (value == null) return;
    if (typeof value !== "boolean") pushError(errors, path, "must be a boolean");
}

function validateString(errors, path, value, required) {
    if (value == null) {
        if (required) pushError(errors, path, "is required");
        return;
    }
    if (typeof value !== "string") pushError(errors, path, "must be a string");
}

function validateNumber(errors, path, value, required, options = {}) {
    if (value == null) {
        if (required) pushError(errors, path, "is required");
        return;
    }
    if (typeof value !== "number" || !Number.isFinite(value)) {
        pushError(errors, path, "must be a finite number");
        return;
    }
    if (options.positive && value <= 0) pushError(errors, path, "must be positive");
}

function utf8Length(text) {
    if (typeof TextEncoder === "function") return new TextEncoder().encode(text).length;
    return String(text).length;
}

function jsonDepth(value) {
    if (Array.isArray(value)) {
        let depth = 1;
        for (const item of value) depth = Math.max(depth, 1 + jsonDepth(item));
        return depth;
    }
    if (isPlainObject(value)) {
        let depth = 1;
        for (const key of Object.keys(value)) depth = Math.max(depth, 1 + jsonDepth(value[key]));
        return depth;
    }
    return 0;
}

function validateAction(errors, path, action) {
    if (!isPlainObject(action)) {
        pushError(errors, path, "must be an action object");
        return;
    }
    const type = normalizeType(action.type);
    if (!ACTION_TYPE_SET.has(type)) {
        pushError(errors, `${path}.type`, `unknown action type '${action.type}'`);
        return;
    }
    switch (type) {
        case "open_url":
            validateString(errors, `${path}.url`, action.url, true);
            if (typeof action.url === "string" && action.url !== "" &&
                !/^https?:\/\//i.test(action.url.trim())) {
                pushError(errors, `${path}.url`, "must be an http or https URL");
            }
            break;
        case "run_command":
        case "suggest_command":
            validateString(errors, `${path}.command`, action.command, true);
            break;
        case "change_page":
            if (!Number.isInteger(action.page)) {
                pushError(errors, `${path}.page`, "must be an integer");
            }
            break;
        case "copy_to_clipboard":
            validateString(errors, `${path}.value`, action.value, true);
            break;
        case "show_dialog":
            if (typeof action.dialog === "string") {
                if (!action.dialog.trim()) pushError(errors, `${path}.dialog`, "must not be empty");
            } else if (isPlainObject(action.dialog)) {
                if (!isDialogDocument(action.dialog)) {
                    pushError(errors, `${path}.dialog`, "must be a dialog id or an inline dialog object");
                } else {
                    validateDialogInto(errors, `${path}.dialog`, action.dialog);
                }
            } else {
                pushError(errors, `${path}.dialog`, "must be a dialog id or an inline dialog object");
            }
            break;
        case "custom":
            validateString(errors, `${path}.id`, action.id, true);
            validateString(errors, `${path}.payload`, action.payload, true);
            if (typeof action.payload === "string" && utf8Length(action.payload) > 32768) {
                pushError(errors, `${path}.payload`, "must be at most 32768 bytes when serialized");
            }
            break;
        case "dynamic/run_command":
            validateString(errors, `${path}.template`, action.template, true);
            if (typeof action.template === "string") {
                const template = action.template.trim();
                if (/^[/$]/.test(template)) {
                    pushError(errors, `${path}.template`, "must not start with / or $");
                }
                const macros = [];
                const macroPattern = /\$\(([^)]*)\)/g;
                let match;
                while ((match = macroPattern.exec(template)) != null) macros.push(match[1]);
                if (macros.length === 0) {
                    pushError(errors, `${path}.template`, "must contain at least one $(key) parameter");
                } else {
                    for (const name of macros) {
                        if (!/^[A-Za-z0-9_]+$/.test(name)) {
                            pushError(errors, `${path}.template`, `invalid template parameter '${name}'`);
                            break;
                        }
                    }
                }
            }
            break;
        case "dynamic/custom":
            validateString(errors, `${path}.id`, action.id, true);
            if (action.additions != null && !isPlainObject(action.additions)) {
                pushError(errors, `${path}.additions`, "must be an object");
            } else if (isPlainObject(action.additions)) {
                if (jsonDepth(action.additions) > 16) {
                    pushError(errors, `${path}.additions`, "must not nest more than 16 levels");
                }
                if (utf8Length(JSON.stringify(action.additions)) > 32768) {
                    pushError(errors, `${path}.additions`, "must be at most 32768 bytes when serialized");
                }
            }
            break;
        default:
            break;
    }
}

function validateButton(errors, path, value, required) {
    if (value == null) {
        if (required) pushError(errors, path, "is required");
        return;
    }
    if (!isPlainObject(value)) {
        pushError(errors, path, "must be a button object");
        return;
    }
    validateComponent(errors, `${path}.label`, value.label, true);
    validateComponent(errors, `${path}.tooltip`, value.tooltip, false);
    validateRange(errors, `${path}.width`, value.width, 1, 1024);
    if (value.action != null) validateAction(errors, `${path}.action`, value.action);
}

function validateBody(errors, path, body) {
    if (body == null) return;
    if (Array.isArray(body)) {
        body.forEach((element, index) => validateBodyElement(errors, `${path}[${index}]`, element));
        return;
    }
    validateBodyElement(errors, path, body);
}

function validateBodyElement(errors, path, element) {
    if (!isPlainObject(element)) {
        pushError(errors, path, "must be a body element object");
        return;
    }
    const type = normalizeType(element.type);
    if (!BODY_TYPE_SET.has(type)) {
        pushError(errors, `${path}.type`, "must be minecraft:plain_message or minecraft:item");
        return;
    }
    if (type === "plain_message") {
        validateComponent(errors, `${path}.contents`, element.contents, true);
        validateRange(errors, `${path}.width`, element.width, 1, 1024);
        return;
    }
    if (typeof element.item === "string") {
        if (!element.item.trim()) pushError(errors, `${path}.item`, "must not be empty");
    } else if (!isPlainObject(element.item)) {
        pushError(errors, `${path}.item`, "is required");
    } else {
        validateString(errors, `${path}.item.id`, element.item.id, true);
        if (element.item.count != null && !Number.isInteger(element.item.count)) {
            pushError(errors, `${path}.item.count`, "must be an integer");
        }
        if (element.item.components != null && !isPlainObject(element.item.components)) {
            pushError(errors, `${path}.item.components`, "must be an object");
        }
    }
    if (element.description != null) {
        if (isPlainObject(element.description) &&
            Object.prototype.hasOwnProperty.call(element.description, "contents")) {
            validateComponent(errors, `${path}.description.contents`, element.description.contents, true);
            validateRange(errors, `${path}.description.width`, element.description.width, 1, 1024);
        } else {
            validateComponent(errors, `${path}.description`, element.description, false);
        }
    }
    validateBoolean(errors, `${path}.show_decorations`, element.show_decorations);
    validateBoolean(errors, `${path}.show_decoration`, element.show_decoration);
    validateBoolean(errors, `${path}.show_tooltip`, element.show_tooltip);
    validateRange(errors, `${path}.width`, element.width, 1, 256);
    validateRange(errors, `${path}.height`, element.height, 1, 256);
}

function validateInput(errors, path, input) {
    if (!isPlainObject(input)) {
        pushError(errors, path, "must be an input object");
        return;
    }
    const type = normalizeType(input.type);
    if (!INPUT_TYPE_SET.has(type)) {
        pushError(errors, `${path}.type`, `unknown input type '${input.type}'`);
        return;
    }
    if (typeof input.key !== "string" || !/^[A-Za-z0-9_]+$/.test(input.key)) {
        pushError(errors, `${path}.key`, "must contain only letters, digits, and _");
    }
    validateComponent(errors, `${path}.label`, input.label, true);

    switch (type) {
        case "text":
            validateRange(errors, `${path}.width`, input.width, 1, 1024);
            validateBoolean(errors, `${path}.label_visible`, input.label_visible);
            validateString(errors, `${path}.initial`, input.initial, false);
            if (input.max_length != null && (!Number.isInteger(input.max_length) || input.max_length < 1)) {
                pushError(errors, `${path}.max_length`, "must be a positive integer");
            }
            if (input.multiline != null) {
                if (!isPlainObject(input.multiline)) {
                    pushError(errors, `${path}.multiline`, "must be an object");
                } else {
                    if (input.multiline.max_lines != null &&
                        (!Number.isInteger(input.multiline.max_lines) || input.multiline.max_lines < 1)) {
                        pushError(errors, `${path}.multiline.max_lines`, "must be a positive integer");
                    }
                    validateRange(errors, `${path}.multiline.height`, input.multiline.height, 1, 512);
                }
            }
            break;
        case "boolean":
            validateBoolean(errors, `${path}.initial`, input.initial);
            validateString(errors, `${path}.on_true`, input.on_true, false);
            validateString(errors, `${path}.on_false`, input.on_false, false);
            break;
        case "single_option": {
            validateBoolean(errors, `${path}.label_visible`, input.label_visible);
            validateRange(errors, `${path}.width`, input.width, 1, 1024);
            if (!Array.isArray(input.options) || input.options.length === 0) {
                pushError(errors, `${path}.options`, "must be a non-empty list");
                break;
            }
            let initialCount = 0;
            input.options.forEach((option, index) => {
                const optionPath = `${path}.options[${index}]`;
                if (typeof option === "string") {
                    if (!option.trim()) pushError(errors, optionPath, "must not be empty");
                    return;
                }
                if (!isPlainObject(option)) {
                    pushError(errors, optionPath, "must be an option object or id string");
                    return;
                }
                validateString(errors, `${optionPath}.id`, option.id, true);
                validateComponent(errors, `${optionPath}.display`, option.display, false);
                validateBoolean(errors, `${optionPath}.initial`, option.initial);
                if (option.initial === true) initialCount += 1;
            });
            if (initialCount > 1) {
                pushError(errors, `${path}.options`, "only one option may have initial: true");
            }
            break;
        }
        case "number_range":
            validateString(errors, `${path}.label_format`, input.label_format, false);
            validateRange(errors, `${path}.width`, input.width, 1, 1024);
            validateNumber(errors, `${path}.start`, input.start, true);
            validateNumber(errors, `${path}.end`, input.end, true);
            validateNumber(errors, `${path}.step`, input.step, false, { positive: true });
            validateNumber(errors, `${path}.initial`, input.initial, false);
            if (typeof input.start === "number" && typeof input.end === "number" &&
                Number.isFinite(input.start) && Number.isFinite(input.end) &&
                typeof input.initial === "number") {
                const low = Math.min(input.start, input.end);
                const high = Math.max(input.start, input.end);
                if (input.initial < low || input.initial > high) {
                    pushError(errors, `${path}.initial`, "must be within start and end");
                }
            }
            break;
        default:
            break;
    }
}

function validateDialogInto(errors, path, dialog) {
    if (!isPlainObject(dialog)) {
        pushError(errors, path, "must be a dialog object");
        return;
    }
    const type = normalizeType(dialog.type);
    if (!DIALOG_TYPE_SET.has(type)) {
        pushError(errors, `${path}.type`, `unknown dialog type '${dialog.type}'`);
        return;
    }
    validateComponent(errors, `${path}.title`, dialog.title, true);
    validateComponent(errors, `${path}.external_title`, dialog.external_title, false);
    validateBody(errors, `${path}.body`, dialog.body);
    if (dialog.inputs != null) {
        if (!Array.isArray(dialog.inputs)) {
            pushError(errors, `${path}.inputs`, "must be a list");
        } else {
            dialog.inputs.forEach((input, index) => validateInput(errors, `${path}.inputs[${index}]`, input));
        }
    }
    validateBoolean(errors, `${path}.can_close_with_escape`, dialog.can_close_with_escape);
    validateBoolean(errors, `${path}.pause`, dialog.pause);
    if (dialog.after_action != null && !AFTER_ACTION_SET.has(dialog.after_action)) {
        pushError(errors, `${path}.after_action`, "must be close, none, or wait_for_response");
    }
    if (dialog.after_action === "none" && dialog.pause !== false) {
        pushError(errors, `${path}.after_action`, "none requires pause: false");
    }

    switch (type) {
        case "notice":
            validateButton(errors, `${path}.action`, dialog.action, false);
            break;
        case "confirmation":
            validateButton(errors, `${path}.yes`, dialog.yes, true);
            validateButton(errors, `${path}.no`, dialog.no, true);
            break;
        case "multi_action":
            if (!Array.isArray(dialog.actions) || dialog.actions.length === 0) {
                pushError(errors, `${path}.actions`, "must be a non-empty list of buttons");
            } else {
                dialog.actions.forEach((action, index) =>
                    validateButton(errors, `${path}.actions[${index}]`, action, true));
            }
            if (dialog.columns != null && (!Number.isInteger(dialog.columns) || dialog.columns < 1)) {
                pushError(errors, `${path}.columns`, "must be a positive integer");
            }
            validateButton(errors, `${path}.exit_action`, dialog.exit_action, false);
            break;
        case "server_links":
            if (dialog.columns != null && (!Number.isInteger(dialog.columns) || dialog.columns < 1)) {
                pushError(errors, `${path}.columns`, "must be a positive integer");
            }
            if (dialog.button_width != null &&
                (!Number.isInteger(dialog.button_width) || dialog.button_width < 1)) {
                pushError(errors, `${path}.button_width`, "must be a positive integer");
            }
            validateButton(errors, `${path}.exit_action`, dialog.exit_action, false);
            break;
        case "dialog_list": {
            if (dialog.columns != null && (!Number.isInteger(dialog.columns) || dialog.columns < 1)) {
                pushError(errors, `${path}.columns`, "must be a positive integer");
            }
            validateRange(errors, `${path}.button_width`, dialog.button_width, 1, 1024);
            validateButton(errors, `${path}.exit_action`, dialog.exit_action, false);
            const dialogs = dialog.dialogs;
            if (dialogs == null) {
                pushError(errors, `${path}.dialogs`, "is required");
            } else if (Array.isArray(dialogs)) {
                dialogs.forEach((entry, index) =>
                    validateDialogReference(errors, `${path}.dialogs[${index}]`, entry));
            } else {
                validateDialogReference(errors, `${path}.dialogs`, dialogs);
            }
            break;
        }
        default:
            break;
    }
}

function validateDialogReference(errors, path, value) {
    if (typeof value === "string") {
        if (!value.trim()) pushError(errors, path, "must not be empty");
        return;
    }
    if (isPlainObject(value)) {
        if (!isDialogDocument(value)) {
            pushError(errors, path, "must be a dialog id or an inline dialog object");
            return;
        }
        validateDialogInto(errors, path, value);
        return;
    }
    pushError(errors, path, "must be a dialog id or an inline dialog object");
}

function validateDialog(dialog) {
    const errors = [];
    validateDialogInto(errors, "", dialog);
    return {
        ok: errors.length === 0,
        errors: errors.map((error) => ({
            ...error,
            path: error.path.replace(/^\./, "")
        }))
    };
}

function parseDialogJson(text) {
    let parsed;
    try {
        parsed = JSON.parse(String(text == null ? "" : text));
    } catch (e) {
        throw new Error(`Invalid dialog JSON: ${e.message}`);
    }
    if (!isPlainObject(parsed)) {
        throw new Error("Dialog JSON must be an object");
    }
    return parsed;
}

function dialogToJson(dialog) {
    return JSON.stringify(dialog, null, 4);
}

function componentPlainText(component) {
    if (component == null) return "";
    if (typeof component === "string") return component;
    if (typeof component === "number" || typeof component === "boolean") return String(component);
    if (Array.isArray(component)) return component.map(componentPlainText).join("");
    if (!isPlainObject(component)) return "";
    let text = "";
    if (component.text != null) {
        text += String(component.text);
    } else if (component.translate != null) {
        text += String(component.translate);
        if (Array.isArray(component.with)) {
            text += `(${component.with.map(componentPlainText).join(", ")})`;
        }
    } else if (component.keybind != null) {
        text += String(component.keybind);
    } else if (component.selector != null) {
        text += String(component.selector);
    } else if (component.score != null) {
        text += `score(${isPlainObject(component.score) ? component.score.name || "" : ""})`;
    } else if (component.nbt != null) {
        text += String(component.nbt);
    } else if (component.fallback != null) {
        text += String(component.fallback);
    }
    if (Array.isArray(component.extra)) {
        text += component.extra.map(componentPlainText).join("");
    }
    return text;
}

function listTranslatableFields(dialog) {
    const fields = [];
    const add = (path, component) => {
        if (component == null) return;
        fields.push({ path, component, text: componentPlainText(component) });
    };
    const join = (prefix, suffix) => (prefix === "" ? suffix : `${prefix}.${suffix}`);

    const visitButton = (path, value) => {
        if (!isPlainObject(value)) return;
        add(join(path, "label"), value.label);
        add(join(path, "tooltip"), value.tooltip);
        if (isPlainObject(value.action) && normalizeType(value.action.type) === "show_dialog" &&
            isPlainObject(value.action.dialog) && isDialogDocument(value.action.dialog)) {
            visit(value.action.dialog, join(join(path, "action"), "dialog"));
        }
    };

    const visitBody = (path, body) => {
        if (body == null) return;
        if (Array.isArray(body)) {
            body.forEach((element, index) => visitBody(`${path}[${index}]`, element));
            return;
        }
        if (!isPlainObject(body)) return;
        const type = normalizeType(body.type);
        if (type === "plain_message") {
            add(join(path, "contents"), body.contents);
        } else if (type === "item") {
            if (isPlainObject(body.description) &&
                Object.prototype.hasOwnProperty.call(body.description, "contents")) {
                add(join(join(path, "description"), "contents"), body.description.contents);
            } else {
                add(join(path, "description"), body.description);
            }
        }
    };

    const visit = (value, path) => {
        if (!isPlainObject(value)) return;
        add(join(path, "title"), value.title);
        add(join(path, "external_title"), value.external_title);
        visitBody(join(path, "body"), value.body);
        if (Array.isArray(value.inputs)) {
            value.inputs.forEach((input, index) => {
                if (!isPlainObject(input)) return;
                const inputPath = join(path, `inputs[${index}]`);
                add(join(inputPath, "label"), input.label);
                if (Array.isArray(input.options)) {
                    input.options.forEach((option, optionIndex) => {
                        if (!isPlainObject(option)) return;
                        add(
                            join(join(inputPath, `options[${optionIndex}]`), "display"),
                            option.display
                        );
                    });
                }
            });
        }
        visitButton(join(path, "action"), value.action);
        visitButton(join(path, "yes"), value.yes);
        visitButton(join(path, "no"), value.no);
        visitButton(join(path, "exit_action"), value.exit_action);
        if (Array.isArray(value.actions)) {
            value.actions.forEach((action, index) =>
                visitButton(join(path, `actions[${index}]`), action));
        }
        if (value.dialogs != null) {
            const entries = Array.isArray(value.dialogs) ? value.dialogs : [value.dialogs];
            entries.forEach((entry, index) => {
                if (isPlainObject(entry) && isDialogDocument(entry)) {
                    const suffix = Array.isArray(value.dialogs)
                        ? join(path, `dialogs[${index}]`)
                        : join(path, "dialogs");
                    visit(entry, suffix);
                }
            });
        }
    };

    visit(dialog, "");
    return fields;
}

module.exports = {
    DIALOG_TYPES,
    BODY_TYPES,
    INPUT_TYPES,
    ACTION_TYPES,
    AFTER_ACTIONS,
    isPlainObject,
    stripNamespace,
    normalizeType,
    isComponent,
    isDialogDocument,
    isActionObject,
    createDialog,
    validateDialog,
    parseDialogJson,
    dialogToJson,
    componentPlainText,
    listTranslatableFields
};
