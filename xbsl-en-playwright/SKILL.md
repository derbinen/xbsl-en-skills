---
name: xbsl-en-playwright
description: >
  Drive the client of a 1C:Enterprise.Element application in the browser with Playwright: sign in
  to the cloud, open forms and lists, pick values, fill table rows, read values back, check a change,
  emulate a phone, write or debug an end-to-end scenario. Use when asked to check, test, reproduce or
  look at something in an Element application in the browser, to take a screenshot of a form, or
  when a Playwright step against the Element client fails ("value not kept", "click lands elsewhere",
  "element gone"). Ships Node.js helpers with no packages of their own (scripts/element.mjs;
  Playwright comes from the project) and scripts/explore.mjs for a first look at a page.
---

# The client of a 1C:Element application with Playwright

The Element client is a single-page application: it draws its own controls, redraws lists while you
type, and keeps talking to the server after a click — filling dependent fields, recalculating rows.
A script that treats it as an ordinary site clicks too early, reads a value before the client wrote
it, and loses a value that a late server answer wiped. These rules and helpers make the steps
reliable. Verified on platform 10.0, cloud applications (1cmycloud), the web client on a computer
and in the emulation of a phone.

## Ground rules

1. **No window by default.** Run the browser headless (`launch()` does). A window only when someone
   wants to watch, or for a recording.
2. **Only through the interface.** Open, fill and save the way a user does. The address of the page
   is used to sign in, and for a deep link to an object (`?navLink=…`), nothing else.
3. **Wait for the client, not for time.** After every click or choice call `settle(page)`: it waits
   till the page has no call to its server for a moment. Fixed sleeps are for animations only.
4. **Type, choose, read back.** Type with the keyboard (`keyboard.type` / `pressSequentially`), pick
   the line of the list, then read the field back: a choice refills the fields after it by a server
   call that can come back after the next field was picked and wipe it.
5. **Take the visible match.** The same caption often exists twice — the desktop layout and the
   hidden phone editor of a row. Always filter `{visible: true}`.
6. **Prefer `data-testid`.** The client marks every component of a form with
   `data-testid="<component name>"` — the name it has in the form. Captions change with the language
   of the user; names do not.
7. **Texts in every language.** Where a caption is unavoidable, match all the interface languages of
   the application: `/^(Save changes|Сохранить изменения)$/`.
8. **Dialogs of the browser are answered on purpose.** Playwright silently dismisses an
   `alert`/`confirm` nobody listens to. Wrap the one action that asks in `withDialogs(page, action)`.
9. **Check the result in the data** when the application gives an API (an HTTP service, OData of a
   system it exchanges with): a row on the screen is a weak proof.
10. **Leave things as found.** The interface language is a setting of the *user*: a probe that
    switched it switches it back — see which language the first form greets in before switching. Test
    records are deleted or marked.
11. **Never deploy into an application a scenario runs in.** The open client shows "the application
    has been updated" and the run breaks.

## The helper scripts

Node.js 20+; Playwright is taken from the folder the command runs in (`npm i playwright-core`
there, or `PLAYWRIGHT_MODULE=<path>`), the browser is an installed Edge or Chrome.

**A first look at a page** — sign in, write a screenshot and the list of what can be clicked or
typed (test ids, ids, captions, boxes) in every frame:

```bash
node <skill>/scripts/explore.mjs https://<tenant>.1cmycloud.com/applications/<App> \
  --user-env APP_USER --password-env APP_PASSWORD --env .env
node <skill>/scripts/explore.mjs <url> --user-env APP_USER --password-env APP_PASSWORD --phone
```

Options: `--name`, `--out` (default `<temp>/element-explore`), `--wait <ms>`, `--phone`, `--headed`,
`--browser chrome`. A password never goes on the command line — only through a variable. Exit code
1 and a `<name>-failed` dump when a step failed.

**In a script of your own** — import `scripts/element.mjs`:

| Function | What it does |
|---|---|
| `launch({headless, channel, locale, phone, geolocation})` | a fresh profile without password and translation offers; returns `{context, page, close}` |
| `settle(page, {quiet, max})` | waits till the client has finished what it does after an action |
| `signIn(page, {url, user, password})` | the sign-in of the cloud; throws when the form does not close |
| `switchLanguage(page, 'English')` | the language menu of the header, the language by its own name, the reload |
| `withDialogs(page, action, {accept})` | answers browser dialogs only around one action |
| `dump(page, dir, name)` | screenshot + list of controls of all frames |
| `readEnv(file)` | the values of a `.env` |
| `PHONE` | the phone preset (360×740, touch, Android agent) |

