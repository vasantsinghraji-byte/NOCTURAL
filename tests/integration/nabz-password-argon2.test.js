/**
 * Passwords: Argon2id for new hashes, bcrypt still accepted and upgraded on
 * sign-in (real MongoDB).
 *   - new passwords are stored as Argon2id with OWASP's settings
 *   - an old bcrypt password still signs in, and is then stored as Argon2id
 *     without touching passwordChangedAt (nobody is signed out)
 *   - a wrong password never upgrades anything
 *   - a password changed at the same moment is never overwritten by the upgrade
 *   - the sign-in endpoint works for an account with an old bcrypt hash
 */
const request = require('supertest');
const mongoose = require('mongoose');
const bcrypt = require('bcryptjs');
const Patient = require('../../models/patient');
const User = require('../../models/user');
const { hashPassword, comparePassword, needsRehash, upgradeAfterSignIn, implementation } = require('../../utils/passwordHash');

const PASSWORD = 'Strong@12345';
const RUN = `${Date.now()}${process.pid}`;

describe('Password hashing: Argon2id with bcrypt upgrade (real MongoDB)', () => {
  let db = false;
  let app;

  beforeAll(async () => {
    try {
      await mongoose.connect(process.env.MONGODB_URI, { serverSelectionTimeoutMS: 3000, autoIndex: false });
      db = true;
    } catch (error) {
      console.warn(`Skipping DB password tests: MongoDB unavailable (${error.message})`);
    }
    ({ app } = require('../../server'));
  });

  afterAll(async () => {
    if (!db) return;
    await Promise.all([
      Patient.collection.deleteMany({ email: { $regex: `\\.${RUN}@nabz\\.test$` } }),
      User.collection.deleteMany({ email: { $regex: `\\.${RUN}@nabz\\.test$` } })
    ]);
    await mongoose.disconnect();
  });

  it('hashes new passwords with Argon2id at OWASP settings', async () => {
    expect(implementation()).toBe('argon2id');
    const h = await hashPassword(PASSWORD);
    expect(h).toMatch(/^\$argon2id\$v=19\$m=19456,t=2,p=1\$/);
    expect(await comparePassword(PASSWORD, h)).toBe(true);
    expect(await comparePassword('Wrong@12345', h)).toBe(false);
    expect(needsRehash(h)).toBe(false);
  });

  it('still accepts bcrypt hashes and marks them (and weak Argon2id) for upgrade', async () => {
    const old = await bcrypt.hash(PASSWORD, 10);
    expect(await comparePassword(PASSWORD, old)).toBe(true);
    expect(await comparePassword('Wrong@12345', old)).toBe(false);
    expect(needsRehash(old)).toBe(true);
    expect(needsRehash('$argon2id$v=19$m=4096,t=1,p=1$c2FsdHNhbHQ$aGFzaGhhc2g')).toBe(true);
    expect(await comparePassword(PASSWORD, 'plain-text')).toBe(false);
    expect(await comparePassword(PASSWORD, undefined)).toBe(false);
  });

  it('upgrades an old bcrypt password on sign-in without signing anyone out', async () => {
    if (!db) return;
    const p = await Patient.create({ name: 'Old Hash', email: `old.${RUN}@nabz.test`, password: PASSWORD, phone: '9876512001' });
    expect((await Patient.findById(p._id).select('+password').lean()).password).toMatch(/^\$argon2id\$/);

    // As stored before this change.
    const legacy = await bcrypt.hash(PASSWORD, 10);
    await Patient.collection.updateOne({ _id: p._id }, { $set: { password: legacy }, $unset: { passwordChangedAt: 1 } });

    const wrong = await Patient.findById(p._id).select('+password');
    expect(await wrong.comparePassword('Wrong@12345')).toBe(false);
    expect((await Patient.collection.findOne({ _id: p._id })).password).toBe(legacy); // no upgrade on a wrong password

    const right = await Patient.findById(p._id).select('+password');
    expect(await right.comparePassword(PASSWORD)).toBe(true);
    const after = await Patient.collection.findOne({ _id: p._id });
    expect(after.password).toMatch(/^\$argon2id\$v=19\$m=19456,t=2,p=1\$/);
    expect(after.passwordChangedAt).toBeUndefined();
    expect(await comparePassword(PASSWORD, after.password)).toBe(true);

    // A later save of the same document must not hash the hash.
    right.name = 'Old Hash Renamed';
    await right.save();
    expect(await (await Patient.findById(p._id).select('+password')).comparePassword(PASSWORD)).toBe(true);
  });

  it('never overwrites a password that changed at the same moment', async () => {
    if (!db) return;
    const u = await User.create({ name: 'Race Nurse', email: `race.${RUN}@nabz.test`, password: PASSWORD, phone: '9876512002', role: 'nurse', isVerified: true });
    const legacy = await bcrypt.hash(PASSWORD, 10);
    await User.collection.updateOne({ _id: u._id }, { $set: { password: legacy } });
    const doc = await User.findById(u._id).select('+password');

    const changed = await hashPassword('Changed@12345');
    await User.collection.updateOne({ _id: u._id }, { $set: { password: changed } }); // a reset lands first
    expect(await upgradeAfterSignIn(doc, PASSWORD)).toBe(false);
    expect((await User.collection.findOne({ _id: u._id })).password).toBe(changed);
  });

  it('signs in through the API with an old bcrypt hash, then stores Argon2id', async () => {
    if (!db) return;
    const p = await Patient.create({ name: 'Api Login', email: `api.${RUN}@nabz.test`, password: PASSWORD, phone: '9876512003' });
    await Patient.collection.updateOne({ _id: p._id }, { $set: { password: await bcrypt.hash(PASSWORD, 10) } });
    const res = await request(app).post('/api/v1/patients/login').set('X-Nocturnal-Mobile', 'expo').send({ email: `api.${RUN}@nabz.test`, password: PASSWORD });
    expect(res.status).toBe(200);
    expect((await Patient.collection.findOne({ _id: p._id })).password).toMatch(/^\$argon2id\$/);
  });
});
