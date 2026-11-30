/**
 * src/lib/docs/plans-protocol-doc.ts
 *
 * The subscription-plan passthrough protocol, read from the repository file.
 *
 * The fourth reader in the same shape as `./protocol-doc.ts` (media),
 * `./search-protocol-doc.ts` (search) and `./text-protocol-doc.ts` (text).
 *
 * Unlike the other three this protocol is not about how a request is
 * translated — a plan is forwarded verbatim — but about which requests the
 * vendor will accept at all. Its three load-bearing rules (`/anthropic` on the
 * Anthropic face, `x-api-key` removed on the Mavis gateway, Code's identity
 * headers filled in) are each of them a 401 when they are wrong, which makes it
 * the one protocol an operator most needs to read before wiring a client to
 * `/v1` with a key bound to one plan.
 */
import { readFile } from "node:fs/promises";
import path from "node:path";

export const PLANS_PROTOCOL_DOC_PATH = path.join(
  process.cwd(),
  "docs",
  "套餐透传协议",
  "README.md",
);

export interface PlansProtocolDoc {
  /** The file's text, or `""` when it could not be read. */
  text: string;
  /** Why it is empty, phrased for whoever is about to be told so. */
  error?: string;
}

/**
 * Read the protocol, or say plainly that it is not there.
 *
 * A missing file is reported rather than thrown: the caller has something to
 * show when it happens, and an exception in a React server component would
 * take the admin documentation page down with it.
 */
export async function readPlansProtocolDoc(): Promise<PlansProtocolDoc> {
  try {
    return { text: await readFile(PLANS_PROTOCOL_DOC_PATH, "utf8") };
  } catch (err) {
    const why = err instanceof Error ? err.message : String(err);
    return { text: "", error: `读不到套餐透传协议原文（${PLANS_PROTOCOL_DOC_PATH}）：${why}` };
  }
}
