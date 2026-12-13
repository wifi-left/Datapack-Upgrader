// Browser-safe SNBT helpers shared by the web console and its Node tests.
const { gunzipSync, gzipSync } = require("fflate");
const { parseTyped, toSNBT, isTypedNode } = require("../nbt/typed.js");
const { toMCNBT, fromMCNBT } = require("../nbt/typed-binary.js");
const { NBTFILE_PARSER, NBTFILE_SAVER } = require("../nbt/nbtfile_lib.js");

const INTEGER_RE = /^[+-]?\d+$/;
const INT_MIN = -2147483648;
const INT_MAX = 2147483647;
const LONG_MIN = -(2n ** 63n);
const LONG_MAX = 2n ** 63n - 1n;

function textToTyped(text) {
    return parseTyped(String(text));
}

function typedToText(node) {
    return toSNBT(node);
}

function quoteKey(key) {
    const text = String(key);
    const lower = text.toLowerCase();
    if (text !== "" && /^[0-9A-Za-z_.+\-]+$/.test(text) && !/^[0-9+\-.]/.test(text) &&
        lower !== "true" && lower !== "false") {
        return text;
    }
    return JSON.stringify(text);
}

// Multi-line, indented SNBT. Typed arrays stay on one line.
function typedToPrettyText(node, options = {}) {
    if (!isTypedNode(node)) throw new TypeError("Expected a typed SNBT node");
    const unit = options.indent == null ? "    " : String(options.indent);

    function format(current, depth) {
        switch (current.type) {
            case "compound": {
                const keys = Object.keys(current.value);
                if (keys.length === 0) return "{}";
                const pad = unit.repeat(depth + 1);
                const close = unit.repeat(depth);
                const body = keys.map((key) =>
                    `${pad}${quoteKey(key)}: ${format(current.value[key], depth + 1)}`
                ).join(",\n");
                return `{\n${body}\n${close}}`;
            }
            case "list": {
                if (current.value.length === 0) return "[]";
                const pad = unit.repeat(depth + 1);
                const close = unit.repeat(depth);
                const body = current.value.map((child) => pad + format(child, depth + 1)).join(",\n");
                return `[\n${body}\n${close}]`;
            }
            default:
                return toSNBT(current);
        }
    }

    return format(node, 0);
}

function formatText(text) {
    return typedToPrettyText(textToTyped(text));
}

function compressText(text) {
    return typedToText(textToTyped(text));
}

function typedToPlainJson(node) {
    if (!isTypedNode(node)) throw new TypeError("Expected a typed SNBT node");
    switch (node.type) {
        case "byte":
        case "short":
        case "int":
        case "float":
        case "double":
            return Number(node.value);
        case "long":
            return Number(node.value);
        case "string":
        case "boolean":
            return node.value;
        case "byte_array":
        case "int_array":
        case "long_array":
            return node.value.map((value) => Number(value));
        case "list":
            return node.value.map((child) => typedToPlainJson(child));
        case "compound": {
            const map = {};
            for (const key of Object.keys(node.value)) map[key] = typedToPlainJson(node.value[key]);
            return map;
        }
        default:
            throw new TypeError(`Unknown typed SNBT node type: ${node.type}`);
    }
}

function plainJsonToTyped(value, warnings = []) {
    if (value === null || value === undefined) {
        if (warnings != null) warnings.push("json.nullWarning");
        return { type: "string", value: "null" };
    }
    if (typeof value === "boolean") return { type: "boolean", value };
    if (typeof value === "bigint") return { type: "long", value };
    if (typeof value === "number") {
        if (!Number.isFinite(value)) {
            throw new TypeError(`Cannot convert non-finite number to SNBT: ${value}`);
        }
        if (Number.isInteger(value) && value >= INT_MIN && value <= INT_MAX) {
            return { type: "int", value };
        }
        return { type: "double", value };
    }
    if (typeof value === "string") return { type: "string", value };
    if (Array.isArray(value)) {
        return { type: "list", value: value.map((item) => plainJsonToTyped(item, warnings)) };
    }
    if (typeof value === "object") {
        const map = {};
        for (const key of Object.keys(value)) map[key] = plainJsonToTyped(value[key], warnings);
        return { type: "compound", value: map };
    }
    throw new TypeError(`Cannot convert JSON value of type ${typeof value} to SNBT`);
}

