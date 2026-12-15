// ================================================================== DELIVERY SCHEDULE & TRUCK LOADING
// Every booked order has a delivery date (set when booking, or with
// "Set Date" for online / portal orders).
//   Delivery Schedule — month calendar of the deliveries, per day: how many
//                       orders, how many cylinders, which truck.
//   Dispatch → Truck Loading — the day's orders: load each on a truck with a
//                       driver, see how many cylinders each truck carries,
//                       print the truck's loading sheet.

function dsToday() {
  const d = new Date();
  return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
}
function dsAddDays(iso, n) {
  const d = new Date(iso + "T00:00:00");
  d.setDate(d.getDate() + n);
  return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
}
function dsFmtDate(iso, withYear = false) {
  if (!iso) return "";
  const d = new Date(iso + "T00:00:00");
  if (isNaN(d)) return iso;
  return d.toLocaleDateString("en-PH", { weekday: "short", month: "short", day: "numeric", ...(withYear ? { year: "numeric" } : {}) });
}
function dsFmtTime(t) {
  if (!t) return "";
  const [h, m] = t.split(":").map(Number);
  return `${((h + 11) % 12) + 1}:${String(m).padStart(2, "0")} ${h < 12 ? "AM" : "PM"}`;
}
const DS_TRUCK_COLORS = ["#0b3d66", "#1e9e5a", "#8e44ad", "#d35400", "#16a085", "#c0392b", "#2c3e50", "#b7950b", "#2980b9", "#7f8c8d"];
function dsTruckColor(vehicles, vid) {
  if (!vid) return "#c0392b";
  const i = vehicles.findIndex(v => v.id === vid);
  return DS_TRUCK_COLORS[(i < 0 ? 0 : i) % DS_TRUCK_COLORS.length];
}
function dsCustomer(o) { return o.customer_name || o.customer_name_freeform || "Walk-in / caller"; }
function dsItems(o) { return o.items.map(i => `${esc(i.product_name)} x${i.qty}`).join(", "); }
function dsStatusBadge(o, today) {
  if (o.status === "FULFILLED") return `<span class="badge green">Delivered</span>`;
  if (o.status === "CANCELLED") return `<span class="badge gray">Cancelled</span>`;
  if (o.delivery_date && o.delivery_date < today) return `<span class="badge danger">Overdue</span>`;
  return `<span class="badge warn">Pending</span>`;
}
function dsProductTotals(orders) {
  const t = {};
  orders.forEach(o => o.items.forEach(i => { t[i.product_name] = (t[i.product_name] || 0) + i.qty; }));
  return Object.entries(t).sort((a, b) => b[1] - a[1]);
}
function dsLocationOptions(selected) {
  return `<option value="">All locations</option>` + state.locations.map(l =>
    `<option value="${l.id}" ${String(l.id) === String(selected) ? "selected" : ""}>${esc(l.name)}</option>`).join("");
}

// Set / move the delivery date of one pending order.
window.scheduleBookedOrder = (id, orderNo, date, time, onDone) => {
  openModal(`${date ? "Move" : "Set"} Delivery Date — ${esc(orderNo)}`, `
    <div style="display:flex;gap:10px;flex-wrap:wrap">
      <div class="field" style="flex:1;min-width:150px"><label>Delivery Date</label><input type="date" id="dsSchDate" value="${esc(date || dsToday())}"></div>
      <div class="field" style="flex:1;min-width:120px"><label>Time (optional)</label><input type="time" id="dsSchTime" value="${esc(time || "")}"></div>
    </div>
    ${date ? `<div class="field"><label>Reason for moving (optional)</label><input id="dsSchReason" placeholder="e.g. customer asked for another day"></div>
      <p style="font-size:12.5px;color:var(--muted);margin:0 0 8px">The truck / driver stays as is — check the truck load on the new date in Dispatch &rarr; Truck Loading.</p>` : ""}
    <div class="modal-actions"><button class="btn" onclick="closeModal()">Cancel</button>
      <button class="btn green" id="dsSchSave">Save</button></div>`, () => {
    document.getElementById("dsSchSave").addEventListener("click", async () => {
      const body = { delivery_date: document.getElementById("dsSchDate").value, delivery_time: document.getElementById("dsSchTime").value };
      if (!body.delivery_date) { toast("Pick the delivery date", "error"); return; }
      const r = document.getElementById("dsSchReason");
      if (r) body.reason = r.value;
      try {
        await api(`/booked-orders/${id}/schedule`, { method: "PUT", body });
        closeModal(); toast(`${orderNo} scheduled for ${dsFmtDate(body.delivery_date)}`, "success");
        if (onDone) onDone();
      } catch (e) {}
    });
  });
};

