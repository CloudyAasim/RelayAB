"use client";

/**
 * Site icon editor, inside 系统设置 → 站点信息.
 *
 * Two roles: the app icon drawn in the UI, and the favicons a browser tab
 * picks from. Files are read in the browser as base64 data URLs and stored in
 * the settings row, so there is no upload directory to configure and SVG keeps
 * working as a vector image (`image/svg+xml`) rather than being rasterised.
 *
 * Several favicons can be present at once: browsers differ in which format
 * they accept, so the list order is the priority — the first entry is offered
 * first in `<link rel="icon">` and the last is the fallback.
 */
import { useRef, useState } from "react";
import { Button } from "@/components/ui/Button";
import { useT } from "@/components/i18n/I18nProvider";
import { useSettingsSave } from "@/components/admin/useSettingsSave";
import type { SiteIcon } from "@/lib/db/settings";
import { ArrowDown, ArrowUp, Trash2, Upload } from "lucide-react";

const MAX_ICON_BYTES = 300_000;

const ALLOWED_TYPES = [
  "image/svg+xml",
  "image/png",
  "image/x-icon",
  "image/vnd.microsoft.icon",
  "image/jpeg",
  "image/webp",
  "image/gif",
];

const MIME_BY_EXT: Record<string, string> = {
  svg: "image/svg+xml",
  png: "image/png",
  ico: "image/x-icon",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  webp: "image/webp",
  gif: "image/gif",
};

function iconTypeOf(file: File): string | null {
  if (ALLOWED_TYPES.includes(file.type)) return file.type;
  const ext = file.name.toLowerCase().split(".").pop() ?? "";
  return MIME_BY_EXT[ext] ?? null;
}

function newIconId(): string {
  const raw =
    typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
      ? crypto.randomUUID()
      : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
  return raw.replace(/[^A-Za-z0-9_-]/g, "").slice(0, 48) || `icon-${Date.now()}`;
}

function readDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result ?? ""));
    reader.onerror = () => reject(reader.error ?? new Error("read failed"));
    reader.readAsDataURL(file);
  });
}

/** Re-number one kind's icons so priority equals their displayed order. */
function reindex(icons: SiteIcon[], kind: SiteIcon["kind"]): SiteIcon[] {
  const ordered = icons
    .filter((icon) => icon.kind === kind)
    .sort((a, b) => a.priority - b.priority)
    .map((icon, index) => ({ ...icon, priority: index }));
  const others = icons.filter((icon) => icon.kind !== kind);
  return [...others, ...ordered];
}

