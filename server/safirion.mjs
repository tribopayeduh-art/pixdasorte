import axios from "axios";
import https from "node:https";
import QRCode from "qrcode";

const httpsAgent = new https.Agent({
  keepAlive: true,
  maxSockets: 50,
  timeout: 15000,
});

export const SAFIRION_DEFAULT_BASE_URL = "https://safirionpag.space";

const REFERENCE_REGEX = /^[A-Za-z0-9_-]{1,100}$/;
const SIMPLE_EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
export const SAFIRION_SPLIT_ERROR_CODES = new Set([
  "INVALID_SPLIT",
  "SPLIT_LIMIT_EXCEEDED",
  "SPLIT_EMAIL_NOT_LINKED",
  "SPLIT_RECIPIENT_REJECTED",
]);

const PRIVATE_HOST_PATTERNS = [
  /^localhost$/i,
  /^127\./,
  /^10\./,
  /^192\.168\./,
  /^169\.254\./,
  /^0\./,
  /^172\.(1[6-9]|2\d|3[0-1])\./,
  /^::1$/,
  /^fc/i,
  /^fd/i,
  /^fe80:/i,
];

/**
 * Valida e normaliza a URL base da Safirion Pag bloqueando esquemas inseguros e hosts privados.
 */
export function validateSafirionBaseUrl(rawUrl) {
  const candidate = String(rawUrl || SAFIRION_DEFAULT_BASE_URL).trim();
  if (!candidate) return SAFIRION_DEFAULT_BASE_URL;
  let parsed;
  try {
    parsed = new URL(candidate);
  } catch {
    return SAFIRION_DEFAULT_BASE_URL;
  }
  if (parsed.protocol !== "https:") {
    return SAFIRION_DEFAULT_BASE_URL;
  }
  const hostname = parsed.hostname.toLowerCase();
  if (PRIVATE_HOST_PATTERNS.some((rx) => rx.test(hostname))) {
    return SAFIRION_DEFAULT_BASE_URL;
  }
  return `${parsed.protocol}//${parsed.host}`.replace(/\/+$/, "");
}

/**
 * Sanitiza a referência do pedido para cumprir a regra da Safirion Pag (máx 100 chars: letras, números, _ e -).
 */
export function sanitizeSafirionReference(raw) {
  const cleaned = String(raw || "")
    .trim()
    .replace(/[^A-Za-z0-9_-]/g, "_")
    .slice(0, 100);
  return cleaned || `mb_${Date.now()}`;
}

export function isValidSafirionReference(ref) {
  return REFERENCE_REGEX.test(String(ref || ""));
}

/**
 * Normaliza status da Safirion Pag (creating, pending, paid, cancelled, failed) para o padrão interno.
 */
export function normalizeSafirionStatus(status) {
  const s = String(status || "").toLowerCase().trim();
  if (s === "paid" || s === "confirmed" || s === "approved" || s === "completed") return "APPROVED";
  if (s === "cancelled" || s === "canceled" || s === "failed" || s === "expired") return "FAILED";
  return "PENDING";
}

/**
 * Valida e normaliza a lista de split da Safirion Pag:
 * - Até 10 usuários distintos (deduplicados por email em minúsculas)
 * - Cada item aceita `percentage` (0.1 a 95, máx 2 casas decimais) ou `amount_cents` (inteiro > 0)
 */
