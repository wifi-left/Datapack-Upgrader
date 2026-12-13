// Safe dialog designer simulation. Pure module: no DOM, no network, and no
// Minecraft commands. Buttons return descriptions of what would happen so the
// browser UI can display commands, copy values, and confirm URL opens.
//
// Inputs feed `$(key)` template substitution:
// - text: raw string
// - boolean: on_true / on_false (defaults "true" / "false")
// - single_option: the selected option id
// - number_range: the current number (whole numbers without a decimal point)

const {
    isPlainObject,
    normalizeType,
    isDialogDocument,
    componentPlainText
} = require("./dialog-schema.js");

function numberRangeAnchor(input) {
    if (typeof input.initial === "number" && Number.isFinite(input.initial)) return input.initial;
    const start = typeof input.start === "number" && Number.isFinite(input.start) ? input.start : 0;
    const end = typeof input.end === "number" && Number.isFinite(input.end) ? input.end : start;
    return (start + end) / 2;
}

function snapNumberRange(input, value) {
    if (!isPlainObject(input)) return Number(value);
    const start = typeof input.start === "number" && Number.isFinite(input.start) ? input.start : 0;
    const end = typeof input.end === "number" && Number.isFinite(input.end) ? input.end : start;
    const low = Math.min(start, end);
    const high = Math.max(start, end);
    let number = Number(value);
    if (!Number.isFinite(number)) number = numberRangeAnchor(input);
    const step = Number(input.step);
    if (Number.isFinite(step) && step > 0) {
        const anchor = numberRangeAnchor(input);
        number = anchor + Math.round((number - anchor) / step) * step;
    }
    return Math.min(high, Math.max(low, number));
}

function initialInputValue(input) {
    if (!isPlainObject(input)) return "";
    switch (normalizeType(input.type)) {
        case "boolean":
            return input.initial === true;
        case "single_option": {
            const options = Array.isArray(input.options) ? input.options : [];
            const selected = options.find((option) =>
                option != null && typeof option === "object" && option.initial === true) ||
                options[0];
            if (selected == null) return "";
            if (typeof selected === "string") return selected;
            return selected.id != null ? String(selected.id) : "";
        }
        case "number_range":
            return numberRangeAnchor(input);
        case "text":
        default:
            return input.initial == null ? "" : String(input.initial);
    }
}

