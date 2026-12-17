/**
 * @file Canonical shape of the global application state (`window.state`):
 * the empty-state factory, the persisted subset, and the shared typedefs
 * for the record shapes used throughout the app. Every other file refers
 * to these types by name (`FilmRecord`, `WatchlistItem`, ...) instead of
 * re-describing the shapes. APP_OVERVIEW.md ("State And Data Format")
 * holds the prose description; this file is the machine-readable one.
 */

/**
 * A catalog collection reference used by the Films view's URL state.
 * @typedef {Object} CollectionFilterItem
 * @property {'tag'|'franchise'|'person'|'period'} type Collection kind.
 * @property {string} id Stable collection identifier.
 */
/**
 * A resolved navigation link or element target for prefetching and pre-warming.
 * @typedef {Object} NavigationTarget
 * @property {'film'|'period'|'page'} kind Navigation destination kind.
 * @property {string} url Resolved relative or same-origin URL.
 * @property {string} [filmId] Supabase or local film ID when kind is 'film'.
 * @property {string} [periodType] Period type ('year'|'decade'|'century'|'alltime') when kind is 'period'.
 * @property {string} [periodKey] Period identifier when kind is 'period'.
 */
/**
 * A union or intersection of collection references.
 * @typedef {Object} CollectionFilterGroup
 * @property {'any'|'all'} mode Set operation.
 * @property {CollectionFilterItem[]} items Collection references.
 */
/**
 * A union or intersection of collection groups, stored only in view URLs.
 * @typedef {Object} CollectionFilterExpression
 * @property {'any'|'all'} mode Set operation across groups.
 * @property {CollectionFilterGroup[]} groups Collection groups.
 */
/**
 * A named collection with membership over the merged film catalog.
 * @typedef {Object} CatalogCollectionChoice
 * @property {'tag'|'franchise'|'person'|'period'} type Collection kind.
 * @property {string} id Stable collection identifier.
 * @property {string} name Display name.
 * @property {Set<FilmRecord>} members Matching catalog records.
 */

/**
 * Normalized poster or portrait image reference. Produced by
 * `normalizePosterRecord` (src/domain/posters.js); never hand-built.
 * @typedef {Object} PosterRecord
 * @property {string} url Image URL (always http/https).
 * @property {'tmdb'|'manual'} source Which provider supplied it.
 * @property {string} sourceUrl Human-facing page for the image, or ''.
 * @property {string} providerId Provider-side id (e.g. TMDB id), or ''.
 * @property {string} fetchedAt ISO timestamp of when it was fetched.
 */

/**
 * One credited recipient on an award.
 * @typedef {Object} AwardRecipient
 * @property {string} name Display name as credited.
 * @property {string} personId Normalized person id (`normalizePersonName`).
 */

/**
 * One award/nomination on a film. Lives in `FilmRecord.awards`.
 * @typedef {Object} AwardRecord
 * @property {string} category Canonical category name (e.g. "Best Director").
 * @property {number} placement 1-based placement inside the category.
 * @property {string} year Period key ("1999", "1990s", "1900s", "alltime").
 * @property {'years'|'decades'|'centuries'|'allTime'} periodType
 *   Disambiguates identical keys such as decade "2000s" vs century "2000s".
 * @property {AwardRecipient[]} recipients Structured recipients.
 * @property {string} recipientText Original recipient cell text.
 * @property {string} detail Role name, song title, or other work context.
 * @property {string} [supabaseNominationId] Personal nomination row id when hydrated from Supabase.
 * @property {string} [recipient] Legacy recipient text; normalization moves it into `recipients`.
 * @property {string} [role] Credit schema 1 role text; migration moves it into `detail`.
 */

/**
 * One franchise membership stored on a film or watchlist item. Direct
 * parent(s) only in `parentId(s)`; the full ancestor lineage (outermost
 * first, ending in the direct parent) in `parentChainIds`/`Names`.
 * @typedef {Object} FranchiseMembership
 * @property {string} id Normalized franchise id (`normalizeFranchiseId`).
 * @property {string} name Display name.
 * @property {string} parentId Direct parent id, or ''.
 * @property {string} parentName Direct parent name, or ''.
 * @property {string[]} parentIds All direct parents (plural for crossovers).
 * @property {string[]} parentNames Display names matching `parentIds`.
 * @property {string[]} parentChainIds Full ancestor id chain, outermost first.
 * @property {string[]} parentChainNames Display names matching `parentChainIds`.
 * @property {number|null} rank This row's position under the sheet header it
 *   was listed under (never an ancestor-level rank).
 */

/**
 * A canonical archive film. Stored in source period records
 * (`state.years[key].films`) and indexed into the derived `state.filmsById`.
 * @typedef {Object} FilmRecord
 * @property {string} id The real Supabase `films.id` UUID once known
 *   (issue #454), preferred everywhere over the legacy
 *   `${year}::${normalized title}` primitive `makeFilmId()` still
 *   produces as a placeholder for records with no Supabase id yet
 *   (offline import preview, before a `find_or_create_film()`
 *   round-trip). Stable across a title/year correction once real.
 * @property {string} [supabaseFilmId] The real Supabase `films.id` UUID,
 *   tracked separately from `id` for records still on the legacy id
 *   (import preview, or a canonical record that predates learning its
 *   real id) - `addFilmToStore()` adopts it as `id` once known.
 * @property {string} [supabaseWatchedId] Supabase `watched.id` UUID (issue #438).
 * @property {string} [supabaseWatchedUpdatedAt] Timestamp of last update in Supabase `watched` table.
 * @property {string} title
 * @property {number|null} [communityRatingAverage] Published other-user numeric star average.
 * @property {number} [communityRatingCount] Number of other-user ratings.
 * @property {string} [normalizedTitle] Cached `normalizeTitle(title)`.
 * @property {string} year Four-digit year as a string.
 * @property {string} [director] Raw credited director text.
 * @property {string[]} [directors] Split director names.
 * @property {(string|null)[]} [directorIds] `people.id` per `directors` entry, index-aligned (issue #633) - null where unresolved.
 * @property {boolean[]} [directorUncredited] Whether each `directors` entry is an owner-added editorial credit TMDB doesn't list, index-aligned (issue #784).
 * @property {string} [rating] Star rating text (e.g. "★★★★—").
 * @property {number} [ratingValue] Numeric star count.
 * @property {string} [ratingModifier] Rating suffix/modifier, if any.
 * @property {number|null} [allTimeRank]
 * @property {number|null} [centuryRank]
 * @property {number|null} [decadeRank]
 * @property {number|null} [yearRank]
 * @property {number|null} [rank] Rank within its source period record. Explicitly `null`
 *   (not just absent) when a replace-ranks merge clears a prior rank.
 * @property {string} [tmdbId]
 * @property {string} [country] Possibly multiple production countries.
 * @property {string} [primaryCountry] Single normalized country used for
 *   Best International Picture eligibility.
 * @property {string} [originalLanguage] Primary spoken/original language code or name.
 * @property {'live-action'|'animation'|'unknown'} [medium]
 * @property {string|boolean} [liveAction] Ranked-list Live Action cell;
 *   normalizeFilmMetadata derives `medium` from it.
 * @property {'original'|'adapted'|'unknown'} [screenplayType]
 * @property {string} [adaptation] Ranked-list Adaptation cell;
 *   normalizeFilmMetadata derives `screenplayType` from it.
 * @property {string} [adaptationSource]
 * @property {string} [swedishTitle]
 * @property {string} [type] Ranked-list Type cell (usually "Film").
 * @property {'feature'|'short'|'series'|'season'|'episode'} [format] Structural unit of the work.
 * @property {'fiction'|'documentary'} [mode] Fiction vs documentary mode.
 * @property {boolean} [madeForTv] Whether the work was made for television / broadcast.
 * @property {boolean} [isPerformance] Whether the work is a filmed live performance.
 * @property {string} [platform] Viewing platform from the ranked list.
 * @property {number} [runtimeMinutes]
 * @property {string} [dateWatched] Canonical `YYYY-MM-DD`, '' or raw text.
 * @property {number} [views]
 * @property {number|null} [rewatchPosition] Saved private manual order within rewatch interest tiers.
 * @property {boolean} [wantToRewatch] True when the watched film is on the rewatchlist.
 * @property {'S'|'A'|'B'|'C'|'D'|'E'|'F'|''} [rewatchTier] Rewatch priority, reusing the watchlist's interest tiers.
 * @property {'minus'|'plus'|''} [rewatchTierModifier] Fine-grained refinement within rewatchTier; default unmodified ("").
 * @property {string|number} [musicScore] Ranked-list Score column: a canonical star grade for new imports or a legacy numeric soundtrack rating.
 * @property {number} [musicRatingValue] Optional normalized music-quality star rating.
 * @property {string} [musicRating] Optional star rating text for music quality.
 * @property {string} [url] Generic film URL.
 * @property {string} [letterboxdUrl]
 * @property {string} [rankingGroupId] Shared all-time ranking group id.
 * @property {string} [rankingGroupTitle]
 * @property {Record<string, boolean>} [rankConfirmedByScope] Independent Supabase confirmation for years, decades, centuries, and allTime; missing scope keys are unconfirmed.
 * @property {boolean} [rankConfirmed] False once `resetRankingToDefaultOrder`
 *   drops a film back to the mechanical default order; missing/true means
 *   its rank reflects a deliberate placement (via `moveRankedFilmWithinRating`
 *   or the pre-existing archive, which is confirmed by default).
 * @property {Array<{id: string, title: string}>} [compositeParts] Component
 *   film refs on a canonical composite film.
 * @property {{id: string, title: string}|null} [canonicalComposite] Canonical
 *   film ref on a component film.
 * @property {boolean} [suppressAllTimeRank] True for explicitly unranked
 *   (`-`) ranked-list rows.
 * @property {PosterRecord|null} [poster]
 * @property {string[]} [tags]
 * @property {FranchiseMembership[]} [franchises]
 * @property {string} [review]
 * @property {AwardRecord[]} [awards]
 * @property {Record<string, FilmProfessionCredit[]>} [peopleByProfession]
 *   Derived by `rebuildPeopleIndex`; keyed by profession.
 */

