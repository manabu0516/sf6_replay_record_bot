const fs = require('fs');
const path = require('path');
const Database = require('better-sqlite3');

const rawDbPath = process.env.DB_PATH || path.join(__dirname, '..', 'data', 'replays.db');
const dbPath = path.resolve(rawDbPath);

const dataDir = path.dirname(dbPath);
if (!fs.existsSync(dataDir)) {
    fs.mkdirSync(dataDir, { recursive: true });
}

const db = new Database(dbPath);
db.pragma('journal_mode = WAL');

db.exec(`
  CREATE TABLE IF NOT EXISTS replay_queue (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    discord_user_id TEXT NOT NULL,
    channel_id TEXT NOT NULL,
    replay_id TEXT NOT NULL,
    label TEXT,
    status TEXT NOT NULL DEFAULT 'pending', -- pending, recording, error, recorded, encoding, encoded, uploading, uploaded, complete
    output_path1 TEXT,
    output_path2 TEXT,
    output_path3 TEXT,
    video_url TEXT,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
  )
`);

const MAX_PENDING_PER_USER = Number(process.env.MAX_PENDING_PER_USER) || 3;

function enqueueReplay(userId, channelId, replayId, label) {
    const existing = db.prepare('SELECT id, status FROM replay_queue WHERE discord_user_id = ? AND replay_id = ?')
        .get(userId, replayId);

    if (existing) {
        return { ok: false, reason: 'duplicate', status: existing.status };
    }

    const { count } = db.prepare("SELECT COUNT(*) AS count FROM replay_queue WHERE discord_user_id = ? AND status = 'pending'")
        .get(userId);

    if (count >= MAX_PENDING_PER_USER) {
        return { ok: false, reason: 'limit_exceeded', count, limit: MAX_PENDING_PER_USER };
    }

    const info = db.prepare(`
        INSERT INTO replay_queue (discord_user_id, channel_id, replay_id, label)
        VALUES (?, ?, ?, ?)
    `).run(userId, channelId, replayId, label);
    return { ok: true, id: info.lastInsertRowid };
};

function getOldestPendingJob() {
    return db.prepare(`SELECT * FROM replay_queue WHERE status = 'pending' ORDER BY created_at ASC, id ASC LIMIT 1`)
        .get();
};

function getProcessingJob() {
    return db.prepare(`SELECT * FROM replay_queue WHERE status NOT IN ('pending', 'complete', 'error') ORDER BY created_at ASC, id ASC LIMIT 1`)
        .get();
};

function getCompletedReplaysByUser(userId) {
    return db.prepare(`SELECT * FROM replay_queue WHERE discord_user_id = ? AND status = 'complete' ORDER BY created_at DESC, id DESC`)
        .all(userId);
};

function updateStatusById(id, status) {
    const info = db.prepare(`UPDATE replay_queue SET status = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?`)
        .run(status, id);
    return info.changes > 0;
};

function updateOutputPath1ById(id, outputPath) {
    const info = db.prepare(`UPDATE replay_queue SET output_path1 = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?`)
        .run(outputPath, id);
    return info.changes > 0;
};

function updateOutputPath2ById(id, outputPath) {
    const info = db.prepare(`UPDATE replay_queue SET output_path2 = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?`)
        .run(outputPath, id);
    return info.changes > 0;
};

function updateOutputPath3ById(id, outputPath) {
    const info = db.prepare(`UPDATE replay_queue SET output_path3 = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?`)
        .run(outputPath3, id);
    return info.changes > 0;
};

function updateVideoUrlById(id, videoUrl) {
    const info = db.prepare(`UPDATE replay_queue SET video_url = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?`)
        .run(videoUrl, id);
    return info.changes > 0;
};

module.exports = (manager) => {
    manager.registerApi('db.enqueueReplay', (data) => {
        return enqueueReplay(data.userId, data.channelId, data.replayId, data.label);
    });
    manager.registerApi('db.getOldestPendingJob', () => {
        return getOldestPendingJob();
    });
    manager.registerApi('db.getProcessingJob', () => {
        return getProcessingJob();
    });
    manager.registerApi('db.getVideos', (data) => {
        return getCompletedReplaysByUser(data.userId);
    });
    manager.registerApi('db.updateStatus', (data) => {
        return updateStatusById(data.id, data.status);
    });
    manager.registerApi('db.updatePath', (data) => {
        if(data.attr = 'path1') {
            return updateOutputPath1ById(data.id, data.path);
        }
        if(data.attr = 'path2') {
            return updateOutputPath2ById(data.id, data.path);
        }
        if(data.attr = 'path2') {
            return updateOutputPath3ById(data.id, data.path);
        }
        if(data.attr = 'video') {
            return updateVideoUrlById(data.id, data.path);
        }
    });
    return {db:db};
};