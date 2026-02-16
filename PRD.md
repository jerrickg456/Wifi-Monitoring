# Product Requirements Document (PRD)

## Campus Wi-Fi Usage Monitoring & Anomaly Detection System

**Version:** 1.0  
**Date:** February 14, 2026  
**Status:** Active Development

---

## 1. Executive Summary

A cloud-native network analytics platform for campus Wi-Fi infrastructure that provides real-time metrics collection, ML-powered anomaly detection, peak hour prediction, and an AI-powered chatbot for network insights. The system enables network administrators to proactively identify issues, optimize capacity, and maintain network health across campus buildings.

---

## 2. Problem Statement

Campus IT teams face challenges in:
- **Reactive troubleshooting** — Issues are discovered only after user complaints
- **Capacity planning** — No visibility into peak usage patterns
- **Security monitoring** — Difficulty detecting unusual network behavior
- **Manual analysis** — Time-consuming review of network logs and metrics

---

## 3. Goals & Objectives

| Goal | Success Metric |
|------|----------------|
| Real-time visibility | < 30 second latency from AP to dashboard |
| Anomaly detection | 95% detection rate, < 5% false positives |
| Predictive insights | Peak hour predictions with 90% accuracy |
| Self-service analytics | 80% of queries answered by chatbot |
| Cost efficiency | Serverless architecture, pay-per-use |

---

## 4. Target Users

### Primary Users
- **Network Administrators** — Monitor network health, respond to alerts
- **IT Operations** — Capacity planning, resource allocation
- **Security Teams** — Investigate anomalies and suspicious patterns

### Secondary Users
- **Campus Leadership** — High-level usage reports
- **Help Desk** — Troubleshooting user connectivity issues

---

## 5. System Architecture

```
┌─────────────────────────────────────────────────────────────────────────┐
│                        CAMPUS WI-FI NETWORK                              │
│              (Access Points → Controllers → SNMP/API)                    │
└─────────────────────────────────────────────────────────────────────────┘
                                    │
                                    ▼
┌─────────────────────────────────────────────────────────────────────────┐
│                         INGESTION LAYER                                  │
│  ┌────────────────┐    ┌──────────────────┐    ┌───────────────────┐   │
│  │  API Gateway   │───▶│  Metrics Lambda  │───▶│  S3 Data Lake     │   │
│  │  (REST API)    │    │  (Collector)     │    │  (Partitioned)    │   │
│  └────────────────┘    └──────────────────┘    └───────────────────┘   │
└─────────────────────────────────────────────────────────────────────────┘
                                    │
                                    ▼
┌─────────────────────────────────────────────────────────────────────────┐
│                         PROCESSING LAYER                                 │
│  ┌────────────────┐    ┌──────────────────┐    ┌───────────────────┐   │
│  │  Spark ETL     │    │  Feature         │    │  Amazon Athena    │   │
│  │  (Daily Agg)   │───▶│  Engineering     │    │  (SQL Analytics)  │   │
│  └────────────────┘    └──────────────────┘    └───────────────────┘   │
└─────────────────────────────────────────────────────────────────────────┘
                                    │
                                    ▼
┌─────────────────────────────────────────────────────────────────────────┐
│                         ML/ANALYTICS LAYER                               │
│  ┌────────────────┐    ┌──────────────────┐    ┌───────────────────┐   │
│  │  Anomaly       │    │  Peak Hour       │    │  AI Chatbot       │   │
│  │  Detector      │    │  Predictor       │    │  (Claude/Groq)    │   │
│  │  (Isolation    │    │  (Prophet)       │    │  (Tool Use)       │   │
│  │   Forest)      │    │                  │    │                   │   │
│  └────────────────┘    └──────────────────┘    └───────────────────┘   │
└─────────────────────────────────────────────────────────────────────────┘
                                    │
                                    ▼
┌─────────────────────────────────────────────────────────────────────────┐
│                         PRESENTATION LAYER                               │
│  ┌────────────────┐    ┌──────────────────┐    ┌───────────────────┐   │
│  │  React Web UI  │    │  CloudWatch      │    │  SNS Alerts       │   │
│  │  (Dashboard)   │    │  (Monitoring)    │    │  (Email/SMS)      │   │
│  └────────────────┘    └──────────────────┘    └───────────────────┘   │
└─────────────────────────────────────────────────────────────────────────┘
```

