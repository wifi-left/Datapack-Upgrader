const { MCNBT } = require("./nbtfile_lib.js");
const { isTypedNode } = require("./typed.js");

const SCALAR_TYPES = new Set([
    "byte", "short", "int", "long", "float", "double", "string", "boolean"
]);
const ARRAY_TYPES = new Set(["byte_array", "int_array", "long_array"]);

function makeNode(type, value) {
    return { type, value };
}

function toMCNBT(node) {
    if (!isTypedNode(node)) throw new TypeError("Expected a typed SNBT node");

    if (node.type === "boolean") {
        return new MCNBT("byte", node.value ? 1 : 0);
    }
    if (SCALAR_TYPES.has(node.type)) {
        if (node.type === "long") return new MCNBT("long", BigInt(node.value));
        if (node.type === "float" || node.type === "double") {
            return new MCNBT(node.type, Number(node.value));
        }
        if (node.type === "string") return new MCNBT("string", String(node.value));
        return new MCNBT(node.type, Number(node.value));
    }
    if (ARRAY_TYPES.has(node.type)) {
        const subtype = node.type === "byte_array" ? "byte" :
            node.type === "int_array" ? "int" : "long";
        const values = node.value.map((value) =>
            new MCNBT(subtype, subtype === "long" ? BigInt(value) : Number(value))
        );
        return new MCNBT(node.type, values);
    }
    if (node.type === "list") {
        const children = node.value.map((child) => toMCNBT(child));
        if (children.length === 0) return new MCNBT("list", []);
        const firstType = children[0].getType();
        if (children.every((child) => child.getType() === firstType)) {
            return new MCNBT("list", children);
        }
        const wrapped = children.map((child) =>
            child.getType() === "compound" ? child : new MCNBT("compound", { "": child })
        );
        return new MCNBT("list", wrapped);
    }
    if (node.type === "compound") {
        const map = {};
        for (const key of Object.keys(node.value)) {
            map[key] = toMCNBT(node.value[key]);
        }
        return new MCNBT("compound", map);
    }
    throw new TypeError(`Unknown typed SNBT node type: ${node.type}`);
}

function longFromMCNBT(value) {
    return typeof value === "bigint" ? value : BigInt(String(value));
}

function fromMCNBT(mcnbt) {
    if (mcnbt == null || typeof mcnbt.getType !== "function") {
        throw new TypeError("Expected an MCNBT node");
    }
    const type = mcnbt.getType();
    const value = mcnbt.getValue();

    switch (type) {
        case "byte":
        case "short":
        case "int":
        case "float":
        case "double":
            return makeNode(type, Number(value));
        case "long":
            return makeNode("long", longFromMCNBT(value));
        case "string":
            return makeNode("string", String(value));
        case "byte_array":
        case "int_array":
            return makeNode(type, value.map((item) => Number(item.getValue())));
        case "long_array":
            return makeNode("long_array", value.map((item) => longFromMCNBT(item.getValue())));
        case "list":
            return makeNode("list", value.map((child) => {
                if (child.getType() === "compound") {
                    const map = child.getValue();
                    const keys = Object.keys(map);
                    if (keys.length === 1 && keys[0] === "") {
                        return fromMCNBT(map[""]);
                    }
                }
                return fromMCNBT(child);
            }));
        case "compound": {
            const map = {};
            for (const key of Object.keys(value)) {
                map[key] = fromMCNBT(value[key]);
            }
            return makeNode("compound", map);
        }
        default:
            throw new TypeError(`Unknown binary NBT type: ${type}`);
    }
}


module.exports = { toMCNBT, fromMCNBT };
