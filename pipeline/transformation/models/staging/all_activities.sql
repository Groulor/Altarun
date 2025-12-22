{{ config(
    materialized='view'
) }}

WITH source AS (
    SELECT * FROM {{ source('strava_source', 'table_activites') }}
),

cleaned AS (
    SELECT
        -- Identifiants & Technique
        SAFE_CAST(JSON_VALUE(raw_data.id) AS STRING) as activity_id,
        SAFE_CAST(JSON_VALUE(raw_data.external_id) AS STRING) as external_id,
        athlete_name, -- Vient de ton script Python
        
        -- Dates de gestion
        ingestion_datetime, -- Vient de ton script Python
        created_at,         -- Vient de ton script Python (Nouvelle colonne !)

        -- Textes & Catégories
        JSON_VALUE(raw_data.name) as activity_name,
        JSON_VALUE(raw_data.type) as activity_type,
        JSON_VALUE(raw_data.sport_type) as sport_type,
        JSON_VALUE(raw_data.device_name) as device_name, -- Nouveau !
        JSON_VALUE(raw_data.gear_id) as gear_id,         -- Nouveau ! (Pour Power BI)

        -- Géographie & Carte (Pour Grafana Geomap)
        JSON_VALUE(raw_data.map.summary_polyline) as map_polyline, -- INDISPENSABLE

        -- Dates de l'activité
        TIMESTAMP(JSON_VALUE(raw_data.start_date)) as start_date,
        JSON_VALUE(raw_data.timezone) as timezone, -- Utile pour gérer les décalages horaires
        
        -- Indicateurs booléens (Filtres)
        SAFE_CAST(JSON_VALUE(raw_data.trainer) AS BOOL) as is_trainer, -- Home trainer ?
        SAFE_CAST(JSON_VALUE(raw_data.commute) AS BOOL) as is_commute, -- Vélotaf ?
        SAFE_CAST(JSON_VALUE(raw_data.manual) AS BOOL) as is_manual,   -- Saisie manuelle ?

        -- Distances & Altitudes
        SAFE_CAST(JSON_VALUE(raw_data.distance) AS FLOAT64) / 1000.0 as distance_km,
        SAFE_CAST(JSON_VALUE(raw_data.total_elevation_gain) AS FLOAT64) as elevation_gain_m,
        SAFE_CAST(JSON_VALUE(raw_data.elev_high) AS FLOAT64) as elev_high_m, -- Altitude Max
        SAFE_CAST(JSON_VALUE(raw_data.elev_low) AS FLOAT64) as elev_low_m,   -- Altitude Min
        
        -- Temps (Secondes -> Minutes)
        SAFE_CAST(JSON_VALUE(raw_data.moving_time) AS FLOAT64) / 60.0 as moving_time_min,
        SAFE_CAST(JSON_VALUE(raw_data.elapsed_time) AS FLOAT64) / 60.0 as elapsed_time_min,
        
        -- Vitesse (Mètres/sec -> Km/h)
        COALESCE(SAFE_CAST(JSON_VALUE(raw_data.average_speed) AS FLOAT64) * 3.6, 0) as avg_speed_kmh,
        COALESCE(SAFE_CAST(JSON_VALUE(raw_data.max_speed) AS FLOAT64) * 3.6, 0) as max_speed_kmh,

        -- Données Santé & Social
        SAFE_CAST(JSON_VALUE(raw_data.average_heartrate) AS FLOAT64) as avg_heartrate,
        SAFE_CAST(JSON_VALUE(raw_data.max_heartrate) AS FLOAT64) as max_heartrate,
        SAFE_CAST(JSON_VALUE(raw_data.suffer_score) AS FLOAT64) as suffer_score,
        SAFE_CAST(JSON_VALUE(raw_data.kudos_count) AS INT64) as kudos_count,        -- Nouveau !
        SAFE_CAST(JSON_VALUE(raw_data.achievement_count) AS INT64) as pr_count      -- Nouveau !

    FROM source
)

SELECT * FROM cleaned