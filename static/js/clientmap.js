// ================================================================== CLIENT MAP
// Delivery team: "Pin Client Location" saves the phone's GPS position as the
// customer's location while they are at the customer's place.
// Admin: "Client Map" shows every pinned client, coloured by category.

const CLIENT_CATEGORY_COLORS = {
  solus: { color: "#FACC15", label: "Solus" },        // yellow
  mrto: { color: "#F97316", label: "MRTO" },          // orange
  commercial: { color: "#2563EB", label: "Commercial" }, // blue
  domcom: { color: "#16A34A", label: "DOMCOM" },      // green
};
const CLIENT_OTHER_COLOR = "#6B7280"; // any other category (ERTO, ETC, ...)

function clientCategoryColor(cat) {
  const c = CLIENT_CATEGORY_COLORS[(cat || "").trim().toLowerCase()];
  return c ? c.color : CLIENT_OTHER_COLOR;
}
function clientCategoryDot(cat, size = 12) {
  return `<span style="display:inline-block;width:${size}px;height:${size}px;border-radius:50%;background:${clientCategoryColor(cat)};border:1.5px solid #1f2937;vertical-align:middle;flex-shrink:0"></span>`;
}
function clientCategoryBadge(cat) {
  return `<span style="display:inline-flex;align-items:center;gap:5px;font-size:12px;font-weight:600">${clientCategoryDot(cat, 10)}${esc(cat || "—")}</span>`;
}

// Leaflet (bundled in /vendor/leaflet) is loaded only when a map is opened.
let _leafletPromise = null;
function loadLeaflet() {
  if (window.L) return Promise.resolve(window.L);
  if (_leafletPromise) return _leafletPromise;
  _leafletPromise = new Promise((resolve, reject) => {
    const css = document.createElement("link");
    css.rel = "stylesheet"; css.href = "/vendor/leaflet/leaflet.css";
    document.head.appendChild(css);
    const js = document.createElement("script");
    js.src = "/vendor/leaflet/leaflet.js";
    js.onload = () => resolve(window.L);
    js.onerror = () => { _leafletPromise = null; reject(new Error("Map failed to load")); };
    document.head.appendChild(js);
  });
  return _leafletPromise;
}

function clientTileLayer(L) {
  return L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
    maxZoom: 19, attribution: '&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank">OpenStreetMap</a>',
  });
}

function clientMarker(L, latlng, cat, opts = {}) {
  return L.circleMarker(latlng, {
    radius: opts.radius || 9, color: "#1f2937", weight: 2,
    fillColor: clientCategoryColor(cat), fillOpacity: 0.95,
  });
}

function directionsUrl(lat, lng) {
  return `https://www.google.com/maps/dir/?api=1&destination=${lat},${lng}`;
}

