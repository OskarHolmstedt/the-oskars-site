/**
 * @file Owns where curated collection trophies come from: Supabase's live
 * copy, this browser's cached copy of it, or the generated bundle. The entry
 * loader awaits window.resolveCollectionTrophies() before
 * src/domain/trophies.js applies the rows, so every trophy page renders from
 * the newest copy it can get within the request timeouts.
 *
 * A cached copy costs one small revision read (public.collection_trophy_revision)
 * while it is current; a changed revision downloads the whole set once
 * (public.read_collection_trophies()) and caches it. Without a Supabase
 * configuration, offline, after a timeout, or before the migration is applied,
 * the last cached copy or else the bundle is used.
 */
(function () {
  const CACHE_KEY = "oskars-collection-trophies:v1";
  const REVISION_TIMEOUT_MS = 1500;
  const SNAPSHOT_TIMEOUT_MS = 5000;

  /** @typedef {{revision: number, trophies: CollectionTrophyRow[]}} CollectionTrophySnapshot */

  /** @param {unknown} value @returns {value is CollectionTrophySnapshot} */
  function isSnapshot(value) {
    let snapshot = /** @type {any} */ (value);
    return (
      Boolean(snapshot) &&
      Number.isFinite(snapshot.revision) &&
      Array.isArray(snapshot.trophies)
    );
  }

  /** @returns {CollectionTrophySnapshot|null} */
  function readCache() {
    try {
      let cached = JSON.parse(localStorage.getItem(CACHE_KEY) || "null");
      return isSnapshot(cached) ? cached : null;
    } catch {
      return null;
    }
  }

  /** @param {CollectionTrophySnapshot} snapshot */
  function writeCache(snapshot) {
    try {
      localStorage.setItem(CACHE_KEY, JSON.stringify(snapshot));
    } catch {
      // A full or unavailable store only costs the next load a download.
    }
  }

  /**
   * Reads a public PostgREST path with the anon key, aborting after timeoutMs.
   * @param {string} path Path under the project URL.
   * @param {number} timeoutMs Time limit for the whole request.
   * @param {RequestInit} [init] Method and body.
   * @returns {Promise<any>} The parsed JSON body.
   */
  async function readPublic(path, timeoutMs, init = {}) {
    // liveTrophies() reads only after oskarsSupabaseConfigured() confirmed it.
    let config = /** @type {OskarsSupabaseConfig} */ (
      window.OSKARS_SUPABASE_CONFIG
    );
    let controller = new AbortController();
    let timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      let response = await fetch(`${config.url.replace(/\/$/, "")}/${path}`, {
        ...init,
        signal: controller.signal,
        headers: {
          apikey: config.anonKey,
          Authorization: `Bearer ${config.anonKey}`,
          "Content-Type": "application/json",
        },
      });
      if (!response.ok)
        throw new Error(`Trophy read failed with status ${response.status}`);
      return await response.json();
    } finally {
      clearTimeout(timer);
    }
  }

  /** @returns {Promise<CollectionTrophyRow[]|null>} Live or cached rows, or null to use the bundle. */
  async function liveTrophies() {
    if (!window.oskarsSupabaseConfigured?.()) return null;
    let cached = readCache();
    if (cached) {
      try {
        let rows = await readPublic(
          "rest/v1/collection_trophy_revision?select=revision",
          REVISION_TIMEOUT_MS,
        );
        if (rows?.[0]?.revision === cached.revision) return cached.trophies;
      } catch {
        return cached.trophies;
      }
    }
    try {
      let snapshot = await readPublic(
        "rest/v1/rpc/read_collection_trophies",
        SNAPSHOT_TIMEOUT_MS,
        { method: "POST", body: "{}" },
      );
      if (isSnapshot(snapshot)) {
        writeCache(snapshot);
        return snapshot.trophies;
      }
    } catch {
      // Fall through to the cached copy or the bundle.
    }
    return cached?.trophies || null;
  }

  /** @type {Promise<void>|null} */
  let resolving = null;

  /**
   * Resolves the curated trophy rows for this page: live or cached rows become
   * window.LIVE_COLLECTION_TROPHIES; otherwise the generated bundle is loaded.
   * @param {() => Promise<void>} loadBundle Loads src/generated/bundled-collection-trophies.js.
   * @returns {Promise<void>} Resolves once rows are available to src/domain/trophies.js.
   */
  window.resolveCollectionTrophies = function (loadBundle) {
    resolving ||= liveTrophies().then((rows) => {
      if (rows) window.LIVE_COLLECTION_TROPHIES = rows;
      else return loadBundle();
    });
    return resolving;
  };
})();
