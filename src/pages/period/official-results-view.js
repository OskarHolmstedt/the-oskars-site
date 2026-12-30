/** @file Selects and renders read-only official award results for one year page. */

/**
 * Returns every populated ceremony covering a calendar year for one source.
 * @param {string} year Four-digit calendar year.
 * @param {string} [sourceId] Official source id.
 * @returns {{source: OfficialResultsSource, period: OfficialResultsPeriod, periodKey: string}[]}
 */
window.officialResultsPeriodsForYear = function (
  year,
  sourceId = "academy-awards",
) {
  let source = window.state?.officialResults?.[sourceId];
  if (!source) return [];
  return Object.entries(source.periods || {})
    .filter(
      ([periodKey, period]) =>
        window.officialResultPeriodYears(periodKey).includes(year) &&
        period?.nominations?.length,
    )
    .sort(([left], [right]) =>
      left.localeCompare(right, undefined, { numeric: true }),
    )
    .map(([periodKey, period]) => ({ source, period, periodKey }));
};

/**
 * Renders category-grouped official winners and nominees for a year.
 * @param {Object} input Official period rendering context.
 * @param {OfficialResultsSource} input.source Official source metadata.
 * @param {OfficialResultsPeriod} input.period Official source period.
 * @param {string} input.year Calendar year being viewed.
 * @param {string} input.periodKey Original ceremony period key.
 * @param {boolean} [input.canEdit] Whether to offer add-to-watchlist/watched actions for unseen nominees.
 * @param {OfficialAwardPeriodComparison|null} [input.personalComparison] Personal winner comparison.
 * @param {(value:*) => string} [input.escape] HTML escaper.
 * @returns {string} Official-results HTML.
 */
