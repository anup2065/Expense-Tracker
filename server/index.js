import path from "node:path";
import { fileURLToPath } from "node:url";
import express from "express";
import {
  applySyncOperations,
  getFullState
} from "./db.js";
import {
  createSession,
  extractBearerToken,
  hasPinConfigured,
  isValidToken,
  requireAuth,
  setPinHash,
  verifyPinHash
} from "./auth.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC_DIR = path.join(__dirname, "..", "public");
const PORT = Number(process.env.PORT) || 3000;

const app = express();
app.use(express.json({ limit: "2mb" }));

// Auth endpoints
app.get("/api/auth/status", (req, res) => {
  const token = extractBearerToken(req);
  res.json({
    hasPin: hasPinConfigured(),
    authenticated: isValidToken(token)
  });
});

app.post("/api/auth/setup", (req, res) => {
  if (hasPinConfigured()) {
    return res.status(409).json({ error: "PIN is already configured." });
  }
  const { pinHash } = req.body || {};
  if (typeof pinHash !== "string" || !/^[a-f0-9]{64}$/i.test(pinHash)) {
    return res.status(400).json({ error: "Invalid PIN hash payload." });
  }

  setPinHash(pinHash);
  const token = createSession();
  res.json({ token, state: getFullState() });
});

app.post("/api/auth/login", (req, res) => {
  if (!hasPinConfigured()) {
    return res.status(400).json({ error: "PIN not configured yet." });
  }
  const { pinHash } = req.body || {};
  if (typeof pinHash !== "string" || !verifyPinHash(pinHash)) {
    return res.status(401).json({ error: "Invalid PIN." });
  }

  const token = createSession();
  res.json({ token, state: getFullState() });
});

app.post("/api/auth/change-pin", requireAuth, (req, res) => {
  const { currentPinHash, newPinHash } = req.body || {};
  if (!verifyPinHash(String(currentPinHash || ""))) {
    return res.status(401).json({ error: "Current PIN is incorrect." });
  }
  if (typeof newPinHash !== "string" || !/^[a-f0-9]{64}$/i.test(newPinHash)) {
    return res.status(400).json({ error: "Invalid new PIN format." });
  }

  setPinHash(newPinHash);
  const token = createSession();
  res.json({ token, ok: true });
});

// Data & Sync endpoints
app.get("/api/state", requireAuth, (_req, res) => {
  res.json(getFullState());
});

app.post("/api/sync/batch", requireAuth, (req, res) => {
  const operations = Array.isArray(req.body?.operations) ? req.body.operations : [];
  const state = applySyncOperations(operations);
  res.json(state);
});

// Static PWA files
app.use(express.static(PUBLIC_DIR));

app.get("/{*splat}", (_req, res) => {
  res.sendFile(path.join(PUBLIC_DIR, "index.html"));
});

app.listen(PORT, "0.0.0.0", () => {
  console.log(`Expense Tracker v2 running on http://localhost:${PORT}`);
});