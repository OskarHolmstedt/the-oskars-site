/** @file Controls account import, backup, connected sources, publication, and opinion maintenance. */

(function () {
  let ui = window.uiText || ((text) => text);
  // Only marked leaf elements are replaced, preserving controls and links.
  document.querySelectorAll("[data-i18n]").forEach((element) => {
    element.textContent = ui(element.getAttribute("data-i18n"));
  });
  document.querySelectorAll("[data-i18n-placeholder]").forEach((element) => {
    element.setAttribute(
      "placeholder",
      ui(element.getAttribute("data-i18n-placeholder")),
    );
  });
  let escape = window.pageEscape;
  let hasArchiveData = null;
  let pendingLetterboxd = null;
  let pendingBackup = null;
  let pendingImdb = null;
  let pendingImdbFiles = {};
  let legacyIntakeId = window.pageQueryParam?.("intake") || "";
  if (legacyIntakeId) {
    window.location.replace("build.html");
    return;
  }

  function source() {
    return (
      window.OSKARS_SUPABASE_HYDRATION_SOURCE || {
        watched: [],
        watchlist: [],
        rankings: [],
        personalAwards: [],
        franchises: [],
        catalogFilms: [],
        profile: null,
      }
    );
  }

  let downloadJson = window.downloadJson;
  let stampedFilename = window.stampedFilename;

  function archiveIsEmpty(value) {
    return ![
      value.watched,
      value.watchlist,
      value.rankings,
      value.personalAwards,
    ].some((records) => records?.length);
  }

  async function ensureArchive() {
    if (window.ensureFocusedShellData) await window.ensureFocusedShellData();
    else await window.ensureOskarsData();
  }

  async function backupValue() {
    await ensureArchive();
    let { client } = await readyClient();
    let [
      awardReviews,
      entityNotes,
      collectionBallots,
      awardPoolExclusions,
      awardShortlist,
      watchlistOrderGroups,
      watchedOrderGroups,
      rankingStashBatches,
      rankingStashEntries,
    ] = await Promise.all([
      window.fetchAllSupabaseRows((count) =>
        client
          .from("award_reviews")
          .select(
            "year, category, status, reviewed_at",
            count ? { count: "exact" } : undefined,
          )
          .order("year")
          .order("category"),
      ),
      window.fetchAllSupabaseRows((count) =>
        client
          .from("entity_notes")
          .select(
            "entity_kind, entity_key, note, updated_at",
            count ? { count: "exact" } : undefined,
          )
          .order("entity_kind")
          .order("entity_key"),
      ),
      window.fetchAllSupabaseRows((count) =>
        client
          .from("collection_ballots")
          .select(
            "collection_type, collection_id, collection_name, nominations, reviews",
            count ? { count: "exact" } : undefined,
          )
          .order("id"),
      ),
      window.fetchAllSupabaseRows((count) =>
        client
          .from("award_pool_exclusions")
          .select("year, film_id", count ? { count: "exact" } : undefined)
          .order("year")
          .order("film_id"),
      ),
      window.fetchAllSupabaseRows((count) =>
        client
          .from("award_shortlist")
          .select(
            "year, category, film_id, recipients, detail",
            count ? { count: "exact" } : undefined,
          )
          .order("id"),
      ),
      window.fetchAllSupabaseRows((count) =>
        client
          .from("watchlist_order_groups")
          .select(
            "tier,kind,years,film_ids",
            count ? { count: "exact" } : undefined,
          )
          .order("id"),
      ),
      window.fetchAllSupabaseRows((count) =>
        client
          .from("watched_order_groups")
          .select(
            "rating_key,kind,years,film_ids",
            count ? { count: "exact" } : undefined,
          )
          .order("id"),
      ),
      window.fetchAllSupabaseRows((count) =>
        client
          .from("ranking_stashes")
          .select(
            "id,category,name,created_at",
            count ? { count: "exact" } : undefined,
          )
          .order("created_at")
          .order("id"),
      ),
      window.fetchAllSupabaseRows((count) =>
        client
          .from("ranking_stash_entries")
          .select(
            "stash_id,category,scope_key,film_id,position,created_at",
            count ? { count: "exact" } : undefined,
          )
          .order("stash_id")
          .order("scope_key")
          .order("position")
          .order("film_id"),
      ),
    ]);
    let stashEntriesByBatch = new Map();
    for (let entry of rankingStashEntries) {
      let list = stashEntriesByBatch.get(entry.stash_id);
      if (!list) {
        list = [];
        stashEntriesByBatch.set(entry.stash_id, list);
      }
      list.push({
        scope_key: entry.scope_key,
        film_id: entry.film_id,
        position: entry.position,
        created_at: entry.created_at,
      });
    }
    let rankingStashes = rankingStashBatches
      .map((batch) => ({
        category: batch.category,
        name: batch.name,
        created_at: batch.created_at,
        entries: stashEntriesByBatch.get(batch.id) || [],
      }))
      .filter((batch) => batch.entries.length > 0);
    return {
      format: "the-oskars-supabase-backup",
      version: 1,
      exportedAt: new Date().toISOString(),
      data: {
        ...source(),
        awardReviews,
        entityNotes,
        collectionBallots,
        awardPoolExclusions,
        awardShortlist,
        watchlistOrderGroups,
        watchedOrderGroups,
        rankingStashes,
      },
    };
  }

  function renderWorkspace() {
    let finishRenderTimer = window.startOskarsPerformance?.(
      "data:renderWorkspace",
    );
    let value = source();
    let empty =
      hasArchiveData === null ? archiveIsEmpty(value) : !hasArchiveData;
    let letterboxdPanel = document.getElementById("letterboxdImport");
    letterboxdPanel?.classList.toggle("data-panel--recommended", empty);
    let importEyebrow = document.getElementById("letterboxdImportEyebrow");
    if (importEyebrow)
      importEyebrow.textContent = ui(
        empty ? "Recommended first step" : "Import from another service",
      );
    finishRenderTimer?.(`${value.watched?.length || 0} watched film(s)`);
  }

  async function readyClient() {
    let ready = await window.ensureSupabaseClient();
    if (!ready) throw new Error(ui("Account storage is not configured."));
    let auth = await window.resolveSupabaseAuthState();
    if (auth.status !== "signed-in") throw new Error(ui("Sign in first."));
    return { client: ready.client, user: auth.user };
  }

  async function deleteAll(client, table, column = "id") {
    let { error } = await client.from(table).delete().not(column, "is", null);
    if (error) throw error;
  }

  /**
   * Validates the structure and required row fields of a Supabase backup payload before restoration.
   * @param {Object} value - The parsed JSON backup payload.
   */
  function validateBackupPayload(value) {
    if (value?.format !== "the-oskars-supabase-backup" || value.version !== 1) {
      throw new Error(ui("This is not a supported backup."));
    }
    let data = value.data;
    if (!data || typeof data !== "object") {
      throw new Error(ui("This is not a supported backup."));
    }
    if (data.watched != null && !Array.isArray(data.watched)) {
      throw new Error(ui("This is not a supported backup."));
    }
    if (
      data.watchedOrderGroups != null &&
      !Array.isArray(data.watchedOrderGroups)
    )
      throw new Error(ui("This is not a supported backup."));
    for (let group of data.watchedOrderGroups || []) {
      if (
        !/^(unrated|(0\.5|[1-4](\.5)?|5)\|(plus|minus)?)$/.test(
          group?.rating_key,
        ) ||
        !["year", "merge"].includes(group?.kind) ||
        !Array.isArray(group?.years) ||
        !group.years.length ||
        group.years.some(
          (year) => !Number.isInteger(year) || year < 0 || year > 9999,
        ) ||
        new Set(group.years).size !== group.years.length ||
        (group.kind === "year" && group.years.length !== 1) ||
        !Array.isArray(group?.film_ids) ||
        !group.film_ids.length ||
        new Set(group.film_ids).size !== group.film_ids.length ||
        group.film_ids.some(
          (id) =>
            !/^([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/i.test(
              id,
            ),
        )
      )
        throw new Error(ui("This is not a supported backup."));
    }
    for (let row of data.watched || [])
      if (
        row.position != null &&
        (typeof row.position !== "string" || !/^[0-9a-z]+$/.test(row.position))
      )
        throw new Error(ui("This is not a supported backup."));
    if (data.watchlist != null && !Array.isArray(data.watchlist)) {
      throw new Error(ui("This is not a supported backup."));
    }
    if (
      data.watchlistOrderGroups != null &&
      !Array.isArray(data.watchlistOrderGroups)
    )
      throw new Error(ui("This is not a supported backup."));
    for (let group of data.watchlistOrderGroups || []) {
      if (
        !/^[SABCDEF][+-]?$/.test(group?.tier) ||
        !["year", "merge"].includes(group?.kind) ||
        !Array.isArray(group?.years) ||
        !group.years.length ||
        group.years.some(
          (year) => !Number.isInteger(year) || year < 0 || year > 9999,
        ) ||
        new Set(group.years).size !== group.years.length ||
        (group.kind === "year" && group.years.length !== 1) ||
        !Array.isArray(group?.film_ids) ||
        !group.film_ids.length ||
        new Set(group.film_ids).size !== group.film_ids.length ||
        group.film_ids.some(
          (id) =>
            typeof id !== "string" ||
            !/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(id),
        )
      )
        throw new Error(ui("This is not a supported backup."));
    }
    if (data.rankings != null && !Array.isArray(data.rankings)) {
      throw new Error(ui("This is not a supported backup."));
    }
    if (data.personalAwards != null && !Array.isArray(data.personalAwards)) {
      throw new Error(ui("This is not a supported backup."));
    }
    if (data.awardReviews != null && !Array.isArray(data.awardReviews)) {
      throw new Error(ui("This is not a supported backup."));
    }
    if (data.entityNotes != null && !Array.isArray(data.entityNotes)) {
      throw new Error(ui("This is not a supported backup."));
    }
    if (
      data.googleSheetsSpreadsheetId != null &&
      typeof data.googleSheetsSpreadsheetId !== "string"
    ) {
      throw new Error(ui("This is not a supported backup."));
    }

    if (
      data.collectionBallots != null &&
      !Array.isArray(data.collectionBallots)
    )
      throw new Error(ui("This is not a supported backup."));
    for (let ballot of data.collectionBallots || [])
      window.validateCollectionBallot(ballot);

    if (
      data.awardPoolExclusions != null &&
      !Array.isArray(data.awardPoolExclusions)
    )
      throw new Error(ui("This is not a supported backup."));
    if (data.awardShortlist != null && !Array.isArray(data.awardShortlist))
      throw new Error(ui("This is not a supported backup."));
    for (let row of [
      ...(data.awardPoolExclusions || []),
      ...(data.awardShortlist || []),
    ]) {
      if (
        !Number.isInteger(row?.year) ||
        row.year < 0 ||
        row.year > 9999 ||
        typeof row.film_id !== "string" ||
        !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(
          row.film_id,
        )
      )
        throw new Error(ui("This is not a supported backup."));
    }
    for (let row of data.awardShortlist || []) {
      if (
        typeof row.category !== "string" ||
        !row.category ||
        !Array.isArray(row.recipients) ||
        row.recipients.some((name) => typeof name !== "string") ||
        typeof row.detail !== "string"
      )
        throw new Error(ui("This is not a supported backup."));
    }

    for (let row of data.watched || []) {
      if (!row || typeof row !== "object" || !row.film_id) {
        throw new Error(ui("This is not a supported backup."));
      }
      if (
        (row.ranking_is_stashed != null &&
          typeof row.ranking_is_stashed !== "boolean") ||
        (row.rewatch_is_stashed != null &&
          typeof row.rewatch_is_stashed !== "boolean") ||
        (row.ranking_is_stashed === true && row.position != null) ||
        (row.rewatch_is_stashed === true && row.rewatch_position != null)
      ) {
        throw new Error(ui("This is not a supported backup."));
      }
    }
    for (let row of data.watchlist || []) {
      if (!row || typeof row !== "object" || !row.film_id) {
        throw new Error(ui("This is not a supported backup."));
      }
      if (
        (row.is_stashed != null && typeof row.is_stashed !== "boolean") ||
        (row.is_stashed === true && row.position != null)
      ) {
        throw new Error(ui("This is not a supported backup."));
      }
    }
    if (data.rankingStashes != null && !Array.isArray(data.rankingStashes)) {
      throw new Error(ui("This is not a supported backup."));
    }
    let seenStashedFilms = {
      watchlist: new Set(),
      rewatchlist: new Set(),
      watched: new Set(),
    };
    for (let batch of data.rankingStashes || []) {
      if (
        !batch ||
        typeof batch !== "object" ||
        !["watchlist", "rewatchlist", "watched"].includes(batch.category) ||
        typeof batch.name !== "string" ||
        batch.name.trim().length < 1 ||
        batch.name.trim().length > 100 ||
        !Array.isArray(batch.entries)
      ) {
        throw new Error(ui("This is not a supported backup."));
      }
      let scopePattern =
        batch.category === "watched"
          ? /^(unrated|(0\.5|[1-4](\.5)?|5)\|(plus|minus)?)$/
          : /^[SABCDEF][+-]?$/;
      for (let entry of batch.entries) {
        if (
          !entry ||
          typeof entry !== "object" ||
          typeof entry.film_id !== "string" ||
          !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(
            entry.film_id,
          ) ||
          typeof entry.scope_key !== "string" ||
          !scopePattern.test(entry.scope_key) ||
          typeof entry.position !== "string" ||
          !entry.position.trim() ||
          seenStashedFilms[batch.category].has(entry.film_id)
        ) {
          throw new Error(ui("This is not a supported backup."));
        }
        seenStashedFilms[batch.category].add(entry.film_id);
      }
    }
    for (let ranking of data.rankings || []) {
      if (
        !ranking ||
        typeof ranking !== "object" ||
        !ranking.scope ||
        !ranking.scope_type
      ) {
        throw new Error(ui("This is not a supported backup."));
      }
      if (
        ranking.ranking_entries != null &&
        !Array.isArray(ranking.ranking_entries)
      ) {
        throw new Error(ui("This is not a supported backup."));
      }
      for (let entry of ranking.ranking_entries || []) {
        if (!entry || typeof entry !== "object" || !entry.film_id) {
          throw new Error(ui("This is not a supported backup."));
        }
      }
    }
    for (let award of data.personalAwards || []) {
      if (
        award?.category_reviews != null &&
        (typeof award.category_reviews !== "object" ||
          Array.isArray(award.category_reviews) ||
          Object.entries(award.category_reviews).some(
            ([category, status]) =>
              !category.trim() || !["complete", "none"].includes(status),
          ) ||
          (award.scope_type === "years" &&
            Object.keys(award.category_reviews).length))
      )
        throw new Error(ui("This is not a supported backup."));

      if (
        !award ||
        typeof award !== "object" ||
        !award.scope ||
        !award.scope_type
      ) {
        throw new Error(ui("This is not a supported backup."));
      }
      if (
        award.personal_nominations != null &&
        !Array.isArray(award.personal_nominations)
      ) {
        throw new Error(ui("This is not a supported backup."));
      }
      for (let nom of award.personal_nominations || []) {
        if (!nom || typeof nom !== "object" || !nom.category || !nom.film_id) {
          throw new Error(ui("This is not a supported backup."));
        }
      }
    }
    for (let review of data.awardReviews || []) {
      if (
        !review ||
        typeof review !== "object" ||
        !review.year ||
        !review.category
      ) {
        throw new Error(ui("This is not a supported backup."));
      }
    }
    for (let note of data.entityNotes || []) {
      if (
        !note ||
        typeof note !== "object" ||
        !note.entity_kind ||
        !note.entity_key
      ) {
        throw new Error(ui("This is not a supported backup."));
      }
    }
  }
  window.validateBackupPayload = validateBackupPayload;

  async function restoreBackup(value, mode) {
    validateBackupPayload(value);
    let { client } = await readyClient();
    if (mode === "replace") {
      let safetyBackup = await backupValue();
      downloadJson(safetyBackup, stampedFilename("the-oskars-before-restore"));
    }
    let { error } = await client.rpc("restore_personal_archive", {
      p_data: value.data,
      p_mode: mode,
    });
    if (error) throw error;
    window.invalidateCachedSupabaseHydrationSource?.();
  }

  let dataSourcesProfile = null;

  async function handleLetterboxdDisconnect() {
    let confirmMsg = ui(
      "Disconnect Letterboxd RSS sync? This stops automatic intake sync and removes your saved username. Previously imported films and ratings will stay in your archive.",
    );
    if (!window.confirm(confirmMsg)) return;
    let status = document.getElementById("dataSourcesStatus");
    if (status) {
      status.style.display = "block";
      status.textContent = ui("Disconnecting Letterboxd RSS sync…");
    }
    try {
      dataSourcesProfile = await window.setSupabaseProfileLetterboxd("");
      renderDataSources(dataSourcesProfile);
      if (status) {
        status.textContent = ui("Letterboxd RSS sync disconnected.");
      }
    } catch (err) {
      if (status) status.textContent = err.message || String(err);
    }
  }

  function renderDataSources(profile) {
    if (profile !== undefined) dataSourcesProfile = profile;
    let grid = document.getElementById("dataSourcesGrid");
    if (!grid) return;

    let val = source();
    let currentProf = dataSourcesProfile;
    let lbUsername = currentProf?.letterboxd_username || "";
    let lbLastSync = currentProf?.letterboxd_last_synced_at;
    let lbSyncText = lbLastSync
      ? ui("Last synced on {date}.", {
          date: new Date(lbLastSync).toLocaleDateString(),
        })
      : ui("Never synced yet.");

    let imdbCount =
      (val.watched || []).filter(
        (f) =>
          f.url?.includes("imdb.com") ||
          f.imdbId ||
          f.sourceKind === "imdb" ||
          f.source === "imdb",
      ).length +
      (val.watchlist || []).filter(
        (w) =>
          w.url?.includes("imdb.com") || w.imdbId || w.sourceKind === "imdb",
      ).length;

    grid.innerHTML = `
      <article class="data-source-card" id="dataSourceCardFresh">
        <div class="data-source-card-header">
          <span class="eyebrow">${escape(ui("Path 1 · Start fresh"))}</span>
          <span class="data-source-badge data-source-badge--active">${escape(ui("Active"))}</span>
        </div>
        <h3>${escape(ui("Manual logging"))}</h3>
        <p>${escape(ui("Log watches with the header +. Review remaining work in Build your Oskars."))}</p>
        <div class="data-actions">
          <button type="button" class="button-link button-secondary" data-open-quick-add>${escape(ui("Add film"))}</button>
          <a href="films.html?start=fresh" class="button-link button-secondary">${escape(ui("Explore years"))}</a>
        </div>
      </article>

      <article class="data-source-card" id="dataSourceCardLetterboxd">
        <div class="data-source-card-header">
          <span class="eyebrow">${escape(ui("Path 2 · Letterboxd"))}</span>
          <span class="data-source-badge ${lbUsername ? "data-source-badge--connected" : "data-source-badge--disconnected"}">
            ${escape(lbUsername ? ui("Connected") : ui("Not connected"))}
          </span>
        </div>
        <h3>${escape(ui("Letterboxd sync"))}</h3>
        <p>${escape(
          lbUsername
            ? ui("RSS auto-sync active for @{user}. {syncInfo}", {
                user: lbUsername,
                syncInfo: lbSyncText,
              })
            : ui(
                "Public RSS sync is not connected. Enter your username to auto-sync future watches.",
              ),
        )}</p>
        ${
          lbUsername
            ? `<div class="data-actions">
                 <button id="syncNowLetterboxdSourceBtn" type="button" class="button-link">${escape(ui("Sync now"))}</button>
                 <button id="disconnectLetterboxdSourceBtn" type="button" class="button-secondary button-danger-subtle">${escape(ui("Disconnect RSS"))}</button>
                 <a href="#letterboxdImport" class="button-link button-secondary">${escape(ui("Re-import ZIP"))}</a>
               </div>`
            : `<form id="connectLetterboxdForm" class="data-source-connect-form">
                 <input type="text" id="letterboxdUsernameInput" placeholder="Letterboxd username" autocomplete="off" spellcheck="false" required>
                 <button type="submit" class="button-link">${escape(ui("Connect"))}</button>
                 <a href="#letterboxdImport" class="button-link button-secondary">${escape(ui("Import ZIP"))}</a>
               </form>`
        }
      </article>

      <article class="data-source-card" id="dataSourceCardImdb">
        <div class="data-source-card-header">
          <span class="eyebrow">${escape(ui("Path 3 · IMDb"))}</span>
          <span class="data-source-badge ${imdbCount > 0 ? "data-source-badge--connected" : "data-source-badge--disconnected"}">
            ${escape(imdbCount > 0 ? ui("Imported ({count})", { count: imdbCount }) : ui("Not imported"))}
          </span>
        </div>
        <h3>${escape(ui("IMDb import"))}</h3>
        <p>${escape(
          imdbCount > 0
            ? ui(
                "{count} IMDb-sourced film(s) and watchlist item(s) in your archive.",
                { count: imdbCount },
              )
            : ui(
                "Import your ratings.csv and watchlist.csv exports with linear 1–10 to star rating conversion.",
              ),
        )}</p>
        <div class="data-actions">
          <a href="#imdbImport" class="button-link">${escape(ui(imdbCount > 0 ? "Re-import CSVs" : "Import CSVs"))}</a>
        </div>
      </article>

    `;

    document
      .getElementById("connectLetterboxdForm")
      ?.addEventListener("submit", async (event) => {
        event.preventDefault();
        let input = document.getElementById("letterboxdUsernameInput");
        let username = (input?.value || "").trim();
        if (!username) return;
        let status = document.getElementById("dataSourcesStatus");
        if (status) {
          status.style.display = "block";
          status.textContent = ui("Connecting Letterboxd RSS sync…");
        }
        try {
          dataSourcesProfile =
            await window.setSupabaseProfileLetterboxd(username);
          renderDataSources(dataSourcesProfile);
          if (status) {
            status.textContent = ui(
              "Letterboxd username connected. RSS sync will detect future watches.",
            );
          }
        } catch (err) {
          if (status) status.textContent = err.message || String(err);
        }
      });
    document
      .getElementById("syncNowLetterboxdSourceBtn")
      ?.addEventListener("click", async (event) => {
        let button = event.currentTarget;
        let status = document.getElementById("dataSourcesStatus");
        button.disabled = true;
        if (status) {
          status.style.display = "block";
          status.textContent = ui("Syncing from Letterboxd…");
        }
        try {
          let result = await window.syncLetterboxdIntakes?.({ force: true });
          if (result?.status === "synced") {
            if (status) {
              if (result.failedCount > 0) {
                status.textContent =
                  result.createdCount > 0
                    ? ui(
                        "Synced {count} new watch(es), but {failed} could not be synced.",
                        {
                          count: result.createdCount,
                          failed: result.failedCount,
                        },
                      )
                    : ui(
                        "Could not sync {failed} Letterboxd watch(es). Check the film's TMDB match and try again.",
                        {
                          failed: result.failedCount,
                        },
                      );
              } else {
                status.textContent =
                  result.createdCount > 0
                    ? ui(
                        "Synced {count} new watch(es). Review remaining work in Build your Oskars.",
                        {
                          count: result.createdCount,
                        },
                      )
                    : ui("All caught up — no new Letterboxd watches found.");
              }
            }
            dataSourcesProfile = await window.loadSupabaseProfile();
            renderDataSources(dataSourcesProfile);
          } else if (result?.status === "up_to_date") {
            if (status) {
              status.textContent = ui(
                "All caught up — no new Letterboxd watches found.",
              );
            }
          } else if (result?.status === "fetch_failed") {
            if (status) {
              status.textContent = ui(
                "Could not fetch Letterboxd feed (check username or profile privacy).",
              );
            }
          } else {
            if (status)
              status.textContent = result?.reason || ui("Sync finished.");
          }
        } catch (error) {
          if (status) status.textContent = error.message || String(error);
        } finally {
          button.disabled = false;
        }
      });
    document
      .getElementById("disconnectLetterboxdSourceBtn")
      ?.addEventListener("click", handleLetterboxdDisconnect);
    document;
  }

  // Each entry covers one piece of the archive so a user can delete just
  // that part instead of everything (issue: "Data page should have a
  // delete section"). `opinion: true` marks the categories the old
  // single-button "Erase opinions" control used to bundle together - the
  // "Just opinions" shortcut checkbox recreates that exact bundle instead
  // of a second, half-overlapping code path. Ordering doesn't matter -
  // every run() is safe to call after an earlier one already removed its
  // rows (deleteAll/update simply touch zero rows), which lets "Delete
  // selected" run every checked category in one pass regardless of order.
  const DELETE_CATEGORIES = [
    {
      id: "watched",
      label: "Watched history",
      description:
        "Removes every watched film, along with its rating, review, and rewatch preference.",
      async run(client) {
        await deleteAll(client, "watched");
      },
    },
    {
      id: "ratings",
      label: "Ratings and reviews",
      description:
        "Clears star ratings, music scores, and written reviews. Watch dates and history stay.",
      opinion: true,
      async run(client) {
        let { error } = await client
          .from("watched")
          .update({
            rating: null,
            rating_modifier: null,
            review: null,
            music_score: null,
            music_rating: null,
            music_rating_value: null,
            updated_at: new Date().toISOString(),
          })
          .not("id", "is", null);
        if (error) throw error;
      },
    },
    {
      id: "rewatch",
      label: "Rewatch preferences",
      description: 'Clears "want to rewatch" flags and rewatch tiers.',
      opinion: true,
      async run(client) {
        let { error } = await client
          .from("watched")
          .update({
            want_to_rewatch: false,
            rewatch_tier: null,
            rewatch_tier_modifier: null,
            rewatch_position: null,
            updated_at: new Date().toISOString(),
          })
          .not("id", "is", null);
        if (error) throw error;
      },
    },
    {
      id: "watchlist",
      label: "Watchlist",
      description:
        "Removes every film from your watchlist, including its tier and order.",
      async run(client) {
        await deleteAll(client, "watchlist");
        await deleteAll(client, "declined_official_watchlist_adds", "film_id");
      },
    },
    {
      id: "watchlist-tiers",
      label: "Watchlist tiers",
      description:
        "Clears interest tiers on watchlist entries. Membership and order stay.",
      opinion: true,
      async run(client) {
        let { error } = await client
          .from("watchlist")
          .update({
            tier: null,
            tier_modifier: null,
            updated_at: new Date().toISOString(),
          })
          .not("id", "is", null);
        if (error) throw error;
      },
    },
    {
      id: "watchlist-ranking",
      label: "Watchlist ranking",
      description:
        "Clears your manual watchlist order. Membership and tiers stay.",
      async run(client) {
        let { error } = await client
          .from("watchlist")
          .update({ position: "", updated_at: new Date().toISOString() })
          .not("id", "is", null);
        if (error) throw error;
      },
    },
    {
      id: "rankings",
      label: "Rankings (watched films)",
      description:
        "Deletes every year/decade/century/all-time ranking, and saved ranking-review progress.",
      opinion: true,
      async run(client) {
        let { error } = await client.rpc("clear_watched_order");
        if (error) throw error;
      },
    },
    {
      id: "awards",
      label: "Awards",
      description:
        "Deletes every personal award ballot, its nominations, reviewed status, annual shortlists, and hidden annual candidate films.",
      opinion: true,
      async run(client) {
        await deleteAll(client, "personal_awards");
        await deleteAll(client, "award_reviews", "category");
        await deleteAll(client, "collection_ballots");
        await deleteAll(client, "award_pool_exclusions");
        await deleteAll(client, "award_shortlist");
      },
    },
    {
      id: "notes",
      label: "Notes",
      description:
        "Deletes notes left on people, periods, franchises, tags, categories, and projects.",
      opinion: true,
      async run(client) {
        await deleteAll(client, "entity_notes");
      },
    },
    {
      id: "tags",
      label: "Tags",
      description: "Deletes your custom tags and removes them from every film.",
      async run(client) {
        await deleteAll(client, "tags");
      },
    },
    {
      id: "projects",
      label: "Projects and collections",
      description:
        "Deletes every project and collection you've built, and any local film order inside them.",
      async run(client) {
        await deleteAll(client, "projects");
        await deleteAll(client, "collections");
        await deleteAll(client, "local_ranks", "film_id");
      },
    },
  ];

  function setupDeleteDataRows() {
    let container = document.getElementById("deleteDataRows");
    let status = document.getElementById("deleteDataStatus");
    let selectedBtn = document.getElementById("deleteSelectedBtn");
    let selectAll = document.getElementById("deleteSelectAll");
    let selectOpinions = document.getElementById("deleteSelectOpinions");
    if (!container || !selectedBtn || !selectAll || !selectOpinions) return;

    if (!container.children.length) {
      container.innerHTML = DELETE_CATEGORIES.map(
        (category) => `
        <label class="data-delete-row">
          <input type="checkbox" data-delete-category="${escape(category.id)}" />
          <span>
            <h4>${escape(ui(category.label))}</h4>
            <p>${escape(ui(category.description))}</p>
          </span>
        </label>`,
      ).join("");
    }

    let checkboxes = [...container.querySelectorAll("[data-delete-category]")];
    function checkedCategories() {
      return DELETE_CATEGORIES.filter((category) =>
        checkboxes.find(
          (box) => box.dataset.deleteCategory === category.id && box.checked,
        ),
      );
    }
    function syncSelectedButton() {
      selectedBtn.disabled = checkedCategories().length === 0;
    }
    checkboxes.forEach((box) =>
      box.addEventListener("change", syncSelectedButton),
    );

    selectAll.addEventListener("change", () => {
      checkboxes.forEach((box) => (box.checked = selectAll.checked));
      syncSelectedButton();
    });
    selectOpinions.addEventListener("change", () => {
      checkboxes.forEach((box) => {
        let category = DELETE_CATEGORIES.find(
          (item) => item.id === box.dataset.deleteCategory,
        );
        if (category?.opinion) box.checked = selectOpinions.checked;
      });
      syncSelectedButton();
    });

    selectedBtn.addEventListener("click", async () => {
      let categories = checkedCategories();
      if (!categories.length) return;
      if (
        !confirm(
          ui(
            "Permanently delete this, with no way to undo it: {labels}? A backup downloads first.",
            {
              labels: categories
                .map((category) => ui(category.label))
                .join(", "),
            },
          ),
        )
      )
        return;
      selectedBtn.disabled = true;
      try {
        let { client } = await readyClient();
        downloadJson(
          await window.buildSupabaseAccountBackup(),
          stampedFilename("the-oskars-before-delete"),
        );
        for (let category of categories) await category.run(client);
        window.invalidateCachedSupabaseHydrationSource?.();
        window.OSKARS_SUPABASE_HYDRATION_SOURCE = null;
        window.OSKARS_STATE_HYDRATION_COMPLETE = false;
        hasArchiveData = await window.loadSupabaseArchivePresence();
        renderWorkspace();
        renderDataSources();
        status.textContent = ui("Deleted: {labels}.", {
          labels: categories.map((category) => ui(category.label)).join(", "),
        });
        checkboxes.forEach((box) => (box.checked = false));
        selectAll.checked = false;
        selectOpinions.checked = false;
      } catch (error) {
        status.textContent = error.message || String(error);
      } finally {
        syncSelectedButton();
      }
    });
  }

  async function refreshSource() {
    let refreshed = await window.loadSupabaseLegacyHydrationSource();
    window.OSKARS_SUPABASE_HYDRATION_SOURCE = refreshed;
    window.applySharedFilmArchive?.(
      window.buildSharedFilmArchiveFromSupabase(
        refreshed.catalogFilms,
        refreshed.franchises,
      ),
    );
    Object.assign(window.state, window.projectSupabaseArchiveState(refreshed));
    window.rebuildAggregates();
    hasArchiveData = !archiveIsEmpty(refreshed);
    renderWorkspace();
    renderDataSources();
  }

  async function initialize() {
    setupDeleteDataRows();
    hasArchiveData = await window.loadSupabaseArchivePresence();
    renderWorkspace();
    renderDataSources();
    window
      .loadSupabaseProfile?.()
      .then((profile) => renderDataSources(profile))
      .catch(() => {});

    document
      .getElementById("downloadBtn")
      .addEventListener("click", async () => {
        let status = document.getElementById("downloadStatus");
        try {
          downloadJson(
            await backupValue(),
            stampedFilename("the-oskars-backup"),
          );
          status.textContent = ui("Backup downloaded.");
        } catch (error) {
          status.textContent = error.message || String(error);
        }
      });
    document
      .getElementById("downloadAccountBackupBtn")
      ?.addEventListener("click", async () => {
        let status = document.getElementById("downloadStatus");
        try {
          if (status) status.textContent = ui("Building full account backup…");
          let backup = await window.buildSupabaseAccountBackup();
          downloadJson(backup, stampedFilename("the-oskars-account-backup"));
          if (status)
            status.textContent = ui("Full account backup downloaded.");
        } catch (error) {
          if (status) status.textContent = error.message || String(error);
        }
      });
    document
      .getElementById("uploadInput")
      .addEventListener("change", async (event) => {
        let status = document.getElementById("restoreStatus");
        try {
          pendingBackup = JSON.parse(await event.target.files?.[0]?.text());
          if (pendingBackup?.format !== "the-oskars-supabase-backup")
            throw new Error(ui("Unsupported backup format."));
          validateBackupPayload(pendingBackup);
          status.textContent = ui(
            "Backup from {date}: {watched} watched, {watchlist} watchlist, {rankings} ranking scope(s).",
            {
              date: pendingBackup.exportedAt || ui("unknown date"),
              watched: pendingBackup.data?.watched?.length || 0,
              watchlist: pendingBackup.data?.watchlist?.length || 0,
              rankings: pendingBackup.data?.rankings?.length || 0,
            },
          );
          document.getElementById("jsonImportApplyBtn").disabled = false;
        } catch (error) {
          pendingBackup = null;
          status.textContent = error.message || String(error);
        }
      });
    document
      .getElementById("jsonImportApplyBtn")
      .addEventListener("click", async (event) => {
        if (!pendingBackup) return;
        let button = event.currentTarget;
        let status = document.getElementById("restoreStatus");
        button.disabled = true;
        try {
          await restoreBackup(
            pendingBackup,
            document.getElementById("restoreModeSelect").value,
          );
          await refreshSource();
          status.textContent = ui("Backup restored to your account.");
        } catch (error) {
          status.textContent = error.message || String(error);
        } finally {
          button.disabled = false;
        }
      });

    function blockedImportMessage(proposal, fallback) {
      let errors = proposal?.validation?.errors || [];
      if (
        errors.some((entry) =>
          String(entry?.message || "").includes("changes no canonical data"),
        )
      )
        return ui(
          "Nothing new to import: everything in this export is already in your archive.",
        );
      let findings = errors
        .map((entry) =>
          [entry?.path, entry?.message].filter(Boolean).join(": "),
        )
        .filter(Boolean);
      if (!findings.length) return fallback;
      let shown = findings.slice(0, 5).join(" ");
      return findings.length > 5
        ? `${shown} ${ui("(and {count} more)", { count: findings.length - 5 })}`
        : shown;
    }

    function renderLetterboxdConfirmationCard(proposal) {
      let report = proposal?.report || {};
      let archiveAdded = report.archiveAdded || 0;
      let watchedOtherAdded = report.watchedOtherAdded || 0;
      let watchedArchiveMerged = report.watchedArchiveMerged || 0;
      let watchedOtherMerged = report.watchedOtherMerged || 0;
      let newWatchedCount = archiveAdded + watchedOtherAdded;
      let updatedWatchedCount = watchedArchiveMerged + watchedOtherMerged;
      let filmsParsed =
        report.filmsParsed || newWatchedCount + updatedWatchedCount;
      let watchlistAdded = report.watchlistAdded || 0;
      let watchlistMerged = report.watchlistMerged || 0;
      let watchlistRemoved = report.watchlistRemoved || 0;
      let totalWatchlist = watchlistAdded + watchlistMerged;

      let warnings = report.warnings || [];
      let warningsHtml = warnings.length
        ? `<div class="data-import-warnings">${warnings.map((w) => escape(w)).join("<br>")}</div>`
        : "";
      let skippedHtml =
        report.skipped > 0
          ? `<p class="data-panel-status" style="margin: 0;">${escape(ui("{count} row(s) skipped (missing required title or year).", { count: report.skipped }))}</p>`
          : "";

      return `<div class="data-import-confirm-card">
        <div class="data-import-confirm-header">
          <h4>${escape(ui("Ready to import"))}</h4>
          <p>${escape(ui("Review what was found in your Letterboxd export before saving:"))}</p>
        </div>
        <div class="data-import-stats-grid">
          <div class="data-import-stat-item">
            <span class="data-import-stat-val">${filmsParsed}</span>
            <span class="data-import-stat-lbl">${escape(ui("Watched films"))}</span>
            <span class="data-import-stat-sub">${newWatchedCount} ${escape(ui("new"))} · ${updatedWatchedCount} ${escape(ui("updated"))}</span>
          </div>
          <div class="data-import-stat-item">
            <span class="data-import-stat-val">${totalWatchlist}</span>
            <span class="data-import-stat-lbl">${escape(ui("Watchlist items"))}</span>
            <span class="data-import-stat-sub">${watchlistAdded} ${escape(ui("new"))} · ${watchlistMerged} ${escape(ui("updated"))}${watchlistRemoved ? ` · ${watchlistRemoved} ${escape(ui("watched"))}` : ""}</span>
          </div>
        </div>
        ${warningsHtml}
        ${skippedHtml}
        <div class="data-actions" style="margin-top: 10px; display: flex; gap: 8px; flex-wrap: wrap;">
          <button type="button" id="letterboxdConfirmImportBtn">${escape(ui("Confirm import"))}</button>
          <button type="button" id="letterboxdCancelImportBtn" class="button-secondary">${escape(ui("Cancel"))}</button>
        </div>
      </div>`;
    }

    function renderImdbConfirmationCard(proposal) {
      let report = proposal?.report || {};
      let archiveAdded = report.archiveAdded || 0;
      let watchedOtherAdded = report.watchedOtherAdded || 0;
      let watchedArchiveMerged = report.watchedArchiveMerged || 0;
      let watchedOtherMerged = report.watchedOtherMerged || 0;
      let newWatchedCount = archiveAdded + watchedOtherAdded;
      let updatedWatchedCount = watchedArchiveMerged + watchedOtherMerged;
      let filmsParsed =
        report.filmsParsed || newWatchedCount + updatedWatchedCount;
      let watchlistAdded = report.watchlistAdded || 0;
      let watchlistMerged = report.watchlistMerged || 0;
      let watchlistRemoved = report.watchlistRemoved || 0;
      let totalWatchlist = watchlistAdded + watchlistMerged;

      let warnings = report.warnings || [];
      let warningsHtml = warnings.length
        ? `<div class="data-import-warnings">${warnings.map((w) => escape(w)).join("<br>")}</div>`
        : "";
      let skippedHtml =
        report.skipped > 0
          ? `<p class="data-panel-status" style="margin: 0;">${escape(ui("{count} row(s) skipped (missing required title or year).", { count: report.skipped }))}</p>`
          : "";

      return `<div class="data-import-confirm-card">
        <div class="data-import-confirm-header">
          <h4>${escape(ui("Ready to import"))}</h4>
          <p>${escape(ui("Review what was found in your IMDb export before saving:"))}</p>
        </div>
        <div class="data-import-stats-grid">
          <div class="data-import-stat-item">
            <span class="data-import-stat-val">${filmsParsed}</span>
            <span class="data-import-stat-lbl">${escape(ui("Watched films"))}</span>
            <span class="data-import-stat-sub">${newWatchedCount} ${escape(ui("new"))} · ${updatedWatchedCount} ${escape(ui("updated"))}</span>
          </div>
          <div class="data-import-stat-item">
            <span class="data-import-stat-val">${totalWatchlist}</span>
            <span class="data-import-stat-lbl">${escape(ui("Watchlist items"))}</span>
            <span class="data-import-stat-sub">${watchlistAdded} ${escape(ui("new"))} · ${watchlistMerged} ${escape(ui("updated"))}${watchlistRemoved ? ` · ${watchlistRemoved} ${escape(ui("watched"))}` : ""}</span>
          </div>
        </div>
        ${warningsHtml}
        ${skippedHtml}
        <div class="data-actions" style="margin-top: 10px; display: flex; gap: 8px; flex-wrap: wrap;">
          <button type="button" id="imdbConfirmImportBtn">${escape(ui("Confirm import"))}</button>
          <button type="button" id="imdbCancelImportBtn" class="button-secondary">${escape(ui("Cancel"))}</button>
        </div>
      </div>`;
    }

    document
      .getElementById("letterboxdZipInput")
      ?.addEventListener("change", async (event) => {
        let status = document.getElementById("letterboxdImportStatus");
        let progress = document.getElementById("letterboxdImportProgress");
        let file = event.target.files?.[0];
        if (!file) return;
        if (progress) {
          progress.hidden = false;
          progress.removeAttribute("max");
          progress.removeAttribute("value");
        }
        status.innerHTML = `<span class="data-panel-subtext">${escape(ui("Reading and parsing your export…"))}</span>`;
        try {
          await ensureArchive();
          pendingLetterboxd = await window.proposeLetterboxdZipImport(file, {
            baseState: window.state,
          });
          // Films with no archive match get their TMDB details looked up
          // now, before saving - the shared catalog is create-only once a
          // film row exists (issue #440), so this is the only point a
          // fresh film's metadata can still be filled in automatically.
          let freshCount =
            pendingLetterboxd.report?.freshArchiveFilms?.length || 0;
          if (freshCount) {
            status.innerHTML = `<span class="data-panel-subtext">${escape(
              ui("Looking up film details for {count} new film(s)…", {
                count: freshCount,
              }),
            )}</span>`;
            await window.enrichLetterboxdProposalMetadata(pendingLetterboxd, {
              onProgress(done, total) {
                if (progress) {
                  progress.hidden = false;
                  progress.max = total || 1;
                  progress.value = done;
                }
                status.innerHTML = `<span class="data-panel-subtext">${escape(
                  ui("Looking up film details ({done}/{total})…", {
                    done,
                    total,
                  }),
                )}</span>`;
              },
            });
          }
          if (progress) progress.hidden = true;
          if (!pendingLetterboxd.allowed) {
            let errorMsg = blockedImportMessage(
              pendingLetterboxd,
              ui("Letterboxd export could not be imported."),
            );
            status.innerHTML = `<div class="data-import-confirm-card"><strong style="color: var(--error);">${escape(errorMsg)}</strong></div>`;
          } else {
            status.innerHTML =
              renderLetterboxdConfirmationCard(pendingLetterboxd);
          }
        } catch (error) {
          pendingLetterboxd = null;
          if (progress) progress.hidden = true;
          status.innerHTML = `<div class="data-import-confirm-card"><strong style="color: var(--error);">${escape(error.message || String(error))}</strong></div>`;
        }
      });

    document
      .getElementById("letterboxdImport")
      ?.addEventListener("click", async (event) => {
        let confirmBtn = event.target.closest("#letterboxdConfirmImportBtn");
        let cancelBtn = event.target.closest("#letterboxdCancelImportBtn");
        if (cancelBtn) {
          pendingLetterboxd = null;
          let fileInput = document.getElementById("letterboxdZipInput");
          if (fileInput) fileInput.value = "";
          let progress = document.getElementById("letterboxdImportProgress");
          if (progress) progress.hidden = true;
          let status = document.getElementById("letterboxdImportStatus");
          if (status)
            status.innerHTML = `<span class="data-panel-subtext">${escape(ui("Import cancelled. The ZIP never leaves this browser."))}</span>`;
          return;
        }
        if (confirmBtn) {
          if (!pendingLetterboxd) return;
          let status = document.getElementById("letterboxdImportStatus");
          let progress = document.getElementById("letterboxdImportProgress");
          confirmBtn.disabled = true;
          status.innerHTML = `<div class="data-import-saving-box">
            <div class="data-import-saving-title">${escape(ui("Saving to your account…"))}</div>
            <div class="data-import-saving-step" id="letterboxdImportSavingStep">${escape(ui("Preparing records… Don't close this tab."))}</div>
          </div>`;
          if (progress) {
            progress.hidden = false;
            progress.removeAttribute("value");
          }
          function onProgress(stage, done, total) {
            if (progress) {
              progress.hidden = false;
              progress.max = total || 1;
              if (done === 0) progress.removeAttribute("value");
              else progress.value = done;
            }
            let stepEl = document.getElementById("letterboxdImportSavingStep");
            let msg = ui(
              "Saving {stage} ({done}/{total})… Don't close this tab.",
              {
                stage,
                done,
                total,
              },
            );
            if (stepEl) stepEl.textContent = msg;
          }
          try {
            let result = await window.applyImportProposal(pendingLetterboxd, {
              onProgress,
              persist: window.persistSupabaseImportProposal,
            });
            if (!result?.ok)
              throw new Error(
                result?.errors?.join(" ") || ui("Import failed."),
              );
            await refreshSource();
            try {
              await window.updateSupabaseProfileLetterboxdLastSynced?.(
                new Date().toISOString(),
              );
            } catch (syncErr) {
              console.warn(
                "Could not update Letterboxd last synced date",
                syncErr,
              );
            }
            let importedCount =
              pendingLetterboxd?.report?.archiveAdded ||
              pendingLetterboxd?.report?.filmsAdded ||
              0;
            let profile = await window.loadSupabaseProfile?.();
            let celebrationText =
              importedCount > 0
                ? ui(
                    "Your {count} films are in! Explore your decades or head to Home.",
                    { count: importedCount },
                  )
                : ui("Letterboxd import saved to your account.");
            let connectCta = !profile?.letterboxd_username
              ? `<a class="button-link button-secondary" href="#dataSourceCardLetterboxd">${escape(ui("Connect username for RSS sync"))}</a>`
              : "";
            status.innerHTML = `<div class="data-import-success"><strong>${escape(celebrationText)}</strong><div class="data-actions" style="margin-top: 10px; display: flex; gap: 8px; flex-wrap: wrap;"><a class="button-link" href="periods.html">${escape(ui("Explore your decades →"))}</a><a class="button-link button-secondary" href="index.html">${escape(ui("Go to Home"))}</a>${connectCta}</div></div>`;
            pendingLetterboxd = null;
            let fileInput = document.getElementById("letterboxdZipInput");
            if (fileInput) fileInput.value = "";
          } catch (error) {
            status.innerHTML = `<div class="data-import-confirm-card"><strong style="color: var(--error);">${escape(error.message || String(error))}</strong></div>`;
          } finally {
            if (progress) progress.hidden = true;
          }
        }
      });

    document
      .getElementById("imdbCsvInput")
      ?.addEventListener("change", async (event) => {
        let status = document.getElementById("imdbImportStatus");
        let progress = document.getElementById("imdbImportProgress");
        let fileList = Array.from(event.target.files || []);
        if (!fileList.length) return;
        if (progress) {
          progress.hidden = false;
          progress.removeAttribute("max");
          progress.removeAttribute("value");
        }
        status.innerHTML = `<span class="data-panel-subtext">${escape(ui("Reading and parsing your export…"))}</span>`;
        try {
          await ensureArchive();
          pendingImdbFiles = {};
          for (let file of fileList) {
            pendingImdbFiles[file.name] = await file.text();
          }
          pendingImdb = window.proposeImdbImport(pendingImdbFiles, {
            baseState: window.state,
            fileName: Object.keys(pendingImdbFiles).join(", "),
          });
          let freshCount = pendingImdb.report?.freshArchiveFilms?.length || 0;
          if (freshCount) {
            status.innerHTML = `<span class="data-panel-subtext">${escape(
              ui("Looking up film details for {count} new film(s)…", {
                count: freshCount,
              }),
            )}</span>`;
            await window.enrichImdbProposalMetadata(pendingImdb, {
              onProgress(done, total) {
                if (progress) {
                  progress.hidden = false;
                  progress.max = total || 1;
                  progress.value = done;
                }
                status.innerHTML = `<span class="data-panel-subtext">${escape(
                  ui("Looking up film details ({done}/{total})…", {
                    done,
                    total,
                  }),
                )}</span>`;
              },
            });
          }
          if (progress) progress.hidden = true;
          if (!pendingImdb.allowed) {
            let errorMsg = blockedImportMessage(
              pendingImdb,
              ui("IMDb export could not be imported."),
            );
            status.innerHTML = `<div class="data-import-confirm-card"><strong style="color: var(--error);">${escape(errorMsg)}</strong></div>`;
          } else {
            status.innerHTML = renderImdbConfirmationCard(pendingImdb);
          }
        } catch (error) {
          pendingImdb = null;
          if (progress) progress.hidden = true;
          status.innerHTML = `<div class="data-import-confirm-card"><strong style="color: var(--error);">${escape(error.message || String(error))}</strong></div>`;
        }
      });

    document
      .getElementById("imdbImport")
      ?.addEventListener("click", async (event) => {
        let confirmBtn = event.target.closest("#imdbConfirmImportBtn");
        let cancelBtn = event.target.closest("#imdbCancelImportBtn");
        if (cancelBtn) {
          pendingImdb = null;
          pendingImdbFiles = {};
          let fileInput = document.getElementById("imdbCsvInput");
          if (fileInput) fileInput.value = "";
          let progress = document.getElementById("imdbImportProgress");
          if (progress) progress.hidden = true;
          let status = document.getElementById("imdbImportStatus");
          if (status)
            status.innerHTML = `<span class="data-panel-subtext">${escape(ui("Import cancelled. Upload ratings.csv or watchlist.csv (or both)."))}</span>`;
          return;
        }
        if (confirmBtn) {
          if (!pendingImdb) return;
          let status = document.getElementById("imdbImportStatus");
          let progress = document.getElementById("imdbImportProgress");
          confirmBtn.disabled = true;
          status.innerHTML = `<div class="data-import-saving-box">
            <div class="data-import-saving-title">${escape(ui("Saving to your account…"))}</div>
            <div class="data-import-saving-step" id="imdbImportSavingStep">${escape(ui("Preparing records… Don't close this tab."))}</div>
          </div>`;
          if (progress) {
            progress.hidden = false;
            progress.max = 6;
            progress.value = 0;
          }
          function onProgress(stage, done, total) {
            if (progress) {
              progress.hidden = false;
              progress.max = total || 1;
              progress.value = done;
            }
            let stepEl = document.getElementById("imdbImportSavingStep");
            let msg = ui(
              "Saving {stage} ({done}/{total})… Don't close this tab.",
              {
                stage,
                done,
                total,
              },
            );
            if (stepEl) stepEl.textContent = msg;
          }
          try {
            let result = await window.applyImportProposal(pendingImdb, {
              onProgress,
              persist: window.persistSupabaseImportProposal,
            });
            if (!result?.ok)
              throw new Error(
                result?.errors?.join(" ") || ui("Import failed."),
              );
            await refreshSource();
            let importedCount =
              pendingImdb?.report?.archiveAdded ||
              pendingImdb?.report?.filmsAdded ||
              0;
            let celebrationText =
              importedCount > 0
                ? ui(
                    "Your {count} films are in! Explore your decades or head to Home.",
                    { count: importedCount },
                  )
                : ui("IMDb import saved to your account.");
            let watchlistCta = pendingImdb?.report?.watchlistAdded
              ? `<a class="button-link button-secondary" href="watchlist.html">${escape(ui("Organise watchlist"))}</a>`
              : "";
            status.innerHTML = `<div class="data-import-success"><strong>${escape(celebrationText)}</strong><div class="data-actions" style="margin-top: 10px; display: flex; gap: 8px; flex-wrap: wrap;"><a class="button-link" href="periods.html">${escape(ui("Explore your decades →"))}</a><a class="button-link button-secondary" href="index.html">${escape(ui("Go to Home"))}</a>${watchlistCta}</div></div>`;
            pendingImdb = null;
            pendingImdbFiles = {};
            let fileInput = document.getElementById("imdbCsvInput");
            if (fileInput) fileInput.value = "";
          } catch (error) {
            status.innerHTML = `<div class="data-import-confirm-card"><strong style="color: var(--error);">${escape(error.message || String(error))}</strong></div>`;
          } finally {
            if (progress) progress.hidden = true;
          }
        }
      });

    function handleHashNavigation() {
      let hash = window.location.hash;
      if (!hash) return;
      let target = document.querySelector(hash);
      if (target && target.classList.contains("data-panel")) {
        setTimeout(() => {
          target.scrollIntoView({ behavior: "smooth", block: "start" });
          target.classList.add("data-panel--target-highlight");
          setTimeout(() => {
            target.classList.remove("data-panel--target-highlight");
          }, 2500);
        }, 100);
      }
    }
    handleHashNavigation();
    window.addEventListener?.("hashchange", handleHashNavigation);

    initImportTabs();
  }

  const IMPORT_TAB_PANELS = ["letterboxdImport", "imdbImport"];

  function switchImportTab(panelId) {
    if (!IMPORT_TAB_PANELS.includes(panelId)) return;
    let tabs = document.querySelectorAll?.(".data-import-tab") || [];
    tabs.forEach((tab) => {
      let isTarget = tab.getAttribute?.("aria-controls") === panelId;
      tab.classList?.toggle?.("is-active", isTarget);
      tab.setAttribute?.("aria-selected", isTarget ? "true" : "false");
    });
    IMPORT_TAB_PANELS.forEach((id) => {
      let panel = document.getElementById(id);
      if (panel) {
        panel.hidden = id !== panelId;
      }
    });
  }

  function initImportTabs() {
    let tabs = document.querySelectorAll?.(".data-import-tab") || [];
    tabs.forEach((tab) => {
      tab.addEventListener?.("click", () => {
        let panelId = tab.getAttribute?.("aria-controls");
        if (panelId) {
          switchImportTab(panelId);
          if (window.location?.hash !== `#${panelId}`) {
            try {
              window.history?.replaceState?.(null, "", `#${panelId}`);
            } catch {
              if (window.location) window.location.hash = panelId;
            }
          }
        }
      });
    });

    function syncTabFromHash() {
      let hash = (window.location?.hash || "").replace(/^#/, "");
      if (IMPORT_TAB_PANELS.includes(hash)) {
        switchImportTab(hash);
      }
    }

    window.addEventListener?.("hashchange", syncTabFromHash);
    window.addEventListener?.("click", (e) => {
      let link = e.target?.closest?.('a[href^="#"]');
      if (!link) return;
      let targetId = (link.getAttribute?.("href") || "").slice(1);
      if (IMPORT_TAB_PANELS.includes(targetId)) {
        switchImportTab(targetId);
      }
    });

    syncTabFromHash();
  }

  initialize().catch((error) => {
    console.error("Failed to initialize Supabase data tools", error);
    let container = document.querySelector(".data-workspace");
    if (container) {
      container.innerHTML = `<div class="detail-empty"><h2>${escape(ui("Could not load data tools"))}</h2><p>${escape(error.message || String(error))}</p></div>`;
    }
  });
})();
