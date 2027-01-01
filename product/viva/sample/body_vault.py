"""Expanded six-month Alex Morgan fixture for the Financial Body graph.

The 17-document starter pack stays the Desk sample. This fixture adds the
Stage 1 accounts, membranes, and presence states on a separate vault.
Figures are synthetic and internally reconciled. Missing statements stay
absent rather than zero.
"""
from __future__ import annotations

import hashlib
from decimal import Decimal

from ..ledger import (Provenance, account_opened, closing_balance_observed,
                      document_captured, opening_balance_observed,
                      simple_transaction)

READ_ON = "2021-06-30"
PASSPHRASE = "sample-body-fixture"
VERSION = "body-h1-2021-v2"
FRAME = {
    "title": "Alex Morgan · Financial Body sample",
    "detail": (
        "Alex Morgan and these January–June 2021 records are fictional. "
        "Institution and employer names are invented. This picture includes "
        "checking, savings, a card, a 401(k), an HSA, a home and mortgage, "
        "a personal loan, a joint account, and a trust. The June savings "
        "statement is left out on purpose, so savings stays at its May 31, "
        "2021 balance. This picture is read as of June 30, 2021. Your own "
        "vault is separate."
    ),
}

CHECKING = "acct:harborline-checking"
SAVINGS = "acct:fieldstone-savings"
CARD = "acct:harborline-card"
RETIREMENT = "acct:lumenfield-401k"
HSA = "acct:northline-hsa"
HOME = "acct:primary-residence"
MORTGAGE = "acct:stonepath-mortgage"
LOAN = "acct:ridgeline-personal-loan"
JOINT = "acct:household-joint"
TRUST = "acct:morgan-trust-reserve"

GROSS = Decimal("18333.33")
NET = Decimal("12450.00")
K401 = Decimal("1000.00")
HSA_PAY = Decimal("300.00")
FED = Decimal("3483.33")
FICA = Decimal("1100.00")

def document_id(label: str) -> str:
    """Stable 64-hex identity for one synthetic sample document."""
    return hashlib.sha256(f"body-sample:{label}".encode()).hexdigest()


