"""Exports for the Analysis module: Excel (data + native charts), PDF report
(KPIs, findings, charts, tables) and PowerPoint deck (native, editable
charts). Every export takes a list of analysis dicts from analytics.py, so the
same code makes one analysis or the complete report (all four)."""
import io
import os
from datetime import datetime
from xml.sax.saxutils import escape as _xml_escape

from flask import send_file
from openpyxl import Workbook
from openpyxl.chart import BarChart, LineChart, Reference
from openpyxl.styles import Alignment, Border, Font, PatternFill, Side
from openpyxl.utils import get_column_letter
from reportlab.graphics.charts.barcharts import HorizontalBarChart, VerticalBarChart
from reportlab.graphics.charts.legends import Legend
from reportlab.graphics.charts.linecharts import HorizontalLineChart
from reportlab.graphics.shapes import Drawing, String
from reportlab.lib import colors
from reportlab.lib.pagesizes import landscape, letter
from reportlab.lib.styles import ParagraphStyle, getSampleStyleSheet
from reportlab.platypus import (CondPageBreak, KeepTogether, PageBreak, Paragraph, SimpleDocTemplate, Spacer,
                                Table, TableStyle)

from reports import BLUE, LOGO_PATH, _grid_table, _header_flowables

# Validated categorical order (fixed, never cycled); slot 1 is the GUFC blue
# for single-series charts so charts match the rest of the app.
SERIES = ["#257de0", "#f47230", "#00b894", "#f2a600", "#ee7fac", "#008a17", "#6a4ce2", "#ec4647"]
NAVY = "#0b3d66"
TONE = {"good": "#157a45", "warn": "#b9770e", "bad": "#c0392b", "": "#1c2733"}
MAX_PDF_ROWS = 60
MAX_PPT_ROWS = 12


def _series_color(i, n):
    return NAVY if n == 1 else SERIES[i % len(SERIES)]


def fmt_value(v, fmt, peso="PHP "):
    if v is None or v == "":
        return "—"
    if fmt == "money":
        return f"{peso}{v:,.2f}"
    if fmt == "pct":
        return f"{v:,.1f}%"
    if fmt == "days":
        return f"{v:,.1f} days"
    if fmt == "number":
        return f"{v:,.0f}" if isinstance(v, (int, float)) else str(v)
    return str(v)


def _cell(v, fmt):
    """Table cell text for PDF / PowerPoint."""
    if v is None or v == "":
        return ""
    if fmt == "money" and isinstance(v, (int, float)):
        return f"{v:,.2f}"
    if fmt == "pct" and isinstance(v, (int, float)):
        return f"{v:,.1f}%"
    if fmt == "days" and isinstance(v, (int, float)):
        return f"{v:,.1f}"
    if fmt == "number" and isinstance(v, (int, float)):
        return f"{v:,.0f}"
    return str(v)


def _stamp():
    return datetime.now().strftime("%Y%m%d-%H%M")


def _doc_title(analyses):
    return analyses[0]["title"] if len(analyses) == 1 else "Business Analysis Report"


# ================================================================ Excel

HEAD_FILL = PatternFill(start_color="0B3D66", end_color="0B3D66", fill_type="solid")
TOTAL_FILL = PatternFill(start_color="E8F5EE", end_color="E8F5EE", fill_type="solid")
NUMFMT = {"money": '#,##0.00', "pct": '0.0"%"', "days": '0.0', "number": '#,##0'}
THIN = Side(style="thin", color="E2E6EA")


def _xl_table(ws, row, t):
    """Write one table at `row`; returns the next free row."""
    ws.cell(row=row, column=1, value=t["title"]).font = Font(bold=True, size=12, color="0B3D66")
    row += 1
    for i, h in enumerate(t["headers"], start=1):
        c = ws.cell(row=row, column=i, value=h)
        c.font = Font(bold=True, color="FFFFFF")
        c.fill = HEAD_FILL
        c.alignment = Alignment(wrap_text=True, vertical="center")
    row += 1
    if not t["rows"]:
        ws.cell(row=row, column=1, value="No data for this period").font = Font(italic=True, color="6B7785")
        return row + 2
    for r in t["rows"]:
        is_total = str(r[0]).upper() == "TOTAL"
        for i, v in enumerate(r, start=1):
            c = ws.cell(row=row, column=i, value=v)
            fmt = t["fmts"][i - 1]
            if fmt in NUMFMT and isinstance(v, (int, float)):
                c.number_format = NUMFMT[fmt]
            c.border = Border(bottom=THIN)
            if is_total:
                c.font = Font(bold=True)
                c.fill = TOTAL_FILL
        row += 1
    return row + 1


