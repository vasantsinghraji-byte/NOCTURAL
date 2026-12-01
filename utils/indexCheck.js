/**
 * Database indexes are built by Mongoose itself when the API starts (autoIndex):
 * each model creates the indexes its schema declares, so a fresh environment
 * doesn't depend on someone running `npm run db:indexes`. But a build that fails
 * (say duplicate rows block a unique index, so duplicates keep being saved) is
 * silent: Mongoose keeps the error to itself. This waits for every model's build
 * and alerts on each one that failed. It never stops the server.
 */
const mongoose = require('mongoose');
const logger = require('./logger');
const monitoring = require('./monitoring');

async function checkModelIndexes(instance = mongoose) {
  const models = Object.values(instance.models);
  const failed = [];
  await Promise.all(models.map(async (Model) => {
    try {
      await Model.init();
    } catch (err) {
      failed.push({ model: Model.modelName, error: err.message });
      try {
        monitoring.trackError('index_build_failed', err, { model: Model.modelName, collection: Model.collection.collectionName });
      } catch {
        logger.error('Database index could not be built', { model: Model.modelName, error: err.message });
      }
    }
  }));
  if (failed.length) logger.error('Database indexes missing; run `npm run db:indexes` after fixing the data', { failed });
  else logger.info('Database indexes ready', { models: models.length });
  return failed;
}

module.exports = { checkModelIndexes };
