import json
import os
import boto3
import joblib
import numpy as np
from datetime import datetime

s3_client = boto3.client('s3')
sns_client = boto3.client('sns')
cloudwatch = boto3.client('cloudwatch')

BUCKET_NAME = os.environ.get('METRICS_BUCKET', 'campus-wifi-analytics')
ALERT_TOPIC_ARN = os.environ.get('ALERT_TOPIC_ARN', '')

# Model cache paths in Lambda /tmp
MODEL_PATH = '/tmp/anomaly_model.joblib'
SCALER_PATH = '/tmp/scaler.joblib'

_model = None
_scaler = None


def load_model():
    """Load and cache the anomaly detection model from S3."""
    global _model, _scaler

    if _model is not None and _scaler is not None:
        return _model, _scaler

    try:
        if not os.path.exists(MODEL_PATH):
            s3_client.download_file(
                BUCKET_NAME,
                'ml-models/anomaly_detector/latest/model.joblib',
                MODEL_PATH
            )
        if not os.path.exists(SCALER_PATH):
            s3_client.download_file(
                BUCKET_NAME,
                'ml-models/anomaly_detector/latest/scaler.joblib',
                SCALER_PATH
            )

        _model = joblib.load(MODEL_PATH)
        _scaler = joblib.load(SCALER_PATH)
        return _model, _scaler

    except Exception as e:
        print(f"Error loading model: {e}")
        return None, None


def classify_severity(anomaly_score):
    """Classify anomaly severity based on score threshold."""
    if anomaly_score < -0.5:
        return "CRITICAL"
    elif anomaly_score < -0.3:
        return "SUSPICIOUS"
    else:
        return "NORMAL"


def lambda_handler(event, context):
    """
    Detect anomalies in real-time Wi-Fi metrics.

    Can be triggered by:
    - SQS queue (batch processing)
    - Direct invocation with metrics payload
    - CloudWatch Events (scheduled polling)
    """

    model, scaler = load_model()
    if model is None:
        return {
            'statusCode': 500,
            'body': json.dumps({'error': 'Anomaly detection model not available'})
        }

    # Parse metrics from event (support SQS and direct invocation)
    if 'Records' in event:
        # SQS trigger
        metrics_list = [json.loads(r['body']) for r in event['Records']]
    elif isinstance(event, list):
        metrics_list = event
    else:
        metrics_list = [json.loads(event['body']) if 'body' in event else event]

    results = []

    for metrics in metrics_list:
        try:
            timestamp = datetime.fromisoformat(
                metrics['timestamp'].replace('Z', '+00:00')
            )

            # Extract features in the same order as training
            features = np.array([[
                metrics['device_count'],
                metrics['bandwidth_mbps'],
                metrics['ap_load_percent'],
                metrics.get('device_count_7d_avg', metrics['device_count']),
                metrics.get('device_count_deviation', 0),
                metrics.get('bandwidth_utilization', 0.5),
                timestamp.hour,
                1 if timestamp.weekday() in [5, 6] else 0
            ]])

            # Scale and predict
            features_scaled = scaler.transform(features)
            prediction = model.predict(features_scaled)[0]
            anomaly_score = model.score_samples(features_scaled)[0]

            is_anomaly = prediction == -1
            severity = classify_severity(anomaly_score)

            result = {
                'timestamp': metrics['timestamp'],
                'building_id': metrics['building_id'],
                'access_point_id': metrics['access_point_id'],
                'is_anomaly': bool(is_anomaly),
                'anomaly_score': round(float(anomaly_score), 4),
                'severity': severity,
                'device_count': metrics['device_count'],
                'bandwidth_mbps': metrics['bandwidth_mbps'],
                'ap_load_percent': metrics['ap_load_percent']
            }

            # Store anomaly if detected
            if is_anomaly:
                s3_key = (
                    f"anomalies/year={timestamp.year}/month={timestamp.month:02d}/"
                    f"day={timestamp.day:02d}/"
                    f"{metrics['access_point_id']}_{timestamp.strftime('%H%M%S')}.json"
                )

                s3_client.put_object(
                    Bucket=BUCKET_NAME,
                    Key=s3_key,
                    Body=json.dumps(result),
                    ContentType='application/json',
                    ServerSideEncryption='AES256'
                )

                # Publish CloudWatch custom metric
                cloudwatch.put_metric_data(
                    Namespace='WiFiAnalytics/Custom',
                    MetricData=[{
                        'MetricName': 'CriticalAnomalies' if severity == 'CRITICAL' else 'Anomalies',
                        'Value': 1,
                        'Unit': 'Count',
                        'Dimensions': [
                            {'Name': 'BuildingId', 'Value': metrics['building_id']},
                            {'Name': 'Severity', 'Value': severity}
                        ]
                    }]
                )

                # Send SNS alert for critical anomalies
                if severity == "CRITICAL" and ALERT_TOPIC_ARN:
                    sns_client.publish(
                        TopicArn=ALERT_TOPIC_ARN,
                        Subject=f"🚨 CRITICAL: Wi-Fi Anomaly - {metrics['building_id']}",
                        Message=(
                            f"Critical Wi-Fi anomaly detected!\n\n"
                            f"Building: {metrics['building_id']}\n"
                            f"Access Point: {metrics['access_point_id']}\n"
                            f"Time: {metrics['timestamp']}\n"
                            f"Device Count: {metrics['device_count']}\n"
                            f"Bandwidth: {metrics['bandwidth_mbps']} Mbps\n"
                            f"AP Load: {metrics['ap_load_percent']}%\n"
                            f"Anomaly Score: {anomaly_score:.4f}\n\n"
                            f"Please investigate immediately."
                        )
                    )

            results.append(result)

        except Exception as e:
            print(f"Error processing metric: {e}")
            results.append({
                'error': str(e),
                'building_id': metrics.get('building_id', 'unknown')
            })

    return {
        'statusCode': 200,
        'headers': {
            'Content-Type': 'application/json',
            'Access-Control-Allow-Origin': '*'
        },
        'body': json.dumps({
            'results': results,
            'processed_count': len(results),
            'anomalies_found': sum(1 for r in results if r.get('is_anomaly', False))
        })
    }
