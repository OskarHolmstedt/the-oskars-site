/** @file Owns account-scoped confirmed watchlist shelves and constructed groups over the single global order. */

(function () {
  let store = window.createShelfOrderingStore({
    label: "watchlist",
    tierField: "tier",
    table: "watchlist_order_groups",
    loadGroups: () => window.loadSupabaseWatchlistOrderGroups(),
    getTierRows: (tier) => window.supabaseWatchlistTierItemsInOrder(tier),
    hasPosition: (row) => Boolean(row.position),
  });

  /**
   * Loads persisted ordering progress for the active account.
   * @returns {Promise<void>}
   */
  window.loadWatchlistOrdering = store.load;

  /**
   * Returns the year shelf key, with 0 reserved for unknown release years.
   * @param {Object} row
   * @returns {number}
   */
  window.watchlistOrderYear = store.orderYear;

  /**
   * Describes pending and confirmed year shelves for an exact tier.
   * @param {string} tier
   * @returns {Object[]}
   */
  window.watchlistOrderingShelves = store.shelves;

  /**
   * Returns disjoint confirmed groups, falling back to confirmed atomic years when a composite changes.
   * @param {string} tier
   * @returns {Object[]}
   */
  window.watchlistOrderingBlocks = store.blocks;

  /**
   * Splits constructed groups back to confirmed years without changing global positions.
   * @param {string} tier
   * @param {string} [blockId] One composite's year key, or every composite when omitted.
   * @returns {Promise<void>}
   */
  window.splitWatchlistOrderingGroups = store.splitGroups;

  /**
   * Atomically saves a confirmed year shelf or a merge of two reviewed groups.
   * @param {string} tier
   * @param {number[]} years
   * @param {Object[]} rows Rows in the reviewed order, including their original versions.
   * @param {number[][]} [inputs] The two merged groups' year sets.
   * @returns {Promise<void>}
   */
  window.saveWatchlistOrdering = async function (tier, years, rows, inputs) {
    let ready = await window.ensureSupabaseClient();
    if (!ready) throw new Error("Supabase not configured.");
    let isCurrent = window.supabaseWorkspaceContext.beginWorkspaceMutation();
    let tierRows = window.supabaseWatchlistTierItemsInOrder(tier);
    let selected = new Set(rows.map((row) => row.film_id));
    let unrelatedPositions = new Set(
      tierRows
        .filter((row) => !selected.has(row.film_id))
        .map((row) => row.position)
        .filter(Boolean),
    );
    let slots = tierRows
      .filter((row) => selected.has(row.film_id))
      .map((row) => row.position);
    if (
      slots.some((position) => !position || unrelatedPositions.has(position)) ||
      new Set(slots).size !== rows.length
    ) {
      // Allocate beyond existing keys; never move or collide with an unrelated film.
      let allExistingPositions = new Set(
        tierRows.map((row) => row.position).filter(Boolean),
      );
      let last =
        tierRows
          .map((row) => row.position)
          .filter(Boolean)
          .sort()
          .at(-1) || null;
      slots = rows.map(() => {
        do {
          last = window.fractionalPositionBetween(last, null);
        } while (allExistingPositions.has(last));
        allExistingPositions.add(last);
        return last;
      });
    }
    let entries = rows.map((row, index) => ({
      film_id: row.film_id,
      updated_at: row.updated_at,
      position: slots[index],
    }));
    let { error } = await ready.client.rpc("save_watchlist_order", {
      p_tier: tier,
      p_years: years,
      p_entries: entries,
      p_inputs: inputs || null,
    });
    if (error) throw error;
    window.supabaseWorkspaceContext.assertCurrentWorkspaceMutation(isCurrent);
    window.invalidateCachedSupabaseHydrationSource?.();
    await window.loadSupabaseWorkspace({ parts: ["watchlist"], force: true });
    window.supabaseWorkspaceContext.assertCurrentWorkspaceMutation(isCurrent);
    await window.loadWatchlistOrdering();
  };
})();
