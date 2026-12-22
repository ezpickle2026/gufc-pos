// ================================================================== PROJECTED CLIENTS
// Businesses the sales team wants to win: details, the LPG brand they use
// now, average monthly usage, a pin on the map, and a ready one-page LPG
// Supply Proposal with editable products and prices.
// Uses the map helpers of clientmap.js and SWAP_BRANDS of app.js.

const PROSPECT_STATUS = {
  NEW: { label: "New", badge: "blue", color: "#2563EB" },
  CONTACTED: { label: "Contacted", badge: "gray", color: "#6B7280" },
  "PROPOSAL SENT": { label: "Proposal sent", badge: "warn", color: "#FACC15" },
  NEGOTIATION: { label: "Negotiation", badge: "warn", color: "#F97316" },
  WON: { label: "Won", badge: "green", color: "#16A34A" },
  LOST: { label: "Lost", badge: "danger", color: "#DC2626" },
};
const prQty = n => Number(n || 0).toLocaleString("en-PH", { maximumFractionDigits: 2 });
const prStatusBadge = s => `<span class="badge ${PROSPECT_STATUS[s].badge}">${PROSPECT_STATUS[s].label}</span>`;
function prUsageText(p) {
  const parts = [["usage_1_4", "1.4kg"], ["usage_11", "11kg"], ["usage_50", "50kg"]]
    .filter(([k]) => p[k]).map(([k, l]) => `${prQty(p[k])} × ${l}`);
  if (p.usage_other_kg) parts.push(`${prQty(p.usage_other_kg)} kg other`);
  return parts.join(", ");
}
// These forms are long: a stray tap outside must not throw the typing away.
function prKeepOpen(body, width) {
  body.closest(".modal").style.width = width;
  body.closest(".modal-backdrop").addEventListener("click", e => {
    if (e.target.classList.contains("modal-backdrop")) e.stopImmediatePropagation();
  }, true);
}

