#!/usr/bin/env python3
"""
Turn Students.xlsx into src/data/historic-students.json for the Sales Hub.

Only fingerprints (SHA-256 of email, phone and full name), the course, and the
start date are written. The spreadsheet itself is never copied into the public
repo.

Usage:
  npm run prepare:historic
  STUDENTS_XLSX=/path/to/Students.xlsx npm run prepare:historic
"""
from __future__ import annotations

import hashlib
import json
import os
import re
import sys
from datetime import datetime, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / "src" / "data" / "historic-students.json"
DEFAULT_XLSX = Path.home() / "Downloads" / "Last_3_years_Mapped_Cleaned.xlsx"


def sha256(text: str) -> str:
    return hashlib.sha256(text.encode("utf-8")).hexdigest()


def norm_email(value) -> str:
    return str(value or "").strip().lower()


def norm_name(value) -> str:
    return re.sub(r"[^a-z0-9]+", "", str(value or "").lower())


def norm_phone(value) -> str:
    digits = re.sub(r"\D+", "", str(value or ""))
    if digits.startswith("44") and len(digits) >= 11:
        digits = digits[2:]
    if digits.startswith("0") and len(digits) >= 10:
        digits = digits[1:]
    return digits


def course_of(value) -> str:
    text = str(value or "").strip()
    return "" if not text or text.upper() == "N/A" else text


def start_date_of(value) -> str:
    if value is None or value == "":
        return ""
    if hasattr(value, "strftime"):
        return value.strftime("%Y-%m-%d")
    text = str(value).strip()
    if not text:
        return ""
    # openpyxl may already have given a date; otherwise keep a YYYY-MM-DD prefix.
    match = re.match(r"^(\d{4}-\d{2}-\d{2})", text)
    return match.group(1) if match else text


def main() -> int:
    source = Path(os.environ.get("STUDENTS_XLSX", DEFAULT_XLSX))
    if not source.is_file():
        print(f"No spreadsheet at {source}", file=sys.stderr)
        print("Put Students.xlsx in Downloads, or set STUDENTS_XLSX.", file=sys.stderr)
        return 1

    try:
        import openpyxl
    except ImportError:
        print("Installing openpyxl…", file=sys.stderr)
        import subprocess

        subprocess.check_call([sys.executable, "-m", "pip", "install", "-q", "openpyxl"])
        import openpyxl

    wb = openpyxl.load_workbook(source, read_only=True, data_only=True)
    ws = wb.active
    rows = list(ws.iter_rows(values_only=True))
    if not rows:
        print("The spreadsheet is empty.", file=sys.stderr)
        return 1

    header = [str(cell or "").strip() for cell in rows[0]]

    def col(*names: str) -> int:
        wanted = {name.lower().strip() for name in names}
        for index, title in enumerate(header):
            if title.lower().strip() in wanted:
                return index
        raise SystemExit(f"Missing column. Need one of {names}. Found: {header}")

    def course_col() -> int:
        # Use the mapped "Course" column only. Never the original/code column.
        for index, title in enumerate(header):
            cleaned = title.lower().strip()
            if cleaned == "course":
                return index
        raise SystemExit(f'Missing the "Course" column. Found: {header}')

    i_name, i_email, i_phone, i_course = col("Full Name"), col("Email"), col("Phone"), course_col()
    try:
        i_start = col("Start Date", "Start date", "Course Start Date")
    except SystemExit:
        i_start = -1
    print(f'Using course column: {header[i_course]!r} (ignoring any original-course column)')
    if i_start >= 0:
        print(f"Using start date column: {header[i_start]!r}")
    students = []
    for row in rows[1:]:
        if not row or not any(cell not in (None, "") for cell in row):
            continue
        email = norm_email(row[i_email] if i_email < len(row) else "")
        phone = norm_phone(row[i_phone] if i_phone < len(row) else "")
        name = norm_name(row[i_name] if i_name < len(row) else "")
        if not (email or phone or name):
            continue
        entry = {
            "emailHash": sha256(email) if email else "",
            "phoneHash": sha256(phone) if phone else "",
            "nameHash": sha256(name) if name else "",
            "course": course_of(row[i_course] if i_course < len(row) else ""),
        }
        if i_start >= 0:
            started = start_date_of(row[i_start] if i_start < len(row) else "")
            if started:
                entry["startDate"] = started
        students.append(entry)

    payload = {
        "generatedAt": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
        "source": source.name,
        "students": students,
    }
    OUT.parent.mkdir(parents=True, exist_ok=True)
    OUT.write_text(json.dumps(payload, indent=2) + "\n")
    print(f"Wrote {len(students)} historic students to {OUT.relative_to(ROOT)}")
    print("Personal details are not included; only fingerprints, courses and start dates.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
