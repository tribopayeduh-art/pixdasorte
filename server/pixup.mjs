import "./load-env.mjs";
import axios from "axios";
import https from "node:https";
import QRCode from "qrcode";

const httpsAgent = new https.Agent({
  keepAlive: true,
  maxSockets: 50,
  timeout: 15000,
});

export const PIXUP_DEFAULT_CLIENT_ID = String(process.env.PIXUP_CLIENT_ID || "").trim();
export const PIXUP_DEFAULT_CLIENT_SECRET = String(process.env.PIXUP_CLIENT_SECRET || "").trim();

export const PIXUP_DEFAULT_SECONDARY_CLIENT_ID = String(process.env.PIXUP_SECONDARY_CLIENT_ID || "").trim();
export const PIXUP_DEFAULT_SECONDARY_CLIENT_SECRET = String(process.env.PIXUP_SECONDARY_CLIENT_SECRET || "").trim();

export const PIXUP_DEFAULT_BASE_URL = "https://api.pixupbr.com";

const tokenCacheMap = new Map();

/**
 * Obtém ou renova token de acesso OAuth da PixUp (Bearer token)
 */
export async function getPixupAccessToken(clientId = PIXUP_DEFAULT_CLIENT_ID, clientSecret = PIXUP_DEFAULT_CLIENT_SECRET, baseUrl = PIXUP_DEFAULT_BASE_URL) {
  const cId = String(clientId || PIXUP_DEFAULT_CLIENT_ID).trim();
  const cSec = String(clientSecret || PIXUP_DEFAULT_CLIENT_SECRET).trim();

  const now = Date.now();
  const cached = tokenCacheMap.get(cId);
  if (cached && cached.expiresAt > now + 60000) {
    return cached.token;
  }

  const cleanBase = String(baseUrl || PIXUP_DEFAULT_BASE_URL).replace(/\/+$/, "");
  const basicAuth = Buffer.from(`${cId}:${cSec}`).toString("base64");

  try {
    const res = await axios.post(`${cleanBase}/v2/oauth/token`, {}, {
      headers: {
        Authorization: `Basic ${basicAuth}`,
        "Content-Type": "application/json",
        Accept: "application/json",
        "User-Agent": "MandaBet-PixUp/2.0",
      },
      timeout: 12000,
      httpsAgent,
    });

    const data = res.data;
    const token = data.access_token;
    if (!token) {
      throw new Error("PIXUP_TOKEN_EMPTY: " + JSON.stringify(data));
    }

    const expiresInSec = Number(data.expires_in || 3600);
    tokenCacheMap.set(cId, {
      token,
      expiresAt: now + (expiresInSec * 1000),
    });

    return token;
  } catch (err) {
    const status = err.response?.status;
    const msg = err.response?.data?.message || err.message;
    console.error(`[PixUp Auth Error]: ${status || ""} - ${msg}`);
    const e = new Error(`Falha na autenticação PixUp: ${msg}`);
    e.status = status || 502;
    e.pixupError = err.response?.data;
    throw e;
  }
}

/**
 * Cria cobrança Cash-in PIX na PixUp
 */
export async function createPixupCashinCharge({
  clientId = PIXUP_DEFAULT_CLIENT_ID,
  clientSecret = PIXUP_DEFAULT_CLIENT_SECRET,
  baseUrl = PIXUP_DEFAULT_BASE_URL,
  amount,
  externalId,
  payer = {},
  postbackUrl = "",
  split = null,
}) {
  const cleanBase = String(baseUrl || PIXUP_DEFAULT_BASE_URL).replace(/\/+$/, "");
  const token = await getPixupAccessToken(clientId, clientSecret, cleanBase);

  const normalizedAmount = Number(Number(amount || 0).toFixed(2));
  if (isNaN(normalizedAmount) || normalizedAmount < 1.0) {
    throw new Error("INVALID_AMOUNT: Valor mínimo para Cash-in PixUp é R$ 1,00.");
  }

  const payload = {
    amount: normalizedAmount,
    currency: "BRL",
    external_id: String(externalId || `order_${Date.now()}`),
    payer: {
      name: String(payer.name || "Jogador Manda Bet").slice(0, 100),
      document: String(payer.document || payer.taxID || "11370243480").replace(/\D/g, "").slice(0, 14),
      ...(payer.email ? { email: String(payer.email).trim() } : {}),
    },
  };

  if (postbackUrl && postbackUrl.startsWith("http")) {
    payload.postback_url = postbackUrl;
  }

  if (Array.isArray(split) && split.length > 0) {
    payload.split = split;
  }

  try {
    const res = await axios.post(`${cleanBase}/v2/transactions/cashin`, payload, {
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
        Accept: "application/json",
        "User-Agent": "MandaBet-PixUp/2.0",
      },
      timeout: 15000,
      httpsAgent,
    });

    const resData = res.data;
    if (!resData?.success || !resData?.data) {
      throw new Error(resData?.message || "PIXUP_INVALID_RESPONSE");
    }

    const txData = resData.data;
    const qrcode = txData.payment_info?.qrcode || "";
    const transactionId = txData.transaction_id || "";

    let qrCodeImage = "";
    if (qrcode) {
      try {
        qrCodeImage = await QRCode.toDataURL(qrcode, { width: 280, margin: 1, errorCorrectionLevel: "M" });
      } catch {}
    }

    return {
      success: true,
      transactionId,
      externalId: txData.external_id || externalId,
      amount: txData.amount || normalizedAmount,
      fee: txData.fee || 0,
      status: txData.status || "pending",
      pixPayload: qrcode,
      qrCodeImage,
      expiresAt: txData.payment_info?.expires_at,
      expiration: txData.payment_info?.expiration || 3600,
      postbackUrl: txData.postback_url || postbackUrl,
      raw: txData,
    };
  } catch (err) {
    const status = err.response?.status;
    const data = err.response?.data;
    const msg = data?.message || data?.error || err.message;
    console.error(`[PixUp Cashin Error]: ${status || ""} - ${msg}`);
    const e = new Error(`Erro na API PixUp Cash-in: ${msg}`);
    e.status = status || 502;
    e.pixupData = data;
    throw e;
  }
}

/**
 * Consulta saldo da conta PixUp
 */
export async function getPixupBalance(clientId = PIXUP_DEFAULT_CLIENT_ID, clientSecret = PIXUP_DEFAULT_CLIENT_SECRET, baseUrl = PIXUP_DEFAULT_BASE_URL) {
  const cleanBase = String(baseUrl || PIXUP_DEFAULT_BASE_URL).replace(/\/+$/, "");
  const token = await getPixupAccessToken(clientId, clientSecret, cleanBase);

  try {
    const res = await axios.get(`${cleanBase}/v2/account/balance`, {
      headers: {
        Authorization: `Bearer ${token}`,
        Accept: "application/json",
      },
      timeout: 10000,
      httpsAgent,
    });

    return res.data;
  } catch (err) {
    console.error(`[PixUp Balance Error]: ${err.response?.status || ""} - ${err.message}`);
    throw err;
  }
}

/**
 * Normaliza status da PixUp para o padrão interno do cassino
 */
export function normalizePixupStatus(status) {
  const s = String(status || "").toLowerCase().trim();
  if (s === "confirmed" || s === "paid" || s === "success") return "PAID";
  if (s === "pending" || s === "waiting") return "PENDING";
  if (s === "refunded" || s === "chargeback") return "REFUNDED";
  if (s === "expired") return "EXPIRED";
  if (s === "failed") return "FAILED";
  return "PENDING";
}
