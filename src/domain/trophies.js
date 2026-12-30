/**
 * @file Defines curated collection and canonical list trophies and their
 * dynamic qualification. A curated trophy is a guide of films flagged
 * essential, canon and/or notable; each medal is earned from its own set:
 * Bronze (Essentialist) from the essentials, Silver (Completionist) from the
 * feature canon, Gold (Sycophant) from the whole guide. Bronze and Silver are
 * independent. Canonical list films carry the same flags from the curator, so
 * list medals follow the same rule.
 */
(function () {
  /** @type {Record<string, string[]>} Joint trophy ids, which must match the curator's filmography file names, and real catalog member names. */
  window.collectionTrophyTeamMembers = {
    "the-coen-brothers": ["Joel Coen", "Ethan Coen"],
    wachowskis: ["Lana Wachowski", "Lilly Wachowski"],
    "the-daniels": ["Daniel Kwan", "Daniel Scheinert"],
    "the-hughes-brothers": ["Albert Hughes", "Allen Hughes"],
    "lord-miller": ["Phil Lord", "Christopher Miller"],
    "the-philippou-brothers": ["Danny Philippou", "Michael Philippou"],
    "the-welchmans": ["Hugh Welchman"],
  };

  /**
   * Returns the registered joint trophy key for a real member name or legacy slug.
   * @param {string} memberName Catalog member name or legacy name slug.
   * @returns {string|null} Registered team key, or null for an individual.
   */
  window.collectionTrophyTeamId = function (memberName) {
    const memberKey = (value) =>
      String(value || "")
        .normalize("NFKC")
        .toLowerCase()
        .replace(/-/g, " ")
        .replace(/\s+/g, " ")
        .trim();
    return (
      Object.entries(window.collectionTrophyTeamMembers).find(([, members]) =>
        members.some((name) => memberKey(name) === memberKey(memberName)),
      )?.[0] || null
    );
  };

  // Display titles only: tier keys and curator qualification stay stable.
  /** @type {Record<string, Partial<Record<TrophyTierKey, string>>>} */
  const tierTitleOverrides = {
    "sergio-leone": {
      essentialist: "The Good",
      completionist: "The Bad",
      sycophant: "The Ugly",
    },
    "christopher-nolan": {
      essentialist: "The Pledge",
      completionist: "The Turn",
      sycophant: "The Prestige",
    },
    "charlie-kaufman": {
      essentialist: "I'm Thinking of Watching Films",
      completionist: "Completionisa",
      sycophant: "Sycophancy, New York",
    },
    "alejandro-g-inarritu": {
      essentialist: "False Chronicles of a Handful of Films",
      completionist: "The Unexpected Virtue of Completion",
      sycophant: "Amores Pelis",
    },
    "florian-zeller": {
      essentialist: "The Father",
      completionist: "The Son",
      sycophant: "The Holy Ghost",
    },
    "william-peter-blatty": {
      essentialist: "Blatty Hell",
      completionist: "The Ninth Completion",
      sycophant: "Legion",
    },
    "adam-elliot": {
      essentialist: "Uncle",
      completionist: "Cousin",
      sycophant: "Brother",
    },
    "andrew-stanton": {
      essentialist: "John Starter",
      completionist: "Finding Andrew",
      sycophant: "WATCH·E",
    },
    "george-a-romero": {
      essentialist: "Essentialist of the Dead",
      completionist: "Completionist of the Dead",
      sycophant: "Sycophant of the Dead",
    },
    "satoshi-kon": {
      essentialist: "Satoshi ON",
      completionist: "Konpletionst",
      sycophant: "Perfect View",
    },
  };

  /** @type {Object[]} Curated collection trophy definitions, built from curator rows by applyCollectionTrophies(). */
  window.collectionTrophiesRegistry = [];

  /**
   * Applies curated collection trophy rows, each with its complete curator film list and guide flags, to the local registry.
   * @param {CollectionTrophyRow[]} rows Trophy rows from Supabase, this browser's cached copy of them, or the generated bundle.
   * @returns {void}
   */
  window.applyCollectionTrophies = function (rows) {
    if (!Array.isArray(rows)) return;
    const registry = (window.collectionTrophiesRegistry ||= []);
    rows.forEach((row) => {
      if (!row || !row.id) return;
      const id = String(row.id).trim();
      const def = {
        id,
        domId: `${id.replace(/-([a-z0-9])/g, (_, c) => c.toUpperCase())}Trophy`,
        title: row.title,
        personaName: row.persona_name,
        entityType: row.entity_type,
        entityId: row.entity_id,
        emblem: row.emblem || "",
        edition: row.edition || "",
        letterboxdUrl: row.letterboxd_url || null,
        films: (row.collection_trophy_films || []).map((film) => ({
          id: film.film_id,
          essential: film.essential === true,
          canon: film.canon === true,
          notable: film.notable === true,
          title: film.title || "",
          year: Number(film.year) || 0,
          type: film.type || "",
        })),
      };
      const index = registry.findIndex((existing) => existing.id === id);
      if (index >= 0) registry[index] = def;
      else registry.push(def);
    });
  };

  // src/core/collection-trophies-source.js settles live or cached rows first;
  // the generated bundle is the fallback when neither is available.
  const curatedTrophyRows =
    window.LIVE_COLLECTION_TROPHIES || window.BUNDLED_COLLECTION_TROPHIES;
  if (Array.isArray(curatedTrophyRows)) {
    window.applyCollectionTrophies(curatedTrophyRows);
  }

  /**
   * Resolves a film record from an archive or shared catalog by ID.
   * @param {string} id Film UUID.
   * @param {Object} [archive] Hydrated archive.
   * @returns {Object|null} Film record or null.
   */
  // Secondary film index per source collection, cached by object identity and
  // validated by entry count. Trophy resolution looks up thousands of ids and
  // most are misses, so the linear scans this replaces made a single
  // collectionTrophiesData() call take seconds on a hydrated archive.
  const filmSourceIndexCache = new WeakMap();

  function filmSourceLookup(source, id, includeTmdb) {
    if (!source || typeof source !== "object") return null;
    const isArray = Array.isArray(source);
    let cached = filmSourceIndexCache.get(source);
    // Arrays revalidate by length on every call (O(1)); keyed pools only
    // recount their entries at most twice a second, since counting keys of a
    // multi-thousand-entry object per lookup is itself the quadratic cost
    // this cache exists to remove.
    let stale = !cached;
    if (cached) {
      if (isArray) {
        stale = cached.size !== source.length;
      } else if (Date.now() - cached.checkedAt > 500) {
        stale = cached.size !== Object.keys(source).length;
        cached.checkedAt = Date.now();
      }
    }
    if (stale) {
      const films = isArray ? source : Object.values(source);
      const map = new Map();
      films.forEach((f) => {
        if (!f) return;
        // First match wins, like the linear scans this replaces.
        if (f.id != null && !map.has(f.id)) map.set(f.id, f);
        if (f.supabaseFilmId != null && !map.has(f.supabaseFilmId))
          map.set(f.supabaseFilmId, f);
        if (f.tmdb_id != null && !map.has(`tmdb:${f.tmdb_id}`))
          map.set(`tmdb:${f.tmdb_id}`, f);
      });
      cached = { size: films.length, map, checkedAt: Date.now() };
      filmSourceIndexCache.set(source, cached);
    }
    return (
      cached.map.get(id) ||
      (includeTmdb ? cached.map.get(`tmdb:${String(id)}`) : null) ||
      null
    );
  }

  function findFilmInArchive(id, archive = window.state || {}) {
    if (!id) return null;
    const direct = archive.filmsById?.[id] || window.state?.filmsById?.[id];
    if (direct) return direct;

    const filmsByIdPool = archive.filmsById || window.state?.filmsById;
    const match =
      filmSourceLookup(filmsByIdPool, id, true) ||
      filmSourceLookup(archive.watchedOther, id, false) ||
      filmSourceLookup(window.state?.watchedOther, id, false) ||
      filmSourceLookup(archive.watchlist, id, false) ||
      filmSourceLookup(window.state?.watchlist, id, false) ||
      filmSourceLookup(archive.watched, id, false) ||
      filmSourceLookup(window.state?.watched, id, false) ||
      window.OSKARS_SHARED_FILM_ARCHIVE_BY_ID?.[id] ||
      filmSourceLookup(window.OSKARS_SHARED_FILM_ARCHIVE_BY_ID, id, true) ||
      (Array.isArray(archive.films)
        ? filmSourceLookup(archive.films, id, true)
        : null) ||
      (Array.isArray(window.state?.films)
        ? filmSourceLookup(window.state.films, id, true)
        : null);
    return match || null;
  }

  /**
   * Collects all watched IDs from an archive record.
   * @param {Object} [archive] Hydrated archive.
   * @returns {Set<string>} Watched canonical UUIDs.
   */
  function extractWatchedIds(archive = window.state || {}) {
    const watchedIds = new Set();
    [
      ...(Array.isArray(archive.watched) ? archive.watched : []),
      ...Object.values(archive.filmsById || {}),
      ...(archive.watchedOther || []),
    ].forEach((film) => {
      if (film?.supabaseFilmId) watchedIds.add(film.supabaseFilmId);
      if (film?.id) watchedIds.add(film.id);
    });
    return watchedIds;
  }

  /**
   * Reports whether a guide film can be out. The catalog has only release
   * years, so a film counts from the start of its release year; undated films
   * are announced projects.
   * @param {number} year Release year, or 0 when undated.
   * @returns {boolean} True once the film's release year has begun.
   */
  function isReleasedYear(year) {
    return year > 0 && year <= new Date().getFullYear();
  }

  /**
   * Names the guide sections that list a film. The curator's flags are
   * independent, so a film can be essential and in the feature canon. Notable
   * works are what the guide adds beyond those two, so a film that is also
   * flagged notable is not listed there again.
   * @param {CollectionTrophyFilmRow} film Curated film with its guide flags.
   * @returns {GuideSection[]} Sections in guide order; empty for an unflagged film.
   */
  function filmGuideSections({ essential, canon, notable }) {
    /** @type {GuideSection[]} */
    const sections = [];
    if (essential) sections.push("essential");
    if (canon) sections.push("canon");
    if (notable && !sections.length) sections.push("notable");
    return sections;
  }

  /**
   * Evaluates one curated collection trophy: its guide of flagged films, and the medals earned from the released ones.
   * @param {Object} def Curated collection definition from applyCollectionTrophies().
   * @param {Object} [archive] Hydrated archive.
   * @param {Set<string>} [watchedIds] Optional pre-extracted watched IDs set.
   * @returns {CollectionTrophyProgress} Curated collection trophy with active qualification.
   */
  window.resolveCollectionTrophyTiers = function (
    def,
    archive = window.state || {},
    watchedIds = null,
  ) {
    const watched = watchedIds || extractWatchedIds(archive);
    const isWatchedFilm = (id) => {
      if (watched.has(id)) return true;
      const record = findFilmInArchive(id, archive);
      return Boolean(
        record &&
        ((record.id && watched.has(record.id)) ||
          (record.supabaseFilmId && watched.has(record.supabaseFilmId))),
      );
    };

    /** @type {TrophyWorkProgress[]} */
    const guideFilms = (def.films || [])
      .filter((film) => film.id && filmGuideSections(film).length)
      .map((film) => {
        const type = String(film.type || "").trim();
        return {
          id: film.id,
          title: film.title,
          year: film.year,
          kind: type.toLowerCase() === "film" ? "" : type,
          watched: isWatchedFilm(film.id),
          sections: filmGuideSections(film),
          unreleased: !isReleasedYear(film.year),
        };
      })
      .sort(
        (a, b) =>
          (a.year || Infinity) - (b.year || Infinity) ||
          String(a.title).localeCompare(String(b.title)),
      );

    const ui =
      window.uiText ||
      ((text, params = {}) => text.replace(/\{(\w+)\}/g, (_, k) => params[k]));
    const { personaName } = def;
    const tierTitles = tierTitleOverrides[def.id] || {};

    /**
     * Builds one medal from the guide films it requires, which a film must
     * have been released to join, and the films its checklist lists.
     * @param {Object} spec Medal copy plus its `requires` and `lists` predicates.
     * @returns {CollectionTierProgress}
     */
    const buildTier = ({ requires, lists = requires, title, ...copy }) => {
      const films = guideFilms.filter(
        (film) => !film.unreleased && requires(film),
      );
      const watchedCount = films.filter((film) => film.watched).length;
      const customTitle = tierTitles[copy.tier];
      return {
        ...copy,
        title: customTitle || title,
        personaTitle:
          customTitle || ui(`{personaName} ${title}`, { personaName }),
        invitation: copy.criteria,
        films,
        checklist: guideFilms.filter(lists),
        watchedCount,
        total: films.length,
        // A medal without requirements is never earned by default.
        earned: films.length > 0 && watchedCount === films.length,
      };
    };

    const essentialistTier = buildTier({
      tier: "essentialist",
      title: "Essentialist",
      badge: "🥉",
      level: 1,
      scope: ui("Essentials"),
      checklistLabel: ui("Essentials"),
      criteria: ui("Watch every essential work."),
      celebration: ui("You mastered {personaName}'s defining masterpieces.", {
        personaName,
      }),
      requires: (film) => film.sections.includes("essential"),
    });
    const completionistTier = buildTier({
      tier: "completionist",
      title: "Completionist",
      badge: "🥈",
      level: 2,
      scope: ui("Feature canon"),
      checklistLabel: ui("Feature canon"),
      criteria: ui("Watch the whole feature canon."),
      celebration: ui("You completed the feature canon."),
      requires: (film) => film.sections.includes("canon"),
    });
    const sycophantTier = buildTier({
      tier: "sycophant",
      title: "Sycophant",
      badge: "🥇",
      level: 3,
      scope: ui("Complete guide"),
      checklistLabel: ui("Notable works"),
      criteria: ui(
        "Watch the complete guide: essentials, feature canon and notable works.",
      ),
      celebration: ui("Unhinged completist devotion to {personaName}.", {
        personaName,
      }),
      requires: () => true,
      lists: (film) => film.sections.includes("notable"),
    });

    // A medal nothing is required for does not exist for this trophy.
    const tierList = [
      essentialistTier,
      completionistTier,
      sycophantTier,
    ].filter((tier) => tier.total > 0);
    // Silver can be earned without Bronze: the coin shows the highest medal
    // earned, and the next target is the lowest one still missing.
    const activeTier =
      [...tierList].reverse().find((tier) => tier.earned) || null;
    const nextTier = tierList.find((tier) => !tier.earned) || null;
    const criteria = tierList
      .map((tier) => `${tier.badge} ${tier.criteria}`)
      .join(" ");

    const kind =
      def.kind ||
      (def.entityType === "person"
        ? "filmography"
        : def.entityType === "franchise"
          ? "franchise"
          : "other-collection");

    return {
      id: def.id,
      domId: def.domId,
      title: def.title,
      personaName,
      kind,
      entityType: /** @type {'person'|'franchise'|'collection'} */ (
        def.entityType ||
          (kind === "filmography"
            ? "person"
            : kind === "franchise"
              ? "franchise"
              : "collection")
      ),
      entityId: def.entityId,
      emblem: def.emblem,
      edition: def.edition,
      letterboxdUrl: def.letterboxdUrl || null,
      scope: sycophantTier.scope,
      celebration: "",
      invitation: criteria,
      criteria,
      tiers: {
        essentialist: essentialistTier,
        completionist: completionistTier,
        sycophant: sycophantTier,
      },
      tierList,
      activeTier,
      activePersonaTitle: activeTier ? activeTier.personaTitle : null,
      activeBadge: activeTier ? activeTier.badge : null,
      nextTier,
      highestEarnedLevel: activeTier ? activeTier.level : 0,
      guideFilms,
      films: sycophantTier.films,
      watchedCount: sycophantTier.watchedCount,
      total: sycophantTier.total,
      earned: sycophantTier.earned,
      isCurated: true,
    };
  };

  function canonicalListCompletions(archive) {
    return window.allCanonicalListsCompletion
      ? [...window.allCanonicalListsCompletion({ state: archive }).values()]
      : [];
  }

  /**
   * Derives one trophy per bundled canonical list from its films' curator flags.
   * @param {Object} [archive] Hydrated archive.
   * @param {CanonicalListCompletion[]} [completions] List completions already computed for this archive.
   * @returns {CollectionTrophyProgress[]} Canonical list trophies with active qualification.
   */
  window.canonicalListTrophiesData = function (
    archive = window.state || {},
    completions = canonicalListCompletions(archive),
  ) {
    const ui =
      window.uiText ||
      ((text, params = {}) => text.replace(/\{(\w+)\}/g, (_, k) => params[k]));

    // As in any curated trophy, Bronze needs every Essential film, Silver every
    // Canon film and Gold every flagged film. Each film is listed once, under
    // the first medal that requires it. While a medal's films are exactly a
    // top slice of the list, its copy names the slice. A list without flagged
    // films, or without trophy metadata, has no trophy.
    return completions.flatMap((list) => {
      const trophy = window.canonicalListById(list.id)?.trophy;
      const ranked = [...list.items].sort((a, b) => a.rank - b.rank);
      const guide = ranked.filter(
        (item) => item.essential || item.canon || item.notable,
      );
      if (!trophy || !guide.length) return [];
      const listName = trophy.personaName;
      // Watched means what the Completion page's list progress means.
      /** @type {Map<CanonicalListResolvedItem, TrophyWorkProgress>} */
      const filmOf = new Map(
        guide.map((item) => [
          item,
          {
            id:
              item.watchedFilm?.supabaseFilmId ||
              item.watchedFilm?.id ||
              `tmdb:${item.tmdbId}`,
            title: item.title,
            year: Number(item.year) || 0,
            kind: "",
            watched: item.watched,
            rank: item.rank,
            href: item.href || "",
          },
        ]),
      );
      const firstMedal = (item) =>
        item.essential
          ? "essentialist"
          : item.canon
            ? "completionist"
            : "sycophant";

      /**
       * Describes a medal's films: the whole list, a top slice, or a selection.
       * @param {CanonicalListResolvedItem[]} items The medal's films in rank order.
       * @param {string} summit Celebration for a top slice that is the first medal's.
       * @returns {{scope: string, criteria: string, celebration: string, slice: number}}
       */
      const describe = (items, summit) => {
        const count = items.length;
        const rank = items.at(-1)?.rank || 0;
        if (count === ranked.length)
          return {
            scope: ui("All {count} films", { count }),
            criteria: ui("Watch every film on {listName}.", { listName }),
            celebration: ui("You have watched every film on {listName}.", {
              listName,
            }),
            slice: 0,
          };
        if (count === ranked.filter((item) => item.rank <= rank).length)
          return {
            scope: ui("Top {rank}", { rank }),
            criteria: ui("Watch every film in the top {rank} of {listName}.", {
              rank,
              listName,
            }),
            celebration: summit
              ? ui(summit, { listName })
              : ui("You have seen the top {rank} of {listName}.", {
                  rank,
                  listName,
                }),
            slice: rank,
          };
        return {
          scope: ui("{count} selected films", { count }),
          criteria: ui("Watch the {count} selected films of {listName}.", {
            count,
            listName,
          }),
          celebration: ui(
            "You have seen the {count} selected films of {listName}.",
            { count, listName },
          ),
          slice: 0,
        };
      };

      const medals = [
        {
          tier: "essentialist",
          title: "Essentialist",
          persona: "{personaName} Essentialist",
          badge: "🥉",
          items: guide.filter((item) => item.essential),
          summit: "You have seen the summit of {listName}.",
        },
        {
          tier: "completionist",
          title: "Completionist",
          persona: "{personaName} Completionist",
          badge: "🥈",
          items: guide.filter((item) => item.canon),
        },
        {
          tier: "sycophant",
          title: "Sycophant",
          persona: "{personaName} Sycophant",
          badge: "🥇",
          items: guide,
        },
      ];
      /** @type {Record<string, CollectionTierProgress>} */
      const tiers = {};
      /** @type {Record<string, number>} Each medal's top-slice rank, or 0. */
      const slices = {};
      medals.forEach(
        ({ tier, title, persona, badge, items, summit }, index) => {
          const films = items.map((item) => filmOf.get(item));
          const watchedCount = films.filter((film) => film.watched).length;
          const { slice, ...copy } = describe(items, summit);
          slices[tier] = slice;
          tiers[tier] = {
            tier: /** @type {TrophyTierKey} */ (tier),
            title,
            badge,
            level: index + 1,
            ...copy,
            invitation: copy.criteria,
            personaTitle: ui(persona, { personaName: listName }),
            films,
            checklist: guide
              .filter((item) => firstMedal(item) === tier)
              .map((item) => filmOf.get(item)),
            watchedCount,
            total: films.length,
            earned: films.length > 0 && watchedCount === films.length,
          };
        },
      );
      // A medal nothing is required for does not exist for this trophy.
      const tierList = Object.values(tiers).filter((tier) => tier.total > 0);
      const activeTier =
        [...tierList].reverse().find((tier) => tier.earned) || null;
      const nextTier = tierList.find((tier) => !tier.earned) || null;
      const { sycophant } = tiers;
      const workDown =
        slices.essentialist &&
        slices.completionist > slices.essentialist &&
        sycophant.total === ranked.length;
      const criteria = workDown
        ? ui(
            "Work down {listName} from the top: the top {essentialist}, the top {completionist}, then all {count} films.",
            {
              listName,
              essentialist: slices.essentialist,
              completionist: slices.completionist,
              count: ranked.length,
            },
          )
        : tierList.map((tier) => `${tier.badge} ${tier.criteria}`).join(" ");
      const id = `canonical-list-${list.id}`;

      return [
        {
          id,
          domId: `${id.replace(/-([a-z0-9])/g, (_, c) => c.toUpperCase())}Trophy`,
          title: list.name,
          personaName: listName,
          kind: "canonical-list",
          entityType: /** @type {'canonical-list'} */ ("canonical-list"),
          entityId: list.id,
          emblem: trophy.emblem,
          edition: trophy.edition,
          letterboxdUrl: null,
          scope: sycophant.scope,
          celebration: "",
          invitation: criteria,
          criteria,
          tiers,
          tierList,
          activeTier,
          activePersonaTitle: activeTier ? activeTier.personaTitle : null,
          activeBadge: activeTier ? activeTier.badge : null,
          nextTier,
          highestEarnedLevel: activeTier ? activeTier.level : 0,
          films: sycophant.films,
          watchedCount: sycophant.watchedCount,
          total: sycophant.total,
          earned: sycophant.earned,
          isCurated: true,
        },
      ];
    });
  };

  /**
   * Derives viewing journey progress trophies (Volume, Decathlon, Critic, Canon).
   * @param {Object} [archive] Hydrated archive.
   * @param {CanonicalListCompletion[]} [canonicalLists] List completions already computed for this archive.
   * @returns {CollectionTrophyProgress[]} Progress milestones with active qualification.
   */
  window.progressTrophiesData = function (
    archive = window.state || {},
    canonicalLists = canonicalListCompletions(archive),
  ) {
    const ui = window.uiText || ((text) => text);
    const watchedMap = archive.filmsById || {};
    const watchedList = Object.values(watchedMap).filter(
      (f) => f && (f.id || f.title),
    );
    const watchedOther = archive.watchedOther || [];
    const watchedCount = watchedList.length + watchedOther.length;
    const ratedCount = watchedList.filter((f) => f.rating).length;

    // 1. Decade Decathlon
    const decadeGoals = window.watchGoalProgress
      ? window.watchGoalProgress("decade", { state: archive })
      : [];
    const decadeTarget = window.WATCH_GOAL_TARGETS?.decade || 50;
    const metDecades = (decadeGoals || []).filter((d) => {
      const totalMetric = (d.metrics || []).find((m) => m.key === "total");
      return totalMetric
        ? totalMetric.met
        : (d.watchedCount || 0) >= decadeTarget;
    }).length;

    // 2. Canonical Lists
    const canonicalWatched = canonicalLists.reduce(
      (sum, list) => sum + (list.watchedCount || 0),
      0,
    );

    function createProgressTrophy(config) {
      const tierList = config.tiers.map((t, index) => {
        const earned = t.current >= t.target;
        return {
          tier: t.key,
          title: t.title,
          personaTitle: t.personaTitle,
          badge: t.badge,
          level: index + 1,
          scope: t.scope,
          criteria: t.criteria,
          celebration: t.celebration,
          invitation: t.invitation,
          films: [],
          checklist: [],
          watchedCount: Math.min(t.current, t.target),
          total: t.target,
          earned,
        };
      });

      const activeTier = tierList[2].earned
        ? tierList[2]
        : tierList[1].earned
          ? tierList[1]
          : tierList[0].earned
            ? tierList[0]
            : null;

      const nextTier = !tierList[0].earned
        ? tierList[0]
        : !tierList[1].earned
          ? tierList[1]
          : !tierList[2].earned
            ? tierList[2]
            : null;

      return {
        id: config.id,
        domId: config.domId,
        title: config.title,
        personaName: config.personaName,
        kind: "progress",
        entityType: /** @type {'progress'} */ ("progress"),
        entityId: config.id,
        emblem: config.emblem,
        edition: config.edition || null,
        letterboxdUrl: null,
        scope: config.scope,
        celebration: config.celebration,
        invitation: config.invitation,
        criteria: config.criteria,
        tiers: {
          essentialist: tierList[0],
          completionist: tierList[1],
          sycophant: tierList[2],
        },
        tierList,
        activeTier,
        activePersonaTitle: activeTier ? activeTier.personaTitle : null,
        activeBadge: activeTier ? activeTier.badge : null,
        nextTier,
        highestEarnedLevel: activeTier ? activeTier.level : 0,
        films: [],
        watchedCount: tierList[2].watchedCount,
        total: tierList[2].total,
        earned: tierList[2].earned,
        isCurated: true,
      };
    }

    return [
      createProgressTrophy({
        id: "progress-volume",
        domId: "progressVolumeTrophy",
        title: ui("Archive Volume"),
        personaName: ui("Archivist"),
        emblem: "AV",
        scope: ui("Watched films logged across your archive"),
        celebration: ui("You have built an extraordinary cinematic archive."),
        invitation: ui(
          "Grow your total watch count across all cinematic eras.",
        ),
        criteria: ui("Log watched films in your personal archive."),
        tiers: [
          {
            key: "essentialist",
            badge: "🥉",
            title: "Century",
            personaTitle: ui("Century Archivist"),
            scope: ui("100 films watched"),
            criteria: ui("Log 100 watched films in your archive."),
            celebration: ui("You have logged your first hundred films."),
            invitation: ui("Reach 100 films logged in your archive."),
            current: watchedCount,
            target: 100,
          },
          {
            key: "completionist",
            badge: "🥈",
            title: "Cinéaste",
            personaTitle: ui("Cinéaste Archivist"),
            scope: ui("500 films watched"),
            criteria: ui("Log 500 watched films in your archive."),
            celebration: ui("Half a thousand films cataloged and watched."),
            invitation: ui("Reach 500 films logged in your archive."),
            current: watchedCount,
            target: 500,
          },
          {
            key: "sycophant",
            badge: "🥇",
            title: "Grand Archivist",
            personaTitle: ui("Grand Archivist"),
            scope: ui("1,000 films watched"),
            criteria: ui("Log 1,000 watched films in your archive."),
            celebration: ui("A monumental cinephile milestone: 1,000 films."),
            invitation: ui("Reach 1,000 films logged in your archive."),
            current: watchedCount,
            target: 1000,
          },
        ],
      }),
      createProgressTrophy({
        id: "progress-decathlon",
        domId: "progressDecathlonTrophy",
        title: ui("Decade Decathlon"),
        personaName: ui("Decathlete"),
        emblem: "DD",
        scope: ui("Coverage goals across film history decades"),
        celebration: ui(
          "Complete temporal mastery: 10 decades of cinema conquered.",
        ),
        invitation: ui(
          "Reach watch targets across distinct decades of film history.",
        ),
        criteria: ui("Reach the 50-film watch goal in historical decades."),
        tiers: [
          {
            key: "essentialist",
            badge: "🥉",
            title: "Decade Explorer",
            personaTitle: ui("Decade Explorer"),
            scope: ui("3 decades reached"),
            criteria: ui("Reach the watch goal in 3 distinct decades."),
            celebration: ui(
              "You have broad taste spanning multiple cinematic eras.",
            ),
            invitation: ui("Reach watch goals in 3 decades."),
            current: metDecades,
            target: 3,
          },
          {
            key: "completionist",
            badge: "🥈",
            title: "Decade Pioneer",
            personaTitle: ui("Decade Pioneer"),
            scope: ui("6 decades reached"),
            criteria: ui("Reach the watch goal in 6 distinct decades."),
            celebration: ui(
              "Over half a century of film history thoroughly explored.",
            ),
            invitation: ui("Reach watch goals in 6 decades."),
            current: metDecades,
            target: 6,
          },
          {
            key: "sycophant",
            badge: "🥇",
            title: "Decathlon Master",
            personaTitle: ui("Decathlon Master"),
            scope: ui("10 decades reached"),
            criteria: ui("Reach the watch goal across 10 distinct decades."),
            celebration: ui("Mastery across ten distinct decades of cinema."),
            invitation: ui("Reach watch goals across 10 decades."),
            current: metDecades,
            target: 10,
          },
        ],
      }),
      createProgressTrophy({
        id: "progress-critic",
        domId: "progressCriticTrophy",
        title: ui("Critic's Notebook"),
        personaName: ui("Critic"),
        emblem: "CN",
        scope: ui("Calibrated star ratings across your archive"),
        celebration: ui(
          "A discerning critical voice with deep ratings coverage.",
        ),
        invitation: ui(
          "Rate watched films to calibrate your personal critical archive.",
        ),
        criteria: ui("Give star ratings to films you have watched."),
        tiers: [
          {
            key: "essentialist",
            badge: "🥉",
            title: "Initiate Reviewer",
            personaTitle: ui("Initiate Reviewer"),
            scope: ui("100 films rated"),
            criteria: ui("Rate at least 100 films in your archive."),
            celebration: ui("Your critical standard has begun to take shape."),
            invitation: ui("Rate 100 films in your archive."),
            current: ratedCount,
            target: 100,
          },
          {
            key: "completionist",
            badge: "🥈",
            title: "Archive Critic",
            personaTitle: ui("Archive Critic"),
            scope: ui("500 films rated"),
            criteria: ui("Rate at least 500 films in your archive."),
            celebration: ui(
              "A comprehensive critical catalog spanning hundreds of works.",
            ),
            invitation: ui("Rate 500 films in your archive."),
            current: ratedCount,
            target: 500,
          },
          {
            key: "sycophant",
            badge: "🥇",
            title: "Master of Taste",
            personaTitle: ui("Master of Taste"),
            scope: ui("1,000 films rated"),
            criteria: ui("Rate at least 1,000 films in your archive."),
            celebration: ui(
              "An encyclopedic, thoroughly evaluated personal canon.",
            ),
            invitation: ui("Rate 1,000 films in your archive."),
            current: ratedCount,
            target: 1000,
          },
        ],
      }),
      createProgressTrophy({
        id: "progress-canonical",
        domId: "progressCanonicalTrophy",
        title: ui("The Canon"),
        personaName: ui("Scholar"),
        emblem: "TC",
        scope: ui("Films watched from canonical historical lists"),
        celebration: ui(
          "Deep immersion in the universally recognized cinematic canon.",
        ),
        invitation: ui(
          "Explore landmark works across curated canonical lists.",
        ),
        criteria: ui("Watch films included on canonical historical lists."),
        tiers: [
          {
            key: "essentialist",
            badge: "🥉",
            title: "Canon Seeker",
            personaTitle: ui("Canon Seeker"),
            scope: ui("25 canonical films watched"),
            criteria: ui("Watch 25 films from curated canonical lists."),
            celebration: ui(
              "First steps into cinema's established landmark works.",
            ),
            invitation: ui("Watch 25 canonical list films."),
            current: canonicalWatched,
            target: 25,
          },
          {
            key: "completionist",
            badge: "🥈",
            title: "Canon Scholar",
            personaTitle: ui("Canon Scholar"),
            scope: ui("100 canonical films watched"),
            criteria: ui("Watch 100 films from curated canonical lists."),
            celebration: ui(
              "Solid foundation across the historical film canon.",
            ),
            invitation: ui("Watch 100 canonical list films."),
            current: canonicalWatched,
            target: 100,
          },
          {
            key: "sycophant",
            badge: "🥇",
            title: "Canon Authority",
            personaTitle: ui("Canon Authority"),
            scope: ui("250 canonical films watched"),
            criteria: ui("Watch 250 films from curated canonical lists."),
            celebration: ui("Exhaustive command of essential film history."),
            invitation: ui("Watch 250 canonical list films."),
            current: canonicalWatched,
            target: 250,
          },
        ],
      }),
    ];
  };

  /**
   * Returns all collection, canonical list and progress trophies.
   * @param {Object} [archive] Hydrated archive.
   * @returns {CollectionTrophyProgress[]} All trophies.
   */
  window.allTrophiesData = function (archive = window.state || {}) {
    const lists = canonicalListCompletions(archive);
    return [
      ...window.collectionTrophiesData(archive),
      ...window.canonicalListTrophiesData(archive, lists),
      ...window.progressTrophiesData(archive, lists),
    ];
  };

  /**
   * Evaluates dynamic qualification for all curated collections and their medals.
   * @param {Object} [archive] Hydrated archive.
   * @returns {CollectionTrophyProgress[]} Curated collection trophies with active qualification.
   */
  window.collectionTrophiesData = function (archive = window.state || {}) {
    const watchedIds = extractWatchedIds(archive);

    return (window.collectionTrophiesRegistry || []).map((def) =>
      window.resolveCollectionTrophyTiers(def, archive, watchedIds),
    );
  };

  /**
   * Derives fixed collection progress from watched records in one archive.
   * Backwards-compatible alias for collectionTrophiesData.
   * @param {Object} [archive] Active hydrated archive.
   * @returns {CollectionTrophyProgress[]} Curated trophies with current qualification.
   */
  window.trophyCabinetData = function (archive = window.state || {}) {
    return window.collectionTrophiesData(archive);
  };

  /**
   * Retrieves the curated collection trophy and tier progress for an entity, if curated.
   * @param {string|null} entityType Entity kind ('person', 'franchise', 'collection', or null).
   * @param {string} entityKey Entity key, slug, or title.
   * @param {Object} [archive] Hydrated archive.
   * @returns {CollectionTrophyProgress|null} Curated collection trophy with qualification, or null.
   */
  window.getCollectionTrophy = function (
    entityType,
    entityKey,
    archive = window.state || {},
  ) {
    if (!entityKey) return null;
    const key = String(entityKey).trim().toLowerCase();
    const normName = window.normalizePersonName
      ? window.normalizePersonName(key)
      : key;
    const normFranchise = window.normalizeFranchiseId
      ? window.normalizeFranchiseId(key)
      : key;

    // Teams share a trophy while catalog credits and person URLs keep their
    // individual identities. Prefer the joint canon once it has been curated;
    // without it, existing individual trophies continue to resolve normally.
    if (entityType === "person") {
      let member = key;
      if (/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(key)) {
        const person = Object.values(archive.peopleById || {}).find(
          (entry) => entry.supabasePersonId === key || entry.id === key,
        );
        member = person?.name || person?.id || key;
      }
      const team = window.collectionTrophyTeamId(member);
      const joint = team
        ? (window.collectionTrophiesRegistry || []).find(
            (col) =>
              col.entityType === "person" &&
              (col.id === team || col.entityId === team),
          )
        : null;
      if (joint)
        return window.resolveCollectionTrophyTiers(joint, archive, null);
    }

    const def = (window.collectionTrophiesRegistry || []).find((col) => {
      if (col.id === key || col.entityId === key) {
        return true;
      }

      if (entityType === "person") {
        return (
          col.entityType === "person" &&
          (col.entityId === normName ||
            col.id === normName ||
            (window.normalizePersonName &&
              window.normalizePersonName(col.title) === normName))
        );
      }

      if (entityType === "franchise") {
        return (
          col.entityType === "franchise" &&
          (col.entityId === normFranchise ||
            col.id === normFranchise ||
            (window.normalizeFranchiseId &&
              window.normalizeFranchiseId(col.title) === normFranchise))
        );
      }

      if (entityType === "collection") {
        return col.entityType === "collection" && col.entityId === key;
      }

      return (
        col.entityId === normName ||
        col.entityId === normFranchise ||
        col.title.toLowerCase() === key
      );
    });
    return def ? window.resolveCollectionTrophyTiers(def, archive, null) : null;
  };

  /**
   * Finds a film's guide entry, with the sections that list it, in a curated collection trophy.
   * @param {CollectionTrophyProgress|null} trophy Curated collection trophy from getCollectionTrophy().
   * @param {string} filmId Canonical film UUID.
   * @returns {TrophyWorkProgress|null} The guide entry, or null for a work outside the guide.
   */
  window.getCollectionGuideFilm = function (trophy, filmId) {
    return trophy?.guideFilms?.find((film) => film.id === filmId) || null;
  };

  /**
   * Lists every curated guide that flags a film, for editorial context outside the trophy pages.
   * @param {string} filmId Canonical film UUID.
   * @returns {FilmGuideMembership[]} Guides in bundle order; empty for a work in no guide.
   */
  window.collectionGuidesForFilm = function (filmId) {
    if (!filmId) return [];
    return window.collectionTrophiesRegistry.flatMap((def) => {
      const film = def.films.find((entry) => entry.id === filmId);
      const sections = film ? filmGuideSections(film) : [];
      return sections.length
        ? [
            {
              title: def.title,
              entityType: def.entityType,
              entityId: def.entityId,
              sections,
            },
          ]
        : [];
    });
  };

  /**
   * Collects the highest persona title earned in each collection, as shown on its coin.
   * @param {Object} [archive] Hydrated archive.
   * @returns {EarnedPersonaTitle[]} Earned persona milestones.
   */
  window.getEarnedPersonaTitles = function (archive = window.state || {}) {
    const list = window.allTrophiesData
      ? window.allTrophiesData(archive)
      : window.collectionTrophiesData(archive);
    /** @type {EarnedPersonaTitle[]} */
    const earned = [];
    for (const col of list) {
      if (col.activeTier) {
        earned.push({
          collectionId: col.id,
          collectionTitle: col.title,
          entityType: col.entityType,
          entityId: col.entityId,
          tier: col.activeTier.tier,
          title: col.activeTier.title,
          personaTitle: col.activeTier.personaTitle,
          badge: col.activeTier.badge,
          level: col.activeTier.level,
          emblem: col.emblem,
        });
      }
    }
    return earned;
  };
})();
