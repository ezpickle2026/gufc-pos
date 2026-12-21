// ================================================================== ANALYSIS
// Accounts Payment Efficiency, Sales Performance, Product Performance and
// Expenses for a period and location. The server builds each analysis
// (KPIs, charts, tables, key findings); this page draws it, and every tab
// exports to Excel, a PDF report or a PowerPoint deck. "Complete report"
// puts all four in one file.

const AN_TABS = [
  ["payments", "Payment Efficiency", "\u{1F4B3}"],
  ["sales", "Sales Performance", "\u{1F4C8}"],
  ["products", "Product Performance", "\u{1F6E2}\uFE0F"],
  ["expenses", "Expenses", "\u{1F4B8}"],
];
const AN_SERIES = ["#257de0", "#f47230", "#00b894", "#f2a600", "#ee7fac", "#008a17", "#6a4ce2", "#ec4647"];
const AN_NAVY = "#0b3d66";
const AN_FINANCE = ["ADMIN", "OPERATION_HEAD", "MANAGER", "ACCOUNTING"];

function anIso(d) { return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10); }
function anPreset(key) {
  const t = new Date(); const y = t.getFullYear(), m = t.getMonth();
  const q = Math.floor(m / 3) * 3;
  const r = {
    this_month: [new Date(y, m, 1), t],
    last_month: [new Date(y, m - 1, 1), new Date(y, m, 0)],
    last_30: [new Date(t.getTime() - 29 * 864e5), t],
    this_quarter: [new Date(y, q, 1), t],
    last_quarter: [new Date(y, q - 3, 1), new Date(y, q, 0)],
    this_year: [new Date(y, 0, 1), t],
    last_year: [new Date(y - 1, 0, 1), new Date(y - 1, 11, 31)],
  }[key];
  return r ? r.map(anIso) : null;
}
function anFmt(v, fmt, short) {
  if (v === null || v === undefined || v === "") return "\u2014";
  if (typeof v !== "number") return esc(v);
  if (short) {
    const a = Math.abs(v);
    if (v === 0) return fmt === "money" ? "\u20b10" : "0";
    const pre = fmt === "money" ? "\u20b1" : "";
    if (a >= 1e6) return pre + (v / 1e6).toFixed(1) + "M";
    if (a >= 1e3) return pre + (v / 1e3).toFixed(a >= 1e4 ? 0 : 1) + "K";
  }
  if (fmt === "money") return money(v);
  if (fmt === "pct") return v.toFixed(1) + "%";
  if (fmt === "days") return v.toFixed(1) + (short ? "" : " days");
  return v.toLocaleString("en-PH", { maximumFractionDigits: 2 });
}
const AN_TONE = { good: "var(--green-dark)", warn: "var(--warn)", bad: "var(--danger)" };

