const translation_getkey = require("./translation_getkey.js");
const translation_reskey = require("./translation_reskey.js");
const translation_applykey = require("./translation_applykey.js");

const translationModes = {
    get: {
        id: "get",
        label: "extract player-visible text into \"<text>=\" templates",
        transformCommand: translation_getkey.transformCommand,
        transformJSON: translation_getkey.transformJSON
    },
    reskey: {
        id: "reskey",
        label: "replace player-visible text with generated keys",
        transformCommand: translation_reskey.transformCommand,
        transformJSON: translation_reskey.transformJSON
    },
    apply: {
        id: "apply",
        label: "apply a language file to keyed text",
        transformCommand: translation_applykey.transformCommand,
        transformJSON: translation_applykey.transformJSON
    }
};

const defaultTranslationMode = "reskey";

module.exports = { translationModes, defaultTranslationMode };
