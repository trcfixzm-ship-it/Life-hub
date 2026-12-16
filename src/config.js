require('dotenv').config();

const config = {
  port: Number(process.env.PORT) || 3000,
  jwtSecret: process.env.JWT_SECRET,
  jwtExpiresIn: process.env.JWT_EXPIRES_IN || '7d',
  dbPath: process.env.DB_PATH || './data/life.db',
  trustProxy: process.env.TRUST_PROXY,
  corsOrigins: (process.env.CORS_ORIGINS || '').split(',').map((s) => s.trim()).filter(Boolean),
  anthropicKey: process.env.ANTHROPIC_API_KEY,
  anthropicModel: process.env.ANTHROPIC_MODEL || 'claude-sonnet-5-5',
};

if (!config.jwtSecret || config.jwtSecret.length < 32) {
  if (process.env.NODE_ENV === 'test') {
    config.jwtSecret = 'test-secret-test-secret-test-secret-123';
  } else {
    console.error('JWT_SECRET is missing or too short (min 32 chars). Set it in .env');
    process.exit(1);
  }
}

module.exports = config;
