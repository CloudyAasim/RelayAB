/**
 * src/lib/db/settings.ts
 *
 * Admin-configurable application settings.
 *
 * Schema:
 *   TABLE settings → one row per setting (`key` is the PRIMARY KEY, `value` is
 *   TEXT NOT NULL). A key/value table means adding a setting later is a code
 *   change rather than a migration of a serialised blob.
 *
 * `AppSettings` stays a typed object at this boundary, so callers keep reading
 * `settings.publicUrl` and neither the admin UI nor `public-url.ts` needs to
 * know how the value is stored.
 *
 * A deliberate split runs through what is here. `publicUrl` and
 * `defaultContextLength` are *operational* — they change behaviour, so they
 * are typed and validated. `siteName`, `siteDescription` and `modelNotes` are
 * *presentation* — they only change what the docs page says. Keeping the two
 * apart is what stops a copy edit from silently becoming a routing change.
 *
 * The announcements used to be here as one Markdown string. They are rows in
 * their own table now (`lib/db/announcements.ts`), because a notice has a
 * lifetime and site copy does not: it starts mattering at one moment and stops
 * at another, and the settings table has no way to say either.
 */
import { getAll, getOne, run, withTransaction } from "./sqlite";

export interface AppSettings {
  /** Base URL clients use for the API (the standard endpoints). */
  publicUrl?: string;
  /**
   * Base URL of the control panel, when it is a different host.
   *
   * Stored rather than env-only so the split can be prepared from the admin
   * UI. Changing it moves every absolute link the panel produces (sign-in,
   * docs, sitemap), and because session cookies are host-scoped it also signs
   * everyone out of the old host — the field's hint says so.
   */
  consoleUrl?: string;
  /** Shown in the header of the user-facing docs. No effect on routing. */
  siteName?: string;
  /** One line under the site name. */
  siteDescription?: string;
  /** Where to send people with problems. */
  supportContact?: string;
  /**
   * Show the model catalogue on the *public* docs page, before sign-in.
   *
   * A relay that publishes its catalogue is normal, and the public docs are
   * where someone evaluating it looks first. But a self-hosted private relay
   * may not want its vendor list readable by anyone, so this is the operator's
   * call rather than a default.
   */
  publicCatalog?: boolean;
  /**
   * Whether web search is served at all.
   *
   * Absent means "yes": the feature existed before this switch did, and a
   * deployment that upgrades into it should keep working. `false` turns off
   * both `/v1/search` and the assistant's `web_search`, because they are the
   * same capability and an operator who turns it off means the vendor traffic,
   * not one of the two doors to it.
   */
  searchEnabled?: boolean;
  /**
   * Whole credits charged per search call. Absent falls through to
   * `SEARCH_CREDITS_PER_CALL`, then to 1.
   */
  searchCreditsPerCall?: number;
  /**
   * The service that answers when the caller did not name one.
   *
   * Absent means "nobody chose": the request is then answered by the only
   * service that can answer, or refused with the list when several can.
   *
   * It is a **deployment-level** setting, not a per-account one, and that is
   * the point. A client that speaks the other search APIs does not say which
   * engine it wants — there is no field for it — so the deployment has to
   * decide. And the decision has to be visible: a service nobody can see
   * answering is a service nobody can hold to account, especially when every
   * service carries its own price.
   *
   * The value is the row's **client-visible name** (`serviceId`), because that
   * is what a caller would name.
   */
  searchDefaultServiceId?: string;
  /**
   * Whether `/v1/realtime` is served at all.
   *
   * Absent means **off**. The gateway must not silently start answering
   * Realtime traffic because a provider has no upstream address; an operator
   * has to turn it on explicitly in the system settings.
   */
  realtimeEnabled?: boolean;
  /** Default Realtime model when a client connects without `?model=...`. */
  realtimeDefaultModel?: string;
  /** Default speech-to-text model for the gateway audio pipeline. */
  realtimeDefaultSttModel?: string;
  /** Default text-to-speech model for the gateway audio pipeline. */
  realtimeDefaultTtsModel?: string;
  /**
   * Per-model documentation overrides, keyed by client-visible model id.
   *
   * The *facts* — which models exist, their context window, their price —
   * are read live from the provider table and can never be edited here.
   * What an operator can set is the prose around them: a display name, a
   * note, whether to advertise the model at all, and which capability tag to
   * show. Overriding a fact from here would only put the docs at odds with
   * the gateway, so the type has no field for one.
   */
  modelNotes?: Record<string, ModelNote>;
  /**
   * Documentation the operator wrote, rendered *inside* the built-in chapters.
   *
   * Stored as a JSON blob under one key, like `modelNotes`: this is prose that
   * changes rarely, is read whole, and has no query shape. Splitting it into
   * rows would buy nothing and cost a table.
   *
   * Deliberately not a way to edit the built-in pages. Those are the pages
   * that describe the protocol, and a page that says something else about the
   * same subject is worse than a missing one. This is for the things only the
   * operator knows: their usage policy, their rate limits, which model to pick.
   */
  docPages?: DocPage[];
  /**
   * Operator-uploaded site icons, in two roles.
   *
   * `app` icons are the brand mark drawn in the UI (sidebar, landing page,
   * login); `favicon` icons are the browser-tab icons. Both are stored as
   * base64 data URLs so the settings row stays the one source of truth and a
   * deployment needs no writable upload directory. SVG is accepted and kept as
   * `image/svg+xml`, which is what makes a vector icon work without a
   * rasterising step.
   *
   * Several favicons may exist at once: browsers differ in which format they
   * pick, so the list is ordered by `priority` and rendered as consecutive
   * `<link rel="icon">` entries.
   */
  siteIcons?: SiteIcon[];
}

