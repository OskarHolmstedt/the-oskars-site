/**
 * @file Universal Quick Add modal dialog for logging watched films, adding to watchlist, or exploring TMDB/catalog entries.
 * Extracted from src/ui/site-header.js to separate navigation/search from film-logging workflows.
 */

(function () {
  function defaultHeaderEscape(value) {
    return String(value ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function headerText(key, fallback, params) {
    if (window.t) return window.t(key, params) || fallback;
    if (!params) return fallback;
    return String(fallback).replace(/\{(\w+)\}/g, (_, k) =>
      params[k] != null ? String(params[k]) : `{${k}}`,
    );
  }

  /** Opens the universal Quick Add popover modal to log a watch, add to watchlist, or explore catalog. @param {function} [escapeFn] Escape function. */
  window.openQuickAddModal = function (escapeFn) {
    let escape = escapeFn || window.pageEscape || defaultHeaderEscape;
    let ui = window.uiText || ((text) => text);
    let dialog = document.querySelector("[data-quick-add-dialog]");
    if (!dialog) {
      dialog = document.createElement("dialog");
      dialog.className = "quick-add-dialog";
      dialog.setAttribute("data-quick-add-dialog", "");
      document.body.appendChild(dialog);
      dialog.addEventListener("click", (event) => {
        if (event.target === dialog) dialog.close();
      });
    }

    let selectedFilm = null;
    let selectedMode = "watched";
    let searchTimer = null;
    let searchVersion = 0;
    let busy = false;

    function renderModal() {
      if (!selectedFilm) {
        dialog.innerHTML = `<div class="quick-add-panel">
          <div class="quick-add-top">
            <h2>${escape(headerText("quickAdd.heading", "Add a film"))}</h2>
            <button type="button" class="quick-add-close" data-quick-add-close aria-label="${escape(headerText("action.close", "Close"))}">✕</button>
          </div>
          <div class="quick-add-body">
            <input type="search" class="quick-add-search-input" data-quick-add-search-input placeholder="${escape(headerText("quickAdd.searchPlaceholder", "Search catalog or TMDB…"))}" autocomplete="off">
            <label class="quick-add-field"><span>${escape(headerText("quickAdd.searchYear", "Release year (optional for search)"))}</span><input type="number" min="1888" max="2100" data-quick-add-search-year></label>
            <div class="quick-add-results" data-quick-add-results>
              <p class="quick-add-search-hint">${escape(headerText("quickAdd.searchPlaceholder", "Type a film title to search your catalog and TMDB."))}</p>
            </div>
          </div>
        </div>`;
        bindSearchStep();
      } else {
        renderFormStep();
      }
    }

    function bindSearchStep() {
      let input = dialog.querySelector("[data-quick-add-search-input]");
      let resultsEl = dialog.querySelector("[data-quick-add-results]");
      let yearInput = dialog.querySelector("[data-quick-add-search-year]");
      let tmdbMode = false;
      function isCurrent(version) {
        return (
          version === searchVersion && resultsEl.isConnected && dialog.open
        );
      }
      let closeBtn = dialog.querySelector("[data-quick-add-close]");
      closeBtn?.addEventListener("click", () => dialog.close());

      async function runSearch(query) {
        let version = ++searchVersion;
        if (!query || query.trim().length < 2) {
          resultsEl.innerHTML = `<p class="quick-add-search-hint">${escape(headerText("quickAdd.searchPlaceholder", "Type a film title to search your catalog and TMDB."))}</p>`;
          return;
        }
        resultsEl.innerHTML = `<p class="data-panel-status">${escape(headerText("search.loading", "Searching…"))}</p>`;
        try {
          await window.ensureCatalogIdentity?.();
          let matches =
            (await window.searchSupabaseFilmsByTitle?.(query.trim())) || [];
          if (!isCurrent(version)) return;
          let cardsHtml = matches
            .slice(0, 6)
            .map((film) => {
              let json = JSON.stringify({
                id: film.id,
                title: film.title,
                year: film.year,
                director: film.director || "",
                posterUrl: film.poster_url || "",
                tmdbId: film.tmdb_id || "",
              });
              return `<button type="button" class="quick-add-result-card" data-pick-film="${escape(json)}">
              ${film.poster_url ? `<img src="${escape(film.poster_url)}" alt="" class="quick-add-result-thumb">` : `<span class="quick-add-result-thumb-placeholder" aria-hidden="true">★</span>`}
              <div class="quick-add-result-info">
                <strong>${escape(film.title)}</strong>
                <span>${escape(film.year || "")}</span>
              </div>
            </button>`;
            })
            .join("");
          resultsEl.innerHTML = `${cardsHtml || `<p class="data-panel-status">No catalog matches for "${escape(query)}".</p>`}<div class="quick-add-tmdb-row"><button type="button" class="sort-order-button" data-quick-add-tmdb-search>${escape(headerText("quickAdd.searchTmdb", "Search TMDB instead"))}</button></div>`;
        } catch (err) {
          if (!isCurrent(version)) return;
          resultsEl.innerHTML = `<p class="data-panel-status">${escape(err.message || String(err))}</p>`;
        }
      }

      async function runTmdbSearch(title) {
        let version = ++searchVersion;
        clearTimeout(searchTimer);
        if (!title) return;
        tmdbMode = true;
        let year = yearInput.value.trim();
        resultsEl.innerHTML = `<p class="data-panel-status">${escape(headerText("search.loading", "Searching TMDB…"))}</p>`;
        try {
          await window.ensureCatalogIdentity?.();
          let matches = await window.searchTmdbFilmCandidates({ title, year });
          if (!isCurrent(version)) return;
          resultsEl.innerHTML =
            matches
              .map((match) => {
                let json = JSON.stringify(match);
                return `<button type="button" class="quick-add-result-card" data-pick-film="${escape(json)}" data-tmdb-candidate>
              ${match.posterUrl ? `<img src="${escape(match.posterUrl)}" alt="" class="quick-add-result-thumb">` : `<span class="quick-add-result-thumb-placeholder" aria-hidden="true">★</span>`}
              <div class="quick-add-result-info"><strong>${escape(match.title)}</strong> <span>${escape(match.year || "")}${match.mediaType === "tv" ? " · TV" : ""}</span></div>
            </button>`;
              })
              .join("") ||
            `<p class="data-panel-status">${escape(headerText("quickAdd.noTmdbMatches", "No TMDB matches. Try another title or clear the year to broaden the search."))}</p>`;
        } catch (err) {
          if (isCurrent(version))
            resultsEl.innerHTML = `<p class="data-panel-status">${escape(err.message || String(err))}</p>`;
        }
      }

      input?.addEventListener("input", () => {
        searchVersion++;
        clearTimeout(searchTimer);
        searchTimer = setTimeout(
          () =>
            tmdbMode
              ? runTmdbSearch(input.value.trim())
              : runSearch(input.value),
          250,
        );
      });

      yearInput?.addEventListener("input", () => {
        searchVersion++;
        clearTimeout(searchTimer);
        searchTimer = setTimeout(() => runTmdbSearch(input.value.trim()), 250);
      });

      resultsEl?.addEventListener("click", async (event) => {
        let pickBtn = event.target.closest("[data-pick-film]");
        let tmdbBtn = event.target.closest("[data-quick-add-tmdb-search]");
        if (pickBtn) {
          let version = ++searchVersion;
          try {
            let film = JSON.parse(pickBtn.dataset.pickFilm);
            clearTimeout(searchTimer);
            if (pickBtn.hasAttribute("data-tmdb-candidate")) {
              resultsEl.innerHTML = `<p class="data-panel-status">${escape(headerText("search.loading", "Loading…"))}</p>`;
              let metadata = await window.lookupTmdbMovieMetadata(film);
              if (!isCurrent(version)) return;
              if (!metadata)
                throw new Error("TMDB metadata unavailable. Try again.");
              film = {
                ...film,
                ...metadata,
                posterUrl: metadata.poster?.url || film.posterUrl,
              };
              film.hasTmdbMetadata = true;
            }
            selectedFilm = film;
            renderModal();
          } catch (err) {
            if (isCurrent(version))
              resultsEl.innerHTML = `<p class="data-panel-status">${escape(err.message || String(err))}</p>`;
          }
        } else if (tmdbBtn) {
          runTmdbSearch(input.value.trim());
        }
      });

      input?.focus();
    }

    function renderFormStep() {
      let ratingInputHtml = window.renderRatingInput
        ? window.renderRatingInput({ value: "" })
        : `<input name="rating" type="number" step="0.5" min="0.5" max="10" placeholder="Rating (e.g. 8)">`;
      let today = new Date().toISOString().slice(0, 10);

      dialog.innerHTML = `<div class="quick-add-panel">
        <div class="quick-add-top">
          <h2>${escape(headerText("quickAdd.heading", "Add a film"))}</h2>
          <button type="button" class="quick-add-close" data-quick-add-close aria-label="${escape(headerText("action.close", "Close"))}">✕</button>
        </div>
        <div class="quick-add-body">
          <div class="quick-add-selected-banner">
            ${selectedFilm.posterUrl ? `<img src="${escape(selectedFilm.posterUrl)}" alt="" class="quick-add-result-thumb">` : `<span class="quick-add-result-thumb-placeholder" aria-hidden="true">★</span>`}
            <div class="quick-add-selected-info">
              <strong>${escape(selectedFilm.title)}</strong>
              <span>${escape(selectedFilm.year || "")}${selectedFilm.director ? ` · ${escape(selectedFilm.director)}` : ""}</span>
            </div>
            <button type="button" class="button-link" data-quick-add-change>${escape(headerText("quickAdd.changeFilm", "Change"))}</button>
          </div>
          <div class="quick-add-modes">
            <button type="button" class="quick-add-mode-tab ${selectedMode === "watched" ? "is-active" : ""}" data-set-mode="watched">${escape(headerText("quickAdd.tabWatched", "Log watch"))}</button>
            <button type="button" class="quick-add-mode-tab ${selectedMode === "watchlist" ? "is-active" : ""}" data-set-mode="watchlist">${escape(headerText("quickAdd.tabWatchlist", "Watchlist"))}</button>
            <button type="button" class="quick-add-mode-tab ${selectedMode === "catalog" ? "is-active" : ""}" data-set-mode="catalog">${escape(headerText("quickAdd.tabCatalog", "Not seen"))}</button>
          </div>
          ${
            selectedMode === "watched"
              ? `
            <form data-quick-add-watched-form>
              <label class="quick-add-field">
                <span>${escape(ui("Rating"))}</span>
                ${ratingInputHtml}
                <small class="field-hint">${escape(headerText("quickAdd.ratingOptional", "Optional — leave blank to sleep on it"))}</small>
              </label>
              <div class="quick-add-row">
                <label class="quick-add-field">
                  <span>${escape(ui("Date watched"))}</span>
                  <input name="dateWatched" type="date" value="${today}">
                </label>
                <label class="quick-add-field">
                  <span>${escape(ui("Platform"))}</span>
                  <input name="platform" placeholder="${escape(ui("Cinema, Blu-ray, Netflix…"))}">
                </label>
              </div>
              <div class="dialog-actions">
                <button type="button" class="button-link" data-quick-add-cancel>${escape(ui("Cancel"))}</button>
                <button type="submit" class="button-primary"${busy ? " disabled" : ""}>${escape(headerText("quickAdd.logWatch", "Log watch"))}</button>
              </div>
            </form>
          `
              : selectedMode === "watchlist"
                ? `
            <form data-quick-add-watchlist-form>
              <label class="quick-add-field">
                <span>${escape(ui("Interest tier"))}</span>
                <select name="tier">
                  <option value="S">Tier S (Must watch)</option>
                  <option value="A" selected>Tier A (High interest)</option>
                  <option value="B">Tier B (Medium interest)</option>
                  <option value="C">Tier C (Low interest)</option>
                  <option value="D">Tier D (Casual)</option>
                </select>
              </label>
              <label class="quick-add-field">
                <span>${escape(ui("Tier modifier"))}</span>
                <select name="tierModifier">
                  <option value="" selected>None</option>
                  <option value="plus">Plus (+)</option>
                  <option value="minus">Minus (-)</option>
                </select>
              </label>
              <label class="quick-add-field">
                <span>${escape(ui("Note / Reason"))}</span>
                <input name="reason" placeholder="${escape(ui("Optional note…"))}">
              </label>
              <div class="dialog-actions">
                <button type="button" class="button-link" data-quick-add-cancel>${escape(ui("Cancel"))}</button>
                <button type="submit" class="button-primary"${busy ? " disabled" : ""}>${escape(headerText("quickAdd.addToWatchlist", "Add to watchlist"))}</button>
              </div>
            </form>
          `
                : `
            <div class="quick-add-catalog-view">
              <p>${escape(ui("Explore this film in the catalog:"))}</p>
              <div class="dialog-actions">
                <button type="button" class="button-link" data-quick-add-cancel>${escape(ui("Cancel"))}</button>
                <a href="${selectedFilm.id ? `film.html?id=${encodeURIComponent(selectedFilm.id)}` : `films.html`}" class="button-link">${escape(headerText("quickAdd.viewFilm", "View film details →"))}</a>
              </div>
            </div>
          `
          }
        </div>
      </div>`;

      dialog
        .querySelector("[data-quick-add-close]")
        ?.addEventListener("click", () => dialog.close());
      dialog
        .querySelector("[data-quick-add-cancel]")
        ?.addEventListener("click", () => dialog.close());
      dialog
        .querySelector("[data-quick-add-change]")
        ?.addEventListener("click", () => {
          selectedFilm = null;
          renderModal();
        });

      dialog.querySelectorAll("[data-set-mode]").forEach((btn) => {
        btn.addEventListener("click", () => {
          selectedMode = btn.dataset.setMode;
          renderFormStep();
        });
      });

      let watchedForm = /** @type {HTMLFormElement|null} */ (
        dialog.querySelector("[data-quick-add-watched-form]")
      );
      watchedForm?.addEventListener("submit", async (event) => {
        event.preventDefault();
        if (busy) return;
        busy = true;
        renderFormStep();
        try {
          let formData = new FormData(watchedForm);
          let rawRating = formData.get("rating");
          let parsedRating = window.parseFilmRating
            ? window.parseFilmRating(rawRating)
            : { value: rawRating ? Number(rawRating) : null, modifier: null };
          if (selectedFilm.hasTmdbMetadata)
            await window.saveSupabaseQuickAddFilmMetadata(selectedFilm);
          let values = {
            ...selectedFilm,
            title: selectedFilm.title,
            year: selectedFilm.year,
            tmdbId: selectedFilm.tmdbId,
            director: selectedFilm.director,
            rating: parsedRating.value || null,
            ratingModifier: parsedRating.modifier || null,
            dateWatched: formData.get("dateWatched") || null,
            platform: formData.get("platform") || null,
            views: 1,
          };
          await window.createSupabaseFreshWatchedIntake?.(values, {
            refreshWorkspace: true,
          });
          dialog.close();
          window.showOskarsToast?.(
            headerText("quickAdd.loggedSuccess", "Logged {title}", {
              title: selectedFilm.title,
            }),
          );
          window.dispatchEvent(
            new CustomEvent("oskars:collectionchange", {
              detail: { action: "watched", film: selectedFilm },
            }),
          );
        } catch (err) {
          alert(err.message || String(err));
          busy = false;
          renderFormStep();
        }
      });

      let watchlistForm = /** @type {HTMLFormElement|null} */ (
        dialog.querySelector("[data-quick-add-watchlist-form]")
      );
      watchlistForm?.addEventListener("submit", async (event) => {
        event.preventDefault();
        if (busy) return;
        busy = true;
        renderFormStep();
        try {
          let formData = new FormData(watchlistForm);
          if (selectedFilm.hasTmdbMetadata)
            selectedFilm.supabaseFilmId =
              await window.saveSupabaseQuickAddFilmMetadata(selectedFilm);
          let values = {
            ...selectedFilm,
            supabaseFilmId: selectedFilm.id || selectedFilm.supabaseFilmId,
            tier: formData.get("tier"),
            tierModifier: formData.get("tierModifier") || null,
            reason: formData.get("reason") || "",
          };
          await window.addSupabaseWatchlistRecord?.(values);
          dialog.close();
          window.showOskarsToast?.(
            headerText(
              "quickAdd.watchlistSuccess",
              "Added {title} to watchlist",
              { title: selectedFilm.title },
            ),
          );
          window.dispatchEvent(
            new CustomEvent("oskars:collectionchange", {
              detail: { action: "watchlist", film: selectedFilm },
            }),
          );
        } catch (err) {
          alert(err.message || String(err));
          busy = false;
          renderFormStep();
        }
      });
    }

    renderModal();
    dialog.showModal();
  };
})();
