"""Owned canonical event bytes and exact historical JSON-array proofs.

The index is local to one validation operation. It neither authenticates an
event stream nor replaces the store's physical-chain checks.
"""
from copy import deepcopy
from hashlib import sha256
from weakref import WeakKeyDictionary, WeakSet, ref
import json
import math

from .contracts import canonical


def _json_primitives(value):
    kind = type(value)
    if value is None or kind in (str, int, bool):
        return True
    if kind is float:
        return math.isfinite(value)
    if kind in (tuple, list):
        return all(_json_primitives(item) for item in value)
    if kind is dict:
        return all(type(key) is str and _json_primitives(item) for key, item in value.items())
    return False


def _encode_event(event):
    wire = event.to_dict()
    if _json_primitives(wire):
        return json.dumps(wire, sort_keys=True, separators=(',', ':'),
                          ensure_ascii=False, allow_nan=False).encode('utf-8')
    return canonical(wire)


def _prefix_digests(encoded, state=None, digests=None):
    """Extend an open JSON-array hash through each newly owned event."""
    state = sha256(b'[') if state is None else state.copy()
    digests = [] if digests is None else list(digests)
    start = len(digests)
    if start == 0:
        prefix_state = state.copy()
        prefix_state.update(b']')
        digests.append(prefix_state.hexdigest())
        start = 1
    for ordinal, blob in enumerate(encoded[start - 1:], start):
        if ordinal > 1:
            state.update(b',')
        state.update(blob)
        prefix_state = state.copy()
        prefix_state.update(b']')
        digests.append(prefix_state.hexdigest())
    return tuple(digests), state


class PrefixProofIndex:
    """Detach inputs before deriving every historical prefix in one pass."""

    def __init__(self, events):
        self._install(deepcopy(tuple(events)))

    def _install(self, owned_events):
        self._PrefixProofIndex__events = tuple(owned_events)
        self._PrefixProofIndex__encoded = tuple(
            _encode_event(event) for event in self._PrefixProofIndex__events)
        digests, state = _prefix_digests(self._PrefixProofIndex__encoded)
        self._PrefixProofIndex__digests = digests
        self._PrefixProofIndex__ids = tuple(
            event.event_id for event in self._PrefixProofIndex__events)
        self._PrefixProofIndex__hash_state = state

    def _extend_owned(self, owned_events):
        """Append already-owned events and keep earlier prefix proofs."""
        owned_events = tuple(owned_events)
        encoded = tuple(_encode_event(event) for event in owned_events)
        digests, state = _prefix_digests(
            self._PrefixProofIndex__encoded + encoded,
            self._PrefixProofIndex__hash_state,
            self._PrefixProofIndex__digests)
        self._PrefixProofIndex__events = self._PrefixProofIndex__events + owned_events
        self._PrefixProofIndex__encoded = self._PrefixProofIndex__encoded + encoded
        self._PrefixProofIndex__digests = digests
        self._PrefixProofIndex__ids = self._PrefixProofIndex__ids + tuple(
            event.event_id for event in owned_events)
        self._PrefixProofIndex__hash_state = state

    @property
    def events(self):
        """Return a detached validation basis without exposing owned bodies."""
        return deepcopy(self._PrefixProofIndex__events)

    def proof(self, count):
        from .events import LockedEventPrefix
        if type(count) is not int or not 0 <= count <= len(self._PrefixProofIndex__ids):
            raise ValueError('event prefix count outside owned snapshot')
        return LockedEventPrefix(count, self._PrefixProofIndex__ids[count - 1] if count else '',
                                 self._PrefixProofIndex__digests[count])


_issued_evidence = WeakSet()
_stage_evidence = WeakKeyDictionary()
_stage_parents = WeakKeyDictionary()


