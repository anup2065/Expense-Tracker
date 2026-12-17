import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { fileURLToPath } from "node:url";

let sqlite;
try {
  sqlite = await import("node:sqlite");
} catch {
  console.error("ERROR: Built-in node:sqlite requires Node.js v22.13+ (Node 24/26 LTS recommended).");
  process.exit(1);
}

const Database = sqlite.Database || sqlite.DatabaseSync;
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DATA_DIR = process.env.DATA_DIR || path.join(__dirname, "..", "data");
fs.mkdirSync(DATA_DIR, { recursive: true });

const DB_PATH = path.join(DATA_DIR, "expenses.db");
export const db = new Database(DB_PATH);

db.exec(`
  PRAGMA journal_mode = WAL;
  PRAGMA foreign_keys = ON;

  CREATE TABLE IF NOT EXISTS app_meta (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS sessions (
    token TEXT PRIMARY KEY,
    created_at INTEGER NOT NULL,
    expires_at INTEGER NOT NULL
  );

  CREATE TABLE IF NOT EXISTS cycles (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    status TEXT NOT NULL CHECK(status IN ('active', 'archived')),
    target_end_date TEXT,
    reserve_amount REAL NOT NULL DEFAULT 0,
    created_at INTEGER NOT NULL,
    archived_at INTEGER
  );

  CREATE TABLE IF NOT EXISTS entries (
    id TEXT PRIMARY KEY,
    cycle_id TEXT NOT NULL,
    date TEXT NOT NULL,
    type TEXT NOT NULL CHECK(type IN ('balance', 'topup')),
    amount REAL NOT NULL,
    note TEXT NOT NULL DEFAULT '',
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL,
    FOREIGN KEY (cycle_id) REFERENCES cycles(id) ON DELETE CASCADE
  );

  CREATE INDEX IF NOT EXISTS idx_entries_cycle_date ON entries(cycle_id, date, created_at);
`);

export function getMeta(key) {
  const row = db.prepare("SELECT value FROM app_meta WHERE key = ?").get(key);
  return row ? row.value : null;
}

export function setMeta(key, value) {
  db.prepare(`
    INSERT INTO app_meta (key, value) VALUES (?, ?)
    ON CONFLICT(key) DO UPDATE SET value = excluded.value
  `).run(key, String(value));
}

export function runTransaction(fn) {
  db.exec("BEGIN IMMEDIATE");
  try {
    const result = fn();
    db.exec("COMMIT");
    return result;
  } catch (err) {
    db.exec("ROLLBACK");
    throw err;
  }
}

export function ensureActiveCycle() {
  let active = db.prepare("SELECT * FROM cycles WHERE status = 'active' ORDER BY created_at DESC LIMIT 1").get();
  if (!active) {
    const now = Date.now();
    const id = crypto.randomUUID();
    const defaultName = new Date().toLocaleDateString("en-US", { month: "short", year: "numeric" });
    db.prepare(`
      INSERT INTO cycles (id, name, status, target_end_date, reserve_amount, created_at, archived_at)
      VALUES (?, ?, 'active', NULL, 0, ?, NULL)
    `).run(id, defaultName, now);
    active = db.prepare("SELECT * FROM cycles WHERE id = ?").get(id);
  }
  return active;
}

function mapCycle(row, entries) {
  return {
    id: row.id,
    name: row.name,
    status: row.status,
    targetEndDate: row.target_end_date || "",
    reserveAmount: Number(row.reserve_amount) || 0,
    createdAt: row.created_at,
    archivedAt: row.archived_at,
    entries: entries.map((e) => ({
      id: e.id,
      cycleId: e.cycle_id,
      date: e.date,
      type: e.type,
      amount: Number(e.amount),
      note: e.note || "",
      createdAt: e.created_at,
      updatedAt: e.updated_at
    }))
  };
}

export function getFullState() {
  const activeRow = ensureActiveCycle();
  const activeEntries = db
    .prepare("SELECT * FROM entries WHERE cycle_id = ? ORDER BY date ASC, created_at ASC")
    .all(activeRow.id);

  const archivedRows = db
    .prepare("SELECT * FROM cycles WHERE status = 'archived' ORDER BY archived_at DESC, created_at DESC")
    .all();

  const entriesByCycle = new Map();
  if (archivedRows.length) {
    const allArchivedEntries = db
      .prepare(`
        SELECT e.* FROM entries e
        JOIN cycles c ON c.id = e.cycle_id
        WHERE c.status = 'archived'
        ORDER BY e.date ASC, e.created_at ASC
      `)
      .all();

    for (const entry of allArchivedEntries) {
      if (!entriesByCycle.has(entry.cycle_id)) entriesByCycle.set(entry.cycle_id, []);
      entriesByCycle.get(entry.cycle_id).push(entry);
    }
  }

  return {
    version: 2,
    syncedAt: Date.now(),
    activeCycle: mapCycle(activeRow, activeEntries),
    archivedCycles: archivedRows.map((c) => mapCycle(c, entriesByCycle.get(c.id) || []))
  };
}