// ------------------------------------------------------------ pin (GPS) modal
// cust: { id / customer_id, name, account_no, address, category, latitude, longitude, location_pinned_at }
function openPinLocationModal(cust, onSaved) {
  const cid = cust.customer_id || cust.id;
  const already = cust.latitude != null && cust.longitude != null;
  let best = null, watchId = null, stopTimer = null, map = null, marker = null, circle = null;

  openModal(`📍 Pin Location — ${esc(cust.customer_name || cust.name)}`, `
    <div style="font-size:13px;margin-bottom:8px">${clientCategoryBadge(cust.category)}
      ${cust.account_no ? `<span style="color:var(--muted)"> · ${esc(cust.account_no)}</span>` : ""}
      ${cust.address ? `<br><span style="color:var(--muted)">${esc(cust.address)}</span>` : ""}</div>
    ${already ? `<div class="card" style="padding:8px 10px;font-size:12.5px;background:#fdf1dc;border-color:#f3d9a6;margin-bottom:8px">
        This client is already pinned${cust.location_pinned_at ? ` (${esc(cust.location_pinned_at)})` : ""}. Saving replaces it with your current location.</div>` : ""}
    <div style="font-size:13px;margin-bottom:8px">Stand at the client's place (gate / store front), then press <b>Save Pin</b>.</div>
    <div id="pinStatus" style="font-size:13px;margin-bottom:8px;color:var(--muted)">Getting your location…</div>
    <div id="pinMap" style="height:240px;border-radius:8px;border:1px solid var(--border);isolation:isolate;background:#eef1f4"></div>
    <label style="display:block;font-size:12.5px;margin-top:8px;color:var(--muted)">Notes (optional, e.g. landmark)
      <input id="pinNotes" maxlength="300" style="width:100%;margin-top:4px" placeholder="e.g. Blue gate beside the sari-sari store"></label>
    <div class="modal-actions" style="display:flex;gap:8px;justify-content:flex-end;margin-top:12px">
      <button class="btn" id="pinCancel">Cancel</button>
      <button class="btn" id="pinRetry">Retry GPS</button>
      <button class="btn green" id="pinSave" disabled>Save Pin</button></div>`, async (body) => {
    const status = body.querySelector("#pinStatus");
    const saveBtn = body.querySelector("#pinSave");
    const stopWatch = () => {
      if (watchId != null) navigator.geolocation.clearWatch(watchId);
      watchId = null; clearTimeout(stopTimer);
    };
    const showPos = () => {
      const acc = Math.round(best.accuracy);
      const quality = acc <= 25 ? `<span style="color:var(--green-dark)">good</span>`
        : acc <= 100 ? `<span style="color:var(--warn)">fair — wait a few seconds or step outside</span>`
        : `<span style="color:var(--danger)">weak — step outside / away from the roof and press Retry GPS</span>`;
      status.innerHTML = `Accuracy: <b>±${acc} m</b> (${quality})`;
      saveBtn.disabled = false;
      if (map && window.L) {
        const ll = [best.latitude, best.longitude];
        if (!marker) {
          marker = clientMarker(L, ll, cust.category, { radius: 10 }).addTo(map);
          circle = L.circle(ll, { radius: best.accuracy, color: "#2563EB", weight: 1, fillOpacity: 0.08 }).addTo(map);
          map.setView(ll, 18);
        } else {
          marker.setLatLng(ll); circle.setLatLng(ll).setRadius(best.accuracy); map.panTo(ll);
        }
      }
    };
    const start = () => {
      stopWatch();
      if (!window.isSecureContext) {
        status.innerHTML = `<span style="color:var(--danger)">Location needs the secure (https://) address of the app.</span>`; return;
      }
      if (!navigator.geolocation) {
        status.innerHTML = `<span style="color:var(--danger)">This phone / browser can't share its location.</span>`; return;
      }
      status.textContent = "Getting your location…";
      // Keep listening for ~20 seconds and keep the most accurate fix.
      watchId = navigator.geolocation.watchPosition(pos => {
        const c = pos.coords;
        if (!best || c.accuracy < best.accuracy) {
          best = { latitude: c.latitude, longitude: c.longitude, accuracy: c.accuracy };
          showPos();
        }
        if (c.accuracy <= 10) stopWatch();
      }, err => {
        if (best) return;
        status.innerHTML = `<span style="color:var(--danger)">${err.code === 1
          ? "Location is blocked. Allow Location for this site in the browser / phone settings, then press Retry GPS."
          : "Couldn't get your location. Turn on Location / GPS and press Retry GPS."}</span>`;
      }, { enableHighAccuracy: true, maximumAge: 0, timeout: 20000 });
      stopTimer = setTimeout(stopWatch, 20000);
    };
    body.querySelector("#pinCancel").onclick = () => { stopWatch(); closeModal(); };
    body.querySelector("#pinRetry").onclick = () => { best = null; saveBtn.disabled = true; start(); };
    saveBtn.onclick = async () => {
      if (!best) return;
      saveBtn.disabled = true;
      try {
        const saved = await api(`/customers/${cid}/location`, { method: "POST", body: {
          latitude: best.latitude, longitude: best.longitude, accuracy: best.accuracy, source: "GPS",
          notes: body.querySelector("#pinNotes").value } });
        stopWatch(); closeModal();
        toast(`Location of ${cust.customer_name || cust.name} saved`, "success");
        if (onSaved) onSaved(saved);
      } catch (e) { saveBtn.disabled = false; }
    };
    // Close by tapping outside also stops the GPS.
    document.querySelector("#modalRoot .modal-backdrop").addEventListener("click", e => {
      if (e.target.classList.contains("modal-backdrop")) stopWatch();
    });
    start();
    try {
      await loadLeaflet();
      if (!document.body.contains(body)) return;
      const start_ll = already ? [cust.latitude, cust.longitude] : [12.8797, 121.774]; // Philippines
      map = L.map(body.querySelector("#pinMap"), { zoomControl: true }).setView(start_ll, already ? 17 : 5);
      clientTileLayer(L).addTo(map);
      if (already) L.circleMarker(start_ll, { radius: 7, color: "#6B7280", weight: 2, dashArray: "3", fillOpacity: 0 })
        .bindTooltip("Old pin").addTo(map);
      setTimeout(() => map.invalidateSize(), 50);
      if (best) showPos();
    } catch (e) {
      body.querySelector("#pinMap").innerHTML = `<div style="padding:12px;font-size:12.5px;color:var(--muted)">Map preview unavailable — you can still save the pin.</div>`;
    }
  });
}

