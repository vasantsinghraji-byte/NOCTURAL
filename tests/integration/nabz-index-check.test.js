/**
 * Indexes the API builds at start-up (real MongoDB, own Mongoose instance):
 *   - a model whose indexes build is reported ready
 *   - a unique index blocked by duplicate rows is alerted, not silently skipped
 */
const mongoose = require('mongoose');
const monitoring = require('../../utils/monitoring');
const { checkModelIndexes } = require('../../utils/indexCheck');

const RUN = `${Date.now()}_${process.pid}`;

describe('Start-up index check (real MongoDB)', () => {
  let m;
  const collections = [`idxok_${RUN}`, `idxdup_${RUN}`];

  beforeAll(async () => {
    m = new mongoose.Mongoose();
    try {
      await m.connect(process.env.MONGODB_URI, { serverSelectionTimeoutMS: 3000 }); // autoIndex on, as in the API
    } catch (error) {
      console.warn(`Skipping index check tests: MongoDB unavailable (${error.message})`);
      m = null;
    }
  });

  afterAll(async () => {
    if (!m) return;
    for (const c of collections) await m.connection.db.dropCollection(c).catch(() => undefined);
    await m.disconnect();
  });

  it('alerts on a unique index that duplicate rows block, and passes the rest', async () => {
    if (!m) return;
    // Duplicates already in the collection before the unique index is asked for.
    await m.connection.db.collection(collections[1]).insertMany([{ code: 'SAME' }, { code: 'SAME' }]);
    const tracked = jest.spyOn(monitoring, 'trackError').mockImplementation(() => undefined);

    m.model('IdxOk', new m.Schema({ name: { type: String, index: true } }), collections[0]);
    m.model('IdxDup', new m.Schema({ code: { type: String, unique: true } }), collections[1]);
    const failed = await checkModelIndexes(m);

    expect(failed).toEqual([expect.objectContaining({ model: 'IdxDup' })]);
    expect(tracked).toHaveBeenCalledWith('index_build_failed', expect.any(Error), expect.objectContaining({ model: 'IdxDup', collection: collections[1] }));
    const okIndexes = await m.connection.db.collection(collections[0]).indexes();
    expect(okIndexes.map((i) => Object.keys(i.key)[0])).toContain('name');
    tracked.mockRestore();
  });
});
