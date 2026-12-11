// ================================================================== REMITTANCE & DEPOSITS
// Check and balance of the money from sales and receivables:
//   Remittances  — staff turn over what they collected; the system shows what
//                  they should turn over (from the payments recorded) and any short / over.
//   Cheques      — every cheque received: On Hand -> Deposited -> Cleared / Bounced.
//   Bank Deposits— cash and cheques taken to the bank.
//   Other Cash   — expenses paid from collections, cash advances, change fund, ...
//   Reconciliation — everything above side by side for a period, with what to check.

const REMIT_FINANCE_ROLES = ["ADMIN", "OPERATION_HEAD", "MANAGER", "ACCOUNTING"];
function remitCanPickLocation() { return REMIT_FINANCE_ROLES.includes(state.user.role); }
function remitToday() {
  const d = new Date();
  return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
}
function remitMonthStart() { return remitToday().slice(0, 8) + "01"; }
function remitVarianceBadge(v) {
  v = Math.round(Number(v || 0) * 100) / 100;
  if (Math.abs(v) < 0.01) return `<span class="badge green">Balanced</span>`;
  return v < 0 ? `<span class="badge danger">Short ${money(-v)}</span>` : `<span class="badge warn">Over ${money(v)}</span>`;
}
function remitStatusBadge(s) {
  const cls = { "NOT REMITTED": "danger", SHORT: "danger", OVER: "warn", BALANCED: "green",
    ON_HAND: "blue", DEPOSITED: "warn", CLEARED: "green", BOUNCED: "danger", CANCELLED: "gray",
    RECEIVED: "green", POSTED: "green" }[s] || "gray";
  return `<span class="badge ${cls}">${esc(String(s).replace("_", " "))}</span>`;
}
function remitWideModal(mb) {
  const m = mb && mb.closest(".modal");
  if (m) { m.style.maxWidth = "820px"; m.style.width = "96vw"; }
}
function remitLocationOptions(selected, allLabel = "All locations") {
  return (allLabel ? `<option value="">${allLabel}</option>` : "") + state.locations.map(l =>
    `<option value="${l.id}" ${String(l.id) === String(selected) ? "selected" : ""}>${esc(l.name)}</option>`).join("");
}

async function renderRemittances(c) {
  const tabs = [
    ["remit", "Remittances"], ["cheques", "Cheques"], ["deposits", "Bank Deposits"],
    ["cash", "Other Cash Transactions"], ["recon", "Reconciliation"],
  ];
  state.remitTab = state.remitTab || "remit";
  c.innerHTML = `<div class="card" style="margin-bottom:12px;display:flex;gap:6px;flex-wrap:wrap">
      ${tabs.map(([k, l]) => `<button class="btn small rmTab" data-t="${k}">${l}</button>`).join("")}
    </div><div id="rmBody">Loading...</div>`;
  const body = c.querySelector("#rmBody");
  const show = () => {
    c.querySelectorAll(".rmTab").forEach(b => b.classList.toggle("green", b.dataset.t === state.remitTab));
    ({ remit: remitTabRemittances, cheques: remitTabCheques, deposits: remitTabDeposits,
       cash: remitTabCash, recon: remitTabRecon })[state.remitTab](body);
  };
  c.querySelectorAll(".rmTab").forEach(b => b.addEventListener("click", () => { state.remitTab = b.dataset.t; show(); }));
  show();
}

// ------------------------------------------------------------------ filters bar
function remitFilterBar(f, extra = "") {
  return `<div class="card" style="margin-bottom:12px;display:flex;gap:8px;align-items:end;flex-wrap:wrap">
    <div class="field" style="margin:0"><label>From</label><input type="date" class="rmFrom" value="${f.from}"></div>
    <div class="field" style="margin:0"><label>To</label><input type="date" class="rmTo" value="${f.to}"></div>
    ${remitCanPickLocation() ? `<div class="field" style="margin:0"><label>Location</label>
      <select class="rmLoc">${remitLocationOptions(f.location_id)}</select></div>` : ""}
    <button class="btn rmRun">Show</button>${extra}</div>`;
}
function remitReadFilters(root, f) {
  f.from = root.querySelector(".rmFrom").value || f.from;
  f.to = root.querySelector(".rmTo").value || f.to;
  const loc = root.querySelector(".rmLoc");
  f.location_id = loc ? loc.value : "";
}
function remitQs(f) {
  const qs = new URLSearchParams({ from: f.from, to: f.to });
  if (f.location_id) qs.set("location_id", f.location_id);
  return qs.toString();
}
state.remitFilter = state.remitFilter || null;
function remitFilters() {
  if (!state.remitFilter) state.remitFilter = { from: remitToday(), to: remitToday(), location_id: "" };
  return state.remitFilter;
}