def _autowidth(ws, min_w=10, max_w=45):
    widths = {}
    for row in ws.iter_rows():
        for c in row:
            if c.value is None:
                continue
            v = c.value
            n = len(f"{v:,.2f}") if isinstance(v, float) else len(str(v))
            widths[c.column_letter] = max(widths.get(c.column_letter, 0), n)
    for col, w in widths.items():
        ws.column_dimensions[col].width = min(max(w + 2, min_w), max_w)


def _xl_chart(ch, data_ws, data_row, anchor_ws, anchor):
    """Write the chart's data on the data sheet and place a native chart."""
    n_series = len(ch["series"])
    if not ch["categories"] or not n_series:
        return data_row
    data_ws.cell(row=data_row, column=1, value=ch["title"]).font = Font(bold=True, color="0B3D66")
    head = data_row + 1
    data_ws.cell(row=head, column=1, value="")
    for j, s in enumerate(ch["series"], start=2):
        data_ws.cell(row=head, column=j, value=s["name"]).font = Font(bold=True)
    for i, cat in enumerate(ch["categories"]):
        data_ws.cell(row=head + 1 + i, column=1, value=cat)
        for j, s in enumerate(ch["series"], start=2):
            c = data_ws.cell(row=head + 1 + i, column=j, value=s["values"][i])
            if ch["fmt"] in NUMFMT:
                c.number_format = NUMFMT[ch["fmt"]]
    last = head + len(ch["categories"])
    if ch["type"] == "line":
        chart = LineChart()
    else:
        chart = BarChart()
        chart.type = "bar" if ch["type"] == "hbar" else "col"
        chart.gapWidth = 60
        if ch["type"] == "hbar":
            chart.x_axis.scaling.orientation = "maxMin"  # biggest at the top
    chart.title = ch["title"]
    chart.height, chart.width = 8.5, 17
    chart.add_data(Reference(data_ws, min_col=2, max_col=1 + n_series, min_row=head, max_row=last), titles_from_data=True)
    chart.set_categories(Reference(data_ws, min_col=1, min_row=head + 1, max_row=last))
    chart.y_axis.numFmt = {"money": "#,##0", "number": "#,##0"}.get(ch["fmt"], NUMFMT.get(ch["fmt"], "General"))
    chart.y_axis.scaling.min = 0
    chart.y_axis.majorGridlines = None if ch["type"] == "hbar" else chart.y_axis.majorGridlines
    chart.x_axis.delete = False
    chart.y_axis.delete = False
    if n_series == 1:
        chart.legend = None
    for i, s in enumerate(chart.series):
        col = _series_color(i, n_series).lstrip("#")
        if ch["type"] == "line":
            s.graphicalProperties.line.solidFill = col
            s.graphicalProperties.line.width = 22000
            s.smooth = False
        else:
            s.graphicalProperties.solidFill = col
            s.graphicalProperties.line.solidFill = col
    anchor_ws.add_chart(chart, anchor)
    return last + 2