/**
 * Rating statistics derived from exact 1–30 grades and normalized to a bounded five-point scale for display.
 * @typedef {Object} RatingStatistics
 * @property {number} totalCount
 * @property {number} ratedCount
 * @property {number} coveragePercent
 * @property {number|null} mean
 * @property {number|null} variance Population variance for rated films.
 * @property {number|null} standardDeviation Population standard deviation.
 * @property {number|null} minimum
 * @property {number|null} maximum
 */

/**
 * One externally sourced historical award nomination, separate from personal placements.
 * @typedef {Object} OfficialNomination
 * @property {string} id Deterministic identity within its source period.
 * @property {string} category Canonical category name.
 * @property {boolean} winner Whether the source marks this nomination as the winner.
 * @property {string} sourceTitle Film title exactly as imported.
 * @property {string} [sourceCategory] Source category retained when several historical categories map to one app category.
 * @property {string} [recipient] Credited recipient text.
 * @property {string} [detail] Role, work, or other credited detail.
 * @property {string} [country] Production country/countries, comma-joined in source order.
 * @property {string} [originalTitle] Original-language title, when it differs from sourceTitle.
 * @property {string} [tmdbId] Resolved TMDB movie id - a canon fact (unlike filmRef), so it ships in the shared official-results archive and lets matching bypass title/year entirely once set.
 * @property {{id: string, title: string, year: string}} [filmRef] Existing canonical film match.
 * @property {{position: number, tmdbId?: string, filmRef?: {id: string, title: string, year: string}}[]} [additionalFilms] Further films of a multi-film nomination, each at the position of its title in sourceTitle (2, 3, ...); tmdbId/filmRef above are the first title's. Read every film through `officialNominationFilms()`.
 */

/**
 * One imported official-results period.
 * @typedef {Object} OfficialResultsPeriod
 * @property {string} periodType Canonical period type.
 * @property {string} sourceUrl Source URL carried by the bracket metadata.
 * @property {string} [ceremony] Source ceremony number for long-form historical imports.
 * @property {OfficialNomination[]} nominations Deterministically sorted results.
 */

/**
 * One isolated external awards source and its refreshed periods.
 * @typedef {Object} OfficialResultsSource
 * @property {string} id Stable source id.
 * @property {string} name Display name.
 * @property {string} sourceRevision Deterministic identity of all stored periods.
 * @property {Record<string, OfficialResultsPeriod>} periods Period results keyed by source period.
 */

/**
 * One placement in a collection-specific personal Oskars bracket.
 * @typedef {Object} CollectionAwardNomination
 * @property {string} category Canonical category name.
 * @property {number} placement 1-based placement, with placement 1 the winner.
 * @property {string} sourceTitle Film title exactly as imported.
 * @property {string} [recipient] Credited recipient text when supplied.
 * @property {string} [detail] Role or song/work title when supplied.
 */

/**
 * One imported personal Oskars bracket scoped to a collection.
 * @typedef {Object} CollectionAwardBracket
 * @property {'director'|'franchise'} collectionType Supported collection kind.
 * @property {string} collectionId Canonical collection identifier.
 * @property {string} collectionName Imported display name.
 * @property {string} sourceUrl Optional source-list URL.
 * @property {CollectionAwardNomination[]} nominations Ranked nominations.
 */

/**
 * One private live director/franchise ballot, independent of period awards.
 * @typedef {Object} CollectionBallotRecord
 * @property {string} [id] Supabase row id.
 * @property {'director'|'franchise'} collection_type Collection kind.
 * @property {string} collection_id Normalized collection-page identifier.
 * @property {string} collection_name Display name.
 * @property {Object[]} nominations Ranked nominations with stable ids, film UUIDs, display snapshots, and recipient names.
 * @property {Record<string, 'complete'|'none'>} reviews Explicit category outcomes.
 * @property {number} [revision] Server-incremented optimistic concurrency version.
 */

/**
 * One film and its personal award placement in a period view.
 * @typedef {Object} PeriodAwardEntry
 * @property {FilmRecord} film
 * @property {AwardRecord} award
 */

/**
 * One canonical category's personal-winner comparison with official winners.
 * @typedef {Object} OfficialAwardCategoryComparison
 * @property {string} category
 * @property {PeriodAwardEntry|null} personalWinner The first placement-1 entry, for display.
 * @property {PeriodAwardEntry[]} personalWinners Every placement-1 entry (ties included).
 * @property {string[]} personalFilmIds Canonical/source ids representing every personal winner (ties included).
 * @property {OfficialNomination[]} officialWinners
 * @property {OfficialNomination[]} comparableOfficialWinners Year-compatible winners with canonical film references.
 * @property {'agreement'|'disagreement'|'unresolved'} status
 */

/**
 * Derived personal-vs-official agreement for one annual award period.
 * @typedef {Object} OfficialAwardPeriodComparison
 * @property {string} periodKey
 * @property {string[]} representedYears
 * @property {OfficialAwardCategoryComparison[]} categories
 * @property {Map<string, OfficialAwardCategoryComparison>} categoriesByName
 * @property {number} matches
 * @property {number} differences
 * @property {number} comparedCount
 * @property {number} agreementPercent
 */

/**
 * One category's comparison result for an official annual period.
 * @typedef {Object} OfficialAwardCategoryPeriodComparison
 * @property {string} periodKey
 * @property {string[]} representedYears
 * @property {OfficialAwardCategoryComparison} categoryComparison
 * @property {OfficialAwardPeriodComparison} periodComparison
 * @property {'agreement'|'disagreement'|'unresolved'} status
 */

/**
 * Derived personal-vs-official agreement across one category's history.
 * @typedef {Object} OfficialAwardCategoryHistoryComparison
 * @property {string} category
 * @property {OfficialAwardCategoryPeriodComparison[]} periods
 * @property {Map<string, OfficialAwardCategoryPeriodComparison>} periodsByKey
 * @property {number} matches
 * @property {number} differences
 * @property {number} comparedCount
 * @property {number} agreementPercent
 */

/**
 * One grouped row in the overall awards agreement breakdown.
 * @typedef {Object} OfficialAwardAgreementBreakdown
 * @property {string} key Canonical category or decade key.
 * @property {number} matches
 * @property {number} differences
 * @property {number} comparedCount
 * @property {number} agreementPercent
 */

/**
 * One category-period comparison record for award agreement inspections.
 * @typedef {Object} OfficialAwardAgreementRecord
 * @property {string} periodKey
 * @property {string[]} representedYears
 * @property {string} category
 * @property {'agreement'|'disagreement'} status
 * @property {PeriodAwardEntry[]} personalWinners
 * @property {OfficialNomination[]} officialWinners
 */

/**
 * Overall personal-vs-official agreement across comparable category-periods.
 * @typedef {Object} OfficialAwardAgreementStatistics
 * @property {number} matches
 * @property {number} differences
 * @property {number} comparedCount
 * @property {number} agreementPercent
 * @property {number} categoryCount
 * @property {number} periodCount
 * @property {OfficialAwardAgreementBreakdown[]} categoryRows
 * @property {OfficialAwardAgreementBreakdown[]} decadeRows
 * @property {OfficialAwardAgreementRecord[]} records
 */

