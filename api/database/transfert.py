"""Transfert des données d'une base SQLite existante vers une base neuve (Postgres).

Usage, depuis le dossier api/ :

    DATABASE_URL=postgresql://user:mdp@hôte:5432/altarun \\
        python -m database.transfert --source instance/Altarun-api.db

Étapes :
1. la base cible est amenée à la dernière révision Alembic ;
2. le transfert est refusé si la cible contient déjà des utilisateurs ;
3. les tables sont copiées dans l'ordre des clés étrangères, en une seule transaction :
   en cas d'erreur, la cible reste vide ;
4. les compteurs d'identifiants de Postgres sont recalés sur les identifiants copiés ;
5. le nombre de lignes de chaque table est comparé entre source et cible.

La base source n'est jamais modifiée.
"""

from __future__ import annotations

import argparse
import logging
import os

from sqlalchemy import Text, create_engine, func, select, text, type_coerce

from database import models  # noqa: F401  (enregistre les tables)
from database.bootstrap import prepare_database
from database.chiffrement import TexteChiffre, dechiffrer, est_chiffre
from database.config import database_url
from database.extensions import db

log = logging.getLogger("altarun.transfert")
BATCH = 500
COLONNES_CHIFFREES = {
    c.name for t in db.metadata.tables.values() for c in t.columns if isinstance(c.type, TexteChiffre)
}


class TransfertError(RuntimeError):
    """Transfert refusé ou incohérent ; le message est affichable tel quel."""


def _sqlite_url(source: str) -> str:
    return source if source.startswith("sqlite") else "sqlite:///" + os.path.abspath(source)


def transfer(source: str, target_url: str | None = None) -> dict[str, int]:
    """Copie toutes les tables de ``source`` vers la cible. Renvoie le nombre de lignes par table."""
    src_url = _sqlite_url(source)
    if src_url.startswith("sqlite:///") and not os.path.exists(src_url[len("sqlite:///"):]):
        raise TransfertError(f"Base source introuvable : {source}")
    dst_url = target_url or database_url()
    if dst_url == src_url:
        raise TransfertError("La source et la cible sont la même base")

    prepare_database(dst_url)
    src, dst = create_engine(src_url), create_engine(dst_url)
    tables = list(db.metadata.sorted_tables)  # parents avant enfants
    counts: dict[str, int] = {}
    try:
        with dst.begin() as out:
            if out.execute(select(func.count()).select_from(db.metadata.tables["user"])).scalar():
                raise TransfertError("La base cible contient déjà des utilisateurs : transfert refusé")
            with src.connect() as inp:
                for table in tables:
                    rows = [_en_clair(dict(r._mapping)) for r in inp.execute(_lecture_brute(table))]
                    for i in range(0, len(rows), BATCH):
                        out.execute(table.insert(), rows[i : i + BATCH])
                    counts[table.name] = len(rows)
                    log.info("%s : %d lignes", table.name, len(rows))
            if out.dialect.name == "postgresql":
                _reset_sequences(out, tables)
        _verify(src, dst, tables, counts)
    finally:
        src.dispose()
        dst.dispose()
    return counts


def _lecture_brute(table):
    """Lit les colonnes chiffrées telles qu'elles sont stockées, sans tenter de les déchiffrer :
    une base antérieure à la migration 0002 contient des jetons Strava en clair."""
    return select(*[
        type_coerce(c, Text).label(c.name) if isinstance(c.type, TexteChiffre) else c
        for c in table.columns
    ])


def _en_clair(row: dict) -> dict:
    """Remet en clair les valeurs déjà chiffrées : la table cible les chiffrera à l'écriture."""
    return {k: dechiffrer(v) if isinstance(v, str) and est_chiffre(v) and k in COLONNES_CHIFFREES else v
            for k, v in row.items()}


def _reset_sequences(conn, tables) -> None:
    """Après un insert avec identifiants explicites, Postgres ne met pas ses compteurs à jour."""
    for table in tables:
        pk = list(table.primary_key.columns)
        if len(pk) == 1 and pk[0].autoincrement is True:
            name = table.name
            conn.execute(text(
                f"SELECT setval(pg_get_serial_sequence('\"{name}\"', '{pk[0].name}'), "
                f"COALESCE(MAX(\"{pk[0].name}\"), 1), MAX(\"{pk[0].name}\") IS NOT NULL) FROM \"{name}\""
            ))


def _verify(src, dst, tables, counts) -> None:
    with src.connect() as a, dst.connect() as b:
        for table in tables:
            n_src = a.execute(select(func.count()).select_from(table)).scalar()
            n_dst = b.execute(select(func.count()).select_from(table)).scalar()
            if not n_src == n_dst == counts[table.name]:
                raise TransfertError(f"Écart sur {table.name} : source {n_src}, cible {n_dst}")


if __name__ == "__main__":
    logging.basicConfig(level=logging.INFO, format="%(levelname)s %(name)s : %(message)s")
    log.setLevel(logging.INFO)  # Alembic remonte le niveau du journal racine à WARNING
    parser = argparse.ArgumentParser(description="Transfère la base SQLite de l'API vers la base de DATABASE_URL.")
    parser.add_argument("--source", required=True, help="Chemin du fichier SQLite (ex. instance/Altarun-api.db)")
    args = parser.parse_args()
    try:
        result = transfer(args.source)
    except TransfertError as e:
        raise SystemExit(f"Échec : {e}") from None
    log.info("Transfert terminé : %s", ", ".join(f"{k} {v}" for k, v in result.items()))
