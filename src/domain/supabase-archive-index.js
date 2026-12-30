/**
 * @file Projects raw Supabase domain rows into lightweight film, tag, category,
 * and trophy archives for direct-read pages (`categories.html`, `periods.html`,
 * `tags.html`, `trophies.html`) without building `window.state` or running
 * `rebuildAggregates()`.
 */

(function () {
  function normalizedPeriodType(scopeType, scope) {
    let raw = String(scopeType || "").toLowerCase();
    if (raw === "all_time" || raw === "alltime") return "allTime";
    if (raw === "century" || raw === "centuries") return "centuries";
    if (raw === "decade" || raw === "decades") return "decades";
    if (raw === "year" || raw === "years") return "years";
    let key = String(scope || "").toLowerCase();
    if (key === "alltime" || key === "all-time") return "allTime";
    if (/^\d{2}00s$/.test(key)) return "centuries";
    if (/^\d{4}s$/.test(key)) return "decades";
    return "years";
  }

  function rankFieldForScope(scopeType) {
    let raw = String(scopeType || "").toLowerCase();
    if (raw === "all_time" || raw === "alltime") return "allTimeRank";
    if (raw === "century" || raw === "centuries") return "centuryRank";
    if (raw === "decade" || raw === "decades") return "decadeRank";
    if (raw === "year" || raw === "years") return "yearRank";
    return null;
  }

  function extractDirectors(film) {
    return (film?.credits || [])
      .filter((credit) => credit?.role === "director" && credit?.people?.name)
      .map((credit) => credit.people.name);
  }

  function extractTags(film) {
    return (film?.film_tags || [])
      .map((entry) => entry?.tags?.name)
      .filter(Boolean);
  }

  /**
   * Builds lightweight film records with ranks, tags, directors, and personal
   * awards from raw Supabase hydration domain rows (`watched`, `rankings`,
   * `personalAwards`).
   * @param {{watched?: Object[], rankings?: Object[], personalAwards?: Object[]}} [source] Raw domain rows.
   * @returns {Object[]} Film summaries suitable for poster decks, category boards, tag indexes, period galleries, and trophies.
   */
  window.buildSupabaseArchiveIndexFilms = function (source = {}) {
    let filmsById = new Map();
    for (let row of source.watched || []) {
      let film = row?.films;
      let id = film?.id || row?.film_id;
      if (!id || !film) continue;
      let posterUrl = String(film.poster_url || "").trim();
      let directors = extractDirectors(film);
      filmsById.set(id, {
        id,
        supabaseFilmId: id,
        tmdbId: film.tmdb_id != null ? String(film.tmdb_id) : "",
        tmdbTvRef: film.tmdb_tv_ref || "",
        title: film.title || "",
        swedishTitle: film.swedish_title || "",
        year: film.year != null ? String(film.year) : "",
        type: film.type || "",
        runtimeMinutes:
          film.runtime_minutes != null ? Number(film.runtime_minutes) : null,
        country: film.country || "",
        primaryCountry: film.primary_country || "",
        director: directors.join(", "),
        directors,
        tags: extractTags(film),
        poster: posterUrl ? { url: posterUrl, status: "resolved" } : null,
        ratingValue: row.rating != null ? Number(row.rating) : null,
        dateWatched: row.date_watched || "",
        allTimeRank: null,
        centuryRank: null,
        decadeRank: null,
        yearRank: null,
        awards: [],
      });
    }

    for (let ranking of source.rankings || []) {
      let field = rankFieldForScope(ranking?.scope_type);
      if (!field) continue;
      let entries = (ranking.ranking_entries || [])
        .slice()
        .sort((left, right) =>
          String(left?.position || "").localeCompare(
            String(right?.position || ""),
          ),
        );
      entries.forEach((entry, index) => {
        if (field === "allTimeRank" && entry?.suppress_all_time_rank) return;
        let film = filmsById.get(entry?.film_id);
        if (!film) return;
        let rank = index + 1;
        if (film[field] == null || rank < film[field]) film[field] = rank;
      });
    }

    for (let group of source.personalAwards || []) {
      let periodType = normalizedPeriodType(group?.scope_type, group?.scope);
      let year = String(group?.scope || "");
      for (let nomination of group?.personal_nominations || []) {
        let film = filmsById.get(nomination?.film_id);
        if (!film || !nomination?.category) continue;
        let recipients = (nomination.personal_nomination_recipients || [])
          .map((recipient) => {
            let name = String(recipient?.recipient_name || "").trim();
            if (!name) return null;
            return {
              name,
              personId:
                window.normalizePersonName?.(name) || name.toLowerCase(),
              supabasePersonId: recipient.person_id || null,
            };
          })
          .filter(Boolean);
        film.awards.push({
          category: nomination.category,
          placement: Number(nomination.placement) || 0,
          year,
          periodType,
          detail: String(nomination.detail || "").trim(),
          recipients,
          recipientText: recipients.map((r) => r.name).join(", "),
        });
      }
    }

    return [...filmsById.values()];
  };

  /**
   * Projects raw Supabase `watchlist` or `taggedWatchlist` rows into lightweight
   * watchlist items for tag counts and trophy badges.
   * @param {Object[]} [rows] Raw watchlist rows.
   * @returns {Object[]} Lightweight watchlist entries.
   */
  window.buildSupabaseArchiveWatchlist = function (rows = []) {
    return (rows || [])
      .map((row) => {
        let film = row?.films;
        let filmId = film?.id || row?.film_id || "";
        if (!filmId && !film) return null;
        return {
          id: row.id || filmId,
          supabaseFilmId: filmId,
          tmdbId: film?.tmdb_id != null ? String(film.tmdb_id) : "",
          tmdbTvRef: film?.tmdb_tv_ref || "",
          title: film?.title || "",
          swedishTitle: film?.swedish_title || "",
          year: film?.year != null ? String(film.year) : "",
          tags: extractTags(film),
        };
      })
      .filter(Boolean);
  };

  /**
   * Indexes raw `ownProjects` rows by `${sourceType}:${sourceId.toLowerCase()}`
   * along with watched progress counts against `watchedFilmIds`.
   * @param {Object[]} [ownProjects] Raw `collections` + `projects` rows.
   * @param {Set<string>} [watchedFilmIds] Set of watched film UUIDs.
   * @returns {Map<string, {project: Object, progress: {watchedCount: number, total: number, percent: number}}>}
   */
  window.buildSupabaseOwnProjectsBySource = function (
    ownProjects = [],
    watchedFilmIds = new Set(),
  ) {
    let bySource = new Map();
    for (let row of ownProjects || []) {
      if (!row?.source_type || !row?.source_id) continue;
      let projectMeta = Array.isArray(row.projects)
        ? row.projects[0]
        : row.projects;
      let items = row.collection_items || [];
      let total = items.length;
      let watchedCount = items.filter((item) =>
        watchedFilmIds.has(item.film_id),
      ).length;
      let percent = total ? Math.round((watchedCount / total) * 100) : 0;
      let key = `${row.source_type}:${String(row.source_id).toLowerCase()}`;
      bySource.set(key, {
        project: {
          id: row.id,
          name: row.name,
          sourceType: row.source_type,
          sourceId: row.source_id,
          status: projectMeta?.status || "active",
        },
        progress: { watchedCount, total, percent },
      });
    }
    return bySource;
  };

  /**
   * Builds a lightweight archive object (`filmsById`, `watchlist`,
   * `personPortraits`) for `trophies.js` directly from Supabase domain rows.
   * @param {{watched?: Object[], watchlist?: Object[], personalAwards?: Object[], people?: Object[]}} [source] Raw domain rows.
   * @returns {{filmsById: Record<string, Object>, watchlist: Object[], personPortraits: Record<string, string>}}
   */
  window.buildSupabaseTrophyArchive = function (source = {}) {
    let films = window.buildSupabaseArchiveIndexFilms(source);
    let filmsById = Object.fromEntries(films.map((film) => [film.id, film]));
    let watchlist = window.buildSupabaseArchiveWatchlist(source.watchlist);
    let personPortraits = {};
    for (let person of source.people || []) {
      let url = String(person?.portrait_url || "").trim();
      if (!url) continue;
      if (person.id) personPortraits[person.id] = url;
      if (person.name) {
        personPortraits[String(person.name).trim().toLowerCase()] = url;
      }
    }
    return { filmsById, watchlist, personPortraits };
  };

  /**
   * Builds a lightweight franchise index (`franchiseIndex`, `filmsById`,
   * `watchlistById`, `projectsBySource`) directly from scoped Supabase rows
   * (`watched`, `rankings`, `franchises`, `franchiseWatchlist`, `ownProjects`)
   * without `window.state` or `rebuildAggregates()`.
   * @param {{watched?: Object[], rankings?: Object[], franchises?: Object[], franchiseWatchlist?: Object[], ownProjects?: Object[]}} [source] Raw domain rows.
   * @returns {{franchiseIndex: Record<string, Object>, filmsById: Record<string, Object>, watchlistById: Record<string, Object>, projectsBySource: Map<string, {project: Object, progress: Object}>}}
   */
  window.buildSupabaseFranchiseArchive = function (source = {}) {
    let catalogById = new Map(
      (source.franchises || [])
        .filter((row) => row?.id)
        .map((row) => [row.id, row]),
    );
    function chainNamesFor(franchiseId) {
      let names = [];
      let seen = new Set([franchiseId]);
      let current = catalogById.get(franchiseId);
      while (current?.parent_id && !seen.has(current.parent_id)) {
        seen.add(current.parent_id);
        let parent = catalogById.get(current.parent_id);
        if (!parent) break;
        names.unshift(parent.name);
        current = parent;
      }
      return names;
    }
    function extractFranchises(film) {
      let raw = (film?.film_franchises || [])
        .map((entry) => entry?.franchises)
        .filter(Boolean)
        .map((franchise) => {
          let parentChain = chainNamesFor(franchise.id);
          return parentChain.length
            ? { name: franchise.name, parentChain }
            : { name: franchise.name };
        });
      return window.normalizeFranchiseMemberships
        ? window.normalizeFranchiseMemberships(raw)
        : raw;
    }

    let films = window.buildSupabaseArchiveIndexFilms(source);
    let rawFilmById = new Map(
      (source.watched || [])
        .filter((row) => row?.films?.id || row?.film_id)
        .map((row) => [row.films?.id || row.film_id, row.films]),
    );
    let filmsById = {};
    for (let film of films) {
      film.franchises = extractFranchises(rawFilmById.get(film.id));
      filmsById[film.id] = film;
    }

    let rawWatchlistById = new Map(
      (source.franchiseWatchlist || []).map((row) => [
        row.id || row.films?.id || row.film_id,
        row.films,
      ]),
    );
    let watchlist = window.buildSupabaseArchiveWatchlist(
      source.franchiseWatchlist,
    );
    let watchlistById = {};
    for (let item of watchlist) {
      item.franchises = extractFranchises(rawWatchlistById.get(item.id));
      watchlistById[item.id] = item;
    }

    let franchiseIndex = {};
    function ensure(id, name) {
      let key = id || window.normalizeFranchiseId?.(name) || "";
      if (!key) return null;
      if (!franchiseIndex[key]) {
        franchiseIndex[key] = {
          id: key,
          name: name || key,
          parentId: "",
          parentIds: [],
          childIds: [],
          films: [],
          otherFilms: [],
          watchlistFilms: [],
          unseenFilms: [],
          _films: new Map(),
          _watchlistFilms: new Map(),
        };
      } else if (name && franchiseIndex[key].name === key) {
        franchiseIndex[key].name = name;
      }
      return franchiseIndex[key];
    }

    function addParentEdge(child, parent) {
      if (!child || !parent || child.id === parent.id) return;
      if (!child.parentIds.includes(parent.id)) child.parentIds.push(parent.id);
      if (!child.parentId) child.parentId = parent.id;
      if (!parent.childIds.includes(child.id)) parent.childIds.push(child.id);
    }

    function registerHierarchy(membership) {
      let node = ensure(membership.id, membership.name);
      if (!node) return null;
      let chainIds = membership.parentChainIds || [];
      let chainNames = membership.parentChainNames || [];
      let prev = null;
      for (let i = 0; i < chainIds.length; i++) {
        let ancestor = ensure(chainIds[i], chainNames[i] || chainIds[i]);
        if (prev && ancestor) addParentEdge(ancestor, prev);
        prev = ancestor;
      }
      if (prev) addParentEdge(node, prev);
      (membership.parentIds || []).forEach((pid, idx) => {
        let p = ensure(pid, membership.parentNames?.[idx] || pid);
        if (p) addParentEdge(node, p);
      });
      return node;
    }

    function rollUp(startNode, record, kind, rank) {
      let queue = [startNode];
      let visited = new Set([startNode.id]);
      let isDirect = true;
      while (queue.length) {
        let current = queue.shift();
        if (kind === "film") {
          let existing = current._films.get(record.id);
          if (!existing || (isDirect && !existing.direct)) {
            current._films.set(record.id, {
              filmId: record.id,
              rank: rank || existing?.rank || null,
              direct: isDirect || Boolean(existing?.direct),
            });
          }
        } else {
          let existing = current._watchlistFilms.get(record.id);
          if (!existing || (isDirect && !existing.direct)) {
            current._watchlistFilms.set(record.id, {
              itemId: record.id,
              rank: rank || existing?.rank || null,
              direct: isDirect || Boolean(existing?.direct),
            });
          }
        }
        isDirect = false;
        for (let pid of current.parentIds) {
          if (!visited.has(pid) && franchiseIndex[pid]) {
            visited.add(pid);
            queue.push(franchiseIndex[pid]);
          }
        }
      }
    }

    for (let film of films) {
      for (let membership of film.franchises || []) {
        let node = registerHierarchy(membership);
        if (node) rollUp(node, film, "film", membership.rank);
      }
    }
    for (let item of watchlist) {
      for (let membership of item.franchises || []) {
        let node = registerHierarchy(membership);
        if (node) rollUp(node, item, "watchlist", membership.rank);
      }
    }

    for (let franchise of Object.values(franchiseIndex)) {
      franchise.childIds.sort((left, right) =>
        franchiseIndex[left].name.localeCompare(franchiseIndex[right].name),
      );
      franchise.films = [...franchise._films.values()].sort((left, right) => {
        let lf = filmsById[left.filmId];
        let rf = filmsById[right.filmId];
        return (
          Number(lf?.allTimeRank || 999999) -
            Number(rf?.allTimeRank || 999999) ||
          Number(lf?.year || 0) - Number(rf?.year || 0) ||
          String(lf?.title || "").localeCompare(String(rf?.title || ""))
        );
      });
      franchise.watchlistFilms = [...franchise._watchlistFilms.values()].sort(
        (left, right) => {
          let li = watchlistById[left.itemId];
          let ri = watchlistById[right.itemId];
          return (
            Number(left.rank || 999999) - Number(right.rank || 999999) ||
            String(li?.title || "").localeCompare(String(ri?.title || ""))
          );
        },
      );
      franchise.ratingStatistics = window.collectionRatingStatistics
        ? window.collectionRatingStatistics(
            franchise.films.map((e) => filmsById[e.filmId]).filter(Boolean),
          )
        : { mean: null, ratedCount: 0 };
      delete franchise._films;
      delete franchise._watchlistFilms;
    }

    let projectsBySource = window.buildSupabaseOwnProjectsBySource(
      source.ownProjects,
      new Set(films.map((film) => film.id)),
    );
    return { franchiseIndex, filmsById, watchlistById, projectsBySource };
  };

  /**
   * Builds deduplicated role and song credit subjects directly from raw
   * Supabase `watched` and `personalAwards` rows without `window.state` or
   * `rebuildPeopleIndex()`.
   * @param {{watched?: Object[], personalAwards?: Object[]}} [source] Raw domain rows.
   * @returns {Record<string, Object>} Subject records keyed by canonical subjectId.
   */
  window.buildSupabaseCreditSubjects = function (source = {}) {
    let films = window.buildSupabaseArchiveIndexFilms(source);
    let filmsById = Object.fromEntries(films.map((film) => [film.id, film]));
    let subjectsById = {};

    for (let group of source.personalAwards || []) {
      let period = String(group?.scope || "");
      for (let nomination of group?.personal_nominations || []) {
        let film = filmsById[nomination?.film_id];
        if (!film || !nomination?.category) continue;
        let profession = window.PERSON_AWARD_PROFESSIONS?.[nomination.category];
        if (!profession) continue;
        let detail = String(nomination.detail || "").trim();
        let subjectType = window.creditSubjectType?.(
          nomination.category,
          profession,
        );
        let subjectId =
          detail && subjectType
            ? window.makeCreditSubjectId?.(subjectType, film.id, detail)
            : "";
        if (!subjectId) continue;

        let subject = (subjectsById[subjectId] ||= {
          id: subjectId,
          type: subjectType,
          title: detail,
          films: [],
          people: [],
          appearances: [],
          awards: [],
          _appearanceKeys: new Set(),
          _awardKeys: new Set(),
        });

        if (!subject.films.some((entry) => entry.id === film.id)) {
          subject.films.push({
            id: film.id,
            title: film.title,
            year: film.year,
          });
        }

        let recipients = nomination.personal_nomination_recipients || [];
        for (let recipient of recipients) {
          let personName = String(recipient?.recipient_name || "").trim();
          if (!personName) continue;
          let personId =
            recipient.person_id ||
            window.normalizePersonName?.(personName) ||
            personName.toLowerCase();
          if (!subject.people.some((entry) => entry.id === personId)) {
            subject.people.push({ id: personId, name: personName });
          }
          let appearanceKey = `${film.id}\n${personId}`;
          if (!subject._appearanceKeys.has(appearanceKey)) {
            subject._appearanceKeys.add(appearanceKey);
            subject.appearances.push({
              filmId: film.id,
              filmTitle: film.title,
              filmYear: film.year,
              personId,
              personName,
            });
          }
        }

        let placement = Number(nomination.placement) || 0;
        let awardKey = [film.id, period, nomination.category, placement].join(
          "\n",
        );
        if (!subject._awardKeys.has(awardKey)) {
          subject._awardKeys.add(awardKey);
          subject.awards.push({
            period,
            category: nomination.category,
            placement,
            filmId: film.id,
            filmTitle: film.title,
            filmYear: film.year,
          });
        }
      }
    }

    for (let subject of Object.values(subjectsById)) {
      subject.people.sort((left, right) => left.name.localeCompare(right.name));
      subject.films.sort(
        (left, right) => Number(left.year || 0) - Number(right.year || 0),
      );
      subject.awards.sort(
        (left, right) =>
          String(right.period || "").localeCompare(
            String(left.period || ""),
            undefined,
            { numeric: true },
          ) || Number(left.placement) - Number(right.placement),
      );
      subject.stats = window.calculateAwardStats
        ? window.calculateAwardStats(
            subject.awards.filter((award) =>
              /^\d{4}$/.test(String(award.period || "")),
            ),
          )
        : {};
      subject.ratingStatistics = window.collectionRatingStatistics
        ? window.collectionRatingStatistics(
            subject.films.map((film) => filmsById[film.id]).filter(Boolean),
          )
        : { mean: null, ratedCount: 0 };
      delete subject._appearanceKeys;
      delete subject._awardKeys;
    }

    return subjectsById;
  };

  /**
   * Builds director index records directly from scoped Supabase domains
   * (`watched`, `rankings`, `people`, `ownProjects`) and
   * `read_people_directory_edges()` rows without `window.state` or
   * `rebuildPeopleIndex()`.
   * @param {{watched?: Object[], rankings?: Object[], people?: Object[], ownProjects?: Object[]}} [source] Raw domain rows.
   * @param {Object[]} [edges] Rows from `loadSupabasePeopleDirectoryEdges({ allWatchlistItems: true })`.
   * @returns {Object[]} Director records for `directors.js`.
   */
  window.buildSupabaseDirectorsArchive = function (source = {}, edges = []) {
    let films = window.buildSupabaseArchiveIndexFilms(source);
    let filmsById = Object.fromEntries(films.map((film) => [film.id, film]));
    let portraitsById = new Map();
    let portraitsByName = new Map();
    for (let person of source.people || []) {
      let url = String(person?.portrait_url || "").trim();
      if (!url) continue;
      if (person.id) portraitsById.set(person.id, url);
      if (person.name) {
        portraitsByName.set(String(person.name).trim().toLowerCase(), url);
      }
    }
    let projectsBySource = window.buildSupabaseOwnProjectsBySource(
      source.ownProjects,
      new Set(films.map((film) => film.id)),
    );

    let directorsByKey = new Map();
    let keyByPersonId = new Map();
    let keyByName = new Map();

    function ensureDirector(personId, name) {
      let cleanName = String(name || "").trim();
      let nameKey = cleanName.toLowerCase();
      let existingKey =
        (personId && keyByPersonId.get(personId)) ||
        (nameKey && keyByName.get(nameKey)) ||
        "";
      if (existingKey) {
        let existing = directorsByKey.get(existingKey);
        if (personId && !existing.person.supabasePersonId) {
          existing.person.id = personId;
          existing.person.supabasePersonId = personId;
          keyByPersonId.set(personId, existingKey);
        }
        if (cleanName && !existing.person.name) {
          existing.person.name = cleanName;
        }
        return existing;
      }
      let key = personId || nameKey;
      if (!key) return null;
      let portraitUrl =
        (personId && portraitsById.get(personId)) ||
        (nameKey && portraitsByName.get(nameKey)) ||
        "";
      let entry = {
        person: {
          id: personId || nameKey,
          supabasePersonId: personId || "",
          name: cleanName || key,
          professions: ["Director"],
          portrait: portraitUrl
            ? { url: portraitUrl, status: "resolved" }
            : null,
        },
        films: [],
        filmIds: new Set(),
        watchlist: [],
        watchlistIds: new Set(),
      };
      directorsByKey.set(key, entry);
      if (personId) keyByPersonId.set(personId, key);
      if (nameKey) keyByName.set(nameKey, key);
      return entry;
    }

    for (let row of source.watched || []) {
      let filmId = row?.films?.id || row?.film_id;
      let film = filmsById[filmId];
      if (!film) continue;
      for (let credit of row?.films?.credits || []) {
        if (credit?.role !== "director" || !credit?.people?.name) continue;
        let entry = ensureDirector(credit.people.id, credit.people.name);
        if (!entry || entry.filmIds.has(film.id)) continue;
        entry.filmIds.add(film.id);
        entry.films.push(film);
      }
    }

    for (let row of edges || []) {
      let professions = row?.professions || [];
      let isDirector =
        professions.includes("Director") ||
        (row?.watchlist_ids || []).length > 0;
      if (!isDirector) continue;
      let entry = ensureDirector(row.person_id, row.name);
      if (!entry) continue;
      for (let itemId of row.watchlist_ids || []) {
        entry.watchlistIds.add(itemId);
      }
      for (let item of row.watchlist_preview || []) {
        if (!item || entry.watchlist.some((w) => w.id === item.id)) continue;
        let posterUrl = String(
          item.poster_url || item.poster?.url || "",
        ).trim();
        entry.watchlist.push({
          ...item,
          poster: posterUrl
            ? { url: posterUrl, status: "resolved" }
            : item.poster || null,
        });
      }
    }

    return [...directorsByKey.values()].map((entry) => {
      let watchedCount = entry.films.length;
      let watchlistCount = Math.max(
        entry.watchlist.length,
        entry.watchlistIds.size,
      );
      let total = watchedCount + watchlistCount;
      let personIdKey = String(entry.person.id || "").toLowerCase();
      let nameKey = String(entry.person.name || "").toLowerCase();
      let projectMatch =
        projectsBySource.get(`person:${personIdKey}`) ||
        projectsBySource.get(`person:${nameKey}`) ||
        null;
      return {
        person: entry.person,
        films: entry.films,
        watchlist: entry.watchlist,
        completion: {
          watchedCount,
          watchlistCount,
          total,
          percent: total ? Math.round((watchedCount / total) * 100) : 0,
        },
        ratings: window.collectionRatingStatistics
          ? window.collectionRatingStatistics(entry.films)
          : { mean: null, ratedCount: 0 },
        project: projectMatch ? projectMatch.project : null,
      };
    });
  };

  /**
   * Builds the full people directory archive directly from scoped Supabase
   * domains (`watched`, `rankings`, `personalAwards`, `people`) and
   * `read_people_directory_edges()` rows without `window.state` or
   * `rebuildPeopleIndex()`.
   * @param {{watched?: Object[], rankings?: Object[], personalAwards?: Object[], people?: Object[]}} [source] Raw domain rows.
   * @param {Object[]} [edges] Rows from `loadSupabasePeopleDirectoryEdges()`.
   * @returns {{peopleById: Record<string, Object>, people: Object[], filmsById: Record<string, Object>}}
   */
  window.buildSupabasePeopleArchive = function (source = {}, edges = []) {
    let films = window.buildSupabaseArchiveIndexFilms(source);
    let filmsById = Object.fromEntries(films.map((film) => [film.id, film]));
    let portraitsById = new Map();
    let portraitsByName = new Map();
    for (let person of source.people || []) {
      let url = String(person?.portrait_url || "").trim();
      if (!url) continue;
      if (person.id) portraitsById.set(person.id, url);
      if (person.name) {
        portraitsByName.set(String(person.name).trim().toLowerCase(), url);
      }
    }

    let professionOrder = window.PERSON_PROFESSION_ORDER || [
      "Director",
      "Actor",
      "Writer",
      "Composer",
      "Cinematographer",
      "Editor",
      "Producer",
    ];
    let peopleByKey = new Map();
    let keyByPersonId = new Map();
    let keyByName = new Map();

    function ensurePerson(personId, name, extra = {}) {
      let cleanName = String(name || "").trim();
      let nameKey = cleanName.toLowerCase();
      let existingKey =
        (personId && keyByPersonId.get(personId)) ||
        (nameKey && keyByName.get(nameKey)) ||
        "";
      if (existingKey) {
        let existing = peopleByKey.get(existingKey);
        if (personId && !existing.supabasePersonId) {
          existing.id = personId;
          existing.supabasePersonId = personId;
          keyByPersonId.set(personId, existingKey);
        }
        if (cleanName && !existing.name) {
          existing.name = cleanName;
        }
        if (!existing.portrait && extra.portraitUrl) {
          existing.portrait = { url: extra.portraitUrl, status: "resolved" };
        }
        for (let alias of extra.aliases || []) {
          if (alias && !existing._aliases.has(alias)) {
            existing._aliases.add(alias);
          }
        }
        return existing;
      }
      let key = personId || nameKey;
      if (!key) return null;
      let portraitUrl =
        String(extra.portraitUrl || "").trim() ||
        (personId && portraitsById.get(personId)) ||
        (nameKey && portraitsByName.get(nameKey)) ||
        "";
      let entry = {
        id: personId || nameKey,
        supabasePersonId: personId || "",
        name: cleanName || key,
        aliases: [],
        professions: [],
        filmIds: [],
        watchedOtherIds: [],
        watchlistIds: [],
        watchlistItems: [],
        catalogIds: [],
        credits: [],
        portrait: portraitUrl ? { url: portraitUrl, status: "resolved" } : null,
        _aliases: new Set((extra.aliases || []).filter(Boolean)),
        _professions: new Set(),
        _filmIds: new Set(),
        _watchlistIds: new Set(),
        _catalogIds: new Set(),
        _creditKeys: new Set(),
      };
      peopleByKey.set(key, entry);
      if (personId) keyByPersonId.set(personId, key);
      if (nameKey) keyByName.set(nameKey, key);
      return entry;
    }

    for (let row of source.watched || []) {
      let filmId = row?.films?.id || row?.film_id;
      let film = filmsById[filmId];
      if (!film) continue;
      for (let credit of row?.films?.credits || []) {
        if (credit?.role !== "director" || !credit?.people?.name) continue;
        let person = ensurePerson(credit.people.id, credit.people.name);
        if (!person) continue;
        person._professions.add("Director");
        person._filmIds.add(film.id);
        let creditKey = `film\nDirector\n${film.id}`;
        if (!person._creditKeys.has(creditKey)) {
          person._creditKeys.add(creditKey);
          person.credits.push({
            source: "film",
            profession: "Director",
            filmId: film.id,
            filmTitle: film.title,
            period: String(film.year || ""),
          });
        }
      }
    }

    for (let group of source.personalAwards || []) {
      let period = String(group?.scope || "");
      for (let nomination of group?.personal_nominations || []) {
        let film = filmsById[nomination?.film_id];
        if (!film || !nomination?.category) continue;
        let profession = window.PERSON_AWARD_PROFESSIONS?.[nomination.category];
        if (!profession) continue;
        let placement = Number(nomination.placement) || 0;
        for (let recipient of nomination.personal_nomination_recipients || []) {
          let personName = String(recipient?.recipient_name || "").trim();
          if (!personName) continue;
          let person = ensurePerson(recipient.person_id, personName);
          if (!person) continue;
          person._professions.add(profession);
          person._filmIds.add(film.id);
          let creditKey = [
            "award",
            profession,
            film.id,
            period,
            nomination.category,
            placement,
          ].join("\n");
          if (!person._creditKeys.has(creditKey)) {
            person._creditKeys.add(creditKey);
            person.credits.push({
              source: "award",
              profession,
              category: nomination.category,
              placement,
              period,
              filmId: film.id,
              filmTitle: film.title,
              detail: String(nomination.detail || "").trim(),
            });
          }
        }
      }
    }

    for (let row of edges || []) {
      let person = ensurePerson(row.person_id, row.name, {
        portraitUrl: row.portrait_url,
        aliases: row.aliases,
      });
      if (!person) continue;
      for (let prof of row.professions || []) {
        if (prof) person._professions.add(prof);
      }
      for (let itemId of row.watchlist_ids || []) {
        person._watchlistIds.add(itemId);
      }
      for (let item of row.watchlist_preview || []) {
        if (!item || person.watchlistItems.some((w) => w.id === item.id)) {
          continue;
        }
        let posterUrl = String(
          item.poster_url || item.poster?.url || "",
        ).trim();
        person.watchlistItems.push({
          ...item,
          poster: posterUrl
            ? { url: posterUrl, status: "resolved" }
            : item.poster || null,
        });
      }
      for (let catalogId of row.catalog_ids || []) {
        if (!person._filmIds.has(catalogId)) {
          person._catalogIds.add(catalogId);
        }
      }
    }

    let peopleById = {};
    let people = [];
    for (let person of peopleByKey.values()) {
      person.aliases = [...person._aliases];
      person.professions = [...person._professions].sort((left, right) => {
        let li = professionOrder.indexOf(left);
        let ri = professionOrder.indexOf(right);
        return (
          (li === -1 ? 999 : li) - (ri === -1 ? 999 : ri) ||
          left.localeCompare(right)
        );
      });
      person.filmIds = [...person._filmIds];
      person.watchlistIds = [...person._watchlistIds];
      person.catalogIds = [...person._catalogIds];
      let awardCredits = person.credits.filter(
        (credit) => credit.source === "award",
      );
      let annualAwards = awardCredits.filter((credit) =>
        /^\d{4}$/.test(String(credit.period || "")),
      );
      person.stats = window.calculateAwardStats
        ? window.calculateAwardStats(annualAwards)
        : {};
      person.awardScores = window.calculateAwardsScores
        ? window.calculateAwardsScores(awardCredits)
        : { year: 0 };
      person.ratingStatistics = window.collectionRatingStatistics
        ? window.collectionRatingStatistics(
            person.filmIds.map((filmId) => filmsById[filmId]).filter(Boolean),
          )
        : { mean: null, ratedCount: 0 };
      delete person._aliases;
      delete person._professions;
      delete person._filmIds;
      delete person._watchlistIds;
      delete person._catalogIds;
      delete person._creditKeys;
      peopleById[person.id] = person;
      people.push(person);
    }

    return { peopleById, people, filmsById };
  };

  /**
   * Builds category award entries, films, and recipient portraits directly
   * from scoped Supabase domains (`watched`, `rankings`, `personalAwards`,
   * `people`) for `category.js` without `window.state` or `rebuildPeopleIndex()`.
   * @param {{watched?: Object[], rankings?: Object[], personalAwards?: Object[], people?: Object[]}} [source] Raw domain rows.
   * @param {string} [category] Category name.
   * @returns {{entries: Object[], films: Object[], filmsById: Record<string, Object>, peopleByNormalizedName: Map<string, Object>}}
   */
  window.buildSupabaseCategoryArchive = function (source = {}, category = "") {
    let allFilms = window.buildSupabaseArchiveIndexFilms(source);
    let filmsById = Object.fromEntries(allFilms.map((film) => [film.id, film]));
    let entries = [];
    let categoryFilms = [];
    let seenFilmIds = new Set();

    for (let film of allFilms) {
      for (let award of film.awards || []) {
        if (award.category !== category) continue;
        entries.push({
          film,
          award,
          type:
            award.periodType === "allTime"
              ? "allTime"
              : award.periodType || "years",
        });
        if (!seenFilmIds.has(film.id)) {
          seenFilmIds.add(film.id);
          categoryFilms.push(film);
        }
      }
    }

    let peopleByNormalizedName = new Map();
    for (let person of source.people || []) {
      let name = String(person?.name || "").trim();
      if (!name) continue;
      let normalized = window.normalizePersonName?.(name) || name.toLowerCase();
      let url = String(person?.portrait_url || "").trim();
      peopleByNormalizedName.set(normalized, {
        id: person.id || normalized,
        supabasePersonId: person.id || "",
        name,
        portrait: url ? { url, status: "resolved" } : null,
      });
    }

    return { entries, films: categoryFilms, filmsById, peopleByNormalizedName };
  };

  /**
   * Builds a complete direct-read archive for `compare.js` and
   * `compare-targets.js` from scoped Supabase domains and
   * `read_people_directory_edges()` without `window.state`,
   * `rebuildAggregates()`, `rebuildPeopleIndex()`, or `rebuildFranchiseIndex()`.
   * @param {Object} [source] Raw domain rows (`watched`, `watchlist`, `rankings`, `personalAwards`, `franchises`, `people`, `ownProjects`).
   * @param {Object[]} [edges] Rows from `loadSupabasePeopleDirectoryEdges()`.
   * @returns {Object} Direct compare archive.
   */
  window.buildSupabaseCompareArchive = function (source = {}, edges = []) {
    let peopleArchive = window.buildSupabasePeopleArchive(source, edges);
    let filmsById = peopleArchive.filmsById;
    let films = Object.values(filmsById);
    let filmLookup = new Map();
    for (let film of films) {
      filmLookup.set(film.id, film);
      if (film.year && film.title) {
        let legacyId = `${film.year}::${window.normalizeTitle?.(film.title) || film.title.toLowerCase()}`;
        if (!filmLookup.has(legacyId)) filmLookup.set(legacyId, film);
      }
    }

    let personLookup = new Map();
    for (let person of peopleArchive.people) {
      personLookup.set(person.id, person);
      let normalized =
        window.normalizePersonName?.(person.name) || person.name.toLowerCase();
      if (normalized && !personLookup.has(normalized)) {
        personLookup.set(normalized, person);
      }
    }

    let watchlist = window.buildSupabaseArchiveWatchlist(source.watchlist);
    let watchlistById = new Map(
      watchlist.map((item) => [
        item.id || window.watchlistItemId?.(item),
        item,
      ]),
    );
    let watchlistByFilmId = new Map(
      watchlist.map((item) => [item.supabaseFilmId || item.id, item]),
    );

    let franchiseArchive = window.buildSupabaseFranchiseArchive(source);
    let franchisesById = {};
    for (let entry of franchiseArchive.franchises || []) {
      if (!entry.franchise?.id) continue;
      franchisesById[entry.franchise.id] = entry;
    }

    let tags = window.buildFilmTagIndexFromFilms
      ? window.buildFilmTagIndexFromFilms(films, watchlist)
      : [];
    let tagsByName = new Map(
      tags.map((tag) => [String(tag.name || "").toLowerCase(), tag]),
    );

    let projectsById = new Map();
    for (let project of source.ownProjects || []) {
      if (!project?.id) continue;
      let filmIds = [];
      let watchlistIds = [];
      for (let item of project.project_items || []) {
        if (filmsById[item.film_id]) {
          filmIds.push(item.film_id);
        } else if (watchlistByFilmId.has(item.film_id)) {
          let wl = watchlistByFilmId.get(item.film_id);
          watchlistIds.push(wl.id || window.watchlistItemId?.(wl));
        }
      }
      projectsById.set(project.id, {
        project,
        filmIds,
        watchlistIds,
      });
    }

    let periods = {
      years: {},
      decades: {},
      centuries: {},
      allTime: { films: [] },
    };
    for (let film of films) {
      if (/^\d{4}$/.test(String(film.year || ""))) {
        let year = String(film.year);
        (periods.years[year] ||= { films: [] }).films.push({ id: film.id });
        let decade = window.getDecadeKey?.(year);
        if (decade) {
          (periods.decades[decade] ||= { films: [] }).films.push({
            id: film.id,
          });
        }
        let century = window.getCenturyKey?.(year);
        if (century) {
          (periods.centuries[century] ||= { films: [] }).films.push({
            id: film.id,
          });
        }
      }
      if (Number(film.allTimeRank) > 0) {
        periods.allTime.films.push({ id: film.id });
      }
    }

    let creditSubjectsById = window.buildSupabaseCreditSubjects(source);

    return {
      films,
      filmsById,
      filmLookup,
      people: peopleArchive.people,
      peopleById: peopleArchive.peopleById,
      personLookup,
      franchisesById,
      franchiseEntries: franchiseArchive.franchises || [],
      tags,
      tagsByName,
      projectsById,
      periods,
      creditSubjectsById,
      watchlist,
      watchlistById,
    };
  };

  /**
   * Builds watched feature films, non-feature watched films, and lightweight
   * period buckets directly from scoped Supabase domains (`watched`,
   * `rankings`, `personalAwards`) for `period.js` without
   * `projectSupabaseArchiveState()` or `rebuildAggregates()`.
   * @param {{watched?: Object[], rankings?: Object[], personalAwards?: Object[]}} [source] Raw domain rows.
   * @returns {{filmsById: Record<string, Object>, watchedOther: Object[], periods: Object}}
   */
  window.buildSupabasePeriodArchive = function (source = {}) {
    let filmsBySupabaseId = new Map();
    for (let row of source.watched || []) {
      let film = row?.films;
      let id = film?.id || row?.film_id;
      if (!id || !film) continue;
      let directorCredits = (film.credits || []).filter(
        (credit) => credit?.role === "director" && credit?.people?.name,
      );
      let directors = directorCredits.map((credit) => credit.people.name);
      let directorIds = directorCredits.map(
        (credit) => credit.people?.id || null,
      );
      let directorUncredited = directorCredits.map((credit) =>
        Boolean(credit.uncredited),
      );
      let posterUrl = String(film.poster_url || "").trim();
      let record = {
        id,
        supabaseFilmId: id,
        supabaseWatchedId: row.id || "",
        supabaseWatchedUpdatedAt: row.updated_at || "",
        title: film.title || "",
        swedishTitle: film.swedish_title || "",
        year: film.year != null ? String(film.year) : "",
        director: directors.join(", "),
        directors,
        directorIds,
        directorUncredited,
        tmdbId:
          film.tmdb_tv_ref ||
          (film.tmdb_id != null ? String(film.tmdb_id) : ""),
        country: film.country || "",
        primaryCountry: film.primary_country || "",
        originalLanguage: film.original_language || "",
        medium: film.medium || "unknown",
        screenplayType: film.screenplay_type || "unknown",
        adaptationSource: film.adaptation_source || "",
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
        runtimeMinutes:
          film.runtime_minutes != null ? Number(film.runtime_minutes) : null,
        letterboxdUrl: film.letterboxd_url || "",
        poster: posterUrl
          ? {
              url: posterUrl,
              source: "tmdb",
              sourceUrl: "",
              providerId:
                film.tmdb_tv_ref ||
                (film.tmdb_id != null ? String(film.tmdb_id) : ""),
              fetchedAt: "",
            }
          : null,
        tags: extractTags(film),
        franchises: [],
        awards: [],
        ratingValue: row.rating != null ? Number(row.rating) : null,
        ratingModifier: row.rating_modifier || "",
        rating: "",
        dateWatched: row.date_watched || "",
        review: row.review || "",
        wantToRewatch: Boolean(row.want_to_rewatch),
        rewatchTier: row.rewatch_tier || "",
        rewatchTierModifier: row.rewatch_tier_modifier || "",
        rewatchPosition: row.rewatch_position ?? null,
        musicScore: row.music_score || "",
        musicRating: row.music_rating || "",
        musicRatingValue: row.music_rating_value ?? null,
        views: row.views || null,
        platform: row.platform || "",
        allTimeRank: null,
        centuryRank: null,
        decadeRank: null,
        yearRank: null,
        rankConfirmed: false,
        rankConfirmedByScope: {
          years: false,
          decades: false,
          centuries: false,
          allTime: false,
        },
        suppressAllTimeRank: false,
      };
      if (record.ratingValue != null) {
        record.rating = window.renderFilmRating?.(record) || "";
      }
      filmsBySupabaseId.set(id, record);
    }

    for (let ranking of source.rankings || []) {
      let field =
        window.RANK_FIELD_BY_SCOPE_TYPE?.[ranking?.scope_type] ||
        rankFieldForScope(ranking?.scope_type);
      let scopeType = ranking?.scope_type;
      (ranking.ranking_entries || []).forEach((entry, index) => {
        let film = filmsBySupabaseId.get(entry?.film_id);
        if (!film) return;
        let rank = entry.rank ?? index + 1;
        if (field) {
          film[field] = rank;
          if (scopeType && scopeType in film.rankConfirmedByScope) {
            film.rankConfirmedByScope[scopeType] =
              entry.rank_confirmed !== false;
          }
        }
        if (scopeType === "allTime" || scopeType === "all_time") {
          film.rankConfirmed = entry.rank_confirmed !== false;
          film.suppressAllTimeRank = Boolean(entry.suppress_all_time_rank);
          if (entry.tie_group_id) {
            film.rankingGroupId = entry.tie_group_id;
            film.rankingGroupTitle = entry.tie_group_title || "";
          }
        }
      });
    }

    for (let group of source.personalAwards || []) {
      let periodType = normalizedPeriodType(group?.scope_type, group?.scope);
      let year = String(group?.scope || "");
      for (let nomination of group?.personal_nominations || []) {
        let film = filmsBySupabaseId.get(nomination?.film_id);
        if (!film || !nomination?.category) continue;
        let recipients = (nomination.personal_nomination_recipients || [])
          .map((recipient) => {
            let name = String(recipient?.recipient_name || "").trim();
            if (!name) return null;
            return {
              name,
              personId:
                window.normalizePersonName?.(name) || name.toLowerCase(),
              supabasePersonId: recipient.person_id || null,
            };
          })
          .filter(Boolean);
        film.awards.push({
          supabaseNominationId: nomination.id || "",
          category: nomination.category,
          placement: Number(nomination.placement) || 0,
          year,
          periodType,
          detail: String(nomination.detail || "").trim(),
          recipients,
          recipientText: recipients.map((r) => r.name).join(", "),
        });
      }
    }

    let filmsById = {};
    let watchedOther = [];
    let periods = {
      years: {},
      decades: {},
      centuries: {},
      allTime: { films: [] },
    };
    for (let film of filmsBySupabaseId.values()) {
      if (window.isNonFeatureFilm?.(film)) {
        watchedOther.push(film);
        continue;
      }
      filmsById[film.id] = film;
      if (/^\d{4}$/.test(String(film.year || ""))) {
        let year = String(film.year);
        (periods.years[year] ||= { films: [] }).films.push({ id: film.id });
        let decade = window.getDecadeKey?.(year);
        if (decade) {
          (periods.decades[decade] ||= { films: [] }).films.push({
            id: film.id,
          });
        }
        let century = window.getCenturyKey?.(year);
        if (century) {
          (periods.centuries[century] ||= { films: [] }).films.push({
            id: film.id,
          });
        }
      }
      if (Number(film.allTimeRank) > 0 && !film.suppressAllTimeRank) {
        periods.allTime.films.push({ id: film.id });
      }
    }

    return { filmsById, watchedOther, periods };
  };

  /**
   * Computes per-category nomination, winner, and latest annual winner counts
   * from direct-read film summaries for `renderCategoryIndexBoard()`.
   * @param {Object[]} films Film summaries from `buildSupabaseArchiveIndexFilms()`.
   * @returns {Map<string, {nominations: number, winners: number, latestWinner: Object|null, latestYear: number}>}
   */
  window.buildSupabaseCategorySummaries = function (films = []) {
    let summaries = new Map(
      (window.getOrderedCategories?.() || []).map((category) => [
        category,
        { nominations: 0, winners: 0, latestWinner: null, latestYear: 0 },
      ]),
    );
    for (let film of films) {
      for (let award of film.awards || []) {
        let summary = summaries.get(award.category);
        if (!summary) continue;
        summary.nominations += 1;
        if (Number(award.placement) !== 1) continue;
        summary.winners += 1;
        let year = Number(award.year);
        let annual = /^\d{4}$/.test(String(award.year || ""));
        if (
          annual &&
          (year > summary.latestYear ||
            (year === summary.latestYear &&
              Number(film.allTimeRank || Number.MAX_SAFE_INTEGER) <
                Number(
                  summary.latestWinner?.allTimeRank || Number.MAX_SAFE_INTEGER,
                )))
        ) {
          summary.latestWinner = film;
          summary.latestYear = year;
        }
      }
    }
    return summaries;
  };
})();
