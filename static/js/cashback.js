// ================================================================== CASHBACK
// Monthly cashback for MRTO / ERTO / Solus customers (categories, tiers and
// counted products are set in ⚙ Settings). Tanks bought in a month earn a
// cashback per tank by tier; it is credited on the 1st of the next month and
// taken off each next order as a discount (tanks in the order x the rate per
// tank) until the balance is used up. Unused balance carries over.

const CB_TYPE = {
  EARNED: ["Cashback credited", "green"], ADJUSTMENT: ["Recount", "warn"], APPLIED: ["Used on order", "blue"],
  REVERSAL: ["Given back", "gray"], MANUAL: ["Correction", "warn"],
};

function cbMonthNow() {
  const d = new Date();
  return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 7);
}
function cbTiersText(tiers) {
  return (tiers || []).map(t => `${t.min}${t.max != null ? "–" + t.max : " and above"} tanks: ${money(t.rate)}/tank`).join(" · ");
}
function cbCanManage() { return isAdminLike() || state.user.role === "MANAGER"; }
// Beginning balance: once per customer, System Admin and Accounting only.
function cbCanOpening() { return ["ADMIN", "ACCOUNTING"].includes(state.user.role); }
function cbCanPost() { return isAdminLike() || ["MANAGER", "ACCOUNTING"].includes(state.user.role) || hasModule("cashback"); }
function cbWide(mb, w = "980px") {
  const m = mb && mb.closest(".modal");
  if (m) { m.style.maxWidth = w; m.style.width = "96vw"; }
}

