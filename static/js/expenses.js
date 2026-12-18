// ================================================================== EXPENSE FUND
// Accounting releases a fund to an employee. The employee records every
// expense with the receipt / photo attached (required) and submits them for
// replenishment. The Replenishment Summary is generated automatically:
//   Beginning balance + Funds received - Cash returned - Expenses = Balance.
// Accounting approves / rejects each expense and releases the replenishment.
//
//   My Expense Fund — every user: their own fund, expenses, requests.
//   Expense Funds   — Accounting / Manager / Admin: all employees, release
//                     funds, review replenishment requests.

let EXP_OPTS = null;
async function expOptions() {
  if (!EXP_OPTS) EXP_OPTS = await api("/expense-funds/options");
  return EXP_OPTS;
}
function expToday() {
  const d = new Date();
  return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
}
function expMonthStart() { return expToday().slice(0, 8) + "01"; }
function expBadge(s) {
  const cls = { PENDING: "warn", SUBMITTED: "blue", APPROVED: "green", REJECTED: "danger", CANCELLED: "gray",
    REPLENISHED: "green", POSTED: "green" }[s] || "gray";
  const label = { PENDING: "Not yet submitted", SUBMITTED: "For review" }[s] || s;
  return `<span class="badge ${cls}">${esc(label)}</span>`;
}
function expWide(mb, w = "880px") {
  const m = mb && mb.closest(".modal");
  if (m) { m.style.maxWidth = w; m.style.width = "96vw"; }
}
function expBal(v) {
  return `<span style="color:${v < -0.009 ? "var(--danger)" : "inherit"}">${money(v)}</span>`;
}
function expAttLinks(atts, thumbs = true) {
  if (!atts || !atts.length) return `<span class="badge danger">No receipt</span>`;
  return `<div style="display:flex;gap:4px;flex-wrap:wrap">${atts.map(a => {
    const url = `/api/expense-attachments/${a.id}`;
    return a.mimetype.startsWith("image/") && thumbs && !/hei[cf]/.test(a.mimetype)
      ? `<a href="${url}" target="_blank" title="${esc(a.filename)}"><img src="${url}" loading="lazy"
           style="width:44px;height:44px;object-fit:cover;border-radius:6px;border:1px solid var(--border)"></a>`
      : `<a href="${url}" target="_blank" class="badge blue" title="${esc(a.filename)}">\u{1F4CE} ${a.mimetype === "application/pdf" ? "PDF" : "File"}</a>`;
  }).join("")}</div>`;
}
function expCancelPrompt(title, path, done) {
  openModal(title, `
    <div class="field"><label>Reason</label><input id="exReason" placeholder="Why is this being cancelled?"></div>
    <div class="modal-actions"><button class="btn" onclick="closeModal()">Back</button>
      <button class="btn danger" id="exDoCancel">Cancel it</button></div>`, () => {
    document.getElementById("exDoCancel").addEventListener("click", async () => {
      try {
        await api(path, { method: "POST", body: { reason: document.getElementById("exReason").value } });
        closeModal(); toast("Cancelled", "success"); done();
      } catch (e) {}
    });
  });
}

// Phone photos are big: shrink images to at most 1600px before uploading so
// receipts stay readable but the database doesn't balloon.
async function expShrink(file) {
  if (!/^image\/(jpeg|png|webp)$/.test(file.type) || file.size < 500 * 1024) return file;
  try {
    const bmp = await createImageBitmap(file);
    const scale = Math.min(1, 1600 / Math.max(bmp.width, bmp.height));
    const cv = document.createElement("canvas");
    cv.width = Math.round(bmp.width * scale); cv.height = Math.round(bmp.height * scale);
    cv.getContext("2d").drawImage(bmp, 0, 0, cv.width, cv.height);
    const blob = await new Promise(r => cv.toBlob(r, "image/jpeg", 0.82));
    if (!blob || blob.size >= file.size) return file;
    return new File([blob], file.name.replace(/\.[^.]+$/, "") + ".jpg", { type: "image/jpeg" });
  } catch (e) { return file; }
}

async function expUploadForm(path, fields, files) {
  const fd = new FormData();
  Object.entries(fields).forEach(([k, v]) => { if (v !== undefined && v !== null) fd.append(k, v); });
  for (const f of files) fd.append("files", await expShrink(f));
  const res = await fetch("/api" + path, { method: "POST", body: fd, credentials: "include" });
  let data = {};
  try { data = await res.json(); } catch (e) {}
  if (!res.ok) { toast(data.error || "Upload failed", "error"); throw new Error(data.error || "Upload failed"); }
  if (data.errors && data.errors.length) toast(data.errors.join("; "), "error");
  return data;
}

// ------------------------------------------------------------------ add expense
async function openExpenseForm(userId, employeeName, done) {
  const o = await expOptions();
  const today = expToday();
  openModal("Add Expense", `
    ${employeeName ? `<p style="margin-top:0">Employee: <b>${esc(employeeName)}</b></p>` : ""}
    <div class="grid grid-2">
      <div class="field"><label>Date</label><input type="date" id="exDate" value="${today}" max="${today}"></div>
      <div class="field"><label>Amount</label><input type="number" id="exAmt" step="0.01" min="0" inputmode="decimal" placeholder="0.00"></div>
      <div class="field"><label>Category</label><select id="exCat"><option value="">— choose —</option>
        ${o.categories.map(c => `<option>${esc(c)}</option>`).join("")}</select></div>
      <div class="field"><label>Paid to (store / supplier)</label><input id="exPayee" placeholder="e.g. Petron Soliven"></div>
    </div>
    <div class="field"><label>Description</label><input id="exDesc" placeholder="What was bought / paid for, e.g. diesel for truck ABC-123"></div>
    <div class="field"><label>OR / Receipt # <span style="font-weight:400;color:var(--muted)">(if any)</span></label><input id="exOr"></div>
    <div class="field"><label>Receipt / photo <span style="color:var(--danger)">* required</span></label>
      <input type="file" id="exFiles" accept="image/*,application/pdf" multiple>
      <div style="font-size:12px;color:var(--muted);margin-top:4px">Take a photo of the receipt or choose from the gallery (JPG/PNG or PDF, up to ${o.max_files} files).
        No receipt? Take a photo of the item / signed acknowledgment and explain in the description.</div>
      <div id="exPrev" style="display:flex;gap:6px;flex-wrap:wrap;margin-top:6px"></div></div>
    <div class="modal-actions"><button class="btn" onclick="closeModal()">Cancel</button>
      <button class="btn green" id="exSave">Save Expense</button></div>`, () => {
    const filesIn = document.getElementById("exFiles");
    filesIn.addEventListener("change", () => {
      document.getElementById("exPrev").innerHTML = [...filesIn.files].map(f => f.type.startsWith("image/")
        ? `<img src="${URL.createObjectURL(f)}" style="width:64px;height:64px;object-fit:cover;border-radius:6px;border:1px solid var(--border)">`
        : `<span class="badge blue">\u{1F4CE} ${esc(f.name)}</span>`).join("");
    });
    const btn = document.getElementById("exSave");
    btn.addEventListener("click", async () => {
      const amount = document.getElementById("exAmt").value;
      const category = document.getElementById("exCat").value;
      const description = document.getElementById("exDesc").value.trim();
      if (!(Number(amount) > 0)) { toast("Enter the amount", "error"); return; }
      if (!category) { toast("Choose the category", "error"); return; }
      if (!description) { toast("Description is required", "error"); return; }
      if (!filesIn.files.length) { toast("Attach the receipt or a photo of it — required", "error"); return; }
      btn.disabled = true; btn.textContent = "Saving...";
      try {
        const r = await expUploadForm("/expenses", {
          user_id: userId || "", expense_date: document.getElementById("exDate").value, amount, category,
          payee: document.getElementById("exPayee").value, description, receipt_no: document.getElementById("exOr").value,
        }, filesIn.files);
        closeModal(); toast(`Expense ${r.expense_no} saved`, "success"); done();
      } catch (e) { btn.disabled = false; btn.textContent = "Save Expense"; }
    });
  });
}

