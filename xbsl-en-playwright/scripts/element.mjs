// Driving the client of a 1C:Element application with Playwright: the browser, the wait for the
// client after an action, the sign-in of the cloud, the interface language of the user, a dump of
// what a page offers. Playwright itself is taken from the folder the command runs in.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {createRequire} from 'node:module';

// playwright-core (or playwright) installed in the project the command is run from, or the module
// named by PLAYWRIGHT_MODULE; the skill ships no packages
export function loadPlaywright() {
  const require = createRequire(path.join(process.cwd(), 'noop.js'));
  const names = [process.env.PLAYWRIGHT_MODULE, 'playwright-core', 'playwright'].filter(Boolean);
  for (const name of names) {
    try {
      return require(name);
    } catch {
      // the next candidate
    }
  }
  throw new Error('Playwright is not found: run "npm i playwright-core" in the current folder, or set PLAYWRIGHT_MODULE to the module path');
}

// KEY=VALUE lines of a .env file; a missing file is no values
export function readEnv(file) {
  const values = {};
  if (!file || !fs.existsSync(file)) return values;
  for (const line of fs.readFileSync(file, 'utf8').split(/\r?\n/)) {
    const match = line.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*?)\s*$/);
    if (match) values[match[1]] = match[2].replace(/^(['"])(.*)\1$/, '$2');
  }
  return values;
}

// a phone as the client lays itself out for it: the Galaxy S8+ preset of DevTools
export const PHONE = {
  viewport: {width: 360, height: 740}, deviceScaleFactor: 4, isMobile: true, hasTouch: true,
  userAgent: 'Mozilla/5.0 (Linux; Android 9; SM-G955F) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Mobile Safari/537.36',
};

// a fresh profile: no offer to save a password and no offer to translate covers the page - both are
// windows of the browser itself, which no click of a script reaches
function freshProfile() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'element-profile-'));
  fs.mkdirSync(path.join(dir, 'Default'));
  fs.writeFileSync(path.join(dir, 'Default', 'Preferences'), JSON.stringify({
    credentials_enable_service: false,
    profile: {password_manager_enabled: false},
    translate: {enabled: false},
  }));
  return dir;
}

// The browser: an installed one (Edge by default), without a window unless asked; a phone when asked,
// with a position for the pages that ask the device where it is
export async function launch({headless = true, channel = 'msedge', locale = 'en-US', phone = false, geolocation} = {}) {
  const {chromium} = loadPlaywright();
  const profile = freshProfile();
  const context = await chromium.launchPersistentContext(profile, {
    channel,
    headless,
    // with the sandbox, as for a person: without it Edge shows a warning bar over the page
    chromiumSandbox: true,
    args: [`--lang=${locale}`],
    locale,
    ...(phone ? PHONE : {viewport: headless ? {width: 1600, height: 900} : null}),
    ...(geolocation ? {geolocation, permissions: ['geolocation']} : {}),
  });
  context.on('page', track);
  context.pages().forEach(track);
  const page = context.pages()[0] ?? (await context.newPage());
  const close = async () => {
    await context.close().catch(() => {});
    fs.rmSync(profile, {recursive: true, force: true, maxRetries: 5});
  };
  return {context, page, close};
}

// the calls of a page to its server still running: what the client does after an action - fills the
// fields that follow from a value, asks for prices - runs there
const inflight = new WeakMap();

export function track(page) {
  if (inflight.has(page)) return;
  const calls = new Map();
  inflight.set(page, calls);
  page.on('request', request => {
    if (['xhr', 'fetch'].includes(request.resourceType())) calls.set(request, Date.now());
  });
  page.on('requestfinished', request => calls.delete(request));
  page.on('requestfailed', request => calls.delete(request));
}

// Waits till the client has done what it does after an action: no call of the page to its server for
// a moment. A call open for long is a channel kept open (notifications), not work
export async function settle(page, {quiet = 300, max = 30000} = {}) {
  track(page);
  const calls = inflight.get(page);
  const started = Date.now();
  let calmSince = Date.now();
  while (Date.now() - started < max) {
    const busy = [...calls.values()].some(at => Date.now() - at < 15000);
    if (busy) calmSince = Date.now();
    else if (Date.now() - calmSince >= quiet) return;
    await page.waitForTimeout(100);
  }
}

