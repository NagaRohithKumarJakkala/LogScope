"use client"

import { useState } from "react"
import { useRouter } from "next/navigation"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Label } from "@/components/ui/label"
import { toast } from "sonner"

export function LoginForm({ nextPath }: { nextPath: string }) {
  const router = useRouter()
  const [username, setUsername] = useState("")
  const [password, setPassword] = useState("")
  const [submitting, setSubmitting] = useState(false)

  const onSubmit = async (event: React.FormEvent) => {
    event.preventDefault()
    setSubmitting(true)
    try {
      console.log("Attempting login with username:", username)
      const res = await fetch("/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ username, password }),
        credentials: "include",
      })

      console.log("Login response status:", res.status)
      
      if (!res.ok) {
        const body = await res.json().catch(() => ({ error: "Login failed" }))
        console.error("Login failed:", body)
        throw new Error(body.error || `Login failed (${res.status})`)
      }

      const data = await res.json().catch(() => ({}))
      console.log("Login successful:", data)
      
      toast.success("Signed in successfully!")
      
      // Add a small delay to ensure cookie is set before navigation
      setTimeout(() => {
        console.log("Navigating to:", nextPath)
        router.replace(nextPath)
        router.refresh()
      }, 500)
    } catch (err) {
      const message = err instanceof Error ? err.message : "Login failed"
      console.error("Login error:", err)
      toast.error(message)
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <div className="min-h-screen bg-background flex items-center justify-center p-6">
      <Card className="w-full max-w-md bg-surface-container border-border/10">
        <CardHeader>
          <CardTitle>Sign In</CardTitle>
          <CardDescription>
            Authentication for protected settings pages (local or custom backend mode).
          </CardDescription>
        </CardHeader>
        <CardContent>
          <form className="space-y-4" onSubmit={onSubmit}>
            <div className="space-y-2">
              <Label htmlFor="username">Username</Label>
              <Input
                id="username"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                className="bg-surface-container-high border-border/20"
                required
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="password">Password</Label>
              <Input
                id="password"
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className="bg-surface-container-high border-border/20"
                required
              />
            </div>
            <Button type="submit" className="w-full" disabled={submitting}>
              {submitting ? "Signing in..." : "Sign In"}
            </Button>
            <p className="text-xs text-muted-foreground">
              Local mode: AUTH_USERNAME and AUTH_PASSWORD. Custom mode: set AUTH_PROVIDER=custom and AUTH_BACKEND_URL.
            </p>
          </form>
        </CardContent>
      </Card>
    </div>
  )
}
