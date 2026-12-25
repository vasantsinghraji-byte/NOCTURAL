import { File } from 'expo-file-system';
import { uploadPart, type UploadPart } from './uploadPart';

/** A picked photo or document, ready for any `api.upload…` call (see lib/uploadPart.ts). */
export function uploadFile(uri: string, name?: string | null, type?: string | null, fallbackName?: string): UploadPart {
  return uploadPart({ uri, name, type }, (u) => new File(u).bytes(), fallbackName);
}
