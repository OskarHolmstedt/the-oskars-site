/**
 * @file Owns the award consistency rules, every one a guide the owner may
 * deliberately break. The merge rules port the owner's Google Sheets "CHECK
 * MERGES" script: they detect a lower-placed nominee leaking into a wider
 * award period (year -> decade -> century -> all-time) ahead of a
 * higher-placed sibling from the same narrower period. The ranking guide
 * compares the film-level categories with the period ranking. Read-only -
 * never mutates an award placement. The Periods page (src/pages/periods.js)
 * audits the whole archive in window.state.years from its owner-only "Award
 * merges" section; the ballot editor (src/pages/awards-year.js) reviews one
 * category from its own Supabase rows when the owner finishes it.
 *
 * Two cases the sheet script also recognized are informational rather
 * than a violation: an "auteur" exception (the missing film's director is
 * already represented in the wider bracket - only checked for categories
 * where that's a deliberate anti-overrepresentation choice, matching the
 * sheet's AUTEUR_SUPPRESSION_CATEGORIES) and a "franchise" exception (the
 * missing film's franchise is already represented, checked for every
 * category). A film whose higher-placed child nomination shares a
 * recipient with the wider bracket is dropped from the report entirely,
 * exactly as the sheet's "personregeln" does - that's the ordinary,
 * expected way an overrepresented person gets excluded on the way up.
 *
 * Nominees that reach the wider bracket together should also keep their
 * narrower period's order. When they don't, the rule names the fewest
 * nominees whose moves would restore it, each with the same-period nominees
 * it now sits above or below; no exception excuses a changed order.
 *
 * A separate check flags the same person (or, in a team-constellation
 * category, the same collaborator group) holding two placements within
 * one bracket, unless the pool of eligible candidates across that
 * bracket's own children was too small to avoid it.
 *
 * Best Picture, Best Animated Picture and Best International Picture follow
 * the period ranking instead. Their recipients (International stores the
 * primary country) are not people for these rules.
 */

