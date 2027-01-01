/** @file Renders normalized film posters, person portraits, award images, attribution. */

/**
 * Returns the user-facing provider label for a poster.
 * @param {PosterRecord|null} poster Poster record.
 * @returns {string}
 */
window.posterSourceLabel = function (poster) {
  return poster?.source === "tmdb" ? "TMDB" : "";
};

// Mirrors window.pageEscape's own body - a defensive fallback for the rare
// case this file's functions run before page-utils.js has defined it.
function defaultPosterEscape(value) {
  return (window.escapeHtml || window.pageEscape || String)(value ?? "");
}

// Only the single-focus 'detail' variant (a page's own hero poster/portrait,
// never repeated in a list/grid) links out to its stored provider source -
// list/grid thumbnails (card/thumb/hub/winner/progression/...) are a plain,
// unlinked image; the row/card's own title text is already the click target,
// so the thumbnail doesn't need to be a link (internal or external) too.
/**
 * Renders a film poster, linking detail variants to their external source.
 * @param {FilmRecord} film Film carrying the poster.
 * @param {string} [variant] Presentation variant.
 * @param {{priority?: string, hero?: boolean, fallback?: boolean, placeholder?: boolean}} [options] Priority and presentation options.
 * @returns {string}
 */
window.renderFilmPoster = function (film, variant = "card", options = {}) {
  let poster = window.normalizePosterRecord?.(film?.poster);
  if (!poster) {
    if (options.fallback || options.placeholder) {
      let escape = window.pageEscape || defaultPosterEscape;
      return `<figure class="film-poster film-poster--${escape(variant)} film-poster--fallback"><div class="film-poster-placeholder-art" aria-hidden="true">🎬</div></figure>`;
    }
    return "";
  }
  let escape = window.pageEscape || defaultPosterEscape;
  let isPriority =
    options.priority === "high" || options.hero || variant === "detail";
  let imgAttrs = isPriority
    ? 'fetchpriority="high" decoding="async"'
    : 'loading="lazy" decoding="async"';
  let image = `<img src="${escape(poster.url)}" alt="Poster for ${escape(film.title)}" ${imgAttrs}>`;
  if (variant !== "detail")
    return `<figure class="film-poster film-poster--${escape(variant)}">${image}</figure>`;
  let label = window.posterSourceLabel(poster);
  return `<figure class="film-poster film-poster--${escape(variant)}">${
    poster.sourceUrl
      ? `<a href="${escape(poster.sourceUrl)}" target="_blank" rel="noopener noreferrer">${image}</a>`
      : image
  }${
    label
      ? `<figcaption><a href="${escape(poster.sourceUrl)}" target="_blank" rel="noopener noreferrer">${escape(label)}</a></figcaption>`
      : ""
  }</figure>`;
};

// A dozen hand-drawn character sketches (src/assets/portrait-placeholders/)
// standing in for a person with no TMDB portrait. Picked per-person via a
// stable hash of their id (mirrors src/ui/backdrop.js's stablePagePoster),
// not Math.random, so the same person shows the same sketch on every render
// instead of flickering between page loads.
const PORTRAIT_PLACEHOLDER_SKETCHES = [
  "src/assets/portrait-placeholders/amphibian-creature.png",
  "src/assets/portrait-placeholders/cyborg-broken-face.png",
  "src/assets/portrait-placeholders/elephant-musician.png",
  "src/assets/portrait-placeholders/eye-over-dark-towers.png",
  "src/assets/portrait-placeholders/ghostly-mask-lineart.png",
  "src/assets/portrait-placeholders/hal-9000-panel.png",
  "src/assets/portrait-placeholders/hand-drawn-godzilla.png",
  "src/assets/portrait-placeholders/ice-suit-dome.png",
  "src/assets/portrait-placeholders/muzzled-figure.png",
  "src/assets/portrait-placeholders/serious-man-mohawk.png",
  "src/assets/portrait-placeholders/tars-robot.png",
  "src/assets/portrait-placeholders/wrinkled-parasite-torso.png",
];

