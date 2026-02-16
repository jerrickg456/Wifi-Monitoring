"""
Unit Tests for Lambda Functions

Tests the core logic of:
- Metrics Collector
- Anomaly Detector
"""

import json
import pytest
from unittest.mock import patch, MagicMock
from datetime import datetime


# ── Metrics Collector Tests ──────────────────────────────────────────────────

class TestMetricsCollector:
    """Tests for lambda/metrics_collector.py"""

    @patch('boto3.client')
    def test_valid_metrics_stored_successfully(self, mock_boto3):
        """Valid metrics should be stored in S3 and return 200."""
        from lambda.metrics_collector import lambda_handler

        mock_s3 = MagicMock()
        mock_cw = MagicMock()
        mock_boto3.side_effect = lambda service: {
            's3': mock_s3, 'cloudwatch': mock_cw
        }.get(service, MagicMock())

        event = {
            'body': json.dumps({
                'building_id': 'ENG-01',
                'access_point_id': 'AP-101',
                'device_count': 45,
                'bandwidth_mbps': 234.5,
                'ap_load_percent': 67.3
            })
        }

        result = lambda_handler(event, None)

        assert result['statusCode'] == 200
        body = json.loads(result['body'])
        assert body['message'] == 'Metrics stored successfully'
        assert 'record_id' in body

    @patch('boto3.client')
    def test_missing_required_field_returns_400(self, mock_boto3):
        """Missing required fields should return 400."""
        from lambda.metrics_collector import lambda_handler

        event = {
            'body': json.dumps({
                'building_id': 'ENG-01'
                # Missing other required fields
            })
        }

        result = lambda_handler(event, None)
        assert result['statusCode'] == 400

    @patch('boto3.client')
    def test_invalid_json_returns_400(self, mock_boto3):
        """Invalid JSON body should return 400."""
        from lambda.metrics_collector import lambda_handler

        event = {'body': 'not valid json{{{'}

        result = lambda_handler(event, None)
        assert result['statusCode'] == 400

    @patch('boto3.client')
    def test_direct_invocation_without_body(self, mock_boto3):
        """Direct invocation (no 'body' key) should work."""
        from lambda.metrics_collector import lambda_handler

        mock_s3 = MagicMock()
        mock_cw = MagicMock()
        mock_boto3.side_effect = lambda service: {
            's3': mock_s3, 'cloudwatch': mock_cw
        }.get(service, MagicMock())

        event = {
            'building_id': 'LIB-01',
            'access_point_id': 'AP-201',
            'device_count': 30,
            'bandwidth_mbps': 150.0,
            'ap_load_percent': 45.0
        }

        result = lambda_handler(event, None)
        assert result['statusCode'] == 200


# ── Anomaly Detector Tests ───────────────────────────────────────────────────

class TestAnomalyDetector:
    """Tests for lambda/anomaly_detector.py"""

    def test_severity_classification(self):
        """Verify severity thresholds."""
        from lambda.anomaly_detector import classify_severity

        assert classify_severity(-0.6) == "CRITICAL"
        assert classify_severity(-0.4) == "SUSPICIOUS"
        assert classify_severity(-0.2) == "NORMAL"
        assert classify_severity(0.1) == "NORMAL"

    @patch('boto3.client')
    def test_model_not_loaded_returns_500(self, mock_boto3):
        """When model can't be loaded, should return 500."""
        from lambda.anomaly_detector import lambda_handler

        mock_s3 = MagicMock()
        mock_s3.download_file.side_effect = Exception("Model not found")
        mock_boto3.return_value = mock_s3

        event = {
            'timestamp': '2024-02-01T10:00:00Z',
            'building_id': 'ENG-01',
            'access_point_id': 'AP-101',
            'device_count': 25,
            'bandwidth_mbps': 100,
            'ap_load_percent': 50
        }

        result = lambda_handler(event, None)
        assert result['statusCode'] == 500


# ── Data Generator Tests ────────────────────────────────────────────────────

class TestDataGenerator:
    """Tests for scripts/data_generator.py"""

    def test_device_count_non_negative(self):
        """Generated device counts should never be negative."""
        from scripts.data_generator import generate_device_count, BUILDINGS

        config = BUILDINGS["ENG-01"]
        for hour in range(24):
            for _ in range(100):
                count = generate_device_count(config, hour, False)
                assert count >= 0, f"Negative device count at hour {hour}"

    def test_ap_load_in_range(self):
        """AP load should be between 0 and 100."""
        from scripts.data_generator import generate_ap_load

        for _ in range(1000):
            load = generate_ap_load(50)
            assert 0 <= load <= 100, f"AP load out of range: {load}"

    def test_weekend_factor_reduces_traffic(self):
        """Weekend should generally reduce traffic for academic buildings."""
        from scripts.data_generator import generate_device_count, BUILDINGS

        config = BUILDINGS["ENG-01"]
        weekday_counts = [generate_device_count(config, 10, False) for _ in range(100)]
        weekend_counts = [generate_device_count(config, 10, True) for _ in range(100)]

        avg_weekday = sum(weekday_counts) / len(weekday_counts)
        avg_weekend = sum(weekend_counts) / len(weekend_counts)

        assert avg_weekend < avg_weekday, "Weekend should have less traffic for ENG building"

    def test_anomaly_injection(self):
        """Anomaly injection should create significantly different values."""
        from scripts.data_generator import generate_device_count, BUILDINGS

        config = BUILDINGS["ENG-01"]
        normal = [generate_device_count(config, 10, False, False) for _ in range(100)]
        anomaly = [generate_device_count(config, 10, False, True) for _ in range(100)]

        avg_normal = sum(normal) / len(normal)
        avg_anomaly = sum(anomaly) / len(anomaly)

        # Anomalies should be significantly different (spike or drop)
        assert abs(avg_anomaly - avg_normal) > 10, "Anomalies should differ from normal"


if __name__ == "__main__":
    pytest.main([__file__, "-v"])
