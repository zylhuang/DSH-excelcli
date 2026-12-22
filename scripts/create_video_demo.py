"""Create the blank conditional-formatting workbook for the live demo recording.

The data cells start empty. The agent fills values only; Excel applies the
conditional fills (revenue heatmap, vs-target scale, and status colors) and
recalculates the existing formulas itself.
"""

from pathlib import Path

from openpyxl import Workbook
from openpyxl.formatting.rule import CellIsRule, ColorScaleRule
from openpyxl.styles import Alignment, Border, Font, PatternFill, Side
from openpyxl.workbook.properties import CalcProperties


NAVY = "0F172A"
TEAL = "0F766E"
BLUE = "1E40AF"
SLATE = "334155"
GRID = "CBD5E1"

thin = Side(style="thin", color=GRID)
border = Border(left=thin, right=thin, top=thin, bottom=thin)


def fill(color: str) -> PatternFill:
    return PatternFill("solid", fgColor=color)


def style_range(sheet, address: str, *, color: str | None = None, font=None, alignment=None, border_style=None):
    cells = sheet[address]
    if not isinstance(cells, tuple):
        cells = ((cells,),)
    elif cells and not isinstance(cells[0], tuple):
        cells = (cells,)
    for row in cells:
        for cell in row:
            if color is not None:
                cell.fill = fill(color)
            if font is not None:
                cell.font = font
            if alignment is not None:
                cell.alignment = alignment
            if border_style is not None:
                cell.border = border_style