function typedToTypedJson(node) {
    if (!isTypedNode(node)) throw new TypeError("Expected a typed SNBT node");
    switch (node.type) {
        case "long":
            return { type: "long", value: String(node.value) };
        case "long_array":
            return { type: "long_array", value: node.value.map((value) => String(value)) };
        case "compound": {
            const map = {};
            for (const key of Object.keys(node.value)) map[key] = typedToTypedJson(node.value[key]);
            return { type: "compound", value: map };
        }
        case "list":
            return { type: "list", value: node.value.map((child) => typedToTypedJson(child)) };
        case "byte_array":
        case "int_array":
            return { type: node.type, value: node.value.map((value) => Number(value)) };
        case "byte":
        case "short":
        case "int":
        case "float":
        case "double":
        case "string":
        case "boolean":
            return { type: node.type, value: node.value };
        default:
            throw new TypeError(`Unknown typed SNBT node type: ${node.type}`);
    }
}

function invalidTypedJson(path, message) {
    throw new TypeError(`Invalid typed JSON node at ${path}: ${message}`);
}

function numberValue(value, path, type) {
    if (typeof value !== "number" || !Number.isFinite(value)) {
        invalidTypedJson(path, `${type} value must be a finite number`);
    }
    return value;
}

function integerValue(value, path, type, min, max) {
    if (typeof value !== "number" || !Number.isInteger(value)) {
        invalidTypedJson(path, `${type} value must be an integer`);
    }
    if (value < min || value > max) {
        invalidTypedJson(path, `${type} value out of range: ${value}`);
    }
    return value;
}

function longValue(value, path) {
    if (typeof value === "bigint") {
        if (value < LONG_MIN || value > LONG_MAX) invalidTypedJson(path, `long value out of range: ${value}`);
        return value;
    }
    if (typeof value !== "string" || !INTEGER_RE.test(value.trim())) {
        invalidTypedJson(path, "long value must be a decimal string");
    }
    let parsed;
    try {
        parsed = BigInt(value.trim());
    } catch (e) {
        invalidTypedJson(path, `invalid long value: ${value}`);
    }
    if (parsed < LONG_MIN || parsed > LONG_MAX) invalidTypedJson(path, `long value out of range: ${value}`);
    return parsed;
}