function openAddReceipts(exp, done) {
  openModal(`Add receipt — ${esc(exp.expense_no)}`, `
    <div class="field"><label>Receipt / photo</label><input type="file" id="exMore" accept="image/*,application/pdf" multiple></div>
    <div class="modal-actions"><button class="btn" onclick="closeModal()">Cancel</button>
      <button class="btn green" id="exMoreSave">Upload</button></div>`, () => {
    document.getElementById("exMoreSave").addEventListener("click", async () => {
      const files = document.getElementById("exMore").files;
      if (!files.length) { toast("Choose a file", "error"); return; }
      try { await expUploadForm(`/expenses/${exp.id}/attachments`, {}, files); closeModal(); toast("Uploaded", "success"); done(); }
      catch (e) {}
    });
  });
}

// ------------------------------------------------------------------ one employee's fund
// Used by "My Expense Fund" (own) and by Accounting (any employee, userId set).
async function expAccountView(box, userId, opts = {}) {
  state.expPeriod = state.expPeriod || { from: "", to: "" };
  const p = state.expPeriod;
  box.innerHTML = "Loading...";
  const qs = new URLSearchParams();
  if (userId) qs.set("user_id", userId);
  if (p.from) qs.set("from", p.from);
  if (p.to) qs.set("to", p.to);
  const [d, o] = await Promise.all([api("/expense-funds/account?" + qs.toString()), expOptions()]);
  const mine = d.employee.id === state.user.id;
  const reload = () => expAccountView(box, userId, opts);
  const st = d.statement;
  const eid = d.employee.id;
  // An entry is "outgoing" when this person gave part of their own fund to
  // someone else (or got it back from them).
  const outgoing = t => t.source_user_id === eid && t.user_id !== eid;
  const unconf = d.txns.filter(t => t.user_id === eid && t.txn_type === "RELEASE" && t.status === "POSTED" && !t.acknowledged_at);
  const pendingExp = d.expenses.filter(e => e.status === "PENDING");
  const ro = !!opts.readonly;
  const canCancelTxn = t => t.status === "POSTED" && (opts.finance ||
    (mine && outgoing(t) && !(t.txn_type === "RELEASE" && t.acknowledged_at)));
  box.innerHTML = `
    ${opts.back ? `<button class="btn small" id="exBack" style="margin-bottom:10px">\u2190 ${esc(opts.backLabel || "Back to all employees")}</button>` : ""}
    <div class="card" style="margin-bottom:12px;display:flex;gap:10px;align-items:center;flex-wrap:wrap">
      <div style="flex:1;min-width:200px"><div style="font-size:12px;color:var(--muted)">EXPENSE FUND OF</div>
        <div style="font-size:18px;font-weight:700">${esc(d.employee.name)}</div>
        <div style="font-size:12.5px;color:var(--muted)">${esc(d.employee.role)}${d.employee.location_name ? " · " + esc(d.employee.location_name) : ""}</div></div>
      <div style="text-align:right"><div style="font-size:12px;color:var(--muted)">BALANCE ON HAND</div>
        <div style="font-size:24px;font-weight:800">${expBal(d.balance)}</div>
        ${d.balance < -0.009 ? `<div style="font-size:11.5px;color:var(--danger)">spent more than the fund — to be reimbursed</div>` : ""}</div>
    </div>
    ${unconf.length && mine ? `<div class="card" style="margin-bottom:12px;border-color:var(--warn)">
      <b>Please confirm the fund you received:</b>
      ${unconf.map(t => `<div style="display:flex;gap:8px;align-items:center;margin-top:6px;flex-wrap:wrap">
        <span>${esc(t.txn_date)} · <b>${money(t.amount)}</b> from <b>${esc(t.source_name || "Accounting")}</b> · ${esc(t.method || "")} · ${esc(t.purpose || "")} <span style="color:var(--muted)">(${esc(t.txn_no)})</span></span>
        <button class="btn small green exAck" data-id="${t.id}">\u2714 Received</button></div>`).join("")}</div>` : ""}
    <div class="card" style="margin-bottom:12px;display:flex;gap:8px;flex-wrap:wrap;align-items:center">
      ${ro ? `<span style="color:var(--muted);font-size:13px">View only — you released part of your fund to this employee.</span>` : `
      <button class="btn green" id="exAdd">+ Add Expense</button>
      <button class="btn blue" id="exSubmit" ${pendingExp.length ? "" : "disabled"}>\u{1F4E4} Submit for Replenishment${pendingExp.length ? ` (${pendingExp.length} · ${money(d.pending_amount)})` : ""}</button>`}
      ${d.can_sub_release ? `<button class="btn" id="exGive">\u{1F91D} Release to Employee</button>` : ""}
      ${opts.finance ? `<button class="btn" id="exRelease">\u{1F4B8} Release Fund</button><button class="btn" id="exReturn">\u21A9 Record Cash Returned</button>` : ""}
      <span style="flex:1"></span>
      <div class="field" style="margin:0"><label>From</label><input type="date" id="exFrom" value="${p.from}"></div>
      <div class="field" style="margin:0"><label>To</label><input type="date" id="exTo" value="${p.to}"></div>
      <button class="btn small" id="exRun">Show</button><button class="btn small" id="exAll">All time</button>
      <button class="btn small" id="exPrintSt">\u{1F5A8} Statement</button>
    </div>
    <div class="grid grid-4" style="margin-bottom:12px">
      <div class="card stat-card"><div class="label">Beginning balance</div><div class="value">${money(st.beginning_balance)}</div></div>
      <div class="card stat-card green"><div class="label">Funds received</div><div class="value">${money(st.funds_received)}</div>
        ${st.cash_returned ? `<div style="font-size:12px;color:var(--muted)">less returned ${money(st.cash_returned)}</div>` : ""}
        ${st.given_out || st.given_back ? `<div style="font-size:12px;color:var(--muted)">less released to employees ${money(st.given_out - st.given_back)}</div>` : ""}</div>
      <div class="card stat-card danger"><div class="label">Total expenses</div><div class="value">${money(st.total_expense)}</div></div>
      <div class="card stat-card"><div class="label">Ending balance</div><div class="value">${expBal(st.ending_balance)}</div>
        <div style="font-size:12px;color:var(--muted)">${p.from || p.to ? `${esc(p.from || "start")} to ${esc(p.to || "today")}` : "all time"}</div></div>
    </div>
    ${d.given_to && d.given_to.length ? `<div class="card" style="margin-bottom:12px"><h3 style="margin-top:0">Released to employees</h3>
      <p style="color:var(--muted);font-size:12.5px;margin:0 0 6px">Part of ${mine ? "your" : "this"} fund given to other employees. They record their own
        expenses with receipts; their balance is the cash they still hold.</p>
      <div class="table-wrap"><table><thead><tr><th>Employee</th><th>Released</th><th>Returned</th><th>Their balance</th><th>Not yet liquidated</th>${mine || opts.finance ? "<th></th>" : ""}</tr></thead><tbody>
      ${d.given_to.map(g => `<tr><td><b>${esc(g.name)}</b><br><span style="font-size:11.5px;color:var(--muted)">${esc(g.role)}</span></td>
        <td>${money(g.given)}</td><td>${money(g.given_back)}</td><td><b>${expBal(g.balance)}</b></td><td>${money(g.pending)}</td>
        ${mine || opts.finance ? `<td style="white-space:nowrap"><button class="btn small exOpenSub" data-id="${g.user_id}">View</button>
          ${mine && d.can_sub_release ? `<button class="btn small exTakeBack" data-id="${g.user_id}" data-name="${esc(g.name)}" data-bal="${g.balance}">\u21A9 Cash returned to me</button>` : ""}</td>` : ""}</tr>`).join("")}
      </tbody></table></div></div>` : ""}
    <div class="card" style="margin-bottom:12px"><h3 style="margin-top:0">Expenses</h3>
      <div class="table-wrap"><table><thead><tr><th>Date</th><th>Expense #</th><th>Category</th><th>Description</th>
        <th>OR #</th><th>Amount</th><th>Receipt</th><th>Status</th><th></th></tr></thead><tbody>
      ${d.expenses.length ? d.expenses.map(e => `<tr style="${["CANCELLED", "REJECTED"].includes(e.status) ? "opacity:.6" : ""}">
        <td>${esc(e.expense_date)}</td><td>${esc(e.expense_no)}${e.recorded_by !== e.user_id ? `<br><span style="font-size:11px;color:var(--muted)">by ${esc(e.recorded_by_name || "")}</span>` : ""}</td>
        <td>${esc(e.category)}</td><td>${esc(e.description)}${e.payee ? `<br><span style="font-size:11.5px;color:var(--muted)">${esc(e.payee)}</span>` : ""}</td>
        <td>${esc(e.receipt_no || "")}</td><td><b>${money(e.amount)}</b></td><td>${expAttLinks(e.attachments)}</td>
        <td>${expBadge(e.status)}${e.rep_no ? `<br><span style="font-size:11px;color:var(--muted)">${esc(e.rep_no)}</span>` : ""}
          ${e.review_notes ? `<br><span style="font-size:11px;color:var(--muted)">${esc(e.review_notes)}</span>` : ""}
          ${e.cancel_reason ? `<br><span style="font-size:11px;color:var(--muted)">${esc(e.cancel_reason)}</span>` : ""}</td>
        <td><div style="display:flex;flex-direction:column;gap:4px">${["PENDING", "SUBMITTED"].includes(e.status) ? `<button class="btn small exMore" data-id="${e.id}">+ Receipt</button>` : ""}
          ${e.status === "PENDING" ? `<button class="btn small danger exCancel" data-id="${e.id}">Cancel</button>` : ""}</div></td></tr>`).join("")
        : `<tr><td colspan="9" style="color:var(--muted)">No expenses yet.</td></tr>`}
      </tbody></table></div></div>
    <div class="grid grid-2">
      <div class="card" style="min-width:0"><h3 style="margin-top:0">Funds received / ${d.given_to && d.given_to.length ? "released / " : ""}returned</h3>
        <div class="table-wrap"><table><thead><tr><th>Date</th><th>Ref #</th><th>Type</th><th>Amount</th><th>Details</th><th></th></tr></thead><tbody>
        ${d.txns.length ? d.txns.map(t => `<tr style="${t.status === "CANCELLED" ? "opacity:.55" : ""}">
          <td>${esc(t.txn_date)}</td><td>${esc(t.txn_no)}</td>
          <td>${outgoing(t)
              ? (t.txn_type === "RELEASE" ? `<span class="badge warn">Released to</span><br><b>${esc(t.employee_name)}</b>` : `<span class="badge blue">Returned by</span><br><b>${esc(t.employee_name)}</b>`)
              : (t.txn_type === "RELEASE" ? `<span class="badge green">Received</span>${t.source_name ? `<br><span style="font-size:11.5px">from ${esc(t.source_name)}</span>` : ""}`
                : `<span class="badge gray">Returned</span>${t.source_name ? `<br><span style="font-size:11.5px">to ${esc(t.source_name)}</span>` : ""}`)}
            ${t.status === "CANCELLED" ? `<br><span class="badge gray">Cancelled</span>` : ""}</td>
          <td><b>${money(t.amount)}</b></td>
          <td style="font-size:12.5px">${esc(t.purpose || "")} · ${esc(t.method || "")}${t.reference ? " · " + esc(t.reference) : ""}
            <br><span style="color:var(--muted)">by ${esc(t.recorded_by_name || "")}</span>
            ${t.txn_type === "RELEASE" && t.status === "POSTED" ? (t.acknowledged_at ? `<br><span class="badge green">\u2714 confirmed ${esc(t.acknowledged_at.slice(0, 10))}</span>` : `<br><span class="badge warn">not yet confirmed</span>`) : ""}
            ${t.cancel_reason ? `<br><span style="color:var(--muted)">${esc(t.cancel_reason)}</span>` : ""}</td>
          <td>${canCancelTxn(t) ? `<button class="btn small danger exTxnCancel" data-id="${t.id}">Cancel</button>` : ""}</td></tr>`).join("")
          : `<tr><td colspan="6" style="color:var(--muted)">No funds yet.</td></tr>`}
        </tbody></table></div></div>
      <div class="card" style="min-width:0"><h3 style="margin-top:0">Replenishment requests</h3>
        <div class="table-wrap"><table><thead><tr><th>Request #</th><th>Period</th><th>Expenses</th><th>Status</th><th></th></tr></thead><tbody>
        ${d.replenishments.length ? d.replenishments.map(r => `<tr style="${r.status === "CANCELLED" ? "opacity:.55" : ""}">
          <td>${esc(r.rep_no)}</td><td style="font-size:12.5px">${esc(r.period_from)}<br>to ${esc(r.period_to)}</td>
          <td>${money(r.total_expense)} <span style="color:var(--muted);font-size:11.5px">(${r.expense_count})</span>
            ${r.status === "REPLENISHED" ? `<br><span style="font-size:11.5px;color:var(--muted)">approved ${money(r.approved_total)} · released ${money(r.replenished_amount)}</span>` : ""}</td>
          <td>${expBadge(r.status === "SUBMITTED" ? "SUBMITTED" : r.status)}</td>
          <td><button class="btn small exRep" data-id="${r.id}">View / Print</button></td></tr>`).join("")
          : `<tr><td colspan="5" style="color:var(--muted)">None yet.</td></tr>`}
        </tbody></table></div></div>
    </div>`;

  const uid = opts.finance ? d.employee.id : null;
  if (opts.back) box.querySelector("#exBack").addEventListener("click", opts.back);
  if (!ro) {
    box.querySelector("#exAdd").addEventListener("click", () => openExpenseForm(uid, mine ? "" : d.employee.name, reload));
    box.querySelector("#exSubmit").addEventListener("click", () => expSubmitPrompt(d, uid, reload));
  }
  if (d.can_sub_release) box.querySelector("#exGive").addEventListener("click", () => openSubReleaseForm("RELEASE", null, d.balance, reload));
  box.querySelectorAll(".exTakeBack").forEach(b => b.addEventListener("click", () =>
    openSubReleaseForm("RETURN", { id: Number(b.dataset.id), name: b.dataset.name }, Number(b.dataset.bal), reload)));
  box.querySelectorAll(".exOpenSub").forEach(b => b.addEventListener("click", () =>
    expAccountView(box, b.dataset.id, { finance: opts.finance, readonly: !opts.finance,
      back: reload, backLabel: `Back to ${d.employee.name}` })));
  box.querySelector("#exRun").addEventListener("click", () => {
    p.from = box.querySelector("#exFrom").value; p.to = box.querySelector("#exTo").value; reload();
  });
  box.querySelector("#exAll").addEventListener("click", () => { p.from = ""; p.to = ""; reload(); });
  box.querySelector("#exPrintSt").addEventListener("click", () => printDocument(expStatementHtml(d)));
  box.querySelectorAll(".exAck").forEach(b => b.addEventListener("click", async () => {
    try { await api(`/expense-funds/txns/${b.dataset.id}/acknowledge`, { method: "POST" }); toast("Confirmed — thank you", "success"); reload(); } catch (e) {}
  }));
  const byId = id => d.expenses.find(x => String(x.id) === String(id));
  box.querySelectorAll(".exMore").forEach(b => b.addEventListener("click", () => openAddReceipts(byId(b.dataset.id), reload)));
  box.querySelectorAll(".exCancel").forEach(b => b.addEventListener("click", () =>
    expCancelPrompt("Cancel Expense", `/expenses/${b.dataset.id}/cancel`, reload)));
  box.querySelectorAll(".exRep").forEach(b => b.addEventListener("click", () => expViewReplenishment(b.dataset.id, reload)));
  box.querySelectorAll(".exTxnCancel").forEach(b => b.addEventListener("click", () =>
    expCancelPrompt("Cancel Fund Entry", `/expense-funds/txns/${b.dataset.id}/cancel`, reload)));
  if (opts.finance) {
    box.querySelector("#exRelease").addEventListener("click", () => openFundTxnForm("RELEASE", d.employee, reload));
    box.querySelector("#exReturn").addEventListener("click", () => openFundTxnForm("RETURN", d.employee, reload));
  }
}

