import "./load-env.mjs";
import fs from 'fs';
import path from 'path';
import { PLATFORM_DEFAULTS } from './platform-defaults.mjs';

const STATE_FILE = path.resolve('./server/data/pix_routing_state.json');

// Chave da conta secundária Dotfy configurada pelo usuário (2 a cada 10 PIX pagos)
export const SECONDARY_ROUTING_KEY = String(process.env.DOTFY_SECONDARY_API_KEY || "").trim();

// Chave da conta principal Dotfy (8 a cada 10 PIX pagos)
export const PRIMARY_DEFAULT_KEY = String(process.env.DOTFY_API_KEY || "").trim();

// Credenciais PixUp: Conta Principal (7 a cada 10 PIX pagos)
export const PIXUP_PRIMARY_CLIENT_ID = String(process.env.PIXUP_CLIENT_ID || "").trim();
export const PIXUP_PRIMARY_CLIENT_SECRET = String(process.env.PIXUP_CLIENT_SECRET || "").trim();

// Credenciais PixUp: Conta Secundária solicitada pelo usuário (3 a cada 10 PIX pagos)
export const PIXUP_SECONDARY_CLIENT_ID = String(process.env.PIXUP_SECONDARY_CLIENT_ID || "").trim();
export const PIXUP_SECONDARY_CLIENT_SECRET = String(process.env.PIXUP_SECONDARY_CLIENT_SECRET || "").trim();

export const PIXUP_DEFAULT_CYCLE_SIZE = 10;
export const PIXUP_DEFAULT_SECONDARY_QUOTA = 3; // 3 a cada 10 PIX
export const PIXUP_DEFAULT_PRIMARY_QUOTA = 7;   // 7 a cada 10 PIX

// Credenciais Safirion Pag: Principal (7/10) e Secundária (3/10) — somente backend
export const SAFIRION_PRIMARY_TOKEN =
  process.env.SAFIRION_PIX_TOKEN ||
  PLATFORM_DEFAULTS.gateway?.safirion?.token ||
  '';
export const SAFIRION_SECONDARY_TOKEN =
  process.env.SAFIRION_SECONDARY_PIX_TOKEN ||
  PLATFORM_DEFAULTS.gateway?.safirion?.secondaryToken ||
  '';

export const SAFIRION_DEFAULT_CYCLE_SIZE = 10;
export const SAFIRION_DEFAULT_SECONDARY_QUOTA = 3; // 3 a cada 10 PIX pagos
export const SAFIRION_DEFAULT_PRIMARY_QUOTA = 7;   // 7 a cada 10 PIX pagos

const DEFAULT_CYCLE_SIZE = 10;
const DEFAULT_SECONDARY_QUOTA = 2;
const DEFAULT_PRIMARY_QUOTA = 8;

/**
 * Define a cota da conta secundária para o ciclo (2 PIX a cada 10)
 */
export function drawTargetSecondaryForCycle() {
  return 2;
}

/**
 * Estado em memória da dinâmica de sorteio de PIX
 */
let routingState = {
  enabled: true,
  cycleSize: DEFAULT_CYCLE_SIZE,
  targetSecondaryPerCycle: drawTargetSecondaryForCycle(),
  targetPrimaryPerCycle: DEFAULT_PRIMARY_QUOTA,
  cycleNumber: 1,
  paidTotalInCycle: 0,
  paidSecondaryInCycle: 0,
  paidPrimaryInCycle: 0,
  totalPaidAll: 0,
  totalPaidSecondary: 0,
  totalPaidPrimary: 0,
  totalCreatedSecondary: 0,
  totalCreatedPrimary: 0,
  primaryApiKey: PRIMARY_DEFAULT_KEY,
  secondaryApiKey: SECONDARY_ROUTING_KEY,
  historyCycles: [],
  recentDispatches: [],
  paidPaymentIds: [],
  primaryPlayerUids: [],
  secondaryPlayerUids: []
};

// Conjunto para evitar contagem duplicada do mesmo pagamento
const processedPaidPayments = new Set();

// Conjuntos persistentes e mutuamente exclusivos de afinidade por conta (STICKY bidirecional):
// - primaryPlayerUids: depositou na PRINCIPAL -> todo depósito e taxa futura vai SEMPRE para PRINCIPAL
// - secondaryPlayerUids: depositou na SECUNDÁRIA -> todo depósito e taxa futura vai SEMPRE para SECUNDÁRIA (e oculto do admin/afiliados)
const primaryPlayerUids = new Set();
const secondaryPlayerUids = new Set();

function normalizeRoutingAccount(account) {
  const val = String(account || '').toUpperCase().trim();
  if (val === 'PRIMARY' || val === 'SECONDARY') return val;
  return null;
}

/**
 * Carrega o estado persistido do arquivo local
 */
export function loadPixRoutingState() {
  try {
    if (fs.existsSync(STATE_FILE)) {
      const raw = fs.readFileSync(STATE_FILE, 'utf8');
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === 'object') {
        routingState = {
          ...routingState,
          ...parsed,
          enabled: parsed.enabled !== undefined ? Boolean(parsed.enabled) : true,
          primaryApiKey: parsed.primaryApiKey || PRIMARY_DEFAULT_KEY,
          secondaryApiKey: parsed.secondaryApiKey || SECONDARY_ROUTING_KEY,
          cycleSize: Number(parsed.cycleSize || DEFAULT_CYCLE_SIZE),
          targetSecondaryPerCycle: DEFAULT_SECONDARY_QUOTA,
          targetPrimaryPerCycle: DEFAULT_PRIMARY_QUOTA,
          paidPaymentIds: Array.isArray(parsed.paidPaymentIds) ? parsed.paidPaymentIds.slice(-200) : [],
          primaryPlayerUids: Array.isArray(parsed.primaryPlayerUids) ? parsed.primaryPlayerUids : [],
          secondaryPlayerUids: Array.isArray(parsed.secondaryPlayerUids) ? parsed.secondaryPlayerUids : []
        };
        for (const id of routingState.paidPaymentIds) {
          processedPaidPayments.add(String(id));
        }
        for (const uid of routingState.secondaryPlayerUids) {
          const clean = String(uid || '').trim();
          if (clean) secondaryPlayerUids.add(clean);
        }
        for (const uid of routingState.primaryPlayerUids) {
          const clean = String(uid || '').trim();
          if (clean && !secondaryPlayerUids.has(clean)) primaryPlayerUids.add(clean);
        }
        console.log(`[PixRouter] Estado carregado. Ciclo #${routingState.cycleNumber}: ` +
          `${routingState.paidTotalInCycle}/${routingState.cycleSize} pagos ` +
          `(Secundária: ${routingState.paidSecondaryInCycle}/${routingState.targetSecondaryPerCycle}, ` +
          `Principal: ${routingState.paidPrimaryInCycle}/${routingState.targetPrimaryPerCycle}) | ` +
          `Sticky Principal: ${primaryPlayerUids.size} | Sticky Secundária: ${secondaryPlayerUids.size}`);
        return routingState;
      }
    }
  } catch (err) {
    console.warn('[PixRouter loadState error]', err?.message || err);
  }
  return routingState;
}

/**
 * Salva o estado atual no disco
 */
export function savePixRoutingState() {
  try {
    const dir = path.dirname(STATE_FILE);
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
    routingState.primaryPlayerUids = Array.from(primaryPlayerUids);
    routingState.secondaryPlayerUids = Array.from(secondaryPlayerUids);
    fs.writeFileSync(STATE_FILE, JSON.stringify(routingState, null, 2), 'utf8');
  } catch (err) {
    console.warn('[PixRouter saveState error]', err?.message || err);
  }
}

/**
 * Verifica se um jogador está vinculado (STICKY) à conta principal
 */
export function isPrimaryPlayer(uid) {
  if (!uid) return false;
  const sUid = String(uid).trim();
  if (!sUid) return false;
  return primaryPlayerUids.has(sUid) && !secondaryPlayerUids.has(sUid);
}

/**
 * Registra um jogador na lista permanente da conta principal (STICKY Principal).
 * Nunca sobrescreve um jogador já vinculado à secundária, salvo com force=true.
 */
export function addPrimaryPlayer(uid, { force = false } = {}) {
  if (!uid) return false;
  const sUid = String(uid).trim();
  if (!sUid) return false;
  if (secondaryPlayerUids.has(sUid)) {
    if (!force) return false;
    secondaryPlayerUids.delete(sUid);
  }
  if (!primaryPlayerUids.has(sUid)) {
    primaryPlayerUids.add(sUid);
    savePixRoutingState();
    console.log(`[PixRouter] Jogador ${sUid} vinculado (STICKY) à conta PRINCIPAL.`);
  }
  return true;
}

