"""Open the six-month starter sample through the curated, no-model ingest path.

Seventeen reprinted statements are small enough to prepare in this process.
The reading, the cell check, and the posting are the sample worker's.
"""
from __future__ import annotations

import json
import os
from pathlib import Path
import re
from threading import RLock, Thread
import uuid

from ..acquisition import (
    STARTER_MANIFEST_SHA256 as MANIFEST_SHA256,
    STARTER_READINGS_SHA256 as READINGS_SHA256,
    STARTER_VERSION,
)
from .instances import PASSPHRASE, SampleBuildError, _ordinary, _write
from .resources import SourcePack, canonical, digest
from .starter_selection import VERSION

REFERENCE_DAY = "2021-06-30"
RECORDED_THROUGH = "2021-06-30"
FRAME = {
    "title": "Alex Morgan · Six-month sample",
    "detail": (
        "Alex Morgan and these January–June 2021 records are fictional. "
        "Institution and employer names are invented. The June savings statement "
        "is left out on purpose, so savings stays at its May 31, 2021 balance. "
        "This picture is read as of June 30, 2021. Your own vault is separate."
    ),
}
TOTAL_DOCUMENTS = 17
PAGE_COUNT = 17
SOURCE_EVENT_COUNT = 108
_LOCK = RLock()
_THREADS = {}
_ERRORS = set()
_ATTEMPTS = {}


def _root():
    from importlib.resources import files
    return files("viva").joinpath("sample_data", VERSION)


def _closure():
    return {"version": VERSION, "manifest_sha256": MANIFEST_SHA256,
            "readings_sha256": READINGS_SHA256, "document_count": TOTAL_DOCUMENTS,
            "page_count": PAGE_COUNT, "source_event_count": SOURCE_EVENT_COUNT}


def load_pack(root=None):
    """Return the installed starter pack, or refuse it."""
    if VERSION != STARTER_VERSION:
        raise SampleBuildError("starter sample version does not match its provenance pin")
    root = _root() if root is None else root
    try:
        return _checked(root)
    except (OSError, KeyError, TypeError, ValueError) as error:
        raise SampleBuildError("installed starter sample is invalid") from error


def _checked(root):
    from ..domain.curated_reading import decode_envelope
    from .curation import validate_pdf_cells
    if getattr(root, "is_symlink", lambda: False)():
        raise ValueError("starter resource root must be ordinary")
    members = list(root.iterdir())
    if any(getattr(entry, "is_symlink", lambda: False)() or not entry.is_file() for entry in members):
        raise ValueError("starter resource members must be ordinary files")
    manifest_bytes = root.joinpath("manifest.json").read_bytes()
    readings_bytes = root.joinpath("readings.json").read_bytes()
    closure = json.loads(root.joinpath("closure.json").read_bytes())
    if (digest(manifest_bytes) != MANIFEST_SHA256 or digest(readings_bytes) != READINGS_SHA256
            or closure != _closure()):
        raise ValueError("starter closure does not match")
    manifest = json.loads(manifest_bytes)
    readings = json.loads(readings_bytes)
    documents = tuple(manifest["documents"])
    by_id = {row["document_sha256"]: row for row in readings["readings"]}
    _shape(documents, readings, by_id, {entry.name for entry in members})
    for document in documents:
        data = root.joinpath(document["file"]).read_bytes()
        if digest(data) != document["sha256"]:
            raise ValueError("starter document digest mismatch")
        row = by_id[document["sha256"]]
        decode_envelope(canonical(row["envelope"]).decode(), row["doc_type"])
        if validate_pdf_cells(data, row["envelope"]) != document["page_count"]:
            raise ValueError("starter document page mismatch")
    return SourcePack(root, documents, by_id, SOURCE_EVENT_COUNT, VERSION,
                      MANIFEST_SHA256, READINGS_SHA256)


