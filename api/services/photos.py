"""Photos de profil : réduites à l'enregistrement, jamais stockées telles quelles.

Une photo de téléphone pèse plusieurs Mo pour un avatar affiché en petit. On garde un carré
de 512 px en WebP (quelques dizaines de Ko). Le ré-encodage supprime aussi les métadonnées,
dont la position GPS du lieu de la prise de vue.
"""

from __future__ import annotations

import io
import warnings

from PIL import Image, ImageOps, UnidentifiedImageError

COTE_PX = 512
PIXELS_MAX = 60_000_000  # au-delà : refusé avant décodage (« bombe » de décompression)
FORMATS = ("JPEG", "PNG", "WEBP", "GIF")


class PhotoInvalide(ValueError):
    """Fichier illisible, trop grand ou d'un format non accepté."""


def reduire(contenu: bytes) -> bytes:
    """Renvoie la photo recadrée au centre, au plus 512 px de côté, en WebP et sans métadonnées."""
    try:
        with warnings.catch_warnings():
            warnings.simplefilter("ignore", Image.DecompressionBombWarning)  # notre limite s'applique
            image = Image.open(io.BytesIO(contenu), formats=FORMATS)
        if image.width * image.height > PIXELS_MAX:
            raise PhotoInvalide("Image trop grande")
        if image.format == "JPEG":
            image.draft("RGB", (COTE_PX * 2, COTE_PX * 2))  # décode directement en plus petit
        image = ImageOps.exif_transpose(image)
        image = image.convert("RGBA" if image.has_transparency_data else "RGB")
        cote = min(COTE_PX, *image.size)
        image = ImageOps.fit(image, (cote, cote), Image.Resampling.LANCZOS)
        sortie = io.BytesIO()
        image.save(sortie, "WEBP", quality=82, exif=b"", icc_profile=None)
    except PhotoInvalide:
        raise
    except (UnidentifiedImageError, Image.DecompressionBombError, OSError, ValueError, SyntaxError) as e:
        raise PhotoInvalide("Format non reconnu : utiliser une image JPEG, PNG, WebP ou GIF") from e
    return sortie.getvalue()


def type_mime(contenu: bytes) -> str:
    if contenu[:4] == b"RIFF" and contenu[8:12] == b"WEBP":
        return "image/webp"
    return "image/jpeg" if contenu[:3] == b"\xff\xd8\xff" else "image/png"
