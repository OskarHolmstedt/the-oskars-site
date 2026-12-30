/**
 * @file Renders the compare page's 13 independent panels (film-only metrics/awards, universal overview/collaborators/awards/facets/actions, the mixed-target relationship panel, and the people/collection/period specialized profile panels) plus their shared table/formatting helpers. Target-state, search, and page orchestration stay in src/pages/compare.js.
 */
/* exported initials -- true top-level global, called bare from
 * src/pages/people.js and src/pages/compare.js; no-unused-vars can't see
 * those cross-file calls. */

// Named apart from the global escape() builtin, which this top-level script
// would otherwise shadow for every later script on the page.
let compareEscape = window.pageEscape;
let ui = window.uiText || ((text) => text);

// --- Shared render helpers --------------------------------------------------

function valueCell(value, options = {}) {
  let text =
    value === null || value === undefined || value === "" ? "—" : String(value);
  let content =
    options.href && text !== "—"
      ? `<a href="${compareEscape(options.href)}">${compareEscape(text)}</a>`
      : compareEscape(text);
  return `<td${options.className ? ` class="${compareEscape(options.className)}"` : ""}>${content}</td>`;
}

function metricRow(label, films, valueFn) {
  return `<tr><th>${compareEscape(label)}</th>${films.map((film) => valueFn(film)).join("")}</tr>`;
}

function comparePanel(title, bodyHtml, options = {}) {
  let classes = ["compare-panel", ...(options.classes || [])]
    .filter(Boolean)
    .join(" ");
  return `<section class="${classes}"><h2>${compareEscape(ui(title))}</h2>${options.introHtml || ""}${bodyHtml}</section>`;
}

// Compare tables keep their own scaffold rather than the shared
// renderLeaderboardTable (issue #104): their bodies carry row-header <th>
// cells and per-target column headers, a different contract from the
// read-only data leaderboards.
function compareTable(headers, rows, extraClasses = "") {
  let headerCells = headers.map((header) => `<th>${header}</th>`).join("");
  return `<div class="leaderboard-wrap"><table class="leaderboard compare-table${extraClasses ? ` ${extraClasses}` : ""}"><thead><tr>${headerCells}</tr></thead><tbody>${rows}</tbody></table></div>`;
}

function targetTypeLabel(target) {
  return ui(window.TARGET_TYPE_LABELS[target.type] || target.type);
}

function targetHeaderCell(target) {
  return `<th><a href="${compareEscape(target.url)}">${compareEscape(target.displayName)}</a><span class="leaderboard-meta">${compareEscape(targetTypeLabel(target))}</span></th>`;
}

function filmLinkList(films) {
  if (!films.length) return `<span class="compare-muted">—</span>`;
  return films
    .map(
      (film) =>
        `<a class="table-film-link" href="${compareEscape(window.filmPageUrl(film.id))}">${compareEscape(window.localizedFilmTitle?.(film) || film.title)}</a>`,
    )
    .join(", ");
}

function watchlistItemLinkList(items) {
  if (!items.length) return `<span class="compare-muted">—</span>`;
  return items
    .map((item) => {
      let film = window.watchlistFilmLike?.(item) || item;
      let href = window.filmPageUrl?.(item.supabaseFilmId) || "";
      let title = window.localizedFilmTitle?.(film) || item.title || film.title;
      let meta = [
        item.tier ? `${ui("Tier")} ${item.tier}` : "",
        item.year || film.year || "",
      ]
        .filter(Boolean)
        .join(" · ");
      return `${href ? `<a class="table-film-link" href="${compareEscape(href)}">${compareEscape(title)}</a>` : compareEscape(title)}${meta ? `<span class="leaderboard-meta"> ${compareEscape(meta)}</span>` : ""}`;
    })
    .join(", ");
}

function linkedPersonList(people, limit = 5) {
  if (!people.length) return `<span class="compare-muted">—</span>`;
  let visible = people
    .slice(0, limit)
    .map(
      (person) =>
        `<a class="table-film-link" href="${compareEscape(window.personPageUrl(person.id))}">${compareEscape(person.name)}</a>`,
    )
    .join(", ");
  let overflow =
    people.length > limit
      ? ` <span class="leaderboard-meta">+${compareEscape(people.length - limit)}</span>`
      : "";
  return `${visible}${overflow}`;
}

function facetEntryList(entries, limit = 5) {
  if (!entries.length) return `<span class="compare-muted">—</span>`;
  let visible = entries
    .slice(0, limit)
    .map((entry) =>
      entry.href
        ? `<a class="table-film-link" href="${compareEscape(entry.href)}">${compareEscape(entry.label)}</a>`
        : compareEscape(entry.label),
    )
    .join(", ");
  let overflow =
    entries.length > limit
      ? ` <span class="leaderboard-meta">+${compareEscape(entries.length - limit)}</span>`
      : "";
  return `${visible}${overflow}`;
}

