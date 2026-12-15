import { apiNoStoreJson } from "@/app/api/_helpers/apiNoStore";
import { getAuthenticatedUserId } from "@/app/api/storage/_helpers/auth";
import { TMDB_HEADERS } from "../_helpers/headers";
import { fetchTmdb } from "@/lib/tmdb/fetchTmdb";
import { logError } from "@/lib/logger";

const TMDB_BASE = "https://api.themoviedb.org/3";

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

    const { tmdb_id, season_number } = (await request.json()) as {
      tmdb_id: number;
      season_number: number;
    };

    if (!tmdb_id || season_number === undefined) {
      return apiNoStoreJson(
        { error: "tmdb_id and season_number are required" },
        { status: 400 }
      );
    }

    const endpoint = `${TMDB_BASE}/tv/${tmdb_id}/season/${season_number}`;
    const params = new URLSearchParams({ language: "en-US" });

    const tmdbResult = await fetchTmdb<Record<string, unknown>>(`${endpoint}?${params}`, {
      headers: {
        ...TMDB_HEADERS,
        Authorization: `Bearer ${apiKey}`,
      },
    });

    if (tmdbResult.kind !== "ok") {
      logError("api.tmdb.season", tmdbResult.error);
      return apiNoStoreJson(
        {
          error: tmdbResult.error,
          transient: tmdbResult.kind === "transient",
        },
        { status: tmdbResult.kind === "transient" ? 500 : (tmdbResult.status ?? 500) },
      );
    }

    const data = tmdbResult.data;

    const seasonDetails = {
      season_number: data.season_number as number,
      name: (data.name as string) ?? `Season ${season_number}`,
      overview: (data.overview as string) ?? "",
      poster_path: data.poster_path as string | undefined,
      air_date: data.air_date as string | undefined,
      episodes: ((data.episodes ?? []) as Array<Record<string, unknown>>).map(
        (ep) => ({
          episode_number: ep.episode_number as number,
          name: (ep.name as string) ?? `Episode ${ep.episode_number}`,
          overview: (ep.overview as string) ?? "",
          still_path: ep.still_path as string | undefined,
          air_date: ep.air_date as string | undefined,
          runtime: ep.runtime as number | undefined,
          vote_average: ep.vote_average as number | undefined,
        })
      ),
    };

    return apiNoStoreJson(seasonDetails);
  } catch (err) {
    logError("api.tmdb.season", err);
    return apiNoStoreJson(
      { error: "Internal server error", transient: false },
      { status: 500 },
    );
  }
}
