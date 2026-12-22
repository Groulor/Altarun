"""Table brute : lignes conformes au schéma, empreintes stables, écrivains local et BigQuery."""

from __future__ import annotations

from datetime import datetime, timezone

import pytest
from altarun_ingestion import brut

T = datetime(2026, 12, 2, 10, 0, tzinfo=timezone.utc)


def _ligne(**kw):
    base = {"athlete_id": 7, "activity_id": 42, "version_kind": "summary", "source": "historique",
                "payload": {"id": 42, "name": "Footing", "distance": 8012.3}, "fetched_at": T, "ingestion_id": "lot-1"}
    return brut.ligne(**{**base, **kw})


def test_row_matches_the_schema() -> None:
    assert list(_ligne()) == [c["name"] for c in brut.schema()]


def test_fingerprint_ignores_key_order_but_not_content() -> None:
    a = _ligne(payload={"id": 42, "name": "Footing"})
    b = _ligne(payload={"name": "Footing", "id": 42}, ingestion_id="lot-2", fetched_at=datetime(2027, 1, 1, tzinfo=timezone.utc))
    c = _ligne(payload={"id": 42, "name": "Footing du soir"})
    assert a["empreinte"] == b["empreinte"] != c["empreinte"]


def test_delete_version_has_no_payload_and_bad_values_are_refused() -> None:
    assert _ligne(version_kind="delete", payload=None)["payload"] is None
    with pytest.raises(ValueError):
        _ligne(version_kind="autre")
    with pytest.raises(ValueError):
        _ligne(source="autre")


def test_local_writer_appends_by_day(tmp_path) -> None:
    e = brut.EcrivainLocal(tmp_path, "w1")
    e.ecrire([_ligne(), _ligne(activity_id=43)])
    e.ecrire([_ligne(activity_id=44, fetched_at=datetime(2026, 12, 3, 1, tzinfo=timezone.utc))])
    assert sorted(p.parent.name for p in tmp_path.rglob("*.ndjson")) == ["fetched_date=2026-12-02", "fetched_date=2026-12-03"]
    assert [lg["activity_id"] for lg in e.lire_tout()] == [42, 43, 44]


def test_proto_serialization_roundtrip() -> None:
    classe = brut._classe_proto()
    lg = _ligne()
    m = classe()
    m.ParseFromString(brut.serialiser([lg], classe)[0])
    assert (m.athlete_id, m.activity_id, m.version_kind, m.payload) == (7, 42, "summary", lg["payload"])
    assert m.fetched_at == int(T.timestamp() * 1_000_000)


class FauxClientEcriture:
    def __init__(self, erreur=None):
        self.requetes, self.erreur = [], erreur

    def append_rows(self, requetes):
        from google.cloud.bigquery_storage_v1 import types

        self.requetes.extend(requetes)
        reponse = types.AppendRowsResponse()
        if self.erreur:
            reponse.error.code = 3
            reponse.error.message = self.erreur
        return iter([reponse])


def test_bigquery_writer_targets_default_stream_and_splits_batches() -> None:
    client = FauxClientEcriture()
    e = brut.EcrivainBigQuery("altarun", "altarun_raw", client=client)
    e.TAILLE_MAX_REQUETE = 1500
    e.ecrire([_ligne(activity_id=i, payload={"id": i, "texte": "x" * 400}) for i in range(10)])
    assert len(client.requetes) > 1
    assert all(r.write_stream == "projects/altarun/datasets/altarun_raw/tables/strava_activity_versions/streams/_default"
               for r in client.requetes)
    assert sum(len(r.proto_rows.rows.serialized_rows) for r in client.requetes) == 10


def test_bigquery_writer_raises_on_rejected_rows() -> None:
    e = brut.EcrivainBigQuery("altarun", "altarun_raw", client=FauxClientEcriture(erreur="schéma invalide"))
    with pytest.raises(RuntimeError, match="schéma invalide"):
        e.ecrire([_ligne()])
