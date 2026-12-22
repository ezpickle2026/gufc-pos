// ================================================================== LPG PRICE MOVEMENT
// Plant cost and selling price of the 1.4kg, 11kg and 50kg tanks, plus the
// 50kg best price (the offer to commercial clients), by effective date.
// Set the base price once, then enter adjustments (+/-). A selling price
// adjustment also moves the POS price on its effective date. A wrong entry is
// cancelled with a reason and recorded again; everything is in the Audit Log.
// Reuses the Analysis page's chart styles and tooltip (analytics.js).

const LP_KINDS = {
  PLANT: { label: "Plant cost", color: "#f47230" },
  SELLING: { label: "Selling price", color: "#257de0" },
  BEST: { label: "Best price", color: "#00b894" },
};

function lpDate(iso, short) {
  const [y, m, d] = iso.split("-").map(Number);
  return new Date(y, m - 1, d).toLocaleDateString("en-US", short
    ? { month: "short", day: "numeric", year: "2-digit" } : { month: "short", day: "numeric", year: "numeric" });
}
function lpPreset(key) {
  const t = new Date(), y = t.getFullYear(), m = t.getMonth();
  return {
    last_3: [anIso(new Date(y, m - 2, 1)), ""],
    last_12: [anIso(new Date(y, m - 11, 1)), ""],
    this_year: [`${y}-01-01`, ""],
    last_year: [`${y - 1}-01-01`, `${y - 1}-12-31`],
    all: ["", ""],
  }[key];
}
// Up is bad for a cost and neutral for our own prices, so only the plant cost is coloured.
function lpChange(v, kind, prev) {
  if (v === null || v === undefined) return `<span style="color:var(--muted)">first entry</span>`;
  if (v === 0) return `<span style="color:var(--muted)">no change</span>`;
  const color = kind !== "PLANT" ? "var(--text)" : v > 0 ? "var(--danger)" : "var(--green-dark)";
  const pct = prev ? ` (${v > 0 ? "+" : "\u2212"}${Math.abs(v / prev * 100).toFixed(1)}%)` : "";
  return `<span style="color:${color};font-weight:600">${v > 0 ? "\u25B2 +" : "\u25BC \u2212"}${money(Math.abs(v))}${pct}</span>`;
}
function lpMargin(v) {
  if (v === null || v === undefined) return "\u2014";
  return v < 0 ? `<b style="color:var(--danger)">\u26A0 \u2212${money(-v)}</b>` : money(v);
}

async function renderLpgPrices(c) {
  if (!state.lpF) {
    const [from, to] = lpPreset("last_12");
    state.lpF = { preset: "last_12", from, to, size: "11" };
  }
  const f = state.lpF;
  c.innerHTML = `
    <div class="card" style="margin-bottom:14px;display:flex;gap:8px;align-items:end;flex-wrap:wrap">
      <div class="field" style="margin:0"><label>Period</label><select id="lpPreset">
        ${[["last_3", "Last 3 months"], ["last_12", "Last 12 months"], ["this_year", "This year"],
           ["last_year", "Last year"], ["all", "All"], ["custom", "Custom dates"]]
          .map(([k, l]) => `<option value="${k}" ${f.preset === k ? "selected" : ""}>${l}</option>`).join("")}</select></div>
      <div class="field" style="margin:0"><label>From</label><input type="date" id="lpFrom" value="${esc(f.from)}"></div>
      <div class="field" style="margin:0"><label>To</label><input type="date" id="lpTo" value="${esc(f.to)}"></div>
      <span style="flex:1"></span>
      <a class="btn" id="lpXlsx">\u{1F4CA} Excel</a>
      <a class="btn" id="lpPdf">\u{1F4C4} PDF</a>
      <button class="btn hidden" id="lpBase">Set Base Price</button>
      <button class="btn green hidden" id="lpAdj">\u00B1 Price Adjustment</button>
    </div>
    <div id="lpBody">Loading...</div>
    <div id="lpTip" class="an-tip hidden"></div>`;
  const $ = s => c.querySelector(s);
  let data = null, seq = 0;

  const draw = () => {
    $("#lpBody").innerHTML = lpBodyHtml(data, f.size);
    ["#lpBase", "#lpAdj"].forEach(s => $(s).classList.toggle("hidden", !data.can_edit));
    anWireCharts($("#lpBody"), $("#lpTip"));
    $("#lpBody").querySelectorAll(".an-tab").forEach(b => b.addEventListener("click", () => { f.size = b.dataset.k; draw(); }));
    $("#lpBody").querySelectorAll("[data-cancel]").forEach(b => b.addEventListener("click", () =>
      lpCancelForm(Number(b.dataset.cancel), b.dataset.label, b.dataset.pos, load)));
  };
  const load = async () => {
    const q = new URLSearchParams();
    if (f.from) q.set("from", f.from);
    if (f.to) q.set("to", f.to);
    $("#lpXlsx").href = `/api/lpg-prices/export?format=xlsx&${q}`;
    $("#lpPdf").href = `/api/lpg-prices/export?format=pdf&${q}`;
    const my = ++seq;
    try {
      const r = await api(`/lpg-prices?${q}`);
      if (my !== seq || !c.contains($("#lpBody"))) return;
      data = r;
    } catch (e) { if (my === seq && !data) $("#lpBody").innerHTML = ""; return; }
    draw();
  };
  $("#lpPreset").addEventListener("change", e => {
    f.preset = e.target.value;
    const r = lpPreset(f.preset);
    if (!r) return;
    [f.from, f.to] = r;
    $("#lpFrom").value = f.from; $("#lpTo").value = f.to;
    load();
  });
  ["#lpFrom", "#lpTo"].forEach(s => $(s).addEventListener("change", () => {
    f.preset = "custom"; $("#lpPreset").value = "custom";
    f.from = $("#lpFrom").value; f.to = $("#lpTo").value;
    load();
  }));
  $("#lpBase").addEventListener("click", () => lpPriceForm(data, "BASE", load));
  $("#lpAdj").addEventListener("click", () => lpPriceForm(data, "ADJUST", load));
  await load();
}

