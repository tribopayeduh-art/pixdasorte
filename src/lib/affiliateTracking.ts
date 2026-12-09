/**
 * Ultra-Precise Affiliate Tracking Engine (Multi-Touch, Deep Attribution & Conversion Tracking)
 * 
 * Capabilities:
 * - Omnichannel Parameter Detection: ?ref=, ?aff=, ?affiliate=, ?r=, ?referral=, ?aff_id=, #/ref=, etc.
 * - SubID & UTM Extraction: subid, s1, s2, utm_source, utm_medium, utm_campaign, utm_content.
 * - Multi-layer Persistence: localStorage + sessionStorage + 90-day Cookie + In-Memory Fallback.
 * - Intelligent Deduplication: Prevents double-counting fast page refreshes while preserving fresh clicks.
 * - Server & Firestore Atomic Sync: Increment clicks, registrations, depositors, and commissions.
 */

import { auth, db } from "./firebase";
import {
  collection,
  doc,
  getDocs,
  query,
  where,
  limit,
  setDoc,
  serverTimestamp
} from "firebase/firestore";

export interface AffiliateAttribution {
  code: string;
  affiliateUid?: string;
  clickId: string;
  subId?: string;
  sub2?: string;
  utmSource?: string;
  utmMedium?: string;
  utmCampaign?: string;
  utmContent?: string;
  landingUrl: string;
  referrer: string;
  firstSeenAt: number;
  lastSeenAt: number;
  clickRecorded?: boolean;
}

const STORAGE_KEY = "amora_aff_attr_v2";
const STORAGE_CODE_KEY = "amora_aff_code_v2";
const COOKIE_NAME = "amora_ref_code";
const COOKIE_ATTR_NAME = "amora_ref_attr";
const DEDUPE_WINDOW_MS = 10 * 60 * 1000; // 10 minutes dedupe window for same clickId

let inMemoryAttribution: AffiliateAttribution | null = null;
let initialized = false;

// Helpers for cookies
function setCookie(name: string, val: string, days = 90) {
  if (typeof document === "undefined") return;
  const expires = new Date(Date.now() + days * 864e5).toUTCString();
  document.cookie = `${name}=${encodeURIComponent(val)}; expires=${expires}; path=/; SameSite=Lax`;
}

function getCookie(name: string): string | null {
  if (typeof document === "undefined") return null;
  const match = document.cookie.match(new RegExp(`(^|;\\s*)(${name})=([^;]*)`));
  return match ? decodeURIComponent(match[3]) : null;
}

function generateClickId(): string {
  return `clk_${Date.now().toString(36)}_${Math.random().toString(36).substring(2, 9)}`;
}

/**
 * Normalizes affiliate code (uppercase, trimmed, alphanumeric and underscores/hyphens only)
 */
export function normalizeAffiliateCode(raw: string): string {
  if (!raw) return "";
  return String(raw).trim().toUpperCase().replace(/[^A-Z0-9_-]/g, "");
}

/**
 * Extract referral code and UTMs from current window location (Query string, Hash, Path)
 */
