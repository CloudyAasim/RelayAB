/**
 * src/lib/public-url.ts
 *
 * Request-aware resolution of the deployment's public base URL.
 *
 * Resolution order:
 *   1. Database settings (admin configurable) - highest priority
 *   2. RELAY_PUBLIC_URL - explicit override (recommended on self-hosted)
 *   3. VERCEL_URL - legacy Vercel fallback, still honoured so a rollback to
 *      the old deployment keeps producing correct links without a code change
 *   4. request headers - x-forwarded-proto + x-forwarded-host
 *   5. http://localhost:3000 - last-resort local default
 *
 * On a self-hosted box behind nginx, step 4 is what makes the app work with
 * zero configuration — but it is an *implicit* dependency: if the proxy ever
 * stops forwarding `X-Forwarded-Proto` / `X-Forwarded-Host`, every page here
 * silently advertises http://127.0.0.1:3000. Set RELAY_PUBLIC_URL so a proxy
 * misconfiguration cannot turn into a user-visible wrong address.
 *
 * Server-only: imports `next/headers`. Never call from a client component.
 */
import { headers } from "next/headers";
import {
  getConsoleUrl as getConfigConsoleUrl,
  getPublicUrl as getConfigPublicUrl,
} from "./config";

// Cache the settings URL to avoid repeated Redis calls
let cachedSettingsUrl: string | null = null;
let settingsCacheTime = 0;
const SETTINGS_CACHE_TTL = 60000; // 1 minute

/**
 * Get public URL from database settings (admin configurable).
 * This is cached for performance.
 */
async function getSettingsPublicUrl(): Promise<string | null> {
  try {
    // Check cache first
    if (cachedSettingsUrl !== null && Date.now() - settingsCacheTime < SETTINGS_CACHE_TTL) {
      return cachedSettingsUrl;
    }
    
    const { getSettings } = await import("./db/settings");
    const settings = await getSettings();
    
    if (settings.publicUrl) {
      cachedSettingsUrl = settings.publicUrl;
      settingsCacheTime = Date.now();
      return settings.publicUrl;
    }
    
    cachedSettingsUrl = null;
    return null;
  } catch {
    return null;
  }
}

/**
 * Get public URL from config without throwing.
 * Returns a fallback value if config is not available.
 */
function getPublicUrlSafe(): string {
  try {
    return getConfigPublicUrl();
  } catch {
    return "http://localhost:3000";
  }
}

/** True when an explicit override or VERCEL_URL already answered the question. */
function envProvidedUrl(): boolean {
  try {
    const cfg = getPublicUrlSafe();
    return cfg !== "http://localhost:3000";
  } catch {
    return false;
  }
}

/**
 * Resolve the public base URL for the current request.
 *
 * Resolution order:
 *   1. Database settings (admin configurable)
 *   2. RELAY_PUBLIC_URL environment variable
 *   3. Vercel automatic URL
 *   4. Request headers
 *   5. localhost fallback
 */
export async function resolvePublicUrl(): Promise<string> {
  // Priority 1: Check database settings (admin configurable)
  const settingsUrl = await getSettingsPublicUrl();
  if (settingsUrl) {
    return settingsUrl.replace(/\/+$/, "");
  }

  // Priority 2: Check environment variable
  if (envProvidedUrl()) {
    try {
      return getConfigPublicUrl();
    } catch {
      // Fall through to header-based resolution
    }
  }

  // Priority 3 & 4: Try request headers
  try {
    const h = await headers();

    const host =
      h.get("x-forwarded-host")?.split(",")[0]?.trim() ||
      h.get("host")?.trim();

    if (host) {
      const proto =
        h.get("x-forwarded-proto")?.split(",")[0]?.trim() ||
        (host.startsWith("localhost") || host.startsWith("127.0.0.1")
          ? "http"
          : "https");
      return `${proto}://${host}`.replace(/\/+$/, "");
    }
  } catch {
    // Outside a request scope (e.g. build-time prerender) — fall through.
  }

  // Priority 5: Fallback to config or localhost
  return getPublicUrlSafe();
}

/**
 * `resolvePublicUrl()` plus a path, e.g. the OpenAI-compatible base URL.
 */
export async function resolvePublicPath(path: string): Promise<string> {
  const base = await resolvePublicUrl();
  if (!path.startsWith("/")) path = `/${path}`;
  return `${base}${path}`;
}

/**
 * Resolve the base URL of the control panel.
 *
 * Only `RELAY_CONSOLE_URL` can separate the two: the database `publicUrl`
 * setting is the API address users paste into clients, and defaulting the
 * console to it would move the console back to the API host the moment an
 * admin edited that setting. So the order here is env-only, then whatever
 * `resolvePublicUrl()` decides — which keeps single-host deployments exact.
 */
export async function resolveConsoleUrl(): Promise<string> {
  // The database wins so the split can be prepared from the admin UI; the env
  // variable stays the fallback for deployments that configure it at deploy
  // time, and the API base is the last resort so a single-host setup is exact.
  try {
    const settings = await getSettingsConsoleUrl();
    if (settings) return settings;
  } catch {
    /* database not ready */
  }
  try {
    return getConfigConsoleUrl();
  } catch {
    return resolvePublicUrl();
  }
}

let cachedConsoleUrl: string | null = null;
let consoleCacheTime = 0;

async function getSettingsConsoleUrl(): Promise<string | null> {
  if (cachedConsoleUrl !== null && Date.now() - consoleCacheTime < SETTINGS_CACHE_TTL) {
    return cachedConsoleUrl;
  }
  const { getSettings } = await import("./db/settings");
  const settings = await getSettings();
  const value = settings.consoleUrl?.replace(/\/+$/, "") ?? null;
  cachedConsoleUrl = value;
  consoleCacheTime = Date.now();
  return value;
}

/** `resolveConsoleUrl()` plus a path, e.g. the sign-in page. */
export async function resolveConsolePath(path: string): Promise<string> {
  const base = await resolveConsoleUrl();
  if (!path.startsWith("/")) path = `/${path}`;
  return `${base}${path}`;
}
