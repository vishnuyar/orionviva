"""Net worth — a curve, not a number with a date attached.

    net_worth(proj)                 the latest date there is evidence for
    net_worth(proj, "2026-03-31")   ... and any other date
    series(proj)                    the whole curve

Net worth is a function of date: `net_worth(D)` is every account's last-known
measurement at or before D. It needs no event type of its own — the ledger is
already an append-only log of dated observations, so this is a projection.

A depository balance here is the **observed closing balance** the issuer
attested, not the sum of postings the ledger holds: a statement's closing
balance is a measurement, while a sum of postings over a run that may be missing
a month is a derivation from incomplete data.
"""

from __future__ import annotations

from dataclasses import dataclass, field
from decimal import Decimal, InvalidOperation

from .events import ASSERTED, CORROBORATED, ISSUED, VERIFIED, UNVERIFIED
from .projection import MIXED
from .projection.movements import money_effect
from .postings import MAJOR_UNCATEGORIZED
from .transfer_candidate import is_transfer_candidate

ASSET_ROOT = "Assets:"
LIABILITY_ROOT = "Liabilities:"


@dataclass
class NetWorthLine:
    """One account's contribution to one point on the curve.

    `amount` is signed FOR NET WORTH: positive is something you own, negative
    something you owe. That is not how the ledger stores a card, whose balance
    is money owed held as a positive magnitude, so the side is decided by the
    account's KIND rather than by the sign of the number (see `_side`).

    `as_of` is the date this figure was measured, usually earlier than the point
    it belongs to. Where the line composes several measurements it is the
    oldest of them, and `mixed_vintage` says that they were not all taken on
    one day — a fact about the figure rather than a doubt about it."""
    account: str
    amount: Decimal
    currency: str
    as_of: str
    grade: str
    origin: str
    kind: str
    proves: str = ""          # the document behind the figure
    mixed_vintage: bool = False

    @property
    def provable(self) -> bool:
        """True at grade `corroborated` — the attesting document is held and the
        arithmetic checks. Net worth reads the existing grade rather than a
        second issued/asserted vocabulary."""
        return self.grade == CORROBORATED


@dataclass
class NetWorthPoint:
    as_of: str
    lines: list = field(default_factory=list)
    missing: list = field(default_factory=list)
    # Real accounts that contributed nothing to this point, and why.
    skipped: list = field(default_factory=list)
    # Documents read but not posted. They may name an account that does not
    # exist yet, so they cannot appear in `skipped`.
    held: list = field(default_factory=list)
    # Audit references travel through existing tool record ids, not prose.
    _unresolved_source_ids: list = field(default_factory=list, repr=False)

    @property
    def complete(self) -> bool:
        """False when something known to be owed has no usable figure, or when a
        document is read and not posted — the total is then partial."""
        return not self.missing and not self.held

    @property
    def oldest_input(self) -> str:
        """The stalest measurement this point rests on, or '' with no lines."""
        return min((ln.as_of for ln in self.lines), default="")

    def by_currency(self) -> dict:
        """Per-currency subtotals — ``{currency: {assets, liabilities, net,
        provable}}`` — and no grand total.

        There is no FX source with a date, a provenance and a grade of its own,
        so a converted total would be a figure no document attests."""
        out: dict[str, dict] = {}
        for ln in self.lines:
            row = out.setdefault(ln.currency, {
                "assets": Decimal("0"), "liabilities": Decimal("0"),
                "net": Decimal("0"), "provable": Decimal("0")})
            if ln.amount >= 0:
                row["assets"] += ln.amount
            else:
                row["liabilities"] += -ln.amount
            row["net"] += ln.amount
            if ln.provable:
                row["provable"] += ln.amount
        return out

    def to_dict(self) -> dict:
        return {
            "as_of": self.as_of, "complete": self.complete,
            "oldest_input": self.oldest_input,
            "by_currency": {c: {k: str(v) for k, v in row.items()}
                            for c, row in self.by_currency().items()},
            "lines": [{"account": ln.account, "amount": str(ln.amount),
                       "currency": ln.currency, "as_of": ln.as_of,
                       "grade": ln.grade, "origin": ln.origin, "kind": ln.kind,
                       "provable": ln.provable, "proves": ln.proves,
                       "mixed_vintage": ln.mixed_vintage}
                      for ln in sorted(self.lines, key=lambda l: l.account)],
            "missing": self.missing, "skipped": self.skipped,
            "held": self.held}


