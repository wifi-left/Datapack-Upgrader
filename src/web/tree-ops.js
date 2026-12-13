// Pure typed-tree edit operations for the web SNBT editor.
// A node is { type, value } as defined by src/nbt/typed.js.

const NUMERIC_TYPES = new Set(["byte", "short", "int", "long", "float", "double"]);
const ARRAY_TYPES = new Set(["byte_array", "int_array", "long_array"]);
const STRUCTURED_TYPES = new Set(["byte_array", "int_array", "long_array", "list", "compound"]);
const ALL_TYPES = new Set([
    "byte", "short", "int", "long", "float", "double", "string", "boolean",
    "byte_array", "int_array", "long_array", "list", "compound"
]);

const RANGES = {
    byte: [-128, 127],
    short: [-32768, 32767],
    int: [-2147483648, 2147483647]
};
const LONG_MIN = -(2n ** 63n);
const LONG_MAX = 2n ** 63n - 1n;
const FLOAT_MAX = 3.4028234663852886e38;
const NUMBER_RE = /^[+-]?(?:\d+|\d*\.\d+)(?:[eE][+-]?\d+)?$/;
const INTEGER_RE = /^[+-]?\d+$/;

function assertType(type) {
    if (!ALL_TYPES.has(type)) throw new TypeError(`Unknown node type: ${type}`);
}

function defaultNode(type) {
    assertType(type);
    switch (type) {
        case "byte":
        case "short":
        case "int":
        case "float":
        case "double":
            return { type, value: 0 };
        case "long":
            return { type, value: 0n };
        case "string":
            return { type, value: "" };
        case "boolean":
            return { type, value: false };
        case "byte_array":
        case "int_array":
        case "long_array":
        case "list":
            return { type, value: [] };
        case "compound":
            return { type, value: {} };
        default:
            throw new TypeError(`Unknown node type: ${type}`);
    }
}

function cloneTree(node) {
    if (node == null || typeof node !== "object" || typeof node.type !== "string") {
        throw new TypeError("Expected a typed SNBT node");
    }
    if (node.type === "compound") {
        const map = {};
        for (const key of Object.keys(node.value)) map[key] = cloneTree(node.value[key]);
        return { type: "compound", value: map };
    }
    if (node.type === "list") {
        return { type: "list", value: node.value.map((child) => cloneTree(child)) };
    }
    if (node.type === "long") {
        return { type: "long", value: BigInt(node.value) };
    }
    if (node.type === "long_array") {
        return { type: "long_array", value: node.value.map((value) => BigInt(value)) };
    }
    if (ARRAY_TYPES.has(node.type)) {
        return { type: node.type, value: node.value.map((value) => Number(value)) };
    }
    return { type: node.type, value: node.value };
}

function inIntegerRange(type, value) {
    const range = RANGES[type];
    if (range == null) return true;
    return value >= range[0] && value <= range[1];
}

function longIsSafe(value) {
    if (typeof value === "bigint") return value >= BigInt(Number.MIN_SAFE_INTEGER) && value <= BigInt(Number.MAX_SAFE_INTEGER);
    return Number.isSafeInteger(value);
}

