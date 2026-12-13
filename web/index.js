const CodeMirror = require("codemirror");
require("codemirror/mode/javascript/javascript.js");
require("./snbt-mode.js");
const packageInfo = require("./package.json");
const chestNbtTool = require("./tools/chestdatatoitemcmd/utils.js");
const { upgradeText, upgradeFile } = require("./src/web/upgrade.js");
const {
    translateText,
    translateFiles,
    isBinaryName
} = require("./src/web/translate.js");
const snbt = require("./src/web/snbt-tools.js");
const { upgradePackMeta } = require("./src/web/pack-meta.js");
const { legacyTextToModern, modernTextToLegacy } = require("./src/web/text-components.js");
const { lineDiff } = require("./src/web/diff-tools.js");
const { t, detectLanguage, saveLanguage } = require("./src/web/i18n.js");
const filesApi = require("./src/web/files.js");
const { createTreeView } = require("./tree-view.js");
const { createDialogDesigner } = require("./dialog-designer.js");

let lang = detectLanguage();
const $ = (id) => document.getElementById(id);

function tr(key, params) {
    return t(key, lang, params);
}

function element(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text != null) node.textContent = text;
    return node;
}

function buttonElement(text, handler, className) {
    const node = element("button", className, text);
    node.type = "button";
    node.addEventListener("click", handler);
    return node;
}

function extensionOf(name) {
    const base = String(name || "").split(/[\\/]/).pop() || "";
    const dot = base.lastIndexOf(".");
    return dot >= 0 ? base.slice(dot).toLowerCase() : "";
}

function stripExtension(name) {
    const base = String(name || "").split(/[\\/]/).pop() || "output";
    const dot = base.lastIndexOf(".");
    return dot > 0 ? base.slice(0, dot) : base;
}

function displayText(output) {
    if (Array.isArray(output)) return output.join("\n");
    return output == null ? "" : String(output);
}

function fileText(output) {
    if (Array.isArray(output)) return output.length > 0 ? `${output.join("\n")}\n` : "";
    return output == null ? "" : String(output);
}

function resultDownloadName(result) {
    const name = result.name || "";
    if (/\.(mcfunction|json)$/i.test(name)) return name;
    return `${stripExtension(name)}${result.isJson ? ".json" : ".mcfunction"}`;
}

// ---------- status, toast, clipboard, downloads ----------

let toastTimer = null;

function toast(message, isError = false) {
    const node = $("toast");
    node.textContent = message;
    node.classList.toggle("error", Boolean(isError));
    node.classList.add("visible");
    if (toastTimer != null) clearTimeout(toastTimer);
    toastTimer = setTimeout(() => node.classList.remove("visible"), 2800);
}

function setStatus(target, message, tone) {
    const node = typeof target === "string" ? $(target) : target;
    if (node == null) return;
    node.textContent = message || "";
    node.classList.remove("error", "ok");
    if (tone === "error") node.classList.add("error");
    else if (tone === "ok") node.classList.add("ok");
}

function fallbackCopy(text) {
    const area = document.createElement("textarea");
    area.value = text;
    area.style.position = "fixed";
    area.style.opacity = "0";
    document.body.appendChild(area);
    area.select();
    try {
        document.execCommand("copy");
    } finally {
        area.remove();
    }
}

async function copyText(text) {
    const value = text == null ? "" : String(text);
    if (value === "") {
        toast(tr("common.noOutput"));
        return;
    }
    try {
        if (navigator.clipboard && typeof navigator.clipboard.writeText === "function") {
            await navigator.clipboard.writeText(value);
        } else {
            fallbackCopy(value);
        }
        toast(tr("common.copied"));
    } catch (e) {
        try {
            fallbackCopy(value);
            toast(tr("common.copied"));
        } catch (fallbackError) {
            toast(tr("common.copyFailed", { message: e.message || e }), true);
        }
    }
}

function downloadTextFile(name, text, mime) {
    try {
        filesApi.downloadText(name, text, mime);
    } catch (e) {
        toast(tr("common.downloadFailed", { message: e.message || e }), true);
    }
}

function downloadBinaryFile(name, bytes, mime) {
    try {
        filesApi.downloadBytes(name, bytes, mime);
    } catch (e) {
        toast(tr("common.downloadFailed", { message: e.message || e }), true);
    }
}

// ---------- CodeMirror editors ----------

function createEditor(id, mode) {
    const textarea = $(id);
    const cm = CodeMirror.fromTextArea(textarea, {
        lineNumbers: true,
        lineWrapping: true,
        mode: mode || null,
        indentUnit: 4,
        tabSize: 4,
        placeholder: textarea.dataset.i18nPlaceholder ? tr(textarea.dataset.i18nPlaceholder) : ""
    });
    return cm;
}

const upgradeEditor = createEditor("upgrade-editor", null);
const translateEditor = createEditor("translate-editor", null);
const snbtEditor = createEditor("snbt-editor", "snbt");
const jsonSnbtEditor = createEditor("json-snbt", "snbt");
const jsonJsonEditor = createEditor("json-json", { name: "javascript", json: true });
const toolsEditor = createEditor("tools-editor", "snbt");
const packEditor = createEditor("pack-editor", { name: "javascript", json: true });
const componentsEditor = createEditor("components-editor", "snbt");
const translateApplyEditor = createEditor("translate-apply-language", { name: "javascript", json: true });
const dialogJsonEditor = createEditor("dialog-json", { name: "javascript", json: true });

const treeView = createTreeView($("snbt-tree"), {
    translate: (key) => tr(key),
    onError: (message) => setStatus("snbt-status", message, "error"),
    onChange: () => {}
});

const dialogDesigner = createDialogDesigner({
    tr,
    element,
    buttonElement,
    editor: dialogJsonEditor,
    toast,
    copyText,
    downloadTextFile,
    readFileAsText: filesApi.readFileAsText
});