def _side(kind: str, balance: Decimal) -> Decimal:
    """The contribution of a balance to net worth, decided by account KIND.

    A `liability` balance is money owed, so it is negated rather than
    absolute-valued: an overpaid card carries a negative owed figure and is
    genuinely an asset, which `abs()` would book as a debt."""
    return -balance if kind == "liability" else balance


# --- the pieces of one point -------------------------------------------------

def _inactive_accounts(proj):
    """Correction-only relationships can become inactive without deleting history."""
    return proj.inactive_accounting_accounts() if hasattr(proj, "inactive_accounting_accounts") else set()


def recorded_shares(ruling):
    """Only explicit, attested allocations can divide a recorded total."""
    legs = ruling.get("legs") or []
    if len(legs) < 2 or ruling.get("by") not in ("human", "human_rule", "document"):
        return None
    if ruling.get("grade") not in ("verified", "corroborated"):
        return None
    try:
        shares = [Decimal(str(leg.get("share", ""))) for leg in legs]
    except (InvalidOperation, ValueError, TypeError):
        return None
    if any(not share.is_finite() or share < 0 for share in shares) or sum(shares, Decimal("0")) != 1:
        return None
    return list(zip(legs, shares))


def unresolved_counterpart(proj, recorded_account: str, account: str, as_of: str, currency: str) -> bool:
    """A registered clearing identity needs independent holding authority.

    Aliasing a bucket does not itself establish a holding. A dated measurement
    or an opened person-asserted named holding can establish the destination;
    neither author nor classification grade can replace that authority.
    """
    generic = MAJOR_UNCATEGORIZED["asset"]
    if recorded_account != generic and account != generic:
        return False
    infos = {info.account: info for info in proj.account_infos()}
    info = infos.get(account)
    if info is None or (info.opened_at and info.opened_at[:10] > as_of):
        return True
    if any(value.currency == currency for value in proj.composed_values(account, as_of)):
        return False
    if (account != generic and info.origin == ASSERTED and info.opened_at
            and info.currency == currency):
        return False
    return True


class _IssuedTransferIndex:
    """Unlinked movements on issued accounts, grouped by currency and magnitude.

    Built on the first lookup and kept when the grouping is empty, so one
    net-worth point walks the ledger once even when nothing could be a
    counterpart."""

    def __init__(self) -> None:
        self._groups: dict | None = None

    def candidates(self, proj, issued: set, movement):
        if self._groups is None:
            groups: dict = {}
            for other in proj.movements():
                if not other.linked and other.account in issued:
                    groups.setdefault((other.currency, abs(other.amount)), []).append(other)
            self._groups = groups
        return self._groups.get((movement.currency, abs(movement.amount)), ())


def measured_counterpart(proj, m, issued: set, as_of: str,
                         index: _IssuedTransferIndex) -> str:
    """The issued account whose measured balance may already hold ``m``'s money.

    A ruling can name a holding that no document measures while the other side
    of the same movement sits, unlinked, on an issued account whose statement
    closed after it arrived. That closing balance already contains the money,
    so a cost line for the named holding would count it a second time. Returns
    that account, or '' when no measured counterpart exists. When several
    qualify, the lexicographically first is returned, so the in-memory fold and
    the SQL read store name the same account. ``index`` caches the candidate
    movements for this point."""
    found = []
    for other in index.candidates(proj, issued, m):
        if other.account == m.account or other.date > as_of:
            continue
        if not (is_transfer_candidate(m, other) or is_transfer_candidate(other, m)):
            continue
        if any(value.currency == m.currency and value.dates
               and max(value.dates) >= other.date
               for value in proj.composed_values(other.account, as_of)):
            found.append(other.account)
    return min(found) if found else ""