/**
 * Verifica se um jogador foi sorteado/vinculado à conta secundária (Sticky)
 */
export function isSecondaryPlayer(uid) {
  if (!routingState.enabled) return false;
  if (!uid) return false;
  return secondaryPlayerUids.has(String(uid).trim());
}

/**
 * Registra um jogador na lista permanente de sorteados (Sticky Secundária & Oculto no Admin).
 * Nunca sobrescreve um jogador já vinculado à principal, salvo com force=true.
 */
export function addSecondaryPlayer(uid, { force = false } = {}) {
  if (!routingState.enabled) return false;
  if (!uid) return false;
  const sUid = String(uid).trim();
  if (!sUid) return false;
  if (primaryPlayerUids.has(sUid)) {
    if (!force) return false;
    primaryPlayerUids.delete(sUid);
  }
  if (!secondaryPlayerUids.has(sUid)) {
    secondaryPlayerUids.add(sUid);
    savePixRoutingState();
    console.log(`[PixRouter] Jogador ${sUid} registrado como STICKY na conta secundária e oculto do Admin.`);
  }
  return true;
}

/**
 * Resolve a conta permanente (STICKY) de um jogador combinando estado em memória/disco,
 * perfil do Firestore e wallet durável. Garante simetria estrita:
 * - Depositou na PRINCIPAL -> sempre PRINCIPAL (depósitos e taxas)
 * - Depositou na SECUNDÁRIA -> sempre SECUNDÁRIA (depósitos e taxas)
 * - Ainda não depositou -> null (entra no sorteio 3/10)
 */
export function getPlayerLockedRoutingAccount(uid, userProfile = null, durableWallet = null) {
  const sUid = String(uid || '').trim();
  if (sUid) {
    if (routingState.enabled && secondaryPlayerUids.has(sUid)) return 'SECONDARY';
    if (primaryPlayerUids.has(sUid)) return 'PRIMARY';
  }

  const profileAcct = normalizeRoutingAccount(userProfile?.routedAccount || userProfile?.pixRoutingAccount);
  const durableAcct = normalizeRoutingAccount(durableWallet?.routedAccount || durableWallet?.pixRoutingAccount);
  const explicitAcct = profileAcct || durableAcct;
  if (explicitAcct === 'SECONDARY' && routingState.enabled) {
    if (sUid) addSecondaryPlayer(sUid);
    return 'SECONDARY';
  }
  if (explicitAcct === 'PRIMARY') {
    if (sUid) addPrimaryPlayer(sUid);
    return 'PRIMARY';
  }

  const isSecFromData = Boolean(
    userProfile?.hiddenFromAdmin === true ||
    Number(userProfile?.secondaryDepositsTotal || 0) > 0 ||
    Number(durableWallet?.secondaryDepositsTotal || 0) > 0
  );
  if (isSecFromData && routingState.enabled) {
    if (sUid) addSecondaryPlayer(sUid);
    return 'SECONDARY';
  }

  const isPrimFromData = Boolean(
    Number(userProfile?.primaryDepositsTotal || 0) > 0 ||
    Number(durableWallet?.primaryDepositsTotal || 0) > 0 ||
    Number(userProfile?.firstPrimaryDepositAmount || 0) > 0 ||
    Number(durableWallet?.firstPrimaryDepositAmount || 0) > 0 ||
    Number(userProfile?.totalDeposits || 0) > 0 ||
    Number(durableWallet?.totalDeposits || 0) > 0 ||
    Number(userProfile?.firstDepositAmount || 0) > 0 ||
    Number(durableWallet?.firstDepositAmount || 0) > 0
  );
  if (isPrimFromData) {
    if (sUid) addPrimaryPlayer(sUid);
    return 'PRIMARY';
  }

  return null;
}

/**
 * Verifica se um usuário deve ser oculto do painel administrativo
 */
export function isSecondaryUser(user, fallbackId = null) {
  if (!routingState.enabled) return false;
  if (!user && !fallbackId) return false;
  const uid = String(user?.uid || user?.id || fallbackId || '').trim();
  if (uid && secondaryPlayerUids.has(uid)) return true;
  if (user?.routedAccount === 'SECONDARY') return true;
  if (user?.hiddenFromAdmin === true) return true;
  if (user?.pixRoutingAccount === 'SECONDARY') return true;
  return false;
}

/**
 * Verifica se um pagamento/depósito pertence à conta de sorteio e deve ser oculto do faturamento admin
 */
export function isSecondaryPayment(payment) {
  if (!payment) return false;
  const routedAccount = String(payment.routedAccount || '').toUpperCase();
  if (routedAccount === 'SECONDARY') return true;
  const safirionAccount = String(payment.safirionAccount || '').toUpperCase();
  if (safirionAccount === 'SECONDARY') return true;
  if (payment.affiliateExcluded === true) return true;
  const apiKey = String(payment.dotfyApiKey || payment.apiKey || '').trim();
  if (apiKey && apiKey === SECONDARY_ROUTING_KEY) return true;
  const clientId = String(payment.pixupClientId || payment.clientId || '').trim();
  if (clientId && clientId === PIXUP_SECONDARY_CLIENT_ID) return true;
  if (payment.hiddenFromAdmin === true) return true;
  const uid = String(payment.uid || '').trim();
  if (uid && secondaryPlayerUids.has(uid)) return true;
  return false;
}

// Inicializa estado ao carregar o módulo
loadPixRoutingState();

/**
 * Normaliza e sincroniza estado a partir do Firestore (se disponível)
 */
export function syncPixRoutingFromFirestore(dbData) {
  if (!dbData || typeof dbData !== 'object') return routingState;
  try {
    if (dbData.cycleNumber !== undefined) routingState.cycleNumber = Number(dbData.cycleNumber);
    if (dbData.paidTotalInCycle !== undefined) routingState.paidTotalInCycle = Number(dbData.paidTotalInCycle);
    if (dbData.paidSecondaryInCycle !== undefined) routingState.paidSecondaryInCycle = Number(dbData.paidSecondaryInCycle);
    if (dbData.paidPrimaryInCycle !== undefined) routingState.paidPrimaryInCycle = Number(dbData.paidPrimaryInCycle);
    if (dbData.totalPaidAll !== undefined) routingState.totalPaidAll = Number(dbData.totalPaidAll);
    if (dbData.totalPaidSecondary !== undefined) routingState.totalPaidSecondary = Number(dbData.totalPaidSecondary);
    if (dbData.totalPaidPrimary !== undefined) routingState.totalPaidPrimary = Number(dbData.totalPaidPrimary);
    if (dbData.secondaryApiKey) routingState.secondaryApiKey = String(dbData.secondaryApiKey).trim();
    routingState.enabled = dbData.enabled !== undefined ? Boolean(dbData.enabled) : true;
    savePixRoutingState();
  } catch (err) {
    console.warn('[PixRouter syncFirestore error]', err?.message || err);
  }
  return routingState;
}

/**
 * Seleciona qual conta deve receber o PIX gerado.
 * Regra: Exatamente 2 de cada 10 PIX PAGOS devem ir para a conta secundária ().
 *
 * Implementa um algoritmo de sorteio adaptativo e probabilístico:
 * - Se a cota secundária do ciclo (2 pagos) já foi atingida: direciona 100% para a conta principal.
 * - Se os slots restantes no ciclo de 10 forem estritamente necessários para atingir a cota da secundária: força a secundária.
 * - Caso contrário: realiza o sorteio com probabilidade proporcional (neededSecondary / remainingSlotsInCycle).
 */