/**
 * One official-results nomination matched to an existing person.
 * @typedef {Object} OfficialPersonCredit
 * @property {string} nominationId
 * @property {string} periodKey
 * @property {string} ceremony
 * @property {string} category
 * @property {boolean} winner
 * @property {string} filmId Year-compatible canonical film id, or ''.
 * @property {string} filmTitle Imported film title.
 * @property {string} filmYear Compatible film/reference year or represented period year.
 * @property {string} recipient Full imported recipient text.
 * @property {string} detail Imported role/work detail.
 * @property {string} sourceCategory
 * @property {string} sourceUrl
 */

/**
 * Derived official-results record for one existing person and source.
 * @typedef {Object} OfficialPersonRecord
 * @property {string} sourceId
 * @property {OfficialResultsSource|null} source
 * @property {string} personId
 * @property {OfficialPersonCredit[]} credits
 * @property {number} wins
 * @property {number} nominations
 * @property {string[]} periodKeys
 */

/** @typedef {OfficialPersonRecord} OfficialPersonOscarRecord */

/**
 * Stable entity reference carried by a shared search entry.
 * @typedef {Object} SearchTarget
 * @property {'film'|'watched-other'|'watchlist'|'shared-film'|'project'|'person'|'song'|'role'|'franchise'|'category'|'tag'|'period'} type
 * @property {string} id Canonical entity id or typed period key.
 */

/**
 * One reusable entry in the aggregate-version-cached search index.
 * @typedef {Object} SearchEntry
 * @property {string} type User-facing result type.
 * @property {string} name Primary searchable label.
 * @property {string} meta Secondary display and search context.
 * @property {string} [searchText] Additional non-displayed searchable text.
 * @property {string[]} [aliasNames] Alternate primary labels.
 * @property {string} [year] Source record year for film pickers.
 * @property {SearchTarget} target Stable typed entity reference.
 * @property {string} href Internal entity URL.
 */

/**
 * Derived per-film, per-profession person summary on
 * `FilmRecord.peopleByProfession`.
 * @typedef {Object} FilmProfessionCredit
 * @property {string} id Person id.
 * @property {string} name
 * @property {string[]} details Role names / song titles for this film.
 * @property {Array<{category: string, period: string, placement: number}>} awards
 */

/**
 * One to-watch item in `state.watchlist`.
 * @typedef {Object} WatchlistItem
 * @property {string} id
 * @property {string} title
 * @property {string} year
 * @property {string} [letterboxdUrl]
 * @property {string} [added] Date added to the source watchlist (YYYY-MM-DD).
 * @property {string} [tmdbId]
 * @property {string} [swedishTitle]
 * @property {'S'|'A'|'B'|'C'|'D'|'E'|'F'|''} [tier] Base interest letter; combined with tierModifier it defines
 *   one exact guard bucket for order edits.
 * @property {'minus'|'plus'|''} [tierModifier] Interest tier suffix; each suffix defines a distinct tier.
 * @property {number} [order] Optional numeric global watchlist order.
 * @property {string} [director]
 * @property {string[]} [directors]
 * @property {(string|null)[]} [directorIds] `people.id` per `directors` entry, index-aligned (issue #633) - null where unresolved.
 * @property {boolean[]} [directorUncredited] Whether each `directors` entry is an owner-added editorial credit TMDB doesn't list, index-aligned (issue #784).
 * @property {string} [supabaseFilmId] Shared `films.id` UUID in Supabase.
 * @property {string} [supabaseWatchlistUpdatedAt] Timestamp of last update in Supabase `watchlist` table.
 * @property {string} [supabaseWatchlistPosition] Fractional lexicographical position string in Supabase `watchlist` table.
 * @property {string} [country]
 * @property {string} [type]
 * @property {number|string} [runtimeMinutes]
 * @property {'live-action'|'animation'|'unknown'} [medium]
 * @property {'original'|'adapted'|'unknown'} [screenplayType]
 * @property {string} [adaptationSource]
 * @property {string} [platform]
 * @property {string[]} [tags]
 * @property {FranchiseMembership[]} [franchises]
 * @property {PosterRecord|null} [poster]
 */

/**
 * A standalone watched work that has no archive appearance (for example a
 * non-Film Diary row, miniseries, short, or stage show). Kept in
 * `state.watchedOther`, separate from both the archive and the watchlist.
 * @typedef {Object} WatchedOtherEntry
 * @property {string} id `${year}::${normalized title}`.
 * @property {string} title
 * @property {string} year
 * @property {string} type Usually 'unknown'.
 * @property {string} rating Star rating text.
 * @property {number} [ratingValue]
 * @property {string} director
 * @property {FranchiseMembership[]} franchises
 * @property {number} [rowNumber] Source sheet row; absent on films an import reclassified from the archive.
 * @property {string} [normalizedTitle]
 * @property {string} [tmdbId]
 * @property {string} [letterboxdUrl]
 * @property {string} [swedishTitle]
 * @property {string[]} [directors]
 * @property {string[]} [tags]
 * @property {PosterRecord|null} [poster]
 * @property {number} [runtimeMinutes]
 * @property {'live-action'|'animation'|'unknown'} [medium]
 * @property {'original'|'adapted'|'unknown'} [screenplayType]
 * @property {string} [adaptationSource]
 * @property {string} [country]
 * @property {string} [primaryCountry]
 * @property {string} [originalLanguage]
 * @property {string} [platform]
 * @property {string} [dateWatched]
 * @property {number} [views]
 * @property {'plus'|'minus'|''} [ratingModifier]
 */

/**
 * Derived progress for one release year in the Build your Oskars journey.
 * @typedef {Object} BuildYearProgress
 * @property {string} year
 * @property {SupabaseFilmRow[]} archiveFilms Award-eligible watched films.
 * @property {SupabaseFilmRow[]} otherFilms Retained compatibility field; empty in Supabase.
 * @property {SupabaseFilmRow[]} ratingFilms All watched films rated here.
 * @property {number} totalCount
 * @property {number} ratedCount
 * @property {number} ratingPercent
 * @property {number} rankingGroupCount Multi-film exact-rating groups.
 * @property {number} reviewedRankingGroupCount Deliberately ordered groups.
 * @property {number} rankingPercent
 * @property {boolean} rankingReady Whether every watched record is rated.
 * @property {boolean} rankingComplete Whether every ranking group is reviewed.
 * @property {number} awardFilledSlots Reviewed annual categories (legacy field name).
 * @property {number} awardTotalSlots Total annual categories (legacy field name).
 * @property {number} awardPercent
 * @property {boolean} awardStarted
 * @property {boolean} awardComplete
 * @property {SupabaseFilmRow[]} posterFilms Representative poster-deck records.
 * @property {'rating'|'ranking'|'awards'|'complete'} stage Next useful stage.
 */

/**
 * A shared-catalog film joined into a Supabase workflow query.
 * @typedef {Object} SupabaseFilmRow
 * @property {string} id
 * @property {string} title
 * @property {number|null} year
 * @property {string|null} poster_url
 */

/**
 * A private watched row joined with its shared-catalog film.
 * @typedef {Object} SupabaseWatchedRow
 * @property {string} id
 * @property {string} film_id
 * @property {number|null} rating
 * @property {string|null} rating_modifier
 * @property {string|null} date_watched
 * @property {string|null} platform
 * @property {number|null} views
 * @property {string} updated_at Optimistic-concurrency token.
 * @property {SupabaseFilmRow} films
 * @property {string|null} [position] Canonical key within the exact rating bucket.
 * @property {string|null} [ranking_group_id] Existing watched tie identifier.
 * @property {string|null} [ranking_group_title] Existing watched tie label.
 * @property {boolean} [suppress_all_time_rank] Whether to omit the all-time rank.
 */

/**
 * A durable Supabase watched-film Intake joined with its watched row.
 * @typedef {Object} SupabaseIntakeWorkflow
 * @property {string} id
 * @property {string} watched_id
 * @property {number} version
 * @property {'fresh'|'watchlist'} source
 * @property {Object} steps Versioned rating, progressive-ranking, and four-level awards decisions.
 * @property {string|null} summary
 * @property {string|null} completed_at
 * @property {string} created_at
 * @property {string} updated_at Optimistic-concurrency token.
 * @property {SupabaseWatchedRow} watched
 */

/**
 * One film in a Supabase ranking.
 * @typedef {Object} SupabaseRankingEntry
 * @property {string} film_id
 * @property {string} position
 * @property {boolean} rank_confirmed
 * @property {SupabaseFilmRow} films
 */

/**
 * A source placement shown as reference in an inherited ballot pool.
 * @typedef {Object} PeriodBallotSource
 * @property {string} scope Source ceremony key.
 * @property {string} scopeType Source ceremony type.
 * @property {number} placement Source placement.
 */

