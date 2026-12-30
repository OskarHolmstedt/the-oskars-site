/**
 * @file Canonical shape of the global application state (`window.state`):
 * the empty-state factory, the persisted subset, and the shared typedefs
 * for the record shapes used throughout the app. Every other file refers
 * to these types by name (`FilmRecord`, `WatchlistItem`, ...) instead of
 * re-describing the shapes. APP_OVERVIEW.md ("State And Data Format")
 * holds the prose description; this file is the machine-readable one.
 */

/**
 * Creates a fresh, empty application state.
 * @returns {OskarsState}
 */
window.createEmptyState = function () {
  /** @type {OskarsState} */
  let emptyState = {
    dataVersion: 0,
    creditSchemaVersion: 3,
    centuryRangeVersion: 0,
    adaptationSourceVersion: 0,
    watchlistOrderVersion: 0,
    groupedRankProjectionVersion: 0,
    watchedDateVersion: 0,
    viewingFactsVersion: 0,
    years: {},
    // Real historical results, not personal data - bundled with the app
    // (issue #277) so every fresh state has it, not just the owner's own
    // imported snapshot. Lazily deep-cloned on first read via defineProperty
    // below so pages that overwrite or never read officialResults skip the
    // ~2.16 MB synchronous JSON round-trip during startup.
    officialResults: {},
    collectionAwards: { director: {}, franchise: {} },
    view: "category",
    leaderboardLimit: 25,
    peopleSearch: "",
    peopleSort: "wins",
    peopleProfession: "all",
    peopleAliases: {},
    personPortraits: {},
    franchiseLinks: {},
    directorLinks: {},
    imageImportStats: { posterFailures: 0, portraitFailures: 0 },
    editLog: [],
    projects: [],
    activeProjectId: "",
    publicProfileDisplayName: "",
    entityNotes: {
      people: {},
      periods: {},
      franchises: {},
      tags: {},
      categories: {},
      projects: {},
    },
    localRanks: {
      franchises: {},
      people: {},
      tags: {},
    },
    rejectedPersonAliases: [],
    declinedOfficialWatchlistAdds: [],
    watchlist: [],
    watchedOther: [],
    rankingReviews: { years: {}, decades: {}, centuries: {}, allTime: {} },
    awardReviews: { years: {} },
    draftMetadata: null,
    isPublicProfileView: false,
    publicProfileMeta: null,
    importFoundation: null,
    sourceConflicts: [],
    importConsistency: null,
    lastImportReport: null,
    yearFilmScope: "nominees",
    filmMediumFilter: "all",
    filmScreenplayFilter: "all",
    selectedPeriodType: "year",
    selectedYears: [],
    filmsById: {},
    peopleById: {},
    peopleIndexVersion: -1,
    peopleCreditIssues: [],
    personAliasCandidates: null,
    creditSubjectsById: {},
    creditSubjectsVersion: -1,
    franchisesById: {},
    franchiseIndexVersion: -1,
    franchiseIndexCatalogVersion: -1,
    periods: { years: {}, decades: {}, centuries: {}, allTime: { films: [] } },
  };
  Object.defineProperty(emptyState, "officialResults", {
    enumerable: true,
    configurable: true,
    get() {
      let cloned = JSON.parse(
        JSON.stringify(window.OSKARS_BUNDLED_OFFICIAL_RESULTS || {}),
      );
      Object.defineProperty(this, "officialResults", {
        value: cloned,
        writable: true,
        enumerable: true,
        configurable: true,
      });
      return cloned;
    },
    set(value) {
      Object.defineProperty(this, "officialResults", {
        value,
        writable: true,
        enumerable: true,
        configurable: true,
      });
    },
  });
  return emptyState;
};

/** @type {OskarsState} */
window.state = window.createEmptyState();

/**
 * Mapping from ranking scope type to the corresponding FilmRecord rank property name.
 * Canonical single source of truth for Supabase scope mappings and period projections.
 * @type {Record<string, string>}
 */
/**
 * Canonical current completed migration version flags.
 * @type {Readonly<Record<string, number>>}
 */