// Load one or more orders on a truck with a driver (or take them off).
function dsOpenLoadModal(orders, data, onDone) {
  const first = orders[0];
  const single = orders.length === 1;
  const usable = data.vehicles.filter(v => !["MAINTENANCE", "INACTIVE"].includes(v.status) || (single && v.id === first.vehicle_id));
  const loadOf = (vid) => data.orders.filter(o => o.vehicle_id === vid && o.delivery_date === first.delivery_date && o.status !== "CANCELLED")
    .reduce((a, o) => a + o.total_qty, 0);
  const vehOpts = `<option value="">— Pick a truck —</option>` + usable.map(v => {
    const ld = loadOf(v.id);
    return `<option value="${v.id}" ${single && first.vehicle_id === v.id ? "selected" : ""}>${esc(v.plate_number)}${v.vehicle_type ? " · " + esc(v.vehicle_type) : ""} — ${ld}${v.capacity ? "/" + v.capacity : ""} loaded${v.status !== "AVAILABLE" ? " (" + esc(v.status) + ")" : ""}</option>`;
  }).join("");
  const drvOpts = `<option value="">— Truck's own driver / type below —</option>` + data.drivers.map(d =>
    `<option value="${d.id}" ${single && first.driver_id === d.id ? "selected" : ""}>${esc(d.name)}</option>`).join("");
  const qty = orders.reduce((a, o) => a + o.total_qty, 0);
  openModal(single ? `Load ${esc(first.order_no)} on a Truck` : `Load ${orders.length} Orders on a Truck`, `
    <p style="font-size:13px;color:var(--muted);margin-top:0">${orders.length} order(s), <b>${qty}</b> item(s) for ${esc(dsFmtDate(first.delivery_date, true))}${orders.some(o => o.delivery_date !== first.delivery_date) ? " (and other dates)" : ""}.</p>
    ${usable.length ? "" : `<p class="badge danger" style="display:block;padding:8px">No trucks yet — add them in Fleet &amp; Staff &rarr; Vehicles.</p>`}
    <div class="field"><label>Truck</label><select id="dsLdVeh">${vehOpts}</select></div>
    <div id="dsLdCap" style="font-size:12.5px;margin:-4px 0 10px"></div>
    <div class="field"><label>Driver (Delivery Driver login)</label><select id="dsLdDrv">${drvOpts}</select></div>
    <div class="field"><label>Or driver name (no login)</label><input id="dsLdDrvName" value="${esc(single && !first.driver_id ? first.driver_name || "" : "")}" placeholder="Leave blank to use the truck's driver"></div>
    <div class="modal-actions">
      ${orders.some(o => o.vehicle_id || o.driver_name) ? `<button class="btn danger" id="dsLdOff" style="margin-right:auto">Take off truck</button>` : ""}
      <button class="btn" onclick="closeModal()">Cancel</button>
      <button class="btn green" id="dsLdSave">Load</button></div>`, () => {
    const vehSel = document.getElementById("dsLdVeh");
    const showCap = () => {
      const v = data.vehicles.find(x => String(x.id) === vehSel.value);
      const box = document.getElementById("dsLdCap");
      if (!v) { box.innerHTML = ""; return; }
      const already = orders.filter(o => o.vehicle_id === v.id && o.delivery_date === first.delivery_date).reduce((a, o) => a + o.total_qty, 0);
      const after = loadOf(v.id) - already + qty;
      box.innerHTML = `Driver on file: <b>${esc(v.driver || "—")}</b> &middot; after loading: <b style="color:${v.capacity && after > v.capacity ? "var(--danger)" : "inherit"}">${after}${v.capacity ? " / " + v.capacity : ""}</b>${v.capacity && after > v.capacity ? " — over capacity!" : ""}`;
    };
    vehSel.addEventListener("change", showCap); showCap();
    const send = async (body) => {
      try {
        const r = await api("/booked-orders/dispatch", { method: "PUT", body: { order_ids: orders.map(o => o.id), ...body } });
        closeModal();
        if (r.warning) toast(r.warning, "error"); else toast(body.vehicle_id || body.driver_id || body.driver_name ? "Loaded on the truck" : "Taken off the truck", "success");
        onDone && onDone();
      } catch (e) {}
    };
    document.getElementById("dsLdSave").addEventListener("click", () => {
      const body = { vehicle_id: vehSel.value || null, driver_id: document.getElementById("dsLdDrv").value || null,
        driver_name: document.getElementById("dsLdDrvName").value.trim() };
      if (!body.vehicle_id && !body.driver_id && !body.driver_name) { toast("Pick a truck or a driver", "error"); return; }
      send(body);
    });
    const off = document.getElementById("dsLdOff");
    if (off) off.addEventListener("click", () => { if (confirm("Take the order(s) off the truck?")) send({ vehicle_id: null, driver_id: null, driver_name: "" }); });
  });
}

