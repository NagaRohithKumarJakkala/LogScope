package com.idop.flink.functions;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.idop.flink.models.MLFeaturePayload;
import com.idop.flink.models.PredictionPayload;
import org.apache.flink.api.common.functions.RichMapFunction;
import org.apache.flink.configuration.Configuration;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;

import java.net.ConnectException;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.net.http.HttpTimeoutException;
import java.time.Duration;

/**
 * Flink RichMapFunction that calls the IDOP ML service for each enriched
 * MLFeaturePayload produced by the 5-minute window.
 *
 * On success  → deserialises PredictionResponse into PredictionPayload
 * On failure  → emits PredictionPayload.failed() with the error reason so
 *               the ml-predictions Kafka topic still receives a record and
 *               downstream consumers can filter on inference_succeeded = false.
 *
 * HTTP client is java.net.http (built-in since Java 11) — no extra Maven
 * dependency required.
 *
 * Timeouts:
 *   connect = 3 s   — service unavailable detection
 *   request = 4 s   — per-inference budget (ClickHouse queries are ~50-200 ms)
 */
public class MLInferenceFunction extends RichMapFunction<MLFeaturePayload, PredictionPayload> {

    private static final Logger LOG = LoggerFactory.getLogger(MLInferenceFunction.class);
    private static final long serialVersionUID = 1L;

    private final String mlServiceUrl;

    private transient HttpClient httpClient;
    private transient ObjectMapper objectMapper;

    public MLInferenceFunction(String mlServiceUrl) {
        // Remove trailing slash so URI construction is predictable
        this.mlServiceUrl = mlServiceUrl.replaceAll("/+$", "");
    }

    @Override
    public void open(Configuration parameters) throws Exception {
        super.open(parameters);
        httpClient = HttpClient.newBuilder()
                .connectTimeout(Duration.ofSeconds(3))
                .build();
        objectMapper = new ObjectMapper();
        LOG.info("MLInferenceFunction initialised: endpoint={}/predict", mlServiceUrl);
    }

    @Override
    public PredictionPayload map(MLFeaturePayload payload) throws Exception {
        String body;
        try {
            body = objectMapper.writeValueAsString(payload);
        } catch (Exception e) {
            LOG.error("Serialisation error for service={}: {}", payload.getServiceName(), e.getMessage());
            return PredictionPayload.failed(payload, "serialisation_error");
        }

        HttpRequest request = HttpRequest.newBuilder()
                .uri(URI.create(mlServiceUrl + "/predict"))
                .header("Content-Type", "application/json")
                .POST(HttpRequest.BodyPublishers.ofString(body))
                .timeout(Duration.ofSeconds(4))
                .build();

        try {
            HttpResponse<String> response = httpClient.send(request, HttpResponse.BodyHandlers.ofString());

            if (response.statusCode() == 200) {
                return objectMapper.readValue(response.body(), PredictionPayload.class);
            }

            // Non-200 from the ML service (503 = models not loaded yet, 500 = inference error)
            LOG.warn("ML service returned HTTP {} for service={}", response.statusCode(), payload.getServiceName());
            return PredictionPayload.failed(payload, "http_" + response.statusCode());

        } catch (HttpTimeoutException e) {
            LOG.warn("ML inference timeout for service={}", payload.getServiceName());
            return PredictionPayload.failed(payload, "inference_timeout");
        } catch (ConnectException e) {
            LOG.warn("ML service unreachable for service={}: {}", payload.getServiceName(), e.getMessage());
            return PredictionPayload.failed(payload, "service_unavailable");
        } catch (Exception e) {
            LOG.error("Unexpected inference error for service={}: {}", payload.getServiceName(), e.getMessage());
            return PredictionPayload.failed(payload, e.getMessage() != null ? e.getMessage() : "unknown_error");
        }
    }
}
