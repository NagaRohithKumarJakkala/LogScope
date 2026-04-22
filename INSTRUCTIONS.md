# 🚨 AI Coding Agent Instructions — IDOP Observability Platform (ML + SRS Completion)

---

# 1. PRIMARY OBJECTIVE

Implement a **production-grade ML pipeline for log anomaly detection** and complete remaining SRS requirements:

From backlog: 

* REQ-3.1 → Log template extraction
* REQ-3.2 → Log embeddings
* REQ-3.3 → Feature fusion
* REQ-3.4 → Anomaly scoring

---

# 2. NON-NEGOTIABLE CONSTRAINTS

---

## DO NOT BREAK:

```text
Vector → Redpanda → ClickHouse → Grafana
```

---

## HARD RULES

* NO blocking ingestion
* NO synchronous ML dependency
* ALWAYS fail-open
* ALL ML must be async / streaming
* Preserve schema compatibility


---

# 4. ML PIPELINE DESIGN (STRICT)

---

# 4.1 STEP 1 — JSON NORMALIZATION

Convert structured logs into text:

```text
level=ERROR service=auth msg=connection timeout
```

Remove noise fields:

* timestamp
* trace_id (for embedding only)
* request_id
* hashes

---

# 4.2 STEP 2 — TEMPLATE EXTRACTION (REQ-3.1)

### MUST USE: Drain Algorithm

Implement streaming Drain parser.

Example:

```text
User 123 logged in
User 999 logged in
→ User <*> logged in
```

---

### Output:

```json
{
  "template": "User <*> logged in",
  "template_id": "hash(template)"
}
```

Store in:

```json
ml_features.template_id
```

---

# 4.3 STEP 3 — EMBEDDING (REQ-3.2)

---

## PRIMARY MODEL (MANDATORY)

**all-MiniLM-L6-v2**

Properties:

* 384-dim embedding
* ~2ms CPU inference
* ~90MB model

---

## BACKUP MODEL (LOW COMPUTE MODE)

If resource constrained:

* HashingVectorizer

---

## IMPLEMENTATION

Use:

* sentence-transformers OR
* ONNX runtime (preferred for speed)

---

# 4.4 STEP 4 — ANOMALY DETECTION (REQ-3.4)

---

## PRIMARY MODEL

**Isolation Forest**

Reason:

* unsupervised
* fast (<1 ms)
* works with embeddings

---

## OUTPUT

```json
{
  "anomaly_score": 0.82,
  "is_anomalous": true
}
```

---

## OPTIONAL (SECOND SIGNAL — IMPORTANT)

Add frequency anomaly:

```math
z = (x - μ) / σ
```

Detect spikes in:

* error logs
* template frequency

---

# 4.5 STEP 5 — FEATURE FUSION (REQ-3.3)

Combine:

```json
ml_features = {
  "template_id": "...",
  "embedding": [...],
  "latency_ms": ...,
  "http_status": ...,
  "severity_num": ...,
  "is_error": true
}
```

---

# 5. FLINK JOB (CORE IMPLEMENTATION)

---

## INPUT

```text
telemetry-cold
```

---

## OUTPUT

```text
telemetry-ml-features
```

---

## PIPELINE

For each event:

1. Normalize JSON → string
2. Apply Drain → template
3. Embed template → vector
4. Run Isolation Forest → score
5. Attach features
6. Emit enriched event

---

# 6. FAIL-OPEN DESIGN (MANDATORY)

---

If ANY of these fail:

* model load
* embedding
* inference
* timeout > 50ms

Then:

```json
{
  "is_anomalous": false,
  "anomaly_score": 0.0
}
```

Pipeline MUST NOT crash.

---

# 7. CLICKHOUSE INTEGRATION

---

## 7.1 Create New Kafka Table

```sql
-- removed ml-enrichment
```

Add fields:

```sql
ml_features String,
anomaly_score Float64,
is_anomalous UInt8,
error_class String
```

---

## 7.2 Materialized View

Insert into:

```text
telemetry.logs
```

Ensure:

* old ingestion still works
* ML pipeline is additive

---

# 8. PERFORMANCE TARGETS

---

| Stage            | Target   |
| ---------------- | -------- |
| Drain            | < 0.2 ms |
| Embedding        | < 3 ms   |
| Isolation Forest | < 1 ms   |

Total:

```text
< 5 ms per log
```

---

# 9. TESTING (STRICT)

---

## 9.1 Unit Tests

* Drain parser correctness
* Embedding dimension = 384
* Isolation Forest output valid

---

## 9.2 Integration Test

Simulate full pipeline:

```text
Generator → Vector → Kafka → Flink → ClickHouse
```

Verify:

* logs inserted
* ml_features populated
* anomaly_score exists

---

## 9.3 Failure Tests

Simulate:

* model crash
* Kafka delay
* ClickHouse restart

System MUST survive.

---

# 10. SAFE ROLLOUT STRATEGY (IMPORTANT)

---

### Phase A

* Deploy ML pipeline
* DO NOT connect to ClickHouse yet
* Validate Kafka output

---

### Phase B

* Connect ClickHouse ingestion
* Validate schema

---

### Phase C

* Enable dashboards

---

# 11. FINAL OUTPUT REQUIREMENTS

---

System must:

✔ ingest logs
✔ extract templates
✔ compute embeddings
✔ detect anomalies
✔ store enriched logs
✔ remain stable

---

# 12. ABSOLUTE PRIORITY

If forced to choose:

```text
System stability > ML accuracy
```

---

# 🚀 END OF INSTRUCTIONS