function stablePortraitPlaceholder(personId) {
  let hash = [...String(personId ?? "")].reduce(
    (value, character) => (value * 31 + character.charCodeAt(0)) >>> 0,
    0,
  );
  return PORTRAIT_PLACEHOLDER_SKETCHES[
    hash % PORTRAIT_PLACEHOLDER_SKETCHES.length
  ];
}

/**
 * Renders a person portrait from the record or portrait store, falling back
 * to a stable placeholder sketch when the person has none.
 * @param {RecipientPerson} person Person to render.
 * @param {string} [variant] Presentation variant.
 * @param {{priority?: string, hero?: boolean, fallback?: boolean, placeholder?: boolean}} [options] Priority and presentation options.
 * @returns {string}
 */
window.renderPersonPortrait = function (
  person,
  variant = "detail",
  options = {},
) {
  let escape = window.pageEscape || defaultPosterEscape;
  let isPriority =
    options.priority === "high" || options.hero || variant === "detail";
  let imgAttrs = isPriority
    ? 'fetchpriority="high" decoding="async"'
    : 'loading="lazy" decoding="async"';
  let portrait =
    window.normalizePosterRecord?.(person?.portrait) ||
    window.normalizePosterRecord?.(state.personPortraits?.[person?.id]);
  if (!portrait) {
    if (!person) return "";
    let sketch = stablePortraitPlaceholder(person.id);
    let image = `<img src="${escape(sketch)}" alt="" ${imgAttrs}>`;
    let figureClass = `person-portrait person-portrait--${escape(variant)} person-portrait--placeholder-sketch`;
    if (variant !== "detail")
      return `<figure class="${figureClass}">${image}</figure>`;
    let personLink = window.personPageUrl?.(person) || "";
    return `<figure class="${figureClass}">${personLink ? `<a href="${escape(personLink)}">${image}</a>` : image}</figure>`;
  }
  let image = `<img src="${escape(portrait.url)}" alt="Portrait of ${escape(person.name)}" ${imgAttrs}>`;
  if (variant !== "detail")
    return `<figure class="person-portrait person-portrait--${escape(variant)}">${image}</figure>`;
  let personLink = window.personPageUrl?.(person) || "";
  return `<figure class="person-portrait person-portrait--${escape(variant)}">${
    personLink ? `<a href="${escape(personLink)}">${image}</a>` : image
  }${
    portrait.sourceUrl
      ? `<figcaption><a href="${escape(portrait.sourceUrl)}" target="_blank" rel="noopener noreferrer">TMDB</a></figcaption>`
      : ""
  }</figure>`;
};

/**
 * Resolves an award's unique recipients to canonical people.
 * @param {AwardRecord} award Award record.
 * @returns {RecipientPerson[]}
 */
window.awardRecipientPeople = function (award) {
  let seen = new Set();
  return window
    .awardRecipients(award)
    .map((recipient) => {
      let canonicalName =
        state.peopleAliases?.[recipient.personId] || recipient.name;
      return window.awardRecipientPerson
        ? window.awardRecipientPerson(window.normalizePersonName(canonicalName))
        : state.peopleById?.[window.normalizePersonName(canonicalName)];
    })
    .filter((person) => person && !seen.has(person.id) && seen.add(person.id));
};

/**
 * Renders recipient portraits for an award, falling back to the film poster.
 * @param {FilmRecord} film Awarded film.
 * @param {AwardRecord} award Award record.
 * @param {string} [variant] Presentation variant.
 * @param {{priority?: string, hero?: boolean, fallback?: boolean, placeholder?: boolean}} [options] Priority and presentation options.
 * @returns {string}
 */
