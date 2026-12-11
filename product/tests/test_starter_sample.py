"""The six-month starter pack posts without a model and keeps the savings gap."""
from __future__ import annotations

import importlib.util
import json
from decimal import Decimal
from pathlib import Path

from viva.ledger.networth import net_worth
from viva.sample.instances import PASSPHRASE
from viva.sample.starter import FRAME, REFERENCE_DAY, TOTAL_DOCUMENTS, ingest, load_pack
from viva.sample.starter_selection import DENYLIST, select_documents, withheld_savings
from viva.vault import Vault

ROOT = Path(__file__).resolve().parents[2]
PACK = ROOT / "product" / "viva" / "sample_data" / "starter-h1-2021-v1"
JUNE = "2021-06-30"
MAY = "2021-05-31"
CHECKING = Decimal("115501.70")
OWED = Decimal("442.00")
SAVINGS = Decimal("132750.00")
PAYCHECK = Decimal("12450.00")
NET = CHECKING + SAVINGS - OWED


def _ledger():
    path = ROOT / "scripts" / "generate_synthetic_life_5y.py"
    spec = importlib.util.spec_from_file_location("synthetic_life_5y", path)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module.build_life()


def _pages(data):
    import pypdfium2 as pdfium
    document = pdfium.PdfDocument(data)
    try:
        pages = []
        for number in range(len(document)):
            page = document[number]
            try:
                text = page.get_textpage()
                try:
                    pages.append(text.get_text_range())
                finally:
                    text.close()
            finally:
                page.close()
        return pages
    finally:
        document.close()


def test_starter_filters_the_source_ledger_not_the_first_files():
    ledger = _ledger()
    chosen = select_documents(ledger)
    withheld = withheld_savings(ledger)
    assert len(chosen) == TOTAL_DOCUMENTS
    assert withheld["id"] not in {document["id"] for document in chosen}
    assert [document["id"] for document in ledger["documents"][:TOTAL_DOCUMENTS]] != [
        document["id"] for document in chosen]
    ends = {}
    for document in chosen:
        ends.setdefault(document["account_ref"], []).append(document["period_end"])
    assert ends["CHECK-A"][-1] == JUNE and len(ends["CHECK-A"]) == 6
    assert ends["CARD-A"][-1] == JUNE and len(ends["CARD-A"]) == 6
    assert ends["SAVE-A"] == ["2021-01-31", "2021-02-28", "2021-03-31",
                              "2021-04-30", "2021-05-31"]
    june = next(document for document in chosen if document["id"] == "D0078")
    card = next(document for document in chosen if document["id"] == "D0068")
    may = next(document for document in chosen if document["id"] == "D0066")
    assert june["facts"]["closing"] == "115501.70"
    assert card["facts"]["closing"] == "442.00"
    assert may["facts"]["closing"] == "132750.00"
    assert withheld["facts"]["closing"] == "133300.00"
    events = {event["id"]: event for event in ledger["events"]}
    paycheck = [events[item] for item in june["events"] if events[item]["kind"] == "payroll"]
    assert [event["amount"] for event in paycheck] == ["12450.00"]


def test_committed_pack_matches_the_slice_and_invented_names():
    ledger = _ledger()
    chosen = select_documents(ledger)
    manifest = json.loads((PACK / "manifest.json").read_text())
    assert [row["id"] for row in manifest["documents"]] == [document["id"] for document in chosen]
    assert manifest["withheld_savings_document"] == withheld_savings(ledger)["id"]
    pack = load_pack()
    assert len(pack.documents) == TOTAL_DOCUMENTS
    for path in PACK.iterdir():
        text = path.read_text() if path.suffix == ".json" else "\n".join(_pages(path.read_bytes()))
        found = [name for name in DENYLIST if name in text]
        assert not found, f"{path.name} names {found}"


def test_starter_vault_keeps_may_savings_and_the_known_june_figures(tmp_path):
    pack = load_pack()
    vault = Vault.open(tmp_path / "vault", PASSPHRASE)
    try:
        ingest(vault, pack)
        projection = vault.ledger.projection()
        point = net_worth(projection, JUNE)
        names = {info.account: info.name for info in projection.account_infos()}
        lines = {names[line.account]: line for line in point.lines}
        assert set(lines) == {"Harborline Checking", "Harborline Card", "Fieldstone Savings"}
        assert lines["Harborline Checking"].amount == CHECKING
        assert lines["Harborline Checking"].as_of == JUNE
        assert lines["Harborline Card"].amount == -OWED
        assert lines["Harborline Card"].as_of == JUNE
        assert lines["Fieldstone Savings"].amount == SAVINGS
        assert lines["Fieldstone Savings"].as_of == MAY
        assert point.oldest_input == MAY
        assert point.by_currency()["USD"]["net"] == NET
        assert not any(line.amount == Decimal("133300.00") or line.amount == 0
                       for line in point.lines)
        savings = next(info.account for info in projection.account_infos()
                       if info.name == "Fieldstone Savings")
        closing_days = [day for day, *_rest in projection._state(savings).closings]
        assert MAY in closing_days and JUNE not in closing_days
        paycheck = [movement for movement in projection.movements()
                    if movement.date == "2021-06-25" and movement.amount == PAYCHECK]
        assert len(paycheck) == 1 and "Lumenfield" in paycheck[0].description
        assert REFERENCE_DAY == JUNE
        assert "Five-year" not in FRAME["title"]
        assert "May 31, 2021" in FRAME["detail"] and "invented" in FRAME["detail"]
    finally:
        vault.close()
