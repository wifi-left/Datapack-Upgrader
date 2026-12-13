const { NBTParser } = require("./NBTParser.js");
const { parseSnbtTyped } = require("./snbt-parser.js");

// Canonical SNBT value/type layer. The command layer and the binary layer both
// use these helpers; the binary layer's typed serialization lives in
// NBTFILE_SNBT_TOOL.

function isNumericShaped(text) {
    const first = text[0];
    if (first >= "0" && first <= "9") return true;
    if (first === "." || first === "+" || first === "-") {
        const second = text[1];
        // .1f / -.5f / +1 are number attempts; a lone "-", "." or "-abc" is text.
        return second !== undefined && ((second >= "0" && second <= "9") || second === ".");
    }
    return false;
}

// Parse a single SNBT scalar. Plain text is not a literal; numeric-looking and
// quoted tokens are strict, so malformed ones throw instead of degrading to a
// prefix number or a partially decoded string.
function parseScalarLiteral(text) {
    if (typeof text !== "string") return null;
    const trimmed = text.trim();
    if (trimmed === "") return null;
    const first = trimmed[0];
    const quoted = first === '"' || first === "'";
    const lower = trimmed.toLowerCase();
    if (!quoted && !isNumericShaped(trimmed) && lower !== "true" && lower !== "false") {
        return null;
    }
    return parseSnbtTyped(text);
}

function scalarNodeValue(node) {
    switch (node.type) {
        case "string":
            return node.value;
        case "boolean":
            return node.value;
        case "byte":
        case "short":
        case "int":
        case "float":
        case "double":
            return Number(node.value);
        case "long":
            return BigInt(node.value);
        default:
            return undefined;
    }
}

function getNbtContent(nbttext) {
    if (nbttext === undefined) return undefined;
    if (typeof nbttext === 'boolean') return nbttext;
    if (typeof (nbttext) === 'object') {
        if (Array.isArray(nbttext)) {
            if (nbttext.length >= 1) {
                if (typeof (nbttext[0]) === 'string') {
                    if (nbttext[0].startsWith("B;") || nbttext[0].startsWith("I;") || nbttext[0].startsWith("L;")) {
                        nbttext[0] = nbttext[0].substring(2);
                        for (let i = 0; i < nbttext.length; i++) {
                            nbttext[i] = getNbtContent(nbttext[i]);
                        }
                    }
                }
            }
        }
        return nbttext;
    }
    if (typeof (nbttext) !== 'string') return nbttext;

    const node = parseScalarLiteral(nbttext);
    if (node != null) {
        const value = scalarNodeValue(node);
        switch (node.type) {
            case "string":
            case "boolean":
            case "long":
                return value;
            case "byte":
            case "short":
            case "int":
            case "float":
            case "double":
                return value;
        }
    }
    return nbttext;
}

function getNbtType(nbttext) {
    if (typeof (nbttext) === 'boolean') return 'boolean';
    if (typeof (nbttext) === 'bigint') return 'long';
    if (typeof (nbttext) === 'object') {
        if (Array.isArray(nbttext)) {
            if (nbttext.length >= 1) {
                if (typeof (nbttext[0]) === 'string') {
                    if (nbttext[0].startsWith("B;")) return 'byte_array';
                    if (nbttext[0].startsWith("I;")) return 'int_array';
                    if (nbttext[0].startsWith("L;")) return 'long_array';
                }
            }
            return 'list';
        }
        return 'compound';
    }
    if (typeof (nbttext) !== 'string') return typeof (nbttext);
    if (nbttext === "") return 'string';

    let node;
    try {
        node = parseScalarLiteral(nbttext);
    } catch (e) {
        // getNbtContent stays strict for malformed number attempts; the type
        // helper still lets ToString render such values as plain text.
        return 'string';
    }
    if (node != null) {
        switch (node.type) {
            case "string":
            case "boolean":
            case "byte":
            case "short":
            case "int":
            case "long":
            case "float":
            case "double":
                return node.type;
        }
    }
    return 'string';
}

function warpComponentValue(key) {
    return key;
}

function warpKey(key, isData = false) {
    if (isData) {
        if (key.startsWith('"')) return key;
        if (key.startsWith('\'')) return key;
    }
    if (typeof key !== 'string')
        throw new SyntaxError("Argument is not a String");

    var regu = /^\w+$/;
    if (/^[0-9-,].*/.test(key)) {
        return JSON.stringify(key)
    } else if (regu.test(key)) {
        return key;
    } else {
        return JSON.stringify(key)
    }
}

function removeNbtTag(dat) {
    if (typeof dat === 'string') return getNbtContent(dat);
    let rootType = getNbtType(dat);
    switch (rootType) {
        case 'int_array':
        case 'byte_array':
        case 'long_array':
            dat = getNbtContent(dat);
    }
    for (let i in dat) {
        if (typeof dat[i] === 'string') {
            try {
                dat[i] = getNbtContent(dat[i]);
            } catch (e) {
            }
        } else if (typeof dat[i] === 'object') {
            removeNbtTag(dat[i]);
        }
    }
}

const NBTools = {
    Class: {
        NbtObject: class { },
    },
    ToJSON: function (NbtObject) {
        let data = NbtObject;
        let obj = removeNbtTag(data);
        if (obj != null) return obj;
        return data;
    },
    ToString: function (NbtObject) {
        let result = "";

        if (NbtObject == null) return null;
        if (typeof NbtObject === 'bigint') return `${NbtObject}L`;
        let type = getNbtType(NbtObject);

        switch (type) {
            case 'int_array':
            case 'byte_array':
            case 'long_array':
                for (let i in NbtObject) {
                    result += (result == "" ? "" : ",") + NbtObject[i];
                }
                return `[${result}]`;
            case 'string':
                return warpKey(NbtObject, true);
            case 'short':
            case 'int':
            case 'long':
            case 'float':
            case 'double':
            case 'byte':
                return NbtObject;
            case 'compound':
                for (let key in NbtObject) {
                    if (NbtObject[key] != undefined)
                        result += (result == "" ? "" : ",") + warpKey(key) + ":" + this.ToString(NbtObject[key], true);
                }
                return "{" + result + "}";
            case 'list':
                for (let i in NbtObject) {
                    result += (result == "" ? "" : ",") + this.ToString(NbtObject[i]);
                }
                return "[" + result + "]";
            default:
                return JSON.stringify(NbtObject);
        }
    },
    ParseNBT: function (NbtString) {
        return NBTParser(NbtString)
    }
};

const typed = require("./typed.js");

module.exports = {
    NBTools,
    getNbtContent,
    getNbtType,
    warpKey,
    warpComponentValue,
    parse: NBTParser,
    parseTyped: typed.parseTyped,
    toSNBT: typed.toSNBT,
    toLegacy: typed.toLegacy,
    fromLegacy: typed.fromLegacy,
    isTypedNode: typed.isTypedNode
};