def declaration() -> dict:
    """Containment, ownership, and connections the ledger does not store."""
    return {
        "nodes": [
            {"id": "entity:individual", "kind": "entity", "parent_id": None,
             "name": "Alex Morgan", "membrane": "individual",
             "ownership": {"form": "individual", "holder": "Alex Morgan"}},
            {"id": "entity:joint", "kind": "entity", "parent_id": None,
             "name": "Morgan household", "membrane": "joint",
             "ownership": {"form": "joint", "holders": [
                 {"name": "Alex Morgan", "share": "0.50"},
                 {"name": "Riley Morgan", "share": "0.50"}]}},
            {"id": "entity:trust", "kind": "entity", "parent_id": None,
             "name": "Morgan family trust", "membrane": "trust",
             "ownership": {"form": "trust", "trustee": "Alex Morgan",
                           "beneficiary": "Riley Morgan"}},
            {"id": "inflow:lumenfield", "kind": "inflow",
             "parent_id": "entity:individual", "name": "Lumenfield wages",
             "monthly_gross": str(GROSS),
             "figure": {"amount": "109999.98", "currency": "USD",
                        "as_of": "2021-06-25", "grade": "corroborated",
                        "doc_id": document_id("w2-2021-h1")}},
            {"id": CHECKING, "kind": "liquidity", "parent_id": "entity:individual",
             "name": "Harborline Checking", "account_id": CHECKING,
             "monthly_outflow": "4200.00"},
            {"id": SAVINGS, "kind": "liquidity", "parent_id": "entity:individual",
             "name": "Fieldstone Savings", "account_id": SAVINGS},
            {"id": CARD, "kind": "obligation", "parent_id": "entity:individual",
             "name": "Harborline Card", "account_id": CARD,
             "credit_limit": "5000.00", "apr": "18.99"},
            {"id": RETIREMENT, "kind": "growth", "parent_id": "entity:individual",
             "name": "Lumenfield 401(k)", "account_id": RETIREMENT},
            {"id": HSA, "kind": "liquidity", "parent_id": "entity:individual",
             "name": "Northline HSA", "account_id": HSA},
            {"id": HOME, "kind": "real_asset", "parent_id": "entity:individual",
             "name": "Primary residence", "account_id": HOME},
            {"id": MORTGAGE, "kind": "obligation", "parent_id": HOME,
             "name": "Stonepath mortgage", "account_id": MORTGAGE,
             "apr": "5.25", "monthly_payment": "3488.12", "secured": True,
             "payment_evidence": {"doc_id": document_id("mortgage-2021-06"),
                                  "account": MORTGAGE}},
            {"id": LOAN, "kind": "obligation", "parent_id": "entity:individual",
             "name": "Ridgeline personal loan", "account_id": LOAN,
             "apr": "11.90", "monthly_payment": "286.40"},
            {"id": JOINT, "kind": "liquidity", "parent_id": "entity:joint",
             "name": "Household joint checking", "account_id": JOINT},
            {"id": TRUST, "kind": "liquidity", "parent_id": "entity:trust",
             "name": "Trust reserve", "account_id": TRUST},
            {"id": "protection:hearth-cover", "kind": "protection",
             "parent_id": "entity:individual", "name": "Hearth Cover HO-POLICY-A",
             "presence": "inferred_absent",
             "inferred_from": {"description": "Hearth Cover HO-POLICY-A premium",
                               "account": CHECKING}},
        ],
        "declared_absent": [{
            "id": "acct:former-brokerage",
            "kind": "growth",
            "parent_id": "entity:individual",
            "name": "Former brokerage",
            "presence": "declared_absent",
        }],
        "connections": [
            {"id": "flow:pay-checking", "type": "flow",
             "from_id": "inflow:lumenfield", "to_id": CHECKING,
             "evidence": {"doc_id": document_id("stub-2021-06"), "amount": str(NET)}},
            {"id": "flow:pay-401k", "type": "flow",
             "from_id": "inflow:lumenfield", "to_id": RETIREMENT,
             "evidence": {"doc_id": document_id("stub-2021-06"), "amount": str(K401)}},
            {"id": "flow:pay-hsa", "type": "flow",
             "from_id": "inflow:lumenfield", "to_id": HSA,
             "evidence": {"doc_id": document_id("stub-2021-06"), "amount": str(HSA_PAY)}},
            {"id": "flow:checking-mortgage", "type": "flow",
             "from_id": CHECKING, "to_id": MORTGAGE,
             "evidence": {"doc_id": document_id("chk-2021-06"), "amount": "3488.12"}},
            {"id": "flow:joint-loan", "type": "flow",
             "from_id": JOINT, "to_id": LOAN,
             "evidence": {"doc_id": document_id("joint-2021-06"), "amount": "286.40"}},
            {"id": "collateral:home-mortgage", "type": "collateral",
             "from_id": MORTGAGE, "to_id": HOME,
             "evidence": {"doc_id": document_id("mortgage-2021-06")}},
            {"id": "protection:trust-reserve", "type": "protection",
             "from_id": "entity:trust", "to_id": TRUST,
             "evidence": {"doc_id": document_id("trust-2021-06")}},
            {"id": "protection:savings-reserve", "type": "protection",
             "from_id": SAVINGS, "to_id": "entity:individual",
             "evidence": {"doc_id": document_id("sav-2021-05")}},
            {"id": "recon:w2-stubs", "type": "reconciliation",
             "from_id": "inflow:lumenfield", "to_id": CHECKING,
             "evidence": {"doc_id": document_id("w2-2021-h1"), "gross": "109999.98",
                          "stubs": 6}},
        ],
    }


def fill_body_vault(ledger) -> None:
    """Post the expanded six-month fixture into an open ledger."""
    _open_accounts(ledger)
    _cash(ledger)
    _debts_and_assets(ledger)
    _payroll(ledger)


