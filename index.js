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

const THREE_MINUTES_MS = 1 * 60 * 1000;

const handleTask = async (task) => {
    if(task.status === 'recording') {
        const isObsStart = await manager.callApi('obs.isRecording', {});
        const isElapsed = Date.now() - task.startMs >= THREE_MINUTES_MS;

        if(task.obs.record_start == false && isObsStart === false && isElapsed === true) {
            task.status = 'error';
            console.log('task fail :'+ JSON.stringify(task));
            
            await manager.callApi("discord.sendMessage", {
                channelId : task.discord.channel_id,
                userId : task.discord.user_id,
                text : 'リプレイを録画できませんでした :' + task.replay_id
            });
            await manager.callApi('db.updateStatus', {id:task.record_id, status : 'error'});
        }

        if(task.obs.record_start == false && isObsStart === true) {
            task.obs.record_start == true;
            await manager.callApi('db.updateStatus', {id:task.record_id, status : 'recording'});
        }

        if(task.obs.record_start == true && task.obs.record_end == false && isObsStart === false) {
            task.obs.record_end == true;
            task.status = 'recorded';
            await manager.callApi('db.updateStatus', {id:task.record_id, status : 'recorded'});
        }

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
        }
    };

    context.task = task;
    console.log('start task :' + JSON.stringify({
        user_id : record.discord_user_id,
        replay_id : record.replay_id,
        record_id : record.id
    }));
};

setTimeout(() => {
    console.log("watch start.");
    pool();
}, 5000);