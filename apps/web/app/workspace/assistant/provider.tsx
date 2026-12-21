"use client";

import {
  createContext,
  useCallback,
  useContext,
  useMemo,
  useRef,
  useState,
} from "react";
import type { StaffingRecord } from "../staffing/store";
import type { ChatReply } from "./contract";

// services/ai/assistant/change.py looks for these texts to skip finished requests.
export type Settled = "Change saved." | "Preview dismissed.";
export type Turn = {
  role: "user" | "assistant";
  content: string;
  /** What the user clicked. The history sent back only holds a neutral reference. */
  label?: string;
  reply?: ChatReply;
  /** The user's answer to each action card, by block index. */
  settled?: Record<number, Settled>;
};

type Conversation = { owner: string; turns: Turn[] };
type Listener = (record: StaffingRecord) => void;
type Chat = {
  open: boolean;
  setOpen: (open: boolean) => void;
  conversation: Conversation;
  setConversation: React.Dispatch<React.SetStateAction<Conversation>>;
  /** The draft with unsaved edits in the form, if any. */
  editing: string | null;
  setEditing: (id: string | null) => void;
  announce: Listener;
  /** Calls the listener after a confirmed change is saved. Returns the cleanup. */
  onSaved: (listener: Listener) => () => void;
};

const empty: Conversation = { owner: "", turns: [] };
// The standalone preview has no provider and no assistant.
const ChatContext = createContext<Chat>({
  open: false,
  setOpen() {},
  conversation: empty,
  setConversation() {},
  editing: null,
  setEditing() {},
  announce() {},
  onSaved: () => () => {},
});
export const useChat = () => useContext(ChatContext);

export function ChatProvider({ children }: { children: React.ReactNode }) {
  const [open, setOpen] = useState(false);
  const [conversation, setConversation] = useState(empty);
  const [editing, setEditing] = useState<string | null>(null);
  const listeners = useRef(new Set<Listener>());
  const announce = useCallback((record: StaffingRecord) => {
    for (const listener of listeners.current) listener(record);
  }, []);
  const onSaved = useCallback((listener: Listener) => {
    const all = listeners.current;
    all.add(listener);
    return () => void all.delete(listener);
  }, []);
  const value = useMemo(
    () => ({
      open,
      setOpen,
      conversation,
      setConversation,
      editing,
      setEditing,
      announce,
      onSaved,
    }),
    [open, conversation, editing, announce, onSaved],
  );
  return <ChatContext value={value}>{children}</ChatContext>;
}
