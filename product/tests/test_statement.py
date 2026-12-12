"""StatementFacts parsing: signs, normalization, and refusal on ambiguity."""

import json
from decimal import Decimal

from viva.ingest import from_model_json


def _stmt(txns, opening="$1,000.00", closing="$1,457.58"):
    return json.dumps({
        "doc_type": "checking_statement",
        "doc_type_confidence": 0.97,
        "account_ref": "Chase Total Checking ...1234",
        "opening": {"amount_raw": opening, "date_raw": "01/01/2026", "page": 1},
        "closing": {"amount_raw": closing, "date_raw": "01/31/2026", "page": 6},
        "transactions": txns,
    })


def test_parses_and_signs_by_balance_effect():
    # stmt-v3: the sign is the movement's effect on the printed balance.
    out = _stmt([
        {"date_raw": "01/10/2026", "description": "Payroll", "amount_raw": "$500.00", "balance_effect": "increase", "page": 2},
        {"date_raw": "01/15/2026", "description": "Coffee", "amount_raw": "$42.42", "balance_effect": "decrease", "page": 3},
    ])
    facts, err = from_model_json(out, "doc1", "en-US", "USD")
    assert err is None
    assert facts.opening_amount == Decimal("1000.00")
    assert facts.closing_amount == Decimal("1457.58")
    assert facts.transactions[0].amount == Decimal("500.00")     # increase -> +
    assert facts.transactions[1].amount == Decimal("-42.42")     # decrease -> -
    assert facts.transactions[0].date == "2026-01-10"            # ISO normalized


def test_legacy_direction_still_reparses():
    # Stored stmt-v2 reads carried "direction" (credit=money in). They must still
    # reparse unchanged on reingest — credit maps to increase, debit to decrease.
    out = _stmt([
        {"date_raw": "01/10/2026", "description": "Payroll", "amount_raw": "$500.00", "direction": "credit", "page": 2},
        {"date_raw": "01/15/2026", "description": "Coffee", "amount_raw": "$42.42", "direction": "debit", "page": 3},
    ])
    facts, err = from_model_json(out, "doc1", "en-US", "USD")
    assert err is None
    assert facts.transactions[0].amount == Decimal("500.00")     # credit -> +
    assert facts.transactions[1].amount == Decimal("-42.42")     # debit  -> -


def test_card_charge_increases_owed_balance():
    # A credit-card statement: a purchase RAISES the owed balance (increase),
    # a payment LOWERS it (decrease). One identity reconciles it.
    out = json.dumps({
        "doc_type": "credit_card_statement", "doc_type_confidence": 0.99,
        "account_ref": "Amex ...1234",
        "opening": {"amount_raw": "$200.00", "date_raw": "01/01/2026", "page": 1},
        "closing": {"amount_raw": "$650.00", "date_raw": "01/31/2026", "page": 1},
        "transactions": [
            {"date_raw": "01/05/2026", "description": "Flights", "amount_raw": "$500.00", "balance_effect": "increase"},
            {"date_raw": "01/20/2026", "description": "Payment", "amount_raw": "$50.00", "balance_effect": "decrease"},
        ],
    })
    facts, err = from_model_json(out, "doc1", "en-US", "USD")
    assert err is None
    assert facts.transactions[0].amount == Decimal("500.00")     # charge -> +
    assert facts.transactions[1].amount == Decimal("-50.00")     # payment -> -


def test_tolerates_fences_and_prose():
    out = "Sure:\n```json\n" + _stmt([]) + "\n```\nDone."
    facts, err = from_model_json(out, "doc1", "en-US", "USD")
    assert err is None and facts.currency == "USD"


def test_bad_balance_effect_refused():
    out = _stmt([{"date_raw": "01/10/2026", "description": "x",
                  "amount_raw": "$5.00", "balance_effect": "sideways", "page": 2}])
    facts, err = from_model_json(out, "doc1", "en-US", "USD")
    assert facts is None and "balance_effect" in err


def test_missing_sign_field_refused():
    # No balance_effect and no legacy direction → refuse, never guess the sign.
    out = _stmt([{"date_raw": "01/10/2026", "description": "x",
                  "amount_raw": "$5.00", "page": 2}])
    facts, err = from_model_json(out, "doc1", "en-US", "USD")
    assert facts is None and "balance_effect" in err


def test_unreadable_amount_refused_not_guessed():
    facts, err = from_model_json(_stmt([], opening="not-a-number"),
                                 "doc1", "en-US", "USD")
    assert facts is None and "opening" in err


def test_invalid_date_refused():
    out = _stmt([{"date_raw": "13/45/2026", "description": "x",
                  "amount_raw": "$5.00", "direction": "debit", "page": 2}])
    facts, err = from_model_json(out, "doc1", "en-US", "USD")
    assert facts is None and "date" in err


def test_missing_sections_refused():
    facts, err = from_model_json(json.dumps({"doc_type": "checking_statement"}),
                                 "doc1", "en-US", "USD")
    assert facts is None and "opening" in err


def test_no_json_refused():
    facts, err = from_model_json("I could not read this", "doc1", "en-US", "USD")
    assert facts is None and "no JSON" in err


