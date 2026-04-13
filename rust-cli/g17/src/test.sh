#!/bin/bash

ENDPOINT="http://localhost:4318/v1/logs"

send_log() {
    local message=$1
    local timestamp=$(date +%s)000000000
    
    curl -s -X POST "$ENDPOINT" \
      -H "Content-Type: application/json" \
      -d '{
        "resourceLogs": [{
          "resource": {"attributes": [{"key": "service.name", "value": {"stringValue": "test-app"}}]},
          "scopeLogs": [{
            "logRecords": [{
              "timeUnixNano": '$timestamp',
              "severityNumber": 9,
              "severityText": "INFO",
              "body": {"stringValue": "'$message'"}
            }]
          }]
        }]
      }' > /dev/null 2>&1
    
    echo "✓ Sent: $message"
}

echo "Sending test logs..."
for i in {1..10}; do
    send_log "Test message #$i"
    sleep 1
done

echo "✓ Done!"
