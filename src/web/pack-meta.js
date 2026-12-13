// pack.mcmeta format upgrader. Pure text transform shared by the web console
// and its Node tests.
//
// Data pack format 82 (1.21.9) introduced pack.min_format / pack.max_format in
// place of pack_format / supported_formats. Targets below 82 still use the
// integer pack_format field.

const PACK_META_TARGETS = [
    { id: "26.3", label: "26.3", major: 121, minor: 0 },
    { id: "26.4", label: "26.4", major: 129, minor: 0 }
];

const PRESETS = Object.fromEntries(PACK_META_TARGETS.map((target) => [target.id, target]));

function resolveTarget(target) {
    if (typeof target === "string") {
        const preset = PRESETS[target];
        if (preset != null) return { major: preset.major, minor: preset.minor };
        const match = /^(\d+)\.(\d+)$/.exec(target.trim());
        if (match == null) {
            throw new Error(`Unknown pack target: ${target}`);
        }
        return { major: Number(match[1]), minor: Number(match[2]) };
    }
    if (target != null && typeof target === "object") {
        const major = Number(target.major);
        const minor = Number(target.minor == null ? 0 : target.minor);
        if (!Number.isInteger(major) || major < 0 || !Number.isInteger(minor) || minor < 0) {
            throw new Error("Pack target must have non-negative integer major/minor values");
        }
        return { major, minor };
    }
    throw new Error("Pack target must be a preset id or a {major, minor} object");
}

function upgradePackMeta(text, target) {
    const resolved = resolveTarget(target);
    let document;
    try {
        document = JSON.parse(String(text));
    } catch (e) {
        throw new Error(`Invalid pack.mcmeta JSON: ${e.message}`);
    }
    if (document == null || typeof document !== "object" || Array.isArray(document)) {
        throw new Error("pack.mcmeta must contain a JSON object");
    }
    if (document.pack == null || typeof document.pack !== "object" || Array.isArray(document.pack)) {
        throw new Error('pack.mcmeta must contain a "pack" object');
    }

    const pack = document.pack;
    if (resolved.major >= 82) {
        pack.min_format = [resolved.major, resolved.minor];
        pack.max_format = [resolved.major, resolved.minor];
        delete pack.pack_format;
        delete pack.supported_formats;
    } else {
        pack.pack_format = resolved.major;
        delete pack.min_format;
        delete pack.max_format;
        delete pack.supported_formats;
    }

    return JSON.stringify(document, null, 4);
}

module.exports = {
    PACK_META_TARGETS,
    resolveTarget,
    upgradePackMeta
};