// Returns { ok, value } describing whether the source value can become targetType
// without losing information.
function convertScalar(value, targetType) {
    if (targetType === "string") {
        if (value == null) return { ok: false };
        return { ok: true, value: String(value) };
    }

    if (targetType === "boolean") {
        if (typeof value === "boolean") return { ok: true, value };
        if (typeof value === "bigint") return value === 0n ? { ok: true, value: false } :
            value === 1n ? { ok: true, value: true } : { ok: false };
        if (typeof value === "number") return value === 0 ? { ok: true, value: false } :
            value === 1 ? { ok: true, value: true } : { ok: false };
        if (typeof value === "string") {
            if (value === "true") return { ok: true, value: true };
            if (value === "false") return { ok: true, value: false };
        }
        return { ok: false };
    }

    if (!NUMERIC_TYPES.has(targetType)) return { ok: false };

    if (typeof value === "boolean") {
        value = value ? 1 : 0;
    } else if (typeof value === "string") {
        const text = value.trim();
        if (targetType === "long") {
            if (!INTEGER_RE.test(text)) return { ok: false };
            try {
                const parsed = BigInt(text);
                if (parsed < LONG_MIN || parsed > LONG_MAX) return { ok: false };
                return { ok: true, value: parsed };
            } catch (e) {
                return { ok: false };
            }
        }
        if (targetType === "byte" || targetType === "short" || targetType === "int") {
            if (!INTEGER_RE.test(text)) return { ok: false };
        } else if (!NUMBER_RE.test(text)) {
            return { ok: false };
        }
        const parsed = Number(text);
        if (!Number.isFinite(parsed)) return { ok: false };
        if (targetType === "float" && Math.abs(parsed) > FLOAT_MAX) return { ok: false };
        if ((targetType === "byte" || targetType === "short" || targetType === "int") &&
            (!Number.isInteger(parsed) || !inIntegerRange(targetType, parsed))) {
            return { ok: false };
        }
        return { ok: true, value: parsed };
    }

    if (typeof value === "bigint") {
        if (targetType === "long") {
            if (value < LONG_MIN || value > LONG_MAX) return { ok: false };
            return { ok: true, value };
        }
        if (targetType === "byte" || targetType === "short" || targetType === "int") {
            const number = Number(value);
            if (!Number.isSafeInteger(number) || !inIntegerRange(targetType, number)) return { ok: false };
            return { ok: true, value: number };
        }
        if (!longIsSafe(value)) return { ok: false };
        return { ok: true, value: Number(value) };
    }

    if (typeof value === "number") {
        if (!Number.isFinite(value)) return { ok: false };
        if (targetType === "long") {
            if (!Number.isSafeInteger(value)) return { ok: false };
            return { ok: true, value: BigInt(value) };
        }
        if (targetType === "byte" || targetType === "short" || targetType === "int") {
            if (!Number.isInteger(value) || !inIntegerRange(targetType, value)) return { ok: false };
            return { ok: true, value };
        }
        if (targetType === "float") {
            if (Math.abs(value) > FLOAT_MAX) return { ok: false };
            // Only accept values float can hold exactly.
            if (Math.fround(value) !== value) return { ok: false };
            return { ok: true, value };
        }
        return { ok: true, value };
    }

    return { ok: false };
}

function convertType(node, type) {
    if (node == null || typeof node !== "object" || typeof node.type !== "string") {
        throw new TypeError("Expected a typed SNBT node");
    }
    assertType(type);
    if (node.type === type) return node;

    if (STRUCTURED_TYPES.has(type)) {
        const empty = defaultNode(type);
        node.type = empty.type;
        node.value = empty.value;
        return node;
    }

    const source = STRUCTURED_TYPES.has(node.type) ? null : node.value;
    const converted = convertScalar(source, type);
    if (converted.ok) {
        node.type = type;
        node.value = converted.value;
    } else {
        const empty = defaultNode(type);
        node.type = empty.type;
        node.value = empty.value;
    }
    return node;
}

function addChild(parent, key) {
    if (parent == null || typeof parent !== "object") throw new TypeError("Expected a parent node");
    if (parent.type === "compound") {
        if (key == null || String(key) === "") throw new Error("Compound children require a key.");
        const name = String(key);
        if (Object.prototype.hasOwnProperty.call(parent.value, name)) {
            throw new Error(`Duplicate key: ${name}`);
        }
        const child = defaultNode("string");
        parent.value[name] = child;
        return child;
    }
    if (parent.type === "list") {
        const child = defaultNode("string");
        parent.value.push(child);
        return child;
    }
    throw new Error(`Cannot add a child to a ${parent.type} node.`);
}

