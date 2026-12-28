import { mkdir, readdir, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { dirname, join, relative, sep } from 'node:path';
import {
  DeleteObjectCommand,
  GetObjectCommand,
  ListObjectsV2Command,
  PutObjectCommand,
  S3Client,
} from '@aws-sdk/client-s3';
import { storageUrl } from './config.ts';

type Store = {
  put(key: string, bytes: Uint8Array, contentType: string): Promise<void>;
  get(key: string, expectedBytes: number): Promise<Uint8Array>;
  /** Removing what is already gone is not a mistake. */
  remove(key: string): Promise<void>;
  /** Every key under a folder, whose name ends in a slash. */
  list(folder: string): Promise<string[]>;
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
          { abortSignal: AbortSignal.timeout(30_000) },
        );
      },
      async get(key, expectedBytes) {
        const { Body, ContentLength } = await client.send(
          new GetObjectCommand({ Bucket: bucket, Key: key }),
          {
            abortSignal: AbortSignal.timeout(30_000),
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
      async remove(key) {
        await client.send(new DeleteObjectCommand({ Bucket: bucket, Key: key }), {
          abortSignal: AbortSignal.timeout(30_000),
        });
      },
      async list(folder) {
        const keys: string[] = [];
        let next: string | undefined;
        do {
          const page = await client.send(
            new ListObjectsV2Command({ Bucket: bucket, Prefix: folder, ContinuationToken: next }),
            { abortSignal: AbortSignal.timeout(30_000) },
          );
          keys.push(...(page.Contents ?? []).map(({ Key }) => Key!));
          next = page.IsTruncated ? page.NextContinuationToken : undefined;
        } while (next);
        return keys;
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
    async remove(key) {
      await rm(join(directory, key), { force: true });
    },
    async list(folder) {
      const found = await readdir(join(directory, folder), { recursive: true, withFileTypes: true }).catch(
        (error) => {
          if (error.code === 'ENOENT') return [];
          throw error;
        },
      );
      return found
        .filter((entry) => entry.isFile())
        .map((entry) => relative(directory, join(entry.parentPath, entry.name)).split(sep).join('/'));
    },
  };
}

/** The database reads an id in capitals as the same id, while a file store takes it for another name. */
const inSmallLetters = (store: Store): Store => ({
  put: (key, bytes, contentType) => store.put(key.toLowerCase(), bytes, contentType),
  get: (key, expectedBytes) => store.get(key.toLowerCase(), expectedBytes),
  remove: (key) => store.remove(key.toLowerCase()),
  list: (folder) => store.list(folder.toLowerCase()),
});

let store: Store | undefined;
export const objectStore = () => (store ??= inSmallLetters(configuredStore()));