def _asserted_lines(proj, as_of: str):
    """Accounts a person's rulings brought into being. Returns
    ``(lines, missing, unresolved source ids)``.

    Registered unresolved asset counterparts disclose coverage, not a holding.
    Identified counterpart accounts retain these cases:

    * ``Assets:`` with every contributing movement decided — a line at **cost**,
      what was paid, never a present-day value. Badged `asserted`.
    * ``Assets:`` where any movement was ``MIXED`` — the cash is a fact, but how
      much of it bought equity is not. Goes to `missing`, naming what would fix
      it.
    * ``Assets:`` whose money also sits, unlinked, on an issued account measured
      after it arrived — not counted again. Goes to `missing`, naming that
      account.
    * ``Liabilities:`` — always refused from cash flow alone, because money
      reaching a lender says nothing about the balance owed. Goes to `missing`
      with the ask and the document that would answer it.
    """
    groups: dict[tuple, dict] = {}
    unresolved: dict[tuple, list] = {}
    unresolved_keys: set = set()
    contained: dict[str, set] = {}
    counterpart_index = _IssuedTransferIndex()
    component_groups: set[tuple] = set()
    inactive = _inactive_accounts(proj)
    rulings = {(row["scope"], row["subject"]): row for row in proj.rulings()}

    infos = {info.account: info for info in proj.account_infos()}
    issued = {info.account for info in infos.values() if info.origin == ISSUED}
    for m in proj.movements():
        if not m.ruling_account or m.date > as_of or m.ruling_account in inactive:
            continue
        ruling = rulings.get(("movement", m.key))
        if ruling is None:
            ruling = next((rulings[("merchant", key)]
                           for key in proj.merchant_keys_of(m)
                           if ("merchant", key) in rulings), {})
        shares = recorded_shares(ruling)
        aliases = proj.account_aliases()
        if shares is not None:
            contributions = [(aliases.get(leg.get("account", ""), leg.get("account", "")), share, leg.get("account", ""))
                             for leg, share in shares if leg.get("major") in ("asset", "liability")]
        elif len(ruling.get("legs") or []) > 1:
            contributions = [(aliases.get(leg.get("account", ""), leg.get("account", "")), Decimal("1"), leg.get("account", ""))
                             for leg in ruling["legs"] if leg.get("major") in ("asset", "liability")]
        else:
            leg = next(iter(ruling.get("legs") or []), {})
            contributions = [(m.ruling_account, Decimal("1"), leg.get("account", m.ruling_account))]
        for account, share, recorded_account in contributions:
            if share == 0 or not account or account in inactive:
                continue
            if unresolved_counterpart(proj, recorded_account, account, as_of, m.currency):
                group = (MAJOR_UNCATEGORIZED["asset"], m.currency)
                unresolved.setdefault(group, []).append(m)
                if len(ruling.get("legs") or []) > 1:
                    component_groups.add(group)
                continue
            if not account or account in issued or account in inactive:
                continue
            info = infos.get(account)
            if (info is not None and info.origin == ASSERTED
                    and info.kind == "depository"
                    and any(value.currency == m.currency
                            for value in proj.composed_values(account, as_of))):
                continue
            # The money may already be inside another account's measured
            # balance: disclose that instead of adding it again at cost.
            if account.startswith(ASSET_ROOT):
                measured = measured_counterpart(proj, m, issued, as_of, counterpart_index)
                if measured:
                    contained.setdefault(account, set()).add(measured)
                    unresolved_keys.add(m.key)
                    continue
            # A resolved clearing destination already measured contributes its
            # observation, never a second cash-derived holding.
            if (recorded_account == MAJOR_UNCATEGORIZED["asset"]
                    or account == MAJOR_UNCATEGORIZED["asset"]):
                if any(value.currency == m.currency
                       for value in proj.composed_values(account, as_of)):
                    continue
            g = groups.setdefault((account, m.currency), {
                "paid": Decimal("0"), "as_of": "", "reliable": True, "inferred": False})
            # Signed cost counts only the attested asset component and allows
            # its refund to reduce the same cost, without inventing a value.
            g["paid"] += -money_effect(m) * share
            if ruling.get("by") not in ("human", "human_rule", "document"):
                g["inferred"] = True
            g["as_of"] = max(g["as_of"], m.date)
            if (m.nature == MIXED or len(ruling.get("legs") or []) > 1) and shares is None:
                g["reliable"] = False

    return _asserted_results(groups, unresolved, component_groups, contained, unresolved_keys)


