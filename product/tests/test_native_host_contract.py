"""Acceptance checks for the sidecar's declared operation contract.

The subject is the Python sidecar and the Rust host that speaks to it, plus one
literal on the far side of the boundary: the refusal code the interface reads a
reply by. Whether the interface sends the operation names and payload fields
the sidecar serves is still the Node checker's half.
"""

from __future__ import annotations

import ast
import io
import json
import re
from pathlib import Path

import pytest

from viva.desktop_bridge.__main__ import Sidecar, _open_vault
from viva.desktop_bridge.handlers import (ACTIVITY_OPERATIONS,
                                           CONVERSATION_OPERATIONS,
                                           DOCUMENTS_OPERATIONS,
                                           MAINTENANCE_OPERATIONS,
                                           OBLIGATIONS_OPERATIONS,
                                           PLANS_OPERATIONS,
                                           RESCAN_OPERATIONS,
                                           SETTINGS_OPERATIONS,
                                           TRANSFER_OPERATIONS,
                                           default_handlers,
                                           handlers_for_opened_vault)
from viva.desktop_bridge.rpc import dispatch_frame
from viva.desktop_bridge.surface_read import _read_request
from viva.desktop_bridge.bulk_documents import _paths as _bulk_paths
from viva.surface import (
    BRIDGE_HANDSHAKE,
    BRIDGE_OPEN_DEMO_VAULT,
    BRIDGE_OPEN_VAULT,
    LIFECYCLE_READ,
    SETTINGS_READ,
    CURRENT_PROTOCOL,
    SURFACE_CAPABILITIES,
    SURFACE_READ,
    operation_names,
)


ROOT = Path(__file__).parents[2]
TAURI_DIR = ROOT / "desktop" / "src-tauri"
TAURI_CONFIG = TAURI_DIR / "tauri.conf.json"
HOST_SOURCE = TAURI_DIR / "src" / "main.rs"
BRIDGE_PACKAGE = ROOT / "product" / "viva" / "desktop_bridge"
INTERFACE_CONTRACTS = ROOT / "desktop" / "src" / "bridge" / "contracts.ts"
SIDECAR_NAME = "viva-desktop-bridge"

# Where the interface declares the one refusal code it reads as the sidecar
# having taken a request and said no. The value is read out rather than written
# here, so this compares two declarations instead of restating one.
REFUSAL_DECLARATION = re.compile(r'export const REQUEST_REFUSED = "([^"]+)"')

