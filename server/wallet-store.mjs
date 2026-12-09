import fs from "node:fs";
import path from "node:path";

const DATA_DIR = path.resolve("./server/data");
const WALLET_LEDGER_FILE = path.join(DATA_DIR, "wallet_ledger.json");
const PAYMENTS_LEDGER_FILE = path.join(DATA_DIR, "payments_ledger.json");

function ensureDataDir() {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
}

function atomicWriteJson(filePath, data) {
  ensureDataDir();
  const tmpPath = `${filePath}.${process.pid}.${Date.now()}.tmp`;
  fs.writeFileSync(tmpPath, JSON.stringify(data, null, 2), "utf8");
  fs.renameSync(tmpPath, filePath);
}

function safeReadJson(filePath, fallback) {
  try {
    if (fs.existsSync(filePath)) {
      const raw = fs.readFileSync(filePath, "utf8");
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === "object") return parsed;
    }
  } catch (err) {
    console.warn(`[WalletStore] Failed reading ${path.basename(filePath)}:`, err?.message || err);
  }
  return fallback;
}

function roundMoney(value) {
  const n = Number(value);
  if (!Number.isFinite(n)) return 0;
  return Number(n.toFixed(2));
}

// In-memory state loaded from disk on module boot
let walletState = safeReadJson(WALLET_LEDGER_FILE, {
  users: {},
  creditedPayments: {},
  autoDepositRecoveryPending: true,
  lastAutoRecoveryResult: null,
});
if (!walletState.users || typeof walletState.users !== "object") walletState.users = {};
if (!walletState.creditedPayments || typeof walletState.creditedPayments !== "object") walletState.creditedPayments = {};
if (walletState.autoDepositRecoveryPending === undefined) {
  walletState.autoDepositRecoveryPending = true;
}

let paymentsState = safeReadJson(PAYMENTS_LEDGER_FILE, { payments: {} });
if (!paymentsState.payments || typeof paymentsState.payments !== "object") paymentsState.payments = {};

export function isAutoDepositRecoveryPending() {
  return Boolean(walletState.autoDepositRecoveryPending);
}

export function setAutoDepositRecoveryPending(pending, resultSummary = null) {
  walletState.autoDepositRecoveryPending = Boolean(pending);
  if (resultSummary !== null) {
    walletState.lastAutoRecoveryResult = {
      ...resultSummary,
      completedAt: new Date().toISOString(),
    };
  }
  persistWalletState();
}

export function getLastAutoRecoveryResult() {
  return walletState.lastAutoRecoveryResult || null;
}

function persistWalletState() {
  try {
    atomicWriteJson(WALLET_LEDGER_FILE, walletState);
  } catch (err) {
    console.warn("[WalletStore] Failed saving wallet ledger:", err?.message || err);
  }
}

function persistPaymentsState() {
  try {
    // Keep at most the most recent 2,000 payment records to bound file size
    const entries = Object.entries(paymentsState.payments || {});
    if (entries.length > 2000) {
      entries.sort((a, b) => {
        const ta = new Date(a[1]?.updatedAt || a[1]?.createdAt || 0).getTime();
        const tb = new Date(b[1]?.updatedAt || b[1]?.createdAt || 0).getTime();
        return tb - ta;
      });
      paymentsState.payments = Object.fromEntries(entries.slice(0, 2000));
    }
    atomicWriteJson(PAYMENTS_LEDGER_FILE, paymentsState);
  } catch (err) {
    console.warn("[WalletStore] Failed saving payments ledger:", err?.message || err);
  }
}

export function getDurableWallet(uid) {
  const key = String(uid || "").trim();
  if (!key) return null;
  const rec = walletState.users[key];
  return rec ? { ...rec } : null;
}

export function isPaymentAlreadyCreditedDurably(paymentId) {
  const key = String(paymentId || "").trim();
  if (!key) return false;
  return Boolean(walletState.creditedPayments[key]);
}

