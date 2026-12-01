"""Doc-type registry.

Profiles and lookup live in ``viva.domain.registry``. This module keeps that
import path, and it still composes the extraction prompt because that step
reads the ingest prompt library.
"""
from ..domain.registry import *  # noqa: F403
from ..domain.registry import _INDEX, _SEED


def extraction_prompt_for(doc_type: str) -> tuple[str, str] | None:
    """Compose the extraction prompt (text, version) a classified type's profile
    owns, or None if there is no projector for it yet. The version is the
    self-describing ``extract:<base>+<fragment>`` composite."""
    from .prompt_library import compose_extraction
    p = profile_for(doc_type)
    if p is None:
        return None
    return compose_extraction(p.extract_base, p.type_fragment)

