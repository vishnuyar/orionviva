"""Conservative proof presentation over structured evidence facts.

The policy decides reasons before it handles any wording. A caller supplies
the grade, exactness, boundary, records, caveat presence, freshness conclusion
and already-reviewed qualification lines owned by Python. The lines cannot
change which reason is selected: they are attached only after structured facts
have made proof required. Silence is not positive evidence, and a required
reason without honest copy is refused rather than hidden.
"""

from __future__ import annotations

import datetime
from collections.abc import Mapping, Sequence

from .models import (FigureGrade, ProofEmphasis, ProofPresentation,
                     ProofReason)


def proof_presentation_from_evidence(
    *,
    grade: FigureGrade | str | None,
    exactness: str | None,
    boundary: Mapping | None,
    record_ids: Sequence[str] | None,
    caveats: Sequence | None,
    freshness_confirmed: bool | None,
    mixed_vintage: bool | None,
    grade_qualification: str,
    inexact_qualification: str,
    missing_evidence_qualification: str,
    stale_qualification: str,
    mixed_vintage_qualification: str,
    boundary_qualifications: Sequence[str],
) -> ProofPresentation:
    """Return the compact-proof policy for structured evidence state.

    ``freshness_confirmed`` is deliberately a three-state fact.  ``True`` means
    the caller positively established that the evidence is current at the
    relevant boundary; ``False`` means it positively established staleness;
    ``None`` means the product has no structured staleness ruling.  The policy
    invents no age threshold to turn an evidence date into that ruling.
    ``mixed_vintage`` is the separate boolean already owned by composed ledger
    values and net-worth lines; it is never rediscovered from caveat copy.
    """
    reasons: list[ProofReason] = []

    def require(reason: ProofReason) -> None:
        if reason not in reasons:
            reasons.append(reason)

    try:
        evidence_grade = FigureGrade(grade) if grade is not None else None
    except (TypeError, ValueError):
        evidence_grade = None
    if evidence_grade is None:
        require(ProofReason.MISSING_EVIDENCE)
    elif evidence_grade is FigureGrade.CONFLICTED:
        require(ProofReason.CONFLICT)
    elif evidence_grade is FigureGrade.UNVERIFIED:
        require(ProofReason.UNCERTAIN_BASIS)

    if exactness == "rounded":
        require(ProofReason.INEXACT)
    elif exactness != "exact":
        require(ProofReason.MISSING_EVIDENCE)

    if not isinstance(caveats, Sequence) or isinstance(caveats, (str, bytes)):
        require(ProofReason.MISSING_EVIDENCE)
    elif caveats:
        require(ProofReason.CAVEAT)

    if boundary is None or not isinstance(boundary, Mapping):
        require(ProofReason.MISSING_EVIDENCE)
    elif not isinstance(boundary.get("whole"), bool):
        require(ProofReason.MISSING_EVIDENCE)
    elif (not boundary["whole"] or boundary.get("unmeasured")
          or boundary.get("unposted")):
        require(ProofReason.INCOMPLETE_COVERAGE)

    if not isinstance(record_ids, Sequence) or isinstance(record_ids, (str, bytes)):
        require(ProofReason.MISSING_EVIDENCE)
    elif (not record_ids or any(
        not isinstance(record_id, str) or not record_id.strip()
        for record_id in record_ids
    )):
        require(ProofReason.MISSING_EVIDENCE)

    if freshness_confirmed is False:
        require(ProofReason.STALE_BOUNDARY)
    elif freshness_confirmed is not True and mixed_vintage is not True:
        require(ProofReason.MISSING_EVIDENCE)

    if mixed_vintage is True:
        require(ProofReason.MIXED_VINTAGE)
    elif mixed_vintage is not False:
        require(ProofReason.MISSING_EVIDENCE)

    if reasons:
        copy_for = {
            ProofReason.CONFLICT: (grade_qualification,),
            ProofReason.UNCERTAIN_BASIS: (grade_qualification,),
            ProofReason.INEXACT: (inexact_qualification,),
            ProofReason.CAVEAT: caveats,
            ProofReason.STALE_BOUNDARY: (stale_qualification,),
            ProofReason.MIXED_VINTAGE: (mixed_vintage_qualification,),
            ProofReason.INCOMPLETE_COVERAGE: boundary_qualifications,
            ProofReason.MISSING_EVIDENCE: (missing_evidence_qualification,),
        }
        qualifications: list[str] = []
        for reason in reasons:
            lines = copy_for[reason]
            if not isinstance(lines, Sequence) or isinstance(lines, (str, bytes)):
                raise ValueError(
                    f"required proof reason {reason.value} has no qualification")
            usable = tuple(
                line for line in lines
                if isinstance(line, str) and line.strip()
            )
            if not usable:
                raise ValueError(
                    f"required proof reason {reason.value} has no qualification")
            for line in usable:
                if line not in qualifications:
                    qualifications.append(line)
        return ProofPresentation(
            ProofEmphasis.REQUIRED, tuple(reasons), tuple(qualifications))
    return ProofPresentation(ProofEmphasis.ROUTINE)


def _calendar_day(value: str) -> datetime.date | None:
    """A real ISO calendar day, or None when the text is not one."""
    text = str(value or "").strip()
    if len(text) != 10 or text[4] != "-" or text[7] != "-":
        return None
    try:
        year, month, day = int(text[0:4]), int(text[5:7]), int(text[8:10])
        parsed = datetime.date(year, month, day)
    except ValueError:
        return None
    return parsed if parsed.isoformat() == text else None


def freshness_confirmed_on(evidence_dates: Sequence[str], read_on: str) -> bool | None:
    """A filed statement is current for the latest month those dates cover.

    Positive when every evidence day is a real calendar day on or before
    ``read_on`` and every day falls in that set's latest month. A statement
    closed last month, read today, is current for the month it covers: the
    as-of date is the measurement. A blank day, a day that is not a calendar
    day, a day after the read, or days that span more than one month are not
    a positive ruling. An older month is not called stale here. Mixed vintage
    and a coverage gap stay separate facts, so a missing later statement is
    not hidden by calling the month that was filed current.
    """
    current = _calendar_day(read_on)
    parsed = tuple(_calendar_day(day) for day in evidence_dates)
    days = tuple(day for day in parsed if day is not None)
    if current is None or not parsed or len(days) != len(parsed):
        return None
    if any(day > current for day in days):
        return None
    latest = max(day.year * 12 + day.month for day in days)
    if any(day.year * 12 + day.month != latest for day in days):
        return None
    return True


__all__ = ["freshness_confirmed_on", "proof_presentation_from_evidence"]
