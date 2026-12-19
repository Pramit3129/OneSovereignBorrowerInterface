import { RequireAuth } from "@/components/require-auth";

// Everything here needs a signed-in borrower (mock auth): signed-out visitors go to /login.
export default function ChatLayout({ children }: { children: React.ReactNode }) {
  return <RequireAuth>{children}</RequireAuth>;
}
