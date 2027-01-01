/**
 * @file Validates each HTML entry point, paints the lightweight header shell,
 * and loads shared dependencies plus the selected page controller in order.
 */

(function () {
  let entry = document.currentScript?.dataset.entry;
  window.OSKARS_ENTRY = entry;
  // Every script this loader adds carries one shared version, so a browser
  // can never pair a fresh page controller with a stale cached dependency.
  // A deployed artifact stamps the commit onto this loader's own tag
  // (scripts/package-artifact.py); a local dev server sends no cache
  // headers at all, so there every page load is its own version.
  let assetVersion =
    new URL(
      document.currentScript?.src || window.location.href,
    ).searchParams.get("v") ||
    (["localhost", "127.0.0.1", ""].includes(window.location.hostname)
      ? String(Date.now())
      : "");
  // Trophy pages load this instead of the bundle; see loadDependency().
  const COLLECTION_TROPHY_SOURCE = "src/core/collection-trophies-source.js";
  let pageEntries = new Set([
    "home",
    "data",
    "profile",
    "user",
    "build",
    "award",
    "rate-watched",
    "tier-watchlist",
    "film",
    "person",
    "people",
    "directors",
    "subject",
    "category",
    "categories",
    "period",
    "periods",
    "tags",
    "tag",
    "discover",
    "franchises",
    "franchise",
    "watchlist-merge",
    "local-rank-merge",
    "ranking-review",
    "merge",
    "rankings",
    "rank-year",
    "awards-year",
    "compare",
    "presentation",
    "community",
    "completion",
    "trophies",
    "stats",
    "projects",
    "project",
    "collections",
    "custom-collections",
    "collection",
    "films",
  ]);
  if (!pageEntries.has(entry))
    throw new Error(`Unknown application entry: ${entry}`);

  // Light/dark/papyrus cycle (issue #152); papyrus is only ever reached by
  // explicit toggle, never inferred from prefers-color-scheme.
  // Duplicated verbatim in src/ui/site-header.js (this file paints the
  // header synchronously before site-header.js loads, so it can't depend on
  // that later copy) - keep both in sync on any theme change.
  let THEME_CYCLE = ["light", "dark", "papyrus"];
  let THEME_ICON = { light: "☾", dark: "🔥", papyrus: "☀" };

  function preferredTheme() {
    try {
      let saved = localStorage.getItem("oskars-theme");
      if (THEME_CYCLE.includes(saved)) return saved;
    } catch (err) {}
    return window.matchMedia?.("(prefers-color-scheme: dark)").matches
      ? "dark"
      : "light";
  }

  function preferredPosterGrid() {
    try {
      return localStorage.getItem("oskars-poster-grid") === "on";
    } catch (err) {
      return false;
    }
  }

  function preferredPosterBackdrop() {
    try {
      return localStorage.getItem("oskars-poster-backdrop") === "on";
    } catch (err) {
      return false;
    }
  }

  // Mirrors src/ui/site-header.js's currentSection(), keyed by entry.
  function currentSection() {
    if (entry === "period") return "browse";
    if (
      [
        "build",
        "award",
        "rate-watched",
        "tier-watchlist",
        "rank-year",
        "awards-year",
      ].includes(entry)
    )
      return "build";
    if (
      [
        "rankings",
        "merge",
        "watchlist-merge",
        "local-rank-merge",
        "ranking-review",
      ].includes(entry)
    )
      return "build";
    if (
      [
        "films",
        "periods",
        "categories",
        "category",
        "collections",
        "custom-collections",
        "collection",
        "directors",
        "franchises",
        "franchise",
        "tags",
        "tag",
        "people",
      ].includes(entry)
    )
      return "browse";
    if (entry === "project" || entry === "projects") return "projects";
    if (entry === "community") return "community";
    if (entry === "home") return "home";
    return "";
  }

  // "oskars-locale" is written here as a literal, not via
  // window.OSKARS_LOCALE_KEY (src/ui/i18n.js) - this runs before i18n.js
  // has loaded (this function and the language-toggle handler below fire
  // from the pre-hydration header render), so that constant doesn't exist
  // yet. Keep this literal in sync with OSKARS_LOCALE_KEY's value by hand.
  function initialLocale() {
    try {
      return localStorage.getItem("oskars-locale") === "sv" ? "sv" : "en";
    } catch (err) {
      return "en";
    }
  }

  function renderStaticSiteHeader() {
    let header = document.querySelector(".app-header");
    if (!header || header.dataset.siteHeaderReady) return;
    let active = currentSection();
    let locale = initialLocale();
    let text = {
      home: locale === "sv" ? "Hem" : "Home",
      buildOskars: locale === "sv" ? "Bygg" : "Build",
      award: locale === "sv" ? "Belöna" : "Award",
      rankings: locale === "sv" ? "Rangordna" : "Rank",
      projects: locale === "sv" ? "Projekt" : "Projects",
      browse: locale === "sv" ? "Bläddra" : "Browse",
      periods: locale === "sv" ? "Perioder" : "Periods",
      categories: locale === "sv" ? "Kategorier" : "Categories",
      collections: locale === "sv" ? "Samlingar" : "Collections",
      films: locale === "sv" ? "Filmer" : "Films",
      search: locale === "sv" ? "Sök" : "Search",
      searchAria: locale === "sv" ? "Sök i The Oskars" : "Search The Oskars",
      languageNext: locale === "sv" ? "EN" : "SV",
      languageAria: locale === "sv" ? "Switch to English" : "Switch to Swedish",
      menuAria: locale === "sv" ? "Öppna sidkatalog" : "Open site directory",
      menuTitle: locale === "sv" ? "Sidkatalog" : "Site directory",
      posterGridAria:
        locale === "sv" ? "Växla endast affischer" : "Toggle posters only",
      posterBackdropShow:
        locale === "sv" ? "Visa affischbakgrund" : "Show poster backdrop",
      posterBackdropHide:
        locale === "sv" ? "Dölj affischbakgrund" : "Hide poster backdrop",
      archiveProjections:
        locale === "sv" ? "Arkivprojektioner" : "Archive projections",
      admin: "Admin",
      discover: locale === "sv" ? "Upptäck" : "Discover",
      compare: locale === "sv" ? "Jämför" : "Compare",
      community: locale === "sv" ? "Gemenskap" : "Community",
      showcase: locale === "sv" ? "Utställning" : "Showcase",
      completion: locale === "sv" ? "Färdigställande" : "Completion",
      trophies: locale === "sv" ? "Troféer" : "Trophies",
      statistics: locale === "sv" ? "Statistik" : "Statistics",
      people: locale === "sv" ? "Personer" : "People",
      data: "Data",
      profile: locale === "sv" ? "Profil" : "Profile",
      quickAddTitle:
        locale === "sv"
          ? "Lägg till film eller logga sedd"
          : "Add film or log watch",
      rateWatched: locale === "sv" ? "Betygsätt sett" : "Rate watched",
      tierWatchlist:
        locale === "sv" ? "Sätt watchlist-tier" : "Set watchlist tier",
    };
    // Build is owner-only; the runtime-mode gate removes it once resolved.
    let navItems = [
      ["home", text.home, "index.html"],
      ["build", text.buildOskars, "build.html"],
      ["projects", text.projects, "projects.html"],
      ["browse", text.browse, "films.html"],
    ];
    let primary = navItems
      .map(([section, label, href]) => {
        let current = active === section;
        return `<a class="primary-nav-link${current ? " is-active" : ""}" href="${href}"${current ? ' aria-current="page"' : ""}>${label}</a>`;
      })
      .join("");
    let theme = preferredTheme();
    document.documentElement.dataset.theme = theme;
    let posterGrid = preferredPosterGrid();
    if (posterGrid) document.documentElement.dataset.posterGrid = "on";
    let posterBackdrop = preferredPosterBackdrop();
    if (posterBackdrop) document.documentElement.dataset.posterBackdrop = "on";
    document.documentElement.lang = locale;
    header.dataset.siteHeaderReady = "shell";
    header.removeAttribute("data-site-header-pending");
    header.innerHTML = `<a class="app-brand" href="index.html">The Oskars</a>
    <div class="app-header-actions">
      <nav class="app-primary-nav" aria-label="Primary">${primary}</nav>
      <form class="site-search" role="search" data-site-search>
        <input type="search" autocomplete="off" placeholder="${text.search}" aria-label="${text.searchAria}" data-site-search-input>
        <div class="site-search-results" data-site-search-results hidden></div>
      </form>
      <button class="quick-add-toggle" type="button" data-quick-add-toggle title="${text.quickAddTitle}" aria-label="${text.quickAddTitle}">＋</button>
      <button class="language-toggle" type="button" data-language-toggle aria-label="${text.languageAria}">${text.languageNext}</button>
      <button class="theme-toggle" type="button" data-theme-toggle title="Switch color theme" aria-label="Switch color theme">${THEME_ICON[theme] || "☾"}</button>
      <button class="poster-grid-toggle" type="button" data-poster-grid-toggle aria-pressed="${posterGrid ? "true" : "false"}" title="${text.posterGridAria}" aria-label="${text.posterGridAria}">🖼️</button>
      <button class="poster-backdrop-toggle" type="button" data-poster-backdrop-toggle aria-pressed="${posterBackdrop ? "true" : "false"}" title="${posterBackdrop ? text.posterBackdropHide : text.posterBackdropShow}" aria-label="${posterBackdrop ? text.posterBackdropHide : text.posterBackdropShow}">🎞️</button>
      <div class="auth-status" data-auth-status aria-live="polite"></div>
      <details class="site-menu">
        <summary aria-label="${text.menuAria}" title="${text.menuTitle}"><span></span><span></span><span></span></summary>
        <div class="site-menu-panel">
          <section><h2>${text.browse}</h2><div class="site-menu-links"><a href="films.html">${text.films}</a><a href="periods.html">${text.periods}</a><a href="categories.html">${text.categories}</a><a href="collections.html">${text.collections}</a><a href="people.html">${text.people}</a></div></section>
          <section><h2>${text.archiveProjections}</h2><div class="site-menu-links"><a href="community.html">${text.community}</a><a href="discover.html">${text.discover}</a><a href="compare.html">${text.compare}</a><a href="presentation.html">${text.showcase}</a><a href="completion.html">${text.completion}</a><a href="trophies.html">${text.trophies}</a><a href="stats.html">${text.statistics}</a></div></section>
          <section data-site-menu-owner><h2>${text.buildOskars}</h2><div class="site-menu-links"><a href="build.html">${locale === "sv" ? "Översikt" : "Overview"}</a><a href="rate-watched.html">${text.rateWatched}</a><a href="tier-watchlist.html">${text.tierWatchlist}</a><a href="rankings.html">${text.rankings}</a><a href="award.html">${text.award}</a></div></section>
          <section data-site-menu-owner><h2>${text.admin}</h2><div class="site-menu-links"><a href="data.html">${text.data}</a><a href="profile.html">${text.profile}</a></div></section>
        </div>
      </details>
    </div>`;
    header
      .querySelector("[data-theme-toggle]")
      ?.addEventListener("click", (event) => {
        let current = document.documentElement.dataset.theme;
        let index = THEME_CYCLE.indexOf(current);
        let next = THEME_CYCLE[(index + 1) % THEME_CYCLE.length] || "dark";
        document.documentElement.dataset.theme = next;
        try {
          localStorage.setItem("oskars-theme", next);
        } catch (err) {}
        event.currentTarget.textContent = THEME_ICON[next] || "☾";
      });
    header
      .querySelector("[data-language-toggle]")
      ?.addEventListener("click", () => {
        // Same "oskars-locale" literal as initialLocale() above, same reason.
        try {
          localStorage.setItem("oskars-locale", locale === "sv" ? "en" : "sv");
        } catch (err) {}
        window.location?.reload?.();
      });
    let escapeHeaderText = (value) =>
      String(value ?? "").replace(
        /[&<>"']/g,
        (character) =>
          ({
            "&": "&amp;",
            "<": "&lt;",
            ">": "&gt;",
            '"': "&quot;",
            "'": "&#39;",
          })[character],
      );
    window.pageEscape = window.escapeHtml = escapeHeaderText;
    let signedInHeaderAccountHtml = (user, displayName) => {
      let name = String(displayName || user?.email || "Profile").trim();
      let initial = Array.from(name)[0]?.toLocaleUpperCase() || "?";
      let candidateAvatar =
        user?.user_metadata?.avatar_url || user?.user_metadata?.picture || "";
      let avatar = /^https:\/\//i.test(candidateAvatar)
        ? `<img src="${escapeHeaderText(candidateAvatar)}" alt="" referrerpolicy="no-referrer">`
        : `<span aria-hidden="true">${escapeHeaderText(initial)}</span>`;
      return `<div class="auth-status-account"><a class="auth-status-profile" href="profile.html" title="${escapeHeaderText(name)}"><span class="auth-status-avatar">${avatar}</span><span class="auth-status-name">${escapeHeaderText(name)}</span></a><button class="auth-status-sign-out" type="button" data-supabase-sign-out aria-label="Sign out" title="Sign out"><svg aria-hidden="true" viewBox="0 0 20 20"><path d="M8 4H4.8A1.8 1.8 0 0 0 3 5.8v8.4A1.8 1.8 0 0 0 4.8 16H8M12.5 6.5 16 10l-3.5 3.5M7 10h9"/></svg></button></div>`;
    };
    window.renderStaticHeaderAuth = async function () {
      let status = header.querySelector("[data-auth-status]");
      if (!status) return;
      if (!window.resolveSupabaseAuthState) return;
      let auth = await window.resolveSupabaseAuthState();
      if (auth?.status !== "signed-in" || !auth.user?.id) {
        status.innerHTML =
          '<div class="auth-status-sign-in" data-supabase-sign-in></div>';
        window.renderGoogleSignInButtonForSupabase?.(
          status.querySelector("[data-supabase-sign-in]"),
        );
        return;
      }
      let profile = await window.loadSupabaseProfile?.().catch(() => null);
      let name =
        profile?.display_name ||
        auth.user.user_metadata?.full_name ||
        auth.user.user_metadata?.name ||
        auth.user.email ||
        "Profile";
      status.innerHTML = signedInHeaderAccountHtml(auth.user, name);
      status
        .querySelector("[data-supabase-sign-out]")
        ?.addEventListener("click", async (event) => {
          event.currentTarget.disabled = true;
          await window.signOutOfSupabase?.();
          window.location.reload();
        });
    };
    // Not window.onSupabaseAuthChange?.(...) here: this runs before
    // src/core/supabase-client.js (the only place that global is ever
    // defined) has loaded, so a registration attempt at this point is
    // always a no-op. src/ui/site-header.js re-registers the identical
    // callback later, once supabase-client.js is actually loaded, and is
    // the registration that does the real work.
  }

  // Rendered unconditionally alongside the header, before the account gate
  // or any hydration - so the Privacy Notice link is always present, signed
  // in or out, gated or not (issue #587 follow-up: it was previously only
  // linked from the sign-in gate and profile page, not reachable from
  // every page the way a footer disclosure normally is). Relies on
  // src/ui/privacy-notice.js's global [data-privacy-notice-trigger]
  // delegation, loaded a few lines into the async flow below on every
  // entry - the same trigger the gate and profile links already use.
  //
  // The single site-wide footer object: this is the only place that
  // creates document.body's <footer class="app-footer">. Anything else
  // that wants a footer entry (src/ui/posters.js's TMDB attribution is the
  // other current one) fills the empty [data-footer-attribution] slot
  // below instead of creating a second, competing <footer> - two stacked
  // footers was the actual bug an owner screenshot caught here.
  function renderStaticSiteFooter() {
    if (document.querySelector(".app-footer")) return;
    let footer = document.createElement("footer");
    footer.className = "app-footer";
    footer.innerHTML = `<div class="app-footer-links"><a href="privacy.html" data-privacy-notice-trigger>Privacy notice</a></div><div class="app-footer-attribution" data-footer-attribution></div>`;
    document.body.appendChild(footer);
  }

  renderStaticSiteHeader();
  renderStaticSiteFooter();

  // Loaded and rendered before anything else, on every page, so the header is
  // always the first thing painted regardless of how much the rest of a page's
  // dependency chain has to load (previously home/editor/data only rendered the
  // header from their own page script, i.e. after the *entire* list below).
  window.OSKARS_STATS_COMPACT = entry === "stats";
  // Period pages can enter Watchlist on startup or through the view switcher.
  // Only direct Watchlist visits skip initial archive hydration; the controller
  // also needs the compact reader available after a Watched-only startup.
  window.OSKARS_PERIOD_WATCHLIST_COMPACT = entry === "period";
  window.OSKARS_WATCHLIST_COMPACT =
    window.OSKARS_PERIOD_WATCHLIST_COMPACT &&
    new URLSearchParams(window.location.search).get("view") === "watchlist";
  // Compact Completion cutover (issue #597 expansion): official-results,
  // award-bracket, and watch-goal completion paint fast from a compact
  // read; directors/franchises/projects ("known collections") loads once
  // background full hydration completes.
  window.OSKARS_COMPLETION_COMPACT = entry === "completion";
  // film.html compact-read cutover (issues #617, #879): a bookmarked/direct
  // film.html?id=<filmId> or ?tmdb=<tmdbId> visit gets a fast initial paint
  // from a one-film-scoped read instead of eager full archive hydration.
  window.OSKARS_FILM_COMPACT =
    entry === "film" &&
    Boolean(
      new URLSearchParams(window.location.search).get("id") ||
      new URLSearchParams(window.location.search).get("tmdb"),
    );
  // films.html paged in Postgres (issue #642): read_film_catalog_page()
  // serves the browse; the complete archive loads only for a filter or tool
  // that needs it.
  window.OSKARS_FILMS_COMPACT = entry === "films";
  // person.html compact-read cutover (issue #633): a canonical
  // person.html?id=<people.id uuid> visit reads only that person's slice
  // of the archive. A legacy name-slug URL keeps the complete read (it
  // needs the people index to find the person at all) and redirects to the
  // uuid form, so the next visit is compact.
  window.OSKARS_PERSON_COMPACT =
    entry === "person" &&
    /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(
      new URLSearchParams(window.location.search).get("id") || "",
    );
  // Hydrated entries that read only part of the archive (issues #633, #679):
  // ensureOskarsData() fetches just these domains unless the session cache
  // already holds them. They are focused-shell entries, so header search
  // and previews still load the complete archive on demand.
  let hydrationDomainsByEntry = {
    period:
      new URLSearchParams(window.location.search).get("view") === "shared"
        ? [
            "watched",
            "rankings",
            "personalAwards",
            "franchises",
            "catalogFilms",
          ]
        : ["watched", "rankings", "personalAwards"],
    categories: ["watched", "rankings", "personalAwards"],
    periods: ["watched", "rankings", "personalAwards"],
    stats: ["watched", "personalAwards"],
    trophies: [
      "watched",
      "watchlist",
      "rankings",
      "personalAwards",
      "franchises",
      "people",
    ],
    completion: [
      "watched",
      "watchlist",
      "rankings",
      "personalAwards",
      "franchises",
      "people",
      "ownProjects",
    ],
    film: [
      "watched",
      "rankings",
      "personalAwards",
      "franchises",
      "people",
      "ownProjects",
    ],
    // Watchlist and catalog people edges come from
    // read_people_directory_edges() instead (src/pages/people.js).
    people: ["watched", "rankings", "personalAwards", "people"],
    // Loaded by collections.js itself: everything but the shared film
    // catalog, whose director edges come from read_people_directory_edges().
    collections: [
      "watched",
      "watchlist",
      "rankings",
      "personalAwards",
      "franchises",
      "people",
    ],
    // Archive-wide pages that never read the shared film catalog itself,
    // only through the people index: its catalog half comes from
    // read_people_directory_edges() (peopleEdgeEntries below).
    discover: ["watched", "rankings", "personalAwards", "people"],
    compare: ["watched", "rankings", "personalAwards", "franchises", "people"],
    presentation: [
      "watched",
      "watchlist",
      "rankings",
      "personalAwards",
      "franchises",
      "people",
    ],
    // Role/song pages come from the people index's award credits; the
    // people edges make its person links match the complete archive's.
    subject: ["watched", "rankings", "personalAwards", "people"],
    // Personal award history plus official results (read separately);
    // recipient links and portraits use the people index as on subject.
    category: ["watched", "rankings", "personalAwards", "people"],
    directors: [
      "watched",
      "rankings",
      "personalAwards",
      "people",
      "ownProjects",
    ],
    // Only watchlist rows whose film carries a tag.
    tags: ["watched", "rankings", "taggedWatchlist", "ownProjects"],
    // Only watchlist rows whose film is in a franchise.
    franchises: [
      "watched",
      "rankings",
      "franchises",
      "franchiseWatchlist",
      "ownProjects",
    ],
    // Loaded by franchise.js itself, after its account gate; personal
    // awards feed the wins/nominations/score sorts and the awards view.
    franchise: [
      "watched",
      "rankings",
      "personalAwards",
      "franchises",
      "franchiseWatchlist",
      "catalogFilms",
      "ownProjects",
    ],
  };
  let entryHydrationDomains = hydrationDomainsByEntry[entry] || null;
  window.OSKARS_ENTRY_HYDRATION_DOMAINS = entryHydrationDomains;
  let focusedShellEntries = new Set([
    "data",
    "profile",
    "user",
    "home",
    "community",
    "categories",
    "periods",
    "tags",
    "trophies",
    "franchises",
    "subject",
    "directors",
    "collections",
    "people",
    "discover",
    "category",
    "presentation",
    "compare",
    "stats",
    "films",
    "completion",
    "film",
    "period",
    // Dedicated editors keep their scoped reads at startup; shared header
    // interactions hydrate the complete account archive on demand.
    "build",
    "award",
    "rank-year",
    "awards-year",
    "ranking-review",
    "rate-watched",
    "tier-watchlist",
    "watchlist-merge",
    "local-rank-merge",
    "merge",
    "rankings",
    ...(entryHydrationDomains ? [entry] : []),
    ...(window.OSKARS_PERSON_COMPACT ? ["person"] : []),
  ]);
  let headerDependencies = [
    // Hydrated entries need bundled defaults before state creation. Focused
    // entries restore them when the deferred archive is reshaped - except
    // compact Completion, which keeps this eager: unlike Stats (one known
    // source, gated on its own compact hasLiveAcademy flag) it can show
    // any number of official sources, several of which may have no live
    // ceremony data at all and rely entirely on this bundled fallback:
    // deferring it produced a real, confirmed regression (real-browser
    // verification showed sources like Cannes/Guldbaggen silently missing
    // from the compact view's official-results summary). Person and
    // category pages show official results for the same reason. Data keeps
    // them for its direct post-import archive refresh.
    ...(focusedShellEntries.has(entry) &&
    entry !== "data" &&
    entry !== "completion" &&
    entry !== "person" &&
    entry !== "category" &&
    entry !== "period"
      ? []
      : ["src/generated/bundled-official-results.js"]),
    "src/core/state-shape.js",
    "src/domain/category-order.js",
    "src/domain/period-thresholds.js",
    "src/core/urls.js",
    "src/ui/page-utils.js",
    "src/ui/i18n.js",
    "src/ui/archive-indexes.js",
    ...(focusedShellEntries.has(entry) ? ["src/core/focused-shell.js"] : []),
    "src/ui/site-header.js",
    "src/ui/quick-add-modal.js",
  ];

  let dependencies = [
    ...(entry === "data" ? ["src/ui/browser-downloads.js"] : []),
    "src/core/canonical-data.js",
    "src/core/edit-log.js",
    "src/core/state.js",
    "src/domain/film-matching.js",
    "src/domain/film-filters.js",
    "src/domain/credits.js",
    "src/domain/tags.js",
    "src/domain/awards.js",
    ...(entry === "completion"
      ? ["src/domain/award-bracket-completion.js"]
      : []),
    ...(["trophies", "person", "franchise", "collection", "user"].includes(
      entry,
    )
      ? [
          COLLECTION_TROPHY_SOURCE,
          "src/domain/trophies.js",
          "src/ui/medal-canvas.js",
          "src/ui/trophies.js",
        ]
      : []),
    ...(["completion", "project", "trophies"].includes(entry)
      ? ["src/domain/watch-goals.js"]
      : []),
    ...(entry === "completion" ? ["src/domain/supabase-completion.js"] : []),
    ...(["film", "period", "data", "awards-year"].includes(entry)
      ? ["src/domain/nomination-plans.js"]
      : []),
    "src/domain/franchises.js",
    "src/domain/collection-awards.js",
    "src/domain/official-completion.js",
    "src/generated/canonical-lists.js",
    "src/domain/canonical-lists.js",
    ...(["period", "category", "stats"].includes(entry)
      ? ["src/domain/official-comparison.js"]
      : []),
    ...(entry === "person"
      ? ["src/domain/official-people.js", "src/domain/person-hero.js"]
      : []),
    ...([
      "period",
      "category",
      "stats",
      "completion",
      "film",
      "person",
      "films",
    ].includes(entry)
      ? ["src/domain/supabase-official-results-hydration.js"]
      : []),
    "src/domain/projects.js",
    "src/domain/watch-queue.js",
    ...(entry === "home" ? ["src/domain/home-dashboard.js"] : []),
    ...(entry === "collections" ? ["src/domain/collections-hub.js"] : []),
    ...(entry === "films"
      ? ["src/domain/film-catalog.js", "src/domain/collection-filters.js"]
      : []),
    "src/domain/local-rank.js",
    "src/domain/merge-order.js",
    "src/domain/watched-films.js",
    "src/domain/letterboxd-intake.js",
    "src/domain/watched-ratings.js",
    "src/domain/posters.js",
    ...([
      "build",
      "award",
      "rate-watched",
      "tags",
      "franchises",
      "directors",
      "people",
      "projects",
      "project",
      "periods",
      "collections",
      "categories",
    ].includes(entry)
      ? ["src/ui/poster-deck.js"]
      : []),
    "src/domain/poster-selection.js",
    "src/domain/image-providers.js",
    "src/domain/image-batches.js",
    "src/domain/tmdb-link-check.js",
    ...(["film", "period", "data", "rate-watched", "build"].includes(entry)
      ? [
          "src/domain/film-metadata-editing.js",
          "src/domain/all-time-ranking.js",
          "src/domain/award-placement-editing.js",
        ]
      : []),
    ...(entry === "rank-year"
      ? ["src/domain/all-time-ranking.js", "src/domain/ranking-consistency.js"]
      : []),
    ...(entry === "awards-year"
      ? [
          "src/domain/film-metadata-editing.js",
          "src/domain/award-placement-editing.js",
        ]
      : []),
    ...(entry === "ranking-review"
      ? [
          "src/domain/film-metadata-editing.js",
          "src/domain/all-time-ranking.js",
          "src/domain/award-placement-editing.js",
          "src/domain/ranking-consistency.js",
        ]
      : []),
    ...(entry === "period"
      ? ["src/domain/ranking-consistency.js", "src/domain/award-stories.js"]
      : []),
    ...(entry === "period" ? ["src/domain/decade-merge.js"] : []),
    ...(entry === "periods" ? ["src/domain/merge-check.js"] : []),
    ...(["data", "awards-year"].includes(entry) ? ["src/domain/films.js"] : []),
    "src/domain/stats.js",
    ...(entry === "community" ? ["src/domain/community.js"] : []),
    ...(entry === "compare" ? ["src/domain/compare-targets.js"] : []),
    ...(entry === "presentation" ? ["src/domain/presentation-packs.js"] : []),
    "src/domain/people/index.js",
    "src/domain/shared-film-archive.js",
    "src/domain/people/subjects.js",
    "src/core/aggregates.js",
    "src/domain/watchlists.js",
    "src/ui/country.js",
    "src/ui/film-rating.js",
    "src/ui/sort-keys.js",
    "src/ui/people-credits.js",
    "src/ui/scroll-affordance.js",
    "src/ui/collapsibles.js",
    "src/ui/award-credit.js",
    "src/ui/pagination.js",
    "src/ui/leaderboard.js",
    "src/ui/detail-scaffold.js",
    "src/ui/navigation.js",
    "src/ui/view-state.js",
    "src/ui/order-edit.js",
    "src/ui/film-card.js",
    "src/ui/film-table.js",
    "src/ui/progression.js",
    "src/ui/supabase-entity-note.js",
    "src/ui/search.js",
    "src/ui/posters.js",
    "src/ui/backdrop.js",
    ...(entry === "data"
      ? ["src/imports/import-report.js", "src/imports/import-summary.js"]
      : entry === "profile"
        ? ["src/imports/import-report.js", "src/imports/import-summary.js"]
        : []),
    ...(entry === "period"
      ? [
          "src/ui/watchlist-bulk-tier.js",
          "src/pages/period/navigation.js",
          "src/pages/period/highlights.js",
          "src/pages/period/award-view.js",
          "src/pages/period/film-view.js",
          "src/pages/period/official-results-view.js",
          "src/pages/period/watchlist-view.js",
        ]
      : []),
    ...(entry === "compare" ? ["src/pages/compare/panels.js"] : []),
    ...(entry === "data"
      ? [
          "src/imports/import-proposals.js",
          "src/imports/zip.js",
          "src/imports/letterboxd.js",
          "src/imports/imdb.js",
        ]
      : entry === "profile"
        ? ["src/imports/import-proposals.js"]
        : []),
    "src/ui/storage-status.js",
    "src/core/bootstrap.js",
  ];

  // Supabase-backed workflows own their data loading and persistence, so the
  // Legacy window.state application stack above is not part of their page
  // contract. Keep the shared-header search usable (state.js supplies its
  // text normalizer; tags.js supplies the one non-optional index it calls),
  // then load only the UI/domain helpers each controller actually invokes.
  // Every list here omitted src/ui/scroll-affordance.js (found via #447's
  // responsive-audit repair) - the giant legacy `dependencies` array below
  // carries it for every other entry, but these 9 pages load only this
  // trimmed list, so their mobile primary nav never got the horizontal-
  // overflow scroll affordance at all. Added uniformly rather than only to
  // a single entry the audit happens to exercise.
  let supabaseEntryDependencies = {
    home: [
      "src/core/state.js",
      "src/domain/stats.js",
      "src/ui/film-table.js",
      "src/domain/tags.js",
      "src/domain/posters.js",
      "src/ui/film-rating.js",
      "src/ui/posters.js",
      "src/ui/people-credits.js",
      "src/ui/leaderboard.js",
      "src/ui/collapsibles.js",
      "src/ui/detail-scaffold.js",
      "src/ui/search.js",
      "src/ui/scroll-affordance.js",
      "src/ui/backdrop.js",
      "src/domain/watch-queue.js",
      "src/domain/letterboxd-intake.js",
      "src/domain/watchlists.js",
      "src/domain/supabase-home.js",
    ],
    "rate-watched": [
      "src/core/state.js",
      "src/core/urls.js",
      "src/domain/tags.js",
      "src/domain/posters.js",
      "src/ui/film-rating.js",
      "src/ui/posters.js",
      "src/ui/detail-scaffold.js",
      "src/ui/search.js",
      "src/ui/scroll-affordance.js",
      "src/ui/supabase-queue-page.js",
    ],
    "tier-watchlist": [
      "src/core/state.js",
      "src/core/urls.js",
      "src/domain/tags.js",
      "src/domain/posters.js",
      "src/domain/watchlists.js",
      "src/ui/film-table.js",
      "src/ui/posters.js",
      "src/ui/detail-scaffold.js",
      "src/ui/search.js",
      "src/ui/scroll-affordance.js",
      "src/ui/supabase-queue-page.js",
    ],
    "watchlist-merge": [
      "src/core/state.js",
      "src/domain/tags.js",
      "src/domain/merge-order.js",
      "src/ui/sort-keys.js",
      "src/domain/watchlists.js",
      "src/ui/detail-scaffold.js",
      "src/ui/film-table.js",
      "src/ui/search.js",
      "src/ui/scroll-affordance.js",
    ],
    "local-rank-merge": [
      "src/core/state.js",
      "src/domain/tags.js",
      "src/domain/merge-order.js",
      "src/ui/sort-keys.js",
      "src/ui/detail-scaffold.js",
      "src/ui/search.js",
      "src/ui/scroll-affordance.js",
    ],
    merge: [
      "src/core/state.js",
      "src/domain/tags.js",
      "src/domain/merge-order.js",
      "src/ui/sort-keys.js",
      "src/domain/watchlists.js",
      "src/ui/film-rating.js",
      "src/ui/detail-scaffold.js",
      "src/ui/film-table.js",
      "src/ui/search.js",
      "src/ui/scroll-affordance.js",
    ],
    "ranking-review": [
      "src/core/state.js",
      "src/ui/film-rating.js",
      "src/ui/detail-scaffold.js",
      "src/ui/scroll-affordance.js",
    ],
    rankings: [
      "src/core/state.js",
      "src/domain/tags.js",
      "src/domain/merge-order.js",
      "src/ui/sort-keys.js",
      "src/domain/watchlists.js",
      "src/ui/film-rating.js",
      "src/ui/detail-scaffold.js",
      "src/ui/navigation.js",
      "src/ui/film-table.js",
      "src/ui/search.js",
      "src/ui/scroll-affordance.js",
    ],
    stats: [
      "src/domain/people/index.js",
      "src/domain/credits.js",
      "src/core/state.js",
      "src/domain/film-matching.js",
      "src/domain/awards.js",
      "src/ui/film-rating.js",
      "src/ui/country.js",
      "src/domain/stats.js",
      "src/domain/official-completion.js",
      "src/domain/official-comparison.js",
      "src/domain/supabase-record-projection.js",
      "src/domain/supabase-stats.js",
      "src/ui/leaderboard.js",
      "src/ui/detail-scaffold.js",
      "src/ui/scroll-affordance.js",
    ],
    profile: [
      "src/ui/browser-downloads.js",
      "src/core/state.js",
      "src/ui/storage-status.js",
      "src/ui/scroll-affordance.js",
    ],
    user: [
      "src/core/canonical-data.js",
      "src/core/state.js",
      "src/domain/community.js",
      "src/domain/watchlists.js",
      "src/ui/film-card.js",
      "src/ui/film-rating.js",
      "src/ui/posters.js",
      "src/ui/country.js",
      "src/ui/detail-scaffold.js",
      "src/ui/scroll-affordance.js",
    ],
    "rank-year": [
      "src/core/state.js",
      "src/domain/watchlists.js",
      "src/ui/film-table.js",
      "src/ui/film-rating.js",
      "src/ui/pagination.js",
      "src/ui/detail-scaffold.js",
      "src/ui/scroll-affordance.js",
    ],
    "awards-year": [
      "src/core/state.js",
      "src/ui/film-rating.js",
      "src/domain/awards.js",
      "src/domain/supabase-period-ballots.js",
      // Finish category reviews the category with the award consistency rules.
      "src/domain/merge-check.js",
      "src/domain/people/index.js",
      "src/domain/credits.js",
      "src/domain/posters.js",
      "src/domain/image-providers.js",
      "src/domain/tmdb-credit-jobs.js",
      "src/ui/country.js",
      "src/ui/award-credit.js",
      "src/ui/detail-scaffold.js",
      "src/ui/scroll-affordance.js",
    ],
    award: [
      "src/core/state.js",
      "src/domain/credits.js",
      "src/domain/people/index.js",
      "src/ui/poster-deck.js",
      "src/ui/detail-scaffold.js",
      "src/ui/scroll-affordance.js",
      "src/domain/award-hub.js",
    ],
    build: [
      "src/core/state.js",
      // Collection ceremonies match director ballots by normalized name too.
      "src/domain/credits.js",
      "src/domain/people/index.js",
      "src/ui/poster-deck.js",
      "src/ui/detail-scaffold.js",
      "src/ui/scroll-affordance.js",
    ],
    community: [
      "src/core/canonical-data.js",
      "src/core/state.js",
      "src/domain/category-order.js",
      "src/domain/awards.js",
      "src/domain/posters.js",
      "src/domain/community.js",
      "src/ui/posters.js",
      "src/ui/detail-scaffold.js",
      "src/ui/scroll-affordance.js",
    ],
    categories: [
      "src/core/state.js",
      "src/domain/posters.js",
      "src/ui/posters.js",
      "src/ui/poster-deck.js",
      "src/ui/detail-scaffold.js",
      "src/ui/scroll-affordance.js",
      "src/domain/supabase-archive-index.js",
    ],
    periods: [
      "src/core/state.js",
      "src/domain/posters.js",
      "src/ui/posters.js",
      "src/ui/poster-deck.js",
      "src/ui/detail-scaffold.js",
      "src/ui/scroll-affordance.js",
      "src/domain/supabase-archive-index.js",
    ],
    tags: [
      "src/core/state.js",
      "src/domain/tags.js",
      "src/domain/posters.js",
      "src/domain/stats.js",
      "src/domain/projects.js",
      "src/ui/film-rating.js",
      "src/ui/sort-keys.js",
      "src/ui/navigation.js",
      "src/ui/film-card.js",
      "src/ui/posters.js",
      "src/ui/poster-deck.js",
      "src/ui/pagination.js",
      "src/ui/detail-scaffold.js",
      "src/ui/scroll-affordance.js",
      "src/domain/supabase-archive-index.js",
    ],
    trophies: [
      COLLECTION_TROPHY_SOURCE,
      "src/core/state.js",
      "src/generated/canonical-lists.js",
      "src/domain/canonical-lists.js",
      "src/domain/film-matching.js",
      "src/domain/credits.js",
      "src/domain/posters.js",
      "src/domain/trophies.js",
      "src/ui/posters.js",
      "src/ui/detail-scaffold.js",
      "src/ui/scroll-affordance.js",
      "src/ui/trophies.js",
      "src/domain/supabase-archive-index.js",
    ],
    franchises: [
      "src/core/state.js",
      "src/domain/franchises.js",
      "src/domain/posters.js",
      "src/domain/stats.js",
      "src/ui/film-rating.js",
      "src/ui/sort-keys.js",
      "src/ui/navigation.js",
      "src/ui/film-card.js",
      "src/ui/film-table.js",
      "src/ui/posters.js",
      "src/ui/poster-deck.js",
      "src/ui/pagination.js",
      "src/ui/leaderboard.js",
      "src/ui/detail-scaffold.js",
      "src/ui/scroll-affordance.js",
      "src/domain/supabase-archive-index.js",
    ],
    subject: [
      "src/core/state.js",
      "src/domain/credits.js",
      "src/domain/people/index.js",
      "src/domain/awards.js",
      "src/domain/stats.js",
      "src/ui/film-rating.js",
      "src/ui/leaderboard.js",
      "src/ui/collapsibles.js",
      "src/ui/detail-scaffold.js",
      "src/ui/scroll-affordance.js",
      "src/domain/supabase-archive-index.js",
    ],
    directors: [
      "src/core/state.js",
      "src/domain/posters.js",
      "src/domain/stats.js",
      "src/ui/film-rating.js",
      "src/ui/sort-keys.js",
      "src/ui/navigation.js",
      "src/ui/film-card.js",
      "src/ui/film-table.js",
      "src/ui/posters.js",
      "src/ui/poster-deck.js",
      "src/ui/pagination.js",
      "src/ui/leaderboard.js",
      "src/ui/detail-scaffold.js",
      "src/ui/scroll-affordance.js",
      "src/domain/supabase-archive-index.js",
    ],
    collections: [
      "src/core/state.js",
      "src/domain/tags.js",
      "src/domain/franchises.js",
      "src/domain/posters.js",
      "src/domain/stats.js",
      "src/ui/posters.js",
      "src/ui/poster-deck.js",
      "src/ui/detail-scaffold.js",
      "src/ui/scroll-affordance.js",
      "src/domain/supabase-archive-index.js",
      "src/domain/collections-hub.js",
    ],
    people: [
      "src/core/state.js",
      "src/domain/credits.js",
      "src/domain/people/index.js",
      "src/domain/awards.js",
      "src/domain/posters.js",
      "src/domain/stats.js",
      "src/ui/film-rating.js",
      "src/ui/sort-keys.js",
      "src/ui/navigation.js",
      "src/ui/view-state.js",
      "src/ui/film-card.js",
      "src/ui/posters.js",
      "src/ui/poster-deck.js",
      "src/ui/pagination.js",
      "src/ui/leaderboard.js",
      "src/ui/detail-scaffold.js",
      "src/ui/search.js",
      "src/ui/scroll-affordance.js",
      "src/domain/supabase-archive-index.js",
    ],
    discover: [
      "src/core/state.js",
      "src/domain/film-matching.js",
      "src/domain/film-filters.js",
      "src/domain/credits.js",
      "src/domain/people/index.js",
      "src/domain/tags.js",
      "src/domain/awards.js",
      "src/domain/franchises.js",
      "src/domain/posters.js",
      "src/domain/stats.js",
      "src/domain/watchlists.js",
      "src/domain/watch-queue.js",
      "src/ui/film-rating.js",
      "src/ui/sort-keys.js",
      "src/ui/navigation.js",
      "src/ui/view-state.js",
      "src/ui/film-card.js",
      "src/ui/posters.js",
      "src/ui/detail-scaffold.js",
      "src/ui/scroll-affordance.js",
      "src/domain/supabase-archive-index.js",
    ],
    category: [
      "src/core/state.js",
      "src/domain/credits.js",
      "src/domain/people/index.js",
      "src/domain/awards.js",
      "src/domain/official-completion.js",
      "src/domain/official-comparison.js",
      "src/domain/supabase-official-results-hydration.js",
      "src/domain/posters.js",
      "src/domain/stats.js",
      "src/ui/country.js",
      "src/ui/film-rating.js",
      "src/ui/sort-keys.js",
      "src/ui/people-credits.js",
      "src/ui/award-credit.js",
      "src/ui/navigation.js",
      "src/ui/film-card.js",
      "src/ui/posters.js",
      "src/ui/leaderboard.js",
      "src/ui/progression.js",
      "src/ui/collapsibles.js",
      "src/ui/detail-scaffold.js",
      "src/ui/supabase-entity-note.js",
      "src/ui/scroll-affordance.js",
      "src/domain/supabase-archive-index.js",
    ],
    presentation: [
      "src/core/state.js",
      "src/domain/credits.js",
      "src/domain/people/index.js",
      "src/domain/tags.js",
      "src/domain/awards.js",
      "src/domain/franchises.js",
      "src/domain/posters.js",
      "src/domain/stats.js",
      "src/domain/watchlists.js",
      "src/domain/presentation-packs.js",
      "src/ui/country.js",
      "src/ui/film-rating.js",
      "src/ui/sort-keys.js",
      "src/ui/people-credits.js",
      "src/ui/award-credit.js",
      "src/ui/view-state.js",
      "src/ui/film-card.js",
      "src/ui/posters.js",
      "src/ui/poster-deck.js",
      "src/ui/detail-scaffold.js",
      "src/ui/scroll-affordance.js",
      "src/domain/supabase-archive-index.js",
    ],
    compare: [
      "src/core/state.js",
      "src/domain/credits.js",
      "src/domain/people/index.js",
      "src/domain/tags.js",
      "src/domain/awards.js",
      "src/domain/franchises.js",
      "src/domain/posters.js",
      "src/domain/stats.js",
      "src/domain/watchlists.js",
      "src/domain/compare-targets.js",
      "src/ui/country.js",
      "src/ui/film-rating.js",
      "src/ui/sort-keys.js",
      "src/ui/people-credits.js",
      "src/ui/award-credit.js",
      "src/ui/film-card.js",
      "src/ui/posters.js",
      "src/ui/leaderboard.js",
      "src/ui/collapsibles.js",
      "src/ui/detail-scaffold.js",
      "src/ui/search.js",
      "src/ui/scroll-affordance.js",
      "src/domain/supabase-archive-index.js",
      "src/pages/compare/panels.js",
    ],
    films: [
      "src/core/state.js",
      "src/domain/film-matching.js",
      "src/domain/film-filters.js",
      "src/domain/tags.js",
      "src/domain/franchises.js",
      "src/domain/collection-filters.js",
      "src/domain/film-catalog.js",
      "src/domain/supabase-film-catalog.js",
      "src/domain/posters.js",
      "src/domain/watchlists.js",
      "src/ui/country.js",
      "src/ui/film-rating.js",
      "src/ui/sort-keys.js",
      "src/ui/navigation.js",
      "src/ui/view-state.js",
      "src/ui/film-card.js",
      "src/ui/posters.js",
      "src/ui/pagination.js",
      "src/ui/leaderboard.js",
      "src/ui/detail-scaffold.js",
      "src/ui/scroll-affordance.js",
    ],
    completion: [
      "src/core/state.js",
      "src/domain/film-matching.js",
      "src/domain/credits.js",
      "src/domain/awards.js",
      "src/domain/award-bracket-completion.js",
      "src/domain/watch-goals.js",
      "src/domain/official-completion.js",
      "src/generated/canonical-lists.js",
      "src/domain/canonical-lists.js",
      "src/domain/supabase-official-results-hydration.js",
      "src/domain/supabase-completion.js",
      "src/domain/posters.js",
      "src/domain/watchlists.js",
      "src/domain/projects.js",
      "src/ui/sort-keys.js",
      "src/ui/navigation.js",
      "src/ui/film-card.js",
      "src/ui/posters.js",
      "src/ui/pagination.js",
      "src/ui/leaderboard.js",
      "src/ui/collapsibles.js",
      "src/ui/detail-scaffold.js",
      "src/ui/scroll-affordance.js",
    ],
  };

  function versionedAsset(path) {
    if (!assetVersion) return path;
    return `${path}${path.includes("?") ? "&" : "?"}v=${assetVersion}`;
  }

  let loadedScripts = new Map();
  function loadScript(path, optional = false) {
    if (loadedScripts.has(path)) return loadedScripts.get(path);
    /** @type {Promise<void>} */
    let pending = new Promise((resolve, reject) => {
      let script = document.createElement("script");
      script.src = versionedAsset(path);
      script.onload = () => resolve();
      script.onerror = () => {
        script.remove();
        loadedScripts.delete(path);
        if (optional) resolve();
        else reject(new Error(`Could not load ${path}`));
      };
      document.head.appendChild(script);
    });
    loadedScripts.set(path, pending);
    return pending;
  }

  /** @type {Promise<void>|null} */
  let collectionTrophiesReady = null;
  /**
   * Starts settling which trophy rows the page gets (live, cached or bundled).
   * Trophy pages start it once Supabase is configured, so its network read
   * overlaps the remaining script loads instead of following them.
   * @returns {Promise<void>} Resolves when rows are ready for trophies.js.
   */
  function startCollectionTrophies() {
    if (!collectionTrophiesReady) {
      collectionTrophiesReady = loadScript(COLLECTION_TROPHY_SOURCE).then(() =>
        window.resolveCollectionTrophies(() =>
          loadScript("src/generated/bundled-collection-trophies.js"),
        ),
      );
      // Awaited where the source sits in the dependency order, which reports a failure.
      collectionTrophiesReady.catch(() => {});
    }
    return collectionTrophiesReady;
  }

  /**
   * Loads one page dependency; the trophy source also waits for its rows.
   * @param {string} path Script path relative to the app root.
   * @returns {Promise<void>} Resolves when the script (and any trophy rows) are ready.
   */
  function loadDependency(path) {
    return path === COLLECTION_TROPHY_SOURCE
      ? startCollectionTrophies()
      : loadScript(path);
  }

  function renderBlockedMessage(heading, detail) {
    let message = document.createElement("div");
    message.className = "detail-empty";
    let headingEl = document.createElement("h1");
    headingEl.textContent = heading;
    let detailEl = document.createElement("p");
    detailEl.textContent = detail;
    let home = document.createElement("a");
    home.href = "index.html";
    home.textContent = "Return home";
    message.append(headingEl, detailEl, home);
    document.querySelector("main")?.replaceChildren(message);
  }

  function renderLoadError(err) {
    console.error(`Failed to initialize ${entry}`, err);
    if (window.renderOskarsErrorRecovery) {
      window.renderOskarsErrorRecovery(err, { blocking: true });
      return;
    }
    renderBlockedMessage("Could not load page", String(err.message || err));
  }

  // Owner-mutation pages: data.html and every guided mutation-workflow
  // page that has no independent read-only content of its own (build,
  // rank-year, awards-year, watchlist-merge, local-rank-merge,
  // ranking-review — issue #256 broadened this from editor/data alone,
  // issue #245's original set; editor.html itself was removed in #433).
  // Gated below the UI layer — a viewer-mode session never loads their
  // dependencies or controller script at all, regardless of how it
  // navigated there.
  let ownerOnlyEntries = new Set([
    "data",
    "profile",
    "build",
    "award",
    "rate-watched",
    "tier-watchlist",
    "rank-year",
    "awards-year",
    "watchlist-merge",
    "local-rank-merge",
    "ranking-review",
    "merge",
    "rankings",
    // tag.html, franchise.html, person.html, project.html, and
    // projects.html read/write real per-user Supabase data now (issue
    // #439) - unlike the other pages in this set, they did have
    // independent, publicly-viewable read content before this cutover (a
    // public-profile visitor could browse someone's tagged films, a
    // franchise page, a director's page, or their watch projects). Made
    // owner-only here as a deliberate, flagged scope simplification
    // rather than also building the public-profile-view branch on every
    // write-capable page this pass - a real regression for that viewing
    // path, not an oversight; worth reconsidering once all of #439/#440's
    // write-capable pages are done, as one holistic pass rather than
    // piecemeal per page. (A watchlisted film's own detail was folded
    // into film.html in #457, which is public-viewable/canEdit-gated
    // like every other film state - it never rejoined this set.)
    "tag",
    "franchise",
    "person",
    "project",
    "projects",
    // Bare collections (issue #449) - RLS confirms these are just as
    // strictly owner-only as projects, no public-read policy exists for
    // collections/collection_items.
    "collection",
    "custom-collections",
  ]);

  // Entries with dedicated Supabase data loading and persistence. Every
  // other entry's path through this file is unaffected by this set.
  let supabaseBackedEntries = new Set([
    "rate-watched",
    "tier-watchlist",
    "watchlist-merge",
    "local-rank-merge",
    "ranking-review",
    "merge",
    "rankings",
    "profile",
    "user",
    "rank-year",
    "awards-year",
    "build",
    "award",
    "home",
    "community",
    "categories",
    "periods",
    "tags",
    "trophies",
    "franchises",
    "subject",
    "directors",
    "collections",
    "people",
    "discover",
    "category",
    "presentation",
    "compare",
    "stats",
    "films",
    "completion",
  ]);

  // Supabase-backed entries with real edit actions of their own that still
  // reuse their existing
  // page controller's full legacy dependency list rather than a curated
  // minimal one (unlike supabaseBackedEntries) - the controller calls
  // Supabase functions directly for both reads and writes (matching
  // the focused editors' pattern), it just needs the same wide set of shared UI/
  // domain helpers (film cards, tags, franchises, posters, ...) the
  // collection controllers depend on (issue #439).
  let supabaseFullDependencyEntries = new Set([
    "tag",
    "franchise",
    "person",
    "project",
    "projects",
    "collection",
    "custom-collections",
    "film",
    "period",
    "data",
  ]);
  window.OSKARS_HOME_COMPACT = entry === "home";
  let pageDependencies = supabaseBackedEntries.has(entry)
    ? supabaseEntryDependencies[entry] || []
    : dependencies;

  // Data-access areas execute before cache wrappers are installed. Workspace
  // owns shared account/query context; each entry includes its interaction paths.
  let supabaseAreasByEntry = {
    home: [
      "workspace",
      "intake",
      "catalog",
      "rankings",
      "profile",
      "projects",
      "notes-tags",
    ],
    data: [
      "workspace",
      "intake",
      "catalog",
      "rankings",
      "profile",
      "projects",
      "notes-tags",
    ],
    profile: [
      "workspace",
      "intake",
      "catalog",
      "rankings",
      "profile",
      "projects",
      "notes-tags",
    ],
    user: [
      "workspace",
      "watched",
      "watchlist",
      "catalog",
      "rankings",
      "awards",
      "profile",
    ],
    award: ["workspace", "catalog", "awards", "profile"],
    build: ["workspace", "watched", "catalog", "rankings", "awards", "profile"],
    "rate-watched": [
      "workspace",
      "watched",
      "catalog",
      "rankings",
      "awards",
      "profile",
      "notes-tags",
    ],
    "tier-watchlist": [
      "workspace",
      "watchlist",
      "catalog",
      "rankings",
      "profile",
      "notes-tags",
    ],
    film: [
      "workspace",
      "intake",
      "watched",
      "watchlist",
      "catalog",
      "rankings",
      "awards",
      "profile",
      "official-results",
      "projects",
      "notes-tags",
    ],
    person: [
      "workspace",
      "watched",
      "intake",
      "watchlist",
      "catalog",
      "rankings",
      "profile",
      "official-results",
      "projects",
      "notes-tags",
    ],
    people: [
      "workspace",
      "intake",
      "catalog",
      "rankings",
      "profile",
      "projects",
      "notes-tags",
    ],
    directors: [
      "workspace",
      "intake",
      "catalog",
      "rankings",
      "profile",
      "projects",
      "notes-tags",
    ],
    subject: [
      "workspace",
      "intake",
      "catalog",
      "rankings",
      "profile",
      "projects",
      "notes-tags",
    ],
    category: [
      "workspace",
      "intake",
      "catalog",
      "rankings",
      "profile",
      "official-results",
      "projects",
      "notes-tags",
    ],
    categories: [
      "workspace",
      "intake",
      "catalog",
      "rankings",
      "profile",
      "projects",
      "notes-tags",
    ],
    period: [
      "workspace",
      "intake",
      "watchlist",
      "catalog",
      "rankings",
      "awards",
      "profile",
      "official-results",
      "projects",
      "notes-tags",
    ],
    periods: [
      "workspace",
      "intake",
      "catalog",
      "rankings",
      "profile",
      "projects",
      "notes-tags",
    ],
    tags: [
      "workspace",
      "intake",
      "catalog",
      "rankings",
      "profile",
      "projects",
      "notes-tags",
    ],
    tag: [
      "workspace",
      "intake",
      "watchlist",
      "catalog",
      "rankings",
      "profile",
      "projects",
      "notes-tags",
    ],
    discover: [
      "workspace",
      "intake",
      "catalog",
      "rankings",
      "profile",
      "projects",
      "notes-tags",
    ],
    franchises: [
      "workspace",
      "intake",
      "catalog",
      "rankings",
      "profile",
      "projects",
      "notes-tags",
    ],
    franchise: [
      "workspace",
      "intake",
      "watchlist",
      "catalog",
      "rankings",
      "profile",
      "projects",
      "notes-tags",
    ],
    "watchlist-merge": ["workspace", "watchlist", "profile", "notes-tags"],
    "local-rank-merge": ["workspace", "catalog", "rankings", "profile"],
    "ranking-review": ["workspace", "rankings", "profile"],
    merge: [
      "workspace",
      "ranking-stashes",
      "watched",
      "watchlist",
      "catalog",
      "rankings",
      "profile",
      "notes-tags",
    ],
    rankings: ["workspace", "watched", "watchlist", "rankings", "profile"],
    "rank-year": ["workspace", "watched", "watchlist", "rankings", "profile"],
    "awards-year": ["workspace", "catalog", "rankings", "awards", "profile"],
    compare: [
      "workspace",
      "intake",
      "catalog",
      "rankings",
      "profile",
      "projects",
      "notes-tags",
    ],
    presentation: [
      "workspace",
      "intake",
      "catalog",
      "rankings",
      "profile",
      "projects",
      "notes-tags",
    ],
    community: [
      "workspace",
      "intake",
      "catalog",
      "rankings",
      "profile",
      "projects",
      "notes-tags",
    ],
    completion: [
      "workspace",
      "intake",
      "watchlist",
      "catalog",
      "rankings",
      "profile",
      "official-results",
      "projects",
      "notes-tags",
      "catalog-metadata",
    ],
    trophies: [
      "workspace",
      "intake",
      "watchlist",
      "catalog",
      "rankings",
      "profile",
      "projects",
      "notes-tags",
    ],
    stats: [
      "workspace",
      "intake",
      "catalog",
      "rankings",
      "profile",
      "official-results",
      "projects",
      "notes-tags",
    ],
    projects: [
      "workspace",
      "intake",
      "catalog",
      "rankings",
      "profile",
      "projects",
      "notes-tags",
    ],
    project: [
      "workspace",
      "intake",
      "watched",
      "catalog",
      "rankings",
      "awards",
      "profile",
      "projects",
      "notes-tags",
    ],
    collections: [
      "workspace",
      "intake",
      "catalog",
      "rankings",
      "profile",
      "projects",
      "notes-tags",
    ],
    "custom-collections": [
      "workspace",
      "intake",
      "catalog",
      "rankings",
      "profile",
      "projects",
      "notes-tags",
    ],
    collection: [
      "workspace",
      "intake",
      "catalog",
      "rankings",
      "profile",
      "projects",
      "notes-tags",
    ],
    films: [
      "workspace",
      "intake",
      "watched",
      "catalog",
      "rankings",
      "awards",
      "profile",
      "official-results",
      "projects",
      "notes-tags",
    ],
  };

  // Fetch dependency scripts concurrently while retaining serial execution.
  // The two early startup scripts load directly before the dependency walk;
  // separate preload hints for them can go unused on no-store dev servers.
  let earlyScripts = new Set([
    "src/core/performance.js",
    "src/ui/page-utils.js",
  ]);
  [
    ...new Set([
      ...supabaseAreasByEntry[entry].map(
        (area) => `src/core/supabase/${area}.js`,
      ),
      ...headerDependencies,
      ...pageDependencies,
    ]),
  ]
    .filter((path) => !earlyScripts.has(path))
    .forEach((path) => {
      let link = document.createElement("link");
      link.rel = "preload";
      link.as = "script";
      link.href = versionedAsset(path);
      document.head.appendChild(link);
    });

  // Real-user Core Web Vitals reporting (issue #748) loads once the page has
  // fully loaded and the browser is idle, and never on a local checkout, so
  // no render path or local test waits on it.
  if (!["localhost", "127.0.0.1", ""].includes(window.location.hostname))
    window.addEventListener(
      "load",
      () =>
        (window.requestIdleCallback || setTimeout)(() =>
          loadScript("src/core/performance-reporting.js", true),
        ),
      { once: true },
    );

  (async function () {
    // Timers and diagnostics are optional; a blocked download must not stop
    // runtime validation, account gating, or the page's required dependencies.
    await loadScript("src/core/performance.js").catch((error) => {
      console.warn("Performance diagnostics unavailable", error);
    });
    await loadScript("src/core/error-recovery.js");
    window.installOskarsErrorRecovery?.();
    await loadScript("src/core/runtime-mode.js");
    await loadScript("runtime-mode.config.js", true);
    await loadScript("src/core/public-profile.js");
    if (window.redirectLegacyPublicProfile()) return;
    await loadScript("src/core/public-profile-supabase.js");
    let runtimeModeResult = window.resolveRuntimeMode(
      window.OSKARS_RUNTIME_MODE,
    );
    window.OSKARS_RESOLVED_RUNTIME_MODE = runtimeModeResult.mode;
    if (!runtimeModeResult.valid) {
      renderBlockedMessage("Configuration error", runtimeModeResult.error);
      return;
    }
    let capabilities = window.runtimeModeCapabilities(runtimeModeResult.mode);
    if (!capabilities.allowOwnerPages) {
      document
        .querySelectorAll(
          '.site-menu-panel [data-site-menu-owner], .app-primary-nav a[href="build.html"], .app-primary-nav a[href="rankings.html"], [data-quick-add-toggle]',
        )
        .forEach((element) => element.remove());
    }
    if (ownerOnlyEntries.has(entry) && !capabilities.allowOwnerPages) {
      renderBlockedMessage(
        "Not available in viewer mode",
        "This page requires owner or local access.",
      );
      return;
    }
    await loadScript("config.local.js", true);
    // Every entry now runs entirely on Supabase (epic #428) - the Firebase
    // account-gate path this used to branch to is gone.
    // page-utils.js is normally part of headerDependencies below, but
    // renderSupabaseAccountGate() needs window.pageEscape before that
    // point - loaded early here instead (and skipped when
    // headerDependencies is walked below, since it has a top-level
    // `let` that throws a real redeclaration error if the file loads
    // twice).
    await loadScript("src/ui/page-utils.js");
    await loadScript("supabase.config.js", true);
    await loadScript("src/core/supabase-client.js");
    if (pageDependencies.includes(COLLECTION_TROPHY_SOURCE))
      startCollectionTrophies();
    for (let area of supabaseAreasByEntry[entry])
      await loadScript(`src/core/supabase/${area}.js`);
    /**
     * Loads the catalog identity resolvers and the TMDB lookups they use, for
     * any page about to add a film or person to the shared catalog.
     * @returns {Promise<void>} Resolves once window.resolveSupabaseCatalogFilm/Person are defined.
     */
    window.ensureCatalogIdentity = async () => {
      for (let path of [
        "src/domain/film-matching.js",
        "src/domain/people/index.js",
        "src/domain/posters.js",
        "src/domain/poster-selection.js",
        "src/domain/image-providers.js",
        "src/domain/catalog-identity.js",
      ])
        await loadScript(path);
    };
    if (
      ["awards-year", "person", "franchise", "data", "build", "award"].includes(
        entry,
      )
    )
      await loadScript("src/domain/supabase-collection-ballots.js");
    await loadScript("src/core/supabase-hydration-cache.js");
    await loadScript("src/ui/privacy-notice.js");
    await loadScript("src/core/supabase-account-gate.js");
    await window.renderStaticHeaderAuth?.();
    // Per-entry Supabase domain logic - the same
    // `entry === "..." ? [...] : []` conditional-loading shape the
    // existing `dependencies` array already uses throughout, just
    // evaluated in this branch instead since it needs to exist before
    // ensureOskarsData()'s skip check below, not interleaved with it.
    if (entry === "rate-watched" || entry === "tier-watchlist")
      await loadScript("src/domain/supabase-queue-groups.js");
    if (entry === "rate-watched") {
      // supabaseIntakeRatingGrade() sorts the Rated section by exact
      // grade (rating + minus/plus) - "intake" in the name is a misnomer
      // for this reuse, the function itself is just a pure grade
      // calculator over a {rating, rating_modifier}-shaped row.
      await loadScript("src/domain/supabase-watched-intake.js");
    }
    if (["watchlist-merge", "merge", "rankings", "rank-year"].includes(entry))
      await loadScript("src/domain/shelf-merge.js");
    if (entry === "watchlist-merge")
      await loadScript("src/domain/supabase-watchlist-merge.js");
    if (entry === "local-rank-merge")
      await loadScript("src/domain/supabase-local-rank.js");
    if (entry === "merge") {
      await loadScript("src/domain/supabase-watchlist-merge.js");
      await loadScript("src/domain/supabase-watched-merge.js");
      await loadScript("src/domain/supabase-local-rank.js");
      await loadScript("src/domain/supabase-ranking-consistency.js");
      await loadScript("src/domain/fractional-position.js");
      await loadScript("src/domain/watchlist-stash-merge.js");
    }
    if (entry === "rankings" || entry === "rank-year") {
      await loadScript("src/domain/supabase-watchlist-merge.js");
      await loadScript("src/domain/supabase-watched-merge.js");
      await loadScript("src/domain/supabase-ranking-consistency.js");
      await loadScript("src/domain/fractional-position.js");
    }
    if (["merge", "rankings", "rank-year"].includes(entry)) {
      await loadScript("src/domain/watchlist-ordering.js");
      await loadScript("src/domain/rewatch-ordering.js");
      await loadScript("src/domain/watched-ordering.js");
    }
    if (entry === "rankings")
      await loadScript("src/ui/watchlist-year-order.js");
    if (entry === "period")
      await loadScript("src/domain/fractional-position.js");
    if (entry === "rankings") {
      await loadScript("src/domain/watchlist-placement.js");
      await loadScript("src/ui/watchlist-placement.js");
      await loadScript("src/domain/ranking-placement.js");
      await loadScript("src/core/supabase/ranking-placement.js");
    }
    if (entry === "ranking-review") {
      await loadScript("src/domain/supabase-ranking-consistency.js");
      await loadScript("src/domain/fractional-position.js");
    }
    if (entry === "build") {
      await loadScript("src/ui/film-rating.js");
      await loadScript("src/domain/fractional-position.js");
      await loadScript("src/domain/supabase-watched-intake.js");
      await loadScript("src/domain/supabase-ranking-consistency.js");
      await loadScript("src/domain/build-journey.js");
    }
    if (["tag", "franchise", "person"].includes(entry)) {
      await loadScript("src/domain/fractional-position.js");
      await loadScript("src/domain/supabase-local-rank.js");
      // Shared Supabase-backed entity note/bulk-tier UI (issue #439) -
      // built for tag.js, then generalized here rather than duplicated
      // once franchise.js/person.js needed the identical capability.
      await loadScript("src/ui/supabase-entity-note.js");
      await loadScript("src/ui/supabase-watchlist-bulk-tier.js");
    }
    // project.html/collection.html both need the entity-note module (a
    // project/collection note) and fractional-position.js for their own
    // queue reorder (moveSupabaseCollectionItem) - not
    // supabase-local-rank.js (no local rank axis here) or the bulk-tier
    // module (no watchlist tiers on a project's/collection's own films).
    // projects.html/custom-collections.html (the list/create-dialog pages) need
    // neither - they only ever call createSupabaseProject/
    // listSupabaseProjects or createSupabaseCollection/
    // listSupabaseCollections, all owned by supabase/projects.js.
    if (entry === "project" || entry === "collection") {
      await loadScript("src/domain/fractional-position.js");
      await loadScript("src/ui/supabase-entity-note.js");
    }
    // state.js/aggregates.js/film-rating.js aren't loaded here (unlike
    // rate-watched/build above) - these entries fall through to
    // the full legacy `dependencies` array below, which already
    // includes all three for every non-Supabase-pattern entry.
    if (supabaseFullDependencyEntries.has(entry))
      await loadScript("src/domain/supabase-record-projection.js");
    // All period views can switch to Watchlist without reloading the page.
    if (entry === "period") {
      await loadScript("src/domain/supabase-watchlist.js");
      await loadScript("src/domain/supabase-archive-index.js");
    }
    if (entry === "films" || entry === "film")
      await loadScript("src/domain/supabase-film-catalog.js");
    // Community and member profiles read public data independently of the viewer's workspace.
    /**
     * Reports whether owner account access is currently blocked by the account gate.
     * @returns {boolean}
     */
    window.oskarsAccountAccessBlocked = () => false;
    if (
      window.runtimeAccountAccessRequired(runtimeModeResult.mode) &&
      entry !== "community" &&
      entry !== "user"
    ) {
      window.renderSupabaseAccountGate(
        { status: "loading" },
        document.querySelector("main"),
      );
      let access = await window.resolveSupabaseAccountGate();
      let blocked = !access.allowed;
      window.oskarsAccountAccessBlocked = () => blocked;
      if (blocked) {
        window.renderSupabaseAccountGate(
          access,
          document.querySelector("main"),
        );
        return;
      }
      // Clears the "loading" overlay renderSupabaseAccountGate() prepended
      // above - some pages (data.html) have real static <main> content the
      // controller below needs intact, so nothing may have replaced it, but
      // the transient overlay itself still needs removing now that this
      // visit turned out to be signed in.
      window.renderSupabaseAccountGate(access, document.querySelector("main"));
    }
    // page-utils.js has a top-level `let` - loading it twice throws a
    // real redeclaration SyntaxError in the browser (found running this
    // for real), so it's already been loaded early above (for
    // renderSupabaseAccountGate()'s pageEscape) and must be skipped here
    // rather than being "harmlessly" reloaded.
    let remainingHeaderDependencies = headerDependencies.filter(
      (dependency) => dependency !== "src/ui/page-utils.js",
    );
    for (let dependency of remainingHeaderDependencies)
      await loadScript(dependency);
    if (focusedShellEntries.has(entry)) {
      window.configureFocusedShell(async () => {
        await loadScript("src/generated/bundled-official-results.js");
        await loadScript("src/domain/supabase-record-projection.js");
        for (let dependency of dependencies) await loadDependency(dependency);
      });
    }
    if (window.OSKARS_STATS_COMPACT) {
      /** Loads bundled Academy results only when the compact read has no live Academy source. @returns {Promise<void>} Resolves when bundled defaults are available. */
      window.loadStatsOfficialFallback = () =>
        loadScript("src/generated/bundled-official-results.js");
    }
    if (entry === "film") {
      /** Loads the curated trophy guides, which the film page names after its first render. @returns {Promise<void>} Resolves when window.collectionGuidesForFilm is defined. */
      window.ensureCollectionGuides = async () => {
        await loadDependency(COLLECTION_TROPHY_SOURCE);
        await loadScript("src/domain/trophies.js");
      };
    }
    window.renderSiteHeader?.();
    if (supabaseBackedEntries.has(entry)) {
      for (let dependency of pageDependencies) await loadDependency(dependency);
    } else {
      for (let dependency of pageDependencies) await loadDependency(dependency);
      // Data imports persist directly via scoped Supabase import writes.
      if (entry === "data")
        await loadScript("src/core/supabase/import-writes.js");
    }
    await loadScript(
      entry === "home" ? "src/pages/home.js" : `src/pages/${entry}.js`,
    );
    window.enhanceHorizontalScroll?.(document);
    window.refreshOskarsBackdrop?.();
    window.renderPosterAttribution?.();
    window.initNavigationPrefetch?.();
    window.markHydrationCachePageReady?.();
  })().catch(renderLoadError);
})();
