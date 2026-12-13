// Spec-complete SNBT parser shared by the CLI and the web console.
//
// The output is the typed AST described in GLOSSARY.md: every node is
// { type, value }, typed arrays hold raw numbers/BigInts, compounds hold child
// nodes keyed by name, and lists are heterogeneous. Parsed scalars keep their
// original lexeme in a non-enumerable `raw` property so the legacy NBTools
// adapter can reproduce the old string-shaped output without a second parser.

const MAX_DEPTH = 512;
const UNQUOTED_CHARS = /^[0-9A-Za-z._+\-]$/;
const WORD_START = /^[A-Za-z_]$/;
const HEX_DIGITS = /^[0-9A-Fa-f]+$/;

function isWhitespace(ch) {
    return ch === " " || ch === "\t" || ch === "\n" || ch === "\r";
}

function isDigit(ch) {
    return ch >= "0" && ch <= "9";
}

function isLetter(ch) {
    return (ch >= "A" && ch <= "Z") || (ch >= "a" && ch <= "z");
}

function isHexDigit(ch) {
    return isDigit(ch) || (ch >= "A" && ch <= "F") || (ch >= "a" && ch <= "f");
}

function isBinaryDigit(ch) {
    return ch === "0" || ch === "1";
}

function makeNode(type, value) {
    return { type, value };
}

function attachRaw(node, raw) {
    Object.defineProperty(node, "raw", {
        value: raw,
        enumerable: false,
        configurable: true,
        writable: false
    });
    return node;
}

function positionOf(text, offset) {
    let line = 1;
    let column = 1;
    for (let i = 0; i < offset && i < text.length; i++) {
        if (text[i] === "\n") {
            line++;
            column = 1;
        } else {
            column++;
        }
    }
    return { line, column };
}