async function renderCashback(c) {
  state.cbF = state.cbF || { month: cbMonthNow(), category: "", q: "" };
  const f = state.cbF;
  let settings = {};
  try { settings = await api("/cashback/settings"); } catch (e) {}
  c.innerHTML = `
    <div class="card" style="margin-bottom:12px;display:flex;gap:8px;align-items:end;flex-wrap:wrap">
      <div class="field" style="margin:0"><label>Month</label><input type="month" id="cbMonth" value="${esc(f.month)}"></div>
      <div class="field" style="margin:0"><label>Category</label><select id="cbCat"><option value="">All</option>
        ${(settings.categories || []).map(x => `<option ${f.category === x ? "selected" : ""}>${esc(x)}</option>`).join("")}</select></div>
      <div class="field" style="margin:0;flex:1;min-width:160px"><label>Search customer</label>
        <input id="cbQ" placeholder="Name, business, account #" value="${esc(f.q)}"></div>
      <button class="btn" id="cbGo">Show</button>
      <span style="flex:1"></span>
      <a class="btn small" id="cbXlsx">Excel</a><a class="btn small" id="cbPdf">PDF</a>
      <button class="btn small" id="cbPrint">\u{1F5A8} Print</button>
      ${cbCanOpening() ? `<button class="btn small green" id="cbOpening">+ Beginning balance</button>` : ""}
      ${cbCanManage() ? `<button class="btn small" id="cbSettings">\u2699 Settings</button>` : ""}
    </div>
    <div class="card" style="margin-bottom:12px;font-size:13px" id="cbInfo"></div>
    <div id="cbTiles" class="grid grid-4" style="margin-bottom:12px"></div>
    <div class="card"><div id="cbList">Loading...</div></div>`;
  let data = null;
  const qs = () => {
    const p = new URLSearchParams({ month: f.month });
    if (f.category) p.set("category", f.category);
    if (f.q) p.set("q", f.q);
    return p.toString();
  };
  const load = async () => {
    f.month = c.querySelector("#cbMonth").value || cbMonthNow();
    f.category = c.querySelector("#cbCat").value;
    f.q = c.querySelector("#cbQ").value.trim();
    c.querySelector("#cbXlsx").href = "/api/cashback/report/export?format=xlsx&" + qs();
    c.querySelector("#cbPdf").href = "/api/cashback/report/export?format=pdf&" + qs();
    const box = c.querySelector("#cbList");
    box.innerHTML = "Loading...";
    try { data = await api("/cashback/report?" + qs()); } catch (e) { box.innerHTML = ""; return; }
    const s = data.settings, t = data.totals;
    const credited = data.credited;
    c.querySelector("#cbInfo").innerHTML = `
      <div><b>${s.enabled ? "\u2705 Cashback is ON" : "\u26D4 Cashback is OFF"}</b> &middot; for <b>${esc(s.categories.join(", "))}</b>
        &middot; ${esc(cbTiersText(s.tiers))} &middot; counting from ${esc(s.start_month)}</div>
      <div style="color:var(--muted);margin-top:4px">Tanks bought in <b>${esc(data.month_label)}</b> earn the cashback, credited on
        <b>1 ${esc(data.next_month_label)}</b>, and taken off each next order (tanks &times; rate per tank) until used up.
        ${data.is_current ? "This month is still running — the numbers below grow as they buy." : ""}
        ${data.is_future ? "This month has not started." : ""}
        ${!data.is_current && !data.is_future ? (credited
          ? `Credited ${esc((credited.posted_at || "").slice(0, 16))}${credited.posted_by_name ? " by " + esc(credited.posted_by_name) : " (automatic)"}: ${credited.customers} customer(s), ${money(credited.total)}.`
          : "Not yet credited.") : ""}</div>
      ${!data.is_current && !data.is_future && cbCanPost() && f.month >= s.start_month
        ? `<button class="btn small" id="cbPost" style="margin-top:6px">${credited ? "\u21BB Recount this month" : "Credit this month now"}</button>` : ""}`;
    const pb = c.querySelector("#cbPost");
    if (pb) pb.addEventListener("click", async () => {
      if (!confirm(`${credited ? "Recount" : "Credit"} the cashback for ${data.month_label}? Any difference is posted as a Recount on each customer's balance.`)) return;
      try { const r = await api(`/cashback/periods/${f.month}/post`, { method: "POST" }); toast(`Done — ${r.changed} customer(s) changed`, "success"); load(); } catch (e) {}
    });
    const tile = (label, val, sub) => `<div class="card stat"><div style="font-size:12px;color:var(--muted)">${label}</div>
      <div style="font-size:20px;font-weight:800">${val}</div>${sub ? `<div style="font-size:11.5px;color:var(--muted)">${sub}</div>` : ""}</div>`;
    c.querySelector("#cbTiles").innerHTML =
      tile(`Tanks bought (${esc(data.month_label)})`, t.tanks.toLocaleString(), `${t.qualified} customer(s) qualified`) +
      tile(`Cashback earned → ${esc(data.next_month_label)}`, money(t.earned), data.is_current ? "so far this month" : "") +
      tile("Cashback used on orders", money(t.used), `${money(t.credited)} credited this month`) +
      tile("Balance at end of month", money(t.ending), `beginning ${money(t.beginning)}`);
    const rows = data.rows;
    box.innerHTML = rows.length ? `<div class="table-wrap"><table><thead><tr>
        <th>Customer</th><th>Cat.</th>
        <th style="text-align:right">Tanks bought</th><th style="text-align:right">Rate/tank</th>
        <th style="text-align:right">Earned → ${esc(data.next_month_label.split(" ")[0])}</th><th>Next tier</th>
        <th style="text-align:right">Beginning</th><th style="text-align:right">Credited</th>
        <th style="text-align:right">Used</th><th style="text-align:right">Back / Corr.</th>
        <th style="text-align:right">Ending bal.</th><th></th></tr></thead><tbody>
      ${rows.map(r => `<tr>
        <td><b>${esc(r.name)}</b><br><span style="font-size:11.5px;color:var(--muted)">${esc(r.account_no)}${r.business_name ? " · " + esc(r.business_name) : ""}</span></td>
        <td>${esc(r.category || "")}${r.eligible ? "" : ` <span class="badge gray" title="Not in the cashback categories any more; keeps its balance">old</span>`}</td>
        <td style="text-align:right">${r.tanks}</td>
        <td style="text-align:right">${r.rate > 0 ? money(r.rate) : `<span style="color:var(--muted)">—</span>`}</td>
        <td style="text-align:right;font-weight:700;color:var(--green-dark)">${r.earned > 0 ? money(r.earned) : "—"}</td>
        <td style="font-size:11.5px">${r.to_next_tier != null ? `${r.to_next_tier} more → ${money(r.next_rate)}/tank` : (r.eligible ? "top tier" : "")}</td>
        <td style="text-align:right">${money(r.beginning)}</td>
        <td style="text-align:right">${r.credited ? money(r.credited) : "—"}</td>
        <td style="text-align:right">${r.used ? `${money(r.used)}<br><span style="font-size:11px;color:var(--muted)">${r.orders_used} order(s)</span>` : "—"}</td>
        <td style="text-align:right">${r.returned || r.manual ? money(r.returned + r.manual) : "—"}</td>
        <td style="text-align:right;font-weight:700">${money(r.ending)}</td>
        <td><button class="btn small cbOpen" data-id="${r.customer_id}">Balance sheet</button></td></tr>`).join("")}
      <tr style="font-weight:700;background:var(--bg)"><td colspan="2">TOTAL</td><td style="text-align:right">${t.tanks}</td><td></td>
        <td style="text-align:right">${money(t.earned)}</td><td></td><td style="text-align:right">${money(t.beginning)}</td>
        <td style="text-align:right">${money(t.credited)}</td><td style="text-align:right">${money(t.used)}</td>
        <td style="text-align:right">${money(t.returned + t.manual)}</td><td style="text-align:right">${money(t.ending)}</td><td></td></tr>
      </tbody></table></div>`
      : `<p style="color:var(--muted);margin:0">No ${esc(s.categories.join(" / "))} customer bought tanks or has a cashback balance in ${esc(data.month_label)}.</p>`;
    box.querySelectorAll(".cbOpen").forEach(b => b.addEventListener("click", () => openCashbackStatement(b.dataset.id, load)));
  };
  c.querySelector("#cbGo").addEventListener("click", load);
  c.querySelector("#cbQ").addEventListener("keydown", e => { if (e.key === "Enter") load(); });
  c.querySelector("#cbPrint").addEventListener("click", () => data && printDocument(cashbackReportHtml(data)));
  const ob = c.querySelector("#cbOpening");
  if (ob) ob.addEventListener("click", () => openCashbackPickCustomer(load));
  const sb = c.querySelector("#cbSettings");
  if (sb) sb.addEventListener("click", () => openCashbackSettings(settings, () => renderCashback(c)));
  load();
}

