import json
import os
import time
import boto3
from datetime import datetime, timedelta
from anthropic import Anthropic

# Initialize clients
anthropic_client = Anthropic(api_key=os.environ.get('ANTHROPIC_API_KEY', ''))
s3_client = boto3.client('s3')
athena_client = boto3.client('athena')

BUCKET_NAME = os.environ.get('METRICS_BUCKET', 'campus-wifi-analytics')

# ── Claude Tool Definitions ──────────────────────────────────────────────────

TOOLS = [
    {
        "name": "query_current_metrics",
        "description": "Get real-time Wi-Fi metrics for a specific building or access point. Returns current device count, bandwidth usage, and AP load.",
        "input_schema": {
            "type": "object",
            "properties": {
                "building_id": {
                    "type": "string",
                    "description": "Building identifier (e.g., 'ENG-01', 'LIB-01'). Optional — if not provided, returns metrics for all buildings."
                },
                "access_point_id": {
                    "type": "string",
                    "description": "Specific access point ID (e.g., 'AP-101'). Optional."
                }
            }
        }
    },
    {
        "name": "query_predictions",
        "description": "Get predicted peak hours and device counts for a building. Shows when access points are likely to be overloaded.",
        "input_schema": {
            "type": "object",
            "properties": {
                "building_id": {
                    "type": "string",
                    "description": "Building identifier (required)"
                },
                "hours_ahead": {
                    "type": "integer",
                    "description": "How many hours ahead to predict (default 24, max 48)"
                }
            },
            "required": ["building_id"]
        }
    },
    {
        "name": "query_anomalies",
        "description": "Retrieve detected network anomalies within a time range. Returns unusual traffic spikes, suspicious patterns, and critical alerts.",
        "input_schema": {
            "type": "object",
            "properties": {
                "start_time": {
                    "type": "string",
                    "description": "Start timestamp in ISO-8601 format"
                },
                "end_time": {
                    "type": "string",
                    "description": "End timestamp in ISO-8601 format"
                },
                "severity": {
                    "type": "string",
                    "enum": ["NORMAL", "SUSPICIOUS", "CRITICAL"],
                    "description": "Filter by severity level (optional)"
                }
            },
            "required": ["start_time", "end_time"]
        }
    },
    {
        "name": "query_historical_usage",
        "description": "Query historical usage patterns using Amazon Athena. Analyze trends, compare time periods, and find patterns across buildings.",
        "input_schema": {
            "type": "object",
            "properties": {
                "query_type": {
                    "type": "string",
                    "enum": ["hourly", "daily", "weekly"],
                    "description": "Aggregation level for the query"
                },
                "building_id": {
                    "type": "string",
                    "description": "Optional building filter"
                },
                "start_date": {
                    "type": "string",
                    "description": "Start date in YYYY-MM-DD format"
                },
                "end_date": {
                    "type": "string",
                    "description": "End date in YYYY-MM-DD format"
                }
            },
            "required": ["query_type", "start_date", "end_date"]
        }
    }
]

# ── Tool Implementation Functions ────────────────────────────────────────────


def query_current_metrics(building_id=None, access_point_id=None):
    """Fetch current metrics from latest S3 data."""
    now = datetime.utcnow()

    # Look at the last hour's data
    s3_prefix = (
        f"raw-data/year={now.year}/month={now.month:02d}/"
        f"day={now.day:02d}/hour={now.hour:02d}/"
    )

    response = s3_client.list_objects_v2(
        Bucket=BUCKET_NAME,
        Prefix=s3_prefix,
        MaxKeys=100
    )

    metrics = []
    for obj in response.get('Contents', []):
        data = json.loads(
            s3_client.get_object(Bucket=BUCKET_NAME, Key=obj['Key'])['Body'].read()
        )

        if building_id and data.get('building_id') != building_id:
            continue
        if access_point_id and data.get('access_point_id') != access_point_id:
            continue

        metrics.append(data)

    if not metrics:
        return {"message": "No metrics found for the specified filters in the current hour.",
                "filters": {"building_id": building_id, "access_point_id": access_point_id}}

    return {"metrics": metrics, "count": len(metrics), "period": s3_prefix}


def query_predictions(building_id, hours_ahead=24):
    """Fetch predictions from the latest prediction file."""
    try:
        predictions = json.loads(
            s3_client.get_object(
                Bucket=BUCKET_NAME,
                Key='predictions/latest.json'
            )['Body'].read()
        )

        building_predictions = [
            p for p in predictions if p['building_id'] == building_id
        ]

        return {
            "predictions": building_predictions[:hours_ahead],
            "building_id": building_id,
            "count": len(building_predictions[:hours_ahead])
        }

    except Exception as e:
        return {"error": f"No predictions available: {str(e)}"}