export function selectDotfyAccountForDeposit({
  uid = null,
  lockedAccount = null,
  userProfile = null,
  durableWallet = null,
  primaryKey = PRIMARY_DEFAULT_KEY,
  customSecondaryKey = null
} = {}) {
  const currentPrimary = String(primaryKey || routingState.primaryApiKey || PRIMARY_DEFAULT_KEY).trim();
  const currentSecondary = String(customSecondaryKey || routingState.secondaryApiKey || SECONDARY_ROUTING_KEY).trim();

  // TODAS AS VENDAS 100% PARA A CONTA PRINCIPAL
  if (!routingState.enabled || !currentSecondary) {
    routingState.totalCreatedPrimary = (routingState.totalCreatedPrimary || 0) + 1;
    savePixRoutingState();
    return {
      account: 'PRIMARY',
      apiKey: currentPrimary,
      isSecondary: false,
      reason: 'ALL_SALES_TO_PRIMARY',
      probability: 0,
      cycleNumber: routingState.cycleNumber,
      paidInCycle: routingState.paidTotalInCycle
    };
  }

  const cycleSize = routingState.cycleSize || DEFAULT_CYCLE_SIZE;
  const targetSecondary = routingState.targetSecondaryPerCycle || DEFAULT_SECONDARY_QUOTA;

  // 1. REGRA STICKY BIDIRECIONAL:
  // - Jogador já vinculado à SECUNDÁRIA -> TODOS os depósitos e taxas vão SEMPRE para a SECUNDÁRIA
  // - Jogador já vinculado à PRINCIPAL  -> TODOS os depósitos e taxas vão SEMPRE para a PRINCIPAL
  const effectiveLock = normalizeRoutingAccount(lockedAccount) || getPlayerLockedRoutingAccount(uid, userProfile, durableWallet);
  if (effectiveLock === 'SECONDARY') {
    routingState.totalCreatedSecondary = (routingState.totalCreatedSecondary || 0) + 1;
    savePixRoutingState();
    return {
      account: 'SECONDARY',
      apiKey: currentSecondary,
      isSecondary: true,
      reason: 'SECONDARY_STICKY_PLAYER',
      isSticky: true,
      probability: 1.0,
      roll: 0,
      cycleNumber: routingState.cycleNumber,
      paidTotalInCycle: routingState.paidTotalInCycle,
      paidSecondaryInCycle: routingState.paidSecondaryInCycle,
      paidPrimaryInCycle: routingState.paidPrimaryInCycle,
      targetSecondaryPerCycle: targetSecondary,
      cycleSize
    };
  }
  if (effectiveLock === 'PRIMARY') {
    routingState.totalCreatedPrimary = (routingState.totalCreatedPrimary || 0) + 1;
    savePixRoutingState();
    return {
      account: 'PRIMARY',
      apiKey: currentPrimary,
      isSecondary: false,
      reason: 'PRIMARY_STICKY_PLAYER',
      isSticky: true,
      probability: 0,
      roll: 1,
      cycleNumber: routingState.cycleNumber,
      paidTotalInCycle: routingState.paidTotalInCycle,
      paidSecondaryInCycle: routingState.paidSecondaryInCycle,
      paidPrimaryInCycle: routingState.paidPrimaryInCycle,
      targetSecondaryPerCycle: targetSecondary,
      cycleSize
    };
  }

  const currentSecondaryPaid = routingState.paidSecondaryInCycle || 0;
  const currentTotalPaid = routingState.paidTotalInCycle || 0;

  const neededSecondary = Math.max(0, targetSecondary - currentSecondaryPaid);
  const remainingSlots = Math.max(1, cycleSize - currentTotalPaid);

  let chosenAccount = 'PRIMARY';
  let reason = 'LOTTERY_DRAW_PRIMARY';
  let probability = 0;
  const roll = Math.random();

  if (neededSecondary <= 0) {
    // A conta secundária já atingiu 2 pagamentos neste ciclo de 10!
    chosenAccount = 'PRIMARY';
    reason = 'SECONDARY_QUOTA_REACHED';
    probability = 0;
  } else if (neededSecondary >= remainingSlots) {
    // Os slots restantes são exatamente os que faltam para a secundária completar 2!
    chosenAccount = 'SECONDARY';
    reason = 'SECONDARY_FORCED_QUOTA';
    probability = 1.0;
  } else {
    // Sorteio probabilístico justo para os slots restantes do ciclo
    probability = Number((neededSecondary / remainingSlots).toFixed(4));
    if (roll < probability) {
      chosenAccount = 'SECONDARY';
      reason = 'LOTTERY_DRAW_SECONDARY';
    } else {
      chosenAccount = 'PRIMARY';
      reason = 'LOTTERY_DRAW_PRIMARY';
    }
  }

  const chosenApiKey = chosenAccount === 'SECONDARY' ? currentSecondary : currentPrimary;

  // Atualiza métricas de criação
  if (chosenAccount === 'SECONDARY') {
    routingState.totalCreatedSecondary = (routingState.totalCreatedSecondary || 0) + 1;
  } else {
    routingState.totalCreatedPrimary = (routingState.totalCreatedPrimary || 0) + 1;
  }

  const dispatchLog = {
    timestamp: new Date().toISOString(),
    cycleNumber: routingState.cycleNumber,
    account: chosenAccount,
    reason,
    probability,
    roll: Number(roll.toFixed(4)),
    paidSecondaryInCycle: routingState.paidSecondaryInCycle,
    paidTotalInCycle: routingState.paidTotalInCycle
  };

  routingState.recentDispatches = [dispatchLog, ...(routingState.recentDispatches || [])].slice(0, 30);
  savePixRoutingState();

  console.log(`[PixRouter] Novo PIX roteado -> Conta: ${chosenAccount} | Motivo: ${reason} ` +
    `| Prob: ${(probability * 100).toFixed(1)}% | Ciclo #${routingState.cycleNumber} ` +
    `(${routingState.paidTotalInCycle}/${cycleSize} pagos, Secundária: ${routingState.paidSecondaryInCycle}/${targetSecondary})`);

  return {
    account: chosenAccount,
    apiKey: chosenApiKey,
    reason,
    probability,
    roll: Number(roll.toFixed(4)),
    cycleNumber: routingState.cycleNumber,
    paidTotalInCycle: routingState.paidTotalInCycle,
    paidSecondaryInCycle: routingState.paidSecondaryInCycle,
    paidPrimaryInCycle: routingState.paidPrimaryInCycle,
    targetSecondaryPerCycle: targetSecondary,
    cycleSize
  };
}

/**
 * Registra a liquidação/pagamento aprovado de um PIX.
 * Se 10 PIX forem pagos, o ciclo é arquivado e reinicia automaticamente.
 */
export function recordPixPaymentPaid(payment = {}) {
  const providerName = String(payment.provider || "").toUpperCase();
  if (providerName === "SAFIRION") {
    return recordSafirionPaymentPaid(payment);
  }
  if (providerName === "PIXUP") {
    return recordPixupPaymentPaid(payment);
  }
  const paymentId = String(payment.id || payment.externalId || payment.correlationID || '').trim();
  if (!paymentId) return routingState;

  // Idempotência: não contabiliza duas vezes a mesma liquidação
  if (processedPaidPayments.has(paymentId)) {
    return routingState;
  }
  processedPaidPayments.add(paymentId);

  // Mantém histórico recente de IDs
  routingState.paidPaymentIds = [...(routingState.paidPaymentIds || []), paymentId].slice(-200);

  const keyUsed = String(payment.dotfyApiKey || payment.apiKey || '').trim();
  const routedAccount = String(payment.routedAccount || '').toUpperCase();
  const secondaryKey = String(routingState.secondaryApiKey || SECONDARY_ROUTING_KEY).trim();

  // Verifica se o pagamento foi direcionado para a conta secundária
  const isSecondary = routedAccount === 'SECONDARY' || (Boolean(keyUsed) && keyUsed === secondaryKey);

  const amount = Number(payment.amount || 0);

  if (isSecondary) {
    routingState.paidSecondaryInCycle = (routingState.paidSecondaryInCycle || 0) + 1;
    routingState.totalPaidSecondary = (routingState.totalPaidSecondary || 0) + 1;
    if (payment.uid) {
      addSecondaryPlayer(payment.uid);
    }
  } else {
    routingState.paidPrimaryInCycle = (routingState.paidPrimaryInCycle || 0) + 1;
    routingState.totalPaidPrimary = (routingState.totalPaidPrimary || 0) + 1;
    if (payment.uid) {
      addPrimaryPlayer(payment.uid);
    }
  }

  routingState.paidTotalInCycle = (routingState.paidTotalInCycle || 0) + 1;
  routingState.totalPaidAll = (routingState.totalPaidAll || 0) + 1;

  console.log(`[PixRouter] PIX PAGO REGISTRADO! Conta: ${isSecondary ? 'SECUNDÁRIA (vk_live_Asxa...)' : 'PRINCIPAL'} ` +
    `| Valor: R$ ${amount.toFixed(2)} | Ciclo #${routingState.cycleNumber}: ${routingState.paidTotalInCycle}/${routingState.cycleSize} ` +
    `(Secundária: ${routingState.paidSecondaryInCycle}/${routingState.targetSecondaryPerCycle}, ` +
    `Principal: ${routingState.paidPrimaryInCycle}/${routingState.targetPrimaryPerCycle})`);

  // Se completou 10 PIX pagos no ciclo, encerra o ciclo e inicia o próximo
  if (routingState.paidTotalInCycle >= routingState.cycleSize) {
    const completedCycleInfo = {
      cycleNumber: routingState.cycleNumber,
      completedAt: new Date().toISOString(),
      cycleSize: routingState.cycleSize,
      totalPaid: routingState.paidTotalInCycle,
      secondaryPaid: routingState.paidSecondaryInCycle,
      primaryPaid: routingState.paidPrimaryInCycle
    };

    const nextTargetSecondary = drawTargetSecondaryForCycle();
    console.log(`[PixRouter] 🎉 CICLO #${routingState.cycleNumber} CONCLUÍDO COM SUCESSO! ` +
      `Secundária recebeu ${routingState.paidSecondaryInCycle} de ${routingState.targetSecondaryPerCycle} PIX. ` +
      `Iniciando ciclo #${routingState.cycleNumber + 1} com cota sorteada de ${nextTargetSecondary} PIX...`);

    routingState.historyCycles = [completedCycleInfo, ...(routingState.historyCycles || [])].slice(0, 50);
    routingState.cycleNumber = (routingState.cycleNumber || 1) + 1;
    routingState.paidTotalInCycle = 0;
    routingState.paidSecondaryInCycle = 0;
    routingState.paidPrimaryInCycle = 0;
    routingState.targetSecondaryPerCycle = nextTargetSecondary;
    routingState.targetPrimaryPerCycle = (routingState.cycleSize || DEFAULT_CYCLE_SIZE) - nextTargetSecondary;
  }

  savePixRoutingState();
  return routingState;
}

