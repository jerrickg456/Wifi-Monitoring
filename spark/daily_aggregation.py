from pyspark.sql import SparkSession
from pyspark.sql.functions import (
    avg, max, min, count, sum, col, hour, lit, when, row_number, desc
)
from pyspark.sql.window import Window
from datetime import datetime, timedelta

# ── Initialize Spark Session ─────────────────────────────────────────────────

spark = SparkSession.builder \
    .appName("WiFi Daily Aggregation") \
    .config("spark.sql.adaptive.enabled", "true") \
    .config("spark.sql.adaptive.coalescePartitions.enabled", "true") \
    .config("spark.sql.parquet.compression.codec", "snappy") \
    .getOrCreate()

# ── Configuration ────────────────────────────────────────────────────────────

BUCKET = "s3://campus-wifi-analytics"
yesterday = (datetime.now() - timedelta(days=1)).date()

input_path = (
    f"{BUCKET}/raw-data/year={yesterday.year}/"
    f"month={yesterday.month:02d}/day={yesterday.day:02d}/*/*.json"
)

output_path = (
    f"{BUCKET}/processed-data/year={yesterday.year}/"
    f"month={yesterday.month:02d}/day={yesterday.day:02d}/"
)

print(f"Processing data for: {yesterday}")
print(f"Input: {input_path}")
print(f"Output: {output_path}")

# ── Read Raw Data ────────────────────────────────────────────────────────────

df = spark.read.json(input_path)

record_count = df.count()
print(f"Raw records loaded: {record_count}")

if record_count == 0:
    print("No data to process. Exiting.")
    spark.stop()
    exit(0)

# ── Hourly Aggregations per Building & Access Point ──────────────────────────

hourly_agg = df.groupBy(
    "building_id",
    "access_point_id",
    hour("timestamp").alias("hour")
).agg(
    avg("device_count").alias("avg_device_count"),
    max("device_count").alias("peak_device_count"),
    min("device_count").alias("min_device_count"),
    avg("bandwidth_mbps").alias("avg_bandwidth"),
    max("bandwidth_mbps").alias("peak_bandwidth"),
    avg("ap_load_percent").alias("avg_ap_load"),
    max("ap_load_percent").alias("peak_ap_load"),
    avg("session_duration_avg").alias("avg_session_duration"),
    count("*").alias("record_count")
)

# ── Identify Peak Hours (top 3 per building by device count) ─────────────────

window_spec = Window.partitionBy("building_id").orderBy(desc("avg_device_count"))

hourly_agg = hourly_agg.withColumn(
    "is_peak_hour",
    when(row_number().over(window_spec) <= 3, True).otherwise(False)
)

# ── Calculate Daily Building Totals ──────────────────────────────────────────

daily_building = df.groupBy("building_id").agg(
    avg("device_count").alias("daily_avg_devices"),
    max("device_count").alias("daily_peak_devices"),
    min("device_count").alias("daily_min_devices"),
    sum("bandwidth_mbps").alias("total_bandwidth_mb"),
    avg("bandwidth_mbps").alias("daily_avg_bandwidth"),
    avg("ap_load_percent").alias("daily_avg_load"),
    max("ap_load_percent").alias("daily_peak_load"),
    count("*").alias("total_records")
).withColumn("date", lit(str(yesterday)))

# ── Calculate Access Point Health Scores ─────────────────────────────────────

ap_health = df.groupBy("building_id", "access_point_id").agg(
    avg("ap_load_percent").alias("avg_load"),
    max("ap_load_percent").alias("peak_load"),
    avg("device_count").alias("avg_devices"),
    count("*").alias("records")
).withColumn(
    "health_score",
    when(col("avg_load") < 50, "HEALTHY")
    .when(col("avg_load") < 75, "MODERATE")
    .when(col("avg_load") < 90, "STRESSED")
    .otherwise("CRITICAL")
).withColumn("date", lit(str(yesterday)))

# ── Write Results to S3 in Parquet Format ────────────────────────────────────

hourly_agg.write \
    .mode("overwrite") \
    .parquet(f"{output_path}hourly_metrics/")

daily_building.write \
    .mode("overwrite") \
    .parquet(f"{output_path}daily_building_metrics/")

ap_health.write \
    .mode("overwrite") \
    .parquet(f"{output_path}ap_health/")

# ── Print Summary ────────────────────────────────────────────────────────────

print(f"\n{'='*60}")
print(f"Daily Aggregation Completed for {yesterday}")
print(f"{'='*60}")
print(f"  Hourly records:   {hourly_agg.count()}")
print(f"  Building summaries: {daily_building.count()}")
print(f"  AP health scores: {ap_health.count()}")
print(f"  Output path: {output_path}")
print(f"{'='*60}")

spark.stop()