// ---------- i18n ----------

function updateEditorPlaceholders() {
    upgradeEditor.setOption("placeholder", tr("upgrade.inputPlaceholder"));
    translateEditor.setOption("placeholder", tr("translate.inputPlaceholder"));
    translateApplyEditor.setOption("placeholder", tr("translate.applyPlaceholder"));
    snbtEditor.setOption("placeholder", tr("snbt.editorPlaceholder"));
    toolsEditor.setOption("placeholder", tr("tools.chestPlaceholder"));
    packEditor.setOption("placeholder", tr("tools.packPlaceholder"));
    componentsEditor.setOption("placeholder", tr("tools.componentsPlaceholder"));
    dialogJsonEditor.setOption("placeholder", tr("tools.dialogJsonPlaceholder"));
}

function updateDynamicLabels() {
    const gzip = document.querySelector('input[name="snbt-gzip"]:checked').value === "gzip";
    $("snbt-export-binary").textContent = tr(gzip ? "snbt.exportDat" : "snbt.exportNbt");
    updateTranslateHint();
    updateJsonHint();
}

function translateMode() {
    return $("translate-mode").value;
}

function updateTranslateHint() {
    const mode = translateMode();
    const key = mode === "get"
        ? "translate.hintGet"
        : (mode === "apply" ? "translate.hintApply" : "translate.hintReskey");
    $("translate-hint").textContent = tr(key);
    $("translate-apply-panel").classList.toggle("hidden", mode !== "apply");
    if (mode !== "reskey") $("translate-language-panel").classList.add("hidden");
    else if (translateState.languageJson !== "") $("translate-language-panel").classList.remove("hidden");
}

