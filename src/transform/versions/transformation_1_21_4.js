const { writeLine, writeDebugLine } = require("../../io/settings.js");
const { ERROR_MESSAGES } = require("../../io/messages.js");
const { defaultOrValue, parseCommand, parseSelectorArg, parseItemArg, parseBlockArg, toItemText, deleteNameSpace, toSelectorText } = require("../../command/mccommand.js");
const { NBTools, getNbtContent, warpKey, getNbtType } = require("../../nbt/NBTool.js");
const { componentKeyWithNamespace } = require("../shared/componentKey.js");
const { createDataPathHelpers } = require("../shared/dataPath.js");

const DATAPATH_TRANSFORMATION = [];
function transformId(array, id) {
    let res = array[id];
    if (res == undefined || res == "") return id;
    return res;
}

function parseTellrawArgument(text, fallback) {
    let value = typeof text === "string" ? text.trim() : text;
    if (typeof value !== "string") return value;
    if (value.startsWith("'") && value.endsWith("'")) {
        value = value.slice(1, -1);
    } else if (value.startsWith("\"") && value.endsWith("\"")) {
        try {
            value = JSON.parse(value);
        } catch (e) {
            // keep the original text; it may already be a bare component
        }
    }
    try {
        let parsed = JSON.parse(value);
        return parsed;
    } catch (e) {
        const trimmed = value.trim();
        if (trimmed.startsWith('{') || trimmed.startsWith('[')) {
            try {
                return NBTools.ParseNBT(trimmed);
            } catch (e2) {
                // fall through to a plain text component
            }
        }
        return { text: value === "" ? fallback : value };
    }
}

function transformTellraw(text, fallback = "") {
    const data = parseTellrawArgument(text, fallback);
    return JSON.stringify(transformRawMsg(data));
}
function transformClickEvent(data) {
    if (data['action'] == 'run_command' || data['action'] == 'suggest_command') {
        data['command'] = transformCommand(data['value']);
        delete data['value'];
    } else if (data['action'] == 'open_url') {
        data['url'] = data['value'];
        delete data['value'];
    } else if (data['action'] == 'change_page') {
        data['page'] = parseInt(data['value']);
        delete data['value'];
    }
    return data;
}
function transformHoverEvent(data) {
    if (data['action'] == 'show_text') {
        if (data['contents'] != null) {
            if (data['value'] == null) {
                data['value'] = data['contents'];
                delete data['contents'];
            }
        }
    } else if (data['action'] == 'show_item') {
        const contents = data['contents'];
        if (contents != null) {
            if (contents['id'] != null) data['id'] = contents['id'];
            if (contents['count'] != null) data['count'] = contents['count'];
            if (contents['components'] != null) data['components'] = contents['components'];
            delete data['contents'];
        }
    } else if (data['action'] == 'show_entity') {
        const contents = data['contents'];
        if (contents != null) {
            for (const field of ['name', 'id', 'uuid', 'type']) {
                if (contents[field] != null) data[field] = contents[field];
            }
            delete data['contents'];
        }
    }
    return data;

}
function transformRawMsg(data) {
    if (Array.isArray(data)) {
        for (let i = 0; i < data.length; i++) {
            transformRawMsg(data[i]);
        }
        return data;
    } else if (typeof data === 'object') {
        if (data['clickEvent'] != null) {
            data['click_event'] = transformClickEvent(data['clickEvent']);
            delete data['clickEvent'];
        }
        if (data['hoverEvent'] != null) {
            data['hover_event'] = transformHoverEvent(data['hoverEvent']);
            delete data['hoverEvent'];
        }
        if (data['extra'] != null) {
            transformRawMsg(data['extra']);
        }
        return data;
    } else {
        return (data);
    }
}
function componentNodeFromText(text) {
    if (text == null) return text;
    try {
        return NBTools.ParseNBT(text);
    } catch (e) {
        return text;
    }
}