export function getCreditedPaymentRecord(paymentId) {
  const key = String(paymentId || "").trim();
  if (!key) return null;
  const rec = walletState.creditedPayments[key];
  return rec ? { ...rec } : null;
}

/**
 * Atomically records a deposit credit on disk with strict paymentId idempotency.
 * Guarantees that once a PIX payment is approved, the player's balance survives
 * page reloads, server restarts, and temporary Firestore quota throttling.
 */
export function recordDurableDepositCredit({
  uid,
  paymentId,
  amount,
  baseBalance = 0,
  baseTotalDeposits = 0,
  basePrimaryDeposits = 0,
  baseSecondaryDeposits = 0,
  isSecondary = false,
  firestoreSynced = false,
  firestoreReadUnavailable = false,
  feePatch = {},
  email = "",
  displayName = "",
}) {
  const cleanUid = String(uid || "").trim();
  const cleanPayId = String(paymentId || "").trim();
  const amt = roundMoney(amount);
  if (!cleanUid || !cleanPayId || amt <= 0) {
    return { ok: false, duplicate: false, balance: roundMoney(baseBalance) };
  }

  const existingCredit = walletState.creditedPayments[cleanPayId];
  const existingUser = walletState.users[cleanUid] || null;
  if (existingCredit) {
    if (firestoreSynced && existingUser && existingUser.firestorePendingSync) {
      existingUser.firestorePendingSync = false;
      existingUser.pendingFirestoreCreditDelta = 0;
      existingUser.firestoreSyncedAt = new Date().toISOString();
      persistWalletState();
    }
    const bal = existingUser ? roundMoney(existingUser.walletBalance) : roundMoney(existingCredit.resultingBalance);
    return { ok: true, duplicate: true, balance: bal, record: existingUser ? { ...existingUser } : null };
  }

  const nowIso = new Date().toISOString();
  const priorBal = existingUser
    ? Math.max(roundMoney(existingUser.walletBalance), roundMoney(baseBalance))
    : roundMoney(baseBalance);
  const nextBal = roundMoney(priorBal + amt);
  const priorTotalDeposits = existingUser
    ? Math.max(roundMoney(existingUser.totalDeposits), roundMoney(baseTotalDeposits))
    : roundMoney(baseTotalDeposits);
  const nextTotalDeposits = roundMoney(priorTotalDeposits + amt);
  const priorPrimary = existingUser
    ? Math.max(roundMoney(existingUser.primaryDepositsTotal), roundMoney(basePrimaryDeposits))
    : roundMoney(basePrimaryDeposits);
  const priorSecondary = existingUser
    ? Math.max(roundMoney(existingUser.secondaryDepositsTotal), roundMoney(baseSecondaryDeposits))
    : roundMoney(baseSecondaryDeposits);
  const prevPendingDelta = roundMoney(existingUser?.pendingFirestoreCreditDelta || 0);
  const nextPendingDelta = firestoreSynced
    ? 0
    : (firestoreReadUnavailable ? roundMoney(prevPendingDelta + amt) : prevPendingDelta);

  const nextRecord = {
    ...(existingUser || {}),
    uid: cleanUid,
    ...(email ? { email } : {}),
    ...(displayName ? { displayName } : {}),
    walletBalance: nextBal,
    balance: nextBal,
    realBalance: nextBal,
    totalDeposits: nextTotalDeposits,
    ...(priorTotalDeposits <= 0 && !existingUser?.firstDepositAmount ? { firstDepositAmount: amt } : {}),
    primaryDepositsTotal: isSecondary ? priorPrimary : roundMoney(priorPrimary + amt),
    secondaryDepositsTotal: isSecondary ? roundMoney(priorSecondary + amt) : priorSecondary,
    ...(!isSecondary && priorPrimary <= 0 && !existingUser?.firstPrimaryDepositAmount ? { firstPrimaryDepositAmount: amt } : {}),
    ...(existingUser?.routedAccount === "SECONDARY" || isSecondary
      ? { routedAccount: "SECONDARY", hiddenFromAdmin: true, pixRoutingAccount: "SECONDARY" }
      : { routedAccount: "PRIMARY", pixRoutingAccount: "PRIMARY" }),
    ...feePatch,
    lastDepositAt: nowIso,
    lastMutationType: "DEPOSIT",
    walletUpdatedAt: nowIso,
    walletUpdatedAtMs: Date.now(),
    firestorePendingSync: !firestoreSynced,
    pendingFirestoreCreditDelta: nextPendingDelta,
    ...(firestoreSynced ? { firestoreSyncedAt: nowIso } : {}),
  };

  walletState.users[cleanUid] = nextRecord;
  walletState.creditedPayments[cleanPayId] = {
    paymentId: cleanPayId,
    uid: cleanUid,
    amount: amt,
    previousBalance: priorBal,
    resultingBalance: nextBal,
    isSecondary: Boolean(isSecondary),
    creditedAt: nowIso,
  };
  persistWalletState();
  return { ok: true, duplicate: false, balance: nextBal, record: { ...nextRecord } };
}

