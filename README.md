# DiB (Data is Beautiful)

**Live site: https://sylwolveryn.github.io/data-is-beautiful/**

A static D3 site with two topics:
- **Death:** causes of death from 190,000 BC to 2025, for the world, more than 230 countries and territories and 17th-century London.
- **Game:** budgets, team sizes, sales and return on investment of video games since 1990, by genre and studio.

## Clone
The raw data (about 700 MB) is in Git LFS. The site and its tests do not need it, so skip it unless you want to rebuild the data:
```
GIT_LFS_SKIP_SMUDGE=1 git clone https://github.com/sylwolveryn/data-is-beautiful.git
```
In PowerShell, run `$env:GIT_LFS_SKIP_SMUDGE = 1` first. To get the raw data later, run `git lfs pull`, then `npm run download` for the files that may not be republished.

## Run
```
npm install
npm run download   # raw data -> data/raw (cached; add -- --force to refresh, -- --only=who-ghe,ucdp for some)
npm run build      # raw data -> web/data (npm run build:games for the Game tab only)
npm test
npm start          # http://localhost:5173
npm run check      # tests that every endpoint still answers
```

## Layout
- `sources/*.json`: catalog of sources, APIs and raw endpoints, by type. Edit `scripts/make-sources.mjs`, then `npm run sources`.
- `data/raw/`: untouched downloads, with `_manifest.json`. In Git LFS, except files whose source gives no licence to republish them (listed in `.gitignore`).
- `data/manual/`: figures copied by hand (abortion estimates from Lancet abstracts).
- `scripts/build.mjs`: every transformation, including the long-run model.
- `scripts/lib/national.mjs`: reads the raw WHO Mortality Database (ICD-7 to ICD-10) and maps it to this site's causes.
- `scripts/build-games.mjs`: every transformation for the Game tab. `scripts/lib/figures.mjs` reads budgets, teams and sales out of sentences.
- `sources/game-corrections.json`: sentences the script misread, dropped by hand.
- `web/`: static site. `shell.js` switches topics and copies links; `link.js` turns settings into a link and back; `app.js` is Death, `games.js` is Game. `web/data/geo/<place>.json` is loaded only when a place is picked.

## Add IHME Global Burden of Disease
Its licence blocks redistribution, so download it yourself: log in at https://vizhub.healthdata.org/gbd-results/, export Deaths / Number / Global / Both / All ages as CSV into `data/raw/ihme/`, then `npm run build`.

## Game data
- **Downloads:** Steam is a 550 MB file. Wikipedia allows anonymous scripts 10 requests a minute, so its articles take about 10 minutes; an interrupted download resumes.
- **Budgets:** the Zenodo dataset first, then Wikipedia's list of expensive games, then sentences in Wikipedia articles. Other currencies are converted at the average rate of the release year.
- **Sales:** published revenue if there is any, otherwise copies sold × price. The price is today's list price for indie, cheap and recent games, and otherwise a typical full price: $50 before 2006, $60 before 2020, then $70.
- **Steam estimates:** reviews × copies per review × list price. Copies per review falls from 90 (2013 and earlier) to 30 (2021 on), after VG Insights. Real multipliers vary from about 20 to 60 or more. For games also sold on consoles, the estimate is used only when it already exceeds the budget.
- **Return (ROI):** sales ÷ budget. Discounts, taxes and refunds are not removed, and many budgets leave out marketing.
- **Team size:** the largest number a Wikipedia article gives. There is no open dataset of team sizes.
- **Not used:** a Kaggle "video game industry 1990-2026" dataset, because its numbers are generated.

## Countries
- **National death registers:** raw records countries sent to WHO since 1950. Years covering under half of the UN's death estimate are dropped.
- **Germany before 1990:** East plus West, for the years both reported.
- **Japan 1899-1949:** the health ministry's own table. 1944-1946 were never compiled.
- **China:** 1950-1986 has totals and famines only. 1987-1999 is scaled up from sample areas covering under 10% of deaths. From 2000 it is WHO's estimate.
- **Merging:** "not broken down" and "everything else" buckets are reduced by the causes other chosen datasets name. When a complete dataset is chosen, years without complete data are hidden.
- **Added together:** only years that every chosen place covers.

## Long-run model
World deaths by cause before 1950 were never recorded. The model uses:
- **Total deaths:** births (Population Reference Bureau) minus population growth (HYDE). 1900-1949 slides to the UN's 1950 death rate, with crises added.
- **Infants:** 26.8% of births before 1800 (Volk & Atkinson 2013), then scaled with child mortality; UN figures from 1990.
- **Causes:** the mix found in 3,328 deaths in small-scale societies (Gurven & Kaplan 2007), sliding to WHO's 2000 mix as life expectancy rises.
- **Violence:** assumed to fall in a straight line from 3000 BC to 1400. This is a guess, not evidence.
- **Crises:** documented wars, epidemics and famines placed in their years.

Summed up, it gives about 97 billion deaths ever, against roughly 109 billion implied by the Population Reference Bureau (117 billion born, 8 billion alive). The gap comes from interpolating population between benchmarks differently.

### Small teams

The Small teams view lists games made by ten people or fewer, or on at most $1M (2025 dollars) when the team size is unknown. Solo developers come from Wikidata and Wikipedia; team sizes, budgets and sales of well-known small games are in `sources/small-games.json`, each with its link. Add a game there and run `npm run build:games`.

## Publishing
Every push to `main` runs the tests and publishes `web/` to GitHub Pages (`.github/workflows/pages.yml`). Raw data is not downloaded there.

## Licences
The code is under the [MIT licence](LICENSE). It does not cover the data in `data/` and `web/data/`, or the files in `web/vendor/`.

Each source keeps its own licence, listed in `sources/*.json` and on the site's Data sources pages. Some forbid commercial use: WHO (CC BY-NC-SA 3.0 IGO), the Washington Post and Data Settles It (CC BY-NC-SA 4.0) and the New York Times. Sentences quoted from Wikipedia are CC BY-SA 4.0. The site uses D3 (ISC) and the Schibsted Grotesk font (SIL Open Font License).