function dsPrintLoadingSheet(date, truckLabel, driver, orders) {
  const totals = dsProductTotals(orders);
  printDocument(`<style>
      .ds-sheet table{width:100%;border-collapse:collapse;table-layout:fixed;font-size:11px}
      .ds-sheet th,.ds-sheet td{border:1px solid #000;padding:4px 5px;white-space:normal;overflow-wrap:anywhere;word-break:break-word;vertical-align:top;text-align:left;color:#000}
      .ds-sheet th{background:#eee;font-size:10px;font-weight:700;text-transform:uppercase}
      .ds-sheet tr{page-break-inside:avoid;break-inside:avoid}
      .ds-sheet thead{display:table-header-group}
      @page{size:A4 portrait;margin:10mm}
    </style>
    <div class="ds-sheet" style="font-family:Arial,sans-serif;font-size:12px;color:#000">
    <div style="display:flex;align-items:center;gap:10px;margin-bottom:6px">
      <img src="/images/logo.png" style="width:46px;height:46px;object-fit:contain">
      <div><div style="font-size:16px;font-weight:700">TRUCK LOADING / DELIVERY SHEET</div>
        <div>Delivery date: <b>${esc(dsFmtDate(date, true))}</b></div></div>
    </div>
    <div style="margin:6px 0 10px">Truck: <b>${esc(truckLabel)}</b> &nbsp;&nbsp; Driver: <b>${esc(driver || "________________")}</b> &nbsp;&nbsp; Orders: <b>${orders.length}</b></div>
    <table>
      <colgroup><col style="width:4%"><col style="width:18%"><col style="width:7%"><col style="width:35%"><col style="width:13%"><col style="width:6%"><col style="width:17%"></colgroup>
      <thead><tr><th>#</th><th>Order #</th><th>Time</th><th>Customer / Address / Phone</th><th>Items</th><th style="text-align:center">Qty</th><th>Received by / Signature</th></tr></thead>
      <tbody>${orders.map((o, i) => `<tr>
        <td>${i + 1}</td><td style="white-space:nowrap;overflow-wrap:normal;word-break:normal">${esc(o.order_no)}</td><td>${esc(dsFmtTime(o.delivery_time))}</td>
        <td><b>${esc(dsCustomer(o))}</b>${o.delivery_address || o.customer_address ? `<br>${esc(o.delivery_address || o.customer_address)}` : ""}${o.customer_phone ? `<br>${esc(o.customer_phone)}` : ""}${o.notes ? `<br><i>${esc(o.notes)}</i>` : ""}</td>
        <td>${dsItems(o)}</td><td style="text-align:center;font-weight:700">${o.total_qty}</td><td style="height:38px"></td></tr>`).join("")}</tbody>
    </table>
    <div style="margin-top:10px"><b>Total load:</b> ${totals.map(([p, q]) => `${esc(p)} x${q}`).join(", ") || "—"} &nbsp; (<b>${orders.reduce((a, o) => a + o.total_qty, 0)}</b> items)</div>
    <div style="display:flex;gap:40px;margin-top:40px">
      <div style="flex:1;border-top:1px solid #000;text-align:center;padding-top:4px">Loaded / Checked by</div>
      <div style="flex:1;border-top:1px solid #000;text-align:center;padding-top:4px">Driver</div>
      <div style="flex:1;border-top:1px solid #000;text-align:center;padding-top:4px">Guard / Released by</div>
    </div></div>`);
}