class _OwnedEvidence(PrefixProofIndex):
    """One independently owned history for fixed internal validation work."""

    def __init__(self, events):
        super().__init__(events)
        self._finish_owned()

    def _finish_owned(self):
        self.__by_id = {event.event_id: event for event in self._PrefixProofIndex__events}
        self.__statements = None
        self.__statements_from = 0
        self.__records = {}
        _issued_evidence.add(self)

    @classmethod
    def _adopt(cls, events):
        """Own a caller-isolated event tuple without copying it again."""
        owned = cls.__new__(cls)
        PrefixProofIndex._install(owned, tuple(events))
        owned._finish_owned()
        return owned

    def _succeed(self, events):
        """Issue a new owner for an append-only extension of this history."""
        self._check()
        events = tuple(events)
        prior = self._PrefixProofIndex__events
        if (len(events) < len(prior)
                or any(old is not new and (
                    old.event_id != new.event_id
                    or self._PrefixProofIndex__encoded[index] != _encode_event(new))
                    for index, (old, new) in enumerate(zip(prior, events)))):
            return None
        successor = _OwnedEvidence.__new__(_OwnedEvidence)
        successor._PrefixProofIndex__events = prior
        successor._PrefixProofIndex__encoded = self._PrefixProofIndex__encoded
        successor._PrefixProofIndex__digests = self._PrefixProofIndex__digests
        successor._PrefixProofIndex__ids = self._PrefixProofIndex__ids
        successor._PrefixProofIndex__hash_state = self._PrefixProofIndex__hash_state
        successor._finish_owned()
        added = deepcopy(events[len(prior):])
        if added:
            successor._extend_owned(added)
            successor.__by_id = {event.event_id: event
                                 for event in successor._PrefixProofIndex__events}
            successor.__records = {}
            successor.__statements = self.__statements
            successor.__statements_from = self.__statements_from
        else:
            successor.__statements = self.__statements
            successor.__statements_from = self.__statements_from
            successor.__records = dict(self.__records)
        return successor

    def __copy__(self):
        raise TypeError('private evidence ownership cannot be copied')

    def __deepcopy__(self, memo):
        raise TypeError('private evidence ownership cannot be copied')

    def _check(self):
        if type(self) is not _OwnedEvidence or self not in _issued_evidence:
            raise TypeError('genuine private evidence basis required')

    def _owned_events(self):
        self._check()
        return self._PrefixProofIndex__events

    def _statements(self, resolve):
        self._check()
        events = self._PrefixProofIndex__events
        if self.__statements is None or self.__statements_from != len(events):
            from .events import _statements_with_proofs
            start = 0 if self.__statements is None else self.__statements_from
            prior = () if self.__statements is None else self.__statements
            self.__statements = _statements_with_proofs(
                events, self, resolve, start=start, prior=prior)
            self.__statements_from = len(events)
        return self.__statements

    def _source_index(self, statements):
        self._check()
        from .lifecycle import SourceIndex
        index = SourceIndex.__new__(SourceIndex)
        index._initialize(self._PrefixProofIndex__events, statements, self)
        return index

    def _records(self, as_of):
        self._check()
        if as_of not in self.__records:
            from .payroll import _records_with_proofs
            self.__records[as_of] = _records_with_proofs(
                self._PrefixProofIndex__events, self, as_of)
        return self.__records[as_of]

    def _configure_runner(self, runner, resolve):
        self._check()
        from .payroll import _OwnedFundingRunner
        if type(runner) is not _OwnedFundingRunner:
            raise TypeError('private funding runner required')
        _OwnedFundingRunner._initialize(runner, self._PrefixProofIndex__events, self, resolve, self.__by_id)

    def _destinations(self, as_of, sources):
        self._check()
        from .payroll import _destinations_with_index
        return _destinations_with_index(self._PrefixProofIndex__events, as_of,
                                       self._source_index(sources))

    def _plan_healing(self, runner, root, *, copy=False):
        self._check()
        from .payroll import _OwnedFundingRunner
        if (type(runner) is not _OwnedFundingRunner
                or not _OwnedFundingRunner._uses_owned(runner, self)):
            raise TypeError('private healing runner required')
        return _OwnedFundingRunner._plan_owned(runner, self._PrefixProofIndex__events,
                                              self, root, copy=copy)


def _require_owned(value):
    if type(value) is not _OwnedEvidence:
        raise TypeError('genuine private evidence basis required')
    _OwnedEvidence._check(value)
    return value


def stage_evidence(ledger):
    """Return the private owner for one active staged generation, or nothing."""
    from viva.ledger.ledger import (_stage_capability, _stage_on_invalidation,
                                    _stage_owned_events)
    stamp = _stage_capability(ledger)
    events = _stage_owned_events(ledger)
    if stamp is None or events is None:
        return None
    held = _stage_evidence.get(ledger)
    if held is not None and held[0] == stamp:
        return held[1]
    parent = _stage_parents.get(ledger)
    owned = parent._succeed(events) if parent is not None else None
    if owned is None:
        owned = _OwnedEvidence._adopt(events)
    if _stage_capability(ledger) != stamp:
        return None
    _stage_parents.pop(ledger, None)
    _stage_evidence[ledger] = (stamp, owned)
    weak_stage = ref(ledger)

    def invalidate():
        stage = weak_stage()
        if stage is None:
            return
        current = _stage_evidence.pop(stage, None)
        if current is not None:
            _stage_parents[stage] = current[1]
        if _stage_capability(stage) is None:
            _stage_parents.pop(stage, None)

    if not _stage_on_invalidation(ledger, invalidate):
        _stage_evidence.pop(ledger, None)
        _stage_parents.pop(ledger, None)
        return None
    return owned
