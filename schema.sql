-- Job Fighter BD — Supabase / Neon (Postgres) schema
-- Supabase Dashboard > SQL Editor-এ এই পুরো ফাইলটা পেস্ট করে Run করো।
-- সার্ভার (server.js) নিজেও এই টেবিল বানিয়ে নেয়, তাই না চালালেও চলবে;
-- তবু নিরাপত্তার জন্য চালিয়ে নেওয়া ভালো।

CREATE TABLE IF NOT EXISTS jf_state (
  id   int PRIMARY KEY,
  data jsonb NOT NULL
);

-- Row Level Security চালু: ব্রাউজার/anon key দিয়ে কেউ সরাসরি ডাটা পড়তে পারবে না।
-- শুধু সার্ভারের DATABASE_URL (postgres role) দিয়ে অ্যাপ ডাটা পড়ে/লেখে।
ALTER TABLE jf_state ENABLE ROW LEVEL SECURITY;
-- কোনো policy দেওয়া হয়নি = anon/authenticated কারোই সরাসরি অ্যাক্সেস নেই।

-- ডাটার গঠন (data jsonb-এর ভেতরে):
-- {
--   "admin":    { "phone": "01760655353", "passHash": "salt:scrypt-hash" },
--   "students": [{ "id", "name", "phone", "pinHash", "photo", "status": pending|active|rejected, "expiry", "created" }],
--   "payments": [{ "id", "studentId", "method": bKash|Nagad, "sender", "trxid", "amount": 100,
--                  "status": pending|approved|rejected, "created", "reviewedAt" }],
--   "examSets": [{ "id", "title", "subject", "durationMin", "negative",
--                  "status": draft|live, "startAt", "endAt",
--                  "questions": [{ "q", "o": [4টি অপশন], "a": 0-3, "e": "ব্যাখ্যা" }] }],
--   "results":  [{ "id", "studentId", "title", "subject", "score", "total", "correct", "wrong", "created" }]
-- }
-- পাসওয়ার্ড/PIN কখনো plain text-এ সেভ হয় না, শুধু scrypt hash থাকে।
