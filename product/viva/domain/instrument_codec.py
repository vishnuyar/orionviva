"""Canonical storage codec for closed instrument values.

The ledger re-exports these functions. Keeping them here lets a read model
below the ledger encode the same bytes the ledger stores.
"""
from __future__ import annotations

import types
from dataclasses import fields, is_dataclass
from decimal import Decimal
from enum import Enum
from functools import lru_cache
from typing import Union, get_args, get_origin, get_type_hints

from .instrument_contracts import ContractError


def encode(value):
    """Canonical storage data from a typed value, never a model JSON bag."""
    if is_dataclass(value):
        return {field.name: encode(getattr(value, field.name)) for field in fields(value)}
    if isinstance(value, Enum):
        return value.value
    if isinstance(value, Decimal):
        if not value.is_finite():
            raise ValueError("nonfinite instrument value")
        return str(value)
    if type(value) is tuple:
        return [encode(item) for item in value]
    if value is None or type(value) in {str, int, bool}:
        return value
    raise ValueError("value is outside the instrument storage contract")


@lru_cache(maxsize=None)
def _storage_fields(target):
    return fields(target), get_type_hints(target)


def decode(value, target):
    """Closed typed-storage decoder; model proposals use instrument_parser."""
    origin, args = get_origin(target), get_args(target)
    if origin in (Union, types.UnionType):
        options = [option for option in args if (value is None) == (option is type(None))]
        if value is None and type(None) in options:
            return None
        if len(options) != 1:
            raise ContractError("ambiguous storage union")
        return decode(value, options[0])
    if origin is tuple:
        if type(value) is not list or len(value) > 1000:
            raise ContractError("invalid stored instrument rows")
        return tuple(decode(item, args[0]) for item in value)
    if target is Decimal:
        if type(value) is not str:
            raise ContractError("stored Decimal must be text")
        try:
            result = Decimal(value)
        except Exception:
            raise ContractError("invalid stored Decimal") from None
        if not result.is_finite():
            raise ContractError("stored Decimal must be finite")
        return result
    if isinstance(target, type) and issubclass(target, Enum):
        if type(value) is not str:
            raise ContractError("invalid stored enum")
        try:
            return target(value)
        except ValueError:
            raise ContractError("unknown stored enum") from None
    if is_dataclass(target):
        fs, hints = _storage_fields(target)
        if type(value) is not dict or set(value) != {field.name for field in fs}:
            raise ContractError("stored object has missing or extra fields")
        return target(**{name: decode(item, hints[name]) for name, item in value.items()})
    if type(value) is not target:
        raise ContractError("stored scalar has the wrong type")
    return value

