"""Historical import path. Definitions live in ``viva.domain.instrument_parser``."""
from ..domain import instrument_parser as _parser

globals().update({
    name: getattr(_parser, name)
    for name in dir(_parser)
    if not name.startswith("__")
})