export interface SiteIcon {
  /** Stable id; also the URL segment of `/api/site-icons/<id>`. */
  id: string;
  /** Which role this icon fills. */
  kind: "app" | "favicon";
  /** MIME type the bytes are served with. */
  type: string;
  /** `data:<type>;base64,<bytes>`. */
  data: string;
  /** Optional `<link sizes>` hint, e.g. `any` or `32x32`. */
  sizes?: string;
  /** Original filename, shown in the admin list only. */
  label?: string;
  /** Ascending order; lower comes first. */
  priority: number;
}

export interface DocPage {
  /** Slug, unique across the pages. Also the anchor on the page. */
  id: string;
  title: string;
  /** Markdown. Rendered with the same audited path the rest of the docs use. */
  body: string;
  /**
   * Draft: written but not shown. The point of a draft is that the outline
   * does not change while it is being written, so a half-finished page never
   * appears in a reader's navigation.
   */
  hidden?: boolean;
  /** Sort order within the chapter; ties fall back to the title. */
  order?: number;
}

export interface ModelNote {
  /** Renames the model in the docs without renaming it on the wire. */
  displayName?: string;
  /** Short paragraph: when to pick this model, what it is good at. */
  note?: string;
  /** Capability label shown as a tag, e.g. "chat" / "vision" / "fast". */
  tags?: string[];
  /** Hide from the public list without disabling the model. */
  hidden?: boolean;
}

/** Row key in `settings`; mirrors the `AppSettings` field it backs. */
const PUBLIC_URL_KEY = "publicUrl";
const CONSOLE_URL_KEY = "consoleUrl";
const SITE_NAME_KEY = "siteName";
const SITE_DESCRIPTION_KEY = "siteDescription";
const SUPPORT_CONTACT_KEY = "supportContact";
const PUBLIC_CATALOG_KEY = "publicCatalog";
const SEARCH_ENABLED_KEY = "searchEnabled";
const SEARCH_CREDITS_PER_CALL_KEY = "searchCreditsPerCall";
const SEARCH_DEFAULT_SERVICE_ID_KEY = "searchDefaultServiceId";
const REALTIME_ENABLED_KEY = "realtimeEnabled";
const REALTIME_DEFAULT_MODEL_KEY = "realtimeDefaultModel";
const REALTIME_DEFAULT_STT_MODEL_KEY = "realtimeDefaultSttModel";
const REALTIME_DEFAULT_TTS_MODEL_KEY = "realtimeDefaultTtsModel";
const MODEL_NOTES_KEY = "modelNotes";
const DOC_PAGES_KEY = "docPages";
const SITE_ICONS_KEY = "siteIcons";