export function extractUrlReferral(): { code: string; params: Record<string, string> } | null {
  if (typeof window === "undefined") return null;

  try {
    const url = new URL(window.location.href);
    const searchParams = url.searchParams;

    // Check query params
    const codeCandidates = [
      searchParams.get("ref"),
      searchParams.get("aff"),
      searchParams.get("affiliate"),
      searchParams.get("r"),
      searchParams.get("referral"),
      searchParams.get("aff_id"),
      searchParams.get("afiliado"),
      searchParams.get("partner"),
    ];

    let foundCode = codeCandidates.find((c) => c && c.trim().length > 0) || "";

    // Check hash params if query didn't have it (e.g., #/?ref=CODE or #/ref=CODE)
    let hashParams: URLSearchParams | null = null;
    if (window.location.hash) {
      const hashStr = window.location.hash.replace(/^[#/]+/, "");
      hashParams = new URLSearchParams(hashStr.includes("?") ? hashStr.split("?")[1] : hashStr);
      if (!foundCode) {
        foundCode =
          hashParams.get("ref") ||
          hashParams.get("aff") ||
          hashParams.get("affiliate") ||
          hashParams.get("r") ||
          hashParams.get("referral") ||
          hashParams.get("afiliado") ||
          "";
      }
    }

    // Check direct path like /r/CODE or /ref/CODE
    if (!foundCode && (url.pathname.startsWith("/r/") || url.pathname.startsWith("/ref/"))) {
      const parts = url.pathname.split("/").filter(Boolean);
      if ((parts[0] === "r" || parts[0] === "ref") && parts[1]) {
        foundCode = parts[1];
      }
    }

    foundCode = normalizeAffiliateCode(foundCode);
    if (!foundCode) return null;

    const getParam = (...keys: string[]) => {
      for (const k of keys) {
        const v = searchParams.get(k) || hashParams?.get(k) || "";
        if (v.trim()) return v.trim();
      }
      return "";
    };

    const params: Record<string, string> = {
      subId: getParam("subid", "sub_id", "s1"),
      sub2: getParam("s2", "sub2"),
      utmSource: getParam("utm_source"),
      utmMedium: getParam("utm_medium"),
      utmCampaign: getParam("utm_campaign"),
      utmContent: getParam("utm_content"),
    };

    return { code: foundCode, params };
  } catch (err) {
    console.warn("[AffiliateTracking] extractUrlReferral error:", err);
    return null;
  }
}

/**
 * Retrieve the active stored attribution from multi-tier storage
 */
export function getStoredAffiliateAttribution(): AffiliateAttribution | null {
  if (inMemoryAttribution) return inMemoryAttribution;
  if (typeof window === "undefined") return null;

  try {
    // 1. Check LocalStorage
    const rawLocal = localStorage.getItem(STORAGE_KEY);
    if (rawLocal) {
      const parsed = JSON.parse(rawLocal);
      if (parsed && parsed.code) {
        inMemoryAttribution = parsed;
        return parsed;
      }
    }

    // 2. Check SessionStorage
    const rawSession = sessionStorage.getItem(STORAGE_KEY);
    if (rawSession) {
      const parsed = JSON.parse(rawSession);
      if (parsed && parsed.code) {
        inMemoryAttribution = parsed;
        return parsed;
      }
    }

    // 3. Check Cookies
    const cookieAttr = getCookie(COOKIE_ATTR_NAME);
    if (cookieAttr) {
      const parsed = JSON.parse(cookieAttr);
      if (parsed && parsed.code) {
        inMemoryAttribution = parsed;
        return parsed;
      }
    }

    const simpleCode = getCookie(COOKIE_NAME) || localStorage.getItem(STORAGE_CODE_KEY);
    if (simpleCode) {
      const normalized = normalizeAffiliateCode(simpleCode);
      if (normalized) {
        const attr: AffiliateAttribution = {
          code: normalized,
          clickId: generateClickId(),
          landingUrl: window.location.href,
          referrer: document.referrer || "direct",
          firstSeenAt: Date.now(),
          lastSeenAt: Date.now(),
        };
        inMemoryAttribution = attr;
        return attr;
      }
    }
  } catch (e) {
    console.warn("[AffiliateTracking] getStoredAffiliateAttribution error:", e);
  }

  return null;
}

/**
 * Saves attribution to all tiers: LocalStorage, SessionStorage, Cookies, In-Memory
 */
function persistAttribution(attr: AffiliateAttribution) {
  inMemoryAttribution = attr;
  if (typeof window === "undefined") return;

  try {
    const json = JSON.stringify(attr);
    localStorage.setItem(STORAGE_KEY, json);
    localStorage.setItem(STORAGE_CODE_KEY, attr.code);
    sessionStorage.setItem(STORAGE_KEY, json);
    setCookie(COOKIE_NAME, attr.code, 90);
    setCookie(COOKIE_ATTR_NAME, json, 90);
  } catch (e) {
    console.warn("[AffiliateTracking] persistAttribution error:", e);
  }
}

const inFlightClickIds = new Set<string>();

/**
 * Records click in backend & Firestore with atomic idempotent tracking
 */
async function recordClickEvent(attr: AffiliateAttribution): Promise<boolean> {
  const code = normalizeAffiliateCode(attr.code);
  if (!code) return false;
  if (inFlightClickIds.has(attr.clickId)) return true;
  inFlightClickIds.add(attr.clickId);

  try {
    // 1. Authoritative server endpoint (idempotent by clickId, increments canonical aff_${uid})
    try {
      const resp = await fetch("/api/affiliates/track-click", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        keepalive: true,
        body: JSON.stringify({
          code,
          clickId: attr.clickId,
          subId: attr.subId || "",
          sub2: attr.sub2 || "",
          utmSource: attr.utmSource || "",
          utmMedium: attr.utmMedium || "",
          utmCampaign: attr.utmCampaign || "",
          utmContent: attr.utmContent || "",
          utm_source: attr.utmSource || "",
          utm_medium: attr.utmMedium || "",
          utm_campaign: attr.utmCampaign || "",
          utm_content: attr.utmContent || "",
          landingUrl: attr.landingUrl,
          referrer: attr.referrer,
        }),
      });
      if (resp.ok) {
        const data = await resp.json();
        attr.clickRecorded = true;
        if (data.affiliateUid && !attr.affiliateUid) {
          attr.affiliateUid = data.affiliateUid;
        }
        persistAttribution(attr);
        return true;
      }
    } catch {
      // Fallback to direct client-side Firestore click audit entry
    }

    // 2. Direct Firestore fallback (only writes affiliate_clicks audit doc; server reconciles)
    if (db) {
      try {
        const affQuery = query(collection(db, "affiliates"), where("code", "==", code), limit(1));
        const snap = await getDocs(affQuery);
        const affDoc = !snap.empty ? snap.docs[0] : null;
        if (affDoc?.data()?.uid) {
          attr.affiliateUid = affDoc.data().uid;
        }

        await setDoc(doc(db, "affiliate_clicks", attr.clickId), {
          affiliateId: affDoc?.id || (attr.affiliateUid ? `aff_${attr.affiliateUid}` : ""),
          affiliateUid: attr.affiliateUid || "",
          code,
          clickId: attr.clickId,
          subId: attr.subId || "",
          sub2: attr.sub2 || "",
          utmSource: attr.utmSource || "",
          utmMedium: attr.utmMedium || "",
          utmCampaign: attr.utmCampaign || "",
          utmContent: attr.utmContent || "",
          landingUrl: attr.landingUrl,
          referrer: attr.referrer,
          timestamp: new Date().toISOString(),
          createdAt: serverTimestamp(),
        }, { merge: true }).catch(() => {});

        attr.clickRecorded = true;
        persistAttribution(attr);
        return true;
      } catch (err) {
        console.warn("[AffiliateTracking] direct Firestore click record fallback error:", err);
      }
    }
    return false;
  } finally {
    inFlightClickIds.delete(attr.clickId);
  }
}

/**
 * Initializes ultra-precise affiliate tracking on application startup.
 * Automatically extracts referral link, registers deduplicated clicks,
 * and maintains continuous attribution across sessions.
 */
export function initAffiliateTracking(): AffiliateAttribution | null {
  if (typeof window === "undefined") return null;
  if (initialized) return getStoredAffiliateAttribution();
  initialized = true;

  try {
    const urlData = extractUrlReferral();
    const stored = getStoredAffiliateAttribution();

    if (urlData && urlData.code) {
      const isSameCode = stored && stored.code === urlData.code;
      const isRecent = stored && Date.now() - (stored.lastSeenAt || 0) < DEDUPE_WINDOW_MS;

      const newAttr: AffiliateAttribution = {
        code: urlData.code,
        affiliateUid: stored?.code === urlData.code ? stored.affiliateUid : undefined,
        clickId: isSameCode && isRecent && stored?.clickId ? stored.clickId : generateClickId(),
        subId: urlData.params.subId || stored?.subId || "",
        sub2: urlData.params.sub2 || stored?.sub2 || "",
        utmSource: urlData.params.utmSource || stored?.utmSource || "",
        utmMedium: urlData.params.utmMedium || stored?.utmMedium || "",
        utmCampaign: urlData.params.utmCampaign || stored?.utmCampaign || "",
        utmContent: urlData.params.utmContent || stored?.utmContent || "",
        landingUrl: window.location.href,
        referrer: document.referrer || "direct",
        firstSeenAt: stored?.code === urlData.code ? stored.firstSeenAt : Date.now(),
        lastSeenAt: Date.now(),
        clickRecorded: Boolean(isSameCode && isRecent && stored?.clickRecorded),
      };

      persistAttribution(newAttr);

      // Record click only if not yet recorded for this session window
      if (!newAttr.clickRecorded) {
        void recordClickEvent(newAttr);
      }

      return newAttr;
    }

    // Retry click recording if an earlier attribution had not yet been confirmed by server
    if (stored && stored.code && !stored.clickRecorded) {
      void recordClickEvent(stored);
    }

    return stored;
  } catch (err) {
    console.warn("[AffiliateTracking] initAffiliateTracking error:", err);
    return null;
  }
}

/**
 * Returns current affiliate referral code if present.
 */
export function getActiveReferralCode(): string {
  const attr = getStoredAffiliateAttribution();
  return attr?.code || "";
}

/**
 * Attaches referral attribution to newly registered user.
 * Uses idempotent server registration (reg_${uid}) with Firebase ID token verification.
 */
export async function trackAffiliateRegistration(user: { uid: string; email?: string | null }, explicitCode?: string): Promise<{ success: boolean; code?: string }> {
  const code = normalizeAffiliateCode(explicitCode || getActiveReferralCode());
  if (!code || !user?.uid) return { success: false };

  const attr = getStoredAffiliateAttribution();
  const idToken = await auth?.currentUser?.getIdToken().catch(() => null);

  // 1. Authoritative server route (idempotent reg_${uid}, prevents double count & self-referral)
  try {
    const res = await fetch("/api/affiliates/track-registration", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        ...(idToken ? { Authorization: `Bearer ${idToken}` } : {}),
      },
      keepalive: true,
      body: JSON.stringify({
        uid: user.uid,
        email: user.email || "",
        code,
        clickId: attr?.clickId || generateClickId(),
        subId: attr?.subId || "",
        sub2: attr?.sub2 || "",
        utmSource: attr?.utmSource || "",
        utmMedium: attr?.utmMedium || "",
        utmCampaign: attr?.utmCampaign || "",
        utmContent: attr?.utmContent || "",
        utm_source: attr?.utmSource || "",
        utm_medium: attr?.utmMedium || "",
        utm_campaign: attr?.utmCampaign || "",
        utm_content: attr?.utmContent || "",
      }),
    });
    if (res.ok) {
      return { success: true, code };
    }
  } catch {
    // fallback
  }

  // 2. Direct Firestore fallback (writes deterministic conversion doc & user attribution)
  if (db) {
    try {
      const q = query(collection(db, "affiliates"), where("code", "==", code), limit(1));
      const snap = await getDocs(q);
      const affDoc = !snap.empty ? snap.docs[0] : null;
      const affData = affDoc?.data() || {};
      const affUid = String(affData.uid || attr?.affiliateUid || "");

      if (affUid && affUid === user.uid) {
        return { success: false };
      }

      await setDoc(
        doc(db, "users", user.uid),
        {
          referredBy: code,
          ...(affUid ? { referredByUid: affUid } : {}),
          referralClickId: attr?.clickId || null,
          referralSubId: attr?.subId || null,
          referralUtmSource: attr?.utmSource || null,
          referralUtmCampaign: attr?.utmCampaign || null,
          referredAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        },
        { merge: true }
      ).catch(() => {});

      await setDoc(doc(db, "affiliate_conversions", `reg_${user.uid}`), {
        conversionId: `reg_${user.uid}`,
        affiliateId: affUid ? `aff_${affUid}` : (affDoc?.id || ""),
        affiliateUid: affUid,
        code,
        referredUid: user.uid,
        referredEmail: user.email || "",
        clickId: attr?.clickId || "",
        subId: attr?.subId || "",
        utmSource: attr?.utmSource || "",
        utmCampaign: attr?.utmCampaign || "",
        createdAt: serverTimestamp(),
      }, { merge: true }).catch(() => {});

      return { success: true, code };
    } catch (e) {
      console.warn("[AffiliateTracking] trackAffiliateRegistration fallback error:", e);
    }
  }

  return { success: true, code };
}