function cbPrintHead(title, sub) {
  return `<div style="display:flex;align-items:center;gap:12px;border-bottom:2px solid #000;padding-bottom:6px;margin-bottom:10px">
      <img src="/images/logo.png" style="height:52px"><div><div style="font-size:18px;font-weight:700">GREAT UNLI FOOD CORP.</div>
      <div style="font-size:12px">Solane LPG Distributor</div></div>
      <div style="margin-left:auto;text-align:right"><div style="font-size:16px;font-weight:700">${title}</div><div style="font-size:12px">${sub}</div></div></div>`;
}
const CB_PRINT_CSS = `<style>.cbp{font-family:Arial,sans-serif;font-size:11px;color:#000}.cbp table{border-collapse:collapse;width:100%}
  .cbp th,.cbp td{border:1px solid #999;padding:3px 5px}.cbp th{background:#eee}.cbp .r{text-align:right}
  .cbp .tot td{font-weight:700;background:#f3f3f3}.cbp .sig td{border:none;padding-top:34px;text-align:center}
  .cbp .sig div{border-top:1px solid #000;margin:0 12px;padding-top:2px}</style>`;

function cashbackReportHtml(d) {
  const t = d.totals;
  const m = (v) => money(v).replace("\u20b1", "");
  return `${CB_PRINT_CSS}<div class="cbp">${cbPrintHead("CASHBACK REPORT", esc(d.month_label))}
    <div style="margin-bottom:6px">Categories: <b>${esc(d.settings.categories.join(", "))}</b> · ${esc(cbTiersText(d.settings.tiers))}.
      Earned in ${esc(d.month_label)} is credited on 1 ${esc(d.next_month_label)}.</div>
    <table><thead><tr><th>Account #</th><th>Customer</th><th>Cat.</th><th>Tanks</th><th>Rate</th><th>Earned</th>
      <th>Beginning</th><th>Credited</th><th>Used</th><th>Back/Corr.</th><th>Ending</th></tr></thead><tbody>
    ${d.rows.map(r => `<tr><td>${esc(r.account_no)}</td><td>${esc(r.name)}</td><td>${esc(r.category || "")}</td>
      <td class="r">${r.tanks}</td><td class="r">${r.rate ? m(r.rate) : ""}</td><td class="r">${m(r.earned)}</td>
      <td class="r">${m(r.beginning)}</td><td class="r">${m(r.credited)}</td><td class="r">${m(r.used)}</td>
      <td class="r">${m(r.returned + r.manual)}</td><td class="r">${m(r.ending)}</td></tr>`).join("")}
    <tr class="tot"><td colspan="3">TOTAL</td><td class="r">${t.tanks}</td><td></td><td class="r">${m(t.earned)}</td>
      <td class="r">${m(t.beginning)}</td><td class="r">${m(t.credited)}</td><td class="r">${m(t.used)}</td>
      <td class="r">${m(t.returned + t.manual)}</td><td class="r">${m(t.ending)}</td></tr></tbody></table>
    <table class="sig"><tr><td><div>Prepared by</div></td><td><div>Checked by</div></td><td><div>Approved by</div></td></tr></table>
    <div style="font-size:10px;margin-top:8px">Printed ${esc(new Date().toLocaleString())} by ${esc(state.user.name)}</div></div>`;
}

