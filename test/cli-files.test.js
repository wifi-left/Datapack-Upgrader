const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");
const fs = require("node:fs");
const os = require("node:os");
const { spawnSync } = require("node:child_process");

const root = path.join(__dirname, "..");

function run(args) {
    return spawnSync(process.execPath, [path.join(root, "index.js"), ...args], {
        cwd: root,
        encoding: "utf8",
        timeout: 10000
    });
}

function withTempDir(callback) {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "dpu-"));
    try {
        callback(dir);
    } finally {
        fs.rmSync(dir, { recursive: true, force: true });
    }
}

test("multiple inputs are written to one output folder", () => {
    withTempDir((dir) => {
        const inputA = path.join(dir, "a");
        const inputB = path.join(dir, "b");
        fs.mkdirSync(inputA);
        fs.mkdirSync(inputB);
        fs.writeFileSync(path.join(inputA, "x.mcfunction"), `give @s stone{display:{Name:'"x"'}}`);
        fs.writeFileSync(path.join(inputB, "y.mcfunction"), `give @s stone{display:{Name:'"y"'}}`);

        const output = path.join(dir, "out");
        const result = run([
            "upgrade",
            "-i", path.join(inputA, "x.mcfunction"),
            "-i", path.join(inputB, "y.mcfunction"),
            "-o", output
        ]);
        assert.equal(result.status, 0, result.stderr);
        assert.ok(fs.existsSync(path.join(output, "x.mcfunction")));
        assert.ok(fs.existsSync(path.join(output, "y.mcfunction")));
    });
});

test("duplicate output paths are rejected before writing", () => {
    withTempDir((dir) => {
        const first = path.join(dir, "one");
        const second = path.join(dir, "two");
        fs.mkdirSync(first);
        fs.mkdirSync(second);
        fs.writeFileSync(path.join(first, "same.mcfunction"), "say one");
        fs.writeFileSync(path.join(second, "same.mcfunction"), "say two");

        const result = run([
            "upgrade",
            "-i", path.join(first, "same.mcfunction"),
            "-i", path.join(second, "same.mcfunction"),
            "-o", path.join(dir, "out")
        ]);
        assert.notEqual(result.status, 0);
        assert.match(result.stderr, /Output conflict/);
    });
});

test("translate get writes a template file", () => {
    withTempDir((dir) => {
        const input = path.join(dir, "in.mcfunction");
        const output = path.join(dir, "template.txt");
        fs.writeFileSync(input, `tellraw @a {"text":"hi"}`);
        const result = run(["translate", "get", "-i", input, "-o", output]);
        assert.equal(result.status, 0, result.stderr);
        assert.match(fs.readFileSync(output, "utf8"), /"hi"=/);
    });
});

test("translate apply writes translated commands from a language file", () => {
    withTempDir((dir) => {
        const input = path.join(dir, "in.mcfunction");
        const lang = path.join(dir, "lang.json");
        const output = path.join(dir, "out");
        fs.writeFileSync(input, 'tellraw @a {translate:"mt.demo.key_1",fallback:"Hi"}');
        fs.writeFileSync(lang, JSON.stringify({ "mt.demo.key_1": "你好" }));
        const result = run(["translate", "apply", "-i", input, "-o", output, "-l", lang]);
        assert.equal(result.status, 0, result.stderr);
        assert.match(fs.readFileSync(path.join(output, "in.mcfunction"), "utf8"), /text:"你好"/);
    });
});

test("translate apply accepts get template files", () => {
    withTempDir((dir) => {
        const input = path.join(dir, "in.mcfunction");
        const template = path.join(dir, "template.txt");
        const output = path.join(dir, "out");
        fs.writeFileSync(input, 'tellraw @a {"text":"Hi","extra":[{"text":"Bye"}]}');
        fs.writeFileSync(template, ['"Hi"=你好', '"Bye"=再见'].join("\n") + "\n");
        const result = run(["translate", "apply", "-i", input, "-o", output, "-l", template]);
        assert.equal(result.status, 0, result.stderr);
        const text = fs.readFileSync(path.join(output, "in.mcfunction"), "utf8");
        assert.match(text, /text:"你好"/);
        assert.match(text, /text:"再见"/);
    });
});

test("translate apply requires a language file", () => {
    withTempDir((dir) => {
        const result = run(["translate", "apply", "-i", dir, "-o", path.join(dir, "out")]);
        assert.notEqual(result.status, 0);
        assert.match(result.stderr, /requires -l/);
    });
});