// ------------------------------------------------------------------ remittances tab
async function remitTabRemittances(body) {
  const f = remitFilters();
  body.innerHTML = "Loading...";
  const [rows, recon] = await Promise.all([
    api("/remittances?" + remitQs(f)),
    api("/reports/reconciliation?" + remitQs(f)),
  ]);
  const pending = recon.staff_days.filter(s => s.status !== "BALANCED");
  const live = rows.filter(r => r.status === "RECEIVED");
  const tot = k => live.reduce((a, r) => a + r[k], 0);
  body.innerHTML = `
    ${remitFilterBar(f, `<button class="btn green" id="rmNew">+ Receive Remittance</button>`)}
    <div class="grid grid-4" style="margin-bottom:12px">
      <div class="card stat-card"><div class="label">Collected (system)</div><div class="value">${money(recon.method_totals.collected)}</div></div>
      <div class="card stat-card green"><div class="label">Remitted</div><div class="value">${money(tot("amount_total"))}</div></div>
      <div class="card stat-card ${recon.method_totals.variance < -0.009 ? "danger" : ""}"><div class="label">Over / (Short)</div><div class="value">${money(recon.method_totals.variance)}</div></div>
      <div class="card stat-card ${recon.method_totals.unremitted > 0.009 ? "danger" : ""}"><div class="label">Not yet remitted</div><div class="value">${money(recon.method_totals.unremitted)}</div></div>
    </div>
    ${pending.length ? `<div class="card" style="margin-bottom:12px">
      <h3 style="margin-top:0">To follow up (${pending.length})</h3>
      <div class="table-wrap"><table><thead><tr><th>Collection date</th><th>Staff</th><th>Collected</th><th>Remitted</th><th>Over/(Short)</th><th>Status</th><th></th></tr></thead><tbody>
      ${pending.map(s => `<tr><td>${s.date}</td><td>${esc(s.staff)}</td><td>${money(s.collected)}</td><td>${money(s.remitted)}</td>
        <td>${money(s.variance)}</td><td>${remitStatusBadge(s.status)}</td>
        <td>${s.status === "NOT REMITTED" || s.variance < 0 ? `<button class="btn small green rmRecv" data-u="${s.user_id}" data-d="${s.date}">Receive</button>` : ""}</td></tr>`).join("")}
      </tbody></table></div></div>` : ""}
    <div class="table-wrap"><table><thead><tr>
      <th>Remittance #</th><th>Collection date</th><th>Staff</th><th>Location</th><th>Expected</th><th>Remitted</th>
      <th>Over/(Short)</th><th>Received by</th><th>Status</th><th></th></tr></thead><tbody>
      ${rows.length ? rows.map(r => `<tr style="${r.status === "CANCELLED" ? "opacity:.55" : ""}">
        <td>${esc(r.remittance_no)}<br><span style="color:var(--muted);font-size:11.5px">received ${esc(r.remit_date)}</span></td>
        <td>${r.collection_date}</td><td>${esc(r.remitted_by_name || "")}</td><td>${esc(r.location_name || "")}</td>
        <td>${money(r.expected_total)}</td><td><b>${money(r.amount_total)}</b></td><td>${remitVarianceBadge(r.variance)}</td>
        <td>${esc(r.received_by_name || "")}</td><td>${remitStatusBadge(r.status)}${r.cancel_reason ? `<br><span style="font-size:11px;color:var(--muted)">${esc(r.cancel_reason)}</span>` : ""}</td>
        <td style="display:flex;gap:4px"><button class="btn small rmView" data-id="${r.id}">View / Print</button>
          ${r.status === "RECEIVED" ? `<button class="btn small danger rmCancel" data-id="${r.id}">Cancel</button>` : ""}</td></tr>`).join("")
        : `<tr><td colspan="10" style="color:var(--muted)">No remittances in this period.</td></tr>`}
    </tbody></table></div>`;
  body.querySelector(".rmRun").addEventListener("click", () => { remitReadFilters(body, f); remitTabRemittances(body); });
  body.querySelector("#rmNew").addEventListener("click", () => openRemittanceForm({}, () => remitTabRemittances(body)));
  body.querySelectorAll(".rmRecv").forEach(b => b.addEventListener("click", () =>
    openRemittanceForm({ user_id: b.dataset.u, date: b.dataset.d }, () => remitTabRemittances(body))));
  body.querySelectorAll(".rmView").forEach(b => b.addEventListener("click", async () => viewRemittance(await api("/remittances/" + b.dataset.id))));
  body.querySelectorAll(".rmCancel").forEach(b => b.addEventListener("click", () =>
    remitCancelPrompt("Cancel Remittance", `/remittances/${b.dataset.id}/cancel`, () => remitTabRemittances(body))));
}

function remitCancelPrompt(title, path, done) {
  openModal(title, `
    <div class="field"><label>Reason</label><input id="rmReason" placeholder="Why is this being cancelled?"></div>
    <div class="modal-actions"><button class="btn" onclick="closeModal()">Back</button>
      <button class="btn danger" id="rmDoCancel">Cancel it</button></div>`, () => {
    document.getElementById("rmDoCancel").addEventListener("click", async () => {
      try {
        await api(path, { method: "POST", body: { reason: document.getElementById("rmReason").value } });
        closeModal(); toast("Cancelled", "success"); done();
      } catch (e) {}
    });
  });
}

const REMIT_DENOMS = [1000, 500, 200, 100, 50, 20, 10, 5, 1, 0.25];

