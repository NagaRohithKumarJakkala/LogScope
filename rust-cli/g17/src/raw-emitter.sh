while true; do
  curl -X POST http://localhost:4318/v1/logs \
    -H "Content-Type: application/json" \
    -d '{
      "resourceLogs": [{
        "scopeLogs": [{
          "logRecords": [{
            "body": {"stringValue": "hello from g17"},
            "severityText": "INFO"
          }]
        }]
      }]
    }'
  echo "sent"
  sleep 2
done