def _capture(ledger, doc_id, filename, doc_type, day):
    ledger.append(document_captured(
        doc_id, filename, 128, doc_type, 1.0, day, Provenance(doc_id)))


def _open_accounts(ledger):
    opened = (
        (CHECKING, "depository", "Harborline Checking", "Harborline Bank"),
        (SAVINGS, "depository", "Fieldstone Savings", "Fieldstone Bank"),
        (CARD, "liability", "Harborline Card", "Harborline Bank"),
        (RETIREMENT, "investment", "Lumenfield 401(k)", "Westmere"),
        (HSA, "depository", "Northline HSA", "Northline Bank"),
        (HOME, "depository", "Primary residence", "County appraisal"),
        (MORTGAGE, "liability", "Stonepath mortgage", "Stonepath Lending"),
        (LOAN, "liability", "Ridgeline personal loan", "Ridgeline Credit"),
        (JOINT, "depository", "Household joint checking", "Harborline Bank"),
        (TRUST, "depository", "Trust reserve", "Fieldstone Bank"),
    )
    for account, kind, name, institution in opened:
        ledger.append(account_opened(
            account, kind, name, "USD", "2021-01-01",
            institution=institution, account_names=["Alex Morgan"],
            provenance=Provenance(f"open-{account}")))


def _cash(ledger):
    _capture(ledger, document_id("chk-2021-06"), "checking-2021-06.pdf",
             "checking_statement", "2021-06-30")
    ledger.append(opening_balance_observed(
        CHECKING, "110000.00", "2021-01-01", Provenance(document_id("chk-2021-01"), 1)))
    ledger.append(simple_transaction(
        CHECKING, NET, "Lumenfield payroll direct deposit", "2021-06-25",
        provenance=Provenance(document_id("chk-2021-06"), 2)))
    ledger.append(simple_transaction(
        CHECKING, Decimal("-3488.12"),
        "Stonepath Lending LOAN-A mortgage installment", "2021-06-28",
        provenance=Provenance(document_id("chk-2021-06"), 3),
        counterparty_reference="LOAN-A"))
    ledger.append(simple_transaction(
        CHECKING, Decimal("-86.00"), "Hearth Cover HO-POLICY-A premium",
        "2021-06-12", provenance=Provenance(document_id("chk-2021-06"), 4),
        counterparty_reference="HO-POLICY-A"))
    close = Decimal("110000.00") + NET - Decimal("3488.12") - Decimal("86.00")
    ledger.append(closing_balance_observed(
        CHECKING, close, "2021-06-30", Provenance(document_id("chk-2021-06"), 6)))

    _capture(ledger, document_id("sav-2021-05"), "savings-2021-05.pdf",
             "savings_statement", "2021-05-31")
    ledger.append(opening_balance_observed(
        SAVINGS, "132750.00", "2021-05-01", Provenance(document_id("sav-2021-05"), 1)))
    ledger.append(closing_balance_observed(
        SAVINGS, "132750.00", "2021-05-31", Provenance(document_id("sav-2021-05"), 6)))

    _capture(ledger, document_id("card-2021-06"), "card-2021-06.pdf",
             "credit_card_statement", "2021-06-30")
    ledger.append(opening_balance_observed(
        CARD, "442.00", "2021-06-01", Provenance(document_id("card-2021-06"), 1)))
    ledger.append(closing_balance_observed(
        CARD, "442.00", "2021-06-30", Provenance(document_id("card-2021-06"), 6)))

    _capture(ledger, document_id("joint-2021-06"), "joint-2021-06.pdf",
             "checking_statement", "2021-06-30")
    ledger.append(opening_balance_observed(
        JOINT, "12686.40", "2021-06-01", Provenance(document_id("joint-2021-06"), 1)))
    ledger.append(simple_transaction(
        JOINT, Decimal("-286.40"), "Ridgeline personal loan payment",
        "2021-06-15", provenance=Provenance(document_id("joint-2021-06"), 2)))
    ledger.append(closing_balance_observed(
        JOINT, "12400.00", "2021-06-30", Provenance(document_id("joint-2021-06"), 6)))

    _capture(ledger, document_id("hsa-2021-06"), "hsa-2021-06.pdf",
             "savings_statement", "2021-06-30")
    ledger.append(opening_balance_observed(
        HSA, "1500.00", "2021-06-01", Provenance(document_id("hsa-2021-06"), 1)))
    ledger.append(simple_transaction(
        HSA, HSA_PAY, "Lumenfield HSA contribution", "2021-06-25",
        provenance=Provenance(document_id("hsa-2021-06"), 2)))
    ledger.append(closing_balance_observed(
        HSA, "1800.00", "2021-06-30", Provenance(document_id("hsa-2021-06"), 6)))

    _capture(ledger, document_id("trust-2021-06"), "trust-2021-06.pdf",
             "savings_statement", "2021-06-30")
    ledger.append(opening_balance_observed(
        TRUST, "50000.00", "2021-06-01", Provenance(document_id("trust-2021-06"), 1)))
    ledger.append(closing_balance_observed(
        TRUST, "50000.00", "2021-06-30", Provenance(document_id("trust-2021-06"), 6)))