window.CURRENT_MIGRATION_FLAGS = Object.freeze({
  centuryRangeVersion: 1,
  adaptationSourceVersion: 1,
  watchlistOrderVersion: 1,
  groupedRankProjectionVersion: 1,
  watchedDateVersion: 1,
  viewingFactsVersion: 1,
});

window.RANK_FIELD_BY_SCOPE_TYPE = {
  years: "yearRank",
  decades: "decadeRank",
  centuries: "centuryRank",
  allTime: "allTimeRank",
};

/**
 * Mapping from period type to the corresponding FilmRecord rank property name.
 * @type {Record<string, string>}
 */
window.RANK_FIELD_BY_PERIOD_TYPE = window.RANK_FIELD_BY_SCOPE_TYPE;

/**
 * Resolves the rank field name on FilmRecord for a given periodType.
 * @param {string} periodType Period type ('years'|'decades'|'centuries'|'allTime').
 * @returns {string} Matching rank field name or 'rank' fallback.
 */
window.getRankFieldForPeriodType = function (periodType) {
  return window.RANK_FIELD_BY_PERIOD_TYPE[periodType] || "rank";
};

/**
 * Tests whether a value represents a placeholder or blank cell (e.g. dash, N/A, none).
 * @param {*} value The value to test.
 * @param {RegExp} [extraPattern] Optional additional pattern to match domain-specific placeholders.
 * @returns {boolean} True if the value is a placeholder or blank.
 */
window.isPlaceholderValue = function (value, extraPattern) {
  let text = String(value || "")
    .normalize("NFKC")
    .replace(/[\u200E\u200F\u202A-\u202E]/g, "")
    .trim();
  if (/^(?:-+|–|—|n\/?a|none|unknown)$/i.test(text)) return true;
  if (extraPattern && extraPattern.test(text)) return true;
  return false;
};

/**
 * Serializes a value to a deterministic JSON string with sorted object keys.
 * @param {*} value Any JSON-serializable value.
 * @returns {string} Stable canonical JSON string.
 */
window.stableJson = function (value) {
  if (value === null || typeof value !== "object") {
    return JSON.stringify(value ?? null);
  }
  if (Array.isArray(value)) {
    return `[${value.map(window.stableJson).join(",")}]`;
  }
  return `{${Object.keys(value)
    .sort()
    .map((key) => `${JSON.stringify(key)}:${window.stableJson(value[key])}`)
    .join(",")}}`;
};

/**
 * Computes a 32-bit FNV-1a hash over a string.
 * @param {string} text Text to hash.
 * @param {number} [offsetBasis=2166136261] Initial offset basis.
 * @param {number} [prime=16777619] FNV prime multiplier.
 * @returns {number} Unsigned 32-bit integer hash.
 */
window.fnv1a32 = function (text, offsetBasis = 2166136261, prime = 16777619) {
  let hash = offsetBasis;
  let s = String(text || "");
  for (let index = 0; index < s.length; index += 1) {
    hash ^= s.charCodeAt(index);
    hash = Math.imul(hash, prime);
  }
  return hash >>> 0;
};

/**
 * Deep-clones a plain-data record via JSON round-trip.
 * @template T
 * @param {T} value JSON-safe value (no functions, Maps, or cycles).
 * @returns {T}
 */
window.cloneRecord = function (value) {
  return JSON.parse(JSON.stringify(value));
};

// The legacy full snapshot remains the backward-compatible backup shape.
/**
 * Snapshots the backward-compatible full browser backup shape.
 * @returns {Object} Plain persistable state (no derived indexes).
 */
