// Text component format converter between the legacy 1.21–1.21.4 JSON form and
// the modern 1.21.5+/26.x SNBT form.
//
// Accepted input shapes:
// - a bare component: JSON or SNBT object/array/string, optionally wrapped in an
//   SNBT quoted string;
// - an item-component wrapper: `custom_name=...`, `item_name=...`, `lore=[...]`
//   (a leading namespace or `!` is preserved);
// - a supported command with a trailing component argument: tellraw, title,
//   bossbar ... name, team modify ... prefix/suffix, scoreboard players display name.
//
// Modern output is canonical SNBT; legacy output is compact JSON (and quoted
// JSON strings inside item-component wrappers, as the legacy format expects).

const { parseTyped, toSNBT } = require("../nbt/typed.js");
const { parseCommand } = require("../command/mccommand.js");
const {
    LEGACY_TO_MODERN_FIELDS,
    MODERN_TO_LEGACY_FIELDS,
    CLICK_ACTION_FIELDS,
    stripNamespace,
    isPlainObject,
    parseQuotedSnbtString,
    encodeLegacyJsonComponent
} = require("../transform/translate/format.js");

const SINGLE_ITEM_COMPONENTS = new Set(["custom_name", "item_name"]);
const LIST_ITEM_COMPONENTS = new Set(["lore"]);
const INT_MIN = -2147483648;
const INT_MAX = 2147483647;
const INT64_MIN = -(2n ** 63n);
const INT64_MAX = 2n ** 63n - 1n;

function isComponentValue(value) {
    return typeof value === "string" || Array.isArray(value) || isPlainObject(value);
}

function typedToPlain(node) {
    switch (node.type) {
        case "string":
        case "boolean":
            return node.value;
        case "byte":
        case "short":
        case "int":
        case "float":
        case "double":
        case "long":
            return Number(node.value);
        case "byte_array":
        case "int_array":
        case "long_array":
            return node.value.map((value) => Number(value));
        case "list":
            return node.value.map((child) => typedToPlain(child));
        case "compound": {
            const map = {};
            for (const key of Object.keys(node.value)) map[key] = typedToPlain(node.value[key]);
            return map;
        }
        default:
            throw new TypeError(`Unknown SNBT node type: ${node.type}`);
    }
}

function plainToTyped(value) {
    if (value === null || value === undefined) return { type: "string", value: "null" };
    if (typeof value === "boolean") return { type: "boolean", value };
    if (typeof value === "bigint") {
        if (value < INT64_MIN || value > INT64_MAX) throw new RangeError(`long out of range: ${value}`);
        return { type: "long", value };
    }
    if (typeof value === "number") {
        if (!Number.isFinite(value)) throw new RangeError(`Non-finite number: ${value}`);
        if (Number.isInteger(value) && value >= INT_MIN && value <= INT_MAX) {
            return { type: "int", value };
        }
        if (Number.isSafeInteger(value) && value >= Number(INT64_MIN) && value <= Number(INT64_MAX)) {
            return { type: "long", value: BigInt(value) };
        }
        return { type: "double", value };
    }
    if (typeof value === "string") return { type: "string", value };
    if (Array.isArray(value)) {
        return { type: "list", value: value.map((item) => plainToTyped(item)) };
    }
    if (typeof value === "object") {
        const map = {};
        for (const key of Object.keys(value)) map[key] = plainToTyped(value[key]);
        return { type: "compound", value: map };
    }
    throw new TypeError(`Cannot convert ${typeof value} to SNBT`);
}

function serializeModern(component) {
    return toSNBT(plainToTyped(component));
}

function serializeLegacyJson(component) {
    return JSON.stringify(component);
}

function serializeLegacyItemComponent(component) {
    return encodeLegacyJsonComponent(component, "'");
}

function tryJsonComponent(text) {
    try {
        const value = JSON.parse(text);
        if (isComponentValue(value)) return { ok: true, value };
    } catch (e) {
        // fall through to SNBT
    }
    return { ok: false };
}

function trySnbtComponent(text) {
    try {
        const node = parseTyped(text);
        if (node.type === "string") return { ok: true, value: node.value };
        if (node.type === "compound" || node.type === "list") {
            return { ok: true, value: typedToPlain(node) };
        }
        return { ok: false, invalid: true };
    } catch (e) {
        return { ok: false };
    }
}

function parseComponentText(text) {
    const trimmed = String(text == null ? "" : text).trim();
    if (trimmed === "") throw new Error("No text component input.");

    const quoted = parseQuotedSnbtString(trimmed);
    if (quoted != null) {
        const inner = quoted.value;
        const json = tryJsonComponent(inner);
        if (json.ok) return json.value;
        const snbt = trySnbtComponent(inner);
        if (snbt.ok) return snbt.value;
        if (snbt.invalid) throw new Error("The quoted value is not a text component.");
        return inner;
    }

    const json = tryJsonComponent(trimmed);
    if (json.ok) return json.value;
    const snbt = trySnbtComponent(trimmed);
    if (snbt.ok) return snbt.value;
    if (snbt.invalid) throw new Error("The value is not a text component.");
    if (trimmed.startsWith("{") || trimmed.startsWith("[")) {
        throw new Error("Invalid text component literal.");
    }
    return trimmed;
}

