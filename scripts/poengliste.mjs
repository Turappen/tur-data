// Henter en komplett poengliste fra Back4App og skriver den som JSON til stdout.
//
//   node scripts/poengliste.mjs <poengfelt> [--fylke <navn>] [--limit <antall>]
//                               [--fylkesfil <fil>]
//
// Tar med alle med minst ett poeng i feltet. Brukere med listSuspend = true utelates.
// Uten --limit er det ingen øvre grense for antall brukere.
// Med --fylkesfil lages også en liste per område i scripts/fylker.txt, fra de samme
// brukerne og uten flere kall til Back4App.
// Krever miljøvariablene B4A_APP_ID, B4A_REST_KEY og B4A_SESSION.
import { readFileSync, writeFileSync } from 'node:fs';
import { parseArgs } from 'node:util';

const PAGE_SIZE = 1000;
const BASE_URL = process.env.B4A_URL || 'https://parseapi.back4app.com';

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: { fylke: { type: 'string' }, limit: { type: 'string' }, fylkesfil: { type: 'string' } },
});
const field = positionals[0];
if (!field) throw new Error('Mangler poengfelt, f.eks. Points2027');
const limit = values.limit === undefined ? Infinity : Number(values.limit);
if (!(limit > 0)) throw new Error(`Ugyldig --limit: ${values.limit}`);
for (const name of ['B4A_APP_ID', 'B4A_REST_KEY', 'B4A_SESSION']) {
  if (!process.env[name]) throw new Error(`Mangler miljøvariabelen ${name}`);
}

const fylkeField = process.env.FYLKE_FIELD || 'Fylke';

async function fetchPage(lastId) {
  const where = { [field]: { $gte: 1 }, listSuspend: { $ne: true } };
  if (values.fylke) where[fylkeField] = values.fylke;
  if (lastId) where.objectId = { $gt: lastId };
  const query = new URLSearchParams({
    where: JSON.stringify(where),
    keys: `username,kommune,${field}${values.fylkesfil ? `,${fylkeField}` : ''}`,
    order: 'objectId',
    limit: String(PAGE_SIZE),
  });
  const res = await fetch(`${BASE_URL}/users?${query}`, {
    headers: {
      'X-Parse-Application-Id': process.env.B4A_APP_ID,
      'X-Parse-REST-API-Key': process.env.B4A_REST_KEY,
      'X-Parse-Session-Token': process.env.B4A_SESSION,
    },
  });
  if (!res.ok) throw new Error(`Back4App svarte ${res.status} for ${field}: ${await res.text()}`);
  return (await res.json()).results;
}

// Blar på objectId, så ingen hoppes over selv om poeng endres underveis
const users = [];
for (let lastId = ''; ;) {
  const page = await fetchPage(lastId);
  users.push(...page);
  if (page.length < PAGE_SIZE) break;
  lastId = page.at(-1).objectId;
}

users.sort((a, b) => b[field] - a[field]);
const text = value => String(value ?? '').trim();
function ranked(list) {
  let rank = 0;
  return list.map((user, i) => {
    // Lik poengsum gir delt plassering
    if (i === 0 || user[field] !== list[i - 1][field]) rank = i + 1;
    return { rank, name: text(user.username), kommune: text(user.kommune), points: user[field] };
  });
}

if (values.fylkesfil) {
  const names = readFileSync(new URL('fylker.txt', import.meta.url), 'utf8')
    .split('\n').map(line => line.trim()).filter(Boolean);
  const fylker = names.map(fylke => ({
    fylke,
    entries: ranked(users.filter(user => user[fylkeField] === fylke)),
  }));
  writeFileSync(values.fylkesfil, JSON.stringify(fylker));
  for (const f of fylker) console.error(`${f.fylke}: ${f.entries.length} brukere`);
}
console.log(JSON.stringify(ranked(users.slice(0, limit))));
