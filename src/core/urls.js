/**
 * @file Builds relative detail and comparison URLs while centralizing query
 * encoding and typed comparison-target serialization.
 */

/**
 * Builds a film detail URL.
 * @param {string} filmId Canonical film id.
 * @returns {string} Relative film URL.
 */
window.filmPageUrl = function (filmId) {
  return `film.html?id=${encodeURIComponent(String(filmId || ""))}`;
};

/**
 * Builds a preview URL for a film known only to the shared archive (no
 * local film id yet).
 * @param {string} tmdbId TMDB id.
 * @returns {string} Relative film preview URL.
 */
window.sharedFilmPreviewUrl = function (tmdbId) {
  return `film.html?tmdb=${encodeURIComponent(String(tmdbId || ""))}`;
};

/**
 * Builds a public user profile URL.
 * @param {string} slug Public user profile slug.
 * @returns {string} Relative user profile URL.
 */
window.userPageUrl = function (slug) {
  return `user.html?u=${encodeURIComponent(String(slug || ""))}`;
};

/** Retries an idempotent request after transient network, 429, or 5xx failures with bounded exponential backoff. @template T @param {() => Promise<T>} operation Request to retry. @param {{maxAttempts?: number, baseDelayMs?: number, maxDelayMs?: number, jitter?: number, sleep?: (duration: number) => Promise<void>, random?: () => number, shouldRetry?: (error: any) => boolean}} [options] Retry controls. @returns {Promise<T>} The first successful result. */
window.withRetry = async function (operation, options = {}) {
  let maxAttempts = Math.max(1, Math.floor(Number(options.maxAttempts) || 3));
  let baseDelayMs = Math.max(0, Number(options.baseDelayMs) || 250);
  let maxDelayMs = Math.max(baseDelayMs, Number(options.maxDelayMs) || 4000);
  let jitter = Math.max(0, Number(options.jitter) || 0.25);
  let sleep =
    options.sleep ||
    ((duration) => new Promise((resolve) => setTimeout(resolve, duration)));
  let random = options.random || Math.random;
  let shouldRetry =
    options.shouldRetry ||
    ((error) => {
      let status = Number(
        error?.status || error?.statusCode || error?.response?.status,
      );
      return (
        error?.name === "AbortError" ||
        error instanceof TypeError ||
        error?.code === "ECONNRESET" ||
        error?.code === "ETIMEDOUT" ||
        status === 429 ||
        (status >= 500 && status <= 599)
      );
    });

  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    try {
      return await operation();
    } catch (error) {
      if (attempt + 1 >= maxAttempts || !shouldRetry(error)) throw error;
      let exponentialDelay = Math.min(baseDelayMs * 2 ** attempt, maxDelayMs);
      await sleep(
        Math.min(maxDelayMs, exponentialDelay * (1 + random() * jitter)),
      );
    }
  }
  throw new Error("Retry operation completed without a result.");
};

/**
 * Builds a period- or year-ranking URL.
 * @param {string} [type] Period type: 'years'|'decades'|'centuries'|'allTime' (or singular).
 * @param {string|number} [key] Period key.
 * @param {string} [category] Category: 'watched' or 'watchlist'.
 * @param {string} [tier] Optional exact tier filter for watchlist.
 * @returns {string} Relative ranking URL.
 */
window.periodRankingPageUrl = function (
  type = "year",
  key = "",
  category = "watched",
  tier = "",
) {
  let pageType = window.periodPageType?.(type) || type;
  let base;
  if (pageType === "alltime") {
    base = "rank-year.html?type=alltime";
  } else if (pageType === "year") {
    base = `rank-year.html?year=${encodeURIComponent(String(key ?? ""))}`;
  } else {
    base = `rank-year.html?type=${encodeURIComponent(pageType)}&key=${encodeURIComponent(String(key ?? ""))}`;
  }
  if (category && category !== "watched") {
    base += `&category=${encodeURIComponent(category)}`;
  }
  if (tier) {
    base += `&tier=${encodeURIComponent(tier)}`;
  }
  return base;
};

/**
 * Builds the dedicated year-ranking workflow URL.
 * @param {string|number} year Release year.
 * @param {string} [category] Category: 'watched' or 'watchlist'.
 * @param {string} [tier] Optional exact tier filter for watchlist.
 * @returns {string} Relative year-ranking URL.
 */
