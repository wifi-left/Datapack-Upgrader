// DOM renderer/editor for the typed SNBT tree.
const ops = require("./src/web/tree-ops.js");

const TYPES = [
    "byte", "short", "int", "long", "float", "double",
    "string", "boolean", "byte_array", "int_array", "long_array", "list", "compound"
];

function element(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text != null) node.textContent = text;
    return node;
}

function button(text, title, handler) {
    const node = element("button", null, text);
    node.type = "button";
    if (title) node.title = title;
    node.addEventListener("click", handler);
    return node;
}

function childPath(path, keyOrIndex) {
    return `${path}/${JSON.stringify(String(keyOrIndex))}`;
}

function createTreeView(container, options = {}) {
    const translate = options.translate || ((key) => key);
    const onError = options.onError || (() => {});
    const onChange = options.onChange || (() => {});
    let root = null;
    let expanded = new Set([""]);

    function isExpanded(path) {
        return expanded.has(path);
    }

    function toggle(path) {
        if (expanded.has(path)) expanded.delete(path);
        else expanded.add(path);
        render();
    }

    function nextKey(map) {
        let index = 1;
        let key = "key";
        while (Object.prototype.hasOwnProperty.call(map, key)) {
            index += 1;
            key = `key_${index}`;
        }
        return key;
    }

    function valueEditor(node) {
        const cell = element("div", "tree-value");

        if (node.type === "boolean") {
            const input = element("input", "tree-toggle");
            input.type = "checkbox";
            input.checked = Boolean(node.value);
            input.addEventListener("change", () => {
                ops.setValue(node, input.checked);
                onChange();
            });
            cell.appendChild(input);
            return cell;
        }

        if (node.type === "string") {
            const input = element("input");
            input.type = "text";
            input.value = String(node.value);
            input.addEventListener("change", () => {
                ops.setValue(node, input.value);
                input.value = String(node.value);
                onChange();
            });
            cell.appendChild(input);
            return cell;
        }

        if (["byte", "short", "int", "long", "float", "double"].includes(node.type)) {
            const input = element("input");
            input.type = node.type === "long" ? "text" : "number";
            input.step = node.type === "float" || node.type === "double" ? "any" : "1";
            input.value = String(node.value);
            input.addEventListener("change", () => {
                try {
                    ops.setValue(node, input.value);
                    input.value = String(node.value);
                    onChange();
                } catch (e) {
                    input.value = String(node.value);
                    onError(e.message);
                }
            });
            cell.appendChild(input);
            return cell;
        }

        const length = node.type === "compound"
            ? Object.keys(node.value).length
            : node.value.length;
        cell.appendChild(element("span", "tree-size", `(${length})`));
        return cell;
    }

    function renderNode(node, parent, keyOrIndex, path, depth) {
        const wrapper = element("div", "tree-node");
        const row = element("div", parent == null ? "tree-row tree-row-root" : "tree-row");
        row.dataset.depth = String(depth);
        row.dataset.type = node.type;
        row.setAttribute("aria-level", String(depth + 1));

        const isExpandable = node.type === "compound" || node.type === "list";
        if (isExpandable) {
            row.appendChild(button(
                isExpanded(path) ? "▾" : "▸",
                isExpanded(path) ? translate("snbt.collapse") : translate("snbt.expand"),
                () => toggle(path)
            ));
        } else {
            row.appendChild(element("span", "tree-expand"));
        }

        if (parent == null) {
            row.appendChild(element("span", "tree-key-label", translate("snbt.root")));
        } else if (parent.type === "compound") {
            const keyInput = element("input", "tree-key");
            keyInput.type = "text";
            keyInput.value = keyOrIndex;
            keyInput.addEventListener("change", () => {
                try {
                    ops.renameKey(parent, keyOrIndex, keyInput.value);
                    onChange();
                    render();
                } catch (e) {
                    keyInput.value = keyOrIndex;
                    onError(e.message);
                }
            });
            keyInput.addEventListener("keydown", (event) => {
                if (event.key === "Enter") keyInput.blur();
            });
            row.appendChild(keyInput);
        } else {
            row.appendChild(element("span", "tree-key-label", `[${keyOrIndex}]`));
        }

        const typeSelect = element("select");
        for (const type of TYPES) {
            const option = element("option", null, type);
            option.value = type;
            typeSelect.appendChild(option);
        }
        typeSelect.value = node.type;
        typeSelect.addEventListener("change", () => {
            ops.convertType(node, typeSelect.value);
            onChange();
            render();
        });
        row.appendChild(typeSelect);

        row.appendChild(valueEditor(node));

        const actions = element("div", "tree-actions");
        if (node.type === "compound" || node.type === "list") {
            actions.appendChild(button("+", translate("snbt.addChild"), () => {
                try {
                    if (node.type === "compound") {
                        ops.addChild(node, nextKey(node.value));
                    } else {
                        ops.addChild(node);
                    }
                    expanded.add(path);
                    onChange();
                    render();
                } catch (e) {
                    onError(e.message);
                }
            }));
        }
        if (parent != null) {
            actions.appendChild(button("×", translate("common.remove"), () => {
                try {
                    ops.removeChild(parent, keyOrIndex);
                    onChange();
                    render();
                } catch (e) {
                    onError(e.message);
                }
            }));

            const siblings = parent.type === "compound"
                ? Object.keys(parent.value)
                : parent.value;
            const index = parent.type === "compound"
                ? siblings.indexOf(keyOrIndex)
                : Number(keyOrIndex);
            const up = button("↑", translate("common.moveUp"), () => {
                if (ops.moveChild(parent, keyOrIndex, -1)) {
                    onChange();
                    render();
                }
            });
            const down = button("↓", translate("common.moveDown"), () => {
                if (ops.moveChild(parent, keyOrIndex, 1)) {
                    onChange();
                    render();
                }
            });
            up.disabled = index <= 0;
            down.disabled = index >= siblings.length - 1;
            actions.appendChild(up);
            actions.appendChild(down);
        }
        row.appendChild(actions);
        wrapper.appendChild(row);

        if (isExpandable && isExpanded(path)) {
            const childrenHost = element("div", "tree-children");
            if (node.type === "compound") {
                for (const key of Object.keys(node.value)) {
                    childrenHost.appendChild(renderNode(
                        node.value[key],
                        node,
                        key,
                        childPath(path, key),
                        depth + 1
                    ));
                }
            } else if (node.type === "list") {
                node.value.forEach((child, index) => {
                    childrenHost.appendChild(renderNode(child, node, index, childPath(path, index), depth + 1));
                });
            }
            wrapper.appendChild(childrenHost);
        }

        return wrapper;
    }

    function render() {
        container.textContent = "";
        if (root == null) {
            container.appendChild(element("div", "tree-empty", translate("snbt.treeEmpty")));
            return;
        }
        container.appendChild(renderNode(root, null, null, "", 0));
    }

    return {
        setTree(node, { resetExpanded = false } = {}) {
            root = node;
            if (resetExpanded) expanded = new Set([""]);
            render();
        },
        getTree() {
            return root;
        },
        render
    };
}

module.exports = { createTreeView, TYPES };