function lpBodyHtml(data, size) {
  const sel = data.sizes.find(s => s.size === size) || data.sizes[0];
  const cards = data.sizes.map(s => {
    const rows = s.kinds.map(k => {
      const e = s.current[k];
      return `<div style="padding:8px 0;border-top:1px solid var(--border)">
        <div style="display:flex;justify-content:space-between;gap:8px;align-items:baseline">
          <span style="font-size:13px"><i style="display:inline-block;width:10px;height:10px;border-radius:2px;background:${LP_KINDS[k].color};margin-right:6px"></i>${LP_KINDS[k].label}</span>
          <b style="font-size:18px">${e ? money(e.price) : "\u2014"}</b></div>
        ${e ? `<div style="display:flex;justify-content:space-between;gap:8px;font-size:11.5px;color:var(--muted);flex-wrap:wrap">
          <span>since ${lpDate(e.date)}</span><span>${lpChange(e.change, k, e.previous)}</span></div>` : ""}
        ${k !== "PLANT" && s.margins[k] !== null ? `<div style="font-size:11.5px;color:var(--muted);text-align:right">Margin over plant: ${lpMargin(s.margins[k])}</div>` : ""}
      </div>`;
    }).join("");
    const up = s.upcoming.map(e => `<div style="font-size:12px;margin-top:4px"><span class="badge blue">Upcoming</span>
      ${LP_KINDS[e.kind].label} ${money(e.price)} on ${lpDate(e.date)}</div>`).join("");
    const sell = s.current.SELLING;
    const diff = sell ? s.products.filter(p => Math.abs(p.price - sell.price) > 0.009) : [];
    const pos = diff.length ? `<div style="font-size:12px;margin-top:8px;color:var(--warn)">\u26A0 Different price in Products (POS):
      ${diff.map(p => `${esc(p.name)} ${money(p.price)}`).join(", ")}</div>` : "";
    return `<div class="card"><div class="an-h" style="font-size:16px">${s.label}</div>${rows}${up}${pos}</div>`;
  }).join("");

  const stats = sel.kinds.filter(k => sel.summary[k]).map(k => {
    const m = sel.summary[k];
    return `<tr><td>${LP_KINDS[k].label}</td><td style="text-align:right">${money(m.start)}</td><td style="text-align:right">${money(m.end)}</td>
      <td style="text-align:right">${m.change ? lpChange(m.change, k, m.start) : "no change"}</td>
      <td style="text-align:right">${money(m.low)}</td><td style="text-align:right">${money(m.high)}</td></tr>`;
  }).join("");

  const right = `style="text-align:right"`;
  const hist = [...sel.timeline].reverse().map(d => `<tr>
      <td>${lpDate(d.date)}${d.upcoming ? ` <span class="badge blue">Upcoming</span>` : ""}</td>
      ${sel.kinds.map(k => {
        const e = d.entries[k], p = d.prices[k];
        if (!e) return `<td style="text-align:right;color:var(--muted)">${p === undefined ? "\u2014" : money(p)}</td>`;
        return `<td ${right}><b>${money(e.price)}</b>${data.can_edit && (!e.pos_status || data.can_change_pos) ? ` <button class="btn small" style="padding:1px 6px" title="Cancel this entry"
            aria-label="Cancel this entry" data-cancel="${e.id}" data-pos="${e.pos_status || ""}" data-label="${esc(`${sel.label} ${LP_KINDS[k].label} ${money(e.price)}, effective ${lpDate(e.date)}`)}">\u2715</button>` : ""}
          <div style="font-size:11.5px">${lpChange(e.change, k, e.previous)}</div>
          ${e.mode === "BASE" ? `<span class="badge gray">Base price</span>` : e.pos_status === "APPLIED" ? `<span class="badge green">POS updated</span>`
            : e.pos_status === "PENDING" ? `<span class="badge blue">POS on ${lpDate(e.date, true)}</span>` : ""}</td>`;
      }).join("")}
      <td ${right}>${lpMargin(d.margins.SELLING)}</td>
      ${sel.kinds.includes("BEST") ? `<td ${right}>${lpMargin(d.margins.BEST)}</td>` : ""}
      <td style="white-space:normal;min-width:140px">${esc([...new Set(Object.values(d.entries).map(e => e.notes).filter(Boolean))].join("; "))}
        <div style="font-size:11.5px;color:var(--muted)">${esc([...new Set(Object.values(d.entries).map(e => e.by).filter(Boolean))].join(", "))}</div></td></tr>`).join("");

  const cancelled = data.cancelled.filter(r => r.size === sel.size);
  return `<div class="grid grid-3" style="margin-bottom:16px">${cards}</div>
    <div class="an-tabs">${data.sizes.map(s => `<button class="an-tab ${s === sel ? "active" : ""}" data-k="${s.size}">${s.label}</button>`).join("")}</div>
    <div class="card" style="margin-bottom:14px"><div class="an-h">${sel.label} price movement</div>${lpChart(sel, data)}</div>
    ${stats ? `<div class="card" style="margin-bottom:14px"><div class="an-h">${sel.label} summary for the period</div><div class="table-wrap"><table>
      <thead><tr><th>Price</th><th ${right}>Start</th><th ${right}>End</th><th ${right}>Movement</th><th ${right}>Lowest</th><th ${right}>Highest</th></tr></thead>
      <tbody>${stats}</tbody></table></div></div>` : ""}
    <div class="card" style="margin-bottom:14px"><div class="an-h">${sel.label} history</div>
      ${hist ? `<div class="table-wrap"><table><thead><tr><th>Effective</th>${sel.kinds.map(k => `<th ${right}>${LP_KINDS[k].label}</th>`).join("")}
        <th ${right}>Selling margin</th>${sel.kinds.includes("BEST") ? `<th ${right}>Best margin</th>` : ""}<th>Notes</th></tr></thead><tbody>${hist}</tbody></table></div>
        <div style="font-size:11.5px;color:var(--muted);margin-top:6px">Gray = no new price that day; the earlier price is still in effect. Margin = price less plant cost.</div>`
      : `<p style="color:var(--muted);margin:0">No price recorded for this period.</p>`}
      ${cancelled.length ? `<details style="margin-top:10px;font-size:13px"><summary>Cancelled entries (${cancelled.length})</summary>
        ${cancelled.map(r => `<div style="margin-top:6px"><s>${LP_KINDS[r.kind].label} ${money(r.price)}, effective ${lpDate(r.effective_date)}</s>
          \u2014 ${esc(r.cancel_reason)} <span style="color:var(--muted)">(${esc(r.cancelled_by_name || "")})</span></div>`).join("")}</details>` : ""}
    </div>`;
}