export function normalizeSafirionSplit(rawSplit) {
  if (!Array.isArray(rawSplit) || rawSplit.length === 0) return [];
  const seenEmails = new Set();
  const normalized = [];

  for (const item of rawSplit) {
    if (!item || typeof item !== "object") continue;
    const email = String(item.email || "").trim().toLowerCase();
    if (!email || !SIMPLE_EMAIL_REGEX.test(email) || seenEmails.has(email)) continue;

    const hasAmountCents = item.amount_cents !== undefined && item.amount_cents !== null && item.amount_cents !== "";
    const hasPercentage = item.percentage !== undefined && item.percentage !== null && item.percentage !== "";

    if (hasAmountCents && !hasPercentage) {
      const amountCents = Math.floor(Number(item.amount_cents));
      if (!Number.isInteger(amountCents) || amountCents < 1) continue;
      seenEmails.add(email);
      normalized.push({ email, amount_cents: amountCents });
    } else if (hasPercentage) {
      const pct = Math.round(Number(item.percentage) * 100) / 100;
      if (!Number.isFinite(pct) || pct < 0.1 || pct > 95) continue;
      seenEmails.add(email);
      normalized.push({ email, percentage: pct });
    }

    if (normalized.length >= 10) break;
  }

  return normalized;
}

export function extractSafirionErrorCode(data) {
  if (!data) return "";
  if (typeof data === "object") {
    const candidates = [data.code, data.error_code, data.errorCode, data.error];
    for (const c of candidates) {
      const s = String(c || "").trim().toUpperCase();
      if (s && /^[A-Z0-9_]{3,64}$/.test(s)) return s;
    }
    const text = String(data.message || data.detail || "").toUpperCase();
    for (const code of SAFIRION_SPLIT_ERROR_CODES) {
      if (text.includes(code)) return code;
    }
  } else if (typeof data === "string") {
    const upper = data.toUpperCase();
    for (const code of SAFIRION_SPLIT_ERROR_CODES) {
      if (upper.includes(code)) return code;
    }
  }
  return "";
}

export function isSafirionSplitError(err) {
  const code = String(err?.safirionErrorCode || extractSafirionErrorCode(err?.safirionError) || "").toUpperCase();
  if (SAFIRION_SPLIT_ERROR_CODES.has(code)) return true;
  const msg = String(err?.message || "").toUpperCase();
  for (const splitCode of SAFIRION_SPLIT_ERROR_CODES) {
    if (msg.includes(splitCode)) return true;
  }
  return false;
}

function mapSafirionHttpError(err, fallbackMsg) {
  const status = err?.response?.status;
  const data = err?.response?.data;
  const errorCode = extractSafirionErrorCode(data);
  const apiMessage =
    (typeof data === "object" && (data?.message || data?.error || data?.detail)) ||
    (typeof data === "string" && data.slice(0, 200)) ||
    err?.message ||
    fallbackMsg;

  let friendly = apiMessage;
  if (status === 400) friendly = `Dados inválidos enviados à Safirion Pag: ${apiMessage}`;
  else if (status === 401) friendly = "Token da Safirion Pag inválido ou expirado.";
  else if (status === 403) friendly = "Geração de Pix pausada ou não autorizada para esta conta Safirion Pag.";
  else if (status === 404) friendly = "Cobrança não encontrada na Safirion Pag.";
  else if (status === 409) friendly = "Referência já utilizada com dados diferentes na Safirion Pag.";
  else if (status === 413 || status === 415) friendly = "Formato de requisição rejeitado pela Safirion Pag.";
  else if (status === 422) friendly = `Valor fora do limite permitido pela Safirion Pag: ${apiMessage}`;
  else if (status === 429) friendly = "Limite de requisições da Safirion Pag atingido. Aguarde alguns instantes.";
  else if (status === 502 || status === 503) friendly = "Instabilidade temporária no processador PIX da Safirion Pag.";

  const e = new Error(friendly);
  e.status = status || 502;
  e.providerHttpStatus = status || 502;
  e.safirionErrorCode = errorCode || null;
  e.safirionError = typeof data === "object" ? data : { raw: String(data || "") };
  return e;
}

/**
 * Valida o token de cobranças Pix sem emitir cobrança: GET /api/v1/pix/token/validate
 */
