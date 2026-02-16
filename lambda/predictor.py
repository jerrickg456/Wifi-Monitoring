import json
import os
import boto3
import joblib
import pandas as pd
from datetime import datetime, timedelta

s3_client = boto3.client('s3')
BUCKET_NAME = os.environ.get('METRICS_BUCKET', 'campus-wifi-analytics')

_models = None


def load_prediction_models():
    """Load all building-specific Prophet prediction models from S3."""
    global _models

    if _models is not None:
        return _models

    models = {}

    try:
        response = s3_client.list_objects_v2(
            Bucket=BUCKET_NAME,
            Prefix='ml-models/predictor/latest/'
        )

        for obj in response.get('Contents', []):
            if obj['Key'].endswith('_model.joblib'):
                building_id = obj['Key'].split('/')[-1].replace('_model.joblib', '')
                local_path = f'/tmp/{building_id}_model.joblib'

                if not os.path.exists(local_path):
                    s3_client.download_file(BUCKET_NAME, obj['Key'], local_path)

                models[building_id] = joblib.load(local_path)
                print(f"Loaded model for building: {building_id}")

        _models = models
        return models

    except Exception as e:
        print(f"Error loading prediction models: {e}")
        return {}


def lambda_handler(event, context):
    """
    Generate 24-hour device count predictions for all buildings.

    Triggered hourly by CloudWatch Events or on-demand via API Gateway.

    Returns predictions including:
    - Predicted device counts per hour per building
    - Confidence intervals
    - Peak hour identification
    """

    models = load_prediction_models()

    if not models:
        return {
            'statusCode': 500,
            'body': json.dumps({'error': 'No prediction models available'})
        }

    # Parse optional parameters
    if 'body' in event:
        params = json.loads(event['body']) if isinstance(event['body'], str) else event['body']
    else:
        params = event

    future_hours = min(params.get('hours_ahead', 24), 48)
    target_building = params.get('building_id', None)

    now = datetime.utcnow()
    future_dates = pd.date_range(
        start=now,
        periods=future_hours,
        freq='H'
    )

    all_predictions = []

    for building_id, model in models.items():
        # Skip if a specific building was requested and this isn't it
        if target_building and building_id != target_building:
            continue

        try:
            # Create future dataframe for Prophet
            future_df = pd.DataFrame({'ds': future_dates})

            # Generate predictions
            forecast = model.predict(future_df)

            # Identify peak hours (top 20% of predicted values)
            peak_threshold = forecast['yhat'].quantile(0.8)

            for _, row in forecast.iterrows():
                predicted_count = max(0, float(row['yhat']))  # No negative device counts
                lower_bound = max(0, float(row['yhat_lower']))
                upper_bound = max(0, float(row['yhat_upper']))

                prediction = {
                    'timestamp': row['ds'].isoformat() + 'Z',
                    'building_id': building_id,
                    'predicted_device_count': round(predicted_count, 1),
                    'lower_bound': round(lower_bound, 1),
                    'upper_bound': round(upper_bound, 1),
                    'is_predicted_peak': bool(row['yhat'] >= peak_threshold),
                    'confidence_interval': round(upper_bound - lower_bound, 1),
                    'hour_of_day': row['ds'].hour
                }
                all_predictions.append(prediction)

        except Exception as e:
            print(f"Error predicting for building {building_id}: {e}")
            continue

    # Store predictions in S3
    timestamp_str = now.strftime("%Y%m%d_%H%M%S")
    s3_key = f"predictions/{timestamp_str}.json"

    s3_client.put_object(
        Bucket=BUCKET_NAME,
        Key=s3_key,
        Body=json.dumps(all_predictions, indent=2),
        ContentType='application/json',
        ServerSideEncryption='AES256'
    )

    # Also store as "latest" for easy access
    s3_client.put_object(
        Bucket=BUCKET_NAME,
        Key='predictions/latest.json',
        Body=json.dumps(all_predictions, indent=2),
        ContentType='application/json',
        ServerSideEncryption='AES256'
    )

    # Summary statistics
    peak_hours = [p for p in all_predictions if p['is_predicted_peak']]

    return {
        'statusCode': 200,
        'headers': {
            'Content-Type': 'application/json',
            'Access-Control-Allow-Origin': '*'
        },
        'body': json.dumps({
            'message': f'Generated {len(all_predictions)} predictions for {len(models)} buildings',
            'predictions': all_predictions,
            'peak_hours_count': len(peak_hours),
            's3_key': s3_key,
            'generated_at': now.isoformat() + 'Z'
        })
    }
