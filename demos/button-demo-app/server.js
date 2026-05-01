import express from "express";

const app = express();
const PORT = process.env.PORT || 3001;

app.use(express.json());

app.get("/api/health", (_req, res) => {
  res.json({ ok: true });
});

app.post("/api/logs", (req, res) => {
  const { level, message } = req.body ?? {};

  if (!level || !message) {
    return res.status(400).json({ ok: false, error: "level and message are required" });
  }

  const timestamp = new Date().toISOString();
  const normalizedLevel = String(level).toLowerCase();
  const logLine = `[${timestamp}] ${normalizedLevel.toUpperCase()}: ${message}`;

  if (normalizedLevel === "error") {
    console.error(logLine);
  } else if (normalizedLevel === "warn") {
    console.warn(logLine);
  } else {
    console.info(logLine);
  }

  return res.json({ ok: true, timestamp });
});

app.listen(PORT, () => {
  console.log(`Log server listening on http://localhost:${PORT}`);
});
