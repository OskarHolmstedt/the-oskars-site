/**
 * @file Reshapes the raw Supabase rows from
 * `window.loadSupabaseLegacyHydrationSource()` into the same `window.state`
 * shape (`state.years`, `state.watchedOther`, `state.watchlist`, and profile name)
 * the established page controllers already expect - so their
 * existing, already-tested rendering logic (and `rebuildAggregates()`,
 * `rebuildPeopleIndex()`, `rebuildFranchiseIndex()`, all pure functions over
 * `window.state`) keeps working unmodified, just fed by Supabase data
 * instead of Firestore/IndexedDB (issues #438, #440). It also builds the
 * existing shared-film discovery contract from Supabase catalog rows. Pure
 * and Node-testable - no Supabase client, no DOM.
 *
 * Deliberately does not populate `state.projects`,
 * `state.entityNotes`, `state.localRanks`,
 * `state.declinedOfficialWatchlistAdds`, `state.franchiseLinks`,
 * `state.rejectedPersonAliases`, or `state.opinionRebuildSession` - each
 * either has no Supabase table yet or belongs to a collection-page cutover
 * tracked separately by issue #439.
 */

(function () {
  /**
   * Returns the state that the entry loader has already hydrated from
   * Supabase. This preserves established controller startup calls without
   * installing the IndexedDB-backed persistence module on hydrated routes.
   * @returns {Promise<Object>} The current hydrated application state.
   */
  window.load = async function () {
    return window.state;
  };

  /**
   * Reports whether a film is a non-feature title ("Shorts, docs & TV"):
   * its type is set and isn't "Film", and the viewer hasn't ranked it
   * anywhere. A ranked TV film or anthology stays in the ranked archive, since
   * its type is a classification, not a reason to exclude it. A watchlisted
   * or unseen film has no rank, so for it the type alone decides.
   * read_film_catalog_page() applies the same rule in SQL.
   * @param {FilmRecord} film Watched film, watchlist item, or catalog record.
   * @returns {boolean} Whether the film is a non-feature title.
   */
  window.isNonFeatureFilm = function (film) {
    let type = String(film?.type || "")
      .trim()
      .toLowerCase();
    if (!type || type === "film") return false;
    let runtime = Number(
      film?.runtimeMinutes || film?.["runtime_minutes"] || 0,
    );
    if (type === "short" && runtime > 40) return false;
    return !(
      Number(film.allTimeRank) > 0 ||
      Number(film.yearRank) > 0 ||
      Number(film.decadeRank) > 0 ||
      Number(film.centuryRank) > 0
    );
  };

  /**
   * Reshapes the shared Supabase film catalog into the discovery archive
   * contract used by period Shared view, global search, and preview pages.
   * @param {Object[]} films Raw shared `films` rows with credit and membership joins.
   * @param {Object[]} [franchiseRows] Full shared franchise catalog.
   * @returns {Record<string, Object>} Shared film records keyed by TMDB identity, falling back to the catalog UUID.
   */
  window.buildSharedFilmArchiveFromSupabase = function (
    films,
    franchiseRows = [],
  ) {
    let archive = {};
    let franchiseChains = buildFranchiseChains(franchiseRows);
    (films || []).forEach((film) => {
      let tmdbId = String(film.tmdb_tv_ref || film.tmdb_id || "");
      if (!tmdbId && !film.id) return;
      let people = {};
      (film.credits || []).forEach((credit) => {
        let name = credit.people?.name;
        if (!name) return;
        let id = window.normalizePersonName?.(name) || name;
        let profession =
          credit.role === "director"
            ? "Director"
            : String(credit.role || "").trim();
        if (!profession) return;
        people[id] ||= { name, professions: [], supabasePersonIds: [] };
        let supabasePersonId = credit.people?.id;
        if (
          supabasePersonId &&
          !people[id].supabasePersonIds.includes(supabasePersonId)
        )
          people[id].supabasePersonIds.push(supabasePersonId);
        if (!people[id].professions.includes(profession))
          people[id].professions.push(profession);
      });
      archive[tmdbId || film.id] = {
        id: film.id,
        tmdbId,
        title: film.title,
        year: film.year != null ? String(film.year) : "",
        poster: film.poster_url
          ? {
              url: film.poster_url,
              source: "tmdb",
              sourceUrl: "",
              providerId: tmdbId,
              fetchedAt: "",
            }
          : null,
        country: film.country || "",
        primaryCountry: film.primary_country || "",
        originalLanguage: film.original_language || "",
        runtimeMinutes: film.runtime_minutes || null,
        swedishTitle: film.swedish_title || "",
        medium: film.medium || "unknown",
        type: film.type || "",
        format: film.format || undefined,
        mode: film.mode || undefined,
        madeForTv:
          film.made_for_tv === undefined
            ? undefined
            : Boolean(film.made_for_tv),
        isPerformance:
          film.is_performance === undefined
            ? undefined
            : Boolean(film.is_performance),
        screenplayType: film.screenplay_type || "unknown",
        adaptationSource: film.adaptation_source || "",
        letterboxdUrl: film.letterboxd_url || "",
        people,
        franchises: (film.film_franchises || [])
          .map((membership) =>
            reshapeFranchiseMembership(membership, franchiseChains),
          )
          .filter(Boolean),
      };
    });
    return archive;
  };

  /**
   * Builds an id -> franchise row map plus a parent-chain walker, from the
   * full franchise catalog (not just what's embedded per film, so a chain
   * resolves correctly even through an ancestor with no film of its own).
   * @param {Object[]} franchiseRows Raw `franchises` rows (id, name, parent_id).
   * @returns {{byId: Map, chainFor: function}}
   */
  function buildFranchiseChains(franchiseRows) {
    let byId = new Map();
    (franchiseRows || []).forEach((row) => byId.set(row.id, row));
    function chainFor(id) {
      let ids = [];
      let names = [];
      let current = byId.get(id);
      let guard = 0;
      while (current?.parent_id && guard++ < 20) {
        let parent = byId.get(current.parent_id);
        if (!parent) break;
        ids.unshift(parent.id);
        names.unshift(parent.name);
        current = parent;
      }
      return { ids, names };
    }
    return { byId, chainFor };
  }
  // Exposed for other Supabase-backed pages that reshape a single film's
  // franchise memberships outside the bulk hydration pass (e.g. film.js's
  // watchlisted-detail branch, issue #439/#457).
  window.buildSupabaseFranchiseChains = buildFranchiseChains;

  /**
   * Reshapes one embedded `film_franchises` row into a `FranchiseMembership`.
   * @param {Object} membership Raw `{franchises: {id, name, parent_id}}` row.
   * @param {{byId: Map, chainFor: function}} chains From `buildFranchiseChains`.
   * @returns {Object|null}
   */
  function reshapeFranchiseMembership(membership, chains) {
    let franchise = membership?.franchises;
    if (!franchise) return null;
    let { ids: parentChainIds, names: parentChainNames } = chains.chainFor(
      franchise.id,
    );
    let parentId = franchise.parent_id || "";
    let parentName = parentId ? chains.byId.get(parentId)?.name || "" : "";
    return {
      id: franchise.id,
      name: franchise.name,
      parentId,
      parentName,
      parentIds: parentId ? [parentId] : [],
      parentNames: parentId ? [parentName] : [],
      parentChainIds,
      parentChainNames,
      rank: null,
    };
  }

  /**
   * Reshapes one Supabase `films` row (with embedded credits/tags/
   * franchises) into the shared, opinion-free part of a `FilmRecord`.
   * @param {Object} film Raw `films` row.
   * @param {{byId: Map, chainFor: function}} chains From `buildFranchiseChains`.
   * @returns {Object} Partial FilmRecord.
   */
  function reshapeSharedFilmFields(film, chains) {
    let directorCredits = (film.credits || []).filter(
      (credit) => credit.role === "director",
    );
    let directors = directorCredits
      .map((credit) => credit.people?.name)
      .filter(Boolean);
    // credits.person_id is a real, already-correct foreign key (issue
    // #633) - carried through here (not just the display name) so a
    // consumer can look a director up by id instead of re-deriving
    // identity from name text. Index-aligned with `directors` above (both
    // filtered from the same list, in the same order) rather than a
    // name->id map, since a real duplicate-named-director film is exactly
    // the case an id map would silently collapse.
    let directorIds = directorCredits
      .filter((credit) => credit.people?.name)
      .map((credit) => credit.people?.id || null);
    // Index-aligned with directors/directorIds (issue #784): true for a
    // director credit the owner added that TMDB's credits don't list.
    let directorUncredited = directorCredits
      .filter((credit) => credit.people?.name)
      .map((credit) => Boolean(credit.uncredited));
    let tags = (film.film_tags || [])
      .map((entry) => entry.tags?.name)
      .filter(Boolean);
    let franchises = (film.film_franchises || [])
      .map((entry) => reshapeFranchiseMembership(entry, chains))
      .filter(Boolean);
    return {
      // Overwritten by addFilmToStore()'s own makeFilmId() for every
      // caller that runs through rebuildAggregates() (the 15 read-only
      // pages, issue #438) - kept as the real Supabase id for callers
      // that render these records directly without that pipeline
      // (tag.html, issue #439), so shared film-card/table helpers'
      // default filmPageUrl(film.id) link resolves once film.html itself
      // cuts over to Supabase and starts using the same real ids.
      id: film.id,
      supabaseFilmId: film.id,
      title: film.title,
      year: film.year != null ? String(film.year) : "",
      director: directors.join(", "),
      directors,
      directorIds,
      directorUncredited,
      tmdbId:
        film.tmdb_tv_ref || (film.tmdb_id != null ? String(film.tmdb_id) : ""),
      country: film.country || "",
      primaryCountry: film.primary_country || "",
      originalLanguage: film.original_language || "",
      medium: film.medium || "unknown",
      screenplayType: film.screenplay_type || "unknown",
      adaptationSource: film.adaptation_source || "",
      swedishTitle: film.swedish_title || "",
      type: film.type || "",
      format: film.format || undefined,
      mode: film.mode || undefined,
      madeForTv:
        film.made_for_tv === undefined ? undefined : Boolean(film.made_for_tv),
      isPerformance:
        film.is_performance === undefined
          ? undefined
          : Boolean(film.is_performance),
      runtimeMinutes: film.runtime_minutes || null,
      letterboxdUrl: film.letterboxd_url || "",
      poster: film.poster_url
        ? {
            url: film.poster_url,
            source: "tmdb",
            sourceUrl: "",
            providerId:
              film.tmdb_tv_ref ||
              (film.tmdb_id != null ? String(film.tmdb_id) : ""),
            fetchedAt: "",
          }
        : null,
      tags,
      franchises,
      awards: [],
    };
  }

  /**
   * Reshapes one `watched` row (with its joined `films`) into a `FilmRecord`
   * - rank fields and awards are attached in later passes.
   * @param {Object} row Raw `watched` row.
   * @param {{byId: Map, chainFor: function}} chains From `buildFranchiseChains`.
   * @returns {Object|null}
   */
  window.supabaseLegacyHydrationFilmFromWatched = function (row, chains) {
    if (!row?.films) return null;
    let record = reshapeSharedFilmFields(row.films, chains);
    record.supabaseWatchedId = row.id;
    record.supabaseWatchedUpdatedAt = row.updated_at || "";
    if (row.rating != null) {
      record.ratingValue = Number(row.rating);
      record.ratingModifier = row.rating_modifier || "";
      record.rating = window.renderFilmRating?.(record) || "";
    }
    record.dateWatched = row.date_watched || "";
    record.review = row.review || "";
    record.wantToRewatch = Boolean(row.want_to_rewatch);
    record.rewatchTier = row.rewatch_tier || "";
    record.rewatchTierModifier = row.rewatch_tier_modifier || "";
    record.rewatchPosition = row.rewatch_position ?? null;
    record.musicScore = row.music_score || "";
    record.musicRating = row.music_rating || "";
    record.musicRatingValue = row.music_rating_value ?? null;
    record.views = row.views || null;
    record.platform = row.platform || "";
    return record;
  };

  /**
   * Reshapes one `watchlist` row (with its joined `films`) into a
   * `WatchlistItem`. The legacy numeric `order` is the row's own `order`
   * when a subset read supplies its whole-watchlist position, and otherwise
   * its array position (already sorted ascending by the fractional
   * `position` key) - 1-based,
   * matching every other WatchlistItem producer in the codebase
   * (watchlists.js/watched-films.js's own `index + 1`). compareWatchlistItemsBy's
   * default "order" sort does `Number(item.order || 999999)` - a 0-based
   * first item would be falsy-zero'd into sorting dead last instead of
   * first, a real bug found live via tag.html's watchlist-reorder
   * verification (issue #439) that would have equally affected every
   * already-shipped #438 hydrated page's watchlist rendering.
   * @param {Object} row Raw `watchlist` row.
   * @param {number} index Position in the already-ordered watchlist array.
   * @param {{byId: Map, chainFor: function}} chains From `buildFranchiseChains`.
   * @returns {Object|null}
   */
  window.supabaseLegacyHydrationWatchlistItem = function (row, index, chains) {
    if (!row?.films) return null;
    let shared = reshapeSharedFilmFields(row.films, chains);
    return {
      id: row.id,
      supabaseFilmId: shared.supabaseFilmId,
      supabaseWatchlistUpdatedAt: row.updated_at || "",
      supabaseWatchlistPosition: row.position || "",
      title: shared.title,
      year: shared.year,
      letterboxdUrl: shared.letterboxdUrl,
      added: row.added_at ? String(row.added_at).slice(0, 10) : "",
      tmdbId: shared.tmdbId,
      swedishTitle: shared.swedishTitle,
      tier: row.tier || "",
      tierModifier: row.tier_modifier || "",
      order:
        row.order !== undefined
          ? row.order
          : row.position != null && row.position !== ""
            ? index != null
              ? index + 1
              : null
            : null,
      director: shared.director,
      directors: shared.directors,
      directorIds: shared.directorIds,
      directorUncredited: shared.directorUncredited,
      country: shared.country,
      primaryCountry: shared.primaryCountry,
      originalLanguage: shared.originalLanguage,
      medium: shared.medium,
      type: shared.type || "",
      format: shared.format,
      mode: shared.mode,
      madeForTv: shared.madeForTv,
      isPerformance: shared.isPerformance,
      screenplayType: shared.screenplayType,
      runtimeMinutes: shared.runtimeMinutes,
      adaptationSource: shared.adaptationSource,
      platform: "",
      tags: shared.tags,
      franchises: shared.franchises,
      poster: shared.poster,
    };
  };

  /**
   * Builds the film collections, person portraits, and profile name from raw Supabase
   * rows - the exact fields `window.state` needs assigned before
   * `rebuildAggregates()` runs. Pure; call sites own actually mutating
   * `window.state` and calling `rebuildAggregates()` afterward.
   * @param {Object} source Result of `window.loadSupabaseLegacyHydrationSource()`.
   * @returns {{years: Object, watchedOther: Object[], watchlist: Object[], personPortraits: Record<string, PosterRecord>, personSupabaseIds: Record<string, string>, publicProfileDisplayName: string}}
   */
  window.buildLegacyStateFromSupabaseHydration = function (source) {
    let chains = buildFranchiseChains(source.franchises);
    let filmsBySupabaseId = new Map();

    (source.watched || []).forEach((row) => {
      let film = window.supabaseLegacyHydrationFilmFromWatched(row, chains);
      if (film) filmsBySupabaseId.set(film.supabaseFilmId, film);
    });

    filmsBySupabaseId.forEach((film) => {
      film.rankConfirmedByScope = {
        years: false,
        decades: false,
        centuries: false,
        allTime: false,
      };
      film.rankConfirmed = false;
    });
    let allTimeFilms = [];
    (source.rankings || []).forEach((ranking) => {
      let rankField = window.RANK_FIELD_BY_SCOPE_TYPE[ranking.scope_type];
      (ranking.ranking_entries || []).forEach((entry, index) => {
        let film = filmsBySupabaseId.get(entry.film_id);
        if (!film) return;
        // An explicit rank (read_ranking_positions(), issue #633) wins over
        // the array index - a compact read only carries a film's own
        // entries, so its index isn't its position in the whole ranking.
        if (rankField) film[rankField] = entry.rank ?? index + 1;
        if (rankField)
          film.rankConfirmedByScope[ranking.scope_type] =
            entry.rank_confirmed !== false;
        if (ranking.scope_type !== "allTime") return;
        film.rankConfirmed = entry.rank_confirmed !== false;
        film.suppressAllTimeRank = Boolean(entry.suppress_all_time_rank);
        if (entry.tie_group_id) {
          film.rankingGroupId = entry.tie_group_id;
          film.rankingGroupTitle = entry.tie_group_title || "";
        }
        if (ranking.scope_type === "allTime") allTimeFilms.push(film);
      });
    });

    (source.personalAwards || []).forEach((award) => {
      (award.personal_nominations || []).forEach((nomination) => {
        let film = filmsBySupabaseId.get(nomination.film_id);
        if (!film) {
          console.warn?.(
            `Personal nomination ${nomination.id || nomination.category} dropped: film_id "${nomination.film_id}" not found in watched records.`,
          );
          return;
        }
        let recipients = (nomination.personal_nomination_recipients || []).map(
          (recipient) => ({
            name: recipient.recipient_name,
            personId:
              window.normalizePersonName?.(recipient.recipient_name) ||
              recipient.recipient_name,
            supabasePersonId: recipient.person_id || null,
          }),
        );
        film.awards.push({
          supabaseNominationId: nomination.id || "",
          category: nomination.category,
          placement: nomination.placement,
          year: award.scope,
          periodType: award.scope_type,
          recipients,
          recipientText: recipients.map((r) => r.name).join(", "),
          detail: nomination.detail || "",
        });
      });
    });

    let years = {};
    let watchedOther = [];
    filmsBySupabaseId.forEach((film) => {
      if (window.isNonFeatureFilm(film)) {
        watchedOther.push(film);
        return;
      }
      if (!film.year) return;
      years[film.year] ||= { films: [] };
      years[film.year].films.push(film);
    });
    years.alltime = {
      periodType: "allTime",
      films: allTimeFilms.filter((film) => !window.isNonFeatureFilm(film)),
    };

    // A subset of the watchlist when that is all this page loaded (issue
    // #633), kept in Postgres's order so tier/order sorting is unchanged.
    // A page loads at most one subset: merging two would need the
    // database's collation-dependent position order.
    let watchlistRows = source.watchlist;
    if (source.domains && !source.domains.includes("watchlist")) {
      let subset = Object.keys(
        window.SUPABASE_HYDRATION_SUBSET_DOMAINS || {},
      ).find((domain) => source.domains.includes(domain));
      watchlistRows = subset ? source[subset] : [];
    }
    // Ranked numbering is tier-major, matching read_watchlist_page()'s
    // abs_order (tier grade, then position): a stable sort by tier grade
    // keeps the database's collation-dependent position order within each
    // tier without re-comparing position strings client-side.
    let tierGrade = window.watchlistTierGrade || (() => 0);
    let rankedRows = (watchlistRows || []).filter(
      (row) => row.position != null && row.position !== "",
    );
    rankedRows = rankedRows
      .map((row, arrival) => ({ row, arrival }))
      .sort(
        (a, b) =>
          tierGrade(a.row.tier, a.row.tier_modifier) -
            tierGrade(b.row.tier, b.row.tier_modifier) || a.arrival - b.arrival,
      )
      .map((entry) => entry.row);
    let rankedIndexById = new Map(rankedRows.map((row, i) => [row.id, i]));
    let watchlist = (watchlistRows || [])
      .map((row) => {
        let index = rankedIndexById.has(row.id)
          ? rankedIndexById.get(row.id)
          : null;
        return window.supabaseLegacyHydrationWatchlistItem(row, index, chains);
      })
      .filter(Boolean);

    let personPortraits = {};
    // slug -> people.id for people rows already loaded (issue #633); a slug
    // shared by two different rows is recorded as null (ambiguous).
    let personSupabaseIds = {};
    (source.people || []).forEach((person) => {
      let id = window.normalizePersonName(person.name);
      if (id && person.id)
        personSupabaseIds[id] =
          id in personSupabaseIds && personSupabaseIds[id] !== person.id
            ? null
            : person.id;
      let portrait = window.normalizePosterRecord({
        url: person.portrait_url,
        source: person.portrait_source,
        sourceUrl: person.portrait_source_url,
        providerId: person.portrait_provider_id,
        fetchedAt: person.portrait_fetched_at,
      });
      if (id && portrait) personPortraits[id] = portrait;
    });

    return {
      years,
      watchedOther,
      watchlist,
      personPortraits,
      personSupabaseIds,
      publicProfileDisplayName: source.profile?.display_name || "",
    };
  };
})();