window.renderPeriodOfficialResults = function ({
  source,
  period,
  year,
  periodKey,
  canEdit = true,
  personalComparison = null,
  escape = window.pageEscape,
}) {
  let ui = window.uiText || ((text) => text);
  let nominations = period?.nominations || [];
  let winners = nominations.filter((nomination) => nomination.winner).length;
  let groups = new Map();
  nominations.forEach((nomination) => {
    let entries = groups.get(nomination.category) || [];
    entries.push(nomination);
    groups.set(nomination.category, entries);
  });
  let categories = [...groups.keys()].sort(
    (left, right) =>
      window.categorySortIndex(left) - window.categorySortIndex(right) ||
      left.localeCompare(right),
  );

  function nominationHtml(nomination, showSourceCategory) {
    let isPersonalPick = window.officialNominationIsPersonalPick?.(
      nomination,
      personalComparison,
    );
    let film = nomination.filmRef;
    let titleHtml = window.formatDisplayListHtml(
      window.officialNominationFilms(nomination).map(({ title, filmRef }) => {
        let releaseYear = String(filmRef?.year || "");
        let knownYear = /^\d{4}$/.test(releaseYear);
        let sameYear = releaseYear === year;
        let yearLabel = knownYear
          ? `${releaseYear} · ${ui(sameYear ? "This year" : "Different year")}`
          : ui("Release year unknown");
        let titleLink = filmRef?.id
          ? `<a class="official-result-film" href="${escape(window.filmPageUrl(filmRef.id))}">${escape(title)}</a>`
          : `<span class="official-result-film">${escape(title)}</span>`;
        return `<span class="official-result-film-entry">${titleLink} <span class="official-result-release-year${knownYear && !sameYear ? " is-other-year" : ""}">${escape(yearLabel)}</span></span>`;
      }),
      escape,
    );
    // A nominee not yet in the viewer's own collection gets explicit,
    // opt-in add actions here instead of the previous silent automatic
    // watchlist push (removed - see shared-archive-sync.js). Only offered
    // once a tmdbId is resolved: that's what officialFilmMetadata (director/
    // country/runtime/poster for every resolved nominee) is keyed by, and
    // what addFilmRecordToWatched needs to fetch real TMDB metadata.
    let nomineeActionsHtml =
      canEdit && !film?.id && nomination.tmdbId
        ? `<div class="official-result-actions">${window.renderCollectionActionButton({ kind: "watchlist", label: ui("Add to watchlist"), escape, attributes: { "data-add-official-nominee-watchlist-tmdb-id": nomination.tmdbId } })}${window.renderCollectionActionButton({ kind: "watched", label: ui("Add to watched"), escape, attributes: { "data-add-official-nominee-watched-tmdb-id": nomination.tmdbId } })}</div>`
        : "";
    let creditParts = [];
    if (nomination.recipient)
      creditParts.push(
        `<span>${escape(window.formatOfficialField(nomination.recipient))}</span>`,
      );
    if (nomination.detail)
      creditParts.push(
        `<span>${escape(window.formatOfficialField(nomination.detail))}</span>`,
      );
    if (showSourceCategory && nomination.sourceCategory)
      creditParts.push(
        `<span class="official-result-source-category">${escape(nomination.sourceCategory)}</span>`,
      );
    let label = nomination.winner
      ? ui("Official winner")
      : ui("Official nominee");
    return `<li class="official-result-nomination${nomination.winner ? " is-winner" : ""}${isPersonalPick ? " is-personal-pick" : ""}">
      <span class="official-result-status" aria-label="${escape(label)}">${nomination.winner ? "🏆" : ""}</span>
      <div><div class="official-result-title">${titleHtml}${nomination.winner ? `<strong>${escape(ui("Winner"))}</strong>` : ""}${isPersonalPick ? `<strong class="official-result-personal-pick">${escape(ui("Your pick"))}</strong>` : ""}</div>${creditParts.length ? `<div class="official-result-credit">${creditParts.join('<span aria-hidden="true">·</span>')}</div>` : ""}${nomineeActionsHtml}</div>
    </li>`;
  }

  let categoryHtml = categories
    .map((category) => {
      let entries = groups
        .get(category)
        .slice()
        .sort(
          (left, right) =>
            Number(right.winner) - Number(left.winner) ||
            String(left.sourceCategory || "").localeCompare(
              String(right.sourceCategory || ""),
            ) ||
            left.sourceTitle.localeCompare(right.sourceTitle),
        );
      let sourceCategories = new Set(
        entries.map((entry) => entry.sourceCategory).filter(Boolean),
      );
      // Winner-only image, matching the personal award board's own
      // winner-only poster/portrait convention (award-view.js's
      // renderCategoryBoard) - nominees stay text-only here too.
      let winnerEntry = entries.find((entry) => entry.winner);
      let winnerImage = winnerEntry
        ? window.renderOfficialWinnerImage(winnerEntry, "winner")
        : "";
      return `<section class="official-result-category">
        <h2><a href="${escape(window.categoryPageUrl(category))}">${escape(window.localizedCategoryName?.(category) || category)}</a></h2>
        <div class="official-result-content${winnerImage ? " has-winner-poster" : ""}">${winnerImage}<ul>${entries.map((entry) => nominationHtml(entry, sourceCategories.size > 1)).join("")}</ul></div>
      </section>`;
    })
    .join("");
  let ceremony = period.ceremony
    ? `${ui("Ceremony")} ${period.ceremony} · `
    : "";
  let context = [
    ui("Award year: {year}", { year: periodKey }),
    ...(window.officialResultPeriodYears(periodKey).length > 1
      ? [ui("This ceremony is shown in each year it covers.")]
      : []),
  ].join(" · ");
  return `<section class="official-results-view" aria-label="${escape(ui("Official results"))}">
    <header><div><span class="eyebrow">${escape(source.name)}</span><h2>${escape(ui("Official results"))}</h2></div><p>${escape(ceremony)}${nominations.length} ${escape(ui("Nominations"))} · ${winners} ${escape(ui("Winners"))}</p></header>
    <p class="official-results-year-context">${escape(context)}</p>
    <div class="official-results-grid">${categoryHtml}</div>
  </section>`;
};
