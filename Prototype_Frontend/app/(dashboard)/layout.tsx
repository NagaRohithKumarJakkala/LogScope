import { SideNav } from "@/components/navigation/side-nav"
import { TenantProvider } from "@/lib/tenant-context"
import { Toaster } from "sonner"

export default function DashboardLayout({
  children,
}: {
  children: React.ReactNode
}) {
  return (
    <TenantProvider>
      <div className="min-h-screen bg-background">
        <SideNav />
        <main className="ml-20 flex flex-col min-h-screen">
          {children}
        </main>
        <Toaster
          position="bottom-right"
          toastOptions={{
            style: {
              background: "var(--surface-container-high)",
              color: "var(--foreground)",
              border: "1px solid var(--border)",
            },
          }}
        />
      </div>
    </TenantProvider>
  )
}