function countSummary(values, options = {}) {
  let counts = new Map();
  (values || [])
    .map((value) => String(value || "").trim())
    .filter(Boolean)
    .forEach((value) => {
      counts.set(value, (counts.get(value) || 0) + 1);
    });
  let entries = [...counts.entries()].sort(
    (left, right) =>
      right[1] - left[1] || window.compareEnglishTitles(left[0], right[0]),
  );
  if (!entries.length) return `<span class="compare-muted">—</span>`;
  return entries
    .slice(0, options.limit || 4)
    .map(
      ([label, count]) =>
        `${compareEscape(label)} <span class="leaderboard-meta">${compareEscape(count)}</span>`,
    )
    .join(", ");
}

function categoryCountList(counts, limit = 4) {
  if (!counts.length) return `<span class="compare-muted">—</span>`;
  return counts
    .slice(0, limit)
    .map(
      ([category, count]) =>
        `<a class="table-film-link" href="${compareEscape(window.categoryPageUrl(category))}">${compareEscape(window.localizedCategoryName?.(category) || category)}</a><span class="leaderboard-meta"> ${compareEscape(count)}</span>`,
    )
    .join(", ");
}

function topRepresentedFilms(filmIds, limit = 3) {
  return (filmIds || [])
    .map((id) => window.compareFilmById(id))
    .filter(Boolean)
    .sort(
      (left, right) =>
        Number(left.allTimeRank || 999999) -
          Number(right.allTimeRank || 999999) ||
        Number(left.year || 9999) - Number(right.year || 9999) ||
        window.compareEnglishTitles(left.title, right.title),
    )
    .slice(0, limit);
}

function topWatchlistItems(target, limit = 2) {
  return window
    .compareTargetWatchlistItems(target)
    .sort(
      (left, right) =>
        (window.watchlistTierGrade?.(
          left.tier,
          left.tier_modifier || left.tierModifier,
        ) ??
          window.watchlistTierRank?.(left.tier) ??
          999) -
          (window.watchlistTierGrade?.(
            right.tier,
            right.tier_modifier || right.tierModifier,
          ) ??
            window.watchlistTierRank?.(right.tier) ??
            999) ||
        Number(left.order || 999999) - Number(right.order || 999999) ||
        Number(left.year || 9999) - Number(right.year || 9999) ||
        window.compareEnglishTitles(left.title, right.title),
    )
    .slice(0, limit);
}

function normalizeList(values) {
  return (
    Array.isArray(values)
      ? values
      : String(values || "").split(/\s*(?:,|&|\band\b)\s*/i)
  )
    .map((value) => String(value || "").trim())
    .filter(Boolean);
}

function scoreText(stats) {
  return `${stats.awardScore} (${window.formatNormalizedAwardScore(stats.normalizedAwardScore)})`;
}

function rankLink(type, key, rank) {
  return rank ? window.periodPageUrl(type, key) : "";
}

function initials(name) {
  return window.initialsFor(name) || "?";
}

// --- Film-only panels (every target is a film) ------------------------------

function statsFor(film, periodType) {
  let awards = (film.awards || []).filter(
    (award) => window.awardScorePeriodType(award) === periodType,
  );
  return calculateAwardStats(awards);
}

function filmMetricBundle(film) {
  let annualStats = statsFor(film, "years");
  let decadeStats = statsFor(film, "decades");
  let centuryStats = statsFor(film, "centuries");
  let allTimeStats = statsFor(film, "allTime");
  let totalStats = calculateAwardStats(film.awards || []);
  return { annualStats, decadeStats, centuryStats, allTimeStats, totalStats };
}

function sharedByKey(
  films,
  valuesFn,
  keyFn = (value) => normalizeTitle(value),
  labelFn = (value) => value,
) {
  let [first, ...rest] = films.map(valuesFn);
  if (!first?.length) return [];
  return first
    .filter((value) => {
      let key = keyFn(value);
      return (
        key &&
        rest.every((values) =>
          values.some((candidate) => keyFn(candidate) === key),
        )
      );
    })
    .map(labelFn);
}

function traitChip(label, value, href) {
  let content = href
    ? `<a href="${compareEscape(href)}">${compareEscape(value)}</a>`
    : compareEscape(value);
  return `<span class="compare-trait"><b>${compareEscape(ui(label))}</b>${content}</span>`;
}

function sharedPeopleByProfession(films) {
  let professions = window.PERSON_PROFESSION_ORDER.filter(
    (profession) => profession !== "Director",
  );
  return professions.flatMap((profession) => {
    let shared = sharedByKey(
      films,
      (film) => film.peopleByProfession?.[profession] || [],
      (person) => person.id,
      (person) => person,
    );
    return shared.map((person) => ({
      profession,
      id: person.id,
      name: person.name,
    }));
  });
}

