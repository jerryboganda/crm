import { mkdir, readFile, stat, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { GetObjectCommand, PutObjectCommand, S3Client } from '@aws-sdk/client-s3';
import { storageUrl } from './config.ts';

type Store = {
  put(key: string, bytes: Uint8Array, contentType: string): Promise<void>;
  get(key: string, expectedBytes: number): Promise<Uint8Array>;
};

function configuredStore(): Store {
  const endpoint = process.env.CRM_S3_ENDPOINT;
  const bucket = process.env.CRM_S3_BUCKET;
  const accessKeyId = process.env.CRM_S3_ACCESS_KEY;
  const secretAccessKey = process.env.CRM_S3_SECRET_KEY;
  if (endpoint || bucket || accessKeyId || secretAccessKey) {
    if (
      !endpoint ||
      !bucket ||
      !/^[a-z0-9][a-z0-9-]{1,61}[a-z0-9]$/.test(bucket) ||
      !accessKeyId ||
      !secretAccessKey
    ) {
      throw new Error('Private attachment storage requires a complete S3 configuration');
    }
    const client = new S3Client({
      endpoint: storageUrl(endpoint),
      region: 'us-east-1',
      credentials: { accessKeyId, secretAccessKey },
      forcePathStyle: true,
      maxAttempts: 1,
      requestChecksumCalculation: 'WHEN_REQUIRED',
      responseChecksumValidation: 'WHEN_REQUIRED',
    });
    return {
      async put(key, bytes, contentType) {
        await client.send(
          new PutObjectCommand({
            Bucket: bucket,
            Key: key,
            Body: bytes,
            ContentType: contentType,
            ContentLength: bytes.byteLength,
            CacheControl: 'no-store',
            IfNoneMatch: '*',
          }),
          { abortSignal: AbortSignal.timeout(10_000) },
        );
      },
      async get(key, expectedBytes) {
        const { Body, ContentLength } = await client.send(
          new GetObjectCommand({ Bucket: bucket, Key: key }),
          {
            abortSignal: AbortSignal.timeout(10_000),
          },
        );
        if (!Body || ContentLength !== expectedBytes) {
          if (Body && 'destroy' in Body && typeof Body.destroy === 'function') Body.destroy();
          throw new Error('Unexpected stored attachment size');
        }
        const bytes = await Body.transformToByteArray();
        if (bytes.byteLength !== expectedBytes) throw new Error('Incomplete stored attachment');
        return bytes;
      },
    };
  }
  const directory = process.env.STARTUP_DB === 'memory://' ? '.data/test-objects' : '.data/objects';
  return {
    async put(key, bytes) {
      const path = join(directory, key);
      await mkdir(dirname(path), { recursive: true, mode: 0o700 });
      await writeFile(path, bytes, { flag: 'wx', mode: 0o600 });
    },
    async get(key, expectedBytes) {
      const path = join(directory, key);
      if ((await stat(path)).size !== expectedBytes) throw new Error('Unexpected stored attachment size');
      return readFile(path);
    },
  };
}

let store: Store | undefined;
export const objectStore = () => (store ??= configuredStore());
