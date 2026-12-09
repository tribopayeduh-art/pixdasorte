import { useState, useEffect } from "react";
import {
  Zap, ShieldCheck, RefreshCw, CreditCard, CheckCircle2, Key,
  Layers, Code, Copy, Check, Play, Sparkles, BookOpen
} from "lucide-react";
import { adminApi } from "../../lib/adminApi";
import { PageTitle } from "./AdminComponents";

export default function DotfyPage() {
  const [activeTab, setActiveTab] = useState<"safirion" | "pixup" | "dotfy" | "docs" | "batch">("safirion");
  const [activeProvider, setActiveProvider] = useState<"SAFIRION" | "PIXUP" | "DOTFY">("SAFIRION");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  // Safirion Pag State
  const [safirionForm, setSafirionForm] = useState({
    enabled: true,
    hasToken: true,
    tokenInput: "",
    tokenMasked: "sf_pix_•••••••••••••••",
    baseUrl: "https://safirionpag.space",
  });
  const [safirionValidation, setSafirionValidation] = useState<any>(null);
  const [safirionPendingTest, setSafirionPendingTest] = useState<any>(null);

  // PixUp State
  const [pixupForm, setPixupForm] = useState({
    enabled: true,
    clientId: "renatss_ad882b8343509c06",
    clientSecretInput: "",
    clientSecretMasked: "a0d6914481e1394c********************************************4a3217",
    baseUrl: "https://api.pixupbr.com",
    webhookUrl: "",
  });
  const [pixupBalance, setPixupBalance] = useState<any>(null);
  const [pixupPendingTest, setPixupPendingTest] = useState<any>(null);

  // Batch Test State
  const [batchBusy, setBatchBusy] = useState(false);
  const [batchResults, setBatchResults] = useState<any[]>([]);

  // Dotfy State
  const [dotfyForm, setDotfyForm] = useState({
    enabled: true,
    apiKeyMasked: "",
    apiKeyInput: "",
    baseUrl: "https://app.dotfy.com.br",
    webhookUrl: "",
    minDeposit: 10,
    maxDeposit: 300,
    timeoutMs: 10000,
    expiresIn: 3600,
  });
  const [dotfyAccount, setDotfyAccount] = useState<any>(null);
  const [dotfyBalance, setDotfyBalance] = useState<any>(null);
  const [dotfyPendingTest, setDotfyPendingTest] = useState<any>(null);

  const copyToClipboard = (text: string, keyId: string) => {
    navigator.clipboard.writeText(text);
    setCopiedKey(keyId);
    setTimeout(() => setCopiedKey(null), 2000);
  };

  const loadGateway = async () => {
    try {
      const res: any = await adminApi("/api/admin/gateway/config");
      if (res?.config) {
        const c = res.config;
        setActiveProvider(
          c.activeProvider === "DOTFY" ? "DOTFY" :
          c.activeProvider === "PIXUP" ? "PIXUP" :
          "SAFIRION"
        );
        if (c.safirion) {
          setSafirionForm(s => ({
            ...s,
            enabled: c.safirion.enabled !== undefined ? Boolean(c.safirion.enabled) : true,
            hasToken: Boolean(c.safirion.hasToken),
            tokenMasked: c.safirion.tokenMasked || s.tokenMasked,
            baseUrl: c.safirion.baseUrl || s.baseUrl,
          }));
        }
        if (c.pixup) {
          setPixupForm(p => ({
            ...p,
            enabled: c.pixup.enabled !== undefined ? c.pixup.enabled : true,
            clientId: c.pixup.clientId || p.clientId,
            clientSecretMasked: c.pixup.clientSecretMasked || p.clientSecretMasked,
            baseUrl: c.pixup.baseUrl || p.baseUrl,
            webhookUrl: c.pixup.webhookUrl || "",
          }));
        }
        if (c.dotfy) {
          setDotfyForm(d => ({
            ...d,
            enabled: c.dotfy.enabled !== undefined ? c.dotfy.enabled : d.enabled,
            baseUrl: c.dotfy.baseUrl || d.baseUrl,
            webhookUrl: c.dotfy.webhookUrl || "",
            minDeposit: c.dotfy.minDeposit ?? d.minDeposit,
            maxDeposit: c.dotfy.maxDeposit ?? d.maxDeposit,
            apiKeyMasked: c.dotfy.apiKeyMasked || d.apiKeyMasked,
          }));
        }
      }
    } catch (e: any) {
      console.warn("Gateway config load error:", e);
    }
  };

  const validateSafirion = async () => {
    try {
      const res: any = await adminApi("/api/admin/gateway/safirion/validate");
      if (res) {
        setSafirionValidation(res);
      }
    } catch (e: any) {
      setSafirionValidation({ valid: false, error: e.message || "Falha ao validar token" });
    }
  };

  const loadPixupData = async () => {
    try {
      const balRes: any = await adminApi("/api/admin/gateway/pixup/balance");
      if (balRes?.balance) {
        setPixupBalance(balRes.balance);
      }
    } catch (e: any) {
      console.warn("PixUp data load error:", e);
    }
  };

  const loadDotfyAccountAndBalance = async () => {
    try {
      const [sellerRes, balanceRes]: any = await Promise.allSettled([
        adminApi("/api/admin/dotfy/seller"),
        adminApi("/api/admin/dotfy/balance")
      ]);

      if (sellerRes.status === "fulfilled" && sellerRes.value?.user) {
        setDotfyAccount({
          name: sellerRes.value.user.name || sellerRes.value.user.nominal?.displayName || "Dotfy Seller",
          email: sellerRes.value.user.email || "—",
          document: sellerRes.value.user.taxId || "—",
          nominal: sellerRes.value.user.nominal?.displayName || "",
          acquirer: sellerRes.value.user.acquirer || "PLUGGOU"
        });
      }
      if (balanceRes.status === "fulfilled" && balanceRes.value?.balance) {
        setDotfyBalance(balanceRes.value.balance);
      }
    } catch (e: any) {
      console.warn("Dotfy account/balance load error:", e);
    }
  };

  useEffect(() => {
    void loadGateway();
    void validateSafirion();
    void loadPixupData();
    void loadDotfyAccountAndBalance();
  }, []);

  const handleSwitchActiveProvider = async (provider: "SAFIRION" | "PIXUP" | "DOTFY") => {
    setBusy(true);
    setMsg("");
    try {
      const res: any = await adminApi("/api/admin/gateway/config", {
        method: "PATCH",
        body: JSON.stringify({ activeProvider: provider })
      });
      if (res?.success) {
        setActiveProvider(provider);
        const label =
          provider === "SAFIRION" ? "Safirion Pag (Principal)" :
          provider === "PIXUP" ? "PixUp" : "Dotfy";
        setMsg(`Gateway ativo alterado para ${label}.`);
      }
    } catch (e: any) {
      setMsg(e.message || "Erro ao alternar provedor.");
    } finally {
      setBusy(false);
    }
  };

  const saveSafirionConfig = async () => {
    setBusy(true);
    setMsg("");
    try {
      const payload: any = {
        activeProvider,
        safirion: {
          enabled: safirionForm.enabled,
          baseUrl: safirionForm.baseUrl.trim() || "https://safirionpag.space",
        }
      };
      if (safirionForm.tokenInput.trim()) {
        payload.safirion.token = safirionForm.tokenInput.trim();
      }

      await adminApi("/api/admin/gateway/config", {
        method: "PATCH",
        body: JSON.stringify(payload)
      });
      setMsg("Configurações da Safirion Pag salvas com sucesso.");
      setSafirionForm(s => ({ ...s, tokenInput: "" }));
      await loadGateway();
      await validateSafirion();
    } catch (e: any) {
      setMsg(e.message || "Erro ao salvar configurações da Safirion Pag.");
    } finally {
      setBusy(false);
    }
  };

  const createSafirionSingleTest = async () => {
    setBusy(true);
    setMsg("");
    setSafirionPendingTest(null);
    try {
      const res: any = await adminApi("/api/admin/gateway/safirion/test-pending", {
        method: "POST",
        body: JSON.stringify({ amount: 10 })
      });
      setSafirionPendingTest(res);
      setMsg("Cobrança PIX de teste gerada com sucesso na Safirion Pag (R$ 10,00).");
    } catch (e: any) {
      setMsg(e.message || "Erro ao gerar cobrança de teste na Safirion Pag.");
    } finally {
      setBusy(false);
    }
  };

  const savePixupConfig = async () => {
    setBusy(true);
    setMsg("");
    try {
      const payload: any = {
        activeProvider,
        pixup: {
          enabled: pixupForm.enabled,
          clientId: pixupForm.clientId.trim(),
          baseUrl: pixupForm.baseUrl.trim(),
          webhookUrl: pixupForm.webhookUrl.trim(),
        }
      };
      if (pixupForm.clientSecretInput.trim()) {
        payload.pixup.clientSecret = pixupForm.clientSecretInput.trim();
      }

      await adminApi("/api/admin/gateway/config", {
        method: "PATCH",
        body: JSON.stringify(payload)
      });
      setMsg("Configurações e credenciais da PixUp salvas com sucesso.");
      setPixupForm(p => ({ ...p, clientSecretInput: "" }));
      await loadGateway();
      await loadPixupData();
    } catch (e: any) {
      setMsg(e.message || "Erro ao salvar configurações da PixUp.");
    } finally {
      setBusy(false);
    }
  };

  const saveDotfyConfig = async () => {
    setBusy(true);
    setMsg("");
    try {
      const payload: any = {
        enabled: !!dotfyForm.enabled,
        webhookUrl: String(dotfyForm.webhookUrl || "").trim(),
        minDeposit: Number(dotfyForm.minDeposit || 10),
        maxDeposit: Number(dotfyForm.maxDeposit || 300),
        timeoutMs: Number(dotfyForm.timeoutMs || 10000),
        expiresIn: Number(dotfyForm.expiresIn || 3600),
      };
      if (dotfyForm.apiKeyInput && dotfyForm.apiKeyInput.trim()) {
        payload.apiKey = dotfyForm.apiKeyInput.trim();
      }

      await adminApi("/api/admin/dotfy/config", {
        method: "PATCH",
        body: JSON.stringify(payload)
      });
      setMsg("Configurações da Dotfy salvas com sucesso no Firestore.");
      setDotfyForm(d => ({ ...d, apiKeyInput: "" }));
      await loadGateway();
      await loadDotfyAccountAndBalance();
    } catch (e: any) {
      setMsg(e.message || "Erro ao salvar configurações da Dotfy.");
    } finally {
      setBusy(false);
    }
  };

  const createPixupSingleTest = async () => {
    setBusy(true);
    setMsg("");
    setPixupPendingTest(null);
    try {
      const res: any = await adminApi("/api/admin/gateway/pixup/test-pending", {
        method: "POST",
        body: JSON.stringify({ amount: 10 })
      });
      setPixupPendingTest(res);
      setMsg("Cobrança PIX de teste gerada com sucesso na PixUp (R$ 10,00).");
      await loadPixupData();
    } catch (e: any) {
      setMsg(e.message || "Erro ao gerar cobrança de teste na PixUp.");
    } finally {
      setBusy(false);
    }
  };

  const createDotfySingleTest = async () => {
    setBusy(true);
    setMsg("");
    setDotfyPendingTest(null);
    try {
      const res: any = await adminApi("/api/admin/dotfy/test-pending", {
        method: "POST",
        body: JSON.stringify({ amount: 10 })
      });
      setDotfyPendingTest(res);
      setMsg("Cobrança PIX de teste gerada com sucesso na Dotfy (R$ 10,00).");
      await loadDotfyAccountAndBalance();
    } catch (e: any) {
      setMsg(e.message || "Erro ao gerar cobrança de teste na Dotfy.");
    } finally {
      setBusy(false);
    }
  };

  const triggerBatch10Pending = async (providerOverride?: "SAFIRION" | "PIXUP") => {
    const target = providerOverride || (activeProvider === "PIXUP" ? "PIXUP" : "SAFIRION");
    setBatchBusy(true);
    setMsg("");
    try {
      const res: any = await adminApi("/api/admin/gateway/test-batch", {
        method: "POST",
        body: JSON.stringify({ count: 10, amount: 10, provider: target })
      });
      if (res?.results) {
        setBatchResults(res.results);
        setMsg(
          target === "SAFIRION"
            ? `Sucesso! ${res.generated || res.results.length} cobranças PIX pendentes geradas na Safirion Pag.`
            : `Sucesso! ${res.generated || res.results.length} cobranças PIX pendentes geradas na PixUp.`
        );
        setActiveTab("batch");
      }
      if (target === "PIXUP") await loadPixupData();
    } catch (e: any) {
      setMsg(e.message || "Erro ao disparar lote de testes.");
    } finally {
      setBatchBusy(false);
    }
  };

  return (
    <>
      <PageTitle
        eyebrow="GATEWAYS DE PAGAMENTO"
        title="Gestão de Gateways PIX"
        text="Gerenciamento multi-provedor com Safirion Pag como gateway principal, além de PixUp e Dotfy."
        action={
          <div style={{ display: "flex", gap: "8px", alignItems: "center" }}>
            <button
              className="admin-secondary"
              disabled={busy || batchBusy}
              onClick={() => {
                void loadGateway();
                void validateSafirion();
                void loadPixupData();
                void loadDotfyAccountAndBalance();
              }}
            >
              <RefreshCw size={14} className={busy ? "spin" : ""} /> Atualizar
            </button>
            <button
              className="admin-primary"
              disabled={batchBusy}
              onClick={() => triggerBatch10Pending()}
              style={{ background: "linear-gradient(135deg, #06b6d4 0%, #0284c7 100%)", fontWeight: "bold" }}
            >
              <Zap size={14} /> Disparar 10 Pendentes de Teste
            </button>
          </div>
        }
      />

      {/* Gateway Switcher Card */}
      <div
        className="admin-card"
        style={{
          marginBottom: "20px",
          padding: "16px 20px",
          background: "linear-gradient(135deg, rgba(16, 185, 129, 0.08) 0%, rgba(6, 78, 59, 0.12) 100%)",
          border: "1px solid rgba(16, 185, 129, 0.3)",
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
          flexWrap: "wrap",
          gap: "16px"
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: "14px" }}>
          <div
            style={{
              width: "44px",
              height: "44px",
              borderRadius: "10px",
              background: activeProvider === "SAFIRION" ? "#06b6d4" : activeProvider === "PIXUP" ? "#10b981" : "#3b82f6",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              color: "#fff",
              boxShadow: "0 4px 12px rgba(0,0,0,0.3)"
            }}
          >
            <Layers size={24} />
          </div>
          <div>
            <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
              <span style={{ fontSize: "11px", letterSpacing: "1px", textTransform: "uppercase", color: "#38bdf8", fontWeight: "bold" }}>
                GATEWAY ATIVO DE DEPÓSITO
              </span>
              <span
                style={{
                  fontSize: "10px",
                  padding: "2px 8px",
                  borderRadius: "12px",
                  background: "rgba(6, 182, 212, 0.2)",
                  color: "#38bdf8",
                  border: "1px solid rgba(6, 182, 212, 0.4)",
                  fontWeight: "bold"
                }}
              >
                PRODUÇÃO
              </span>
            </div>
            <h3 style={{ margin: "2px 0 0", fontSize: "18px", color: "#fff" }}>
              {activeProvider === "SAFIRION"
                ? "Safirion Pag (Principal Ativo)"
                : activeProvider === "PIXUP"
                ? "PixUp Pagamentos (Ativo)"
                : "Dotfy Cobranças (Ativo)"}
            </h3>
            <span style={{ fontSize: "12px", color: "#aaa" }}>
              {activeProvider === "SAFIRION"
                ? "Depósitos PIX via API Safirion Pag (safirionpag.space) com reconciliação automática de status."
                : activeProvider === "PIXUP"
                ? "Depósitos PIX via API Cash-in PixUp com confirmação via webhook."
                : "Depósitos PIX via Dotfy API charges."}
            </span>
          </div>
        </div>

        <div style={{ display: "flex", gap: "10px", alignItems: "center", flexWrap: "wrap" }}>
          <button
            onClick={() => handleSwitchActiveProvider("SAFIRION")}
            disabled={busy}
            style={{
              padding: "8px 16px",
              borderRadius: "8px",
              fontSize: "13px",
              fontWeight: "bold",
              cursor: "pointer",
              transition: "all 0.2s",
              border: activeProvider === "SAFIRION" ? "2px solid #06b6d4" : "1px solid rgba(255,255,255,0.15)",
              background: activeProvider === "SAFIRION" ? "rgba(6, 182, 212, 0.25)" : "rgba(0,0,0,0.3)",
              color: activeProvider === "SAFIRION" ? "#fff" : "#aaa",
              display: "flex",
              alignItems: "center",
              gap: "6px"
            }}
          >
            {activeProvider === "SAFIRION" && <CheckCircle2 size={16} color="#22d3ee" />}
            Safirion Pag {activeProvider === "SAFIRION" ? "(Principal)" : "Ativar"}
          </button>

          <button
            onClick={() => handleSwitchActiveProvider("PIXUP")}
            disabled={busy}
            style={{
              padding: "8px 16px",
              borderRadius: "8px",
              fontSize: "13px",
              fontWeight: "bold",
              cursor: "pointer",
              transition: "all 0.2s",
              border: activeProvider === "PIXUP" ? "2px solid #10b981" : "1px solid rgba(255,255,255,0.15)",
              background: activeProvider === "PIXUP" ? "rgba(16, 185, 129, 0.25)" : "rgba(0,0,0,0.3)",
              color: activeProvider === "PIXUP" ? "#fff" : "#aaa",
              display: "flex",
              alignItems: "center",
              gap: "6px"
            }}
          >
            {activeProvider === "PIXUP" && <CheckCircle2 size={16} color="#10b981" />}
            PixUp {activeProvider === "PIXUP" ? "(Em Uso)" : "Ativar"}
          </button>

          <button
            onClick={() => handleSwitchActiveProvider("DOTFY")}
            disabled={busy}
            style={{
              padding: "8px 16px",
              borderRadius: "8px",
              fontSize: "13px",
              fontWeight: "bold",
              cursor: "pointer",
              transition: "all 0.2s",
              border: activeProvider === "DOTFY" ? "2px solid #3b82f6" : "1px solid rgba(255,255,255,0.15)",
              background: activeProvider === "DOTFY" ? "rgba(59, 130, 246, 0.25)" : "rgba(0,0,0,0.3)",
              color: activeProvider === "DOTFY" ? "#fff" : "#aaa",
              display: "flex",
              alignItems: "center",
              gap: "6px"
            }}
          >
            {activeProvider === "DOTFY" && <CheckCircle2 size={16} color="#3b82f6" />}
            Dotfy {activeProvider === "DOTFY" ? "(Em Uso)" : "Ativar"}
          </button>
        </div>
      </div>

      {/* Tabs Navigation */}
      <div style={{ display: "flex", gap: "8px", marginBottom: "16px", borderBottom: "1px solid rgba(255,255,255,0.08)", paddingBottom: "8px", flexWrap: "wrap" }}>
        <button
          onClick={() => setActiveTab("safirion")}
          style={{
            background: activeTab === "safirion" ? "rgba(6, 182, 212, 0.15)" : "transparent",
            color: activeTab === "safirion" ? "#22d3ee" : "#888",
            border: activeTab === "safirion" ? "1px solid rgba(6, 182, 212, 0.3)" : "none",
            borderRadius: "6px",
            padding: "8px 16px",
            fontWeight: "bold",
            fontSize: "13px",
            cursor: "pointer",
            display: "flex",
            alignItems: "center",
            gap: "6px"
          }}
        >
          <ShieldCheck size={15} /> Safirion Pag {activeProvider === "SAFIRION" && "(Principal)"}
        </button>

        <button
          onClick={() => setActiveTab("pixup")}
          style={{
            background: activeTab === "pixup" ? "rgba(16, 185, 129, 0.15)" : "transparent",
            color: activeTab === "pixup" ? "#10b981" : "#888",
            border: activeTab === "pixup" ? "1px solid rgba(16, 185, 129, 0.3)" : "none",
            borderRadius: "6px",
            padding: "8px 16px",
            fontWeight: "bold",
            fontSize: "13px",
            cursor: "pointer",
            display: "flex",
            alignItems: "center",
            gap: "6px"
          }}
        >
          <Zap size={15} /> PixUp Cash-in {activeProvider === "PIXUP" && "(Ativo)"}
        </button>

        <button
          onClick={() => setActiveTab("dotfy")}
          style={{
            background: activeTab === "dotfy" ? "rgba(59, 130, 246, 0.15)" : "transparent",
            color: activeTab === "dotfy" ? "#60a5fa" : "#888",
            border: activeTab === "dotfy" ? "1px solid rgba(59, 130, 246, 0.3)" : "none",
            borderRadius: "6px",
            padding: "8px 16px",
            fontWeight: "bold",
            fontSize: "13px",
            cursor: "pointer",
            display: "flex",
            alignItems: "center",
            gap: "6px"
          }}
        >
          <CreditCard size={15} /> Dotfy {activeProvider === "DOTFY" && "(Ativo)"}
        </button>

        <button
          onClick={() => setActiveTab("docs")}
          style={{
            background: activeTab === "docs" ? "rgba(168, 85, 247, 0.15)" : "transparent",
            color: activeTab === "docs" ? "#c084fc" : "#888",
            border: activeTab === "docs" ? "1px solid rgba(168, 85, 247, 0.3)" : "none",
            borderRadius: "6px",
            padding: "8px 16px",
            fontWeight: "bold",
            fontSize: "13px",
            cursor: "pointer",
            display: "flex",
            alignItems: "center",
            gap: "6px"
          }}
        >
          <BookOpen size={15} /> Docs & Especificação Cash-in
        </button>

        <button
          onClick={() => setActiveTab("batch")}
          style={{
            background: activeTab === "batch" ? "rgba(245, 158, 11, 0.15)" : "transparent",
            color: activeTab === "batch" ? "#fbbf24" : "#888",
            border: activeTab === "batch" ? "1px solid rgba(245, 158, 11, 0.3)" : "none",
            borderRadius: "6px",
            padding: "8px 16px",
            fontWeight: "bold",
            fontSize: "13px",
            cursor: "pointer",
            display: "flex",
            alignItems: "center",
            gap: "6px"
          }}
        >
          <Sparkles size={15} /> Lote de Testes ({batchResults.length})
        </button>
      </div>

      {msg && (
        <div
          style={{
            padding: "12px 16px",
            marginBottom: "16px",
            borderRadius: "8px",
            background: msg.includes("Erro") || msg.includes("Falha") ? "rgba(239, 68, 68, 0.15)" : "rgba(16, 185, 129, 0.15)",
            border: `1px solid ${msg.includes("Erro") || msg.includes("Falha") ? "rgba(239, 68, 68, 0.3)" : "rgba(16, 185, 129, 0.3)"}`,
            color: msg.includes("Erro") || msg.includes("Falha") ? "#f87171" : "#34d399",
            fontSize: "13px",
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between"
          }}
        >
          <span>{msg}</span>
          <button onClick={() => setMsg("")} style={{ background: "none", border: "none", color: "inherit", cursor: "pointer" }}>✕</button>
        </div>
      )}

      {/* TAB 0: SAFIRION PAG */}
      {activeTab === "safirion" && (
        <div className="admin-two-cols">
          <section className="admin-card admin-form-card">
            <div className="integration-brand">
              <span className="dotfy-logo" style={{ background: "linear-gradient(135deg, #06b6d4 0%, #0284c7 100%)" }}>
                <ShieldCheck size={20} />
              </span>
              <div>
                <h3>Safirion Pag — API Pix Principal</h3>
                <p>Endpoint: <code>POST https://safirionpag.space/api/v1/pix/charges</code></p>
              </div>
            </div>

            <div className="fixed-credential-card" style={{ marginBottom: "14px" }}>
              <Key size={18} />
              <div style={{ flex: 1 }}>
                <span>Token de Cobranças Pix (SAFIRION_PIX_TOKEN)</span>
                <b style={{ fontFamily: "monospace", fontSize: "12px" }}>{safirionForm.tokenMasked || "Não configurado"}</b>
                <small>
                  {safirionValidation?.valid
                    ? `Token válido · Conta ${String(safirionValidation.account_id || "").slice(0, 16)}... · Escopo: ${(safirionValidation.scope || []).join(", ")}`
                    : "Credencial armazenada apenas no backend com Authorization: Bearer"}
                </small>
              </div>
            </div>

            <label className="admin-field">
              <span>URL Base da API Safirion Pag</span>
              <input
                value={safirionForm.baseUrl}
                onChange={e => setSafirionForm({ ...safirionForm, baseUrl: e.target.value })}
                placeholder="https://safirionpag.space"
              />
            </label>

            <label className="admin-field">
              <span>Atualizar Token de Cobranças Pix</span>
              <input
                type="password"
                value={safirionForm.tokenInput}
                onChange={e => setSafirionForm({ ...safirionForm, tokenInput: e.target.value })}
                placeholder="sf_pix_..."
              />
              <small style={{ color: "#888", fontSize: "11px" }}>Deixe em branco para manter o token atual salvo no backend.</small>
            </label>

            <div style={{ marginTop: "16px", display: "flex", gap: "10px" }}>
              <button className="admin-primary full" disabled={busy} onClick={saveSafirionConfig}>
                <CheckCircle2 size={14} /> Salvar Configurações Safirion Pag
              </button>
              <button className="admin-secondary" disabled={busy} onClick={validateSafirion}>
                <RefreshCw size={14} /> Validar Token
              </button>
            </div>
          </section>

          <section className="admin-card admin-form-card">
            <h3>Status & Testes Safirion Pag</h3>

            <div className="dotfy-health" style={{ marginBottom: "16px" }}>
              <div><span>Gateway</span><b style={{ color: activeProvider === "SAFIRION" ? "#22d3ee" : "#aaa" }}>{activeProvider === "SAFIRION" ? "PRINCIPAL ATIVO" : "STANDBY"}</b></div>
              <div><span>Token</span><b style={{ color: safirionValidation?.valid ? "#10b981" : "#fbbf24" }}>{safirionValidation?.valid ? "VALIDADO" : safirionForm.hasToken ? "CONFIGURADO" : "PENDENTE"}</b></div>
              <div><span>Confirmação</span><b style={{ color: "#38bdf8" }}>POLLING 30s</b></div>
              <div><span>Moeda</span><b>BRL (centavos)</b></div>
            </div>

            {safirionValidation && (
              <div
                style={{
                  marginBottom: "16px",
                  padding: "12px 14px",
                  borderRadius: "8px",
                  background: safirionValidation.valid ? "rgba(16, 185, 129, 0.08)" : "rgba(239, 68, 68, 0.08)",
                  border: `1px solid ${safirionValidation.valid ? "rgba(16, 185, 129, 0.25)" : "rgba(239, 68, 68, 0.3)"}`,
                  fontSize: "12px",
                  color: "#ddd"
                }}
              >
                <b style={{ color: safirionValidation.valid ? "#34d399" : "#f87171", display: "block", marginBottom: "4px" }}>
                  {safirionValidation.valid ? "✓ Credencial Safirion Pag validada em produção" : "✕ Falha na validação da credencial"}
                </b>
                {safirionValidation.account_id && (
                  <div style={{ fontFamily: "monospace", fontSize: "11px", color: "#a5f3fc", wordBreak: "break-all" }}>
                    Account ID: {safirionValidation.account_id}
                  </div>
                )}
                {Array.isArray(safirionValidation.scope) && safirionValidation.scope.length > 0 && (
                  <div style={{ fontSize: "11px", color: "#94a3b8", marginTop: "2px" }}>
                    Escopo: {safirionValidation.scope.join(", ")}
                  </div>
                )}
              </div>
            )}

            <div style={{ display: "flex", flexDirection: "column", gap: "10px" }}>
              <button
                className="admin-primary full"
                disabled={busy}
                onClick={createSafirionSingleTest}
                style={{ background: "linear-gradient(135deg, #06b6d4 0%, #0284c7 100%)" }}
              >
                <Play size={14} /> Gerar 1 Cobrança PIX de Teste (R$ 10,00)
              </button>

              <button
                className="admin-secondary full"
                disabled={batchBusy}
                onClick={() => triggerBatch10Pending("SAFIRION")}
                style={{ borderColor: "rgba(6, 182, 212, 0.45)", color: "#22d3ee" }}
              >
                <Zap size={14} /> Disparar 10 PIX Pendentes de Teste na Safirion Pag
              </button>
            </div>

            {safirionPendingTest && (
              <div className="dotfy-pending-test" style={{ marginTop: "16px" }}>
                <div className="dotfy-test-head">
                  <span>STATUS SAFIRION PAG</span>
                  <b style={{ color: "#22d3ee" }}>{String(safirionPendingTest.status || "pending").toUpperCase()}</b>
                </div>
                {safirionPendingTest.qrCodeDataUrl && (
                  <div style={{ textAlign: "center", margin: "10px 0" }}>
                    <img src={safirionPendingTest.qrCodeDataUrl} alt="QR Code Safirion Pag" style={{ width: "160px", borderRadius: "8px", border: "2px solid rgba(255,255,255,0.1)" }} />
                  </div>
                )}
                <div><span>ID Cobrança</span><code>{safirionPendingTest.id || safirionPendingTest.transactionId}</code></div>
                <div><span>Referência</span><code>{safirionPendingTest.reference}</code></div>
                {safirionPendingTest.feePercent !== null && safirionPendingTest.feePercent !== undefined && (
                  <div><span>Taxa / Líquido</span><code>{safirionPendingTest.feePercent}% · R$ {((safirionPendingTest.commissionCents || 0) / 100).toFixed(2)}</code></div>
                )}
              </div>
            )}
          </section>
        </div>
      )}

      {/* TAB 1: PIXUP */}
      {activeTab === "pixup" && (
        <div className="admin-two-cols">
          <section className="admin-card admin-form-card">
            <div className="integration-brand">
              <span className="dotfy-logo" style={{ background: "linear-gradient(135deg, #10b981 0%, #059669 100%)" }}>
                <Zap size={20} />
              </span>
              <div>
                <h3>PixUp Pagamentos</h3>
                <p>Endpoint: <code>POST https://api.pixupbr.com/v2/transactions/cashin</code></p>
              </div>
            </div>

            {/* ACCOUNT CREDENTIAL CARD */}
            <div style={{ marginBottom: "16px", padding: "12px", borderRadius: "8px", background: "rgba(16, 185, 129, 0.04)", border: "1px solid rgba(16, 185, 129, 0.2)" }}>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "6px" }}>
                <span style={{ fontSize: "11px", fontWeight: "bold", color: "#10b981", textTransform: "uppercase" }}>
                  Credenciais da Conta PixUp
                </span>
                <span style={{ fontSize: "10px", padding: "1px 6px", borderRadius: "4px", background: "rgba(16, 185, 129, 0.2)", color: "#10b981" }}>
                  ATIVO
                </span>
              </div>
              <div style={{ fontSize: "12px", fontFamily: "monospace", color: "#fff", display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                <span>ID: {pixupForm.clientId}</span>
                <button
                  onClick={() => copyToClipboard(pixupForm.clientId, "pixup_client_id")}
                  style={{ background: "none", border: "none", color: "#10b981", cursor: "pointer", padding: "2px" }}
                >
                  {copiedKey === "pixup_client_id" ? <Check size={13} /> : <Copy size={13} />}
                </button>
              </div>
              <small style={{ color: "#888", fontSize: "11px", display: "block", marginTop: "2px" }}>
                Secret: {pixupForm.clientSecretMasked}
              </small>
            </div>

            <label className="admin-field">
              <span>Atualizar Client Secret</span>
              <input
                type="password"
                value={pixupForm.clientSecretInput}
                onChange={e => setPixupForm({ ...pixupForm, clientSecretInput: e.target.value })}
                placeholder="Nova client secret..."
              />
              <small style={{ color: "#888", fontSize: "11px" }}>Deixe em branco para manter a credencial atual.</small>
            </label>

            <label className="admin-field">
              <span>Webhook Postback URL</span>
              <input
                value={pixupForm.webhookUrl}
                onChange={e => setPixupForm({ ...pixupForm, webhookUrl: e.target.value })}
                placeholder="https://mandabet.com/api/webhooks/pixup"
              />
              <small style={{ color: "#888", fontSize: "11px" }}>URL enviada no campo postback_url das transações para notificação cashin.confirmed.</small>
            </label>

            <div style={{ marginTop: "16px", display: "flex", gap: "10px" }}>
              <button className="admin-primary full" disabled={busy} onClick={savePixupConfig}>
                <CheckCircle2 size={14} /> Salvar Credenciais PixUp
              </button>
            </div>
          </section>

          <section className="admin-card admin-form-card">
            <h3>Status & Saldo PixUp</h3>

            {/* PixUp Balance Card */}
            <div
              style={{
                background: "rgba(16, 185, 129, 0.05)",
                border: "1px solid rgba(16, 185, 129, 0.2)",
                borderRadius: "8px",
                padding: "14px",
                marginBottom: "16px"
              }}
            >
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                <span style={{ fontSize: "12px", color: "#aaa" }}>Saldo Disponível (Carteira PixUp)</span>
                <button
                  onClick={loadPixupData}
                  style={{ background: "none", border: "none", color: "#10b981", cursor: "pointer", display: "flex", alignItems: "center", gap: "4px", fontSize: "11px" }}
                >
                  <RefreshCw size={12} /> Atualizar saldo
                </button>
              </div>

              <div style={{ fontSize: "22px", fontWeight: "bold", color: "#10b981", margin: "6px 0" }}>
                {pixupBalance?.data?.balance !== undefined
                  ? `R$ ${Number(pixupBalance.data.balance).toFixed(2)}`
                  : pixupBalance?.balance !== undefined
                  ? `R$ ${Number(pixupBalance.balance).toFixed(2)}`
                  : "R$ 0,00"}
              </div>
            </div>

            <div style={{ display: "flex", flexDirection: "column", gap: "10px" }}>
              <button
                className="admin-primary full"
                disabled={busy}
                onClick={createPixupSingleTest}
                style={{ background: "linear-gradient(135deg, #10b981 0%, #059669 100%)" }}
              >
                <Play size={14} /> Gerar 1 Cobrança PIX de Teste (R$ 10,00)
              </button>

              <button
                className="admin-secondary full"
                disabled={batchBusy}
                onClick={() => triggerBatch10Pending("PIXUP")}
                style={{ borderColor: "rgba(16, 185, 129, 0.4)", color: "#10b981" }}
              >
                <Zap size={14} /> Disparar Lote com 10 Cobranças PixUp
              </button>
            </div>

            {pixupPendingTest && (
              <div className="dotfy-pending-test" style={{ marginTop: "16px" }}>
                <div className="dotfy-test-head">
                  <span>STATUS PIXUP</span>
                  <b style={{ color: "#10b981" }}>{pixupPendingTest.status || "PENDING"}</b>
                </div>
                {pixupPendingTest.qrCodeDataUrl && (
                  <div style={{ textAlign: "center", margin: "10px 0" }}>
                    <img src={pixupPendingTest.qrCodeDataUrl} alt="QR Code PixUp" style={{ width: "160px", borderRadius: "8px", border: "2px solid rgba(255,255,255,0.1)" }} />
                  </div>
                )}
                <div><span>ID Transação</span><code>{pixupPendingTest.transactionId}</code></div>
                <div><span>External ID</span><code>{pixupPendingTest.externalId}</code></div>
              </div>
            )}
          </section>
        </div>
      )}

      {/* TAB 2: DOTFY */}
      {activeTab === "dotfy" && (
        <div className="admin-two-cols">
          <section className="admin-card admin-form-card">
            <div className="integration-brand">
              <span className="dotfy-logo" style={{ background: "linear-gradient(135deg, #3b82f6 0%, #1d4ed8 100%)" }}>
                <CreditCard size={20} />
              </span>
              <div>
                <h3>Dotfy Cobranças</h3>
                <p>Endpoint: <code>https://app.dotfy.com.br/api/charges</code></p>
              </div>
            </div>

            <div className="fixed-credential-card" style={{ marginBottom: "14px" }}>
              <Key size={18} />
              <div style={{ flex: 1 }}>
                <span>Bearer API Key Dotfy</span>
                <b style={{ fontFamily: "monospace", fontSize: "12px" }}>{dotfyForm.apiKeyMasked}</b>
                <small>Token vk_live_* ativo com escopo charges:write</small>
              </div>
            </div>

            <label className="admin-field">
              <span>Atualizar API Key Dotfy</span>
              <input
                type="password"
                value={dotfyForm.apiKeyInput}
                onChange={e => setDotfyForm({ ...dotfyForm, apiKeyInput: e.target.value })}
                placeholder="vk_live_..."
              />
              <small style={{ color: "#888", fontSize: "11px" }}>Deixe em branco para manter a chave atual.</small>
            </label>

            <div style={{ marginTop: "16px" }}>
              <button className="admin-primary full" disabled={busy} onClick={saveDotfyConfig}>
                <CheckCircle2 size={14} /> Salvar Alterações Dotfy
              </button>
            </div>
          </section>

          <section className="admin-card admin-form-card">
            <h3>Status Dotfy</h3>
            <div className="dotfy-health" style={{ marginBottom: "16px" }}>
              <div><span>Status</span><b>{activeProvider === "DOTFY" ? "ATIVO" : "STANDBY"}</b></div>
              <div><span>API Key</span><b>CONFIGURADA</b></div>
              <div><span>Provedor</span><b style={{ color: "#3b82f6" }}>DOTFY API</b></div>
              <div><span>Moeda</span><b style={{ color: "#10b981" }}>BRL (PIX)</b></div>
            </div>

            {dotfyAccount && (
              <div style={{ background: "rgba(255,255,255,0.03)", padding: "12px", borderRadius: "8px", border: "1px solid rgba(255,255,255,0.08)", marginBottom: "16px" }}>
                <b>{dotfyAccount.name}</b>
                <div style={{ fontSize: "11px", color: "#aaa" }}>{dotfyAccount.email} · {dotfyAccount.document}</div>
                {dotfyBalance && (
                  <div style={{ marginTop: "8px", fontSize: "12px", color: "#10b981", fontWeight: "bold" }}>
                    Saldo Disponível: R$ {((dotfyBalance.available || 0) / 100).toFixed(2)}
                  </div>
                )}
              </div>
            )}

            <button className="admin-secondary full" disabled={busy} onClick={createDotfySingleTest}>
              <Play size={14} /> Teste PIX Dotfy (R$ 10,00)
            </button>

            {dotfyPendingTest && (
              <div className="dotfy-pending-test" style={{ marginTop: "16px" }}>
                <div className="dotfy-test-head"><span>STATUS DOTFY</span><b>{dotfyPendingTest.status}</b></div>
                {dotfyPendingTest.qrCodeDataUrl && <img src={dotfyPendingTest.qrCodeDataUrl} alt="QR Dotfy" style={{ width: "160px" }} />}
                <div><span>ID:</span> <code>{dotfyPendingTest.transactionId || dotfyPendingTest.id}</code></div>
              </div>
            )}
          </section>
        </div>
      )}

      {/* TAB 3: DOCUMENTAÇÃO CASH-IN */}
      {activeTab === "docs" && (
        <div className="admin-card" style={{ padding: "24px" }}>
          <div style={{ display: "flex", alignItems: "center", gap: "12px", marginBottom: "16px" }}>
            <div style={{ background: "rgba(168, 85, 247, 0.2)", padding: "10px", borderRadius: "8px", color: "#c084fc" }}>
              <Code size={22} />
            </div>
            <div>
              <h3 style={{ margin: 0, fontSize: "18px", color: "#fff" }}>Especificação da API Cash-in PixUp</h3>
              <p style={{ margin: "2px 0 0", color: "#aaa", fontSize: "12px" }}>
                Endpoint de criação de cobranças PIX, retorno de QR Code em tempo real e webhook de confirmação.
              </p>
            </div>
          </div>

          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "20px" }}>
            <div>
              <h4 style={{ color: "#10b981", fontSize: "14px", marginBottom: "8px" }}>Requisição: POST /v2/transactions/cashin</h4>
              <div style={{ background: "rgba(0,0,0,0.5)", padding: "14px", borderRadius: "8px", fontFamily: "monospace", fontSize: "11px", border: "1px solid rgba(255,255,255,0.1)", overflowX: "auto" }}>
                <pre style={{ margin: 0, color: "#a5f3fc" }}>{`curl -X POST https://api.pixupbr.com/v2/transactions/cashin \\
  -H "Authorization: Bearer <TOKEN>" \\
  -H "Content-Type: application/json" \\
  -d '{
    "amount": 100.00,
    "currency": "BRL",
    "external_id": "order_001",
    "payer": {
      "name": "João Silva",
      "document": "11370243480",
      "email": "joao@email.com"
    },
    "postback_url": "https://mandabet.com/api/webhooks/pixup"
  }'`}</pre>
              </div>

              <h4 style={{ color: "#38bdf8", fontSize: "14px", marginTop: "16px", marginBottom: "8px" }}>Parâmetros Principais</h4>
              <table style={{ width: "100%", fontSize: "12px", borderCollapse: "collapse" }}>
                <thead>
                  <tr style={{ borderBottom: "1px solid rgba(255,255,255,0.1)", textAlign: "left", color: "#888" }}>
                    <th style={{ padding: "6px" }}>Campo</th>
                    <th style={{ padding: "6px" }}>Tipo</th>
                    <th style={{ padding: "6px" }}>Descrição</th>
                  </tr>
                </thead>
                <tbody>
                  <tr style={{ borderBottom: "1px solid rgba(255,255,255,0.05)" }}>
                    <td style={{ padding: "6px", fontFamily: "monospace", color: "#10b981" }}>amount</td>
                    <td style={{ padding: "6px", color: "#aaa" }}>number</td>
                    <td style={{ padding: "6px" }}>Valor da cobrança (min: R$ 1,00)</td>
                  </tr>
                  <tr style={{ borderBottom: "1px solid rgba(255,255,255,0.05)" }}>
                    <td style={{ padding: "6px", fontFamily: "monospace", color: "#10b981" }}>currency</td>
                    <td style={{ padding: "6px", color: "#aaa" }}>string</td>
                    <td style={{ padding: "6px" }}>Moeda ("BRL", "USDT", etc.)</td>
                  </tr>
                  <tr style={{ borderBottom: "1px solid rgba(255,255,255,0.05)" }}>
                    <td style={{ padding: "6px", fontFamily: "monospace", color: "#10b981" }}>external_id</td>
                    <td style={{ padding: "6px", color: "#aaa" }}>string</td>
                    <td style={{ padding: "6px" }}>Identificador único (idempotência)</td>
                  </tr>
                  <tr style={{ borderBottom: "1px solid rgba(255,255,255,0.05)" }}>
                    <td style={{ padding: "6px", fontFamily: "monospace", color: "#10b981" }}>payer.document</td>
                    <td style={{ padding: "6px", color: "#aaa" }}>string</td>
                    <td style={{ padding: "6px" }}>CPF ou CNPJ do pagador</td>
                  </tr>
                  <tr style={{ borderBottom: "1px solid rgba(255,255,255,0.05)" }}>
                    <td style={{ padding: "6px", fontFamily: "monospace", color: "#10b981" }}>postback_url</td>
                    <td style={{ padding: "6px", color: "#aaa" }}>string</td>
                    <td style={{ padding: "6px" }}>URL HTTPS para webhook cashin.confirmed</td>
                  </tr>
                </tbody>
              </table>
            </div>

            <div>
              <h4 style={{ color: "#34d399", fontSize: "14px", marginBottom: "8px" }}>Resposta de Sucesso (HTTP 200)</h4>
              <div style={{ background: "rgba(0,0,0,0.5)", padding: "14px", borderRadius: "8px", fontFamily: "monospace", fontSize: "11px", border: "1px solid rgba(255,255,255,0.1)", overflowX: "auto" }}>
                <pre style={{ margin: 0, color: "#86efac" }}>{`{
  "success": true,
  "data": {
    "transaction_id": "bc29f8989cc0ab75a9c4a691e716bbf4",
    "external_id": "order_001",
    "currency": "BRL",
    "amount": 100.00,
    "fee": 0.30,
    "payment_method": "pix",
    "payment_info": {
      "qrcode": "00020101021226640014br.gov.bcb.pix...",
      "expiration": 3600,
      "expires_at": "2026-04-04T11:20:53-03:00"
    },
    "status": "pending",
    "postback_url": "https://mandabet.com/api/webhooks/pixup",
    "created_at": "2026-04-04T10:20:53-03:00"
  }
}`}</pre>
              </div>

              <h4 style={{ color: "#fbbf24", fontSize: "14px", marginTop: "16px", marginBottom: "8px" }}>Webhook Notificação (cashin.confirmed)</h4>
              <div style={{ background: "rgba(0,0,0,0.5)", padding: "14px", borderRadius: "8px", fontFamily: "monospace", fontSize: "11px", border: "1px solid rgba(255,255,255,0.1)", overflowX: "auto" }}>
                <pre style={{ margin: 0, color: "#fde047" }}>{`Headers:
X-Webhook-Event: cashin.confirmed
X-Webhook-Id: evt_98fbc8a1b
Content-Type: application/json

Payload:
{
  "event": "cashin.confirmed",
  "transaction_id": "bc29f8989cc0ab75a9c4a691e716bbf4",
  "data": {
    "transaction_id": "bc29f8989cc0ab75a9c4a691e716bbf4",
    "external_id": "order_001",
    "amount": 100.00,
    "status": "confirmed"
  }
}`}</pre>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* TAB 4: LOTE DE TESTES (10 PENDENTES) */}
      {activeTab === "batch" && (
        <div className="admin-card" style={{ padding: "24px" }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "20px", flexWrap: "wrap", gap: "12px" }}>
            <div>
              <h3 style={{ margin: 0, fontSize: "18px", color: "#fff" }}>Lote de Cobranças PIX Pendentes de Teste</h3>
              <p style={{ margin: "2px 0 0", color: "#aaa", fontSize: "12px" }}>
                {batchResults.length > 0
                  ? `Foram geradas ${batchResults.length} cobranças reais pendentes via ${batchResults[0]?.provider === "SAFIRION" ? "Safirion Pag" : "PixUp"}.`
                  : "Nenhum lote gerado na sessão atual. Clique no botão abaixo para disparar 10 PIX pendentes."}
              </p>
            </div>
            <button
              className="admin-primary"
              disabled={batchBusy}
              onClick={() => triggerBatch10Pending()}
              style={{ background: "linear-gradient(135deg, #06b6d4 0%, #0284c7 100%)" }}
            >
              <Zap size={14} className={batchBusy ? "spin" : ""} /> {batchBusy ? "Disparando 10 PIX..." : "Disparar 10 Pendentes de Teste"}
            </button>
          </div>

          {batchResults.length > 0 && (
            <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(280px, 1fr))", gap: "16px" }}>
              {batchResults.map((item, idx) => {
                const isSafirion = item.provider === "SAFIRION";
                return (
                  <div
                    key={idx}
                    style={{
                      background: "rgba(255,255,255,0.03)",
                      border: "1px solid rgba(255,255,255,0.08)",
                      borderRadius: "10px",
                      padding: "16px",
                      display: "flex",
                      flexDirection: "column",
                      alignItems: "center"
                    }}
                  >
                    <div style={{ width: "100%", display: "flex", justifyContent: "space-between", marginBottom: "8px", fontSize: "12px" }}>
                      <span style={{ fontWeight: "bold", color: isSafirion ? "#22d3ee" : "#10b981" }}>
                        PIX #{item.index || idx + 1}
                      </span>
                      <span
                        style={{
                          padding: "2px 6px",
                          borderRadius: "4px",
                          background: isSafirion ? "rgba(6, 182, 212, 0.2)" : "rgba(16, 185, 129, 0.2)",
                          color: isSafirion ? "#22d3ee" : "#34d399",
                          fontSize: "10px",
                          fontWeight: "bold"
                        }}
                      >
                        {isSafirion ? "Safirion Pag" : "PixUp"}
                      </span>
                    </div>

                    {item.qrCodeImage ? (
                      <img
                        src={item.qrCodeImage}
                        alt={`QR Code #${idx + 1}`}
                        style={{ width: "150px", height: "150px", borderRadius: "8px", margin: "6px 0", border: "1px solid rgba(255,255,255,0.1)" }}
                      />
                    ) : (
                      <div style={{ width: "150px", height: "150px", background: "rgba(0,0,0,0.3)", borderRadius: "8px", display: "flex", alignItems: "center", justifyContent: "center", margin: "6px 0" }}>
                        <Zap size={32} color={isSafirion ? "#22d3ee" : "#10b981"} />
                      </div>
                    )}

                    <div style={{ width: "100%", fontSize: "14px", fontWeight: "bold", color: "#fff", textAlign: "center", margin: "4px 0" }}>
                      R$ {Number(item.amount || 10).toFixed(2)}
                    </div>

                    <div style={{ width: "100%", fontSize: "10px", color: "#888", marginTop: "6px" }}>
                      <div style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                        <b>ID:</b> <code style={{ color: "#a5f3fc" }}>{item.transactionId || item.id || "—"}</code>
                      </div>
                      <div style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", marginTop: "2px" }}>
                        <b>Ref:</b>{" "}
                        <code style={{ color: isSafirion ? "#22d3ee" : "#10b981" }}>
                          {item.reference || item.externalId || "—"}
                        </code>
                      </div>
                    </div>

                    {item.pixPayload && (
                      <button
                        onClick={() => copyToClipboard(item.pixPayload, `batch_${idx}`)}
                        style={{
                          marginTop: "10px",
                          width: "100%",
                          padding: "6px 10px",
                          borderRadius: "6px",
                          background: copiedKey === `batch_${idx}` ? "#10b981" : "rgba(255,255,255,0.06)",
                          border: "1px solid rgba(255,255,255,0.1)",
                          color: "#fff",
                          fontSize: "11px",
                          fontWeight: "bold",
                          cursor: "pointer",
                          display: "flex",
                          alignItems: "center",
                          justifyContent: "center",
                          gap: "6px"
                        }}
                      >
                        {copiedKey === `batch_${idx}` ? <Check size={12} /> : <Copy size={12} />}
                        {copiedKey === `batch_${idx}` ? "PIX Copiado!" : "Copiar Código PIX"}
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}
    </>
  );
}