function removeChild(parent, keyOrIndex) {
    if (parent == null || typeof parent !== "object") throw new TypeError("Expected a parent node");
    if (parent.type === "compound") {
        if (!Object.prototype.hasOwnProperty.call(parent.value, keyOrIndex)) {
            throw new Error(`Unknown key: ${keyOrIndex}`);
        }
        const removed = parent.value[keyOrIndex];
        delete parent.value[keyOrIndex];
        return removed;
    }
    if (parent.type === "list") {
        const index = Number(keyOrIndex);
        if (!Number.isInteger(index) || index < 0 || index >= parent.value.length) {
            throw new Error(`Unknown index: ${keyOrIndex}`);
        }
        return parent.value.splice(index, 1)[0];
    }
    throw new Error(`Cannot remove a child from a ${parent.type} node.`);
}

function renameKey(compound, oldKey, newKey) {
    if (compound == null || compound.type !== "compound") {
        throw new Error("renameKey requires a compound node.");
    }
    if (!Object.prototype.hasOwnProperty.call(compound.value, oldKey)) {
        throw new Error(`Unknown key: ${oldKey}`);
    }
    if (newKey == null || String(newKey) === "") {
        throw new Error("The new key must not be empty.");
    }
    const name = String(newKey);
    if (name !== oldKey && Object.prototype.hasOwnProperty.call(compound.value, name)) {
        throw new Error(`Duplicate key: ${name}`);
    }
    const next = {};
    for (const key of Object.keys(compound.value)) {
        next[key === oldKey ? name : key] = compound.value[key];
    }
    compound.value = next;
    return compound;
}

function moveChild(parent, keyOrIndex, delta) {
    if (parent == null || typeof parent !== "object") throw new TypeError("Expected a parent node");
    const step = Number(delta);
    if (!Number.isInteger(step) || step === 0) return false;

    if (parent.type === "list") {
        const index = Number(keyOrIndex);
        const target = index + step;
        if (!Number.isInteger(index) || index < 0 || index >= parent.value.length) return false;
        if (target < 0 || target >= parent.value.length) return false;
        const item = parent.value.splice(index, 1)[0];
        parent.value.splice(target, 0, item);
        return true;
    }

    if (parent.type === "compound") {
        const keys = Object.keys(parent.value);
        const index = keys.indexOf(String(keyOrIndex));
        if (index < 0) return false;
        const target = index + step;
        if (target < 0 || target >= keys.length) return false;
        const next = {};
        const reordered = keys.slice();
        const [moved] = reordered.splice(index, 1);
        reordered.splice(target, 0, moved);
        for (const key of reordered) next[key] = parent.value[key];
        parent.value = next;
        return true;
    }

    return false;
}

function setValue(node, value) {
    if (node == null || typeof node !== "object") throw new TypeError("Expected a node");
    switch (node.type) {
        case "string":
            node.value = value == null ? "" : String(value);
            return node;
        case "boolean":
            if (typeof value === "boolean") node.value = value;
            else if (value === 0 || value === "false") node.value = false;
            else if (value === 1 || value === "true") node.value = true;
            else throw new Error(`Invalid boolean value: ${value}`);
            return node;
        case "byte":
        case "short":
        case "int": {
            const number = Number(value);
            if (!Number.isInteger(number) || !inIntegerRange(node.type, number)) {
                throw new Error(`Invalid ${node.type} value: ${value}`);
            }
            node.value = number;
            return node;
        }
        case "long": {
            let parsed;
            try {
                parsed = typeof value === "bigint" ? value : BigInt(String(value).trim());
            } catch (e) {
                throw new Error(`Invalid long value: ${value}`);
            }
            if (parsed < LONG_MIN || parsed > LONG_MAX) {
                throw new Error(`Invalid long value: ${value}`);
            }
            node.value = parsed;
            return node;
        }
        case "float":
        case "double": {
            const number = Number(value);
            if (!Number.isFinite(number)) throw new Error(`Invalid ${node.type} value: ${value}`);
            if (node.type === "float" && Math.abs(number) > FLOAT_MAX) {
                throw new Error(`Invalid float value: ${value}`);
            }
            node.value = number;
            return node;
        }
        default:
            throw new Error(`Cannot set a scalar value on a ${node.type} node.`);
    }
}

module.exports = {
    defaultNode,
    convertType,
    addChild,
    removeChild,
    renameKey,
    moveChild,
    setValue,
    cloneTree,
    RANGES
};