def _shape(documents, readings, by_id, names):
    expected = {"manifest.json", "readings.json", "closure.json"} | {row["file"] for row in documents}
    if (len(documents) != TOTAL_DOCUMENTS or names != expected
            or readings["contract"] != "curated-source-reading-v2"
            or readings["source_event_count"] != SOURCE_EVENT_COUNT
            or len(by_id) != TOTAL_DOCUMENTS
            or set(by_id) != {row["sha256"] for row in documents}
            or sum(row["page_count"] for row in documents) != PAGE_COUNT
            or any(row["file"] != Path(row["file"]).name or not row["file"].endswith(".pdf")
                   for row in documents)):
        raise ValueError("starter pack is incomplete")
    if any(row["document_id"] != document["id"]
           for document in documents
           for row in (by_id[document["sha256"]],)):
        raise ValueError("starter reading identity mismatch")


def ingest(vault, pack, on_progress=None):
    """Post every starter original. A document that does not post stops the build."""
    from datetime import datetime, timezone
    from ..ingest import capture_and_ingest, sweep
    from ..ingest.pipeline_models import POSTED
    from .curation import CuratedReader
    reader = CuratedReader(pack)
    outcomes = []
    for document in pack.documents:
        result = capture_and_ingest(
            vault.raw, vault.ledger, pack.original(document), reader,
            filename=document["file"], captured_at=datetime.now(timezone.utc).isoformat())
        if result.action != POSTED:
            raise SampleBuildError(f"starter document {document['id']} did not post")
        outcomes.append({"document_id": document["id"], "action": result.action})
        if on_progress is not None:
            on_progress({"completed_documents": len(outcomes),
                         "posted_documents": len(outcomes), "held_documents": 0})
    sweep(vault.ledger)
    return outcomes


def _base(base=None):
    from ..demo import demo_home
    return (demo_home(base) / "versioned").absolute()


def _pointer(base):
    path = base / "starter-sample-active.json"
    if not path.exists():
        return None
    _ordinary(path, False)
    value = json.loads(path.read_text())
    if (type(value) is not dict or set(value) != {"version", "instance_id"}
            or value["version"] != VERSION or type(value["instance_id"]) is not str
            or re.fullmatch(r"[0-9a-f]{32}", value["instance_id"]) is None):
        raise SampleBuildError("starter activation receipt is invalid")
    instance = base / "sample-vaults" / VERSION / value["instance_id"]
    _ordinary(instance)
    return instance


def _activate(base, instance):
    temporary = base / ("starter-pointer-" + instance.name + ".tmp")
    fd = os.open(temporary, os.O_WRONLY | os.O_CREAT | os.O_EXCL | os.O_NOFOLLOW, 0o600)
    with os.fdopen(fd, "w") as stream:
        json.dump({"version": VERSION, "instance_id": instance.name}, stream)
        stream.flush()
        os.fsync(stream.fileno())
    os.replace(temporary, base / "starter-sample-active.json")


def _progress(instance):
    if instance is None:
        return 0, 0, 0
    progress = None
    for path in sorted(instance.glob("progress-[0-9][0-9][0-9][0-9].json"), reverse=True):
        _ordinary(path, False)
        try:
            progress = json.loads(path.read_text())
        except (ValueError, OSError):
            continue
        break
    if progress is None:
        return 0, 0, 0
    values = tuple(progress.get(name, 0) for name in
                   ("completed_documents", "posted_documents", "held_documents"))
    if any(type(value) is not int or not 0 <= value <= TOTAL_DOCUMENTS for value in values):
        raise SampleBuildError("starter progress receipt is invalid")
    return values


def _ready(instance):
    path = instance / "sample-instance.json"
    if not path.exists():
        return False
    _ordinary(path, False)
    record = json.loads(path.read_text())
    return (record.get("state") == "ready" and record.get("version") == VERSION
            and record.get("documents") == TOTAL_DOCUMENTS
            and record.get("manifest_sha256") == MANIFEST_SHA256
            and record.get("readings_sha256") == READINGS_SHA256)