window.getSerializableState = function () {
  return {
    dataVersion: window.state.dataVersion || 0,
    creditSchemaVersion: window.state.creditSchemaVersion || 3,
    centuryRangeVersion: window.state.centuryRangeVersion || 0,
    adaptationSourceVersion: window.state.adaptationSourceVersion || 0,
    watchlistOrderVersion: window.state.watchlistOrderVersion || 0,
    groupedRankProjectionVersion:
      window.state.groupedRankProjectionVersion || 0,
    watchedDateVersion: window.state.watchedDateVersion || 0,
    viewingFactsVersion: window.state.viewingFactsVersion || 0,
    years: window.state.years,
    officialResults: window.state.officialResults || {},
    collectionAwards: window.state.collectionAwards || {
      director: {},
      franchise: {},
    },
    view: window.state.view,
    leaderboardLimit: window.state.leaderboardLimit,
    peopleSearch: window.state.peopleSearch,
    peopleSort: window.state.peopleSort,
    peopleProfession: window.state.peopleProfession,
    peopleAliases: window.state.peopleAliases,
    personPortraits: window.state.personPortraits,
    franchiseLinks: window.state.franchiseLinks || {},
    directorLinks: window.state.directorLinks || {},
    imageImportStats: window.state.imageImportStats,
    editLog: window.state.editLog || [],
    projects: window.state.projects || [],
    activeProjectId: window.state.activeProjectId || "",
    entityNotes: window.state.entityNotes,
    localRanks: window.state.localRanks,
    rejectedPersonAliases: window.state.rejectedPersonAliases,
    declinedOfficialWatchlistAdds:
      window.state.declinedOfficialWatchlistAdds || [],
    watchlist: window.state.watchlist,
    watchedOther: window.state.watchedOther || [],
    rankingReviews: window.state.rankingReviews || {
      years: {},
      decades: {},
      centuries: {},
      allTime: {},
    },
    awardReviews: window.state.awardReviews || { years: {} },
    draftMetadata: window.state.draftMetadata || null,
    importFoundation: window.state.importFoundation || null,
    sourceConflicts: window.state.sourceConflicts || [],
    importConsistency: window.state.importConsistency || null,
    lastImportReport: window.state.lastImportReport || null,
    yearFilmScope: window.state.yearFilmScope,
    filmMediumFilter: window.state.filmMediumFilter,
    filmScreenplayFilter: window.state.filmScreenplayFilter,
    selectedPeriodType: window.state.selectedPeriodType,
    selectedYears: window.state.selectedYears,
  };
};

/**
 * Restores global runtime state from a snapshot produced by getSerializableState().
 * @param {Object} backup Serialized state snapshot.
 * @returns {OskarsState|null} Restored state.
 */
window.restoreSerializableState = function (backup) {
  if (!backup || typeof backup !== "object" || !window.state) return null;
  Object.assign(window.state, backup);
  if (window.rebuildAggregates) window.rebuildAggregates();
  else if (window.markAggregatesDirty)
    window.markAggregatesDirty("state backup restored");
  return window.state;
};

/**
 * Produces a stable lightweight revision for canonical comparison.
 * @param {Object} canonical Canonical document.
 * @returns {string} Revision.
 */
window.canonicalDataRevision = function (canonical) {
  let hash = 2166136261;
  let length = 0;
  function append(text) {
    for (let index = 0; index < text.length; index += 1) {
      hash = Math.imul(hash ^ text.charCodeAt(index), 16777619);
      length += 1;
    }
  }
  function visit(value, arrayEntry = false) {
    if (Array.isArray(value)) {
      append("[");
      value.forEach((entry, index) => {
        if (index) append(",");
        visit(entry, true);
      });
      append("]");
      return;
    }
    if (value && typeof value === "object") {
      append("{");
      let first = true;
      Object.keys(value)
        .sort()
        .forEach((key) => {
          if (value[key] === undefined) return;
          if (!first) append(",");
          first = false;
          append(JSON.stringify(key));
          append(":");
          visit(value[key]);
        });
      append("}");
      return;
    }
    if (typeof value === "string") value = value.replace(/\r\n?/g, "\n");
    if (Object.is(value, -0)) value = 0;
    let serialized = JSON.stringify(value);
    append(
      serialized === undefined && arrayEntry ? "null" : serialized || "null",
    );
  }
  visit(canonical);
  return `fnv1a32:${(hash >>> 0).toString(16)}:${length}`;
};

/**
 * A populated collection preview for the Collections hub.
 * @typedef {Object} CollectionsHubItem
 * @property {'directors'|'franchises'|'tags'|'custom'} type
 * @property {string} id
 * @property {string} name
 * @property {string} href
 * @property {number} watched
 * @property {number} remaining
 * @property {number} total
 * @property {(FilmRecord|WatchlistItem|SupabaseFilmRow)[]} posters
 */

