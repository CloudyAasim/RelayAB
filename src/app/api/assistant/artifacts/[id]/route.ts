/**
 * app/api/assistant/artifacts/[id]/route.ts
 *
 *   GET /api/assistant/artifacts/:id → the media, or a redirect to it
 *
 * The URL a conversation and the model both see is scoped to the signed-in
 * user, so an id copied out of one conversation cannot be replayed by another
 * account. Upstream links are redirected rather than proxied; downloads stream
 * the bytes through this owner-checked route.
 */
import { NextResponse } from "next/server";
import { defineRoute, fail, ok } from "@/lib/http/api";
import { getAssistantArtifact } from "@/lib/db/assistant-artifacts";

export const dynamic = "force-dynamic";

/** Only ever redirect to a real web URL. */
function isHttpUrl(value: string): boolean {
  try {
    const url = new URL(value);
    return url.protocol === "https:" || url.protocol === "http:";
  } catch {
    return false;
  }
}

/**
 * How big a linked file is, without downloading it. A refused HEAD falls
 * through to a ranged GET because presigned links may be signed for GET only.
 */
async function probeRemote(
  url: string,
): Promise<{ bytes: number | null; contentType: string | null }> {
  const head = await fetch(url, { method: "HEAD" }).catch(() => null);
  if (head?.ok) {
    const length = Number(head.headers.get("content-length") ?? NaN);
    return {
      bytes: Number.isFinite(length) && length > 0 ? length : null,
      contentType: head.headers.get("content-type"),
    };
  }

  const slice = await fetch(url, { headers: { range: "bytes=0-0" } }).catch(() => null);
  if (!slice?.ok) return { bytes: null, contentType: null };
  const contentType = slice.headers.get("content-type");
  const total = Number(
    slice.headers.get("content-range")?.split("/")[1] ??
      slice.headers.get("content-length") ??
      NaN,
  );
  void slice.body?.cancel();
  return { bytes: Number.isFinite(total) && total > 0 ? total : null, contentType };
}

export const GET = defineRoute({
  auth: "user",
  handler: async ({ req, params, user: me }) => {
    if (!me) return fail("unauthenticated", "Login required", 401);

    const artifact = await getAssistantArtifact(params.id, me.id);
    if (!artifact) {
      return fail("not_found", "产物不存在", 404);
    }

    // `?meta=1` reports what the file is without sending it.
    if (new URL(req.url).searchParams.get("meta") === "1") {
      if (artifact.bytes) {
        return ok({ bytes: artifact.bytes.byteLength, contentType: artifact.contentType });
      }
      if (!artifact.url || !isHttpUrl(artifact.url)) {
        return ok({ bytes: null, contentType: artifact.contentType });
      }
      const { bytes, contentType } = await probeRemote(artifact.url);
      return ok({
        bytes,
        // The stored type for a linked artefact is a placeholder; the upstream
        // knows better.
        contentType: contentType ?? artifact.contentType,
      });
    }

    // `?dl=1` means "hand it over as a file". A redirect would lose the
    // download attribute across origins, so only downloads are streamed.
    const wantsDownload = new URL(req.url).searchParams.get("dl") === "1";
    const filename = `${artifact.kind}-${artifact.id}`;

    if (artifact.url) {
      if (!isHttpUrl(artifact.url)) {
        return fail("bad_artifact", "产物地址不合法", 502);
      }
      if (!wantsDownload) return NextResponse.redirect(artifact.url, 302);

      const upstream = await fetch(artifact.url).catch(() => null);
      if (!upstream || !upstream.ok || !upstream.body) {
        return fail("upstream_unavailable", "源文件暂时取不到", 502);
      }
      return new Response(upstream.body, {
        status: 200,
        headers: {
          "Content-Type": upstream.headers.get("content-type") ?? artifact.contentType,
          "Content-Disposition": `attachment; filename="${filename}${extOf(upstream.headers.get("content-type"))}"`,
          "Cache-Control": "private, no-store",
        },
      });
    }

    if (!artifact.bytes || artifact.bytes.byteLength === 0) {
      return fail("no_content", "产物没有内容", 404);
    }

    return new Response(artifact.bytes as unknown as BodyInit, {
      status: 200,
      headers: {
        "Content-Type": artifact.contentType,
        "Content-Length": String(artifact.bytes.byteLength),
        ...(wantsDownload
          ? {
              "Content-Disposition": `attachment; filename="${filename}${extOf(artifact.contentType)}"`,
            }
          : {}),
        // Session-scoped: must never be cached by a shared cache.
        "Cache-Control": "private, max-age=3600",
      },
    });
  },
});

/** A filename needs an extension or some platforms will not treat it as a file. */
function extOf(contentType: string | null): string {
  if (!contentType) return "";
  const map: Record<string, string> = {
    "image/png": ".png",
    "image/jpeg": ".jpg",
    "image/jpg": ".jpg",
    "image/webp": ".webp",
    "image/gif": ".gif",
    "audio/mpeg": ".mp3",
    "audio/mp4": ".m4a",
    "audio/wav": ".wav",
    "video/mp4": ".mp4",
    "video/webm": ".webm",
  };
  return map[contentType.split(";")[0].trim().toLowerCase()] ?? "";
}