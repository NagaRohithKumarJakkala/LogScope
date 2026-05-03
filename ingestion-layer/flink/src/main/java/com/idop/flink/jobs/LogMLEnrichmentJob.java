package com.idop.flink.jobs;

import com.idop.flink.functions.MLInferenceFunction;
import com.idop.flink.models.MLFeaturePayload;
import com.idop.flink.models.PredictionPayload;
import com.idop.flink.serialization.MLFeatureDeserializer;
import com.idop.flink.serialization.PredictionSerializer;

import org.apache.flink.api.common.eventtime.WatermarkStrategy;
import org.apache.flink.api.java.utils.ParameterTool;
import org.apache.flink.connector.kafka.source.KafkaSource;
import org.apache.flink.connector.kafka.source.enumerator.initializer.OffsetsInitializer;
import org.apache.flink.connector.kafka.sink.KafkaSink;
import org.apache.flink.connector.kafka.sink.KafkaRecordSerializationSchema;
import org.apache.flink.streaming.api.datastream.DataStream;
import org.apache.flink.streaming.api.environment.StreamExecutionEnvironment;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;

public class LogMLEnrichmentJob {

    private static final Logger LOG = LoggerFactory.getLogger(LogMLEnrichmentJob.class);

    public static void run(ParameterTool params) throws Exception {
        final StreamExecutionEnvironment env = StreamExecutionEnvironment.getExecutionEnvironment();

        String brokers = params.get("brokers", "redpanda:15006");
        String mlFeaturesTopic = params.get("ml-features-topic", "telemetry-ml-features");
        String predictionsTopic = params.get("predictions-topic", "ml-predictions");
        String mlServiceUrl = params.get("ml-service-url", "http://ml-service:8000");
        int parallelism = params.getInt("parallelism", 4);

        env.setParallelism(parallelism);

        KafkaSource<MLFeaturePayload> source = KafkaSource.<MLFeaturePayload>builder()
                .setBootstrapServers(brokers)
                .setTopics(mlFeaturesTopic)
                .setGroupId("flink-ml-enrichment-consumer")
                .setStartingOffsets(OffsetsInitializer.latest())
                .setValueOnlyDeserializer(new MLFeatureDeserializer())
                .build();

        DataStream<MLFeaturePayload> featureStream = env
                .fromSource(source, WatermarkStrategy.noWatermarks(), "ml-features-source");

        DataStream<PredictionPayload> predictions = featureStream
                .map(new MLInferenceFunction(mlServiceUrl))
                .name("ml-inference-function");

        KafkaSink<PredictionPayload> predictionsSink = KafkaSink.<PredictionPayload>builder()
                .setBootstrapServers(brokers)
                .setRecordSerializer(
                        KafkaRecordSerializationSchema.builder()
                                .setTopic(predictionsTopic)
                                .setValueSerializationSchema(new PredictionSerializer())
                                .build()
                )
                .build();

        predictions.sinkTo(predictionsSink).name("ml-predictions-sink");

        LOG.info("IDOP ML Enrichment Job configured. Starting...");
        env.execute("IDOP ML Enrichment Pipeline");
    }

    public static void main(String[] args) throws Exception {
        ParameterTool params = ParameterTool.fromArgs(args);
        run(params);
    }
}
