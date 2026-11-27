/** @file Owns named ranking batches and atomic stash/restore writes for the Merge hub. */
(function () {
  async function refresh(category, isCurrent) {
    window.supabaseWorkspaceContext.assertCurrentWorkspaceMutation(isCurrent);
    window.invalidateCachedSupabaseHydrationSource?.();
    await window.loadSupabaseWorkspace({
      parts: [category === "watchlist" ? "watchlist" : "watched"],
      force: true,
    });
    window.supabaseWorkspaceContext.assertCurrentWorkspaceMutation(isCurrent);
    if (category === "watchlist") await window.loadWatchlistOrdering();
    else if (category === "rewatchlist") await window.loadRewatchOrdering();
    else await window.loadWatchedOrdering();
    window.supabaseWorkspaceContext.assertCurrentWorkspaceMutation(isCurrent);
  }

  /** Loads named stashes and their frozen entries for one ranking category. @param {string} category Ranking category. @returns {Promise<Object[]>} Batches with ordered entries. */
  window.loadSupabaseRankingStashes = async function (category) {
    let ready = await window.ensureSupabaseClient();
    if (!ready) throw new Error("Supabase not configured.");
    let isCurrent = window.supabaseWorkspaceContext.beginWorkspaceMutation();
    let owner = window.getSupabaseCurrentUser()?.id;
    let fetch = window.supabaseWorkspaceContext.fetchAllSupabaseRows;
    let [batches, entries] = await Promise.all([
      fetch((withCount) =>
        ready.client
          .from("ranking_stashes")
          .select(
            "id,name,category,created_at",
            withCount ? { count: "exact" } : undefined,
          )
          .eq("user_id", owner)
          .eq("category", category)
          .order("created_at")
          .order("id"),
      ),
      fetch((withCount) =>
        ready.client
          .from("ranking_stash_entries")
          .select(
            "id,stash_id,film_id,scope_key,position,films(id,title,year,poster_url,type)",
            withCount ? { count: "exact" } : undefined,
          )
          .eq("user_id", owner)
          .eq("category", category)
          .order("id"),
      ),
    ]);
    window.supabaseWorkspaceContext.assertCurrentWorkspaceMutation(isCurrent);
    let byBatch = new Map();
    for (let row of entries) {
      if (!byBatch.has(row.stash_id)) byBatch.set(row.stash_id, []);
      byBatch.get(row.stash_id).push(row);
    }
    return batches
      .map((batch) => ({
        ...batch,
        entries: (byBatch.get(batch.id) || []).sort((a, b) =>
          category === "rewatchlist"
            ? Number(a.position) - Number(b.position)
            : a.position < b.position
              ? -1
              : a.position > b.position
                ? 1
                : 0,
        ),
      }))
      .filter((batch) => batch.entries.length);
  };

  /** Freezes the active sequence into a new named batch. @param {string} category Ranking category. @param {string|null} name Optional batch name. @param {string|null} [scopeKey] Exact tier or rating, or all shelves. @returns {Promise<string>} Created batch id. */
  window.stashSupabaseRanking = async function (
    category,
    name,
    scopeKey = null,
  ) {
    let ready = await window.ensureSupabaseClient();
    if (!ready) throw new Error("Supabase not configured.");
    let isCurrent = window.supabaseWorkspaceContext.beginWorkspaceMutation();
    let { data, error } = await ready.client.rpc("stash_ranking", {
      p_category: category,
      p_name: name || null,
      p_scope_key: scopeKey,
    });
    if (error) throw error;
    await refresh(category, isCurrent);
    return data;
  };

  /** Restores a selected stash shelf or saves its reviewed merge with the active batch. @param {string} category Ranking category. @param {string} stashId Selected batch. @param {string|null} [scopeKey] Exact shelf, or all shelves for restore. @param {Object[]|null} [entries] Reviewed merged order, or null for restore. @returns {Promise<number>} Restored or merged film count. */
  window.restoreSupabaseRankingStash = async function (
    category,
    stashId,
    scopeKey = null,
    entries = null,
  ) {
    let ready = await window.ensureSupabaseClient();
    if (!ready) throw new Error("Supabase not configured.");
    let isCurrent = window.supabaseWorkspaceContext.beginWorkspaceMutation();
    let { data, error } = await ready.client.rpc("restore_ranking_stash", {
      p_stash_id: stashId,
      p_scope_key: scopeKey,
      p_entries: entries,
    });
    if (error) throw error;
    await refresh(category, isCurrent);
    return Number(data) || 0;
  };
})();
