#!/usr/bin/env python3
"""Send sample OTEL logs to local Vector using OTLP gRPC (localhost:4317)."""

import logging
import os
import sys
import time

try:
    from opentelemetry.exporter.otlp.proto.grpc._log_exporter import OTLPLogExporter
    from opentelemetry.sdk._logs import LoggerProvider, LoggingHandler
    from opentelemetry.sdk._logs.export import BatchLogRecordProcessor
    from opentelemetry.sdk.resources import Resource
except ImportError as exc:
    print("Missing OpenTelemetry dependencies.")
    print("Install with: /home/rohith/project/SWE_Sprint1_G17/.venv/bin/pip install -r demo/requirements.txt")
    print(f"Import error: {exc}")
    sys.exit(1)


def build_logger(endpoint: str) -> logging.Logger:
    resource = Resource.create(
        {
            "service.name": "g17-otel-sender",
            "service.version": "1.0.0",
            "deployment.environment": "local-dev",
        }
    )

    provider = LoggerProvider(resource=resource)
    exporter = OTLPLogExporter(endpoint=endpoint, insecure=True)
    provider.add_log_record_processor(BatchLogRecordProcessor(exporter))

    handler = LoggingHandler(level=logging.INFO, logger_provider=provider)

    logger = logging.getLogger("g17.otel.sender")
    logger.setLevel(logging.INFO)
    logger.handlers = []
    logger.addHandler(handler)

    return logger


def main() -> int:
    endpoint = os.getenv("OTEL_GRPC_ENDPOINT", "http://localhost:4317")
    logger = build_logger(endpoint)

    print(f"Sending OTEL test logs to {endpoint} via OTLP gRPC\n")

    events = [
        ("Application started successfully", logging.INFO, {"service": "app-server"}),
        (
            "User registration: email user@example.com, phone 9876543210",
            logging.INFO,
            {"service": "auth-service", "user_email": "user@example.com", "phone": "9876543210"},
        ),
        (
            "Database connection timeout after 30s",
            logging.ERROR,
            {"service": "db-service", "latency_ms": 30000},
        ),
        (
            "Payment processed: Card 4532111111111111 approved",
            logging.INFO,
            {"service": "payment-service", "card": "4532111111111111"},
        ),
        (
            "UPI transfer to user@upi failed: insufficient balance",
            logging.WARNING,
            {"service": "finance-service", "upi": "user@upi"},
        ),
    ]

    for message, level, attrs in events:
        logger.log(level, message, extra=attrs)
        print(f"Sent: {message[:60]}...")

    # Give batch processor a moment to flush to Vector before process exit.
    time.sleep(1.5)

    print("\nFinished sending OTEL test logs.")
    print("\nView results:")
    print("  - Dashboard: http://localhost:15015")
    print("  - Vector logs: docker compose logs -f vector | grep pii_masked")

    return 0


if __name__ == "__main__":
    raise SystemExit(main())
