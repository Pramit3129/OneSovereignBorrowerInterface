import type { Metadata } from "next";

import { RegisterForm } from "@/components/auth/auth-forms";

export const metadata: Metadata = { title: "Create your account · OneSovereign" };

export default function RegisterPage() {
  return <RegisterForm />;
}
