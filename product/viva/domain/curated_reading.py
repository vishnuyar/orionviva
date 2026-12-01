"""Closed local reading envelope shared by sample curation and ledger replay.

Sample curation re-exports these functions. Its wrappers are what a test
patches; the ledger calls this module so a projection does not import the
sample package.
"""
from __future__ import annotations

from datetime import date
from decimal import Decimal
import json
import re


CONTRACT = 'curated-source-reading-v2'

MAX_CELLS = 3000

MAX_READING_BYTES = 2000000

def canonical(value):
    return json.dumps(value, sort_keys=True, separators=(',', ':'), ensure_ascii=False).encode()

def _target(value, pointer):
    if type(pointer) is not str or re.fullmatch(r'(?:/(?:[a-z_]+|0|[1-9][0-9]*))+', pointer) is None:
        raise ValueError('invalid source cell field')
    for part in pointer.split('/')[1:]:
        value = value[int(part)] if type(value) is list else value[part]
    return value

def _requirements(payload, doc_type):
    required = {}
    if doc_type in ('checking_statement', 'savings_statement', 'credit_card_statement'):
        for i, row in enumerate(payload['transactions']):
            required[f'/transactions/{i}/amount_raw'] = ('magnitude', i, row['date_raw'])
            required[f'/transactions/{i}/balance_effect'] = ('balance_effect', i, row['date_raw'])
    elif doc_type in ('brokerage_statement', '401k_statement'):
        if len(payload['activity']) != len(payload['investment_source']['rows']):
            raise ValueError('investment source occurrence count differs')
        for i, row in enumerate(payload['activity']):
            required[f'/activity/{i}/amount_raw'] = ('magnitude', i, row['date_raw'])
            required[f'/investment_source/rows/{i}/amount/raw'] = ('identity', i, row['date_raw'])
    elif doc_type == 'term_deposit_statement':
        for i, row in enumerate(payload['movements']):
            required[f'/movements/{i}/amount/raw'] = ('magnitude', i, row['dated']['raw'])
    elif doc_type == 'mortgage_statement':
        for i, row in enumerate(payload['principal_movements']):
            required[f'/principal_movements/{i}/amount/raw'] = ('magnitude', i, row['dated']['raw'])
        for i, row in enumerate(payload['escrow']['movements']):
            required[f'/escrow/movements/{i}/amount/raw'] = ('magnitude', None, row['dated']['raw'])
    elif doc_type == 'refinance_settlement':
        required['/new_funded_principal/raw'] = ('identity', 0, payload['dated']['raw'])
    elif doc_type not in ('pay_stub', 'property_tax_receipt'):
        raise ValueError('unsupported curated document type')
    return required

def decode_envelope(text, doc_type):
    """Decode only the issued version; every directional cell owns an exact field."""
    if type(text) is not str or len(text.encode()) > MAX_READING_BYTES:
        raise ValueError('curated reading exceeds its byte bound')
    envelope = json.loads(text)
    if type(envelope) is not dict or set(envelope) != {'contract', 'parser_input', 'source_event_ids', 'source_cells'} or envelope['contract'] != CONTRACT:
        raise ValueError('unsupported curated reading envelope')
    payload = envelope['parser_input']; cells = envelope['source_cells']; identifiers = envelope['source_event_ids']
    if type(payload) is not dict or type(cells) is not list or len(cells) > MAX_CELLS or type(identifiers) is not list or len(identifiers) > 1000:
        raise ValueError('invalid curated reading shape')
    if len(set(identifiers)) != len(identifiers) or any(type(v) is not str or re.fullmatch(r'E[0-9]{6}', v) is None for v in identifiers):
        raise ValueError('invalid curated source occurrence identities')
    required = _requirements(payload, doc_type)
    if len(cells) != len(required): raise ValueError('curated source cell coverage differs')
    seen = set(); event_rows = {}; event_ids = set()
    for cell in cells:
        if type(cell) is not dict or set(cell) != {'field', 'raw', 'page', 'association', 'normalization', 'normalized'}:
            raise ValueError('invalid source cell shape')
        pointer = cell['field']
        if pointer not in required or pointer in seen: raise ValueError('foreign or repeated source cell field')
        seen.add(pointer); operation, ordinal, dated = required[pointer]
        if cell['normalization'] != operation or type(cell['raw']) is not str or re.fullmatch(r'[+-]?(?:0|[1-9][0-9]*)\.[0-9]{2}', cell['raw']) is None:
            raise ValueError('source cell normalization differs')
        if type(cell['page']) is not int or not 1 <= cell['page'] <= 200:
            raise ValueError('source cell page is invalid')
        amount = Decimal(cell['raw'])
        normalized = cell['raw'] if operation == 'identity' else str(abs(amount)) if operation == 'magnitude' else 'increase' if amount >= 0 else 'decrease'
        if cell['normalized'] != normalized or _target(payload, pointer) != normalized:
            raise ValueError('source cell does not normalize to its exact parser field')
        association = cell['association']
        if type(association) is not dict or association.get('date') != dated or date.fromisoformat(dated).isoformat() != dated:
            raise ValueError('source cell date association differs')
        if ordinal is not None:
            if set(association) != {'kind', 'row_reference', 'date'} or association['kind'] != 'event' or ordinal >= len(identifiers) or association['row_reference'] != identifiers[ordinal]:
                raise ValueError('source cell occurrence association differs')
            key = association['row_reference']; event_ids.add(key)
            witness = (dated, cell['raw'], cell['page'])
            if key in event_rows and event_rows[key] != witness: raise ValueError('source occurrence has conflicting cells')
            event_rows[key] = witness
            if pointer.startswith('/investment_source/'):
                row = payload['investment_source']['rows'][ordinal]
                if row['printed_row_reference']['raw'] != key or row['date']['raw'] != dated:
                    raise ValueError('investment occurrence source differs')
        else:
            if set(association) != {'kind', 'row_reference', 'date', 'row_kind'} or association['kind'] != 'escrow' or type(association['row_kind']) is not str or re.fullmatch(r'[a-z_]{1,80}', association['row_kind']) is None:
                raise ValueError('escrow occurrence association differs')
            i = int(pointer.split('/')[3]); row = payload['escrow']['movements'][i]
            if row['reference']['raw'] != association['row_reference']:
                raise ValueError('escrow source reference differs')
    if event_ids != set(identifiers): raise ValueError('source occurrence coverage is incomplete')
    return envelope

def decode_retained_input(body):
    """Return exact ordinary parser input from an authenticated local receipt."""
    from ..acquisition import local_read
    if not local_read(body): raise ValueError('retained reading is not local curation')
    envelope = decode_envelope(body['response_text'], body['doc_type'])
    return canonical(envelope['parser_input']).decode()
