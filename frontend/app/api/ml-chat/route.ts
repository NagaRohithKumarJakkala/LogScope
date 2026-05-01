import { NextResponse } from "next/server"
import { ML_SERVICE_URL } from "@/lib/api/config"
import { queryClickHouse, tenantCondition, checkErrorDatabaseHealth } from "@/lib/api/backend"
import { apiUpstreamError } from "../_utils"

export const dynamic = "force-dynamic"

type ChatRequest = {
  message?: string
  tenantId?: string
}

function extractJsonPayload(message: string): Record<string, unknown> | null {
  const start = message.indexOf("{")
  const end = message.lastIndexOf("}")
  if (start === -1 || end === -1 || end <= start) {
    return null
  }
  try {
    return JSON.parse(message.slice(start, end + 1)) as Record<string, unknown>
  } catch {
    return null
  }
}

function helpResponse() {
  return [
    "I can help with the ML pipeline using live endpoints.",
    "Try one of these:",
    "1. 'ml health status'",
    "2. 'top risky services'",
    "3. 'predict {\"service_name\":\"auth-api\",\"window_start\":\"2026-04-30T10:00:00Z\",\"window_end\":\"2026-04-30T10:05:00Z\",\"rate_error_rate\":0.42,\"lat_p95_ms\":820,\"vol_event_count\":1200}'",
  ].join("\n")
}

async function handleHealthQuestion(): Promise<string> {
  const health = await checkErrorDatabaseHealth()
  const mlStatus = health.mlService.healthy ? "healthy" : "down"
  const milvusStatus = health.milvus.healthy ? "healthy" : "down"
  const vectorStore = health.vectorStore

  return [
    "ML pipeline health:",
    `- ML service: ${mlStatus} (${health.mlService.latencyMs} ms)`,
    `- Milvus: ${milvusStatus} (${health.milvus.latencyMs} ms)`,
    `- Vector store enabled: ${vectorStore.enabled}`,
    `- Vector store connected: ${vectorStore.connected}`,
    `- Collection: ${vectorStore.collection}`,
    vectorStore.lastError ? `- Last vector store error: ${vectorStore.lastError}` : "- Last vector store error: none",
  ].join("\n")
}

async function handleTopRiskQuestion(tenantId: string): Promise<string> {
  const tc = tenantCondition(tenantId)
  const sql = `
    SELECT
      service_name,
      argMax(risk_score, predicted_at) AS risk_score,
      argMax(risk_level, predicted_at) AS risk_level,
      max(predicted_at) AS predicted_at
    FROM telemetry.ml_predictions
    WHERE predicted_at > now() - INTERVAL 60 MINUTE
      AND ${tc}
      AND inference_succeeded = 1
    GROUP BY service_name
    ORDER BY risk_score DESC
    LIMIT 5
    FORMAT JSON
  `

  const result = await queryClickHouse<Record<string, unknown>>(sql)
  if (!result.data.length) {
    return "No ML predictions found in the last 60 minutes for this tenant."
  }

  const lines = result.data.map((row, idx) => {
    const service = String(row.service_name ?? "unknown")
    const risk = Number(row.risk_score ?? 0).toFixed(3)
    const level = String(row.risk_level ?? "unknown")
    const at = String(row.predicted_at ?? "")
    return `${idx + 1}. ${service} | risk=${risk} | level=${level} | predicted_at=${at}`
  })

  return ["Top risky services (last 60 min):", ...lines].join("\n")
}

async function handlePredictQuestion(payload: Record<string, unknown>): Promise<string> {
  const response = await fetch(`${ML_SERVICE_URL}/predict`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
    signal: AbortSignal.timeout(7000),
  })

  if (!response.ok) {
    const text = await response.text()
    return `ML /predict failed with status ${response.status}: ${text.slice(0, 200)}`
  }

  const pred = (await response.json()) as Record<string, unknown>
  return [
    "Prediction result:",
    `- risk_score: ${Number(pred.risk_score ?? 0).toFixed(3)}`,
    `- risk_level: ${String(pred.risk_level ?? "unknown")}`,
    `- predicted_class: ${String(pred.predicted_class ?? "unknown")}`,
    `- class_confidence: ${Number(pred.class_confidence ?? 0).toFixed(3)}`,
    `- root_cause_service: ${String(pred.root_cause_service ?? "unknown")}`,
    `- root_cause_service_confidence: ${Number(pred.root_cause_service_confidence ?? 0).toFixed(3)}`,
    `- latency_forecast_ms: ${Number(pred.latency_forecast_ms ?? 0).toFixed(2)}`,
    `- slo_breach: ${Boolean(pred.slo_breach)}`,
    `- inference_succeeded: ${Boolean(pred.inference_succeeded)}`,
    `- model_version: ${String(pred.model_version ?? "")}`,
  ].join("\n")
}

export async function POST(request: Request) {
  let body: ChatRequest
  try {
    body = (await request.json()) as ChatRequest
  } catch (error) {
    return apiUpstreamError("ml-chat", error)
  }

  const message = (body.message || "").trim()
  const tenantId = (body.tenantId || "default").trim()

  if (!message) {
    return NextResponse.json(
      {
        source: "mock",
        answer: "Please enter a question.",
      },
      { status: 400 }
    )
  }

  const lower = message.toLowerCase()

  try {
    if (lower.includes("help") || lower.includes("example")) {
      return NextResponse.json({ source: "mock", answer: helpResponse() })
    }

    if (lower.includes("health") || lower.includes("status")) {
      const answer = await handleHealthQuestion()
      return NextResponse.json({ source: "live", answer })
    }

    if (lower.includes("top") || lower.includes("risk") || lower.includes("risky")) {
      const answer = await handleTopRiskQuestion(tenantId)
      return NextResponse.json({ source: "live", answer })
    }

    if (lower.includes("predict") || lower.includes("inference")) {
      const payload = extractJsonPayload(message)
      if (!payload) {
        return NextResponse.json({
          source: "mock",
          answer:
            "To call /predict, include a JSON payload in your message. Type 'help' for an example payload.",
        })
      }
      const answer = await handlePredictQuestion(payload)
      return NextResponse.json({ source: "live", answer })
    }

    return NextResponse.json({
      source: "mock",
      answer:
        "I can answer ML pipeline health, top risky services, and run /predict with JSON input. Type 'help' for examples.",
    })
  } catch (error) {
    return apiUpstreamError("ml-chat", error)
  }
}