def test_yearless_txn_dates_take_the_period_year():
    # Real statements (Chase) print transaction dates as "04/17" — no year. The
    # year comes from the statement period (opening/closing carry it).
    out = json.dumps({
        "doc_type": "checking_statement", "doc_type_confidence": 1.0,
        "account_ref": "Chase Total Checking",
        "opening": {"amount_raw": "$1,000.00", "date_raw": "April 17, 2024", "page": 1},
        "closing": {"amount_raw": "$1,050.00", "date_raw": "May 16, 2024", "page": 1},
        "transactions": [
            {"date_raw": "04/18", "description": "A", "amount_raw": "50.00", "direction": "credit"},
        ],
    })
    facts, err = from_model_json(out, "d", "en-US", "USD")
    assert err is None
    assert facts.opening_date == "2024-04-17" and facts.closing_date == "2024-05-16"
    assert facts.transactions[0].date == "2024-04-18"      # year inferred


def test_a_small_model_reading_of_a_signed_period_statement_still_reconciles():
    """The core-job page prints a date range, a minus on the amount, a page
    as text, and a blank ending-balance row. Those are printed forms, not
    missing figures. The identity still has to close."""
    from vivacore.verify.arithmetic import check_balance_identity

    out = json.dumps({
        "doc_type": "checking_statement", "doc_type_confidence": 0.8,
        "account_ref": "Fixture Checking",
        "account_number": "••••4417", "institution": "Fixture Bank",
        "account_names": ["Fixture Holder"],
        "source_account_ref": "4417", "source_account_ref_page": "1",
        "opening": {"amount_raw": "2,000.00",
                    "date_raw": "02/01/2026 – 02/28/2026", "page": "1"},
        "closing": {"amount_raw": "2,850.00",
                    "date_raw": "02/01/2026 – 02/28/2026", "page": 1.0},
        "transactions": [
            {"date_raw": "02/03/2026", "description": "Payroll",
             "amount_raw": "1,500.00", "balance_effect": "increase",
             "source_reference": None, "page": "1"},
            {"date_raw": "02/10/2026", "description": "Transfer out",
             "amount_raw": "-400.00", "source_reference": "XFER-1",
             "counterparty_reference": "8802", "page": "1"},
            {"date_raw": "02/18/2026", "description": "Card payment",
             "amount_raw": "(250.00)", "page": "1"},
            {"date_raw": "", "description": "Ending Balance",
             "amount_raw": "", "running_balance_raw": "2,850.00"},
        ],
    })
    facts, err = from_model_json(out, "doc-range", "en-US", "USD")
    assert err is None, err
    assert facts.opening_date == "2026-02-01"
    assert facts.closing_date == "2026-02-28"
    assert facts.source_account_ref_page == 1
    assert [txn.page for txn in facts.transactions] == [1, 1, 1]
    assert [txn.amount for txn in facts.transactions] == [
        Decimal("1500.00"), Decimal("-400.00"), Decimal("-250.00")]
    identity = check_balance_identity(
        facts.opening_amount, [txn.amount for txn in facts.transactions],
        facts.closing_amount)
    assert identity.passed, identity.explain()
    short = check_balance_identity(
        facts.opening_amount, [txn.amount for txn in facts.transactions[:-1]],
        facts.closing_amount)
    assert not short.passed


def test_a_blank_date_with_an_amount_is_still_refused():
    out = _stmt([
        {"date_raw": "", "description": "Ending Balance",
         "amount_raw": "2,850.00", "balance_effect": "decrease"},
    ])
    facts, err = from_model_json(out, "doc1", "en-US", "USD")
    assert facts is None and "date" in err


def test_a_page_that_is_not_a_whole_number_is_refused():
    out = json.dumps({
        "doc_type": "checking_statement",
        "opening": {"amount_raw": "1.00", "date_raw": "2026-02-01", "page": 1},
        "closing": {"amount_raw": "1.00", "date_raw": "2026-02-28", "page": 1},
        "transactions": [],
        "source_account_ref_page": "next",
    })
    facts, err = from_model_json(out, "doc1", "en-US", "USD")
    assert facts is None and "source_account_ref_page" in err


def test_yearless_txn_across_year_boundary():
    # A Dec 2024 -> Jan 2025 statement: a 12/28 line is 2024, a 01/03 line is 2025.
    out = json.dumps({
        "doc_type": "checking_statement", "doc_type_confidence": 1.0,
        "account_ref": "Acct",
        "opening": {"amount_raw": "$100.00", "date_raw": "December 20, 2024", "page": 1},
        "closing": {"amount_raw": "$100.00", "date_raw": "January 19, 2025", "page": 1},
        "transactions": [
            {"date_raw": "12/28", "description": "in", "amount_raw": "50.00", "direction": "credit"},
            {"date_raw": "01/03", "description": "out", "amount_raw": "50.00", "direction": "debit"},
        ],
    })
    facts, err = from_model_json(out, "d", "en-US", "USD")
    assert err is None
    assert facts.transactions[0].date == "2024-12-28"
    assert facts.transactions[1].date == "2025-01-03"
