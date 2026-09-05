const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const {
  dirExists,
  fileExists,
  extractCoverFromExe,
  downloadCover,
  shouldRetryCover,
  markCoverFailure,
  clearCoverFailure
} = require('./util');

// These folders contain games installed outside a supported launcher.  Only
// their immediate child folders are inspected, so scanning stays quick and
// does not descend into a launcher library such as Steam.
const DEFAULT_ROOTS = ['E:\\Games', 'D:\\Games'];
const EXCLUDED_FOLDERS = new Set(['steam', 'epic games', 'battle.net', 'gog galaxy']);
const EXCLUDED_EXE = /^(unins\d*|uninstall|setup|installer|launcher|crs-|crash|report|eos|easyanticheat|beservice|steam(error|service)|dxsetup)/i;

function gameId(folder) {
  return crypto.createHash('sha1').update(folder.toLowerCase()).digest('hex').slice(0, 16);
}

function searchTitle(folderName) {
  return folderName
    .replace(/([a-z])([A-Z])/g, '$1 $2')
    .replace(/[._-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

async function findStoreCover(title, coverDir, slug) {
  const output = path.join(coverDir, slug + '.jpg');
  if (fileExists(output)) return path.basename(output);
  // The v2 key lets previously cached failures retry with the high-resolution
  // screenshot fallback below.
  const retryKey = slug + '_store-v2';
  if (!shouldRetryCover(coverDir, retryKey)) return null;
  try {
    const query = encodeURIComponent(searchTitle(title));
    const response = await fetch(
      'https://store.steampowered.com/api/storesearch/?term=' + query + '&l=schinese&cc=cn',
      { headers: { 'User-Agent': 'GameHub' } }
    );
    if (!response.ok) throw new Error('store search failed');
    const data = await response.json();
    const match = (data.items || []).find(item => item.type === 'app' && item.platforms && item.platforms.windows);
    if (!match) throw new Error('no matching Windows app');
    const urls = [
      'https://cdn.cloudflare.steamstatic.com/steam/apps/' + match.id + '/library_600x900_2x.jpg',
      'https://cdn.cloudflare.steamstatic.com/steam/apps/' + match.id + '/library_600x900.jpg'
    ];
    for (const url of urls) {
      if (await downloadCover(url, output)) {
        clearCoverFailure(coverDir, slug);
        return path.basename(output);
      }
    }
    // Newer Steam store assets use hashed URLs, so the legacy library image
    // URL is not always available. The first full-resolution store screenshot
    // is a reliable, high-quality wide fallback.
    const detailResponse = await fetch(
      'https://store.steampowered.com/api/appdetails?appids=' + match.id + '&l=schinese&cc=cn',
      { headers: { 'User-Agent': 'GameHub' } }
    );
    if (detailResponse.ok) {
      const details = await detailResponse.json();
      const app = details[String(match.id)] && details[String(match.id)].data;
      const screenshot = app && Array.isArray(app.screenshots) && app.screenshots[0];
      if (screenshot && screenshot.path_full && await downloadCover(screenshot.path_full, output)) {
        clearCoverFailure(coverDir, retryKey);
        return path.basename(output);
      }
    }
  } catch (err) {
    // The cover is optional; use the executable icon if the store is offline.
  }
  markCoverFailure(coverDir, retryKey);
  return null;
}

function chooseExecutable(folder, folderName) {
  let entries;
  try {
    entries = fs.readdirSync(folder, { withFileTypes: true });
  } catch (err) {
    return null;
  }
  const candidates = [];
  for (const entry of entries) {
    if (!entry.isFile() || path.extname(entry.name).toLowerCase() !== '.exe' || EXCLUDED_EXE.test(entry.name)) {
      continue;
    }
    const fullPath = path.join(folder, entry.name);
    try {
      candidates.push({
        path: fullPath,
        name: entry.name,
        size: fs.statSync(fullPath).size
      });
    } catch (err) {
      // Ignore an executable that cannot be read.
    }
  }
  if (!candidates.length) {
    return null;
  }
  const normalizedFolder = folderName.replace(/[^a-z0-9]/gi, '').toLowerCase();
  candidates.sort((a, b) => {
    const aName = path.basename(a.name, '.exe').replace(/[^a-z0-9]/gi, '').toLowerCase();
    const bName = path.basename(b.name, '.exe').replace(/[^a-z0-9]/gi, '').toLowerCase();
    const aMatch = aName === normalizedFolder ? 1 : 0;
    const bMatch = bName === normalizedFolder ? 1 : 0;
    return bMatch - aMatch || b.size - a.size || a.name.localeCompare(b.name);
  });
  return candidates[0];
}

async function scanStandalone({ coverDir, roots = DEFAULT_ROOTS } = {}) {
  const games = [];
  const seen = new Set();
  for (const root of roots) {
    if (!dirExists(root)) continue;
    let entries;
    try {
      entries = fs.readdirSync(root, { withFileTypes: true });
    } catch (err) {
      continue;
    }
    for (const entry of entries) {
      if (!entry.isDirectory() || EXCLUDED_FOLDERS.has(entry.name.toLowerCase())) continue;
      const gamePath = path.join(root, entry.name);
      const executable = chooseExecutable(gamePath, entry.name);
      if (!executable || seen.has(executable.path.toLowerCase())) continue;
      seen.add(executable.path.toLowerCase());
      const slug = 'local_' + gameId(gamePath);
      const cover = await findStoreCover(entry.name, coverDir, slug) ||
        extractCoverFromExe(executable.path, coverDir, slug);
      games.push({
        id: 'local-' + gameId(gamePath),
        title: entry.name,
        platform: 'local',
        kind: 'game',
        size: 0,
        path: gamePath,
        pathExists: true,
        executable: executable.path,
        installed: true,
        lastPlayed: 0,
        cover,
        coverWide: false,
        note: '独立安装游戏'
      });
    }
  }
  return games;
}

module.exports = { scanStandalone };