function expSubmitPrompt(d, uid, done) {
  const pend = d.expenses.filter(e => e.status === "PENDING");
  openModal("Submit for Replenishment", `
    <p style="margin-top:0">These <b>${pend.length}</b> expense(s) will be sent to Accounting for review. The Replenishment
      Summary (funds received, total expenses and balance) is generated automatically.</p>
    <div class="table-wrap"><table><thead><tr><th>Date</th><th>Category</th><th>Description</th><th>Amount</th><th>Receipt</th></tr></thead><tbody>
    ${pend.map(e => `<tr><td>${esc(e.expense_date)}</td><td>${esc(e.category)}</td><td>${esc(e.description)}</td>
      <td>${money(e.amount)}</td><td>${e.attachments.length ? "\u2714" : `<span class="badge danger">missing</span>`}</td></tr>`).join("")}
    <tr style="font-weight:700"><td colspan="3">TOTAL</td><td>${money(pend.reduce((a, e) => a + e.amount, 0))}</td><td></td></tr>
    </tbody></table></div>
    <div class="field" style="margin-top:8px"><label>Notes <span style="font-weight:400;color:var(--muted)">(optional)</span></label><input id="exSubNotes"></div>
    <div class="modal-actions"><button class="btn" onclick="closeModal()">Cancel</button>
      <button class="btn green" id="exSubGo">Submit</button></div>`, (mb) => {
    expWide(mb, "760px");
    document.getElementById("exSubGo").addEventListener("click", async () => {
      try {
        const r = await api("/expense-replenishments", { method: "POST",
          body: { user_id: uid || undefined, notes: document.getElementById("exSubNotes").value } });
        toast(`Submitted ${r.rep_no}`, "success");
        done();
        expShowReplenishment(r, done);
      } catch (e) {}
    });
  });
}