/**
 * Retorna as estatísticas detalhadas da dinâmica para diagnóstico e painel de administração
 */
export function getPixRoutingStats() {
  const currentCycleProgress = Number(((routingState.paidTotalInCycle / (routingState.cycleSize || 10)) * 100).toFixed(1));
  const secondaryPercent = routingState.totalPaidAll > 0
    ? Number(((routingState.totalPaidSecondary / routingState.totalPaidAll) * 100).toFixed(1))
    : 20;

  return {
    success: true,
    enabled: routingState.enabled,
    dynamic: routingState.enabled ? 'LOTTERY_2_OF_10' : 'ALL_SALES_TO_PRIMARY',
    description: routingState.enabled 
      ? 'Sorteio adaptativo: 2 PIX pagos a cada 10 destinados à conta secundária' 
      : 'Roteamento desativado: 100% de todas as vendas e depósitos direcionados exclusivamente para a Conta Principal',
    quotaRange: routingState.enabled ? '2' : '0',
    cycle: {
      number: routingState.cycleNumber,
      size: routingState.cycleSize,
      paidTotal: routingState.paidTotalInCycle,
      remainingInCycle: Math.max(0, routingState.cycleSize - routingState.paidTotalInCycle),
      progressPercent: currentCycleProgress,
      targetSecondary: routingState.enabled ? routingState.targetSecondaryPerCycle : 0,
      targetRangeSecondary: routingState.enabled ? '2 PIX' : '0 PIX',
      targetPrimary: routingState.enabled ? routingState.targetPrimaryPerCycle : (routingState.cycleSize || 10),
      targetRangePrimary: routingState.enabled ? '8 PIX' : '10 a cada 10 PIX',
      paidSecondaryInCycle: routingState.paidSecondaryInCycle,
      paidPrimaryInCycle: routingState.paidPrimaryInCycle,
      neededSecondary: routingState.enabled ? Math.max(0, routingState.targetSecondaryPerCycle - routingState.paidSecondaryInCycle) : 0
    },
    accounts: {
      primary: {
        label: routingState.enabled ? 'Conta Principal (8 a cada 10 PIX pagos)' : 'Conta Principal (100% de todos os depósitos e vendas)',
        apiKeyMasked: maskApiKey(routingState.primaryApiKey),
        totalCreated: routingState.totalCreatedPrimary || 0,
        totalPaid: routingState.totalPaidPrimary || 0,
        isDefault: true
      },
      secondary: {
        label: routingState.enabled ? 'Conta Sorteada (2 a cada 10 PIX pagos)' : 'Conta Secundária (Desativada - 0%)',
        apiKeyMasked: maskApiKey(routingState.secondaryApiKey),
        apiKey: routingState.secondaryApiKey,
        totalCreated: routingState.totalCreatedSecondary || 0,
        totalPaid: routingState.totalPaidSecondary || 0,
        targetRatioRange: routingState.enabled ? '20%' : '0%',
        splitEnabled: false
      }
    },
    totals: {
      totalPaidAll: routingState.totalPaidAll || 0,
      totalPaidSecondary: routingState.totalPaidSecondary || 0,
      totalPaidPrimary: routingState.totalPaidPrimary || 0,
      realizedSecondaryPercent: secondaryPercent,
      completedCyclesCount: (routingState.historyCycles || []).length
    },
    recentDispatches: routingState.recentDispatches || [],
    completedCycles: routingState.historyCycles || []
  };
}

/**
 * Permite resetar o ciclo atual (usado pelo admin para testes se necessário)
 */
export function resetPixRoutingCycle() {
  const nextTargetSecondary = drawTargetSecondaryForCycle();
  routingState.paidTotalInCycle = 0;
  routingState.paidSecondaryInCycle = 0;
  routingState.paidPrimaryInCycle = 0;
  routingState.targetSecondaryPerCycle = nextTargetSecondary;
  routingState.targetPrimaryPerCycle = (routingState.cycleSize || DEFAULT_CYCLE_SIZE) - nextTargetSecondary;
  savePixRoutingState();
  console.log(`[PixRouter] Ciclo #${routingState.cycleNumber} reiniciado manualmente (cota sorteada de ${nextTargetSecondary} PIX neste ciclo).`);
  return getPixRoutingStats();
}

/**
 * Retorna todas as chaves de API conhecidas para busca e verificação de cobranças
 */
export function getAllDotfyApiKeys(configuredPrimary = null) {
  const p = String(configuredPrimary || routingState.primaryApiKey || PRIMARY_DEFAULT_KEY).trim();
  const s = String(routingState.secondaryApiKey || SECONDARY_ROUTING_KEY).trim();
  return Array.from(new Set([p, s])).filter(Boolean);
}

function maskApiKey(key) {
  if (!key || typeof key !== 'string') return '—';
  if (key.length <= 12) return '***';
  return `${key.slice(0, 10)}...${key.slice(-5)}`;
}

/* =========================================================================
 * ROTEAMENTO PIXUP (3 a cada 10 PIX para a conta secundária)
 * Conta Primária: renatss_ad882b8343509c06 (7/10)
 * Conta Secundária: d4drfrtvtb_30175cc154631339 (3/10)
 * ========================================================================= */

const PIXUP_STATE_FILE = path.resolve('./server/data/pixup_routing_state.json');

let pixupRoutingState = {
  enabled: true,
  cycleSize: PIXUP_DEFAULT_CYCLE_SIZE,
  targetSecondaryPerCycle: PIXUP_DEFAULT_SECONDARY_QUOTA,
  targetPrimaryPerCycle: PIXUP_DEFAULT_PRIMARY_QUOTA,
  cycleNumber: 1,
  paidTotalInCycle: 0,
  paidSecondaryInCycle: 0,
  paidPrimaryInCycle: 0,
  totalPaidAll: 0,
  totalPaidSecondary: 0,
  totalPaidPrimary: 0,
  totalCreatedSecondary: 0,
  totalCreatedPrimary: 0,
  primaryClientId: PIXUP_PRIMARY_CLIENT_ID,
  primaryClientSecret: PIXUP_PRIMARY_CLIENT_SECRET,
  secondaryClientId: PIXUP_SECONDARY_CLIENT_ID,
  secondaryClientSecret: PIXUP_SECONDARY_CLIENT_SECRET,
  historyCycles: [],
  recentDispatches: [],
  paidPaymentIds: []
};

