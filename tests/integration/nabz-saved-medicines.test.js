/**
 * Saved medicines (hearts) on the customer's account: read, replace, clean-up, privacy.
 * Real app + real MongoDB; skips when MONGODB_URI is unreachable.
 */

process.env.ENCRYPTION_KEY = process.env.ENCRYPTION_KEY || 'a'.repeat(64);

const request = require('supertest');
const mongoose = require('mongoose');
const Patient = require('../../models/patient');
const Medicine = require('../../models/medicine');

const RUN = `sv${Date.now().toString(36)}`;
const MOBILE = { 'X-Nocturnal-Mobile': 'expo' };
const PASSWORD = 'Strong@12345';
const phone = (n) => `9${String(Date.now() + n).slice(-9)}`;

describe('Saved medicines (real MongoDB)', () => {
  let app;
  let db = false;
  let meds;
  let riya;
  let aman;
  const auth = (t) => ({ Authorization: `Bearer ${t}` });
  const login = async (email) => (await request(app).post('/api/v1/patients/login').set(MOBILE).send({ email, password: PASSWORD })).body.tokens.accessToken;

  beforeAll(async () => {
    try {
      await mongoose.connect(process.env.MONGODB_URI, { serverSelectionTimeoutMS: 3000, autoIndex: false });
      db = true;
    } catch (error) {
      console.warn(`Skipping saved medicine tests: MongoDB unavailable (${error.message})`);
      return;
    }
    app = require('../../app');
    meds = await Medicine.create([
      { name: `Dolo 650 ${RUN}`, slug: `dolo-${RUN}`, genericName: 'Paracetamol', strength: '650mg', form: 'TABLET' },
      { name: `Pan 40 ${RUN}`, slug: `pan-${RUN}`, genericName: 'Pantoprazole', strength: '40mg', form: 'TABLET' }
    ]);
    await Patient.create([
      { name: 'Riya Sharma', email: `riya.${RUN}@nabz.test`, password: PASSWORD, phone: phone(1) },
      { name: 'Aman Verma', email: `aman.${RUN}@nabz.test`, password: PASSWORD, phone: phone(2) }
    ]);
    riya = await login(`riya.${RUN}@nabz.test`);
    aman = await login(`aman.${RUN}@nabz.test`);
  }, 120000);

  afterAll(async () => {
    if (!db) return;
    await Medicine.deleteMany({ _id: { $in: meds.map((m) => m._id) } });
    await Patient.deleteMany({ email: new RegExp(`${RUN}@nabz\\.test$`) });
    await mongoose.disconnect();
  });

  it('starts empty and needs a customer sign-in', async () => {
    if (!db) return;
    expect((await request(app).get('/api/v1/pharmacy/saved')).status).toBe(401);
    const res = await request(app).get('/api/v1/pharmacy/saved').set(auth(riya));
    expect(res.status).toBe(200);
    expect(res.body.ids).toEqual([]);
  });

  it('replaces the list in order, dropping duplicates and medicines not in the catalogue', async () => {
    if (!db) return;
    const [dolo, pan] = meds.map((m) => String(m._id));
    const unknown = String(new mongoose.Types.ObjectId());
    const res = await request(app).put('/api/v1/pharmacy/saved').set(auth(riya)).send({ ids: [pan, unknown, dolo, pan] });
    expect(res.status).toBe(200);
    expect(res.body.ids).toEqual([pan, dolo]);
    expect((await request(app).get('/api/v1/pharmacy/saved').set(auth(riya))).body.ids).toEqual([pan, dolo]);
    // Another customer's list is their own.
    expect((await request(app).get('/api/v1/pharmacy/saved').set(auth(aman))).body.ids).toEqual([]);
  });

  it('refuses bad input and more than 100 ids', async () => {
    if (!db) return;
    expect((await request(app).put('/api/v1/pharmacy/saved').set(auth(riya)).send({ ids: 'x' })).status).toBe(400);
    expect((await request(app).put('/api/v1/pharmacy/saved').set(auth(riya)).send({ ids: ['not-an-id'] })).status).toBe(400);
    const tooMany = Array.from({ length: 101 }, () => String(new mongoose.Types.ObjectId()));
    expect((await request(app).put('/api/v1/pharmacy/saved').set(auth(riya)).send({ ids: tooMany })).status).toBe(400);
  });

  it('is not included in the profile response', async () => {
    if (!db) return;
    const me = await request(app).get('/api/v1/patients/me').set(auth(riya));
    expect(me.status).toBe(200);
    expect(me.body.patient.savedMedicines).toBeUndefined();
  });
});
