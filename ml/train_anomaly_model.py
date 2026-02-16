"""
Anomaly Detection Model Training — Isolation Forest

Trains an Isolation Forest model on engineered Wi-Fi metrics features
to detect unusual network behavior patterns.

Features:
- Device count and bandwidth statistics
- Rolling averages (7-day)
- Deviation scores
- Time-based features (hour, weekend)
- Bandwidth utilization

Output: Trained model + scaler saved to S3
"""

import os
import pandas as pd
import numpy as np
from sklearn.ensemble import IsolationForest
from sklearn.preprocessing import StandardScaler
from sklearn.metrics import (
    precision_score, recall_score, f1_score,
    classification_report, confusion_matrix
)
from sklearn.model_selection import train_test_split
import joblib
import boto3
from datetime import datetime


def load_training_data(s3_path="s3://campus-wifi-analytics/ml-features/"):
    """Load engineered features from S3 Parquet files."""
    print(f"Loading training data from: {s3_path}")
    df = pd.read_parquet(s3_path)
    print(f"Loaded {len(df)} records with {len(df.columns)} columns")
    return df


def prepare_features(df):
    """Select and prepare features for anomaly detection."""
    feature_columns = [
        'avg_device_count',
        'avg_bandwidth',
        'avg_ap_load',
        'device_count_7d_avg',
        'device_count_deviation',
        'bandwidth_utilization',
        'hour_of_day',
        'is_weekend'
    ]

    X = df[feature_columns].fillna(0)

    # Normalize features
    scaler = StandardScaler()
    X_scaled = scaler.fit_transform(X)

    print(f"\nFeature matrix shape: {X_scaled.shape}")
    print(f"Feature columns: {feature_columns}")

    return X, X_scaled, scaler, feature_columns


def train_model(X_scaled, contamination=0.05):
    """Train Isolation Forest model."""
    print(f"\nTraining Isolation Forest (contamination={contamination})...")

    model = IsolationForest(
        contamination=contamination,
        random_state=42,
        n_estimators=100,
        max_samples='auto',
        n_jobs=-1,
        verbose=1
    )

    model.fit(X_scaled)
    print("Training complete.")

    return model


def evaluate_model(model, X_scaled, df):
    """Evaluate model performance."""
    predictions = model.predict(X_scaled)
    anomaly_scores = model.score_samples(X_scaled)

    df = df.copy()
    df['anomaly_score'] = anomaly_scores
    df['is_predicted_anomaly'] = (predictions == -1).astype(int)

    # Summary statistics
    total = len(df)
    detected_anomalies = df['is_predicted_anomaly'].sum()
    anomaly_rate = (detected_anomalies / total) * 100

    print(f"\n{'='*60}")
    print("MODEL EVALUATION RESULTS")
    print(f"{'='*60}")
    print(f"  Total records:       {total:,}")
    print(f"  Detected anomalies:  {detected_anomalies:,} ({anomaly_rate:.2f}%)")
    print(f"  Anomaly score range: [{anomaly_scores.min():.4f}, {anomaly_scores.max():.4f}]")
    print(f"  Mean anomaly score:  {anomaly_scores.mean():.4f}")

    # If we have ground truth labels from feature engineering
    if 'is_anomaly' in df.columns:
        ground_truth = df['is_anomaly'].values

        precision = precision_score(ground_truth, df['is_predicted_anomaly'], zero_division=0)
        recall = recall_score(ground_truth, df['is_predicted_anomaly'], zero_division=0)
        f1 = f1_score(ground_truth, df['is_predicted_anomaly'], zero_division=0)

        print(f"\n  Against ground truth labels:")
        print(f"  Precision: {precision:.4f}")
        print(f"  Recall:    {recall:.4f}")
        print(f"  F1 Score:  {f1:.4f}")

        print(f"\n  Confusion Matrix:")
        cm = confusion_matrix(ground_truth, df['is_predicted_anomaly'])
        print(f"    TN={cm[0][0]:,}  FP={cm[0][1]:,}")
        print(f"    FN={cm[1][0]:,}  TP={cm[1][1]:,}")

    print(f"{'='*60}")

    return df


def save_model_to_s3(model, scaler, bucket='campus-wifi-analytics'):
    """Save trained model and scaler to S3."""
    timestamp = datetime.now().strftime("%Y%m%d_%H%M%S")

    # Save locally first
    model_filename = f"/tmp/anomaly_model_{timestamp}.joblib"
    scaler_filename = f"/tmp/scaler_{timestamp}.joblib"

    joblib.dump(model, model_filename)
    joblib.dump(scaler, scaler_filename)

    s3_client = boto3.client('s3')

    # Save versioned copy
    s3_client.upload_file(
        model_filename, bucket,
        f'ml-models/anomaly_detector/{timestamp}/model.joblib'
    )
    s3_client.upload_file(
        scaler_filename, bucket,
        f'ml-models/anomaly_detector/{timestamp}/scaler.joblib'
    )

    # Save as "latest" for real-time inference
    s3_client.upload_file(
        model_filename, bucket,
        'ml-models/anomaly_detector/latest/model.joblib'
    )
    s3_client.upload_file(
        scaler_filename, bucket,
        'ml-models/anomaly_detector/latest/scaler.joblib'
    )

    print(f"\nModel saved to S3:")
    print(f"  Versioned: ml-models/anomaly_detector/{timestamp}/")
    print(f"  Latest:    ml-models/anomaly_detector/latest/")

    # Cleanup temp files
    os.remove(model_filename)
    os.remove(scaler_filename)


def main():
    """Main training pipeline."""
    print("="*60)
    print("ANOMALY DETECTION MODEL TRAINING")
    print("="*60)

    # Step 1: Load data
    df = load_training_data()

    # Step 2: Prepare features
    X, X_scaled, scaler, feature_cols = prepare_features(df)

    # Step 3: Train model
    model = train_model(X_scaled, contamination=0.05)

    # Step 4: Evaluate
    results_df = evaluate_model(model, X_scaled, df)

    # Step 5: Save to S3
    save_model_to_s3(model, scaler)

    print("\nTraining pipeline completed successfully!")


if __name__ == "__main__":
    main()
