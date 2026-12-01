"""Closed vocabulary of cash activity on a brokerage statement.

The ledger's posting rules and the brokerage parser both name these kinds.
One definition keeps a kind the parser accepts the same kind a posting can record.
"""

BROKERAGE_CASH_IN = frozenset({"contribution", "dividend", "interest", "sell"})
BROKERAGE_CASH_OUT = frozenset({"withdrawal", "fee", "buy"})
BROKERAGE_ACTIVITY_KINDS = BROKERAGE_CASH_IN | BROKERAGE_CASH_OUT