// ------------------------------------------------------------------ release / return fund (Accounting)
async function openFundTxnForm(type, employee, done) {
  const o = await expOptions();
  const today = expToday();
  const isRel = type === "RELEASE";
  openModal(isRel ? "Release Fund to Employee" : "Record Cash Returned", `
    <div class="grid grid-2">
      <div class="field" style="grid-column:1/-1"><label>Employee</label>
        ${employee ? `<input value="${esc(employee.name)}" disabled>`
          : `<select id="ftUser"><option value="">— choose —</option>${o.employees.map(u =>
              `<option value="${u.id}">${esc(u.name)} (${esc(u.role)}${u.location_name ? " · " + esc(u.location_name) : ""})</option>`).join("")}</select>`}</div>
      <div class="field"><label>Date</label><input type="date" id="ftDate" value="${today}" max="${today}"></div>
      <div class="field"><label>Amount</label><input type="number" id="ftAmt" step="0.01" min="0" inputmode="decimal"></div>
      <div class="field"><label>${isRel ? "Given through" : "Returned through"}</label><select id="ftMethod">${o.methods.map(m => `<option>${esc(m)}</option>`).join("")}</select></div>
      <div class="field"><label>Reference <span style="font-weight:400;color:var(--muted)">(voucher / GCash ref / cheque #)</span></label><input id="ftRef"></div>
    </div>
    <div class="field"><label>${isRel ? "Purpose" : "Notes"}</label><input id="ftPurpose" placeholder="${isRel ? "e.g. Revolving fund for fuel and toll — Truck 2" : "e.g. Unused fund returned"}"></div>
    <div class="modal-actions"><button class="btn" onclick="closeModal()">Cancel</button>
      <button class="btn green" id="ftSave">${isRel ? "Release Fund" : "Save"}</button></div>`, () => {
    document.getElementById("ftSave").addEventListener("click", async () => {
      const user_id = employee ? employee.id : document.getElementById("ftUser").value;
      if (!user_id) { toast("Choose the employee", "error"); return; }
      try {
        const r = await api("/expense-funds/txns", { method: "POST", body: {
          txn_type: type, user_id, txn_date: document.getElementById("ftDate").value,
          amount: document.getElementById("ftAmt").value, method: document.getElementById("ftMethod").value,
          reference: document.getElementById("ftRef").value, purpose: document.getElementById("ftPurpose").value } });
        closeModal(); toast(`${r.txn_no} saved`, "success"); done();
      } catch (e) {}
    });
  });
}

// ------------------------------------------------------------------ release from own fund (e.g. Supervisor)
async function openSubReleaseForm(type, employee, available, done) {
  const o = await expOptions();
  const today = expToday();
  const isRel = type === "RELEASE";
  openModal(isRel ? "Release from My Fund to an Employee" : `Cash Returned to Me — ${esc(employee.name)}`, `
    <p style="margin-top:0;font-size:13px">${isRel
      ? `This comes out of <b>your</b> fund. You can release up to your balance on hand: <b>${money(available)}</b>.
         The employee confirms receipt and records their own expenses with receipts.`
      : `${esc(employee.name)} holds <b>${money(available)}</b>. The cash they give back goes back to your fund.`}</p>
    <div class="grid grid-2">
      ${isRel ? `<div class="field" style="grid-column:1/-1"><label>Employee</label>
        <select id="srUser"><option value="">— choose —</option>${o.employees.filter(u => u.id !== state.user.id).map(u =>
          `<option value="${u.id}">${esc(u.name)} (${esc(u.role)}${u.location_name ? " · " + esc(u.location_name) : ""})</option>`).join("")}</select></div>` : ""}
      <div class="field"><label>Date</label><input type="date" id="srDate" value="${today}" max="${today}"></div>
      <div class="field"><label>Amount</label><input type="number" id="srAmt" step="0.01" min="0" max="${Math.max(available, 0)}" inputmode="decimal"></div>
      <div class="field"><label>${isRel ? "Given through" : "Returned through"}</label><select id="srMethod">${o.methods.map(m => `<option>${esc(m)}</option>`).join("")}</select></div>
      <div class="field"><label>Reference <span style="font-weight:400;color:var(--muted)">(optional)</span></label><input id="srRef"></div>
    </div>
    <div class="field"><label>${isRel ? "Purpose" : "Notes"}</label><input id="srPurpose" placeholder="${isRel ? "e.g. Fuel and toll for delivery — Truck 3" : "e.g. Unused fund"}"></div>
    <div class="modal-actions"><button class="btn" onclick="closeModal()">Cancel</button>
      <button class="btn green" id="srSave">${isRel ? "Release" : "Save"}</button></div>`, () => {
    document.getElementById("srSave").addEventListener("click", async () => {
      const user_id = employee ? employee.id : document.getElementById("srUser").value;
      const amount = Number(document.getElementById("srAmt").value);
      if (!user_id) { toast("Choose the employee", "error"); return; }
      if (!(amount > 0)) { toast("Enter the amount", "error"); return; }
      if (amount > available + 0.009) { toast(`Only ${money(available)} available`, "error"); return; }
      try {
        const r = await api("/expense-funds/sub-release", { method: "POST", body: {
          txn_type: type, user_id, amount, txn_date: document.getElementById("srDate").value,
          method: document.getElementById("srMethod").value, reference: document.getElementById("srRef").value,
          purpose: document.getElementById("srPurpose").value } });
        closeModal(); toast(`${r.txn_no} saved`, "success"); done();
      } catch (e) {}
    });
  });
}

