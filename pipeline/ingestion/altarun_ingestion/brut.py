"""Écriture de la table brute ``raw.strava_activity_versions`` (ADR 0003).

Chaque réponse de Strava est ajoutée telle quelle, comme une *version* d'un élément
(résumé, détail, zones, modification, suppression). Rien n'est jamais modifié en place :
le dédoublonnage et le choix de la dernière version se font dans dbt. L'écriture est
donc « au moins une fois », et les doublons exacts partagent la même ``empreinte``.

Deux destinations interchangeables :
- ``EcrivainLocal`` : fichiers NDJSON par jour, pour le développement et les tests ;
- ``EcrivainBigQuery`` : Storage Write API, flux par défaut (écriture en continu, hors
  quota des load jobs).

Le schéma fait foi dans ``pipeline/ingestion/schemas/strava_activity_versions.json`` (utilisé aussi
par Terraform pour créer la table).
"""

from __future__ import annotations

import hashlib
import json
import os
import uuid
from datetime import datetime, timezone
from pathlib import Path
from typing import Protocol

SCHEMA_PATH = Path(__file__).resolve().parents[1] / "schemas" / "strava_activity_versions.json"
TABLE = "strava_activity_versions"
SORTES = {"summary", "detail", "zones", "update", "delete"}
SOURCES = {"historique", "enrichissement", "detail_soir", "webhook", "rattrapage"}


def schema() -> list[dict]:
    return json.loads(SCHEMA_PATH.read_text(encoding="utf-8"))


def _iso(dt: datetime) -> str:
    return dt.astimezone(timezone.utc).isoformat(timespec="microseconds").replace("+00:00", "Z")


def ligne(*, athlete_id: int, activity_id: int, version_kind: str, source: str, payload,
          event_time: datetime | None = None, fetched_at: datetime | None = None, ingestion_id: str) -> dict:
    """Une ligne brute prête à écrire. ``payload`` est la réponse Strava (dict, liste ou None)."""
    if version_kind not in SORTES:
        raise ValueError(f"version_kind inconnu : {version_kind}")
    if source not in SOURCES:
        raise ValueError(f"source inconnue : {source}")
    fetched_at = fetched_at or datetime.now(timezone.utc)
    contenu = None if payload is None else json.dumps(payload, sort_keys=True, separators=(",", ":"), ensure_ascii=False)
    empreinte = hashlib.sha256(f"{athlete_id}|{activity_id}|{version_kind}|{contenu}".encode()).hexdigest()
    return {
        "athlete_id": int(athlete_id),
        "activity_id": int(activity_id),
        "version_kind": version_kind,
        "source": source,
        "event_time": _iso(event_time or fetched_at),
        "fetched_at": _iso(fetched_at),
        "payload": contenu,
        "empreinte": empreinte,
        "ingestion_id": ingestion_id,
    }


def nouvel_ingestion_id() -> str:
    return uuid.uuid4().hex


class Ecrivain(Protocol):
    def ecrire(self, lignes: list[dict]) -> None: ...


class EcrivainLocal:
    """NDJSON dans ``dossier/fetched_date=AAAA-MM-JJ/<worker>.ndjson`` (même découpage que BigQuery)."""

    def __init__(self, dossier: str | Path, worker_id: str = "local"):
        self.dossier = Path(dossier)
        self.worker_id = worker_id.replace(os.sep, "_")

    def ecrire(self, lignes: list[dict]) -> None:
        par_jour: dict[str, list[dict]] = {}
        for lg in lignes:
            par_jour.setdefault(lg["fetched_at"][:10], []).append(lg)
        for jour, groupe in par_jour.items():
            chemin = self.dossier / f"fetched_date={jour}" / f"{self.worker_id}.ndjson"
            chemin.parent.mkdir(parents=True, exist_ok=True)
            with chemin.open("a", encoding="utf-8") as f:
                f.write("".join(json.dumps(lg, ensure_ascii=False) + "\n" for lg in groupe))
                f.flush()
                os.fsync(f.fileno())  # une page n'est déclarée écrite que si elle est sur le disque

    def lire_tout(self) -> list[dict]:
        """Pour les tests et le débogage."""
        return [json.loads(texte) for p in sorted(self.dossier.rglob("*.ndjson")) for texte in p.read_text(encoding="utf-8").splitlines()]


