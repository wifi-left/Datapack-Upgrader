const HELP = `
mccmdupdater <command> [options]

Commands:
  upgrade                 Upgrade commands/NBT from an older Minecraft version
  translate <mode>        Manage player-visible text
    get                   Extract text into "<text>=" templates
    reskey                Replace text with generated keys and emit a language JSON
    apply                 Apply a language file to keyed text

Upgrade options:
  -i, --input <path>      Input file or folder (repeatable)
  -o, --output <dir>      Output folder
  -c, --command <text>    Transform inline commands (use \\n to separate lines)
      --from <version>    Source profile: 1.20.4 (default) or 1.21.4
      --force             Overwrite existing output
      --debug             Print debug messages
      --interactive       Ask for missing options
  -h, --help

Translate options:
  -i, --input <path>      Input file or folder (repeatable)
  -o, --output <path>     get: template file; reskey: output folder
  -l, --lang <file>       reskey: language JSON output; apply: language JSON or get template input
  -c, --command <text>    Transform inline commands
      --binary            Process .dat/.nbt/.mca files
      --format <mode>     Text component format: modern (default) or legacy
      --no-repeat         Do not emit duplicate keys
      --no-warnings       Suppress warnings
      --force             Overwrite existing output
      --debug             Print debug messages
      --interactive       Ask for missing options
  -h, --help

Examples:
  mccmdupdater upgrade -i datapacks/old -o datapacks/new --from 1.20.4
  mccmdupdater translate reskey -i datapacks/old -o datapacks/keys -l lang.json
  mccmdupdater translate apply -i datapacks/keys -o datapacks/localized -l translated.json
  mccmdupdater upgrade --interactive

Exit codes: 0 success, 1 error.
`;

function parseArgs(argv) {
    const options = {
        inputs: [],
        force: false,
        debug: false,
        interactive: false,
        binary: false,
        noRepeat: false,
        noWarnings: false
    };
    const positional = [];

    for (let i = 0; i < argv.length; i++) {
        const arg = argv[i];
        if (arg === "-h" || arg === "--help") return { action: "help" };
        const take = () => {
            if (i + 1 >= argv.length) throw new Error(`Missing value for ${arg}`);
            return argv[++i];
        };
        switch (arg) {
            case "-i":
            case "--input":
                options.inputs.push(take());
                break;
            case "-o":
            case "--output":
                options.output = take();
                break;
            case "-l":
            case "--lang":
                options.lang = take();
                break;
            case "-c":
            case "--command":
                options.command = take();
                break;
            case "--from":
                options.from = take();
                break;
            case "--force":
                options.force = true;
                break;
            case "--debug":
                options.debug = true;
                break;
            case "--binary":
                options.binary = true;
                break;
            case "--format":
                options.format = take();
                break;
            case "--no-repeat":
                options.noRepeat = true;
                break;
            case "--no-warnings":
                options.noWarnings = true;
                break;
            case "--interactive":
                options.interactive = true;
                break;
            default:
                if (arg.startsWith("-")) throw new Error(`Unknown option: ${arg}`);
                positional.push(arg);
        }
    }

    if (positional.length === 0) {
        return options.interactive
            ? { action: "interactive", options }
            : { action: "help" };
    }

    const action = positional[0];
    if (action === "upgrade") {
        if (positional.length > 1) throw new Error(`Unexpected argument: ${positional[1]}`);
        return { action, options };
    }
    if (action === "translate") {
        if (positional.length > 2) throw new Error(`Unexpected argument: ${positional[2]}`);
        options.mode = positional[1] || null;
        if (!options.interactive) {
            if (!options.mode) throw new Error("translate requires a mode: get, reskey, or apply");
            if (!["get", "reskey", "apply"].includes(options.mode)) {
                throw new Error(`Unknown translate mode: ${options.mode}`);
            }
        }
        return { action, options };
    }
    throw new Error(`Unknown command: ${action}`);
}

module.exports = { HELP, parseArgs };