async function openCashbackStatement(cid, done) {
  const st = { from: "", to: "" };
  const fetchIt = () => api(`/cashback/customers/${cid}?` + new URLSearchParams(st).toString());
  let d = await fetchIt();
  const body = () => {
    const c = d.customer;
    const exp = (fmt) => `/api/cashback/customers/${cid}/export?format=${fmt}&` + new URLSearchParams(st).toString();
    return `
    <div style="display:flex;gap:16px;flex-wrap:wrap;margin-bottom:10px">
      <div><b>${esc(c.name)}</b> (${esc(c.account_no)}) · ${esc(c.category || "")}${d.eligible ? "" : ` <span class="badge gray">not in the cashback categories</span>`}<br>
        <span style="font-size:12px;color:var(--muted)">${esc(c.business_name || "")}</span></div>
      <div style="margin-left:auto;text-align:right"><div style="font-size:12px;color:var(--muted)">Cashback balance now</div>
        <div style="font-size:22px;font-weight:800;color:var(--green-dark)">${money(d.balance_now)}</div>
        <div style="font-size:11.5px;color:var(--muted)">used at ${money(d.apply_rate)} per tank on each order</div></div>
    </div>
    ${d.opening ? `<div style="font-size:12.5px;color:var(--muted);margin-bottom:8px">Beginning balance entered: <b>${money(d.opening.amount)}</b>
      as of ${esc(d.opening.entry_date)}${d.opening.created_by_name ? " by " + esc(d.opening.created_by_name) : ""} (once only — use a Correction to fix it).</div>` : ""}
    ${d.eligible ? `<div class="card" style="background:var(--bg);margin-bottom:10px;font-size:13px">
      <b>${esc(d.month_label)} so far:</b> ${d.month_tanks} tank(s)
      ${d.month_rate > 0 ? ` → <b>${money(d.month_earned)}</b> cashback (${money(d.month_rate)}/tank), credited on the 1st of next month` : " — not yet in a tier"}
      ${d.next_tier ? `<br><span style="color:var(--muted)">${d.next_tier.tanks_needed} more tank(s) to reach ${money(d.next_tier.rate)}/tank</span>` : ""}</div>` : ""}
    ${d.history.length ? `<details style="margin-bottom:10px"><summary style="cursor:pointer"><b>Earned per month</b></summary>
      <div class="table-wrap"><table><thead><tr><th>Month</th><th style="text-align:right">Tanks</th><th style="text-align:right">Rate</th><th style="text-align:right">Credited</th></tr></thead><tbody>
      ${d.history.map(h => `<tr><td>${esc(h.label)}</td><td style="text-align:right">${h.tanks ?? ""}</td>
        <td style="text-align:right">${h.rate ? money(h.rate) : "—"}</td><td style="text-align:right">${money(h.amount)}</td></tr>`).join("")}
      </tbody></table></div></details>` : ""}
    <div style="display:flex;gap:8px;align-items:end;flex-wrap:wrap;margin-bottom:8px">
      <div class="field" style="margin:0"><label>From</label><input type="date" id="cbsFrom" value="${esc(st.from)}"></div>
      <div class="field" style="margin:0"><label>To</label><input type="date" id="cbsTo" value="${esc(st.to)}"></div>
      <button class="btn small" id="cbsGo">Show</button><span style="flex:1"></span>
      <a class="btn small" href="${exp("xlsx")}">Excel</a><a class="btn small" href="${exp("pdf")}">PDF</a>
      <button class="btn small" id="cbsPrint">\u{1F5A8} Print</button>
      ${cbCanOpening() && !d.opening ? `<button class="btn small green" id="cbsOpening">+ Beginning balance</button>` : ""}
      ${cbCanPost() ? `<button class="btn small" id="cbsManual">\u00B1 Correction</button>` : ""}
    </div>
    <div class="table-wrap" style="max-height:42vh;overflow:auto"><table><thead><tr><th>Date</th><th>Type</th><th>Details</th>
      <th style="text-align:right">Credit</th><th style="text-align:right">Used</th><th style="text-align:right">Balance</th></tr></thead><tbody>
      <tr><td></td><td colspan="4"><i>Beginning balance</i></td><td style="text-align:right">${money(d.beginning)}</td></tr>
      ${d.entries.map(e => {
        const [lab, cls] = e.opening ? ["Beginning balance", "green"] : (CB_TYPE[e.type] || [e.type, "gray"]);
        return `<tr><td>${esc(e.entry_date)}</td><td><span class="badge ${cls}">${lab}</span></td>
          <td style="white-space:normal;font-size:12.5px">${esc(e.notes || "")}${e.sale_no ? `<br><span style="color:var(--muted)">${esc(e.sale_no)}${e.sale_status === "VOIDED" ? " (voided)" : ""}</span>` : ""}
            ${e.created_by_name ? `<br><span style="color:var(--muted);font-size:11px">by ${esc(e.created_by_name)}</span>` : ""}</td>
          <td style="text-align:right">${e.amount > 0 ? money(e.amount) : ""}</td>
          <td style="text-align:right">${e.amount < 0 ? money(-e.amount) : ""}</td>
          <td style="text-align:right;font-weight:600">${money(e.balance)}</td></tr>`;
      }).join("")}
      <tr style="font-weight:700;background:var(--bg)"><td></td><td colspan="4">Ending balance</td><td style="text-align:right">${money(d.ending)}</td></tr>
    </tbody></table></div>
    <div class="modal-actions"><button class="btn" onclick="closeModal()">Close</button></div>`;
  };
  const mount = (mb) => {
    cbWide(mb);
    mb.querySelector("#cbsGo").addEventListener("click", async () => {
      st.from = mb.querySelector("#cbsFrom").value; st.to = mb.querySelector("#cbsTo").value;
      try { d = await fetchIt(); mb.innerHTML = body(); mount(mb); } catch (e) {}
    });
    mb.querySelector("#cbsPrint").addEventListener("click", () => printDocument(cashbackStatementHtml(d)));
    const obtn = mb.querySelector("#cbsOpening");
    if (obtn) obtn.addEventListener("click", () => openCashbackOpening(d, () => { done && done(); openCashbackStatement(cid, done); }));
    const mbtn = mb.querySelector("#cbsManual");
    if (mbtn) mbtn.addEventListener("click", () => openCashbackManual(d, () => { done && done(); openCashbackStatement(cid, done); }));
  };
  openModal(`\u{1F381} Cashback Balance Sheet`, body(), mount);
}