function createParser(source) {
    const text = String(source);
    const len = text.length;
    let i = 0;

    function fail(message, at = i) {
        const { line, column } = positionOf(text, at);
        const error = new SyntaxError(`${message} at line ${line} column ${column} (offset ${at})`);
        error.offset = at;
        error.line = line;
        error.column = column;
        throw error;
    }

    function skipWhitespace() {
        while (i < len && isWhitespace(text[i])) i++;
    }

    function isTokenStop(ch) {
        return isWhitespace(ch) || ch === "," || ch === ":" || ch === "{" || ch === "}" ||
            ch === "[" || ch === "]" || ch === "(" || ch === ")" || ch === '"' ||
            ch === "'" || ch === "\\";
    }

    function isValueEnd(ch) {
        return isWhitespace(ch) || ch === "," || ch === ":" || ch === "}" || ch === "]" || ch === ")";
    }

    // Reads digits accepted by `predicate`. Underscores may separate digit
    // groups (including consecutive underscores, as in Mojang's official
    // example 1_2.3_4__5f) but a digit sequence may not start or end with one.
    function readDigits(predicate, what) {
        let sawDigit = false;
        let pendingSeparator = false;
        let digits = "";
        while (i < len) {
            const ch = text[i];
            if (predicate(ch)) {
                sawDigit = true;
                pendingSeparator = false;
                digits += ch;
                i++;
            } else if (ch === "_" && sawDigit) {
                pendingSeparator = true;
                i++;
            } else {
                break;
            }
        }
        if (pendingSeparator) {
            fail(`Digit separator "_" cannot end a ${what}`, i - 1);
        }
        return digits;
    }

    function readWordToken() {
        const start = i;
        while (i < len && !isTokenStop(text[i])) i++;
        const token = text.slice(start, i);
        for (let j = 0; j < token.length; j++) {
            if (!UNQUOTED_CHARS.test(token[j])) {
                fail(`Invalid character '${token[j]}' in unquoted string`, start + j);
            }
        }
        return token;
    }

    function parseQuotedString() {
        const start = i;
        const quote = text[i++];
        let value = "";
        while (i < len) {
            const ch = text[i];
            if (ch === quote) {
                i++;
                return attachRaw(makeNode("string", value), text.slice(start, i));
            }
            if (ch === "\\") {
                value += parseEscape();
            } else {
                value += ch;
                i++;
            }
        }
        fail("Unterminated string", start);
    }

    function readHexEscape(count) {
        const start = i;
        if (i + count > len) fail("Incomplete hexadecimal escape", start - 1);
        const digits = text.slice(i, i + count);
        if (!HEX_DIGITS.test(digits)) fail("Invalid hexadecimal escape", start);
        i += count;
        return digits;
    }

    function parseEscape() {
        const escapeStart = i;
        i++; // backslash
        if (i >= len) fail("Unterminated escape sequence", escapeStart);
        const ch = text[i++];
        switch (ch) {
            case "b": return "\b";
            case "f": return "\f";
            case "n": return "\n";
            case "r": return "\r";
            case "s": return " ";
            case "t": return "\t";
            case "\\": return "\\";
            case "'": return "'";
            case '"': return '"';
            case "x": return String.fromCharCode(parseInt(readHexEscape(2), 16));
            case "u": return String.fromCharCode(parseInt(readHexEscape(4), 16));
            case "U": {
                const codePoint = parseInt(readHexEscape(8), 16);
                if (codePoint > 0x10ffff) fail("Unicode escape is out of range", escapeStart);
                return String.fromCodePoint(codePoint);
            }
            case "N": {
                if (text[i] !== "{") fail('Expected "{" after \\N', i);
                i++;
                const nameStart = i;
                while (i < len && text[i] !== "}") {
                    if (!/[0-9A-Za-z \-]/.test(text[i])) {
                        fail("Invalid character in Unicode character name", i);
                    }
                    i++;
                }
                if (i >= len) fail("Unterminated Unicode character name", nameStart);
                const name = text.slice(nameStart, i);
                i++; // }
                if (name === "") fail("Empty Unicode character name", nameStart);
                const codePoint = require("./unicode-names.js").lookupUnicodeName(name);
                if (codePoint == null) fail(`Unknown Unicode character name "${name}"`, nameStart);
                return String.fromCodePoint(codePoint);
            }
            default:
                return fail(`Unknown escape sequence "\\${ch}"`, escapeStart);
        }
    }

    function parseWord(depth) {
        const token = readWordToken();
        if (token === "bool" || token === "uuid") {
            if (i < len && text[i] === "(") return parseOperation(token, depth);
        }
        const lower = token.toLowerCase();
        if (lower === "true" || lower === "false") {
            return attachRaw(makeNode("boolean", lower === "true"), token);
        }
        return attachRaw(makeNode("string", token), token);
    }

    function parseOperation(name, depth) {
        i++; // (
        skipWhitespace();
        if (i >= len) fail(`Unterminated ${name}() operation`);
        if (text[i] === ")") fail(`${name}() expects exactly one argument`);
        const argument = parseValue(depth);
        skipWhitespace();
        if (i < len && text[i] === ",") fail(`${name}() expects exactly one argument`);
        if (i >= len || text[i] !== ")") fail(`Expected ")" to close ${name}()`);
        i++;
        if (name === "bool") {
            switch (argument.type) {
                case "boolean":
                    return makeNode("boolean", argument.value);
                case "byte":
                case "short":
                case "int":
                case "float":
                case "double":
                    return makeNode("boolean", Number(argument.value) !== 0);
                case "long":
                    return makeNode("boolean", argument.value !== 0n);
                default:
                    fail(`bool() expects a boolean or number, got ${argument.type}`);
            }
        }
        if (argument.type !== "string") fail(`uuid() expects a string, got ${argument.type}`);
        const match = /^([0-9A-Fa-f]{8})-([0-9A-Fa-f]{4})-([0-9A-Fa-f]{4})-([0-9A-Fa-f]{4})-([0-9A-Fa-f]{12})$/.exec(argument.value);
        if (match == null) fail(`uuid() expects a hyphenated UUID string, got "${argument.value}"`);
        const groups = [
            match[1],
            match[2] + match[3],
            match[4] + match[5].slice(0, 4),
            match[5].slice(4)
        ];
        const values = groups.map((group) => {
            const value = parseInt(group, 16);
            return value > 0x7fffffff ? value - 0x100000000 : value;
        });
        return makeNode("int_array", values);
    }

    function parseNumber(expectedArrayType = null) {
        const start = i;
        let negative = false;
        if (text[i] === "+" || text[i] === "-") {
            negative = text[i] === "-";
            i++;
        }

        let radix = "decimal";
        let integerDigits = "";
        let hasFraction = false;
        let hasExponent = false;

        if (text[i] === "0" && (text[i + 1] === "x" || text[i + 1] === "X")) {
            radix = "hex";
            i += 2;
            integerDigits = readDigits(isHexDigit, "hex literal");
            if (integerDigits === "") fail("Hexadecimal numbers need at least one digit", i);
        } else if (text[i] === "0" && (text[i + 1] === "b" || text[i + 1] === "B") &&
            isBinaryDigit(text[i + 2])) {
            radix = "binary";
            i += 2;
            integerDigits = readDigits(isBinaryDigit, "binary literal");
            if (integerDigits === "") fail("Binary numbers need at least one digit", i);
        } else {
            integerDigits = readDigits(isDigit, "decimal literal");
            const integerStart = negative || text[start] === "+" ? start + 1 : start;
            if (integerDigits.length > 1 && text[integerStart] === "0") {
                fail("Decimal numbers cannot start with a leading zero", integerStart);
            }
            if (text[i] === ".") {
                hasFraction = true;
                i++;
                const fraction = readDigits(isDigit, "fraction");
                if (integerDigits === "" && fraction === "") {
                    fail("Expected digits around the decimal point", i - 1);
                }
            }
            if (text[i] === "e" || text[i] === "E") {
                hasExponent = true;
                i++;
                if (text[i] === "+" || text[i] === "-") i++;
                const exponent = readDigits(isDigit, "exponent");
                if (exponent === "") fail("Expected exponent digits", i);
            }
        }

        const suffixStart = i;
        while (i < len && isLetter(text[i])) i++;
        const suffix = text.slice(suffixStart, i).toLowerCase();
        if (i < len && !isValueEnd(text[i])) {
            fail(`Unexpected character '${text[i]}' after number`, i);
        }
        if (integerDigits === "" && !hasFraction && !hasExponent) {
            fail("Expected digits in numeric literal", start);
        }

        const integralSuffix = {
            "": null,
            b: "byte", sb: "byte", ub: "byte",
            s: "short", ss: "short", us: "short",
            i: "int", si: "int", ui: "int",
            l: "long", sl: "long", ul: "long"
        };
        const knownSuffix = Object.prototype.hasOwnProperty.call(integralSuffix, suffix) ||
            suffix === "f" || suffix === "d";
        if (!knownSuffix) {
            fail(`Unknown numeric suffix "${suffix}"`, suffixStart);
        }
        if ((radix === "hex" || radix === "binary") && (suffix === "f" || suffix === "d")) {
            fail("Hexadecimal and binary literals cannot be floats or doubles", start);
        }

        const integerType = integralSuffix[suffix];
        const isFloat = suffix === "f" || suffix === "d";
        if ((hasFraction || hasExponent) && integerType != null) {
            fail(`A ${integerType} cannot have a fractional part or exponent`, start);
        }
        if (expectedArrayType != null && suffix === "" && !hasFraction && !hasExponent) {
            // Inside a typed array a suffix-less integer is assumed to have the
            // array's element type, so [B;0xF0] is a byte and [L;4294967296] is
            // a long instead of an out-of-range int.
            const elementType = expectedArrayType === "byte_array" ? "byte" :
                expectedArrayType === "long_array" ? "long" : "int";
            return parseInteger(start, negative, radix, integerDigits, elementType, radix === "decimal");
        }

        if (!isFloat && integerType === null && !hasFraction && !hasExponent) {
            // Suffix-less integer: int. Decimal defaults to signed, hex/binary
            // to unsigned.
            return parseInteger(start, negative, radix, integerDigits, "int", radix === "decimal");
        }
        if (!isFloat && integerType != null) {
            const unsignedExplicit = suffix.startsWith("u");
            const signedExplicit = suffix.startsWith("s");
            const signed = signedExplicit ? true : unsignedExplicit ? false : radix === "decimal";
            return parseInteger(start, negative, radix, integerDigits, integerType, signed);
        }

        // Floats and doubles.
        let literal = text.slice(start, suffixStart).replace(/_/g, "");
        const value = Number(literal);
        if (Number.isNaN(value) || !Number.isFinite(value)) {
            fail(`Numeric literal "${text.slice(start, i)}" overflows or is not finite`, start);
        }
        if (suffix === "f") {
            const rounded = Math.fround(value);
            if (!Number.isFinite(rounded)) {
                fail(`Float literal "${text.slice(start, i)}" overflows`, start);
            }
            return attachRaw(makeNode("float", rounded), text.slice(start, i));
        }
        return attachRaw(makeNode("double", value), text.slice(start, i));
    }

    function parseInteger(start, negative, radix, digits, type, signed) {
        let magnitude;
        if (radix === "hex") magnitude = BigInt("0x" + digits);
        else if (radix === "binary") magnitude = BigInt("0b" + digits);
        else magnitude = BigInt(digits);
        let value = negative ? -magnitude : magnitude;

        const bits = type === "byte" ? 8 : type === "short" ? 16 : type === "int" ? 32 : 64;
        const signedMax = (1n << BigInt(bits - 1)) - 1n;
        const signedMin = -(1n << BigInt(bits - 1));
        const unsignedMax = (1n << BigInt(bits)) - 1n;

        if (signed) {
            if (value < signedMin || value > signedMax) {
                fail(`${type} value "${text.slice(start, i)}" is out of range`, start);
            }
        } else {
            if (value < 0n || value > unsignedMax) {
                fail(`${type} value "${text.slice(start, i)}" is out of range for an unsigned number`, start);
            }
            if (value > signedMax) value -= unsignedMax + 1n;
        }

        if (type === "long") {
            return attachRaw(makeNode("long", value), text.slice(start, i));
        }
        return attachRaw(makeNode(type, Number(value)), text.slice(start, i));
    }

    function parseKey() {
        if (text[i] === '"' || text[i] === "'") return parseQuotedString().value;
        if (!WORD_START.test(text[i])) fail("Expected a quoted or unquoted compound key", i);
        const token = readWordToken();
        const lower = token.toLowerCase();
        if (lower === "true" || lower === "false") {
            fail(`Compound key "${token}" must be quoted`, i - token.length);
        }
        return token;
    }

    function parseCompound(depth) {
        if (depth >= MAX_DEPTH) {
            fail(`Maximum SNBT nesting depth of ${MAX_DEPTH} exceeded`, i);
        }
        i++; // {
        const value = {};
        skipWhitespace();
        if (i < len && text[i] === "}") {
            i++;
            return makeNode("compound", value);
        }
        while (true) {
            skipWhitespace();
            if (i >= len) fail("Unterminated compound");
            const key = parseKey();
            skipWhitespace();
            if (i >= len || text[i] !== ":") fail('Expected ":" after compound key');
            i++;
            const child = parseValue(depth + 1);
            value[key] = child;
            skipWhitespace();
            if (i >= len) fail("Unterminated compound");
            if (text[i] === "}") {
                i++;
                break;
            }
            if (text[i] === ",") {
                i++;
                skipWhitespace();
                if (i < len && text[i] === "}") {
                    i++;
                    break;
                }
                continue;
            }
            fail('Expected "," or "}" in compound');
        }
        return makeNode("compound", value);
    }

    function coerceArrayElement(node, arrayType, at) {
        // Elements may use their own type or a smaller integer type; a wider
        // suffix is rejected even when the value would fit (for example
        // [I;1L] is invalid). Booleans are byte tags, so they fit every array.
        const allowed = arrayType === "byte_array"
            ? ["byte", "boolean"]
            : arrayType === "int_array"
                ? ["byte", "short", "int", "boolean"]
                : ["byte", "short", "int", "long", "boolean"];
        if (!allowed.includes(node.type)) {
            fail(`${arrayType} elements must be integers, got ${node.type}`, at);
        }
        const bits = arrayType === "byte_array" ? 8 : arrayType === "int_array" ? 32 : 64;
        const min = -(1n << BigInt(bits - 1));
        const max = (1n << BigInt(bits - 1)) - 1n;
        const value = node.type === "boolean"
            ? (node.value ? 1n : 0n)
            : (typeof node.value === "bigint" ? node.value : BigInt(node.value));
        if (value < min || value > max) {
            fail(`${value} is out of range for ${arrayType}`, at);
        }
        return arrayType === "long_array" ? value : Number(value);
    }

    function parseTypedArray(depth, marker) {
        i += 3; // [ X ;
        const arrayType = marker === "B" ? "byte_array" : marker === "I" ? "int_array" : "long_array";
        const values = [];
        skipWhitespace();
        if (i < len && text[i] === "]") {
            i++;
            return makeNode(arrayType, values);
        }
        while (true) {
            skipWhitespace();
            const elementStart = i;
            const element = parseValue(depth + 1, arrayType);
            values.push(coerceArrayElement(element, arrayType, elementStart));
            skipWhitespace();
            if (i >= len) fail(`Unterminated ${arrayType}`);
            if (text[i] === "]") {
                i++;
                break;
            }
            if (text[i] === ",") {
                i++;
                skipWhitespace();
                if (i < len && text[i] === "]") {
                    i++;
                    break;
                }
                continue;
            }
            fail(`Expected "," or "]" in ${arrayType}`);
        }
        return makeNode(arrayType, values);
    }

    function parseList(depth) {
        i++; // [
        const values = [];
        skipWhitespace();
        if (i < len && text[i] === "]") {
            i++;
            return makeNode("list", values);
        }
        while (true) {
            skipWhitespace();
            values.push(parseValue(depth + 1));
            skipWhitespace();
            if (i >= len) fail("Unterminated list");
            if (text[i] === "]") {
                i++;
                break;
            }
            if (text[i] === ",") {
                i++;
                skipWhitespace();
                if (i < len && text[i] === "]") {
                    i++;
                    break;
                }
                continue;
            }
            fail('Expected "," or "]" in list');
        }
        return makeNode("list", values);
    }

    function parseListOrArray(depth) {
        if (depth >= MAX_DEPTH) {
            fail(`Maximum SNBT nesting depth of ${MAX_DEPTH} exceeded`, i);
        }
        const marker = text[i + 1];
        if ((marker === "B" || marker === "I" || marker === "L") && text[i + 2] === ";") {
            return parseTypedArray(depth, marker);
        }
        return parseList(depth);
    }

    function parseValue(depth, expectedArrayType = null) {
        skipWhitespace();
        if (i >= len) fail("Unexpected end of SNBT");
        const ch = text[i];
        if (ch === "{") return parseCompound(depth);
        if (ch === "[") return parseListOrArray(depth);
        if (ch === '"' || ch === "'") return parseQuotedString();
        if (ch === "." || ch === "+" || ch === "-" || isDigit(ch)) return parseNumber(expectedArrayType);
        if (WORD_START.test(ch)) return parseWord(depth);
        return fail(`Unexpected character '${ch}' in SNBT`, i);
    }

    skipWhitespace();
    if (i >= len) fail("Unexpected end of SNBT: expected a value");
    const root = parseValue(0);
    skipWhitespace();
    if (i < len) fail(`Unexpected trailing content '${text[i]}' after the SNBT value`);
    return root;
}

function parseSnbtTyped(text) {
    return createParser(text);
}

module.exports = {
    parseSnbtTyped,
    parseSnbt: parseSnbtTyped,
    parse: parseSnbtTyped,
    MAX_DEPTH
};
