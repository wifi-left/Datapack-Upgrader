# Datapack Updater
[English](./readme.md) | **简体中文**

该项目旨在将您的命令从 1.20.4 升级到较新版本的 Minecraft (1.21)。

使用结果例子（地图转换结果）：[Map-MiniGames](https://github.com/wifi-left/Map-MiniGames)

## 特点

**支持的命令**
 - [x] `/give`
 - [x] `/item`
 - [x] `/clear`
 - [x] `/summon` for 'Firework' and 'Item'
 - [x] `/setblock`
 - [x] `/fill`
 - [x] `/execute if block`
 - [x] `/execute if data`
 - [x] `/data`
 - [x] 选择器 (以 `@` 开头，比如 `@a[nbt={...}]`)
 - [ ] Loot Table
 - [ ] Item modifier

## 开始使用
需要 Node.js 20 或更高版本。

```bash
npm install
```

运行 `node index.js --help` 查看完整参数。

### 升级命令
```bash
node index.js upgrade -c "<命令>"
node index.js upgrade -i <输入文件或文件夹> -o <输出文件夹> [--from 1.20.4|1.21.4] [--force]
node index.js upgrade --interactive
```
`-i` 可以重复使用，一次处理多个文件或文件夹；文件夹输入会在输出目录中保留相对路径。

### 翻译玩家可见文本
```bash
node index.js translate get -i <输入> -o text-template.txt [--format modern|legacy]
node index.js translate reskey -i <输入> -o <输出文件夹> -l lang.json [--binary] [--no-repeat] [--format modern|legacy]
node index.js translate apply -i <带键输入> -o <输出文件夹> -l lang.json|template.txt [--binary] [--format modern|legacy]
```

`--format modern` 为默认值，处理 1.21.5+/26.x 的内联 SNBT 文本组件以及对话框 JSON。`--format legacy` 处理 1.21–1.21.4 的 JSON 字符串组件（`clickEvent`/`hoverEvent`、旧版 `value`/`contents`），并在输出中保持 JSON 字符串形式。两种格式下 `get` 都会抽取物品组件文本。`apply` 既可读取 `reskey` 生成的语言 JSON（替换 `{translate:"key"}` 组件），也可读取填好的 `get` 模板（`"原文"=译文` 行），并保留颜色、`extra`、点击/悬停事件以及现代/旧版表示形式。

常见流程：
- `get` → 填写每行 `"原文"=译文` 的右侧 → `apply -l template.txt`
- `reskey` → 翻译语言 JSON → `apply -l lang.json`

## Web 控制台

`web/` 中的静态 Web 控制台在浏览器可完成的范围内对应 CLI 功能。构建方式：

```bash
npm install
npm run build_web
```

然后用任意静态文件服务器托管 `build/web/public`，例如：

```bash
python -m http.server 8000 --directory build/web/public
```

控制台包含四个标签页：

- **升级** — 粘贴命令或载入 `.mcfunction`/`.json` 文件，处理单个或多个文件，查看警告与逐行差异，复制/下载结果，也可选择文件夹批量处理。
- **翻译** — `get`/`reskey`/`apply` 模式、现代/旧版文本格式选择器、生成语言 JSON、apply 模式的语言 JSON 或 `get` 模板输入、多文件命名空间，以及可选的文件夹模式。
- **SNBT** — CodeMirror 编辑器加可编辑类型化树，手动文本↔树同步，格式化（多行缩进）与压缩（单行紧凑），SNBT/JSON 转换（普通与类型化），并支持通过文件选择器或拖放导入/导出 `.dat`/`.nbt`。解析器支持当前完整 SNBT 语法（进制数字、类型化数组、`bool()`/`uuid()`、`\N{...}` 转义、512 层嵌套），并对非法输入给出位置信息。
- **工具** — 卡片式工具：箱子 NBT 转 `/item replace`、`pack.mcmeta` 格式升级器（26.3/26.4 预设或自定义主/次版本）、旧版 JSON 与新版 SNBT 文本组件互转，以及支持全部五种类型的对话框设计器。设计器提供表单编辑、实时预览、JSON 导入/导出与校验、输入与点击操作的安全模拟（`run_command`/`suggest_command` 只显示命令，`open_url` 打开前需要确认），并在侧栏列出所有可翻译文本字段。

所有处理都在浏览器本地完成。区域文件（`.mca`）、二进制翻译以及文本转换之外的写入仍然只在 CLI 中提供。文件夹模式需要支持 File System Access API 的 Chromium 浏览器，其他浏览器会隐藏该功能。界面支持中文和英文，并会记住选择。

### 下载源码
你可以直接从 GitHub 下载源码后启动

或者使用Git命令下载：
```bash
git clone https://github.com/wifi-left/Datapack-Upgrader.git
```

**你需要安装 Node.js 来使用本项目**

接着，你需要运行：
```bash
npm install
```

### 转换示例
```bash
node index.js upgrade -c "give @s[distance=0..5] diamond_sword{Enchantments:[{id:\"sweeping\",lvl:1s}],display:{Name:'\"sss\"',color:114514,Lore:['\"Hello world!\\u00a7a1\"','\"\\u00a7cThis is wifi_left!\"']},Unbreakable:1b,Damage:1s}"
```
输出为：
```mcfunction
give @s[distance=0..5] diamond_sword[enchantments={levels:{sweeping_edge:1s}},custom_name="\"sss\"",lore=["\"Hello world!\\u00a7a1\"","\"\\u00a7cThis is wifi_left!\""],dyed_color={rgb:114514},unbreakable={},damage=1]
```

