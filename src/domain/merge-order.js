/** @file Generic two-pointer merge session: combines two already-ordered lists via repeated "which ranks higher" choices, in O(|A|+|B|) comparisons rather than an exhaustive all-pairs sort. Shared by the watchlist merge tool (`watchlist-merge.html`) and the local-rank merge tool (issue #165). */

(function () {
  function mergeFinishIfExhausted(session) {
    if (session.pointerA >= session.listA.length) {
      session.merged.push(...session.listB.slice(session.pointerB));
      session.pointerB = session.listB.length;
      session.done = true;
      return true;
    }
    if (session.pointerB >= session.listB.length) {
      session.merged.push(...session.listA.slice(session.pointerA));
      session.pointerA = session.listA.length;
      session.done = true;
      return true;
    }
    return false;
  }

  /**
   * Starts a merge session over two ordered lists.
   * @param {Array} listA First ordered list.
   * @param {Array} listB Second ordered list.
   * @returns {Object} Session: `listA`, `listB`, `pointerA`, `pointerB`,
   *   `merged`, `history`, `done`. Auto-completes when either list starts
   *   empty.
   */
  window.createMergeSession = function (listA, listB) {
    let session = {
      listA: listA || [],
      listB: listB || [],
      pointerA: 0,
      pointerB: 0,
      merged: [],
      history: [],
      done: false,
    };
    mergeFinishIfExhausted(session);
    return session;
  };

  /**
   * Records a "this one ranks higher" choice and advances the session.
   * @param {Object} session Session from `createMergeSession`.
   * @param {'a'|'b'} side Which list's current item was chosen.
   * @returns {Object} The same session, mutated.
   */
  window.pickMergeSide = function (session, side) {
    if (!session || session.done) return session;
    let item =
      side === "a"
        ? session.listA[session.pointerA]
        : session.listB[session.pointerB];
    session.merged.push(item);
    session.history.push(side);
    if (side === "a") session.pointerA += 1;
    else session.pointerB += 1;
    mergeFinishIfExhausted(session);
    return session;
  };

  /**
   * Undoes the last recorded choice, if any.
   * @param {Object} session Session from `createMergeSession`.
   * @returns {Object} The same session, mutated.
   */
  window.undoMergeChoice = function (session) {
    if (!session || session.done) return session;
    let side = session.history?.pop();
    if (!side) return session;
    session.merged.pop();
    if (side === "a") session.pointerA -= 1;
    else session.pointerB -= 1;
    session.done = false;
    return session;
  };

  function mergeUi(options) {
    return (
      options.ui ||
      window.uiText ||
      ((text, values = {}) =>
        text.replace(/\{(\w+)\}/g, (_, key) => values[key] ?? ""))
    );
  }

  // How many upcoming films each side's fanned deck and up-next list show.
  const MERGE_DECK_SIZE = 3;

  // Merge items are watched/watchlist rows ({films}), {film} wrappers, or
  // bare film objects depending on the page.
  function mergeItemFilm(item) {
    let film = item?.films || item?.film || item;
    return film && typeof film === "object" ? film : {};
  }

  function mergeItemPosterHtml(item, escape, placeholderTag) {
    let film = mergeItemFilm(item);
    let posterUrl = film.poster_url || film.poster?.url;
    return posterUrl
      ? `<img src="${escape(posterUrl)}" alt="" loading="lazy" decoding="async">`
      : `<${placeholderTag} class="film-poster-placeholder-art" aria-hidden="true">🎬</${placeholderTag}>`;
  }

  /**
   * Renders the fanned deck of upcoming posters behind one compare card,
   * nearest film on top.
   * @param {Array} upcoming Upcoming items for the card's side, nearest first.
   * @param {'a'|'b'} side Which side's card the deck belongs to.
   * @param {Function} escape HTML-escaping function.
   * @returns {string} Deck HTML, or "" when no film is upcoming.
   */
  window.renderMergeDeckUnderlay = function (upcoming, side, escape) {
    let items = (upcoming || []).slice(0, MERGE_DECK_SIZE);
    if (!items.length) return "";
    let cardsHtml = items
      .map(
        (item, index) =>
          `<div class="watchlist-merge-deck-underlay-card watchlist-merge-deck-underlay-card--${index + 1} watchlist-merge-deck-underlay-card--${side}">
            <div class="watchlist-merge-deck-underlay-poster">${mergeItemPosterHtml(item, escape, "div")}</div>
          </div>`,
      )
      .reverse()
      .join("");
    return `<div class="watchlist-merge-deck-underlay" aria-hidden="true">${cardsHtml}</div>`;
  };

  function renderMergeUpNext(upcoming, remaining, side, escape, ui) {
    let shown = upcoming.slice(0, MERGE_DECK_SIZE);
    if (!shown.length) {
      return `<div class="watchlist-merge-upnext watchlist-merge-upnext--${side}">
        <p class="watchlist-merge-upnext-empty">${escape(ui("Last film in this group"))}</p>
      </div>`;
    }
    let more = Math.max(0, (remaining || 0) - 1 - shown.length);
    let itemsHtml = shown
      .map((item) => {
        let film = mergeItemFilm(item);
        let year = film.year
          ? ` <span class="watchlist-merge-upnext-year">(${escape(film.year)})</span>`
          : "";
        return `<li class="watchlist-merge-upnext-item">
          <span class="watchlist-merge-upnext-thumb" aria-hidden="true">${mergeItemPosterHtml(item, escape, "span")}</span>
          <span class="watchlist-merge-upnext-text"><span class="watchlist-merge-upnext-title">${escape(film.title || ui("Unknown film"))}</span>${year}</span>
        </li>`;
      })
      .join("");
    let moreHtml = more
      ? `<p class="watchlist-merge-upnext-more">${escape(ui("+{count} more", { count: more }))}</p>`
      : "";
    return `<div class="watchlist-merge-upnext watchlist-merge-upnext--${side}">
      <p class="watchlist-merge-upnext-label" id="merge-upnext-${side}">${escape(ui("Up next"))}</p>
      <ol class="watchlist-merge-upnext-list" aria-labelledby="merge-upnext-${side}">${itemsHtml}</ol>
      ${moreHtml}
    </div>`;
  }

  /**
   * Returns up to `limit` upcoming items for one side of a merge session,
   * spanning remaining items in the active shelf as well as subsequent shelves.
   * @param {Object} session Active merge session.
   * @param {'a'|'b'} side Which side ("a" or "b").
   * @param {number} [limit=2] Max number of upcoming items to return.
   * @returns {Array} Upcoming items (empty if none remain).
   */
  window.mergeSessionUpcomingItems = function (session, side, limit = 2) {
    if (!session) return [];
    let items = [];
    if (Array.isArray(session.shelves)) {
      let startIdx = session.currentShelfIndex || 0;
      for (
        let i = startIdx;
        i < session.shelves.length && items.length < limit;
        i++
      ) {
        let shelf = session.shelves[i];
        let list = side === "a" ? shelf.listA : shelf.listB;
        let ptr =
          i === startIdx
            ? (side === "a" ? shelf.pointerA : shelf.pointerB) + 1
            : 0;
        for (let j = ptr; j < list.length && items.length < limit; j++) {
          items.push(list[j]);
        }
      }
    } else {
      let list = side === "a" ? session.listA : session.listB;
      let ptr = (side === "a" ? session.pointerA : session.pointerB) + 1;
      for (let j = ptr; j < list.length && items.length < limit; j++) {
        items.push(list[j]);
      }
    }
    return items;
  };

  /**
   * Renders the pairwise comparison step shared by every merge-tool page:
   * two cards side by side, each followed by its group's up-next list, with
   * an undo/cancel action row. watchlist-merge.html and
   * local-rank-merge.html render genuinely different card content (a tier
   * badge and linked director vs. a plain film card), so the caller supplies
   * its own per-item card renderer rather than this function guessing at a
   * shared shape; card renderers draw their deck with
   * `renderMergeDeckUnderlay(meta.upcoming, side, escape)`.
   * @param {Object} session Active merge session from `createMergeSession`.
   * @param {Function} renderCard Renders one side's card: (item, side) => string.
   * @param {Object} [options] Rendering options.
   * @param {Function} [options.escape] HTML-escaping function.
   * @param {Function} [options.ui] Localized-text function.
   * @returns {string} Comparison step HTML.
   */
  window.renderMergeCompareStep = function (session, renderCard, options = {}) {
    let escape = options.escape || window.pageEscape;
    let ui = mergeUi(options);
    let remainingA = session.listA.length - session.pointerA;
    let remainingB = session.listB.length - session.pointerB;
    if (Array.isArray(session.shelves)) {
      let totalRemA = 0;
      let totalRemB = 0;
      for (
        let i = session.currentShelfIndex || 0;
        i < session.shelves.length;
        i++
      ) {
        let s = session.shelves[i];
        let ptrA = i === (session.currentShelfIndex || 0) ? s.pointerA : 0;
        let ptrB = i === (session.currentShelfIndex || 0) ? s.pointerB : 0;
        totalRemA += Math.max(0, s.listA.length - ptrA);
        totalRemB += Math.max(0, s.listB.length - ptrB);
      }
      remainingA = totalRemA;
      remainingB = totalRemB;
    }
    let upcomingA = window.mergeSessionUpcomingItems(
      session,
      "a",
      MERGE_DECK_SIZE,
    );
    let upcomingB = window.mergeSessionUpcomingItems(
      session,
      "b",
      MERGE_DECK_SIZE,
    );
    let cardA = renderCard(session.listA[session.pointerA], "a", {
      remaining: remainingA,
      total: session.listA.length,
      side: "a",
      keyHint: "←",
      upcoming: upcomingA,
      escape,
      ui,
    });
    let cardB = renderCard(session.listB[session.pointerB], "b", {
      remaining: remainingB,
      total: session.listB.length,
      side: "b",
      keyHint: "→",
      upcoming: upcomingB,
      escape,
      ui,
    });
    let progressText = ui("{a} left in Group A, {b} left in Group B", {
      a: window.uiCount?.(remainingA, "film", "films") || `${remainingA} films`,
      b: window.uiCount?.(remainingB, "film", "films") || `${remainingB} films`,
    });
    return `<section class="watchlist-merge-compare" data-watchlist-merge-compare data-merge-patch>
      <div class="watchlist-merge-compare-header">
        <p class="watchlist-merge-progress">${escape(ui("Which one ranks higher?"))} · <span class="watchlist-merge-counts">${escape(progressText)}</span></p>
        <div class="watchlist-merge-keyboard-hints" aria-hidden="true">
          <span class="merge-key-hint"><kbd>←</kbd> ${escape(ui("Group A"))}</span>
          <span class="merge-key-hint"><kbd>→</kbd> ${escape(ui("Group B"))}</span>
          <span class="merge-key-hint"><kbd>Z</kbd> ${escape(ui("Undo"))}</span>
        </div>
      </div>
      <div class="watchlist-merge-choice" data-merge-patch>
        ${cardA}
        ${renderMergeUpNext(upcomingA, remainingA, "a", escape, ui)}
        <div class="watchlist-merge-vs" aria-label="${escape(ui("or"))}"><span>VS</span></div>
        ${cardB}
        ${renderMergeUpNext(upcomingB, remainingB, "b", escape, ui)}
      </div>
      <div class="watchlist-merge-compare-actions">
        <button type="button" class="sort-order-button" data-merge-undo${session.history.length ? "" : " disabled"}>${escape(ui("Undo last choice"))}</button>
        <button type="button" class="sort-order-button" data-merge-cancel>${escape(ui("Cancel merge"))}</button>
      </div>
    </section>`;
  };

  // Elements patched child by child rather than replaced whole: the compare
  // section, its choice grid, and each pick card.
  const MERGE_PATCH_SELECTOR =
    "[data-merge-patch], [data-watchlist-merge-pick]";
  // Runtime-only classes a patch must not strip from a kept element.
  const MERGE_TRANSIENT_CLASSES = ["is-dealt"];
  // Markup each kept element was last rendered from, so runtime-only changes
  // (an animation class, an opened state) don't read as content changes.
  const mergeRenderedHtml = new WeakMap();

  function rememberMergeMarkup(parent) {
    for (let child of parent.children) {
      mergeRenderedHtml.set(child, child.outerHTML);
      if (child.matches(MERGE_PATCH_SELECTOR)) rememberMergeMarkup(child);
    }
  }

  function syncMergeAttributes(target, source) {
    for (let { name } of [...target.attributes]) {
      if (!source.hasAttribute(name)) target.removeAttribute(name);
    }
    for (let { name, value } of [...source.attributes]) {
      if (target.getAttribute(name) === value) continue;
      let transient =
        name === "class"
          ? MERGE_TRANSIENT_CLASSES.filter((c) => target.classList.contains(c))
          : [];
      target.setAttribute(name, value);
      transient.forEach((c) => target.classList.add(c));
    }
  }

  function patchMergeChildren(target, source) {
    let current = [...target.children];
    let next = [...source.children];
    let sameShape =
      current.length === next.length &&
      current.every((child, i) => child.tagName === next[i].tagName);
    if (!sameShape) {
      target.replaceChildren(...source.childNodes);
      rememberMergeMarkup(target);
      return;
    }
    current.forEach((child, i) => {
      let replacement = next[i];
      let html = replacement.outerHTML;
      if ((mergeRenderedHtml.get(child) ?? child.outerHTML) === html) return;
      if (
        child.matches(MERGE_PATCH_SELECTOR) &&
        replacement.matches(MERGE_PATCH_SELECTOR)
      ) {
        syncMergeAttributes(child, replacement);
        patchMergeChildren(child, replacement);
        mergeRenderedHtml.set(child, html);
        return;
      }
      child.replaceWith(replacement);
      mergeRenderedHtml.set(replacement, html);
      if (replacement.matches(MERGE_PATCH_SELECTOR)) {
        rememberMergeMarkup(replacement);
      }
    });
  }

  // Fallback for when no animationend arrives (reduced motion, hidden tab).
  const MERGE_DEAL_TIMEOUT_MS = 600;
  const mergeDealTimers = new WeakMap();

  function endMergeDeal(event) {
    if (event.target === event.currentTarget) {
      event.currentTarget.classList.remove("is-dealt");
    }
  }

  function dealMergeCard(container, side) {
    let card = container.querySelector(`[data-watchlist-merge-pick="${side}"]`);
    if (!card) return;
    clearTimeout(mergeDealTimers.get(card));
    card.classList.remove("is-dealt");
    // Reading layout restarts the animation when picks come in quick succession.
    card.getBoundingClientRect();
    card.classList.add("is-dealt");
    card.addEventListener("animationend", endMergeDeal);
    mergeDealTimers.set(
      card,
      setTimeout(
        () => card.classList.remove("is-dealt"),
        MERGE_DEAL_TIMEOUT_MS,
      ),
    );
  }

  /**
   * Renders a merge page into its container. While the compare step stays on
   * screen, the existing DOM is patched so unchanged elements (the other card,
   * its poster, the page header) are kept and keyboard focus stays put; any
   * other transition replaces the container's content.
   * @param {HTMLElement} container Page container element.
   * @param {string} html Complete markup for the container.
   * @param {Object} [options] Rendering options.
   * @param {'a'|'b'|null} [options.dealtSide] Side whose next film was just
   *   dealt by a pick, animated from its deck into place.
   */
  window.renderMergeView = function (container, html, options = {}) {
    let canPatch =
      typeof HTMLTemplateElement !== "undefined" &&
      container instanceof Element &&
      container.querySelector("[data-watchlist-merge-compare]");
    let template = canPatch ? document.createElement("template") : null;
    if (template) template.innerHTML = html;
    if (
      !template ||
      !template.content.querySelector("[data-watchlist-merge-compare]")
    ) {
      container.innerHTML = html;
      if (typeof HTMLTemplateElement !== "undefined") {
        rememberMergeMarkup(container);
      }
      return;
    }
    patchMergeChildren(container, template.content);
    if (options.dealtSide) dealMergeCard(container, options.dealtSide);
  };

  /**
   * Wires the start/pick/undo/cancel/apply/restart/again click dispatch
   * (plus directional Arrow/key shortcuts and Enter/Space keyboard pick)
   * shared by every merge-tool page's container.
   * @param {HTMLElement} container Page container element.
   * @param {Object} handlers Page-specific action callbacks.
   * @param {Function} handlers.start Called to start a merge from setup.
   * @param {Function} handlers.pick Called with the picked side ("a"/"b").
   * @param {Function} handlers.undo Called to undo the last pick.
   * @param {Function} handlers.cancel Called to cancel back to setup.
   * @param {Function} handlers.apply Called to apply the merged order.
   * @param {Function} handlers.restart Called to return to setup from preview.
   * @param {Function} handlers.again Called to start a fresh merge after done.
   */
  window.wireMergeCompareControls = function (container, handlers) {
    container.addEventListener("click", (event) => {
      if (event.target.closest("[data-merge-start]")) {
        handlers.start();
        return;
      }
      let pickTarget = event.target.closest("[data-watchlist-merge-pick]");
      if (pickTarget) {
        handlers.pick(pickTarget.dataset.watchlistMergePick);
        return;
      }
      if (event.target.closest("[data-merge-undo]")) {
        handlers.undo();
        return;
      }
      if (event.target.closest("[data-merge-cancel]")) {
        handlers.cancel();
        return;
      }
      if (event.target.closest("[data-merge-apply]")) {
        handlers.apply();
        return;
      }
      if (event.target.closest("[data-merge-restart]")) {
        handlers.restart();
        return;
      }
      if (event.target.closest("[data-merge-again]")) {
        handlers.again();
      }
    });
    container.addEventListener("keydown", (event) => {
      let isFormInput =
        event.target &&
        ["INPUT", "SELECT", "TEXTAREA"].includes(event.target.tagName);
      if (isFormInput) return;

      let isCompareStep = Boolean(
        container.querySelector("[data-watchlist-merge-compare]"),
      );

      if (isCompareStep) {
        if (
          event.key === "ArrowLeft" ||
          event.key === "a" ||
          event.key === "A"
        ) {
          event.preventDefault();
          handlers.pick("a");
          return;
        }
        if (
          event.key === "ArrowRight" ||
          event.key === "d" ||
          event.key === "D"
        ) {
          event.preventDefault();
          handlers.pick("b");
          return;
        }
        if (
          event.key === "z" ||
          event.key === "Z" ||
          ((event.metaKey || event.ctrlKey) &&
            (event.key === "z" || event.key === "Z"))
        ) {
          event.preventDefault();
          handlers.undo();
          return;
        }
      }

      if (event.key !== "Enter" && event.key !== " ") return;
      let pickTarget = event.target.closest("[data-watchlist-merge-pick]");
      if (pickTarget) {
        event.preventDefault();
        handlers.pick(pickTarget.dataset.watchlistMergePick);
        return;
      }
      if (container.querySelector("[data-merge-apply]")) {
        event.preventDefault();
        handlers.apply?.();
      }
    });
  };
})();