/**
 * A film-shaped candidate carrying an exact inherited nomination.
 * @typedef {Object} PeriodBallotCandidate
 * @property {string} id Shared film UUID.
 * @property {string} title Film title.
 * @property {string} candidateKey Category/film/recipient/detail identity.
 * @property {string} inheritedCategory Category of the inherited nomination.
 * @property {Object} inheritedNomination Source nomination and saved credits.
 * @property {PeriodBallotSource[]} sources Source ranks, independent of destination order.
 */

/**
 * One chronological subceremony column for an inherited period nominee pool.
 * @typedef {Object} PeriodBallotStack
 * @property {string} scope Source ceremony key.
 * @property {string} scopeType Source ceremony type.
 * @property {PeriodBallotCandidate[]} candidates Candidates in source placement order.
 */

/**
 * An owner-bound broader ceremony used by the shared annual ballot editor.
 * @typedef {Object} PeriodBallotSession
 * @property {string} type URL period type.
 * @property {string} key Period key.
 * @property {string} scopeType Stored period type.
 * @property {string} childType Direct child period type.
 * @property {string[]|null} childKeys Direct child keys, or every century.
 * @property {string} label Display label.
 * @property {string} ownerId Account owning the session.
 * @property {string|null} personalAwardId Saved award UUID, or null until the first write.
 * @property {PeriodBallotCandidate[]} candidates Inherited candidate pool.
 * @property {Object[]} nominations Saved destination nominations.
 * @property {Record<string, string>} reviews Saved category outcomes.
 */

/**
 * One saved or reviewed ceremony's progress, as read_award_progress() returns it.
 * @typedef {Object} AwardProgressRow
 * @property {'years'|'decades'|'centuries'|'allTime'} scope_type
 * @property {string} scope Year, decade (`1990s`), century (`1900s`), or `alltime`.
 * @property {number} nomination_count Saved nominations across every category.
 * @property {number} reviewed_count Requested categories with a complete or no-award outcome.
 */

/**
 * A canonical, resumable watched-film editorial intake. Domain values remain
 * on the film, ranking, and award records; this record owns completion state
 * and references only.
 * @typedef {Object} WatchedFilmIntake
 * @property {number} schemaVersion Workflow schema version (currently 1).
 * @property {string} id Stable workflow id.
 * @property {string} filmId Stable watched or archive film id.
 * @property {'watchlist-transition'|'fresh'} source Entry path.
 * @property {string} [sourceRecordId] Originating watchlist record id.
 * @property {string} createdAt ISO creation timestamp.
 * @property {string} [baseRevision] Canonical revision the draft was based on.
 * @property {Object} steps Per-step and per-award-level completion decisions.
 * @property {string} [completedAt] ISO explicit-completion timestamp.
 * @property {string} [reopenedAt] ISO deliberate-reopen timestamp.
 * @property {string} [summary] Bounded completion summary derived from domain records.
 * @property {string} [auditEntryId] Canonical edit-log linkage.
 */

/**
 * One film reference inside a project's watch queue.
 * @typedef {Object} ProjectFilmRef
 * @property {'archive'|'watchlist'|'watched'|'official'|'canonical'} type Which store, official-results collection, or canonical list `id` points into.
 * @property {string} id Film or watchlist item id, or `listId::rank` for a canonical-list entry.
 * @property {string} [title] Fallback title for a canonical-list entry the list no longer resolves.
 * @property {string} [sourceId] Official-results source id `id` resolves against (type "official" only; a project's official refs always come from one source). Missing on refs created before issue #343 - resolvers default those to "academy-awards".
 * @property {number} projectOrder Queue position local to this project.
 * @property {number|null} [rank] Optional rank within the project, set by domain code and read for sort order.
 */

/**
 * A watch project in `state.projects`. Progress is derived, never stored.
 * @typedef {Object} ProjectRecord
 * @property {string} id
 * @property {string} name
 * @property {'person'|'franchise'|'tag'|'watchlist-filter'|'watch-goal'|'official-results'|'canonical-list'|'custom'} sourceType
 * @property {string} sourceId Source entity id; '' for custom projects.
 * @property {string} sourceLabel
 * @property {ProjectFilmRef[]} filmRefs
 * @property {string} createdAt ISO timestamp.
 * @property {string} updatedAt ISO timestamp.
 * @property {'active'|'complete'|'archived'} status
 * @property {boolean} pinned
 * @property {string} [sourceHref] Detail URL for a source-backed project.
 * @property {ProjectFilmRef[]} [dismissedRefs] Source references excluded on refresh.
 */

/**
 * One distinct film derived from an imported official-results period.
 * @typedef {Object} OfficialFilmCompletionRecord
 * @property {string} id Period-scoped normalized film identity.
 * @property {string} title Imported display title.
 * @property {string} year Resolved or source-period release year.
 * @property {string} periodKey Official source period.
 * @property {boolean} winner Whether the film won at least one category.
 * @property {string[]} categories Canonical nominated categories.
 * @property {string[]} winnerCategories Canonical categories the film won.
 * @property {boolean} watched Whether the current watched archive resolves the film.
 * @property {FilmRecord|null} watchedFilm Resolved watched record.
 * @property {'archive'|'watched'|''} watchedType Resolved watched store.
 * @property {WatchlistItem|null} watchlistItem Resolved current watchlist item.
 * @property {string} href Best current film or official-period URL.
 * @property {string} [tmdbId] Resolved TMDB movie id.
 * @property {string} [filmRefId] Linked catalog film id.
 * @property {string} [filmRefYear] Linked catalog release year.
 * @property {{id: string, title: string, year: string}|null} [filmRef] Linked catalog film reference.
 */

/**
 * Overall watched-film completion model for one official-results source.
 * @typedef {Object} OfficialCollectionCompletion
 * @property {string} sourceId Official-results source id this model was built for.
 * @property {OfficialResultsSource|null} source Imported source.
 * @property {string[]} periodKeys Imported source periods with nominations.
 * @property {OfficialFilmCompletionRecord[]} films Distinct period-scoped films.
 * @property {Map<string, OfficialFilmCompletionRecord>} filmsById Film lookup.
 * @property {Object} winners Overall winning-film completion group.
 * @property {Object} nominees Overall nominated-film completion group.
 * @property {Object[]} periods Per-period winner and nominee completion groups.
 * @property {Object[]} categories Per-category winner and nominee groups.
 */

/**
 * Non-persisted plan for adding one official-results collection to the watchlist.
 * @typedef {Object} OfficialCollectionWatchlistPlan
 * @property {string} scopeId Source-prefixed scope id the plan was built for.
 * @property {string} sourceId Official-results source id.
 * @property {string} sourceLabel Human-readable collection label.
 * @property {string} sourceHref Link back to the source scope.
 * @property {Object[]} ready Unambiguous unseen films ready to add.
 * @property {Object[]} needsReview Unseen films whose release year is ambiguous.
 * @property {Object[]} alreadyWatched Films already in watched state.
 * @property {Object[]} alreadyWatchlisted Films already on the watchlist.
 */

/**
 * One film item within a canonical curated list.
 * @typedef {Object} CanonicalListItem
 * @property {number} rank Rank or position in the list (1-based).
 * @property {string} title Film title.
 * @property {string} year Four-digit release year as a string.
 * @property {string} [director] Credited director name(s).
 * @property {string} [tmdbId] Resolved TMDB movie ID.
 */

/**
 * One curated canonical list definition.
 * @typedef {Object} CanonicalListDefinition
 * @property {string} id Unique list slug (e.g. 'imdb-top-250').
 * @property {string} name Display name (e.g. 'IMDb Top 250').
 * @property {string} description Human-readable description / snapshot notes.
 * @property {string} [sourceUrl] Public canonical URL for the list.
 * @property {string} [snapshotDate] Date when this snapshot was frozen.
 * @property {CanonicalListItem[]} items Ordered film entries.
 */

/**
 * Resolved entry for a canonical list with user watch/watchlist status.
 * @typedef {Object} CanonicalListResolvedItem
 * @property {number} rank Position in list.
 * @property {string} title Film title.
 * @property {string} year Release year.
 * @property {string} [director] Director name(s).
 * @property {string} [tmdbId] TMDB movie ID.
 * @property {boolean} watched Whether user has watched the film.
 * @property {FilmRecord|null} watchedFilm Matched watched film record.
 * @property {WatchlistItem|null} watchlistItem Matched watchlist item.
 * @property {string} href URL to film page or candidate link.
 */

