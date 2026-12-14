/**
 * @file Coordinates Letterboxd RSS feed parsing, freshness detection, and automatic
 * watched-film Intake creation (issue #668).
 */

(function () {
  /**
   * Decodes basic XML and HTML character entities in feed text, supporting
   * standard named entities, decimal/hex numeric references, supplementary
   * Unicode code points, and nested escaped entities.
   * @param {string} text Raw text containing entities.
   * @returns {string} Unescaped text.
   */
  function decodeEntities(text) {
    let current = String(text || "");
    for (let pass = 0; pass < 5; pass++) {
      let next = current
        .replace(/&amp;/g, "&")
        .replace(/&lt;/g, "<")
        .replace(/&gt;/g, ">")
        .replace(/&quot;/g, '"')
        .replace(/&#039;/g, "'")
        .replace(/&#39;/g, "'")
        .replace(/&apos;/g, "'")
        .replace(/&#([0-9]+);/g, (match, dec) => {
          let code = parseInt(dec, 10);
          if (
            code >= 0 &&
            code <= 0x10ffff &&
            !(code >= 0xd800 && code <= 0xdfff)
          ) {
            return String.fromCodePoint(code);
          }
          return match;
        })
        .replace(/&#x([0-9a-fA-F]+);/g, (match, hex) => {
          let code = parseInt(hex, 16);
          if (
            code >= 0 &&
            code <= 0x10ffff &&
            !(code >= 0xd800 && code <= 0xdfff)
          ) {
            return String.fromCodePoint(code);
          }
          return match;
        });
      if (next === current) break;
      current = next;
    }
    return current;
  }

  /**
   * Extracts and unescapes XML tag inner content, preserving CDATA blocks verbatim
   * while decoding character entities in surrounding text.
   * @param {string} rawContent Raw inner text of an XML tag.
   * @returns {string} Cleaned and decoded text.
   */
  function parseTagContent(rawContent) {
    let text = String(rawContent || "");
    if (!text) return "";

    if (text.includes("<![CDATA[")) {
      let cdataBlocks = [];
      let replaced = text.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, (_, cdata) => {
        let index = cdataBlocks.length;
        cdataBlocks.push(cdata);
        return `\uE000CDATA_${index}\uE000`;
      });
      let decoded = decodeEntities(replaced);
      return decoded
        .replace(/\uE000CDATA_(\d+)\uE000/g, (_, index) => {
          return cdataBlocks[Number(index)] || "";
        })
        .trim();
    }

    return decodeEntities(text).trim();
  }

  /**
   * Parses a positive integer field (e.g. film year or TMDB ID), returning null
   * for missing, non-numeric, or non-positive values.
   * @param {string} val Raw string value.
   * @returns {number|null} Parsed integer or null.
   */
  function parseNullableInt(val) {
    if (!val) return null;
    let n = parseInt(val, 10);
    return Number.isInteger(n) && n > 0 ? n : null;
  }

  /**
   * Parses a non-negative float field (e.g. member rating), returning null
   * for missing, non-numeric, or negative values.
   * @param {string} val Raw string value.
   * @returns {number|null} Parsed float or null.
   */
  function parseNullableFloat(val) {
    if (!val) return null;
    let n = parseFloat(val);
    return Number.isFinite(n) && n >= 0 ? n : null;
  }

  /**
   * Builds a stable film identity key for an RSS item so consecutive items
   * sharing a leaked `<tmdb:movieId>` can be distinguished from rewatches of
   * the same film.
   * @param {string} link Item link URL.
   * @param {string} title Parsed film title.
   * @param {number|null} year Parsed release year.
   * @returns {string}
   */
  function rssFilmKey(link, title, year) {
    let slugMatch = String(link || "").match(/\/film\/([^/?#]+)/i);
    if (slugMatch) return `slug:${slugMatch[1].toLowerCase()}`;
    let cleanTitle = String(title || "")
      .trim()
      .toLowerCase();
    if (!cleanTitle) return "";
    return `title:${cleanTitle}|${year || ""}`;
  }

  /**
   * Parses standard Letterboxd RSS XML into structured diary entry records.
   * Strips leaked `<tmdb:movieId>` carry-over values when Letterboxd repeats
   * the preceding item's movie ID on a different film, and parses `<tmdb:tvId>`
   * as a `TV:<id>` reference.
   * @param {string} xmlText Raw XML string from Letterboxd RSS.
   * @returns {Array<{title: string, year: number|null, watchedDate: string|null, pubDate: string|null, rewatch: boolean, rating: number|null, tmdbId: number|string|null, link: string, guid: string}>}
   */
  window.parseLetterboxdRssXml = function (xmlText) {
    let items = [];
    let itemRegex = /<item\b[^>]*>([\s\S]*?)<\/item>/gi;
    let match;
    let lastRawMovieId = null;
    let lastMovieIdOwnerKey = "";
    while ((match = itemRegex.exec(String(xmlText || ""))) !== null) {
      let block = match[1];
      let getTag = (name) => {
        let tagMatch = new RegExp(
          `<${name}[^>]*>([\\s\\S]*?)<\\/${name}>`,
          "i",
        ).exec(block);
        return tagMatch ? parseTagContent(tagMatch[1]) : "";
      };

      let rawYear = getTag("letterboxd:filmYear");
      let rawRating = getTag("letterboxd:memberRating");
      let rawMovieId = parseNullableInt(getTag("tmdb:movieId"));
      let rawTvId = parseNullableInt(getTag("tmdb:tvId"));
      let rawRewatch = getTag("letterboxd:rewatch");
      let filmTitle = getTag("letterboxd:filmTitle") || getTag("title");
      let year = parseNullableInt(rawYear);
      let link = getTag("link");
      let filmKey = rssFilmKey(link, filmTitle, year);

      /** @type {number|string|null} */
      let tmdbId = null;
      if (rawMovieId !== null) {
        if (
          rawMovieId === lastRawMovieId &&
          filmKey &&
          lastMovieIdOwnerKey &&
          filmKey !== lastMovieIdOwnerKey
        ) {
          tmdbId = null;
        } else {
          tmdbId = rawMovieId;
          lastRawMovieId = rawMovieId;
          lastMovieIdOwnerKey = filmKey;
        }
      } else {
        lastRawMovieId = null;
        lastMovieIdOwnerKey = "";
        if (rawTvId !== null) tmdbId = `TV:${rawTvId}`;
      }

      items.push({
        title: filmTitle,
        year,
        watchedDate: getTag("letterboxd:watchedDate") || null,
        pubDate: getTag("pubDate") || null,
        rewatch: rawRewatch.toLowerCase() === "yes",
        rating: parseNullableFloat(rawRating),
        tmdbId,
        link,
        guid: getTag("guid"),
      });
    }
    return items;
  };

  /**
   * Fetches the user's recent Letterboxd diary entries via the Supabase Edge Function
   * or a configured proxy.
   * @param {string} username Letterboxd profile handle.
   * @returns {Promise<{ok: boolean, entries?: Array<Object>, reason?: string, error?: string}>}
   */
  window.fetchLetterboxdRssEntries = async function (username) {
    let cleanUser = String(username || "")
      .trim()
      .toLowerCase();
    if (!cleanUser) return { ok: false, reason: "empty_username" };

    let ready = await window.ensureSupabaseClient?.();
    if (ready?.client?.functions) {
      try {
        let { data, error } = await ready.client.functions.invoke(
          "letterboxd-rss",
          {
            body: { username: cleanUser },
          },
        );
        if (!error && data?.ok) return data;
        if (data && !data.ok) return data;
      } catch (invokeErr) {
        // Fallback below if edge function is unreachable or not running locally
      }
    }

    // Secondary fallback: configured proxy or direct fetch if permissible
    let proxyBase = window.LETTERBOXD_PROXY_BASE;
    if (proxyBase) {
      try {
        let res = await fetch(
          `${proxyBase}?username=${encodeURIComponent(cleanUser)}`,
        );
        if (res.ok) {
          let json = await res.json();
          if (json?.ok) return json;
        }
      } catch (err) {}
    }

    return { ok: false, reason: "edge_function_unavailable" };
  };

  /**
   * Returns true when an RSS item represents a watched diary/review entry
   * rather than a non-diary item such as a Letterboxd list.
   * @param {Object} entry Parsed RSS item.
   * @returns {boolean}
   */
  function isDiaryRssEntry(entry) {
    if (!entry || !String(entry.title || "").trim()) return false;
    if (/^letterboxd-list-/i.test(String(entry.guid || ""))) return false;
    if (/\/list\//i.test(String(entry.link || ""))) return false;
    return true;
  }

  /**
   * Converts a user-scoped Letterboxd diary film link into its canonical film URL.
   * @param {string} link RSS item link.
   * @returns {string|undefined}
   */
  function canonicalLetterboxdFilmUrl(link) {
    let match = String(link || "").match(
      /^https?:\/\/(?:www\.)?letterboxd\.com\/(?:[^/]+\/)?film\/([^/?#]+)/i,
    );
    return match ? `https://letterboxd.com/film/${match[1]}/` : undefined;
  }

  /**
   * Checks whether a film identity matches an existing watched or watchlist record.
   * @param {Object} candidate Film candidate with title, year, tmdbId.
   * @param {Array<Object>} list List of watched or watchlist items.
   * @returns {Object|null} Matching item if found.
   */
  function findExistingMatch(candidate, list) {
    if (!candidate || !list?.length) return null;
    let rawTmdb =
      candidate.tmdbId != null ? String(candidate.tmdbId).trim() : "";
    let targetTvRef = /^TV:/i.test(rawTmdb) ? rawTmdb.toUpperCase() : "";
    let targetTmdb = !targetTvRef && rawTmdb ? Number(rawTmdb) : null;
    let targetTitle =
      window.comparableFilmTitle?.(candidate.title) ||
      candidate.title.toLowerCase();
    let targetYear = candidate.year ? String(candidate.year) : "";

    for (let item of list) {
      let film = item.films || item.film || item;
      let filmTvRef = String(film.tmdb_tv_ref || film.tmdbTvRef || "")
        .trim()
        .toUpperCase();
      if (targetTvRef && filmTvRef && targetTvRef === filmTvRef) return item;

      let filmTmdb =
        film.tmdb_id || film.tmdbId
          ? Number(film.tmdb_id || film.tmdbId)
          : null;
      if (targetTmdb && filmTmdb && targetTmdb === filmTmdb) return item;

      let filmTitle =
        window.comparableFilmTitle?.(film.title) ||
        (film.title || "").toLowerCase();
      let filmYear = String(film.year || "");
      if (targetTitle && filmTitle && targetTitle === filmTitle) {
        if (!targetYear || !filmYear || targetYear === filmYear) return item;
      }
    }
    return null;
  }

  /**
   * Performs an automated sync against the user's Letterboxd RSS feed: detects new
   * diary watches, moves watchlist items or creates fresh Intakes, and updates the sync timestamp.
   * @param {Object} [options]
   * @param {boolean} [options.force] Whether to bypass the 10-minute session debounce.
   * @returns {Promise<{status: string, createdCount?: number, failedCount?: number, latestWorkflowId?: string, reason?: string}>}
   */
  window.syncLetterboxdIntakes = async function (options = {}) {
    let ready = await window.ensureSupabaseClient?.();
    if (!ready) return { status: "not_configured" };

    let authState = await window.resolveSupabaseAuthState?.();
    if (authState?.status !== "signed-in") return { status: "signed_out" };

    let profile = await window.loadSupabaseProfile?.();
    let username = profile?.letterboxd_username;
    if (!username) return { status: "no_username" };

    let debounceKey = "oskars-lb-sync-time";
    let lastChecked = 0;
    try {
      lastChecked = Number(sessionStorage.getItem(debounceKey) || 0);
    } catch (e) {}

    let now = Date.now();
    let tenMinutes = 10 * 60 * 1000;
    if (!options.force && now - lastChecked < tenMinutes) {
      return { status: "debounced" };
    }

    try {
      sessionStorage.setItem(debounceKey, String(now));
    } catch (e) {}

    let feedResult = await window.fetchLetterboxdRssEntries(username);
    if (!feedResult?.ok || !feedResult.entries?.length) {
      return { status: "fetch_failed", reason: feedResult?.reason || "empty" };
    }

    // Strip any leaked `<tmdb:movieId>` carry-over in feed order (newest-first)
    // before sorting chronologically, in case an upstream relay didn't strip it.
    let lastRawMovieId = null;
    let lastMovieIdOwnerKey = "";
    let sanitizedEntries = feedResult.entries.map((entry) => {
      let filmKey = rssFilmKey(entry.link, entry.title, entry.year);
      let isNumericMovieId =
        typeof entry.tmdbId === "number" &&
        Number.isInteger(entry.tmdbId) &&
        entry.tmdbId > 0;
      if (isNumericMovieId) {
        if (
          entry.tmdbId === lastRawMovieId &&
          filmKey &&
          lastMovieIdOwnerKey &&
          filmKey !== lastMovieIdOwnerKey
        ) {
          return { ...entry, tmdbId: null };
        }
        lastRawMovieId = entry.tmdbId;
        lastMovieIdOwnerKey = filmKey;
        return entry;
      }
      lastRawMovieId = null;
      lastMovieIdOwnerKey = "";
      return entry;
    });

    // Work with diary entries chronologically (oldest to newest) so earlier watches are intaked first
    let entries = sanitizedEntries.filter(isDiaryRssEntry).sort((a, b) => {
      let timeA = a.pubDate ? new Date(a.pubDate).getTime() : 0;
      let timeB = b.pubDate ? new Date(b.pubDate).getTime() : 0;
      return timeA - timeB;
    });

    let lastSyncedAt = profile.letterboxd_last_synced_at
      ? new Date(profile.letterboxd_last_synced_at).getTime()
      : null;

    let candidateEntries;
    if (lastSyncedAt) {
      candidateEntries = entries.filter((entry) => {
        let entryTime = entry.pubDate ? new Date(entry.pubDate).getTime() : 0;
        return entryTime > lastSyncedAt;
      });
    } else {
      // If never synced before, intake only the most recent entry to establish sync
      // without flooding the user's queue before a full initial import.
      candidateEntries = entries.slice(-1);
    }

    if (!candidateEntries.length) {
      return { status: "up_to_date", createdCount: 0, failedCount: 0 };
    }

    // Ensure we have current workspace lists to check duplicates
    let workspace = await window.loadSupabaseWorkspace?.();
    let watchedList = [...(workspace?.watched || [])];
    let watchlist = [...(workspace?.watchlist || [])];

    let createdCount = 0;
    let failedCount = 0;
    let hasFailure = false;
    let latestWorkflowId = null;
    let latestPubDate = profile.letterboxd_last_synced_at;

    for (let entry of candidateEntries) {
      let existingWatched = findExistingMatch(entry, watchedList);
      if (existingWatched) {
        // Film is already watched. If this is marked as a rewatch on Letterboxd,
        // we can preserve the record without raising a duplicate intake error.
        if (!hasFailure && entry.pubDate) latestPubDate = entry.pubDate;
        continue;
      }

      let existingWatchlist = findExistingMatch(entry, watchlist);
      let entrySucceeded = false;
      try {
        let workflow = null;
        if (existingWatchlist) {
          workflow = await window.createSupabaseWatchlistWatchedIntake(
            existingWatchlist.id,
            {
              rating: entry.rating || undefined,
              dateWatched: entry.watchedDate || undefined,
              views: entry.rewatch ? 2 : 1,
            },
          );
        } else {
          workflow = await window.createSupabaseFreshWatchedIntake({
            title: entry.title,
            year: entry.year || new Date().getFullYear(),
            tmdbId: entry.tmdbId || undefined,
            letterboxdUrl: canonicalLetterboxdFilmUrl(entry.link),
            rating: entry.rating || undefined,
            dateWatched: entry.watchedDate || undefined,
            views: entry.rewatch ? 2 : 1,
          });
        }

        if (workflow?.id) {
          try {
            await window.updateSupabaseIntakeWorkflow?.(workflow, {
              summary: "Letterboxd sync",
            });
          } catch (sumErr) {}
          createdCount += 1;
          latestWorkflowId = workflow.id;
          entrySucceeded = true;
          if (workflow.watched) {
            watchedList.push(workflow.watched);
            watchlist = watchlist.filter(
              (row) => row.film_id !== workflow.watched.film_id,
            );
          }
        }
      } catch (creationError) {
        console.warn(
          "Could not create intake for Letterboxd entry",
          entry.title,
          creationError,
        );
      }

      if (entrySucceeded) {
        if (!hasFailure && entry.pubDate) {
          latestPubDate = entry.pubDate;
        }
      } else {
        failedCount += 1;
        hasFailure = true;
      }
    }

    if (latestPubDate && latestPubDate !== profile.letterboxd_last_synced_at) {
      await window.updateSupabaseProfileLetterboxdLastSynced?.(
        new Date(latestPubDate).toISOString(),
      );
    }

    if (createdCount > 0) {
      window.refreshSupabaseWorkspace?.();
    }

    return {
      status: "synced",
      createdCount,
      failedCount,
      latestWorkflowId,
    };
  };
})();
