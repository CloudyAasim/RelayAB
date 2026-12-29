"use client";

import { createContext, useContext } from "react";
import { DOCS_MODE_DEFAULT, type DocsMode } from "@/lib/docs/mode";

const DocsModeContext = createContext<DocsMode>(DOCS_MODE_DEFAULT);

export const DocsModeProvider = DocsModeContext.Provider;

export function useDocsMode(): DocsMode {
  return useContext(DocsModeContext);
}
