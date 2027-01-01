/**
 * @file Loads the live public Community directory and defines the read-only
 * aggregation used by multi-profile comparisons and joint ceremonies.
 */

/**
 * Lists published profiles with live public counts and a small poster preview without hydrating an archive.
 * @returns {Promise<{profiles: Object[]}>} Published directory cards.
 */
window.fetchSupabaseCommunityDirectory = async function () {
  let ready = await window.ensureSupabasePublicClient?.();
  if (!ready) throw new Error("The public profile service is unavailable.");
  let client = ready.client;
  async function pages(build) {
    let rows = [];
    while (true) {
      let result = await build(rows.length, rows.length + 999);
      if (result.error) throw result.error;
      let page = result.data || [];
      rows.push(...page);
      if (page.length < 1000) return rows;
    }
  }
  let published = await pages((from, to) =>
    client
      .from("profiles")
      .select("id, public_slug, display_name")
      .not("public_slug", "is", null)
      .order("public_slug")
      .range(from, to),
  );
  let profiles = [];
  for (let offset = 0; offset < published.length; offset += 4) {
    let batch = await Promise.all(
      published.slice(offset, offset + 4).map(async (profile) => {
        let slug = profile.public_slug;
        let [films, rated, winners, posters] = await Promise.all([
          client
            .from("public_watched_films")
            .select("film_id", { count: "exact", head: true })
            .eq("public_slug", slug),
          client
            .from("public_watched_films")
            .select("film_id", { count: "exact", head: true })
            .eq("public_slug", slug)
            .gte("rating", 0.5)
            .lte("rating", 5),
          pages((from, to) =>
            client
              .from("public_personal_awards")
              .select("nomination_id")
              .eq("public_slug", slug)
              .eq("placement", 1)
              .order("nomination_id")
              .range(from, to),
          ),
          client
            .from("public_watched_films")
            .select("poster_url")
            .eq("public_slug", slug)
            .not("poster_url", "is", null)
            .order("rating", { ascending: false, nullsFirst: false })
            .order("film_id")
            .range(0, 3),
        ]);
        for (let result of [films, rated, posters]) {
          if (result.error) throw result.error;
        }
        if (films.count == null || rated.count == null)
          throw new Error("Public profile counts are unavailable.");
        return {
          id: profile.id,
          slug,
          ownerName: profile.display_name || slug,
          summary: {
            filmCount: films.count,
            ratedCount: rated.count,
            winnerCount: new Set(winners.map((row) => row.nomination_id)).size,
          },
          posters: (posters.data || []).map((row) => row.poster_url),
        };
      }),
    );
    profiles.push(...batch);
  }
  return { profiles };
};

let COMMUNITY_UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Looks up portrait images for a joint ceremony's award recipients, matching
 * both real `people.id` UUIDs and exact `people.name` strings (human ballots
 * often store `recipient_name` without a `person_id` UUID).
 * @param {string[]} personIds Candidate recipient ids, real or synthetic.
 * @param {string[]} [recipientNames] Optional recipient display names.
 * @returns {Promise<Object<string, string>>} portrait_url keyed by person id and normalized name.
 */
window.fetchCommunityPortraits = async function (
  personIds,
  recipientNames = [],
) {
  let realIds = [...new Set(personIds || [])].filter((id) =>
    COMMUNITY_UUID_PATTERN.test(String(id || "")),
  );
  let cleanNames = [
    ...new Set(
      (recipientNames || []).map((name) => communityText(name)).filter(Boolean),
    ),
  ];
  if (!realIds.length && !cleanNames.length) return {};
  let ready = await window.ensureSupabasePublicClient?.();
  if (!ready) return {};
  let byId = {};
  function recordPortrait(row) {
    if (!row?.portrait_url) return;
    if (row.id) byId[row.id] = row.portrait_url;
    if (row.name) {
      let lower = communityText(row.name).toLowerCase();
      if (lower) byId[lower] = row.portrait_url;
      let norm = window.normalizePersonName?.(row.name);
      if (norm) byId[norm] = row.portrait_url;
    }
  }
  for (let offset = 0; offset < realIds.length; offset += 80) {
    let chunk = realIds.slice(offset, offset + 80);
    let { data, error } = await ready.client
      .from("people")
      .select("id, name, portrait_url")
      .in("id", chunk);
    if (error) throw error;
    (data || []).forEach(recordPortrait);
  }
  let missingNames = cleanNames.filter(
    (name) =>
      !byId[name.toLowerCase()] &&
      !byId[window.normalizePersonName?.(name) || ""],
  );
  for (let offset = 0; offset < missingNames.length; offset += 50) {
    let chunk = missingNames.slice(offset, offset + 50);
    let { data, error } = await ready.client
      .from("people")
      .select("id, name, portrait_url")
      .in("name", chunk);
    if (error) throw error;
    (data || []).forEach(recordPortrait);
  }
  return byId;
};

async function fetchCommunityPaged(build) {
  let rows = [];
  while (true) {
    let result = await build(rows.length, rows.length + 999);
    if (result.error) throw result.error;
    let page = result.data || [];
    rows.push(...page);
    if (page.length < 1000) return rows;
  }
}

/**
 * Loads only profile names and award scope/category counts for the selected
 * slugs so the Joint Ceremony setup screen renders available periods and
 * spoiler-free ballot readiness without downloading full multi-year archives.
 * @param {string[]} slugs Selected public profile slugs.
 * @returns {Promise<{profiles: Array<{slug: string, ownerName: string, isAcademy: boolean}>, groups: Array<{periodType: string, periodKeys: string[]}>, readinessFor: (periodType: string, periodKey: string) => Object}>}
 */
window.fetchSupabaseCommunitySetupIndex = async function (slugs) {
  let unique = [...new Set((slugs || []).filter(Boolean))];
  if (unique.length < 2)
    throw new Error("Select at least two published archives.");
  let ready = await window.ensureSupabasePublicClient?.();
  if (!ready) throw new Error("The public profile service is unavailable.");
  let client = ready.client;

  let [profileRows, awardRows] = await Promise.all([
    client
      .from("profiles")
      .select("public_slug, display_name")
      .in("public_slug", unique),
    fetchCommunityPaged((from, to) =>
      client
        .from("public_personal_awards")
        .select("public_slug, scope, scope_type, category, nomination_id")
        .in("public_slug", unique)
        .order("public_slug")
        .order("nomination_id")
        .range(from, to),
    ),
  ]);
  if (profileRows.error) throw profileRows.error;
  let bySlug = new Map(
    (profileRows.data || []).map((row) => [row.public_slug, row]),
  );
  let profiles = unique.map((slug) => {
    let row = bySlug.get(slug);
    let rawName = row?.display_name || slug;
    let isAcademy = isAcademyProfile({ slug });
    return {
      slug,
      ownerName: isAcademy ? "Oscars" : rawName,
      isAcademy,
    };
  });

  // Index scope -> slug -> { categories: Set, noms: Set }
  let indexByType = new Map();
  awardRows.forEach((row) => {
    let periodType =
      window.normalizeAwardPeriodType?.(row.scope_type) || row.scope_type;
    let key = communityText(row.scope);
    let category = communityText(row.category);
    if (!COMMUNITY_PERIOD_TYPES.includes(periodType) || !key || !category)
      return;
    if (!indexByType.has(periodType)) indexByType.set(periodType, new Map());
    let byKey = indexByType.get(periodType);
    if (!byKey.has(key)) byKey.set(key, new Map());
    let byProfile = byKey.get(key);
    if (!byProfile.has(row.public_slug)) {
      byProfile.set(row.public_slug, {
        categories: new Set(),
        noms: new Set(),
      });
    }
    let rec = byProfile.get(row.public_slug);
    rec.categories.add(category);
    if (row.nomination_id) rec.noms.add(row.nomination_id);
  });

  let groups = COMMUNITY_PERIOD_TYPES.map((periodType) => {
    let byKey = indexByType.get(periodType) || new Map();
    let periodKeys = [...byKey.entries()]
      .filter(([, byProfile]) => byProfile.size >= 2)
      .map(([key]) => key)
      .sort((a, b) => communityPeriodKeyRank(b) - communityPeriodKeyRank(a));
    return { periodType, periodKeys };
  }).filter((g) => g.periodKeys.length);

  let totalCategories = (window.getOrderedCategories?.() || []).length || 18;
  function readinessFor(periodType, periodKey) {
    let byKey = indexByType.get(periodType);
    let byProfile = byKey?.get(periodKey) || new Map();
    return {
      periodType,
      periodKey,
      totalCategories,
      hasAcademy: profiles.some((p) => p.isAcademy),
      members: profiles.map((p) => {
        let rec = byProfile.get(p.slug);
        return {
          slug: p.slug,
          ownerName: p.ownerName,
          isAcademy: p.isAcademy,
          categoryCount: rec ? rec.categories.size : 0,
          nominationCount: rec ? rec.noms.size : 0,
        };
      }),
    };
  }

  return { profiles, groups, readinessFor };
};