def _asserted_results(groups, unresolved, component_groups, contained, unresolved_keys):
    """Lines, disclosures and source ids for one asserted-cost fold."""
    lines, missing = [], []
    for (account, currency), movements in sorted(unresolved.items()):
        names = {"depository": "bank account", "liability": "debt account",
                 "investment": "investment account"}
        roles = ", ".join(sorted({names.get(m.kind, "account") for m in movements}))
        treatment = ("includes a transfer component" if (account, currency) in component_groups
                     else "was treated as a transfer")
        missing.append({
            "account": account,
            "why": f"Some {currency} {roles} activity {treatment}. "
                   "The records do not establish what remains held or whether it is "
                   "already included in another measured balance.",
            "ask": "",
            "would_fix": "identify what remains held or establish that the destination is already measured"})
    for account, measured in sorted(contained.items()):
        missing.append({
            "account": account,
            "why": "money recorded as moving here also appears, unlinked, on "
                   + ", ".join(sorted(measured))
                   + ", whose measured balance may already include it, so it is "
                   "not counted again",
            "ask": "",
            "would_fix": "confirm or reject the suggested transfer, or name the "
                         "measured account it went to"})
    for (account, currency), g in groups.items():
        if account.startswith(LIABILITY_ROOT):
            missing.append({
                "account": account, "why": "cash paid does not tell us the balance owed",
                "ask": "Roughly what do you owe on this?",
                "would_fix": "the loan or mortgage statement"})
            continue
        if not g["reliable"]:
            missing.append({
                "account": account,
                "why": "the amount allocated to this asset is not recorded",
                "ask": "",
                "would_fix": "recorded component amounts or an explicit allocation"})
            continue
        if account.startswith(ASSET_ROOT) and g["paid"] < 0:
            missing.append({
                "account": account,
                "why": "recorded returns or repayments exceed the known acquisition cost",
                "ask": "Check the loan amount and the movements marked as repayments.",
                "would_fix": "a corrected loan or repayment treatment"})
            continue
        # Settled receivables do not appear as current account lines.
        if g["paid"] == 0:
            continue
        lines.append(NetWorthLine(
            account=account, amount=g["paid"], currency=currency,
            # Inferred meaning stays unverified even when the source payment
            # reconciles. A person's account treatment remains verified, but
            # neither becomes a document-corroborated asset valuation.
            as_of=g["as_of"], grade=UNVERIFIED if g["inferred"] else VERIFIED,
            origin=ASSERTED, kind="asserted"))
    return lines, missing, sorted({m.key for movements in unresolved.values() for m in movements}
                                  | unresolved_keys)


def _asserted_asset_lines(proj, as_of: str, valued: set):
    """Assets the person asserted, as ``(lines, gaps, superseded)``.

    An asserted asset with a stated gating figure becomes a line at cost,
    graded ``verified`` and origin ``asserted``; one without becomes a
    disclosed gap naming the question that closes it. ``superseded`` are
    accounts whose cash-derived line the stated figure replaces.

    Reads only what was known at ``as_of``, so a later answer does not change
    an earlier point."""
    from .. import schemas
    from ..env import jurisdiction_from_env
    from ..interview import attributes
    from .events import ASSERTED as _ASSERTED
    answers = attributes(proj, as_of=as_of)
    # The SAME fallback the interview uses. Two readers of one pack that
    # resolved it differently would demand a figure through one door and refuse
    # to record it at the other.
    here = jurisdiction_from_env()
    lines, gaps, superseded = [], [], set()
    inactive = _inactive_accounts(proj)
    for info in proj.account_infos():
        account = info.account
        if account in inactive:
            continue
        # Only what the PERSON says they hold. An issued account is valued from
        # its statements, and announcing a gap on one would be a second, louder
        # answer to a question its documents already settle.
        if not account.startswith(ASSET_ROOT) or info.origin != _ASSERTED:
            continue
        if proj.account_aliases().get(account, account) != account:
            continue
        answered = answers.get(account, {})
        stated = _stated_cost(proj, info, answered, here)
        if account in valued:
            # A stated cost replaces the cash-derived line for this account
            # rather than adding to it.
            if stated is not None:
                lines.append(stated)
                superseded.add(account)
            continue
        # The curve grows forward: a thing disclosed before it existed would be
        # a claim about a date it does not apply to.
        opened = (info.opened_at or "")[:10]
        if opened and opened > as_of:
            continue
        if stated is not None:
            lines.append(stated)
            continue
        gaps.append(_gap_for(proj, info, answered, here))
    return lines, gaps, superseded


