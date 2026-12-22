"""Ajout d'un membre à une équipe : réservé à l'admin du club, dans une équipe de ce club."""

from __future__ import annotations

import pytest


@pytest.fixture
def clubs(api_app):
    """Deux clubs, chacun avec son admin et une équipe. « membre » a rejoint le premier."""
    from database.extensions import db
    from database.models import Club, Team, User

    with api_app.app_context():
        u = {n: User(username=n, email=f"{n}@t.fr", password_hash="h") for n in ("admin1", "admin2", "membre")}
        db.session.add_all(u.values())
        db.session.flush()
        ids = {n: x.id for n, x in u.items()}
        for i in (1, 2):
            club = Club(name=f"Club {i}", code=f"CLUB0{i}", admin_id=ids[f"admin{i}"])
            club.members.append(u[f"admin{i}"])
            if i == 1:
                club.members.append(u["membre"])
            db.session.add(club)
            db.session.flush()
            equipe = Team(name="Semi", club_id=club.id)
            db.session.add(equipe)
            db.session.flush()
            ids[f"club{i}"], ids[f"equipe{i}"] = club.id, equipe.id
        db.session.commit()
    return ids


def _ajouter(client, headers, club, equipe, **corps):
    return client.post(f"/clubs/{club}/teams/{equipe}/add-member", headers=headers, json=corps)


def _equipe_du_membre(client, headers, club):
    membres = client.get(f"/clubs/{club}/members", headers=headers).get_json()
    return next(m["team"] for m in membres if m["username"] == "membre")


def test_club_admin_can_add_a_member(api_client, auth_headers, clubs) -> None:
    r = _ajouter(api_client, auth_headers, clubs["club1"], clubs["equipe1"], user_id=clubs["membre"], admin_id=clubs["admin1"])
    assert r.status_code == 200
    assert _equipe_du_membre(api_client, auth_headers, clubs["club1"]) == "Semi"


@pytest.mark.parametrize("demandeur", ["membre", "admin2", None])
def test_anyone_else_is_refused(api_client, auth_headers, clubs, demandeur) -> None:
    corps = {"user_id": clubs["membre"]}
    if demandeur:
        corps["admin_id"] = clubs[demandeur]
    assert _ajouter(api_client, auth_headers, clubs["club1"], clubs["equipe1"], **corps).status_code == 403
    assert _equipe_du_membre(api_client, auth_headers, clubs["club1"]) == "Aucune"


def test_team_of_another_club_is_not_found(api_client, auth_headers, clubs) -> None:
    r = _ajouter(api_client, auth_headers, clubs["club1"], clubs["equipe2"], user_id=clubs["membre"], admin_id=clubs["admin1"])
    assert r.status_code == 404