/**
 * Loads only the data needed for one annual joint ceremony (a single release
 * year's awards, watched films, and watchlists) across the selected profiles
 * instead of downloading every member's entire multi-decade archive.
 * Returns null for non-annual scopes so callers can fall back to full loads.
 * @param {string[]} slugs Selected public profile slugs.
 * @param {string} periodType Award period type ("years", etc.).
 * @param {string} periodKey Scope key such as "2006".
 * @returns {Promise<Array<{slug: string, ownerName: string, data: Object}>|null>}
 */
window.fetchSupabaseCeremonyProfiles = async function (
  slugs,
  periodType,
  periodKey,
) {
  let normalizedType =
    window.normalizeAwardPeriodType?.(periodType) || periodType;
  if (normalizedType !== "years" || !/^\d{4}$/.test(String(periodKey || ""))) {
    return null;
  }
  let unique = [...new Set((slugs || []).filter(Boolean))];
  if (unique.length < 2)
    throw new Error("Select at least two published archives.");
  let ready = await window.ensureSupabasePublicClient?.();
  if (!ready) throw new Error("The public profile service is unavailable.");
  let client = ready.client;
  let yearNum = Number(periodKey);

  let [profileRes, awardRows, watchedRows, watchlistRows] = await Promise.all([
    client
      .from("profiles")
      .select("public_slug, display_name")
      .in("public_slug", unique),
    fetchCommunityPaged((from, to) =>
      client
        .from("public_personal_awards")
        .select(
          "public_slug, scope, scope_type, nomination_id, category, placement, film_id, detail, person_id, recipient_name",
        )
        .in("public_slug", unique)
        .eq("scope", periodKey)
        .order("public_slug")
        .order("nomination_id")
        .range(from, to),
    ),
    fetchCommunityPaged((from, to) =>
      client
        .from("public_watched_films")
        .select(
          "public_slug, film_id, tmdb_id, tmdb_tv_ref, title, year, type, runtime_minutes, country, primary_country, poster_url, rating, rating_modifier, date_watched, views",
        )
        .in("public_slug", unique)
        .eq("year", yearNum)
        .order("public_slug")
        .order("film_id")
        .range(from, to),
    ),
    fetchCommunityPaged((from, to) =>
      client
        .from("public_watchlists")
        .select("public_slug, film_id, title, year, tier, tier_modifier")
        .in("public_slug", unique)
        .eq("year", yearNum)
        .order("public_slug")
        .order("film_id")
        .range(from, to),
    ).catch(() => []),
  ]);
  if (profileRes.error) throw profileRes.error;

  // Hydrate any awarded film whose catalog release year differs from periodKey
  let watchedKeySet = new Set(
    watchedRows.map((r) => `${r.public_slug}\n${r.film_id}`),
  );
  let missingFilmIds = [
    ...new Set(
      awardRows
        .filter((r) => !watchedKeySet.has(`${r.public_slug}\n${r.film_id}`))
        .map((r) => r.film_id)
        .filter(Boolean),
    ),
  ];
  let extraFilmsById = new Map();
  if (missingFilmIds.length) {
    for (let offset = 0; offset < missingFilmIds.length; offset += 80) {
      let chunk = missingFilmIds.slice(offset, offset + 80);
      let { data, error } = await client
        .from("films")
        .select("id, title, year, poster_url, runtime_minutes, type")
        .in("id", chunk);
      if (!error && data) {
        data.forEach((f) => extraFilmsById.set(f.id, f));
      }
    }
  }

  let profileBySlug = new Map(
    (profileRes.data || []).map((row) => [row.public_slug, row]),
  );
  let watchedBySlug = new Map();
  watchedRows.forEach((row) => {
    let list = watchedBySlug.get(row.public_slug) || [];
    list.push(row);
    watchedBySlug.set(row.public_slug, list);
  });
  let awardsBySlug = new Map();
  awardRows.forEach((row) => {
    let list = awardsBySlug.get(row.public_slug) || [];
    list.push(row);
    awardsBySlug.set(row.public_slug, list);
  });
  let watchlistBySlug = new Map();
  (watchlistRows || []).forEach((row) => {
    let list = watchlistBySlug.get(row.public_slug) || [];
    list.push(row);
    watchlistBySlug.set(row.public_slug, list);
  });

  return unique.map((slug) => {
    let pRow = profileBySlug.get(slug);
    let filmsById = new Map();
    (watchedBySlug.get(slug) || []).forEach((row) => {
      filmsById.set(row.film_id, {
        id: row.film_id,
        title: row.title,
        year: row.year != null ? String(row.year) : periodKey,
        type: row.type || "Film",
        runtimeMinutes: row.runtime_minutes || null,
        poster: row.poster_url ? { url: row.poster_url, source: "tmdb" } : null,
        ratingValue: row.rating != null ? Number(row.rating) : null,
        ratingModifier: row.rating_modifier || "",
        dateWatched: row.date_watched || "",
        views: row.views || null,
        awards: [],
      });
    });

    let nominations = new Map();
    (awardsBySlug.get(slug) || []).forEach((row) => {
      if (!filmsById.has(row.film_id)) {
        let fallback = extraFilmsById.get(row.film_id);
        if (!fallback) return;
        filmsById.set(row.film_id, {
          id: fallback.id,
          title: fallback.title,
          year: fallback.year != null ? String(fallback.year) : periodKey,
          type: fallback.type || "Film",
          runtimeMinutes: fallback.runtime_minutes || null,
          poster: fallback.poster_url
            ? { url: fallback.poster_url, source: "tmdb" }
            : null,
          ratingValue: null,
          ratingModifier: "",
          dateWatched: "",
          views: null,
          awards: [],
        });
      }
      let award = nominations.get(row.nomination_id);
      if (!award) {
        award = {
          filmId: row.film_id,
          category: row.category,
          placement: Number(row.placement),
          year: row.scope,
          periodType:
            window.normalizeAwardPeriodType?.(row.scope_type) || row.scope_type,
          recipients: [],
          recipientText: "",
          detail: row.detail || "",
        };
        nominations.set(row.nomination_id, award);
      }
      if (
        row.recipient_name &&
        !award.recipients.some((r) => r.name === row.recipient_name)
      ) {
        award.recipients.push({
          name: row.recipient_name,
          personId:
            row.person_id ||
            window.normalizePersonName?.(row.recipient_name) ||
            row.recipient_name,
        });
      }
    });
    nominations.forEach((award) => {
      let film = filmsById.get(award.filmId);
      if (!film) return;
      delete award.filmId;
      award.recipientText = award.recipients.map((r) => r.name).join(", ");
      film.awards.push(award);
    });

    let yearFilms = [...filmsById.values()];
    let watchlist = (watchlistBySlug.get(slug) || []).map((row) => ({
      id: row.film_id,
      title: row.title,
      year: row.year != null ? String(row.year) : periodKey,
      tier: row.tier || "",
      tierModifier: row.tier_modifier || "",
    }));

    return {
      slug,
      ownerName: isAcademyProfile({ slug })
        ? "Oscars"
        : pRow?.display_name || slug,
      data: {
        years: { [periodKey]: { films: yearFilms } },
        watchedFilms: [],
        watchlist,
      },
    };
  });
};