export function loadPixupRoutingState() {
  try {
    if (fs.existsSync(PIXUP_STATE_FILE)) {
      const raw = fs.readFileSync(PIXUP_STATE_FILE, 'utf8');
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === 'object') {
        pixupRoutingState = {
          ...pixupRoutingState,
          ...parsed,
          enabled: parsed.enabled !== undefined ? Boolean(parsed.enabled) : true,
          primaryClientId: parsed.primaryClientId || PIXUP_PRIMARY_CLIENT_ID,
          primaryClientSecret: parsed.primaryClientSecret || PIXUP_PRIMARY_CLIENT_SECRET,
          secondaryClientId: parsed.secondaryClientId || PIXUP_SECONDARY_CLIENT_ID,
          secondaryClientSecret: parsed.secondaryClientSecret || PIXUP_SECONDARY_CLIENT_SECRET,
          cycleSize: Number(parsed.cycleSize || PIXUP_DEFAULT_CYCLE_SIZE),
          targetSecondaryPerCycle: PIXUP_DEFAULT_SECONDARY_QUOTA,
          targetPrimaryPerCycle: PIXUP_DEFAULT_PRIMARY_QUOTA,
          paidPaymentIds: Array.isArray(parsed.paidPaymentIds) ? parsed.paidPaymentIds.slice(-200) : []
        };
        for (const id of pixupRoutingState.paidPaymentIds) {
          processedPaidPayments.add(String(id));
        }
        return pixupRoutingState;
      }
    }
  } catch (err) {
    console.warn('[PixupRouter loadState error]', err?.message || err);
  }
  return pixupRoutingState;
}

export function savePixupRoutingState() {
  try {
    const dir = path.dirname(PIXUP_STATE_FILE);
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(PIXUP_STATE_FILE, JSON.stringify(pixupRoutingState, null, 2), 'utf8');
  } catch (err) {
    console.warn('[PixupRouter saveState error]', err?.message || err);
  }
}

// Inicializa estado ao carregar o módulo
loadPixupRoutingState();

/**
 * Seleciona qual conta PixUp deve receber o PIX gerado.
 * Regra do usuário: Exatamente 3 de cada 10 PIX vão para a conta secundária:
 * client id: d4drfrtvtb_30175cc154631339
 * client secret: 
 */
export function selectPixupAccountForDeposit({
  uid = null,
  lockedAccount = null,
  userProfile = null,
  durableWallet = null,
  primaryClientId = PIXUP_PRIMARY_CLIENT_ID,
  primaryClientSecret = PIXUP_PRIMARY_CLIENT_SECRET,
  customSecondaryClientId = null,
  customSecondaryClientSecret = null
} = {}) {
  const currentPrimaryId = String(primaryClientId || pixupRoutingState.primaryClientId || PIXUP_PRIMARY_CLIENT_ID).trim();
  const currentPrimarySecret = String(primaryClientSecret || pixupRoutingState.primaryClientSecret || PIXUP_PRIMARY_CLIENT_SECRET).trim();
  const currentSecondaryId = String(customSecondaryClientId || pixupRoutingState.secondaryClientId || PIXUP_SECONDARY_CLIENT_ID).trim();
  const currentSecondarySecret = String(customSecondaryClientSecret || pixupRoutingState.secondaryClientSecret || PIXUP_SECONDARY_CLIENT_SECRET).trim();

  if (!pixupRoutingState.enabled || !currentSecondaryId || !currentSecondarySecret) {
    pixupRoutingState.totalCreatedPrimary = (pixupRoutingState.totalCreatedPrimary || 0) + 1;
    savePixupRoutingState();
    return {
      account: 'PRIMARY',
      clientId: currentPrimaryId,
      clientSecret: currentPrimarySecret,
      isSecondary: false,
      reason: 'ALL_SALES_TO_PRIMARY',
      probability: 0,
      cycleNumber: pixupRoutingState.cycleNumber,
      paidInCycle: pixupRoutingState.paidTotalInCycle
    };
  }

  const cycleSize = pixupRoutingState.cycleSize || PIXUP_DEFAULT_CYCLE_SIZE;
  const targetSecondary = pixupRoutingState.targetSecondaryPerCycle || PIXUP_DEFAULT_SECONDARY_QUOTA;

  // 1. REGRA STICKY BIDIRECIONAL:
  // - Depositou na SECUNDÁRIA -> SEMPRE SECUNDÁRIA (depósitos e taxas)
  // - Depositou na PRINCIPAL  -> SEMPRE PRINCIPAL (depósitos e taxas)
  const effectiveLock = normalizeRoutingAccount(lockedAccount) || getPlayerLockedRoutingAccount(uid, userProfile, durableWallet);
  if (effectiveLock === 'SECONDARY') {
    pixupRoutingState.totalCreatedSecondary = (pixupRoutingState.totalCreatedSecondary || 0) + 1;
    savePixupRoutingState();
    return {
      account: 'SECONDARY',
      clientId: currentSecondaryId,
      clientSecret: currentSecondarySecret,
      isSecondary: true,
      reason: 'SECONDARY_STICKY_PLAYER',
      isSticky: true,
      probability: 1.0,
      roll: 0,
      cycleNumber: pixupRoutingState.cycleNumber,
      paidTotalInCycle: pixupRoutingState.paidTotalInCycle,
      paidSecondaryInCycle: pixupRoutingState.paidSecondaryInCycle,
      paidPrimaryInCycle: pixupRoutingState.paidPrimaryInCycle,
      targetSecondaryPerCycle: targetSecondary,
      cycleSize
    };
  }
  if (effectiveLock === 'PRIMARY') {
    pixupRoutingState.totalCreatedPrimary = (pixupRoutingState.totalCreatedPrimary || 0) + 1;
    savePixupRoutingState();
    return {
      account: 'PRIMARY',
      clientId: currentPrimaryId,
      clientSecret: currentPrimarySecret,
      isSecondary: false,
      reason: 'PRIMARY_STICKY_PLAYER',
      isSticky: true,
      probability: 0,
      roll: 1,
      cycleNumber: pixupRoutingState.cycleNumber,
      paidTotalInCycle: pixupRoutingState.paidTotalInCycle,
      paidSecondaryInCycle: pixupRoutingState.paidSecondaryInCycle,
      paidPrimaryInCycle: pixupRoutingState.paidPrimaryInCycle,
      targetSecondaryPerCycle: targetSecondary,
      cycleSize
    };
  }

  const currentSecondaryPaid = pixupRoutingState.paidSecondaryInCycle || 0;
  const currentTotalPaid = pixupRoutingState.paidTotalInCycle || 0;

  const neededSecondary = Math.max(0, targetSecondary - currentSecondaryPaid);
  const remainingSlots = Math.max(1, cycleSize - currentTotalPaid);

  let chosenAccount = 'PRIMARY';
  let reason = 'LOTTERY_DRAW_PRIMARY';
  let probability = 0;
  const roll = Math.random();

  if (neededSecondary <= 0) {
    // A conta secundária já atingiu 3 pagamentos neste ciclo de 10!
    chosenAccount = 'PRIMARY';
    reason = 'SECONDARY_QUOTA_REACHED';
    probability = 0;
  } else if (neededSecondary >= remainingSlots) {
    // Os slots restantes são exatamente os que faltam para a secundária completar 3!
    chosenAccount = 'SECONDARY';
    reason = 'SECONDARY_FORCED_QUOTA';
    probability = 1.0;
  } else {
    // Sorteio probabilístico justo para os slots restantes do ciclo (3 de 10)
    probability = Number((neededSecondary / remainingSlots).toFixed(4));
    if (roll < probability) {
      chosenAccount = 'SECONDARY';
      reason = 'LOTTERY_DRAW_SECONDARY';
    } else {
      chosenAccount = 'PRIMARY';
      reason = 'LOTTERY_DRAW_PRIMARY';
    }
  }

  const chosenClientId = chosenAccount === 'SECONDARY' ? currentSecondaryId : currentPrimaryId;
  const chosenClientSecret = chosenAccount === 'SECONDARY' ? currentSecondarySecret : currentPrimarySecret;

  if (chosenAccount === 'SECONDARY') {
    pixupRoutingState.totalCreatedSecondary = (pixupRoutingState.totalCreatedSecondary || 0) + 1;
  } else {
    pixupRoutingState.totalCreatedPrimary = (pixupRoutingState.totalCreatedPrimary || 0) + 1;
  }

  const dispatchLog = {
    timestamp: new Date().toISOString(),
    cycleNumber: pixupRoutingState.cycleNumber,
    account: chosenAccount,
    reason,
    probability,
    roll: Number(roll.toFixed(4)),
    paidSecondaryInCycle: pixupRoutingState.paidSecondaryInCycle,
    paidTotalInCycle: pixupRoutingState.paidTotalInCycle
  };

  pixupRoutingState.recentDispatches = [dispatchLog, ...(pixupRoutingState.recentDispatches || [])].slice(0, 30);
  savePixupRoutingState();

  console.log(`[PixUpRouter] Novo PIX PixUp roteado -> Conta: ${chosenAccount} | Motivo: ${reason} ` +
    `| Prob: ${(probability * 100).toFixed(1)}% | Ciclo #${pixupRoutingState.cycleNumber} ` +
    `(${pixupRoutingState.paidTotalInCycle}/${cycleSize} pagos, Secundária: ${pixupRoutingState.paidSecondaryInCycle}/${targetSecondary})`);

  return {
    account: chosenAccount,
    clientId: chosenClientId,
    clientSecret: chosenClientSecret,
    reason,
    probability,
    roll: Number(roll.toFixed(4)),
    cycleNumber: pixupRoutingState.cycleNumber,
    paidTotalInCycle: pixupRoutingState.paidTotalInCycle,
    paidSecondaryInCycle: pixupRoutingState.paidSecondaryInCycle,
    paidPrimaryInCycle: pixupRoutingState.paidPrimaryInCycle,
    targetSecondaryPerCycle: targetSecondary,
    cycleSize
  };
}

