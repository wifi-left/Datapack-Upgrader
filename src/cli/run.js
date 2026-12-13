const fs = require("fs");
const path = require("path");
const pkg = require("../../package.json");
const { Settings } = require("../io/settings.js");
const { upgraderVersions, defaultUpgraderVersion } = require("../registry.js");
const {
    translationModes,
    defaultTranslationMode
} = require("../transform/translate/registry.js");
const { parseArgs, HELP } = require("./args.js");
const { collect } = require("./interactive.js");
const { translateBinary } = require("../transform/translate/binary.js");
const { normalizeTranslateFormat } = require("../transform/translate/format.js");

function posix(value) {
    return value.split(path.sep).join("/");
}

function isInside(file, dir) {
    const resolvedFile = path.resolve(file);
    const resolvedDir = path.resolve(dir);
    return resolvedFile === resolvedDir || resolvedFile.startsWith(resolvedDir + path.sep);
}

function listFiles(dir) {
    const result = [];
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) result.push(...listFiles(full));
        else if (entry.isFile()) result.push(full);
    }
    return result;
}

function collectJobs(inputs, outputRoot, singleFileOutput = false, excludePath = null) {
    const outputAbs = path.resolve(outputRoot);
    const jobs = [];

    for (const input of inputs) {
        const inputAbs = path.resolve(input);
        const stat = fs.statSync(inputAbs);
        if (stat.isDirectory()) {
            const files = listFiles(inputAbs).sort();
            for (const file of files) {
                if (excludePath && isInside(file, excludePath)) continue;
                const relativePath = posix(path.relative(inputAbs, file));
                jobs.push({
                    input: file,
                    relativePath,
                    output: singleFileOutput
                        ? outputAbs
                        : path.join(outputAbs, relativePath)
                });
            }
        } else {
            const relativePath = path.basename(inputAbs);
            jobs.push({
                input: inputAbs,
                relativePath,
                output: singleFileOutput ? outputAbs : path.join(outputAbs, relativePath)
            });
        }
    }

    if (!singleFileOutput) {
        const seen = new Map();
        for (const job of jobs) {
            const key = path.resolve(job.output).toLowerCase();
            if (seen.has(key)) {
                throw new Error(`Output conflict: ${job.output} (from ${seen.get(key)} and ${job.input})`);
            }
            seen.set(key, job.input);
        }
    }
    return jobs;
}

function header(product) {
    return `##\n## ${product} v${pkg.version} by ${pkg.author}\n## If you encounter a problem, make an issue on ${pkg.homepage}\n## \n`;
}

function forEachCommand(input, callback) {
    const content = fs.readFileSync(input, "utf8").replace(/\r/g, "");
    const lines = content.split("\n");
    for (let j = 0; j < lines.length; j++) {
        let cmd = lines[j].trim();
        while (cmd.endsWith("\\")) {
            cmd = cmd.slice(0, -1);
            j++;
            if (j >= lines.length) throw new Error("Wrong '\\' at the end of the file.");
            cmd += lines[j].trim();
        }
        Settings.nowLine = j;
        Settings.nowFile = input;
        Settings.hasLog = false;
        callback(cmd, j);
    }
}

function transformMcfunction(input, transformCommand) {
    const output = [];
    forEachCommand(input, (cmd) => {
        output.push(transformCommand(cmd));
    });
    return output;
}

function resetWarnings() {
    Settings.warningMessages = "";
    Settings.warningMessagesRaw = "";
    Settings.hasLog = false;
}

function addWarning(message) {
    Settings.warningMessages += `\n## WARNING: ${message}`;
    Settings.warningMessagesRaw += `## WARNING: ${message}\r\n`;
}

function withWarningSink(outputFilePath, callback) {
    const previousFile = Settings.OutputFile;
    const previousPath = Settings.OutputFilePath;
    Settings.OutputFile = { write() {} };
    Settings.OutputFilePath = outputFilePath;
    try {
        callback();
    } finally {
        Settings.OutputFile = previousFile;
        Settings.OutputFilePath = previousPath;
    }
}

function printWarnings() {
    if (Settings.warningMessages.trim() === "") return;
    const count = Settings.warningMessages.split("\n").length - 1;
    console.log(Settings.warningMessages + `\nTotal: ${count} Warnings/Errors`);
}

function writeLog(dir, name) {
    const logPath = path.join(dir, name);
    fs.mkdirSync(path.dirname(logPath), { recursive: true });
    fs.writeFileSync(logPath, Settings.warningMessagesRaw);
}

function runInlineUpgrade(version, commandText) {
    resetWarnings();
    Settings.OutputFile = null;
    const lines = String(commandText).split("\\n");
    for (const line of lines) console.log(version.transformCommand(line));
    printWarnings();
}