# The reviewed payload contract: what each operation accepts from a caller.
PAYLOAD_FIELDS: dict[str, set[str]] = {
    "viva.documents.preview.read": {"document_id", "page"},
    "viva.documents.imports.read": {"list_sessions", "session_id", "inspect"},
    BRIDGE_HANDSHAKE: set(),
    # `create` is the person's own word for making a vault where they said to.
    # It defaults to false, so a path typed with a letter wrong is refused
    # rather than answered with a brand-new empty vault.
    BRIDGE_OPEN_VAULT: {"vault_directory", "passphrase", "create"},
    BRIDGE_OPEN_DEMO_VAULT: {"sample_version"},
    "bridge.sample.prepare": {"sample_version"},
    "bridge.sample.status": {"sample_version"},
    SURFACE_CAPABILITIES: set(),
    SURFACE_READ: {"surface", "parameters", "job_id"},
    CONVERSATION_OPERATIONS["answer"]: {"question_id", "said"},
    CONVERSATION_OPERATIONS["confirm"]: {"proposal_id", "said", "asked"},
    CONVERSATION_OPERATIONS["decline"]: {"question_id", "reason"},
    # One field, and that is the whole fence: a caller with nowhere to put an
    # identity cannot assert one, so the constraint is kept by the shape of the
    # request rather than by a check that could be relaxed.
    DOCUMENTS_OPERATIONS["upload"]: {"path"},
    DOCUMENTS_OPERATIONS["upload_many"]: {"paths"},
    # A stop names the work and nothing else. A cancel carrying a path would be
    # a caller asserting which work an identity stands for, which is the same
    # fence the upload's single field keeps from the other side.
    DOCUMENTS_OPERATIONS["cancel"]: {"job_id"},
    DOCUMENTS_OPERATIONS["recover"]: {"job_id", "confirm_reading"},
    # A copy out names where to write it. A copy back names what to read, where
    # to put it, and the passphrase that proves it can be read — the third is
    # there because a restore is verified by being opened, and nothing but the
    # engine can open it.
    TRANSFER_OPERATIONS["export"]: {"archive"},
    TRANSFER_OPERATIONS["restore"]: {"archive", "directory", "passphrase"},
    # A pass goes over the whole vault, so the request carries nothing. A field
    # naming part of it would be a caller asserting a scope the sweep does not
    # have, and the fence is the shape of the request.
    RESCAN_OPERATIONS["rescan"]: set(),
    # Settings are asked before a vault exists, so they are in the baseline
    # allowlist and declare their fields here like everything else. The key is
    # among the confirm fields and among no others: it travels in one request
    # and is never on a proposal, in a reply or in a digest.
    # A question, and whether its text will be in front of the person. The
    # second is a fact about the caller's own screen and the input to the rule
    # that a figure is never spoken with nowhere to check it. `plan_request`
    # marks an explicit request for a plan draft. `context_mode` names the
    # durable boundary used for prior Ask text.
    CONVERSATION_OPERATIONS["ask"]: {
        "question", "mirrored", "plan_request", "context_mode", "movement_ids", "undo_correction_id", "continuation_recovery"},
    # Spending is a word rather than a default, and a budget is a number of
    # model calls. There is no field naming what to work on: a wake goes over
    # the whole vault, and a caller pointing it somewhere would be asserting a
    # scope the run does not have.
    MAINTENANCE_OPERATIONS["run"]: {"spend", "budget"},
    # Where to write it, and nothing about what to put in. What a diagnostic
    # says is decided by the field list it is built from, so a caller has
    # nowhere to widen it from.
    MAINTENANCE_OPERATIONS["diagnose"]: {"file"},
    ACTIVITY_OPERATIONS["assign_category"]: {"movement_key", "category_id"},
    ACTIVITY_OPERATIONS["assign_classification"]: {
        "movement_ids", "category_id", "subcategory_id"},
    ACTIVITY_OPERATIONS["assign_meaning"]: {"movement_key", "meaning", "counterparty"},
    ACTIVITY_OPERATIONS["replace_tags"]: {"movement_key", "tag_ids"},
    ACTIVITY_OPERATIONS["add_tags"]: {"movement_ids", "tag_ids"},
    ACTIVITY_OPERATIONS["remove_tags"]: {"movement_ids", "tag_ids"},
    ACTIVITY_OPERATIONS["confirm_transfer"]: {"movement_key", "counterpart_key"},
    ACTIVITY_OPERATIONS["reject_transfer"]: {"movement_key"},
    ACTIVITY_OPERATIONS["unlink_transfer"]: {"movement_key", "counterpart_key"},
    OBLIGATIONS_OPERATIONS["set_aside_finding"]: {"finding_id"},
    PLANS_OPERATIONS["draft"]: {
        "verb", "title", "currency", "target_amount", "target_date",
        "monthly_contribution", "contribution_day", "goal_id", "account_id",
        "amount", "reason"},
    PLANS_OPERATIONS["propose"]: {
        "verb", "title", "currency", "target_amount", "target_date",
        "monthly_contribution", "contribution_day", "goal_id", "account_id",
        "amount", "reason"},
    PLANS_OPERATIONS["confirm"]: {"proposal_id"},
    PLANS_OPERATIONS["decline"]: {"proposal_id"},
    SETTINGS_READ: set(),
    # What happens when a new version exists. It reports a fact about this
    # process, so there is nothing a caller could name — and the shape of the
    # request is what keeps it that way.
    LIFECYCLE_READ: set(),
    SETTINGS_OPERATIONS["propose"]: {"kind", "locale", "currency", "adapter",
                                     "model", "base_url"},
    SETTINGS_OPERATIONS["confirm"]: {"kind", "digest", "key", "locale",
                                     "currency", "adapter", "model", "base_url"},
}