function typedJsonToTyped(value, path = "$") {
    if (value == null || typeof value !== "object" || Array.isArray(value)) {
        invalidTypedJson(path, "node must be an object with type and value");
    }
    if (typeof value.type !== "string") invalidTypedJson(path, "missing type");
    if (!Object.prototype.hasOwnProperty.call(value, "value")) invalidTypedJson(path, "missing value");
    const inner = value.value;

    switch (value.type) {
        case "string":
            if (typeof inner !== "string") invalidTypedJson(path, "string value must be a string");
            return { type: "string", value: inner };
        case "boolean":
            if (typeof inner !== "boolean") invalidTypedJson(path, "boolean value must be true or false");
            return { type: "boolean", value: inner };
        case "byte":
            return { type: "byte", value: integerValue(inner, path, "byte", -128, 127) };
        case "short":
            return { type: "short", value: integerValue(inner, path, "short", -32768, 32767) };
        case "int":
            return { type: "int", value: integerValue(inner, path, "int", INT_MIN, INT_MAX) };
        case "long":
            return { type: "long", value: longValue(inner, path) };
        case "float":
        case "double":
            return { type: value.type, value: numberValue(inner, path, value.type) };
        case "byte_array": {
            if (!Array.isArray(inner)) invalidTypedJson(path, "byte_array value must be an array");
            return {
                type: "byte_array",
                value: inner.map((item, index) => integerValue(item, `${path}.value[${index}]`, "byte", -128, 127))
            };
        }
        case "int_array": {
            if (!Array.isArray(inner)) invalidTypedJson(path, "int_array value must be an array");
            return {
                type: "int_array",
                value: inner.map((item, index) => integerValue(item, `${path}.value[${index}]`, "int", INT_MIN, INT_MAX))
            };
        }
        case "long_array": {
            if (!Array.isArray(inner)) invalidTypedJson(path, "long_array value must be an array");
            return {
                type: "long_array",
                value: inner.map((item, index) => longValue(item, `${path}.value[${index}]`))
            };
        }
        case "list": {
            if (!Array.isArray(inner)) invalidTypedJson(path, "list value must be an array");
            return {
                type: "list",
                value: inner.map((item, index) => typedJsonToTyped(item, `${path}.value[${index}]`))
            };
        }
        case "compound": {
            if (inner == null || typeof inner !== "object" || Array.isArray(inner)) {
                invalidTypedJson(path, "compound value must be an object");
            }
            const map = {};
            for (const key of Object.keys(inner)) {
                map[key] = typedJsonToTyped(inner[key], `${path}.value.${key}`);
            }
            return { type: "compound", value: map };
        }
        default:
            invalidTypedJson(path, `unknown type ${JSON.stringify(value.type)}`);
    }
}

function toBytes(input) {
    if (input instanceof ArrayBuffer) return new Uint8Array(input);
    if (ArrayBuffer.isView(input)) {
        return new Uint8Array(input.buffer, input.byteOffset, input.byteLength);
    }
    throw new TypeError("Expected an ArrayBuffer or Uint8Array");
}

function looksLikeRegionFile(bytes) {
    if (bytes.length < 8192 || bytes.length % 4096 !== 0) return false;
    // A raw NBT file starts with TAG_Compound (10); region headers are offset
    // tables whose first byte is usually 0.
    return bytes[0] !== 0x0a;
}

function importBinary(input) {
    let bytes = toBytes(input);
    if (bytes.length === 0) throw new Error("The file is empty.");

    const gzipped = bytes[0] === 0x1f && bytes[1] === 0x8b;
    if (gzipped) {
        try {
            bytes = gunzipSync(bytes);
        } catch (e) {
            throw new Error(`Invalid gzip data: ${e.message || e}`);
        }
    } else if (looksLikeRegionFile(bytes)) {
        throw new Error("Region (.mca) files are not supported in the web console. Use the CLI.");
    }

    let root;
    try {
        const parser = new NBTFILE_PARSER(bytes);
        root = parser.parse();
    } catch (e) {
        throw new Error(`Not a valid .dat/.nbt NBT file: ${e.message || e}`);
    }

    const typed = fromMCNBT(root);
    if (typed.type !== "compound") {
        throw new Error("The binary root tag must be a compound.");
    }
    return { typed, gzipped, snbt: typedToText(typed) };
}

function exportBinary(typed, options = {}) {
    if (!isTypedNode(typed)) throw new TypeError("Expected a typed SNBT node");
    if (typed.type !== "compound") throw new Error("The binary root tag must be a compound.");
    const gzip = options.gzip !== false;

    const mcnbt = toMCNBT(typed);
    const saver = new NBTFILE_SAVER().fromMCNBT(mcnbt);
    const raw = saver.get_raw();
    let bytes = raw instanceof Uint8Array ? new Uint8Array(raw) : new Uint8Array(raw);
    if (gzip) bytes = gzipSync(bytes);
    return bytes;
}

module.exports = {
    textToTyped,
    typedToText,
    typedToPrettyText,
    formatText,
    compressText,
    typedToPlainJson,
    plainJsonToTyped,
    typedToTypedJson,
    typedJsonToTyped,
    importBinary,
    exportBinary
};
