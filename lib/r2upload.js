const fs = require("node:fs");
const path = require("node:path");
const { S3Client, ListObjectsV2Command } = require("@aws-sdk/client-s3");
const { Upload } = require("@aws-sdk/lib-storage");
const { execFileSync } = require('node:child_process');

function toWindowsPath(linuxPath, mode = "-w") {
    return execFileSync("wslpath", [mode, linuxPath], { encoding: "utf8" }).trim();
};

function toLinuxPath(winPath) {
    return execFileSync("wslpath", ["-u", winPath], { encoding: "utf8" }).trim();
};

const s3 = new S3Client({
    region: "auto",
    endpoint: `https://${process.env.R2_ACCOUNT_ID}.r2.cloudflarestorage.com`,
    credentials: {
        accessKeyId: process.env.R2_ACCESS_KEY_ID,
        secretAccessKey: process.env.R2_SECRET_ACCESS_KEY,
    },
});

const BUCKET_NAME = process.env.R2_BUCKET_NAME;
const MAX_BUCKET_SIZE_BYTES = 9.5 * 1024 ** 3;

async function getCurrentBucketSize() {
    let totalSize = 0;
    let continuationToken = undefined;
    
    do {
        const res = await s3.send(
            new ListObjectsV2Command({
                Bucket: BUCKET_NAME,
                ContinuationToken: continuationToken,
            })
        );
        
        if (res.Contents) {
            for (const item of res.Contents) {
                totalSize += item.Size || 0;
            }
        }
        continuationToken = res.NextContinuationToken;
    } while (continuationToken);
    
    return totalSize;
};

async function uploadToR2(localFilePath, remoteKey) {
    
    const fileSize = fs.statSync(localFilePath).size;
    
    const currentSize = await getCurrentBucketSize();
    if (currentSize + fileSize > MAX_BUCKET_SIZE_BYTES) {
        const msg = `容量制限オーバーのため中止（現在: ${(currentSize / 1024 ** 3).toFixed(2)}GB / 追加: ${(fileSize / 1024 ** 2).toFixed(2)}MB）`;
        return {status: 'error', reason : 'capacity_over' ,  message : msg};
    }
    
    const upload = new Upload({
        client: s3,
        params: {
            Bucket: BUCKET_NAME,
            Key: remoteKey,
            Body: fs.createReadStream(localFilePath),
            ContentType: "video/mp4",
        },
    });
    
    await upload.done();
    const url = `${process.env.R2_PUBLIC_URL}/${encodeURI(remoteKey)}`;

    return {status: 'ok', url:url};
};

module.exports = (manager) => {

    manager.registerApi('r2upload.upload', async (data) => {

        const localFile = manager.isWSL ? toLinuxPath(data.localFile) : data.localFile;
        const result = await uploadToR2(localFile, data.remoteKey);
        data.handler(result.url);
    });
    return {s3:s3};
};