# Where the sidecar declares the fields it will accept, per operation.
PAYLOAD_VALIDATORS: dict[str, tuple[Path, str]] = {
    BRIDGE_OPEN_VAULT: (BRIDGE_PACKAGE / "__main__.py", "_open_vault"),
    BRIDGE_OPEN_DEMO_VAULT: (BRIDGE_PACKAGE / "__main__.py", "_open_demo_vault"),
    SURFACE_READ: (BRIDGE_PACKAGE / "surface_read.py", "_read_request"),
    CONVERSATION_OPERATIONS["answer"]: (BRIDGE_PACKAGE / "conversation_actions.py", "_answer_request"),
    CONVERSATION_OPERATIONS["confirm"]: (BRIDGE_PACKAGE / "conversation_actions.py", "_confirm_request"),
    CONVERSATION_OPERATIONS["decline"]: (BRIDGE_PACKAGE / "conversation_actions.py", "_decline_request"),
    DOCUMENTS_OPERATIONS["upload"]: (BRIDGE_PACKAGE / "document_actions.py", "_upload_request"),
    DOCUMENTS_OPERATIONS["upload_many"]: (BRIDGE_PACKAGE / "bulk_documents.py", "_paths"),
    DOCUMENTS_OPERATIONS["cancel"]: (BRIDGE_PACKAGE / "document_actions.py", "_cancel_request"),
    TRANSFER_OPERATIONS["restore"]: (BRIDGE_PACKAGE / "vault_actions.py", "_restore_request"),
    RESCAN_OPERATIONS["rescan"]: (BRIDGE_PACKAGE / "rescan_actions.py", "_no_fields"),
    CONVERSATION_OPERATIONS["ask"]: (BRIDGE_PACKAGE / "conversation_actions.py",
                                     "_ask_request"),
    MAINTENANCE_OPERATIONS["run"]: (BRIDGE_PACKAGE / "trust_actions.py",
                                    "_run_request"),
    MAINTENANCE_OPERATIONS["diagnose"]: (BRIDGE_PACKAGE / "trust_actions.py",
                                         "_diagnose_request"),
    ACTIVITY_OPERATIONS["assign_category"]: (
        BRIDGE_PACKAGE / "activity_actions.py", "_category_request"),
    ACTIVITY_OPERATIONS["assign_classification"]: (
        BRIDGE_PACKAGE / "activity_actions.py", "_classification_request"),
    ACTIVITY_OPERATIONS["assign_meaning"]: (
        BRIDGE_PACKAGE / "activity_actions.py", "_meaning_request"),
    ACTIVITY_OPERATIONS["replace_tags"]: (
        BRIDGE_PACKAGE / "activity_actions.py", "_tag_request"),
    ACTIVITY_OPERATIONS["add_tags"]: (
        BRIDGE_PACKAGE / "activity_actions.py", "_tag_batch_request"),
    ACTIVITY_OPERATIONS["remove_tags"]: (
        BRIDGE_PACKAGE / "activity_actions.py", "_tag_batch_request"),
    ACTIVITY_OPERATIONS["confirm_transfer"]: (
        BRIDGE_PACKAGE / "activity_actions.py", "_transfer_pair_request"),
    ACTIVITY_OPERATIONS["reject_transfer"]: (
        BRIDGE_PACKAGE / "activity_actions.py", "_transfer_movement_request"),
    ACTIVITY_OPERATIONS["unlink_transfer"]: (
        BRIDGE_PACKAGE / "activity_actions.py", "_transfer_pair_request"),
    OBLIGATIONS_OPERATIONS["set_aside_finding"]: (
        BRIDGE_PACKAGE / "obligation_actions.py", "_request"),
    PLANS_OPERATIONS["draft"]: (
        BRIDGE_PACKAGE / "plan_actions.py", "_goal_request"),
    PLANS_OPERATIONS["propose"]: (
        BRIDGE_PACKAGE / "plan_actions.py", "_goal_request"),
    PLANS_OPERATIONS["confirm"]: (
        BRIDGE_PACKAGE / "plan_actions.py", "_proposal_id"),
    PLANS_OPERATIONS["decline"]: (
        BRIDGE_PACKAGE / "plan_actions.py", "_proposal_id"),
}

# The reviewed request contract: what the protocol decoder reads off a frame.
REQUEST_FRAME_FIELDS = {"protocol", "request_id", "operation", "payload"}
REQUIRED_REQUEST_FIELDS = ("protocol", "request_id", "operation")

# A complete, valid payload for each operation. A probe adds one undeclared
# field to these, so nothing but the allowlist can refuse it.
UNDECLARED_FIELD = "unexpected_field"
COMPLETE_PAYLOADS: dict[str, dict[str, object]] = {
    BRIDGE_HANDSHAKE: {},
    DOCUMENTS_OPERATIONS["upload_many"]: {"paths": ["/synthetic/one.pdf", "/synthetic/two.pdf", "/synthetic/three.pdf"]},
    SURFACE_CAPABILITIES: {},
    SURFACE_READ: {"surface": "overview", "parameters": {}, "job_id": "job-id"},
    DOCUMENTS_OPERATIONS["recover"]: {"job_id": "missing-job", "confirm_reading": True},
}

