"""Open the Financial Body sample vault for the desktop sidecar."""
from __future__ import annotations

from ..demo import _prepare_demo_read_store, demo_home
from ..sample.body_vault import (PASSPHRASE, READ_ON, VERSION, declaration,
                                 fill_body_vault)
from ..vault import Vault, holds_a_vault


def open_ready(base=None):
    """Open the Financial Body sample and date the picture on 30 June 2021."""
    root = demo_home(base) / "financial-body" / VERSION
    root.mkdir(mode=0o700, parents=True, exist_ok=True)
    directory = root / "vault"
    if not holds_a_vault(directory):
        vault = Vault.open(directory, PASSPHRASE)
        try:
            fill_body_vault(vault.ledger)
        finally:
            vault.close()
    vault = Vault.open(directory, PASSPHRASE, create=False)
    try:
        vault._financial_body_declaration = declaration()
        vault._sample_reference_day = READ_ON
        vault._sample_recorded_through = READ_ON
        _prepare_demo_read_store(vault)
        return vault, False
    except BaseException:
        vault.close()
        raise
