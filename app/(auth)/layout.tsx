import { AuthShell } from "@/components/auth/auth-shell";

// Sign in and register share one shell, so the card and its illustrations stay put while the form swaps.
export default function AuthLayout({ children }: { children: React.ReactNode }) {
  return <AuthShell>{children}</AuthShell>;
}