# The host separates requests that can be replayed into a fresh sidecar from a
# surface read that first requires the remembered private vault to be reopened.
# Both paths replay the original operation, so both declarations belong to the
# sidecar-operation compatibility gate.
RETRY_DECLARATIONS = ("fn operation_can_reopen_vault_and_replay(",)


def _served_operations() -> set[str]:
    """Return every operation a fully opened sidecar answers.

    The vault is never touched: the handlers hold it and only reach for it when
    a frame arrives, so an opened-vault allowlist can be built without one."""
    dispatcher = handlers_for_opened_vault(object())
    return set(dispatcher.handlers) | {BRIDGE_OPEN_VAULT, BRIDGE_OPEN_DEMO_VAULT}


def _declared_payload_fields(module: Path, function: str) -> set[str]:
    """Read one finite literal declaration, never infer fields from values."""
    tree = ast.parse(module.read_text(encoding="utf-8"), filename=str(module))
    functions = [node for node in ast.walk(tree)
                 if isinstance(node, ast.FunctionDef) and node.name == function]
    assert len(functions) == 1, f"{module.name}:{function} must have one validator"
    declarations = []
    for statement in ast.walk(functions[0]):
        if (isinstance(statement, ast.Assign)
                and len(statement.targets) == 1
                and isinstance(statement.targets[0], ast.Name)
                and statement.targets[0].id == "allowed"):
            literal = statement.value
            assert isinstance(literal, (ast.Set, ast.Tuple, ast.List)), "unknown allowed declaration"
            declarations.append(literal)
        elif (isinstance(statement, ast.Compare)
                and isinstance(statement.left, ast.Call)
                and isinstance(statement.left.func, ast.Name)
                and statement.left.func.id == "set"
                and len(statement.left.args) == 1
                and isinstance(statement.left.args[0], ast.Name)
                and statement.left.args[0].id == "payload"
                and not statement.left.keywords):
            assert (len(statement.ops) == 1 and isinstance(statement.ops[0], ast.NotEq)
                    and len(statement.comparators) == 1), "unknown payload field guard"
            comparator = statement.comparators[0]
            if isinstance(comparator, ast.Name) and comparator.id == "allowed":
                continue
            assert isinstance(comparator, ast.Set), "unknown inline field declaration"
            declarations.append(comparator)
    assert len(declarations) == 1, (
        f"{module.name}:{function} must declare exactly one accepted payload field set"
    )
    literal = declarations[0]
    assert all(isinstance(item, ast.Constant) and type(item.value) is str
               for item in literal.elts), "payload fields must be literal strings"
    fields = [item.value for item in literal.elts]
    assert len(fields) == len(set(fields)), "payload field declaration repeats a name"
    return set(fields)


def _declared_import_payload_alternatives(module: Path, function: str) -> set[frozenset[str]]:
    """Read exact equal-set alternatives without loosening ordinary validators."""
    tree = ast.parse(module.read_text(encoding='utf-8'), filename=str(module))
    functions = [node for node in ast.walk(tree)
                 if isinstance(node, ast.FunctionDef) and node.name == function]
    assert len(functions) == 1, 'import status must have one validator'
    alternatives = []
    for node in ast.walk(functions[0]):
        if (not isinstance(node, ast.Compare) or not isinstance(node.left, ast.Call)
                or not isinstance(node.left.func, ast.Name) or node.left.func.id != 'set'
                or len(node.left.args) != 1 or not isinstance(node.left.args[0], ast.Name)
                or node.left.args[0].id != 'payload' or node.left.keywords):
            continue
        assert len(node.ops) == 1 and isinstance(node.ops[0], ast.Eq), 'unknown import field guard'
        assert len(node.comparators) == 1 and isinstance(node.comparators[0], ast.Set), 'unknown import field declaration'
        fields = node.comparators[0].elts
        assert all(isinstance(field, ast.Constant) and type(field.value) is str for field in fields)
        names = [field.value for field in fields]
        assert len(names) == len(set(names)), 'import field declaration repeats a name'
        alternatives.append(frozenset(names))
    assert len(alternatives) == 2 and len(set(alternatives)) == 2, 'import status requires two exact alternatives'
    return set(alternatives)