def query_anomalies(start_time, end_time, severity=None):
    """Query detected anomalies from S3."""
    start_dt = datetime.fromisoformat(start_time.replace('Z', '+00:00'))
    end_dt = datetime.fromisoformat(end_time.replace('Z', '+00:00'))

    anomalies = []
    current_dt = start_dt

    while current_dt.date() <= end_dt.date():
        s3_prefix = (
            f"anomalies/year={current_dt.year}/month={current_dt.month:02d}/"
            f"day={current_dt.day:02d}/"
        )

        try:
            response = s3_client.list_objects_v2(
                Bucket=BUCKET_NAME,
                Prefix=s3_prefix
            )

            for obj in response.get('Contents', []):
                data = json.loads(
                    s3_client.get_object(Bucket=BUCKET_NAME, Key=obj['Key'])['Body'].read()
                )
                if severity and data.get('severity') != severity:
                    continue
                anomalies.append(data)

        except Exception:
            pass

        current_dt += timedelta(days=1)

    return {
        "anomalies": anomalies,
        "count": len(anomalies),
        "period": {"start": start_time, "end": end_time},
        "severity_filter": severity
    }


def query_historical_usage(query_type, start_date, end_date, building_id=None):
    """Execute Athena query for historical usage patterns."""
    start_year = int(start_date[:4])
    end_year = int(end_date[:4])

    if query_type == "hourly":
        sql = f"""
        SELECT building_id, hour,
               AVG(avg_device_count) as avg_devices,
               AVG(avg_bandwidth) as avg_bandwidth,
               AVG(avg_ap_load) as avg_load
        FROM wifi_hourly_metrics
        WHERE year >= {start_year} AND year <= {end_year}
        """
        if building_id:
            sql += f" AND building_id = '{building_id}'"
        sql += " GROUP BY building_id, hour ORDER BY building_id, hour"

    elif query_type == "daily":
        sql = f"""
        SELECT building_id, year, month, day,
               AVG(avg_device_count) as daily_avg_devices,
               MAX(peak_device_count) as daily_peak_devices,
               AVG(avg_bandwidth) as daily_avg_bandwidth
        FROM wifi_hourly_metrics
        WHERE year >= {start_year} AND year <= {end_year}
        """
        if building_id:
            sql += f" AND building_id = '{building_id}'"
        sql += " GROUP BY building_id, year, month, day ORDER BY year, month, day"

    elif query_type == "weekly":
        sql = f"""
        SELECT building_id,
               year, CEIL(CAST(day AS DOUBLE) / 7) as week,
               AVG(avg_device_count) as weekly_avg_devices,
               MAX(peak_device_count) as weekly_peak_devices
        FROM wifi_hourly_metrics
        WHERE year >= {start_year} AND year <= {end_year}
        """
        if building_id:
            sql += f" AND building_id = '{building_id}'"
        sql += " GROUP BY building_id, year, CEIL(CAST(day AS DOUBLE) / 7)"

    try:
        response = athena_client.start_query_execution(
            QueryString=sql,
            ResultConfiguration={
                'OutputLocation': f's3://{BUCKET_NAME}/athena-results/'
            }
        )

        query_execution_id = response['QueryExecutionId']

        # Poll for query completion (max 30 seconds)
        for _ in range(30):
            status = athena_client.get_query_execution(
                QueryExecutionId=query_execution_id
            )
            state = status['QueryExecution']['Status']['State']

            if state in ('SUCCEEDED', 'FAILED', 'CANCELLED'):
                break
            time.sleep(1)

        if state != 'SUCCEEDED':
            return {"error": f"Athena query {state}", "query": sql}

        # Get results
        results = athena_client.get_query_results(
            QueryExecutionId=query_execution_id
        )

        headers = [
            col['Label']
            for col in results['ResultSet']['ResultSetMetadata']['ColumnInfo']
        ]

        data = []
        for row in results['ResultSet']['Rows'][1:]:  # Skip header row
            data.append(dict(zip(
                headers,
                [field.get('VarCharValue', '') for field in row['Data']]
            )))

        return {"data": data, "count": len(data), "query_type": query_type}

    except Exception as e:
        return {"error": f"Athena query failed: {str(e)}"}


