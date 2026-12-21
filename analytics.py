"""Analysis module: Accounts Payment Efficiency, Sales Performance, Product
Performance and Expenses. Each build_* function returns one "analysis" dict
that the page, the Excel / PDF report and the PowerPoint deck all draw from:

    {key, title, subtitle, period, kpis, charts, tables, insights}

  kpis:     [{label, value, fmt, sub, tone}]      fmt: money | number | pct | days | text
  charts:   [{title, type, fmt, categories, series: [{name, values}]}]
            type: column (one or more series over time / categories),
                  line (trend), hbar (ranked categories)
  tables:   [{title, headers, rows, fmts}]        rows hold raw values; a
            first cell "TOTAL" marks the total row. fmts: one per column.
  insights: [str]                                 plain-language findings

Sale and payment times are stored in UTC; every date filter here uses local
(Philippine) time, like the Statement of Account does."""
from datetime import date, datetime, timedelta, timezone

LIVE_EXPENSE = ("PENDING", "SUBMITTED", "APPROVED")
WEEKDAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"]


# ---------------------------------------------------------------- period helpers

class Period:
    def __init__(self, date_from, date_to, tz_hours=8.0, location_id=None, location_name=None):
        self.start = date_from
        self.end = date_to
        self.tz = f"{'+' if tz_hours >= 0 else '-'}{abs(tz_hours):g} hours"
        self.location_id = location_id
        self.location_name = location_name or "All locations"
        self.days = (date_to - date_from).days + 1
        self.prev_end = date_from - timedelta(days=1)
        self.prev_start = self.prev_end - timedelta(days=self.days - 1)
        self.monthly = self.days > 62
        self.today = (datetime.now(timezone.utc).replace(tzinfo=None) + timedelta(hours=tz_hours)).date()

    def local(self, col):
        """SQL: the local calendar date of a UTC timestamp column."""
        return f"date(datetime({col}, '{self.tz}'))"

    def bucket_sql(self, date_sql):
        return f"strftime('%Y-%m', {date_sql})" if self.monthly else date_sql

    def buckets(self):
        out = []
        if self.monthly:
            y, m = self.start.year, self.start.month
            while (y, m) <= (self.end.year, self.end.month):
                out.append(f"{y:04d}-{m:02d}")
                y, m = (y + 1, 1) if m == 12 else (y, m + 1)
        else:
            d = self.start
            while d <= self.end:
                out.append(d.isoformat())
                d += timedelta(days=1)
        return out

    def bucket_label(self, b):
        if self.monthly:
            return datetime.strptime(b, "%Y-%m").strftime("%b %Y")
        return datetime.strptime(b, "%Y-%m-%d").strftime("%b %d")

    @property
    def label(self):
        return f"{_long(self.start)} to {_long(self.end)}"

    @property
    def prev_label(self):
        return f"{_long(self.prev_start)} to {_long(self.prev_end)}"

    def subtitle(self):
        return f"{self.label} · {self.location_name}"


def _long(d):
    return d.strftime("%b %d, %Y").replace(" 0", " ")


def _r(x, n=2):
    return round(float(x or 0), n)


def _pct(part, whole):
    return round(100.0 * part / whole, 1) if whole else None


def _growth(cur, prev):
    if not prev:
        return None
    return round(100.0 * (cur - prev) / abs(prev), 1)


def _growth_text(g):
    if g is None:
        return "no data for the previous period"
    return f"{'up' if g >= 0 else 'down'} {abs(g):.1f}% vs previous period"


def _peso(v):
    return f"PHP {v:,.2f}"


def _kpi(label, value, fmt, sub="", tone=""):
    return {"label": label, "value": value, "fmt": fmt, "sub": sub, "tone": tone}


def _trend(period, rows, key="b", fields=("v",)):
    """Fill every bucket of the period (missing = 0)."""
    got = {r[key]: r for r in rows}
    out = []
    for b in period.buckets():
        r = got.get(b)
        out.append([_r(r[f]) if r else 0.0 for f in fields])
    return out


def _loc_clause(period, col):
    if period.location_id:
        return f" AND {col} = ?", [period.location_id]
    return "", []


# ---------------------------------------------------------------- 1. accounts payment efficiency

