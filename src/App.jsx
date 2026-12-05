import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Wallet, TrendingUp, TrendingDown, Plus, Download, RefreshCw, Search,
  Trash2, Pencil, X, CalendarDays, Cloud, CloudOff, LoaderCircle, Save,
  ArrowUpRight, ArrowDownRight, ChartNoAxesCombined, LogOut
} from "lucide-react";
import {
  BarChart, Bar, XAxis, YAxis, Tooltip, ResponsiveContainer, CartesianGrid
} from "recharts";
import { loadGoogleIdentity } from "./lib/google";
import {
  addTransaction, deleteTransaction, getDashboardData, updateTransaction,
  getSession, restoreSession, login, register, logout, clearSession, verifyEmail, loginWithGoogle, requestPasswordReset, resetPassword
} from "./lib/api";

import { getCategoryOptions } from "./lib/categories";
const todayISO = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};
const money = n => new Intl.NumberFormat("vi-VN", { style: "currency", currency: "VND", maximumFractionDigits: 0 }).format(Number(n || 0));
const shortMoney = n => {
  const value = Number(n || 0);
  if (value >= 1_000_000) return `${(value / 1_000_000).toLocaleString("vi-VN", { maximumFractionDigits: 1 })} tr`;
  if (value >= 1_000) return `${Math.round(value / 1_000)}k`;
  return value.toLocaleString("vi-VN");
};
const formatDate = date => {
  if (!date) return "";
  const [y, m, d] = date.slice(0, 10).split("-");
  return `${d}/${m}/${y}`;
};
const monthLabel = value => {
  if (!value) return "";
  const [y, m] = value.split("-");
  return `Tháng ${Number(m)}/${y}`;
};
const createEmptyForm = () => ({ type: "expense", amount: "", category: "", date: todayISO(), note: "" });

function StatCard({ title, value, icon: Icon, tone, foot }) {
  return <article className={`stat-card ${tone}`}>
    <div className="stat-top"><span>{title}</span><span className="stat-icon"><Icon size={18} /></span></div>
    <div className="stat-value">{money(value)}</div>
    <div className="stat-foot">{foot}</div>
  </article>;
}

function TransactionModal({ initial, categoryRows, onClose, onSave, busy, error }) {
  const [form, setForm] = useState(initial || createEmptyForm());
  const [clientId] = useState(() => crypto.randomUUID());
  const dialog = useRef(null);
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  useEffect(() => {
    const previous = document.activeElement;
    const overflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    dialog.current?.focus();
    const keydown = e => {
      if (e.key === "Escape") closeRef.current();
      if (e.key !== "Tab") return;
      const elements = [...dialog.current.querySelectorAll('button:not(:disabled), input:not(:disabled), select:not(:disabled)')];
      const first = elements[0], last = elements.at(-1);
      if (e.shiftKey && (document.activeElement === first || document.activeElement === dialog.current)) { e.preventDefault(); last?.focus(); }
      else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first?.focus(); }
    };
    document.addEventListener("keydown", keydown);
    return () => { document.body.style.overflow = overflow; document.removeEventListener("keydown", keydown); previous?.focus(); };
  }, []);
  const categories = useMemo(() => getCategoryOptions(categoryRows, form.type, initial), [categoryRows, form.type, initial]);
  useEffect(() => {
    if (!categories.includes(form.category) && form.category !== (categories[0] || "")) {
      setForm(old => ({ ...old, category: categories[0] || "" }));
    }
  }, [categories, form.category]);
  const set = (key, value) => setForm(old => ({ ...old, [key]: value }));
  const submit = e => {
    e.preventDefault();
    const amount = Number(form.amount);
    if (!Number.isFinite(amount) || amount <= 0 || !form.category) return;
    onSave({ ...form, clientId, amount: Math.round(amount), note: form.note.trim() });
  };
  return <div className="modal-backdrop" onMouseDown={e => e.target === e.currentTarget && onClose()}>
    <div className="modal" role="dialog" aria-modal="true" aria-labelledby="transaction-title" tabIndex={-1} ref={dialog}>
      <div className="modal-head"><div><p className="eyebrow">GIAO DỊCH</p><h2 id="transaction-title">{initial?.id ? "Chỉnh sửa giao dịch" : "Thêm giao dịch"}</h2></div><button className="icon-button" aria-label="Đóng" disabled={busy} onClick={onClose}><X size={19} /></button></div>
      <form onSubmit={submit}>
        <fieldset disabled={busy}>
        {error && <div className="alert alert-error" role="alert">{error}</div>}
        <div className="type-tabs">
          <button type="button" className={form.type === "expense" ? "active expense" : ""} onClick={() => set("type", "expense")}><ArrowDownRight size={16} /> Chi tiêu</button>
          <button type="button" className={form.type === "income" ? "active income" : ""} onClick={() => set("type", "income")}><ArrowUpRight size={16} /> Thu nhập</button>
        </div>
        <label>Số tiền (VNĐ)<input inputMode="numeric" type="number" min="1" max="1000000000000" step="1" required placeholder="Ví dụ: 20000" value={form.amount} onChange={e => set("amount", e.target.value)} /></label>
        <div className="form-two">
          <label>Danh mục<select required value={form.category} onChange={e => set("category", e.target.value)}>{!categories.length && <option value="">Chưa có danh mục trong sheet Categories</option>}{categories.map(c => <option key={c}>{c}</option>)}</select></label>
          <label>Ngày<input type="date" required value={form.date} onChange={e => set("date", e.target.value)} /></label>
        </div>
        <label>Ghi chú<input maxLength="120" placeholder="Ví dụ: Ăn trưa, lương tháng..." value={form.note} onChange={e => set("note", e.target.value)} /></label>
        <div className="modal-actions"><button type="button" className="btn btn-light" disabled={busy} onClick={onClose}>Hủy</button><button className="btn btn-primary" disabled={busy}><Save size={16} />{busy ? "Đang lưu..." : "Lưu giao dịch"}</button></div>
        </fieldset>
      </form>
    </div>
  </div>;
}