/** Every scalar key, so a read is one query rather than one per field. */
const SCALAR_KEYS = [
  PUBLIC_URL_KEY,
  CONSOLE_URL_KEY,
  SITE_NAME_KEY,
  SITE_DESCRIPTION_KEY,
  SUPPORT_CONTACT_KEY,
] as const;

function parseJson<T>(raw: string | undefined, fallback: T): T {
  if (!raw) return fallback;
  try {
    const parsed: unknown = JSON.parse(raw);
    return parsed && typeof parsed === "object" ? (parsed as T) : fallback;
  } catch {
    // A hand-edited or truncated row must not take the docs page down; the
    // operator's other settings still render.
    return fallback;
  }
}

/**
 * Read the stored settings.
 *
 * An unset setting is reported as `undefined`, never an empty string, so the
 * settings form and `public-url.ts` can use plain truthiness.
 */
export async function getSettings(): Promise<AppSettings> {
  const rows = getAll<{ key: string; value: string }>("SELECT key, value FROM settings");
  if (rows.length === 0) return {};

  const byKey = new Map(rows.map((r) => [r.key, r.value]));
  const out: AppSettings = {};
  for (const key of SCALAR_KEYS) {
    const value = byKey.get(key)?.trim();
    if (value) out[key] = value;
  }
  const notes = parseJson<Record<string, ModelNote> | undefined>(
    byKey.get(MODEL_NOTES_KEY),
    undefined,
  );
  if (notes && Object.keys(notes).length > 0) out.modelNotes = notes;

  const pages = parseJson<DocPage[] | undefined>(byKey.get(DOC_PAGES_KEY), undefined);
  if (pages && Array.isArray(pages) && pages.length > 0) out.docPages = pages;

  const icons = parseJson<SiteIcon[] | undefined>(byKey.get(SITE_ICONS_KEY), undefined);
  if (icons && Array.isArray(icons) && icons.length > 0) {
    // Rows written by hand or by an older build are tolerated: anything
    // without the fields the renderer needs is dropped rather than taking the
    // whole layout down.
    out.siteIcons = icons.filter(
      (icon): icon is SiteIcon =>
        Boolean(icon) &&
        typeof icon.id === "string" &&
        (icon.kind === "app" || icon.kind === "favicon") &&
        typeof icon.type === "string" &&
        typeof icon.data === "string" &&
        typeof icon.priority === "number",
    );
    if (out.siteIcons.length === 0) delete out.siteIcons;
  }

  // Stored as a string because the column is TEXT and everything else here is
  // a string; parsed into a boolean at the boundary so callers get a real one.
  const pub = byKey.get(PUBLIC_CATALOG_KEY)?.trim();
  if (pub === "true") out.publicCatalog = true;

  // Both search settings are stored as text like everything else here. Absence
  // keeps the default rather than inventing a value: `searchEnabled` absent
  // means on, and `searchCreditsPerCall` absent means "use the environment".
  const searchEnabled = byKey.get(SEARCH_ENABLED_KEY)?.trim();
  if (searchEnabled === "true") out.searchEnabled = true;
  if (searchEnabled === "false") out.searchEnabled = false;
  const rawPrice = byKey.get(SEARCH_CREDITS_PER_CALL_KEY)?.trim();
  const searchPrice = rawPrice ? Number(rawPrice) : NaN;
  if (Number.isInteger(searchPrice) && searchPrice >= 0) out.searchCreditsPerCall = searchPrice;

  // The default service, by its client-visible name. Absent means nobody
  // chose one — which is a different answer from "the empty string names
  // nothing", and the two must not be confused.
  const defaultService = byKey.get(SEARCH_DEFAULT_SERVICE_ID_KEY)?.trim();
  if (defaultService) out.searchDefaultServiceId = defaultService;

  // Realtime is opt-in. Only an explicit "true" turns it on; absent and
  // "false" both mean off.
  const realtimeEnabled = byKey.get(REALTIME_ENABLED_KEY)?.trim();
  if (realtimeEnabled === "true") out.realtimeEnabled = true;
  if (realtimeEnabled === "false") out.realtimeEnabled = false;
  for (const [key, field] of [
    [REALTIME_DEFAULT_MODEL_KEY, "realtimeDefaultModel"],
    [REALTIME_DEFAULT_STT_MODEL_KEY, "realtimeDefaultSttModel"],
    [REALTIME_DEFAULT_TTS_MODEL_KEY, "realtimeDefaultTtsModel"],
  ] as const) {
    const value = byKey.get(key)?.trim();
    if (value) out[field] = value;
  }

  return out;
}