/**
 * Computed completion model for a canonical list.
 * @typedef {Object} CanonicalListCompletion
 * @property {string} id List identifier.
 * @property {string} name List display name.
 * @property {string} description List description.
 * @property {string} sourceUrl Public reference URL.
 * @property {string} [snapshotDate] Snapshot date.
 * @property {number} total Total films in the list.
 * @property {number} watchedCount Number of watched films.
 * @property {number} watchlistCount Number of unwatched films currently on watchlist.
 * @property {number} unseenCount Number of unwatched films (total - watchedCount).
 * @property {number} percent Percentage of films watched (0-100).
 * @property {CanonicalListResolvedItem[]} items All resolved items in rank order.
 * @property {CanonicalListResolvedItem[]} unseen Unwatched resolved items.
 * @property {CanonicalListResolvedItem[]} watched Watched resolved items.
 * @property {CanonicalListResolvedItem|null} nextItem Next unwatched item to watch.
 */

/**
 * Non-persisted plan for adding unseen films from a canonical list to the watchlist.
 * @typedef {Object} CanonicalListWatchlistPlan
 * @property {string} listId Canonical list identifier.
 * @property {string} sourceLabel Human-readable list label.
 * @property {string} sourceHref Link back to the list section.
 * @property {Object[]} ready Unseen films ready to add to watchlist.
 * @property {Object[]} alreadyWatched Films already in watched state.
 * @property {Object[]} alreadyWatchlisted Films already on the watchlist.
 */

/**
 * Source period record in `state.years`, keyed by period key
 * ("1950", "1970s", "1900s", "alltime").
 * @typedef {Object} PeriodSourceRecord
 * @property {FilmRecord[]} films Source film records for the period.
 * @property {'years'|'decades'|'centuries'|'allTime'} [periodType]
 * @property {string} [sourceUrl] The bracket sheet's row-3 period URL.
 */

/**
 * Lightweight film reference inside the derived period index
 * (`state.periods[type][key].films`); the canonical film object lives in
 * `state.filmsById`. Carries `id` plus whatever per-period metadata
 * `addToPeriod` was given (typically `rank`).
 * @typedef {Object} PeriodFilmEntry
 * @property {string} id Film id.
 * @property {number} [rank] Rank within this period.
 */

/**
 * One row in a mixed watched/watchlist listing (tag, period, and franchise
 * pages): exactly one of `film` or `item` is set, and pages may carry extra
 * page-specific properties alongside. Resolved onto comparable sort values
 * by `filmAxisSortValue` (src/ui/page-utils.js).
 * @typedef {Object} FilmAxisRecord
 * @property {FilmRecord} [film] Watched film, when the row is watched.
 * @property {WatchlistItem & {tier_modifier?: string}} [item] Watchlist item or Supabase watchlist row, when the row is unwatched.
 */

/**
 * A lightweight typed reference accepted by comparison URL and resolver APIs.
 * @typedef {Object} CompareTargetReference
 * @property {'film'|'person'|'franchise'|'tag'|'project'|'period'|'category'|'song'|'role'} type
 * @property {string} id Canonical id in the type's namespace.
 */

/**
 * One resolved comparison target on the compare page: a film, person,
 * franchise, tag, project, period, category, song, or role normalized onto one capability shape
 * by `resolveCompareTarget` (src/domain/compare-targets.js).
 * @typedef {Object} CompareTarget
 * @property {'film'|'person'|'franchise'|'tag'|'project'|'period'|'category'|'song'|'role'} type
 * @property {string} id Canonical id in the type's namespace; period ids are `type:key`.
 * @property {string} displayName
 * @property {string} url Detail-page URL for the target.
 * @property {Object} record Underlying record (FilmRecord, PersonRecord, ...).
 * @property {string[]} filmIds Deduplicated watched-film ids the target represents.
 * @property {string[]} watchlistIds Deduplicated watchlist item ids the target represents.
 * @property {Record<string, string|number>} metrics Display metrics keyed by label.
 * @property {RatingStatistics} ratingStatistics Statistics over represented watched films.
 */

/**
 * Pairwise represented-item overlap between two compare targets.
 * @typedef {Object} CompareTargetOverlap
 * @property {string[]} sharedFilmIds Watched films represented by both targets.
 * @property {string[]} leftOnlyFilmIds Watched films represented only by the left target.
 * @property {string[]} rightOnlyFilmIds Watched films represented only by the right target.
 * @property {string[]} sharedWatchlistIds Watchlist items represented by both targets.
 * @property {string[]} leftOnlyWatchlistIds Watchlist items represented only by the left target.
 * @property {string[]} rightOnlyWatchlistIds Watchlist items represented only by the right target.
 */

/**
 * One proposed nomination placement change inside a previewable plan.
 * @typedef {Object} NominationPlacementChange
 * @property {string} filmId Canonical or source film id.
 * @property {string} title Film title.
 * @property {number|null} before Placement before applying the plan.
 * @property {number|null} after Placement after applying the plan.
 * @property {'added'|'moved'|'removed'} kind Change kind.
 */

/**
 * Non-persisted dry-run result for one nomination placement operation.
 * @typedef {Object} NominationPlacementPlan
 * @property {'insert'|'reorder'|'delete'|'merge'} operation Operation kind.
 * @property {boolean} ok Whether the plan is valid and applicable.
 * @property {string} periodType Award period type.
 * @property {string} periodKey Award period key.
 * @property {string} category Award category.
 * @property {NominationPlacementChange[]} changes Proposed placement changes.
 * @property {string[]} notes Preview details specific to the operation.
 * @property {string[]} warnings Non-blocking validation findings.
 * @property {string[]} errors Blocking validation findings.
 * @property {Record<string, PeriodSourceRecord>} nextPeriods Planned source-period replacements.
 * @property {Record<string, string>} sourceSignatures Source snapshots used by the stale-plan guard.
 * @property {string} editType Edit-log type.
 * @property {string} heading Preview heading, or '' to derive one from `operation`.
 * @property {string} summary Edit-log summary.
 * @property {string} sheetHint Sheet-oriented target hint.
 * @property {Object} context Edit-log context.
 * @property {EditLogChange[]} logChanges Additional non-placement log changes.
 * @property {Object} result Operation-specific result fields.
 * @property {boolean} applied Whether the plan was already applied.
 */

/**
 * One normalized field change stored in an edit-log entry.
 * @typedef {Object} EditLogChange
 * @property {string} field User-facing field label.
 * @property {string} before Normalized previous value.
 * @property {string} after Normalized new value.
 */

/**
 * Stable target identity for an edit-log entry.
 * @typedef {Object} EditLogTarget
 * @property {'film'|'watchlist'|'nomination'|'project'|'alias'|'note'|'import'|'other'} type Target kind.
 * @property {string} id Target identifier when one is available.
 * @property {string} label Human-readable target label.
 */

/**
 * One typed field restoration inside a reversible-undo payload. Values are
 * plain JSON data (string, number, boolean, null, or string array) in the
 * exact shape the owning domain setter accepts - never display strings and
 * never code.
 * @typedef {Object} EditLogUndoField
 * @property {string} key Domain setter field key.
 * @property {string} label User-facing field label.
 * @property {string|number|boolean|null|string[]} before Typed value before the edit (the value undo restores).
 * @property {string|number|boolean|null|string[]} after Typed value the edit produced (validated against current state).
 */

/**
 * Declarative field-level reversible payload persisted on an edit-log entry.
 * @typedef {Object} EditLogFieldUndoPayload
 * @property {number} version Payload contract version.
 * @property {'film-metadata'|'watchlist-metadata'|'entity-note'} kind Supported undo kind.
 * @property {Record<string, string>} target Entity identity keys for the kind.
 * @property {EditLogUndoField[]} fields Complete set of typed field restorations.
 */

/**
 * One full changed-film record stored at its exact source-period position.
 * @typedef {Object} NominationUndoFilmSnapshot
 * @property {string} key Stable film identity plus duplicate occurrence.
 * @property {number} index Source-period film-array position.
 * @property {FilmRecord} record Complete source film record.
 */

/**
 * Compact before/after delta for one structurally changed source period.
 * Full-period signatures guard unchanged records against intervening edits.
 * @typedef {Object} NominationUndoPeriodSnapshot
 * @property {string} key Source period key.
 * @property {boolean} beforeExists
 * @property {boolean} afterExists
 * @property {string} beforeSignature
 * @property {string} afterSignature
 * @property {Object|null} beforeMetadata Period fields other than `films`.
 * @property {Object|null} afterMetadata Period fields other than `films`.
 * @property {NominationUndoFilmSnapshot[]} beforeFilms
 * @property {NominationUndoFilmSnapshot[]} afterFilms
 */

/**
 * One nomination-level reversal preview row.
 * @typedef {Object} NominationUndoAction
 * @property {string} periodKey Source period containing the record.
 * @property {string} category Award category, or ''.
 * @property {string} title Film title, or ''.
 * @property {string} label Complete source/period/category/film label.
 * @property {string} before Value restored by undo.
 * @property {string} after Current value produced by the original edit.
 */