// ------------------------------------------------------------------ replenishment summary
async function expViewReplenishment(id, done) {
  expShowReplenishment(await api(`/expense-replenishments/${id}`), done);
}

function expShowReplenishment(r, done) {
  const canCancel = r.status === "SUBMITTED";
  openModal(`Replenishment ${esc(r.rep_no)}`, `
    <div style="max-height:62vh;overflow:auto">${expSummaryHtml(r, true)}</div>
    <div class="modal-actions">
      ${canCancel ? `<button class="btn danger" id="rpCancel">Cancel request</button>` : ""}
      <span style="flex:1"></span>
      <button class="btn" onclick="closeModal()">Close</button>
      <button class="btn green" id="rpPrint">\u{1F5A8} Print</button></div>`, (mb) => {
    expWide(mb);
    document.getElementById("rpPrint").addEventListener("click", () => printDocument(expSummaryHtml(r, false)));
    if (canCancel) document.getElementById("rpCancel").addEventListener("click", () =>
      expCancelPrompt("Cancel Replenishment Request", `/expense-replenishments/${r.id}/cancel`, done || (() => {})));
  });
}

function expDocHeader(title, sub) {
  return `<div style="text-align:center"><img src="/images/logo.png" style="height:46px"><h2 style="margin:4px 0">GREAT UNLI FOOD CORP.</h2>
    <div>Solane LPG Distributor</div><h3 style="margin:10px 0 2px">${title}</h3><div>${sub || ""}</div></div>`;
}

// The auto-generated Replenishment Summary (screen and print).
function expSummaryHtml(r, screen) {
  const s = r.summary;
  const td = "padding:4px 6px;border:1px solid #bbb";
  const live = r.expenses.filter(e => ["SUBMITTED", "APPROVED"].includes(e.status));
  return `<div style="font-family:Arial,sans-serif;font-size:12px;${screen ? "" : "max-width:760px;margin:auto"}">
    ${expDocHeader("EXPENSE REPLENISHMENT SUMMARY", `${esc(r.rep_no)}${r.status === "CANCELLED" ? " — CANCELLED" : r.status === "SUBMITTED" ? " — FOR REVIEW" : ""}`)}
    <table style="width:100%;margin:10px 0">
      <tr><td>Employee:</td><td><b>${esc(r.employee_name)}</b> (${esc(r.employee_role || "")})</td><td>Location:</td><td>${esc(r.location_name || "")}</td></tr>
      <tr><td>Period:</td><td>${esc(r.period_from)} to ${esc(r.period_to)}</td><td>Submitted:</td><td>${esc(r.ts)}${r.submitted_by_name && r.submitted_by !== r.user_id ? ` by ${esc(r.submitted_by_name)}` : ""}</td></tr>
    </table>
    <table style="width:100%;max-width:460px;border-collapse:collapse;margin:0 auto 12px">
      <tr><td style="${td}">Beginning balance (${esc(r.period_from)})</td><td style="${td}" align="right">${money(s.beginning_balance)}</td></tr>
      <tr><td style="${td}">Add: Total budget / funds received</td><td style="${td}" align="right">${money(s.funds_received)}</td></tr>
      ${s.cash_returned ? `<tr><td style="${td}">Less: Cash returned</td><td style="${td}" align="right">(${money(s.cash_returned)})</td></tr>` : ""}
      ${s.given_out ? `<tr><td style="${td}">Less: Released to other employees</td><td style="${td}" align="right">(${money(s.given_out)})</td></tr>` : ""}
      ${s.given_back ? `<tr><td style="${td}">Add: Cash returned by those employees</td><td style="${td}" align="right">${money(s.given_back)}</td></tr>` : ""}
      <tr><td style="${td}">Less: Total expenses</td><td style="${td}" align="right">(${money(s.total_expense)})</td></tr>
      <tr style="font-weight:700;background:#f1f4f7"><td style="${td}">BALANCE ON HAND (${esc(r.period_to)})</td><td style="${td}" align="right">${money(s.ending_balance)}</td></tr>
      ${r.after_review ? `
      <tr><td style="${td}">Add: Rejected expenses (back on balance)</td><td style="${td}" align="right">${money(r.after_review.rejected_back)}</td></tr>
      <tr><td style="${td}">Add: Replenishment released</td><td style="${td}" align="right">${money(r.after_review.replenished)}</td></tr>
      <tr style="font-weight:700;background:#e8f6ee"><td style="${td}">NEW BALANCE AFTER REPLENISHMENT</td><td style="${td}" align="right">${money(r.after_review.new_balance)}</td></tr>` : ""}
    </table>
    <div style="font-weight:700;margin:6px 0 4px">Expenses in this request (${r.expense_count})</div>
    <table style="width:100%;border-collapse:collapse">
      <tr style="background:#f1f4f7"><th style="${td}" align="left">Date</th><th style="${td}" align="left">Expense #</th><th style="${td}" align="left">Category</th>
        <th style="${td}" align="left">Description / Paid to</th><th style="${td}" align="left">OR #</th><th style="${td}" align="right">Amount</th>
        <th style="${td}">${screen ? "Receipt" : "Files"}</th><th style="${td}">Status</th></tr>
      ${r.expenses.map(e => `<tr style="${e.status === "REJECTED" ? "color:#999;text-decoration:line-through" : ""}">
        <td style="${td}">${esc(e.expense_date)}</td><td style="${td}">${esc(e.expense_no)}</td><td style="${td}">${esc(e.category)}</td>
        <td style="${td}">${esc(e.description)}${e.payee ? ` — ${esc(e.payee)}` : ""}</td><td style="${td}">${esc(e.receipt_no || "")}</td>
        <td style="${td}" align="right">${money(e.amount)}</td>
        <td style="${td}" align="center">${screen ? expAttLinks(e.attachments) : e.attachments.length}</td>
        <td style="${td};text-decoration:none">${e.status === "SUBMITTED" ? "For review" : esc(e.status)}${e.review_notes ? `<br><span style="font-size:10.5px">${esc(e.review_notes)}</span>` : ""}</td></tr>`).join("")}
      <tr style="font-weight:700"><td style="${td}" colspan="5">TOTAL SUBMITTED</td><td style="${td}" align="right">${money(r.total_expense)}</td><td style="${td}" colspan="2"></td></tr>
      ${r.status === "REPLENISHED" ? `
        <tr><td style="${td}" colspan="5">Approved</td><td style="${td}" align="right">${money(r.approved_total)}</td><td style="${td}" colspan="2"></td></tr>
        ${r.rejected_total ? `<tr><td style="${td}" colspan="5">Rejected (back on the employee's balance)</td><td style="${td}" align="right">${money(r.rejected_total)}</td><td style="${td}" colspan="2"></td></tr>` : ""}
        <tr style="font-weight:700"><td style="${td}" colspan="5">REPLENISHED (released to employee)</td><td style="${td}" align="right">${money(r.replenished_amount)}</td><td style="${td}" colspan="2"></td></tr>` : ""}
    </table>
    ${r.by_category.length ? `<div style="font-weight:700;margin:10px 0 4px">By category</div>
      <table style="border-collapse:collapse">${r.by_category.map(c => `<tr><td style="${td}">${esc(c.category)}</td><td style="${td}" align="right">${money(c.amount)}</td></tr>`).join("")}</table>` : ""}
    ${r.funds.length ? `<div style="font-weight:700;margin:10px 0 4px">Funds in the period</div>
      <table style="width:100%;border-collapse:collapse">${r.funds.map(t => `<tr><td style="${td}">${esc(t.txn_date)}</td><td style="${td}">${esc(t.txn_no)}</td>
        <td style="${td}">${t.user_id !== r.user_id ? (t.txn_type === "RELEASE" ? "Released to " : "Returned by ") + esc(t.employee_name)
          : (t.txn_type === "RELEASE" ? "Received" + (t.source_name ? " from " + esc(t.source_name) : "") : "Returned" + (t.source_name ? " to " + esc(t.source_name) : ""))}</td><td style="${td}">${esc(t.purpose || "")} · ${esc(t.method || "")}</td>
        <td style="${td}" align="right">${money(t.amount)}</td></tr>`).join("")}</table>` : ""}
    ${r.notes ? `<p><b>Notes:</b> ${esc(r.notes)}</p>` : ""}
    ${r.review_notes ? `<p><b>Accounting notes:</b> ${esc(r.review_notes)}</p>` : ""}
    ${r.cancel_reason ? `<p><b>Cancelled:</b> ${esc(r.cancel_reason)}</p>` : ""}
    <p style="font-size:11px;color:#555">Balance on hand today: <b>${money(r.current_balance)}</b>. Receipts are attached to each expense in the system.</p>
    <table style="width:100%;margin-top:36px;text-align:center"><tr>
      <td style="width:33%">_____________________<br>${esc(r.employee_name)}<br>Prepared / Liquidated by</td>
      <td style="width:33%">_____________________<br>${esc(r.reviewed_by_name || "")}<br>Reviewed &amp; Approved by</td>
      <td>_____________________<br>${esc(r.employee_name)}<br>Replenishment received by</td></tr></table>
  </div>`;
}

