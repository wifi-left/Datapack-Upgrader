const { writeLine, writeDebugLine } = require("../../io/settings.js");
const { NBTools, getNbtContent, warpKey, getNbtType } = require("../../nbt/NBTool.js");

const DATAPATH_TRANSFORMATION = [];

// The four transformation modules used to carry their own copy of this block.
// The factory keeps the module-specific tag transformers injectable.
function createDataPathHelpers(deps) {
    const {
        transformBlockTags,
        transformEntityTags,
        transformEntityItemTag,
        transformSelector,
        transformComponentValue,
        sentinel = "FLAG"
    } = deps;

    function toNbtTextFromPathAndData(path, data = "") {
        if (path == null) return data;
        if (path == "") return data;
        if (path == "{}") return data;
        let text = path;
        let pathStack = [];
        var stack = [];
        var tempStr = '';
        var fanXieGang = 0;
        for (var i = 0; i < text.length; i++) {
            if (text[i] == "\"" && fanXieGang == 0) {
                tempStr += text[i];
                if (stack[stack.length - 1] == "\"") stack.pop()
                else stack.push("\"");
            } else if (stack[stack.length - 1] != '"' && stack[stack.length - 1] != "'") {
                if (text[i] == '[') {
                    pathStack.push(tempStr)
                    tempStr = text[i];
                    stack.push('[');
                } else if (text[i] == ']') {
                    if (stack[stack.length - 1] == '[') { tempStr += text[i]; pathStack.push(tempStr); tempStr = ""; stack.pop(); }
                    else {
                        throw SyntaxError("Unexpected '" + text[i] + "' in " + (i));
                    }
                } else if (text[i] == '{') {
                    pathStack.push(tempStr)
                    tempStr = text[i];
                    stack.push('{');
                    for (i = i + 1; i < text.length && stack[stack.length - 1] == '{'; i++) {
                        if (text[i] == '}') {
                            tempStr += text[i]; stack.pop();
                        } else if (text[i] == '{') {
                            tempStr += text[i]; stack.push('{');
                        } else {
                            tempStr += text[i];
                        }
                    }
                    pathStack.push(tempStr);
                    continue;
                } else if (text[i] == '.') {
                    if (tempStr != "") {
                        pathStack.push(tempStr);
                        tempStr = "";
                        stack.pop();
                    }
                } else {
                    tempStr += text[i];
                }
            } else {
                tempStr += text[i];
            }
            if (fanXieGang) fanXieGang = 0;
            else if (text[i] == '\\') {
                fanXieGang = 1;
            }
        }
        if (stack.length > 0) {
            throw SyntaxError("Missing '" + stack[0] + "' in " + (text.length - 1));
        }
        if (fanXieGang > 0) {
            throw SyntaxError("Escape error.");
        }
        if (tempStr != '') {
            pathStack.push(tempStr);
        }
        let resObj = {};
        if (pathStack.length >= 1) {
            resObj = data;
            for (let i = pathStack.length - 1; i >= 0; i--) {
                let kname = pathStack[i];
                if (kname == '') continue;
                let newobj = JSON.parse(JSON.stringify(resObj));

                if (kname.startsWith('[')) {
                    kname = JSON.parse(kname);
                    let arr = [];
                    arr[kname[0]] = newobj;
                    resObj = arr;
                } else if (kname.startsWith('{')) {
                    kname = NBTools.ParseNBT(kname);
                    resObj = kname;
                } else {
                    if (kname.startsWith('"')) {
                        kname = JSON.parse(kname);
                    }
                    resObj = {};
                    resObj[kname] = newobj;
                }
            }
            return resObj;
        } else return data;
    }

    function getNbtPathAndContent(nbt) {
        let path = "", data;
        let nbtCache = nbt;
        if (typeof nbt === 'object') {
            let flag = true;
            while (nbtCache != undefined && flag) {
                flag = false;
                let keyTmp = "";
                if (typeof nbtCache !== 'object') break;
                if (Array.isArray(nbtCache)) {
                    for (let i = 0; i < nbtCache.length; i++) {
                        if (nbtCache[i] != undefined && flag) {
                            flag = false;
                            break;
                        } else if (nbtCache[i] != undefined) {
                            keyTmp = i;
                            flag = true;
                        }
                    }
                    if (flag) {
                        path = path + "[" + keyTmp + "]";
                        nbtCache = nbtCache[keyTmp];
                    } else {
                        break;
                    }
                } else {
                    for (let key in nbtCache) {
                        if (nbtCache[key] != undefined && flag) {
                            flag = false;
                            break;
                        } else if (nbtCache[key] != undefined) {
                            keyTmp = (key);
                            flag = true;
                        }
                    }
                    if (flag) {
                        path = path + "." + warpKey(keyTmp);
                        nbtCache = nbtCache[keyTmp];
                    } else {
                        break;
                    }
                }
            }
            if (nbtCache != undefined) {
                data = nbtCache;
            }
            try {
                return { path: path, data: NBTools.ToString(data) };
            } catch (e) {
                writeDebugLine(e);
                return { path: path, data: data };
            }
        } else {
            return { path: "", data: nbt };
        }
    }

    function isItemStackFilter(obj) {
        return obj != null && typeof obj === 'object' && !Array.isArray(obj) && obj.id !== undefined &&
            (obj.Count !== undefined || obj.tag !== undefined || obj.count !== undefined || obj.components !== undefined);
    }

    function transformFilterSegment(segment, type) {
        let obj;
        try {
            obj = NBTools.ParseNBT(segment);
        } catch (e) {
            return segment;
        }
        let transformed;
        if (isItemStackFilter(obj)) {
            transformed = transformEntityItemTag(obj);
        } else if (type === 'block') {
            transformed = transformBlockTags(obj);
        } else if (type === 'entity') {
            transformed = transformEntityTags(obj);
        } else {
            return segment;
        }
        try {
            return NBTools.ToString(transformed);
        } catch (e) {
            return segment;
        }
    }

    function transformPathFilters(path, type) {
        let result = "";
        let i = 0;
        while (i < path.length) {
            if (path[i] !== '{') {
                result += path[i++];
                continue;
            }
            let depth = 0;
            let quote = null;
            let escape = false;
            let j = i;
            for (; j < path.length; j++) {
                const c = path[j];
                if (quote != null) {
                    if (escape) escape = false;
                    else if (c === '\\') escape = true;
                    else if (c === quote) quote = null;
                } else if (c === '"' || c === "'") {
                    quote = c;
                } else if (c === '{') {
                    depth++;
                } else if (c === '}') {
                    depth--;
                    if (depth === 0) {
                        j++;
                        break;
                    }
                }
            }
            if (depth !== 0) {
                result += path.substring(i);
                break;
            }
            result += transformFilterSegment(path.substring(i, j), type);
            i = j;
        }
        return result;
    }

    // Return the item-component field targeted by a path, when that field
    // holds a text component (or the whole `components` compound).
    function componentFieldForPath(path) {
        const text = String(path).trim();
        if (/(?:^|\.)components$/.test(text)) return "components";
        const match = /(?:^|\.)components\.(?:"([^"]+)"|([^.\s\[\]]+))$/.exec(text);
        if (match == null) return null;
        const raw = match[1] || match[2];
        const body = raw.startsWith("!") ? raw.slice(1) : raw;
        const simplest = body.startsWith("minecraft:")
            ? body.slice("minecraft:".length)
            : body;
        if (simplest === "custom_name" || simplest === "item_name" || simplest === "lore") {
            return raw;
        }
        return null;
    }

    function transformItemPathSuffix(path) {
        if (!/(?:^|\.)(Inventory|Items|ArmorItems|HandItems|SelectedItem|Item|EnderItems|container)(?:\[|\b)/.test(path)) {
            return path;
        }
        return path
            .replace(/\.Count\b/g, ".count")
            .replace(/\.tag\.display\.Name\b/g, '.components."minecraft:custom_name"')
            .replace(/\.tag\.display\.Lore\b/g, '.components."minecraft:lore"')
            .replace(/\.tag\.display\b/g, ".components")
            .replace(/\.tag\b/g, ".components");
    }

    function transformDataPathWithArgs(path, type, data) {
        if (path.includes("{")) {
            let newData = data;
            const componentField = componentFieldForPath(path);
            if (componentField != null && typeof transformComponentValue === "function") {
                newData = transformComponentValue(data, componentField);
            }
            return {
                path: transformItemPathSuffix(transformPathFilters(path, type)),
                data: newData
            };
        }

        try {
            let nbt = toNbtTextFromPathAndData(path, NBTools.ParseNBT(data));
            switch (type) {
                case 'block':
                    nbt = transformBlockTags(nbt)
                    break;
                case 'entity':
                    nbt = transformEntityTags(nbt)
                    break;
                default:
                    writeLine("## WARNING: 'storage' will not be transformed because we don't know what to do with it.")
                    return { path: path, data: (data) };
            }
            let result = getNbtPathAndContent(nbt);
            if (result.path.startsWith(".")) {
                result.path = result.path.substring(1);
            }
            if (result.path == "") result.path = "{}";
            result.path = transformItemPathSuffix(result.path);
            if (getNbtType(result.data) === 'string') data = warpKey(result.data);
            return result;
        } catch (e) {
            writeDebugLine(e);
            writeLine(`## WARNING: ${e.message}`)
            for (let i in DATAPATH_TRANSFORMATION) {
                let regexp = DATAPATH_TRANSFORMATION[i].regexp;
                let replacement = DATAPATH_TRANSFORMATION[i].replace;
                path = path.replace(regexp, replacement);
            }
        }
        if (getNbtType(data) === 'string') data = warpKey(data);
        return { path: path, data: data };
    }

    function transformDataPath(path, type) {
        let data = sentinel;
        if (path.startsWith("{")) {
            switch (type) {
                case 'block':
                    return NBTools.ToString(transformBlockTags(NBTools.ParseNBT(path)))
                case 'entity':
                    return NBTools.ToString(transformEntityTags(NBTools.ParseNBT(path)))
                default:
                    writeLine("## WARNING: 'storage' will not be transformed because we don't know what to do with it.")
                    return path;
            }
        } else {
            if (path.includes("{")) {
                return transformItemPathSuffix(transformPathFilters(path, type));
            }
            let flag = false;
            if (path.endsWith("}")) flag = true;
            try {
                let nbt = toNbtTextFromPathAndData(path, data);
                switch (type) {
                    case 'block':
                        nbt = transformBlockTags(nbt)
                        break;
                    case 'entity':
                        nbt = transformEntityTags(nbt)
                        break;
                    default:
                        writeLine("## WARNING: 'storage' will not be transformed because we don't know what to do with it.")
                }
                if (flag) return NBTools.ToString(nbt);
                let result = getNbtPathAndContent(nbt);
                if (result.path.startsWith(".")) {
                    result.path = result.path.substring(1);
                }
                result.path = transformItemPathSuffix(result.path);
                return result.path;
            } catch (e) {
                writeDebugLine(e);
                for (let i in DATAPATH_TRANSFORMATION) {
                    let regexp = DATAPATH_TRANSFORMATION[i].regexp;
                    let replacement = DATAPATH_TRANSFORMATION[i].replace;
                    path = path.replace(regexp, replacement);
                }
            }
        }
        return path;
    }

    function dealWithDataCommandArgWithArgs(comArgs, i) {
        var result = null;
        switch (comArgs[i]) {
            case 'block':
                let x = comArgs[++i];
                let y = comArgs[++i];
                let z = comArgs[++i];
                var path = comArgs[++i];
                result = { result: `block ${x} ${y} ${z}`, type: "block", offset: i, path: path };
                return result;
            case 'entity':
                let target = comArgs[++i];
                target = transformSelector(target);
                var path = comArgs[++i];
                result = { result: `entity ${target}`, type: "entity", offset: i, path: path };
                return result;
            case 'storage':
                let source = comArgs[++i];
                var path = comArgs[++i];
                result = { result: `storage ${source}`, type: "storage", offset: i, path: path };
                return result;
            default:
                return { result: "", offset: i, path: "" };
        }
    }

    function dealWithDataCommandArgWithoutArgs(comArgs, i) {
        switch (comArgs[i]) {
            case 'block':
                let x = comArgs[++i];
                let y = comArgs[++i];
                let z = comArgs[++i];
                var path = comArgs[++i];
                if (path == undefined) return { result: `block ${x} ${y} ${z}`, offset: i, path: "" };
                path = transformDataPath(path, 'block');
                return { result: `block ${x} ${y} ${z} ${path}`, offset: i, path: path };
            case 'entity':
                let target = comArgs[++i];
                target = transformSelector(target);
                var path = comArgs[++i];
                if (path == undefined) return { result: `entity ${target}`, offset: i, path: "" };
                path = transformDataPath(path, 'entity');
                return { result: `entity ${target} ${path}`, offset: i, path: path };
            case 'storage':
                let source = comArgs[++i];
                var path = comArgs[++i];
                path = transformDataPath(path, 'storage');
                if (path == undefined) return { result: `storage ${source}`, offset: i, path: "" };
                return { result: `storage ${source} ${path}`, offset: i, path: path };
            default:
                return { result: comArgs[i], offset: i, path: "" };
        }
    }

    return {
        toNbtTextFromPathAndData,
        getNbtPathAndContent,
        transformDataPathWithArgs,
        transformDataPath,
        dealWithDataCommandArgWithArgs,
        dealWithDataCommandArgWithoutArgs
    };
}

module.exports = { createDataPathHelpers };