window.compareRenderSharedTraitsPanel = function (films) {
  let traits = [];
  let years = [
    ...new Set(
      films
        .map((film) => String(film.year || ""))
        .filter((year) => /^\d{4}$/.test(year)),
    ),
  ];
  if (
    years.length === 1 &&
    films.every((film) => String(film.year || "") === years[0])
  ) {
    traits.push(
      traitChip("Year", years[0], window.periodPageUrl("year", years[0])),
    );
  }
  let decades = [
    ...new Set(
      films
        .map((film) =>
          /^\d{4}$/.test(String(film.year || ""))
            ? window.getDecadeKey(film.year)
            : "",
        )
        .filter(Boolean),
    ),
  ];
  if (decades.length === 1 && decades[0] !== "unknown")
    traits.push(
      traitChip(
        "Decade",
        decades[0],
        window.periodPageUrl("decade", decades[0]),
      ),
    );
  let centuries = [
    ...new Set(
      films
        .map((film) =>
          /^\d{4}$/.test(String(film.year || ""))
            ? window.getCenturyKey(film.year)
            : "",
        )
        .filter(Boolean),
    ),
  ];
  if (centuries.length === 1 && centuries[0] !== "unknown")
    traits.push(
      traitChip(
        "Century",
        centuries[0],
        window.periodPageUrl("century", centuries[0]),
      ),
    );

  let countries = sharedByKey(films, (film) => normalizeList(film.country));
  countries
    .slice(0, 4)
    .forEach((country) => traits.push(traitChip("Country", country)));
  let media = [
    ...new Set(
      films
        .map((film) => film.medium)
        .filter((value) => value && value !== "unknown"),
    ),
  ];
  if (media.length === 1 && films.every((film) => film.medium === media[0]))
    traits.push(traitChip("Medium", media[0]));
  let screenplayTypes = [
    ...new Set(
      films
        .map((film) => film.screenplayType)
        .filter((value) => value && value !== "unknown"),
    ),
  ];
  if (
    screenplayTypes.length === 1 &&
    films.every((film) => film.screenplayType === screenplayTypes[0])
  )
    traits.push(traitChip("Screenplay", screenplayTypes[0]));

  sharedByKey(films, (film) =>
    normalizeList(film.directors?.length ? film.directors : film.director),
  )
    .slice(0, 4)
    .forEach((name) =>
      traits.push(
        traitChip(
          "Director",
          name,
          window.personPageUrl(window.normalizePersonName(name)),
        ),
      ),
    );
  sharedPeopleByProfession(films)
    .slice(0, 10)
    .forEach((person) => {
      traits.push(
        traitChip(
          person.profession,
          person.name,
          window.personPageUrl(person.id),
        ),
      );
    });
  sharedByKey(films, (film) => window.parseFilmTags?.(film.tags) || [])
    .slice(0, 8)
    .forEach((tag) =>
      traits.push(traitChip("Tag", tag, window.tagPageUrl(tag))),
    );
  sharedByKey(
    films,
    (film) => window.normalizeFranchiseMemberships?.(film.franchises) || [],
    (membership) => membership.id,
    (membership) => membership.name || membership.id,
  )
    .slice(0, 6)
    .forEach((name) => {
      let membership = films
        .flatMap(
          (film) =>
            window.normalizeFranchiseMemberships?.(film.franchises) || [],
        )
        .find((item) => (item.name || item.id) === name);
      traits.push(
        traitChip(
          "Franchise",
          name,
          membership?.id ? window.franchisePageUrl(membership.id) : "",
        ),
      );
    });

  return comparePanel(
    "Shared traits",
    `<div class="compare-trait-list">${traits.join("") || `<span class="compare-muted">${compareEscape(ui("No obvious shared metadata."))}</span>`}</div>`,
    { classes: ["compare-shared-panel"] },
  );
};

window.compareRenderMetricsPanel = function (films) {
  let bundles = new Map(films.map((film) => [film.id, filmMetricBundle(film)]));
  let rows = [
    metricRow(ui("Year"), films, (film) =>
      valueCell(film.year, {
        href: film.year ? window.periodPageUrl("year", film.year) : "",
      }),
    ),
    metricRow(ui("Director"), films, (film) =>
      valueCell(
        window.compactNameList?.(film.director || film.directors || [])
          .displayText ||
          film.director ||
          (film.directors || []).join(", "),
      ),
    ),
    metricRow(ui("Rating"), films, (film) => valueCell(film.rating)),
    metricRow(ui("Country"), films, (film) => valueCell(film.country)),
    metricRow(ui("All-time rank"), films, (film) =>
      valueCell(film.allTimeRank, {
        href: rankLink("alltime", "alltime", film.allTimeRank),
      }),
    ),
    metricRow(ui("Century rank"), films, (film) =>
      valueCell(film.centuryRank, {
        href: rankLink(
          "century",
          window.getCenturyKey(film.year),
          film.centuryRank,
        ),
      }),
    ),
    metricRow(ui("Decade rank"), films, (film) =>
      valueCell(film.decadeRank, {
        href: rankLink(
          "decade",
          window.getDecadeKey(film.year),
          film.decadeRank,
        ),
      }),
    ),
    metricRow(ui("Year rank"), films, (film) =>
      valueCell(film.yearRank, {
        href: rankLink("year", film.year, film.yearRank),
      }),
    ),
    metricRow(ui("Year score"), films, (film) =>
      valueCell(scoreText(bundles.get(film.id).annualStats), {
        className: "compare-number-cell",
      }),
    ),
    metricRow(ui("Decade score"), films, (film) =>
      valueCell(scoreText(bundles.get(film.id).decadeStats), {
        className: "compare-number-cell",
      }),
    ),
    metricRow(ui("Century score"), films, (film) =>
      valueCell(scoreText(bundles.get(film.id).centuryStats), {
        className: "compare-number-cell",
      }),
    ),
    metricRow(ui("All-time score"), films, (film) =>
      valueCell(scoreText(bundles.get(film.id).allTimeStats), {
        className: "compare-number-cell",
      }),
    ),
    metricRow(ui("Total wins"), films, (film) =>
      valueCell(bundles.get(film.id).totalStats.wins, {
        className: "compare-number-cell",
      }),
    ),
    metricRow(ui("Total nominations"), films, (film) =>
      valueCell(bundles.get(film.id).totalStats.nominations, {
        className: "compare-number-cell",
      }),
    ),
    metricRow(ui("Big wins"), films, (film) =>
      valueCell(bundles.get(film.id).annualStats.bigWin),
    ),
  ].join("");
  let headers = [
    compareEscape(ui("Measure")),
    ...films.map((film) =>
      compareEscape(window.localizedFilmTitle?.(film) || film.title),
    ),
  ];
  return comparePanel("Metrics", compareTable(headers, rows));
};