---

## 6. Feature Requirements

### 6.1 Metrics Collection (P0 - Must Have)

| Requirement | Description |
|-------------|-------------|
| **FR-001** | Collect metrics from access points via REST API |
| **FR-002** | Store raw metrics in S3 with time-partitioned structure |
| **FR-003** | Support batch and real-time ingestion |
| **FR-004** | Validate required fields (building_id, ap_id, device_count, bandwidth, load) |
| **FR-005** | Auto-generate unique record IDs and timestamps |

**Metrics Captured:**
- Device count per access point
- Bandwidth usage (Mbps)
- AP load percentage
- Session duration average

### 6.2 Anomaly Detection (P0 - Must Have)

| Requirement | Description |
|-------------|-------------|
| **FR-010** | Detect anomalies using Isolation Forest ML model |
| **FR-011** | Classify severity: NORMAL, SUSPICIOUS, CRITICAL |
| **FR-012** | Process metrics via SQS queue or direct invocation |
| **FR-013** | Store detected anomalies in S3 for audit |
| **FR-014** | Send SNS alerts for CRITICAL anomalies |
| **FR-015** | Publish custom CloudWatch metrics |

**Anomaly Features (8 dimensions):**
1. Device count (current)
2. Bandwidth (Mbps)
3. AP load (%)
4. 7-day device count average
5. Device count deviation from average
6. Bandwidth utilization ratio
7. Hour of day (0-23)
8. Weekend flag (0/1)

**Severity Thresholds:**
| Anomaly Score | Severity |
|---------------|----------|
| < -0.5 | CRITICAL |
| < -0.3 | SUSPICIOUS |
| ≥ -0.3 | NORMAL |

### 6.3 Peak Hour Prediction (P0 - Must Have)

| Requirement | Description |
|-------------|-------------|
| **FR-020** | Predict device counts using Prophet time-series model |
| **FR-021** | Generate predictions up to 48 hours ahead |
| **FR-022** | Identify peak hours (top 20% of predicted values) |
| **FR-023** | Provide confidence intervals for predictions |
| **FR-024** | Support per-building model deployment |

### 6.4 AI Chatbot (P1 - Should Have)

| Requirement | Description |
|-------------|-------------|
| **FR-030** | Natural language queries for network insights |
| **FR-031** | Tool use for real-time metric queries |
| **FR-032** | Tool use for anomaly retrieval |
| **FR-033** | Tool use for prediction queries |
| **FR-034** | Tool use for historical analysis via Athena |
| **FR-035** | Conversational context maintenance |

**Chatbot Tools:**
| Tool | Purpose |
|------|---------|
| `query_current_metrics` | Get real-time WiFi metrics by building/AP |
| `query_predictions` | Get predicted peak hours and device counts |
| `query_anomalies` | Retrieve anomalies within time range |
| `query_historical_usage` | Run Athena SQL for trend analysis |

### 6.5 Data Processing (P1 - Should Have)

| Requirement | Description |
|-------------|-------------|
| **FR-040** | Daily Spark ETL job for aggregations |
| **FR-041** | Hourly aggregations per building and AP |
| **FR-042** | Peak hour identification (top 3 per building) |
| **FR-043** | AP health score calculation |
| **FR-044** | Feature engineering for ML models |

**Aggregations Produced:**
- Hourly: avg/peak/min device count, bandwidth, load
- Daily: building totals, peak hours
- AP Health: HEALTHY / MODERATE / STRESSED / CRITICAL

### 6.6 Web Dashboard (P1 - Should Have)

| Requirement | Description |
|-------------|-------------|
| **FR-050** | Real-time metrics display with auto-refresh (10s) |
| **FR-051** | Time-series charts for device count, bandwidth, signal |
| **FR-052** | Anomaly alerts panel with severity indicators |
| **FR-053** | Building/AP drill-down capability |
| **FR-054** | Network scan functionality |
| **FR-055** | Dark theme UI with responsive design |

