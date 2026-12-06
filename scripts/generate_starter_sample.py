"""Build the six-month starter pack from the five-year source ledger.

Filters checking, the one card, and savings for January–June 2021, leaves the
June savings statement out, and reprints the pages with invented names. The
curated readings are bound to those reprinted PDFs by sha256.
"""
from __future__ import annotations

import hashlib
import importlib.util
import json
import re
import sys
from decimal import Decimal
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
PACK = ROOT / "product" / "viva" / "sample_data" / "starter-h1-2021-v1"
PARENT_LEDGER_SHA256 = (
    "e4f805f47717d99262a720a8c7e284180f2b157b3713b40ea41efc682a84fb54"
)

sys.path.insert(0, str(ROOT / "product"))
from viva.sample.starter_selection import (  # noqa: E402
    DENYLIST, INSTITUTIONS, PARENT_VERSION, PRODUCT_NAMES, VERSION,
    rename, select_documents, withheld_savings,
)


def _life_module():
    path = ROOT / "scripts" / "generate_synthetic_life_5y.py"
    spec = importlib.util.spec_from_file_location("synthetic_life_5y", path)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def _canonical(value):
    return json.dumps(value, indent=2, sort_keys=True, ensure_ascii=False) + "\n"


def _digest(blob):
    return hashlib.sha256(blob).hexdigest()


def _parent_hash(life, ledger):
    raw = _canonical(ledger).encode()
    digest = _digest(raw)
    if digest != PARENT_LEDGER_SHA256:
        raise SystemExit("source ledger hash differs from the committed five-year life")
    return digest


def _check_figures(life, chosen, withheld):
    events = {event["id"]: event for event in life["events"]}
    by_id = {document["id"]: document for document in chosen}
    checking = by_id["D0078"]
    card = by_id["D0068"]
    savings = by_id["D0066"]
    if checking["facts"]["closing"] != "115501.70":
        raise SystemExit("June checking close is not the starter answer")
    if card["facts"]["closing"] != "442.00":
        raise SystemExit("June card balance is not the starter answer")
    if savings["facts"]["closing"] != "132750.00" or savings["period_end"] != "2021-05-31":
        raise SystemExit("May savings measurement is not the starter answer")
    if withheld["facts"]["closing"] != "133300.00":
        raise SystemExit("withheld June savings close changed")
    paycheck = [events[item] for item in checking["events"]
                if events[item]["kind"] == "payroll"]
    if len(paycheck) != 1 or paycheck[0]["amount"] != "12450.00":
        raise SystemExit("June paycheck deposit is not the starter answer")
    if [document["id"] for document in life["documents"][:len(chosen)]] == [
            document["id"] for document in chosen]:
        raise SystemExit("starter selection matched the first documents")


def _display_document(document):
    shown = dict(document)
    shown["institution"] = INSTITUTIONS[document["account_ref"]]
    facts = dict(document["facts"])
    facts["product_name"] = PRODUCT_NAMES[document["account_ref"]]
    shown["facts"] = facts
    return shown


def _display_events(life, documents):
    source = {event["id"]: event for event in life["events"]}
    renamed = []
    for document in documents:
        for event_id in document["events"]:
            event = dict(source[event_id])
            event["description"] = rename(event["description"])
            event["counterpart_ref"] = rename(event["counterpart_ref"])
            renamed.append(event)
    return renamed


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


def _page_of(pages, event):
    pattern = re.compile(r"\b" + re.escape(event["id"]) + r"\s*/\s*" + re.escape(event["date"]))
    found = [index + 1 for index, text in enumerate(pages) if pattern.search(text)]
    if len(found) != 1:
        raise SystemExit(f"{event['id']} is not on exactly one page")
    return found[0]


def _transaction(index, event, page):
    raw = event["amount"]
    amount = Decimal(raw)
    magnitude = format(abs(amount), "f")
    effect = "increase" if amount >= 0 else "decrease"
    association = {"kind": "event", "row_reference": event["id"], "date": event["date"]}
    cells = []
    for field, normalization, normalized in (
            (f"/transactions/{index}/amount_raw", "magnitude", magnitude),
            (f"/transactions/{index}/balance_effect", "balance_effect", effect)):
        cells.append({"field": field, "raw": raw, "page": page, "association": association,
                      "normalization": normalization, "normalized": normalized})
    transaction = {"amount_raw": magnitude, "balance_effect": effect,
                   "counterparty_reference": event["counterpart_ref"],
                   "date_raw": event["date"], "description": event["description"],
                   "page": page, "source_reference": event["transfer_ref"]}
    return transaction, cells


