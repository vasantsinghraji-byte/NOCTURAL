/**
 * Prescription upload with the exact multipart body the app's fetch sends.
 *
 * Expo SDK 58 replaced React Native's fetch; the app now sends file parts built
 * by frontends/mobile/lib/upload.ts and Expo's convertFormData. This builds the
 * same bytes (boundary, Content-Disposition with filename, part Content-Type)
 * so a server-side change that rejects them fails here, not on a phone.
 */
const request = require('supertest');
const mongoose = require('mongoose');
const Patient = require('../../models/patient');

const MOBILE = { 'X-Nocturnal-Mobile': 'expo' };
const PASSWORD = 'Strong@12345';
const RUN = `${Date.now()}${process.pid}`.slice(-12);

// Smallest files with real magic bytes (the upload check reads them).
const JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01, 0x01, 0x00, 0x00, 0x01, 0x00, 0x01, 0x00, 0x00, 0xff, 0xd9]);
const PDF = Buffer.from('%PDF-1.4\n%nabz test prescription\n%%EOF\n');

/** Same layout as expo/src/winter/fetch/convertFormData.ts. */
function expoMultipart(field, { name, type, bytes }) {
  const boundary = `----ExpoFetchFormBoundary${RUN.padEnd(16, '0').slice(0, 16)}`;
  const head = `--${boundary}\r\ncontent-disposition: form-data; name="${field}"; filename="${encodeURIComponent(name)}"\r\ncontent-type: ${type}\r\n\r\n`;
  const body = Buffer.concat([Buffer.from(head), bytes, Buffer.from(`\r\n--${boundary}--\r\n`)]);
  return { body, contentType: `multipart/form-data; boundary=${boundary}` };
}

describe('Prescription upload as the app sends it (real MongoDB)', () => {
  let db = false;
  let app;
  let patient;
  let token;

  beforeAll(async () => {
    try {
      await mongoose.connect(process.env.MONGODB_URI, { serverSelectionTimeoutMS: 3000, autoIndex: false });
      db = true;
    } catch (error) {
      console.warn(`Skipping prescription upload tests: MongoDB unavailable (${error.message})`);
      return;
    }
    app = require('../../app');
    patient = await Patient.create({ name: 'Riya Sharma', email: `rx.${RUN}@nabz.test`, password: PASSWORD, phone: `83${RUN.slice(-8)}` });
    token = (await request(app).post('/api/v1/patients/login').set(MOBILE).send({ email: patient.email, password: PASSWORD })).body.tokens.accessToken;
  }, 120000); // loading the app is slow on a busy machine

  afterAll(async () => {
    if (!db) return;
    if (patient) await Patient.deleteMany({ _id: patient._id });
    await mongoose.disconnect();
  });

  const send = (part) => {
    const { body, contentType } = expoMultipart('prescription', part);
    return request(app).post('/api/v1/pharmacy/prescriptions')
      .set({ ...MOBILE, Authorization: `Bearer ${token}`, 'Content-Type': contentType })
      .send(body);
  };

  it('accepts a camera JPEG and returns a key the order can use', async () => {
    if (!db) return;
    const res = await send({ name: 'prescription-1.jpg', type: 'image/jpeg', bytes: JPEG });
    expect(res.status).toBe(201);
    expect(res.body.success).toBe(true);
    expect(typeof res.body.key).toBe('string');
    expect(res.body.key.length).toBeGreaterThan(0);
  });

  it('accepts a PDF', async () => {
    if (!db) return;
    const res = await send({ name: 'prescription-2.pdf', type: 'application/pdf', bytes: PDF });
    expect(res.status).toBe(201);
    expect(res.body.success).toBe(true);
  });

  it('still rejects a file whose bytes are not an image or PDF', async () => {
    if (!db) return;
    const res = await send({ name: 'prescription-3.jpg', type: 'image/jpeg', bytes: Buffer.from('MZ not really a photo') });
    expect(res.status).toBeGreaterThanOrEqual(400);
    expect(res.status).toBeLessThan(500);
  });
});
