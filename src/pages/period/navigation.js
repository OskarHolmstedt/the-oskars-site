/** @file Renders navigation among neighboring, parent, and child periods with available content. */

const MIN_CINEMA_CENTURY_START = 1800;
const MIN_CINEMA_DECADE_START = 1870;

function comparePeriodKeys(left, right) {
  return (
    Number.parseInt(left, 10) - Number.parseInt(right, 10) ||
    left.localeCompare(right)
  );
}

function centuryChildDecades(key, currentYear) {
  let centuryStart = Number(String(key || "").replace(/s$/, ""));
  if (!Number.isFinite(centuryStart)) return [];
  let maxDecadeStart = Math.floor(currentYear / 10) * 10 + 10;
  return Array.from({ length: 10 }, (_, digit) => centuryStart + digit * 10)
    .filter(
      (decadeStart) =>
        decadeStart >= MIN_CINEMA_DECADE_START && decadeStart <= maxDecadeStart,
    )
    .map((decadeStart) => `${decadeStart}s`);
}

function navigableCenturyKeys(currentYear = new Date().getFullYear()) {
  let maxCenturyStart = Math.floor(currentYear / 100) * 100;
  let centuries = new Set(populatedPeriodKeys("century"));
  for (
    let centuryStart = MIN_CINEMA_CENTURY_START;
    centuryStart <= maxCenturyStart;
    centuryStart += 100
  ) {
    centuries.add(`${centuryStart}s`);
  }
  return [...centuries].sort(comparePeriodKeys);
}

function populatedPeriodKeys(periodType) {
  let group =
    periodType === "year"
      ? "years"
      : periodType === "decade"
        ? "decades"
        : "centuries";
  let pattern = periodType === "year" ? /^\d{4}$/ : /^\d{4}s$/;
  let populated = new Set(
    Object.keys(state.periods?.[group] || {}).filter(
      (period) =>
        pattern.test(period) &&
        (state.periods[group][period]?.films || []).some(
          (entry) => state.filmsById?.[entry.id],
        ),
    ),
  );
  Object.values(state.filmsById || {}).forEach((film) => {
    if (!/^\d{4}$/.test(String(film.year || ""))) return;
    populated.add(
      periodType === "year"
        ? String(film.year)
        : periodType === "decade"
          ? window.getDecadeKey(film.year)
          : window.getCenturyKey(film.year),
    );
  });
  (window.watchlistPeriodKeys?.(periodType) || []).forEach((period) =>
    populated.add(period),
  );
  if (periodType === "year")
    Object.values(state.officialResults || {}).forEach((source) => {
      Object.entries(source.periods || {}).forEach(([periodKey, period]) => {
        if (!period.nominations?.length) return;
        window
          .officialResultPeriodYears(periodKey)
          .forEach((year) => populated.add(year));
      });
    });
  return [...populated].sort(comparePeriodKeys);
}

/**
 * Renders previous, parent, and next navigation for a period.
 * @param {string} type Period type.
 * @param {string} key Period key.
 * @param {(value:*) => string} [escape] HTML escaper.
 * @param {number} [currentYear] Reference year used to bound navigable centuries.
 * @returns {string}
 */
window.renderPeriodNeighborNavigation = function (
  type,
  key,
  escape = window.pageEscape,
  currentYear = new Date().getFullYear(),
) {
  if (type === "alltime") return "";
  let periods =
    type === "century"
      ? navigableCenturyKeys(currentYear)
      : populatedPeriodKeys(type);
  let index = periods.indexOf(key);
  let previous = index > 0 ? periods[index - 1] : "";
  let next = index >= 0 && index < periods.length - 1 ? periods[index + 1] : "";
  let parentType =
    type === "year" ? "decade" : type === "decade" ? "century" : "alltime";
  let parentKey =
    type === "year"
      ? window.getDecadeKey(String(key).slice(0, 4))
      : type === "decade"
        ? window.getCenturyKey(key.replace(/s$/, ""))
        : "alltime";
  let links = [
    previous
      ? `<a href="${escape(window.periodPageUrl(type, previous))}">← ${escape(previous)}</a>`
      : "",
    `<a href="${escape(window.periodPageUrl(parentType, parentKey))}">${escape(type === "century" ? window.uiText?.("All-time") || "All-time" : parentKey)}</a>`,
    next
      ? `<a href="${escape(window.periodPageUrl(type, next))}">${escape(next)} →</a>`
      : "",
  ]
    .filter(Boolean)
    .join('<span aria-hidden="true">·</span>');
  return `<nav class="period-neighbor-nav" aria-label="${escape(window.uiText?.("Related periods") || "Related periods")}">${links}</nav>`;
};

/**
 * Renders child-period links for a period.
 * @param {string} type Period type.
 * @param {string} key Period key.
 * @param {(value:*) => string} [escape] HTML escaper.
 * @param {number} [currentYear] Reference year used to cap future century decades.
 * @returns {string}
 */
window.renderPeriodChildNavigation = function (
  type,
  key,
  escape = window.pageEscape,
  currentYear = new Date().getFullYear(),
) {
  if (type === "year") return "";
  let childType =
    type === "decade" ? "year" : type === "century" ? "decade" : "century";
  // Decades link every calendar year. Centuries link cinema-era decades
  // through the next decade, plus any populated decades. All-time links
  // every navigable century from 1800s onward.
  let children =
    type === "decade"
      ? Array.from({ length: 10 }, (_, digit) =>
          String(Number(key.replace(/s$/, "")) + digit),
        )
      : type === "century"
        ? [
            ...new Set([
              ...centuryChildDecades(key, currentYear),
              ...populatedPeriodKeys(childType).filter(
                (child) =>
                  window.getCenturyKey(child.replace(/s$/, "")) === key,
              ),
            ]),
          ].sort(comparePeriodKeys)
        : navigableCenturyKeys(currentYear);
  if (!children.length) return "";
  let links = children
    .map(
      (child) =>
        `<a href="${escape(window.periodPageUrl(childType, child))}">${escape(child)}</a>`,
    )
    .join("");
  let label =
    type === "decade"
      ? window.uiText?.("Years in this decade") || "Years in this decade"
      : type === "century"
        ? window.uiText?.("Decades in this century") ||
          "Decades in this century"
        : window.uiText?.("Centuries") || "Centuries";
  return `<nav class="period-subperiod-nav" aria-label="${escape(label)}">${links}</nav>`;
};