// Runs an action with the dialogs of the browser answered. Playwright dismisses a dialog nobody
// listens to, cancelling what asked; answered only around the action, so that no other question is
// accepted by accident
export async function withDialogs(page, action, {accept = true, log = console.log} = {}) {
  const answer = dialog => {
    log(`dialog ${dialog.type()}: ${dialog.message().replace(/\s+/g, ' ').trim()} -> ${accept ? 'accept' : 'dismiss'}`);
    return (accept ? dialog.accept() : dialog.dismiss()).catch(() => {});
  };
  page.on('dialog', answer);
  try {
    return await action();
  } finally {
    page.off('dialog', answer);
  }
}

const visible = locator => locator.filter({visible: true}).first();

// Signs in on the sign-in page of the cloud - the login, the password, Enter - and waits till the
// client is ready. The inputs are found by their type, not by a caption in some language
export async function signIn(page, {url, user, password = '', timeout = 60000}) {
  await page.goto(url, {waitUntil: 'domcontentloaded'});
  const passwordInput = visible(page.locator('input[type=password]'));
  await passwordInput.waitFor({timeout}).catch(() => {
    throw new Error(`no sign-in form at ${url} within ${timeout / 1000} s`);
  });
  const login = visible(page.locator('input:not([type=password]):not([type=hidden]):not([type=checkbox]):not([type=submit]):not([type=button])'));
  await login.click();
  await page.keyboard.type(user, {delay: 20});
  await passwordInput.click();
  await page.keyboard.type(password, {delay: 20});
  await page.keyboard.press('Enter');
  await passwordInput.waitFor({state: 'hidden', timeout}).catch(() => {
    throw new Error('the sign-in form did not close - a wrong login or password?');
  });
  await page.waitForLoadState('domcontentloaded');
  await settle(page, {quiet: 1000, max: timeout});
}

// The interface language is a setting of the user, not of the browser: the language menu of the
// header (the platform marks it lang-choice-component), the language by its own name ("English",
// "Русский"), then the reload the client asks for - its button captioned in the language still on.
// The menu shows the language as an icon, so the caller who switches remembers what to switch back to.
// The language already on asks for no reload: then the menu is closed and nothing else happens
export async function switchLanguage(page, language, {refresh = /^(Refresh|Обновить|Làm mới|Cập nhật)$/, timeout = 60000} = {}) {
  const menu = visible(page.locator('[data-testid=lang-choice-component]'));
  await menu.click();
  const item = visible(page.getByText(language, {exact: true}));
  await item.waitFor({timeout: 10000});
  await item.click();
  const reload = page.getByText(refresh).filter({visible: true}).last();
  if (!(await reload.waitFor({timeout: 5000}).then(() => true, () => false))) {
    await page.keyboard.press('Escape');
    return;
  }
  await reload.click();
  await page.waitForLoadState('domcontentloaded');
  await menu.waitFor({timeout});
  await settle(page, {quiet: 1000, max: timeout});
}

// A screenshot and a list of what can be clicked or typed into, in every frame, with the data-testid
// the client gives each component of a form: for writing the next step and for telling why a step
// failed. Returns the paths written
export async function dump(page, dir, name) {
  fs.mkdirSync(dir, {recursive: true});
  const png = path.join(dir, `${name}.png`);
  const txt = path.join(dir, `${name}.txt`);
  await page.screenshot({path: png});
  const lines = [`url ${page.url()}`];
  for (const frame of page.frames()) {
    const items = await frame.evaluate(() =>
      [...document.querySelectorAll('input, textarea, button, a, [role=button], [role=tab], [role=menuitem], [data-testid], [tabindex]')]
        .filter(e => e.offsetParent !== null || getComputedStyle(e).position === 'fixed')
        .slice(0, 300)
        .map(e => {
          const r = e.getBoundingClientRect();
          const text = (e.innerText || (e.type === 'password' ? '' : e.value) || e.getAttribute('aria-label') || e.getAttribute('placeholder') || e.title || '')
            .trim().replace(/\s+/g, ' ').slice(0, 60);
          const testId = e.getAttribute('data-testid');
          return `${e.tagName.toLowerCase()}${e.id ? '#' + e.id : ''}${testId ? ` [data-testid=${testId}]` : ''} [${Math.round(r.x)},${Math.round(r.y)} ${Math.round(r.width)}x${Math.round(r.height)}] ${text}`;
        }))
      .catch(() => []);
    lines.push(`--- frame ${frame.url().slice(0, 160)}`, ...items);
  }
  fs.writeFileSync(txt, lines.join('\n'));
  return {png, txt};
}
