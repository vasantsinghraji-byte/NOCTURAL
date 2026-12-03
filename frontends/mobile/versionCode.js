/**
 * Android versionCode for this build. Google Play refuses an upload whose code
 * isn't higher than every earlier one, so release builds pass NABZ_VERSION_CODE
 * (the build script uses the branch's commit count: the same commit always gets
 * the same code, and later commits a higher one). Unset → 1, for local builds.
 */
const MAX_VERSION_CODE = 2100000000; // Google Play's limit

function androidVersionCode(env = process.env) {
  const raw = env.NABZ_VERSION_CODE;
  if (raw === undefined || raw === '') return 1;
  const code = Number(raw);
  if (!/^\d+$/.test(String(raw).trim()) || !Number.isSafeInteger(code) || code < 1 || code > MAX_VERSION_CODE) {
    throw new Error(`NABZ_VERSION_CODE must be a whole number from 1 to ${MAX_VERSION_CODE}`);
  }
  return code;
}

module.exports = { androidVersionCode, MAX_VERSION_CODE };
