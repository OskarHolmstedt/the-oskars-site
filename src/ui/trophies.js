/**
 * @file Renders trophy medals, progress cards and entity banners, plus the
 * curated guide's tags and filters on person, franchise and collection pages.
 * Guide wording (Essentials, Feature canon, Notable works) describes films;
 * Essentialist, Completionist and Sycophant are titles earned for watching them.
 */

/** @type {{section: GuideSection, filter: string, tag: string, legacyTier: TrophyTierKey}[]} */
const guideSections = [
  {
    section: "essential",
    filter: "Essentials",
    tag: "Essential",
    legacyTier: "essentialist",
  },
  {
    section: "canon",
    filter: "Feature canon",
    tag: "Feature canon",
    legacyTier: "completionist",
  },
  {
    section: "notable",
    filter: "Notable works",
    tag: "Notable work",
    legacyTier: "sycophant",
  },
];

/**
 * Renders a film's guide tag, naming every section that lists it.
 * @param {CollectionTrophyProgress|null} trophy Curated collection trophy, or null for an uncurated page.
 * @param {string} filmId Canonical film UUID.
 * @returns {string} HTML tag, or an empty string for a work outside the guide.
 */
window.renderGuideTag = function (trophy, filmId) {
  const film = window.getCollectionGuideFilm(trophy, filmId);
  if (!film) return "";
  const ui = window.uiText || ((text) => text);
  const listed = guideSections.filter(({ section }) =>
    film.sections.includes(section),
  );
  return `<span class="guide-tag is-${listed[0].section}">${window.pageEscape(listed.map(({ tag }) => ui(tag)).join(" · "))}</span>`;
};

/**
 * Reads the active guide filter from the page URL. Links saved while the
 * filter used trophy tier names (`milestones=completionist`) keep working.
 * @returns {Set<string>} Selected guide sections; empty shows all works.
 */
window.guideFilterFromUrl = function () {
  const values = (name) =>
    String(window.pageQueryParam(name) || "")
      .toLowerCase()
      .split(",")
      .map((value) => value.trim());
  const requested = values("guide");
  const selected = guideSections.filter(({ section }) =>
    requested.includes(section),
  );
  if (selected.length) return new Set(selected.map(({ section }) => section));
  const legacy = [...values("milestones"), ...values("milestone")];
  const converted = guideSections.filter(({ legacyTier }) =>
    legacy.includes(legacyTier),
  );
  // Naming every tier was the old way to ask for all works.
  return new Set(
    converted.length < guideSections.length
      ? converted.map(({ section }) => section)
      : [],
  );
};

/**
 * Builds the URL query part for a guide filter.
 * @param {Set<string>} filter Selected guide sections.
 * @returns {string} Query part without a separator, or an empty string for all works.
 */
window.guideFilterQuery = function (filter) {
  return filter.size
    ? `guide=${encodeURIComponent([...filter].join(","))}`
    : "";
};

/**
 * Returns the guide filter after one of its pills is pressed.
 * @param {Set<string>} filter Selected guide sections.
 * @param {string} value Pressed section, or 'all'.
 * @returns {Set<string>} Next selection.
 */
window.toggleGuideFilter = function (filter, value) {
  const next = new Set(value === "all" ? [] : filter);
  if (value !== "all" && !next.delete(value)) next.add(value);
  return next;
};

/**
 * Reports whether a film passes the guide filter. Selected sections add up,
 * and a film in several sections passes through any of them.
 * @param {CollectionTrophyProgress|null} trophy Curated collection trophy, or null for an uncurated page.
 * @param {Set<string>} filter Selected guide sections.
 * @param {string} filmId Canonical film UUID.
 * @returns {boolean} True when the film should be listed.
 */
window.matchesGuideFilter = function (trophy, filter, filmId) {
  if (!trophy || !filter.size) return true;
  const film = window.getCollectionGuideFilm(trophy, filmId);
  return Boolean(
    film && [...filter].some((section) => film.sections.includes(section)),
  );
};

/**
 * Renders the guide filter pills for a curated entity page.
 * @param {CollectionTrophyProgress|null} trophy Curated collection trophy, or null for an uncurated page.
 * @param {Set<string>} filter Selected guide sections.
 * @param {string[]} filmIds Canonical UUIDs of every work the page can list.
 * @returns {string} Filter group markup, or an empty string for an uncurated page.
 */
window.renderGuideFilters = function (trophy, filter, filmIds) {
  if (!trophy?.guideFilms?.length) return "";
  const escape = window.pageEscape;
  const ui = window.uiText || ((text) => text);
  const works = [...new Set(filmIds)];
  const pill = (value, label, active, count) =>
    `<button type="button" class="guide-filter-pill${active ? " is-active" : ""}" data-guide-filter="${value}" aria-pressed="${active}">${escape(ui(label))} <span class="filter-count">(${count})</span></button>`;
  return `<div class="guide-filters" role="group" aria-label="${escape(ui("Guide filter"))}">${pill("all", "All works", !filter.size, works.length)}${guideSections
    .map(({ section, filter: label }) => {
      const count = works.filter((id) =>
        window.matchesGuideFilter(trophy, new Set([section]), id),
      ).length;
      const active = filter.has(section);
      return count || active ? pill(section, label, active, count) : "";
    })
    .join("")}</div>`;
};