/**
 * One fixed work in a curated trophy, matched by canonical catalog UUID.
 * @typedef {Object} TrophyWorkProgress
 * @property {string} id Canonical shared film UUID, including series records.
 * @property {string} title Fixed display title.
 * @property {number} year Release year.
 * @property {string} kind Optional display label, or an empty string for films.
 * @property {boolean} watched Whether the active archive marks this work watched.
 * @property {number} [rank] Published rank, for canonical list trophies.
 * @property {string} [href] Link that replaces the film page URL; empty for no link.
 * @property {GuideSection[]} [sections] Curated guides: the guide sections that list this work, never empty.
 * @property {boolean} [unreleased] Curated guides: undated or from a later year, so no medal requires it yet.
 */

/**
 * One section of a curated guide: the essentials, the feature canon, or the
 * notable works the guide adds beyond those two.
 * @typedef {'essential'|'canon'|'notable'} GuideSection
 */

/**
 * One curated guide that flags a film, shown as editorial context on its film page.
 * @typedef {Object} FilmGuideMembership
 * @property {string} title Filmmaker, franchise or collection name.
 * @property {'person'|'franchise'|'collection'} entityType Kind of guide.
 * @property {string} entityId Curator entity slug or id.
 * @property {GuideSection[]} sections Sections of this guide that list the film, never empty.
 */

/**
 * One trophy medal: Essentialist (Bronze), Completionist (Silver), or Sycophant (Gold).
 * @typedef {'essentialist'|'completionist'|'sycophant'} TrophyTierKey
 */

/**
 * Progression status and requirements for one tier of a collection trophy.
 * @typedef {Object} CollectionTierProgress
 * @property {TrophyTierKey} tier Tier key.
 * @property {string} title Custom display title or default tier name ('Essentialist', 'Completionist', or 'Sycophant').
 * @property {string} personaTitle Custom display title or default persona milestone title (e.g. 'Nolan Essentialist').
 * @property {string} badge Ornamental badge emoji ('🥉', '🥈', or '🥇').
 * @property {number} level Medal rank (1 for Bronze, 2 for Silver, 3 for Gold). In a curated trophy, Silver does not imply Bronze.
 * @property {string} scope Localizable scope description.
 * @property {string} criteria Localizable qualification criteria.
 * @property {string} celebration Localizable earned caption.
 * @property {string} invitation Localizable invitation caption.
 * @property {TrophyWorkProgress[]} films All works required for this tier.
 * @property {TrophyWorkProgress[]} checklist Works listed under this tier on its trophy card. Curated essentials and feature canon are listed whole, so they can share works; other tiers list what they add.
 * @property {string} [checklistLabel] Localized guide section name for a curated checklist.
 * @property {number} watchedCount Number of required works watched.
 * @property {number} total Total required works.
 * @property {boolean} earned Whether this tier is fully qualified.
 */

/**
 * An earned persona title unlocked by achieving a trophy tier milestone.
 * @typedef {Object} EarnedPersonaTitle
 * @property {string} collectionId Unique collection identifier.
 * @property {string} collectionTitle Collection display title.
 * @property {'person'|'franchise'|'collection'|'canonical-list'|'progress'} entityType Type of entity represented.
 * @property {string} entityId Entity identifier (slug or UUID).
 * @property {TrophyTierKey} tier Tier key.
 * @property {string} title Tier title.
 * @property {string} personaTitle Full persona title.
 * @property {string} badge Badge emoji.
 * @property {number} level Progression level.
 * @property {string} emblem Emblem initials.
 */

/**
 * A curated collection trophy row from Supabase (`public.collection_trophies`) with its curator film list.
 * @typedef {Object} CollectionTrophyRow
 * @property {string} id Unique collection trophy identifier (the curator filmography slug).
 * @property {'person'|'franchise'|'collection'} entity_type Entity kind.
 * @property {string} entity_id Entity identifier (slug or UUID).
 * @property {string} title Collection or director display title.
 * @property {string} persona_name Persona base name (e.g. 'Nolan').
 * @property {string|null} [emblem] Typographic emblem.
 * @property {string|null} [edition] Edition numeral or string.
 * @property {string|null} [letterboxd_url] Letterboxd canonical list URL.
 * @property {boolean} [is_active] Whether active in the catalog.
 * @property {CollectionTrophyFilmRow[]} [collection_trophy_films] Every curated film with its guide flags.
 */

