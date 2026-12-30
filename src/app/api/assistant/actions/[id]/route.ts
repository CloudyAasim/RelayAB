/**
 * app/api/assistant/actions/[id]/route.ts
 *
 *   POST /api/assistant/actions/:id   Body: { decision: "approve" | "reject" }
 *
 * A plaintext key is refused on this endpoint. Keys are entered through the
 * assistant's secure input (`/api/assistant/secure-keys/[id]`), referenced by
 * an opaque `apiKeyRef` in the stored action, decrypted only here at apply
 * time, and destroyed once the provider write succeeds.
 *
 * **The only path in the codebase where an AI-proposed change reaches the
 * database.** The assistant itself can create a pending action but can never
 * resolve one; resolution is an explicit HTTP call made by a signed-in admin
 * after reading the diff.
 *
 * Four properties this endpoint is responsible for:
 *
 *  1. **Admin only.** A regular user's action, if any, cannot be approved by
 *     anyone but an admin.
 *  2. **Claim before apply.** `claimAssistantAction` flips `pending → applied`
 *     with the status in the WHERE clause, so a double-click or a second tab
 *     affects zero rows and is told the change was already handled rather than
 *     applying it twice.
 *  3. **A key is never carried through an action.** The stored `args` is
 *     replayed through the same schema the admin UI uses, and `apiKey` is not
 *     among the fields an action can carry. An action refers to a securely
 *     entered key by `apiKeyRef`; the plaintext never reaches the transcript,
 *     the model, or the pending-change screen, and the only lasting copy is
 *     the ciphertext inside the provider row.
 *  4. **A missing or expired key is refused before the claim.** Claiming first
 *     and then failing would spend the proposal, and the admin would have to
 *     make the model do the whole thing again.
 */
import { NextResponse } from "next/server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { getCurrentUser, requireAdmin, AuthGuardError, type AuthedUser } from "@/lib/auth/session";
import {
  claimAssistantAction,
  getAssistantAction,
  setAssistantActionStatus,
} from "@/lib/db/assistant";
import { createProvider, getProviderById, updateProvider } from "@/lib/db/providers";
import { getPlanById, updatePlan } from "@/lib/db/plans";
import { isLocalPlan, type PlanPoolEntry } from "@/lib/plans/types";
import { withTransaction } from "@/lib/db/sqlite";
import { auditModelConfigs, renderFindingsRefusal } from "@/lib/providers/config-audit";
import { createMediaProvider, updateMediaProvider, MediaProviderValidationError } from "@/lib/db/media-providers";
import { createSearchProvider, updateSearchProvider } from "@/lib/db/search-providers";
import { updateSettings } from "@/lib/db/settings";
import {
  destroySecureKey,
  readSecureKeySecret,
} from "@/lib/db/assistant-secure-keys";
import {
  checkProposal,
  describeApplyFailure,
  isProposalKind,
  DocPagesArgsSchema,
  MediaArgsSchema,
  MediaProviderCreateSchema,
  LocalPlanArgsSchema,
  ProviderArgsSchema,
  ProviderCreateSchema,
  SearchProviderArgsSchema,
  SearchProviderCreateSchema,
} from "@/lib/assistant/proposal-validation";

export const dynamic = "force-dynamic";

const DecisionSchema = z
  .object({
    decision: z.enum(["approve", "reject"]),
    /**
     * Refused explicitly rather than silently ignored. Keys are entered through
     * the assistant's secure input box and referenced by `apiKeyRef`; a
     * plaintext key on this endpoint is always a caller mistake.
     */
    apiKey: z.string().max(400).optional(),
  })
  .strict();

const CREATE_KINDS = new Set(["provider.create", "media_provider.create", "search_provider.create"]);
/** Creates whose provider row cannot exist without an upstream API key. */
const REQUIRED_KEY_KINDS = new Set(["provider.create", "media_provider.create"]);