function communityText(value) {
  return String(value || "").trim();
}

function communityFilmKey(film) {
  let id = communityText(film?.id);
  if (id) return id;
  let title = communityText(film?.normalizedTitle || film?.title).toLowerCase();
  let year = communityText(film?.year);
  return title ? `${year}::${title}` : "";
}

function communityFilmMap(publicData) {
  let films = [];
  Object.values(publicData?.years || {}).forEach((period) =>
    films.push(...(period?.films || [])),
  );
  films.push(...(publicData?.watchedFilms || []));
  let byKey = new Map();
  films.forEach((film) => {
    let key = communityFilmKey(film);
    if (!key) return;
    let existing = byKey.get(key);
    if (!existing) {
      byKey.set(key, { ...film, awards: [...(film.awards || [])] });
      return;
    }
    let awardKeys = new Set();
    let awards = [...(existing.awards || []), ...(film.awards || [])].filter(
      (award) => {
        let awardKey = [
          award.periodType,
          award.year,
          award.category,
          award.placement,
          award.detail,
          award.recipientText,
        ].join("\n");
        if (awardKeys.has(awardKey)) return false;
        awardKeys.add(awardKey);
        return true;
      },
    );
    let merged = { ...existing, ...film, awards };
    ["rating", "ratingValue", "ratingModifier", "poster", "tmdbId"].forEach(
      (field) => {
        if (!film[field] && existing[field]) merged[field] = existing[field];
      },
    );
    ["allTimeRank", "centuryRank", "decadeRank", "yearRank"].forEach(
      (field) => {
        let ranks = [existing[field], film[field]]
          .map(Number)
          .filter((value) => value > 0);
        if (ranks.length) merged[field] = Math.min(...ranks);
      },
    );
    byKey.set(key, merged);
  });
  return byKey;
}

function communityRatingValue(film) {
  let value = Number(film?.ratingValue);
  return value >= 0.5 && value <= 5 ? value : 0;
}

function communityTitleCompare(left, right) {
  return communityText(left).localeCompare(communityText(right), undefined, {
    sensitivity: "base",
  });
}

/**
 * Compares selected live public-profile projections.
 * @param {Array<{slug: string, ownerName: string, data: Object}>} profiles Selected profiles.
 * @returns {Object} Comparison model.
 */
window.buildCommunityComparison = function (profiles) {
  let prepared = profiles.map((profile) => ({
    ...profile,
    films: communityFilmMap(profile.data),
  }));
  let everyKey = new Set();
  prepared.forEach((profile) =>
    profile.films.forEach((_film, key) => everyKey.add(key)),
  );
  let rows = [];
  everyKey.forEach((key) => {
    let entries = prepared
      .map((profile) => ({ profile, film: profile.films.get(key) }))
      .filter((entry) => entry.film);
    if (entries.length < 2) return;
    let ratings = entries
      .map((entry) => ({
        slug: entry.profile.slug,
        ownerName: entry.profile.ownerName,
        value: communityRatingValue(entry.film),
      }))
      .filter((entry) => entry.value);
    let values = ratings.map((entry) => entry.value);
    let spread =
      values.length >= 2 ? Math.max(...values) - Math.min(...values) : null;
    let film = entries[0].film;
    rows.push({
      key,
      film,
      archiveCount: entries.length,
      ratings,
      spread,
      averageRating: values.length
        ? values.reduce((sum, value) => sum + value, 0) / values.length
        : null,
    });
  });
  let comparable = rows.filter((row) => row.spread !== null);
  return {
    profiles: prepared,
    unionFilmCount: everyKey.size,
    sharedByAllCount: rows.filter((row) => row.archiveCount === prepared.length)
      .length,
    overlapRows: rows.sort(
      (left, right) =>
        right.archiveCount - left.archiveCount ||
        communityTitleCompare(left.film.title, right.film.title),
    ),
    agreements: comparable
      .filter((row) => row.spread <= 0.5)
      .sort(
        (left, right) =>
          (right.averageRating || 0) - (left.averageRating || 0) ||
          communityTitleCompare(left.film.title, right.film.title),
      ),
    disagreements: comparable
      .filter((row) => row.spread >= 1.5)
      .sort(
        (left, right) =>
          right.spread - left.spread ||
          communityTitleCompare(left.film.title, right.film.title),
      ),
  };
};

// Generalizes across all four award period types
// (years/decades/centuries/allTime, matching window.getAwardPeriodType's
// normalized values) instead of assuming every joint ceremony is annual -
// a joint decade/century/all-time ceremony is exactly the same
// aggregation, just keyed by a different periodType/scope pair. An
// award's own `periodType` is trusted directly (already normalized at the
// source, public-profile-supabase.js) rather than re-derived, since a
// community profile's award never carries the local-archive `state.years`
// context window.getAwardPeriodType's own fallback path depends on.
function communityBallotsForPeriod(profile, periodType) {
  let ballots = new Map();
  communityFilmMap(profile.data).forEach((film) =>
    (film.awards || []).forEach((award) => {
      if (
        window.normalizeAwardPeriodType(award.periodType) !== periodType ||
        !communityText(award.year) ||
        !communityText(award.category) ||
        Number(award.placement) < 1
      )
        return;
      let ballotKey = `${award.year}\n${award.category}`;
      if (!ballots.has(ballotKey)) ballots.set(ballotKey, []);
      ballots.get(ballotKey).push({
        film,
        placement: Number(award.placement),
        recipients: Array.isArray(award.recipients) ? award.recipients : [],
      });
    }),
  );
  return ballots;
}

// Every period type's scope key sorts newest-first by its leading digits -
// a 4-digit year and a "1990s"-style decade/century key both parse the
// same way; "alltime" (no digits) is always the type's sole key, so its
// rank never matters.
function communityPeriodKeyRank(key) {
  let match = /^(\d+)/.exec(String(key || ""));
  return match ? Number(match[1]) : -Infinity;
}

let COMMUNITY_PERIOD_TYPES = ["years", "decades", "centuries", "allTime"];

let COMMUNITY_PERIOD_TYPE_LABELS = {
  years: "annual",
  decades: "decade",
  centuries: "century",
  allTime: "all-time",
};

/**
 * Lists every period (year/decade/century/all-time) with ballots from at
 * least two selected archives - spoiler-free (scope keys only, never a
 * result) so a picker can link straight into one specific joint ceremony
 * without revealing anything about its outcome (issue #584).
 * @param {Array<{slug: string, ownerName: string, data: Object}>} profiles Selected profiles.
 * @returns {{periodType: string, periodKeys: string[]}[]} Non-empty groups, in COMMUNITY_PERIOD_TYPES order.
 */
