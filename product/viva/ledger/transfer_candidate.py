"""Whether two movements could be the two sides of one transfer.

Direction, amount, currency, and how far apart the dates are. The ingest
matcher and net worth both ask here. Net worth must not import the ingest
pipeline to answer that, and the pipeline must not grow a second copy of the
gate.
"""

from __future__ import annotations

from datetime import date

# Maximum days between the two legs of one transfer. A card payment usually
# clears a day or two after the bank debit.
DATE_WINDOW_DAYS = 5


def flow(movement) -> str:
    """Return "source", "destination", or "neither" for a movement.

    Direction only, for matching; net worth uses the full economic sign.
    Depository and investment accounts: down is a source, up a destination.
    A liability going down (a paydown) is a destination; going up it is a charge
    and matches nothing.
    """
    if movement.kind in ("depository", "investment"):
        return "source" if movement.amount < 0 else "destination"
    if movement.kind == "liability":
        return "destination" if movement.amount < 0 else "neither"
    return "neither"


def days_apart(a: str, b: str) -> int:
    try:
        return abs((date.fromisoformat(a[:10]) - date.fromisoformat(b[:10])).days)
    except ValueError:
        return 10_000


def is_transfer_candidate(source, destination, window_days: int | None = None) -> bool:
    """Whether two movements pass the transfer candidate gate.

    ``window_days`` defaults to ``DATE_WINDOW_DAYS``. The ingest matcher passes
    its own window so a scan can narrow the next pass without changing this
    default, which is what net worth uses.
    """
    limit = DATE_WINDOW_DAYS if window_days is None else window_days
    return (flow(source) == "source"
            and flow(destination) == "destination"
            and destination.account != source.account
            and destination.currency == source.currency
            and abs(destination.amount) == abs(source.amount)
            and days_apart(source.date, destination.date) <= limit)
