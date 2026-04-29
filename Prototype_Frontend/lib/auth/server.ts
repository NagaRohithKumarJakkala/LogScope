export interface AuthSession {
  authenticated: boolean
  username: string | null
}

export async function getServerAuthSession(): Promise<AuthSession> {
  return { authenticated: true, username: "guest" }
}
