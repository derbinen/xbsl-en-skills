// A read-only smoke scenario of a 1C:Element application, safe on any application: copy it, set the
// constants, replace the steps.   APP_URL=... APP_USER=... APP_PASSWORD=... node examples/smoke.mjs
import os from 'node:os';
import {launch, readEnv, signIn, settle, dump} from '../scripts/element.mjs';

const READY = /^(Hello|Здравствуйте)/;                   // a text of the first form after sign-in
const OPEN = ['Master data', 'Products', 'Product kinds']; // the menu path to a list, clicked in turn
const SEARCH = 'Juice';                                   // a row of that list
const FIELD = 'Name';                                     // the field of its card that shows the row

const env = {...readEnv('.env'), ...process.env};
const results = [];
const check = (name, passed) => (results.push(passed), console.log(`${passed ? 'PASS' : 'FAIL'}  ${name}`), passed);
const shown = locator => locator.filter({visible: true}).first().waitFor({timeout: 30000}).then(() => true, () => false);

const {page, close} = await launch();
try {
  await signIn(page, {url: env.APP_URL, user: env.APP_USER, password: env.APP_PASSWORD});
  check('the first form is shown', await shown(page.getByText(READY)));
  for (const caption of OPEN) {
    await page.getByText(caption, {exact: true}).filter({visible: true}).first().click();
    await settle(page);
  }
  const search = page.getByPlaceholder(/^(Search|Поиск)/).filter({visible: true}).first();
  await search.click();
  await page.keyboard.type(SEARCH);
  await settle(page, {quiet: 800});
  // the search box shows the typed text too: only a match below the box is a row
  const box = await search.boundingBox();
  let row = null;
  for (let i = 0; i < 30 && !row; i++, await page.waitForTimeout(500)) {
    for (const found of await page.getByText(SEARCH, {exact: true}).filter({visible: true}).all()) {
      if ((await found.boundingBox())?.y > box.y + box.height) row = found;
    }
  }
  if (check(`the row "${SEARCH}" is found`, row !== null)) {
    await row.click();
    await settle(page, {quiet: 800});
    const value = await page.locator(`[data-testid="${FIELD}"] input`).first().inputValue().catch(() => '');
    check(`the card shows ${FIELD} "${value}"`, value === SEARCH);
  }
} catch (error) {
  check(`the run: ${error.message.split('\n')[0]}`, false);
  console.log(`screenshot: ${(await dump(page, os.tmpdir(), 'smoke-failed')).png}`);
} finally {
  await close();
}
const passed = results.every(Boolean);
console.log(`RESULT: ${passed ? 'PASSED' : 'FAILED'}`);
process.exit(passed ? 0 : 1);
