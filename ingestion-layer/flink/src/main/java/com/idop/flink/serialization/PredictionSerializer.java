package com.idop.flink.serialization;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.idop.flink.models.PredictionPayload;
import org.apache.flink.api.common.serialization.SerializationSchema;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;

/**
 * Serializes PredictionPayload to JSON bytes for the ml-predictions Kafka topic.
 * Uses lazy ObjectMapper initialization (transient) to satisfy Flink serialization rules.
 */
public class PredictionSerializer implements SerializationSchema<PredictionPayload> {

    private static final Logger LOG = LoggerFactory.getLogger(PredictionSerializer.class);
    private static final long serialVersionUID = 1L;

    private transient ObjectMapper mapper;

    private ObjectMapper getMapper() {
        if (mapper == null) {
            mapper = new ObjectMapper();
        }
        return mapper;
    }

    @Override
    public byte[] serialize(PredictionPayload element) {
        try {
            return getMapper().writeValueAsBytes(element);
        } catch (Exception e) {
            LOG.error("Failed to serialize PredictionPayload for service={}: {}",
                    element.getServiceName(), e.getMessage());
            return new byte[0];
        }
    }
}
