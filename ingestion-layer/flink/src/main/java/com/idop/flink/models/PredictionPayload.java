package com.idop.flink.models;

import com.fasterxml.jackson.annotation.JsonIgnoreProperties;
import com.fasterxml.jackson.annotation.JsonProperty;
import java.io.Serializable;
import java.util.HashMap;
import java.util.Map;
import java.util.UUID;

/**
 * ML Prediction result emitted by MLInferenceFunction.
 *
 * Carries three prediction heads per 5-minute window:
 *   1. Incident risk  — risk_score [0,1] + risk_level enum
 *   2. Root cause     — predicted_class + class_confidence [0,1]
 *   2b. Root cause service — root_cause_service + confidence
 *   3. Latency        — latency_forecast_ms + slo_breach flag + slo_breach_risk [0,1]
 *
 * Published to the ml-predictions Kafka topic, consumed by ClickHouse MV
 * and surfaced in the Prototype_Frontend /api/predictions endpoint.
 */
@JsonIgnoreProperties(ignoreUnknown = true)
public class PredictionPayload implements Serializable {

    private static final long serialVersionUID = 1L;

    @JsonProperty("prediction_id")
    private String predictionId;

    @JsonProperty("tenant_id")
    private String tenantId;

    @JsonProperty("service_name")
    private String serviceName;

    @JsonProperty("window_start_epoch_ms")
    private long windowStartEpochMs;

    @JsonProperty("window_end_epoch_ms")
    private long windowEndEpochMs;

    @JsonProperty("predicted_at_epoch_ms")
    private long predictedAtEpochMs;

    // ── Incident risk head ──
    @JsonProperty("risk_score")
    private double riskScore;

    @JsonProperty("risk_level")
    private String riskLevel;  // "low" | "medium" | "high" | "critical"

    // ── Root cause head ──
    @JsonProperty("predicted_class")
    private String predictedClass;

    @JsonProperty("class_confidence")
    private double classConfidence;

    @JsonProperty("root_cause_service")
    private String rootCauseService;

    @JsonProperty("root_cause_service_confidence")
    private double rootCauseServiceConfidence;

    // ── Latency forecast head ──
    @JsonProperty("latency_forecast_ms")
    private double latencyForecastMs;

    @JsonProperty("slo_breach")
    private boolean sloBreach;

    @JsonProperty("slo_breach_risk")
    private double sloBreachRisk;

    // ── Explainability ──
    @JsonProperty("top_features")
    private Map<String, Double> topFeatures = new HashMap<>();

    // ── Metadata ──
    @JsonProperty("model_version")
    private String modelVersion;

    @JsonProperty("inference_succeeded")
    private boolean inferenceSucceeded;

    @JsonProperty("error_message")
    private String errorMessage;

    public PredictionPayload() {}

    /**
     * Build a fallback payload when the ML service is unreachable or returns an error.
     * Sets inference_succeeded=false and risk_score=-1 so consumers can filter it out.
     */
    public static PredictionPayload failed(MLFeaturePayload source, String reason) {
        PredictionPayload p = new PredictionPayload();
        p.predictionId = UUID.randomUUID().toString();
        p.tenantId = source.getTenantId();
        p.serviceName = source.getServiceName();
        p.windowStartEpochMs = source.getWindowStartEpochMs();
        p.windowEndEpochMs = source.getWindowEndEpochMs();
        p.predictedAtEpochMs = System.currentTimeMillis();
        p.riskScore = -1.0;
        p.riskLevel = "unknown";
        p.predictedClass = "unknown";
        p.classConfidence = 0.0;
        p.rootCauseService = "unknown";
        p.rootCauseServiceConfidence = 0.0;
        p.latencyForecastMs = -1.0;
        p.sloBreach = false;
        p.sloBreachRisk = 0.0;
        p.modelVersion = "unavailable";
        p.inferenceSucceeded = false;
        p.errorMessage = reason;
        return p;
    }

    // ── Getters & Setters ──────────────────────────────────────────────────

    public String getPredictionId() { return predictionId; }
    public void setPredictionId(String v) { this.predictionId = v; }

    public String getTenantId() { return tenantId; }
    public void setTenantId(String v) { this.tenantId = v; }

    public String getServiceName() { return serviceName; }
    public void setServiceName(String v) { this.serviceName = v; }

    public long getWindowStartEpochMs() { return windowStartEpochMs; }
    public void setWindowStartEpochMs(long v) { this.windowStartEpochMs = v; }

    public long getWindowEndEpochMs() { return windowEndEpochMs; }
    public void setWindowEndEpochMs(long v) { this.windowEndEpochMs = v; }

    public long getPredictedAtEpochMs() { return predictedAtEpochMs; }
    public void setPredictedAtEpochMs(long v) { this.predictedAtEpochMs = v; }

    public double getRiskScore() { return riskScore; }
    public void setRiskScore(double v) { this.riskScore = v; }

    public String getRiskLevel() { return riskLevel; }
    public void setRiskLevel(String v) { this.riskLevel = v; }

    public String getPredictedClass() { return predictedClass; }
    public void setPredictedClass(String v) { this.predictedClass = v; }

    public double getClassConfidence() { return classConfidence; }
    public void setClassConfidence(double v) { this.classConfidence = v; }

    public String getRootCauseService() { return rootCauseService; }
    public void setRootCauseService(String v) { this.rootCauseService = v; }

    public double getRootCauseServiceConfidence() { return rootCauseServiceConfidence; }
    public void setRootCauseServiceConfidence(double v) { this.rootCauseServiceConfidence = v; }

    public double getLatencyForecastMs() { return latencyForecastMs; }
    public void setLatencyForecastMs(double v) { this.latencyForecastMs = v; }

    public boolean isSloBreach() { return sloBreach; }
    public void setSloBreach(boolean v) { this.sloBreach = v; }

    public double getSloBreachRisk() { return sloBreachRisk; }
    public void setSloBreachRisk(double v) { this.sloBreachRisk = v; }

    public Map<String, Double> getTopFeatures() { return topFeatures; }
    public void setTopFeatures(Map<String, Double> v) { this.topFeatures = v; }

    public String getModelVersion() { return modelVersion; }
    public void setModelVersion(String v) { this.modelVersion = v; }

    public boolean isInferenceSucceeded() { return inferenceSucceeded; }
    public void setInferenceSucceeded(boolean v) { this.inferenceSucceeded = v; }

    public String getErrorMessage() { return errorMessage; }
    public void setErrorMessage(String v) { this.errorMessage = v; }
}
