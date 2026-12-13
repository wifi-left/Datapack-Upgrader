// Browser-only file helpers. Not imported by the Node CLI.
function ensureBrowser() {
    if (typeof window === "undefined" || typeof document === "undefined") {
        throw new Error("File helpers require a browser environment.");
    }
}

function readFileAsText(file) {
    ensureBrowser();
    if (file && typeof file.text === "function") return file.text();
    return new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result));
        reader.onerror = () => reject(reader.error || new Error("File read failed."));
        reader.readAsText(file);
    });
}

function readFileAsArrayBuffer(file) {
    ensureBrowser();
    if (file && typeof file.arrayBuffer === "function") return file.arrayBuffer();
    return new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(reader.result);
        reader.onerror = () => reject(reader.error || new Error("File read failed."));
        reader.readAsArrayBuffer(file);
    });
}

function saveBlob(name, blob) {
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = name;
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    setTimeout(() => URL.revokeObjectURL(url), 0);
}

function downloadText(name, text, mime = "text/plain;charset=utf-8") {
    ensureBrowser();
    saveBlob(name, new Blob([text], { type: mime }));
}

function downloadBytes(name, bytes, mime = "application/octet-stream") {
    ensureBrowser();
    const data = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
    saveBlob(name, new Blob([data], { type: mime }));
}

function supportsFolderApi() {
    return typeof window !== "undefined" && typeof window.showDirectoryPicker === "function";
}

async function pickDirectory() {
    if (!supportsFolderApi()) {
        throw new Error("This browser does not support the File System Access API.");
    }
    return window.showDirectoryPicker({ mode: "readwrite" });
}

async function listFilesInDirectory(dirHandle, prefix = "") {
    const files = [];
    for await (const entry of dirHandle.values()) {
        const path = prefix + entry.name;
        if (entry.kind === "file") {
            files.push({ path, name: entry.name, handle: entry });
        } else if (entry.kind === "directory") {
            files.push(...await listFilesInDirectory(entry, `${path}/`));
        }
    }
    return files.sort((a, b) => a.path.localeCompare(b.path));
}

async function writeTextFile(dirHandle, relativePath, text) {
    const parts = String(relativePath).replace(/\\/g, "/").split("/").filter(Boolean);
    if (parts.length === 0) throw new Error("A file name is required.");
    const fileName = parts.pop();
    let directory = dirHandle;
    for (const part of parts) {
        directory = await directory.getDirectoryHandle(part, { create: true });
    }
    const fileHandle = await directory.getFileHandle(fileName, { create: true });
    const writable = await fileHandle.createWritable();
    try {
        await writable.write(text);
    } finally {
        await writable.close();
    }
    return `${parts.length > 0 ? parts.join("/") + "/" : ""}${fileName}`;
}

async function readFileHandleText(handle) {
    const file = await handle.getFile();
    return file.text();
}

async function isSameDirectory(first, second) {
    if (first == null || second == null) return false;
    if (typeof first.isSameEntry !== "function") return first === second;
    try {
        return await first.isSameEntry(second);
    } catch (e) {
        return first === second;
    }
}

module.exports = {
    readFileAsText,
    readFileAsArrayBuffer,
    downloadText,
    downloadBytes,
    supportsFolderApi,
    pickDirectory,
    listFilesInDirectory,
    writeTextFile,
    readFileHandleText,
    isSameDirectory
};
