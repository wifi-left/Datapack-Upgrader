const path = require("path");
const translation_reskey = require("./translation_reskey.js");

// Mutates the parsed NBT tree in place and returns it. `filename` is the
// original file being translated; it selects the scoreboard region branches.
function transformReskeyMCNBT(data, filename) {
    const basename = path.basename(filename);
    const extname = path.extname(filename);

    if (basename === "scoreboard.dat") {
        const dt = data["data"];
        if (dt && dt["Teams"] != null) {
            for (let i = 0; i < dt["Teams"].length; i++) {
                const team = dt["Teams"][i];
                if (team["MemberNamePrefix"] != null) {
                    translation_reskey.transformRawMsg(team["MemberNamePrefix"]);
                }
                if (team["MemberNameSuffix"] != null) {
                    translation_reskey.transformRawMsg(team["MemberNameSuffix"]);
                }
            }
        }
        if (dt && dt["Objectives"] != null) {
            for (let i = 0; i < dt["Objectives"].length; i++) {
                if (dt["Objectives"][i]["DisplayName"] != null) {
                    translation_reskey.transformRawMsg(dt["Objectives"][i]["DisplayName"]);
                }
            }
        }
    } else if (extname === ".mca") {
        if (data["block_entities"] != null) {
            for (let i = 0; i < data["block_entities"].length; i++) {
                translation_reskey.transformBlockTags(data["block_entities"][i]);
            }
        }
        if (data["Entities"] != null) {
            for (let i = 0; i < data["Entities"].length; i++) {
                translation_reskey.transformEntityTags(data["Entities"][i]);
            }
        }
    }
    return data;
}

function translateDatFile(input, output) {
    const { NBTFILE_PARSER, NBTFILE_SAVER, NBTFILE_SNBT_TOOL } = require("../../nbt/nbtfile_lib.js");
    const parser = new NBTFILE_PARSER();
    const saver = new NBTFILE_SAVER();
    const isGziped = parser.try_load_file_with_gzip(input);
    const data = parser.parse();
    const snbt = transformReskeyMCNBT(NBTFILE_SNBT_TOOL.ToSNBT(data), input);
    saver.fromMCNBT(NBTFILE_SNBT_TOOL.ToMCNBT(snbt));
    if (isGziped) saver.save_with_gzip(output);
    else saver.save_nogzip(output);
}

function translateMcaFile(input, output) {
    const {
        MCAFILE_PARSER,
        MCAFILE_SAVER,
        NBTFILE_PARSER,
        NBTFILE_SAVER,
        NBTFILE_SNBT_TOOL
    } = require("../../nbt/nbtfile_lib.js");

    const parser = new MCAFILE_PARSER();
    parser.load_file(input);
    parser.parse_header();

    const saver = new MCAFILE_SAVER();
    saver.headers = parser.headers;
    const headers = parser.headers;
    parser.headers = null;

    for (let i = 0; i < headers.length; i++) {
        const raw = parser.parse_region_data(headers[i]);
        const nbtParser = new NBTFILE_PARSER();
        nbtParser.load_from_raw_data(raw);
        const snbt = transformReskeyMCNBT(NBTFILE_SNBT_TOOL.ToSNBT(nbtParser.parse()), input);
        const chunkSaver = new NBTFILE_SAVER();
        chunkSaver.fromMCNBT(NBTFILE_SNBT_TOOL.ToMCNBT(snbt));
        headers[i].data = chunkSaver.get_raw();
        nbtParser.dispose();
    }

    saver.save_to_file(output, 2);
    parser.dispose();
    saver.headers = null;
}

function translateBinary(input, output) {
    const ext = path.extname(input).toLowerCase();
    if (ext === ".mca") translateMcaFile(input, output);
    else translateDatFile(input, output);
}

module.exports = { transformReskeyMCNBT, translateDatFile, translateMcaFile, translateBinary };
