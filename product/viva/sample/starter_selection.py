"""Choose the six-month starter slice from a five-year source ledger.

The choice is an account and period filter. It does not take the first files
the generator happens to emit.
"""
from __future__ import annotations

VERSION = "starter-h1-2021-v1"
PARENT_VERSION = "five-year-life-v1"
ACCOUNTS = ("CHECK-A", "CARD-A", "SAVE-A")
PERIOD_END = "2021-06-30"
SAVINGS_THROUGH = "2021-05-31"

# Longer phrases first, so a short name is not cut out of a longer one.
RENAMES = (
    ("Fidelity Investments", "Westmere"),
    ("Charles Schwab", "Halden Brokerage"),
    ("American Express", "Brightcard"),
    ("Rocket Mortgage", "Stonepath Lending"),
    ("Capital One", "Copperline"),
    ("Ally Savings Account", "Fieldstone Savings"),
    ("Ally Bank", "Fieldstone Bank"),
    ("Chase Total Checking", "Harborline Checking"),
    ("Chase Freedom Unlimited", "Harborline Card"),
    ("Home Depot", "Timber Mart"),
    ("State Farm", "Hearth Cover"),
    ("Starbucks", "Morning Mug"),
    ("Costco", "Warehouse Club"),
    ("Netflix", "Streambox"),
    ("Walmart", "Broadmart"),
    ("Target", "Redcart"),
    ("Amazon", "Parcel House"),
    ("Discover", "Pinemark"),
    ("Microsoft", "Lumenfield"),
    ("Chase", "Harborline Bank"),
    ("Citi", "Lakeshore"),
    ("Shell", "Pumpstop"),
    ("AT&T", "Wireline"),
)

# Spellings the reprinted pages and readings must not contain.
DENYLIST = (
    "Chase", "Microsoft", "Ally", "American Express", "Capital One",
    "Fidelity", "Schwab", "Rocket Mortgage", "loanDepot", "Discover",
    "Citi", "Apple", "Amazon", "Salesforce", "Vanguard", "AT&T",
    "Costco", "Netflix", "Starbucks", "Walmart", "Target", "Home Depot",
    "State Farm", "Shell",
)

PRODUCT_NAMES = {
    "CHECK-A": "Harborline Checking",
    "CARD-A": "Harborline Card",
    "SAVE-A": "Fieldstone Savings",
}
INSTITUTIONS = {
    "CHECK-A": "Harborline Bank",
    "CARD-A": "Harborline Bank",
    "SAVE-A": "Fieldstone Bank",
}


def select_documents(ledger):
    """Return the starter documents in source-ledger order."""
    chosen = []
    for document in ledger["documents"]:
        ref = document["account_ref"]
        if ref not in ACCOUNTS or document["period_end"] > PERIOD_END:
            continue
        if ref == "SAVE-A" and document["period_end"] > SAVINGS_THROUGH:
            continue
        chosen.append(document)
    return tuple(chosen)


def rename(value):
    """Replace real institution, employer, and merchant names."""
    text = str(value)
    for old, new in RENAMES:
        text = text.replace(old, new)
    return text


def withheld_savings(ledger):
    """The June savings statement the starter leaves out on purpose."""
    found = [document for document in ledger["documents"]
             if document["account_ref"] == "SAVE-A"
             and document["period_end"] == PERIOD_END]
    if len(found) != 1:
        raise ValueError("June savings statement is not a single source document")
    return found[0]