async function renderAnalytics(c) {
  const finance = AN_FINANCE.includes(state.user.role);
  if (!state.anF) {
    const [from, to] = anPreset("this_month");
    state.anF = { tab: "sales", preset: "this_month", from, to, location_id: "" };
  }
  const f = state.anF;
  const locOpts = (state.locations || []).map(l =>
    `<option value="${l.id}" ${String(f.location_id) === String(l.id) ? "selected" : ""}>${esc(l.name)}</option>`).join("");
  c.innerHTML = `
    <div class="card" style="margin-bottom:12px;display:flex;gap:8px;align-items:end;flex-wrap:wrap">
      <div class="field" style="margin:0"><label>Period</label><select id="anPreset">
        ${[["this_month", "This month"], ["last_month", "Last month"], ["last_30", "Last 30 days"],
           ["this_quarter", "This quarter"], ["last_quarter", "Last quarter"], ["this_year", "This year"],
           ["last_year", "Last year"], ["custom", "Custom dates"]]
          .map(([k, l]) => `<option value="${k}" ${f.preset === k ? "selected" : ""}>${l}</option>`).join("")}</select></div>
      <div class="field" style="margin:0"><label>From</label><input type="date" id="anFrom" value="${esc(f.from)}"></div>
      <div class="field" style="margin:0"><label>To</label><input type="date" id="anTo" value="${esc(f.to)}"></div>
      ${finance ? `<div class="field" style="margin:0"><label>Location</label><select id="anLoc">
        <option value="">All locations</option>${locOpts}</select></div>` : ""}
      <button class="btn blue" id="anGo">Show</button>
      <span style="flex:1"></span>
      <div style="display:flex;flex-direction:column;gap:4px;align-items:flex-end">
        <span style="font-size:11.5px;color:var(--muted);font-weight:600">COMPLETE REPORT (all 4)</span>
        <div style="display:flex;gap:6px">
          <a class="btn small" id="anAllXlsx">\u{1F4CA} Excel</a>
          <a class="btn small" id="anAllPdf">\u{1F4C4} PDF</a>
          <a class="btn small green" id="anAllPptx">\u{1F4FD}\uFE0F PowerPoint</a>
        </div>
      </div>
    </div>
    <div class="an-tabs" id="anTabs">${AN_TABS.map(([k, l, i]) =>
      `<button class="an-tab ${f.tab === k ? "active" : ""}" data-k="${k}">${i} ${l}</button>`).join("")}</div>
    <div class="card" style="margin-bottom:12px;display:flex;gap:8px;align-items:center;flex-wrap:wrap">
      <div><b id="anTitle"></b><div id="anSub" style="font-size:12.5px;color:var(--muted)"></div></div>
      <span style="flex:1"></span>
      <a class="btn small" id="anXlsx">\u{1F4CA} Excel</a>
      <a class="btn small" id="anPdf">\u{1F4C4} PDF report</a>
      <a class="btn small green" id="anPptx">\u{1F4FD}\uFE0F PowerPoint</a>
    </div>
    <div id="anBody">Loading...</div>
    <div id="anTip" class="an-tip hidden"></div>`;

  const $ = s => c.querySelector(s);
  const qs = () => {
    const p = new URLSearchParams({ from: f.from, to: f.to });
    if (f.location_id) p.set("location_id", f.location_id);
    return p.toString();
  };
  const setLinks = () => {
    const q = qs();
    $("#anXlsx").href = `/api/analysis/${f.tab}/export?format=xlsx&${q}`;
    $("#anPdf").href = `/api/analysis/${f.tab}/export?format=pdf&${q}`;
    $("#anPptx").href = `/api/analysis/${f.tab}/export?format=pptx&${q}`;
    $("#anAllXlsx").href = `/api/analysis/all/export?format=xlsx&${q}`;
    $("#anAllPdf").href = `/api/analysis/all/export?format=pdf&${q}`;
    $("#anAllPptx").href = `/api/analysis/all/export?format=pptx&${q}`;
  };
  let seq = 0;
  const load = async () => {
    f.from = $("#anFrom").value; f.to = $("#anTo").value;
    if ($("#anLoc")) f.location_id = $("#anLoc").value;
    if (!f.from || !f.to) { toast("Choose the From and To dates", "error"); return; }
    setLinks();
    const body = $("#anBody");
    body.innerHTML = `<div class="card" style="color:var(--muted)">Loading...</div>`;
    const my = ++seq;
    let data;
    try { data = await api(`/analysis/${f.tab}?${qs()}`); } catch (e) { body.innerHTML = ""; return; }
    if (my !== seq) return;  // a newer request is on its way
    const a = data.analyses[0];
    $("#anTitle").textContent = a.title;
    $("#anSub").textContent = a.subtitle;
    body.innerHTML = analysisHtml(a);
    anWireCharts(body, $("#anTip"));
  };
  $("#anPreset").addEventListener("change", e => {
    f.preset = e.target.value;
    const r = anPreset(f.preset);
    if (r) { $("#anFrom").value = r[0]; $("#anTo").value = r[1]; load(); }
  });
  ["#anFrom", "#anTo"].forEach(s => $(s).addEventListener("change", () => { f.preset = "custom"; $("#anPreset").value = "custom"; }));
  $("#anGo").addEventListener("click", load);
  if ($("#anLoc")) $("#anLoc").addEventListener("change", load);
  $("#anTabs").querySelectorAll(".an-tab").forEach(b => b.addEventListener("click", () => {
    f.tab = b.dataset.k;
    $("#anTabs").querySelectorAll(".an-tab").forEach(x => x.classList.toggle("active", x === b));
    load();
  }));
  load();
}