def build_payment_efficiency(conn, period):
    p = period
    lc, lp = _loc_clause(p, "s.location_id")
    f, t = p.start.isoformat(), p.end.isoformat()
    today = p.today.isoformat()

    # Invoices (charged to accounts) issued in the period and how much of them is paid so far.
    inv = conn.execute(
        f"""SELECT COUNT(*) n, COALESCE(SUM(r.amount),0) amount, COALESCE(SUM(r.paid),0) paid,
                   COALESCE(SUM(r.balance),0) balance
            FROM receivables r JOIN sales s ON s.id=r.sale_id
            WHERE s.status='COMPLETED' AND s.is_opening_balance=0
              AND r.invoice_date BETWEEN ? AND ?{lc}""", [f, t] + lp).fetchone()
    prev_inv = conn.execute(
        f"""SELECT COALESCE(SUM(r.amount),0) amount FROM receivables r JOIN sales s ON s.id=r.sale_id
            WHERE s.status='COMPLETED' AND s.is_opening_balance=0 AND r.invoice_date BETWEEN ? AND ?{lc}""",
        [p.prev_start.isoformat(), p.prev_end.isoformat()] + lp).fetchone()

    # Collections on accounts in the period, with how long each took and whether it was on time.
    pay_date = p.local("p.ts")
    pays = conn.execute(
        f"""SELECT p.amount, p.method, {pay_date} pdate, r.invoice_date, r.due_date, r.customer_id,
                   julianday({pay_date}) - julianday(r.invoice_date) days,
                   CASE WHEN {pay_date} <= r.due_date THEN 1 ELSE 0 END on_time
            FROM payments p JOIN sales s ON s.id=p.sale_id JOIN receivables r ON r.sale_id=s.id
            WHERE p.payment_source != 'SALE' AND s.status='COMPLETED'
              AND {pay_date} BETWEEN ? AND ?{lc}""", [f, t] + lp).fetchall()
    collected = _r(sum(x["amount"] for x in pays))
    on_time_amt = _r(sum(x["amount"] for x in pays if x["on_time"]))
    avg_days = (round(sum(max(x["days"], 0) * x["amount"] for x in pays) / collected, 1) if collected else None)
    prev_collected = conn.execute(
        f"""SELECT COALESCE(SUM(p.amount),0) a FROM payments p JOIN sales s ON s.id=p.sale_id
            WHERE p.payment_source != 'SALE' AND s.status='COMPLETED'
              AND {pay_date} BETWEEN ? AND ?{lc}""",
        [p.prev_start.isoformat(), p.prev_end.isoformat()] + lp).fetchone()["a"]

    # Outstanding today, aged by days past due.
    open_rows = conn.execute(
        f"""SELECT r.customer_id, r.balance, r.due_date, julianday(?) - julianday(r.due_date) past_due
            FROM receivables r JOIN sales s ON s.id=r.sale_id
            WHERE s.status='COMPLETED' AND r.balance > 0.009{lc}""", [today] + lp).fetchall()
    aging_names = ["Current (not yet due)", "1-30 days past due", "31-60 days", "61-90 days", "Over 90 days"]
    aging = [0.0] * 5
    for o in open_rows:
        d = o["past_due"]
        i = 0 if d <= 0 else 1 if d <= 30 else 2 if d <= 60 else 3 if d <= 90 else 4
        aging[i] += o["balance"]
    aging = [_r(a) for a in aging]
    outstanding = _r(sum(aging))
    overdue = _r(sum(aging[1:]))

    credit_sales = _r(inv["amount"])
    dso = round(outstanding / credit_sales * p.days, 1) if credit_sales else None
    period_rate = _pct(inv["paid"], inv["amount"])
    on_time_rate = _pct(on_time_amt, collected)
    overdue_rate = _pct(overdue, outstanding)

    # Per customer.
    cust = {}

    def c(cid):
        return cust.setdefault(cid, {"invoiced": 0.0, "inv_paid": 0.0, "collected": 0.0, "on_time": 0.0,
                                     "days_w": 0.0, "outstanding": 0.0, "overdue": 0.0, "over90": 0.0})
    for r in conn.execute(
            f"""SELECT r.customer_id, SUM(r.amount) a, SUM(r.paid) pd FROM receivables r JOIN sales s ON s.id=r.sale_id
                WHERE s.status='COMPLETED' AND s.is_opening_balance=0 AND r.invoice_date BETWEEN ? AND ?{lc}
                GROUP BY r.customer_id""", [f, t] + lp):
        c(r["customer_id"])["invoiced"] += r["a"]
        c(r["customer_id"])["inv_paid"] += r["pd"]
    for x in pays:
        e = c(x["customer_id"])
        e["collected"] += x["amount"]
        e["days_w"] += max(x["days"], 0) * x["amount"]
        if x["on_time"]:
            e["on_time"] += x["amount"]
    for o in open_rows:
        e = c(o["customer_id"])
        e["outstanding"] += o["balance"]
        if o["past_due"] > 0:
            e["overdue"] += o["balance"]
        if o["past_due"] > 90:
            e["over90"] += o["balance"]
    names = {}
    if cust:
        ids = list(cust)
        q = ",".join("?" * len(ids))
        for r in conn.execute(f"SELECT id, account_no, name, business_name, category, terms_days FROM customers WHERE id IN ({q})", ids):
            names[r["id"]] = r
    cust_rows = []
    for cid, e in cust.items():
        n = names.get(cid)
        ot = _pct(e["on_time"], e["collected"])
        od = _pct(e["overdue"], e["outstanding"])
        days = round(e["days_w"] / e["collected"], 1) if e["collected"] else None
        if e["over90"] > 0.009 or (ot is not None and ot < 60) or (od is not None and od >= 50):
            rating = "Poor"
        elif (ot is not None and ot < 90) or (od is not None and od >= 10):
            rating = "Watch"
        else:
            rating = "Good"
        cust_rows.append([
            n["account_no"] if n else "", (n["business_name"] or n["name"]) if n else f"#{cid}",
            (n["category"] if n else "") or "", (n["terms_days"] if n else 0) or 0,
            _r(e["invoiced"]), _r(e["collected"]), ot if ot is not None else "", days if days is not None else "",
            _r(e["outstanding"]), _r(e["overdue"]), rating])
    rank = {"Poor": 0, "Watch": 1, "Good": 2}
    cust_rows.sort(key=lambda r: (rank[r[10]], -r[9], -r[8]))

    # Trend: invoiced vs collected per day / month.
    bsql_i = p.bucket_sql("r.invoice_date")
    inv_trend = conn.execute(
        f"""SELECT {bsql_i} b, SUM(r.amount) v FROM receivables r JOIN sales s ON s.id=r.sale_id
            WHERE s.status='COMPLETED' AND s.is_opening_balance=0 AND r.invoice_date BETWEEN ? AND ?{lc}
            GROUP BY b""", [f, t] + lp).fetchall()
    col_by_b = {}
    for x in pays:
        b = x["pdate"][:7] if p.monthly else x["pdate"]
        col_by_b[b] = col_by_b.get(b, 0) + x["amount"]
    inv_vals = [v[0] for v in _trend(p, inv_trend)]
    col_vals = [_r(col_by_b.get(b, 0)) for b in p.buckets()]
    cats = [p.bucket_label(b) for b in p.buckets()]

    methods = {}
    for x in pays:
        m = methods.setdefault(x["method"] or "Other", [0.0, 0])
        m[0] += x["amount"]
        m[1] += 1
    method_rows = sorted(([k, v[1], _r(v[0]), _pct(v[0], collected)] for k, v in methods.items()),
                         key=lambda r: -r[2])

    timing = [0.0] * 4  # on/before due, 1-15 days late, 16-30, over 30
    for x in pays:
        late = (datetime.strptime(x["pdate"], "%Y-%m-%d").date()
                - datetime.strptime(x["due_date"][:10], "%Y-%m-%d").date()).days
        i = 0 if late <= 0 else 1 if late <= 15 else 2 if late <= 30 else 3
        timing[i] += x["amount"]
    timing = [_r(v) for v in timing]

    kpis = [
        _kpi("Collected on accounts", collected, "money", _growth_text(_growth(collected, prev_collected)),
             "good" if collected else ""),
        _kpi("Charged to accounts", credit_sales, "money", f"{inv['n']} invoice(s) in the period"),
        _kpi("Paid of this period's invoices", period_rate, "pct", f"{_peso(_r(inv['paid']))} of {_peso(credit_sales)}",
             _tone(period_rate, 80, 50)),
        _kpi("On-time payments", on_time_rate, "pct", "share of collections paid by the due date",
             _tone(on_time_rate, 85, 60)),
        _kpi("Average days to pay", avg_days, "days", "invoice date to payment, weighted by amount"),
        _kpi("Days sales outstanding (DSO)", dso, "days", "outstanding today ÷ credit sales × days"),
        _kpi("Outstanding today", outstanding, "money", f"{len(open_rows)} open invoice(s)"),
        _kpi("Overdue today", overdue, "money", f"{overdue_rate if overdue_rate is not None else 0}% of outstanding",
             _tone(None if overdue_rate is None else 100 - overdue_rate, 85, 60)),
    ]
    charts = [
        {"title": "Charged to accounts vs collected", "type": "column", "fmt": "money", "categories": cats,
         "series": [{"name": "Charged to accounts", "values": inv_vals}, {"name": "Collected", "values": col_vals}]},
        {"title": "Outstanding by age (today)", "type": "hbar", "fmt": "money", "categories": aging_names,
         "series": [{"name": "Outstanding", "values": aging}]},
        {"title": "When collections were paid (vs due date)", "type": "hbar", "fmt": "money",
         "categories": ["On or before due date", "1-15 days late", "16-30 days late", "Over 30 days late"],
         "series": [{"name": "Collected", "values": timing}]},
    ]
    tables = [
        {"title": "Customer payment efficiency", "headers": [
            "Account #", "Customer", "Category", "Terms (days)", "Charged (period)", "Collected (period)",
            "On-time %", "Avg days to pay", "Outstanding", "Overdue", "Rating"],
         "fmts": ["text", "text", "text", "number", "money", "money", "pct", "days", "money", "money", "text"],
         "rows": cust_rows + ([["TOTAL", "", "", "", credit_sales, collected, on_time_rate if on_time_rate is not None else "",
                                avg_days if avg_days is not None else "", outstanding, overdue, ""]] if cust_rows else [])},
        {"title": "Receivables aging (today)", "headers": ["Age", "Outstanding", "Share"],
         "fmts": ["text", "money", "pct"],
         "rows": [[n, a, _pct(a, outstanding) or 0] for n, a in zip(aging_names, aging)] + [["TOTAL", outstanding, 100 if outstanding else 0]]},
        {"title": "Collections by payment method", "headers": ["Method", "# Payments", "Amount", "Share"],
         "fmts": ["text", "number", "money", "pct"],
         "rows": method_rows + ([["TOTAL", len(pays), collected, 100]] if method_rows else [])},
    ]

    ins = []
    if collected:
        ins.append(f"Collected {_peso(collected)} on accounts ({len(pays)} payment(s)), {_growth_text(_growth(collected, prev_collected))}.")
    if on_time_rate is not None:
        ins.append(f"{on_time_rate}% of the amount collected was paid on or before the due date; "
                   f"payments came in {avg_days} days after the invoice on average.")
    if period_rate is not None:
        ins.append(f"{period_rate}% of what was charged to accounts in the period is already paid "
                   f"({_peso(_r(inv['balance']))} still open).")
    if outstanding:
        ins.append(f"{_peso(overdue)} ({overdue_rate}%) of the {_peso(outstanding)} outstanding is past due; "
                   f"{_peso(aging[4])} is more than 90 days past due.")
    poor = [r for r in cust_rows if r[10] == "Poor"]
    if poor:
        top = ", ".join(r[1].rstrip(".") for r in sorted(poor, key=lambda r: -r[9])[:3])
        ins.append(f"{len(poor)} customer(s) rated Poor (mostly late or over 90 days past due) — follow up first: {top}.")
    if dso is not None:
        ins.append(f"DSO is {dso} days: at this period's credit sales, the outstanding balance equals about {dso} days of charges.")
    if not ins:
        ins.append("No account charges or collections in this period.")
    return {"key": "payments", "title": "Accounts Payment Efficiency", "subtitle": p.subtitle(), "period": p.label,
            "kpis": kpis, "charts": charts, "tables": tables, "insights": ins}