// Step lines on a true time scale: a price holds until the next entry.
// One chart per tank size because their price levels are far apart.
function lpChart(s, data) {
  const day = iso => Date.parse(iso + "T00:00:00Z") / 864e5;
  const dates = s.timeline.map(d => d.date);
  const hasOpening = Object.keys(s.opening).length > 0;
  if (!dates.length && !hasOpening) return `<p style="color:var(--muted);margin:0">No price recorded for this period.</p>`;
  const startIso = hasOpening && data.from ? data.from : dates[0];
  let endIso = data.to && data.to < data.today ? data.to : data.today;
  if (dates.length && dates[dates.length - 1] > endIso) endIso = dates[dates.length - 1];
  if (endIso < startIso) endIso = startIso;
  const x0 = day(startIso), span = Math.max(day(endIso) - x0, 1);

  const vals = [...Object.values(s.opening), ...s.timeline.flatMap(d => Object.values(d.entries).map(e => e.price))];
  let lo = Math.min(...vals), hi = Math.max(...vals);
  const raw = Math.max(hi - lo, hi * 0.04) / 4, mag = Math.pow(10, Math.floor(Math.log10(raw)));
  const step = [1, 2, 2.5, 5, 10].find(m => m * mag >= raw) * mag;
  lo = Math.max(0, Math.floor(lo / step - 0.25) * step); hi = Math.ceil(hi / step + 0.25) * step;

  // Drawn at the real width of the screen, so the text stays readable on a phone.
  const W = Math.max(300, Math.min(1100, document.getElementById("content").clientWidth - 78));
  const H = 270, L = 62, R = 74, T = 12, B = 30, pw = W - L - R, ph = H - T - B;
  const X = d => L + (d - x0) / span * pw, Y = v => T + (hi - v) / (hi - lo) * ph;
  const dec = step < 1 ? 2 : 0;
  let grid = "";
  for (let i = 0; lo + i * step <= hi + step / 1000; i++) {
    const v = lo + i * step;
    grid += `<line class="an-grid" x1="${L}" x2="${W - R}" y1="${Y(v)}" y2="${Y(v)}"/>
      <text class="an-tick" x="${L - 8}" y="${Y(v) + 3.5}" text-anchor="end">\u20b1${v.toLocaleString("en-PH", { minimumFractionDigits: dec, maximumFractionDigits: dec })}</text>`;
  }
  const isoOf = d => new Date(d * 864e5).toISOString().slice(0, 10);
  const nT = Math.min(W < 500 ? 2 : 5, Math.max(1, Math.round(span)));
  for (let i = 0; i <= nT; i++) {
    const d = Math.round(x0 + span * i / nT);
    grid += `<text class="an-tick" x="${X(d)}" y="${H - 8}" text-anchor="${i === 0 ? "start" : i === nT ? "end" : "middle"}">${lpDate(isoOf(d), true)}</text>`;
  }
  const ends = [];
  const lines = s.kinds.map(k => {
    let path = "", dots = "", last = s.opening[k];
    if (last !== undefined) path = `M${X(x0)},${Y(last)}`;
    for (const d of s.timeline) {
      const e = d.entries[k];
      if (!e) continue;
      const x = X(day(d.date));
      path += path ? `H${x}V${Y(e.price)}` : `M${x},${Y(e.price)}`;
      dots += `<circle cx="${x}" cy="${Y(e.price)}" r="4" fill="${LP_KINDS[k].color}" stroke="#fff" stroke-width="2"/>`;
      last = e.price;
    }
    if (last === undefined) return "";
    ends.push({ y: Y(last), v: last });
    return `<path d="${path}H${X(x0 + span)}" fill="none" stroke="${LP_KINDS[k].color}" stroke-width="2" stroke-linejoin="round"/>${dots}`;
  }).join("");
  ends.sort((a, b) => a.y - b.y).forEach((e, i) => { if (i) e.y = Math.max(e.y, ends[i - 1].y + 13); });
  const over = ends.length ? Math.max(0, ends[ends.length - 1].y - (T + ph)) : 0;
  const labels = ends.map(e => `<text class="an-val" x="${W - R + 7}" y="${e.y - over + 4}">${money(e.v)}</text>`).join("");

  const today = day(data.today);
  const mark = today > x0 && today < x0 + span ? `<line x1="${X(today)}" x2="${X(today)}" y1="${T}" y2="${T + ph}" stroke="#6b7785" stroke-dasharray="3 3"/>
    <text class="an-tick" x="${X(today) - 4}" y="${T + 9}" text-anchor="end">Today</text>` : "";
  // One hover band per price change, wide as the time those prices were in effect.
  const bands = (hasOpening && startIso !== dates[0] ? [{ date: startIso, prices: s.opening }] : []).concat(s.timeline);
  const hits = bands.map((b, i) => {
    const a = X(day(b.date)), z = i + 1 < bands.length ? X(day(bands[i + 1].date)) : W - R;
    const tip = [`From ${lpDate(b.date)}`, ...s.kinds.filter(k => b.prices[k] !== undefined)
      .map(k => `${LP_KINDS[k].color}|${LP_KINDS[k].label}|${money(b.prices[k])}`)].join("~");
    return `<g class="an-hit" data-tip="${esc(tip)}"><rect x="${a}" y="${T}" width="${Math.max(z - a, 6)}" height="${ph}" fill="transparent"/></g>`;
  }).join("");
  return `<div class="an-legend">${s.kinds.map(k => `<span><i style="background:${LP_KINDS[k].color}"></i>${LP_KINDS[k].label}</span>`).join("")}</div>
    <svg class="an-svg" viewBox="0 0 ${W} ${H}" role="img" aria-label="${s.label} price movement; figures are in the history table">
      ${grid}${mark}${lines}${labels}${hits}</svg>`;
}

