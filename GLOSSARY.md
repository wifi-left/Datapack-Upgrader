# Datapack Upgrader

The project moves Minecraft datapacks across versions. The **Upgrader** rewrites commands and NBT to a newer schema; the **Translator** moves player-visible text through translation keys.

## Tools

**Upgrader (升级器)**:
The tool that rewrites a datapack's commands, item components, and NBT from an older Minecraft version to a newer one.
_Avoid_: Updater, converter, migrator

**Translator (翻译器)**:
The tool that extracts player-visible text from a datapack into templates, replaces that text with generated keys, and later applies translations back.
_Avoid_: Localizer, translation tool

**Transformation (转换)**:
A structured rewrite of one command, NBT value, or JSON document. A module that implements the transformations for one target version or translation mode is a **transformation module**.
_Avoid_: Converter, transformer, migration

## Translation modes

**get mode (抽取模式)**:
The **Translator** mode that writes every player-visible text as a `"<text>"=` template line and leaves the datapack unchanged.
_Avoid_: Extract mode, scan mode

**reskey mode (资源键模式)**:
The default **Translator** mode. It replaces each player-visible text with a generated key derived from the file path and emits a language JSON mapping keys to the original text.
_Avoid_: Replace mode, key mode

**apply mode (回填模式)**:
The **Translator** mode that accepts either a language JSON (from **reskey mode**, replacing `{translate:"key"}` components) or a filled **get mode** template (`"original"=translation`) and replaces the matching text. Missing entries and the input modern/legacy representation are preserved.
_Avoid_: Import mode

## Text components

**Legacy text component format (旧文本组件格式)**:
The JSON-valued text component representation used through Minecraft 1.21.4: camelCase `clickEvent`/`hoverEvent`, with commands and item components carrying JSON strings. The **Translator** handles it only in legacy mode and preserves it on output.
_Avoid_: old JSON text, v1 text

**Modern text component format (新文本组件格式)**:
The inlined SNBT text component representation from Minecraft 1.21.5 onward: snake_case `click_event`/`hover_event`, with components inlined in commands and item components. This is the **Translator** default.
_Avoid_: new JSON text, v2 text

**Dialog (对话框)**:
A data-driven modal window stored at `data/<namespace>/dialog/<name>.json` and introduced in Minecraft 1.21.6; it has a title, body, inputs, and actions. Its text-component fields are translatable.
_Avoid_: GUI JSON, screen JSON

## Web

**Web console**:
The browser-based surface of the **Upgrader**, **Translator**, and SNBT tools, with Upgrade, Translate, SNBT, and Tools tabs; it runs locally and mirrors the CLI modes where the browser allows.
_Avoid_: Web app, frontend

**Folder mode (文件夹模式)**:
A batch operation over a datapack folder that writes results to a separate output folder while preserving relative paths.
_Avoid_: Directory mode, bulk mode

**SNBT editor (SNBT 编辑器)**:
The Web console tab that pairs a CodeMirror SNBT text editor with an editable **typed tree**; text and tree are synchronized only by explicit buttons.
_Avoid_: NBT editor, tree tab

**Typed tree editor (类型化树编辑器)**:
The right-hand pane of the **SNBT editor** that renders each **typed SNBT AST** node as a row with key, type, value, and tree operations.
_Avoid_: JSON tree, node list

**Dialog designer (对话框设计器)**:
The Tools card that edits dialog JSON, renders a live mock preview, simulates inputs and safe actions, and lists translatable text fields.
_Avoid_: Dialog editor, GUI builder

**Text component format converter (文本组件格式转换器)**:
The Tools card that rewrites a full text-component tree between the **legacy text component format** and the **modern text component format**, including item-component and command-argument wrappers.
_Avoid_: Component migrator, JSON/SNBT toggle

## NBT and serialization

**NBT (命名二进制标签)**:
Minecraft's binary tagged data format used by `.dat`, `.nbt`, and region files to store game data.
_Avoid_: NBT data, NBT tree

**SNBT**:
The textual representation of **NBT** used inside commands. It has two serialization modes: typed, which preserves tag types with suffixes such as `1b` and `1.0d`, and untyped, which emits plain values for command arguments.
_Avoid_: NBT string, NBT text

**MCNBT**:
An in-memory representation of an **NBT** tag that carries both its tag type and its value.
_Avoid_: NBT object, NBT node

**Typed SNBT AST (typed SNBT 树)**:
An in-memory **SNBT** tree where every node is `{ type, value }`; `compound` holds child nodes, `list` holds heterogeneous nodes, and typed arrays hold raw numbers.
_Avoid_: typed NBT, type map

**SNBT spec parser (完整 SNBT 解析器)**:
The single parser shared by the web console and Node that accepts the current full **SNBT** grammar, including radix integers, digit underscores, signed/unsigned suffixes, expanded escapes, trailing commas, `bool()`/`uuid()` operations, and the 512-level nesting limit, and produces the **typed SNBT AST**.
_Avoid_: lenient parser, NBT text parser

**SNBT operation (SNBT 操作)**:
A function-like **SNBT** form evaluated while parsing; the current operations are `bool(value)` and `uuid(string)`.
_Avoid_: SNBT function, NBT macro

**Plain JSON (普通 JSON)**:
A lossy JSON view of a **typed SNBT AST** where tagged numbers collapse to JSON numbers and `long` values may lose precision.
_Avoid_: JSON view

**Typed JSON (类型化 JSON)**:
A JSON encoding of a **typed SNBT AST** where every node is `{ type, value }` and `long`/`long_array` values are decimal strings.
_Avoid_: Extended JSON

**Legacy SNBT shape**:
The suffix-string/plain-object representation used by the existing transformation modules; `NBTools` remains the adapter for it.
_Avoid_: old SNBT, untyped AST

**Item component (物品组件)**:
The key-value schema introduced in Minecraft 1.20.5 that replaces legacy item **NBT** tags in commands.

**Region file (区域文件)**:
An Anvil `.mca` file that stores chunks grouped by region, optionally spilling oversized chunks to external `.mcc` files.
_Avoid_: World file

**External chunk (外部区块)**:
A chunk whose compressed body is stored outside its **region file** in a sibling `.mcc` file.
