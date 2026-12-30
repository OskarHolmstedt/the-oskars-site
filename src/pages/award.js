/** @file Renders the owner-only Award ceremony hub from per-ceremony progress: a period status matrix plus links to annual, broader-period, and collection editors. */

(function () {
  let container = document.getElementById("awardPage");
  let escape = window.pageEscape;
  let ui = window.uiText || ((text) => text);
  let model;
  let collections;
  let collectionError = false;

  function typeLabel(type) {
    return {
      year: ui("Year"),
      decade: ui("Decade"),
      century: ui("Century"),
      alltime: ui("All time"),
      director: ui("Director"),
      franchise: ui("Franchise"),
    }[type];
  }

  function periodName(period) {
    if (period.type === "alltime") return ui("All time");
    if (period.type === "decade") return period.key;
    if (period.type === "century")
      return `${parseInt(period.key, 10)}–${parseInt(period.key, 10) + 99}`;
    return period.key;
  }

  function card(item, action) {
    let name = item.key ? periodName(item) : item.name;
    let progress =
      item.reviewed === undefined
        ? ui("{count} watched films", { count: item.filmCount })
        : ui("{reviewed}/{total} categories", {
            reviewed: item.reviewed,
            total: item.total,
          });
    return `<article class="build-collection-card"><a class="build-collection-card-visual" href="${escape(item.href)}" aria-label="${escape(`${action}: ${name}`)}">${window.renderPosterDeck(item.films.slice(0, 5))}</a><div class="build-collection-card-body"><span class="eyebrow">${escape(typeLabel(item.type))}</span><h3><a href="${escape(item.href)}">${escape(name)}</a></h3><p>${escape(progress)}</p><a class="button-link" href="${escape(item.href)}">${escape(action)} →</a></div></article>`;
  }

  function section(id, title, items, action) {
    if (!items.length) return "";
    return `<section class="build-collections" aria-labelledby="${id}"><div class="build-section-heading"><h2 id="${id}">${escape(title)}</h2></div><div class="build-collection-grid">${items.map((item) => card(item, action)).join("")}</div></section>`;
  }

  function periodStatus(period) {
    if (period?.complete) return "complete";
    if (period?.nominationCount > 0 || period?.reviewed > 0)
      return "in-progress";
    return period?.films.length ? "not-started" : "empty";
  }

  function periodTitle(label, period, status) {
    if (status === "empty") return `${label}: ${ui("No films")}`;
    if (status === "not-started") {
      let count = period.films.length;
      let films =
        count === 1
          ? ui("{count} watched film", { count })
          : ui("{count} watched films", { count });
      return `${label}: ${films} · ${ui("Not started")}`;
    }
    let categories = ui("{reviewed}/{total} categories", {
      reviewed: period.reviewed,
      total: period.total,
    });
    if (status === "complete") return `${label}: ${categories}`;
    let count = period.nominationCount;
    let nominations =
      count === 1
        ? ui("{count} nomination", { count })
        : ui("{count} nominations", { count });
    return `${label}: ${categories} · ${nominations}`;
  }

  function renderPeriodMatrix() {
    let periods = new Map(
      model.periods.map((period) => [`${period.type}:${period.key}`, period]),
    );
    let statusOf = (type, key) => periodStatus(periods.get(`${type}:${key}`));
    let cellClass = (type, key) => `is-${statusOf(type, key)}`;
    let cellAttrs = (type, key, label = key) => {
      let status = statusOf(type, key);
      return `title="${escape(periodTitle(label, periods.get(`${type}:${key}`), status))}" data-award-status="${status}"`;
    };
    let cellContent = (type, key, label = key) => {
      let period = periods.get(`${type}:${key}`);
      let status = statusOf(type, key);
      let indicator =
        status === "complete"
          ? "✓"
          : status === "in-progress"
            ? Math.max(0, period.total - period.reviewed)
            : "";
      return `${escape(label)}${indicator === "" ? "" : `<span class="rankings-cell-indicator" aria-hidden="true">${indicator}</span>`}`;
    };
    let allTimeLabel = ui("All-time");
    let matrix = window.renderPeriodIndexMatrix({
      years: model.periods
        .filter((period) => period.type === "year")
        .map((period) => period.key),
      allTimeUrl: window.awardsPageUrl("alltime", "alltime"),
      allTimeClass: () => cellClass("alltime", "alltime"),
      allTimeAttrs: () => cellAttrs("alltime", "alltime", allTimeLabel),
      allTimeContent: () => cellContent("alltime", "alltime", allTimeLabel),
      centuryUrl: (century) => window.awardsPageUrl("century", century),
      centuryClass: (century) => cellClass("century", century),
      centuryAttrs: (century) => cellAttrs("century", century),
      centuryContent: (century) => cellContent("century", century),
      decadeUrl: (decade) => window.awardsPageUrl("decade", decade),
      decadeClass: (decade) => cellClass("decade", decade),
      decadeAttrs: (decade) => cellAttrs("decade", decade),
      decadeContent: (decade) => cellContent("decade", decade),
      yearUrl: (year) => window.awardsPageUrl("year", year),
      yearClass: (year) => cellClass("year", year),
      yearAttrs: (year) => cellAttrs("year", year),
      yearContent: (year) => cellContent("year", year),
    });
    let legendItem = (status, label) =>
      `<span class="rankings-matrix-legend-item"><span class="rankings-legend-dot is-${status}"></span> ${escape(label)}</span>`;
    return `<section class="rankings-section rankings-matrix-section award-matrix-section" aria-labelledby="awardPeriodHeading"><div class="rankings-section-header"><h2 id="awardPeriodHeading">${escape(ui("Choose a period"))}</h2><div class="rankings-matrix-legend" aria-hidden="true">${legendItem("complete", ui("Complete"))}${legendItem("in-progress", ui("In progress"))}${legendItem("not-started", ui("Not started"))}${legendItem("empty", ui("No films"))}</div></div>${matrix}<p>${escape(ui("Decade, century, and all-time ceremonies build on nominees from their smaller periods."))}</p></section>`;
  }

  function render() {
    if (!model) return;
    let finish = window.startOskarsPerformance?.("award:render");
    let saved = collections?.saved || [];
    let continuing = [
      ...model.continuing,
      ...saved.filter((item) => !item.complete),
    ];
    let completed = [
      ...model.completed,
      ...saved.filter((item) => item.complete),
    ];
    let suggestions = model.periods
      .filter(
        (period) =>
          period.type === "year" &&
          !period.complete &&
          !period.reviewed &&
          !period.nominationCount,
      )
      .slice(0, 6);
    document.title = `${ui("Award")} · The Oskars`;
    container.innerHTML = `${window.renderDetailHeader({ classes: "build-hero", mainHtml: `<span class="eyebrow">${escape(ui("Build"))}</span><h1>${escape(ui("Award"))}</h1><p>${escape(ui("Nominate your favourites and choose the winners."))}</p>` })}
      ${renderPeriodMatrix()}
      ${section("awardContinue", ui("Continue ceremony"), continuing, ui("Continue ceremony"))}
      ${section("awardStart", ui("Start a ceremony"), suggestions, ui("Hold ceremony"))}
      ${section("awardCollections", ui("Choose a collection"), collections?.suggested || [], ui("Hold ceremony"))}
      <p><a href="directors.html">${escape(ui("Browse directors"))} →</a> · <a href="franchises.html">${escape(ui("Browse franchises"))} →</a></p>
      ${collectionError ? `<p role="alert">${escape(ui("Could not load collection ceremonies."))} <button type="button" class="link-button" data-award-retry>${escape(ui("Try again"))}</button></p>` : ""}
      ${completed.length ? `<details><summary>${escape(ui("Completed ceremonies"))} (${completed.length})</summary>${section("awardCompleted", ui("Completed ceremonies"), completed, ui("View ceremony"))}</details>` : ""}
      ${model.periods.length ? "" : `<p class="detail-empty">${escape(ui("Add watched films to start your first ceremony."))} <a href="build.html">${escape(ui("Build your Oskars"))} →</a></p>`}`;
    window.enhanceHorizontalScroll?.(container);
    finish?.(
      `${model.periods.length} periods, ${continuing.length} continuing`,
    );
  }

  container.addEventListener("click", (event) => {
    if (event.target.closest("[data-award-retry]")) boot();
  });
  window.addEventListener?.("oskars:localechange", render);

  async function boot() {
    let access = await window.resolveSupabaseAccountGate();
    if (!access.allowed) {
      window.renderSupabaseAccountGate(access, container);
      return;
    }
    container.innerHTML = `<p role="status">${escape(ui("Loading ceremonies…"))}</p>`;
    try {
      collectionError = false;
      let categories = window.getOrderedCategories?.() || [];
      let [workspace, progress, source] = await Promise.all([
        window.loadSupabaseWorkspace({ parts: ["watched"] }),
        window.loadSupabaseAwardProgress(categories),
        window.loadSupabaseCollectionCeremonySource().catch(() => {
          collectionError = true;
          return null;
        }),
      ]);
      model = window.buildAwardHub(workspace.watched, progress, categories);
      collections = source
        ? window.buildCollectionCeremonies(source, { categories })
        : null;
      render();
    } catch (error) {
      container.innerHTML = `<section class="detail-empty"><h2>${escape(ui("Could not load ceremonies."))}</h2><p>${escape(error.message || String(error))}</p><button type="button" data-award-retry>${escape(ui("Try again"))}</button></section>`;
    }
  }
  boot();
})();
