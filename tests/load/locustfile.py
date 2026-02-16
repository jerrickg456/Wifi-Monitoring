"""
Load Testing with Locust

Simulates concurrent users hitting the metrics and chatbot endpoints.

Usage:
  pip install locust
  locust -f tests/load/locustfile.py --host=https://your-api-gateway.execute-api.us-east-1.amazonaws.com/prod
"""

import json
import random
from locust import HttpUser, task, between

BUILDINGS = ["ENG-01", "LIB-01", "STUDENT-01", "DORM-01"]
ACCESS_POINTS = {
    "ENG-01": ["AP-101", "AP-102", "AP-103", "AP-104", "AP-105"],
    "LIB-01": ["AP-201", "AP-202", "AP-203", "AP-204"],
    "STUDENT-01": ["AP-301", "AP-302", "AP-303"],
    "DORM-01": ["AP-401", "AP-402", "AP-403", "AP-404", "AP-405", "AP-406"],
}

CHATBOT_QUERIES = [
    "What is the current usage in the Engineering building?",
    "Show me predicted peak hours for the Library tomorrow",
    "Were there any anomalies detected today?",
    "Compare bandwidth usage across all buildings",
    "Which access point has the highest load right now?",
    "When is the best time for maintenance on AP-101?",
    "Show current metrics for DORM-01",
    "What's the trend for Student Center this week?",
]


class WiFiAnalyticsUser(HttpUser):
    """Simulates a user interacting with the Wi-Fi analytics API."""

    wait_time = between(1, 3)

    @task(5)
    def post_metrics(self):
        """Simulate metric data ingestion (most frequent operation)."""
        building = random.choice(BUILDINGS)
        ap = random.choice(ACCESS_POINTS[building])

        self.client.post("/api/v1/metrics", json={
            "building_id": building,
            "access_point_id": ap,
            "device_count": random.randint(5, 150),
            "bandwidth_mbps": round(random.uniform(10, 500), 2),
            "ap_load_percent": round(random.uniform(10, 95), 1),
            "session_duration_avg": round(random.uniform(5, 120), 1)
        })

    @task(2)
    def query_chatbot(self):
        """Simulate chatbot queries."""
        self.client.post("/api/v1/chat", json={
            "message": random.choice(CHATBOT_QUERIES)
        }, timeout=60)

    @task(1)
    def get_metrics(self):
        """Simulate dashboard metric fetches."""
        self.client.get("/api/v1/metrics")
