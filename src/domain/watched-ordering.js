/** @file Owns account-scoped confirmed watched shelves and constructed groups over the exact-rating order. */

(function () {
  let store = window.createShelfOrderingStore({
    label: "watched",
    tierField: "rating_key",
    table: "watched_order_groups",
    loadGroups: () => window.loadSupabaseWatchedOrderGroups(),
    getTierRows: (tier) => window.supabaseWatchedRatingItemsInOrder(tier),
    hasPosition: (row) => Boolean(row.position),
  });

  /**
   * Loads persisted ordering progress for the active account.
   * @returns {Promise<void>}
   */
  window.loadWatchedOrdering = store.load;

  /**
   * Returns the year shelf key, with 0 reserved for unknown release years.
   * @param {Object} row
   * @returns {number}
   */
  window.watchedOrderYear = store.orderYear;

  /**
   * Describes pending and confirmed year shelves for an exact tier.
   * @param {string} tier
   * @returns {Object[]}
   */
  window.watchedOrderingShelves = store.shelves;

  /**
   * Returns disjoint confirmed groups, falling back to confirmed atomic years when a composite changes.
   * @param {string} tier
   * @returns {Object[]}
   */
  window.watchedOrderingBlocks = store.blocks;

  /**
   * Splits constructed groups back to confirmed years without changing global positions.
   * @param {string} tier
   * @param {string} [blockId] One composite's year key, or every composite when omitted.
   * @returns {Promise<void>}
   */
  window.splitWatchedOrderingGroups = store.splitGroups;
})();
