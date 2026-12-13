// NBT item stacks store component keys as full resource locations, unlike the
// item argument syntax (`stone[custom_name=...]`) where `minecraft:` may be
// omitted. Keep original keys when already namespaced, and preserve a leading
// `!` used by item-component removal/predicates.

function componentKeyWithNamespace(key) {
    const text = String(key);
    const bang = text.startsWith("!") ? "!" : "";
    const body = bang === "" ? text : text.slice(1);
    if (body.includes(":")) return text;
    return `${bang}minecraft:${body}`;
}

module.exports = { componentKeyWithNamespace };