/**
 * Bounded structural nomination payload persisted on an edit-log entry.
 * @typedef {Object} EditLogNominationUndoPayload
 * @property {number} version Payload contract version.
 * @property {'nomination-periods'} kind Structural undo kind.
 * @property {NominationUndoPeriodSnapshot[]} periods Affected source deltas.
 * @property {NominationUndoAction[]} actions Reversal preview rows.
 */

/**
 * Bounded before/after snapshot for one atomic watchlist lifecycle transition.
 * @typedef {Object} EditLogWatchlistTransitionUndoPayload
 * @property {number} version Payload contract version.
 * @property {'watchlist-transition'} kind Structural undo kind.
 * @property {Object} watchlist Removed watchlist record and membership signatures.
 * @property {Object} target Resolved archive or watched identity.
 * @property {Object} watched Non-archive watched before/after records.
 * @property {Object[]} archiveFilms Changed archive source records.
 * @property {Object[]} projects Changed project records.
 * @property {Object} workflow Created intake workflow snapshot.
 * @property {Object} draftMetadata Draft marker before/after records.
 * @property {string[]} actions Previewed transition descriptions.
 */

/**
 * Declarative reversible payload. Entries without a validated payload are not
 * undoable; application always validates the recorded after-state first.
 * @typedef {EditLogFieldUndoPayload|EditLogNominationUndoPayload|EditLogWatchlistTransitionUndoPayload} EditLogUndoPayload
 */

/**
 * One user edit prepared for review and copy-back to a source sheet.
 * @typedef {Object} EditLogEntry
 * @property {string} id Timestamp-prefixed unique id.
 * @property {string} timestamp Creation time as an ISO timestamp.
 * @property {string} type Edit kind.
 * @property {string} summary User-facing description.
 * @property {string} sheetHint Source-sheet guidance.
 * @property {EditLogChange[]} changes Normalized changed fields.
 * @property {string} appliedAt Applied time as an ISO timestamp, or ''.
 * @property {Object} context Caller-owned entity context.
 * @property {EditLogTarget} [target] Stable target identity; inferred for legacy entries.
 * @property {EditLogUndoPayload|null} [undo] Reversible payload; absent or null when the edit is not undoable.
 * @property {string} [undoneAt] Undo time as an ISO timestamp, or ''.
 * @property {string} [undoEntryId] Id of the linked undo audit entry, or ''.
 */

/**
 * Bounded structured context stored by a committed import audit entry.
 * @typedef {Object} ImportHistoryContext
 * @property {'json'|'google-sheets'|'other'} sourceKind Stable source kind.
 * @property {string} source Human-readable source label.
 * @property {'merge'|'replace'} mode Committed import mode.
 * @property {'completed'|'completed-with-warnings'|'partial'} outcome Import outcome.
 * @property {string} completedAt Completion time as an ISO timestamp.
 * @property {Record<string, number>} counts Core affected-record counts.
 * @property {Object[]} ranges Bounded configured-range summaries.
 * @property {number} rangeCount Total configured-range count.
 * @property {string[]} warnings Bounded warning text.
 * @property {number} warningCount Total warning count.
 * @property {string[]} periods Bounded affected period keys.
 * @property {number} periodCount Total affected-period count.
 * @property {Object[]} restoredSections Bounded JSON replacement section counts.
 * @property {number} restoredSectionCount Total restored-section count.
 * @property {Object[]} ignoredSections Bounded JSON merge ignored-section counts.
 * @property {number} ignoredSectionCount Total ignored-section count.
 */

/**
 * One in-memory timing measurement exposed to the browser and audit tooling.
 * @typedef {Object} OskarsPerformanceEntry
 * @property {string} label Stable timer label.
 * @property {number} duration Elapsed milliseconds.
 * @property {string} extra Optional diagnostic context.
 * @property {string} path Page path and query at measurement time.
 * @property {string} timestamp Measurement time as an ISO timestamp.
 */

/**
 * Stops a performance measurement and records its elapsed duration.
 * @callback OskarsPerformanceStop
 * @param {string} [extra] Optional diagnostic context.
 * @returns {number} Elapsed milliseconds.
 */

/**
 * One configured Google Sheets range and the importer that owns it.
 * @typedef {Object} GoogleSheetRangeSpec
 * @property {string} key Stable configuration and report key.
 * @property {'list'|'diary'|'table'|'watchlist'|'franchises'|'directors'} importType
 * @property {'years'|'decades'|'centuries'|'allTime'|null} [periodTypeHint]
 * @property {string} range Google Sheets A1 range.
 */

/**
 * One raw source-row sample whose field did not land after import.
 * @typedef {Object} ImportConsistencySample
 * @property {number} rowNumber One-based sheet row number.
 * @property {string} title Source title.
 * @property {string} year Source year, or ''.
 * @property {string} [value] Source field value when applicable.
 */

/**
 * Presence-only comparison of one imported field against resulting state.
 * @typedef {Object} ImportConsistencyCheck
 * @property {string} field Stable field key.
 * @property {string} label User-facing field label.
 * @property {number} sourceCount Source rows carrying the field.
 * @property {number} missingCount Source values missing after import.
 * @property {ImportConsistencySample[]} samples Bounded missing-value samples.
 */

/**
 * One metadata batch result returned by image and metadata fetchers.
 * @typedef {Object} MetadataBatchResult
 * @property {number} attempted Items attempted.
 * @property {number} found Items updated.
 * @property {number} failed Failed lookups.
 * @property {number} skipped Previously attempted items skipped.
 * @property {Array<{id: string, title: string, year: string, reason: string}>} failures
 * @property {Array<{id: string, title: string, year: string, reason: string}>} skippedItems
 */

/**
 * Import outcome shared by parsers, Google Sheets orchestration, JSON
 * transfer, report rendering, and the compact persisted snapshot.
 * @typedef {Object} ImportReport
 * @property {string} source User-facing import source.
 * @property {'merge'|'replace'|'foundation'} [mode] Import proposal mode.
 * @property {string} [rangeKey] Stable Google Sheets range key.
 * @property {string} [sheetRange] Google Sheets A1 range.
 * @property {number} [sheetRows] Visible source-row count.
 * @property {number} filmsParsed
 * @property {number} filmsAdded
 * @property {number} filmsMerged
 * @property {number} awardsAdded
 * @property {number} awardsRejected
 * @property {number} [ruleWarnings]
 * @property {number} skipped
 * @property {string[]} periods Imported period keys.
 * @property {string[]} warnings User-facing non-fatal warnings.
 * @property {Object[]} ruleViolations Rejected data-rule details.
 * @property {Object[]} titleVariants Matched title variants.
 * @property {Object[]} [ruleWarningDetails]
 * @property {Object[]} [skippedDetails]
 * @property {ImportConsistencyCheck[]} [consistency]
 * @property {Object[]} [rangeSummaries]
 * @property {Object[]} [eligibilitySummaries]
 * @property {Object[]} [restoredSections]
 * @property {Object[]} [ignoredSections]
 * @property {Object[]} [proposalChanges] Canonical section and record changes.
 * @property {Record<string, number>} [detailTotals] Pre-compaction detail counts.
 * @property {string} [generatedAt] Snapshot generation time as an ISO timestamp.
 * @property {boolean} [preview] Whether the report represents a dry run.
 * @property {boolean|Promise<boolean>} [persisted] Replacement persistence result.
 * @property {Object[]} [missingAllTimeFilms] Ranked films absent from the all-time list.
 * @property {Object[]} [newFilmDetails] Films the import adds.
 * @property {Object[]} [rankChanges] Ranking moves the import makes.
 * @property {Object[]} [awardChanges] Award changes the import makes.
 * @property {Object[]} [preservedFieldDetails] Local values kept over differing incoming ones.
 * @property {Object[]} [sourceConflicts] Ratings or tiers that disagree across sources.
 * @property {Object[]} [consistencyChecks] Range-tagged `consistency` entries in a combined Sheets summary.
 * @property {Object} [franchiseSummary] Franchise-sheet summary in reports from the retired franchise import.
 * @property {Object} [directorSummary] Director-sheet summary in reports from the retired director import.
 * @property {Object[]} [franchiseSummaries] Range-tagged `franchiseSummary` entries.
 * @property {Object[]} [directorSummaries] Range-tagged `directorSummary` entries.
 * @property {Object[]} [officialResultIssues] Official-results rows that could not be applied.
 * @property {Object} [officialResultsSummary] Official-results nomination and match counts.
 * @property {string} [sourceKind] 'imdb' on IMDb imports; Letterboxd imports leave it unset.
 * @property {number} [watchedArchiveMerged] Letterboxd/IMDb: archive films matched.
 * @property {number} [archiveAdded] Letterboxd/IMDb: films added unranked to the archive.
 * @property {Object[]} [freshArchiveFilms] Letterboxd/IMDb: identifying info for added archive films, for metadata enrichment.
 * @property {number} [watchedOtherAdded] Letterboxd/IMDb: standalone watched films added.
 * @property {number} [watchedOtherMerged] Letterboxd/IMDb: standalone watched films merged.
 * @property {number} [watchlistAdded] Letterboxd/IMDb: watchlist items added.
 * @property {number} [watchlistMerged] Letterboxd/IMDb: watchlist items merged.
 * @property {number} [watchlistRemoved] Letterboxd/IMDb: watched watchlist items removed.
 */

