"""A person naming where a transfer went does not count measured cash twice.

Checking sends money to savings. Both are issued accounts whose statements
attest a closing balance, so the savings balance already contains the money.
If the matcher only suggested the pair and the person then answered "that went
to my Ally savings" with a name that did not resolve to the issued account, the
ruling opened a new asserted holding and net worth added the transfer again at
cost, reporting an inflated total as complete.
"""
from decimal import Decimal

from viva.ledger import LedgerProjection
from viva.ledger.events import (Posting, account_opened, closing_balance_observed,
                                transaction_recorded, transfer_linked)
from viva.ledger.networth import net_worth
from viva.listen import Proposal, apply_proposal, resolve_account

DATE = "2026-01-31"
NAMED = "Assets:Other:Ally savings"


def _movement(account, amount, description, day):
    return transaction_recorded(
        [Posting(account, Decimal(amount), "verified"),
         Posting("Transfers:Uncategorized", -Decimal(amount))],
        description, day)


def _vault(*, savings_closing_day=DATE, inflow=True):
    events = [
        account_opened("chk", "depository", "Everyday Checking", "USD", "2026-01-01",
                       institution="First Bank"),
        account_opened("sav", "depository", "Online Savings", "USD", "2026-01-01",
                       institution="Ally Bank"),
        closing_balance_observed("chk", "1000", DATE),
        closing_balance_observed("sav", "500", savings_closing_day),
        _movement("chk", "-500", "ONLINE TRANSFER TO ALLY", "2026-01-10"),
    ]
    if inflow:
        events.append(_movement("sav", "500", "TRANSFER FROM FIRST BANK", "2026-01-12"))
    return events


def _person_names_destination(events, hint="Ally savings"):
    """The listen path: resolve the person's name, then apply the proposal."""
    proj = LedgerProjection(events)
    source = next(m for m in proj.movements() if m.account == "chk")
    match = resolve_account(proj, "asset", hint)
    assert (match.account, match.verdict) == (NAMED, "new")
    ledger = list(events)
    apply_proposal(ledger, Proposal(
        scope="movement", subject=source.key,
        legs=[{"major": "asset", "account": match.account, "share": ""}],
        new_accounts=[match.account], currency="USD",
        said="that went to my Ally savings"), "2026-01-20")
    return ledger


def test_named_destination_does_not_add_cash_already_in_measured_savings():
    point = net_worth(LedgerProjection(_person_names_destination(_vault())), DATE)
    assert point.by_currency()["USD"]["net"] == Decimal("1500")
    assert not any(line.account == NAMED for line in point.lines)
    # The doubt is disclosed rather than hidden: the figure is a subtotal.
    assert not point.complete
    gap = next(row for row in point.missing if row["account"] == NAMED)
    assert "sav" in gap["why"]


def test_confirming_the_transfer_closes_the_gap():
    events = _person_names_destination(_vault())
    movements = {m.account: m.key for m in LedgerProjection(events).movements()}
    events.append(transfer_linked(movements["chk"], movements["sav"], "verified", {}, "2026-01-21"))
    point = net_worth(LedgerProjection(events), DATE)
    assert point.by_currency()["USD"]["net"] == Decimal("1500")
    assert not any(line.account == NAMED for line in point.lines)
    # Only the existing disclosure for an asserted holding with no stated
    # figure remains; nothing about a possibly double-counted transfer does.
    assert not any("sav" in row["why"] for row in point.missing)


def test_named_holding_with_no_measured_counterpart_keeps_its_cost():
    # Nothing measured received the money (say it bought a bike), so the
    # named holding keeps its cost beside the two measured balances.
    point = net_worth(LedgerProjection(_person_names_destination(_vault(inflow=False))), DATE)
    assert point.by_currency()["USD"]["net"] == Decimal("2000")
    assert next(line for line in point.lines if line.account == NAMED).amount == Decimal("500")
    assert point.complete


def test_counterpart_measured_before_the_inflow_is_not_treated_as_containing_it():
    # The savings closing predates the inflow, so that balance cannot hold it.
    events = _person_names_destination(_vault(savings_closing_day="2026-01-05"))
    point = net_worth(LedgerProjection(events), DATE)
    assert point.by_currency()["USD"]["net"] == Decimal("2000")
    assert next(line for line in point.lines if line.account == NAMED).amount == Decimal("500")


def test_sql_projection_agrees(tmp_path):
    from viva.ledger import EventStore
    from viva.read_store import ReadStore
    events = _person_names_destination(_vault())
    expected = net_worth(LedgerProjection(events), DATE)
    source = EventStore.open(tmp_path / "events.jsonl", "synthetic-passphrase")
    source.append_atomically(lambda _existing: tuple(events))
    with ReadStore.create(tmp_path / "reads", "synthetic-passphrase") as reads:
        reads.synchronize(source)
        with reads.open_reader() as revision:
            actual = net_worth(revision.overview_projection(today=DATE), DATE)
            assert actual.to_dict() == expected.to_dict()
    assert expected.by_currency()["USD"]["net"] == Decimal("1500")


def test_net_worth_answer_reports_the_subtotal_and_the_gap():
    from viva.tools.ledger_aggregates import _aggregate_net_worth
    result = _aggregate_net_worth(LedgerProjection(_person_names_destination(_vault())),
                                  DATE, view="net_by_currency")
    assert result.ok
    assert result.figures[0]["value"] == "1500"
    assert NAMED in {row["account"] for row in result.figures[0]["boundary"]["unmeasured"]}
