const { execFile, execFileSync } = require('node:child_process');
const { promisify } = require('node:util');
const fs = require('node:fs/promises');
const path = require('node:path');

const execFileAsync = promisify(execFile);

async function compressReplay(inputPath, outputPath) {
    
    const args = [
        '-y',
        '-hwaccel', 'cuda',        // デコードもGPUで高速化
        '-i', inputPath,
        '-c:v', 'hevc_nvenc',
        '-preset', 'p6',
        '-b:v', '4500k',
        '-maxrate', '6500k',
        '-bufsize', '9000k',
        '-tag:v', 'hvc1',
        '-c:a', 'aac',
        '-b:a', '128k',
        '-movflags', '+faststart',
        outputPath
    ];
    
    await execFileAsync('ffmpeg', args, { maxBuffer: 1024 * 1024 * 10 });
    return outputPath;
};

function toWindowsPath(linuxPath, mode = "-w") {
    return execFileSync("wslpath", [mode, linuxPath], { encoding: "utf8" }).trim();
};

function toLinuxPath(winPath) {
    return execFileSync("wslpath", ["-u", winPath], { encoding: "utf8" }).trim();
};

const ENCODE_OUTPUT_DIR = process.env.ENCODE_OUTPUT_PATH || path.join(__dirname, '..', 'data', 'replays.db');

module.exports = (manager) => {

    const outputBase = manager.isWSL ? toLinuxPath(ENCODE_OUTPUT_DIR) : ENCODE_OUTPUT_DIR;

    manager.registerApi('encode.processEncode', async (data) => {
        const inputPath = manager.isWSL ? toLinuxPath(data.inputFile) : data.inputFile;
        const outputPath = path.join(outputBase, data.replay_id+'.mp4');

        await compressReplay(inputPath, outputPath);
        data.handler(manager.isWSL ? toWindowsPath(outputPath) : outputPath);
    });

    return {};
};