def _tone(v, good, warn):
    if v is None:
        return ""
    return "good" if v >= good else "warn" if v >= warn else "bad"


# ---------------------------------------------------------------- 2. sales performance

def _sales_where(p, start, end):
    lc, lp = _loc_clause(p, "s.location_id")
    return (f"s.is_opening_balance=0 AND s.is_billing=0 AND {p.local('s.ts')} BETWEEN ? AND ?{lc}",
            [start.isoformat(), end.isoformat()] + lp)


def _sales_totals(conn, p, start, end):
    w, a = _sales_where(p, start, end)
    r = conn.execute(
        f"""SELECT COALESCE(SUM(CASE WHEN status='COMPLETED' THEN 1 END),0) n,
                   COALESCE(SUM(CASE WHEN status='COMPLETED' THEN total END),0) total,
                   COALESCE(SUM(CASE WHEN status='COMPLETED' THEN subtotal END),0) gross,
                   COALESCE(SUM(CASE WHEN status='COMPLETED' THEN discount END),0) discount,
                   COALESCE(SUM(CASE WHEN status='COMPLETED' AND sale_type='CASH' THEN total END),0) cash,
                   COALESCE(SUM(CASE WHEN status='COMPLETED' AND sale_type='CREDIT' THEN total END),0) credit,
                   COALESCE(SUM(CASE WHEN status='COMPLETED' AND customer_id IS NULL THEN total END),0) walkin,
                   COALESCE(SUM(CASE WHEN status='COMPLETED' THEN 0 ELSE 1 END),0) voided_n,
                   COALESCE(SUM(CASE WHEN status='VOIDED' THEN total END),0) voided,
                   COUNT(DISTINCT CASE WHEN status='COMPLETED' THEN customer_id END) customers
            FROM sales s WHERE {w}""", a).fetchone()
    units = conn.execute(
        f"""SELECT COALESCE(SUM(si.qty),0) q FROM sale_items si JOIN sales s ON s.id=si.sale_id
            WHERE s.status='COMPLETED' AND {w}""", a).fetchone()["q"]
    d = {k: r[k] for k in r.keys()}
    d["units"] = units
    return d


