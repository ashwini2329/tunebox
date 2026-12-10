import {
  CreateBucketCommand,
  DeleteObjectsCommand,
  GetObjectCommand,
  HeadBucketCommand,
  ListObjectsV2Command,
  PutObjectCommand,
  S3Client,
} from '@aws-sdk/client-s3';
import { Global, Injectable, Module, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { createReadStream, createWriteStream } from 'node:fs';
import { stat } from 'node:fs/promises';
import type { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { env } from '../env';

/** Private object storage (MinIO locally, S3 in a deployment). */
@Injectable()
export class StorageService implements OnModuleInit, OnModuleDestroy {
  private readonly client = new S3Client({
    endpoint: env.S3_ENDPOINT,
    region: 'us-east-1',
    forcePathStyle: true,
    credentials: { accessKeyId: env.S3_ACCESS_KEY, secretAccessKey: env.S3_SECRET_KEY },
  });
  private readonly bucket = env.S3_BUCKET;

  async onModuleInit() {
    try {
      await this.client.send(new HeadBucketCommand({ Bucket: this.bucket }));
    } catch {
      try {
        await this.client.send(new CreateBucketCommand({ Bucket: this.bucket }));
      } catch (error) {
        // The API and the worker can start at the same moment
        if ((error as Error).name !== 'BucketAlreadyOwnedByYou') throw error;
      }
    }
  }

  onModuleDestroy() {
    this.client.destroy();
  }

  async putFile(key: string, path: string, contentType: string) {
    const { size } = await stat(path);
    await this.client.send(
      new PutObjectCommand({
        Bucket: this.bucket,
        Key: key,
        Body: createReadStream(path),
        ContentLength: size,
        ContentType: contentType,
      }),
    );
  }

  /** Null when the object does not exist. */
  async open(key: string): Promise<{ body: Readable; length?: number } | null> {
    try {
      const res = await this.client.send(new GetObjectCommand({ Bucket: this.bucket, Key: key }));
      return { body: res.Body as Readable, length: res.ContentLength };
    } catch (error) {
      if ((error as Error).name === 'NoSuchKey') return null;
      throw error;
    }
  }

  async download(key: string, path: string) {
    const object = await this.open(key);
    if (!object) throw new Error(`Missing object ${key}`);
    await pipeline(object.body, createWriteStream(path));
  }

  async deletePrefix(prefix: string) {
    for (;;) {
      const page = await this.client.send(new ListObjectsV2Command({ Bucket: this.bucket, Prefix: prefix }));
      if (!page.Contents?.length) return;
      await this.client.send(
        new DeleteObjectsCommand({
          Bucket: this.bucket,
          Delete: { Objects: page.Contents.map((o) => ({ Key: o.Key })) },
        }),
      );
    }
  }
}

@Global()
@Module({ providers: [StorageService], exports: [StorageService] })
export class StorageModule {}
