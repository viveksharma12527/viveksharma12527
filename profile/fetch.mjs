// Reads public GitHub data into profile/data/github.json. Needs GITHUB_TOKEN.
import { mkdir, readFile, writeFile } from 'node:fs/promises';

const token = process.env.GITHUB_TOKEN;
if (!token) {
  console.log('No GITHUB_TOKEN set, so no data was fetched. Cards will use sample data.');
  process.exit(0);
}
const here = new URL('./', import.meta.url);
const { username: login } = JSON.parse(await readFile(new URL('config.json', here), 'utf8'));

async function gql(query, variables) {
  const res = await fetch('https://api.github.com/graphql', {
    method: 'POST',
    headers: { authorization: `bearer ${token}`, 'content-type': 'application/json', 'user-agent': 'profile-cards' },
    body: JSON.stringify({ query, variables }),
  });
  const body = await res.json();
  if (!res.ok || body.errors) throw new Error(`GitHub API ${res.status}: ${JSON.stringify(body.errors ?? body)}`);
  return body.data;
}

const { user } = await gql(`query($login:String!){ user(login:$login){
  followers{totalCount} pullRequests{totalCount} issues{totalCount}
  contributionsCollection{ contributionYears contributionCalendar{ totalContributions
    weeks{ contributionDays{ date contributionCount contributionLevel } } } } } }`, { login });

// Commits: GitHub counts at most one year per query, so ask for each year and add them up.
const years = user.contributionsCollection.contributionYears;
let commits = 0;
if (years.length) {
  const parts = years.map((y) => `y${y}: contributionsCollection(from:"${y}-01-01T00:00:00Z", to:"${y}-12-31T23:59:59Z"){ totalCommitContributions }`);
  const byYear = await gql(`query($login:String!){ user(login:$login){ ${parts.join(' ')} } }`, { login });
  commits = Object.values(byYear.user).reduce((n, y) => n + y.totalCommitContributions, 0);
}

const repos = [];
for (let after = null; ;) {
  const page = (await gql(`query($login:String!,$after:String){ user(login:$login){
    repositories(first:100, after:$after, ownerAffiliations:OWNER, isFork:false, privacy:PUBLIC){
      pageInfo{hasNextPage endCursor}
      nodes{ stargazerCount languages(first:50){ edges{ size node{ name color } } } } } } }`, { login, after })).user.repositories;
  repos.push(...page.nodes);
  if (!page.pageInfo.hasNextPage) break;
  after = page.pageInfo.endCursor;
}
const languages = {};
for (const r of repos) for (const { size, node } of r.languages.edges) {
  (languages[node.name] ??= { size: 0, color: node.color }).size += size;
}
const LEVEL = { NONE: 0, FIRST_QUARTILE: 1, SECOND_QUARTILE: 2, THIRD_QUARTILE: 3, FOURTH_QUARTILE: 4 };
const cal = user.contributionsCollection.contributionCalendar;
const data = {
  stats: { commits, prs: user.pullRequests.totalCount, issues: user.issues.totalCount,
    stars: repos.reduce((n, r) => n + r.stargazerCount, 0), repos: repos.length },
  followers: user.followers.totalCount,
  languages,
  total: cal.totalContributions,
  weeks: cal.weeks.map((w) => w.contributionDays.map((d) => ({ date: d.date, count: d.contributionCount, level: LEVEL[d.contributionLevel] }))),
};
await mkdir(new URL('data/', here), { recursive: true });
await writeFile(new URL('data/github.json', here), JSON.stringify(data, null, 1));
console.log('Saved GitHub data:', data.stats, `${data.total} contributions in the last year`);