def execute_tool(tool_name, tool_input):
    """Route tool execution to the appropriate function."""
    tool_map = {
        "query_current_metrics": query_current_metrics,
        "query_predictions": query_predictions,
        "query_anomalies": query_anomalies,
        "query_historical_usage": query_historical_usage,
    }

    handler = tool_map.get(tool_name)
    if handler is None:
        return {"error": f"Unknown tool: {tool_name}"}

    return handler(**tool_input)


# ── Main Lambda Handler ─────────────────────────────────────────────────────


def lambda_handler(event, context):
    """
    Handle chatbot requests using Claude API with tool use.

    Expected request body:
    {
        "message": "What's the current usage in Engineering?",
        "history": [],
        "conversation_id": "optional-id"
    }
    """

    try:
        # Parse request
        if 'body' in event:
            body = json.loads(event['body']) if isinstance(event['body'], str) else event['body']
        else:
            body = event

        user_message = body.get('message', '')
        conversation_history = body.get('history', [])

        if not user_message:
            return {
                'statusCode': 400,
                'headers': {'Content-Type': 'application/json',
                            'Access-Control-Allow-Origin': '*'},
                'body': json.dumps({'error': 'Message is required'})
            }

        # System prompt — defines Claude's role and behavior
        system_prompt = """You are an expert network analytics assistant for a campus Wi-Fi monitoring system.

Your role is to help network administrators:
- Understand current network usage and performance
- Identify potential issues before they become problems
- Make data-driven decisions about infrastructure upgrades
- Predict peak usage times to plan maintenance windows

Key capabilities:
- Query real-time metrics for any building or access point
- Predict future usage patterns and peak hours
- Analyze historical trends and compare time periods
- Identify and explain detected anomalies with severity levels

Guidelines:
- Be concise and technical — your users are network professionals
- Always provide specific numbers and data points when available
- When asked about predictions, include confidence levels and intervals
- For anomalies, explain severity, potential causes, and recommended actions
- Suggest actionable recommendations when appropriate
- Use the tools to fetch real data — never fabricate numbers
- Format responses using markdown for readability

Campus buildings:
- ENG-01: Engineering Building (labs, offices)
- LIB-01: University Library (study spaces, computer labs)
- STUDENT-01: Student Center (cafeteria, common areas)
- DORM-01: Residence Hall (dormitory rooms)
"""

        # Build messages array
        messages = conversation_history + [{"role": "user", "content": user_message}]

        # Call Claude API with tools
        response = anthropic_client.messages.create(
            model="claude-sonnet-4-20250514",
            max_tokens=4096,
            system=system_prompt,
            tools=TOOLS,
            messages=messages
        )

        # Handle tool use loop
        max_tool_rounds = 5
        current_round = 0

        while response.stop_reason == "tool_use" and current_round < max_tool_rounds:
            current_round += 1

            # Extract and execute tool calls
            tool_use_blocks = [
                block for block in response.content if block.type == "tool_use"
            ]

            tool_results = []
            for tool_use in tool_use_blocks:
                print(f"Executing tool: {tool_use.name} with input: {tool_use.input}")
                result = execute_tool(tool_use.name, tool_use.input)
                tool_results.append({
                    "type": "tool_result",
                    "tool_use_id": tool_use.id,
                    "content": json.dumps(result, default=str)
                })

            # Continue conversation with tool results
            messages.append({"role": "assistant", "content": response.content})
            messages.append({"role": "user", "content": tool_results})

            response = anthropic_client.messages.create(
                model="claude-sonnet-4-20250514",
                max_tokens=4096,
                system=system_prompt,
                tools=TOOLS,
                messages=messages
            )

        # Extract final text response
        assistant_message = ""
        for block in response.content:
            if hasattr(block, 'text'):
                assistant_message += block.text

        return {
            'statusCode': 200,
            'headers': {
                'Content-Type': 'application/json',
                'Access-Control-Allow-Origin': '*',
                'Access-Control-Allow-Headers': 'Content-Type,Authorization',
                'Access-Control-Allow-Methods': 'POST,OPTIONS'
            },
            'body': json.dumps({
                'response': assistant_message,
                'conversation_id': body.get('conversation_id', 'new'),
                'tool_calls_made': current_round
            })
        }

    except Exception as e:
        print(f"Chatbot error: {str(e)}")
        return {
            'statusCode': 500,
            'headers': {
                'Content-Type': 'application/json',
                'Access-Control-Allow-Origin': '*'
            },
            'body': json.dumps({'error': f'Chatbot error: {str(e)}'})
        }