def xlsx_analysis_response(analyses):
    wb = Workbook()
    summary = wb.active
    summary.title = "Summary"
    summary.append(["GREAT UNLI FOOD CORP. — " + _doc_title(analyses)])
    summary["A1"].font = Font(bold=True, size=14, color="0B3D66")
    summary.append([analyses[0]["subtitle"]])
    summary.append([f"Generated {datetime.now().strftime('%Y-%m-%d %H:%M')}"])
    summary["A3"].font = Font(color="6B7785")
    row = 5
    for a in analyses:
        summary.cell(row=row, column=1, value=a["title"]).font = Font(bold=True, size=13, color="0B3D66")
        row += 1
        for i, h in enumerate(["Measure", "Value", "Note"], start=1):
            c = summary.cell(row=row, column=i, value=h)
            c.font = Font(bold=True, color="FFFFFF")
            c.fill = HEAD_FILL
        row += 1
        for k in a["kpis"]:
            summary.cell(row=row, column=1, value=k["label"])
            c = summary.cell(row=row, column=2, value=k["value"] if k["value"] is not None else "—")
            if k["fmt"] in NUMFMT and isinstance(k["value"], (int, float)):
                c.number_format = NUMFMT[k["fmt"]]
            c.font = Font(bold=True, color=TONE[k.get("tone", "")].lstrip("#"))
            summary.cell(row=row, column=3, value=k["sub"]).font = Font(color="6B7785")
            row += 1
        row += 1
        summary.cell(row=row, column=1, value="Key findings").font = Font(bold=True)
        row += 1
        for s in a["insights"]:
            summary.cell(row=row, column=1, value="• " + s)
            row += 1
        row += 2
    summary.column_dimensions["A"].width = 38
    summary.column_dimensions["B"].width = 22
    summary.column_dimensions["C"].width = 60

    multi = len(analyses) > 1
    short = {"payments": "AR", "sales": "Sales", "products": "Products", "expenses": "Expenses"}
    for a in analyses:
        pre = short.get(a["key"], a["key"])
        ws = wb.create_sheet(f"{pre} Charts"[:31])
        data_ws = wb.create_sheet(f"{pre} Chart Data"[:31])
        ws.cell(row=1, column=1, value=a["title"]).font = Font(bold=True, size=13, color="0B3D66")
        ws.cell(row=2, column=1, value=a["subtitle"]).font = Font(color="6B7785")
        drow = 1
        for i, ch in enumerate(a["charts"]):
            anchor = f"{'A' if i % 2 == 0 else 'L'}{4 + (i // 2) * 18}"
            drow = _xl_chart(ch, data_ws, drow, ws, anchor)
        _autowidth(data_ws)
        tables = a["tables"]
        if multi:
            ts = wb.create_sheet(f"{pre} Tables"[:31])
            r = 1
            for t in tables:
                r = _xl_table(ts, r, t)
            _autowidth(ts)
        else:
            for t in tables:
                ts = wb.create_sheet(t["title"][:31].replace("/", "-"))
                _xl_table(ts, 1, t)
                ts.freeze_panes = "A3"
                _autowidth(ts)
    buf = io.BytesIO()
    wb.save(buf)
    buf.seek(0)
    name = analyses[0]["key"] if len(analyses) == 1 else "complete"
    return send_file(buf, as_attachment=True, download_name=f"analysis-{name}-{_stamp()}.xlsx",
                     mimetype="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet")


# ================================================================ PDF

def _short(s, n=28):
    s = str(s)
    return s if len(s) <= n else s[:n - 1] + "…"


def _axis_fmt(fmt):
    def f(v):
        if fmt == "pct":
            return f"{v:.0f}%"
        a = abs(v)
        if a >= 1_000_000:
            return f"{v / 1_000_000:.1f}M"
        if a >= 1_000:
            return f"{v / 1_000:.0f}K"
        return f"{v:,.0f}"
    return f