function awardGroupKey(award) {
  return `${window.getAwardPeriodType(award)}\n${award.year || ""}\n${award.category || ""}`;
}

function directCompetitionKeys(films) {
  let groups = new Map();
  films.forEach((film) =>
    (film.awards || []).forEach((award) => {
      let key = awardGroupKey(award);
      let group = groups.get(key) || { award, entries: [] };
      group.entries.push({ film, award });
      groups.set(key, group);
    }),
  );
  return new Set(
    [...groups.values()]
      .map((group) => {
        let seenFilms = new Set(group.entries.map((entry) => entry.film.id));
        return seenFilms.size >= 2 ? awardGroupKey(group.award) : "";
      })
      .filter(Boolean),
  );
}

function awardCell(film, category, competitionKeys) {
  let awards = (film.awards || [])
    .filter((award) => award.category === category)
    .sort(
      (left, right) =>
        Number(String(left.year || "").replace(/\D/g, "")) -
          Number(String(right.year || "").replace(/\D/g, "")) ||
        Number(left.placement) - Number(right.placement),
    );
  if (!awards.length) return "<td>—</td>";
  let parts = awards
    .map((award) => {
      let type = window.getAwardPeriodType(award);
      let periodLabel = award.year === "alltime" ? "All-time" : award.year;
      let href = window.periodPageUrl(type, award.year);
      let isCompetition = competitionKeys.has(awardGroupKey(award));
      return `<span class="${isCompetition ? "compare-direct-marker" : ""}"><a href="${compareEscape(href)}">${window.pagePlacement(award.placement)}</a><span>${compareEscape(periodLabel)}</span>${isCompetition ? `<b title="${compareEscape(ui("Direct competition among compared films"))}">${compareEscape(ui("Direct"))}</b>` : ""}</span>`;
    })
    .join("");
  return `<td class="compare-award-cell">${parts}</td>`;
}

window.compareRenderAwardsPanel = function (films) {
  let categories = [
    ...new Set(
      films.flatMap((film) =>
        (film.awards || []).map((award) => award.category),
      ),
    ),
  ].sort((left, right) => categorySortIndex(left) - categorySortIndex(right));
  let competitionKeys = directCompetitionKeys(films);
  let rows = categories
    .map((category) => {
      let hasCompetition = films.some((film) =>
        (film.awards || []).some(
          (award) =>
            award.category === category &&
            competitionKeys.has(awardGroupKey(award)),
        ),
      );
      return `<tr${hasCompetition ? ' class="compare-direct-competition"' : ""}><th><a href="${compareEscape(window.categoryPageUrl(category))}">${compareEscape(window.localizedCategoryName?.(category) || category)}</a></th>${films.map((film) => awardCell(film, category, competitionKeys)).join("")}</tr>`;
    })
    .join("");
  let headers = [
    compareEscape(ui("Category")),
    ...films.map((film) =>
      compareEscape(window.localizedFilmTitle?.(film) || film.title),
    ),
  ];
  return comparePanel(
    "Award overlap",
    compareTable(
      headers,
      rows ||
        `<tr><td colspan="${films.length + 1}">${compareEscape(ui("No nominations"))}</td></tr>`,
      "compare-awards-table",
    ),
  );
};

// --- Universal panels (render for every target mix) -------------------------

function targetMetricValue(target, key) {
  let value = target.metrics?.[key];
  return value === null || value === undefined || value === "" ? "—" : value;
}

window.compareRenderOverviewPanel = function (targets) {
  let metricKeys = [
    ...new Set(targets.flatMap((target) => Object.keys(target.metrics || {}))),
  ];
  let rows = [
    `<tr><th>${compareEscape(ui("Type"))}</th>${targets.map((target) => valueCell(targetTypeLabel(target))).join("")}</tr>`,
    `<tr><th>${compareEscape(ui("Name"))}</th>${targets.map((target) => valueCell(target.displayName, { href: target.url })).join("")}</tr>`,
    ...metricKeys.map(
      (key) =>
        `<tr><th>${compareEscape(ui(key))}</th>${targets
          .map((target) => {
            let value = targetMetricValue(target, key);
            return valueCell(value, {
              className: typeof value === "number" ? "compare-number-cell" : "",
            });
          })
          .join("")}</tr>`,
    ),
  ].join("");
  let headers = [
    compareEscape(ui("Measure")),
    ...targets.map((target) => compareEscape(target.displayName)),
  ];
  return comparePanel("Overview", compareTable(headers, rows));
};

