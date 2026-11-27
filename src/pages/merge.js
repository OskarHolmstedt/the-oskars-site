/**
 * @file Unified merge hub across Watchlist, Rewatchlist, Stashes, Watched Periods, and
 * Collections (issue #649). Unifies the hierarchical candidate-block
 * merge-sort workflow across interest tiers and watched period scopes
 * with a strict rating guard rail for watched films (shelf-by-shelf
 * comparisons, auto-passing non-overlapping shelves), and integrates
 * local-rank collection merges into a single multi-mode interface.
 */

(function () {
  let escape = window.pageEscape;
  let ui = window.uiText || ((text) => text);
  let container = document.getElementById("mergePage");

  let mode = "watchlist"; // "watchlist" | "rewatchlist" | "watched" | "collections" | "stash"
  let step = "setup"; // "setup" | "compare" | "preview" | "done"
  let session = null;
  let pairQueue = null;
  let isMutating = false;
  let applyResult = null;
  let dealtSide = null; // side picked since the last render, dealt in by it
  let filmDirectors = new Map();
  let pendingDirectorFetches = new Set();
  let autoApply =
    typeof localStorage !== "undefined" &&
    localStorage.getItem("oskars-merge-auto-apply") === "true";

  // Watchlist state
  let watchlistPicker = {
    tier: "",
    selectedTiers: null,
    decade: "",
    blockAId: "",
    blockBId: "",
  };

  // Stash state
  let stashPicker = {
    category: "watchlist",
    stashId: "",
    batches: [],
    name: "",
    tier: "",
    stashItems: [],
    activeItems: [],
    rawStash: [],
    isStashing: false,
    isUnstashing: false,
    error: "",
  };

  // Rewatchlist state
  let rewatchlistPicker = {
    tier: "",
    selectedTiers: null,
    decade: "",
    blockAId: "",
    blockBId: "",
  };

  // Watched state
  let watchedPicker = {
    rating: "",
    scopeType: "allTime", // "allTime" | "decades" | "centuries"
    scopeKey: "alltime",
    blockAId: "",
    blockBId: "",
  };
  let watchedRankingLoaded = null; // { rankingId, entries }

  // Collections state
  let collectionState = {
    collection: null, // { kind: "director"|"tag", id, name }
    searchResults: [],
    searchStatus: "",
    tagOptions: [],
    orderedFilmIds: [],
  };

  function initModeFromUrl() {
    let urlMode = window.pageQueryParam("mode");
    let tierParam =
      urlMode !== "stash" &&
      new URL(window.location.href).searchParams.has("tiers")
        ? window.pageQueryParam("tiers") || ""
        : window.pageQueryParam("tier") || null;
    let stashCategory = window.pageQueryParam("category");
    if (["watchlist", "rewatchlist", "watched"].includes(stashCategory)) {
      stashPicker.category = stashCategory;
    }
    stashPicker.stashId = window.pageQueryParam("stash") || "";
    let decadeParam = window.pageQueryParam("decade");
    watchedPicker.rating = window.pageQueryParam("rating") || "";
    if (tierParam != null) {
      let parsedTiers = tierParam
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean);
      let focusedTier = window.pageQueryParam("tier");
      let firstTier = parsedTiers.includes(focusedTier)
        ? focusedTier
        : parsedTiers[0] || "";
      watchlistPicker.tier = firstTier;
      watchlistPicker.selectedTiers = new Set(parsedTiers);
      rewatchlistPicker.tier = firstTier;
      rewatchlistPicker.selectedTiers = new Set(parsedTiers);
      stashPicker.tier = firstTier;
    }
    if (decadeParam) {
      watchlistPicker.decade = decadeParam;
      rewatchlistPicker.decade = decadeParam;
    }
    if (
      ["watchlist", "rewatchlist", "watched", "collections", "stash"].includes(
        urlMode,
      )
    ) {
      mode = urlMode;
      if (urlMode !== "watched") return;
    }
    let typeParam = window.pageQueryParam("type");
    let keyParam = window.pageQueryParam("key");
    if (typeParam || keyParam) {
      mode = "watched";
      let norm = window.normalizeSupabaseRankingReviewScopeType
        ? window.normalizeSupabaseRankingReviewScopeType(typeParam)
        : typeParam === "decades" || typeParam === "decade"
          ? "decades"
          : typeParam === "centuries" || typeParam === "century"
            ? "centuries"
            : "allTime";
      watchedPicker.scopeType = norm;
      watchedPicker.scopeKey = norm === "allTime" ? "alltime" : keyParam || "";
    } else {
      mode = urlMode === "watched" ? "watched" : "watchlist";
    }
  }

  async function ensureDataLoadedForMode(targetMode) {
    if (targetMode === "watchlist") {
      await window.loadSupabaseWorkspace({ parts: ["watchlist"] });
      await window.loadWatchlistOrdering();
      ensureWatchlistPickerDefaults();
      stashPicker.category = "watchlist";
      stashPicker.tier = watchlistPicker.tier;
      try {
        await ensureStashPickerDefaults();
      } catch (err) {
        stashPicker.error = err.message || String(err);
      }
    } else if (targetMode === "stash") {
      let category = stashPicker.category;
      await window.loadSupabaseWorkspace({
        parts: [category === "watchlist" ? "watchlist" : "watched"],
      });
      if (category === "watchlist") await window.loadWatchlistOrdering();
      else if (category === "rewatchlist") await window.loadRewatchOrdering();
      else await window.loadWatchedOrdering();
      await ensureStashPickerDefaults();
    } else if (targetMode === "rewatchlist") {
      await window.loadSupabaseWorkspace({ parts: ["watched"] });
      await window.loadRewatchOrdering();
      ensureRewatchlistPickerDefaults();
      stashPicker.category = "rewatchlist";
      stashPicker.tier = rewatchlistPicker.tier;
      try {
        await ensureStashPickerDefaults();
      } catch (err) {
        stashPicker.error = err.message || String(err);
      }
    } else if (targetMode === "watched") {
      await window.loadSupabaseWorkspace({ parts: ["watched"] });
      await window.loadWatchedOrdering();
      ensureWatchedPickerDefaults();
      await ensureWatchedRankingLoaded();
      stashPicker.category = "watched";
      stashPicker.tier = watchedPicker.rating || "";
      try {
        await ensureStashPickerDefaults();
      } catch (err) {
        stashPicker.error = err.message || String(err);
      }
    } else if (targetMode === "collections") {
      if (!collectionState.tagOptions.length) {
        try {
          let tags = await window.listSupabaseTags();
          collectionState.tagOptions = (tags || [])
            .slice()
            .sort((a, b) => (a.name || "").localeCompare(b.name || ""));
        } catch (err) {
          collectionState.tagOptions = [];
        }
      }
    }
  }

  async function setMode(newMode) {
    if (mode === newMode) return;
    if (
      newMode === "stash" &&
      ["watchlist", "rewatchlist", "watched"].includes(mode)
    ) {
      stashPicker.category = mode;
      stashPicker.stashId = "";
      stashPicker.tier = "";
    }
    mode = newMode;
    step = "setup";
    session = null;
    pairQueue = null;
    applyResult = null;
    let url = new URL(window.location.href);
    url.searchParams.set("mode", newMode);
    if (newMode !== "watched") {
      url.searchParams.delete("type");
      url.searchParams.delete("key");
    }
    if (
      newMode !== "watchlist" &&
      newMode !== "rewatchlist" &&
      newMode !== "stash"
    ) {
      url.searchParams.delete("tier");
      url.searchParams.delete("decade");
    }
    window.history.replaceState({}, "", url.toString());
    try {
      await ensureDataLoadedForMode(newMode);
      render();
    } catch (err) {
      container.innerHTML = `<section class="detail-empty"><h2>Could not load merge mode</h2><p>${escape(err.message || String(err))}</p></section>`;
    }
  }

  // --- Watchlist helpers ---

  function ensureWatchlistPickerDefaults() {
    if (watchlistPicker.selectedTiers == null) {
      watchlistPicker.selectedTiers = new Set(
        window.supabaseWatchlistTiersWithItems(),
      );
    }
    if (!watchlistPicker.selectedTiers.has(watchlistPicker.tier)) {
      watchlistPicker.tier =
        watchlistPicker.selectedTiers.values().next().value || "";
    }
    let blocks = window.watchlistOrderingBlocks(watchlistPicker.tier);
    let pool = blocks;
    if (watchlistPicker.decade) {
      let filtered = blocks.filter((b) =>
        b.years.some(
          (y) =>
            (window.getDecadeKey
              ? window.getDecadeKey(y)
              : `${Math.floor(y / 10) * 10}s`) === watchlistPicker.decade,
        ),
      );
      pool = filtered;
    }
    if (!pool.length) {
      watchlistPicker.blockAId = "";
      watchlistPicker.blockBId = "";
      return;
    }
    let hasA = pool.some((b) => b.id === watchlistPicker.blockAId);
    let hasB = pool.some((b) => b.id === watchlistPicker.blockBId);
    if (!hasA) watchlistPicker.blockAId = pool[0].id;
    if (!hasB || watchlistPicker.blockBId === watchlistPicker.blockAId) {
      watchlistPicker.blockBId =
        pool.find((b) => b.id !== watchlistPicker.blockAId)?.id || "";
    }
  }

  function effectiveWatchlistScopeItems(overrideTier = null) {
    let tier = overrideTier || watchlistPicker.tier;
    let blocks = window.watchlistOrderingBlocks(tier);
    let blockA = blocks.find((b) => b.id === watchlistPicker.blockAId);
    let blockB = blocks.find((b) => b.id === watchlistPicker.blockBId);
    let listA = blockA
      ? window
          .supabaseWatchlistTierItemsInOrder(tier)
          .filter((row) =>
            blockA.years.includes(window.watchlistOrderYear(row)),
          )
      : [];
    let listB = blockB
      ? window
          .supabaseWatchlistTierItemsInOrder(tier)
          .filter((row) =>
            blockB.years.includes(window.watchlistOrderYear(row)),
          )
      : [];
    return { listA, listB, blockA, blockB };
  }

  // --- Rewatchlist helpers ---

  function ensureRewatchlistPickerDefaults() {
    if (rewatchlistPicker.selectedTiers == null) {
      rewatchlistPicker.selectedTiers = new Set(
        window.supabaseRewatchTiersWithItems(),
      );
    }
    if (!rewatchlistPicker.selectedTiers.has(rewatchlistPicker.tier)) {
      rewatchlistPicker.tier =
        rewatchlistPicker.selectedTiers.values().next().value || "";
    }
    let blocks = window.rewatchOrderingBlocks(rewatchlistPicker.tier);
    let pool = blocks;
    if (rewatchlistPicker.decade) {
      let filtered = blocks.filter((b) =>
        b.decades.includes(rewatchlistPicker.decade),
      );
      pool = filtered;
    }
    if (!pool.length) {
      rewatchlistPicker.blockAId = "";
      rewatchlistPicker.blockBId = "";
      return;
    }
    let hasA = pool.some((b) => b.id === rewatchlistPicker.blockAId);
    let hasB = pool.some((b) => b.id === rewatchlistPicker.blockBId);
    if (!hasA) rewatchlistPicker.blockAId = pool[0].id;
    if (!hasB || rewatchlistPicker.blockBId === rewatchlistPicker.blockAId) {
      rewatchlistPicker.blockBId =
        pool.find((b) => b.id !== rewatchlistPicker.blockAId)?.id || "";
    }
  }

  function effectiveRewatchlistScopeItems(overrideTier = null) {
    let tier = overrideTier || rewatchlistPicker.tier;
    let blocks = window.rewatchOrderingBlocks(tier);
    let blockA = blocks.find((b) => b.id === rewatchlistPicker.blockAId);
    let blockB = blocks.find((b) => b.id === rewatchlistPicker.blockBId);
    let listA = blockA
      ? window
          .supabaseRewatchTierItemsInOrder(tier)
          .filter((row) => blockA.years.includes(window.rewatchOrderYear(row)))
      : [];
    let listB = blockB
      ? window
          .supabaseRewatchTierItemsInOrder(tier)
          .filter((row) => blockB.years.includes(window.rewatchOrderYear(row)))
      : [];
    return { listA, listB, blockA, blockB };
  }

  // --- Watched helpers ---

  function watchedRatings() {
    return [
      ...new Set(
        window
          .supabaseWatchedItemsInOrder()
          .map(window.supabaseRankingRatingKey),
      ),
    ];
  }

  function watchedBlocks() {
    return window.loadWatchedMergeBlocks(
      watchedPicker.scopeType,
      watchedPicker.scopeKey,
      undefined,
      watchedPicker.rating,
    );
  }

  async function ensureWatchedRankingLoaded() {
    let { scopeType, scopeKey } = watchedPicker;
    let workspace = window.getSupabaseWorkspace();
    let watched = workspace?.watched || [];
    try {
      if (window.prepareSupabasePeriodRanking) {
        watchedRankingLoaded = await window.prepareSupabasePeriodRanking(
          scopeKey,
          scopeType,
          watched,
        );
      } else {
        watchedRankingLoaded = await window.loadSupabaseRanking(
          scopeKey,
          scopeType,
        );
      }
    } catch (err) {
      watchedRankingLoaded = { rankingId: null, entries: [] };
    }
  }

  function ensureWatchedPickerDefaults() {
    let ratings = watchedRatings();
    if (!ratings.includes(watchedPicker.rating))
      watchedPicker.rating = ratings[0] || "";
    let scopes = window.supabaseWatchedScopes();
    if (!scopes.length) return;

    let matching = scopes.find(
      (s) =>
        s.type === watchedPicker.scopeType && s.key === watchedPicker.scopeKey,
    );
    if (!matching) {
      watchedPicker.scopeType = scopes[0].type;
      watchedPicker.scopeKey = scopes[0].key;
    }

    let blocks = watchedBlocks();
    if (!blocks.length) {
      watchedPicker.blockAId = "";
      watchedPicker.blockBId = "";
      return;
    }
    let hasA = blocks.some((b) => b.id === watchedPicker.blockAId);
    let hasB = blocks.some((b) => b.id === watchedPicker.blockBId);
    if (!hasA) watchedPicker.blockAId = blocks[0].id;
    if (!hasB || watchedPicker.blockBId === watchedPicker.blockAId) {
      watchedPicker.blockBId =
        blocks.find((b) => b.id !== watchedPicker.blockAId)?.id || "";
    }
  }

  function effectiveWatchedScopeItems() {
    let { scopeType, scopeKey, blockAId, blockBId } = watchedPicker;
    let blocks = watchedBlocks();
    let blockA = blocks.find((b) => b.id === blockAId);
    let blockB = blocks.find((b) => b.id === blockBId);
    let rankingEntries = watchedRankingLoaded?.entries || [];

    let listA = blockA
      ? window.supabaseWatchedBlockItems(
          scopeType,
          scopeKey,
          blockA.years,
          rankingEntries,
        )
      : [];
    let listB = blockB
      ? window.supabaseWatchedBlockItems(
          scopeType,
          scopeKey,
          blockB.years,
          rankingEntries,
        )
      : [];
    return {
      listA: listA.filter(
        (row) => window.supabaseRankingRatingKey(row) === watchedPicker.rating,
      ),
      listB: listB.filter(
        (row) => window.supabaseRankingRatingKey(row) === watchedPicker.rating,
      ),
      blockA,
      blockB,
    };
  }

  // --- Stash helpers ---

  function stashCategoryLabel() {
    return {
      watchlist: "Watchlist",
      rewatchlist: "Rewatchlist",
      watched: "Watched",
    }[stashPicker.category];
  }

  function stashScopeLabel(key) {
    return stashPicker.category === "watched"
      ? key === "unrated"
        ? "Unrated"
        : `${key.split("|")[0]}★${key.endsWith("plus") ? "+" : key.endsWith("minus") ? "−" : ""}`
      : `Tier ${key}`;
  }

  function stashActiveItems(key = null) {
    let category = stashPicker.category;
    let rows =
      category === "watchlist"
        ? window.supabaseWatchlistTierItemsInOrder(key || "all")
        : category === "rewatchlist"
          ? window.supabaseRewatchTierItemsInOrder(key || "all")
          : window
              .supabaseWatchedItemsInOrder()
              .filter(
                (row) => !key || window.supabaseRankingRatingKey(row) === key,
              );
    return rows.map((row) => ({
      ...row,
      position:
        category === "rewatchlist" ? row.rewatch_position : row.position,
      scope_key:
        category === "watched"
          ? window.supabaseRankingRatingKey(row)
          : window.watchlistTierKey(
              category === "rewatchlist" ? row.rewatch_tier : row.tier,
              category === "rewatchlist"
                ? row.rewatch_tier_modifier
                : row.tier_modifier,
            ),
    }));
  }

  function stashAvailableScopes() {
    let keys = new Set([
      ...stashPicker.rawStash.map((row) => row.scope_key),
      ...stashActiveItems()
        .filter((row) => row.position != null && row.position !== "")
        .map((row) => row.scope_key),
    ]);
    return stashPicker.category === "watched"
      ? [...keys].sort(
          (a, b) =>
            (window.supabaseRankingRatingSortValueFromKey
              ? window.supabaseRankingRatingSortValueFromKey(b)
              : 0) -
            (window.supabaseRankingRatingSortValueFromKey
              ? window.supabaseRankingRatingSortValueFromKey(a)
              : 0),
        )
      : window.watchlistExactTiers
        ? window.watchlistExactTiers().filter((key) => keys.has(key))
        : [...keys];
  }

  async function ensureStashPickerDefaults() {
    stashPicker.error = "";
    stashPicker.batches = [];
    stashPicker.rawStash = [];
    if (!window.loadSupabaseRankingStashes) {
      stashPicker.batches = [];
      stashPicker.rawStash = [];
      updateStashPickerItems();
      return;
    }
    stashPicker.batches =
      (await window.loadSupabaseRankingStashes(stashPicker.category)) || [];
    if (
      !stashPicker.batches.some((batch) => batch.id === stashPicker.stashId)
    ) {
      stashPicker.stashId = stashPicker.batches[0]?.id || "";
    }
    stashPicker.rawStash =
      stashPicker.batches.find((batch) => batch.id === stashPicker.stashId)
        ?.entries || [];
    let available = stashAvailableScopes();
    if (!available.includes(stashPicker.tier))
      stashPicker.tier = available[0] || "";
    updateStashPickerItems();
    let url = new URL(window.location.href);
    if (mode === "stash")
      url.searchParams.set("category", stashPicker.category);
    let params = [["stash", stashPicker.stashId]];
    if (mode === "stash") params.push(["tier", stashPicker.tier]);
    for (let [key, value] of params) {
      if (value) url.searchParams.set(key, value);
      else url.searchParams.delete(key);
    }
    window.history.replaceState({}, "", url.toString());
  }

  function updateStashPickerItems() {
    let workspace = window.getSupabaseWorkspace();
    let rows =
      stashPicker.category === "watchlist"
        ? workspace?.watchlist
        : workspace?.watched;
    let byId = new Map((rows || []).map((row) => [row.film_id, row]));
    stashPicker.stashItems = stashPicker.rawStash
      .filter((row) => row.scope_key === stashPicker.tier)
      .map((row) => ({ ...byId.get(row.film_id), ...row }));
    stashPicker.activeItems = stashActiveItems(stashPicker.tier).filter(
      (row) => row.position != null && row.position !== "",
    );
  }

  // --- Rendering UI ---

  function renderStashSection(category, currentScopeKey) {
    if (!window.loadSupabaseRankingStashes && !stashPicker.batches.length)
      return "";
    stashPicker.category = category;
    if (stashPicker.error) {
      return `<div class="merge-stash-card" role="status">Could not load stashes: ${escape(stashPicker.error)}. Reload to try again.</div>`;
    }
    let scopes = stashAvailableScopes();
    if (currentScopeKey) {
      stashPicker.tier = currentScopeKey;
    } else if (!stashPicker.tier || !scopes.includes(stashPicker.tier)) {
      stashPicker.tier = currentScopeKey || scopes[0] || "";
    }
    updateStashPickerItems();

    let canEdit = window.oskarsCapabilities?.().canEdit ?? true;
    let busy = stashPicker.isStashing || stashPicker.isUnstashing;
    let disabled = !canEdit || busy ? " disabled" : "";

    let { activeItems, tier, batches, stashId } = stashPicker;
    let totalActive = stashActiveItems().filter(
      (row) => row.position != null && row.position !== "",
    ).length;

    let currentBatch = batches.find((b) => b.id === stashId) || batches[0];
    let scopeLabel = stashScopeLabel(tier);

    let batchOptions = batches
      .map(
        (batch) =>
          `<option value="${escape(batch.id)}"${batch.id === stashId ? " selected" : ""}>${escape(batch.name)} (${batch.entries.length} films)</option>`,
      )
      .join("");

    let batchSelectHtml =
      batches.length > 1
        ? `<label class="merge-stash-switch-batch">Saved stash<select data-merge-stash-batch${disabled}>${batchOptions}</select></label>`
        : "";

    let hasAnyBatches = batches.length > 0;

    if (!hasAnyBatches) {
      return `<div class="merge-stash-card merge-stash-card--empty" data-merge-stash-panel>
        ${batchSelectHtml}
        <div class="merge-stash-header">
          <div class="merge-stash-title-group">
            <span class="merge-stash-icon" aria-hidden="true">📦</span>
            <span class="merge-stash-badge">Ranking Stashes &amp; Isolation</span>
          </div>
        </div>
        <div class="merge-stash-content">
          <p class="merge-stash-hint">Freeze current active rankings into a named stash to rank your next batch in isolation, then merge them back together without bias.</p>
          <div class="merge-stash-input-row">
            <label>New stash name: <input type="text" maxlength="100" data-merge-stash-name value="${escape(stashPicker.name)}" placeholder="e.g. Next batch or 1980s collection"${disabled}></label>
          </div>
          <div class="dialog-actions">
            ${activeItems.length ? `<button type="button" class="sort-order-button" data-merge-stash-tier-btn${disabled}>Stash active ${escape(scopeLabel)} (${activeItems.length})</button>` : ""}
            ${totalActive ? `<button type="button" class="sort-order-button sort-order-button--primary" data-merge-stash-all${disabled}>Stash all active rankings (${totalActive})</button>` : ""}
          </div>
        </div>
      </div>`;
    }

    // Build rich details for each saved batch
    let allTiers = window.watchlistExactTiers
      ? window.watchlistExactTiers()
      : [];
    let batchesWithMeta = batches.map((batch) => {
      let entries = batch.entries || [];
      let countByScope = new Map();
      for (let e of entries) {
        let key = e.scope_key || "all";
        countByScope.set(key, (countByScope.get(key) || 0) + 1);
      }
      let sortedScopes = [...countByScope.keys()].sort((a, b) => {
        let idxA = allTiers.indexOf(a);
        let idxB = allTiers.indexOf(b);
        if (idxA !== -1 && idxB !== -1) return idxA - idxB;
        if (idxA !== -1) return -1;
        if (idxB !== -1) return 1;
        return a.localeCompare(b);
      });
      return {
        batch,
        entries,
        totalCount: entries.length,
        isActive: batch.id === (currentBatch?.id || stashId),
        scopes: sortedScopes.map((sc) => ({
          key: sc,
          count: countByScope.get(sc),
          label: stashScopeLabel(sc),
        })),
      };
    });

    let batchCardsHtml = batchesWithMeta
      .map((bm) => {
        let pills = bm.scopes
          .map((sc) => {
            let letter = sc.key.charAt(0).toLowerCase();
            let isCurrentScope = sc.key === tier;
            return `<button type="button" class="stash-scope-pill tier-${letter}${isCurrentScope ? " is-current" : ""}" data-merge-stash-focus-scope="${escape(sc.key)}" title="View ${escape(sc.label)} (${sc.count} films)">
              <span class="stash-scope-pill-name">${escape(category === "watched" ? stashScopeLabel(sc.key) : sc.key)}</span>
              <small class="stash-scope-pill-count">${sc.count}</small>
            </button>`;
          })
          .join("");

        return `<div class="merge-stash-batch-card${bm.isActive ? " is-selected" : ""}" data-merge-stash-card="${escape(bm.batch.id)}">
          <div class="merge-stash-batch-card-top">
            <div class="merge-stash-batch-card-title">
              <span class="merge-stash-icon" aria-hidden="true">📦</span>
              <button type="button" class="watchlist-merge-text-action merge-stash-name" data-merge-stash-select-batch="${escape(bm.batch.id)}"${disabled}>${escape(bm.batch.name)}</button>
              ${bm.isActive ? '<span class="merge-stash-active-badge">Selected</span>' : ""}
            </div>
            <span class="merge-stash-batch-card-count">${bm.totalCount} films</span>
          </div>
          <div class="merge-stash-batch-card-scopes">
            ${pills}
          </div>
        </div>`;
      })
      .join("");

    let activeStashSection = "";
    if (currentBatch) {
      let entriesForScope = (currentBatch.entries || []).filter(
        (e) => e.scope_key === tier,
      );
      let scopeHasStash = entriesForScope.length > 0;
      let hasActiveFilms = activeItems.length > 0;

      let scopePositions = new Map();
      let previewRows = (currentBatch.entries || [])
        .slice(0, 100)
        .map((entry) => {
          let title = entry.films?.title || entry.film_id;
          let year = entry.films?.year || "";
          let scope = entry.scope_key || "";
          let letter = scope.charAt(0).toLowerCase();
          let ordinal = (scopePositions.get(scope) || 0) + 1;
          scopePositions.set(scope, ordinal);
          let pos = `#${ordinal}`;
          let inCurrentScope = scope === tier;
          return `<tr class="${inCurrentScope ? "is-in-scope" : ""}">
          <td><span class="stash-scope-pill tier-${letter}" style="padding: 2px 6px; font-size: 11px;">${escape(category === "watched" ? stashScopeLabel(scope) : scope)}</span></td>
          <td class="merge-stash-film-pos">${escape(pos)}</td>
          <td class="merge-stash-film-title"><strong>${escape(title)}</strong></td>
          <td class="merge-stash-film-year">${escape(year)}</td>
        </tr>`;
        })
        .join("");

      let previewMoreText =
        currentBatch.entries.length > 100
          ? `<p class="merge-stash-preview-more">Showing first 100 of ${currentBatch.entries.length} films</p>`
          : "";

      let scopeActionHtml;
      if (scopeHasStash && hasActiveFilms) {
        scopeActionHtml = `
          <div class="merge-stash-scope-alert merge-stash-scope-alert--ready">
            <p><strong>${entriesForScope.length} stashed films</strong> match selected <strong>${escape(scopeLabel)}</strong> (${activeItems.length} active ranked films ready to merge).</p>
            <div class="merge-stash-actions">
              <button type="button" class="sort-order-button sort-order-button--primary" data-merge-start data-merge-stash-start${disabled}>⚡ Merge stash with active rankings</button>
              <span class="merge-stash-hint">Merge to combine both orders; restoring requires an empty active shelf.</span>
            </div>
          </div>`;
      } else if (scopeHasStash && !hasActiveFilms) {
        scopeActionHtml = `
          <div class="merge-stash-scope-alert merge-stash-scope-alert--restore">
            <p><strong>${entriesForScope.length} stashed films</strong> in <strong>${escape(scopeLabel)}</strong> (0 active ranked films in this shelf).</p>
            <div class="merge-stash-actions">
              <button type="button" class="sort-order-button sort-order-button--primary" data-merge-unstash-tier${disabled}>Restore ${escape(scopeLabel)} (${entriesForScope.length})</button>
              <button type="button" class="watchlist-merge-text-action" data-merge-unstash-all${disabled}>Restore entire stash</button>
            </div>
          </div>`;
      } else {
        let availableScopePills =
          batchesWithMeta
            .find((b) => b.batch.id === currentBatch.id)
            ?.scopes.map((sc) => {
              let letter = sc.key.charAt(0).toLowerCase();
              return `<button type="button" class="stash-scope-pill tier-${letter}" data-merge-stash-focus-scope="${escape(sc.key)}">${escape(category === "watched" ? stashScopeLabel(sc.key) : sc.key)} (${sc.count})</button>`;
            })
            .join(" ") || "";

        scopeActionHtml = `
          <div class="merge-stash-scope-alert merge-stash-scope-alert--empty">
            <p>Selected <strong>${escape(scopeLabel)}</strong> has no films in this stash.</p>
            <div class="merge-stash-other-scopes">
              <span>This stash contains films in:</span>
              <div class="merge-stash-scope-buttons">${availableScopePills}</div>
            </div>
            <div class="merge-stash-actions" style="margin-top: 8px;">
              <button type="button" class="watchlist-merge-text-action" data-merge-unstash-all${disabled}>Restore entire stash (${currentBatch.entries.length} films)</button>
            </div>
          </div>`;
      }

      activeStashSection = `
        <div class="merge-stash-detail-panel">
          ${scopeActionHtml}
          <details class="merge-stash-films-preview">
            <summary class="merge-stash-films-summary">
              <span>Browse films in <strong>${escape(currentBatch.name)}</strong> (${currentBatch.entries.length} films)</span>
            </summary>
            <div class="merge-stash-films-table-wrap">
              <table class="merge-stash-films-table">
                <thead>
                  <tr>
                    <th>${category === "watched" ? "Rating" : "Tier"}</th>
                    <th>Position</th>
                    <th>Title</th>
                    <th>Year</th>
                  </tr>
                </thead>
                <tbody>
                  ${previewRows}
                </tbody>
              </table>
              ${previewMoreText}
            </div>
          </details>
        </div>`;
    }

    let freezeToolsHtml = `
      <details class="merge-stash-tools-details">
        <summary class="merge-stash-tools-summary">Freeze current rankings into a new stash</summary>
        <div class="merge-stash-tools-content">
          <p class="merge-stash-hint">Freeze current active rankings into a named stash snapshot so you can rank incoming films in isolation, then merge them back together.</p>
          <div class="merge-stash-input-row">
            <label>New stash name: <input type="text" maxlength="100" data-merge-stash-name value="${escape(stashPicker.name)}" placeholder="e.g. Next batch or 1980s collection"${disabled}></label>
          </div>
          <div class="dialog-actions">
            ${activeItems.length ? `<button type="button" class="sort-order-button" data-merge-stash-tier-btn${disabled}>Stash active ${escape(scopeLabel)} (${activeItems.length})</button>` : ""}
            ${totalActive ? `<button type="button" class="sort-order-button" data-merge-stash-all${disabled}>Stash all active rankings (${totalActive})</button>` : ""}
          </div>
        </div>
      </details>`;

    return `<div class="merge-stash-card merge-stash-card--active" data-merge-stash-panel>
      ${batchSelectHtml}
      <div class="merge-stash-header">
        <div class="merge-stash-title-group">
          <span class="merge-stash-icon" aria-hidden="true">📦</span>
          <span class="merge-stash-badge">Saved Stashes</span>
          <span class="merge-stash-sub-badge">${batches.length} batch${batches.length === 1 ? "" : "es"}</span>
        </div>
        ${batches.length > 1 ? `<span class="merge-stash-hint-small">Click a stash or tier pill to inspect</span>` : ""}
      </div>
      <div class="merge-stash-batch-list">
        ${batchCardsHtml}
      </div>
      ${activeStashSection}
      ${freezeToolsHtml}
    </div>`;
  }

  function getActiveTierPairs(picker, isRewatch = false) {
    let activeTiers = picker.selectedTiers
      ? [...picker.selectedTiers]
      : picker.tier
        ? [picker.tier]
        : [];

    let allPairs = [];
    let allRemainders = [];
    let allBlocks = [];
    let unfilteredBlocks = [];
    let tiersWithPairsCount = 0;

    for (let t of activeTiers) {
      let blocks = isRewatch
        ? window.rewatchOrderingBlocks(t)
        : window.watchlistOrderingBlocks(t);
      unfilteredBlocks.push(...blocks.map((block) => ({ ...block, tier: t })));
      if (picker.decade) {
        blocks = blocks.filter((b) =>
          b.years.some(
            (y) =>
              (window.getDecadeKey
                ? window.getDecadeKey(y)
                : `${Math.floor(y / 10) * 10}s`) === picker.decade,
          ),
        );
      }
      blocks.forEach((b) => {
        allBlocks.push({ ...b, tier: t });
      });

      let { pairs, remainder } = window.suggestShelfMergePairs(blocks);
      if (pairs.length > 0) {
        tiersWithPairsCount += 1;
        pairs.forEach((p) => {
          allPairs.push({
            ...p,
            tier: t,
            blockA: { ...p.blockA, tier: t },
            blockB: { ...p.blockB, tier: t },
          });
        });
      }
      if (remainder) {
        allRemainders.push({ ...remainder, tier: t });
      }
    }

    return {
      allPairs,
      allRemainders,
      allBlocks,
      unfilteredBlocks,
      tiersWithPairsCount,
      activeTiers,
    };
  }

  function updateTierSelection(picker) {
    let url = new URL(window.location.href);
    url.searchParams.delete("tier");
    url.searchParams.set("tiers", [...picker.selectedTiers].join(","));
    window.history.replaceState({}, "", url.toString());
    if (mode === "rewatchlist") ensureRewatchlistPickerDefaults();
    else ensureWatchlistPickerDefaults();
  }

  function renderTierToggles(currentMode) {
    let isRewatch = currentMode === "rewatchlist";
    let picker = isRewatch ? rewatchlistPicker : watchlistPicker;
    let allTiers = window.watchlistExactTiers
      ? window.watchlistExactTiers()
      : [
          "S+",
          "S",
          "S-",
          "A+",
          "A",
          "A-",
          "B+",
          "B",
          "B-",
          "C+",
          "C",
          "C-",
          "D+",
          "D",
          "D-",
          "E+",
          "E",
          "E-",
          "F+",
          "F",
          "F-",
        ];

    let getCount = isRewatch
      ? (t) => window.supabaseRewatchTierItemsInOrder(t).length
      : (t) => window.supabaseWatchlistTierItemsInOrder(t).length;

    let tierButtonsHtml = allTiers
      .map((tier) => {
        let count = getCount(tier);
        let active = picker.selectedTiers
          ? picker.selectedTiers.has(tier)
          : tier === picker.tier;
        let letter = tier.charAt(0).toLowerCase();
        let emptyClass = count === 0 ? " is-empty" : "";
        return `<button type="button" class="watchlist-tier-filter-button${active ? " is-active" : ""}${letter ? " tier-" + letter : ""}${emptyClass}" data-merge-tier-toggle="${escape(tier)}" aria-pressed="${active ? "true" : "false"}" title="Tier ${tier} (${count} films)"><span>${escape(tier)}</span><small>${count}</small></button>`;
      })
      .join("");

    let hiddenInput = isRewatch
      ? `<input type="hidden" data-merge-rewatchlist-tier value="${escape(picker.tier)}">`
      : `<input type="hidden" data-merge-watchlist-tier value="${escape(picker.tier)}">`;

    let activeCount = picker.selectedTiers
      ? picker.selectedTiers.size
      : picker.tier
        ? 1
        : 0;

    return `<div class="merge-sidebar-panel merge-tier-panel">
      ${hiddenInput}
      <div class="merge-sidebar-panel-header">
        <div class="merge-sidebar-panel-title-wrap">
          <span class="merge-sidebar-panel-title">Interest tiers</span>
          <span class="merge-sidebar-panel-count">${activeCount} active</span>
        </div>
        <div class="merge-tier-quick-actions">
          <button type="button" class="watchlist-merge-text-action" data-merge-tier-select-all title="Select populated tiers">Populated</button>
          <button type="button" class="watchlist-merge-text-action" data-merge-tier-select-every title="Select all 21 tiers">All</button>
          <button type="button" class="watchlist-merge-text-action" data-merge-tier-clear title="Clear tier selection">Clear</button>
        </div>
      </div>
      <div class="merge-tier-buttons-grid">
        ${tierButtonsHtml}
      </div>
    </div>`;
  }

  function renderDecadeButtons(currentMode, availableDecades, allBlocks) {
    let isRewatch = currentMode === "rewatchlist";
    let picker = isRewatch ? rewatchlistPicker : watchlistPicker;
    let selectedDecade = picker.decade || "";

    if (!availableDecades || !availableDecades.length) {
      return "";
    }

    let buttonsHtml = availableDecades
      .map((dec) => {
        let decBlocks = allBlocks.filter((b) =>
          b.years.some(
            (y) =>
              (window.getDecadeKey
                ? window.getDecadeKey(y)
                : `${Math.floor(y / 10) * 10}s`) === dec,
          ),
        );
        let isActive = dec === selectedDecade;
        let isComplete =
          decBlocks.length === 1 && decBlocks[0].isDecadeComplete;
        let statusBadge = isComplete
          ? `<span class="merge-decade-badge-complete" title="All films in decade united">✓</span>`
          : `<small class="merge-decade-count">${decBlocks.length}</small>`;

        return `<button type="button" class="merge-decade-button${isActive ? " is-active" : ""}" data-merge-decade-toggle="${escape(dec)}">
          <span class="merge-decade-label">${escape(dec)}</span>
          ${statusBadge}
        </button>`;
      })
      .join("");

    let allActive = !selectedDecade;

    return `<div class="merge-sidebar-panel merge-decade-panel">
      <div class="merge-sidebar-panel-header">
        <div class="merge-sidebar-panel-title-wrap">
          <span class="merge-sidebar-panel-title">Decade focus</span>
          <span class="merge-sidebar-panel-count">${selectedDecade || "All"}</span>
        </div>
        ${selectedDecade ? `<button type="button" class="watchlist-merge-text-action" data-merge-clear-decade>Show all</button>` : ""}
      </div>
      <div class="merge-decade-buttons-list">
        <button type="button" class="merge-decade-button${allActive ? " is-active" : ""}" data-merge-decade-toggle="all">
          <span class="merge-decade-label">All decades</span>
          <small class="merge-decade-count">${allBlocks.length}</small>
        </button>
        ${buttonsHtml}
      </div>
    </div>`;
  }

  function renderModeTabs() {
    return `<nav class="merge-mode-tabs" role="tablist" aria-label="Merge mode">
      ${[
        ["watchlist", "Watchlist"],
        ["rewatchlist", "Rewatchlist"],
        ["watched", "Watched Periods"],
        ["stash", "Stashes"],
        ["collections", "Collections"],
      ]
        .map(
          ([key, label]) =>
            `<button type="button" role="tab" aria-selected="${mode === key}" class="merge-tab ${mode === key ? "is-active" : ""}" data-merge-mode="${key}">${label}</button>`,
        )
        .join("")}
    </nav>`;
  }

  function renderWatchlistSetup() {
    let availableTiers = window.supabaseWatchlistTiersWithItems();
    let stashBatches = stashPicker.batches || [];
    if (!availableTiers.length && !stashBatches.length) {
      return `<div class="detail-empty">
        <h2>Nothing to merge yet</h2>
        <p>You need at least two items in the same interest tier to merge rankings.</p>
        <a href="period.html?view=watchlist" class="sort-order-button">Back to watchlist</a>
      </div>`;
    }

    let {
      allPairs,
      allRemainders,
      allBlocks,
      unfilteredBlocks,
      tiersWithPairsCount,
      activeTiers,
    } = getActiveTierPairs(watchlistPicker, false);

    let availableDecades = [
      ...new Set(
        unfilteredBlocks.flatMap((b) =>
          b.years
            .filter((y) => y > 0)
            .map((y) =>
              window.getDecadeKey
                ? window.getDecadeKey(y)
                : `${Math.floor(y / 10) * 10}s`,
            ),
        ),
      ),
    ].sort((a, b) => parseInt(a, 10) - parseInt(b, 10));

    let decadeOptions =
      `<option value="">All decades (${allBlocks.length} groups)</option>` +
      availableDecades
        .map((dec) => {
          let decBlocks = allBlocks.filter((b) =>
            b.years.some(
              (y) =>
                (window.getDecadeKey
                  ? window.getDecadeKey(y)
                  : `${Math.floor(y / 10) * 10}s`) === dec,
            ),
          );
          let selected = dec === watchlistPicker.decade ? " selected" : "";
          let isComplete =
            decBlocks.length === 1 && decBlocks[0].isDecadeComplete;
          let statusText = isComplete
            ? " · Complete"
            : ` · ${decBlocks.length} groups`;
          return `<option value="${escape(dec)}"${selected}>${escape(dec)}${statusText}</option>`;
        })
        .join("");

    let chipsHtml = allBlocks
      .map((b) => {
        let role =
          b.id === watchlistPicker.blockAId && b.tier === watchlistPicker.tier
            ? "Group A"
            : b.id === watchlistPicker.blockBId &&
                b.tier === watchlistPicker.tier
              ? "Group B"
              : "";
        let roleBadge = role
          ? `<span class="watchlist-merge-chip-role">${escape(role)}</span>`
          : "";
        let activeClass =
          b.id === watchlistPicker.blockAId && b.tier === watchlistPicker.tier
            ? " watchlist-merge-block-chip--group-a"
            : b.id === watchlistPicker.blockBId &&
                b.tier === watchlistPicker.tier
              ? " watchlist-merge-block-chip--group-b"
              : "";
        let decadeBadge = b.isDecadeComplete
          ? `<span class="watchlist-merge-decade-badge" title="Covers all films in ${escape(b.completeDecades.join(", "))} for this tier">${escape(b.completeDecades.join(", "))} complete</span>`
          : "";
        let splitBtn = !b.isSingle
          ? `<button type="button" class="watchlist-merge-block-split" data-merge-split-block="${escape(b.id)}" data-merge-tier="${escape(b.tier)}" aria-label="Split ${escape(b.label)} into single years">×</button>`
          : "";
        let tierBadge =
          activeTiers.length > 1
            ? `<span class="watchlist-merge-scope-badge">Tier ${escape(b.tier)}</span>`
            : "";
        return `<span class="watchlist-merge-block-chip${activeClass}">${roleBadge}${tierBadge}<strong class="watchlist-merge-block-label">${escape(b.label)}</strong> <span class="watchlist-merge-block-count">(${b.count})</span>${decadeBadge}${splitBtn}</span>`;
      })
      .join("");

    if (!allBlocks.length) {
      chipsHtml =
        activeTiers.length === 0
          ? `<p class="setup-year-section-empty">No tiers selected. Click tier buttons above to view candidate blocks.</p>`
          : `<p class="setup-year-section-empty">No films in candidate blocks for selected tier(s)${watchlistPicker.decade ? " in " + escape(watchlistPicker.decade) : ""}.</p>`;
    }

    let blockOptionsA = allBlocks
      .map((b) => {
        let selected =
          b.id === watchlistPicker.blockAId && b.tier === watchlistPicker.tier
            ? " selected"
            : "";
        let tierPrefix = activeTiers.length > 1 ? `[Tier ${b.tier}] ` : "";
        return `<option value="${escape(activeTiers.length > 1 ? `${b.id}::${b.tier}` : b.id)}"${selected}>${escape(tierPrefix)}${escape(b.label)} (${b.count} films)</option>`;
      })
      .join("");

    let blockOptionsB = allBlocks
      .filter((block) => block.tier === watchlistPicker.tier)
      .map((b) => {
        let selected =
          b.id === watchlistPicker.blockBId && b.tier === watchlistPicker.tier
            ? " selected"
            : "";
        let disabled =
          b.id === watchlistPicker.blockAId && b.tier === watchlistPicker.tier
            ? " disabled"
            : "";
        let tierPrefix = activeTiers.length > 1 ? `[Tier ${b.tier}] ` : "";
        return `<option value="${escape(activeTiers.length > 1 ? `${b.id}::${b.tier}` : b.id)}"${selected}${disabled}>${escape(tierPrefix)}${escape(b.label)} (${b.count} films)</option>`;
      })
      .join("");

    let { listA, listB } = effectiveWatchlistScopeItems(watchlistPicker.tier);
    let canEdit = window.oskarsCapabilities?.().canEdit ?? true;
    let validPair =
      watchlistPicker.blockAId &&
      watchlistPicker.blockBId &&
      watchlistPicker.blockAId !== watchlistPicker.blockBId &&
      listA.length > 0 &&
      listB.length > 0;

    let suggestedHtml = "";
    if (allPairs.length > 0) {
      let pairsListHtml = allPairs
        .map((p, idx) => {
          let tierBadge =
            activeTiers.length > 1
              ? `<span class="watchlist-merge-scope-badge">Tier ${escape(p.tier)}</span>`
              : "";
          return `<li class="watchlist-merge-suggested-item">
            <div class="watchlist-merge-suggested-item-info">
              <span class="watchlist-merge-pair-number">${idx + 1}</span>
              ${tierBadge}
              <strong class="watchlist-merge-block-label">${escape(p.blockA.label)}</strong>
              <span class="watchlist-merge-block-count">(${p.blockA.count} films)</span>
              <span class="watchlist-merge-pair-sep">⇄</span>
              <strong class="watchlist-merge-block-label">${escape(p.blockB.label)}</strong>
              <span class="watchlist-merge-block-count">(${p.blockB.count} films)</span>
            </div>
            <button type="button" class="watchlist-merge-text-action" data-merge-pair-index="${idx}"${canEdit ? "" : " disabled"}>Merge this pair</button>
          </li>`;
        })
        .join("");

      let remainderHtml = allRemainders.length
        ? allRemainders
            .map(
              (r) =>
                `<p class="watchlist-merge-suggested-remainder">Lone group: ${activeTiers.length > 1 ? `[Tier ${escape(r.tier)}] ` : ""}<strong>${escape(r.label)}</strong> (${r.count} films) · awaits next pass</p>`,
            )
            .join("")
        : "";

      let pairingTitle = watchlistPicker.decade
        ? `Suggested pairings (${escape(watchlistPicker.decade)})`
        : activeTiers.length > 1
          ? `Suggested pairings (${tiersWithPairsCount} tiers)`
          : "Suggested pairings";

      suggestedHtml = `<div class="watchlist-merge-suggested-card">
        <div class="watchlist-merge-suggested-header">
          <div>
            <span class="watchlist-merge-blocks-title">${pairingTitle}</span>
            <p class="watchlist-merge-suggested-meta">${allPairs.length === 1 ? "1 pair ready to merge" : `${allPairs.length} pairs ready to merge across active tiers`}</p>
          </div>
          <button type="button" class="sort-order-button sort-order-button--primary" data-merge-start-queue${canEdit ? "" : " disabled"}>Merge suggested pairs (${allPairs.length})</button>
        </div>
        <ol class="watchlist-merge-suggested-list">${pairsListHtml}</ol>
        ${remainderHtml}
      </div>`;
    } else if (allBlocks.length === 1 && watchlistPicker.decade) {
      let singleB = allBlocks[0];
      let completeMsg = singleB.isDecadeComplete
        ? `<strong>${escape(watchlistPicker.decade)} complete</strong> · 1 ordered group includes all films in this decade (<strong>${escape(singleB.label)}</strong>).`
        : `1 ordered group for ${escape(watchlistPicker.decade)} (<strong>${escape(singleB.label)}</strong>).`;
      suggestedHtml = `<div class="watchlist-merge-suggested-card watchlist-merge-suggested-card--complete">
        <p class="watchlist-merge-complete-note">${completeMsg}</p>
      </div>`;
    } else if (allBlocks.length === 1) {
      suggestedHtml = `<div class="watchlist-merge-suggested-card watchlist-merge-suggested-card--complete">
        <p class="watchlist-merge-complete-note">1 ordered group · All candidate groups for this tier are united into a single order.</p>
      </div>`;
    } else if (allBlocks.length === 0) {
      suggestedHtml = `<div class="watchlist-merge-suggested-card watchlist-merge-suggested-card--complete">
        <p class="watchlist-merge-complete-note">No candidate groups to merge for the selected tiers.</p>
      </div>`;
    }

    let allPendingShelves = [];
    for (let t of activeTiers) {
      let shelves = window
        .watchlistOrderingShelves(t)
        .filter((s) => !s.confirmed);
      shelves.forEach((s) => allPendingShelves.push({ ...s, tier: t }));
    }
    let pendingShelvesHtml = "";
    if (allPendingShelves.length) {
      let pendingCount = allPendingShelves.reduce(
        (sum, shelf) => sum + shelf.items.length,
        0,
      );
      let shelfLinks = allPendingShelves
        .map(
          (shelf) =>
            `<a class="merge-pending-shelf-link" href="${escape(window.watchlistYearOrderUrl(shelf.year, shelf.tier))}">${activeTiers.length > 1 ? `[Tier ${shelf.tier}] ` : ""}${escape(shelf.year || "Unknown year")} (${shelf.items.length})</a>`,
        )
        .join(" · ");
      pendingShelvesHtml = `<div class="merge-pending-shelves-banner">
        <div class="merge-pending-shelves-title">
          <span class="merge-pending-icon" aria-hidden="true">⚠️</span>
          <strong>${pendingCount} tiered films awaiting year ordering</strong>
        </div>
        <p class="merge-pending-shelves-desc">Order these shelves before merging groups: ${shelfLinks}</p>
      </div>`;
    }

    let customPairHtml =
      allBlocks.length >= 2
        ? `<div class="watchlist-merge-custom-section">
        <span class="watchlist-merge-blocks-title">Custom pair selection</span>
        <div class="watchlist-merge-scopes">
          <label>Group A
            <select data-merge-block="a">${blockOptionsA}</select>
          </label>
          <label>Group B
            <select data-merge-block="b">${blockOptionsB}</select>
          </label>
        </div>
        <div class="watchlist-merge-custom-footer">
          <span class="watchlist-merge-scope-count">Group A: ${listA.length} films · Group B: ${listB.length} films</span>
          <button type="button" class="sort-order-button" data-merge-start${validPair && canEdit ? "" : " disabled"}>Start custom merge</button>
        </div>
      </div>`
        : "";

    let advancedHtml = `<details class="watchlist-merge-advanced-details">
      <summary class="watchlist-merge-advanced-summary">
        <span>Candidate Groups &amp; Custom Pairing</span>
        <span class="watchlist-merge-advanced-count">${allBlocks.length} groups</span>
      </summary>
      <div class="watchlist-merge-advanced-content">
        <div class="watchlist-merge-blocks-overview">
          <div class="watchlist-merge-blocks-header">
            <span class="watchlist-merge-blocks-title">Candidate blocks${watchlistPicker.decade ? ` (${escape(watchlistPicker.decade)})` : " (merge sort)"}</span>
            <div class="watchlist-merge-blocks-actions">
              ${watchlistPicker.decade ? '<button type="button" class="watchlist-merge-text-action" data-merge-clear-decade>Show all decades</button>' : ""}
              <a class="sort-order-button" href="rankings.html?category=watchlist">Order year shelves</a>
              ${allBlocks.some((block) => !block.isSingle) ? '<button type="button" class="watchlist-merge-text-action" data-merge-reset-blocks>Reset current tier to single years</button>' : ""}
            </div>
          </div>
          <div class="watchlist-merge-blocks-chips">${chipsHtml}</div>
        </div>
        ${customPairHtml}
        <p class="watchlist-merge-rule-note">Interest tier guard rail active: comparisons only occur between films with the same exact tier refinement (e.g. S+, S, S-). Shelves with only one group auto-pass.</p>
      </div>
    </details>`;

    let hiddenDecadeSelect = availableDecades.length
      ? `<select data-merge-watchlist-decade style="display:none;">${decadeOptions}</select>`
      : "";

    return `<section class="watchlist-merge-setup" data-watchlist-merge-setup>
      <div class="merge-setup-layout">
        <div class="merge-setup-main">
          ${renderStashSection("watchlist", watchlistPicker.tier)}
          ${pendingShelvesHtml}
          ${suggestedHtml}
          ${advancedHtml}
        </div>
        <aside class="merge-setup-sidebar">
          ${renderTierToggles("watchlist")}
          ${renderDecadeButtons("watchlist", availableDecades, unfilteredBlocks)}
          ${hiddenDecadeSelect}
        </aside>
      </div>
    </section>`;
  }

  function renderStashSetup() {
    let scopes = stashAvailableScopes();
    let canEdit = window.oskarsCapabilities?.().canEdit ?? true;
    let busy = stashPicker.isStashing || stashPicker.isUnstashing;
    let disabled = !canEdit || busy ? " disabled" : "";
    updateStashPickerItems();
    let { stashItems, activeItems, tier, batches, stashId } = stashPicker;
    let totalActive = stashActiveItems().filter(
      (row) => row.position != null && row.position !== "",
    ).length;
    let options = scopes
      .map(
        (key) =>
          `<option value="${escape(key)}"${key === tier ? " selected" : ""}>${escape(stashScopeLabel(key))}</option>`,
      )
      .join("");
    let batchOptions = batches
      .map(
        (batch) =>
          `<option value="${escape(batch.id)}"${batch.id === stashId ? " selected" : ""}>${escape(batch.name)} (${batch.entries.length} films)</option>`,
      )
      .join("");
    return `<section class="watchlist-merge-setup" data-watchlist-merge-setup>
      <div class="watchlist-merge-scopes">
        <label>Ranking list<select data-merge-stash-category${disabled}>${["watchlist", "rewatchlist", "watched"].map((key) => `<option value="${key}"${key === stashPicker.category ? " selected" : ""}>${{ watchlist: "Watchlist", rewatchlist: "Rewatchlist", watched: "Watched" }[key]}</option>`).join("")}</select></label>
        ${batches.length ? `<label>Saved stash<select data-merge-stash-batch${disabled}>${batchOptions}</select></label>` : ""}
        ${scopes.length ? `<label>${stashPicker.category === "watched" ? "Exact rating" : "Exact tier"}<select data-merge-stash-tier${disabled}>${options}</select></label>` : ""}
      </div>
      <div class="watchlist-merge-suggested-card">
        <h2>${escape(stashCategoryLabel())} stashes</h2>
        <p>Freeze a sorted batch, rank your next batch, then merge them through comparisons. Each stash keeps its own order.</p>
        ${scopes.length ? `<p><strong>${escape(stashScopeLabel(tier))}</strong> · ${stashItems.length} stashed films · ${activeItems.length} active ranked films</p>` : `<p>No active ranked films or saved stashes yet. <a href="rankings.html?category=${stashPicker.category}">Rank some films first</a>.</p>`}
        ${stashItems.length && activeItems.length ? `<button type="button" class="sort-order-button sort-order-button--primary" data-merge-start${disabled}>Merge selected stash with active rankings</button>` : ""}
        ${stashItems.length && !activeItems.length ? `<button type="button" class="sort-order-button" data-merge-unstash-tier${disabled}>Restore ${escape(stashScopeLabel(tier))}</button>` : ""}
        ${stashItems.length && activeItems.length ? "<p>Restore requires an empty active shelf. Merge to combine both orders.</p>" : ""}
      </div>
      <div class="watchlist-merge-scopes">
        <label>New stash name<input type="text" maxlength="100" data-merge-stash-name value="${escape(stashPicker.name)}" placeholder="e.g. First filmography batch"${disabled}></label>
      </div>
      <div class="dialog-actions">
        ${activeItems.length ? `<button type="button" class="sort-order-button" data-merge-stash-tier-btn${disabled}>Stash ${escape(stashScopeLabel(tier))} (${activeItems.length})</button>` : ""}
        ${totalActive ? `<button type="button" class="sort-order-button" data-merge-stash-all${disabled}>Stash all active rankings (${totalActive})</button>` : ""}
        ${stashPicker.rawStash.length ? `<button type="button" class="watchlist-merge-text-action" data-merge-unstash-all${disabled}>Restore entire selected stash</button>` : ""}
        <a class="sort-order-button" href="rankings.html?category=${stashPicker.category}">Back to rankings</a>
      </div>
    </section>`;
  }

  function renderRewatchlistSetup() {
    let availableTiers = window.supabaseRewatchTiersWithItems();
    let stashBatches = stashPicker.batches || [];
    if (!availableTiers.length && !stashBatches.length) {
      return `<div class="detail-empty">
        <h2>Nothing to merge yet</h2>
        <p>You need at least two items in the same interest tier to merge rankings.</p>
        <a href="period.html?view=rewatch" class="sort-order-button">Back to rewatchlist</a>
      </div>`;
    }

    let {
      allPairs,
      allRemainders,
      allBlocks,
      unfilteredBlocks,
      tiersWithPairsCount,
      activeTiers,
    } = getActiveTierPairs(rewatchlistPicker, true);

    let availableDecades = [
      ...new Set(
        unfilteredBlocks.flatMap((b) =>
          b.years
            .filter((y) => y > 0)
            .map((y) =>
              window.getDecadeKey
                ? window.getDecadeKey(y)
                : `${Math.floor(y / 10) * 10}s`,
            ),
        ),
      ),
    ].sort((a, b) => parseInt(a, 10) - parseInt(b, 10));

    let decadeOptions =
      `<option value="">All decades (${allBlocks.length} groups)</option>` +
      availableDecades
        .map((dec) => {
          let decBlocks = allBlocks.filter((b) =>
            b.years.some(
              (y) =>
                (window.getDecadeKey
                  ? window.getDecadeKey(y)
                  : `${Math.floor(y / 10) * 10}s`) === dec,
            ),
          );
          let selected = dec === rewatchlistPicker.decade ? " selected" : "";
          let isComplete =
            decBlocks.length === 1 && decBlocks[0].isDecadeComplete;
          let statusText = isComplete
            ? " · Complete"
            : ` · ${decBlocks.length} groups`;
          return `<option value="${escape(dec)}"${selected}>${escape(dec)}${statusText}</option>`;
        })
        .join("");

    let chipsHtml = allBlocks
      .map((b) => {
        let role =
          b.id === rewatchlistPicker.blockAId &&
          b.tier === rewatchlistPicker.tier
            ? "Group A"
            : b.id === rewatchlistPicker.blockBId &&
                b.tier === rewatchlistPicker.tier
              ? "Group B"
              : "";
        let roleBadge = role
          ? `<span class="watchlist-merge-chip-role">${escape(role)}</span>`
          : "";
        let activeClass =
          b.id === rewatchlistPicker.blockAId &&
          b.tier === rewatchlistPicker.tier
            ? " watchlist-merge-block-chip--group-a"
            : b.id === rewatchlistPicker.blockBId &&
                b.tier === rewatchlistPicker.tier
              ? " watchlist-merge-block-chip--group-b"
              : "";
        let decadeBadge = b.isDecadeComplete
          ? `<span class="watchlist-merge-decade-badge" title="Covers all films in ${escape(b.completeDecades.join(", "))} for this tier">${escape(b.completeDecades.join(", "))} complete</span>`
          : "";
        let splitBtn = !b.isSingle
          ? `<button type="button" class="watchlist-merge-block-split" data-merge-split-block="${escape(b.id)}" data-merge-tier="${escape(b.tier)}" aria-label="Split ${escape(b.label)} into single years">×</button>`
          : "";
        let tierBadge =
          activeTiers.length > 1
            ? `<span class="watchlist-merge-scope-badge">Tier ${escape(b.tier)}</span>`
            : "";
        return `<span class="watchlist-merge-block-chip${activeClass}">${roleBadge}${tierBadge}<strong class="watchlist-merge-block-label">${escape(b.label)}</strong> <span class="watchlist-merge-block-count">(${b.count})</span>${decadeBadge}${splitBtn}</span>`;
      })
      .join("");

    if (!allBlocks.length) {
      chipsHtml =
        activeTiers.length === 0
          ? `<p class="setup-year-section-empty">No tiers selected. Click tier buttons above to view candidate blocks.</p>`
          : `<p class="setup-year-section-empty">No films in candidate blocks for selected tier(s)${rewatchlistPicker.decade ? " in " + escape(rewatchlistPicker.decade) : ""}.</p>`;
    }

    let blockOptionsA = allBlocks
      .map((b) => {
        let selected =
          b.id === rewatchlistPicker.blockAId &&
          b.tier === rewatchlistPicker.tier
            ? " selected"
            : "";
        let tierPrefix = activeTiers.length > 1 ? `[Tier ${b.tier}] ` : "";
        return `<option value="${escape(activeTiers.length > 1 ? `${b.id}::${b.tier}` : b.id)}"${selected}>${escape(tierPrefix)}${escape(b.label)} (${b.count} films)</option>`;
      })
      .join("");

    let blockOptionsB = allBlocks
      .filter((block) => block.tier === rewatchlistPicker.tier)
      .map((b) => {
        let selected =
          b.id === rewatchlistPicker.blockBId &&
          b.tier === rewatchlistPicker.tier
            ? " selected"
            : "";
        let disabled =
          b.id === rewatchlistPicker.blockAId &&
          b.tier === rewatchlistPicker.tier
            ? " disabled"
            : "";
        let tierPrefix = activeTiers.length > 1 ? `[Tier ${b.tier}] ` : "";
        return `<option value="${escape(activeTiers.length > 1 ? `${b.id}::${b.tier}` : b.id)}"${selected}${disabled}>${escape(tierPrefix)}${escape(b.label)} (${b.count} films)</option>`;
      })
      .join("");

    let { listA, listB } = effectiveRewatchlistScopeItems(
      rewatchlistPicker.tier,
    );
    let canEdit = window.oskarsCapabilities?.().canEdit ?? true;
    let validPair =
      rewatchlistPicker.blockAId &&
      rewatchlistPicker.blockBId &&
      rewatchlistPicker.blockAId !== rewatchlistPicker.blockBId &&
      listA.length > 0 &&
      listB.length > 0;

    let suggestedHtml = "";
    if (allPairs.length > 0) {
      let pairsListHtml = allPairs
        .map((p, idx) => {
          let tierBadge =
            activeTiers.length > 1
              ? `<span class="watchlist-merge-scope-badge">Tier ${escape(p.tier)}</span>`
              : "";
          return `<li class="watchlist-merge-suggested-item">
            <div class="watchlist-merge-suggested-item-info">
              <span class="watchlist-merge-pair-number">${idx + 1}</span>
              ${tierBadge}
              <strong class="watchlist-merge-block-label">${escape(p.blockA.label)}</strong>
              <span class="watchlist-merge-block-count">(${p.blockA.count} films)</span>
              <span class="watchlist-merge-pair-sep">⇄</span>
              <strong class="watchlist-merge-block-label">${escape(p.blockB.label)}</strong>
              <span class="watchlist-merge-block-count">(${p.blockB.count} films)</span>
            </div>
            <button type="button" class="watchlist-merge-text-action" data-merge-pair-index="${idx}"${canEdit ? "" : " disabled"}>Merge this pair</button>
          </li>`;
        })
        .join("");

      let remainderHtml = allRemainders.length
        ? allRemainders
            .map(
              (r) =>
                `<p class="watchlist-merge-suggested-remainder">Lone group: ${activeTiers.length > 1 ? `[Tier ${escape(r.tier)}] ` : ""}<strong>${escape(r.label)}</strong> (${r.count} films) · awaits next pass</p>`,
            )
            .join("")
        : "";

      let pairingTitle = rewatchlistPicker.decade
        ? `Suggested pairings (${escape(rewatchlistPicker.decade)})`
        : activeTiers.length > 1
          ? `Suggested pairings (${tiersWithPairsCount} tiers)`
          : "Suggested pairings";

      suggestedHtml = `<div class="watchlist-merge-suggested-card">
        <div class="watchlist-merge-suggested-header">
          <div>
            <span class="watchlist-merge-blocks-title">${pairingTitle}</span>
            <p class="watchlist-merge-suggested-meta">${allPairs.length === 1 ? "1 pair ready to merge" : `${allPairs.length} pairs ready to merge across active tiers`}</p>
          </div>
          <button type="button" class="sort-order-button sort-order-button--primary" data-merge-start-queue${canEdit ? "" : " disabled"}>Merge suggested pairs (${allPairs.length})</button>
        </div>
        <ol class="watchlist-merge-suggested-list">${pairsListHtml}</ol>
        ${remainderHtml}
      </div>`;
    } else if (allBlocks.length === 1 && rewatchlistPicker.decade) {
      let singleB = allBlocks[0];
      let completeMsg = singleB.isDecadeComplete
        ? `<strong>${escape(rewatchlistPicker.decade)} complete</strong> · 1 ordered group includes all films in this decade (<strong>${escape(singleB.label)}</strong>).`
        : `1 ordered group for ${escape(rewatchlistPicker.decade)} (<strong>${escape(singleB.label)}</strong>).`;
      suggestedHtml = `<div class="watchlist-merge-suggested-card watchlist-merge-suggested-card--complete">
        <p class="watchlist-merge-complete-note">${completeMsg}</p>
      </div>`;
    } else if (allBlocks.length === 1) {
      suggestedHtml = `<div class="watchlist-merge-suggested-card watchlist-merge-suggested-card--complete">
        <p class="watchlist-merge-complete-note">1 ordered group · All candidate groups for this tier are united into a single order.</p>
      </div>`;
    } else if (allBlocks.length === 0) {
      suggestedHtml = `<div class="watchlist-merge-suggested-card watchlist-merge-suggested-card--complete">
        <p class="watchlist-merge-complete-note">No candidate groups to merge for the selected tiers.</p>
      </div>`;
    }

    let allPendingShelves = [];
    for (let t of activeTiers) {
      let shelves = window
        .rewatchOrderingShelves(t)
        .filter((s) => !s.confirmed);
      shelves.forEach((s) => allPendingShelves.push({ ...s, tier: t }));
    }
    let pendingShelvesHtml = "";
    if (allPendingShelves.length) {
      let pendingCount = allPendingShelves.reduce(
        (sum, shelf) => sum + shelf.items.length,
        0,
      );
      let shelfLinks = allPendingShelves
        .map(
          (shelf) =>
            `<a class="merge-pending-shelf-link" href="${escape(window.periodRankingPageUrl("year", shelf.year, "rewatchlist", shelf.tier))}">${activeTiers.length > 1 ? `[Tier ${shelf.tier}] ` : ""}${escape(shelf.year || "Unknown year")} (${shelf.items.length})</a>`,
        )
        .join(" · ");
      pendingShelvesHtml = `<div class="merge-pending-shelves-banner">
        <div class="merge-pending-shelves-title">
          <span class="merge-pending-icon" aria-hidden="true">⚠️</span>
          <strong>${pendingCount} tiered films awaiting year ordering</strong>
        </div>
        <p class="merge-pending-shelves-desc">Order these shelves before merging groups: ${shelfLinks}</p>
      </div>`;
    }

    let customPairHtml =
      allBlocks.length >= 2
        ? `<div class="watchlist-merge-custom-section">
        <span class="watchlist-merge-blocks-title">Custom pair selection</span>
        <div class="watchlist-merge-scopes">
          <label>Group A
            <select data-merge-block="a">${blockOptionsA}</select>
          </label>
          <label>Group B
            <select data-merge-block="b">${blockOptionsB}</select>
          </label>
        </div>
        <div class="watchlist-merge-custom-footer">
          <span class="watchlist-merge-scope-count">Group A: ${listA.length} films · Group B: ${listB.length} films</span>
          <button type="button" class="sort-order-button" data-merge-start${validPair && canEdit ? "" : " disabled"}>Start custom merge</button>
        </div>
      </div>`
        : "";

    let advancedHtml = `<details class="watchlist-merge-advanced-details">
      <summary class="watchlist-merge-advanced-summary">
        <span>Candidate Groups &amp; Custom Pairing</span>
        <span class="watchlist-merge-advanced-count">${allBlocks.length} groups</span>
      </summary>
      <div class="watchlist-merge-advanced-content">
        <div class="watchlist-merge-blocks-overview">
          <div class="watchlist-merge-blocks-header">
            <span class="watchlist-merge-blocks-title">Candidate blocks${rewatchlistPicker.decade ? ` (${escape(rewatchlistPicker.decade)})` : " (merge sort)"}</span>
            <div class="watchlist-merge-blocks-actions">
              ${rewatchlistPicker.decade ? '<button type="button" class="watchlist-merge-text-action" data-merge-clear-decade>Show all decades</button>' : ""}
              <a class="sort-order-button" href="rankings.html?category=rewatchlist">Order year shelves</a>
              ${allBlocks.some((block) => !block.isSingle) ? '<button type="button" class="watchlist-merge-text-action" data-merge-reset-blocks>Reset current tier to single years</button>' : ""}
            </div>
          </div>
          <div class="watchlist-merge-blocks-chips">${chipsHtml}</div>
        </div>
        ${customPairHtml}
        <p class="watchlist-merge-rule-note">Interest tier guard rail active: comparisons only occur between films with the same exact tier refinement (e.g. S+, S, S-). Shelves with only one group auto-pass.</p>
      </div>
    </details>`;

    let hiddenDecadeSelect = availableDecades.length
      ? `<select data-merge-rewatchlist-decade style="display:none;">${decadeOptions}</select>`
      : "";

    return `<section class="watchlist-merge-setup" data-watchlist-merge-setup>
      <div class="merge-setup-layout">
        <div class="merge-setup-main">
          ${renderStashSection("rewatchlist", rewatchlistPicker.tier)}
          ${pendingShelvesHtml}
          ${suggestedHtml}
          ${advancedHtml}
        </div>
        <aside class="merge-setup-sidebar">
          ${renderTierToggles("rewatchlist")}
          ${renderDecadeButtons("rewatchlist", availableDecades, unfilteredBlocks)}
          ${hiddenDecadeSelect}
        </aside>
      </div>
    </section>`;
  }

  function renderWatchedSetup() {
    let scopes = window.supabaseWatchedScopes();
    if (!scopes.length) {
      return `<section data-watchlist-merge-setup>${renderStashSection("watched", stashPicker.tier)}<div class="detail-empty">
        <h2>Nothing to merge yet</h2>
        <p>You need rated watched films to merge period rankings.</p>
        <a href="films.html" class="sort-order-button">Browse films</a>
      </div></section>`;
    }

    let scopeOptions = scopes
      .map((s) => {
        let value = `${s.type}::${s.key}`;
        let selected =
          s.type === watchedPicker.scopeType && s.key === watchedPicker.scopeKey
            ? " selected"
            : "";
        return `<option value="${escape(value)}"${selected}>${escape(s.label)} (${s.count} rated films)</option>`;
      })
      .join("");

    let blocks = watchedBlocks();
    let hasMultiYear = blocks.some((b) => !b.isSingle);

    let chipsHtml = blocks.length
      ? blocks
          .map((b) => {
            let role =
              b.id === watchedPicker.blockAId
                ? "Group A"
                : b.id === watchedPicker.blockBId
                  ? "Group B"
                  : "";
            let roleBadge = role
              ? `<span class="watchlist-merge-chip-role">${escape(role)}</span>`
              : "";
            let activeClass =
              b.id === watchedPicker.blockAId
                ? " watchlist-merge-block-chip--group-a"
                : b.id === watchedPicker.blockBId
                  ? " watchlist-merge-block-chip--group-b"
                  : "";
            let splitBtn = !b.isSingle
              ? `<button type="button" class="watchlist-merge-block-split" data-merge-split-block="${escape(b.id)}" title="Split into single years" aria-label="Split ${escape(b.label)} into single years">×</button>`
              : "";
            return `<span class="watchlist-merge-block-chip${activeClass}">${roleBadge}<strong class="watchlist-merge-block-label">${escape(b.label)}</strong> <span class="watchlist-merge-block-count">(${b.count})</span>${splitBtn}</span>`;
          })
          .join("")
      : "<p>No candidate years in this scope.</p>";

    let blockOptionsA = blocks
      .map((b) => {
        let selected = b.id === watchedPicker.blockAId ? " selected" : "";
        return `<option value="${escape(b.id)}"${selected}>${escape(b.label)} (${b.count} films)</option>`;
      })
      .join("");

    let blockOptionsB = blocks
      .map((b) => {
        let selected = b.id === watchedPicker.blockBId ? " selected" : "";
        let disabled = b.id === watchedPicker.blockAId ? " disabled" : "";
        return `<option value="${escape(b.id)}"${selected}${disabled}>${escape(b.label)} (${b.count} films)</option>`;
      })
      .join("");

    let { listA, listB } = effectiveWatchedScopeItems();
    let canEdit = window.oskarsCapabilities?.().canEdit ?? true;
    let validPair =
      watchedPicker.blockAId &&
      watchedPicker.blockBId &&
      watchedPicker.blockAId !== watchedPicker.blockBId &&
      listA.length > 0 &&
      listB.length > 0;

    let { pairs, remainder } = window.suggestShelfMergePairs(blocks);

    let suggestedHtml = "";
    if (pairs.length > 0) {
      let pairsListHtml = pairs
        .map((p, idx) => {
          return `<li class="watchlist-merge-suggested-item">
            <div class="watchlist-merge-suggested-item-info">
              <span class="watchlist-merge-pair-number">${idx + 1}</span>
              <strong class="watchlist-merge-block-label">${escape(p.blockA.label)}</strong>
              <span class="watchlist-merge-block-count">(${p.blockA.count} films)</span>
              <span class="watchlist-merge-pair-sep">⇄</span>
              <strong class="watchlist-merge-block-label">${escape(p.blockB.label)}</strong>
              <span class="watchlist-merge-block-count">(${p.blockB.count} films)</span>
            </div>
            <button type="button" class="watchlist-merge-text-action" data-merge-pair-index="${idx}"${canEdit ? "" : " disabled"}>Merge this pair</button>
          </li>`;
        })
        .join("");

      let remainderHtml = remainder
        ? `<p class="watchlist-merge-suggested-remainder">Lone group: <strong>${escape(remainder.label)}</strong> (${remainder.count} films) · awaits next pass</p>`
        : "";

      suggestedHtml = `<div class="watchlist-merge-suggested-card">
        <div class="watchlist-merge-suggested-header">
          <div>
            <span class="watchlist-merge-blocks-title">Suggested pairings (${escape(watchedPicker.scopeKey)})</span>
            <p class="watchlist-merge-suggested-meta">${pairs.length === 1 ? "1 pair ready to merge" : `${pairs.length} pairs ready to merge`}</p>
          </div>
          <button type="button" class="sort-order-button sort-order-button--primary" data-merge-start-queue${canEdit ? "" : " disabled"}>Merge suggested pairs (${pairs.length})</button>
        </div>
        <ol class="watchlist-merge-suggested-list">${pairsListHtml}</ol>
        ${remainderHtml}
      </div>`;
    } else if (blocks.length === 1) {
      suggestedHtml = `<div class="watchlist-merge-suggested-card watchlist-merge-suggested-card--complete">
        <p class="watchlist-merge-complete-note">1 ordered group · All candidate groups for this scope are united into a single order.</p>
      </div>`;
    } else if (blocks.length < 2 && !blocks.length) {
      suggestedHtml = `<div class="watchlist-merge-suggested-card watchlist-merge-suggested-card--complete">
        <p class="watchlist-merge-complete-note">Confirm more year shelves to merge two groups. A single completed group needs no further merge.</p>
      </div>`;
    }

    let pendingShelves = window
      .watchedOrderingShelves(watchedPicker.rating)
      .filter((shelf) => !shelf.confirmed);
    let pendingShelvesHtml = "";
    if (pendingShelves.length) {
      let pendingCount = pendingShelves.reduce(
        (sum, shelf) => sum + shelf.items.length,
        0,
      );
      let shelfLinks = pendingShelves
        .map(
          (shelf) =>
            `<a class="merge-pending-shelf-link" href="rank-year.html?year=${shelf.year}&amp;category=watched">${escape(shelf.year || "Unknown year")} (${shelf.items.length})</a>`,
        )
        .join(" · ");
      pendingShelvesHtml = `<div class="merge-pending-shelves-banner">
        <div class="merge-pending-shelves-title">
          <span class="merge-pending-icon" aria-hidden="true">⚠️</span>
          <strong>${pendingCount} rated films awaiting year ordering</strong>
        </div>
        <p class="merge-pending-shelves-desc">Order these shelves before merging groups: ${shelfLinks}</p>
      </div>`;
    }

    let customPairHtml =
      blocks.length >= 2
        ? `<div class="watchlist-merge-custom-section">
        <span class="watchlist-merge-blocks-title">Custom pair selection</span>
        <div class="watchlist-merge-scopes">
          <label>Group A
            <select data-merge-block="a">${blockOptionsA}</select>
          </label>
          <label>Group B
            <select data-merge-block="b">${blockOptionsB}</select>
          </label>
        </div>
        <div class="watchlist-merge-custom-footer">
          <span class="watchlist-merge-scope-count">Group A: ${listA.length} films · Group B: ${listB.length} films</span>
          <button type="button" class="sort-order-button" data-merge-start${validPair && canEdit ? "" : " disabled"}>Start custom merge</button>
        </div>
      </div>`
        : "";

    let advancedHtml = `<details class="watchlist-merge-advanced-details">
      <summary class="watchlist-merge-advanced-summary">
        <span>Candidate Groups &amp; Custom Pairing</span>
        <span class="watchlist-merge-advanced-count">${blocks.length} groups</span>
      </summary>
      <div class="watchlist-merge-advanced-content">
        <div class="watchlist-merge-blocks-overview">
          <div class="watchlist-merge-blocks-header">
            <span class="watchlist-merge-blocks-title">Candidate blocks (${escape(watchedPicker.scopeKey)})</span>
            <div class="watchlist-merge-blocks-actions">
              ${hasMultiYear ? `<button type="button" class="watchlist-merge-text-action" data-merge-reset-blocks>Reset to single years</button>` : ""}
            </div>
          </div>
          <div class="watchlist-merge-blocks-chips">${chipsHtml}</div>
        </div>
        ${customPairHtml}
        <p class="watchlist-merge-rule-note">Rating guard rail active: comparisons only occur between films with the same exact rating. Shelves with only one group auto-pass.</p>
      </div>
    </details>`;

    let ratingButtons = watchedRatings()
      .map((key) => {
        let isActive = key === watchedPicker.rating;
        let label = key === "unrated" ? "Unrated" : key.replace("|", "★ ");
        return `<button type="button" class="merge-decade-button${isActive ? " is-active" : ""}" data-merge-watched-rating-toggle="${escape(key)}">
          <span class="merge-decade-label">${escape(label)}</span>
        </button>`;
      })
      .join("");

    return `<section class="watchlist-merge-setup" data-watchlist-merge-setup>
      <div class="merge-setup-layout">
        <div class="merge-setup-main">
          ${renderStashSection("watched", watchedPicker.rating)}
          ${pendingShelvesHtml}
          ${suggestedHtml}
          ${advancedHtml}
        </div>
        <aside class="merge-setup-sidebar">
          <div class="merge-sidebar-panel">
            <div class="merge-sidebar-panel-header">
              <span class="merge-sidebar-panel-title">Period scope</span>
            </div>
            <div class="watchlist-merge-scopes">
              <label>Scope
                <select data-merge-watched-scope>${scopeOptions}</select>
              </label>
            </div>
          </div>
          <div class="merge-sidebar-panel">
            <div class="merge-sidebar-panel-header">
              <span class="merge-sidebar-panel-title">Rating shelf</span>
            </div>
            <select data-merge-watched-rating style="display:none;">${watchedRatings()
              .map(
                (key) =>
                  `<option value="${escape(key)}"${key === watchedPicker.rating ? " selected" : ""}>${escape(key === "unrated" ? "Unrated" : key.replace("|", "★ "))}</option>`,
              )
              .join("")}</select>
            <div class="merge-decade-buttons-list">
              ${ratingButtons}
            </div>
          </div>
        </aside>
      </div>
    </section>`;
  }

  async function chooseCollection(kind, id) {
    try {
      let rankKind = kind === "director" ? "person" : "tag";
      let loaded = await window.loadSupabaseLocalRankCollectionFilms(
        rankKind,
        id,
      );
      if (!loaded) throw new Error("Collection not found.");
      let films = [...loaded.films].sort((left, right) =>
        String(left.title).localeCompare(String(right.title)),
      );
      if (kind === "director") {
        films.forEach((film) => {
          if (film) film.director = loaded.name;
        });
      }
      let storedOrder = await window.loadSupabaseLocalRankOrder(rankKind, id);
      let filmById = new Map(films.map((film) => [film.id, film]));
      collectionState.orderedFilmIds = window
        .mergeSupabaseLocalRankOrder(
          storedOrder,
          films.map((film) => film.id),
        )
        .map((filmId) => filmById.get(filmId));
      collectionState.collection = { kind, id, name: loaded.name };
      step = "setup";
      session = null;
      render();
    } catch (error) {
      alert(error.message || String(error));
    }
  }

  function renderCollectionsSetup() {
    let col = collectionState.collection;
    if (!col) {
      let tagList = collectionState.tagOptions.length
        ? `<ul class="watchlist-search-results">${collectionState.tagOptions
            .map(
              (tag) =>
                `<li><span>${escape(tag.name)}</span><button type="button" data-pick-tag="${escape(tag.id)}">Choose</button></li>`,
            )
            .join("")}</ul>`
        : "<p>You have no tags yet.</p>";

      return `<section class="card">
        <h2>Merge a director's local rank</h2>
        <form data-director-search>
          <label>Search directors<input type="text" name="query" placeholder="Director name" autocomplete="off"></label>
          <button type="submit">Search</button>
        </form>
        ${collectionState.searchStatus ? `<p>${escape(collectionState.searchStatus)}</p>` : ""}
        ${
          collectionState.searchResults.length
            ? `<ul class="watchlist-search-results">${collectionState.searchResults
                .map(
                  (person) =>
                    `<li><span>${escape(person.name)}</span><button type="button" data-pick-director="${escape(person.id)}">Choose</button></li>`,
                )
                .join("")}</ul>`
            : ""
        }
      </section>
      <section class="card">
        <h2>Or merge a tag's local rank</h2>
        ${tagList}
      </section>`;
    }

    let films = collectionState.orderedFilmIds;
    if (films.length < 2) {
      return `<div class="detail-empty">
        <h2>Nothing to merge yet</h2>
        <p>This collection needs at least two films to merge.</p>
        <button type="button" class="sort-order-button" data-merge-back-collection>Back to collections</button>
      </div>`;
    }

    let mid = Math.ceil(films.length / 2);
    let canEdit = window.oskarsCapabilities?.().canEdit ?? true;
    return `<section class="watchlist-merge-setup" data-watchlist-merge-setup>
      <p>Splits <strong>${escape(col.name)}</strong>'s current order into two halves, then interleaves them pairwise.</p>
      <p class="watchlist-merge-scope-count">Group A: ${mid} films · Group B: ${films.length - mid} films</p>
      <div class="dialog-actions">
        <button type="button" class="sort-order-button" data-merge-start${canEdit ? "" : " disabled"}>Start merge</button>
        <button type="button" class="sort-order-button" data-merge-back-collection>Change collection</button>
      </div>
    </section>`;
  }

  function resolveFilmDirector(film, row = {}) {
    let f = film || row.films || row.film || row;
    if (!f) return "";
    if (typeof f.director === "string" && f.director.trim()) {
      return f.director.trim();
    }
    if (Array.isArray(f.directors) && f.directors.length) {
      return f.directors.filter(Boolean).join(", ");
    }
    if (Array.isArray(f.credits)) {
      let directorCredits = f.credits.filter((c) => c.role === "director");
      let names = directorCredits
        .map((c) => c.people?.name || c.name)
        .filter(Boolean);
      if (names.length) return names.join(", ");
    }
    let filmId = f.id || f.supabaseFilmId || row.film_id;
    if (filmId && filmDirectors.has(filmId)) {
      return filmDirectors.get(filmId);
    }
    let stateFilm = filmId && window.state?.filmsById?.[filmId];
    if (stateFilm) {
      if (typeof stateFilm.director === "string" && stateFilm.director.trim()) {
        return stateFilm.director.trim();
      }
      if (Array.isArray(stateFilm.directors) && stateFilm.directors.length) {
        return stateFilm.directors.filter(Boolean).join(", ");
      }
    }
    if (
      collectionState.collection?.kind === "director" &&
      collectionState.collection.name
    ) {
      return collectionState.collection.name;
    }
    return "";
  }

  async function ensureFilmDirectors(filmIds) {
    let missingIds = [...new Set(filmIds)].filter(
      (id) => id && !filmDirectors.has(id),
    );
    if (!missingIds.length) return;
    try {
      if (window.loadSupabaseFilmDirectors) {
        let loaded = await window.loadSupabaseFilmDirectors(missingIds);
        if (loaded instanceof Map) {
          for (let [id, names] of loaded.entries()) {
            filmDirectors.set(
              id,
              Array.isArray(names) ? names.join(", ") : names,
            );
          }
          // Films the query returned no credits for must still be marked
          // resolved, or every render re-triggers the same fetch forever.
          for (let id of missingIds) {
            if (!filmDirectors.has(id)) filmDirectors.set(id, "");
          }
        }
      }
    } catch (err) {
      // Non-fatal fallback
    }
  }

  function triggerDirectorFetch(filmId) {
    if (
      !filmId ||
      filmDirectors.has(filmId) ||
      pendingDirectorFetches.has(filmId)
    )
      return;
    pendingDirectorFetches.add(filmId);
    ensureFilmDirectors([filmId])
      .then(() => {
        pendingDirectorFetches.delete(filmId);
        if (step === "compare") render();
      })
      .catch(() => {
        pendingDirectorFetches.delete(filmId);
      });
  }

  function renderCompareCard(row, side, meta = {}) {
    let film = row.films || row.film || row;
    let posterUrl = film.poster_url || film.poster?.url;
    let posterHtml = posterUrl
      ? `<figure class="film-poster film-poster--card"><img src="${escape(posterUrl)}" alt="Poster for ${escape(film.title || "film")}" loading="lazy" decoding="async"></figure>`
      : `<figure class="film-poster film-poster--card film-poster--fallback"><div class="film-poster-placeholder-art" aria-hidden="true">🎬</div></figure>`;
    let remaining = meta.remaining;
    let upcoming = meta.upcoming || [];
    let isStash = mode === "stash" || session?.isStashMerge;
    let groupLabel = isStash
      ? side === "a"
        ? "Stashed Ranking"
        : "New Batch"
      : side === "a"
        ? "Group A"
        : "Group B";
    let keyHint = side === "a" ? "←" : "→";
    let countLabel = Number.isInteger(remaining)
      ? window.uiCount?.(remaining, "film", "films") || `${remaining} films`
      : "";

    let ratingHtml = "";
    if (
      (mode === "watched" ||
        (mode === "stash" && stashPicker.category === "watched")) &&
      row.rating
    ) {
      let renderedStars = window.renderFilmRating?.(row) || `${row.rating}★`;
      ratingHtml = `<span class="watched-merge-card-rating">${escape(renderedStars)}</span>`;
    } else if (
      (mode === "watchlist" ||
        (mode === "stash" && stashPicker.category === "watchlist")) &&
      row.tier
    ) {
      ratingHtml = window.renderWatchlistTierBadge
        ? window.renderWatchlistTierBadge(row.tier, {
            escape,
            modifier: row.tier_modifier,
          })
        : "";
    } else if (
      (mode === "rewatchlist" ||
        (mode === "stash" && stashPicker.category === "rewatchlist")) &&
      row.rewatch_tier
    ) {
      ratingHtml = window.renderWatchlistTierBadge
        ? window.renderWatchlistTierBadge(row.rewatch_tier, {
            escape,
            modifier: row.rewatch_tier_modifier,
          })
        : "";
    }

    let deckUnderlayHtml = window.renderMergeDeckUnderlay(
      upcoming,
      side,
      escape,
    );

    let director = resolveFilmDirector(film, row);
    let filmId = film.id || film.supabaseFilmId || row.film_id;
    if (!director && filmId) triggerDirectorFetch(filmId);
    let directorHtml = director
      ? `<div class="watchlist-merge-card-director" title="${escape(director)}">${escape(ui("by"))} ${escape(director)}</div>`
      : "";

    return `<article class="watchlist-card watchlist-merge-choice-card" data-watchlist-merge-pick="${side}" tabindex="0" role="button" aria-label="${escape(film.title || "film")}">
      ${deckUnderlayHtml}
      <div class="watchlist-merge-card-header">
        <span class="watchlist-merge-group-badge">${escape(groupLabel)}</span>
        ${countLabel ? `<span class="watchlist-merge-deck-count">${escape(countLabel)}</span>` : ""}
      </div>
      <div class="watchlist-merge-card-poster">
        ${posterHtml}
      </div>
      <div class="watchlist-merge-card-meta">
        <h3>${escape(film.title || "Unknown film")}</h3>
        <div class="watchlist-merge-card-subline">
          <span class="film-year">(${escape(film.year || "—")})</span>
          ${ratingHtml}
        </div>
        ${directorHtml}
      </div>
      <div class="watchlist-merge-card-footer">
        <span class="watchlist-merge-pick-cue"><kbd>${keyHint}</kbd> Choose</span>
      </div>
    </article>`;
  }

  function renderCompareStep() {
    let queueIndicator = "";
    if (pairQueue && pairQueue.pairs?.length > 1) {
      let currentNum = pairQueue.currentIndex + 1;
      let totalNum = pairQueue.pairs.length;
      let currentPair = pairQueue.pairs[pairQueue.currentIndex];
      let tierBadge = currentPair?.tier
        ? `<span class="watchlist-merge-scope-badge">Tier ${escape(currentPair.tier)}</span>`
        : "";
      queueIndicator = `<div class="merge-queue-indicator">
        <span class="merge-queue-badge">Pair ${currentNum} of ${totalNum}</span>
        ${tierBadge}
        <span class="merge-queue-names">${escape(currentPair?.labelA || "")} &amp; ${escape(currentPair?.labelB || "")}</span>
      </div>`;
    }
    let shelfHeader = "";
    let isStash = mode === "stash" || session?.isStashMerge;
    if (isStash) {
      let progress =
        session.maxComparisons > 0
          ? `Comparison ${session.comparisonCount + 1} of max ${session.maxComparisons}`
          : "Final comparison";
      shelfHeader = `<div class="merge-shelf-indicator">
        <span class="merge-shelf-badge">${escape(stashScopeLabel(session.tier))} Pop Merge · ${escape(progress)}</span>
        <span class="merge-shelf-hint">Auto-drains remaining tail when either queue empties</span>
      </div>`;
    } else if (
      (mode === "watched" || mode === "watchlist" || mode === "rewatchlist") &&
      session?.shelfLabel
    ) {
      let currentIdx = (session.currentShelfIndex || 0) + 1;
      let totalShelves = (session.shelves || []).length;
      let hintText =
        mode === "watched"
          ? "Only comparing films with this exact rating"
          : "Only comparing films with this exact interest tier";
      shelfHeader = `<div class="merge-shelf-indicator">
        <span class="merge-shelf-badge">Shelf ${currentIdx} of ${totalShelves}: ${escape(session.shelfLabel)}</span>
        <span class="merge-shelf-hint">${escape(hintText)}</span>
      </div>`;
    }
    return `${queueIndicator}${shelfHeader}${window.renderMergeCompareStep(session, renderCompareCard, { escape })}`;
  }

  function renderPreview() {
    let queueIndicator = "";
    if (pairQueue && pairQueue.pairs?.length > 1) {
      let currentNum = pairQueue.currentIndex + 1;
      let totalNum = pairQueue.pairs.length;
      let currentPair = pairQueue.pairs[pairQueue.currentIndex];
      queueIndicator = `<div class="merge-queue-indicator">
        <span class="merge-queue-badge">Pair ${currentNum} of ${totalNum}</span>
        <span class="merge-queue-names">${escape(currentPair?.labelA || "")} &amp; ${escape(currentPair?.labelB || "")}</span>
      </div>`;
    }

    let autopassNote =
      session?.history?.length === 0
        ? `<p class="watchlist-merge-autopass-note">All shelves auto-passed (non-overlapping tier or rating refinements).</p>`
        : "";

    let itemsHtml = session.merged
      .map((row) => {
        let film = row.films || row.film || row;
        let ratingSuffix = "";
        if (mode === "watched" && row.rating) {
          let stars = window.renderFilmRating?.(row) || `${row.rating}★`;
          ratingSuffix = ` · <strong>${escape(stars)}</strong>`;
        }
        return `<li>${escape(film.title || "Unknown film")} <small>(${escape(film.year || "—")})</small>${ratingSuffix}</li>`;
      })
      .join("");

    return `<section class="watchlist-merge-preview" data-watchlist-merge-preview>
      ${queueIndicator}
      <h2>Merged order</h2>
      ${autopassNote}
      <p>This becomes the new relative order for these films; every other film keeps its existing position.</p>
      <ol class="watchlist-merge-preview-list">${itemsHtml}</ol>
      <div class="watchlist-merge-preview-actions">
        <button type="button" class="sort-order-button" data-merge-apply autofocus>Use this order</button>
        <button type="button" class="sort-order-button" data-merge-restart>Start over</button>
        <label class="watchlist-merge-auto-apply-label" title="Skip this confirmation screen for future merges">
          <input type="checkbox" data-merge-auto-apply ${autoApply ? "checked" : ""}> Auto-apply in future
        </label>
      </div>
    </section>`;
  }

  function renderDone() {
    let unitedNote = session?.unitedBlockLabel
      ? `<p class="watchlist-merge-united-note">United into candidate group <strong>${escape(session.unitedBlockLabel)}</strong>.</p>`
      : "";

    let backLink =
      mode === "stash" || session?.isStashMerge
        ? `<button type="button" class="sort-order-button" data-merge-again>Back to merge setup</button>`
        : mode === "watchlist"
          ? `<a href="period.html?view=watchlist" class="sort-order-button">Back to watchlist</a>`
          : mode === "rewatchlist"
            ? `<a href="period.html?view=rewatch" class="sort-order-button">Back to rewatchlist</a>`
            : mode === "watched"
              ? `<a href="period.html?type=${escape(watchedPicker.scopeType)}&key=${escape(watchedPicker.scopeKey)}" class="sort-order-button">Back to ${escape(watchedPicker.scopeKey)}</a>`
              : `<button type="button" class="sort-order-button" data-merge-back-collection>Back to collections</button>`;

    let actionsHtml;
    let statusNote = "";

    if (pairQueue && pairQueue.currentIndex + 1 < pairQueue.pairs.length) {
      let nextPair = pairQueue.pairs[pairQueue.currentIndex + 1];
      let nextIndex = pairQueue.currentIndex + 2;
      let totalCount = pairQueue.pairs.length;
      actionsHtml = `<button type="button" class="sort-order-button" data-merge-next-pair autofocus>Merge next pair: ${escape(nextPair.labelA)} &amp; ${escape(nextPair.labelB)} (${nextIndex} of ${totalCount}) →</button>
        <button type="button" class="sort-order-button" data-merge-again>Back to merge setup</button>
        ${backLink}`;
    } else if (pairQueue) {
      let isRewatch = mode === "rewatchlist";
      let picker = isRewatch ? rewatchlistPicker : watchlistPicker;
      let { allPairs, allBlocks } =
        mode === "watched"
          ? {
              allPairs: window.suggestShelfMergePairs(watchedBlocks()).pairs,
              allBlocks: watchedBlocks(),
            }
          : getActiveTierPairs(picker, isRewatch);

      if (allPairs.length > 0) {
        statusNote = `<p class="watchlist-merge-pass-complete">All suggested pairs in this pass merged. <strong>${allBlocks.length} groups remaining</strong>.</p>`;
        actionsHtml = `<button type="button" class="sort-order-button sort-order-button--primary" data-merge-continue-next-pass autofocus>Continue with next suggested pairs (${allPairs.length} pairs) →</button>
          <button type="button" class="sort-order-button" data-merge-again>Back to merge setup</button>
          ${backLink}`;
      } else {
        let decade =
          mode === "watchlist"
            ? watchlistPicker.decade
            : mode === "rewatchlist"
              ? rewatchlistPicker.decade
              : "";
        statusNote = decade
          ? `<p class="watchlist-merge-all-complete">All candidate groups in ${escape(decade)} united! Decade ordering is complete.</p>`
          : `<p class="watchlist-merge-all-complete">All candidate groups united! Tier ordering is complete.</p>`;
        actionsHtml = `${backLink}
          <button type="button" class="sort-order-button" data-merge-again>Back to merge setup</button>`;
      }
    } else {
      actionsHtml = `<button type="button" class="sort-order-button" data-merge-again>Merge next group</button>
        ${backLink}`;
    }

    return `<section class="watchlist-merge-done" data-watchlist-merge-done>
      <h2>Merged order applied</h2>
      <p>${escape(applyResult?.changed || session?.merged?.length || 0)} films reordered.</p>
      ${unitedNote}
      ${statusNote}
      <div class="watchlist-merge-done-actions">
        ${actionsHtml}
      </div>
    </section>`;
  }

  function render() {
    let finishRender = window.startOskarsPerformance?.("merge:render");
    let header = window.renderDetailHeader({
      mainHtml: "<h1>Merge rankings</h1>",
    });
    let tabs = renderModeTabs();
    let body;

    if (step === "compare") {
      body = renderCompareStep();
    } else if (step === "preview") {
      body = renderPreview();
    } else if (step === "done") {
      body = renderDone();
    } else {
      if (mode === "watchlist") {
        body = renderWatchlistSetup();
      } else if (mode === "stash") {
        body = renderStashSetup();
      } else if (mode === "rewatchlist") {
        body = renderRewatchlistSetup();
      } else if (mode === "watched") {
        body = renderWatchedSetup();
      } else {
        body = renderCollectionsSetup();
      }
    }

    window.renderMergeView(container, `${header}${tabs}${body}`, {
      dealtSide,
    });
    dealtSide = null;
    finishRender?.();
  }

  // --- Interaction dispatches ---

  async function startMerge() {
    let canEdit = window.oskarsCapabilities?.().canEdit ?? true;
    if (!canEdit) return;

    if (mode === "stash" || session?.isStashMerge) {
      updateStashPickerItems();
      let { stashItems, activeItems, tier } = stashPicker;
      if (!stashItems.length || !activeItems.length) return;
      let allItems = [...stashItems, ...activeItems];
      let filmIds = allItems
        .map((r) => (r.films || r.film || r)?.id || r.film_id)
        .filter(Boolean);
      await ensureFilmDirectors(filmIds);
      session = window.createWatchlistPopMergeSession(
        tier,
        stashItems,
        activeItems,
        stashPicker.category === "watched",
      );
      session.isStashMerge = true;
      session.stashCategory = stashPicker.category;
      session.stashId = stashPicker.stashId;
      step = session.done ? "preview" : "compare";
      render();
      return;
    }

    if (mode === "watchlist") {
      let tier =
        pairQueue?.pairs?.[pairQueue?.currentIndex]?.tier ||
        watchlistPicker.tier;
      watchlistPicker.tier = tier;
      let { listA, listB } = effectiveWatchlistScopeItems(tier);
      if (!listA.length || !listB.length) return;
      let blocks = window.watchlistOrderingBlocks(tier);
      let blockA = blocks.find((b) => b.id === watchlistPicker.blockAId);
      let blockB = blocks.find((b) => b.id === watchlistPicker.blockBId);
      if (!blockA || !blockB) return;
      let filmIds = [...listA, ...listB]
        .map((r) => (r.films || r.film || r)?.id || r.film_id)
        .filter(Boolean);
      await ensureFilmDirectors(filmIds);
      session = window.createWatchlistShelfMergeSession
        ? window.createWatchlistShelfMergeSession(listA, listB)
        : window.createMergeSession(listA, listB);
      session.tier = watchlistPicker.tier;
      session.inputYears = [blockA.years, blockB.years];
      session.blockAId = watchlistPicker.blockAId;
      session.blockBId = watchlistPicker.blockBId;
      session.mergedYearSet = new Set([
        ...listA.map(window.watchlistOrderYear),
        ...listB.map(window.watchlistOrderYear),
      ]);
    } else if (mode === "rewatchlist") {
      let tier =
        pairQueue?.pairs?.[pairQueue?.currentIndex]?.tier ||
        rewatchlistPicker.tier;
      rewatchlistPicker.tier = tier;
      let { listA, listB } = effectiveRewatchlistScopeItems(tier);
      if (!listA.length || !listB.length) return;
      let blocks = window.rewatchOrderingBlocks(tier);
      let blockA = blocks.find((b) => b.id === rewatchlistPicker.blockAId);
      let blockB = blocks.find((b) => b.id === rewatchlistPicker.blockBId);
      if (!blockA || !blockB) return;
      let filmIds = [...listA, ...listB]
        .map((r) => (r.films || r.film || r)?.id || r.film_id)
        .filter(Boolean);
      await ensureFilmDirectors(filmIds);
      session = window.createRewatchShelfMergeSession
        ? window.createRewatchShelfMergeSession(listA, listB)
        : window.createMergeSession(listA, listB);
      session.tier = rewatchlistPicker.tier;
      session.inputYears = [blockA.years, blockB.years];
      session.blockAId = rewatchlistPicker.blockAId;
      session.blockBId = rewatchlistPicker.blockBId;
      session.mergedYearSet = new Set([
        ...listA.map(window.rewatchOrderYear),
        ...listB.map(window.rewatchOrderYear),
      ]);
    } else if (mode === "watched") {
      let { listA, listB } = effectiveWatchedScopeItems();
      if (!listA.length || !listB.length) return;
      let blocks = watchedBlocks();
      let blockA = blocks.find((b) => b.id === watchedPicker.blockAId);
      let blockB = blocks.find((b) => b.id === watchedPicker.blockBId);
      if (!blockA || !blockB) return;
      let filmIds = [...listA, ...listB]
        .map((r) => (r.films || r.film || r)?.id || r.film_id)
        .filter(Boolean);
      await ensureFilmDirectors(filmIds);
      session = window.createWatchedShelfMergeSession(listA, listB);
      session.rating = watchedPicker.rating;
      session.inputYears = [blockA.years, blockB.years];
      session.rows = [...listA, ...listB];
      session.scopeType = watchedPicker.scopeType;
      session.scopeKey = watchedPicker.scopeKey;
      session.blockAId = watchedPicker.blockAId;
      session.blockBId = watchedPicker.blockBId;
      session.mergedYearSet = new Set([
        ...listA.map((r) => Number(r.films?.year)).filter(Number.isInteger),
        ...listB.map((r) => Number(r.films?.year)).filter(Number.isInteger),
      ]);
    } else {
      // Collections
      let films = collectionState.orderedFilmIds;
      let mid = Math.ceil(films.length / 2);
      let listA = films.slice(0, mid);
      let listB = films.slice(mid);
      let filmIds = films.map((f) => f.id).filter(Boolean);
      await ensureFilmDirectors(filmIds);
      session = window.createMergeSession(listA, listB);
    }

    step = session.done ? "preview" : "compare";
    render();
  }

  async function pick(side) {
    if (!session) return;
    if (mode === "stash" || session.isStashMerge) {
      window.pickStashMergeSide(session, side);
      if (session.done) {
        if (autoApply) {
          await applyMerge();
          return;
        }
        step = "preview";
      }
      dealtSide = side;
      render();
      return;
    }
    if (mode === "watched") {
      window.pickWatchedMergeSide(session, side);
    } else if (mode === "watchlist" || mode === "rewatchlist") {
      if (window.pickWatchlistMergeSide) {
        window.pickWatchlistMergeSide(session, side);
      } else {
        window.pickMergeSide(session, side);
      }
    } else {
      window.pickMergeSide(session, side);
    }
    if (session.done) {
      if (autoApply) {
        await applyMerge();
        return;
      }
      step = "preview";
    }
    dealtSide = side;
    render();
  }

  function undoLastPick() {
    if (!session || !session.history?.length) return;
    if (mode === "stash" || session.isStashMerge) {
      window.undoStashMergeChoice(session);
      step = "compare";
      render();
      return;
    }
    if (mode === "watched") {
      window.undoWatchedMergeChoice(session);
    } else if (mode === "watchlist" || mode === "rewatchlist") {
      if (window.undoWatchlistMergeChoice) {
        window.undoWatchlistMergeChoice(session);
      } else {
        window.undoMergeChoice(session);
      }
    } else {
      window.undoMergeChoice(session);
    }
    step = "compare";
    render();
  }

  async function applyMerge() {
    let canEdit = window.oskarsCapabilities?.().canEdit ?? true;
    if (!canEdit || isMutating || !session) return;
    isMutating = true;
    let applyButton = container.querySelector("[data-merge-apply]");
    if (applyButton) applyButton.disabled = true;

    try {
      if (mode === "watchlist" && !session.isStashMerge) {
        await window.saveWatchlistOrdering(
          session.tier,
          [...session.mergedYearSet].sort((a, b) => a - b),
          session.merged,
          session.inputYears,
        );
        applyResult = { ok: true, changed: session.merged.length };
        let updatedBlocks = window.watchlistOrderingBlocks(session.tier);
        let unitedBlock = updatedBlocks.find((b) =>
          b.years.some((y) => session.mergedYearSet.has(y)),
        );
        if (unitedBlock) {
          session.unitedBlockLabel = unitedBlock.label;
          watchlistPicker.blockAId = unitedBlock.id;
          watchlistPicker.blockBId =
            updatedBlocks.find((b) => b.id !== unitedBlock.id)?.id || "";
        }
      } else if (mode === "stash" || session?.isStashMerge) {
        let category = session?.stashCategory || stashPicker.category;
        let entries =
          category === "rewatchlist"
            ? session.mergedList.map((row, index) => ({
                film_id: row.film_id,
                position: String(index + 1),
                updated_at: row.updated_at,
              }))
            : window.allocateMergedPositions(session.mergedList);
        await window.restoreSupabaseRankingStash(
          category,
          session.stashId || stashPicker.stashId,
          session.tier,
          entries,
        );
        applyResult = { ok: true, changed: entries.length };
        await ensureStashPickerDefaults();
      } else if (mode === "rewatchlist") {
        await window.saveRewatchOrdering(
          session.tier,
          [...session.mergedYearSet].sort((a, b) => a - b),
          session.merged,
          session.inputYears,
        );
        applyResult = { ok: true, changed: session.merged.length };
        let updatedBlocks = window.rewatchOrderingBlocks(session.tier);
        let unitedBlock = updatedBlocks.find((b) =>
          b.years.some((y) => session.mergedYearSet.has(y)),
        );
        if (unitedBlock) {
          session.unitedBlockLabel = unitedBlock.label;
          rewatchlistPicker.blockAId = unitedBlock.id;
          rewatchlistPicker.blockBId =
            updatedBlocks.find((b) => b.id !== unitedBlock.id)?.id || "";
        }
      } else if (mode === "watched") {
        let ids = session.merged.map((r) => r.film_id);
        let byId = new Map(session.rows.map((row) => [row.film_id, row]));
        await window.saveWatchedOrdering(
          session.rating,
          [...new Set(session.inputYears.flat())],
          ids.map((id) => byId.get(id)),
          session.inputYears,
        );
        await window.loadWatchedOrdering();
        applyResult = { ok: true, changed: ids.length };
        ensureWatchedPickerDefaults();
        await ensureWatchedRankingLoaded();
      } else {
        // Collections
        let ids = session.merged.map((r) => r.film_id || r.id);
        let col = collectionState.collection;
        await window.setSupabaseLocalRankOrder(
          col.kind === "director" ? "person" : "tag",
          col.id,
          ids,
        );
        applyResult = { changed: ids.length };
      }

      step = "done";
      render();
    } catch (err) {
      alert(err.message || String(err));
      if (applyButton) applyButton.disabled = false;
    } finally {
      isMutating = false;
    }
  }

  async function splitWatchlistGroups(blockId, tier = watchlistPicker.tier) {
    if (isMutating || !(window.oskarsCapabilities?.().canEdit ?? true)) return;
    isMutating = true;
    try {
      await window.splitWatchlistOrderingGroups(tier, blockId);
      ensureWatchlistPickerDefaults();
      render();
    } catch (error) {
      alert(error.message || String(error));
    } finally {
      isMutating = false;
    }
  }

  async function splitRewatchlistGroups(
    blockId,
    tier = rewatchlistPicker.tier,
  ) {
    if (isMutating || !(window.oskarsCapabilities?.().canEdit ?? true)) return;
    isMutating = true;
    try {
      await window.splitRewatchOrderingGroups(tier, blockId);
      ensureRewatchlistPickerDefaults();
      render();
    } catch (error) {
      alert(error.message || String(error));
    } finally {
      isMutating = false;
    }
  }

  // --- Event delegation ---

  container.addEventListener("click", async (event) => {
    if (isMutating || stashPicker.isStashing || stashPicker.isUnstashing)
      return;
    // Mode tabs
    let tab = event.target.closest("[data-merge-mode]");
    if (tab) {
      await setMode(tab.dataset.mergeMode);
      return;
    }

    // Compare picks
    let pickCard = event.target.closest("[data-watchlist-merge-pick]");
    if (pickCard && step === "compare") {
      pick(pickCard.dataset.watchlistMergePick);
      return;
    }

    // Compare actions
    if (event.target.closest("[data-merge-undo]")) {
      undoLastPick();
      return;
    }
    if (event.target.closest("[data-merge-cancel]")) {
      step = "setup";
      session = null;
      pairQueue = null;
      render();
      return;
    }

    // Auto-apply toggle
    let autoApplyCheckbox = event.target.closest("[data-merge-auto-apply]");
    if (autoApplyCheckbox) {
      autoApply = Boolean(autoApplyCheckbox.checked);
      if (typeof localStorage !== "undefined") {
        localStorage.setItem("oskars-merge-auto-apply", String(autoApply));
      }
      render();
      return;
    }

    // Preview actions
    if (event.target.closest("[data-merge-apply]")) {
      applyMerge();
      return;
    }
    if (event.target.closest("[data-merge-restart]")) {
      startMerge();
      return;
    }

    // Done actions
    if (event.target.closest("[data-merge-again]")) {
      step = "setup";
      session = null;
      pairQueue = null;
      applyResult = null;
      if (mode === "watchlist") ensureWatchlistPickerDefaults();
      else if (mode === "stash") await ensureStashPickerDefaults();
      else if (mode === "rewatchlist") ensureRewatchlistPickerDefaults();
      else if (mode === "watched") ensureWatchedPickerDefaults();
      render();
      return;
    }

    // Queue progression actions
    if (event.target.closest("[data-merge-next-pair]")) {
      if (!pairQueue) return;
      pairQueue.currentIndex += 1;
      let nextPair = pairQueue.pairs[pairQueue.currentIndex];
      if (!nextPair) return;
      if (mode === "watchlist") {
        watchlistPicker.blockAId = nextPair.blockAId;
        watchlistPicker.blockBId = nextPair.blockBId;
        if (nextPair.tier) watchlistPicker.tier = nextPair.tier;
      } else if (mode === "rewatchlist") {
        rewatchlistPicker.blockAId = nextPair.blockAId;
        rewatchlistPicker.blockBId = nextPair.blockBId;
        if (nextPair.tier) rewatchlistPicker.tier = nextPair.tier;
      } else {
        watchedPicker.blockAId = nextPair.blockAId;
        watchedPicker.blockBId = nextPair.blockBId;
      }
      await startMerge();
      return;
    }

    if (event.target.closest("[data-merge-continue-next-pass]")) {
      let isRewatch = mode === "rewatchlist";
      let picker = isRewatch ? rewatchlistPicker : watchlistPicker;
      let { allPairs } =
        mode === "watched"
          ? { allPairs: window.suggestShelfMergePairs(watchedBlocks()).pairs }
          : getActiveTierPairs(picker, isRewatch);

      if (!allPairs.length) {
        step = "setup";
        pairQueue = null;
        render();
        return;
      }
      pairQueue = {
        pairs: allPairs.map((p) => ({
          blockAId: p.blockA.id,
          blockBId: p.blockB.id,
          labelA: p.blockA.label,
          labelB: p.blockB.label,
          tier: p.tier,
        })),
        currentIndex: 0,
      };
      let first = pairQueue.pairs[0];
      if (mode === "watchlist") {
        watchlistPicker.blockAId = first.blockAId;
        watchlistPicker.blockBId = first.blockBId;
        if (first.tier) watchlistPicker.tier = first.tier;
      } else if (mode === "rewatchlist") {
        rewatchlistPicker.blockAId = first.blockAId;
        rewatchlistPicker.blockBId = first.blockBId;
        if (first.tier) rewatchlistPicker.tier = first.tier;
      } else {
        watchedPicker.blockAId = first.blockAId;
        watchedPicker.blockBId = first.blockBId;
      }
      await startMerge();
      return;
    }

    // Suggested pairings actions
    if (event.target.closest("[data-merge-start-queue]")) {
      let isRewatch = mode === "rewatchlist";
      let picker = isRewatch ? rewatchlistPicker : watchlistPicker;
      let { allPairs } =
        mode === "watched"
          ? { allPairs: window.suggestShelfMergePairs(watchedBlocks()).pairs }
          : getActiveTierPairs(picker, isRewatch);

      if (!allPairs.length) return;
      pairQueue = {
        pairs: allPairs.map((p) => ({
          blockAId: p.blockA.id,
          blockBId: p.blockB.id,
          labelA: p.blockA.label,
          labelB: p.blockB.label,
          tier: p.tier,
        })),
        currentIndex: 0,
      };
      let first = pairQueue.pairs[0];
      if (mode === "watchlist") {
        watchlistPicker.blockAId = first.blockAId;
        watchlistPicker.blockBId = first.blockBId;
        if (first.tier) watchlistPicker.tier = first.tier;
      } else if (mode === "rewatchlist") {
        rewatchlistPicker.blockAId = first.blockAId;
        rewatchlistPicker.blockBId = first.blockBId;
        if (first.tier) rewatchlistPicker.tier = first.tier;
      } else {
        watchedPicker.blockAId = first.blockAId;
        watchedPicker.blockBId = first.blockBId;
      }
      await startMerge();
      return;
    }

    let pairPickBtn = event.target.closest("[data-merge-pair-index]");
    if (pairPickBtn) {
      let idx = Number(pairPickBtn.dataset.mergePairIndex);
      let isRewatch = mode === "rewatchlist";
      let picker = isRewatch ? rewatchlistPicker : watchlistPicker;
      let { allPairs } =
        mode === "watched"
          ? { allPairs: window.suggestShelfMergePairs(watchedBlocks()).pairs }
          : getActiveTierPairs(picker, isRewatch);

      if (!allPairs[idx]) return;
      pairQueue = {
        pairs: allPairs.map((p) => ({
          blockAId: p.blockA.id,
          blockBId: p.blockB.id,
          labelA: p.blockA.label,
          labelB: p.blockB.label,
          tier: p.tier,
        })),
        currentIndex: idx,
      };
      let chosen = pairQueue.pairs[idx];
      if (mode === "watchlist") {
        watchlistPicker.blockAId = chosen.blockAId;
        watchlistPicker.blockBId = chosen.blockBId;
        if (chosen.tier) watchlistPicker.tier = chosen.tier;
      } else if (mode === "rewatchlist") {
        rewatchlistPicker.blockAId = chosen.blockAId;
        rewatchlistPicker.blockBId = chosen.blockBId;
        if (chosen.tier) rewatchlistPicker.tier = chosen.tier;
      } else {
        watchedPicker.blockAId = chosen.blockAId;
        watchedPicker.blockBId = chosen.blockBId;
      }
      await startMerge();
      return;
    }

    // Stash actions
    let stashStart = event.target.closest("[data-merge-stash-start]");
    if (stashStart) {
      if (!(window.oskarsCapabilities?.().canEdit ?? true) || isMutating)
        return;
      pairQueue = null;
      session = { isStashMerge: true };
      await startMerge();
      return;
    }

    let stashTier = event.target.closest("[data-merge-stash-tier-btn]");
    let stashAll = event.target.closest("[data-merge-stash-all]");
    let restoreTier = event.target.closest("[data-merge-unstash-tier]");
    let restoreAll = event.target.closest("[data-merge-unstash-all]");
    if (stashTier || stashAll || restoreTier || restoreAll) {
      if (
        !(window.oskarsCapabilities?.().canEdit ?? true) ||
        stashPicker.isStashing ||
        stashPicker.isUnstashing
      )
        return;
      let restoring = !!(restoreTier || restoreAll);
      let scope = stashAll || restoreAll ? null : stashPicker.tier;
      if (
        restoring &&
        !confirm(
          "Restore the selected stash? Shelves with active rankings must be merged first.",
        )
      )
        return;
      stashPicker.isStashing = !restoring;
      stashPicker.isUnstashing = restoring;
      render();
      try {
        if (restoring) {
          await window.restoreSupabaseRankingStash(
            stashPicker.category,
            stashPicker.stashId,
            scope,
          );
        } else {
          stashPicker.stashId = await window.stashSupabaseRanking(
            stashPicker.category,
            stashPicker.name.trim() || null,
            scope,
          );
          stashPicker.name = "";
        }
        await ensureStashPickerDefaults();
      } catch (err) {
        alert(err.message || String(err));
      } finally {
        stashPicker.isStashing = false;
        stashPicker.isUnstashing = false;
        render();
      }
      return;
    }

    // Setup actions
    if (event.target.closest("[data-merge-start]")) {
      pairQueue = null;
      startMerge();
      return;
    }

    // Tier toggle button actions
    let tierToggle = event.target.closest("[data-merge-tier-toggle]");
    if (tierToggle) {
      pairQueue = null;
      let tier = tierToggle.dataset.mergeTierToggle;
      let picker = mode === "rewatchlist" ? rewatchlistPicker : watchlistPicker;
      if (!picker.selectedTiers || !(picker.selectedTiers instanceof Set)) {
        picker.selectedTiers = new Set();
      }
      if (picker.selectedTiers.has(tier)) {
        picker.selectedTiers.delete(tier);
      } else {
        picker.selectedTiers.add(tier);
      }
      picker.tier = picker.selectedTiers.values().next().value || "";
      updateTierSelection(picker);
      render();
      return;
    }
    if (event.target.closest("[data-merge-tier-select-all]")) {
      pairQueue = null;
      let picker = mode === "rewatchlist" ? rewatchlistPicker : watchlistPicker;
      let allTiers = window.watchlistExactTiers
        ? window.watchlistExactTiers()
        : [
            "S+",
            "S",
            "S-",
            "A+",
            "A",
            "A-",
            "B+",
            "B",
            "B-",
            "C+",
            "C",
            "C-",
            "D+",
            "D",
            "D-",
            "E+",
            "E",
            "E-",
            "F+",
            "F",
            "F-",
          ];
      let getCount =
        mode === "rewatchlist"
          ? (t) => window.supabaseRewatchTierItemsInOrder(t).length
          : (t) => window.supabaseWatchlistTierItemsInOrder(t).length;
      let populated = allTiers.filter((t) => getCount(t) > 0);
      picker.selectedTiers = new Set(populated);
      picker.tier =
        picker.selectedTiers.values().next().value || allTiers[0] || "S";
      updateTierSelection(picker);
      render();
      return;
    }
    if (event.target.closest("[data-merge-tier-select-every]")) {
      pairQueue = null;
      let picker = mode === "rewatchlist" ? rewatchlistPicker : watchlistPicker;
      let allTiers = window.watchlistExactTiers
        ? window.watchlistExactTiers()
        : [
            "S+",
            "S",
            "S-",
            "A+",
            "A",
            "A-",
            "B+",
            "B",
            "B-",
            "C+",
            "C",
            "C-",
            "D+",
            "D",
            "D-",
            "E+",
            "E",
            "E-",
            "F+",
            "F",
            "F-",
          ];
      picker.selectedTiers = new Set(allTiers);
      picker.tier = allTiers[0] || "S";
      updateTierSelection(picker);
      render();
      return;
    }
    if (event.target.closest("[data-merge-tier-clear]")) {
      pairQueue = null;
      let picker = mode === "rewatchlist" ? rewatchlistPicker : watchlistPicker;
      picker.selectedTiers = new Set();
      updateTierSelection(picker);
      render();
      return;
    }

    // Block candidate management
    let splitBtn = event.target.closest("[data-merge-split-block]");
    if (splitBtn) {
      pairQueue = null;
      let blockId = splitBtn.dataset.mergeSplitBlock;
      let splitTier =
        splitBtn.dataset.mergeTier ||
        (mode === "rewatchlist"
          ? rewatchlistPicker.tier
          : watchlistPicker.tier);
      if (mode === "watchlist") {
        await splitWatchlistGroups(blockId, splitTier);
      } else if (mode === "rewatchlist") {
        await splitRewatchlistGroups(blockId, splitTier);
      } else if (mode === "watched") {
        await window.splitWatchedOrderingGroups(watchedPicker.rating, blockId);
        ensureWatchedPickerDefaults();
      }
      render();
      return;
    }
    // Decade button toggles
    let decBtn = event.target.closest("[data-merge-decade-toggle]");
    if (decBtn) {
      pairQueue = null;
      let dec = decBtn.dataset.mergeDecadeToggle;
      let picker = mode === "rewatchlist" ? rewatchlistPicker : watchlistPicker;
      if (dec === "all" || dec === "" || picker.decade === dec) {
        picker.decade = "";
      } else {
        picker.decade = dec;
      }
      let url = new URL(window.location.href);
      if (picker.decade) {
        url.searchParams.set("decade", picker.decade);
      } else {
        url.searchParams.delete("decade");
      }
      window.history.replaceState({}, "", url.toString());
      if (mode === "rewatchlist") ensureRewatchlistPickerDefaults();
      else ensureWatchlistPickerDefaults();
      render();
      return;
    }

    // Stash batch card selection
    let selectBatchBtn = event.target.closest(
      "[data-merge-stash-select-batch]",
    );
    if (
      selectBatchBtn &&
      !event.target.closest("[data-merge-stash-focus-scope]")
    ) {
      let bId = selectBatchBtn.dataset.mergeStashSelectBatch;
      if (bId && bId !== stashPicker.stashId) {
        stashPicker.stashId = bId;
        await ensureDataLoadedForMode("stash");
        render();
        return;
      }
    }

    // Stash scope focus pill
    let focusScopeBtn = event.target.closest("[data-merge-stash-focus-scope]");
    if (focusScopeBtn) {
      event.stopPropagation();
      let scope = focusScopeBtn.dataset.mergeStashFocusScope;
      let batchCard = focusScopeBtn.closest("[data-merge-stash-card]");
      if (batchCard) stashPicker.stashId = batchCard.dataset.mergeStashCard;
      stashPicker.rawStash =
        stashPicker.batches.find((batch) => batch.id === stashPicker.stashId)
          ?.entries || [];
      let picker = mode === "rewatchlist" ? rewatchlistPicker : watchlistPicker;
      if (mode === "watched") {
        watchedPicker.rating = scope;
      } else {
        if (!picker.selectedTiers || !(picker.selectedTiers instanceof Set)) {
          picker.selectedTiers = new Set();
        }
        picker.selectedTiers.add(scope);
        picker.tier = scope;
      }
      stashPicker.tier = scope;
      updateStashPickerItems();
      let url = new URL(window.location.href);
      url.searchParams.set("stash", stashPicker.stashId);
      if (mode === "watched") {
        url.searchParams.set("rating", scope);
      } else {
        url.searchParams.set("tier", scope);
        if (picker.selectedTiers && picker.selectedTiers.size) {
          url.searchParams.set("tiers", [...picker.selectedTiers].join(","));
        }
      }
      window.history.replaceState({}, "", url.toString());
      if (mode === "rewatchlist") ensureRewatchlistPickerDefaults();
      else if (mode === "watchlist") ensureWatchlistPickerDefaults();
      render();
      return;
    }

    // Watched rating toggle button
    let ratingBtn = event.target.closest("[data-merge-watched-rating-toggle]");
    if (ratingBtn) {
      pairQueue = null;
      let key = ratingBtn.dataset.mergeWatchedRatingToggle;
      watchedPicker.rating = key;
      let url = new URL(window.location.href);
      url.searchParams.set("rating", watchedPicker.rating);
      window.history.replaceState({}, "", url.toString());
      ensureWatchedPickerDefaults();
      render();
      return;
    }

    if (event.target.closest("[data-merge-group-decade]")) {
      pairQueue = null;
      let dec = event.target.closest("[data-merge-group-decade]").dataset
        .mergeGroupDecade;
      if (mode === "watchlist") {
        watchlistPicker.decade = dec;
        let url = new URL(window.location.href);
        if (watchlistPicker.decade)
          url.searchParams.set("decade", watchlistPicker.decade);
        else url.searchParams.delete("decade");
        window.history.replaceState({}, "", url.toString());
        ensureWatchlistPickerDefaults();
      } else if (mode === "rewatchlist") {
        rewatchlistPicker.decade = dec;
        let url = new URL(window.location.href);
        if (rewatchlistPicker.decade)
          url.searchParams.set("decade", rewatchlistPicker.decade);
        else url.searchParams.delete("decade");
        window.history.replaceState({}, "", url.toString());
        ensureRewatchlistPickerDefaults();
      }
      render();
      return;
    }
    if (event.target.closest("[data-merge-clear-decade]")) {
      pairQueue = null;
      if (mode === "watchlist") {
        watchlistPicker.decade = "";
        let url = new URL(window.location.href);
        url.searchParams.delete("decade");
        window.history.replaceState({}, "", url.toString());
        ensureWatchlistPickerDefaults();
      } else if (mode === "rewatchlist") {
        rewatchlistPicker.decade = "";
        let url = new URL(window.location.href);
        url.searchParams.delete("decade");
        window.history.replaceState({}, "", url.toString());
        ensureRewatchlistPickerDefaults();
      }
      render();
      return;
    }
    if (event.target.closest("[data-merge-reset-blocks]")) {
      pairQueue = null;
      if (mode === "watchlist") {
        await splitWatchlistGroups();
      } else if (mode === "rewatchlist") {
        await splitRewatchlistGroups();
      } else if (mode === "watched") {
        await window.splitWatchedOrderingGroups(watchedPicker.rating);
        ensureWatchedPickerDefaults();
      }
      render();
      return;
    }

    // Collections director search / tag picker
    let pickDirector = event.target.closest("[data-pick-director]");
    if (pickDirector) {
      let id = pickDirector.dataset.pickDirector;
      let person = collectionState.searchResults.find((p) => p.id === id);
      if (person) {
        await chooseCollection("director", person.id);
      }
      return;
    }
    let pickTag = event.target.closest("[data-pick-tag]");
    if (pickTag) {
      let id = pickTag.dataset.pickTag;
      let tag = collectionState.tagOptions.find((t) => t.id === id);
      if (tag) {
        await chooseCollection("tag", tag.id);
      }
      return;
    }
    if (event.target.closest("[data-merge-back-collection]")) {
      collectionState.collection = null;
      collectionState.orderedFilmIds = [];
      step = "setup";
      session = null;
      render();
      return;
    }
  });

  container.addEventListener("input", (event) => {
    if (event.target.closest("[data-merge-stash-name]"))
      stashPicker.name = event.target.value;
  });

  container.addEventListener("change", async (event) => {
    if (isMutating || stashPicker.isStashing || stashPicker.isUnstashing)
      return;
    let categoryInput = event.target.closest("[data-merge-stash-category]");
    let batchInput = event.target.closest("[data-merge-stash-batch]");
    if (categoryInput || batchInput) {
      if (stashPicker.isStashing || stashPicker.isUnstashing || isMutating)
        return;
      if (categoryInput) {
        stashPicker.category = categoryInput.value;
        stashPicker.stashId = "";
        stashPicker.tier = "";
      } else stashPicker.stashId = batchInput.value;
      try {
        await ensureDataLoadedForMode("stash");
        render();
      } catch (err) {
        alert(err.message || String(err));
      }
      return;
    }
    // Stash tier select
    let stashTier = event.target.closest("[data-merge-stash-tier]");
    if (stashTier) {
      pairQueue = null;
      stashPicker.tier = stashTier.value;
      updateStashPickerItems();
      let url = new URL(window.location.href);
      if (stashPicker.tier) {
        url.searchParams.set("tier", stashPicker.tier);
      } else {
        url.searchParams.delete("tier");
      }
      window.history.replaceState({}, "", url.toString());
      render();
      return;
    }

    // Watchlist tier select
    let wlTier = event.target.closest("[data-merge-watchlist-tier]");
    if (wlTier) {
      pairQueue = null;
      watchlistPicker.tier = wlTier.value;
      watchlistPicker.selectedTiers = new Set([wlTier.value]);
      watchlistPicker.blockAId = "";
      watchlistPicker.blockBId = "";
      ensureWatchlistPickerDefaults();
      stashPicker.tier = wlTier.value;
      updateStashPickerItems();
      let url = new URL(window.location.href);
      if (watchlistPicker.tier) {
        url.searchParams.set("tier", watchlistPicker.tier);
      } else {
        url.searchParams.delete("tier");
      }
      window.history.replaceState({}, "", url.toString());
      render();
      return;
    }

    // Rewatchlist tier select
    let rwlTier = event.target.closest("[data-merge-rewatchlist-tier]");
    if (rwlTier) {
      pairQueue = null;
      rewatchlistPicker.tier = rwlTier.value;
      rewatchlistPicker.selectedTiers = new Set([rwlTier.value]);
      rewatchlistPicker.blockAId = "";
      rewatchlistPicker.blockBId = "";
      ensureRewatchlistPickerDefaults();
      stashPicker.tier = rwlTier.value;
      updateStashPickerItems();
      let url = new URL(window.location.href);
      if (rewatchlistPicker.tier) {
        url.searchParams.set("tier", rewatchlistPicker.tier);
      } else {
        url.searchParams.delete("tier");
      }
      window.history.replaceState({}, "", url.toString());
      render();
      return;
    }

    // Watchlist decade select
    let wlDecade = event.target.closest("[data-merge-watchlist-decade]");
    if (wlDecade) {
      pairQueue = null;
      watchlistPicker.decade = wlDecade.value;
      watchlistPicker.blockAId = "";
      watchlistPicker.blockBId = "";
      ensureWatchlistPickerDefaults();
      let url = new URL(window.location.href);
      if (watchlistPicker.decade) {
        url.searchParams.set("decade", watchlistPicker.decade);
      } else {
        url.searchParams.delete("decade");
      }
      window.history.replaceState({}, "", url.toString());
      render();
      return;
    }

    // Rewatchlist decade select
    let rwlDecade = event.target.closest("[data-merge-rewatchlist-decade]");
    if (rwlDecade) {
      pairQueue = null;
      rewatchlistPicker.decade = rwlDecade.value;
      rewatchlistPicker.blockAId = "";
      rewatchlistPicker.blockBId = "";
      ensureRewatchlistPickerDefaults();
      let url = new URL(window.location.href);
      if (rewatchlistPicker.decade) {
        url.searchParams.set("decade", rewatchlistPicker.decade);
      } else {
        url.searchParams.delete("decade");
      }
      window.history.replaceState({}, "", url.toString());
      render();
      return;
    }

    let watchedRating = event.target.closest("[data-merge-watched-rating]");
    if (watchedRating) {
      watchedPicker.rating = watchedRating.value;
      watchedPicker.blockAId = "";
      watchedPicker.blockBId = "";
      ensureWatchedPickerDefaults();
      stashPicker.tier = watchedRating.value;
      updateStashPickerItems();
      render();
      return;
    }

    // Watched scope select
    let wtScope = event.target.closest("[data-merge-watched-scope]");
    if (wtScope) {
      pairQueue = null;
      let [st, sk] = wtScope.value.split("::");
      watchedPicker.scopeType = st;
      watchedPicker.scopeKey = sk;
      watchedPicker.blockAId = "";
      watchedPicker.blockBId = "";
      await ensureWatchedRankingLoaded();
      ensureWatchedPickerDefaults();
      render();
      return;
    }

    // Block select A or B
    let blockSelect = event.target.closest("[data-merge-block]");
    if (blockSelect) {
      pairQueue = null;
      let side = blockSelect.dataset.mergeBlock;
      let rawChosen = blockSelect.value;
      let [chosen, chosenTier] = rawChosen.includes("::")
        ? rawChosen.split("::")
        : [rawChosen, null];
      let activePicker =
        mode === "watchlist"
          ? watchlistPicker
          : mode === "rewatchlist"
            ? rewatchlistPicker
            : watchedPicker;
      if (chosenTier && (mode === "watchlist" || mode === "rewatchlist")) {
        if (side === "b" && chosenTier !== activePicker.tier) return;
        if (chosenTier !== activePicker.tier) activePicker.blockBId = "";
        activePicker.tier = chosenTier;
      }
      if (side === "a") {
        activePicker.blockAId = chosen;
        if (activePicker.blockBId === chosen) {
          let blocks =
            mode === "watchlist"
              ? window.watchlistOrderingBlocks(activePicker.tier)
              : mode === "rewatchlist"
                ? window.rewatchOrderingBlocks(activePicker.tier)
                : watchedBlocks();
          activePicker.blockBId = blocks.find((b) => b.id !== chosen)?.id || "";
        }
      } else {
        activePicker.blockBId = chosen;
      }
      if (mode === "watchlist") ensureWatchlistPickerDefaults();
      else if (mode === "rewatchlist") ensureRewatchlistPickerDefaults();
      render();
      return;
    }
  });

  container.addEventListener("submit", async (event) => {
    let form = /** @type {HTMLFormElement} */ (
      event.target.closest("[data-director-search]")
    );
    if (!form) return;
    event.preventDefault();
    let query = form.query?.value?.trim();
    if (!query) return;
    collectionState.searchStatus = "Searching...";
    render();
    try {
      let results = await window.searchSupabaseDirectorsByName(query);
      collectionState.searchResults = results;
      collectionState.searchStatus = results.length
        ? ""
        : `No directors found for "${query}".`;
    } catch (err) {
      collectionState.searchStatus = err.message || String(err);
    }
    render();
  });

  window.addEventListener("keydown", (event) => {
    if (
      event.defaultPrevented ||
      event.repeat ||
      event.ctrlKey ||
      event.metaKey ||
      event.altKey
    )
      return;
    if (
      (event.key === "Enter" || event.key === " ") &&
      event.target.closest?.("button, a, summary")
    )
      return;
    if (
      event.target.tagName === "INPUT" ||
      event.target.tagName === "SELECT" ||
      event.target.tagName === "TEXTAREA"
    ) {
      return;
    }
    if (step === "preview") {
      if (
        event.key === "Enter" ||
        event.key === " " ||
        event.key === "ArrowRight" ||
        event.key === "1" ||
        event.key === "2"
      ) {
        event.preventDefault();
        applyMerge();
        return;
      }
      if (
        event.key === "z" ||
        event.key === "Z" ||
        event.key === "u" ||
        event.key === "U"
      ) {
        event.preventDefault();
        undoLastPick();
        return;
      }
      return;
    }
    if (step === "done") {
      if (event.key === "Enter" || event.key === " ") {
        let nextButton = container.querySelector(
          "[data-merge-next-pair], [data-merge-continue-next-pass]",
        );
        if (nextButton) {
          event.preventDefault();
          nextButton.click();
          return;
        }
      }
      return;
    }
    if (step !== "compare") return;
    let focusedCard = event.target.closest?.("[data-watchlist-merge-pick]");
    if (focusedCard && (event.key === "Enter" || event.key === " ")) {
      event.preventDefault();
      pick(focusedCard.dataset.watchlistMergePick);
      return;
    }
    if (event.key === "ArrowLeft" || event.key === "1") {
      event.preventDefault();
      pick("a");
    } else if (event.key === "ArrowRight" || event.key === "2") {
      event.preventDefault();
      pick("b");
    } else if (
      event.key === "z" ||
      event.key === "Z" ||
      event.key === "u" ||
      event.key === "U"
    ) {
      event.preventDefault();
      undoLastPick();
    }
  });

  async function boot() {
    let access = await window.resolveSupabaseAccountGate?.();
    if (access && !access.allowed) {
      window.renderSupabaseAccountGate(access, container);
      return;
    }

    try {
      initModeFromUrl();
      await ensureDataLoadedForMode(mode);
      render();
    } catch (err) {
      container.innerHTML = `<section class="detail-empty"><h2>Could not load merge tool</h2><p>${escape(err.message || String(err))}</p></section>`;
    }
  }

  boot();
})();
