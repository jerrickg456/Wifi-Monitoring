import json
import boto3
import os
from datetime import datetime
import uuid

s3_client = boto3.client('s3')
BUCKET_NAME = os.environ.get('METRICS_BUCKET', 'campus-wifi-analytics')


def lambda_handler(event, context):
    """
    Collect Wi-Fi metrics from campus network and store in S3.

    Expected event format (via API Gateway POST /api/v1/metrics):
    {
        "building_id": "ENG-01",
        "access_point_id": "AP-101",
        "device_count": 45,
        "bandwidth_mbps": 234.5,
        "ap_load_percent": 67.3,
        "session_duration_avg": 12.5
    }
    """

    try:
        # Parse incoming metrics (support both direct invocation and API Gateway)
        if 'body' in event:
            metrics = json.loads(event['body']) if isinstance(event['body'], str) else event['body']
        else:
            metrics = event

        # Validate required fields
        required_fields = ['building_id', 'access_point_id', 'device_count',
                           'bandwidth_mbps', 'ap_load_percent']
        for field in required_fields:
            if field not in metrics:
                return {
                    'statusCode': 400,
                    'headers': {'Content-Type': 'application/json',
                                'Access-Control-Allow-Origin': '*'},
                    'body': json.dumps({'error': f'Missing required field: {field}'})
                }

        # Add timestamp and metadata
        timestamp = datetime.utcnow()
        record = {
            "record_id": str(uuid.uuid4()),
            "timestamp": timestamp.isoformat() + 'Z',
            "building_id": metrics['building_id'],
            "access_point_id": metrics['access_point_id'],
            "device_count": int(metrics['device_count']),
            "bandwidth_mbps": float(metrics['bandwidth_mbps']),
            "ap_load_percent": float(metrics['ap_load_percent']),
            "session_duration_avg": float(metrics.get('session_duration_avg', 0))
        }

        # Store in S3 with time-partitioned path for efficient querying
        s3_key = (
            f"raw-data/year={timestamp.year}/month={timestamp.month:02d}/"
            f"day={timestamp.day:02d}/hour={timestamp.hour:02d}/"
            f"{record['record_id']}.json"
        )

        s3_client.put_object(
            Bucket=BUCKET_NAME,
            Key=s3_key,
            Body=json.dumps(record),
            ContentType='application/json',
            ServerSideEncryption='AES256'
        )

        # Publish custom CloudWatch metric
        cloudwatch = boto3.client('cloudwatch')
        cloudwatch.put_metric_data(
            Namespace='WiFiAnalytics/Custom',
            MetricData=[
                {
                    'MetricName': 'MetricsIngested',
                    'Value': 1,
                    'Unit': 'Count',
                    'Dimensions': [
                        {'Name': 'BuildingId', 'Value': record['building_id']}
                    ]
                }
            ]
        )

        return {
            'statusCode': 200,
            'headers': {
                'Content-Type': 'application/json',
                'Access-Control-Allow-Origin': '*'
            },
            'body': json.dumps({
                'message': 'Metrics stored successfully',
                'record_id': record['record_id'],
                's3_key': s3_key
            })
        }

    except json.JSONDecodeError:
        return {
            'statusCode': 400,
            'headers': {'Content-Type': 'application/json',
                        'Access-Control-Allow-Origin': '*'},
            'body': json.dumps({'error': 'Invalid JSON in request body'})
        }
    except Exception as e:
        print(f"Error processing metrics: {str(e)}")
        return {
            'statusCode': 500,
            'headers': {'Content-Type': 'application/json',
                        'Access-Control-Allow-Origin': '*'},
            'body': json.dumps({'error': f'Internal server error: {str(e)}'})
        }
