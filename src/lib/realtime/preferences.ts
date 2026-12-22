/**
 * src/lib/realtime/preferences.ts
 *
 * Validation for a user's self-service Realtime model preference. Only a chat
 * model the account may call, and that some enabled OpenAI-facing provider
 * actually serves, can be saved.
 */
import { findOpenAIProvidersForModelUncached } from "../db/providers";
import type { User } from "../db/types";

export interface RealtimeModelChoiceProblem {
  status: number;
  code: string;
  message: string;
}

export function realtimeModelChoiceProblem(
  model: string,
  user: Pick<User, "allowedModels">,
): RealtimeModelChoiceProblem | null {
  const wanted = model.trim();
  if (!wanted) return null;
  const allowed =
    user.allowedModels === null ||
    user.allowedModels === undefined ||
    user.allowedModels.includes(wanted);
  if (!allowed) {
    return {
      status: 403,
      code: "model_not_allowed",
      message: `Your account is not permitted to call model '${wanted}'`,
    };
  }
  if (findOpenAIProvidersForModelUncached(wanted).length === 0) {
    return {
      status: 400,
      code: "model_not_mapped",
      message: `No provider configured for model '${wanted}'`,
    };
  }
  return null;
}
