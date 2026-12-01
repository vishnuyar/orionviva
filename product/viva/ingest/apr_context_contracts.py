"""Historical import path. Definitions live in ``viva.domain.apr_context_contracts``."""
from ..domain import apr_context_contracts as _contracts

globals().update({
    name: getattr(_contracts, name)
    for name in dir(_contracts)
    if not name.startswith("__")
})
