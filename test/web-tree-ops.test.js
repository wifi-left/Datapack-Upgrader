const test = require("node:test");
const assert = require("node:assert/strict");
const ops = require("../src/web/tree-ops.js");

test("defaultNode covers every type", () => {
    assert.deepEqual(ops.defaultNode("int"), { type: "int", value: 0 });
    assert.deepEqual(ops.defaultNode("long"), { type: "long", value: 0n });
    assert.deepEqual(ops.defaultNode("boolean"), { type: "boolean", value: false });
    assert.deepEqual(ops.defaultNode("compound"), { type: "compound", value: {} });
    assert.deepEqual(ops.defaultNode("list"), { type: "list", value: [] });
    assert.deepEqual(ops.defaultNode("long_array"), { type: "long_array", value: [] });
    assert.throws(() => ops.defaultNode("nope"), /Unknown node type/);
});

test("addChild requires unique compound keys and pushes list children", () => {
    const root = ops.defaultNode("compound");
    const child = ops.addChild(root, "name");
    assert.deepEqual(child, { type: "string", value: "" });
    assert.throws(() => ops.addChild(root, "name"), /Duplicate key/);
    assert.throws(() => ops.addChild(root), /require a key/);

    const list = ops.defaultNode("list");
    ops.addChild(list);
    ops.addChild(list);
    assert.equal(list.value.length, 2);
    assert.deepEqual(list.value[1], { type: "string", value: "" });
});

test("removeChild deletes compound keys and list indices", () => {
    const root = ops.defaultNode("compound");
    ops.addChild(root, "a");
    ops.addChild(root, "b");
    const removed = ops.removeChild(root, "a");
    assert.equal(removed.type, "string");
    assert.deepEqual(Object.keys(root.value), ["b"]);

    const list = ops.defaultNode("list");
    ops.addChild(list);
    ops.addChild(list);
    ops.removeChild(list, 0);
    assert.equal(list.value.length, 1);
    assert.throws(() => ops.removeChild(list, 5), /Unknown index/);
});

test("renameKey preserves order and rejects duplicates", () => {
    const root = ops.defaultNode("compound");
    ops.addChild(root, "a");
    ops.addChild(root, "b");
    ops.renameKey(root, "a", "first");
    assert.deepEqual(Object.keys(root.value), ["first", "b"]);
    assert.throws(() => ops.renameKey(root, "b", "first"), /Duplicate key/);
    assert.throws(() => ops.renameKey(root, "missing", "x"), /Unknown key/);
});

test("moveChild reorders within the same parent", () => {
    const root = ops.defaultNode("compound");
    ops.addChild(root, "a");
    ops.addChild(root, "b");
    ops.addChild(root, "c");
    assert.equal(ops.moveChild(root, "a", 1), true);
    assert.deepEqual(Object.keys(root.value), ["b", "a", "c"]);
    assert.equal(ops.moveChild(root, "a", 5), false);

    const list = ops.defaultNode("list");
    ops.addChild(list);
    ops.addChild(list);
    list.value[0].value = "zero";
    list.value[1].value = "one";
    assert.equal(ops.moveChild(list, 0, 1), true);
    assert.deepEqual(list.value.map((node) => node.value), ["one", "zero"]);
});

test("convertType is lossless or resets to a default", () => {
    const node = { type: "byte", value: 5 };
    ops.convertType(node, "int");
    assert.deepEqual(node, { type: "int", value: 5 });

    const fraction = { type: "double", value: 1.5 };
    ops.convertType(fraction, "int");
    assert.deepEqual(fraction, { type: "int", value: 0 });

    const text = { type: "string", value: "42" };
    ops.convertType(text, "byte");
    assert.deepEqual(text, { type: "byte", value: 42 });

    const badText = { type: "string", value: "abc" };
    ops.convertType(badText, "double");
    assert.deepEqual(badText, { type: "double", value: 0 });

    const truthy = { type: "string", value: "true" };
    ops.convertType(truthy, "boolean");
    assert.deepEqual(truthy, { type: "boolean", value: true });

    const compound = { type: "compound", value: { a: ops.defaultNode("int") } };
    ops.convertType(compound, "list");
    assert.deepEqual(compound, { type: "list", value: [] });

    const intNode = { type: "int", value: 7 };
    ops.convertType(intNode, "float");
    assert.deepEqual(intNode, { type: "float", value: 7 });
});

test("setValue validates values per type", () => {
    const node = { type: "byte", value: 0 };
    ops.setValue(node, "12");
    assert.equal(node.value, 12);
    assert.throws(() => ops.setValue(node, "999"), /Invalid byte/);
    assert.throws(() => ops.setValue(node, "1.5"), /Invalid byte/);

    const long = { type: "long", value: 0n };
    ops.setValue(long, "9223372036854775807");
    assert.equal(long.value, 9223372036854775807n);
    assert.throws(() => ops.setValue(long, "9223372036854775808"), /Invalid long/);

    const bool = { type: "boolean", value: false };
    ops.setValue(bool, "true");
    assert.equal(bool.value, true);
    assert.throws(() => ops.setValue(bool, "yes"), /Invalid boolean/);

    assert.throws(() => ops.setValue({ type: "list", value: [] }, "x"), /Cannot set a scalar/);
});

test("cloneTree is independent of the source", () => {
    const root = ops.defaultNode("compound");
    ops.addChild(root, "a");
    const copy = ops.cloneTree(root);
    copy.value.a.value = "changed";
    assert.equal(root.value.a.value, "");
    assert.notEqual(copy, root);
});
