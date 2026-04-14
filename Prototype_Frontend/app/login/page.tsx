import { LoginForm } from "./login-form"

interface LoginPageProps {
  searchParams: Promise<{ next?: string }>
}

export default async function LoginPage({ searchParams }: LoginPageProps) {
  const params = await searchParams
  const nextPath = params.next || "/settings"
  return <LoginForm nextPath={nextPath} />
}