def _schema_for_account(proj, info, here):
    """The schema for an account, resolved where its instrument lives — or
    where the vault is, when nobody has said."""
    from .. import schemas
    where = info.jurisdiction or here
    return schemas.schema_for(
        schemas.kind_of_account(info.account, where, ledger_kind=info.kind,
                                doc_types=proj.document_types_of(info.account)),
        where)


def _gating(schema, answered):
    """The questions whose answers let net worth carry the thing, and that
    apply given what is already known. A conditional essential — a term
    deposit's principal — is not owed on an account it was never about."""
    if schema is None:
        return []
    return [q for q in schema.questions
            if q.gates_net_worth and q.required(answered)]


def _stated_cost(proj, info, answered, here):
    """The line an asserted asset earns from what the person stated, or None.

    None is never silence — the caller turns it into a disclosed gap."""
    schema = _schema_for_account(proj, info, here)
    gating = _gating(schema, answered)
    if not gating:
        return None
    answer = answered.get(gating[0].key)
    if answer is None or any(q.key not in answered for q in gating):
        return None
    amount = _stated_amount(answer.get("value"))
    if amount is None:
        return None
    return NetWorthLine(
        # One line per account, never one per question: a point holds one
        # contribution per account, and two would read as two things.
        account=info.account, amount=amount,
        currency=answer.get("currency") or info.currency,
        as_of=(_dated_at(schema, answered) or answer.get("at")
               or (info.opened_at or "")[:10]),
        # Their word, which no document has checked — so it stays outside the
        # provable subtotal until one does.
        grade=VERIFIED, origin=ASSERTED, kind="asserted")


def _gap_for(proj, info, answered, here) -> dict:
    """What is missing, said plainly — including when the missing thing is the
    QUESTION. An asset the pack cannot yet ask about is still disclosed rather
    than omitted, because "I have no way to ask about this one" is an honest
    answer where inventing a zero is not."""
    schema = _schema_for_account(proj, info, here)
    want = next((q for q in _gating(schema, answered) if q.key not in answered),
                None)
    if want is None:
        return {
            "account": info.account,
            "why": "you've told me this exists; I have no way to ask what it "
                   "cost yet, so I am not carrying it",
            "ask": "",
            "would_fix": "a schema for this kind of thing"}
    return {
        "account": info.account,
        # The gap is about what the thing cost, never about what it is worth
        # today — that is a different claim, and not one this product makes.
        "why": "you've told me this exists; nobody has told me what it cost",
        "ask": want.asks,
        "would_fix": (want.corroborated_by[0] if want.corroborated_by
                      else "the paperwork for it")}


def _stated_amount(value):
    """A figure the ledger can stand behind, or None.

    None is never silence: the caller turns it back into a disclosed gap, so a
    value that cannot be read is reported rather than dropped."""
    try:
        amount = Decimal(str(value))
    except Exception:                                  # noqa: BLE001 - not a figure
        return None
    return amount if amount.is_finite() else None


def _dated_at(schema, answered) -> str:
    """When the thing was acquired, if the schema collects it — the value time
    the figure belongs to, rather than the day it was typed."""
    for q in schema.questions:
        if q.dates_net_worth and q.key in answered:
            return str((answered.get(q.key) or {}).get("value", ""))[:10]
    return ""


# --- the curve ---------------------------------------------------------------

