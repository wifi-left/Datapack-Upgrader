// Text-component rendering helpers for the dialog designer preview.
//
// This module is pure: it turns a text component (string, list, or object)
// into styled text segments. The browser layer applies the styles to DOM
// nodes; tests can assert on the segments directly.

const COLOR_NAMES = {
    black: "#000000",
    dark_blue: "#0000aa",
    dark_green: "#00aa00",
    dark_aqua: "#00aaaa",
    dark_red: "#aa0000",
    dark_purple: "#aa00aa",
    gold: "#ffaa00",
    gray: "#aaaaaa",
    dark_gray: "#555555",
    blue: "#5555ff",
    green: "#55ff55",
    aqua: "#55ffff",
    red: "#ff5555",
    light_purple: "#ff55ff",
    yellow: "#ffff55",
    white: "#ffffff"
};

const LEGACY_COLORS = {
    "0": "black",
    "1": "dark_blue",
    "2": "dark_green",
    "3": "dark_aqua",
    "4": "dark_red",
    "5": "dark_purple",
    "6": "gold",
    "7": "gray",
    "8": "dark_gray",
    "9": "blue",
    a: "green",
    b: "aqua",
    c: "red",
    d: "light_purple",
    e: "yellow",
    f: "white"
};

const LEGACY_STYLES = {
    k: "obfuscated",
    l: "bold",
    m: "strikethrough",
    n: "underlined",
    o: "italic"
};

function isPlainObject(value) {
    return value != null && typeof value === "object" && !Array.isArray(value);
}

function resolveColor(value) {
    if (typeof value !== "string") return null;
    const key = value.toLowerCase();
    if (COLOR_NAMES[key] != null) return COLOR_NAMES[key];
    if (/^#[0-9a-f]{6}$/i.test(value)) return value.toLowerCase();
    if (/^#[0-9a-f]{3}$/i.test(value)) {
        return `#${value[1]}${value[1]}${value[2]}${value[2]}${value[3]}${value[3]}`.toLowerCase();
    }
    return null;
}

function mergeStyle(inherited, component) {
    const style = { ...inherited };
    for (const key of ["bold", "italic", "underlined", "strikethrough", "obfuscated"]) {
        if (typeof component[key] === "boolean") style[key] = component[key];
    }
    const color = resolveColor(component.color);
    if (color != null) style.color = color;
    return style;
}

function hoverText(component) {
    if (!isPlainObject(component)) return null;
    const event = component.hover_event != null ? component.hover_event : component.hoverEvent;
    if (!isPlainObject(event)) return null;
    const action = event.action;
    if (action === "show_text") {
        return componentPlainText(event.value != null ? event.value : event.contents);
    }
    if (action === "show_item") {
        const contents = isPlainObject(event.contents)
            ? event.contents
            : (isPlainObject(event.value) ? event.value : event);
        return contents.id == null ? null : String(contents.id);
    }
    if (action === "show_entity") {
        const contents = isPlainObject(event.contents)
            ? event.contents
            : (isPlainObject(event.value) ? event.value : event);
        if (contents.name != null) return componentPlainText(contents.name);
        return contents.id == null ? null : String(contents.id);
    }
    return null;
}

function clickAction(component) {
    if (!isPlainObject(component)) return null;
    const event = component.click_event != null ? component.click_event : component.clickEvent;
    if (!isPlainObject(event) || typeof event.action !== "string") return null;
    const type = event.action;
    const action = { type };
    switch (type) {
        case "run_command":
        case "suggest_command":
            action.command = event.command != null ? event.command : event.value;
            break;
        case "open_url":
            action.url = event.url != null ? event.url : event.value;
            break;
        case "change_page":
            action.page = event.page != null ? event.page : event.value;
            break;
        case "show_dialog":
            action.dialog = event.dialog != null ? event.dialog : event.value;
            break;
        case "copy_to_clipboard":
            action.value = event.value;
            break;
        case "custom":
            if (event.id != null) action.id = event.id;
            if (event.payload != null) action.payload = event.payload;
            break;
        case "dynamic/run_command":
            if (event.template != null) action.template = event.template;
            break;
        case "dynamic/custom":
            if (event.id != null) action.id = event.id;
            if (event.additions != null) action.additions = event.additions;
            break;
        default:
            return null;
    }
    return action;
}

function legacySegments(text, style) {
    const segments = [];
    let current = { ...style };
    let buffer = "";
    const flush = () => {
        if (buffer !== "") {
            segments.push({ text: buffer, style: { ...current } });
            buffer = "";
        }
    };
    for (let index = 0; index < text.length; index += 1) {
        const character = text[index];
        if (character === "\u00a7" && index + 1 < text.length) {
            const code = text[index + 1].toLowerCase();
            if (LEGACY_COLORS[code] != null) {
                flush();
                current = { ...current, color: COLOR_NAMES[LEGACY_COLORS[code]] };
                for (const key of ["bold", "italic", "underlined", "strikethrough", "obfuscated"]) {
                    delete current[key];
                }
                index += 1;
                continue;
            }
            if (LEGACY_STYLES[code] != null) {
                flush();
                current[LEGACY_STYLES[code]] = true;
                index += 1;
                continue;
            }
            if (code === "r") {
                flush();
                current = {};
                index += 1;
                continue;
            }
        }
        buffer += character;
    }
    flush();
    return segments;
}

function ownText(component) {
    if (component.text != null) return String(component.text);
    if (component.translate != null) {
        return component.fallback != null ? String(component.fallback) : String(component.translate);
    }
    if (component.keybind != null) return String(component.keybind);
    if (component.selector != null) return String(component.selector);
    if (component.score != null) {
        if (isPlainObject(component.score) && component.score.value != null) {
            return String(component.score.value);
        }
        return `score(${isPlainObject(component.score) ? component.score.name || "" : ""})`;
    }
    if (component.nbt != null) return String(component.nbt);
    if (component.fallback != null) return String(component.fallback);
    return "";
}

function appendComponent(component, style, segments) {
    if (component == null) return;
    if (typeof component === "string") {
        segments.push(...legacySegments(component, style));
        return;
    }
    if (Array.isArray(component)) {
        for (const item of component) appendComponent(item, style, segments);
        return;
    }
    if (!isPlainObject(component)) return;

    const ownStyle = mergeStyle(style, component);
    const text = ownText(component);
    if (text !== "") {
        const title = hoverText(component);
        const click = clickAction(component);
        for (const segment of legacySegments(text, ownStyle)) {
            if (title != null) segment.title = title;
            if (click != null) segment.click = click;
            segments.push(segment);
        }
    }
    if (Array.isArray(component.extra)) {
        for (const child of component.extra) appendComponent(child, ownStyle, segments);
    }
    if (component.translate != null && component.fallback == null && Array.isArray(component.with)) {
        const args = component.with.map((item) => componentPlainText(item)).join(", ");
        if (args !== "") {
            segments.push({ text: `(${args})`, style: ownStyle });
        }
    }
}

function componentSegments(component, inherited) {
    const segments = [];
    appendComponent(component, inherited || {}, segments);
    return segments;
}

function componentPlainText(component) {
    return componentSegments(component).map((segment) => segment.text).join("");
}

module.exports = {
    COLOR_NAMES,
    resolveColor,
    clickAction,
    componentSegments,
    componentPlainText
};
