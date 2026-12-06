"""Closed local curation proposals preserve original cells and normalization."""
from __future__ import annotations
from dataclasses import replace
import hashlib
import json
import re
from ..ingest.pipeline_models import ReadResult

from ..domain.curated_reading import (
    CONTRACT,
    MAX_CELLS,
    MAX_READING_BYTES,
    _requirements,
    _target,
    canonical,
)
from ..domain.curated_reading import decode_envelope as _decode_envelope


def decode_envelope(text, doc_type):
    """Delegate, so a patch of this name is what the retained-input wrapper calls."""
    return _decode_envelope(text, doc_type)


def decode_retained_input(body):
    """Return exact ordinary parser input from an authenticated local receipt.

    Looks up ``decode_envelope`` and ``canonical`` in this module, so a test
    that patches either name still observes the sample curation path.
    """
    from ..acquisition import local_read
    if not local_read(body):
        raise ValueError('retained reading is not local curation')
    envelope = decode_envelope(body['response_text'], body['doc_type'])
    return canonical(envelope['parser_input']).decode()


def validate_pdf_cells(data, envelope):
    """Associate signed source tokens with their original physical rows."""
    import pypdfium2 as pdfium
    if len(data) > 50 * 1024 * 1024: raise ValueError('source document exceeds its byte bound')
    document = pdfium.PdfDocument(data); pages = []
    try:
        if not 1 <= len(document) <= 200: raise ValueError('source page count is outside its bound')
        for number in range(len(document)):
            page = document[number]
            try:
                text = page.get_textpage()
                try:
                    if text.count_chars() > 256000: raise ValueError('source text exceeds its bound')
                    pages.append(text.get_text_range())
                finally: text.close()
            finally: page.close()
    finally: document.close()
    for cell in envelope['source_cells']:
        association = cell['association']
        if association['kind'] == 'event':
            pattern = re.compile(r'\b' + re.escape(association['row_reference']) + r'\s*/\s*' + re.escape(association['date']))
            boundary = r'\bE[0-9]{6}\s*/\s*[0-9]{4}-[0-9]{2}-[0-9]{2}'
        else:
            pattern = re.compile(re.escape(association['date']) + r'\s*/\s*' + re.escape(association['row_kind']) + r'\b')
            boundary = r'[0-9]{4}-[0-9]{2}-[0-9]{2}\s*/\s*[a-z_]+|Transactions - signed effect'
        matches = [(i + 1, match) for i, text in enumerate(pages) for match in pattern.finditer(text)]
        if len(matches) != 1 or matches[0][0] != cell['page']:
            raise ValueError('source cell is not on its associated physical row')
        number, match = matches[0]; text = pages[number - 1]; tail = text[match.end():]
        next_row = re.search(boundary, tail)
        if next_row: tail = tail[:next_row.start()]
        if association['kind'] == 'escrow' and association['row_reference'] not in tail:
            raise ValueError('escrow row source reference differs')
        values = re.findall(r'(?<![\d.])([+-]?[0-9]+\.[0-9]{2})(?![\d.])', tail)
        if not values or values[-1] != cell['raw']:
            raise ValueError('source cell signed token differs from the original row')
    return len(pages)


def _facts(data, doc_id, body):
    from ..rebuild import _parse
    from ..ingest.instrument_read import InstrumentReadFacts, validate_sources
    from ..investment.payroll_extraction import validate_pages
    text = decode_retained_input(body)
    envelope = decode_envelope(body['response_text'], body['doc_type'])
    page_count = validate_pdf_cells(data, envelope)
    facts, error = _parse(body['doc_type'], text, doc_id, body['normalization_locale'], body['source_currency'])
    if facts is not None:
        if isinstance(facts, InstrumentReadFacts): validate_sources(facts.payload, doc_id, page_count)
        else:
            validate_pages(getattr(facts, 'payroll_source', None), page_count)
            validate_pages(getattr(facts, 'investment_source', None), page_count)
            if hasattr(facts, 'validated_source_page_count'):
                reference_page = getattr(facts, 'source_account_ref_page', None)
                if reference_page is not None and (type(reference_page) is not int or not 1 <= reference_page <= page_count):
                    raise ValueError('reference evidence is outside the captured document')
                facts.validated_source_page_count = page_count
            facts.doc_type = body['doc_type']
    return facts, error


class RetainedCuratedReader:
    """Replay retained bytes and their closed reading without an installed bundle."""
    def __init__(self, body):
        decode_retained_input(body)
        self.body = json.loads(json.dumps(body))

    def __call__(self, data, doc_id):
        body = self.body
        if hashlib.sha256(data).hexdigest() != doc_id or body['doc_id'] != doc_id:
            raise ValueError('retained original does not match local reading')
        facts, error = _facts(data, doc_id, body)
        if facts is not None: facts = replace(facts, doc_type_confidence=None, acquisition=dict(body['acquisition']))
        return ReadResult(body['doc_type'], None, facts, error, raw_text=body['response_text'],
                          source_locale=body['normalization_locale'], acquisition=dict(body['acquisition']))


def _reload(pack):
    """Re-read the installed pack named by an already-built handle."""
    from .resources import VERSION, load_pack
    if getattr(pack, "version", VERSION) == VERSION:
        return load_pack(pack.root)
    from .starter import load_pack as load_starter
    return load_starter(pack.root)


class CuratedReader:
    """Issue local readings only after the complete installed pack is validated."""
    def __init__(self, pack):
        self.pack = _reload(pack)

    def __call__(self, data, doc_id):
        if hashlib.sha256(data).hexdigest() != doc_id or doc_id not in self.pack.readings:
            raise ValueError('document is not an installed sample source')
        row = self.pack.readings[doc_id]; text = canonical(row['envelope']).decode()
        source = {'kind': 'local-curation-v1', 'sample_version': self.pack.version,
                  'corpus_manifest_sha256': self.pack.manifest_sha256,
                  'readings_sha256': self.pack.readings_sha256,
                  'reading_contract': CONTRACT, 'document_sha256': doc_id,
                  'reading_sha256': hashlib.sha256(text.encode()).hexdigest()}
        body = {'doc_id': doc_id, 'doc_type': row['doc_type'], 'response_text': text,
                'parse_ok': True, 'parse_error': None, 'phase': 'extract', 'acquisition': source,
                'normalization_locale': row['locale'], 'source_currency': row['currency']}
        return RetainedCuratedReader(body)(data, doc_id)
