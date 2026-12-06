"""Render the three core-job statements from the hand-computed truth file.

The pages are the same reportlab layout the synthetic corpus uses. Every
closing is checked against the truth file before a page is written, so a
statement that does not reconcile is not emitted.
"""

from __future__ import annotations

import importlib.util
import sys
from decimal import Decimal
from pathlib import Path

_SCRIPTS = Path(__file__).resolve().parent
if str(_SCRIPTS) not in sys.path:
    sys.path.insert(0, str(_SCRIPTS))

from core_job_grade import arithmetic_problems


ROOT = Path(__file__).resolve().parents[1]
HOLDER = "ROWAN E VANCE"
ADDRESS = ["1400 ASTER ROW APT 3B", "CEDAR PARK TX 78613"]


def write_statements(truth: dict, directory: Path) -> list[Path]:
    problems = arithmetic_problems(truth)
    if problems:
        raise ValueError("refusing to render: " + "; ".join(problems))
    page = _corpus()
    directory.mkdir(parents=True, exist_ok=True)
    written = []
    for account in truth["accounts"]:
        path = directory / account["filename"]
        if account["role"] == "card":
            _render_card(page, path, account, truth)
        else:
            _render_bank(page, path, account, truth)
        written.append(path)
    return written


def _corpus():
    name = "orionviva_make_corpus"
    path = ROOT / "bench" / "synthetic" / "make_corpus.py"
    spec = importlib.util.spec_from_file_location(name, path)
    module = importlib.util.module_from_spec(spec)
    # Dataclass annotations look the module up while the class body runs.
    sys.modules[name] = module
    spec.loader.exec_module(module)
    return module


def _render_bank(page, path: Path, account: dict, truth: dict) -> None:
    title = "CHECKING STATEMENT" if account["role"] == "checking" else "SAVINGS STATEMENT"
    sheet = page.Page(path, f"{account['institution']} {title}")
    start, end = truth["period"]
    sheet.hdr(account["institution"].upper(),
              f"{account['name']} · {title}")
    sheet.block([
        HOLDER, *ADDRESS, "",
        f"Account Number   {account['number']}",
        f"Source account reference   {account['last4']}",
        f"Statement Period   {page.us(start)} – {page.us(end)}",
        "This statement is a synthetic test document. No real account exists.",
    ])
    sheet.kv([
        ("Beginning Balance", page.money(Decimal(account["opening"]))),
        ("Ending Balance", page.money(Decimal(account["closing"]))),
    ], bold_last=True)
    _detail(page, sheet, account)
    sheet.block([
        "A transfer to or from another account you hold is not new money.",
        "Member FDIC. This statement is a synthetic test document.",
    ], size=8, gap=11)
    sheet.save()


def _render_card(page, path: Path, account: dict, truth: dict) -> None:
    start, end = truth["period"]
    sheet = page.Page(path, "Meridian Signature Card statement")
    sheet.hdr("MERIDIAN", f"{account['name']} · CREDIT CARD STATEMENT")
    sheet.block([
        HOLDER, *ADDRESS, "",
        f"Account Number   {account['number']}",
        f"Source account reference   {account['last4']}",
        f"Statement Period   {page.us(start)} – {page.us(end)}",
        f"Statement Closing Date   {page.us(end)}",
        "A balance shown as a positive figure is an amount you owe.",
        "This statement is a synthetic test document. No real account exists.",
    ])
    sheet.kv([
        ("Previous Balance", page.money(Decimal(account["opening"]))),
        ("New Balance", page.money(Decimal(account["closing"]))),
    ], bold_last=True)
    _detail(page, sheet, account)
    sheet.block([
        "A payment from your own checking account reduces what you owe.",
        "It is not a new asset.",
    ], size=8, gap=11)
    sheet.save()


def _detail(page, sheet, account: dict) -> None:
    sheet.section("TRANSACTION DETAIL")
    sheet.row([("Date", 0.75, "l"), ("Description", 1.7, "l"),
               ("Amount", 6.3, "r"), ("Balance", 7.75, "r")], bold=True)
    running = Decimal(account["opening"])
    for line in account["lines"]:
        delta = Decimal(line["delta"])
        running += delta
        sheet.row([
            (page.us(line["date"]), 0.75, "l"),
            (line["description"], 1.7, "l"),
            (page.money(delta), 6.3, "r"),
            (page.money(running), 7.75, "r"),
        ])
    sheet.row([
        ("", 0.75, "l"), ("Ending Balance", 1.7, "l"),
        ("", 6.3, "r"), (page.money(Decimal(account["closing"])), 7.75, "r"),
    ], bold=True)