def test_import_read_field_inventory_matches_its_two_closed_handler_alternatives():
    alternatives = _declared_import_payload_alternatives(BRIDGE_PACKAGE/'document_actions.py', 'imports_read')
    assert alternatives == {frozenset({'list_sessions'}), frozenset({'session_id', 'inspect'})}
    assert set().union(*alternatives) == PAYLOAD_FIELDS['viva.documents.imports.read']


def test_import_read_accepts_both_complete_forms_and_routes_without_queue_mutation(monkeypatch):
    from viva.desktop_bridge import import_sessions
    vault = object(); calls = []
    class Sessions:
        def __init__(self, actual):
            assert actual is vault
        def listing(self):
            calls.append(('listing',)); return {'sessions':[]}
        def inspect(self, identifier):
            calls.append(('inspect', identifier)); return {'session_id':identifier}
    monkeypatch.setattr(import_sessions, 'ImportSessions', Sessions)
    handler = handlers_for_opened_vault(vault).handlers['viva.documents.imports.read']
    assert handler({'list_sessions':True}) == {'sessions':[]}
    assert handler({'session_id':'a'*32, 'inspect':True}) == {'session_id':'a'*32}
    assert calls == [('listing',), ('inspect', 'a'*32)]


@pytest.mark.parametrize('payload', [
    {}, {'session_id':'a'*32}, {'inspect':True}, {'list_sessions':False},
    {'list_sessions':1}, {'session_id':'a'*32, 'inspect':False},
    {'session_id':'a'*32, 'inspect':1},
    {'list_sessions':True, 'session_id':'a'*32, 'inspect':True},
    {'list_sessions':True, 'inspect':True},
    {'list_sessions':True, 'unexpected_field':'synthetic'},
    {'session_id':'a'*32, 'inspect':True, 'unexpected_field':'synthetic'},
    {'session_id':'a'*32, 'inspect':True, 'resume':True},
    {'list_sessions':True, 'paths':['/synthetic/source.pdf']},
    [], None,
])
def test_import_read_rejects_combined_incomplete_extra_and_mutating_forms_before_session_access(monkeypatch, payload):
    from viva.desktop_bridge import import_sessions
    def forbidden(*args, **kwargs):
        raise AssertionError('invalid import-read shape reached session storage')
    monkeypatch.setattr(import_sessions, 'ImportSessions', forbidden)
    handler = handlers_for_opened_vault(object()).handlers['viva.documents.imports.read']
    with pytest.raises(ValueError, match='closed import status request required'):
        handler(payload)


def test_bulk_payload_parser_accepts_valid_paths_before_refusing_extra_fields():
    payload = COMPLETE_PAYLOADS[DOCUMENTS_OPERATIONS["upload_many"]]
    assert set(payload) == PAYLOAD_FIELDS[DOCUMENTS_OPERATIONS["upload_many"]]
    assert _bulk_paths(dict(payload)) == [Path(path) for path in payload["paths"]]
    # Call only the parser; these synthetic paths are never opened or uploaded.
    with pytest.raises(ValueError, match="^upload_many accepts only paths$"):
        _bulk_paths({**payload, UNDECLARED_FIELD: "v"})


@pytest.mark.parametrize("body, expected", [
    ("allowed = {'field'}", {'field'}),
    ("allowed = ()", set()),
    ("if set(payload) != {'paths'}: raise ValueError()", {'paths'}),
])
def test_payload_field_extractor_preserves_both_finite_declaration_forms(tmp_path, body, expected):
    module = tmp_path / "validator.py"
    module.write_text("def validate(payload):\n    " + body + "\n")
    assert _declared_payload_fields(module, "validate") == expected


@pytest.mark.parametrize("body", [
    "return payload",
    "allowed = names",
    "allowed = set()",
    "allowed = {'first'}; allowed = {'second'}",
    "allowed = {'paths'}; assert set(payload) != {'paths'}",
    "allowed = {1}",
    "allowed = {'paths'}; assert set(payload) != names",
    "allowed = {'same', 'same'}",
    "if set(payload) == {'paths'}: raise ValueError()",
    "if set(other) != {'paths'}: raise ValueError()",
    "if set(payload) != names: raise ValueError()",
    "if set(payload) != {'paths'} != {'extra'}: raise ValueError()",
])
def test_payload_field_extractor_refuses_missing_ambiguous_or_unknown_forms(tmp_path, body):
    module = tmp_path / "validator.py"
    module.write_text("def validate(payload):\n    " + body + "\n")
    with pytest.raises(AssertionError):
        _declared_payload_fields(module, "validate")