/**
 * One linkable metadata facet on a compare target (country, year, tag, ...).
 * @typedef {Object} CompareFacetEntry
 * @property {string} key Dedupe/equality key.
 * @property {string} label Display label.
 * @property {string} href Link target, or '' when not linkable.
 */

/**
 * One credit on a derived person record.
 * @typedef {Object} PersonCredit
 * @property {'film'|'award'} source Directing credit vs award recipient.
 * @property {string} filmId
 * @property {string} filmTitle
 * @property {string} filmYear
 * @property {string} period Award period key, or the film year.
 * @property {string} category Award category, or 'Director'.
 * @property {number|null} placement
 * @property {string} profession
 * @property {string} originalCredit Raw credited text.
 * @property {string} [detail] Role/song detail.
 * @property {string} [subjectType] Credit subject type, if any.
 * @property {string} [subjectId] Credit subject id, if any.
 */

/**
 * Aggregate award statistics (`calculateAwardStats`, src/domain/stats.js).
 * @typedef {Object} AwardStats
 * @property {number} wins Placement-1 count.
 * @property {number} second Placement-2 count.
 * @property {number} third Placement-3 count.
 * @property {number} nominations Total awards counted.
 * @property {number} awardScore
 * @property {number} normalizedAwardScore
 * @property {'Big 5'|'Big 4'|''} bigWin
 */

/**
 * Per-period-type award scores (`calculateAwardsScores`).
 * @typedef {Object} AwardScores
 * @property {number} year
 * @property {number} decade
 * @property {number} century
 * @property {number} allTime
 */

/**
 * Derived person record in `state.peopleById` (built by
 * `rebuildPeopleIndex`; read through `ensurePeopleIndex()`).
 * @typedef {Object} PersonRecord
 * @property {string} id Normalized canonical name.
 * @property {string} name Canonical display name.
 * @property {PosterRecord|null} portrait
 * @property {string} sourceUrl Directors-sheet lane URL, or ''.
 * @property {string[]} aliases Credited name variants seen.
 * @property {string[]} professions
 * @property {PersonCredit[]} credits
 * @property {string[]} filmIds Watched archive film ids.
 * @property {string[]} watchedOtherIds Standalone watched entry ids.
 * @property {string[]} watchlistIds Known unwatched film ids.
 * @property {Object[]} [watchlistPreview] Supabase watchlist rows for people
 *   built from directory edges, where `watchlistIds` has no local items.
 * @property {AwardStats} stats Annual-award statistics.
 * @property {AwardScores} awardScores
 * @property {RatingStatistics} ratingStatistics Complete watched-filmography rating statistics.
 */

/**
 * Minimal person identity consumed by portraits and award highlights.
 * @typedef {Object} RecipientPerson
 * @property {string} id Normalized canonical name.
 * @property {string} name First-seen canonical display name.
 * @property {PosterRecord|null} portrait
 * @property {string|null} [supabasePersonId] Unambiguous database identity.
 */

/**
 * Derived role/song subject record in `state.creditSubjectsById`
 * (read through `ensureCreditSubjects()`).
 * @typedef {Object} CreditSubjectRecord
 * @property {string} id
 * @property {string} type Subject type (e.g. role vs song).
 * @property {string} title The role name or song title.
 * @property {Array<{id: string, title: string, year: string}>} films
 * @property {Array<{id: string, name: string}>} people
 * @property {Object[]} appearances
 * @property {Object[]} awards
 * @property {AwardStats} [stats]
 * @property {RatingStatistics} ratingStatistics Represented watched-film rating statistics.
 */

/**
 * Derived franchise record in `state.franchisesById` (built lazily by
 * `rebuildFranchiseIndex`; read through `ensureFranchiseIndex()`).
 * @typedef {Object} FranchiseRecord
 * @property {string} id
 * @property {string} name
 * @property {string} parentId First direct parent, or ''.
 * @property {string} parentName
 * @property {string[]} parentIds All direct parents (crossovers).
 * @property {string[]} parentNames
 * @property {string[]} childIds Sorted by child name.
 * @property {string} sourceUrl Franchise-sheet lane URL, or ''.
 * @property {Array<{filmId: string, rank: number|null, direct: boolean}>} films
 *   Rolled up through the ancestor chain; sorted by all-time rank/year/title.
 * @property {Array<{filmId: string, rank: number|null, direct: boolean}>} otherFilms
 *   Standalone watched entries rolled up through the ancestor chain.
 * @property {Array<{itemId: string, rank: number|null, direct: boolean}>} watchlistFilms
 * @property {Array<{filmId: string, rank: number|null, direct: boolean}>} unseenFilms
 *   Catalog-only entries, included when requested by the franchise detail page.
 * @property {RatingStatistics} ratingStatistics Rolled-up watched-film rating statistics.
 */

/**
 * Derived archive/watchlist collection for one normalized tag.
 * @typedef {Object} TagRecord
 * @property {string} name
 * @property {FilmRecord[]} films Unique watched films.
 * @property {WatchlistItem[]} watchlist Unique watchlist items.
 * @property {RatingStatistics} ratingStatistics Watched-film rating statistics.
 */

/**
 * Shared, owner-curated catalog tag (genre or objective grouping), distinct from a user's personal tags.
 * @typedef {Object} CatalogTagRecord
 * @property {string} id Catalog tag id.
 * @property {string} name
 * @property {'genre'|'theme'|'form'|'source'} kind
 */

/**
 * Session-only reviewed import candidate.
 * @typedef {Object} ImportProposal
 * @property {number} schemaVersion Proposal contract version.
 * @property {'preview'|'applied'} status Session state.
 * @property {'google-sheets'|'json'|'delimited'|'official-results'|'letterboxd'|'imdb'} sourceKind Source family.
 * @property {'merge'|'replace'|'foundation'|'refresh'} mode Proposal behavior.
 * @property {string} sourceRevision Deterministic source identity.
 * @property {Object} sourceConfig Non-secret source configuration.
 * @property {string} baseCandidateRevision Local candidate identity at preview.
 * @property {string} basePublishedRevision Published base carried by the draft.
 * @property {string} candidateRevision Proposed canonical identity.
 * @property {OskarsState} candidateState Temporary proposed runtime state.
 * @property {Object[]} changes Canonical section/record changes.
 * @property {{valid: boolean, errors: Array<{path: string, message: string}>}} validation Canonical findings.
 * @property {ImportReport} report Itemized preview diagnostics.
 * @property {boolean} allowed Whether proposal can be applied.
 * @property {string} createdAt Preview time as an ISO timestamp.
 */

/**
 * Device-local convenience record for the one-time Sheets foundation.
 * @typedef {Object} ImportFoundation
 * @property {number} schemaVersion Record contract version.
 * @property {string} sourceKind Source family.
 * @property {string} sourceRevision Deterministic source identity.
 * @property {Object} sourceConfig Bounded non-secret configuration.
 * @property {string} baseRevision Published base at apply time.
 * @property {string} candidateRevision Applied canonical candidate identity.
 * @property {string} establishedAt Apply time as an ISO timestamp.
 * @property {string} status Apply/verification status.
 * @property {string} [publishedRevision] Later observed published identity.
 * @property {string} [verifiedAt] Later verification time.
 */

/**
 * Legacy local attempt to stage or verify a canonical publication candidate.
 * Retained only so older backups and reconciliation metadata remain readable.
 * @typedef {Object} PublicationAttempt
 * @property {string} attemptedAt Attempt time as an ISO timestamp.
 * @property {'download'|'selected-file'} method Transfer method.
 * @property {'candidate-downloaded'|'candidate-written'|'cancelled'|'failed'|'verified'} status Non-authoritative staging or later verification result.
 * @property {string} candidateRevision Candidate identity.
 * @property {string} observedRevision Publication identity observed at the attempt.
 * @property {string} [verifiedAt] Later matching startup time.
 * @property {string} [error] Failure detail.
 */

