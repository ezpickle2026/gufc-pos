// ================================================================== MEMORANDUM
// Accounting / Manager / Admin write memos on the company letterhead and
// print them. Control number GUFC-YYYY-MM-NNN (the sequence restarts every
// month). The Noted by / Approved by signatories are printed on every memo.
// Never deleted — cancelled with a reason; everything is in the Audit Log.

const MEMO_NOTED_BY = [
  ["Brando F. Rivera", "General Manager"],
  ["Rose Marie Santos", "DBV - Administrative Head"],
  ["Rosallia Domingo", "DBV - Accounting Manager"],
];
const MEMO_APPROVED_BY = [["Xandrei Luigi Cruz", "CEDO"]];

function memoToday() {
  const d = new Date();
  return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
}
function memoLongDate(iso) {
  if (!iso) return "";
  const [y, m, d] = iso.split("-").map(Number);
  return new Date(y, m - 1, d).toLocaleDateString("en-US", { year: "numeric", month: "long", day: "numeric" });
}
function memoWide(mb, w = "860px") {
  const m = mb && mb.closest(".modal");
  if (m) { m.style.maxWidth = w; m.style.width = "96vw"; }
}

// The memo itself, on the letterhead (screen preview and print).
function memoHtml(m, screen) {
  const sig = (name, title) => `<td style="vertical-align:bottom;padding:0 8px">
      <div style="border-top:1px solid #000;margin:0 auto;width:90%;padding-top:3px">
        <b>${esc(name)}</b><br><span style="font-size:11.5px">${esc(title)}</span></div></td>`;
  const row = (label, val) => `<tr><td style="width:90px;padding:3px 0;font-weight:700;vertical-align:top">${label}</td>
      <td style="width:14px;vertical-align:top">:</td><td style="padding:3px 0">${val}</td></tr>`;
  const cancelled = m.status === "CANCELLED";
  return `<div class="memo-doc" style="font-family:Arial,sans-serif;font-size:13px;color:#000;position:relative;${screen ? "" : "max-width:760px;margin:auto"}">
    <style>.memo-doc table td{border:none !important;background:none !important}</style>
    ${cancelled ? `<div style="position:absolute;top:38%;left:0;right:0;text-align:center;font-size:72px;font-weight:700;
        color:rgba(200,0,0,.18);transform:rotate(-20deg);pointer-events:none">CANCELLED</div>` : ""}
    <div style="display:flex;align-items:center;gap:14px;border-bottom:3px double #000;padding-bottom:8px">
      <img src="/images/logo.png" style="height:70px">
      <div style="flex:1">
        <div style="font-size:22px;font-weight:700;letter-spacing:.5px">GREAT UNLI FOOD CORP.</div>
        <div style="font-size:12px">Solane LPG Distributor</div>
      </div>
    </div>
    <div style="text-align:center;margin:16px 0 4px;font-size:20px;font-weight:700;letter-spacing:4px">MEMORANDUM</div>
    <div style="text-align:center;margin-bottom:14px">Control No.: <b>${esc(m.memo_no)}</b></div>
    <table style="border-collapse:collapse;width:100%">
      ${row("TO", esc(m.to_text))}
      ${row("FROM", esc(m.from_text))}
      ${m.cc_text ? row("CC", esc(m.cc_text)) : ""}
      ${row("DATE", esc(memoLongDate(m.memo_date)))}
      ${row("SUBJECT", `<b>${esc(m.subject)}</b>`)}
    </table>
    <div style="border-top:1px solid #000;margin:10px 0 14px"></div>
    <div style="white-space:pre-wrap;line-height:1.55;text-align:justify;min-height:${screen ? "80px" : "260px"}">${esc(m.body)}</div>
    <div style="page-break-inside:avoid;break-inside:avoid;margin-top:40px">
      <div style="font-weight:700;margin-bottom:38px">Noted by:</div>
      <table style="width:100%;text-align:center;border-collapse:collapse;table-layout:fixed"><tr>
        ${MEMO_NOTED_BY.map(([n, t]) => sig(n, t)).join("")}</tr></table>
      <div style="font-weight:700;margin:34px 0 38px">Approved by:</div>
      <table style="width:100%;text-align:center;border-collapse:collapse;table-layout:fixed"><tr>
        ${MEMO_APPROVED_BY.map(([n, t]) => sig(n, t)).join("")}<td></td><td></td></tr></table>
    </div>
    ${cancelled && screen ? `<p style="color:var(--danger);margin-top:14px"><b>Cancelled</b> by ${esc(m.cancelled_by_name || "")}
        (${esc(m.cancelled_at || "")}): ${esc(m.cancel_reason || "")}</p>` : ""}
  </div>`;
}

async function renderMemos(c) {
  state.memoF = state.memoF || { month: memoToday().slice(0, 7), q: "", status: "" };
  const f = state.memoF;
  c.innerHTML = `
    <div class="card" style="margin-bottom:12px;display:flex;gap:8px;align-items:end;flex-wrap:wrap">
      <div class="field" style="margin:0"><label>Month</label><input type="month" id="mmMonth" value="${esc(f.month)}"></div>
      <div class="field" style="margin:0;flex:1;min-width:180px"><label>Search</label>
        <input id="mmQ" placeholder="Control no., subject, to, from, message" value="${esc(f.q)}"></div>
      <div class="field" style="margin:0"><label>Status</label><select id="mmStatus">
        <option value="">All</option><option value="ACTIVE" ${f.status === "ACTIVE" ? "selected" : ""}>Active</option>
        <option value="CANCELLED" ${f.status === "CANCELLED" ? "selected" : ""}>Cancelled</option></select></div>
      <button class="btn" id="mmGo">Show</button>
      <span style="flex:1"></span>
      <button class="btn green" id="mmNew">\u{1F4DD} New Memo</button>
    </div>
    <div class="card"><div id="mmList">Loading...</div></div>`;
  const load = async () => {
    f.month = c.querySelector("#mmMonth").value;
    f.q = c.querySelector("#mmQ").value.trim();
    f.status = c.querySelector("#mmStatus").value;
    const qs = new URLSearchParams();
    if (f.month) qs.set("month", f.month);
    if (f.q) qs.set("q", f.q);
    if (f.status) qs.set("status", f.status);
    const box = c.querySelector("#mmList");
    box.innerHTML = "Loading...";
    const rows = await api("/memos?" + qs.toString());
    box.innerHTML = rows.length ? `<div class="table-wrap"><table><thead><tr>
        <th>Control No.</th><th>Date</th><th>Subject</th><th>To</th><th>Prepared by</th><th>Status</th><th></th></tr></thead><tbody>
      ${rows.map(r => `<tr>
        <td><b>${esc(r.memo_no)}</b></td><td>${esc(r.memo_date)}</td>
        <td style="white-space:normal;min-width:180px">${esc(r.subject)}</td>
        <td style="white-space:normal">${esc(r.to_text)}</td><td>${esc(r.created_by_name || "")}</td>
        <td><span class="badge ${r.status === "ACTIVE" ? "green" : "gray"}">${esc(r.status)}</span></td>
        <td style="white-space:nowrap">
          <button class="btn small mmView" data-id="${r.id}">View / Print</button>
          ${r.status === "ACTIVE" ? `<button class="btn small mmEdit" data-id="${r.id}">Edit</button>` : ""}
        </td></tr>`).join("")}
      </tbody></table></div>`
      : `<p style="color:var(--muted);margin:0">No memos for this filter.</p>`;
    box.querySelectorAll(".mmView").forEach(b => b.addEventListener("click", () => openMemo(b.dataset.id, load)));
    box.querySelectorAll(".mmEdit").forEach(b => b.addEventListener("click", async () => {
      openMemoForm(await api(`/memos/${b.dataset.id}`), load);
    }));
  };
  c.querySelector("#mmGo").addEventListener("click", load);
  c.querySelector("#mmQ").addEventListener("keydown", e => { if (e.key === "Enter") load(); });
  c.querySelector("#mmNew").addEventListener("click", () => openMemoForm(null, load));
  load();
}

async function openMemo(id, done) {
  const m = await api(`/memos/${id}`);
  openModal(`Memorandum ${esc(m.memo_no)}`, `
    <div style="max-height:64vh;overflow:auto;background:#fff;padding:14px;border:1px solid var(--border);border-radius:8px">${memoHtml(m, true)}</div>
    <div style="font-size:11.5px;color:var(--muted);margin-top:6px">Prepared by ${esc(m.created_by_name || "")} (${esc(m.created_at || "")})
      ${m.updated_at ? ` · last edited by ${esc(m.updated_by_name || "")} (${esc(m.updated_at)})` : ""}</div>
    <div class="modal-actions">
      ${m.status === "ACTIVE" ? `<button class="btn danger" id="mmCancel">Cancel memo</button>
        <button class="btn" id="mmEditIn">Edit</button>` : ""}
      <span style="flex:1"></span>
      <button class="btn" onclick="closeModal()">Close</button>
      <button class="btn green" id="mmPrint">\u{1F5A8} Print</button></div>`, (mb) => {
    memoWide(mb);
    document.getElementById("mmPrint").addEventListener("click", () => printDocument(memoHtml(m, false)));
    if (m.status !== "ACTIVE") return;
    document.getElementById("mmEditIn").addEventListener("click", () => openMemoForm(m, done));
    document.getElementById("mmCancel").addEventListener("click", () => {
      openModal(`Cancel ${esc(m.memo_no)}`, `
        <div class="field"><label>Reason</label><input id="mmReason" placeholder="Why is this memo being cancelled?"></div>
        <div class="modal-actions"><button class="btn" onclick="closeModal()">Back</button>
          <button class="btn danger" id="mmDoCancel">Cancel memo</button></div>`, () => {
        document.getElementById("mmDoCancel").addEventListener("click", async () => {
          try {
            await api(`/memos/${m.id}/cancel`, { method: "POST", body: { reason: document.getElementById("mmReason").value } });
            closeModal(); toast("Memo cancelled", "success"); done && done();
          } catch (e) {}
        });
      });
    });
  });
}

async function openMemoForm(m, done) {
  const editing = !!m;
  const me = state.user || {};
  const v = m || { memo_date: memoToday(), to_text: "", from_text: me.name || "", cc_text: "", subject: "", body: "" };
  openModal(editing ? `Edit ${esc(m.memo_no)}` : "New Memorandum", `
    <div style="max-height:66vh;overflow:auto">
    <div class="grid grid-2">
      <div class="field"><label>Date</label><input type="date" id="mfDate" value="${esc(v.memo_date)}" ${editing ? "disabled" : ""}></div>
      <div class="field"><label>Control No.</label><input id="mfNo" disabled value="${editing ? esc(m.memo_no) : "…"}">
        ${editing ? "" : `<div style="font-size:11.5px;color:var(--muted)">Assigned when saved (next number for the month of the date).</div>`}</div>
      <div class="field"><label>To</label><input id="mfTo" value="${esc(v.to_text)}" placeholder="e.g. All Employees"></div>
      <div class="field"><label>From</label><input id="mfFrom" value="${esc(v.from_text)}" placeholder="e.g. Management"></div>
      <div class="field"><label>CC (optional)</label><input id="mfCc" value="${esc(v.cc_text || "")}"></div>
      <div class="field"><label>Subject</label><input id="mfSubject" value="${esc(v.subject)}"></div>
    </div>
    <div class="field"><label>Message</label>
      <textarea id="mfBody" rows="12" style="width:100%;box-sizing:border-box;font-family:inherit;line-height:1.5">${esc(v.body)}</textarea></div>
    <div style="font-size:11.5px;color:var(--muted)">Noted by (${MEMO_NOTED_BY.map(x => x[0]).join(", ")}) and Approved by
      (${MEMO_APPROVED_BY.map(x => x[0]).join(", ")}) are printed at the bottom of every memo.</div>
    </div>
    <div class="modal-actions"><button class="btn" onclick="closeModal()">Cancel</button>
      <button class="btn" id="mfPreview">Preview</button>
      <button class="btn green" id="mfSave">${editing ? "Save changes" : "Save memo"}</button></div>`, (mb) => {
    memoWide(mb);
    const dateIn = document.getElementById("mfDate");
    const refreshNo = async () => {
      if (editing) return;
      try {
        const r = await api(`/memos/next-no?date=${encodeURIComponent(dateIn.value)}`);
        document.getElementById("mfNo").value = r.memo_no;
      } catch (e) {}
    };
    dateIn.addEventListener("change", refreshNo);
    refreshNo();
    const collect = () => ({
      memo_date: dateIn.value,
      to_text: document.getElementById("mfTo").value,
      from_text: document.getElementById("mfFrom").value,
      cc_text: document.getElementById("mfCc").value,
      subject: document.getElementById("mfSubject").value,
      body: document.getElementById("mfBody").value,
    });
    document.getElementById("mfPreview").addEventListener("click", () => {
      const d = collect();
      const w = window.open("", "_blank");
      if (!w) { toast("Allow pop-ups to preview", "error"); return; }
      w.document.write(`<!DOCTYPE html><html><head><title>Preview</title><base href="${location.origin}/"></head>
        <body style="margin:24px">${memoHtml({ ...d, memo_no: editing ? m.memo_no : document.getElementById("mfNo").value,
          status: "ACTIVE" }, false)}</body></html>`);
      w.document.close();
    });
    document.getElementById("mfSave").addEventListener("click", async (e) => {
      e.target.disabled = true;
      try {
        const saved = editing
          ? await api(`/memos/${m.id}`, { method: "PUT", body: collect() })
          : await api("/memos", { method: "POST", body: collect() });
        closeModal();
        toast(`${saved.memo_no} saved`, "success");
        done && done();
        openMemo(saved.id, done);
      } catch (err) { e.target.disabled = false; }
    });
  });
}