window.compareRenderRepresentedFilmsPanel = function (targets) {
  let filmSets = targets.map((target) => new Set(target.filmIds));
  let sharedFilmIds = filmSets.length
    ? [...filmSets[0]].filter((id) => filmSets.every((set) => set.has(id)))
    : [];
  let sharedFilms = topRepresentedFilms(sharedFilmIds, 8);
  let rows = targets
    .map(
      (target) => `<tr>
      ${targetHeaderCell(target)}
      <td class="compare-number-cell">${compareEscape(target.filmIds.length)}</td>
      <td class="compare-number-cell">${compareEscape(target.watchlistIds.length)}</td>
      <td class="compare-number-cell">${compareEscape(window.formatAverageRating(target.ratingStatistics.mean))}</td>
      <td class="compare-number-cell">${compareEscape(window.formatRatingStatistic(target.ratingStatistics.standardDeviation))}</td>
      <td class="compare-number-cell">${compareEscape(`${target.ratingStatistics.ratedCount}/${target.ratingStatistics.totalCount} (${target.ratingStatistics.coveragePercent}%)`)}</td>
      <td>${filmLinkList(topRepresentedFilms(target.filmIds, 4))}</td>
    </tr>`,
    )
    .join("");
  let sharedHtml = sharedFilms.length
    ? `<p class="compare-muted">${compareEscape(ui("Shared films"))}: ${filmLinkList(sharedFilms)}</p>`
    : `<p class="compare-muted">${compareEscape(ui("No shared represented films."))}</p>`;
  return comparePanel(
    "Represented films",
    compareTable(
      [
        ui("Target"),
        ui("Watched"),
        ui("Watchlist"),
        ui("Average rating"),
        ui("Standard deviation"),
        ui("Rated coverage"),
        ui("Top films"),
      ].map(compareEscape),
      rows,
    ),
    { introHtml: sharedHtml },
  );
};

function targetAwardCategoryCounts(entries) {
  let counts = new Map();
  entries.forEach(({ award }) => {
    if (!award.category) return;
    counts.set(award.category, (counts.get(award.category) || 0) + 1);
  });
  return [...counts.entries()].sort(
    (left, right) =>
      categorySortIndex(left[0]) - categorySortIndex(right[0]) ||
      right[1] - left[1] ||
      window.compareEnglishTitles(left[0], right[0]),
  );
}

window.compareRenderAwardFootprintPanel = function (targets) {
  let targetEntries = targets.map((target) => ({
    target,
    entries: window.compareTargetAwardEntries(target),
  }));
  let categorySets = targetEntries.map(
    ({ entries }) =>
      new Set(entries.map(({ award }) => award.category).filter(Boolean)),
  );
  let sharedCategories = categorySets.length
    ? [...categorySets[0]]
        .filter((category) => categorySets.every((set) => set.has(category)))
        .sort(
          (left, right) =>
            categorySortIndex(left) - categorySortIndex(right) ||
            window.compareEnglishTitles(left, right),
        )
    : [];
  let rows = targetEntries
    .map(({ target, entries }) => {
      let stats = calculateAwardStats(entries.map(({ award }) => award));
      return `<tr>
      ${targetHeaderCell(target)}
      <td class="compare-number-cell">${compareEscape(stats.wins)}</td>
      <td class="compare-number-cell">${compareEscape(stats.nominations)}</td>
      <td class="compare-number-cell">${compareEscape(scoreText(stats))}</td>
      <td>${categoryCountList(targetAwardCategoryCounts(entries))}</td>
    </tr>`;
    })
    .join("");
  let sharedHtml = sharedCategories.length
    ? `<p class="compare-muted">${compareEscape(ui("Shared categories"))}: ${categoryCountList(sharedCategories.map((category) => [category, categorySets.length]))}</p>`
    : `<p class="compare-muted">${compareEscape(ui("No shared award categories."))}</p>`;
  return comparePanel(
    "Award footprint",
    compareTable(
      [
        ui("Target"),
        ui("Wins"),
        ui("Nominations"),
        ui("Score"),
        ui("Categories"),
      ].map(compareEscape),
      rows,
    ),
    { introHtml: sharedHtml },
  );
};

window.compareRenderFacetOverlapPanel = function (targets) {
  let configs = [
    ["countries", "Countries"],
    ["years", "Years"],
    ["tags", "Tags"],
    ["franchises", "Franchises"],
    ["people", "People"],
    ["media", "Media"],
    ["screenplays", "Screenplays"],
  ];
  let targetFacetList = targets.map(window.compareTargetFacets);
  let rows = configs
    .map(([key, label]) => {
      let shared = window.compareSharedFacetEntries(targetFacetList, key);
      let targetCells = targetFacetList
        .map((facets) => `<td>${facetEntryList(facets[key] || [])}</td>`)
        .join("");
      return `<tr><th>${compareEscape(ui(label))}</th><td>${facetEntryList(shared)}</td>${targetCells}</tr>`;
    })
    .join("");
  let headers = [
    compareEscape(ui("Facet")),
    compareEscape(ui("Shared")),
    ...targets.map((target) => compareEscape(target.displayName)),
  ];
  return comparePanel("Metadata overlap", compareTable(headers, rows));
};

