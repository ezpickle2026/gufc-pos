import sqlite3
import os

DB_PATH = os.environ.get("DB_PATH", os.path.join(os.path.dirname(__file__), "gufc.db"))

SCHEMA = """
CREATE TABLE IF NOT EXISTS locations (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    type TEXT NOT NULL CHECK(type IN ('WAREHOUSE','SHOWROOM')),
    address TEXT,
    status TEXT NOT NULL DEFAULT 'ACTIVE'
);

CREATE TABLE IF NOT EXISTS users (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    username TEXT UNIQUE NOT NULL,
    password_hash TEXT NOT NULL,
    name TEXT NOT NULL,
    role TEXT NOT NULL,
    location_id INTEGER REFERENCES locations(id),
    active INTEGER NOT NULL DEFAULT 1,
    created_at TEXT DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS products (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    sku TEXT UNIQUE NOT NULL,
    name TEXT NOT NULL,
    category TEXT,
    unit TEXT NOT NULL DEFAULT 'cylinder',
    price REAL NOT NULL,
    cost REAL NOT NULL DEFAULT 0,
    deposit_price REAL NOT NULL DEFAULT 0,
    price_per_kg REAL NOT NULL DEFAULT 0,
    min_stock INTEGER NOT NULL DEFAULT 0,
    active INTEGER NOT NULL DEFAULT 1
);

CREATE TABLE IF NOT EXISTS customer_categories (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT UNIQUE NOT NULL
);

CREATE TABLE IF NOT EXISTS customers (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    account_no TEXT UNIQUE NOT NULL,
    name TEXT NOT NULL,
    business_name TEXT,
    phone TEXT,
    address TEXT,
    category TEXT NOT NULL DEFAULT 'Solus',
    terms_days INTEGER NOT NULL DEFAULT 0,
    credit_limit REAL NOT NULL DEFAULT 0,
    status TEXT NOT NULL DEFAULT 'ACTIVE',
    created_at TEXT DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS inventory (
    location_id INTEGER NOT NULL REFERENCES locations(id),
    product_id INTEGER NOT NULL REFERENCES products(id),
    quantity INTEGER NOT NULL DEFAULT 0,
    PRIMARY KEY (location_id, product_id)
);

CREATE TABLE IF NOT EXISTS inventory_movements (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    ts TEXT DEFAULT (datetime('now')),
    location_id INTEGER NOT NULL REFERENCES locations(id),
    product_id INTEGER NOT NULL REFERENCES products(id),
    qty_change INTEGER NOT NULL,
    type TEXT NOT NULL,
    reference TEXT,
    user_id INTEGER REFERENCES users(id),
    notes TEXT
);

CREATE TABLE IF NOT EXISTS sales (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    sale_no TEXT UNIQUE NOT NULL,
    ts TEXT DEFAULT (datetime('now')),
    location_id INTEGER NOT NULL REFERENCES locations(id),
    user_id INTEGER NOT NULL REFERENCES users(id),
    customer_id INTEGER REFERENCES customers(id),
    sale_type TEXT NOT NULL CHECK(sale_type IN ('CASH','CREDIT')),
    subtotal REAL NOT NULL,
    discount REAL NOT NULL DEFAULT 0,
    total REAL NOT NULL,
    paid REAL NOT NULL DEFAULT 0,
    balance REAL NOT NULL DEFAULT 0,
    status TEXT NOT NULL DEFAULT 'COMPLETED' CHECK(status IN ('COMPLETED','VOIDED')),
    notes TEXT,
    is_opening_balance INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS sale_items (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    sale_id INTEGER NOT NULL REFERENCES sales(id),
    product_id INTEGER NOT NULL REFERENCES products(id),
    product_name TEXT NOT NULL,
    qty INTEGER NOT NULL,
    price REAL NOT NULL,
    subtotal REAL NOT NULL,
    sale_mode TEXT NOT NULL DEFAULT 'REFILL' CHECK(sale_mode IN ('REFILL','DEPOSIT','SWAP'))
);

CREATE TABLE IF NOT EXISTS empty_cylinder_inventory (
    location_id INTEGER NOT NULL REFERENCES locations(id),
    product_id INTEGER NOT NULL REFERENCES products(id),
    quantity INTEGER NOT NULL DEFAULT 0,
    PRIMARY KEY (location_id, product_id)
);

CREATE TABLE IF NOT EXISTS empty_cylinder_movements (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    ts TEXT DEFAULT (datetime('now')),
    location_id INTEGER NOT NULL REFERENCES locations(id),
    product_id INTEGER NOT NULL REFERENCES products(id),
    qty_change INTEGER NOT NULL,
    type TEXT NOT NULL,
    reference TEXT,
    user_id INTEGER REFERENCES users(id),
    notes TEXT
);

-- Empties of OTHER brands taken in on SWAP sales, broken down per brand.
-- product_id is the size it was swapped for (e.g. Solane LPG 11kg); on an
-- A/S-POL swap it is the product of the empty's own size + valve.
CREATE TABLE IF NOT EXISTS swapped_empty_inventory (
    location_id INTEGER NOT NULL REFERENCES locations(id),
    product_id INTEGER NOT NULL REFERENCES products(id),
    brand TEXT NOT NULL,
    quantity INTEGER NOT NULL DEFAULT 0,
    PRIMARY KEY (location_id, product_id, brand)
);

CREATE TABLE IF NOT EXISTS swapped_empty_movements (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    ts TEXT DEFAULT (datetime('now')),
    location_id INTEGER NOT NULL REFERENCES locations(id),
    product_id INTEGER NOT NULL REFERENCES products(id),
    brand TEXT NOT NULL,
    qty_change INTEGER NOT NULL,
    type TEXT NOT NULL,
    reference TEXT,
    user_id INTEGER REFERENCES users(id),
    notes TEXT
);

CREATE TABLE IF NOT EXISTS cylinder_deposits (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    customer_id INTEGER NOT NULL REFERENCES customers(id),
    product_id INTEGER NOT NULL REFERENCES products(id),
    qty_on_loan INTEGER NOT NULL DEFAULT 0,
    UNIQUE(customer_id, product_id)
);

CREATE TABLE IF NOT EXISTS payments (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    sale_id INTEGER NOT NULL REFERENCES sales(id),
    method TEXT NOT NULL,
    amount REAL NOT NULL,
    reference TEXT,
    ts TEXT DEFAULT (datetime('now')),
    user_id INTEGER REFERENCES users(id),
    payment_source TEXT NOT NULL DEFAULT 'SALE'
);

CREATE TABLE IF NOT EXISTS receivables (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    sale_id INTEGER NOT NULL REFERENCES sales(id),
    customer_id INTEGER NOT NULL REFERENCES customers(id),
    invoice_no TEXT UNIQUE NOT NULL,
    invoice_date TEXT NOT NULL,
    due_date TEXT NOT NULL,
    amount REAL NOT NULL,
    paid REAL NOT NULL DEFAULT 0,
    balance REAL NOT NULL,
    status TEXT NOT NULL DEFAULT 'CURRENT'
);

CREATE TABLE IF NOT EXISTS transfers (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    transfer_no TEXT UNIQUE NOT NULL,
    ts TEXT DEFAULT (datetime('now')),
    from_location INTEGER NOT NULL REFERENCES locations(id),
    to_location INTEGER REFERENCES locations(id),
    to_external TEXT,
    status TEXT NOT NULL DEFAULT 'RELEASED' CHECK(status IN ('RELEASED','RECEIVED','CANCELLED')),
    user_id INTEGER REFERENCES users(id),
    received_by INTEGER REFERENCES users(id),
    received_ts TEXT
);

CREATE TABLE IF NOT EXISTS transfer_items (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    transfer_id INTEGER NOT NULL REFERENCES transfers(id),
    product_id INTEGER NOT NULL REFERENCES products(id),
    qty INTEGER NOT NULL,
    cylinder_state TEXT NOT NULL DEFAULT 'FULL'
);

CREATE TABLE IF NOT EXISTS audit_logs (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    ts TEXT DEFAULT (datetime('now')),
    user_id INTEGER REFERENCES users(id),
    username TEXT,
    action TEXT NOT NULL,
    module TEXT NOT NULL,
    record_id TEXT,
    details TEXT
);

CREATE TABLE IF NOT EXISTS vehicles (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    plate_number TEXT UNIQUE NOT NULL,
    vehicle_type TEXT,
    description TEXT,
    driver TEXT,
    status TEXT NOT NULL DEFAULT 'AVAILABLE' CHECK(status IN ('AVAILABLE','DISPATCHED','IN TRANSIT','MAINTENANCE','INACTIVE')),
    odometer INTEGER DEFAULT 0,
    last_maintenance_date TEXT,
    next_maintenance_date TEXT,
    registration_expiry TEXT,
    insurance_expiry TEXT,
    notes TEXT
);

CREATE TABLE IF NOT EXISTS hauling_schedule (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    hauling_no TEXT UNIQUE NOT NULL,
    scheduled_date TEXT NOT NULL,
    vehicle_id INTEGER REFERENCES vehicles(id),
    driver TEXT,
    plant_name TEXT NOT NULL,
    destination_location_id INTEGER REFERENCES locations(id),
    product_id INTEGER REFERENCES products(id),
    qty INTEGER,
    status TEXT NOT NULL DEFAULT 'SCHEDULED' CHECK(status IN ('SCHEDULED','LOADING','IN TRANSIT','COMPLETED','CANCELLED')),
    notes TEXT,
    created_by INTEGER REFERENCES users(id),
    created_at TEXT DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS hauling_schedule_items (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    hauling_id INTEGER NOT NULL REFERENCES hauling_schedule(id),
    product_id INTEGER NOT NULL REFERENCES products(id),
    qty INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS employees (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    position TEXT,
    location_id INTEGER REFERENCES locations(id),
    linked_user_id INTEGER REFERENCES users(id),
    contact_number TEXT,
    hire_date TEXT,
    status TEXT NOT NULL DEFAULT 'ACTIVE' CHECK(status IN ('ACTIVE','ON LEAVE','INACTIVE')),
    notes TEXT
);

-- The Staff Schedule page was removed; the table stays so old shifts are not lost.
CREATE TABLE IF NOT EXISTS staff_schedule (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    employee_id INTEGER NOT NULL REFERENCES employees(id),
    shift_date TEXT NOT NULL,
    shift_start TEXT,
    shift_end TEXT,
    location_id INTEGER REFERENCES locations(id),
    notes TEXT,
    created_by INTEGER REFERENCES users(id)
);

CREATE TABLE IF NOT EXISTS commercial_deliveries (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    delivery_no TEXT UNIQUE NOT NULL,
    delivery_date TEXT DEFAULT (datetime('now')),
    customer_id INTEGER NOT NULL REFERENCES customers(id),
    location_id INTEGER NOT NULL REFERENCES locations(id),
    product_id INTEGER NOT NULL REFERENCES products(id),
    billing_type TEXT NOT NULL DEFAULT 'WIWO' CHECK(billing_type IN ('WIWO','READING','DR')),
    meter_label TEXT,
    previous_reading REAL,
    current_reading REAL,
    status TEXT NOT NULL DEFAULT 'DELIVERED' CHECK(status IN ('DELIVERED','PICKED_UP','BILLED','CANCELLED')),
    pickup_date TEXT,
    price_per_kg REAL,
    billed_amount REAL,
    sale_id INTEGER REFERENCES sales(id),
    notes TEXT,
    created_by INTEGER REFERENCES users(id),
    collected_by INTEGER REFERENCES users(id),
    billed_by INTEGER REFERENCES users(id),
    dr_ref TEXT,
    delivered_qty INTEGER,
    kg_per_cylinder REAL,
    total_residual_kg REAL
);

-- DR (manual) 50kg billing: the cylinders pulled out at delivery. Serial
-- numbers don't have to match what was delivered; only the residual LPG
-- left in each pulled-out cylinder is deducted from the bill.
CREATE TABLE IF NOT EXISTS commercial_pullouts (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    delivery_id INTEGER NOT NULL REFERENCES commercial_deliveries(id),
    serial_no TEXT,
    gross_weight REAL,
    tare_weight REAL,
    residual_kg REAL NOT NULL DEFAULT 0
);

-- Sales Department targets: 4 tiers per month, split Domestic (11kg and
-- 1.4kg) / Commercial (50kg), for the whole business, a location, or a
-- customer. qty = cylinders.
CREATE TABLE IF NOT EXISTS sales_targets (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    scope TEXT NOT NULL CHECK(scope IN ('OVERALL','LOCATION','CUSTOMER')),
    scope_id INTEGER NOT NULL DEFAULT 0,
    month TEXT NOT NULL,
    segment TEXT NOT NULL CHECK(segment IN ('DOMESTIC','COMMERCIAL')),
    tier INTEGER NOT NULL CHECK(tier BETWEEN 1 AND 4),
    qty INTEGER NOT NULL,
    updated_by INTEGER REFERENCES users(id),
    updated_at TEXT DEFAULT (datetime('now')),
    UNIQUE(scope, scope_id, month, segment, tier)
);

CREATE TABLE IF NOT EXISTS commercial_delivery_cylinders (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    delivery_id INTEGER NOT NULL REFERENCES commercial_deliveries(id),
    cylinder_label TEXT,
    gross_weight_in REAL NOT NULL,
    tare_weight REAL NOT NULL,
    net_weight_in REAL NOT NULL,
    gross_weight_out REAL,
    net_weight_out REAL,
    consumption_weight REAL
);

-- READING billing: the beginning reading of each customer's meter / tank.
-- Must be entered before the first READING bill; after that the previous
-- reading always comes from the last bill (or this, for the first one).
CREATE TABLE IF NOT EXISTS commercial_meters (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    customer_id INTEGER NOT NULL REFERENCES customers(id),
    meter_label TEXT NOT NULL DEFAULT '',
    beginning_reading REAL NOT NULL,
    set_by INTEGER REFERENCES users(id),
    set_at TEXT DEFAULT (datetime('now')),
    UNIQUE(customer_id, meter_label)
);

-- Delivery Driver's record of a 50kg Commercial delivery, made on the
-- driver's phone at the customer: serial / tare / gross of each cylinder
-- delivered and pulled out, acknowledged by the recipient's signature.
-- Linked to the POS sale (sale_id) or to the For Delivery order (pending_id,
-- whose sale_id is set once it is marked delivered). Accounting's Generate
-- Billing uses the pull-outs recorded here. Locked for the driver once
-- signed; before billing Accounting / Admin can correct the cylinders
-- (reason required, audited), or a void (Admin / Manager / Accounting)
-- lets the driver redo it.
CREATE TABLE IF NOT EXISTS delivery_records (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    record_no TEXT UNIQUE NOT NULL,
    sale_id INTEGER REFERENCES sales(id),
    pending_id INTEGER REFERENCES pending_sales(id),
    customer_id INTEGER NOT NULL REFERENCES customers(id),
    location_id INTEGER REFERENCES locations(id),
    driver_id INTEGER NOT NULL REFERENCES users(id),
    recorded_at TEXT DEFAULT (datetime('now')),
    recipient_name TEXT NOT NULL,
    signature TEXT NOT NULL,
    notes TEXT,
    status TEXT NOT NULL DEFAULT 'SIGNED' CHECK(status IN ('SIGNED','VOID')),
    voided_by INTEGER REFERENCES users(id),
    voided_at TEXT,
    void_reason TEXT,
    edited_by INTEGER REFERENCES users(id),
    edited_at TEXT,
    edit_reason TEXT
);

CREATE TABLE IF NOT EXISTS delivery_record_cylinders (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    record_id INTEGER NOT NULL REFERENCES delivery_records(id),
    kind TEXT NOT NULL CHECK(kind IN ('DELIVERED','PULLOUT')),
    serial_no TEXT NOT NULL,
    tare_weight REAL NOT NULL,
    gross_weight REAL NOT NULL,
    net_kg REAL NOT NULL
);

-- Which Delivery Driver takes a 50kg Commercial delivery. Set by the
-- Dispatcher or Supervisor; the driver sees only what is assigned to them.
-- source PENDING = For Delivery order (pending_sales.id), SALE = sales.id.
CREATE TABLE IF NOT EXISTS delivery_assignments (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    source TEXT NOT NULL CHECK(source IN ('PENDING','SALE')),
    source_id INTEGER NOT NULL,
    driver_id INTEGER NOT NULL REFERENCES users(id),
    assigned_by INTEGER REFERENCES users(id),
    assigned_at TEXT DEFAULT (datetime('now')),
    UNIQUE(source, source_id)
);

-- Client map: every time someone pins a customer's location (usually the
-- delivery team on their phone at the customer's door). The latest pin is
-- also kept on customers.latitude / longitude for the map.
CREATE TABLE IF NOT EXISTS customer_location_pins (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    customer_id INTEGER NOT NULL REFERENCES customers(id),
    latitude REAL NOT NULL,
    longitude REAL NOT NULL,
    accuracy_m REAL,
    source TEXT NOT NULL DEFAULT 'GPS' CHECK(source IN ('GPS','MAP')),
    pinned_by INTEGER REFERENCES users(id),
    pinned_at TEXT DEFAULT (datetime('now')),
    notes TEXT
);

CREATE TABLE IF NOT EXISTS schema_migrations (
    migration_key TEXT PRIMARY KEY,
    applied_at TEXT DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS roles (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT UNIQUE NOT NULL,
    is_builtin INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS role_permissions (
    role_name TEXT NOT NULL,
    module_key TEXT NOT NULL,
    PRIMARY KEY (role_name, module_key)
);

CREATE TABLE IF NOT EXISTS booked_orders (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    order_no TEXT UNIQUE NOT NULL,
    order_date TEXT DEFAULT (datetime('now')),
    customer_id INTEGER REFERENCES customers(id),
    customer_name_freeform TEXT,
    customer_phone TEXT,
    delivery_address TEXT,
    showroom_location_id INTEGER REFERENCES locations(id),
    source TEXT NOT NULL DEFAULT 'STAFF' CHECK(source IN ('STAFF','CUSTOMER')),
    status TEXT NOT NULL DEFAULT 'PENDING' CHECK(status IN ('PENDING','FULFILLED','CANCELLED')),
    notes TEXT,
    created_by INTEGER REFERENCES users(id),
    fulfilled_by INTEGER REFERENCES users(id),
    fulfilled_at TEXT
);

CREATE TABLE IF NOT EXISTS booked_order_items (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    order_id INTEGER NOT NULL REFERENCES booked_orders(id),
    product_id INTEGER NOT NULL REFERENCES products(id),
    qty INTEGER NOT NULL
);

-- Customer Portal logins: one per customer account. Kept apart from the
-- staff `users` table so a customer login can never reach staff screens.
CREATE TABLE IF NOT EXISTS customer_accounts (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    customer_id INTEGER UNIQUE NOT NULL REFERENCES customers(id),
    username TEXT UNIQUE NOT NULL,
    password_hash TEXT NOT NULL,
    active INTEGER NOT NULL DEFAULT 1,
    session_version INTEGER NOT NULL DEFAULT 1,
    failed_attempts INTEGER NOT NULL DEFAULT 0,
    locked_until TEXT,
    last_login TEXT,
    created_at TEXT DEFAULT (datetime('now')),
    created_by INTEGER REFERENCES users(id)
);

CREATE TABLE IF NOT EXISTS discounts (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    type TEXT NOT NULL CHECK(type IN ('PERCENT','FIXED')),
    value REAL NOT NULL,
    product_id INTEGER REFERENCES products(id),
    min_qty INTEGER NOT NULL DEFAULT 1,
    start_date TEXT,
    end_date TEXT,
    active INTEGER NOT NULL DEFAULT 1,
    notes TEXT,
    created_at TEXT DEFAULT (datetime('now'))
);

-- Package promos: several products sold together for one package price.
-- Each component comes out of stock on its own when the package is sold.
CREATE TABLE IF NOT EXISTS promo_packages (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    price REAL NOT NULL,
    start_date TEXT,
    end_date TEXT,
    active INTEGER NOT NULL DEFAULT 1,
    notes TEXT,
    created_at TEXT DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS promo_package_items (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    package_id INTEGER NOT NULL REFERENCES promo_packages(id) ON DELETE CASCADE,
    product_id INTEGER NOT NULL REFERENCES products(id),
    qty INTEGER NOT NULL DEFAULT 1,
    sale_mode TEXT NOT NULL DEFAULT 'REFILL'
);

CREATE TABLE IF NOT EXISTS incident_reports (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    report_no TEXT UNIQUE NOT NULL,
    ts TEXT DEFAULT (datetime('now')),
    location_id INTEGER REFERENCES locations(id),
    reported_by INTEGER REFERENCES users(id),
    category TEXT,
    severity TEXT NOT NULL DEFAULT 'LOW' CHECK(severity IN ('LOW','MEDIUM','HIGH','CRITICAL')),
    description TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'OPEN' CHECK(status IN ('OPEN','RESOLVED')),
    resolution_notes TEXT,
    resolved_by INTEGER REFERENCES users(id),
    resolved_at TEXT
);

CREATE TABLE IF NOT EXISTS incident_report_attachments (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    incident_id INTEGER NOT NULL REFERENCES incident_reports(id),
    filename TEXT NOT NULL,
    mimetype TEXT NOT NULL,
    size_bytes INTEGER NOT NULL,
    file_data BLOB NOT NULL,
    uploaded_by INTEGER REFERENCES users(id),
    uploaded_at TEXT DEFAULT (datetime('now'))
);

-- POS sales entered "For Delivery": the order is taken now (prices locked)
-- but nothing moves until it is delivered. Marking it delivered records the
-- real sale on that day (stock out, payments, receivable), so the End of Day
-- report counts it on the day it actually went out.
CREATE TABLE IF NOT EXISTS pending_sales (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    pending_no TEXT UNIQUE NOT NULL,
    ts TEXT DEFAULT (datetime('now')),
    location_id INTEGER NOT NULL REFERENCES locations(id),
    created_by INTEGER NOT NULL REFERENCES users(id),
    customer_id INTEGER REFERENCES customers(id),
    walkin_name TEXT,
    sale_type TEXT NOT NULL DEFAULT 'CASH' CHECK(sale_type IN ('CASH','CREDIT')),
    withholding_tax INTEGER NOT NULL DEFAULT 0,
    payload TEXT NOT NULL,
    total REAL NOT NULL DEFAULT 0,
    amount_due REAL NOT NULL DEFAULT 0,
    delivery_address TEXT,
    notes TEXT,
    status TEXT NOT NULL DEFAULT 'PENDING' CHECK(status IN ('PENDING','DELIVERED','CANCELLED')),
    sale_id INTEGER REFERENCES sales(id),
    delivered_at TEXT,
    delivered_by INTEGER REFERENCES users(id),
    cancelled_at TEXT,
    cancelled_by INTEGER REFERENCES users(id),
    cancel_reason TEXT
);

-- Remittance & Deposits: check and balance of the money collected in the
-- POS / receivables against what was turned over, deposited and spent.
CREATE TABLE IF NOT EXISTS remittances (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    remittance_no TEXT UNIQUE NOT NULL,
    ts TEXT DEFAULT (datetime('now')),
    collection_date TEXT NOT NULL,
    remit_date TEXT NOT NULL,
    location_id INTEGER REFERENCES locations(id),
    remitted_by INTEGER REFERENCES users(id),
    received_by INTEGER REFERENCES users(id),
    expected_total REAL NOT NULL DEFAULT 0,
    amount_total REAL NOT NULL DEFAULT 0,
    cash_count TEXT,
    notes TEXT,
    status TEXT NOT NULL DEFAULT 'RECEIVED' CHECK(status IN ('RECEIVED','CANCELLED')),
    cancelled_at TEXT,
    cancelled_by INTEGER REFERENCES users(id),
    cancel_reason TEXT
);

CREATE TABLE IF NOT EXISTS remittance_lines (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    remittance_id INTEGER NOT NULL REFERENCES remittances(id),
    method TEXT NOT NULL,
    expected REAL NOT NULL DEFAULT 0,
    amount REAL NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS bank_deposits (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    deposit_no TEXT UNIQUE NOT NULL,
    ts TEXT DEFAULT (datetime('now')),
    deposit_date TEXT NOT NULL,
    location_id INTEGER REFERENCES locations(id),
    bank_account TEXT NOT NULL,
    slip_no TEXT,
    cash_amount REAL NOT NULL DEFAULT 0,
    cheque_amount REAL NOT NULL DEFAULT 0,
    total REAL NOT NULL DEFAULT 0,
    user_id INTEGER REFERENCES users(id),
    notes TEXT,
    status TEXT NOT NULL DEFAULT 'DEPOSITED' CHECK(status IN ('DEPOSITED','CANCELLED')),
    cancelled_at TEXT,
    cancelled_by INTEGER REFERENCES users(id),
    cancel_reason TEXT
);

-- One row per cheque received (POS sale or receivable collection). Kept in
-- step with the payments table: payment_id has no foreign key on purpose,
-- so editing a sale's payments is never blocked by its cheque.
CREATE TABLE IF NOT EXISTS cheques (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    payment_id INTEGER UNIQUE,
    sale_id INTEGER,
    customer_id INTEGER,
    location_id INTEGER,
    received_date TEXT,
    cheque_no TEXT,
    bank TEXT,
    cheque_date TEXT,
    amount REAL NOT NULL DEFAULT 0,
    status TEXT NOT NULL DEFAULT 'ON_HAND'
        CHECK(status IN ('ON_HAND','DEPOSITED','CLEARED','BOUNCED','CANCELLED')),
    deposit_id INTEGER,
    cleared_date TEXT,
    bounced_date TEXT,
    bounce_reason TEXT,
    bounce_receivable_id INTEGER,
    notes TEXT,
    updated_at TEXT
);

CREATE TABLE IF NOT EXISTS cash_transactions (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    txn_no TEXT UNIQUE NOT NULL,
    ts TEXT DEFAULT (datetime('now')),
    txn_date TEXT NOT NULL,
    location_id INTEGER REFERENCES locations(id),
    txn_type TEXT NOT NULL,
    direction TEXT NOT NULL CHECK(direction IN ('IN','OUT')),
    amount REAL NOT NULL,
    description TEXT NOT NULL,
    reference TEXT,
    user_id INTEGER REFERENCES users(id),
    status TEXT NOT NULL DEFAULT 'POSTED' CHECK(status IN ('POSTED','CANCELLED')),
    cancelled_at TEXT,
    cancelled_by INTEGER REFERENCES users(id),
    cancel_reason TEXT
);

-- Expense Fund: Accounting releases a fund (cash advance / revolving fund)
-- to any employee (user). The employee records each expense with the
-- receipt / photo attached, then submits them for replenishment. Balance =
-- funds released - cash returned - expenses (not rejected / cancelled).
CREATE TABLE IF NOT EXISTS expense_fund_txns (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    txn_no TEXT UNIQUE NOT NULL,
    ts TEXT DEFAULT (datetime('now')),
    txn_date TEXT NOT NULL,
    user_id INTEGER NOT NULL REFERENCES users(id),
    location_id INTEGER REFERENCES locations(id),
    txn_type TEXT NOT NULL CHECK(txn_type IN ('RELEASE','RETURN')),
    amount REAL NOT NULL,
    source_user_id INTEGER REFERENCES users(id),
    method TEXT,
    reference TEXT,
    purpose TEXT,
    replenishment_id INTEGER,
    recorded_by INTEGER REFERENCES users(id),
    acknowledged_at TEXT,
    status TEXT NOT NULL DEFAULT 'POSTED' CHECK(status IN ('POSTED','CANCELLED')),
    cancelled_at TEXT,
    cancelled_by INTEGER REFERENCES users(id),
    cancel_reason TEXT
);

CREATE TABLE IF NOT EXISTS expenses (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    expense_no TEXT UNIQUE NOT NULL,
    ts TEXT DEFAULT (datetime('now')),
    expense_date TEXT NOT NULL,
    user_id INTEGER NOT NULL REFERENCES users(id),
    location_id INTEGER REFERENCES locations(id),
    category TEXT NOT NULL,
    payee TEXT,
    description TEXT NOT NULL,
    receipt_no TEXT,
    amount REAL NOT NULL,
    recorded_by INTEGER REFERENCES users(id),
    replenishment_id INTEGER,
    status TEXT NOT NULL DEFAULT 'PENDING'
        CHECK(status IN ('PENDING','SUBMITTED','APPROVED','REJECTED','CANCELLED')),
    reviewed_by INTEGER REFERENCES users(id),
    reviewed_at TEXT,
    review_notes TEXT,
    cancelled_at TEXT,
    cancelled_by INTEGER REFERENCES users(id),
    cancel_reason TEXT
);

CREATE TABLE IF NOT EXISTS expense_attachments (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    expense_id INTEGER NOT NULL REFERENCES expenses(id),
    filename TEXT NOT NULL,
    mimetype TEXT NOT NULL,
    size_bytes INTEGER NOT NULL,
    file_data BLOB NOT NULL,
    uploaded_by INTEGER REFERENCES users(id),
    uploaded_at TEXT DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS expense_replenishments (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    rep_no TEXT UNIQUE NOT NULL,
    ts TEXT DEFAULT (datetime('now')),
    user_id INTEGER NOT NULL REFERENCES users(id),
    location_id INTEGER REFERENCES locations(id),
    submitted_by INTEGER REFERENCES users(id),
    period_from TEXT NOT NULL,
    period_to TEXT NOT NULL,
    total_expense REAL NOT NULL DEFAULT 0,
    expense_count INTEGER NOT NULL DEFAULT 0,
    beginning_balance REAL NOT NULL DEFAULT 0,
    funds_received REAL NOT NULL DEFAULT 0,
    cash_returned REAL NOT NULL DEFAULT 0,
    ending_balance REAL NOT NULL DEFAULT 0,
    notes TEXT,
    status TEXT NOT NULL DEFAULT 'SUBMITTED' CHECK(status IN ('SUBMITTED','REPLENISHED','CANCELLED')),
    approved_total REAL,
    rejected_total REAL,
    replenished_amount REAL,
    reviewed_by INTEGER REFERENCES users(id),
    reviewed_at TEXT,
    review_notes TEXT,
    cancelled_at TEXT,
    cancelled_by INTEGER REFERENCES users(id),
    cancel_reason TEXT
);

-- Memorandums (Accounting / Manager / Admin). Control number
-- GUFC-YYYY-MM-NNN, the sequence restarting every month (by memo date).
-- Never deleted: cancelled with a reason.
CREATE TABLE IF NOT EXISTS memorandums (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    memo_no TEXT UNIQUE NOT NULL,
    memo_date TEXT NOT NULL,
    to_text TEXT NOT NULL,
    from_text TEXT NOT NULL,
    cc_text TEXT,
    subject TEXT NOT NULL,
    body TEXT NOT NULL,
    created_by INTEGER REFERENCES users(id),
    created_at TEXT DEFAULT (datetime('now')),
    updated_by INTEGER REFERENCES users(id),
    updated_at TEXT,
    status TEXT NOT NULL DEFAULT 'ACTIVE' CHECK(status IN ('ACTIVE','CANCELLED')),
    cancelled_at TEXT,
    cancelled_by INTEGER REFERENCES users(id),
    cancel_reason TEXT
);

-- Monthly cashback (MRTO / ERTO / Solus by default). Tanks bought in a month
-- earn a cashback per tank by tier; it is credited on the 1st of the next
-- month and used up as a discount on that customer's next orders.
-- amount: + credit (EARNED, ADJUSTMENT, REVERSAL, MANUAL+) / - used (APPLIED, MANUAL-).
-- period: EARNED/ADJUSTMENT = the month the tanks were bought; others = month of the entry.
CREATE TABLE IF NOT EXISTS cashback_ledger (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    customer_id INTEGER NOT NULL REFERENCES customers(id),
    entry_date TEXT NOT NULL,
    period TEXT NOT NULL,
    type TEXT NOT NULL CHECK(type IN ('EARNED','ADJUSTMENT','APPLIED','REVERSAL','MANUAL')),
    tanks INTEGER,
    rate REAL,
    amount REAL NOT NULL,
    sale_id INTEGER REFERENCES sales(id),
    notes TEXT,
    created_by INTEGER REFERENCES users(id),
    created_at TEXT DEFAULT (datetime('now')),
    opening INTEGER NOT NULL DEFAULT 0  -- 1 = the customer's beginning balance (MANUAL, once per customer)
);

-- Months whose cashback has been computed and credited.
CREATE TABLE IF NOT EXISTS cashback_periods (
    period TEXT PRIMARY KEY,
    posted_at TEXT DEFAULT (datetime('now')),
    posted_by INTEGER REFERENCES users(id),
    customers INTEGER NOT NULL DEFAULT 0,
    total REAL NOT NULL DEFAULT 0
);

-- LPG price movement: one row per size, price type and effective date.
-- Names are kept as text so the history stays when a user is removed.
CREATE TABLE IF NOT EXISTS lpg_prices (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    effective_date TEXT NOT NULL,
    size TEXT NOT NULL,          -- '1.4' | '11' | '50'
    kind TEXT NOT NULL,          -- PLANT | SELLING | BEST (BEST = 50kg only)
    price REAL NOT NULL,         -- the resulting price
    mode TEXT NOT NULL DEFAULT 'BASE',  -- BASE (price typed in) | ADJUST (+/- on the price before it)
    adjustment REAL,             -- ADJUST only
    pos_status TEXT,             -- selling price adjustments: PENDING | APPLIED | REVERSED
    notes TEXT,
    status TEXT NOT NULL DEFAULT 'ACTIVE',  -- ACTIVE | CANCELLED
    created_at TEXT DEFAULT (datetime('now')),
    created_by_name TEXT,
    cancelled_at TEXT,
    cancelled_by_name TEXT,
    cancel_reason TEXT
);

-- POS products changed by a selling price adjustment (used to undo it).
CREATE TABLE IF NOT EXISTS lpg_price_products (
    entry_id INTEGER NOT NULL REFERENCES lpg_prices(id),
    product_id INTEGER NOT NULL,
    old_price REAL NOT NULL,
    new_price REAL NOT NULL,
    PRIMARY KEY (entry_id, product_id)
);

-- Projected clients (prospects) and their LPG supply proposals. Names are
-- kept as text so the history stays when a user is removed.
CREATE TABLE IF NOT EXISTS prospects (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    business_name TEXT NOT NULL,
    contact_person TEXT,
    contact_position TEXT,
    phone TEXT,
    email TEXT,
    address TEXT,
    business_type TEXT,          -- e.g. Restaurant, Hotel, Retailer
    category TEXT,               -- customer category it would fall under
    status TEXT NOT NULL DEFAULT 'NEW',
    current_brand TEXT,
    current_supplier TEXT,
    current_price TEXT,          -- as told by the client, e.g. "3,900 per 50kg"
    usage_1_4 REAL NOT NULL DEFAULT 0,       -- average tanks per month
    usage_11 REAL NOT NULL DEFAULT 0,
    usage_50 REAL NOT NULL DEFAULT 0,
    usage_other_kg REAL NOT NULL DEFAULT 0,  -- other sizes / bulk, in kg per month
    follow_up_date TEXT,
    handled_by TEXT,
    notes TEXT,
    latitude REAL,
    longitude REAL,
    created_at TEXT DEFAULT (datetime('now')),
    created_by_name TEXT,
    updated_at TEXT,
    updated_by_name TEXT
);

CREATE TABLE IF NOT EXISTS prospect_proposals (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    proposal_no TEXT UNIQUE NOT NULL,
    prospect_id INTEGER NOT NULL REFERENCES prospects(id),
    proposal_date TEXT NOT NULL,
    valid_until TEXT NOT NULL,
    items TEXT NOT NULL,         -- JSON [{product, unit, qty, price}], prices as offered
    intro TEXT,
    terms TEXT,
    prepared_by TEXT,
    prepared_position TEXT,
    prepared_contact TEXT,
    created_at TEXT DEFAULT (datetime('now')),
    created_by_name TEXT,
    updated_at TEXT,
    updated_by_name TEXT
);
CREATE INDEX IF NOT EXISTS idx_prospect_proposals_prospect ON prospect_proposals(prospect_id);

CREATE TABLE IF NOT EXISTS app_settings (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL,
    updated_at TEXT DEFAULT (datetime('now')),
    updated_by INTEGER REFERENCES users(id)
);
"""