window.renderAwardWinnerImage = function (
  film,
  award,
  variant = "winner",
  options = {},
) {
  let recipients = window.awardRecipients(award);
  if (!recipients.length)
    return window.renderFilmPoster(film, variant, options);
  let people = window.awardRecipientPeople(award);
  let withPortraits = people.filter(
    (person) =>
      window.normalizePosterRecord?.(person.portrait) ||
      window.normalizePosterRecord?.(state.personPortraits?.[person.id]),
  );
  let filmPoster = window.renderFilmPoster(film, variant, options);
  if (!withPortraits.length && filmPoster) return filmPoster;
  let portraits = (withPortraits.length ? withPortraits : people)
    .map((person) => window.renderPersonPortrait(person, variant, options))
    .filter(Boolean)
    .slice(0, 6);
  return portraits.length
    ? `<div class="recipient-portraits recipient-portraits--${variant}${portraits.length === 1 ? " single" : ` multi count-${portraits.length}`}" data-portrait-count="${portraits.length}">${portraits.join("")}</div>`
    : window.renderFilmPoster(film, variant, options);
};

/**
 * Renders recipient portraits for a WINNING official-results nomination,
 * falling back to the film poster - the same shape as renderAwardWinnerImage
 * above, but sourced from the official-results film/people metadata
 * (docs/official-results-file-split-decision.md) instead of the viewer's
 * own archive, so a winner renders an image even for a film/person the
 * viewer never personally added. Nominees stay text-only, matching the
 * personal award board's own winner-only convention - callers only ever
 * invoke this for `nomination.winner === true`.
 * @param {OfficialNomination} nomination Winning nomination.
 * @param {string} [variant] Presentation variant.
 * @param {{priority?: string, hero?: boolean, fallback?: boolean, placeholder?: boolean}} [options] Priority and presentation options.
 * @returns {string}
 */
window.renderOfficialWinnerImage = function (
  nomination,
  variant = "winner",
  options = {},
) {
  let peopleMetadata = window.OSKARS_BUNDLED_OFFICIAL_PEOPLE_METADATA || {};
  let portraits = window
    .splitRecipientNames(nomination?.recipient)
    .map((name) => peopleMetadata[window.normalizePersonName(name)])
    .filter((entry) => entry?.portrait)
    .map((entry) =>
      window.renderPersonPortrait(
        { name: entry.name, portrait: entry.portrait },
        variant,
        options,
      ),
    )
    .filter(Boolean)
    .slice(0, 6);
  if (portraits.length)
    return `<div class="recipient-portraits recipient-portraits--${variant}${portraits.length === 1 ? " single" : ` multi count-${portraits.length}`}" data-portrait-count="${portraits.length}">${portraits.join("")}</div>`;
  let filmMetadata = window.OSKARS_BUNDLED_OFFICIAL_FILM_METADATA || {};
  let film = filmMetadata[nomination?.tmdbId];
  if (!film?.poster) return "";
  return window.renderFilmPoster(
    {
      poster: film.poster,
      title: nomination?.originalTitle || nomination?.sourceTitle,
    },
    variant,
    options,
  );
};

/**
 * Fills the shared site footer's attribution slot once. Was previously its
 * own separate <footer class="data-attribution"> appended to <body> -
 * merged into the one site-wide footer entry-loader.js's
 * renderStaticSiteFooter() creates, so pages don't stack two <footer>
 * elements (issue #587 follow-up).
 */
window.renderPosterAttribution = function () {
  let slot = document.querySelector("[data-footer-attribution]");
  if (!slot || slot.dataset.attributionReady) return;
  slot.dataset.attributionReady = "true";
  slot.innerHTML =
    'Image source: <a href="https://www.themoviedb.org/" target="_blank" rel="noopener noreferrer">TMDB</a>. This product uses the TMDB API but is not endorsed or certified by TMDB.';
};

const MEDIA_FLIP_ICON =
  '<svg class="media-flip-card-icon" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M4 9a8 8 0 0 1 13.7-3.5L20 8"></path><path d="M20 4v4h-4"></path><path d="M20 15a8 8 0 0 1-13.7 3.5L4 16"></path><path d="M4 20v-4h4"></path></svg>';