// ------------------------------------------------------------ Pin Client Location page
async function renderClientPin(c) {
  c.innerHTML = `<div class="card" style="margin-bottom:12px;font-size:13px">
      <b>When you deliver:</b> search the client, then press <b>📍 Pin here</b> while standing at their place.
      Your phone's GPS is saved as the client's location so the office can see it on the Client Map.</div>
    <div style="display:flex;gap:8px;margin-bottom:10px;flex-wrap:wrap">
      <input id="cpSearch" placeholder="Search name, business, account #, phone, address" style="flex:1;min-width:200px">
      <label style="font-size:13px;display:flex;gap:4px;align-items:center"><input type="checkbox" id="cpUnpinned" style="width:auto"> Not pinned only</label></div>
    <div id="cpList">Loading...</div>`;
  let rows = [], timer = null;
  const draw = () => {
    const only = document.getElementById("cpUnpinned").checked;
    const list = rows.filter(r => !only || r.latitude == null);
    document.getElementById("cpList").innerHTML = list.length ? list.map(r => `<div class="card" style="margin-bottom:8px;padding:12px">
        <div style="display:flex;justify-content:space-between;gap:10px;align-items:center">
          <div style="min-width:0"><b>${esc(r.name)}</b>${r.business_name ? ` <span style="font-size:12.5px">· ${esc(r.business_name)}</span>` : ""}
            <br><span style="font-size:12px;color:var(--muted)">${esc(r.account_no)}${r.phone ? " · " + esc(r.phone) : ""}</span>
            <br>${clientCategoryBadge(r.category)}
            ${r.address ? `<br><span style="font-size:12px;color:var(--muted)">${esc(r.address)}</span>` : ""}
            <br><span style="font-size:12px">${r.latitude != null
              ? `<span style="color:var(--green-dark)">✔ Pinned</span> <span style="color:var(--muted)">${esc(r.location_pinned_at || "")}${r.pinned_by_name ? " · " + esc(r.pinned_by_name) : ""}</span>`
              : `<span style="color:var(--danger)">Not pinned yet</span>`}</span></div>
          <button class="btn ${r.latitude != null ? "" : "green"}" style="flex-shrink:0" data-pin="${r.id}">📍 ${r.latitude != null ? "Re-pin" : "Pin here"}</button>
        </div></div>`).join("")
      : `<div class="card" style="color:var(--muted)">No clients found.</div>`;
    document.querySelectorAll("#cpList [data-pin]").forEach(b => b.onclick = () =>
      openPinLocationModal(rows.find(r => r.id == b.dataset.pin), load));
  };
  async function load() {
    const q = document.getElementById("cpSearch").value.trim();
    try { rows = await api(`/client-pins/customers?q=${encodeURIComponent(q)}`); } catch (e) { return; }
    draw();
  }
  document.getElementById("cpSearch").oninput = () => { clearTimeout(timer); timer = setTimeout(load, 300); };
  document.getElementById("cpUnpinned").onchange = draw;
  load();
}

