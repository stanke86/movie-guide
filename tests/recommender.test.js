// Pokretanje: node --test
const test = require("node:test");
const assert = require("node:assert");
const R = require("../js/recommender.js");
const Api = require("../js/api.js");

global.STARTER_MOVIES = undefined;
globalThis.window = globalThis;
require("../data/movies.js");
const catalog = Api.starter();
const film = (genres, extra) => ({ genres, year: 2000, ratings: {}, ...extra });
const share = (ranked, genre, n) =>
  ranked.slice(0, n).filter((r) => r.movie.genres.includes(genre)).length / n;

test("bez svajpova sve je neutralno", () => {
  const s = R.score(R.train([]), film(["horror"]));
  assert.equal(s.match, 50);
  assert.deepEqual(s.reasons, []);
});

test("lajkovani žanr ide gore, odbijeni dole", () => {
  const votes = [];
  for (let i = 0; i < 5; i++) {
    votes.push({ vote: "like", movie: film(["scifi"]) }, { vote: "nope", movie: film(["romance"]) });
  }
  const model = R.train(votes);
  const up = R.score(model, film(["scifi"]));
  assert.ok(up.match > 65);
  assert.ok(R.score(model, film(["romance"])).match < 35);
  assert.equal(up.reasons[0].name, "scifi");
});

test("preskočen film ne menja model", () => {
  assert.equal(R.train([{ vote: "skip", movie: film(["war"]) }]).total, 0);
});

test("na pravom katalogu nauči ukus posle 40 svajpova", () => {
  let seed = 7;
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const votes = [];
  const seen = new Set();
  for (let i = 0; i < 40; i++) {
    const m = R.pickNext(R.train(votes), catalog.filter((x) => !seen.has(x.id)), rnd);
    seen.add(m.id);
    votes.push({ vote: m.genres.includes("horror") ? "like" : "nope", movie: m });
  }
  const before = catalog.filter((m) => m.genres.includes("horror")).length / catalog.length;
  const after = share(R.rank(R.train(votes), catalog.filter((x) => !seen.has(x.id))), "horror", 30);
  assert.ok(after > 0.8, `horor u top 30: ${after}, u katalogu: ${before}`);
});

test("filteri: žanr, godine, ocena, pretraga", () => {
  const got = catalog.filter((m) =>
    Api.matches(m, { genre: "scifi", from: 2005, to: 2012, minRating: 8, query: "nolan" }));
  assert.deepEqual(got.map((m) => m.title), ["Inception"]);
});

test("id-jevi u katalogu su jedinstveni", () => {
  assert.equal(new Set(catalog.map((m) => m.id)).size, catalog.length);
});
