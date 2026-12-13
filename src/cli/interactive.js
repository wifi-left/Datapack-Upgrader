const readline = require("readline-sync");

function ask(text, fallback) {
    const suffix = fallback != null && fallback !== "" ? ` (${fallback})` : "";
    const answer = readline.question(`${text}${suffix}: `).trim();
    return answer === "" ? fallback : answer;
}

function askBool(text, fallback) {
    const answer = ask(`${text} (y/n)`, fallback ? "y" : "n").toLowerCase();
    return answer === "y" || answer === "yes";
}

function askList(text, fallback = []) {
    const answer = ask(text, fallback.join(","));
    if (!answer) return fallback;
    return answer.split(",").map((part) => part.trim()).filter(Boolean);
}

function collect(parsed) {
    const options = parsed.options || {};
    let action = parsed.action;
    if (action !== "upgrade" && action !== "translate") {
        action = ask("Tool (upgrade/translate)", "upgrade");
    }

    if (action === "upgrade") {
        options.from = options.from || ask("Source profile (1.20.4/1.21.4)", "1.20.4");
        options.inputs = options.inputs.length
            ? options.inputs
            : askList("Input files/folders (comma separated)");
        options.output = options.output || ask("Output folder");
        options.force = options.force || askBool("Overwrite existing output?", false);
        return { action, options };
    }

    options.mode = options.mode || ask("Translate mode (get/reskey/apply)", "reskey");
    options.format = options.format || ask("Text format (modern/legacy)", "modern");
    options.inputs = options.inputs.length
        ? options.inputs
        : askList("Input files/folders (comma separated)");
    options.output = options.output || ask(
        options.mode === "get" ? "Template output file" : "Output folder"
    );
    if (options.mode === "reskey") {
        options.lang = options.lang || ask("Language JSON output", "lang.json");
    } else if (options.mode === "apply") {
        options.lang = options.lang || ask("Language JSON input", "lang.json");
    }
    options.binary = options.binary || askBool("Process .dat/.nbt/.mca files?", false);
    options.noRepeat = options.noRepeat || askBool("Deduplicate keys?", false);
    return { action, options };
}

module.exports = { collect };