def _column_exists(conn, table, column):
    cols = [r[1] for r in conn.execute(f"PRAGMA table_info({table})").fetchall()]
    return column in cols


def _users_table_has_open_role(conn):
    """True once the users.role column has no CHECK constraint at all —
    needed so custom role names (beyond the 5 built-ins) can be assigned."""
    row = conn.execute(
        "SELECT sql FROM sqlite_master WHERE type='table' AND name='users'"
    ).fetchone()
    return bool(row) and "CHECK" not in row[0]


# Modules a role can be granted access to via the custom role/permission system.
# NOTE: user management, product management, and location management are
# deliberately NOT part of this list — those stay hardcoded to Admin (and
# Manager for user management) as a safety rail, so a misconfigured custom
# role can never grant itself financial/administrative control.
MODULE_KEYS = [
    "dashboard", "pos", "sales", "customers", "receivables", "inventory",
    "inventory_ledger", "cylinder_deposits", "transfers", "hauling", "vehicles",
    "employees", "reports", "audit",
    "booked_orders", "incident_reports", "commercial_deliveries",
    "eod_report", "receivables_summary", "customer_growth",
    "stock_import", "sales_targets", "driver_deliveries", "delivery_assign",
    "client_pin", "client_map", "remittances", "delivery_schedule",
    "expense_funds", "expense_sub_release", "cashback", "analytics", "lpg_prices", "prospects",
]