/**
 * Renders a compact vertical trophy progress widget for the person detail header (right actions column).
 * @param {CollectionTrophyProgress} trophy Curated collection trophy progress.
 * @returns {string} HTML widget markup.
 */
window.renderPersonTrophyWidget = function (trophy) {
  if (!trophy?.tierList?.length) return "";
  const escape = window.pageEscape || ((s) => String(s ?? ""));
  const ui = window.uiText || ((text) => text);

  const active = trophy.activeTier;
  const next = trophy.nextTier;
  const statusText = active
    ? `${active.badge} ${active.personaTitle}`
    : ui("Trophy in progress");

  const captionText = active
    ? next
      ? ui("Next: {nextTier} ({watched}/{total})", {
          nextTier: next.badge,
          watched: next.watchedCount,
          total: next.total,
        })
      : ui("All collection trophies unlocked!")
    : next
      ? ui("Aiming for {targetTier} ({watched}/{total})", {
          targetTier: next.badge,
          watched: next.watchedCount,
          total: next.total,
        })
      : "";

  const isPerson = trophy.entityType === "person" || Boolean(trophy.entityId);
  const tierClass = active?.tier ? ` tier-${active.tier}` : "";
  const medalAttrs =
    isPerson && active
      ? ` data-trophy-medal-person="${escape(trophy.entityId)}" data-trophy-medal-tier="${escape(active.tier)}" data-trophy-medal-emblem="${escape(trophy.emblem)}"`
      : "";
  const emblemClass = `person-trophy-widget-emblem${tierClass}${isPerson && active ? " is-person-medal" : ""}`;

  return `<div class="person-trophy-widget" aria-label="${escape(ui("Collection trophy progress"))}">
    <div class="person-trophy-widget-header">
      <div class="${emblemClass}" aria-hidden="true"${medalAttrs}><span>${escape(trophy.emblem)}</span></div>
      <div class="person-trophy-widget-titles">
        <span class="person-trophy-widget-eyebrow">${escape(ui("Trophies"))}</span>
        <strong class="person-trophy-widget-status">${escape(statusText)}</strong>
        ${captionText ? `<span class="person-trophy-widget-caption">${escape(captionText)}</span>` : ""}
      </div>
    </div>
    <div class="person-trophy-widget-steps" role="list">
      ${trophy.tierList
        .map((tier) => {
          const progressLabel = ui("{watched} of {total} watched", {
            watched: tier.watchedCount,
            total: tier.total,
          });
          const stepName = tier.earned ? ui(tier.title) : tier.scope;
          return `<div class="person-trophy-widget-step${tier.earned ? " is-earned" : ""}" role="listitem">
            <div class="person-trophy-step-meta">
              <span class="person-trophy-step-name"><span class="person-trophy-step-badge" aria-hidden="${tier.earned}">${tier.badge}</span> ${escape(stepName)}</span>
              <span class="person-trophy-step-ratio">${tier.watchedCount}/${tier.total}</span>
            </div>
            <progress class="person-trophy-step-bar" value="${tier.watchedCount}" max="${tier.total}" aria-label="${escape(stepName)} · ${escape(progressLabel)}">${escape(progressLabel)}</progress>
          </div>`;
        })
        .join("")}
    </div>
  </div>`;
};

/**
 * Renders an interactive header progress banner widget for a curated collection entity.
 * @param {CollectionTrophyProgress} trophy Curated collection trophy progress.
 * @returns {string} Collection trophy progress banner markup.
 */
window.renderCollectionTrophyBanner = function (trophy) {
  if (!trophy?.tierList?.length) return "";
  const escape = window.pageEscape || ((s) => String(s ?? ""));
  const ui = window.uiText || ((text) => text);

  const active = trophy.activeTier;
  const next = trophy.nextTier;
  const bannerId = `${trophy.domId}Banner`;
  const headingId = `${bannerId}Heading`;

  const statusText = active
    ? `${active.badge} ${active.personaTitle}`
    : ui("Trophy in progress");

  const captionText = active
    ? next
      ? ui("Next: {nextTier} ({watched}/{total})", {
          nextTier: next.badge,
          watched: next.watchedCount,
          total: next.total,
        })
      : ui("All collection trophies unlocked!")
    : next
      ? ui("Aiming for {targetTier} ({watched}/{total})", {
          targetTier: next.badge,
          watched: next.watchedCount,
          total: next.total,
        })
      : "";

  const isPerson = trophy.entityType === "person" || Boolean(trophy.entityId);
  const tierClass = active?.tier ? ` tier-${active.tier}` : "";
  const medalAttrs =
    isPerson && active
      ? ` data-trophy-medal-person="${escape(trophy.entityId)}" data-trophy-medal-tier="${escape(active.tier)}" data-trophy-medal-emblem="${escape(trophy.emblem)}"`
      : "";
  const emblemClass = `trophy-banner-emblem${tierClass}${isPerson && active ? " is-person-medal" : ""}`;

  return `<section id="${escape(bannerId)}" class="collection-trophy-banner" aria-labelledby="${escape(headingId)}">
    <div class="trophy-banner-header">
      <div class="${emblemClass}" aria-hidden="true"${medalAttrs}>${escape(trophy.emblem)}</div>
      <div class="trophy-banner-titles">
        <span class="trophy-banner-eyebrow">${escape(ui("Collection Trophies"))}</span>
        <h3 id="${escape(headingId)}" class="trophy-banner-title">${escape(statusText)}</h3>
        <p class="trophy-banner-caption">${escape(captionText)}</p>
      </div>
    </div>
    <div class="trophy-tier-steps" role="list" aria-label="${escape(ui("Collection trophy progress"))}">
      ${trophy.tierList
        .map((tier) => {
          const stepId = `${bannerId}_${tier.tier}`;
          const progressLabel = ui("{watched} of {total} watched", {
            watched: tier.watchedCount,
            total: tier.total,
          });
          const stepName = tier.earned ? ui(tier.title) : tier.scope;
          return `<div id="${escape(stepId)}" class="trophy-tier-step${tier.earned ? " is-earned" : ""}" role="listitem">
            <div class="tier-step-meta">
              <span class="tier-step-badge" aria-hidden="${tier.earned}">${tier.badge}</span>
              <strong class="tier-step-name">${escape(stepName)}</strong>
              <span class="tier-step-ratio">${tier.watchedCount}/${tier.total}</span>
            </div>
            <progress class="tier-step-progress" value="${tier.watchedCount}" max="${tier.total}" aria-label="${escape(stepName)} · ${escape(progressLabel)}">${escape(progressLabel)}</progress>
          </div>`;
        })
        .join("")}
    </div>
  </section>`;
};

