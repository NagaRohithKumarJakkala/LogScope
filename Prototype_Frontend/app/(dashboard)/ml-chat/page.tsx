"use client"

import { FormEvent, useMemo, useState } from "react"
import { TopBar } from "@/components/navigation/top-bar"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Button } from "@/components/ui/button"
import { Textarea } from "@/components/ui/textarea"
import { Bot, Send, User, Sparkles } from "lucide-react"
import { DataSourceBadge } from "@/components/data-source-badge"
import { useTenant } from "@/lib/tenant-context"
import { cn } from "@/lib/utils"

type ChatMessage = {
  id: string
  role: "assistant" | "user"
  content: string
  source?: "live" | "mock"
}

export default function MlChatPage() {
  const { tenantId, tenantLabel } = useTenant()
  const [input, setInput] = useState("")
  const [isSending, setIsSending] = useState(false)
  const [messages, setMessages] = useState<ChatMessage[]>([
    {
      id: "welcome",
      role: "assistant",
      source: "mock",
      content:
        "ML Chat is ready. Ask things like: 'ml health status', 'top risky services', or 'predict { ...json... }'.",
    },
  ])

  const lastSource = useMemo(() => {
    for (let i = messages.length - 1; i >= 0; i -= 1) {
      if (messages[i].source) return messages[i].source
    }
    return null
  }, [messages])

  const sendMessage = async (e: FormEvent) => {
    e.preventDefault()
    const question = input.trim()
    if (!question || isSending) return

    const userMessage: ChatMessage = {
      id: `u-${Date.now()}`,
      role: "user",
      content: question,
    }

    setMessages((prev) => [...prev, userMessage])
    setInput("")
    setIsSending(true)

    try {
      const res = await fetch("/api/ml-chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ message: question, tenantId }),
      })

      const payload = (await res.json()) as {
        source?: "live" | "mock"
        answer?: string
        error?: string
        detail?: string
      }

      const content = payload.answer || payload.error || payload.detail || "No response"
      const assistantMessage: ChatMessage = {
        id: `a-${Date.now()}`,
        role: "assistant",
        source: payload.source || "mock",
        content,
      }
      setMessages((prev) => [...prev, assistantMessage])
    } catch {
      setMessages((prev) => [
        ...prev,
        {
          id: `a-${Date.now()}`,
          role: "assistant",
          source: "mock",
          content: "ML chat service is unreachable right now.",
        },
      ])
    } finally {
      setIsSending(false)
    }
  }

  return (
    <>
      <TopBar />
      <div className="flex-1 overflow-y-auto bg-background p-8">
        <div className="flex items-center justify-between mb-8">
          <div>
            <h2 className="text-2xl font-bold text-foreground tracking-tight">ML Pipeline Chatbot</h2>
            <p className="text-muted-foreground mt-1 text-sm">
              Ask ML pipeline questions for <span className="text-foreground font-medium">{tenantLabel}</span>
            </p>
          </div>
          <DataSourceBadge source={lastSource} />
        </div>

        <Card className="bg-surface-container border-border/10">
          <CardHeader className="pb-3">
            <CardTitle className="text-sm font-semibold flex items-center gap-2">
              <Sparkles className="w-4 h-4 text-primary" />
              Conversational ML Assistant
            </CardTitle>
          </CardHeader>
          <CardContent>
            <div className="space-y-3 max-h-[55vh] overflow-y-auto pr-1 mb-4">
              {messages.map((m) => (
                <div
                  key={m.id}
                  className={cn(
                    "rounded-xl px-4 py-3 text-sm whitespace-pre-wrap border",
                    m.role === "assistant"
                      ? "bg-surface-container-high border-border/20"
                      : "bg-primary/10 border-primary/25"
                  )}
                >
                  <div className="flex items-center gap-2 mb-1 text-xs text-muted-foreground">
                    {m.role === "assistant" ? <Bot className="w-3.5 h-3.5" /> : <User className="w-3.5 h-3.5" />}
                    <span>{m.role === "assistant" ? "ML Assistant" : "You"}</span>
                    {m.source && <span className="uppercase">{m.source}</span>}
                  </div>
                  <p className="leading-relaxed">{m.content}</p>
                </div>
              ))}
            </div>

            <form onSubmit={sendMessage} className="space-y-3">
              <Textarea
                value={input}
                onChange={(e) => setInput(e.target.value)}
                placeholder="Ask about ML health, risky services, or send a predict JSON payload..."
                className="min-h-28 bg-surface-container-low border-border/20"
              />
              <div className="flex items-center justify-between">
                <p className="text-xs text-muted-foreground">
                  Tip: type help for supported prompt examples.
                </p>
                <Button type="submit" disabled={isSending || !input.trim()} className="gap-2">
                  <Send className="w-4 h-4" />
                  {isSending ? "Sending..." : "Send"}
                </Button>
              </div>
            </form>
          </CardContent>
        </Card>
      </div>
    </>
  )
}
