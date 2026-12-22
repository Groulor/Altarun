"""Photos de profil : réduites, redressées et sans métadonnées avant d'être stockées."""

from __future__ import annotations

import io
import os

import pytest
from PIL import Image


def _image(format_="JPEG", taille=(3000, 2000), mode="RGB", **options) -> bytes:
    """Image bruitée (difficile à compresser, comme une vraie photo)."""
    petite = Image.frombytes("RGB", (taille[0] // 4, taille[1] // 4), os.urandom(taille[0] // 4 * (taille[1] // 4) * 3))
    b = io.BytesIO()
    petite.resize(taille).convert(mode).save(b, format_, **options)
    return b.getvalue()


def _creer(client, headers, nom="louis") -> None:
    r = client.post("/users", headers=headers, json={"username": nom, "email": f"{nom}@t.fr", "password": "x"})
    assert r.status_code == 201


def _envoyer(client, headers, contenu: bytes):
    return client.post("/users/louis/photo", headers=headers, data={"photo": (io.BytesIO(contenu), "p.jpg")})


@pytest.mark.parametrize("format_", ["JPEG", "PNG", "WEBP"])
def test_uploaded_photo_is_shrunk(api_client, auth_headers, format_) -> None:
    _creer(api_client, auth_headers)
    original = _image(format_)
    assert _envoyer(api_client, auth_headers, original).status_code == 200
    r = api_client.get("/users/louis/photo", headers=auth_headers)
    assert r.mimetype == "image/webp"
    assert Image.open(io.BytesIO(r.data)).size == (512, 512)
    assert len(r.data) < 200_000 < len(original)


def test_orientation_applied_and_gps_removed(api_client, auth_headers) -> None:
    _creer(api_client, auth_headers)
    image = Image.new("RGB", (800, 800), "blue")
    image.paste("red", (0, 0, 800, 400))  # haut rouge dans le fichier
    exif = Image.Exif()
    exif[0x0112] = 3  # photo prise tête en bas
    exif.get_ifd(0x8825)[1] = "N"  # position GPS
    b = io.BytesIO()
    image.save(b, "JPEG", exif=exif)
    assert Image.open(io.BytesIO(b.getvalue())).getexif().get_ifd(0x8825), "l'original contient bien une position"

    _envoyer(api_client, auth_headers, b.getvalue())
    photo = Image.open(io.BytesIO(api_client.get("/users/louis/photo", headers=auth_headers).data))
    assert not dict(photo.getexif())
    r, _, bleu = photo.convert("RGB").getpixel((256, 40))
    assert bleu > 200 > r, "le haut doit être bleu une fois la photo redressée"


@pytest.mark.parametrize("contenu", [b"", b"pas une image", b"<svg onload='alert(1)'/>", _image()[:5000]])
def test_invalid_file_is_refused_and_photo_kept(api_client, auth_headers, contenu) -> None:
    _creer(api_client, auth_headers)
    avant = api_client.get("/users/louis/photo", headers=auth_headers).data
    assert _envoyer(api_client, auth_headers, contenu).status_code == 400
    assert api_client.get("/users/louis/photo", headers=auth_headers).data == avant


def test_huge_dimensions_are_refused_before_decoding(api_app) -> None:
    from services import photos

    b = io.BytesIO()
    Image.new("1", (12_000, 12_000)).save(b, "PNG")  # quelques Ko, 144 millions de pixels
    with pytest.raises(photos.PhotoInvalide):
        photos.reduire(b.getvalue())


def test_default_avatar_is_light(api_client, auth_headers) -> None:
    _creer(api_client, auth_headers)
    r = api_client.get("/users/louis/photo", headers=auth_headers)
    assert r.mimetype == "image/webp"
    assert len(r.data) < 60_000


def test_existing_photos_are_shrunk_once(api_app, tmp_path) -> None:
    from database.extensions import db
    from database.models import User
    from database.photos import reduire_existantes
    from sqlalchemy import create_engine, select

    url = f"sqlite:///{tmp_path / 'photos.db'}"
    engine = create_engine(url)
    db.metadata.create_all(engine)
    lourde, abimee = _image("PNG"), b"\x89PNG" + b"0" * 300_000
    with engine.begin() as c:
        c.execute(User.__table__.insert(), [
            {"username": n, "email": n, "password_hash": "h", "photo": p}
            for n, p in (("lourde", lourde), ("legere", b"petite"), ("sans", None), ("abimee", abimee))])
    nombre, gagne = reduire_existantes(url)
    assert nombre == 1
    assert gagne > len(lourde) * 0.8
    with engine.connect() as c:
        photos = dict(c.execute(select(User.username, User.photo)).all())
    assert len(photos["lourde"]) < 200_000
    assert (photos["legere"], photos["sans"], photos["abimee"]) == (b"petite", None, abimee)
    assert reduire_existantes(url) == (0, 0)
