const { writeLine, writeDebugLine, Settings } = require("../../io/settings.js");
const { ERROR_MESSAGES } = require("../../io/messages.js");
const { defaultOrValue, parseCommand, parseSelectorArg, parseItemArg, parseBlockArg, toItemText, deleteNameSpace, toSelectorText } = require("../../command/mccommand.js");
const { NBTools, getNbtContent, warpKey, getNbtType } = require("../../nbt/NBTool.js");
const { fromLegacy, toLegacy } = require("../../nbt/typed.js");
const {
    DEFAULT_TRANSLATE_FORMAT,
    normalizeTranslateFormat,
    stripNamespace,
    isPlainObject,
    isTextComponent,
    isDialogPath,
    isDialogDocument,
    decodeLegacyJsonComponent,
    encodeLegacyJsonComponent
} = require("./format.js");
const pathLib = require("path");
const { createDataPathHelpers } = require("../shared/dataPath.js");
const { componentKeyWithNamespace } = require("../shared/componentKey.js");
function createTranslation(mode = {}) {
    const modeId = mode.id || "reskey";
var idx = 0;
var keytmp = {};
let MacOSMode = false;
const DATAPATH_TRANSFORMATION = [];

function getTranslateFormat() {
    try {
        return normalizeTranslateFormat(Settings.translateFormat || mode.format || DEFAULT_TRANSLATE_FORMAT);
    } catch (e) {
        return DEFAULT_TRANSLATE_FORMAT;
    }
}

function isLegacyFormat() {
    return getTranslateFormat() === "legacy";
}

function textValue(value, plain) {
    if (plain) return value == null ? "" : String(value);
    return getNbtContent(value);
}

function transformId(array, id) {
    let res = array[id];
    if (res == undefined || res == "") return id;
    return res;
}
function transformJsonComponentValue(value) {
    if (isLegacyFormat() && typeof value === "string") {
        let parsed = null;
        try {
            parsed = JSON.parse(value);
        } catch (e) {
            parsed = null;
        }
        if (parsed != null && isTextComponent(parsed)) {
            const transformed = transformRawMsg(parsed, { plain: true });
            return modeId === "get" ? value : JSON.stringify(transformed);
        }
    }
    return transformRawMsg(value, { plain: true });
}

function modifyAdvancementTree(data) {
    if (data == null || typeof data !== "object") return data;
    if (data['title'] !== undefined) {
        data['title'] = transformJsonComponentValue(data['title']);
    }
    if (data['description'] !== undefined) {
        data['description'] = transformJsonComponentValue(data['description']);
    }
    return data;
}

function translateItemComponentsObject(components, itemId) {
    if (components == null || typeof components !== "object") return components;
    const legacy = toLegacy(fromLegacy(components));
    const transformed = transformItemTags(legacy, itemId);
    return NBTools.ToJSON(transformed);
}

function modifyLootTableTree(data) {
    for (let i in data) {
        if (i === 'functions') {
            let itemid = data['name'];
            if (itemid == null) itemid = "air";
            else itemid = itemid + "";
            for (let j in data[i]) {
                let functionType = deleteNameSpace(data[i][j]['function']);
                if (functionType == 'set_components') {
                    try {
                        data[i][j]['components'] = translateItemComponentsObject(
                            data[i][j]['components'],
                            itemid
                        );
                    } catch (e) {
                        writeDebugLine(e);
                    }
                } else if (functionType == 'set_name') {
                    if (data[i][j]['name'] != null) {
                        data[i][j]['name'] = transformJsonComponentValue(data[i][j]['name']);
                    }
                } else if (functionType == 'set_lore') {
                    if (Array.isArray(data[i][j]['lore'])) {
                        data[i][j]['lore'] = data[i][j]['lore'].map((line) =>
                            transformJsonComponentValue(line)
                        );
                    }
                }
            }
        } else {
            if (typeof data[i] === 'object')
                modifyLootTableTree(data[i]);
        }
    }
}

function translateComponentField(container, key) {
    if (container == null || typeof container !== "object") return;
    const value = container[key];
    if (value === undefined || value === null) return;
    if (typeof value !== "string" && typeof value !== "object") return;
    container[key] = transformRawMsg(value, { plain: true });
}

function translateDialogBody(body) {
    if (body == null) return;
    if (Array.isArray(body)) {
        for (const element of body) translateDialogBody(element);
        return;
    }
    if (typeof body !== "object") return;
    const type = body.type == null ? null : stripNamespace(body.type);
    if (type === "plain_message") {
        translateComponentField(body, "contents");
        return;
    }
    if (type === "item") {
        if (isPlainObject(body.description) &&
            Object.prototype.hasOwnProperty.call(body.description, "contents")) {
            translateComponentField(body.description, "contents");
        } else {
            translateComponentField(body, "description");
        }
    }
}

function translateDialogButton(button) {
    if (button == null || typeof button !== "object") return;
    translateComponentField(button, "label");
    translateComponentField(button, "tooltip");
    translateInlineDialogAction(button.action);
}

function translateInlineDialogAction(action) {
    if (action == null || typeof action !== "object") return;
    if (action.type == null || stripNamespace(action.type) !== "show_dialog") return;
    if (isPlainObject(action.dialog) && isDialogDocument(action.dialog)) {
        modifyDialogTree(action.dialog);
    }
}

function translateDialogList(dialogs) {
    if (dialogs == null) return;
    if (Array.isArray(dialogs)) {
        for (const entry of dialogs) translateDialogList(entry);
        return;
    }
    if (isPlainObject(dialogs) && isDialogDocument(dialogs)) {
        modifyDialogTree(dialogs);
    }
}

function modifyDialogTree(dialog) {
    if (dialog == null || typeof dialog !== "object") return dialog;
    translateComponentField(dialog, "title");
    translateComponentField(dialog, "external_title");
    translateDialogBody(dialog.body);

    if (Array.isArray(dialog.inputs)) {
        for (const input of dialog.inputs) {
            if (input == null || typeof input !== "object") continue;
            translateComponentField(input, "label");
            if (Array.isArray(input.options)) {
                for (const option of input.options) {
                    if (option == null || typeof option !== "object") continue;
                    translateComponentField(option, "display");
                }
            }
        }
    }

    translateDialogButton(dialog.action);
    translateDialogButton(dialog.yes);
    translateDialogButton(dialog.no);
    translateDialogButton(dialog.exit_action);
    if (Array.isArray(dialog.actions)) {
        for (const button of dialog.actions) translateDialogButton(button);
    }
    translateDialogList(dialog.dialogs);
    return dialog;
}

function transformJSON(data) {
    const format = getTranslateFormat();
    try {
        let dat = JSON.parse(data);
        const dialogDocument = isDialogDocument(dat);
        const dialogPath = isDialogPath(Settings.relativeFilePath);
        if (format === "legacy" && (dialogDocument || dialogPath)) {
            writeLine("## WARNING: Dialog JSON is only supported in modern text format. Skipped: " +
                (Settings.relativeFilePath || Settings.nowFile || "dialog"));
            return data;
        }
        let transformed = false;
        if (dat['pools'] != null) {
            modifyLootTableTree(dat['pools']);
            transformed = true;
        } else if (dat['display'] != null) {
            modifyAdvancementTree(dat['display']);
            transformed = true;
        } else if (dialogDocument) {
            modifyDialogTree(dat);
            transformed = true;
        } else if (dialogPath) {
            writeLine("## WARNING: Dialog file does not match the expected dialog shape. Skipped: " +
                (Settings.relativeFilePath || Settings.nowFile || "dialog"));
        }
        if (modeId === "get") return data;
        return transformed ? JSON.stringify(dat, null, "    ") : data;
    } catch (e) {
        writeDebugLine(e);
    }
    return data;
}

function parseLegacyTellrawComponent(text) {
    const decoded = decodeLegacyJsonComponent(text);
    if (decoded != null) {
        return { node: decoded.component, plain: true, quote: decoded.quote };
    }
    const trimmed = String(text == null ? "" : text).trim();
    try {
        const parsed = JSON.parse(trimmed);
        if (isTextComponent(parsed)) {
            return { node: parsed, plain: true, quote: null };
        }
    } catch (e) {
        // not raw JSON; try SNBT below
    }
    try {
        return { node: NBTools.ParseNBT(text), plain: false, quote: null };
    } catch (e) {
        return null;
    }
}

function transformTellraw(text, fallback = "\"\"") {
    if (isLegacyFormat()) {
        const parsed = parseLegacyTellrawComponent(text) || parseLegacyTellrawComponent(fallback);
        const node = parsed == null ? { text: "" } : parsed.node;
        const plain = parsed == null ? true : parsed.plain;
        if (modeId === "get") {
            transformRawMsg(node, { plain });
            return text;
        }
        const transformed = transformRawMsg(node, { plain });
        if (plain) {
            return parsed != null && parsed.quote != null
                ? encodeLegacyJsonComponent(transformed, parsed.quote)
                : JSON.stringify(transformed);
        }
        return NBTools.ToString(transformed);
    }

    let d = text;
    try {
        d = NBTools.ParseNBT(d);
    } catch (e) {
        d = NBTools.ParseNBT(fallback);
    }
    return NBTools.ToString(transformRawMsg(d));
}
function transformClickEvent(data, plain = false) {
    if (data == null || typeof data !== 'object') return data;
    const action = textValue(data['action'], plain);
    if (action == 'run_command' || action == 'suggest_command') {
        const field = data['command'] != null ? 'command' : 'value';
        if (data[field] != null) {
            const command = transformCommand(textValue(data[field], plain), false);
            data[field] = plain ? command : warpKey(command);
        }
    }
    return data;
}
function transformHoverItemPayload(payload, plain) {
    if (payload == null || typeof payload !== 'object') return payload;
    if (payload['components'] != null && typeof payload['components'] === 'object') {
        payload['components'] = translateItemComponentsObject(
            payload['components'],
            textValue(payload['id'], plain)
        );
    }
    return payload;
}
function transformHoverEvent(data, plain = false) {
    if (data == null || typeof data !== 'object') return data;
    const action = textValue(data['action'], plain);
    if (action == 'show_text') {
        const field = data['value'] != null ? 'value' : (data['contents'] != null ? 'contents' : null);
        if (field != null) {
            data[field] = transformRawMsg(data[field], { plain });
        }
    } else if (action == 'show_item') {
        if (data['contents'] != null && typeof data['contents'] === 'object') {
            transformHoverItemPayload(data['contents'], plain);
        }
        transformHoverItemPayload(data, plain);
    } else if (action == 'show_entity') {
        if (data['contents'] != null && typeof data['contents'] === 'object' &&
            data['contents']['name'] != null) {
            data['contents']['name'] = transformRawMsg(data['contents']['name'], { plain });
        }
        if (data['name'] != null) {
            data['name'] = transformRawMsg(data['name'], { plain });
        }
    }
    return data;
}
function transformText(text, plain = false) {
    const value = plain ? (text == null ? "" : String(text)) : getNbtContent(text);
    if (value == null) return;
    if ((value + "") == '##!##FLAG##!##') return;
    if (modeId === "get") {
        if (String(value).trim() != "") writeLine(JSON.stringify(value) + "=");
        return;
    }
    if ((value + "").trim() == "") return value;

    const warped = warpPercent(value);
    if (Settings.noRepeat && keytmp[warped] != null) {
        return keytmp[warped];
    }

    let rpath = Settings.relativeFilePath;
    const regu = /^[0-9_a-z.]+$/;
    if (rpath != null) {
        rpath = rpath.replaceAll(" ", "_");
        rpath = rpath.replaceAll("/", ".");
        if (!(regu.test(rpath))) {
            rpath = pathLib.basename(Settings.relativeFilePath);
        }

    } else {
        rpath = pathLib.basename(Settings.relativeFilePath || "unknown.mcfunction");
    }
    rpath = rpath.replaceAll(".mcfunction", "");
    rpath = rpath.replaceAll(".json", "");
    rpath = rpath.replaceAll("data.", "");

    do {
        idx++;
        keyname = "mt." + rpath + ".key_" + idx;
    } while (Settings.result[keyname] != null)

    if (Settings.noRepeat) {
        keytmp[warped] = keyname;
    }
    Settings.result[keyname] = value;
    return keyname;
}
function warpPercent(textS) {

    let text = textS.replaceAll("%s", "§Ž");
    text = text.replaceAll("%", "%%");
    text = text.replaceAll("§Ž", "%s");
    return text;
}
function applyComponentPlain(value) {
    if (value == null) return "";
    if (typeof value === "string") return textValue(value, false);
    if (Array.isArray(value)) return value.map((item) => applyComponentPlain(item)).join("");
    if (typeof value !== "object") return String(value);
    let text = "";
    if (value.text != null) {
        text += textValue(value.text, false);
    } else if (value.translate != null) {
        const key = textValue(value.translate, false);
        const lang = Settings.result;
        if (lang != null && Object.prototype.hasOwnProperty.call(lang, key)) {
            text += String(lang[key]);
        } else if (value.fallback != null) {
            text += textValue(value.fallback, false);
        } else {
            text += key;
        }
    } else if (value.fallback != null) {
        text += textValue(value.fallback, false);
    }
    if (Array.isArray(value.extra)) text += applyComponentPlain(value.extra);
    return text;
}

function applyTranslationArguments(template, args) {
    if (!Array.isArray(args) || args.length === 0) return String(template);
    let index = 0;
    return String(template).replace(/%(\d+\$)?s|%%/g, (match, position) => {
        if (match === "%%") return "%";
        if (position != null) {
            const at = parseInt(position, 10) - 1;
            return at >= 0 && at < args.length ? applyComponentPlain(args[at]) : match;
        }
        return index < args.length ? applyComponentPlain(args[index++]) : match;
    });
}

function transformRawMsg(data, options = {}) {
    const plain = options.plain === true;
    if (data == null) return "";
    if (data == "##!##FLAG##!##") return "";
    if (Array.isArray(data)) {
        for (let i = 0; i < data.length; i++) {
            data[i] = transformRawMsg(data[i], options);
        }
        return data;
    } else if (typeof data === 'object') {
        if (data['click_event'] != null) {
            data['click_event'] = transformClickEvent(data['click_event'], plain);
        }
        if (isLegacyFormat() && data['clickEvent'] != null) {
            data['clickEvent'] = transformClickEvent(data['clickEvent'], plain);
        }
        if (data['hover_event'] != null) {
            data['hover_event'] = transformHoverEvent(data['hover_event'], plain);
        }
        if (isLegacyFormat() && data['hoverEvent'] != null) {
            data['hoverEvent'] = transformHoverEvent(data['hoverEvent'], plain);
        }
        if (data['extra'] != null) {
            data['extra'] = transformRawMsg(data['extra'], options);
        }
        if (data['with'] != null) {
            data['with'] = transformRawMsg(data['with'], options);
        }
        if (data['selector'] != null) {
            const selector = transformSelector(textValue(data['selector'], plain));
            data['selector'] = plain ? selector : warpKey(selector);
        }
        if (modeId === "reskey" && data['translate'] != null) {
            let keyname = textValue(data['translate'], plain);
            if (data['fallback'] != null) {
                Settings.result[keyname] = textValue(data['fallback'], plain);
            }
            else {
                Settings.result[keyname] = textValue(data['translate'], plain);
            }
        }
        if (modeId === "apply" && data['translate'] != null) {
            const keyname = textValue(data['translate'], plain);
            const lang = Settings.result;
            if (lang != null && Object.prototype.hasOwnProperty.call(lang, keyname)) {
                const translated = applyTranslationArguments(lang[keyname], data['with']);
                data['text'] = translated;
                delete data['translate'];
                delete data['fallback'];
                delete data['with'];
            }
        }
        if (modeId === "apply" && Settings.applyTextMap != null && data['text'] != null) {
            const original = textValue(data['text'], plain);
            if (Object.prototype.hasOwnProperty.call(Settings.applyTextMap, original)) {
                data['text'] = Settings.applyTextMap[original];
            }
        }
        if (modeId !== "apply" && data['text'] != null) {
            let text = textValue(data['text'], plain);
            if (MacOSMode) {
                const regex = /\$\([a-zA-Z0-9_]+\)/g;
                let arr = text.match(regex);
                text = text.replace(regex, "%s");
                if (arr && arr.length > 0) {
                    data['with'] = arr;
                }
            }

            data['translate'] = transformText(text, true);
            data['fallback'] = warpPercent(text);
            delete data['text'];
        }
        return data;
    } else {
        if (modeId === "apply") {
            const original = textValue(data, plain);
            if (Settings.applyTextMap != null &&
                Object.prototype.hasOwnProperty.call(Settings.applyTextMap, original)) {
                return Settings.applyTextMap[original];
            }
            return data;
        }
        let text = textValue(data, plain);
        if (text.trim() == '') return data;
        let withC = []
        if (MacOSMode) {
            const regex = /\$\([a-zA-Z0-9_]+\)/g;
            let arr = text.match(regex);
            text = text.replace(regex, "%s");
            if (arr != null) if (arr.length > 0) {
                withC = arr;
            }
        }
        if (withC.length > 0)
            data = { fallback: warpPercent(text), translate: (transformText(text, true)), with: withC };
        else
            data = { fallback: warpPercent(text), translate: (transformText(text, true)) };
        return (data);
    }
}
function transformComponentValue(value, field) {
    let parsed;
    try {
        parsed = NBTools.ParseNBT(value);
    } catch (e) {
        writeDebugLine(e);
        return value;
    }
    try {
        if (field === "components") {
            if (parsed == null || typeof parsed !== "object" || Array.isArray(parsed)) {
                return value;
            }
            return NBTools.ToString(transformItemTags(parsed, "minecraft:stone"));
        }
        const key = String(field).includes(":") ? String(field) : "minecraft:" + field;
        const wrapper = {};
        wrapper[key] = parsed;
        const transformed = transformItemTags(wrapper, "minecraft:stone");
        if (transformed[key] == null) return value;
        return NBTools.ToString(transformed[key]);
    } catch (e) {
        writeDebugLine(e);
        return value;
    }
}

const {
    toNbtTextFromPathAndData,
    getNbtPathAndContent,
    transformDataPathWithArgs,
    transformDataPath,
    dealWithDataCommandArgWithArgs,
    dealWithDataCommandArgWithoutArgs
} = createDataPathHelpers({
    transformBlockTags,
    transformEntityTags,
    transformEntityItemTag,
    transformSelector,
    transformComponentValue,
    sentinel: "##!##FLAG##!##"
});

function transformCommand(command, newLine = true) {
    if (newLine)
        MacOSMode = false;
    if (command == "") return "";
    if (command.startsWith("#")) return command;

    let comArgs = [];
    try {
        comArgs = parseCommand(command);
        // writeLine(comArgs);
        // console.log(comArgs[2])
    } catch (error) {
        writeLine("## " + error.name + ": " + error.message);
        writeDebugLine(error);
        return command;
    }
    if (comArgs.length <= 0) {
        writeLine("## " + error.name + ": " + error.message);
        return command;
    }
    let cmdRoot = comArgs[0];
    let cmdRootR = cmdRoot;
    if (cmdRoot.startsWith("/")) cmdRootR = cmdRoot.substring(1);
    else if (cmdRoot.startsWith("$")) {
        if (newLine)
            MacOSMode = true;
        writeLine("## WARNING: Macros not fully supported yet.")
        // return command;
        writeLine("# Original Command: " + command);
        cmdRootR = cmdRoot.substring(1);
    }

    try {
        switch (cmdRootR) {
            case 'summon':
                if (comArgs.length < 2) {
                    writeLine(ERROR_MESSAGES.NOT_ENOUGHT_ARGUMENTS);
                    return command;
                }
                if (comArgs.length < 5) {
                    writeLine(ERROR_MESSAGES.NOT_ENOUGHT_ARGUMENTS);
                    return command;
                    //summon s x y z
                }
                if (comArgs.length == 5) {
                    return command;
                }
                let result = `${comArgs[0]} ${comArgs[1]} ${comArgs[2]} ${comArgs[3]} ${comArgs[4]} ${NBTools.ToString(transformEntityTags(NBTools.ParseNBT(comArgs[5]), comArgs[1]))}`;
                return result;
            case 'clear':
                if (comArgs.length < 2) {
                    return command;
                } else if (comArgs.length == 2) {
                    let selector = transformSelector(comArgs[1]);
                    return `${cmdRoot} ${selector}`;
                } else {
                    let selector = transformSelector(comArgs[1]);
                    // console.log(comArgs[2])
                    let item = transformItem(comArgs[2], null);
                    let extra = "";
                    if (comArgs.length == 4) {
                        extra = " " + comArgs[3];
                    }
                    return `${cmdRoot} ${selector} ${item}${extra}`;
                }
            case 'setblock':
                //setblock x y z block
                var tmp = "";
                for (let i = 0; i < 4; i++) {
                    if (comArgs[i] == undefined) {
                        writeLine(ERROR_MESSAGES.NOT_ENOUGHT_ARGUMENTS);
                        return command;
                    }
                    tmp += (tmp == "" ? "" : " ") + `${comArgs[i]}`;
                }
                let block = transformBlock(comArgs[4]);
                tmp += " " + block;

                for (let i = 5; i < comArgs.length; i++) {
                    tmp += (tmp == "" ? "" : " ") + `${comArgs[i]}`;
                }
                return `${tmp}`;
                break;
            case 'fill':
                //fill x y z x y z block
                var tmp = "";
                for (let i = 0; i < 7; i++) {
                    if (comArgs[i] == undefined) {
                        writeLine(ERROR_MESSAGES.NOT_ENOUGHT_ARGUMENTS);
                        return command;
                    }
                    tmp += (tmp == "" ? "" : " ") + `${comArgs[i]}`;
                }
                if (comArgs.length >= 9) {
                    let block = transformBlock(comArgs[7]);
                    tmp += " " + block;
                    if (comArgs[8] == 'replace') {
                        let block2 = comArgs[9];
                        if (block2 != undefined) {
                            block2 = transformBlock(block2);
                            tmp += " replace " + block2;
                        }
                    } else {
                        for (let i = 8; i < comArgs.length; i++) {
                            tmp += (tmp == "" ? "" : " ") + `${comArgs[i]}`;
                        }
                    }
                    return `${tmp}`;
                } else {
                    let block = transformBlock(comArgs[7]);

                    return `${tmp} ${block}`;
                }
                break;
            case 'team':
                var i = 0;
                if (comArgs[++i] == 'modify') {
                    let team_name = comArgs[++i];
                    let team_modify_type = comArgs[++i];
                    if (["prefix", "suffix"].includes(team_modify_type)) {
                        let text = transformTellraw(comArgs[++i]);
                        return `${comArgs[0]} modify ${team_name} ${team_modify_type} ${text}`;
                    } else {
                        return command;
                    }

                } else {
                    return command;
                }
            case 'scoreboard':
                var i = 0;
                if (comArgs[++i] == 'players') if (comArgs[++i] == 'display') if (comArgs[++i] == 'name') {
                    let scb_name = comArgs[++i];
                    let scb_obj = comArgs[++i];
                    let text = transformTellraw(comArgs[++i]);
                    return `${comArgs[0]} players display name ${scb_name} ${scb_obj} ${text}`;

                } else {
                    return command;
                }
            case 'bossbar':
                var i = 0;
                if (comArgs[++i] == 'set') {
                    let bossbar_name = comArgs[++i];
                    if (comArgs[++i] == 'name') {
                        let text = transformTellraw(comArgs[++i]);
                        return `${comArgs[0]} set ${bossbar_name} name ${text}`;
                    } else {
                        return command;
                    }
                } else {
                    return command;
                }
                break;
            case 'data':
                let res = "";
                var i = 0;
                res = comArgs[i];
                let type = comArgs[++i];
                switch (type) {
                    case 'remove':
                        res += ` ${type} ${dealWithDataCommandArgWithoutArgs(comArgs, ++i).result}`;
                        return res;
                    case 'get':
                        let fuck = dealWithDataCommandArgWithoutArgs(comArgs, ++i)
                        i = fuck.offset;
                        let mutiply = comArgs[++i];
                        res += ` ${type} ${fuck.result}${(mutiply == "" || mutiply == null ? "" : " " + mutiply)}`;
                        return res;
                    case 'modify':
                        let tresult = dealWithDataCommandArgWithArgs(comArgs, ++i);
                        let path = tresult.path;
                        i = tresult.offset;
                        let controlType = comArgs[++i];
                        let dresult = null;
                        let data = null;
                        let fromType = "", ress = null;
                        res += ` ${type} ${tresult.result}`;
                        switch (controlType) {
                            case 'set':
                                fromType = comArgs[++i];
                                if (fromType == 'value') {
                                    data = comArgs[++i];
                                    let ress = transformDataPathWithArgs(path, tresult.type, data);
                                    res += ` ${ress.path} ${controlType} ${fromType} ${(ress.data)}`;
                                    break;
                                }
                                if (fromType == 'string') {
                                    writeLine(ERROR_MESSAGES.UNSUPPORTED);
                                    return command;
                                }
                                dresult = dealWithDataCommandArgWithoutArgs(comArgs, ++i);
                                ress = transformDataPathWithArgs(path, tresult.type, "##!##FLAG##!##");
                                writeLine(ERROR_MESSAGES.WARNING_MAY_CAUSE_PROBLEM)
                                res += ` ${ress.path} ${controlType} ${fromType} ${(dresult.result)}`;

                                break;
                            case 'insert':
                                insertIdx = comArgs[++i];
                                fromType = comArgs[++i];
                                if (fromType == 'value') {
                                    data = comArgs[++i];
                                    let ress = transformDataPathWithArgs(path, tresult.type, [data]);
                                    res += ` ${ress.path} ${controlType} ${insertIdx} ${fromType} ${(ress.data)}`;
                                    break;
                                }
                                if (fromType == 'string') {
                                    writeLine(ERROR_MESSAGES.UNSUPPORTED);
                                    return command;
                                }
                                dresult = dealWithDataCommandArgWithoutArgs(comArgs, ++i);
                                ress = transformDataPathWithArgs(path, tresult.type, "##!##FLAG##!##");
                                writeLine(ERROR_MESSAGES.WARNING_MAY_CAUSE_PROBLEM)
                                res += ` ${ress.path} ${controlType} ${insertIdx} ${fromType} ${(dresult.result)}`;
                                break;
                            default:
                                transformDataPathWithArgs(path, [data]);
                                fromType = comArgs[++i];
                                if (fromType == 'value') {
                                    data = comArgs[++i];
                                    let ress = transformDataPathWithArgs(path, tresult.type, [data]);
                                    res += ` ${ress.path} ${controlType} ${fromType} ${(ress.data)}`;
                                    break;
                                }
                                if (fromType == 'string') {
                                    writeLine(ERROR_MESSAGES.UNSUPPORTED);
                                    return command;
                                }
                                dresult = dealWithDataCommandArgWithoutArgs(comArgs, ++i);
                                ress = transformDataPathWithArgs(path, tresult.type, "##!##FLAG##!##");
                                writeLine(ERROR_MESSAGES.WARNING_MAY_CAUSE_PROBLEM)
                                res += ` ${ress.path} ${controlType} ${fromType} ${(dresult.result)}`;
                                break;
                        }

                        return res;
                    case 'merge':
                        writeLine(ERROR_MESSAGES.WARNING_MAY_CAUSE_PROBLEM);
                        let tresult2 = dealWithDataCommandArgWithoutArgs(comArgs, ++i);
                        i = tresult2.offset;
                        res += ` ${type} ${tresult2.result}`;
                        return res;
                    default:
                        throw new SyntaxError(ERROR_MESSAGES.UNKNOWN_ARGUMENTS)
                }
                break;
            case 'execute':
                var tmp = "", i = 0;
                while (i < comArgs.length && comArgs[i] != 'run') {
                    if (comArgs[i] == 'if' || comArgs[i] == 'unless') {
                        let ifOrUnless = comArgs[i];
                        i++;//Skip if or unless
                        let testType = comArgs[i];
                        if (testType == 'data') {
                            i++;
                            let transformResult = dealWithDataCommandArgWithoutArgs(comArgs, i);
                            i = transformResult.offset;
                            let result = transformResult.result;
                            tmp += (tmp == "" ? "" : " ") + `${ifOrUnless} ${testType} ` + result;
                        } else if (testType == 'entity') {
                            i++;
                            let selector = transformSelector(comArgs[i]);
                            tmp += (tmp == "" ? "" : " ") + `${ifOrUnless} ${testType} ` + selector;
                        } else if (testType == 'block') {
                            let x = comArgs[++i];
                            let y = comArgs[++i];
                            let z = comArgs[++i];
                            let block = transformBlock(comArgs[++i]);
                            let result = `${x} ${y} ${z} ${block}`;
                            tmp += (tmp == "" ? "" : " ") + `${ifOrUnless} ${testType} ` + result;
                        } else {
                            tmp += (tmp == "" ? "" : " ") + `${ifOrUnless} ${testType}`;
                        }
                    } else if (comArgs[i] == 'store') {
                        let storeResultType = comArgs[++i]; // result or success
                        let tresult = dealWithDataCommandArgWithoutArgs(comArgs, ++i)
                        tmp += (tmp == "" ? "" : " ") + "store " + storeResultType + " " + tresult.result;
                        i = tresult.offset;
                    } else if (comArgs[i].startsWith("@")) {
                        let selector = transformSelector(comArgs[i]);
                        tmp += (tmp == "" ? "" : " ") + selector;
                    } else {
                        tmp += (tmp == "" ? "" : " ") + comArgs[i];
                    }
                    i++;
                }
                i++; // Skip 'run'
                if (i < comArgs.length) {
                    let executeCommand = "";
                    for (let j = i; j < comArgs.length; j++) {
                        executeCommand += (executeCommand == "" ? "" : " ") + comArgs[j];
                    }
                    tmp += " run " + transformCommand(executeCommand, false);
                }
                return tmp;
            case 'give':
                if (comArgs.length <= 2) {
                    writeLine(ERROR_MESSAGES.NOT_ENOUGHT_ARGUMENTS);
                    return command;
                } else {
                    let selector = transformSelector(comArgs[1]);
                    let item = transformItem(comArgs[2]);
                    let extra = "";
                    for (let i = 3; i < comArgs.length; i++) {
                        extra += " " + comArgs[i];
                    }
                    return `${cmdRoot} ${selector} ${item}${extra}`;
                }
            case 'tellraw':

                let selector = transformSelector(comArgs[1]);

                let text = transformTellraw(comArgs[2]);

                return `${cmdRoot} ${selector} ${text}`;
                break;
            case 'title':
                let selectort = transformSelector(comArgs[1]);
                let ttype = comArgs[2];
                switch (ttype) {
                    case 'title':
                    case 'subtitle':
                    case 'actionbar':
                        let textt = transformTellraw(comArgs[3]);
                        return `${cmdRoot} ${selectort} ${ttype} ${textt}`;
                    default:
                        return command;
                }
                break;
            case 'item':
                if (comArgs.length <= 2) {
                    writeLine(ERROR_MESSAGES.NOT_ENOUGHT_ARGUMENTS);
                    return command;
                } else {
                    if (comArgs[1] == 'replace') {
                        if (comArgs[2] == 'block') {
                            if (comArgs.length < 8) {
                                writeLine(ERROR_MESSAGES.NOT_ENOUGHT_ARGUMENTS);
                                return command;
                            }
                            if (comArgs[7] == 'with') {
                                if (comArgs.length < 9) {
                                    writeLine(ERROR_MESSAGES.NOT_ENOUGHT_ARGUMENTS);
                                    return command;
                                }
                                let item = transformItem(comArgs[8]);
                                let position = (comArgs[6]);
                                let count = comArgs[9];
                                if (count !== undefined)
                                    return `${cmdRoot} replace block ${comArgs[3]} ${comArgs[4]} ${comArgs[5]} ${position} with ${item} ${count}`;
                                return `${cmdRoot} replace block ${comArgs[3]} ${comArgs[4]} ${comArgs[5]} ${position} with ${item}`;
                            }
                        } else if (comArgs[2] == 'entity') {
                            if (comArgs.length < 6) {
                                writeLine(ERROR_MESSAGES.NOT_ENOUGHT_ARGUMENTS);
                                return command;
                            }
                            if (comArgs[5] == 'with') {
                                if (comArgs.length < 7) {
                                    writeLine(ERROR_MESSAGES.NOT_ENOUGHT_ARGUMENTS);
                                    return command;
                                }
                                let selector = transformSelector(comArgs[3]);
                                let position = comArgs[4];
                                let item = transformItem(comArgs[6]);
                                let count = comArgs[7];
                                if (count !== undefined)
                                    return `${cmdRoot} replace entity ${selector} ${position} with ${item} ${count}`;
                                return `${cmdRoot} replace entity ${selector} ${position} with ${item}`;
                            }
                        }
                    }


                }
            default:
                // let i = 0;
                let tmpp = "";
                for (let j = 0; j < comArgs.length; j++) {
                    if (comArgs[j].startsWith("@")) {
                        let selector = transformSelector(comArgs[j]);
                        tmpp += (tmpp == "" ? "" : " ") + selector;
                    } else {
                        tmpp += (tmpp == "" ? "" : " ") + comArgs[j];
                    }
                }
                return tmpp;
            // case 'clear':
        }
    } catch (error) {
        writeDebugLine(error);
        writeLine("## Error while transformating command: " + error.message);
    }
    return command;
}
function transformSelector(selectorText) {
    let selector = parseSelectorArg(selectorText);
    let not = false;
    if (selector.components != undefined) for (let i in selector.components) {
        let obj = selector.components[i];
        if (obj.key == 'nbt') {
            let NBTs = obj.value;
            if (NBTs.startsWith("!")) { not = true; NBTs = NBTs.substring(1); }
            else not = false;
            obj.value = (not ? "!" : "") + NBTools.ToString(transformEntityTags(NBTools.ParseNBT(NBTs), "player"));
        }
    }
    // console.log(selector)
    return toSelectorText(selector);
}
function transformEntityItemTag(itemTag) {
    // console.log(itemTag)
    // console.log(itemTag)
    if (itemTag == null) return {};
    let id = itemTag.id;
    let rawid = getNbtContent(id);
    let count = getNbtContent(itemTag.count);
    let tag = itemTag.components;
    let slot = itemTag.Slot;
    let components = null;
    let result = { id: id, count: count };
    if (tag != undefined) {
        // console.log(tag)
        components = transformItemTags(tag, rawid);
        result['components'] = {};

        for (var key in components) {
            result['components'][componentKeyWithNamespace(key)] = components[key];
        }
    }
    if (slot != undefined) {
        result['Slot'] = slot;
    }

    return result;
}

function transformBlockItemTag(blockItemArrays) {
    let result = [];
    for (let i in blockItemArrays) {
        if (blockItemArrays[i] == null) result.push(null)
        else result.push(transformEntityItemTag(blockItemArrays[i]));
    }
    return result;
}
function transformBlock(blockText) {
    let item = parseItemArg(blockText);
    // console.log(NBTools.ToString(item.tags))

    if (item.tags != null) {
        let transformedTags = transformBlockTags(item.tags);
        item.tags = transformedTags;
    }
    return toItemText(item);
}
function transformItem(itemText, splitChar = null) {
    // console.log(itemText)
    let item = parseItemArg(itemText);
    if (modeId === "get") {
        if (item.components != null) {
            transformItemTags(item.components, item.id);
        }
        return itemText;
    }
    // console.log(NBTools.ToString(item.tags))
    if (item.tags != null && item.tags != "") {
        // return itemText;
        writeLine("## WARNING: Your commands shouldn't bring 'tags' in 1.20.5 and later");
    }
    if (item.components != null) {
        let transformedComponent = transformItemTags(item.components, item.id);
        item.components = transformedComponent;
        item.tags = undefined;
    }
    return toItemText(item, splitChar);
}
function transformBlockTags(tag) {
    if (tag['Items'] != undefined) {
        tag['Items'] = transformBlockItemTag(tag['Items']);
    }
    if (tag['CustomName'] != undefined) {
        tag['CustomName'] = transformItemComponentField(tag['CustomName']);
    }

    if (tag['front_text'] != undefined) {
        if (tag['front_text']['messages'] != undefined) {
            for (let i = 0; i < tag['front_text']['messages'].length; i++) {
                tag['front_text']['messages'][i] = transformItemComponentField(tag['front_text']['messages'][i]);
            }
        }
    }
    if (tag['back_text'] != undefined) {
        if (tag['back_text']['messages'] != undefined) {
            for (let i = 0; i < tag['back_text']['messages'].length; i++) {
                tag['back_text']['messages'][i] = transformItemComponentField(tag['back_text']['messages'][i]);
            }
        }
    }
    if (tag['Command'] != undefined) {
        tag['Command'] = warpKey(transformCommand(getNbtContent(tag['Command']), false));
    }

    return tag;
}
function transformEntityTags(tag, entityId = undefined) {
    // console.log(tag)
    if (tag['FireworksItem'] != undefined) {
        tag['FireworksItem'] = transformEntityItemTag(tag['FireworksItem']);
    }
    if (tag['DecorItem'] != undefined) {
        tag['DecorItem'] = transformEntityItemTag(tag['DecorItem']);
    }
    if (tag['equipment'] != undefined) {
        for (let i in tag['equipment']) {
            tag['equipment'][i] = transformEntityItemTag(tag['equipment'][i]);
        }
    }

    if (tag['CustomName'] != undefined) {
        tag['CustomName'] = transformItemComponentField(tag['CustomName']);
    }
    if (tag['text'] != undefined) {
        tag['text'] = transformItemComponentField(tag['text']);
    }
    if (tag['Item'] != undefined) {
        tag['Item'] = transformEntityItemTag(tag['Item']);
    }
    // writeDebugLine(tag)
    if (tag['Items'] != undefined) {
        tag['Items'] = transformBlockItemTag(tag['Items'])
    }
    if (tag['Inventory'] != undefined) {
        tag['Inventory'] = transformBlockItemTag(tag['Inventory'])
    }
    if (tag['SelectedItem'] != undefined) {
        tag['SelectedItem'] = transformEntityItemTag(tag['SelectedItem'])
    }

    if (tag['Passengers'] != undefined) {
        for (let i = 0; i < tag['Passengers'].length; i++) {
            let PassengersEntityId = tag['Passengers'][i]['id'];
            tag['Passengers'][i] = transformEntityTags(tag['Passengers'][i], PassengersEntityId);
        }
    }

    return tag;
}
function NBTStringParse(text) {
    if (typeof text == 'object') return text;
    let res = "";

    if (text.startsWith("'")) {
        text = text.replaceAll('"', "\\\"");
        res = transformTellraw(JSON.parse('"' + text.substring(1, text.length - 1) + '"'));
    } else if (text.startsWith('"')) {
        // console.log(text)

        res = transformTellraw(JSON.parse(text), text);
    } else {
        res = text;
    }
    if (res == null) return "";
    return res;
}
function transformItemComponentField(value) {
    if (value == null) return value;
    if (isLegacyFormat()) {
        const decoded = decodeLegacyJsonComponent(value);
        if (decoded != null) {
            if (modeId === "get") {
                transformRawMsg(decoded.component, { plain: true });
                return value;
            }
            const transformed = transformRawMsg(decoded.component, { plain: true });
            return encodeLegacyJsonComponent(transformed, decoded.quote);
        }
        if (typeof value === 'string') {
            if (modeId === "get") {
                transformRawMsg(value);
                return value;
            }
            const transformed = transformRawMsg(value);
            if (transformed != null && typeof transformed === 'object') {
                return encodeLegacyJsonComponent(NBTools.ToJSON(transformed), "'");
            }
            return value;
        }
        return transformRawMsg(value);
    }
    return transformRawMsg(value);
}

function transformItemTags(tag, itemId = undefined) {
    let components = {};
    // console.log(1)

    for (let key in tag) {
        let simplestKey = deleteNameSpace(key);
        // console.log(simplestKey)
        if (simplestKey.startsWith("!")) {
            simplestKey = simplestKey.substring(1);
        }
        switch (simplestKey) {
            case 'custom_name':
            case 'item_name':
                components[key] = transformItemComponentField(tag[key]);
                break;
            case 'lore':
                components[key] = [];
                for (let i = 0; i < tag[key].length; i++) {
                    components[key][i] = transformItemComponentField(tag[key][i]);
                }
                break;
            case 'written_book_content':
            case 'writable_book_content':
                components[key] = tag[key];
                let p = components[key]['pages'];
                if (p != null) {
                    for (let i = 0; i < p.length; i++) {
                        if (p[i] != null && typeof p[i] === 'object' && p[i].raw != undefined) {
                            p[i].raw = transformItemComponentField(p[i].raw);
                        } else {
                            p[i] = transformItemComponentField(p[i]);
                        }
                    }
                    components[key]['pages'] = p;
                }
                if (components[key]['title'] != null) {
                    const title = components[key]['title'];
                    if (typeof title === 'object' && title.raw != undefined) {
                        title.raw = transformItemComponentField(title.raw);
                    } else if (typeof title === 'string') {
                        components[key]['title'] = transformItemComponentField(title);
                    }
                }
                break;
            default:
                // console.log(simplestKey)
                if (components[key] === undefined) components[key] = {};
                components[key] = tag[key];
            // console.log(key)
            // Put it into custom_data
        }
    }

    return components;
}
    return { transformId, transformCommand, transformJSON, transformRawMsg, transformEntityTags, transformBlockTags, transformItemTags };
}

module.exports = { createTranslation };