def build(path: Path) -> None:
    wb = Workbook()
    ws = wb.active
    ws.title = "Pulse"
    ws.sheet_view.showGridLines = False
    ws.sheet_view.zoomScale = 88
    ws.sheet_format.defaultRowHeight = 22

    for col, width in {"A": 17, "B": 13, "C": 13, "D": 13, "E": 13, "F": 13, "G": 14, "H": 13}.items():
        ws.column_dimensions[col].width = width

    ws.merge_cells("A1:H2")
    ws["A1"] = "Q4 REGIONAL SALES"
    style_range(
        ws, "A1:H2", color=NAVY,
        font=Font(name="Segoe UI", size=30, bold=True, color="FFFFFF"),
        alignment=Alignment(horizontal="left", vertical="center", indent=1),
    )

    ws.merge_cells("A3:H3")
    ws["A3"] = "2026 Q4  ·  monthly revenue, growth, targets and completion"
    style_range(
        ws, "A3:H3", color=TEAL,
        font=Font(name="Segoe UI", size=12, bold=True, color="CCFBF1"),
        alignment=Alignment(horizontal="left", vertical="center", indent=1),
    )

    ws.row_dimensions[1].height = 34
    ws.row_dimensions[2].height = 34
    ws.row_dimensions[3].height = 27
    ws.row_dimensions[4].height = 9
    ws.row_dimensions[5].height = 34
    for row in range(6, 12):
        ws.row_dimensions[row].height = 36
    ws.row_dimensions[12].height = 10
    ws.row_dimensions[13].height = 36
    ws.row_dimensions[14].height = 10
    ws.row_dimensions[15].height = 29
    ws.row_dimensions[16].height = 48

    headers = ["REGION", "OCT", "NOV", "DEC", "GROWTH", "TARGET", "STATUS", "VS TARGET"]
    for col, text in enumerate(headers, start=1):
        cell = ws.cell(row=5, column=col, value=text)
        cell.fill = fill(BLUE)
        cell.font = Font(name="Segoe UI", size=13, bold=True, color="FFFFFF")
        cell.alignment = Alignment(horizontal="center", vertical="center")
        cell.border = border

    regions = ["华东", "华北", "华南", "西南", "西北", "东北"]
    for offset, region in enumerate(regions):
        row = 6 + offset
        ws.cell(row=row, column=1, value=region)
        ws.cell(row=row, column=5, value=f'=IF(OR(B{row}="",D{row}=""),"",IFERROR((D{row}-B{row})/B{row},""))')
        ws.cell(row=row, column=8, value=f'=IF(OR(D{row}="",F{row}=""),"",IFERROR(D{row}/F{row},""))')

        style_range(
            ws, f"A{row}:H{row}", color="FFFFFF",
            font=Font(name="Segoe UI", size=14, color="1E293B"),
            alignment=Alignment(horizontal="center", vertical="center"),
            border_style=border,
        )
        ws.cell(row=row, column=1).fill = fill("E0F2FE")
        ws.cell(row=row, column=1).font = Font(name="Segoe UI", size=15, bold=True, color="0C4A6E")
        ws.cell(row=row, column=5).number_format = "0%"
        ws.cell(row=row, column=8).number_format = "0%"

    # The only dynamic fills: conditional formatting on value cells. The data
    # area is blank at this point and will color itself as values arrive.
    ws.conditional_formatting.add(
        "B6:D11",
        ColorScaleRule(
            start_type="min", start_color="F8696B",
            mid_type="percentile", mid_value=50, mid_color="FFEB84",
            end_type="max", end_color="63BE7B",
        ),
    )
    ws.conditional_formatting.add(
        "H6:H11",
        ColorScaleRule(
            start_type="num", start_value=0.8, start_color="F8696B",
            mid_type="num", mid_value=1.0, mid_color="FFEB84",
            end_type="num", end_value=1.2, end_color="63BE7B",
        ),
    )
    ws.conditional_formatting.add(
        "G6:G11",
        CellIsRule(
            operator="equal", formula=['"DONE"'],
            fill=PatternFill(start_color="C6EFCE", end_color="C6EFCE", fill_type="solid"),
            font=Font(color="006100", bold=True),
        ),
    )
    ws.conditional_formatting.add(
        "G6:G11",
        CellIsRule(
            operator="equal", formula=['"PENDING"'],
            fill=PatternFill(start_color="FFEB9C", end_color="FFEB9C", fill_type="solid"),
            font=Font(color="9C6500", bold=True),
        ),
    )

    ws["A13"] = "TOTAL"
    ws["B13"] = '=IF(COUNT(B6:B11)=0,"",SUM(B6:B11))'
    ws["C13"] = '=IF(COUNT(C6:C11)=0,"",SUM(C6:C11))'
    ws["D13"] = '=IF(COUNT(D6:D11)=0,"",SUM(D6:D11))'
    ws["E13"] = '=IF(OR(B13="",D13=""),"",IFERROR((D13-B13)/B13,""))'
    ws["F13"] = '=IF(COUNT(F6:F11)=0,"",SUM(F6:F11))'
    ws["G13"] = '=IF(COUNTA(G6:G11)=0,"",COUNTIF(G6:G11,"DONE")&" / "&COUNTA(G6:G11))'
    ws["H13"] = '=IF(OR(D13="",F13=""),"",IFERROR(D13/F13,""))'
    style_range(
        ws, "A13:H13", color="CCFBF1",
        font=Font(name="Segoe UI", size=14, bold=True, color="134E4A"),
        alignment=Alignment(horizontal="center", vertical="center"),
        border_style=border,
    )
    ws["A13"].fill = fill(TEAL)
    ws["A13"].font = Font(name="Segoe UI", size=14, bold=True, color="FFFFFF")
    ws["E13"].number_format = "0%"
    ws["H13"].number_format = "0%"

    cards = [
        ("A", "B", "TOTAL REVENUE", '=IF(D13="","",D13)', "0"),
        ("C", "D", "TOP REGION", '=IF(COUNT(D6:D11)=0,"",INDEX($A$6:$A$11,MATCH(MAX($D$6:$D$11),$D$6:$D$11,0)))', None),
        ("E", "F", "TARGET", '=IF(F13="","",F13)', "0"),
        ("G", "H", "DONE", '=IF(COUNTA(G6:G11)=0,"",COUNTIF(G6:G11,"DONE")&" / "&COUNTA(G6:G11))', None),
    ]
    for left, right, label, formula, number_format in cards:
        ws.merge_cells(f"{left}15:{right}15")
        ws.merge_cells(f"{left}16:{right}16")
        label_cell = ws[f"{left}15"]
        label_cell.value = label
        label_cell.fill = fill(SLATE)
        label_cell.font = Font(name="Segoe UI", size=11, bold=True, color="E2E8F0")
        label_cell.alignment = Alignment(horizontal="center", vertical="center")
        label_cell.border = border
        value_cell = ws[f"{left}16"]
        value_cell.value = formula
        value_cell.fill = fill("E2E8F0")
        value_cell.font = Font(name="Segoe UI", size=22, bold=True, color="0F172A")
        value_cell.alignment = Alignment(horizontal="center", vertical="center")
        value_cell.border = border
        if number_format is not None:
            value_cell.number_format = number_format

    wb.calculation = CalcProperties(fullCalcOnLoad=True)
    wb.properties.creator = "dsh-excelcli"
    wb.properties.title = "Q4 Regional Sales — conditional formatting demo"

    path.parent.mkdir(parents=True, exist_ok=True)
    wb.save(path)
    wb.close()


if __name__ == "__main__":
    build(Path(__file__).resolve().parents[1] / "examples" / "live-pulse-demo.xlsx")
