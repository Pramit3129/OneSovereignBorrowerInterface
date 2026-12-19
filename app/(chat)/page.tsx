import type { Metadata } from "next";

import { ChatApp } from "@/components/chat/chat-app";

// Gated by the mock auth: RequireAuth (in the layout) renders this page only in the browser, once it
// knows who is signed in, so instant-navigation validation can't see it. Remove with real auth.
export const instant = false;

export const metadata: Metadata = { title: "Sova · OneSovereign" };

export default function ChatPage() {
  return <ChatApp />;
}