/**
 * A curated film in a collection trophy (`public.collection_trophy_films` joined to `public.films`).
 * @typedef {Object} CollectionTrophyFilmRow
 * @property {string} film_id Film UUID.
 * @property {boolean} essential Essential work, whatever its format.
 * @property {boolean} canon Part of the feature canon.
 * @property {boolean} notable Selected work beyond the feature canon.
 * @property {string} title Film title.
 * @property {number|null} year Release year.
 * @property {string|null} type Catalog type (`Film`, `Short`, `TV Movie`, ...).
 */

/**
 * A planned director collection trophy entry.
 * @typedef {Object} PlannedDirectorTrophy
 * @property {string} name Full director name.
 * @property {string} personaName Persona surname or nickname.
 * @property {string|null} letterboxdUrl Curated Letterboxd filmography URL.
 */

/**
 * A curated collection, canonical list or progress trophy with its Essentialist, Completionist and Sycophant medals.
 * @typedef {Object} CollectionTrophyProgress
 * @property {string} id Stable trophy identifier.
 * @property {string} domId Unique prefix for accessible heading and progress ids.
 * @property {string} title Collection or director name.
 * @property {string} personaName Persona base name (e.g. 'Nolan', 'Weir', 'Kon', 'Mission: Impossible').
 * @property {'person'|'franchise'|'collection'|'canonical-list'|'progress'} entityType Type of entity this trophy represents.
 * @property {string} [kind] Trophy category/kind ('filmography'|'franchise'|'other-collection'|'canonical-list'|'progress').
 * @property {string} entityId Entity identifier (slug, id, or normalized name).
 * @property {string} emblem Typographic initials.
 * @property {string} [edition] Optional ornamental edition string.
 * @property {string|null} [letterboxdUrl] Optional Letterboxd URL.
 * @property {string} scope Localizable collection scope.
 * @property {string} celebration Localizable earned caption.
 * @property {string} invitation Localizable in-progress caption.
 * @property {string} criteria Localizable completion rule.
 * @property {Record<TrophyTierKey, CollectionTierProgress>} tiers Map of the three progression tiers.
 * @property {CollectionTierProgress[]} tierList Tiers that can be earned, Bronze to Gold. A curated medal without requirements is left out.
 * @property {CollectionTierProgress|null} activeTier Highest medal earned, shown on the coin, or null. It does not imply the lower ones.
 * @property {string|null} activePersonaTitle Unlocked persona title, or null.
 * @property {string|null} activeBadge Unlocked badge emoji, or null.
 * @property {CollectionTierProgress|null} nextTier Lowest medal not yet earned, or null if all are.
 * @property {number} highestEarnedLevel Highest level achieved (0, 1, 2, or 3).
 * @property {TrophyWorkProgress[]} [guideFilms] Curated trophies: every flagged film with its guide sections, including unreleased ones.
 * @property {TrophyWorkProgress[]} films All works required across all tiers.
 * @property {number} watchedCount Number of unique watched works across all tiers.
 * @property {number} total Total required works across all tiers.
 * @property {boolean} earned Whether all tiers are earned.
 * @property {boolean} isCurated Flag indicating a maintained trophy definition.
 */

/**
 * One scope in a staged insertion journey; scopes need not use dates or include prior scopes.
 * @template T
 * @typedef {Object} StagedPlacementStage
 * @property {string} label Visible stage name.
 * @property {(item: T) => boolean} includes Selects peers for this stage.
 */

/**
 * Bounds restored when returning to a previous placement stage.
 * @typedef {Object} StagedPlacementBounds
 * @property {number} index Global insertion index.
 * @property {number} lower First legal global insertion index.
 * @property {number} upper Last legal global insertion index.
 */