export function applySyncOperations(operations = []) {
  return runTransaction(() => {
    for (const op of operations) {
      if (!op || typeof op !== "object") continue;

      switch (op.kind) {
        case "upsert_entry": {
          const e = op.payload;
          if (!e?.id || !e?.cycleId || !e?.date || !["balance", "topup"].includes(e.type)) break;
          const amount = Math.max(0, Math.round((Number(e.amount) + Number.EPSILON) * 100) / 100);
          if (Number.isNaN(amount)) break;

          // Ensure target cycle exists
          const cycleExists = db.prepare("SELECT id FROM cycles WHERE id = ?").get(e.cycleId);
          const targetCycleId = cycleExists ? e.cycleId : ensureActiveCycle().id;

          // Enforce 1 'balance' entry per date per cycle (replace existing balance on same date if different ID)
          if (e.type === "balance") {
            db.prepare("DELETE FROM entries WHERE cycle_id = ? AND date = ? AND type = 'balance' AND id != ?")
              .run(targetCycleId, e.date, e.id);
          }

          db.prepare(`
            INSERT INTO entries (id, cycle_id, date, type, amount, note, created_at, updated_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?)
            ON CONFLICT(id) DO UPDATE SET
              date = excluded.date,
              type = excluded.type,
              amount = excluded.amount,
              note = excluded.note,
              updated_at = excluded.updated_at
          `).run(
            e.id,
            targetCycleId,
            e.date,
            e.type,
            amount,
            String(e.note || "").slice(0, 120),
            Number(e.createdAt) || Date.now(),
            Number(e.updatedAt) || Date.now()
          );
          break;
        }

        case "delete_entry": {
          if (op.payload?.id) {
            db.prepare("DELETE FROM entries WHERE id = ?").run(op.payload.id);
          }
          break;
        }

        case "update_cycle": {
          const c = op.payload;
          if (!c?.id) break;
          db.prepare(`
            UPDATE cycles
            SET name = ?, target_end_date = ?, reserve_amount = ?
            WHERE id = ?
          `).run(
            String(c.name || "Current Cycle").slice(0, 60),
            c.targetEndDate || null,
            Math.max(0, Number(c.reserveAmount) || 0),
            c.id
          );
          break;
        }

        case "reset_cycle": {
          const p = op.payload || {};
          const active = ensureActiveCycle();
          const now = Number(p.archivedAt) || Date.now();
          const count = db.prepare("SELECT COUNT(*) as cnt FROM entries WHERE cycle_id = ?").get(active.id).cnt;

          if (count > 0 && (!p.archivedCycleId || active.id === p.archivedCycleId)) {
            db.prepare("UPDATE cycles SET status = 'archived', archived_at = ? WHERE id = ?")
              .run(now, active.id);
          } else if (count === 0) {
            db.prepare("DELETE FROM cycles WHERE id = ?").run(active.id);
          }

          const newId = p.newCycleId || crypto.randomUUID();
          const newName = String(
            p.newCycleName || new Date().toLocaleDateString("en-US", { month: "short", year: "numeric" })
          ).slice(0, 60);

          db.prepare(`
            INSERT OR IGNORE INTO cycles (id, name, status, target_end_date, reserve_amount, created_at, archived_at)
            VALUES (?, ?, 'active', NULL, 0, ?, NULL)
          `).run(newId, newName, now + 1);
          break;
        }

        case "delete_archived_cycle": {
          if (op.payload?.id) {
            db.prepare("DELETE FROM cycles WHERE id = ? AND status = 'archived'").run(op.payload.id);
          }
          break;
        }

        case "restore_cycle": {
          const id = op.payload?.id;
          if (!id) break;
          const target = db.prepare("SELECT * FROM cycles WHERE id = ?").get(id);
          if (!target) break;

          const currentActive = db.prepare("SELECT * FROM cycles WHERE status = 'active'").get();
          if (currentActive && currentActive.id !== id) {
            const count = db.prepare("SELECT COUNT(*) as cnt FROM entries WHERE cycle_id = ?").get(currentActive.id).cnt;
            if (count > 0) {
              db.prepare("UPDATE cycles SET status = 'archived', archived_at = ? WHERE id = ?")
                .run(Date.now(), currentActive.id);
            } else {
              db.prepare("DELETE FROM cycles WHERE id = ?").run(currentActive.id);
            }
          }

          db.prepare("UPDATE cycles SET status = 'active', archived_at = NULL WHERE id = ?").run(id);
          break;
        }

        case "merge_cycle": {
          const p = op.payload || {};
          const sourceId = p.sourceCycleId;
          const targetId = p.targetCycleId;
          if (!sourceId || !targetId || sourceId === targetId) break;

          const sourceCycle = db.prepare("SELECT * FROM cycles WHERE id = ?").get(sourceId);
          const targetCycle = db.prepare("SELECT * FROM cycles WHERE id = ?").get(targetId);
          if (!sourceCycle || !targetCycle) break;

          // If both cycles have a 'balance' entry on the exact same date, keep the newer one
          const sourceBalances = db
            .prepare("SELECT id, date, updated_at FROM entries WHERE cycle_id = ? AND type = 'balance'")
            .all(sourceId);

          for (const sb of sourceBalances) {
            const tb = db
              .prepare("SELECT id, updated_at FROM entries WHERE cycle_id = ? AND date = ? AND type = 'balance'")
              .get(targetId, sb.date);
            if (tb) {
              if ((Number(sb.updated_at) || 0) > (Number(tb.updated_at) || 0)) {
                db.prepare("DELETE FROM entries WHERE id = ?").run(tb.id);
              } else {
                db.prepare("DELETE FROM entries WHERE id = ?").run(sb.id);
              }
            }
          }

          db.prepare("UPDATE entries SET cycle_id = ? WHERE cycle_id = ?").run(targetId, sourceId);

          const mergedName = String(p.mergedName || targetCycle.name || "Merged Cycle").slice(0, 60);
          const mergedEnd = targetCycle.target_end_date || sourceCycle.target_end_date || null;
          const mergedReserve = Number(targetCycle.reserve_amount) || Number(sourceCycle.reserve_amount) || 0;
          const earliestCreated = Math.min(
            Number(targetCycle.created_at) || Date.now(),
            Number(sourceCycle.created_at) || Date.now()
          );

          db.prepare(`
            UPDATE cycles
            SET name = ?, status = 'active', target_end_date = ?, reserve_amount = ?, created_at = ?, archived_at = NULL
            WHERE id = ?
          `).run(mergedName, mergedEnd, mergedReserve, earliestCreated, targetId);

          db.prepare("DELETE FROM cycles WHERE id = ?").run(sourceId);
          break;
        }

        case "replace_all_data": {
          const data = op.payload;
          if (!data?.activeCycle) break;

          db.exec("DELETE FROM entries; DELETE FROM cycles;");

          const insertCycle = db.prepare(`
            INSERT INTO cycles (id, name, status, target_end_date, reserve_amount, created_at, archived_at)
            VALUES (?, ?, ?, ?, ?, ?, ?)
          `);
          const insertEntry = db.prepare(`
            INSERT INTO entries (id, cycle_id, date, type, amount, note, created_at, updated_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?)
          `);

          const saveCycleTree = (cycle, status) => {
            const cId = cycle.id || crypto.randomUUID();
            insertCycle.run(
              cId,
              String(cycle.name || "Cycle").slice(0, 60),
              status,
              cycle.targetEndDate || null,
              Math.max(0, Number(cycle.reserveAmount) || 0),
              Number(cycle.createdAt) || Date.now(),
              status === "archived" ? Number(cycle.archivedAt) || Date.now() : null
            );

            for (const e of cycle.entries || []) {
              insertEntry.run(
                e.id || crypto.randomUUID(),
                cId,
                e.date,
                e.type === "topup" ? "topup" : "balance",
                Math.max(0, Number(e.amount) || 0),
                String(e.note || "").slice(0, 120),
                Number(e.createdAt) || Date.now(),
                Number(e.updatedAt) || Date.now()
              );
            }
          };

          saveCycleTree(data.activeCycle, "active");
          for (const archived of data.archivedCycles || []) {
            saveCycleTree(archived, "archived");
          }
          break;
        }
      }
    }

    return getFullState();
  });
}