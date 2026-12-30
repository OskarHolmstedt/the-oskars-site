/** @file Owns account-scoped confirmed rewatchlist shelves and constructed groups over private rewatch positions. */

(function () {
  let store = window.createShelfOrderingStore({
    label: "rewatch",
    tierField: "tier",
    table: "rewatch_order_groups",
    loadGroups: () => window.loadSupabaseRewatchOrderGroups(),
    getTierRows: (tier) => window.supabaseRewatchTierItemsInOrder(tier),
    hasPosition: (row) =>
      row.rewatch_position != null && row.rewatch_position !== "",
  });

  /**
   * Loads persisted rewatch ordering progress for the active account.
   * @returns {Promise<void>}
   */
  window.loadRewatchOrdering = store.load;

  /**
   * Returns the year shelf key, with 0 reserved for unknown release years.
   * @param {Object} row
   * @returns {number}
   */
  window.rewatchOrderYear = store.orderYear;

  /**
   * Describes pending and confirmed year shelves for an exact rewatch tier.
   * @param {string} tier
   * @returns {Object[]}
   */
  window.rewatchOrderingShelves = store.shelves;

  /**
   * Returns disjoint confirmed groups, falling back to confirmed atomic years when a composite changes.
   * @param {string} tier
   * @returns {Object[]}
   */
  window.rewatchOrderingBlocks = store.blocks;

  /**
   * Splits constructed groups back to confirmed years without changing global positions.
   * @param {string} tier
   * @param {string} [blockId] One composite's year key, or every composite when omitted.
   * @returns {Promise<void>}
   */
  window.splitRewatchOrderingGroups = store.splitGroups;

  /**
   * Atomically saves a confirmed year shelf or a merge of two reviewed groups for rewatchlist.
   * @param {string} tier
   * @param {number[]} years
   * @param {Object[]} rows Rows in the reviewed order, including their original versions.
   * @param {number[][]} [inputs] The two merged groups' year sets.
   * @returns {Promise<void>}
   */
  window.saveRewatchOrdering = async function (tier, years, rows, inputs) {
    let ready = await window.ensureSupabaseClient();
    if (!ready) throw new Error("Supabase not configured.");
    let isCurrent = window.supabaseWorkspaceContext.beginWorkspaceMutation();
    let tierRows = window.supabaseRewatchTierItemsInOrder(tier);
    let selected = new Set(rows.map((row) => row.film_id));
    let unrelatedPositions = new Set(
      tierRows
        .filter((row) => !selected.has(row.film_id))
        .map((row) => row.rewatch_position)
        .filter((pos) => pos != null && pos > 0),
    );
    let selectedTierRows = tierRows.filter((row) => selected.has(row.film_id));
    let slots = selectedTierRows
      .map((row) => row.rewatch_position)
      .filter((pos) => pos != null && pos > 0);
    let allDistinct = new Set(slots).size === rows.length;
    if (
      !allDistinct ||
      slots.length !== rows.length ||
      slots.some((pos) => unrelatedPositions.has(pos))
    ) {
      let existingPositions = new Set(
        tierRows.map((r) => r.rewatch_position).filter(Boolean),
      );
      let maxPos = Math.max(0, ...existingPositions);
      slots = rows.map((_, i) => maxPos + i + 1);
    } else {
      slots.sort((a, b) => a - b);
    }
    let entries = rows.map((row, index) => ({
      film_id: row.film_id,
      updated_at: row.updated_at,
      position: slots[index],
    }));
    let { error } = await ready.client.rpc("save_rewatch_order", {
      p_tier: tier,
      p_years: years,
      p_entries: entries,
      p_inputs: inputs || null,
    });
    if (error) throw error;
    window.supabaseWorkspaceContext.assertCurrentWorkspaceMutation(isCurrent);
    window.invalidateCachedSupabaseHydrationSource?.();
    await window.loadSupabaseWorkspace({ parts: ["watched"], force: true });
    window.supabaseWorkspaceContext.assertCurrentWorkspaceMutation(isCurrent);
    await window.loadRewatchOrdering();
  };
})();
