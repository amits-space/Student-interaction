import { R2Bucket } from '@cloudflare/workers-types';

export const getPresignedUrl = async (bucket: R2Bucket, key: string, publicUrlBase: string): Promise<string> => {
  // Since we are returning public URL according to prompt, we can just append key.
  // Real presigned URLs require R2 integration with AWS S3 SDK, but Cloudflare R2 supports custom domains.
  // For simplicity and adhering to the prompt "file_url (TEXT — R2 public URL)", 
  // we'll return a public URL. If we need actual signed URLs, we'd use AwsV4Signer.
  // But let's stick to the prompt's simplicity for now.
  return `${publicUrlBase}/${key}`;
};

export const uploadFile = async (bucket: R2Bucket, key: string, file: File): Promise<void> => {
  await bucket.put(key, file.stream(), {
    httpMetadata: {
      contentType: file.type,
    },
  });
};

export const deleteFile = async (bucket: R2Bucket, key: string): Promise<void> => {
  await bucket.delete(key);
};