export async function validateSafirionToken({ token, baseUrl = SAFIRION_DEFAULT_BASE_URL }) {
  const cleanToken = String(token || "").trim();
  if (!cleanToken) {
    const e = new Error("Token da Safirion Pag não configurado.");
    e.status = 503;
    throw e;
  }
  const cleanBase = validateSafirionBaseUrl(baseUrl);
  const startedAt = Date.now();
  try {
    const res = await axios.get(`${cleanBase}/api/v1/pix/token/validate`, {
      headers: {
        Authorization: `Bearer ${cleanToken}`,
        Accept: "application/json",
        "User-Agent": "MandaBet-Safirion/1.0",
      },
      timeout: 12000,
      httpsAgent,
    });
    const d = res.data || {};
    return {
      valid: Boolean(d.valid),
      scope: d.scope || [],
      account_id: d.account_id || d.accountId || "",
      latencyMs: Date.now() - startedAt,
      raw: d,
    };
  } catch (err) {
    throw mapSafirionHttpError(err, "Falha ao validar token da Safirion Pag.");
  }
}

/**
 * Consulta o status de uma cobrança Pix por referência: GET /api/v1/pix/charges/{reference}
 */
export async function getSafirionChargeStatus({ token, baseUrl = SAFIRION_DEFAULT_BASE_URL, reference }) {
  const cleanToken = String(token || "").trim();
  if (!cleanToken) {
    const e = new Error("Token da Safirion Pag não configurado.");
    e.status = 503;
    throw e;
  }
  const cleanRef = String(reference || "").trim();
  if (!isValidSafirionReference(cleanRef)) {
    const e = new Error("Referência de cobrança inválida.");
    e.status = 400;
    throw e;
  }
  const cleanBase = validateSafirionBaseUrl(baseUrl);
  try {
    const res = await axios.get(`${cleanBase}/api/v1/pix/charges/${encodeURIComponent(cleanRef)}`, {
      headers: {
        Authorization: `Bearer ${cleanToken}`,
        Accept: "application/json",
        "User-Agent": "MandaBet-Safirion/1.0",
      },
      timeout: 12000,
      httpsAgent,
    });
    const d = res.data || {};
    const rawStatus = String(d.status || "pending").toLowerCase().trim();
    const localStatus = normalizeSafirionStatus(rawStatus);
    const amountCents = Number(d.amount_cents || 0);
    const amount = amountCents > 0 ? Number((amountCents / 100).toFixed(2)) : null;

    return {
      found: true,
      id: String(d.id || ""),
      reference: String(d.reference || cleanRef),
      amount,
      amountCents,
      currency: String(d.currency || "BRL"),
      feePercent: d.fee_percent !== undefined ? Number(d.fee_percent) : null,
      feeCents: d.fee_cents !== undefined ? Number(d.fee_cents) : null,
      commissionCents: d.commission_cents !== undefined ? Number(d.commission_cents) : null,
      split: Array.isArray(d.split) ? d.split : [],
      splitAmountCents: d.split_amount_cents !== undefined ? Number(d.split_amount_cents) : null,
      status: rawStatus,
      localStatus,
      isPaid: localStatus === "APPROVED",
      isTerminal: localStatus === "APPROVED" || localStatus === "FAILED",
      pixPayload: String(d.pix_code || "").trim(),
      expiresAt: d.expires_at || null,
      raw: d,
    };
  } catch (err) {
    if (err?.response?.status === 404) {
      return { found: false, reference: cleanRef, status: "not_found", localStatus: "PENDING", isPaid: false, isTerminal: false };
    }
    throw mapSafirionHttpError(err, "Falha ao consultar cobrança na Safirion Pag.");
  }
}

/**
 * Cria uma cobrança Pix na Safirion Pag: POST /api/v1/pix/charges
 */