### 6.7 Monitoring & Alerting (P1 - Should Have)

| Requirement | Description |
|-------------|-------------|
| **FR-060** | CloudWatch dashboards for Lambda metrics |
| **FR-061** | Custom metrics namespace (WiFiAnalytics/Custom) |
| **FR-062** | Alarms for critical anomaly thresholds |
| **FR-063** | SNS topic for alert distribution |

---

## 7. Non-Functional Requirements

### 7.1 Performance

| Requirement | Target |
|-------------|--------|
| **NFR-001** | Metric ingestion latency < 500ms |
| **NFR-002** | Anomaly detection latency < 2s |
| **NFR-003** | Dashboard refresh interval: 10s |
| **NFR-004** | Chatbot response time < 5s |
| **NFR-005** | Support 1000+ concurrent AP metrics |

### 7.2 Scalability

| Requirement | Target |
|-------------|--------|
| **NFR-010** | Serverless auto-scaling (Lambda) |
| **NFR-011** | S3 unlimited storage capacity |
| **NFR-012** | SQS queue for metric buffering |
| **NFR-013** | Model caching in Lambda /tmp |

### 7.3 Security

| Requirement | Target |
|-------------|--------|
| **NFR-020** | S3 server-side encryption (AES-256) |
| **NFR-021** | KMS key management |
| **NFR-022** | IAM least-privilege policies |
| **NFR-023** | CloudTrail audit logging |
| **NFR-024** | API Gateway authentication |
| **NFR-025** | CORS configuration for web access |

### 7.4 Reliability

| Requirement | Target |
|-------------|--------|
| **NFR-030** | 99.9% uptime for metric ingestion |
| **NFR-031** | Graceful degradation if ML model unavailable |
| **NFR-032** | Error logging and retry mechanisms |
| **NFR-033** | Data partitioning for query efficiency |

---

## 8. Data Model

### 8.1 Raw Metrics Record

```json
{
  "record_id": "uuid",
  "timestamp": "2026-02-14T10:30:00Z",
  "building_id": "ENG-01",
  "access_point_id": "AP-101",
  "device_count": 45,
  "bandwidth_mbps": 234.5,
  "ap_load_percent": 67.3,
  "session_duration_avg": 12.5
}
```

### 8.2 Anomaly Record

```json
{
  "timestamp": "2026-02-14T10:30:00Z",
  "building_id": "ENG-01",
  "access_point_id": "AP-101",
  "is_anomaly": true,
  "anomaly_score": -0.6234,
  "severity": "CRITICAL",
  "device_count": 450,
  "bandwidth_mbps": 180,
  "ap_load_percent": 92
}
```

### 8.3 Prediction Record

```json
{
  "building_id": "ENG-01",
  "timestamp": "2026-02-14T14:00:00Z",
  "predicted_devices": 185,
  "lower_bound": 160,
  "upper_bound": 210,
  "is_peak_hour": true
}
```

### 8.4 S3 Data Lake Structure

```
s3://campus-wifi-analytics/
├── raw-data/
│   └── year=YYYY/month=MM/day=DD/hour=HH/{record_id}.json
├── processed-data/
│   └── year=YYYY/month=MM/day=DD/
│       ├── hourly_aggregations.parquet
│       ├── daily_building_totals.parquet
│       └── ap_health_scores.parquet
├── ml-models/
│   ├── anomaly_detector/latest/
│   │   ├── model.joblib
│   │   └── scaler.joblib
│   └── predictor/latest/
│       └── {building_id}_model.joblib
├── anomalies/
│   └── year=YYYY/month=MM/day=DD/{ap_id}_{timestamp}.json
└── predictions/
    └── year=YYYY/month=MM/day=DD/{building_id}.json
```

---

## 9. Technology Stack

