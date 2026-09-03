// Who is allowed to use the bot.
//
// The unit of access is a CHAT, not a person. In a group everyone can read the
// bot's replies, so gating individuals there would be theatre — one authorised
// member turns the bot on for the whole room. So a code authorises the chat it
// is redeemed in: a private chat authorises that one person, a group authorises
// that group.
//
// Persisted as JSON rather than SQLite. Two or three people and a couple of
// groups is a file, not a database, and a native module would need compiling on
// every host this ever runs on. The shape below is a straight swap for a table
// if it ever outgrows that.

import { readFileSync, writeFileSync, mkdirSync, renameSync, existsSync } from "fs";
import { dirname, join } from "path";
import { randomBytes } from "crypto";

const FILE = process.env.BOT_DATA ?? join(process.cwd(), "bot-data", "access.json");

const EMPTY = { chats: {}, codes: {}, usage: {} };

function load() {
  try {
    return { ...EMPTY, ...JSON.parse(readFileSync(FILE, "utf-8")) };
  } catch {
    return structuredClone(EMPTY);
  }
}

// Written to a temporary file and renamed, so a crash mid-write cannot leave a
// half-written allowlist that locks everyone out on restart.
function save(db) {
  mkdirSync(dirname(FILE), { recursive: true });
  const tmp = `${FILE}.tmp`;
  writeFileSync(tmp, JSON.stringify(db, null, 2));
  renameSync(tmp, FILE);
}

let db = load();

export const isAdmin = (userId) => String(userId) === String(process.env.TELEGRAM_ADMIN_ID);

export function isAllowed(chatId) {
  return isAdmin(chatId) || Boolean(db.chats[String(chatId)]);
}

// Unambiguous by construction: no vowels, so nothing spells a word, and no 0/O
// or 1/I, which are the characters people mistype when reading a code aloud in
// a voice chat.
const ALPHABET = "23456789BCDFGHJKLMNPQRSTVWXYZ";

function codeWord(n = 4) {
  const bytes = randomBytes(n);
  return [...bytes].map((b) => ALPHABET[b % ALPHABET.length]).join("");
}

export function mintCode({ note = "", uses = 1 } = {}) {
  const code = `${codeWord()}-${codeWord()}`;
  db.codes[code] = { created: Date.now(), uses, note };
  save(db);
  return code;
}

// Returns why it failed rather than a bare false, because "that code is used
// up" and "that code was never real" should not read the same to someone who
// was handed a code that a friend already redeemed.
export function redeem(code, chat) {
  const key = String(code).trim().toUpperCase();
  const entry = db.codes[key];
  if (!entry) return { ok: false, reason: "unknown" };
  if (entry.uses <= 0) return { ok: false, reason: "spent" };

  const id = String(chat.id);
  if (db.chats[id]) return { ok: false, reason: "already" };

  entry.uses -= 1;
  db.chats[id] = {
    title: chat.title ?? chat.username ?? chat.first_name ?? id,
    type: chat.type,
    added: Date.now(),
    viaCode: key,
  };
  save(db);
  return { ok: true };
}

export function revoke(chatId) {
  const id = String(chatId);
  if (!db.chats[id]) return false;
  delete db.chats[id];
  save(db);
  return true;
}

export const listChats = () =>
  Object.entries(db.chats).map(([id, v]) => ({ id, ...v, scans: db.usage[id]?.count ?? 0 }));

export const listCodes = () =>
  Object.entries(db.codes)
    .filter(([, v]) => v.uses > 0)
    .map(([code, v]) => ({ code, ...v }));

// A daily cap per chat. Everyone shares one Helius quota, and the first symptom
// of exhausting it is scans failing rather than any warning, so the ceiling is
// here rather than discovered later.
const DAY = 86400000;

export function spendScan(chatId, limit) {
  const id = String(chatId);
  const now = Date.now();
  const u = db.usage[id] ?? { count: 0, since: now, total: 0 };
  if (now - u.since > DAY) {
    u.count = 0;
    u.since = now;
  }
  if (!isAdmin(chatId) && u.count >= limit) {
    return { ok: false, resetIn: DAY - (now - u.since) };
  }
  u.count += 1;
  u.total = (u.total ?? 0) + 1;
  db.usage[id] = u;
  save(db);
  return { ok: true, used: u.count, limit };
}

export function reload() {
  db = load();
}
