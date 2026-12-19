// SQLite schema. Money = integer minor units. Business dates = 'YYYY-MM-DD' (club-local).
// System timestamps (created_at, ...) = UTC ISO strings.
export const SCHEMA = `
CREATE TABLE IF NOT EXISTS clubs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  slug TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  phone TEXT,
  address TEXT,
  brand_color TEXT NOT NULL DEFAULT '#0f9d8a',
  country_code TEXT NOT NULL DEFAULT '91',
  currency TEXT NOT NULL DEFAULT 'INR',
  timezone TEXT NOT NULL DEFAULT 'Asia/Kolkata',
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS staff (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  club_id INTEGER NOT NULL REFERENCES clubs(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  email TEXT NOT NULL,
  password_hash TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT 'staff' CHECK (role IN ('owner','manager','staff')),
  active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  UNIQUE (club_id, email)
);

-- Databases made before 2026-12-12 may still have the columns dob, emergency_contact and goal on this table. The app no
-- longer asks for, shows or saves them; they are left alone, so whatever was typed in earlier stays untouched.
CREATE TABLE IF NOT EXISTS members (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  club_id INTEGER NOT NULL REFERENCES clubs(id) ON DELETE CASCADE,
  member_no TEXT NOT NULL,
  name TEXT NOT NULL,
  phone TEXT,
  whatsapp TEXT,
  email TEXT,
  gender TEXT,
  address TEXT,
  notes TEXT,
  photo_v INTEGER NOT NULL DEFAULT 0,
  reminders_off INTEGER NOT NULL DEFAULT 0,
  joined_on TEXT NOT NULL,
  created_at TEXT NOT NULL,
  UNIQUE (club_id, member_no)
);

CREATE TABLE IF NOT EXISTS member_photos (
  member_id INTEGER PRIMARY KEY REFERENCES members(id) ON DELETE CASCADE,
  mime TEXT NOT NULL,
  data TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS plans (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  club_id INTEGER NOT NULL REFERENCES clubs(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  description TEXT,
  price INTEGER NOT NULL,
  duration_days INTEGER NOT NULL,
  active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS memberships (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  club_id INTEGER NOT NULL REFERENCES clubs(id) ON DELETE CASCADE,
  member_id INTEGER NOT NULL REFERENCES members(id) ON DELETE CASCADE,
  plan_id INTEGER REFERENCES plans(id) ON DELETE SET NULL,
  plan_name TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','paused','cancelled')),
  start_date TEXT NOT NULL,
  end_date TEXT NOT NULL,
  price INTEGER NOT NULL DEFAULT 0,
  paused_on TEXT,
  note TEXT,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS payments (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  club_id INTEGER NOT NULL REFERENCES clubs(id) ON DELETE CASCADE,
  member_id INTEGER NOT NULL REFERENCES members(id) ON DELETE CASCADE,
  membership_id INTEGER REFERENCES memberships(id) ON DELETE SET NULL,
  amount INTEGER NOT NULL,
  kind TEXT NOT NULL DEFAULT 'new' CHECK (kind IN ('new','renewal','other')),
  method TEXT NOT NULL DEFAULT 'cash' CHECK (method IN ('cash','upi','card','bank')),
  status TEXT NOT NULL DEFAULT 'paid' CHECK (status IN ('paid','refunded')),
  paid_on TEXT NOT NULL,
  note TEXT,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS leads (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  club_id INTEGER NOT NULL REFERENCES clubs(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  phone TEXT,
  email TEXT,
  source TEXT NOT NULL DEFAULT 'walk-in',
  interest TEXT,
  status TEXT NOT NULL DEFAULT 'new' CHECK (status IN ('new','contacted','trial','joined','lost')),
  notes TEXT,
  member_id INTEGER REFERENCES members(id) ON DELETE SET NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS followups (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  club_id INTEGER NOT NULL REFERENCES clubs(id) ON DELETE CASCADE,
  member_id INTEGER REFERENCES members(id) ON DELETE CASCADE,
  lead_id INTEGER REFERENCES leads(id) ON DELETE CASCADE,
  reason TEXT NOT NULL DEFAULT 'other',
  note TEXT,
  due_on TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open','done')),
  outcome TEXT,
  created_at TEXT NOT NULL,
  done_at TEXT
);

CREATE TABLE IF NOT EXISTS contact_log (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  club_id INTEGER NOT NULL REFERENCES clubs(id) ON DELETE CASCADE,
  member_id INTEGER REFERENCES members(id) ON DELETE CASCADE,
  lead_id INTEGER REFERENCES leads(id) ON DELETE CASCADE,
  channel TEXT NOT NULL CHECK (channel IN ('whatsapp','call','note')),
  note TEXT,
  staff_id INTEGER REFERENCES staff(id) ON DELETE SET NULL,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS templates (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  club_id INTEGER NOT NULL REFERENCES clubs(id) ON DELETE CASCADE,
  key TEXT NOT NULL,
  label TEXT NOT NULL,
  body TEXT NOT NULL,
  UNIQUE (club_id, key)
);

-- Automatic "plan ends soon" texts: one settings row per club, and one log row per plan end date,
-- which is what stops the same text from being sent twice.
CREATE TABLE IF NOT EXISTS reminder_settings (
  club_id INTEGER PRIMARY KEY REFERENCES clubs(id) ON DELETE CASCADE,
  enabled INTEGER NOT NULL DEFAULT 0,
  days_before INTEGER NOT NULL DEFAULT 7,
  body TEXT,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS reminder_log (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  club_id INTEGER NOT NULL REFERENCES clubs(id) ON DELETE CASCADE,
  member_id INTEGER NOT NULL REFERENCES members(id) ON DELETE CASCADE,
  membership_id INTEGER NOT NULL REFERENCES memberships(id) ON DELETE CASCADE,
  end_date TEXT NOT NULL,
  to_phone TEXT NOT NULL,
  body TEXT NOT NULL,
  provider TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('pending','sent','retry','failed')),
  attempts INTEGER NOT NULL DEFAULT 1,
  error TEXT,
  provider_ref TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  UNIQUE (membership_id, end_date)
);

-- Groups of members (a morning batch, a challenge) with an optional WhatsApp group invite link. WhatsApp does not let
-- an app add people to a group, so people join with the invite link. invited_at = when the link counts as SENT: the
-- website sent it itself through the messaging account (invite_via 'auto'), or the staff opened WhatsApp for it and the
-- app noted that (invite_via 'manual', or empty on rows from before this column existed). joined_at is ticked by the
-- staff, because the app cannot see inside WhatsApp. invite_state is 'sending' while the website is sending the link
-- (invite_try_at says since when) and 'failed' after a try that did not go through (invite_error says why).
CREATE TABLE IF NOT EXISTS member_groups (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  club_id INTEGER NOT NULL REFERENCES clubs(id) ON DELETE CASCADE,
  name TEXT NOT NULL COLLATE NOCASE,
  description TEXT,
  wa_link TEXT,
  invite_message TEXT,
  created_at TEXT NOT NULL,
  UNIQUE (club_id, name)
);

CREATE TABLE IF NOT EXISTS member_group_members (
  group_id INTEGER NOT NULL REFERENCES member_groups(id) ON DELETE CASCADE,
  member_id INTEGER NOT NULL REFERENCES members(id) ON DELETE CASCADE,
  added_at TEXT NOT NULL,
  invited_at TEXT,
  joined_at TEXT,
  invite_via TEXT,
  invite_state TEXT,
  invite_error TEXT,
  invite_try_at TEXT,
  PRIMARY KEY (group_id, member_id)
);

-- Automatic emails (Settings, "Automatic emails"). One settings row per club: who gets an email (to_admin = the gym's own
-- address in admin_email, to_member = the member's address) and for which events (a member joins, a plan is renewed or
-- started, a plan is cancelled). The mail account itself (SMTP_HOST, SMTP_USER, SMTP_PASS ...) is NOT kept here: it comes
-- from environment variables, because it holds a password.
CREATE TABLE IF NOT EXISTS email_settings (
  club_id INTEGER PRIMARY KEY REFERENCES clubs(id) ON DELETE CASCADE,
  admin_email TEXT,
  to_admin INTEGER NOT NULL DEFAULT 0,
  to_member INTEGER NOT NULL DEFAULT 0,
  on_join INTEGER NOT NULL DEFAULT 1,
  on_renew INTEGER NOT NULL DEFAULT 1,
  on_cancel INTEGER NOT NULL DEFAULT 1,
  updated_at TEXT NOT NULL
);

-- Every automatic email, from the moment it is queued (the same save that triggers it writes the row, so it is never lost,
-- even when the host stops the program right after answering). status: queued -> sending -> sent, or retry (the mail
-- server was busy, wrong or unreachable; tried again later) and finally failed. dedupe makes sure one event is queued only
-- once per person, e.g. "renewed:12:member". The rows of a member who is removed are deleted with them (deleteMember).
-- member_id is empty for the test email.
CREATE TABLE IF NOT EXISTS email_log (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  club_id INTEGER NOT NULL REFERENCES clubs(id) ON DELETE CASCADE,
  member_id INTEGER REFERENCES members(id) ON DELETE CASCADE,
  kind TEXT NOT NULL CHECK (kind IN ('joined','renewed','cancelled','test')),
  audience TEXT NOT NULL CHECK (audience IN ('admin','member')),
  to_email TEXT NOT NULL,
  subject TEXT NOT NULL,
  body TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'queued' CHECK (status IN ('queued','sending','sent','retry','failed')),
  attempts INTEGER NOT NULL DEFAULT 0,
  error TEXT,
  provider TEXT,
  provider_ref TEXT,
  dedupe TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_email_dedupe ON email_log(club_id, dedupe) WHERE dedupe IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_email_club ON email_log(club_id, id);
CREATE INDEX IF NOT EXISTS idx_email_status ON email_log(status, updated_at);

CREATE INDEX IF NOT EXISTS idx_members_club ON members(club_id);
CREATE INDEX IF NOT EXISTS idx_mgm_member ON member_group_members(member_id);
CREATE INDEX IF NOT EXISTS idx_ms_member ON memberships(member_id, end_date);
CREATE INDEX IF NOT EXISTS idx_ms_club_end ON memberships(club_id, end_date);
CREATE INDEX IF NOT EXISTS idx_pay_club_date ON payments(club_id, paid_on);
CREATE INDEX IF NOT EXISTS idx_pay_member ON payments(member_id);
CREATE INDEX IF NOT EXISTS idx_fu_club ON followups(club_id, status, due_on);
CREATE INDEX IF NOT EXISTS idx_contact_member ON contact_log(member_id, created_at);
CREATE INDEX IF NOT EXISTS idx_leads_club ON leads(club_id, status);
CREATE INDEX IF NOT EXISTS idx_rlog_club ON reminder_log(club_id, created_at);

-- Wrong passwords typed at the sign-in page, kept for an hour or so so that guessing can be slowed down (login-limit.ts).
-- at = Unix time in seconds. ip is empty when the host doesn't say where the visit came from.
CREATE TABLE IF NOT EXISTS login_failures (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  email TEXT NOT NULL,
  ip TEXT,
  at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_lf_email ON login_failures(email, at);
CREATE INDEX IF NOT EXISTS idx_lf_ip ON login_failures(ip, at);
CREATE INDEX IF NOT EXISTS idx_lf_at ON login_failures(at);

-- The fingerprint machine (see the machine-bridge folder). A small program on a computer in the gym copies each check-in from
-- the machine into checkins, and notes in machines that the machine was reached. The program creates these two tables itself
-- if it runs first (machine-bridge/lib/db.mjs holds the very same statements); the website only reads them.
-- device_user_id = the User ID on the machine without leading zeros ("0007" is "7"). It belongs to the member whose number ends
-- in the same digits (AE-0007), see backend/src/checkins.ts.
-- checked_at = the machine's own clock, 'YYYY-MM-DD HH:MM:SS', read as club time. checked_on = its date part.
-- direction = the machine's code for in/out (0 = in, 1 = out). method = how the person was recognised (1 = fingerprint,
-- 0 = password, 2 = card, 15 = face). Fingerprint data itself is never stored here.
CREATE TABLE IF NOT EXISTS checkins (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  club_id INTEGER NOT NULL REFERENCES clubs(id) ON DELETE CASCADE,
  device_user_id TEXT NOT NULL,
  machine_name TEXT,
  checked_at TEXT NOT NULL,
  checked_on TEXT NOT NULL,
  direction INTEGER,
  method INTEGER,
  created_at TEXT NOT NULL,
  UNIQUE (club_id, device_user_id, checked_at)
);
CREATE INDEX IF NOT EXISTS idx_checkins_day ON checkins(club_id, checked_on);

CREATE TABLE IF NOT EXISTS machines (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  club_id INTEGER NOT NULL REFERENCES clubs(id) ON DELETE CASCADE,
  serial TEXT NOT NULL,
  name TEXT,
  firmware TEXT,
  last_seen_at TEXT,
  last_synced_at TEXT,
  last_error TEXT,
  last_error_at TEXT,
  punches_on_machine INTEGER,
  users_on_machine INTEGER,
  clock_diff_seconds INTEGER,
  UNIQUE (club_id, serial)
);

-- Stopping members whose plan has expired at the fingerprint machine (backend/src/machine-access.ts, machine-bridge/lib/access.mjs).
-- Also created by the machine program if it runs first (machine-bridge/lib/db.mjs holds the very same statements).
-- machine_settings: one row per club. stop_expired is the website's switch (Settings, "Fingerprint machine"); the website writes
-- only that column and updated_at. The program writes the other columns: when it last looked at the rules (access_checked_at), what
-- went wrong (access_error, access_error_at), how many people it has switched off on the machine right now (stopped_now), and
-- the result of the one-person test (5-try-one-person.bat): verified_serial = the serial number of the machine that really refused
-- a switched-off person (the program switches nobody off before that), verified_at = when.
CREATE TABLE IF NOT EXISTS machine_settings (
  club_id INTEGER PRIMARY KEY REFERENCES clubs(id) ON DELETE CASCADE,
  stop_expired INTEGER NOT NULL DEFAULT 0,
  updated_at TEXT NOT NULL,
  access_checked_at TEXT,
  access_error TEXT,
  access_error_at TEXT,
  stopped_now INTEGER,
  verified_at TEXT,
  verified_serial TEXT
);

-- machine_allowed: staff let this member in although their plan has expired. until_date = the last day, 'YYYY-MM-DD', counted in
-- (it ends when that day is over; 9999-12-31 = until they renew). plan_end = the end date of the expired plan this was given for:
-- it counts only while that is still the member's current plan end, so renewing or editing the plan cancels it by itself.
-- The row is removed by "Stop allowing", or when the member is removed.
CREATE TABLE IF NOT EXISTS machine_allowed (
  member_id INTEGER PRIMARY KEY REFERENCES members(id) ON DELETE CASCADE,
  club_id INTEGER NOT NULL REFERENCES clubs(id) ON DELETE CASCADE,
  plan_end TEXT NOT NULL,
  until_date TEXT NOT NULL,
  allowed_by TEXT,
  created_at TEXT NOT NULL
);

-- machine_stopped: the machine IDs (device_user_id, as in checkins) that the program switched off itself. Only these are ever
-- switched on again by the program; a person somebody switched off by hand at the machine stays as they are.
CREATE TABLE IF NOT EXISTS machine_stopped (
  club_id INTEGER NOT NULL REFERENCES clubs(id) ON DELETE CASCADE,
  device_user_id TEXT NOT NULL,
  stopped_at TEXT NOT NULL,
  PRIMARY KEY (club_id, device_user_id)
);
`;
