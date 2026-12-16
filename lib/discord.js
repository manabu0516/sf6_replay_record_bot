
const { Client, GatewayIntentBits } = require('discord.js');

const client = new Client({
  intents: [
    GatewayIntentBits.Guilds,
    GatewayIntentBits.GuildMessages,
    GatewayIntentBits.MessageContent,
  ],
});

client.login(process.env.DISCORD_TOKEN);

client.once('ready', () => {
    console.log(`Logged in as ${client.user.tag}`);
});

async function send(channelId, userId, text) {
    const channel = await client.channels.fetch(channelId);
    if (channel) {
        const mention = userId ? `<@${userId}> ` : '';
        await channel.send(`${mention}${text}`);
    }
};

module.exports = (manager) => {

    manager.registerApi("discord.sendMessage", async (data) => {
        await send(data.channelId, data.userId, data.text);
    });

    client.on('messageCreate', async (message) => {
        if (message.author.bot){
            return;
        }

        const args = message.content.trim().split(/\s+/);
        const command = args[0].toLowerCase();
        const userId = message.author.id;
        const channelId = message.channel.id;

        if (command === '!rec') {
            const replayId = args[1]?.toUpperCase();
            if (replayId === undefined) {
                return message.reply('リプレイIDを指定してください。（例: `!rec ABC123XYZ`）');
            }

            const rawLabel = args.slice(2).join(' ');
            const label = rawLabel ? Array.from(rawLabel).slice(0, 30).join('') : null;
            const ret = await manager.callApi('db.enqueueReplay',  {userId:userId, channelId:channelId, replayId:replayId, label:label});

            if(ret.ok === false) {
                return message.reply(`リプレイを受け付けできませんでした ${ret.reason}`);
            }

            console.log('regist replay : ' + JSON.stringify({label:label, replayId:replayId}));
            return message.reply(`リプレイID \`${replayId}\` を受け付けました。録画完了後にURLをお知らせします。`);
        }

        if (command === '!list') {
            const list = await manager.callApi('replay.getReplayList', {userId:userId});
            if (list.length === 0) {
                return message.reply('登録されているリプレイはありません。');
            }
            
            const formatted = list
            .map((item, i) => {
                return `${i + 1}. ${item.replayId} ${item.label} : ${item.url}`;
            }).join('\n');

            return message.reply(`**登録再生可能な登録リプレイ一覧**\n${formatted}`);
        }
    });


    return {
        client : client
    };
};