// ------------------------------------------------------------ Client Map page (admin)
async function renderClientMap(c) {
  c.innerHTML = `<div class="card" style="margin-bottom:10px;padding:10px 12px">
      <div id="cmLegend" style="display:flex;gap:14px;flex-wrap:wrap;align-items:center;font-size:13px"></div>
      <div style="display:flex;gap:8px;margin-top:10px;flex-wrap:wrap;align-items:center">
        <div style="position:relative;flex:1;min-width:220px">
          <input id="cmSearch" placeholder="Find a client on the map..." style="width:100%">
          <div id="cmResults" class="card hidden" style="position:absolute;left:0;right:0;top:100%;z-index:600;padding:4px;max-height:280px;overflow:auto"></div>
        </div>
        <button class="btn small" id="cmAreas">📊 Clients per Area</button>
        <button class="btn small" id="cmUnpinned">Not pinned (0)</button>
        <button class="btn small" id="cmFit">Show all</button>
        <button class="btn small" id="cmRefresh">Refresh</button></div>
      <div id="cmPickBanner" class="hidden" style="margin-top:10px;padding:8px 10px;border-radius:8px;background:#fdf1dc;font-size:13px;display:flex;gap:8px;align-items:center">
        <span id="cmPickText" style="flex:1"></span><button class="btn small" id="cmPickCancel">Cancel</button></div>
    </div>
    <div id="cmMap" style="height:calc(100vh - 260px);min-height:420px;border-radius:10px;border:1px solid var(--border);isolation:isolate;background:#eef1f4">
      <div style="padding:14px;color:var(--muted)">Loading map...</div></div>`;

  let data = { customers: [], categories: [] }, map = null, layer = null, markers = {}, picking = null;
  const hidden = new Set(); // category keys switched off
  const catKey = cat => (cat || "").trim().toLowerCase() || "(none)";

  try { await loadLeaflet(); } catch (e) {
    document.getElementById("cmMap").innerHTML = `<div style="padding:14px;color:var(--danger)">The map couldn't load. Check the internet connection and refresh.</div>`;
    return;
  }
  const mapEl = document.getElementById("cmMap");
  if (!mapEl) return;
  mapEl.innerHTML = "";
  map = L.map(mapEl).setView([12.8797, 121.774], 6);
  clientTileLayer(L).addTo(map);
  layer = L.featureGroup().addTo(map);

  const popupHtml = r => `<div style="font-size:13px;min-width:200px">
      <b style="font-size:14px">${esc(r.name)}</b>${r.business_name ? `<br>${esc(r.business_name)}` : ""}
      <br><span style="color:#6b7785">${esc(r.account_no)}${r.status !== "ACTIVE" ? ` · ${esc(r.status)}` : ""}</span>
      <br>${clientCategoryBadge(r.category)}
      ${r.address ? `<br>${esc(r.address)}` : ""}${r.phone ? `<br>☎ ${esc(r.phone)}` : ""}
      <br><span style="font-size:11.5px;color:#6b7785">Pinned ${esc(r.location_pinned_at || "")}${r.pinned_by_name ? " by " + esc(r.pinned_by_name) : ""}${r.location_accuracy != null ? ` · ±${Math.round(r.location_accuracy)} m` : ""}</span>
      <div style="display:flex;gap:6px;flex-wrap:wrap;margin-top:8px">
        <a class="btn small" href="${directionsUrl(r.latitude, r.longitude)}" target="_blank" rel="noopener">Directions</a>
        <button class="btn small" data-cm-move="${r.id}">Move pin</button>
        <button class="btn small" data-cm-hist="${r.id}">History</button>
        <button class="btn small danger" data-cm-clear="${r.id}">Remove</button></div></div>`;

  const drawLegend = () => {
    const counts = {};
    data.customers.filter(r => r.latitude != null).forEach(r => { const k = catKey(r.category); counts[k] = (counts[k] || 0) + 1; });
    const keys = Object.keys(CLIENT_CATEGORY_COLORS);
    const others = [...new Set(data.customers.map(r => catKey(r.category)))].filter(k => !keys.includes(k)).sort();
    const item = (k, label, color) => `<label style="display:inline-flex;gap:6px;align-items:center;cursor:pointer;font-weight:500">
        <input type="checkbox" data-cat="${esc(k)}" ${hidden.has(k) ? "" : "checked"} style="width:auto">
        <span style="display:inline-block;width:14px;height:14px;border-radius:50%;background:${color};border:1.5px solid #1f2937"></span>
        ${esc(label)} <span style="color:var(--muted)">(${counts[k] || 0})</span></label>`;
    document.getElementById("cmLegend").innerHTML =
      keys.map(k => item(k, CLIENT_CATEGORY_COLORS[k].label, CLIENT_CATEGORY_COLORS[k].color)).join("") +
      others.map(k => item(k, k === "(none)" ? "No category" : (data.customers.find(r => catKey(r.category) === k).category), CLIENT_OTHER_COLOR)).join("");
    document.querySelectorAll("#cmLegend [data-cat]").forEach(chk => chk.onchange = () => {
      chk.checked ? hidden.delete(chk.dataset.cat) : hidden.add(chk.dataset.cat);
      drawMarkers();
    });
  };

  const drawMarkers = () => {
    layer.clearLayers(); markers = {};
    data.customers.forEach(r => {
      if (r.latitude == null || hidden.has(catKey(r.category))) return;
      const m = clientMarker(L, [r.latitude, r.longitude], r.category)
        .bindPopup(() => popupHtml(r)).bindTooltip(esc(r.name), { direction: "top", offset: [0, -8] });
      m.addTo(layer); markers[r.id] = m;
    });
    const n = data.customers.filter(r => r.latitude == null).length;
    document.getElementById("cmUnpinned").textContent = `Not pinned (${n})`;
  };

  const fitAll = () => {
    const b = layer.getBounds();
    if (b.isValid()) map.fitBounds(b.pad(0.15), { maxZoom: 16 });
  };

  async function load(fit) {
    try { data = await api("/client-map"); } catch (e) { return; }
    drawLegend(); drawMarkers();
    if (fit) fitAll();
  }

  const focusClient = r => {
    if (r.latitude == null) { startPick(r); return; }
    hidden.delete(catKey(r.category)); drawLegend(); drawMarkers();
    map.setView([r.latitude, r.longitude], 17);
    markers[r.id] && markers[r.id].openPopup();
  };

  // Admin sets / moves a pin by tapping the map.
  const banner = document.getElementById("cmPickBanner");
  const startPick = r => {
    picking = r; map.closePopup();
    document.getElementById("cmPickText").innerHTML = `Tap the map where <b>${esc(r.name)}</b> is located.`;
    banner.classList.remove("hidden"); mapEl.style.cursor = "crosshair";
  };
  const stopPick = () => { picking = null; banner.classList.add("hidden"); mapEl.style.cursor = ""; };
  document.getElementById("cmPickCancel").onclick = stopPick;
  map.on("click", async e => {
    if (!picking) return;
    const r = picking;
    if (!confirm(`Set the location of ${r.name} here?`)) return;
    stopPick();
    try {
      await api(`/customers/${r.id}/location`, { method: "POST", body: { latitude: e.latlng.lat, longitude: e.latlng.lng, source: "MAP" } });
      toast(`Location of ${r.name} saved`, "success");
      await load(false); focusClient(data.customers.find(x => x.id === r.id));
    } catch (err) {}
  });

  map.on("popupopen", ev => {
    const el = ev.popup.getElement();
    const byId = id => data.customers.find(x => x.id == id);
    el.querySelectorAll("[data-cm-move]").forEach(b => b.onclick = () => startPick(byId(b.dataset.cmMove)));
    el.querySelectorAll("[data-cm-hist]").forEach(b => b.onclick = () => showPinHistory(byId(b.dataset.cmHist)));
    el.querySelectorAll("[data-cm-clear]").forEach(b => b.onclick = async () => {
      const r = byId(b.dataset.cmClear);
      if (!confirm(`Remove the pin of ${r.name}? (The pin history is kept.)`)) return;
      try { await api(`/customers/${r.id}/location`, { method: "DELETE" }); toast("Pin removed", "success"); map.closePopup(); load(false); }
      catch (e) {}
    });
  });

  // Search box
  const results = document.getElementById("cmResults");
  document.getElementById("cmSearch").oninput = e => {
    const q = e.target.value.trim().toLowerCase();
    if (!q) { results.classList.add("hidden"); return; }
    const hits = data.customers.filter(r => [r.name, r.business_name, r.account_no, r.address, r.phone]
      .some(v => (v || "").toLowerCase().includes(q))).slice(0, 15);
    results.innerHTML = hits.length ? hits.map(r => `<div data-hit="${r.id}" style="padding:7px 8px;cursor:pointer;border-radius:6px;display:flex;gap:8px;align-items:center;font-size:13px">
        ${clientCategoryDot(r.category)}<div style="min-width:0"><b>${esc(r.name)}</b> <span style="color:var(--muted);font-size:12px">${esc(r.account_no)}</span>
        <br><span style="font-size:12px;color:${r.latitude != null ? "var(--muted)" : "var(--danger)"}">${r.latitude != null ? esc(r.address || "Pinned") : "Not pinned — tap to set on map"}</span></div></div>`).join("")
      : `<div style="padding:8px;color:var(--muted);font-size:13px">No match</div>`;
    results.classList.remove("hidden");
    results.querySelectorAll("[data-hit]").forEach(d => d.onclick = () => {
      results.classList.add("hidden"); e.target.value = "";
      focusClient(data.customers.find(x => x.id == d.dataset.hit));
    });
  };
  document.getElementById("cmSearch").onblur = () => setTimeout(() => results.classList.add("hidden"), 200);

  document.getElementById("cmUnpinned").onclick = () => {
    const list = data.customers.filter(r => r.latitude == null);
    openModal(`Clients not pinned yet (${list.length})`, `
      <p style="font-size:12.5px;color:var(--muted);margin-top:0">The delivery team pins these when they next deliver (Pin Client Location).
        You can also set one by hand: press <b>Set on map</b>, then tap the spot.</p>
      <input id="cmUpSearch" placeholder="Search..." style="width:100%;margin-bottom:8px">
      <div id="cmUpList" style="max-height:55vh;overflow:auto"></div>
      <div class="modal-actions"><button class="btn" onclick="closeModal()">Close</button></div>`, body => {
      const draw = () => {
        const q = body.querySelector("#cmUpSearch").value.trim().toLowerCase();
        const rows = list.filter(r => !q || [r.name, r.business_name, r.account_no, r.address].some(v => (v || "").toLowerCase().includes(q)));
        body.querySelector("#cmUpList").innerHTML = rows.length ? rows.map(r => `<div style="display:flex;gap:8px;align-items:center;padding:7px 0;border-bottom:1px solid var(--border);font-size:13px">
            ${clientCategoryDot(r.category)}<div style="flex:1;min-width:0"><b>${esc(r.name)}</b> <span style="color:var(--muted);font-size:12px">${esc(r.account_no)} · ${esc(r.category || "")}</span>
            ${r.address ? `<br><span style="font-size:12px;color:var(--muted)">${esc(r.address)}</span>` : ""}</div>
            <button class="btn small" data-set="${r.id}">Set on map</button></div>`).join("")
          : `<div style="color:var(--muted);font-size:13px">${list.length ? "No match" : "Every client is pinned."}</div>`;
        body.querySelectorAll("[data-set]").forEach(b => b.onclick = () => { closeModal(); startPick(list.find(r => r.id == b.dataset.set)); });
      };
      body.querySelector("#cmUpSearch").oninput = draw;
      draw();
    });
  };
  document.getElementById("cmAreas").onclick = () => showClientsPerArea(data.categories);
  document.getElementById("cmFit").onclick = fitAll;
  document.getElementById("cmRefresh").onclick = () => load(false);
  await load(true);
  setTimeout(() => map.invalidateSize(), 100);
}

