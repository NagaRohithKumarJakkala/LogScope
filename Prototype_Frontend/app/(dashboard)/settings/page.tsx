"use client"

import { useState, useCallback, useMemo, useEffect } from "react"
import { useTheme } from "next-themes"
import {
  Settings,
  User,
  Bell,
  Shield,
  Palette,
  Database,
  Key,
  Globe,
  Mail,
  Smartphone,
  Moon,
  Sun,
  Monitor,
  Save,
  Check,
  Copy,
} from "lucide-react"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Switch } from "@/components/ui/switch"
import { Separator } from "@/components/ui/separator"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import { cn } from "@/lib/utils"
import { toast } from "sonner"

const settingsSections = [
  { id: "profile", label: "Profile", icon: User },
  { id: "notifications", label: "Notifications", icon: Bell },
  { id: "appearance", label: "Appearance", icon: Palette },
  { id: "security", label: "Security", icon: Shield },
  { id: "integrations", label: "Integrations", icon: Database },
  { id: "api", label: "API Keys", icon: Key },
]

const INITIAL_PROFILE = {
  firstName: "Observability",
  lastName: "Operator",
  email: "auth-not-configured@local",
  timezone: "utc",
}

const INITIAL_NOTIFICATIONS = {
  email: true,
  push: true,
  criticalOnly: false,
  weeklyDigest: true,
}

const INITIAL_APPEARANCE = {
  theme: "dark" as "light" | "dark" | "system",
  compactMode: false,
  lineNumbers: true,
  relativeTimestamps: true,
}

interface ApiKeyRecord {
  id: string
  name: string
  created: string
  lastUsed: string
  key: string
}

