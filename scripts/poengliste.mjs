// Henter en komplett poengliste fra Back4App og skriver den som JSON til stdout.
//
//   node scripts/poengliste.mjs <poengfelt> [--fylke <navn>] [--limit <antall>]
//
// Tar med alle med minst ett poeng i feltet. Brukere med listSuspend = true utelates.
// Uten --limit er det ingen øvre grense for antall brukere.
// Krever miljøvariablene B4A_APP_ID, B4A_REST_KEY og B4A_SESSION.
import { parseArgs } from 'node:util';

const PAGE_SIZE = 1000;
const BASE_URL = process.env.B4A_URL || 'https://parseapi.back4app.com';

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: { fylke: { type: 'string' }, limit: { type: 'string' } },
});
const field = positionals[0];
if (!field) throw new Error('Mangler poengfelt, f.eks. Points2027');
const limit = values.limit === undefined ? Infinity : Number(values.limit);
if (!(limit > 0)) throw new Error(`Ugyldig --limit: ${values.limit}`);
for (const name of ['B4A_APP_ID', 'B4A_REST_KEY', 'B4A_SESSION']) {
  if (!process.env[name]) throw new Error(`Mangler miljøvariabelen ${name}`);
}

async function fetchPage(lastId) {
  const where = { [field]: { $gte: 1 }, listSuspend: { $ne: true } };
  if (values.fylke) where[process.env.FYLKE_FIELD || 'Fylke'] = values.fylke;
  if (lastId) where.objectId = { $gt: lastId };
  const query = new URLSearchParams({
    where: JSON.stringify(where),
    keys: `username,kommune,${field}`,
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
let rank = 0;
const entries = users.slice(0, limit).map((user, i, all) => {
  // Lik poengsum gir delt plassering
  if (i === 0 || user[field] !== all[i - 1][field]) rank = i + 1;
  return { rank, name: text(user.username), kommune: text(user.kommune), points: user[field] };
});
console.log(JSON.stringify(entries));
