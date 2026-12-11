const mongoose = require('mongoose');
const { configureMongoDns } = require('./mongoDns');
const { mongooseOptions } = require('./mongoConfig');
const { resolveMongoUri } = require('./mongoUri');

const mongoDebug = () => {};

const connectMongo = async mongoUri => {
  const uri = resolveMongoUri(mongoUri);
  await configureMongoDns(uri);
  await mongoose.connect(uri, mongooseOptions);
  await mongoose.connection.asPromise();
  return mongoose.connection;
};

module.exports = { connectMongo };