export default function SettingsPage() {
  const { theme: activeTheme, setTheme } = useTheme()
  const [activeSection, setActiveSection] = useState("profile")
  const [saved, setSaved] = useState(false)

  // Controlled profile state — load from localStorage on mount
  const [profile, setProfile] = useState(INITIAL_PROFILE)
  const [notifications, setNotifications] = useState(INITIAL_NOTIFICATIONS)
  const [appearance, setAppearance] = useState(INITIAL_APPEARANCE)

  // Load persisted settings from localStorage
  useEffect(() => {
    try {
      const savedProfile = localStorage.getItem("idop-settings-profile")
      if (savedProfile) setProfile(JSON.parse(savedProfile))
      const savedNotif = localStorage.getItem("idop-settings-notifications")
      if (savedNotif) setNotifications(JSON.parse(savedNotif))
      const savedAppearance = localStorage.getItem("idop-settings-appearance")
      if (savedAppearance) {
        const parsedAppearance = JSON.parse(savedAppearance)
        setAppearance(parsedAppearance)
        if (
          parsedAppearance?.theme === "light" ||
          parsedAppearance?.theme === "dark" ||
          parsedAppearance?.theme === "system"
        ) {
          setTheme(parsedAppearance.theme)
        }
      }
    } catch {
      // Ignore invalid localStorage data
    }
  }, [setTheme])

  useEffect(() => {
    if (activeTheme === "light" || activeTheme === "dark" || activeTheme === "system") {
      setAppearance((prev) => ({ ...prev, theme: activeTheme }))
    }
  }, [activeTheme])

  // Integrations state
  const [integrations, setIntegrations] = useState([
    { name: "Slack", status: "connected", icon: "S" },
    { name: "PagerDuty", status: "connected", icon: "P" },
    { name: "GitHub", status: "not_connected", icon: "G" },
    { name: "Jira", status: "not_connected", icon: "J" },
  ])
  const [apiKeys, setApiKeys] = useState<ApiKeyRecord[]>([])
  const [loadingKeys, setLoadingKeys] = useState(false)

  const isDirty = useMemo(() => {
    const profileChanged =
      profile.firstName !== INITIAL_PROFILE.firstName ||
      profile.lastName !== INITIAL_PROFILE.lastName ||
      profile.email !== INITIAL_PROFILE.email ||
      profile.timezone !== INITIAL_PROFILE.timezone
    const notifChanged =
      notifications.email !== INITIAL_NOTIFICATIONS.email ||
      notifications.push !== INITIAL_NOTIFICATIONS.push ||
      notifications.criticalOnly !== INITIAL_NOTIFICATIONS.criticalOnly ||
      notifications.weeklyDigest !== INITIAL_NOTIFICATIONS.weeklyDigest
    const appearanceChanged =
      appearance.theme !== INITIAL_APPEARANCE.theme ||
      appearance.compactMode !== INITIAL_APPEARANCE.compactMode ||
      appearance.lineNumbers !== INITIAL_APPEARANCE.lineNumbers ||
      appearance.relativeTimestamps !== INITIAL_APPEARANCE.relativeTimestamps
    return profileChanged || notifChanged || appearanceChanged
  }, [profile, notifications, appearance])

  const handleSave = useCallback(() => {
    try {
      localStorage.setItem("idop-settings-profile", JSON.stringify(profile))
      localStorage.setItem("idop-settings-notifications", JSON.stringify(notifications))
      localStorage.setItem("idop-settings-appearance", JSON.stringify(appearance))
    } catch {
      // localStorage may be full or disabled
    }
    setSaved(true)
    toast.success("Settings saved successfully", { icon: <Check className="w-4 h-4" /> })
    setTimeout(() => setSaved(false), 2000)
  }, [profile, notifications, appearance])

  const toggleIntegration = useCallback((name: string) => {
    setIntegrations((prev) =>
      prev.map((i) => {
        if (i.name !== name) return i
        const next = i.status === "connected" ? "not_connected" : "connected"
        toast(next === "connected" ? `${name} connected` : `${name} disconnected`, {
          icon: next === "connected" ? <Check className="w-4 h-4" /> : <Database className="w-4 h-4" />,
        })
        return { ...i, status: next }
      })
    )
  }, [])

  const loadApiKeys = useCallback(async () => {
    setLoadingKeys(true)
    try {
      const res = await fetch("/api/keys", { cache: "no-store" })
      if (!res.ok) throw new Error("Unable to load API keys")
      const body = await res.json()
      setApiKeys(Array.isArray(body?.data) ? body.data : [])
    } catch {
      toast.error("Unable to load API keys")
    } finally {
      setLoadingKeys(false)
    }
  }, [])

  useEffect(() => {
    if (activeSection === "api") {
      loadApiKeys()
    }
  }, [activeSection, loadApiKeys])

  const handleGenerateApiKey = useCallback(async () => {
    try {
      const res = await fetch("/api/keys", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: `Generated Key ${new Date().toLocaleDateString()}` }),
      })
      if (!res.ok) throw new Error("Unable to generate key")
      toast.success("API key created")
      await loadApiKeys()
    } catch {
      toast.error("Unable to generate API key")
    }
  }, [loadApiKeys])

  const handleRevokeApiKey = useCallback(async (id: string, name: string) => {
    try {
      const res = await fetch(`/api/keys/${id}`, { method: "DELETE" })
      if (!res.ok) throw new Error("Unable to revoke key")
      toast.success(`"${name}" revoked`)
      await loadApiKeys()
    } catch {
      toast.error("Unable to revoke API key")
    }
  }, [loadApiKeys])

  return (
    <div className="flex flex-col lg:flex-row gap-6 p-8 animate-fade-in">
      {/* Sidebar Navigation */}
      <aside className="lg:w-56 flex-shrink-0">
        <nav className="flex lg:flex-col gap-1 overflow-x-auto lg:overflow-x-visible pb-2 lg:pb-0">
          {settingsSections.map((section) => {
            const Icon = section.icon
            return (
              <button
                key={section.id}
                onClick={() => setActiveSection(section.id)}
                className={cn(
                  "flex items-center gap-3 px-4 py-2.5 rounded-lg text-sm font-medium transition-all whitespace-nowrap",
                  activeSection === section.id
                    ? "bg-primary/10 text-foreground shadow-sm"
                    : "text-muted-foreground hover:bg-surface-container-high hover:text-foreground"
                )}
              >
                <Icon className="w-4 h-4" />
                {section.label}
              </button>
            )
          })}
        </nav>
      </aside>

      {/* Content */}
      <div className="flex-1 max-w-3xl">
        {activeSection === "profile" && (
          <div className="flex flex-col gap-6 animate-fade-in-up">
            <Card className="bg-surface-container border-border/10">
              <CardHeader>
                <CardTitle className="text-lg">Profile Information</CardTitle>
                <CardDescription>
                  Update your personal information and preferences
                </CardDescription>
              </CardHeader>
              <CardContent className="flex flex-col gap-6">
                <div className="flex items-center gap-6">
                  <div className="w-20 h-20 rounded-full bg-surface-container-highest flex items-center justify-center text-2xl font-bold text-foreground">
                    {profile.firstName[0]}{profile.lastName[0]}
                  </div>
                  <div>
                    <Button
                      variant="outline"
                      size="sm"
                      className="bg-surface-container border-border/20"
                      onClick={() => toast.info("Avatar upload coming soon")}
                    >
                      Change Avatar
                    </Button>
                    <p className="text-xs text-muted-foreground mt-2">
                      JPG, PNG or GIF. Max 2MB.
                    </p>
                  </div>
                </div>

                <Separator className="bg-border/10" />

                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <div className="flex flex-col gap-2">
                    <Label htmlFor="firstName">First Name</Label>
                    <Input
                      id="firstName"
                      value={profile.firstName}
                      onChange={(e) => setProfile((p) => ({ ...p, firstName: e.target.value }))}
                      className="bg-surface-container-high border-border/20"
                    />
                  </div>
                  <div className="flex flex-col gap-2">
                    <Label htmlFor="lastName">Last Name</Label>
                    <Input
                      id="lastName"
                      value={profile.lastName}
                      onChange={(e) => setProfile((p) => ({ ...p, lastName: e.target.value }))}
                      className="bg-surface-container-high border-border/20"
                    />
                  </div>
                </div>

                <div className="flex flex-col gap-2">
                  <Label htmlFor="email">Email</Label>
                  <Input
                    id="email"
                    type="email"
                    value={profile.email}
                    onChange={(e) => setProfile((p) => ({ ...p, email: e.target.value }))}
                    className="bg-surface-container-high border-border/20"
                  />
                </div>

                <div className="flex flex-col gap-2">
                  <Label htmlFor="timezone">Timezone</Label>
                  <Select
                    value={profile.timezone}
                    onValueChange={(v) => setProfile((p) => ({ ...p, timezone: v }))}
                  >
                    <SelectTrigger className="bg-surface-container-high border-border/20">
                      <SelectValue placeholder="Select timezone" />
                    </SelectTrigger>
                    <SelectContent className="bg-surface-container-high border-border/20">
                      <SelectItem value="utc">UTC (Coordinated Universal Time)</SelectItem>
                      <SelectItem value="est">EST (Eastern Standard Time)</SelectItem>
                      <SelectItem value="pst">PST (Pacific Standard Time)</SelectItem>
                      <SelectItem value="cet">CET (Central European Time)</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
              </CardContent>
            </Card>
          </div>
        )}

        {activeSection === "notifications" && (
          <div className="flex flex-col gap-6 animate-fade-in-up">
            <Card className="bg-surface-container border-border/10">
              <CardHeader>
                <CardTitle className="text-lg">Notification Preferences</CardTitle>
                <CardDescription>
                  Choose how and when you want to be notified
                </CardDescription>
              </CardHeader>
              <CardContent className="flex flex-col gap-6">
                {([
                  { key: "email" as const, icon: Mail, iconBg: "bg-primary/10", iconColor: "text-primary", title: "Email Notifications", desc: "Receive alerts via email" },
                  { key: "push" as const, icon: Smartphone, iconBg: "bg-secondary/10", iconColor: "text-secondary", title: "Push Notifications", desc: "Receive push notifications on mobile" },
                  { key: "criticalOnly" as const, icon: Bell, iconBg: "bg-warning/10", iconColor: "text-warning", title: "Critical Alerts Only", desc: "Only notify for critical severity alerts" },
                  { key: "weeklyDigest" as const, icon: Globe, iconBg: "bg-muted", iconColor: "text-muted-foreground", title: "Weekly Digest", desc: "Receive a weekly summary of activity" },
                ] as const).map((item, i, arr) => (
                  <div key={item.key}>
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-3">
                        <div className={cn("p-2 rounded-lg", item.iconBg)}>
                          <item.icon className={cn("w-4 h-4", item.iconColor)} />
                        </div>
                        <div>
                          <p className="font-medium text-foreground">{item.title}</p>
                          <p className="text-sm text-muted-foreground">{item.desc}</p>
                        </div>
                      </div>
                      <Switch
                        checked={notifications[item.key]}
                        onCheckedChange={(checked) =>
                          setNotifications((n) => ({ ...n, [item.key]: checked }))
                        }
                      />
                    </div>
                    {i < arr.length - 1 && <Separator className="bg-border/10 mt-6" />}
                  </div>
                ))}
              </CardContent>
            </Card>
          </div>
        )}

        {activeSection === "appearance" && (
          <div className="flex flex-col gap-6 animate-fade-in-up">
            <Card className="bg-surface-container border-border/10">
              <CardHeader>
                <CardTitle className="text-lg">Appearance</CardTitle>
                <CardDescription>
                  Customize how Obsidian Intelligence looks
                </CardDescription>
              </CardHeader>
              <CardContent className="flex flex-col gap-6">
                <div className="flex flex-col gap-3">
                  <Label>Theme</Label>
                  <div className="grid grid-cols-3 gap-3">
                    {([
                      { id: "light" as const, icon: Sun, label: "Light" },
                      { id: "dark" as const, icon: Moon, label: "Dark" },
                      { id: "system" as const, icon: Monitor, label: "System" },
                    ]).map((theme) => {
                      const Icon = theme.icon
                      return (
                        <button
                          key={theme.id}
                          onClick={() => {
                            setAppearance((a) => ({ ...a, theme: theme.id }))
                            setTheme(theme.id)
                          }}
                          className={cn(
                            "flex flex-col items-center gap-2 p-4 rounded-lg border transition-all",
                            appearance.theme === theme.id
                              ? "border-primary bg-primary/10 shadow-sm"
                              : "border-border/20 hover:border-border/40"
                          )}
                        >
                          <Icon className="w-5 h-5" />
                          <span className="text-sm font-medium">{theme.label}</span>
                        </button>
                      )
                    })}
                  </div>
                </div>

                <Separator className="bg-border/10" />

                {([
                  { key: "compactMode" as const, title: "Compact Mode", desc: "Reduce spacing and padding in the UI" },
                  { key: "lineNumbers" as const, title: "Show Line Numbers", desc: "Display line numbers in log views" },
                  { key: "relativeTimestamps" as const, title: "Relative Timestamps", desc: "Show \"5 minutes ago\" instead of exact times" },
                ] as const).map((item) => (
                  <div key={item.key} className="flex items-center justify-between">
                    <div>
                      <p className="font-medium text-foreground">{item.title}</p>
                      <p className="text-sm text-muted-foreground">{item.desc}</p>
                    </div>
                    <Switch
                      checked={appearance[item.key]}
                      onCheckedChange={(checked) =>
                        setAppearance((a) => ({ ...a, [item.key]: checked }))
                      }
                    />
                  </div>
                ))}
              </CardContent>
            </Card>
          </div>
        )}

        {activeSection === "security" && (
          <div className="flex flex-col gap-6 animate-fade-in-up">
            <Card className="bg-surface-container border-border/10">
              <CardHeader>
                <CardTitle className="text-lg">Access Control</CardTitle>
                <CardDescription>
                  Authentication is not configured for this deployment
                </CardDescription>
              </CardHeader>
              <CardContent className="flex flex-col gap-6">
                <div className="rounded-lg border border-warning/30 bg-warning/10 p-4">
                  <p className="text-sm font-medium text-foreground">No real sign-in provider connected</p>
                  <p className="text-sm text-muted-foreground mt-1">
                    Password changes, 2FA setup, account deletion, and API key revocation are disabled in this environment.
                  </p>
                </div>

                <Button
                  variant="outline"
                  className="w-fit bg-surface-container border-border/20"
                  onClick={() => toast.info("Connect an identity provider to enable auth controls")}
                >
                  Configure Identity Provider
                </Button>

                <Button
                  variant="outline"
                  className="w-fit bg-surface-container border-border/20"
                  onClick={async () => {
                    try {
                      await fetch("/api/auth/logout", { method: "POST" })
                    } catch {
                      // Best-effort logout
                    }
                    window.location.href = "/login"
                  }}
                >
                  Sign Out
                </Button>

                <Separator className="bg-border/10" />

                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-3">
                    <div className="p-2 rounded-lg bg-secondary/10">
                      <Shield className="w-4 h-4 text-secondary" />
                    </div>
                    <div>
                      <p className="font-medium text-foreground">Two-Factor Authentication</p>
                      <p className="text-sm text-muted-foreground">
                        Available only after real authentication is configured
                      </p>
                    </div>
                  </div>
                  <Button
                    variant="outline"
                    size="sm"
                    className="bg-surface-container border-border/20"
                    onClick={() => toast.info("2FA unavailable: no authentication provider configured")}
                  >
                    Unavailable
                  </Button>
                </div>
              </CardContent>
            </Card>

            <Card className="bg-surface-container border-border/10">
              <CardHeader>
                <CardTitle className="text-lg text-destructive">Restricted Actions</CardTitle>
                <CardDescription>
                  Actions below require a real authenticated user session
                </CardDescription>
              </CardHeader>
              <CardContent>
                <div className="flex items-center justify-between p-4 rounded-lg border border-destructive/20 bg-destructive/5">
                  <div>
                    <p className="font-medium text-foreground">Delete Account</p>
                    <p className="text-sm text-muted-foreground">
                      Disabled because no user identity is currently verified
                    </p>
                  </div>
                  <Button
                    variant="destructive"
                    size="sm"
                    onClick={() => toast.error("Unavailable: authentication provider not configured")}
                  >
                    Disabled
                  </Button>
                </div>
              </CardContent>
            </Card>
          </div>
        )}

        {activeSection === "integrations" && (
          <div className="flex flex-col gap-6 animate-fade-in-up">
            <Card className="bg-surface-container border-border/10">
              <CardHeader>
                <CardTitle className="text-lg">Connected Integrations</CardTitle>
                <CardDescription>
                  Manage third-party service connections
                </CardDescription>
              </CardHeader>
              <CardContent className="flex flex-col gap-4">
                {integrations.map((integration) => (
                  <div
                    key={integration.name}
                    className="flex items-center justify-between p-4 rounded-lg border border-border/10 bg-surface-container-high/50 transition-all hover:border-border/20"
                  >
                    <div className="flex items-center gap-3">
                      <div className="w-10 h-10 rounded-lg bg-surface-container-highest flex items-center justify-center text-sm font-bold">
                        {integration.icon}
                      </div>
                      <div>
                        <p className="font-medium text-foreground">{integration.name}</p>
                        <p className="text-xs text-muted-foreground">
                          {integration.status === "connected" ? (
                            <span className="text-secondary">Connected</span>
                          ) : (
                            "Not connected"
                          )}
                        </p>
                      </div>
                    </div>
                    <Button
                      variant={integration.status === "connected" ? "outline" : "default"}
                      size="sm"
                      className={
                        integration.status === "connected"
                          ? "bg-surface-container border-border/20"
                          : "bg-primary text-primary-foreground"
                      }
                      onClick={() => toggleIntegration(integration.name)}
                    >
                      {integration.status === "connected" ? "Disconnect" : "Connect"}
                    </Button>
                  </div>
                ))}
              </CardContent>
            </Card>
          </div>
        )}

        {activeSection === "api" && (
          <div className="flex flex-col gap-6 animate-fade-in-up">
            <Card className="bg-surface-container border-border/10">
              <CardHeader>
                <CardTitle className="text-lg">API Keys</CardTitle>
                <CardDescription>
                  Server-protected key management for authenticated sessions
                </CardDescription>
              </CardHeader>
              <CardContent className="flex flex-col gap-4">
                <Button
                  className="w-fit gap-2 bg-primary text-primary-foreground hover:bg-primary/90"
                  onClick={handleGenerateApiKey}
                >
                  <Key className="w-4 h-4" />
                  Generate New Key
                </Button>

                <Separator className="bg-border/10" />

                {loadingKeys ? (
                  <p className="text-sm text-muted-foreground">Loading keys...</p>
                ) : apiKeys.length === 0 ? (
                  <p className="text-sm text-muted-foreground">No API keys available.</p>
                ) : apiKeys.map((apiKey) => (
                  <div
                    key={apiKey.id}
                    className="flex items-center justify-between p-4 rounded-lg border border-border/10 bg-surface-container-high/50"
                  >
                    <div className="flex items-center gap-3">
                      <div className="p-2 rounded-lg bg-primary/10">
                        <Key className="w-4 h-4 text-primary" />
                      </div>
                      <div>
                        <p className="font-medium text-foreground">{apiKey.name}</p>
                        <p className="text-xs text-muted-foreground">
                          Created {apiKey.created} &bull; Last used {apiKey.lastUsed}
                        </p>
                      </div>
                    </div>
                    <div className="flex items-center gap-2">
                      <Button
                        variant="outline"
                        size="sm"
                        className="gap-1.5 bg-surface-container border-border/20"
                        onClick={() => {
                          navigator.clipboard.writeText(apiKey.key)
                          toast.success("API key copied to clipboard")
                        }}
                      >
                        <Copy className="w-3.5 h-3.5" />
                        Copy
                      </Button>
                      <Button
                        variant="ghost"
                        size="sm"
                        className="text-destructive hover:text-destructive"
                        onClick={() => handleRevokeApiKey(apiKey.id, apiKey.name)}
                      >
                        Revoke
                      </Button>
                    </div>
                  </div>
                ))}
              </CardContent>
            </Card>
          </div>
        )}

        {/* Save Button */}
        <div className="flex justify-end mt-6">
          <Button
            onClick={handleSave}
            disabled={!isDirty && !saved}
            className={cn(
              "gap-2 transition-all",
              saved
                ? "bg-secondary text-secondary-foreground"
                : "bg-primary text-primary-foreground hover:bg-primary/90"
            )}
          >
            {saved ? (
              <>
                <Check className="w-4 h-4" />
                Saved
              </>
            ) : (
              <>
                <Save className="w-4 h-4" />
                Save Changes
              </>
            )}
          </Button>
        </div>
      </div>
    </div>
  )
}
