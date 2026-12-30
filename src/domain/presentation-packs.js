/**
 * @file Resolves a presentation-pack scope reference (project, franchise,
 * person, tag, category, period, or a watched-year recap) to the films and
 * watchlist items it covers, so the showcase page can generate a pack
 * without a second, unrelated presentation system.
 */

function resolveProjectPackScope(id, directArchive) {
  if (directArchive) {
    let project = (directArchive.ownProjects || []).find(
      (item) => item?.id === id,
    );
    if (!project) return null;
    let films = [];
    let watchlist = [];
    for (let item of project.project_items || []) {
      if (directArchive.filmsById?.[item.film_id]) {
        films.push(directArchive.filmsById[item.film_id]);
      } else if (directArchive.watchlistByFilmId?.has(item.film_id)) {
        watchlist.push(directArchive.watchlistByFilmId.get(item.film_id));
      }
    }
    return {
      name: project.name,
      pageUrl: window.projectPageUrl(project.id),
      films,
      watchlist,
    };
  }
  let project = window.findProjectById?.(id);
  if (!project) return null;
  let progress = window.projectProgress?.(project) || {};
  return {
    name: project.name,
    pageUrl: window.projectPageUrl(project.id),
    films: (progress.watched || [])
      .map((record) => record.film)
      .filter(Boolean),
    watchlist: (progress.watchlist || [])
      .map((record) => record.item)
      .filter(Boolean),
  };
}

function resolveFranchisePackScope(id, directArchive) {
  if (directArchive) {
    let entry = (directArchive.franchiseArchive?.franchises || []).find(
      (item) => item.franchise?.id === id,
    );
    if (!entry) return null;
    return {
      name: entry.franchise.name,
      pageUrl: window.franchisePageUrl(entry.franchise.id),
      films: entry.films || [],
      watchlist: entry.watchlist || [],
    };
  }
  let franchiseIndex =
    window.ensureFranchiseIndex?.() || window.state.franchisesById || {};
  let franchise = franchiseIndex[id];
  if (!franchise) return null;
  let otherById = new Map(
    (window.state.watchedOther || []).map((film) => [film.id, film]),
  );
  let films = (franchise.films || [])
    .map(
      (entry) =>
        window.state.filmsById?.[entry.filmId] || otherById.get(entry.filmId),
    )
    .filter(Boolean);
  let watchlist = (franchise.watchlistFilms || [])
    .map((entry) => window.findWatchlistItemById?.(entry.itemId))
    .filter(Boolean);
  return {
    name: franchise.name,
    pageUrl: window.franchisePageUrl(franchise.id),
    films,
    watchlist,
  };
}

function resolvePersonPackScope(id, directArchive) {
  if (directArchive) {
    let person =
      directArchive.peopleById?.[id] ||
      (directArchive.people || []).find(
        (entry) =>
          window.normalizePersonName?.(entry.name) ===
          window.normalizePersonName?.(id),
      );
    if (!person) return null;
    let films = (person.filmIds || [])
      .map((filmId) => directArchive.filmsById?.[filmId])
      .filter(Boolean);
    return {
      name: person.name,
      pageUrl: window.personPageUrl(person.id),
      films,
      watchlist: [],
    };
  }
  let people = window.ensurePeopleIndex?.() || window.state.peopleById || {};
  let person = people[id];
  if (!person) return null;
  let otherById = new Map(
    (window.state.watchedOther || []).map((film) => [film.id, film]),
  );
  let films = (person.filmIds || [])
    .map((filmId) => window.findFilmById?.(filmId) || otherById.get(filmId))
    .filter(Boolean);
  (person.watchedOtherIds || []).forEach((filmId) => {
    let film = otherById.get(filmId);
    if (film && !films.includes(film)) films.push(film);
  });
  return {
    name: person.name,
    pageUrl: window.personPageUrl(person.id),
    films,
    watchlist: [],
  };
}

function resolveTagPackScope(id, directArchive) {
  if (directArchive) {
    let tags =
      window.buildFilmTagIndexFromFilms?.(
        directArchive.films || [],
        directArchive.watchlist || [],
      ) || [];
    let normalized = String(id || "")
      .trim()
      .toLowerCase();
    let record = tags.find(
      (entry) => String(entry.name || "").toLowerCase() === normalized,
    );
    if (!record) return null;
    return {
      name: record.name,
      pageUrl: window.tagPageUrl(record.name),
      films: record.films || [],
      watchlist: record.watchlist || [],
    };
  }
  let record = window.tagRecord?.(id);
  if (!record) return null;
  return {
    name: record.name,
    pageUrl: window.tagPageUrl(record.name),
    films: record.films || [],
    watchlist: record.watchlist || [],
  };
}