async function showPinHistory(r) {
  let rows = [];
  try { rows = await api(`/customers/${r.id}/location-history`); } catch (e) { return; }
  openModal(`Pin history — ${esc(r.name)}`, `<div class="table-wrap"><table><thead><tr>
      <th>When</th><th>By</th><th>How</th><th>Accuracy</th><th>Location</th><th>Notes</th></tr></thead><tbody>
      ${rows.length ? rows.map(p => `<tr><td>${esc(p.pinned_at)}</td><td>${esc(p.pinned_by_name || "")}</td>
        <td>${p.source === "MAP" ? "Set on map" : "Phone GPS"}</td>
        <td>${p.accuracy_m != null ? "±" + Math.round(p.accuracy_m) + " m" : "—"}</td>
        <td><a href="${directionsUrl(p.latitude, p.longitude)}" target="_blank" rel="noopener">${p.latitude.toFixed(5)}, ${p.longitude.toFixed(5)}</a></td>
        <td style="white-space:normal">${esc(p.notes || "")}</td></tr>`).join("")
        : `<tr><td colspan="6" style="color:var(--muted)">No pins yet.</td></tr>`}
    </tbody></table></div>
    <div class="modal-actions"><button class="btn" onclick="closeModal()">Close</button></div>`);
}

// ------------------------------------------------------------ Clients per Area report
// Number of pinned clients per province / city-municipality / barangay:
// active, inactive and total. The area comes from the pin's coordinates.
function showClientsPerArea(categories = []) {
  let level = "city", category = "", busy = false;
  openModal("📊 Clients per Area", `
    <div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center;margin-bottom:10px">
      <select id="cpaLevel" style="width:auto">
        <option value="province">Per Province</option>
        <option value="city" selected>Per City / Municipality</option>
        <option value="barangay">Per Barangay</option></select>
      <select id="cpaCat" style="width:auto"><option value="">All categories</option>
        ${categories.map(c => `<option value="${esc(c)}">${esc(c)}</option>`).join("")}</select>
      <input id="cpaSearch" placeholder="Search area..." style="flex:1;min-width:140px">
      <a class="btn small" id="cpaXlsx" href="#">Excel</a>
      <a class="btn small" id="cpaPdf" href="#">PDF</a></div>
    <div id="cpaPending"></div>
    <div id="cpaSummary" style="display:flex;gap:8px;flex-wrap:wrap;margin-bottom:10px"></div>
    <div class="table-wrap" style="max-height:50vh;overflow:auto"><table><thead id="cpaHead"></thead><tbody id="cpaBody">
      <tr><td style="color:var(--muted)">Loading...</td></tr></tbody></table></div>
    <div style="font-size:12px;color:var(--muted);margin-top:8px">Only pinned clients are counted. The area is taken from the pin's location (OpenStreetMap).</div>
    <div class="modal-actions"><button class="btn" onclick="closeModal()">Close</button></div>`, body => {
    body.closest(".modal").style.width = "760px";
    const $ = sel => body.querySelector(sel);
    let data = null;
    const qs = () => `level=${level}&category=${encodeURIComponent(category)}`;
    const tile = (label, val, color) => `<div class="card" style="padding:8px 12px;min-width:96px">
        <div style="font-size:11.5px;color:var(--muted)">${label}</div>
        <div style="font-size:20px;font-weight:700;color:${color || "inherit"}">${val}</div></div>`;
    const draw = () => {
      if (!data) return;
      const q = $("#cpaSearch").value.trim().toLowerCase();
      const rows = data.rows.filter(r => !q || [r.area, r.city, r.province].some(v => (v || "").toLowerCase().includes(q)));
      const t = data.totals, np = data.not_pinned;
      $("#cpaSummary").innerHTML = tile("Active", t.active, "var(--green-dark)") + tile("Inactive", t.inactive, "var(--muted)")
        + tile("Total pinned", t.total) + tile("Areas", data.rows.filter(r => !r.area.startsWith("(Area")).length)
        + `<div style="font-size:12px;color:var(--muted);align-self:center">Not pinned yet: ${np.active} active, ${np.inactive} inactive</div>`;
      const areaLabel = { province: "Province", city: "City / Municipality", barangay: "Barangay" }[data.level];
      const extra = data.level === "barangay" ? ["City / Municipality", "Province"] : data.level === "city" ? ["Province"] : [];
      $("#cpaHead").innerHTML = `<tr><th>${areaLabel}</th>${extra.map(h => `<th>${h}</th>`).join("")}
        <th style="text-align:right">Active</th><th style="text-align:right">Inactive</th><th style="text-align:right">Total</th></tr>`;
      const sum = k => rows.reduce((a, r) => a + r[k], 0);
      $("#cpaBody").innerHTML = rows.length ? rows.map(r => `<tr>
          <td><b>${esc(r.area)}</b></td>${data.level === "barangay" ? `<td>${esc(r.city)}</td>` : ""}${extra.length ? `<td>${esc(r.province)}</td>` : ""}
          <td style="text-align:right">${r.active}</td><td style="text-align:right">${r.inactive}</td>
          <td style="text-align:right"><b>${r.total}</b></td></tr>`).join("")
          + `<tr style="font-weight:700;background:var(--bg, #f4f6f8)"><td colspan="${1 + extra.length}">TOTAL${q ? " (shown)" : ""}</td>
          <td style="text-align:right">${sum("active")}</td><td style="text-align:right">${sum("inactive")}</td>
          <td style="text-align:right">${sum("total")}</td></tr>`
        : `<tr><td colspan="${4 + extra.length}" style="color:var(--muted)">${data.rows.length ? "No match" : "No pinned clients yet."}</td></tr>`;
      $("#cpaPending").innerHTML = data.pending ? `<div class="card" style="padding:8px 10px;font-size:12.5px;background:#fdf1dc;border-color:#f3d9a6;margin-bottom:10px;display:flex;gap:8px;align-items:center">
          <span style="flex:1" id="cpaPendText">${data.pending} pinned client(s) don't have an area yet.</span>
          <button class="btn small green" id="cpaFind" ${busy ? "disabled" : ""}>Find areas</button></div>` : "";
      const fb = $("#cpaFind");
      if (fb) fb.onclick = findAreas;
    };
    const load = async () => {
      $("#cpaXlsx").href = `/api/reports/clients-per-area?format=xlsx&${qs()}`;
      $("#cpaPdf").href = `/api/reports/clients-per-area?format=pdf&${qs()}`;
      try { data = await api(`/reports/clients-per-area?${qs()}`); } catch (e) { return; }
      if (document.body.contains(body)) draw();
    };
    // Looks up the missing areas a few at a time (the map service allows ~1 per second).
    const findAreas = async () => {
      busy = true; draw();
      while (document.body.contains(body)) {
        let r;
        try { r = await api("/client-map/areas/lookup", { method: "POST", body: {} }); } catch (e) { break; }
        if (r.error) { toast(r.error, "error"); break; }
        const t = $("#cpaPendText");
        if (t) t.textContent = `Finding areas… ${r.pending} left (about ${Math.ceil(r.pending * 1.1 / 60)} min).`;
        if (!r.pending || !r.done) break;
      }
      busy = false;
      if (document.body.contains(body)) load();
    };
    $("#cpaLevel").onchange = e => { level = e.target.value; load(); };
    $("#cpaCat").onchange = e => { category = e.target.value; load(); };
    $("#cpaSearch").oninput = draw;
    load();
  });
}