async function openRemittanceForm(pre, done) {
  const staff = await api("/remittances/staff");
  const today = remitToday();
  openModal("Receive Remittance", `
    <p style="color:var(--muted);font-size:13px;margin-top:0">Count what the staff member turns over. The <b>Expected</b>
      column is what they collected that day per the system (same as their End of Day report).</p>
    <div class="grid grid-2">
      <div class="field"><label>Remitted by (staff)</label><select id="rfUser"><option value="">— choose —</option>
        ${staff.map(u => `<option value="${u.id}" data-loc="${u.location_id || ""}" ${String(u.id) === String(pre.user_id) ? "selected" : ""}>${esc(u.name)} (${esc(u.role)})</option>`).join("")}</select></div>
      <div class="field"><label>Collection date</label><input type="date" id="rfDate" value="${pre.date || today}" max="${today}"></div>
      <div class="field"><label>Date received</label><input type="date" id="rfRecv" value="${today}" max="${today}"></div>
      ${remitCanPickLocation() ? `<div class="field"><label>Location</label><select id="rfLoc">${remitLocationOptions("", "")}</select></div>` : ""}
    </div>
    <div id="rfLines" style="margin:8px 0">Choose the staff member.</div>
    <div class="field"><label>Notes <span style="font-weight:400;color:var(--muted)">(required when short / over)</span></label>
      <input id="rfNotes" placeholder="e.g. short ₱50, will pay tomorrow / GCash confirmed in account"></div>
    <div class="modal-actions"><button class="btn" onclick="closeModal()">Cancel</button>
      <button class="btn green" id="rfSave">Save Remittance</button></div>`, (mb) => {
    remitWideModal(mb);
    let exp = null, cashCount = null;
    const userSel = document.getElementById("rfUser"), dateIn = document.getElementById("rfDate");
    const locSel = document.getElementById("rfLoc");
    const syncLoc = () => {
      const opt = userSel.selectedOptions[0];
      if (locSel && opt && opt.dataset.loc) locSel.value = opt.dataset.loc;
    };
    const recalc = () => {
      if (!exp) return;
      let te = 0, ta = 0;
      document.querySelectorAll(".rfAmt").forEach(inp => {
        const e = Number(inp.dataset.exp), a = Number(inp.value || 0);
        te += e; ta += a;
        inp.closest("tr").querySelector(".rfVar").innerHTML = remitVarianceBadge(a - e);
      });
      document.getElementById("rfTotExp").textContent = money(te);
      document.getElementById("rfTotAmt").textContent = money(ta);
      document.getElementById("rfTotVar").innerHTML = remitVarianceBadge(ta - te);
    };
    const load = async () => {
      syncLoc();
      const box = document.getElementById("rfLines");
      if (!userSel.value) { box.textContent = "Choose the staff member."; exp = null; return; }
      box.textContent = "Loading...";
      exp = await api(`/remittances/expected?date=${dateIn.value}&user_id=${userSel.value}`);
      const lines = exp.lines.filter(l => l.collected || l.already_remitted || ["Cash", "Cheque"].includes(l.method));
      box.innerHTML = `
        <div class="table-wrap"><table><thead><tr><th>Method</th><th>Collected</th><th>Already remitted</th><th>Expected</th><th>Amount turned over</th><th></th></tr></thead><tbody>
        ${lines.map(l => `<tr><td><b>${esc(l.method)}</b>${l.count ? ` <span style="color:var(--muted);font-size:11.5px">(${l.count})</span>` : ""}</td>
          <td>${money(l.collected)}</td><td>${money(l.already_remitted)}</td><td>${money(l.expected)}</td>
          <td><input type="number" step="0.01" min="0" class="rfAmt" data-m="${esc(l.method)}" data-exp="${l.expected}" value="${Math.max(l.expected, 0).toFixed(2)}" style="width:120px">
            ${l.method === "Cash" ? `<button class="btn small" type="button" id="rfCount" title="Count bills and coins">Count</button>` : ""}</td>
          <td class="rfVar"></td></tr>`).join("")}
        <tr style="font-weight:700;background:var(--bg)"><td>TOTAL</td><td></td><td></td><td id="rfTotExp"></td><td id="rfTotAmt"></td><td id="rfTotVar"></td></tr>
        </tbody></table></div>
        <div id="rfDenoms" style="display:none;margin-top:8px" class="card"></div>
        <details style="margin-top:8px"><summary style="cursor:pointer;font-size:13px">Payments collected (${exp.payments.length})</summary>
          <div class="table-wrap" style="margin-top:6px"><table><thead><tr><th>Time</th><th>Sale / Invoice</th><th>Customer</th><th>Method</th><th>Ref</th><th>Amount</th></tr></thead><tbody>
          ${exp.payments.map(p => `<tr><td>${esc(p.ts.slice(11, 16))}</td><td>${esc(p.payment_source === "AR_COLLECTION" && p.invoice_no ? p.invoice_no : p.sale_no)}</td>
            <td>${esc(p.customer_name)}</td><td>${esc(p.method)}</td><td>${esc(p.reference || "")}</td><td>${money(p.amount)}</td></tr>`).join("")
            || `<tr><td colspan="6" style="color:var(--muted)">No payments recorded by this staff member on this date.</td></tr>`}
          </tbody></table></div></details>`;
      box.querySelectorAll(".rfAmt").forEach(i => i.addEventListener("input", recalc));
      const cb = document.getElementById("rfCount");
      if (cb) cb.addEventListener("click", () => {
        const d = document.getElementById("rfDenoms");
        d.style.display = d.style.display === "none" ? "" : "none";
        if (d.dataset.ready) return;
        d.dataset.ready = "1";
        d.innerHTML = `<b style="font-size:13px">Cash count</b>
          <div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(130px,1fr));gap:6px;margin-top:6px">
          ${REMIT_DENOMS.map(v => `<label style="font-size:12.5px;display:flex;align-items:center;gap:6px">${v >= 1 ? "₱" + v : v * 100 + "¢"} ×
            <input type="number" min="0" step="1" class="rfDen" data-v="${v}" style="width:70px"></label>`).join("")}</div>
          <div style="margin-top:6px;font-size:13px">Counted: <b id="rfDenTot">₱0.00</b></div>`;
        d.querySelectorAll(".rfDen").forEach(i => i.addEventListener("input", () => {
          cashCount = {};
          let t = 0;
          d.querySelectorAll(".rfDen").forEach(x => {
            const n = parseInt(x.value || 0, 10);
            if (n > 0) { cashCount[x.dataset.v] = n; t += n * Number(x.dataset.v); }
          });
          document.getElementById("rfDenTot").textContent = money(t);
          const cashIn = box.querySelector('.rfAmt[data-m="Cash"]');
          if (cashIn) { cashIn.value = t.toFixed(2); recalc(); }
        }));
      });
      recalc();
    };
    userSel.addEventListener("change", load);
    dateIn.addEventListener("change", load);
    load();
    document.getElementById("rfSave").addEventListener("click", async () => {
      if (!userSel.value) return toast("Choose the staff member", "error");
      try {
        const r = await api("/remittances", { method: "POST", body: {
          remitted_by: userSel.value, collection_date: dateIn.value, remit_date: document.getElementById("rfRecv").value,
          location_id: locSel ? locSel.value : null, notes: document.getElementById("rfNotes").value,
          cash_count: cashCount && Object.keys(cashCount).length ? cashCount : null,
          lines: [...document.querySelectorAll(".rfAmt")].map(i => ({ method: i.dataset.m, amount: i.value || 0 })),
        }});
        toast(`Remittance ${r.remittance_no} saved`, "success");
        viewRemittance(r);
        done();
      } catch (e) {}
    });
  });
}

function remittanceSlipHtml(r) {
  return `<div style="font-family:Arial,sans-serif;font-size:12px;max-width:560px;margin:auto">
    <div style="text-align:center"><img src="/images/logo.png" style="height:46px"><h2 style="margin:4px 0">GREAT UNLI FOOD CORP.</h2>
      <div>Solane LPG Distributor</div><h3 style="margin:10px 0 2px">REMITTANCE SLIP</h3>
      <div>${esc(r.remittance_no)} ${r.status === "CANCELLED" ? "— CANCELLED" : ""}</div></div>
    <table style="width:100%;margin:10px 0">
      <tr><td>Remitted by:</td><td><b>${esc(r.remitted_by_name || "")}</b></td><td>Location:</td><td>${esc(r.location_name || "")}</td></tr>
      <tr><td>Collection date:</td><td>${r.collection_date}</td><td>Date received:</td><td>${r.remit_date}</td></tr>
    </table>
    <table style="width:100%;border-collapse:collapse" border="1" cellpadding="4">
      <tr><th align="left">Method</th><th align="right">Expected (system)</th><th align="right">Turned over</th><th align="right">Over/(Short)</th></tr>
      ${r.lines.map(l => `<tr><td>${esc(l.method)}</td><td align="right">${money(l.expected)}</td><td align="right">${money(l.amount)}</td><td align="right">${money(l.variance)}</td></tr>`).join("")}
      <tr style="font-weight:700"><td>TOTAL</td><td align="right">${money(r.expected_total)}</td><td align="right">${money(r.amount_total)}</td><td align="right">${money(r.variance)}</td></tr>
    </table>
    ${r.cash_count ? `<p style="margin:8px 0 2px"><b>Cash count:</b> ${Object.entries(r.cash_count).sort((a, b) => b[0] - a[0])
      .map(([v, n]) => `${Number(v) >= 1 ? "₱" + v : Number(v) * 100 + "¢"} × ${n}`).join(", ")}</p>` : ""}
    ${r.notes ? `<p><b>Notes:</b> ${esc(r.notes)}</p>` : ""}
    ${r.cancel_reason ? `<p><b>Cancelled:</b> ${esc(r.cancel_reason)}</p>` : ""}
    <table style="width:100%;margin-top:40px;text-align:center"><tr>
      <td style="width:50%">_________________________<br>${esc(r.remitted_by_name || "")}<br>Remitted by</td>
      <td>_________________________<br>${esc(r.received_by_name || "")}<br>Received by</td></tr></table>
    <p style="text-align:center;color:#777;font-size:10px;margin-top:14px">Recorded ${esc(r.ts)}</p>
  </div>`;
}

