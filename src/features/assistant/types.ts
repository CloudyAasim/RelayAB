import type { ArtifactRef } from "@/lib/db/assistant-artifacts";

export interface SecureKeyRequestView {
  keyId: string;
  label: string;
  providerName?: string;
  purpose?: string;
  expiresAt: string;
}

export interface Thread {
  id: string;
  title: string;
  updatedAt: string;
  /** This conversation's search choice; null inherits the user's default. */
  webSearch: boolean | null;
}

export interface UserQuestion {
  question: string;
  options?: string[];
  placeholder?: string;
  hint?: string;
}

export interface ChatMessage {
  id: string;
  role: "user" | "assistant" | "tool";
  content: string;
  reasoning?: string;
  toolName?: string | null;
  question?: UserQuestion | null;
  secureKey?: SecureKeyRequestView | null;
  attachments?: Attachment[];
}

export interface PendingUpload {
  key: string;
  name: string;
  contentType: string;
  size: number;
  previewUrl: string;
}

export interface Attachment extends ArtifactRef {
  name: string;
}

export interface TurnSnapshotPayload {
  content?: string;
  reasoning?: string;
  question?: UserQuestion;
  secureKey?: SecureKeyRequestView;
  artifacts?: ArtifactRef[];
  error?: string | null;
  done?: boolean;
  cancelled?: boolean;
}

export type EventPayload =
  | { type: "snapshot"; snapshot?: TurnSnapshotPayload }
  | { type: "delta"; text?: string }
  | { type: "reasoning"; text?: string }
  | { type: "tool"; toolName?: string; text?: string }
  | { type: "artifact"; artifacts?: ArtifactRef[] }
  | { type: "action"; text?: string; data?: { actionId?: string } }
  | { type: "question"; question?: UserQuestion }
  | { type: "secureKey"; secureKey?: SecureKeyRequestView }
  | { type: "error"; text?: string }
  | { type: "done"; data?: { pendingActions?: string[]; usage?: unknown } };