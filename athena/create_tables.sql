-- ============================================================================
-- Amazon Athena Table Definitions for Campus Wi-Fi Analytics
-- ============================================================================

-- Create database
CREATE DATABASE IF NOT EXISTS wifi_analytics;

-- ─── External Table: Processed Hourly Metrics ───────────────────────────────

CREATE EXTERNAL TABLE IF NOT EXISTS wifi_analytics.wifi_hourly_metrics (
    building_id         STRING,
    access_point_id     STRING,
    hour                INT,
    avg_device_count    DOUBLE,
    peak_device_count   INT,
    min_device_count    INT,
    avg_bandwidth       DOUBLE,
    peak_bandwidth      DOUBLE,
    avg_ap_load         DOUBLE,
    peak_ap_load        DOUBLE,
    avg_session_duration DOUBLE,
    record_count        INT,
    is_peak_hour        BOOLEAN
)
PARTITIONED BY (
    year    INT,
    month   INT,
    day     INT
)
STORED AS PARQUET
LOCATION 's3://campus-wifi-analytics/processed-data/'
TBLPROPERTIES ('parquet.compression'='SNAPPY');

-- Repair partitions to discover all existing data
MSCK REPAIR TABLE wifi_analytics.wifi_hourly_metrics;


-- ─── External Table: Daily Building Metrics ─────────────────────────────────

CREATE EXTERNAL TABLE IF NOT EXISTS wifi_analytics.daily_building_metrics (
    building_id         STRING,
    daily_avg_devices   DOUBLE,
    daily_peak_devices  INT,
    daily_min_devices   INT,
    total_bandwidth_mb  DOUBLE,
    daily_avg_bandwidth DOUBLE,
    daily_avg_load      DOUBLE,
    daily_peak_load     DOUBLE,
    total_records       INT,
    date                STRING
)
PARTITIONED BY (
    year    INT,
    month   INT,
    day     INT
)
STORED AS PARQUET
LOCATION 's3://campus-wifi-analytics/processed-data/'
TBLPROPERTIES ('parquet.compression'='SNAPPY');


-- ─── External Table: Detected Anomalies ─────────────────────────────────────

CREATE EXTERNAL TABLE IF NOT EXISTS wifi_analytics.detected_anomalies (
    timestamp           STRING,
    building_id         STRING,
    access_point_id     STRING,
    is_anomaly          BOOLEAN,
    anomaly_score       DOUBLE,
    severity            STRING,
    device_count        INT,
    bandwidth_mbps      DOUBLE,
    ap_load_percent     DOUBLE
)
PARTITIONED BY (
    year    INT,
    month   INT,
    day     INT
)
ROW FORMAT SERDE 'org.openx.data.jsonserde.JsonSerDe'
LOCATION 's3://campus-wifi-analytics/anomalies/'
TBLPROPERTIES ('has_encrypted_data'='true');


-- ─── External Table: ML Features ────────────────────────────────────────────

CREATE EXTERNAL TABLE IF NOT EXISTS wifi_analytics.ml_features (
    building_id             STRING,
    access_point_id         STRING,
    hour                    INT,
    avg_device_count        DOUBLE,
    avg_bandwidth           DOUBLE,
    avg_ap_load             DOUBLE,
    day_of_week             INT,
    is_weekend              INT,
    hour_of_day             INT,
    time_period             STRING,
    device_count_7d_avg     DOUBLE,
    device_count_30d_avg    DOUBLE,
    bandwidth_7d_avg        DOUBLE,
    ap_load_7d_avg          DOUBLE,
    device_count_deviation  DOUBLE,
    bandwidth_deviation     DOUBLE,
    bandwidth_utilization   DOUBLE,
    load_utilization        DOUBLE,
    is_anomaly              INT,
    anomaly_type            STRING
)
STORED AS PARQUET
LOCATION 's3://campus-wifi-analytics/ml-features/'
TBLPROPERTIES ('parquet.compression'='SNAPPY');