// The loads of one day: truck cards + the orders, with loading actions.
// opts: { locationId, onChange }
async function dsRenderDay(el, date, opts = {}) {
  el.innerHTML = `<div class="card" style="color:var(--muted)">Loading ${esc(dsFmtDate(date, true))}...</div>`;
  const qs = new URLSearchParams({ from: date, to: date });
  if (opts.locationId) qs.set("location_id", opts.locationId);
  let data;
  try { data = await api("/delivery-schedule?" + qs.toString()); } catch (e) { el.innerHTML = ""; return; }
  const reload = () => { dsRenderDay(el, date, opts); if (opts.onChange) opts.onChange(); };
  const active = data.orders.filter(o => o.status !== "CANCELLED");
  const today = data.today;
  const groups = data.vehicles.map(v => ({ v, orders: active.filter(o => o.vehicle_id === v.id) }));
  const noTruck = active.filter(o => !o.vehicle_id);
  const totalQty = active.reduce((a, o) => a + o.total_qty, 0);
  const shownTrucks = groups.filter(g => g.orders.length || (data.can_load && !["MAINTENANCE", "INACTIVE"].includes(g.v.status)));

  const truckCard = (title, sub, color, orders, capacity, key) => {
    const qty = orders.reduce((a, o) => a + o.total_qty, 0);
    const pct = capacity ? Math.min(100, Math.round(qty / capacity * 100)) : 0;
    const over = capacity && qty > capacity;
    const drivers = [...new Set(orders.map(o => o.driver_display).filter(Boolean))];
    return `<div class="ds-truck" style="border-top:4px solid ${color};${orders.length ? "" : "opacity:.6"}">
      <div style="display:flex;justify-content:space-between;gap:6px;align-items:flex-start">
        <div><div style="font-weight:700">${title}</div><div style="font-size:11.5px;color:var(--muted)">${sub}</div></div>
        ${orders.length ? `<button class="btn small" data-print="${key}" title="Print loading sheet">\u{1F5A8}</button>` : ""}
      </div>
      ${drivers.length ? `<div style="font-size:12px;margin-top:4px">\u{1F464} ${drivers.map(esc).join(", ")}</div>` : ""}
      <div style="font-size:22px;font-weight:800;margin-top:6px;color:${over ? "var(--danger)" : "inherit"}">${qty}${capacity ? `<span style="font-size:13px;font-weight:600;color:var(--muted)"> / ${capacity}</span>` : ""}
        <span style="font-size:12px;font-weight:600;color:var(--muted)">item(s) &middot; ${orders.length} order(s)</span></div>
      ${capacity ? `<div class="ds-bar"><div style="width:${pct}%;background:${over ? "var(--danger)" : pct >= 85 ? "var(--warn)" : "var(--green)"}"></div></div>
        <div style="font-size:11.5px;color:${over ? "var(--danger)" : "var(--muted)"}">${over ? `Over capacity by ${qty - capacity}` : `${capacity - qty} space left`}</div>` : ""}
      ${orders.length ? `<div style="font-size:12px;margin-top:6px">${dsProductTotals(orders).map(([p, q]) => `${esc(p)} <b>x${q}</b>`).join("<br>")}</div>` : ""}
    </div>`;
  };

  el.innerHTML = `
    <div class="card" style="margin-bottom:12px">
      <div style="display:flex;justify-content:space-between;flex-wrap:wrap;gap:8px;align-items:center">
        <div><div style="font-size:17px;font-weight:700">${esc(dsFmtDate(date, true))}${date === today ? ' <span class="badge blue">Today</span>' : ""}</div>
          <div style="font-size:13px;color:var(--muted)">${active.length} order(s) &middot; <b>${totalQty}</b> item(s) to deliver
            ${active.length ? ` &middot; ${active.filter(o => o.status === "FULFILLED").length} delivered` : ""}
            ${noTruck.filter(o => o.status === "PENDING").length ? ` &middot; <span style="color:var(--danger)">${noTruck.filter(o => o.status === "PENDING").length} not loaded on a truck yet</span>` : ""}</div></div>
        ${active.length ? `<div style="font-size:12.5px">${dsProductTotals(active).map(([p, q]) => `<span class="badge gray" style="margin:2px">${esc(p)} x${q}</span>`).join("")}</div>` : ""}
      </div>
    </div>
    ${shownTrucks.length || noTruck.length ? `<div class="ds-trucks">
      ${shownTrucks.map(g => truckCard(`\u{1F69A} ${esc(g.v.plate_number)}`, `${esc(g.v.vehicle_type || "")}${g.v.driver ? " &middot; " + esc(g.v.driver) : ""}${g.v.status !== "AVAILABLE" ? ` &middot; ${esc(g.v.status)}` : ""}`,
        dsTruckColor(data.vehicles, g.v.id), g.orders, g.v.capacity, "v" + g.v.id)).join("")}
      ${noTruck.length ? truckCard("Not loaded yet", "No truck assigned", "#c0392b", noTruck, null, "none") : ""}
    </div>` : ""}
    ${data.can_load ? `<div id="dsBulk" class="card" style="margin:12px 0;display:none;gap:8px;align-items:center;flex-wrap:wrap;padding:10px 14px">
      <b id="dsBulkCount"></b><button class="btn small green" id="dsBulkLoad">\u{1F69A} Load selected on a truck</button></div>` : ""}
    <div class="table-wrap" style="margin-top:12px"><table><thead><tr>
      ${data.can_load ? `<th><input type="checkbox" id="dsChkAll" title="Select all pending"></th>` : ""}
      <th>Time</th><th>Order #</th><th>Customer / Address</th><th>Location</th><th>Items</th><th>Truck / Driver</th><th>Status</th><th></th>
    </tr></thead><tbody>
      ${data.orders.length ? data.orders.map(o => {
        const pending = o.status === "PENDING";
        return `<tr style="${o.status === "CANCELLED" ? "opacity:.55" : ""}">
        ${data.can_load ? `<td>${pending ? `<input type="checkbox" class="dsChk" value="${o.id}">` : ""}</td>` : ""}
        <td style="white-space:nowrap">${esc(dsFmtTime(o.delivery_time)) || "—"}</td>
        <td>${esc(o.order_no)}</td>
        <td><b>${esc(dsCustomer(o))}</b>${o.customer_phone ? ` (${esc(o.customer_phone)})` : ""}
          ${o.delivery_address || o.customer_address ? `<br><span style="color:var(--muted);font-size:11.5px">${esc(o.delivery_address || o.customer_address)}</span>` : ""}
          ${o.notes ? `<br><span style="color:var(--muted);font-size:11.5px"><i>${esc(o.notes)}</i></span>` : ""}</td>
        <td>${o.showroom_name ? esc(o.showroom_name) : '<span class="badge danger">Unassigned</span>'}</td>
        <td>${dsItems(o)} <span style="color:var(--muted);font-size:11.5px">(${o.total_qty})</span></td>
        <td>${o.vehicle_plate ? `<span class="ds-dot" style="background:${dsTruckColor(data.vehicles, o.vehicle_id)}"></span><b>${esc(o.vehicle_plate)}</b>` : (o.driver_display ? "" : '<span style="color:var(--danger);font-size:12px">Not loaded</span>')}
          ${o.driver_display ? `<br><span style="font-size:12px">\u{1F464} ${esc(o.driver_display)}</span>` : ""}
          ${o.dispatched_by_name ? `<br><span style="font-size:11px;color:var(--muted)">by ${esc(o.dispatched_by_name)}</span>` : ""}</td>
        <td>${dsStatusBadge(o, today)}</td>
        <td style="white-space:nowrap">
          ${pending && data.can_load ? `<button class="btn small green" data-load="${o.id}">\u{1F69A} ${o.vehicle_id || o.driver_display ? "Change" : "Load"}</button>` : ""}
          ${pending && data.can_schedule ? `<button class="btn small" data-move="${o.id}">\u{1F4C5} Move</button>` : ""}
        </td></tr>`;
      }).join("") : `<tr><td colspan="9" style="color:var(--muted)">No deliveries scheduled on this day.</td></tr>`}
    </tbody></table></div>`;

  const byId = id => data.orders.find(o => o.id === Number(id));
  el.querySelectorAll("[data-load]").forEach(b => b.addEventListener("click", () => dsOpenLoadModal([byId(b.dataset.load)], data, reload)));
  el.querySelectorAll("[data-move]").forEach(b => b.addEventListener("click", () => {
    const o = byId(b.dataset.move);
    scheduleBookedOrder(o.id, o.order_no, o.delivery_date, o.delivery_time || "", reload);
  }));
  el.querySelectorAll("[data-print]").forEach(b => b.addEventListener("click", () => {
    const key = b.dataset.print;
    if (key === "none") return dsPrintLoadingSheet(date, "(not assigned)", "", noTruck);
    const g = groups.find(x => "v" + x.v.id === key);
    const drivers = [...new Set(g.orders.map(o => o.driver_display).filter(Boolean))].join(", ") || g.v.driver;
    dsPrintLoadingSheet(date, `${g.v.plate_number}${g.v.vehicle_type ? " (" + g.v.vehicle_type + ")" : ""}`, drivers, g.orders);
  }));
  if (data.can_load) {
    const bulk = document.getElementById("dsBulk");
    const sync = () => {
      const n = el.querySelectorAll(".dsChk:checked").length;
      bulk.style.display = n ? "flex" : "none";
      document.getElementById("dsBulkCount").textContent = `${n} selected`;
    };
    el.querySelectorAll(".dsChk").forEach(cb => cb.addEventListener("change", sync));
    const all = document.getElementById("dsChkAll");
    all.addEventListener("change", () => { el.querySelectorAll(".dsChk").forEach(cb => { cb.checked = all.checked; }); sync(); });
    document.getElementById("dsBulkLoad").addEventListener("click", () =>
      dsOpenLoadModal([...el.querySelectorAll(".dsChk:checked")].map(cb => byId(cb.value)), data, reload));
  }
}

