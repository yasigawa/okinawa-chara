import { DeleteObjectCommand, S3Client } from "@aws-sdk/client-s3";
import { createPresignedPost } from "@aws-sdk/s3-presigned-post";
import { MAX_IMAGE_BYTES, type ImageContentType, type UploadTicket } from "@chara/shared";

/** 画像アップロード先の約束ごと。本番は S3、ローカルはメモリ。 */
export interface ImageStore {
  createUpload(imageKey: string, contentType: ImageContentType): Promise<UploadTicket>;
  delete(imageKey: string): Promise<void>;
}

/**
 * S3 の「署名付き POST」を発行する。
 * ブラウザは Lambda を経由せず S3 に直接アップロードできるので、大きなファイルでも Lambda に負担がかかりません。
 * サイズ上限と Content-Type は署名に含まれるので、ブラウザ側でごまかすことはできません。
 */
export class S3ImageStore implements ImageStore {
  constructor(
    private readonly bucket: string,
    private readonly s3: S3Client = new S3Client({}),
  ) {}

  async createUpload(imageKey: string, contentType: ImageContentType): Promise<UploadTicket> {
    const { url, fields } = await createPresignedPost(this.s3, {
      Bucket: this.bucket,
      Key: imageKey,
      Conditions: [
        ["content-length-range", 1, MAX_IMAGE_BYTES],
        ["eq", "$Content-Type", contentType],
      ],
      Fields: { "Content-Type": contentType },
      Expires: 300, // 5分間だけ有効
    });
    return { url, fields, imageKey };
  }

  async delete(imageKey: string): Promise<void> {
    await this.s3.send(new DeleteObjectCommand({ Bucket: this.bucket, Key: imageKey }));
  }
}

/** ローカル開発用: local-server.ts が受け取ってメモリに保存する */
export class LocalImageStore implements ImageStore {
  readonly files = new Map<string, { contentType: string; data: Buffer }>();

  async createUpload(imageKey: string, contentType: ImageContentType): Promise<UploadTicket> {
    return { url: "/api/_local/upload", fields: { key: imageKey, "Content-Type": contentType }, imageKey };
  }

  async delete(imageKey: string): Promise<void> {
    this.files.delete(imageKey);
  }
}

export const EXTENSIONS: Record<ImageContentType, string> = {
  "image/png": "png",
  "image/jpeg": "jpg",
  "image/webp": "webp",
};