def build_sales_performance(conn, p):
    cur = _sales_totals(conn, p, p.start, p.end)
    prev = _sales_totals(conn, p, p.prev_start, p.prev_end)
    w, a = _sales_where(p, p.start, p.end)
    done = f"s.status='COMPLETED' AND {w}"
    total = _r(cur["total"])
    avg_ticket = _r(total / cur["n"]) if cur["n"] else 0.0
    prev_avg = prev["total"] / prev["n"] if prev["n"] else 0
    g = _growth(total, prev["total"])

    bsql = p.bucket_sql(p.local("s.ts"))
    tr = conn.execute(f"SELECT {bsql} b, SUM(s.total) v, COUNT(*) n FROM sales s WHERE {done} GROUP BY b", a).fetchall()
    trend = _trend(p, tr, fields=("v", "n"))
    cats = [p.bucket_label(b) for b in p.buckets()]

    def grouped(sql_label, join=""):
        rows = conn.execute(
            f"""SELECT {sql_label} k, COUNT(*) n, SUM(s.total) v, SUM(s.discount) d
                FROM sales s {join} WHERE {done} GROUP BY k ORDER BY v DESC""", a).fetchall()
        return [[r["k"] or "—", r["n"], _r(r["v"]), _r(r["d"]), _r(r["v"] / r["n"]) if r["n"] else 0,
                 _pct(r["v"], total) or 0] for r in rows]

    by_loc = grouped("l.name", "JOIN locations l ON l.id=s.location_id")
    by_cashier = grouped("u.name", "JOIN users u ON u.id=s.user_id")
    by_cat = grouped("CASE WHEN c.id IS NULL THEN 'Walk-in' ELSE COALESCE(NULLIF(c.category,''),'Uncategorized') END",
                     "LEFT JOIN customers c ON c.id=s.customer_id")
    top_cust = conn.execute(
        f"""SELECT c.account_no, COALESCE(NULLIF(c.business_name,''), c.name) nm, c.category, COUNT(*) n,
                   SUM(s.total) v, MAX({p.local('s.ts')}) last
            FROM sales s JOIN customers c ON c.id=s.customer_id WHERE {done}
            GROUP BY c.id ORDER BY v DESC LIMIT 15""", a).fetchall()
    top_rows = [[r["account_no"], r["nm"], r["category"] or "", r["n"], _r(r["v"]), _pct(r["v"], total) or 0, r["last"]]
                for r in top_cust]
    wd = conn.execute(
        f"""SELECT CAST(strftime('%w', {p.local('s.ts')}) AS INTEGER) k, SUM(s.total) v, COUNT(*) n
            FROM sales s WHERE {done} GROUP BY k""", a).fetchall()
    wd_tot = {(r["k"] + 6) % 7: r["v"] for r in wd}  # Monday = 0
    # Average per weekday = total / number of that weekday in the period.
    wd_count = [0] * 7
    d = p.start
    while d <= p.end:
        wd_count[d.weekday()] += 1
        d += timedelta(days=1)
    wd_avg = [_r(wd_tot.get(i, 0) / wd_count[i]) if wd_count[i] else 0.0 for i in range(7)]

    kpis = [
        _kpi("Net sales", total, "money", _growth_text(g), "good" if (g or 0) >= 0 else "bad"),
        _kpi("Transactions", cur["n"], "number", _growth_text(_growth(cur["n"], prev["n"]))),
        _kpi("Average sale", avg_ticket, "money", _growth_text(_growth(avg_ticket, prev_avg))),
        _kpi("Units sold", cur["units"], "number", _growth_text(_growth(cur["units"], prev["units"]))),
        _kpi("Cash sales", _r(cur["cash"]), "money", f"{_pct(cur['cash'], total) or 0}% of net sales"),
        _kpi("Charge / credit sales", _r(cur["credit"]), "money", f"{_pct(cur['credit'], total) or 0}% of net sales"),
        _kpi("Discounts given", _r(cur["discount"]), "money", f"{_pct(cur['discount'], cur['gross']) or 0}% of gross sales"),
        _kpi("Voided sales", _r(cur["voided"]), "money", f"{cur['voided_n']} sale(s) voided",
             "bad" if cur["voided_n"] else ""),
    ]
    charts = [
        {"title": f"Net sales per {'month' if p.monthly else 'day'}", "type": "line" if len(cats) > 12 else "column",
         "fmt": "money", "categories": cats, "series": [{"name": "Net sales", "values": [x[0] for x in trend]}]},
        {"title": "Net sales by location", "type": "hbar", "fmt": "money", "categories": [r[0] for r in by_loc],
         "series": [{"name": "Net sales", "values": [r[2] for r in by_loc]}]},
        {"title": "Net sales by customer category", "type": "hbar", "fmt": "money", "categories": [r[0] for r in by_cat],
         "series": [{"name": "Net sales", "values": [r[2] for r in by_cat]}]},
        {"title": "Average sales per weekday", "type": "column", "fmt": "money", "categories": WEEKDAYS,
         "series": [{"name": "Average net sales", "values": wd_avg}]},
    ]
    grp_h = ["# Sales", "Net sales", "Discounts", "Average sale", "Share"]
    grp_f = ["number", "money", "money", "money", "pct"]

    def with_total(rows):
        if not rows:
            return rows
        n = sum(r[1] for r in rows)
        return rows + [["TOTAL", n, _r(sum(r[2] for r in rows)), _r(sum(r[3] for r in rows)),
                        _r(sum(r[2] for r in rows) / n) if n else 0, 100]]
    period_label = "Month" if p.monthly else "Date"
    tables = [
        {"title": f"Sales per {period_label.lower()}", "headers": [period_label, "# Sales", "Net sales"],
         "fmts": ["text", "number", "money"],
         "rows": [[c_, int(x[1]), x[0]] for c_, x in zip(cats, trend)] + [["TOTAL", cur["n"], total]]},
        {"title": "By location", "headers": ["Location"] + grp_h, "fmts": ["text"] + grp_f, "rows": with_total(by_loc)},
        {"title": "By customer category", "headers": ["Category"] + grp_h, "fmts": ["text"] + grp_f, "rows": with_total(by_cat)},
        {"title": "By cashier", "headers": ["Cashier"] + grp_h, "fmts": ["text"] + grp_f, "rows": with_total(by_cashier)},
        {"title": "Top customers", "headers": ["Account #", "Customer", "Category", "# Sales", "Net sales", "Share", "Last purchase"],
         "fmts": ["text", "text", "text", "number", "money", "pct", "text"], "rows": top_rows},
    ]
    ins = []
    if cur["n"]:
        ins.append(f"Net sales of {_peso(total)} from {cur['n']:,} sale(s), {_growth_text(g)}"
                   + (f" ({_peso(_r(prev['total']))} in {p.prev_label})." if prev['total'] else "."))
        best_i = max(range(len(trend)), key=lambda i: trend[i][0])
        ins.append(f"Best {'month' if p.monthly else 'day'}: {cats[best_i]} with {_peso(trend[best_i][0])}.")
        if by_loc:
            ins.append(f"{by_loc[0][0]} leads with {by_loc[0][5]}% of net sales.")
        if by_cat:
            ins.append(f"Biggest customer group: {by_cat[0][0]} ({by_cat[0][5]}% of net sales).")
        if top_rows:
            top5 = _r(sum(r[4] for r in top_rows[:5]))
            ins.append(f"The top 5 customers bought {_peso(top5)} ({_pct(top5, total)}% of net sales).")
        best_wd = max(range(7), key=lambda i: wd_avg[i])
        ins.append(f"{WEEKDAYS[best_wd]} is the strongest weekday on average ({_peso(wd_avg[best_wd])} per day).")
        if cur["voided_n"]:
            ins.append(f"{cur['voided_n']} sale(s) worth {_peso(_r(cur['voided']))} were voided — review them in the Audit Log.")
    else:
        ins.append("No sales in this period.")
    return {"key": "sales", "title": "Sales Performance", "subtitle": p.subtitle(), "period": p.label,
            "kpis": kpis, "charts": charts, "tables": tables, "insights": ins,
            "net_sales": total}


