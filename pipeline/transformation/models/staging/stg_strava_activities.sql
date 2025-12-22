{{ config(
    materialized='view'
) }}

WITH source AS (
    SELECT * FROM {{ source('strava_source', 'test_table_louis') }}
),

cleaned AS (
    SELECT
        -- Identifiants
        -- On extrait la valeur "id" du JSON, puis on la cast en String
        SAFE_CAST(JSON_VALUE(raw_data.id) AS STRING) as activity_id,
        athlete_name,

        -- Textes (JSON_VALUE renvoie déjà un String, c'est parfait)
        JSON_VALUE(raw_data.name) as activity_name,
        JSON_VALUE(raw_data.type) as activity_type,
        JSON_VALUE(raw_data.sport_type) as sport_type,

        -- Dates
        TIMESTAMP(JSON_VALUE(raw_data.start_date)) as start_date,
        
        -- Distances (Mètres -> Kilomètres)
        SAFE_CAST(JSON_VALUE(raw_data.distance) AS FLOAT64) / 1000.0 as distance_km,
        
        -- Temps (Secondes -> Minutes)
        SAFE_CAST(JSON_VALUE(raw_data.moving_time) AS FLOAT64) / 60.0 as moving_time_min,
        SAFE_CAST(JSON_VALUE(raw_data.elapsed_time) AS FLOAT64) / 60.0 as elapsed_time_min,
        
        -- Dénivelé
        SAFE_CAST(JSON_VALUE(raw_data.total_elevation_gain) AS FLOAT64) as elevation_gain_m,

        -- Vitesse (Mètres/sec -> Km/h)
        COALESCE(SAFE_CAST(JSON_VALUE(raw_data.average_speed) AS FLOAT64) * 3.6, 0) as avg_speed_kmh,
        COALESCE(SAFE_CAST(JSON_VALUE(raw_data.max_speed) AS FLOAT64) * 3.6, 0) as max_speed_kmh,

        -- Données Santé
        SAFE_CAST(JSON_VALUE(raw_data.average_heartrate) AS FLOAT64) as avg_heartrate,
        SAFE_CAST(JSON_VALUE(raw_data.max_heartrate) AS FLOAT64) as max_heartrate,
        SAFE_CAST(JSON_VALUE(raw_data.suffer_score) AS FLOAT64) as suffer_score,
        
        -- Métadonnées
        ingestion_datetime

    FROM source
)

SELECT * FROM cleaned