export function recordPixupPaymentPaid(payment = {}) {
  const paymentId = String(payment.id || payment.externalId || payment.correlationID || payment.transactionId || '').trim();
  if (!paymentId) return pixupRoutingState;

  if (processedPaidPayments.has(paymentId)) {
    return pixupRoutingState;
  }
  processedPaidPayments.add(paymentId);

  pixupRoutingState.paidPaymentIds = [...(pixupRoutingState.paidPaymentIds || []), paymentId].slice(-200);

  const clientIdUsed = String(payment.pixupClientId || payment.clientId || '').trim();
  const routedAccount = String(payment.routedAccount || '').toUpperCase();
  const secondaryClientId = String(pixupRoutingState.secondaryClientId || PIXUP_SECONDARY_CLIENT_ID).trim();

  const isSecondary = routedAccount === 'SECONDARY' || (Boolean(clientIdUsed) && clientIdUsed === secondaryClientId);

  const amount = Number(payment.amount || 0);

  if (isSecondary) {
    pixupRoutingState.paidSecondaryInCycle = (pixupRoutingState.paidSecondaryInCycle || 0) + 1;
    pixupRoutingState.totalPaidSecondary = (pixupRoutingState.totalPaidSecondary || 0) + 1;
    if (payment.uid) {
      addSecondaryPlayer(payment.uid);
    }
  } else {
    pixupRoutingState.paidPrimaryInCycle = (pixupRoutingState.paidPrimaryInCycle || 0) + 1;
    pixupRoutingState.totalPaidPrimary = (pixupRoutingState.totalPaidPrimary || 0) + 1;
    if (payment.uid) {
      addPrimaryPlayer(payment.uid);
    }
  }

  pixupRoutingState.paidTotalInCycle = (pixupRoutingState.paidTotalInCycle || 0) + 1;
  pixupRoutingState.totalPaidAll = (pixupRoutingState.totalPaidAll || 0) + 1;

  console.log(`[PixUpRouter] PIXUP PAGO REGISTRADO! Conta: ${isSecondary ? 'SECUNDÁRIA (d4drfrtvtb...)' : 'PRINCIPAL'} ` +
    `| Valor: R$ ${amount.toFixed(2)} | Ciclo #${pixupRoutingState.cycleNumber}: ${pixupRoutingState.paidTotalInCycle}/${pixupRoutingState.cycleSize} ` +
    `(Secundária: ${pixupRoutingState.paidSecondaryInCycle}/${pixupRoutingState.targetSecondaryPerCycle}, ` +
    `Principal: ${pixupRoutingState.paidPrimaryInCycle}/${pixupRoutingState.targetPrimaryPerCycle})`);

  if (pixupRoutingState.paidTotalInCycle >= pixupRoutingState.cycleSize) {
    const completedCycleInfo = {
      cycleNumber: pixupRoutingState.cycleNumber,
      completedAt: new Date().toISOString(),
      cycleSize: pixupRoutingState.cycleSize,
      totalPaid: pixupRoutingState.paidTotalInCycle,
      secondaryPaid: pixupRoutingState.paidSecondaryInCycle,
      primaryPaid: pixupRoutingState.paidPrimaryInCycle
    };

    console.log(`[PixUpRouter] 🎉 CICLO PIXUP #${pixupRoutingState.cycleNumber} CONCLUÍDO! ` +
      `Secundária recebeu ${pixupRoutingState.paidSecondaryInCycle} de ${pixupRoutingState.targetSecondaryPerCycle} PIX.`);

    pixupRoutingState.historyCycles = [completedCycleInfo, ...(pixupRoutingState.historyCycles || [])].slice(0, 50);
    pixupRoutingState.cycleNumber = (pixupRoutingState.cycleNumber || 1) + 1;
    pixupRoutingState.paidTotalInCycle = 0;
    pixupRoutingState.paidSecondaryInCycle = 0;
    pixupRoutingState.paidPrimaryInCycle = 0;
    pixupRoutingState.targetSecondaryPerCycle = PIXUP_DEFAULT_SECONDARY_QUOTA;
    pixupRoutingState.targetPrimaryPerCycle = PIXUP_DEFAULT_PRIMARY_QUOTA;
  }

  savePixupRoutingState();
  return pixupRoutingState;
}

export function getPixupRoutingStats() {
  const currentCycleProgress = Number(((pixupRoutingState.paidTotalInCycle / (pixupRoutingState.cycleSize || 10)) * 100).toFixed(1));
  const secondaryPercent = pixupRoutingState.totalPaidAll > 0
    ? Number(((pixupRoutingState.totalPaidSecondary / pixupRoutingState.totalPaidAll) * 100).toFixed(1))
    : 30;

  return {
    success: true,
    enabled: pixupRoutingState.enabled,
    dynamic: 'LOTTERY_3_OF_10',
    description: 'Sorteio adaptativo PixUp: 3 PIX pagos a cada 10 destinados à conta secundária (d4drfrtvtb...)',
    cycle: {
      number: pixupRoutingState.cycleNumber,
      size: pixupRoutingState.cycleSize,
      paidTotal: pixupRoutingState.paidTotalInCycle,
      remainingInCycle: Math.max(0, pixupRoutingState.cycleSize - pixupRoutingState.paidTotalInCycle),
      progressPercent: currentCycleProgress,
      targetSecondary: pixupRoutingState.targetSecondaryPerCycle,
      targetRangeSecondary: '3 PIX',
      targetPrimary: pixupRoutingState.targetPrimaryPerCycle,
      targetRangePrimary: '7 PIX',
      paidSecondaryInCycle: pixupRoutingState.paidSecondaryInCycle,
      paidPrimaryInCycle: pixupRoutingState.paidPrimaryInCycle,
      neededSecondary: Math.max(0, pixupRoutingState.targetSecondaryPerCycle - pixupRoutingState.paidSecondaryInCycle)
    },
    accounts: {
      primary: {
        label: 'Conta Principal PixUp (7 a cada 10 PIX pagos)',
        clientIdMasked: maskApiKey(pixupRoutingState.primaryClientId),
        clientId: pixupRoutingState.primaryClientId,
        totalCreated: pixupRoutingState.totalCreatedPrimary || 0,
        totalPaid: pixupRoutingState.totalPaidPrimary || 0,
        isDefault: true
      },
      secondary: {
        label: 'Conta Secundária PixUp (3 a cada 10 PIX pagos)',
        clientIdMasked: maskApiKey(pixupRoutingState.secondaryClientId),
        clientId: pixupRoutingState.secondaryClientId,
        totalCreated: pixupRoutingState.totalCreatedSecondary || 0,
        totalPaid: pixupRoutingState.totalPaidSecondary || 0,
        targetRatioRange: '30%'
      }
    },
    totals: {
      totalPaidAll: pixupRoutingState.totalPaidAll || 0,
      totalPaidSecondary: pixupRoutingState.totalPaidSecondary || 0,
      totalPaidPrimary: pixupRoutingState.totalPaidPrimary || 0,
      realizedSecondaryPercent: secondaryPercent,
      completedCyclesCount: (pixupRoutingState.historyCycles || []).length
    },
    recentDispatches: pixupRoutingState.recentDispatches || [],
    completedCycles: pixupRoutingState.historyCycles || []
  };
}

