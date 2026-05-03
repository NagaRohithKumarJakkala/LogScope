"""
IDOP Drift Monitor
==================
Periodically computes feature and prediction drift using Evidently AI.

Reference window: older baseline period (default last 24h excluding most recent 1h)
Current window:   recent live period (default last 30m)

Writes compact drift reports to ClickHouse table telemetry.ml_drift_reports.
"""

import json
import logging
import os
import time
from datetime import datetime, timezone
from typing import Any, Dict

import clickhouse_connect
import pandas as pd
from evidently.metrics import DatasetDriftMetric
from evidently.report import Report

logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(name)s: %(message)s")
log = logging.getLogger("idop.drift-monitor")

CLICKHOUSE_HOST = os.getenv("CLICKHOUSE_HOST", "clickhouse")
CLICKHOUSE_PORT = int(os.getenv("CLICKHOUSE_PORT", "15011"))
CLICKHOUSE_USER = os.getenv("CLICKHOUSE_USER", "default")
CLICKHOUSE_PASSWORD = os.getenv("CLICKHOUSE_PASSWORD", "changeme")
CLICKHOUSE_DATABASE = os.getenv("CLICKHOUSE_DATABASE", "telemetry")

DRIFT_INTERVAL_SEC = int(os.getenv("DRIFT_CHECK_INTERVAL_SEC", "300"))
BASELINE_HOURS = int(os.getenv("DRIFT_BASELINE_HOURS", "24"))
CURRENT_MINUTES = int(os.getenv("DRIFT_CURRENT_MINUTES", "30"))
MIN_ROWS = int(os.getenv("DRIFT_MIN_ROWS", "200"))

NUMERIC_COLUMNS = ["risk_score", "class_confidence", "latency_forecast_ms", "slo_breach_risk"]
CATEGORICAL_COLUMNS = ["risk_level", "predicted_class"]


def _client():
    return clickhouse_connect.get_client(
        host=CLICKHOUSE_HOST,
        port=CLICKHOUSE_PORT,
        username=CLICKHOUSE_USER,
        password=CLICKHOUSE_PASSWORD,
        database=CLICKHOUSE_DATABASE,
    )


def _load_frame(client, start_expr: str, end_expr: str) -> pd.DataFrame:
    sql = f"""
    SELECT
      risk_score,
      class_confidence,
      latency_forecast_ms,
      slo_breach_risk,
      risk_level,
      predicted_class
    FROM telemetry.ml_predictions
    WHERE inference_succeeded = 1
      AND predicted_at >= {start_expr}
      AND predicted_at < {end_expr}
    """
    rows = client.query(sql).result_rows
    if not rows:
        return pd.DataFrame(columns=NUMERIC_COLUMNS + CATEGORICAL_COLUMNS)
    return pd.DataFrame(rows, columns=NUMERIC_COLUMNS + CATEGORICAL_COLUMNS)


def _extract_summary(report_dict: Dict[str, Any]) -> Dict[str, Any]:
    drifted_cols = 0
    total_cols = 0
    dataset_drift = 0

    for metric in report_dict.get("metrics", []):
        result = metric.get("result", {})
        if "dataset_drift" in result:
            dataset_drift = 1 if result.get("dataset_drift") else 0
            drifted_cols = int(result.get("number_of_drifted_columns", 0))
            total_cols = int(result.get("number_of_columns", 0))
            break

    drift_score = float(drifted_cols / total_cols) if total_cols > 0 else 0.0
    return {
        "drift_detected": dataset_drift,
        "drifted_columns": drifted_cols,
        "total_columns": total_cols,
        "drift_score": drift_score,
    }


def _insert_report(client, summary: Dict[str, Any], report_dict: Dict[str, Any]) -> None:
    now = datetime.now(timezone.utc)
    client.insert(
        table="telemetry.ml_drift_reports",
        data=[[
            now,
            now,
            now,
            float(summary["drift_score"]),
            int(summary["drift_detected"]),
            int(summary["drifted_columns"]),
            int(summary["total_columns"]),
            json.dumps(report_dict),
        ]],
        column_names=[
            "observed_at",
            "window_start",
            "window_end",
            "drift_score",
            "drift_detected",
            "drifted_columns",
            "total_columns",
            "report_json",
        ],
    )


def run_once() -> None:
    client = _client()

    # Baseline: older history, excluding latest hour to avoid overlap with current window.
    baseline_start = f"now() - INTERVAL {BASELINE_HOURS + 1} HOUR"
    baseline_end = "now() - INTERVAL 1 HOUR"

    # Current: very recent serving traffic.
    current_start = f"now() - INTERVAL {CURRENT_MINUTES} MINUTE"
    current_end = "now()"

    baseline_df = _load_frame(client, baseline_start, baseline_end)
    current_df = _load_frame(client, current_start, current_end)

    if len(baseline_df) < MIN_ROWS or len(current_df) < MIN_ROWS:
        log.info(
            "Skipping drift run (insufficient rows): baseline=%d current=%d min=%d",
            len(baseline_df),
            len(current_df),
            MIN_ROWS,
        )
        return

    report = Report(metrics=[DatasetDriftMetric()])
    report.run(reference_data=baseline_df, current_data=current_df)
    report_dict = report.as_dict()

    summary = _extract_summary(report_dict)
    _insert_report(client, summary, report_dict)

    level = logging.WARNING if summary["drift_detected"] else logging.INFO
    log.log(
        level,
        "Drift run complete: detected=%s drift_score=%.3f drifted=%d/%d",
        bool(summary["drift_detected"]),
        summary["drift_score"],
        summary["drifted_columns"],
        summary["total_columns"],
    )


def main() -> None:
    log.info("Starting IDOP drift monitor (interval=%ss)", DRIFT_INTERVAL_SEC)
    while True:
        try:
            run_once()
        except Exception as exc:
            log.exception("Drift monitor run failed: %s", exc)
        time.sleep(max(60, DRIFT_INTERVAL_SEC))


if __name__ == "__main__":
    main()