export async function createSafirionPixCharge({
  token,
  baseUrl = SAFIRION_DEFAULT_BASE_URL,
  amount,
  amountCents,
  reference,
  description = "",
  split = null,
}) {
  const cleanToken = String(token || "").trim();
  if (!cleanToken) {
    const e = new Error("Token da Safirion Pag não configurado.");
    e.status = 503;
    throw e;
  }

  const resolvedCents =
    amountCents !== undefined && amountCents !== null
      ? Math.round(Number(amountCents))
      : Math.round(Number(amount || 0) * 100);

  if (!Number.isInteger(resolvedCents) || resolvedCents < 1 || resolvedCents > 100_000_000) {
    const e = new Error("Valor inválido para cobrança Safirion Pag (deve estar entre R$ 0,01 e R$ 1.000.000,00).");
    e.status = 400;
    throw e;
  }

  const cleanRef = sanitizeSafirionReference(reference);
  const cleanDesc = String(description || "").trim().slice(0, 100);
  const cleanBase = validateSafirionBaseUrl(baseUrl);
  const cleanSplit = normalizeSafirionSplit(split);

  const payload = {
    reference: cleanRef,
    amount_cents: resolvedCents,
    ...(cleanDesc ? { description: cleanDesc } : {}),
    ...(cleanSplit.length > 0 ? { split: cleanSplit } : {}),
  };

  const startedAt = Date.now();
  try {
    const res = await axios.post(`${cleanBase}/api/v1/pix/charges`, payload, {
      headers: {
        Authorization: `Bearer ${cleanToken}`,
        "Content-Type": "application/json",
        Accept: "application/json",
        "User-Agent": "MandaBet-Safirion/1.0",
      },
      timeout: 15000,
      httpsAgent,
      validateStatus: (s) => s >= 200 && s < 300,
    });

    let d = res.data || {};
    let pixCode = String(d.pix_code || "").trim();
    let rawStatus = String(d.status || "pending").toLowerCase().trim();

    // HTTP 202 com status "creating": consulta rapidamente até obter pix_code
    if ((res.status === 202 || rawStatus === "creating") && !pixCode) {
      const delays = [800, 1400, 2200];
      for (const delayMs of delays) {
        await new Promise((r) => setTimeout(r, delayMs));
        try {
          const check = await getSafirionChargeStatus({
            token: cleanToken,
            baseUrl: cleanBase,
            reference: cleanRef,
          });
          if (check?.found && check.raw) {
            d = check.raw;
            pixCode = String(d.pix_code || "").trim();
            rawStatus = String(d.status || rawStatus).toLowerCase().trim();
            if (pixCode || rawStatus !== "creating") break;
          }
        } catch {}
      }
    }

    let qrCodeImage = "";
    if (pixCode) {
      try {
        qrCodeImage = await QRCode.toDataURL(pixCode, {
          width: 280,
          margin: 1,
          errorCorrectionLevel: "M",
        });
      } catch {}
    }

    const finalCents = Number(d.amount_cents || resolvedCents);
    const finalAmount = Number((finalCents / 100).toFixed(2));

    return {
      success: true,
      httpStatus: res.status,
      id: String(d.id || cleanRef),
      reference: String(d.reference || cleanRef),
      amount: finalAmount,
      amountCents: finalCents,
      currency: String(d.currency || "BRL"),
      feePercent: d.fee_percent !== undefined ? Number(d.fee_percent) : null,
      feeCents: d.fee_cents !== undefined ? Number(d.fee_cents) : null,
      commissionCents: d.commission_cents !== undefined ? Number(d.commission_cents) : null,
      split: Array.isArray(d.split) ? d.split : [],
      splitAmountCents: d.split_amount_cents !== undefined ? Number(d.split_amount_cents) : null,
      splitApplied: cleanSplit.length > 0 && (Array.isArray(d.split) ? d.split.length > 0 : Number(d.split_amount_cents || 0) > 0),
      status: rawStatus,
      localStatus: normalizeSafirionStatus(rawStatus),
      pixPayload: pixCode,
      qrCodeImage,
      expiresAt: d.expires_at || null,
      providerLatencyMs: Date.now() - startedAt,
      raw: d,
    };
  } catch (err) {
    throw mapSafirionHttpError(err, "Erro ao criar cobrança Pix na Safirion Pag.");
  }
}