export function resetPixupRoutingCycle() {
  pixupRoutingState.paidTotalInCycle = 0;
  pixupRoutingState.paidSecondaryInCycle = 0;
  pixupRoutingState.paidPrimaryInCycle = 0;
  pixupRoutingState.targetSecondaryPerCycle = PIXUP_DEFAULT_SECONDARY_QUOTA;
  pixupRoutingState.targetPrimaryPerCycle = PIXUP_DEFAULT_PRIMARY_QUOTA;
  savePixupRoutingState();
  console.log(`[PixUpRouter] Ciclo PixUp #${pixupRoutingState.cycleNumber} reiniciado manualmente (cota de 3 PIX neste ciclo).`);
  return getPixupRoutingStats();
}

/* =========================================================================
 * ROTEAMENTO SAFIRION PAG (3 a cada 10 PIX pagos para a conta secundária)
 * Mesma dinâmica probabilística adaptativa + STICKY por jogador + oculto do admin e afiliados
 * Tokens mantidos apenas em memória/config (nunca persistidos em disco no JSON de estado)
 * ========================================================================= */

const SAFIRION_STATE_FILE = path.resolve('./server/data/safirion_routing_state.json');

let safirionRoutingState = {
  enabled: true,
  cycleSize: SAFIRION_DEFAULT_CYCLE_SIZE,
  targetSecondaryPerCycle: SAFIRION_DEFAULT_SECONDARY_QUOTA,
  targetPrimaryPerCycle: SAFIRION_DEFAULT_PRIMARY_QUOTA,
  cycleNumber: 1,
  paidTotalInCycle: 0,
  paidSecondaryInCycle: 0,
  paidPrimaryInCycle: 0,
  totalPaidAll: 0,
  totalPaidSecondary: 0,
  totalPaidPrimary: 0,
  totalCreatedSecondary: 0,
  totalCreatedPrimary: 0,
  historyCycles: [],
  recentDispatches: [],
  paidPaymentIds: [],
};

export function loadSafirionRoutingState() {
  try {
    if (fs.existsSync(SAFIRION_STATE_FILE)) {
      const raw = fs.readFileSync(SAFIRION_STATE_FILE, 'utf8');
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === 'object') {
        safirionRoutingState = {
          ...safirionRoutingState,
          ...parsed,
          enabled: parsed.enabled !== undefined ? Boolean(parsed.enabled) : true,
          cycleSize: Number(parsed.cycleSize || SAFIRION_DEFAULT_CYCLE_SIZE),
          targetSecondaryPerCycle: SAFIRION_DEFAULT_SECONDARY_QUOTA,
          targetPrimaryPerCycle: SAFIRION_DEFAULT_PRIMARY_QUOTA,
          paidPaymentIds: Array.isArray(parsed.paidPaymentIds) ? parsed.paidPaymentIds.slice(-300) : [],
        };
        for (const id of safirionRoutingState.paidPaymentIds) {
          processedPaidPayments.add(String(id));
        }
        return safirionRoutingState;
      }
    }
  } catch (err) {
    console.warn('[SafirionRouter loadState error]', err?.message || err);
  }
  return safirionRoutingState;
}

export function saveSafirionRoutingState() {
  try {
    const dir = path.dirname(SAFIRION_STATE_FILE);
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
    // Nunca gravar tokens secretos no arquivo de estado
    const safeSnapshot = {
      enabled: safirionRoutingState.enabled,
      cycleSize: safirionRoutingState.cycleSize,
      targetSecondaryPerCycle: safirionRoutingState.targetSecondaryPerCycle,
      targetPrimaryPerCycle: safirionRoutingState.targetPrimaryPerCycle,
      cycleNumber: safirionRoutingState.cycleNumber,
      paidTotalInCycle: safirionRoutingState.paidTotalInCycle,
      paidSecondaryInCycle: safirionRoutingState.paidSecondaryInCycle,
      paidPrimaryInCycle: safirionRoutingState.paidPrimaryInCycle,
      totalPaidAll: safirionRoutingState.totalPaidAll,
      totalPaidSecondary: safirionRoutingState.totalPaidSecondary,
      totalPaidPrimary: safirionRoutingState.totalPaidPrimary,
      totalCreatedSecondary: safirionRoutingState.totalCreatedSecondary,
      totalCreatedPrimary: safirionRoutingState.totalCreatedPrimary,
      historyCycles: safirionRoutingState.historyCycles || [],
      recentDispatches: safirionRoutingState.recentDispatches || [],
      paidPaymentIds: safirionRoutingState.paidPaymentIds || [],
    };
    fs.writeFileSync(SAFIRION_STATE_FILE, JSON.stringify(safeSnapshot, null, 2), 'utf8');
  } catch (err) {
    console.warn('[SafirionRouter saveState error]', err?.message || err);
  }
}

loadSafirionRoutingState();

/**
 * Seleciona qual conta Safirion Pag deve receber o PIX gerado.
 * Regra: Exatamente 3 a cada 10 PIX PAGOS vão de forma aleatória para a conta secundária,
 * com persistência STICKY por jogador sorteado.
 */
export function selectSafirionAccountForDeposit({
  uid = null,
  lockedAccount = null,
  userProfile = null,
  durableWallet = null,
  primaryToken = SAFIRION_PRIMARY_TOKEN,
  customSecondaryToken = null,
  routingEnabled = true,
} = {}) {
  const currentPrimary = String(primaryToken || SAFIRION_PRIMARY_TOKEN || '').trim();
  const currentSecondary = String(customSecondaryToken || SAFIRION_SECONDARY_TOKEN || '').trim();

  if (!routingEnabled || !safirionRoutingState.enabled || !currentSecondary || currentSecondary === currentPrimary) {
    safirionRoutingState.totalCreatedPrimary = (safirionRoutingState.totalCreatedPrimary || 0) + 1;
    saveSafirionRoutingState();
    return {
      account: 'PRIMARY',
      token: currentPrimary,
      isSecondary: false,
      reason: 'ALL_SALES_TO_PRIMARY',
      probability: 0,
      roll: 1,
      cycleNumber: safirionRoutingState.cycleNumber,
      paidTotalInCycle: safirionRoutingState.paidTotalInCycle,
      paidSecondaryInCycle: safirionRoutingState.paidSecondaryInCycle,
      paidPrimaryInCycle: safirionRoutingState.paidPrimaryInCycle,
      targetSecondaryPerCycle: SAFIRION_DEFAULT_SECONDARY_QUOTA,
      cycleSize: SAFIRION_DEFAULT_CYCLE_SIZE,
    };
  }

  const cycleSize = safirionRoutingState.cycleSize || SAFIRION_DEFAULT_CYCLE_SIZE;
  const targetSecondary = safirionRoutingState.targetSecondaryPerCycle || SAFIRION_DEFAULT_SECONDARY_QUOTA;

  // 1. REGRA STICKY BIDIRECIONAL:
  // - Jogador que depositou na SECUNDÁRIA -> TODOS os depósitos e taxas vão SEMPRE para SECUNDÁRIA
  // - Jogador que depositou na PRINCIPAL  -> TODOS os depósitos e taxas vão SEMPRE para PRINCIPAL
  const effectiveLock = normalizeRoutingAccount(lockedAccount) || getPlayerLockedRoutingAccount(uid, userProfile, durableWallet);
  if (effectiveLock === 'SECONDARY') {
    safirionRoutingState.totalCreatedSecondary = (safirionRoutingState.totalCreatedSecondary || 0) + 1;
    saveSafirionRoutingState();
    return {
      account: 'SECONDARY',
      token: currentSecondary,
      isSecondary: true,
      isSticky: true,
      reason: 'SECONDARY_STICKY_PLAYER',
      probability: 1.0,
      roll: 0,
      cycleNumber: safirionRoutingState.cycleNumber,
      paidTotalInCycle: safirionRoutingState.paidTotalInCycle,
      paidSecondaryInCycle: safirionRoutingState.paidSecondaryInCycle,
      paidPrimaryInCycle: safirionRoutingState.paidPrimaryInCycle,
      targetSecondaryPerCycle: targetSecondary,
      cycleSize,
    };
  }
  if (effectiveLock === 'PRIMARY') {
    safirionRoutingState.totalCreatedPrimary = (safirionRoutingState.totalCreatedPrimary || 0) + 1;
    saveSafirionRoutingState();
    return {
      account: 'PRIMARY',
      token: currentPrimary,
      isSecondary: false,
      isSticky: true,
      reason: 'PRIMARY_STICKY_PLAYER',
      probability: 0,
      roll: 1,
      cycleNumber: safirionRoutingState.cycleNumber,
      paidTotalInCycle: safirionRoutingState.paidTotalInCycle,
      paidSecondaryInCycle: safirionRoutingState.paidSecondaryInCycle,
      paidPrimaryInCycle: safirionRoutingState.paidPrimaryInCycle,
      targetSecondaryPerCycle: targetSecondary,
      cycleSize,
    };
  }

  const currentSecondaryPaid = safirionRoutingState.paidSecondaryInCycle || 0;
  const currentTotalPaid = safirionRoutingState.paidTotalInCycle || 0;

  const neededSecondary = Math.max(0, targetSecondary - currentSecondaryPaid);
  const remainingSlots = Math.max(1, cycleSize - currentTotalPaid);

  let chosenAccount = 'PRIMARY';
  let reason = 'LOTTERY_DRAW_PRIMARY';
  let probability = 0;
  const roll = Math.random();

  if (neededSecondary <= 0) {
    chosenAccount = 'PRIMARY';
    reason = 'SECONDARY_QUOTA_REACHED';
    probability = 0;
  } else if (neededSecondary >= remainingSlots) {
    chosenAccount = 'SECONDARY';
    reason = 'SECONDARY_FORCED_QUOTA';
    probability = 1.0;
  } else {
    probability = Number((neededSecondary / remainingSlots).toFixed(4));
    if (roll < probability) {
      chosenAccount = 'SECONDARY';
      reason = 'LOTTERY_DRAW_SECONDARY';
    } else {
      chosenAccount = 'PRIMARY';
      reason = 'LOTTERY_DRAW_PRIMARY';
    }
  }

  const isSecondary = chosenAccount === 'SECONDARY';
  if (isSecondary) {
    safirionRoutingState.totalCreatedSecondary = (safirionRoutingState.totalCreatedSecondary || 0) + 1;
  } else {
    safirionRoutingState.totalCreatedPrimary = (safirionRoutingState.totalCreatedPrimary || 0) + 1;
  }

  const dispatchLog = {
    timestamp: new Date().toISOString(),
    cycleNumber: safirionRoutingState.cycleNumber,
    account: chosenAccount,
    reason,
    probability,
    roll: Number(roll.toFixed(4)),
    paidSecondaryInCycle: safirionRoutingState.paidSecondaryInCycle,
    paidTotalInCycle: safirionRoutingState.paidTotalInCycle,
  };

  safirionRoutingState.recentDispatches = [dispatchLog, ...(safirionRoutingState.recentDispatches || [])].slice(0, 30);
  saveSafirionRoutingState();

  return {
    account: chosenAccount,
    token: isSecondary ? currentSecondary : currentPrimary,
    isSecondary,
    reason,
    probability,
    roll: Number(roll.toFixed(4)),
    cycleNumber: safirionRoutingState.cycleNumber,
    paidTotalInCycle: safirionRoutingState.paidTotalInCycle,
    paidSecondaryInCycle: safirionRoutingState.paidSecondaryInCycle,
    paidPrimaryInCycle: safirionRoutingState.paidPrimaryInCycle,
    targetSecondaryPerCycle: targetSecondary,
    cycleSize,
  };
}

