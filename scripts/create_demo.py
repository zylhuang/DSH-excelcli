"""Create the clean demo workbook used by the live verification."""

from pathlib import Path

from openpyxl import Workbook
from openpyxl.styles import Alignment, Font, PatternFill
from openpyxl.worksheet.table import Table, TableStyleInfo


def build(path: Path) -> None:
    workbook = Workbook()
    sheet = workbook.active
    sheet.title = "Sales"

    rows = [
        ("Month", "Product", "Region", "Units", "Unit Price", "Revenue"),
        ("2026-10", "龙井", "华东", 12, 88, "=D2*E2"),
        ("2026-10", "咖啡豆", "华北", 8, 126, "=D3*E3"),
        ("2026-11", "绿茶", "华南", 20, 45, "=D4*E4"),
        ("2026-11", "龙井", "华北", 15, 88, "=D5*E5"),
        ("2026-12", "咖啡豆", "华东", 10, 126, "=D6*E6"),
    ]
    for row in rows:
        sheet.append(row)

    sheet["A8"] = "Total"
    sheet["D8"] = "=SUM(D2:D6)"
    sheet["F8"] = "=SUM(F2:F6)"

    header_fill = PatternFill("solid", fgColor="0B765F")
    for cell in sheet[1]:
        cell.font = Font(color="FFFFFF", bold=True)
        cell.fill = header_fill
        cell.alignment = Alignment(horizontal="center")

    for row in range(2, 9):
        sheet.cell(row=row, column=5).number_format = '"¥"#,##0.00'
        sheet.cell(row=row, column=6).number_format = '"¥"#,##0.00'

    sheet.column_dimensions["A"].width = 11
    sheet.column_dimensions["B"].width = 12
    sheet.column_dimensions["C"].width = 10
    sheet.column_dimensions["D"].width = 9
    sheet.column_dimensions["E"].width = 12
    sheet.column_dimensions["F"].width = 13
    sheet.freeze_panes = "A2"

    table = Table(displayName="SalesData", ref="A1:F6")
    table.tableStyleInfo = TableStyleInfo(
        name="TableStyleMedium4",
        showFirstColumn=False,
        showLastColumn=False,
        showRowStripes=True,
        showColumnStripes=False,
    )
    sheet.add_table(table)

    path.parent.mkdir(parents=True, exist_ok=True)
    workbook.save(path)
    workbook.close()


if __name__ == "__main__":
    build(Path(__file__).resolve().parents[1] / "examples" / "live-demo.xlsx")