| Layer | Technology |
|-------|------------|
| **Compute** | AWS Lambda (Python 3.11) |
| **API** | AWS API Gateway (REST) |
| **Storage** | Amazon S3 (Parquet + JSON) |
| **Query** | Amazon Athena |
| **ETL** | Apache Spark (EMR/Glue) |
| **ML - Anomaly** | scikit-learn Isolation Forest |
| **ML - Prediction** | Prophet (Meta) |
| **GenAI** | Claude (Anthropic) / Groq LLaMA |
| **Frontend** | React + Vite + Chart.js |
| **Backend** | Node.js + Express |
| **Monitoring** | CloudWatch + SNS |
| **Security** | IAM + KMS + CloudTrail |

---

## 10. API Endpoints

### 10.1 Metrics API

| Method | Endpoint | Description |
|--------|----------|-------------|
| POST | `/api/v1/metrics` | Ingest new metrics |
| GET | `/api/v1/metrics` | Get current metrics |
| GET | `/api/v1/history?minutes=N` | Get historical data |

### 10.2 Anomaly API

| Method | Endpoint | Description |
|--------|----------|-------------|
| GET | `/api/v1/anomalies?limit=N` | Get recent anomalies |
| GET | `/api/v1/anomalies?start=&end=` | Get anomalies in range |

### 10.3 Prediction API

| Method | Endpoint | Description |
|--------|----------|-------------|
| GET | `/api/v1/predictions/{building_id}` | Get predictions |
| GET | `/api/v1/predictions?hours_ahead=N` | All building predictions |

### 10.4 Chatbot API

| Method | Endpoint | Description |
|--------|----------|-------------|
| POST | `/api/v1/chat` | Send message to chatbot |

---

## 11. Testing Strategy

| Test Type | Coverage |
|-----------|----------|
| **Unit Tests** | Lambda functions, feature engineering |
| **Integration Tests** | Chatbot tool execution, S3 interactions |
| **Load Tests** | Locust-based performance testing |
| **E2E Tests** | Dashboard → API → Lambda → S3 flow |

---

## 12. Deployment

### Infrastructure as Code
- CloudFormation templates for AWS resources
- S3, KMS, API Gateway, CloudTrail configuration

### CI/CD Pipeline
1. Code push → GitHub Actions
2. Unit tests → pytest
3. Infrastructure deploy → CloudFormation
4. Lambda deploy → SAM/Serverless
5. Frontend deploy → S3 + CloudFront

---

## 13. Success Metrics

| KPI | Target | Measurement |
|-----|--------|-------------|
| Detection accuracy | > 95% | Confusion matrix |
| False positive rate | < 5% | Alert review |
| Prediction MAPE | < 15% | Mean Absolute % Error |
| Chatbot satisfaction | > 4/5 | User feedback |
| Uptime | 99.9% | CloudWatch |
| Cost per month | < $500 | AWS Cost Explorer |

---

## 14. Future Enhancements (Roadmap)

### Phase 2 (Q2 2026)
- [ ] Mobile app for alerts
- [ ] Multi-campus support
- [ ] Automated remediation actions

### Phase 3 (Q3 2026)
- [ ] Device fingerprinting
- [ ] Bandwidth QoS recommendations
- [ ] Integration with ITSM (ServiceNow)

### Phase 4 (Q4 2026)
- [ ] Predictive maintenance for APs
- [ ] User behavior analytics
- [ ] Carbon footprint tracking

---

## 15. Appendix

### A. Glossary

| Term | Definition |
|------|------------|
| AP | Access Point - Wi-Fi radio transmitter |
| Isolation Forest | Unsupervised ML algorithm for anomaly detection |
| Prophet | Time-series forecasting library by Meta |
| Tool Use | LLM capability to invoke external functions |
| Parquet | Columnar storage format for analytics |

### B. References

- [AWS Lambda Documentation](https://docs.aws.amazon.com/lambda/)
- [Isolation Forest Paper](https://cs.nju.edu.cn/zhouzh/zhouzh.files/publication/icdm08b.pdf)
- [Prophet Documentation](https://facebook.github.io/prophet/)
- [Claude Tool Use](https://docs.anthropic.com/claude/docs/tool-use)

---

*Document maintained by: Campus IT Team*  
*Last updated: February 14, 2026*
