package com.idop.flink.functions;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.idop.flink.models.MLFeaturePayload;
import com.idop.flink.models.PredictionPayload;
import org.apache.flink.configuration.Configuration;
import org.apache.flink.streaming.api.functions.async.ResultFuture;
import org.apache.flink.streaming.api.functions.async.RichAsyncFunction;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;

import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.time.Duration;
import java.util.Collections;
import java.util.concurrent.CompletableFuture;

/**
 * Async inference operator for Flink hot path.
 *
 * Uses Java HttpClient sendAsync so inference calls do not block Flink task threads.
 * Failures are converted to PredictionPayload.failed(...) to preserve output continuity.
 */
public class AsyncMLInferenceFunction extends RichAsyncFunction<MLFeaturePayload, PredictionPayload> {

    private static final Logger LOG = LoggerFactory.getLogger(AsyncMLInferenceFunction.class);
    private static final long serialVersionUID = 1L;

    private final String mlServiceUrl;
    private final int requestTimeoutMs;

    private transient HttpClient httpClient;
    private transient ObjectMapper objectMapper;

    public AsyncMLInferenceFunction(String mlServiceUrl, int requestTimeoutMs) {
        this.mlServiceUrl = mlServiceUrl.replaceAll("/+$", "");
        this.requestTimeoutMs = requestTimeoutMs;
    }

    @Override
    public void open(Configuration parameters) throws Exception {
        super.open(parameters);
        httpClient = HttpClient.newBuilder()
                .connectTimeout(Duration.ofMillis(Math.max(500, requestTimeoutMs)))
                .build();
        objectMapper = new ObjectMapper();
        LOG.info("Async ML inference initialized: endpoint={}/predict timeout={}ms", mlServiceUrl, requestTimeoutMs);
    }

    @Override
    public void asyncInvoke(MLFeaturePayload payload, ResultFuture<PredictionPayload> resultFuture) {
        final String body;
        try {
            body = objectMapper.writeValueAsString(payload);
        } catch (Exception e) {
            resultFuture.complete(Collections.singleton(PredictionPayload.failed(payload, "serialisation_error")));
            return;
        }

        HttpRequest request = HttpRequest.newBuilder()
                .uri(URI.create(mlServiceUrl + "/predict"))
                .header("Content-Type", "application/json")
                .timeout(Duration.ofMillis(requestTimeoutMs))
                .POST(HttpRequest.BodyPublishers.ofString(body))
                .build();

        CompletableFuture<HttpResponse<String>> future =
                httpClient.sendAsync(request, HttpResponse.BodyHandlers.ofString());

        future.whenComplete((response, throwable) -> {
            if (throwable != null) {
                LOG.warn("Async inference failed for service={}: {}", payload.getServiceName(), throwable.getMessage());
                resultFuture.complete(Collections.singleton(PredictionPayload.failed(payload, "service_unavailable")));
                return;
            }

            if (response == null || response.statusCode() != 200) {
                String reason = response == null ? "null_response" : "http_" + response.statusCode();
                resultFuture.complete(Collections.singleton(PredictionPayload.failed(payload, reason)));
                return;
            }

            try {
                PredictionPayload parsed = objectMapper.readValue(response.body(), PredictionPayload.class);
                if (!parsed.isInferenceSucceeded()) {
                    parsed.setTenantId(payload.getTenantId());
                    parsed.setServiceName(payload.getServiceName());
                    parsed.setWindowStartEpochMs(payload.getWindowStartEpochMs());
                    parsed.setWindowEndEpochMs(payload.getWindowEndEpochMs());
                    parsed.setPredictedAtEpochMs(System.currentTimeMillis());
                }
                resultFuture.complete(Collections.singleton(parsed));
            } catch (Exception e) {
                LOG.warn("Failed to parse inference response for service={}: {}", payload.getServiceName(), e.getMessage());
                resultFuture.complete(Collections.singleton(PredictionPayload.failed(payload, "invalid_response")));
            }
        });
    }

    @Override
    public void timeout(MLFeaturePayload payload, ResultFuture<PredictionPayload> resultFuture) {
        resultFuture.complete(Collections.singleton(PredictionPayload.failed(payload, "inference_timeout")));
    }
}
