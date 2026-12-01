"""Observation envelopes, plus the model-JSON parser.

The types and ``validate_transition`` live in ``viva.domain.instrument_observations``.
They are re-exported here so existing callers keep their import path.
"""
from __future__ import annotations

from ..domain.instrument_observations import (
    ObservationChange,
    ObservationKind,
    Operation,
    PAYLOADS,
    validate_transition,
)
from . import instrument_contracts as c
from .instrument_parser import _object, decode, load_json


def parse_observation_json(text, doc_id, locale="en-US", currency="USD"):
    data = load_json(text)
    names = {"observation_id", "subject_id", "kind", "effective", "operation", "source", "payload", "prior_id", "schema_version"}
    _object(data, names, names - {"prior_id", "schema_version"})
    try:
        kind = ObservationKind(data["kind"])
        operation = Operation(data["operation"])
    except (ValueError, TypeError):
        raise c.ContractError("unknown observation kind or operation") from None
    if kind == ObservationKind.APR_CONTEXT:
        raise c.ContractError("APR context proposals require measured source grounding")
    context = {"doc_id": doc_id, "locale": locale, "currency": currency}
    payload = None if data["payload"] is None else decode(data["payload"], PAYLOADS[kind], **context)
    prior = data.get("prior_id")
    if prior is not None:
        prior = decode(prior, str, **context)
    return ObservationChange(
        decode(data["observation_id"], str, **context), decode(data["subject_id"], str, **context), kind,
        decode(data["effective"], c.SourcedDate, **context), operation,
        decode(data["source"], c.Source, **context), payload, prior,
        decode(data.get("schema_version", 1), int, **context))