def change_dates(proj) -> list[str]:
    """Every date on which net worth can move, sorted: a statement closed, a
    holding was measured, or a ruling was made. Evaluating between them repeats
    a point, so the curve is exactly as long as its evidence."""
    dates: set[str] = set()
    inactive = _inactive_accounts(proj)
    for account in proj.accounts():
        if account in inactive:
            continue
        st = proj._state(account)
        dates.update(d for d, *_ in st.closings)
        for observations in st.position_history.values():
            dates.update(ob["as_of"] for ob in observations)
    dates.update(m.date for m in proj.movements() if m.ruling_account and m.ruling_account not in inactive)
    # An asset a person told us about is a change even before any money moves
    # through it: from that date the curve is either carrying it or saying it
    # cannot, and both are answers. Without this the point does not exist and
    # the gap could not be disclosed at all.
    for account in proj.accounts():
        if account in inactive:
            continue
        info = proj.account_info(account)
        if info.origin == ASSERTED and info.opened_at:
            dates.add(info.opened_at[:10])
    # And on the day the person states what one of them cost.
    from .events import SCOPE_ATTRIBUTE
    for ruling in proj.rulings(SCOPE_ATTRIBUTE):
        if str(ruling.get("subject", "")).rpartition(":")[0] in inactive:
            continue
        at = str(ruling.get("occurred_at", ""))[:10]
        if at:
            dates.add(at)
    return sorted(d for d in dates if d)


def net_worth(proj, as_of: str | None = None) -> NetWorthPoint:
    """One point on the curve. With no date, the latest one we have evidence for."""
    dates = change_dates(proj)
    if as_of is None:
        as_of = dates[-1] if dates else ""
    point = NetWorthPoint(as_of=as_of)
    for hold in proj.open_holds():
        point.held.append({"doc_id": hold.get("doc_id", ""),
                           "reason": hold.get("reason", ""),
                           "why": "read but not posted, so nothing it attests is in this figure"})
    if not as_of:
        return point

    inactive = _inactive_accounts(proj)
    for account in proj.accounts():
        if account in inactive:
            continue
        info = proj.account_info(account)
        st = proj._state(account)
        if info.kind not in ("depository", "liability", "investment"):
            continue

        # One account is one line. A brokerage's cash and its securities are
        # one thing a person owns, so they compose into one value, dated by the
        # oldest measurement under it and graded by the weakest — the same rule
        # every other read of that account states it by. Holdings in a currency
        # the cash is not in stay a line of their own, because nothing here
        # converts between currencies.
        composed = proj.composed_values(account, as_of)
        if not composed:
            # An account held but not valuable at this date: named in `skipped`
            # so the point says what it does not include.
            later = min((d for d, *_ in st.closings if d > as_of), default="")
            point.skipped.append({
                "account": account, "kind": info.kind,
                "why": (f"no statement on or before this date — the first is {later}"
                        if later else
                        "no balance has ever been observed for this account; if "
                        "its statements were held (parked or unreconciled), they "
                        "are not in your net worth")})
            continue
        for value in composed:
            point.lines.append(NetWorthLine(
                account=account, amount=_side(info.kind, value.amount),
                currency=value.currency, as_of=value.as_of, grade=value.grade,
                origin=info.origin or ISSUED, kind=info.kind,
                proves=value.proves, mixed_vintage=value.mixed_vintage))

    asserted, missing, point._unresolved_source_ids = _asserted_lines(proj, as_of)
    point.lines.extend(asserted)
    point.missing.extend(missing)
    valued = ({ln.account for ln in point.lines}
              | {row["account"] for row in point.missing})
    stated, gaps, superseded = _asserted_asset_lines(proj, as_of, valued)
    point.lines = [ln for ln in point.lines if ln.account not in superseded]
    point.lines.extend(stated)
    point.missing.extend(gaps)
    return point


def series(proj) -> list[NetWorthPoint]:
    """The whole curve, earliest evidence to latest.

    An earlier point never changes when a later document arrives: each point
    reads only measurements dated at or before itself, so the curve grows
    forward and history is stable."""
    return [net_worth(proj, d) for d in change_dates(proj)]
