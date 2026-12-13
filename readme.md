# Datapack Updater
**English** | [简体中文](./readme.zh.md)

The project aims to upgrade your commands from 1.20.4 to the newer version of Minecraft (1.21).


Result example (Map conversion result): [Map-Minigames](https://github.com/wifi-left/Map-MiniGames)

## Features
I'm still working on it.

**Support Commands**
 - [x] `/give`
 - [x] `/item`
 - [x] `/clear`
 - [x] `/summon` for 'Firework' and 'Item'
 - [x] `/setblock`
 - [x] `/fill`
 - [x] `/execute if block`
 - [x] `/execute if data`
 - [x] `/data`
 - [x] Other commands only for selector(Texts that start with `@` like `@a[nbt={...}]`)
 - [ ] Loot Table
 - [ ] Item modifier

## Get started
Requires Node.js 20 or newer.

```bash
npm install
```

Run `node index.js --help` for the full option list.

### Upgrade commands

```bash
node index.js upgrade -c "<Your commands here>"
node index.js upgrade -i <input file or folder> -o <output folder> [--from 1.20.4|1.21.4] [--force]
node index.js upgrade --interactive
```

`-i` can be repeated to upgrade several files or folders in one run. Folder inputs keep their relative paths under the output folder.

### Translate player-visible text

```bash
node index.js translate get -i <input> -o text-template.txt [--format modern|legacy]
node index.js translate reskey -i <input> -o <output folder> -l lang.json [--binary] [--no-repeat] [--format modern|legacy]
node index.js translate apply -i <keyed input> -o <output folder> -l lang.json|template.txt [--binary] [--format modern|legacy]
```

`--format modern` is the default and handles 1.21.5+/26.x inline SNBT components plus dialog JSON. `--format legacy` handles the 1.21–1.21.4 JSON-string components (`clickEvent`/`hoverEvent`, old `value`/`contents`) and keeps that JSON-string representation on output. `get` extracts item-component text in both formats. `apply` accepts either a language JSON produced by `reskey` (replacing `{translate:"key"}` components) or a filled `get` template file (`"original"=translation` lines), and preserves colours, `extra`, click/hover events and the modern/legacy representation.

Typical workflows:
- `get` → fill in the right side of each `"text"=translation` line → `apply -l template.txt`
- `reskey` → translate the language JSON → `apply -l lang.json`

## Web console

The static web console in `web/` mirrors the CLI for browser-safe operations. Build it with:

```bash
npm install
npm run build_web
```

Then serve `build/web/public` with any static file server, for example:

```bash
python -m http.server 8000 --directory build/web/public
```

It has four tabs:

- **Upgrade** — paste commands or load `.mcfunction`/`.json` files, process one or many files, review warnings and line diffs, copy/download results, and optionally batch a folder.
- **Translate** — `get`/`reskey`/`apply` modes, modern/legacy text-format selector, generated language JSON, an apply-mode language JSON or `get`-template input, multi-file namespaces, and optional folder mode.
- **SNBT** — a CodeMirror editor plus an editable typed tree with manual text↔tree sync, pretty-format and compact (compress) actions, SNBT/JSON conversion (plain and typed), and `.dat`/`.nbt` import/export by file picker or drag-and-drop. The parser accepts the full current SNBT grammar (radix numbers, typed arrays, `bool()`/`uuid()`, `\N{...}` escapes, 512-level nesting) and rejects malformed input with positions.
- **Tools** — card-based tools: chest NBT to `/item replace`, `pack.mcmeta` format upgrader (26.3/26.4 presets or custom major.minor), a text-component converter between legacy JSON and modern SNBT, and a dialog designer for all five dialog types. The designer edits the schema as a form, renders a live mock preview, imports/exports and validates JSON, safely simulates inputs and click actions (`run_command`/`suggest_command` only display the command, `open_url` asks before opening), and lists every translatable text field in a sidebar.

Everything runs locally in the browser. Region files (`.mca`), binary translation, and writes outside a text conversion remain CLI-only. Folder mode needs a Chromium-based browser with the File System Access API; it is hidden elsewhere. The interface is available in Chinese and English and remembers the choice.


### Download the source code
You can simply download zip file from GitHub.

Or use git command:
```bash
git clone https://github.com/wifi-left/Datapack-Upgrader.git
```

You must install Node.js to use the project.

Then run:
```bash
npm install
```

### Example with output
```bash
node index.js upgrade -c "give @s[distance=0..5] diamond_sword{Enchantments:[{id:\"sweeping\",lvl:1s}],display:{Name:'\"sss\"',color:114514,Lore:['\"Hello world!\\u00a7a1\"','\"\\u00a7cThis is wifi_left!\"']},Unbreakable:1b,Damage:1s}"
```
The output:
```mcfunction
give @s[distance=0..5] diamond_sword[enchantments={levels:{sweeping_edge:1s}},custom_name="\"sss\"",lore=["\"Hello world!\\u00a7a1\"","\"\\u00a7cThis is wifi_left!\""],dyed_color={rgb:114514},unbreakable={},damage=1]
```
