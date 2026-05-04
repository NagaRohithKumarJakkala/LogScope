import { useMemo, useState } from "react";

function generateLogId() {
  if (typeof globalThis.crypto?.randomUUID === "function") {
    return globalThis.crypto.randomUUID();
  }

  return `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

function App() {
  const [logs, setLogs] = useState([]);
  const [status, setStatus] = useState("Waiting for log events...");

  const buttons = useMemo(
    () => [
      { label: "User Connected", level: "info", message: "User connected from 10.0.1.22" },
      { label: "Authentication Failed", level: "error", message: "Authentication failed for user admin" },
      { label: "High Latency", level: "warn", message: "Request latency above 300ms threshold" },
      { label: "Token Expiring Soon", level: "warn", message: "Session token will expire in 2 minutes" },
      { label: "Service Restarted", level: "info", message: "API service restarted successfully" }
    ],
    []
  );

  const pushLog = async (level, message) => {
    setStatus("Sending log to server...");

    try {
      const response = await fetch("/api/logs", {
        method: "POST",
        headers: {
          "Content-Type": "application/json"
        },
        body: JSON.stringify({ level, message })
      });

      if (!response.ok) {
        throw new Error("Server rejected log event");
      }

      const data = await response.json();
      const entry = {
        id: generateLogId(),
        level,
        message,
        timestamp: data.timestamp || new Date().toISOString()
      };

      setLogs((prev) => [entry, ...prev]);
      setStatus("Log sent to server terminal successfully.");
    } catch (error) {
      setStatus(`Failed to send log: ${error.message}`);
    }
  };

  const pushMongoEvent = async () => {
    setStatus("Sending request to MongoDB...");

    try {
      const message = "Button click persisted in MongoDB";
      const response = await fetch("/api/mongo-click", {
        method: "POST",
        headers: {
          "Content-Type": "application/json"
        },
        body: JSON.stringify({
          level: "info",
          message,
          source: "mongodb-button-demo-app-ui"
        })
      });

      const data = await response.json();

      if (!response.ok) {
        throw new Error(data.error || "MongoDB request failed");
      }

      const entry = {
        id: generateLogId(),
        level: "info",
        message: `${message} (id=${data.insertedId})`,
        timestamp: data.timestamp || new Date().toISOString()
      };

      setLogs((prev) => [entry, ...prev]);
      setStatus("MongoDB write successful.");
    } catch (error) {
      setStatus(`MongoDB write failed: ${error.message}`);
    }
  };

  return (
    <main className="page">
      <section className="panel">
        <h1>MongoDB Button Demo</h1>
        <p>Click the MongoDB button to send a request and store a document in MongoDB.</p>
        <p className="status">{status}</p>

        <div className="button-grid">
          <button className="mongodb" onClick={pushMongoEvent}>
            Write To MongoDB
          </button>
          {buttons.map((item) => (
            <button key={item.label} onClick={() => pushLog(item.level, item.message)}>
              {item.label}
            </button>
          ))}
          <button className="clear" onClick={() => setLogs([])}>
            Clear Logs
          </button>
        </div>
      </section>

      <section className="panel log-panel">
        <div className="log-header">
          <h2>Generated Logs</h2>
          <span>{logs.length} events</span>
        </div>

        {logs.length === 0 ? (
          <p className="empty">No logs yet. Press a button to generate one.</p>
        ) : (
          <ul className="logs">
            {logs.map((log) => (
              <li key={log.id} className={`log-item ${log.level}`}>
                <span className="badge">{log.level.toUpperCase()}</span>
                <span className="msg">{log.message}</span>
                <span className="ts">{log.timestamp}</span>
              </li>
            ))}
          </ul>
        )}
      </section>
    </main>
  );
}

export default App;