/**
 * Renders a 2:3 flippable media card that swaps between a front and back image
 * (such as a film poster and its recipient portrait).
 * @param {Object} [options] Flip card faces, variant, trigger, and labels.
 * @param {{url: string, alt: string}} [options.front] Front face image metadata.
 * @param {{url: string, alt: string}} [options.back] Back face image metadata.
 * @param {string} [options.variant] Presentation variant (`card`, `winner`, ...).
 * @param {'hover'|'action'} [options.trigger] Hover-with-click-pin (`hover`) or click-only (`action`).
 * @param {string} [options.flipLabel] Accessible label when showing the front face.
 * @param {string} [options.unflipLabel] Accessible label when showing the back face.
 * @param {string} [options.classes] Additional CSS classes for the flip button.
 * @param {boolean} [options.priority] Whether the front image loads with high fetch priority.
 * @returns {string} Flippable media card HTML, or empty string if either face lacks a URL.
 */
window.renderMediaFlipCard = function (options = {}) {
  let front = options.front;
  let back = options.back;
  if (!front?.url || !back?.url) return "";
  let escape = window.pageEscape || defaultPosterEscape;
  let variant = options.variant || "card";
  let trigger = options.trigger === "action" ? "action" : "hover";
  let flipLabel = String(options.flipLabel || "Flip card").trim();
  let unflipLabel = String(options.unflipLabel || "Flip card back").trim();
  let frontImgAttrs = options.priority
    ? 'fetchpriority="high" decoding="async"'
    : 'loading="lazy" decoding="async"';
  let classes = [
    "film-poster",
    `film-poster--${variant}`,
    "media-flip-card",
    `media-flip-card--${trigger}`,
    ...String(options.classes || "")
      .split(/\s+/)
      .filter(Boolean),
  ].join(" ");
  return `<button type="button" class="${escape(classes)}" data-media-flip data-flip-label="${escape(flipLabel)}" data-unflip-label="${escape(unflipLabel)}" aria-pressed="false" aria-label="${escape(flipLabel)}" title="${escape(flipLabel)}"><span class="media-flip-card-inner"><span class="media-flip-card-face media-flip-card-face--front"><img src="${escape(front.url)}" alt="${escape(front.alt || "")}" ${frontImgAttrs}></span><span class="media-flip-card-face media-flip-card-face--back"><img src="${escape(back.url)}" alt="${escape(back.alt || "")}" loading="lazy" decoding="async"></span></span><span class="media-flip-card-indicator" aria-hidden="true">${MEDIA_FLIP_ICON}</span></button>`;
};

/**
 * Attaches delegated click and pointer-leave handlers for `[data-media-flip]`
 * cards inside a container so clicking, tapping, or pressing Enter/Space flips
 * the card cleanly alongside hover.
 * @param {HTMLElement|Document|null} [root] Container to bind listeners on.
 */
window.wireMediaFlipCards = function (root = document) {
  if (!root || typeof root.addEventListener !== "function") return;
  let marker =
    root === document
      ? document.documentElement
      : /** @type {HTMLElement} */ (root);
  if (marker?.dataset?.mediaFlipWired === "true") return;
  if (marker?.dataset) marker.dataset.mediaFlipWired = "true";

  root.addEventListener("click", (event) => {
    let target = /** @type {HTMLElement|null} */ (event.target);
    let button = target?.closest?.("[data-media-flip]");
    if (!button || !(button instanceof HTMLElement)) return;
    event.preventDefault();
    event.stopPropagation();
    let flipped = button.classList.toggle("is-flipped");
    button.setAttribute("aria-pressed", flipped ? "true" : "false");
    let nextLabel = flipped
      ? button.dataset.unflipLabel || button.dataset.flipLabel
      : button.dataset.flipLabel;
    if (nextLabel) {
      button.setAttribute("aria-label", nextLabel);
      button.setAttribute("title", nextLabel);
    }
    if (!flipped && button.classList.contains("media-flip-card--hover")) {
      button.dataset.flipSuppressHover = "true";
    } else {
      delete button.dataset.flipSuppressHover;
    }
  });

  root.addEventListener(
    "pointerleave",
    (event) => {
      let target = /** @type {HTMLElement|null} */ (event.target);
      if (target?.dataset?.flipSuppressHover) {
        delete target.dataset.flipSuppressHover;
      }
    },
    true,
  );
};
