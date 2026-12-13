// Pure-JS LZ4 block stream decode for Minecraft region files.
// Minecraft uses lz4-java's LZ4BlockOutputStream format, not the LZ4 frame
// format. Each block starts with the ASCII magic "LZ4Block", followed by a
// token byte, little-endian compressed/original lengths, an XXHash32 checksum,
// and the payload. The checksum is not verified here.

function decodeBlock(input, outputSize) {
    const output = Buffer.alloc(outputSize);
    let ip = 0;
    let op = 0;

    while (ip < input.length) {
        const token = input[ip++];

        let literalLength = token >>> 4;
        if (literalLength === 15) {
            let next;
            do {
                if (ip >= input.length) throw new Error("Truncated LZ4 literal length.");
                next = input[ip++];
                literalLength += next;
            } while (next === 255);
        }

        if (ip + literalLength > input.length) {
            throw new Error("Truncated LZ4 literals.");
        }
        input.copy(output, op, ip, ip + literalLength);
        ip += literalLength;
        op += literalLength;

        if (ip >= input.length) break;

        if (ip + 2 > input.length) {
            throw new Error("Truncated LZ4 match offset.");
        }
        const offset = input[ip] | (input[ip + 1] << 8);
        ip += 2;
        if (offset === 0 || offset > op) {
            throw new Error(`Invalid LZ4 match offset: ${offset}`);
        }

        let matchLength = (token & 0x0F) + 4;
        if ((token & 0x0F) === 15) {
            let next;
            do {
                if (ip >= input.length) throw new Error("Truncated LZ4 match length.");
                next = input[ip++];
                matchLength += next;
            } while (next === 255);
        }

        if (op + matchLength > outputSize) {
            throw new Error("LZ4 output exceeds the declared original length.");
        }
        let source = op - offset;
        for (let i = 0; i < matchLength; i++) {
            output[op++] = output[source++];
        }
    }

    if (op !== outputSize) {
        throw new Error(`LZ4 output length mismatch: expected ${outputSize}, got ${op}`);
    }
    return output;
}

function decodeBlockStream(buffer) {
    const chunks = [];
    let offset = 0;

    while (offset < buffer.length) {
        if (offset + 8 > buffer.length) {
            throw new Error("Truncated LZ4 block magic.");
        }
        const magic = buffer.toString("ascii", offset, offset + 8);
        if (magic !== "LZ4Block") {
            throw new Error(`Invalid LZ4 block magic: ${JSON.stringify(magic)}`);
        }
        offset += 8;

        if (offset + 13 > buffer.length) {
            throw new Error("Truncated LZ4 block header.");
        }
        const token = buffer[offset++];
        const compressedLength = buffer.readUInt32LE(offset);
        offset += 4;
        const originalLength = buffer.readUInt32LE(offset);
        offset += 4;
        offset += 4; // XXHash32 checksum; not verified

        if (compressedLength === 0 && originalLength === 0) {
            break;
        }
        if (offset + compressedLength > buffer.length) {
            throw new Error("Truncated LZ4 block payload.");
        }

        const payload = buffer.subarray(offset, offset + compressedLength);
        offset += compressedLength;

        if ((token & 0xF0) === 0x10) {
            chunks.push(Buffer.from(payload));
        } else {
            chunks.push(decodeBlock(payload, originalLength));
        }
    }

    return Buffer.concat(chunks);
}

module.exports = { decodeBlock, decodeBlockStream };
