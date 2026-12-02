/** @file Builds validated public archive projections from anonymous Supabase reads for member profiles and Community comparisons without changing the viewer's workspace. */

(function () {
  let PAGE_SIZE = 1000;
  let FILTER_CHUNK_SIZE = 100;

  function posterFromUrl(url, tmdbId) {
    return url
      ? {
          url,
          source: "tmdb",
          sourceUrl: "",
          providerId: tmdbId != null ? String(tmdbId) : "",
          fetchedAt: "",
        }
      : null;
  }

  async function fetchAllPages(buildPage) {
    let rows = [];
    while (true) {
      let from = rows.length;
      let result = await buildPage(from, from + PAGE_SIZE - 1);
      if (result.error) throw result.error;
      let page = result.data || [];
      rows.push(...page);
      if (page.length < PAGE_SIZE) return rows;
    }
  }

  // A profile's rankings in one RPC call, as public_rankings rows. Paging the
  // view instead re-evaluates every ranking per page; it remains the fallback
  // when the RPC fails or is not deployed yet.
  async function fetchPublicRankings(client, slug) {
    try {
      let { data, error } = await client.rpc("read_ranking_projection", {
        p_public_slug: slug,
      });
      if (!error && Array.isArray(data))
        return data.flatMap((ranking) =>
          (ranking.ranking_entries || []).map((entry) => ({
            public_slug: slug,
            scope_type: ranking.scope_type,
            scope: ranking.scope,
            film_id: entry.film_id,
            position: entry.position,
            rank_confirmed: entry.rank_confirmed,
            suppress_all_time_rank: entry.suppress_all_time_rank,
            tie_group_id: entry.tie_group_id,
            tie_group_title: entry.tie_group_title,
          })),
        );
      if (error)
        console.warn?.(
          "read_ranking_projection failed, falling back to paged public rankings",
          error,
        );
    } catch (e) {
      console.warn?.(
        "read_ranking_projection exception, falling back to paged public rankings",
        e,
      );
    }
    return fetchAllPages((from, to) =>
      client
        .from("public_rankings")
        .select("*")
        .eq("public_slug", slug)
        .order("scope_type")
        .order("scope")
        .order("position")
        .order("film_id")
        .range(from, to),
    );
  }

  function chunks(values) {
    let result = [];
    for (let index = 0; index < values.length; index += FILTER_CHUNK_SIZE)
      result.push(values.slice(index, index + FILTER_CHUNK_SIZE));
    return result;
  }

  /**
   * Queries every table this reader needs for one published profile.
   * Separate, narrow selects (not one giant embedded query) so a missing
   * optional section (a user with no personal awards yet, say) can't fail
   * the whole fetch.
   * @param {Object} client Supabase client.
   * @param {string} slug Published profile slug.
   * @returns {Promise<Object>} Raw rows by section.
   */
  window.fetchSupabasePublicProfileSource = async function (client, slug) {
    let [profileResult, films, rankings, awards, tags, watchlist] =
      await Promise.all([
        client
          .from("profiles")
          .select("id, public_slug, display_name")
          .eq("public_slug", slug)
          .maybeSingle(),
        fetchAllPages((from, to) =>
          client
            .from("public_watched_films")
            .select("*")
            .eq("public_slug", slug)
            .order("year")
            .order("title")
            .order("film_id")
            .range(from, to),
        ),
        fetchPublicRankings(client, slug),
        fetchAllPages((from, to) =>
          client
            .from("public_personal_awards")
            .select("*")
            .eq("public_slug", slug)
            .order("nomination_id")
            .order("recipient_name")
            .range(from, to),
        ),
        fetchAllPages((from, to) =>
          client
            .from("public_profile_tags")
            .select("*")
            .eq("public_slug", slug)
            .order("film_id")
            .order("name")
            .range(from, to),
        ),
        fetchAllPages((from, to) =>
          client
            .from("public_watchlists")
            .select("*")
            .eq("public_slug", slug)
            .order("position")
            .order("film_id")
            .range(from, to),
        ),
      ]);
    if (profileResult.error) throw profileResult.error;
    return {
      profile: profileResult.data,
      films,
      rankings,
      awards,
      tags,
      watchlist,
    };
  };

  /**
   * Resolves director names for a set of films from the already
   * anon-readable `credits`/`people` tables (issue #405's original
   * projection opened both) - `public_watched_films` itself carries no
   * credit info, so this is a second, narrow query rather than a wider
   * view.
   * @param {Object} client Supabase client.
   * @param {string[]} filmIds Film ids to resolve directors for.
   * @returns {Promise<Map<string, string[]>>} filmId -> director names.
   */
  async function fetchDirectorsByFilm(client, filmIds) {
    let directors = new Map();
    if (!filmIds.length) return directors;
    for (let filmIdChunk of chunks(filmIds)) {
      let rows = await fetchAllPages((from, to) =>
        client
          .from("credits")
          .select("film_id, role, billing_order, people(name)")
          .in("film_id", filmIdChunk)
          .eq("role", "director")
          .order("film_id")
          .order("billing_order")
          .range(from, to),
      );
      rows.forEach((row) => {
        let name = row.people?.name;
        if (!name) return;
        let list = directors.get(row.film_id) || [];
        list.push(name);
        directors.set(row.film_id, list);
      });
    }
    return directors;
  }

  async function fetchFranchisesByFilm(client, filmIds) {
    let byFilm = new Map();
    if (!filmIds.length) return byFilm;
    let franchises = await fetchAllPages((from, to) =>
      client
        .from("franchises")
        .select("id, name, parent_id")
        .order("id")
        .range(from, to),
    );
    let franchiseById = new Map(franchises.map((row) => [row.id, row]));
    for (let filmIdChunk of chunks(filmIds)) {
      let memberships = await fetchAllPages((from, to) =>
        client
          .from("film_franchises")
          .select("film_id, franchise_id, position")
          .in("film_id", filmIdChunk)
          .order("film_id")
          .order("position")
          .range(from, to),
      );
      memberships.forEach((membership) => {
        let franchise = franchiseById.get(membership.franchise_id);
        if (!franchise) return;
        let parentChainIds = [];
        let parentChainNames = [];
        let current = franchise;
        let guard = 0;
        while (current?.parent_id && guard++ < 20) {
          let parent = franchiseById.get(current.parent_id);
          if (!parent) break;
          parentChainIds.unshift(parent.id);
          parentChainNames.unshift(parent.name);
          current = parent;
        }
        let parentId = franchise.parent_id || "";
        let parentName = parentId
          ? franchiseById.get(parentId)?.name || ""
          : "";
        let list = byFilm.get(membership.film_id) || [];
        list.push({
          id: franchise.id,
          name: franchise.name,
          parentId,
          parentName,
          parentIds: parentId ? [parentId] : [],
          parentNames: parentId ? [parentName] : [],
          parentChainIds,
          parentChainNames,
          rank: membership.position ?? null,
        });
        byFilm.set(membership.film_id, list);
      });
    }
    return byFilm;
  }

  /**
   * Builds `{years, watchedFilms}` - buildPublicProjection()'s two
   * per-film input sections - from the raw Supabase rows. Bucketing
   * mirrors the app's own established rule (README's Award Model
   * section, `posters.js`'s bucket-reclassification): a real "Film"
   * belongs in the year archive, anything else (documentary/TV/short/
   * standalone) belongs in the flat watchedFilms ("Shorts, docs & TV") list.
   * Pure - no Supabase client or DOM - exposed on window so it's directly
   * testable with plain row fixtures, matching
   * supabase-legacy-hydration.js's own established pattern.
   * @param {{films: Object[], rankings: Object[], awards: Object[], tags?: Object[]}} source
   *   `fetchPublicProfileSource()`'s result (minus `profile`).
   * @param {Map<string, string[]>} directorsByFilm From `fetchDirectorsByFilm()`.
   * @param {Map<string, Object[]>} franchisesByFilm From `fetchFranchisesByFilm()`.
   * @returns {{years: Object, watchedFilms: Object[]}}
   */
  window.buildPublicProfileYearsFromSupabase = function (
    source,
    directorsByFilm = new Map(),
    franchisesByFilm = new Map(),
  ) {
    let tagsByFilm = new Map();
    (source.tags || []).forEach((row) => {
      let names = tagsByFilm.get(row.film_id) || [];
      if (!names.includes(row.name)) names.push(row.name);
      tagsByFilm.set(row.film_id, names);
    });
    let filmsById = new Map();
    source.films.forEach((row) => {
      let directors = directorsByFilm.get(row.film_id) || [];
      filmsById.set(row.film_id, {
        id: row.film_id,
        title: row.title,
        year: row.year != null ? String(row.year) : "",
        tmdbId:
          row.tmdb_tv_ref || (row.tmdb_id != null ? String(row.tmdb_id) : ""),
        director: directors.join(", "),
        directors,
        country: row.country || "",
        primaryCountry: row.primary_country || "",
        medium: row.medium || "unknown",
        screenplayType: row.screenplay_type || "unknown",
        adaptationSource: row.adaptation_source || "",
        swedishTitle: row.swedish_title || "",
        type: row.type || "",
        runtimeMinutes: row.runtime_minutes || null,
        letterboxdUrl: row.letterboxd_url || "",
        poster: posterFromUrl(row.poster_url, row.tmdb_tv_ref || row.tmdb_id),
        ratingValue: row.rating != null ? Number(row.rating) : null,
        ratingModifier: row.rating_modifier || "",
        rating:
          row.rating != null
            ? window.renderFilmRating?.({
                ratingValue: Number(row.rating),
                ratingModifier: row.rating_modifier || "",
              }) || ""
            : "",
        dateWatched: row.date_watched || "",
        platform: row.platform || "",
        views: row.views || null,
        awards: [],
        tags: tagsByFilm.get(row.film_id) || [],
        franchises: franchisesByFilm.get(row.film_id) || [],
      });
    });

    filmsById.forEach((film) => {
      film.rankConfirmedByScope = {
        years: false,
        decades: false,
        centuries: false,
        allTime: false,
      };
      film.rankConfirmed = false;
    });
    let allTimeFilms = [];
    // Positions are fractional/lexicographic sort keys, not rank numbers -
    // assign 1-based ranks per individual scope by sorted position order,
    // matching supabase-legacy-hydration.js's own index-based approach.
    let byScope = new Map();
    source.rankings.forEach((entry) => {
      if (!filmsById.has(entry.film_id)) return;
      let key = `${entry.scope_type}\u0000${entry.scope}`;
      let list = byScope.get(key) || [];
      list.push(entry);
      byScope.set(key, list);
    });
    byScope.forEach((entries) => {
      let scopeType = entries[0]?.scope_type;
      let rankField = window.RANK_FIELD_BY_SCOPE_TYPE[scopeType];
      entries
        .slice()
        .sort((a, b) =>
          a.position < b.position ? -1 : a.position > b.position ? 1 : 0,
        )
        .forEach((entry, index) => {
          let film = filmsById.get(entry.film_id);
          if (rankField) film[rankField] = index + 1;
          if (rankField)
            film.rankConfirmedByScope[scopeType] =
              entry.rank_confirmed !== false;
          if (scopeType !== "allTime") return;
          film.rankConfirmed = entry.rank_confirmed !== false;
          film.suppressAllTimeRank = Boolean(entry.suppress_all_time_rank);
          if (entry.tie_group_id) {
            film.rankingGroupId = entry.tie_group_id;
            film.rankingGroupTitle = entry.tie_group_title || "";
          }
          if (scopeType === "allTime") allTimeFilms.push(film);
        });
    });

    let awardsByNomination = new Map();
    source.awards.forEach((row) => {
      if (!filmsById.has(row.film_id)) return;
      let award = awardsByNomination.get(row.nomination_id);
      if (!award) {
        award = {
          filmId: row.film_id,
          category: row.category,
          placement: row.placement,
          year: row.scope,
          periodType: row.scope_type,
          recipients: [],
          recipientText: "",
          detail: row.detail || "",
        };
        awardsByNomination.set(row.nomination_id, award);
      }
      if (
        row.recipient_name &&
        !award.recipients.some((entry) => entry.name === row.recipient_name)
      )
        award.recipients.push({
          name: row.recipient_name,
          personId:
            row.person_id ||
            window.normalizePersonName?.(row.recipient_name) ||
            row.recipient_name,
        });
    });
    awardsByNomination.forEach((award) => {
      let film = filmsById.get(award.filmId);
      delete award.filmId;
      award.recipientText = award.recipients
        .map((recipient) => recipient.name)
        .join(", ");
      film.awards.push(award);
    });

    let years = {};
    let watchedFilms = [];
    filmsById.forEach((film) => {
      if (film.type === "Film" && /^\d{4}$/.test(film.year)) {
        years[film.year] ||= { films: [] };
        years[film.year].films.push(film);
      } else {
        watchedFilms.push(film);
      }
    });
    if (allTimeFilms.length)
      years.alltime = { periodType: "allTime", films: allTimeFilms };
    return { years, watchedFilms };
  };

  /**
   * Builds one published profile's validated public projection straight
   * from Supabase, without touching `window.state` - the shared fetch/build
   * core for member profiles and Community comparison/ceremony views.
   * Results stay independent of the viewer's global archive state.
   * @param {string} slug Profile slug to load.
   * @returns {Promise<{ok: boolean, id?: string, slug?: string, ownerName?: string, data?: Object, error?: string, detail?: string}>}
   */
  window.fetchSupabasePublicProfileProjection = async function (slug) {
    let ready;
    let source;
    try {
      ready = await window.ensureSupabasePublicClient?.();
      if (!ready) return { ok: false, error: "offline" };
      source = await window.fetchSupabasePublicProfileSource(
        ready.client,
        slug,
      );
    } catch (err) {
      return {
        ok: false,
        error: "unavailable",
        detail: String(err?.message || err),
      };
    }
    if (!source.profile) return { ok: false, error: "not-found" };
    let directorsByFilm;
    let franchisesByFilm;
    try {
      let filmIdSet = new Set(source.films.map((row) => row.film_id));
      (source.watchlist || []).forEach((row) => filmIdSet.add(row.film_id));
      let filmIds = Array.from(filmIdSet);
      [directorsByFilm, franchisesByFilm] = await Promise.all([
        fetchDirectorsByFilm(ready.client, filmIds),
        fetchFranchisesByFilm(ready.client, filmIds),
      ]);
    } catch (err) {
      return {
        ok: false,
        error: "unavailable",
        detail: String(err?.message || err),
      };
    }
    let { years, watchedFilms } = window.buildPublicProfileYearsFromSupabase(
      source,
      directorsByFilm,
      franchisesByFilm,
    );
    let watchlist = (source.watchlist || []).map((row, index) => {
      let directors = directorsByFilm.get(row.film_id) || [];
      return {
        id: row.film_id,
        supabaseFilmId: row.film_id,
        supabaseWatchlistPosition: row.position || "",
        supabaseWatchlistUpdatedAt: row.updated_at || "",
        title: row.title,
        year: row.year != null ? String(row.year) : "",
        letterboxdUrl: row.letterboxd_url || "",
        added: row.added_at ? String(row.added_at).slice(0, 10) : "",
        tmdbId:
          row.tmdb_tv_ref || (row.tmdb_id != null ? String(row.tmdb_id) : ""),
        swedishTitle: row.swedish_title || "",
        tier: row.tier || "",
        tierModifier: row.tier_modifier || "",
        order: index + 1,
        director: directors.join(", "),
        directors,
        directorIds: [],
        directorUncredited: [],
        country: row.country || "",
        primaryCountry: row.primary_country || "",
        originalLanguage: "",
        medium: row.medium || "unknown",
        screenplayType: row.screenplay_type || "unknown",
        runtimeMinutes: row.runtime_minutes || null,
        adaptationSource: row.adaptation_source || "",
        platform: "",
        tags: [],
        franchises: franchisesByFilm.get(row.film_id) || [],
        poster: posterFromUrl(row.poster_url, row.tmdb_tv_ref || row.tmdb_id),
      };
    });
    let projection = window.buildPublicProjection(
      {
        years,
        watchedFilms,
        watchlist,
        officialResults: window.OSKARS_BUNDLED_OFFICIAL_RESULTS || {},
      },
      {},
    );
    try {
      window.assertPublicData(projection);
    } catch (err) {
      return {
        ok: false,
        error: "invalid",
        detail: String(err?.message || err),
      };
    }
    return {
      ok: true,
      id: source.profile.id,
      slug: source.profile.public_slug || slug,
      ownerName: source.profile.display_name || slug,
      data: projection,
    };
  };
})();
