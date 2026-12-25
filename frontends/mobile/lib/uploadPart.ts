/**
 * A file part Expo's fetch can send (Expo SDK 58 installs its own `fetch`).
 *
 * The old React Native shape `{ uri, name, type }` is rejected there with
 * "Unsupported FormDataPart implementation". Expo's FormData keeps a plain object
 * as-is, and its fetch reads `bytes()` and labels the part with `name` and `type`.
 * So every upload sends this shape (see lib/upload.ts).
 */
export interface UploadPart { name: string; type: string; bytes: () => Promise<Uint8Array> }

const SAFE_NAME = /[^\w.\-]+/g;

/** Build the part. `read` returns the file's bytes (expo-file-system in the app, a stub in tests). */
export function uploadPart(file: { uri: string; name?: string | null; type?: string | null }, read: (uri: string) => Promise<Uint8Array>, fallbackName = 'file'): UploadPart {
  if (!file.uri) throw new Error('No file was chosen.');
  const name = (file.name || fallbackName).replace(SAFE_NAME, '_').slice(0, 120) || fallbackName;
  return { name, type: file.type || 'application/octet-stream', bytes: () => read(file.uri) };
}
