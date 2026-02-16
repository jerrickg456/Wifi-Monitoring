from pyspark.sql import SparkSession
from pyspark.sql.functions import (
    avg, col, dayofweek, hour, when, lit
)
from pyspark.sql.window import Window

# ── Initialize Spark Session ─────────────────────────────────────────────────

spark = SparkSession.builder \
    .appName("WiFi ML Feature Engineering") \
    .config("spark.sql.adaptive.enabled", "true") \
    .config("spark.sql.parquet.compression.codec", "snappy") \
    .getOrCreate()

# ── Configuration ────────────────────────────────────────────────────────────

BUCKET = "s3://campus-wifi-analytics"
INPUT_PATH = f"{BUCKET}/processed-data/*/*/*/*/hourly_metrics/"
OUTPUT_PATH = f"{BUCKET}/ml-features/"

print(f"Reading from: {INPUT_PATH}")

# ── Read 90 Days of Historical Data ────────────────────────────────────────

df = spark.read.parquet(INPUT_PATH)
record_count = df.count()
print(f"Loaded {record_count} hourly records for feature engineering")

# ── Time-Based Features ─────────────────────────────────────────────────────

df = df.withColumn("day_of_week", dayofweek("timestamp"))
df = df.withColumn("is_weekend", when(col("day_of_week").isin([1, 7]), 1).otherwise(0))
df = df.withColumn("hour_of_day", hour("timestamp"))

# Time period classification
df = df.withColumn(
    "time_period",
    when(col("hour_of_day").between(6, 11), "MORNING")
    .when(col("hour_of_day").between(12, 16), "AFTERNOON")
    .when(col("hour_of_day").between(17, 21), "EVENING")
    .otherwise("NIGHT")
)

# ── Rolling Averages (7-Day and 30-Day Windows) ─────────────────────────────

window_7d = (
    Window.partitionBy("building_id", "access_point_id")
    .orderBy("timestamp")
    .rowsBetween(-168, 0)  # 7 days × 24 hours
)

window_30d = (
    Window.partitionBy("building_id", "access_point_id")
    .orderBy("timestamp")
    .rowsBetween(-720, 0)  # 30 days × 24 hours
)

df = df.withColumn("device_count_7d_avg", avg("avg_device_count").over(window_7d))
df = df.withColumn("device_count_30d_avg", avg("avg_device_count").over(window_30d))
df = df.withColumn("bandwidth_7d_avg", avg("avg_bandwidth").over(window_7d))
df = df.withColumn("ap_load_7d_avg", avg("avg_ap_load").over(window_7d))

# ── Deviation Features ──────────────────────────────────────────────────────

# How much current value deviates from 7-day average (z-score-like)
df = df.withColumn(
    "device_count_deviation",
    when(col("device_count_7d_avg") > 0,
         (col("avg_device_count") - col("device_count_7d_avg")) / col("device_count_7d_avg"))
    .otherwise(0)
)

df = df.withColumn(
    "bandwidth_deviation",
    when(col("bandwidth_7d_avg") > 0,
         (col("avg_bandwidth") - col("bandwidth_7d_avg")) / col("bandwidth_7d_avg"))
    .otherwise(0)
)

# ── Utilization Features ────────────────────────────────────────────────────

df = df.withColumn(
    "bandwidth_utilization",
    when(col("peak_bandwidth") > 0,
         col("avg_bandwidth") / col("peak_bandwidth"))
    .otherwise(0)
)

df = df.withColumn(
    "load_utilization",
    when(col("peak_ap_load") > 0,
         col("avg_ap_load") / col("peak_ap_load"))
    .otherwise(0)
)

# ── Anomaly Labels (for Supervised Learning Baseline) ────────────────────────

df = df.withColumn(
    "is_anomaly",
    when(
        (col("device_count_deviation") > 3.0) |
        (col("device_count_deviation") < -0.8) |
        (col("avg_ap_load") > 90) |
        (col("bandwidth_deviation") > 3.0),
        1
    ).otherwise(0)
)

# ── Anomaly Type Classification ──────────────────────────────────────────────

df = df.withColumn(
    "anomaly_type",
    when(col("device_count_deviation") > 3.0, "TRAFFIC_SPIKE")
    .when(col("device_count_deviation") < -0.8, "TRAFFIC_DROP")
    .when(col("avg_ap_load") > 90, "HIGH_LOAD")
    .when(col("bandwidth_deviation") > 3.0, "BANDWIDTH_SURGE")
    .otherwise("NORMAL")
)

# ── Write Engineered Features ────────────────────────────────────────────────

df.write \
    .mode("overwrite") \
    .parquet(OUTPUT_PATH)

# ── Summary Statistics ───────────────────────────────────────────────────────

total_records = df.count()
anomaly_records = df.filter(col("is_anomaly") == 1).count()
anomaly_rate = (anomaly_records / total_records * 100) if total_records > 0 else 0

print(f"\n{'='*60}")
print(f"Feature Engineering Completed")
print(f"{'='*60}")
print(f"  Total records:    {total_records}")
print(f"  Anomaly records:  {anomaly_records} ({anomaly_rate:.2f}%)")
print(f"  Features added:   12+")
print(f"  Output path:      {OUTPUT_PATH}")
print(f"{'='*60}")

spark.stop()
