import { apiNoStoreJson } from "@/app/api/_helpers/apiNoStore";
import { getAuthenticatedUserId } from "@/app/api/storage/_helpers/auth";
import { TMDB_HEADERS } from "../_helpers/headers";
import { fetchTmdb } from "@/lib/tmdb/fetchTmdb";
import { logError } from "@/lib/logger";

const TMDB_BASE = "https://api.themoviedb.org/3";

/** Data-Cache lifetime for upstream TMDB details responses (12h in seconds). */
const TMDB_DETAILS_CACHE_TTL_S = 43_200;

export async function POST(request: Request) {
  try {
    const userId = await getAuthenticatedUserId();
    if (!userId) {
      return apiNoStoreJson({ error: "Unauthorized" }, { status: 401 });
    }

    const apiKey = process.env.TMDB_API_KEY;
    if (!apiKey) {
      return apiNoStoreJson(
        { error: "TMDB API key not configured" },
        { status: 500 }
      );
    }

    const { tmdb_id, type } = (await request.json()) as {
      tmdb_id: number;
      type: "movie" | "tv";
    };

    if (!tmdb_id || !type) {
      return apiNoStoreJson(
        { error: "tmdb_id and type are required" },
        { status: 400 }
      );
    }

    const endpoint = `${TMDB_BASE}/${type}/${tmdb_id}`;
    const params = new URLSearchParams({
      language: "en-US",
      append_to_response: "watch/providers,release_dates,content_ratings",
    });

    const tmdbResult = await fetchTmdb<Record<string, unknown>>(`${endpoint}?${params}`, {
      headers: {
        ...TMDB_HEADERS,
        Authorization: `Bearer ${apiKey}`,
      },
      // Opt this TMDB GET into Next's Data Cache for 12h. Grid-level
      // new-season checks (useNewSeasonChecks) fetch one details request per
      // watched show, so without this a single user's grid visit fans out to
      // hundreds of identical upstream calls. The cache key covers the URL
      // (tmdb_id + type), so every user shares one upstream response per
      // title. Only 200 responses are stored — failures bypass the cache.
      next: { revalidate: TMDB_DETAILS_CACHE_TTL_S },
    } as RequestInit);

    if (tmdbResult.kind !== "ok") {
      logError("api.tmdb.details", tmdbResult.error);
      return apiNoStoreJson(
        {
          error: tmdbResult.error,
          transient: tmdbResult.kind === "transient",
        },
        { status: tmdbResult.kind === "transient" ? 500 : (tmdbResult.status ?? 500) },
      );
    }

    const data = tmdbResult.data;

    // TMDB API response shapes
    interface TmdbReleaseDateResult {
      iso_3166_1: string;
      release_dates?: Array<{ certification: string }>;
    }
    interface TmdbContentRatingResult {
      iso_3166_1: string;
      rating?: string;
    }
    interface TmdbWatchProviderResult {
      link?: string;
      flatrate?: Array<{ provider_name: string; logo_path: string }>;
    }
    interface TmdbDetailsResponse {
      title?: string;
      name?: string;
      poster_path?: string;
      release_date?: string;
      first_air_date?: string;
      number_of_episodes?: number;
      number_of_seasons?: number;
      seasons?: Array<{ season_number: number; episode_count: number }>;
      overview?: string;
      genres?: Array<{ id: number; name: string }>;
      runtime?: number;
      episode_run_time?: number[];
      release_dates?: { results?: TmdbReleaseDateResult[] };
      content_ratings?: { results?: TmdbContentRatingResult[] };
      "watch/providers"?: {
        results?: {
          IN?: TmdbWatchProviderResult;
        };
      };
    }

    const d = data as TmdbDetailsResponse;

    // Extract US content rating (movies use release_dates, TV uses content_ratings)
    let contentRating = "";
    if (type === "movie") {
      const usRelease = d.release_dates?.results?.find(
        (r) => r.iso_3166_1 === "US" || r.iso_3166_1 === "IN",
      );
      contentRating = usRelease?.release_dates?.[0]?.certification || "";
    } else {
      const usRating = d.content_ratings?.results?.find(
        (r) => r.iso_3166_1 === "US" || r.iso_3166_1 === "IN",
      );
      contentRating = usRating?.rating || "";
    }

    const details = {
      title: d.title,
      name: d.name,
      poster_path: d.poster_path,
      release_date: type === "movie"
        ? d.release_date
        : d.first_air_date,
      number_of_episodes: type === "tv"
        ? d.number_of_episodes
        : undefined,
      number_of_seasons: type === "tv"
        ? d.number_of_seasons
        : undefined,
      seasons: type === "tv"
        ? d.seasons?.map((s) => ({
            season_number: s.season_number,
            episode_count: s.episode_count,
          }))
        : undefined,
      overview: d.overview ?? "",
      genres: d.genres ?? [],
      runtime: type === "movie" ? d.runtime : undefined,
      episode_run_time: type === "tv"
        ? d.episode_run_time
        : undefined,
      content_rating: contentRating,
      watch_providers: d["watch/providers"]?.results?.IN,
    };

    return apiNoStoreJson(details);
  } catch (err) {
    logError("api.tmdb.details", err);
    return apiNoStoreJson(
      { error: "Internal server error", transient: false },
      { status: 500 },
    );
  }
}
