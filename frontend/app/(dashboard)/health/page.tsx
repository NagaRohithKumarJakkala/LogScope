"use client"

import { useEffect, useState } from "react"
import { Server, Activity, HardDrive, CheckCircle2, XCircle } from "lucide-react"

export default function HealthPage() {
  const [backendServices, setBackendServices] = useState<any[]>([])
  const [edgeVMs, setEdgeVMs] = useState<any[]>([])
  const [errorDb, setErrorDb] = useState<any | null>(null)
  const [isLoading, setIsLoading] = useState(true)

  useEffect(() => {
    const fetchHealth = async () => {
      try {
        const [backendRes, edgeRes, errorDbRes] = await Promise.all([
          fetch("/api/health"),
          fetch("/api/health/edge"),
          fetch("/api/health/error-db"),
        ])
        
        const backendData = await backendRes.json()
        const edgeData = await edgeRes.json()
        const errorDbData = await errorDbRes.json()
        
        if (backendData?.data?.services) {
          setBackendServices(backendData.data.services)
        }
        if (edgeData?.data?.vms) {
          setEdgeVMs(edgeData.data.vms)
        }
        if (errorDbData?.data?.errorDb) {
          setErrorDb(errorDbData.data.errorDb)
        }
      } catch (err) {
        console.error("Failed to fetch health data", err)
      } finally {
        setIsLoading(false)
      }
    }

    fetchHealth()
    const interval = setInterval(fetchHealth, 15000) // Refresh every 15s
    return () => clearInterval(interval)
  }, [])

  return (
    <div className="flex-1 overflow-y-auto bg-background p-8 animate-fade-in">
      <div className="mb-8">
        <h1 className="text-3xl font-bold tracking-tight text-foreground flex items-center gap-3">
          <Activity className="w-8 h-8 text-primary" /> Health Checkups
        </h1>
        <p className="text-muted-foreground mt-2">
          Monitor the real-time status of your central backend services and edge VMs.
        </p>
      </div>

      {isLoading ? (
        <div className="flex items-center justify-center h-64">
          <div className="w-8 h-8 border-4 border-primary border-t-transparent rounded-full animate-spin" />
        </div>
      ) : (
        <div className="space-y-12">
          {/* Error Vector Database Section */}
          <section>
            <h2 className="text-xl font-semibold mb-4 flex items-center gap-2">
              <HardDrive className="w-5 h-5" /> Error Vector Database (Milvus)
            </h2>
            {!errorDb ? (
              <div className="bg-surface-container rounded-xl p-8 border border-border/10 text-center text-muted-foreground">
                Error database status unavailable.
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                <div className="bg-surface-container rounded-xl p-5 border border-border/10 shadow-sm">
                  <p className="text-xs text-muted-foreground uppercase tracking-wider mb-1">Milvus Endpoint</p>
                  <div className="flex items-center justify-between">
                    <span className="font-semibold">{errorDb.milvus?.name || "Milvus"}</span>
                    {errorDb.milvus?.healthy ? (
                      <span className="text-emerald-500 text-sm font-medium">Alive</span>
                    ) : (
                      <span className="text-destructive text-sm font-medium">Offline</span>
                    )}
                  </div>
                  <p className="text-xs text-muted-foreground mt-2">
                    Latency: {Number(errorDb.milvus?.latencyMs || 0)} ms
                  </p>
                </div>

                <div className="bg-surface-container rounded-xl p-5 border border-border/10 shadow-sm">
                  <p className="text-xs text-muted-foreground uppercase tracking-wider mb-1">ML Vector Store</p>
                  <div className="flex items-center justify-between">
                    <span className="font-semibold">{errorDb.mlService?.name || "ML Service"}</span>
                    {errorDb.vectorStore?.connected ? (
                      <span className="text-emerald-500 text-sm font-medium">Connected</span>
                    ) : (
                      <span className="text-destructive text-sm font-medium">Disconnected</span>
                    )}
                  </div>
                  <p className="text-xs text-muted-foreground mt-2">
                    Enabled: {errorDb.vectorStore?.enabled ? "yes" : "no"}
                  </p>
                </div>

                <div className="bg-surface-container rounded-xl p-5 border border-border/10 shadow-sm">
                  <p className="text-xs text-muted-foreground uppercase tracking-wider mb-1">Collection</p>
                  <p className="font-semibold break-all">{errorDb.vectorStore?.collection || "unknown"}</p>
                  <p className="text-xs text-muted-foreground mt-2">
                    Vector dim: {Number(errorDb.vectorStore?.vectorDim || 0)}
                  </p>
                  {errorDb.vectorStore?.lastError ? (
                    <p className="text-xs text-destructive mt-2 break-all">
                      Last error: {errorDb.vectorStore.lastError}
                    </p>
                  ) : (
                    <p className="text-xs text-emerald-500 mt-2">No vector store errors</p>
                  )}
                </div>
              </div>
            )}
          </section>

          {/* Backend Services Section */}
          <section>
            <h2 className="text-xl font-semibold mb-4 flex items-center gap-2">
              <Server className="w-5 h-5" /> Central Backend Services
            </h2>
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
              {backendServices.map((service, idx) => (
                <div 
                  key={idx} 
                  className="bg-surface-container rounded-xl p-5 border border-border/10 flex items-center justify-between shadow-sm hover:border-border/30 transition-all"
                >
                  <div className="flex flex-col">
                    <span className="font-semibold text-foreground">{service.name}</span>
                    <span className="text-xs text-muted-foreground mt-1">HTTP Ping</span>
                  </div>
                  {service.healthy ? (
                    <div className="flex items-center gap-1.5 text-emerald-500 font-medium text-sm bg-emerald-500/10 px-2.5 py-1 rounded-full">
                      <CheckCircle2 className="w-4 h-4" /> Alive
                    </div>
                  ) : (
                    <div className="flex items-center gap-1.5 text-destructive font-medium text-sm bg-destructive/10 px-2.5 py-1 rounded-full">
                      <XCircle className="w-4 h-4" /> Offline
                    </div>
                  )}
                </div>
              ))}
            </div>
          </section>

          {/* Edge VMs Section */}
          <section>
            <h2 className="text-xl font-semibold mb-4 flex items-center gap-2">
              <HardDrive className="w-5 h-5" /> Edge Virtual Machines
            </h2>
            {edgeVMs.length === 0 ? (
              <div className="bg-surface-container rounded-xl p-8 border border-border/10 text-center text-muted-foreground">
                No VM heartbeats detected in the last hour. Make sure your Edge Agents are running.
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
                {edgeVMs.map((vm, idx) => (
                  <div 
                    key={idx} 
                    className="bg-surface-container rounded-xl p-5 border border-border/10 flex flex-col shadow-sm hover:border-border/30 transition-all"
                  >
                    <div className="flex items-center justify-between mb-3">
                      <span className="font-semibold text-foreground truncate" title={vm.id}>
                        {vm.id}
                      </span>
                      {vm.isAlive ? (
                        <div className="flex items-center gap-1.5 text-emerald-500 font-medium text-[10px] uppercase tracking-wider bg-emerald-500/10 px-2 py-0.5 rounded-full">
                          <span className="relative flex h-2 w-2">
                            <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75"></span>
                            <span className="relative inline-flex rounded-full h-2 w-2 bg-emerald-500"></span>
                          </span>
                          Alive
                        </div>
                      ) : (
                        <div className="flex items-center gap-1.5 text-destructive font-medium text-[10px] uppercase tracking-wider bg-destructive/10 px-2 py-0.5 rounded-full">
                          <XCircle className="w-3 h-3" /> Offline
                        </div>
                      )}
                    </div>
                    <div className="flex items-center justify-between text-xs text-muted-foreground mt-auto">
                      <span>Env: <span className="text-foreground">{vm.environment}</span></span>
                      <span>Seen: {vm.lastSeen}</span>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>
      )}
    </div>
  )
}