function cashbackStatementHtml(d) {
  const c = d.customer;
  const m = (v) => money(v).replace("\u20b1", "");
  return `${CB_PRINT_CSS}<div class="cbp">${cbPrintHead("CASHBACK STATEMENT",
      `${esc(d.date_from || "Start")} to ${esc(d.date_to || "today")}`)}
    <div style="margin-bottom:8px">Customer: <b>${esc(c.name)}</b> (${esc(c.account_no)}) · ${esc(c.category || "")}
      ${c.business_name ? " · " + esc(c.business_name) : ""}<br>Address: ${esc(c.address || "")}</div>
    <table><thead><tr><th>Date</th><th>Type</th><th>Details</th><th>Sale #</th><th>Credit</th><th>Used</th><th>Balance</th></tr></thead><tbody>
    <tr><td></td><td colspan="5">Beginning balance</td><td class="r">${m(d.beginning)}</td></tr>
    ${d.entries.map(e => `<tr><td>${esc(e.entry_date)}</td><td>${e.opening ? "Beginning balance" : (CB_TYPE[e.type] || [e.type])[0]}</td><td>${esc(e.notes || "")}</td>
      <td>${esc(e.sale_no || "")}</td><td class="r">${e.amount > 0 ? m(e.amount) : ""}</td><td class="r">${e.amount < 0 ? m(-e.amount) : ""}</td>
      <td class="r">${m(e.balance)}</td></tr>`).join("")}
    <tr class="tot"><td></td><td colspan="5">Ending balance</td><td class="r">${m(d.ending)}</td></tr></tbody></table>
    <div style="margin-top:8px">${esc(d.month_label)} so far: ${d.month_tanks} tank(s)${d.month_rate > 0 ? `, cashback ${money(d.month_earned)} to be credited on the 1st of next month` : ""}.</div>
    <table class="sig"><tr><td><div>Prepared by</div></td><td><div>Checked by</div></td><td><div>Customer's conforme</div></td></tr></table></div>`;
}