/** Write only the keys present in `settings`, then return the merged result. */
export async function updateSettings(settings: Partial<AppSettings>): Promise<AppSettings> {
  return withTransaction(async () => {
    const write = (key: string, value: string): void => {
      run(
        `INSERT INTO settings (key, value) VALUES (?, ?)
         ON CONFLICT(key) DO UPDATE SET value = excluded.value`,
        [key, value],
      );
    };

    for (const key of SCALAR_KEYS) {
      const value = settings[key];
      if (value !== undefined) write(key, value.trim());
    }
    if (settings.publicCatalog !== undefined) {
      write(PUBLIC_CATALOG_KEY, settings.publicCatalog ? "true" : "false");
    }
    if (settings.searchEnabled !== undefined) {
      write(SEARCH_ENABLED_KEY, settings.searchEnabled ? "true" : "false");
    }
    if (settings.searchCreditsPerCall !== undefined) {
      // Validated by the admin route before it gets here; stored as text
      // because the column is TEXT and this is the only numeric setting.
      write(SEARCH_CREDITS_PER_CALL_KEY, String(Math.max(0, Math.trunc(settings.searchCreditsPerCall))));
    }
    if (settings.searchDefaultServiceId !== undefined) {
      const wanted = settings.searchDefaultServiceId.trim();
      if (wanted) write(SEARCH_DEFAULT_SERVICE_ID_KEY, wanted);
      // An empty string means "no default" — the setting has to go, because a
      // stored empty value would read as a service nobody has.
      else run("DELETE FROM settings WHERE key = ?", [SEARCH_DEFAULT_SERVICE_ID_KEY]);
    }
    if (settings.realtimeEnabled !== undefined) {
      write(REALTIME_ENABLED_KEY, settings.realtimeEnabled ? "true" : "false");
    }
    for (const [key, field] of [
      [REALTIME_DEFAULT_MODEL_KEY, "realtimeDefaultModel"],
      [REALTIME_DEFAULT_STT_MODEL_KEY, "realtimeDefaultSttModel"],
      [REALTIME_DEFAULT_TTS_MODEL_KEY, "realtimeDefaultTtsModel"],
    ] as const) {
      const value = settings[field];
      if (value === undefined) continue;
      const trimmed = value.trim();
      if (trimmed) write(key, trimmed);
      // Empty clears the default rather than storing a blank id.
      else run("DELETE FROM settings WHERE key = ?", [key]);
    }
    if (settings.modelNotes !== undefined) {
      const notes = settings.modelNotes ?? {};
      if (Object.keys(notes).length === 0) {
        // Storing "{}" forever means the row can never be distinguished from a
        // real (empty) configuration; drop it instead.
        run("DELETE FROM settings WHERE key = ?", [MODEL_NOTES_KEY]);
      } else {
        write(MODEL_NOTES_KEY, JSON.stringify(notes));
      }
    }
    if (settings.docPages !== undefined) {
      const pages = settings.docPages ?? [];
      if (pages.length === 0) {
        // Same reasoning as modelNotes: an empty array and an absent row are
        // different facts, and storing "[]" would lose that.
        run("DELETE FROM settings WHERE key = ?", [DOC_PAGES_KEY]);
      } else {
        write(DOC_PAGES_KEY, JSON.stringify(pages));
      }
    }
    if (settings.siteIcons !== undefined) {
      const icons = settings.siteIcons ?? [];
      if (icons.length === 0) {
        run("DELETE FROM settings WHERE key = ?", [SITE_ICONS_KEY]);
      } else {
        write(SITE_ICONS_KEY, JSON.stringify(icons));
      }
    }
    return getSettings();
  });
}