# ---------------------------------------------------------------- 3. product performance

def _product_lines(conn, p, start, end):
    w, a = _sales_where(p, start, end)
    return conn.execute(
        f"""SELECT si.product_id pid, si.sale_mode mode, SUM(si.qty) qty, SUM(si.subtotal) gross,
                   SUM(COALESCE(si.discount_amount,0)) disc, COUNT(DISTINCT s.id) n
            FROM sale_items si JOIN sales s ON s.id=si.sale_id
            WHERE s.status='COMPLETED' AND {w} GROUP BY si.product_id, si.sale_mode""", a).fetchall()


def build_product_performance(conn, p):
    cur = _product_lines(conn, p, p.start, p.end)
    prev = _product_lines(conn, p, p.prev_start, p.prev_end)
    prods = {r["id"]: r for r in conn.execute("SELECT id, sku, name, category, unit, cost, active FROM products")}
    lc, lp = _loc_clause(p, "location_id")
    stock = {r["product_id"]: r["q"] for r in conn.execute(
        f"SELECT product_id, SUM(quantity) q FROM inventory WHERE 1=1{lc} GROUP BY product_id", lp)}

    agg, modes = {}, {}
    for r in cur:
        e = agg.setdefault(r["pid"], {"qty": 0, "gross": 0.0, "disc": 0.0, "n": 0})
        e["qty"] += r["qty"]; e["gross"] += r["gross"] or 0; e["disc"] += r["disc"] or 0; e["n"] += r["n"]
        m = modes.setdefault(r["mode"] or "REFILL", [0, 0.0])
        m[0] += r["qty"]; m[1] += (r["gross"] or 0) - (r["disc"] or 0)
    prev_agg = {}
    for r in prev:
        e = prev_agg.setdefault(r["pid"], [0, 0.0])
        e[0] += r["qty"]; e[1] += (r["gross"] or 0) - (r["disc"] or 0)
    total_net = _r(sum(e["gross"] - e["disc"] for e in agg.values()))
    total_qty = sum(e["qty"] for e in agg.values())
    prev_net = sum(v[1] for v in prev_agg.values())

    rows = []
    for pid, e in agg.items():
        pr = prods.get(pid)
        net = _r(e["gross"] - e["disc"])
        cost = _r((pr["cost"] or 0) * e["qty"]) if pr else 0.0
        has_cost = bool(pr and (pr["cost"] or 0) > 0)
        profit = _r(net - cost) if has_cost else None
        rows.append({"pid": pid, "name": pr["name"] if pr else f"#{pid}", "sku": pr["sku"] if pr else "",
                     "category": (pr["category"] if pr else "") or "", "qty": e["qty"], "gross": _r(e["gross"]),
                     "disc": _r(e["disc"]), "net": net, "avg_price": _r(net / e["qty"]) if e["qty"] else 0,
                     "profit": profit, "margin": _pct(profit, net) if profit is not None else None,
                     "share": _pct(net, total_net) or 0, "growth": _growth(e["qty"], prev_agg.get(pid, [0])[0]),
                     "stock": stock.get(pid, 0)})
    rows.sort(key=lambda r: -r["net"])
    cum = 0.0
    for r in rows:  # ABC: A = products making the first 80% of revenue, B = next 15%, C = the rest
        start_share = cum
        cum += r["share"]
        r["abc"] = "A" if start_share < 80 else "B" if start_share < 95 else "C"
    profit_total = _r(sum(r["profit"] for r in rows if r["profit"] is not None))
    net_with_cost = sum(r["net"] for r in rows if r["profit"] is not None)

    sold = set(agg)
    slow = [[pr["sku"], pr["name"], pr["category"] or "", stock.get(pid, 0)]
            for pid, pr in prods.items() if pr["active"] and pid not in sold]
    slow.sort(key=lambda r: -r[3])

    # Top 5 products' quantity over the period.
    top5 = [r["pid"] for r in rows[:5]]
    series = []
    if top5:
        w, a = _sales_where(p, p.start, p.end)
        bsql = p.bucket_sql(p.local("s.ts"))
        q = ",".join("?" * len(top5))
        tr = conn.execute(
            f"""SELECT si.product_id pid, {bsql} b, SUM(si.qty) v FROM sale_items si JOIN sales s ON s.id=si.sale_id
                WHERE s.status='COMPLETED' AND {w} AND si.product_id IN ({q}) GROUP BY pid, b""", a + top5).fetchall()
        got = {(r["pid"], r["b"]): r["v"] for r in tr}
        for pid in top5:
            series.append({"name": next(r["name"] for r in rows if r["pid"] == pid),
                           "values": [got.get((pid, b), 0) for b in p.buckets()]})
    cats = [p.bucket_label(b) for b in p.buckets()]
    mode_names = {"REFILL": "Refill", "DEPOSIT": "With cylinder (deposit)", "SWAP": "Swap"}
    mode_rows = [[mode_names.get(k, k), v[0], _r(v[1]), _pct(v[1], total_net) or 0] for k, v in
                 sorted(modes.items(), key=lambda kv: -kv[1][1])]
    top10 = rows[:10]
    kpis = [
        _kpi("Product revenue (net)", total_net, "money", _growth_text(_growth(total_net, prev_net))),
        _kpi("Units sold", total_qty, "number", f"{len(rows)} product(s) sold"),
        _kpi("Best seller", rows[0]["name"] if rows else "—", "text",
             f"{rows[0]['qty']:,} units · {rows[0]['share']}% of revenue" if rows else ""),
        _kpi("Gross profit (est.)", profit_total, "money",
             f"{_pct(profit_total, net_with_cost) or 0}% margin, at current product cost" if net_with_cost else "set product costs to see profit"),
        _kpi("'A' products", sum(1 for r in rows if r["abc"] == "A"), "number", "make 80% of revenue"),
        _kpi("Not sold this period", len(slow), "number", "active products with no sales", "warn" if slow else ""),
    ]
    charts = [
        {"title": "Top products by revenue", "type": "hbar", "fmt": "money", "categories": [r["name"] for r in top10],
         "series": [{"name": "Net revenue", "values": [r["net"] for r in top10]}]},
        {"title": "Top products by units sold", "type": "hbar", "fmt": "number",
         "categories": [r["name"] for r in sorted(rows, key=lambda r: -r["qty"])[:10]],
         "series": [{"name": "Units", "values": [r["qty"] for r in sorted(rows, key=lambda r: -r["qty"])[:10]]}]},
        {"title": f"Units sold per {'month' if p.monthly else 'day'} — top 5 products",
         "type": "line" if len(cats) > 12 else "column", "fmt": "number", "categories": cats, "series": series},
    ]
    tables = [
        {"title": "Product performance", "headers": [
            "SKU", "Product", "Category", "Units", "Gross", "Discounts", "Net revenue", "Avg price", "Gross profit",
            "Margin %", "Share %", "Units vs prev.", "Class", "Stock on hand"],
         "fmts": ["text", "text", "text", "number", "money", "money", "money", "money", "money", "pct", "pct", "pct",
                  "text", "number"],
         "rows": [[r["sku"], r["name"], r["category"], r["qty"], r["gross"], r["disc"], r["net"], r["avg_price"],
                   r["profit"] if r["profit"] is not None else "", r["margin"] if r["margin"] is not None else "",
                   r["share"], r["growth"] if r["growth"] is not None else "", r["abc"], r["stock"]] for r in rows]
                 + ([["TOTAL", "", "", total_qty, _r(sum(r["gross"] for r in rows)), _r(sum(r["disc"] for r in rows)),
                      total_net, "", profit_total, _pct(profit_total, net_with_cost) or "", 100, "", "", ""]] if rows else [])},
        {"title": "By type of sale", "headers": ["Type", "Units", "Net revenue", "Share"],
         "fmts": ["text", "number", "money", "pct"], "rows": mode_rows},
        {"title": "Active products not sold in the period", "headers": ["SKU", "Product", "Category", "Stock on hand"],
         "fmts": ["text", "text", "text", "number"], "rows": slow},
    ]
    ins = []
    if rows:
        ins.append(f"{rows[0]['name']} is the best seller: {rows[0]['qty']:,} units, {_peso(rows[0]['net'])} "
                   f"({rows[0]['share']}% of product revenue).")
        a_cnt = sum(1 for r in rows if r["abc"] == "A")
        ins.append(f"{a_cnt} of {len(rows)} product(s) make 80% of revenue (class A) — keep these always in stock.")
        grow = [r for r in rows if r["growth"] is not None]
        if grow:
            up = max(grow, key=lambda r: r["growth"])
            dn = min(grow, key=lambda r: r["growth"])
            if up["growth"] > 0:
                ins.append(f"Fastest growing: {up['name']} (units {up['growth']:+.1f}% vs previous period).")
            if dn["growth"] < 0:
                ins.append(f"Biggest drop: {dn['name']} (units {dn['growth']:+.1f}% vs previous period).")
        with_m = [r for r in rows if r["margin"] is not None and r["qty"]]
        if with_m:
            lo = min(with_m, key=lambda r: r["margin"])
            ins.append(f"Lowest margin: {lo['name']} at {lo['margin']}% (based on the current product cost).")
        if len(with_m) < len(rows):
            ins.append(f"{len(rows) - len(with_m)} product(s) have no cost set, so their profit is not counted.")
    if slow:
        ins.append(f"{len(slow)} active product(s) did not sell in this period"
                   + (f"; {slow[0][1]} still has {slow[0][3]} in stock." if slow[0][3] else "."))
    if not ins:
        ins.append("No products sold in this period.")
    return {"key": "products", "title": "Product Performance", "subtitle": p.subtitle(), "period": p.label,
            "kpis": kpis, "charts": charts, "tables": tables, "insights": ins}


