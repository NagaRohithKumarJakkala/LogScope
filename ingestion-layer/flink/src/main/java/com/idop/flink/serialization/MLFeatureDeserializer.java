package com.idop.flink.serialization;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.DeserializationFeature;
import com.idop.flink.models.MLFeaturePayload;
import org.apache.flink.api.common.serialization.DeserializationSchema;
import org.apache.flink.api.common.typeinfo.TypeInformation;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;

import java.io.IOException;

/**
 * Deserializes JSON ML features from the Kafka/Redpanda topic.
 */
public class MLFeatureDeserializer implements DeserializationSchema<MLFeaturePayload> {

    private static final Logger LOG = LoggerFactory.getLogger(MLFeatureDeserializer.class);
    private static final long serialVersionUID = 1L;

    private transient ObjectMapper mapper;

    private ObjectMapper getMapper() {
        if (mapper == null) {
            mapper = new ObjectMapper();
            mapper.configure(DeserializationFeature.FAIL_ON_UNKNOWN_PROPERTIES, false);
        }
        return mapper;
    }

    @Override
    public MLFeaturePayload deserialize(byte[] message) throws IOException {
        try {
            return getMapper().readValue(message, MLFeaturePayload.class);
        } catch (Exception e) {
            LOG.warn("Failed to deserialize ML feature payload: {}", e.getMessage());
            return null;
        }
    }

    @Override
    public boolean isEndOfStream(MLFeaturePayload nextElement) {
        return false;
    }

    @Override
    public TypeInformation<MLFeaturePayload> getProducedType() {
        return TypeInformation.of(MLFeaturePayload.class);
    }
}
