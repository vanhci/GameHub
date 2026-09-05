const fs = require('fs');
const path = require('path');
const { scanSteam } = require('./steam');
const { scanEpic } = require('./epic');
const { scanBattleNet } = require('./battlenet');
const { scanStandalone } = require('./standalone');

function nowString() {
  const d = new Date();
  const pad = n => String(n).padStart(2, '0');
  return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()) +
    ' ' + pad(d.getHours()) + ':' + pad(d.getMinutes()) + ':' + pad(d.getSeconds());
}

const DEMO_RE = /\b(demo|trial|试玩|试用|体验版)\b/i;

function isDemoGame(game) {
  return DEMO_RE.test(String(game.title || '')) ||
    DEMO_RE.test(String(game.note || ''));
}

async function scanGames(options = {}) {
  const coverDir = options.coverDir || path.join(process.cwd(), 'data', 'covers');
  fs.mkdirSync(coverDir, { recursive: true });
  const opts = { ...options, coverDir };

  const [steamGames, epicGames, battleNetGames, standaloneGames] = await Promise.all([
    scanSteam(opts),
    scanEpic(opts),
    scanBattleNet(opts),
    scanStandalone(opts)
  ]);

  // A launcher can leave multiple manifests for the same game behind. Also,
  // a game installed directly under E:\\Games may be owned by Epic or Steam;
  // show that copy under its launcher instead of again as a local game.
  const managedPaths = new Set(
    [...steamGames, ...epicGames, ...battleNetGames]
      .map(game => String(game.path || '').toLowerCase())
      .filter(Boolean)
  );
  const candidates = [
    ...steamGames,
    ...epicGames,
    ...battleNetGames,
    ...standaloneGames.filter(game => !managedPaths.has(String(game.path || '').toLowerCase()))
  ].filter(game => game.kind !== 'component' && !isDemoGame(game));

  const seen = new Set();
  const games = candidates.filter(game => {
    const key = game.id || (game.platform + ':' + String(game.path || '').toLowerCase());
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
  const platforms = [];
  for (const id of ['steam', 'epic', 'battlenet', 'local']) {
    const list = games.filter(game => game.platform === id);
    const size = list.reduce((sum, game) => sum + (game.size || 0), 0);
    platforms.push({
      id,
      name: id === 'battlenet' ? '战网' : id === 'local' ? '本地' : id.charAt(0).toUpperCase() + id.slice(1),
      count: list.length,
      installedCount: list.filter(game => game.installed).length,
      size
    });
  }

  const libraryGames = games.filter(game => game.kind !== 'component');
  return {
    generatedAt: nowString(),
    platforms,
    libraryCount: libraryGames.length,
    installedCount: libraryGames.filter(game => game.installed).length,
    games
  };
}

if (require.main === module) {
  scanGames().then(data => {
    console.log(JSON.stringify(data, null, 2));
  }).catch(err => {
    console.error(err);
    process.exit(1);
  });
}

module.exports = {
  scanGames
};
