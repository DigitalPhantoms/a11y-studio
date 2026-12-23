# Writes grouped-headings.xlsx, the fixture for tests/unit/spreadsheet-import.test.ts:
#   python tests/fixtures/spreadsheets/make-grouped-headings.py tests/fixtures/spreadsheets/grouped-headings.xlsx
import sys, zipfile
out = sys.argv[1]
def c(ref, v):
    if isinstance(v, (int, float)):
        return f'<c r="{ref}"><v>{v}</v></c>'
    return f'<c r="{ref}" t="inlineStr"><is><t>{v}</t></is></c>'
rows = {
 1: [("A1","Sales 2025")],
 2: [("A2","Region"),("B2","Q1"),("E2","Q2")],
 3: [("B3","Jan"),("C3","Feb"),("D3","Mar"),("E3","Apr"),("F3","May")],
 4: [("A4","North"),("B4",1),("C4",2),("D4",3),("E4",4),("F4",5)],
 5: [("A5","South"),("B5",6),("C5",7),("D5",8),("E5",9),("F5",10)],
 6: [("B6",11),("C6",12),("D6",13),("E6",14),("F6",15)],
}
sheet = ('<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
 '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>'
 + "".join(f'<row r="{r}">' + "".join(c(ref,v) for ref,v in cells) + '</row>' for r,cells in rows.items())
 + '</sheetData><mergeCells count="5"><mergeCell ref="A1:F1"/><mergeCell ref="A2:A3"/>'
 '<mergeCell ref="B2:D2"/><mergeCell ref="E2:F2"/><mergeCell ref="A5:A6"/></mergeCells></worksheet>')
workbook = ('<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
 '<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" '
 'xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">'
 '<sheets><sheet name="Quarterly" sheetId="1" r:id="rId1"/></sheets></workbook>')
rels = ('<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
 '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
 '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/>'
 '</Relationships>')
types = ('<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
 '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">'
 '<Default Extension="xml" ContentType="application/xml"/>'
 '<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>'
 '<Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>'
 '</Types>')
with zipfile.ZipFile(out, "w", zipfile.ZIP_DEFLATED) as z:
    z.writestr("[Content_Types].xml", types)
    z.writestr("xl/workbook.xml", workbook)
    z.writestr("xl/_rels/workbook.xml.rels", rels)
    z.writestr("xl/worksheets/sheet1.xml", sheet)
