require('dotenv').config();
const { execFileSync } = require('node:child_process');

const manager = (() => {
    const instance = {};

    const _ = {api : {}, event : {}};
    
    instance.registerApi = (name, callback) => {
        _.api[name] = callback;
        console.log('register api : ' + name);
    };

    instance.callApi = async (name, parameter) => {
        const invoker = _.api[name];
        return await invoker(parameter);
    };

    instance.handleEvent = (name, callback) => {
        if(_.event[name] === undefined) {
            _.event[name] = [];
        }
        _.event[name].push(callback);
        console.log('add event handker : ' + name + ', size =' + _.event[name].length );
    };

    instance.triggerEvent = async (name, parmeter) => {
        const context = {};

        const handlers = _.event[name];
        for (let i = 0; i < handlers.length; i++) {
            const h = handlers[i];
            await h(parameter, context);
        }
        return context;
    };

    return instance;
})();

manager.isWSL = (() => {
    const os = require('os');
    const fs = require('fs');

    if (process.platform !== 'linux') {
        return false;
    }

    if (os.release().toLowerCase().includes('microsoft')) {
        return true;
    }
    try {
        const procVersion = fs.readFileSync('/proc/version', 'utf8').toLowerCase();
        return procVersion.includes('microsoft');
    } catch {
        return false;
    }
})();

const discord = require('./lib/discord')(manager);
const replay = require('./lib/replay')(manager);
const obs = require('./lib/obs')(manager);
const db = require('./lib/db')(manager);
const encode = require('./lib/encode')(manager);
const r2upload = require('./lib/r2upload')(manager);

const context = {
    task : null
};

const deleteFile = (() => {
    const fs = require('fs/promises');

    return async (p) => {
        await fs.rm(p, { force: true });
    };
})();

const getFileName = (() => {
    const path = require('path');
    return (filePath) => {
        return path.basename(manager.isWSL ? toLinuxPath(filePath) : filePath);
    };
})();

function toWindowsPath(linuxPath, mode = "-w") {
    return execFileSync("wslpath", [mode, linuxPath], { encoding: "utf8" }).trim();
};

function toLinuxPath(winPath) {
    return execFileSync("wslpath", ["-u", winPath], { encoding: "utf8" }).trim();
};

const pool = async () => {
    try {
        await process_app();
    } catch(e) {
        console.log(e);
    }
    setTimeout(pool, 100);
}; 

const initalizeTask = async (record) => {
    console.log(record);

    const task = {
        replay_id : record.replay_id,
        record_id : record.id,
        status: record.status,
        startMs :  new Date().getTime(),
        discord : {
            channel_id : record.channel_id,
            user_id : record.discord_user_id
        },
        obs_output_path : record.output_path1,
        encode : {
            output_path : record.output_path2,
            process_finish : record.output_path2 != null
        },
        upload : {
            start : false,
            output_path : record.video_url,
            process_finish : record.video_url != null
        }
    };
    return task;
};

const handleTask = async (task) => {

    if(task.status === 'pending') {
        const state = await manager.callApi('replay.status', {});

        if(state.is_battle === false) {
            console.log('not battle start');
        }

        if(state.is_battle === true) {
            console.log('battle start');
            task.status = 'recording';
            await manager.callApi('obs.startRecord', {});
        }
        return;
    }

    if(task.status === 'recording') {
        const state = await manager.callApi('replay.status', {});
        const isFinish = state.is_battle === false || state.is_replay_finished === true || state.match_is_finished === true;

        if(isFinish === true) {
            console.log('battle end');

            task.status = 'recorded';
            const outputPath = await manager.callApi('obs.stopRecord', {});
            await manager.callApi('db.updateStatus', {id:task.record_id, status : 'recorded'});
            await manager.callApi('db.updatePath', {attr:'path1', id:task.record_id, path : outputPath});
            task.obs_output_path = outputPath;
        }

        if(isFinish === false) {
            console.log('battle replay running...');
        }
        return;
    }

    if(task.status === 'recorded') {
        console.log("encode start : " + task.obs_output_path);

        const inputFile = task.obs_output_path;
        manager.callApi('encode.processEncode', {
            inputFile : inputFile,
            replay_id : task.replay_id,
            handler : (p) => {
                task.encode.output_path = p;
                task.encode.process_finish = true;
            }
        });
        task.status = 'encoding';
    }

    if(task.status === 'encoding' && task.encode.process_finish === true) {
        console.log("encode complete : " + task.encode.output_path);
        await manager.callApi('db.updateStatus', {id:task.record_id, status : 'encoded'});
        await manager.callApi('db.updatePath', {attr:'path2', id:task.record_id, path : task.encode.output_path});

        task.status = 'encoded';
        return;
    }

    if(task.status === 'encoded') {
        await deleteFile(manager.isWSL ? toLinuxPath(task.obs_output_path) : task.obs_output_path);
        task.status = 'uploading';
        await manager.callApi('db.updateStatus', {id:task.record_id, status : 'uploading'});
        return;
    }

    if(task.status === 'uploading') {
        if(task.upload.start === true) {
            return;
        }

        const remoteKey = getFileName(task.encode.output_path);
        console.log("start upload : " + task.encode.output_path + ' => ' + remoteKey);
        task.upload.start = true;

        manager.callApi('r2upload.upload', {
            localFile : task.encode.output_path,
            remoteKey : remoteKey,
            handler : (url) => {
                task.status = 'uploaded';
                task.upload.process_finish = true;
                task.upload.output_path = url;
            }
        });
        return;
    }

    if(task.status === 'uploaded') {
        console.log("complete upload : " + task.upload.output_path);
        await manager.callApi('db.updateStatus', {id:task.record_id, status : 'complete'});
        await manager.callApi('db.updatePath', {attr:'video', id:task.record_id, path : task.upload.output_path});

        await deleteFile(manager.isWSL ? toLinuxPath(task.encode.output_path) : task.encode.output_path);
        task.status = 'complete';
    }

    if(task.status === 'complete') {
        const message = `リプレイの取得が完了しました。 ${task.task.upload.output_path}`;

        await manager.callApi('discord.sendMessage', {
            channelId : discord.task.channel_id,
            userId : discord.task.user_id,
            text : message
        });
        context.task = null;
        console.log("complete task : " + task.record_id);
    }

};

const process_app = async () => {
    if(context.task !== null) {
        await handleTask(context.task);
        return;
    }

    const record = await manager.callApi('db.getOldestPendingJob', {});
    if(record === undefined) {
        return;
    }
    
    const task = await initalizeTask(record);
    context.task = task;
    await manager.callApi('replay.startReplay', {replay_id : record.replay_id});
    console.log('start task :' + JSON.stringify({
        user_id : record.discord_user_id,
        replay_id : record.replay_id,
        record_id : record.id
    }));
};

setTimeout(async () => {
    console.log("watch start.");

    const record = await manager.callApi('db.getProcessingJob', {});
    if(record !== undefined) {
        console.log('restore initial task : ' + record.id);
        const task = await initalizeTask(record);
        context.task = task;
    }
    pool();
}, 5000);