def _frame(operation: str, **payload) -> str:
    return json.dumps({
        "protocol": CURRENT_PROTOCOL.wire(),
        "request_id": "request-id",
        "operation": operation,
        "payload": payload,
    })


def _response_frame_fields() -> set[str]:
    """Return every field name the protocol puts on a frame it sends back."""
    handlers = default_handlers().handlers
    answered = json.loads(dispatch_frame(_frame(BRIDGE_HANDSHAKE), handlers))
    refused = json.loads(dispatch_frame("{}", handlers))
    buffer = io.StringIO()
    Sidecar(buffer)._write_event("request-id", {"status": "started"})
    progress = json.loads(buffer.getvalue())
    return set(answered) | set(refused) | set(progress)


def _host_source() -> str:
    assert HOST_SOURCE.is_file(), f"the native host source is missing: {HOST_SOURCE}"
    return HOST_SOURCE.read_text(encoding="utf-8")


def _host_retry_operations() -> set[str]:
    """Return the operations the host declares safe to replay after a restart."""
    source = _host_source()
    operations: set[str] = set()
    for declaration in RETRY_DECLARATIONS:
        start = source.find(declaration)
        assert start != -1, (
            f"{HOST_SOURCE.name} no longer declares which operations may be replayed "
            "after the sidecar dies, so retry safety cannot be checked"
        )
        end = source.find("\n}", start)
        assert end != -1, (
            f"{HOST_SOURCE.name} declares replayable operations in a shape this gate "
            "cannot read, so retry safety cannot be checked"
        )
        operations.update(re.findall(r'"([^"]+)"', source[start:end]))
    return operations


def _host_frame_fields() -> set[str]:
    """Return every frame field name the host reads or writes.

    The pattern accepts any identifier spelling, so a field renamed to the
    casing used on the other side of this boundary is still seen.
    """
    return set(
        re.findall(r'\.(?:get|entry)\("([A-Za-z_][A-Za-z0-9_]*)"\)', _host_source())
    )


def test_native_host_declares_tauri_configuration_and_named_sidecar():
    assert TAURI_CONFIG.is_file(), (
        "native host is missing desktop/src-tauri/tauri.conf.json"
    )
    config = json.loads(TAURI_CONFIG.read_text())

    external_bins = config.get("bundle", {}).get("externalBin", [])
    assert f"binaries/{SIDECAR_NAME}" in external_bins


def test_named_sidecar_maps_to_the_python_module_entrypoint():
    entrypoint = BRIDGE_PACKAGE / "__main__.py"
    assert entrypoint.is_file()
    source = entrypoint.read_text()
    assert 'if __name__ == "__main__":' in source
    assert "sys.stdin" in source
    assert "sys.stdout" in source


def test_the_operation_table_the_allowlist_and_the_payload_fields_agree():
    served = _served_operations()

    assert served, "the sidecar serves no operations; this gate has lost its grip"
    # The table declares one operation per action the registry names, which is
    # more than any allowlist admits: an action with no handler is a declared
    # operation the sidecar refuses. What must never happen is the other
    # direction — a handler answering something the table never declared.
    assert not served - operation_names(), (
        "the sidecar answers operations the declared table does not hold: "
        f"{sorted(served - operation_names())}"
    )
    assert set(PAYLOAD_FIELDS) == served, (
        "every operation the sidecar serves declares a payload field set: "
        f"{sorted(set(PAYLOAD_FIELDS) ^ served)}"
    )

    for operation, (module, function) in PAYLOAD_VALIDATORS.items():
        assert module.is_file(), f"sidecar validator is missing: {module}"
        assert _declared_payload_fields(module, function) == PAYLOAD_FIELDS[operation], (
            f"{operation} enforces a different payload field set than the "
            "contract declares"
        )


