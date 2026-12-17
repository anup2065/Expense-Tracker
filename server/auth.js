import crypto from "node:crypto";
import { db, getMeta, setMeta } from "./db.js";

const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000; // 30 days

function hashWithSalt(clientPinHash, salt) {
  return crypto.scryptSync(clientPinHash, salt, 64).toString("hex");
}

export function hasPinConfigured() {
  return Boolean(getMeta("pin_hash") && getMeta("pin_salt"));
}

export function setPinHash(clientPinHash) {
  const salt = crypto.randomBytes(16).toString("hex");
  const serverHash = hashWithSalt(clientPinHash, salt);
  setMeta("pin_salt", salt);
  setMeta("pin_hash", serverHash);
}

export function verifyPinHash(clientPinHash) {
  const salt = getMeta("pin_salt");
  const storedHex = getMeta("pin_hash");
  if (!salt || !storedHex) return false;

  const candidate = Buffer.from(hashWithSalt(clientPinHash, salt), "hex");
  const stored = Buffer.from(storedHex, "hex");
  if (candidate.length !== stored.length) return false;
  return crypto.timingSafeEqual(candidate, stored);
}

export function createSession() {
  const now = Date.now();
  db.prepare("DELETE FROM sessions WHERE expires_at <= ?").run(now);

  const token = crypto.randomBytes(32).toString("hex");
  db.prepare("INSERT INTO sessions (token, created_at, expires_at) VALUES (?, ?, ?)")
    .run(token, now, now + SESSION_TTL_MS);
  return token;
}

export function isValidToken(token) {
  if (!token) return false;
  const row = db.prepare("SELECT expires_at FROM sessions WHERE token = ?").get(token);
  if (!row) return false;
  if (row.expires_at <= Date.now()) {
    db.prepare("DELETE FROM sessions WHERE token = ?").run(token);
    return false;
  }
  return true;
}

export function extractBearerToken(req) {
  const auth = req.headers.authorization || "";
  return auth.startsWith("Bearer ") ? auth.slice(7).trim() : null;
}

export function requireAuth(req, res, next) {
  const token = extractBearerToken(req);
  if (!isValidToken(token)) {
    return res.status(401).json({ error: "Unauthorized. Please unlock with your PIN." });
  }
  next();
}