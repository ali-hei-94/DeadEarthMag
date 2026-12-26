# Weekly PDF edition

One PDF per language (en, fa, ar) with the week's five news in short and the Saturday Blog. It is built from the same article files the site uses.

```
npm run pdf:weekly                          # the current ISO week, all three languages
npm run pdf:weekly -- --week 2026-W43       # a given week
npm run pdf:weekly -- --lang en             # one language only
npm run pdf:weekly:sample                   # the dummy sample week (never published)
```

Output: `dist-pdf/DeadEarth-Weekly-<year>-W<ww>-<lang>.pdf` (not committed).

## Automatic run

`node scripts/weekly-pdf-run.mjs --publish` is the whole weekly job: it builds the three PDFs, uploads them to the host and adds `READY`; the host cron then sends them on Sunday 09:00 UTC. To run it by itself every Saturday at 20:05 (this PC's time, repeating hourly for 10 hours), create the Windows task "DeadEarth Weekly PDF" once with `powershell -ExecutionPolicy Bypass -File scripts\install-weekly-pdf-task.ps1` (not created yet: the owner has to say yes). Everything is written to `dist-pdf/weekly-pdf.log`.

- The PC must be on (or switched on before Sunday 09:00 UTC; a missed run starts as soon as the PC is on again). The send window on the host is Sunday 09:00 to 12:50 UTC; an issue that is READY later waits for the next Sunday.
- A week that is finished is marked with `dist-pdf/.published-<week>` and skipped by the repeats. `--force` builds and publishes it again.
- If the week is not complete (a missing article, language or label), no PDF is written, nothing is uploaded, and the log lists what is missing; the next hourly run tries again.
- `npm run pdf:weekly:auto` builds only (no upload); add `-- --publish` to do the whole job by hand.
- To stop one send: `npm run pdf:publish -- --week <week> --unready` before Sunday 09:00 UTC.

The number printed on the PDF ("Week 1 · 26–31 October 2026") counts the editions: the first edition (2026-W44) is Week 1, the next is Week 2, and so on (`FIRST_EDITION` in `load-week.mjs`). The file names and the `--week` option still use the calendar (ISO) week.

## Sending to subscribers (Sunday 09:00 UTC)

This is done by the Windows task above; by hand it is:

1. Check the three PDFs in `dist-pdf`.
2. `npm run pdf:publish -- --week 2026-W44 --ready` uploads them to `<DEPLOY_SCRIPTS_DIR>/issues/<week>/` on the host and adds the `READY` file. Without `--ready` the PDFs are uploaded but nothing can be sent. `--unready` takes `READY` away (stops a send that has not started). `--dry-run` shows the plan without touching the host.
3. A cPanel cron job runs `send-newsletter.php` only on Sundays, for example `*/10 9-12 * * 0` (minute, hour, day of month, month, weekday). It sends the newest issue folder that has `READY`, in batches of 40, to every active subscriber who has not got it yet.

If anything is missing or wrong, the build lists every problem and writes nothing. It also stops with a warning if text does not fit a page.

## Facts page (from week 48, 2026)

Between the Blog and the last (social) page there is one page of six facts: the daily facts of Monday to Saturday, each with its source (name and web address). They are read from `content/facts/<yyyy>/<mm>/<dd>.<lang>.md` (the same files as the site's Facts page: `top`, `middle` or `bottom` with `title`, `text`, `source`, `sourceName`).

- A week with no fact file at all (every week before 48) gets no facts page, as before.
- A week with some fact files must have all six days in all three languages, with a web address as `source` and a `sourceName`; otherwise the build lists what is missing and writes nothing.
- The fixed words (title, "Facts of the week", Up / Ground / Down, "Source") are in `strings.json` under `facts`.
- The contents list on the cover has it as the 7th row, with its real page number. If the cover gets too full (long headlines), the picture shrinks a little so everything fits.

## Files it reads

| What | Where |
|---|---|
| News, Monday to Friday, one per day | `content/news/<yyyy>/<mm>/<dd>/<category>-<slug>.<lang>.md` |
| Saturday Blog | `content/blog/<yyyy>/W<ww>/<slug>.<lang>.md` |
| Daily facts, Monday to Saturday | `content/facts/<yyyy>/<mm>/<dd>.<lang>.md` |
| Fixed text (labels, cover title, last page) | `scripts/weekly-pdf/strings.json` |

All three languages must exist for every file, with the same slug.

### News front matter (the compressed version on the PDF)

| Field | Used for |
|---|---|
| `title` | headline |
| `summary` | the short news text on the PDF, about 60 to 80 words |
| `impactLabel` | `certain`, `probable` or `estimate` (our estimate); the same in all languages |
| `impactNotes` | the Planet Impact Statement in one or two sentences, about 40 words |
| `category` | must match the weekday (Monday intelligence ... Friday robotics) |
| `draft: true` | file is skipped (use `--include-drafts` to build anyway) |

`impactLabel` is new. The older `impactLevel` field is not used by the PDF.

### Blog front matter and text

| Field | Used for |
|---|---|
| `title` | big title |
| `summary` | the lead line under the title |
| `image` | the picture on the Blog page (path from the project folder or `public/`) |
| `pdfCover` | the Earth picture on the cover, changes every week |

The body is Markdown and flows over as many pages as it needs: paragraphs, `##` sub-headings, bullet lists, a numbered list (write `1. **Short title.** One line.` and it becomes the big numbered steps), and a `>` quote (shown as the large closing line). Images inside the text are left out.

Both pictures are shown whole, never cropped. `--cover <file>` and `--blog-image <file>` override them for one run.