/**
 * Legacy Firestore-sync bookkeeping that older backups may carry in
 * `draftMetadata.remoteSync`.
 * @typedef {Object} WorkspaceRemoteSync
 * @property {string} uid Firebase account that owns every stored baseline and conflict.
 * @property {Record<string, Record<string, string>>} shards Last-agreed shard revisions by section.
 * @property {Object[]} conflicts Pending explicit conflict decisions.
 * @property {string} [lastSyncAt]
 * @property {string} [lastSyncReason]
 * @property {number} [lastPushCount]
 * @property {number} [lastPullCount]
 * @property {boolean} [hadError]
 * @property {boolean} [unauthorized]
 * @property {{consecutiveFailures: number, delayMs: number, retryAfter: string}} [retry]
 */

/**
 * Private opinion-only baseline retained during one blind rebuild.
 * @typedef {Object} OpinionRebuildSession
 * @property {number} schemaVersion
 * @property {'active'|'complete'} status
 * @property {string} startedAt ISO timestamp.
 * @property {string} [finishedAt] ISO completion timestamp.
 * @property {Record<string, Object>} films Opinion fields keyed by film id.
 * @property {Record<string, Object>} watchlist Opinion fields keyed by watchlist id.
 * @property {Record<string, Object>} watchedOther Opinion fields keyed by standalone watched id.
 * @property {Object} entityNotes
 * @property {Object} localRanks
 * @property {Object} rankingReviews
 * @property {Object} awardReviews
 * @property {Object[]} sourceConflicts
 */

/**
 * @typedef {Object} OskarsState
 * @property {number} dataVersion Migration marker.
 * @property {number} creditSchemaVersion Migration marker.
 * @property {number} centuryRangeVersion Migration marker.
 * @property {number} adaptationSourceVersion Migration marker.
 * @property {number} watchlistOrderVersion Migration marker.
 * @property {number} groupedRankProjectionVersion Migration marker.
 * @property {number} watchedDateVersion Migration marker.
 * @property {number} viewingFactsVersion Migration marker.
 * @property {Record<string, PeriodSourceRecord>} years Source period records
 *   keyed by period key ("1950", "1970s", "1900s", "alltime").
 * @property {Record<string, OfficialResultsSource>} officialResults External historical results by source id.
 * @property {{director: Record<string, CollectionAwardBracket>, franchise: Record<string, CollectionAwardBracket>}} collectionAwards Personal brackets scoped to collections.
 * @property {string} view Selected home/period view.
 * @property {number} leaderboardLimit
 * @property {string} peopleSearch People-page search text.
 * @property {string} peopleSort
 * @property {string} peopleProfession
 * @property {Record<string, string>} peopleAliases Variant id -> canonical name.
 * @property {Record<string, PosterRecord>} personPortraits Person id -> portrait.
 * @property {Record<string, string>} franchiseLinks Franchise id -> sheet lane URL.
 * @property {Record<string, string>} directorLinks Person id -> sheet lane URL.
 * @property {{posterFailures: number, portraitFailures: number}} imageImportStats
 * @property {EditLogEntry[]} editLog Sheet edit-log entries.
 * @property {ProjectRecord[]} projects
 * @property {string} activeProjectId Project surfaced on the home page.
 * @property {string} publicProfileDisplayName Owner-chosen name shown on a
 *   published public profile (issue #253) - also slugified into its URL.
 *   Device-local, not canonical: publishing is a single-device, git-based
 *   action, so there is nothing to gain from syncing this across devices.
 * @property {{people: Object, periods: Object, franchises: Object, tags: Object, categories: Object, projects: Object}} entityNotes
 *   Free-text notes keyed by entity id, per entity kind.
 * @property {{franchises: Record<string, string[]>, people: Record<string, string[]>, tags: Record<string, string[]>}} localRanks
 *   Explicit within-collection film order, keyed by entity id per collection
 *   kind (issue #165) - independent of the implicit global-rank-derived
 *   order every collection page also still supports. Missing/partial
 *   entries fall back to that implicit order (`mergeLocalRankOrder`,
 *   `src/domain/local-rank.js`).
 * @property {string[]} rejectedPersonAliases
 * @property {string[]} declinedOfficialWatchlistAdds Watchlist-item ids a
 *   user explicitly removed after the shared official-results archive's
 *   automatic reconciliation added them - excluded from future automatic
 *   re-adds for that same id, but never blocks a manual re-add or any
 *   other import path from bringing the title back.
 * @property {WatchlistItem[]} watchlist
 * @property {WatchedOtherEntry[]} watchedOther
 * @property {WatchedFilmIntake[]} intakeWorkflows Versioned watched-film intake records.
 * @property {{years: Record<string, string[]>, decades: Record<string, string[]>, centuries: Record<string, string[]>, allTime: Record<string, string[]>}} rankingReviews
 *   Stable reviewed pair keys for resumable year heats and broader finals.
 * @property {{years: Record<string, Record<string, {status: 'complete'|'none', reviewedAt: string}>>}} awardReviews
 *   Explicit annual ballot completion, including reviewed-none categories.
 * @property {OpinionRebuildSession|null} opinionRebuildSession Private baseline
 *   retained while the owner rebuilds the active opinion layer blind.
 * @property {{baseRevision: string, dirty: boolean, lastLocalSaveAt: string, changedAt?: string, reason?: string, lastPublishedRevision?: string, publishedRevision?: string, reconciliationStatus?: string, requiredAction?: string, lastCanonicalCheckAt?: string, publication?: PublicationAttempt, remoteSync?: WorkspaceRemoteSync, pushHeld?: boolean}|null} draftMetadata Local-change marker and legacy canonical-reconciliation/Firestore-sync metadata. Always null for a public-profile viewer state (issue #256) - that state is never a private draft. `publication`/`remoteSync`/`pushHeld` are backward-compatible legacy fields, never written by current code (the reconciliation and Firestore-sync engines that wrote them are retired) - kept only so an old already-persisted workspace or JSON backup still hydrates without loss.
 * @property {boolean} isPublicProfileView Legacy read-only marker retained for existing serialized states. No current loader sets it.
 * @property {{slug: string, ownerName: string, revision: string, publishedAt: string}|null} publicProfileMeta Legacy public identity retained for existing serialized states. No current loader sets it.
 * @property {ImportFoundation|null} importFoundation One-time local Sheets foundation source/configuration record.
 * @property {Object[]} sourceConflicts Cross-source rating/tier conflicts.
 * @property {{checkedAt: string, ranges: Array<{key: string, checks: ImportConsistencyCheck[]}>}|null} importConsistency Persisted consistency checks.
 * @property {ImportReport|null} lastImportReport Compact persisted import report.
 * @property {string} yearFilmScope 'nominees' or 'all'.
 * @property {string} filmMediumFilter
 * @property {string} filmScreenplayFilter
 * @property {string} selectedPeriodType
 * @property {string[]} selectedYears
 * @property {Record<string, FilmRecord>} filmsById Derived canonical film store.
 * @property {Record<string, PersonRecord>} peopleById Derived; use `ensurePeopleIndex()`.
 * @property {number} peopleIndexVersion Aggregate version the people index matches.
 * @property {Object[]} peopleCreditIssues Ambiguous-credit warnings.
 * @property {Object[]|null} personAliasCandidates Cached alias suggestions.
 * @property {Record<string, CreditSubjectRecord>} creditSubjectsById Derived;
 *   use `ensureCreditSubjects()`.
 * @property {number} creditSubjectsVersion
 * @property {Record<string, FranchiseRecord>} franchisesById Derived lazily;
 *   use `ensureFranchiseIndex()`.
 * @property {number} franchiseIndexVersion
 * @property {number} franchiseIndexCatalogVersion Shared archive version, or -1 when omitted.
 * @property {{years: Record<string, {films: PeriodFilmEntry[]}>, decades: Record<string, {films: PeriodFilmEntry[]}>, centuries: Record<string, {films: PeriodFilmEntry[]}>, allTime: {films: PeriodFilmEntry[]}}} periods
 *   Derived period index of lightweight film entries.
 * @property {number} [aggregateVersion] Incremented on every aggregate rebuild.
 */

/**
 * Creates a fresh, empty application state.
 * @returns {OskarsState}
 */
window.createEmptyState = function () {
  return {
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
    // imported snapshot. JSON round-tripped (not window.cloneRecord, not
    // yet defined below when this runs at module load time) so no two
    // states ever share the same objects.
    officialResults: JSON.parse(
      JSON.stringify(window.OSKARS_BUNDLED_OFFICIAL_RESULTS || {}),
    ),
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
    intakeWorkflows: [],
    rankingReviews: { years: {}, decades: {}, centuries: {}, allTime: {} },
    awardReviews: { years: {} },
    opinionRebuildSession: null,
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
    intakeWorkflows: window.state.intakeWorkflows || [],
    rankingReviews: window.state.rankingReviews || {
      years: {},
      decades: {},
      centuries: {},
      allTime: {},
    },
    awardReviews: window.state.awardReviews || { years: {} },
    opinionRebuildSession: window.state.opinionRebuildSession || null,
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
