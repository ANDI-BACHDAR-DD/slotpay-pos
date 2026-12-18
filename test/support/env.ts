process.env.DATABASE_URL = (process.env.TEST_DATABASE_URL ?? "postgres://postgres:postgres@localhost:5432/slotpay_test").replace(/\/\/[^@]*@/, "//slotpay_app:test@");
process.env.NEXT_PUBLIC_SUPABASE_URL = "http://localhost:54321";
process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = "test";
process.env.APP_URL = "https://slotpay.test";
// Fake sandbox keys. Tests never call Midtrans: fetch is replaced where a Snap token is needed.
process.env.MIDTRANS_SERVER_KEY = "SB-Mid-server-test-key";
process.env.NEXT_PUBLIC_MIDTRANS_CLIENT_KEY = "SB-Mid-client-test-key";
process.env.MIDTRANS_IS_PRODUCTION = "false";
process.env.CRON_SECRET = "cron-test-secret";
delete process.env.VERCEL;