-- ═══════════════════════════════════════════════════════════════════════════
-- VIEWS — Pre-built Analytical Queries
-- ═══════════════════════════════════════════════════════════════════════════

-- ─── Building Usage Summary ─────────────────────────────────────────────────

CREATE OR REPLACE VIEW wifi_analytics.building_usage_summary AS
SELECT
    building_id,
    year,
    month,
    day,
    AVG(avg_device_count)   AS daily_avg_devices,
    MAX(peak_device_count)  AS daily_peak_devices,
    SUM(avg_bandwidth)      AS total_daily_bandwidth,
    AVG(avg_ap_load)        AS daily_avg_load
FROM wifi_analytics.wifi_hourly_metrics
GROUP BY building_id, year, month, day;


-- ─── Top 10 Busiest Access Points (Current Month) ──────────────────────────

CREATE OR REPLACE VIEW wifi_analytics.top_busy_access_points AS
SELECT
    access_point_id,
    building_id,
    AVG(avg_ap_load)    AS avg_load,
    MAX(peak_ap_load)   AS max_load,
    AVG(avg_device_count) AS avg_devices,
    COUNT(*)            AS hours_recorded
FROM wifi_analytics.wifi_hourly_metrics
WHERE year = YEAR(CURRENT_DATE)
  AND month = MONTH(CURRENT_DATE)
GROUP BY access_point_id, building_id
ORDER BY avg_load DESC
LIMIT 10;


-- ─── Hourly Usage Patterns (for Heatmap Visualizations) ────────────────────

CREATE OR REPLACE VIEW wifi_analytics.hourly_usage_patterns AS
SELECT
    building_id,
    hour,
    AVG(avg_device_count)   AS avg_devices,
    AVG(avg_bandwidth)      AS avg_bandwidth,
    AVG(avg_ap_load)        AS avg_load,
    SUM(CASE WHEN is_peak_hour THEN 1 ELSE 0 END) AS peak_hour_occurrences,
    COUNT(*)                AS days_observed
FROM wifi_analytics.wifi_hourly_metrics
GROUP BY building_id, hour
ORDER BY building_id, hour;


-- ─── Anomaly Summary by Building ───────────────────────────────────────────

CREATE OR REPLACE VIEW wifi_analytics.anomaly_summary AS
SELECT
    building_id,
    severity,
    COUNT(*)            AS anomaly_count,
    AVG(anomaly_score)  AS avg_anomaly_score,
    MIN(timestamp)      AS first_detected,
    MAX(timestamp)      AS last_detected
FROM wifi_analytics.detected_anomalies
WHERE is_anomaly = true
GROUP BY building_id, severity
ORDER BY anomaly_count DESC;


-- ─── Weekend vs Weekday Comparison ──────────────────────────────────────────

CREATE OR REPLACE VIEW wifi_analytics.weekday_weekend_comparison AS
SELECT
    building_id,
    CASE
        WHEN day_of_week(date_parse(CAST(year AS VARCHAR) || '-' || LPAD(CAST(month AS VARCHAR), 2, '0') || '-' || LPAD(CAST(day AS VARCHAR), 2, '0'), '%Y-%m-%d'))
             IN (6, 7) THEN 'WEEKEND'
        ELSE 'WEEKDAY'
    END AS day_type,
    AVG(avg_device_count)   AS avg_devices,
    AVG(avg_bandwidth)      AS avg_bandwidth,
    AVG(avg_ap_load)        AS avg_load
FROM wifi_analytics.wifi_hourly_metrics
GROUP BY building_id,
    CASE
        WHEN day_of_week(date_parse(CAST(year AS VARCHAR) || '-' || LPAD(CAST(month AS VARCHAR), 2, '0') || '-' || LPAD(CAST(day AS VARCHAR), 2, '0'), '%Y-%m-%d'))
             IN (6, 7) THEN 'WEEKEND'
        ELSE 'WEEKDAY'
    END;
