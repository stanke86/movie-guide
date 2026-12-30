# Šta gledamo? 🎬

Svajpuj filmove kao na Tinderu. Aplikacija uči šta voliš i predlaže šta da gledaš.

## Pokretanje

Nema instalacije ni servera. Na GitHub-u: **Code → Download ZIP**, raspakuj i otvori `index.html` u pregledaču.

Za telefon je najlakši GitHub Pages: **Settings → Pages → Deploy from a branch**, izaberi granu i `/ (root)`.
Za privatan repo Pages traži plaćeni GitHub plan; na besplatnom repo mora da bude javan.

## Kako se koristi

| Svajp | Taster | Značenje |
|---|---|---|
| desno | → | Hoću da gledam (ide u listu) |
| levo | ← | Ne zanima me |
| gore | ↑ | Već gledano i sviđa mi se |
| dugme ? | ↓ | Ne znam, preskoči (ne utiče na ukus) |
| dugme ↺ | Backspace | Vrati prethodni |

- **Za tebe**: najbolje preporuke, sa razlogom za svaku.
- **Moja lista**: filmovi za gledanje. Kad odgledaš film, oceni ga i model uči i iz toga.
- **Moj ukus**: šta je aplikacija naučila (žanrovi, reditelji, glumci, decenije).
- **Filteri**: naslov, glumac ili reditelj, žanr, godine i najmanja ocena.

## Ocene i izvori

| | Bez ključa | Uz besplatan ključ (⚙) |
|---|---|---|
| Filmovi | ugrađenih oko 3.700, 1970–2023 | [TMDB](https://www.themoviedb.org/settings/api): cela baza, i najnoviji |
| IMDb / Rotten Tomatoes | oko 1.900 filmova do 2010, ocene iz tog vremena | [OMDb](https://www.omdbapi.com/apikey.aspx): sveže ocene, 1.000 upita dnevno |

IMDb i Rotten Tomatoes nemaju besplatan zvanični API, pa njihove ocene stižu preko OMDb-a.
Ključevi i svajpovi se čuvaju samo u tvom pregledaču (`localStorage`). Ne upisuj ključeve u kod.
Za prenos na drugi uređaj koristi **Izvezi / Uvezi podatke**.

## Za razvoj

- `js/recommender.js`: model ukusa
- `js/api.js`: katalog, TMDB, OMDb
- `js/app.js`: interfejs
- `node --test`: testovi
- `python3 scripts/build-data.py`: ponovo pravi `data/movies.js`

Podaci: [wikipedia-movie-data](https://github.com/prust/wikipedia-movie-data) (MIT) i
[vega-datasets](https://github.com/vega/vega-datasets). Posteri se učitavaju sa Wikipedije ili TMDB-a.
This product uses the TMDB API but is not endorsed or certified by TMDB.
