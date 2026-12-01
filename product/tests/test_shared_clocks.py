"""The shared clocks stay on the sides they were copied from.

Net worth dates itself with the local calendar date when a read supplies no
as-of. Event clocks record a UTC timestamp. Those two values are not the same
string, and around midnight they can name different days.
"""
from datetime import date

from viva._util import calendar_today, utc_timestamp
from viva.accounting_intelligence import _today as accounting_today
from viva.desktop_bridge.conversation_actions import _today as conversation_today
from viva.desktop_bridge.vault_surface import _now
from viva.engine import _today as engine_today
from viva.ingest.categorize import _today as categorize_today
from viva.ingest.transfers import _today as transfer_today
from viva.tools.ledger_common import _today as ledger_today


def test_net_worth_clock_is_the_local_calendar_date():
    today = date.today().isoformat()
    assert calendar_today() == today
    assert ledger_today() == today
    assert accounting_today() == today
    assert transfer_today() == today
    assert conversation_today() == today
    assert _now() == today
    assert "T" not in ledger_today()


def test_event_clocks_stay_utc_timestamps():
    for clock in (utc_timestamp, engine_today, categorize_today):
        value = clock()
        assert value.endswith("Z")
        assert "T" in value
        assert len(value) == len("YYYY-MM-DDTHH:MM:SSZ")
