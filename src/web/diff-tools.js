const { diffLines } = require("diff");

// Line-oriented wrapper around jsdiff. Each output segment is one line.
function ensureFinalNewline(text) {
    if (text === "") return "";
    return text.endsWith("\n") ? text : `${text}\n`;
}

function lineDiff(oldText, newText) {
    const before = ensureFinalNewline(oldText == null ? "" : String(oldText).replace(/\r/g, ""));
    const after = ensureFinalNewline(newText == null ? "" : String(newText).replace(/\r/g, ""));
    const parts = diffLines(before, after);
    const segments = [];

    for (const part of parts) {
        const type = part.added ? "added" : part.removed ? "removed" : "context";
        const lines = part.value.split("\n");
        if (lines.length > 0 && lines[lines.length - 1] === "") lines.pop();
        for (const line of lines) {
            segments.push({ type, text: line });
        }
    }

    return segments;
}

module.exports = { lineDiff };
