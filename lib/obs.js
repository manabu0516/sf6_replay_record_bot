const fs = require('fs');
const { execSync } = require('child_process');
const { default: OBSWebSocket } = require('obs-websocket-js');

const context = {
    isConnected : false
};

const obs = new OBSWebSocket();

function getObsHostIp() {
    try {
        const procVersion = fs.readFileSync('/proc/version', 'utf8');
        if (procVersion.toLowerCase().includes('microsoft')) {
            const ip = execSync("ip route show | grep -i default | awk '{ print $3}'")
            .toString()
            .trim();
            
            return ip;
        }
    } catch (err) {
    }
    return '127.0.0.1';
};

obs.on('ConnectionClosed', () => {
    context.isConnected = false;
    console.log('OBS WebSocket 切断されました');
});

async function connectOBS() {
    if (context.isConnected === true){
        return;
    }
    
    const host = getObsHostIp();
    const port = process.env.OBS_WS_PORT || '4455';
    const url = process.env.OBS_WS_URL || `ws://${host}:${port}`;
    const password = process.env.OBS_WS_PASSWORD || '';

     console.log(`OBS WebSocket 接続先: ${url}`);
     await obs.connect(url, password);
     context.isConnected = true;
     console.log('OBS WebSocket 接続成功');
};

async function startRecord() {
    await connectOBS();
    
    const { outputActive } = await obs.call('GetRecordStatus');
    if (outputActive === true) {
        return;
    }

    await obs.call('StartRecord');
    console.log('OBS 録画開始');
    manager.triggerEvent('obs.evt.startRecord', {outputPath:outputPath});
};

async function stopRecord() {
    await connectOBS();
    
    const { outputActive } = await obs.call('GetRecordStatus');
    if (outputActive === false) {
        return null;
    }
    
    const { outputPath } = await obs.call('StopRecord');
    console.log('OBS 録画停止:', outputPath);

    manager.triggerEvent('obs.evt.stopRecord', {outputPath:outputPath});
    return outputPath;
}

async function getRecordTime() {
    await connectOBS();

    const { outputActive, outputDuration, outputTimecode } = await obs.call('GetRecordStatus');
    if (outputActive === false) {
        return null;
    }

    return {
        ms: outputDuration,
        seconds: Math.floor(outputDuration / 1000),
        timecode: outputTimecode
    };
};

async function isRecording() {
    await connectOBS();
    const { outputActive } = await obs.call('GetRecordStatus');
    return outputActive;
};

module.exports = (manager) => {
    manager.registerApi("obs.isRecording", async () => {
        return await isRecording();
    });

    manager.registerApi("obs.getRecordTime", async () => {
        return await getRecordTime();
    });

    manager.registerApi("obs.stopRecord", async () => {
        return await stopRecord();
    });

    manager.registerApi("obs.startRecord", async () => {
        return await stopRecord();
    });

    connectOBS();
    return {obs:obs};
};