window.yearRankingPageUrl = function (year, category = "watched", tier = "") {
  let str = String(year ?? "").trim();
  if (str.toLowerCase() === "alltime") {
    return window.periodRankingPageUrl("alltime", "alltime", category, tier);
  }
  if (/^\d{4}s$/.test(str)) {
    return window.periodRankingPageUrl("decade", str, category, tier);
  }
  if (/^\d{1,2}C$/i.test(str)) {
    return window.periodRankingPageUrl("century", str, category, tier);
  }
  return window.periodRankingPageUrl("year", str, category, tier);
};

/**
 * Builds a link to the watchlist year editor, optionally opening an exact tier.
 * @param {number|string} year
 * @param {string} [tier]
 * @returns {string}
 */
window.watchlistYearOrderUrl = function (year, tier = "") {
  return window.yearRankingPageUrl(year, "watchlist", tier);
};

/**
 * Builds the dedicated annual-awards workflow URL.
 * @param {string|number} year Release year.
 * @returns {string} Relative annual-awards URL.
 */
window.yearAwardsPageUrl = function (year) {
  return `awards-year.html?year=${encodeURIComponent(String(year || ""))}`;
};

/** Returns the shared ceremony editor URL for an annual or broader period. @param {string} type Period type. @param {string} key Period key. @returns {string} Editor URL. */
window.awardsPageUrl = function (type, key) {
  if (type === "year" || type === "years") return window.yearAwardsPageUrl(key);
  let urlType =
    { decades: "decade", centuries: "century", allTime: "alltime" }[type] ||
    type;
  return `awards-year.html?type=${encodeURIComponent(urlType)}&key=${encodeURIComponent(key)}`;
};

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Reports whether a value is a real database uuid (a `people.id`,
 * `films.id`, ...) rather than a legacy name-derived slug.
 * @param {*} value
 * @returns {boolean}
 */
window.isUuid = function (value) {
  return UUID_PATTERN.test(String(value || ""));
};

/**
 * Builds a person detail URL keyed by the real `people.id` (issue #633)
 * wherever it's known. Accepts a person record, a `people.id`, or a
 * legacy name slug; a slug is translated through the loaded people index
 * when that person has a single unambiguous database row, and otherwise
 * kept as-is - person.html still resolves slugs, redirecting them to the
 * uuid form.
 * @param {string|{id: string, supabasePersonId?: string|null}} personOrId
 * @returns {string} Relative person URL.
 */
window.personPageUrl = function (personOrId) {
  let key = String(
    (personOrId && typeof personOrId === "object"
      ? personOrId.supabasePersonId || personOrId.id
      : personOrId) || "",
  );
  if (key && !window.isUuid(key))
    key = window.state?.peopleById?.[key]?.supabasePersonId || key;
  return `person.html?id=${encodeURIComponent(key)}`;
};

/**
 * Builds a credit-subject detail URL.
 * @param {string} subjectId Canonical credit-subject id.
 * @returns {string} Relative subject URL.
 */
window.subjectPageUrl = function (subjectId) {
  return `subject.html?id=${encodeURIComponent(String(subjectId || ""))}`;
};

/**
 * Builds an award-category detail URL.
 * @param {string} category Canonical category name.
 * @returns {string} Relative category URL.
 */
window.categoryPageUrl = function (category) {
  return `category.html?name=${encodeURIComponent(String(category || ""))}`;
};

/**
 * Builds a tag detail URL.
 * @param {string} tag Tag name.
 * @returns {string} Relative tag URL.
 */
window.tagPageUrl = function (tag) {
  return `tag.html?name=${encodeURIComponent(String(tag || ""))}`;
};

/**
 * Builds a catalog tag detail URL (issue #797).
 * @param {string} tag Catalog tag name.
 * @returns {string} Relative tag URL that resolves the shared catalog tag.
 */
window.catalogTagPageUrl = function (tag) {
  return `${window.tagPageUrl(tag)}&catalog=1`;
};

/**
 * Maps an internal period collection name to its URL type.
 * @param {string} type Internal period type.
 * @returns {string} URL-facing period type.
 */
window.periodPageType = function (type) {
  return (
    {
      years: "year",
      decades: "decade",
      centuries: "century",
      allTime: "alltime",
    }[type] || type
  );
};