window.buildCommunityAvailablePeriods = function (profiles) {
  return COMMUNITY_PERIOD_TYPES.map((periodType) => {
    let ballotsByProfile = profiles.map((profile) =>
      communityBallotsForPeriod(profile, periodType),
    );
    let keys = new Set();
    ballotsByProfile.forEach((ballots) =>
      ballots.forEach((_entries, ballotKey) =>
        keys.add(ballotKey.split("\n")[0]),
      ),
    );
    let periodKeys = [...keys]
      .filter(
        (key) =>
          ballotsByProfile.filter((ballots) =>
            [...ballots.keys()].some((ballotKey) =>
              ballotKey.startsWith(`${key}\n`),
            ),
          ).length >= 2,
      )
      .sort(
        (left, right) =>
          communityPeriodKeyRank(right) - communityPeriodKeyRank(left),
      );
    return { periodType, periodKeys };
  }).filter((group) => group.periodKeys.length);
};

/**
 * Builds equal-weight consensus results for one period (year, decade,
 * century, or all-time) in which at least two selected profiles published
 * ballots. Every such period is independently eligible - a couple
 * catching up together often has more than one to run - so callers get
 * the full sorted list of keys back alongside the selected one.
 * @param {Array<{slug: string, ownerName: string, data: Object}>} profiles Selected profiles.
 * @param {string} [periodType] "years" (default), "decades", "centuries", or "allTime".
 * @param {string} [requestedKey] A specific eligible scope key to build, e.g. from a URL param. Falls back to the newest eligible key when omitted or not eligible.
 * @returns {{periodType: string, periodKey: string, periodKeys: string[], categories: Object[], participatingProfiles: number, reason?: string}} Ceremony model.
 */
window.buildCommunityCeremony = function (
  profiles,
  periodType = "years",
  requestedKey,
) {
  let prepared = profiles.map((profile) => ({
    ...profile,
    ballots: communityBallotsForPeriod(profile, periodType),
  }));
  let keys = new Set();
  prepared.forEach((profile) =>
    profile.ballots.forEach((_entries, key) => keys.add(key.split("\n")[0])),
  );
  let eligibleKeys = [...keys]
    .filter(
      (key) =>
        prepared.filter((profile) =>
          [...profile.ballots.keys()].some((ballotKey) =>
            ballotKey.startsWith(`${key}\n`),
          ),
        ).length >= 2,
    )
    .sort(
      (left, right) =>
        communityPeriodKeyRank(right) - communityPeriodKeyRank(left),
    );
  let periodKey = eligibleKeys.includes(requestedKey)
    ? requestedKey
    : eligibleKeys[0] || "";
  if (!periodKey)
    return {
      periodType,
      periodKey: "",
      periodKeys: eligibleKeys,
      categories: [],
      participatingProfiles: 0,
      reason: `No ${COMMUNITY_PERIOD_TYPE_LABELS[periodType] || "shared"} ceremony has published ballots from at least two selected archives.`,
    };
  let categoryNames = new Set();
  prepared.forEach((profile) =>
    profile.ballots.forEach((_entries, key) => {
      let [ballotKey, category] = key.split("\n");
      if (ballotKey === periodKey) categoryNames.add(category);
    }),
  );
  let categories = [...categoryNames]
    .map((category) => {
      let ballotKey = `${periodKey}\n${category}`;
      let participating = prepared.filter((profile) =>
        profile.ballots.has(ballotKey),
      );
      if (participating.length < 2) return null;
      let candidates = new Map();
      // One row per participating archive, each holding that archive's own
      // nominees in alphabetical (title) order - not that archive's own
      // placement order, which would leak that person's ranking before
      // "Reveal ranking" is used - built from the exact same entries as
      // the consensus ranking below rather than a second read (issue #491).
      let byPerson = [];
      participating.forEach((profile) => {
        let entries = profile.ballots.get(ballotKey) || [];
        let maximumPlacement = Math.max(
          1,
          ...entries.map((entry) => entry.placement),
        );
        byPerson.push({
          ownerName: profile.ownerName,
          entries: [...entries].sort((left, right) =>
            communityTitleCompare(left.film.title, right.film.title),
          ),
        });
        entries.forEach((entry) => {
          let key = communityFilmKey(entry.film);
          if (!key) return;
          let candidate = candidates.get(key) || {
            film: entry.film,
            score: 0,
            firstPlaceVotes: 0,
            support: [],
            recipients: [],
          };
          let normalizedScore =
            maximumPlacement === 1
              ? 1
              : 1 - (entry.placement - 1) / (maximumPlacement - 1);
          candidate.score += normalizedScore / participating.length;
          if (entry.placement === 1) candidate.firstPlaceVotes += 1;
          candidate.support.push({
            ownerName: profile.ownerName,
            placement: entry.placement,
          });
          if (!candidate.recipients.length && entry.recipients?.length)
            candidate.recipients = entry.recipients;
          candidates.set(key, candidate);
        });
      });
      let ranking = [...candidates.values()].sort(
        (left, right) =>
          right.score - left.score ||
          right.firstPlaceVotes - left.firstPlaceVotes ||
          communityTitleCompare(left.film.title, right.film.title),
      );
      return {
        category,
        participatingProfiles: participating.length,
        ranking,
        byPerson,
      };
    })
    .filter(Boolean)
    .sort((left, right) =>
      communityTitleCompare(left.category, right.category),
    );
  return {
    periodType,
    periodKey,
    periodKeys: eligibleKeys,
    categories,
    participatingProfiles: prepared.filter((profile) =>
      [...profile.ballots.keys()].some((key) =>
        key.startsWith(`${periodKey}\n`),
      ),
    ).length,
  };
};

let ACADEMY_PROFILE_SLUG = "academy-awards";

function isAcademyProfile(profile) {
  return (
    String(profile?.slug || "")
      .trim()
      .toLowerCase() === ACADEMY_PROFILE_SLUG
  );
}

function communityDisplayName(profile) {
  return isAcademyProfile(profile) ? "Oscars" : profile.ownerName;
}

function periodFilmsForProfile(profile, periodType, periodKey) {
  let map = communityFilmMap(profile.data);
  let out = [];
  map.forEach((film) => {
    if (periodType === "years" && String(film.year || "") === periodKey) {
      out.push(film);
    } else if (
      periodType === "decades" &&
      window.getDecadeKey?.(film.year) === periodKey
    ) {
      out.push(film);
    } else if (
      periodType === "centuries" &&
      window.getCenturyKey?.(film.year) === periodKey
    ) {
      out.push(film);
    } else if (periodType === "allTime") {
      out.push(film);
    }
  });
  return out;
}

function dramaticCategorySort(left, right) {
  let ordered = window.getOrderedCategories?.() || [];
  let rev = [...ordered].reverse();
  let leftIndex = rev.indexOf(left);
  let rightIndex = rev.indexOf(right);
  if (leftIndex !== -1 && rightIndex !== -1) return leftIndex - rightIndex;
  if (leftIndex !== -1) return -1;
  if (rightIndex !== -1) return 1;
  return communityTitleCompare(left, right);
}

/**
 * Computes spoiler-free ballot readiness per selected profile for one period.
 * Reports only category counts and nomination counts, never titles or winners.
 * @param {Array<{slug: string, ownerName: string, data: Object}>} profiles Selected profiles.
 * @param {string} [periodType] "years" (default), "decades", "centuries", or "allTime".
 * @param {string} [periodKey] Scope key such as "2006".
 * @returns {{periodType: string, periodKey: string, totalCategories: number, hasAcademy: boolean, members: Array<{slug: string, ownerName: string, isAcademy: boolean, categoryCount: number, nominationCount: number, watchedCount: number}>}} Readiness summary.
 */
