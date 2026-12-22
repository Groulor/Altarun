"""Tests de l'ingestion : le paquet altarun_ingestion est importé depuis pipeline/ingestion."""

from __future__ import annotations

import sys
from pathlib import Path

INGESTION_DIR = Path(__file__).resolve().parents[2] / "pipeline" / "ingestion"
if str(INGESTION_DIR) not in sys.path:
    sys.path.insert(0, str(INGESTION_DIR))