function resolveCategoryPackScope(id, directArchive) {
  let categories = window.getOrderedCategories?.() || [];
  if (!categories.includes(id)) return null;
  let allFilms = directArchive
    ? directArchive.films || []
    : Object.values(window.state.filmsById || {});
  let films = allFilms.filter((film) =>
    (film.awards || []).some((award) => award.category === id),
  );
  return {
    name: id,
    pageUrl: window.categoryPageUrl(id),
    films,
    watchlist: [],
  };
}

// Mirrors period.js's own belongsToPeriod predicate (release year/decade/
// century, or any all-time-ranked film) without the canonical-composite
// merge-film special case, which is period.html editing machinery this
// read-only pack has no reason to duplicate.
function periodFilmMatches(film, type, key) {
  if (type === "alltime") return Number(film.allTimeRank) > 0;
  if (type === "year") return String(film.year || "") === key;
  if (type === "decade") return window.getDecadeKey(film.year) === key;
  if (type === "century") return window.getCenturyKey(film.year) === key;
  return false;
}

function resolvePeriodPackScope(id, directArchive) {
  let [type, key] = String(id || "").split(":");
  let validShape =
    (type === "year" && /^\d{4}$/.test(key)) ||
    ((type === "decade" || type === "century") && /^\d{4}s$/.test(key)) ||
    (type === "alltime" && key === "alltime");
  if (!validShape) return null;
  let allFilms = directArchive
    ? directArchive.films || []
    : Object.values(window.state.filmsById || {});
  let films = allFilms.filter((film) => periodFilmMatches(film, type, key));
  return {
    periodType: type,
    periodKey: key,
    pageUrl: window.periodPageUrl(type, key),
    films,
    watchlist: [],
    targetYear: type === "year" ? key : null,
  };
}

/**
 * Returns the calendar years with any watched-date film, most recent first.
 * @param {Object} [directArchive] Optional direct-read archive.
 * @returns {string[]} Four-digit years.
 */
window.watchedRecapYears = function (directArchive) {
  let years = new Set();
  let allFilms = directArchive
    ? directArchive.films || []
    : Object.values(window.state.filmsById || {}).concat(
        window.state.watchedOther || [],
      );
  allFilms.forEach((film) => {
    let date = window.parseWatchedDate?.(film.dateWatched);
    if (date) years.add(date.slice(0, 4));
  });
  return [...years].sort((left, right) => Number(right) - Number(left));
};

function resolveYearRecapPackScope(id, directArchive) {
  if (!/^\d{4}$/.test(String(id || ""))) return null;
  let allFilms = directArchive
    ? directArchive.films || []
    : Object.values(window.state.filmsById || {}).concat(
        window.state.watchedOther || [],
      );
  let films = allFilms.filter((film) => {
    let date = window.parseWatchedDate?.(film.dateWatched);
    return date && date.slice(0, 4) === id;
  });
  return {
    recapYear: id,
    isYearRecap: true,
    pageUrl: "",
    films,
    watchlist: [],
  };
}

/**
 * Resolves a presentation-pack scope reference to its films, watchlist
 * items, and identifying data. `valid` reflects whether the referenced
 * entity itself exists (a project/franchise/person/tag can be deleted after
 * a pack URL was shared, and a category/period/year is well-formed or not);
 * an existing-but-empty scope still resolves valid with empty arrays, since
 * "nothing watched yet" is informative content, not a broken reference.
 * @param {'project'|'franchise'|'person'|'tag'|'category'|'period'|'year-recap'} type Scope type.
 * @param {string} id Scope-specific identifier.
 * @param {Object} [directArchive] Optional direct-read archive.
 * @returns {{valid:false}|{valid:true,name?:string,films:FilmRecord[],watchlist:WatchlistItem[],pageUrl?:string,targetYear:(string|null),periodType?:string,periodKey?:string,recapYear?:string,isYearRecap:boolean}} Resolved scope, or `{valid:false}`.
 */
window.resolvePresentationPackScope = function (type, id, directArchive) {
  let resolver = {
    project: resolveProjectPackScope,
    franchise: resolveFranchisePackScope,
    person: resolvePersonPackScope,
    tag: resolveTagPackScope,
    category: resolveCategoryPackScope,
    period: resolvePeriodPackScope,
    "year-recap": resolveYearRecapPackScope,
  }[type];
  let resolved = id ? resolver?.(id, directArchive) : null;
  if (!resolved) return { valid: false };
  return Object.assign(
    { valid: true, targetYear: null, isYearRecap: false },
    resolved,
  );
};
