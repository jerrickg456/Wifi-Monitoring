"""
Peak Hour Prediction Model Training — Facebook Prophet

Trains per-building Prophet models for time-series device count
forecasting. Supports daily and weekly seasonality detection.

Output: One model per building, saved to S3
"""

import os
import pandas as pd
import numpy as np
from prophet import Prophet
import joblib
import boto3
from datetime import datetime
import warnings

warnings.filterwarnings('ignore')


def load_historical_data(s3_path="s3://campus-wifi-analytics/processed-data/"):
    """Load processed historical data from S3."""
    print(f"Loading historical data from: {s3_path}")
    df = pd.read_parquet(s3_path)
    print(f"Loaded {len(df)} records")
    return df


def prepare_building_data(df, building_id):
    """Prepare data for Prophet (requires 'ds' and 'y' columns)."""
    building_df = df[df['building_id'] == building_id].copy()

    if 'timestamp' in building_df.columns:
        time_col = 'timestamp'
    elif 'date' in building_df.columns:
        time_col = 'date'
    else:
        raise ValueError(f"No timestamp column found for building {building_id}")

    # Ensure datetime format
    building_df[time_col] = pd.to_datetime(building_df[time_col])

    # Aggregate to hourly data if needed
    if 'avg_device_count' in building_df.columns:
        value_col = 'avg_device_count'
    elif 'daily_avg_devices' in building_df.columns:
        value_col = 'daily_avg_devices'
    else:
        value_col = 'device_count'

    building_df = building_df.groupby(
        pd.Grouper(key=time_col, freq='H')
    ).agg({value_col: 'mean'}).reset_index()

    building_df = building_df.rename(columns={
        time_col: 'ds',
        value_col: 'y'
    })

    # Remove missing values
    building_df = building_df.dropna(subset=['y'])

    # Ensure non-negative
    building_df['y'] = building_df['y'].clip(lower=0)

    return building_df


def train_building_model(building_df, building_id):
    """Train a Prophet model for a single building."""
    print(f"\n  Training model for building: {building_id}")
    print(f"  Data points: {len(building_df)}")

    if len(building_df) < 48:  # Need at least 2 days of hourly data
        print(f"  ⚠ Insufficient data for {building_id}. Skipping.")
        return None

    model = Prophet(
        yearly_seasonality=True,
        weekly_seasonality=True,
        daily_seasonality=True,
        changepoint_prior_scale=0.05,
        seasonality_prior_scale=10.0,
        interval_width=0.95
    )

    # Add campus-specific seasonalities
    model.add_seasonality(
        name='semester',
        period=120,  # ~4 months
        fourier_order=5
    )

    model.fit(building_df)

    # Validate with in-sample predictions
    forecast = model.predict(building_df)
    residuals = building_df['y'].values - forecast['yhat'].values[:len(building_df)]
    mae = np.mean(np.abs(residuals))
    mape = np.mean(np.abs(residuals / (building_df['y'].values + 1e-8))) * 100

    print(f"  MAE:  {mae:.2f} devices")
    print(f"  MAPE: {mape:.2f}%")

    return model


def generate_sample_forecast(model, building_id, hours=24):
    """Generate and display a sample forecast."""
    future = model.make_future_dataframe(periods=hours, freq='H')
    forecast = model.predict(future)

    # Get last N predictions only
    predictions = forecast.tail(hours)

    peak_threshold = predictions['yhat'].quantile(0.8)
    peak_hours = predictions[predictions['yhat'] >= peak_threshold]

    print(f"\n  24-Hour Forecast for {building_id}:")
    print(f"  {'Hour':<6} {'Predicted':>10} {'Lower':>8} {'Upper':>8} {'Peak':>6}")
    print(f"  {'-'*40}")

    for _, row in predictions.iterrows():
        is_peak = "★" if row['yhat'] >= peak_threshold else ""
        print(f"  {row['ds'].strftime('%H:%M'):<6} "
              f"{max(0, row['yhat']):>10.1f} "
              f"{max(0, row['yhat_lower']):>8.1f} "
              f"{max(0, row['yhat_upper']):>8.1f} "
              f"{is_peak:>6}")


def save_models_to_s3(models, bucket='campus-wifi-analytics'):
    """Save all building models to S3."""
    timestamp = datetime.now().strftime("%Y%m%d_%H%M%S")
    s3_client = boto3.client('s3')

    for building_id, model in models.items():
        model_filename = f"/tmp/predictor_{building_id}_{timestamp}.joblib"
        joblib.dump(model, model_filename)

        # Versioned copy
        s3_client.upload_file(
            model_filename, bucket,
            f'ml-models/predictor/{timestamp}/{building_id}_model.joblib'
        )

        # Latest copy
        s3_client.upload_file(
            model_filename, bucket,
            f'ml-models/predictor/latest/{building_id}_model.joblib'
        )

        os.remove(model_filename)
        print(f"  Saved: {building_id}_model.joblib")

    print(f"\n  All models saved to: ml-models/predictor/{timestamp}/")
    print(f"  Latest models:       ml-models/predictor/latest/")


def main():
    """Main training pipeline."""
    print("="*60)
    print("PEAK HOUR PREDICTION MODEL TRAINING")
    print("="*60)

    # Step 1: Load data
    df = load_historical_data()

    # Step 2: Train models per building
    buildings = df['building_id'].unique()
    print(f"\nBuildings found: {list(buildings)}")

    models = {}
    for building_id in buildings:
        try:
            building_df = prepare_building_data(df, building_id)
            model = train_building_model(building_df, building_id)

            if model is not None:
                models[building_id] = model
                generate_sample_forecast(model, building_id)

        except Exception as e:
            print(f"  ✗ Error training model for {building_id}: {e}")

    # Step 3: Save models
    if models:
        print(f"\n{'='*60}")
        print(f"Saving {len(models)} models to S3...")
        save_models_to_s3(models)
    else:
        print("\n⚠ No models were trained successfully.")

    print(f"\n{'='*60}")
    print(f"Training pipeline completed.")
    print(f"  Models trained: {len(models)}/{len(buildings)}")
    print(f"{'='*60}")


if __name__ == "__main__":
    main()