# Roles with Admin-level access. OPERATION_HEAD can do everything Admin can
# EXCEPT the System Reset (Go Live), which stays Admin-only.
ADMIN_LIKE_ROLES = ("ADMIN", "OPERATION_HEAD")

DEFAULT_ROLE_PERMISSIONS = {
    "ADMIN": MODULE_KEYS,  # ADMIN always has everything regardless of this table
    "OPERATION_HEAD": MODULE_KEYS,  # also always full access (minus System Reset)
    "MANAGER": [
        "dashboard", "sales", "customers", "receivables", "inventory",
        "inventory_ledger", "cylinder_deposits", "hauling", "vehicles",
        "employees", "reports", "audit",
        "booked_orders", "incident_reports", "commercial_deliveries", "eod_report",
        "customer_growth", "sales_targets", "remittances", "delivery_schedule",
        "expense_funds", "cashback", "analytics", "lpg_prices", "prospects",
    ],
    "ACCOUNTING": [
        "dashboard", "sales", "customers", "receivables", "reports", "eod_report",
        "receivables_summary", "customer_growth", "commercial_deliveries", "remittances",
        "expense_funds", "cashback", "analytics", "lpg_prices",
    ],
    "ATTENDANT": [
        "dashboard", "pos", "sales", "customers", "receivables", "inventory",
        "cylinder_deposits", "booked_orders", "incident_reports",
        "eod_report", "delivery_schedule",
    ],
    "DISPATCHER": [
        "dashboard", "inventory", "transfers", "incident_reports",
        "commercial_deliveries", "stock_import", "delivery_assign", "client_pin",
        "delivery_schedule",
    ],
    "ORDER_TAKER": [
        "dashboard", "booked_orders", "customers", "incident_reports",
        "transfers", "stock_import", "delivery_schedule",
    ],
    "SUPERVISOR": [
        "dashboard", "sales", "inventory", "stock_import", "incident_reports",
        "delivery_assign", "booked_orders", "transfers", "delivery_schedule", "expense_sub_release",
    ],
    "DELIVERY_DRIVER": ["driver_deliveries", "client_pin"],
}