/**
 * Builds a period detail URL.
 * @param {string} type Internal or URL-facing period type.
 * @param {string|number} key Period key.
 * @returns {string} Relative period URL.
 */
window.periodPageUrl = function (type, key) {
  let pageType = window.periodPageType(type);
  let pageKey = pageType === "alltime" ? "alltime" : String(key || "");
  return `period.html?type=${encodeURIComponent(pageType)}&key=${encodeURIComponent(pageKey)}`;
};

/**
 * Builds a franchise detail URL.
 * @param {string} id Canonical franchise id.
 * @returns {string} Relative franchise URL.
 */
window.franchisePageUrl = function (id) {
  return `franchise.html?id=${encodeURIComponent(id)}`;
};

/**
 * Builds a project detail URL.
 * @param {string} id Project id.
 * @returns {string} Relative project URL.
 */
window.projectPageUrl = function (id) {
  return `project.html?id=${encodeURIComponent(String(id || ""))}`;
};

/**
 * Builds a bare collection's detail URL (issue #449).
 * @param {string} id Collection id.
 * @returns {string} Relative collection URL.
 */
window.collectionPageUrl = function (id) {
  return `collection.html?id=${encodeURIComponent(String(id || ""))}`;
};

/**
 * Builds a local-rank merge-tool URL (issue #165).
 * @param {'franchises'|'people'|'tags'} type Collection kind.
 * @param {string} id Collection entity id (a tag's name for `tags`).
 * @param {string} [returnUrl] Where to send the user back when done.
 * @returns {string} Relative local-rank merge tool URL.
 */
window.localRankMergePageUrl = function (type, id, returnUrl) {
  let parts = [
    `type=${encodeURIComponent(type)}`,
    `id=${encodeURIComponent(String(id || ""))}`,
  ];
  if (returnUrl) parts.push(`returnUrl=${encodeURIComponent(returnUrl)}`);
  return `local-rank-merge.html?${parts.join("&")}`;
};

/**
 * Builds a legacy film-only comparison URL.
 * @param {string|string[]} [filmIds] Film ids to compare.
 * @returns {string} Relative comparison URL.
 */
window.comparePageUrl = function (filmIds = []) {
  let ids = Array.isArray(filmIds) ? filmIds : [filmIds];
  let value = ids
    .map((id) => String(id || "").trim())
    .filter(Boolean)
    .join(",");
  return value
    ? `compare.html?films=${encodeURIComponent(value)}`
    : "compare.html";
};

/**
 * Builds a stable equality key for a typed comparison target.
 * @param {CompareTargetReference|null} target Typed target reference.
 * @returns {string} Unencoded `type:id` key, or an empty string.
 */
window.compareTargetKey = function (target) {
  let type = String(target?.type || "").trim();
  let id = String(target?.id || "").trim();
  return type && id ? `${type}:${id}` : "";
};

/**
 * Encodes a typed comparison target for a query value.
 * @param {CompareTargetReference|null} target Typed target reference.
 * @returns {string} Encoded `type:id` value, or an empty string.
 */
window.encodeCompareTarget = function (target) {
  let type = String(target?.type || "").trim();
  let id = String(target?.id || "").trim();
  return type && id
    ? `${encodeURIComponent(type)}:${encodeURIComponent(id)}`
    : "";
};

/**
 * Decodes a typed comparison-target query value.
 * @param {string} value Encoded `type:id` value.
 * @returns {CompareTargetReference|null} Typed target reference, or null when invalid.
 */
window.decodeCompareTarget = function (value) {
  try {
    let text = String(value || "").trim();
    let separator = text.indexOf(":");
    if (separator <= 0) return null;
    let type = decodeURIComponent(text.slice(0, separator)).trim();
    let id = decodeURIComponent(text.slice(separator + 1)).trim();
    return type && id
      ? { type: /** @type {CompareTargetReference['type']} */ (type), id }
      : null;
  } catch {
    return null;
  }
};

/**
 * Builds a typed-target comparison URL.
 * @param {CompareTargetReference[]|CompareTargetReference} [targets] Target references to compare.
 * @returns {string} Relative comparison URL.
 */
window.compareTargetsPageUrl = function (targets = []) {
  let list = Array.isArray(targets) ? targets : [targets];
  let encoded = list.map(window.encodeCompareTarget).filter(Boolean);
  return encoded.length
    ? `compare.html?targets=${encoded.join(",")}`
    : "compare.html";
};