# ---------------------------------------------------------------- 4. expenses

def build_expenses(conn, p, net_sales=None):
    lc, lp = _loc_clause(p, "e.location_id")
    f, t = p.start.isoformat(), p.end.isoformat()
    base = f"e.expense_date BETWEEN ? AND ?{lc}"
    args = [f, t] + lp
    live = f"e.status IN ({','.join('?' * len(LIVE_EXPENSE))})"
    la = args + list(LIVE_EXPENSE)
    st = {r["status"]: (r["n"], r["v"]) for r in conn.execute(
        f"SELECT e.status, COUNT(*) n, SUM(e.amount) v FROM expenses e WHERE {base} GROUP BY e.status", args)}
    total = _r(sum(st.get(s, (0, 0))[1] or 0 for s in LIVE_EXPENSE))
    count = sum(st.get(s, (0, 0))[0] for s in LIVE_EXPENSE)
    prev_total = conn.execute(
        f"SELECT COALESCE(SUM(e.amount),0) v FROM expenses e WHERE e.expense_date BETWEEN ? AND ?{lc} AND {live}",
        [p.prev_start.isoformat(), p.prev_end.isoformat()] + lp + list(LIVE_EXPENSE)).fetchone()["v"]
    if net_sales is None:
        net_sales = _sales_totals(conn, p, p.start, p.end)["total"]
    ratio = _pct(total, net_sales)

    def grouped(label, join=""):
        rows = conn.execute(
            f"""SELECT {label} k, COUNT(*) n, SUM(e.amount) v FROM expenses e {join}
                WHERE {base} AND {live} GROUP BY k ORDER BY v DESC""", la).fetchall()
        return [[r["k"] or "—", r["n"], _r(r["v"]), _pct(r["v"], total) or 0] for r in rows]

    by_cat = grouped("e.category")
    by_loc = grouped("COALESCE(l.name, 'No location')", "LEFT JOIN locations l ON l.id=e.location_id")
    by_emp = grouped("u.name", "JOIN users u ON u.id=e.user_id")
    by_payee = grouped("NULLIF(TRIM(e.payee),'')")[:10]
    bsql = p.bucket_sql("e.expense_date")
    tr = conn.execute(f"SELECT {bsql} b, SUM(e.amount) v FROM expenses e WHERE {base} AND {live} GROUP BY b", la).fetchall()
    trend = [x[0] for x in _trend(p, tr)]
    cats = [p.bucket_label(b) for b in p.buckets()]
    biggest = conn.execute(
        f"""SELECT e.expense_no, e.expense_date, u.name emp, e.category, e.payee, e.description, e.amount, e.status
            FROM expenses e JOIN users u ON u.id=e.user_id WHERE {base} AND {live}
            ORDER BY e.amount DESC LIMIT 15""", la).fetchall()
    fl, fp = _loc_clause(p, "location_id")
    released = conn.execute(
        f"""SELECT COALESCE(SUM(CASE WHEN txn_type='RELEASE' THEN amount END),0) rel,
                   COALESCE(SUM(CASE WHEN txn_type='RETURN' THEN amount END),0) ret
            FROM expense_fund_txns WHERE status='POSTED' AND source_user_id IS NULL
              AND txn_date BETWEEN ? AND ?{fl}""", [f, t] + fp).fetchone()
    status_names = {"APPROVED": "Approved", "SUBMITTED": "Submitted, for review", "PENDING": "Not yet submitted",
                    "REJECTED": "Rejected", "CANCELLED": "Cancelled"}
    status_rows = [[status_names[s], st.get(s, (0, 0))[0], _r(st.get(s, (0, 0))[1])]
                   for s in ("APPROVED", "SUBMITTED", "PENDING", "REJECTED", "CANCELLED")]
    rejected = _r(st.get("REJECTED", (0, 0))[1])
    g = _growth(total, prev_total)
    kpis = [
        _kpi("Total expenses", total, "money", _growth_text(g), "bad" if (g or 0) > 10 else ""),
        _kpi("Expense entries", count, "number", f"average {_peso(_r(total / count)) if count else _peso(0)} each"),
        _kpi("Expenses vs net sales", ratio, "pct", f"of {_peso(_r(net_sales))} net sales", _tone(None if ratio is None else 100 - ratio, 95, 90)),
        _kpi("Approved", _r(st.get("APPROVED", (0, 0))[1]), "money", f"{st.get('APPROVED', (0, 0))[0]} expense(s)"),
        _kpi("Waiting for review / not submitted", _r((st.get("SUBMITTED", (0, 0))[1] or 0) + (st.get("PENDING", (0, 0))[1] or 0)),
             "money", "submitted + not yet submitted"),
        _kpi("Rejected", rejected, "money", f"{st.get('REJECTED', (0, 0))[0]} expense(s), not counted", "warn" if rejected else ""),
        _kpi("Funds released by Accounting", _r(released["rel"]), "money", f"{_peso(_r(released['ret']))} returned"),
        _kpi("Biggest category", by_cat[0][0] if by_cat else "—", "text",
             f"{_peso(by_cat[0][2])} · {by_cat[0][3]}%" if by_cat else ""),
    ]
    charts = [
        {"title": "Expenses by category", "type": "hbar", "fmt": "money", "categories": [r[0] for r in by_cat],
         "series": [{"name": "Amount", "values": [r[2] for r in by_cat]}]},
        {"title": f"Expenses per {'month' if p.monthly else 'day'}", "type": "line" if len(cats) > 12 else "column",
         "fmt": "money", "categories": cats, "series": [{"name": "Expenses", "values": trend}]},
        {"title": "Expenses by location", "type": "hbar", "fmt": "money", "categories": [r[0] for r in by_loc],
         "series": [{"name": "Amount", "values": [r[2] for r in by_loc]}]},
        {"title": "Expenses by employee", "type": "hbar", "fmt": "money", "categories": [r[0] for r in by_emp[:10]],
         "series": [{"name": "Amount", "values": [r[2] for r in by_emp[:10]]}]},
    ]
    gh, gf = ["# Entries", "Amount", "Share"], ["number", "money", "pct"]

    def with_total(rows):
        return rows + [["TOTAL", sum(r[1] for r in rows), _r(sum(r[2] for r in rows)), 100]] if rows else rows
    tables = [
        {"title": "By category", "headers": ["Category"] + gh, "fmts": ["text"] + gf, "rows": with_total(by_cat)},
        {"title": "By location", "headers": ["Location"] + gh, "fmts": ["text"] + gf, "rows": with_total(by_loc)},
        {"title": "By employee", "headers": ["Employee"] + gh, "fmts": ["text"] + gf, "rows": with_total(by_emp)},
        {"title": "Top payees", "headers": ["Paid to"] + gh, "fmts": ["text"] + gf, "rows": by_payee},
        {"title": "By status", "headers": ["Status", "# Entries", "Amount"], "fmts": ["text", "number", "money"],
         "rows": status_rows},
        {"title": f"Expenses per {'month' if p.monthly else 'day'}", "headers": ["Month" if p.monthly else "Date", "Amount"],
         "fmts": ["text", "money"], "rows": [[c_, v] for c_, v in zip(cats, trend)] + [["TOTAL", total]]},
        {"title": "Largest expenses", "headers": ["Expense #", "Date", "Employee", "Category", "Paid to", "Description",
                                                  "Amount", "Status"],
         "fmts": ["text", "text", "text", "text", "text", "text", "money", "text"],
         "rows": [[r["expense_no"], r["expense_date"], r["emp"], r["category"], r["payee"] or "", r["description"],
                   _r(r["amount"]), status_names.get(r["status"], r["status"])] for r in biggest]},
    ]
    ins = []
    if count:
        ins.append(f"Expenses of {_peso(total)} in {count} entr{'y' if count == 1 else 'ies'}, {_growth_text(g)}.")
        if ratio is not None:
            ins.append(f"Expenses are {ratio}% of net sales for the same period and location(s).")
        if by_cat:
            ins.append(f"{by_cat[0][0]} is the biggest expense ({by_cat[0][3]}% of the total)"
                       + (f", followed by {by_cat[1][0]} ({by_cat[1][3]}%)." if len(by_cat) > 1 else "."))
        if by_emp:
            ins.append(f"{by_emp[0][0]} recorded the most expenses: {_peso(by_emp[0][2])}.")
        waiting = (st.get("SUBMITTED", (0, 0))[1] or 0) + (st.get("PENDING", (0, 0))[1] or 0)
        if waiting:
            ins.append(f"{_peso(_r(waiting))} is not yet reviewed (submitted or not yet submitted for replenishment).")
        if rejected:
            ins.append(f"{_peso(rejected)} of expenses were rejected and are not counted in the total.")
    else:
        ins.append("No expenses recorded in this period.")
    return {"key": "expenses", "title": "Expenses Report", "subtitle": p.subtitle(), "period": p.label,
            "kpis": kpis, "charts": charts, "tables": tables, "insights": ins}


BUILDERS = {
    "payments": build_payment_efficiency,
    "sales": build_sales_performance,
    "products": build_product_performance,
    "expenses": build_expenses,
}


def build_all(conn, period):
    sales = build_sales_performance(conn, period)
    return [build_payment_efficiency(conn, period), sales, build_product_performance(conn, period),
            build_expenses(conn, period, net_sales=sales["net_sales"])]


def parse_period(args, tz_hours):
    """from / to (YYYY-MM-DD), default: this month to date."""
    today = (datetime.now(timezone.utc).replace(tzinfo=None) + timedelta(hours=tz_hours)).date()
    try:
        start = date.fromisoformat(args.get("from")) if args.get("from") else today.replace(day=1)
        end = date.fromisoformat(args.get("to")) if args.get("to") else today
    except ValueError:
        raise ValueError("Dates must be YYYY-MM-DD")
    if end < start:
        raise ValueError("The To date is before the From date")
    if (end - start).days > 3 * 366:
        raise ValueError("Choose a period of at most 3 years")
    return start, end