def _pdf_chart(ch, width=700, height=205):
    cats = [_short(c, 30) for c in ch["categories"]]
    n = len(ch["series"])
    if not cats or not n or not any(any(v for v in s["values"]) for s in ch["series"]):
        return None
    d = Drawing(width, height + 22)
    d.add(String(0, height + 8, ch["title"], fontName="Helvetica-Bold", fontSize=10.5, fillColor=BLUE))
    data = [[float(v or 0) for v in s["values"]] for s in ch["series"]]
    if ch["type"] == "hbar":
        rows = len(cats)
        h = min(height, max(60, rows * 20 + 20))
        c = HorizontalBarChart()
        c.x, c.y, c.width, c.height = 170, height - h, width - 260, h - 10
        c.data = [list(reversed(x)) for x in data]
        c.categoryAxis.categoryNames = list(reversed(cats))
        c.categoryAxis.labels.fontSize = 7.5
        c.categoryAxis.labels.boxAnchor = "e"
        c.valueAxis.labels.fontSize = 7.5
        c.valueAxis.labelTextFormat = _axis_fmt(ch["fmt"])
        c.valueAxis.valueMin = 0
        c.barLabelFormat = lambda v: fmt_value(v, ch["fmt"], "")
        c.barLabels.fontSize = 7
        c.barLabels.boxAnchor = "w"
        c.barLabels.dx = 3
        c.barSpacing = 2
        c.groupSpacing = 4
    else:
        c = HorizontalLineChart() if ch["type"] == "line" else VerticalBarChart()
        c.x, c.y, c.width, c.height = 55, 40, width - 75, height - 60
        c.data = data
        c.categoryAxis.categoryNames = cats
        step = max(1, len(cats) // 16)
        c.categoryAxis.labels.fontSize = 7
        if step > 1 or len(cats) > 10:
            c.categoryAxis.labels.angle = 45
            c.categoryAxis.labels.boxAnchor = "ne"
            c.categoryAxis.categoryNames = [x if i % step == 0 else "" for i, x in enumerate(cats)]
        c.valueAxis.labels.fontSize = 7.5
        c.valueAxis.labelTextFormat = _axis_fmt(ch["fmt"])
        c.valueAxis.valueMin = 0
        c.valueAxis.visibleGrid = True
        c.valueAxis.gridStrokeColor = colors.HexColor("#e2e6ea")
        if ch["type"] != "line":
            c.barSpacing = 1
            c.groupSpacing = 4
    for lab in (c.categoryAxis.labels, c.valueAxis.labels):
        lab.fontName = "Helvetica"
        lab.fillColor = colors.HexColor("#444f5a")
    if ch["type"] == "hbar":
        c.barLabels.fontName = "Helvetica"
        c.barLabels.fillColor = colors.HexColor("#1c2733")
    c.valueAxis.strokeColor = c.categoryAxis.strokeColor = colors.HexColor("#9aa4ae")
    for i in range(n):
        col = colors.HexColor(_series_color(i, n))
        if ch["type"] == "line":
            c.lines[i].strokeColor = col
            c.lines[i].strokeWidth = 2
        else:
            c.bars[i].fillColor = col
            c.bars[i].strokeColor = None
    d.add(c)
    if n > 1:
        lg = Legend()
        lg.x, lg.y = width - 10, height + 14
        lg.alignment = "right"
        lg.boxAnchor = "ne"
        lg.columnMaximum = 1
        lg.deltax = 90
        lg.fontSize = 8
        lg.fontName = "Helvetica"
        lg.colorNamePairs = [(colors.HexColor(_series_color(i, n)), _short(s["name"], 22)) for i, s in enumerate(ch["series"])]
        lg.dx = lg.dy = 8
        lg.variColumn = 1
        lg.dxTextSpace = 4
        d.add(lg)
    return d


def _kpi_grid(kpis, avail):
    styles = getSampleStyleSheet()
    lab = ParagraphStyle("KL", parent=styles["Normal"], fontSize=7.5, textColor=colors.HexColor("#6b7785"), leading=9)
    sub = ParagraphStyle("KS", parent=styles["Normal"], fontSize=7, textColor=colors.HexColor("#6b7785"), leading=8.5)
    cols = 4
    cells = []
    for k in kpis:
        val = ParagraphStyle("KV", parent=styles["Normal"], fontSize=13, leading=16, fontName="Helvetica-Bold",
                             textColor=colors.HexColor(TONE[k.get("tone", "")]))
        cells.append([Paragraph(_xml_escape(k["label"].upper()), lab),
                      Paragraph(_xml_escape(fmt_value(k["value"], k["fmt"])), val),
                      Paragraph(_xml_escape(k["sub"] or ""), sub)])
    rows = [cells[i:i + cols] for i in range(0, len(cells), cols)]
    while rows and len(rows[-1]) < cols:
        rows[-1].append("")
    t = Table(rows, colWidths=[avail / cols] * cols)
    t.setStyle(TableStyle([
        ("BOX", (0, 0), (-1, -1), 0.5, colors.HexColor("#e2e6ea")),
        ("INNERGRID", (0, 0), (-1, -1), 0.5, colors.HexColor("#e2e6ea")),
        ("BACKGROUND", (0, 0), (-1, -1), colors.HexColor("#f8fafb")),
        ("VALIGN", (0, 0), (-1, -1), "TOP"),
        ("TOPPADDING", (0, 0), (-1, -1), 6), ("BOTTOMPADDING", (0, 0), (-1, -1), 6),
    ]))
    return t


def pdf_analysis_response(analyses):
    buf = io.BytesIO()
    page = landscape(letter)
    avail = page[0] - 72
    doc = SimpleDocTemplate(buf, pagesize=page, topMargin=32, bottomMargin=32, leftMargin=36, rightMargin=36,
                            title=_doc_title(analyses), author="Great Unli Food Corp.")
    styles = getSampleStyleSheet()
    h1 = ParagraphStyle("AH1", parent=styles["Heading1"], textColor=BLUE, fontSize=16, spaceAfter=2)
    h3 = ParagraphStyle("AH3", parent=styles["Heading3"], textColor=BLUE, spaceBefore=8, spaceAfter=4)
    bullet = ParagraphStyle("AB", parent=styles["Normal"], fontSize=9, leading=12, leftIndent=10, bulletIndent=0)
    muted = ParagraphStyle("AM", parent=styles["Normal"], fontSize=8, textColor=colors.HexColor("#6b7785"))

    flow = _header_flowables(_doc_title(analyses), analyses[0]["subtitle"])
    if len(analyses) > 1:
        flow.append(Paragraph("Contents: " + " · ".join(_xml_escape(a["title"]) for a in analyses), muted))
        flow.append(Spacer(1, 6))
    for idx, a in enumerate(analyses):
        if idx:
            flow.append(PageBreak())
        if len(analyses) > 1:
            flow.append(Paragraph(_xml_escape(a["title"]), h1))
        flow.append(_kpi_grid(a["kpis"], avail))
        flow.append(Paragraph("Key findings", h3))
        for s in a["insights"]:
            flow.append(Paragraph(_xml_escape(s), bullet, bulletText="•"))
        for ch in a["charts"]:
            d = _pdf_chart(ch, width=avail)
            if d:
                flow.append(Spacer(1, 10))
                flow.append(KeepTogether([d]))
        for t in a["tables"]:
            flow.append(CondPageBreak(120))
            flow.append(Paragraph(_xml_escape(t["title"]), h3))
            if not t["rows"]:
                flow.append(Paragraph("No data for this period.", muted))
                continue
            rows = t["rows"]
            more = 0
            if len(rows) > MAX_PDF_ROWS:
                total = [r for r in rows if str(r[0]).upper() == "TOTAL"]
                more = len(rows) - len(total) - MAX_PDF_ROWS
                rows = rows[:MAX_PDF_ROWS] + total
            data = [t["headers"]] + [[_cell(v, f) for v, f in zip(r, t["fmts"])] for r in rows]
            right = {i for i, f in enumerate(t["fmts"]) if f in ("money", "pct", "days", "number")}
            flow.append(_grid_table(data, None, avail, font_size=7.5 if len(t["headers"]) > 9 else 8,
                                    right_cols=right, total_row=str(rows[-1][0]).upper() == "TOTAL"))
            if more:
                flow.append(Paragraph(f"…and {more} more row(s) — see the Excel export for the full list.", muted))
    doc.build(flow)
    buf.seek(0)
    name = analyses[0]["key"] if len(analyses) == 1 else "complete"
    return send_file(buf, as_attachment=True, download_name=f"analysis-{name}-{_stamp()}.pdf", mimetype="application/pdf")


# ================================================================ PowerPoint

def pptx_analysis_response(analyses):
    from pptx import Presentation
    from pptx.chart.data import CategoryChartData
    from pptx.dml.color import RGBColor
    from pptx.enum.chart import XL_CHART_TYPE, XL_LEGEND_POSITION, XL_LABEL_POSITION
    from pptx.enum.text import PP_ALIGN, MSO_ANCHOR
    from pptx.util import Emu, Inches, Pt

    def rgb(h):
        return RGBColor.from_string(h.lstrip("#"))

    prs = Presentation()
    prs.slide_width, prs.slide_height = Inches(13.333), Inches(7.5)
    blank = prs.slide_layouts[6]
    W, H = prs.slide_width, prs.slide_height

    def text(slide, x, y, w, h, s, size=14, bold=False, color="#1c2733", align=PP_ALIGN.LEFT, anchor=MSO_ANCHOR.TOP):
        tb = slide.shapes.add_textbox(x, y, w, h)
        tf = tb.text_frame
        tf.word_wrap = True
        tf.vertical_anchor = anchor
        tf.margin_left = tf.margin_right = Inches(0.05)
        p = tf.paragraphs[0]
        p.alignment = align
        r = p.add_run()
        r.text = s
        r.font.size, r.font.bold, r.font.color.rgb = Pt(size), bold, rgb(color)
        r.font.name = "Calibri"
        return tb

    def rect(slide, x, y, w, h, fill, line=None):
        from pptx.enum.shapes import MSO_SHAPE
        s = slide.shapes.add_shape(MSO_SHAPE.RECTANGLE, x, y, w, h)
        s.fill.solid()
        s.fill.fore_color.rgb = rgb(fill)
        if line:
            s.line.color.rgb = rgb(line)
            s.line.width = Pt(0.75)
        else:
            s.line.fill.background()
        s.shadow.inherit = False
        return s

    def header(slide, title, sub=None):
        rect(slide, 0, 0, W, Inches(0.95), NAVY)
        rect(slide, 0, Inches(0.95), W, Inches(0.06), "#1e9e5a")
        if os.path.exists(LOGO_PATH):
            slide.shapes.add_picture(LOGO_PATH, Inches(0.3), Inches(0.12), height=Inches(0.7))
        text(slide, Inches(1.2), Inches(0.12), Inches(9), Inches(0.5), title, 24, True, "#ffffff")
        if sub:
            text(slide, Inches(1.2), Inches(0.55), Inches(11), Inches(0.35), sub, 12, False, "#dbe6f0")
        text(slide, Inches(9.3), Inches(7.05), Inches(3.8), Inches(0.3), "Great Unli Food Corp. · Solane LPG",
             9, False, "#6b7785", PP_ALIGN.RIGHT)

    # Title slide
    s = prs.slides.add_slide(blank)
    rect(s, 0, 0, W, H, NAVY)
    rect(s, 0, Inches(5.1), W, Inches(0.08), "#1e9e5a")
    if os.path.exists(LOGO_PATH):
        s.shapes.add_picture(LOGO_PATH, Inches(0.8), Inches(1.0), height=Inches(1.6))
    text(s, Inches(0.8), Inches(2.8), Inches(11.5), Inches(1.0), _doc_title(analyses), 40, True, "#ffffff")
    text(s, Inches(0.8), Inches(3.8), Inches(11.5), Inches(0.5), analyses[0]["subtitle"], 18, False, "#dbe6f0")
    text(s, Inches(0.8), Inches(5.4), Inches(11.5), Inches(0.5), "GREAT UNLI FOOD CORP. — Solane LPG Distributor",
         16, True, "#ffffff")
    text(s, Inches(0.8), Inches(5.9), Inches(11.5), Inches(0.4),
         f"Prepared {datetime.now().strftime('%B %d, %Y')}", 12, False, "#dbe6f0")

    if len(analyses) > 1:  # agenda
        s = prs.slides.add_slide(blank)
        header(s, "Agenda", analyses[0]["subtitle"])
        for i, a in enumerate(analyses):
            y = Inches(1.5 + i * 1.2)
            rect(s, Inches(1), y, Inches(0.8), Inches(0.8), "#1e9e5a")
            text(s, Inches(1), y, Inches(0.8), Inches(0.8), str(i + 1), 28, True, "#ffffff", PP_ALIGN.CENTER, MSO_ANCHOR.MIDDLE)
            text(s, Inches(2.1), y, Inches(9), Inches(0.8), a["title"], 24, True, NAVY, anchor=MSO_ANCHOR.MIDDLE)

    for a in analyses:
        # KPI slide
        s = prs.slides.add_slide(blank)
        header(s, a["title"], a["subtitle"])
        kpis = a["kpis"][:8]
        cols = 4
        bw, bh, gap = Inches(2.95), Inches(1.55), Inches(0.18)
        x0, y0 = Inches(0.45), Inches(1.35)
        for i, k in enumerate(kpis):
            x = x0 + (bw + gap) * (i % cols)
            y = y0 + (bh + gap) * (i // cols)
            rect(s, x, y, bw, bh, "#f4f6f8", "#e2e6ea")
            rect(s, x, y, Inches(0.07), bh, TONE[k.get("tone", "")] if k.get("tone") else NAVY)
            text(s, x + Inches(0.15), y + Inches(0.08), bw - Inches(0.25), Inches(0.35), k["label"].upper(), 10, True, "#6b7785")
            val = fmt_value(k["value"], k["fmt"], "₱")
            text(s, x + Inches(0.15), y + Inches(0.4), bw - Inches(0.25), Inches(0.55), val,
                 20 if len(val) < 16 else 15, True, TONE[k.get("tone", "")])
            text(s, x + Inches(0.15), y + Inches(0.98), bw - Inches(0.25), Inches(0.5), (k["sub"] or "").replace("PHP ", "₱"),
                 9.5, False, "#6b7785")
        # Findings slide
        s = prs.slides.add_slide(blank)
        header(s, f"{a['title']} — Key findings", a["subtitle"])
        tb = s.shapes.add_textbox(Inches(0.7), Inches(1.4), Inches(12), Inches(5.5))
        tf = tb.text_frame
        tf.word_wrap = True
        for i, line in enumerate(a["insights"][:8]):
            p = tf.paragraphs[0] if i == 0 else tf.add_paragraph()
            p.space_after = Pt(10)
            r = p.add_run()
            r.text = "▪  " + line.replace("PHP ", "₱")
            r.font.size = Pt(17 if len(a["insights"]) <= 5 else 15)
            r.font.color.rgb = rgb("#1c2733")
        # Chart slides
        for ch in a["charts"]:
            if not ch["categories"] or not ch["series"] or not any(any(v for v in x["values"]) for x in ch["series"]):
                continue
            s = prs.slides.add_slide(blank)
            header(s, ch["title"], f"{a['title']} · {a['subtitle']}")
            cd = CategoryChartData()
            cd.categories = [_short(c, 40) for c in ch["categories"]]
            for se in ch["series"]:
                cd.add_series(se["name"], [float(v or 0) for v in se["values"]])
            kind = {"hbar": XL_CHART_TYPE.BAR_CLUSTERED, "line": XL_CHART_TYPE.LINE_MARKERS}.get(
                ch["type"], XL_CHART_TYPE.COLUMN_CLUSTERED)
            gf = s.shapes.add_chart(kind, Inches(0.5), Inches(1.25), Inches(12.3), Inches(5.7), cd)
            c = gf.chart
            c.font.size = Pt(11)
            c.font.name = "Calibri"
            n = len(ch["series"])
            c.has_legend = n > 1
            if n > 1:
                c.legend.position = XL_LEGEND_POSITION.TOP
                c.legend.include_in_layout = False
            numfmt = {"money": '#,##0', "pct": '0.0"%"', "number": '#,##0', "days": '0.0'}.get(ch["fmt"], "General")
            c.has_title = False  # the slide header carries the title
            c.value_axis.minimum_scale = 0
            c.value_axis.tick_labels.number_format = numfmt
            c.value_axis.tick_labels.number_format_is_linked = False
            c.value_axis.has_major_gridlines = ch["type"] != "hbar"
            if c.value_axis.has_major_gridlines:
                c.value_axis.major_gridlines.format.line.color.rgb = rgb("#e2e6ea")
            c.value_axis.format.line.fill.background()
            if ch["type"] == "hbar":
                c.category_axis.reverse_order = True  # biggest first
            plot = c.plots[0]
            if ch["type"] != "line":
                plot.gap_width = 60
                plot.overlap = -10 if n > 1 else 0
            for i, ser in enumerate(plot.series):
                col = rgb(_series_color(i, n))
                if ch["type"] == "line":
                    ser.format.line.color.rgb = col
                    ser.format.line.width = Pt(2.25)
                    ser.smooth = False
                    ser.marker.format.fill.solid()
                    ser.marker.format.fill.fore_color.rgb = col
                    ser.marker.size = 6
                else:
                    ser.format.fill.solid()
                    ser.format.fill.fore_color.rgb = col
            if ch["type"] == "hbar" or (ch["type"] == "column" and n == 1 and len(ch["categories"]) <= 12):
                plot.has_data_labels = True
                dl = plot.data_labels
                dl.number_format = numfmt
                dl.number_format_is_linked = False
                dl.font.size = Pt(10)
                dl.position = XL_LABEL_POSITION.OUTSIDE_END
        # Table slides (the first table of each analysis, top rows)
        for t in a["tables"][:2]:
            if not t["rows"]:
                continue
            rows = t["rows"]
            total = [r for r in rows if str(r[0]).upper() == "TOTAL"]
            body = [r for r in rows if str(r[0]).upper() != "TOTAL"][:MAX_PPT_ROWS] + total
            # Keep slides readable: at most 8 columns (drop SKU / account # style columns first).
            keep = list(range(len(t["headers"])))
            if len(keep) > 8:
                drop = [i for i, h in enumerate(t["headers"]) if h in ("SKU", "Account #", "Gross", "Discounts",
                                                                          "Avg price", "Terms (days)", "Category",
                                                                          "Units vs prev.")]
                keep = [i for i in keep if i not in drop][:8] if len(keep) - len(drop) >= 4 else keep[:8]
            s = prs.slides.add_slide(blank)
            more = len([r for r in rows if str(r[0]).upper() != "TOTAL"]) - MAX_PPT_ROWS
            header(s, t["title"], f"{a['title']} · {a['subtitle']}" + (f" · top {MAX_PPT_ROWS} shown" if more > 0 else ""))
            nr, nc = len(body) + 1, len(keep)
            row_h = min(Inches(0.42), int((H - Inches(1.9)) / nr))
            gt = s.shapes.add_table(nr, nc, Inches(0.45), Inches(1.3), W - Inches(0.9), Emu(row_h * nr)).table
            for j, ci in enumerate(keep):
                cell = gt.cell(0, j)
                cell.text = t["headers"][ci]
                cell.fill.solid()
                cell.fill.fore_color.rgb = rgb(NAVY)
                para = cell.text_frame.paragraphs[0]
                para.font.size, para.font.bold, para.font.color.rgb = Pt(11), True, rgb("#ffffff")
            for i, r in enumerate(body, start=1):
                is_total = str(r[0]).upper() == "TOTAL"
                for j, ci in enumerate(keep):
                    cell = gt.cell(i, j)
                    f = t["fmts"][ci]
                    cell.text = "TOTAL" if (is_total and j == 0) else _cell(r[ci], f)
                    cell.fill.solid()
                    cell.fill.fore_color.rgb = rgb("#e8f5ee" if is_total else ("#ffffff" if i % 2 else "#f4f6f8"))
                    para = cell.text_frame.paragraphs[0]
                    para.font.size = Pt(10.5)
                    para.font.bold = is_total
                    para.font.color.rgb = rgb("#1c2733")
                    if f in ("money", "pct", "days", "number"):
                        para.alignment = PP_ALIGN.RIGHT
                    cell.margin_top = cell.margin_bottom = Inches(0.03)

    # Closing slide
    s = prs.slides.add_slide(blank)
    rect(s, 0, 0, W, H, NAVY)
    text(s, Inches(0.8), Inches(3.0), Inches(11.7), Inches(1), "Thank you", 40, True, "#ffffff", PP_ALIGN.CENTER)
    text(s, Inches(0.8), Inches(4.0), Inches(11.7), Inches(0.5), "Great Unli Food Corp. — Solane LPG Distributor",
         16, False, "#dbe6f0", PP_ALIGN.CENTER)

    buf = io.BytesIO()
    prs.save(buf)
    buf.seek(0)
    name = analyses[0]["key"] if len(analyses) == 1 else "complete"
    return send_file(buf, as_attachment=True, download_name=f"analysis-{name}-{_stamp()}.pptx",
                     mimetype="application/vnd.openxmlformats-officedocument.presentationml.presentation")