function escapeTextInput(value) {
    return String(value == null ? "" : value)
        .replace(/\\/g, "\\\\")
        .replace(/"/g, '\\"')
        .replace(/\n/g, "\\n")
        .replace(/\r/g, "\\r")
        .replace(/\t/g, "\\t");
}

function inputTemplateValue(input, value) {
    switch (normalizeType(input && input.type)) {
        case "boolean":
            if (value === true) return input.on_true == null ? "true" : String(input.on_true);
            return input.on_false == null ? "false" : String(input.on_false);
        case "single_option":
            return value == null ? "" : String(value);
        case "number_range": {
            const number = Number(value);
            if (!Number.isFinite(number)) return "";
            return Number.isInteger(number) ? String(number) : String(number);
        }
        case "text":
            return escapeTextInput(value);
        default:
            return value == null ? "" : String(value);
    }
}

function inputDefaults(dialog) {
    const values = {};
    if (!isPlainObject(dialog) || !Array.isArray(dialog.inputs)) return values;
    for (const input of dialog.inputs) {
        if (!isPlainObject(input) || typeof input.key !== "string") continue;
        values[input.key] = initialInputValue(input);
    }
    return values;
}

function createSimulation(dialog) {
    return {
        dialog,
        values: inputDefaults(dialog),
        page: 1,
        closed: false,
        waiting: false,
        stack: [],
        log: []
    };
}

function setInput(sim, key, value) {
    if (sim != null && sim.values != null && typeof key === "string") {
        sim.values[key] = value;
    }
    return sim;
}

function inputList(sim) {
    return sim != null && isPlainObject(sim.dialog) && Array.isArray(sim.dialog.inputs)
        ? sim.dialog.inputs
        : [];
}

function findInput(sim, key) {
    return inputList(sim).find((input) => isPlainObject(input) && input.key === key) || null;
}

function templateValues(sim) {
    const values = {};
    for (const input of inputList(sim)) {
        if (!isPlainObject(input) || typeof input.key !== "string") continue;
        values[input.key] = inputTemplateValue(input, sim.values[input.key]);
    }
    return values;
}

function substituteTemplate(template, sim) {
    const values = templateValues(sim);
    return String(template == null ? "" : template).replace(/\$\(([A-Za-z0-9_]+)\)/g,
        (match, key) => Object.prototype.hasOwnProperty.call(values, key) ? values[key] : "");
}

function customPayload(sim, additions) {
    const payload = {};
    if (isPlainObject(additions)) {
        for (const key of Object.keys(additions)) payload[key] = additions[key];
    }
    for (const input of inputList(sim)) {
        if (!isPlainObject(input) || typeof input.key !== "string") continue;
        payload[input.key] = sim.values[input.key];
    }
    return payload;
}

function resolveDialogReference(reference, options) {
    if (isPlainObject(reference) && isDialogDocument(reference)) {
        return { dialog: reference, loaded: true };
    }
    if (typeof reference !== "string") return { dialog: null, loaded: false };
    const lookup = options == null ? null : options.dialogs;
    if (lookup == null) return { dialog: null, loaded: false };
    if (typeof lookup.get === "function") {
        const found = lookup.get(reference);
        return found == null ? { dialog: null, loaded: false } : { dialog: found, loaded: true };
    }
    if (isPlainObject(lookup) && Object.prototype.hasOwnProperty.call(lookup, reference)) {
        return { dialog: lookup[reference], loaded: true };
    }
    return { dialog: null, loaded: false };
}

function simulateAction(sim, action, options = {}) {
    if (!isPlainObject(action)) return { kind: "none" };
    const type = normalizeType(action.type);
    switch (type) {
        case "open_url":
            return {
                kind: "url",
                url: action.url == null ? "" : String(action.url),
                requiresConfirmation: true
            };
        case "run_command":
            return {
                kind: "command",
                command: action.command == null ? "" : String(action.command),
                suggested: false,
                dynamic: false
            };
        case "suggest_command":
            return {
                kind: "command",
                command: action.command == null ? "" : String(action.command),
                suggested: true,
                dynamic: false
            };
        case "dynamic/run_command":
            return {
                kind: "command",
                command: substituteTemplate(action.template, sim),
                suggested: false,
                dynamic: true
            };
        case "copy_to_clipboard":
            return {
                kind: "clipboard",
                value: action.value == null ? "" : String(action.value)
            };
        case "change_page": {
            const page = Number(action.page);
            if (Number.isFinite(page)) sim.page = page;
            return { kind: "page", page };
        }
        case "show_dialog": {
            const resolved = resolveDialogReference(action.dialog, options);
            return {
                kind: "navigate",
                loaded: resolved.loaded,
                dialog: resolved.dialog,
                reference: typeof action.dialog === "string"
                    ? action.dialog
                    : componentPlainText(action.dialog && action.dialog.title)
            };
        }
        case "custom":
            return {
                kind: "custom",
                id: action.id == null ? "" : String(action.id),
                payload: action.payload == null ? null : action.payload
            };
        case "dynamic/custom":
            return {
                kind: "custom",
                id: action.id == null ? "" : String(action.id),
                payload: customPayload(sim, action.additions),
                dynamic: true
            };
        default:
            return { kind: "unknown", type: action.type == null ? "" : String(action.type) };
    }
}

function applyAfterAction(sim, dialog) {
    if (sim == null) return "close";
    const after = isPlainObject(dialog) && dialog.after_action != null
        ? dialog.after_action
        : "close";
    if (after === "none") return after;
    if (after === "wait_for_response") {
        sim.waiting = true;
        return after;
    }
    sim.closed = true;
    return "close";
}

function navigateTo(sim, dialog) {
    if (sim == null || !isPlainObject(dialog)) return false;
    sim.stack.push({ dialog: sim.dialog, values: sim.values, page: sim.page });
    sim.dialog = dialog;
    sim.values = inputDefaults(dialog);
    sim.page = 1;
    sim.closed = false;
    sim.waiting = false;
    return true;
}

function navigateBack(sim) {
    if (sim == null || !Array.isArray(sim.stack) || sim.stack.length === 0) return false;
    const previous = sim.stack.pop();
    sim.dialog = previous.dialog;
    sim.values = previous.values;
    sim.page = previous.page;
    sim.closed = false;
    sim.waiting = false;
    return true;
}

function clickButton(sim, button, options = {}) {
    const action = isPlainObject(button) ? button.action : null;
    const result = simulateAction(sim, action, options);
    let after = null;

    if (result.kind === "navigate" && result.loaded && result.dialog != null) {
        navigateTo(sim, result.dialog);
    } else if (result.kind !== "navigate") {
        after = applyAfterAction(sim, sim.dialog);
    }

    if (isPlainObject(sim) && Array.isArray(sim.log)) {
        sim.log.push({
            label: isPlainObject(button) ? componentPlainText(button.label) : "",
            result,
            after
        });
    }
    return result;
}

function pressEscape(sim, options = {}) {
    if (sim == null || !isPlainObject(sim.dialog)) return { kind: "none" };
    if (sim.dialog.can_close_with_escape === false) {
        return { kind: "blocked", reason: "escape" };
    }
    if (sim.dialog.exit_action != null) {
        return clickButton(sim, sim.dialog.exit_action, options);
    }
    // Confirmation dialogs use the `no` button as their Escape action.
    if (normalizeType(sim.dialog.type) === "confirmation" && sim.dialog.no != null) {
        return clickButton(sim, sim.dialog.no, options);
    }
    sim.closed = true;
    return { kind: "close" };
}

function resetSimulation(sim) {
    if (sim == null) return sim;
    sim.values = inputDefaults(sim.dialog);
    sim.page = 1;
    sim.closed = false;
    sim.waiting = false;
    sim.stack = [];
    sim.log = [];
    return sim;
}

module.exports = {
    escapeTextInput,
    numberRangeAnchor,
    snapNumberRange,
    initialInputValue,
    inputTemplateValue,
    inputDefaults,
    createSimulation,
    setInput,
    findInput,
    inputList,
    templateValues,
    substituteTemplate,
    simulateAction,
    applyAfterAction,
    navigateTo,
    navigateBack,
    clickButton,
    pressEscape,
    resetSimulation
};