window.buildCommunityCeremonyReadiness = function (
  profiles,
  periodType = "years",
  periodKey = "",
) {
  let totalCategories = (window.getOrderedCategories?.() || []).length || 18;
  let members = profiles.map((profile) => {
    let ballots = communityBallotsForPeriod(profile, periodType);
    let categories = new Set();
    let nominationCount = 0;
    ballots.forEach((entries, ballotKey) => {
      let [key, category] = ballotKey.split("\n");
      if (key !== periodKey) return;
      categories.add(category);
      nominationCount += entries.length;
    });
    let watchedCount = periodKey
      ? periodFilmsForProfile(profile, periodType, periodKey).length
      : 0;
    return {
      slug: profile.slug,
      ownerName: communityDisplayName(profile),
      isAcademy: isAcademyProfile(profile),
      categoryCount: categories.size,
      nominationCount,
      watchedCount,
    };
  });
  return {
    periodType,
    periodKey,
    totalCategories,
    hasAcademy: members.some((member) => member.isAcademy),
    members,
  };
};

function scoreCategoryEntries(
  participating,
  ballotKey,
  { flatAcademy = false } = {},
) {
  let candidates = new Map();
  let byPerson = [];
  participating.forEach((profile) => {
    let entries = profile.ballots.get(ballotKey) || [];
    let maximumPlacement = Math.max(
      1,
      ...entries.map((entry) => entry.placement),
    );
    let isFlatAcademy = flatAcademy && isAcademyProfile(profile);
    byPerson.push({
      slug: profile.slug,
      ownerName: profile.ownerName,
      isAcademy: isAcademyProfile(profile),
      entries: [...entries].sort((left, right) =>
        communityTitleCompare(left.film.title, right.film.title),
      ),
      rankedEntries: [...entries].sort(
        (left, right) =>
          left.placement - right.placement ||
          communityTitleCompare(left.film.title, right.film.title),
      ),
    });
    entries.forEach((entry) => {
      let key = communityFilmKey(entry.film);
      if (!key) return;
      let candidate = candidates.get(key) || {
        key,
        film: entry.film,
        score: 0,
        firstPlaceVotes: 0,
        support: [],
        recipients: [],
      };
      let normalizedScore;
      if (isFlatAcademy) {
        normalizedScore = entry.placement === 1 ? 1 : 0.4;
      } else {
        normalizedScore =
          maximumPlacement === 1
            ? 1
            : 1 - (entry.placement - 1) / (maximumPlacement - 1);
      }
      candidate.score += normalizedScore / participating.length;
      if (entry.placement === 1) candidate.firstPlaceVotes += 1;
      candidate.support.push({
        slug: profile.slug,
        ownerName: profile.ownerName,
        placement: entry.placement,
        scoreContribution: normalizedScore / participating.length,
        ratingValue: communityRatingValue(entry.film) || null,
        allTimeRank:
          Number(entry.film?.allTimeRank) > 0
            ? Number(entry.film.allTimeRank)
            : null,
        decadeRank:
          Number(entry.film?.decadeRank) > 0
            ? Number(entry.film.decadeRank)
            : null,
      });
      if (!candidate.recipients.length && entry.recipients?.length)
        candidate.recipients = entry.recipients;
      candidates.set(key, candidate);
    });
  });
  let ranking = [...candidates.values()].sort(
    (left, right) =>
      right.score - left.score ||
      right.firstPlaceVotes - left.firstPlaceVotes ||
      right.support.length - left.support.length ||
      communityTitleCompare(left.film.title, right.film.title),
  );
  return { ranking, byPerson };
}

function buildCategoryTeasers(ranking, voterCount) {
  let teasers = [];
  if (!ranking.length) return teasers;
  let unanimous = ranking.filter((c) => c.support.length === voterCount);
  if (unanimous.length && voterCount >= 2) {
    teasers.push({
      kind: "unanimous",
      label:
        unanimous.length === 1
          ? `🔒 Unanimous Lock (${voterCount}/${voterCount})`
          : `🔒 ${unanimous.length} Unanimous Locks`,
    });
  }
  if (ranking.length >= 2) {
    let margin = ranking[0].score - ranking[1].score;
    if (margin <= 0.05) {
      teasers.push({ kind: "close", label: "🔥 Photo Finish" });
    } else if (margin >= 0.25) {
      teasers.push({ kind: "landslide", label: "💥 Landslide" });
    }
  }
  if (voterCount >= 3 && ranking.length >= voterCount * 2.3) {
    teasers.push({
      kind: "chaos",
      label: `🌪️ Wide Open (${ranking.length} films)`,
    });
  }
  return teasers;
}

function buildWarmupModel(
  humanProfiles,
  periodType,
  periodKey,
  categorySlides,
) {
  let filmStats = new Map();
  let memberStats = [];
  let totalMinutes = 0;
  let allDates = [];

  humanProfiles.forEach((profile) => {
    let films = periodFilmsForProfile(profile, periodType, periodKey);
    let ratings = films
      .map((f) => communityRatingValue(f))
      .filter((v) => v > 0);
    let avgRating = ratings.length
      ? ratings.reduce((sum, v) => sum + v, 0) / ratings.length
      : null;
    let dates = films
      .map((f) => ({
        date: communityText(f.dateWatched).slice(0, 10),
        film: f,
      }))
      .filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d.date))
      .sort((a, b) => b.date.localeCompare(a.date));
    let minutes = films.reduce(
      (sum, f) =>
        sum + (Number(f.runtimeMinutes) > 0 ? Number(f.runtimeMinutes) : 0),
      0,
    );
    totalMinutes += minutes;
    dates.forEach((d) =>
      allDates.push({ ownerName: profile.ownerName, slug: profile.slug, ...d }),
    );
    memberStats.push({
      slug: profile.slug,
      ownerName: profile.ownerName,
      watchedCount: films.length,
      ratedCount: ratings.length,
      avgRating,
      latestWatch: dates[0] || null,
      hours: Math.round(minutes / 60),
    });
    films.forEach((film) => {
      let key = communityFilmKey(film);
      if (!key) return;
      let rec = filmStats.get(key) || {
        key,
        film,
        watchers: [],
        ratings: [],
        totalViews: 0,
      };
      rec.watchers.push(profile.ownerName);
      let rv = communityRatingValue(film);
      if (rv > 0) rec.ratings.push({ ownerName: profile.ownerName, value: rv });
      rec.totalViews += Math.max(1, Number(film.views) || 1);
      filmStats.set(key, rec);
    });
  });

  let uniqueFilms = [...filmStats.values()];
  let sharedByAll = uniqueFilms.filter(
    (rec) =>
      rec.watchers.length === humanProfiles.length && humanProfiles.length >= 2,
  );
  let mostRewatched =
    uniqueFilms
      .filter((rec) => rec.totalViews > rec.watchers.length)
      .sort(
        (a, b) =>
          b.totalViews - a.totalViews ||
          b.watchers.length - a.watchers.length ||
          communityTitleCompare(a.film.title, b.film.title),
      )[0] || null;

  let ratingSplits = uniqueFilms
    .filter((rec) => rec.ratings.length >= 2)
    .map((rec) => {
      let values = rec.ratings.map((r) => r.value);
      let spread = Math.max(...values) - Math.min(...values);
      return {
        film: rec.film,
        spread,
        ratings: [...rec.ratings].sort((a, b) => b.value - a.value),
      };
    })
    .filter((row) => row.spread >= 1.5)
    .sort(
      (a, b) =>
        b.spread - a.spread ||
        b.ratings.length - a.ratings.length ||
        communityTitleCompare(a.film.title, b.film.title),
    )
    .slice(0, 4);

  allDates.sort((a, b) => b.date.localeCompare(a.date));
  let latestOverall = allDates[0] || null;
  let recentCutoff = latestOverall
    ? new Date(
        new Date(`${latestOverall.date}T00:00:00Z`).getTime() - 30 * 86400000,
      )
        .toISOString()
        .slice(0, 10)
    : "";
  let crammerCounts = new Map();
  if (recentCutoff) {
    allDates.forEach((d) => {
      if (d.date >= recentCutoff) {
        crammerCounts.set(
          d.ownerName,
          (crammerCounts.get(d.ownerName) || 0) + 1,
        );
      }
    });
  }
  let topCrammer =
    [...crammerCounts.entries()].sort((a, b) => b[1] - a[1])[0] || null;

  // Watchlist blind spots: films nominated by >=2 humans that another human has on their watchlist
  let nominatedCounts = new Map();
  categorySlides.forEach((cat) => {
    cat.ranking.forEach((cand) => {
      let prev = nominatedCounts.get(cand.key);
      let count = cand.support.length;
      if (!prev || count > prev.maxSupport) {
        nominatedCounts.set(cand.key, {
          film: cand.film,
          maxSupport: count,
        });
      }
    });
  });
  let tierRank = { S: 0, A: 1, B: 2, C: 3, D: 4, E: 5, F: 6 };
  let blindSpots = [];
  humanProfiles.forEach((profile) => {
    let wl = Array.isArray(profile.data?.watchlist)
      ? profile.data.watchlist
      : [];
    wl.forEach((item) => {
      let key = communityFilmKey(item);
      let nom = nominatedCounts.get(key);
      if (!nom || nom.maxSupport < 2) return;
      blindSpots.push({
        ownerName: profile.ownerName,
        film: nom.film,
        tier: communityText(item.tier),
        nominatedBy: nom.maxSupport,
        tierOrder: tierRank[communityText(item.tier)] ?? 99,
      });
    });
  });
  blindSpots.sort(
    (a, b) =>
      a.tierOrder - b.tierOrder ||
      b.nominatedBy - a.nominatedBy ||
      communityTitleCompare(a.film.title, b.film.title),
  );

  let ratedMembers = memberStats.filter((m) => m.avgRating !== null);
  let generousCritic =
    [...ratedMembers].sort((a, b) => b.avgRating - a.avgRating)[0] || null;
  let harshCritic =
    [...ratedMembers].sort((a, b) => a.avgRating - b.avgRating)[0] || null;

  return {
    uniqueFilmCount: uniqueFilms.length,
    sharedByAllCount: sharedByAll.length,
    totalHours: Math.round(totalMinutes / 60),
    memberStats: [...memberStats].sort(
      (a, b) =>
        b.watchedCount - a.watchedCount ||
        communityTitleCompare(a.ownerName, b.ownerName),
    ),
    mostRewatched,
    latestWatch: latestOverall,
    topCrammer: topCrammer
      ? { ownerName: topCrammer[0], count: topCrammer[1], since: recentCutoff }
      : null,
    generousCritic,
    harshCritic,
    ratingSplits,
    blindSpots: blindSpots.slice(0, 6),
  };
}

