/* Izvori filmova: ugrađeni katalog, TMDB (ceo svet filmova) i OMDb (IMDb / Rotten Tomatoes). */
(function (root) {
  "use strict";

  const GENRES = {
    action: ["Akcija", 28], adventure: ["Avantura", 12], animation: ["Animirani", 16],
    comedy: ["Komedija", 35], crime: ["Krimi", 80], documentary: ["Dokumentarni", 99],
    drama: ["Drama", 18], family: ["Porodični", 10751], fantasy: ["Fantazija", 14],
    history: ["Istorijski", 36], horror: ["Horor", 27], music: ["Muzički", 10402],
    mystery: ["Misterija", 9648], romance: ["Romansa", 10749], scifi: ["Naučna fantastika", 878],
    thriller: ["Triler", 53], war: ["Ratni", 10752], western: ["Vestern", 37],
  };
  const FROM_TMDB = Object.fromEntries(Object.entries(GENRES).map(([k, v]) => [v[1], k]));

  const plain = (s) => String(s).normalize("NFKD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
  // Isti film iz dva izvora dobija isti id, pa se odgovori čuvaju i kad promeniš izvor.
  const makeId = (title, year) => plain(title).replace(/[^\p{L}\p{N}]/gu, "") + "|" + (year || "");

  function starter() {
    return root.STARTER_MOVIES.map((m) => ({
      id: makeId(m.t, m.y), title: m.t, year: m.y, genres: m.g, cast: m.c, director: m.d,
      overview: m.o, poster: m.p, votes: m.v || 0,
      ratings: { imdb: m.i, rt: m.r },
    }));
  }

  function matches(m, f) {
    if (f.genre && !m.genres.includes(f.genre)) return false;
    if (f.from && !(m.year >= f.from)) return false;
    if (f.to && !(m.year <= f.to)) return false;
    if (f.minRating && !((m.ratings.imdb || m.ratings.tmdb || 0) >= f.minRating)) return false;
    if (f.query) {
      const hay = plain([m.title, m.director, ...(m.cast || [])].join(" "));
      if (!plain(f.query).split(/\s+/).every((w) => hay.includes(w))) return false;
    }
    return true;
  }

  async function getJson(url, options) {
    const res = await fetch(url, options);
    if (!res.ok) {
      const err = new Error("HTTP " + res.status);
      err.status = res.status;
      throw err;
    }
    return res.json();
  }

  /* ---------- TMDB ---------- */
  function tmdb(key, path, params = {}) {
    const q = new URLSearchParams({ include_adult: "false", language: "en-US" });
    for (const k in params) if (params[k]) q.set(k, params[k]);
    // Radi i sa kratkim "API Key" i sa dugačkim "Read Access Token".
    const isToken = key.length > 40;
    if (!isToken) q.set("api_key", key);
    return getJson(`https://api.themoviedb.org/3${path}?${q}`,
      isToken ? { headers: { Authorization: "Bearer " + key } } : undefined);
  }

  function fromTmdb(m) {
    const year = Number((m.release_date || "").slice(0, 4)) || null;
    return {
      id: makeId(m.title, year), tmdbId: m.id, title: m.title, year,
      genres: (m.genre_ids || (m.genres || []).map((g) => g.id)).map((g) => FROM_TMDB[g]).filter(Boolean),
      overview: m.overview,
      poster: m.poster_path ? "https://image.tmdb.org/t/p/w500" + m.poster_path : null,
      votes: m.vote_count || 0,
      ratings: { tmdb: m.vote_count ? Math.round(m.vote_average * 10) / 10 : undefined },
    };
  }
  const usable = (list) => list.map(fromTmdb).filter((m) => m.poster && m.year && m.genres.length);

  async function tmdbDiscover(key, f, page) {
    const today = new Date().toISOString().slice(0, 10);
    const until = f.to ? f.to + "-12-31" : today;
    const data = f.query
      ? await tmdb(key, "/search/movie", { query: f.query, page })
      : await tmdb(key, "/discover/movie", {
          page, sort_by: "popularity.desc", "vote_count.gte": 150,
          with_genres: f.genre && GENRES[f.genre][1],
          "primary_release_date.gte": f.from && f.from + "-01-01",
          "primary_release_date.lte": until < today ? until : today,
          "vote_average.gte": f.minRating,
        });
    let movies = usable(data.results);
    // Pretraga po naslovu na TMDB-u ne prima ostale filtere, pa ih primenjujemo ovde.
    if (f.query) movies = movies.filter((m) => matches(m, { ...f, query: "" }));
    return { movies, pages: Math.min(data.total_pages, 500) };
  }

  const tmdbSimilar = async (key, tmdbId) =>
    usable((await tmdb(key, `/movie/${tmdbId}/recommendations`)).results);

  async function tmdbDetails(key, movie) {
    const d = await tmdb(key, `/movie/${movie.tmdbId}`, { append_to_response: "credits,keywords" });
    const director = d.credits.crew.find((c) => c.job === "Director");
    return {
      imdbId: d.imdb_id || undefined,
      runtime: d.runtime || undefined,
      director: director && director.name,
      cast: d.credits.cast.slice(0, 5).map((c) => c.name),
      keywords: d.keywords.keywords.slice(0, 12).map((k) => k.name),
    };
  }

  /* ---------- OMDb ---------- */
  async function omdb(key, movie) {
    const q = new URLSearchParams({ apikey: key });
    if (movie.imdbId) q.set("i", movie.imdbId);
    else { q.set("t", movie.title); q.set("y", movie.year); q.set("type", "movie"); }
    const d = await getJson("https://www.omdbapi.com/?" + q);
    if (d.Response === "False") return {};
    const rt = (d.Ratings || []).find((r) => r.Source === "Rotten Tomatoes");
    const out = {};
    if (parseFloat(d.imdbRating)) out.imdb = parseFloat(d.imdbRating);
    if (rt) out.rt = parseInt(rt.Value, 10);
    if (parseInt(d.Metascore, 10)) out.meta = parseInt(d.Metascore, 10);
    return out;
  }

  const api = { GENRES, makeId, starter, matches, tmdb, tmdbDiscover, tmdbSimilar, tmdbDetails, omdb };
  if (typeof module !== "undefined") module.exports = api;
  else root.MovieApi = api;
})(typeof window !== "undefined" ? window : globalThis);
