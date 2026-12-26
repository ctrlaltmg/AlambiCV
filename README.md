# AlambiCV

AlambiCV reads a CV in Spanish or English the way an automatic selection system does, suggests improvements, and adapts it to open offers in the pharmaceutical industry in Spain. It is meant for a first job, with no FIR (the Spanish hospital specialty) needed. The page is in English and Spanish, with a light and a dark mode.

**Use it at <https://ctrlaltmg.github.io/AlambiCV/>.** There is nothing to install.

1. **Your CV**: a PDF, a Word file, a photo or scan, or pasted text.
2. **Improvements**: what an automatic system or a recruiter would stumble on, with corrections to accept. The result can be downloaded as Word or PDF, in either language.
3. **Offers**: open positions with filters, ranked by employer, and a version of the CV for each one.

The name joins _alambique_, Spanish for the still of old pharmacies, and _CV_.

## Privacy

- The CV is read, corrected, translated and adapted inside the browser, scans included. It is never sent anywhere or saved: closing the tab deletes it. Only the files you download remain.
- The security policy of the page lets it connect to its own site only, so the CV has no way out.
- There are no accounts, cookies, analytics or fonts from other sites.
- GitHub Pages serves the files, so GitHub sees visits as any host does: the IP address and which files are asked for, never the CV.
- Links to an offer or a job site open that site, which then sees the visit. The LinkedIn one includes the area chosen in the filters, and nothing from the CV.

## The style of the CV

- **Word**: only the text inside the original file changes, so fonts, colours, columns, tables and photos stay. For the PDF, the page draws that same file; unusual shapes can come out differently.
- **PDF**: a PDF cannot be edited like that. A new version is made with its columns, photo, font, sizes and colours, but without icons or lines.
- **Scans, photos and pasted text**: a simple design in one column, which is also available for the others.

## Where the advice comes from

From public guides, linked on the page: [Europass](https://europass.europa.eu/en/create-europass-cv), [The Pharmaceutical Journal](https://pharmaceutical-journal.com/article/ld/writing-an-effective-cv-for-pharmacy-roles-a-guide-for-graduates), the [University of Wisconsin School of Pharmacy](https://students.pharmacy.wisc.edu/wp-content/uploads/CV-Tips-Sheet.pdf) and [The Power](https://thepower.education/blog/pharma/cv-industria-farmaceutica-errores-y-como-corregirlos). They disagree about photos, so the page only warns about them. It never adds a skill that the person has not confirmed.

## Where the offers come from

From the career sites of 37 companies, and only where their `robots.txt` allows it. The list is in `server/sources.js`.

The published site is rebuilt three times a day with the offers open at that moment. It holds the title, place, dates, link and requirements of each one, not the text of the employer. Offers whose closing date has passed are hidden. The page says which companies did not answer.

Many companies limit the requests that come from GitHub. `npm run offers` asks them from your own computer, leaves the public offers in a release called "offers" and publishes the site again. It needs the [GitHub command line](https://cli.github.com/) with your session. The part that reads the pages of the companies cannot start programs, read outside this folder or write any other file. GitHub uses those offers for up to three days, only for the companies that do not answer it.

## How employers are ranked

Merco Talent Pharma 2026, or the general 2026 list for companies outside it (40%), Top Employers Spain 2026 (20%), headcount (20%) and revenue (20%). The figures and their years are in `public/jobs/employers.js` and should be updated every year. It is a guide, not a measure of what working there is like.

## Limits

- Each company sets up its system in its own way, and no tool can guarantee that a CV gets through.
- The translation and the text recognition make mistakes, so both need to be checked. Text recognition reads up to 5 pages.
- The first translation in each direction downloads about 40 MB.
- The spelling check only points out words that are one common slip away from a known one. It leaves names alone, so it can miss mistakes in them.
- Some companies do not allow automatic searches. The page links to them instead.

## Run it on a computer

It needs [Node.js](https://nodejs.org/) 26 or later.

```bash
npm ci
npm start
```

Then open <http://localhost:4780>. Offers are asked for live, and each one is checked again when it is opened. The server only accepts connections from the same computer.

## How it is made

- `public/`: the whole application, in browser JavaScript without a build step. `cv/` reads, reviews, translates and writes the CV; `jobs/` filters and ranks the offers. `spanish.js` has the Spanish texts.
- `server/`: a small Node.js program. `main.js` serves the page on a computer, and `build.js` makes the static version in `dist/`. Browsers do not let a page read the sites of the companies, so this part gets the offers.
- `test/`: tests of behaviour, with invented people.
- `.github/workflows/publish.yml`: checks, builds and publishes the site.

`npm run check` runs the linter, the type checker and the tests. `npm run build` makes the static version.

GitHub Pages cannot send security headers, so the policy goes inside the page. Two protections are therefore missing there: stopping other sites from showing the page inside a frame, and a policy of their own for the background workers. GitHub also pauses scheduled workflows after 60 days without activity in the repository; they are turned on again from the Actions tab.

## Libraries

All of them are served from the same site: [PDF.js](https://mozilla.github.io/pdf.js/) (Apache-2.0), [Tesseract.js](https://github.com/naptha/tesseract.js) (Apache-2.0), [Bergamot](https://github.com/browsermt/bergamot-translator) with the models of [Firefox Translations](https://github.com/mozilla/translations) (MPL-2.0), [docx-preview](https://github.com/VolodymyrBaydalka/docxjs) (Apache-2.0) and the Hunspell dictionaries for [English](https://github.com/wooorm/dictionaries/tree/main/dictionaries/en) (MIT and BSD) and [Spanish](https://github.com/wooorm/dictionaries/tree/main/dictionaries/es) (used under MPL-1.1).