def test_the_sidecar_refuses_a_payload_field_no_operation_declares(tmp_path):
    """Each probe is a payload that is valid but for one undeclared field.

    A payload that is otherwise incomplete would be refused by the required
    field checks, which would satisfy this test while the allowlist did
    nothing.
    """
    handlers = default_handlers().handlers
    for operation in (BRIDGE_HANDSHAKE, SURFACE_CAPABILITIES):
        with pytest.raises(ValueError):
            handlers[operation]({**COMPLETE_PAYLOADS[operation], UNDECLARED_FIELD: "v"})

    with pytest.raises(ValueError) as refusal:
        _read_request({**COMPLETE_PAYLOADS[SURFACE_READ], UNDECLARED_FIELD: "v"})
    assert UNDECLARED_FIELD in str(refusal.value), (
        "the refusal must name the field it rejected"
    )

    with pytest.raises(ValueError) as refusal:
        _open_vault({
            "vault_directory": str(tmp_path),
            "passphrase": "synthetic-passphrase",
            UNDECLARED_FIELD: "v",
        })
    assert UNDECLARED_FIELD in str(refusal.value), (
        "the refusal must name the field it rejected"
    )


def test_the_host_only_retries_operations_the_sidecar_serves():
    """The replay set is a claim about crash recovery, not about contract parity.

    A renamed operation would leave the host's arm matching nothing, and
    recovery would stop working with no other signal.
    """
    retried = _host_retry_operations()

    assert retried, (
        "the host declares no replayable operations; either recovery was "
        "removed or this gate stopped finding the declaration"
    )
    unserved = retried - _served_operations()
    assert not unserved, (
        "the host would replay operations the sidecar does not serve: "
        f"{sorted(unserved)}"
    )
    # Opens and mutations are specifically outside the once-only safe-read
    # recovery set. This counterfactual makes the gate fail if either leaks in.
    assert BRIDGE_OPEN_VAULT not in retried
    assert BRIDGE_OPEN_DEMO_VAULT not in retried
    assert DOCUMENTS_OPERATIONS["upload"] not in retried
    assert DOCUMENTS_OPERATIONS["recover"] not in retried


def _refusing_handler(payload: dict[str, object]) -> object:
    raise ValueError("synthetic refusal")


def test_the_interface_reads_a_refusal_by_the_code_the_sidecar_emits():
    """The code the sidecar emits for a request it will not take is the code
    the interface declares it reads.

    The interface tells a person their vault refused the request only for this
    code, and shows a reply it could not read for every other, so the two
    declarations are compared rather than restated.
    """
    source = INTERFACE_CONTRACTS.read_text(encoding="utf-8")
    declared = REFUSAL_DECLARATION.search(source)
    assert declared, (
        f"{INTERFACE_CONTRACTS.name} declares no refusal code, so the interface "
        "can no longer tell a request the sidecar refused from one it never served"
    )

    undecodable = json.loads(dispatch_frame("{}", {}))
    raised = json.loads(dispatch_frame(
        _frame("probe.refuses"), {"probe.refuses": _refusing_handler}))
    emitted = {undecodable["error"]["code"], raised["error"]["code"]}

    assert emitted == {declared.group(1)}, (
        f"the sidecar refuses a request with {sorted(emitted)} and the "
        f"interface reads {declared.group(1)!r}"
    )


def test_every_frame_field_the_host_names_is_one_the_protocol_defines():
    handlers = default_handlers().handlers
    for field in REQUIRED_REQUEST_FIELDS:
        frame = json.loads(_frame(BRIDGE_HANDSHAKE))
        del frame[field]
        response = json.loads(dispatch_frame(json.dumps(frame), handlers))
        assert not response["ok"], f"the decoder accepted a frame with no {field}"

    named = _host_frame_fields()
    assert named, "the host names no frame fields; this gate has lost its grip"

    defined = REQUEST_FRAME_FIELDS | _response_frame_fields()
    unknown = named - defined
    assert not unknown, (
        f"the host names frame fields the protocol does not define: {sorted(unknown)}"
    )


def test_recovery_payload_requires_exact_fields_and_explicit_reading_consent():
    operation = DOCUMENTS_OPERATIONS["recover"]
    handler = handlers_for_opened_vault(object()).handlers[operation]
    payload = COMPLETE_PAYLOADS[operation]
    assert set(payload) == PAYLOAD_FIELDS[operation]
    # A complete request reaches job lookup; malformed requests must stop
    # before looking for a saved original or invoking a configured reader.
    assert handler(dict(payload))["reason"] == "job_unknown"
    with pytest.raises(ValueError):
        handler({**payload, UNDECLARED_FIELD: "v"})
    for field in PAYLOAD_FIELDS[operation]:
        with pytest.raises(ValueError):
            handler({key: value for key, value in payload.items() if key != field})
    with pytest.raises(ValueError):
        handler({**payload, "confirm_reading": False})
