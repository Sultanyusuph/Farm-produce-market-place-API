// Loaded first by every test file, before any app module reads config.
process.env.NODE_ENV = 'test';
process.env.JWT_SECRET = 'test-secret';
process.env.PAYSTACK_SECRET_KEY = 'sk_test_dummy_key_for_tests';
process.env.PAYSTACK_CALLBACK_URL = '';
