/**
 * @file Renders the live published Community directory and its read-only,
 * live-fetched archive comparison and joint-ceremony views. Every view -
 * directory, compare, and ceremony - reads straight from Supabase through
 * the isolated anonymous public reader (issue #483), so results always
 * reflect each archive's current public data rather than a fixed revision.
 *
 * "Hold a joint ceremony" first lands on a spoiler-free picker
 * (renderCeremonyPicker) listing every year, decade, century, and
 * all-time bracket with ballots from at least two selected archives as
 * plain pill links - scope keys only, never a result. Choosing one drops
 * straight into that period's staged reveal (renderCeremony), matching
 * presentation.html's own "Run ceremony" presentation mode rather than an
 * always-revealed board first (issue #584).
 *
 * The staged reveal shows one row per participating archive with that
 * archive's own nominees, listed alphabetically by title (not that
 * archive's own placement order, which would leak its ranking
 * pre-reveal). Reveal ranking sorts each row into that archive's own
 * placement order in place (the same --ceremony-placement/order mechanic
 * presentation.js's single-archive ceremony uses for one shared list,
 * just applied independently per row here) and reveals a "Consensus"
 * section underneath with the cross-archive result - an additional
 * section, not a replacement (issue #493). Consensus only ever lists
 * true agreements (nominated by more than one selected archive) - a
 * candidate exactly one archive happened to rank still counts toward
 * that archive's own row above, but isn't a shared outcome, so it's
 * left out of the Consensus section even though the full ranking still
 * carries it. A by-person stage nominee
 * renders as the same grid film card used elsewhere in the app
 * (films.html, person.html - `window.renderFilmPoster(film, "card")`),
 * while the revealed consensus rows keep the fixed-width "winner" poster
 * (matching the site's other single-film-spotlight usage), or a
 * recipient's portrait wherever a nomination actually credits someone
 * with a real `person_id` (issue #491). A nominee's year label is
 * omitted for a "years" ceremony (redundant - the page's own heading
 * already states it) but kept for decade/century/all-time ceremonies,
 * since those span several different years. Two archives' by-person rows
 * sit side by side as their own bordered box (see .ceremony-stage-person-row
 * in app.css), each on a fixed 5-column nominee grid - paired together
 * that lines up ten posters across the full row, so a 5-nominee category
 * fills one row per archive and a 10-nominee category needs two.
 */