**A scenario to start from** — `examples/smoke.mjs` (50 lines, read-only, safe on any application):
signs in, opens a list through the menu, finds a row by the search of the list, opens it and checks
a field of the card, printing PASS/FAIL and ending with exit code 0 or 1. Set the constants at its
top (the menu path, the row, the field) and run it with `APP_URL`, `APP_USER`, `APP_PASSWORD` in the
environment or a `.env`; copy it to begin a scenario of your own.

If the project already has its own end-to-end suite (page objects, config), extend that rather than
writing parallel helpers; use `explore.mjs` to find the test ids for its next step.

## Finding components

- `[data-testid="CustomerField"] input` — the input of a field named `CustomerField` in the form.
  Platform parts have test ids of their own: `app-container`, `global-navigation`,
  `lang-choice-component`, `command-panel-delete-row`, … — see them in an `explore.mjs` dump.
- Without a test id: the input under a caption —
  `xpath=//*[normalize-space(text())="Customer"]/ancestor::*[.//input][1]//input`.
- The application is ready after sign-in when its first form shows a known text (the greeting of
  its desktop, its title): wait for that.
- A group of the navigation menu shows its commands only once it is clicked, and a command may carry
  the caption of its group (a group "Products" with a command "Products"): click the path in turn.

## Choosing a value

- Type into the field, wait for the line with the exact text, wait till the list holds still (it
  filters and redraws as you type), click the line, `settle()`, read the field back. Re-pick what a
  late answer wiped, and read all header fields back together at the end.
- A field near the bottom of the window: bring it to the upper part first — a list that would hang
  below the window makes the client jump the form.
- A line of an open list is brought into view with `scrollIntoViewIfNeeded`, not the wheel: the
  wheel closes the list.
- The element may move while the cursor travels (a list filtered, a panel opened): take its box
  again right before the click.
- Dates and times: type the digits only; a time field inserts the colon itself.

## Tables and lists

- A cell of a table: click where the row meets the column — x of the visible column header, y of the
  row found by a text in it. Inputs of cells exist only in edit mode.
- "Add" opens the new row with its first cell focused: type into `input:focus`. If the client was
  not ready the choice may be lost — check the row shows the value, pick again.
- Lists and card lists draw only what is near the screen: use the search of the list; "Nothing was
  found" is the answer for none.
- The search box draws the typed text in an element of its own, so a search by that text finds the box
  as well: take only a match below the box as a row.
- Delete from a list: the bin of the row, `[data-testid="command-panel-delete-row"]` inside the
  row's container, then the confirmation; wait for the row to detach.
- "Save changes" writes and keeps the form; "Done" writes and closes. A form left unchanged keeps
  "Done" disabled — leave it by the link back over its title.

## Phone layout

- A phone is a context of its own: `launch({phone: true})`. The client lays the desktop out for the
  size it saw first — after signing in, **reload the page** once to get the phone layout
  (`explore.mjs --phone` does).
- The buttons at the bottom of a form and the section bar lie *over* the scrolling area: an element
  under them is in the viewport and still covered — check with `elementFromPoint` at its middle.
- Scroll a phone form with touch events (CDP `Input.dispatchTouchEvent`, a slow swipe starting on
  the scrolling area itself), not with the wheel; a swipe that starts on a map pans the map.
- Geolocation: `launch({geolocation: {latitude, longitude}})`; move with `context.setGeolocation()`.

## Embedded pages (HtmlContainer)

- An HTML container is an `iframe` of the same origin: read it through `page.frames()`.
- A map inside takes the wheel and zooms instead of scrolling the form: stop the wheel when the point
  under the cursor is an `IFRAME`.

## Typical failures

| Symptom | Cause |
|---|---|
| a picked value disappears a second later | a dependent field was refilled by the previous choice — read back and re-pick |
| "the row is found" but the click lands in the search box | the box shows the typed text too — take the match below the box |
| the click hits an empty place | the list filtered and moved while the cursor travelled — take the box again before the click |
| a field under the bottom buttons is not clickable on a phone | covered by the bar — scroll it higher |
| texts in the wrong language | the user's language setting, not the browser locale |
| a control "does nothing" and no error shows | an unanswered browser dialog — wrap the action in `withDialogs()` and log it |
| "the application has been updated" | a deploy happened during the run |
| a modal "Insufficient access rights" that repeats on its own | often the client of the collaboration system, not the step — check the event log of the application |

## Running long checks from an agent

Screenshots and dumps are large: keep browser work in a script (or a subagent) and bring back only
the result line, the failing step and the paths of the dump. Report each check as
`PASS <name>` / `FAIL <name>: expected …, got …` and end with exit code 0 or 1, so that a person, a
CI or an agent reads the same verdict.
