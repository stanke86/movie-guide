/* Model ukusa: uči iz svajpova koje žanrove, reditelje, glumce, decenije i teme voliš.
   Za svaku osobinu poredi koliko često je lajkuješ u odnosu na svoj prosek. Osobine sa
   malo podataka se "vuku" ka nuli, pa jedan svajp ne može da preokrene preporuke. */
(function (root) {
  "use strict";

  // weight: koliko tip osobine utiče; prior: koliko svajpova treba da bi mu se verovalo
  const GROUPS = {
    genre: { weight: 1.6, prior: 3 },
    pair: { weight: 0.8, prior: 3 },
    director: { weight: 1.0, prior: 1.5 },
    cast: { weight: 0.9, prior: 2 },
    keyword: { weight: 0.8, prior: 2 },
    decade: { weight: 0.5, prior: 4 },
  };
  const VOTE_WEIGHT = { like: 1, loved: 1.5, nope: 1, bad: 1.5 };
  const isLike = (vote) => vote === "like" || vote === "loved";
  const logit = (p) => Math.log(p / (1 - p));
  const sigmoid = (x) => 1 / (1 + Math.exp(-x));

  function features(m) {
    const genres = [...(m.genres || [])].sort();
    const pair = [];
    genres.forEach((a, i) => genres.slice(i + 1).forEach((b) => pair.push(a + "+" + b)));
    return {
      genre: genres,
      pair,
      director: m.director ? [m.director] : [],
      cast: (m.cast || []).slice(0, 5),
      keyword: (m.keywords || []).slice(0, 12),
      decade: m.year ? [String(Math.floor(m.year / 10) * 10)] : [],
    };
  }

  /* votes: [{vote, movie}] */
  function train(votes) {
    const stats = {};
    for (const g in GROUPS) stats[g] = new Map();
    let likes = 0, total = 0;
    for (const { vote, movie } of votes) {
      const w = VOTE_WEIGHT[vote];
      if (!w) continue; // "skip" ne govori ništa o ukusu
      total += w;
      if (isLike(vote)) likes += w;
      const f = features(movie);
      for (const g in GROUPS) {
        for (const name of f[g]) {
          const s = stats[g].get(name) || { likes: 0, total: 0, n: 0 };
          s.total += w;
          s.n += 1;
          if (isLike(vote)) s.likes += w;
          stats[g].set(name, s);
        }
      }
    }
    return { stats, total, base: (likes + 2) / (total + 4) };
  }

  function weightOf(model, group, name) {
    const s = model.stats[group].get(name);
    if (!s) return 0;
    const { prior } = GROUPS[group];
    return logit((s.likes + prior * model.base) / (s.total + prior)) - logit(model.base);
  }

  /* Opšti kvalitet filma, od oko -1 do 1. Ocena sa malo glasova vredi manje. */
  function quality(m) {
    const r = m.ratings || {};
    const score = r.imdb || r.tmdb;
    if (!score) return 0;
    const votes = m.votes || 1000;
    const adjusted = (score * votes + 6.5 * 1000) / (votes + 1000);
    return Math.max(-1, Math.min(1, (adjusted - 6.5) / 2));
  }

  function score(model, m) {
    const f = features(m);
    let sum = 0;
    const reasons = [];
    for (const g in GROUPS) {
      if (!f[g].length) continue;
      const ws = f[g].map((name) => ({ group: g, name, w: weightOf(model, g, name) }));
      // Koren broja umesto proseka: više poklapanja vredi više, ali ne linearno.
      sum += (GROUPS[g].weight * ws.reduce((a, x) => a + x.w, 0)) / Math.sqrt(ws.length);
      if (g !== "pair") reasons.push(...ws.filter((x) => x.w > 0.15));
    }
    const total = sum + 0.7 * quality(m);
    reasons.sort((a, b) => b.w * GROUPS[b.group].weight - a.w * GROUPS[a.group].weight);
    return { score: total, match: Math.max(1, Math.min(99, Math.round(100 * sigmoid(logit(model.base) + total)))), reasons };
  }

  function rank(model, movies) {
    return movies
      .map((movie) => ({ movie, ...score(model, movie) }))
      .sort((a, b) => b.score - a.score);
  }

  /* Sledeća kartica: uglavnom najbolji pogoci, a povremeno nešto novo da model ne bi
     vrteo samo isti žanr. Na početku istražuje više. */
  function pickNext(model, movies, rnd = Math.random) {
    if (!movies.length) return null;
    const explore = Math.max(0.15, 1 - model.total / 20);
    if (rnd() < explore) {
      const known = movies.filter((m) => (m.votes || 0) > 2000);
      const pool = known.length > 20 ? known : movies;
      let best = null;
      for (let i = 0; i < 5; i++) { // poznatiji i bolji filmovi daju jasniji odgovor
        const m = pool[Math.floor(rnd() * pool.length)];
        const s = quality(m) + Math.log10((m.votes || 100) + 1) / 5;
        if (!best || s > best.s) best = { m, s };
      }
      return best.m;
    }
    const top = rank(model, movies).slice(0, 25);
    return top[Math.floor(rnd() * rnd() * top.length)].movie;
  }

  function topFeatures(model, group, sign, limit) {
    return [...model.stats[group].entries()]
      .map(([name, s]) => ({ name, n: s.n, w: weightOf(model, group, name) }))
      .filter((x) => x.w * sign > 0.1)
      .sort((a, b) => (b.w - a.w) * sign)
      .slice(0, limit);
  }

  const api = { train, score, rank, pickNext, topFeatures, isLike };
  if (typeof module !== "undefined") module.exports = api;
  else root.Recommender = api;
})(this);
