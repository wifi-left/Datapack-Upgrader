const { parseSnbtTyped } = require("./snbt-parser.js");

// Typed SNBT AST. Every node is { type, value }.
// type: byte|short|int|long|float|double|string|boolean
//       byte_array|int_array|long_array|list|compound
// compound.value: { key: node }
// list.value: [node] (heterogeneous allowed)
// typed arrays: value is an array of numbers/BigInts

function isTypedNode(value) {
    return value != null && typeof value === "object" && !Array.isArray(value) &&
        typeof value.type === "string" && Object.prototype.hasOwnProperty.call(value, "value");
}

function makeNode(type, value) {
    return { type, value };
}

function parseTyped(text) {
    return parseSnbtTyped(text);
}

function scalarFromString(text) {
    if (text.startsWith("\"")) {
        try {
            return makeNode("string", JSON.parse(text));
        } catch (e) {
            return makeNode("string", text.slice(1, -1));
        }
    }
    if (text.startsWith("'")) {
        return makeNode("string", text.slice(1, -1).replace(/\\(['"\\])/g, "$1"));
    }
    if (text === "true" || text === "false") {
        return makeNode("boolean", text === "true");
    }

    const suffixed = /^([+-]?(?:\d+|\d*\.\d+))([bBsSlLfFdD])$/.exec(text);
    if (suffixed) {
        const value = suffixed[1];
        switch (suffixed[2]) {
            case "b":
            case "B":
                return makeNode("byte", Number(value));
            case "s":
            case "S":
                return makeNode("short", Number(value));
            case "l":
            case "L":
                return makeNode("long", BigInt(value));
            case "f":
            case "F":
                return makeNode("float", Number(value));
            case "d":
            case "D":
                return makeNode("double", Number(value));
        }
    }

    if (/^[+-]?(?:\d+|\d*\.\d+)(?:[eE][+-]?\d+)?$/.test(text)) {
        const value = Number(text);
        return makeNode(Number.isSafeInteger(value) ? "int" : "double", value);
    }
    return makeNode("string", text);
}

function arrayElementFromLegacy(raw, arrayType) {
    let text = String(raw);
    if (arrayType === "long_array") {
        text = text.replace(/[lL]$/, "");
        return BigInt(text === "" ? "0" : text);
    }
    text = text.replace(/[bBsS]$/, "");
    return Number(text === "" ? "0" : text);
}

function arrayFromLegacy(value) {
    if (value.length === 0) return makeNode("list", []);

    const first = value[0];
    if (typeof first === "string" && /^[BIL];/.test(first)) {
        const marker = first[0];
        const arrayType = marker === "B" ? "byte_array" :
            marker === "I" ? "int_array" : "long_array";
        if (value.length === 1 && first.length === 2) {
            return makeNode(arrayType, []);
        }
        const elements = [];
        for (let i = 0; i < value.length; i++) {
            const raw = i === 0 ? first.slice(2) : value[i];
            if (i === 0 && raw === "" && value.length > 1) continue;
            elements.push(arrayElementFromLegacy(raw, arrayType));
        }
        return makeNode(arrayType, elements);
    }

    return makeNode("list", value.map((element) => fromLegacy(element)));
}

function fromLegacy(value) {
    if (value === undefined || value === null) return makeNode("string", "");
    if (typeof value === "boolean") return makeNode("boolean", value);
    if (typeof value === "bigint") return makeNode("long", value);
    if (typeof value === "number") {
        return makeNode(Number.isSafeInteger(value) ? "int" : "double", value);
    }
    if (typeof value === "string") return scalarFromString(value);
    if (Array.isArray(value)) return arrayFromLegacy(value);
    if (typeof value === "object") {
        const map = {};
        for (const key in value) {
            if (value[key] !== undefined) map[key] = fromLegacy(value[key]);
        }
        return makeNode("compound", map);
    }
    throw new TypeError(`Cannot convert legacy value of type ${typeof value}`);
}

function formatDecimal(value, suffix) {
    const number = Number(value);
    if (!Number.isFinite(number)) {
        throw new RangeError(`Cannot serialize non-finite number: ${value}`);
    }
    // Preserve the sign of negative zero; String(-0) would silently emit "0".
    let text = Object.is(number, -0) ? "-0.0" : String(number);
    if (!/[.eE]/.test(text)) text += ".0";
    return text + suffix;
}

function isUnquotedString(text) {
    if (text === "") return false;
    if (!/^[0-9A-Za-z_.+\-]+$/.test(text)) return false;
    if (/^[0-9+\-.]/.test(text)) return false;
    const lower = text.toLowerCase();
    return lower !== "true" && lower !== "false";
}

function quoteKey(key) {
    const text = String(key);
    return isUnquotedString(text) ? text : JSON.stringify(text);
}

function quoteString(value) {
    const text = String(value);
    return isUnquotedString(text) ? text : JSON.stringify(text);
}

function formatLong(value) {
    return `${BigInt(value)}L`;
}

function formatArrayElements(type, values) {
    return values.map((value) => {
        if (type === "byte_array") return `${Number(value)}b`;
        if (type === "long_array") return formatLong(value);
        return String(Number(value));
    });
}

function toSNBT(node) {
    if (!isTypedNode(node)) throw new TypeError("Expected a typed SNBT node");
    switch (node.type) {
        case "string":
            return quoteString(node.value);
        case "boolean":
            return node.value ? "true" : "false";
        case "byte":
            return `${Number(node.value)}b`;
        case "short":
            return `${Number(node.value)}s`;
        case "int":
            return `${Number(node.value)}`;
        case "long":
            return formatLong(node.value);
        case "float":
            return formatDecimal(node.value, "f");
        case "double":
            return formatDecimal(node.value, "d");
        case "byte_array":
            return `[B;${formatArrayElements("byte_array", node.value).join(",")}]`;
        case "int_array":
            return `[I;${formatArrayElements("int_array", node.value).join(",")}]`;
        case "long_array":
            return `[L;${formatArrayElements("long_array", node.value).join(",")}]`;
        case "list":
            return `[${node.value.map((child) => toSNBT(child)).join(",")}]`;
        case "compound":
            return `{${Object.keys(node.value).map((key) =>
                `${quoteKey(key)}:${toSNBT(node.value[key])}`
            ).join(",")}}`;
        default:
            throw new TypeError(`Unknown typed SNBT node type: ${node.type}`);
    }
}

function legacyRaw(node, pattern) {
    return typeof node.raw === "string" && pattern.test(node.raw) ? node.raw : null;
}

// The legacy NBTools shape stores scalars as source-like strings. Reuse the
// parser's original lexeme when it is still understood by getNbtType (plain
// decimal numbers and the classic b/s/l/f/d suffixes); otherwise emit an
// equivalent legacy-safe representation.
function legacyNumber(node) {
    switch (node.type) {
        case "byte":
            return legacyRaw(node, /^[+-]?\d+[bB]$/) || `${Number(node.value)}b`;
        case "short":
            return legacyRaw(node, /^[+-]?\d+[sS]$/) || `${Number(node.value)}s`;
        case "int":
            return legacyRaw(node, /^[+-]?\d+$/) || String(Number(node.value));
        case "long":
            return legacyRaw(node, /^[+-]?\d+[lL]$/) || formatLong(node.value);
        case "float":
            return legacyRaw(node, /^[+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?[fF]$/) ||
                formatDecimal(node.value, "f");
        case "double":
            return legacyRaw(node, /^[+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?[dD]?$/) ||
                `${Number(node.value)}`;
        default:
            throw new TypeError(`Unknown numeric SNBT node type: ${node.type}`);
    }
}

function toLegacy(node) {
    if (!isTypedNode(node)) throw new TypeError("Expected a typed SNBT node");
    switch (node.type) {
        case "string":
            if (typeof node.raw === "string") return node.raw;
            return JSON.stringify(String(node.value));
        case "boolean":
            return Boolean(node.value);
        case "byte":
        case "short":
        case "int":
        case "long":
        case "float":
        case "double":
            return legacyNumber(node);
        case "byte_array":
            if (node.value.length === 0) return ["B;"];
            return node.value.map((value, index) =>
                (index === 0 ? "B;" : "") + `${Number(value)}b`
            );
        case "int_array":
            if (node.value.length === 0) return ["I;"];
            return node.value.map((value, index) =>
                (index === 0 ? "I;" : "") + String(Number(value))
            );
        case "long_array":
            if (node.value.length === 0) return ["L;"];
            return node.value.map((value, index) =>
                (index === 0 ? "L;" : "") + formatLong(value)
            );
        case "list":
            return node.value.map((child) => toLegacy(child));
        case "compound": {
            const map = {};
            for (const key of Object.keys(node.value)) {
                map[key] = toLegacy(node.value[key]);
            }
            return map;
        }
        default:
            throw new TypeError(`Unknown typed SNBT node type: ${node.type}`);
    }
}

module.exports = {
    parseTyped,
    toSNBT,
    toLegacy,
    fromLegacy,
    isTypedNode
};