export function SiteIconsForm({ initial }: { initial: SiteIcon[] }) {
  const t = useT();
  const { save, busy, message } = useSettingsSave();
  const [icons, setIcons] = useState<SiteIcon[]>(initial);
  const [error, setError] = useState<string | null>(null);
  const appInputRef = useRef<HTMLInputElement | null>(null);
  const faviconInputRef = useRef<HTMLInputElement | null>(null);
  const fileRefs = { app: appInputRef, favicon: faviconInputRef };

  const listOf = (kind: SiteIcon["kind"]) =>
    icons.filter((icon) => icon.kind === kind).sort((a, b) => a.priority - b.priority);

  async function addFiles(kind: SiteIcon["kind"], files: FileList | null) {
    if (!files || files.length === 0) return;
    setError(null);
    const next = [...icons];
    for (const file of Array.from(files)) {
      if (file.size > MAX_ICON_BYTES) {
        setError(t("admin.docsSettings.icons.tooLarge", { name: file.name }));
        continue;
      }
      const type = iconTypeOf(file);
      if (!type) {
        setError(t("admin.docsSettings.icons.badType", { name: file.name }));
        continue;
      }
      try {
        const dataUrl = await readDataUrl(file);
        const comma = dataUrl.indexOf(",");
        const base64 = comma >= 0 ? dataUrl.slice(comma + 1) : "";
        if (!base64) {
          setError(t("admin.docsSettings.icons.badType", { name: file.name }));
          continue;
        }
        const sameKind = next.filter((icon) => icon.kind === kind);
        const priority = sameKind.reduce((max, icon) => Math.max(max, icon.priority), -1) + 1;
        next.push({
          id: newIconId(),
          kind,
          type,
          data: `data:${type};base64,${base64}`,
          ...(type === "image/svg+xml" ? { sizes: "any" } : {}),
          label: file.name,
          priority,
        });
      } catch {
        setError(t("admin.docsSettings.icons.badType", { name: file.name }));
      }
    }
    setIcons(reindex(next, kind));
  }

  function move(kind: SiteIcon["kind"], id: string, direction: -1 | 1) {
    const ordered = listOf(kind);
    const at = ordered.findIndex((icon) => icon.id === id);
    const to = at + direction;
    if (at < 0 || to < 0 || to >= ordered.length) return;
    const swapped = [...ordered];
    [swapped[at], swapped[to]] = [swapped[to], swapped[at]];
    setIcons([
      ...icons.filter((icon) => icon.kind !== kind),
      ...swapped.map((icon, index) => ({ ...icon, priority: index })),
    ]);
  }

  function remove(kind: SiteIcon["kind"], id: string) {
    setIcons(reindex(icons.filter((icon) => icon.id !== id), kind));
  }

  function normalized(): SiteIcon[] {
    const order = (kind: SiteIcon["kind"]) =>
      listOf(kind).map((icon, index) => ({ ...icon, priority: index }));
    return [...order("app"), ...order("favicon")];
  }

  return (
    <div className="mt-5 space-y-4 border-t border-border pt-4">
      <div>
        <p className="text-sm font-medium text-foreground">
          {t("admin.docsSettings.icons.title")}
        </p>
        <p className="mt-0.5 text-xs text-muted-foreground">
          {t("admin.docsSettings.icons.desc")}
        </p>
      </div>

      {(["app", "favicon"] as const).map((kind) => {
        const list = listOf(kind);
        return (
          <div key={kind} className="space-y-2 rounded-md border border-border p-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <p className="text-sm font-medium text-foreground">
                  {t(
                    kind === "app"
                      ? "admin.docsSettings.icons.appKind"
                      : "admin.docsSettings.icons.faviconKind",
                  )}
                </p>
                <p className="text-xs text-muted-foreground">
                  {t(
                    kind === "app"
                      ? "admin.docsSettings.icons.appHint"
                      : "admin.docsSettings.icons.faviconHint",
                  )}
                </p>
              </div>
              <div>
                <input
                  ref={fileRefs[kind]}
                  type="file"
                  accept=".svg,.png,.ico,.jpg,.jpeg,.webp,.gif,image/svg+xml,image/png,image/x-icon,image/jpeg,image/webp,image/gif"
                  multiple
                  className="hidden"
                  onChange={(e) => {
                    void addFiles(kind, e.target.files);
                    e.target.value = "";
                  }}
                />
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => fileRefs[kind].current?.click()}
                >
                  <Upload className="mr-1.5 h-3.5 w-3.5" />
                  {t("admin.docsSettings.icons.upload")}
                </Button>
              </div>
            </div>

            {list.length === 0 ? (
              <p className="text-xs text-muted-foreground">
                {t("admin.docsSettings.icons.empty")}
              </p>
            ) : (
              <ul className="space-y-2">
                {list.map((icon, index) => (
                  <li
                    key={icon.id}
                    className="flex items-center gap-3 rounded-md border border-border bg-muted/20 px-2.5 py-2"
                  >
                    <img
                      src={icon.data}
                      alt=""
                      className="h-8 w-8 shrink-0 rounded object-contain"
                    />
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-xs font-medium text-foreground">
                        {icon.label || `${icon.type} #${index + 1}`}
                      </p>
                      <p className="truncate text-xs text-muted-foreground">
                        {icon.type}
                        {icon.sizes ? ` · ${icon.sizes}` : ""}
                        {` · #${index + 1}`}
                      </p>
                    </div>
                    <div className="flex shrink-0 items-center gap-0.5">
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        disabled={index === 0}
                        title={t("admin.docsSettings.icons.up")}
                        aria-label={t("admin.docsSettings.icons.up")}
                        onClick={() => move(kind, icon.id, -1)}
                      >
                        <ArrowUp className="h-4 w-4" />
                      </Button>
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        disabled={index === list.length - 1}
                        title={t("admin.docsSettings.icons.down")}
                        aria-label={t("admin.docsSettings.icons.down")}
                        onClick={() => move(kind, icon.id, 1)}
                      >
                        <ArrowDown className="h-4 w-4" />
                      </Button>
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        title={t("admin.docsSettings.icons.remove")}
                        aria-label={t("admin.docsSettings.icons.remove")}
                        onClick={() => remove(kind, icon.id)}
                      >
                        <Trash2 className="h-4 w-4" />
                      </Button>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </div>
        );
      })}

      {error && <p className="text-xs text-destructive">{error}</p>}

      <div className="flex items-center gap-3">
        <Button
          type="button"
          onClick={() => save({ siteIcons: normalized() })}
          disabled={busy}
        >
          {busy ? t("admin.docsSettings.saving") : t("admin.docsSettings.save")}
        </Button>
        {message && (
          <span className={`text-sm ${message.ok ? "text-muted-foreground" : "text-destructive"}`}>
            {message.text}
          </span>
        )}
      </div>
    </div>
  );
}