/**
 * Refresh the pages that render the model catalogue.
 *
 * The documentation pages are where an operator looks to see what a change
 * did, and they are server-rendered. This revalidation used to sit inside the
 * `doc_pages.update` branch alone, so a price change — which the catalogue
 * prints — left it showing the old numbers: approve a reprice, go and look,
 * and the page still says the model is free. The approval screen described the
 * change and the page that would confirm it did not, which is the same failure
 * twice.
 *
 * Called from every branch that writes something the catalogue reads.
 */
async function revalidateCatalog(): Promise<void> {
  await revalidatePath("/docs", "layout");
  await revalidatePath("/dashboard/docs", "layout");
}

export async function POST(
  req: Request,
  context: { params: Promise<{ id: string }> },
): Promise<Response> {
  // `requireAdmin` throws rather than returning, so the guard has to be caught.
  // Without this a non-admin gets a 500 from the unhandled error instead of
  // the 403 they should see.
  let me: AuthedUser;
  try {
    me = await requireAdmin();
  } catch (err) {
    if (err instanceof AuthGuardError) return err.response;
    throw err;
  }

  const { id } = await context.params;

  const parsed = DecisionSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json(
      { ok: false, error: { code: "bad_request", message: "decision 必须是 approve 或 reject" } },
      { status: 400 },
    );
  }

  const existing = await getAssistantAction(me.id, id);
  if (!existing) {
    return NextResponse.json(
      { ok: false, error: { code: "not_found", message: "变更不存在" } },
      { status: 404 },
    );
  }
  if (existing.status !== "pending") {
    return NextResponse.json(
      {
        ok: false,
        error: { code: "already_resolved", message: `这条变更已经被处理过了（${existing.status}）` },
      },
      { status: 409 },
    );
  }

  if (parsed.data.decision === "reject") {
    await setAssistantActionStatus(me.id, id, "rejected", "管理员拒绝");
    return NextResponse.json({ ok: true, data: { status: "rejected" } });
  }

  if (parsed.data.apiKey) {
    return NextResponse.json(
      { ok: false, error: { code: "unexpected_api_key", message: "这条变更不直接接收密钥原文，请使用安全输入框提交的密钥引用" } },
      { status: 400 },
    );
  }

  /**
   * The secure key reference, if this action replaces or supplies a key.
   *
   * Only the opaque id is in the stored action args; the plaintext is
   * decrypted here (server-side) and handed straight to the provider layer.
   * Resolving before the claim keeps a missing/expired key from spending the
   * proposal.
   */
  let secureKeyRef: string | undefined;
  try {
    const pre = JSON.parse(existing.args) as { apiKeyRef?: unknown };
    if (typeof pre.apiKeyRef === "string" && pre.apiKeyRef.trim()) {
      secureKeyRef = pre.apiKeyRef.trim();
    }
  } catch {
    /* handled after claim by the normal payload parse */
  }
  if (REQUIRED_KEY_KINDS.has(existing.kind) && !secureKeyRef) {
    return NextResponse.json(
      {
        ok: false,
        error: {
          code: "secure_key_required",
          message: "新建服务商需要先让助手调用 request_secure_key，由管理员在安全输入框输入密钥。",
        },
      },
      { status: 400 },
    );
  }
  let keySecret: string | undefined;
  if (secureKeyRef) {
    const keyResult = await readSecureKeySecret({ id: secureKeyRef, userId: me.id });
    if (!keyResult.ok) {
      return NextResponse.json(
        {
          ok: false,
          error: { code: keyResult.code, message: keyResult.message },
        },
        { status: keyResult.code === "expired" ? 410 : keyResult.code === "not_found" ? 404 : 400 },
      );
    }
    keySecret = keyResult.value.secret;
  }

  // Claim first: this is what makes a double approval a no-op instead of a
  // second write, and it happens before any parse of the payload so two racing
  // requests cannot both reach the provider layer.
  const claimed = await claimAssistantAction(me.id, id);
  if (!claimed) {
    return NextResponse.json(
      { ok: false, error: { code: "already_resolved", message: "这条变更刚刚已经被处理了" } },
      { status: 409 },
    );
  }

  let args: unknown;
  try {
    args = JSON.parse(claimed.args);
  } catch {
    await setAssistantActionStatus(me.id, id, "failed", "变更内容不是合法 JSON", "applied");
    return NextResponse.json(
      { ok: false, error: { code: "bad_state", message: "变更内容损坏，无法执行" } },
      { status: 500 },
    );
  }

  /**
   * The same check the propose tool ran, run again.
   *
   * Twice is right here and it used to be never. The proposal and the approval
   * can be a day apart, and the spec rules worth checking — a routable page slug,
   * a `statusMap` catch-all — are worth checking again at the moment of the
   * write. It is also what makes the two paths provably the same: both call
   * `checkProposal`, so a rule added to it cannot land on one side only, which is
   * exactly how a `statusMap` came to be validated in the admin panel and in
   * neither of the assistant's two media tools.
   */
  if (!isProposalKind(claimed.kind)) {
    await setAssistantActionStatus(me.id, id, "failed", `未知的变更类型：${claimed.kind}`, "applied");
    return NextResponse.json(
      { ok: false, error: { code: "bad_state", message: `未知的变更类型：${claimed.kind}` } },
      { status: 400 },
    );
  }
  const checked = checkProposal(claimed.kind, args);
  if (!checked.ok) {
    await setAssistantActionStatus(me.id, id, "failed", checked.message!, "applied");
    return NextResponse.json(
      { ok: false, error: { code: "bad_state", message: checked.message } },
      { status: 422 },
    );
  }
  const payload = checked.data as Record<string, unknown>;

  try {
    if (claimed.kind === "provider.update") {
      if (!claimed.targetId) throw new Error("变更缺少目标服务商 id");
      const {
        textSpecs,
        modelConfigTarget,
        modelConfigTargets,
        modelConfigs,
        apiKeyRef: _apiKeyRef,
        ...rest
      } = payload as z.infer<typeof ProviderArgsSchema>;
      void _apiKeyRef;

      // One list, two shapes: a single model and many models carry the same
      // thing and are applied the same way. `undefined` in an entry means the
      // field was never mentioned, so merging is what keeps the fields nobody
      // asked about intact.
      const targets = modelConfigTargets ?? (modelConfigTarget ? [modelConfigTarget] : undefined);
      let resolvedModelConfigs = modelConfigs;

      // Read, merge, check and write as one step.
      //
      // Reading the provider *now*, rather than as it looked when the proposal
      // was written, is what makes approvals compose instead of undoing each
      // other — eight price proposals made in one go all held the same
      // snapshot, so approving them in a row restored the old prices seven
      // times over. But reading *here* was not enough on its own: the read sat
      // outside the write's transaction, so two approvals in flight at once —
      // two tabs, or one administrator approving quickly — both read the same
      // state, and the second write discarded the first's change while both
      // rows were marked `applied`. The whole read-merge-write now happens
      // inside one IMMEDIATE transaction, which is the only thing that makes
      // "read the current state" and "write it back" a single decision.
      const updated = await withTransaction(async () => {
        if (targets) {
          const current = await getProviderById(claimed.targetId!);
          if (!current) throw new Error("找不到该服务商，可能已被删除");
          const live = { ...(current.modelConfigs ?? {}) };
          for (const { clientId, patch } of targets) {
            live[clientId] = { ...(live[clientId] ?? {}), ...patch };
          }
          resolvedModelConfigs = live;

          /**
           * The free-model audit, second time round.
           *
           * Every tool that writes modelConfigs now checks before it writes —
           * and this is the backstop for a proposal that predates that, or one
           * whose tool was bypassed. Scoped to `patches`, so it can only speak
           * about prices *this* proposal wrote: without the scope, every
           * approval touching one model of a provider that contains a free one
           * would fail on a price it never mentioned.
           */
          const findings = auditModelConfigs(live, {
            patches: Object.fromEntries(targets.map((t) => [t.clientId, t.patch])),
          });
          const blocking = findings.filter((f) => f.blocking);
          if (blocking.length > 0) {
            throw new Error(renderFindingsRefusal(blocking, findings));
          }
        }

        // `null` on the protocol list means "no protocols at all" — the same
        // thing the editor sends as `[]`. Normalised here so the database layer
        // keeps one shape.
        return updateProvider(claimed.targetId!, {
          ...rest,
          ...(keySecret ? { apiKey: keySecret } : {}),
          ...(resolvedModelConfigs !== undefined
            ? { modelConfigs: resolvedModelConfigs }
            : {}),
          ...(textSpecs !== undefined ? { textSpecs: textSpecs ?? [] } : {}),
        });
      });
      if (!updated) throw new Error("找不到该服务商，可能已被删除");
      if (secureKeyRef) await destroySecureKey(secureKeyRef, me.id);
      // Prices, context and thinking levels are all printed by the catalogue,
      // so a change here has to be visible there.
      await revalidateCatalog();
      const appliedFields = Object.keys(rest).concat(
        resolvedModelConfigs !== undefined ? ["modelConfigs"] : [],
        textSpecs !== undefined ? ["textSpecs"] : [],
      );
      await setAssistantActionStatus(
        me.id,
        id,
        "applied",
        `已更新服务商 ${updated.name}（${appliedFields.join(", ") || "无字段"}）`,
        "applied",
      );
      return NextResponse.json({ ok: true, data: { status: "applied", providerId: updated.id } });
    }

    if (claimed.kind === "local_plan.update") {
      if (!claimed.targetId) throw new Error("变更缺少目标其它服务商 id");
      const patch = payload as z.infer<typeof LocalPlanArgsSchema>;
      const updated = await withTransaction(async () => {
        const current = await getPlanById(claimed.targetId!);
        if (!current) throw new Error("找不到该其它服务商，可能已被删除");
        if (!isLocalPlan(current)) throw new Error("该记录不是其它服务商");

        let pool: PlanPoolEntry[] = current.pool ?? [];
        if (patch.modelParameters) {
          const updates = new Map(
            patch.modelParameters.map((change) => [change.entryId, change.parameters]),
          );
          const missing = [...updates.keys()].filter(
            (entryId) => !pool.some((entry) => entry.id === entryId),
          );
          if (missing.length > 0) {
            throw new Error(`模型池条目已不存在：${missing.join("、")}`);
          }
          pool = pool.map((entry) => {
            const next = updates.get(entry.id);
            if (!next) return entry;
            if (Object.keys(next).length === 0) {
              const { parameters: _drop, ...rest } = entry;
              void _drop;
              return rest;
            }
            return { ...entry, parameters: next };
          });
        }

        return updatePlan(claimed.targetId!, {
          ...(patch.localModel !== undefined ? { localModel: patch.localModel } : {}),
          ...(patch.localType !== undefined ? { localType: patch.localType } : {}),
          ...(patch.enabled !== undefined ? { enabled: patch.enabled } : {}),
          ...(patch.priority !== undefined ? { priority: patch.priority } : {}),
          ...(patch.modelParameters
            ? {
                pool: pool.map((entry) => ({
                  id: entry.id,
                  providerId: entry.providerId,
                  model: entry.model,
                  weight: entry.weight,
                  ...(entry.parameters ? { parameters: entry.parameters } : {}),
                })),
              }
            : {}),
        });
      });
      if (!updated) throw new Error("找不到该其它服务商，可能已被删除");
      await revalidateCatalog();
      await setAssistantActionStatus(
        me.id,
        id,
        "applied",
        `已更新其它服务商 ${updated.name}（${Object.keys(patch).join(", ") || "无字段"}）`,
        "applied",
      );
      return NextResponse.json({ ok: true, data: { status: "applied", planId: updated.id } });
    }

    if (claimed.kind === "provider.create") {
      const { apiKeyRef: _apiKeyRef, ...spec } = payload as z.infer<typeof ProviderCreateSchema>;
      void _apiKeyRef;
      const created = await createProvider({
        ...spec,
        textSpecs: spec.textSpecs ?? undefined,
        apiKey: keySecret!,
      });
      if (secureKeyRef) await destroySecureKey(secureKeyRef, me.id);
      await setAssistantActionStatus(
        me.id,
        id,
        "applied",
        `已新建服务商 ${created.name}（${Object.keys(spec).join(", ")}）`,
        "applied",
      );
      return NextResponse.json({ ok: true, data: { status: "applied", providerId: created.id } });
    }

    if (claimed.kind === "media_provider.update") {
      if (!claimed.targetId) throw new Error("变更缺少目标媒体服务商 id");
      const { apiKeyRef: _apiKeyRef, ...patch } = payload as z.infer<typeof MediaArgsSchema>;
      void _apiKeyRef;
      const updated = await updateMediaProvider(claimed.targetId, {
        ...(patch.baseUrl !== undefined ? { baseUrl: patch.baseUrl } : {}),
        ...(keySecret ? { apiKey: keySecret } : {}),
        ...(patch.enabled !== undefined ? { enabled: patch.enabled } : {}),
        ...(patch.models !== undefined ? { models: patch.models as never } : {}),
        ...(patch.specs !== undefined ? { specs: patch.specs as never } : {}),
      });
      if (!updated) throw new Error("找不到该媒体服务商，可能已被删除");
      if (secureKeyRef) await destroySecureKey(secureKeyRef, me.id);
      await setAssistantActionStatus(
        me.id,
        id,
        "applied",
        `已更新媒体服务商 ${updated.name}（${Object.keys(patch).join(", ") || "无字段"}）`,
        "applied",
      );
      return NextResponse.json({ ok: true, data: { status: "applied", providerId: updated.id } });
    }

    if (claimed.kind === "doc_pages.update") {
      // The page rules — a routable slug a reader can bookmark, and no two
      // pages sharing one — are checked by `checkProposal` above, on both sides
      // of this click. They used to live only here, which meant the assistant
      // could propose a set that failed the instant it was approved.
      const parsedPages = (payload as z.infer<typeof DocPagesArgsSchema>).docPages;
      await updateSettings({ docPages: parsedPages });
      await revalidateCatalog();
      await setAssistantActionStatus(
        me.id,
        claimed.id,
        "applied",
        `已更新自定义文档，共 ${parsedPages.length} 页`,
        "applied",
      );
      return NextResponse.json({ ok: true, data: { status: "applied", pages: parsedPages.length } });
    }

    if (claimed.kind === "media_provider.create") {
      const { apiKeyRef: _apiKeyRef, ...spec } = payload as z.infer<typeof MediaProviderCreateSchema>;
      void _apiKeyRef;
      const created = await createMediaProvider({
        name: spec.name,
        baseUrl: spec.baseUrl ?? "",
        apiKey: keySecret!,
        enabled: spec.enabled ?? true,
        priority: spec.priority ?? 1,
        models: spec.models as never,
        specs: spec.specs as never,
      });
      if (secureKeyRef) await destroySecureKey(secureKeyRef, me.id);
      await setAssistantActionStatus(
        me.id,
        id,
        "applied",
        `已新建媒体服务商 ${created.name}（${Object.keys(spec.models ?? {}).length} 个模型）`,
        "applied",
      );
      return NextResponse.json({ ok: true, data: { status: "applied", providerId: created.id } });
    }

    if (claimed.kind === "search_provider.update") {
      if (!claimed.targetId) throw new Error("变更缺少目标搜索服务商 id");
      const { apiKeyRef: _apiKeyRef, ...patch } = payload as z.infer<typeof SearchProviderArgsSchema>;
      void _apiKeyRef;
      const updated = await updateSearchProvider(claimed.targetId, {
        ...(patch.kind !== undefined ? { kind: patch.kind } : {}),
        ...(patch.baseUrl !== undefined ? { baseUrl: patch.baseUrl } : {}),
        ...(keySecret ? { apiKey: keySecret } : {}),
        ...(patch.enabled !== undefined ? { enabled: patch.enabled } : {}),
        ...(patch.priority !== undefined ? { priority: patch.priority } : {}),
        ...(patch.creditsPerCall !== undefined ? { creditsPerCall: patch.creditsPerCall } : {}),
        // `null` clears the spec and returns the row to its template; anything
        // else is a spec, already checked by `checkProposal` above.
        ...(patch.spec !== undefined ? { spec: patch.spec as never } : {}),
      });
      if (!updated) throw new Error("找不到该搜索服务商，可能已被删除");
      if (secureKeyRef) await destroySecureKey(secureKeyRef, me.id);
      await setAssistantActionStatus(
        me.id,
        id,
        "applied",
        `已更新搜索服务商 ${updated.name}（${Object.keys(patch).join(", ") || "无字段"}）`,
        "applied",
      );
      return NextResponse.json({ ok: true, data: { status: "applied", providerId: updated.id } });
    }

    if (claimed.kind === "search_provider.create") {
      const { apiKeyRef: _apiKeyRef, ...spec } = payload as z.infer<typeof SearchProviderCreateSchema>;
      void _apiKeyRef;
      const created = await createSearchProvider({
        name: spec.name,
        kind: spec.kind,
        baseUrl: spec.baseUrl ?? "",
        apiKey: keySecret ?? "",
        enabled: spec.enabled ?? true,
        priority: spec.priority ?? 1,
        creditsPerCall: spec.creditsPerCall ?? 1,
        ...(spec.spec !== undefined ? { spec: spec.spec as never } : {}),
      });
      if (secureKeyRef) await destroySecureKey(secureKeyRef, me.id);
      await setAssistantActionStatus(
        me.id,
        id,
        "applied",
        `已新建搜索服务商 ${created.name}`,
        "applied",
      );
      return NextResponse.json({ ok: true, data: { status: "applied", providerId: created.id } });
    }

    throw new Error(`未知的变更类型：${claimed.kind}`);
  } catch (err) {
    // `MediaProviderValidationError` computed a list of exactly what is wrong
    // with a configuration, and that list was being dropped on the floor: the
    // admin saw the class name, the model saw the class name, and the second
    // could only guess again. It is the part of the error anyone can act on.
    const message = describeApplyFailure(err);
    await setAssistantActionStatus(me.id, id, "failed", message, "applied");
    const status = err instanceof MediaProviderValidationError ? 400 : 422;
    return NextResponse.json(
      { ok: false, error: { code: "apply_failed", message } },
      { status },
    );
  }
}

export async function GET(
  _req: Request,
  context: { params: Promise<{ id: string }> },
): Promise<Response> {
  // Reading a diff is open to any signed-in user: a regular user's own pending
  // action is theirs to see. Only POST below is admin-gated.
  const me = await getCurrentUser();
  if (!me) {
    return NextResponse.json(
      { ok: false, error: { code: "unauthenticated", message: "Login required" } },
      { status: 401 },
    );
  }
  const { id } = await context.params;
  const action = await getAssistantAction(me.id, id);
  if (!action) {
    return NextResponse.json(
      { ok: false, error: { code: "not_found", message: "变更不存在" } },
      { status: 404 },
    );
  }
  return NextResponse.json({ ok: true, data: { action } });
}