function buildFinaleModel(
  humanProfiles,
  academyProfile,
  categorySlides,
  warmup,
) {
  let filmTally = new Map();
  let memberMetrics = new Map();
  humanProfiles.forEach((p) => {
    memberMetrics.set(p.slug, {
      slug: p.slug,
      ownerName: p.ownerName,
      categoriesEntered: 0,
      consensusMatches: 0,
      academyComparable: 0,
      academyMatches: 0,
      totalNoms: 0,
      soloNoms: 0,
      soloWins: 0,
      nomKeysByCategory: new Map(),
    });
  });

  let ampasComparableCategories = 0;
  let ampasMatchedCategories = 0;

  categorySlides.forEach((cat) => {
    let consensusWinner = cat.consensusWinner;
    let ampasWinner = cat.ampasBenchmark?.winner || null;
    if (consensusWinner && ampasWinner) {
      ampasComparableCategories += 1;
      if (
        communityFilmKey(consensusWinner.film) ===
        communityFilmKey(ampasWinner.film)
      ) {
        ampasMatchedCategories += 1;
      }
    }
    if (consensusWinner) {
      let rec = filmTally.get(consensusWinner.key) || {
        film: consensusWinner.film,
        consensusWins: 0,
        firstPlaceVotes: 0,
        totalNominations: 0,
        categoriesWon: [],
      };
      rec.consensusWins += 1;
      rec.categoriesWon.push(cat.category);
      filmTally.set(consensusWinner.key, rec);
    }
    cat.ranking.forEach((cand) => {
      let rec = filmTally.get(cand.key) || {
        film: cand.film,
        consensusWins: 0,
        firstPlaceVotes: 0,
        totalNominations: 0,
        categoriesWon: [],
      };
      rec.firstPlaceVotes += cand.firstPlaceVotes;
      rec.totalNominations += cand.support.length;
      filmTally.set(cand.key, rec);
    });
    cat.byPerson.forEach((person) => {
      let m = memberMetrics.get(person.slug);
      if (!m) return;
      m.categoriesEntered += 1;
      let winnerEntry = person.rankedEntries[0];
      if (
        winnerEntry &&
        consensusWinner &&
        communityFilmKey(winnerEntry.film) === consensusWinner.key
      ) {
        m.consensusMatches += 1;
      }
      if (winnerEntry && ampasWinner) {
        m.academyComparable += 1;
        if (
          communityFilmKey(winnerEntry.film) ===
          communityFilmKey(ampasWinner.film)
        ) {
          m.academyMatches += 1;
        }
      }
      let catKeySet = new Set();
      person.rankedEntries.forEach((entry) => {
        let key = communityFilmKey(entry.film);
        if (!key) return;
        catKeySet.add(key);
        m.totalNoms += 1;
        let cand = cat.ranking.find((c) => c.key === key);
        if (cand && cand.support.length === 1) {
          m.soloNoms += 1;
          if (entry.placement === 1) m.soloWins += 1;
        }
      });
      m.nomKeysByCategory.set(cat.category, catKeySet);
    });
  });

  let tallyRows = [...filmTally.values()];
  let topSweepers = [...tallyRows]
    .filter((r) => r.consensusWins > 0)
    .sort(
      (a, b) =>
        b.consensusWins - a.consensusWins ||
        b.firstPlaceVotes - a.firstPlaceVotes ||
        b.totalNominations - a.totalNominations ||
        communityTitleCompare(a.film.title, b.film.title),
    )
    .slice(0, 5);
  let mostNominatedNoWin =
    [...tallyRows]
      .filter((r) => r.consensusWins === 0 && r.totalNominations >= 3)
      .sort(
        (a, b) =>
          b.totalNominations - a.totalNominations ||
          b.firstPlaceVotes - a.firstPlaceVotes ||
          communityTitleCompare(a.film.title, b.film.title),
      )[0] || null;

  let activeMembers = [...memberMetrics.values()].filter(
    (m) => m.categoriesEntered > 0,
  );
  let superlatives = [];

  let whisperer = [...activeMembers].sort(
    (a, b) =>
      b.consensusMatches / b.categoriesEntered -
        a.consensusMatches / a.categoriesEntered ||
      b.consensusMatches - a.consensusMatches,
  )[0];
  if (whisperer && whisperer.consensusMatches > 0) {
    superlatives.push({
      icon: "🏆",
      title: "Consensus Whisperer",
      winner: whisperer.ownerName,
      detail: `Matched ${whisperer.consensusMatches} of ${whisperer.categoriesEntered} room winners (${Math.round((whisperer.consensusMatches / whisperer.categoriesEntered) * 100)}%)`,
    });
  }

  let loneWolf = [...activeMembers]
    .filter((m) => m.totalNoms > 0)
    .sort(
      (a, b) =>
        b.soloNoms / b.totalNoms - a.soloNoms / a.totalNoms ||
        b.soloWins - a.soloWins,
    )[0];
  if (loneWolf && loneWolf.soloNoms > 0) {
    superlatives.push({
      icon: "🐺",
      title: "The Lone Wolf",
      winner: loneWolf.ownerName,
      detail: `${loneWolf.soloNoms} solo nominations (${Math.round((loneWolf.soloNoms / loneWolf.totalNoms) * 100)}%)${loneWolf.soloWins ? ` · ${loneWolf.soloWins} solo #1${loneWolf.soloWins === 1 ? "" : "s"}` : ""}`,
    });
  }

  let academyMembers = activeMembers.filter((m) => m.academyComparable >= 2);
  if (academyProfile && academyMembers.length >= 2) {
    let sortedByAcademy = [...academyMembers].sort(
      (a, b) =>
        b.academyMatches / b.academyComparable -
          a.academyMatches / a.academyComparable ||
        b.academyMatches - a.academyMatches,
    );
    let insider = sortedByAcademy[0];
    let rebel = sortedByAcademy[sortedByAcademy.length - 1];
    if (insider) {
      superlatives.push({
        icon: "🏛️",
        title: "Oscars Insider",
        winner: insider.ownerName,
        detail: `Agreed with Oscars on ${insider.academyMatches}/${insider.academyComparable} winners (${Math.round((insider.academyMatches / insider.academyComparable) * 100)}%)`,
      });
    }
    if (rebel && rebel.slug !== insider?.slug) {
      superlatives.push({
        icon: "🔥",
        title: "Oscars Rebel",
        winner: rebel.ownerName,
        detail: `Agreed with Oscars on only ${rebel.academyMatches}/${rebel.academyComparable} winners (${Math.round((rebel.academyMatches / rebel.academyComparable) * 100)}%)`,
      });
    }
  }

  // Pairwise ballot soulmates & rivals (average Jaccard overlap across shared categories)
  let pairs = [];
  for (let i = 0; i < activeMembers.length; i++) {
    for (let j = i + 1; j < activeMembers.length; j++) {
      let a = activeMembers[i];
      let b = activeMembers[j];
      let sharedCats = 0;
      let jaccardSum = 0;
      a.nomKeysByCategory.forEach((setA, cat) => {
        let setB = b.nomKeysByCategory.get(cat);
        if (!setB) return;
        sharedCats += 1;
        let inter = 0;
        setA.forEach((k) => {
          if (setB.has(k)) inter += 1;
        });
        let union = setA.size + setB.size - inter;
        jaccardSum += union ? inter / union : 0;
      });
      if (sharedCats >= 3) {
        pairs.push({
          a: a.ownerName,
          b: b.ownerName,
          overlap: jaccardSum / sharedCats,
          sharedCats,
        });
      }
    }
  }
  if (pairs.length) {
    pairs.sort((x, y) => y.overlap - x.overlap);
    let soulmates = pairs[0];
    let rivals = pairs[pairs.length - 1];
    superlatives.push({
      icon: "💞",
      title: "Ballot Soulmates",
      winner: `${soulmates.a} & ${soulmates.b}`,
      detail: `${Math.round(soulmates.overlap * 100)}% average nominee overlap across ${soulmates.sharedCats} categories`,
    });
    if (pairs.length >= 2) {
      superlatives.push({
        icon: "⚔️",
        title: "Taste Rivals",
        winner: `${rivals.a} & ${rivals.b}`,
        detail: `Only ${Math.round(rivals.overlap * 100)}% nominee overlap across ${rivals.sharedCats} categories`,
      });
    }
  }

  let completionist = warmup.memberStats[0];
  if (completionist && completionist.watchedCount > 0) {
    superlatives.push({
      icon: "🎬",
      title: "The Completionist",
      winner: completionist.ownerName,
      detail: `${completionist.watchedCount} films watched from this period`,
    });
  }
  if (warmup.generousCritic) {
    superlatives.push({
      icon: "🍯",
      title: "Generous Critic",
      winner: warmup.generousCritic.ownerName,
      detail: `${warmup.generousCritic.avgRating.toFixed(2)} ★ average across ${warmup.generousCritic.ratedCount} films`,
    });
  }
  if (
    warmup.harshCritic &&
    warmup.harshCritic.slug !== warmup.generousCritic?.slug
  ) {
    superlatives.push({
      icon: "🍋",
      title: "Tough Crowd",
      winner: warmup.harshCritic.ownerName,
      detail: `${warmup.harshCritic.avgRating.toFixed(2)} ★ average across ${warmup.harshCritic.ratedCount} films`,
    });
  }

  return {
    topSweepers,
    mostNominatedNoWin,
    ampasSummary: academyProfile
      ? {
          comparable: ampasComparableCategories,
          matched: ampasMatchedCategories,
        }
      : null,
    superlatives,
  };
}