async function renderProspects(c) {
  c.innerHTML = `
    <div class="grid grid-4" id="prStats" style="margin-bottom:14px"></div>
    <div style="display:flex;gap:8px;margin-bottom:12px;flex-wrap:wrap;align-items:center">
      <input id="prSearch" placeholder="Search name, contact, address, brand" style="flex:1;min-width:200px">
      <select id="prStatus"><option value="">All statuses</option>
        ${Object.entries(PROSPECT_STATUS).map(([k, s]) => `<option value="${k}">${s.label}</option>`).join("")}</select>
      <button class="btn" id="prToggle">\u{1F5FA}\uFE0F Map</button>
      <button class="btn green" id="prNew">+ New Projected Client</button>
    </div>
    <div id="prList">Loading...</div>
    <div id="prMapBox" class="hidden">
      <div id="prLegend" style="display:flex;gap:12px;flex-wrap:wrap;font-size:12.5px;margin-bottom:8px"></div>
      <div id="prMap" style="height:calc(100vh - 330px);min-height:400px;border-radius:10px;border:1px solid var(--border);isolation:isolate;background:#eef1f4"></div></div>`;
  const $ = s => c.querySelector(s);
  let data = null, map = null, layer = null, showMap = false;
  const byId = id => data.prospects.find(p => p.id == id);

  const act = (el, close) => {
    const wire = (attr, fn) => el.querySelectorAll(`[data-${attr}]`).forEach(b =>
      b.onclick = () => { close && close(); fn(byId(b.getAttribute(`data-${attr}`))); });
    wire("pr-edit", p => openProspectForm(p, data, load));
    wire("pr-prop", p => openProposals(p, load));
    wire("pr-del", async p => {
      if (!confirm(`Delete ${p.business_name}${p.proposal_count ? ` and its ${p.proposal_count} proposal(s)` : ""}? This can't be undone.`)) return;
      try { await api(`/prospects/${p.id}`, { method: "DELETE" }); toast("Projected client deleted", "success"); load(); } catch (e) {}
    });
  };

  const filtered = () => {
    const q = $("#prSearch").value.trim().toLowerCase(), s = $("#prStatus").value;
    return data.prospects.filter(p => (!s || p.status === s) && (!q ||
      [p.business_name, p.contact_person, p.phone, p.address, p.current_brand, p.business_type, p.handled_by]
        .some(v => (v || "").toLowerCase().includes(q))));
  };

  const drawList = rows => {
    $("#prList").innerHTML = `<div class="table-wrap"><table><thead><tr>
        <th>Client</th><th>Contact</th><th>Current LPG</th><th>Avg usage / month</th><th>Status</th><th>Location</th><th></th></tr></thead><tbody>
      ${rows.length ? rows.map(p => {
        const open = !["WON", "LOST"].includes(p.status);
        return `<tr><td style="white-space:normal;min-width:170px"><b>${esc(p.business_name)}</b>${p.business_type ? `<br><span style="font-size:12px;color:var(--muted)">${esc(p.business_type)}</span>` : ""}
          ${p.address ? `<br><span style="font-size:12px;color:var(--muted)">${esc(p.address)}</span>` : ""}</td>
        <td>${esc(p.contact_person || "—")}${p.phone ? `<br><span style="font-size:12px">${esc(p.phone)}</span>` : ""}</td>
        <td>${esc(p.current_brand || "—")}${p.current_price ? `<br><span style="font-size:12px;color:var(--muted)">${esc(p.current_price)}</span>` : ""}</td>
        <td>${p.monthly_kg ? `<b>${prQty(p.monthly_kg)} kg</b><br><span style="font-size:12px;color:var(--muted)">${prUsageText(p)}</span>` : "—"}</td>
        <td>${prStatusBadge(p.status)}${open && p.follow_up_date ? `<br><span style="font-size:12px;color:${p.follow_up_date <= data.today ? "var(--danger)" : "var(--muted)"}">Follow up ${esc(p.follow_up_date)}</span>` : ""}</td>
        <td>${p.latitude != null ? `<a href="${directionsUrl(p.latitude, p.longitude)}" target="_blank" rel="noopener">\u{1F4CD} Directions</a>` : `<span style="color:var(--muted);font-size:12.5px">Not pinned</span>`}</td>
        <td><div style="display:flex;gap:6px"><button class="btn small green" data-pr-prop="${p.id}">Proposal${p.proposal_count ? ` (${p.proposal_count})` : ""}</button>
          <button class="btn small" data-pr-edit="${p.id}">Edit</button>
          <button class="btn small danger" data-pr-del="${p.id}">Delete</button></div></td></tr>`;
      }).join("") : `<tr><td colspan="7" style="color:var(--muted)">${data.prospects.length ? "No match." : "No projected clients yet. Press + New Projected Client to add the first one."}</td></tr>`}
      </tbody></table></div>`;
    act($("#prList"));
  };

  const drawMap = async (rows, fit) => {
    try { await loadLeaflet(); } catch (e) {
      $("#prMap").innerHTML = `<div style="padding:14px;color:var(--danger)">The map couldn't load. Check the internet connection and refresh.</div>`; return;
    }
    if (!$("#prMap")) return; // moved to another page meanwhile
    if (!map) {
      map = L.map($("#prMap")).setView([12.8797, 121.774], 6);
      clientTileLayer(L).addTo(map);
      layer = L.featureGroup().addTo(map);
      map.on("popupopen", ev => act(ev.popup.getElement(), () => map.closePopup()));
      fit = true;
    }
    map.invalidateSize();
    layer.clearLayers();
    const pinned = rows.filter(p => p.latitude != null);
    pinned.forEach(p => L.circleMarker([p.latitude, p.longitude], {
      radius: 9, color: "#1f2937", weight: 2, fillColor: PROSPECT_STATUS[p.status].color, fillOpacity: 0.95,
    }).bindTooltip(esc(p.business_name), { direction: "top", offset: [0, -8] })
      .bindPopup(`<div style="font-size:13px;min-width:200px"><b style="font-size:14px">${esc(p.business_name)}</b> ${prStatusBadge(p.status)}
        ${p.contact_person || p.phone ? `<br>${esc([p.contact_person, p.phone].filter(Boolean).join(" · "))}` : ""}
        ${p.address ? `<br>${esc(p.address)}` : ""}
        <br>Current LPG: <b>${esc(p.current_brand || "—")}</b>
        <br>Usage: <b>${p.monthly_kg ? prQty(p.monthly_kg) + " kg / month" : "—"}</b>
        <div style="display:flex;gap:6px;flex-wrap:wrap;margin-top:8px">
          <a class="btn small" href="${directionsUrl(p.latitude, p.longitude)}" target="_blank" rel="noopener">Directions</a>
          <button class="btn small" data-pr-prop="${p.id}">Proposal</button>
          <button class="btn small" data-pr-edit="${p.id}">Edit</button></div></div>`).addTo(layer));
    $("#prLegend").innerHTML = Object.entries(PROSPECT_STATUS).map(([k, s]) => `<span style="display:inline-flex;gap:5px;align-items:center">
      <span style="width:12px;height:12px;border-radius:50%;background:${s.color};border:1.5px solid #1f2937"></span>${s.label} (${pinned.filter(p => p.status === k).length})</span>`).join("")
      + `<span style="color:var(--muted)">Not pinned: ${rows.length - pinned.length}</span>`;
    if (fit && pinned.length) map.fitBounds(layer.getBounds().pad(0.15), { maxZoom: 15 });
  };

  const draw = fit => {
    if (!data) return;
    const open = data.prospects.filter(p => !["WON", "LOST"].includes(p.status));
    const due = open.filter(p => p.follow_up_date && p.follow_up_date <= data.today).length;
    const won = data.prospects.filter(p => p.status === "WON").length;
    $("#prStats").innerHTML = [["Open projected clients", open.length],
      ["Potential volume / month", `${prQty(open.reduce((t, p) => t + p.monthly_kg, 0))} kg`],
      ["Follow-ups due", due], ["Won", won]]
      .map(([l, v]) => `<div class="card stat-card"><div class="label">${l}</div><div class="value">${v}</div></div>`).join("");
    $("#prList").classList.toggle("hidden", showMap);
    $("#prMapBox").classList.toggle("hidden", !showMap);
    $("#prToggle").textContent = showMap ? "\u2630 List" : "\u{1F5FA}\uFE0F Map";
    showMap ? drawMap(filtered(), fit) : drawList(filtered());
  };
  async function load() {
    let d;
    try { d = await api("/prospects"); } catch (e) { return; }
    if (!$("#prList")) return;
    data = d; draw(false);
  }
  $("#prSearch").oninput = () => draw(true);
  $("#prStatus").onchange = () => draw(true);
  $("#prToggle").onclick = () => { showMap = !showMap; draw(true); };
  $("#prNew").onclick = () => data && openProspectForm(null, data, load);
  load();
}

