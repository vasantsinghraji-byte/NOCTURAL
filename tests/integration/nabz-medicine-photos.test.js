/**
 * Admin pack photos for catalogue medicines: upload, public view, remove.
 * Real app + real MongoDB + local storage; skips when MONGODB_URI is unreachable.
 */

process.env.ENCRYPTION_KEY = process.env.ENCRYPTION_KEY || 'a'.repeat(64);

const fs = require('fs');
const request = require('supertest');
const mongoose = require('mongoose');
const User = require('../../models/user');
const Patient = require('../../models/patient');
const Medicine = require('../../models/medicine');
const storageConfig = require('../../config/storage');

const RUN = `mp${Date.now().toString(36)}`;
const MOBILE = { 'X-Nocturnal-Mobile': 'expo' };
const PASSWORD = 'Strong@12345';
const phone = (n) => `9${String(Date.now() + n).slice(-9)}`;
// Smallest files with real magic bytes (the upload check reads them).
const JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01, 0x01, 0x00, 0x00, 0x01, 0x00, 0x01, 0x00, 0x00, 0xff, 0xd9]);
const PDF = Buffer.from('%PDF-1.4\n%nabz test\n%%EOF\n');
const b64 = (s) => Buffer.from(s, 'utf8').toString('base64url');

describe('Medicine pack photos (real MongoDB)', () => {
  let app;
  let db = false;
  let medicine;
  let other;
  let adminToken;
  let patientToken;
  const auth = (t) => ({ Authorization: `Bearer ${t}` });
  const upload = (id, bytes, name, type, token = adminToken) => request(app)
    .post(`/api/v1/pharmacy/admin/medicines/${id}/photos`).set(auth(token))
    .attach('medicinePhoto', bytes, { filename: name, contentType: type });
  const images = async (id) => (await Medicine.findById(id).select('images').lean()).images;

  beforeAll(async () => {
    try {
      await mongoose.connect(process.env.MONGODB_URI, { serverSelectionTimeoutMS: 3000, autoIndex: false });
      db = true;
    } catch (error) {
      console.warn(`Skipping medicine photo tests: MongoDB unavailable (${error.message})`);
      return;
    }
    await User.createIndexes();
    app = require('../../app');
    [medicine, other] = await Medicine.create([
      { name: `Dolo 650 ${RUN}`, slug: `dolo-${RUN}`, genericName: 'Paracetamol', strength: '650mg', form: 'TABLET' },
      { name: `Pan 40 ${RUN}`, slug: `pan-${RUN}`, genericName: 'Pantoprazole', strength: '40mg', form: 'TABLET' }
    ]);
    await User.create({ name: 'Catalogue Admin', email: `admin.${RUN}@nabz.test`, password: PASSWORD, phone: phone(1), role: 'platform_admin', isVerified: true });
    adminToken = (await request(app).post('/api/v1/auth/login').set(MOBILE).send({ email: `admin.${RUN}@nabz.test`, password: PASSWORD, portal: 'admin' })).body.tokens.accessToken;
    await Patient.create({ name: 'Riya Sharma', email: `riya.${RUN}@nabz.test`, password: PASSWORD, phone: phone(2) });
    patientToken = (await request(app).post('/api/v1/patients/login').set(MOBILE).send({ email: `riya.${RUN}@nabz.test`, password: PASSWORD })).body.tokens.accessToken;
  }, 120000); // loading the app is slow on a busy machine

  afterAll(async () => {
    if (!db) return;
    for (const m of [medicine, other]) {
      for (const url of (await images(m._id)) || []) {
        await request(app).delete(`/api/v1/pharmacy/admin/medicines/${m._id}/photos`).set(auth(adminToken)).send({ url });
      }
    }
    await Medicine.deleteMany({ _id: { $in: [medicine._id, other._id] } });
    await User.deleteMany({ email: new RegExp(`${RUN}@nabz\\.test$`) });
    await Patient.deleteMany({ email: new RegExp(`${RUN}@nabz\\.test$`) });
    await mongoose.disconnect();
  });

  it('an admin uploads a JPEG; anyone can view it from the listed path', async () => {
    if (!db) return;
    const res = await upload(medicine._id, JPEG, 'dolo-front.jpg', 'image/jpeg');
    expect(res.status).toBe(201);
    expect(res.body.url).toMatch(new RegExp(`^/api/v1/pharmacy/medicine-photos/${medicine._id}/[A-Za-z0-9_-]+$`));
    expect(await images(medicine._id)).toEqual([res.body.url]);

    const view = await request(app).get(res.body.url); // no sign-in
    expect(view.status).toBe(200);
    expect(view.headers['content-type']).toMatch(/image\/jpeg/);
    expect(Buffer.compare(view.body, JPEG)).toBe(0);

    // The "Without photos" filter now leaves this one out and keeps the other.
    const list = await request(app).get('/api/v1/pharmacy/admin/medicines?noPhoto=true&limit=200').set(auth(adminToken));
    const ids = list.body.medicines.map((m) => String(m._id));
    expect(ids).toContain(String(other._id));
    expect(ids).not.toContain(String(medicine._id));
  });

  it('refuses PDFs, fake images and non-admins, and keeps no file', async () => {
    if (!db) return;
    const before = await images(medicine._id);
    expect((await upload(medicine._id, PDF, 'leaflet.pdf', 'application/pdf')).status).toBe(400);
    expect((await upload(medicine._id, Buffer.from('MZ not a photo'), 'x.jpg', 'image/jpeg')).status).toBe(400);
    expect([401, 403]).toContain((await upload(medicine._id, JPEG, 'x.jpg', 'image/jpeg', patientToken)).status);
    expect(await images(medicine._id)).toEqual(before);
  });

  it('the public path only serves listed photos of that medicine', async () => {
    if (!db) return;
    const [url] = await images(medicine._id);
    const token = url.split('/').pop();
    // Same file under another medicine's id: not listed there.
    expect((await request(app).get(`/api/v1/pharmacy/medicine-photos/${other._id}/${token}`)).status).toBe(404);
    // A token pointing at some other stored file (a prescription).
    expect((await request(app).get(`/api/v1/pharmacy/medicine-photos/${medicine._id}/${b64(`prescriptions/${medicine._id}/rx.jpg`)}`)).status).toBe(404);
    expect((await request(app).get(`/api/v1/pharmacy/medicine-photos/${medicine._id}/${b64(`medicine-photos/${medicine._id}/../../prescriptions/a.jpg`)}`)).status).toBe(404);
    expect((await request(app).get(`/api/v1/pharmacy/medicine-photos/not-an-id/${token}`)).status).toBe(400);
  });

  it('caps a medicine at 6 photos and removes the uploaded file when refused', async () => {
    if (!db) return;
    await Medicine.updateOne({ _id: other._id }, { $set: { images: Array.from({ length: 6 }, (_, i) => `https://cdn.example/${RUN}-${i}.jpg`) } });
    const res = await upload(other._id, JPEG, 'pan.jpg', 'image/jpeg');
    expect(res.status).toBe(400);
    expect(res.body.message).toMatch(/up to 6 photos/);
    expect(await images(other._id)).toHaveLength(6);
    const dir = storageConfig.resolveLocalFile(`medicine-photos/${other._id}`);
    expect(fs.existsSync(dir) ? fs.readdirSync(dir) : []).toEqual([]);
    await Medicine.updateOne({ _id: other._id }, { $set: { images: [] } });
  });

  it('removing a photo takes it off the medicine and deletes the file', async () => {
    if (!db) return;
    const [url] = await images(medicine._id);
    const key = Buffer.from(url.split('/').pop(), 'base64url').toString('utf8');
    expect(fs.existsSync(storageConfig.resolveLocalFile(key))).toBe(true);
    const res = await request(app).delete(`/api/v1/pharmacy/admin/medicines/${medicine._id}/photos`).set(auth(adminToken)).send({ url });
    expect(res.status).toBe(200);
    expect(res.body.images).toEqual([]);
    expect(fs.existsSync(storageConfig.resolveLocalFile(key))).toBe(false);
    expect((await request(app).get(url)).status).toBe(404);
  });
});
