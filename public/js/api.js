import { generateId } from "./crypto.js";

const CACHE_KEY = "expense_tracker_v2_cache";
const QUEUE_KEY = "expense_tracker_v2_queue";
const TOKEN_KEY = "expense_tracker_v2_token";
const PIN_HASH_KEY = "expense_tracker_v2_local_pin";

export function createDefaultState() {
  return {
    version: 2,
    syncedAt: null,
    activeCycle: {
      id: generateId(),
      name: new Date().toLocaleDateString("en-US", { month: "short", year: "numeric" }),
      status: "active",
      targetEndDate: "",
      reserveAmount: 0,
      createdAt: Date.now(),
      archivedAt: null,
      entries: []
    },
    archivedCycles: []
  };
}

export function loadLocalState() {
  try {
    const raw = localStorage.getItem(CACHE_KEY);
    return raw ? JSON.parse(raw) : createDefaultState();
  } catch {
    return createDefaultState();
  }
}

export function saveLocalState(state) {
  localStorage.setItem(CACHE_KEY, JSON.stringify(state));
}

export function loadQueue() {
  try {
    const raw = localStorage.getItem(QUEUE_KEY);
    return raw ? JSON.parse(raw) : [];
  } catch {
    return [];
  }
}

export function saveQueue(queue) {
  localStorage.setItem(QUEUE_KEY, JSON.stringify(queue));
}

export function getToken() {
  return localStorage.getItem(TOKEN_KEY) || "";
}

export function setToken(token) {
  if (token) localStorage.setItem(TOKEN_KEY, token);
  else localStorage.removeItem(TOKEN_KEY);
}

export function getLocalPinHash() {
  return localStorage.getItem(PIN_HASH_KEY) || "";
}

export function setLocalPinHash(hash) {
  if (hash) localStorage.setItem(PIN_HASH_KEY, hash);
}

async function apiFetch(url, options = {}) {
  const token = getToken();
  const headers = {
    "Content-Type": "application/json",
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
    ...(options.headers || {})
  };
  const res = await fetch(url, { ...options, headers });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error(data.error || `HTTP ${res.status}`);
    err.status = res.status;
    throw err;
  }
  return data;
}

export async function fetchAuthStatus() {
  return apiFetch("/api/auth/status");
}

export async function setupPinRemote(pinHash) {
  const data = await apiFetch("/api/auth/setup", {
    method: "POST",
    body: JSON.stringify({ pinHash })
  });
  setToken(data.token);
  setLocalPinHash(pinHash);
  saveLocalState(data.state);
  return data.state;
}

export async function loginRemote(pinHash) {
  const data = await apiFetch("/api/auth/login", {
    method: "POST",
    body: JSON.stringify({ pinHash })
  });
  setToken(data.token);
  setLocalPinHash(pinHash);
  return data.state;
}

export async function changePinRemote(currentPinHash, newPinHash) {
  const data = await apiFetch("/api/auth/change-pin", {
    method: "POST",
    body: JSON.stringify({ currentPinHash, newPinHash })
  });
  setToken(data.token);
  setLocalPinHash(newPinHash);
  return data;
}

export async function syncWithServer() {
  const queue = loadQueue();
  if (queue.length > 0) {
    const serverState = await apiFetch("/api/sync/batch", {
      method: "POST",
      body: JSON.stringify({ operations: queue })
    });
    saveQueue([]);
    saveLocalState(serverState);
    return serverState;
  }

  const serverState = await apiFetch("/api/state");
  saveLocalState(serverState);
  return serverState;
}