function expStatementHtml(d) {
  const s = d.statement;
  const td = "padding:4px 6px;border:1px solid #bbb";
  const rows = [
    ...d.txns.filter(t => t.status === "POSTED").map(t => {
      const out = t.source_user_id === d.employee.id && t.user_id !== d.employee.id;
      const desc = out
        ? (t.txn_type === "RELEASE" ? `Released to ${t.employee_name}` : `Cash returned by ${t.employee_name}`)
        : (t.txn_type === "RELEASE" ? "Fund received" + (t.source_name ? ` from ${t.source_name}` : "") : "Cash returned" + (t.source_name ? ` to ${t.source_name}` : ""));
      const plus = out ? t.txn_type === "RETURN" : t.txn_type === "RELEASE";
      return { date: t.txn_date, ref: t.txn_no, desc: desc + (t.purpose ? " — " + t.purpose : ""),
        inn: plus ? t.amount : 0, out: plus ? 0 : t.amount };
    }),
    ...d.expenses.filter(e => ["PENDING", "SUBMITTED", "APPROVED"].includes(e.status)
      && (!d.period.from || e.expense_date >= d.period.from) && (!d.period.to || e.expense_date <= d.period.to))
      .map(e => ({ date: e.expense_date, ref: e.expense_no, desc: `${e.category}: ${e.description}`, inn: 0, out: e.amount })),
  ].sort((a, b) => a.date.localeCompare(b.date) || a.ref.localeCompare(b.ref));
  let bal = s.beginning_balance;
  return `<div style="font-family:Arial,sans-serif;font-size:12px;max-width:760px;margin:auto">
    ${expDocHeader("EXPENSE FUND STATEMENT", `${esc(d.employee.name)} · ${d.period.from || d.period.to ? `${esc(d.period.from || "start")} to ${esc(d.period.to || expToday())}` : "all time"}`)}
    <table style="width:100%;border-collapse:collapse;margin-top:10px">
      <tr style="background:#f1f4f7"><th style="${td}" align="left">Date</th><th style="${td}" align="left">Ref #</th><th style="${td}" align="left">Details</th>
        <th style="${td}" align="right">Received</th><th style="${td}" align="right">Spent / Returned</th><th style="${td}" align="right">Balance</th></tr>
      <tr><td style="${td}" colspan="5"><i>Beginning balance</i></td><td style="${td}" align="right">${money(bal)}</td></tr>
      ${rows.map(x => { bal += x.inn - x.out; return `<tr><td style="${td}">${esc(x.date)}</td><td style="${td}">${esc(x.ref)}</td><td style="${td}">${esc(x.desc)}</td>
        <td style="${td}" align="right">${x.inn ? money(x.inn) : ""}</td><td style="${td}" align="right">${x.out ? money(x.out) : ""}</td>
        <td style="${td}" align="right">${money(bal)}</td></tr>`; }).join("")}
      <tr style="font-weight:700"><td style="${td}" colspan="3">TOTAL</td><td style="${td}" align="right">${money(s.funds_received + s.given_back)}</td>
        <td style="${td}" align="right">${money(s.total_expense + s.cash_returned + s.given_out)}</td><td style="${td}" align="right">${money(s.ending_balance)}</td></tr>
    </table>
    <table style="width:100%;margin-top:36px;text-align:center"><tr>
      <td style="width:50%">_____________________<br>${esc(d.employee.name)}<br>Employee</td>
      <td>_____________________<br><br>Accounting</td></tr></table>
  </div>`;
}