// ------------------------------------------------------------ add / edit form, with the map pin
function openProspectForm(p, data, onSaved) {
  const v = p || { status: "NEW", handled_by: state.user.name };
  const text = (k, label, attrs = "") => `<div class="field"><label>${label}</label><input data-f="${k}" value="${esc(v[k] ?? "")}" ${attrs}></div>`;
  const num = (k, label) => `<div class="field"><label>${label}</label><input data-f="${k}" type="number" min="0" step="any" inputmode="decimal" value="${v[k] || ""}" placeholder="0"></div>`;
  const cats = [...new Set([...data.categories, v.category].filter(Boolean))];
  const h = t => `<h4 style="margin:16px 0 8px;color:var(--blue)">${t}</h4>`;
  openModal(p ? `Edit — ${esc(p.business_name)}` : "New Projected Client", `
    ${h("Client details")}
    <div class="grid grid-2" style="gap:0 14px">
      ${text("business_name", "Client / business name *", 'maxlength="120"')}
      ${text("business_type", "Type of business", 'maxlength="80" placeholder="e.g. Restaurant, Hotel, Bakery, LPG retailer"')}
      ${text("contact_person", "Contact person", 'maxlength="120"')}
      ${text("contact_position", "Position", 'maxlength="80" placeholder="e.g. Owner, Purchasing"')}
      ${text("phone", "Phone / mobile", 'maxlength="60" type="tel"')}
      ${text("email", "Email", 'maxlength="120" type="email"')}
    </div>
    ${text("address", "Address", 'maxlength="250"')}
    <div class="grid grid-2" style="gap:0 14px">
      <div class="field"><label>Category</label><select data-f="category"><option value="">Not set</option>
        ${cats.map(x => `<option ${x === v.category ? "selected" : ""}>${esc(x)}</option>`).join("")}</select></div>
      <div class="field"><label>Status</label><select data-f="status">
        ${data.statuses.map(s => `<option value="${s}" ${s === v.status ? "selected" : ""}>${PROSPECT_STATUS[s].label}</option>`).join("")}</select></div>
      ${text("handled_by", "Handled by", 'maxlength="80"')}
      ${text("follow_up_date", "Next follow-up", 'type="date"')}
    </div>
    ${h("Current LPG")}
    <div class="grid grid-3" style="gap:0 14px">
      ${text("current_brand", "Current LPG brand", 'maxlength="80" list="prBrands" placeholder="Choose or type"')}
      ${text("current_supplier", "Current supplier", 'maxlength="120"')}
      ${text("current_price", "Current price", 'maxlength="80" placeholder="e.g. 3,900 per 50kg"')}
    </div>
    <datalist id="prBrands">${["Solane", ...SWAP_BRANDS].map(b => `<option value="${esc(b)}">`).join("")}</datalist>
    ${h("Average usage per month")}
    <div class="grid grid-4" style="gap:0 14px">
      ${num("usage_1_4", "1.4kg tanks")}${num("usage_11", "11kg tanks")}${num("usage_50", "50kg tanks")}${num("usage_other_kg", "Other sizes / bulk (kg)")}
    </div>
    <div style="font-size:13px">Total: <b id="pfTotal"></b></div>
    ${h("Location on the map")}
    <div style="font-size:12.5px;color:var(--muted);margin-bottom:8px">Tap the map to place the pin, use the phone's location while you are at the client, or paste the coordinates from Google Maps.</div>
    <div style="display:flex;gap:8px;flex-wrap:wrap;margin-bottom:8px">
      <button type="button" class="btn small" id="pfGps">\u{1F4CD} Use my location</button>
      <input id="pfCoords" placeholder="14.59950, 120.98420" aria-label="Coordinates" style="flex:1;min-width:170px;padding:5px 9px">
      <button type="button" class="btn small" id="pfClear">Remove pin</button></div>
    <div id="pfPin" style="font-size:12.5px;margin-bottom:6px"></div>
    <div id="pfMap" style="height:260px;border-radius:8px;border:1px solid var(--border);isolation:isolate;background:#eef1f4"></div>
    <div class="field" style="margin-top:14px"><label>Notes</label><textarea data-f="notes" rows="3" maxlength="1000">${esc(v.notes || "")}</textarea></div>
    <div class="modal-actions"><button class="btn" onclick="closeModal()">Cancel</button>
      <button class="btn green" id="pfSave">Save</button></div>`, async body => {
    prKeepOpen(body, "760px");
    const $ = s => body.querySelector(s);
    const val = k => $(`[data-f="${k}"]`).value;
    let pin = v.latitude != null ? [v.latitude, v.longitude] : null, map = null, marker = null;

    const total = () => { $("#pfTotal").textContent = `${prQty(val("usage_1_4") * 1.4 + val("usage_11") * 11 + val("usage_50") * 50 + Number(val("usage_other_kg")))} kg / month`; };
    body.querySelectorAll('[data-f^="usage_"]').forEach(i => i.addEventListener("input", total));
    total();

    const setPin = (ll, center, fromBox) => {
      pin = ll;
      $("#pfPin").innerHTML = pin ? `<span style="color:var(--green-dark)">✔ Pinned</span>` : `<span style="color:var(--muted)">Not pinned yet</span>`;
      if (!fromBox) $("#pfCoords").value = pin ? pin.map(n => n.toFixed(6)).join(", ") : "";
      if (!map) return;
      if (marker) { marker.remove(); marker = null; }
      if (!pin) return;
      marker = L.circleMarker(pin, { radius: 10, color: "#1f2937", weight: 2, fillColor: "#2563EB", fillOpacity: 0.95 }).addTo(map);
      if (center) map.setView(pin, Math.max(map.getZoom(), 17));
    };
    const readBox = () => {
      const t = $("#pfCoords").value.trim();
      if (!t) return null;
      const m = t.match(/^\(?\s*(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)\s*\)?$/);
      return m && Math.abs(m[1]) <= 90 && Math.abs(m[2]) <= 180 ? [Number(m[1]), Number(m[2])] : undefined;
    };
    $("#pfCoords").oninput = () => {
      const ll = readBox();
      if (ll === undefined) $("#pfPin").innerHTML = `<span style="color:var(--danger)">Type the coordinates as latitude, longitude (e.g. 14.5995, 120.9842)</span>`;
      else setPin(ll, true, true);
    };
    $("#pfClear").onclick = () => setPin(null);
    $("#pfGps").onclick = () => {
      if (!window.isSecureContext || !navigator.geolocation) { toast("This browser can't share its location. Tap the map instead.", "error"); return; }
      const btn = $("#pfGps"); btn.disabled = true; btn.textContent = "Getting location…";
      const done = () => { btn.disabled = false; btn.textContent = "\u{1F4CD} Use my location"; };
      navigator.geolocation.getCurrentPosition(g => {
        done(); if (!document.body.contains(body)) return;
        setPin([g.coords.latitude, g.coords.longitude], true);
        $("#pfPin").insertAdjacentHTML("beforeend", ` · accuracy ±${Math.round(g.coords.accuracy)} m. Tap the map to correct it.`);
      }, e => { done(); toast(e.code === 1 ? "Location is blocked. Allow it for this site in the browser settings." : "Couldn't get your location. Tap the map instead.", "error"); },
      { enableHighAccuracy: true, maximumAge: 0, timeout: 20000 });
    };
    setPin(pin);

    $("#pfSave").onclick = async () => {
      if (!val("business_name").trim()) { toast("Client / business name is required", "error"); $('[data-f="business_name"]').focus(); return; }
      if (readBox() === undefined) { toast("The coordinates aren't complete. Correct or clear them.", "error"); return; }
      const out = { latitude: pin && pin[0], longitude: pin && pin[1] };
      body.querySelectorAll("[data-f]").forEach(i => { out[i.dataset.f] = i.value; });
      $("#pfSave").disabled = true;
      try {
        await api(p ? `/prospects/${p.id}` : "/prospects", { method: p ? "PUT" : "POST", body: out });
        closeModal(); toast("Projected client saved", "success"); onSaved();
      } catch (e) { $("#pfSave").disabled = false; }
    };

    try {
      await loadLeaflet();
      if (!document.body.contains(body)) return;
      map = L.map($("#pfMap")).setView(pin || [12.8797, 121.774], pin ? 16 : 5);
      clientTileLayer(L).addTo(map);
      map.on("click", e => { const ll = e.latlng.wrap(); setPin([ll.lat, ll.lng]); });
      setPin(pin);
      // Start near the other pinned clients instead of the whole country.
      const near = data.prospects.filter(x => x.latitude != null).map(x => [x.latitude, x.longitude]);
      if (!pin && near.length) map.fitBounds(L.latLngBounds(near).pad(0.2), { maxZoom: 13 });
      setTimeout(() => map.invalidateSize(), 50);
    } catch (e) {
      $("#pfMap").innerHTML = `<div style="padding:12px;font-size:12.5px;color:var(--muted)">The map couldn't load. You can still use your location or paste the coordinates.</div>`;
    }
  });
}

