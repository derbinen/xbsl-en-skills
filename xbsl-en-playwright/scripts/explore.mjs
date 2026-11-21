// A look at a page of a 1C:Element application: signed in, then a screenshot and the list of what the
// page offers - the first step of writing a scenario or of telling why one failed. Runs without a
// window unless --headed.
import path from 'node:path';
import os from 'node:os';
import {launch, readEnv, signIn, settle, dump} from './element.mjs';

const HELP = `node explore.mjs <url> [options]

  --user-env NAME        variable with the user name (read from the environment or --env)
  --password-env NAME    variable with the password
  --user TEXT            the user name itself (a password never goes on the command line)
  --env FILE             .env to read the variables from (default ./.env)
  --name NAME            name of the files written (default explore)
  --out DIR              where to write them (default <temp>/element-explore)
  --wait MS              a pause before the dump, for a form that draws late (default 0)
  --phone                the page in the emulation of a phone
  --headed               with a window
  --browser CHANNEL      msedge (default), chrome`;

const VALUED = ['user-env', 'password-env', 'user', 'env', 'name', 'out', 'wait', 'browser'];
const args = process.argv.slice(2);
const options = {};
const positional = [];
for (let i = 0; i < args.length; i++) {
  const key = args[i].startsWith('--') ? args[i].slice(2) : null;
  if (key === null) positional.push(args[i]);
  else options[key] = VALUED.includes(key) ? args[++i] : true;
}
const option = name => (typeof options[name] === 'string' ? options[name] : undefined);
const flag = name => options[name] === true;
const url = positional[0];
if (!url || flag('help')) {
  console.log(HELP);
  process.exit(url ? 0 : 1);
}

const fail = message => {
  console.error(`FAILED: ${message}`);
  process.exit(1);
};
try {
  new URL(url);
} catch {
  fail(`not an address: ${url}`);
}
const env = {...readEnv(path.resolve(option('env') ?? '.env')), ...process.env};
const user = option('user') ?? (option('user-env') ? env[option('user-env')] : undefined);
const password = option('password-env') ? env[option('password-env')] ?? '' : '';
if (option('user-env') && !user) fail(`the variable ${option('user-env')} is not set`);
if (option('password-env') && env[option('password-env')] === undefined) fail(`the variable ${option('password-env')} is not set`);
const out = path.resolve(option('out') ?? path.join(os.tmpdir(), 'element-explore'));
const name = option('name') ?? 'explore';

const {page, close} = await launch({
  headless: !flag('headed'),
  channel: option('browser') ?? 'msedge',
  phone: flag('phone'),
}).catch(error => fail(error.message));
let failed = false;
try {
  if (user) await signIn(page, {url, user, password});
  else await page.goto(url, {waitUntil: 'domcontentloaded'});
  // the client lays its forms out for the size it saw first: a phone gets its layout after a reload
  if (flag('phone')) await page.reload({waitUntil: 'domcontentloaded'});
  await settle(page, {quiet: 1000});
  if (option('wait')) await page.waitForTimeout(Number(option('wait')));
  const files = await dump(page, out, name);
  console.log(`screenshot: ${files.png}`);
  console.log(`elements:   ${files.txt}`);
} catch (error) {
  failed = true;
  console.error(`FAILED: ${error.message}`);
  const files = await dump(page, out, `${name}-failed`).catch(() => null);
  if (files) console.error(`screenshot: ${files.png}\nelements:   ${files.txt}`);
} finally {
  await close();
}
process.exit(failed ? 1 : 0);
