"""Ingestion Strava d'Altarun (étape M3 de l'architecture cible).

Workers sans état qui importent l'historique Strava des athlètes, sous contrôle d'un
quota partagé, et écrivent chaque réponse de Strava, telle quelle et versionnée, dans
la table brute ``raw.strava_activity_versions``. Voir docs/architecture et les ADR
0002, 0003, 0008 et 0010.
"""
