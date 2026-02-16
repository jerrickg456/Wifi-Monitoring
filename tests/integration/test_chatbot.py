"""
Integration Tests for Chatbot API

Tests end-to-end chatbot functionality via API Gateway.
Requires the API to be deployed and accessible.
"""

import json
import pytest
import requests

# Update this with your actual API endpoint after deployment
API_ENDPOINT = "https://your-api-gateway.execute-api.us-east-1.amazonaws.com/prod/api/v1/chat"


class TestChatbotIntegration:
    """Integration tests for the Claude-powered chatbot."""

    def test_current_metrics_query(self):
        """Chatbot should respond to current metrics queries."""
        response = requests.post(API_ENDPOINT, json={
            "message": "What's the current device count in the Engineering building?"
        }, timeout=60)

        assert response.status_code == 200
        data = response.json()
        assert 'response' in data
        assert len(data['response']) > 0

    def test_prediction_query(self):
        """Chatbot should handle prediction queries."""
        response = requests.post(API_ENDPOINT, json={
            "message": "When will the Library reach peak usage tomorrow?"
        }, timeout=60)

        assert response.status_code == 200
        data = response.json()
        assert 'response' in data

    def test_anomaly_query(self):
        """Chatbot should report on anomalies."""
        response = requests.post(API_ENDPOINT, json={
            "message": "Were there any critical anomalies detected in the Engineering building yesterday?"
        }, timeout=60)

        assert response.status_code == 200
        data = response.json()
        assert 'response' in data

    def test_historical_comparison_query(self):
        """Chatbot should handle historical comparison queries."""
        response = requests.post(API_ENDPOINT, json={
            "message": "Compare bandwidth usage between weekdays and weekends for all buildings this month"
        }, timeout=60)

        assert response.status_code == 200
        data = response.json()
        assert 'response' in data

    def test_conversation_history(self):
        """Chatbot should maintain conversation context."""
        # First message
        response1 = requests.post(API_ENDPOINT, json={
            "message": "Show me the current metrics for ENG-01",
            "conversation_id": "test-conv-1"
        }, timeout=60)

        assert response1.status_code == 200
        data1 = response1.json()

        # Follow-up message with history
        response2 = requests.post(API_ENDPOINT, json={
            "message": "What about the predictions for the same building?",
            "history": [
                {"role": "user", "content": "Show me the current metrics for ENG-01"},
                {"role": "assistant", "content": data1['response']}
            ],
            "conversation_id": "test-conv-1"
        }, timeout=60)

        assert response2.status_code == 200

    def test_empty_message_returns_error(self):
        """Empty messages should return an error."""
        response = requests.post(API_ENDPOINT, json={
            "message": ""
        }, timeout=30)

        assert response.status_code == 400

    def test_maintenance_recommendation(self):
        """Chatbot should provide actionable maintenance recommendations."""
        response = requests.post(API_ENDPOINT, json={
            "message": "When is the best time to perform maintenance on access point AP-101?"
        }, timeout=60)

        assert response.status_code == 200
        data = response.json()
        assert 'response' in data


class TestMetricsEndpoint:
    """Integration tests for the metrics collection endpoint."""

    METRICS_ENDPOINT = API_ENDPOINT.replace('/chat', '/metrics')

    def test_post_valid_metrics(self):
        """Valid metric data should be accepted."""
        response = requests.post(self.METRICS_ENDPOINT, json={
            "building_id": "TEST-01",
            "access_point_id": "AP-999",
            "device_count": 10,
            "bandwidth_mbps": 50,
            "ap_load_percent": 25
        }, timeout=30)

        assert response.status_code == 200

    def test_post_invalid_metrics(self):
        """Invalid metric data should be rejected."""
        response = requests.post(self.METRICS_ENDPOINT, json={
            "building_id": "TEST-01"
            # Missing required fields
        }, timeout=30)

        assert response.status_code == 400


if __name__ == "__main__":
    pytest.main([__file__, "-v", "--timeout=120"])