// `data modify ... set value` receives a raw SNBT argument. Legacy JSON-string
// components inside filter paths must be converted just like item-stack NBT.
function findBalancedComponentEnd(text) {
    const stack = [];
    let quote = null;
    let escape = false;
    const pairs = { "}": "{", "]": "[" };
    for (let i = 0; i < text.length; i++) {
        const ch = text[i];
        if (quote != null) {
            if (escape) escape = false;
            else if (ch === "\\") escape = true;
            else if (ch === quote) quote = null;
        } else if (ch === "\"" || ch === "'") {
            quote = ch;
        } else if (ch === "{" || ch === "[") {
            stack.push(ch);
        } else if (ch === "}" || ch === "]") {
            if (stack.pop() !== pairs[ch]) return -1;
            if (stack.length === 0) return i;
        }
    }
    return -1;
}

function parseQuotedComponentText(value) {
    const text = String(value == null ? "" : value).trim();
    if (text.length < 2) return null;
    const quote = text[0];
    if (quote !== "'" && quote !== "\"") return null;
    let escaped = false;
    let close = -1;
    for (let i = 1; i < text.length; i++) {
        const ch = text[i];
        if (escaped) {
            escaped = false;
            continue;
        }
        if (ch === "\\") {
            escaped = true;
            continue;
        }
        if (ch === quote) {
            close = i;
            break;
        }
    }
    if (close < 0) return { error: "Unterminated text component value" };
    const trailing = text.slice(close + 1).trim();
    if (trailing !== "") {
        return { error: "Unexpected data after text component value: " + trailing };
    }
    if (quote === "\"") {
        try {
            return { content: JSON.parse(text) };
        } catch (e) {
            return { error: "Failed to parse text component value: " + e.message };
        }
    }
    const inner = text.slice(1, close);
    return {
        content: inner
            .replace(/\\'/g, "'")
            .replace(/\\\\/g, "\\")
    };
}

function transformLegacyComponentArgument(value) {
    if (value == null) return value;
    const text = String(value).trim();
    if (text === "") return value;
    if (text.startsWith("{") || text.startsWith("[")) {
        const end = findBalancedComponentEnd(text);
        if (end < 0) {
            writeLine("## WARNING: Unterminated text component value");
        } else if (text.slice(end + 1).trim() !== "") {
            writeLine("## WARNING: Unexpected data after text component value: " +
                text.slice(end + 1).trim());
        }
        return value;
    }
    const quoted = parseQuotedComponentText(value);
    if (quoted == null) return value;
    if (quoted.error != null) {
        writeLine("## WARNING: " + quoted.error);
        return value;
    }
    const content = quoted.content;
    let decoded;
    try {
        decoded = JSON.parse(content);
    } catch (e) {
        const trimmed = content.trim();
        if (trimmed.startsWith("{") || trimmed.startsWith("[") || trimmed.startsWith("\"")) {
            writeLine("## WARNING: Failed to parse text component value: " + e.message);
        }
        return value;
    }
    if (typeof decoded === "string") {
        // A JSON string component is already a valid modern string component;
        // keep `"x"` instead of expanding it to {text:"x"}.
        return JSON.stringify(decoded);
    }
    if (decoded == null || typeof decoded !== "object") return value;
    try {
        // Object/array components must also get clickEvent -> click_event and
        // command value -> command rewritten, exactly like tellraw arguments.
        const transformed = transformTellraw(JSON.stringify(decoded));
        return NBTools.ToString(NBTools.ParseNBT(transformed));
    } catch (e) {
        writeLine("## WARNING: Failed to transform text component value: " + e.message);
        return value;
    }
}

function transformComponentListArgument(value) {
    const text = String(value == null ? "" : value).trim();
    if (!text.startsWith("[")) return transformLegacyComponentArgument(value);
    let list;
    try {
        list = NBTools.ParseNBT(value);
    } catch (e) {
        writeLine("## WARNING: Failed to parse text component list: " + e.message);
        return value;
    }
    if (!Array.isArray(list)) return transformLegacyComponentArgument(value);
    let changed = false;
    const output = list.map((item) => {
        const serialized = NBTools.ToString(item);
        const transformed = transformLegacyComponentArgument(serialized);
        if (transformed !== serialized) changed = true;
        return componentNodeFromText(transformed);
    });
    return changed ? NBTools.ToString(output) : value;
}

function transformComponentsArgument(value) {
    let parsed;
    try {
        parsed = NBTools.ParseNBT(value);
    } catch (e) {
        writeLine("## WARNING: Failed to parse components value: " + e.message);
        return value;
    }
    if (parsed == null || typeof parsed !== "object" || Array.isArray(parsed)) return value;
    const result = {};
    for (const key in parsed) {
        const simplest = deleteNameSpace(key).replace(/^!/, "");
        if (simplest === "custom_name" || simplest === "item_name") {
            result[key] = componentNodeFromText(
                transformLegacyComponentArgument(NBTools.ToString(parsed[key]))
            );
        } else if (simplest === "lore") {
            result[key] = componentNodeFromText(
                transformComponentListArgument(NBTools.ToString(parsed[key]))
            );
        } else {
            result[key] = parsed[key];
        }
    }
    return NBTools.ToString(result);
}

function transformComponentValue(value, field) {
    if (field === "components") return transformComponentsArgument(value);
    const simplest = deleteNameSpace(String(field).replace(/^!/, ""));
    if (simplest === "lore") return transformComponentListArgument(value);
    if (simplest === "custom_name" || simplest === "item_name") {
        return transformLegacyComponentArgument(value);
    }
    return value;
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
    sentinel: "FLAG"
});