// ------------------------------------------------------------ LPG Supply Proposal
async function openProposals(p, onChange) {
  let d;
  try { d = await api(`/prospects/${p.id}/proposals`); } catch (e) { return; }
  if (!d.proposals.length) { openProposalForm(p, d, null, onChange); return; }
  openModal(`Proposals — ${esc(p.business_name)}`, `
    <div class="table-wrap"><table><thead><tr><th>No.</th><th>Date</th><th>Valid until</th><th>Offer</th><th></th></tr></thead><tbody>
      ${d.proposals.map(r => `<tr><td>${esc(r.proposal_no)}</td><td>${esc(r.proposal_date)}</td><td>${esc(r.valid_until)}</td>
        <td style="white-space:normal">${r.items.map(i => `${esc(i.product)}: <b>${money(i.price)}</b> / ${esc(i.unit)}`).join("<br>")}</td>
        <td><div style="display:flex;gap:6px"><a class="btn small green" href="/api/proposals/${r.id}/pdf" target="_blank" rel="noopener">PDF</a>
          <button class="btn small" data-edit="${r.id}">Edit</button><button class="btn small danger" data-del="${r.id}">Delete</button></div></td></tr>`).join("")}
    </tbody></table></div>
    <div class="modal-actions"><button class="btn" onclick="closeModal()">Close</button>
      <button class="btn green" id="ppNew">+ New Proposal</button></div>`, body => {
    body.closest(".modal").style.width = "820px";
    const find = id => d.proposals.find(r => r.id == id);
    body.querySelector("#ppNew").onclick = () => openProposalForm(p, d, null, onChange);
    body.querySelectorAll("[data-edit]").forEach(b => b.onclick = () => openProposalForm(p, d, find(b.dataset.edit), onChange));
    body.querySelectorAll("[data-del]").forEach(b => b.onclick = async () => {
      const r = find(b.dataset.del);
      if (!confirm(`Delete proposal ${r.proposal_no}?`)) return;
      try { await api(`/proposals/${r.id}`, { method: "DELETE" }); } catch (e) { return; }
      toast("Proposal deleted", "success"); closeModal(); onChange();
    });
  });
}