function normalizeComponentValue(value) {
    if (typeof value === "string") return parseComponentText(value);
    if (isComponentValue(value)) return value;
    throw new Error("Expected a text component value.");
}

function parseComponentListText(text) {
    const trimmed = String(text == null ? "" : text).trim();
    try {
        const value = JSON.parse(trimmed);
        if (Array.isArray(value)) return value;
    } catch (e) {
        // fall through to SNBT
    }
    try {
        const node = parseTyped(trimmed);
        if (node.type === "list") return typedToPlain(node);
    } catch (e) {
        // fall through to the error below
    }
    throw new Error("Expected a list of text components.");
}

function numericValue(value) {
    const number = Number(value);
    return Number.isFinite(number) ? number : value;
}

function convertClickEvent(event, direction) {
    if (!isPlainObject(event)) return event;
    const out = { ...event };
    const mapping = CLICK_ACTION_FIELDS[out.action];
    if (mapping == null) return out;
    const from = direction === "toModern" ? mapping.legacy : mapping.modern;
    const to = direction === "toModern" ? mapping.modern : mapping.legacy;
    if (out[to] == null && out[from] != null) {
        out[to] = mapping.numeric
            ? (direction === "toModern" ? numericValue(out[from]) : String(out[from]))
            : out[from];
        delete out[from];
    }
    return out;
}

function convertItemComponentValue(value, direction) {
    const component = normalizeComponentValue(value);
    const converted = convertComponentTree(component, direction);
    return direction === "toModern" ? converted : serializeLegacyJson(converted);
}

function simplestComponentKey(key) {
    const text = String(key);
    return stripNamespace(text.startsWith("!") ? text.slice(1) : text);
}

function convertItemComponents(components, direction) {
    if (!isPlainObject(components)) return components;
    const out = {};
    for (const key of Object.keys(components)) {
        const simplest = simplestComponentKey(key);
        if (SINGLE_ITEM_COMPONENTS.has(simplest)) {
            out[key] = convertItemComponentValue(components[key], direction);
        } else if (LIST_ITEM_COMPONENTS.has(simplest) && Array.isArray(components[key])) {
            out[key] = components[key].map((line) => convertItemComponentValue(line, direction));
        } else {
            out[key] = components[key];
        }
    }
    return out;
}

function convertHoverEvent(event, direction) {
    if (!isPlainObject(event)) return event;
    const out = { ...event };
    if (out.action === "show_text") {
        if (direction === "toModern") {
            if (out.contents != null && out.value == null) {
                out.value = out.contents;
                delete out.contents;
            }
            if (out.value != null) out.value = convertComponentTree(out.value, direction);
        } else if (out.value != null) {
            out.value = convertComponentTree(out.value, direction);
        } else if (out.contents != null) {
            out.contents = convertComponentTree(out.contents, direction);
        }
    } else if (out.action === "show_item") {
        if (direction === "toModern") {
            if (isPlainObject(out.contents)) {
                for (const field of ["id", "count", "components"]) {
                    if (out.contents[field] != null && out[field] == null) out[field] = out.contents[field];
                }
                delete out.contents;
            }
            if (out.components != null) out.components = convertItemComponents(out.components, direction);
        } else {
            if (out.id != null || out.count != null || out.components != null) {
                const contents = {};
                for (const field of ["id", "count", "components"]) {
                    if (out[field] != null) {
                        contents[field] = out[field];
                        delete out[field];
                    }
                }
                out.contents = contents;
            }
            if (isPlainObject(out.contents) && out.contents.components != null) {
                out.contents.components = convertItemComponents(out.contents.components, direction);
            }
        }
    } else if (out.action === "show_entity") {
        const fields = ["name", "id", "uuid", "type"];
        if (direction === "toModern") {
            if (isPlainObject(out.contents)) {
                for (const field of fields) {
                    if (out.contents[field] != null && out[field] == null) out[field] = out.contents[field];
                }
                delete out.contents;
            }
            if (out.name != null) out.name = convertComponentTree(out.name, direction);
        } else {
            if (fields.some((field) => out[field] != null)) {
                const contents = {};
                for (const field of fields) {
                    if (out[field] != null) {
                        contents[field] = out[field];
                        delete out[field];
                    }
                }
                out.contents = contents;
            }
            if (isPlainObject(out.contents) && out.contents.name != null) {
                out.contents.name = convertComponentTree(out.contents.name, direction);
            }
        }
    }
    return out;
}

