/*
env entries

DISCORD_TOKEN=
OBS_WS_PASSWORD=
DB_PATH=./data/replays.db
MAX_PENDING_PER_USER=3
*/

require('dotenv').config();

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

const discord = require('./lib/discord')(manager);
const replay = require('./lib/replay')(manager);
const obs = require('./lib/obs')(manager);
const db = require('./lib/db')(manager);

const context = {
    task : null
};

const pool = async () => {
    try {
        await process();
    } catch(e) {
        console.log(e);
    }
    setTimeout(pool, 100);
}; 

const THREE_MINUTES_MS = 3 * 60 * 1000;

manager.handleEvent('obs.evt.startRecord', (param, ctx) => {
    context.task.obs.record_start = true;
});
manager.handleEvent('obs.evt.stopRecord', (param, ctx) => {
    context.task.obs.record_end = true;
    context.task.obs.outputPath = param.outputPath;
});

const initalizeTask = async (record) => {
    const isObs = record.output_path1 != null;
    const isEncode = record.output_path2 != null;
    const isUpload = record.video_url != null;
    const task = {
        replay_id : record.replay_id,
        record_id : record.id,
        status: record.status,
        startMs :  new Date().getTime(),
        discord : {
            channel_id : record.channel_id,
            user_id : record.discord_user_id
        },
        obs : {
            record_start : isObs,
            record_end : isObs,
            outputPath : isObs ? record.output_path1 : '',
        },
        encode : {
            outputPath : isElapsed ? record.output_path2 : ''
            finish : isEncode 
        },
        upload : {
            outputPath : isUpload ? record.video_url : '',
            finish : isUpload
        }
    };
    context.task = task;
};

const handleTask = async (task) => {
    if(task.status === 'recording') {
        const isElapsed = Date.now() - task.startMs >= THREE_MINUTES_MS;

        if(task.obs.record_start == false && isElapsed === true) {
            task.status = 'error';
            console.log('replay record error :'+ JSON.stringify(task));
            
            await manager.callApi("discord.sendMessage", {
                channelId : task.discord.channel_id,
                userId : task.discord.user_id,
                text : 'リプレイを録画できませんでした :' + task.replay_id
            });
            await manager.callApi('db.updateStatus', {id:task.record_id, status : 'error'});
        }

        if(task.obs.record_start == true && task.obs.record_end == true) {
            task.status = 'recorded';
            await manager.callApi('db.updateStatus', {id:task.record_id, status : 'recorded'});
            await manager.callApi('db.updatePath', {attr:'path1', id:task.record_id, path : task.obs.outputPath});
        }
    } else if(task.status === 'recorded') {
        /*
        task.status = 'encoding';
        await manager.callApi('db.updateStatus', {id:task.record_id, status : 'encoding'});
        */
    } else if(task.status === 'encoding') {
        if(task.encode.finish === true) {
            task.status = 'encoded';
            await manager.callApi('db.updateStatus', {id:task.record_id, status : 'encoded'});
            await manager.callApi('db.updatePath', {attr:'path2', id:task.record_id, path : task.encode.outputPath});
        }
    } else if(task.status === 'encoded') {
        task.status = 'uploading';
        await manager.callApi('db.updateStatus', {id:task.record_id, status : 'uploading'});
    } else if(task.status === 'uploaded') {
        if(task.upload.finish === true) {
            task.status = 'encoded';
            await manager.callApi('db.updateStatus', {id:task.record_id, status : 'uploaded'});
            await manager.callApi('db.updatePath', {attr:'video', id:task.record_id, path : task.upload.outputPath});
        }
    } else if(task.status === 'uploaded') {
        task.status = 'complete';
        await manager.callApi('db.updateStatus', {id:task.record_id, status : 'complete'});
    } else if(task.status === 'complete') {
        context.task = null;
    } else if(task.status === 'error') {
        context.task = null;
    }
};

const process = async () => {
    if(context.task !== null) {
        await handleTask(context.task);
        return;
    }

    const record = await manager.callApi('db.getOldestPendingJob', {});
    if(record === undefined) {
        return;
    }
    
    const task = {
        replay_id : record.replay_id,
        record_id : record.id,
        status: 'recording',
        startMs :  new Date().getTime(),
        discord : {
            channel_id : record.channel_id,
            user_id : record.discord_user_id
        },
        obs : {
            record_start : false,
            record_end : false,
            outputPath : '',
        },
        encode : {
            outputPath : '',
            finish : false
        },
        upload : {
            outputPath : '',
            finish : false
        }
    };

    context.task = task;
    console.log('start task :' + JSON.stringify({
        user_id : record.discord_user_id,
        replay_id : record.replay_id,
        record_id : record.id
    }));
};

setTimeout(async () => {
    console.log("watch start.");

    const jon = manager.callApi('getProcessingJob', {})
    if(task === undefined) {
        await initalizeTask(job);
    }
    pool();
}, 5000);