/**
 * Renders the trophy cabinet and compact in-progress cards on trophies.html.
 * @returns {string} Trophy cabinet markup for the active archive.
 */
window.renderTrophyCabinet = function () {
  const allTrophies = (
    window.allTrophiesData
      ? window.allTrophiesData()
      : window.collectionTrophiesData
        ? window.collectionTrophiesData()
        : window.trophyCabinetData()
  ).filter((col) => col.tierList.length);
  const escape = window.pageEscape || ((s) => String(s ?? ""));
  const ui = window.uiText || ((text) => text);

  let earnedTrophyCount = 0;
  let totalTrophyCount = 0;
  allTrophies.forEach((col) => {
    col.tierList.forEach((tier) => {
      totalTrophyCount += 1;
      if (tier.earned) earnedTrophyCount += 1;
    });
  });

  const acquired = allTrophies.filter((col) => Boolean(col.activeTier));
  const inProgress = allTrophies.filter((col) => !col.earned);

  const filmographyCount = inProgress.filter(
    (c) => c.kind === "filmography",
  ).length;
  const franchiseCount = inProgress.filter(
    (c) => c.kind === "franchise",
  ).length;
  const otherCount = inProgress.filter(
    (c) => c.kind === "other-collection",
  ).length;
  const canonicalListCount = inProgress.filter(
    (c) => c.kind === "canonical-list",
  ).length;
  const progressCount = inProgress.filter((c) => c.kind === "progress").length;

  function trophyEntityUrl(col) {
    if (col.entityType === "person")
      return window.trophyPersonPageUrl(col.entityId);
    if (col.entityType === "franchise")
      return window.franchisePageUrl
        ? window.franchisePageUrl(col.entityId)
        : `franchise.html?id=${encodeURIComponent(col.entityId)}`;
    if (col.entityType === "canonical-list")
      return `completion.html?tab=canonical-lists#completion-canonical-list-${encodeURIComponent(col.entityId)}`;
    return "";
  }

  function renderAcquiredTrophyCard(col) {
    const colHeadingId = `acquired_${col.domId}Heading`;
    const entityUrl = trophyEntityUrl(col);
    const titleHtml = entityUrl
      ? `<a class="trophy-entity-link" href="${escape(entityUrl)}">${escape(col.title)}</a>`
      : escape(col.title);
    const active = col.activeTier;

    const isPerson = col.entityType === "person" || Boolean(col.entityId);
    const tierClass = active?.tier ? ` tier-${active.tier}` : " tier-sycophant";
    const medalAttrs = isPerson
      ? ` data-trophy-medal-person="${escape(col.entityId)}" data-trophy-medal-tier="${escape(active?.tier || "sycophant")}" data-trophy-medal-emblem="${escape(col.emblem)}"`
      : "";
    const emblemClass = `acquired-trophy-emblem${tierClass}${isPerson ? " is-person-medal" : ""}`;

    return `<article id="acquired_${escape(col.id)}" class="acquired-trophy-card tier-${active?.tier || "sycophant"} is-earned" aria-labelledby="${colHeadingId}">
      <div class="acquired-trophy-header">
        <div class="${emblemClass}" aria-hidden="true"${medalAttrs}>
          <span>${escape(col.emblem)}</span>
          <small>${escape(col.edition || "")}</small>
        </div>
        <div class="acquired-trophy-meta">
          <h3 id="${colHeadingId}" class="acquired-title">${titleHtml}</h3>
          <div class="acquired-trophy-tiers">
            ${col.tierList
              .map(
                (
                  tier,
                ) => `<span class="acquired-tier-pill tier-${tier.tier}${tier.earned ? " is-earned" : ""}" title="${escape(ui(tier.earned ? "Trophy earned" : "Trophy in progress"))}">
              ${tier.badge}${tier.earned ? ` ${escape(ui(tier.title))}:` : ""} ${tier.watchedCount}/${tier.total}
            </span>`,
              )
              .join("")}
          </div>
        </div>
      </div>
    </article>`;
  }

  function renderCompactTrophyCard(col) {
    const colHeadingId = `${col.domId}Heading`;
    const entityUrl = trophyEntityUrl(col);
    const titleHtml = entityUrl
      ? `<a class="trophy-entity-link" href="${escape(entityUrl)}">${escape(col.title)}</a>`
      : escape(col.title);

    let statusText = "";
    if (col.activeTier && col.nextTier) {
      statusText = `<span class="compact-trophy-status">${escape(col.activeTier.badge)} ${escape(col.activeTier.personaTitle)}</span> <span class="compact-trophy-next">· ${escape(ui("Next: {nextTier} ({watched}/{total})", { nextTier: col.nextTier.badge, watched: col.nextTier.watchedCount, total: col.nextTier.total }))}</span>`;
    } else if (col.activeTier) {
      statusText = `<span class="compact-trophy-status">${escape(col.activeTier.badge)} ${escape(col.activeTier.personaTitle)}</span> <span class="compact-trophy-next">· ${escape(ui("Complete"))}</span>`;
    } else if (col.nextTier) {
      statusText = `<span class="compact-trophy-next">${escape(ui("Next: {nextTier} ({watched}/{total})", { nextTier: col.nextTier.badge, watched: col.nextTier.watchedCount, total: col.nextTier.total }))}</span>`;
    }

    const kindLabel =
      col.kind === "filmography"
        ? ui("Filmography")
        : col.kind === "franchise"
          ? ui("Franchises")
          : col.kind === "canonical-list"
            ? ui("Canonical lists")
            : col.kind === "progress"
              ? ui("Progress")
              : ui("Collections");

    const tierStepsHtml = col.tierList
      .map((tier) => {
        const tierHeadingId = `${col.domId}_${tier.tier}Heading`;
        const progressId = `${col.domId}_${tier.tier}Progress`;
        const progressText = ui("{watched} of {total} watched", {
          watched: tier.watchedCount,
          total: tier.total,
        });
        const tierName = tier.earned ? ui(tier.title) : "";
        const stepClasses =
          col.kind === "progress"
            ? `compact-tier-step tier-${tier.tier}${tier.earned ? " is-earned" : ""}`
            : `trophy-tier-card compact-tier-step tier-${tier.tier}${tier.earned ? " is-earned" : ""}`;
        return `<div class="${stepClasses}">
          <div class="compact-tier-meta">
            <span class="tier-step-badge" aria-hidden="${tier.earned}">${tier.badge}</span>
            <strong id="${tierHeadingId}" class="tier-step-name">${escape(tierName)}</strong>
            <span class="tier-step-ratio">${tier.watchedCount}/${tier.total}</span>
          </div>
          <progress id="${progressId}" class="compact-tier-progress-bar" value="${tier.watchedCount}" max="${tier.total}" ${tier.earned ? `aria-describedby="${tierHeadingId}"` : ""} aria-label="${escape(tier.earned ? ui(tier.title) : tier.badge)} · ${escape(progressText)}">${escape(progressText)}</progress>
          <span class="compact-tier-scope">${escape(ui(tier.scope))}</span>
          <small class="compact-tier-caption">${escape(ui(tier.earned ? tier.celebration : tier.invitation))}</small>
        </div>`;
      })
      .join("");

    let detailsHtml = "";
    if (col.kind !== "progress") {
      const checklistSections = col.tierList
        .map((tier) => {
          const works = tier.checklist;
          if (!works.length) return "";
          // Guide sections keep their own names; ranked slices use the tier's.
          const heading = tier.checklistLabel
            ? escape(tier.checklistLabel)
            : `<span aria-hidden="${tier.earned}">${tier.badge}</span> ${escape(tier.earned ? ui(tier.title) : "")}`;
          const released = works.filter((film) => !film.unreleased).length;
          return `<div class="exclusive-tier-group">
            <h5 class="exclusive-tier-title">${heading} (${released})</h5>
            <ul class="exclusive-tier-list">
              ${works
                .map((film) => {
                  const href =
                    film.href !== undefined
                      ? film.href
                      : window.filmPageUrl
                        ? window.filmPageUrl(film.id)
                        : `film.html?id=${encodeURIComponent(film.id)}`;
                  const rank = film.rank ? `#${film.rank} ` : "";
                  const title = href
                    ? `<a href="${escape(href)}">${escape(film.title)}</a>`
                    : escape(film.title);
                  return `<li>
                    <span class="trophy-film-state">${escape(ui(film.watched ? "Watched" : film.unreleased ? "Not released" : "Not watched"))}</span>
                    <span>${escape(rank)}${title}${film.kind ? `<small class="trophy-film-kind">${escape(ui(film.kind))}</small>` : ""}</span>
                    <span class="trophy-film-year">${film.year || ""}</span>
                  </li>`;
                })
                .join("")}
            </ul>
          </div>`;
        })
        .filter(Boolean)
        .join("");

      if (checklistSections) {
        detailsHtml = `<details class="trophy-films">
          <summary aria-label="${escape(ui("View collection"))} · ${escape(col.title)}">${escape(ui("View collection"))}</summary>
          <p>${escape(ui(col.criteria))}</p>
          ${checklistSections}
        </details>`;
      }
    }

    const cardClass =
      col.kind === "progress"
        ? `progress-trophy compact-trophy-card${col.earned ? " is-earned" : ""}`
        : `collection-trophy compact-trophy-card${col.earned ? " is-earned" : ""}`;

    const isPerson = col.entityType === "person" || Boolean(col.entityId);
    const tierClass = col.activeTier ? ` tier-${col.activeTier.tier}` : "";
    const medalAttrs =
      isPerson && col.activeTier
        ? ` data-trophy-medal-person="${escape(col.entityId)}" data-trophy-medal-tier="${escape(col.activeTier.tier)}" data-trophy-medal-emblem="${escape(col.emblem)}"`
        : "";
    const emblemClass = `compact-trophy-emblem${tierClass}${isPerson && col.activeTier ? " is-person-medal" : ""}${String(col.emblem || "").length > 3 ? " is-long-emblem" : ""}`;

    return `<article id="${escape(col.id)}" class="${cardClass}" data-trophy-kind="${escape(col.kind)}" aria-labelledby="${colHeadingId}">
      <div class="compact-trophy-header">
        <div class="${emblemClass}" aria-hidden="true"${medalAttrs}>
          <span>${escape(col.emblem)}</span>
          <small>${escape(col.edition || "")}</small>
        </div>
        <div class="compact-trophy-info">
          <div class="compact-trophy-title-row">
            <h3 id="${colHeadingId}" class="compact-trophy-title">${titleHtml}</h3>
            <span class="compact-trophy-kind-pill">${escape(kindLabel)}</span>
          </div>
          <div class="compact-trophy-status-row">
            ${statusText}
          </div>
          ${col.kind === "progress" ? `<p class="compact-trophy-scope">${escape(ui(col.scope))}</p>` : ""}
          <p class="compact-trophy-invitation">${escape(ui(col.invitation))}</p>
        </div>
      </div>

      <div class="compact-trophy-meter-wrap">
        <div class="compact-trophy-steps" role="list">
          ${tierStepsHtml}
        </div>
      </div>

      ${detailsHtml}
    </article>`;
  }

  const acquiredDirectors = acquired.filter(
    (col) => col.kind === "filmography",
  );
  const acquiredOthers = acquired.filter((col) => col.kind !== "filmography");

  function renderAcquiredGroup(headingId, label, cols) {
    if (!cols.length) return "";
    return `<section class="trophy-cabinet-group" aria-labelledby="${headingId}">
      <h3 id="${headingId}" class="trophy-cabinet-group-title">${escape(ui(label))}</h3>
      <div class="acquired-trophy-grid">${cols.map(renderAcquiredTrophyCard).join("")}</div>
    </section>`;
  }

  const acquiredGridHtml = acquired.length
    ? renderAcquiredGroup(
        "directorCabinetHeading",
        "Director cabinet",
        acquiredDirectors,
      ) +
      renderAcquiredGroup(
        "otherTrophyCabinetHeading",
        "Other trophies",
        acquiredOthers,
      )
    : `<div class="trophy-cabinet-empty">
        <div class="trophy-empty-emblem" aria-hidden="true">🏆</div>
        <h3>${escape(ui("Your trophy cabinet is empty"))}</h3>
        <p>${escape(ui("Acquire trophies by watching curated milestones across director filmographies, franchises, canonical lists, and viewing progress."))}</p>
      </div>`;

  return `<section id="trophies" class="trophy-cabinet" aria-labelledby="trophyCabinetHeading">
    <header class="trophy-cabinet-header">
      <div class="trophy-cabinet-title-row">
        <h2 id="trophyCabinetHeading">${escape(ui("Trophy cabinet"))}</h2>
        <span class="trophy-cabinet-counter">${escape(ui("{earned} of {total} trophies earned", { earned: earnedTrophyCount, total: totalTrophyCount }))}</span>
      </div>
      <p>${escape(ui("Each filmmaker's guide awards three medals: Essentialist for the essentials, Completionist for the feature canon, and Sycophant for everything in it."))}</p>
    </header>
    ${acquiredGridHtml}
  </section>

  <section id="trophyProgress" class="trophy-progress-section" aria-labelledby="trophyProgressHeading">
    <header class="trophy-progress-header">
      <div class="trophy-progress-title-row">
        <h2 id="trophyProgressHeading">${escape(ui("Trophy progress"))}</h2>
        <span class="trophy-progress-counter">${escape(ui("{count} in progress", { count: inProgress.length }))}</span>
      </div>
      <p>${escape(ui("Track upcoming milestones across director filmographies, franchises, canonical lists, and viewing progress."))}</p>
    </header>

    <div class="trophy-kind-filters period-view-controls" role="group" aria-label="${escape(ui("Filter trophies by kind"))}">
      <button type="button" class="period-view-pill is-active" data-trophy-kind-filter="all">${escape(ui("All"))} <span class="filter-count">(${inProgress.length})</span></button>
      <button type="button" class="period-view-pill" data-trophy-kind-filter="filmography">${escape(ui("Filmography"))} <span class="filter-count">(${filmographyCount})</span></button>
      ${franchiseCount > 0 ? `<button type="button" class="period-view-pill" data-trophy-kind-filter="franchise">${escape(ui("Franchises"))} <span class="filter-count">(${franchiseCount})</span></button>` : ""}
      ${otherCount > 0 ? `<button type="button" class="period-view-pill" data-trophy-kind-filter="other-collection">${escape(ui("Collections"))} <span class="filter-count">(${otherCount})</span></button>` : ""}
      ${canonicalListCount > 0 ? `<button type="button" class="period-view-pill" data-trophy-kind-filter="canonical-list">${escape(ui("Canonical lists"))} <span class="filter-count">(${canonicalListCount})</span></button>` : ""}
      ${progressCount > 0 ? `<button type="button" class="period-view-pill" data-trophy-kind-filter="progress">${escape(ui("Progress"))} <span class="filter-count">(${progressCount})</span></button>` : ""}
    </div>

    <div class="compact-trophy-grid">
      ${inProgress.map(renderCompactTrophyCard).join("")}
    </div>
  </section>`;
};

const medalCanvasCache = new Map();
const medalReliefCache = new Map();

const TROPHY_SLUG_FOLD = {
  ß: "ss",
  æ: "ae",
  œ: "oe",
  ø: "o",
  đ: "d",
  ð: "d",
  þ: "th",
  ł: "l",
};

/**
 * Slugifies a person name the way curator rows key trophy entities:
 * lowercased, diacritics stripped, remaining non-ASCII letters folded,
 * and non-alphanumeric runs collapsed to hyphens
 * (e.g. 'Alejandro G. Iñárritu' -> 'alejandro-g-inarritu').
 * @param {*} value Person name or slug-like value.
 * @returns {string} Curator-style slug.
 */
function personTrophySlug(value) {
  return String(value || "")
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[ßæœøđðþł]/g, (ch) => TROPHY_SLUG_FOLD[ch] || ch)
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

let trophySlugIndexSource = null;
let peopleByTrophySlug = new Map();

/**
 * Finds a people-index record by a curated trophy's person entity id.
 * Curator rows key directors by ASCII name slugs ('christopher-nolan')
 * while the people index keys normalized names, so both sides are
 * slugified for the match. Joint trophies resolve the first loaded real member.
 * @param {string} entityId Trophy person entity id.
 * @returns {Object|null} Matching people-index record, or null.
 */
window.findPersonByTrophySlug = function (entityId) {
  const slug = personTrophySlug(entityId);
  if (!slug) return null;
  const people = window.ensurePeopleIndex?.() || window.state?.peopleById || {};
  // Rebuilds replace the people index; key the cached slug map to it.
  if (trophySlugIndexSource !== people) {
    peopleByTrophySlug = new Map();
    Object.values(people).forEach((person) => {
      const key = personTrophySlug(person?.name || person?.id);
      if (key && !peopleByTrophySlug.has(key))
        peopleByTrophySlug.set(key, person);
    });
    trophySlugIndexSource = people;
  }
  const memberNames = window.collectionTrophyTeamMembers?.[slug] || [];
  for (const name of memberNames) {
    const member = peopleByTrophySlug.get(personTrophySlug(name));
    if (member) return member;
  }
  return peopleByTrophySlug.get(slug) || null;
};

/**
 * Builds a person detail URL for a curated trophy entity, translating the
 * curator slug to the person's database id wherever that person is loaded.
 * person.html cannot resolve raw curator slugs, so unresolved ids only
 * pass through unchanged as a fallback. Joint trophies fall back to a registered
 * member name, which the person page can resolve without a synthetic team person.
 * @param {string} entityId Trophy person entity id.
 * @returns {string} Relative person URL.
 */
window.trophyPersonPageUrl = function (entityId) {
  const person = window.findPersonByTrophySlug(entityId);
  const key = person
    ? person.supabasePersonId || person.id
    : window.collectionTrophyTeamMembers?.[personTrophySlug(entityId)]?.[0] ||
      entityId;
  return window.personPageUrl
    ? window.personPageUrl(key)
    : `person.html?id=${encodeURIComponent(key)}`;
};

/**
 * Resolves a portrait URL for a person entity.
 * Checks multiple sources: findPersonByKey, state.personPortraits, state.peopleById, and canonical data.
 * @param {string} entityId Person key or slug (e.g. 'ingmar-bergman').
 * @returns {string|null} Portrait image URL or null.
 */
window.resolvePersonPortraitUrl = function (entityId) {
  if (!entityId || typeof entityId !== "string") return null;

  function extractUrl(record) {
    if (!record) return null;
    const normalized = window.normalizePosterRecord
      ? window.normalizePosterRecord(record)
      : null;
    if (normalized?.url) return normalized.url;
    if (typeof record === "string") return record;
    if (typeof record === "object" && record.url) return record.url;
    return null;
  }

  // 1. Try findPersonByKey
  const person = window.findPersonByKey
    ? window.findPersonByKey(entityId)
    : null;
  const personUrl = person
    ? extractUrl(person.portrait) ||
      extractUrl(window.state?.personPortraits?.[person.id])
    : null;
  if (personUrl) return personUrl;

  // 2. Try direct lookup in state.personPortraits
  const directUrl = extractUrl(window.state?.personPortraits?.[entityId]);
  if (directUrl) return directUrl;

  // 3. Try hyphen-to-space normalization (e.g., 'ingmar-bergman' -> 'ingmar bergman')
  const spacedId = entityId.replace(/-/g, " ").toLowerCase();
  const spacedPerson =
    (window.findPersonByKey ? window.findPersonByKey(spacedId) : null) ||
    window.state?.peopleById?.[spacedId];
  const spacedUrl = spacedPerson
    ? extractUrl(spacedPerson.portrait) ||
      extractUrl(window.state?.personPortraits?.[spacedPerson.id])
    : null;
  if (spacedUrl) return spacedUrl;

  const directSpacedUrl = extractUrl(window.state?.personPortraits?.[spacedId]);
  if (directSpacedUrl) return directSpacedUrl;

  // 4. Try the curator-slug match (handles stripped diacritics, e.g. 'alfonso-cuaron')
  const slugPerson = window.findPersonByTrophySlug(entityId);
  const slugUrl = slugPerson
    ? extractUrl(slugPerson.portrait) ||
      extractUrl(window.state?.personPortraits?.[slugPerson.id])
    : null;
  if (slugUrl) return slugUrl;

  // 5. Try global data?.people if available
  const globalData = /** @type {any} */ (window).data;
  if (globalData?.people?.[spacedId]?.portrait?.url) {
    return globalData.people[spacedId].portrait.url;
  }
  if (globalData?.people?.[entityId]?.portrait?.url) {
    return globalData.people[entityId].portrait.url;
  }

  return null;
};

/**
 * Renders a minted director medal onto the provided canvas.
 * Applies the user-approved flat low-relief algorithm with single-direction raking light (135°),
 * 3px multi-pass smoothing, 35% relief height, subtle linear metallic field, and 4% sheen.
 * @param {HTMLCanvasElement} canvas Destination canvas.
 * @param {HTMLImageElement} img Loaded portrait image.
 * @param {string} tierKey 'essentialist' | 'completionist' | 'sycophant' (or 'bronze' | 'silver' | 'gold').
 * @param {Object} [options]
 */
window.renderDirectorMedalCanvas = function (
  canvas,
  img,
  tierKey,
  options = {},
) {
  if (!canvas || !img) return;
  const ctx = canvas.getContext("2d");
  if (!ctx) return;

  const w = canvas.width || 180;
  const h = canvas.height || 180;
  const procSize = 180;
  const angle = options.angle ?? 135;
  const reliefHeight = options.reliefHeight ?? 0.35;
  const sheenAmount = options.sheenAmount ?? 0.04;

  const imgKey = img.src || img.currentSrc || "img";
  let reliefCanvas = medalReliefCache.get(imgKey);

  if (!reliefCanvas && typeof document !== "undefined") {
    try {
      const cOff = document.createElement("canvas");
      cOff.width = procSize;
      cOff.height = procSize;
      const ctxOff = cOff.getContext("2d", { willReadFrequently: true });
      if (ctxOff) {
        const natW = img.naturalWidth || img.width || procSize;
        const natH = img.naturalHeight || img.height || procSize;
        const minDim = Math.min(natW, natH);
        const sx = Math.max(0, (natW - minDim) / 2);
        const sy = Math.max(0, Math.min(natH - minDim, natH * 0.05));

        ctxOff.drawImage(img, sx, sy, minDim, minDim, 0, 0, procSize, procSize);
        const imgData = ctxOff.getImageData(0, 0, procSize, procSize);
        const data = imgData.data;

        const rawGrayscale = new Float32Array(procSize * procSize);
        for (let i = 0; i < procSize * procSize; i++) {
          rawGrayscale[i] =
            0.299 * data[i * 4] +
            0.587 * data[i * 4 + 1] +
            0.114 * data[i * 4 + 2];
        }

        // Broad 3px multi-pass smoothing on grayscale luminance
        let current = rawGrayscale;
        for (let pass = 0; pass < 3; pass++) {
          const next = new Float32Array(procSize * procSize);
          for (let y = 1; y < procSize - 1; y++) {
            const yRow = y * procSize;
            const yPrev = (y - 1) * procSize;
            const yNext = (y + 1) * procSize;
            for (let x = 1; x < procSize - 1; x++) {
              next[yRow + x] =
                current[yPrev + (x - 1)] * 0.075 +
                current[yPrev + x] * 0.125 +
                current[yPrev + (x + 1)] * 0.075 +
                current[yRow + (x - 1)] * 0.125 +
                current[yRow + x] * 0.2 +
                current[yRow + (x + 1)] * 0.125 +
                current[yNext + (x - 1)] * 0.075 +
                current[yNext + x] * 0.125 +
                current[yNext + (x + 1)] * 0.075;
            }
          }
          current = next;
        }

        // Central difference gradients
        const gradX = new Float32Array(procSize * procSize);
        const gradY = new Float32Array(procSize * procSize);
        for (let y = 1; y < procSize - 1; y++) {
          const yRow = y * procSize;
          for (let x = 1; x < procSize - 1; x++) {
            gradX[yRow + x] =
              (current[yRow + (x + 1)] - current[yRow + (x - 1)]) * 0.5;
            gradY[yRow + x] =
              (current[(y + 1) * procSize + x] -
                current[(y - 1) * procSize + x]) *
              0.5;
          }
        }

        const rad = (angle * Math.PI) / 180;
        const lx = Math.cos(rad);
        const ly = Math.sin(rad);

        reliefCanvas = document.createElement("canvas");
        reliefCanvas.width = procSize;
        reliefCanvas.height = procSize;
        const ctxRelief = reliefCanvas.getContext("2d");
        const reliefData = ctxRelief.createImageData(procSize, procSize);

        for (let i = 0; i < procSize * procSize; i++) {
          const d = (gradX[i] * lx + gradY[i] * ly) * reliefHeight * 12;
          const v = Math.max(95, Math.min(160, 128 + d));
          const idx = i * 4;
          reliefData.data[idx] = v;
          reliefData.data[idx + 1] = v;
          reliefData.data[idx + 2] = v;
          reliefData.data[idx + 3] = 255;
        }

        ctxRelief.putImageData(reliefData, 0, 0);
        medalReliefCache.set(imgKey, reliefCanvas);
      }
    } catch (err) {
      // Graceful fallback on canvas SecurityError or context issue
      reliefCanvas = null;
    }
  }

  ctx.clearRect(0, 0, w, h);
  const cx = w / 2;
  const cy = h / 2;
  const r = w / 2 - 4;

  const metal =
    tierKey === "essentialist" || tierKey === "bronze"
      ? "bronze"
      : tierKey === "completionist" || tierKey === "silver"
        ? "silver"
        : "gold";

  ctx.save();
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.closePath();
  ctx.clip();

  // Subtle linear gradient field across coin
  const rad = (angle * Math.PI) / 180;
  const x1 = cx - r * Math.cos(rad);
  const y1 = cy - r * Math.sin(rad);
  const x2 = cx + r * Math.cos(rad);
  const y2 = cy + r * Math.sin(rad);
  const linGrad = ctx.createLinearGradient(x1, y1, x2, y2);

  if (metal === "bronze") {
    linGrad.addColorStop(0, "#a65e2b");
    linGrad.addColorStop(1, "#663412");
  } else if (metal === "silver") {
    linGrad.addColorStop(0, "#b8c4d2");
    linGrad.addColorStop(1, "#818e9e");
  } else {
    linGrad.addColorStop(0, "#caa232");
    linGrad.addColorStop(1, "#8c6710");
  }

  ctx.fillStyle = linGrad;
  ctx.fillRect(0, 0, w, h);

  // Rim edge bevel
  ctx.strokeStyle = "rgba(255, 255, 255, 0.28)";
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.arc(cx, cy, r - 1, 0, Math.PI * 2);
  ctx.stroke();

  // Beaded pearl rim
  ctx.strokeStyle = "rgba(255, 255, 255, 0.22)";
  ctx.lineWidth = 1.3;
  ctx.setLineDash([2.5, 4.5]);
  ctx.beginPath();
  ctx.arc(cx, cy, r - 6, 0, Math.PI * 2);
  ctx.stroke();
  ctx.setLineDash([]);

  // Inner groove
  ctx.strokeStyle = "rgba(0, 0, 0, 0.20)";
  ctx.lineWidth = 1.0;
  ctx.beginPath();
  ctx.arc(cx, cy, r - 12, 0, Math.PI * 2);
  ctx.stroke();

  // Cameo relief layer blending
  if (reliefCanvas) {
    const innerR = r - 13;
    ctx.save();
    ctx.beginPath();
    ctx.arc(cx, cy, innerR, 0, Math.PI * 2);
    ctx.clip();

    const drawSize = innerR * 2.05;
    const drawX = cx - drawSize / 2;
    const drawY = cy - drawSize / 2;

    ctx.globalCompositeOperation = "soft-light";
    ctx.drawImage(reliefCanvas, drawX, drawY, drawSize, drawSize);

    ctx.globalAlpha = 0.35;
    ctx.globalCompositeOperation = "overlay";
    ctx.drawImage(reliefCanvas, drawX, drawY, drawSize, drawSize);
    ctx.restore();
  }

  // Highlight sheen
  if (sheenAmount > 0) {
    const sheen = ctx.createLinearGradient(0, 0, w, h);
    sheen.addColorStop(0, `rgba(255, 255, 255, ${sheenAmount})`);
    sheen.addColorStop(0.5, "rgba(255, 255, 255, 0)");
    sheen.addColorStop(1, `rgba(0, 0, 0, ${sheenAmount * 0.8})`);
    ctx.fillStyle = sheen;
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.fill();
  }

  ctx.restore();
};

/**
 * Hydrates all director medal elements within the given root container.
 * @param {HTMLElement|Document} [root]
 */
window.hydrateTrophyMedals = function (root) {
  if (typeof document === "undefined" || !document.querySelectorAll) return;
  const container = root || document;
  const elements = container.querySelectorAll("[data-trophy-medal-person]");
  if (!elements || !elements.length) return;

  elements.forEach((el) => {
    if (el.querySelector(".trophy-medal-canvas")) return;

    const personId = el.dataset.trophyMedalPerson;
    const tier = el.dataset.trophyMedalTier || "sycophant";
    const portraitUrl = window.resolvePersonPortraitUrl?.(personId);

    if (!portraitUrl) return;

    const cacheKey = `${portraitUrl}::${tier}`;
    const canvas = document.createElement("canvas");
    canvas.className = "trophy-medal-canvas";
    canvas.width = 180;
    canvas.height = 180;
    canvas.setAttribute("aria-hidden", "true");

    if (medalCanvasCache.has(cacheKey)) {
      const cached = medalCanvasCache.get(cacheKey);
      const ctx = canvas.getContext("2d");
      if (ctx) {
        ctx.drawImage(cached, 0, 0);
        el.appendChild(canvas);
        el.classList.add("has-minted-medal");
      }
      return;
    }

    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = () => {
      window.renderDirectorMedalCanvas(canvas, img, tier);
      medalCanvasCache.set(cacheKey, canvas);
      el.appendChild(canvas);
      el.classList.add("has-minted-medal");
    };
    img.src = portraitUrl;
  });
};

if (
  typeof window !== "undefined" &&
  typeof requestAnimationFrame === "function"
) {
  requestAnimationFrame(() => window.hydrateTrophyMedals?.());
}
