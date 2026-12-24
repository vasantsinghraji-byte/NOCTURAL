import { isNetworkFailure, looksTechnical } from '../../shared/src/connection';

/**
 * The one sentence a screen shows for an error. Never a Java/JS exception, a
 * stack line or the server's address; a lost connection always reads the same.
 */
export const OFFLINE_TEXT = 'Can’t reach Nabz right now. Check your internet connection and try again.';
export const GENERIC_TEXT = 'Something went wrong. Please try again.';

export function errorText(err: unknown, offlineText = OFFLINE_TEXT): string {
  if (isNetworkFailure(err)) return offlineText;
  const message = err instanceof Error ? err.message : typeof err === 'string' ? err : '';
  if (!message.trim() || looksTechnical(message)) return GENERIC_TEXT;
  return message;
}

export { isNetworkFailure };
