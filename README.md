# Loops — personal knitting & crochet app

A private app for your iPhone home screen. Everything is saved on your phone and it works offline.
The whole app is in the `app/` folder.

## Install on your iPhone (one time)

The app is hosted free on GitHub Pages: **https://ryyanyann.github.io/loops/**

1. Open that link on your iPhone **in Safari** → tap **Share** → **Add to Home Screen** → **Add**.
2. Open **Loops** from its home-screen icon. It runs full screen, without Safari or Claude.

> The repository is public because free GitHub Pages requires it. It contains only the app's code.
> Your projects, patterns and stash stay on your phone, and pattern PDFs are never pushed (see `.gitignore`).

## Adding a ready-made pattern file

`patterns/` holds pattern files (PDF + guide + charts in one file, e.g. `Sandok Cable Sweater.loops.json`).
They stay on this Mac and are never uploaded to GitHub.

1. AirDrop the file to your iPhone (or save it to iCloud Drive). Choose **Save to Files**.
2. In Loops: **Patterns → ＋ Add → Import a Loops pattern file** → pick it.

## Updating the app later

1. Change the files in `app/`. In `app/sw.js`, bump `VERSION` (e.g. `loops-v2`) so phones pick up the change.
2. Commit and push to `main`. GitHub Actions republishes the site in about a minute.
3. Open the app twice (or tap *Settings → Check for app update*).

## Backups

Your data lives only on the phone. Now and then, tap **Settings (⚙︎ on Home) → Save backup** and
save the file to iCloud Drive / Files. **Restore…** loads it back, for example on a new phone.

## What's inside

- **Projects**: queued / in progress / finished / frogged, photos, notes, dates
- **Row counters**: tap anywhere to count, undo, target, several counters per project, linked counters,
  repeat tracking ("row 3 of 8 · repeat #2"), and row reminders (once, or "every 6 rows from row 12 until 60")
- **Quick counter**: a counter that isn't tied to a project
- **Patterns**: import PDFs, view them next to the counter, zoom, and use a draggable row ruler. The app remembers where you were
- **Guide mode**: paste the pattern text or pull it out of the PDF, and it becomes tappable steps.
  Sizes like `80 (88, 96)` or `80 (88) 96` show only your size. Lines starting `Size M:` show only for that size. `Rows 5-20` steps repeat automatically and move the row counter
- **Charts**: draw colourwork or stitch charts, then follow them row by row. They can follow the row counter
- **Stash**: yarn (colour, weight, meters, photo) and needles/hooks, a size-check table, duplicate warnings,
  "enough yarn?" checks, and "mark used" to subtract yarn from the stash
- **Stats**: automatic session timing (pauses after 15 idle minutes, which you can change), streaks, last 14 days,
  time per project, and how long finished projects took
- Keeps the screen on while counting, and has an optional click sound

## Run it locally (optional)

```bash
python3 -m http.server 5317 --directory app
```