function openProposalForm(p, d, existing, onChange) {
  const v = existing || d.draft;
  let items = v.items.map(i => ({ ...i }));
  openModal(`${existing ? `Edit ${esc(existing.proposal_no)}` : "LPG Supply Proposal"} — ${esc(p.business_name)}`, `
    <div class="grid grid-2" style="gap:0 14px">
      <div class="field"><label>Date</label><input type="date" id="ppDate" value="${esc(v.proposal_date)}"></div>
      <div class="field"><label>Valid until</label><input type="date" id="ppValid" value="${esc(v.valid_until)}"></div></div>
    <div class="field"><label>Opening message</label><textarea id="ppIntro" rows="3" maxlength="700">${esc(v.intro || "")}</textarea></div>
    <h4 style="margin:4px 0;color:var(--blue)">Products and prices</h4>
    <div style="font-size:12.5px;color:var(--muted);margin-bottom:8px">Choose a product or type your own. Prices here are for this client only; they don't change the POS price.</div>
    <div id="ppItems"></div>
    <datalist id="ppCatalog">${d.catalog.map(x => `<option value="${esc(x.product)}">${money(x.price)} / ${x.unit} (${esc(x.source)})</option>`).join("")}</datalist>
    <div style="display:flex;justify-content:space-between;gap:10px;align-items:center;margin-bottom:14px">
      <button type="button" class="btn small" id="ppAdd">+ Add Product</button>
      <span style="font-size:13px">Estimated per month: <b id="ppTotal"></b></span></div>
    <div class="field"><label>Terms (one per line)</label><textarea id="ppTerms" rows="4" maxlength="900">${esc(v.terms || "")}</textarea></div>
    <div class="grid grid-3" style="gap:0 14px">
      <div class="field"><label>Prepared by</label><input id="ppBy" maxlength="80" value="${esc(v.prepared_by || "")}"></div>
      <div class="field"><label>Position</label><input id="ppPos" maxlength="80" value="${esc(v.prepared_position || "")}"></div>
      <div class="field"><label>Contact number</label><input id="ppTel" maxlength="80" value="${esc(v.prepared_contact || "")}"></div></div>
    <div class="modal-actions"><button class="btn" onclick="closeModal()">Cancel</button>
      <button class="btn green" id="ppSave">Save Proposal</button></div>`, body => {
    prKeepOpen(body, "760px");
    const $ = s => body.querySelector(s);
    const total = () => {
      $("#ppTotal").textContent = money(items.reduce((t, i) => t + (Number(i.qty) || 0) * (Number(i.price) || 0), 0));
    };
    const draw = () => {
      $("#ppItems").innerHTML = items.map((i, n) => `<div class="card" data-n="${n}" style="padding:10px;margin-bottom:8px;display:flex;gap:8px;flex-wrap:wrap;align-items:end">
        <div class="field" style="margin:0;flex:1 1 210px"><label>Product</label><input data-k="product" list="ppCatalog" maxlength="100" value="${esc(i.product || "")}"></div>
        <div class="field" style="margin:0;flex:1 1 95px"><label>Price (₱)</label><input data-k="price" type="number" min="0" step="any" inputmode="decimal" value="${i.price ?? ""}"></div>
        <div class="field" style="margin:0;flex:0 1 85px"><label>Per</label><select data-k="unit">${["tank", "kg"].map(u => `<option ${u === i.unit ? "selected" : ""}>${u}</option>`).join("")}</select></div>
        <div class="field" style="margin:0;flex:1 1 85px"><label>Qty / month</label><input data-k="qty" type="number" min="0" step="any" inputmode="decimal" value="${i.qty ?? ""}" placeholder="optional"></div>
        <button type="button" class="btn small danger" data-rm title="Remove product">✕</button></div>`).join("");
      body.querySelectorAll("#ppItems [data-n]").forEach(row => {
        const i = items[row.dataset.n];
        row.querySelectorAll("[data-k]").forEach(inp => inp.addEventListener("input", () => {
          i[inp.dataset.k] = inp.value;
          // Picking a listed product brings its usual price; it can still be changed.
          const hit = inp.dataset.k === "product" && d.catalog.find(x => x.product === inp.value);
          if (hit) {
            i.price = hit.price; i.unit = hit.unit;
            row.querySelector('[data-k="price"]').value = hit.price;
            row.querySelector('[data-k="unit"]').value = hit.unit;
          }
          total();
        }));
        row.querySelector("[data-rm]").onclick = () => { items.splice(Number(row.dataset.n), 1); draw(); };
      });
      $("#ppAdd").disabled = items.length >= d.max_items;
      total();
    };
    $("#ppAdd").onclick = () => { items.push({ product: "", unit: "tank", qty: "", price: "" }); draw(); };
    draw();
    $("#ppSave").onclick = async () => {
      $("#ppSave").disabled = true;
      try {
        await api(existing ? `/proposals/${existing.id}` : `/prospects/${p.id}/proposals`, { method: existing ? "PUT" : "POST", body: {
          proposal_date: $("#ppDate").value, valid_until: $("#ppValid").value, items,
          intro: $("#ppIntro").value, terms: $("#ppTerms").value,
          prepared_by: $("#ppBy").value, prepared_position: $("#ppPos").value, prepared_contact: $("#ppTel").value } });
      } catch (e) { $("#ppSave").disabled = false; return; }
      toast("Proposal saved. Press PDF to print or send it.", "success");
      onChange(); openProposals(p, onChange);
    };
  });
}