function convertComponentTree(value, direction) {
    if (Array.isArray(value)) {
        return value.map((item) => convertComponentTree(item, direction));
    }
    if (!isPlainObject(value)) return value;
    const out = {};
    for (const key of Object.keys(value)) {
        const child = value[key];
        let nextKey = key;
        let converted = child;
        if (direction === "toModern") {
            if (key === "clickEvent") nextKey = LEGACY_TO_MODERN_FIELDS.clickEvent;
            else if (key === "hoverEvent") nextKey = LEGACY_TO_MODERN_FIELDS.hoverEvent;
        } else {
            if (key === "click_event") nextKey = MODERN_TO_LEGACY_FIELDS.click_event;
            else if (key === "hover_event") nextKey = MODERN_TO_LEGACY_FIELDS.hover_event;
        }
        if (key === "click_event" || key === "clickEvent") {
            converted = convertClickEvent(child, direction);
        } else if (key === "hover_event" || key === "hoverEvent") {
            converted = convertHoverEvent(child, direction);
        } else if (key === "extra") {
            converted = convertComponentTree(child, direction);
        } else if (key === "with" && Array.isArray(child)) {
            converted = child.map((item) =>
                (typeof item === "string" ? item : convertComponentTree(item, direction))
            );
        }
        out[nextKey] = converted;
    }
    return out;
}

function splitItemWrapper(text) {
    const match = /^([A-Za-z0-9_:\-!]+)\s*=\s*([\s\S]+)$/.exec(text);
    if (match == null) return null;
    const key = match[1];
    const simplest = simplestComponentKey(key);
    if (SINGLE_ITEM_COMPONENTS.has(simplest)) return { key, rhs: match[2], list: false };
    if (LIST_ITEM_COMPONENTS.has(simplest)) return { key, rhs: match[2], list: true };
    return null;
}

function convertItemWrapper(wrapper, direction) {
    if (wrapper.list) {
        const lines = parseComponentListText(wrapper.rhs).map((value) =>
            convertComponentTree(normalizeComponentValue(value), direction)
        );
        const values = direction === "toModern"
            ? lines.map((line) => serializeModern(line))
            : lines.map((line) => serializeLegacyItemComponent(line));
        return `${wrapper.key}=[${values.join(",")}]`;
    }
    const component = convertComponentTree(parseComponentText(wrapper.rhs), direction);
    const value = direction === "toModern"
        ? serializeModern(component)
        : serializeLegacyItemComponent(component);
    return `${wrapper.key}=${value}`;
}

function findCommandComponent(text) {
    let command = text;
    let leadingSlash = false;
    if (command.startsWith("/")) {
        leadingSlash = true;
        command = command.slice(1);
    }
    let args;
    try {
        args = parseCommand(command);
    } catch (e) {
        return null;
    }
    if (args.length < 2) return null;
    const root = stripNamespace(args[0]);
    let index = -1;
    if (root === "tellraw") {
        index = 2;
    } else if (root === "title") {
        index = 3;
    } else if (root === "bossbar") {
        const nameIndex = args.indexOf("name");
        if (nameIndex > 0) index = nameIndex + 1;
    } else if (root === "team" && args[1] === "modify") {
        const fieldIndex = args.findIndex((arg, i) => i >= 2 && (arg === "prefix" || arg === "suffix"));
        if (fieldIndex > 0) index = fieldIndex + 1;
    } else if (root === "scoreboard" && args[1] === "players" &&
        args[2] === "display" && args[3] === "name") {
        index = 5;
    }
    if (index < 0 || index >= args.length) return null;
    return { args, index, leadingSlash };
}

function convertCommand(found, direction) {
    const component = convertComponentTree(parseComponentText(found.args[found.index]), direction);
    const serialized = direction === "toModern"
        ? serializeModern(component)
        : serializeLegacyJson(component);
    const args = found.args.slice();
    args[found.index] = serialized;
    return (found.leadingSlash ? "/" : "") + args.join(" ");
}

function convertText(text, direction) {
    const trimmed = String(text == null ? "" : text).trim();
    if (trimmed === "") throw new Error("No input.");
    if (/^[A-Za-z0-9_:\-!]+\s*=\s*$/.test(trimmed)) {
        throw new Error("Item component wrapper is missing a value.");
    }
    const wrapper = splitItemWrapper(trimmed);
    if (wrapper != null) return convertItemWrapper(wrapper, direction);
    const command = findCommandComponent(trimmed);
    if (command != null) return convertCommand(command, direction);
    const component = convertComponentTree(parseComponentText(trimmed), direction);
    return direction === "toModern" ? serializeModern(component) : serializeLegacyJson(component);
}

function legacyTextToModern(text) {
    return convertText(text, "toModern");
}

function modernTextToLegacy(text) {
    return convertText(text, "toLegacy");
}

module.exports = {
    legacyTextToModern,
    modernTextToLegacy,
    parseComponentText,
    convertComponentTree
};
