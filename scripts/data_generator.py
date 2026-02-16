"""
Wi-Fi Metrics Data Generator

Simulates realistic campus Wi-Fi metrics for testing and demonstration.
Generates data with realistic time-of-day patterns, weekend variations,
and occasional anomalies.

Usage:
  python scripts/data_generator.py --days 30 --output ./sample_data/
  python scripts/data_generator.py --days 7 --s3-bucket campus-wifi-analytics
"""

import json
import os
import uuid
import argparse
import random
import math
from datetime import datetime, timedelta

# ── Campus Configuration ─────────────────────────────────────────────────────

BUILDINGS = {
    "ENG-01": {
        "name": "Engineering Building",
        "access_points": ["AP-101", "AP-102", "AP-103", "AP-104", "AP-105"],
        "base_devices": 80,
        "peak_multiplier": 2.5,
        "peak_hours": [9, 10, 11, 13, 14, 15],
        "weekend_factor": 0.3,
    },
    "LIB-01": {
        "name": "University Library",
        "access_points": ["AP-201", "AP-202", "AP-203", "AP-204"],
        "base_devices": 60,
        "peak_multiplier": 2.0,
        "peak_hours": [10, 11, 14, 15, 16, 19, 20],
        "weekend_factor": 0.6,
    },
    "STUDENT-01": {
        "name": "Student Center",
        "access_points": ["AP-301", "AP-302", "AP-303"],
        "base_devices": 50,
        "peak_multiplier": 3.0,
        "peak_hours": [11, 12, 13, 17, 18, 19],
        "weekend_factor": 0.7,
    },
    "DORM-01": {
        "name": "Residence Hall",
        "access_points": ["AP-401", "AP-402", "AP-403", "AP-404", "AP-405", "AP-406"],
        "base_devices": 40,
        "peak_multiplier": 2.0,
        "peak_hours": [19, 20, 21, 22, 23],
        "weekend_factor": 1.2,
    },
}

# ── Anomaly Configuration ────────────────────────────────────────────────────

ANOMALY_PROBABILITY = 0.02  # 2% chance per record


def generate_device_count(building_config, hour, is_weekend, inject_anomaly=False):
    """Generate realistic device count based on time patterns."""
    base = building_config["base_devices"]

    # Time-of-day pattern (sinusoidal + peak hours)
    hour_factor = 0.3 + 0.7 * math.sin(math.pi * (hour - 4) / 16)
    hour_factor = max(0.1, hour_factor)

    # Peak hour boost
    if hour in building_config["peak_hours"]:
        hour_factor *= building_config["peak_multiplier"]

    # Weekend adjustment
    if is_weekend:
        hour_factor *= building_config["weekend_factor"]

    # Night hours (midnight to 5am)
    if hour < 5 or hour == 0:
        hour_factor *= 0.15

    device_count = base * hour_factor

    # Add noise (±15%)
    noise = random.gauss(0, device_count * 0.15)
    device_count = max(0, int(device_count + noise))

    # Inject anomaly
    if inject_anomaly:
        anomaly_type = random.choice(["spike", "drop"])
        if anomaly_type == "spike":
            device_count = int(device_count * random.uniform(3.0, 5.0))
        else:
            device_count = max(0, int(device_count * random.uniform(0.05, 0.15)))

    return device_count


def generate_bandwidth(device_count, inject_anomaly=False):
    """Generate bandwidth based on device count."""
    # Average 5 Mbps per device with variation
    base_bandwidth = device_count * random.uniform(3.0, 7.0)

    if inject_anomaly:
        base_bandwidth *= random.uniform(2.5, 4.0)

    return round(max(0, base_bandwidth), 2)


def generate_ap_load(device_count, max_capacity=120, inject_anomaly=False):
    """Generate AP load percentage."""
    load = (device_count / max_capacity) * 100
    load += random.gauss(0, 5)

    if inject_anomaly:
        load = min(100, load + random.uniform(20, 40))

    return round(max(0, min(100, load)), 1)