function targetProjectAction(target) {
  if (!["person", "franchise", "tag"].includes(target.type))
    return `<span class="compare-muted">—</span>`;
  return (
    window.renderSourceProjectAction?.(target.type, target.id, {
      escape: compareEscape,
    }) || `<span class="compare-muted">—</span>`
  );
}

function targetSourceLinks(target) {
  let links = [
    `<a class="button-link" href="${compareEscape(target.url)}">${compareEscape(ui("Open page"))}</a>`,
  ];
  if (target.type === "project") {
    let sourceHref = window.projectSourceHref?.(target.record);
    if (sourceHref)
      links.push(
        `<a class="button-link" href="${compareEscape(sourceHref)}">${compareEscape(ui("Source"))}</a>`,
      );
  }
  return links.join("");
}

window.compareRenderActionPanel = function (targets) {
  let rows = targets
    .map(
      (target) => `<tr>
    ${targetHeaderCell(target)}
    <td><div class="compare-action-list">${targetSourceLinks(target)}</div></td>
    <td>${targetProjectAction(target)}</td>
  </tr>`,
    )
    .join("");
  let introHtml = `<p class="compare-muted">${compareEscape(ui("Open source pages, share this comparison, or continue collection-like targets as projects."))}</p>
    <div class="compare-action-list"><a class="button-link" href="${compareEscape(window.currentCompareUrl(targets))}">${compareEscape(ui("Share URL"))}</a></div>`;
  return comparePanel(
    "Actions",
    compareTable(
      [ui("Target"), ui("Links"), ui("Project")].map(compareEscape),
      rows,
    ),
    { introHtml },
  );
};

// --- Mixed-target relationship panel --------------------------------------

function targetPairLabel(left, right) {
  return `<a href="${compareEscape(left.url)}">${compareEscape(left.displayName)}</a><span class="leaderboard-meta">${compareEscape(targetTypeLabel(left))}</span> × <a href="${compareEscape(right.url)}">${compareEscape(right.displayName)}</a><span class="leaderboard-meta">${compareEscape(targetTypeLabel(right))}</span>`;
}

function overlapFilms(ids) {
  return ids.map((id) => window.compareFilmById(id)).filter(Boolean);
}

function overlapWatchlistItems(ids) {
  let wanted = new Set(ids);
  return window
    .compareSourceWatchlist()
    .filter((item) => wanted.has(item.id || window.watchlistItemId?.(item)));
}

function relationshipItemCell(filmIds, watchlistIds) {
  let films = overlapFilms(filmIds);
  let items = overlapWatchlistItems(watchlistIds);
  let total = films.length + items.length;
  if (!total)
    return `<td><span class="compare-muted">${compareEscape(ui("None"))}</span></td>`;
  let details = [
    films.length ? filmLinkList(films.slice(0, 4)) : "",
    items.length ? watchlistItemLinkList(items.slice(0, 4)) : "",
  ]
    .filter(Boolean)
    .join(" · ");
  return `<td><b>${compareEscape(total)}</b>${details ? ` · ${details}` : ""}</td>`;
}

function filmPersonRoles(filmTarget, personTarget) {
  let film = filmTarget.record;
  let roles = [];
  let directorIds = normalizeList(
    film.directors?.length ? film.directors : film.director,
  ).map(
    (name) => window.normalizePersonName?.(name) || window.normalizeTitle(name),
  );
  if (directorIds.includes(personTarget.id)) roles.push(ui("Director"));
  Object.entries(film.peopleByProfession || {}).forEach(
    ([profession, people]) => {
      let credit = people.find((person) => person.id === personTarget.id);
      if (!credit) return;
      let details = (credit.details || []).join(", ");
      roles.push(`${ui(profession)}${details ? ` (${details})` : ""}`);
    },
  );
  return [...new Set(roles)];
}

function filmPeriodContext(filmTarget, periodTarget) {
  let entry = (periodTarget.record?.films || []).find(
    (candidate) => (candidate.id || candidate.filmId) === filmTarget.record.id,
  );
  if (!entry) return ui("Not represented in this period");
  let awards = window
    .comparePeriodAwardEntries(periodTarget)
    .filter(({ film }) => film.id === filmTarget.record.id);
  let parts = [ui("Represented in this period")];
  if (Number(entry.rank) > 0) parts.push(`${ui("Rank")} #${entry.rank}`);
  parts.push(`${awards.length} ${ui("period nominations")}`);
  return parts.join(" · ");
}

function sharedPeriodAwards(periodTarget, sharedFilmIds) {
  let ids = new Set(sharedFilmIds);
  return window
    .comparePeriodAwardEntries(periodTarget)
    .filter(({ film }) => ids.has(film.id)).length;
}