/**
 * Mutable draft over a caller-owned item and an ordered snapshot of ranked peers.
 * @template T
 * @typedef {Object} StagedPlacementPlan
 * @property {T} item Item being placed.
 * @property {T[]} peers Ranked peers, excluding the selected item.
 * @property {StagedPlacementStage<T>[]} stages Ordered scope filters.
 * @property {number} stage Current stage; stages.length means complete.
 * @property {number} index Chosen global insertion index.
 * @property {number} lower Locked roof index plus one, or zero.
 * @property {number} upper Locked floor index, or peers.length.
 * @property {StagedPlacementBounds[]} history Bounds before each completed stage.
 * @property {(index: number) => boolean} [isLegalIndex] Optional collection constraint on insertion gaps, such as keeping tied peers together.
 */

/**
 * A ranked peer's global index and optional rank in the current scope.
 * @template T
 * @typedef {Object} StagedPlacementPeer
 * @property {T} item Original peer record.
 * @property {number} index Index in the complete peer order.
 * @property {number} [rank] One-based rank in the current scope.
 */

/**
 * Current scope and its legal gaps, including previously locked anchors.
 * @template T
 * @typedef {Object} StagedPlacementPool
 * @property {StagedPlacementPeer<T>[]} scoped Complete scoped peers, for rank labels.
 * @property {StagedPlacementPeer<T>|null} roof Locked upper neighbour.
 * @property {StagedPlacementPeer<T>[]} above Peers between locked neighbours.
 * @property {StagedPlacementPeer<T>|null} anchor Locked lower neighbour.
 * @property {number} bottom Final legal gap in this pool.
 * @property {number[]} slots Legal global insertion indexes.
 */

/**
 * Display projection for any rankable record, independent of its storage shape.
 * @typedef {Object} StagedPlacementCandidate
 * @property {string} id Stable candidate identity.
 * @property {string} title Display title.
 * @property {string} [metadata] Searchable secondary display text.
 * @property {string} [searchText] Searchable text; defaults to title and metadata.
 * @property {string} [poolMetadata] Secondary text for peers; defaults to metadata.
 * @property {string} [posterUrl] Optional artwork URL.
 * @property {boolean} [ranked] Whether a persisted position exists; defaults to false.
 * @property {boolean} [eligible] Whether the picker offers this item; defaults to true.
 */

/**
 * Collection-owned projection, plan construction, position resolution, and persistence.
 * @template T, P
 * @typedef {Object} StagedPlacementAdapter
 * @property {(item: T) => StagedPlacementCandidate} readItem Projects a candidate for the dialog.
 * @property {(items: T[], id: string) => StagedPlacementPlan<T>} createPlan Selects and orders peers and supplies stage filters.
 * @property {(plan: StagedPlacementPlan<T>) => string} [groupLabel] Describes the ranking group.
 * @property {(plan: StagedPlacementPlan<T>) => P|Promise<P>} [resolvePosition] Resolves a final storage position; omit when save owns resolution.
 * @property {(plan: StagedPlacementPlan<T>, position?: P) => void|Promise<void>} save Persists the completed plan, retaining the draft on failure.
 */

/**
 * Inputs for the collection-independent staged placement dialog.
 * @template T, P
 * @typedef {Object} StagedPlacementDialogOptions
 * @property {T[]} items Initial picker candidates in caller-defined order.
 * @property {StagedPlacementAdapter<T, P>} adapter Collection-specific operations.
 * @property {() => T[]} [getItems] Reads fresh candidates before selection and after saving.
 * @property {() => void} [onSaved] Refreshes the caller's view after persistence succeeds.
 * @property {{dialog?: string, category?: string, noun?: string, plural?: string, picker?: string, firstPool?: string, search?: string, placeholder?: string}} [labels] Collection-specific copy.
 * @property {string} [focusFallback] Focus target if the original opener has been removed.
 * @property {string} [initialId] Immediately selects this candidate, reporting unavailable or invalid candidates in the picker.
 */

/**
 * Watchlist compatibility fields layered over the shared insertion draft.
 * @typedef {StagedPlacementPlan<WatchlistItem> & {film: WatchlistItem, tier: string, year: number}} WatchlistPlacementPlan
 */

/**
 * Watched/Rewatchlist workspace draft and concurrency snapshot.
 * @typedef {StagedPlacementPlan<Object> & {category: string, scopes: Object[], snapshots: Object[], group: string}} RankingPlacementPlan
 */
