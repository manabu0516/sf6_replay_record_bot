

const INSTALL_DIR = process.env.SF_INSTALL_DIR || 'C:\Program Files (x86)\Steam\steamapps\common\Street Fighter 6';

const { execFileSync } = require("child_process");
const path = require('path');
const fs = require('fs');

function toWindowsPath(linuxPath, mode = "-w") {
    return execFileSync("wslpath", [mode, linuxPath], { encoding: "utf8" }).trim();
};

function toLinuxPath(winPath) {
    return execFileSync("wslpath", ["-u", winPath], { encoding: "utf8" }).trim();
};

module.exports = (manager) => {
    const config = {};
    config.baseDir = manager.isWSL ? toLinuxPath(INSTALL_DIR) : INSTALL_DIR;

    config.status_json_path = path.join(config.baseDir, 'reframework', 'data', 'state_status', 'sf6_state_status_out.json');
    config.que_json_path = path.join(config.baseDir, 'reframework', 'data', 'replay_queue.json');

    function postReplayeQue (replay_id) {
        const request = JSON.stringify({ids:[replay_id]});
        fs.writeFileSync(config.que_json_path, request, 'utf8');
    };

    function handleStatusFile () {
        const raw = fs.readFileSync(config.status_json_path, 'utf8');
        const state = JSON.parse(raw);
        return state;
    };

    manager.registerApi('replay.startReplay', (data) => {
        postReplayeQue(data.replay_id);
    });

    manager.registerApi('replay.status', () => {
        const state = handleStatusFile();
        return state;
    });

    return {};
};