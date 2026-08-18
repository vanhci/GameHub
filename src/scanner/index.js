const fs = require('fs');
const path = require('path');
const { scanSteam } = require('./steam');
const { scanEpic } = require('./epic');
const { scanBattleNet } = require('./battlenet');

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

  const [steamGames, epicGames, battleNetGames] = await Promise.all([
    scanSteam(opts),
    scanEpic(opts),
    scanBattleNet(opts)
  ]);

  const games = [...steamGames, ...epicGames, ...battleNetGames]
    .filter(game => game.kind !== 'component' && !isDemoGame(game));
  const platforms = [];
  for (const id of ['steam', 'epic', 'battlenet']) {
    const list = games.filter(game => game.platform === id);
    const size = list.reduce((sum, game) => sum + (game.size || 0), 0);
    platforms.push({
      id,
      name: id === 'battlenet' ? '战网' : id.charAt(0).toUpperCase() + id.slice(1),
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
