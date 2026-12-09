import { useState, useEffect, useMemo } from "react";
import {
  Network, Search, Copy, Check, RefreshCw, DollarSign,
  TrendingUp, MousePointerClick, UserPlus, Wallet, Sparkles,
  CheckCircle2, Eye, Pencil, X, CreditCard, AlertCircle
} from "lucide-react";
import { adminApi, invalidateAdminCache } from "../../lib/adminApi";
import { PageTitle, money, fmtDate } from "./AdminComponents";

interface AffiliateForm {
  uid: string;
  code: string;
  commissionPercent: number;
  cpaAmount: number;
  model: "DEPOSIT" | "CPA" | "HYBRID";
  status: "ACTIVE" | "PAUSED";
}

const DEFAULT_FORM: AffiliateForm = {
  uid: "",
  code: "",
  commissionPercent: 20,
  cpaAmount: 0,
  model: "DEPOSIT",
  status: "ACTIVE",
};

export default function AffiliatesPage() {
  const [items, setItems] = useState<any[]>([]);
  const [form, setForm] = useState<AffiliateForm>(DEFAULT_FORM);
  const [editingUid, setEditingUid] = useState<string | null>(null);
  const [msg, setMsg] = useState<{ text: string; isError?: boolean } | null>(null);
  const [loading, setLoading] = useState(false);
  const [reconciling, setReconciling] = useState(false);
  const [saving, setSaving] = useState(false);
  const [copiedCode, setCopiedCode] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState<"ALL" | "ACTIVE" | "PAUSED">("ALL");

  // Drill-down tracking modal state
  const [detailsOpen, setDetailsOpen] = useState(false);
  const [detailsLoading, setDetailsLoading] = useState(false);
  const [detailsData, setDetailsData] = useState<{
    affiliate: any;
    clicks: any[];
    referrals: any[];
    transactions: any[];
  } | null>(null);
  const [detailsTab, setDetailsTab] = useState<"referrals" | "clicks" | "transactions">("referrals");

  // Inline payout state (no window.prompt / window.confirm)
  const [payoutOpen, setPayoutOpen] = useState(false);
  const [payoutAmount, setPayoutAmount] = useState("");
  const [payoutNote, setPayoutNote] = useState("");
  const [payoutBusy, setPayoutBusy] = useState(false);

  const load = async (forceFresh = false) => {
    setLoading(true);
    try {
      if (forceFresh) invalidateAdminCache("/api/admin/affiliates");
      const d: any = await adminApi("/api/admin/affiliates");
      setItems(Array.isArray(d?.affiliates) ? d.affiliates : []);
    } catch (e: any) {
      setMsg({ text: e?.message || "Erro ao carregar afiliados.", isError: true });
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { void load(true); }, []);

  async function reconcileUnattributed() {
    setReconciling(true);
    setMsg(null);
    try {
      const res: any = await adminApi("/api/admin/affiliates/reconcile-unattributed", { method: "POST" });
      const s = res?.summary || {};
      setMsg({
        text: `Atribuição concluída: ${s.usersReferredBackfilled || 0} indicados vinculados, ${s.depositsAttributed || 0} depósitos atribuídos, ${s.clicksBackfilled || 0} cliques associados e ${s.affiliatesSynced || 0} afiliados sincronizados.`,
      });
      await load(true);
    } catch (e: any) {
      setMsg({ text: e?.message || "Erro ao atribuir registros pendentes.", isError: true });
    } finally {
      setReconciling(false);
    }
  }

  async function saveAffiliate() {
    const cleanUid = form.uid.trim();
    const cleanCode = form.code.trim().toUpperCase().replace(/[^A-Z0-9_-]/g, "");
    if (!cleanUid || !cleanCode || cleanCode.length < 2) {
      setMsg({ text: "Informe o UID do usuário e um Código válido (mín. 2 caracteres).", isError: true });
      return;
    }
    setSaving(true);
    setMsg(null);
    try {
      await adminApi("/api/admin/affiliates", {
        method: "POST",
        body: JSON.stringify({
          uid: cleanUid,
          code: cleanCode,
          model: form.model,
          commissionPercent: Number(form.commissionPercent || 0),
          cpaAmount: Number(form.cpaAmount || 0),
          status: form.status,
        }),
      });
      setMsg({
        text: editingUid
          ? `Afiliado ${cleanCode} atualizado preservando todas as métricas.`
          : `Afiliado ${cleanCode} salvo com sucesso!`,
      });
      setForm(DEFAULT_FORM);
      setEditingUid(null);
      await load(true);
    } catch (e: any) {
      setMsg({ text: e?.message || "Erro ao salvar afiliado.", isError: true });
    } finally {
      setSaving(false);
    }
  }

  function startEdit(item: any) {
    const m = String(item.model || "DEPOSIT").toUpperCase();
    const validModel: "DEPOSIT" | "CPA" | "HYBRID" =
      m === "CPA" || m === "HYBRID" ? m : "DEPOSIT";
    const s = String(item.status || "ACTIVE").toUpperCase() === "PAUSED" ? "PAUSED" : "ACTIVE";
    setEditingUid(item.uid);
    setForm({
      uid: String(item.uid || ""),
      code: String(item.code || ""),
      commissionPercent: Number(item.commissionPercent ?? 20),
      cpaAmount: Number(item.cpaAmount || 0),
      model: validModel,
      status: s,
    });
    setMsg(null);
  }

  function cancelEdit() {
    setEditingUid(null);
    setForm(DEFAULT_FORM);
  }

  async function openDetails(uid: string) {
    setDetailsOpen(true);
    setDetailsLoading(true);
    setDetailsTab("referrals");
    setPayoutOpen(false);
    setPayoutAmount("");
    setPayoutNote("");
    try {
      invalidateAdminCache(`/api/admin/affiliates/${encodeURIComponent(uid)}/details`);
      const d: any = await adminApi(`/api/admin/affiliates/${encodeURIComponent(uid)}/details`);
      setDetailsData({
        affiliate: d.affiliate,
        clicks: Array.isArray(d.clicks) ? d.clicks : [],
        referrals: Array.isArray(d.referrals) ? d.referrals : [],
        transactions: Array.isArray(d.transactions) ? d.transactions : [],
      });
      if (d?.affiliate?.commissionBalance > 0) {
        setPayoutAmount(String(Number(d.affiliate.commissionBalance).toFixed(2)));
      }
    } catch (e: any) {
      setMsg({ text: e?.message || "Erro ao carregar detalhes de rastreamento.", isError: true });
      setDetailsOpen(false);
    } finally {
      setDetailsLoading(false);
    }
  }

  async function handleConfirmPayout() {
    if (!detailsData?.affiliate?.uid) return;
    const numericAmount = Number(String(payoutAmount).replace(",", "."));
    if (!Number.isFinite(numericAmount) || numericAmount <= 0) {
      setMsg({ text: "Informe um valor válido maior que zero para o pagamento.", isError: true });
      return;
    }
    setPayoutBusy(true);
    try {
      const res: any = await adminApi(`/api/admin/affiliates/${encodeURIComponent(detailsData.affiliate.uid)}/payout`, {
        method: "POST",
        body: JSON.stringify({
          amount: numericAmount,
          note: payoutNote.trim() || "Pagamento de comissão liquidado pelo admin",
        }),
      });
      setMsg({
        text: `Pagamento de ${money(res?.payoutAmount ?? numericAmount)} registrado. Novo saldo: ${money(res?.newBalance ?? 0)}.`,
      });
      setPayoutOpen(false);
      setPayoutNote("");
      await Promise.all([load(true), openDetails(detailsData.affiliate.uid)]);
    } catch (e: any) {
      setMsg({ text: e?.message || "Erro ao registrar pagamento de comissão.", isError: true });
    } finally {
      setPayoutBusy(false);
    }
  }

  function handleCopyLink(code: string) {
    const origin = typeof window !== "undefined" ? window.location.origin : "";
    const refLink = `${origin}/?ref=${encodeURIComponent(code)}`;
    if (navigator?.clipboard) {
      navigator.clipboard.writeText(refLink).then(() => {
        setCopiedCode(code);
        setTimeout(() => setCopiedCode(null), 2500);
      }).catch(() => {});
    }
  }

  function generateRandomCode() {
    const rand = Math.random().toString(36).substring(2, 7).toUpperCase();
    setForm((prev) => ({ ...prev, code: `PARCEIRO_${rand}` }));
  }

  const summary = useMemo(() => {
    let activeCount = 0;
    let clicks = 0;
    let regs = 0;
    let depositors = 0;
    let depositsVolume = 0;
    let totalComm = 0;
    let totalEarned = 0;
    for (const item of items) {
      if (String(item.status || "ACTIVE").toUpperCase() !== "PAUSED") activeCount += 1;
      clicks += Number(item.clicks || 0);
      regs += Number(item.registrations || 0);
      depositors += Number(item.depositors || 0);
      depositsVolume += Number(item.depositsVolume || 0);
      totalComm += Number(item.commissionBalance || 0);
      totalEarned += Number(item.totalCommissionEarned || item.commissionBalance || 0);
    }
    return {
      total: items.length,
      activeCount,
      clicks,
      regs,
      depositors,
      depositsVolume,
      totalComm,
      totalEarned,
      clickToRegRate: clicks > 0 ? ((regs / clicks) * 100).toFixed(1) : "0.0",
      conversionRate: regs > 0 ? ((depositors / regs) * 100).toFixed(1) : "0.0",
    };
  }, [items]);

  const filtered = useMemo(() => {
    return items.filter((x) => {
      if (statusFilter !== "ALL") {
        const s = String(x.status || "ACTIVE").toUpperCase();
        if (s !== statusFilter) return false;
      }
      if (!search.trim()) return true;
      const term = search.toLowerCase();
      return (
        String(x.code || "").toLowerCase().includes(term) ||
        String(x.uid || "").toLowerCase().includes(term) ||
        String(x.email || "").toLowerCase().includes(term) ||
        String(x.displayName || "").toLowerCase().includes(term) ||
        String(x.model || "").toLowerCase().includes(term)
      );
    });
  }, [items, search, statusFilter]);

  const modelBadge = (rawModel: string) => {
    const m = String(rawModel || "DEPOSIT").toUpperCase();
    if (m === "CPA") {
      return {
        label: "CPA (FTD)",
        bg: "rgba(168, 85, 247, 0.15)",
        color: "#c084fc",
        border: "rgba(168, 85, 247, 0.3)",
      };
    }
    if (m === "HYBRID") {
      return {
        label: "Híbrido",
        bg: "rgba(245, 158, 11, 0.15)",
        color: "#fbbf24",
        border: "rgba(245, 158, 11, 0.35)",
      };
    }
    return {
      label: "Depósito (%)",
      bg: "rgba(34, 197, 94, 0.15)",
      color: "#4ade80",
      border: "rgba(34, 197, 94, 0.3)",
    };
  };

  return (
    <>
      <PageTitle
        eyebrow="AQUISIÇÃO & PARCERIAS"
        title="Afiliados & Rastreamento"
        text="Rastreamento 100% reconciliado de cliques, cadastros, depositantes (FTD), volume depositado e comissões por Depósito, CPA ou Híbrido."
        action={
          <div style={{ display: "flex", gap: "8px", flexWrap: "wrap" }}>
            <button className="admin-primary" disabled={reconciling || loading} onClick={() => void reconcileUnattributed()}>
              <Sparkles size={14} className={reconciling ? "animate-spin" : ""} />
              {reconciling ? "Atribuindo..." : "Atribuir Pendentes"}
            </button>
            <button className="admin-secondary" disabled={loading} onClick={() => void load(true)}>
              <RefreshCw size={14} className={loading ? "animate-spin" : ""} />
              {loading ? "Atualizando..." : "Atualizar"}
            </button>
          </div>
        }
      />

      {msg && (
        <div
          style={{
            background: msg.isError ? "rgba(244, 63, 94, 0.15)" : "rgba(34, 197, 94, 0.15)",
            border: `1px solid ${msg.isError ? "rgba(244, 63, 94, 0.3)" : "rgba(34, 197, 94, 0.3)"}`,
            color: msg.isError ? "#fda4af" : "#4ade80",
            padding: "10px 14px",
            borderRadius: "8px",
            marginBottom: "16px",
            fontSize: "12px",
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            gap: "8px",
          }}
        >
          <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
            {msg.isError ? <AlertCircle size={16} /> : <CheckCircle2 size={16} />}
            <span>{msg.text}</span>
          </div>
          <button
            type="button"
            onClick={() => setMsg(null)}
            style={{ background: "transparent", border: "none", color: "inherit", cursor: "pointer", padding: "2px" }}
            aria-label="Fechar aviso"
          >
            <X size={14} />
          </button>
        </div>
      )}

      {/* Grid de Métricas Reconciliadas */}
      <div className="users-kpi-grid" style={{ gridTemplateColumns: "repeat(auto-fit, minmax(175px, 1fr))" }}>
        <div className="user-kpi-card red">
          <div className="kpi-head">
            <span style={{ color: "#ff5267" }}>Afiliados</span>
            <Network size={16} style={{ color: "#ff5267" }} />
          </div>
          <strong style={{ color: "#ff5267" }}>{summary.activeCount}</strong>
          <small>{summary.total} cadastrados no total</small>
        </div>

        <div className="user-kpi-card cyan">
          <div className="kpi-head">
            <span>Cliques Únicos</span>
            <MousePointerClick size={16} style={{ color: "#38bdf8" }} />
          </div>
          <strong style={{ color: "#38bdf8" }}>{summary.clicks.toLocaleString()}</strong>
          <small>{summary.clickToRegRate}% viraram cadastro</small>
        </div>

        <div className="user-kpi-card emerald">
          <div className="kpi-head">
            <span>Depositantes (FTD)</span>
            <UserPlus size={16} style={{ color: "#34d399" }} />
          </div>
          <strong style={{ color: "#34d399" }}>{summary.depositors}</strong>
          <small>{summary.regs} cadastros ({summary.conversionRate}% FTD)</small>
        </div>

        <div className="user-kpi-card amber">
          <div className="kpi-head">
            <span>Volume Depositado</span>
            <TrendingUp size={16} style={{ color: "#fbbf24" }} />
          </div>
          <strong style={{ color: "#fbbf24" }}>{money(summary.depositsVolume)}</strong>
          <small>Recargas PIX de indicados</small>
        </div>

        <div className="user-kpi-card rose">
          <div className="kpi-head">
            <span>Saldo a Pagar</span>
            <Wallet size={16} style={{ color: "#fb7185" }} />
          </div>
          <strong style={{ color: "#fb7185" }}>{money(summary.totalComm)}</strong>
          <small>Total gerado: {money(summary.totalEarned)}</small>
        </div>
      </div>

      {/* Banner de Status */}
      <div
        style={{
          background: "rgba(16, 185, 129, 0.08)",
          border: "1px solid rgba(16, 185, 129, 0.25)",
          borderRadius: "8px",
          padding: "12px 16px",
          marginBottom: "16px",
          display: "flex",
          alignItems: "center",
          gap: "10px",
        }}
      >
        <div
          style={{
            width: "32px",
            height: "32px",
            borderRadius: "50%",
            background: "rgba(16, 185, 129, 0.2)",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            color: "#34d399",
            flexShrink: 0,
          }}
        >
          <CheckCircle2 size={18} />
        </div>
        <div>
          <b style={{ color: "#34d399", fontSize: "13px", display: "block" }}>
            Rastreamento Idempotente e Reconciliado em Tempo Real
          </b>
          <span style={{ color: "#cbd5e1", fontSize: "11px" }}>
            Cliques deduplicados por ClickID, cadastros vinculados no primeiro toque (sem auto-indicação) e comissões calculadas exatamente uma vez por pagamento PIX aprovado.
          </span>
        </div>
      </div>

      <div className="admin-two-cols unequal">
        {/* Formulário de Criação / Edição */}
        <div className="admin-card admin-form-card" style={{ borderLeft: `3px solid ${editingUid ? "#38bdf8" : "#ef233c"}` }}>
          <div className="flex items-center justify-between gap-2 mb-3">
            <div>
              <span style={{ fontSize: "8px", color: editingUid ? "#38bdf8" : "#ef233c", fontWeight: 800, textTransform: "uppercase" }}>
                {editingUid ? "MODO EDIÇÃO (MÉTRICAS PRESERVADAS)" : "CONFIGURAÇÃO DE PARCERIA"}
              </span>
              <h3 style={{ margin: "2px 0 0", fontSize: "14px", color: "#fff" }}>
                {editingUid ? `Editar ${form.code}` : "Personalizar Afiliado"}
              </h3>
              <p style={{ margin: "2px 0 0", fontSize: "10px", color: "#94a3b8" }}>
                Ajuste código, modelo (% Depósito, CPA ou Híbrido), taxas e status sem zerar cliques ou comissões.
              </p>
            </div>
            <Sparkles size={16} style={{ color: editingUid ? "#38bdf8" : "#ef233c" }} />
          </div>

          <label className="admin-field">
            <span>UID do Usuário na Plataforma</span>
            <input
              value={form.uid}
              disabled={Boolean(editingUid)}
              onChange={(e) => setForm({ ...form, uid: e.target.value })}
              placeholder="Ex.: cF1vPZt..."
            />
          </label>

          <label className="admin-field">
            <span>Código Personalizado (Link Ref)</span>
            <div style={{ display: "flex", gap: "6px" }}>
              <input
                value={form.code}
                onChange={(e) => setForm({ ...form, code: e.target.value.toUpperCase().replace(/[^A-Z0-9_-]/g, "") })}
                placeholder="Ex.: PARCEIRO_01"
                style={{ flex: 1 }}
              />
              <button
                type="button"
                className="admin-secondary"
                onClick={generateRandomCode}
                style={{ padding: "0 10px", fontSize: "10px" }}
              >
                Gerar
              </button>
            </div>
          </label>

          <div className="admin-form-grid">
            <label className="admin-field">
              <span>Modelo de Comissão</span>
              <select
                value={form.model}
                onChange={(e) => setForm({ ...form, model: e.target.value as AffiliateForm["model"] })}
              >
                <option value="DEPOSIT">Depósito (% de cada recarga)</option>
                <option value="CPA">CPA Fixo (1º Depósito FTD)</option>
                <option value="HYBRID">Híbrido (% Depósito + CPA)</option>
              </select>
            </label>

            <label className="admin-field">
              <span>Status do Link</span>
              <select
                value={form.status}
                onChange={(e) => setForm({ ...form, status: e.target.value as AffiliateForm["status"] })}
              >
                <option value="ACTIVE">Ativo</option>
                <option value="PAUSED">Pausado</option>
              </select>
            </label>
          </div>

          <div className="admin-form-grid">
            {form.model !== "CPA" && (
              <label className="admin-field">
                <span>Comissão sobre Depósito (%)</span>
                <input
                  type="number"
                  min={0}
                  max={100}
                  step="0.5"
                  value={form.commissionPercent}
                  onChange={(e) => setForm({ ...form, commissionPercent: Number(e.target.value) })}
                />
              </label>
            )}

            {(form.model === "CPA" || form.model === "HYBRID") && (
              <label className="admin-field">
                <span>Valor do CPA por FTD (R$)</span>
                <input
                  type="number"
                  min={0}
                  step="1"
                  value={form.cpaAmount}
                  onChange={(e) => setForm({ ...form, cpaAmount: Number(e.target.value) })}
                  placeholder="Ex.: 30"
                />
              </label>
            )}
          </div>

          <div style={{ display: "flex", gap: "8px", marginTop: "8px" }}>
            <button
              type="button"
              className="admin-primary full"
              style={{ background: editingUid ? "#0284c7" : "#ef233c", color: "#fff", fontWeight: 800 }}
              onClick={saveAffiliate}
              disabled={saving}
            >
              {saving ? "Salvando..." : editingUid ? "Atualizar Afiliado" : "Salvar Parceria"}
            </button>
            {editingUid && (
              <button type="button" className="admin-secondary" onClick={cancelEdit}>
                Cancelar
              </button>
            )}
          </div>
        </div>

        {/* Tabela de Afiliados */}
        <div className="admin-card admin-table-wrap">
          <div className="flex items-center justify-between gap-3 mb-3 flex-wrap">
            <div>
              <h3 style={{ margin: 0, fontSize: "13px" }}>Afiliados ({filtered.length})</h3>
              <span style={{ fontSize: "10px", color: "#10b981", fontWeight: 600 }}>
                Dados consolidados sem duplicidade
              </span>
            </div>
            <div style={{ display: "flex", alignItems: "center", gap: "8px", flexWrap: "wrap" }}>
              <select
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value as any)}
                style={{
                  background: "#29111c",
                  border: "1px solid #411c2b",
                  borderRadius: "6px",
                  padding: "5px 8px",
                  fontSize: "11px",
                  color: "#fff",
                }}
              >
                <option value="ALL">Todos status</option>
                <option value="ACTIVE">Ativos</option>
                <option value="PAUSED">Pausados</option>
              </select>
              <div style={{ position: "relative", width: "200px" }}>
                <Search size={13} style={{ position: "absolute", left: "10px", top: "50%", transform: "translateY(-50%)", color: "#666" }} />
                <input
                  type="text"
                  placeholder="Buscar código, email ou UID..."
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  style={{
                    background: "#29111c",
                    border: "1px solid #411c2b",
                    borderRadius: "6px",
                    padding: "5px 10px 5px 28px",
                    fontSize: "11px",
                    color: "#fff",
                    width: "100%",
                  }}
                />
              </div>
            </div>
          </div>

          <table>
            <thead>
              <tr>
                <th>Código / Link</th>
                <th>Jogador / Email</th>
                <th>Modelo & Taxa</th>
                <th>Cliques</th>
                <th>Cadastros</th>
                <th>FTD (Conv.)</th>
                <th>Volume PIX</th>
                <th>Comissão</th>
                <th>Ações</th>
              </tr>
            </thead>
            <tbody>
              {filtered.length === 0 ? (
                <tr>
                  <td colSpan={9} style={{ textAlign: "center", padding: "30px", color: "#888" }}>
                    Nenhum afiliado encontrado.
                  </td>
                </tr>
              ) : (
                filtered.map((x) => {
                  const isCopied = copiedCode === x.code;
                  const badge = modelBadge(x.model);
                  const isPaused = String(x.status || "ACTIVE").toUpperCase() === "PAUSED";
                  const convRate = Number(x.registrations || 0) > 0
                    ? ((Number(x.depositors || 0) / Number(x.registrations || 0)) * 100).toFixed(0)
                    : "0";
                  return (
                    <tr key={x.uid || x.id} style={{ opacity: isPaused ? 0.65 : 1 }}>
                      <td>
                        <div style={{ display: "flex", flexDirection: "column", gap: "4px" }}>
                          <div className="flex items-center gap-2">
                            <b style={{ color: "#ff5267" }}>{x.code}</b>
                            {isPaused && (
                              <span style={{ fontSize: "8px", padding: "1px 5px", borderRadius: "4px", background: "rgba(245,158,11,0.18)", color: "#fbbf24", fontWeight: 700 }}>
                                PAUSADO
                              </span>
                            )}
                          </div>
                          <button
                            type="button"
                            onClick={() => handleCopyLink(x.code)}
                            title="Copiar Link de Afiliado"
                            style={{
                              background: "rgba(239,35,60, 0.15)",
                              border: "1px solid rgba(239,35,60, 0.3)",
                              color: isCopied ? "#34d399" : "#ff5267",
                              borderRadius: "5px",
                              padding: "2px 6px",
                              fontSize: "9px",
                              display: "inline-flex",
                              alignItems: "center",
                              gap: "3px",
                              cursor: "pointer",
                              width: "fit-content",
                            }}
                          >
                            {isCopied ? <Check size={10} /> : <Copy size={10} />}
                            {isCopied ? "Copiado!" : "Copiar Link"}
                          </button>
                        </div>
                      </td>
                      <td>
                        <div style={{ display: "flex", flexDirection: "column", gap: "2px" }}>
                          <b style={{ color: "#fff", fontSize: "11px" }}>{x.displayName || x.email || "Jogador"}</b>
                          {x.email && <span style={{ color: "#888", fontSize: "10px" }}>{x.email}</span>}
                          <code>{String(x.uid || "").slice(0, 10)}…</code>
                        </div>
                      </td>
                      <td>
                        <div style={{ display: "flex", flexDirection: "column", gap: "4px" }}>
                          <span
                            style={{
                              fontSize: "9px",
                              fontWeight: 700,
                              padding: "2px 6px",
                              borderRadius: "4px",
                              background: badge.bg,
                              color: badge.color,
                              border: `1px solid ${badge.border}`,
                              width: "fit-content",
                            }}
                          >
                            {badge.label}
                          </span>
                          <strong style={{ color: "#fff", fontSize: "11px" }}>
                            {x.model === "CPA"
                              ? money(x.cpaAmount || 0)
                              : x.model === "HYBRID"
                                ? `${x.commissionPercent}% + ${money(x.cpaAmount || 0)}`
                                : `${x.commissionPercent}%`}
                          </strong>
                        </div>
                      </td>
                      <td>{x.clicks || 0}</td>
                      <td>
                        <span style={{ color: "#a855f7", fontWeight: 700 }}>
                          {x.registrations || 0}
                        </span>
                      </td>
                      <td>
                        <div style={{ display: "flex", flexDirection: "column" }}>
                          <span style={{ color: "#34d399", fontWeight: 700 }}>{x.depositors || 0}</span>
                          <small style={{ color: "#94a3b8", fontSize: "9px" }}>{convRate}% conv.</small>
                        </div>
                      </td>
                      <td>
                        <span style={{ color: "#fbbf24", fontWeight: 700 }}>
                          {money(x.depositsVolume || 0)}
                        </span>
                      </td>
                      <td>
                        <div style={{ display: "flex", flexDirection: "column" }}>
                          <strong style={{ color: "#4ade80" }}>{money(x.commissionBalance || 0)}</strong>
                          {Number(x.totalCommissionEarned || 0) > Number(x.commissionBalance || 0) && (
                            <small style={{ color: "#94a3b8", fontSize: "9px" }}>
                              Total: {money(x.totalCommissionEarned)}
                            </small>
                          )}
                        </div>
                      </td>
                      <td>
                        <div style={{ display: "flex", gap: "6px" }}>
                          <button
                            type="button"
                            className="admin-secondary"
                            onClick={() => void openDetails(x.uid)}
                            title="Ver cliques, indicados, comissões e pagar"
                            style={{ padding: "4px 8px", fontSize: "10px", display: "inline-flex", alignItems: "center", gap: "4px" }}
                          >
                            <Eye size={12} /> Detalhes
                          </button>
                          <button
                            type="button"
                            className="admin-secondary"
                            onClick={() => startEdit(x)}
                            title="Editar configuração"
                            style={{ padding: "4px 8px", fontSize: "10px", display: "inline-flex", alignItems: "center", gap: "4px" }}
                          >
                            <Pencil size={12} /> Editar
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Modal de Detalhes de Rastreamento & Pagamento */}
      {detailsOpen && (
        <div
          onClick={() => setDetailsOpen(false)}
          style={{
            position: "fixed",
            inset: 0,
            background: "rgba(0,0,0,0.72)",
            zIndex: 1000,
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            padding: "16px",
          }}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            style={{
              background: "#1a0b12",
              border: "1px solid #411c2b",
              borderRadius: "14px",
              width: "100%",
              maxWidth: "920px",
              maxHeight: "88vh",
              overflowY: "auto",
              padding: "20px",
              color: "#fff",
            }}
          >
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "12px", marginBottom: "14px" }}>
              <div>
                <span style={{ fontSize: "10px", color: "#ff5267", fontWeight: 800, letterSpacing: "0.08em" }}>
                  AUDITORIA DE RASTREAMENTO
                </span>
                <h3 style={{ margin: "2px 0 0", fontSize: "17px" }}>
                  {detailsData?.affiliate
                    ? `${detailsData.affiliate.code} · ${detailsData.affiliate.displayName || detailsData.affiliate.email || detailsData.affiliate.uid}`
                    : "Carregando..."}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setDetailsOpen(false)}
                aria-label="Fechar detalhes"
                style={{ background: "#29111c", border: "1px solid #411c2b", borderRadius: "8px", padding: "6px", color: "#fff", cursor: "pointer" }}
              >
                <X size={16} />
              </button>
            </div>

            {detailsLoading || !detailsData ? (
              <div style={{ textAlign: "center", padding: "40px 0", color: "#94a3b8", fontSize: "13px" }}>
                Carregando eventos de cliques, indicados e comissões...
              </div>
            ) : (
              <>
                <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(130px, 1fr))", gap: "10px", marginBottom: "14px" }}>
                  <div style={{ background: "#29111c", border: "1px solid #411c2b", borderRadius: "8px", padding: "10px" }}>
                    <small style={{ color: "#94a3b8", display: "block", fontSize: "10px" }}>Cliques</small>
                    <strong style={{ color: "#38bdf8", fontSize: "18px" }}>{detailsData.affiliate.clicks || 0}</strong>
                  </div>
                  <div style={{ background: "#29111c", border: "1px solid #411c2b", borderRadius: "8px", padding: "10px" }}>
                    <small style={{ color: "#94a3b8", display: "block", fontSize: "10px" }}>Cadastros</small>
                    <strong style={{ color: "#a855f7", fontSize: "18px" }}>{detailsData.affiliate.registrations || 0}</strong>
                  </div>
                  <div style={{ background: "#29111c", border: "1px solid #411c2b", borderRadius: "8px", padding: "10px" }}>
                    <small style={{ color: "#94a3b8", display: "block", fontSize: "10px" }}>Depositantes FTD</small>
                    <strong style={{ color: "#34d399", fontSize: "18px" }}>{detailsData.affiliate.depositors || 0}</strong>
                  </div>
                  <div style={{ background: "#29111c", border: "1px solid #411c2b", borderRadius: "8px", padding: "10px" }}>
                    <small style={{ color: "#94a3b8", display: "block", fontSize: "10px" }}>Volume PIX</small>
                    <strong style={{ color: "#fbbf24", fontSize: "16px" }}>{money(detailsData.affiliate.depositsVolume || 0)}</strong>
                  </div>
                  <div style={{ background: "#29111c", border: "1px solid #411c2b", borderRadius: "8px", padding: "10px" }}>
                    <small style={{ color: "#94a3b8", display: "block", fontSize: "10px" }}>Saldo Comissão</small>
                    <strong style={{ color: "#4ade80", fontSize: "16px" }}>{money(detailsData.affiliate.commissionBalance || 0)}</strong>
                  </div>
                </div>

                {/* Controle Inline de Pagamento de Comissão */}
                <div style={{ background: "rgba(34, 197, 94, 0.08)", border: "1px solid rgba(34, 197, 94, 0.25)", borderRadius: "10px", padding: "12px", marginBottom: "14px" }}>
                  <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", gap: "8px" }}>
                    <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
                      <DollarSign size={16} style={{ color: "#4ade80" }} />
                      <span style={{ fontSize: "12px", color: "#e2e8f0" }}>
                        Saldo disponível para liquidação: <strong style={{ color: "#4ade80" }}>{money(detailsData.affiliate.commissionBalance || 0)}</strong>
                      </span>
                    </div>
                    {!payoutOpen && Number(detailsData.affiliate.commissionBalance || 0) > 0 && (
                      <button
                        type="button"
                        onClick={() => {
                          setPayoutAmount(String(Number(detailsData.affiliate.commissionBalance).toFixed(2)));
                          setPayoutOpen(true);
                        }}
                        style={{
                          background: "#16a34a",
                          color: "#fff",
                          border: "none",
                          borderRadius: "6px",
                          padding: "6px 12px",
                          fontSize: "11px",
                          fontWeight: 700,
                          cursor: "pointer",
                          display: "inline-flex",
                          alignItems: "center",
                          gap: "5px",
                        }}
                      >
                        <CreditCard size={13} /> Registrar Pagamento
                      </button>
                    )}
                  </div>

                  {payoutOpen && (
                    <div style={{ display: "grid", gridTemplateColumns: "140px 1fr auto auto", gap: "8px", marginTop: "10px", alignItems: "center" }}>
                      <input
                        type="number"
                        min="0.01"
                        step="0.01"
                        value={payoutAmount}
                        onChange={(e) => setPayoutAmount(e.target.value)}
                        placeholder="Valor (R$)"
                        style={{ background: "#14080e", border: "1px solid #411c2b", borderRadius: "6px", padding: "7px 10px", color: "#fff", fontSize: "12px" }}
                      />
                      <input
                        type="text"
                        value={payoutNote}
                        onChange={(e) => setPayoutNote(e.target.value)}
                        placeholder="Observação / comprovante PIX (opcional)"
                        style={{ background: "#14080e", border: "1px solid #411c2b", borderRadius: "6px", padding: "7px 10px", color: "#fff", fontSize: "12px" }}
                      />
                      <button
                        type="button"
                        disabled={payoutBusy}
                        onClick={() => void handleConfirmPayout()}
                        style={{ background: "#16a34a", color: "#fff", border: "none", borderRadius: "6px", padding: "7px 12px", fontSize: "11px", fontWeight: 700, cursor: "pointer" }}
                      >
                        {payoutBusy ? "Liquidando..." : "Confirmar"}
                      </button>
                      <button
                        type="button"
                        disabled={payoutBusy}
                        onClick={() => setPayoutOpen(false)}
                        className="admin-secondary"
                        style={{ padding: "7px 10px", fontSize: "11px" }}
                      >
                        Cancelar
                      </button>
                    </div>
                  )}
                </div>

                {/* Abas de Detalhes */}
                <div style={{ display: "flex", gap: "8px", marginBottom: "12px", flexWrap: "wrap" }}>
                  <button
                    type="button"
                    onClick={() => setDetailsTab("referrals")}
                    className={detailsTab === "referrals" ? "admin-primary" : "admin-secondary"}
                    style={{ fontSize: "11px", padding: "6px 12px" }}
                  >
                    Indicados ({detailsData.referrals.length})
                  </button>
                  <button
                    type="button"
                    onClick={() => setDetailsTab("clicks")}
                    className={detailsTab === "clicks" ? "admin-primary" : "admin-secondary"}
                    style={{ fontSize: "11px", padding: "6px 12px" }}
                  >
                    Cliques & UTMs ({detailsData.clicks.length})
                  </button>
                  <button
                    type="button"
                    onClick={() => setDetailsTab("transactions")}
                    className={detailsTab === "transactions" ? "admin-primary" : "admin-secondary"}
                    style={{ fontSize: "11px", padding: "6px 12px" }}
                  >
                    Comissões & Pagamentos ({detailsData.transactions.length})
                  </button>
                </div>

                <div className="admin-table-wrap" style={{ padding: 0, border: "none", background: "transparent" }}>
                  {detailsTab === "referrals" && (
                    <table>
                      <thead>
                        <tr>
                          <th>Indicado</th>
                          <th>Status</th>
                          <th>Depósitos</th>
                          <th>UTM / SubID</th>
                          <th>Data Cadastro</th>
                        </tr>
                      </thead>
                      <tbody>
                        {detailsData.referrals.length === 0 ? (
                          <tr>
                            <td colSpan={5} style={{ textAlign: "center", padding: "20px", color: "#94a3b8" }}>
                              Nenhum indicado registrado ainda.
                            </td>
                          </tr>
                        ) : (
                          detailsData.referrals.map((r) => (
                            <tr key={r.uid}>
                              <td>
                                <div>
                                  <b style={{ color: "#fff", fontSize: "11px" }}>{r.displayName}</b>
                                  {r.email && <div style={{ color: "#94a3b8", fontSize: "10px" }}>{r.email}</div>}
                                </div>
                              </td>
                              <td>
                                <span style={{
                                  fontSize: "10px",
                                  fontWeight: 700,
                                  padding: "2px 6px",
                                  borderRadius: "4px",
                                  background: r.hasDeposited ? "rgba(34,197,94,0.16)" : "rgba(148,163,184,0.15)",
                                  color: r.hasDeposited ? "#4ade80" : "#cbd5e1",
                                }}>
                                  {r.hasDeposited ? "Depositante (FTD)" : "Lead"}
                                </span>
                              </td>
                              <td>
                                <strong style={{ color: r.totalDeposits > 0 ? "#fbbf24" : "#94a3b8" }}>
                                  {money(r.totalDeposits || 0)}
                                </strong>
                                {r.depositsCount > 0 && (
                                  <small style={{ color: "#94a3b8", display: "block", fontSize: "9px" }}>
                                    {r.depositsCount} dep.
                                  </small>
                                )}
                              </td>
                              <td style={{ fontSize: "10px", color: "#cbd5e1" }}>
                                {r.utmSource || r.utmCampaign || r.subId
                                  ? [r.utmSource && `src:${r.utmSource}`, r.utmCampaign && `cmp:${r.utmCampaign}`, r.subId && `sub:${r.subId}`].filter(Boolean).join(" · ")
                                  : "Direto"}
                              </td>
                              <td style={{ fontSize: "10px", color: "#94a3b8" }}>{fmtDate(r.createdAt)}</td>
                            </tr>
                          ))
                        )}
                      </tbody>
                    </table>
                  )}

                  {detailsTab === "clicks" && (
                    <table>
                      <thead>
                        <tr>
                          <th>Click ID</th>
                          <th>Origem (UTM)</th>
                          <th>SubID</th>
                          <th>Referrer</th>
                          <th>Data</th>
                        </tr>
                      </thead>
                      <tbody>
                        {detailsData.clicks.length === 0 ? (
                          <tr>
                            <td colSpan={5} style={{ textAlign: "center", padding: "20px", color: "#94a3b8" }}>
                              Nenhum clique detalhado registrado ainda.
                            </td>
                          </tr>
                        ) : (
                          detailsData.clicks.map((c) => (
                            <tr key={c.id}>
                              <td><code>{String(c.id || "").slice(0, 14)}</code></td>
                              <td style={{ fontSize: "10px", color: "#cbd5e1" }}>
                                {[c.utmSource, c.utmMedium, c.utmCampaign].filter(Boolean).join(" / ") || "—"}
                              </td>
                              <td style={{ fontSize: "10px", color: "#38bdf8" }}>{c.subId || "—"}</td>
                              <td style={{ fontSize: "10px", color: "#94a3b8", maxWidth: "180px", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                                {c.referrer || "direct"}
                              </td>
                              <td style={{ fontSize: "10px", color: "#94a3b8" }}>{fmtDate(c.timestamp)}</td>
                            </tr>
                          ))
                        )}
                      </tbody>
                    </table>
                  )}

                  {detailsTab === "transactions" && (
                    <table>
                      <thead>
                        <tr>
                          <th>Tipo</th>
                          <th>Origem / Jogador</th>
                          <th>Depósito</th>
                          <th>Comissão</th>
                          <th>Data</th>
                        </tr>
                      </thead>
                      <tbody>
                        {detailsData.transactions.length === 0 ? (
                          <tr>
                            <td colSpan={5} style={{ textAlign: "center", padding: "20px", color: "#94a3b8" }}>
                              Nenhuma transação de comissão registrada ainda.
                            </td>
                          </tr>
                        ) : (
                          detailsData.transactions.map((tx) => {
                            const isPayout = tx.type === "PAYOUT";
                            return (
                              <tr key={tx.id}>
                                <td>
                                  <span style={{
                                    fontSize: "10px",
                                    fontWeight: 700,
                                    padding: "2px 6px",
                                    borderRadius: "4px",
                                    background: isPayout ? "rgba(245,158,11,0.16)" : "rgba(34,197,94,0.16)",
                                    color: isPayout ? "#fbbf24" : "#4ade80",
                                  }}>
                                    {isPayout ? "PAGAMENTO" : tx.isFtd ? "COMISSÃO FTD" : "COMISSÃO DEP."}
                                  </span>
                                </td>
                                <td style={{ fontSize: "10px", color: "#cbd5e1" }}>
                                  {isPayout ? (tx.note || "Liquidação admin") : (tx.payerEmail || tx.payerUid || "—")}
                                </td>
                                <td style={{ fontSize: "11px" }}>
                                  {isPayout ? "—" : money(tx.depositAmount || 0)}
                                </td>
                                <td>
                                  <strong style={{ color: isPayout ? "#fbbf24" : "#4ade80" }}>
                                    {isPayout ? `- ${money(tx.commissionAmount)}` : `+ ${money(tx.commissionAmount)}`}
                                  </strong>
                                </td>
                                <td style={{ fontSize: "10px", color: "#94a3b8" }}>{fmtDate(tx.createdAt)}</td>
                              </tr>
                            );
                          })
                        )}
                      </tbody>
                    </table>
                  )}
                </div>
              </>
            )}
          </div>
        </div>
      )}
    </>
  );
}
