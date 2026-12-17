/** @file Owns film/person metadata, poster, and portrait lookup application. */

// Every TMDB request uses the Cloudflare Worker, which authenticates upstream
// server-side (issues #347 and #356). Browser configuration cannot bypass or
// replace this boundary.
window.TMDB_API_BASE = "https://oskars-tmdb-proxy.oskarholmstedt.workers.dev/3";

/** Validates and normalizes an image reference. @param {PosterRecord|Object|null} poster Image input. @returns {PosterRecord|null} Image record. */
window.normalizePosterRecord = function (poster) {
  if (!poster || !/^https?:\/\//i.test(String(poster.url || ""))) return null;
  return {
    url: String(poster.url).trim(),
    source: ["tmdb", "manual"].includes(poster.source)
      ? poster.source
      : "manual",
    sourceUrl: /^https?:\/\//i.test(String(poster.sourceUrl || ""))
      ? String(poster.sourceUrl).trim()
      : "",
    providerId: String(poster.providerId || "").trim(),
    fetchedAt: String(poster.fetchedAt || new Date().toISOString()),
  };
};

/**
 * Resolves the fetch implementation shared by every TMDB lookup entry point.
 * @param {Object} [options] Caller options (fetchFn override).
 * @param {Object} [config] Requirement controls.
 * @param {string} [config.fetchError] Error text when no fetch implementation is available.
 * @returns {{fetchFn: Function}} Resolved fetch function.
 */
window.resolveProviderCall = function (options = {}, config = {}) {
  let fetchFn = options.fetchFn || window.fetch?.bind(window);
  if (!fetchFn)
    throw new Error(
      config.fetchError || "This lookup requires browser network access.",
    );
  return { fetchFn };
};

function storedWatchedFilm(filmId) {
  return (
    window.findFilmById(filmId) || window.findWatchedFilmById?.(filmId) || null
  );
}

function storedWatchedFilmSources(filmId, film) {
  let sources = window.findSourceFilmsById?.(filmId) || [];
  if (!sources.includes(film)) sources.push(film);
  return sources;
}

// Checked in this order: TV is the most certain signal (a wholly separate
// TMDB endpoint, never inferred), Documentary is TMDB's own official genre,
// and short-film runtime is checked last since a short documentary's genre
// is the more informative label either way - both route to watchedOther
// identically, so the order only affects the displayed type, not routing.
// 40 minutes loosely matches the Academy's own short-film threshold.
window.classifyTmdbFilmType = function (reference, details) {
  if (reference.mediaType === "tv") return "TV series";
  if ((details.genres || []).some((genre) => genre?.name === "Documentary"))
    return "Documentary";
  let runtime = Number(details.runtime) || 0;
  if (runtime > 0 && runtime <= 40) return "Short";
  return "Film";
};

/**
 * Classifies a TMDB work into the four orthogonal intrinsic film axes.
 * @param {{mediaType?: string, season?: number|null, episode?: number|null}} reference Parsed TMDB reference.
 * @param {Object} details TMDB movie/TV details payload.
 * @returns {{format: 'feature'|'short'|'series'|'season'|'episode', mode: 'fiction'|'documentary', madeForTv: boolean, isPerformance: boolean}} Classification axes.
 */
window.classifyTmdbFilmAxes = function (reference, details) {
  let genres = details?.genres || [];
  let hasGenre = (name) =>
    genres.some(
      (genre) =>
        String(genre?.name || "")
          .trim()
          .toLowerCase() === name,
    );
  let isTv = reference?.mediaType === "tv";
  /** @type {'feature'|'short'|'series'|'season'|'episode'} */
  let format = "feature";
  if (isTv) {
    if (reference?.episode != null) format = "episode";
    else if (reference?.season != null) format = "season";
    else format = "series";
  } else {
    let runtime = Number(details?.runtime) || 0;
    if (runtime > 0 && runtime <= 40) format = "short";
  }
  /** @type {'fiction'|'documentary'} */
  let mode = hasGenre("documentary") ? "documentary" : "fiction";
  let madeForTv = isTv || hasGenre("tv movie");
  return { format, mode, madeForTv, isPerformance: false };
};

/**
 * Formats the four intrinsic classification axes into a concise human label.
 * @param {{format?: string, mode?: string, madeForTv?: boolean, made_for_tv?: boolean, isPerformance?: boolean, is_performance?: boolean}|null} film Film-like record.
 * @returns {string} Derived classification label, or empty string if axes are absent.
 */
window.formatFilmClassificationLabel = function (film) {
  let format = String(film?.format || "")
    .trim()
    .toLowerCase();
  if (!format) return "";
  let isDoc =
    String(film?.mode || "")
      .trim()
      .toLowerCase() === "documentary";
  let isTv = Boolean(film?.madeForTv ?? film?.made_for_tv);
  let isPerf = Boolean(film?.isPerformance ?? film?.is_performance);
  if (isPerf) {
    if (isDoc)
      return isTv ? "TV Concert / Performance" : "Concert / Performance";
    return isTv ? "TV Filmed Performance" : "Filmed Performance";
  }
  if (format === "series") return isDoc ? "TV Docuseries" : "TV Series";
  if (format === "season") return isDoc ? "TV Docuseries Season" : "TV Season";
  if (format === "episode")
    return isDoc ? "TV Documentary Episode" : "TV Episode";
  if (format === "short") {
    if (isTv) return isDoc ? "TV Short Documentary" : "TV Short";
    return isDoc ? "Short Documentary" : "Short";
  }
  if (isTv) return isDoc ? "TV Documentary" : "TV Film";
  return isDoc ? "Documentary" : "Film";
};

/** Looks up TMDB metadata for a film. @param {FilmRecord} film Film. @param {Object} [options] Provider controls. @returns {Promise<Object|null>} Metadata. */
window.lookupTmdbMovieMetadata = async function (film, options = {}) {
  if (!film?.title && !film?.tmdbId)
    throw new Error("A film title or TMDB ID is required for metadata lookup.");
  let { fetchFn } = window.resolveProviderCall(options, {
    fetchError: "Metadata lookup requires browser network access.",
  });
  let match = film.tmdbId
    ? {
        id: film.tmdbId,
        poster_path: film.poster?.providerId === String(film.tmdbId) ? "" : "",
      }
    : await window.lookupTmdbTitleMatch(film, fetchFn);
  if (!match?.id) return null;
  let reference = window.parseTmdbReference(match.id);
  let details =
    match._details || (await window.lookupTmdbMovieDetails(match.id, fetchFn));
  // An episode's crew/guest_stars are native root fields, not nested under
  // an appended "credits" resource the way movie/series/season credits are.
  let directorPeople = (details.credits?.crew || details.crew || [])
    .filter((person) => person.job === "Director")
    .map((person) => ({
      tmdbId: person.id ? Number(person.id) : null,
      name: String(person.name || "").trim(),
      profilePath: person.profile_path || null,
    }))
    .filter((person) => person.name);
  let directors = directorPeople.map((person) => person.name);
  // TV series/season report origin_country as ISO codes directly, already
  // matching this app's stored country format; movies report full
  // production_countries objects instead.
  let productionCountries =
    reference.mediaType === "tv"
      ? (details.origin_country || []).map((code) => String(code || "").trim())
      : (details.production_countries || [])
          .map((country) => String(country.name || "").trim())
          .filter(Boolean);
  let country = productionCountries.join(", ");
  let swedishTitle = window.tmdbTranslatedTitle?.(details, "sv", "SE") || "";
  let posterPath =
    match.poster_path || details.poster_path || details.still_path || "";
  // Episodes report their own runtime like a movie does; a whole series or
  // season has no single runtime, only a typical episode_run_time list.
  let runtimeMinutes =
    Number(details.runtime) > 0
      ? Number(details.runtime)
      : Number(details.episode_run_time?.[0]) > 0
        ? Number(details.episode_run_time[0])
        : "";
  return {
    ...window.extractTmdbFilmClassification(details),
    ...window.classifyTmdbFilmAxes(reference, details),
    genre: (details.genres || [])
      .map((genre) => genre.name)
      .filter(Boolean)
      .join(", "),
    tmdbId: String(match.id),
    type: classifyTmdbFilmType(reference, details),
    director: directors.join(", "),
    directors: directorPeople,
    country,
    primaryCountry: productionCountries[0] || "",
    swedishTitle,
    runtimeMinutes,
    // The match's own confirmed title/year, distinct from the caller's
    // input title/year (which may be a typo or a translated title) - lets
    // a confirmation UI show "Is this it?" against what TMDB actually
    // found, not just echo the caller's own guess back at them.
    matchedTitle: String(details.title || details.name || "").trim(),
    matchedYear: String(
      (details.release_date || details.first_air_date || "").slice(0, 4),
    ),
    poster: posterPath
      ? window.normalizePosterRecord({
          url: `https://image.tmdb.org/t/p/w500${posterPath}`,
          source: "tmdb",
          sourceUrl: `https://www.themoviedb.org/${window.tmdbResourcePath(reference)}`,
          providerId: match.id,
        })
      : null,
  };
};

/** Selects a translated TMDB title. @param {Object} details TMDB details. @param {string} [language] Language. @param {string} [country] Country. @returns {string} Title. */
window.tmdbTranslatedTitle = function (
  details,
  language = "sv",
  country = "SE",
) {
  let translations = details?.translations?.translations || [];
  let exact = translations.find(
    (item) =>
      String(item.iso_639_1 || "").toLowerCase() === language &&
      String(item.iso_3166_1 || "").toUpperCase() === country,
  );
  let languageOnly = translations.find(
    (item) => String(item.iso_639_1 || "").toLowerCase() === language,
  );
  // TV translation entries carry the localized value in .data.name; movie
  // entries use .data.title.
  let match = exact || languageOnly;
  let title = String(match?.data?.title || match?.data?.name || "").trim();
  let originalTitle = String(details?.title || details?.name || "");
  if (
    !title ||
    window.normalizeTitle(title) === window.normalizeTitle(originalTitle)
  )
    return "";
  return title;
};

/** Applies fetched TMDB metadata to source copies of a film. @param {string} filmId Film id. @param {Object} metadata Metadata. @param {Object} [options] Save controls. @returns {boolean} Whether changed. */
window.setFilmTmdbMetadata = function (filmId, metadata, options = {}) {
  let film = storedWatchedFilm(filmId);
  if (!film || !metadata) return false;
  // This film's first-ever successful TMDB resolution, not a routine
  // refresh - captured before applyMetadata sets tmdbId below. Bucket
  // reclassification only fires here: a later refresh must never silently
  // promote a long-standing, deliberately-placed watchedOther entry, or
  // demote a film out of a ranking someone already built. The unranked
  // check is a redundant second guard for the same reason.
  //
  // `!film.tmdbId` is only a proxy for "never resolved before" - it breaks
  // for a caller (addFilmRecordToWatched, issue #373) that already knows
  // the film's tmdbId at creation time and stores it on the film before
  // this function ever runs, for reasons unrelated to classification (exact-
  // match dedup, precise-by-id TMDB lookups). `assumeFirstResolution` lets
  // that caller assert the true fact directly instead of relying on the
  // proxy.
  let isFirstResolution = options.assumeFirstResolution || !film.tmdbId;
  let isUnranked =
    !film.rank && !film.allTimeRank && !(film.awards || []).length;
  let beforeLog = options.log && {
    tmdbId: film.tmdbId,
    director: film.director,
    country: film.country,
    primaryCountry: film.primaryCountry,
    swedishTitle: film.swedishTitle,
    runtimeMinutes: film.runtimeMinutes,
    posterUrl: film.poster?.url || "",
  };
  function applyMetadata(target) {
    if (metadata.tmdbId) target.tmdbId = String(metadata.tmdbId);
    if (metadata.director && (!target.director || options.overwrite))
      target.director = String(metadata.director).trim();
    if (metadata.director && (!target.directors?.length || options.overwrite)) {
      target.directors = String(metadata.director)
        .split(/\s*(?:,|;|\/|\s+&\s+|\s+and\s+)\s*/i)
        .map((value) => value.trim())
        .filter(Boolean);
    }
    if (metadata.country && (!target.country || options.overwrite))
      target.country = String(metadata.country).trim();
    if (
      metadata.primaryCountry &&
      (!target.primaryCountry || options.overwrite)
    )
      target.primaryCountry = String(metadata.primaryCountry).trim();
    if (metadata.swedishTitle && (!target.swedishTitle || options.overwrite))
      target.swedishTitle = String(metadata.swedishTitle).trim();
    if (
      metadata.runtimeMinutes &&
      (!target.runtimeMinutes || options.overwrite)
    )
      target.runtimeMinutes = metadata.runtimeMinutes;
    if (metadata.poster && (!target.poster || options.overwritePoster))
      target.poster = metadata.poster;
    // type always starts populated ("Film" by default, unlike the
    // empty-string-default fields above), so "still the default" - not
    // "still empty" - is what marks it as never having been hand-typed to
    // something the classifier doesn't itself produce (e.g. "Concert film").
    if (
      metadata.type &&
      ((target.type || "Film") === "Film" || options.overwrite)
    )
      target.type = metadata.type;
    if (metadata.format && (!target.format || options.overwrite))
      target.format = metadata.format;
    if (metadata.mode && (!target.mode || options.overwrite))
      target.mode = metadata.mode;
    if (
      metadata.madeForTv !== undefined &&
      (target.madeForTv === undefined || options.overwrite)
    )
      target.madeForTv = Boolean(metadata.madeForTv);
    if (
      metadata.isPerformance !== undefined &&
      (target.isPerformance === undefined || options.overwrite)
    )
      target.isPerformance = Boolean(metadata.isPerformance);
    window.normalizeFilmMetadata?.(target);
  }
  storedWatchedFilmSources(filmId, film).forEach(applyMetadata);
  if (isFirstResolution && isUnranked && metadata.type) {
    let targetBucket = metadata.type === "Film" ? "archive" : "watchedOther";
    window.moveFilmBetweenArchiveAndWatchedOther?.(film, targetBucket);
  }
  window.markAggregatesDirty?.("film metadata enriched");
  if (beforeLog && window.recordEdit) {
    let afterLog = {
      tmdbId: film.tmdbId,
      director: film.director,
      country: film.country,
      primaryCountry: film.primaryCountry,
      swedishTitle: film.swedishTitle,
      runtimeMinutes: film.runtimeMinutes,
      posterUrl: film.poster?.url || "",
    };
    let changes = window.editLogChanges(beforeLog, afterLog, [
      { key: "tmdbId", label: "TMDB ID" },
      "director",
      "country",
      "primaryCountry",
      { key: "swedishTitle", label: "Swedish title" },
      { key: "runtimeMinutes", label: "runtime" },
      { key: "posterUrl", label: "poster URL" },
    ]);
    if (changes.length) {
      window.recordEdit({
        type: "film enrichment",
        summary: `${film.title || "Film"} (${film.year || ""})`,
        sheetHint: "Film metadata columns",
        changes,
        context: { filmId: film.id },
      });
    }
  }
  if (options.save !== false) window.save();
  return true;
};

// Deliberately without loadFilmPoster/loadPersonPortrait's try/catch +
// recordImageImportFailure wrapper: window.state.imageImportStats only
// tracks posterFailures/portraitFailures, so a metadata failure would have
// nowhere correct to record itself — adding the wrapper would either silently
// miscount into posterFailures or require a product decision (a new counter)
// this refactor isn't making.
/** Looks up and applies metadata for one film. @param {string} filmId Film id. @param {Object} [options] Provider controls. @returns {Promise<Object|null>} Applied metadata. */
window.loadFilmMetadata = async function (filmId, options = {}) {
  let film = storedWatchedFilm(filmId);
  if (!film) throw new Error("Film not found.");
  let metadata = await window.lookupTmdbMovieMetadata(film, options);
  if (!metadata) return null;
  window.setFilmTmdbMetadata(filmId, metadata, {
    save: false,
    log: options.log !== false,
    overwrite: options.overwrite,
    overwritePoster: options.overwritePoster,
    assumeFirstResolution: options.assumeFirstResolution,
  });
  window.save();
  return metadata;
};

/** Looks up a film poster from TMDB. @param {FilmRecord} film Film. @param {Object} [options] Provider controls. @returns {Promise<PosterRecord|null>} Poster. */
window.lookupFilmPoster = async function (film, options = {}) {
  if (!film?.title)
    throw new Error("A film title is required for poster lookup.");
  let { fetchFn } = window.resolveProviderCall(options, {
    fetchError: "Poster lookup requires browser network access.",
  });
  return window.lookupTmdbPoster(film, fetchFn);
};

/** Applies a poster to source copies of a film. @param {string} filmId Film id. @param {PosterRecord} poster Poster. @param {Object} [options] Save controls. @returns {boolean} Whether changed. */
window.setFilmPoster = function (filmId, poster, options = {}) {
  let film = storedWatchedFilm(filmId);
  if (!film) return false;
  let normalized = poster ? window.normalizePosterRecord(poster) : null;
  if (poster && !normalized)
    throw new Error("Poster URL must use HTTP or HTTPS.");
  storedWatchedFilmSources(filmId, film).forEach((sourceFilm) => {
    if (normalized) sourceFilm.poster = window.cloneRecord(normalized);
    else delete sourceFilm.poster;
  });
  window.markAggregatesDirty?.("film poster updated");
  if (options.save !== false) window.save();
  return true;
};

/** Looks up a person portrait. @param {PersonRecord} person Person. @param {Object} [options] Provider controls. @returns {Promise<PosterRecord|null>} Portrait. */
window.lookupPersonPortrait = async function (person, options = {}) {
  if (!person?.name)
    throw new Error("A person name is required for portrait lookup.");
  let { fetchFn } = window.resolveProviderCall(options, {
    fetchError: "Portrait lookup requires browser network access.",
  });
  return window.lookupTmdbPersonPortrait(person, fetchFn);
};

/** Applies a portrait to a person id. @param {string} personId Person id. @param {PosterRecord} portrait Portrait. @param {Object} [options] Save controls. @returns {boolean} Whether changed. */
window.setPersonPortrait = function (personId, portrait, options = {}) {
  let normalizedId = window.normalizePersonName(personId);
  let canonicalName = state.peopleAliases?.[normalizedId];
  let canonicalId = canonicalName
    ? window.normalizePersonName(canonicalName)
    : normalizedId;
  let person = (window.ensurePeopleIndex?.() || state.peopleById || {})[
    canonicalId
  ];
  if (!person) return false;
  let normalized = portrait ? window.normalizePosterRecord(portrait) : null;
  if (portrait && !normalized)
    throw new Error("Portrait URL must use HTTP or HTTPS.");
  state.personPortraits ||= {};
  if (normalized) state.personPortraits[canonicalId] = normalized;
  else delete state.personPortraits[canonicalId];
  person.portrait = normalized;
  if (options.save !== false) window.save();
  return true;
};
