/** @file Renders the period index as an all-time, century, and decade poster-card gallery directly from scoped Supabase reads, with the owner's award-bracket merge check below it. */

(function () {
  let escape = window.pageEscape;
  let ui = window.uiText || ((text) => text);
  let container = document.getElementById("periodsPage");
  let indexFilms = [];

  function archiveFilms() {
    return indexFilms.filter((film) => {
      let year = Number(film.year);
      return Number.isInteger(year) && year >= 1000 && year <= 9999;
    });
  }

  function periodKeyForYear(year, type) {
    let value = Number(year);
    if (type === "century") return `${Math.floor(value / 100) * 100}s`;
    if (type === "decade") return `${Math.floor(value / 10) * 10}s`;
    return "alltime";
  }

  function periodRecords(type) {
    let records = new Map();
    let expectedPeriodType = {
      alltime: "allTime",
      century: "centuries",
      decade: "decades",
    }[type];
    archiveFilms().forEach((film) => {
      let key = periodKeyForYear(film.year, type);
      let record = records.get(key) || {
        key,
        type,
        films: [],
        nominations: 0,
        winners: 0,
      };
      record.films.push(film);
      (film.awards || []).forEach((award) => {
        let awardKey = String(award.year || "").toLowerCase();
        let matches =
          type === "alltime"
            ? (awardKey === "alltime" || awardKey === "all-time") &&
              window.getAwardPeriodType?.(award) === expectedPeriodType
            : awardKey === key.toLowerCase() &&
              window.getAwardPeriodType?.(award) === expectedPeriodType;
        if (!matches) return;
        record.nominations += 1;
        if (Number(award.placement) === 1) record.winners += 1;
      });
      records.set(key, record);
    });
    return [...records.values()].sort(
      (left, right) =>
        Number(right.key.replace(/\D/g, "")) -
        Number(left.key.replace(/\D/g, "")),
    );
  }

  function representativeFilms(record) {
    let rankField =
      record.type === "century"
        ? "centuryRank"
        : record.type === "decade"
          ? "decadeRank"
          : "allTimeRank";
    return [...record.films]
      .sort(
        (left, right) =>
          Number(Boolean(window.normalizePosterRecord?.(right.poster))) -
            Number(Boolean(window.normalizePosterRecord?.(left.poster))) ||
          Number(
            left[rankField] || left.allTimeRank || Number.MAX_SAFE_INTEGER,
          ) -
            Number(
              right[rankField] || right.allTimeRank || Number.MAX_SAFE_INTEGER,
            ) ||
          Number(right.ratingValue || 0) - Number(left.ratingValue || 0) ||
          String(left.title || "").localeCompare(String(right.title || "")),
      )
      .slice(0, 5);
  }

  function periodStats(record) {
    let awards = record.nominations
      ? `<span><b>${record.nominations}</b> ${escape(ui("nominations"))}</span><span><b>${record.winners}</b> ${escape(ui("winners"))}</span>`
      : "";
    let thresholdBadges = window.renderPeriodThresholdBadges
      ? window.renderPeriodThresholdBadges(record.films, {
          escape,
          ui,
          periodType: record.type,
        })
      : "";
    return `<div class="period-gallery-card-stats"><span><b>${record.films.length}</b> ${escape(ui("films"))}</span>${awards}</div>${thresholdBadges}`;
  }

  function periodCard(record, options = {}) {
    let label =
      record.type === "alltime"
        ? ui("The whole archive")
        : record.type === "century"
          ? ui("Century")
          : ui("Decade");
    let href = window.periodPageUrl(record.type, record.key);
    let deck = window.renderPosterDeck?.(representativeFilms(record), {
      classes: options.featured
        ? "period-gallery-poster-deck poster-deck--featured"
        : "period-gallery-poster-deck",
      priority: options.priority || (options.featured ? "high" : undefined),
    });
    return `<article class="period-gallery-card${options.featured ? " period-gallery-card--featured" : ""}"><a class="period-gallery-card-link" href="${escape(href)}">${deck || ""}<div class="period-gallery-card-body"><span class="eyebrow">${escape(label)}</span><h2>${escape(record.type === "alltime" ? ui("All-time") : record.key)}</h2>${periodStats(record)}<span class="period-gallery-card-action">${escape(ui("Open period"))} →</span></div></a></article>`;
  }

  function gallerySection(
    id,
    eyebrow,
    title,
    text,
    records,
    classes = "",
    priorityCount = 0,
  ) {
    if (!records.length) return "";
    return `<section class="period-gallery-section" aria-labelledby="${escape(id)}"><div class="section-heading"><div><span class="eyebrow">${escape(ui(eyebrow))}</span><h2 id="${escape(id)}">${escape(ui(title))}</h2></div><p>${escape(ui(text))}</p></div><div class="period-gallery-grid ${escape(classes)}">${records.map((record, index) => periodCard(record, { priority: index < priorityCount ? "high" : undefined })).join("")}</div></section>`;
  }

  // The award-bracket merge check (src/domain/merge-check.js), for the owner of
  // the archive. It needs every film's directors and franchises, which this
  // page does not load at start, so a run first loads the complete archive.
  let canEdit = window.oskarsCapabilities?.().canEdit ?? true;
  let mergeCheck = { running: false, result: null, error: "" };

  function mergeCheckTypeLabel(type) {
    return (
      {
        BROKEN_ORDER: ui("Ordering conflict"),
        REORDERED: ui("Changed order"),
        DUPLICATE_VIOLATION: ui("Duplicate placement"),
        RANKING_ORDER: ui("Ranking order"),
        RANKING_LEFT_OUT: ui("Ranked ahead"),
        RANKING_UNRANKED: ui("Unranked nominee"),
        AUTEUR_INFO: ui("Auteur exception"),
        FRANCHISE_INFO: ui("Franchise exception"),
        INFO_LIMITED_POOL: ui("Limited pool"),
      }[type] || type
    );
  }

  function mergeCheckLevelLabel(level) {
    return (
      {
        "Year → Decade": ui("Year → Decade"),
        "Decade → Century": ui("Decade → Century"),
        "Century → All-time": ui("Century → All-time"),
        "Ranking guide": ui("Ranking guide"),
        "decades bracket": ui("Decade"),
        "centuries bracket": ui("Century"),
        "allTime bracket": ui("All-time"),
      }[level] ||
      level ||
      ""
    );
  }

  function mergeCheckPeriodLabel(key) {
    if (!key) return "";
    return key === "alltime" ? ui("All-time") : String(key);
  }

  function inferPeriodType(key, fallback, level, side) {
    if (fallback) return fallback;
    if (level) {
      let fromLevel = {
        "Year → Decade": { child: "years", parent: "decades" },
        "Decade → Century": { child: "decades", parent: "centuries" },
        "Century → All-time": { child: "centuries", parent: "allTime" },
        "decades bracket": { parent: "decades" },
        "centuries bracket": { parent: "centuries" },
        "allTime bracket": { parent: "allTime" },
      }[level]?.[side];
      if (fromLevel) return fromLevel;
    }
    if (!key) return "";
    if (key === "alltime") return "allTime";
    if (/^\d{4}$/.test(key)) return "years";
    if (/^\d{2}00s$/.test(key)) return "centuries";
    if (/^\d{3}0s$/.test(key)) return "decades";
    return "";
  }

  function mergeCheckBracketLinkHtml(type, key, level, side) {
    if (!key) return "";
    let periodType = inferPeriodType(key, type, level, side);
    let url = window.awardsPageUrl
      ? window.awardsPageUrl(periodType, key)
      : periodType === "years"
        ? `awards-year.html?year=${encodeURIComponent(key)}`
        : `awards-year.html?type=${encodeURIComponent({ decades: "decade", centuries: "century", allTime: "alltime" }[periodType] || periodType)}&key=${encodeURIComponent(key)}`;
    return `<a href="${escape(url)}">${escape(mergeCheckPeriodLabel(key))}</a>`;
  }

  function mergeCheckCreditedTitle(item) {
    return item?.credit ? `${item.title} · ${item.credit}` : item?.title || "";
  }

  function mergeCheckNomineeList(items) {
    return (items || [])
      .map((item) => `#${item.placement} ${mergeCheckCreditedTitle(item)}`)
      .join(", ");
  }

  function mergeCheckDetailText(problem) {
    let scope = mergeCheckPeriodLabel(problem.childKey);
    let period = mergeCheckPeriodLabel(problem.parentKey);
    if (
      (problem.type === "BROKEN_ORDER" ||
        problem.type === "AUTEUR_INFO" ||
        problem.type === "FRANCHISE_INFO") &&
      problem.missing &&
      problem.included
    ) {
      let includedList = Array.isArray(problem.included)
        ? problem.included
        : [problem.included];
      let values = {
        title: mergeCheckCreditedTitle(problem.missing),
        placement: problem.missing.placement,
        scope,
        included: mergeCheckNomineeList(includedList),
      };
      if (problem.type === "AUTEUR_INFO")
        return ui(
          "{title} (#{placement} in {scope}) isn't nominated (director already represented), while lower-placed {included} made it.",
          values,
        );
      if (problem.type === "FRANCHISE_INFO")
        return ui(
          "{title} (#{placement} in {scope}) isn't nominated (franchise already represented), while lower-placed {included} made it.",
          values,
        );
      return ui(
        "{title} (#{placement} in {scope}) isn't nominated, while lower-placed {included} made it.",
        values,
      );
    }
    if (problem.type === "REORDERED" && problem.moved) {
      let above = problem.above || [];
      let below = problem.below || [];
      let values = {
        title: mergeCheckCreditedTitle(problem.moved),
        placement: problem.moved.placement,
        scope,
        above: mergeCheckNomineeList(above),
        below: mergeCheckNomineeList(below),
      };
      if (above.length && below.length)
        return ui(
          "{title} (#{placement} in {scope}) is placed above {above} and below {below}, unlike in {scope}.",
          values,
        );
      if (above.length)
        return ui(
          "{title} (#{placement} in {scope}) is placed above {above}, unlike in {scope}.",
          values,
        );
      if (below.length)
        return ui(
          "{title} (#{placement} in {scope}) is placed below {below}, unlike in {scope}.",
          values,
        );
    }
    if (
      problem.type === "DUPLICATE_VIOLATION" &&
      problem.first &&
      problem.second
    ) {
      return ui(
        "{person} is nominated twice: #{first} {firstTitle} and #{second} {secondTitle}.",
        {
          person: problem.person || "",
          first: problem.first.placement,
          firstTitle: problem.first.title,
          second: problem.second.placement,
          secondTitle: problem.second.title,
        },
      );
    }
    if (
      problem.type === "INFO_LIMITED_POOL" &&
      problem.first &&
      problem.second
    ) {
      return ui(
        "{person} is nominated twice (#{first} {firstTitle} and #{second} {secondTitle}), with only {poolSize} eligible candidate(s) across source periods.",
        {
          person: problem.person || "",
          first: problem.first.placement,
          firstTitle: problem.first.title,
          second: problem.second.placement,
          secondTitle: problem.second.title,
          poolSize: problem.poolSize ?? "",
        },
      );
    }
    if (problem.type === "RANKING_ORDER" && problem.nominee) {
      return ui(
        "{title} is placed #{placement}, but your ranking would put it #{expected} (ranked #{rank} in {period}).",
        { ...problem.nominee, period },
      );
    }
    if (problem.type === "RANKING_LEFT_OUT" && problem.film && problem.lowest) {
      return ui(
        "{title} isn't nominated but is ranked #{rank} in {period}, ahead of nominee {lowest} (ranked #{lowestRank}).",
        {
          ...problem.film,
          period,
          lowest: problem.lowest.title,
          lowestRank: problem.lowest.rank,
        },
      );
    }
    if (problem.type === "RANKING_UNRANKED" && problem.unranked?.length) {
      return ui(
        "Not ranked in {period}, so not compared with the ranking: {titles}.",
        {
          period,
          titles: problem.unranked.map((film) => film.title).join(", "),
        },
      );
    }
    return problem.message || "";
  }

  function mergeCheckRowHtml(problem) {
    let fromHtml = mergeCheckBracketLinkHtml(
      problem.childType,
      problem.childKey,
      problem.level,
      "child",
    );
    let intoHtml = mergeCheckBracketLinkHtml(
      problem.parentType,
      problem.parentKey,
      problem.level,
      "parent",
    );
    return `<tr><td>${escape(mergeCheckTypeLabel(problem.type))}</td><td>${escape(mergeCheckLevelLabel(problem.level))}</td><td>${escape(window.localizedCategoryName?.(problem.category) || problem.category)}</td><td>${fromHtml}</td><td>${intoHtml}</td><td>${escape(mergeCheckDetailText(problem))}</td></tr>`;
  }

  function mergeCheckSectionHtml() {
    if (!canEdit) return "";
    let { running, result, error } = mergeCheck;
    let report = "";
    if (result) {
      let summary = result.summary;
      report = `<p role="status">${escape(
        ui(
          "Ordering conflicts: {conflicts} · ranking notes: {ranking} · auteur exceptions: {auteur} · franchise exceptions: {franchise} · limited-pool notes: {pool}",
          {
            conflicts:
              summary.brokenOrder +
              summary.reordered +
              summary.duplicateViolations,
            ranking: summary.rankingNotes || 0,
            auteur: summary.auteurInfo,
            franchise: summary.franchiseInfo,
            pool: summary.limitedPoolInfo,
          },
        ),
      )}</p>${
        result.problems.length
          ? `<div class="leaderboard-wrap"><table class="leaderboard merge-check-table"><thead><tr><th>${escape(ui("Type"))}</th><th>${escape(ui("Merge"))}</th><th>${escape(ui("Category"))}</th><th>${escape(ui("From"))}</th><th>${escape(ui("Into"))}</th><th>${escape(ui("Detail"))}</th></tr></thead><tbody>${result.problems.map(mergeCheckRowHtml).join("")}</tbody></table></div>`
          : `<p>${escape(ui("No conflicts or exceptions found."))}</p>`
      }`;
    }
    return `<section class="period-gallery-section period-merge-check" id="mergeCheck" aria-labelledby="periodMergeCheckHeading"><div class="section-heading"><div><span class="eyebrow">${escape(ui("Owner check"))}</span><h2 id="periodMergeCheckHeading">${escape(ui("Award merges"))}</h2></div><p>${escape(ui("Checks that no lower-ranked nominee from a year, decade or century reached the wider bracket ahead of a higher-ranked one, and notes auteur and franchise exceptions and duplicate placements forced by a small pool of candidates."))}</p></div><button type="button" data-run-merge-check${running ? " disabled" : ""}>${escape(running ? ui("Checking award merges…") : ui("Check award merges"))}</button>${error ? `<p role="alert">${escape(error)}</p>` : ""}${report}</section>`;
  }

  async function runMergeCheck() {
    if (mergeCheck.running) return;
    mergeCheck = { running: true, result: null, error: "" };
    render();
    try {
      await window.ensureFocusedShellData();
      mergeCheck.result = window.runMergeConsistencyCheck();
    } catch (error) {
      mergeCheck.error = error.message || String(error);
    } finally {
      mergeCheck.running = false;
      render();
    }
  }

  function render() {
    let doneRender = window.startOskarsPerformance?.("periods:render");
    let allTime = periodRecords("alltime")[0];
    let centuries = periodRecords("century");
    let decades = periodRecords("decade");
    document.title = `${ui("Periods")} · The Oskars`;
    container.innerHTML = `${window.renderDetailHeader({ classes: "periods-header", mainHtml: `<h1>${escape(ui("Periods"))}</h1><p>${escape(ui("Move through the archive one cinematic era at a time."))}</p>` })}
    ${allTime ? `<section class="period-gallery-feature" aria-label="${escape(ui("All-time"))}">${periodCard(allTime, { featured: true, priority: "high" })}</section>` : ""}
    ${gallerySection("periodCenturyHeading", "Big picture", "Centuries", "Open a century to see its films, brackets, and watchlist together.", centuries, "period-gallery-grid--centuries", 2)}
    ${gallerySection("periodDecadeHeading", "Era by era", "Decades", "Each deck is drawn from the strongest ranked films in that decade.", decades, "period-gallery-grid--decades", 0)}
    ${mergeCheckSectionHtml()}`;
    window.enhanceHorizontalScroll?.(container);
    doneRender?.();
  }

  async function boot() {
    if (!container) return;
    let source = await window.loadSupabaseHydrationDomains([
      "watched",
      "rankings",
      "personalAwards",
    ]);
    indexFilms = window.buildSupabaseArchiveIndexFilms(source);
    render();
  }

  container?.addEventListener?.("click", (event) => {
    if (event.target.closest?.("[data-run-merge-check]")) runMergeCheck();
  });
  boot();
  window.addEventListener?.("oskars:localechange", render);
})();