// ------------------------------------------------------------------ review (Accounting)
async function expReview(id, done) {
  const r = await api(`/expense-replenishments/${id}`);
  const o = await expOptions();
  const lines = r.expenses.filter(e => e.status === "SUBMITTED");
  openModal(`Review ${esc(r.rep_no)} — ${esc(r.employee_name)}`, `
    <div style="max-height:60vh;overflow:auto">
    <div class="grid grid-4" style="margin-bottom:10px">
      <div class="card stat-card"><div class="label">Beginning</div><div class="value" style="font-size:18px">${money(r.summary.beginning_balance)}</div></div>
      <div class="card stat-card green"><div class="label">Funds received</div><div class="value" style="font-size:18px">${money(r.summary.funds_received)}</div></div>
      <div class="card stat-card danger"><div class="label">Expenses</div><div class="value" style="font-size:18px">${money(r.summary.total_expense)}</div></div>
      <div class="card stat-card"><div class="label">Balance</div><div class="value" style="font-size:18px">${money(r.summary.ending_balance)}</div></div>
    </div>
    <p style="font-size:12.5px;color:var(--muted);margin:0 0 6px">Check each receipt. A rejected expense goes back on the employee's balance
      (they return the cash or submit a valid receipt). Period ${esc(r.period_from)} to ${esc(r.period_to)}.</p>
    <div class="table-wrap"><table><thead><tr><th>Date</th><th>Category / Description</th><th>OR #</th><th>Amount</th><th>Receipt</th><th>Decision</th></tr></thead><tbody>
    ${lines.map(e => `<tr data-id="${e.id}" data-amt="${e.amount}">
      <td>${esc(e.expense_date)}<br><span style="font-size:11px;color:var(--muted)">${esc(e.expense_no)}</span></td>
      <td style="white-space:normal;min-width:160px"><b>${esc(e.category)}</b><br>${esc(e.description)}${e.payee ? `<br><span style="font-size:11.5px;color:var(--muted)">${esc(e.payee)}</span>` : ""}</td>
      <td>${esc(e.receipt_no || "")}</td><td><b>${money(e.amount)}</b></td><td>${expAttLinks(e.attachments)}</td>
      <td style="min-width:200px;white-space:normal"><select class="rvDec" style="width:100%;display:block"><option value="APPROVED">\u2714 Approve</option><option value="REJECTED">\u2716 Reject</option></select>
        <input class="rvNote" placeholder="Reason (required if rejected)" style="margin-top:4px;width:100%;display:none;box-sizing:border-box"></td></tr>`).join("")}
    </tbody></table></div>
    <div class="grid grid-2" style="margin-top:10px">
      <div class="field"><label>Approved total</label><input id="rvApproved" disabled></div>
      <div class="field"><label>Replenish (release to employee)</label><input type="number" step="0.01" min="0" id="rvRelease">
        <div style="font-size:11.5px;color:var(--muted)">Default = approved total, so the fund is back to its full amount. 0 = don't release now.</div></div>
      <div class="field"><label>Released through</label><select id="rvMethod">${o.methods.map(m => `<option>${esc(m)}</option>`).join("")}</select></div>
      <div class="field"><label>Reference (voucher / GCash ref / cheque #)</label><input id="rvRef"></div>
    </div>
    <div class="field"><label>Notes</label><input id="rvNotes"></div>
    </div>
    <div class="modal-actions"><button class="btn" onclick="closeModal()">Cancel</button>
      <button class="btn green" id="rvSave">Approve &amp; Replenish</button></div>`, (mb) => {
    expWide(mb, "960px");
    const relIn = document.getElementById("rvRelease");
    let touched = false;
    relIn.addEventListener("input", () => { touched = true; });
    const recalc = () => {
      let ap = 0;
      mb.querySelectorAll("tr[data-id]").forEach(tr => {
        const rej = tr.querySelector(".rvDec").value === "REJECTED";
        tr.querySelector(".rvNote").style.display = rej ? "block" : "none";
        if (!rej) ap += Number(tr.dataset.amt);
      });
      document.getElementById("rvApproved").value = money(ap);
      if (!touched) relIn.value = ap.toFixed(2);
    };
    mb.querySelectorAll(".rvDec").forEach(s => s.addEventListener("change", recalc));
    recalc();
    document.getElementById("rvSave").addEventListener("click", async () => {
      const payload = [...mb.querySelectorAll("tr[data-id]")].map(tr => ({ expense_id: Number(tr.dataset.id),
        decision: tr.querySelector(".rvDec").value, notes: tr.querySelector(".rvNote").value }));
      if (payload.some(x => x.decision === "REJECTED" && !x.notes.trim())) { toast("Give the reason for each rejected expense", "error"); return; }
      try {
        const res = await api(`/expense-replenishments/${id}/review`, { method: "POST", body: {
          lines: payload, release_amount: relIn.value, method: document.getElementById("rvMethod").value,
          reference: document.getElementById("rvRef").value, notes: document.getElementById("rvNotes").value } });
        toast(`${res.rep_no} replenished`, "success");
        done();
        expShowReplenishment(res, done);
      } catch (e) {}
    });
  });
}

// ------------------------------------------------------------------ pages
async function renderMyExpenseFund(c) {
  c.innerHTML = `<div id="exBox">Loading...</div>`;
  expAccountView(c.querySelector("#exBox"), null, {});
}

async function renderExpenseFunds(c) {
  const tabs = [["summary", "Employees & Balances"], ["review", "For Review"], ["requests", "All Requests"]];
  state.expTab = state.expTab || "summary";
  c.innerHTML = `<div class="card" style="margin-bottom:12px;display:flex;gap:6px;flex-wrap:wrap">
      ${tabs.map(([k, l]) => `<button class="btn small exTab" data-t="${k}">${l}</button>`).join("")}
      <span style="flex:1"></span><button class="btn green" id="exRelTop">\u{1F4B8} Release Fund</button>
    </div><div id="exBody">Loading...</div>`;
  const body = c.querySelector("#exBody");
  const show = () => {
    c.querySelectorAll(".exTab").forEach(b => b.classList.toggle("green", b.dataset.t === state.expTab));
    ({ summary: expTabSummary, review: (b) => expTabRequests(b, "SUBMITTED"), requests: (b) => expTabRequests(b, "ALL") })[state.expTab](body);
  };
  c.querySelectorAll(".exTab").forEach(b => b.addEventListener("click", () => { state.expTab = b.dataset.t; show(); }));
  c.querySelector("#exRelTop").addEventListener("click", () => openFundTxnForm("RELEASE", null, show));
  show();
}

async function expTabSummary(body) {
  state.expSumF = state.expSumF || { from: expMonthStart(), to: expToday(), location_id: "" };
  const f = state.expSumF;
  body.innerHTML = "Loading...";
  const qs = new URLSearchParams({ from: f.from, to: f.to });
  if (f.location_id) qs.set("location_id", f.location_id);
  const d = await api("/expense-funds/summary?" + qs.toString());
  const t = d.totals;
  body.innerHTML = `
    <div class="card" style="margin-bottom:12px;display:flex;gap:8px;align-items:end;flex-wrap:wrap">
      <div class="field" style="margin:0"><label>From</label><input type="date" id="esFrom" value="${f.from}"></div>
      <div class="field" style="margin:0"><label>To</label><input type="date" id="esTo" value="${f.to}"></div>
      <div class="field" style="margin:0"><label>Location</label><select id="esLoc"><option value="">All locations</option>
        ${state.locations.map(l => `<option value="${l.id}" ${String(l.id) === String(f.location_id) ? "selected" : ""}>${esc(l.name)}</option>`).join("")}</select></div>
      <button class="btn" id="esRun">Show</button><button class="btn" id="esPrint">\u{1F5A8} Print Summary</button>
      ${d.awaiting_review ? `<span class="badge warn" style="margin-left:auto">${d.awaiting_review} request(s) waiting for review</span>` : ""}
    </div>
    <div class="grid grid-4" style="margin-bottom:12px">
      <div class="card stat-card green"><div class="label">Released by Accounting</div><div class="value">${money(t.company_released)}</div></div>
      <div class="card stat-card danger"><div class="label">Expenses</div><div class="value">${money(t.total_expense)}</div></div>
      <div class="card stat-card"><div class="label">Returned to Accounting</div><div class="value">${money(t.company_returned)}</div></div>
      <div class="card stat-card"><div class="label">Still with employees</div><div class="value">${money(t.ending_balance)}</div></div>
    </div>
    <div class="table-wrap"><table><thead><tr><th>Employee</th><th>Location</th><th>Beginning</th><th>Funds received</th>
      <th>Returned</th><th>Released to others</th><th>Expenses</th><th>Balance</th><th>Waiting</th><th></th></tr></thead><tbody>
    ${d.rows.length ? d.rows.map(r => `<tr>
      <td><b>${esc(r.name)}</b><br><span style="font-size:11.5px;color:var(--muted)">${esc(r.role)}${r.active ? "" : " · inactive"}</span></td>
      <td>${esc(r.location_name || "")}</td><td>${money(r.beginning_balance)}</td><td>${money(r.funds_received)}</td>
      <td>${money(r.cash_returned)}</td><td>${r.given_out ? money(r.given_out) : ""}</td><td>${money(r.total_expense)}</td><td><b>${expBal(r.ending_balance)}</b></td>
      <td style="font-size:12px">${r.pending_count ? `<span class="badge warn">${r.pending_count} not submitted · ${money(r.pending_amount)}</span><br>` : ""}
        ${r.submitted_count ? `<span class="badge blue">${r.submitted_count} for review · ${money(r.submitted_amount)}</span><br>` : ""}
        ${r.unconfirmed_count ? `<span class="badge gray">${r.unconfirmed_count} fund not confirmed</span>` : ""}</td>
      <td><button class="btn small esOpen" data-id="${r.user_id}">Open</button></td></tr>`).join("")
      : `<tr><td colspan="10" style="color:var(--muted)">No funds released yet. Press <b>Release Fund</b> to give one to an employee.</td></tr>`}
    ${d.rows.length ? `<tr style="font-weight:700;background:var(--bg)"><td colspan="2">TOTAL</td><td>${money(t.beginning_balance)}</td><td>${money(t.funds_received)}</td>
      <td>${money(t.cash_returned)}</td><td>${money(t.given_out)}</td><td>${money(t.total_expense)}</td><td>${money(t.ending_balance)}</td><td colspan="2"></td></tr>` : ""}
    </tbody></table></div>`;
  body.querySelector("#esRun").addEventListener("click", () => {
    f.from = body.querySelector("#esFrom").value; f.to = body.querySelector("#esTo").value;
    f.location_id = body.querySelector("#esLoc").value; expTabSummary(body);
  });
  body.querySelector("#esPrint").addEventListener("click", () => printDocument(expFundsSummaryHtml(d, f)));
  body.querySelectorAll(".esOpen").forEach(b => b.addEventListener("click", () => {
    state.expPeriod = { from: f.from, to: f.to };
    expAccountView(body, b.dataset.id, { finance: true, back: () => expTabSummary(body) });
  }));
}