def _reading(document, events, pages, digest):
    from viva.domain.curated_reading import CONTRACT, decode_envelope
    ordered = [events[event_id] for event_id in document["events"]]
    transactions = []
    cells = []
    identifiers = []
    for index, event in enumerate(ordered):
        transaction, pair = _transaction(index, event, _page_of(pages, event))
        transactions.append(transaction)
        cells.extend(pair)
        identifiers.append(event["id"])
    parser_input = {
        "account_names": ["Alex Morgan"], "account_number": "",
        "account_ref": document["facts"]["product_name"],
        "closing": {"amount_raw": document["facts"]["closing"],
                    "date_raw": document["period_end"], "page": 1},
        "currency": "USD", "doc_type": document["doc_type"],
        "institution": document["institution"],
        "opening": {"amount_raw": document["facts"]["opening"],
                    "date_raw": document["period_start"], "page": 1},
        "source_account_ref": document["account_ref"],
        "source_account_ref_page": 1, "transactions": transactions,
    }
    envelope = {"contract": CONTRACT, "parser_input": parser_input,
                "source_cells": cells, "source_event_ids": identifiers}
    decode_envelope(json.dumps(envelope), document["doc_type"])
    return {"currency": "USD", "doc_type": document["doc_type"],
            "document_id": document["id"], "document_sha256": digest,
            "envelope": envelope, "locale": "en-US", "source_event_ids": identifiers}


def _reject_real_names(text, where):
    for name in DENYLIST:
        if name in text:
            raise SystemExit(f"{where} still names {name}")


def _write_pack(life, ledger, parent_hash):
    from viva.sample.curation import validate_pdf_cells
    chosen = select_documents(ledger)
    withheld = withheld_savings(ledger)
    _check_figures(ledger, chosen, withheld)
    shown = [_display_document(document) for document in chosen]
    events = {event["id"]: event for event in _display_events(ledger, shown)}
    display_ledger = {"events": list(events.values())}
    PACK.mkdir(parents=True, exist_ok=True)
    rows = []
    readings = []
    for document in shown:
        path = PACK / document["file"]
        life.render_document(path, document, display_ledger)
        data = path.read_bytes()
        pages = _pages(data)
        digest = _digest(data)
        _reject_real_names("\n".join(pages), document["file"])
        reading = _reading(document, events, pages, digest)
        validate_pdf_cells(data, reading["envelope"])
        readings.append(reading)
        rows.append({"account_ref": document["account_ref"], "family": document["family"],
                     "file": document["file"], "id": document["id"],
                     "page_count": len(pages), "period_end": document["period_end"],
                     "period_start": document["period_start"], "sha256": digest})
    event_count = len({event_id for document in shown for event_id in document["events"]})
    readings_body = {"contract": "curated-source-reading-v2", "readings": readings,
                     "source_event_count": event_count,
                     "source_ledger_sha256": parent_hash}
    readings_bytes = _canonical(readings_body).encode()
    (PACK / "readings.json").write_bytes(readings_bytes)
    manifest = {"document_count": len(rows), "documents": rows,
                "parent_source_ledger_sha256": parent_hash,
                "parent_version": PARENT_VERSION,
                "savings_through": "2021-05-31", "version": VERSION,
                "withheld_savings_document": withheld["id"]}
    manifest_bytes = _canonical(manifest).encode()
    (PACK / "manifest.json").write_bytes(manifest_bytes)
    closure = {"document_count": len(rows),
               "manifest_sha256": _digest(manifest_bytes),
               "page_count": sum(row["page_count"] for row in rows),
               "readings_sha256": _digest(readings_bytes),
               "source_event_count": event_count, "version": VERSION}
    (PACK / "closure.json").write_bytes(_canonical(closure).encode())
    kept = {"manifest.json", "readings.json", "closure.json"} | {row["file"] for row in rows}
    for path in PACK.iterdir():
        if path.name not in kept:
            raise SystemExit(f"unexpected pack member {path.name}")
    return closure


def main():
    life = _life_module()
    ledger = life.build_life()
    closure = _write_pack(life, ledger, _parent_hash(life, ledger))
    print(json.dumps(closure, sort_keys=True))


if __name__ == "__main__":
    main()