// ---------------------------------------------------------------- Dispatch → Truck Loading tab
const truckLoadingView = { date: null, location: "" };
async function renderTruckLoading(c) {
  const tv = truckLoadingView;
  if (!tv.date) tv.date = dsToday();
  const canPickLoc = isAdminLike() || ["MANAGER", "ORDER_TAKER", "SUPERVISOR"].includes(state.user.role);
  c.innerHTML = `
    <div class="card" style="margin-bottom:12px;display:flex;gap:8px;flex-wrap:wrap;align-items:center">
      <button class="btn small" id="tlPrev">&lsaquo; Prev day</button>
      <input type="date" id="tlDate" value="${esc(tv.date)}">
      <button class="btn small" id="tlNext">Next day &rsaquo;</button>
      <button class="btn small" id="tlToday">Today</button>
      <button class="btn small" id="tlTomorrow">Tomorrow</button>
      ${canPickLoc ? `<select id="tlLoc">${dsLocationOptions(tv.location)}</select>` : ""}
      ${hasModule("delivery_schedule") ? `<button class="btn small" id="tlCal" style="margin-left:auto">\u{1F4C5} Calendar</button>` : ""}
    </div>
    <p style="font-size:12.5px;color:var(--muted);margin:0 0 10px">Booked orders scheduled for the day. Tick orders and press <b>Load selected on a truck</b>, or <b>Load</b> on one order, to assign the truck and driver. Each truck card shows how many items it carries (set the truck's <i>Load Capacity</i> in Vehicles to see how full it is).</p>
    <div id="tlDay"></div>`;
  const draw = () => dsRenderDay(document.getElementById("tlDay"), tv.date, { locationId: tv.location });
  const go = (d) => { tv.date = d; document.getElementById("tlDate").value = d; draw(); };
  document.getElementById("tlPrev").onclick = () => go(dsAddDays(tv.date, -1));
  document.getElementById("tlNext").onclick = () => go(dsAddDays(tv.date, 1));
  document.getElementById("tlToday").onclick = () => go(dsToday());
  document.getElementById("tlTomorrow").onclick = () => go(dsAddDays(dsToday(), 1));
  document.getElementById("tlDate").onchange = (e) => { if (e.target.value) go(e.target.value); };
  const loc = document.getElementById("tlLoc");
  if (loc) loc.onchange = (e) => { tv.location = e.target.value; draw(); };
  const cal = document.getElementById("tlCal");
  if (cal) cal.onclick = () => { deliveryScheduleView.selected = tv.date; deliveryScheduleView.month = tv.date.slice(0, 7); switchView("delivery_schedule"); };
  draw();
}