function upgradeOne(job, version, force) {
    const output = job.output;
    if (fs.existsSync(output) && !force) {
        addWarning(`File ${output} already exists. Skip it. Use --force to overwrite.`);
        return;
    }
    fs.mkdirSync(path.dirname(output), { recursive: true });

    const ext = path.extname(job.input).toLowerCase();
    try {
        if (ext === ".mcfunction") {
            withWarningSink(output, () => {
                const lines = transformMcfunction(job.input, version.transformCommand);
                fs.writeFileSync(output, header("Datapack Upgrader") + lines.join("\n") + "\n");
            });
        } else if (ext === ".json") {
            withWarningSink(output, () => {
                const content = fs.readFileSync(job.input, "utf8");
                const transformed = version.transformJSON
                    ? version.transformJSON(content)
                    : content;
                fs.writeFileSync(output, transformed == null ? content : transformed);
            });
        } else {
            fs.copyFileSync(job.input, output);
        }
    } catch (e) {
        addWarning(`Reading file failed: ${job.input}: ${e.message}`);
    }
    console.log(`Upgraded: ${job.input} -> ${output}`);
}

function runUpgrade(options) {
    const version = upgraderVersions[options.from || defaultUpgraderVersion];
    if (!version) {
        throw new Error(
            `Unknown source version '${options.from}'. Supported: ${Object.keys(upgraderVersions).join(", ")}`
        );
    }
    if (options.command) {
        runInlineUpgrade(version, options.command);
        return 0;
    }
    if (options.inputs.length === 0) throw new Error("upgrade requires at least one -i/--input");
    if (!options.output) throw new Error("upgrade requires -o/--output");

    resetWarnings();
    const outputRoot = path.resolve(options.output);
    fs.mkdirSync(outputRoot, { recursive: true });
    const jobs = collectJobs(options.inputs, outputRoot, false, outputRoot);
    for (const job of jobs) upgradeOne(job, version, options.force);
    writeLog(outputRoot, "datapack_updater.log");
    printWarnings();
    return 0;
}

function runGet(options, mode) {
    const output = path.resolve(options.output);
    if (fs.existsSync(output) && !options.force) {
        addWarning(`File ${output} already exists. Skip it. Use --force to overwrite.`);
        printWarnings();
        return 0;
    }
    fs.mkdirSync(path.dirname(output), { recursive: true });

    const jobs = collectJobs(options.inputs, output, true, output);
    const chunks = [];
    const previousFile = Settings.OutputFile;
    const previousPath = Settings.OutputFilePath;
    Settings.OutputFile = {
        write(chunk) {
            chunks.push(String(chunk));
        }
    };
    Settings.OutputFilePath = output;

    try {
        for (const job of jobs) {
            const ext = path.extname(job.input).toLowerCase();
            if (ext === ".mcfunction") {
                Settings.relativeFilePath = job.relativePath;
                forEachCommand(job.input, (cmd) => {
                    mode.transformCommand(cmd);
                });
                console.log(`Extracted: ${job.input}`);
            } else if (ext === ".json" && mode.transformJSON) {
                Settings.relativeFilePath = job.relativePath;
                const content = fs.readFileSync(job.input, "utf8");
                mode.transformJSON(content);
                console.log(`Extracted: ${job.input}`);
            } else {
                addWarning(`Skipping unsupported file for get mode: ${job.input}`);
            }
        }
    } finally {
        Settings.OutputFile = previousFile;
        Settings.OutputFilePath = previousPath;
    }

    fs.writeFileSync(output, chunks.join(""));
    printWarnings();
    return 0;
}

function translateOne(job, mode, options) {
    const output = job.output;
    if (fs.existsSync(output) && !options.force) {
        addWarning(`File ${output} already exists. Skip it. Use --force to overwrite.`);
        return;
    }
    fs.mkdirSync(path.dirname(output), { recursive: true });

    const ext = path.extname(job.input).toLowerCase();
    try {
        Settings.relativeFilePath = job.relativePath;
        if (ext === ".mcfunction") {
            withWarningSink(output, () => {
                const lines = transformMcfunction(job.input, mode.transformCommand);
                fs.writeFileSync(output, header("Datapack Translator") + lines.join("\n") + "\n");
            });
        } else if (ext === ".json") {
            withWarningSink(output, () => {
                const content = fs.readFileSync(job.input, "utf8");
                const transformed = mode.transformJSON ? mode.transformJSON(content) : content;
                fs.writeFileSync(output, transformed == null ? content : transformed);
            });
        } else if (options.binary && [".dat", ".nbt", ".mca"].includes(ext)) {
            withWarningSink(output, () => {
                translateBinary(job.input, output);
            });
        } else {
            fs.copyFileSync(job.input, output);
        }
    } catch (e) {
        addWarning(`Reading file failed: ${job.input}: ${e.message}`);
    }
    console.log(`Translated: ${job.input} -> ${output}`);
}

function parseTemplateLines(text) {
    const map = {};
    for (const rawLine of String(text).replace(/\r/g, "").split("\n")) {
        const line = rawLine.trim();
        if (line === "" || line.startsWith("#")) continue;
        const match = /^("(?:\\.|[^"\\])*")=(.*)$/.exec(line);
        if (match == null) continue;
        const translation = match[2];
        if (translation === "") continue;
        let original;
        try {
            original = JSON.parse(match[1]);
        } catch (e) {
            continue;
        }
        map[String(original)] = translation;
    }
    return map;
}

