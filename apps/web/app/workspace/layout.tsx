import { ChatProvider } from "./assistant/provider";

/** Keeps the open conversation in memory while the user moves between pages. */
export default function WorkspaceLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return <ChatProvider>{children}</ChatProvider>;
}
