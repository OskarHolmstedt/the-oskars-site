/** @file Owns inherited nomination pools, compact personal film context, and scoped personal-ballot reads for decade, century, and all-time editors. */
(function () {
  const nominationSelect =
    "id, personal_award_id, category, placement, film_id, detail, films(id, tmdb_id, tmdb_tv_ref, title, year, poster_url), personal_nomination_recipients(recipient_name)";

  /** Resolves a broader ceremony and its direct child scopes. @param {string} type URL period type. @param {string} key Period key. @returns {Object|null} Valid period context. */
  window.periodBallotContext = function (type, key) {
    if (!["decade", "century", "alltime"].includes(type)) return null;
    let scopeType = {
      decade: "decades",
      century: "centuries",
      alltime: "allTime",
    }[type];
    if (!scopeType) return null;
    if (type === "alltime")
      return {
        type,
        key: "alltime",
        scopeType,
        childType: "centuries",
        childKeys: null,
        label: "All-time",
      };
    if (!/^\d{4}s$/.test(key)) return null;
    let start = Number(key.slice(0, -1));
    let span = type === "decade" ? 10 : 100;
    if (start % span) return null;
    return {
      type,
      key,
      scopeType,
      childType: type === "decade" ? "years" : "decades",
      childKeys: Array.from(
        { length: 10 },
        (_, index) =>
          String(start + index * (span / 10)) + (type === "century" ? "s" : ""),
      ),
      label: key,
    };
  };

  /** Identifies one performance or work independently of source scope and placement. @param {string} category Award category. @param {Object} nomination Personal nomination. @returns {string} Stable pool identity. */
  window.periodBallotNominationKey = function (category, nomination) {
    let names = [
      ...new Set(
        (nomination.personal_nomination_recipients || [])
          .map((row) =>
            String(row.recipient_name || "")
              .normalize("NFKC")
              .trim()
              .toLowerCase(),
          )
          .filter(Boolean),
      ),
    ].sort();
    let filmLevel =
      category === "Best Picture" || category === "Best Animated Picture";
    return JSON.stringify([
      category,
      nomination.film_id,
      filmLevel ? [] : names,
      filmLevel
        ? ""
        : String(nomination.detail || "")
            .normalize("NFKC")
            .trim()
            .toLowerCase(),
    ]);
  };

  function comparePeriodScope(a, b) {
    let left = String(a || "");
    let right = String(b || "");
    if (!left && !right) return 0;
    if (!left) return 1;
    if (!right) return -1;
    let leftNum = Number.parseInt(left, 10);
    let rightNum = Number.parseInt(right, 10);
    if (
      Number.isFinite(leftNum) &&
      Number.isFinite(rightNum) &&
      leftNum !== rightNum
    )
      return leftNum - rightNum;
    return left.localeCompare(right, undefined, { numeric: true });
  }

  function comparePeriodCandidates(a, b) {
    let aSource = a.sources?.[0];
    let bSource = b.sources?.[0];
    return (
      comparePeriodScope(aSource?.scope, bSource?.scope) ||
      (aSource?.placement ?? Number.MAX_SAFE_INTEGER) -
        (bSource?.placement ?? Number.MAX_SAFE_INTEGER) ||
      String(a.title || "").localeCompare(String(b.title || ""), undefined, {
        sensitivity: "base",
        numeric: true,
      }) ||
      String(a.candidateKey || "").localeCompare(String(b.candidateKey || ""))
    );
  }

  /** Builds same-category inherited candidates sorted by source ceremony scope and placement, retaining distinct performances and every source rank. @param {Object[]} awards Direct child awards with nominations. @returns {PeriodBallotCandidate[]} Film-shaped candidates. */
  window.buildPeriodBallotCandidates = function (awards) {
    let candidates = new Map();
    for (let award of awards) {
      for (let nomination of award.personal_nominations || []) {
        if (!nomination.film_id || !nomination.films) continue;
        let key = window.periodBallotNominationKey(
          nomination.category,
          nomination,
        );
        let candidate = candidates.get(key);
        if (!candidate) {
          candidate = {
            ...nomination.films,
            id: nomination.film_id,
            candidateKey: key,
            inheritedCategory: nomination.category,
            inheritedNomination: nomination,
            sources: [],
          };
          candidates.set(key, candidate);
        }
        if (
          !candidate.sources.some(
            (source) =>
              source.scope === award.scope &&
              source.placement === Number(nomination.placement),
          )
        )
          candidate.sources.push({
            scope: award.scope,
            scopeType: award.scope_type,
            placement: Number(nomination.placement),
          });
      }
    }
    for (let candidate of candidates.values())
      candidate.sources.sort(
        (a, b) =>
          comparePeriodScope(a.scope, b.scope) || a.placement - b.placement,
      );
    return [...candidates.values()].sort(comparePeriodCandidates);
  };

  /** Groups inherited candidates into chronological subceremony stacks ordered by source placement. @param {PeriodBallotCandidate[]} candidates Inherited candidates. @returns {PeriodBallotStack[]} Subceremony stacks. */
  window.groupPeriodBallotCandidates = function (candidates) {
    let stacks = new Map();
    for (let candidate of candidates || []) {
      let primary = candidate.sources?.[0];
      let scope = String(primary?.scope || "");
      let stack = stacks.get(scope);
      if (!stack) {
        stack = {
          scope,
          scopeType: String(primary?.scopeType || ""),
          candidates: [],
        };
        stacks.set(scope, stack);
      }
      stack.candidates.push(candidate);
    }
    for (let stack of stacks.values())
      stack.candidates.sort(comparePeriodCandidates);
    return [...stacks.values()].sort((a, b) =>
      comparePeriodScope(a.scope, b.scope),
    );
  };

  /** Derives annual-editor progress for a broader personal ceremony. @param {PeriodBallotSession} session Period session. @returns {Object} Ballot progress. */
  window.periodBallotProgress = function (session) {
    let categories = (window.getOrderedCategories?.() || []).map((category) => {
      let nominations = (session.nominations || [])
        .filter((nomination) => nomination.category === category)
        .sort((a, b) => a.placement - b.placement);
      let status = session.reviews?.[category];
      return {
        category,
        nominations,
        review: status ? { status } : null,
        reviewed: Boolean(status),
        winner:
          nominations.find((nomination) => nomination.placement === 1) || null,
      };
    });
    return {
      personalAwardId: session.personalAwardId,
      categories,
      total: categories.length,
      reviewed: categories.filter((entry) => entry.reviewed).length,
      complete:
        categories.length > 0 && categories.every((entry) => entry.reviewed),
      nextCategory: categories.find((entry) => !entry.reviewed)?.category || "",
      winners: categories.map((entry) => entry.winner).filter(Boolean),
    };
  };

  async function ready(session) {
    let auth = await window.resolveSupabaseAuthState();
    let result = await window.ensureSupabaseClient();
    if (!result || auth.status !== "signed-in")
      throw new Error("Sign in to build awards.");
    if (session && session.ownerId !== auth.user.id)
      throw new Error("Account changed. Reload this ballot.");
    return { client: result.client, ownerId: auth.user.id };
  }
  function assertOwner(ownerId) {
    if (window.getSupabaseCurrentUser?.()?.id !== ownerId)
      throw new Error("Account changed. Reload this ballot.");
  }

  /** Reads personal ratings and whole-scope ranks for ballot films without hydrating the archive. @param {string[]} filmIds Candidate and saved nominee ids. @param {Object[]} [watchedRows] Already-loaded annual watched rows. @returns {Promise<{watched: Object[], rankings: Object[]}>} Compact personal film context. */
  window.loadSupabaseBallotFilmSource = async function (filmIds, watchedRows) {
    let ids = [...new Set(filmIds.filter(Boolean))];
    if (!ids.length) return { watched: [], rankings: [] };
    let { client, ownerId } = await ready();
    let [watched, rankings] = await Promise.all([
      watchedRows ||
        window.supabaseWorkspaceContext.selectInChunks(ids, (chunk) =>
          client
            .from("watched")
            .select("film_id, rating, rating_modifier")
            .eq("user_id", ownerId)
            .in("film_id", chunk),
        ),
      window.loadSupabaseRankingsForFilms(ids),
    ]);
    assertOwner(ownerId);
    return { watched, rankings };
  };

  /** Reads ballot films' directors and franchise links, which the merge rules' auteur and franchise exceptions compare. @param {string[]} filmIds Candidate and saved nominee ids. @returns {Promise<Map<string, {directors: string[], franchiseIds: string[]}>>} Director names and franchise ids by film id. */
  window.loadSupabaseBallotFilmLinks = async function (filmIds) {
    let ids = [...new Set(filmIds.filter(Boolean))];
    if (!ids.length) return new Map();
    let { client, ownerId } = await ready();
    let rows = await window.supabaseWorkspaceContext.selectInChunks(
      ids,
      (chunk) =>
        client
          .from("films")
          .select(
            "id, credits(role, people(name)), film_franchises(franchise_id)",
          )
          .eq("credits.role", "director")
          .in("id", chunk),
    );
    assertOwner(ownerId);
    return new Map(
      rows.map((row) => [
        row.id,
        {
          directors: (row.credits || [])
            .filter((credit) => credit.role === "director")
            .map((credit) => credit.people?.name)
            .filter(Boolean),
          franchiseIds: (row.film_franchises || [])
            .map((membership) => membership.franchise_id)
            .filter(Boolean),
        },
      ]),
    );
  };
  async function nominationsFor(client, ids) {
    if (!ids.length) return [];
    return window.supabaseWorkspaceContext.fetchAllSupabaseRows((count) =>
      client
        .from("personal_nominations")
        .select(nominationSelect, count ? { count: "exact" } : undefined)
        .in("personal_award_id", ids)
        .order("id"),
    );
  }

  /** Reads a broader ballot and direct-child nominations without creating an empty ceremony. @param {string} type URL period type. @param {string} key Period key. @returns {Promise<PeriodBallotSession>} Owner-bound period session. */
  window.loadSupabasePeriodBallotSession = async function (type, key) {
    let context = window.periodBallotContext(type, key);
    if (!context) throw new Error("Period not found.");
    let { client, ownerId } = await ready();
    let childrenQuery = client
      .from("personal_awards")
      .select("id, scope, scope_type")
      .eq("scope_type", context.childType)
      .order("scope");
    if (context.childKeys)
      childrenQuery = childrenQuery.in("scope", context.childKeys);
    let [children, target] = await Promise.all([
      childrenQuery,
      client
        .from("personal_awards")
        .select("id, category_reviews")
        .eq("scope_type", context.scopeType)
        .eq("scope", context.key)
        .maybeSingle(),
    ]);
    if (children.error) throw children.error;
    if (target.error) throw target.error;
    let sourceAwards = children.data || [];
    let rows = await nominationsFor(client, [
      ...sourceAwards.map((award) => award.id),
      ...(target.data ? [target.data.id] : []),
    ]);
    let candidates = window.buildPeriodBallotCandidates(
      sourceAwards.map((award) => ({
        ...award,
        personal_nominations: rows.filter(
          (row) => row.personal_award_id === award.id,
        ),
      })),
    );
    assertOwner(ownerId);
    return {
      ...context,
      ownerId,
      candidates,
      personalAwardId: target.data?.id || null,
      reviews: target.data?.category_reviews || {},
      nominations: rows.filter(
        (row) => row.personal_award_id === target.data?.id,
      ),
    };
  };

  /** Refreshes only the current period's saved nominations and category reviews. @param {PeriodBallotSession} session Owner-bound period session. @returns {Promise<Object>} Current progress. */
  window.refreshSupabasePeriodBallot = async function (session) {
    let { client, ownerId } = await ready(session);
    let result = await client
      .from("personal_awards")
      .select("id, category_reviews")
      .eq("scope_type", session.scopeType)
      .eq("scope", session.key)
      .maybeSingle();
    if (result.error) throw result.error;
    let nominations = result.data
      ? await nominationsFor(client, [result.data.id])
      : [];
    assertOwner(ownerId);
    session.personalAwardId = result.data?.id || null;
    session.reviews = result.data?.category_reviews || {};
    session.nominations = nominations;
    return window.periodBallotProgress(session);
  };

  /** Patches category completion statuses for a broader personal ceremony. @param {PeriodBallotSession} session Period session. @param {Record<string, string|null>} reviews Category status patch; null reopens a category. @returns {Promise<void>} Resolves after persistence. */
  window.setSupabasePeriodAwardReviews = async function (session, reviews) {
    let { client, ownerId } = await ready(session);
    let { error } = await client.rpc("set_period_award_reviews", {
      p_scope: session.key,
      p_scope_type: session.scopeType,
      p_reviews: reviews,
    });
    if (error) throw error;
    assertOwner(ownerId);
    window.invalidateCachedSupabaseHydrationSource?.();
  };
})();
