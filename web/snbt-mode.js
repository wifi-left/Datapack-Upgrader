// CodeMirror 5 mode for typed/untyped SNBT.
const CodeMirror = require("codemirror");

CodeMirror.defineMode("snbt", function () {
    return {
        token(stream) {
            if (stream.match(/^#.*/)) return "comment";

            if (stream.match(/^"(?:[^"\\]|\\.)*"?/)) return "string";
            if (stream.match(/^'(?:[^'\\]|\\.)*'?/)) return "string";

            if (stream.match(/^[+-]?(?:\d+|\d*\.\d+)(?:[eE][+-]?\d+)?[bBsSlLfFdD]?(?![\w.])/)) {
                return "number";
            }
            if (stream.match(/^(?:true|false)(?![\w])/)) return "atom";
            if (stream.match(/^[BIL];/)) return "bracket";
            if (stream.match(/^[A-Za-z_][\w.+-]*/)) return "keyword";

            stream.next();
            return null;
        }
    };
});

CodeMirror.defineMIME("text/x-snbt", "snbt");

module.exports = CodeMirror;