(function () {
  /** Categories where a missing higher-placed film is excused once its
   * director already has a placement in the wider bracket - mirrors the
   * sheet's AUTEUR_SUPPRESSION_CATEGORIES, translated to this app's real
   * category names. */
  const AUTEUR_SUPPRESSION_CATEGORIES = new Set([
    "Best Picture",
    "Best Casting",
    "Best Production Design",
    "Best Costume Design",
  ]);

  /** Categories where a collaborator constellation may hold parallel
   * placements without needing more unique candidates - mirrors the
   * sheet's TEAM_CONSTELLATION_CATEGORIES. */
  const TEAM_CONSTELLATION_CATEGORIES = new Set([
    "Best Song",
    "Best Original Screenplay",
    "Best Adapted Screenplay",
  ]);

  /** Film-level categories whose placements follow the period ranking. */
  const RANKING_GUIDED_CATEGORIES = new Set([
    "Best Picture",
    "Best Animated Picture",
    "Best International Picture",
  ]);

  const LEVELS = {
    decades: {
      childType: "years",
      parentType: "decades",
      label: "Year → Decade",
      parentKeyFor: (childKey) => window.getDecadeKey(childKey),
    },
    centuries: {
      childType: "decades",
      parentType: "centuries",
      label: "Decade → Century",
      parentKeyFor: (childKey) => window.getCenturyKey(parseInt(childKey, 10)),
    },
    allTime: {
      childType: "centuries",
      parentType: "allTime",
      label: "Century → All-time",
      parentKeyFor: () => "alltime",
    },
  };

  /**
   * One nomination as the bracket rules read it, whichever source it came from.
   * @typedef {Object} BracketNominee
   * @property {number} placement
   * @property {string} title
   * @property {string|number} year
   * @property {string} identity Matches the same nominee across brackets.
   * @property {string} [filmId]
   * @property {string} [scope] Source ceremony of a child nomination.
   * @property {number} [rank] Rank in the bracket's period; 0 when unranked.
   * @property {{id: string, name: string}[]} people Recipients who count as people.
   * @property {string[]} directorIds Normalized director names.
   * @property {string[]} franchiseIds
   */

  function periodAward(award, periodKey, category, periodType) {
    return (
      award?.category === category &&
      String(award.year || "") === periodKey &&
      window.getAwardPeriodType(award, periodType) === periodType
    );
  }

  function periodsByType(periodType) {
    return Object.entries(window.state?.years || {}).filter(
      ([, period]) => period?.periodType === periodType,
    );
  }

  function normalizedNames(names) {
    return (names || [])
      .map((name) => window.normalizePersonName(name))
      .filter(Boolean);
  }

  function franchiseIds(film) {
    return (film?.franchises || [])
      .map((membership) => membership?.id)
      .filter(Boolean);
  }

  function personIdsOf(nominee) {
    return nominee.people.map((person) => person.id);
  }

  function byPlacement(a, b) {
    return a.placement - b.placement;
  }

  function filmRankInPeriod(film, periodType) {
    let raw =
      periodType === "years"
        ? film?.yearRank || film?.rank
        : periodType === "decades"
          ? film?.decadeRank || film?.rank
          : periodType === "centuries"
            ? film?.centuryRank || film?.rank
            : periodType === "allTime"
              ? film?.allTimeRank || film?.rank
              : film?.rank;
    return Number(raw) > 0 ? Number(raw) : 0;
  }

  function archiveCategoryEligible(film, category) {
    if (category === "Best Animated Picture")
      return (
        !film?.medium ||
        film.medium === "unknown" ||
        film.medium === "animation"
      );
    if (category === "Best International Picture") {
      let lang = film?.originalLanguage || film?.original_language || "";
      let country =
        film?.primaryCountry || film?.primary_country || film?.country || "";
      let isEnglish = lang === "en";
      let isUsOrUk =
        country &&
        (country.includes("United States") ||
          country.includes("United Kingdom"));
      if (isEnglish || isUsOrUk) return false;
    }
    return true;
  }

  /** Collects one archive period+category's nominees, sorted by placement. */
  function periodCategoryNominees(periodKey, periodType, category) {
    let period = window.state?.years?.[periodKey];
    if (!period?.films?.length) return [];
    let filmLevel = RANKING_GUIDED_CATEGORIES.has(category);
    /** @type {BracketNominee[]} */
    let list = [];
    period.films.forEach((film) => {
      let identity = window.filmIdentityKey(film, { canonical: true });
      let rank = filmRankInPeriod(film, periodType);
      (film.awards || []).forEach((award) => {
        if (!periodAward(award, periodKey, category, periodType)) return;
        list.push({
          placement: Number(award.placement),
          title: film.title,
          year: film.year,
          identity,
          filmId: film.id || identity,
          rank,
          people: filmLevel
            ? []
            : (award.recipients || [])
                .filter((recipient) => recipient.personId)
                .map((recipient) => ({
                  id: recipient.personId,
                  name: recipient.name || recipient.personId,
                })),
          directorIds: normalizedNames(film.directors),
          franchiseIds: franchiseIds(film),
        });
      });
    });
    return list.sort(byPlacement);
  }

  function nomineeLabel(nominee) {
    let title = nominee?.title || "Untitled";
    return nominee?.year ? `${title} (${nominee.year})` : title;
  }

  // Separates performances of one film, as the ballot cards do.
  function creditedLabel(nominee) {
    let credit = nominee.people.map((person) => person.name).join(", ");
    return credit
      ? `${nomineeLabel(nominee)} · ${credit}`
      : nomineeLabel(nominee);
  }

  function nomineeSummary(nominee) {
    return {
      title: nominee.title || "Untitled",
      year: nominee.year || "",
      placement: nominee.placement,
      rank: nominee.rank || 0,
      filmId: nominee.filmId || "",
      credit: nominee.people.map((person) => person.name).join(", "),
    };
  }

  function parentIndex(parentNominees) {
    return {
      identities: new Set(parentNominees.map((nominee) => nominee.identity)),
      personIds: new Set(parentNominees.flatMap(personIdsOf)),
      directorIds: new Set(parentNominees.flatMap((n) => n.directorIds)),
      franchiseIds: new Set(parentNominees.flatMap((n) => n.franchiseIds)),
    };
  }

  /** Names the sheet's reason a nominee may be missing from a wider bracket, or null. */
  function mergeExcuse(category, missing, parent) {
    if (personIdsOf(missing).some((id) => parent.personIds.has(id)))
      return "person";
    if (
      AUTEUR_SUPPRESSION_CATEGORIES.has(category) &&
      missing.directorIds.some((id) => parent.directorIds.has(id))
    )
      return "auteur";
    if (missing.franchiseIds.some((id) => parent.franchiseIds.has(id)))
      return "franchise";
    return null;
  }

  /** Checks one child bracket's order against its parent's actual placements. */
  function pairMergeProblems(
    level,
    childKey,
    parentKey,
    category,
    childNominees,
    parentNominees,
    problems,
  ) {
    if (!childNominees.length || !parentNominees.length) return;
    let parent = parentIndex(parentNominees);

    for (let lowerIdx = 1; lowerIdx < childNominees.length; lowerIdx++) {
      let lower = childNominees[lowerIdx];
      if (!parent.identities.has(lower.identity)) continue;

      for (let higherIdx = 0; higherIdx < lowerIdx; higherIdx++) {
        let higher = childNominees[higherIdx];
        if (parent.identities.has(higher.identity)) continue;

        // The sheet's "personregeln": a missing higher-placed nominee whose
        // own recipient is already represented in the parent bracket isn't
        // reported at all - that's ordinary, expected suppression.
        let excuse = mergeExcuse(category, higher, parent);
        if (excuse === "person") continue;

        let base = {
          level: level.label,
          childType: level.childType,
          parentType: level.parentType,
          category,
          childKey,
          parentKey,
          higher: nomineeLabel(higher),
          higherPlacement: higher.placement,
          lower: nomineeLabel(lower),
          lowerPlacement: lower.placement,
          missing: nomineeSummary(higher),
          missingIdentity: higher.identity,
          included: nomineeSummary(lower),
        };
        if (excuse === "auteur") {
          problems.push({
            ...base,
            type: "AUTEUR_INFO",
            message: `"${higher.title}" is missing from ${parentKey}, but its director is already represented in ${category} there.`,
          });
        } else if (excuse === "franchise") {
          problems.push({
            ...base,
            type: "FRANCHISE_INFO",
            message: `"${higher.title}" is missing from ${parentKey}, but its franchise is already represented in ${category} there.`,
          });
        } else {
          problems.push({
            ...base,
            type: "BROKEN_ORDER",
            message: `#${lower.placement} "${lower.title}" made it to ${parentKey} ahead of #${higher.placement} "${higher.title}" from ${childKey} in ${category}.`,
          });
        }
      }
    }
    reorderProblems(
      level,
      childKey,
      parentKey,
      category,
      childNominees,
      parentNominees,
      problems,
    );
  }

  // A film can hold several performances in one category, so a nominee is
  // matched across brackets by its film and its recipients together.
  function orderKey(nominee) {
    return `${nominee.identity}\n${personIdsOf(nominee).sort().join("\n")}`;
  }

  function uniqueByOrderKey(nominees) {
    let counts = new Map();
    nominees.forEach((nominee) => {
      let key = orderKey(nominee);
      counts.set(key, (counts.get(key) || 0) + 1);
    });
    return new Map(
      nominees
        .filter((nominee) => counts.get(orderKey(nominee)) === 1)
        .map((nominee) => [orderKey(nominee), nominee]),
    );
  }

  /**
   * Flags nominees that reached the parent bracket together but in a
   * different order than their child bracket gave them: the fewest whose
   * moves would restore it, each with the same-child nominees it now sits
   * above or below. Ambiguous matches are skipped.
   */
  function reorderProblems(
    level,
    childKey,
    parentKey,
    category,
    childNominees,
    parentNominees,
    problems,
  ) {
    let children = uniqueByOrderKey(childNominees);
    let shared = [...uniqueByOrderKey(parentNominees)]
      .filter(([key]) => children.has(key))
      .map(([key, placed]) => ({ source: children.get(key), placed }))
      .sort(
        (a, b) =>
          a.placed.placement - b.placed.placement ||
          a.source.placement - b.source.placement,
      );
    if (shared.length < 2) return;
    let kept = longestRankedRun(shared.map((pair) => pair.source.placement));
    shared.forEach((pair, index) => {
      if (kept.has(index)) return;
      let { source, placed } = pair;
      let above = shared
        .filter(
          (other) =>
            other.source.placement < source.placement &&
            other.placed.placement > placed.placement,
        )
        .map((other) => other.source)
        .sort(byPlacement);
      let below = shared
        .filter(
          (other) =>
            other.source.placement > source.placement &&
            other.placed.placement < placed.placement,
        )
        .map((other) => other.source)
        .sort(byPlacement);
      let named = (list) =>
        list
          .map((other) => `#${other.placement} "${creditedLabel(other)}"`)
          .join(", ");
      let sides = [
        above.length ? `above ${named(above)}` : "",
        below.length ? `below ${named(below)}` : "",
      ].filter(Boolean);
      problems.push({
        type: "REORDERED",
        level: level.label,
        childType: level.childType,
        parentType: level.parentType,
        category,
        childKey,
        parentKey,
        moved: nomineeSummary(source),
        movedIdentity: orderKey(source),
        above: above.map(nomineeSummary),
        below: below.map(nomineeSummary),
        message: `#${source.placement} "${creditedLabel(source)}" from ${childKey} is placed ${sides.join(" and ")} in ${parentKey} ${category}.`,
      });
    });
  }

  function checkPairMerge(level, childKey, category, problems) {
    let parentKey = level.parentKeyFor(childKey);
    if (!parentKey) return;
    let childNominees = periodCategoryNominees(
      childKey,
      level.childType,
      category,
    );
    if (!childNominees.length) return;
    pairMergeProblems(
      level,
      childKey,
      parentKey,
      category,
      childNominees,
      periodCategoryNominees(parentKey, level.parentType, category),
      problems,
    );
  }

  function childKeysForParent(level, parentKey) {
    if (level.parentType === "decades")
      return periodsByType("years")
        .map(([key]) => key)
        .filter((year) => window.getDecadeKey(year) === parentKey);
    if (level.parentType === "centuries")
      return periodsByType("decades")
        .map(([key]) => key)
        .filter(
          (decadeKey) =>
            window.getCenturyKey(parseInt(decadeKey, 10)) === parentKey,
        );
    if (level.parentType === "allTime")
      return periodsByType("centuries").map(([key]) => key);
    return [];
  }

  /** The people (or, for a team category, the collaborator group) a nominee holds a placement for. */
  function nomineeUnits(nominee, isTeam) {
    if (!isTeam) return nominee.people;
    if (!nominee.people.length) return [];
    let people = nominee.people
      .slice()
      .sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
    return [
      {
        id: people.map((person) => person.id).join(" +++ "),
        name: people.map((person) => person.name).join(" & "),
      },
    ];
  }

  function eligiblePoolSize(childNominees, isTeam) {
    return new Set(
      childNominees.flatMap((nominee) =>
        nomineeUnits(nominee, isTeam).map((unit) => unit.id),
      ),
    ).size;
  }

  function bracketCapacity(parentType, category) {
    let capacities = window.bracketCapacities(parentType);
    return category === "Best Picture"
      ? capacities.picture
      : capacities.category;
  }

  /** Flags each pair of a bracket's nominees that share a recipient or constellation, once. */
  function duplicateProblems(
    level,
    parentKey,
    category,
    nominees,
    poolSize,
    capacity,
    problems,
  ) {
    let isTeam = TEAM_CONSTELLATION_CATEGORIES.has(category);
    let justified = nominees.length < capacity || poolSize <= capacity;
    let seen = new Map();
    let reported = new Set();
    nominees.forEach((nominee, index) => {
      nomineeUnits(nominee, isTeam).forEach((unit) => {
        let holder = seen.get(unit.id);
        if (!holder) {
          seen.set(unit.id, { nominee, index });
          return;
        }
        let pair = `${holder.index}:${index}`;
        if (reported.has(pair)) return;
        reported.add(pair);
        let first = holder.nominee;
        let base = {
          level: `${level.parentType} bracket`,
          parentType: level.parentType,
          category,
          parentKey,
          higher: nomineeLabel(first),
          higherPlacement: first.placement,
          lower: nomineeLabel(nominee),
          lowerPlacement: nominee.placement,
          person: unit.name,
          first: nomineeSummary(first),
          second: nomineeSummary(nominee),
          poolSize,
        };
        problems.push(
          justified
            ? {
                ...base,
                type: "INFO_LIMITED_POOL",
                message: `A nominee holds two placements in ${parentKey} (${category}) - #${first.placement} and #${nominee.placement} - but only ${poolSize} eligible candidate(s) existed across its source periods.`,
              }
            : {
                ...base,
                type: "DUPLICATE_VIOLATION",
                message: `A nominee holds two placements in ${parentKey} (${category}): #${first.placement} "${first.title}" and #${nominee.placement} "${nominee.title}", even though other candidates were available.`,
              },
        );
      });
    });
  }

  function checkDuplicatesInParent(level, parentKey, category, problems) {
    let nominees = periodCategoryNominees(
      parentKey,
      level.parentType,
      category,
    );
    if (!nominees.some((nominee) => nominee.people.length)) return;
    let children = childKeysForParent(level, parentKey).flatMap((childKey) =>
      periodCategoryNominees(childKey, level.childType, category),
    );
    duplicateProblems(
      level,
      parentKey,
      category,
      nominees,
      eligiblePoolSize(children, TEAM_CONSTELLATION_CATEGORIES.has(category)),
      bracketCapacity(level.parentType, category),
      problems,
    );
  }

  /** Indexes of a longest run of nominees, in placement order, whose ranks never decrease. */
  function longestRankedRun(ranks) {
    let tails = [];
    let previous = ranks.map(() => -1);
    ranks.forEach((rank, index) => {
      let low = 0;
      let high = tails.length;
      while (low < high) {
        let middle = (low + high) >> 1;
        if (ranks[tails[middle]] <= rank) low = middle + 1;
        else high = middle;
      }
      if (low > 0) previous[index] = tails[low - 1];
      tails[low] = index;
    });
    let kept = new Set();
    for (let index = tails.at(-1) ?? -1; index >= 0; index = previous[index])
      kept.add(index);
    return kept;
  }

  /**
   * Compares a ranking-guided bracket with the period ranking: the fewest
   * nominees whose moves would restore ranking order, ranked candidates left
   * out above the lowest-ranked nominee (minus a wider bracket's excused
   * films), and unranked nominees. Null when no nominee is ranked.
   */
  function rankingFindings(category, nominees, candidates, parent) {
    let ranked = nominees.filter((nominee) => nominee.rank > 0);
    if (!ranked.length) return null;
    let kept = longestRankedRun(ranked.map((nominee) => nominee.rank));
    let byRank = ranked.slice().sort((a, b) => a.rank - b.rank);
    let lowest = byRank.at(-1);
    let nominated = new Set(nominees.map((nominee) => nominee.filmId));
    let considered = new Set();
    let leftOut = candidates
      .filter((candidate) => {
        if (
          !(candidate.rank > 0) ||
          candidate.rank >= lowest.rank ||
          nominated.has(candidate.filmId) ||
          considered.has(candidate.filmId)
        )
          return false;
        considered.add(candidate.filmId);
        return !(parent && mergeExcuse(category, candidate, parent));
      })
      .sort((a, b) => a.rank - b.rank);
    return {
      outOfOrder: ranked
        .filter((_, index) => !kept.has(index))
        .map((nominee) => ({
          ...nomineeSummary(nominee),
          expected: byRank.indexOf(nominee) + 1,
        })),
      leftOut: leftOut.map(nomineeSummary),
      lowest: nomineeSummary(lowest),
      unranked: nominees
        .filter((nominee) => !(nominee.rank > 0))
        .map(nomineeSummary),
    };
  }

  /** Collapses BROKEN_ORDER rows into one finding per missing nominee. */
  function groupBrokenOrder(problems) {
    let groups = new Map();
    problems
      .filter((problem) => problem.type === "BROKEN_ORDER")
      .forEach((problem) => {
        let key = `${problem.childKey}\n${problem.missingIdentity}`;
        let group = groups.get(key);
        if (!group) {
          group = {
            scope: problem.childKey,
            missing: problem.missing,
            included: [],
          };
          groups.set(key, group);
        }
        group.included.push(problem.included);
      });
    return [...groups.values()];
  }

  function allCategoriesInUse() {
    let ordered = window.getOrderedCategories?.() || [];
    let extra = new Set();
    Object.values(window.state?.years || {}).forEach((period) => {
      (period.films || []).forEach((film) =>
        (film.awards || []).forEach((award) => {
          if (award.category && !ordered.includes(award.category))
            extra.add(award.category);
        }),
      );
    });
    return ordered.concat([...extra].sort());
  }

  const GROUPED_MISSING_TYPES = new Set([
    "BROKEN_ORDER",
    "AUTEUR_INFO",
    "FRANCHISE_INFO",
  ]);

  function creditedSummaryTitle(summary) {
    return summary.credit
      ? `${summary.title} · ${summary.credit}`
      : summary.title;
  }

  function formatIncludedList(list) {
    return list
      .map((item) => `#${item.placement} "${creditedSummaryTitle(item)}"`)
      .join(", ");
  }

  /** Collapses BROKEN_ORDER, AUTEUR_INFO, and FRANCHISE_INFO rows by missing nominee. */
  function groupMissingNomineeProblems(problems) {
    let grouped = [];
    let byKey = new Map();
    problems.forEach((problem) => {
      if (!GROUPED_MISSING_TYPES.has(problem.type)) {
        grouped.push(problem);
        return;
      }
      let key = [
        problem.type,
        problem.level,
        problem.category,
        problem.childKey,
        problem.parentKey,
        problem.missingIdentity,
      ].join("\n");
      let entry = byKey.get(key);
      if (!entry) {
        entry = {
          ...problem,
          included: [problem.included],
          _includedKeys: new Set([
            `${problem.included.placement}\n${problem.included.title}\n${problem.included.credit}`,
          ]),
        };
        byKey.set(key, entry);
        grouped.push(entry);
      } else {
        let itemKey = `${problem.included.placement}\n${problem.included.title}\n${problem.included.credit}`;
        if (!entry._includedKeys.has(itemKey)) {
          entry._includedKeys.add(itemKey);
          entry.included.push(problem.included);
        }
      }
    });
    byKey.forEach((entry) => {
      delete entry._includedKeys;
      entry.included.sort((a, b) => a.placement - b.placement);
      let first = entry.included[0];
      if (first) {
        entry.lower = first.year
          ? `${first.title} (${first.year})`
          : first.title;
        entry.lowerPlacement = first.placement;
      }
      let includedText = formatIncludedList(entry.included);
      let missingTitle = creditedSummaryTitle(entry.missing);
      if (entry.type === "AUTEUR_INFO") {
        entry.message = `#${entry.missing.placement} "${missingTitle}" from ${entry.childKey} is missing from ${entry.parentKey} (director already represented), while ${includedText} made it.`;
      } else if (entry.type === "FRANCHISE_INFO") {
        entry.message = `#${entry.missing.placement} "${missingTitle}" from ${entry.childKey} is missing from ${entry.parentKey} (franchise already represented), while ${includedText} made it.`;
      } else {
        entry.message = `#${entry.missing.placement} "${missingTitle}" from ${entry.childKey} is missing from ${entry.parentKey}, while lower-placed ${includedText} made it.`;
      }
    });
    return grouped;
  }

  /** Applies the ranking guide to one film-level bracket; returns true when any nominee is ranked. */
  function checkRankingGuideInPeriod(
    periodKey,
    periodType,
    category,
    problems,
  ) {
    let nominees = periodCategoryNominees(periodKey, periodType, category);
    if (!nominees.some((nominee) => nominee.rank > 0)) return false;
    let level = LEVELS[periodType] || null;
    let period = window.state?.years?.[periodKey];
    let periodFilms = period?.films || [];
    let rankByIdentity = new Map();
    periodFilms.forEach((film) => {
      let identity = window.filmIdentityKey(film, { canonical: true });
      let rank = filmRankInPeriod(film, periodType);
      if (rank > 0 && !rankByIdentity.has(identity))
        rankByIdentity.set(identity, rank);
    });
    /** @type {BracketNominee[]} */
    let candidates = [];
    if (periodType === "years") {
      periodFilms.forEach((film) => {
        if (!archiveCategoryEligible(film, category)) return;
        let identity = window.filmIdentityKey(film, { canonical: true });
        candidates.push({
          placement: 0,
          title: film.title,
          year: film.year,
          identity,
          filmId: film.id || identity,
          rank: filmRankInPeriod(film, "years"),
          people: [],
          directorIds: normalizedNames(film.directors),
          franchiseIds: franchiseIds(film),
        });
      });
    } else if (level) {
      let seen = new Set();
      childKeysForParent(level, periodKey).forEach((childKey) => {
        periodCategoryNominees(childKey, level.childType, category).forEach(
          (nominee) => {
            if (seen.has(nominee.identity)) return;
            seen.add(nominee.identity);
            candidates.push({
              ...nominee,
              rank: rankByIdentity.get(nominee.identity) || 0,
            });
          },
        );
      });
    }
    let ranking = rankingFindings(
      category,
      nominees,
      candidates,
      level ? parentIndex(nominees) : null,
    );
    if (!ranking) return false;
    ranking.outOfOrder.forEach((nominee) => {
      problems.push({
        type: "RANKING_ORDER",
        level: "Ranking guide",
        parentType: periodType,
        category,
        childKey: "",
        parentKey: periodKey,
        nominee,
        message: `"${nominee.title}" is placed #${nominee.placement} in ${periodKey} ${category}, but your ranking would put it #${nominee.expected} (ranked #${nominee.rank}).`,
      });
    });
    ranking.leftOut.forEach((film) => {
      problems.push({
        type: "RANKING_LEFT_OUT",
        level: "Ranking guide",
        parentType: periodType,
        category,
        childKey: "",
        parentKey: periodKey,
        film,
        lowest: ranking.lowest,
        message: `"${film.title}" isn't nominated in ${periodKey} ${category} but is ranked #${film.rank}, ahead of nominee "${ranking.lowest.title}" (ranked #${ranking.lowest.rank}).`,
      });
    });
    if (ranking.unranked.length) {
      problems.push({
        type: "RANKING_UNRANKED",
        level: "Ranking guide",
        parentType: periodType,
        category,
        childKey: "",
        parentKey: periodKey,
        unranked: ranking.unranked,
        message: `Not ranked in ${periodKey}, so not compared with the ranking in ${category}: ${ranking.unranked.map((film) => film.title).join(", ")}.`,
      });
    }
    return true;
  }

  const SEVERITY_WEIGHT = {
    BROKEN_ORDER: 1,
    REORDERED: 1,
    DUPLICATE_VIOLATION: 1,
    RANKING_ORDER: 1,
    RANKING_LEFT_OUT: 1,
    RANKING_UNRANKED: 2,
    AUTEUR_INFO: 2,
    FRANCHISE_INFO: 3,
    INFO_LIMITED_POOL: 4,
  };

  /**
   * Runs the full year->decade->century->all-time ordering, ranking-guide,
   * and duplicate check over the current owner's live window.state.years.
   * Pure/read-only: call window.ensureOskarsData() first so state.years is populated.
   * @returns {{problems: Object[], summary: Record<string, number>}}
   */
  window.runMergeConsistencyCheck = function () {
    let problems = [];
    let categories = allCategoriesInUse();
    let rankingGuidedBrackets = new Set();

    ["years", "decades", "centuries", "allTime"].forEach((periodType) => {
      periodsByType(periodType).forEach(([periodKey]) => {
        categories.forEach((category) => {
          if (!RANKING_GUIDED_CATEGORIES.has(category)) return;
          if (
            checkRankingGuideInPeriod(periodKey, periodType, category, problems)
          )
            rankingGuidedBrackets.add(
              `${periodType}\n${periodKey}\n${category}`,
            );
        });
      });
    });

    Object.values(LEVELS).forEach((level) => {
      periodsByType(level.childType).forEach(([childKey]) => {
        let parentKey = level.parentKeyFor(childKey);
        categories.forEach((category) => {
          if (
            parentKey &&
            rankingGuidedBrackets.has(
              `${level.parentType}\n${parentKey}\n${category}`,
            )
          )
            return;
          checkPairMerge(level, childKey, category, problems);
        });
      });
    });

    problems = groupMissingNomineeProblems(problems);

    Object.values(LEVELS).forEach((level) => {
      periodsByType(level.parentType).forEach(([parentKey]) => {
        categories.forEach((category) =>
          checkDuplicatesInParent(level, parentKey, category, problems),
        );
      });
    });

    problems.sort((a, b) => {
      let weight = SEVERITY_WEIGHT[a.type] - SEVERITY_WEIGHT[b.type];
      if (weight) return weight;
      if (a.category !== b.category)
        return a.category.localeCompare(b.category);
      return String(a.childKey || a.parentKey || "").localeCompare(
        String(b.childKey || b.parentKey || ""),
      );
    });

    return {
      problems,
      summary: {
        brokenOrder: problems.filter((p) => p.type === "BROKEN_ORDER").length,
        reordered: problems.filter((p) => p.type === "REORDERED").length,
        duplicateViolations: problems.filter(
          (p) => p.type === "DUPLICATE_VIOLATION",
        ).length,
        rankingNotes: problems.filter(
          (p) =>
            p.type === "RANKING_ORDER" ||
            p.type === "RANKING_LEFT_OUT" ||
            p.type === "RANKING_UNRANKED",
        ).length,
        auteurInfo: problems.filter((p) => p.type === "AUTEUR_INFO").length,
        franchiseInfo: problems.filter((p) => p.type === "FRANCHISE_INFO")
          .length,
        limitedPoolInfo: problems.filter((p) => p.type === "INFO_LIMITED_POOL")
          .length,
      },
    };
  };

  /**
   * Tells whether a category's placements follow the period ranking.
   * @param {string} category Award category.
   * @returns {boolean} True for Best Picture, Best Animated Picture and Best International Picture.
   */
  window.isRankingGuidedCategory = function (category) {
    return RANKING_GUIDED_CATEGORIES.has(category);
  };

  /**
   * Reviews one ballot category before it is finished. Best Picture, Best
   * Animated Picture and Best International Picture are compared with the
   * period ranking; on decade, century and all-time ballots other categories
   * get the merge and order rules against their direct child ceremonies, and
   * every category gets the duplicate rule. Excused cases are left out: the result
   * lists only what the owner may want to reconsider.
   * @param {Object} input
   * @param {string} input.category Award category.
   * @param {string} input.scopeType 'years', 'decades', 'centuries' or 'allTime'.
   * @param {string} input.scopeKey This bracket's period key.
   * @param {BallotReviewRow[]} input.nominations This bracket's nominees.
   * @param {BallotReviewRow[]} [input.sources] Child-ceremony nominations in this category, each with its `scope`.
   * @param {BallotReviewRow[]} [input.candidates] Films the ranking guide may find left out.
   * @param {Map<string, {directors: string[], franchiseIds: string[]}>} [input.links] Director names and franchise ids by film id.
   * @param {number} input.capacity This bracket's capacity for the category.
   * @returns {BallotCategoryFindings} What the owner may want to reconsider.
   */
  window.ballotCategoryFindings = function ({
    category,
    scopeType,
    scopeKey,
    nominations,
    sources = [],
    candidates = [],
    links = new Map(),
    capacity,
  }) {
    let filmLevel = RANKING_GUIDED_CATEGORIES.has(category);
    let level = LEVELS[scopeType] || null;
    /** @returns {BracketNominee} */
    let toNominee = (row) => {
      let link = links.get(row.filmId) || { directors: [], franchiseIds: [] };
      let people = new Map();
      if (!filmLevel)
        (row.recipients || []).forEach((name) => {
          let id = window.normalizePersonName(name) || name;
          if (id && !people.has(id)) people.set(id, { id, name });
        });
      return {
        placement: Number(row.placement) || 0,
        title: row.title || "Untitled",
        year: row.year || "",
        identity: row.key || row.filmId,
        filmId: row.filmId,
        scope: row.scope || "",
        rank: Number(row.rank) || 0,
        people: [...people.values()],
        directorIds: normalizedNames(link.directors),
        franchiseIds: (link.franchiseIds || []).filter(Boolean),
      };
    };
    let parentNominees = nominations.map(toNominee).sort(byPlacement);
    /** @type {BallotCategoryFindings} */
    let findings = {
      outOfOrder: [],
      leftOut: [],
      lowest: null,
      unranked: [],
      merges: [],
      reordered: [],
      duplicates: [],
    };
    if (!parentNominees.length) return findings;
    let parent = level ? parentIndex(parentNominees) : null;
    let ranking = filmLevel
      ? rankingFindings(
          category,
          parentNominees,
          candidates.map(toNominee),
          parent,
        )
      : null;
    if (ranking) Object.assign(findings, ranking);
    if (!level) return findings;

    let childNominees = sources.map(toNominee);
    if (!ranking) {
      let problems = [];
      [...new Set(childNominees.map((nominee) => nominee.scope))].forEach(
        (scope) =>
          pairMergeProblems(
            level,
            scope,
            scopeKey,
            category,
            childNominees
              .filter((nominee) => nominee.scope === scope)
              .sort(byPlacement),
            parentNominees,
            problems,
          ),
      );
      findings.merges = groupBrokenOrder(problems);
      findings.reordered = problems
        .filter((problem) => problem.type === "REORDERED")
        .map(({ childKey, moved, above, below }) => ({
          scope: childKey,
          moved,
          above,
          below,
        }));
    }
    let duplicates = [];
    duplicateProblems(
      level,
      scopeKey,
      category,
      parentNominees,
      eligiblePoolSize(
        childNominees,
        TEAM_CONSTELLATION_CATEGORIES.has(category),
      ),
      capacity,
      duplicates,
    );
    findings.duplicates = duplicates
      .filter((problem) => problem.type === "DUPLICATE_VIOLATION")
      .map(({ person, first, second }) => ({ person, first, second }));
    return findings;
  };
})();
