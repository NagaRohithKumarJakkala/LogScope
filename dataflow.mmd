flowchart TD

    %% External & Edge Layer
    subgraph EDGE ["Edge Layer (App Nodes)"]
        direction TB
        APP[Microservices / Apps]
        VECTOR_EDGE["Vector Edge Agent\n(T1: Regex Parse, T2: PII Masking)"]
        
        APP -- "Raw Logs & OTLP Traces" --> VECTOR_EDGE
    end

    %% Entry Point
    subgraph LB_TIER ["Ingestion Entry Point"]
        LB[L4 / L7 Load Balancer\nEnvoy / AWS NLB]
        VECTOR_EDGE -- "Structured JSON / OTLP over mTLS" --> LB
    end

    %% The Vector Aggregator Tier (The ML Feature Engine)
    subgraph AGG_TIER ["Stateless Ingestion Tier ('Vector Aggregators')"]
        direction TB
        VECTOR_AGG["Vector Aggregator Cluster\n(Horizontally Scaled)"]
        
        %% Strict Metadata Validation
        VALIDATE["VRL: Context Validation\n(Enforce TraceID, Topology, Timestamps)"]
        
        %% The Core ML Engine
        TRANSLATE["VRL: ML Feature Translation\n(Extract GC pauses, Exceptions, Connection times)"]
        SAMPLE["VRL: Tail-Based Sampling\n(Buffer & Flag Anomalous Request Paths)"]
        ROUTER{"Intelligent Router"}
        
        VECTOR_AGG --> VALIDATE
        VALIDATE --> TRANSLATE
        TRANSLATE --> SAMPLE
        SAMPLE --> ROUTER
        
        %% Routing Logic
        ROUTER -- "1. Translated Feature Vectors\n2. Anomalous Traces\n3. Security Flags" --> HOT_ROUTE[Route to Hot]
        ROUTER -- "All Raw Structured Logs\n& Normal Traces" --> COLD_ROUTE[Route to Cold]
        ROUTER -. "Missing Metadata / Invalid" .-> DLQ_ROUTE[Route to DLQ]
    end

    LB ==> VECTOR_AGG

    %% Redpanda Buffer Layer
    subgraph REDPANDA ["Redpanda Cluster (The Buffer)"]
        direction TB
        RP_HOT[("Topic: telemetry-hot\n(NVMe, Fast ML/Alerts)")]
        RP_COLD[("Topic: telemetry-cold\n(Infinite S3 Tiered Storage)")]
        RP_DLQ[("Topic: telemetry-dlq")]
    end

    HOT_ROUTE ==> RP_HOT
    COLD_ROUTE ==> RP_COLD
    DLQ_ROUTE ==> RP_DLQ

    %% Downstream Processing (Cold / Storage)
    subgraph DOWNSTREAM_COLD ["Fast / Cold Path (Analytics & Context)"]
        direction TB
        CH_KAFKA["ClickHouse Kafka Engine"]
        CH_MV["Materialized View"]
        CH_STORAGE[(ClickHouse MergeTree\nStorage)]
        
        CH_KAFKA --> CH_MV --> CH_STORAGE
    end

    %% Downstream Processing (Hot / ML Processing)
    subgraph DOWNSTREAM_HOT ["Smart / Hot Path (Stateful & ML)"]
        direction TB
        FLINK["Apache Flink Cluster\n(Stateful Windows & RCP Prep)"]
        ML_QUEUE[("Topic: telemetry-ml-features")]
        ALERT_QUEUE[("Topic: alerts-critical")]
        
        %% The Look-Up Pattern for ML Context
        FLINK -. "Query Context for Anomalies\n(Fetch from Cold)" .-> CH_STORAGE
        
        FLINK --> |"Aggregated Feature Vectors"| ML_QUEUE
        FLINK --> |"Threshold/Security Alerts"| ALERT_QUEUE
    end

    RP_COLD ==> |"Native Pull"| CH_KAFKA
    RP_HOT ==> |"Native Pull"| FLINK

    %% Consumers
    ML_PIPELINE[Python ML Pipeline]
    MILVUS[(Milvus Vector DB)]
    ALERT_MGR[PagerDuty / AlertManager]

    ML_QUEUE --> ML_PIPELINE
    ML_PIPELINE --> |"Processed Vectorized Logs"| MILVUS
    ALERT_QUEUE --> ALERT_MGR