function Tracker({ email, onLogout, onSessionExpired }) {
  const [transactions, setTransactions] = useState([]);
  const [categoryRows, setCategoryRows] = useState([]);
  const [periodMode, setPeriodMode] = useState("month");
  const [month, setMonth] = useState(todayISO().slice(0, 7));
  const [year, setYear] = useState(String(new Date().getFullYear()));
  const [search, setSearch] = useState("");
  const [typeFilter, setTypeFilter] = useState("all");
  const [modal, setModal] = useState(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const refresh = useCallback(async (showLoader = true) => {
    if (showLoader) setLoading(true);
    setError("");
    try {
      const { transactions: rows, categories } = await getDashboardData();
      setTransactions(rows.map(t => ({ ...t, amount: Number(t.amount), date: String(t.date).slice(0, 10) })));
      setCategoryRows(categories);
    } catch (e) {
      if (e.code === "UNAUTH") { onSessionExpired(); return; }
      setError(e.message || "Không thể tải dữ liệu.");
    } finally {
      setLoading(false);
    }
  }, [onSessionExpired]);

  useEffect(() => { refresh(); }, [refresh]);

  const periodTransactions = useMemo(() => transactions.filter(t => {
    if (periodMode === "month") return t.date.startsWith(month);
    if (periodMode === "year") return t.date.startsWith(`${year}-`);
    return true;
  }), [transactions, periodMode, month, year]);

  const totals = useMemo(() => {
    const income = periodTransactions.filter(t => t.type === "income").reduce((s, t) => s + t.amount, 0);
    const expense = periodTransactions.filter(t => t.type === "expense").reduce((s, t) => s + t.amount, 0);
    return { income, expense, balance: income - expense };
  }, [periodTransactions]);

  const categoryData = useMemo(() => {
    const map = {};
    periodTransactions.filter(t => t.type === "expense").forEach(t => { map[t.category] = (map[t.category] || 0) + t.amount; });
    return Object.entries(map).map(([name, amount]) => ({ name, amount })).sort((a, b) => b.amount - a.amount);
  }, [periodTransactions]);

  const monthlyData = useMemo(() => {
    const chartYear = periodMode === "year" ? year : periodMode === "month" ? month.slice(0, 4) : String(new Date().getFullYear());
    const yearRows = transactions.filter(t => t.date.startsWith(`${chartYear}-`));
    return Array.from({ length: 12 }, (_, i) => {
      const key = `${chartYear}-${String(i + 1).padStart(2, "0")}`;
      const rows = yearRows.filter(t => t.date.startsWith(key));
      return {
        month: `T${i + 1}`,
        Thu: rows.filter(t => t.type === "income").reduce((s, t) => s + t.amount, 0),
        Chi: rows.filter(t => t.type === "expense").reduce((s, t) => s + t.amount, 0)
      };
    });
  }, [transactions, periodMode, month, year]);

  const filteredTransactions = useMemo(() => {
    const q = search.trim().toLocaleLowerCase("vi");
    return [...periodTransactions].filter(t => {
      const matchesType = typeFilter === "all" || t.type === typeFilter;
      const matchesSearch = !q || `${t.note} ${t.category}`.toLocaleLowerCase("vi").includes(q);
      return matchesType && matchesSearch;
    }).sort((a, b) => b.date.localeCompare(a.date) || String(b.createdAt).localeCompare(String(a.createdAt)));
  }, [periodTransactions, search, typeFilter]);

  const years = useMemo(() => [...new Set([String(new Date().getFullYear()), ...transactions.map(t => t.date.slice(0, 4))])].sort((a, b) => b.localeCompare(a)), [transactions]);

  const saveTransaction = async form => {
    setBusy(true); setError(""); setNotice("");
    try {
      const saved = form.id ? await updateTransaction(form) : await addTransaction(form);
      setTransactions(rows => [saved, ...rows.filter(row => row.id !== saved.id)]);
      setModal(null);
      setNotice("Đã lưu giao dịch và đồng bộ Google Sheets.");
      setTimeout(() => setNotice(""), 3500);
    } catch (e) {
      if (e.code === "UNAUTH") { onSessionExpired(); return; }
      setError(e.message);
    } finally { setBusy(false); }
  };

  const removeTransaction = async t => {
    if (!window.confirm(`Bạn có chắc muốn xóa giao dịch "${t.note || t.category}" (${money(t.amount)})?`)) return;
    setBusy(true); setError(""); setNotice("");
    try {
      await deleteTransaction(t.id);
      setTransactions(rows => rows.filter(row => row.id !== t.id));
      setNotice("Đã xóa giao dịch.");
      setTimeout(() => setNotice(""), 3000);
    } catch (e) {
      if (e.code === "UNAUTH") { onSessionExpired(); return; }
      setError(`Không xác nhận được thao tác xóa: ${e.message}. Hãy tải lại dữ liệu để kiểm tra.`);
    } finally { setBusy(false); }
  };

  const signOut = async () => {
    setBusy(true); setError("");
    try { await onLogout(); }
    catch { setError("Chưa thu hồi được phiên trên máy chủ. Kiểm tra kết nối rồi thử Đăng xuất lại."); }
    finally { setBusy(false); }
  };

  const exportExcel = async () => {
    let XLSX;
    try { XLSX = await import("xlsx"); }
    catch { setError("Không tải được chức năng xuất Excel. Vui lòng thử lại."); return; }
    const rows = periodTransactions.map(t => ({
      "Ngày": t.date, "Loại": t.type === "income" ? "Thu nhập" : "Chi tiêu",
      "Danh mục": t.category, "Ghi chú": t.note, "Số tiền (VNĐ)": t.amount
    }));
    const summary = [
      { "Chỉ số": "Tổng thu", "Giá trị (VNĐ)": totals.income },
      { "Chỉ số": "Tổng chi", "Giá trị (VNĐ)": totals.expense },
      { "Chỉ số": "Còn lại", "Giá trị (VNĐ)": totals.balance }
    ];
    const wb = XLSX.utils.book_new();
    const ws = XLSX.utils.json_to_sheet(rows);
    ws["!cols"] = [{ wch: 14 }, { wch: 15 }, { wch: 18 }, { wch: 35 }, { wch: 20 }];
    XLSX.utils.book_append_sheet(wb, ws, "Giao dịch");
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(summary), "Tổng quan");
    XLSX.writeFile(wb, `thu-chi-${periodMode === "month" ? month : periodMode === "year" ? year : "tat-ca"}.xlsx`);
  };

  const periodTitle = periodMode === "month" ? monthLabel(month) : periodMode === "year" ? `Năm ${year}` : "Toàn bộ thời gian";

  return <div className="app-shell">
    <header className="topbar">
      <div className="brand"><div className="brand-mark"><Wallet size={22} /></div><div><p className="eyebrow">PERSONAL FINANCE</p><h1>Quản lý thu chi</h1><p className="subtitle">Theo dõi dòng tiền của bạn mỗi ngày.</p></div></div>
      <div className="top-actions"><div className="sync-status"><Cloud size={15} /> {email}</div><button className="btn btn-light" onClick={() => refresh()} disabled={loading || busy}><RefreshCw size={15} className={loading ? "spin" : ""} /> Làm mới</button><button className="btn btn-primary" disabled={loading || busy} onClick={() => setModal({ ...createEmptyForm() })}><Plus size={17} /> Thêm giao dịch</button><button className="btn btn-light" title="Đăng xuất trên mọi thiết bị" disabled={busy} onClick={signOut}><LogOut size={15} /> Đăng xuất</button></div>
    </header>

    {error && <div className="alert alert-error"><CloudOff size={17} /><span>{error}</span><button onClick={() => setError("")}><X size={16} /></button></div>}
    {notice && <div className="alert alert-success">{notice}</div>}

    <section className="filter-bar">
      <div className="period-switch"><button className={periodMode === "month" ? "selected" : ""} onClick={() => setPeriodMode("month")}>Tháng</button><button className={periodMode === "year" ? "selected" : ""} onClick={() => setPeriodMode("year")}>Năm</button><button className={periodMode === "all" ? "selected" : ""} onClick={() => setPeriodMode("all")}>Tất cả</button></div>
      {periodMode === "month" && <label className="period-picker"><CalendarDays size={16} /><input type="month" value={month} onChange={e => setMonth(e.target.value)} /></label>}
      {periodMode === "year" && <label className="period-picker"><CalendarDays size={16} /><select value={year} onChange={e => setYear(e.target.value)}>{years.map(y => <option key={y}>{y}</option>)}</select></label>}
      <div className="period-caption">Đang xem: <strong>{periodTitle}</strong></div>
      <button className="btn btn-light export-button" onClick={exportExcel}><Download size={16} /> Xuất Excel</button>
    </section>

    <section className="stats-grid">
      <StatCard title="Tổng thu" value={totals.income} icon={TrendingUp} tone="income" foot="Tổng thu nhập trong kỳ" />
      <StatCard title="Tổng chi" value={totals.expense} icon={TrendingDown} tone="expense" foot="Tổng chi tiêu trong kỳ" />
      <StatCard title="Số dư" value={totals.balance} icon={Wallet} tone="balance" foot={totals.balance < 0 ? "Chi tiêu đang cao hơn thu nhập" : "Thu nhập trừ chi tiêu"} />
    </section>

    <section className="analytics-grid">
      <article className="panel chart-panel">
        <div className="panel-heading"><div><p className="eyebrow">CASH FLOW</p><h2>Thu chi theo tháng</h2></div><span className="chart-legend"><i className="legend-income" /> Thu <i className="legend-expense" /> Chi</span></div>
        <div className="chart-area">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={monthlyData} margin={{ top: 8, right: 8, left: -15, bottom: 0 }} barGap={5}>
              <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#edf0f5" />
              <XAxis dataKey="month" axisLine={false} tickLine={false} tick={{ fill: "#98a2b3", fontSize: 11 }} />
              <YAxis axisLine={false} tickLine={false} tick={{ fill: "#98a2b3", fontSize: 10 }} tickFormatter={shortMoney} />
              <Tooltip formatter={(v, name) => [money(v), name]} contentStyle={{ border: "1px solid #e8edf4", borderRadius: 10, fontSize: 12 }} />
              <Bar dataKey="Thu" fill="#19b88a" radius={[5, 5, 0, 0]} maxBarSize={22} />
              <Bar dataKey="Chi" fill="#f07880" radius={[5, 5, 0, 0]} maxBarSize={22} />
            </BarChart>
          </ResponsiveContainer>
        </div>
      </article>
      <article className="panel category-panel">
        <div className="panel-heading"><div><p className="eyebrow">SPENDING BREAKDOWN</p><h2>Chi theo danh mục</h2></div><ChartNoAxesCombined size={19} className="muted-icon" /></div>
        {categoryData.length ? <div className="category-list">{categoryData.map((c, i) => {
          const percent = totals.expense ? c.amount / totals.expense * 100 : 0;
          return <div className="category-row" key={c.name}><div className="category-meta"><span>{c.name}</span><strong>{money(c.amount)}</strong></div><div className="progress-track"><div className="progress-fill" style={{ width: `${percent}%`, opacity: 1 - i * .045 }} /></div><div className="category-percent">{percent.toFixed(1)}%</div></div>;
        })}</div> : <div className="empty-chart">Chưa có chi tiêu trong kỳ này.</div>}
      </article>
    </section>

    <section className="panel transactions-panel">
      <div className="panel-heading transaction-heading"><div><p className="eyebrow">TRANSACTION HISTORY</p><h2>Lịch sử giao dịch <span className="count-badge">{filteredTransactions.length}</span></h2></div><div className="table-tools"><label className="search-box"><Search size={16} /><input placeholder="Tìm giao dịch..." value={search} onChange={e => setSearch(e.target.value)} /></label><select className="type-filter" value={typeFilter} onChange={e => setTypeFilter(e.target.value)}><option value="all">Tất cả loại</option><option value="income">Thu nhập</option><option value="expense">Chi tiêu</option></select></div></div>
      <div className="table-wrap">
        <table><thead><tr><th>NGÀY</th><th>GIAO DỊCH</th><th>DANH MỤC</th><th>LOẠI</th><th className="text-right">SỐ TIỀN</th><th></th></tr></thead>
          <tbody>{filteredTransactions.map(t => <tr key={t.id}><td className="date-cell">{formatDate(t.date)}</td><td className="description-cell"><div className="transaction-name">{t.note || t.category}</div><div className="transaction-sub">{t.type === "income" ? "Khoản thu" : "Khoản chi"}</div></td><td className="category-cell"><span className="category-chip">{t.category}</span></td><td className="type-cell"><span className={`type-chip ${t.type}`}>{t.type === "income" ? "Thu nhập" : "Chi tiêu"}</span></td><td className={`text-right amount-cell ${t.type}`}>{t.type === "income" ? "+" : "−"}{money(t.amount)}</td><td className="actions-cell"><div className="row-actions"><button title="Chỉnh sửa" aria-label={`Chỉnh sửa ${t.note || t.category}`} disabled={busy || loading} onClick={() => { setError(""); setModal({ ...t }); }}><Pencil size={18} /></button><button title="Xóa" aria-label={`Xóa ${t.note || t.category}`} onClick={() => removeTransaction(t)} disabled={busy || loading}><Trash2 size={18} /></button></div></td></tr>)}</tbody>
        </table>
        {loading ? <div className="empty-state"><LoaderCircle className="spin" size={20} /> Đang tải dữ liệu từ Google Sheets...</div> : !filteredTransactions.length ? <div className="empty-state"><Wallet size={24} /><strong>Chưa có giao dịch</strong><span>Thử đổi khoảng thời gian hoặc thêm giao dịch mới.</span></div> : null}
      </div>
    </section>
    <footer><span>Personal Expense Tracker · React + Vite</span><span><Cloud size={13} /> Dữ liệu lưu trên Google Sheets</span></footer>
    {modal && <TransactionModal initial={modal} categoryRows={categoryRows} onClose={() => !busy && setModal(null)} onSave={saveTransaction} busy={busy} error={error} />}
  </div>;
}