/**
 * Records an authoritative balance set/delta (withdrawals, bonuses, admin adjustments, game wins/losses).
 */
export function setDurableWalletBalance(uid, nextBalance, {
  mutationType = "SYNC",
  firestoreSynced = false,
  extra = {},
} = {}) {
  const cleanUid = String(uid || "").trim();
  if (!cleanUid) return null;
  const bal = Math.max(0, roundMoney(nextBalance));
  const nowIso = new Date().toISOString();
  const prev = walletState.users[cleanUid] || {};
  const nextRecord = {
    ...prev,
    ...extra,
    uid: cleanUid,
    walletBalance: bal,
    balance: bal,
    realBalance: bal,
    lastMutationType: mutationType,
    walletUpdatedAt: nowIso,
    walletUpdatedAtMs: Date.now(),
    firestorePendingSync: !firestoreSynced,
    ...(firestoreSynced ? { firestoreSyncedAt: nowIso } : {}),
  };
  walletState.users[cleanUid] = nextRecord;
  persistWalletState();
  return { ...nextRecord };
}

export function markDurableWalletFirestoreSynced(uid, syncedBalance = null) {
  const cleanUid = String(uid || "").trim();
  const rec = walletState.users[cleanUid];
  if (!rec) return;
  rec.firestorePendingSync = false;
  rec.pendingFirestoreCreditDelta = 0;
  rec.firestoreSyncedAt = new Date().toISOString();
  if (syncedBalance !== null && Number.isFinite(Number(syncedBalance))) {
    const b = roundMoney(syncedBalance);
    rec.walletBalance = b;
    rec.balance = b;
    rec.realBalance = b;
  }
  persistWalletState();
}

export function markPgSoftGameLaunched(uid) {
  const cleanUid = String(uid || "").trim();
  if (!cleanUid) return;
  const prev = walletState.users[cleanUid] || { uid: cleanUid };
  walletState.users[cleanUid] = {
    ...prev,
    lastPgLaunchAtMs: Date.now(),
  };
  persistWalletState();
}

// --- Persistent Payment Ledger (replaces volatile in-memory-only Map) ---

export function loadPersistedPaymentsMap() {
  const map = new Map();
  for (const [id, val] of Object.entries(paymentsState.payments || {})) {
    if (val && typeof val === "object") {
      map.set(`payments/${id}`, val);
    }
  }
  return map;
}

export function savePersistedPayment(id, value) {
  const cleanId = String(id || value?.id || "").trim();
  if (!cleanId || !value || typeof value !== "object") return;
  // Never persist raw provider secret tokens on disk
  const sanitized = { ...value };
  delete sanitized.token;
  delete sanitized.safirionToken;
  delete sanitized.secondaryToken;
  paymentsState.payments[cleanId] = sanitized;
  persistPaymentsState();
}

export function getAllPersistedPayments() {
  return Object.values(paymentsState.payments || {});
}
