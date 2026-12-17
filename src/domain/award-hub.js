/** @file Owns the read-only Award hub model, connecting watched periods and saved annual ballots to existing ceremony editors. */

(function () {
  /**
   * Derives period choices and annual continuation cards without creating ballots.
   * @param {SupabaseWatchedRow[]} watched Watched films joined with metadata.
   * @param {AwardProgressRow[]} progress Saved ceremony progress, counted against categories.
   * @param {string[]} categories Current ordered ceremony categories.
   * @returns {{periods: Object[], continuing: Object[], completed: Object[]}} Period choices and saved annual progress.
   */
  window.buildAwardHub = function (watched, progress, categories) {
    let scopes = new Map();
    function scope(type, key) {
      let id = `${type}:${key}`;
      if (!scopes.has(id))
        scopes.set(id, {
          type,
          key,
          name: key,
          films: [],
          nominationCount: 0,
          reviewed: 0,
          total: categories.length,
          complete: false,
        });
      return scopes.get(id);
    }
    for (let row of watched) {
      let film = row.films;
      let year = Number(film?.year);
      if (!film || !Number.isInteger(year) || year < 1000 || year > 9999)
        continue;
      for (let [type, key] of [
        ["year", String(year)],
        ["decade", `${Math.floor(year / 10) * 10}s`],
        ["century", `${Math.floor(year / 100) * 100}s`],
        ["alltime", "alltime"],
      ])
        scope(type, key).films.push(film);
    }
    let types = {
      years: "year",
      decades: "decade",
      centuries: "century",
      allTime: "alltime",
    };
    for (let row of progress) {
      let type = types[row.scope_type];
      if (!type) continue;
      let period = scope(type, type === "alltime" ? "alltime" : row.scope);
      period.nominationCount = row.nomination_count;
      period.reviewed = row.reviewed_count;
    }
    let periods = [...scopes.values()]
      .map((period) => ({
        ...period,
        complete:
          categories.length > 0 && period.reviewed === categories.length,
        href: window.awardsPageUrl(period.type, period.key),
      }))
      .sort(
        (a, b) =>
          parseInt(b.key, 10) - parseInt(a.key, 10) ||
          a.type.localeCompare(b.type),
      );
    return {
      periods,
      continuing: periods.filter(
        (period) =>
          !period.complete &&
          (period.nominationCount > 0 || period.reviewed > 0),
      ),
      completed: periods.filter((period) => period.complete),
    };
  };
})();
