// Compatibility facade over the spec-complete SNBT parser.
//
// Transformation modules and NBTools still consume the legacy shape (a tree of
// source-like scalar strings, booleans, arrays and plain objects). That shape is
// derived from the typed AST, so the two grammars are never parsed separately.

const { parseSnbtTyped } = require("./snbt-parser.js");
const { toLegacy } = require("./typed.js");

function NBTParser(str) {
    const text = String(str);
    if (text.trim() === "") return "";
    // The Translator uses this sentinel as a placeholder inside data paths; the
    // strict parser would reject it, but it never reaches user-visible SNBT.
    if (text === "##!##FLAG##!##") return text;
    return toLegacy(parseSnbtTyped(text));
}

module.exports = { NBTParser };