// mode "BASE": type the price itself. mode "ADJUST": type how much it goes up
// or down; the new price is computed, and the selling price also moves the POS.
function lpPriceForm(data, mode, done) {
  const adjust = mode === "ADJUST";
  const field = (s, k) => {
    const last = s.newest[k], name = `${s.label} ${LP_KINDS[k].label}`;
    if (!adjust) {
      // First selling price: start from what the POS charges now, if that is one price.
      const pos = [...new Set(s.products.map(p => p.price))];
      const start = k === "SELLING" && !last && pos.length === 1 ? pos[0].toFixed(2) : "";
      return `<div class="field"><label>${LP_KINDS[k].label}</label>
        <input type="number" min="0.01" step="0.01" inputmode="decimal" data-kind="${k}" aria-label="${name}" value="${start}"
          placeholder="${last ? last.price.toFixed(2) : "0.00"}">
        <div data-info="${k}" style="font-size:11.5px;min-height:15px">${start ? "From the POS price" : ""}</div></div>`;
    }
    const block = !last ? "Set the base price first" : k === "SELLING" && !data.can_change_pos ? "Accounting / Admin only" : "";
    return `<div class="field"><label>${LP_KINDS[k].label}${last ? ` <span style="font-weight:400">${money(last.price)}</span>` : ""}</label>
      <div style="display:flex;gap:4px"><select data-sign="${k}" aria-label="${name}: up or down" style="width:62px;flex:none;padding-left:6px;padding-right:2px" ${block ? "disabled" : ""}>
          <option value="1">\u25B2 +</option><option value="-1">\u25BC \u2212</option></select>
        <input type="number" min="0.01" step="0.01" inputmode="decimal" data-kind="${k}" aria-label="${name} adjustment" placeholder="0.00" style="min-width:0" ${block ? "disabled" : ""}></div>
      <div data-info="${k}" style="font-size:11.5px;min-height:15px;color:var(--muted)">${block}</div></div>`;
  };
  openModal(adjust ? "Price Adjustment" : "Set Base Price", `
    <div class="grid grid-2">
      <div class="field"><label>Effective date</label><input type="date" id="lfDate" value="${esc(data.today)}"></div>
      <div class="field"><label>Notes (optional)</label><input id="lfNotes" maxlength="500" placeholder="e.g. Plant price advisory"></div>
    </div>
    <p style="font-size:12.5px;color:var(--muted);margin:0 0 8px">${adjust
      ? "Enter how much each price goes up or down. Leave the others blank."
      : "Enter the starting prices. After this, use Price Adjustment for every change."}</p>
    ${data.sizes.map(s => `<div style="border-top:1px solid var(--border);padding-top:10px" data-size="${s.size}">
      <div class="an-h">${s.label}</div>
      <div class="grid grid-3">${s.kinds.map(k => field(s, k)).join("")}</div>
      <div data-pos style="font-size:12px;margin-bottom:8px"></div></div>`).join("")}
    <div style="font-size:12px;color:var(--muted)">${adjust
      ? "A selling price adjustment also changes the POS price on the effective date. Plant cost and best price don't."
      : "The base price does not change the POS price."}</div>
    <div class="modal-actions"><button class="btn" onclick="closeModal()">Cancel</button>
      <button class="btn green" id="lfSave">Save</button></div>`, (mb) => {
    memoWide(mb, "680px");
    const valueOf = (box, k) => {
      const el = box.querySelector(`[data-kind="${k}"]`);
      if (el.value === "") return null;
      return Number(el.value) * (adjust ? Number(box.querySelector(`[data-sign="${k}"]`).value) : 1);
    };
    const cents = v => Math.round(v * 100) / 100;
    const refresh = () => data.sizes.forEach(s => {
      const box = mb.querySelector(`[data-size="${s.size}"]`), now = {};
      s.kinds.forEach(k => {
        const v = valueOf(box, k), last = s.newest[k];
        now[k] = v === null ? (last ? last.price : null) : adjust ? cents(last.price + v) : v;
      });
      s.kinds.forEach(k => {
        const v = valueOf(box, k), last = s.newest[k], parts = [];
        if (box.querySelector(`[data-kind="${k}"]`).disabled) return;
        if (v !== null && adjust) parts.push(`New price: <b style="color:var(--text)">${money(now[k])}</b>`);
        if (v !== null && last) parts.push(lpChange(cents(now[k] - last.price), k, last.price));
        if (v !== null && now[k] <= 0) parts.push(`<b style="color:var(--danger)">\u26A0 Must be more than zero</b>`);
        if (k !== "PLANT" && now[k] !== null && now.PLANT !== null && now[k] < now.PLANT)
          parts.push(`<b style="color:var(--danger)">\u26A0 Below plant cost</b>`);
        if (k === "BEST" && now.BEST !== null && now.SELLING !== null && now.BEST > now.SELLING)
          parts.push(`<b style="color:var(--warn)">\u26A0 Above selling price</b>`);
        box.querySelector(`[data-info="${k}"]`).innerHTML = parts.join("<br>");
      });
      const v = adjust ? valueOf(box, "SELLING") : null, day = mb.querySelector("#lfDate").value;
      // Adjustments still waiting for their date reach the POS before this one.
      const waiting = s.upcoming.filter(e => e.pos_status === "PENDING").reduce((t, e) => t + e.change, 0);
      const early = adjust && s.kinds.find(k => valueOf(box, k) && day && day < s.newest[k].date);
      box.querySelector("[data-pos]").innerHTML = early
        ? `<span style="color:var(--danger)">\u26A0 ${LP_KINDS[early].label} already has a price effective ${lpDate(s.newest[early].date)}. Use that date or later, or cancel that entry first.</span>`
        : !v ? "" : s.products.length
        ? `<b>POS ${day > data.today ? `on ${lpDate(day)}` : "now"}:</b> ` + s.products.map(p =>
          `${esc(p.name)} ${money(p.price)} \u2192 <b>${money(cents(p.price + waiting + v))}</b>`).join(", ")
        : `<span style="color:var(--warn)">\u26A0 No ${s.label} product in the POS to update.</span>`;
    });
    mb.addEventListener("input", refresh);
    const btn = mb.querySelector("#lfSave");
    btn.addEventListener("click", async () => {
      const prices = {};
      for (const el of mb.querySelectorAll("[data-kind]")) {
        if (el.validity.badInput || Number(el.value) < 0) { toast(`${el.getAttribute("aria-label")}: enter a valid number`, "error"); el.focus(); return; }
        const box = el.closest("[data-size]");
        if (el.value !== "") (prices[box.dataset.size] ||= {})[el.dataset.kind] = valueOf(box, el.dataset.kind);
      }
      btn.disabled = true;
      try {
        const r = await api("/lpg-prices", { method: "POST", body: { mode,
          effective_date: mb.querySelector("#lfDate").value, notes: mb.querySelector("#lfNotes").value, prices } });
        closeModal();
        toast(r.pos.length ? `Saved. POS price updated: ${r.pos.map(p => `${p.name} ${money(p.new)}`).join(", ")}` : "Saved", "success");
        done();
      } catch (e) { btn.disabled = false; }
    });
  });
}

function lpCancelForm(id, label, pos, done) {
  openModal("Cancel price entry", `<p>${esc(label)}</p>
    ${pos === "APPLIED" ? `<p style="font-size:13px;color:var(--warn)">\u26A0 The POS price also goes back to what it was before this adjustment.</p>` : ""}
    <div class="field"><label>Reason</label><input id="lcReason" placeholder="Why is this entry wrong?"></div>
    <div class="modal-actions"><button class="btn" onclick="closeModal()">Back</button>
      <button class="btn danger" id="lcGo">Cancel entry</button></div>`, (mb) => {
    mb.querySelector("#lcGo").addEventListener("click", async () => {
      try {
        const r = await api(`/lpg-prices/${id}/cancel`, { method: "POST", body: { reason: mb.querySelector("#lcReason").value } });
        closeModal();
        toast(r.restored.length ? `Entry cancelled. POS price put back: ${r.restored.join(", ")}` : "Entry cancelled", "success");
        if (r.kept.length) toast(`Not put back because the price was changed in Products: ${r.kept.join(", ")}`, "error");
        done();
      } catch (e) {}
    });
  });
}
