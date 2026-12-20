"""Ingest reuses owned history instead of recopying and rebuilding it."""
from datetime import datetime, timezone

from viva.ingest import capture_and_ingest
from viva.investment import prefix_proofs
from viva.ledger.events import Event
from viva.ledger.projection import LedgerProjection
from viva.sample.curation import CuratedReader
from viva.sample.instances import PASSPHRASE
from viva.sample.resources import load_pack
from viva.vault import Vault


def _ingest_prefix(tmp_path, limit):
    pack = load_pack()
    vault = Vault.open(tmp_path / 'vault', PASSPHRASE)
    reader = CuratedReader(pack)
    for document in pack.documents[:limit]:
        capture_and_ingest(
            vault.raw, vault.ledger, pack.original(document), reader,
            filename=document['file'],
            captured_at=datetime.now(timezone.utc).isoformat())
    return pack, vault, reader


def test_owned_prefix_extension_matches_a_fresh_proof_index():
    source = (
        Event('First', '2021-01-01', {'n': 1}, event_id='first'),
        Event('Second', '2021-01-02', {'n': 2}, event_id='second'),
    )
    owned = prefix_proofs._OwnedEvidence(source[:1])
    successor = owned._succeed(source)
    fresh = prefix_proofs.PrefixProofIndex(source)
    assert successor is not None
    for count in range(len(source) + 1):
        assert successor.proof(count) == fresh.proof(count)
    mutated = list(source)
    mutated[0].body['n'] = 99
    assert owned._succeed(mutated) is None
    assert successor._owned_events()[0].body['n'] == 1


def test_incremental_investment_apply_matches_complete_replay(tmp_path):
    _, vault, _ = _ingest_prefix(tmp_path, 13)
    live = vault.ledger.projection()
    replay = LedgerProjection(vault.ledger.events())
    assert live.core._measurement_sources.investment_lifecycle_invalid is False
    assert live.positions() == replay.positions()
    for account in live.accounts():
        assert live.balance(account) == replay.balance(account)
    vault.close()


def test_later_checking_ingest_does_not_rebuild_the_full_projection(tmp_path, monkeypatch):
    pack, vault, reader = _ingest_prefix(tmp_path, 25)
    constructions = []
    original = LedgerProjection.__init__

    def counted(self, *args, **kwargs):
        constructions.append(1)
        return original(self, *args, **kwargs)

    monkeypatch.setattr(LedgerProjection, '__init__', counted)
    document = pack.documents[25]
    assert document['family'] == 'checking'
    before = len(tuple(vault.ledger.events()))
    capture_and_ingest(
        vault.raw, vault.ledger, pack.original(document), reader,
        filename=document['file'],
        captured_at=datetime.now(timezone.utc).isoformat())
    added = len(tuple(vault.ledger.events())) - before
    assert added > 0
    # Historical payroll lookups may still construct a projection, but a
    # checking statement must not rebuild the fold once per history event.
    assert len(constructions) < added
    vault.close()


def test_later_checking_ingest_extends_owned_proofs_instead_of_reencoding_history(
        tmp_path, monkeypatch):
    pack, vault, reader = _ingest_prefix(tmp_path, 25)
    installs = []
    original = prefix_proofs.PrefixProofIndex._install

    def counted(self, owned_events):
        installs.append(len(tuple(owned_events)))
        return original(self, owned_events)

    monkeypatch.setattr(prefix_proofs.PrefixProofIndex, '_install', counted)
    document = pack.documents[25]
    before = len(tuple(vault.ledger.events()))
    capture_and_ingest(
        vault.raw, vault.ledger, pack.original(document), reader,
        filename=document['file'],
        captured_at=datetime.now(timezone.utc).isoformat())
    # A full install recopies and reencodes the owned history. Later checking
    # ingest may still open a small number of owners, but not one per event.
    assert len(installs) <= 24
    vault.close()
