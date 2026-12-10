/* =====================================================================
   LIC Printing Shop — Financial System
   Plain JS + Supabase. No build step — open index.html or host as-is.
   ===================================================================== */

(function () {
  "use strict";

  // ---------------------------------------------------------------- init
  const CONFIG = window.APP_CONFIG || {};
  const configOk =
    CONFIG.SUPABASE_URL &&
    CONFIG.SUPABASE_ANON_KEY &&
    !/YOUR-PROJECT-REF|YOUR-ANON-PUBLIC-KEY/.test(CONFIG.SUPABASE_URL + CONFIG.SUPABASE_ANON_KEY);

  let sb = null;
  if (configOk && window.supabase) {
    sb = window.supabase.createClient(CONFIG.SUPABASE_URL, CONFIG.SUPABASE_ANON_KEY);
  }
  document.getElementById("config-banner").style.display = configOk ? "none" : "block";
  document.getElementById("brand-name").textContent = CONFIG.COMPANY_NAME || "LIC Printing Shop";
  document.getElementById("brand-sub").textContent = "Financial System";
  document.getElementById("login-brand-name").textContent = CONFIG.COMPANY_NAME || "LIC Printing Shop";

  document.getElementById("today-label").textContent = new Date().toLocaleDateString("en-PH", {
    weekday: "long", year: "numeric", month: "long", day: "numeric",
  });

  // ---------------------------------------------------------------- helpers
  const $ = (id) => document.getElementById(id);
  const todayISO = () => new Date().toISOString().slice(0, 10);
  const monthISO = () => new Date().toISOString().slice(0, 7);

  function fmtMoney(n) {
    const v = Number(n || 0);
    return v.toLocaleString("en-PH", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  }
  // Strips thousand-separator commas back out so a comma-formatted amount
  // field (see liveFormatMoneyInput) can still be read as a plain number.
  function parseMoneyInput(str) {
    const cleaned = String(str || "").replace(/,/g, "").trim();
    return cleaned === "" ? NaN : Number(cleaned);
  }
  // Auto-inserts thousand-separator commas into a text input as the user
  // types a peso amount (e.g. "1800" -> "1,800"), keeping the cursor in
  // place relative to the end of the value so typing in the middle of a
  // number doesn't jump the caret around.
  function liveFormatMoneyInput(el) {
    const raw = el.value;
    const cursorFromEnd = raw.length - (el.selectionStart ?? raw.length);
    let cleaned = raw.replace(/[^\d.]/g, "");
    const firstDot = cleaned.indexOf(".");
    if (firstDot !== -1) cleaned = cleaned.slice(0, firstDot + 1) + cleaned.slice(firstDot + 1).replace(/\./g, "");
    let [intPart, decPart] = cleaned.split(".");
    intPart = (intPart || "").replace(/^0+(?=\d)/, "");
    const formattedInt = intPart ? intPart.replace(/\B(?=(\d{3})+(?!\d))/g, ",") : "";
    let formatted = formattedInt;
    if (decPart !== undefined) formatted += "." + decPart.slice(0, 2);
    el.value = formatted;
    const newPos = Math.max(0, formatted.length - cursorFromEnd);
    el.setSelectionRange(newPos, newPos);
  }
  function fmtDate(d) {
    if (!d) return "";
    const dt = typeof d === "string" ? new Date(d + (d.length === 7 ? "-01" : "T00:00:00")) : d;
    if (isNaN(dt)) return d;
    return dt.toLocaleDateString("en-PH", { year: "numeric", month: "short", day: "numeric" });
  }
  // For a full timestamp (audit log entries) -- fmtDate() above is only for
  // plain "YYYY-MM"/"YYYY-MM-DD" dates and would mangle a timestamptz value.
  function fmtDateTime(d) {
    if (!d) return "";
    const dt = new Date(d);
    if (isNaN(dt)) return d;
    return dt.toLocaleString("en-PH", { year: "numeric", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
  }
  function fmtMonth(d) {
    if (!d) return "";
    const dt = new Date(d.length === 7 ? d + "-01" : d);
    if (isNaN(dt)) return d;
    return dt.toLocaleDateString("en-PH", { year: "numeric", month: "long" });
  }
  function escapeHtml(s) {
    return String(s ?? "").replace(/[&<>"']/g, (c) => ({
      "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
    }[c]));
  }
  let toastTimer;
  function toast(msg, isError) {
    const el = $("toast");
    el.textContent = msg;
    el.className = "toast show" + (isError ? " error" : "");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => (el.className = "toast"), 3200);
  }
  function requireDb() {
    if (!sb) {
      toast("Not connected to the database yet — see the banner above.", true);
      return false;
    }
    return true;
  }
  // Supabase/PostgREST enforces its own server-side "Max Rows" cap on every
  // request (this project's is 1000) no matter how large a .limit(N) the
  // client asks for -- a plain .limit(2000) or .limit(5000) silently comes
  // back with only the first 1000 rows. Fine for an ordinary browse-list
  // view (showing "the most recent 1000" is a reasonable UI choice), but
  // wrong for anything that has to see the WHOLE table -- a scan, a
  // reconciliation, a BIR compliance report -- where silently dropping
  // rows past #1000 means silently wrong output. This pages through with
  // .range() until a short page comes back, so the caller always gets
  // everything. buildQuery(from, to) must build and return a *fresh*
  // Supabase query each call (with .range(from, to) applied) -- don't
  // reuse a single already-built query object across calls.
  async function fetchAllPages(buildQuery, pageSize = 1000) {
    let all = [];
    for (let from = 0; ; from += pageSize) {
      const { data, error } = await buildQuery(from, from + pageSize - 1);
      if (error) return { data: null, error };
      all = all.concat(data || []);
      if (!data || data.length < pageSize) break;
    }
    return { data: all, error: null };
  }
  function toCSV(rows, columns) {
    const head = columns.map((c) => c.label).join(",");
    const body = rows
      .map((r) =>
        columns
          .map((c) => {
            let v = c.get ? c.get(r) : r[c.key];
            v = v === null || v === undefined ? "" : String(v);
            if (/[",\n]/.test(v)) v = '"' + v.replace(/"/g, '""') + '"';
            return v;
          })
          .join(",")
      )
      .join("\n");
    return head + "\n" + body;
  }
  function downloadCSV(filename, rows, columns) {
    const csv = toCSV(rows, columns);
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  }
  function statusBadge(status) {
    const map = { "FULLY PAID": "good", PARTIAL: "warn", UNPAID: "bad", "N/A": "neutral" };
    return `<span class="badge ${map[status] || "neutral"}">${escapeHtml(status)}</span>`;
  }
  function computeStatus(total, received, taxWithheld) {
    // Mirrors v_sales_status in the database: a sale is fully paid once
    // the leftover balance is covered by withheld tax too, not just when
    // it's zero -- a customer who withheld EWT legitimately pays less
    // than the total, and that's not an unpaid balance.
    const bal = Number(total || 0) - Number(received || 0);
    if (Number(total || 0) <= 0) return "N/A";
    if (bal <= Number(taxWithheld || 0)) return "FULLY PAID";
    if (Number(received || 0) > 0) return "PARTIAL";
    return "UNPAID";
  }

  // ---------------------------------------------------------------- auth gate
  let bootedAfterAuth = false;

  const ADMIN_ONLY_VIEWS = ["invoices", "salessearch", "cashdisbursement", "expensesreport", "withholding", "reports", "incomestatement", "audit", "commission", "staff"];
  let currentRole = "staff";

  // Daily Sales and Daily Expenses are each ONE page now, with the entity
  // picked on the form itself (two big buttons) instead of two separate
  // locked-entity sidebar entries. To keep staff from filing one entity's
  // transaction under the other: nothing is pre-selected on page load,
  // Save refuses to run until an entity is picked, and the form is
  // color-coded (teal = Sole Prop, purple = Corp) once one is. The pick
  // stays in place after a save so a batch of same-entity entries doesn't
  // need re-picking each time.
  let currentSalesEntity = "";
  let currentExpensesEntity = "";
  // Old bookmarks / open tabs still carry #sales-sp, #sales-corp, ... --
  // those land on the merged page with that entity already picked.
  const NAV_ENTITY = {
    "sales-sp": { kind: "sales", entity: "SOLE PROPRIETORSHIP" },
    "sales-corp": { kind: "sales", entity: "CORPORATION" },
    "expenses-sp": { kind: "expenses", entity: "SOLE PROPRIETORSHIP" },
    "expenses-corp": { kind: "expenses", entity: "CORPORATION" },
  };
  const VIEW_SECTION = {};
  // LIC Printing Corporation was only registered with BIR on July 3, 2026 --
  // a Corp sale/expense dated before that is almost certainly meant for
  // Sole Prop (or has a wrong date), so it's flagged before saving.
  const CORP_REGISTERED_ON = "2026-07-03";
  function fullEntityLabel(v) {
    if (!v) return "";
    return v === "CORPORATION" ? "LIC Printing Corporation" : "LIC Printing Shop (Sole Proprietorship)";
  }
  function entityBadge(v) {
    if (v === "CORPORATION") return '<span class="badge corp">Corp</span>';
    if (v === "SOLE PROPRIETORSHIP") return '<span class="badge sp">Sole Prop</span>';
    return "";
  }
  // Paints one of the merged forms for the picked entity (or for "none
  // picked yet"): highlights the chosen button, colors the panel, and
  // relabels the Save button so it's obvious where the entry is going.
  function paintEntityForm(kind, entity) {
    const panel = $(kind + "-form-panel");
    panel.classList.toggle("is-sp", entity === "SOLE PROPRIETORSHIP");
    panel.classList.toggle("is-corp", entity === "CORPORATION");
    panel.querySelectorAll(".entity-choice").forEach((b) => b.classList.toggle("active", b.dataset.entity === entity));
    $(kind + "-entity-picker").classList.remove("needs-pick");
    $(kind + "-entity-label").textContent = entity ? fullEntityLabel(entity) : "No business picked yet";
    const noun = kind === "sales" ? "sale" : "expense";
    $(kind + "-submit").textContent = entity ? `Save ${noun} — ${entityLabel(entity)}` : `Save ${noun}`;
  }
  function setSalesEntity(entity) {
    currentSalesEntity = entity || "";
    $("sales-entity").value = currentSalesEntity;
    paintEntityForm("sales", currentSalesEntity);
    updateSalesFormForEntity();
    // The ATC prefix (WI.../WC...) depends on the entity -- re-derive it if
    // a withholding % is already picked.
    if ($("sales-taxwithheld-pct").value) updateSalesTaxWithheldFromPct();
    checkCorpVatThreshold();
    if (typeof refreshAmountWarning === "function" && $("sales-invoice").value.trim()) refreshAmountWarning();
  }
  function setExpensesEntity(entity) {
    currentExpensesEntity = entity || "";
    $("expenses-entity").value = currentExpensesEntity;
    paintEntityForm("expenses", currentExpensesEntity);
    if ($("expenses-import-preview").style.display !== "none") updateImportSummary();
  }
  // Clicking the other entity while EDITING an existing entry moves that
  // entry to the other business -- allowed (it fixes a mis-filed entry), but
  // only after an explicit confirm.
  function wireEntityPicker(kind) {
    $(kind + "-entity-picker").querySelectorAll(".entity-choice").forEach((btn) =>
      btn.addEventListener("click", () => {
        const next = btn.dataset.entity;
        const current = kind === "sales" ? currentSalesEntity : currentExpensesEntity;
        if (next === current) return;
        const editing = $(kind + "-id").value;
        if (editing && current && !confirm(`Move this ${kind === "sales" ? "sale" : "expense"} from ${fullEntityLabel(current)} to ${fullEntityLabel(next)}?`)) return;
        if (kind === "sales") setSalesEntity(next); else setExpensesEntity(next);
      })
    );
  }
  // Returns false (and flags the picker) when no entity is picked, or when
  // the user backs out of the pre-registration Corp warning.
  function confirmEntityBeforeSave(kind, entity, dateStr) {
    if (!entity) {
      const picker = $(kind + "-entity-picker");
      picker.classList.remove("needs-pick");
      void picker.offsetWidth; // restart the pulse animation
      picker.classList.add("needs-pick");
      picker.scrollIntoView({ behavior: "smooth", block: "center" });
      toast(`Pick LIC Printing Shop or LIC Printing Corporation first — the ${kind === "sales" ? "sale" : "expense"} was NOT saved.`, true);
      return false;
    }
    if (entity === "CORPORATION" && dateStr && dateStr < CORP_REGISTERED_ON) {
      return confirm(`⚠ This is dated ${fmtDate(dateStr)}, but LIC Printing Corporation was only registered with BIR on ${fmtDate(CORP_REGISTERED_ON)}.\n\nShould this be under LIC Printing Shop (Sole Prop) instead, or is the date wrong?\n\nPress OK only if it really belongs to the Corporation on this date.`);
    }
    return true;
  }

  // Default ATC suggested for each withholding rate -- a starting point only.
  // The real ATC also depends on the nature of the income payment (goods vs.
  // services vs. rent vs. professional fee), which this app has no way to
  // know automatically, so the field stays editable — treat this as a
  // best-guess default to speed up entry, not a compliance guarantee.
  // BIR's ATC code for EWT usually carries the payee's own type in the
  // prefix -- WI... when the income recipient (here, LIC) is an individual,
  // WC... when it's a corporation. Since that recipient type IS the
  // business entity picked on this page (Sole Prop = individual, Corp =
  // corporation), the two rates 5JS confirmed both variants for are
  // auto-selected by currentSalesEntity below instead of hard-coding one.
  const ATC_BY_RATE = {
    "0.01": { WI: "WI158", WC: "WC158" },  // 1% — goods
    "0.02": { WI: "WI160", WC: "WC160" },  // 2% — services (WI120/WC120 also used for this rate depending on the exact
                                            // nature of the income payment -- double-check against BIR's ATC table and
                                            // override the ATC field by hand if 120 applies instead of 160)
    "0.05": "WC100", // 5% — rental / certain brokers & agents
    "0.10": "WI010", // 10% — professional/talent fees (individual)
  };
  function atcForRate(pct) {
    return atcForRateEntity(pct, currentSalesEntity);
  }
  // Same lookup as atcForRate(), but for a caller that isn't necessarily
  // working within the currently-selected Daily Sales nav entity (e.g. the
  // Sales Search edit modal, which can edit a sale under either entity).
  function atcForRateEntity(pct, entity) {
    const entry = ATC_BY_RATE[pct];
    if (!entry) return null;
    if (typeof entry === "string") return entry;
    return entity === "SOLE PROPRIETORSHIP" ? entry.WI : entry.WC;
  }

  // VAT threshold for monitoring Corp (Non-VAT) cumulative sales. BIR's
  // current VAT registration threshold is ₱3,000,000 (Sec. 109(BB) NIRC, as
  // last amended by the TRAIN law) -- confirm this hasn't changed before
  // relying on it, since Congress can adjust it.
  const VAT_THRESHOLD = 3000000;

  function showAppShell(session) {
    $("login-screen").style.display = "none";
    $("app-shell").style.display = "flex";
    currentRole = session?.user?.user_metadata?.role === "admin" ? "admin" : "staff";
    $("signed-in-as").textContent = session?.user?.email
      ? `Signed in as ${session.user.email} (${currentRole === "admin" ? "Administrator" : "Employee"})`
      : "";
    $("nav-admin-group").style.display = currentRole === "admin" ? "" : "none";
    $("nav-settings-group").style.display = currentRole === "admin" ? "" : "none";
    if (!bootedAfterAuth) {
      bootedAfterAuth = true;
      // A tab opened straight from a nav link (right-click -> "Open link in
      // new tab", or a bookmarked/pasted URL) carries the target view as a
      // #hash -- land on that section instead of always starting at the
      // Dashboard. Falls back to Dashboard if the hash is missing, unknown,
      // or restricted (showView() itself handles the admin-only redirect).
      const hashView = (location.hash || "").replace(/^#/, "");
      showView(loaders[hashView] ? hashView : "dashboard");
      refreshDatalists();
    }
  }
  function showLoginScreen() {
    bootedAfterAuth = false;
    $("app-shell").style.display = "none";
    $("login-screen").style.display = "flex";
    $("login-password").value = "";
  }

  async function initAuthGate() {
    if (!sb) {
      // No valid Supabase config yet — show the shell so the red config
      // banner (and setup instructions) are visible instead of a login
      // screen nobody can sign into.
      $("login-screen").style.display = "none";
      $("app-shell").style.display = "flex";
      return;
    }
    const {
      data: { session },
    } = await sb.auth.getSession();
    if (session) showAppShell(session);
    else showLoginScreen();

    sb.auth.onAuthStateChange((_event, session) => {
      if (session) showAppShell(session);
      else showLoginScreen();
    });

    $("login-form").addEventListener("submit", async (e) => {
      e.preventDefault();
      const email = $("login-email").value.trim();
      const password = $("login-password").value;
      const msg = $("login-msg");
      const btn = $("login-submit");
      msg.textContent = "";
      msg.className = "login-msg";
      btn.disabled = true;
      const { error } = await sb.auth.signInWithPassword({ email, password });
      btn.disabled = false;
      if (error) {
        msg.textContent = error.message;
        return;
      }
    });

    $("logout-btn").addEventListener("click", async () => {
      await sb.auth.signOut();
    });
  }

  // ---------------------------------------------------------------- nav
  const views = ["dashboard", "sales", "expenses", "pettycash", "receivables", "bills", "opsreport", "commission", "staff", "invoices", "salessearch", "cashdisbursement", "expensesreport", "withholding", "reports", "incomestatement", "audit"];
  const titles = {
    dashboard: "Dashboard",
    sales: "Daily Sales", expenses: "Daily Expenses",
    pettycash: "Petty Cash Vouchers",
    receivables: "Receivables", bills: "Bill Tracker", opsreport: "Daily Operations Report", commission: "Commission", staff: "Employees",
    invoices: "Sales Report", salessearch: "Sales Search", cashdisbursement: "Cash Disbursement", expensesreport: "Expenses Report", withholding: "2307 Register", reports: "Reports", incomestatement: "Income Statement",
    audit: "Audit & Integrity",
  };
  const loaded = {};
  const loaders = {
    dashboard: loadDashboard,
    sales: loadSales, expenses: loadExpenses,
    // legacy hashes from the old split pages (redirected in showView)
    "sales-sp": loadSales, "sales-corp": loadSales,
    "expenses-sp": loadExpenses, "expenses-corp": loadExpenses,
    pettycash: loadPettyCash,
    receivables: loadReceivables, bills: loadBills, opsreport: loadOpsReport, commission: loadCommissions, staff: loadStaff,
    invoices: loadInvoices, salessearch: loadSalesSearch, cashdisbursement: loadCashDisbursement, expensesreport: loadExpensesReport, withholding: loadWithholding, reports: loadReports, incomestatement: loadIncomeStatement,
    audit: loadAuditView,
  };

  function showView(name) {
    if (ADMIN_ONLY_VIEWS.includes(name) && currentRole !== "admin") {
      toast("That section is restricted to administrator accounts.", true);
      name = "dashboard";
    }
    const nav = NAV_ENTITY[name];
    if (nav) {
      // Legacy #sales-sp / #expenses-corp link: open the merged page with
      // that entity already picked (unless an entry is mid-edit there).
      if (nav.kind === "sales") { if (!$("sales-id").value) setSalesEntity(nav.entity); }
      else if (!$("expenses-id").value) setExpensesEntity(nav.entity);
      name = nav.kind;
    }
    const sectionId = VIEW_SECTION[name] || name;
    views.forEach((v) => {
      $("view-" + v).classList.toggle("active", v === sectionId);
    });
    document.querySelectorAll(".nav-btn").forEach((b) => b.classList.toggle("active", b.dataset.view === name));
    $("view-title").textContent = titles[name] || titles[sectionId];
    // Nav items are real links (href="#viewname") so right-click -> "Open
    // link in new tab" opens straight into that section in its own browser
    // tab. Keep the address bar's hash in sync here (replaceState, not
    // pushState -- this isn't meant to add a Back/Forward history entry per
    // click) so copying the current URL, or reloading, lands back on the
    // same view too.
    if (window.history && history.replaceState) {
      history.replaceState(null, "", location.pathname + location.search + "#" + name);
    }
    if (sb && loaders[name]) loaders[name]();
  }
  document.querySelectorAll(".nav-btn").forEach((b) =>
    b.addEventListener("click", (e) => {
      e.preventDefault();
      showView(b.dataset.view);
    })
  );

  // ---------------------------------------------------------------- datalists (shared reference data)
  async function refreshDatalists() {
    if (!sb) return;
    try {
      const { data: staff } = await sb.from("staff").select("name").eq("active", true).order("name");
      $("staff-list").innerHTML = (staff || []).map((s) => `<option value="${escapeHtml(s.name)}">`).join("");

      const { data: custs } = await sb.from("sales").select("tradename").limit(1000);
      const names = Array.from(new Set((custs || []).map((c) => c.tradename).filter(Boolean))).sort();
      $("customer-list").innerHTML = names.map((n) => `<option value="${escapeHtml(n)}">`).join("");

      const { data: payees } = await sb.from("expenses").select("business_name").limit(1000);
      const pnames = Array.from(new Set((payees || []).map((c) => c.business_name).filter(Boolean))).sort();
      $("expense-payee-list").innerHTML = pnames.map((n) => `<option value="${escapeHtml(n)}">`).join("");
    } catch (e) {
      console.warn("datalist refresh failed", e);
    }
  }

  /* =====================================================================
     DASHBOARD
     ===================================================================== */
  async function loadDashboard() {
    if (!requireDb()) return;
    const today = todayISO();
    const monthStart = today.slice(0, 7) + "-01";

    const [{ data: todaySales }, { data: monthSales }, { data: todayExp }, { data: monthExp }, { data: receivables }, { data: recentSales }, { data: todayCn }, { data: monthCn }] =
      await Promise.all([
        sb.from("sales").select("total_amount").eq("trx_date", today).is("deleted_at", null),
        sb.from("sales").select("total_amount").gte("trx_date", monthStart).is("deleted_at", null),
        sb.from("expenses").select("amount").eq("trx_date", today).is("deleted_at", null),
        sb.from("expenses").select("amount").gte("trx_date", monthStart).is("deleted_at", null),
        sb.from("v_sales_status").select("effective_balance").neq("effective_balance", 0).is("deleted_at", null),
        // Was missing .is("deleted_at", null) -- same bug as Daily Sales/
        // Receivables/the Commission Reconcile tool: a trashed sale could
        // still show up in the Dashboard's recent sales list as if live.
        sb.from("v_sales_status").select("*").is("deleted_at", null).order("trx_date", { ascending: false }).limit(10),
        // Credit notes reduce "sales" for whichever day/month they were
        // ISSUED (cn_date), not the original invoice's date -- see
        // 36_credit_notes_vat_netting.sql. A credit note never reaches back
        // into an earlier, possibly already-closed period this way.
        sb.from("credit_notes").select("amount").eq("cn_date", today).is("deleted_at", null),
        sb.from("credit_notes").select("amount").gte("cn_date", monthStart).is("deleted_at", null),
      ]);

    const sum = (rows, key) => (rows || []).reduce((a, r) => a + Number(r[key] || 0), 0);
    const todaySalesTotal = sum(todaySales, "total_amount") - sum(todayCn, "amount");
    const todayExpTotal = sum(todayExp, "amount");
    const monthSalesTotal = sum(monthSales, "total_amount") - sum(monthCn, "amount");
    const monthExpTotal = sum(monthExp, "amount");
    const totalReceivable = sum(receivables, "effective_balance");

    $("dash-cards").innerHTML = [
      card("Today's sales", fmtMoney(todaySalesTotal), "good"),
      card("Today's expenses", fmtMoney(todayExpTotal), "bad"),
      card("Month-to-date net", fmtMoney(monthSalesTotal - monthExpTotal), monthSalesTotal - monthExpTotal >= 0 ? "good" : "bad"),
      card("Outstanding receivables", fmtMoney(totalReceivable), "warn"),
    ].join("");

    function card(label, value, cls) {
      return `<div class="stat-card"><div class="label">${label}</div><div class="value ${cls}">₱ ${value}</div></div>`;
    }

    // recent sales
    const tb = $("dash-recent-sales").querySelector("tbody");
    tb.innerHTML = (recentSales || []).length
      ? recentSales.map((r) => `<tr>
          <td>${fmtDate(r.trx_date)}</td><td>${escapeHtml(r.tradename)}</td><td>${escapeHtml(r.reference_person || "")}</td>
          <td class="num">₱ ${fmtMoney(r.total_amount)}</td><td class="num">₱ ${fmtMoney(r.running_balance)}</td><td>${statusBadge(r.running_status)}</td>
        </tr>`).join("")
      : `<tr class="empty-row"><td colspan="6">No sales logged yet</td></tr>`;

    // bills due soon
    const period = monthISO();
    const { data: bills } = await sb
      .from("bill_payments")
      .select("*, billers(name)")
      .eq("period", period);
    const bt = $("dash-bills-table").querySelector("tbody");
    const soon = (bills || []).sort((a, b) => (a.due_date || "9999").localeCompare(b.due_date || "9999")).slice(0, 8);
    bt.innerHTML = soon.length
      ? soon.map((b) => {
          const paid = Number(b.amount_paid || 0) >= Number(b.total_amount || 0) && Number(b.total_amount || 0) > 0;
          const overdue = !paid && b.due_date && b.due_date < todayISO();
          const status = paid ? statusBadge("FULLY PAID") : overdue ? statusBadge("UNPAID") : statusBadge("PARTIAL");
          return `<tr><td>${escapeHtml(b.billers?.name || "")}</td><td>${fmtDate(b.due_date)}</td><td class="num">₱ ${fmtMoney(b.total_amount)}</td><td>${status}</td></tr>`;
        }).join("")
      : `<tr class="empty-row"><td colspan="4">No billers set up yet — add one in Bill Tracker</td></tr>`;

    // sparkline: last 14 days sales vs expenses
    const since = new Date();
    since.setDate(since.getDate() - 13);
    const sinceISO = since.toISOString().slice(0, 10);
    const [{ data: spSales }, { data: spExp }] = await Promise.all([
      sb.from("sales").select("trx_date,total_amount").gte("trx_date", sinceISO).is("deleted_at", null),
      sb.from("expenses").select("trx_date,amount").gte("trx_date", sinceISO).is("deleted_at", null),
    ]);
    const days = [];
    for (let i = 0; i < 14; i++) {
      const d = new Date(since);
      d.setDate(d.getDate() + i);
      const iso = d.toISOString().slice(0, 10);
      const s = sum((spSales || []).filter((r) => r.trx_date === iso), "total_amount");
      const e = sum((spExp || []).filter((r) => r.trx_date === iso), "amount");
      days.push({ iso, s, e });
    }
    const max = Math.max(1, ...days.map((d) => Math.max(d.s, d.e)));
    $("dash-sparkline").innerHTML = days
      .map((d) => {
        const h = Math.max(2, Math.round((d.s / max) * 52));
        const isToday = d.iso === todayISO();
        return `<div class="sparkbar${isToday ? " today" : ""}" style="height:${h}px" title="${fmtDate(d.iso)} — sales ₱${fmtMoney(d.s)} / expenses ₱${fmtMoney(d.e)}"></div>`;
      })
      .join("");

    refreshDatalists();
  }

  /* =====================================================================
     DAILY SALES
     ===================================================================== */
  // Sole Prop is VAT-registered -- show zero-rated/exempt + VAT preview.
  // Corp is Non-VAT -- hide those (item 7): only gross/discount/tax withheld
  // apply there, plus a threshold banner if cumulative sales get close to
  // (or cross) the VAT registration threshold.
  function updateSalesFormForEntity() {
    const isSoleProp = currentSalesEntity === "SOLE PROPRIETORSHIP";
    ["sales-zerorated-field", "sales-vatexempt-field", "sales-vat-preview-field"].forEach((id) => {
      $(id).style.display = isSoleProp ? "" : "none";
    });
    updateSalesVatPreview();
  }
  function updateSalesVatPreview() {
    if (currentSalesEntity !== "SOLE PROPRIETORSHIP") return;
    const gross = Number($("sales-total").value || 0);
    const exempt = $("sales-vatexempt").checked || $("sales-zerorated").checked;
    const { vat } = computeNetVat(gross, currentSalesEntity, exempt);
    $("sales-vat-preview").value = "₱ " + fmtMoney(vat) + ($("sales-zerorated").checked ? " (zero-rated)" : $("sales-vatexempt").checked ? " (exempt)" : "");
  }
  // EWT is withheld on the NET-of-VAT amount for a VAT-registered sale --
  // gross only doubles as the basis when there's no VAT to net out (Corp,
  // since it's Non-VAT, or a Sole Prop sale that's zero-rated/VAT-exempt).
  // computeNetVat() already returns net === gross in exactly those cases,
  // so using its `net` as the withholding basis handles all three
  // situations correctly without special-casing any of them here.
  function updateSalesTaxWithheldFromPct() {
    const pct = $("sales-taxwithheld-pct").value;
    const hint = $("sales-taxwithheld-basis-hint");
    if (!pct) { if (hint) hint.textContent = ""; return; }
    const gross = Number($("sales-total").value || 0);
    const exempt = $("sales-zerorated").checked || $("sales-vatexempt").checked;
    const { net } = computeNetVat(gross, currentSalesEntity, exempt);
    $("sales-taxwithheld").value = net > 0 ? (net * Number(pct)).toFixed(2) : "";
    $("sales-atc").value = atcForRate(pct) || $("sales-atc").value;
    if (hint) {
      hint.textContent = currentSalesEntity === "SOLE PROPRIETORSHIP" && !exempt
        ? `computed on net-of-VAT ₱${fmtMoney(net)}`
        : "computed on gross (no VAT to net out)";
    }
    updateSales2307FieldVisibility();
  }
  function updateSales2307FieldVisibility() {
    const show = Number($("sales-taxwithheld").value || 0) > 0;
    $("sales-2307status-field").style.display = show ? "" : "none";
    $("sales-2307upload-field").style.display = show && $("sales-2307status").value === "yes" ? "" : "none";
  }
  // Advisory only -- never auto-charges VAT on Corp sales. Crossing the
  // threshold is a real BIR registration change (new COR, new invoicing
  // rules) that has to happen through BIR first; the app just flags it so
  // 5JS can review and act on it with the client.
  async function checkCorpVatThreshold() {
    const banner = $("sales-vat-threshold-banner");
    if (currentSalesEntity !== "CORPORATION" || !sb) { banner.style.display = "none"; return; }
    const yearStart = new Date().getFullYear() + "-01-01";
    const { data } = await sb.from("sales").select("total_amount").eq("business_entity", "CORPORATION").gte("trx_date", yearStart).is("deleted_at", null);
    const ytd = (data || []).reduce((a, r) => a + Number(r.total_amount || 0), 0);
    if (ytd >= VAT_THRESHOLD) {
      banner.textContent = `⚠ LIC Printing Corporation's cumulative sales this year are ₱${fmtMoney(ytd)} — at or above the ₱${fmtMoney(VAT_THRESHOLD)} VAT threshold. This is a monitoring flag only (VAT is NOT auto-charged here) — please review VAT registration status with BIR.`;
      banner.style.display = "";
    } else if (ytd >= VAT_THRESHOLD * 0.85) {
      banner.textContent = `Note: LIC Printing Corporation's cumulative sales this year are ₱${fmtMoney(ytd)}, approaching the ₱${fmtMoney(VAT_THRESHOLD)} VAT threshold.`;
      banner.style.display = "";
    } else {
      banner.style.display = "none";
    }
  }
  async function uploadClientCertificate(file, saleId) {
    if (!file) return null;
    const path = `2307-received/${saleId}-${Date.now()}-${file.name.replace(/[^a-zA-Z0-9._-]/g, "_")}`;
    const { error } = await sb.storage.from("attachments").upload(path, file, { upsert: true });
    if (error) {
      toast("Sale saved, but the 2307 file upload failed: " + error.message + " (has the 'attachments' Storage bucket been created in Supabase?)", true);
      return null;
    }
    return path;
  }
  // A BIR receipt that covers several Xero invoices paid in ONE payment is
  // marked with this tag at the start of the sale's Remarks (the checkbox on the
  // sales form adds / removes it), so the duplicate-receipt warnings and Data
  // checks know the sharing is intentional.
  const SHARED_RCPT_TAG = "[COMBINED RECEIPT]";
  const hasSharedTag = (remarks) => String(remarks || "").includes(SHARED_RCPT_TAG);
  const stripSharedTag = (remarks) => String(remarks || "").replace(SHARED_RCPT_TAG, "").trim();
  // Installment guard. Every payment of the same Xero invoice should carry the
  // SAME Total (the full invoice amount); only "Amount received" changes per
  // payment. A wrong Total on the balance / full-payment entry is the most
  // common data-entry slip, so compare against the earlier entries of the
  // same invoice and warn (live under the form, and again before saving).
  let amountCheckSeq = 0;
  async function checkInvoiceAmounts() {
    const rawInv = $("sales-invoice").value.trim();
    if (!rawInv || !sb) return [];
    const norm = (v) => String(v || "").trim().replace(/\s+/g, " ").toUpperCase();
    const invKey = norm(rawInv);
    const ent = $("sales-entity").value || "SOLE PROPRIETORSHIP";
    const editingId = $("sales-id").value;
    const total = Number($("sales-total").value || 0);
    const received = Number($("sales-received").value || 0);
    const pattern = "%" + rawInv.replace(/[%_,()]/g, "").split(/\s+/).join("%") + "%";
    const { data, error } = await sb.from("sales")
      .select("id,trx_date,total_amount,amount_received,invoice_no,business_entity")
      .is("deleted_at", null).ilike("invoice_no", pattern).limit(200);
    if (error || !data) return [];
    const others = data
      .filter((r) => norm(r.invoice_no) === invKey
        && (r.business_entity || "SOLE PROPRIETORSHIP") === ent
        && String(r.id) !== String(editingId))
      .sort((a, b) => String(a.trx_date || "").localeCompare(String(b.trx_date || "")) || Number(a.id) - Number(b.id));
    if (!others.length || !(total > 0)) return [];
    const base = Number(others[0].total_amount || 0);
    const prior = others.reduce((t, r) => t + Number(r.amount_received || 0), 0);
    const warns = [];
    if (Math.abs(total - base) > 0.01) {
      const isFinal = received > 0 && prior + received >= base - 0.01;
      warns.push(
        (isFinal ? "Mukhang ito ang BALANCE / FULL payment, pero " : "") +
        `ang Total na ₱${fmtMoney(total)} ay iba sa Total ng mga naunang entry ng ${rawInv} (₱${fmtMoney(base)}). ` +
        `Dapat pareho ang Total sa lahat ng payment ng iisang invoice — ang halaga ng bayad ay ilagay sa "Amount received".`);
    }
    if (prior + received > base + 0.01) {
      warns.push(`Sobra: naunang bayad ₱${fmtMoney(prior)} + ito ₱${fmtMoney(received)} = ₱${fmtMoney(prior + received)}, lampas sa total ng invoice na ₱${fmtMoney(base)}.`);
    }
    return warns;
  }
  // Duplicate BIR receipt guard. One BIR receipt no. belongs to one sale (the
  // payments of a single Xero invoice may share it). Warn when the number is
  // already used by a different invoice / customer, in Daily Sales or in the
  // Sales Report.
  async function checkDuplicateReceipt() {
    const rcpt = $("sales-bir").value.trim().replace(/\.0+$/, "");
    if (!rcpt || !sb || $("sales-sharedrcpt").checked) return [];
    const norm = (v) => String(v || "").trim().replace(/\s+/g, " ").toUpperCase();
    const ent = $("sales-entity").value || "SOLE PROPRIETORSHIP";
    const editingId = $("sales-id").value;
    const myInv = norm($("sales-invoice").value);
    const variants = [rcpt, rcpt + ".0"];
    const [salesRes, repRes] = await Promise.all([
      sb.from("sales").select("id,trx_date,tradename,total_amount,invoice_no,business_entity")
        .is("deleted_at", null).in("bir_receipt_no", variants).limit(50),
      sb.from("issued_invoices").select("id,sale_id,invoice_date,customer_name,gross_sales,business_entity,cancelled")
        .in("invoice_no", variants).limit(50),
    ]);
    const warns = [];
    const sameEnt = (e) => (e || "SOLE PROPRIETORSHIP") === ent;
    const salesHits = (salesRes.data || []).filter((r) => String(r.id) !== String(editingId) && sameEnt(r.business_entity));
    const seenIds = new Set(salesHits.map((r) => String(r.id)));
    if (editingId) seenIds.add(String(editingId));
    salesHits.forEach((r) => {
      if (myInv && norm(r.invoice_no) === myInv) return; // same invoice, another installment: allowed
      warns.push(`Ang BIR receipt no. ${rcpt} ay gamit na sa Daily Sales: ${r.tradename || "?"} (${r.trx_date}, ₱${fmtMoney(r.total_amount)}${r.invoice_no ? ", " + r.invoice_no : ""}). Iisang receipt no. lang dapat ang bawat benta.`);
    });
    (repRes.data || []).filter((r) => !r.cancelled && sameEnt(r.business_entity) && !seenIds.has(String(r.sale_id))).forEach((r) => {
      warns.push(`Ang BIR receipt no. ${rcpt} ay nasa Sales Report na: ${r.customer_name || "?"} (${r.invoice_date || "no date"}, ₱${fmtMoney(r.gross_sales)}). Kung ibang benta ito, doble ang receipt no.; kung ito rin ang benta na ito, balewalain.`);
    });
    return warns;
  }
  async function checkSaleWarnings() {
    const a = await checkInvoiceAmounts();
    let b = [];
    try { b = await checkDuplicateReceipt(); } catch (e) { b = []; }
    return [...a, ...b];
  }
  async function refreshAmountWarning() {
    const box = $("sales-amount-warning");
    if (!box) return;
    const seq = ++amountCheckSeq;
    let warns = [];
    try { warns = await checkSaleWarnings(); } catch (e) { warns = []; }
    if (seq !== amountCheckSeq) return;
    if (!warns.length) { box.style.display = "none"; box.textContent = ""; return; }
    box.innerHTML = "<strong>⚠ Pakisuri bago i-save:</strong><br>" + warns.map(escapeHtml).join("<br>");
    box.style.display = "";
  }
  function initSalesForm() {
    $("sales-date").value = todayISO();
    wireEntityPicker("sales");
    setSalesEntity("");
    $("sales-total").addEventListener("input", () => { updateSalesTaxWithheldFromPct(); updateSalesVatPreview(); });
    let amountWarnTimer = null;
    const queueAmountWarning = () => { clearTimeout(amountWarnTimer); amountWarnTimer = setTimeout(refreshAmountWarning, 400); };
    ["sales-invoice", "sales-total", "sales-received", "sales-bir", "sales-sharedrcpt"].forEach((id) => {
      $(id).addEventListener("input", queueAmountWarning);
      $(id).addEventListener("change", queueAmountWarning);
    });
    $("sales-taxwithheld-pct").addEventListener("change", updateSalesTaxWithheldFromPct);
    $("sales-taxwithheld").addEventListener("input", updateSales2307FieldVisibility);
    $("sales-2307status").addEventListener("change", updateSales2307FieldVisibility);
    $("sales-zerorated").addEventListener("change", () => {
      if ($("sales-zerorated").checked) $("sales-vatexempt").checked = false;
      updateSalesVatPreview();
      updateSalesTaxWithheldFromPct();
    });
    $("sales-vatexempt").addEventListener("change", () => {
      if ($("sales-vatexempt").checked) $("sales-zerorated").checked = false;
      updateSalesVatPreview();
      updateSalesTaxWithheldFromPct();
    });
    $("sales-form").addEventListener("submit", async (e) => {
      e.preventDefault();
      if (!requireDb()) return;
      if (!confirmEntityBeforeSave("sales", currentSalesEntity, $("sales-date").value)) return;
      const amountWarns = await checkSaleWarnings();
      if (amountWarns.length && !confirm("⚠ Pakisuri bago i-save:\n\n" + amountWarns.map((w) => "• " + w).join("\n\n") + "\n\nI-save pa rin?")) return;
      const id = $("sales-id").value;
      const grossAmount = Number($("sales-total").value || 0);
      const zeroRated = $("sales-zerorated").checked;
      const vatExempt = $("sales-vatexempt").checked;
      const { vat } = computeNetVat(grossAmount, $("sales-entity").value, zeroRated || vatExempt);
      const pct = $("sales-taxwithheld-pct").value;
      const clientIssuedSel = $("sales-2307status").value; // "", "yes", "no"
      const certFile = $("sales-2307upload").files[0] || null;
      const payload = {
        trx_date: $("sales-date").value,
        tradename: $("sales-tradename").value.trim(),
        quote_no: $("sales-quote").value.trim() || null,
        reference_person: $("sales-staff").value.trim() || null,
        total_amount: grossAmount,
        amount_received: Number($("sales-received").value || 0),
        mode_of_payment: $("sales-mode").value.trim() || null,
        invoice_no: $("sales-invoice").value.trim() || null,
        business_entity: $("sales-entity").value || null,
        tin: $("sales-tin").value.trim() || null,
        atc: $("sales-atc").value.trim() || null,
        tax_withheld: $("sales-taxwithheld").value ? Number($("sales-taxwithheld").value) : null,
        tax_withheld_rate: pct ? Number(pct) : null,
        bir_receipt_no: $("sales-bir").value.trim() || null,
        is_walkin: $("sales-walkin").checked,
        zero_rated: zeroRated,
        vat_exempt: vatExempt,
        vat_amount: currentSalesEntity === "SOLE PROPRIETORSHIP" ? vat : 0,
        discount_amount: $("sales-discount").value ? Number($("sales-discount").value) : 0,
        discount_details: $("sales-discount-details").value.trim() || null,
        description: $("sales-description").value.trim() || null,
        remarks: (($("sales-sharedrcpt").checked ? SHARED_RCPT_TAG + " " : "") + $("sales-remarks").value.trim()).trim() || null,
      };
      let error, savedId = id || null;
      if (id) {
        ({ error } = await sb.from("sales").update(payload).eq("id", id));
      } else {
        const { data, error: insErr } = await sb.from("sales").insert(payload).select("id").single();
        error = insErr;
        if (data) savedId = data.id;
      }
      if (error) return toast(error.message, true);
      let msg = id ? "Sale updated" : "Sale saved";
      if (savedId) {
        let certPath = null;
        if (certFile) certPath = await uploadClientCertificate(certFile, savedId);
        await syncSaleWithholding(savedId, payload, {
          clientIssued: clientIssuedSel === "yes" ? true : clientIssuedSel === "no" ? false : null,
          certificateFilePath: certPath,
        });
        if (Number(payload.tax_withheld || 0) > 0) msg += " — 2307 (Received) synced";
        await syncSalesReport(savedId, payload);
        if ((payload.bir_receipt_no || "").trim()) msg += " — Sales Report synced";
      }
      toast(msg);
      resetSalesForm();
      loadSales();
      loadDashboard.dirty = true;
      checkCorpVatThreshold();
    });
    $("sales-cancel-edit").addEventListener("click", resetSalesForm);
    $("sales-f-apply").addEventListener("click", loadSales);
    $("sales-f-search").addEventListener("keydown", (e) => {
      if (e.key === "Enter") { e.preventDefault(); loadSales(); }
    });
    ["sales-f-from", "sales-f-to", "sales-f-status", "sales-f-entity"].forEach((id) => $(id).addEventListener("change", loadSales));
    $("sales-f-clear").addEventListener("click", () => {
      ["sales-f-from", "sales-f-to", "sales-f-search"].forEach((id) => ($(id).value = ""));
      $("sales-f-status").value = "";
      $("sales-f-entity").value = "";
      loadSales();
    });
    $("sales-export").addEventListener("click", async () => {
      if (!requireDb()) return;
      const rows = await fetchSalesRows();
      const fEnt = $("sales-f-entity").value;
      downloadCSV(fEnt === "CORPORATION" ? "sales_corporation.csv" : fEnt === "SOLE PROPRIETORSHIP" ? "sales_sole_prop.csv" : "sales_both_entities.csv", rows, [
        { label: "Date", key: "trx_date" }, { label: "Entity", get: (r) => entityLabel(r.business_entity) }, { label: "Tradename", key: "tradename" },
        { label: "Employee", key: "reference_person" }, { label: "Total", key: "total_amount" },
        { label: "Received", key: "amount_received" }, { label: "Balance", key: "running_balance" },
        { label: "Status", key: "running_status" }, { label: "Mode", key: "mode_of_payment" },
        { label: "Xero Invoice No", key: "invoice_no" }, { label: "Business Entity", key: "business_entity" },
        { label: "TIN", key: "tin" }, { label: "ATC", key: "atc" }, { label: "Tax Withheld", key: "tax_withheld" },
        { label: "Payment Confirmed", get: (r) => (r.payment_confirmed ? "Yes" : "No") },
        { label: "Remarks", key: "remarks" },
      ]);
    });
  }
  function resetSalesForm() {
    $("sales-form").reset();
    $("sales-id").value = "";
    $("sales-entity").value = currentSalesEntity;
    paintEntityForm("sales", currentSalesEntity);
    $("sales-date").value = todayISO();
    $("sales-received").value = "0";
    $("sales-vat-preview").value = "";
    amountCheckSeq++;
    if ($("sales-amount-warning")) $("sales-amount-warning").style.display = "none";
    $("sales-form-title").textContent = "Log a sale";
    $("sales-cancel-edit").style.display = "none";
    updateSalesFormForEntity();
    updateSales2307FieldVisibility();
  }

  // A sale with tax actually withheld means the customer is the withholding
  // agent and owes US a 2307 (we hold it as a tax credit) — keep one
  // withholding_2307 row (direction 'received') in sync with each sale row.
  async function syncSaleWithholding(saleId, payload, opts) {
    const taxWithheld = Number(payload.tax_withheld || 0);
    if (taxWithheld > 0) {
      const monthStr = payload.trx_date.slice(0, 7);
      const whPayload = {
        sale_id: saleId,
        direction: "received",
        year: Number(payload.trx_date.slice(0, 4)),
        quarter: quarterOf(monthStr),
        month: monthStr + "-01",
        tin: payload.tin,
        payee_name: payload.tradename,
        atc: payload.atc,
        income_payment: payload.total_amount,
        tax_withheld: taxWithheld,
        invoice_ref: payload.invoice_no,
        business_entity: payload.business_entity || null,
        // Whether the client has actually handed over the physical 2307 --
        // NOT auto-assumed true just because tax was withheld (item 3).
        client_issued: opts && opts.clientIssued !== undefined ? opts.clientIssued : null,
      };
      if (opts && opts.certificateFilePath) whPayload.certificate_file_path = opts.certificateFilePath;
      const { error } = await sb.from("withholding_2307").upsert(whPayload, { onConflict: "sale_id" });
      if (error) toast("Sale saved, but the linked 2307 failed: " + error.message, true);
    } else {
      await sb.from("withholding_2307").delete().eq("sale_id", saleId);
    }
  }

  // A sale with a BIR receipt number is an officially issued invoice for BIR
  // purposes -- keep one issued_invoices row (linked by sale_id) in sync with
  // it instead of re-typing it on the Sales Report page. Rows with no sale_id
  // (carried over from the Declarations sheet) are never touched by this.
  // LIC Printing Shop (Sole Proprietorship) is VAT-registered; LIC Printing
  // Corporation is NON-VAT (percentage tax) -- non-VAT receipts show no VAT
  // breakdown, so gross = net and VAT = 0 for that entity.
  function computeNetVat(gross, entity, exemptOrZeroRated) {
    if (entity === "CORPORATION" || exemptOrZeroRated) return { net: gross, vat: 0 };
    const net = gross / 1.12;
    return { net, vat: gross - net };
  }
  // Amount that goes on the Sales Report for a sale: what was actually
  // received on this payment plus the tax the customer withheld (they paid it
  // to BIR for us), never above the sale's Total. Nothing received on the row
  // -> the Total. Mirrors sales_report_amount() in migration 50.
  function reportAmount(received, withheld, total) {
    const rec = Number(received || 0), tot = Number(total || 0);
    return rec > 0 ? Math.min(rec + Number(withheld || 0), tot) : tot;
  }
  async function syncSalesReport(saleId, payload) {
    const receiptNo = (payload.bir_receipt_no || "").trim();
    if (receiptNo) {
      const gross = reportAmount(payload.amount_received, payload.tax_withheld, payload.total_amount);
      const { net, vat } = computeNetVat(gross, payload.business_entity, payload.zero_rated || payload.vat_exempt);
      const taxWithheld = Number(payload.tax_withheld || 0);
      const monthStr = payload.trx_date.slice(0, 7);
      const invPayload = {
        sale_id: saleId,
        business_entity: payload.business_entity,
        month_declared: monthStr + "-01",
        invoice_date: payload.trx_date,
        invoice_no: receiptNo,
        tin: payload.tin,
        customer_name: payload.tradename,
        gross_sales: gross,
        net_sales: net,
        vat: vat,
        withholding_tax: taxWithheld,
        total_due: gross - taxWithheld,
        with_2307: taxWithheld > 0,
      };
      const { error } = await sb.from("issued_invoices").upsert(invPayload, { onConflict: "sale_id" });
      if (error) toast("Sale saved, but the linked Sales Report entry failed: " + error.message, true);
    } else {
      await sb.from("issued_invoices").delete().eq("sale_id", saleId);
    }
  }
  async function fetchSalesRows() {
    // Paged (see fetchAllPages) -- with several years of history now
    // imported, one entity's unfiltered sales log (and, worse, its CSV
    // export) can pass 1000 rows on its own; a flat .limit(1000) would
    // silently drop the rest.
    const from = $("sales-f-from").value, to = $("sales-f-to").value, status = $("sales-f-status").value, search = $("sales-f-search").value.trim();
    const entityF = $("sales-f-entity").value;
    const buildQ = (from_, to_) => {
      // Was missing .is("deleted_at", null) -- the exact same bug already
      // found and fixed in Sales Search (see the comment on its own
      // buildQ): a row already moved to Trash still showed up here as if
      // it were live, with nothing marking it as gone, so the same Xero
      // invoice could show 2 rows in Daily Sales while Sales Search (and
      // every other view) correctly showed only 1.
      let q = sb.from("v_sales_status").select("*").is("deleted_at", null).order("trx_date", { ascending: false }).order("id", { ascending: false });
      if (entityF) q = q.eq("business_entity", entityF);
      if (from) q = q.gte("trx_date", from);
      if (to) q = q.lte("trx_date", to);
      if (status) q = q.eq("status", status);
      if (search) q = q.ilike("tradename", `%${search}%`);
      return q.range(from_, to_);
    };
    const { data, error } = await fetchAllPages(buildQ);
    if (error) { toast(error.message, true); return []; }
    return data || [];
  }
  function entityLabel(v) {
    if (v === "SOLE PROPRIETORSHIP") return "Sole Prop";
    if (v === "CORPORATION") return "Corp";
    return "";
  }
  async function loadSales() {
    if (!requireDb()) return;
    const [rows, { data: whLinks }, { data: invLinks }] = await Promise.all([
      fetchSalesRows(),
      sb.from("withholding_2307").select("sale_id").not("sale_id", "is", null),
      sb.from("issued_invoices").select("sale_id").not("sale_id", "is", null),
    ]);
    const has2307 = new Set((whLinks || []).map((w) => w.sale_id));
    const hasInvoice = new Set((invLinks || []).map((w) => w.sale_id));
    const tb = $("sales-table").querySelector("tbody");
    tb.innerHTML = rows.length
      ? rows.map((r) => `<tr>
          <td>${fmtDate(r.trx_date)}</td><td>${entityBadge(r.business_entity)}</td><td>${escapeHtml(r.tradename)}</td><td>${escapeHtml(r.reference_person || "")}</td>
          <td class="num">₱ ${fmtMoney(r.total_amount)}</td><td class="num">₱ ${fmtMoney(r.amount_received)}</td>
          <td class="num">₱ ${fmtMoney(r.running_balance)}</td><td>${statusBadge(r.running_status)}</td>
          <td>${escapeHtml(r.mode_of_payment || "")}</td><td>${escapeHtml(r.invoice_no || "")}${r.linked_payment_label ? `<br><span class="hint">${escapeHtml(r.linked_payment_label)}</span>` : ""}</td>
          <td>${has2307.has(r.id) ? '<span class="badge good">2307</span>' : ""}</td>
          <td>${hasInvoice.has(r.id) ? '<span class="badge good">Filed</span>' : ""}</td>
          <td>
            ${r.payment_confirmed ? '<span class="badge good">Confirmed</span>' : '<span class="badge warn">Pending</span>'}
            ${currentRole === "admin" ? `<button class="btn small ghost" data-toggle-payment="${r.id}" data-confirmed="${r.payment_confirmed ? "1" : "0"}">${r.payment_confirmed ? "Unconfirm" : "Confirm"}</button>` : ""}
          </td>
          <td class="row-actions">
            <button class="btn small" data-edit-sale="${r.id}">Edit</button>
            <button class="btn small danger" data-del-sale="${r.id}">Del</button>
          </td>
        </tr>`).join("")
      : `<tr class="empty-row"><td colspan="14">No sales match these filters</td></tr>`;

    tb.querySelectorAll("[data-edit-sale]").forEach((btn) =>
      btn.addEventListener("click", () => editSale(rows.find((r) => String(r.id) === btn.dataset.editSale)))
    );
    tb.querySelectorAll("[data-del-sale]").forEach((btn) =>
      btn.addEventListener("click", () => softDeleteRow("sales", btn.dataset.delSale, loadSales))
    );
    tb.querySelectorAll("[data-toggle-payment]").forEach((btn) =>
      btn.addEventListener("click", async () => {
        if (!requireDb()) return;
        const id = btn.dataset.togglePayment;
        const next = btn.dataset.confirmed !== "1";
        const { error } = await sb.from("sales").update({ payment_confirmed: next }).eq("id", id);
        if (error) return toast(error.message, true);
        toast(next ? "Payment confirmed" : "Payment confirmation removed");
        loadSales();
      })
    );
  }
  async function editSale(r) {
    if (!r) return;
    $("sales-id").value = r.id;
    $("sales-date").value = r.trx_date;
    $("sales-tradename").value = r.tradename || "";
    $("sales-quote").value = r.quote_no || "";
    $("sales-staff").value = r.reference_person || "";
    $("sales-total").value = r.total_amount;
    $("sales-received").value = r.amount_received;
    $("sales-mode").value = r.mode_of_payment || "";
    $("sales-invoice").value = r.invoice_no || "";
    setSalesEntity(r.business_entity || "");
    refreshAmountWarning();
    $("sales-tin").value = r.tin || "";
    $("sales-atc").value = r.atc || "";
    $("sales-taxwithheld").value = r.tax_withheld ?? "";
    $("sales-taxwithheld-pct").value = r.tax_withheld_rate != null ? String(r.tax_withheld_rate) : "";
    $("sales-bir").value = r.bir_receipt_no || "";
    $("sales-walkin").checked = !!r.is_walkin;
    $("sales-zerorated").checked = !!r.zero_rated;
    $("sales-vatexempt").checked = !!r.vat_exempt;
    $("sales-discount").value = r.discount_amount || "";
    $("sales-discount-details").value = r.discount_details || "";
    $("sales-description").value = r.description || "";
    $("sales-remarks").value = stripSharedTag(r.remarks);
    $("sales-sharedrcpt").checked = hasSharedTag(r.remarks);
    $("sales-2307status").value = "";
    $("sales-2307upload").value = "";
    updateSalesFormForEntity();
    updateSales2307FieldVisibility();
    // Prefill "has the client issued the 2307" from the linked record, if
    // any, so re-saving an edit doesn't silently wipe out a status someone
    // already answered.
    if (Number(r.tax_withheld || 0) > 0 && requireDb()) {
      const { data: wh } = await sb.from("withholding_2307").select("client_issued").eq("sale_id", r.id).maybeSingle();
      if (wh && wh.client_issued === true) $("sales-2307status").value = "yes";
      else if (wh && wh.client_issued === false) $("sales-2307status").value = "no";
      updateSales2307FieldVisibility();
    }
    $("sales-form-title").textContent = "Edit sale";
    $("sales-cancel-edit").style.display = "inline-block";
    window.scrollTo({ top: 0, behavior: "smooth" });
  }
  async function deleteRow(table, id, reload) {
    if (!requireDb()) return;
    if (!confirm("Delete this record? This can't be undone.")) return;
    const { error } = await sb.from(table).delete().eq("id", id);
    if (error) return toast(error.message, true);
    toast("Deleted");
    reload();
  }
  // Sales and Expenses never get hard-deleted from the app -- the record
  // still matters for tracking total revenue/spend even if it turns out to
  // be a mistake or duplicate. This just stamps it as deleted (with who and
  // why) so it drops off every normal list and report; it can still be
  // found and restored from Audit & Integrity -> Trash.
  async function softDeleteRow(table, id, reload) {
    if (!requireDb()) return;
    const reason = prompt("Why are you deleting this? (kept in the audit trail — e.g. \"duplicate entry\", \"encoding mistake\")");
    if (reason === null) return; // cancelled
    const { data: { user } } = await sb.auth.getUser();
    const { error } = await sb.from(table).update({
      deleted_at: new Date().toISOString(),
      deleted_by: user?.email || null,
      delete_reason: reason.trim() || "(no reason given)",
    }).eq("id", id);
    if (error) return toast(error.message, true);
    toast("Moved to Trash (Audit & Integrity) — can be restored if needed");
    reload();
  }

  /* =====================================================================
     DAILY CASH COUNT (catches a sale that never got logged)
     ===================================================================== */
  function initCashCountForm() {
    $("cashcount-date").value = todayISO();
    $("cashcount-entity").value = currentSalesEntity || "SOLE PROPRIETORSHIP";
    $("cashcount-date").addEventListener("change", loadCashCountForDate);
    $("cashcount-entity").addEventListener("change", loadCashCountForDate);
    $("cashcount-save").addEventListener("click", saveCashCount);
  }
  async function loadCashCountForDate() {
    if (!sb) return;
    const date = $("cashcount-date").value || todayISO();
    const entity = $("cashcount-entity").value || "SOLE PROPRIETORSHIP";
    const { data } = await sb.from("daily_cash_counts").select("*")
      .eq("business_entity", entity).eq("count_date", date).maybeSingle();
    $("cashcount-cash").value = data ? data.counted_cash : "";
    $("cashcount-gcash").value = data ? data.counted_gcash : "";
    $("cashcount-other").value = data ? data.counted_other : "";
    $("cashcount-result").style.display = "none";
  }
  async function saveCashCount() {
    if (!requireDb()) return;
    const date = $("cashcount-date").value || todayISO();
    const entity = $("cashcount-entity").value || "SOLE PROPRIETORSHIP";
    const cash = Number($("cashcount-cash").value || 0);
    const gcash = Number($("cashcount-gcash").value || 0);
    const other = Number($("cashcount-other").value || 0);
    const { data: { user } } = await sb.auth.getUser();
    const { error } = await sb.from("daily_cash_counts").upsert({
      business_entity: entity,
      count_date: date,
      counted_cash: cash,
      counted_gcash: gcash,
      counted_other: other,
      counted_by: user?.email || null,
      updated_at: new Date().toISOString(),
    }, { onConflict: "business_entity,count_date" });
    if (error) return toast(error.message, true);

    const { data: rows, error: qErr } = await sb.from("sales")
      .select("amount_received,mode_of_payment")
      .eq("business_entity", entity)
      .eq("trx_date", date)
      .is("deleted_at", null);
    if (qErr) return toast(qErr.message, true);
    let recCash = 0, recGcash = 0, recOther = 0;
    (rows || []).forEach((r) => {
      const mode = (r.mode_of_payment || "").trim().toUpperCase();
      const amt = Number(r.amount_received || 0);
      if (mode === "CASH") recCash += amt;
      else if (mode === "GCASH") recGcash += amt;
      else recOther += amt;
    });
    const bucket = (label, counted, recorded) => {
      const diff = counted - recorded;
      const ok = Math.abs(diff) < 0.01;
      return `<div>${label}: counted ₱${fmtMoney(counted)} vs logged ₱${fmtMoney(recorded)} — ${
        ok ? '<span class="badge good">matches</span>' : `<span class="badge bad">off by ₱${fmtMoney(Math.abs(diff))}${diff > 0 ? " (more counted than logged)" : " (less counted than logged)"}</span>`
      }</div>`;
    };
    const anyMismatch = Math.abs(cash - recCash) >= 0.01 || Math.abs(gcash - recGcash) >= 0.01 || Math.abs(other - recOther) >= 0.01;
    $("cashcount-result").innerHTML = bucket("Cash", cash, recCash) + bucket("GCash", gcash, recGcash) + bucket("Other", other, recOther) +
      (anyMismatch ? '<p class="hint">A mismatch usually means a sale from this date wasn\'t logged yet, or was logged under a different payment mode — worth double-checking before closing out the day.</p>' : "");
    $("cashcount-result").style.display = "block";
    toast("Cash count saved");
  }

  /* =====================================================================
     DAILY EXPENSES
     ===================================================================== */
  function initExpensesForm() {
    $("expenses-date").value = todayISO();
    wireEntityPicker("expenses");
    setExpensesEntity("");
    $("expenses-form").addEventListener("submit", async (e) => {
      e.preventDefault();
      if (!requireDb()) return;
      if (!confirmEntityBeforeSave("expenses", currentExpensesEntity, $("expenses-date").value)) return;
      const id = $("expenses-id").value;
      const payload = {
        trx_date: $("expenses-date").value,
        business_scope: $("expenses-scope").value,
        business_entity: $("expenses-entity").value || null,
        tax_type: $("expenses-taxtype").value,
        tin: $("expenses-tin").value.trim() || null,
        business_name: $("expenses-business").value.trim(),
        amount: Number($("expenses-amount").value || 0),
        category: $("expenses-category").value.trim() || null,
        mode_of_payment: $("expenses-mode").value.trim() || null,
        invoice_no: $("expenses-invoice").value.trim() || null,
        atc: $("expenses-atc").value.trim() || null,
        tax_withheld: $("expenses-taxwithheld").value ? Number($("expenses-taxwithheld").value) : null,
        particulars: $("expenses-particulars").value.trim() || null,
        remarks: $("expenses-remarks").value.trim() || null,
      };
      let error, savedId = id ? Number(id) : null;
      if (id) {
        ({ error } = await sb.from("expenses").update(payload).eq("id", id));
      } else {
        const res = await sb.from("expenses").insert(payload).select("id").single();
        error = res.error;
        savedId = res.data?.id ?? null;
      }
      if (error) return toast(error.message, true);
      if (savedId) await syncExpenseWithholding(savedId, payload);
      const suffix = Number(payload.tax_withheld) > 0 ? " — 2307 (Issued) synced" : "";
      toast((id ? "Expense updated" : "Expense saved") + suffix);
      resetExpensesForm();
      loadExpenses();
    });
    $("expenses-cancel-edit").addEventListener("click", resetExpensesForm);
    $("expenses-f-apply").addEventListener("click", loadExpenses);
    $("expenses-f-search").addEventListener("keydown", (e) => {
      if (e.key === "Enter") { e.preventDefault(); loadExpenses(); }
    });
    ["expenses-f-from", "expenses-f-to", "expenses-f-withholding", "expenses-f-entity"].forEach((id) => $(id).addEventListener("change", loadExpenses));
    $("expenses-f-clear").addEventListener("click", () => {
      ["expenses-f-from", "expenses-f-to", "expenses-f-category", "expenses-f-search"].forEach((id) => ($(id).value = ""));
      $("expenses-f-withholding").value = "";
      $("expenses-f-entity").value = "";
      loadExpenses();
    });
    $("expenses-export").addEventListener("click", async () => {
      if (!requireDb()) return;
      const rows = await fetchExpensesRows();
      const fEnt = $("expenses-f-entity").value;
      downloadCSV(fEnt === "CORPORATION" ? "expenses_corporation.csv" : fEnt === "SOLE PROPRIETORSHIP" ? "expenses_sole_prop.csv" : "expenses_both_entities.csv", rows, [
        { label: "Date", key: "trx_date" }, { label: "Entity", get: (r) => entityLabel(r.business_entity) }, { label: "Business", key: "business_name" },
        { label: "Category", key: "category" }, { label: "Tax Type", key: "tax_type" },
        { label: "Amount", key: "amount" }, { label: "Mode", key: "mode_of_payment" },
        { label: "TIN", key: "tin" }, { label: "ATC", key: "atc" }, { label: "Tax Withheld", key: "tax_withheld" },
        { label: "Particulars", key: "particulars" },
      ]);
    });
  }
  function resetExpensesForm() {
    $("expenses-form").reset();
    $("expenses-id").value = "";
    $("expenses-entity").value = currentExpensesEntity;
    paintEntityForm("expenses", currentExpensesEntity);
    $("expenses-date").value = todayISO();
    $("expenses-form-title").textContent = "Log an expense";
    $("expenses-cancel-edit").style.display = "none";
  }

  function quarterOf(monthStr) {
    // monthStr like "2026-09" or "2026-09-01"
    const m = Number(monthStr.slice(5, 7));
    return `Q${Math.floor((m - 1) / 3) + 1}`;
  }

  // ---------------------------------------------------------------------
  // Generate a printable/signable Certificate of Creditable Tax Withheld
  // at Source (BIR Form 2307), one PDF per certificate, so it can be
  // downloaded, signed, and sent straight to the vendor/lessor. Works from
  // whatever data is already on hand (an expense row, or a 2307 register
  // row) -- no extra lookups needed.
  // ---------------------------------------------------------------------
  function download2307Pdf({ entity, payeeName, tin, atc, incomePayment, taxWithheld, periodDate, invoiceRef }) {
    if (!window.jspdf || !window.jspdf.jsPDF) {
      toast("PDF library didn't load — check your internet connection and try again.", true);
      return;
    }
    const { jsPDF } = window.jspdf;
    const doc = new jsPDF({ unit: "mm", format: "a4" });
    const pageW = 210;
    const marginX = 18;
    let y = 20;

    const payorName = fullEntityLabel(entity || "SOLE PROPRIETORSHIP");
    const d = periodDate ? new Date(periodDate) : new Date();
    const year = d.getFullYear();
    const monthStr = `${year}-${String(d.getMonth() + 1).padStart(2, "0")}`;
    const quarter = quarterOf(monthStr);
    const monthLabel = d.toLocaleDateString("en-US", { month: "long", year: "numeric" });

    doc.setFont("helvetica", "bold");
    doc.setFontSize(13);
    doc.text("CERTIFICATE OF CREDITABLE TAX WITHHELD AT SOURCE", pageW / 2, y, { align: "center" });
    y += 6;
    doc.setFontSize(11);
    doc.text("(BIR FORM 2307)", pageW / 2, y, { align: "center" });
    y += 8;
    doc.setFont("helvetica", "normal");
    doc.setFontSize(10);
    doc.text(`For the period ended: ${monthLabel}  (${quarter} ${year})`, pageW / 2, y, { align: "center" });
    y += 12;

    function section(title) {
      doc.setFont("helvetica", "bold");
      doc.setFontSize(10);
      doc.text(title, marginX, y);
      y += 1.5;
      doc.setDrawColor(180);
      doc.line(marginX, y, pageW - marginX, y);
      y += 6;
      doc.setFont("helvetica", "normal");
    }
    function line(label, value) {
      doc.setFont("helvetica", "bold");
      doc.text(label, marginX, y);
      doc.setFont("helvetica", "normal");
      doc.text(String(value || ""), marginX + 45, y);
      doc.setDrawColor(150);
      doc.line(marginX + 45, y + 1, pageW - marginX, y + 1);
      y += 8;
    }

    section("PART I — PAYOR / WITHHOLDING AGENT");
    line("Name:", payorName);
    line("TIN:", "");
    line("Registered Address:", "");
    y += 2;

    section("PART II — PAYEE (INCOME RECIPIENT)");
    line("Name:", payeeName);
    line("TIN:", tin || "");
    line("Registered Address:", "");
    y += 4;

    // Withholding table
    doc.setDrawColor(0);
    const colX = [marginX, marginX + 30, marginX + 105, marginX + 145];
    const tableRight = pageW - marginX;
    const rowH = 9;
    doc.setFont("helvetica", "bold");
    doc.setFontSize(9);
    doc.rect(marginX, y, tableRight - marginX, rowH);
    doc.text("ATC", colX[0] + 2, y + 6);
    doc.text("Nature of Income Payment", colX[1] + 2, y + 6);
    doc.text("Income Payment", colX[2] + 2, y + 6);
    doc.text("Tax Withheld", colX[3] + 2, y + 6);
    [colX[1], colX[2], colX[3]].forEach((x) => doc.line(x, y, x, y + rowH));
    y += rowH;

    doc.setFont("helvetica", "normal");
    doc.rect(marginX, y, tableRight - marginX, rowH);
    doc.text(String(atc || ""), colX[0] + 2, y + 6);
    doc.text(invoiceRef ? `Ref: ${invoiceRef}` : "", colX[1] + 2, y + 6);
    doc.text(`Php ${fmtMoney(incomePayment)}`, colX[2] + 2, y + 6);
    doc.text(`Php ${fmtMoney(taxWithheld)}`, colX[3] + 2, y + 6);
    [colX[1], colX[2], colX[3]].forEach((x) => doc.line(x, y, x, y + rowH));
    y += rowH;

    doc.setFont("helvetica", "bold");
    doc.rect(marginX, y, tableRight - marginX, rowH);
    doc.text("TOTAL", colX[1] + 2, y + 6);
    doc.text(`Php ${fmtMoney(incomePayment)}`, colX[2] + 2, y + 6);
    doc.text(`Php ${fmtMoney(taxWithheld)}`, colX[3] + 2, y + 6);
    [colX[1], colX[2], colX[3]].forEach((x) => doc.line(x, y, x, y + rowH));
    y += rowH + 10;

    doc.setFont("helvetica", "normal");
    doc.setFontSize(8.5);
    const declaration = "I declare, under the penalties of perjury, that this certificate has been made in good faith, verified by me, and to the best of my knowledge and belief, is true and correct, pursuant to the provisions of the National Internal Revenue Code, as amended, and the regulations issued under authority thereof.";
    const wrapped = doc.splitTextToSize(declaration, tableRight - marginX);
    doc.text(wrapped, marginX, y);
    y += wrapped.length * 4 + 14;

    const sigColW = (tableRight - marginX - 10) / 2;
    doc.line(marginX, y, marginX + sigColW, y);
    doc.line(marginX + sigColW + 10, y, tableRight, y);
    y += 5;
    doc.setFontSize(9);
    doc.text("Signature over Printed Name (Payor)", marginX, y);
    doc.text("Signature over Printed Name (Payee)", marginX + sigColW + 10, y);
    y += 10;
    doc.line(marginX, y, marginX + sigColW, y);
    doc.line(marginX + sigColW + 10, y, tableRight, y);
    y += 5;
    doc.text("Date", marginX, y);
    doc.text("Date", marginX + sigColW + 10, y);

    doc.setFontSize(7.5);
    doc.setTextColor(140);
    doc.text("Generated from " + payorName + "'s Financial System — please review all details before signing and filing.", marginX, 287);

    const safeName = (payeeName || "payee").replace(/[^a-z0-9]+/gi, "_").slice(0, 40);
    doc.save(`2307_${safeName}_${monthStr}.pdf`);
  }

  // An expense with tax actually withheld means WE owe the vendor a 2307
  // (we're the withholding agent) — keep one withholding_2307 row (direction
  // 'issued') in sync with each expense row instead of asking for the same
  // numbers twice.
  async function syncExpenseWithholding(expenseId, payload) {
    const taxWithheld = Number(payload.tax_withheld || 0);
    if (taxWithheld > 0) {
      const monthStr = payload.trx_date.slice(0, 7);
      const whPayload = {
        expense_id: expenseId,
        direction: "issued",
        year: Number(payload.trx_date.slice(0, 4)),
        quarter: quarterOf(monthStr),
        month: monthStr + "-01",
        tin: payload.tin,
        payee_name: payload.business_name,
        atc: payload.atc,
        income_payment: payload.amount,
        tax_withheld: taxWithheld,
        invoice_ref: payload.invoice_no,
        business_entity: payload.business_entity || null,
      };
      const { error } = await sb.from("withholding_2307").upsert(whPayload, { onConflict: "expense_id" });
      if (error) toast("Expense saved, but the linked 2307 failed: " + error.message, true);
    } else {
      // No tax withheld (any more) — remove a previously auto-generated 2307 for this expense row, if any.
      await sb.from("withholding_2307").delete().eq("expense_id", expenseId);
    }
  }
  async function fetchExpensesRows() {
    // Paged (see fetchAllPages) -- same reasoning as fetchSalesRows(): one
    // entity's unfiltered expenses log/CSV export can now pass 1000 rows.
    const from = $("expenses-f-from").value, to = $("expenses-f-to").value, cat = $("expenses-f-category").value.trim(), search = $("expenses-f-search").value.trim();
    const withholding = $("expenses-f-withholding").value;
    const entityF = $("expenses-f-entity").value;
    const buildQ = (from_, to_) => {
      let q = sb.from("expenses").select("*").is("deleted_at", null).order("trx_date", { ascending: false }).order("id", { ascending: false });
      if (entityF) q = q.eq("business_entity", entityF);
      if (from) q = q.gte("trx_date", from);
      if (to) q = q.lte("trx_date", to);
      if (cat) q = q.ilike("category", `%${cat}%`);
      if (search) q = q.ilike("business_name", `%${search}%`);
      if (withholding === "with") q = q.gt("tax_withheld", 0);
      else if (withholding === "without") q = q.or("tax_withheld.is.null,tax_withheld.eq.0");
      return q.range(from_, to_);
    };
    const { data, error } = await fetchAllPages(buildQ);
    if (error) { toast(error.message, true); return []; }
    return data || [];
  }
  async function loadExpenses() {
    if (!requireDb()) return;
    const [rows, { data: whLinks }] = await Promise.all([
      fetchExpensesRows(),
      sb.from("withholding_2307").select("expense_id").not("expense_id", "is", null),
    ]);
    const has2307 = new Set((whLinks || []).map((w) => w.expense_id));
    const tb = $("expenses-table").querySelector("tbody");
    tb.innerHTML = rows.length
      ? rows.map((r) => `<tr>
          <td>${fmtDate(r.trx_date)}</td><td>${entityBadge(r.business_entity)}</td><td>${escapeHtml(r.business_name)}</td><td>${escapeHtml(r.category || "")}</td>
          <td>${escapeHtml(r.tax_type || "")}</td><td class="num">₱ ${fmtMoney(r.amount)}</td><td>${escapeHtml(r.mode_of_payment || "")}</td>
          <td>${has2307.has(r.id) ? '<span class="badge good">2307</span>' : ""}</td>
          <td class="row-actions">
            <button class="btn small" data-edit-exp="${r.id}">Edit</button>
            <button class="btn small danger" data-del-exp="${r.id}">Del</button>
          </td>
        </tr>`).join("")
      : `<tr class="empty-row"><td colspan="9">No expenses match these filters</td></tr>`;
    tb.querySelectorAll("[data-edit-exp]").forEach((btn) =>
      btn.addEventListener("click", () => editExpense(rows.find((r) => String(r.id) === btn.dataset.editExp)))
    );
    tb.querySelectorAll("[data-del-exp]").forEach((btn) =>
      btn.addEventListener("click", () => softDeleteRow("expenses", btn.dataset.delExp, loadExpenses))
    );
  }
  function editExpense(r) {
    if (!r) return;
    $("expenses-id").value = r.id;
    $("expenses-date").value = r.trx_date;
    $("expenses-scope").value = r.business_scope || "LIC PRINTING SHOP";
    $("expenses-taxtype").value = r.tax_type || "VAT";
    $("expenses-tin").value = r.tin || "";
    $("expenses-business").value = r.business_name || "";
    $("expenses-amount").value = r.amount;
    $("expenses-category").value = r.category || "";
    $("expenses-mode").value = r.mode_of_payment || "";
    $("expenses-invoice").value = r.invoice_no || "";
    setExpensesEntity(r.business_entity || "");
    $("expenses-atc").value = r.atc || "";
    $("expenses-taxwithheld").value = r.tax_withheld ?? "";
    $("expenses-particulars").value = r.particulars || "";
    $("expenses-remarks").value = r.remarks || "";
    $("expenses-form-title").textContent = "Edit expense";
    $("expenses-cancel-edit").style.display = "inline-block";
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  /* =====================================================================
     EXPENSES: BULK IMPORT FROM EXCEL (receipt-scanning app export)
     ===================================================================== */
  const IMPORT_FIELD_LABELS = {
    "": "(ignore this column)",
    trx_date: "Date",
    business_name: "Business / payee",
    tin: "TIN",
    amount: "Amount",
    category: "Category",
    mode_of_payment: "Mode of payment",
    tax_type: "Tax type",
    invoice_no: "Invoice / OR no.",
    particulars: "Particulars / notes",
  };
  const IMPORT_FIELD_ORDER = ["trx_date", "business_name", "tin", "amount", "category", "mode_of_payment", "tax_type", "invoice_no", "particulars", ""];

  function guessImportField(header, usedTargets) {
    const h = String(header || "").toLowerCase().trim();
    const rules = [
      { key: "trx_date", test: (h) => /\bdate\b/.test(h) && !/month|quarter|qtr/.test(h) },
      { key: "tax_type", test: (h) => /tax type|vat type|vat\/non-vat/.test(h) },
      { key: "tin", test: (h) => /\btin\b/.test(h) },
      { key: "business_name", test: (h) => /vendor|business|merchant|store|payee|supplier|shop/.test(h) },
      { key: "amount", test: (h) => /\bamount\b/.test(h) && !/vat/.test(h) },
      { key: "category", test: (h) => /\bcategory\b/.test(h) },
      { key: "mode_of_payment", test: (h) => /mode of payment|payment mode|payment method/.test(h) },
      { key: "invoice_no", test: (h) => /receipt.*or no|or no\.?$|receipt no|invoice no/.test(h) },
      { key: "particulars", test: (h) => /description|particulars|notes|remarks|details/.test(h) },
    ];
    for (const rule of rules) {
      if (rule.test(h) && !usedTargets.has(rule.key)) return rule.key;
    }
    return "";
  }

  function parseImportDate(v) {
    if (v instanceof Date && !isNaN(v)) return v.toISOString().slice(0, 10);
    if (typeof v === "number") {
      const d = new Date(Math.round((v - 25569) * 86400 * 1000));
      if (!isNaN(d)) return d.toISOString().slice(0, 10);
    }
    const s = String(v || "").trim();
    if (!s) return "";
    if (/^\d{4}-\d{2}-\d{2}/.test(s)) {
      const d = new Date(s);
      if (!isNaN(d)) return d.toISOString().slice(0, 10);
    }
    const m = s.match(/^(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{2,4})$/);
    if (m) {
      let [, a, b, y] = m;
      if (y.length === 2) y = "20" + y;
      const iso = `${y}-${a.padStart(2, "0")}-${b.padStart(2, "0")}`;
      const d2 = new Date(iso);
      if (!isNaN(d2)) return iso;
    }
    const d3 = new Date(s);
    if (!isNaN(d3)) return d3.toISOString().slice(0, 10);
    return "";
  }

  function parseImportAmount(v) {
    if (typeof v === "number") return v;
    const s = String(v || "").replace(/[₱,\s]/g, "");
    if (!s) return NaN;
    const n = Number(s);
    return isNaN(n) ? NaN : n;
  }

  function normalizeTaxType(v) {
    const s = String(v || "").toUpperCase().trim();
    if (!s) return "";
    if (s.includes("NON")) return "NVAT";
    if (s === "VAT") return "VAT";
    if (s.includes("EXEMPT")) return "EXEMPT";
    if (s.includes("NOT") && s.includes("RECEIPT")) return "NOT BIR RECEIPT";
    if (s === "NVAT") return "NVAT";
    return "";
  }

  let importHeaders = [];
  let importRawRows = [];
  let importColMap = {};
  let importPreviewRows = [];

  function initExpensesImport() {
    $("expenses-import-choose").addEventListener("click", () => $("expenses-import-file").click());
    $("expenses-import-file").addEventListener("change", handleImportFile);
    $("expenses-import-buildpreview").addEventListener("click", buildImportPreview);
    $("expenses-import-cancel-map").addEventListener("click", resetImportPanel);
    $("expenses-import-applydefaults").addEventListener("click", () => renderImportPreviewTable(true));
    $("expenses-import-confirm").addEventListener("click", confirmImport);
    $("expenses-import-cancel").addEventListener("click", resetImportPanel);
  }

  function handleImportFile(e) {
    const file = e.target.files[0];
    if (!file) return;
    if (!window.XLSX) {
      toast("The Excel reader didn't load — check your internet connection and reload the page.", true);
      return;
    }
    $("expenses-import-filename").textContent = file.name;
    const reader = new FileReader();
    reader.onload = (ev) => {
      try {
        const wb = XLSX.read(ev.target.result, { type: "array", cellDates: true });
        const sheet = wb.Sheets[wb.SheetNames[0]];
        const rows = XLSX.utils.sheet_to_json(sheet, { header: 1, raw: true, defval: "" });
        if (!rows.length) { toast("That file looks empty.", true); return; }
        importHeaders = rows[0].map((h) => String(h ?? "").trim());
        importRawRows = rows.slice(1).filter((r) => r.some((c) => c !== "" && c !== null && c !== undefined));
        if (!importRawRows.length) { toast("No data rows found below the header row.", true); return; }
        renderImportMapping();
      } catch (err) {
        toast("Could not read that file: " + err.message, true);
      }
    };
    reader.readAsArrayBuffer(file);
  }

  function renderImportMapping() {
    const usedTargets = new Set();
    importColMap = {};
    const html = importHeaders.map((h, i) => {
      const guess = guessImportField(h, usedTargets);
      if (guess) usedTargets.add(guess);
      importColMap[i] = guess;
      const opts = IMPORT_FIELD_ORDER.map(
        (key) => `<option value="${key}" ${key === guess ? "selected" : ""}>${escapeHtml(IMPORT_FIELD_LABELS[key])}</option>`
      ).join("");
      return `<div class="field"><label>${escapeHtml(h || "(column " + (i + 1) + ")")}</label><select data-import-col="${i}">${opts}</select></div>`;
    }).join("");
    $("expenses-import-mapping-rows").innerHTML = html;
    $("expenses-import-mapping-rows").querySelectorAll("[data-import-col]").forEach((sel) => {
      sel.addEventListener("change", () => { importColMap[Number(sel.dataset.importCol)] = sel.value; });
    });
    $("expenses-import-mapping").style.display = "block";
    $("expenses-import-preview").style.display = "none";
  }

  function buildImportPreview() {
    importPreviewRows = importRawRows.map((row) => {
      const rec = { trx_date: "", business_name: "", amount: NaN, category: "", mode_of_payment: "", tin: "", invoice_no: "", particulars: "", tax_type: "" };
      Object.keys(importColMap).forEach((colIdx) => {
        const field = importColMap[colIdx];
        if (!field) return;
        const raw = row[Number(colIdx)];
        if (field === "trx_date") rec.trx_date = parseImportDate(raw);
        else if (field === "amount") rec.amount = parseImportAmount(raw);
        else if (field === "tax_type") rec.tax_type = normalizeTaxType(raw);
        else rec[field] = String(raw ?? "").trim();
      });
      return rec;
    });
    if (!importPreviewRows.length) { toast("No data rows to preview.", true); return; }
    renderImportPreviewTable();
    $("expenses-import-preview").style.display = "block";
  }

  function renderImportPreviewTable(forceDefaultTaxType) {
    const defaultTaxType = $("expenses-import-taxtype").value;
    const taxOpts = ["VAT", "NVAT", "EXEMPT", "NOT BIR RECEIPT"];
    const tb = $("expenses-import-table").querySelector("tbody");
    tb.innerHTML = importPreviewRows.map((r, i) => {
      const tt = forceDefaultTaxType ? defaultTaxType : (r.tax_type || defaultTaxType);
      const amountVal = isNaN(r.amount) ? "" : r.amount;
      return `<tr>
        <td><input type="checkbox" data-imp-include="${i}" checked /></td>
        <td><input type="date" data-imp-date="${i}" value="${r.trx_date || ""}" style="width:130px;" /></td>
        <td><input type="text" data-imp-business="${i}" value="${escapeHtml(r.business_name)}" style="min-width:160px;" /></td>
        <td><input type="text" data-imp-tin="${i}" value="${escapeHtml(r.tin || "")}" style="width:130px;" /></td>
        <td><input type="text" data-imp-invoice="${i}" value="${escapeHtml(r.invoice_no || "")}" style="width:110px;" /></td>
        <td class="num"><input type="number" step="0.01" data-imp-amount="${i}" value="${amountVal}" style="width:90px;text-align:right;" /></td>
        <td><input type="text" data-imp-category="${i}" value="${escapeHtml(r.category)}" style="width:110px;" /></td>
        <td><input type="text" data-imp-mode="${i}" value="${escapeHtml(r.mode_of_payment)}" style="width:90px;" /></td>
        <td><select data-imp-taxtype="${i}">${taxOpts.map((o) => `<option value="${o}" ${o === tt ? "selected" : ""}>${o}</option>`).join("")}</select></td>
        <td><button type="button" class="btn small danger" data-imp-remove="${i}">Remove</button></td>
      </tr>`;
    }).join("");
    tb.querySelectorAll("[data-imp-remove]").forEach((btn) =>
      btn.addEventListener("click", () => {
        importPreviewRows.splice(Number(btn.dataset.impRemove), 1);
        renderImportPreviewTable();
      })
    );
    tb.querySelectorAll("[data-imp-include]").forEach((cb) => cb.addEventListener("change", updateImportSummary));
    updateImportSummary();
  }

  function updateImportSummary() {
    const total = importPreviewRows.reduce((a, r) => a + (isNaN(r.amount) ? 0 : Number(r.amount)), 0);
    const includedCount = $("expenses-import-table").querySelectorAll("[data-imp-include]:checked").length;
    $("expenses-import-summary").textContent =
      (currentExpensesEntity ? `Importing into ${fullEntityLabel(currentExpensesEntity)}.` : "⚠ Pick LIC Printing Shop or LIC Printing Corporation at the top of the expense form first — the import goes into that business.") + ` ${importPreviewRows.length} row(s) parsed, ${includedCount} checked for import — total ₱ ${fmtMoney(total)}. Review the fields below (including TIN and OR no.), uncheck or fix any that look wrong, then import.`;
  }

  function resetImportPanel() {
    importHeaders = []; importRawRows = []; importColMap = {}; importPreviewRows = [];
    $("expenses-import-file").value = "";
    $("expenses-import-filename").textContent = "";
    $("expenses-import-mapping").style.display = "none";
    $("expenses-import-preview").style.display = "none";
  }

  async function confirmImport() {
    if (!requireDb()) return;
    if (!confirmEntityBeforeSave("expenses", currentExpensesEntity, "")) return;
    if (!confirm(`Import these expenses into ${fullEntityLabel(currentExpensesEntity)}?`)) return;
    const scope = $("expenses-import-scope").value;
    const rowsEl = $("expenses-import-table").querySelectorAll("tbody tr");
    const payload = [];
    let skipped = 0;
    rowsEl.forEach((tr, i) => {
      const include = tr.querySelector(`[data-imp-include="${i}"]`).checked;
      if (!include) return;
      const date = tr.querySelector(`[data-imp-date="${i}"]`).value;
      const business = tr.querySelector(`[data-imp-business="${i}"]`).value.trim();
      const amountRaw = tr.querySelector(`[data-imp-amount="${i}"]`).value;
      const amount = amountRaw === "" ? NaN : Number(amountRaw);
      const category = tr.querySelector(`[data-imp-category="${i}"]`).value.trim();
      const mode = tr.querySelector(`[data-imp-mode="${i}"]`).value.trim();
      const taxType = tr.querySelector(`[data-imp-taxtype="${i}"]`).value;
      // These three were being read from the file but never saved: TIN and
      // OR / invoice no. now come from the editable preview fields, and
      // Particulars from the mapped column. business_entity was never set
      // either, so imported rows had no entity and didn't show on the
      // Sole Prop / Corp expenses tabs -- they now take the entity of the
      // tab the import was started from.
      const tin = tr.querySelector(`[data-imp-tin="${i}"]`).value.trim();
      const invoiceNo = tr.querySelector(`[data-imp-invoice="${i}"]`).value.trim();
      const particulars = ((importPreviewRows[i] && importPreviewRows[i].particulars) || "").trim();
      if (!date || !business || isNaN(amount)) { skipped++; return; }
      payload.push({
        trx_date: date,
        business_name: business,
        tin: tin || null,
        invoice_no: invoiceNo || null,
        particulars: particulars || null,
        amount,
        category: category || null,
        mode_of_payment: mode || null,
        business_scope: scope,
        business_entity: currentExpensesEntity,
        tax_type: taxType,
        source: "excel-import",
      });
    });
    if (!payload.length) return toast("Nothing valid to import — every row is missing a date, business name, or amount.", true);
    const chunkSize = 200;
    let imported = 0;
    for (let i = 0; i < payload.length; i += chunkSize) {
      const chunk = payload.slice(i, i + chunkSize);
      const { error } = await sb.from("expenses").insert(chunk);
      if (error) {
        toast(`Imported ${imported} before an error: ${error.message}`, true);
        loadExpenses();
        return;
      }
      imported += chunk.length;
    }
    toast(`Imported ${imported} expense(s) from Excel${skipped ? `, skipped ${skipped} incomplete row(s)` : ""}`);
    resetImportPanel();
    loadExpenses();
  }

  /* =====================================================================
     EXPENSES: FIND & REMOVE DUPLICATES (same date + invoice/OR number)
     ===================================================================== */
  function initExpensesDedupe() {
    $("expenses-dedupe-scan").addEventListener("click", scanForDuplicateExpenses);
    $("expenses-dedupe-confirm").addEventListener("click", confirmDeleteDuplicateExpenses);
    $("expenses-dedupe-cancel").addEventListener("click", () => {
      dedupeCandidates = [];
      $("expenses-dedupe-results").style.display = "none";
      $("expenses-dedupe-summary").textContent = "";
    });
  }

  let dedupeCandidates = [];
  async function scanForDuplicateExpenses() {
    if (!requireDb()) return;
    $("expenses-dedupe-summary").textContent = "Scanning...";
    // Paged (see fetchAllPages) so a history that's grown past 1000
    // expense rows still gets scanned in full instead of silently only
    // the oldest 1000.
    const { data, error } = await fetchAllPages((from, to) =>
      sb.from("expenses")
        .select("id,trx_date,invoice_no,business_name,amount")
        .is("deleted_at", null)
        .order("trx_date", { ascending: true })
        .order("id", { ascending: true })
        .range(from, to)
    );
    if (error) { $("expenses-dedupe-summary").textContent = ""; return toast(error.message, true); }

    const groups = {};
    (data || []).forEach((r) => {
      const inv = String(r.invoice_no || "").trim();
      if (!inv) return; // no invoice/OR number to match on — never treat these as duplicates
      const key = r.trx_date + "||" + inv.toUpperCase();
      groups[key] = groups[key] || [];
      groups[key].push(r);
    });

    dedupeCandidates = [];
    Object.values(groups)
      .filter((g) => g.length > 1)
      .forEach((g, gi) => {
        g.forEach((row, idx) => dedupeCandidates.push({ ...row, groupIndex: gi, isFirst: idx === 0 }));
      });

    renderDedupeResults();
  }

  function renderDedupeResults() {
    const panel = $("expenses-dedupe-results");
    if (!dedupeCandidates.length) {
      $("expenses-dedupe-summary").textContent = "No duplicates found (matched by same date + invoice/OR number).";
      panel.style.display = "none";
      return;
    }
    const groupCount = new Set(dedupeCandidates.map((r) => r.groupIndex)).size;
    const toDeleteCount = dedupeCandidates.filter((r) => !r.isFirst).length;
    $("expenses-dedupe-summary").textContent = `Found ${groupCount} matching group(s) — ${toDeleteCount} row(s) proposed for deletion.`;
    const tb = $("expenses-dedupe-table").querySelector("tbody");
    tb.innerHTML = dedupeCandidates
      .map((r, i) => `<tr style="${r.isFirst ? "" : "background:var(--warn-soft);"}">
          <td><input type="checkbox" data-dedupe-del="${i}" ${r.isFirst ? "" : "checked"} /></td>
          <td>${fmtDate(r.trx_date)}</td><td>${escapeHtml(r.invoice_no || "")}</td>
          <td>${escapeHtml(r.business_name || "")}</td><td class="num">₱ ${fmtMoney(r.amount)}</td>
          <td>${r.isFirst ? '<span class="badge good">KEEP (oldest)</span>' : '<span class="badge warn">DUPLICATE</span>'}</td>
        </tr>`)
      .join("");
    panel.style.display = "block";
  }

  async function confirmDeleteDuplicateExpenses() {
    if (!requireDb()) return;
    const checks = $("expenses-dedupe-table").querySelectorAll("[data-dedupe-del]");
    const idsToDelete = [];
    checks.forEach((cb, i) => { if (cb.checked) idsToDelete.push(dedupeCandidates[i].id); });
    if (!idsToDelete.length) return toast("Nothing checked for deletion", true);
    if (!confirm(`Delete ${idsToDelete.length} duplicate expense(s)? They'll move to Trash (Audit & Integrity), not be erased.`)) return;
    const { data: { user } } = await sb.auth.getUser();
    const { error } = await sb.from("expenses").update({
      deleted_at: new Date().toISOString(), deleted_by: user?.email || null, delete_reason: "duplicate (bulk cleanup)",
    }).in("id", idsToDelete);
    if (error) return toast(error.message, true);
    toast(`Deleted ${idsToDelete.length} duplicate expense(s)`);
    dedupeCandidates = [];
    $("expenses-dedupe-results").style.display = "none";
    $("expenses-dedupe-summary").textContent = "";
    loadExpenses();
  }

  /* =====================================================================
     PETTY CASH VOUCHERS (log of cash advanced to staff)
     ===================================================================== */
  function initPettyCashForm() {
    $("pettycash-date").value = todayISO();
    const gotoCleanup = document.querySelector("[data-goto-staffcleanup]");
    if (gotoCleanup) gotoCleanup.addEventListener("click", () => { showView("staff"); scanStaffCleanup(); });
    $("pettycash-form").addEventListener("submit", async (e) => {
      e.preventDefault();
      if (!requireDb()) return;
      const id = $("pettycash-id").value;
      const payload = {
        business_entity: $("pettycash-entity").value,
        trx_date: $("pettycash-date").value,
        staff_name: $("pettycash-staff").value.trim(),
        amount: Number($("pettycash-amount").value || 0),
        particulars: $("pettycash-particulars").value.trim() || null,
        remarks: $("pettycash-remarks").value.trim() || null,
      };
      let error;
      if (id) ({ error } = await sb.from("petty_cash_vouchers").update(payload).eq("id", id));
      else ({ error } = await sb.from("petty_cash_vouchers").insert(payload));
      if (error) return toast(error.message, true);
      toast(id ? "Voucher updated" : "Voucher saved");
      resetPettyCashForm();
      loadPettyCash();
    });
    $("pettycash-cancel-edit").addEventListener("click", resetPettyCashForm);
    $("pettycash-f-apply").addEventListener("click", loadPettyCash);
    $("pettycash-f-clear").addEventListener("click", () => {
      $("pettycash-f-from").value = "";
      $("pettycash-f-to").value = "";
      $("pettycash-f-staff").value = "";
      $("pettycash-f-entity").value = "";
      loadPettyCash();
    });
    $("pettycash-f-entity").addEventListener("change", loadPettyCash);
    ["pettycash-f-from", "pettycash-f-to"].forEach((id) => $(id).addEventListener("change", loadPettyCash));
    $("pettycash-f-staff").addEventListener("keydown", (e) => {
      if (e.key === "Enter") { e.preventDefault(); loadPettyCash(); }
    });
  }
  function resetPettyCashForm() {
    $("pettycash-form").reset();
    $("pettycash-id").value = "";
    $("pettycash-date").value = todayISO();
    $("pettycash-form-title").textContent = "Log a petty cash voucher";
    $("pettycash-cancel-edit").style.display = "none";
  }
  async function loadPettyCash() {
    if (!requireDb()) return;
    const from = $("pettycash-f-from").value;
    const to = $("pettycash-f-to").value;
    const staff = $("pettycash-f-staff").value.trim();
    const entity = $("pettycash-f-entity").value;
    // Paged (see fetchAllPages) so an unfiltered/all-history view doesn't
    // silently cap at the oldest 1000 vouchers.
    const buildQ = (from_, to_) => {
      let q = sb.from("petty_cash_vouchers").select("*").order("trx_date", { ascending: false });
      if (from) q = q.gte("trx_date", from);
      if (to) q = q.lte("trx_date", to);
      if (staff) q = q.ilike("staff_name", `%${staff}%`);
      if (entity) q = q.eq("business_entity", entity);
      return q.range(from_, to_);
    };
    const { data, error } = await fetchAllPages(buildQ);
    if (error) return toast(error.message, true);
    const rows = data || [];
    const tb = $("pettycash-table").querySelector("tbody");
    tb.innerHTML = rows.length
      ? rows.map((r) => `<tr>
          <td>${escapeHtml(entityLabel(r.business_entity))}</td><td>${fmtDate(r.trx_date)}</td><td>${escapeHtml(r.staff_name)}</td>
          <td class="num">₱ ${fmtMoney(r.amount)}</td><td>${escapeHtml(r.particulars || "")}</td><td>${escapeHtml(r.remarks || "")}</td>
          <td class="row-actions">
            <button class="btn small" data-edit-pc="${r.id}">Edit</button>
            <button class="btn small danger" data-del-pc="${r.id}">Del</button>
          </td>
        </tr>`).join("")
      : `<tr class="empty-row"><td colspan="7">No petty cash vouchers match these filters</td></tr>`;
    tb.querySelectorAll("[data-edit-pc]").forEach((btn) =>
      btn.addEventListener("click", () => editPettyCash(rows.find((r) => String(r.id) === btn.dataset.editPc)))
    );
    tb.querySelectorAll("[data-del-pc]").forEach((btn) =>
      btn.addEventListener("click", () => deleteRow("petty_cash_vouchers", btn.dataset.delPc, loadPettyCash))
    );
  }
  function editPettyCash(r) {
    if (!r) return;
    $("pettycash-id").value = r.id;
    $("pettycash-entity").value = r.business_entity || "SOLE PROPRIETORSHIP";
    $("pettycash-date").value = r.trx_date;
    $("pettycash-staff").value = r.staff_name || "";
    $("pettycash-amount").value = r.amount;
    $("pettycash-particulars").value = r.particulars || "";
    $("pettycash-remarks").value = r.remarks || "";
    $("pettycash-form-title").textContent = "Edit petty cash voucher";
    $("pettycash-cancel-edit").style.display = "inline-block";
    window.scrollTo({ top: 0, behavior: "smooth" });
  }
  /* =====================================================================
     RECEIVABLES
     ===================================================================== */
  // Fetched rows are kept here so Year / Sort / Hide-credits only re-render
  // instead of hitting the database again. Search and Entity are still
  // applied server-side (they narrow what's fetched).
  let lastReceivableRows = [];
  // { key, dir } -- default is the old behavior: oldest first.
  let receivablesSort = { key: "trx_date", dir: "asc" };
  let receivablesWired = false;
  function wireReceivables() {
    if (receivablesWired) return;
    receivablesWired = true;
    $("receivables-f-apply").addEventListener("click", loadReceivables);
    $("receivables-f-entity").addEventListener("change", loadReceivables);
    $("receivables-f-search").addEventListener("keydown", (e) => {
      if (e.key === "Enter") { e.preventDefault(); loadReceivables(); }
    });
    $("receivables-f-year").addEventListener("change", renderReceivables);
    $("receivables-f-hidecredits").addEventListener("change", renderReceivables);
    $("receivables-f-sort").addEventListener("change", () => {
      const [key, dir] = $("receivables-f-sort").value.split(":");
      receivablesSort = { key, dir };
      renderReceivables();
    });
    // Column headers: first click sorts by that column (numbers biggest
    // first, text A-Z, dates oldest first), clicking again reverses it.
    // Age is just the date the other way round, so it's mapped to Date.
    document.querySelectorAll("#receivables-table [data-sort-rcv]").forEach((btn) =>
      btn.addEventListener("click", () => {
        let key = btn.dataset.sortRcv;
        let firstDir = ["total_amount", "amount_received", "effective_balance"].includes(key) ? "desc" : "asc";
        if (key === "age_days") { key = "trx_date"; firstDir = "asc"; }
        receivablesSort = receivablesSort.key === key
          ? { key, dir: receivablesSort.dir === "asc" ? "desc" : "asc" }
          : { key, dir: firstDir };
        renderReceivables();
      })
    );
    $("receivables-f-clear").addEventListener("click", () => {
      $("receivables-f-search").value = "";
      $("receivables-f-entity").value = "";
      $("receivables-f-year").value = "";
      $("receivables-f-hidecredits").checked = false;
      receivablesSort = { key: "trx_date", dir: "asc" };
      loadReceivables();
    });
  }
  async function loadReceivables() {
    if (!requireDb()) return;
    wireReceivables();
    // Paged (see fetchAllPages) -- receivables aging has to account for
    // every open balance across the whole history, not just the oldest
    // 500-1000.
    const search = $("receivables-f-search").value.trim();
    const entity = $("receivables-f-entity").value;
    const buildQ = (from_, to_) => {
      // Was missing .is("deleted_at", null) -- a trashed sale with a
      // leftover nonzero balance could still show up here as an open
      // receivable. Same bug as Daily Sales/Dashboard recent sales/the
      // Commission Reconcile tool.
      let q = sb.from("v_sales_status").select("*").neq("effective_balance", 0).is("deleted_at", null).order("trx_date", { ascending: true }).order("id", { ascending: true });
      if (search) q = q.ilike("tradename", `%${search}%`);
      if (entity) q = q.eq("business_entity", entity);
      return q.range(from_, to_);
    };
    const { data, error } = await fetchAllPages(buildQ);
    if (error) return toast(error.message, true);
    lastReceivableRows = data || [];
    // Year dropdown lists only the years that actually have open balances
    // (newest first), keeping the current pick if it's still there.
    const yearSel = $("receivables-f-year");
    const keep = yearSel.value;
    const years = Array.from(new Set(lastReceivableRows.map((r) => String(r.trx_date || "").slice(0, 4)).filter(Boolean))).sort().reverse();
    yearSel.innerHTML = `<option value="">All years</option>` + years.map((y) => `<option value="${y}">${y}</option>`).join("");
    yearSel.value = years.includes(keep) ? keep : "";
    renderReceivables();
  }
  function sortReceivableRows(rows, { key, dir }) {
    const sign = dir === "desc" ? -1 : 1;
    const numeric = ["total_amount", "amount_received", "effective_balance", "age_days"].includes(key);
    const byDate = (a, b) => String(a.trx_date || "").localeCompare(String(b.trx_date || "")) || Number(a.id || 0) - Number(b.id || 0);
    return rows.slice().sort((a, b) => {
      if (numeric) return sign * (Number(a[key] || 0) - Number(b[key] || 0)) || byDate(a, b);
      if (key === "trx_date") return sign * byDate(a, b);
      // Text (Employee / Tradename): blanks always go to the bottom,
      // whichever direction, then oldest first within the same name.
      const av = String(a[key] || "").trim(), bv = String(b[key] || "").trim();
      if (!av && bv) return 1;
      if (av && !bv) return -1;
      return sign * av.localeCompare(bv, undefined, { sensitivity: "base", numeric: true }) || byDate(a, b);
    });
  }
  function renderReceivables() {
    const year = $("receivables-f-year").value;
    const hideCredits = $("receivables-f-hidecredits").checked;
    let rows = lastReceivableRows;
    if (year) rows = rows.filter((r) => String(r.trx_date || "").startsWith(year));
    if (hideCredits) rows = rows.filter((r) => Number(r.effective_balance || 0) > 0);
    rows = sortReceivableRows(rows, receivablesSort);

    // Keep the Sort dropdown and the header arrows in step with each other.
    const sortVal = `${receivablesSort.key}:${receivablesSort.dir}`;
    const sortSel = $("receivables-f-sort");
    if (Array.from(sortSel.options).some((o) => o.value === sortVal)) sortSel.value = sortVal;
    document.querySelectorAll("#receivables-table [data-sort-rcv]").forEach((btn) => {
      const arrow = btn.querySelector(".sort-arrow");
      if (!arrow) return;
      const k = btn.dataset.sortRcv;
      arrow.textContent = k === receivablesSort.key ? (receivablesSort.dir === "asc" ? " ▲" : " ▼") : "";
    });

    // Cards follow the Year / Hide-credits filters. "Oldest unpaid" is the
    // oldest row that still has money owing (a credit isn't "unpaid"),
    // regardless of how the table is sorted.
    const total = rows.reduce((a, r) => a + Number(r.effective_balance || 0), 0);
    const owing = rows.filter((r) => Number(r.effective_balance || 0) > 0);
    const oldest = sortReceivableRows(owing, { key: "trx_date", dir: "asc" })[0];
    const credits = rows.length - owing.length;
    $("receivables-cards").innerHTML = `
      <div class="stat-card"><div class="label">Total outstanding${year ? " — " + year : ""}</div><div class="value warn">₱ ${fmtMoney(total)}</div></div>
      <div class="stat-card"><div class="label">Open balances</div><div class="value">${rows.length}</div>${credits ? `<div class="foot">incl. ${credits} credit${credits === 1 ? "" : "s"} (negative balance)</div>` : ""}</div>
      <div class="stat-card"><div class="label">Oldest unpaid</div><div class="value" style="font-size:15px;">${oldest ? fmtDate(oldest.trx_date) + " — " + escapeHtml(oldest.tradename) : "—"}</div></div>
    `;
    const tb = $("receivables-table").querySelector("tbody");
    tb.innerHTML = rows.length
      ? rows.map((r) => `<tr>
          <td>${fmtDate(r.trx_date)}</td><td>${escapeHtml(r.tradename)}</td><td>${escapeHtml(r.reference_person || "")}</td>
          <td class="num">₱ ${fmtMoney(r.total_amount)}</td><td class="num">₱ ${fmtMoney(r.amount_received)}</td>
          <td class="num">₱ ${fmtMoney(r.effective_balance)}</td><td>${r.age_days} day${r.age_days === 1 ? "" : "s"}</td>
          <td class="row-actions"><button class="btn small accent" data-pay="${r.id}" data-bal="${r.effective_balance}">Record payment</button></td>
        </tr>`).join("")
      : `<tr class="empty-row"><td colspan="8">${lastReceivableRows.length ? "No open balances match these filters" : "Nothing outstanding — everything's paid up 🎉"}</td></tr>`;
    tb.querySelectorAll("[data-pay]").forEach((btn) =>
      btn.addEventListener("click", async () => {
        const amt = prompt(`Balance is ₱${fmtMoney(btn.dataset.bal)}. How much was just paid?`);
        if (amt === null) return;
        const n = Number(amt);
        if (!(n > 0)) return toast("Enter a valid amount", true);
        const { data: current, error: e1 } = await sb.from("sales").select("amount_received").eq("id", btn.dataset.pay).single();
        if (e1) return toast(e1.message, true);
        const { error } = await sb.from("sales").update({ amount_received: Number(current.amount_received || 0) + n }).eq("id", btn.dataset.pay);
        if (error) return toast(error.message, true);
        toast("Payment recorded");
        loadReceivables();
      })
    );
  }

  /* =====================================================================
     BILL TRACKER
     ===================================================================== */
  function initBillsForm() {
    $("bills-period").value = monthISO();
    $("biller-form").addEventListener("submit", async (e) => {
      e.preventDefault();
      if (!requireDb()) return;
      const { error } = await sb.from("billers").insert({
        name: $("biller-name").value.trim(),
        typical_due_day: $("biller-due-day").value.trim() || null,
      });
      if (error) return toast(error.message, true);
      toast("Biller added");
      $("biller-form").reset();
      loadBills();
    });
    $("bills-period").addEventListener("change", loadBills);
    $("bills-f-apply").addEventListener("click", loadBills);
    $("bills-f-search").addEventListener("keydown", (e) => {
      if (e.key === "Enter") { e.preventDefault(); loadBills(); }
    });
    $("bills-f-clear").addEventListener("click", () => {
      $("bills-f-search").value = "";
      loadBills();
    });
  }
  async function loadBills() {
    if (!requireDb()) return;
    const period = $("bills-period").value || monthISO();
    const search = $("bills-f-search").value.trim();
    let billerQuery = sb.from("billers").select("*").eq("active", true).order("name");
    if (search) billerQuery = billerQuery.ilike("name", `%${search}%`);
    const { data: billers, error } = await billerQuery;
    if (error) return toast(error.message, true);
    const { data: payments } = await sb.from("bill_payments").select("*").eq("period", period);
    const byBiller = {};
    (payments || []).forEach((p) => (byBiller[p.biller_id] = p));

    const tb = $("bills-table").querySelector("tbody");
    tb.innerHTML = (billers || []).length
      ? billers.map((b) => {
          const p = byBiller[b.id];
          const paid = p && Number(p.amount_paid || 0) >= Number(p.total_amount || 0) && Number(p.total_amount || 0) > 0;
          const overdue = !paid && p?.due_date && p.due_date < todayISO();
          const status = paid ? statusBadge("FULLY PAID") : p?.amount_paid > 0 ? statusBadge("PARTIAL") : overdue ? statusBadge("UNPAID") : statusBadge("N/A");
          return `<tr>
            <td>${escapeHtml(b.name)}</td>
            <td><input type="date" class="bp-due" data-biller="${b.id}" value="${p?.due_date || ""}" /></td>
            <td><input type="number" step="0.01" class="bp-total" data-biller="${b.id}" value="${p?.total_amount ?? ""}" style="width:90px;" /></td>
            <td><input type="number" step="0.01" class="bp-paid" data-biller="${b.id}" value="${p?.amount_paid ?? ""}" style="width:90px;" /></td>
            <td><input type="date" class="bp-datepaid" data-biller="${b.id}" value="${p?.date_paid || ""}" /></td>
            <td><input list="payment-modes" class="bp-mode" data-biller="${b.id}" value="${escapeHtml(p?.mode_of_payment || "")}" style="width:100px;" /></td>
            <td>${status}</td>
            <td class="row-actions"><button class="btn small" data-save-bill="${b.id}">Save</button></td>
          </tr>`;
        }).join("")
      : `<tr class="empty-row"><td colspan="8">No billers yet — add one above</td></tr>`;

    tb.querySelectorAll("[data-save-bill]").forEach((btn) =>
      btn.addEventListener("click", async () => {
        const id = btn.dataset.saveBill;
        const row = (r) => tb.querySelector(`.${r}[data-biller="${id}"]`).value;
        const payload = {
          biller_id: Number(id),
          period,
          due_date: row("bp-due") || null,
          total_amount: row("bp-total") === "" ? null : Number(row("bp-total")),
          amount_paid: row("bp-paid") === "" ? null : Number(row("bp-paid")),
          date_paid: row("bp-datepaid") || null,
          mode_of_payment: row("bp-mode") || null,
        };
        const { error } = await sb.from("bill_payments").upsert(payload, { onConflict: "biller_id,period" });
        if (error) return toast(error.message, true);
        toast("Saved");
        loadBills();
      })
    );
  }

  /* =====================================================================
     ISSUED INVOICES (compliance)
     ===================================================================== */
  // The manual "log an issued invoice" form was removed (item 8) -- this
  // register is now fed only by the auto-sync from Daily Sales (a row
  // appears exactly when a BIR receipt no. is entered there), plus the
  // pre-existing historical rows carried over from the Declarations sheet.
  let lastInvoicesRows = [];
  // { key: "invoice_date" | "invoice_no", dir: "asc" | "desc" } -- set by
  // clicking the Date / BIR Receipt No. column headers; null = default order.
  let invoicesSort = null;
  // Default order: newest month first (as before), then within a month by
  // date and then by BIR receipt no. -- both ascending, numeric-aware so
  // "0009" sorts before "0020" and 2871 before 3063. Used for the table and
  // the CSV / SLS exports alike.
  function sortInvoiceRows(rows, sortState) {
    const num = (a, b) => String(a || "").localeCompare(String(b || ""), undefined, { numeric: true });
    const out = rows.slice();
    if (sortState) {
      const sign = sortState.dir === "desc" ? -1 : 1;
      out.sort((a, b) => sign * num(a[sortState.key], b[sortState.key]) || num(a.invoice_date, b.invoice_date) || num(a.invoice_no, b.invoice_no));
    } else {
      out.sort((a, b) => num(b.month_declared, a.month_declared) || num(a.invoice_date, b.invoice_date) || num(a.invoice_no, b.invoice_no));
    }
    return out;
  }
  function initInvoicesForm() {
    document.querySelectorAll("#invoices-table [data-sort-inv]").forEach((btn) =>
      btn.addEventListener("click", () => {
        const key = btn.dataset.sortInv;
        invoicesSort = invoicesSort && invoicesSort.key === key
          ? { key, dir: invoicesSort.dir === "asc" ? "desc" : "asc" }
          : { key, dir: "asc" };
        renderInvoicesRows();
      })
    );
    $("invoices-f-apply").addEventListener("click", loadInvoices);
    $("invoices-f-search").addEventListener("keydown", (e) => {
      if (e.key === "Enter") { e.preventDefault(); loadInvoices(); }
    });
    ["invoices-f-month", "invoices-f-entity"].forEach((id) => $(id).addEventListener("change", loadInvoices));
    $("invoices-f-clear").addEventListener("click", () => {
      $("invoices-f-month").value = "";
      $("invoices-f-search").value = "";
      $("invoices-f-entity").value = "";
      loadInvoices();
    });
    $("invoices-export").addEventListener("click", async () => {
      if (!requireDb()) return;
      const rows = await fetchInvoicesRows();
      downloadCSV("sales_report.csv", rows, [
        { label: "Month", key: "month_declared" }, { label: "Date", key: "invoice_date" },
        { label: "BIR Receipt No.", key: "invoice_no" }, { label: "TIN", key: "tin" }, { label: "Customer", key: "customer_name" },
        { label: "Business Entity", key: "business_entity" },
        { label: "Gross", key: "gross_sales" }, { label: "Net", key: "net_sales" }, { label: "VAT", key: "vat" },
        { label: "Withholding Tax", key: "withholding_tax" }, { label: "With 2307", key: "with_2307" },
      ]);
    });
    $("invoices-export-slsp").addEventListener("click", async () => {
      if (!requireDb()) return;
      const rows = (await fetchInvoicesRows()).filter((r) => !r.cancelled);
      exportSlsRelief(rows);
    });
  }
  // Standard BIR RELIEF/SLSP-style column layout for a Summary List of
  // Sales. This matches the well-known public RELIEF column set; BIR's own
  // Data Entry Module (DEM) may expect a specific .dat layout for direct
  // upload -- that exact fixed-format spec isn't something to guess at, so
  // it's not included here. Ask 5JS's usual DEM version for that layout and
  // this can be added as a companion export once confirmed.
  // Only Sole Prop rows go on a VAT SLS -- Corp is Non-VAT and isn't part
  // of a VAT filing. A row with ₱0 VAT is bucketed as Exempt/Zero-rated
  // (this register doesn't keep the two separate at the invoice level, only
  // on the Daily Sales row itself for entries made after this feature).
  // RELIEF date format: MM/DD/YYYY (blank if the row has no date).
  function reliefDate(v) {
    const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(v || ""));
    return m ? `${m[2]}/${m[3]}/${m[1]}` : "";
  }
  function exportSlsRelief(rows) {
    const data = rows
      .filter((r) => r.business_entity === "SOLE PROPRIETORSHIP")
      .map((r) => {
        const vat = Number(r.vat || 0);
        return {
          "Invoice Date": reliefDate(r.invoice_date),
          "Invoice Number": String(r.invoice_no || "").trim().replace(/\.0+$/, ""),
          "TIN": r.tin || "", "Registered Name": r.customer_name || "", "Address": "",
          "Exempt / Zero-Rated Sales": vat === 0 ? Number(r.gross_sales || 0) : 0,
          "Taxable Net Sales": vat > 0 ? Number(r.net_sales || 0) : 0,
          "Output Tax": vat,
          "Gross Sales": Number(r.gross_sales || 0),
        };
      });
    const ws = XLSX.utils.json_to_sheet(data);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, "SLS");
    XLSX.writeFile(wb, "sales_report_SLS_relief.xlsx");
  }
  async function fetchInvoicesRows() {
    // Paged (see fetchAllPages) -- this feeds the BIR SLS/RELIEF export,
    // which has to include every issued invoice for the period, not just
    // the first 1000.
    const month = $("invoices-f-month").value, search = $("invoices-f-search").value.trim(), entity = $("invoices-f-entity").value;
    const buildQ = (from_, to_) => {
      let q = sb.from("issued_invoices").select("*").order("month_declared", { ascending: false });
      if (month) q = q.eq("month_declared", month + "-01");
      if (search) q = q.ilike("customer_name", `%${search}%`);
      if (entity) q = q.eq("business_entity", entity);
      return q.range(from_, to_);
    };
    const { data, error } = await fetchAllPages(buildQ);
    if (error) { toast(error.message, true); return []; }
    return sortInvoiceRows(data || [], null);
  }
  // Totals strip above the Sales Report table -- covers every row matching
  // the current Month / Search / Entity filters (not just what's scrolled
  // into view). Cancelled invoices are left out of the sums. With the entity
  // filter on "All" it also breaks the totals down per entity, since Sole
  // Prop (VAT) and Corp (non-VAT) shouldn't be read as one number.
  function renderInvoicesTotals(rows) {
    const el = $("invoices-totals");
    if (!el) return;
    const live = rows.filter((r) => !r.cancelled);
    if (!live.length) { el.innerHTML = ""; return; }
    const sum = (arr, k) => arr.reduce((t, r) => t + Number(r[k] || 0), 0);
    const line = (label, arr) =>
      `<div><strong>${label}</strong> (${arr.length} invoice${arr.length === 1 ? "" : "s"}) &nbsp;Gross ₱ ${fmtMoney(sum(arr, "gross_sales"))} &nbsp;·&nbsp; Net ₱ ${fmtMoney(sum(arr, "net_sales"))} &nbsp;·&nbsp; VAT ₱ ${fmtMoney(sum(arr, "vat"))} &nbsp;·&nbsp; WTax ₱ ${fmtMoney(sum(arr, "withholding_tax"))}</div>`;
    const entities = Array.from(new Set(live.map((r) => r.business_entity || ""))).filter((e) => e !== "");
    let html = line("Total", live);
    if (entities.length > 1) {
      html += entities.map((e) => line("&nbsp;&nbsp;" + escapeHtml(entityLabel(e)), live.filter((r) => r.business_entity === e))).join("");
    }
    el.innerHTML = html;
  }
  async function loadInvoices() {
    if (!requireDb()) return;
    lastInvoicesRows = await fetchInvoicesRows();
    renderInvoicesRows();
  }
  function renderInvoicesRows() {
    const rows = sortInvoiceRows(lastInvoicesRows, invoicesSort);
    renderInvoicesTotals(rows);
    document.querySelectorAll("#invoices-table [data-sort-inv]").forEach((btn) => {
      const arrow = btn.querySelector(".sort-arrow");
      if (arrow) arrow.textContent = invoicesSort && invoicesSort.key === btn.dataset.sortInv ? (invoicesSort.dir === "asc" ? " ▲" : " ▼") : "";
    });
    const tb = $("invoices-table").querySelector("tbody");
    tb.innerHTML = rows.length
      ? rows.map((r) => `<tr>
          <td>${fmtMonth((r.month_declared || "").slice(0, 7))}</td><td>${fmtDate(r.invoice_date)}</td>
          <td>${escapeHtml(r.invoice_no || "")}${r.cancelled ? ' <span class="badge bad">CANCELLED</span>' : ""}${r.sale_id ? ' <span class="badge neutral">auto</span>' : ""}</td>
          <td>${escapeHtml(r.customer_name)}</td><td>${escapeHtml(entityLabel(r.business_entity))}</td><td class="num">₱ ${fmtMoney(r.gross_sales)}</td>
          <td class="num">₱ ${fmtMoney(r.net_sales)}</td><td class="num">₱ ${fmtMoney(r.vat)}</td>
          <td class="num">₱ ${fmtMoney(r.withholding_tax)}</td><td>${r.with_2307 ? statusBadge("FULLY PAID") : statusBadge("N/A")}</td>
          <td class="row-actions">
            ${r.sale_id ? '<span class="hint">edit via Daily Sales</span>' : `<button class="btn small danger" data-del-inv="${r.id}">Del</button>`}
          </td>
        </tr>`).join("")
      : `<tr class="empty-row"><td colspan="11">No invoices match these filters</td></tr>`;
    tb.querySelectorAll("[data-del-inv]").forEach((btn) =>
      btn.addEventListener("click", () => deleteRow("issued_invoices", btn.dataset.delInv, loadInvoices))
    );
  }

  /* =====================================================================
     SALES SEARCH — every logged sale (both entities, with or without a BIR
     receipt yet), searchable by Xero invoice no. or BIR receipt no. This
     reads straight from `sales` (via v_sales_status), unlike the Sales
     Report tab which only ever holds rows that already have a BIR receipt.
     ===================================================================== */
  let lastSalesSearchRows = [];
  let lastSalesSearchCreditNotes = {}; // { [sale_id]: { total_credited, cn_count } } -- side-fetch, see loadSalesSearch()
  // { key: "trx_date" | "tradename" | "invoice_no", dir: "asc" | "desc" } --
  // null keeps the server's default order (newest first). Set by clicking
  // a sortable column header; re-renders from lastSalesSearchRows so it
  // doesn't need to hit the database again.
  let salesSearchSort = null;
  function initSalesSearchForm() {
    $("salessearch-f-apply").addEventListener("click", loadSalesSearch);
    ["salessearch-f-name", "salessearch-f-invoice"].forEach((id) => $(id).addEventListener("keydown", (e) => {
      if (e.key === "Enter") { e.preventDefault(); loadSalesSearch(); }
    }));
    ["salessearch-f-from", "salessearch-f-to", "salessearch-f-entity"].forEach((id) => $(id).addEventListener("change", loadSalesSearch));
    $("salessearch-f-clear").addEventListener("click", () => {
      $("salessearch-f-name").value = "";
      $("salessearch-f-invoice").value = "";
      $("salessearch-f-from").value = "";
      $("salessearch-f-to").value = "";
      $("salessearch-f-entity").value = "";
      loadSalesSearch();
    });
    document.querySelectorAll("#salessearch-table [data-sort-ss]").forEach((btn) =>
      btn.addEventListener("click", () => {
        const key = btn.dataset.sortSs;
        salesSearchSort = salesSearchSort && salesSearchSort.key === key
          ? { key, dir: salesSearchSort.dir === "asc" ? "desc" : "asc" }
          : { key, dir: "asc" };
        renderSalesSearchRows();
      })
    );
  }
  async function loadSalesSearch() {
    if (!requireDb()) return;
    const name = $("salessearch-f-name").value.trim();
    const term = $("salessearch-f-invoice").value.trim();
    const from = $("salessearch-f-from").value;
    const to = $("salessearch-f-to").value;
    const entity = $("salessearch-f-entity").value;
    const tb = $("salessearch-table").querySelector("tbody");
    if (!name && !term && !from && !to && !entity) {
      tb.innerHTML = `<tr class="empty-row"><td colspan="12">Enter a name, an invoice number (Xero or BIR), or a date range to search</td></tr>`;
      lastSalesSearchRows = [];
      return;
    }
    // Paged (see fetchAllPages) -- a broad search (a common tradename, or
    // a wide date range) can easily match more than 500-1000 rows now
    // that several years of history are loaded, and this page exists
    // specifically so a record can always be found and fixed here, so it
    // must not silently cap out early.
    // v_sales_status carries every row from `sales`, deleted or not, and
    // this query never filtered deleted_at -- so a row already moved to
    // Trash (soft-deleted) still showed up here as if it were live, with
    // nothing marking it as gone. That's how a Xero invoice could show 2
    // rows here while "Find & merge split invoice payments" -- which
    // correctly excludes deleted rows, same as everywhere else in the
    // app -- only counted 1: one of the 2 rows shown here was already in
    // Trash. Filtering it out here now matches every other view (Daily
    // Sales, Receivables, Cash Disbursement, ...) and this specific case
    // is worth checking in Audit & Integrity -> Trash.
    const buildQ = (from_, to_) => {
      let q = sb.from("v_sales_status").select("*").is("deleted_at", null).order("trx_date", { ascending: false });
      if (name) q = q.or(`tradename.ilike.%${name}%,reference_person.ilike.%${name}%`);
      if (term) q = q.or(`invoice_no.ilike.%${term}%,bir_receipt_no.ilike.%${term}%`);
      if (from) q = q.gte("trx_date", from);
      if (to) q = q.lte("trx_date", to);
      if (entity) q = q.eq("business_entity", entity);
      return q.range(from_, to_);
    };
    const { data, error } = await fetchAllPages(buildQ);
    if (error) return toast(error.message, true);
    lastSalesSearchRows = data || [];
    // Credit notes are a separate table (see credit_notes / v_sale_credit_notes
    // -- RMC No. 98-2026 compliance) so a sale that's had one issued against
    // it still shows its ORIGINAL total_amount/balance here, unaltered; this
    // side-fetch is only to surface a "Credit Notes" badge, it doesn't feed
    // into any of the numbers above.
    const saleIds = lastSalesSearchRows.map((r) => r.id);
    lastSalesSearchCreditNotes = {};
    if (saleIds.length) {
      const { data: cnData, error: cnErr } = await sb.from("v_sale_credit_notes").select("*").in("sale_id", saleIds);
      if (!cnErr) (cnData || []).forEach((c) => { lastSalesSearchCreditNotes[c.sale_id] = c; });
    }
    renderSalesSearchRows();
  }
  function renderSalesSearchRows() {
    let rows = lastSalesSearchRows.slice();
    if (salesSearchSort) {
      const { key, dir } = salesSearchSort;
      const get = (r) => (key === "invoice_no" ? r.invoice_no : key === "tradename" ? r.tradename : r.trx_date) || "";
      rows.sort((a, b) => {
        const cmp = String(get(a)).localeCompare(String(get(b)), undefined, { numeric: true });
        return dir === "asc" ? cmp : -cmp;
      });
    }
    document.querySelectorAll("#salessearch-table [data-sort-ss]").forEach((th) => {
      const key = th.dataset.sortSs;
      const arrow = th.querySelector(".sort-arrow");
      if (!arrow) return;
      arrow.textContent = salesSearchSort && salesSearchSort.key === key ? (salesSearchSort.dir === "asc" ? " ▲" : " ▼") : "";
    });
    const tb = $("salessearch-table").querySelector("tbody");
    tb.innerHTML = rows.length
      ? rows.map((r) => {
          const cn = lastSalesSearchCreditNotes[r.id];
          return `<tr>
          <td>${fmtDate(r.trx_date)}</td><td>${escapeHtml(r.tradename)}</td><td>${escapeHtml(r.reference_person || "")}</td>
          <td>${escapeHtml(entityLabel(r.business_entity))}</td>
          <td class="num">₱ ${fmtMoney(r.total_amount)}</td><td class="num">₱ ${fmtMoney(r.amount_received)}</td>
          <td class="num">₱ ${fmtMoney(r.running_balance)}</td><td>${statusBadge(r.running_status)}</td>
          <td>${escapeHtml(r.invoice_no || "")}${r.linked_payment_label ? `<br><span class="hint">${escapeHtml(r.linked_payment_label)}</span>` : ""}</td><td>${escapeHtml(r.bir_receipt_no || "")}</td>
          <td class="row-actions">
            <button type="button" class="btn small" data-ss-edit="${r.id}">Edit</button>
            <button type="button" class="btn small ghost" data-ss-cn="${r.id}" title="Record a decrease against this invoice (return, allowance, discount, overbilling correction) without altering the original sale -- per RMC No. 98-2026">Credit Note</button>
          </td>
          <td>${cn ? `<span class="badge warn" title="${cn.cn_count} credit note(s) on file">- ₱ ${fmtMoney(cn.total_credited)}</span>` : ""}</td>
        </tr>`;
        }).join("")
      : `<tr class="empty-row"><td colspan="12">No sales match this search</td></tr>`;
    tb.querySelectorAll("[data-ss-edit]").forEach((btn) =>
      btn.addEventListener("click", () => openSalesSearchEdit(rows.find((r) => String(r.id) === btn.dataset.ssEdit)))
    );
    tb.querySelectorAll("[data-ss-cn]").forEach((btn) =>
      btn.addEventListener("click", () => openCreditNoteModal(rows.find((r) => String(r.id) === btn.dataset.ssCn)))
    );
  }

  /* =====================================================================
     SALES SEARCH: EDIT SALE MODAL -- lets an admin fix a wrong entry (typo,
     wrong amount, wrong invoice no., etc.) straight from Sales Search
     instead of having to go find it on Daily Sales -- Sole Prop or Corp.
     Mirrors the Daily Sales form's own save logic (same computed VAT/ATC
     helpers, same 2307 and Sales Report sync) but reads from its own set
     of "ssedit-" fields so it doesn't disturb whatever's mid-entry on the
     Daily Sales form, and works for either entity from the one modal.
     ===================================================================== */
  function initSalesSearchEditModal() {
    $("ssedit-entity").addEventListener("change", () => {
      $("ssedit-entity-warning").style.display = $("ssedit-entity").value !== ssEditOriginalEntity ? "" : "none";
      updateSSEditVatPreview();
      updateSSEditTaxWithheldFromPct();
    });
    $("ssedit-total").addEventListener("input", () => { updateSSEditTaxWithheldFromPct(); updateSSEditVatPreview(); });
    $("ssedit-taxwithheld-pct").addEventListener("change", updateSSEditTaxWithheldFromPct);
    $("ssedit-taxwithheld").addEventListener("input", updateSSEdit2307FieldVisibility);
    $("ssedit-2307status").addEventListener("change", updateSSEdit2307FieldVisibility);
    $("ssedit-zerorated").addEventListener("change", () => {
      if ($("ssedit-zerorated").checked) $("ssedit-vatexempt").checked = false;
      updateSSEditVatPreview();
      updateSSEditTaxWithheldFromPct();
    });
    $("ssedit-vatexempt").addEventListener("change", () => {
      if ($("ssedit-vatexempt").checked) $("ssedit-zerorated").checked = false;
      updateSSEditVatPreview();
      updateSSEditTaxWithheldFromPct();
    });
    $("ssedit-close").addEventListener("click", closeSalesSearchEdit);
    $("ssedit-cancel").addEventListener("click", closeSalesSearchEdit);
    $("ssedit-overlay").addEventListener("click", (e) => {
      if (e.target === $("ssedit-overlay")) closeSalesSearchEdit();
    });
    $("ssedit-form").addEventListener("submit", async (e) => {
      e.preventDefault();
      if (!requireDb()) return;
      const id = $("ssedit-id").value;
      if (!id) return;
      const entity = $("ssedit-entity").value;
      const grossAmount = Number($("ssedit-total").value || 0);
      const zeroRated = $("ssedit-zerorated").checked;
      const vatExempt = $("ssedit-vatexempt").checked;
      const { vat } = computeNetVat(grossAmount, entity, zeroRated || vatExempt);
      const pct = $("ssedit-taxwithheld-pct").value;
      const clientIssuedSel = $("ssedit-2307status").value; // "", "yes", "no"
      const certFile = $("ssedit-2307upload").files[0] || null;
      const payload = {
        trx_date: $("ssedit-date").value,
        tradename: $("ssedit-tradename").value.trim(),
        quote_no: $("ssedit-quote").value.trim() || null,
        reference_person: $("ssedit-staff").value.trim() || null,
        total_amount: grossAmount,
        amount_received: Number($("ssedit-received").value || 0),
        mode_of_payment: $("ssedit-mode").value.trim() || null,
        invoice_no: $("ssedit-invoice").value.trim() || null,
        business_entity: entity || null,
        tin: $("ssedit-tin").value.trim() || null,
        atc: $("ssedit-atc").value.trim() || null,
        tax_withheld: $("ssedit-taxwithheld").value ? Number($("ssedit-taxwithheld").value) : null,
        tax_withheld_rate: pct ? Number(pct) : null,
        bir_receipt_no: $("ssedit-bir").value.trim() || null,
        is_walkin: $("ssedit-walkin").checked,
        zero_rated: zeroRated,
        vat_exempt: vatExempt,
        vat_amount: entity === "SOLE PROPRIETORSHIP" ? vat : 0,
        discount_amount: $("ssedit-discount").value ? Number($("ssedit-discount").value) : 0,
        discount_details: $("ssedit-discount-details").value.trim() || null,
        description: $("ssedit-description").value.trim() || null,
        remarks: $("ssedit-remarks").value.trim() || null,
      };
      const { error } = await sb.from("sales").update(payload).eq("id", id);
      if (error) return toast(error.message, true);
      let msg = "Sale updated";
      let certPath = null;
      if (certFile) certPath = await uploadClientCertificate(certFile, id);
      await syncSaleWithholding(id, payload, {
        clientIssued: clientIssuedSel === "yes" ? true : clientIssuedSel === "no" ? false : null,
        certificateFilePath: certPath,
      });
      if (Number(payload.tax_withheld || 0) > 0) msg += " — 2307 (Received) synced";
      await syncSalesReport(id, payload);
      if ((payload.bir_receipt_no || "").trim()) msg += " — Sales Report synced";
      toast(msg);
      closeSalesSearchEdit();
      loadSalesSearch();
    });
  }
  let ssEditOriginalEntity = "";
  async function openSalesSearchEdit(r) {
    if (!r) return;
    ssEditOriginalEntity = r.business_entity || "";
    $("ssedit-id").value = r.id;
    $("ssedit-date").value = r.trx_date;
    $("ssedit-tradename").value = r.tradename || "";
    $("ssedit-quote").value = r.quote_no || "";
    $("ssedit-staff").value = r.reference_person || "";
    $("ssedit-entity").value = r.business_entity || "SOLE PROPRIETORSHIP";
    $("ssedit-entity-warning").style.display = "none";
    $("ssedit-total").value = r.total_amount;
    $("ssedit-received").value = r.amount_received;
    $("ssedit-mode").value = r.mode_of_payment || "";
    $("ssedit-invoice").value = r.invoice_no || "";
    $("ssedit-tin").value = r.tin || "";
    $("ssedit-atc").value = r.atc || "";
    $("ssedit-taxwithheld").value = r.tax_withheld ?? "";
    $("ssedit-taxwithheld-pct").value = r.tax_withheld_rate != null ? String(r.tax_withheld_rate) : "";
    $("ssedit-bir").value = r.bir_receipt_no || "";
    $("ssedit-walkin").checked = !!r.is_walkin;
    $("ssedit-zerorated").checked = !!r.zero_rated;
    $("ssedit-vatexempt").checked = !!r.vat_exempt;
    $("ssedit-discount").value = r.discount_amount || "";
    $("ssedit-discount-details").value = r.discount_details || "";
    $("ssedit-description").value = r.description || "";
    $("ssedit-remarks").value = r.remarks || "";
    $("ssedit-2307status").value = "";
    $("ssedit-2307upload").value = "";
    $("ssedit-msg").textContent = "";
    updateSSEditVatPreview();
    updateSSEdit2307FieldVisibility();
    $("ssedit-overlay").style.display = "flex";
    // Prefill "has the client issued the 2307" from the linked record, if
    // any, so re-saving an edit doesn't silently wipe out a status someone
    // already answered (same reasoning as the Daily Sales form's editSale()).
    if (Number(r.tax_withheld || 0) > 0 && requireDb()) {
      const { data: wh } = await sb.from("withholding_2307").select("client_issued").eq("sale_id", r.id).maybeSingle();
      if (wh && wh.client_issued === true) $("ssedit-2307status").value = "yes";
      else if (wh && wh.client_issued === false) $("ssedit-2307status").value = "no";
      updateSSEdit2307FieldVisibility();
    }
  }
  function closeSalesSearchEdit() {
    $("ssedit-overlay").style.display = "none";
    $("ssedit-form").reset();
  }
  function updateSSEditVatPreview() {
    const entity = $("ssedit-entity").value;
    if (entity !== "SOLE PROPRIETORSHIP") { $("ssedit-vat-preview").value = "N/A (Non-VAT)"; return; }
    const gross = Number($("ssedit-total").value || 0);
    const exempt = $("ssedit-zerorated").checked || $("ssedit-vatexempt").checked;
    const { vat } = computeNetVat(gross, entity, exempt);
    $("ssedit-vat-preview").value = "₱ " + fmtMoney(vat) + (exempt ? ($("ssedit-zerorated").checked ? " (zero-rated)" : " (exempt)") : "");
  }
  function updateSSEditTaxWithheldFromPct() {
    const pct = $("ssedit-taxwithheld-pct").value;
    const hint = $("ssedit-taxwithheld-basis-hint");
    if (!pct) { if (hint) hint.textContent = ""; return; }
    const entity = $("ssedit-entity").value;
    const gross = Number($("ssedit-total").value || 0);
    const exempt = $("ssedit-zerorated").checked || $("ssedit-vatexempt").checked;
    const { net } = computeNetVat(gross, entity, exempt);
    $("ssedit-taxwithheld").value = net > 0 ? (net * Number(pct)).toFixed(2) : "";
    $("ssedit-atc").value = atcForRateEntity(pct, entity) || $("ssedit-atc").value;
    if (hint) {
      hint.textContent = entity === "SOLE PROPRIETORSHIP" && !exempt
        ? `computed on net-of-VAT ₱${fmtMoney(net)}`
        : "computed on gross (no VAT to net out)";
    }
    updateSSEdit2307FieldVisibility();
  }
  function updateSSEdit2307FieldVisibility() {
    const show = Number($("ssedit-taxwithheld").value || 0) > 0;
    $("ssedit-2307status-field").style.display = show ? "" : "none";
    $("ssedit-2307upload-field").style.display = show && $("ssedit-2307status").value === "yes" ? "" : "none";
  }

  /* =====================================================================
     CREDIT NOTES (BIR RMC No. 98-2026) — a Credit Note records a DECREASE
     against an already-recorded sale (return, allowance, discount,
     overbilling correction) as its own linked row in `credit_notes`,
     instead of editing the sale's Total Amount/Amount received directly.
     Deliberately does NOT touch the sale itself or its generated `balance`
     column -- see 35_credit_notes.sql for why. Opened from the "Credit
     Note" button in Sales Search.
     ===================================================================== */
  function initCreditNoteModal() {
    $("cn-close").addEventListener("click", closeCreditNoteModal);
    $("cn-cancel").addEventListener("click", closeCreditNoteModal);
    $("cn-overlay").addEventListener("click", (e) => {
      if (e.target === $("cn-overlay")) closeCreditNoteModal();
    });
    $("cn-form").addEventListener("submit", async (e) => {
      e.preventDefault();
      if (!requireDb()) return;
      const saleId = $("cn-sale-id").value;
      const amount = Number($("cn-amount").value || 0);
      if (!(amount > 0)) return toast("Enter a Credit Note amount greater than zero", true);
      const { data: { user } } = await sb.auth.getUser();
      // Same net/VAT math as issued_invoices (computeNetVat, used by
      // syncSalesReport()) applied to the Credit Note amount itself, using
      // the linked sale's entity + exempt/zero-rated status -- this is what
      // 36_credit_notes_vat_netting.sql's v_monthly_summary override reads
      // to reduce VAT/net sales, so it has to be computed and saved here
      // (once, at save time) rather than left for the view to guess at.
      const { net, vat } = computeNetVat(amount, creditNoteSaleEntity, creditNoteSaleExempt);
      const { error } = await sb.from("credit_notes").insert({
        sale_id: saleId,
        business_entity: creditNoteSaleEntity,
        cn_date: $("cn-date").value,
        cn_number: $("cn-number").value.trim() || null,
        amount,
        net_amount: net,
        vat_amount: vat,
        reason: $("cn-reason").value.trim(),
        created_by: user?.email || null,
      });
      if (error) return toast(error.message, true);
      toast("Credit Note saved");
      closeCreditNoteModal();
      loadSalesSearch();
    });
  }
  let creditNoteSaleEntity = ""; // stashed from the sale row the modal was opened for -- credit_notes.business_entity is denormalized the same way staff_commissions.business_entity is
  let creditNoteSaleExempt = false; // r.zero_rated || r.vat_exempt from that same sale -- feeds computeNetVat() the same way it would for the original sale
  function openCreditNoteModal(r) {
    if (!r) return;
    creditNoteSaleEntity = r.business_entity || "";
    creditNoteSaleExempt = !!(r.zero_rated || r.vat_exempt);
    $("cn-sale-id").value = r.id;
    $("cn-sale-recap").textContent = `${r.invoice_no ? r.invoice_no + " — " : ""}${r.tradename || ""} — Total ₱ ${fmtMoney(r.total_amount)}, dated ${fmtDate(r.trx_date)}`;
    $("cn-date").value = todayISO();
    $("cn-number").value = "";
    $("cn-amount").value = "";
    $("cn-reason").value = "";
    $("cn-msg").textContent = "";
    $("cn-overlay").style.display = "flex";
  }
  function closeCreditNoteModal() {
    $("cn-overlay").style.display = "none";
    $("cn-form").reset();
  }

  /* =====================================================================
     CASH DISBURSEMENT — every logged expense, both entities, valid BIR
     receipt or not. The Expenses Report under Tax & compliance is
     restricted to VAT/Non-VAT (BIR-receipted) expenses only; this is the
     unrestricted view for internal reconciliation (the Admin group's
     counterpart to Sales Search, which is the same idea for sales).
     ===================================================================== */
  let lastCashDisbRows = [];
  // { key: "trx_date" | "business_name" | "invoice_no", dir: "asc" | "desc" }
  // -- null keeps the server's default order (newest first). Set by
  // clicking a sortable column header; re-renders from lastCashDisbRows so
  // it doesn't need to hit the database again.
  let cashDisbSort = null;
  function initCashDisbursementForm() {
    $("cashdisb-f-apply").addEventListener("click", loadCashDisbursement);
    ["cashdisb-f-search", "cashdisb-f-invoice"].forEach((id) => $(id).addEventListener("keydown", (e) => {
      if (e.key === "Enter") { e.preventDefault(); loadCashDisbursement(); }
    }));
    ["cashdisb-f-from", "cashdisb-f-to", "cashdisb-f-entity", "cashdisb-f-taxtype"].forEach((id) => $(id).addEventListener("change", loadCashDisbursement));
    $("cashdisb-f-clear").addEventListener("click", () => {
      $("cashdisb-f-search").value = "";
      $("cashdisb-f-invoice").value = "";
      $("cashdisb-f-from").value = "";
      $("cashdisb-f-to").value = "";
      $("cashdisb-f-entity").value = "";
      $("cashdisb-f-taxtype").value = "";
      loadCashDisbursement();
    });
    document.querySelectorAll("#cashdisb-table [data-sort-cd]").forEach((btn) =>
      btn.addEventListener("click", () => {
        const key = btn.dataset.sortCd;
        cashDisbSort = cashDisbSort && cashDisbSort.key === key
          ? { key, dir: cashDisbSort.dir === "asc" ? "desc" : "asc" }
          : { key, dir: "asc" };
        renderCashDisbRows();
      })
    );
  }
  async function loadCashDisbursement() {
    if (!requireDb()) return;
    const search = $("cashdisb-f-search").value.trim();
    const invoice = $("cashdisb-f-invoice").value.trim();
    const from = $("cashdisb-f-from").value;
    const to = $("cashdisb-f-to").value;
    const entity = $("cashdisb-f-entity").value;
    const taxType = $("cashdisb-f-taxtype").value;
    const tb = $("cashdisb-table").querySelector("tbody");
    if (!search && !invoice && !from && !to && !entity && !taxType) {
      tb.innerHTML = `<tr class="empty-row"><td colspan="8">Enter a name, an invoice/OR no., or a date range to search</td></tr>`;
      lastCashDisbRows = [];
      return;
    }
    // Paged (see fetchAllPages) so a broad, unfiltered-by-date search
    // across the growing multi-year history doesn't silently stop at the
    // oldest 1000 matches.
    const buildQ = (from_, to_) => {
      let q = sb.from("expenses").select("*").is("deleted_at", null).order("trx_date", { ascending: false });
      if (search) q = q.ilike("business_name", `%${search}%`);
      if (invoice) q = q.ilike("invoice_no", `%${invoice}%`);
      if (from) q = q.gte("trx_date", from);
      if (to) q = q.lte("trx_date", to);
      if (entity) q = q.eq("business_entity", entity);
      if (taxType) q = q.eq("tax_type", taxType);
      return q.range(from_, to_);
    };
    const { data, error } = await fetchAllPages(buildQ);
    if (error) return toast(error.message, true);
    lastCashDisbRows = data || [];
    renderCashDisbRows();
  }
  function renderCashDisbRows() {
    let rows = lastCashDisbRows.slice();
    if (cashDisbSort) {
      const { key, dir } = cashDisbSort;
      const get = (r) => (key === "invoice_no" ? r.invoice_no : key === "business_name" ? r.business_name : r.trx_date) || "";
      rows.sort((a, b) => {
        const cmp = String(get(a)).localeCompare(String(get(b)), undefined, { numeric: true });
        return dir === "asc" ? cmp : -cmp;
      });
    }
    document.querySelectorAll("#cashdisb-table [data-sort-cd]").forEach((th) => {
      const key = th.dataset.sortCd;
      const arrow = th.querySelector(".sort-arrow");
      if (!arrow) return;
      arrow.textContent = cashDisbSort && cashDisbSort.key === key ? (cashDisbSort.dir === "asc" ? " ▲" : " ▼") : "";
    });
    const tb = $("cashdisb-table").querySelector("tbody");
    tb.innerHTML = rows.length
      ? rows.map((r) => `<tr>
          <td>${fmtDate(r.trx_date)}</td><td>${escapeHtml(r.business_name)}</td><td>${escapeHtml(r.category || "")}</td>
          <td>${escapeHtml(r.tax_type || "")}</td><td>${escapeHtml(entityLabel(r.business_entity))}</td>
          <td class="num">₱ ${fmtMoney(r.amount)}</td><td>${escapeHtml(r.mode_of_payment || "")}</td><td>${escapeHtml(r.invoice_no || "")}</td>
        </tr>`).join("")
      : `<tr class="empty-row"><td colspan="8">No expenses match these filters</td></tr>`;
  }

  /* =====================================================================
     EXPENSES REPORT (Tax & Compliance) — all logged expenses, both entities
     ===================================================================== */
  let lastExpReportRows = [];
  function initExpensesReportForm() {
    const y = new Date().getFullYear(), m = String(new Date().getMonth() + 1).padStart(2, "0");
    $("expreport-from").value = `${y}-${m}-01`;
    $("expreport-to").value = todayISO();
    $("expreport-apply").addEventListener("click", loadExpensesReport);
    $("expreport-entity").addEventListener("change", loadExpensesReport);
    $("expreport-category").addEventListener("change", loadExpensesReport);
    ["expreport-from", "expreport-to"].forEach((id) => $(id).addEventListener("change", loadExpensesReport));
    $("expreport-search").addEventListener("keydown", (e) => {
      if (e.key === "Enter") { e.preventDefault(); loadExpensesReport(); }
    });
    $("expreport-mtd").addEventListener("click", () => {
      const yy = new Date().getFullYear(), mm = String(new Date().getMonth() + 1).padStart(2, "0");
      $("expreport-from").value = `${yy}-${mm}-01`;
      $("expreport-to").value = todayISO();
      loadExpensesReport();
    });
    $("expreport-export").addEventListener("click", () => {
      if (!lastExpReportRows.length) return toast("Nothing to export yet — run the report first", true);
      downloadCSV("expenses_report.csv", lastExpReportRows, [
        { label: "Date", key: "trx_date" }, { label: "OR / Invoice No", key: "invoice_no" }, { label: "TIN", key: "tin" }, { label: "Business", key: "business_name" },
        { label: "Category", key: "category" }, { label: "Tax Type", key: "tax_type" },
        { label: "Business Entity", key: "business_entity" }, { label: "Amount", key: "amount" },
        { label: "Mode", key: "mode_of_payment" }, { label: "ATC", key: "atc" }, { label: "Tax Withheld", key: "tax_withheld" },
      ]);
    });
    $("expreport-export-slp").addEventListener("click", () => {
      if (!lastExpReportRows.length) return toast("Nothing to export yet — run the report first", true);
      exportSlpRelief(lastExpReportRows);
    });
  }
  // Standard BIR RELIEF-style Summary List of Purchases columns. Same DAT-
  // format caveat as the Sales export above -- this is the Excel/.xlsx
  // layout, not BIR's DEM upload format.
  function exportSlpRelief(rows) {
    const data = rows
      .filter((r) => r.tax_type === "VAT" && (r.tin || "").trim())
      .map((r) => ({
        "Date": reliefDate(r.trx_date),
        "OR / Invoice Number": String(r.invoice_no || "").trim(),
        "TIN": r.tin, "Registered Name": r.business_name || "", "Address": "",
        "Amount of Purchases": Number(r.amount || 0),
        "Input Tax": Number(r.amount || 0) - Number(r.amount || 0) / 1.12,
        "Creditable Withholding Tax": Number(r.tax_withheld || 0),
      }));
    const ws = XLSX.utils.json_to_sheet(data);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, "SLP");
    XLSX.writeFile(wb, "expenses_report_SLP_relief.xlsx");
  }
  // Category filter (item 9): "VAT, with TIN" / "With withholding tax" /
  // "Non-VAT". Tax & compliance only ever shows expenses tagged VAT or
  // Non-VAT (a real BIR receipt) -- both "EXEMPT" and "NOT BIR RECEIPT" are
  // excluded at the query level below, not filtered here. (The unrestricted
  // view -- every expense, any tax type, valid receipt or not -- is Cash
  // Disbursement, under Admin.)
  function matchesExpReportCategory(r, cat) {
    if (!cat) return true;
    if (cat === "vat_tin") return r.tax_type === "VAT" && !!(r.tin || "").trim();
    if (cat === "withholding") return Number(r.tax_withheld || 0) > 0;
    if (cat === "nonvat") return r.tax_type === "NVAT";
    return true;
  }
  async function loadExpensesReport() {
    if (!requireDb()) return;
    if (!$("expreport-from").value) $("expreport-from").value = todayISO();
    if (!$("expreport-to").value) $("expreport-to").value = todayISO();
    const from = $("expreport-from").value;
    const to = $("expreport-to").value;
    const entity = $("expreport-entity").value;
    const search = $("expreport-search").value.trim();
    const category = $("expreport-category").value;

    // Paged (see fetchAllPages) -- this is a BIR-facing compliance report,
    // so a wide date range that happens to cross 1000 expense rows must
    // not silently under-report; a single .limit(2000) would still have
    // been capped at 1000 by Supabase's server-side row limit.
    const buildQ = (from_, to_) => {
      let q = sb.from("expenses").select("*").gte("trx_date", from).lte("trx_date", to).is("deleted_at", null).order("trx_date", { ascending: false });
      if (entity) q = q.eq("business_entity", entity);
      if (search) q = q.ilike("business_name", `%${search}%`);
      return q.range(from_, to_);
    };
    const { data, error } = await fetchAllPages(buildQ);
    if (error) return toast(error.message, true);
    // Tax & compliance is BIR-facing -- only VAT / Non-VAT expenses (i.e.
    // ones with an actual BIR receipt) belong here; EXEMPT, "NOT BIR
    // RECEIPT", and anything with no tax type recorded at all are all
    // excluded first, regardless of which category filter is picked above.
    const rows = (data || []).filter((r) => r.tax_type === "VAT" || r.tax_type === "NVAT").filter((r) => matchesExpReportCategory(r, category));
    lastExpReportRows = rows;

    const total = rows.reduce((a, r) => a + Number(r.amount || 0), 0);
    const vatTotal = rows.filter((r) => r.tax_type === "VAT").reduce((a, r) => a + Number(r.amount || 0), 0);
    const nonVatTotal = total - vatTotal;

    function card(label, value, cls) {
      return `<div class="stat-card"><div class="label">${label}</div><div class="value ${cls}">₱ ${value}</div></div>`;
    }
    $("expreport-cards").innerHTML = [
      card("Total expenses", fmtMoney(total), "bad"),
      card("VAT-tagged", fmtMoney(vatTotal), "warn"),
      card("Non-VAT / other", fmtMoney(nonVatTotal), "neutral"),
    ].join("");

    const cats = {};
    rows.forEach((r) => {
      const c = r.category || "(uncategorized)";
      if (!cats[c]) cats[c] = { count: 0, total: 0 };
      cats[c].count += 1;
      cats[c].total += Number(r.amount || 0);
    });
    const catNames = Object.keys(cats).sort((a, b) => cats[b].total - cats[a].total);
    const catBody = $("expreport-category-table").querySelector("tbody");
    catBody.innerHTML = catNames.length
      ? catNames.map((c) => `<tr><td>${escapeHtml(c)}</td><td class="num">${cats[c].count}</td><td class="num">₱ ${fmtMoney(cats[c].total)}</td></tr>`).join("")
      : `<tr class="empty-row"><td colspan="3">No expenses in this period</td></tr>`;

    const tb = $("expreport-table").querySelector("tbody");
    tb.innerHTML = rows.length
      ? rows.map((r) => `<tr>
          <td>${fmtDate(r.trx_date)}</td><td>${escapeHtml(r.business_name)}</td><td>${escapeHtml(r.category || "")}</td>
          <td>${escapeHtml(r.tax_type || "")}</td><td>${escapeHtml(entityLabel(r.business_entity))}</td>
          <td class="num">₱ ${fmtMoney(r.amount)}</td><td>${escapeHtml(r.mode_of_payment || "")}</td>
          <td>${escapeHtml(r.atc || "")}</td><td class="num">${r.tax_withheld ? "₱ " + fmtMoney(r.tax_withheld) : ""}</td>
        </tr>`).join("")
      : `<tr class="empty-row"><td colspan="9">No expenses match these filters</td></tr>`;
  }

  /* =====================================================================
     2307 WITHHOLDING REGISTER
     ===================================================================== */
  function initWithholdingForm() {
    $("withholding-year").value = new Date().getFullYear();
    $("withholding-form").addEventListener("submit", async (e) => {
      e.preventDefault();
      if (!requireDb()) return;
      const id = $("withholding-id").value;
      const payload = {
        direction: $("withholding-direction").value || "received",
        year: Number($("withholding-year").value),
        quarter: $("withholding-quarter").value,
        month: $("withholding-month").value ? $("withholding-month").value + "-01" : null,
        tin: $("withholding-tin").value.trim() || null,
        payee_name: $("withholding-payee").value.trim(),
        atc: $("withholding-atc").value.trim() || null,
        income_payment: Number($("withholding-income").value || 0),
        tax_withheld: Number($("withholding-tax").value || 0),
        invoice_ref: $("withholding-invref").value.trim() || null,
        issued: $("withholding-issued").checked,
      };
      let error;
      if (id) ({ error } = await sb.from("withholding_2307").update(payload).eq("id", id));
      else ({ error } = await sb.from("withholding_2307").insert(payload));
      if (error) return toast(error.message, true);
      toast(id ? "2307 updated" : "2307 saved");
      resetWithholdingForm();
      loadWithholding();
    });
    $("withholding-cancel-edit").addEventListener("click", resetWithholdingForm);
    $("withholding-f-apply").addEventListener("click", loadWithholding);
    $("withholding-f-search").addEventListener("keydown", (e) => {
      if (e.key === "Enter") { e.preventDefault(); loadWithholding(); }
    });
    ["withholding-f-year", "withholding-f-quarter", "withholding-f-direction"].forEach((id) =>
      $(id).addEventListener("change", loadWithholding)
    );
    $("withholding-f-clear").addEventListener("click", () => {
      $("withholding-f-search").value = "";
      $("withholding-f-year").value = "";
      $("withholding-f-quarter").value = "";
      $("withholding-f-direction").value = "";
      loadWithholding();
    });
    $("withholding-export").addEventListener("click", async () => {
      if (!requireDb()) return;
      const rows = await fetchWithholdingRows();
      downloadCSV("withholding_2307.csv", rows, [
        { label: "Direction", key: "direction" }, { label: "Year", key: "year" }, { label: "Quarter", key: "quarter" }, { label: "Month", key: "month" },
        { label: "TIN", key: "tin" }, { label: "Payee", key: "payee_name" }, { label: "ATC", key: "atc" },
        { label: "Income Payment", key: "income_payment" }, { label: "Tax Withheld", key: "tax_withheld" }, { label: "Issued", key: "issued" },
      ]);
    });
  }
  function resetWithholdingForm() {
    $("withholding-form").reset();
    $("withholding-id").value = "";
    $("withholding-direction").value = "received";
    $("withholding-year").value = new Date().getFullYear();
    $("withholding-form-title").textContent = "Log a 2307";
    $("withholding-cancel-edit").style.display = "none";
  }
  async function fetchWithholdingRows() {
    // Paged (see fetchAllPages) -- the 2307 Register is a BIR compliance
    // record, so an unfiltered or wide-year view can't silently stop at
    // the first 1000 rows.
    const year = $("withholding-f-year").value, qtr = $("withholding-f-quarter").value, direction = $("withholding-f-direction").value;
    const search = $("withholding-f-search").value.trim().replace(/[,()]/g, "");
    const buildQ = (from_, to_) => {
      let q = sb.from("withholding_2307").select("*").order("year", { ascending: false }).order("quarter", { ascending: false });
      if (year) q = q.eq("year", Number(year));
      if (qtr) q = q.eq("quarter", qtr);
      if (direction) q = q.eq("direction", direction);
      if (search) q = q.or(`payee_name.ilike.%${search}%,tin.ilike.%${search}%,atc.ilike.%${search}%`);
      return q.range(from_, to_);
    };
    const { data, error } = await fetchAllPages(buildQ);
    if (error) { toast(error.message, true); return []; }
    return data || [];
  }
  function directionBadge(d) {
    return d === "issued" ? '<span class="badge warn">Issued</span>' : '<span class="badge good">Received</span>';
  }
  function clientIssuedBadge(r) {
    if (r.direction !== "received") return "";
    if (r.client_issued === true) return '<span class="badge good">Issued by client</span>';
    if (r.client_issued === false) return '<span class="badge warn">Pending from client</span>';
    return '<span class="badge neutral">Not asked yet</span>';
  }
  async function loadWithholding() {
    if (!requireDb()) return;
    const rows = await fetchWithholdingRows();
    const tb = $("withholding-table").querySelector("tbody");
    tb.innerHTML = rows.length
      ? rows.map((r) => `<tr>
          <td>${directionBadge(r.direction)}</td>
          <td>${r.year || ""}</td><td>${escapeHtml(r.quarter || "")}</td><td>${r.month ? fmtMonth(r.month.slice(0, 7)) : ""}</td>
          <td>${escapeHtml(r.payee_name)}</td><td>${escapeHtml(r.atc || "")}</td>
          <td class="num">₱ ${fmtMoney(r.income_payment)}</td><td class="num">₱ ${fmtMoney(r.tax_withheld)}</td>
          <td>${r.issued ? statusBadge("FULLY PAID") : statusBadge("N/A")}</td>
          <td>
            ${clientIssuedBadge(r)}
            ${r.direction === "received" ? `
              ${r.certificate_file_path ? `<button class="btn small ghost" data-view-cert="${r.id}">View file</button>` : ""}
              <button class="btn small ghost" data-mark-issued="${r.id}">Mark issued</button>
              <button class="btn small ghost" data-mark-pending="${r.id}">Mark pending</button>
            ` : ""}
          </td>
          <td class="row-actions">
            ${r.direction === "issued" ? `<button class="btn small accent" data-pdf-wh="${r.id}">Download 2307</button>` : ""}
            <button class="btn small" data-edit-wh="${r.id}">Edit</button>
            <button class="btn small danger" data-del-wh="${r.id}">Del</button>
          </td>
        </tr>`).join("")
      : `<tr class="empty-row"><td colspan="11">No 2307s match these filters</td></tr>`;
    tb.querySelectorAll("[data-edit-wh]").forEach((btn) =>
      btn.addEventListener("click", () => editWithholding(rows.find((r) => String(r.id) === btn.dataset.editWh)))
    );
    tb.querySelectorAll("[data-del-wh]").forEach((btn) =>
      btn.addEventListener("click", () => deleteRow("withholding_2307", btn.dataset.delWh, loadWithholding))
    );
    tb.querySelectorAll("[data-pdf-wh]").forEach((btn) =>
      btn.addEventListener("click", () => {
        const r = rows.find((row) => String(row.id) === btn.dataset.pdfWh);
        if (!r) return;
        download2307Pdf({
          entity: r.business_entity,
          payeeName: r.payee_name,
          tin: r.tin,
          atc: r.atc,
          incomePayment: r.income_payment,
          taxWithheld: r.tax_withheld,
          periodDate: r.month || (r.year ? `${r.year}-01-01` : null),
          invoiceRef: r.invoice_ref,
        });
      })
    );
    tb.querySelectorAll("[data-mark-issued],[data-mark-pending]").forEach((btn) => {
      const id = btn.dataset.markIssued || btn.dataset.markPending;
      btn.addEventListener("click", async () => {
        const { error } = await sb.from("withholding_2307").update({ client_issued: !!btn.dataset.markIssued }).eq("id", id);
        if (error) return toast(error.message, true);
        toast("2307 status updated");
        loadWithholding();
      });
    });
    tb.querySelectorAll("[data-view-cert]").forEach((btn) =>
      btn.addEventListener("click", async () => {
        const r = rows.find((row) => String(row.id) === btn.dataset.viewCert);
        if (!r || !r.certificate_file_path) return;
        const { data, error } = await sb.storage.from("attachments").createSignedUrl(r.certificate_file_path, 300);
        if (error) return toast("Couldn't open the file: " + error.message, true);
        window.open(data.signedUrl, "_blank");
      })
    );
  }
  function editWithholding(r) {
    if (!r) return;
    $("withholding-id").value = r.id;
    $("withholding-direction").value = r.direction || "received";
    $("withholding-year").value = r.year || "";
    $("withholding-quarter").value = r.quarter || "Q1";
    $("withholding-month").value = r.month ? r.month.slice(0, 7) : "";
    $("withholding-tin").value = r.tin || "";
    $("withholding-payee").value = r.payee_name || "";
    $("withholding-atc").value = r.atc || "";
    $("withholding-income").value = r.income_payment;
    $("withholding-tax").value = r.tax_withheld;
    $("withholding-invref").value = r.invoice_ref || "";
    $("withholding-issued").checked = !!r.issued;
    $("withholding-form-title").textContent = "Edit 2307";
    $("withholding-cancel-edit").style.display = "inline-block";
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  /* =====================================================================
     DAILY OPERATIONS REPORT (cash/sales summary + staff performance)
     ===================================================================== */
  let lastExpCatRows = [];
  // Top employees for a whole year. The "Employee performance" table above
  // adds up Total once per payment row, so an invoice paid in installments is
  // counted several times there; this ranking counts each Xero invoice once and
  // credits it to the employee on its FIRST entry (an invoice belongs to the
  // year it was first logged).
  let lastTopEmployeeRows = [];
  async function loadTopEmployees() {
    if (!requireDb()) return;
    const yearEl = $("topemp-year");
    const year = Number(yearEl.value) || new Date().getFullYear();
    yearEl.value = year;
    const entity = $("topemp-entity").value;
    const tb = $("topemp-table").querySelector("tbody");
    tb.innerHTML = `<tr class="empty-row"><td colspan="8">Loading…</td></tr>`;
    const { data, error } = await fetchAllPages((a, b) => {
      let q = sb.from("sales")
        .select("id,trx_date,reference_person,is_walkin,total_amount,amount_received,invoice_no,business_entity")
        .is("deleted_at", null).gte("trx_date", `${year - 1}-01-01`).lte("trx_date", `${year}-12-31`)
        .order("trx_date").order("id");
      if (entity === "SOLE PROPRIETORSHIP") q = q.or("business_entity.eq.SOLE PROPRIETORSHIP,business_entity.is.null");
      else if (entity) q = q.eq("business_entity", entity);
      return q.range(a, b);
    });
    if (error) { tb.innerHTML = ""; return toast(error.message, true); }
    const normInv = (v) => String(v || "").trim().replace(/\s+/g, " ").toUpperCase();
    // one group per Xero invoice (per entity); rows without an invoice no. stand alone
    const groups = new Map();
    (data || []).forEach((r) => {
      const k = normInv(r.invoice_no) ? (r.business_entity || "SOLE PROPRIETORSHIP") + "|" + normInv(r.invoice_no) : "#" + r.id;
      if (!groups.has(k)) groups.set(k, { first: r, collected: 0 });
      if (String(r.trx_date || "").startsWith(String(year))) groups.get(k).collected += Number(r.amount_received || 0);
    });
    const people = new Map();   // ranked employees
    const house = { name: "Walk-in / house accounts / unassigned", count: 0, total: 0, collected: 0, months: {} };
    let grandTotal = 0, grandCount = 0, grandCollected = 0;
    groups.forEach((g) => {
      const r = g.first;
      if (!String(r.trx_date || "").startsWith(String(year))) return; // first logged in the previous year
      const raw = (r.reference_person || "").trim();
      const amount = Number(r.total_amount || 0);
      const month = String(r.trx_date).slice(5, 7);
      let bucket;
      if (!raw || r.is_walkin || isNonEmployeeStaffPlaceholder(raw)) bucket = house;
      else {
        const key = raw.toUpperCase();
        if (!people.has(key)) people.set(key, { name: raw, count: 0, total: 0, collected: 0, months: {} });
        bucket = people.get(key);
      }
      bucket.count += 1; bucket.total += amount; bucket.collected += g.collected;
      bucket.months[month] = (bucket.months[month] || 0) + amount;
      grandTotal += amount; grandCount += 1; grandCollected += g.collected;
    });
    const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
    const bestMonth = (b) => {
      const e = Object.entries(b.months).sort((x, y) => y[1] - x[1])[0];
      return e ? `${MONTHS[Number(e[0]) - 1]} (₱ ${fmtMoney(e[1])})` : "";
    };
    const ranked = Array.from(people.values()).sort((a, b) => b.total - a.total);
    const pct = (n) => (grandTotal > 0 ? ((n / grandTotal) * 100).toFixed(1) + "%" : "");
    lastTopEmployeeRows = ranked.map((p, i) => ({ rank: i + 1, employee: p.name, invoices: p.count, total_sales: p.total, pct_of_year: pct(p.total), collected: p.collected, average_sale: p.count ? p.total / p.count : 0, best_month: bestMonth(p) }));
    if (house.count) lastTopEmployeeRows.push({ rank: "", employee: house.name, invoices: house.count, total_sales: house.total, pct_of_year: pct(house.total), collected: house.collected, average_sale: house.total / house.count, best_month: bestMonth(house) });
    if (!lastTopEmployeeRows.length) { tb.innerHTML = `<tr class="empty-row"><td colspan="8">No sales found for ${year}</td></tr>`; return; }
    const rowHtml = (r, muted) => `<tr${muted ? ' style="color:var(--muted, #6b7280);"' : ""}>
        <td class="num">${r.rank}</td><td>${escapeHtml(r.employee)}</td><td class="num">${r.invoices}</td>
        <td class="num">₱ ${fmtMoney(r.total_sales)}</td><td class="num">${r.pct_of_year}</td>
        <td class="num">₱ ${fmtMoney(r.collected)}</td><td class="num">₱ ${fmtMoney(r.average_sale)}</td><td>${escapeHtml(r.best_month)}</td></tr>`;
    tb.innerHTML = lastTopEmployeeRows.map((r) => rowHtml(r, r.rank === "")).join("") +
      `<tr><td></td><td><strong>TOTAL ${year}</strong></td><td class="num"><strong>${grandCount}</strong></td>
        <td class="num"><strong>₱ ${fmtMoney(grandTotal)}</strong></td><td class="num"><strong>${grandTotal > 0 ? "100.0%" : ""}</strong></td>
        <td class="num"><strong>₱ ${fmtMoney(grandCollected)}</strong></td><td></td><td></td></tr>`;
  }
  function initOpsReportForm() {
    $("topemp-year").value = new Date().getFullYear();
    $("topemp-run").addEventListener("click", loadTopEmployees);
    $("topemp-entity").addEventListener("change", loadTopEmployees);
    $("topemp-year").addEventListener("change", loadTopEmployees);
    $("topemp-export").addEventListener("click", () => {
      if (!lastTopEmployeeRows.length) return toast("Nothing to export yet — run the report first", true);
      downloadCSV(`top_employees_${$("topemp-year").value}.csv`, lastTopEmployeeRows, [
        { label: "Rank", key: "rank" }, { label: "Employee", key: "employee" }, { label: "# Invoices", key: "invoices" },
        { label: "Total sales", key: "total_sales" }, { label: "% of year", key: "pct_of_year" },
        { label: "Collected in year", key: "collected" }, { label: "Average sale", key: "average_sale" }, { label: "Best month", key: "best_month" },
      ]);
    });
    $("opsreport-from").value = todayISO();
    $("opsreport-to").value = todayISO();
    $("opsreport-apply").addEventListener("click", loadOpsReport);
    ["opsreport-from", "opsreport-to", "opsreport-entity"].forEach((id) => $(id).addEventListener("change", loadOpsReport));
    $("opsreport-today").addEventListener("click", () => {
      $("opsreport-from").value = todayISO();
      $("opsreport-to").value = todayISO();
      loadOpsReport();
    });
    $("opsreport-expcat-export").addEventListener("click", () => {
      if (!lastExpCatRows.length) return toast("Nothing to export yet — run the report first", true);
      downloadCSV("expenses_by_category.csv", lastExpCatRows, [
        { label: "Category", key: "category" }, { label: "# Transactions", key: "count" },
        { label: "Total", key: "total" }, { label: "% of expenses", get: (r) => r.pct.toFixed(1) },
      ]);
    });
  }

  let topEmployeesLoaded = false;
  async function loadOpsReport() {
    if (!requireDb()) return;
    if (!topEmployeesLoaded) { topEmployeesLoaded = true; loadTopEmployees(); }
    loadCashCountForDate();
    if (!$("opsreport-from").value) $("opsreport-from").value = todayISO();
    if (!$("opsreport-to").value) $("opsreport-to").value = todayISO();
    const from = $("opsreport-from").value;
    const to = $("opsreport-to").value;
    const entity = $("opsreport-entity").value;

    let salesQuery = sb.from("v_sales_status").select("id,trx_date,tradename,total_amount,amount_received,balance,effective_balance,mode_of_payment,reference_person,business_entity,is_walkin,invoice_no,bir_receipt_no,tax_withheld").gte("trx_date", from).lte("trx_date", to).is("deleted_at", null);
    if (entity) salesQuery = salesQuery.eq("business_entity", entity);
    let expQuery = sb.from("expenses").select("trx_date,amount,mode_of_payment,category,business_name,business_entity").gte("trx_date", from).lte("trx_date", to).is("deleted_at", null);
    if (entity) expQuery = expQuery.eq("business_entity", entity);
    let pettyCashQuery = sb.from("petty_cash_vouchers").select("trx_date,staff_name,amount,particulars,business_entity").gte("trx_date", from).lte("trx_date", to);
    if (entity) pettyCashQuery = pettyCashQuery.eq("business_entity", entity);

    const [{ data: sales, error: sErr }, { data: exp, error: eErr }, { data: pettyCash, error: pcErr }] = await Promise.all([
      salesQuery,
      expQuery,
      pettyCashQuery,
    ]);
    if (sErr) return toast(sErr.message, true);
    if (eErr) return toast(eErr.message, true);
    if (pcErr) return toast(pcErr.message, true);

    const sum = (rows, key) => (rows || []).reduce((a, r) => a + Number(r[key] || 0), 0);
    const totalSales = sum(sales, "total_amount");
    const totalReceived = sum(sales, "amount_received");
    const totalExpenses = sum(exp, "amount");
    const netCash = totalReceived - totalExpenses;

    function card(label, value, cls) {
      return `<div class="stat-card"><div class="label">${label}</div><div class="value ${cls}">₱ ${value}</div></div>`;
    }
    $("opsreport-cards").innerHTML = [
      card("Total sales (period)", fmtMoney(totalSales), "good"),
      card("Amount received (period)", fmtMoney(totalReceived), "good"),
      card("Total expenses (period)", fmtMoney(totalExpenses), "bad"),
      card("Net cash", fmtMoney(netCash), netCash >= 0 ? "good" : "bad"),
    ].join("");

    // ---- by entity (only shown when "Combined" is selected — item 5) ----
    const entityPanel = $("opsreport-entity-panel");
    if (!entity) {
      entityPanel.style.display = "";
      const byEntity = {};
      ["SOLE PROPRIETORSHIP", "CORPORATION"].forEach((e) => (byEntity[e] = { sales: 0, received: 0, exp: 0 }));
      (sales || []).forEach((r) => {
        const e = r.business_entity || "SOLE PROPRIETORSHIP";
        byEntity[e] = byEntity[e] || { sales: 0, received: 0, exp: 0 };
        byEntity[e].sales += Number(r.total_amount || 0);
        byEntity[e].received += Number(r.amount_received || 0);
      });
      (exp || []).forEach((r) => {
        const e = r.business_entity || "SOLE PROPRIETORSHIP";
        byEntity[e] = byEntity[e] || { sales: 0, received: 0, exp: 0 };
        byEntity[e].exp += Number(r.amount || 0);
      });
      const etb = $("opsreport-entity-table").querySelector("tbody");
      etb.innerHTML = Object.keys(byEntity).map((e) => `<tr>
          <td>${escapeHtml(fullEntityLabel(e))}</td><td class="num">₱ ${fmtMoney(byEntity[e].sales)}</td>
          <td class="num">₱ ${fmtMoney(byEntity[e].received)}</td><td class="num">₱ ${fmtMoney(byEntity[e].exp)}</td>
        </tr>`).join("");
    } else {
      entityPanel.style.display = "none";
    }

    // ---- with vs without BIR receipt (item 14), broken down per entity
    // when "Combined" is selected so Sole Prop and Corp don't get mixed
    // together in one line ----
    const birEntities = entity ? [entity] : ["SOLE PROPRIETORSHIP", "CORPORATION"];
    const birRowsHtml = [];
    // Each BIR receipt is counted ONCE (not once per payment row): every row
    // of an invoice paid in installments carries the same full invoice total,
    // so adding them up row by row double-counted it -- and no longer matched
    // the Sales Report, which holds one line per receipt. Same rule as the
    // Sales Report: one line per (entity, receipt no.), amount taken from the
    // earliest row. A sale with no receipt is counted once per Xero invoice,
    // and not at all here if another payment of that same invoice already
    // carries a receipt (it's already in the "With" line).
    const normRcpt = (v) => String(v || "").trim().replace(/\.0+$/, "");
    const normInv = (v) => String(v || "").trim().replace(/\s+/g, " ").toUpperCase();
    const ordered = (sales || []).slice().sort((a, b) => String(a.trx_date || "").localeCompare(String(b.trx_date || "")) || Number(a.id || 0) - Number(b.id || 0));
    let birTotalCount = 0, birTotalAmount = 0;
    birEntities.forEach((e) => {
      const eSales = ordered.filter((r) => (r.business_entity || "SOLE PROPRIETORSHIP") === e);
      const withReceipt = [];
      const seenReceipt = new Set();
      const invoicesWithReceipt = new Set();
      eSales.forEach((r) => {
        const rc = normRcpt(r.bir_receipt_no);
        if (!rc) return;
        if (normInv(r.invoice_no)) invoicesWithReceipt.add(normInv(r.invoice_no));
        if (seenReceipt.has(rc)) return;
        seenReceipt.add(rc);
        withReceipt.push(r);
      });
      const withoutReceipt = [];
      const seenInvoice = new Set();
      eSales.forEach((r) => {
        if (normRcpt(r.bir_receipt_no)) return;
        const inv = normInv(r.invoice_no);
        if (inv) {
          if (invoicesWithReceipt.has(inv) || seenInvoice.has(inv)) return;
          seenInvoice.add(inv);
        }
        withoutReceipt.push(r);
      });
      const subCount = withReceipt.length + withoutReceipt.length;
      const withReceiptAmount = withReceipt.reduce((t, r) => t + reportAmount(r.amount_received, r.tax_withheld, r.total_amount), 0);
      const subAmount = withReceiptAmount + sum(withoutReceipt, "total_amount");
      birTotalCount += subCount;
      birTotalAmount += subAmount;
      birRowsHtml.push(`<tr><td>${escapeHtml(fullEntityLabel(e))}</td><td>With BIR receipt no.</td><td class="num">${withReceipt.length}</td><td class="num">₱ ${fmtMoney(withReceiptAmount)}</td></tr>`);
      birRowsHtml.push(`<tr><td>${escapeHtml(fullEntityLabel(e))}</td><td>Without BIR receipt no.</td><td class="num">${withoutReceipt.length}</td><td class="num">₱ ${fmtMoney(sum(withoutReceipt, "total_amount"))}</td></tr>`);
      if (!entity) {
        birRowsHtml.push(`<tr><td>${escapeHtml(fullEntityLabel(e))}</td><td><strong>Subtotal</strong></td><td class="num"><strong>${subCount}</strong></td><td class="num"><strong>₱ ${fmtMoney(subAmount)}</strong></td></tr>`);
      }
    });
    birRowsHtml.push(`<tr><td colspan="2"><strong>TOTAL (all entities)</strong></td><td class="num"><strong>${birTotalCount}</strong></td><td class="num"><strong>₱ ${fmtMoney(birTotalAmount)}</strong></td></tr>`);
    const birTb = $("opsreport-bir-table").querySelector("tbody");
    birTb.innerHTML = birRowsHtml.join("");

    // ---- breakdown by mode of payment (for closing the register) ----
    const modes = {};
    (sales || []).forEach((r) => {
      const m = r.mode_of_payment || "(not specified)";
      modes[m] = modes[m] || { sales: 0, exp: 0 };
      modes[m].sales += Number(r.amount_received || 0);
    });
    (exp || []).forEach((r) => {
      const m = r.mode_of_payment || "(not specified)";
      modes[m] = modes[m] || { sales: 0, exp: 0 };
      modes[m].exp += Number(r.amount || 0);
    });
    const modeNames = Object.keys(modes).sort((a, b) => a.localeCompare(b));
    const mtb = $("opsreport-mode-table").querySelector("tbody");
    mtb.innerHTML = modeNames.length
      ? modeNames.map((m) => {
          const net = modes[m].sales - modes[m].exp;
          return `<tr>
            <td>${escapeHtml(m)}</td><td class="num">₱ ${fmtMoney(modes[m].sales)}</td>
            <td class="num">₱ ${fmtMoney(modes[m].exp)}</td><td class="num">₱ ${fmtMoney(net)}</td>
          </tr>`;
        }).join("") + `<tr>
            <td><strong>TOTAL (all modes — Sales)</strong></td><td class="num"><strong>₱ ${fmtMoney(totalReceived)}</strong></td>
            <td class="num"><strong>₱ ${fmtMoney(totalExpenses)}</strong></td><td class="num"><strong>₱ ${fmtMoney(netCash)}</strong></td>
          </tr>`
      : `<tr class="empty-row"><td colspan="4">No transactions in this period</td></tr>`;

    // ---- expenses by category ----
    const cats = {};
    (exp || []).forEach((r) => {
      const c = r.category || "(uncategorized)";
      cats[c] = cats[c] || { count: 0, total: 0 };
      cats[c].count += 1;
      cats[c].total += Number(r.amount || 0);
    });
    const catNames = Object.keys(cats).sort((a, b) => cats[b].total - cats[a].total);
    lastExpCatRows = catNames.map((c) => ({
      category: c,
      count: cats[c].count,
      total: cats[c].total,
      pct: totalExpenses > 0 ? (cats[c].total / totalExpenses) * 100 : 0,
    }));
    const ectb = $("opsreport-expcat-table").querySelector("tbody");
    ectb.innerHTML = lastExpCatRows.length
      ? lastExpCatRows.map((r) => `<tr>
          <td>${escapeHtml(r.category)}</td><td class="num">${r.count}</td>
          <td class="num">₱ ${fmtMoney(r.total)}</td><td class="num">${r.pct.toFixed(1)}%</td>
        </tr>`).join("") + `<tr>
          <td><strong>TOTAL</strong></td><td class="num"><strong>${lastExpCatRows.reduce((a, r) => a + r.count, 0)}</strong></td>
          <td class="num"><strong>₱ ${fmtMoney(totalExpenses)}</strong></td><td class="num"><strong>100.0%</strong></td>
        </tr>`
      : `<tr class="empty-row"><td colspan="4">No expenses in this period</td></tr>`;

    // ---- staff performance (item 11: walk-in sales labeled as such, not
    // just "(unassigned)") ----
    const staff = {};
    const staffSeenInvoices = {}; // per staff member: invoice nos already counted into .balance
    (sales || []).forEach((r) => {
      const name = r.reference_person || (r.is_walkin ? "Walk-in" : "(unassigned)");
      staff[name] = staff[name] || { count: 0, total: 0, received: 0, balance: 0 };
      staffSeenInvoices[name] = staffSeenInvoices[name] || new Set();
      staff[name].count += 1;
      staff[name].total += Number(r.total_amount || 0);
      staff[name].received += Number(r.amount_received || 0);
      // effective_balance is the whole linked group's remaining balance --
      // identical on every installment row of the same invoice -- so if this
      // staff member has more than one row for the same invoice in this
      // period, only count it toward Outstanding once, not once per row.
      const invKey = (r.invoice_no || "").trim();
      if (!invKey || !staffSeenInvoices[name].has(invKey)) {
        staff[name].balance += Number(r.effective_balance != null ? r.effective_balance : r.balance || 0);
        if (invKey) staffSeenInvoices[name].add(invKey);
      }
    });
    const staffNames = Object.keys(staff).sort((a, b) => staff[b].total - staff[a].total);
    const stb = $("opsreport-staff-table").querySelector("tbody");
    stb.innerHTML = staffNames.length
      ? staffNames.map((name) => {
          const s = staff[name];
          return `<tr>
            <td>${escapeHtml(name)}</td><td class="num">${s.count}</td>
            <td class="num">₱ ${fmtMoney(s.total)}</td><td class="num">₱ ${fmtMoney(s.received)}</td>
            <td class="num">₱ ${fmtMoney(s.balance)}</td>
          </tr>`;
        }).join("") + `<tr>
            <td><strong>TOTAL</strong></td><td class="num"><strong>${staffNames.reduce((a, n) => a + staff[n].count, 0)}</strong></td>
            <td class="num"><strong>₱ ${fmtMoney(totalSales)}</strong></td><td class="num"><strong>₱ ${fmtMoney(totalReceived)}</strong></td>
            <td class="num"><strong>₱ ${fmtMoney(staffNames.reduce((a, n) => a + staff[n].balance, 0))}</strong></td>
          </tr>`
      : `<tr class="empty-row"><td colspan="5">No sales in this period</td></tr>`;

    // (Commissions pending approval now live on their own "Commission" tab
    // — see loadCommissions() — instead of being scoped to this report's
    // From/To period.)

    // ---- sales for the period, consolidating repeat payments against the
    // same Xero invoice no. into one line (item 2 + item 17) ----
    const byInvoice = {};
    const noInvoice = [];
    (sales || []).forEach((r) => {
      const key = (r.invoice_no || "").trim();
      if (!key) { noInvoice.push(r); return; }
      if (!byInvoice[key]) {
        byInvoice[key] = { ...r, modes: new Set([r.mode_of_payment || "(not specified)"]), receipts: new Set() };
        const rc0 = (r.bir_receipt_no || "").trim();
        if (rc0) byInvoice[key].receipts.add(rc0);
      } else {
        const g = byInvoice[key];
        g.total_amount = Number(g.total_amount || 0) + Number(r.total_amount || 0);
        g.amount_received = Number(g.amount_received || 0) + Number(r.amount_received || 0);
        // effective_balance is already the group-wide remaining balance (the
        // same figure on every row of this invoice) -- take it once from the
        // first row seen (set via the spread below), never sum it again here.
        g.modes.add(r.mode_of_payment || "(not specified)");
        if (r.bir_receipt_no) g.bir_receipt_no = g.bir_receipt_no || r.bir_receipt_no;
        const rc1 = (r.bir_receipt_no || "").trim();
        if (rc1) g.receipts.add(rc1);
      }
    });
    const salesDetailRows = [
      ...Object.values(byInvoice).map((g) => ({ ...g, modeLabel: Array.from(g.modes).join(" + "), receiptLabel: Array.from(g.receipts).join(", ") })),
      ...noInvoice.map((r) => ({ ...r, modeLabel: r.mode_of_payment || "(not specified)", receiptLabel: (r.bir_receipt_no || "").trim() })),
    ].sort((a, b) => (a.trx_date || "").localeCompare(b.trx_date || ""));
    const sdTb = $("opsreport-salesdetail-table").querySelector("tbody");
    sdTb.innerHTML = salesDetailRows.length
      ? salesDetailRows.map((r) => `<tr>
          <td>${fmtDate(r.trx_date)}</td><td>${escapeHtml(r.tradename || "")}</td>
          <td>${escapeHtml(r.reference_person || (r.is_walkin ? "Walk-in" : ""))}</td><td>${escapeHtml(r.invoice_no || "")}</td>
          <td class="num">₱ ${fmtMoney(r.total_amount)}</td><td class="num">₱ ${fmtMoney(r.amount_received)}</td>
          <td class="num">₱ ${fmtMoney(r.effective_balance != null ? r.effective_balance : r.balance)}</td><td>${escapeHtml(r.modeLabel)}</td>
          <td>${escapeHtml((r.receiptLabel || "").replace(/\.0+(?=,|$)/g, ""))}</td>
        </tr>`).join("")
      : `<tr class="empty-row"><td colspan="9">No sales in this period</td></tr>`;

    // ---- expenses for the period (item 2 / earlier "expenses for the day" request) ----
    const edTb = $("opsreport-expdetail-table").querySelector("tbody");
    const expDetailRows = [...(exp || [])].sort((a, b) => (a.trx_date || "").localeCompare(b.trx_date || ""));
    edTb.innerHTML = expDetailRows.length
      ? expDetailRows.map((r) => `<tr>
          <td>${fmtDate(r.trx_date)}</td><td>${escapeHtml(r.business_name || "")}</td>
          <td>${escapeHtml(r.category || "")}</td><td class="num">₱ ${fmtMoney(r.amount)}</td><td>${escapeHtml(r.mode_of_payment || "")}</td>
        </tr>`).join("")
      : `<tr class="empty-row"><td colspan="5">No expenses in this period</td></tr>`;

    // ---- petty cash vouchers issued for the period (cash advanced, not yet
    // an expense — see the Petty Cash Voucher page) ----
    const pcTb = $("opsreport-pettycash-table").querySelector("tbody");
    const pettyCashRows = [...(pettyCash || [])].sort((a, b) => (a.trx_date || "").localeCompare(b.trx_date || ""));
    pcTb.innerHTML = pettyCashRows.length
      ? pettyCashRows.map((r) => `<tr>
          <td>${fmtDate(r.trx_date)}</td><td>${escapeHtml(entityLabel(r.business_entity))}</td>
          <td>${escapeHtml(r.staff_name || "")}</td><td class="num">₱ ${fmtMoney(r.amount)}</td><td>${escapeHtml(r.particulars || "")}</td>
        </tr>`).join("") + `<tr>
          <td colspan="3"><strong>TOTAL</strong></td>
          <td class="num"><strong>₱ ${fmtMoney(sum(pettyCashRows, "amount"))}</strong></td><td></td>
        </tr>`
      : `<tr class="empty-row"><td colspan="5">No petty cash vouchers issued in this period</td></tr>`;
  }

  /* =====================================================================
     COMMISSION -- its own tab so pending approvals are never hidden behind
     whatever date range the Daily Operations Report happens to be on.
     ===================================================================== */
  // DENNIS is LIC Printing Shop's actual owner -- not commission-eligible
  // staff -- and was seeded into the Employees list very early on
  // (schema.sql still lists him as active today) even though that's what he
  // is. "WALK IN" and anything starting with "LIC" (LIC, LIC CLIENT, LIC
  // NEW CUSTOMER, LIC REPEAT CUSTOMER/CLIENT, LIC PRINTING SHOP, ...) are
  // the same kind of thing -- a placeholder that leaked into the Staff
  // field on old sales instead of a real employee's name, standing in for
  // the company itself rather than any one person. None of those are
  // commission-eligible either. Matched as a PREFIX ("starts with LIC"),
  // not "contains LIC" -- a real employee's name could contain those
  // letters (e.g. ALICIA) without being a "LIC ..." placeholder.
  // This only hides them from the two Commission-tab employee pickers
  // below; it doesn't touch the Employees tab itself or the Staff dropdown
  // used when logging a sale -- deactivate/delete the DENNIS row there
  // directly if it shouldn't exist at all.
  function isNonEmployeeStaffPlaceholder(name) {
    const n = (name || "").trim().toUpperCase();
    return n === "WALK IN" || n === "DENNIS" || n.startsWith("LIC");
  }
  // Both the Commission filter row and the Reconcile panel below need an
  // up-to-date "pick an employee" list -- shared loader so the staff table
  // is only queried once per Commission view visit. `force` re-fetches even
  // if already loaded (used after Employees are edited elsewhere).
  let employeeOptionsLoaded = false;
  async function populateEmployeeSelects(force) {
    if (!sb) return;
    if (employeeOptionsLoaded && !force) return;
    const { data } = await sb.from("staff").select("name").eq("active", true).order("name");
    const names = (data || []).map((s) => s.name).filter((n) => !isNonEmployeeStaffPlaceholder(n));
    [{ id: "commission-f-employee", allLabel: "All" }, { id: "reconcile-employee", allLabel: "Choose an employee…" }].forEach(({ id, allLabel }) => {
      const el = $(id);
      if (!el) return;
      const current = el.value;
      el.innerHTML = `<option value="">${allLabel}</option>` + names.map((n) => `<option value="${escapeHtml(n)}">${escapeHtml(n)}</option>`).join("");
      el.value = current;
    });
    employeeOptionsLoaded = true;
  }
  let lastCommissionRows = [];
  function initCommissionForm() {
    populateEmployeeSelects();
    $("commission-f-apply").addEventListener("click", loadCommissions);
    ["commission-f-status", "commission-f-entity", "commission-f-paid", "commission-f-employee", "commission-f-month", "commission-f-paid-from", "commission-f-paid-to"].forEach((id) => $(id).addEventListener("change", loadCommissions));
    $("commission-f-search").addEventListener("keydown", (e) => {
      if (e.key === "Enter") { e.preventDefault(); loadCommissions(); }
    });
    $("commission-f-clear").addEventListener("click", () => {
      $("commission-f-status").value = "pending";
      $("commission-f-paid").value = "";
      $("commission-f-entity").value = "";
      $("commission-f-employee").value = "";
      $("commission-f-month").value = "";
      $("commission-f-paid-from").value = "";
      $("commission-f-paid-to").value = "";
      $("commission-f-search").value = "";
      loadCommissions();
    });
    document.querySelectorAll("#commission-table [data-sort-comm]").forEach((btn) =>
      btn.addEventListener("click", () => {
        const key = btn.dataset.sortComm;
        commissionSort = commissionSort && commissionSort.key === key
          ? { key, dir: commissionSort.dir === "asc" ? "desc" : "asc" }
          : { key, dir: "asc" };
        renderCommissionRows();
      })
    );
    $("commission-select-all").addEventListener("change", (e) => {
      document.querySelectorAll("#commission-table [data-comm-select]").forEach((cb) => (cb.checked = e.target.checked));
      updateCommissionBulkBar();
    });
    $("commission-bulk-date").value = todayISO();
    $("commission-bulk-clear").addEventListener("click", () => {
      document.querySelectorAll("#commission-table [data-comm-select]").forEach((cb) => (cb.checked = false));
      $("commission-select-all").checked = false;
      updateCommissionBulkBar();
    });
    $("commission-bulk-apply").addEventListener("click", applyCommissionBulk);
    $("reconcile-apply").addEventListener("click", loadCommissionReconcile);
    $("reconcile-employee").addEventListener("change", loadCommissionReconcile);
    ["reconcile-from", "reconcile-to"].forEach((id) => $(id).addEventListener("change", loadCommissionReconcile));
    $("reconcile-clear").addEventListener("click", () => {
      $("reconcile-employee").value = "";
      $("reconcile-from").value = "";
      $("reconcile-to").value = "";
      loadCommissionReconcile();
    });
  }
  async function loadCommissions() {
    if (!requireDb()) return;
    await populateEmployeeSelects();
    const status = $("commission-f-status").value;
    const paid = $("commission-f-paid").value;
    const entity = $("commission-f-entity").value;
    const employee = $("commission-f-employee").value;
    const month = $("commission-f-month").value;
    const paidFrom = $("commission-f-paid-from").value;
    const paidTo = $("commission-f-paid-to").value;
    const search = $("commission-f-search").value.trim();
    // Embed the linked sale so the Xero invoice no., tradename and amount
    // received show up here without duplicating those columns onto
    // staff_commissions itself. Paged (see fetchAllPages) -- an unfiltered
    // "For approval" view especially must not silently hide a commission
    // just because the table has grown past 500-1000 rows across years of
    // imported sales.
    const buildQ = (from_, to_) => {
      let q = sb.from("staff_commissions").select("*, sales(tradename, invoice_no, amount_received)")
        .order("status", { ascending: true }).order("trx_date", { ascending: false });
      if (status) q = q.eq("status", status);
      if (paid === "unpaid") q = q.is("paid_at", null);
      if (paid === "paid") q = q.not("paid_at", "is", null);
      if (entity) q = q.eq("business_entity", entity);
      if (employee) q = q.eq("staff_name", employee);
      if (month) {
        const [y, m] = month.split("-").map(Number);
        const nextMonth = m === 12 ? `${y + 1}-01-01` : `${y}-${String(m + 1).padStart(2, "0")}-01`;
        q = q.gte("trx_date", `${month}-01`).lt("trx_date", nextMonth);
      }
      // Date paid range -- filters on paid_at itself (when the commission
      // was actually handed over), separate from the Payment dropdown
      // above (which only asks paid vs. unpaid, not when). A row with no
      // paid_at is naturally excluded by either bound, so this doesn't
      // need to be combined with Payment = Paid to make sense.
      if (paidFrom) q = q.gte("paid_at", paidFrom);
      if (paidTo) q = q.lte("paid_at", paidTo);
      // "Staff" on old, bulk-imported sales sometimes holds a placeholder
      // instead of an actual employee ("WALK IN", anything starting with
      // "LIC" -- the company itself, not a person -- or "DENNIS", the
      // owner) -- if that sale happened to be fully paid, the
      // auto-commission trigger created a row for it same as for a real
      // employee. Filtered out here so none of these ever show up as if
      // someone's owed a commission. "LIC%" is a starts-with match, not
      // "contains" -- doesn't catch a real employee whose name happens to
      // contain those letters (e.g. ALICIA).
      q = q.not("staff_name", "ilike", "WALK IN").not("staff_name", "ilike", "LIC%").not("staff_name", "ilike", "DENNIS");
      return q.range(from_, to_);
    };
    // Search matches employee name, tradename, or Xero invoice no. -- the
    // latter two live on the embedded `sales` row, not a column Postgrest
    // can filter on directly alongside staff_name in one query, so ALL of
    // this match happens client-side below instead of narrowing here (a
    // DB-level ilike on staff_name alone would incorrectly hide a row that
    // only matches on tradename/invoice no.).
    const { data, error } = await fetchAllPages(buildQ);
    if (error) return toast(error.message, true);
    let rows = data || [];
    // Tradename search has to happen client-side since it's on the
    // embedded `sales` row, not a column Postgrest can filter on directly
    // alongside an `ilike` on staff_name in one query.
    if (search) {
      const s = search.toLowerCase();
      rows = rows.filter((r) =>
        (r.staff_name || "").toLowerCase().includes(s) ||
        (r.sales?.tradename || "").toLowerCase().includes(s) ||
        (r.sales?.invoice_no || "").toLowerCase().includes(s)
      );
    }
    lastCommissionRows = rows;
    renderCommissionRows();
  }
  // { key: "trx_date" | "invoice_no", dir: "asc" | "desc" } -- null means
  // "no manual sort", which keeps the server's default order (pending
  // before approved, newest sale first). Set by clicking the Date or Xero
  // Invoice column header; re-renders from the already-fetched
  // lastCommissionRows so it doesn't need to hit the database again.
  let commissionSort = null;
  function renderCommissionRows() {
    let rows = lastCommissionRows.slice();
    if (commissionSort) {
      const { key, dir } = commissionSort;
      const get = key === "invoice_no" ? (r) => r.sales?.invoice_no || "" : (r) => r.trx_date || "";
      rows.sort((a, b) => {
        const av = get(a), bv = get(b);
        const cmp = String(av).localeCompare(String(bv), undefined, { numeric: true });
        return dir === "asc" ? cmp : -cmp;
      });
    }
    document.querySelectorAll("#commission-table [data-sort-comm]").forEach((th) => {
      const key = th.dataset.sortComm;
      const arrow = th.querySelector(".sort-arrow");
      if (!arrow) return;
      arrow.textContent = commissionSort && commissionSort.key === key ? (commissionSort.dir === "asc" ? " ▲" : " ▼") : "";
    });
    const tb = $("commission-table").querySelector("tbody");
    tb.innerHTML = rows.length
      ? rows.map((c) => `<tr>
          <td>${currentRole === "admin" ? `<input type="checkbox" data-comm-select="${c.id}" data-comm-status="${c.status}" data-comm-paid="${c.paid_at ? "1" : "0"}" />` : ""}</td>
          <td>${fmtDate(c.trx_date)}</td><td>${escapeHtml(entityLabel(c.business_entity))}</td>
          <td>${escapeHtml(c.sales?.invoice_no || "")}</td><td>${escapeHtml(c.sales?.tradename || "")}</td>
          <td>${escapeHtml(c.staff_name)}</td>
          <td class="num">₱ ${fmtMoney(c.sale_total)}</td><td class="num">₱ ${fmtMoney(c.sales?.amount_received)}</td>
          <td class="num">${currentRole === "admin"
            ? `<input type="text" inputmode="decimal" data-comm-amount-input="${c.id}" data-comm-sale-total="${c.sale_total}" value="${fmtMoney(c.commission_amount)}" style="width:100px; text-align:right;" title="Auto-computed at ${(Number(c.commission_rate || 0.10) * 100).toFixed(2)}% of the sale total -- edit if the actual agreed commission is different" />`
            : `₱ ${fmtMoney(c.commission_amount)}`}</td>
          <td>${c.status === "approved" ? '<span class="badge good">Approved</span>' : '<span class="badge warn">Pending</span>'}${c.needs_review ? ' <span class="badge warn">changed since approval</span>' : ""}</td>
          <td>${c.paid_at ? '<span class="badge good">Paid</span>' : '<span class="badge neutral">Not yet paid</span>'}</td>
          <td>${c.paid_at ? fmtDate(c.paid_at) : ""}</td>
          <td class="row-actions">
            ${currentRole === "admin" && c.status !== "approved" ? `<button class="btn small accent" data-approve-comm="${c.id}">Approve</button>` : ""}
            ${currentRole === "admin" && c.status === "approved" && !c.paid_at ? `<button class="btn small accent" data-mark-paid="${c.id}">Mark paid</button>` : ""}
            ${currentRole === "admin" && c.paid_at ? `<button class="btn small ghost" data-unmark-paid="${c.id}">Undo paid</button>` : ""}
          </td>
        </tr>`).join("")
      : `<tr class="empty-row"><td colspan="13">No commissions match these filters</td></tr>`;
    $("commission-select-all").checked = false;
    updateCommissionBulkBar();
    tb.querySelectorAll("[data-comm-select]").forEach((cb) => cb.addEventListener("change", updateCommissionBulkBar));
    // Manual commission override -- the auto-computed 10% doesn't always
    // match what was actually agreed for a particular sale. Saves both the
    // new peso amount AND a matching commission_rate (amount / sale_total)
    // instead of just commission_amount, because sync_staff_commission()
    // recomputes commission_amount from commission_rate (falling back to
    // 10% only when commission_rate is null) every time the underlying
    // sale row is updated for any reason -- without also updating the
    // rate, an unrelated future edit to that sale would silently overwrite
    // this correction back to a flat 10%.
    tb.querySelectorAll("[data-comm-amount-input]").forEach((input) => {
      input.addEventListener("input", () => liveFormatMoneyInput(input));
      input.addEventListener("change", async () => {
        const id = input.dataset.commAmountInput;
        const saleTotal = Number(input.dataset.commSaleTotal || 0);
        const newAmount = parseMoneyInput(input.value);
        if (!Number.isFinite(newAmount) || newAmount < 0) {
          toast("Enter a valid, non-negative commission amount", true);
          loadCommissions();
          return;
        }
        const update = { commission_amount: newAmount };
        if (saleTotal > 0) update.commission_rate = Number((newAmount / saleTotal).toFixed(4));
        const { error: err2 } = await sb.from("staff_commissions").update(update).eq("id", id);
        if (err2) { toast(err2.message, true); loadCommissions(); return; }
        toast("Commission amount updated");
        loadCommissions();
      });
    });
    tb.querySelectorAll("[data-approve-comm]").forEach((btn) =>
      btn.addEventListener("click", async () => {
        const { data: { user } } = await sb.auth.getUser();
        const { error: err2 } = await sb.from("staff_commissions").update({
          status: "approved", approved_at: new Date().toISOString(), approved_by: user?.email || null, needs_review: false,
        }).eq("id", btn.dataset.approveComm);
        if (err2) return toast(err2.message, true);
        toast("Commission approved");
        loadCommissions();
      })
    );
    tb.querySelectorAll("[data-mark-paid]").forEach((btn) =>
      btn.addEventListener("click", async () => {
        const dateStr = prompt("Date paid (YYYY-MM-DD):", todayISO());
        if (dateStr === null) return;
        if (!/^\d{4}-\d{2}-\d{2}$/.test(dateStr.trim())) return toast("Enter the date as YYYY-MM-DD", true);
        const { data: { user } } = await sb.auth.getUser();
        const { error: err2 } = await sb.from("staff_commissions").update({
          paid_at: dateStr.trim(), paid_by: user?.email || null,
        }).eq("id", btn.dataset.markPaid);
        if (err2) return toast(err2.message, true);
        toast("Marked as paid");
        loadCommissions();
      })
    );
    tb.querySelectorAll("[data-unmark-paid]").forEach((btn) =>
      btn.addEventListener("click", async () => {
        if (!confirm("Undo the paid mark on this commission?")) return;
        const { error: err2 } = await sb.from("staff_commissions").update({
          paid_at: null, paid_by: null,
        }).eq("id", btn.dataset.unmarkPaid);
        if (err2) return toast(err2.message, true);
        toast("Paid mark removed");
        loadCommissions();
      })
    );
  }
  function updateCommissionBulkBar() {
    const n = document.querySelectorAll("#commission-table [data-comm-select]:checked").length;
    $("commission-bulk-bar").style.display = n ? "" : "none";
    $("commission-bulk-count").textContent = `${n} selected`;
    renderCommissionTotals();
  }
  // Totals reflect whatever's currently loaded (i.e. every filter above,
  // including the Employee dropdown) -- so picking one employee shows just
  // their total, and leaving it on "All" shows a per-employee breakdown of
  // everything currently on screen. BUT if one or more rows are checked
  // (the bulk-action checkboxes), the total narrows down to just the
  // selected rows instead -- Jamie wants to tick a handful of commissions
  // and immediately see what just those add up to, without it being
  // drowned out by the full filtered total.
  function renderCommissionTotals() {
    const totalsEl = $("commission-totals");
    if (!totalsEl) return;
    const checkedIds = new Set(
      Array.from(document.querySelectorAll("#commission-table [data-comm-select]:checked")).map((cb) => cb.dataset.commSelect)
    );
    const scopeRows = checkedIds.size ? lastCommissionRows.filter((c) => checkedIds.has(String(c.id))) : lastCommissionRows;
    const totalsByEmployee = {};
    scopeRows.forEach((c) => {
      const key = c.staff_name || "(no name)";
      totalsByEmployee[key] = totalsByEmployee[key] || { total: 0, count: 0 };
      totalsByEmployee[key].total += Number(c.commission_amount || 0);
      totalsByEmployee[key].count += 1;
    });
    const grandTotal = scopeRows.reduce((sum, c) => sum + Number(c.commission_amount || 0), 0);
    const perEmployee = Object.entries(totalsByEmployee).sort((a, b) => b[1].total - a[1].total);
    const label = checkedIds.size ? "Total selected" : "Total shown";
    totalsEl.innerHTML = scopeRows.length
      ? `<strong>${label}: ₱ ${fmtMoney(grandTotal)}</strong> (${scopeRows.length} commission${scopeRows.length === 1 ? "" : "s"})` +
        (perEmployee.length > 1 ? " — " + perEmployee.map(([name, v]) => `${escapeHtml(name)}: ₱ ${fmtMoney(v.total)} (${v.count})`).join(", ") : "")
      : "";
  }
  // Bulk-clears a backlog of old commission claims (e.g. everything from
  // before this system existed, already actually paid out in real life)
  // in one shot instead of Approve-then-Mark-paid one row at a time:
  // still-pending selected rows get approved, then every selected row
  // without a paid_at gets the chosen date -- so a mixed selection of
  // pending and already-approved-but-unpaid rows both end up
  // Approved + Paid with a single click.
  async function applyCommissionBulk() {
    if (!requireDb()) return;
    const checked = Array.from(document.querySelectorAll("#commission-table [data-comm-select]:checked"));
    if (!checked.length) return toast("Select at least one commission first", true);
    const dateStr = $("commission-bulk-date").value || todayISO();
    if (!confirm(`Approve & mark ${checked.length} commission(s) as paid on ${dateStr}?`)) return;
    const ids = checked.map((cb) => cb.dataset.commSelect);
    const pendingIds = checked.filter((cb) => cb.dataset.commStatus !== "approved").map((cb) => cb.dataset.commSelect);
    const unpaidIds = checked.filter((cb) => cb.dataset.commPaid !== "1").map((cb) => cb.dataset.commSelect);
    $("commission-bulk-apply").disabled = true;
    $("commission-bulk-apply").textContent = "Applying...";
    try {
      const { data: { user } } = await sb.auth.getUser();
      if (pendingIds.length) {
        const { error } = await sb.from("staff_commissions").update({
          status: "approved", approved_at: new Date().toISOString(), approved_by: user?.email || null, needs_review: false,
        }).in("id", pendingIds);
        if (error) return toast(error.message, true);
      }
      if (unpaidIds.length) {
        const { error } = await sb.from("staff_commissions").update({
          paid_at: dateStr, paid_by: user?.email || null,
        }).in("id", unpaidIds);
        if (error) return toast(error.message, true);
      }
      toast(`Approved & marked paid: ${ids.length} commission(s)`);
      loadCommissions();
    } finally {
      $("commission-bulk-apply").disabled = false;
      $("commission-bulk-apply").textContent = "Approve & mark paid — selected";
    }
  }

  // Consolidates ALL of one employee's sales -- not just ones that made it
  // into staff_commissions -- so a mismatch (sale fully paid, but no
  // commission row for it) can be spotted. "Staff" is picked from the
  // Employees list, so placeholder values that sometimes ended up in the
  // Staff field on old sales instead of a real name ("WALK IN", "LIC REPEAT
  // CUSTOMER" / "LIC REPEAT CLIENT", "DENNIS") never show up as a
  // selectable employee here in the first place -- excluded automatically,
  // not by filtering the sale's tradename/customer, which is a different
  // field and shouldn't be touched by this.
  async function loadCommissionReconcile() {
    if (!requireDb()) return;
    await populateEmployeeSelects();
    const employee = $("reconcile-employee").value;
    const from = $("reconcile-from").value;
    const to = $("reconcile-to").value;
    const tb = $("reconcile-table").querySelector("tbody");
    const summary = $("reconcile-summary");
    if (!employee) {
      tb.innerHTML = `<tr class="empty-row"><td colspan="9">Pick an employee above to run this check</td></tr>`;
      summary.textContent = "";
      return;
    }
    // Paged (see fetchAllPages) -- a long-tenured employee's full sales
    // history can pass 1000 rows, and this reconciliation exists
    // specifically to catch mismatches, so it can't silently stop early.
    const buildQ = (from_, to_) => {
      // Was missing .is("deleted_at", null) -- a trashed sale could show
      // up here as "no commission record" even though it was correctly
      // never commissioned (it was deleted). Same bug as Daily Sales/
      // Dashboard recent sales/Receivables.
      let q = sb.from("v_sales_status").select("*")
        .ilike("reference_person", employee)
        .eq("is_walkin", false)
        .is("deleted_at", null)
        .order("trx_date", { ascending: false });
      if (from) q = q.gte("trx_date", from);
      if (to) q = q.lte("trx_date", to);
      return q.range(from_, to_);
    };
    const { data: sales, error } = await fetchAllPages(buildQ);
    if (error) return toast(error.message, true);
    const rows = sales || [];
    const saleIds = rows.map((s) => s.id);
    const commBySale = {};
    if (saleIds.length) {
      // Also paged, same reasoning: one commission per sale, so this can
      // pass 1000 rows exactly when `sales` did above.
      const { data: comms, error: commErr } = await fetchAllPages((from_, to_) =>
        sb.from("staff_commissions").select("*").in("sale_id", saleIds).range(from_, to_)
      );
      if (commErr) return toast(commErr.message, true);
      (comms || []).forEach((c) => (commBySale[c.sale_id] = c));
    }
    let claimed = 0, missing = 0, notYet = 0;
    tb.innerHTML = rows.length
      ? rows.map((s) => {
          const c = commBySale[s.id];
          let commHtml, commAmount;
          if (c) {
            claimed++;
            commAmount = c.commission_amount;
            commHtml = c.paid_at ? `<span class="badge good">Paid ${fmtDate(c.paid_at)}</span>`
              : c.status === "approved" ? `<span class="badge warn">Approved, unpaid</span>`
              : `<span class="badge warn">Pending approval</span>`;
          } else if (s.status === "FULLY PAID") {
            missing++;
            commAmount = Number(s.total_amount || 0) * 0.10;
            commHtml = `<span class="badge bad">No commission record</span>`;
          } else {
            notYet++;
            commAmount = Number(s.total_amount || 0) * 0.10;
            commHtml = `<span class="badge neutral">Not fully paid yet</span>`;
          }
          return `<tr>
              <td>${fmtDate(s.trx_date)}</td><td>${escapeHtml(entityLabel(s.business_entity))}</td>
              <td>${escapeHtml(s.tradename)}</td><td>${escapeHtml(s.invoice_no || "")}</td>
              <td class="num">₱ ${fmtMoney(s.total_amount)}</td><td class="num">₱ ${fmtMoney(s.amount_received)}</td>
              <td>${statusBadge(s.status)}</td><td class="num">₱ ${fmtMoney(commAmount)}</td>
              <td>${commHtml}</td>
            </tr>`;
        }).join("")
      : `<tr class="empty-row"><td colspan="9">No qualifying sales found for this employee in this period</td></tr>`;
    summary.textContent = rows.length
      ? `${rows.length} qualifying sale(s) for ${employee} — ${claimed} with a commission record, ${missing} fully paid but missing one, ${notYet} not fully paid yet.`
      : "";
  }

  /* =====================================================================
     STAFF (manage who shows up in the Staff dropdown)
     ===================================================================== */
  // Renaming an employee now relinks their whole history, not just how
  // their name displays going forward: every Daily Sales row, Commission
  // row, and Petty Cash Voucher currently filed under their OLD name gets
  // updated to the new one. Matched by an EXACT name match only (not
  // ILIKE/partial) -- a mixed/compound value like "DENNIS/JESLIE" or
  // "DENNIS C/O SIR RANEL" is left alone, since it isn't actually the same
  // value as the plain old name. Runs as three independent updates (not
  // dependent on each other or on the `sales` trigger that keeps
  // staff_commissions in sync) so it still gets an already-Approved or
  // -Paid commission row right, which that trigger, on its own, would skip
  // once the sale has actually been renamed elsewhere (it fires an
  // UPDATE.trigger on sales but only touches staff_name for still-'pending'
  // rows unless the amount also changed).
  async function renameStaffEverywhere(oldName, newName) {
    const [salesRes, commRes, pettyRes] = await Promise.all([
      sb.from("sales").update({ reference_person: newName }).eq("reference_person", oldName).select("id"),
      sb.from("staff_commissions").update({ staff_name: newName }).eq("staff_name", oldName).select("id"),
      sb.from("petty_cash_vouchers").update({ staff_name: newName }).eq("staff_name", oldName).select("id"),
    ]);
    [salesRes, commRes, pettyRes].forEach((r) => {
      if (r.error) toast("Employee renamed, but relinking some old records failed: " + r.error.message, true);
    });
    return {
      sales: salesRes.data ? salesRes.data.length : 0,
      commissions: commRes.data ? commRes.data.length : 0,
      pettyCash: pettyRes.data ? pettyRes.data.length : 0,
    };
  }
  function initStaffForm() {
    $("staff-form").addEventListener("submit", async (e) => {
      e.preventDefault();
      if (!requireDb()) return;
      const id = $("staff-id").value;
      const oldName = $("staff-old-name").value;
      const name = $("staff-name").value.trim();
      if (!name) return;
      let error;
      if (id) ({ error } = await sb.from("staff").update({ name }).eq("id", id));
      else ({ error } = await sb.from("staff").insert({ name }));
      if (error) return toast(error.message, true);
      let msg = id ? "Employee renamed" : "Employee added";
      if (id && oldName && oldName !== name) {
        const counts = await renameStaffEverywhere(oldName, name);
        msg += ` — relinked ${counts.sales} sale(s), ${counts.commissions} commission(s), ${counts.pettyCash} petty cash voucher(s)`;
      }
      toast(msg);
      resetStaffForm();
      loadStaff();
      refreshDatalists();
      populateEmployeeSelects(true);
    });
    $("staff-cancel-edit").addEventListener("click", resetStaffForm);
  }
  function resetStaffForm() {
    $("staff-form").reset();
    $("staff-id").value = "";
    $("staff-old-name").value = "";
    $("staff-form-title").textContent = "Add employee";
    $("staff-submit").textContent = "Add employee";
    $("staff-cancel-edit").style.display = "none";
  }
  function editStaff(r) {
    if (!r) return;
    $("staff-id").value = r.id;
    $("staff-old-name").value = r.name;
    $("staff-name").value = r.name;
    $("staff-form-title").textContent = "Rename employee";
    $("staff-submit").textContent = "Save name";
    $("staff-cancel-edit").style.display = "inline-block";
    window.scrollTo({ top: 0, behavior: "smooth" });
  }
  async function loadStaff() {
    if (!requireDb()) return;
    const { data: rows, error } = await sb.from("staff").select("*").order("name");
    if (error) return toast(error.message, true);
    const tb = $("staff-table").querySelector("tbody");
    tb.innerHTML = (rows || []).length
      ? rows.map((r) => `<tr>
          <td>${escapeHtml(r.name)}</td>
          <td><span class="badge ${r.active ? "good" : "neutral"}">${r.active ? "ACTIVE" : "INACTIVE"}</span></td>
          <td class="row-actions">
            <button class="btn small" data-edit-staff="${r.id}">Edit</button>
            <button class="btn small" data-toggle-staff="${r.id}" data-active="${r.active}">${r.active ? "Deactivate" : "Reactivate"}</button>
            <button class="btn small danger" data-del-staff="${r.id}">Delete</button>
          </td>
        </tr>`).join("")
      : `<tr class="empty-row"><td colspan="3">No employees added yet</td></tr>`;
    tb.querySelectorAll("[data-edit-staff]").forEach((btn) =>
      btn.addEventListener("click", () => editStaff(rows.find((r) => String(r.id) === btn.dataset.editStaff)))
    );
    tb.querySelectorAll("[data-toggle-staff]").forEach((btn) =>
      btn.addEventListener("click", async () => {
        if (!requireDb()) return;
        const id = btn.dataset.toggleStaff;
        const nowActive = btn.dataset.active !== "true";
        const { error } = await sb.from("staff").update({ active: nowActive }).eq("id", id);
        if (error) return toast(error.message, true);
        toast(nowActive ? "Employee reactivated" : "Employee deactivated");
        loadStaff();
        refreshDatalists();
        populateEmployeeSelects(true);
      })
    );
    tb.querySelectorAll("[data-del-staff]").forEach((btn) =>
      btn.addEventListener("click", () => deleteRow("staff", btn.dataset.delStaff, () => { loadStaff(); refreshDatalists(); }))
    );
  }

  // ---------------------------------------------------------------------
  // Clean up 2026 employee names: 2026 Sales and Petty Cash Vouchers can
  // both carry an employee name that's a typo/case/spacing variant of the
  // real employee name (entered before the Employees tab existed, or just
  // mistyped). This scans both tables for names that AREN'T an exact
  // match to any employee, suggests the closest employee by a normalized
  // (trim+upper) comparison, and lets Jamie confirm each one before
  // anything is changed. Applying a row renames it everywhere it was
  // found -- Sales, that sale's Commission record, and Petty Cash
  // Vouchers -- same relinking the Employees-tab rename does, just
  // scoped to this year and starting from whatever's actually recorded
  // instead of an employee record.
  // Set by scanStaffCleanup() each run, from whatever year was picked at
  // scan time -- applyStaffCleanup() reuses these exact bounds so a rename
  // only ever touches the records that were actually shown on screen, even
  // if the Year dropdown gets changed in between.
  let staffCleanupFrom = null;
  let staffCleanupTo = null;
  let staffCleanupRows = []; // [{ recorded, count, employees: [names] }]
  function initStaffCleanup() {
    $("staffcleanup-scan").addEventListener("click", scanStaffCleanup);
    $("staffcleanup-apply").addEventListener("click", applyStaffCleanup);
  }
  async function scanStaffCleanup() {
    if (!requireDb()) return;
    const year = $("staffcleanup-year").value;
    staffCleanupFrom = year ? `${year}-01-01` : null;
    staffCleanupTo = year ? `${year}-12-31` : null;
    $("staffcleanup-scan").disabled = true;
    $("staffcleanup-scan").textContent = "Scanning...";
    try {
      // A year like 2025 alone has 3000+ sales rows -- well past Supabase's
      // 1000-row-per-request cap -- so this has to page through with
      // .range() (fetchAllPages) rather than fire one plain, unbounded
      // query, or a scan of a busy year (or "All years") would silently
      // miss most of it and under-report the mismatches to clean up.
      const buildSalesQ = (from, to) => {
        let q = sb.from("sales").select("reference_person").is("deleted_at", null);
        if (staffCleanupFrom) q = q.gte("trx_date", staffCleanupFrom).lte("trx_date", staffCleanupTo);
        return q.range(from, to);
      };
      const buildPettyQ = (from, to) => {
        let q = sb.from("petty_cash_vouchers").select("staff_name");
        if (staffCleanupFrom) q = q.gte("trx_date", staffCleanupFrom).lte("trx_date", staffCleanupTo);
        return q.range(from, to);
      };
      const [{ data: staffRows, error: staffErr }, { data: saleRows, error: saleErr }, { data: pettyRows, error: pettyErr }] = await Promise.all([
        sb.from("staff").select("name,active").order("name"),
        fetchAllPages(buildSalesQ),
        fetchAllPages(buildPettyQ),
      ]);
      if (staffErr) return toast(staffErr.message, true);
      if (saleErr) return toast(saleErr.message, true);
      if (pettyErr) return toast(pettyErr.message, true);
      const employees = (staffRows || []).map((s) => ({ name: s.name, active: s.active }));
      const employeeNames = new Set(employees.map((e) => e.name));
      const norm = (s) => (s || "").trim().toUpperCase().replace(/\s+/g, " ");

      const counts = {}; // { [recordedName]: { sales: n, petty: n } }
      const bump = (v, key) => {
        v = (v || "").trim();
        if (!v || isNonEmployeeStaffPlaceholder(v)) return;
        if (employeeNames.has(v)) return; // already an exact match -- nothing to clean up
        counts[v] = counts[v] || { sales: 0, petty: 0 };
        counts[v][key] += 1;
      };
      (saleRows || []).forEach((r) => bump(r.reference_person, "sales"));
      (pettyRows || []).forEach((r) => bump(r.staff_name, "petty"));

      staffCleanupRows = Object.keys(counts).sort().map((recorded) => {
        const suggestion = employees.find((e) => norm(e.name) === norm(recorded));
        return { recorded, salesCount: counts[recorded].sales, pettyCount: counts[recorded].petty, suggested: suggestion ? suggestion.name : "" };
      });

      const tb = $("staffcleanup-table").querySelector("tbody");
      $("staffcleanup-wrap").style.display = "";
      $("staffcleanup-apply-wrap").style.display = staffCleanupRows.length ? "" : "none";
      tb.innerHTML = staffCleanupRows.length
        ? staffCleanupRows.map((row, i) => `<tr>
            <td>${escapeHtml(row.recorded)}</td>
            <td class="num">${row.salesCount || ""}</td>
            <td class="num">${row.pettyCount || ""}</td>
            <td><select data-cleanup-target="${i}">
              <option value="">Skip / leave as is</option>
              ${employees.map((e) => `<option value="${escapeHtml(e.name)}" ${e.name === row.suggested ? "selected" : ""}>${escapeHtml(e.name)}${e.active ? "" : " (inactive)"}</option>`).join("")}
            </select></td>
          </tr>`).join("")
        : `<tr class="empty-row"><td colspan="4">Every employee name on a${year ? " " + year : "n all-years"} Sale or Petty Cash Voucher already matches an employee exactly — nothing to clean up</td></tr>`;
      if (!staffCleanupRows.length) toast(`No mismatches found${year ? " in " + year : ""}`);
    } finally {
      $("staffcleanup-scan").disabled = false;
      $("staffcleanup-scan").textContent = "Scan records";
    }
  }
  async function applyStaffCleanup() {
    if (!requireDb()) return;
    const selects = Array.from($("staffcleanup-table").querySelectorAll("[data-cleanup-target]"));
    const jobs = selects
      .map((sel) => ({ row: staffCleanupRows[Number(sel.dataset.cleanupTarget)], target: sel.value }))
      .filter((j) => j.target && j.row);
    if (!jobs.length) return toast("Pick at least one employee to rename to", true);
    $("staffcleanup-apply").disabled = true;
    $("staffcleanup-apply").textContent = "Applying...";
    try {
      let totalSales = 0, totalComm = 0, totalPetty = 0;
      for (const job of jobs) {
        let salesUpdQ = sb.from("sales").update({ reference_person: job.target }).eq("reference_person", job.row.recorded);
        let pettyUpdQ = sb.from("petty_cash_vouchers").update({ staff_name: job.target }).eq("staff_name", job.row.recorded);
        if (staffCleanupFrom) { salesUpdQ = salesUpdQ.gte("trx_date", staffCleanupFrom).lte("trx_date", staffCleanupTo); pettyUpdQ = pettyUpdQ.gte("trx_date", staffCleanupFrom).lte("trx_date", staffCleanupTo); }
        const salesRes = await salesUpdQ.select("id");
        if (salesRes.error) { toast(`Failed to rename "${job.row.recorded}": ${salesRes.error.message}`, true); continue; }
        const saleIds = (salesRes.data || []).map((r) => r.id);
        totalSales += saleIds.length;
        if (saleIds.length) {
          const commRes = await sb.from("staff_commissions").update({ staff_name: job.target })
            .eq("staff_name", job.row.recorded).in("sale_id", saleIds).select("id");
          if (commRes.error) toast(`Renamed sales for "${job.row.recorded}", but relinking commissions failed: ${commRes.error.message}`, true);
          else totalComm += (commRes.data || []).length;
        }
        const pettyRes = await pettyUpdQ.select("id");
        if (pettyRes.error) toast(`Renamed sales for "${job.row.recorded}", but relinking petty cash failed: ${pettyRes.error.message}`, true);
        else totalPetty += (pettyRes.data || []).length;
      }
      toast(`Renamed ${totalSales} 2026 sale(s), ${totalComm} commission(s), ${totalPetty} petty cash voucher(s)`);
      populateEmployeeSelects(true);
      scanStaffCleanup();
    } finally {
      $("staffcleanup-apply").disabled = false;
      $("staffcleanup-apply").textContent = "Apply selected renames";
    }
  }

  /* =====================================================================
     INCOME STATEMENT (Revenue from Issued Invoices, less Expenses)
     ===================================================================== */
  let lastIncStmtExpRows = [];
  function initIncomeStatementForm() {
    const y = new Date().getFullYear();
    $("incstmt-from").value = `${y}-01-01`;
    $("incstmt-to").value = todayISO();
    $("incstmt-apply").addEventListener("click", loadIncomeStatement);
    $("incstmt-entity").addEventListener("change", loadIncomeStatement);
    $("incstmt-ytd").addEventListener("click", () => {
      const yy = new Date().getFullYear();
      $("incstmt-from").value = `${yy}-01-01`;
      $("incstmt-to").value = todayISO();
      loadIncomeStatement();
    });
    $("incstmt-export").addEventListener("click", () => {
      if (!lastIncStmtExpRows.length) return toast("Nothing to export yet — run the report first", true);
      downloadCSV("income_statement_expenses.csv", lastIncStmtExpRows, [
        { label: "Category", key: "category" },
        { label: "Amount", key: "amount" },
      ]);
    });
  }

  async function loadIncomeStatement() {
    if (!requireDb()) return;
    if (!$("incstmt-from").value) $("incstmt-from").value = `${new Date().getFullYear()}-01-01`;
    if (!$("incstmt-to").value) $("incstmt-to").value = todayISO();
    const from = $("incstmt-from").value;
    const to = $("incstmt-to").value;
    const entity = $("incstmt-entity").value;

    let invQuery = sb.from("issued_invoices").select("gross_sales,net_sales,vat,cancelled,month_declared,business_entity").gte("month_declared", from).lte("month_declared", to);
    if (entity) invQuery = invQuery.eq("business_entity", entity);
    // Same scope as the Tax & compliance Expenses Report -- only VAT /
    // Non-VAT expenses (a real BIR receipt). Exempt, "Not a BIR receipt",
    // and anything with no tax type recorded are excluded, so this always
    // matches what Expenses Report shows for the same period/entity.
    let expQuery = sb.from("expenses").select("amount,category,business_entity").gte("trx_date", from).lte("trx_date", to).is("deleted_at", null).in("tax_type", ["VAT", "NVAT"]);
    if (entity) expQuery = expQuery.eq("business_entity", entity);
    // Credit notes reduce revenue for whichever period they were ISSUED in
    // (cn_date), same as v_monthly_summary -- see
    // 36_credit_notes_vat_netting.sql. Filtered by cn_date (not the linked
    // sale's month_declared) so this always matches the Reports tab, which
    // reads the same view.
    let cnQuery = sb.from("credit_notes").select("amount,net_amount,vat_amount,business_entity").gte("cn_date", from).lte("cn_date", to).is("deleted_at", null);
    if (entity) cnQuery = cnQuery.eq("business_entity", entity);
    const [{ data: inv, error: iErr }, { data: exp, error: eErr }, { data: cn, error: cErr }] = await Promise.all([
      invQuery,
      expQuery,
      cnQuery,
    ]);
    if (iErr) return toast(iErr.message, true);
    if (eErr) return toast(eErr.message, true);
    if (cErr) return toast(cErr.message, true);

    const activeInv = (inv || []).filter((r) => !r.cancelled);
    const grossSales = activeInv.reduce((a, r) => a + Number(r.gross_sales || 0), 0) - (cn || []).reduce((a, r) => a + Number(r.amount || 0), 0);
    const vatOnSales = activeInv.reduce((a, r) => a + Number(r.vat || 0), 0) - (cn || []).reduce((a, r) => a + Number(r.vat_amount || 0), 0);
    const netSales = activeInv.reduce((a, r) => {
      const rowNet = r.net_sales != null ? Number(r.net_sales) : Number(r.gross_sales || 0) - Number(r.vat || 0);
      return a + rowNet;
    }, 0) - (cn || []).reduce((a, r) => a + Number(r.net_amount != null ? r.net_amount : r.amount || 0), 0);
    const totalExpenses = (exp || []).reduce((a, r) => a + Number(r.amount || 0), 0);
    const netIncome = netSales - totalExpenses;

    function card(label, value, cls) {
      return `<div class="stat-card"><div class="label">${label}</div><div class="value ${cls}">₱ ${value}</div></div>`;
    }
    $("incstmt-cards").innerHTML = [
      card("Net sales (revenue)", fmtMoney(netSales), "good"),
      card("Total expenses", fmtMoney(totalExpenses), "bad"),
      card("Net income", fmtMoney(netIncome), netIncome >= 0 ? "good" : "bad"),
    ].join("");

    const rtb = $("incstmt-revenue-table").querySelector("tbody");
    rtb.innerHTML = `
      <tr><td>Gross sales</td><td class="num">₱ ${fmtMoney(grossSales)}</td></tr>
      <tr><td>Less: VAT on sales</td><td class="num">(₱ ${fmtMoney(vatOnSales)})</td></tr>
      <tr><td><strong>Net sales</strong></td><td class="num"><strong>₱ ${fmtMoney(netSales)}</strong></td></tr>
    `;

    const cats = {};
    (exp || []).forEach((r) => {
      const c = r.category || "(uncategorized)";
      cats[c] = (cats[c] || 0) + Number(r.amount || 0);
    });
    const catNames = Object.keys(cats).sort((a, b) => cats[b] - cats[a]);
    lastIncStmtExpRows = catNames.map((c) => ({ category: c, amount: cats[c] }));
    const etb = $("incstmt-expenses-table").querySelector("tbody");
    etb.innerHTML =
      (catNames.length
        ? catNames.map((c) => `<tr><td>${escapeHtml(c)}</td><td class="num">₱ ${fmtMoney(cats[c])}</td></tr>`).join("")
        : `<tr class="empty-row"><td colspan="2">No expenses in this period</td></tr>`) +
      `<tr><td><strong>Total expenses</strong></td><td class="num"><strong>₱ ${fmtMoney(totalExpenses)}</strong></td></tr>`;
  }

  /* =====================================================================
     REPORTS
     ===================================================================== */
  // A month's VAT belongs to a BIR quarter (Q1 Jan-Mar, Q2 Apr-Jun, Q3
  // Jul-Sep, Q4 Oct-Dec). "Filed" here means an admin actually closed that
  // quarter for an entity in Audit & Integrity -> Filing periods (the
  // period_closures table -- that's also what locks the period against
  // further edits, so it's the real record of "this was filed with BIR",
  // not a guess). Since this table isn't split by entity, a quarter only
  // reads as fully "Filed" once BOTH entities are closed for it; closing
  // just one shows as a partial so it's obvious one entity still needs it.
  // If the quarter is already in the past and neither entity has been
  // closed, that's flagged (not silently shown as "Filed").
  function quarterFilingStatus(monthStr, closures, forEntity) {
    const [y, m] = monthStr.slice(0, 7).split("-").map(Number);
    const rowQ = Math.ceil(m / 3);
    const periodLabel = `${y}-Q${rowQ}`;
    const closedEntities = new Set((closures || []).filter((c) => c.period_label === periodLabel).map((c) => c.business_entity));
    // With a specific entity (the normal case now that the summary is one
    // row per entity), only that entity's closure matters -- simple
    // open/closed, no "-- Sole Prop only" hedging needed since the row
    // itself is already scoped to one entity.
    if (forEntity && forEntity !== "UNSPECIFIED") {
      const closed = closedEntities.has(forEntity);
      if (closed) return { label: "Filed", cls: "good" };
      const now = new Date();
      const curY = now.getFullYear();
      const curQ = Math.ceil((now.getMonth() + 1) / 3);
      if (y < curY || (y === curY && rowQ < curQ)) return { label: "Not marked as filed", cls: "bad" };
      if (y === curY && rowQ === curQ) return { label: `Pending Q${curQ} ${curY} filing`, cls: "warn" };
      return { label: "Not yet due", cls: "neutral" };
    }
    // No entity given (legacy/blended callers) -- old combined behavior.
    const spClosed = closedEntities.has("SOLE PROPRIETORSHIP");
    const corpClosed = closedEntities.has("CORPORATION");
    if (spClosed && corpClosed) return { label: "Filed", cls: "good" };
    if (spClosed || corpClosed) return { label: `Filed — ${spClosed ? "Sole Prop" : "Corp"} only`, cls: "warn" };
    const now = new Date();
    const curY = now.getFullYear();
    const curQ = Math.ceil((now.getMonth() + 1) / 3);
    if (y < curY || (y === curY && rowQ < curQ)) return { label: "Not marked as filed", cls: "bad" };
    if (y === curY && rowQ === curQ) return { label: `Pending Q${curQ} ${curY} filing`, cls: "warn" };
    return { label: "Not yet due", cls: "neutral" };
  }
  let lastSummaryRows = [];
  let lastClosuresForReports = [];
  let reportsWired = false;
  async function loadReports() {
    if (!requireDb()) return;
    if (!reportsWired) {
      reportsWired = true;
      $("reports-f-apply").addEventListener("click", loadReports);
      $("reports-f-year").addEventListener("change", loadReports);
      $("reports-f-quarter").addEventListener("change", loadReports);
      $("reports-f-search").addEventListener("keydown", (e) => {
        if (e.key === "Enter") { e.preventDefault(); loadReports(); }
      });
      $("reports-f-entity").addEventListener("change", loadReports);
      $("reports-f-clear").addEventListener("click", () => {
        $("reports-f-year").value = "";
        $("reports-f-quarter").value = "";
        $("reports-f-entity").value = "";
        $("reports-f-search").value = "";
        loadReports();
      });
      $("reports-hist-f-apply").addEventListener("click", loadReports);
      $("reports-hist-f-year").addEventListener("change", loadReports);
      $("reports-hist-f-search").addEventListener("keydown", (e) => {
        if (e.key === "Enter") { e.preventDefault(); loadReports(); }
      });
      $("reports-hist-f-clear").addEventListener("click", () => {
        $("reports-hist-f-year").value = "";
        $("reports-hist-f-search").value = "";
        loadReports();
      });
    }
    const [{ data: sales }, { data: exp }, { data: closures }] = await Promise.all([
      sb.from("v_monthly_summary").select("*"),
      sb.from("v_monthly_expenses").select("*"),
      sb.from("period_closures").select("business_entity,period_label"),
    ]);
    // Keyed by month + entity together (not just month) -- v_monthly_summary
    // and v_monthly_expenses are both now one row per entity per month (see
    // 38_monthly_summary_per_entity.sql), so a Sole Prop sales row must only
    // ever merge with a Sole Prop expenses row for that same month, never
    // with Corporation's.
    const byMonth = {};
    const rowKey = (r) => `${r.month}|${r.business_entity || "UNSPECIFIED"}`;
    (sales || []).forEach((s) => (byMonth[rowKey(s)] = { ...byMonth[rowKey(s)], ...s }));
    (exp || []).forEach((e) => (byMonth[rowKey(e)] = { ...byMonth[rowKey(e)], ...e }));
    let rows = Object.values(byMonth).sort((a, b) => {
      const cmp = b.month.localeCompare(a.month);
      return cmp !== 0 ? cmp : entityLabel(a.business_entity).localeCompare(entityLabel(b.business_entity));
    });

    const summaryYear = $("reports-f-year").value.trim();
    const summaryQuarter = $("reports-f-quarter").value.trim();
    const summaryEntity = $("reports-f-entity").value.trim();
    const summarySearch = $("reports-f-search").value.trim().toLowerCase();
    if (summaryYear) rows = rows.filter((r) => r.month.slice(0, 4) === summaryYear);
    if (summaryQuarter) rows = rows.filter((r) => Math.ceil(Number(r.month.slice(5, 7)) / 3) === Number(summaryQuarter));
    if (summaryEntity) rows = rows.filter((r) => r.business_entity === summaryEntity);
    if (summarySearch) rows = rows.filter((r) => fmtMonth(r.month.slice(0, 7)).toLowerCase().includes(summarySearch) || r.month.includes(summarySearch));
    lastSummaryRows = rows;
    lastClosuresForReports = closures || [];

    const tb = $("reports-summary-table").querySelector("tbody");
    tb.innerHTML = rows.length
      ? rows.map((r) => {
          const net = Number(r.net_sales || 0) - Number(r.total_expenses || 0);
          const fs = quarterFilingStatus(r.month, closures, r.business_entity);
          return `<tr>
            <td>${fmtMonth(r.month.slice(0, 7))}</td>
            <td>${r.business_entity === "UNSPECIFIED" ? '<span class="badge warn">No entity set</span>' : escapeHtml(entityLabel(r.business_entity))}</td>
            <td class="num">₱ ${fmtMoney(r.gross_sales)}</td>
            <td class="num">₱ ${fmtMoney(r.net_sales)}</td><td class="num">₱ ${fmtMoney(r.vat_on_sales)}</td>
            <td class="num">₱ ${fmtMoney(r.withholding_tax_on_sales)}</td><td class="num">₱ ${fmtMoney(r.vat_expenses)}</td>
            <td class="num">₱ ${fmtMoney(r.non_vat_expenses)}</td><td class="num">₱ ${fmtMoney(r.total_expenses)}</td>
            <td class="num">₱ ${fmtMoney(net)}</td>
            <td><button type="button" class="badge ${fs.cls}" style="border:none;cursor:pointer;" data-goto-filing="1" title="Manage in Audit & Integrity → Filing periods">${fs.label}</button></td>
          </tr>`;
        }).join("") + (rows.length > 1
          ? (() => {
              // One subtotal row per entity present in what's currently shown,
              // instead of one blended grand total -- summing a VAT-registered
              // entity's VAT with a Non-VAT entity's ₱0 VAT into a single
              // number was never something you could actually file, so a
              // combined TOTAL row doesn't mean anything here either.
              const entities = Array.from(new Set(rows.map((r) => r.business_entity)));
              return entities.map((ent) => {
                const entRows = rows.filter((r) => r.business_entity === ent);
                const sum = (key) => entRows.reduce((a, r) => a + Number(r[key] || 0), 0);
                const totalNet = sum("net_sales") - sum("total_expenses");
                const label = ent === "UNSPECIFIED" ? "No entity set" : entityLabel(ent);
                return `<tr style="font-weight:650;">
                  <td>TOTAL — ${escapeHtml(label)}</td>
                  <td>(${entRows.length} month${entRows.length === 1 ? "" : "s"})</td>
                  <td class="num">₱ ${fmtMoney(sum("gross_sales"))}</td>
                  <td class="num">₱ ${fmtMoney(sum("net_sales"))}</td>
                  <td class="num">₱ ${fmtMoney(sum("vat_on_sales"))}</td>
                  <td class="num">₱ ${fmtMoney(sum("withholding_tax_on_sales"))}</td>
                  <td class="num">₱ ${fmtMoney(sum("vat_expenses"))}</td>
                  <td class="num">₱ ${fmtMoney(sum("non_vat_expenses"))}</td>
                  <td class="num">₱ ${fmtMoney(sum("total_expenses"))}</td>
                  <td class="num">₱ ${fmtMoney(totalNet)}</td>
                  <td></td>
                </tr>`;
              }).join("");
            })()
          : "")
      : `<tr class="empty-row"><td colspan="11">Log some issued invoices and expenses to see the summary</td></tr>`;
    tb.querySelectorAll("[data-goto-filing]").forEach((btn) => btn.addEventListener("click", () => showView("audit")));

    let histQuery = sb.from("declarations_history").select("*").order("year", { ascending: false }).order("month", { ascending: false });
    const histYear = $("reports-hist-f-year").value.trim();
    const histSearch = $("reports-hist-f-search").value.trim();
    if (histYear) histQuery = histQuery.eq("year", Number(histYear));
    if (histSearch) histQuery = histQuery.ilike("name", `%${histSearch}%`);
    const { data: hist, error } = await histQuery.limit(500);
    if (!error) {
      const htb = $("reports-history-table").querySelector("tbody");
      htb.innerHTML = (hist || []).length
        ? hist.map((r) => `<tr>
            <td>${r.year || ""}</td><td>${r.month ? fmtMonth(r.month.slice(0, 7)) : ""}</td>
            <td class="num">₱ ${fmtMoney(r.gross_sales)}</td><td class="num">₱ ${fmtMoney(r.net_sales)}</td>
            <td class="num">₱ ${fmtMoney(r.gross_expenses)}</td><td class="num">₱ ${fmtMoney(r.net_expenses)}</td>
          </tr>`).join("")
        : `<tr class="empty-row"><td colspan="6">No historical archive imported</td></tr>`;
    }
  }
  $("reports-export").addEventListener("click", () => {
    if (!lastSummaryRows.length) return toast("Nothing to export yet", true);
    downloadCSV("monthly_vat_summary.csv", lastSummaryRows, [
      { label: "Month", key: "month" },
      { label: "Entity", get: (r) => r.business_entity === "UNSPECIFIED" ? "No entity set" : entityLabel(r.business_entity) },
      { label: "Gross Sales", key: "gross_sales" }, { label: "Net Sales", key: "net_sales" },
      { label: "VAT on Sales", key: "vat_on_sales" }, { label: "WTax on Sales", key: "withholding_tax_on_sales" },
      { label: "VAT Expenses", key: "vat_expenses" }, { label: "Non-VAT Expenses", key: "non_vat_expenses" }, { label: "Total Expenses", key: "total_expenses" },
      { label: "Filing Status", get: (r) => quarterFilingStatus(r.month, lastClosuresForReports, r.business_entity).label },
    ]);
  });

  /* =====================================================================
     AUDIT & INTEGRITY (filing-period locks, deleted-record trash, change log)
     ===================================================================== */
  function initAuditView() {
    $("closure-year").value = new Date().getFullYear();
    $("closure-close").addEventListener("click", closeQuarter);
    $("datacheck-run").addEventListener("click", loadDataChecks);
    $("audit-f-apply").addEventListener("click", loadAuditLog);
    $("audit-f-clear").addEventListener("click", () => {
      $("audit-f-table").value = "";
      $("audit-f-action").value = "";
      $("audit-f-search").value = "";
      loadAuditLog();
    });
  }
  // Data checks over EXISTING sales (the live warnings on the Log-a-sale form
  // only cover new entries). Flags: (1) one BIR receipt no. used by different
  // invoices, (2) the Total changing between payments of one Xero invoice --
  // every payment of an invoice should carry the full invoice amount,
  // (3) an invoice paid more than its total, (4) the same receipt no. twice
  // in the Sales Report.
  async function loadDataChecks() {
    const yearEl = $("datacheck-year");
    const year = Number(yearEl.value) || new Date().getFullYear();
    yearEl.value = year;
    $("datacheck-summary").textContent = "Checking…";
    const since = `${year - 1}-01-01`;
    const [salesRes, repRes] = await Promise.all([
      fetchAllPages((a, b) => sb.from("sales")
        .select("id,trx_date,tradename,total_amount,amount_received,invoice_no,bir_receipt_no,business_entity,remarks")
        .is("deleted_at", null).gte("trx_date", since).order("trx_date").order("id").range(a, b)),
      fetchAllPages((a, b) => sb.from("issued_invoices")
        .select("id,sale_id,invoice_date,invoice_no,customer_name,gross_sales,business_entity,cancelled")
        .gte("invoice_date", since).order("invoice_date").order("id").range(a, b)),
    ]);
    if (salesRes.error) { $("datacheck-summary").textContent = ""; return toast(salesRes.error.message, true); }
    if (repRes.error) { $("datacheck-summary").textContent = ""; return toast(repRes.error.message, true); }
    const sales = salesRes.data || [], report = repRes.data || [];
    const yr = String(year);
    const inYear = (rows, key) => rows.some((r) => String(r[key] || "").startsWith(yr));
    const normInv = (v) => String(v || "").trim().replace(/\s+/g, " ").toUpperCase();
    const normRc = (v) => String(v || "").trim().replace(/\.0+$/, "");
    const entOf = (v) => v || "SOLE PROPRIETORSHIP";
    const entShort = (v) => (entOf(v) === "CORPORATION" ? "Corp" : "Sole Prop");
    const money = (n) => "₱ " + fmtMoney(n);
    const groupBy = (rows, keyFn) => {
      const m = new Map();
      rows.forEach((r) => { const k = keyFn(r); if (k == null) return; (m.get(k) || m.set(k, []).get(k)).push(r); });
      return m;
    };

    // (1) one receipt no., different invoices
    const dupReceipts = [], combinedOk = [];
    const sharedSaleIds = new Set(sales.filter((r) => hasSharedTag(r.remarks)).map((r) => String(r.id)));
    groupBy(sales, (r) => (normRc(r.bir_receipt_no) ? entOf(r.business_entity) + "|" + normRc(r.bir_receipt_no) : null)).forEach((rows, k) => {
      const invs = new Set(rows.map((r) => normInv(r.invoice_no) || "#" + r.id));
      if (invs.size > 1 && rows.every((r) => hasSharedTag(r.remarks))) {
        if (inYear(rows, "trx_date")) combinedOk.push({ ref: "BIR receipt " + k.split("|")[1] + " (" + entShort(rows[0].business_entity) + ")", rows });
        return;
      }
      if (invs.size > 1 && inYear(rows, "trx_date")) dupReceipts.push({ ref: "BIR receipt " + k.split("|")[1] + " (" + entShort(rows[0].business_entity) + ")", rows });
    });
    // (4) same receipt twice in the Sales Report
    const dupReport = [];
    groupBy(report.filter((r) => !r.cancelled), (r) => (normRc(r.invoice_no) ? entOf(r.business_entity) + "|" + normRc(r.invoice_no) : null)).forEach((rows, k) => {
      if (rows.length > 1 && rows.every((r) => r.sale_id && sharedSaleIds.has(String(r.sale_id)))) return;
      if (rows.length > 1 && inYear(rows, "invoice_date")) dupReport.push({ ref: "Sales Report receipt " + k.split("|")[1] + " (" + entShort(rows[0].business_entity) + ")", rows });
    });
    // (2) + (3) invoice groups
    const badTotals = [], overpaid = [];
    groupBy(sales, (r) => (normInv(r.invoice_no) ? entOf(r.business_entity) + "|" + normInv(r.invoice_no) : null)).forEach((rows, k) => {
      if (rows.length < 2 || !inYear(rows, "trx_date")) return;
      const label = "Xero invoice " + k.split("|")[1] + " (" + entShort(rows[0].business_entity) + ")";
      const totals = new Set(rows.map((r) => Number(r.total_amount || 0).toFixed(2)));
      if (totals.size > 1) badTotals.push({ ref: label, rows });
      const base = Number(rows[0].total_amount || 0);
      const paid = rows.reduce((t, r) => t + Number(r.amount_received || 0), 0);
      if (totals.size === 1 && paid > base + 0.01) overpaid.push({ ref: label, rows, note: `Paid ${money(paid)} vs total ${money(base)}` });
    });

    const salesTable = (rows) => `<div class="table-wrap"><table class="data"><thead><tr><th>Date</th><th>Customer</th><th>Xero invoice</th><th>BIR receipt</th><th class="num">Total</th><th class="num">Received</th></tr></thead><tbody>${
      rows.map((r) => `<tr><td>${fmtDate(r.trx_date)}</td><td>${escapeHtml(r.tradename || "")}</td><td>${escapeHtml(r.invoice_no || "")}</td><td>${escapeHtml(normRc(r.bir_receipt_no))}</td><td class="num">${money(r.total_amount)}</td><td class="num">${money(r.amount_received)}</td></tr>`).join("")
    }</tbody></table></div>`;
    const reportTable = (rows) => `<div class="table-wrap"><table class="data"><thead><tr><th>Date</th><th>Customer</th><th>BIR receipt</th><th class="num">Gross</th><th>Linked to a sale?</th></tr></thead><tbody>${
      rows.map((r) => `<tr><td>${fmtDate(r.invoice_date)}</td><td>${escapeHtml(r.customer_name || "")}</td><td>${escapeHtml(normRc(r.invoice_no))}</td><td class="num">${money(r.gross_sales)}</td><td>${r.sale_id ? "Yes" : "No (old import)"}</td></tr>`).join("")
    }</tbody></table></div>`;
    const section = (title, help, items, tableFn) => `<h3 style="margin:14px 0 4px;">${title} <span class="hint">(${items.length})</span></h3>
      <p class="hint" style="margin:0 0 6px;">${help}</p>` + (items.length
      ? items.map((g) => `<div style="margin-bottom:10px;"><strong>${escapeHtml(g.ref)}</strong>${g.note ? ` <span class="hint">— ${escapeHtml(g.note)}</span>` : ""}${tableFn(g.rows)}</div>`).join("")
      : `<p class="hint" style="margin:0 0 6px;">✓ Nothing found.</p>`);

    $("datacheck-results").innerHTML =
      section("Same BIR receipt no. on different invoices", "One BIR receipt belongs to one sale. Find the real receipt no. and fix the wrong row in Sales Search. If one payment really covers these invoices, edit each of them and tick “One payment / one BIR receipt covers 2 or more Xero invoices”.", dupReceipts, salesTable) +
      (combinedOk.length ? `<p class="hint" style="margin:0 0 6px;">✓ ${combinedOk.length} combined receipt(s) you marked as one payment for several invoices: ${combinedOk.map((g) => escapeHtml(g.ref)).join(", ")}.</p>` : "") +
      section("Total changes between payments of one invoice", "Every payment of the same Xero invoice should show the full invoice amount as Total; only “Received” differs. Fix the row with the wrong Total.", badTotals, salesTable) +
      section("Paid more than the invoice total", "Total received across the payments is higher than the invoice Total.", overpaid, salesTable) +
      section("Same receipt twice in the Sales Report", "Two live Sales Report rows carry the same BIR receipt no. (often an old import beside a synced row).", dupReport, reportTable);
    const n = dupReceipts.length + badTotals.length + overpaid.length + dupReport.length;
    $("datacheck-summary").textContent = n
      ? `${n} item(s) to review for ${year} — ${dupReceipts.length} duplicate receipt(s), ${badTotals.length} changing total(s), ${overpaid.length} overpaid, ${dupReport.length} duplicate in Sales Report.`
      : `No problems found for ${year}.`;
  }
  async function loadAuditView() {
    if (!requireDb()) return;
    await Promise.all([loadClosures(), loadTrash(), loadCreditNotesRegister(), loadAuditLog(), loadDataChecks()]);
  }
  function initCreditNotesRegister() {
    $("cnreg-f-apply").addEventListener("click", loadCreditNotesRegister);
    ["cnreg-f-entity", "cnreg-f-from", "cnreg-f-to"].forEach((id) => $(id).addEventListener("change", loadCreditNotesRegister));
    $("cnreg-f-clear").addEventListener("click", () => {
      $("cnreg-f-entity").value = "";
      $("cnreg-f-from").value = "";
      $("cnreg-f-to").value = "";
      loadCreditNotesRegister();
    });
  }
  // Register of every Credit Note issued (see credit_notes / 35_credit_notes.sql,
  // BIR RMC No. 98-2026) -- the audit-facing list of every decrease recorded
  // against an already-issued invoice, kept separate from that invoice's own
  // (untouched) figures in Sales/Sales Search.
  async function loadCreditNotesRegister() {
    if (!requireDb()) return;
    const entity = $("cnreg-f-entity").value;
    const from = $("cnreg-f-from").value;
    const to = $("cnreg-f-to").value;
    const buildQ = (from_, to_) => {
      let q = sb.from("credit_notes").select("*, sales(tradename, invoice_no)").is("deleted_at", null).order("cn_date", { ascending: false });
      if (entity) q = q.eq("business_entity", entity);
      if (from) q = q.gte("cn_date", from);
      if (to) q = q.lte("cn_date", to);
      return q.range(from_, to_);
    };
    const { data, error } = await fetchAllPages(buildQ);
    if (error) return toast(error.message, true);
    const tb = $("creditnotes-table").querySelector("tbody");
    tb.innerHTML = (data || []).length
      ? data.map((c) => `<tr>
          <td>${fmtDate(c.cn_date)}</td><td>${escapeHtml(entityLabel(c.business_entity))}</td>
          <td>${escapeHtml(c.sales?.invoice_no || "")}</td><td>${escapeHtml(c.sales?.tradename || "")}</td>
          <td>${escapeHtml(c.cn_number || "")}</td>
          <td class="num">₱ ${fmtMoney(c.amount)}</td>
          <td>${escapeHtml(c.reason || "")}</td><td>${escapeHtml(c.created_by || "")}</td>
          <td class="row-actions">${currentRole === "admin" ? `<button class="btn small danger" data-void-cn="${c.id}">Void</button>` : ""}</td>
        </tr>`).join("")
      : `<tr class="empty-row"><td colspan="9">No credit notes recorded yet</td></tr>`;
    tb.querySelectorAll("[data-void-cn]").forEach((btn) =>
      btn.addEventListener("click", () => softDeleteRow("credit_notes", btn.dataset.voidCn, loadCreditNotesRegister))
    );
  }
  async function closeQuarter() {
    if (!requireDb()) return;
    const entity = $("closure-entity").value;
    const q = Number($("closure-quarter").value);
    const year = Number($("closure-year").value);
    if (!year) return toast("Enter a year", true);
    const pad2 = (n) => String(n).padStart(2, "0");
    const startMonth = (q - 1) * 3 + 1;
    const endMonth = startMonth + 2;
    const lastDay = new Date(year, endMonth, 0).getDate(); // local getter only -- no UTC conversion, so no timezone off-by-one
    const periodLabel = `${year}-Q${q}`;
    const periodStart = `${year}-${pad2(startMonth)}-01`;
    const periodEnd = `${year}-${pad2(endMonth)}-${pad2(lastDay)}`;
    if (!confirm(`Close ${periodLabel} for ${entityLabel(entity)}? After this, only an admin can edit or delete a sale/expense dated ${periodStart} to ${periodEnd}.`)) return;
    const { data: { user } } = await sb.auth.getUser();
    const { error } = await sb.from("period_closures").upsert({
      business_entity: entity, period_label: periodLabel, period_start: periodStart, period_end: periodEnd,
      closed_by: user?.email || null, closed_at: new Date().toISOString(), note: $("closure-note").value.trim() || null,
    }, { onConflict: "business_entity,period_label" });
    if (error) return toast(error.message, true);
    toast(`${periodLabel} closed for ${entityLabel(entity)}`);
    $("closure-note").value = "";
    loadClosures();
  }
  async function loadClosures() {
    const { data, error } = await sb.from("period_closures").select("*").order("period_start", { ascending: false }).limit(200);
    if (error) return toast(error.message, true);
    const tb = $("closures-table").querySelector("tbody");
    tb.innerHTML = (data || []).length
      ? data.map((c) => `<tr>
          <td>${escapeHtml(entityLabel(c.business_entity))}</td><td>${escapeHtml(c.period_label)}</td>
          <td>${escapeHtml(c.closed_by || "")}</td><td>${fmtDate(c.closed_at)}</td><td>${escapeHtml(c.note || "")}</td>
          <td class="row-actions"><button class="btn small danger" data-reopen-period="${c.id}">Reopen</button></td>
        </tr>`).join("")
      : `<tr class="empty-row"><td colspan="6">No periods closed yet</td></tr>`;
    tb.querySelectorAll("[data-reopen-period]").forEach((btn) =>
      btn.addEventListener("click", async () => {
        if (!confirm("Reopen this period? Employees will be able to edit or delete records dated inside it again.")) return;
        const { error: delErr } = await sb.from("period_closures").delete().eq("id", btn.dataset.reopenPeriod);
        if (delErr) return toast(delErr.message, true);
        toast("Period reopened");
        loadClosures();
      })
    );
  }
  async function loadTrash() {
    const [{ data: sales, error: sErr }, { data: exp, error: eErr }] = await Promise.all([
      sb.from("sales").select("id,trx_date,tradename,total_amount,deleted_at,deleted_by,delete_reason").not("deleted_at", "is", null).order("deleted_at", { ascending: false }).limit(300),
      sb.from("expenses").select("id,trx_date,business_name,amount,deleted_at,deleted_by,delete_reason").not("deleted_at", "is", null).order("deleted_at", { ascending: false }).limit(300),
    ]);
    if (sErr) return toast(sErr.message, true);
    if (eErr) return toast(eErr.message, true);
    const rows = [
      ...(sales || []).map((r) => ({ type: "Sale", table: "sales", id: r.id, date: r.trx_date, desc: r.tradename, amount: r.total_amount, deleted_at: r.deleted_at, deleted_by: r.deleted_by, reason: r.delete_reason })),
      ...(exp || []).map((r) => ({ type: "Expense", table: "expenses", id: r.id, date: r.trx_date, desc: r.business_name, amount: r.amount, deleted_at: r.deleted_at, deleted_by: r.deleted_by, reason: r.delete_reason })),
    ].sort((a, b) => (b.deleted_at || "").localeCompare(a.deleted_at || ""));
    const tb = $("trash-table").querySelector("tbody");
    tb.innerHTML = rows.length
      ? rows.map((r) => `<tr>
          <td>${r.type}</td><td>${fmtDate(r.date)}</td><td>${escapeHtml(r.desc || "")}</td>
          <td class="num">₱ ${fmtMoney(r.amount)}</td><td>${escapeHtml(r.deleted_by || "")}</td><td>${escapeHtml(r.reason || "")}</td>
          <td class="row-actions"><button class="btn small accent" data-restore="${r.table}:${r.id}">Restore</button></td>
        </tr>`).join("")
      : `<tr class="empty-row"><td colspan="7">Trash is empty</td></tr>`;
    tb.querySelectorAll("[data-restore]").forEach((btn) =>
      btn.addEventListener("click", async () => {
        const [table, id] = btn.dataset.restore.split(":");
        const { error } = await sb.from(table).update({ deleted_at: null, deleted_by: null, delete_reason: null }).eq("id", id);
        if (error) return toast(error.message, true);
        toast("Restored");
        loadTrash();
      })
    );
  }
  async function loadAuditLog() {
    const table = $("audit-f-table").value;
    const action = $("audit-f-action").value;
    const search = $("audit-f-search").value.trim();
    let q = sb.from("audit_log").select("*").order("changed_at", { ascending: false }).limit(300);
    if (table) q = q.eq("table_name", table);
    if (action) q = q.eq("action", action);
    if (search) q = q.ilike("changed_by", `%${search}%`);
    const { data, error } = await q;
    if (error) return toast(error.message, true);
    const tb = $("audit-table").querySelector("tbody");
    tb.innerHTML = (data || []).length
      ? data.map((a) => {
          const actionCls = a.action === "DELETE" ? "bad" : a.action === "INSERT" ? "good" : "warn";
          return `<tr>
            <td>${fmtDateTime(a.changed_at)}</td><td>${escapeHtml(a.table_name)}</td><td>${a.row_id ?? ""}</td>
            <td><span class="badge ${actionCls}">${a.action}</span></td><td>${escapeHtml(a.changed_by || "")}</td>
            <td>${escapeHtml(a.changed_by_role || "")}</td>
            <td><button class="btn small ghost" data-audit-detail="${a.id}">View</button></td>
          </tr>`;
        }).join("")
      : `<tr class="empty-row"><td colspan="7">No matching changes</td></tr>`;
    tb.querySelectorAll("[data-audit-detail]").forEach((btn) =>
      btn.addEventListener("click", () => {
        const row = data.find((a) => String(a.id) === btn.dataset.auditDetail);
        if (!row) return;
        const diff = summarizeAuditDiff(row.old_data, row.new_data);
        alert(`${row.table_name} #${row.row_id} — ${row.action}\nBy ${row.changed_by} (${row.changed_by_role})\n${fmtDateTime(row.changed_at)}\n\n${diff}`);
      })
    );
  }
  // Show only the fields that actually changed, old -> new, instead of two
  // full JSON blobs -- much faster to spot what actually happened.
  function summarizeAuditDiff(oldData, newData) {
    if (!oldData) return "New record:\n" + Object.entries(newData || {}).filter(([, v]) => v !== null && v !== "").map(([k, v]) => `  ${k}: ${v}`).join("\n");
    if (!newData) return "Deleted record's last known values:\n" + Object.entries(oldData || {}).filter(([, v]) => v !== null && v !== "").map(([k, v]) => `  ${k}: ${v}`).join("\n");
    const lines = [];
    Object.keys(newData).forEach((k) => {
      const before = oldData[k], after = newData[k];
      if (JSON.stringify(before) !== JSON.stringify(after)) lines.push(`  ${k}: ${before ?? "(empty)"} -> ${after ?? "(empty)"}`);
    });
    return lines.length ? lines.join("\n") : "(no field-level changes detected)";
  }

  /* =====================================================================
     BOOT
     ===================================================================== */
  initSalesForm();
  initExpensesForm();
  initPettyCashForm();
  initExpensesImport();
  initExpensesDedupe();
  initBillsForm();
  initInvoicesForm();
  initSalesSearchForm();
  initSalesSearchEditModal();
  initCreditNoteModal();
  initCreditNotesRegister();
  initCashDisbursementForm();
  initExpensesReportForm();
  initWithholdingForm();
  initOpsReportForm();
  initCommissionForm();
  initStaffForm();
  initStaffCleanup();
  initIncomeStatementForm();
  initCashCountForm();
  initAuditView();
  initAuthGate();
})();