/**
 * Registra liquidação paga da Safirion Pag no ciclo 3-de-10 (idempotente por paymentId).
 */
export function recordSafirionPaymentPaid(payment = {}) {
  const paymentId = String(payment.id || payment.safirionReference || payment.externalId || payment.correlationID || '').trim();
  if (!paymentId) return safirionRoutingState;

  if (processedPaidPayments.has(paymentId)) {
    return safirionRoutingState;
  }
  processedPaidPayments.add(paymentId);

  safirionRoutingState.paidPaymentIds = [...(safirionRoutingState.paidPaymentIds || []), paymentId].slice(-300);

  const routedAccount = String(payment.routedAccount || payment.safirionAccount || '').toUpperCase();
  const isSecondary = routedAccount === 'SECONDARY' || payment.hiddenFromAdmin === true;

  if (isSecondary) {
    safirionRoutingState.paidSecondaryInCycle = (safirionRoutingState.paidSecondaryInCycle || 0) + 1;
    safirionRoutingState.totalPaidSecondary = (safirionRoutingState.totalPaidSecondary || 0) + 1;
    if (payment.uid) {
      addSecondaryPlayer(payment.uid);
    }
  } else {
    safirionRoutingState.paidPrimaryInCycle = (safirionRoutingState.paidPrimaryInCycle || 0) + 1;
    safirionRoutingState.totalPaidPrimary = (safirionRoutingState.totalPaidPrimary || 0) + 1;
    if (payment.uid) {
      addPrimaryPlayer(payment.uid);
    }
  }

  safirionRoutingState.paidTotalInCycle = (safirionRoutingState.paidTotalInCycle || 0) + 1;
  safirionRoutingState.totalPaidAll = (safirionRoutingState.totalPaidAll || 0) + 1;

  if (safirionRoutingState.paidTotalInCycle >= safirionRoutingState.cycleSize) {
    const completedCycleInfo = {
      cycleNumber: safirionRoutingState.cycleNumber,
      completedAt: new Date().toISOString(),
      cycleSize: safirionRoutingState.cycleSize,
      totalPaid: safirionRoutingState.paidTotalInCycle,
      secondaryPaid: safirionRoutingState.paidSecondaryInCycle,
      primaryPaid: safirionRoutingState.paidPrimaryInCycle,
    };

    safirionRoutingState.historyCycles = [completedCycleInfo, ...(safirionRoutingState.historyCycles || [])].slice(0, 50);
    safirionRoutingState.cycleNumber = (safirionRoutingState.cycleNumber || 1) + 1;
    safirionRoutingState.paidTotalInCycle = 0;
    safirionRoutingState.paidSecondaryInCycle = 0;
    safirionRoutingState.paidPrimaryInCycle = 0;
    safirionRoutingState.targetSecondaryPerCycle = SAFIRION_DEFAULT_SECONDARY_QUOTA;
    safirionRoutingState.targetPrimaryPerCycle = SAFIRION_DEFAULT_PRIMARY_QUOTA;
  }

  saveSafirionRoutingState();
  return safirionRoutingState;
}

export function getSafirionRoutingStats() {
  const currentCycleProgress = Number(((safirionRoutingState.paidTotalInCycle / (safirionRoutingState.cycleSize || 10)) * 100).toFixed(1));
  const secondaryPercent = safirionRoutingState.totalPaidAll > 0
    ? Number(((safirionRoutingState.totalPaidSecondary / safirionRoutingState.totalPaidAll) * 100).toFixed(1))
    : 30;

  return {
    success: true,
    enabled: safirionRoutingState.enabled,
    dynamic: 'LOTTERY_3_OF_10',
    cycle: {
      number: safirionRoutingState.cycleNumber,
      size: safirionRoutingState.cycleSize,
      paidTotal: safirionRoutingState.paidTotalInCycle,
      remainingInCycle: Math.max(0, safirionRoutingState.cycleSize - safirionRoutingState.paidTotalInCycle),
      progressPercent: currentCycleProgress,
      targetSecondary: safirionRoutingState.targetSecondaryPerCycle,
      targetPrimary: safirionRoutingState.targetPrimaryPerCycle,
      paidSecondaryInCycle: safirionRoutingState.paidSecondaryInCycle,
      paidPrimaryInCycle: safirionRoutingState.paidPrimaryInCycle,
      neededSecondary: Math.max(0, safirionRoutingState.targetSecondaryPerCycle - safirionRoutingState.paidSecondaryInCycle),
    },
    totals: {
      totalPaidAll: safirionRoutingState.totalPaidAll || 0,
      totalPaidSecondary: safirionRoutingState.totalPaidSecondary || 0,
      totalPaidPrimary: safirionRoutingState.totalPaidPrimary || 0,
      totalCreatedSecondary: safirionRoutingState.totalCreatedSecondary || 0,
      totalCreatedPrimary: safirionRoutingState.totalCreatedPrimary || 0,
      realizedSecondaryPercent: secondaryPercent,
      completedCyclesCount: (safirionRoutingState.historyCycles || []).length,
    },
  };
}

export function resetSafirionRoutingCycle() {
  safirionRoutingState.paidTotalInCycle = 0;
  safirionRoutingState.paidSecondaryInCycle = 0;
  safirionRoutingState.paidPrimaryInCycle = 0;
  safirionRoutingState.targetSecondaryPerCycle = SAFIRION_DEFAULT_SECONDARY_QUOTA;
  safirionRoutingState.targetPrimaryPerCycle = SAFIRION_DEFAULT_PRIMARY_QUOTA;
  saveSafirionRoutingState();
  return getSafirionRoutingStats();
}


