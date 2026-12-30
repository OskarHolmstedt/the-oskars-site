/** @file Builds the shared period matrix and category board used by archive indexes and primary-navigation previews. */

(function () {
  function escapeHtml(value) {
    let escape =
      window.escapeHtml || window.pageEscape || ((text) => String(text ?? ""));
    return escape(value);
  }

  function ui(text, values) {
    return (window.uiText || ((fallback) => fallback))(text, values);
  }

  function categorySummaries() {
    let summaries = new Map(
      (window.getOrderedCategories?.() || []).map((category) => [
        category,
        { nominations: 0, winners: 0, latestWinner: null, latestYear: 0 },
      ]),
    );
    Object.values(window.state?.filmsById || {}).forEach((film) => {
      (film.awards || []).forEach((award) => {
        let summary = summaries.get(award.category);
        if (!summary) return;
        summary.nominations += 1;
        if (Number(award.placement) !== 1) return;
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
      });
    });
    return summaries;
  }

  function categoryCard(category, summary, options) {
    if (!category)
      return '<div class="category-board-spacer" aria-hidden="true"></div>';
    let escape = escapeHtml;
    let name = window.localizedCategoryName?.(category) || category;
    let href = window.categoryPageUrl(category);
    let fullWidth = category === "Best Picture";
    if (options.compact) {
      return `<a class="category-preview-link${fullWidth ? " full-width" : ""}" href="${escape(href)}"><span>${escape(name)}</span></a>`;
    }
    let latest = summary.latestWinner;
    let latestHtml = latest
      ? `<p>${escape(ui("Latest winner"))}: <a href="${escape(window.filmPageUrl(latest.id))}">${escape(window.localizedFilmTitle?.(latest) || latest.title || "?")}</a> <span>(${escape(summary.latestYear)})</span></p>`
      : `<p>${escape(ui("No winner selected yet"))}</p>`;
    if (options.visual) {
      let films = options.posterFilmsForCategory?.(category) || [];
      let deck = window.renderPosterDeck?.(films, {
        classes: `category-gallery-poster-deck${fullWidth ? " poster-deck--featured" : ""}`,
      });
      let visualLatestHtml = latest
        ? `<p>${escape(ui("Latest winner"))}: <strong>${escape(window.localizedFilmTitle?.(latest) || latest.title || "?")}</strong> <span>(${escape(summary.latestYear)})</span></p>`
        : `<p>${escape(ui("No winner selected yet"))}</p>`;
      return `<article class="category-gallery-card${fullWidth ? " full-width" : ""}"><a class="category-gallery-card-link" href="${escape(href)}">${deck || ""}<div class="category-gallery-card-body"><span class="eyebrow">${escape(ui("Award category"))}</span><h2>${escape(name)}</h2><div class="category-index-totals"><span><b>${summary.nominations}</b> ${escape(ui("nominations"))}</span><span><b>${summary.winners}</b> ${escape(ui("winners"))}</span></div>${visualLatestHtml}<span class="category-gallery-card-action">${escape(ui("Open category"))} →</span></div></a></article>`;
    }
    return `<article class="browse-index-card category-index-card${fullWidth ? " full-width" : ""}"><h2><a href="${escape(href)}">${escape(name)}</a></h2><div class="category-index-totals"><span><b>${summary.nominations}</b> ${escape(ui("nominations"))}</span><span><b>${summary.winners}</b> ${escape(ui("winners"))}</span></div>${latestHtml}</article>`;
  }

  /** Returns populated annual period keys in chronological order. @returns {string[]} Year keys. */
  window.periodIndexYears = function () {
    let keys = new Set([
      ...Object.keys(window.state?.years || {}),
      ...Object.keys(window.state?.periods?.years || {}),
      ...(window.watchlistPeriodKeys?.("year") || []),
    ]);
    return [...keys]
      .filter((key) => /^\d{4}$/.test(key))
      .sort((left, right) => Number(left) - Number(right));
  };

  /** Returns the static decade range needed to contain the archive and current decade. @param {string[]} [years] Populated year keys. @returns {string[]} Decade keys. */
  window.periodIndexDecades = function (years = window.periodIndexYears()) {
    let currentYear = new Date().getFullYear();
    let currentDecade = Math.floor(currentYear / 10) * 10;
    let populatedDecades = years
      .map(Number)
      .filter((year) => Number.isFinite(year) && year > 0)
      .map((year) => Math.floor(year / 10) * 10);
    let firstDecade = Math.min(1900, ...populatedDecades);
    let finalDecade = Math.max(currentDecade, ...populatedDecades);
    let decades = [];
    for (let decade = firstDecade; decade <= finalDecade; decade += 10)
      decades.push(`${decade}s`);
    return decades;
  };

  /** Renders the exact year/decade/century navigation matrix. @param {{compact?: boolean, years?: string[], decades?: string[], allTimeUrl?: string, allTimeClass?: () => string, allTimeAttrs?: () => string, allTimeContent?: (label: string) => string, centuryUrl?: (century: string) => string, centuryClass?: (century: string) => string, centuryAttrs?: (century: string) => string, centuryContent?: (century: string) => string, decadeUrl?: (decade: string) => string, decadeClass?: (decade: string) => string, decadeAttrs?: (decade: string) => string, decadeContent?: (decade: string) => string, yearUrl?: (year: string) => string, yearClass?: (year: string) => string, yearAttrs?: (year: string) => string, yearContent?: (year: string) => string, classes?: string}} [options] Presentation options. @returns {string} Matrix HTML. */
  window.renderPeriodIndexMatrix = function (options = {}) {
    let escape = escapeHtml;
    let years = options.years || window.periodIndexYears();
    let decades = options.decades || window.periodIndexDecades(years);
    let digitHeaders = Array.from(
      { length: 10 },
      (_, digit) => `<th scope="col">${digit}</th>`,
    ).join("");
    let previousCentury = "";
    let rows = decades
      .map((decade) => {
        let start = Number(decade.replace(/\D/g, ""));
        let century = `${Math.floor(start / 100) * 100}s`;
        let allTimeUrl =
          options.allTimeUrl || window.periodPageUrl("alltime", "alltime");
        let allTimeCell =
          '<td class="period-alltime-gap" aria-hidden="true"></td>';
        if (previousCentury === "") {
          let allTimeLabel = ui("All-time");
          let allTimeClass = options.allTimeClass
            ? ` class="${escape(options.allTimeClass())}"`
            : "";
          let allTimeAttrs = options.allTimeAttrs
            ? ` ${options.allTimeAttrs()}`
            : "";
          let allTimeContent = options.allTimeContent
            ? options.allTimeContent(allTimeLabel)
            : escape(allTimeLabel);
          allTimeCell = `<th class="period-alltime-cell" scope="rowgroup"><a href="${escape(allTimeUrl)}"${allTimeClass}${allTimeAttrs}>${allTimeContent}</a></th>`;
        }
        let centuryUrl = options.centuryUrl
          ? options.centuryUrl(century)
          : window.periodPageUrl("century", century);
        let centuryCell =
          '<td class="period-century-gap" aria-hidden="true"></td>';
        if (century !== previousCentury) {
          let centuryClass = options.centuryClass
            ? ` class="${escape(options.centuryClass(century))}"`
            : "";
          let centuryAttrs = options.centuryAttrs
            ? ` ${options.centuryAttrs(century)}`
            : "";
          let centuryContent = options.centuryContent
            ? options.centuryContent(century)
            : escape(century);
          centuryCell = `<th class="period-century-cell" scope="rowgroup"><a href="${escape(centuryUrl)}"${centuryClass}${centuryAttrs}>${centuryContent}</a></th>`;
        }
        previousCentury = century;
        let decadeUrl = options.decadeUrl
          ? options.decadeUrl(decade)
          : window.periodPageUrl("decade", decade);
        let decadeClass = options.decadeClass
          ? ` class="${escape(options.decadeClass(decade))}"`
          : "";
        let decadeAttrs = options.decadeAttrs
          ? ` ${options.decadeAttrs(decade)}`
          : "";
        let decadeContent = options.decadeContent
          ? options.decadeContent(decade)
          : escape(decade);
        let yearCells = Array.from({ length: 10 }, (_, digit) => {
          let year = String(start + digit);
          let href = options.yearUrl
            ? options.yearUrl(year)
            : window.periodPageUrl("year", year);
          let cellClass = options.yearClass
            ? ` class="${escape(options.yearClass(year))}"`
            : "";
          let cellAttrs = options.yearAttrs
            ? ` ${options.yearAttrs(year)}`
            : "";
          let content = options.yearContent
            ? options.yearContent(year)
            : escape(year);
          return `<td><a href="${escape(href)}"${cellClass}${cellAttrs}>${content}</a></td>`;
        }).join("");
        return `<tr>${allTimeCell}${centuryCell}<th scope="row"><a href="${escape(decadeUrl)}"${decadeClass}${decadeAttrs}>${decadeContent}</a></th>${yearCells}</tr>`;
      })
      .join("");
    let classes = [
      "period-year-grid-wrap",
      options.compact ? "period-year-grid-wrap--compact" : "",
      options.classes || "",
    ]
      .filter(Boolean)
      .join(" ");
    return `<div class="${escape(classes)}"><table class="period-year-grid"><thead><tr><th scope="col">${escape(ui("All-time"))}</th><th scope="col">${escape(ui("Century"))}</th><th scope="col">${escape(ui("Decade"))}</th>${digitHeaders}</tr></thead><tbody>${rows}</tbody></table></div>`;
  };

  /** Renders the canonical category board with compact-preview or visual-card treatment. @param {{compact?: boolean, visual?: boolean, summaries?: Map<string, Object>, posterFilmsForCategory?: (category: string) => FilmRecord[]}} [options] Presentation options. @returns {string} Category board HTML. */
  window.renderCategoryIndexBoard = function (options = {}) {
    let summaries = options.compact
      ? null
      : options.summaries || categorySummaries();
    let empty = {
      nominations: 0,
      winners: 0,
      latestWinner: null,
      latestYear: 0,
    };
    let bestPicture = categoryCard(
      "Best Picture",
      summaries?.get("Best Picture") || empty,
      options,
    );
    let paired = (window.getCategoryPresentationSlots?.() || [])
      .map((category) =>
        categoryCard(category, summaries?.get(category) || empty, options),
      )
      .join("");
    return `<div class="category-index-grid${options.compact ? " category-index-grid--compact" : ""}${options.visual ? " category-index-grid--visual" : ""}">${bestPicture}${paired}</div>`;
  };
})();
