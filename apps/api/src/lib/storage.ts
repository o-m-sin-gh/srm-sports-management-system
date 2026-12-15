import { promises as fs } from 'fs';
import path from 'path';
import jwt from 'jsonwebtoken';
import { DeleteObjectCommand, GetObjectCommand, PutObjectCommand, S3Client } from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import { env, isProd } from '../config/env';

// One interface for both drivers, so the rest of the app never knows where files live.
const useS3 = env.STORAGE_DRIVER === 's3';
const root = path.resolve(env.STORAGE_DIR);
if (!useS3 && isProd) console.warn('STORAGE_DRIVER=local in production: files are kept on this server\'s disk. Use s3 unless that is intended, and back the directory up.');

let s3: S3Client | null = null;
const client = () =>
  (s3 ??= new S3Client({
    region: env.S3_REGION,
    endpoint: env.S3_ENDPOINT || undefined,
    forcePathStyle: !!env.S3_ENDPOINT, // required for MinIO
    credentials: { accessKeyId: env.S3_ACCESS_KEY!, secretAccessKey: env.S3_SECRET_KEY! },
  }));

/** Resolve a storage key to a path inside the storage directory, refusing anything that escapes it. */
export function localPath(key: string) {
  const p = path.resolve(root, key);
  if (p !== root && !p.startsWith(root + path.sep)) throw new Error('Invalid storage key');
  return p;
}

export async function putObject(key: string, body: Buffer, contentType: string) {
  if (useS3) {
    await client().send(new PutObjectCommand({ Bucket: env.S3_BUCKET, Key: key, Body: body, ContentType: contentType }));
    return;
  }
  const file = localPath(key);
  await fs.mkdir(path.dirname(file), { recursive: true });
  await fs.writeFile(file, body);
}

export async function deleteObject(key: string) {
  if (useS3) {
    await client().send(new DeleteObjectCommand({ Bucket: env.S3_BUCKET, Key: key }));
    return;
  }
  await fs.rm(localPath(key), { force: true });
}

const FILE_AUDIENCE = 'file-download';

/** Short-lived download link. S3 signs a bucket URL; local storage signs a token the API serves at /api/v1/files/:token. */
export async function signedDownloadUrl(key: string, fileName: string, expiresInSec = 300) {
  if (useS3) {
    return getSignedUrl(
      client(),
      new GetObjectCommand({ Bucket: env.S3_BUCKET, Key: key, ResponseContentDisposition: `${key.startsWith('gallery/') ? 'inline' : 'attachment'}; filename="${fileName.replace(/["\r\n]/g, '')}"` }),
      { expiresIn: expiresInSec },
    );
  }
  // The audience claim stops an access token from being used as a file link, and the reverse
  const token = jwt.sign({ key, name: fileName }, env.JWT_ACCESS_SECRET, { audience: FILE_AUDIENCE, expiresIn: expiresInSec });
  return `/api/v1/files/${token}`;
}

export function verifyFileToken(token: string): { key: string; name: string } {
  const p = jwt.verify(token, env.JWT_ACCESS_SECRET, { audience: FILE_AUDIENCE }) as jwt.JwtPayload;
  if (typeof p.key !== 'string' || typeof p.name !== 'string') throw new Error('Malformed file token');
  return { key: p.key, name: p.name };
}

export const storageDriver = env.STORAGE_DRIVER;