function viewRemittance(r) {
  openModal(`Remittance ${esc(r.remittance_no)}`, `${remittanceSlipHtml(r)}
    <div class="modal-actions"><button class="btn" onclick="closeModal()">Close</button>
      <button class="btn green" id="rmPrint">Print</button></div>`, () => {
    document.getElementById("rmPrint").addEventListener("click", () => printDocument(remittanceSlipHtml(r)));
  });
}

// ------------------------------------------------------------------ cheques tab
async function remitTabCheques(body) {
  state.chequeStatus = state.chequeStatus || "OPEN";
  const f = remitFilters();
  body.innerHTML = "Loading...";
  const qs = new URLSearchParams({ status: state.chequeStatus });
  if (f.location_id) qs.set("location_id", f.location_id);
  if (state.chequeQ) qs.set("q", state.chequeQ);
  const d = await api("/cheques?" + qs.toString());
  const s = d.summary;
  const statuses = [["OPEN", "Open"], ["ON_HAND", "On hand"], ["DEPOSITED", "Deposited"], ["CLEARED", "Cleared"],
    ["BOUNCED", "Bounced"], ["CANCELLED", "Cancelled"], ["ALL", "All"]];
  const today = remitToday();
  body.innerHTML = `
    <div class="grid grid-4" style="margin-bottom:12px">
      <div class="card stat-card"><div class="label">On hand (not deposited)</div><div class="value">${money(s.ON_HAND.amount)}</div><div style="font-size:12px;color:var(--muted)">${s.ON_HAND.count} cheque(s)</div></div>
      <div class="card stat-card"><div class="label">Deposited, not cleared</div><div class="value">${money(s.DEPOSITED.amount)}</div><div style="font-size:12px;color:var(--muted)">${s.DEPOSITED.count} cheque(s)</div></div>
      <div class="card stat-card green"><div class="label">Cleared</div><div class="value">${money(s.CLEARED.amount)}</div><div style="font-size:12px;color:var(--muted)">${s.CLEARED.count} cheque(s)</div></div>
      <div class="card stat-card danger"><div class="label">Bounced</div><div class="value">${money(s.BOUNCED.amount)}</div><div style="font-size:12px;color:var(--muted)">${s.BOUNCED.count} cheque(s)</div></div>
    </div>
    <div class="card" style="margin-bottom:12px;display:flex;gap:6px;flex-wrap:wrap;align-items:center">
      ${statuses.map(([k, l]) => `<button class="btn small chSt ${state.chequeStatus === k ? "green" : ""}" data-s="${k}">${l}</button>`).join("")}
      <input id="chQ" placeholder="Search cheque #, bank, customer, sale #" value="${esc(state.chequeQ || "")}" style="flex:1;min-width:200px">
      ${remitCanPickLocation() ? `<select id="chLoc">${remitLocationOptions(f.location_id)}</select>` : ""}
    </div>
    <p style="color:var(--muted);font-size:12.5px;margin:0 0 8px">Cheques come in automatically from every payment made by <b>Cheque</b>
      (POS or Receivables). Fill in the bank and cheque date with <b>Edit</b>. Deposit them from <b>Bank Deposits</b>.</p>
    <div class="table-wrap"><table><thead><tr><th>Cheque #</th><th>Bank</th><th>Cheque date</th><th>Customer</th><th>Sale / Invoice</th>
      <th>Received</th><th>Amount</th><th>Status</th><th>Deposit</th><th></th></tr></thead><tbody>
    ${d.cheques.length ? d.cheques.map(ch => `<tr>
      <td><b>${esc(ch.cheque_no || "—")}</b></td><td>${esc(ch.bank || "—")}</td>
      <td>${esc(ch.cheque_date || "—")}${ch.post_dated ? ` <span class="badge warn">PDC</span>` : ch.status === "ON_HAND" && ch.cheque_date && ch.cheque_date <= today ? ` <span class="badge blue">due</span>` : ""}</td>
      <td>${esc(ch.customer_name || "")}</td><td>${esc(ch.payment_source === "AR_COLLECTION" && ch.invoice_no ? ch.invoice_no : (ch.sale_no || ""))}</td>
      <td>${esc(ch.received_date || "")}<br><span style="color:var(--muted);font-size:11.5px">${esc(ch.collected_by || "")}</span></td>
      <td><b>${money(ch.amount)}</b></td>
      <td>${remitStatusBadge(ch.status)}${ch.status === "CLEARED" ? `<br><span style="font-size:11px;color:var(--muted)">${esc(ch.cleared_date)}</span>` : ""}
        ${ch.status === "BOUNCED" ? `<br><span style="font-size:11px;color:var(--muted)">${esc(ch.bounced_date)} · ${esc(ch.bounce_reason || "")}${ch.bounce_invoice_no ? ` · re-charged ${esc(ch.bounce_invoice_no)} (bal ${money(ch.bounce_balance)})` : " · not re-charged"}</span>` : ""}</td>
      <td>${ch.deposit_no ? `${esc(ch.deposit_no)}<br><span style="font-size:11px;color:var(--muted)">${esc(ch.deposit_date)}</span>` : ""}</td>
      <td style="white-space:nowrap">
        ${ch.status !== "CANCELLED" ? `<button class="btn small chEdit" data-id="${ch.id}">Edit</button>` : ""}
        ${ch.status === "DEPOSITED" ? `<button class="btn small green chAct" data-id="${ch.id}" data-a="clear">Cleared</button>` : ""}
        ${["DEPOSITED", "ON_HAND"].includes(ch.status) ? `<button class="btn small danger chBounce" data-id="${ch.id}">Bounced</button>` : ""}
        ${["CLEARED", "BOUNCED"].includes(ch.status) ? `<button class="btn small chAct" data-id="${ch.id}" data-a="undo">Undo</button>` : ""}
      </td></tr>`).join("")
      : `<tr><td colspan="10" style="color:var(--muted)">No cheques.</td></tr>`}
    </tbody></table></div>`;
  const reload = () => remitTabCheques(body);
  body.querySelectorAll(".chSt").forEach(b => b.addEventListener("click", () => { state.chequeStatus = b.dataset.s; reload(); }));
  const q = body.querySelector("#chQ");
  q.addEventListener("keydown", e => { if (e.key === "Enter") { state.chequeQ = q.value.trim(); reload(); } });
  const loc = body.querySelector("#chLoc");
  if (loc) loc.addEventListener("change", () => { f.location_id = loc.value; reload(); });
  const byId = id => d.cheques.find(x => String(x.id) === String(id));
  body.querySelectorAll(".chEdit").forEach(b => b.addEventListener("click", () => {
    const ch = byId(b.dataset.id);
    openModal("Cheque Details", `
      <div class="field"><label>Cheque #</label><input id="ceNo" value="${esc(ch.cheque_no || "")}"></div>
      <div class="field"><label>Bank</label><input id="ceBank" value="${esc(ch.bank || "")}" placeholder="e.g. BDO, BPI, Metrobank"></div>
      <div class="field"><label>Cheque date</label><input type="date" id="ceDate" value="${esc(ch.cheque_date || "")}"></div>
      <div class="field"><label>Notes</label><input id="ceNotes" value="${esc(ch.notes || "")}"></div>
      <p style="font-size:12.5px;color:var(--muted)">Amount ${money(ch.amount)} — the amount follows the payment; correct it on the sale / receivable.</p>
      <div class="modal-actions"><button class="btn" onclick="closeModal()">Cancel</button><button class="btn green" id="ceSave">Save</button></div>`, () => {
      document.getElementById("ceSave").addEventListener("click", async () => {
        try {
          await api(`/cheques/${ch.id}`, { method: "PUT", body: {
            cheque_no: document.getElementById("ceNo").value, bank: document.getElementById("ceBank").value,
            cheque_date: document.getElementById("ceDate").value, notes: document.getElementById("ceNotes").value } });
          closeModal(); toast("Saved", "success"); reload();
        } catch (e) {}
      });
    });
  }));
  body.querySelectorAll(".chAct").forEach(b => b.addEventListener("click", () => {
    const ch = byId(b.dataset.id), a = b.dataset.a;
    openModal(a === "clear" ? "Cheque Cleared" : "Undo", `
      <p>Cheque <b>${esc(ch.cheque_no || "—")}</b> · ${money(ch.amount)} · ${esc(ch.customer_name || "")}</p>
      ${a === "clear" ? `<div class="field"><label>Date cleared (credited by the bank)</label><input type="date" id="caDate" value="${remitToday()}" max="${remitToday()}"></div>`
        : `<p style="font-size:13px">This puts the cheque back to <b>${ch.deposit_id ? "Deposited" : "On hand"}</b>.${ch.status === "BOUNCED" && ch.bounce_invoice_no ? ` The re-charge ${esc(ch.bounce_invoice_no)} is removed (only if nothing was paid on it yet).` : ""}</p>`}
      <div class="modal-actions"><button class="btn" onclick="closeModal()">Back</button><button class="btn green" id="caGo">Confirm</button></div>`, () => {
      document.getElementById("caGo").addEventListener("click", async () => {
        try {
          const dt = document.getElementById("caDate");
          await api(`/cheques/${ch.id}/status`, { method: "POST", body: { action: a, date: dt ? dt.value : null } });
          closeModal(); toast("Updated", "success"); reload();
        } catch (e) {}
      });
    });
  }));
  body.querySelectorAll(".chBounce").forEach(b => b.addEventListener("click", async () => {
    const ch = byId(b.dataset.id);
    let customers = [];
    if (!ch.customer_id) { try { customers = await api("/customers"); } catch (e) {} }
    openModal("Bounced Cheque", `
      <p>Cheque <b>${esc(ch.cheque_no || "—")}</b> ${esc(ch.bank || "")} · <b>${money(ch.amount)}</b> · ${esc(ch.customer_name || "")}</p>
      <div class="field"><label>Date returned by the bank</label><input type="date" id="cbDate" value="${remitToday()}" max="${remitToday()}"></div>
      <div class="field"><label>Reason</label><input id="cbReason" list="cbReasons" placeholder="e.g. DAIF">
        <datalist id="cbReasons"><option>DAIF (Drawn Against Insufficient Funds)</option><option>Account Closed</option>
          <option>Stop Payment</option><option>Signature Differs</option><option>Stale / Post-dated</option><option>Amount in words and figures differ</option></datalist></div>
      ${ch.customer_id ? `<p style="font-size:13px">The amount goes back on <b>${esc(ch.customer_name)}</b>'s account as a new receivable (BC-…), due now, and shows on the SOA as <b>BOUNCED CHEQUE</b>.</p>`
        : `<div class="field"><label>Charge to customer <span style="font-weight:400;color:var(--muted)">(walk-in cheque — optional)</span></label>
            <select id="cbCust"><option value="">— don't re-charge (collect manually) —</option>
            ${customers.map(x => `<option value="${x.id}">${esc(x.name)}${x.account_no ? " · " + esc(x.account_no) : ""}</option>`).join("")}</select></div>`}
      <div class="modal-actions"><button class="btn" onclick="closeModal()">Back</button><button class="btn danger" id="cbGo">Mark Bounced</button></div>`, () => {
      document.getElementById("cbGo").addEventListener("click", async () => {
        try {
          const cust = document.getElementById("cbCust");
          const r = await api(`/cheques/${ch.id}/status`, { method: "POST", body: {
            action: "bounce", date: document.getElementById("cbDate").value,
            reason: document.getElementById("cbReason").value, customer_id: cust ? cust.value || null : null } });
          closeModal(); toast(r.invoice_no ? `Bounced — re-charged as ${r.invoice_no}` : "Marked bounced", "success"); reload();
        } catch (e) {}
      });
    });
  }));
}

// ------------------------------------------------------------------ bank deposits tab
async function remitTabDeposits(body) {
  const f = remitFilters();
  body.innerHTML = "Loading...";
  const d = await api("/bank-deposits?" + remitQs(f));
  const live = d.deposits.filter(x => x.status === "DEPOSITED");
  const sum = k => live.reduce((a, x) => a + x[k], 0);
  const cohLocs = f.location_id ? [String(f.location_id)] : Object.keys(d.cash_on_hand);
  const coh = cohLocs.reduce((a, k) => a + (d.cash_on_hand[k] || 0), 0);
  body.innerHTML = `
    ${remitFilterBar(f, `<button class="btn green" id="dpNew">+ New Deposit</button>`)}
    <div class="grid grid-4" style="margin-bottom:12px">
      <div class="card stat-card"><div class="label">Cash deposited</div><div class="value">${money(sum("cash_amount"))}</div></div>
      <div class="card stat-card"><div class="label">Cheques deposited</div><div class="value">${money(sum("cheque_amount"))}</div></div>
      <div class="card stat-card green"><div class="label">Total deposited</div><div class="value">${money(sum("total"))}</div></div>
      <div class="card stat-card ${coh < -0.009 ? "danger" : ""}"><div class="label">Cash on hand now</div><div class="value">${money(coh)}</div>
        <div style="font-size:11.5px;color:var(--muted)">remitted + cash in − cash out − deposited</div></div>
    </div>
    <div class="table-wrap"><table><thead><tr><th>Deposit #</th><th>Date</th><th>Location</th><th>Bank / Account</th><th>Slip #</th>
      <th>Cash</th><th>Cheques</th><th>Total</th><th>By</th><th>Status</th><th></th></tr></thead><tbody>
    ${d.deposits.length ? d.deposits.map(x => `<tr style="${x.status === "CANCELLED" ? "opacity:.55" : ""}">
      <td>${esc(x.deposit_no)}</td><td>${x.deposit_date}</td><td>${esc(x.location_name || "")}</td><td>${esc(x.bank_account)}</td>
      <td>${esc(x.slip_no || "")}</td><td>${money(x.cash_amount)}</td>
      <td>${money(x.cheque_amount)}${x.cheques.length ? `<br><span style="font-size:11px;color:var(--muted)">${x.cheques.map(c => esc(c.cheque_no || "—")).join(", ")}</span>` : ""}</td>
      <td><b>${money(x.total)}</b></td><td>${esc(x.deposited_by_name || "")}</td>
      <td>${remitStatusBadge(x.status)}${x.cancel_reason ? `<br><span style="font-size:11px;color:var(--muted)">${esc(x.cancel_reason)}</span>` : ""}</td>
      <td>${x.status === "DEPOSITED" ? `<button class="btn small danger dpCancel" data-id="${x.id}">Cancel</button>` : ""}</td></tr>`).join("")
      : `<tr><td colspan="11" style="color:var(--muted)">No deposits in this period.</td></tr>`}
    </tbody></table></div>`;
  const reload = () => remitTabDeposits(body);
  body.querySelector(".rmRun").addEventListener("click", () => { remitReadFilters(body, f); reload(); });
  body.querySelectorAll(".dpCancel").forEach(b => b.addEventListener("click", () =>
    remitCancelPrompt("Cancel Deposit", `/bank-deposits/${b.dataset.id}/cancel`, reload)));
  body.querySelector("#dpNew").addEventListener("click", () => openDepositForm(d, f, reload));
}

async function openDepositForm(d, f, done) {
  const today = remitToday();
  const defLoc = f.location_id || state.user.location_id || (state.locations[0] || {}).id || "";
  openModal("New Bank Deposit", `
    <div class="grid grid-2">
      <div class="field"><label>Deposit date</label><input type="date" id="dfDate" value="${today}" max="${today}"></div>
      ${remitCanPickLocation() ? `<div class="field"><label>Location (whose collections)</label><select id="dfLoc">${remitLocationOptions(defLoc, "")}</select></div>` : ""}
      <div class="field"><label>Bank / Account</label><input id="dfBank" list="dfBanks" placeholder="e.g. BDO Savings 1234">
        <datalist id="dfBanks">${d.bank_accounts.map(a => `<option>${esc(a)}</option>`).join("")}</datalist></div>
      <div class="field"><label>Deposit slip / reference #</label><input id="dfSlip"></div>
      <div class="field"><label>Cash amount</label><input type="number" step="0.01" min="0" id="dfCash" value="0">
        <div style="font-size:12px;color:var(--muted);margin-top:3px">Cash on hand: <b id="dfCoh"></b></div></div>
      <div class="field"><label>Notes</label><input id="dfNotes"></div>
    </div>
    <h4 style="margin:6px 0">Cheques deposited</h4>
    <div id="dfCheques">Loading...</div>
    <div style="margin-top:10px;font-size:15px">Total deposit: <b id="dfTotal">₱0.00</b></div>
    <div class="modal-actions"><button class="btn" onclick="closeModal()">Cancel</button><button class="btn green" id="dfSave">Save Deposit</button></div>`, (mb) => {
    remitWideModal(mb);
    const locSel = document.getElementById("dfLoc");
    const locId = () => (locSel ? locSel.value : state.user.location_id) || "";
    const total = () => {
      let t = Number(document.getElementById("dfCash").value || 0);
      document.querySelectorAll(".dfChk:checked").forEach(x => t += Number(x.dataset.a));
      document.getElementById("dfTotal").textContent = money(t);
    };
    const loadCheques = async () => {
      document.getElementById("dfCoh").textContent = money(d.cash_on_hand[locId()] || 0);
      const r = await api(`/cheques?status=ON_HAND${locId() ? "&location_id=" + locId() : ""}`);
      document.getElementById("dfCheques").innerHTML = r.cheques.length ? `<div class="table-wrap"><table><thead><tr><th></th><th>Cheque #</th><th>Bank</th><th>Cheque date</th><th>Customer</th><th>Amount</th></tr></thead><tbody>
        ${r.cheques.map(ch => `<tr><td><input type="checkbox" class="dfChk" value="${ch.id}" data-a="${ch.amount}" ${ch.post_dated ? "" : "checked"} style="width:auto"></td>
          <td>${esc(ch.cheque_no || "—")}</td><td>${esc(ch.bank || "—")}</td><td>${esc(ch.cheque_date || "—")}${ch.post_dated ? ` <span class="badge warn">PDC</span>` : ""}</td>
          <td>${esc(ch.customer_name || "")}</td><td>${money(ch.amount)}</td></tr>`).join("")}</tbody></table></div>`
        : `<p style="color:var(--muted);font-size:13px">No cheques on hand for this location.</p>`;
      document.querySelectorAll(".dfChk").forEach(x => x.addEventListener("change", total));
      total();
    };
    if (locSel) locSel.addEventListener("change", loadCheques);
    document.getElementById("dfCash").addEventListener("input", total);
    loadCheques();
    document.getElementById("dfSave").addEventListener("click", async () => {
      try {
        const r = await api("/bank-deposits", { method: "POST", body: {
          deposit_date: document.getElementById("dfDate").value, location_id: locId() || null,
          bank_account: document.getElementById("dfBank").value, slip_no: document.getElementById("dfSlip").value,
          cash_amount: document.getElementById("dfCash").value, notes: document.getElementById("dfNotes").value,
          cheque_ids: [...document.querySelectorAll(".dfChk:checked")].map(x => Number(x.value)) } });
        closeModal(); toast(`Deposit ${r.deposit_no} saved`, "success"); done();
      } catch (e) {}
    });
  });
}

// ------------------------------------------------------------------ other cash transactions tab
async function remitTabCash(body) {
  const f = remitFilters();
  body.innerHTML = "Loading...";
  const d = await api("/cash-transactions?" + remitQs(f));
  const live = d.transactions.filter(t => t.status === "POSTED");
  const tin = live.filter(t => t.direction === "IN").reduce((a, t) => a + t.amount, 0);
  const tout = live.filter(t => t.direction === "OUT").reduce((a, t) => a + t.amount, 0);
  body.innerHTML = `
    ${remitFilterBar(f, `<button class="btn green" id="ctNew">+ New Transaction</button>`)}
    <div class="grid grid-3" style="margin-bottom:12px">
      <div class="card stat-card green"><div class="label">Cash in</div><div class="value">${money(tin)}</div></div>
      <div class="card stat-card danger"><div class="label">Cash out</div><div class="value">${money(tout)}</div></div>
      <div class="card stat-card"><div class="label">Net</div><div class="value">${money(tin - tout)}</div></div>
    </div>
    <p style="color:var(--muted);font-size:12.5px;margin:0 0 8px">Money that goes in or out of the remitted cash other than a bank
      deposit — e.g. expenses paid from collections, cash advances, change fund, refunds. These keep the cash on hand balanced.</p>
    <div class="table-wrap"><table><thead><tr><th>#</th><th>Date</th><th>Location</th><th>Type</th><th>Description</th><th>Reference</th>
      <th>In</th><th>Out</th><th>By</th><th>Status</th><th></th></tr></thead><tbody>
    ${d.transactions.length ? d.transactions.map(t => `<tr style="${t.status === "CANCELLED" ? "opacity:.55" : ""}">
      <td>${esc(t.txn_no)}</td><td>${t.txn_date}</td><td>${esc(t.location_name || "")}</td><td>${esc(t.type_label)}</td>
      <td style="white-space:normal;min-width:180px">${esc(t.description)}</td><td>${esc(t.reference || "")}</td>
      <td>${t.direction === "IN" ? money(t.amount) : ""}</td><td>${t.direction === "OUT" ? money(t.amount) : ""}</td>
      <td>${esc(t.user_name || "")}</td><td>${remitStatusBadge(t.status)}${t.cancel_reason ? `<br><span style="font-size:11px;color:var(--muted)">${esc(t.cancel_reason)}</span>` : ""}</td>
      <td>${t.status === "POSTED" ? `<button class="btn small danger ctCancel" data-id="${t.id}">Cancel</button>` : ""}</td></tr>`).join("")
      : `<tr><td colspan="11" style="color:var(--muted)">No transactions in this period.</td></tr>`}
    </tbody></table></div>`;
  const reload = () => remitTabCash(body);
  body.querySelector(".rmRun").addEventListener("click", () => { remitReadFilters(body, f); reload(); });
  body.querySelectorAll(".ctCancel").forEach(b => b.addEventListener("click", () =>
    remitCancelPrompt("Cancel Transaction", `/cash-transactions/${b.dataset.id}/cancel`, reload)));
  body.querySelector("#ctNew").addEventListener("click", () => {
    const today = remitToday();
    const defLoc = f.location_id || state.user.location_id || (state.locations[0] || {}).id || "";
    const opt = dir => d.types.filter(t => t.direction === dir).map(t => `<option value="${t.key}">${esc(t.label)}</option>`).join("");
    openModal("New Cash Transaction", `
      <div class="field"><label>Date</label><input type="date" id="ctDate" value="${today}" max="${today}"></div>
      ${remitCanPickLocation() ? `<div class="field"><label>Location</label><select id="ctLoc">${remitLocationOptions(defLoc, "")}</select></div>` : ""}
      <div class="field"><label>Type</label><select id="ctType"><optgroup label="Cash OUT">${opt("OUT")}</optgroup><optgroup label="Cash IN">${opt("IN")}</optgroup></select></div>
      <div class="field"><label>Amount</label><input type="number" step="0.01" min="0" id="ctAmt"></div>
      <div class="field"><label>Description</label><input id="ctDesc" placeholder="What for / paid to whom"></div>
      <div class="field"><label>Reference (OR / voucher #)</label><input id="ctRef"></div>
      <div class="modal-actions"><button class="btn" onclick="closeModal()">Cancel</button><button class="btn green" id="ctSave">Save</button></div>`, () => {
      document.getElementById("ctSave").addEventListener("click", async () => {
        const loc = document.getElementById("ctLoc");
        try {
          await api("/cash-transactions", { method: "POST", body: {
            txn_date: document.getElementById("ctDate").value, location_id: loc ? loc.value : null,
            txn_type: document.getElementById("ctType").value, amount: document.getElementById("ctAmt").value,
            description: document.getElementById("ctDesc").value, reference: document.getElementById("ctRef").value } });
          closeModal(); toast("Saved", "success"); reload();
        } catch (e) {}
      });
    });
  });
}

// ------------------------------------------------------------------ reconciliation tab
async function remitTabRecon(body) {
  const f = remitFilters();
  body.innerHTML = "Loading...";
  const d = await api("/reports/reconciliation?" + remitQs(f));
  const qs = remitQs(f);
  body.innerHTML = `
    ${remitFilterBar(f, `<button class="btn green" id="rcPrint">Print</button>
      <a class="btn" href="/api/reports/reconciliation/export?format=pdf&${qs}">PDF</a>
      <a class="btn" href="/api/reports/reconciliation/export?format=xlsx&${qs}">Excel</a>
      <button class="btn small" id="rcMonth">This month</button>`)}
    ${reconciliationHtml(d)}`;
  body.querySelector(".rmRun").addEventListener("click", () => { remitReadFilters(body, f); remitTabRecon(body); });
  body.querySelector("#rcMonth").addEventListener("click", () => { f.from = remitMonthStart(); f.to = remitToday(); remitTabRecon(body); });
  body.querySelector("#rcPrint").addEventListener("click", () => printDocument(`<div style="font-family:Arial,sans-serif;font-size:11px">
    <div style="text-align:center"><img src="/images/logo.png" style="height:46px"><h2 style="margin:4px 0">GREAT UNLI FOOD CORP.</h2>
    <h3 style="margin:6px 0 2px">SALES, COLLECTIONS &amp; DEPOSITS RECONCILIATION</h3>
    <div>${esc(d.location_name)} · ${d.from} to ${d.to}</div></div>${reconciliationHtml(d, true)}
    <table style="width:100%;margin-top:36px;text-align:center"><tr><td>_____________________<br>Prepared by (${esc(d.generated_by)})</td>
    <td>_____________________<br>Checked by</td><td>_____________________<br>Approved by</td></tr></table></div>`));
}

function reconciliationHtml(d, print = false) {
  const T = print ? `style="width:100%;border-collapse:collapse;margin-bottom:8px" border="1" cellpadding="3"` : "";
  const wrap = html => print ? html : `<div class="table-wrap">${html}</div>`;
  const card = (title, html) => print ? `<h4 style="margin:10px 0 4px">${title}</h4>${html}`
    : `<div class="card" style="margin-top:12px"><h3 style="margin-top:0">${title}</h3>${html}</div>`;
  const kv = rows => wrap(`<table ${T}><tbody>${rows.map(([a, b, bold]) =>
    `<tr${bold ? ' style="font-weight:700;background:var(--bg)"' : ""}><td>${a}</td><td style="text-align:right">${b}</td></tr>`).join("")}</tbody></table>`);
  const mt = d.method_totals, c = d.cash, ch = d.cheques, s = d.sales, a = d.ar;
  let html = "";
  html += d.alerts.length
    ? (print ? `<h4 style="color:#c0392b">To check</h4><ul>${d.alerts.map(x => `<li>${esc(x)}</li>`).join("")}</ul>`
      : `<div class="card" style="border-color:var(--danger);background:#fff8f7"><h3 style="margin-top:0;color:var(--danger)">To check (${d.alerts.length})</h3>
         <ul style="margin:0;padding-left:18px;font-size:13.5px">${d.alerts.map(x => `<li>${esc(x)}</li>`).join("")}</ul></div>`)
    : (print ? `<p><b>Everything balances for this period.</b></p>` : `<div class="card" style="border-color:var(--green);background:#f3fbf6"><b style="color:var(--green-dark)">✓ Everything balances for this period.</b></div>`);
  if (!print) html += `<div class="grid grid-4" style="margin-top:12px">
      <div class="card stat-card"><div class="label">Collected (system)</div><div class="value">${money(mt.collected)}</div></div>
      <div class="card stat-card green"><div class="label">Remitted</div><div class="value">${money(mt.remitted)}</div></div>
      <div class="card stat-card ${mt.variance < -0.009 ? "danger" : ""}"><div class="label">Over / (Short)</div><div class="value">${money(mt.variance)}</div></div>
      <div class="card stat-card ${mt.unremitted > 0.009 ? "danger" : ""}"><div class="label">Not yet remitted</div><div class="value">${money(mt.unremitted)}</div></div></div>`;
  html += card("1. Collections vs Remittance", wrap(`<table ${T}><thead><tr><th>Method</th><th>Collected</th><th>Remitted</th><th>Over/(Short)</th><th>Not yet remitted</th></tr></thead><tbody>
    ${d.methods.map(m => `<tr><td><b>${esc(m.method)}</b></td><td>${money(m.collected)}</td><td>${money(m.remitted)}</td><td>${money(m.variance)}</td><td>${money(m.unremitted)}</td></tr>`).join("")
      || `<tr><td colspan="5">No collections.</td></tr>`}
    <tr style="font-weight:700;background:var(--bg)"><td>TOTAL</td><td>${money(mt.collected)}</td><td>${money(mt.remitted)}</td><td>${money(mt.variance)}</td><td>${money(mt.unremitted)}</td></tr>
    </tbody></table>`) + `<h4 style="margin:12px 0 6px">Per staff per day</h4>` + wrap(`<table ${T}><thead><tr><th>Date</th><th>Staff</th><th>Collected</th><th>Cash</th><th>Non-cash</th><th>Remitted</th><th>Over/(Short)</th><th>Status</th></tr></thead><tbody>
    ${d.staff_days.map(x => `<tr><td>${x.date}</td><td>${esc(x.staff)}</td><td>${money(x.collected)}</td><td>${money(x.cash_collected)}</td><td>${money(x.noncash_collected)}</td>
      <td>${money(x.remitted)}</td><td>${money(x.variance)}</td><td>${print ? x.status : remitStatusBadge(x.status)}</td></tr>`).join("") || `<tr><td colspan="8">Nothing collected.</td></tr>`}
    </tbody></table>`));
  html += `<div class="${print ? "" : "grid grid-2"}">`;
  html += card("2. Cash on Hand", kv([
    ["Beginning cash on hand", money(c.beginning)], ["Add: Cash remitted", money(c.remitted)],
    ...c.other_in.map(x => [`Add: ${esc(x.type)} (${x.count})`, money(x.amount)]),
    ...c.other_out.map(x => [`Less: ${esc(x.type)} (${x.count})`, money(-x.amount)]),
    ["Less: Cash deposited to bank", money(-c.deposited)], ["Ending cash on hand", money(c.ending), true]]));
  html += card("3. Cheques", kv([
    [`Undeposited — beginning (${ch.on_hand_beginning.count})`, money(ch.on_hand_beginning.amount)],
    [`Add: Received (${ch.received.count})`, money(ch.received.amount)],
    [`Less: Deposited (${ch.deposited.count})`, money(-ch.deposited.amount)],
    [`Undeposited — ending (${ch.on_hand_ending.count})`, money(ch.on_hand_ending.amount), true],
    [`Cleared in period (${ch.cleared.count})`, money(ch.cleared.amount)],
    [`Bounced in period (${ch.bounced.count})`, money(ch.bounced.amount)]]));
  html += card("4. Sales Check", kv([
    [`Total sales (${s.count})`, money(s.total)], ["&nbsp;&nbsp;Cash sales", money(s.cash_sales)], ["&nbsp;&nbsp;Credit / terms sales", money(s.credit_sales)],
    ["Less: 1% withholding tax", money(-s.wht)], ["Less: Received at POS", money(-s.paid_at_sale)],
    ["Less: Charged to customer accounts", money(-s.charged_to_accounts)], ["Unexplained difference (should be 0)", money(s.unexplained), true]]));
  html += card("5. Receivables Roll-forward", kv([
    ["Beginning receivables", money(a.beginning)], ["Add: New invoices (sales / billings)", money(a.new_sales)],
    ["Add: Bounced cheques re-charged", money(a.new_bounced)], ["Add: Previous arrears uploaded", money(a.new_arrears)],
    ["Less: Paid at time of sale (down payments)", money(-a.paid_at_sale)], ["Less: Collections on receivables", money(-a.collections)],
    ["Ending receivables", money(a.ending), true],
    ...(a.per_receivables !== undefined ? [["Outstanding per Receivables page", money(a.per_receivables)]] : [])]));
  html += `</div>`;
  if (ch.open.length) html += card(`6. Open Cheques (${ch.open.length})`, wrap(`<table ${T}><thead><tr><th>Cheque #</th><th>Bank</th><th>Cheque date</th><th>Customer</th><th>Status</th><th>Deposit</th><th>Amount</th></tr></thead><tbody>
    ${ch.open.map(x => `<tr><td>${esc(x.cheque_no || "—")}</td><td>${esc(x.bank || "—")}</td><td>${esc(x.cheque_date || "—")}${x.post_dated ? " (PDC)" : ""}</td>
      <td>${esc(x.customer_name || "")}</td><td>${x.status.replace("_", " ")}</td><td>${esc(x.deposit_no || "")}</td><td>${money(x.amount)}</td></tr>`).join("")}
    </tbody></table>`));
  return html;
}
