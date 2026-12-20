// Loaded before every test file (node --require). Deterministic, offline defaults.
process.env.EMBEDDING_STUB = "true";
process.env.JWT_SECRET ||= "test-secret-test-secret-test-secret-123";
process.env.INTERNAL_API_KEY ||= "internal-key-internal-key-1234";
process.env.NODE_ENV = "test";
delete process.env.REDIS_URL;