function expFundsSummaryHtml(d, f) {
  const td = "padding:4px 6px;border:1px solid #bbb";
  const loc = f.location_id ? (state.locations.find(l => String(l.id) === String(f.location_id)) || {}).name : "All locations";
  const t = d.totals;
  return `<div style="font-family:Arial,sans-serif;font-size:12px;max-width:900px;margin:auto">
    ${expDocHeader("EXPENSE FUND SUMMARY", `${esc(f.from)} to ${esc(f.to)} · ${esc(loc || "")}`)}
    <table style="width:100%;border-collapse:collapse;margin-top:10px">
      <tr style="background:#f1f4f7"><th style="${td}" align="left">Employee</th><th style="${td}" align="left">Location</th>
        <th style="${td}" align="right">Beginning</th><th style="${td}" align="right">Funds received</th><th style="${td}" align="right">Returned</th>
        <th style="${td}" align="right">Released to others</th><th style="${td}" align="right">Expenses</th><th style="${td}" align="right">Balance</th><th style="${td}" align="right">Not yet liquidated</th></tr>
      ${d.rows.map(r => `<tr><td style="${td}">${esc(r.name)}</td><td style="${td}">${esc(r.location_name || "")}</td>
        <td style="${td}" align="right">${money(r.beginning_balance)}</td><td style="${td}" align="right">${money(r.funds_received)}</td>
        <td style="${td}" align="right">${money(r.cash_returned)}</td><td style="${td}" align="right">${money(r.given_out)}</td><td style="${td}" align="right">${money(r.total_expense)}</td>
        <td style="${td}" align="right"><b>${money(r.ending_balance)}</b></td><td style="${td}" align="right">${money(r.pending_amount + r.submitted_amount)}</td></tr>`).join("")}
      <tr style="font-weight:700"><td style="${td}" colspan="2">TOTAL</td><td style="${td}" align="right">${money(t.beginning_balance)}</td>
        <td style="${td}" align="right">${money(t.funds_received)}</td><td style="${td}" align="right">${money(t.cash_returned)}</td><td style="${td}" align="right">${money(t.given_out)}</td>
        <td style="${td}" align="right">${money(t.total_expense)}</td><td style="${td}" align="right">${money(t.ending_balance)}</td>
        <td style="${td}" align="right">${money(t.pending_amount + t.submitted_amount)}</td></tr>
    </table>
    <p style="font-size:11px;color:#555">Balance = Beginning + Funds received − Returned − Released to other employees (net of cash they gave back) − Expenses
      (rejected and cancelled expenses not counted). Released by Accounting: ${money(t.company_released)}; returned to Accounting: ${money(t.company_returned)}.
      “Not yet liquidated” = expenses recorded but not yet approved (all dates).</p>
    <table style="width:100%;margin-top:36px;text-align:center"><tr>
      <td style="width:50%">_____________________<br>${esc(state.user.name)}<br>Prepared by</td>
      <td>_____________________<br><br>Noted by</td></tr></table>
  </div>`;
}

async function expTabRequests(body, status) {
  body.innerHTML = "Loading...";
  const rows = await api("/expense-replenishments?status=" + status);
  const reload = () => expTabRequests(body, status);
  body.innerHTML = `
    ${status === "SUBMITTED" ? `<p style="color:var(--muted);font-size:13px;margin:0 0 8px">Replenishment requests submitted by employees.
      Open one to check the receipts, approve / reject each expense and release the replenishment.</p>` : ""}
    <div class="table-wrap"><table><thead><tr><th>Request #</th><th>Employee</th><th>Location</th><th>Period</th>
      <th>Expenses</th><th>Approved</th><th>Released</th><th>Status</th><th></th></tr></thead><tbody>
    ${rows.length ? rows.map(r => `<tr style="${r.status === "CANCELLED" ? "opacity:.55" : ""}">
      <td>${esc(r.rep_no)}<br><span style="font-size:11px;color:var(--muted)">${esc(r.ts)}</span></td>
      <td>${esc(r.employee_name)}</td><td>${esc(r.location_name || "")}</td>
      <td style="font-size:12.5px">${esc(r.period_from)} to ${esc(r.period_to)}</td>
      <td>${money(r.total_expense)} <span style="font-size:11.5px;color:var(--muted)">(${r.expense_count})</span></td>
      <td>${r.approved_total != null ? money(r.approved_total) : ""}</td><td>${r.replenished_amount != null ? money(r.replenished_amount) : ""}</td>
      <td>${expBadge(r.status)}${r.reviewed_by_name ? `<br><span style="font-size:11px;color:var(--muted)">${esc(r.reviewed_by_name)}</span>` : ""}</td>
      <td style="white-space:nowrap">${r.status === "SUBMITTED" ? `<button class="btn small green rqReview" data-id="${r.id}">Review</button>` : ""}
        <button class="btn small rqView" data-id="${r.id}">View / Print</button></td></tr>`).join("")
      : `<tr><td colspan="9" style="color:var(--muted)">${status === "SUBMITTED" ? "Nothing waiting for review." : "No requests yet."}</td></tr>`}
    </tbody></table></div>`;
  body.querySelectorAll(".rqReview").forEach(b => b.addEventListener("click", () => expReview(b.dataset.id, reload)));
  body.querySelectorAll(".rqView").forEach(b => b.addEventListener("click", () => expViewReplenishment(b.dataset.id, reload)));
}
