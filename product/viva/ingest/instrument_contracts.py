"""Historical import path. Definitions live in ``viva.domain.instrument_contracts``."""
from ..domain import instrument_contracts as _contracts

globals().update({
    name: getattr(_contracts, name)
    for name in dir(_contracts)
    if not name.startswith("__")
})
