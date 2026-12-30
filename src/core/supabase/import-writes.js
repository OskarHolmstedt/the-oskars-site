/**
 * @file Persists Letterboxd and IMDb import proposals directly to Supabase
 * (`watched`, `tags`/`film_tags`, and `watchlist`) without legacy
 * `window.state` full-archive diffing or `window.save` monkeypatching.
 */

(function () {
  /** @type {Promise<unknown>} */
  let importWriteChain = Promise.resolve();

  function positionFor(index) {
    return String((index + 1) * 1000).padStart(12, "0");
  }

  function ratingValue(film) {
    let numeric = Number(film?.ratingValue);
    if (numeric > 0) return numeric;
    return Number(window.parseFilmRating?.(film?.rating)?.value) || null;
  }

  function watchedPayload(film) {
    return {
      rating: ratingValue(film),
      rating_modifier:
        film.ratingModifier ||
        window.parseFilmRating?.(film.rating)?.modifier ||
        null,
      date_watched: film.dateWatched || null,
      review: film.review || null,
      want_to_rewatch: Boolean(film.wantToRewatch),
      rewatch_tier: film.rewatchTier || null,
      rewatch_tier_modifier: film.rewatchTierModifier || null,
      rewatch_position: film.rewatchPosition ?? null,
      music_score: film.musicScore || null,
      music_rating: film.musicRating || null,
      music_rating_value: film.musicRatingValue ?? null,
      views: Number(film.views) > 0 ? Number(film.views) : null,
      platform: film.platform || null,
    };
  }

  function sourceWatchedPayload(row) {
    return {
      rating: row.rating == null ? null : Number(row.rating),
      rating_modifier: row.rating_modifier || null,
      date_watched: row.date_watched || null,
      review: row.review || null,
      want_to_rewatch: Boolean(row.want_to_rewatch),
      rewatch_tier: row.rewatch_tier || null,
      rewatch_tier_modifier: row.rewatch_tier_modifier || null,
      rewatch_position: row.rewatch_position ?? null,
      music_score: row.music_score || null,
      music_rating: row.music_rating || null,
      music_rating_value: row.music_rating_value ?? null,
      views: row.views || null,
      platform: row.platform || null,
    };
  }

  function catalogPayload(record) {
    let posterUrl = record?.poster?.url || record?.poster_url || null;
    return {
      p_tmdb_id: Number(record?.tmdbId || record?.tmdb_id) || null,
      p_title: String(record?.title || "").trim(),
      p_year: Number(record?.year) || null,
      p_medium: record?.medium || null,
      p_type: record?.type || null,
      p_runtime_minutes: Number(record?.runtimeMinutes) || null,
      p_country: record?.country || null,
      p_primary_country: record?.primaryCountry || null,
      p_poster_url: posterUrl,
      p_swedish_title: record?.swedishTitle || null,
      p_genre: record?.genre || null,
      p_screenplay_type: ["original", "adapted"].includes(
        record?.screenplayType,
      )
        ? record.screenplayType
        : null,
      p_adaptation_source: record?.adaptationSource || null,
      p_letterboxd_url: record?.letterboxdUrl || null,
    };
  }

  async function resolveFilmId(
    client,
    record,
    peopleNotAdded = [],
    knownCatalog = null,
  ) {
    if (record?.supabaseFilmId) return record.supabaseFilmId;
    if (!String(record?.title || "").trim())
      throw new Error("A film title is required before it can be saved.");

    if (knownCatalog) {
      let known = window.filmTmdbIdentity?.(record?.tmdbId);
      if (known && knownCatalog.byTmdbId?.has(String(known))) {
        record.supabaseFilmId = knownCatalog.byTmdbId.get(String(known));
        return record.supabaseFilmId;
      }
      if (record?.title) {
        let titleKey = `${record.title.trim().toLowerCase()}:${record.year ?? ""}`;
        if (knownCatalog.byTitleYear?.has(titleKey)) {
          record.supabaseFilmId = knownCatalog.byTitleYear.get(titleKey);
          return record.supabaseFilmId;
        }
      }
    }

    let { filmId } = await window.resolveSupabaseCatalogFilm(
      client,
      record,
      catalogPayload(record),
    );
    if (!filmId) return null;
    record.supabaseFilmId = filmId;

    if (knownCatalog) {
      let known = window.filmTmdbIdentity?.(record?.tmdbId);
      if (known) knownCatalog.byTmdbId?.set(String(known), filmId);
      if (record?.title) {
        let titleKey = `${record.title.trim().toLowerCase()}:${record.year ?? ""}`;
        knownCatalog.byTitleYear?.set(titleKey, filmId);
      }
    }

    let directors = record?.directors?.length
      ? record.directors
      : typeof record?.director === "string" && record.director.trim()
        ? record.director
            .split(",")
            .map((s) => ({ name: s.trim() }))
            .filter((d) => d.name)
        : null;
    if (directors?.length && window.persistSupabaseFilmCredits) {
      try {
        peopleNotAdded.push(
          ...((await window.persistSupabaseFilmCredits(
            filmId,
            "director",
            directors,
          )) || []),
        );
      } catch (err) {
        console.warn(
          `Could not persist directors for film "${record.title}"`,
          err,
        );
      }
    }
    return filmId;
  }

  async function syncWatched(client, source, films, onProgress) {
    let sourceByFilm = new Map(
      (source.watched || []).map((row) => [row.film_id, row]),
    );
    let toInsert = [];
    let toUpdate = [];

    for (let film of films) {
      let filmId = film.supabaseFilmId;
      if (!filmId) continue;
      if (film.id !== filmId)
        window.replaceFilmStoreId?.(film.id, filmId, film);
      let existing = sourceByFilm.get(filmId);
      let payload = watchedPayload(film);
      if (!existing) {
        toInsert.push({ film_id: filmId, ...payload });
      } else if (
        window.stableJson(payload) !==
        window.stableJson(sourceWatchedPayload(existing))
      ) {
        toUpdate.push({ existing, payload });
      }
    }

    let totalOperations = toInsert.length + toUpdate.length;
    let completed = 0;
    onProgress?.("Watched films", completed, Math.max(1, totalOperations));

    const BATCH_SIZE = 50;
    for (let i = 0; i < toInsert.length; i += BATCH_SIZE) {
      let chunk = toInsert.slice(i, i + BATCH_SIZE);
      let { error } = await client
        .from("watched")
        .upsert(chunk, { onConflict: "user_id,film_id" });
      if (error) throw error;
      completed += chunk.length;
      onProgress?.("Watched films", completed, totalOperations);
    }

    if (toUpdate.length > 0) {
      let updateCursor = 0;
      let concurrency = Math.min(toUpdate.length, 6);
      async function updateWorker() {
        while (updateCursor < toUpdate.length) {
          let { existing, payload } = toUpdate[updateCursor++];
          let query = client
            .from("watched")
            .update({ ...payload, updated_at: new Date().toISOString() })
            .eq("id", existing.id);
          if (existing.updated_at)
            query = query.eq("updated_at", existing.updated_at);
          let { data, error } = await query.select("id");
          if (error) throw error;
          if (!data?.length) {
            throw Object.assign(
              new Error("Changed in another session — reload before editing."),
              { code: "OSKARS_STALE_WRITE" },
            );
          }
          completed++;
          onProgress?.("Watched films", completed, totalOperations);
        }
      }
      await Promise.all(
        Array.from({ length: concurrency }, () => updateWorker()),
      );
    }

    if (totalOperations === 0) {
      onProgress?.("Watched films", 1, 1);
    }
  }

  const TAG_NAME_BATCH_SIZE = 500;
  const TAG_FILM_BATCH_SIZE = 100;

  async function syncTags(client, authUserId, source, films, onProgress) {
    let sourceTags = new Map(
      (source.watched || []).map((row) => [
        row.film_id,
        (row.films?.film_tags || [])
          .map((item) => item.tags?.name)
          .filter(Boolean)
          .sort(),
      ]),
    );
    let desiredByFilm = new Map();
    for (let film of films) {
      let filmId = film.supabaseFilmId;
      if (!filmId) continue;
      let desired = [
        ...new Set(window.parseFilmTags?.(film.tags) || []),
      ].sort();
      if (
        window.stableJson(desired) ===
        window.stableJson(sourceTags.get(filmId) || [])
      )
        continue;
      desiredByFilm.set(filmId, desired);
    }

    let changed = [...desiredByFilm];
    let completed = 0;
    onProgress?.("Tags", completed, Math.max(1, changed.length));
    if (!changed.length) return;

    let tagIdByName = new Map();
    let names = [...new Set(changed.flatMap(([, desired]) => desired))];
    for (let i = 0; i < names.length; i += TAG_NAME_BATCH_SIZE) {
      let { data, error } = await client
        .from("tags")
        .upsert(
          names
            .slice(i, i + TAG_NAME_BATCH_SIZE)
            .map((name) => ({ user_id: authUserId, name })),
          { onConflict: "user_id,name" },
        )
        .select("id,name");
      if (error) throw error;
      (data || []).forEach((tag) => tagIdByName.set(tag.name, tag.id));
    }
    let missing = names.filter((name) => !tagIdByName.has(name));
    if (missing.length)
      throw new Error(`Could not save tags: ${missing.join(", ")}`);

    for (let i = 0; i < changed.length; i += TAG_FILM_BATCH_SIZE) {
      let batch = changed.slice(i, i + TAG_FILM_BATCH_SIZE);
      let links = batch.flatMap(([filmId, desired]) =>
        desired.map((name) => ({
          user_id: authUserId,
          film_id: filmId,
          tag_id: tagIdByName.get(name),
        })),
      );
      if (links.length) {
        let { error } = await client
          .from("film_tags")
          .upsert(links, { onConflict: "user_id,film_id,tag_id" });
        if (error) throw error;
      }
      let filmIds = batch.map(([filmId]) => filmId);
      let existingRows = await window.fetchAllSupabaseRows((withCount) =>
        client
          .from("film_tags")
          .select("film_id,tag_id", withCount ? { count: "exact" } : undefined)
          .eq("user_id", authUserId)
          .in("film_id", filmIds),
      );
      let desiredTagIdsByFilm = new Map(
        batch.map(([filmId, desired]) => [
          filmId,
          new Set(desired.map((name) => tagIdByName.get(name))),
        ]),
      );
      let stale = existingRows.filter(
        (row) => !desiredTagIdsByFilm.get(row.film_id)?.has(row.tag_id),
      );
      for (let row of stale) {
        let { error } = await client
          .from("film_tags")
          .delete()
          .eq("user_id", authUserId)
          .eq("film_id", row.film_id)
          .eq("tag_id", row.tag_id);
        if (error) throw error;
      }
      completed += batch.length;
      onProgress?.("Tags", completed, changed.length);
    }
  }

  async function syncWatchlist(client, source, items, onProgress) {
    let originalById = new Map(
      (source.watchlist || []).map((row) => [row.id, row]),
    );
    let originalByFilmId = new Map(
      (source.watchlist || []).map((row) => [row.film_id, row]),
    );
    let sortedItems = (items || []).slice().sort((left, right) => {
      let leftOrder = Number(left?.order);
      let rightOrder = Number(right?.order);
      let leftRanked = Number.isFinite(leftOrder) && leftOrder > 0;
      let rightRanked = Number.isFinite(rightOrder) && rightOrder > 0;
      if (leftRanked && rightRanked) return leftOrder - rightOrder;
      if (leftRanked) return -1;
      if (rightRanked) return 1;
      return 0;
    });
    let rankedIndex = 0;
    let toInsert = [];
    let toUpdate = [];

    for (let item of sortedItems) {
      let order = Number(item?.order);
      let isRanked = Number.isFinite(order) && order > 0;
      let filmId = item.supabaseFilmId;
      if (!filmId) continue;
      let original = originalById.get(item.id) || originalByFilmId.get(filmId);
      let payload = {
        film_id: filmId,
        tier: item.tier || null,
        tier_modifier: item.tierModifier || null,
        position: isRanked ? positionFor(rankedIndex++) : null,
        reason: item.reason || null,
        updated_at: new Date().toISOString(),
      };
      if (original) {
        let before = {
          film_id: original.film_id,
          tier: original.tier || null,
          tier_modifier: original.tier_modifier || null,
          position: original.position,
          reason: original.reason || null,
        };
        let comparable = { ...payload };
        delete comparable.updated_at;
        if (window.stableJson(before) !== window.stableJson(comparable)) {
          toUpdate.push({ original, payload });
        }
      } else {
        toInsert.push(payload);
      }
    }

    let totalOperations = toInsert.length + toUpdate.length;
    let completed = 0;
    onProgress?.("Watchlist", completed, Math.max(1, totalOperations));

    const BATCH_SIZE = 50;
    for (let i = 0; i < toInsert.length; i += BATCH_SIZE) {
      let chunk = toInsert.slice(i, i + BATCH_SIZE);
      let { error } = await client
        .from("watchlist")
        .upsert(chunk, { onConflict: "user_id,film_id" })
        .select("id");
      if (error) throw error;
      completed += chunk.length;
      onProgress?.("Watchlist", completed, totalOperations);
    }

    for (let { original, payload } of toUpdate) {
      let query = client
        .from("watchlist")
        .update(payload)
        .eq("id", original.id);
      if (original.updated_at)
        query = query.eq("updated_at", original.updated_at);
      let { data, error } = await query.select("id");
      if (error) throw error;
      if (!data?.length)
        throw new Error("Watchlist changed in another session — reload first.");
      completed++;
      onProgress?.("Watchlist", completed, totalOperations);
    }

    if (totalOperations === 0) {
      onProgress?.("Watchlist", 1, 1);
    }
  }

  function collectStateFilms(targetState) {
    let byKey = new Map();
    for (let film of Object.values(targetState?.filmsById || {})) {
      if (film) byKey.set(film, film);
    }
    for (let period of Object.values(targetState?.years || {})) {
      for (let film of period?.films || []) {
        if (film) byKey.set(film, film);
      }
    }
    for (let film of targetState?.watchedOther || []) {
      if (film) byKey.set(film, film);
    }
    return [...byKey.values()];
  }

  async function persistProposal(proposal, options = {}) {
    let onProgress = options.onProgress;
    let ready = await window.ensureSupabaseClient();
    if (!ready) throw new Error("Supabase not configured.");
    let auth = await window.resolveSupabaseAuthState();
    if (auth.status !== "signed-in") throw new Error("Sign in before editing.");

    let source =
      options.source ||
      (await window.loadSupabaseHydrationDomains(["watched", "watchlist"]));
    await window.ensureCatalogIdentity?.();

    let targetState = options.state || window.state || proposal?.candidateState;
    let filmCandidates = collectStateFilms(targetState);
    let watchlistCandidates = targetState?.watchlist || [];

    let knownCatalog = { byTmdbId: new Map(), byTitleYear: new Map() };
    for (let row of [...(source.watched || []), ...(source.watchlist || [])]) {
      let f = row?.films;
      if (!f?.id) continue;
      if (f.tmdb_id) knownCatalog.byTmdbId.set(String(f.tmdb_id), f.id);
      if (f.title) {
        knownCatalog.byTitleYear.set(
          `${f.title.trim().toLowerCase()}:${f.year ?? ""}`,
          f.id,
        );
      }
    }

    let notAdded = [];
    let peopleNotAdded = [];
    let films = [];
    let resolveDone = 0;
    let resolveTotal = filmCandidates.length + watchlistCandidates.length;
    onProgress?.("Resolving films", 0, Math.max(1, resolveTotal));

    let filmResults = new Array(filmCandidates.length);
    let filmCursor = 0;
    let filmConcurrency = Math.min(Math.max(1, filmCandidates.length), 6);
    await Promise.all(
      Array.from({ length: filmConcurrency }, async () => {
        while (filmCursor < filmCandidates.length) {
          let index = filmCursor++;
          let film = filmCandidates[index];
          let localPeople = [];
          let id = await resolveFilmId(
            ready.client,
            film,
            localPeople,
            knownCatalog,
          );
          filmResults[index] = { film, id, localPeople };
          resolveDone++;
          onProgress?.("Resolving films", resolveDone, resolveTotal);
        }
      }),
    );
    for (let res of filmResults) {
      if (res.localPeople?.length) peopleNotAdded.push(...res.localPeople);
      if (res.id) films.push(res.film);
      else notAdded.push(window.catalogFilmLabel?.(res.film) || res.film.title);
    }

    let watchlist = [];
    let watchlistResults = new Array(watchlistCandidates.length);
    let watchlistCursor = 0;
    let watchlistConcurrency = Math.min(
      Math.max(1, watchlistCandidates.length),
      6,
    );
    await Promise.all(
      Array.from({ length: watchlistConcurrency }, async () => {
        while (watchlistCursor < watchlistCandidates.length) {
          let index = watchlistCursor++;
          let item = watchlistCandidates[index];
          let localPeople = [];
          let id = await resolveFilmId(
            ready.client,
            item,
            localPeople,
            knownCatalog,
          );
          watchlistResults[index] = { item, id, localPeople };
          resolveDone++;
          onProgress?.("Resolving films", resolveDone, resolveTotal);
        }
      }),
    );
    for (let res of watchlistResults) {
      if (res.localPeople?.length) peopleNotAdded.push(...res.localPeople);
      if (res.id) watchlist.push(res.item);
      else notAdded.push(window.catalogFilmLabel?.(res.item) || res.item.title);
    }

    await syncWatched(ready.client, source, films, onProgress);
    await syncTags(ready.client, auth.user.id, source, films, onProgress);
    await syncWatchlist(ready.client, source, watchlist, onProgress);

    window.invalidateCachedSupabaseHydrationSource?.();
    let warning = [
      window.catalogIdentityWarning?.("film", notAdded),
      window.catalogIdentityWarning?.("person", peopleNotAdded),
    ]
      .filter(Boolean)
      .join("\n");
    if (warning) {
      window.showStorageStatus?.(warning, "error");
      window.alert?.(warning);
    } else {
      window.showStorageStatus?.("Saved to Supabase", "saved");
    }
    return true;
  }

  /**
   * Persists an applied import proposal directly to Supabase (`watched`,
   * `tags`/`film_tags`, `watchlist`). Serialized so rapid imports cannot
   * interleave writes.
   * @param {Object} proposal Applied import proposal.
   * @param {Object} [options] Persistence options (`onProgress`, `source`, `state`).
   * @returns {Promise<boolean>} Resolves true when durable.
   */
  window.persistSupabaseImportProposal = function (proposal, options = {}) {
    let operation = importWriteChain
      .catch(() => false)
      .then(() => persistProposal(proposal, options));
    importWriteChain = operation.catch((error) => {
      console.error("Could not save Supabase import changes", error);
      window.invalidateCachedSupabaseHydrationSource?.();
      window.showStorageStatus?.(error.message || String(error), "error");
      window.alert?.(error.message || String(error));
      return false;
    });
    return operation;
  };
})();