def _status(base):
    key = str(base)
    instance = _pointer(base) if key not in _ATTEMPTS else _ATTEMPTS[key]
    completed, posted, held = _progress(instance)
    state, phase = "preparing", "capturing" if completed else "validating"
    message = "Preparing the six-month sample."
    if instance is not None and _ready(instance):
        state = phase = "ready"
        completed = TOTAL_DOCUMENTS
        message = "The six-month sample is ready."
    elif instance is not None and (instance / "sample-failed.json").exists():
        state = phase = "failed"
        message = "The six-month sample could not be prepared. Its records have been retained."
    elif key in _ERRORS:
        state = phase = "failed"
        message = "The six-month sample could not be prepared. Its records have been retained."
    elif instance is not None and state == "preparing":
        thread = _THREADS.get(key)
        if thread is None or not thread.is_alive():
            state = phase = "failed"
            message = "The six-month sample preparation is incomplete. Its records have been retained."
    return {"state": state, "sample_version": VERSION, "completed_documents": completed,
            "total_documents": TOTAL_DOCUMENTS, "posted_documents": posted,
            "held_documents": held, "phase": phase, "message": message}


def _prepare(base):
    instance = None
    try:
        instance = _allocate(base)
        _fill(instance)
        _write(instance / "sample-instance.json", {
            "contract": "starter-sample-instance-v1", "version": VERSION, "state": "ready",
            "manifest_sha256": MANIFEST_SHA256, "readings_sha256": READINGS_SHA256,
            "documents": TOTAL_DOCUMENTS, "reference_day": REFERENCE_DAY,
            "recorded_through": RECORDED_THROUGH})
        with _LOCK:
            _activate(base, instance)
    except BaseException:
        with _LOCK:
            _ERRORS.add(str(base))
        if instance is not None and not (instance / "sample-failed.json").exists():
            _write(instance / "sample-failed.json", {"state": "failed", "reason": "preparation_failed"})


def _allocate(base):
    base.mkdir(mode=0o700, parents=True, exist_ok=True)
    _ordinary(base)
    parent = base / "sample-vaults"
    if parent.exists() or parent.is_symlink():
        _ordinary(parent)
    else:
        parent.mkdir(mode=0o700)
    root = parent / VERSION
    if root.exists() or root.is_symlink():
        _ordinary(root)
    else:
        root.mkdir(mode=0o700)
    instance = root / uuid.uuid4().hex
    instance.mkdir(mode=0o700)
    with _LOCK:
        _ATTEMPTS[str(base)] = instance
    return instance


def _fill(instance):
    from ..vault import Vault
    pack = load_pack()
    vault = Vault.open(instance / "vault", PASSPHRASE)
    try:
        def recorded(progress):
            _write(instance / f"progress-{progress['completed_documents']:04d}.json", progress)
        outcomes = ingest(vault, pack, recorded)
        if len(outcomes) != TOTAL_DOCUMENTS:
            raise SampleBuildError("starter capture is incomplete")
        return outcomes
    finally:
        vault.close()


def prepare(base=None):
    """Start preparation and return the current status. A finished pack is reused."""
    root = _base(base)
    key = str(root)
    with _LOCK:
        current = _THREADS.get(key)
        if current is not None and current.is_alive():
            return _status(root)
        existing = _status(root)
        if existing["state"] == "ready":
            return existing
        _ERRORS.discard(key)
        _ATTEMPTS[key] = None
        thread = Thread(target=_prepare, args=(root,), name="starter-sample-preparation", daemon=True)
        _THREADS[key] = thread
        thread.start()
        return _status(root)


def status(base=None):
    with _LOCK:
        try:
            return _status(_base(base))
        except (ValueError, OSError):
            return {"state": "failed", "sample_version": VERSION, "completed_documents": 0,
                    "total_documents": TOTAL_DOCUMENTS, "posted_documents": 0, "held_documents": 0,
                    "phase": "failed", "message": "The six-month sample preparation is unavailable."}


def open_ready(base=None):
    """Open the prepared starter vault and date the picture on 30 June 2021."""
    root = _base(base)
    with _LOCK:
        if _status(root)["state"] != "ready":
            raise SampleBuildError("starter preparation has not completed")
        instance = _pointer(root)
    from ..demo import _prepare_demo_read_store
    from ..vault import Vault
    vault = Vault.open(instance / "vault", PASSPHRASE, create=False)
    try:
        _prepare_demo_read_store(vault)
        vault._sample_reference_day = REFERENCE_DAY
        vault._sample_recorded_through = RECORDED_THROUGH
        return vault, False
    except BaseException:
        vault.close()
        raise