function transformCommand(command) {
    if (command == "") return "";
    if (command.startsWith("#")) return command;

    let comArgs = [];
    try {
        comArgs = parseCommand(command);
        // writeLine(comArgs);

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
        writeLine("## WARNING: Macros may be not fully supported yet.")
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
            case 'data':
                let res = "";
                var i = 0;
                res = comArgs[i];
                let type = comArgs[++i];
                switch (type) {
                    case 'get':
                        let fuck = dealWithDataCommandArgWithoutArgs(comArgs, ++i)
                        i = fuck.offset;
                        let mutiply = comArgs[++i];
                        res += ` ${type} ${fuck.result}${(mutiply == "" || mutiply == null ? "" : " " + mutiply)}`;
                        return res;
                    case 'remove':
                        res += ` ${type} ${dealWithDataCommandArgWithoutArgs(comArgs, ++i).result}`;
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
                                ress = transformDataPathWithArgs(path, tresult.type, "FLAG");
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
                                ress = transformDataPathWithArgs(path, tresult.type, "FLAG");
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
                                ress = transformDataPathWithArgs(path, tresult.type, "FLAG");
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
                    tmp += " run " + transformCommand(executeCommand);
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
    // console.log((item))
    if (item.tags != null) {
        let transformedTags = transformBlockTags(item.tags);
        item.tags = transformedTags;
    }
    return toItemText(item);
}
function transformItem(itemText, splitChar = '=') {
    // console.log(itemText)
    let item = parseItemArg(itemText);

    // console.log(NBTools.ToString(item.tags))
    if (item.tags != null && item.tags != "") {
        // return itemText;
        writeLine("## WARNING: Your commands shouldn't bring 'tags' in 1.21.4");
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
        tag['CustomName'] = parseJsonComponent(tag['CustomName']);
    }
    if (tag['front_text'] != undefined) {
        if (tag['front_text']['messages'] != undefined) {
            for (let i = 0; i < tag['front_text']['messages'].length; i++) {
                tag['front_text']['messages'][i] = transformRawMsg(NBTools.ParseNBT(NBTStringParse(tag['front_text']['messages'][i])));
            }
        }
    }
    if (tag['back_text'] != undefined) {
        if (tag['back_text']['messages'] != undefined) {
            for (let i = 0; i < tag['back_text']['messages'].length; i++) {
                tag['back_text']['messages'][i] = transformRawMsg(NBTools.ParseNBT(NBTStringParse(tag['back_text']['messages'][i])));
            }
        }
    }
    // if(tag[''])
    // if (tag['FlowerPos'] != undefined) {
    //     tag['flower_pos'] = transformBlockItemTag(tag['FlowerPos']);
    //     delete tag['FlowerPos'];
    // }
    // if (tag['ExitPortal'] != undefined) {
    //     tag['exit_portal'] = transformBlockItemTag(tag['ExitPortal']);
    //     delete tag['ExitPortal'];
    // }
    return tag;
}
function transformEntityTags(tag, entityId = undefined) {
    // console.log(tag)
    if (tag['FireworksItem'] != undefined) {
        tag['FireworksItem'] = transformEntityItemTag(tag['FireworksItem']);
    }
    if (tag['ArmorItems'] != undefined) {
        let position = ["feet", "legs", "chest", "head"]
        if (tag['equipment'] == null)
            tag['equipment'] = {}
        for (let i in tag['ArmorItems']) {
            if (tag['ArmorItems'][i] != null) if (JSON.stringify(tag['ArmorItems'][i]) != "{}")
                tag['equipment'][position[i]] = transformEntityItemTag(tag['ArmorItems'][i]);
        }
        delete tag['ArmorItems'];
    }
    if (tag['DecorItem'] != undefined) {
        tag['DecorItem'] = transformEntityItemTag(tag['DecorItem']);
    }
    if (tag['HandItems'] != undefined) {
        let position = ["mainhand", "offhand"]
        if (tag['equipment'] == null)
            tag['equipment'] = {}
        for (let i in tag['HandItems']) {
            if (tag['HandItems'][i] != null) if (JSON.stringify(tag['HandItems'][i]) != "{}")
                tag['equipment'][position[i]] = transformEntityItemTag(tag['HandItems'][i]);
        }
        delete tag['HandItems'];
    }
    if (tag['ArmorDropChances']) {
        let position = ["feet", "legs", "chest", "head"]

        if (tag['drop_chances'] == null)
            tag['drop_chances'] = {}
        for (let i in tag['ArmorDropChances']) {
            if (tag['ArmorDropChances'][i] != null) if (JSON.stringify(tag['ArmorDropChances'][i]) != "{}")
                tag['drop_chances'][position[i]] = (tag['ArmorDropChances'][i]);
        }
        delete tag['ArmorDropChances'];
    }
    if (tag['HandDropChances']) {
        let position = ["mainhand", "offhand"]

        if (tag['drop_chances'] == null)
            tag['drop_chances'] = {}
        for (let i in tag['HandDropChances']) {
            if (tag['HandDropChances'][i] != null) if (JSON.stringify(tag['HandDropChances'][i]) != "{}")
                tag['drop_chances'][position[i]] = (tag['HandDropChances'][i]);
        }
        delete tag['HandDropChances'];
    }

    if (tag['CustomName'] != undefined) {
        tag['CustomName'] = parseJsonComponent(tag['CustomName']);
    }
    if (tag['text'] != undefined) {
        tag['text'] = parseJsonComponent(tag['text']);
    }

    if (tag['Passengers'] != undefined) {
        for (let i = 0; i < tag['Passengers'].length; i++) {
            let PassengersEntityId = tag['Passengers'][i]['id'];
            tag['Passengers'][i] = transformEntityTags(tag['Passengers'][i], PassengersEntityId);
        }
    }
    // if (tag['FlowerPos'] != undefined) {
    //     tag['hive_pos'] = tag['FlowerPos'];
    //     delete tag['FlowerPos'];
    // }
    // if (tag['HivePos'] != undefined) {
    //     tag['flower_pos'] = tag['HivePos'];
    //     delete tag['HivePos'];
    // }

    // if (tag['PatrolTarget'] != undefined) {
    //     tag['patrol_target'] = tag['PatrolTarget'];
    //     delete tag['PatrolTarget'];
    // }
    // if (tag['WanderTarget'] != undefined) {
    //     tag['wander_target'] = tag['WanderTarget'];
    //     delete tag['WanderTarget'];
    // }
    // if (tag['Leash'] != undefined) {
    //     tag['leash'] = tag['Leash'];
    //     delete tag['Leash'];
    // }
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
    return tag;
}
function hideComponentsInTooltip(components, key) {
    if (components['minecraft:tooltip_display'] == null) {
        components['minecraft:tooltip_display'] = { hidden_components: [] };
    }
    if (components['minecraft:tooltip_display']["hidden_components"] == null) {
        components['minecraft:tooltip_display']["hidden_components"] = [];
    }
    if (key == 'hide_tooltip') {
        components['minecraft:tooltip_display']['hide_tooltip'] = true;
    }
    if (Array.isArray(key)) {
        for (let i = 0; i < key.length; i++) {
            components['minecraft:tooltip_display']["hidden_components"].push(key[i]);
        }
    } else
        components['minecraft:tooltip_display']["hidden_components"].push(key);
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
// Convert a plain JSON component into the legacy NBTools shape. ToString's
// getNbtType now reports plain text as "string", so decoded JSON strings must
// be stored as quoted legacy strings to keep their text type.
function toLegacyShape(value) {
    if (value == null) return "";
    if (typeof value === 'boolean') return value;
    if (typeof value === 'bigint') return `${value}L`;
    if (typeof value === 'number') return String(value);
    if (typeof value === 'string') return JSON.stringify(value);
    if (Array.isArray(value)) return value.map((item) => toLegacyShape(item));
    if (typeof value === 'object') {
        const map = {};
        for (const key of Object.keys(value)) map[key] = toLegacyShape(value[key]);
        return map;
    }
    return value;
}

function parseJsonComponent(value) {
    const parsed = NBTStringParse(value);
    if (typeof parsed === 'object') return parsed;
    if (typeof parsed === 'string') {
        const trimmed = parsed.trim();
        if (trimmed.startsWith('{') || trimmed.startsWith('[')) {
            try {
                return toLegacyShape(JSON.parse(trimmed));
            } catch (e) {
                return JSON.stringify(parsed);
            }
        }
        if (parsed.startsWith('"') && parsed.endsWith('"')) {
            return parsed;
        }
        return JSON.stringify(parsed);
    }
    return parsed;
}
function toNbtComponent(value) {
    if (typeof value !== 'string') return value;
    let text = value.trim();
    if (text.startsWith("'") && text.endsWith("'")) {
        text = text.slice(1, -1);
    } else if (text.startsWith('"') && text.endsWith('"')) {
        try {
            text = JSON.parse(text);
        } catch (e) {
            return value;
        }
        if (typeof text !== 'string') return toLegacyShape(text);
    }
    text = text.trim();
    if ((text.startsWith('{') && text.endsWith('}')) ||
        (text.startsWith('[') && text.endsWith(']'))) {
        try {
            return toLegacyShape(JSON.parse(text));
        } catch (e) {
            return value;
        }
    }
    return JSON.stringify(text);
}
function transformItemTags(tag, itemId = undefined) {
    let components = {};
    // console.log(1)
    // console.log(tag)
    for (let key in tag) {
        let simplestKey = deleteNameSpace(key);
        if (simplestKey.startsWith("!")) {
            simplestKey = simplestKey.substring(1);
        }
        // console.log(simplestKey)
        // console.log(simplestKey)

        switch (simplestKey) {
            case 'custom_name':
            case 'item_name':
                components[key] = NBTools.ParseNBT(NBTStringParse(tag[key]));
                break;
            case 'lore':
                components[key] = [];
                for (let i = 0; i < tag[key].length; i++) {
                    components[key][i] = NBTools.ParseNBT(NBTStringParse(tag[key][i]));
                }
                break;
            case 'written_book_content':
                components[key] = tag[key];
                let p = components[key]['pages'];
                for (let i = 0; i < p.length; i++) {
                    if (p[i] != null && typeof p[i] === 'object' && p[i].raw != undefined) {
                        p[i].raw = transformRawMsg(toNbtComponent(p[i].raw));
                    } else {
                        p[i] = transformRawMsg(toNbtComponent(p[i]));
                    }
                }
                components[key]['pages'] = p;
                break;
            case 'attribute_modifiers':
                if (tag[key]['modifiers'] != null)
                    components[key] = tag[key]['modifiers'];
                else
                    components[key] = tag[key];
                if (tag[key]['show_in_tooltip'] == false) {
                    hideComponentsInTooltip(components, key);
                }
                break;
            case 'dyed_color':
                if (tag[key]['rgb'] != null)
                    components[key] = tag[key]['rgb'];
                else components[key] = tag[key];
                if (tag[key]['show_in_tooltip'] == false) {
                    hideComponentsInTooltip(components, key);
                }
                break;
            case 'enchantments':
            case 'stored_enchantments':
                if (tag[key]['levels'] != null)
                    components[key] = tag[key]['levels'];
                else {
                    components[key] = tag[key];
                }
                if (tag[key]['show_in_tooltip'] == false) {
                    hideComponentsInTooltip(components, key);
                }

                break;
            case 'trim':
            case 'jukebox_playable':
            case 'unbreakable':
                if (tag[key]['show_in_tooltip'] == false) {
                    hideComponentsInTooltip(components, key);
                    delete tag[key]['show_in_tooltip'];
                }
                components[key] = tag[key];
                break;
            case 'weapon':
                if (tag[key]['damage_per_attack'] != undefined) {
                    tag[key]['item_damage_per_attack'] = tag[key]['damage_per_attack'];
                    delete tag[key]['damage_per_attack'];
                }
                components['weapon'] = tag[key];
                break;
            case 'can_break':
            case 'can_place_on':
                if (tag[key]['predicates'] != null)
                    components[key] = tag[key]['predicates'];
                else components[key] = tag[key];
                if (tag[key]['show_in_tooltip'] == false) {
                    hideComponentsInTooltip(components, key);
                }

                break;
            case 'hide_additional_tooltip':
                hideComponentsInTooltip(components, ['potion_contents', 'potion_duration_scale']);
                break;
            case 'hide_tooltip':
                hideComponentsInTooltip(components, "hide_tooltip");
                break;
            case 'fire_resistant':
                writeLine("## WARNING: NOT SUPPORTED YET FOR '" + key + "'.")
            default:
                // console.log(simplestKey)
                if (components[key] === undefined) components[key] = null;
                components[key] = tag[key];
            // console.log(key)
            // Put it into custom_data
        }
    }

    return components;
}
function modifyLootTableTree(data) {
    for (let i in data) {
        if (i === 'functions') {
            let itemid = data['name'];
            if (itemid == null) itemid = "air";
            else itemid = itemid + "";
            for (let j in data[i]) {
                let functionType = data[i][j]['function'];
                if (deleteNameSpace(functionType) == 'set_components') {
                    let nbt = data[i][j]['components'];
                    try {
                        let components = transformItemTags(NBTools.ParseNBT(nbt), itemid);
                        data[i][j]['components'] = {}
                        for (let k in components) {
                            data[i][j]['components'][k] = NBTools.ToJSON(components[k]);

                        }
                    } catch (e) {
                        writeDebugLine(e);
                    }

                }
            }
        } else {
            if (typeof data[i] === 'object')
                modifyLootTableTree(data[i]);
        }
    }
}
function transformJSON(data) {
    try {
        let dat = JSON.parse(data);
        if (dat['pools'] != null) {
            modifyLootTableTree(dat['pools']);
            return JSON.stringify(dat, null, "    ");
        } else {
            return data;
        }
    } catch (e) {
        writeDebugLine(e);
    }
    return data;
}
module.exports = { transformId, transformJSON, transformCommand }