# --- BigQuery : Storage Write API -------------------------------------------------------

_TYPES_PROTO = {"INT64": "TYPE_INT64", "STRING": "TYPE_STRING", "JSON": "TYPE_STRING", "TIMESTAMP": "TYPE_INT64"}


def descripteur_proto():
    """Description protobuf d'une ligne, déduite du schéma JSON (TIMESTAMP en microsecondes, JSON en texte)."""
    from google.protobuf import descriptor_pb2

    msg = descriptor_pb2.DescriptorProto(name="VersionActivite")
    for i, champ in enumerate(schema(), start=1):
        msg.field.add(
            name=champ["name"], number=i,
            type=getattr(descriptor_pb2.FieldDescriptorProto, _TYPES_PROTO[champ["type"]]),
            label=descriptor_pb2.FieldDescriptorProto.LABEL_OPTIONAL,
        )
    return msg


def _classe_proto():
    from google.protobuf import descriptor_pb2, descriptor_pool, message_factory

    fichier = descriptor_pb2.FileDescriptorProto(name="altarun_version_activite.proto", package="altarun", syntax="proto2")
    fichier.message_type.add().CopyFrom(descriptor_proto := descripteur_proto())
    pool = descriptor_pool.DescriptorPool()
    pool.Add(fichier)
    return message_factory.GetMessageClass(pool.FindMessageTypeByName(f"altarun.{descriptor_proto.name}"))


def _micros(iso: str) -> int:
    return int(datetime.fromisoformat(iso.replace("Z", "+00:00")).timestamp() * 1_000_000)


def serialiser(lignes: list[dict], classe=None) -> list[bytes]:
    classe = classe or _classe_proto()
    types = {c["name"]: c["type"] for c in schema()}
    sortie = []
    for lg in lignes:
        m = classe()
        for nom, valeur in lg.items():
            if valeur is None:
                continue
            setattr(m, nom, _micros(valeur) if types[nom] == "TIMESTAMP" else valeur)
        sortie.append(m.SerializeToString())
    return sortie


class EcrivainBigQuery:
    """Ajout en continu dans le flux par défaut de la table (au moins une fois)."""

    TAILLE_MAX_REQUETE = 8 * 1024 * 1024  # la limite de l'API est 10 Mo par requête

    def __init__(self, projet: str, dataset: str, client=None):
        from google.cloud import bigquery_storage_v1

        self.types = bigquery_storage_v1.types
        self.client = client or bigquery_storage_v1.BigQueryWriteClient()
        self.flux = f"projects/{projet}/datasets/{dataset}/tables/{TABLE}/streams/_default"
        self.classe = _classe_proto()
        self.descripteur = descripteur_proto()

    def _requetes(self, lignes: list[dict]):
        lot, taille = [], 0
        for brut in serialiser(lignes, self.classe):
            if lot and taille + len(brut) > self.TAILLE_MAX_REQUETE:
                yield lot
                lot, taille = [], 0
            lot.append(brut)
            taille += len(brut)
        if lot:
            yield lot

    def ecrire(self, lignes: list[dict]) -> None:
        if not lignes:
            return
        for lot in self._requetes(lignes):
            requete = self.types.AppendRowsRequest(
                write_stream=self.flux,
                proto_rows=self.types.AppendRowsRequest.ProtoData(
                    writer_schema=self.types.ProtoSchema(proto_descriptor=self.descripteur),
                    rows=self.types.ProtoRows(serialized_rows=lot),
                ),
            )
            for reponse in self.client.append_rows(iter([requete])):
                if reponse.error.code or reponse.row_errors:
                    raise RuntimeError(f"Écriture BigQuery refusée : {reponse.error.message or reponse.row_errors}")


def creer_ecrivain(config) -> Ecrivain:
    if config.ecrivain == "bigquery":
        if not config.bigquery_projet:
            raise RuntimeError("BIGQUERY_PROJET est requis avec ECRIVAIN_BRUT=bigquery")
        return EcrivainBigQuery(config.bigquery_projet, config.bigquery_dataset)
    if config.ecrivain == "local":
        return EcrivainLocal(config.dossier_local, config.worker_id)
    raise RuntimeError(f"ECRIVAIN_BRUT inconnu : {config.ecrivain} (local ou bigquery)")