function readApplyData(file) {
    if (!file) throw new Error("translate apply requires -l/--lang");
    const langPath = path.resolve(file);
    let text;
    try {
        text = fs.readFileSync(langPath, "utf8");
    } catch (e) {
        throw new Error(`Reading apply input failed: ${e.message}`);
    }
    const trimmed = text.trim();
    if (trimmed.startsWith("{")) {
        let map;
        try {
            map = JSON.parse(trimmed);
        } catch (e) {
            throw new Error(`Invalid language JSON: ${e.message}`);
        }
        if (map == null || typeof map !== "object" || Array.isArray(map)) {
            throw new Error("Language JSON must be an object");
        }
        return { lang: map, textMap: null };
    }
    const textMap = parseTemplateLines(text);
    if (Object.keys(textMap).length === 0) {
        throw new Error("No translated template lines found in the apply input");
    }
    return { lang: null, textMap };
}

function runApply(options, mode) {
    const data = readApplyData(options.lang);
    resetWarnings();
    const outputRoot = path.resolve(options.output);
    fs.mkdirSync(outputRoot, { recursive: true });
    Settings.result = data.lang || {};
    Settings.applyTextMap = data.textMap;
    Settings.noRepeat = false;

    const jobs = collectJobs(options.inputs, outputRoot, false, outputRoot);
    for (const job of jobs) translateOne(job, mode, options);

    writeLog(outputRoot, "datapack_translator.log");
    printWarnings();
    return 0;
}

function runReskey(options, mode) {
    if (!options.lang) throw new Error("translate reskey requires -l/--lang");

    resetWarnings();
    const outputRoot = path.resolve(options.output);
    fs.mkdirSync(outputRoot, { recursive: true });
    Settings.result = {};
    Settings.noRepeat = !!options.noRepeat;

    const jobs = collectJobs(options.inputs, outputRoot, false, outputRoot);
    for (const job of jobs) translateOne(job, mode, options);

    const lang = path.resolve(options.lang);
    fs.mkdirSync(path.dirname(lang), { recursive: true });
    fs.writeFileSync(lang, JSON.stringify(Settings.result, null, 4));

    writeLog(outputRoot, "datapack_translator.log");
    printWarnings();
    return 0;
}

function runInlineTranslate(mode, options) {
    resetWarnings();
    if (mode.id === "apply") {
        const data = readApplyData(options.lang);
        Settings.result = data.lang || {};
        Settings.applyTextMap = data.textMap;
    } else {
        Settings.result = {};
        Settings.applyTextMap = null;
    }
    Settings.relativeFilePath = "command";
    Settings.OutputFile = null;

    const lines = String(options.command).split("\\n");
    for (const line of lines) {
        const output = mode.transformCommand(line);
        if (mode.id !== "get") console.log(output);
    }

    if (mode.id === "reskey") {
        if (options.lang) {
            const lang = path.resolve(options.lang);
            fs.mkdirSync(path.dirname(lang), { recursive: true });
            fs.writeFileSync(lang, JSON.stringify(Settings.result, null, 4));
        } else {
            console.log(JSON.stringify(Settings.result, null, 4));
        }
    }
    printWarnings();
}

function runTranslate(options) {
    const format = normalizeTranslateFormat(options.format);
    Settings.translateFormat = format;
    const mode = translationModes[options.mode || defaultTranslationMode];
    if (!mode) {
        throw new Error(
            `Unknown translate mode '${options.mode}'. Supported: ${Object.keys(translationModes).join(", ")}`
        );
    }
    if (mode.notImplemented) {
        console.error(`Translate mode '${mode.id}' is not implemented yet.`);
        return 2;
    }
    if (options.command) {
        runInlineTranslate(mode, options);
        return 0;
    }
    if (options.inputs.length === 0) throw new Error("translate requires at least one -i/--input");
    if (!options.output) throw new Error("translate requires -o/--output");

    if (mode.id === "get") return runGet(options, mode);
    if (mode.id === "apply") return runApply(options, mode);
    return runReskey(options, mode);
}

function main(argv) {
    let parsed;
    try {
        parsed = parseArgs(argv);
    } catch (e) {
        console.error(`Error: ${e.message}`);
        return 1;
    }

    if (parsed.action === "help") {
        console.log(HELP);
        return 0;
    }

    let { action, options } = parsed;
    if (options.interactive || action === "interactive") {
        try {
            ({ action, options } = collect(parsed));
        } catch (e) {
            console.error(`Error: ${e.message}`);
            return 1;
        }
    }

    Settings.debugMode = !!options.debug;
    Settings.noWarnings = !!options.noWarnings;

    try {
        if (action === "upgrade") return runUpgrade(options);
        if (action === "translate") return runTranslate(options);
        console.error(`Unknown command: ${action}`);
        return 1;
    } catch (e) {
        console.error(`Error: ${e.message}`);
        if (Settings.debugMode) console.error(e.stack);
        return 1;
    }
}

module.exports = { main };