// ---------------------------------------------------------------- Delivery Schedule (calendar)
const deliveryScheduleView = { month: null, selected: null, location: "", vehicle: "", showDone: true };
async function renderDeliverySchedule(c) {
  const v = deliveryScheduleView;
  if (!v.month) v.month = dsToday().slice(0, 7);
  if (!v.selected) v.selected = dsToday();
  const canPickLoc = isAdminLike() || ["MANAGER", "ORDER_TAKER", "SUPERVISOR"].includes(state.user.role);
  c.innerHTML = `
    <div class="card" style="margin-bottom:12px;display:flex;gap:8px;flex-wrap:wrap;align-items:center">
      <button class="btn small" id="dsPrev">&lsaquo;</button>
      <div id="dsMonthLabel" style="font-weight:700;font-size:16px;min-width:150px;text-align:center"></div>
      <button class="btn small" id="dsNext">&rsaquo;</button>
      <button class="btn small" id="dsTodayBtn">Today</button>
      <input type="month" id="dsMonth" value="${esc(v.month)}">
      ${canPickLoc ? `<select id="dsLoc">${dsLocationOptions(v.location)}</select>` : ""}
      <select id="dsVeh"><option value="">All trucks</option></select>
      <label style="font-size:13px;display:flex;align-items:center;gap:4px"><input type="checkbox" id="dsShowDone" ${v.showDone ? "checked" : ""}> Show delivered</label>
    </div>
    <div id="dsAlerts"></div>
    <div id="dsCal" class="ds-cal">Loading...</div>
    <div id="dsLegend" style="display:flex;gap:10px;flex-wrap:wrap;font-size:12px;margin:8px 0 14px"></div>
    <div id="dsDayPanel"></div>
    <div id="dsUnscheduled" style="margin-top:16px"></div>`;

  const monthStart = () => v.month + "-01";
  const monthEnd = () => { const [y, m] = v.month.split("-").map(Number); return `${v.month}-${String(new Date(y, m, 0).getDate()).padStart(2, "0")}`; };
  const shiftMonth = (n) => { const [y, m] = v.month.split("-").map(Number); const d = new Date(y, m - 1 + n, 1); v.month = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`; document.getElementById("dsMonth").value = v.month; load(); };
  document.getElementById("dsPrev").onclick = () => shiftMonth(-1);
  document.getElementById("dsNext").onclick = () => shiftMonth(1);
  document.getElementById("dsTodayBtn").onclick = () => { v.month = dsToday().slice(0, 7); v.selected = dsToday(); document.getElementById("dsMonth").value = v.month; load(); };
  document.getElementById("dsMonth").onchange = (e) => { if (e.target.value) { v.month = e.target.value; load(); } };
  const locSel = document.getElementById("dsLoc");
  if (locSel) locSel.onchange = (e) => { v.location = e.target.value; load(); };
  document.getElementById("dsVeh").onchange = (e) => { v.vehicle = e.target.value; load(); };
  document.getElementById("dsShowDone").onchange = (e) => { v.showDone = e.target.checked; load(); };

  const drawDay = () => dsRenderDay(document.getElementById("dsDayPanel"), v.selected, { locationId: v.location, onChange: () => load(false) });

  async function load(withDay = true) {
    const qs = new URLSearchParams({ from: monthStart(), to: monthEnd() });
    if (v.location) qs.set("location_id", v.location);
    if (v.vehicle) qs.set("vehicle_id", v.vehicle);
    let data;
    try { data = await api("/delivery-schedule?" + qs.toString()); } catch (e) { return; }
    if (!document.getElementById("dsCal")) return;
    const [y, m] = v.month.split("-").map(Number);
    document.getElementById("dsMonthLabel").textContent = new Date(y, m - 1, 1).toLocaleDateString("en-PH", { month: "long", year: "numeric" });
    const vehSel = document.getElementById("dsVeh");
    vehSel.innerHTML = `<option value="">All trucks</option><option value="0">Not loaded on a truck</option>` +
      data.vehicles.map(x => `<option value="${x.id}">${esc(x.plate_number)}</option>`).join("");
    vehSel.value = v.vehicle;

    const orders = data.orders.filter(o => v.showDone || o.status !== "FULFILLED");
    const byDay = {};
    orders.forEach(o => { (byDay[o.delivery_date] = byDay[o.delivery_date] || []).push(o); });
    const today = data.today;
    const firstDow = new Date(y, m - 1, 1).getDay();
    const daysInMonth = new Date(y, m, 0).getDate();
    let cells = "";
    ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].forEach(d => { cells += `<div class="ds-dow">${d}</div>`; });
    for (let i = 0; i < firstDow; i++) cells += `<div class="ds-cell ds-empty"></div>`;
    for (let d = 1; d <= daysInMonth; d++) {
      const iso = `${v.month}-${String(d).padStart(2, "0")}`;
      const list = byDay[iso] || [];
      const qty = list.reduce((a, o) => a + o.total_qty, 0);
      const pendingNoTruck = list.filter(o => o.status === "PENDING" && !o.vehicle_id).length;
      const overdue = iso < today && list.some(o => o.status === "PENDING");
      const shown = list.slice(0, 3);
      cells += `<div class="ds-cell${iso === today ? " ds-today" : ""}${iso === v.selected ? " ds-sel" : ""}${list.length ? " ds-has" : ""}" data-day="${iso}">
        <div class="ds-daynum"><span>${d}</span>${list.length ? `<span class="ds-count${overdue ? " ds-overdue" : ""}">${list.length} &middot; ${qty}</span>` : ""}</div>
        <div class="ds-chips">${shown.map(o => `<div class="ds-chip${o.status === "FULFILLED" ? " ds-done" : ""}" style="border-left-color:${dsTruckColor(data.vehicles, o.vehicle_id)}" title="${esc(o.order_no)} — ${esc(dsCustomer(o))}: ${esc(o.items.map(i => i.product_name + " x" + i.qty).join(", "))}${o.vehicle_plate ? " — " + esc(o.vehicle_plate) : " — not loaded"}">${o.delivery_time ? esc(dsFmtTime(o.delivery_time)) + " " : ""}${esc(dsCustomer(o))}</div>`).join("")}
          ${list.length > 3 ? `<div class="ds-more">+${list.length - 3} more</div>` : ""}
          ${pendingNoTruck ? `<div class="ds-warnline">${pendingNoTruck} not loaded</div>` : ""}</div>
      </div>`;
    }
    document.getElementById("dsCal").innerHTML = cells;
    document.querySelectorAll("#dsCal [data-day]").forEach(el => el.addEventListener("click", () => {
      v.selected = el.dataset.day;
      document.querySelectorAll("#dsCal .ds-sel").forEach(x => x.classList.remove("ds-sel"));
      el.classList.add("ds-sel");
      drawDay();
      document.getElementById("dsDayPanel").scrollIntoView({ behavior: "smooth", block: "start" });
    }));
    const usedVeh = data.vehicles.filter(x => orders.some(o => o.vehicle_id === x.id));
    const monthQty = orders.reduce((a, o) => a + o.total_qty, 0);
    document.getElementById("dsLegend").innerHTML = `
      <span style="color:var(--muted)">This month: <b>${orders.length}</b> order(s), <b>${monthQty}</b> item(s). Each day shows <i>orders &middot; items</i>. Colour = truck:</span>
      ${usedVeh.map(x => `<span><span class="ds-dot" style="background:${dsTruckColor(data.vehicles, x.id)}"></span>${esc(x.plate_number)}</span>`).join("")}
      <span><span class="ds-dot" style="background:#c0392b"></span>Not loaded yet</span>`;
    document.getElementById("dsAlerts").innerHTML = data.overdue_pending
      ? `<div class="card" style="margin-bottom:10px;border-left:4px solid var(--danger);padding:10px 14px;font-size:13px">⚠ <b>${data.overdue_pending}</b> pending order(s) are past their delivery date — mark them delivered in Booked Orders or move their date.</div>` : "";

    const un = data.unscheduled;
    document.getElementById("dsUnscheduled").innerHTML = un.length ? `
      <h3 style="margin:0 0 8px;font-size:15px">No delivery date yet (${un.length})</h3>
      <p style="font-size:12.5px;color:var(--muted);margin:0 0 8px">Pending orders (usually from the online form or the customer portal) that still need a delivery date.</p>
      <div class="table-wrap"><table><thead><tr><th>Order #</th><th>Booked</th><th>Customer</th><th>Location</th><th>Items</th><th></th></tr></thead><tbody>
        ${un.map(o => `<tr><td>${esc(o.order_no)}</td><td>${esc(o.order_date || "")}</td>
          <td>${esc(dsCustomer(o))}${o.customer_phone ? ` (${esc(o.customer_phone)})` : ""}${o.delivery_address ? `<br><span style="color:var(--muted);font-size:11.5px">${esc(o.delivery_address)}</span>` : ""}</td>
          <td>${o.showroom_name ? esc(o.showroom_name) : '<span class="badge danger">Unassigned</span>'}</td>
          <td>${dsItems(o)}</td>
          <td>${data.can_schedule ? `<button class="btn small green" data-setdate="${o.id}">\u{1F4C5} Set Date</button>` : ""}</td></tr>`).join("")}
      </tbody></table></div>` : "";
    document.querySelectorAll("[data-setdate]").forEach(b => b.addEventListener("click", () => {
      const o = un.find(x => x.id === Number(b.dataset.setdate));
      scheduleBookedOrder(o.id, o.order_no, "", "", () => load());
    }));
    if (withDay) {
      if (v.selected.slice(0, 7) !== v.month) v.selected = v.month === today.slice(0, 7) ? today : monthStart();
      document.querySelectorAll(`#dsCal [data-day="${v.selected}"]`).forEach(x => x.classList.add("ds-sel"));
      drawDay();
    } else {
      document.querySelectorAll(`#dsCal [data-day="${v.selected}"]`).forEach(x => x.classList.add("ds-sel"));
    }
  }
  load();
}