def generate_metrics(num_days=7, output_dir=None, s3_bucket=None):
    """Generate realistic Wi-Fi metrics for all buildings."""
    records = []
    start_date = datetime.utcnow() - timedelta(days=num_days)

    total_records = 0
    anomaly_count = 0

    print(f"Generating {num_days} days of Wi-Fi metrics...")
    print(f"Buildings: {list(BUILDINGS.keys())}")
    print()

    for day_offset in range(num_days):
        current_date = start_date + timedelta(days=day_offset)
        is_weekend = current_date.weekday() in [5, 6]

        for hour in range(24):
            timestamp = current_date.replace(
                hour=hour, minute=0, second=0, microsecond=0
            )

            # Generate 2-4 records per hour per AP (simulating collection intervals)
            records_per_hour = random.randint(2, 4)

            for building_id, config in BUILDINGS.items():
                for ap_id in config["access_points"]:
                    for interval in range(records_per_hour):
                        inject_anomaly = random.random() < ANOMALY_PROBABILITY

                        # Add minutes offset for each interval
                        record_time = timestamp + timedelta(
                            minutes=interval * (60 // records_per_hour)
                        )

                        device_count = generate_device_count(
                            config, hour, is_weekend, inject_anomaly
                        )
                        bandwidth = generate_bandwidth(device_count, inject_anomaly)
                        ap_load = generate_ap_load(device_count, inject_anomaly=inject_anomaly)

                        record = {
                            "record_id": str(uuid.uuid4()),
                            "timestamp": record_time.isoformat() + "Z",
                            "building_id": building_id,
                            "access_point_id": ap_id,
                            "device_count": device_count,
                            "bandwidth_mbps": bandwidth,
                            "ap_load_percent": ap_load,
                            "session_duration_avg": round(random.uniform(5, 120), 1)
                        }

                        records.append(record)
                        total_records += 1

                        if inject_anomaly:
                            anomaly_count += 1

        if (day_offset + 1) % 7 == 0:
            print(f"  Processed {day_offset + 1}/{num_days} days "
                  f"({total_records:,} records so far)")

    print(f"\nGeneration complete!")
    print(f"  Total records:  {total_records:,}")
    print(f"  Anomalies:      {anomaly_count:,} ({anomaly_count/total_records*100:.2f}%)")

    # Save records
    if output_dir:
        save_to_local(records, output_dir)
    if s3_bucket:
        save_to_s3(records, s3_bucket)

    return records


def save_to_local(records, output_dir):
    """Save records to local filesystem in partitioned structure."""
    os.makedirs(output_dir, exist_ok=True)

    for record in records:
        ts = datetime.fromisoformat(record['timestamp'].replace('Z', ''))
        dir_path = os.path.join(
            output_dir,
            f"year={ts.year}", f"month={ts.month:02d}",
            f"day={ts.day:02d}", f"hour={ts.hour:02d}"
        )
        os.makedirs(dir_path, exist_ok=True)

        filepath = os.path.join(dir_path, f"{record['record_id']}.json")
        with open(filepath, 'w') as f:
            json.dump(record, f, indent=2)

    print(f"  Saved to: {output_dir}")


def save_to_s3(records, bucket):
    """Save records to S3 in partitioned structure."""
    import boto3
    s3_client = boto3.client('s3')

    for record in records:
        ts = datetime.fromisoformat(record['timestamp'].replace('Z', ''))
        s3_key = (
            f"raw-data/year={ts.year}/month={ts.month:02d}/"
            f"day={ts.day:02d}/hour={ts.hour:02d}/"
            f"{record['record_id']}.json"
        )

        s3_client.put_object(
            Bucket=bucket,
            Key=s3_key,
            Body=json.dumps(record),
            ContentType='application/json',
            ServerSideEncryption='AES256'
        )

    print(f"  Uploaded {len(records):,} records to s3://{bucket}/raw-data/")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description="Generate simulated Wi-Fi metrics")
    parser.add_argument("--days", type=int, default=7, help="Number of days to generate")
    parser.add_argument("--output", type=str, default="./sample_data", help="Local output directory")
    parser.add_argument("--s3-bucket", type=str, default=None, help="S3 bucket name (optional)")

    args = parser.parse_args()

    generate_metrics(
        num_days=args.days,
        output_dir=args.output,
        s3_bucket=args.s3_bucket
    )