function GoogleSignIn({ onCredential, disabled }) {
  const target = useRef(null);
  const callback = useRef(onCredential);
  callback.current = onCredential;
  const [error, setError] = useState("");
  const clientId = import.meta.env.VITE_GOOGLE_CLIENT_ID;
  useEffect(() => {
    if (!clientId) return;
    let active = true;
    loadGoogleIdentity().then(google => {
      if (!active) return;
      google.accounts.id.initialize({ client_id: clientId, callback: data => callback.current(data.credential), auto_select: false });
      google.accounts.id.renderButton(target.current, { theme: "outline", size: "large", text: "continue_with", locale: "vi", width: Math.min(320, target.current.clientWidth) });
    }).catch(err => { if (active) setError(err.message); });
    return () => { active = false; };
  }, [clientId]);
  if (!clientId) return null;
  return <div className="google-signin" inert={disabled ? "" : undefined} aria-busy={disabled}>
    <div ref={target} />
    {error && <p role="alert" className="auth-help">{error}</p>}
    <div className="auth-divider">hoặc dùng email</div>
  </div>;
}

function AuthScreen({ onDone }) {
  const [resetToken, setResetToken] = useState(() => { const params = new URLSearchParams(window.location.hash.slice(1)); return params.get("reset") || params.get("verify") || ""; });
  const [mode, setMode] = useState(() => { const params = new URLSearchParams(window.location.hash.slice(1)); return params.has("reset") ? "reset" : params.has("verify") ? "verify" : "login"; });
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [confirmation, setConfirmation] = useState("");
  const [needsVerification, setNeedsVerification] = useState(false);
  const [rememberMe, setRememberMe] = useState(false);
  const inFlight = useRef(false);
  useEffect(() => {
    if (/^#(?:reset|verify)=/.test(window.location.hash)) window.history.replaceState(null, "", window.location.pathname + window.location.search);
  }, []);
  const changeMode = next => { setMode(next); setError(""); setNotice(""); setPassword(""); setConfirmation(""); setNeedsVerification(false); };
  const googleLogin = async credential => {
    if (inFlight.current) return;
    inFlight.current = true; setBusy(true); setError("");
    try { const data = await loginWithGoogle(credential, rememberMe); onDone(data.email); }
    catch (err) { setError(err.message); }
    finally { inFlight.current = false; setBusy(false); }
  };
  const submit = async e => {
    e.preventDefault();
    if (inFlight.current) return;
    if (["reset", "verify"].includes(mode) && password !== confirmation) { setError("Mật khẩu nhập lại chưa khớp."); return; }
    inFlight.current = true;
    setBusy(true); setError(""); setNotice("");
    try {
      if (mode === "forgot") {
        const data = await requestPasswordReset(email);
        setNotice(data.message);
      } else if (["reset", "verify"].includes(mode)) {
        const data = await (mode === "verify" ? verifyEmail : resetPassword)(resetToken, password);
        clearSession(); setResetToken(""); changeMode("login"); setNotice(data.message);
      } else if (mode === "register") {
        const data = await register(email);
        setNotice(data.message);
      } else {
        const data = await login(email, password, rememberMe);
        onDone(data.email);
      }
    } catch (err) {
      setError(err.message || "Có lỗi xảy ra.");
      setNeedsVerification(err.code === "EMAIL_VERIFICATION_REQUIRED");
    } finally { inFlight.current = false; setBusy(false); }
  };
  return <div className="auth-wrap">
    <form className="auth-card" onSubmit={submit}>
      <div className="brand-mark"><Wallet size={22} /></div>
      <h1>{{ login: "Đăng nhập", register: "Xác minh email", forgot: "Quên mật khẩu", reset: "Đặt lại mật khẩu", verify: "Xác minh và đặt mật khẩu" }[mode]}</h1>
      <p className="subtitle">Quản lý thu chi cá nhân</p>
      {error && <div className="alert alert-error" role="alert"><span>{error}</span></div>}
      {notice && <div className="alert alert-success" role="status">{notice}</div>}
      {(mode === "login" || mode === "register") && <label className="remember-login"><input type="checkbox" checked={rememberMe} disabled={busy} onChange={e => setRememberMe(e.target.checked)} /><span>Ghi nhớ đăng nhập 7 ngày trên thiết bị này</span></label>}
      {(mode === "login" || mode === "register") && <GoogleSignIn onCredential={googleLogin} disabled={busy} />}
      {mode === "forgot" && <p className="auth-help">Nhập email đã đăng ký để nhận liên kết đặt lại mật khẩu.</p>}
      {mode === "register" && <p className="auth-help">Chúng tôi sẽ gửi liên kết để bạn xác minh email và tự đặt mật khẩu. Tài khoản cũ vẫn giữ nguyên giao dịch sau khi xác minh.</p>}
      {!["reset", "verify"].includes(mode) && <label>Email<input type="email" required autoComplete="email" inputMode="email" autoCapitalize="none" spellCheck={false} disabled={busy} value={email} onChange={e => setEmail(e.target.value)} /></label>}
      {["login", "reset", "verify"].includes(mode) && <label>{mode === "login" ? "Mật khẩu" : "Mật khẩu mới"}<input type="password" autoComplete={mode === "login" ? "current-password" : "new-password"} required minLength={mode === "login" ? 1 : 12} maxLength={100} disabled={busy} value={password} onChange={e => setPassword(e.target.value)} /></label>}
      {["reset", "verify"].includes(mode) && <><p className="auth-help">Dùng ít nhất 12 ký tự, tối đa 72 byte UTF-8. Có thể dùng một cụm từ dài, riêng cho ứng dụng này.</p><label>Nhập lại mật khẩu mới<input type="password" autoComplete="new-password" required minLength={12} maxLength={100} disabled={busy} value={confirmation} onChange={e => setConfirmation(e.target.value)} /></label></>}
      <button className="btn btn-primary" disabled={busy}>{busy ? "Đang xử lý..." : { login: "Đăng nhập", register: "Gửi liên kết xác minh", forgot: "Gửi liên kết đặt lại", reset: "Lưu mật khẩu mới", verify: "Xác minh và lưu mật khẩu" }[mode]}</button>
      {needsVerification && <button type="button" className="link-button" disabled={busy} onClick={() => changeMode("register")}>Xác minh email</button>}
      {mode === "login" && <button type="button" className="link-button" disabled={busy} onClick={() => changeMode("forgot")}>Quên mật khẩu?</button>}
      <button type="button" className="link-button" disabled={busy} onClick={() => changeMode(mode === "login" ? "register" : "login")}>
        {mode === "login" ? "Chưa có tài khoản? Đăng ký" : "Quay lại đăng nhập"}
      </button>
    </form>
  </div>;
}

export default function App() {
  const [accountLink] = useState(() => /^#(?:reset|verify)=/.test(window.location.hash));
  const [email, setEmail] = useState(() => /^#(?:reset|verify)=/.test(window.location.hash) ? "" : getSession()?.email || "");
  const [restoring, setRestoring] = useState(() => !accountLink);
  const [restoreError, setRestoreError] = useState("");
  const [restoreAttempt, setRestoreAttempt] = useState(0);
  useEffect(() => {
    if (accountLink) { setRestoring(false); return; }
    let active = true;
    setRestoring(true); setRestoreError("");
    restoreSession().then(session => { if (active) setEmail(session?.email || ""); })
      .catch(() => { if (active) setRestoreError("Chưa khôi phục được phiên. Kiểm tra kết nối rồi thử lại."); })
      .finally(() => { if (active) setRestoring(false); });
    return () => { active = false; };
  }, [accountLink, restoreAttempt]);
  const handleLogout = useCallback(async () => { await logout(); setEmail(""); }, []);
  const handleSessionExpired = useCallback(() => { clearSession(); setEmail(""); }, []);
  if (restoring || restoreError) return <div className="auth-wrap"><div className="auth-card" role="status">{restoring ? <><LoaderCircle className="spin" size={24} /><p>Đang khôi phục phiên đăng nhập...</p></> : <><p>{restoreError}</p><button className="btn btn-primary" onClick={() => setRestoreAttempt(value => value + 1)}>Thử lại</button></>}</div></div>;
  if (!email) return <AuthScreen onDone={setEmail} />;
  return <Tracker email={email} onLogout={handleLogout} onSessionExpired={handleSessionExpired} />;
}
