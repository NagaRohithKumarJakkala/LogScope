#!/bin/sh
set -eu

model_dir="${MODEL_DIR:-/models}"
clickhouse_url="${CLICKHOUSE_URL:-http://clickhouse:15011}"
clickhouse_user="${CLICKHOUSE_USER:-default}"
clickhouse_password="${CLICKHOUSE_PASSWORD:-changeme}"

required_files="
risk_model.pkl
cause_model.pkl
service_cause_model.pkl
latency_model.pkl
cause_encoder.pkl
service_cause_encoder.pkl
feature_importances.pkl
metadata.json
"

missing=0
for file_name in $required_files; do
    if [ ! -f "$model_dir/$file_name" ]; then
        missing=1
        break
    fi
done

if [ "$missing" -eq 1 ]; then
    echo "[ml-service] Missing model artifacts in $model_dir; bootstrapping training..."
    python train.py --model-dir "$model_dir" --clickhouse-url "$clickhouse_url" --user "$clickhouse_user" --password "$clickhouse_password"
    echo "[ml-service] Training completed."
else
    echo "[ml-service] Model artifacts already present in $model_dir; skipping bootstrap."
fi

exec "$@"