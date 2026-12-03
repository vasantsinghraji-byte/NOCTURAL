/**
 * Password hashing: one-way, salted and deliberately slow.
 *
 * New passwords are hashed with Argon2id (OWASP's first choice) using OWASP's
 * minimum settings: 19 MiB of memory, 2 passes, 1 lane. Passwords stored
 * earlier as bcrypt hashes ($2a$/$2b$) still verify, and are upgraded to
 * Argon2id the next time that person signs in (needsRehash + the models'
 * comparePassword), so nobody has to reset a password.
 *
 * Passwords are never encrypted (e.g. with RSA): anything encrypted can be
 * decrypted by whoever gets the key, while a hash can only be checked.
 *
 * Both libraries are native (@node-rs) and hash on background threads, so a
 * burst of sign-ins doesn't freeze the server. If native Argon2 can't load on
 * some platform, new hashes fall back to bcrypt rather than breaking sign-in.
 */

const logger = require('./logger');

const BCRYPT_ROUNDS = 10;
const ARGON2 = Object.freeze({ memoryCost: 19456, timeCost: 2, parallelism: 1 }); // KiB, passes, lanes

let impl;

function bcryptImpl() {
  try {
    const native = require('@node-rs/bcrypt');
    return { hash: (p) => native.hash(p, BCRYPT_ROUNDS), compare: (p, h) => native.compare(p, h) };
  } catch (err) {
    logger.warn('Native bcrypt unavailable, using bcryptjs (slower under load)', { error: err.message });
    const js = require('bcryptjs');
    return { hash: (p) => js.hash(p, BCRYPT_ROUNDS), compare: (p, h) => js.compare(p, h) };
  }
}

function load() {
  if (impl) return impl;
  const bcrypt = bcryptImpl();
  let argon2 = null;
  try {
    const a = require('@node-rs/argon2');
    argon2 = {
      hash: (p) => a.hash(p, { algorithm: a.Algorithm.Argon2id, ...ARGON2 }),
      verify: (p, h) => a.verify(h, p)
    };
  } catch (err) {
    logger.warn('Native Argon2 unavailable, new passwords use bcrypt', { error: err.message });
  }
  impl = { argon2, bcrypt, name: argon2 ? 'argon2id' : 'bcrypt' };
  return impl;
}

const isArgon2id = (hash) => typeof hash === 'string' && hash.startsWith('$argon2id$');
const isBcrypt = (hash) => typeof hash === 'string' && /^\$2[aby]\$\d{2}\$/.test(hash);

/** Hash a new password (Argon2id). */
async function hashPassword(plain) {
  const { argon2, bcrypt } = load();
  return argon2 ? argon2.hash(String(plain)) : bcrypt.hash(String(plain));
}

/** Check a password against a stored hash (Argon2id or bcrypt). False for a missing or malformed hash. */
async function comparePassword(plain, hash) {
  const { argon2, bcrypt } = load();
  if (isArgon2id(hash)) {
    if (!argon2) return false; // can't happen once a server has written one, but never throw at sign-in
    try { return await argon2.verify(String(plain), hash); } catch { return false; }
  }
  if (isBcrypt(hash)) return bcrypt.compare(String(plain), hash);
  return false;
}

/** Settings a stored Argon2id hash was made with, e.g. { m: 19456, t: 2, p: 1 }. */
function argon2Params(hash) {
  const m = /\$m=(\d+),t=(\d+),p=(\d+)\$/.exec(hash || '');
  return m ? { m: Number(m[1]), t: Number(m[2]), p: Number(m[3]) } : null;
}

/**
 * Whether a stored hash (that just verified) should be replaced: anything that
 * isn't Argon2id, or Argon2id made with weaker settings than today's.
 */
function needsRehash(hash) {
  if (!load().argon2) return false; // nothing stronger to move to on this server
  if (!isArgon2id(hash)) return true;
  const p = argon2Params(hash);
  return !p || p.m < ARGON2.memoryCost || p.t < ARGON2.timeCost || p.p < ARGON2.parallelism;
}

/**
 * After `plain` verified against `doc.password`: store it as Argon2id when the
 * stored hash is older or weaker. Replaces the hash only if it is still the
 * one we checked (a password change at the same moment wins), skips the save
 * hooks (no passwordChangedAt, so sessions stay signed in), and never fails
 * the sign-in. `doc` is not changed, so a later doc.save() can't re-hash a hash.
 */
async function upgradeAfterSignIn(doc, plain) {
  const old = doc && doc.password;
  if (!old || !needsRehash(old)) return false;
  try {
    const fresh = await hashPassword(plain);
    const res = await doc.constructor.updateOne({ _id: doc._id, password: old }, { $set: { password: fresh } });
    return res.modifiedCount === 1;
  } catch (err) {
    logger.warn('Password hash upgrade skipped', { error: err.message });
    return false;
  }
}

module.exports = { hashPassword, comparePassword, needsRehash, upgradeAfterSignIn, isArgon2id, ARGON2, implementation: () => load().name };