function analysisHtml(a) {
  const tiles = a.kpis.map(k => `<div class="card an-kpi">
      <div class="an-kpi-label">${esc(k.label)}</div>
      <div class="an-kpi-value" style="color:${AN_TONE[k.tone] || "var(--text)"}">${anFmt(k.value, k.fmt)}</div>
      ${k.sub ? `<div class="an-kpi-sub">${esc(k.sub.replace(/PHP /g, "\u20b1"))}</div>` : ""}</div>`).join("");
  const findings = `<div class="card" style="margin-bottom:14px"><div class="an-h">Key findings</div>
      <ul class="an-findings">${a.insights.map(s => `<li>${esc(s.replace(/PHP /g, "\u20b1"))}</li>`).join("")}</ul></div>`;
  const charts = a.charts.map((ch, i) => `<div class="card an-chart"><div class="an-h">${esc(ch.title)}</div>
      ${anChartSvg(ch, i)}</div>`).join("");
  const tables = a.tables.map(t => `<div class="card" style="margin-bottom:14px"><div class="an-h">${esc(t.title)}</div>
      ${t.rows.length ? `<div class="table-wrap"><table><thead><tr>${t.headers.map((h, j) =>
        `<th style="${t.fmts[j] !== "text" ? "text-align:right" : ""}">${esc(h)}</th>`).join("")}</tr></thead><tbody>
        ${t.rows.map(r => {
          const tot = String(r[0]).toUpperCase() === "TOTAL";
          return `<tr style="${tot ? "font-weight:700;background:var(--bg)" : ""}">${r.map((v, j) => {
            const fm = t.fmts[j];
            let cell = fm === "text" ? esc(v) : (v === "" || v === null ? "" : anFmt(v, fm));
            if (t.headers[j] === "Rating") cell = `<span class="badge ${{ Good: "green", Watch: "warn", Poor: "danger" }[v] || "gray"}">${esc(v)}</span>`;
            if (t.headers[j] === "Class" && v) cell = `<span class="badge ${{ A: "green", B: "blue", C: "gray" }[v]}">${esc(v)}</span>`;
            return `<td style="${fm !== "text" ? "text-align:right" : ""}">${cell}</td>`;
          }).join("")}</tr>`;
        }).join("")}</tbody></table></div>`
      : `<p style="color:var(--muted);margin:0">No data for this period.</p>`}</div>`).join("");
  return `<div class="grid grid-4" style="margin-bottom:14px">${tiles}</div>${findings}
    <div class="grid grid-2" style="margin-bottom:14px">${charts}</div>${tables}`;
}

// ---------------------------------------------------------------- charts (inline SVG)
// Thin bars with rounded data-ends from a zero baseline, one value axis,
// recessive grid, a legend only for 2+ series, and a hover tooltip per mark.
function anColor(i, n) { return n === 1 ? AN_NAVY : AN_SERIES[i % AN_SERIES.length]; }