(async function () {
  let escape = window.pageEscape;
  let container = document.getElementById("communityPage");
  let finishRender = window.startOskarsPerformance?.("community:render");

  function formatNumber(value) {
    return Number(value || 0).toLocaleString(window.oskarsLocale?.());
  }

  function safePosterUrl(value) {
    let url = String(value || "").trim();
    return /^https?:\/\//.test(url) ? url : "";
  }

  function sourceHtml(profiles) {
    return `<details class="community-sources"><summary>Source archives</summary><ul>${profiles
      .map(
        (profile) => `<li><strong>${escape(profile.ownerName)}</strong></li>`,
      )
      .join(
        "",
      )}</ul><p>These are live reads of each archive's current public data, not a fixed snapshot — results can change if an archive is updated later. Nothing is saved back to an archive.</p></details>`;
  }

  function isTransientFetchFailure(result) {
    let text = String(result?.detail || result?.error || "").toLowerCase();
    return (
      text.includes("timeout") ||
      text.includes("canceling statement") ||
      text.includes("pool") ||
      text.includes("network")
    );
  }

  async function fetchOneProfileWithRetry(slug) {
    let delays = [0, 700, 1600];
    let lastResult = null;
    for (let attempt = 0; attempt < delays.length; attempt++) {
      if (delays[attempt] > 0) {
        await new Promise((resolve) => setTimeout(resolve, delays[attempt]));
      }
      let result = await window.fetchSupabasePublicProfileProjection(slug);
      if (result.ok) {
        return { slug, ownerName: result.ownerName, data: result.data };
      }
      lastResult = result;
      if (!isTransientFetchFailure(result)) break;
    }
    throw new Error(
      `${slug}'s archive could not be loaded (${lastResult?.detail || lastResult?.error || "unknown error"}).`,
    );
  }

  async function fetchSelectedProfiles(slugs, onProgress) {
    let unique = [...new Set(slugs.filter(Boolean))];
    if (unique.length < 2)
      throw new Error("Select at least two published archives.");
    // Limit concurrency to 2 profiles at a time so loading 8 archives doesn't
    // stampede Supabase's statement_timeout with ~50 parallel queries.
    let results = new Array(unique.length);
    let nextIndex = 0;
    let completed = 0;
    let workerCount = Math.min(2, unique.length);
    async function worker() {
      while (nextIndex < unique.length) {
        let idx = nextIndex++;
        results[idx] = await fetchOneProfileWithRetry(unique[idx]);
        completed += 1;
        onProgress?.(completed, unique.length);
      }
    }
    await Promise.all(Array.from({ length: workerCount }, () => worker()));
    return results;
  }

  function posterDeckHtml(profile) {
    let posters = (profile.posters || []).map(safePosterUrl).filter(Boolean);
    if (!posters.length)
      return `<div class="community-card-monogram" aria-hidden="true">${escape(
        profile.ownerName.slice(0, 1).toUpperCase(),
      )}</div>`;
    return `<div class="community-card-posters" aria-hidden="true">${posters
      .map(
        (url) =>
          `<img src="${escape(url)}" alt="" loading="lazy" decoding="async">`,
      )
      .join("")}</div>`;
  }

  let directoryFilter = "all"; // 'all' | 'friends'
  let viewerFollowingSet = new Set();
  let viewerFriendSet = new Set();

  function renderDirectory(index) {
    let allProfiles = index.profiles || [];
    let profiles =
      directoryFilter === "friends"
        ? allProfiles.filter(
            (p) =>
              viewerFollowingSet.has(p.slug) ||
              (p.id && viewerFollowingSet.has(p.id)),
          )
        : allProfiles;

    container.innerHTML = `<header class="community-hero">
      <p class="eyebrow">Published archives</p>
      <h1>Community</h1>
      <p>Visit another member’s profile, or select several perspectives to compare tastes and hold a joint ceremony.</p>
    </header>
    ${
      allProfiles.length && viewerFollowingSet.size > 0
        ? `<div class="community-filter-bar" style="margin-bottom: 20px; display: flex; gap: 8px;">
            <button type="button" class="${directoryFilter === "all" ? "button-primary" : "button-secondary"}" data-community-filter="all">All (${allProfiles.length})</button>
            <button type="button" class="${directoryFilter === "friends" ? "button-primary" : "button-secondary"}" data-community-filter="friends">Following &amp; Friends (${
              allProfiles.filter(
                (p) =>
                  viewerFollowingSet.has(p.slug) ||
                  (p.id && viewerFollowingSet.has(p.id)),
              ).length
            })</button>
          </div>`
        : ""
    }
    ${
      profiles.length
        ? `<form id="communitySelection"><div class="community-grid">${profiles
            .map((profile) => {
              let isFollowing =
                viewerFollowingSet.has(profile.slug) ||
                (profile.id && viewerFollowingSet.has(profile.id));
              let isMutual =
                viewerFriendSet.has(profile.slug) ||
                (profile.id && viewerFriendSet.has(profile.id));
              return `<article class="community-card">
                ${posterDeckHtml(profile)}
                <div class="community-card-copy">
                  <div style="display: flex; justify-content: space-between; align-items: flex-start; gap: 8px;">
                    <label class="community-select"><input type="checkbox" name="profile" value="${escape(profile.slug)}"> Select</label>
                    ${
                      window.followSupabaseUser
                        ? `<button type="button" class="${isFollowing ? "button-secondary" : "button-primary"}" data-community-follow-slug="${escape(profile.slug)}" data-community-follow-id="${escape(profile.id || "")}" style="font-size: 0.75rem; padding: 2px 8px;">
                            ${
                              isFollowing
                                ? isMutual
                                  ? "✓ Friends"
                                  : "✓ Following"
                                : "+ Follow"
                            }
                          </button>`
                        : ""
                    }
                  </div>
                  <h2>${escape(profile.ownerName)}</h2>
                  <p class="community-card-stats"><span><b>${formatNumber(profile.summary.filmCount)}</b> films</span><span><b>${formatNumber(profile.summary.ratedCount)}</b> rated</span><span><b>${formatNumber(profile.summary.winnerCount)}</b> winners</span></p>
                  <a class="button-link" href="user.html?u=${encodeURIComponent(profile.slug)}">View profile</a>
                </div>
              </article>`;
            })
            .join("")}</div>
          <div class="community-actions">
            <p id="communitySelectionStatus">Select at least two archives.</p>
            <button type="button" data-community-view="compare" disabled>Compare archives</button>
            <button type="button" data-community-view="ceremonyPicker" disabled>Hold a joint ceremony</button>
            <button type="button" class="button-primary" data-community-view="ceremonyShow" disabled>Generate joint ceremony</button>
          </div></form>`
        : `<div class="detail-empty"><h2>0 profiles</h2><p>${directoryFilter === "friends" ? "No profiles found among your friends." : "Published profiles will appear here when someone chooses to share one."}</p></div>`
    }`;
    let form = document.getElementById("communitySelection");
    if (form) {
      let update = () => {
        let count = form.querySelectorAll(
          'input[name="profile"]:checked',
        ).length;
        form.querySelectorAll("[data-community-view]").forEach((button) => {
          button.disabled = count < 2;
        });
        document.getElementById("communitySelectionStatus").textContent =
          count < 2
            ? "Select at least two archives."
            : `${count} archives selected.`;
      };
      form.addEventListener("change", update);
      form.addEventListener("click", (event) => {
        let button = event.target.closest("[data-community-view]");
        if (!button || button.disabled) return;
        let selected = Array.from(
          form.querySelectorAll('input[name="profile"]:checked'),
        ).map((input) => input.value);
        let params = new URLSearchParams({
          view: button.dataset.communityView,
          profiles: selected.join(","),
        });
        window.location.href = `community.html?${params}`;
      });
    }

    container.querySelectorAll("[data-community-filter]").forEach((btn) => {
      btn.addEventListener("click", (e) => {
        directoryFilter = e.currentTarget.dataset.communityFilter;
        renderDirectory(index);
      });
    });

    container
      .querySelectorAll("[data-community-follow-slug]")
      .forEach((button) => {
        button.addEventListener("click", async (e) => {
          e.preventDefault();
          e.stopPropagation();
          let slug = button.dataset.communityFollowSlug;
          let id = button.dataset.communityFollowId;
          button.disabled = true;
          try {
            let isFollowing =
              viewerFollowingSet.has(slug) ||
              (id && viewerFollowingSet.has(id));
            if (isFollowing) {
              await window.unfollowSupabaseUser?.(id || slug);
              viewerFollowingSet.delete(slug);
              if (id) viewerFollowingSet.delete(id);
              viewerFriendSet.delete(slug);
              if (id) viewerFriendSet.delete(id);
            } else {
              await window.followSupabaseUser?.(id || slug);
              viewerFollowingSet.add(slug);
              if (id) viewerFollowingSet.add(id);
              if (window.checkSupabaseFollowing) {
                let res = await window.checkSupabaseFollowing(slug);
                if (res.isMutualFriend) {
                  viewerFriendSet.add(slug);
                  if (id) viewerFriendSet.add(id);
                }
              }
            }
            renderDirectory(index);
          } catch (err) {
            button.disabled = false;
            window.showOskarsToast?.(err.message || String(err));
          }
        });
      });
  }

  function ratingListHtml(row) {
    return row.ratings
      .map(
        (rating) =>
          `<span><strong>${escape(rating.ownerName)}</strong> ${escape(rating.value.toFixed(1))} ★</span>`,
      )
      .join("");
  }

  function comparisonRowsHtml(rows, emptyText) {
    if (!rows.length)
      return `<p class="community-empty-note">${escape(emptyText)}</p>`;
    return `<div class="community-result-list">${rows
      .slice(0, 20)
      .map(
        (row) => `<article>
          ${safePosterUrl(row.film.poster?.url) ? `<img src="${escape(safePosterUrl(row.film.poster.url))}" alt="" loading="lazy" decoding="async">` : ""}
          <div><h3>${escape(row.film.title)}</h3><p>${escape(row.film.year)}</p><div class="community-rating-row">${ratingListHtml(row)}</div></div>
        </article>`,
      )
      .join("")}</div>`;
  }

  function renderComparison(profiles) {
    let comparison = window.buildCommunityComparison(profiles);
    container.innerHTML = `<header class="community-hero">
      <p class="eyebrow">Community comparison</p>
      <h1>${profiles.map((profile) => escape(profile.ownerName)).join(" & ")}</h1>
      <p>A read-only, live comparison of ${profiles.length} public archives.</p>
      <a href="community.html">Choose different archives</a>
    </header>
    <section class="community-overview">
      <div><b>${formatNumber(comparison.unionFilmCount)}</b><span>films across the group</span></div>
      <div><b>${formatNumber(comparison.sharedByAllCount)}</b><span>watched by everyone</span></div>
      <div><b>${formatNumber(comparison.agreements.length)}</b><span>close rating matches</span></div>
      <div><b>${formatNumber(comparison.disagreements.length)}</b><span>big rating splits</span></div>
    </section>
    <section class="community-results"><h2>Shared favourites</h2><p>Films rated within half a star across at least two archives, highest group average first.</p>${comparisonRowsHtml(comparison.agreements, "No close rating matches were found.")}</section>
    <section class="community-results"><h2>Beautiful disagreements</h2><p>Films whose published ratings differ by at least one and a half stars.</p>${comparisonRowsHtml(comparison.disagreements, "No large rating differences were found.")}</section>
    <section class="community-results"><h2>Shared shelf</h2><p>Films appearing in two or more selected archives.</p>${comparisonRowsHtml(comparison.overlapRows, "These archives do not currently overlap.")}</section>
    ${sourceHtml(profiles)}`;
  }

  function placementBadge(placement) {
    return ["🏆", "🥈", "🥉"][placement - 1] || `#${placement}`;
  }

  // A candidate more than one selected archive nominated in this category -
  // the "agreement" the owner asked the reveal to highlight, distinct from
  // "consensus winner" (which a single archive's unanimous pick can also be).
  function isAgreement(candidate) {
    return candidate.support.length > 1;
  }

  function supportListHtml(candidate) {
    let entries = [...candidate.support].sort(
      (left, right) => left.placement - right.placement,
    );
    return `<ul class="community-ceremony-support">${entries
      .map(
        (entry) =>
          `<li><strong>${escape(entry.ownerName)}</strong> ${escape(placementBadge(entry.placement))}</li>`,
      )
      .join("")}</ul>`;
  }

  function agreementBadgeHtml(candidate) {
    return isAgreement(candidate)
      ? `<span class="community-ceremony-agreement-badge">🤝 Nominated by ${candidate.support.length} archives</span>`
      : "";
  }

  // A category-appropriate portrait beats a poster when the nomination
  // actually credits someone (Best Director, Best Lead Actor, ...) - a
  // poster still carries no information about who's up for the award in
  // those categories. Falls through to the film's poster, then a plain
  // monogram, exactly like the directory cards already do for a profile
  // with no posters at all.
  function candidateRecipientPortrait(nominee, portraitByPersonId) {
    for (let recipient of nominee.recipients || []) {
      let lowerName = String(recipient.name || "")
        .trim()
        .toLowerCase();
      let normName = window.normalizePersonName?.(recipient.name) || "";
      let url =
        portraitByPersonId[recipient.personId] ||
        (lowerName && portraitByPersonId[lowerName]) ||
        (normName && portraitByPersonId[normName]);
      if (url) return { url, name: recipient.name };
    }
    return null;
  }

  function candidateVisualHtml(
    nominee,
    portraitByPersonId,
    variant = "winner",
  ) {
    let portrait = candidateRecipientPortrait(nominee, portraitByPersonId);
    if (portrait)
      return `<figure class="film-poster film-poster--${escape(variant)}"><img src="${escape(portrait.url)}" alt="${escape(`Portrait of ${portrait.name}`)}" loading="lazy" decoding="async"></figure>`;
    let posterHtml = window.renderFilmPoster?.(nominee.film, variant);
    if (posterHtml) return posterHtml;
    return `<div class="film-poster film-poster--${escape(variant)} community-visual-monogram" aria-hidden="true">${escape(String(nominee.film?.title || "?").charAt(0))}</div>`;
  }

  function recipientCreditHtml(nominee) {
    let names = (nominee.recipients || []).map((recipient) => recipient.name);
    return names.length
      ? `<small class="ceremony-recipient-credit">${escape(names.join(", "))}</small>`
      : "";
  }

  // A year-ceremony's every nominee necessarily shares the ceremony's own
  // year (already stated in the page's own <h1>), so repeating it on
  // every card is noise - omitted only for "years" ceremonies. A future
  // decade/century/all-time ceremony can span several different years,
  // where the label becomes meaningful again (issue #493).
  function consensusMetaHtml(candidate, periodType) {
    let yearPrefix =
      periodType === "years" ? "" : `${escape(candidate.film.year)} · `;
    return `<small>${yearPrefix}${(candidate.score * 100).toFixed(0)}% consensus score · ${candidate.firstPlaceVotes} first-place vote${candidate.firstPlaceVotes === 1 ? "" : "s"}</small>`;
  }

  // One row per archive with that archive's own nominees, in alphabetical
  // (title) order - not that archive's own placement order, which would
  // leak that person's ranking before "Reveal ranking" is used. On reveal
  // each row sorts into that person's own placement via the same
  // --ceremony-placement/order mechanic presentation.js's single-archive
  // ceremony already uses for one shared list, just applied independently
  // per row here (issue #493). Nominees render as the same grid film-card
  // style used elsewhere (films.html, person.html) rather than a bespoke
  // small layout.
  function personRowHtml(personEntry, portraitByPersonId, periodType) {
    let items = personEntry.entries
      .map(
        (
          entry,
        ) => `<li class="ceremony-stage-nominee film-card${entry.placement === 1 ? " ceremony-stage-nominee--winner" : ""}" style="--ceremony-placement:${entry.placement}">
          ${candidateVisualHtml(entry, portraitByPersonId, "card")}
          <div class="film-title">
            <i class="ceremony-placement" aria-label="${escape(`Placement ${entry.placement}`)}">${escape(placementBadge(entry.placement))}</i>
            <b>${escape(entry.film.title)}</b>
            ${periodType === "years" ? "" : `<span class="film-year">(${escape(entry.film.year)})</span>`}
          </div>
          ${recipientCreditHtml(entry)}
        </li>`,
      )
      .join("");
    return `<div class="ceremony-stage-person-row">
      <h4 class="ceremony-stage-person-name">${escape(personEntry.ownerName)}</h4>
      <ul class="ceremony-stage-nominees">${items}</ul>
    </div>`;
  }

  // The cross-archive consensus, one row per position - support (who
  // nominated this and at what placement) and the agreement badge give
  // away the joint outcome, so this whole block stays hidden behind
  // .ceremony-revealed-only until Reveal ranking. Unlike the original
  // #491 design, this no longer replaces the by-person rows above - it
  // appears as an additional section underneath them once both are
  // visible (issue #493). Only true agreements (isAgreement, nominated
  // by more than one selected archive) qualify as "consensus" - a
  // candidate only one archive happened to nominate isn't a shared
  // outcome, so it's excluded here even though it still ranked.
  function positionRowHtml(
    candidate,
    position,
    portraitByPersonId,
    periodType,
  ) {
    return `<div class="ceremony-stage-position-row${position === 1 ? " ceremony-stage-position-row--winner" : ""}">
      <span class="ceremony-stage-position-badge">${escape(placementBadge(position))}</span>
      ${candidateVisualHtml(candidate, portraitByPersonId)}
      <div class="ceremony-stage-position-body">
        <b>${escape(candidate.film.title)}</b>
        ${consensusMetaHtml(candidate, periodType)}
        ${recipientCreditHtml(candidate)}
        ${supportListHtml(candidate)}
        ${agreementBadgeHtml(candidate)}
      </div>
    </div>`;
  }

  function ceremonyStageSlideHtml(
    category,
    index,
    total,
    portraitByPersonId,
    periodType,
  ) {
    let byPersonHtml = category.byPerson
      .map((personEntry) =>
        personRowHtml(personEntry, portraitByPersonId, periodType),
      )
      .join("");
    let consensusCandidates = category.ranking.filter(isAgreement);
    let byPositionHtml = consensusCandidates.length
      ? consensusCandidates
          .map((candidate, position) =>
            positionRowHtml(
              candidate,
              position + 1,
              portraitByPersonId,
              periodType,
            ),
          )
          .join("")
      : `<p class="ceremony-stage-empty">No film was nominated by more than one archive in this category.</p>`;
    return `<div class="ceremony-stage-slide" data-ceremony-slide="${index}" data-has-ranking="true"${index === 0 ? "" : " hidden"}>
      <div class="ceremony-stage-progress">Category ${index + 1} of ${total}</div>
      <h3 class="ceremony-stage-category">${escape(category.category)}</h3>
      <div class="ceremony-stage-by-person">${byPersonHtml}</div>
      <h4 class="ceremony-stage-consensus-heading ceremony-revealed-only">Consensus</h4>
      <div class="ceremony-stage-by-position ceremony-revealed-only">${byPositionHtml}</div>
    </div>`;
  }

  // Drives the ceremony's staged reveal exactly like presentation.html's
  // own ceremony run mode (issue #58) - Reveal ranking/Previous/Next
  // category buttons, plus the same Right=reveal-then-advance,
  // Left=step-back, Escape=exit keyboard shortcuts - so a joint ceremony
  // feels like the familiar single-archive presentation instead of a
  // second, unrelated implementation. Unlike presentation.html, there is
  // no separate always-revealed board to toggle back to: a joint
  // ceremony's picker (renderCeremonyPicker) is the spoiler-free landing
  // point, and choosing a period there drops straight into this run
  // (issue #584) - "Exit ceremony" and Escape both return to the picker.
  function wireCeremonyRun(scope, pickerUrl) {
    let stage = scope.querySelector("[data-ceremony-stage]");
    let slides = stage
      ? [...stage.querySelectorAll("[data-ceremony-slide]")]
      : [];
    let revealButton = stage?.querySelector("[data-ceremony-reveal]");
    let nextButton = stage?.querySelector("[data-ceremony-next]");
    let prevButton = stage?.querySelector("[data-ceremony-prev]");
    let index = 0;

    function show(newIndex) {
      index = Math.max(0, Math.min(newIndex, slides.length - 1));
      slides.forEach((slide, slideIndex) => {
        slide.hidden = slideIndex !== index;
      });
      let revealed = slides[index]?.classList.contains("ceremony-revealed");
      if (revealButton) revealButton.disabled = Boolean(revealed);
      if (prevButton) prevButton.disabled = index === 0;
      if (nextButton) nextButton.disabled = index === slides.length - 1;
    }
    function reveal() {
      slides[index]?.classList.add("ceremony-revealed");
      if (revealButton) revealButton.disabled = true;
    }
    revealButton?.addEventListener("click", reveal);
    nextButton?.addEventListener("click", () => show(index + 1));
    prevButton?.addEventListener("click", () => show(index - 1));
    show(0);

    function handleKeydown(event) {
      if (!stage || stage.hidden) return;
      if (document.querySelector?.("dialog[open]")) return;
      let target = event.target;
      if (target?.closest?.("input, textarea, select, [contenteditable]")) {
        return;
      }
      if (
        (event.key === " " || event.key === "Enter") &&
        target?.closest?.("button, a")
      ) {
        return;
      }
      if (
        event.key === "ArrowRight" ||
        event.key === " " ||
        event.key === "Enter"
      ) {
        event.preventDefault?.();
        let slide = slides[index];
        if (slide && !slide.classList.contains("ceremony-revealed")) reveal();
        else show(index + 1);
      } else if (event.key === "ArrowLeft") {
        event.preventDefault?.();
        show(index - 1);
      } else if (event.key === "Escape") {
        event.preventDefault?.();
        window.removeEventListener("keydown", handleKeydown);
        window.location.href = pickerUrl;
      }
    }
    window.addEventListener("keydown", handleKeydown);
  }

  let COMMUNITY_PERIOD_GROUP_HEADINGS = {
    years: "Years",
    decades: "Decades",
    centuries: "Centuries",
    allTime: "All-time",
  };

  function communityPeriodDisplayLabel(periodType, periodKey) {
    return periodType === "allTime" ? "All-time" : periodKey;
  }

  function ceremonyPickerUrl(slugs) {
    let params = new URLSearchParams({
      view: "ceremonyPicker",
      profiles: slugs.join(","),
    });
    return `community.html?${params}`;
  }

  function ceremonyShowUrl(slugs, periodType, periodKey) {
    let params = new URLSearchParams({
      view: "ceremonyShow",
      profiles: slugs.join(","),
    });
    if (periodType) params.set("periodType", periodType);
    if (periodKey) params.set("periodKey", periodKey);
    return `community.html?${params}`;
  }

  function ceremonyRunUrl(slugs, periodType, periodKey) {
    let params = new URLSearchParams({
      view: "ceremony",
      profiles: slugs.join(","),
      periodType,
      periodKey,
    });
    return `community.html?${params}`;
  }

  // The spoiler-free landing page for "Hold a joint ceremony" (issue
  // #584): every year, decade, century, and all-time bracket with
  // ballots from at least two selected archives, as plain pill links -
  // scope keys only, never a result, so choosing one is safe before
  // seeing anything about its outcome. Each pill jumps straight into
  // that period's ceremony run (renderCeremony), skipping the old
  // always-revealed board entirely.
  function renderCeremonyPicker(profiles, slugs) {
    let groups = window.buildCommunityAvailablePeriods(profiles);
    container.innerHTML = `<header class="community-hero community-ceremony-hero">
      <p class="eyebrow">Joint ceremony</p>
      <h1>Choose a ceremony</h1>
      <p>${
        groups.length
          ? "Every year, decade, century, and all-time bracket with ballots from at least two selected archives - pick one to run its ceremony. This page reveals nothing about any result."
          : "No year, decade, century, or all-time bracket has published ballots from at least two selected archives yet."
      }</p>
      <div class="community-hero-links">
        <a href="community.html">Choose different archives</a>
        ${groups.length ? `<a class="button-link" href="${escape(ceremonyShowUrl(slugs))}">Generate full slideshow instead</a>` : ""}
      </div>
    </header>
    ${groups
      .map(
        (group) => `<section class="community-period-group">
          <h2>${escape(COMMUNITY_PERIOD_GROUP_HEADINGS[group.periodType] || group.periodType)}</h2>
          <div class="community-period-pills">${group.periodKeys
            .map(
              (key) =>
                `<a class="community-period-pill" href="${escape(ceremonyRunUrl(slugs, group.periodType, key))}">${escape(communityPeriodDisplayLabel(group.periodType, key))}</a>`,
            )
            .join("")}</div>
        </section>`,
      )
      .join("")}
    ${sourceHtml(profiles)}`;
  }

  function ceremonyRecipientLookupInputs(ceremony) {
    let ids = new Set();
    let names = new Set();
    function collect(recipients) {
      (recipients || []).forEach((recipient) => {
        if (recipient.personId) ids.add(recipient.personId);
        if (recipient.name) names.add(recipient.name);
      });
    }
    ceremony.categories.forEach((category) => {
      category.ranking.forEach((candidate) => collect(candidate.recipients));
      (category.byPerson || []).forEach((person) =>
        (person.entries || []).forEach((entry) => collect(entry.recipients)),
      );
      (category.ampasBenchmark?.nominees || []).forEach((nom) =>
        collect(nom.recipients),
      );
    });
    return { ids: [...ids], names: [...names] };
  }

  // Lands straight in the staged reveal - matching presentation.html's own
  // "Run ceremony" presentation mode - instead of an always-revealed board
  // first, since the spoiler-free picker (renderCeremonyPicker) is now the
  // only place a period gets chosen (issue #584).
  async function renderCeremony(profiles, slugs) {
    let params = new URLSearchParams(window.location.search);
    let periodType =
      window.normalizeAwardPeriodType(params.get("periodType")) || "years";
    let requestedKey = params.get("periodKey") || "";
    let ceremony = window.buildCommunityCeremony(
      profiles,
      periodType,
      requestedKey,
    );
    let pickerUrl = ceremonyPickerUrl(slugs);
    if (!ceremony.categories.length) {
      container.innerHTML = `${window.renderBreadcrumbs(
        [{ href: pickerUrl, label: "Community Awards" }],
        { escape },
      )}
      <header class="community-hero community-ceremony-hero">
        <h1>No shared ceremony yet</h1>
        <p>${escape(ceremony.reason)}</p>
      </header>`;
      return;
    }
    let portraitByPersonId = {};
    try {
      let lookup = ceremonyRecipientLookupInputs(ceremony);
      portraitByPersonId =
        (await window.fetchCommunityPortraits?.(lookup.ids, lookup.names)) ||
        {};
    } catch (err) {
      console.warn("Community ceremony portraits:", err);
    }
    container.innerHTML = `${window.renderBreadcrumbs(
      [
        { href: pickerUrl, label: "Community Awards" },
        {
          label: communityPeriodDisplayLabel(
            ceremony.periodType,
            ceremony.periodKey,
          ),
        },
      ],
      { escape },
    )}
    <header class="community-hero community-ceremony-hero">
      <h1>${escape(communityPeriodDisplayLabel(ceremony.periodType, ceremony.periodKey))} Community Awards</h1>
    </header>
    <div class="ceremony-stage ceremony-stage--immersive" data-ceremony-stage>
      ${ceremony.categories.map((category, index) => ceremonyStageSlideHtml(category, index, ceremony.categories.length, portraitByPersonId, ceremony.periodType)).join("")}
      <div class="ceremony-stage-controls">
        <button type="button" data-ceremony-prev>Previous category</button>
        <button type="button" data-ceremony-reveal>Reveal ranking</button>
        <button type="button" data-ceremony-next>Next category</button>
        <a class="button-link" href="${escape(pickerUrl)}">Exit ceremony</a>
      </div>
    </div>`;
    wireCeremonyRun(container, pickerUrl);
  }

  function ensureGalaFontsLoaded() {
    if (document.getElementById("oskars-gala-fonts")) return;
    let link = document.createElement("link");
    link.id = "oskars-gala-fonts";
    link.rel = "stylesheet";
    link.href =
      "https://fonts.googleapis.com/css2?family=Cinzel:wght@500;600;700&family=Cormorant+Garamond:ital,wght@0,500;0,600;1,500&family=Plus+Jakarta+Sans:wght@400;500;600;700&display=swap";
    document.head?.appendChild(link);
  }

  // Poster-first visual for the joint ceremony slideshow: shows the film
  // poster on the front, and flips to the credited recipient's portrait on
  // hover or click whenever both images exist.
  function candidateShowVisualHtml(
    nominee,
    portraitByPersonId,
    variant = "card",
  ) {
    let poster = window.normalizePosterRecord?.(nominee.film?.poster);
    let portrait = candidateRecipientPortrait(nominee, portraitByPersonId);
    let filmTitle = nominee.film?.title || "";
    if (poster?.url && portrait?.url && window.renderMediaFlipCard) {
      return window.renderMediaFlipCard({
        front: {
          url: poster.url,
          alt: filmTitle ? `Poster for ${filmTitle}` : "Film poster",
        },
        back: {
          url: portrait.url,
          alt: `Portrait of ${portrait.name}`,
        },
        variant,
        trigger: "hover",
        flipLabel: `Show portrait of ${portrait.name}`,
        unflipLabel: filmTitle
          ? `Show poster for ${filmTitle}`
          : "Show film poster",
      });
    }
    let posterHtml = window.renderFilmPoster?.(nominee.film, variant);
    if (posterHtml) return posterHtml;
    if (portrait?.url) {
      return `<figure class="film-poster film-poster--${escape(variant)}"><img src="${escape(portrait.url)}" alt="${escape(`Portrait of ${portrait.name}`)}" loading="lazy" decoding="async"></figure>`;
    }
    return `<div class="film-poster film-poster--${escape(variant)} community-visual-monogram" aria-hidden="true">${escape(String(filmTitle || "?").charAt(0))}</div>`;
  }

  function showPositionRowHtml(
    candidate,
    position,
    portraitByPersonId,
    periodType,
  ) {
    return `<div class="ceremony-stage-position-row${position === 1 ? " ceremony-stage-position-row--winner" : ""}">
      <span class="ceremony-stage-position-badge">${escape(placementBadge(position))}</span>
      ${candidateShowVisualHtml(candidate, portraitByPersonId, "winner")}
      <div class="ceremony-stage-position-body">
        <b>${escape(candidate.film.title)}</b>
        ${consensusMetaHtml(candidate, periodType)}
        ${recipientCreditHtml(candidate)}
        ${supportListHtml(candidate)}
        ${agreementBadgeHtml(candidate)}
      </div>
    </div>`;
  }

  function showSlideLabel(slide) {
    if (slide.type === "opening") return "Opening";
    if (slide.type === "warmupStats") return "Warm-Up: The Room's Numbers";
    if (slide.type === "warmupSplits") return "Warm-Up: Splits & Blind Spots";
    if (slide.type === "intermission") return "Halftime & Guess Who?";
    if (slide.type === "finaleSuperlatives") return "Finale: Superlatives";
    if (slide.type === "finaleBoard") return "Finale: Winners Board";
    if (slide.type === "category") return slide.category;
    return "Slide";
  }

  function renderShowCalloutsHtml(slide) {
    let blocks = [];
    if (slide.ampasBenchmark) {
      let w = slide.ampasBenchmark.winner;
      let verdict = slide.ampasBenchmark.matched
        ? `🏛️ <strong>Oscars Approved!</strong> The room matched the Oscars’ winner${w ? ` (${escape(w.film.title)})` : ""}.`
        : `🏛️ <strong>Overturned Oscars!</strong> The Oscars awarded <strong>${escape(w?.film?.title || "—")}</strong>${w?.recipients?.length ? ` (${escape(w.recipients.map((r) => r.name).join(", "))})` : ""}.`;
      blocks.push(
        `<div class="show-callout show-callout--ampas${slide.ampasBenchmark.matched ? " show-callout--match" : ""}">${verdict}</div>`,
      );
    }
    if (slide.loneWolfWinners?.length) {
      blocks.push(
        `<div class="show-callout show-callout--wolf"><strong>🐺 Lone Wolf #1${slide.loneWolfWinners.length === 1 ? "" : "s"}:</strong> ${slide.loneWolfWinners
          .map(
            (lw) =>
              `<span><b>${escape(lw.ownerName)}</b> stood alone on <em>${escape(lw.film.title)}</em>${lw.ratingValue ? ` (${escape(lw.ratingValue.toFixed(1))}★)` : ""}</span>`,
          )
          .join(" · ")}</div>`,
      );
    }
    if (slide.bridesmaids?.length) {
      blocks.push(
        `<div class="show-callout show-callout--bridesmaid"><strong>💐 Always the Bridesmaid:</strong> ${slide.bridesmaids
          .map(
            (b) =>
              `<em>${escape(b.film.title)}</em> (nominated by ${b.support.length}, zero #1 votes)`,
          )
          .join(" · ")}</div>`,
      );
    }
    if (slide.pedigree?.length) {
      blocks.push(
        `<div class="show-callout show-callout--pedigree"><strong>⭐ Archive Pedigree:</strong> ${slide.pedigree
          .map(
            (p) =>
              `<em>${escape(p.filmTitle)}</em> (${escape(p.ownerName)}’s ${escape(p.label)})`,
          )
          .join(" · ")}</div>`,
      );
    }
    return blocks.length
      ? `<div class="show-callouts">${blocks.join("")}</div>`
      : "";
  }

  function renderShowLiveLeaderboardHtml(
    slide,
    revealedVoterCount,
    portraitByPersonId,
  ) {
    let revealedSlugs = new Set(
      slide.byPerson.slice(0, revealedVoterCount).map((p) => p.slug),
    );
    let rows = slide.ranking
      .map((cand) => {
        let activeSupport = cand.support.filter((s) =>
          revealedSlugs.has(s.slug),
        );
        let score = activeSupport.reduce(
          (sum, s) => sum + (s.scoreContribution || 0),
          0,
        );
        let firsts = activeSupport.filter((s) => s.placement === 1).length;
        return { cand, activeSupport, score, firsts };
      })
      .filter((row) => row.activeSupport.length > 0)
      .sort(
        (a, b) =>
          b.score - a.score ||
          b.firsts - a.firsts ||
          b.activeSupport.length - a.activeSupport.length ||
          a.cand.film.title.localeCompare(b.cand.film.title),
      );
    if (!rows.length) {
      let poolAlpha = [...slide.ranking].sort((a, b) =>
        a.film.title.localeCompare(b.film.title),
      );
      return `<p class="show-empty-board">Press <strong>Next reveal</strong> (or <code>→</code>) to hear from the first voter.</p>
        <div class="show-pool-grid">${poolAlpha
          .map(
            (c) => `<div class="show-pool-card">
              ${candidateShowVisualHtml(c, portraitByPersonId, "card")}
              <b>${escape(c.film.title)}</b>
              ${recipientCreditHtml(c)}
            </div>`,
          )
          .join("")}</div>`;
    }
    let maxScore = Math.max(0.01, rows[0].score);
    return `<ol class="show-leaderboard">${rows
      .slice(0, 8)
      .map((row, idx) => {
        let pct = Math.round(row.score * 100);
        let barPct = Math.max(6, Math.round((row.score / maxScore) * 100));
        let isLeader =
          idx === 0 && revealedVoterCount === slide.byPerson.length;
        return `<li class="show-leaderboard-row${isLeader ? " show-leaderboard-row--winner" : ""}">
          <span class="show-leaderboard-rank">${escape(placementBadge(idx + 1))}</span>
          <div class="show-leaderboard-thumb">${candidateShowVisualHtml(row.cand, portraitByPersonId, "winner")}</div>
          <div class="show-leaderboard-main">
            <div class="show-leaderboard-title">
              <strong>${escape(row.cand.film.title)}</strong>
              ${recipientCreditHtml(row.cand)}
              <span class="show-leaderboard-score">${pct}%</span>
            </div>
            <div class="show-leaderboard-bar"><span style="width:${barPct}%"></span></div>
            <div class="show-leaderboard-voters">${row.activeSupport
              .slice()
              .sort((a, b) => a.placement - b.placement)
              .map(
                (s) =>
                  `<span class="show-voter-chip${s.placement === 1 ? " show-voter-chip--first" : ""}">${escape(s.ownerName)} ${escape(placementBadge(s.placement))}</span>`,
              )
              .join("")}</div>
          </div>
        </li>`;
      })
      .join("")}</ol>`;
  }

  function optimalVoterCols(byPerson) {
    let n = byPerson.length;
    let maxEntries = Math.max(0, ...byPerson.map((p) => p.entries.length));
    let isLargeBallot = maxEntries > 5;
    if (n <= 2) return Math.max(1, n);
    if (n === 3) return 3;
    if (n === 4) return 2;
    if (n <= 6) return 3;
    if (n <= 8) return isLargeBallot ? 4 : 3;
    return 4;
  }

  function renderShowCompactPersonCard(person, revealed, portraitByPersonId) {
    let entries = revealed ? person.rankedEntries : person.entries;
    let alphaIndexByEntry = new Map(person.entries.map((e, i) => [e, i]));
    let winnerEntry = person.rankedEntries[0];
    let countLabel = `${entries.length} nom${entries.length === 1 ? "" : "s"}`;
    let winnerLabel = winnerEntry ? `🏆 ${winnerEntry.film.title}` : countLabel;
    return `<article class="show-compact-voter${person.isAcademy ? " show-compact-voter--ampas" : ""}${revealed ? " show-compact-voter--revealed" : ""}" data-voter-slug="${escape(person.slug)}">
      <header class="show-compact-voter-head">
        <h4>${person.isAcademy ? "🏛️ " : ""}${escape(person.ownerName)}</h4>
        <span class="${revealed && winnerEntry ? "show-compact-win-tag" : "show-compact-count"}" data-voter-tag data-count-label="${escape(countLabel)}" data-winner-label="${escape(winnerLabel)}">${escape(revealed && winnerEntry ? winnerLabel : countLabel)}</span>
      </header>
      <ul class="show-compact-poster-grid">${entries
        .map(
          (entry) =>
            `<li class="show-poster-card${revealed && entry.placement === 1 ? " is-winner" : ""}" data-flip-key="${escape(`${person.slug}::${entry.film.id || entry.film.title}::${entry.placement}`)}" data-placement="${entry.placement}" data-alpha-index="${alphaIndexByEntry.get(entry) ?? 0}">
              <div class="show-poster-card-media">
                ${candidateShowVisualHtml(entry, portraitByPersonId, "card")}
                <span class="show-poster-rank-badge${entry.placement === 1 ? " is-first" : ""}"${revealed ? "" : " hidden"}>${escape(placementBadge(entry.placement))}</span>
              </div>
              <div class="show-poster-card-meta">
                <b>${escape(entry.film.title)}</b>
                ${recipientCreditHtml(entry)}
              </div>
            </li>`,
        )
        .join("")}</ul>
    </article>`;
  }

  function renderShowSlideContent(deck, slide, step, portraitByPersonId) {
    let periodLabel = communityPeriodDisplayLabel(
      deck.periodType,
      deck.periodKey,
    );

    if (slide.type === "opening") {
      return `<section class="show-slide show-slide--opening">
        <p class="eyebrow">Joint Ceremony Slideshow</p>
        <h1 class="show-opening-title">${escape(periodLabel)} Joint Oskars</h1>
        <p class="show-opening-sub">${slide.categoryCount} categories · ${formatNumber(slide.uniqueFilmCount)} films across ${slide.participants.length} archives</p>
        <ul class="show-participant-pills">${slide.participants
          .map(
            (p) =>
              `<li class="${p.isAcademy ? "is-ampas" : ""}">${p.isAcademy ? "🏛️ " : ""}${escape(p.ownerName)}</li>`,
          )
          .join("")}</ul>
        <p class="show-opening-hint">Press <strong>Next →</strong> or <code>Space</code> to begin · Press <code>F</code> for Theater Mode</p>
      </section>`;
    }

    if (slide.type === "warmupStats") {
      let w = slide.warmup;
      let maxWatched = Math.max(1, ...w.memberStats.map((m) => m.watchedCount));
      return `<section class="show-slide show-slide--warmup">
        <p class="eyebrow">Act 1 · Warm-Up (Spoiler-Free)</p>
        <h2>The Room’s ${escape(periodLabel)} in Numbers</h2>
        <div class="show-stat-cards">
          <div><b>${formatNumber(w.uniqueFilmCount)}</b><span>unique ${escape(periodLabel)} films watched</span></div>
          <div><b>${formatNumber(w.sharedByAllCount)}</b><span>seen by everyone</span></div>
          <div><b>${formatNumber(w.totalHours)} hrs</b><span>combined runtime watched</span></div>
          ${w.mostRewatched ? `<div><b>${escape(w.mostRewatched.film.title)}</b><span>most rewatched (${w.mostRewatched.totalViews} total views)</span></div>` : ""}
          ${w.topCrammer ? `<div><b>${escape(w.topCrammer.ownerName)}</b><span>last-minute crammer (${w.topCrammer.count} watches since ${escape(w.topCrammer.since)})</span></div>` : ""}
        </div>
        <div class="show-bar-list">
          <h3>${escape(periodLabel)} Films Watched</h3>
          ${w.memberStats
            .map(
              (m) => `<div class="show-bar-row">
                <span class="show-bar-name">${escape(m.ownerName)}</span>
                <div class="show-bar-track"><span style="width:${Math.max(4, Math.round((m.watchedCount / maxWatched) * 100))}%"></span></div>
                <span class="show-bar-val">${m.watchedCount} films${m.avgRating ? ` · ${m.avgRating.toFixed(2)}★` : ""}</span>
              </div>`,
            )
            .join("")}
        </div>
      </section>`;
    }

    if (slide.type === "warmupSplits") {
      return `<section class="show-slide show-slide--splits">
        <p class="eyebrow">Act 1 · Warm-Up (Spoiler-Free)</p>
        <h2>${escape(periodLabel)} Rating Splits &amp; Blind Spots</h2>
        <div class="show-two-col">
          <div>
            <h3>🔥 Biggest Rating Splits</h3>
            ${
              slide.ratingSplits.length
                ? `<div class="show-split-list">${slide.ratingSplits
                    .map(
                      (row) => `<article class="show-split-card">
                        ${safePosterUrl(row.film.poster?.url) ? `<img src="${escape(safePosterUrl(row.film.poster.url))}" alt="" loading="lazy">` : ""}
                        <div>
                          <h4>${escape(row.film.title)} <span class="show-spread-pill">${row.spread.toFixed(1)}★ spread</span></h4>
                          <div class="show-voter-chips">${row.ratings
                            .map(
                              (r) =>
                                `<span class="show-voter-chip">${escape(r.ownerName)} ${r.value.toFixed(1)}★</span>`,
                            )
                            .join("")}</div>
                        </div>
                      </article>`,
                    )
                    .join("")}</div>`
                : `<p class="show-empty-board">No major rating splits found for ${escape(periodLabel)}.</p>`
            }
          </div>
          <div>
            <h3>👀 Watchlist Blind Spots</h3>
            ${
              slide.blindSpots.length
                ? `<ul class="show-blindspot-list">${slide.blindSpots
                    .map(
                      (b) =>
                        `<li><strong>${escape(b.ownerName)}</strong> still has <em>${escape(b.film.title)}</em> on their Watchlist${b.tier ? ` (Tier ${escape(b.tier)})` : ""} — nominated by ${b.nominatedBy} others!</li>`,
                    )
                    .join("")}</ul>`
                : `<p class="show-empty-board">No nominated watchlist blind spots detected.</p>`
            }
          </div>
        </div>
      </section>`;
    }

    if (slide.type === "intermission") {
      return `<section class="show-slide show-slide--intermission">
        <p class="eyebrow">Halftime Intermission · ${slide.completedCount} down, ${slide.remainingCount} to go</p>
        <h2>Scoreboard &amp; Guess Who?</h2>
        <div class="show-two-col">
          <div>
            <h3>🏆 Leading Films So Far</h3>
            ${
              slide.leaders.length
                ? `<ol class="show-halftime-leaders">${slide.leaders
                    .map(
                      (l, i) =>
                        `<li><span class="show-leaderboard-rank">${escape(placementBadge(i + 1))}</span><strong>${escape(l.film.title)}</strong><span>${l.wins} win${l.wins === 1 ? "" : "s"} (${escape(l.categories.join(", "))})</span></li>`,
                    )
                    .join("")}</ol>`
                : `<p class="show-empty-board">No consensus winners yet.</p>`
            }
          </div>
          <div>
            <h3>🕵️ Guess Who Nominated This?</h3>
            <p class="show-muted">Each film was nominated by <strong>only one</strong> person in the room. Press <strong>Next reveal</strong> to unmask them one by one.</p>
            ${
              slide.mysteries.length
                ? `<div class="show-mystery-list">${slide.mysteries
                    .map((m, idx) => {
                      let revealed = step > idx;
                      return `<article class="show-mystery-card${revealed ? " is-revealed" : ""}">
                        ${safePosterUrl(m.film.poster?.url) ? `<img src="${escape(safePosterUrl(m.film.poster.url))}" alt="" loading="lazy">` : ""}
                        <div>
                          <small>${escape(m.category)}</small>
                          <h4>${escape(m.film.title)}</h4>
                          <p class="show-mystery-answer">${
                            revealed
                              ? `<strong>${escape(m.ownerName)}</strong> (${escape(placementBadge(m.placement))}${m.ratingValue ? ` · ${m.ratingValue.toFixed(1)}★` : ""})`
                              : `<em>??? — Who stood alone?</em>`
                          }</p>
                        </div>
                      </article>`;
                    })
                    .join("")}</div>`
                : `<p class="show-empty-board">Everyone agreed too much — no solo picks yet!</p>`
            }
          </div>
        </div>
      </section>`;
    }

    if (slide.type === "finaleSuperlatives") {
      let f = slide.finale;
      return `<section class="show-slide show-slide--finale">
        <p class="eyebrow">Act 3 · Grand Finale</p>
        <h2>${escape(periodLabel)} Sweepers &amp; Superlatives</h2>
        <div class="show-finale-highlights">
          <div class="show-sweeper-box">
            <h3>🏆 Most Consensus Wins</h3>
            ${
              f.topSweepers.length
                ? `<ol class="show-halftime-leaders">${f.topSweepers
                    .map(
                      (s, i) =>
                        `<li><span class="show-leaderboard-rank">${escape(placementBadge(i + 1))}</span><strong>${escape(s.film.title)}</strong><span>${s.consensusWins} win${s.consensusWins === 1 ? "" : "s"} · ${s.firstPlaceVotes} #1 votes</span></li>`,
                    )
                    .join("")}</ol>`
                : `<p class="show-empty-board">No consensus winners recorded.</p>`
            }
            ${
              f.mostNominatedNoWin
                ? `<p class="show-nowin-note">💐 <strong>Most Nominated Without a Win:</strong> <em>${escape(f.mostNominatedNoWin.film.title)}</em> (${f.mostNominatedNoWin.totalNominations} total nominations)</p>`
                : ""
            }
            ${
              f.ampasSummary && f.ampasSummary.comparable > 0
                ? `<p class="show-ampas-note">🏛️ <strong>Room vs. Oscars:</strong> Matched on <strong>${f.ampasSummary.matched} / ${f.ampasSummary.comparable}</strong> categories (${Math.round((f.ampasSummary.matched / f.ampasSummary.comparable) * 100)}%)</p>`
                : ""
            }
          </div>
          <div class="show-superlatives-grid">
            ${f.superlatives
              .map(
                (sup) => `<article class="show-superlative-card">
                  <span class="show-superlative-icon">${sup.icon}</span>
                  <h4>${escape(sup.title)}</h4>
                  <strong>${escape(sup.winner)}</strong>
                  <p>${escape(sup.detail)}</p>
                </article>`,
              )
              .join("")}
          </div>
        </div>
      </section>`;
    }

    if (slide.type === "finaleBoard") {
      return `<section class="show-slide show-slide--board">
        <div class="show-board-head">
          <div>
            <p class="eyebrow">Act 3 · Keepsake</p>
            <h2>${escape(periodLabel)} Joint Oskars — Full Winners Board</h2>
          </div>
          <button type="button" class="button-secondary" data-show-print>Print / Save PDF</button>
        </div>
        <div class="show-winners-grid">
          ${slide.winners
            .map((row) => {
              let cw = row.consensusWinner;
              let aw = row.ampasWinner;
              return `<article class="show-winner-tile">
                <small class="show-winner-cat">${escape(row.category)}</small>
                <div class="show-winner-main">
                  ${cw ? candidateShowVisualHtml(cw, portraitByPersonId, "thumb") : ""}
                  <div>
                    <strong>🏆 ${escape(cw?.film?.title || "—")}</strong>
                    ${cw ? recipientCreditHtml(cw) : ""}
                    ${
                      slide.hasAcademy && aw
                        ? `<small class="show-winner-ampas">${row.matchedAmpas ? "🏛️ Matched Oscars" : `🏛️ Oscars: ${escape(aw.film.title)}`}</small>`
                        : ""
                    }
                  </div>
                </div>
              </article>`;
            })
            .join("")}
        </div>
      </section>`;
    }

    // Category slide — supports eurovision, countdown, and matrix reveal modes
    let teasersHtml = slide.teasers.length
      ? `<div class="show-teasers">${slide.teasers.map((t) => `<span class="show-teaser-pill show-teaser-pill--${escape(t.kind)}">${escape(t.label)}</span>`).join("")}</div>`
      : "";

    if (deck.revealMode === "eurovision") {
      let voterCount = slide.byPerson.length;
      let revealedVoters = Math.min(step, voterCount);
      let allRevealed =
        step > voterCount || (step === voterCount && !slide.ampasBenchmark);
      let latestVoter =
        revealedVoters > 0 ? slide.byPerson[revealedVoters - 1] : null;
      return `<section class="show-slide show-slide--category">
        <div class="ceremony-stage-progress">Category ${slide.categoryIndex + 1} of ${slide.categoryTotal} · Eurovision Reveal (${revealedVoters}/${voterCount} ballots in)</div>
        <h2 class="ceremony-stage-category">${escape(slide.category)}</h2>
        ${teasersHtml}
        ${
          latestVoter
            ? `<div class="show-spotlight-banner">
                <strong class="show-spotlight-heading">🎙️ Points from ${escape(latestVoter.ownerName)}</strong>
                <div class="show-spotlight-cards">${latestVoter.rankedEntries
                  .slice(0, 5)
                  .map(
                    (e) =>
                      `<div class="show-spotlight-card${e.placement === 1 ? " is-first" : ""}">
                        ${candidateShowVisualHtml(e, portraitByPersonId, "thumb")}
                        <div>
                          <span class="show-spotlight-rank">${escape(placementBadge(e.placement))}</span>
                          <b>${escape(e.film.title)}</b>
                        </div>
                      </div>`,
                  )
                  .join("")}</div>
              </div>`
            : `<div class="show-spotlight-banner show-spotlight-banner--idle">
                <span>${voterCount} ballots sealed · ${slide.ranking.length} unique film${slide.ranking.length === 1 ? "" : "s"} nominated</span>
              </div>`
        }
        <div class="show-eurovision-layout">
          <div class="show-eurovision-board">
            <h3>${revealedVoters ? "Live Consensus Standings" : "Nominees in the Running"}</h3>
            ${renderShowLiveLeaderboardHtml(slide, revealedVoters, portraitByPersonId)}
          </div>
          <div class="show-eurovision-voters">
            <h3>Ballots</h3>
            <div class="show-voter-status-grid">
              ${slide.byPerson
                .map((person, idx) => {
                  let isIn = idx < revealedVoters;
                  let top = person.rankedEntries[0];
                  return `<div class="show-voter-pill-card${isIn ? " is-in" : ""}${idx === revealedVoters - 1 ? " is-latest" : ""}">
                    ${isIn && top ? `<div class="show-voter-pill-thumb">${candidateShowVisualHtml(top, portraitByPersonId, "thumb")}</div>` : ""}
                    <div class="show-voter-pill-copy">
                      <strong>${escape(person.ownerName)}</strong>
                      <span>${isIn && top ? `🏆 ${escape(top.film.title)}` : "Sealed"}</span>
                    </div>
                  </div>`;
                })
                .join("")}
            </div>
          </div>
        </div>
        ${allRevealed ? renderShowCalloutsHtml(slide) : ""}
      </section>`;
    }

    if (deck.revealMode === "countdown") {
      let podium = (
        slide.consensusCandidates.length
          ? slide.consensusCandidates
          : slide.ranking
      ).slice(0, 3);
      let podiumOrder = [...podium].reverse(); // #3, #2, #1
      let podiumSteps = podiumOrder.length;
      let revealedPodium = podiumOrder.slice(0, Math.min(step, podiumSteps));
      let showFull = step > podiumSteps;
      let poolAlpha = [...slide.ranking].sort((a, b) =>
        a.film.title.localeCompare(b.film.title),
      );
      return `<section class="show-slide show-slide--category">
        <div class="ceremony-stage-progress">Category ${slide.categoryIndex + 1} of ${slide.categoryTotal} · Countdown Reveal</div>
        <h2 class="ceremony-stage-category">${escape(slide.category)}</h2>
        ${teasersHtml}
        ${
          step === 0
            ? `<div class="show-pool-grid">${poolAlpha
                .map(
                  (c) => `<div class="show-pool-card">
                    ${candidateShowVisualHtml(c, portraitByPersonId, "card")}
                    <b>${escape(c.film.title)}</b>
                    ${recipientCreditHtml(c)}
                  </div>`,
                )
                .join("")}</div>`
            : `<div class="show-podium-stack">${revealedPodium
                .slice()
                .reverse()
                .map((cand) => {
                  let pos = podium.indexOf(cand) + 1;
                  return showPositionRowHtml(
                    cand,
                    pos,
                    portraitByPersonId,
                    deck.periodType,
                  );
                })
                .join("")}</div>`
        }
        ${
          showFull
            ? `${renderShowCalloutsHtml(slide)}
              <div class="show-compact-grid" style="--voter-cols:${optimalVoterCols(slide.byPerson)}">${slide.byPerson
                .map((p) =>
                  renderShowCompactPersonCard(p, true, portraitByPersonId),
                )
                .join("")}</div>`
            : ""
        }
      </section>`;
    }

    // Default / "matrix" mode: 3-step zero-scroll sequence:
    // Step 0 = alphabetical nominees, Step 1 = individual rankings revealed,
    // Step 2 = dedicated full-screen Consensus & Callouts page.
    let revealed = step >= 1;
    let showConsensusPage = step >= 2;
    let consensusList = slide.consensusCandidates.length
      ? slide.consensusCandidates
      : [];
    let voterCols = optimalVoterCols(slide.byPerson);
    let stepLabel = showConsensusPage
      ? "Consensus"
      : revealed
        ? "Rankings Revealed"
        : "Nominees";
    return `<section class="show-slide show-slide--category">
      <div class="ceremony-stage-progress">Category ${slide.categoryIndex + 1} of ${slide.categoryTotal} · ${stepLabel}</div>
      <h2 class="ceremony-stage-category">${escape(slide.category)}</h2>
      ${teasersHtml}
      ${
        showConsensusPage
          ? `<div class="show-consensus-page">
              ${
                consensusList.length
                  ? `<div class="show-consensus-grid">${consensusList
                      .slice(0, 5)
                      .map((cand, pos) =>
                        showPositionRowHtml(
                          cand,
                          pos + 1,
                          portraitByPersonId,
                          deck.periodType,
                        ),
                      )
                      .join("")}</div>`
                  : `<p class="show-empty-board">No film was nominated by more than one voter in this category.</p>`
              }
              ${renderShowCalloutsHtml(slide)}
            </div>`
          : `<div class="show-compact-grid" style="--voter-cols:${voterCols}">${slide.byPerson
              .map((p) =>
                renderShowCompactPersonCard(p, revealed, portraitByPersonId),
              )
              .join("")}</div>`
      }
    </section>`;
  }

  function maxStepForSlide(deck, slide) {
    if (slide.type === "intermission") return slide.mysteries.length;
    if (slide.type !== "category") return 0;
    if (deck.revealMode === "eurovision") {
      return slide.byPerson.length + (slide.ampasBenchmark ? 1 : 0);
    }
    if (deck.revealMode === "countdown") {
      let podiumLen = Math.min(
        3,
        (slide.consensusCandidates.length
          ? slide.consensusCandidates
          : slide.ranking
        ).length,
      );
      return podiumLen + 1;
    }
    return 2;
  }

  function revealButtonLabel(deck, slide, step) {
    let maxStep = maxStepForSlide(deck, slide);
    if (step >= maxStep) return "Next slide →";
    if (slide.type === "intermission") {
      return `Unmask Guess #${step + 1}`;
    }
    if (deck.revealMode === "eurovision") {
      if (step < slide.byPerson.length) {
        return `Reveal ${slide.byPerson[step].ownerName}’s ballot`;
      }
      return "Reveal Oscars & Callouts";
    }
    if (deck.revealMode === "countdown") {
      let podiumLen = Math.min(
        3,
        (slide.consensusCandidates.length
          ? slide.consensusCandidates
          : slide.ranking
        ).length,
      );
      if (step < podiumLen) {
        let rank = podiumLen - step;
        return `Reveal ${placementBadge(rank)}`;
      }
      return "Show all ballots & callouts";
    }
    return step === 0 ? "Reveal individual rankings" : "Reveal Consensus";
  }

  async function launchCeremonySlideshow(profiles, slugs, options) {
    ensureGalaFontsLoaded();
    document.body.classList.add("ceremony-show-theater");
    let deck = window.buildCommunityCeremonyDeck(profiles, options);
    if (!deck.slides.length) {
      container.innerHTML = `<section class="show-slide show-slide--opening">
        <p class="eyebrow">Joint Ceremony</p>
        <h1 class="show-opening-title">No shared ceremony yet</h1>
        <p class="show-opening-sub">${escape(deck.reason || "Select a period with at least two participating ballots.")}</p>
      </section>`;
      return;
    }
    container.innerHTML = `<div class="show-stage-frame"><section class="show-slide show-slide--opening"><p class="eyebrow">Preparing Gala</p><h1 class="show-opening-title">Setting the stage…</h1></section></div>`;
    let portraitByPersonId = {};
    try {
      let lookup = ceremonyRecipientLookupInputs(deck);
      portraitByPersonId =
        (await window.fetchCommunityPortraits?.(lookup.ids, lookup.names)) ||
        {};
    } catch (err) {
      console.warn("Community slideshow portraits:", err);
    }

    let slideIndex = 0;
    let stepBySlide = deck.slides.map(() => 0);

    function toggleBrowserFullscreen() {
      if (document.fullscreenElement) {
        document.exitFullscreen?.().catch?.(() => {});
      } else {
        document.documentElement.requestFullscreen?.().catch?.(() => {});
      }
    }

    function capturePosterRects() {
      let map = new Map();
      container.querySelectorAll("[data-flip-key]").forEach((el) => {
        if (el instanceof HTMLElement && el.dataset.flipKey) {
          map.set(el.dataset.flipKey, el.getBoundingClientRect());
        }
      });
      return map;
    }

    function playPosterShuffle(prevRects) {
      if (!prevRects || !prevRects.size) return;
      if (window.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches) {
        return;
      }
      let moving = [];
      container.querySelectorAll("[data-flip-key]").forEach((el, idx) => {
        if (!(el instanceof HTMLElement) || !el.dataset.flipKey) return;
        let prev = prevRects.get(el.dataset.flipKey);
        if (!prev) return;
        let next = el.getBoundingClientRect();
        let dx = prev.left - next.left;
        let dy = prev.top - next.top;
        if (Math.abs(dx) < 0.5 && Math.abs(dy) < 0.5) return;
        el.style.transition = "none";
        el.style.transform = `translate3d(${dx}px, ${dy}px, 0)`;
        el.style.zIndex = "5";
        moving.push({ el, delay: (idx % 5) * 40 });
      });
      if (!moving.length) return;
      // Force layout flush so the inverted start positions commit before playing.
      void container.offsetHeight;
      window.requestAnimationFrame(() => {
        moving.forEach(({ el, delay }) => {
          el.style.transition = `transform 680ms cubic-bezier(0.22, 1, 0.36, 1) ${delay}ms`;
          el.style.transform = "";
          let cleanup = () => {
            el.style.transition = "";
            el.style.zIndex = "";
          };
          el.addEventListener("transitionend", cleanup, { once: true });
          window.setTimeout(cleanup, 900 + delay);
        });
      });
    }

    function renderCurrent() {
      let slide = deck.slides[slideIndex];
      let step = stepBySlide[slideIndex];
      let maxStep = maxStepForSlide(deck, slide);
      let isLastSlide = slideIndex === deck.slides.length - 1;
      let progressPct = Math.round(
        ((slideIndex + 1) / deck.slides.length) * 100,
      );
      container.innerHTML = `<div class="show-shell" data-ceremony-show>
        <div class="show-progress-bar"><span style="width:${progressPct}%"></span></div>
        <div class="show-topbar">
          <div class="show-progress-meta">
            <span>${slideIndex + 1} / ${deck.slides.length}</span>
            <select aria-label="Jump to slide" data-show-jump>
              ${deck.slides
                .map(
                  (s, i) =>
                    `<option value="${i}"${i === slideIndex ? " selected" : ""}>${i + 1}. ${escape(showSlideLabel(s))}</option>`,
                )
                .join("")}
            </select>
          </div>
          <div class="show-topbar-actions">
            <button type="button" class="show-ghost-btn" data-show-fullscreen title="Toggle fullscreen (F)">⛶</button>
          </div>
        </div>
        <div class="show-stage-frame">
          ${renderShowSlideContent(deck, slide, step, portraitByPersonId)}
        </div>
        <button type="button" class="show-edge-arrow show-edge-arrow--prev" data-show-prev aria-label="Previous" title="Back (←)"${slideIndex === 0 && step === 0 ? " disabled" : ""}>‹</button>
        <button type="button" class="show-edge-arrow show-edge-arrow--next" data-show-advance aria-label="${escape(revealButtonLabel(deck, slide, step))}" title="${escape(revealButtonLabel(deck, slide, step))} (→ / Space)"${isLastSlide && step >= maxStep ? " disabled" : ""}>›</button>
      </div>`;

      window.wireMediaFlipCards?.(container);

      container
        .querySelector("[data-show-jump]")
        ?.addEventListener("change", (e) => {
          slideIndex = Number(e.target.value) || 0;
          renderCurrent();
        });
      container
        .querySelector("[data-show-fullscreen]")
        ?.addEventListener("click", toggleBrowserFullscreen);
      container
        .querySelector("[data-show-prev]")
        ?.addEventListener("click", stepBack);
      container
        .querySelector("[data-show-advance]")
        ?.addEventListener("click", advance);
      container
        .querySelector("[data-show-print]")
        ?.addEventListener("click", () => window.print());
    }

    function applyInPlaceMatrixReveal(revealed) {
      let prevRects = capturePosterRects();
      let slide = deck.slides[slideIndex];
      container.querySelectorAll(".show-compact-voter").forEach((voterEl) => {
        voterEl.classList.toggle("show-compact-voter--revealed", revealed);
        let tag = voterEl.querySelector("[data-voter-tag]");
        if (tag instanceof HTMLElement) {
          tag.className = revealed
            ? "show-compact-win-tag"
            : "show-compact-count";
          tag.textContent = revealed
            ? tag.dataset.winnerLabel || ""
            : tag.dataset.countLabel || "";
        }
        let grid = voterEl.querySelector(".show-compact-poster-grid");
        if (!grid) return;
        let cards = Array.from(
          grid.querySelectorAll(".show-poster-card"),
        ).filter((el) => el instanceof HTMLElement);
        cards.sort((a, b) => {
          let key = revealed ? "placement" : "alphaIndex";
          return Number(a.dataset[key] || 0) - Number(b.dataset[key] || 0);
        });
        cards.forEach((card) => {
          let isWinner = revealed && Number(card.dataset.placement) === 1;
          card.classList.toggle("is-winner", isWinner);
          let badge = card.querySelector(".show-poster-rank-badge");
          if (badge instanceof HTMLElement) badge.hidden = !revealed;
          grid.appendChild(card);
        });
      });
      let progressEl = container.querySelector(".ceremony-stage-progress");
      if (progressEl) {
        progressEl.textContent = `Category ${slide.categoryIndex + 1} of ${slide.categoryTotal} · ${revealed ? "Rankings Revealed" : "Nominees"}`;
      }
      let prevBtn = container.querySelector("[data-show-prev]");
      if (prevBtn instanceof HTMLButtonElement) {
        prevBtn.disabled = slideIndex === 0 && stepBySlide[slideIndex] === 0;
      }
      let nextBtn = container.querySelector("[data-show-advance]");
      if (nextBtn instanceof HTMLButtonElement) {
        let label = revealButtonLabel(deck, slide, stepBySlide[slideIndex]);
        nextBtn.setAttribute("aria-label", label);
        nextBtn.title = `${label} (→ / Space)`;
      }
      playPosterShuffle(prevRects);
    }

    let isFlipping = false;

    function transitionMatrixConsensus(direction, nextStep) {
      let reduced = window.matchMedia?.(
        "(prefers-reduced-motion: reduce)",
      )?.matches;
      let outgoing = container.querySelector(
        direction === "forward" ? ".show-compact-grid" : ".show-consensus-page",
      );
      if (reduced || !(outgoing instanceof HTMLElement)) {
        stepBySlide[slideIndex] = nextStep;
        renderCurrent();
        return;
      }
      isFlipping = true;
      outgoing.classList.add(
        direction === "forward"
          ? "show-flip-out-forward"
          : "show-flip-out-back",
      );
      window.setTimeout(() => {
        stepBySlide[slideIndex] = nextStep;
        renderCurrent();
        let incoming = container.querySelector(
          direction === "forward"
            ? ".show-consensus-page"
            : ".show-compact-grid",
        );
        if (incoming instanceof HTMLElement) {
          incoming.classList.add(
            direction === "forward"
              ? "show-flip-in-forward"
              : "show-flip-in-back",
          );
        }
        isFlipping = false;
      }, 230);
    }

    function advance() {
      if (isFlipping) return;
      let slide = deck.slides[slideIndex];
      let maxStep = maxStepForSlide(deck, slide);
      if (stepBySlide[slideIndex] < maxStep) {
        let isMatrixCategory =
          slide.type === "category" && deck.revealMode === "matrix";
        if (isMatrixCategory && stepBySlide[slideIndex] === 0) {
          stepBySlide[slideIndex] = 1;
          applyInPlaceMatrixReveal(true);
        } else if (isMatrixCategory && stepBySlide[slideIndex] === 1) {
          transitionMatrixConsensus("forward", 2);
        } else {
          stepBySlide[slideIndex] += 1;
          renderCurrent();
        }
      } else if (slideIndex < deck.slides.length - 1) {
        slideIndex += 1;
        renderCurrent();
      }
    }

    function stepBack() {
      if (isFlipping) return;
      if (stepBySlide[slideIndex] > 0) {
        let slide = deck.slides[slideIndex];
        let isMatrixCategory =
          slide.type === "category" && deck.revealMode === "matrix";
        if (isMatrixCategory && stepBySlide[slideIndex] === 1) {
          stepBySlide[slideIndex] = 0;
          applyInPlaceMatrixReveal(false);
        } else if (isMatrixCategory && stepBySlide[slideIndex] === 2) {
          transitionMatrixConsensus("back", 1);
        } else {
          stepBySlide[slideIndex] -= 1;
          renderCurrent();
        }
      } else if (slideIndex > 0) {
        slideIndex -= 1;
        renderCurrent();
      }
    }

    function handleKeydown(event) {
      if (document.querySelector?.("dialog[open]")) return;
      let target = event.target;
      if (target?.closest?.("input, textarea, select, [contenteditable]")) {
        return;
      }
      if (
        (event.key === " " || event.key === "Enter") &&
        target?.closest?.("button, a")
      ) {
        return;
      }
      if (
        event.key === "ArrowRight" ||
        event.key === " " ||
        event.key === "Enter"
      ) {
        event.preventDefault?.();
        advance();
      } else if (event.key === "ArrowLeft") {
        event.preventDefault?.();
        stepBack();
      } else if (event.key === "f" || event.key === "F") {
        event.preventDefault?.();
        toggleBrowserFullscreen();
      }
    }

    window.addEventListener("keydown", handleKeydown);
    renderCurrent();
  }

  function renderCeremonyShowSetup(setupIndex, slugs, initialOptions = {}) {
    let groups = setupIndex.groups || [];
    let defaultGroup = groups[0] || { periodType: "years", periodKeys: [] };
    let selectedType = initialOptions.periodType || defaultGroup.periodType;
    let matchingGroup =
      groups.find((g) => g.periodType === selectedType) || defaultGroup;
    let selectedKey =
      initialOptions.periodKey &&
      matchingGroup.periodKeys.includes(initialOptions.periodKey)
        ? initialOptions.periodKey
        : matchingGroup.periodKeys[0] || "";
    let state = {
      periodType: matchingGroup.periodType,
      periodKey: selectedKey,
      revealMode: initialOptions.revealMode || "matrix",
      ampasMode: initialOptions.ampasMode || "benchmark",
      includeWarmup: initialOptions.includeWarmup !== false,
      includeIntermission: initialOptions.includeIntermission !== false,
      includeFinale: initialOptions.includeFinale !== false,
    };

    function paint() {
      let readiness = setupIndex.readinessFor(
        state.periodType,
        state.periodKey,
      );
      let readyCount = readiness.members.filter(
        (m) => m.categoryCount > 0,
      ).length;
      container.innerHTML = `<header class="community-hero community-ceremony-hero">
        <p class="eyebrow">Joint Ceremony Generator</p>
        <h1>Generate a joint ceremony slideshow</h1>
        <p>Pick a period, check everyone’s spoiler-free ballot readiness, and launch a full-screen ceremony deck loading only that period.</p>
        <a href="community.html">Choose different archives</a>
      </header>
      ${
        groups.length
          ? `<div class="show-setup-grid">
              <section class="show-setup-card">
                <h2>1. Choose a period</h2>
                ${groups
                  .map(
                    (group) => `<div class="show-setup-period-group">
                      <h3>${escape(COMMUNITY_PERIOD_GROUP_HEADINGS[group.periodType] || group.periodType)}</h3>
                      <div class="community-period-pills">${group.periodKeys
                        .map((key) => {
                          let active =
                            group.periodType === state.periodType &&
                            key === state.periodKey;
                          return `<button type="button" class="community-period-pill${active ? " is-active" : ""}" data-setup-period-type="${escape(group.periodType)}" data-setup-period-key="${escape(key)}">${escape(communityPeriodDisplayLabel(group.periodType, key))}</button>`;
                        })
                        .join("")}</div>
                    </div>`,
                  )
                  .join("")}
              </section>
              <section class="show-setup-card">
                <h2>2. Ballot readiness (${escape(communityPeriodDisplayLabel(state.periodType, state.periodKey))})</h2>
                <p class="show-muted">Spoiler-free check — shows only category and nomination counts, never titles or winners.</p>
                <table class="show-readiness-table">
                  <thead><tr><th>Member</th><th>Categories</th><th>Noms</th><th>Status</th></tr></thead>
                  <tbody>
                    ${readiness.members
                      .map((m) => {
                        let status =
                          m.categoryCount === 0
                            ? `<span class="show-status-badge show-status-badge--empty">No ballot yet</span>`
                            : m.categoryCount >= readiness.totalCategories - 2
                              ? `<span class="show-status-badge show-status-badge--ready">Ready</span>`
                              : `<span class="show-status-badge show-status-badge--partial">Partial</span>`;
                        return `<tr>
                          <td><strong>${m.isAcademy ? "🏛️ " : ""}${escape(m.ownerName)}</strong></td>
                          <td>${m.categoryCount} / ${readiness.totalCategories}</td>
                          <td>${m.nominationCount}</td>
                          <td>${status}</td>
                        </tr>`;
                      })
                      .join("")}
                  </tbody>
                </table>
              </section>
              <section class="show-setup-card show-setup-card--wide">
                <h2>3. Show format</h2>
                <div class="show-options-row">
                  <fieldset>
                    <legend>Category reveal style</legend>
                    <label><input type="radio" name="revealMode" value="matrix"${state.revealMode === "matrix" ? " checked" : ""}> <strong>Compact Matrix</strong> — poster cards for everyone on one screen, flip at once</label>
                    <label><input type="radio" name="revealMode" value="eurovision"${state.revealMode === "eurovision" ? " checked" : ""}> <strong>Eurovision</strong> — reveal one ballot at a time with a live leaderboard</label>
                    <label><input type="radio" name="revealMode" value="countdown"${state.revealMode === "countdown" ? " checked" : ""}> <strong>Countdown</strong> — nominee pool, then 🥉 → 🥈 → 🏆</label>
                  </fieldset>
                  ${
                    readiness.hasAcademy
                      ? `<fieldset>
                          <legend>🏛️ Oscars handling</legend>
                          <label><input type="radio" name="ampasMode" value="benchmark"${state.ampasMode === "benchmark" ? " checked" : ""}> <strong>Benchmark only</strong> — separate gold verdict, human-only consensus</label>
                          <label><input type="radio" name="ampasMode" value="voter"${state.ampasMode === "voter" ? " checked" : ""}> <strong>Equal voter</strong> — Oscars vote with flat nominee weight</label>
                        </fieldset>`
                      : ""
                  }
                  <fieldset>
                    <legend>Show acts</legend>
                    <label><input type="checkbox" name="includeWarmup"${state.includeWarmup ? " checked" : ""}> Act 1: Warm-up stats, rating splits &amp; blind spots</label>
                    <label><input type="checkbox" name="includeIntermission"${state.includeIntermission ? " checked" : ""}> Halftime: Scoreboard &amp; “Guess Who?” mini-game</label>
                    <label><input type="checkbox" name="includeFinale"${state.includeFinale ? " checked" : ""}> Act 3: Sweepers, Superlatives &amp; Winners Board</label>
                  </fieldset>
                </div>
                <div class="show-generate-bar">
                  <button type="button" class="button-primary show-generate-btn" data-generate-ceremony${readyCount < 2 ? " disabled" : ""}>✨ Generate ${escape(communityPeriodDisplayLabel(state.periodType, state.periodKey))} Joint Ceremony</button>
                  <a class="button-link" href="${escape(ceremonyRunUrl(slugs, state.periodType, state.periodKey))}">Open classic stage instead</a>
                </div>
              </section>
            </div>`
          : `<div class="detail-empty"><h2>No shared periods yet</h2><p>At least two selected archives need published ballots for the same period.</p></div>`
      }
      ${sourceHtml(setupIndex.profiles)}`;

      container.querySelectorAll("[data-setup-period-key]").forEach((btn) => {
        btn.addEventListener("click", () => {
          state.periodType = btn.dataset.setupPeriodType;
          state.periodKey = btn.dataset.setupPeriodKey;
          paint();
        });
      });
      container.querySelectorAll('input[name="revealMode"]').forEach((el) => {
        el.addEventListener("change", () => (state.revealMode = el.value));
      });
      container.querySelectorAll('input[name="ampasMode"]').forEach((el) => {
        el.addEventListener("change", () => (state.ampasMode = el.value));
      });
      for (let [name, key] of [
        ["includeWarmup", "includeWarmup"],
        ["includeIntermission", "includeIntermission"],
        ["includeFinale", "includeFinale"],
      ]) {
        let checkbox = container.querySelector(`input[name="${name}"]`);
        if (checkbox instanceof HTMLInputElement) {
          checkbox.addEventListener("change", () => {
            state[key] = checkbox.checked;
          });
        }
      }
      container
        .querySelector("[data-generate-ceremony]")
        ?.addEventListener("click", () => {
          let runParams = new URLSearchParams({
            view: "ceremonyShow",
            run: "1",
            profiles: slugs.join(","),
            periodType: state.periodType,
            periodKey: state.periodKey,
            revealMode: state.revealMode,
            ampasMode: state.ampasMode,
            includeWarmup: state.includeWarmup ? "1" : "0",
            includeIntermission: state.includeIntermission ? "1" : "0",
            includeFinale: state.includeFinale ? "1" : "0",
          });
          let url = `community.html?${runParams}`;
          let opened = window.open(url, "_blank");
          if (!opened) window.location.href = url;
        });
    }

    paint();
  }

  try {
    let params = new URLSearchParams(window.location.search);
    let view = params.get("view") || "";
    if (view === "ceremonyShow") {
      let slugs = String(params.get("profiles") || "")
        .split(",")
        .filter(Boolean);
      let periodType = params.get("periodType") || "";
      let periodKey = params.get("periodKey") || "";
      let showOptions = {
        periodType: periodType
          ? window.normalizeAwardPeriodType(periodType)
          : "",
        periodKey,
        revealMode: params.get("revealMode") || "matrix",
        ampasMode: params.get("ampasMode") || "benchmark",
        includeWarmup: params.get("includeWarmup") !== "0",
        includeIntermission: params.get("includeIntermission") !== "0",
        includeFinale: params.get("includeFinale") !== "0",
      };
      if (params.get("run") === "1") {
        ensureGalaFontsLoaded();
        document.body.classList.add("ceremony-show-theater");
        container.innerHTML = `<section class="show-slide show-slide--opening"><p class="eyebrow">Preparing Gala</p><h1 class="show-opening-title">Loading ${escape(periodKey || "ceremony")}…</h1></section>`;
        let profiles =
          (await window.fetchSupabaseCeremonyProfiles?.(
            slugs,
            showOptions.periodType || "years",
            showOptions.periodKey,
          )) ||
          (await fetchSelectedProfiles(slugs, (done, total) => {
            container.innerHTML = `<section class="show-slide show-slide--opening"><p class="eyebrow">Preparing Gala</p><h1 class="show-opening-title">Loading archives… (${done} / ${total})</h1></section>`;
          }));
        await launchCeremonySlideshow(profiles, slugs, showOptions);
      } else {
        container.innerHTML = `<div class="detail-empty"><h1>Checking ballot readiness…</h1></div>`;
        let setupIndex = await window.fetchSupabaseCommunitySetupIndex(slugs);
        renderCeremonyShowSetup(setupIndex, slugs, showOptions);
      }
    } else if (
      view === "compare" ||
      view === "ceremony" ||
      view === "ceremonyPicker"
    ) {
      container.innerHTML = `<div class="detail-empty"><h1>Loading Community view…</h1></div>`;
      let slugs = String(params.get("profiles") || "")
        .split(",")
        .filter(Boolean);
      let profiles = await fetchSelectedProfiles(slugs, (done, total) => {
        container.innerHTML = `<div class="detail-empty"><h1>Loading archives… (${done} / ${total})</h1></div>`;
      });
      if (view === "compare") renderComparison(profiles);
      else if (view === "ceremonyPicker") renderCeremonyPicker(profiles, slugs);
      else await renderCeremony(profiles, slugs);
    } else {
      let index = await window.fetchSupabaseCommunityDirectory();
      try {
        if (window.listSupabaseFollowing) {
          let list = await window.listSupabaseFollowing();
          (list || []).forEach((item) => {
            if (item.following_id) viewerFollowingSet.add(item.following_id);
            if (item.profile?.public_slug)
              viewerFollowingSet.add(item.profile.public_slug);
            if (item.isMutualFriend) {
              if (item.following_id) viewerFriendSet.add(item.following_id);
              if (item.profile?.public_slug)
                viewerFriendSet.add(item.profile.public_slug);
            }
          });
        }
      } catch (e) {
        console.warn("Could not load following state:", e);
      }
      renderDirectory(index);
    }
  } catch (err) {
    console.warn("Community:", err);
    container.innerHTML = `<header class="community-hero"><p class="eyebrow">Published archives</p><h1>Community</h1></header><div class="detail-empty"><h2>Community is unavailable</h2><p>The published-profile directory could not be loaded. ${escape(err.message || err)}</p><button type="button" data-community-retry>Retry</button></div>`;
    container
      .querySelector("[data-community-retry]")
      ?.addEventListener("click", () => window.location.reload());
  } finally {
    finishRender?.();
  }
})();