def migrate_schema():
    """Safe, idempotent migrations for databases created before this update.
    Never drops or overwrites existing data. Runs on every boot; each step is
    a no-op if already applied."""
    conn = get_db()

    # 1. New nullable columns — plain ALTER TABLE, always safe.
    if not _column_exists(conn, "products", "deposit_price"):
        conn.execute("ALTER TABLE products ADD COLUMN deposit_price REAL NOT NULL DEFAULT 0")
    if not _column_exists(conn, "products", "price_per_kg"):
        conn.execute("ALTER TABLE products ADD COLUMN price_per_kg REAL NOT NULL DEFAULT 0")
    if not _column_exists(conn, "sale_items", "sale_mode"):
        conn.execute("ALTER TABLE sale_items ADD COLUMN sale_mode TEXT NOT NULL DEFAULT 'REFILL'")
    if not _column_exists(conn, "commercial_deliveries", "billing_type"):
        conn.execute("ALTER TABLE commercial_deliveries ADD COLUMN billing_type TEXT NOT NULL DEFAULT 'WIWO'")
    if not _column_exists(conn, "commercial_deliveries", "meter_label"):
        conn.execute("ALTER TABLE commercial_deliveries ADD COLUMN meter_label TEXT")
    if not _column_exists(conn, "commercial_deliveries", "previous_reading"):
        conn.execute("ALTER TABLE commercial_deliveries ADD COLUMN previous_reading REAL")
    if not _column_exists(conn, "commercial_deliveries", "current_reading"):
        conn.execute("ALTER TABLE commercial_deliveries ADD COLUMN current_reading REAL")
    conn.commit()

    # 2. users.role needs to become a free-text field (no CHECK) so custom role
    #    names can be assigned. SQLite can't drop a CHECK constraint directly,
    #    so recreate the table and copy the data across.
    if not _users_table_has_open_role(conn):
        conn.execute("PRAGMA foreign_keys = OFF")
        conn.execute("""
            CREATE TABLE users_new (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                username TEXT UNIQUE NOT NULL,
                password_hash TEXT NOT NULL,
                name TEXT NOT NULL,
                role TEXT NOT NULL,
                location_id INTEGER REFERENCES locations(id),
                active INTEGER NOT NULL DEFAULT 1,
                created_at TEXT DEFAULT (datetime('now'))
            )
        """)
        conn.execute("""
            INSERT INTO users_new (id, username, password_hash, name, role, location_id, active, created_at)
            SELECT id, username, password_hash, name, role, location_id, active, created_at FROM users
        """)
        conn.execute("DROP TABLE users")
        conn.execute("ALTER TABLE users_new RENAME TO users")
        conn.execute("PRAGMA foreign_keys = ON")
        conn.commit()

    # 3. Seed the default customer categories once, if the table is empty.
    if conn.execute("SELECT COUNT(*) c FROM customer_categories").fetchone()["c"] == 0:
        for name in ["ERTO", "MRTO", "Commercial", "DOMCOM", "Solus", "ETC"]:
            conn.execute("INSERT OR IGNORE INTO customer_categories (name) VALUES (?)", (name,))
        conn.commit()

    # 4. Seed the 5 built-in roles and their default module permissions, once.
    if conn.execute("SELECT COUNT(*) c FROM roles").fetchone()["c"] == 0:
        for role_name in DEFAULT_ROLE_PERMISSIONS:
            conn.execute("INSERT OR IGNORE INTO roles (name, is_builtin) VALUES (?, 1)", (role_name,))
        for role_name, modules in DEFAULT_ROLE_PERMISSIONS.items():
            for m in modules:
                conn.execute("INSERT OR IGNORE INTO role_permissions (role_name, module_key) VALUES (?,?)",
                             (role_name, m))
        conn.commit()

    # 5. Backfill hauling_schedule_items from any pre-existing single-product
    #    hauling rows (the table now supports multiple products per trip).
    #    Only runs once — skipped if hauling_schedule_items already has rows.
    if conn.execute("SELECT COUNT(*) c FROM hauling_schedule_items").fetchone()["c"] == 0:
        old_rows = conn.execute(
            "SELECT id, product_id, qty FROM hauling_schedule WHERE product_id IS NOT NULL AND qty IS NOT NULL"
        ).fetchall()
        for r in old_rows:
            conn.execute("INSERT INTO hauling_schedule_items (hauling_id, product_id, qty) VALUES (?,?,?)",
                         (r["id"], r["product_id"], r["qty"]))
        conn.commit()

    # 6. booked_orders.showroom_location_id needs to become nullable (a
    #    customer-submitted order has no location until an Order Taker
    #    assigns one), and needs a `source` column. SQLite can't relax a
    #    NOT NULL constraint directly, so recreate the table and copy data.
    row = conn.execute("SELECT sql FROM sqlite_master WHERE type='table' AND name='booked_orders'").fetchone()
    if row and "showroom_location_id INTEGER NOT NULL" in row[0]:
        conn.execute("PRAGMA foreign_keys = OFF")
        has_source = _column_exists(conn, "booked_orders", "source")
        conn.execute("""
            CREATE TABLE booked_orders_new (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                order_no TEXT UNIQUE NOT NULL,
                order_date TEXT DEFAULT (datetime('now')),
                customer_id INTEGER REFERENCES customers(id),
                customer_name_freeform TEXT,
                customer_phone TEXT,
                showroom_location_id INTEGER REFERENCES locations(id),
                source TEXT NOT NULL DEFAULT 'STAFF' CHECK(source IN ('STAFF','CUSTOMER')),
                status TEXT NOT NULL DEFAULT 'PENDING' CHECK(status IN ('PENDING','FULFILLED','CANCELLED')),
                notes TEXT,
                created_by INTEGER REFERENCES users(id),
                fulfilled_by INTEGER REFERENCES users(id),
                fulfilled_at TEXT
            )
        """)
        source_col = "source" if has_source else "'STAFF'"
        conn.execute(f"""
            INSERT INTO booked_orders_new (id, order_no, order_date, customer_id, customer_name_freeform,
                customer_phone, showroom_location_id, source, status, notes, created_by, fulfilled_by, fulfilled_at)
            SELECT id, order_no, order_date, customer_id, customer_name_freeform,
                customer_phone, showroom_location_id, {source_col}, status, notes, created_by, fulfilled_by, fulfilled_at
            FROM booked_orders
        """)
        conn.execute("DROP TABLE booked_orders")
        conn.execute("ALTER TABLE booked_orders_new RENAME TO booked_orders")
        conn.execute("PRAGMA foreign_keys = ON")
        conn.commit()
    elif not _column_exists(conn, "booked_orders", "source"):
        conn.execute("ALTER TABLE booked_orders ADD COLUMN source TEXT NOT NULL DEFAULT 'STAFF'")
        conn.commit()

    # 7. Delivery address on booked orders — simple additive column.
    if not _column_exists(conn, "booked_orders", "delivery_address"):
        conn.execute("ALTER TABLE booked_orders ADD COLUMN delivery_address TEXT")
        conn.commit()

    # 8. Grant the new commercial_deliveries module to Manager/Dispatcher by
    #    default, for databases that were already seeded before this module
    #    existed. Runs exactly once (tracked in schema_migrations) so it
    #    never fights a user who later removes this permission on purpose.
    #    Custom (non-built-in) roles are never touched.
    MIGRATION_KEY = "grant_commercial_deliveries_default"
    if not conn.execute("SELECT 1 FROM schema_migrations WHERE migration_key=?", (MIGRATION_KEY,)).fetchone():
        for role_name in ("MANAGER", "DISPATCHER"):
            if conn.execute("SELECT 1 FROM roles WHERE name=?", (role_name,)).fetchone():
                conn.execute("INSERT OR IGNORE INTO role_permissions (role_name, module_key) VALUES (?, 'commercial_deliveries')",
                             (role_name,))
        conn.execute("INSERT INTO schema_migrations (migration_key) VALUES (?)", (MIGRATION_KEY,))
        conn.commit()

    # 9. Columns for: empty-cylinder dispatch, AR-collection tagging on
    #    payments (End of Day report), and previous-arrears opening balances.
    if not _column_exists(conn, "transfer_items", "cylinder_state"):
        conn.execute("ALTER TABLE transfer_items ADD COLUMN cylinder_state TEXT NOT NULL DEFAULT 'FULL'")
    if not _column_exists(conn, "payments", "payment_source"):
        conn.execute("ALTER TABLE payments ADD COLUMN payment_source TEXT NOT NULL DEFAULT 'SALE'")
        # Receivable payments were always saved with an "AR-<invoice>"
        # reference unless the user typed their own — best-effort backfill.
        conn.execute("UPDATE payments SET payment_source='AR_COLLECTION' WHERE reference LIKE 'AR-%'")
    if not _column_exists(conn, "sales", "is_opening_balance"):
        conn.execute("ALTER TABLE sales ADD COLUMN is_opening_balance INTEGER NOT NULL DEFAULT 0")
    conn.commit()

    # 9b. Per-item discounts/promos on sale lines.
    if not _column_exists(conn, "sale_items", "discount_id"):
        conn.execute("ALTER TABLE sale_items ADD COLUMN discount_id INTEGER")
    if not _column_exists(conn, "sale_items", "discount_name"):
        conn.execute("ALTER TABLE sale_items ADD COLUMN discount_name TEXT")
    if not _column_exists(conn, "sale_items", "discount_amount"):
        conn.execute("ALTER TABLE sale_items ADD COLUMN discount_amount REAL NOT NULL DEFAULT 0")
    conn.commit()

    # 9c. Brand swaps: customer hands over an empty of another LPG brand and
    #     pays a swap fee. Record which brand came in and the fee per cylinder.
    if not _column_exists(conn, "sale_items", "swap_brand"):
        conn.execute("ALTER TABLE sale_items ADD COLUMN swap_brand TEXT")
    if not _column_exists(conn, "sale_items", "swap_fee"):
        conn.execute("ALTER TABLE sale_items ADD COLUMN swap_fee REAL NOT NULL DEFAULT 0")
    conn.commit()

    # 9e. Dispatch of swapped (other-brand) empties: which brand each line is.
    if not _column_exists(conn, "transfer_items", "swap_brand"):
        conn.execute("ALTER TABLE transfer_items ADD COLUMN swap_brand TEXT")
        conn.commit()

    # 9d. sale_items.sale_mode CHECK must allow 'SWAP'. SQLite can't alter a
    #     CHECK constraint, so recreate the table and copy the data across.
    row = conn.execute("SELECT sql FROM sqlite_master WHERE type='table' AND name='sale_items'").fetchone()
    if row and "CHECK(sale_mode IN ('REFILL','DEPOSIT'))" in row[0]:
        conn.execute("PRAGMA foreign_keys = OFF")
        conn.execute("""
            CREATE TABLE sale_items_new (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                sale_id INTEGER NOT NULL REFERENCES sales(id),
                product_id INTEGER NOT NULL REFERENCES products(id),
                product_name TEXT NOT NULL,
                qty INTEGER NOT NULL,
                price REAL NOT NULL,
                subtotal REAL NOT NULL,
                sale_mode TEXT NOT NULL DEFAULT 'REFILL' CHECK(sale_mode IN ('REFILL','DEPOSIT','SWAP')),
                discount_id INTEGER,
                discount_name TEXT,
                discount_amount REAL NOT NULL DEFAULT 0,
                swap_brand TEXT,
                swap_fee REAL NOT NULL DEFAULT 0
            )
        """)
        cols = "id, sale_id, product_id, product_name, qty, price, subtotal, sale_mode, discount_id, discount_name, discount_amount, swap_brand, swap_fee"
        conn.execute(f"INSERT INTO sale_items_new ({cols}) SELECT {cols} FROM sale_items")
        conn.execute("DROP TABLE sale_items")
        conn.execute("ALTER TABLE sale_items_new RENAME TO sale_items")
        conn.execute("PRAGMA foreign_keys = ON")
        conn.commit()

    # 10. transfers.to_location becomes nullable so empties can be dispatched
    #     to a plant (outside the system) — recreate table, copy data.
    if not _column_exists(conn, "transfers", "to_external"):
        conn.execute("PRAGMA foreign_keys = OFF")
        conn.execute("""
            CREATE TABLE transfers_new (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                transfer_no TEXT UNIQUE NOT NULL,
                ts TEXT DEFAULT (datetime('now')),
                from_location INTEGER NOT NULL REFERENCES locations(id),
                to_location INTEGER REFERENCES locations(id),
                to_external TEXT,
                status TEXT NOT NULL DEFAULT 'RELEASED' CHECK(status IN ('RELEASED','RECEIVED','CANCELLED')),
                user_id INTEGER REFERENCES users(id),
                received_by INTEGER REFERENCES users(id),
                received_ts TEXT
            )
        """)
        conn.execute("""
            INSERT INTO transfers_new (id, transfer_no, ts, from_location, to_location, status, user_id, received_by, received_ts)
            SELECT id, transfer_no, ts, from_location, to_location, status, user_id, received_by, received_ts FROM transfers
        """)
        conn.execute("DROP TABLE transfers")
        conn.execute("ALTER TABLE transfers_new RENAME TO transfers")
        conn.execute("PRAGMA foreign_keys = ON")
        conn.commit()

    # 11. New built-in ACCOUNTING role, and the End of Day report module for
    #     the roles that need it. Runs once; never touches custom roles.
    MIGRATION_KEY = "accounting_role_and_eod_report"
    if not conn.execute("SELECT 1 FROM schema_migrations WHERE migration_key=?", (MIGRATION_KEY,)).fetchone():
        conn.execute("INSERT OR IGNORE INTO roles (name, is_builtin) VALUES ('ACCOUNTING', 1)")
        for m in DEFAULT_ROLE_PERMISSIONS["ACCOUNTING"]:
            conn.execute("INSERT OR IGNORE INTO role_permissions (role_name, module_key) VALUES ('ACCOUNTING', ?)", (m,))
        for role_name in ("MANAGER", "ATTENDANT"):
            if conn.execute("SELECT 1 FROM roles WHERE name=?", (role_name,)).fetchone():
                conn.execute("INSERT OR IGNORE INTO role_permissions (role_name, module_key) VALUES (?, 'eod_report')",
                             (role_name,))
        conn.execute("INSERT INTO schema_migrations (migration_key) VALUES (?)", (MIGRATION_KEY,))
        conn.commit()

    # 12. Delivery receipts for credit / terms sales: each gets its own DR
    #     number. Backfill existing credit sales, numbered per day in order.
    if not _column_exists(conn, "sales", "dr_no"):
        conn.execute("ALTER TABLE sales ADD COLUMN dr_no TEXT")
        conn.commit()
    MIGRATION_KEY = "delivery_receipt_numbers"
    if not conn.execute("SELECT 1 FROM schema_migrations WHERE migration_key=?", (MIGRATION_KEY,)).fetchone():
        seq = {}
        for r in conn.execute("""SELECT id, ts FROM sales WHERE sale_type='CREDIT' AND is_opening_balance=0
                                  AND dr_no IS NULL ORDER BY ts, id""").fetchall():
            day = (r[1] or "")[:10].replace("-", "")
            seq[day] = seq.get(day, 0) + 1
            conn.execute("UPDATE sales SET dr_no=? WHERE id=?", (f"DR-{day}-{seq[day]:04d}", r[0]))
        conn.execute("INSERT INTO schema_migrations (migration_key) VALUES (?)", (MIGRATION_KEY,))
        conn.commit()

    # 13. Customer Growth dashboard module: grant it to the built-in Manager
    #     and Accounting roles on databases seeded before it existed. Runs once.
    MIGRATION_KEY = "grant_customer_growth_default"
    if not conn.execute("SELECT 1 FROM schema_migrations WHERE migration_key=?", (MIGRATION_KEY,)).fetchone():
        for role_name in ("MANAGER", "ACCOUNTING"):
            if conn.execute("SELECT 1 FROM roles WHERE name=?", (role_name,)).fetchone():
                conn.execute("INSERT OR IGNORE INTO role_permissions (role_name, module_key) VALUES (?, 'customer_growth')",
                             (role_name,))
        conn.execute("INSERT INTO schema_migrations (migration_key) VALUES (?)", (MIGRATION_KEY,))
        conn.commit()

    # 14. Walk-in customer name typed at checkout, and the 1% creditable
    #     withholding tax the customer deducts: (gross / 1.12) x 1%.
    if not _column_exists(conn, "sales", "walkin_name"):
        conn.execute("ALTER TABLE sales ADD COLUMN walkin_name TEXT")
        conn.commit()
    if not _column_exists(conn, "sales", "withholding_tax"):
        conn.execute("ALTER TABLE sales ADD COLUMN withholding_tax REAL NOT NULL DEFAULT 0")
        conn.commit()

    # 15. New built-in roles OPERATION_HEAD and SUPERVISOR; Import Stock and
    #     Sales Targets modules; Order Taker gets Dispatch + Import Stock.
    #     Runs once; custom roles are never touched.
    MIGRATION_KEY = "operation_head_supervisor_targets"
    if not conn.execute("SELECT 1 FROM schema_migrations WHERE migration_key=?", (MIGRATION_KEY,)).fetchone():
        for role_name in ("OPERATION_HEAD", "SUPERVISOR"):
            conn.execute("INSERT OR IGNORE INTO roles (name, is_builtin) VALUES (?, 1)", (role_name,))
            for m in DEFAULT_ROLE_PERMISSIONS[role_name]:
                conn.execute("INSERT OR IGNORE INTO role_permissions (role_name, module_key) VALUES (?,?)", (role_name, m))
        grants = {"DISPATCHER": ["stock_import"], "ORDER_TAKER": ["transfers", "stock_import"],
                  "MANAGER": ["sales_targets"]}
        for role_name, mods in grants.items():
            if conn.execute("SELECT 1 FROM roles WHERE name=?", (role_name,)).fetchone():
                for m in mods:
                    conn.execute("INSERT OR IGNORE INTO role_permissions (role_name, module_key) VALUES (?,?)", (role_name, m))
        conn.execute("INSERT INTO schema_migrations (migration_key) VALUES (?)", (MIGRATION_KEY,))
        conn.commit()

    # 16. DR (manual) billing for 50kg commercial: new columns, and the
    #     billing_type CHECK must allow 'DR' (recreate the table if needed).
    for col, typ in (("dr_ref", "TEXT"), ("delivered_qty", "INTEGER"), ("kg_per_cylinder", "REAL"),
                     ("total_residual_kg", "REAL")):
        if not _column_exists(conn, "commercial_deliveries", col):
            conn.execute(f"ALTER TABLE commercial_deliveries ADD COLUMN {col} {typ}")
    conn.commit()
    row = conn.execute("SELECT sql FROM sqlite_master WHERE type='table' AND name='commercial_deliveries'").fetchone()
    if row and "CHECK" in row[0] and "'DR'" not in row[0]:
        conn.execute("PRAGMA foreign_keys = OFF")
        conn.execute("""
            CREATE TABLE commercial_deliveries_new (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                delivery_no TEXT UNIQUE NOT NULL,
                delivery_date TEXT DEFAULT (datetime('now')),
                customer_id INTEGER NOT NULL REFERENCES customers(id),
                location_id INTEGER NOT NULL REFERENCES locations(id),
                product_id INTEGER NOT NULL REFERENCES products(id),
                billing_type TEXT NOT NULL DEFAULT 'WIWO' CHECK(billing_type IN ('WIWO','READING','DR')),
                meter_label TEXT,
                previous_reading REAL,
                current_reading REAL,
                status TEXT NOT NULL DEFAULT 'DELIVERED' CHECK(status IN ('DELIVERED','PICKED_UP','BILLED','CANCELLED')),
                pickup_date TEXT,
                price_per_kg REAL,
                billed_amount REAL,
                sale_id INTEGER REFERENCES sales(id),
                notes TEXT,
                created_by INTEGER REFERENCES users(id),
                collected_by INTEGER REFERENCES users(id),
                billed_by INTEGER REFERENCES users(id),
                dr_ref TEXT,
                delivered_qty INTEGER,
                kg_per_cylinder REAL,
                total_residual_kg REAL
            )
        """)
        cols = ("id, delivery_no, delivery_date, customer_id, location_id, product_id, billing_type, meter_label, "
                "previous_reading, current_reading, status, pickup_date, price_per_kg, billed_amount, sale_id, notes, "
                "created_by, collected_by, billed_by, dr_ref, delivered_qty, kg_per_cylinder, total_residual_kg")
        conn.execute(f"INSERT INTO commercial_deliveries_new ({cols}) SELECT {cols} FROM commercial_deliveries")
        conn.execute("DROP TABLE commercial_deliveries")
        conn.execute("ALTER TABLE commercial_deliveries_new RENAME TO commercial_deliveries")
        conn.execute("PRAGMA foreign_keys = ON")
        conn.commit()

    # 18. Commercial accounts: 50kg lines on a POS credit sale are delivered
    #     only (billed later in 50kg Commercial Billing). Flag + the SRP at
    #     the time, for reference.
    if not _column_exists(conn, "sale_items", "bill_later"):
        conn.execute("ALTER TABLE sale_items ADD COLUMN bill_later INTEGER NOT NULL DEFAULT 0")
    if not _column_exists(conn, "sale_items", "srp_price"):
        conn.execute("ALTER TABLE sale_items ADD COLUMN srp_price REAL")
    conn.commit()

    # Hauling plan vs actual: qty is the planned qty; actual_qty is what was
    # really hauled (NULL until recorded).
    if not _column_exists(conn, "hauling_schedule_items", "actual_qty"):
        conn.execute("ALTER TABLE hauling_schedule_items ADD COLUMN actual_qty INTEGER")
        conn.commit()

    # 9f. Valve swaps (11kg A/S <-> POL). swap_type: NULL = plain other-brand
    #     swap; VALVE_OTHER = other-brand empty of the other valve; VALVE_SOLANE
    #     = our own Solane empty of the other valve (goes to our empty stock).
    #     swap_empty_product_id is the product (size + valve) the empty is.
    # 9g. Package promos: sale lines that came from a package keep which one.
    for col, decl in (("swap_type", "TEXT"), ("swap_empty_product_id", "INTEGER"), ("swap_valve", "TEXT"),
                      ("package_id", "INTEGER"), ("package_name", "TEXT")):
        if not _column_exists(conn, "sale_items", col):
            conn.execute(f"ALTER TABLE sale_items ADD COLUMN {col} {decl}")
    conn.commit()

    # 30. Delivery Driver built-in role (records 50kg Commercial deliveries
    #     and pull-outs with the customer's signature). Runs once.
    MIGRATION_KEY = "delivery_driver_role"
    if not conn.execute("SELECT 1 FROM schema_migrations WHERE migration_key=?", (MIGRATION_KEY,)).fetchone():
        conn.execute("INSERT OR IGNORE INTO roles (name, is_builtin) VALUES ('DELIVERY_DRIVER', 1)")
        conn.execute("INSERT OR IGNORE INTO role_permissions (role_name, module_key) VALUES ('DELIVERY_DRIVER', 'driver_deliveries')")
        conn.execute("INSERT INTO schema_migrations (migration_key) VALUES (?)", (MIGRATION_KEY,))
        conn.commit()

    # 31. Dispatcher and Supervisor assign 50kg Commercial deliveries to
    #     drivers (Assign Deliveries module). Runs once.
    MIGRATION_KEY = "delivery_assign_module"
    if not conn.execute("SELECT 1 FROM schema_migrations WHERE migration_key=?", (MIGRATION_KEY,)).fetchone():
        for role_name in ("DISPATCHER", "SUPERVISOR"):
            if conn.execute("SELECT 1 FROM roles WHERE name=?", (role_name,)).fetchone():
                conn.execute("INSERT OR IGNORE INTO role_permissions (role_name, module_key) VALUES (?, 'delivery_assign')",
                             (role_name,))
        conn.execute("INSERT INTO schema_migrations (migration_key) VALUES (?)", (MIGRATION_KEY,))
        conn.commit()

    # 17. Supervisor can view and void sales: give the built-in SUPERVISOR
    #     role the Sales module. Runs once.
    MIGRATION_KEY = "supervisor_sales_void"
    if not conn.execute("SELECT 1 FROM schema_migrations WHERE migration_key=?", (MIGRATION_KEY,)).fetchone():
        if conn.execute("SELECT 1 FROM roles WHERE name='SUPERVISOR'").fetchone():
            conn.execute("INSERT OR IGNORE INTO role_permissions (role_name, module_key) VALUES ('SUPERVISOR', 'sales')")
        conn.execute("INSERT INTO schema_migrations (migration_key) VALUES (?)", (MIGRATION_KEY,))
        conn.commit()

    # 19. Commercial billing is not a sale. The credit "sale" behind each
    #     billing only carries the receivable (invoice, payments, SOA) and is
    #     flagged is_billing=1 so it stays out of the Sales list and sales
    #     reports. Also: the POS sale a billing was generated from, a per-
    #     customer rate per kg for Commercial accounts, and Accounting gets
    #     the 50kg Commercial Billing module.
    if not _column_exists(conn, "sales", "is_billing"):
        conn.execute("ALTER TABLE sales ADD COLUMN is_billing INTEGER NOT NULL DEFAULT 0")
    if not _column_exists(conn, "commercial_deliveries", "source_sale_id"):
        conn.execute("ALTER TABLE commercial_deliveries ADD COLUMN source_sale_id INTEGER REFERENCES sales(id)")
    if not _column_exists(conn, "customers", "commercial_rate"):
        conn.execute("ALTER TABLE customers ADD COLUMN commercial_rate REAL")
    conn.commit()
    MIGRATION_KEY = "commercial_billing_not_sales"
    if not conn.execute("SELECT 1 FROM schema_migrations WHERE migration_key=?", (MIGRATION_KEY,)).fetchone():
        conn.execute("UPDATE sales SET is_billing=1 WHERE id IN "
                     "(SELECT sale_id FROM commercial_deliveries WHERE sale_id IS NOT NULL)")
        if conn.execute("SELECT 1 FROM roles WHERE name='ACCOUNTING'").fetchone():
            conn.execute("INSERT OR IGNORE INTO role_permissions (role_name, module_key) "
                         "VALUES ('ACCOUNTING', 'commercial_deliveries')")
        conn.execute("INSERT INTO schema_migrations (migration_key) VALUES (?)", (MIGRATION_KEY,))
        conn.commit()

    # 20. Completed sales can be adjusted (items, prices, customer) by the
    #     Operation Head / Admin. Remember who last changed one, and when.
    if not _column_exists(conn, "sales", "edited_at"):
        conn.execute("ALTER TABLE sales ADD COLUMN edited_at TEXT")
    if not _column_exists(conn, "sales", "edited_by"):
        conn.execute("ALTER TABLE sales ADD COLUMN edited_by INTEGER REFERENCES users(id)")
    conn.commit()

    # 21. Rate movement: every change to a Commercial account's rate per kg
    #     (customer_id set) or to a product's default price per kg
    #     (product_id set, customer_id NULL) is kept, so the customer portal
    #     can show the latest rate and how it moved over time.
    conn.execute("""
        CREATE TABLE IF NOT EXISTS rate_history (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            customer_id INTEGER REFERENCES customers(id),
            product_id INTEGER REFERENCES products(id),
            old_rate REAL,
            new_rate REAL,
            changed_at TEXT DEFAULT (datetime('now')),
            changed_by INTEGER REFERENCES users(id),
            username TEXT
        )
    """)
    conn.execute("CREATE INDEX IF NOT EXISTS idx_rate_history_customer ON rate_history(customer_id, changed_at)")
    conn.execute("CREATE INDEX IF NOT EXISTS idx_rate_history_product ON rate_history(product_id, changed_at)")
    conn.commit()
    MIGRATION_KEY = "rate_history_backfill"
    if not conn.execute("SELECT 1 FROM schema_migrations WHERE migration_key=?", (MIGRATION_KEY,)).fetchone():
        import re
        pat = re.compile(r"commercial rate (\S+) -> (\S+) per kg")
        num = lambda s: None if s in ("-", "None", "") else float(s)
        # Account rate changes made before this update are in the Audit Log.
        for a in conn.execute("""SELECT ts, user_id, username, record_id, details FROM audit_logs
                                 WHERE module='CUSTOMERS' AND details LIKE '%commercial rate % -> % per kg%'
                                 ORDER BY id""").fetchall():
            m = pat.search(a["details"] or "")
            if not m or not (a["record_id"] or "").isdigit():
                continue
            try:
                old, new = num(m.group(1)), num(m.group(2))
            except ValueError:
                continue
            if old == new:
                continue
            conn.execute("INSERT INTO rate_history (customer_id, old_rate, new_rate, changed_at, changed_by, username) "
                         "VALUES (?,?,?,?,?,?)", (int(a["record_id"]), old, new, a["ts"], a["user_id"], a["username"]))
        # A rate set with no logged change: start its history at the account's creation.
        for c in conn.execute("""SELECT id, commercial_rate, created_at FROM customers
                                 WHERE commercial_rate > 0 AND id NOT IN
                                   (SELECT customer_id FROM rate_history WHERE customer_id IS NOT NULL)""").fetchall():
            conn.execute("INSERT INTO rate_history (customer_id, old_rate, new_rate, changed_at, username) VALUES (?,?,?,?,?)",
                         (c["id"], None, c["commercial_rate"], c["created_at"], "system"))
        # Product default price per kg: earlier changes weren't logged, so each
        # product's history starts at its first billing (or now).
        conn.execute("""INSERT INTO rate_history (product_id, old_rate, new_rate, changed_at, username)
                        SELECT p.id, NULL, p.price_per_kg,
                               COALESCE((SELECT MIN(cd.delivery_date) FROM commercial_deliveries cd
                                         WHERE cd.product_id = p.id), datetime('now')), 'system'
                        FROM products p WHERE p.price_per_kg > 0""")
        conn.execute("INSERT INTO schema_migrations (migration_key) VALUES (?)", (MIGRATION_KEY,))
        conn.commit()

    # 32. When the 1% withholding tax was deducted, so the SOA can show it as
    #     a credit on that date (the POS sale itself, or the AR collection it
    #     came with). Earlier AR deductions are dated from the Audit Log.
    if not _column_exists(conn, "sales", "withholding_tax_ts"):
        conn.execute("ALTER TABLE sales ADD COLUMN withholding_tax_ts TEXT")
        conn.execute("""UPDATE sales SET withholding_tax_ts = (
                            SELECT MIN(a.ts) FROM audit_logs a JOIN receivables r ON CAST(r.id AS TEXT) = a.record_id
                            WHERE a.module='RECEIVABLES' AND a.action='PAYMENT'
                              AND a.details LIKE '%less 1% WHT%' AND r.sale_id = sales.id)
                        WHERE withholding_tax > 0""")
        conn.execute("UPDATE sales SET withholding_tax_ts = ts WHERE withholding_tax > 0 AND withholding_tax_ts IS NULL")
        conn.commit()

    # 33. Meter READING billing is in kg: usage (current - previous reading)
    #     x the kg factor = kg, billed at the account's rate per kg. The factor
    #     is kept on each record; bills made before this (NULL) were billed per
    #     meter unit and stay as they are.
    if not _column_exists(conn, "commercial_deliveries", "reading_kg_factor"):
        conn.execute("ALTER TABLE commercial_deliveries ADD COLUMN reading_kg_factor REAL")
        conn.execute("UPDATE commercial_deliveries SET reading_kg_factor = 5.3584 "
                     "WHERE billing_type='READING' AND status != 'BILLED'")
        conn.commit()

    # 34. Supervisor books and assigns Booked Orders like the Order Taker:
    #     give the built-in SUPERVISOR role the module. Runs once.
    MIGRATION_KEY = "supervisor_booked_orders"
    if not conn.execute("SELECT 1 FROM schema_migrations WHERE migration_key=?", (MIGRATION_KEY,)).fetchone():
        if conn.execute("SELECT 1 FROM roles WHERE name='SUPERVISOR'").fetchone():
            conn.execute("INSERT OR IGNORE INTO role_permissions (role_name, module_key) VALUES ('SUPERVISOR', 'booked_orders')")
        conn.execute("INSERT INTO schema_migrations (migration_key) VALUES (?)", (MIGRATION_KEY,))
        conn.commit()

    # 35. Supervisor dispatches between any locations (Soliven <-> Madamba):
    #     give the built-in SUPERVISOR role the Dispatch module. Runs once.
    MIGRATION_KEY = "supervisor_transfers"
    if not conn.execute("SELECT 1 FROM schema_migrations WHERE migration_key=?", (MIGRATION_KEY,)).fetchone():
        if conn.execute("SELECT 1 FROM roles WHERE name='SUPERVISOR'").fetchone():
            conn.execute("INSERT OR IGNORE INTO role_permissions (role_name, module_key) VALUES ('SUPERVISOR', 'transfers')")
        conn.execute("INSERT INTO schema_migrations (migration_key) VALUES (?)", (MIGRATION_KEY,))
        conn.commit()

    # 36. A driver's signed record can be corrected by Accounting / Admin
    #     before billing (wrong serial, tare, gross or a missed pull-out).
    #     Who corrected it last, when and why; the before/after is in the Audit Log.
    for col, typ in (("edited_by", "INTEGER REFERENCES users(id)"), ("edited_at", "TEXT"), ("edit_reason", "TEXT")):
        if not _column_exists(conn, "delivery_records", col):
            conn.execute(f"ALTER TABLE delivery_records ADD COLUMN {col} {typ}")
    conn.commit()

    # 37. Client map: the customer's pinned location (latest pin; every pin
    #     is kept in customer_location_pins).
    for col, typ in (("latitude", "REAL"), ("longitude", "REAL"), ("location_accuracy", "REAL"),
                     ("location_pinned_at", "TEXT"), ("location_pinned_by", "INTEGER REFERENCES users(id)")):
        if not _column_exists(conn, "customers", col):
            conn.execute(f"ALTER TABLE customers ADD COLUMN {col} {typ}")
    conn.commit()

    # 38. The delivery team pins client locations (Pin Client Location
    #     module): Delivery Driver and Dispatcher by default. The Client Map
    #     is Admin / Operation Head (always) and any role given it in Manage
    #     Roles. Runs once.
    MIGRATION_KEY = "client_pin_module"
    if not conn.execute("SELECT 1 FROM schema_migrations WHERE migration_key=?", (MIGRATION_KEY,)).fetchone():
        for role_name in ("DELIVERY_DRIVER", "DISPATCHER"):
            if conn.execute("SELECT 1 FROM roles WHERE name=?", (role_name,)).fetchone():
                conn.execute("INSERT OR IGNORE INTO role_permissions (role_name, module_key) VALUES (?, 'client_pin')",
                             (role_name,))
        conn.execute("INSERT INTO schema_migrations (migration_key) VALUES (?)", (MIGRATION_KEY,))
        conn.commit()

    # 39. Clients per Area report: the area (barangay / city / province) of
    #     the client's pin, looked up from the pin's coordinates. area_lat /
    #     area_lng are the coordinates the area was found for, so a moved pin
    #     is looked up again.
    for col, typ in (("area_barangay", "TEXT"), ("area_city", "TEXT"), ("area_province", "TEXT"),
                     ("area_lat", "REAL"), ("area_lng", "REAL")):
        if not _column_exists(conn, "customers", col):
            conn.execute(f"ALTER TABLE customers ADD COLUMN {col} {typ}")
    conn.commit()

    # 40. Remittance & Deposits (sales remittance, cheque register, bank
    #     deposits, other cash transactions, reconciliation). Given by default
    #     to Accounting and Manager; Admin / Operation Head always have it.
    MIGRATION_KEY = "remittances_module"
    if not conn.execute("SELECT 1 FROM schema_migrations WHERE migration_key=?", (MIGRATION_KEY,)).fetchone():
        for role_name in ("ACCOUNTING", "MANAGER"):
            if conn.execute("SELECT 1 FROM roles WHERE name=?", (role_name,)).fetchone():
                conn.execute("INSERT OR IGNORE INTO role_permissions (role_name, module_key) VALUES (?, 'remittances')",
                             (role_name,))
        conn.execute("INSERT INTO schema_migrations (migration_key) VALUES (?)", (MIGRATION_KEY,))
        conn.commit()
    conn.execute("CREATE INDEX IF NOT EXISTS idx_cheques_status ON cheques(status)")
    conn.execute("CREATE INDEX IF NOT EXISTS idx_remit_lookup ON remittances(collection_date, remitted_by)")
    conn.execute("CREATE INDEX IF NOT EXISTS idx_payments_ts ON payments(ts)")
    conn.commit()

    # 41. Delivery Schedule: a booked order gets a delivery date (and an
    #     optional time), and in Dispatch it is loaded on a truck with a
    #     driver. vehicles.capacity = how many cylinders the truck can carry
    #     (optional; shows how full each truck is for the day).
    for col, typ in (("delivery_date", "TEXT"), ("delivery_time", "TEXT"),
                     ("vehicle_id", "INTEGER REFERENCES vehicles(id)"),
                     ("driver_id", "INTEGER REFERENCES users(id)"), ("driver_name", "TEXT"),
                     ("dispatched_by", "INTEGER REFERENCES users(id)"), ("dispatched_at", "TEXT")):
        if not _column_exists(conn, "booked_orders", col):
            conn.execute(f"ALTER TABLE booked_orders ADD COLUMN {col} {typ}")
    if not _column_exists(conn, "vehicles", "capacity"):
        conn.execute("ALTER TABLE vehicles ADD COLUMN capacity INTEGER")
    conn.execute("CREATE INDEX IF NOT EXISTS idx_booked_delivery_date ON booked_orders(delivery_date)")
    conn.commit()

    # 42. Delivery Schedule module (calendar of booked-order deliveries):
    #     given by default to the roles that book, route, dispatch or fulfil
    #     orders. Admin / Operation Head always have it. Runs once.
    MIGRATION_KEY = "delivery_schedule_module"
    if not conn.execute("SELECT 1 FROM schema_migrations WHERE migration_key=?", (MIGRATION_KEY,)).fetchone():
        for role_name in ("MANAGER", "ORDER_TAKER", "DISPATCHER", "SUPERVISOR", "ATTENDANT"):
            if conn.execute("SELECT 1 FROM roles WHERE name=?", (role_name,)).fetchone():
                conn.execute("INSERT OR IGNORE INTO role_permissions (role_name, module_key) VALUES (?, 'delivery_schedule')",
                             (role_name,))
        conn.execute("INSERT INTO schema_migrations (migration_key) VALUES (?)", (MIGRATION_KEY,))
        conn.commit()

    # 43. Expense Fund (funds released by Accounting to employees, expenses
    #     with receipts, replenishment requests). The management page is
    #     given by default to Accounting and Manager; every user sees their
    #     own fund under "My Expense Fund". Runs once.
    MIGRATION_KEY = "expense_funds_module"
    if not conn.execute("SELECT 1 FROM schema_migrations WHERE migration_key=?", (MIGRATION_KEY,)).fetchone():
        for role_name in ("ACCOUNTING", "MANAGER"):
            if conn.execute("SELECT 1 FROM roles WHERE name=?", (role_name,)).fetchone():
                conn.execute("INSERT OR IGNORE INTO role_permissions (role_name, module_key) VALUES (?, 'expense_funds')",
                             (role_name,))
        conn.execute("INSERT INTO schema_migrations (migration_key) VALUES (?)", (MIGRATION_KEY,))
        conn.commit()
    conn.execute("CREATE INDEX IF NOT EXISTS idx_ef_txn_user ON expense_fund_txns(user_id, txn_date)")
    conn.execute("CREATE INDEX IF NOT EXISTS idx_expenses_user ON expenses(user_id, expense_date)")
    conn.execute("CREATE INDEX IF NOT EXISTS idx_expense_att ON expense_attachments(expense_id)")
    conn.commit()

    # 44. Expense Fund: a fund holder (e.g. a Supervisor) releases part of
    #     their own fund to another employee. source_user_id = whose fund it
    #     came from (NULL = from Accounting / the company). On a RETURN it is
    #     who got the cash back. Module given by default to Supervisor.
    if not _column_exists(conn, "expense_fund_txns", "source_user_id"):
        conn.execute("ALTER TABLE expense_fund_txns ADD COLUMN source_user_id INTEGER REFERENCES users(id)")
    for col in ("given_out", "given_back"):
        if not _column_exists(conn, "expense_replenishments", col):
            conn.execute(f"ALTER TABLE expense_replenishments ADD COLUMN {col} REAL NOT NULL DEFAULT 0")
    conn.execute("CREATE INDEX IF NOT EXISTS idx_ef_txn_source ON expense_fund_txns(source_user_id)")
    MIGRATION_KEY = "expense_sub_release_module"
    if not conn.execute("SELECT 1 FROM schema_migrations WHERE migration_key=?", (MIGRATION_KEY,)).fetchone():
        if conn.execute("SELECT 1 FROM roles WHERE name='SUPERVISOR'").fetchone():
            conn.execute("INSERT OR IGNORE INTO role_permissions (role_name, module_key) VALUES ('SUPERVISOR', 'expense_sub_release')")
        conn.execute("INSERT INTO schema_migrations (migration_key) VALUES (?)", (MIGRATION_KEY,))
    conn.commit()

    # 45. Monthly cashback: the cashback used on a sale (also included in
    #     sales.discount, so totals and reports stay as they are), and the
    #     Cashback page given by default to Accounting and Manager. Runs once.
    if not _column_exists(conn, "sales", "cashback"):
        conn.execute("ALTER TABLE sales ADD COLUMN cashback REAL NOT NULL DEFAULT 0")
    conn.execute("CREATE INDEX IF NOT EXISTS idx_cashback_cust ON cashback_ledger(customer_id, entry_date)")
    conn.execute("CREATE INDEX IF NOT EXISTS idx_cashback_period ON cashback_ledger(period, type)")
    conn.execute("CREATE INDEX IF NOT EXISTS idx_cashback_sale ON cashback_ledger(sale_id)")
    # 46. Cashback beginning balance: entered once per customer (Accounting /
    #     System Admin), kept as a MANUAL entry marked opening=1.
    if not _column_exists(conn, "cashback_ledger", "opening"):
        conn.execute("ALTER TABLE cashback_ledger ADD COLUMN opening INTEGER NOT NULL DEFAULT 0")
    conn.execute("CREATE UNIQUE INDEX IF NOT EXISTS idx_cashback_opening ON cashback_ledger(customer_id) WHERE opening=1")
    MIGRATION_KEY = "cashback_module"
    if not conn.execute("SELECT 1 FROM schema_migrations WHERE migration_key=?", (MIGRATION_KEY,)).fetchone():
        for role_name in ("ACCOUNTING", "MANAGER"):
            if conn.execute("SELECT 1 FROM roles WHERE name=?", (role_name,)).fetchone():
                conn.execute("INSERT OR IGNORE INTO role_permissions (role_name, module_key) VALUES (?, 'cashback')",
                             (role_name,))
        conn.execute("INSERT INTO schema_migrations (migration_key) VALUES (?)", (MIGRATION_KEY,))
    conn.commit()

    # 47. Analysis page (payment efficiency, sales, products, expenses),
    #     given by default to Accounting and Manager. Runs once.
    conn.execute("CREATE INDEX IF NOT EXISTS idx_expenses_date ON expenses(expense_date)")
    conn.execute("CREATE INDEX IF NOT EXISTS idx_receivables_invoice_date ON receivables(invoice_date)")
    MIGRATION_KEY = "analytics_module"
    if not conn.execute("SELECT 1 FROM schema_migrations WHERE migration_key=?", (MIGRATION_KEY,)).fetchone():
        for role_name in ("ACCOUNTING", "MANAGER"):
            if conn.execute("SELECT 1 FROM roles WHERE name=?", (role_name,)).fetchone():
                conn.execute("INSERT OR IGNORE INTO role_permissions (role_name, module_key) VALUES (?, 'analytics')",
                             (role_name,))
        conn.execute("INSERT INTO schema_migrations (migration_key) VALUES (?)", (MIGRATION_KEY,))
    conn.commit()

    # 48. LPG Price Movement page (plant cost, selling price, 50kg best
    #     price), given by default to Accounting and Manager. Runs once.
    MIGRATION_KEY = "lpg_prices_module"
    if not conn.execute("SELECT 1 FROM schema_migrations WHERE migration_key=?", (MIGRATION_KEY,)).fetchone():
        for role_name in ("ACCOUNTING", "MANAGER"):
            if conn.execute("SELECT 1 FROM roles WHERE name=?", (role_name,)).fetchone():
                conn.execute("INSERT OR IGNORE INTO role_permissions (role_name, module_key) VALUES (?, 'lpg_prices')",
                             (role_name,))
        conn.execute("INSERT INTO schema_migrations (migration_key) VALUES (?)", (MIGRATION_KEY,))
    # 49. LPG price adjustments (+/- on the price before) that also change the
    #     POS price. Entries from before this are base prices.
    for col, decl in (("mode", "TEXT NOT NULL DEFAULT 'BASE'"), ("adjustment", "REAL"), ("pos_status", "TEXT")):
        if not _column_exists(conn, "lpg_prices", col):
            conn.execute(f"ALTER TABLE lpg_prices ADD COLUMN {col} {decl}")
    conn.execute("DROP INDEX IF EXISTS idx_lpg_prices_active")
    conn.execute("""CREATE UNIQUE INDEX IF NOT EXISTS idx_lpg_prices_base ON lpg_prices(size, kind, effective_date)
                    WHERE status='ACTIVE' AND mode='BASE'""")
    conn.execute("CREATE INDEX IF NOT EXISTS idx_lpg_prices_pending ON lpg_prices(effective_date) WHERE pos_status='PENDING'")
    conn.commit()

    # 50. Staff Schedule and Employee KPI pages removed; Projected Clients
    #     page added, given by default to Manager. Runs once.
    MIGRATION_KEY = "prospects_module"
    if not conn.execute("SELECT 1 FROM schema_migrations WHERE migration_key=?", (MIGRATION_KEY,)).fetchone():
        conn.execute("DELETE FROM role_permissions WHERE module_key IN ('staff_schedule', 'kpi')")
        if conn.execute("SELECT 1 FROM roles WHERE name='MANAGER'").fetchone():
            conn.execute("INSERT OR IGNORE INTO role_permissions (role_name, module_key) VALUES ('MANAGER', 'prospects')")
        conn.execute("INSERT INTO schema_migrations (migration_key) VALUES (?)", (MIGRATION_KEY,))
    conn.commit()

    conn.close()


def get_db():
    conn = sqlite3.connect(DB_PATH)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA foreign_keys = ON")
    _track_for_request(conn)
    return conn


def _track_for_request(conn):
    """Remember connections opened while handling a web request so the app can
    close them when the request ends. A route that hits an unexpected error
    before its own conn.close() would otherwise leave its transaction open and
    hold SQLite's write lock ("database is locked" on the next save)."""
    try:
        from flask import g, has_app_context
    except ImportError:
        return
    if has_app_context():
        g.setdefault("_db_conns", []).append(conn)


def close_request_connections():
    from flask import g
    for conn in g.pop("_db_conns", []):
        try:
            conn.rollback()  # no-op if the route already committed / closed
            conn.close()
        except Exception:
            pass


def init_db():
    conn = get_db()
    conn.executescript(SCHEMA)
    conn.commit()
    conn.close()
    migrate_schema()
