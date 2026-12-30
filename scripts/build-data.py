#!/usr/bin/env python3
"""Pravi data/movies.js (početni katalog) iz dva otvorena skupa podataka na GitHub-u.

Pokretanje:  python3 scripts/build-data.py
"""
import collections
import json
import pathlib
import re
import unicodedata
import urllib.request

WIKI = "https://raw.githubusercontent.com/prust/wikipedia-movie-data/master/movies-%ds.json"
VEGA = "https://raw.githubusercontent.com/vega/vega-datasets/main/data/movies.json"
OUT = pathlib.Path(__file__).resolve().parent.parent / "data" / "movies.js"
MIN_VOTES = 5000        # manje poznati stariji filmovi se izostavljaju
RECENT_PER_YEAR = 130   # za filmove bez ocene (posle 2010) biramo najbolje dokumentovane

GENRES = {
    "Action": "action", "Martial Arts": "action", "Superhero": "action", "Spy": "action",
    "Adventure": "adventure", "Animated": "animation", "Comedy": "comedy", "Crime": "crime",
    "Documentary": "documentary", "Drama": "drama", "Family": "family",
    "Fantasy": "fantasy", "Historical": "history", "Horror": "horror", "Slasher": "horror",
    "Supernatural": "horror", "Musical": "music", "Dance": "music", "Mystery": "mystery",
    "Romance": "romance", "Science Fiction": "scifi", "Thriller": "thriller",
    "Suspense": "thriller", "War": "war", "Western": "western", "Biography": "history",
    "Noir": "crime", "Satire": "comedy",
}


def load(url):
    with urllib.request.urlopen(url) as r:
        return json.load(r)


def norm(title):
    t = unicodedata.normalize("NFKD", str(title)).encode("ascii", "ignore").decode().lower()
    t = re.sub(r"^(.*), (the|a|an)$", r"\2 \1", t).replace("&", "and")
    return re.sub(r"[^a-z0-9]", "", re.sub(r"^(the|a|an) ", "", t))


def shorten(text, limit=380):
    text = re.sub(r"\s+", " ", text or "").strip()
    if len(text) <= limit:
        return text
    cut = text[:limit]
    end = cut.rfind(". ")
    return cut[: end + 1] if end > 120 else cut.rsplit(" ", 1)[0] + "…"


DIRECTOR = re.compile(r"directed\b[^.]{0,40}?\bby ((?:[A-Z][\w'’-]+|[A-Z]\.)(?: (?:[A-Z][\w'’-]+|[A-Z]\.)){1,2})")


def main():
    ratings = collections.defaultdict(list)
    for m in load(VEGA):
        year = re.search(r"(\d{4})$", m["Release Date"] or "")
        if m["Title"] and year and m["IMDB Rating"]:
            ratings[norm(m["Title"])].append((int(year[1]), m))

    rated, recent = [], collections.defaultdict(list)
    for decade in range(1970, 2030, 10):
        for w in load(WIKI % decade):
            genres = list(dict.fromkeys(GENRES[g] for g in w["genres"] if g in GENRES))
            if not w.get("thumbnail") or not w.get("extract") or not genres:
                continue
            cast = [c for c in w["cast"] if " " in c and "(" not in c and ")" not in c][:5]
            movie = {"t": w["title"], "y": w["year"], "g": genres, "c": cast,
                     "o": shorten(w["extract"]), "p": w["thumbnail"]}
            director = DIRECTOR.search(w["extract"])
            if director:
                movie["d"] = director[1]
            hits = [(abs(y - w["year"]), m) for y, m in ratings[norm(w["title"])]
                    if abs(y - w["year"]) <= 1]
            if hits:
                m = min(hits, key=lambda h: h[0])[1]
                if (m["IMDB Votes"] or 0) < MIN_VOTES:
                    continue
                movie["i"], movie["v"] = m["IMDB Rating"], m["IMDB Votes"]
                if m["Rotten Tomatoes Rating"] is not None:
                    movie["r"] = m["Rotten Tomatoes Rating"]
                if m["Director"]:
                    movie["d"] = m["Director"]
                rated.append(movie)
            elif w["year"] >= 2010:
                recent[w["year"]].append((len(w["cast"]) * 40 + len(w["extract"]), movie))

    for items in recent.values():
        items.sort(key=lambda x: -x[0])
        rated += [m for _, m in items[:RECENT_PER_YEAR]]
    unique = {(norm(m["t"]), m["y"]): m for m in rated}
    movies = sorted(unique.values(), key=lambda m: (m["y"], m["t"]))
    body = ",\n".join(json.dumps(m, ensure_ascii=False, separators=(",", ":")) for m in movies)
    OUT.write_text("// Generisano: scripts/build-data.py — ne menjati ručno.\n"
                   "window.STARTER_MOVIES = [\n" + body + "\n];\n", encoding="utf-8")
    print(len(movies), "filmova,", sum("i" in m for m in movies), "sa IMDb ocenom,",
          sum("r" in m for m in movies), "sa RT ocenom")


if __name__ == "__main__":
    main()
