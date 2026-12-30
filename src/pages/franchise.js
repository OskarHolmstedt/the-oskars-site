/**
 * @file Controls the Supabase-backed franchise detail (issue #439):
 * hierarchy, completion, film sections, notes, sorting, and order
 * editing. Reads hydrate through ensureOskarsData() with this entry's
 * hydration domains (entry-loader.js): the watched archive plus only the
 * watchlist rows whose film is in a franchise (issue #633), plus the shared
 * catalog for unseen members. The personal domains share the
 * session cache with franchises.html - franchises.js's own domain logic
 * (rebuildFranchiseIndex, franchiseCompletion, franchiseUpNext,
 * franchiseRepresentativeFilm, ...) is already pure over window.state, so
 * it works unmodified once fed Supabase-sourced state. Only the write
 * actions (entity note, watchlist tier/order edits, local rank) route to
 * Supabase directly, alongside tag.js's shared UI helpers
 * (supabase-entity-note.js, supabase-watchlist-bulk-tier.js).
 *
 * Source-backed projects use the shared Supabase project action, while
 * state.franchiseLinks stays unpopulated by the hydration source (#438's
 * own documented deferred list) - so a franchise's sourceUrl link is empty
 * here, same as every #438 hydrated page.
 */
(function () {
  let escape = window.pageEscape;
  let ui = window.uiText || ((text) => text);
  let savedCollectionBallot = null;
  let canEdit = window.oskarsCapabilities?.().canEdit ?? true;
  let container = document.getElementById("franchisePage");

  let franchiseId = window.pageQueryParam("id");
  let franchise = null;
  let franchiseIndex = {};
  let noteState = { note: "", editing: false, busy: false };
  let localRankMap = new Map();
  let busy = false;

  let collectionPageView =
    window.pageQueryParam("collection-view") === "awards" ? "awards" : "films";
  let filmSortValues = new Set([
    "rank",
    "local",
    "title",
    "year",
    "rating",
    "wins",
    "nominations",
    "score",
    "shuffle",
  ]);
  let requestedFilmSort = window.pageQueryParam("sort");
  let filmSort = filmSortValues.has(requestedFilmSort)
    ? requestedFilmSort
    : "rank";
  let requestedFilmOrder = window.pageQueryParam("order");
  let filmOrder =
    requestedFilmOrder === "asc" || requestedFilmOrder === "desc"
      ? requestedFilmOrder
      : window.defaultOrderForFilmAxis(filmSort);
  let filmShuffleSeed =
    filmSort === "shuffle"
      ? window.pageQueryParam("seed") || String(Date.now())
      : "";
  let filmView = window.filmViewMode("list");
  let guideFilter = window.guideFilterFromUrl();
  let sections = window.sectionsViewMode();
  let combinedView = sections === "combined";
  let watchlistOrderEditMode =
    canEdit &&
    !combinedView &&
    window.pageQueryParam("edit") === "watchlist-order";
  let localRankEditMode =
    canEdit &&
    !combinedView &&
    filmSort === "local" &&
    window.pageQueryParam("edit") === "local-rank";

  function franchiseViewUrl(next = {}) {
    let sort = next.sort || filmSort;
    let view = next.view || filmView;
    let seed = next.seed || filmShuffleSeed;
    let order = next.order || filmOrder;
    let nextSections = next.sections || sections;
    let parts = [];
    if (sort !== "rank") parts.push(`&sort=${encodeURIComponent(sort)}`);
    if (sort === "shuffle") {
      if (seed) parts.push(`&seed=${encodeURIComponent(seed)}`);
    } else if (order !== window.defaultOrderForFilmAxis(sort)) {
      parts.push(`&order=${order}`);
    }
    if (view === "grid") parts.push("&view=grid");
    if (guideFilter.size)
      parts.push(`&${window.guideFilterQuery(guideFilter)}`);
    if (collectionPageView === "awards") parts.push("&collection-view=awards");
    if (nextSections === "combined") parts.push("&sections=combined");
    if (watchlistOrderEditMode && nextSections !== "combined")
      parts.push("&edit=watchlist-order");
    if (localRankEditMode && sort === "local" && nextSections !== "combined")
      parts.push("&edit=local-rank");
    return `${window.franchisePageUrl(franchise.id)}${parts.join("")}`;
  }

  let boundContainerEvents = false;

  function franchiseCollectionAction(kind, id, active) {
    if (!canEdit || !id) return "";
    return window.renderCollectionActionButton({
      kind,
      label: ui(
        kind === "rewatch"
          ? active
            ? "Remove from rewatchlist"
            : "Want to rewatch"
          : active
            ? "Remove from watchlist"
            : "Add to watchlist",
      ),
      active,
      escape,
      attributes: {
        "data-collection-action": kind,
        "data-collection-id": id,
        "data-collection-active": String(Boolean(active)),
        disabled: busy || watchlistOrderEditMode || localRankEditMode,
      },
    });
  }

  function updateFranchiseActionAvailability() {
    container
      .querySelectorAll("[data-collection-action], [data-edit-tier]")
      .forEach((action) => {
        /** @type {HTMLButtonElement} */ (action).disabled =
          busy || watchlistOrderEditMode || localRankEditMode;
      });
  }

  async function handleFranchiseCollectionAction(event) {
    let target = /** @type {HTMLElement|null} */ (event.target);
    let button = target?.closest?.("[data-collection-action]");
    if (!button) return;
    event.preventDefault();
    event.stopPropagation();
    if (!canEdit || busy || watchlistOrderEditMode || localRankEditMode) return;
    let { collectionAction: kind, collectionId: id } =
      /** @type {HTMLButtonElement} */ (button).dataset;
    let active =
      /** @type {HTMLButtonElement} */ (button).dataset.collectionActive ===
      "true";
    if (!id) return;
    busy = true;
    updateFranchiseActionAvailability();
    try {
      if (kind === "rewatch") {
        await window.setSupabaseWatchedRewatch(id, !active);
        let film =
          Object.values(window.state?.filmsById || {}).find(
            (candidate) =>
              candidate.supabaseFilmId === id || candidate.id === id,
          ) ||
          (window.state?.watchedOther || []).find(
            (candidate) =>
              candidate.supabaseFilmId === id || candidate.id === id,
          );
        if (film) {
          film.wantToRewatch = !active;
          if (active) {
            film.rewatchTier = "";
            film.rewatchTierModifier = "";
          }
        }
      } else if (kind === "watchlist" && active) {
        await window.removeFromSupabaseWatchlist(id);
        window.invalidateCachedSupabaseHydrationSource?.();
        let removedIndex = (window.state?.watchlist || []).findIndex(
          (item) => item.id === id,
        );
        if (removedIndex !== -1) {
          window.state.watchlist.splice(removedIndex, 1);
        }
        if (window.state) {
          window.state.aggregateVersion =
            (Number(window.state.aggregateVersion) || 0) + 1;
        }
        franchiseIndex = window.ensureFranchiseIndex({ includeCatalog: true });
        franchise = franchiseIndex[franchiseId] || null;
      }
      render();
    } catch (error) {
      window.alert?.(error.message || String(error));
    } finally {
      busy = false;
      updateFranchiseActionAvailability();
    }
  }

  function handleFranchiseTierEdit(event) {
    return window.handleInlineTierEditClick(event, {
      container,
      escape,
      ui,
      canEdit:
        canEdit && !busy && !watchlistOrderEditMode && !localRankEditMode,
      onSaved: () => {
        franchiseIndex = window.ensureFranchiseIndex({ includeCatalog: true });
        franchise = franchiseIndex[franchiseId] || null;
        render();
      },
    });
  }

  function reload() {
    window.location.href = franchiseViewUrl();
  }

  function render() {
    if (!franchise) {
      document.title = `${ui("Franchise not found")} · The Oskars`;
      container.innerHTML = `<div class="detail-empty"><h1>${escape(ui("Franchise not found"))}</h1><a href="franchises.html">${escape(ui("Browse franchises"))}</a></div>`;
      return;
    }
    let collectionAwardModel =
      window.supabaseCollectionBallotViewModel?.(savedCollectionBallot) ||
      window.collectionAwardViewModel?.("franchise", franchise.id);
    let collectionTrophy = window.getCollectionTrophy
      ? window.getCollectionTrophy("franchise", franchise.id, state)
      : null;
    let trophyBannerHtml = collectionTrophy
      ? window.renderCollectionTrophyBanner(collectionTrophy)
      : "";
    // Reordering works on the whole list, so it never runs filtered.
    let orderEditMode = watchlistOrderEditMode || localRankEditMode;
    if (!collectionTrophy || orderEditMode) guideFilter = new Set();

    /** @param {{film?: Object, item?: Object}} record Franchise entry holding a film or a watchlist item. */
    function guideRecordId({ film, item }) {
      let work = film || item;
      return work.supabaseFilmId || work.id;
    }

    /** @template T @param {T[]} records @returns {T[]} Records the guide filter lists. */
    function guideVisible(records) {
      return records.filter((record) =>
        window.matchesGuideFilter(
          collectionTrophy,
          guideFilter,
          guideRecordId(record),
        ),
      );
    }

    function guideTag(record) {
      return window.renderGuideTag(collectionTrophy, guideRecordId(record));
    }
    let finishRenderTimer = window.startOskarsPerformance?.("franchise:render");
    let parents = (
      franchise.parentIds?.length
        ? franchise.parentIds
        : franchise.parentId
          ? [franchise.parentId]
          : []
    )
      .map((id) => franchiseIndex[id])
      .filter(Boolean);
    let parent = parents[0] || null;
    let ancestors = [];
    let seenAncestors = new Set([franchise.id]);
    let ancestorWalk = parent;
    while (ancestorWalk && !seenAncestors.has(ancestorWalk.id)) {
      seenAncestors.add(ancestorWalk.id);
      ancestors.unshift(ancestorWalk);
      ancestorWalk = ancestorWalk.parentId
        ? franchiseIndex[ancestorWalk.parentId]
        : null;
    }
    let children = franchise.childIds
      .map((id) => franchiseIndex[id])
      .filter(Boolean);
    let entries = franchise.films
      .map((entry) => ({ entry, film: state.filmsById[entry.filmId] }))
      .filter((item) => item.film);
    let otherEntries = (franchise.otherFilms || [])
      .map((entry) => ({
        entry,
        film: (state.watchedOther || []).find(
          (film) => film.id === entry.filmId,
        ),
      }))
      .filter((item) => item.film);
    let ratingStatistics =
      franchise.ratingStatistics ||
      window.collectionRatingStatistics(entries.map((entry) => entry.film));
    let watchlistEntries = (franchise.watchlistFilms || [])
      .map((entry) => ({
        entry,
        item: window.findWatchlistItemById?.(entry.itemId),
      }))
      .filter((record) => record.item);
    let unseenEntries = (franchise.unseenFilms || [])
      .map((entry) => ({
        entry,
        film: window.OSKARS_SHARED_FILM_ARCHIVE_BY_ID[entry.filmId],
        unseen: true,
      }))
      .filter((record) => record.film)
      .sort(franchiseCompare);
    let completion = window.franchiseCompletion(franchise);
    let representative = window.franchiseRepresentativeFilm(franchise);
    let representativePoster = representative
      ? window.renderFilmPoster(representative, "detail")
      : "";
    let years = entries
      .concat(otherEntries)
      .concat(
        watchlistEntries.map(({ item }) => ({ film: item })),
        unseenEntries,
      )
      .map((item) => Number(item.film.year))
      .filter((year) => Number.isFinite(year) && year > 0);
    function allTimeOrder(left, right) {
      return window.compareByAllTimeRank(left, right, (item) => item.film);
    }
    function franchiseCompare(left, right) {
      return window.compareFilmAxisRecords(left, right, {
        axis: filmSort,
        order: filmOrder,
        seed: filmShuffleSeed,
      });
    }
    let allTimeOrderedEntries = [...entries].sort(allTimeOrder);
    let localRankEntries = allTimeOrderedEntries.concat(
      [...otherEntries].sort(allTimeOrder),
    );
    let franchiseRank = new Map(
      allTimeOrderedEntries.map((item, index) => [item.film.id, index + 1]),
    );
    let implicitFilmIds = localRankEntries.map(
      (item) => item.film.supabaseFilmId,
    );
    let filmEntries =
      filmSort === "local"
        ? [...localRankEntries].sort((left, right) => {
            let leftPos =
              localRankMap.get(left.film.supabaseFilmId) ?? Infinity;
            let rightPos =
              localRankMap.get(right.film.supabaseFilmId) ?? Infinity;
            return filmOrder === "desc"
              ? rightPos - leftPos
              : leftPos - rightPos;
          })
        : [...entries].sort(franchiseCompare);
    let otherFilmEntries = (filmSort === "local" ? [] : [...otherEntries]).sort(
      (left, right) => {
        if (filmSort === "rank")
          return (
            Number(left.entry.rank || 999999) -
              Number(right.entry.rank || 999999) ||
            Number(left.film.year || 0) - Number(right.film.year || 0) ||
            window.compareEnglishTitles(left.film.title, right.film.title)
          );
        return franchiseCompare(left, right);
      },
    );
    watchlistEntries = [...watchlistEntries].sort(franchiseCompare);
    if (watchlistOrderEditMode)
      watchlistEntries = [...watchlistEntries].sort((left, right) =>
        window.compareWatchlistItems(left.item, right.item),
      );
    let combinedEntries = combinedView
      ? [...filmEntries, ...watchlistEntries, ...unseenEntries].sort(
          franchiseCompare,
        )
      : [];
    let guideFiltersHtml = orderEditMode
      ? ""
      : window.renderGuideFilters(
          collectionTrophy,
          guideFilter,
          [
            ...entries,
            ...otherEntries,
            ...watchlistEntries,
            ...unseenEntries,
          ].map(guideRecordId),
        );
    let emptyFilmsLabel = escape(
      ui(guideFilter.size ? "No films match this guide filter." : "No films"),
    );
    let franchiseReverseTargetSort = filmSort === "shuffle" ? "rank" : filmSort;
    let sortAxisControl = window.renderSortAxisControl({
      escape,
      value: filmSort === "shuffle" ? "" : filmSort,
      attribute: "data-franchise-sort",
      axes: [
        { value: "rank", label: "Franchise rank" },
        ...(combinedView ? [] : [{ value: "local", label: "Local rank" }]),
        { value: "title", label: "Title" },
        { value: "year", label: "Release year" },
        { value: "rating", label: "Rating" },
        { value: "wins", label: "Wins" },
        { value: "nominations", label: "Nominations" },
        { value: "score", label: "Score" },
      ],
    });
    let sortControls = `<div class="franchise-film-toolbar collection-film-toolbar detail-toolbar"><div class="detail-toolbar-controls">${guideFiltersHtml}${sortAxisControl}${window.renderChronologyControl({ order: filmOrder, href: franchiseViewUrl({ sort: franchiseReverseTargetSort, order: filmOrder === "asc" ? "desc" : "asc" }), iconOnly: true, escape, title: ui("Reverse current order") })}${window.renderShuffleControl({ href: franchiseViewUrl({ sort: "shuffle", seed: window.freshShuffleSeed() }), escape, label: ui("Shuffle") })}${watchlistEntries.length || unseenEntries.length ? window.renderCombinedSectionsControl({ combined: combinedView, href: franchiseViewUrl({ sections: combinedView ? "split" : "combined" }), escape }) : ""}</div>${window.renderFilmViewToggle(
      {
        view: filmView,
        listUrl: franchiseViewUrl({ view: "list" }),
        gridUrl: franchiseViewUrl({ view: "grid" }),
        escape,
        ariaLabel: ui("Franchise film display"),
      },
    )}</div>`;
    // Takes the whole film (not just an id) because the two backing maps
    // use different id schemes: franchiseRank is keyed by film.id (the
    // legacy composite id, matching filmPageUrl()'s own routing since
    // film.html hasn't cut over to Supabase yet), while localRankMap is
    // keyed by film.supabaseFilmId (local_ranks.film_id is a real uuid FK
    // - the legacy composite id isn't a valid value there at all).
    function franchiseFilmPosition(film) {
      return filmSort === "local"
        ? localRankMap.get(film.supabaseFilmId) || "—"
        : franchiseRank.get(film.id) || "—";
    }

    function franchiseRewatchTierCell(film) {
      let tierHtml = window.renderInlineTierTrigger({
        type: "rewatch",
        targetId: film.supabaseFilmId || film.id,
        tier: film.rewatchTier,
        modifier: film.rewatchTierModifier,
        editable: canEdit && Boolean(film.wantToRewatch),
        disabled: busy || watchlistOrderEditMode || localRankEditMode,
        escape,
        ui,
      });
      let actionHtml = franchiseCollectionAction(
        "rewatch",
        film.supabaseFilmId || film.id,
        film.wantToRewatch,
      );
      return `<td class="rating-tier-cell">${tierHtml} ${actionHtml}</td>`;
    }

    function franchiseFilmRow(entryRecord, index = 0) {
      let { entry, film } = entryRecord;
      let tagHtml = guideTag({ film });
      let childMemberships = (film.franchises || []).filter(
        (membership) =>
          membership.parentId === franchise.id ||
          (membership.parentIds || []).includes(franchise.id),
      );
      let context = entry.direct
        ? ""
        : childMemberships
            .map(
              (membership) =>
                `<a href="${escape(window.franchisePageUrl(membership.id))}">${escape(membership.name)}</a>`,
            )
            .join(", ");
      let attributes = window.renderOrderEditItemAttributes(
        {
          enabled: localRankEditMode,
          scope: "local-rank",
          id: film.supabaseFilmId,
          index,
          group: franchise.id,
        },
        escape,
      );
      let metaFragments = [];
      if (context) metaFragments.push(`${escape(ui("via"))} ${context}`);
      if (tagHtml) metaFragments.push(tagHtml);
      return `<tr${attributes}><td class="leaderboard-position">${franchiseFilmPosition(film)}</td>${window.renderFilmIdentityCell(
        film,
        {
          escape,
          year: true,
          allTimeRank: true,
          metaFragments,
        },
      )}<td class="film-people-cell">${window.renderLinkedDirectors(film, { escape, assumeIndexed: true })}</td>${window.renderRatingTierCell({ film }, { escape })}${franchiseRewatchTierCell(film)}</tr>`;
    }

    function franchiseOtherRow({ film }) {
      let tagHtml = guideTag({ film });
      return `<tr><td><a class="period-link" href="${escape(`${window.periodPageUrl("year", film.year)}&view=other`)}">${escape(film.year || "")}</a></td>${window.renderFilmIdentityCell(film, { escape, metaFragments: tagHtml ? [tagHtml] : [] })}<td class="film-people-cell">${window.renderLinkedDirectors(film, { escape })}</td><td>${escape(film.type || ui("Other"))}</td>${window.renderRatingTierCell({ film }, { escape })}${franchiseRewatchTierCell(film)}</tr>`;
    }

    function franchiseOtherCard({ film }) {
      return window.renderSharedFilmCard(film, {
        classes: ["franchise-film-card", "other-watched-card"],
        showYear: true,
        directorHtml: window.renderLinkedDirectors(film, { escape }),
        escape,
        bodyHtml: `<div class="leaderboard-meta">${escape(film.type || ui("Other"))} ${guideTag({ film })}</div>`,
      });
    }
    let rows = guideVisible(filmEntries)
      .map((entryRecord, index) => franchiseFilmRow(entryRecord, index))
      .join("");
    function filmCard(entryRecord, index = 0) {
      let { entry, film } = entryRecord;
      let tagHtml = guideTag({ film });
      let childMemberships = (film.franchises || []).filter(
        (membership) =>
          membership.parentId === franchise.id ||
          (membership.parentIds || []).includes(franchise.id),
      );
      let context = entry.direct
        ? ""
        : childMemberships.map((membership) => membership.name).join(", ");
      let cardMeta = [
        context
          ? `<div class="leaderboard-meta">${escape(ui("via"))} ${escape(context)}</div>`
          : "",
        tagHtml ? `<div class="card-guide-meta">${tagHtml}</div>` : "",
      ]
        .filter(Boolean)
        .join("");
      return window.renderSharedFilmCard(film, {
        classes: [
          "franchise-film-card",
          localRankEditMode ? "watchlist-order-card" : "",
        ],
        attributes: window.orderEditItemAttributes({
          enabled: localRankEditMode,
          scope: "local-rank",
          id: film.supabaseFilmId,
          index,
          group: franchise.id,
        }),
        openFilm: false,
        compare: false,
        showYear: true,
        rankLabel: `${franchiseFilmPosition(film)}.`,
        escape,
        titleHtml: `<a class="table-film-link" href="${escape(window.filmPageUrl(film.id))}">${escape(window.localizedFilmTitle?.(film) || film.title)}</a>`,
        director: film.director || (film.directors || []).join(", "),
        bodyHtml: cardMeta,
      });
    }
    let filmGrid = guideVisible(filmEntries)
      .map((entryRecord, index) => filmCard(entryRecord, index))
      .join("");
    let childLinks = children
      .map(
        (child) =>
          `<a href="${escape(window.franchisePageUrl(child.id))}">${escape(child.name)} <span>${window.franchiseCompletion(child).total} ${escape(ui("films"))}</span></a>`,
      )
      .join("");
    /** @param {{entry: Object, item: WatchlistItem}} record @param {{statusCell?: boolean, index?: number}} [options] */
    function franchiseWatchlistRow(
      { entry, item },
      { statusCell, index = 0 } = {},
    ) {
      let film = window.watchlistFilmLike(item);
      let directorHtml = window.renderLinkedDirectors(film, { escape });
      let childMemberships = window
        .normalizeFranchiseMemberships(item.franchises)
        .filter(
          (membership) =>
            membership.parentId === franchise.id ||
            (membership.parentIds || []).includes(franchise.id),
        );
      let context = entry.direct
        ? ""
        : childMemberships
            .map((membership) =>
              franchiseIndex?.[membership.id]
                ? `<a href="${escape(window.franchisePageUrl(membership.id))}">${escape(membership.name)}</a>`
                : escape(membership.name),
            )
            .join(", ");
      let attributes = window.renderOrderEditItemAttributes(
        {
          enabled: watchlistOrderEditMode && !statusCell,
          scope: "watchlist",
          id: item.id,
          index,
          group: window.watchlistTierKey(item.tier, item.tierModifier),
        },
        escape,
      );
      let tierHtml = window.renderInlineTierTrigger({
        type: "watchlist",
        targetId: item.id,
        tier: item.tier,
        modifier: item.tierModifier,
        editable: canEdit,
        disabled: busy || watchlistOrderEditMode || localRankEditMode,
        escape,
        ui,
      });
      let actionHtml = franchiseCollectionAction("watchlist", item.id, true);
      let ratingTierHtml = window.renderRatingTierCell(
        { item },
        { escape, editHtml: `${tierHtml} ${actionHtml}` },
      );
      return `<tr${attributes}><td class="leaderboard-position">${escape(item.order || entry.rank || "NR")}</td>${window.renderFilmIdentityCell(
        film,
        {
          escape,
          href: window.filmPageUrl(item.supabaseFilmId),
          year: true,
          metaFragments: [
            context ? `${escape(ui("via"))} ${context}` : "",
            guideTag({ item }),
          ].filter(Boolean),
        },
      )}<td class="film-people-cell">${directorHtml}</td>${ratingTierHtml}${statusCell ? `<td class="rating-tier-cell">—</td>` : ""}</tr>`;
    }
    /** @param {{entry: Object, item: WatchlistItem}} record @param {{statusBody?: boolean, index?: number}} [options] */
    function franchiseWatchlistCard(
      { entry, item },
      { statusBody, index = 0 } = {},
    ) {
      let film = window.watchlistFilmLike(item);
      let directorHtml = window.renderLinkedDirectors(film, { escape });
      let childMemberships = window
        .normalizeFranchiseMemberships(item.franchises)
        .filter(
          (membership) =>
            membership.parentId === franchise.id ||
            (membership.parentIds || []).includes(franchise.id),
        );
      let context = entry.direct
        ? ""
        : childMemberships.map((membership) => membership.name).join(", ");
      let bodyMeta = [
        statusBody ? escape(ui("Watchlist")) : "",
        context ? `${escape(ui("via"))} ${escape(context)}` : "",
        guideTag({ item }),
      ]
        .filter(Boolean)
        .join(" · ");
      return window.renderSharedFilmCard(film, {
        classes: [
          "franchise-film-card",
          "watchlist-card",
          watchlistOrderEditMode && !statusBody ? "watchlist-order-card" : "",
        ],
        attributes: window.orderEditItemAttributes({
          enabled: watchlistOrderEditMode && !statusBody,
          scope: "watchlist",
          id: item.id,
          index,
          group: window.watchlistTierKey(item.tier, item.tierModifier),
        }),
        openFilm: false,
        compare: false,
        showYear: true,
        rankLabel: item.order
          ? `${item.order}.`
          : entry.rank
            ? `${entry.rank}.`
            : item.tier || "NR",
        escape,
        titleHtml: `<a class="table-film-link" href="${escape(window.filmPageUrl(item.supabaseFilmId))}">${escape(window.localizedFilmTitle?.(film) || item.title)}</a>`,
        directorHtml: directorHtml
          ? `<div class="film-director">${escape(ui("by"))} ${directorHtml}</div>`
          : "",
        beforeTitleHtml: item.tier
          ? `<span class="watchlist-tier tier-${escape(item.tier.toLowerCase())}">${escape(window.renderTierWithModifier(item.tier, item.tierModifier))}</span>`
          : "",
        bodyHtml: bodyMeta
          ? `<div class="leaderboard-meta">${bodyMeta}</div>`
          : "",
      });
    }
    function unseenFilmRow({ film }, { combined = false } = {}) {
      return `<tr><td class="leaderboard-position">—</td>${window.renderFilmIdentityCell(film, { escape, href: window.filmPageUrl(film.id), year: true, metaFragments: [guideTag({ film })].filter(Boolean) })}<td class="film-people-cell">${window.renderLinkedDirectors(film, { escape })}</td><td class="rating-tier-cell">${escape(ui("Unseen"))}</td>${combined ? '<td class="rating-tier-cell">—</td>' : ""}</tr>`;
    }
    function unseenFilmCard({ film }) {
      return window.renderSharedFilmCard(film, {
        classes: ["franchise-film-card"],
        openFilm: false,
        compare: false,
        showYear: true,
        escape,
        titleHtml: `<a class="table-film-link" href="${escape(window.filmPageUrl(film.id))}">${escape(window.localizedFilmTitle?.(film) || film.title)}</a>`,
        director: window.sharedArchiveFilmDirectorNames(film).join(", "),
        bodyHtml: `<div class="leaderboard-meta">${escape(ui("Unseen"))} ${guideTag({ film })}</div>`,
      });
    }
    let unseenRows = guideVisible(unseenEntries)
      .map((record) => unseenFilmRow(record))
      .join("");
    let unseenGrid = guideVisible(unseenEntries).map(unseenFilmCard).join("");
    let watchlistRows = guideVisible(watchlistEntries)
      .map((record, index) => franchiseWatchlistRow(record, { index }))
      .join("");
    let otherRows = guideVisible(otherFilmEntries)
      .map(franchiseOtherRow)
      .join("");
    let otherGrid = guideVisible(otherFilmEntries)
      .map(franchiseOtherCard)
      .join("");
    let watchlistGrid = guideVisible(watchlistEntries)
      .map((record, index) => franchiseWatchlistCard(record, { index }))
      .join("");
    let combinedRows = guideVisible(combinedEntries)
      .map((record) =>
        record.unseen
          ? unseenFilmRow(record, { combined: true })
          : record.film
            ? franchiseFilmRow(record)
            : franchiseWatchlistRow(record, { statusCell: true }),
      )
      .join("");
    let combinedGrid = guideVisible(combinedEntries)
      .map((record) =>
        record.unseen
          ? unseenFilmCard(record)
          : record.film
            ? filmCard(record)
            : franchiseWatchlistCard(record, { statusBody: true }),
      )
      .join("");
    let upNextItems =
      window.franchiseUpNext?.(franchise, 3) ||
      (completion.nextItem ? [completion.nextItem] : []);
    let nextWatchlist = upNextItems.length
      ? `<section class="franchise-next-watch"><h2>${escape(ui(upNextItems.length > 1 ? "Up next" : "Next unwatched"))}</h2><div class="franchise-next-watch-list">${upNextItems.map((item) => `<div class="film-table-cell">${window.renderFilmPoster(window.watchlistFilmLike(item), "thumb")}<span><a class="table-film-link" href="${escape(window.filmPageUrl(item.supabaseFilmId))}"><strong>${escape(window.localizedFilmTitle?.(window.watchlistFilmLike(item)) || item.title)}</strong></a><span class="leaderboard-meta">${escape(item.year || "")}${item.tier ? ` · ${escape(ui("Tier"))} ${escape(window.renderTierWithModifier(item.tier, item.tierModifier))}` : ""}</span></span></div>`).join("")}</div></section>`
      : "";
    let completionCaveat =
      completion.total > 0 && completion.watchedCount === completion.total
        ? `<p class="franchise-completion-caveat">${escape(ui("All known films watched."))}</p>`
        : "";
    let watchlistOrderControls =
      canEdit && watchlistEntries.length && !combinedView && !guideFilter.size
        ? `<div class="period-edit-controls"><button type="button" class="sort-order-button" data-franchise-watchlist-order-edit-toggle${busy ? " disabled" : ""}>${escape(ui(watchlistOrderEditMode ? "Finish order" : "Reorder"))}</button>${watchlistOrderEditMode ? `<span>${escape(ui("Edits global watchlist order inside the same interest tier only."))}</span>` : ""}</div>`
        : "";
    let localRankControls =
      canEdit &&
      !combinedView &&
      !guideFilter.size &&
      filmSort === "local" &&
      localRankEntries.length > 1
        ? `<div class="period-edit-controls"><button type="button" class="sort-order-button" data-franchise-local-rank-edit-toggle${busy ? " disabled" : ""}>${escape(ui(localRankEditMode ? "Finish order" : "Reorder"))}</button>${localRankEditMode ? `<span>${escape(ui("Drag to set this collection's independent local order."))}</span>` : `<a class="sort-order-button" href="${escape(window.localRankMergePageUrl("franchises", franchise.id, franchiseViewUrl()))}">${escape(ui("Merge-sort tool"))}</a>`}</div>`
        : "";
    let watchlistBulkTierControls =
      canEdit && watchlistEntries.length && !combinedView && !guideFilter.size
        ? `<div class="period-edit-controls">${window.renderSupabaseWatchlistBulkTierControl({ count: watchlistEntries.length, busy, escape })}</div>`
        : "";
    document.title = `${franchise.name} · The Oskars`;
    let parentLinks = parents
      .map(
        (parent) =>
          `<a href="${escape(window.franchisePageUrl(parent.id))}">${escape(parent.name)}</a>`,
      )
      .join(", ");
    let sourceLinkHtml = franchise.sourceUrl
      ? ` · <a class="period-link" href="${escape(franchise.sourceUrl)}" target="_blank" rel="noopener noreferrer">${escape(ui("Source"))}</a>`
      : "";
    container.innerHTML = `${window.renderBreadcrumbs(
      [
        { label: ui("Franchises"), href: "franchises.html" },
        ...ancestors.map((ancestor) => ({
          label: ancestor.name,
          href: window.franchisePageUrl(ancestor.id),
        })),
        { label: franchise.name },
      ],
      { escape },
    )}
    ${window.renderDetailHeader({ classes: "franchise-detail-header", leadingHtml: representativePoster ? `<div class="franchise-detail-poster">${representativePoster}</div>` : "", mainHtml: `<h1>${escape(franchise.name)}</h1><p>${parentLinks ? `${escape(ui("Part of"))} ${parentLinks}` : escape(ui("Franchise"))}${sourceLinkHtml}</p>`, actionsHtml: `${window.renderSourceProjectAction("franchise", franchise.id, { escape })}${canEdit && completion.watchedCount ? `<a class="button-link" href="${escape(window.collectionBallotUrl("franchise", franchise.id))}">${escape(ui("Hold ceremony"))}</a>` : ""}` })}
    ${trophyBannerHtml}
    ${window.renderCollectionViewController({ view: collectionPageView, overviewUrl: window.franchisePageUrl(franchise.id), awardsUrl: `${window.franchisePageUrl(franchise.id)}&collection-view=awards`, escape, ui })}
    <div data-collection-page-view="films" ${collectionPageView === "films" ? "" : "hidden"}>
    ${window.renderDetailStats({ itemsHtml: `<span><b>${completion.watchedCount}</b> ${escape(ui("Watched"))}</span>${completion.unseenCount ? `<span><b>${completion.unseenCount}</b> ${escape(ui("Unseen"))}</span>` : ""}${completion.watchlistCount ? `<span><b>${completion.watchlistCount}</b> Watchlist</span>` : ""}<span><b>${completion.total}</b> ${escape(ui("Known"))}</span><span><b>${completion.percent}%</b> ${escape(ui("Complete"))}</span>${years.length ? `<span><b>${Math.min(...years)}–${Math.max(...years)}</b> ${escape(ui("Years"))}</span>` : ""}<span><b>${children.length}</b> ${escape(ui("Child franchises"))}</span>${window.renderRatingStatisticsItems(ratingStatistics, { escape, ui })}` })}
    ${window.renderSupabaseEntityNote({ entityKind: "franchise", entityKey: franchise.id, note: noteState.note, editing: noteState.editing, busy: noteState.busy, draft: noteState.draft, label: ui("Franchise note"), escape })}
    <div class="project-progress-meter project-progress-meter--detail" aria-label="${escape(ui("{percent} percent complete", { percent: completion.percent }))}"><span style="width:${escape(completion.percent)}%"></span></div>
    ${completionCaveat}
    ${nextWatchlist}
    ${children.length ? `<section class="franchise-child-section"><h2>${escape(ui("Subfranchises"))}</h2><div class="franchise-child-links">${childLinks}</div></section>` : ""}
    <h2>${escape(ui(combinedView ? "Films" : "Watched"))}</h2>${sortControls}${localRankControls}${
      combinedView
        ? filmView === "grid"
          ? `<div class="film-grid franchise-film-grid">${combinedGrid || `<p>${emptyFilmsLabel}</p>`}</div>`
          : `<div class="leaderboard-wrap"><table class="leaderboard"><thead><tr><th>${escape(ui("Rank"))}</th><th>${escape(ui("Film"))}</th><th>${escape(ui("Director"))}</th><th>${escape(ui("Rating"))} / ${escape(ui("Tier"))}</th><th>${escape(ui("Rewatch tier"))}</th></tr></thead><tbody>${combinedRows || `<tr><td colspan="5">${emptyFilmsLabel}</td></tr>`}</tbody></table></div>`
        : `${filmView === "grid" ? `<div class="film-grid franchise-film-grid">${filmGrid || `<p>${emptyFilmsLabel}</p>`}</div>` : `<div class="leaderboard-wrap"><table class="leaderboard"><thead><tr><th>${escape(ui("Rank"))}</th><th>${escape(ui("Film"))}</th><th>${escape(ui("Director"))}</th><th>${escape(ui("Rating"))}</th><th>${escape(ui("Rewatch tier"))}</th></tr></thead><tbody>${rows || `<tr><td colspan="5">${emptyFilmsLabel}</td></tr>`}</tbody></table></div>`}
    ${watchlistRows ? `<h2>Watchlist</h2>${watchlistBulkTierControls}${watchlistOrderControls}${filmView === "grid" ? `<div class="film-grid franchise-film-grid">${watchlistGrid}</div>` : `<div class="leaderboard-wrap"><table class="leaderboard"><thead><tr><th>${escape(ui("Interest"))}</th><th>${escape(ui("Film"))}</th><th>${escape(ui("Director"))}</th><th>${escape(ui("Tier"))}</th></tr></thead><tbody>${watchlistRows}</tbody></table></div>`}` : ""}`
    }
    ${!combinedView && unseenRows ? `<section class="franchise-unseen"><h2>${escape(ui("Unseen"))}</h2>${filmView === "grid" ? `<div class="film-grid franchise-film-grid">${unseenGrid}</div>` : window.renderLeaderboardTable({ headers: [ui("Rank"), ui("Film"), ui("Director"), ui("Status")].map(escape), rows: unseenRows })}</section>` : ""}
    ${otherRows ? `<section class="franchise-other-watched"><h2>${escape(ui("Shorts, docs & TV"))}</h2>${filmView === "grid" ? `<div class="film-grid franchise-film-grid">${otherGrid}</div>` : window.renderLeaderboardTable({ headers: [ui("Year"), ui("Title"), ui("Director"), ui("Type"), ui("Rating"), ui("Rewatch tier")].map(escape), rows: otherRows })}</section>` : ""}</div>
    <div data-collection-page-view="awards" ${collectionPageView === "awards" ? "" : "hidden"}>${window.renderCollectionAwardsView(collectionAwardModel, { escape, ui, buildUrl: canEdit ? window.collectionBallotUrl("franchise", franchise.id) : "" })}</div>`;
    if (!boundContainerEvents) {
      container.addEventListener("click", (event) => {
        let filterBtn = event.target.closest("[data-guide-filter]");
        if (filterBtn) {
          guideFilter = window.toggleGuideFilter(
            guideFilter,
            filterBtn.dataset.guideFilter,
          );
          window.history.replaceState?.(null, "", franchiseViewUrl());
          render();
          return;
        }
        if (handleFranchiseTierEdit(event)) return;
        handleFranchiseCollectionAction(event);
      });
      boundContainerEvents = true;
    }
    container
      .querySelectorAll("[data-start-project-source]")
      .forEach((button) => {
        button.addEventListener("click", async () => {
          button.disabled = true;
          await window.startProjectFromSourceAndOpen(
            button.dataset.startProjectSource,
            button.dataset.projectSourceId,
          );
          button.disabled = false;
        });
      });
    container
      .querySelector("[data-franchise-sort]")
      ?.addEventListener("change", (event) => {
        window.location.href = franchiseViewUrl({
          sort: event.target.value,
          order: window.defaultOrderForFilmAxis(event.target.value),
        });
      });
    container
      .querySelector("[data-franchise-watchlist-order-edit-toggle]")
      ?.addEventListener("click", () => {
        if (!canEdit || busy) return;
        watchlistOrderEditMode = !watchlistOrderEditMode;
        window.location.href = franchiseViewUrl();
      });
    container
      .querySelector("[data-franchise-local-rank-edit-toggle]")
      ?.addEventListener("click", () => {
        if (!canEdit || busy) return;
        localRankEditMode = !localRankEditMode;
        window.location.href = franchiseViewUrl();
      });
    window.createOrderEditController({
      container,
      scope: "watchlist",
      enabled: () => canEdit && watchlistOrderEditMode,
      rejectedMessage: ui(
        "Watchlist ordering moves are limited to the same interest tier.",
      ),
      commit: async (from, target, position) => {
        let fromRecord = watchlistEntries.find(
          (record) => record.item.id === from.id,
        );
        let toRecord = watchlistEntries.find(
          (record) => record.item.id === target.id,
        );
        if (!fromRecord || !toRecord)
          return {
            ok: false,
            reason: "Both films must exist in the watchlist.",
          };
        let fromTier = window.watchlistTierKey(
          fromRecord.item.tier,
          fromRecord.item.tier_modifier || fromRecord.item.tierModifier,
        );
        let toTier = window.watchlistTierKey(
          toRecord.item.tier,
          toRecord.item.tier_modifier || toRecord.item.tierModifier,
        );
        if (fromTier !== toTier)
          return {
            ok: false,
            reason:
              "Watchlist ordering moves are limited to the same interest tier.",
          };
        let tierItems = watchlistEntries
          .filter(
            (record) =>
              window.watchlistTierKey(
                record.item.tier,
                record.item.tier_modifier || record.item.tierModifier,
              ) === fromTier,
          )
          .map((record) => record.item)
          .sort(
            (a, b) => Number(a.order || 999999) - Number(b.order || 999999),
          );
        let toIndex = tierItems.findIndex((item) => item.id === target.id);
        let beforeId =
          position === "after" ? target.id : tierItems[toIndex - 1]?.id || null;
        let afterId =
          position === "after" ? tierItems[toIndex + 1]?.id || null : target.id;
        await window.moveSupabaseWatchlistItemWithinTier(
          from.id,
          tierItems,
          beforeId,
          afterId,
        );
        return { ok: true };
      },
      rerender: reload,
    });
    window.createOrderEditController({
      container,
      scope: "local-rank",
      enabled: () => canEdit && localRankEditMode,
      commit: async (from, target, position) => {
        let ok = await window.moveSupabaseLocalRankFilm(
          "franchise",
          franchise.id,
          implicitFilmIds,
          from.id,
          target.id,
          position,
        );
        return ok ? { ok: true } : { ok: false };
      },
      rerender: reload,
    });
    window.enhanceHorizontalScroll?.(container);
    finishRenderTimer?.(
      `${franchise.id}, ${entries.length} film(s), ${watchlistEntries.length} watchlist item(s)`,
    );
  }

  async function boot() {
    let access = await window.resolveSupabaseAccountGate();
    if (!access.allowed) {
      window.renderSupabaseAccountGate(access, container);
      return;
    }
    window.bindSupabaseEntityNoteEditor({
      container,
      entityKind: "franchise",
      entityKey: franchiseId,
      state: noteState,
      rerender: render,
    });
    window.bindSupabaseWatchlistBulkTierControl({
      container,
      entries: () =>
        (
          window.ensureFranchiseIndex({ includeCatalog: true })[franchiseId]
            ?.watchlistFilms || []
        )
          .map((entry) => window.findWatchlistItemById?.(entry.itemId))
          .filter(Boolean),
      onStart: () => {
        busy = true;
        render();
      },
      onError: (err) => {
        alert(err.message || String(err));
        busy = false;
        render();
      },
      rerender: reload,
    });
    try {
      await window.ensureOskarsData({
        domains: window.OSKARS_ENTRY_HYDRATION_DOMAINS,
      });
      franchiseIndex = window.ensureFranchiseIndex({ includeCatalog: true });
      franchise = franchiseIndex[franchiseId] || null;
      if (franchise && filmSort === "local") {
        let allTimeOrderedEntries = franchise.films
          .map((entry) => ({ entry, film: state.filmsById[entry.filmId] }))
          .filter((item) => item.film)
          .sort((left, right) =>
            window.compareByAllTimeRank(left, right, (item) => item.film),
          );
        let otherOrderedEntries = (franchise.otherFilms || [])
          .map((entry) => ({
            entry,
            film: (state.watchedOther || []).find(
              (film) => film.id === entry.filmId,
            ),
          }))
          .filter((item) => item.film)
          .sort((left, right) =>
            window.compareByAllTimeRank(left, right, (item) => item.film),
          );
        let implicitFilmIds = allTimeOrderedEntries
          .concat(otherOrderedEntries)
          .map((item) => item.film.supabaseFilmId);
        let stored = await window.loadSupabaseLocalRankOrder(
          "franchise",
          franchise.id,
        );
        let order = window.mergeSupabaseLocalRankOrder(stored, implicitFilmIds);
        localRankMap = new Map(
          order.map((filmId, index) => [filmId, index + 1]),
        );
      }
      if (franchise)
        noteState.note = await window.loadSupabaseEntityNote(
          "franchise",
          franchise.id,
        );
      if (franchise && collectionPageView === "awards")
        savedCollectionBallot = await window.loadSupabaseCollectionBallot(
          "franchise",
          franchise.id,
        );
      render();
    } catch (error) {
      container.innerHTML = `<section class="detail-empty"><h2>${escape(ui("Could not load this franchise"))}</h2><p>${escape(error.message || String(error))}</p></section>`;
    }
  }

  boot();
})();