function openCashbackManual(d, done) {
  const c = d.customer;
  openModal(`Cashback correction — ${esc(c.name)}`, `
    <p style="margin-top:0;font-size:13px;color:var(--muted)">Balance now: <b>${money(d.balance_now)}</b>. Use <b>Deduct</b> when the balance
      is paid out (e.g. in cash) or was credited by mistake; <b>Add</b> for a missed credit. Everything is in the Audit Log.</p>
    <div class="grid grid-2">
      <div class="field"><label>Action</label><select id="cmKind"><option value="-1">Deduct from balance</option><option value="1">Add to balance</option></select></div>
      <div class="field"><label>Amount</label><input type="number" id="cmAmt" min="0" step="0.01"></div>
      <div class="field"><label>Date</label><input type="date" id="cmDate" value="${esc(memoToday())}"></div>
    </div>
    <div class="field"><label>Reason</label><input id="cmReason" maxlength="300" placeholder="e.g. Balance released in cash, OR #123"></div>
    <div class="modal-actions"><button class="btn" onclick="closeModal()">Cancel</button><button class="btn green" id="cmSave">Save</button></div>`, () => {
    document.getElementById("cmSave").addEventListener("click", async (e) => {
      const amt = (parseFloat(document.getElementById("cmAmt").value) || 0) * parseInt(document.getElementById("cmKind").value);
      e.target.disabled = true;
      try {
        await api(`/cashback/customers/${c.id}/manual`, { method: "POST", body: {
          amount: amt, reason: document.getElementById("cmReason").value, date: document.getElementById("cmDate").value } });
        closeModal(); toast("Saved", "success"); done && done();
      } catch (err) { e.target.disabled = false; }
    });
  });
}