/**
 * Generates an algorithmic multi-act joint ceremony slideshow deck from live
 * public profile projections. Pure and deterministic — no manual authoring
 * needed on ceremony night.
 * @param {Array<{slug: string, ownerName: string, data: Object}>} profiles Selected profiles.
 * @param {Object} [options] Generation options.
 * @param {string} [options.periodType] "years" (default), "decades", "centuries", or "allTime".
 * @param {string} [options.periodKey] Requested scope key (e.g. "2006").
 * @param {'eurovision'|'countdown'|'matrix'} [options.revealMode] Category reveal style (default "eurovision").
 * @param {'benchmark'|'voter'} [options.ampasMode] How to treat `academy-awards` when selected (default "benchmark").
 * @param {boolean} [options.includeWarmup] Include Act 1 warm-up stats & rating splits (default true).
 * @param {boolean} [options.includeIntermission] Include halftime scoreboard & Guess Who mini-game (default true).
 * @param {boolean} [options.includeFinale] Include Grand Finale & Superlatives (default true).
 * @returns {Object} Generated slideshow deck model.
 */
window.buildCommunityCeremonyDeck = function (profiles, options = {}) {
  let periodType =
    window.normalizeAwardPeriodType?.(options.periodType) || "years";
  let revealMode = ["eurovision", "countdown", "matrix"].includes(
    options.revealMode,
  )
    ? options.revealMode
    : "eurovision";
  let ampasMode = options.ampasMode === "voter" ? "voter" : "benchmark";
  let includeWarmup = options.includeWarmup !== false;
  let includeIntermission = options.includeIntermission !== false;
  let includeFinale = options.includeFinale !== false;

  let prepared = profiles.map((profile) => ({
    ...profile,
    ownerName: communityDisplayName(profile),
    isAcademy: isAcademyProfile(profile),
    ballots: communityBallotsForPeriod(profile, periodType),
  }));

  let academyProfile = prepared.find((p) => p.isAcademy) || null;
  let humanProfiles = prepared.filter((p) => !p.isAcademy);
  // If only 1 human + AMPAS were selected, AMPAS must vote so there are >=2 voters.
  let effectiveAmpasMode =
    academyProfile && humanProfiles.length < 2 ? "voter" : ampasMode;
  let votingProfiles =
    effectiveAmpasMode === "benchmark" && academyProfile
      ? humanProfiles
      : prepared;

  let keys = new Set();
  prepared.forEach((profile) =>
    profile.ballots.forEach((_entries, key) => keys.add(key.split("\n")[0])),
  );
  let eligibleKeys = [...keys]
    .filter(
      (key) =>
        prepared.filter((profile) =>
          [...profile.ballots.keys()].some((ballotKey) =>
            ballotKey.startsWith(`${key}\n`),
          ),
        ).length >= 2,
    )
    .sort(
      (left, right) =>
        communityPeriodKeyRank(right) - communityPeriodKeyRank(left),
    );

  let periodKey = eligibleKeys.includes(options.periodKey)
    ? options.periodKey
    : eligibleKeys[0] || "";

  if (!periodKey) {
    return {
      periodType,
      periodKey: "",
      periodKeys: eligibleKeys,
      revealMode,
      ampasMode: effectiveAmpasMode,
      hasAcademy: Boolean(academyProfile),
      slides: [],
      categories: [],
      reason: `No ${COMMUNITY_PERIOD_TYPE_LABELS[periodType] || "shared"} ceremony has published ballots from at least two selected archives.`,
    };
  }

  let categoryNames = new Set();
  votingProfiles.forEach((profile) =>
    profile.ballots.forEach((_entries, key) => {
      let [ballotKey, category] = key.split("\n");
      if (ballotKey === periodKey) categoryNames.add(category);
    }),
  );

  let categorySlides = [...categoryNames]
    .map((category) => {
      let ballotKey = `${periodKey}\n${category}`;
      let participating = votingProfiles.filter((profile) =>
        profile.ballots.has(ballotKey),
      );
      if (participating.length < 2) return null;
      let { ranking, byPerson } = scoreCategoryEntries(
        participating,
        ballotKey,
        {
          flatAcademy: effectiveAmpasMode === "voter",
        },
      );
      let consensusCandidates = ranking.filter((c) => c.support.length > 1);
      let consensusWinner = consensusCandidates[0] || ranking[0] || null;
      let loneWolfWinners = [];
      byPerson.forEach((person) => {
        let top = person.rankedEntries[0];
        if (!top) return;
        let key = communityFilmKey(top.film);
        let cand = ranking.find((c) => c.key === key);
        if (cand && cand.support.length === 1) {
          loneWolfWinners.push({
            ownerName: person.ownerName,
            film: top.film,
            recipients: top.recipients,
            ratingValue: communityRatingValue(top.film) || null,
          });
        }
      });
      let bridesmaids = ranking.filter(
        (c) => c.support.length >= 3 && c.firstPlaceVotes === 0,
      );
      let pedigree = [];
      ranking.forEach((cand) => {
        cand.support.forEach((s) => {
          if (s.allTimeRank && s.allTimeRank <= 25) {
            pedigree.push({
              ownerName: s.ownerName,
              filmTitle: cand.film.title,
              label: `#${s.allTimeRank} All-Time`,
            });
          } else if (s.decadeRank && s.decadeRank <= 10) {
            pedigree.push({
              ownerName: s.ownerName,
              filmTitle: cand.film.title,
              label: `#${s.decadeRank} of the Decade`,
            });
          }
        });
      });

      let ampasBenchmark = null;
      if (academyProfile && academyProfile.ballots.has(ballotKey)) {
        let ampasEntries = [
          ...(academyProfile.ballots.get(ballotKey) || []),
        ].sort((a, b) => a.placement - b.placement);
        let winner =
          ampasEntries.find((e) => e.placement === 1) ||
          ampasEntries[0] ||
          null;
        let matched =
          Boolean(winner && consensusWinner) &&
          communityFilmKey(winner.film) === consensusWinner.key;
        ampasBenchmark = {
          winner,
          nominees: ampasEntries,
          matched,
        };
      }

      return {
        type: "category",
        category,
        participatingProfiles: participating.length,
        ranking,
        consensusCandidates,
        consensusWinner,
        byPerson,
        teasers: buildCategoryTeasers(ranking, participating.length),
        loneWolfWinners,
        bridesmaids,
        pedigree: pedigree.slice(0, 4),
        ampasBenchmark,
      };
    })
    .filter(Boolean)
    .sort((left, right) => dramaticCategorySort(left.category, right.category));

  let warmup = buildWarmupModel(
    humanProfiles.length ? humanProfiles : prepared,
    periodType,
    periodKey,
    categorySlides,
  );
  let finale = buildFinaleModel(
    humanProfiles.length ? humanProfiles : prepared,
    academyProfile,
    categorySlides,
    warmup,
  );

  let slides = [];
  slides.push({
    type: "opening",
    periodType,
    periodKey,
    participants: prepared.map((p) => ({
      slug: p.slug,
      ownerName: p.ownerName,
      isAcademy: p.isAcademy,
    })),
    categoryCount: categorySlides.length,
    uniqueFilmCount: warmup.uniqueFilmCount,
    revealMode,
    ampasMode: effectiveAmpasMode,
  });

  if (includeWarmup && warmup.uniqueFilmCount > 0) {
    slides.push({
      type: "warmupStats",
      periodKey,
      warmup,
    });
    if (warmup.ratingSplits.length || warmup.blindSpots.length) {
      slides.push({
        type: "warmupSplits",
        periodKey,
        ratingSplits: warmup.ratingSplits,
        blindSpots: warmup.blindSpots,
        generousCritic: warmup.generousCritic,
        harshCritic: warmup.harshCritic,
      });
    }
  }

  let majorCategories = new Set([
    "Best Supporting Actor",
    "Best Supporting Actress",
    "Best Lead Actor",
    "Best Lead Actress",
    "Best Director",
    "Best Picture",
  ]);
  let halftimeIndex = categorySlides.findIndex((c) =>
    majorCategories.has(c.category),
  );
  if (halftimeIndex < 2) {
    halftimeIndex = Math.floor(categorySlides.length / 2);
  }

  categorySlides.forEach((catSlide, idx) => {
    if (
      includeIntermission &&
      categorySlides.length >= 4 &&
      idx === halftimeIndex
    ) {
      // Compute halftime standings from categories revealed so far
      let prior = categorySlides.slice(0, idx);
      let halfTally = new Map();
      let mysteryPool = [];
      prior.forEach((c) => {
        if (c.consensusWinner) {
          let rec = halfTally.get(c.consensusWinner.key) || {
            film: c.consensusWinner.film,
            wins: 0,
            categories: [],
          };
          rec.wins += 1;
          rec.categories.push(c.category);
          halfTally.set(c.consensusWinner.key, rec);
        }
        c.ranking.forEach((cand) => {
          if (cand.support.length === 1) {
            mysteryPool.push({
              category: c.category,
              film: cand.film,
              ownerName: cand.support[0].ownerName,
              placement: cand.support[0].placement,
              ratingValue: cand.support[0].ratingValue,
            });
          }
        });
      });
      let leaders = [...halfTally.values()]
        .sort(
          (a, b) =>
            b.wins - a.wins ||
            communityTitleCompare(a.film.title, b.film.title),
        )
        .slice(0, 5);
      // Pick up to 3 distinct-owner mystery picks (prefer #1 or #2 picks)
      let pickedOwners = new Set();
      let mysteries = [];
      mysteryPool
        .sort(
          (a, b) =>
            a.placement - b.placement ||
            communityTitleCompare(a.film.title, b.film.title),
        )
        .forEach((item) => {
          if (mysteries.length >= 3) return;
          if (pickedOwners.has(item.ownerName)) return;
          pickedOwners.add(item.ownerName);
          mysteries.push(item);
        });
      slides.push({
        type: "intermission",
        completedCount: prior.length,
        remainingCount: categorySlides.length - prior.length,
        leaders,
        mysteries,
      });
    }
    slides.push({
      ...catSlide,
      categoryIndex: idx,
      categoryTotal: categorySlides.length,
    });
  });

  if (includeFinale && categorySlides.length) {
    slides.push({
      type: "finaleSuperlatives",
      periodKey,
      finale,
    });
    slides.push({
      type: "finaleBoard",
      periodKey,
      hasAcademy: Boolean(academyProfile),
      winners: categorySlides.map((c) => ({
        category: c.category,
        consensusWinner: c.consensusWinner,
        ampasWinner: c.ampasBenchmark?.winner || null,
        matchedAmpas: c.ampasBenchmark?.matched ?? null,
      })),
    });
  }

  return {
    periodType,
    periodKey,
    periodKeys: eligibleKeys,
    revealMode,
    ampasMode: effectiveAmpasMode,
    hasAcademy: Boolean(academyProfile),
    categories: categorySlides,
    warmup,
    finale,
    slides,
  };
};