function relationshipContext(left, right, overlap) {
  let filmTarget =
    left.type === "film" ? left : right.type === "film" ? right : null;
  let personTarget =
    left.type === "person" ? left : right.type === "person" ? right : null;
  let periodTarget =
    left.type === "period" ? left : right.type === "period" ? right : null;
  if (filmTarget && personTarget) {
    let roles = filmPersonRoles(filmTarget, personTarget);
    return roles.length
      ? roles.join(", ")
      : ui("No credited role in this film");
  }
  if (filmTarget && periodTarget)
    return filmPeriodContext(filmTarget, periodTarget);
  if (periodTarget) {
    return `${overlap.sharedFilmIds.length} ${ui("shared films")} · ${sharedPeriodAwards(periodTarget, overlap.sharedFilmIds)} ${ui("period nominations")}`;
  }
  if (filmTarget) {
    return overlap.sharedFilmIds.length
      ? ui("Film is represented by this target")
      : ui("Film is not represented by this target");
  }
  if (isCollectionTarget(left) && isCollectionTarget(right)) {
    return `${overlap.sharedFilmIds.length} ${ui("shared films")} · ${overlap.leftOnlyFilmIds.length} ${ui("unique to first")} · ${overlap.rightOnlyFilmIds.length} ${ui("unique to second")}`;
  }
  return `${overlap.sharedFilmIds.length} ${ui("shared films")} · ${overlap.sharedWatchlistIds.length} ${ui("shared watchlist")}`;
}

window.compareRenderRelationshipPanel = function (targets) {
  let mixedTypes = new Set(targets.map((target) => target.type)).size > 1;
  if (!mixedTypes && !targets.every(isCollectionTarget)) return "";
  let rows = [];
  targets.forEach((left, leftIndex) => {
    targets.slice(leftIndex + 1).forEach((right) => {
      let overlap = window.compareTargetOverlap(left, right);
      rows.push(`<tr>
      <th>${targetPairLabel(left, right)}</th>
      <td>${compareEscape(relationshipContext(left, right, overlap))}</td>
      ${relationshipItemCell(overlap.sharedFilmIds, overlap.sharedWatchlistIds)}
      ${relationshipItemCell(overlap.leftOnlyFilmIds, overlap.leftOnlyWatchlistIds)}
      ${relationshipItemCell(overlap.rightOnlyFilmIds, overlap.rightOnlyWatchlistIds)}
    </tr>`);
    });
  });
  return comparePanel(
    "Relationships",
    compareTable(
      [
        ui("Pair"),
        ui("Relationship"),
        ui("Shared"),
        ui("Only first"),
        ui("Only second"),
      ].map(compareEscape),
      rows.join(""),
    ),
    {
      introHtml: `<p class="compare-muted">${compareEscape(ui("Each selected pair appears once; counts include watched films and watchlist items."))}</p>`,
    },
  );
};

// --- Specialized panels (render only for a uniform target kind) --------------

function isCollectionTarget(target) {
  return ["franchise", "tag", "project"].includes(target.type);
}

function collectionCompletion(target) {
  let watched = target.filmIds.length;
  let total = watched + target.watchlistIds.length;
  return total ? `${Math.round((watched / total) * 100)}%` : "—";
}

window.compareRenderCollectionProfilePanel = function (targets) {
  if (!targets.length || !targets.every(isCollectionTarget)) return "";
  let rows = targets
    .map(
      (target) => `<tr>
      ${targetHeaderCell(target)}
      <td class="compare-number-cell">${compareEscape(target.filmIds.length)}</td>
      <td class="compare-number-cell">${compareEscape(target.watchlistIds.length)}</td>
      <td class="compare-number-cell">${compareEscape(collectionCompletion(target))}</td>
      <td>${filmLinkList(topRepresentedFilms(target.filmIds, 3))}</td>
      <td>${watchlistItemLinkList(topWatchlistItems(target))}</td>
    </tr>`,
    )
    .join("");
  return comparePanel(
    "Collection profile",
    compareTable(
      [
        ui("Target"),
        ui("Watched"),
        ui("Watchlist"),
        ui("Completion"),
        ui("Top films"),
        ui("Next unwatched"),
      ].map(compareEscape),
      rows,
    ),
  );
};

window.compareRenderCollectionDistributionPanel = function (targets) {
  if (!targets.length || !targets.every(isCollectionTarget)) return "";
  let rows = targets
    .map((target) => {
      let films = window.compareTargetFilms(target);
      let watchlistItems = window.compareTargetWatchlistItems(target);
      let ranked = films.filter((film) => Number(film.allTimeRank) > 0);
      let top250 = ranked.filter((film) => Number(film.allTimeRank) <= 250);
      return `<tr>
      ${targetHeaderCell(target)}
      <td class="compare-number-cell">${compareEscape(ranked.length)}</td>
      <td class="compare-number-cell">${compareEscape(top250.length)}</td>
      <td>${countSummary(films.map((film) => film.rating))}</td>
      <td>${countSummary(watchlistItems.map((item) => window.watchlistTierKey(item.tier, item.tier_modifier || item.tierModifier)))}</td>
    </tr>`;
    })
    .join("");
  return comparePanel(
    "Collection distribution",
    compareTable(
      [ui("Target"), ui("Ranked"), ui("Top 250"), ui("Rating"), ui("Tier")].map(
        compareEscape,
      ),
      rows,
    ),
  );
};

