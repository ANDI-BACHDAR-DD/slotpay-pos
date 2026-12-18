process.env.DATABASE_URL = (process.env.TEST_DATABASE_URL ?? "postgres://postgres:postgres@localhost:5432/slotpay_test").replace(/\/\/[^@]*@/, "//slotpay_app:test@");
process.env.NEXT_PUBLIC_SUPABASE_URL = "http://localhost:54321";
process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = "test";
process.env.APP_URL = "https://slotpay.test";
delete process.env.VERCEL;