def _debts_and_assets(ledger):
    _capture(ledger, document_id("401k-2021-06"), "retirement-2021-06.pdf",
             "retirement_statement", "2021-06-30")
    ledger.append(opening_balance_observed(
        RETIREMENT, "155000.00", "2021-06-01", Provenance(document_id("401k-2021-06"), 1)))
    ledger.append(simple_transaction(
        RETIREMENT, K401, "Employee 401(k) contribution", "2021-06-25",
        provenance=Provenance(document_id("401k-2021-06"), 2), kind="investment"))
    ledger.append(closing_balance_observed(
        RETIREMENT, "156000.00", "2021-06-30", Provenance(document_id("401k-2021-06"), 6)))

    _capture(ledger, document_id("home-2021-06"), "appraisal-2021-06.pdf",
             "checking_statement", "2021-06-01")
    ledger.append(opening_balance_observed(
        HOME, "720000.00", "2021-06-01", Provenance(document_id("home-2021-06"), 1)))
    ledger.append(closing_balance_observed(
        HOME, "720000.00", "2021-06-01", Provenance(document_id("home-2021-06"), 2)))

    _capture(ledger, document_id("mortgage-2021-06"), "mortgage-2021-06.pdf",
             "mortgage_statement", "2021-06-30")
    ledger.append(opening_balance_observed(
        MORTGAGE, "618420.18", "2021-06-01", Provenance(document_id("mortgage-2021-06"), 1)))
    ledger.append(simple_transaction(
        MORTGAGE, Decimal("-420.18"), "Principal reduction", "2021-06-28",
        provenance=Provenance(document_id("mortgage-2021-06"), 2), kind="liability"))
    ledger.append(closing_balance_observed(
        MORTGAGE, "618000.00", "2021-06-30", Provenance(document_id("mortgage-2021-06"), 6)))

    _capture(ledger, document_id("loan-2021-06"), "personal-loan-2021-06.pdf",
             "credit_card_statement", "2021-06-30")
    ledger.append(opening_balance_observed(
        LOAN, "8686.40", "2021-06-01", Provenance(document_id("loan-2021-06"), 1)))
    ledger.append(simple_transaction(
        LOAN, Decimal("-286.40"), "Scheduled payment", "2021-06-15",
        provenance=Provenance(document_id("loan-2021-06"), 2), kind="liability"))
    ledger.append(closing_balance_observed(
        LOAN, "8400.00", "2021-06-30", Provenance(document_id("loan-2021-06"), 6)))


def _payroll(ledger):
    for month, day in enumerate(
            ("2021-01-25", "2021-02-25", "2021-03-25",
             "2021-04-25", "2021-05-25", "2021-06-25"), start=1):
        doc = f"stub-2021-{month:02d}"
        _capture(ledger, document_id(doc), f"pay-stub-{doc}.pdf", "pay_stub", day)
    _capture(ledger, document_id("w2-2021-h1"), "w2-2021-h1.pdf", "w2", "2021-06-30")