function anChartSvg(ch, idx) {
  const n = ch.series.length;
  const cats = ch.categories || [];
  const all = ch.series.flatMap(s => s.values.map(Number));
  if (!cats.length || !n || !all.some(v => v)) return `<p style="color:var(--muted);margin:8px 0">No data for this period.</p>`;
  const max = Math.max(...all, 0) || 1;
  const nice = anNiceMax(max);
  const legend = n > 1 ? `<div class="an-legend">${ch.series.map((s, i) =>
    `<span><i style="background:${anColor(i, n)}"></i>${esc(s.name)}</span>`).join("")}</div>` : "";
  const tipAttr = (ci) => {
    const lines = ch.series.map((s, i) => `${anColor(i, n)}|${s.name}|${anFmt(Number(s.values[ci]), ch.fmt)}`).join("~");
    return `data-tip="${esc(cats[ci])}~${esc(lines)}"`;
  };

  if (ch.type === "hbar") {
    const rowH = 26, labelW = 150, W = 600, valW = 90;
    const H = cats.length * rowH + 8;
    const plotW = W - labelW - valW;
    let g = "";
    cats.forEach((cat, ci) => {
      const y = 4 + ci * rowH;
      const v = Number(ch.series[0].values[ci]) || 0;
      const w = Math.max(v > 0 ? 3 : 0, (v / nice) * plotW);
      g += `<g class="an-hit" ${tipAttr(ci)}>
        <rect x="0" y="${y}" width="${W}" height="${rowH}" fill="transparent"/>
        <text x="${labelW - 8}" y="${y + rowH / 2 + 4}" text-anchor="end" class="an-lbl">${esc(anTrunc(cat, 24))}</text>
        ${w ? `<path d="${anBarPathH(labelW, y + 5, w, rowH - 10)}" fill="${anColor(0, 1)}"/>` : ""}
        <text x="${labelW + w + 6}" y="${y + rowH / 2 + 4}" class="an-val">${anFmt(v, ch.fmt, true)}</text></g>`;
    });
    return `${legend}<svg viewBox="0 0 ${W} ${H}" class="an-svg" role="img" aria-label="${esc(ch.title)}">
      <line x1="${labelW}" y1="0" x2="${labelW}" y2="${H}" class="an-axis"/>${g}</svg>`;
  }

  const W = 600, H = 240, L = 58, R = 10, T = 10, B = 34;
  const pw = W - L - R, ph = H - T - B;
  const ticks = 4;
  let grid = "";
  for (let i = 0; i <= ticks; i++) {
    const v = nice * i / ticks, y = T + ph - (v / nice) * ph;
    grid += `<line x1="${L}" x2="${W - R}" y1="${y}" y2="${y}" class="${i ? "an-grid" : "an-axis"}"/>
      <text x="${L - 6}" y="${y + 4}" text-anchor="end" class="an-tick">${anFmt(v, ch.fmt, true)}</text>`;
  }
  const step = Math.max(1, Math.ceil(cats.length / Math.floor(pw / 56)));
  const slot = pw / cats.length;
  let xl = "";
  cats.forEach((cat, ci) => {
    if (ci % step) return;
    xl += `<text x="${L + slot * ci + slot / 2}" y="${H - B + 16}" text-anchor="middle" class="an-tick">${esc(anTrunc(cat, 10))}</text>`;
  });
  let marks = "";
  if (ch.type === "line") {
    ch.series.forEach((s, i) => {
      const pts = s.values.map((v, ci) => [L + slot * ci + slot / 2, T + ph - ((Number(v) || 0) / nice) * ph]);
      marks += `<polyline points="${pts.map(p => p.join(",")).join(" ")}" fill="none" stroke="${anColor(i, n)}" stroke-width="2" stroke-linejoin="round"/>`;
      if (cats.length <= 40) marks += pts.map(p => `<circle cx="${p[0]}" cy="${p[1]}" r="3" fill="${anColor(i, n)}" stroke="#fff" stroke-width="1.5"/>`).join("");
    });
  } else {
    const gap = 2, inner = Math.min(28, (slot * 0.72 - gap * (n - 1)) / n);
    ch.series.forEach((s, i) => {
      s.values.forEach((v, ci) => {
        v = Number(v) || 0;
        const h = (v / nice) * ph;
        if (h <= 0) return;
        const x = L + slot * ci + (slot - (inner * n + gap * (n - 1))) / 2 + i * (inner + gap);
        marks += `<path d="${anBarPathV(x, T + ph - h, inner, h)}" fill="${anColor(i, n)}"/>`;
      });
    });
  }
  let hits = "";
  cats.forEach((_, ci) => { hits += `<rect class="an-hit" ${tipAttr(ci)} x="${L + slot * ci}" y="${T}" width="${slot}" height="${ph}" fill="transparent"/>`; });
  return `${legend}<svg viewBox="0 0 ${W} ${H}" class="an-svg" role="img" aria-label="${esc(ch.title)}">${grid}${xl}${marks}${hits}</svg>`;
}

function anTrunc(s, n) { s = String(s); return s.length > n ? s.slice(0, n - 1) + "\u2026" : s; }
function anNiceMax(v) {
  const p = Math.pow(10, Math.floor(Math.log10(v)));
  for (const m of [1, 1.2, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10]) if (m * p >= v) return m * p;
  return 10 * p;
}
// Bars: 4px rounded at the data end, square on the baseline.
function anBarPathV(x, y, w, h) {
  const r = Math.min(4, w / 2, h);
  return `M${x},${y + h} V${y + r} Q${x},${y} ${x + r},${y} H${x + w - r} Q${x + w},${y} ${x + w},${y + r} V${y + h} Z`;
}
function anBarPathH(x, y, w, h) {
  const r = Math.min(4, h / 2, w);
  return `M${x},${y} H${x + w - r} Q${x + w},${y} ${x + w},${y + r} V${y + h - r} Q${x + w},${y + h} ${x + w - r},${y + h} H${x} Z`;
}

function anWireCharts(root, tip) {
  root.querySelectorAll(".an-hit").forEach(el => {
    el.addEventListener("mousemove", e => {
      const [title, ...rest] = el.dataset.tip.split("~");
      tip.innerHTML = `<b>${esc(title)}</b>` + rest.map(l => {
        const [col, name, val] = l.split("|");
        return `<div><i style="background:${col}"></i>${esc(name)}: <b>${esc(val)}</b></div>`;
      }).join("");
      tip.classList.remove("hidden");
      const x = Math.min(e.clientX + 14, window.innerWidth - tip.offsetWidth - 8);
      tip.style.left = x + "px";
      tip.style.top = (e.clientY + 14) + "px";
    });
    el.addEventListener("mouseleave", () => tip.classList.add("hidden"));
  });
}
