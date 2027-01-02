"""Financial Body graph: containment, presence, connections, health, rollups."""
from __future__ import annotations

from decimal import Decimal

from viva.desktop_bridge.vault_surface import OpenedVaultSurfaceProvider
from viva.ledger.financial_body import build_graph
from viva.sample.body_vault import (CARD, CHECKING, HSA, HOME, JOINT, LOAN,
                                    MORTGAGE, PASSPHRASE as BODY_PASSPHRASE,
                                    READ_ON, RETIREMENT, SAVINGS, TRUST,
                                    declaration, fill_body_vault)
from viva.sample.instances import PASSPHRASE
from viva.sample.starter import ingest, load_pack
from viva.surface.financial_body import financial_body
from viva.vault import Vault


def _nodes(graph):
    return {node["id"]: node for node in graph["nodes"]}


def _body_vault(path):
    vault = Vault.open(path, BODY_PASSPHRASE)
    fill_body_vault(vault.ledger)
    return vault


def test_expanded_sample_exercises_containment_presence_and_connections(tmp_path):
    vault = _body_vault(tmp_path / "vault")
    try:
        graph = build_graph(vault.ledger.projection(), READ_ON, declaration())
        nodes = _nodes(graph)
        assert nodes[MORTGAGE]["parent_id"] == HOME
        assert nodes[HOME]["kind"] == "real_asset"
        assert nodes[JOINT]["parent_id"] == "entity:joint"
        assert nodes["entity:joint"]["ownership"]["form"] == "joint"
        assert nodes["entity:trust"]["ownership"]["trustee"] == "Alex Morgan"
        assert nodes[TRUST]["parent_id"] == "entity:trust"
        assert nodes[SAVINGS]["presence"] == "present_stale"
        assert nodes[CHECKING]["presence"] == "present_current"
        assert nodes["protection:hearth-cover"]["presence"] == "inferred_absent"
        assert nodes["protection:hearth-cover"]["figure"] is None
        absent = {node["id"] for node in graph["declared_absent"]}
        assert "acct:former-brokerage" in absent
        assert "acct:former-brokerage" not in nodes
        types = {row["type"] for row in graph["connections"]}
        assert types == {"flow", "collateral", "protection", "reconciliation"}
        home = nodes[HOME]["rollup"]
        assert home["gross_assets"] == "720000.00"
        assert home["gross_liabilities"] == "618000.00"
        assert home["net_equity"] == "102000.00"
        individual = nodes["entity:individual"]["rollup"]
        assert Decimal(individual["gross_liabilities"]) >= Decimal("618000.00")
        assert nodes[LOAN]["health"]["role"] == "high_friction_drag"
        assert nodes[MORTGAGE]["health"]["role"] == "secured_obligation"
        assert nodes[CHECKING]["health"]["role"] == "liquidity"
        assert nodes[RETIREMENT]["health"]["role"] == "growth"
        assert nodes[HSA]["figure"]["amount"] == "1800.00"
        ready = financial_body(vault.ledger.projection(), READ_ON, declaration())
        assert _nodes(ready)[HSA]["figure"]["display"] == "USD 1,800.00"
        assert _nodes(ready)[CARD]["figure"]["display"] == "USD 442.00"
        assert nodes[CARD]["figure"]["doc_id"]
        assert nodes[SAVINGS]["health"]["clarity"]["state"] == "stale"
        assert nodes["protection:hearth-cover"]["health"]["clarity"]["state"] == "inferred"
        roles = {node["health"]["role"] for node in graph["nodes"]}
        assert "legal_membrane" in roles and "income_source" in roles
    finally:
        vault.close()


def test_missing_figures_are_omitted_rather_than_zero(tmp_path):
    vault = _body_vault(tmp_path / "vault")
    try:
        graph = financial_body(vault.ledger.projection(), READ_ON, declaration())
        ghost = _nodes(graph)["protection:hearth-cover"]
        assert ghost["figure"] is None
        assert ghost["rollup"]["net_equity"] is None
        assert ghost["rollup"]["net_equity_display"] == ""
    finally:
        vault.close()


def test_financial_body_omits_missing_figures_rather_than_zero(tmp_path):
    test_missing_figures_are_omitted_rather_than_zero(tmp_path)