// Pick any customer (even one with no tanks yet) to enter the beginning balance.
function openCashbackPickCustomer(done) {
  openModal("Cashback beginning balance — choose customer", `
    <div class="field"><label>Search customer</label><input id="cpQ" placeholder="Name, business, account #"></div>
    <div id="cpList" style="max-height:50vh;overflow:auto;font-size:13px"></div>
    <div class="modal-actions"><button class="btn" onclick="closeModal()">Close</button></div>`, (mb) => {
    const inp = mb.querySelector("#cpQ"), list = mb.querySelector("#cpList");
    let timer = null;
    const search = async () => {
      const q = inp.value.trim();
      if (q.length < 2) { list.innerHTML = `<p style="color:var(--muted)">Type at least 2 letters.</p>`; return; }
      let rows = [];
      try { rows = await api("/customers?q=" + encodeURIComponent(q)); } catch (e) { return; }
      list.innerHTML = rows.length ? rows.slice(0, 50).map(r => `<div style="display:flex;gap:8px;align-items:center;padding:6px 0;border-bottom:1px solid var(--border)">
          <div style="flex:1"><b>${esc(r.name)}</b> <span style="color:var(--muted)">${esc(r.account_no || "")} · ${esc(r.category || "")}</span>
            ${r.business_name ? `<br><span style="font-size:11.5px;color:var(--muted)">${esc(r.business_name)}</span>` : ""}</div>
          <button class="btn small cpPick" data-id="${r.id}">Choose</button></div>`).join("")
        : `<p style="color:var(--muted)">No customer found.</p>`;
      list.querySelectorAll(".cpPick").forEach(b => b.addEventListener("click", async () => {
        let d;
        try { d = await api(`/cashback/customers/${b.dataset.id}`); } catch (e) { return; }
        if (d.opening) {
          toast(`Beginning balance already entered for ${d.customer.name} (${money(d.opening.amount)} as of ${d.opening.entry_date})`, "error");
          return;
        }
        openCashbackOpening(d, done);
      }));
    };
    inp.addEventListener("input", () => { clearTimeout(timer); timer = setTimeout(search, 250); });
    search();
    inp.focus();
  });
}

function openCashbackOpening(d, done) {
  const c = d.customer;
  openModal(`Cashback beginning balance — ${esc(c.name)}`, `
    <p style="margin-top:0;font-size:13px;color:var(--muted)">The cashback this customer already has (e.g. from before the system).
      <b>It can be entered only once</b> for each customer and cannot be edited after — a mistake is fixed with a Correction.
      Balance now: <b>${money(d.balance_now)}</b>.</p>
    <div class="grid grid-2">
      <div class="field"><label>Beginning balance</label><input type="number" id="coAmt" min="0" step="0.01"></div>
      <div class="field"><label>As of (date)</label><input type="date" id="coDate" value="${esc(memoToday())}"></div>
    </div>
    <div class="field"><label>Notes (optional)</label><input id="coNotes" maxlength="300" placeholder="e.g. From old records, as of Nov 30"></div>
    <div class="modal-actions"><button class="btn" onclick="closeModal()">Cancel</button><button class="btn green" id="coSave">Save</button></div>`, () => {
    document.getElementById("coSave").addEventListener("click", async (e) => {
      const amt = parseFloat(document.getElementById("coAmt").value) || 0;
      if (amt <= 0) { toast("Type the beginning balance", "error"); return; }
      if (!confirm(`Enter ${money(amt)} as the beginning cashback balance of ${c.name}? This can only be done once.`)) return;
      e.target.disabled = true;
      try {
        await api(`/cashback/customers/${c.id}/opening`, { method: "POST", body: {
          amount: amt, date: document.getElementById("coDate").value, notes: document.getElementById("coNotes").value } });
        closeModal(); toast("Beginning balance saved", "success"); done && done();
      } catch (err) { e.target.disabled = false; }
    });
  });
}