function parseApplyTemplateLines(text) {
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

function parseApplyData() {
    const text = translateApplyEditor.getValue().trim();
    if (text === "") throw new Error(tr("translate.applyMissing"));
    if (text.startsWith("{")) {
        let parsed;
        try {
            parsed = JSON.parse(text);
        } catch (e) {
            throw new Error(tr("translate.applyInvalid", { message: e.message }));
        }
        if (parsed == null || typeof parsed !== "object" || Array.isArray(parsed)) {
            throw new Error(tr("translate.applyInvalid", { message: "must be an object" }));
        }
        return { lang: parsed, textMap: null };
    }
    const textMap = parseApplyTemplateLines(text);
    if (Object.keys(textMap).length === 0) {
        throw new Error(tr("translate.applyInvalid", {
            message: "no translated template lines"
        }));
    }
    return { lang: null, textMap };
}

function translateFormat() {
    return $("translate-format").value;
}

function saveTranslateFormat(format) {
    try {
        localStorage.setItem("dpu.translateFormat", format);
    } catch (e) {
        // storage may be unavailable; the selector still works for this page
    }
}

function restoreTranslateFormat() {
    let format = "modern";
    try {
        const saved = localStorage.getItem("dpu.translateFormat");
        if (saved === "legacy" || saved === "modern") format = saved;
    } catch (e) {
        // keep the default
    }
    $("translate-format").value = format;
}

function jsonMode() {
    return document.querySelector('input[name="json-mode"]:checked').value;
}

function updateJsonHint() {
    const hint = $("json-mode-hint");
    const plain = jsonMode() === "plain";
    hint.textContent = tr(plain ? "json.lossyWarning" : "json.typedHint");
    hint.classList.toggle("warning-text", plain);
}

function applyLanguage(next) {
    lang = saveLanguage(next);
    $("language-select").value = lang;
    document.documentElement.lang = lang === "zh" ? "zh-CN" : "en";
    document.title = tr("app.title");
    document.querySelectorAll("[data-i18n]").forEach((node) => {
        node.textContent = tr(node.dataset.i18n);
    });
    document.querySelectorAll("[data-i18n-placeholder]").forEach((node) => {
        node.placeholder = tr(node.dataset.i18nPlaceholder);
    });
    updateEditorPlaceholders();
    updateDynamicLabels();
    treeView.render();
    if (dialogDesigner != null) dialogDesigner.refresh();
    renderUpgradeResults();
    renderTranslateResults();
}

function renderPackageInfo() {
    const host = $("package-info");
    host.textContent = `v${packageInfo.version} by ${packageInfo.author} · `;
    const link = element("a", null, "GitHub");
    link.href = packageInfo.homepage;
    link.target = "_blank";
    link.rel = "noopener";
    host.appendChild(link);
}

// ---------- tabs ----------

function refreshEditors(list) {
    list.forEach((editor) => setTimeout(() => editor.refresh(), 0));
}

const tabEditors = {
    upgrade: [upgradeEditor],
    translate: [translateEditor, translateApplyEditor],
    snbt: [snbtEditor, jsonSnbtEditor, jsonJsonEditor],
    tools: [toolsEditor, packEditor, componentsEditor, dialogJsonEditor]
};

function activateTab(name) {
    document.querySelectorAll(".tab-button").forEach((node) => {
        node.classList.toggle("active", node.dataset.tab === name);
    });
    document.querySelectorAll("[data-panel]").forEach((node) => {
        node.classList.toggle("active", node.dataset.panel === name);
    });
    refreshEditors(tabEditors[name] || []);
}

function activateSnbtTab(name) {
    document.querySelectorAll(".subtab-button").forEach((node) => {
        node.classList.toggle("active", node.dataset.snbtTab === name);
    });
    document.querySelectorAll("[data-snbt-panel]").forEach((node) => {
        node.classList.toggle("active", node.dataset.snbtPanel === name);
    });
    if (name === "editor") refreshEditors([snbtEditor]);
    else refreshEditors([jsonSnbtEditor, jsonJsonEditor]);
}

// ---------- drag and drop ----------

function bindDrop(host, handler) {
    host.addEventListener("dragover", (event) => {
        event.preventDefault();
        host.classList.add("drop-active");
    });
    host.addEventListener("dragleave", (event) => {
        if (!host.contains(event.relatedTarget)) host.classList.remove("drop-active");
    });
    host.addEventListener("drop", async (event) => {
        event.preventDefault();
        host.classList.remove("drop-active");
        const files = Array.from(event.dataTransfer.files || []);
        if (files.length > 0) await handler(files);
    });
}

// ---------- Upgrade tab ----------

const upgradeState = {
    files: [],
    results: [],
    inputDir: null,
    outputDir: null
};

function renderUpgradeResults() {
    const host = $("upgrade-results");
    host.textContent = "";
    const showDiff = $("upgrade-diff-toggle").checked;

    for (const result of upgradeState.results) {
        const card = element("div", "result-card");
        const head = element("div", "result-head");
        head.appendChild(element("strong", null, result.name));
        if (result.isJson) head.appendChild(element("span", "badge", "JSON"));
        if (result.error) head.appendChild(element("span", "badge error", tr("common.error")));
        head.appendChild(buttonElement(tr("common.copy"), () => copyText(result.output || "")));
        head.appendChild(buttonElement(tr("common.download"), () => {
            downloadTextFile(resultDownloadName(result), result.output || "");
        }));
        card.appendChild(head);

        if (result.error) {
            card.appendChild(element("pre", "output-block error", result.error));
        } else if (!result.output) {
            card.appendChild(element("pre", "output-block", tr("common.noOutput")));
        } else {
            card.appendChild(element("pre", "output-block", result.output));
        }

        if (showDiff && !result.error) {
            const diffHost = element("div", "diff-block");
            for (const segment of lineDiff(result.input || "", result.output || "")) {
                const prefix = segment.type === "added" ? "+ " :
                    segment.type === "removed" ? "- " : "  ";
                diffHost.appendChild(element("div", `diff-line ${segment.type}`, `${prefix}${segment.text}`));
            }
            card.appendChild(diffHost);
        }

        if (result.rawWarnings && result.rawWarnings.trim()) {
            card.appendChild(element("pre", "warnings-block card", result.rawWarnings.trim()));
        }
        host.appendChild(card);
    }
}

function renderUpgradeSkipped(skipped) {
    const host = $("upgrade-warnings");
    if (skipped == null || skipped.length === 0) {
        host.textContent = "";
        return;
    }
    host.textContent = `${tr("common.skipped")}:\n${skipped.join("\n")}`;
}

async function loadUpgradeFiles(fileList) {
    const entries = [];
    const rejected = [];
    for (const file of fileList) {
        const ext = extensionOf(file.name);
        if (![".mcfunction", ".json", ".txt"].includes(ext)) {
            rejected.push(file.name);
            continue;
        }
        try {
            entries.push({ name: file.name, content: await filesApi.readFileAsText(file) });
        } catch (e) {
            rejected.push(file.name);
        }
    }
    upgradeState.files = entries;
    if (entries.length > 0) upgradeEditor.setValue(entries[0].content);
    let message = tr("status.loadedFiles", { count: entries.length });
    if (rejected.length > 0) message += ` (${rejected.join(", ")})`;
    setStatus("upgrade-status", message, entries.length === 0 && rejected.length > 0 ? "error" : null);
}

function processUpgrade() {
    const profileId = $("upgrade-version").value;
    let jobs;

    if (upgradeState.files.length > 0) {
        jobs = upgradeState.files.map((file) => ({
            name: file.name,
            content: upgradeState.files.length === 1 ? upgradeEditor.getValue() : file.content
        }));
    } else {
        const content = upgradeEditor.getValue();
        if (!content.trim()) {
            setStatus("upgrade-status", tr("upgrade.noInput"), "error");
            return;
        }
        jobs = [{ name: "inline.mcfunction", content }];
    }

    upgradeState.results = [];
    for (const job of jobs) {
        try {
            const result = upgradeFile(job.name, job.content, profileId);
            upgradeState.results.push({ name: job.name, input: job.content, ...result });
        } catch (e) {
            upgradeState.results.push({ name: job.name, input: job.content, output: "", error: e.message });
        }
    }

    renderUpgradeResults();
    renderUpgradeSkipped([]);
    const failures = upgradeState.results.filter((item) => item.error).length;
    setStatus(
        "upgrade-status",
        tr("upgrade.done", { count: jobs.length }) + (failures > 0 ? ` — ${failures} ${tr("common.error")}` : ""),
        failures > 0 ? "error" : "ok"
    );
}

async function pickFolder(onPicked) {
    try {
        const dir = await filesApi.pickDirectory();
        onPicked(dir);
    } catch (e) {
        if (e.name !== "AbortError") toast(e.message || String(e), true);
    }
}

async function processUpgradeFolder() {
    const profileId = $("upgrade-version").value;
    if (upgradeState.inputDir == null) {
        setStatus("upgrade-status", tr("status.folderNoInput"), "error");
        return;
    }
    if (upgradeState.outputDir == null) {
        setStatus("upgrade-status", tr("status.folderNoOutput"), "error");
        return;
    }
    if (await filesApi.isSameDirectory(upgradeState.inputDir, upgradeState.outputDir)) {
        setStatus("upgrade-status", tr("status.folderSame"), "error");
        return;
    }

    const skipped = [];
    let written = 0;
    try {
        const entries = await filesApi.listFilesInDirectory(upgradeState.inputDir);
        for (const entry of entries) {
            const ext = extensionOf(entry.path);
            if (ext !== ".mcfunction" && ext !== ".json") {
                skipped.push(entry.path);
                continue;
            }
            try {
                const content = await filesApi.readFileHandleText(entry.handle);
                const result = upgradeFile(entry.path, content, profileId);
                await filesApi.writeTextFile(upgradeState.outputDir, entry.path, result.output);
                written += 1;
            } catch (e) {
                skipped.push(entry.path);
            }
        }
        renderUpgradeSkipped(skipped);
        setStatus(
            "upgrade-status",
            `${tr("status.folderDone", { count: written })} ${tr("status.folderSkipped", { count: skipped.length })}`,
            "ok"
        );
    } catch (e) {
        setStatus("upgrade-status", e.message || String(e), "error");
    }
}

// ---------- Translate tab ----------

const translateState = {
    files: [],
    results: [],
    languageJson: "",
    inputDir: null,
    outputDir: null
};

function renderTranslateResults() {
    const host = $("translate-results");
    host.textContent = "";
    for (const result of translateState.results) {
        const card = element("div", "result-card");
        const head = element("div", "result-head");
        head.appendChild(element("strong", null, result.name));
        if (result.isJson) head.appendChild(element("span", "badge", "JSON"));
        head.appendChild(buttonElement(tr("common.copy"), () => copyText(displayText(result.output))));
        head.appendChild(buttonElement(tr("common.download"), () => {
            downloadTextFile(resultDownloadName(result), fileText(result.output));
        }));
        card.appendChild(head);

        const output = displayText(result.output);
        card.appendChild(output
            ? element("pre", "output-block", output)
            : element("pre", "output-block", tr("common.noOutput")));

        if (result.rawWarnings && result.rawWarnings.trim()) {
            card.appendChild(element("pre", "warnings-block card", result.rawWarnings.trim()));
        }
        host.appendChild(card);
    }
}

function renderLanguage(languageResult) {
    translateState.languageJson = languageResult != null
        ? JSON.stringify(languageResult, null, 4)
        : "";
    $("translate-language").textContent = translateState.languageJson;
    $("translate-language-panel").classList.toggle("hidden", translateState.languageJson === "");
}

function renderTranslateWarnings(lines) {
    $("translate-warnings").textContent = lines.filter(Boolean).join("\n\n");
}

async function loadTranslateFiles(fileList) {
    const entries = [];
    const problems = [];
    for (const file of fileList) {
        if (isBinaryName(file.name)) {
            problems.push(tr("translate.binaryRejected", { name: file.name }));
            continue;
        }
        const ext = extensionOf(file.name);
        if (ext !== ".mcfunction" && ext !== ".json") {
            problems.push(`${file.name}: ${tr("common.error")}`);
            continue;
        }
        try {
            entries.push({ name: file.name, content: await filesApi.readFileAsText(file) });
        } catch (e) {
            problems.push(tr("common.readFailed", { name: file.name, message: e.message || e }));
        }
    }
    translateState.files = entries;
    if (entries.length > 0) translateEditor.setValue(entries[0].content);
    setStatus("translate-status", tr("status.loadedFiles", { count: entries.length }), null);
    renderTranslateWarnings(problems);
}

function processTranslate() {
    const mode = translateMode();
    const format = translateFormat();
    let applyData = null;
    if (mode === "apply") {
        try {
            applyData = parseApplyData();
        } catch (e) {
            setStatus("translate-status", e.message, "error");
            return;
        }
    }
    const options = { format };
    if (applyData != null) {
        if (applyData.lang != null) options.lang = applyData.lang;
        if (applyData.textMap != null) options.textMap = applyData.textMap;
    }
    translateState.results = [];
    translateState.languageJson = "";
    const problems = [];
    let languageResult = null;

    if (translateState.files.length > 0) {
        const files = translateState.files.map((file) => ({
            name: file.name,
            content: translateState.files.length === 1 ? translateEditor.getValue() : file.content
        }));
        const bulk = translateFiles(files, mode, options);
        translateState.results = bulk.files;
        languageResult = bulk.result;
        for (const skipped of bulk.skipped) {
            problems.push(tr("translate.binaryRejected", { name: skipped.name }));
        }
        if (bulk.duplicateKeys.length > 0) {
            problems.push(tr("translate.duplicateKeys", { names: bulk.duplicateKeys.join(", ") }));
        }
        if (bulk.duplicateNamespaces.length > 0) {
            problems.push(tr("translate.duplicateNamespaces", { names: bulk.duplicateNamespaces.join(", ") }));
        }
        if ((bulk.rawWarnings || "").trim()) problems.push(bulk.rawWarnings.trim());
    } else {
        const text = translateEditor.getValue();
        if (!text.trim()) {
            setStatus("translate-status", tr("upgrade.noInput"), "error");
            return;
        }
        const namespace = $("translate-namespace").value.trim() || "inline";
        const result = translateText(text, mode, namespace, options);
        translateState.results = [{
            name: `${namespace}.mcfunction`,
            output: result.output,
            result: result.result,
            isJson: false,
            namespace,
            warnings: result.warnings,
            rawWarnings: result.rawWarnings
        }];
        languageResult = result.result;
        if ((result.rawWarnings || "").trim()) problems.push(result.rawWarnings.trim());
    }

    renderTranslateResults();
    renderLanguage(mode === "reskey" ? languageResult : null);
    renderTranslateWarnings(problems);
    setStatus("translate-status", tr("translate.done", { count: translateState.results.length }), "ok");
}

async function processTranslateFolder() {
    const mode = translateMode();
    const format = translateFormat();
    let applyData = null;
    if (mode === "apply") {
        try {
            applyData = parseApplyData();
        } catch (e) {
            setStatus("translate-status", e.message, "error");
            return;
        }
    }
    const options = { format };
    if (applyData != null) {
        if (applyData.lang != null) options.lang = applyData.lang;
        if (applyData.textMap != null) options.textMap = applyData.textMap;
    }
    if (translateState.inputDir == null) {
        setStatus("translate-status", tr("status.folderNoInput"), "error");
        return;
    }
    if (translateState.outputDir == null) {
        setStatus("translate-status", tr("status.folderNoOutput"), "error");
        return;
    }
    if (await filesApi.isSameDirectory(translateState.inputDir, translateState.outputDir)) {
        setStatus("translate-status", tr("status.folderSame"), "error");
        return;
    }

    const entries = [];
    const skipped = [];
    try {
        const all = await filesApi.listFilesInDirectory(translateState.inputDir);
        for (const entry of all) {
            const ext = extensionOf(entry.path);
            const supported = ext === ".mcfunction" || (ext === ".json" && mode === "reskey");
            if (!supported) {
                skipped.push(entry.path);
                continue;
            }
            try {
                entries.push({ name: entry.path, content: await filesApi.readFileHandleText(entry.handle) });
            } catch (e) {
                skipped.push(entry.path);
            }
        }

        const bulk = translateFiles(entries, mode, options);
        for (const result of bulk.files) {
            await filesApi.writeTextFile(translateState.outputDir, result.name, fileText(result.output));
        }
        renderLanguage(mode === "reskey" ? bulk.result : null);

        const problems = [];
        const plainSkipped = skipped.filter((name) => !isBinaryName(name));
        if (plainSkipped.length > 0) {
            problems.push(`${tr("common.skipped")}:\n${plainSkipped.join("\n")}`);
        }
        for (const name of skipped) {
            if (isBinaryName(name)) {
                problems.push(tr("translate.binaryRejected", { name }));
            }
        }
        if (bulk.duplicateKeys.length > 0) {
            problems.push(tr("translate.duplicateKeys", { names: bulk.duplicateKeys.join(", ") }));
        }
        if (bulk.duplicateNamespaces.length > 0) {
            problems.push(tr("translate.duplicateNamespaces", { names: bulk.duplicateNamespaces.join(", ") }));
        }
        if ((bulk.rawWarnings || "").trim()) problems.push(bulk.rawWarnings.trim());
        renderTranslateWarnings(problems);
        setStatus(
            "translate-status",
            `${tr("status.folderDone", { count: bulk.files.length })} ${tr("status.folderSkipped", { count: skipped.length })}`,
            "ok"
        );
    } catch (e) {
        setStatus("translate-status", e.message || String(e), "error");
    }
}

// ---------- SNBT tab: editor ----------

const snbtState = {
    root: null,
    sourceName: "output"
};

function setGzipMode(gzip) {
    document.querySelectorAll('input[name="snbt-gzip"]').forEach((radio) => {
        radio.checked = radio.value === (gzip ? "gzip" : "raw");
    });
    updateDynamicLabels();
}

function loadSnbtText(name, text) {
    snbtEditor.setValue(text);
    snbtState.root = null;
    snbtState.sourceName = stripExtension(name);
    treeView.setTree(null);
    setGzipMode(true);
    setStatus("snbt-status", tr("snbt.textLoaded", { name }), "ok");
}

async function importSnbtText(file) {
    try {
        const text = await filesApi.readFileAsText(file);
        loadSnbtText(file.name, text);
    } catch (e) {
        setStatus("snbt-status", tr("common.readFailed", { name: file.name, message: e.message || e }), "error");
    }
}

async function importSnbtBinary(file) {
    const ext = extensionOf(file.name);
    if (ext === ".mca") {
        setStatus("snbt-status", tr("snbt.mcaUnsupported"), "error");
        return;
    }
    try {
        const buffer = await filesApi.readFileAsArrayBuffer(file);
        const imported = snbt.importBinary(buffer);
        snbtState.root = imported.typed;
        snbtState.sourceName = stripExtension(file.name);
        setGzipMode(imported.gzipped);
        snbtEditor.setValue(imported.snbt);
        treeView.setTree(imported.typed, { resetExpanded: true });
        setStatus("snbt-status", tr("snbt.imported", { name: file.name, size: buffer.byteLength }), "ok");
    } catch (e) {
        setStatus("snbt-status", tr("snbt.importFailed", { message: e.message || e }), "error");
    }
}

function textToTree() {
    try {
        const typed = snbt.textToTyped(snbtEditor.getValue());
        snbtState.root = typed;
        treeView.setTree(typed, { resetExpanded: true });
        setStatus("snbt-status", tr("snbt.textToTreeDone"), "ok");
    } catch (e) {
        setStatus("snbt-status", tr("snbt.parseFailed", { message: e.message || e }), "error");
    }
}

function treeToText() {
    if (snbtState.root == null) {
        setStatus("snbt-status", tr("snbt.noRoot"), "error");
        return;
    }
    try {
        snbtEditor.setValue(snbt.typedToText(snbtState.root));
        setStatus("snbt-status", tr("snbt.treeToTextDone"), "ok");
    } catch (e) {
        setStatus("snbt-status", tr("snbt.invalidTree", { message: e.message || e }), "error");
    }
}

function formatSnbt() {
    try {
        snbtEditor.setValue(snbt.formatText(snbtEditor.getValue()));
        setStatus("snbt-status", tr("snbt.formatted"), "ok");
    } catch (e) {
        setStatus("snbt-status", tr("snbt.parseFailed", { message: e.message || e }), "error");
    }
}

function compressSnbt() {
    try {
        snbtEditor.setValue(snbt.compressText(snbtEditor.getValue()));
        setStatus("snbt-status", tr("snbt.compressed"), "ok");
    } catch (e) {
        setStatus("snbt-status", tr("snbt.parseFailed", { message: e.message || e }), "error");
    }
}

function validateSnbt() {
    try {
        snbt.textToTyped(snbtEditor.getValue());
        setStatus("snbt-status", tr("snbt.valid"), "ok");
    } catch (e) {
        setStatus("snbt-status", tr("snbt.parseFailed", { message: e.message || e }), "error");
    }
}

function clearSnbt() {
    snbtEditor.setValue("");
    snbtState.root = null;
    snbtState.sourceName = "output";
    treeView.setTree(null);
    setGzipMode(true);
    setStatus("snbt-status", tr("common.ready"));
}

function exportSnbtText() {
    if (snbtState.root == null) {
        setStatus("snbt-status", tr("snbt.noRoot"), "error");
        return;
    }
    try {
        const name = `${snbtState.sourceName}.snbt`;
        downloadTextFile(name, snbt.typedToText(snbtState.root));
        setStatus("snbt-status", tr("snbt.exported", { name }), "ok");
    } catch (e) {
        setStatus("snbt-status", tr("snbt.invalidTree", { message: e.message || e }), "error");
    }
}

function exportSnbtBinary() {
    if (snbtState.root == null) {
        setStatus("snbt-status", tr("snbt.noRoot"), "error");
        return;
    }
    const gzip = document.querySelector('input[name="snbt-gzip"]:checked').value === "gzip";
    try {
        const bytes = snbt.exportBinary(snbtState.root, { gzip });
        const name = `${snbtState.sourceName}.${gzip ? "dat" : "nbt"}`;
        downloadBinaryFile(name, bytes, gzip ? "application/gzip" : "application/octet-stream");
        setStatus("snbt-status", tr("snbt.exported", { name }), "ok");
    } catch (e) {
        setStatus("snbt-status", tr("snbt.invalidTree", { message: e.message || e }), "error");
    }
}

async function handleSnbtDrop(fileList) {
    const files = Array.from(fileList);
    if (files.length === 0) return;
    const first = files[0];
    const ext = extensionOf(first.name);

    if (ext === ".dat" || ext === ".nbt") {
        await importSnbtBinary(first);
    } else if (ext === ".snbt" || ext === ".txt") {
        await importSnbtText(first);
    } else if (ext === ".mca") {
        setStatus("snbt-status", tr("snbt.mcaUnsupported"), "error");
    } else {
        setStatus("snbt-status", tr("snbt.importFailed", { message: first.name }), "error");
    }

    if (files.length > 1) {
        const ignored = files.slice(1).map((file) => file.name).join(", ");
        const current = $("snbt-status").textContent;
        setStatus("snbt-status", `${current}\n${tr("snbt.ignoredFiles", { names: ignored })}`, "error");
    }
}

// ---------- SNBT tab: JSON ----------

function jsonSnbtToJson() {
    try {
        const typed = snbt.textToTyped(jsonSnbtEditor.getValue());
        const value = jsonMode() === "plain"
            ? snbt.typedToPlainJson(typed)
            : snbt.typedToTypedJson(typed);
        jsonJsonEditor.setValue(JSON.stringify(value, null, 4));
        setStatus("json-status", tr("json.converted"), "ok");
    } catch (e) {
        setStatus("json-status", tr("snbt.parseFailed", { message: e.message || e }), "error");
    }
}

function jsonJsonToSnbt() {
    let parsed;
    try {
        parsed = JSON.parse(jsonJsonEditor.getValue());
    } catch (e) {
        setStatus("json-status", tr("json.invalidJson", { message: e.message || e }), "error");
        return;
    }
    try {
        const warnings = [];
        const typed = jsonMode() === "typed"
            ? snbt.typedJsonToTyped(parsed)
            : snbt.plainJsonToTyped(parsed, warnings);
        jsonSnbtEditor.setValue(snbt.typedToText(typed));
        setStatus(
            "json-status",
            warnings.includes("json.nullWarning") ? tr("json.nullWarning") : tr("json.converted"),
            "ok"
        );
    } catch (e) {
        const message = String(e.message || e);
        setStatus(
            "json-status",
            message.startsWith("Invalid typed JSON node")
                ? message
                : tr("json.invalidNode", { path: "$", message }),
            "error"
        );
    }
}

function formatJsonPanes() {
    let message = "";
    let failed = false;
    if (jsonJsonEditor.getValue().trim() !== "") {
        try {
            jsonJsonEditor.setValue(JSON.stringify(JSON.parse(jsonJsonEditor.getValue()), null, 4));
            message = tr("json.formatted");
        } catch (e) {
            failed = true;
            message = tr("json.invalidJson", { message: e.message || e });
        }
    }
    if (!failed && jsonSnbtEditor.getValue().trim() !== "") {
        try {
            jsonSnbtEditor.setValue(snbt.formatText(jsonSnbtEditor.getValue()));
            message = tr("json.formatted");
        } catch (e) {
            failed = true;
            message = tr("snbt.parseFailed", { message: e.message || e });
        }
    }
    setStatus("json-status", message || tr("common.noOutput"), failed ? "error" : "ok");
}

function validateJsonPanes() {
    try {
        const snbtText = jsonSnbtEditor.getValue();
        if (snbtText.trim() !== "") snbt.textToTyped(snbtText);

        const jsonText = jsonJsonEditor.getValue();
        if (jsonText.trim() !== "") {
            const parsed = JSON.parse(jsonText);
            if (jsonMode() === "typed") snbt.typedJsonToTyped(parsed);
        }
        setStatus("json-status", tr("json.valid"), "ok");
    } catch (e) {
        setStatus("json-status", e.message || String(e), "error");
    }
}

// ---------- Tools tab ----------

function activateTool(name) {
    document.querySelectorAll(".tool-card[data-tool]").forEach((node) => {
        node.classList.toggle("active", node.dataset.tool === name);
    });
    document.querySelectorAll("[data-tool-panel]").forEach((node) => {
        node.classList.toggle("active", node.dataset.toolPanel === name);
    });
    const editors = {
        chest: [toolsEditor],
        pack: [packEditor],
        components: [componentsEditor],
        dialog: [dialogJsonEditor]
    }[name] || [];
    refreshEditors(editors);
}

function convertChest() {
    const input = toolsEditor.getValue();
    if (!input.trim()) {
        setStatus("tools-status", tr("upgrade.noInput"), "error");
        return;
    }
    try {
        const output = chestNbtTool.chestDataToItemCmd(input);
        $("tools-output").textContent = output == null ? "" : String(output);
        setStatus("tools-status", tr("tools.done", { size: input.length }), "ok");
    } catch (e) {
        $("tools-output").textContent = "";
        setStatus("tools-status", e.message || String(e), "error");
    }
}

function updatePackCustomFields() {
    $("pack-custom-fields").classList.toggle("hidden", $("pack-target").value !== "custom");
}

function packTarget() {
    const value = $("pack-target").value;
    if (value === "custom") {
        return {
            major: Number($("pack-major").value),
            minor: Number($("pack-minor").value)
        };
    }
    return value;
}

function processPackMeta() {
    const input = packEditor.getValue();
    if (!input.trim()) {
        setStatus("pack-status", tr("upgrade.noInput"), "error");
        return;
    }
    try {
        const output = upgradePackMeta(input, packTarget());
        $("pack-output").textContent = output;
        setStatus("pack-status", tr("tools.packDone", { size: input.length }), "ok");
    } catch (e) {
        $("pack-output").textContent = "";
        setStatus("pack-status", e.message || String(e), "error");
    }
}

function processComponents() {
    const input = componentsEditor.getValue();
    if (!input.trim()) {
        setStatus("components-status", tr("upgrade.noInput"), "error");
        return;
    }
    try {
        const direction = $("components-direction").value;
        const output = direction === "legacyToModern"
            ? legacyTextToModern(input)
            : modernTextToLegacy(input);
        $("components-output").textContent = output;
        setStatus("components-status", tr("tools.componentsDone", { size: input.length }), "ok");
    } catch (e) {
        $("components-output").textContent = "";
        setStatus("components-status", e.message || String(e), "error");
    }
}

function clearToolPanel(editor, outputId, statusId) {
    editor.setValue("");
    $(outputId).textContent = "";
    setStatus(statusId, tr("common.ready"));
}

async function loadToolFile(inputId, editor, statusId) {
    const input = $(inputId);
    const file = input.files && input.files[0];
    input.value = "";
    if (file == null) return;
    try {
        editor.setValue(await filesApi.readFileAsText(file));
        setStatus(statusId, tr("tools.loaded", { name: file.name }), "ok");
    } catch (e) {
        setStatus(statusId, e.message || String(e), "error");
    }
}

// ---------- wiring ----------

function bindFolderControls(prefix, state, processFolder) {
    const modeCheckbox = $(`${prefix}-folder-mode`);
    const actions = $(`${prefix}-folder-actions`);
    modeCheckbox.addEventListener("change", () => {
        actions.classList.toggle("hidden", !modeCheckbox.checked);
    });

    $(`${prefix}-pick-input`).addEventListener("click", () => pickFolder((dir) => {
        state.inputDir = dir;
        $(`${prefix}-input-name`).textContent = tr("status.inputFolder", { name: dir.name });
    }));
    $(`${prefix}-pick-output`).addEventListener("click", () => pickFolder((dir) => {
        state.outputDir = dir;
        $(`${prefix}-output-name`).textContent = tr("status.outputFolder", { name: dir.name });
    }));
    $(`${prefix}-process-folder`).addEventListener("click", processFolder);
}

function wireUpgrade() {
    $("upgrade-process").addEventListener("click", processUpgrade);
    $("upgrade-clear").addEventListener("click", () => {
        upgradeEditor.setValue("");
        upgradeState.files = [];
        upgradeState.results = [];
        $("upgrade-results").textContent = "";
        renderUpgradeSkipped([]);
        setStatus("upgrade-status", tr("common.ready"));
    });
    $("upgrade-copy").addEventListener("click", () => {
        if (upgradeState.results.length === 0) {
            toast(tr("common.noOutput"));
            return;
        }
        copyText(upgradeState.results[0].output || "");
    });
    $("upgrade-download").addEventListener("click", () => {
        if (upgradeState.results.length === 0) {
            toast(tr("common.noOutput"));
            return;
        }
        const result = upgradeState.results[0];
        downloadTextFile(resultDownloadName(result), result.output || "");
    });
    $("upgrade-diff-toggle").addEventListener("change", renderUpgradeResults);
    $("upgrade-file-input").addEventListener("change", async (event) => {
        const files = Array.from(event.target.files || []);
        event.target.value = "";
        if (files.length > 0) await loadUpgradeFiles(files);
    });
    bindDrop($("upgrade-editor-wrap"), loadUpgradeFiles);
    bindFolderControls("upgrade", upgradeState, processUpgradeFolder);
}

function wireTranslate() {
    restoreTranslateFormat();
    $("translate-process").addEventListener("click", processTranslate);
    $("translate-mode").addEventListener("change", updateTranslateHint);
    $("translate-apply-file").addEventListener("change", async (event) => {
        const file = event.target.files && event.target.files[0];
        event.target.value = "";
        if (file == null) return;
        try {
            translateApplyEditor.setValue(await filesApi.readFileAsText(file));
            setStatus("translate-status", tr("tools.loaded", { name: file.name }), "ok");
        } catch (e) {
            setStatus("translate-status", tr("common.readFailed", { name: file.name, message: e.message || e }), "error");
        }
    });
    $("translate-format").addEventListener("change", (event) => {
        saveTranslateFormat(event.target.value);
    });
    $("translate-clear").addEventListener("click", () => {
        translateEditor.setValue("");
        translateState.files = [];
        translateState.results = [];
        translateState.languageJson = "";
        translateApplyEditor.setValue("");
        $("translate-results").textContent = "";
        $("translate-language").textContent = "";
        $("translate-language-panel").classList.add("hidden");
        renderTranslateWarnings([]);
        setStatus("translate-status", tr("common.ready"));
    });
    $("translate-copy").addEventListener("click", () => {
        if (translateState.results.length === 0) {
            toast(tr("common.noOutput"));
            return;
        }
        copyText(displayText(translateState.results[0].output));
    });
    $("translate-download").addEventListener("click", () => {
        if (translateState.results.length === 0) {
            toast(tr("common.noOutput"));
            return;
        }
        const result = translateState.results[0];
        downloadTextFile(resultDownloadName(result), fileText(result.output));
    });
    $("translate-language-copy").addEventListener("click", () => copyText(translateState.languageJson));
    $("translate-language-download").addEventListener("click", () => {
        downloadTextFile("language.json", translateState.languageJson, "application/json;charset=utf-8");
    });
    $("translate-file-input").addEventListener("change", async (event) => {
        const files = Array.from(event.target.files || []);
        event.target.value = "";
        if (files.length > 0) await loadTranslateFiles(files);
    });
    bindDrop($("translate-editor-wrap"), loadTranslateFiles);
    bindFolderControls("translate", translateState, processTranslateFolder);
}

function wireSnbt() {
    $("snbt-text-to-tree").addEventListener("click", textToTree);
    $("snbt-tree-to-text").addEventListener("click", treeToText);
    $("snbt-format").addEventListener("click", formatSnbt);
    $("snbt-compress").addEventListener("click", compressSnbt);
    $("snbt-validate").addEventListener("click", validateSnbt);
    $("snbt-clear").addEventListener("click", clearSnbt);
    $("snbt-copy").addEventListener("click", () => {
        const text = snbtEditor.getValue() ||
            (snbtState.root != null ? snbt.typedToText(snbtState.root) : "");
        copyText(text);
    });
    $("snbt-export-snbt").addEventListener("click", exportSnbtText);
    $("snbt-export-binary").addEventListener("click", exportSnbtBinary);
    document.querySelectorAll('input[name="snbt-gzip"]').forEach((radio) => {
        radio.addEventListener("change", updateDynamicLabels);
    });
    $("snbt-import-text").addEventListener("change", async (event) => {
        const file = event.target.files && event.target.files[0];
        event.target.value = "";
        if (file) await importSnbtText(file);
    });
    $("snbt-import-binary").addEventListener("change", async (event) => {
        const file = event.target.files && event.target.files[0];
        event.target.value = "";
        if (file) await importSnbtBinary(file);
    });
    bindDrop($("snbt-editor-wrap"), handleSnbtDrop);
}

function wireJson() {
    $("json-snbt-to-json").addEventListener("click", jsonSnbtToJson);
    $("json-json-to-snbt").addEventListener("click", jsonJsonToSnbt);
    $("json-format").addEventListener("click", formatJsonPanes);
    $("json-validate").addEventListener("click", validateJsonPanes);
    $("json-copy").addEventListener("click", () => copyText(jsonJsonEditor.getValue()));
    $("json-download").addEventListener("click", () => {
        downloadTextFile("snbt.json", jsonJsonEditor.getValue(), "application/json;charset=utf-8");
    });
    document.querySelectorAll('input[name="json-mode"]').forEach((radio) => {
        radio.addEventListener("change", updateJsonHint);
    });
}

function wireTools() {
    document.querySelectorAll(".tool-card[data-tool]").forEach((node) => {
        node.addEventListener("click", () => activateTool(node.dataset.tool));
    });

    $("tools-convert").addEventListener("click", convertChest);
    $("tools-copy").addEventListener("click", () => copyText($("tools-output").textContent));
    $("tools-clear").addEventListener("click", () => {
        clearToolPanel(toolsEditor, "tools-output", "tools-status");
    });

    $("pack-target").addEventListener("change", updatePackCustomFields);
    $("pack-process").addEventListener("click", processPackMeta);
    $("pack-copy").addEventListener("click", () => copyText($("pack-output").textContent));
    $("pack-download").addEventListener("click", () => {
        downloadTextFile("pack.mcmeta", $("pack-output").textContent, "application/json;charset=utf-8");
    });
    $("pack-clear").addEventListener("click", () => {
        clearToolPanel(packEditor, "pack-output", "pack-status");
    });
    $("pack-file").addEventListener("change", () => loadToolFile("pack-file", packEditor, "pack-status"));

    $("components-process").addEventListener("click", processComponents);
    $("components-copy").addEventListener("click", () => copyText($("components-output").textContent));
    $("components-download").addEventListener("click", () => {
        downloadTextFile("text-component.txt", $("components-output").textContent, "text/plain;charset=utf-8");
    });
    $("components-clear").addEventListener("click", () => {
        clearToolPanel(componentsEditor, "components-output", "components-status");
    });
    $("components-file").addEventListener("change", () => loadToolFile("components-file", componentsEditor, "components-status"));

    updatePackCustomFields();
}

function wireTabs() {
    document.querySelectorAll(".tab-button").forEach((node) => {
        node.addEventListener("click", () => activateTab(node.dataset.tab));
    });
    document.querySelectorAll(".subtab-button").forEach((node) => {
        node.addEventListener("click", () => activateSnbtTab(node.dataset.snbtTab));
    });
    $("language-select").addEventListener("change", (event) => applyLanguage(event.target.value));
    window.addEventListener("resize", () => {
        const activeTab = document.querySelector(".tab-button.active");
        if (activeTab != null) refreshEditors(tabEditors[activeTab.dataset.tab] || []);
    });
}

function init() {
    renderPackageInfo();
    if (!filesApi.supportsFolderApi()) {
        $("upgrade-folder-group").classList.add("hidden");
        $("translate-folder-group").classList.add("hidden");
    }
    wireTabs();
    wireUpgrade();
    wireTranslate();
    wireSnbt();
    wireJson();
    wireTools();
    applyLanguage(lang);
    setStatus("upgrade-status", tr("common.ready"));
    setStatus("translate-status", tr("common.ready"));
    setStatus("snbt-status", tr("common.ready"));
    setStatus("json-status", tr("common.ready"));
    setStatus("tools-status", tr("common.ready"));
    setStatus("pack-status", tr("common.ready"));
    setStatus("components-status", tr("common.ready"));
    setStatus("dialog-status", tr("common.ready"));
}

init();
