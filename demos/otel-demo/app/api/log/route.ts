import { NextRequest, NextResponse } from "next/server";

function toSeverityNumber(level: string): number {
  switch (level.toLowerCase()) {
    case "trace":
      return 1;
    case "debug":
      return 5;
    case "warn":
      return 13;
    case "error":
      return 17;
    case "fatal":
      return 21;
    default:
      return 9;
  }
}

export async function POST(request: NextRequest) {
  try {
    const body = await request.json();
    const { level, message } = body;

    if (!level || !message) {
      return NextResponse.json({ error: "Missing level or message" }, { status: 400 });
    }

    const id = Math.random().toString(36).substring(7);
    const timestamp = new Date().toLocaleTimeString();

    // Log to console (will be captured by Docker and OTEL)
    const logLine = `[${timestamp}] ${level.toUpperCase()}: ${message}`;
    if (level === "error") {
      console.error(logLine);
    } else if (level === "warn") {
      console.warn(logLine);
    } else {
      console.log(logLine);
    }

    const otlpLogsEndpoint = process.env.OTLP_LOGS_ENDPOINT;
    if (otlpLogsEndpoint) {
      try {
        const now = Date.now();
        const otlpPayload = {
          resourceLogs: [
            {
              resource: {
                attributes: [
                  { key: "service.name", value: { stringValue: "otel-demo-app" } },
                  { key: "service.version", value: { stringValue: "0.1.0" } },
                ],
              },
              scopeLogs: [
                {
                  scope: {
                    name: "otel-demo-app.api.log",
                    version: "1.0.0",
                  },
                  logRecords: [
                    {
                      timeUnixNano: `${now}000000`,
                      observedTimeUnixNano: `${now}000000`,
                      severityNumber: toSeverityNumber(level),
                      severityText: level.toUpperCase(),
                      body: { stringValue: logLine },
                      attributes: [
                        { key: "log.level", value: { stringValue: level } },
                        { key: "log.timestamp", value: { stringValue: timestamp } },
                      ],
                    },
                  ],
                },
              ],
            },
          ],
        };

        await fetch(otlpLogsEndpoint, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
          },
          body: JSON.stringify(otlpPayload),
        });
      } catch (otlpError) {
        console.error("OTLP log export error:", otlpError);
      }
    }

    return NextResponse.json({
      id,
      level,
      message,
      timestamp,
    });
  } catch (error) {
    console.error("Log API error:", error);
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}
