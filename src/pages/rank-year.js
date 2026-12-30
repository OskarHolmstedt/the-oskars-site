/**
 * @file Renders one ranking scope's shelves (year, decade, century, or all-time) for Watched (exact ratings) and Watchlist (exact tiers).
 * Owns shelf reordering, bounded pagination, confirmation, and broader ranking handoffs.
 */

(function () {
  let escape = window.pageEscape;
  let ui =
    window.uiText ||
    ((text, values = {}) =>
      text.replace(/\{(\w+)\}/g, (_, k) => values[k] ?? ""));
  let canEdit = window.oskarsCapabilities?.().canEdit ?? true;
  let container = document.getElementById("rankYearPage");

  const PAGE_SIZE = 60;

  let category =
    window.pageQueryParam?.("category") === "watchlist"
      ? "watchlist"
      : window.pageQueryParam?.("category") === "rewatchlist"
        ? "rewatchlist"
        : "watched";

  function parseRankingScope() {
    let typeParam = window.pageQueryParam?.("type");
    let keyParam = window.pageQueryParam?.("key");
    let decadeParam = window.pageQueryParam?.("decade");
    let centuryParam = window.pageQueryParam?.("century");
    let yearParam =
      window.pageQueryParam?.("year") ??
      window.pageQueryParam?.("years") ??
      window.pageQueryParam?.("watchlistYear");

    let rawType = typeParam ? String(typeParam).trim().toLowerCase() : "";
    let rawKey =
      keyParam !== undefined && keyParam !== null
        ? String(keyParam).trim()
        : "";

    if (!rawType) {
      if (decadeParam) {
        rawType = "decade";
        rawKey = String(decadeParam).trim();
      } else if (centuryParam) {
        rawType = "century";
        rawKey = String(centuryParam).trim();
      } else if (yearParam !== undefined && yearParam !== null) {
        let str = String(yearParam).trim();
        if (str.toLowerCase() === "alltime") {
          rawType = "alltime";
          rawKey = "alltime";
        } else if (/^\d{4}s$/i.test(str)) {
          rawType = "decade";
          rawKey = str.toLowerCase();
        } else if (/^\d{1,2}C$/i.test(str)) {
          rawType = "century";
          rawKey = str.toUpperCase();
        } else {
          rawType = "year";
          rawKey = str;
        }
      }
    }

    let scopeType = window.normalizeSupabaseRankingReviewScopeType
      ? window.normalizeSupabaseRankingReviewScopeType(rawType || "years")
      : rawType === "decade" || rawType === "decades"
        ? "decades"
        : rawType === "century" || rawType === "centuries"
          ? "centuries"
          : rawType === "alltime" || rawType === "allTime"
            ? "allTime"
            : "years";

    let periodType =
      {
        years: "year",
        decades: "decade",
        centuries: "century",
        allTime: "alltime",
      }[scopeType] || "year";

    let scopeKey = rawKey;
    if (periodType === "alltime") {
      scopeKey = "alltime";
    } else if (!scopeKey && yearParam !== undefined && yearParam !== null) {
      scopeKey = String(yearParam).trim();
    }

    let valid = false;
    if (periodType === "year") {
      valid = /^\d{1,4}$/.test(scopeKey);
    } else if (periodType === "decade") {
      valid = /^\d{4}s$/i.test(scopeKey);
      if (valid) scopeKey = scopeKey.toLowerCase();
    } else if (periodType === "century") {
      valid = /^\d{4}s$/i.test(scopeKey) || /^\d{1,2}C$/i.test(scopeKey);
      if (valid && /^\d{1,2}C$/i.test(scopeKey))
        scopeKey = scopeKey.toUpperCase();
      if (valid && /^\d{4}s$/i.test(scopeKey))
        scopeKey = scopeKey.toLowerCase();
    } else if (periodType === "alltime") {
      valid = true;
      scopeKey = "alltime";
    }

    return { scopeType, periodType, scopeKey, valid };
  }

  let { scopeType, periodType, scopeKey, valid } = parseRankingScope();
  let tierFilter = window.pageQueryParam?.("tier") || "";

  let categories = {
    watched: "Watched",
    watchlist: "Watchlist",
  };

  // Watched state
  let rankingId = null;
  let allEntries = [];
  let watchedByFilmId = new Map();
  let expandedRatingBucket;

  // Watchlist state
  let drafts = new Map();
  let expandedWatchlistShelf;
  let statusMessage = "";

  // Shared state
  let shelfPages = new Map();
  let expandedAllShelves = new Set();
  let dragPayload = null;
  let isMutating = false;

  function periodLabel() {
    if (periodType === "alltime") return ui("All-time");
    if (periodType === "year") {
      let num = Number(scopeKey);
      return num === 0 ? "Unknown year" : String(scopeKey);
    }
    return String(scopeKey);
  }

  function getNeighborPeriods() {
    if (periodType === "alltime" || !valid) {
      return {
        previousKey: null,
        previousType: null,
        nextKey: null,
        nextType: null,
        parentKey: null,
        parentType: null,
      };
    }
    let previousKey = null;
    let previousType = null;
    let nextKey = null;
    let nextType = null;
    let parentKey = null;
    let parentType = null;

    if (periodType === "year") {
      let yearNum = Number(scopeKey);
      if (Number.isFinite(yearNum) && yearNum > 0) {
        if (yearNum > 1) {
          previousKey = String(yearNum - 1);
          previousType = "year";
        }
        nextKey = String(yearNum + 1);
        nextType = "year";
        parentType = "decade";
        parentKey = window.getDecadeKey
          ? window.getDecadeKey(scopeKey)
          : `${Math.floor(yearNum / 10) * 10}s`;
      }
    } else if (periodType === "decade") {
      let decadeStart = Number(String(scopeKey).replace(/\D/g, ""));
      if (Number.isFinite(decadeStart)) {
        if (decadeStart >= 10) {
          previousKey = `${decadeStart - 10}s`;
          previousType = "decade";
        }
        nextKey = `${decadeStart + 10}s`;
        nextType = "decade";
        parentType = "century";
        parentKey = window.getCenturyKey
          ? window.getCenturyKey(decadeStart)
          : `${Math.floor(decadeStart / 100) * 100}s`;
      }
    } else if (periodType === "century") {
      if (/^\d{1,2}C$/i.test(scopeKey)) {
        let cNum = Number(scopeKey.replace(/\D/g, ""));
        if (cNum > 1) {
          previousKey = `${cNum - 1}C`;
          previousType = "century";
        }
        nextKey = `${cNum + 1}C`;
        nextType = "century";
      } else {
        let cStart = Number(String(scopeKey).replace(/\D/g, ""));
        if (Number.isFinite(cStart)) {
          if (cStart >= 100) {
            previousKey = `${cStart - 100}s`;
            previousType = "century";
          }
          nextKey = `${cStart + 100}s`;
          nextType = "century";
        }
      }
      parentType = "alltime";
      parentKey = "alltime";
    }

    return {
      previousKey,
      previousType,
      nextKey,
      nextType,
      parentKey,
      parentType,
    };
  }

  function renderPeriodNeighborNavigation() {
    let {
      previousKey,
      previousType,
      nextKey,
      nextType,
      parentKey,
      parentType,
    } = getNeighborPeriods();

    let prevHref = previousKey
      ? window.periodRankingPageUrl(
          previousType,
          previousKey,
          category,
          tierFilter,
        )
      : null;
    let nextHref = nextKey
      ? window.periodRankingPageUrl(nextType, nextKey, category, tierFilter)
      : null;
    let parentHref = parentKey
      ? window.periodRankingPageUrl(parentType, parentKey, category, tierFilter)
      : null;

    let parentLabel =
      parentType === "alltime"
        ? window.uiText?.("All-time") || "All-time"
        : parentKey;

    let links = [
      prevHref
        ? `<a href="${escape(prevHref)}" data-ranking-period="${escape(previousKey)}" data-ranking-period-type="${escape(previousType)}" title="${escape(previousType === "year" ? "Previous year (Shortcut: [)" : "Previous period (Shortcut: [)")}">← ${escape(previousKey)}</a>`
        : "",
      parentHref
        ? `<a href="${escape(parentHref)}" data-ranking-period="${escape(parentKey)}" data-ranking-period-type="${escape(parentType)}">${escape(parentLabel)}</a>`
        : "",
      nextHref
        ? `<a href="${escape(nextHref)}" data-ranking-period="${escape(nextKey)}" data-ranking-period-type="${escape(nextType)}" title="${escape(nextType === "year" ? "Next year (Shortcut: ])" : "Next period (Shortcut: ])")}">${escape(nextKey)} →</a>`
        : "",
    ]
      .filter(Boolean)
      .join('<span aria-hidden="true">·</span>');

    if (!links) return "";
    return `<nav class="period-neighbor-nav" aria-label="${escape(ui("Related periods"))}">${links}</nav>`;
  }

  // --- Watched helpers ---

  function parseRatingKey(key) {
    if (!key || key === "unrated") return { value: 0, modifier: "" };
    let [rawValue, modifier = ""] = String(key).split("|");
    let value = Number(rawValue);
    return {
      value: value >= 0.5 && value <= 5 ? value : 0,
      modifier: modifier === "plus" || modifier === "minus" ? modifier : "",
    };
  }

  function formatRatingKey(key) {
    if (!key || key === "unrated") return ui("Unrated");
    let parsed = parseRatingKey(key);
    return parsed.value
      ? window.renderFilmRating({
          ratingValue: parsed.value,
          ratingModifier: parsed.modifier,
        })
      : String(key);
  }

  function renderRatingTrigger(filmId, currentKey, title) {
    if (!canEdit) return "";
    let isUnrated = !currentKey || currentKey === "unrated";
    let label = isUnrated
      ? `Rate ${title || "film"}`
      : `Change rating for ${title || "film"}`;
    let parsed = parseRatingKey(currentKey);
    let displayHtml = isUnrated
      ? escape(ui("Rate…"))
      : window.renderFilmRatingHtml && parsed.value
        ? window.renderFilmRatingHtml(
            { ratingValue: parsed.value, ratingModifier: parsed.modifier },
            { escape },
          )
        : escape(formatRatingKey(currentKey));
    return `<button type="button" class="rank-shelf-rating-trigger" data-shelf-rating-trigger data-film-id="${escape(filmId)}" data-current-rating-key="${escape(currentKey || "unrated")}" aria-label="${escape(label)}" aria-haspopup="dialog"${isMutating ? " disabled" : ""}>${displayHtml}</button>`;
  }

  function shelfPaginationState(key, total) {
    if (expandedAllShelves.has(key) || !window.paginationState)
      return { sliceStart: 0, sliceEnd: total, page: 1, pageCount: 1 };
    let pageState = window.paginationState(
      total,
      shelfPages.get(key) || 1,
      PAGE_SIZE,
    );
    shelfPages.set(key, pageState.page);
    return pageState;
  }

  function renderShelfPagination(key, total, pageState) {
    if (total <= PAGE_SIZE) return "";
    if (expandedAllShelves.has(key)) {
      return `<div class="rank-shelf-pagination-row"><button type="button" class="sort-order-button" data-shelf-show-all-toggle="${escape(key)}">${escape(ui("Paginate"))}</button></div>`;
    }
    if (pageState.pageCount <= 1 || !window.renderPaginationControls) return "";
    return `<div class="rank-shelf-pagination-row">${window.renderPaginationControls(
      {
        total,
        page: pageState.page,
        pageSize: PAGE_SIZE,
        dataAttribute: "data-shelf-page-target",
        itemLabel: ui("films"),
        ariaLabel: ui("Film pages"),
      },
    )}<button type="button" class="sort-order-button" data-shelf-show-all-toggle="${escape(key)}">${escape(ui("Show all ({count})", { count: total }))}</button></div>`;
  }

  function openShelfRatingPopover(anchor, filmId, currentKey) {
    if (!canEdit || isMutating) return;
    if (container.querySelector?.("[data-shelf-rating-popover]")) return;
    let isUnrated = !currentKey || currentKey === "unrated";
    let film =
      watchedByFilmId.get(filmId)?.films ||
      allEntries.find((entry) => entry.film_id === filmId)?.films ||
      {};
    let bucketEntries = isUnrated ? [] : ratingBuckets().get(currentKey) || [];
    let currentIndex = bucketEntries.findIndex(
      (entry) => entry.film_id === filmId,
    );
    let showPosition =
      !isUnrated && bucketEntries.length > 1 && currentIndex >= 0;
    let initialValue = isUnrated ? "" : formatRatingKey(currentKey);
    let panel = document.createElement("div");
    panel.className = "film-quick-popover";
    panel.setAttribute("popover", "auto");
    panel.setAttribute("data-shelf-rating-popover", filmId);
    panel.setAttribute("role", "dialog");
    panel.setAttribute("aria-label", ui("Rating"));
    panel.innerHTML = `<form id="rankShelfRatingForm">
      <div class="film-quick-heading"><strong>${escape(film.title || ui("Rating"))}</strong><button type="button" data-close-shelf-rating-popover aria-label="${escape(ui("Close"))}">×</button></div>
      ${window.renderRatingInput({
        id: "rankShelfQuickRating",
        value: initialValue,
        starsOnly: true,
      })}
      ${
        showPosition
          ? `<label class="rank-quick-position"><span>${escape(ui("Position"))}</span><input type="number" name="position" min="1" max="${escape(bucketEntries.length)}" step="1" value="${escape(currentIndex + 1)}"><span class="rank-quick-position-total">/ ${escape(bucketEntries.length)}</span></label>`
          : ""
      }
      <div class="film-quick-actions"><button type="submit">${escape(ui("Save"))}</button></div>
    </form>`;
    window.enhanceRatingInputs?.(panel);
    let slider = /** @type {HTMLElement|null} */ (
      panel.querySelector('[role="slider"]')
    );
    window.mountAnchoredPopoverEditor({
      container,
      anchor,
      panel,
      closeSelector: "[data-close-shelf-rating-popover]",
      align: "left",
      focusTarget: () => slider,
      async onSubmit(values, { close }) {
        let parsed = window.parseFilmRating(values.rating);
        if (!parsed.value) {
          close();
          return;
        }
        let targetKey = `${parsed.value}|${parsed.modifier}`;
        let rawPos = Number(values.position);
        let hasPos = showPosition && Number.isInteger(rawPos) && rawPos >= 1;
        let desiredIndex = hasPos
          ? Math.min(rawPos - 1, bucketEntries.length - 1)
          : null;
        close();
        if (targetKey !== currentKey) {
          await moveWatchedFilmToShelf(filmId, targetKey);
        } else if (desiredIndex !== null && desiredIndex !== currentIndex) {
          await reorderWatchedFilmInShelf(
            currentKey,
            filmId,
            desiredIndex,
            expandedAllShelves.has(currentKey)
              ? null
              : Math.floor(desiredIndex / PAGE_SIZE) + 1,
          );
        }
      },
    });
  }

  function scopeEntries() {
    return allEntries.filter(
      (entry) =>
        window.supabaseRankingEntryInScope(
          scopeType,
          scopeKey,
          watchedByFilmId.get(entry.film_id) || entry,
        ) &&
        window.supabaseRankingFilmEligible(
          watchedByFilmId.get(entry.film_id) || entry,
        ),
    );
  }

  function ratingBuckets() {
    let buckets = new Map();
    scopeEntries().forEach((entry) => {
      let key = window.supabaseRankingRatingKey(
        watchedByFilmId.get(entry.film_id),
      );
      if (!key) return;
      if (!buckets.has(key)) buckets.set(key, []);
      buckets.get(key).push(entry);
    });
    return buckets;
  }

  function renderUnratedCard(entry, bucketIndex) {
    let film = entry.films || {};
    let title = film.title || "Unknown film";
    return `<article class="film-card ranking-edit-card rank-unrated-card"${canEdit && !isMutating ? ' draggable="true"' : ""} data-setup-rank-film-id="${escape(entry.film_id)}" data-source-shelf-key="unrated" data-setup-rank-index="${escape(bucketIndex)}">
      ${film.poster_url ? `<img src="${escape(film.poster_url)}" alt="" class="rate-watched-poster-thumb" loading="lazy" decoding="async">` : ""}
      <a class="table-film-link" href="${escape(window.filmPageUrl(entry.film_id))}" title="${escape(title)}">${escape(title)}</a>
      ${periodType !== "year" && film.year ? `<span class="rank-card-year">${escape(film.year)}</span>` : ""}
      ${renderRatingTrigger(entry.film_id, "unrated", film.title)}
    </article>`;
  }

  function renderUnratedTray(unratedEntries) {
    if (!unratedEntries.length) return "";
    let total = unratedEntries.length;
    let pageState = shelfPaginationState("unrated", total);

    let pagedEntries = unratedEntries.slice(
      pageState.sliceStart,
      pageState.sliceEnd,
    );
    let cards = pagedEntries
      .map((entry, index) =>
        renderUnratedCard(entry, pageState.sliceStart + index),
      )
      .join("");

    let paginationHtml = renderShelfPagination("unrated", total, pageState);

    return `<div class="setup-year-category-row setup-year-shelf rank-unrated-tray is-expanded" data-shelf-key="unrated">
      <div class="setup-year-category-header setup-year-shelf-header">
        <span class="setup-year-rank-bucket-label">${escape(ui("Unrated"))} <small>(${escape(total)})</small></span>
        ${canEdit ? `<span class="setup-ranking-state is-mechanical">Drag onto a shelf or pick a rating</span>` : ""}
      </div>
      <div class="film-grid setup-year-pool-grid">${cards}</div>
      ${paginationHtml}
    </div>`;
  }

  function renderRankCard(entry, bucketIndex, shelfKey) {
    let film = entry.films || {};
    let title = film.title || "Unknown film";
    return `<article class="film-card ranking-edit-card"${canEdit && !isMutating ? ' draggable="true"' : ""} data-setup-rank-film-id="${escape(entry.film_id)}" data-source-shelf-key="${escape(shelfKey)}" data-setup-rank-index="${escape(bucketIndex)}">
      ${film.poster_url ? `<img src="${escape(film.poster_url)}" alt="" class="rate-watched-poster-thumb" loading="lazy" decoding="async">` : ""}
      <a class="table-film-link" href="${escape(window.filmPageUrl(entry.film_id))}" title="${escape(title)}">${escape(title)}</a>
      ${periodType !== "year" && film.year ? `<span class="rank-card-year">${escape(film.year)}</span>` : ""}
      ${renderRatingTrigger(entry.film_id, shelfKey, film.title)}
    </article>`;
  }

  function renderRatingBucket(key, bucketEntries) {
    let watched = watchedByFilmId.get(bucketEntries[0].film_id);
    let label =
      key === "unrated"
        ? ui("Unrated")
        : watched?.rating
          ? window.renderFilmRating(watched)
          : formatRatingKey(key);
    let isSingle = bucketEntries.length === 1;
    let singleEntry = isSingle ? bucketEntries[0] : null;
    let reviewed = isSingle
      ? true
      : bucketEntries.every((entry) => entry.rank_confirmed !== false);
    let stateText = isSingle
      ? singleEntry.position
        ? "Settled"
        : "No comparison needed"
      : reviewed
        ? "Reviewed"
        : "Mechanical order";
    let isExpanded = expandedRatingBucket === key;
    let actionLabel = isExpanded ? "Collapse" : isSingle ? "Show" : "Reorder";
    let singleSummaryHtml =
      isSingle && !isExpanded
        ? `<a class="setup-year-section-empty"${canEdit && !isMutating ? ' draggable="true"' : ""} data-setup-rank-film-id="${escape(singleEntry.film_id)}" data-source-shelf-key="${escape(key)}" data-setup-rank-index="0" href="${escape(window.filmPageUrl(singleEntry.film_id))}">${escape(singleEntry.films?.title || "")}${periodType !== "year" && singleEntry.films?.year ? ` (${escape(singleEntry.films.year)})` : ""}</a>`
        : "";
    let header = `<div class="setup-year-category-header setup-year-shelf-header">
      <button type="button" class="setup-year-shelf-toggle" data-setup-rank-bucket-toggle="${escape(key)}" aria-expanded="${isExpanded}">
        <span class="setup-year-shelf-chevron">${isExpanded ? "▼" : "▶"}</span>
        <span class="setup-year-rank-bucket-label">${escape(label)} <small>(${escape(bucketEntries.length)})</small></span>
      </button>
      <span class="setup-ranking-state ${reviewed ? "is-reviewed" : "is-mechanical"}">${escape(stateText)}</span>
      ${canEdit || isSingle ? `<button type="button" class="sort-order-button" data-setup-rank-bucket-toggle="${escape(key)}">${escape(actionLabel)}</button>` : ""}
      ${isSingle && canEdit && !singleEntry.position ? `<button type="button" class="sort-order-button" data-setup-rank-confirm="${escape(key)}">Place film</button>` : ""}
      ${singleSummaryHtml}
    </div>`;
    let rowClasses = `setup-year-category-row setup-year-shelf${isSingle ? " is-settled" : ""}${isExpanded ? " is-expanded" : ""}`;
    if (!isExpanded)
      return `<div class="${rowClasses}" data-shelf-key="${escape(key)}" data-shelf-drop-target="${escape(key)}">${header}</div>`;

    let total = bucketEntries.length;
    let pageState = shelfPaginationState(key, total);

    let pagedEntries = bucketEntries.slice(
      pageState.sliceStart,
      pageState.sliceEnd,
    );
    let cards = pagedEntries
      .map((entry, index) =>
        renderRankCard(entry, pageState.sliceStart + index, key),
      )
      .join("");

    let paginationHtml = renderShelfPagination(key, total, pageState);
    let actionsHtml = isSingle
      ? ""
      : `<div class="setup-ranking-actions">${canEdit ? `<button type="button" class="button-link" data-setup-rank-confirm="${escape(key)}">Keep this order</button>` : ""}<a class="button-link" href="ranking-review.html?type=${escape(scopeType)}&amp;key=${escape(scopeKey)}">Compare two at a time</a></div>`;

    return `<div class="${rowClasses}" data-shelf-key="${escape(key)}" data-shelf-drop-target="${escape(key)}">
      ${header}
      <div class="film-grid setup-year-pool-grid">${cards}</div>
      ${paginationHtml}
      ${actionsHtml}
    </div>`;
  }

  function rankingSection() {
    let buckets = ratingBuckets();
    let titleLabel = periodLabel();
    if (!buckets.size) {
      let rateLink =
        periodType === "year"
          ? `rate-watched.html?year=${escape(scopeKey)}`
          : "rate-watched.html";
      let rateText =
        periodType === "year" ? "Rate this year" : "Rate watched films";
      return `<div class="setup-year-section-empty"><p>No watched films yet for ${escape(titleLabel)}.</p><a class="button-link" href="${rateLink}">${escape(rateText)}</a></div>`;
    }
    let unratedEntries = buckets.get("unrated") || [];
    let ratedKeys = [...buckets.keys()]
      .filter((key) => key !== "unrated")
      .sort(
        (left, right) =>
          window.supabaseRankingRatingSortValueFromKey(right) -
          window.supabaseRankingRatingSortValueFromKey(left),
      );
    if (
      expandedRatingBucket === undefined ||
      (expandedRatingBucket !== null && !buckets.has(expandedRatingBucket))
    ) {
      expandedRatingBucket =
        ratedKeys.find((key) => buckets.get(key).length > 1) || null;
    }
    let unratedHtml = renderUnratedTray(unratedEntries);
    let sections = ratedKeys
      .map((key) => renderRatingBucket(key, buckets.get(key)))
      .join("");
    let noRatedYetHtml =
      !ratedKeys.length && unratedEntries.length
        ? `<p class="setup-year-section-empty">Pick a rating on a film above to start its shelf.</p>`
        : "";
    let multiFilmGroups = ratedKeys
      .map((key) => buckets.get(key))
      .filter((group) => group.length > 1);
    let heatComplete =
      !unratedEntries.length &&
      ratedKeys.length > 0 &&
      multiFilmGroups.every((group) =>
        group.every((entry) => entry.rank_confirmed !== false),
      );

    let footerHtml = heatComplete
      ? `<span>${periodType === "alltime" ? "All-time ranking complete" : "Selected order reviewed"}</span><a class="button-link" href="merge.html?mode=watched">Merge ordered groups →</a>`
      : ratedKeys.length
        ? `<a class="button-link" href="ranking-review.html?type=${escape(scopeType)}&amp;key=${escape(scopeKey)}">Compare two at a time</a>`
        : "";

    let statusText = statusMessage
      ? `<p role="status" class="setup-year-status">${escape(statusMessage)}</p>`
      : '<p role="status" class="setup-year-status" style="display:none;"></p>';

    return `<p class="setup-year-section-empty">Drag films within a shelf to order them, or drag onto another shelf (or change a card’s rating) to move them. Every period uses this same saved order.</p>
      ${statusText}
      <div class="setup-year-category-list">${unratedHtml}${sections}${noRatedYetHtml}</div>
      ${footerHtml ? `<div class="setup-ranking-footer">${footerHtml}</div>` : ""}`;
  }

  async function moveWatchedFilmToShelf(filmId, targetKey, targetIndex = null) {
    let parsed = parseRatingKey(targetKey);
    if (!parsed.value || !canEdit || isMutating) return;
    let watchedRow = watchedByFilmId.get(filmId);
    let sourceKey = window.supabaseRankingRatingKey(watchedRow);
    if (!watchedRow || sourceKey === targetKey) return;
    let filmTitle = watchedRow.films?.title || "Film";

    isMutating = true;
    statusMessage = `Saving ${filmTitle}…`;
    render();
    try {
      await window.setSupabaseWatchedRating(
        watchedRow.id || filmId,
        parsed.value,
        parsed.modifier,
      );
      let workspace = window.getSupabaseWorkspace();
      watchedByFilmId = new Map(
        (workspace?.watched || []).map((row) => [row.film_id, row]),
      );
      let loaded = await window.loadSupabaseRanking(scopeKey, scopeType);
      allEntries = loaded.entries;

      if (targetIndex !== null) {
        let bucketEntries = [...(ratingBuckets().get(targetKey) || [])];
        let fromIndex = bucketEntries.findIndex(
          (entry) => entry.film_id === filmId,
        );
        if (fromIndex >= 0 && bucketEntries.length > 1) {
          let insertIndex = Math.min(
            Math.max(0, targetIndex),
            bucketEntries.length - 1,
          );
          let [moved] = bucketEntries.splice(fromIndex, 1);
          bucketEntries.splice(insertIndex, 0, moved);
          await window.saveWatchedOrdering(
            targetKey,
            [...new Set(bucketEntries.map((row) => row.films?.year || 0))],
            bucketEntries,
          );
          let refreshedWorkspace = window.getSupabaseWorkspace();
          watchedByFilmId = new Map(
            (refreshedWorkspace?.watched || []).map((row) => [
              row.film_id,
              row,
            ]),
          );
          let reloaded = await window.loadSupabaseRanking(scopeKey, scopeType);
          allEntries = reloaded.entries;
          shelfPages.set(targetKey, Math.floor(insertIndex / PAGE_SIZE) + 1);
        }
      }

      let updatedTargetBucket = ratingBuckets().get(targetKey) || [];
      if (updatedTargetBucket.length > 1) {
        expandedRatingBucket = targetKey;
      }
      statusMessage =
        sourceKey === "unrated"
          ? `Rated ${filmTitle} ${formatRatingKey(targetKey)}.`
          : `Moved ${filmTitle} to ${formatRatingKey(targetKey)}.`;
    } catch (error) {
      statusMessage = `Could not update rating: ${error.message || error}`;
      alert(error.message || String(error));
    } finally {
      isMutating = false;
      render();
    }
  }

  // --- Watchlist and Rewatchlist helpers ---

  function watchlistBelongsToScope(row) {
    let filmYear = window.watchlistOrderYear
      ? window.watchlistOrderYear(row)
      : row.films?.year || 0;
    if (periodType === "alltime") return true;
    if (periodType === "year") return filmYear === Number(scopeKey);
    if (periodType === "decade")
      return window.getDecadeKey(filmYear) === scopeKey;
    return window.getCenturyKey(filmYear) === scopeKey;
  }

  function watchlistShelves() {
    let tiers = window.watchlistExactTiers ? window.watchlistExactTiers() : [];
    return tiers.flatMap((tier) => {
      if (tierFilter && tierFilter !== tier) return [];
      let tierRows = window.supabaseWatchlistTierItemsInOrder
        ? window.supabaseWatchlistTierItemsInOrder(tier)
        : [];
      let items = tierRows.filter(watchlistBelongsToScope);
      if (!items.length) return [];
      let yearShelves = window.watchlistOrderingShelves
        ? window.watchlistOrderingShelves(tier)
        : [];
      let yearShelfMap = new Map(yearShelves.map((s) => [s.year, s]));
      let distinctYears = [
        ...new Set(items.map((r) => window.watchlistOrderYear(r))),
      ];
      let blocks = window.watchlistOrderingBlocks
        ? window.watchlistOrderingBlocks(tier)
        : [];
      let isMultiYear = periodType !== "year" && distinctYears.length > 1;
      let confirmed = !isMultiYear
        ? items.length === 1 ||
          distinctYears.every((y) => yearShelfMap.get(y)?.confirmed)
        : blocks.some((b) => distinctYears.every((y) => b.years.includes(y)));
      return [{ tier, items, confirmed, isMultiYear, distinctYears }];
    });
  }

  function rewatchBelongsToScope(row) {
    let filmYear = window.rewatchOrderYear
      ? window.rewatchOrderYear(row)
      : row.films?.year || 0;
    if (periodType === "alltime") return true;
    if (periodType === "year") return filmYear === Number(scopeKey);
    if (periodType === "decade")
      return window.getDecadeKey(filmYear) === scopeKey;
    return window.getCenturyKey(filmYear) === scopeKey;
  }

  function rewatchShelves() {
    let tiers = window.watchlistExactTiers ? window.watchlistExactTiers() : [];
    return tiers.flatMap((tier) => {
      if (tierFilter && tierFilter !== tier) return [];
      let tierRows = window.supabaseRewatchTierItemsInOrder
        ? window.supabaseRewatchTierItemsInOrder(tier)
        : [];
      let items = tierRows.filter(rewatchBelongsToScope);
      if (!items.length) return [];
      let yearShelves = window.rewatchOrderingShelves
        ? window.rewatchOrderingShelves(tier)
        : [];
      let yearShelfMap = new Map(yearShelves.map((s) => [s.year, s]));
      let distinctYears = [
        ...new Set(items.map((r) => window.rewatchOrderYear(r))),
      ];
      let blocks = window.rewatchOrderingBlocks
        ? window.rewatchOrderingBlocks(tier)
        : [];
      let isMultiYear = periodType !== "year" && distinctYears.length > 1;
      let confirmed = !isMultiYear
        ? items.length === 1 ||
          distinctYears.every((y) => yearShelfMap.get(y)?.confirmed)
        : blocks.some((b) => distinctYears.every((y) => b.years.includes(y)));
      return [{ tier, items, confirmed, isMultiYear, distinctYears }];
    });
  }

  function activeTierShelves() {
    return category === "rewatchlist" ? rewatchShelves() : watchlistShelves();
  }

  function watchlistShelfItems(shelf) {
    return drafts.get(shelf.tier) || shelf.items;
  }

  function renderWatchlistCard(row, index, tier, total) {
    let film = row.films || {};
    let orderYearFn =
      category === "rewatchlist"
        ? window.rewatchOrderYear
        : window.watchlistOrderYear;
    let filmYear = orderYearFn ? orderYearFn(row) : film.year || 0;
    let allowReorder = canEdit && !isMutating;
    return `<article class="film-card ranking-edit-card"${allowReorder ? ' draggable="true"' : ""} data-setup-rank-film-id="${escape(row.film_id)}" data-watchlist-year-film="${escape(row.film_id)}" data-setup-rank-index="${escape(index)}">
      ${film.poster_url ? `<img src="${escape(film.poster_url)}" alt="" class="rate-watched-poster-thumb" loading="lazy" decoding="async">` : ""}
      <span class="film-rank">${index + 1}</span>
      <a class="table-film-link" href="${escape(window.filmPageUrl(row.film_id))}" title="${escape(film.title || "Unknown film")}">${escape(film.title || "Unknown film")}</a>
      ${periodType !== "year" && filmYear ? `<span class="rank-card-year">${escape(filmYear)}</span>` : ""}
      ${
        allowReorder
          ? `<div class="watchlist-year-order-actions">
        <button type="button" class="sort-order-button" data-watchlist-year-move="-1" aria-label="Move ${escape(film.title || "film")} up"${isMutating || index === 0 ? " disabled" : ""}>↑</button>
        <button type="button" class="sort-order-button" data-watchlist-year-move="1" aria-label="Move ${escape(film.title || "film")} down"${isMutating || index === total - 1 ? " disabled" : ""}>↓</button>
      </div>`
          : ""
      }
    </article>`;
  }

  function renderWatchlistShelf(shelf) {
    let items = watchlistShelfItems(shelf);
    let count = items.length;
    let isSingle = count === 1;
    let singleFilm = isSingle ? items[0] : null;
    let badgeHtml = window.renderWatchlistTierBadge
      ? window.renderWatchlistTierBadge(shelf.tier, { escape })
      : `Tier ${escape(shelf.tier)}`;
    let isExpanded = expandedWatchlistShelf === shelf.tier;
    let hasSinglePosition = isSingle
      ? category === "rewatchlist"
        ? singleFilm?.rewatch_position != null &&
          singleFilm.rewatch_position !== ""
        : Boolean(singleFilm?.position)
      : false;
    let reviewed = isSingle
      ? hasSinglePosition
      : shelf.confirmed && !drafts.has(shelf.tier);
    let stateLabel = isSingle
      ? hasSinglePosition
        ? "Settled"
        : "Unranked"
      : drafts.has(shelf.tier)
        ? "Unsaved order"
        : shelf.confirmed
          ? periodType === "year"
            ? "Year order ready"
            : "Order confirmed"
          : periodType === "year"
            ? "Awaiting year ordering"
            : "Awaiting order";
    let stateClass = reviewed ? "is-reviewed" : "is-mechanical";
    let actionLabel = isExpanded ? "Collapse" : isSingle ? "Show" : "Reorder";
    let singleSummaryHtml =
      isSingle && !isExpanded
        ? `<a class="setup-year-section-empty" href="${escape(window.filmPageUrl(singleFilm.film_id))}">${escape(singleFilm.films?.title || "")}${periodType !== "year" && singleFilm.films?.year ? ` (${escape(singleFilm.films.year)})` : ""}</a>`
        : "";

    let header = `<div class="setup-year-category-header setup-year-shelf-header">
      <button type="button" class="setup-year-shelf-toggle" data-setup-rank-bucket-toggle="${escape(shelf.tier)}" aria-expanded="${isExpanded}">
        <span class="setup-year-shelf-chevron">${isExpanded ? "▼" : "▶"}</span>
        <span class="setup-year-rank-bucket-label">${badgeHtml} <small>(${escape(count)})</small></span>
      </button>
      <span class="setup-ranking-state ${stateClass}">${escape(stateLabel)}</span>
      ${canEdit || isSingle ? `<button type="button" class="sort-order-button" data-setup-rank-bucket-toggle="${escape(shelf.tier)}">${escape(actionLabel)}</button>` : ""}
      ${isSingle && !hasSinglePosition && canEdit ? `<button type="button" class="sort-order-button" data-watchlist-year-confirm="${escape(shelf.tier)}"${isMutating ? " disabled" : ""}>${isMutating ? "Saving…" : "Confirm position"}</button>` : ""}
      ${singleSummaryHtml}
    </div>`;

    let rowClasses = `setup-year-category-row setup-year-shelf${isSingle ? " is-settled" : ""}${isExpanded ? " is-expanded" : ""}`;
    if (!isExpanded) {
      return `<div class="${rowClasses}" data-watchlist-year-tier="${escape(shelf.tier)}">${header}</div>`;
    }

    let pageState = shelfPaginationState(shelf.tier, count);

    let pagedItems = items.slice(pageState.sliceStart, pageState.sliceEnd);
    let cards = pagedItems
      .map((row, index) =>
        renderWatchlistCard(
          row,
          pageState.sliceStart + index,
          shelf.tier,
          count,
        ),
      )
      .join("");

    let paginationHtml = renderShelfPagination(shelf.tier, count, pageState);

    let mergeHref = `merge.html?mode=${category}&amp;tier=${encodeURIComponent(shelf.tier)}${periodType === "decade" ? `&amp;decade=${encodeURIComponent(scopeKey)}` : ""}`;
    let actionsHtml;
    if (isSingle) {
      actionsHtml = "";
    } else if (periodType === "year") {
      actionsHtml = `
        ${canEdit ? `<button type="button" class="button-link" data-watchlist-year-confirm="${escape(shelf.tier)}"${isMutating ? " disabled" : ""}>${isMutating ? "Saving…" : "Keep this order"}</button>` : ""}
        <a class="button-link" href="${mergeHref}">Merge ordered groups</a>
      `;
    } else {
      let viewHref = `${window.periodPageUrl(periodType, scopeKey)}&amp;view=${category === "rewatchlist" ? "rewatch" : "watchlist"}`;
      actionsHtml = `
        ${canEdit ? `<button type="button" class="button-link" data-watchlist-year-confirm="${escape(shelf.tier)}"${isMutating ? " disabled" : ""}>${isMutating ? "Saving…" : "Keep this order"}</button>` : ""}
        ${shelf.confirmed ? `<a class="button-link" href="${escape(viewHref)}">View ${escape(periodLabel())}</a>` : ""}
        <a class="button-link" href="${mergeHref}">Merge ordered groups</a>
      `;
    }

    return `<div class="${rowClasses}" data-watchlist-year-tier="${escape(shelf.tier)}" data-shelf-key="${escape(shelf.tier)}">
      ${header}
      <div class="film-grid setup-year-pool-grid watchlist-year-order-list">${cards}</div>
      ${paginationHtml}
      ${actionsHtml ? `<div class="setup-ranking-actions">${actionsHtml}</div>` : ""}
    </div>`;
  }

  function watchlistRankingSection() {
    let shelves = activeTierShelves();
    let titleLabel = periodLabel();
    if (!shelves.length) {
      return `<div class="setup-year-section-empty"><p>No tiered ${category} films yet for ${escape(titleLabel)}.</p>${category === "watchlist" ? '<a class="button-link" href="tier-watchlist.html">Tier your watchlist</a>' : ""}</div>`;
    }
    if (expandedWatchlistShelf === undefined) {
      expandedWatchlistShelf =
        tierFilter || shelves.find((s) => s.items.length > 1)?.tier || null;
    }
    let sections = shelves.map((shelf) => renderWatchlistShelf(shelf)).join("");
    let multiFilmGroups = shelves.filter((s) => s.items.length > 1);
    let ready =
      multiFilmGroups.length === 0 ||
      multiFilmGroups.every((s) => s.confirmed && !drafts.has(s.tier));
    let statusText = statusMessage
      ? `<p role="status" class="setup-year-status">${escape(statusMessage)}</p>`
      : '<p role="status" class="setup-year-status" style="display:none;"></p>';

    let instructions =
      periodType === "year"
        ? "Drag films within the same exact tier, or use Move up and Move down. Confirm each shelf before merging with other years."
        : "Drag films within the same exact tier, or use Move up and Move down. Confirm this shelf to save the order, or merge groups pairwise.";

    let mergeUrl = `merge.html?mode=${category}${periodType === "decade" ? `&amp;decade=${encodeURIComponent(scopeKey)}` : ""}${tierFilter ? `&amp;tier=${encodeURIComponent(tierFilter)}` : ""}`;

    let footerHtml;
    if (periodType === "year") {
      let readyLabel = "Year order ready";
      footerHtml = ready
        ? `<span>${escape(readyLabel)}</span><a class="button-link" href="${mergeUrl}">Merge ${category} groups →</a>`
        : `<a class="button-link" href="${mergeUrl}">Merge available groups</a>`;
    } else {
      let readyLabel = `${titleLabel} order complete`;
      let viewUrl = `${window.periodPageUrl(periodType, scopeKey)}&amp;view=${category === "rewatchlist" ? "rewatch" : "watchlist"}`;
      footerHtml = ready
        ? `<span>${escape(readyLabel)}</span><a class="button-link" href="${viewUrl}">View ${escape(titleLabel)} ${category}</a><a class="button-link" href="${mergeUrl}">Merge groups</a>`
        : `<a class="button-link" href="${mergeUrl}">Merge ${escape(titleLabel)} groups →</a>`;
    }

    return `<p class="setup-year-section-empty">${instructions}</p>
      ${statusText}
      <div class="setup-year-category-list">${sections}</div>
      <div class="setup-ranking-footer">${footerHtml}</div>`;
  }

  function moveTierFilm(tier, filmId, targetIndex) {
    let shelf = activeTierShelves().find((s) => s.tier === tier);
    if (!shelf) return;
    let rows = [...(drafts.get(tier) || shelf.items)];
    let index = rows.findIndex((row) => row.film_id === filmId);
    if (index < 0 || targetIndex < 0 || targetIndex >= rows.length) return;
    rows.splice(targetIndex, 0, rows.splice(index, 1)[0]);
    drafts.set(tier, rows);
    let newPage = Math.floor(targetIndex / PAGE_SIZE) + 1;
    shelfPages.set(tier, newPage);
    statusMessage = "Order changed. Confirm this shelf to save it.";
    render();
  }

  async function confirmTierShelf(tier) {
    let shelf = activeTierShelves().find((s) => s.tier === tier);
    if (!shelf) return;
    let rows = drafts.get(tier) || shelf.items;
    let orderYearFn =
      category === "rewatchlist"
        ? window.rewatchOrderYear
        : window.watchlistOrderYear;
    let distinctYears =
      shelf.distinctYears ||
      [...new Set(rows.map((r) => orderYearFn(r)))].sort((a, b) => a - b);
    isMutating = true;
    statusMessage = "Saving order…";
    render();
    try {
      if (category === "rewatchlist") {
        await window.saveRewatchOrdering(tier, distinctYears, rows);
      } else {
        await window.saveWatchlistOrdering(tier, distinctYears, rows);
      }
      drafts.delete(tier);
      statusMessage = `Tier ${tier} order saved.`;
    } catch (error) {
      statusMessage = `Could not save: ${error.message || error}. Your draft is preserved; reload if the ${category} changed elsewhere.`;
      alert(error.message || String(error));
    } finally {
      isMutating = false;
      render();
    }
  }

  function render() {
    let finishRankYear = window.startOskarsPerformance?.("rankYear:render");
    let finishWatchlistYear = window.startOskarsPerformance?.(
      "watchlistYear:render",
    );
    let titleLabel = periodLabel();

    document.title =
      category === "watched"
        ? `Rank ${titleLabel} · The Oskars`
        : category === "watchlist"
          ? `Order ${titleLabel} watchlist · The Oskars`
          : `Order ${titleLabel} rewatchlist · The Oskars`;

    let scopeNoun =
      periodType === "year"
        ? "year"
        : periodType === "decade"
          ? "decade"
          : periodType === "century"
            ? "century"
            : "all-time";
    let eyebrow =
      category === "watched"
        ? `Watched ${scopeNoun} ranking`
        : category === "watchlist"
          ? `Watchlist ${scopeNoun} ranking`
          : `Rewatchlist ${scopeNoun} ranking`;
    let h1Text =
      category === "watched"
        ? escape(titleLabel)
        : category === "watchlist"
          ? `Order ${escape(titleLabel)} watchlist`
          : `Order ${escape(titleLabel)} rewatchlist`;
    let descText =
      category === "watched"
        ? "Rate unrated films, move films between shelves, or order films within the same exact rating."
        : "Arrange films only against others with the same exact tier.";

    let viewUrl =
      category === "watched"
        ? `${window.periodPageUrl(periodType, scopeKey)}&view=films&order=rank`
        : category === "watchlist"
          ? `${window.periodPageUrl(periodType, scopeKey)}&view=watchlist`
          : `${window.periodPageUrl(periodType, scopeKey)}&view=rewatch`;

    let actionsHtml =
      category === "watched"
        ? `<a class="button-link" href="rankings.html?category=watched">Rankings</a><a class="button-link" href="${escape(viewUrl)}">View ${escape(titleLabel)}</a><a class="button-link" href="build.html">Build your Oskars</a>`
        : category === "watchlist"
          ? `<a class="button-link" href="rankings.html?category=watchlist">Rankings</a><a class="button-link" href="${escape(viewUrl)}">View ${escape(titleLabel)}</a><a class="button-link" href="merge.html?mode=watchlist${periodType === "decade" ? `&amp;decade=${encodeURIComponent(scopeKey)}` : ""}${tierFilter ? `&amp;tier=${encodeURIComponent(tierFilter)}` : ""}">Merge ordered groups</a>`
          : `<a class="button-link" href="rankings.html?category=rewatchlist">Rankings</a><a class="button-link" href="${escape(viewUrl)}">View ${escape(titleLabel)}</a><a class="button-link" href="merge.html?mode=rewatchlist${periodType === "decade" ? `&amp;decade=${encodeURIComponent(scopeKey)}` : ""}${tierFilter ? `&amp;tier=${encodeURIComponent(tierFilter)}` : ""}">Merge ordered groups</a>`;

    let breadcrumbsHtml = window.renderBreadcrumbs
      ? window.renderBreadcrumbs([
          { label: "Rankings", href: `rankings.html?category=${category}` },
          {
            label: categories[category],
            href: `rankings.html?category=${category}`,
          },
          { label: titleLabel },
        ])
      : "";

    let neighborNavHtml = renderPeriodNeighborNavigation();

    let header = window.renderDetailHeader({
      mainHtml: `${breadcrumbsHtml}<span class="eyebrow">${escape(eyebrow)}</span><h1>${h1Text}</h1><div class="period-heading-meta"><p>${escape(descText)}</p>${neighborNavHtml}</div>`,
      actionsHtml,
    });

    let watchedUrl = window.periodRankingPageUrl(
      periodType,
      scopeKey,
      "watched",
      tierFilter,
    );
    let watchlistUrl = window.periodRankingPageUrl(
      periodType,
      scopeKey,
      "watchlist",
      tierFilter,
    );
    let rewatchlistUrl = window.periodRankingPageUrl(
      periodType,
      scopeKey,
      "rewatchlist",
      tierFilter,
    );

    let categorySwitcher = `<nav class="period-edit-controls" aria-label="Ranking category">
      <a class="sort-order-button${category === "watched" ? " active" : ""}" href="${escape(watchedUrl)}" data-ranking-category="watched"${category === "watched" ? ' aria-current="page"' : ""}>Watched</a>
      <a class="sort-order-button${category === "watchlist" ? " active" : ""}" href="${escape(watchlistUrl)}" data-ranking-category="watchlist"${category === "watchlist" ? ' aria-current="page"' : ""}>Watchlist</a>
      <a class="sort-order-button${category === "rewatchlist" ? " active" : ""}" href="${escape(rewatchlistUrl)}" data-ranking-category="rewatchlist"${category === "rewatchlist" ? ' aria-current="page"' : ""}>Rewatchlist</a>
    </nav>`;

    let bodyHtml =
      category === "watched" ? rankingSection() : watchlistRankingSection();

    container.innerHTML = `${header}${categorySwitcher}<section class="setup-year-section"><h2>Ranking shelves</h2>${bodyHtml}</section>`;

    finishRankYear?.(`${scopeKey} · ${scopeEntries().length} films`);
    finishWatchlistYear?.(
      `${scopeKey} · ${activeTierShelves().reduce((sum, s) => sum + s.items.length, 0)} films`,
    );
  }

  async function navigateToPeriod(targetType, targetKey, href) {
    if (!targetKey || isMutating) return;
    if (drafts.size > 0) {
      for (let tier of [...drafts.keys()]) {
        await confirmTierShelf(tier);
      }
    }
    if (href) {
      history.pushState?.({}, "", href);
    }
    let nextScope = parseRankingScope();
    if (nextScope.valid && nextScope.scopeKey === targetKey) {
      scopeType = nextScope.scopeType;
      periodType = nextScope.periodType;
      scopeKey = nextScope.scopeKey;
      valid = nextScope.valid;
    } else {
      periodType = targetType;
      scopeKey = targetKey;
      scopeType = window.normalizeSupabaseRankingReviewScopeType
        ? window.normalizeSupabaseRankingReviewScopeType(targetType)
        : targetType === "decade"
          ? "decades"
          : targetType === "century"
            ? "centuries"
            : targetType === "alltime"
              ? "allTime"
              : "years";
      valid = true;
    }
    tierFilter = window.pageQueryParam?.("tier") || "";
    expandedRatingBucket = undefined;
    expandedWatchlistShelf = undefined;
    shelfPages.clear();
    expandedAllShelves.clear();
    await initCategory();
    render();
    window.scrollTo?.({ top: 0, behavior: "auto" });
  }

  container.addEventListener("click", async (event) => {
    let periodLink = event.target.closest("[data-ranking-period]");
    if (
      periodLink &&
      !event.metaKey &&
      !event.ctrlKey &&
      !event.shiftKey &&
      !event.altKey
    ) {
      if (isMutating) return;
      event.preventDefault?.();
      let targetKey = periodLink.dataset.rankingPeriod;
      let targetType = periodLink.dataset.rankingPeriodType || "year";
      let targetHref =
        periodLink.href ||
        window.periodRankingPageUrl(
          targetType,
          targetKey,
          category,
          tierFilter,
        );
      await navigateToPeriod(targetType, targetKey, targetHref);
      return;
    }

    let categoryLink = event.target.closest("[data-ranking-category]");
    if (
      categoryLink &&
      !event.metaKey &&
      !event.ctrlKey &&
      !event.shiftKey &&
      !event.altKey
    ) {
      event.preventDefault();
      if (drafts.size > 0) {
        for (let tier of [...drafts.keys()]) {
          await confirmTierShelf(tier);
        }
      }
      history.pushState({}, "", categoryLink.href);
      category = categoryLink.dataset.rankingCategory;
      shelfPages.clear();
      expandedAllShelves.clear();
      await initCategory();
      render();
      container.querySelector(`[data-ranking-category="${category}"]`)?.focus();
      return;
    }

    let showAllToggle = event.target.closest("[data-shelf-show-all-toggle]");
    if (showAllToggle) {
      let shelfKey = showAllToggle.dataset.shelfShowAllToggle;
      if (shelfKey) {
        if (expandedAllShelves.has(shelfKey))
          expandedAllShelves.delete(shelfKey);
        else expandedAllShelves.add(shelfKey);
        render();
      }
      return;
    }

    let pageButton = event.target.closest("[data-shelf-page-target]");
    if (pageButton) {
      let shelf = pageButton.closest("[data-shelf-key]");
      let shelfKey = shelf?.dataset.shelfKey;
      let targetPage = Number(pageButton.dataset.shelfPageTarget);
      if (shelfKey && targetPage >= 1) {
        shelfPages.set(shelfKey, targetPage);
        render();
      }
      return;
    }

    let toggle = event.target.closest("[data-setup-rank-bucket-toggle]");
    if (toggle) {
      if (!canEdit || isMutating) return;
      let key = toggle.dataset.setupRankBucketToggle;
      if (category === "watched") {
        expandedRatingBucket = expandedRatingBucket === key ? null : key;
      } else {
        expandedWatchlistShelf = expandedWatchlistShelf === key ? null : key;
      }
      render();
      return;
    }

    // Watchlist and Rewatchlist accessible move buttons
    let moveButton = event.target.closest("[data-watchlist-year-move]");
    if (
      moveButton &&
      (category === "watchlist" || category === "rewatchlist")
    ) {
      if (!canEdit || isMutating) return;
      let card = moveButton.closest("[data-watchlist-year-film]");
      let shelf = moveButton.closest("[data-watchlist-year-tier]");
      if (!card || !shelf) return;
      let tier = shelf.dataset.watchlistYearTier;
      let index = Number(card.dataset.setupRankIndex);
      let delta = Number(moveButton.dataset.watchlistYearMove);
      moveTierFilm(tier, card.dataset.watchlistYearFilm, index + delta);
      container
        .querySelector(
          `[data-watchlist-year-film="${card.dataset.watchlistYearFilm}"] button:not(:disabled)`,
        )
        ?.focus();
      return;
    }

    // Watchlist and Rewatchlist confirm
    let watchlistConfirm = event.target.closest(
      "[data-watchlist-year-confirm]",
    );
    if (
      watchlistConfirm &&
      (category === "watchlist" || category === "rewatchlist")
    ) {
      if (!canEdit || isMutating) return;
      let tier =
        watchlistConfirm.dataset.watchlistYearConfirm ||
        watchlistConfirm.closest("[data-watchlist-year-tier]")?.dataset
          .watchlistYearTier;
      await confirmTierShelf(tier);
      return;
    }

    // Watched confirm
    let ratingTrigger = event.target.closest("[data-shelf-rating-trigger]");
    if (ratingTrigger && category === "watched") {
      if (!canEdit || isMutating || ratingTrigger.disabled) return;
      openShelfRatingPopover(
        ratingTrigger,
        ratingTrigger.dataset.filmId,
        ratingTrigger.dataset.currentRatingKey || "unrated",
      );
      return;
    }

    let confirm = event.target.closest("[data-setup-rank-confirm]");
    if (confirm && category === "watched") {
      if (!canEdit || confirm.disabled || isMutating) return;
      confirm.disabled = true;
      isMutating = true;
      try {
        let key = confirm.dataset.setupRankConfirm;
        let bucketEntries = ratingBuckets().get(key) || [];
        await window.resolveSupabaseYearRankingBucket(
          rankingId,
          scopeKey,
          bucketEntries,
          scopeType,
        );
        let loaded = await window.loadSupabaseRanking(scopeKey, scopeType);
        allEntries = loaded.entries;
        render();
      } catch (error) {
        confirm.disabled = false;
        alert(error.message || String(error));
      } finally {
        isMutating = false;
      }
      return;
    }
  });

  async function reorderWatchedFilmInShelf(
    shelfKey,
    filmId,
    targetIndex,
    targetPage = null,
  ) {
    let bucketEntries = [...(ratingBuckets().get(shelfKey) || [])];
    let fromIndex = bucketEntries.findIndex(
      (entry) => entry.film_id === filmId,
    );
    let clampedTarget = Math.min(
      Math.max(0, targetIndex),
      bucketEntries.length - 1,
    );
    if (fromIndex < 0 || clampedTarget < 0 || fromIndex === clampedTarget)
      return;
    isMutating = true;
    let [moved] = bucketEntries.splice(fromIndex, 1);
    bucketEntries.splice(clampedTarget, 0, moved);
    try {
      await window.saveWatchedOrdering(
        shelfKey,
        [...new Set(bucketEntries.map((row) => row.films?.year || 0))],
        bucketEntries,
      );
      let loaded = await window.loadSupabaseRanking(scopeKey, scopeType);
      allEntries = loaded.entries;
      if (targetPage !== null && !expandedAllShelves.has(shelfKey))
        shelfPages.set(shelfKey, targetPage);
      render();
    } catch (error) {
      alert(error.message || String(error));
    } finally {
      isMutating = false;
    }
  }

  function clearDragHighlights() {
    container
      .querySelectorAll?.(".drop-target, .is-shelf-drop-target")
      .forEach((el) => {
        el.classList.remove("drop-target", "is-shelf-drop-target");
      });
  }

  container.addEventListener("dragstart", (event) => {
    if (!canEdit || isMutating) {
      event.preventDefault();
      return;
    }
    let card = event.target.closest("[data-setup-rank-film-id]");
    if (!card) return;
    let shelf = card.closest("[data-watchlist-year-tier]");
    let sourceShelf = card.closest("[data-shelf-key]");
    dragPayload = {
      filmId: card.dataset.setupRankFilmId,
      tier: shelf?.dataset.watchlistYearTier,
      sourceKey:
        card.dataset.sourceShelfKey || sourceShelf?.dataset.shelfKey || "",
      index: Number(card.dataset.setupRankIndex),
    };
    event.dataTransfer.effectAllowed = "move";
    event.dataTransfer.setData("text/plain", dragPayload.filmId);
    card.classList.add("dragging");
    container.classList?.add("is-dragging-film");
  });

  container.addEventListener("dragend", (event) => {
    event.target
      .closest("[data-setup-rank-film-id]")
      ?.classList.remove("dragging");
    container.classList?.remove("is-dragging-film");
    clearDragHighlights();
    dragPayload = null;
  });

  container.addEventListener("dragover", (event) => {
    if (!canEdit || isMutating || !dragPayload) return;
    if (category === "watchlist" || category === "rewatchlist") {
      let pageBtn = event.target.closest("[data-shelf-page-target]");
      if (pageBtn && !pageBtn.disabled) {
        let shelf = pageBtn.closest("[data-watchlist-year-tier]");
        if (shelf?.dataset.watchlistYearTier === dragPayload.tier) {
          event.preventDefault();
          clearDragHighlights();
          pageBtn.classList.add("drop-target");
          return;
        }
      }
      let target = event.target.closest("[data-setup-rank-film-id]");
      if (!target) return;
      let targetShelf = target.closest("[data-watchlist-year-tier]");
      if (targetShelf?.dataset.watchlistYearTier !== dragPayload.tier) return;
      event.preventDefault();
      target.classList.add("drop-target");
      return;
    }

    let targetShelfEl = event.target.closest("[data-shelf-drop-target]");
    if (!targetShelfEl) return;
    let targetShelfKey = targetShelfEl.dataset.shelfDropTarget;
    if (!targetShelfKey || targetShelfKey === "unrated") return;

    let pageBtn = event.target.closest("[data-shelf-page-target]");
    if (
      pageBtn &&
      !pageBtn.disabled &&
      targetShelfKey === dragPayload.sourceKey
    ) {
      event.preventDefault();
      clearDragHighlights();
      pageBtn.classList.add("drop-target");
      return;
    }

    let targetCard = event.target.closest("[data-setup-rank-film-id]");
    if (
      targetCard &&
      targetCard.dataset.setupRankFilmId !== dragPayload.filmId &&
      targetCard.closest("[data-shelf-key]")?.dataset.shelfKey ===
        targetShelfKey
    ) {
      event.preventDefault();
      clearDragHighlights();
      targetCard.classList.add("drop-target");
      return;
    }

    if (targetShelfKey !== dragPayload.sourceKey) {
      event.preventDefault();
      clearDragHighlights();
      targetShelfEl.classList.add("is-shelf-drop-target");
    }
  });

  container.addEventListener("dragleave", (event) => {
    event.target
      .closest("[data-setup-rank-film-id]")
      ?.classList.remove("drop-target");
    let shelf = event.target.closest("[data-shelf-drop-target]");
    if (
      shelf &&
      !(
        event.relatedTarget instanceof Node &&
        shelf.contains?.(event.relatedTarget)
      )
    ) {
      shelf.classList.remove("is-shelf-drop-target");
    }
  });

  container.addEventListener("drop", async (event) => {
    if (!canEdit || isMutating || !dragPayload) return;

    if (category === "watchlist" || category === "rewatchlist") {
      let pageBtn = event.target.closest("[data-shelf-page-target]");
      if (pageBtn && !pageBtn.disabled) {
        let targetShelf = pageBtn.closest("[data-watchlist-year-tier]");
        if (targetShelf?.dataset.watchlistYearTier === dragPayload.tier) {
          event.preventDefault();
          clearDragHighlights();
          let targetPage = Number(pageBtn.dataset.shelfPageTarget);
          let currentPage = shelfPages.get(dragPayload.tier) || 1;
          let shelf = activeTierShelves().find(
            (s) => s.tier === dragPayload.tier,
          );
          let total = shelf ? watchlistShelfItems(shelf).length : 0;
          if (targetPage >= 1 && targetPage !== currentPage && total > 0) {
            let targetIndex =
              targetPage < currentPage
                ? Math.min(targetPage * PAGE_SIZE - 1, total - 1)
                : (targetPage - 1) * PAGE_SIZE;
            moveTierFilm(dragPayload.tier, dragPayload.filmId, targetIndex);
          }
          return;
        }
      }
      let target = event.target.closest("[data-setup-rank-film-id]");
      if (!target || target.dataset.setupRankFilmId === dragPayload.filmId)
        return;
      event.preventDefault();
      target.classList.remove("drop-target");
      let targetShelf = target.closest("[data-watchlist-year-tier]");
      if (targetShelf?.dataset.watchlistYearTier !== dragPayload.tier) return;
      let targetIndex = Number(target.dataset.setupRankIndex);
      moveTierFilm(dragPayload.tier, dragPayload.filmId, targetIndex);
      return;
    }

    let targetShelfEl = event.target.closest("[data-shelf-drop-target]");
    if (!targetShelfEl) return;
    let shelfKey = targetShelfEl.dataset.shelfDropTarget;
    if (!shelfKey || shelfKey === "unrated") return;

    event.preventDefault();
    let payload = dragPayload;
    clearDragHighlights();
    container.classList?.remove("is-dragging-film");
    dragPayload = null;

    let pageBtn = event.target.closest("[data-shelf-page-target]");
    if (pageBtn && !pageBtn.disabled && shelfKey === payload.sourceKey) {
      let targetPage = Number(pageBtn.dataset.shelfPageTarget);
      let currentPage = shelfPages.get(shelfKey) || 1;
      let bucketEntries = ratingBuckets().get(shelfKey) || [];
      if (
        targetPage >= 1 &&
        targetPage !== currentPage &&
        bucketEntries.length
      ) {
        let targetIndex =
          targetPage < currentPage
            ? Math.min(targetPage * PAGE_SIZE - 1, bucketEntries.length - 1)
            : (targetPage - 1) * PAGE_SIZE;
        await reorderWatchedFilmInShelf(
          shelfKey,
          payload.filmId,
          targetIndex,
          targetPage,
        );
      }
      return;
    }

    let targetCard = event.target.closest("[data-setup-rank-film-id]");
    let sameShelfCard =
      targetCard &&
      targetCard.dataset.setupRankFilmId !== payload.filmId &&
      targetCard.closest("[data-shelf-key]")?.dataset.shelfKey === shelfKey
        ? targetCard
        : null;

    if (shelfKey !== payload.sourceKey) {
      let targetIndex = sameShelfCard
        ? Number(sameShelfCard.dataset.setupRankIndex)
        : null;
      await moveWatchedFilmToShelf(
        payload.filmId,
        shelfKey,
        Number.isFinite(targetIndex) ? targetIndex : null,
      );
      return;
    }

    if (!sameShelfCard) return;
    let targetIndex = Number(sameShelfCard.dataset.setupRankIndex);
    await reorderWatchedFilmInShelf(shelfKey, payload.filmId, targetIndex);
  });

  window.addEventListener("keydown", (event) => {
    let active = document.activeElement;
    let inInput =
      active &&
      (active.tagName === "INPUT" ||
        active.tagName === "TEXTAREA" ||
        active.tagName === "SELECT" ||
        active.isContentEditable);
    if (inInput || isMutating) return;
    if (event.metaKey || event.ctrlKey || event.altKey) return;

    let isPrevKey =
      event.key === "[" ||
      (event.key === "ArrowLeft" &&
        (!active ||
          active === document.body ||
          active === container ||
          active.classList?.contains("sort-order-button") ||
          active.tagName === "A"));
    let isNextKey =
      event.key === "]" ||
      (event.key === "ArrowRight" &&
        (!active ||
          active === document.body ||
          active === container ||
          active.classList?.contains("sort-order-button") ||
          active.tagName === "A"));

    if (isPrevKey || isNextKey) {
      let nav = getNeighborPeriods();
      let targetKey = isPrevKey ? nav.previousKey : nav.nextKey;
      let targetType = isPrevKey ? nav.previousType : nav.nextType;
      if (targetKey && targetType) {
        event.preventDefault();
        let targetHref = window.periodRankingPageUrl(
          targetType,
          targetKey,
          category,
          tierFilter,
        );
        navigateToPeriod(targetType, targetKey, targetHref);
      }
    }
  });

  window.addEventListener("popstate", async () => {
    let nextCategory =
      window.pageQueryParam?.("category") === "watchlist" ||
      Boolean(window.pageQueryParam?.("watchlistYear"))
        ? "watchlist"
        : window.pageQueryParam?.("category") === "rewatchlist"
          ? "rewatchlist"
          : "watched";
    let nextScope = parseRankingScope();
    if (
      nextCategory !== category ||
      nextScope.scopeKey !== scopeKey ||
      nextScope.scopeType !== scopeType
    ) {
      if (drafts.size > 0) {
        for (let tier of [...drafts.keys()]) {
          await confirmTierShelf(tier);
        }
      }
      category = nextCategory;
      scopeType = nextScope.scopeType;
      periodType = nextScope.periodType;
      scopeKey = nextScope.scopeKey;
      valid = nextScope.valid;
      tierFilter = window.pageQueryParam?.("tier") || "";
      expandedRatingBucket = undefined;
      expandedWatchlistShelf = undefined;
      shelfPages.clear();
      expandedAllShelves.clear();
      await initCategory();
      render();
    }
  });

  async function initCategory() {
    if (!valid) return;
    if (category === "watched") {
      statusMessage = "";
      await window.loadSupabaseWorkspace({ parts: ["watched"] });
      let workspace = window.getSupabaseWorkspace();
      watchedByFilmId = new Map(
        (workspace?.watched || []).map((row) => [row.film_id, row]),
      );
      let loaded = await window.prepareSupabasePeriodRanking(
        scopeKey,
        scopeType,
        workspace?.watched || [],
      );
      rankingId = loaded.rankingId;
      allEntries = loaded.entries;
    } else if (category === "watchlist") {
      await window.loadSupabaseWorkspace({ parts: ["watchlist"] });
      await window.loadWatchlistOrdering?.();
      drafts.clear();
      statusMessage = "";
      expandedWatchlistShelf =
        tierFilter ||
        watchlistShelves().find((s) => s.items.length > 1)?.tier ||
        null;
    } else if (category === "rewatchlist") {
      await window.loadSupabaseWorkspace({ parts: ["watched"] });
      await window.loadRewatchOrdering?.();
      drafts.clear();
      statusMessage = "";
      expandedWatchlistShelf =
        tierFilter ||
        rewatchShelves().find((s) => s.items.length > 1)?.tier ||
        null;
    }
  }

  async function boot() {
    if (!valid) {
      document.title = "Ranking not found · The Oskars";
      container.innerHTML = `<div class="detail-empty"><h1>${periodType === "year" ? "Year not found" : "Period not found"}</h1><a href="rankings.html">Return to rankings</a></div>`;
      return;
    }
    let access = await window.resolveSupabaseAccountGate();
    if (!access.allowed) {
      window.renderSupabaseAccountGate(access, container);
      return;
    }
    try {
      await initCategory();
      render();
    } catch (error) {
      container.innerHTML = `<section class="detail-empty"><h2>Could not load your ranking</h2><p>${escape(error.message || String(error))}</p></section>`;
    }
  }

  boot();
})();
