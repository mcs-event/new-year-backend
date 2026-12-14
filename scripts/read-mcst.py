"""Read the selected roster worksheet and emit the fields used by the portal."""
import json
import sys
import unicodedata
from datetime import date, datetime

from openpyxl import load_workbook


def employee_name(row):
    return " ".join(" ".join(str(value).split()) for value in row[1:3])


def name_key(row):
    name = unicodedata.normalize("NFKC", employee_name(row)).casefold()
    return "".join(character for character in name if character.isalnum())


def date_string(value):
    if isinstance(value, datetime):
        return value.date().isoformat()
    if isinstance(value, date):
        return value.isoformat()
    if value:
        return date(*(int(part) for part in value.strip().split("-"))).isoformat()
    return None


def read_combined(workbook, sheet):
    is_em = sheet == "EM"
    detail_sheet = "EM ажилтнуудын мэдээлэл" if is_em else "TPI ажилтнуудын мэдээлэл"
    base = {}
    for row in workbook[sheet].iter_rows(min_row=3, max_col=4, values_only=True):
        number, last_name, first_name, position = row
        if type(number) is not int or not last_name or not first_name:
            continue
        key = name_key(row)
        if key in base and base[key][3] != position:
            raise ValueError(f"Conflicting position for {sheet} roster number {number}")
        base.setdefault(key, row)

    details = {}
    for row in workbook[detail_sheet].iter_rows(min_row=2, values_only=True):
        if type(row[0]) is not int or not row[1] or not row[2]:
            continue
        key = name_key(row)
        if key in details or key not in base:
            raise ValueError(f"Unmatched or duplicate {sheet} detail row {row[0]}")
        details[key] = row

    for key, row in base.items():
        detail = details.get(key)
        email = detail[7 if is_em else 6] if detail else None
        yield {
            "employeeNo": row[0],
            "name": employee_name(row),
            "email": email.strip().removesuffix("/") if email else None,
            "birthDay": date_string(detail[4]) if detail and is_em else None,
            "hiredOn": date_string(detail[6 if is_em else 5]) if detail else None,
            "department": "",
            "position": row[3].strip(),
        }


def roster_date(value):
    # JavaScript-аар хадгалсан нүд: "Fri Apr 03 1992 09:00:00 GMT+0900 (...)"
    if isinstance(value, str) and " GMT" in value:
        return datetime.strptime(value[4:15], "%b %d %Y").date().isoformat()
    return date_string(value)


def read_eschool(workbook):
    rows = workbook["Ажилтнууд"].values
    # Дээр нь компанийн нэртэй гарчиг, хоосон мөр байгаа: "№"-ээр эхэлсэн мөр нь толгой
    header = next(row for row in rows if row[0] == "№")
    columns = {name: index for index, name in enumerate(header) if name}
    for row in rows:
        def cell(name):
            return row[columns[name]]

        if type(cell("№")) is not int:
            continue
        email = cell("E-mail хаяг")
        yield {
            "employeeNo": cell("№"),
            "name": f'{cell("Эцэг/эхийн нэр").strip()} {cell("Ажилтны нэр").strip()}',
            "email": email.strip().removesuffix("/") if email else None,
            "birthDay": roster_date(cell("Төрсөн он сар өдөр")),
            "hiredOn": roster_date(cell("Ажилд орсон огноо")),
            "department": "",
            "position": cell("Албан тушаал").strip(),
        }


LATIN = {
    "а": "a", "б": "b", "в": "v", "г": "g", "д": "d", "е": "ye", "ё": "yo", "ж": "j",
    "з": "z", "и": "i", "й": "i", "к": "k", "л": "l", "м": "m", "н": "n", "о": "o",
    "ө": "u", "п": "p", "р": "r", "с": "s", "т": "t", "у": "u", "ү": "u", "ф": "f",
    "х": "kh", "ц": "ts", "ч": "ch", "ш": "sh", "щ": "sh", "ъ": "", "ы": "y", "ь": "i",
    "э": "e", "ю": "yu", "я": "ya",
}


def aa_email(first_name):
    # AA-д имэйл байхгүй: нэрийг латинаар бичээд @artiors.mn (жишээ нь nyamdavaa@artiors.mn)
    return "".join(LATIN[letter] for letter in first_name.lower()) + "@artiors.mn"


def birthday_from_register(register):
    # Регистрийн дугаар: 2 үсэг + YYMMDD..., 2000 оноос хойш төрсөн бол сар дээр 20 нэмэгддэг
    year, month, day = (int(register[i:i + 2]) for i in (2, 4, 6))
    century = 2000 if month > 20 else 1900
    return date(century + year, month % 20, day).isoformat()


def aa_hired(value):
    if isinstance(value, (date, datetime)):
        return date_string(value)
    # "5/2/23" (сар/өдөр/жил), эсвэл "2022/4/1 FP,\n2023/9/26 AA": AA-д орсон огноог авна
    parts = [part.strip(" ,") for part in str(value).split("\n")]
    text = next((part for part in parts if part.endswith(" AA")), parts[-1]).removesuffix(" AA")
    first, second, third = (int(part) for part in text.split("/"))
    if first > 999:
        return date(first, second, third).isoformat()
    return date(2000 + third, first, second).isoformat()


def read_aa(workbook):
    rows = workbook["AA"].values
    next(rows)  # Толгой: овог, нэр, Position, РД, Ажилд орсон огноо
    employee_no = 0
    for last_name, first_name, position, register, hired, *_ in rows:
        if not first_name:
            continue
        employee_no += 1
        first_name = first_name.strip()
        yield {
            "employeeNo": employee_no,
            "name": f"{last_name.strip()} {first_name}" if last_name else first_name,
            "email": aa_email(first_name),
            "birthDay": birthday_from_register(register.strip()) if register else None,
            "hiredOn": aa_hired(hired),
            "department": "",
            "position": " ".join((position or "").split()),
        }


def read(path, sheet):
    workbook = load_workbook(path, read_only=True, data_only=True)
    try:
        if sheet in ("TPPI", "EM"):
            yield from read_combined(workbook, sheet)
            return
        if sheet == "ESCHOOL":
            yield from read_eschool(workbook)
            return
        if sheet == "AA":
            yield from read_aa(workbook)
            return
        rows = workbook[sheet].values
        columns = {name: index for index, name in enumerate(next(rows)) if name}
        for row in rows:
            def cell(name):
                return row[columns[name]]

            if not cell("№") and not cell("Нэр"):
                continue
            email = cell("И-мэйл хаяг")
            yield {
                "employeeNo": cell("№"),
                "name": f'{cell("Овог").strip()} {cell("Нэр").strip()}',
                "email": email.strip().removesuffix("/") if email else None,
                "birthDay": cell("Төрсөн огноо"),
                "hiredOn": cell("Ажилд орсон огноо"),
                "department": cell("Салбар нэгж").strip(),
                "position": cell("Албан тушаал").strip(),
            }
    finally:
        workbook.close()


print(json.dumps(list(read(sys.argv[1], sys.argv[2] if len(sys.argv) > 2 else "MCST")), ensure_ascii=False))