async function openCashbackSettings(s, done) {
  let cats = [];
  try { cats = (await api("/customer-categories")).map(x => x.name); } catch (e) {}
  const allCats = [...cats];
  (s.categories || []).forEach(x => { if (!allCats.some(y => y.toUpperCase() === x.toUpperCase())) allCats.push(x); });
  const prods = (state.products || []).filter(p => p.active !== 0);
  const tierRow = (t = {}) => `<div class="cbTier" style="display:flex;gap:6px;align-items:center;margin-bottom:6px;font-size:13px;white-space:nowrap">
      <input type="number" class="tMin" min="1" placeholder="From" value="${t.min ?? ""}" style="width:72px"> to
      <input type="number" class="tMax" min="1" placeholder="& above" value="${t.max ?? ""}" style="width:84px"> tanks &rarr; &#8369;
      <input type="number" class="tRate" min="0" step="0.01" placeholder="/tank" value="${t.rate ?? ""}" style="width:72px"> /tank
      <button class="btn small danger tDel" type="button" style="flex:none">&times;</button></div>`;
  openModal("\u2699 Cashback Settings", `
    <div style="max-height:66vh;overflow:auto">
    <label style="display:flex;gap:8px;align-items:center;font-weight:600"><input type="checkbox" id="csOn" style="width:auto" ${s.enabled ? "checked" : ""}> Cashback is ON</label>
    <div class="field" style="margin-top:10px"><label>Customer categories that earn cashback</label>
      <div style="display:flex;gap:12px;flex-wrap:wrap">${allCats.map(x => `<label style="font-weight:400;display:flex;gap:4px;align-items:center">
        <input type="checkbox" class="csCat" value="${esc(x)}" style="width:auto" ${(s.categories || []).map(y => y.toUpperCase()).includes(x.toUpperCase()) ? "checked" : ""}> ${esc(x)}</label>`).join("")}</div></div>
    <div class="field"><label>Tiers (tanks bought in the month → cashback per tank). Leave "to" blank on the last tier for "and above".</label>
      <div id="csTiers">${(s.tiers || []).map(tierRow).join("")}</div>
      <button class="btn small" id="csAddTier" type="button">+ Add tier</button></div>
    <div class="field"><label>Tanks that count (none ticked = every 11kg tank only)</label>
      <div style="display:flex;gap:12px;flex-wrap:wrap">${prods.map(p => `<label style="font-weight:400;display:flex;gap:4px;align-items:center">
        <input type="checkbox" class="csProd" value="${p.id}" style="width:auto" ${(s.product_ids || []).includes(p.id) ? "checked" : ""}> ${esc(p.name)}</label>`).join("")}</div></div>
    <div class="field"><label>Start counting from (month)</label><input type="month" id="csStart" value="${esc(s.start_month || "")}" style="max-width:180px">
      <div style="font-size:11.5px;color:var(--muted)">Months before this earn nothing. A finished month is credited automatically on the 1st of the next month.</div></div>
    </div>
    <div class="modal-actions"><button class="btn" onclick="closeModal()">Cancel</button><button class="btn green" id="csSave">Save</button></div>`, (mb) => {
    const wire = () => mb.querySelectorAll(".tDel").forEach(b => b.onclick = () => b.closest(".cbTier").remove());
    wire();
    mb.querySelector("#csAddTier").addEventListener("click", () => { mb.querySelector("#csTiers").insertAdjacentHTML("beforeend", tierRow()); wire(); });
    mb.querySelector("#csSave").addEventListener("click", async () => {
      const body = {
        enabled: mb.querySelector("#csOn").checked,
        categories: [...mb.querySelectorAll(".csCat:checked")].map(x => x.value),
        tiers: [...mb.querySelectorAll(".cbTier")].map(r => ({ min: r.querySelector(".tMin").value,
          max: r.querySelector(".tMax").value, rate: r.querySelector(".tRate").value })),
        product_ids: [...mb.querySelectorAll(".csProd:checked")].map(x => parseInt(x.value)),
        start_month: mb.querySelector("#csStart").value,
      };
      try { await api("/cashback/settings", { method: "PUT", body }); closeModal(); toast("Cashback settings saved", "success"); done && done(); } catch (e) {}
    });
  });
}
