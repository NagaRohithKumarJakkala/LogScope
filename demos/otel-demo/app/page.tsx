"use client";

import { useState } from "react";

interface LogEntry {
  id: string;
  level: string;
  message: string;
  timestamp: string;
}

export default function Home() {
  const [logs, setLogs] = useState<LogEntry[]>([]);
  const [loading, setLoading] = useState(false);

  const emitLog = async (level: "info" | "warn" | "error") => {
    setLoading(true);
    try {
      const timestamp = new Date().toLocaleTimeString();
      const message = `Test ${level.toUpperCase()} log at ${timestamp}`;

      const response = await fetch("/api/log", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ level, message }),
      });

      if (response.ok) {
        const data = await response.json();
        setLogs((prev) => [data, ...prev.slice(0, 49)]);
      }
    } catch (error) {
      console.error("Error:", error);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div style={{ fontFamily: "system-ui, -apple-system, sans-serif", maxWidth: "1200px", margin: "0 auto", padding: "20px" }}>
      <div style={{ marginBottom: "40px" }}>
        <h1>OpenTelemetry Log Emitter</h1>
        <p style={{ color: "#666", fontSize: "16px" }}>
          Simple OTEL demo app that emits logs to OpenTelemetry Collector
        </p>
      </div>

      <div style={{ display: "grid", gridTemplateColumns: "200px 1fr", gap: "20px", marginBottom: "40px" }}>
        {/* Controls */}
        <div style={{ display: "flex", flexDirection: "column", gap: "10px" }}>
          <button
            onClick={() => emitLog("info")}
            disabled={loading}
            style={{
              padding: "10px 20px",
              backgroundColor: "#0066cc",
              color: "white",
              border: "none",
              borderRadius: "4px",
              cursor: loading ? "not-allowed" : "pointer",
              fontSize: "14px",
              fontWeight: "500",
              opacity: loading ? 0.6 : 1,
            }}
          >
            INFO Log
          </button>
          <button
            onClick={() => emitLog("warn")}
            disabled={loading}
            style={{
              padding: "10px 20px",
              backgroundColor: "#ff9900",
              color: "white",
              border: "none",
              borderRadius: "4px",
              cursor: loading ? "not-allowed" : "pointer",
              fontSize: "14px",
              fontWeight: "500",
              opacity: loading ? 0.6 : 1,
            }}
          >
            WARN Log
          </button>
          <button
            onClick={() => emitLog("error")}
            disabled={loading}
            style={{
              padding: "10px 20px",
              backgroundColor: "#cc0000",
              color: "white",
              border: "none",
              borderRadius: "4px",
              cursor: loading ? "not-allowed" : "pointer",
              fontSize: "14px",
              fontWeight: "500",
              opacity: loading ? 0.6 : 1,
            }}
          >
            ERROR Log
          </button>
          <button
            onClick={() => setLogs([])}
            disabled={loading}
            style={{
              padding: "10px 20px",
              backgroundColor: "#f0f0f0",
              color: "#333",
              border: "1px solid #ccc",
              borderRadius: "4px",
              cursor: loading ? "not-allowed" : "pointer",
              fontSize: "14px",
              fontWeight: "500",
              marginTop: "10px",
            }}
          >
            Clear Logs
          </button>
        </div>

        {/* Log Display */}
        <div
          style={{
            border: "1px solid #ddd",
            borderRadius: "4px",
            backgroundColor: "#f9f9f9",
            padding: "15px",
            height: "400px",
            overflowY: "auto",
          }}
        >
          <h3 style={{ marginTop: 0, fontSize: "14px", color: "#333" }}>Recent Logs ({logs.length})</h3>
          {logs.length === 0 ? (
            <p style={{ color: "#999", fontSize: "13px" }}>No logs yet. Click a button to emit logs.</p>
          ) : (
            <div>
              {logs.map((log) => (
                <div
                  key={log.id}
                  style={{
                    padding: "8px",
                    marginBottom: "5px",
                    backgroundColor: "white",
                    border: "1px solid #eee",
                    borderRadius: "2px",
                    fontSize: "12px",
                    fontFamily: "monospace",
                  }}
                >
                  <div style={{ display: "flex", gap: "10px", alignItems: "flex-start" }}>
                    <span
                      style={{
                        padding: "2px 6px",
                        backgroundColor:
                          log.level === "error" ? "#ffdddd" : log.level === "warn" ? "#ffffdd" : "#ddddff",
                        color:
                          log.level === "error" ? "#cc0000" : log.level === "warn" ? "#ff6600" : "#0066cc",
                        borderRadius: "2px",
                        fontWeight: "bold",
                        minWidth: "50px",
                      }}
                    >
                      {log.level.toUpperCase()}
                    </span>
                    <div style={{ flex: 1 }}>
                      <div>{log.message}</div>
                      <div style={{ color: "#999", marginTop: "2px" }}>{log.timestamp}</div>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Info */}
      <div style={{ backgroundColor: "#f0f9ff", padding: "15px", borderRadius: "4px", fontSize: "13px", color: "#333" }}>
        <h4 style={{ marginTop: 0 }}>How it works:</h4>
        <ul style={{ marginBottom: 0, paddingLeft: "20px" }}>
          <li>Click buttons to emit logs to the app API</li>
          <li>Logs are captured and displayed in real-time</li>
          <li>Logs are sent to OpenTelemetry Collector via Docker</li>
          <li>OTEL Collector exports them to Jaeger for tracing visualization</li>
        </ul>
        <p style={{ marginTop: "10px", marginBottom: 0 }}>
          <strong>Collector endpoint:</strong> <code style={{ backgroundColor: "#fff", padding: "2px 4px" }}>http://otel-collector:4318</code>
        </p>
      </div>
    </div>
  );
}
