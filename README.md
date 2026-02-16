# 📡 Campus Wi-Fi Usage Monitoring & Anomaly Detection System

A cloud-based network analytics system for campus Wi-Fi infrastructure, featuring real-time metrics collection, ML-powered anomaly detection, peak hour prediction, and a Claude AI-powered chatbot for network insights.

---

## 🏗️ Architecture

```
Campus Wi-Fi Network (APs + Devices)
        │
        ▼
API Gateway → Lambda (Metrics Collector)
        │
        ▼
S3 Data Lake (Partitioned Parquet)
  ├── raw-data/
  ├── processed-data/
  ├── ml-models/
  ├── anomalies/
  └── predictions/
        │
   ┌────┴────┐
   ▼         ▼
Spark ETL   Athena SQL
   │
   ▼
ML Models (Lambda-deployed)
  ├── Anomaly Detection (Isolation Forest)
  └── Peak Prediction (Prophet)
        │
        ▼
Claude AI Chatbot (Tool Use)
        │
        ▼
React Web UI + CloudWatch Monitoring
```

## ✅ CPPE Coverage

| Area | Implementation |
|------|---------------|
| **Cloud** | AWS Lambda, API Gateway, S3, CloudFormation |
| **Data** | Apache Spark ETL, Amazon Athena, Parquet columnar format |
| **GenAI** | Claude-powered chatbot with tool use for network insights |
| **Security** | IAM policies, KMS encryption, CloudTrail, CloudWatch |

---

## 📦 Project Structure

```
campus-wifi-analytics/
├── infrastructure/          # CloudFormation templates
│   ├── s3_setup.yaml
│   ├── api_gateway.yaml
│   ├── kms_setup.yaml
│   └── cloudtrail_setup.yaml
├── lambda/                  # AWS Lambda functions
│   ├── metrics_collector.py
│   ├── anomaly_detector.py
│   ├── predictor.py
│   ├── chatbot.py
│   └── requirements.txt
├── spark/                   # Spark ETL jobs
│   ├── daily_aggregation.py
│   └── feature_engineering.py
├── ml/                      # ML model training
│   ├── train_anomaly_model.py
│   └── train_predictor_model.py
├── athena/                  # SQL definitions
│   └── create_tables.sql
├── iam/                     # IAM policies
│   ├── network_admin_policy.json
│   └── lambda_execution_policy.json
├── monitoring/              # CloudWatch
│   └── cloudwatch_alarms.yaml
├── frontend/                # React Web UI
│   ├── src/
│   │   ├── components/
│   │   │   ├── Dashboard.jsx
│   │   │   └── ChatInterface.jsx
│   │   ├── App.jsx
│   │   └── index.css
│   └── package.json
├── scripts/                 # Utilities
│   └── data_generator.py
├── tests/                   # Test suites
│   ├── unit/
│   ├── integration/
│   └── load/
└── README.md
```

---

## 🚀 Quick Start

### 1. Prerequisites

```bash
pip install -r requirements.txt
```

### 2. Generate Sample Data

```bash
python scripts/data_generator.py --days 30 --output ./sample_data/
```

### 3. Run Frontend

```bash
cd frontend
npm install
npm run dev
```

The dashboard opens at `http://localhost:5173` with:
- **📊 Dashboard** — Real-time metrics, charts, anomaly feed
- **🤖 AI Assistant** — Claude-powered chatbot (demo mode)

### 4. Deploy to AWS

```bash
# Deploy infrastructure
aws cloudformation deploy --template-file infrastructure/s3_setup.yaml --stack-name wifi-s3
aws cloudformation deploy --template-file infrastructure/kms_setup.yaml --stack-name wifi-kms

# Store API key
aws secretsmanager create-secret --name anthropic-api-key --secret-string "YOUR_KEY"

# Train ML models
python ml/train_anomaly_model.py
python ml/train_predictor_model.py
```

---

## 🤖 Sample Chatbot Queries

```
1. What's the current device count in the Engineering building?
2. Predict peak usage hours for the Library tomorrow
3. Were there any critical anomalies detected yesterday?
4. Compare bandwidth usage between weekdays and weekends
5. When is the best time to perform maintenance on AP-101?
6. Which building has the most consistent usage patterns?
```

---

## 📊 Key Components

### Data Collection (Lambda)
- Ingests Wi-Fi metrics via API Gateway
- Stores in time-partitioned S3 paths with AES-256 encryption
- Publishes custom CloudWatch metrics

### Data Processing (Spark + Athena)
- Daily aggregation: hourly metrics, building totals, AP health scores
- Feature engineering: rolling averages, deviation scores, utilization rates
- Pre-built Athena views for ad-hoc SQL queries

### ML Models
- **Anomaly Detection**: Isolation Forest — detects traffic spikes, drops, overloads
- **Peak Prediction**: Prophet time-series — 24-hour forecasts per building

### GenAI Chatbot (Claude API)
- 4 data tools: metrics, predictions, anomalies, historical queries
- Full tool-use loop with up to 5 rounds of tool calls
- Markdown-formatted responses with tables and recommendations

### Security
- IAM least-privilege policies for admin, Lambda, and data scientist roles
- KMS encryption with automatic key rotation
- CloudTrail audit logging for all S3 and Lambda events
- CloudWatch alarms with SNS email/SMS notifications

---

## 🧪 Testing

```bash
# Unit tests
python -m pytest tests/unit/ -v

# Integration tests (requires deployed API)
python -m pytest tests/integration/ -v --timeout=120

# Load tests
pip install locust
locust -f tests/load/locustfile.py --host=YOUR_API_ENDPOINT
```

---

## 📈 Success Metrics

| Metric | Target |
|--------|--------|
| Data Collection Latency | < 1 second |
| Anomaly Detection Accuracy | > 90% |
| Prediction Error (MAPE) | < 15% |
| Chatbot Response Time | < 3 seconds |
| System Uptime | > 99.5% |

---

## 📄 License

This project is for educational purposes as part of the CPPE curriculum.
