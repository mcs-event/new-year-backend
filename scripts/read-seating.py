"""Read the 2026 seating map, checking the names against its company totals."""
from collections import Counter
import json
import sys
from openpyxl import load_workbook

sheet = load_workbook(sys.argv[1], data_only=True)["Ширээний зураглал"]
tables = []
counts = Counter()
seen = set()
for n in range(1, 20):
    row, col = 4 + (n-1)//4 * 15, 2 + (n-1)%4 * 3
    if sheet.cell(row, col).value != f"ШИРЭЭ {n}":
        raise ValueError(f"Unexpected table at {row}, {col}")
    guests = []
    for i in range(row+2, row+14):
        name, company = (sheet.cell(i, c).value for c in (col, col+1))
        if not name and not company:
            continue
        key = (name.strip().casefold(), company.strip().casefold())
        if not all(key) or key in seen:
            raise ValueError(f"Missing or duplicate guest at {i}, {col}")
        seen.add(key)
        counts[key[1]] += 1
        guests.append(dict(name=name.strip(), company=company.strip()))
    tables.append(dict(number=n, guests=guests))
expected = {str(sheet.cell(i, 2).value).strip().casefold(): sheet.cell(i, 3).value for i in range(79, 87)}
if counts != expected or len(seen) != sheet["C87"].value:
    raise ValueError(f"Company totals differ: {counts} / {expected}")
print(json.dumps(tables, ensure_ascii=False))
