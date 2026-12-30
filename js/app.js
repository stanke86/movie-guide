(function () {
  "use strict";
  const { GENRES } = MovieApi;
  const $ = (sel) => document.querySelector(sel);
  const STORE = "sta-gledamo-v1";
  const MIN_VOTES_FOR_MATCH = 5; // pre toga procenat poklapanja nema smisla

  /* h("div", {class: "x", onclick: fn}, dete, "tekst") — tekst nikad ne ide kao HTML */
  function h(tag, attrs, ...children) {
    const el = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs || {})) {
      if (k.startsWith("on")) el.addEventListener(k.slice(2), v);
      else if (v !== undefined && v !== null && v !== false) el.setAttribute(k, v);
    }
    el.append(...children.flat().filter((c) => c !== null && c !== undefined && c !== false));
    return el;
  }

  /* ---------- Stanje ---------- */
  const emptyState = () => ({ votes: {}, order: [], filters: {}, keys: {}, omdb: {} });
  function readState() {
    try {
      return { ...emptyState(), ...JSON.parse(localStorage.getItem(STORE)) };
    } catch {
      return emptyState();
    }
  }
  let state = readState();
  function save() {
    try {
      localStorage.setItem(STORE, JSON.stringify(state));
    } catch {
      toast("Pregledač ne dozvoljava čuvanje podataka.");
    }
  }

  let model;
  const retrain = () => { model = Recommender.train(Object.values(state.votes)); };
  retrain();

  const starter = MovieApi.starter();
  let pool = new Map();      // filmovi koji odgovaraju trenutnim filterima
  let current = null, next = null;
  let generation = 0;        // menja se sa filterima; zastareli odgovori se odbacuju
  let paging = null;         // { left: [strane], source: "starter" | "tmdb" }
  let loading = null;
  let view = "swipe";

  let toastTimer;
  function toast(text) {
    $("#toast").textContent = text;
    $("#toast").classList.add("show");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => $("#toast").classList.remove("show"), 3200);
  }

  const genreName = (g) => (GENRES[g] ? GENRES[g][0] : g);
  const available = () =>
    [...pool.values()].filter((m) => !state.votes[m.id] && m !== current && m !== next);

  /* ---------- Učitavanje filmova ---------- */
  const addAll = (movies) => movies.forEach((m) => { if (!pool.has(m.id)) pool.set(m.id, m); });

  function useStarter() {
    paging = { source: "starter", left: [] };
    addAll(starter.filter((m) => MovieApi.matches(m, state.filters)));
  }

  async function loadMore() {
    if (loading || !paging || !paging.left.length) return loading;
    const gen = generation;
    const pages = paging.left.splice(0, 3);
    loading = Promise.all(pages.map((p) => MovieApi.tmdbDiscover(state.keys.tmdb, state.filters, p)))
      .then((res) => { if (gen === generation) res.forEach((r) => addAll(r.movies)); })
      .catch(() => { if (gen === generation) toast("TMDB trenutno ne odgovara."); })
      .finally(() => { if (gen === generation) loading = null; });
    return loading;
  }

  async function resetPool() {
    const gen = ++generation;
    pool = new Map();
    current = next = null;
    loading = null;
    paging = null;
    renderFilterChip();
    if (!state.keys.tmdb) {
      useStarter();
    } else {
      showDeckMessage("Tražim filmove…");
      try {
        const first = await MovieApi.tmdbDiscover(state.keys.tmdb, state.filters, 1);
        if (gen !== generation) return;
        addAll(first.movies);
        paging = { source: "tmdb", left: Array.from({ length: Math.max(0, first.pages - 1) }, (_, i) => i + 2) };
        await loadMore();
        if (gen !== generation) return;
      } catch (err) {
        if (gen !== generation) return;
        toast(err.status === 401 ? "TMDB ključ nije ispravan. Koristim ugrađeni katalog."
          : "TMDB nije dostupan. Koristim ugrađeni katalog.");
        useStarter();
      }
    }
    await fillDeck();
    if (view === "foryou") renderForYou();
  }

  /* Na TMDB-u lajkovan film dovodi i svoje "slične filmove" u izbor. */
  function addSimilar(movie) {
    const gen = generation;
    if (!paging || paging.source !== "tmdb" || !movie.tmdbId) return;
    MovieApi.tmdbSimilar(state.keys.tmdb, movie.tmdbId)
      .then((list) => {
        if (gen === generation) addAll(list.filter((m) => MovieApi.matches(m, state.filters)));
      })
      .catch(() => {}); // samo dodatak, glavni izbor radi i bez ovoga
  }

  /* Dopuni film glumcima/temama (TMDB) i ocenama (OMDb). Vraća true ako ima novosti. */
  const enriching = new Map();
  function enrich(movie) {
    if (!enriching.has(movie.id)) enriching.set(movie.id, doEnrich(movie));
    return enriching.get(movie.id);
  }
  async function doEnrich(movie) {
    let changed = false;
    if (state.keys.tmdb && movie.tmdbId && !movie.cast) {
      try {
        Object.assign(movie, await MovieApi.tmdbDetails(state.keys.tmdb, movie));
        changed = true;
      } catch { enriching.delete(movie.id); }
    }
    if (state.keys.omdb) {
      try {
        if (!state.omdb[movie.id]) {
          const fresh = await MovieApi.omdb(state.keys.omdb, movie);
          if (Object.keys(fresh).length) { state.omdb[movie.id] = fresh; save(); }
        }
        if (state.omdb[movie.id]) { Object.assign(movie.ratings, state.omdb[movie.id]); changed = true; }
      } catch (err) {
        enriching.delete(movie.id);
        if (err.status === 401) toast("OMDb ključ nije ispravan ili je dnevni limit potrošen.");
      }
    }
    if (changed && state.votes[movie.id]) { // odgovor je stigao posle svajpa
      state.votes[movie.id].movie = compact(movie);
      retrain();
      save();
    }
    return changed;
  }

  /* ---------- Špil ---------- */
  async function fillDeck() {
    const gen = generation;
    if (available().length < 40) {
      const more = loadMore();
      if (!available().length) await more;
      if (gen !== generation) return;
    }
    if (!current) { current = next || Recommender.pickNext(model, available()); next = null; }
    if (current && !next) next = Recommender.pickNext(model, available());
    renderDeck();
  }

  function showDeckMessage(title, text, ...buttons) {
    $("#deck").replaceChildren(h("div", { class: "empty" }, h("h2", {}, title), text && h("p", {}, text), buttons));
    updateControls();
  }

  function renderDeck() {
    if (!current) {
      if (paging && paging.left.length) { // strana bez novih filmova: probaj sledeću
        showDeckMessage("Tražim filmove…");
        const gen = generation;
        loadMore().then(() => { if (gen === generation) fillDeck(); });
        return;
      }
      showDeckMessage("Nema više filmova", "Pogledao/la si sve što odgovara filterima. Proširi izbor pa nastavi.",
        h("button", { class: "btn", type: "button", onclick: openFilters }, "Promeni filtere"));
      return;
    }
    const cards = [];
    if (next) cards.push(buildCard(next, false));
    const top = buildCard(current, true);
    cards.push(top);
    $("#deck").replaceChildren(...cards);
    makeDraggable(top);
    updateControls();
    for (const m of [current, next].filter(Boolean)) {
      enrich(m).then((changed) => {
        const slot = document.querySelector(`#deck .card[data-id="${CSS.escape(m.id)}"] .ratings`);
        if (changed && slot) slot.replaceWith(ratingsRow(m));
      });
    }
  }

  function updateControls() {
    for (const id of ["nope", "loved", "like", "skip"]) $("#btn-" + id).disabled = !current;
    $("#btn-undo").disabled = !state.order.length;
    const n = model.total ? Object.values(state.votes).filter((v) => v.vote !== "skip").length : 0;
    $("#hint").textContent = n < MIN_VOTES_FOR_MATCH
      ? "← ne zanima me · ↑ gledano, super · hoću →"
      : `Učim iz ${n} ${plural(n, "ocene", "ocene", "ocena")}`;
  }
  function plural(n, one, few, many) {
    const d = n % 10, t = n % 100;
    if (d === 1 && t !== 11) return one;
    return d >= 2 && d <= 4 && (t < 12 || t > 14) ? few : many;
  }

  function ratingsRow(m, withMatch = true) {
    const r = m.ratings || {};
    const items = [];
    if (withMatch && Object.keys(state.votes).length >= MIN_VOTES_FOR_MATCH) {
      items.push(h("span", { class: "rating match" }, Recommender.score(model, m).match + "% za tebe"));
    }
    if (r.imdb) items.push(h("span", { class: "rating imdb" }, "IMDb " + r.imdb.toFixed(1)));
    if (r.rt !== undefined) items.push(h("span", { class: "rating rt" }, "🍅 " + r.rt + "%"));
    if (r.meta) items.push(h("span", { class: "rating" }, "Metacritic " + r.meta));
    if (r.tmdb) items.push(h("span", { class: "rating tmdb" }, "TMDB " + r.tmdb.toFixed(1)));
    if (!r.imdb && r.rt === undefined && !r.tmdb) items.push(h("span", { class: "rating" }, "Bez ocene"));
    return h("div", { class: "ratings" }, items);
  }

  const metaText = (m) =>
    [m.genres.map(genreName).join(", "), m.runtime && m.runtime + " min"].filter(Boolean).join(" · ");

  function posterImg(m, cls, onfail) {
    if (!m.poster) return null;
    return h("img", { class: cls, src: m.poster, alt: "", draggable: "false",
      onerror: (e) => { onfail && onfail(); e.target.remove(); } });
  }

  function buildCard(m, isTop) {
    const card = h("article", { class: "card" + (isTop ? "" : " next"), "data-id": m.id, "aria-hidden": isTop ? null : "true" });
    const fallback = () => card.prepend(h("div", { class: "no-poster" }, m.title));
    if (m.poster) card.append(posterImg(m, "blur"), posterImg(m, "poster", fallback));
    else fallback();
    card.append(
      h("div", { class: "info" },
        h("h2", {}, m.title + " ", h("small", {}, String(m.year || ""))),
        ratingsRow(m),
        h("p", { class: "meta" }, metaText(m)),
        h("p", { class: "overview" }, m.overview || ""),
        h("button", { class: "more", type: "button", tabindex: isTop ? null : "-1", onclick: () => openMovie(m) }, "Više o filmu")),
      h("span", { class: "stamp like" }, "HOĆU"),
      h("span", { class: "stamp nope" }, "NE"),
      h("span", { class: "stamp loved" }, "GLEDANO ★"));
    return card;
  }

  function makeDraggable(card) {
    let start = null, dx = 0, dy = 0;
    const stamp = (name, v) => { card.querySelector(".stamp." + name).style.opacity = Math.max(0, Math.min(1, v)); };
    const paint = () => {
      const up = -dy > Math.abs(dx);
      card.style.transform = `translate(${dx}px, ${dy}px) rotate(${dx / 18}deg)`;
      stamp("like", up ? 0 : dx / 90);
      stamp("nope", up ? 0 : -dx / 90);
      stamp("loved", up ? -dy / 110 : 0);
    };
    card.addEventListener("pointerdown", (e) => {
      if (start || e.button || e.target.closest("button")) return;
      start = { x: e.clientX, y: e.clientY, t: e.timeStamp, id: e.pointerId };
      card.setPointerCapture(e.pointerId);
      card.classList.remove("settle");
    });
    card.addEventListener("pointermove", (e) => {
      if (!start || e.pointerId !== start.id) return;
      dx = e.clientX - start.x;
      dy = e.clientY - start.y;
      paint();
    });
    const end = (e) => {
      if (!start || e.pointerId !== start.id) return;
      const ms = Math.max(1, e.timeStamp - start.t);
      start = null;
      const flick = Math.abs(dx) / ms > 0.5 && Math.abs(dx) > 35;
      const limit = Math.min(110, card.offsetWidth * 0.28);
      if (e.type === "pointerup") {
        if (-dy > Math.abs(dx) && -dy > 110) return vote("loved");
        if (Math.abs(dx) > Math.abs(dy) && (Math.abs(dx) > limit || flick)) return vote(dx > 0 ? "like" : "nope");
      }
      dx = dy = 0;
      card.classList.add("settle");
      paint();
    };
    card.addEventListener("pointerup", end);
    card.addEventListener("pointercancel", end);
  }

  function flyAway(card, kind) {
    const w = innerWidth, y = innerHeight;
    const to = { like: [w * 1.3, 0, 25], nope: [-w * 1.3, 0, -25], loved: [0, -y * 1.2, 0], skip: [0, y * 1.2, 0] }[kind];
    const ghost = card.cloneNode(true);
    ghost.removeAttribute("data-id");
    ghost.setAttribute("aria-hidden", "true");
    ghost.style.pointerEvents = "none";
    ghost.style.zIndex = 5;
    const stamp = ghost.querySelector(".stamp." + kind);
    if (stamp) stamp.style.opacity = 1;
    $("#deck").append(ghost);
    const still = matchMedia("(prefers-reduced-motion: reduce)").matches;
    ghost.animate(
      [{ transform: card.style.transform || "none" }, { transform: `translate(${to[0]}px, ${to[1]}px) rotate(${to[2]}deg)` }],
      { duration: still ? 1 : 320, easing: "ease-in", fill: "forwards" }).finished.finally(() => ghost.remove());
  }

  /* ---------- Glasanje ---------- */
  const compact = (m) => {
    const { id, tmdbId, imdbId, title, year, genres, director, cast, keywords, overview, poster, votes, ratings, runtime } = m;
    return { id, tmdbId, imdbId, title, year, genres, director, cast, keywords, overview, poster, votes, ratings, runtime };
  };

  function record(movie, kind, watched) {
    state.votes[movie.id] = { vote: kind, watched: Boolean(watched), at: Date.now(), movie: compact(movie) };
    state.order = state.order.filter((id) => id !== movie.id).concat(movie.id);
    retrain();
    save();
    if (Recommender.isLike(kind)) addSimilar(movie);
  }

  function vote(kind) {
    if (!current) return;
    const movie = current;
    const card = $("#deck .card:not(.next)");
    record(movie, kind, kind === "loved");
    current = next;
    next = null;
    fillDeck();
    if (card) flyAway(card, kind);
  }

  function undo() {
    const id = state.order.pop();
    if (!id) return;
    const { movie } = state.votes[id];
    delete state.votes[id];
    retrain();
    save();
    // Vraćamo isti objekat iz izbora, da ne bi postojale dve kopije istog filma.
    next = current;
    current = pool.get(id) || movie;
    renderDeck();
  }

  /* Glas iz liste (ne sa špila) */
  function voteFor(movie, kind, watched) {
    record(movie, kind, watched);
    if (current && current.id === movie.id) current = null;
    if (next && next.id === movie.id) next = null;
    fillDeck();
    renderView();
  }

  /* ---------- Za tebe / Lista / Ukus ---------- */
  function reasonText(reasons) {
    const parts = reasons.slice(0, 3).map((r) => (r.group === "genre" ? "žanr " + genreName(r.name).toLowerCase()
      : r.group === "decade" ? r.name + "-e" : r.name));
    return parts.length ? "Jer voliš: " + parts.join(", ") : "";
  }

  function movieRow(m, extra, ...buttons) {
    return h("article", { class: "item" },
      h("button", { class: "thumb", type: "button", "aria-label": m.title, onclick: () => openMovie(m) }, posterImg(m)),
      h("div", {},
        h("button", { class: "title", type: "button", onclick: () => openMovie(m) }, `${m.title} (${m.year || "?"})`),
        ratingsRow(m, !state.votes[m.id]), h("p", { class: "meta" }, metaText(m)),
        extra && h("p", { class: "why" }, extra),
        h("div", { class: "row" }, buttons)));
  }
  const mini = (text, onclick) => h("button", { class: "mini", type: "button", onclick }, text);
  const goSwipe = () => h("button", { class: "btn", type: "button", onclick: () => show("swipe") }, "Idi na svajpovanje");

  function renderForYou() {
    const box = $("#view-foryou");
    const need = MIN_VOTES_FOR_MATCH - Object.values(state.votes).filter((v) => v.vote !== "skip").length;
    if (need > 0) {
      box.replaceChildren(h("div", { class: "empty" }, h("h2", {}, "Još te upoznajem"),
        h("p", {}, `Oceni još ${need} ${plural(need, "film", "filma", "filmova")} i ovde će biti preporuke po tvom ukusu.`), goSwipe()));
      return;
    }
    const movies = [...pool.values()].filter((m) => !state.votes[m.id]);
    const top = Recommender.rank(model, movies).slice(0, 30);
    box.replaceChildren(h("h2", {}, "Za tebe"),
      h("p", { class: "lead" }, top.length ? "Najbolji pogoci za tvoj ukus. Važe i filteri koje si izabrao/la."
        : "Nema filmova za ove filtere."),
      ...top.map(({ movie, reasons }) => movieRow(movie, reasonText(reasons),
        mini("♥ Hoću", () => voteFor(movie, "like")),
        mini("★ Gledano", () => voteFor(movie, "loved", true)),
        mini("✕ Ne", () => voteFor(movie, "nope")))));
  }

  function renderList() {
    const all = state.order.map((id) => state.votes[id]).filter(Boolean).reverse();
    const todo = all.filter((v) => v.vote === "like" && !v.watched);
    const seen = all.filter((v) => v.watched);
    const box = $("#view-list");
    if (!todo.length && !seen.length) {
      box.replaceChildren(h("div", { class: "empty" }, h("h2", {}, "Lista je prazna"),
        h("p", {}, "Svajpuj film udesno i pojaviće se ovde."), goSwipe()));
      return;
    }
    // Dugmad menjaju ocenu istog filma; model odmah uči iz toga.
    const remove = (m) => {
      delete state.votes[m.id];
      state.order = state.order.filter((id) => id !== m.id);
      retrain();
      save();
      updateControls();
      renderList();
    };
    box.replaceChildren(h("h2", {}, "Moja lista"),
      h("p", { class: "lead" }, todo.length ? `Za gledanje: ${todo.length}` : "Sve si pogledao/la."),
      ...todo.map(({ movie }) => movieRow(movie, "",
        mini("👍 Gledano, dobar", () => voteFor(movie, "loved", true)),
        mini("👎 Gledano, loš", () => voteFor(movie, "bad", true)),
        mini("Ukloni", () => remove(movie)))),
      ...(seen.length ? [h("h3", {}, "Gledano")] : []),
      ...seen.map(({ movie, vote: v }) => movieRow(movie, v === "bad" ? "Nije ti se svideo" : "Svideo ti se",
        mini("Ukloni", () => remove(movie)))));
  }

  function renderTaste() {
    const box = $("#view-taste");
    const votes = Object.values(state.votes).filter((v) => v.vote !== "skip");
    if (votes.length < MIN_VOTES_FOR_MATCH) {
      box.replaceChildren(h("div", { class: "empty" }, h("h2", {}, "Tvoj ukus se tek otkriva"),
        h("p", {}, "Posle nekoliko svajpova ovde vidiš šta je aplikacija naučila o tebi."), goSwipe()));
      return;
    }
    const bars = (title, group, sign, limit, name = (x) => x) => {
      const items = Recommender.topFeatures(model, group, sign, limit);
      if (!items.length) return [];
      return [h("h3", {}, title), ...items.map((x) => h("div", { class: "bar" }, h("span", {}, name(x.name)),
        h("span", { class: "track" }, h("span", { class: "fill" + (sign < 0 ? " neg" : ""),
          style: `width:${Math.round(Math.min(1, Math.abs(x.w) / 2) * 100)}%` }))))];
    };
    const liked = votes.filter((v) => Recommender.isLike(v.vote)).length;
    box.replaceChildren(h("h2", {}, "Moj ukus"),
      h("p", { class: "lead" }, `Ocenjeno: ${votes.length}, od toga ti se sviđa: ${liked}.`),
      ...bars("Žanrovi koje voliš", "genre", 1, 6, genreName),
      ...bars("Žanrovi koje izbegavaš", "genre", -1, 5, genreName),
      ...bars("Reditelji", "director", 1, 5),
      ...bars("Glumci", "cast", 1, 6),
      ...bars("Teme", "keyword", 1, 6),
      ...bars("Decenije", "decade", 1, 3, (d) => d + "-e"));
  }

  const RENDER = { swipe: updateControls, foryou: renderForYou, list: renderList, taste: renderTaste };
  const renderView = () => RENDER[view]();
  function show(name) {
    view = name;
    document.querySelectorAll(".view").forEach((v) => { v.hidden = v.id !== "view-" + name; });
    document.querySelectorAll(".tabs button").forEach((b) => {
      if (b.dataset.view === name) b.setAttribute("aria-current", "page");
      else b.removeAttribute("aria-current");
    });
    $("#view-" + name).scrollTop = 0;
    renderView();
  }

  /* ---------- Dijalozi ---------- */
  function openMovie(m) {
    const dlg = $("#dlg-movie");
    const draw = () => {
      const link = m.imdbId ? "https://www.imdb.com/title/" + m.imdbId + "/"
        : "https://www.imdb.com/find/?s=tt&q=" + encodeURIComponent(`${m.title} ${m.year || ""}`);
      const trailer = "https://www.youtube.com/results?search_query=" + encodeURIComponent(`${m.title} ${m.year || ""} trailer`);
      dlg.replaceChildren(h("div", { class: "detail" }, posterImg(m),
        h("h2", {}, m.title + " ", h("small", {}, String(m.year || ""))), ratingsRow(m),
        h("p", { class: "meta" }, metaText(m)), h("p", {}, m.overview || "Nema opisa."),
        m.director && h("p", {}, h("b", {}, "Režija: "), m.director),
        m.cast && m.cast.length > 0 && h("p", {}, h("b", {}, "Uloge: "), m.cast.join(", ")),
        h("p", {}, h("a", { href: trailer, target: "_blank", rel: "noopener" }, "Trejler"), " · ",
          h("a", { href: link, target: "_blank", rel: "noopener" }, "IMDb")),
        h("button", { class: "btn", type: "button", onclick: () => dlg.close() }, "Zatvori")));
    };
    dlg.dataset.id = m.id;
    draw();
    dlg.showModal();
    dlg.scrollTop = 0;
    enrich(m).then((changed) => { if (changed && dlg.open && dlg.dataset.id === m.id) draw(); });
  }

  function renderFilterChip() {
    const n = Object.values(state.filters).filter(Boolean).length;
    $("#open-filters").textContent = n ? `Filteri (${n})` : "Filteri";
    $("#open-filters").classList.toggle("on", n > 0);
  }

  const fForm = $("#form-filters");
  fForm.genre.append(h("option", { value: "" }, "Svi žanrovi"),
    ...Object.entries(GENRES).map(([k, [name]]) => h("option", { value: k }, name)));
  function openFilters() {
    for (const k of ["query", "genre", "from", "to", "minRating"]) fForm[k].value = state.filters[k] || "";
    $("#query-note").textContent = state.keys.tmdb ? "Sa TMDB ključem pretraga ide po naslovu (na engleskom)." : "";
    $("#dlg-filters").showModal();
  }
  fForm.addEventListener("submit", () => {
    let from = Number(fForm.from.value) || null, to = Number(fForm.to.value) || null;
    if (from && to && from > to) [from, to] = [to, from];
    state.filters = { query: fForm.query.value.trim(), genre: fForm.genre.value, from, to,
      minRating: Number(fForm.minRating.value) || null };
    save();
    resetPool();
  });
  $("#clear-filters").addEventListener("click", () => {
    state.filters = {};
    save();
    $("#dlg-filters").close();
    resetPool();
  });

  const sForm = $("#form-settings");
  sForm.addEventListener("submit", () => {
    state.keys = { tmdb: sForm.tmdb.value.trim(), omdb: sForm.omdb.value.trim() };
    enriching.clear();
    save();
    resetPool();
    toast("Sačuvano.");
  });
  $("#export").addEventListener("click", () => {
    const { votes, order, filters } = state; // ključevi namerno ne idu u izvoz
    const url = URL.createObjectURL(new Blob([JSON.stringify({ votes, order, filters })], { type: "application/json" }));
    h("a", { href: url, download: "sta-gledamo.json" }).click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  });
  $("#import").addEventListener("click", () => $("#import-file").click());
  $("#import-file").addEventListener("change", async (e) => {
    const file = e.target.files[0];
    e.target.value = "";
    if (!file) return;
    try {
      const data = JSON.parse(await file.text());
      const votes = {};
      for (const [id, v] of Object.entries(data.votes)) {
        if (!v.movie || !v.movie.title || !Array.isArray(v.movie.genres)) throw new Error("format");
        votes[id] = v;
      }
      state.votes = votes;
      state.order = (data.order || []).filter((id) => votes[id]);
      state.filters = data.filters || {};
    } catch {
      toast("Ovaj fajl nije ispravan izvoz iz aplikacije.");
      return;
    }
    retrain();
    save();
    $("#dlg-settings").close();
    resetPool();
    renderView();
    toast("Podaci su uvezeni.");
  });
  $("#reset").addEventListener("click", () => {
    if (!confirm("Obrisati sve svajpove i listu? Ovo ne može da se vrati.")) return;
    state.votes = {};
    state.order = [];
    retrain();
    save();
    $("#dlg-settings").close();
    resetPool();
    renderView();
  });

  /* ---------- Događaji ---------- */
  $("#open-filters").addEventListener("click", openFilters);
  $("#open-settings").addEventListener("click", () => {
    sForm.tmdb.value = state.keys.tmdb || "";
    sForm.omdb.value = state.keys.omdb || "";
    $("#dlg-settings").showModal();
  });
  $("[data-close]").addEventListener("click", () => $("#dlg-settings").close());
  for (const id of ["nope", "loved", "like", "skip"]) $("#btn-" + id).addEventListener("click", () => vote(id));
  $("#btn-undo").addEventListener("click", undo);
  document.querySelectorAll(".tabs button").forEach((b) => b.addEventListener("click", () => show(b.dataset.view)));
  document.querySelectorAll("dialog").forEach((d) =>
    d.addEventListener("click", (e) => { if (e.target === d && d.id === "dlg-movie") d.close(); }));
  addEventListener("keydown", (e) => {
    if (view !== "swipe" || document.querySelector("dialog[open]") || e.repeat || e.ctrlKey || e.metaKey || e.altKey) return;
    const key = { ArrowLeft: "nope", ArrowRight: "like", ArrowUp: "loved", ArrowDown: "skip" }[e.key];
    if (key) { e.preventDefault(); vote(key); }
    else if (e.key === "Backspace") { e.preventDefault(); undo(); }
  });

  show("swipe");
  resetPool();
})();
