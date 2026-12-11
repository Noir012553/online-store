const resolveMongoUri = (mongoUri, env = process.env) => {
  if (env.DEPLOYMENT_CANDIDATE_READ_ONLY === 'true') {
    const readOnlyUri = env.MONGO_READ_ONLY_URI;
    if (!readOnlyUri) {
      throw new Error('MONGO_READ_ONLY_URI is required in candidate mode.');
    }
    if (mongoUri && mongoUri !== readOnlyUri) {
      throw new Error('Candidate mode only allows MONGO_READ_ONLY_URI.');
    }
    return readOnlyUri;
  }

  const uri = mongoUri || env.MONGO_URI;
  if (!uri) {
    throw new Error('MONGO_URI environment variable is not set');
  }
  return uri;
};

module.exports = { resolveMongoUri };