def test_starter_sample_keeps_known_figures_and_infers_the_mortgage_ghost(tmp_path):
    pack = load_pack()
    vault = Vault.open(tmp_path / "vault", PASSPHRASE)
    try:
        ingest(vault, pack)
        graph = build_graph(vault.ledger.projection(), "2021-06-30")
        nodes = _nodes(graph)
        names = {node["name"]: node for node in graph["nodes"]
                 if node["kind"] != "entity"}
        assert names["Harborline Checking"]["figure"]["amount"] == "115501.70"
        assert names["Harborline Card"]["figure"]["amount"] == "-442.00"
        assert names["Fieldstone Savings"]["presence"] == "present_stale"
        ghosts = [node for node in graph["nodes"]
                  if node["presence"] == "inferred_absent"]
        ghost_names = {node["name"] for node in ghosts}
        assert "Stonepath Lending" in ghost_names
        assert "Brightcard" in ghost_names
        assert "Westmere" in ghost_names
        assert "Harborline Checking" not in ghost_names
        assert "Harborline Card" not in ghost_names
        assert "Fieldstone Savings" not in ghost_names
        assert all(node["name"] not in {
            "CHECK-A", "SAVE-A", "CARD-A", "CARD-B", "CARD-C", "CARD-D",
            "CARD-E", "BROKER-A", "BROKER-B", "LOAN-A", "CD-A"}
                   for node in ghosts)
        live = [node for node in graph["nodes"]
                if node["kind"] != "entity" and node["presence"] != "inferred_absent"]
        assert len(live) == 3
        assert len(ghosts) <= 8
        vault.synchronize_read_store()
        payload = OpenedVaultSurfaceProvider(vault).read_surface(
            "financial_body", {"read_on": "2021-06-30"})
        assert payload["contract"] == "FinancialBody.v1"
        sql_ghosts = {node["name"] for node in payload["nodes"]
                      if node["presence"] == "inferred_absent"}
        assert sql_ghosts == ghost_names
        overview = OpenedVaultSurfaceProvider(vault).read_surface(
            "overview", {"read_on": "2021-06-30"})
        assert overview["state"] == "ready"
    finally:
        vault.close()


def test_sql_financial_body_matches_canonical_graph(tmp_path):
    vault = _body_vault(tmp_path / "vault")
    try:
        vault._financial_body_declaration = declaration()
        vault.synchronize_read_store()
        canonical = financial_body(
            vault.ledger.projection(), READ_ON, declaration())
        provider = OpenedVaultSurfaceProvider(vault)
        wired = provider.read_surface("financial_body", {"read_on": READ_ON})
        assert wired["contract"] == canonical["contract"]
        assert {node["id"] for node in wired["nodes"]} == {
            node["id"] for node in canonical["nodes"]}
        sql_nodes = _nodes(wired)
        can_nodes = _nodes(canonical)
        for node_id, node in can_nodes.items():
            assert sql_nodes[node_id]["presence"] == node["presence"]
            assert sql_nodes[node_id]["figure"] == node["figure"]
            assert sql_nodes[node_id]["parent_id"] == node["parent_id"]
    finally:
        vault.close()


def test_body_sample_opens_with_the_declared_membranes(tmp_path, monkeypatch):
    monkeypatch.setenv("VIVA_DEMO_HOME", str(tmp_path / "demo"))
    from viva.desktop_bridge.body_sample import open_ready
    from viva.sample.body_vault import VERSION
    vault, created = open_ready()
    try:
        assert created is False
        assert VERSION == "body-h1-2021-v2"
        payload = OpenedVaultSurfaceProvider(vault).read_surface(
            "financial_body", {"read_on": READ_ON})
        names = {node["name"] for node in payload["nodes"]}
        assert "Morgan household" in names
        assert "Morgan family trust" in names
        assert payload["nodes"]
        home = _nodes(payload)[HOME]
        assert home["rollup"]["net_equity_display"] == "USD 102,000.00"
        page = OpenedVaultSurfaceProvider(vault).read_surface(
            "documents", {"contract_version": "documents-page-v1"})
        assert page["state"] == "ready"
        assert page["documents"]
        assert all(len(row["id"]) == 64 for row in page["documents"])
    finally:
        vault.close()


def test_nested_liability_is_counted_once_in_the_parent_membrane(tmp_path):
    vault = _body_vault(tmp_path / "vault")
    try:
        graph = build_graph(vault.ledger.projection(), READ_ON, declaration())
        nodes = _nodes(graph)
        home_debt = Decimal(nodes[HOME]["rollup"]["gross_liabilities"])
        mortgage = Decimal(nodes[MORTGAGE]["rollup"]["gross_liabilities"])
        assert home_debt == mortgage == Decimal("618000.00")
        individual = Decimal(nodes["entity:individual"]["rollup"]["gross_liabilities"])
        card = Decimal("442.00")
        loan = Decimal("8400.00")
        assert individual == home_debt + card + loan
    finally:
        vault.close()