function isPersonTarget(target) {
  return target.type === "person";
}

window.compareRenderPeopleProfilePanel = function (targets) {
  if (!targets.length || !targets.every(isPersonTarget)) return "";
  let filmSets = targets.map((target) => new Set(target.filmIds));
  let sharedFilms = filmSets.length
    ? topRepresentedFilms(
        [...filmSets[0]].filter((id) => filmSets.every((set) => set.has(id))),
        6,
      )
    : [];
  let sharedCollaborators = window.compareSharedCollaborators(targets);
  let rows = targets
    .map((target) => {
      let collaborators = window.comparePersonCollaborators(target);
      let professions = (target.record.professions || [])
        .map((profession) => ui(profession))
        .join(", ");
      return `<tr>
      ${targetHeaderCell(target)}
      <td>${compareEscape(professions || "—")}</td>
      <td class="compare-number-cell">${compareEscape(target.filmIds.length)}</td>
      <td class="compare-number-cell">${compareEscape(target.metrics?.wins || 0)}</td>
      <td class="compare-number-cell">${compareEscape(target.metrics?.nominations || 0)}</td>
      <td>${linkedPersonList(collaborators)}</td>
    </tr>`;
    })
    .join("");
  let introHtml = `<p class="compare-muted">${compareEscape(ui("Shared films"))}: ${filmLinkList(sharedFilms)} · ${compareEscape(ui("Shared collaborators"))}: ${linkedPersonList(sharedCollaborators)}</p>`;
  return comparePanel(
    "People profile",
    compareTable(
      [
        ui("Person"),
        ui("Professions"),
        ui("Films"),
        ui("Wins"),
        ui("Nominations"),
        ui("Collaborators"),
      ].map(compareEscape),
      rows,
    ),
    { introHtml },
  );
};

function isPeriodTarget(target) {
  return target.type === "period";
}

function periodTopFilms(target, limit = 3) {
  let awardsByFilm = new Map();
  window.comparePeriodAwardEntries(target).forEach(({ film, award }) => {
    let list = awardsByFilm.get(film.id) || [];
    list.push(award);
    awardsByFilm.set(film.id, list);
  });
  return window
    .compareTargetFilms(target)
    .map((film) => ({
      film,
      stats: calculateAwardStats(awardsByFilm.get(film.id) || []),
    }))
    .sort(
      (left, right) =>
        right.stats.awardScore - left.stats.awardScore ||
        right.stats.wins - left.stats.wins ||
        right.stats.nominations - left.stats.nominations ||
        Number(left.film.allTimeRank || 999999) -
          Number(right.film.allTimeRank || 999999) ||
        window.compareEnglishTitles(left.film.title, right.film.title),
    )
    .slice(0, limit)
    .map((entry) => entry.film);
}

window.compareRenderPeriodProfilePanel = function (targets) {
  if (
    !targets.length ||
    !targets.every(isPeriodTarget) ||
    !window.compareSamePeriodType(targets)
  )
    return "";
  let targetEntries = targets.map((target) => ({
    target,
    entries: window.comparePeriodAwardEntries(target),
  }));
  let categorySets = targetEntries.map(
    ({ entries }) =>
      new Set(entries.map(({ award }) => award.category).filter(Boolean)),
  );
  let sharedCategories = categorySets.length
    ? [...categorySets[0]]
        .filter((category) => categorySets.every((set) => set.has(category)))
        .sort(
          (left, right) =>
            categorySortIndex(left) - categorySortIndex(right) ||
            window.compareEnglishTitles(left, right),
        )
    : [];
  let rows = targetEntries
    .map(({ target, entries }) => {
      let stats = calculateAwardStats(entries.map(({ award }) => award));
      let filmCount = target.filmIds.length;
      let density = filmCount ? (stats.awardScore / filmCount).toFixed(1) : "—";
      return `<tr>
      ${targetHeaderCell(target)}
      <td class="compare-number-cell">${compareEscape(filmCount)}</td>
      <td class="compare-number-cell">${compareEscape(stats.wins)}</td>
      <td class="compare-number-cell">${compareEscape(stats.nominations)}</td>
      <td class="compare-number-cell">${compareEscape(scoreText(stats))}</td>
      <td class="compare-number-cell">${compareEscape(density)}</td>
      <td>${filmLinkList(periodTopFilms(target))}</td>
      <td>${categoryCountList(targetAwardCategoryCounts(entries))}</td>
    </tr>`;
    })
    .join("");
  let sharedHtml = sharedCategories.length
    ? `<p class="compare-muted">${compareEscape(ui("Shared categories"))}: ${categoryCountList(sharedCategories.map((category) => [category, categorySets.length]))}</p>`
    : `<p class="compare-muted">${compareEscape(ui("No shared award categories."))}</p>`;
  return comparePanel(
    "Period profile",
    compareTable(
      [
        ui("Period"),
        ui("Films"),
        ui("Wins"),
        ui("Nominations"),
        ui("Score"),
        ui("Award density"),
        ui("Top films"),
        ui("Top categories"),
      ].map(compareEscape),
      rows,
    ),
    { introHtml: sharedHtml },
  );
};
