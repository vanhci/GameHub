const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');
const {
  fileExists,
  dirExists,
  readText,
  getValue,
  copyCover,
  downloadCover,
  shouldRetryCover,
  markCoverFailure,
  clearCoverFailure
} = require('./util');

const FALLBACK_INSTALLS = [
  'C:\\Program Files (x86)\\Steam',
  'C:\\Program Files\\Steam',
  'E:\\Games\\Steam',
  'D:\\Steam',
  'D:\\Games\\Steam',
  'E:\\Steam'
];

function readRegistryInstallPath() {
  const keys = [
    'HKLM\\SOFTWARE\\WOW6432Node\\Valve\\Steam',
    'HKLM\\SOFTWARE\\Valve\\Steam',
    'HKCU\\SOFTWARE\\Valve\\Steam'
  ];
  for (const key of keys) {
    try {
      const out = execFileSync('reg.exe', ['query', key, '/v', 'InstallPath'], {
        encoding: 'utf8',
        windowsHide: true,
        timeout: 5000
      });
      const match = out.match(/InstallPath\s+REG_SZ\s+(.+)/i);
      if (match && dirExists(match[1].trim())) {
        return match[1].trim();
      }
    } catch (err) {
      // try next registry key
    }
  }
  return null;
}

function findSteamInstall() {
  return readRegistryInstallPath() || FALLBACK_INSTALLS.find(dirExists) || null;
}

function parseLibraryPaths(text) {
  const out = [];
  const re = /"path"\s+"((?:[^"\\]|\\.)*)"/g;
  let match;
  while ((match = re.exec(text))) {
    out.push(match[1].replace(/\\\\/g, '\\'));
  }
  return out;
}

function findCoverForApp(appId, install, coverDir, slug) {
  const candidates = [
    path.join(install, 'appcache', 'librarycache', appId, 'library_600x900_schinese.jpg'),
    path.join(install, 'appcache', 'librarycache', appId, 'library_600x900.jpg'),
    path.join(install, 'appcache', 'librarycache', appId, 'library_hero.jpg'),
    path.join(install, 'appcache', 'librarycache', appId, 'header_schinese.jpg'),
    path.join(install, 'appcache', 'librarycache', appId, 'header.jpg')
  ];
  for (const candidate of candidates) {
    if (fileExists(candidate)) {
      const cover = copyCover(candidate, coverDir, slug);
      if (cover) {
        return cover;
      }
    }
  }
  return null;
}

function findCachedCover(coverDir, slug) {
  for (const ext of ['jpg', 'jpeg', 'webp', 'png']) {
    const out = path.join(coverDir, slug + '.' + ext);
    if (fileExists(out)) {
      return path.basename(out);
    }
  }
  return null;
}

async function fetchSteamStoreScreenshot(appId, coverDir, slug) {
  const output = path.join(coverDir, slug + '_hd.jpg');
  if (fileExists(output)) {
    return output;
  }
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 15000);
    let payload;
    try {
      const response = await fetch(
        'https://store.steampowered.com/api/appdetails?appids=' + appId + '&l=schinese&cc=cn',
        { headers: { 'User-Agent': 'GameHub' }, signal: controller.signal }
      );
      if (!response.ok) return null;
      payload = await response.json();
    } finally {
      clearTimeout(timer);
    }
    const data = payload[String(appId)] && payload[String(appId)].data;
    const screenshot = data && Array.isArray(data.screenshots) && data.screenshots[0];
    if (screenshot && screenshot.path_full && await downloadCover(screenshot.path_full, output)) {
      return output;
    }
  } catch (err) {
    // A high-resolution screenshot is an optional fallback.
  }
  return null;
}

async function fetchSteamCommunityCapsule(appId, coverDir, slug) {
  const out = path.join(coverDir, slug + '.jpg');
  if (fileExists(out)) {
    return path.basename(out);
  }

  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 15000);
    let html;
    try {
      const response = await fetch('https://steamcommunity.com/app/' + appId + '/', {
        headers: { 'User-Agent': 'Mozilla/5.0 GameHub' },
        signal: controller.signal,
        redirect: 'follow'
      });
      if (!response.ok) {
        return null;
      }
      html = await response.text();
    } finally {
      clearTimeout(timer);
    }

    const re = new RegExp(
      'https://shared\\.(?:fastly|akamai)\\.steamstatic\\.com/store_item_assets/steam/apps/' +
        appId + '/[^"\'\\s]+?/capsule_231x87\\.jpg',
      'i'
    );
    const match = html.match(re);
    if (!match) {
      return null;
    }
    if (await downloadCover(match[0], out)) {
      return path.basename(out);
    }
  } catch (err) {
    return null;
  }
  return null;
}

async function ensureCoverForApp(appId, install, coverDir, slug) {
  const local = findCoverForApp(appId, install, coverDir, slug);
  if (local) {
    return { cover: local, wide: false };
  }
  // Some Steam titles do not publish a portrait library asset. Prefer a full
  // store screenshot over their tiny 231x87 capsule in that case.
  const screenshot = await fetchSteamStoreScreenshot(appId, coverDir, slug);
  if (screenshot) {
    return { cover: path.basename(screenshot), wide: true };
  }
  const cached = findCachedCover(coverDir, slug);
  if (cached) {
    return { cover: cached, wide: false };
  }
  const capsule = await fetchSteamCommunityCapsule(appId, coverDir, slug);
  if (capsule) {
    clearCoverFailure(coverDir, slug);
    return { cover: capsule, wide: true };
  }
  if (!shouldRetryCover(coverDir, slug)) {
    return null;
  }

  const urls = [
    'https://cdn.cloudflare.steamstatic.com/steam/apps/' + appId + '/library_600x900_2x.jpg',
    'https://cdn.cloudflare.steamstatic.com/steam/apps/' + appId + '/library_600x900.jpg'
  ];
  for (const url of urls) {
    const out = path.join(coverDir, slug + '.jpg');
    if (await downloadCover(url, out)) {
      clearCoverFailure(coverDir, slug);
      return { cover: path.basename(out), wide: false };
    }
  }
  markCoverFailure(coverDir, slug);
  return null;
}

async function scanSteam({ coverDir }) {
  const install = findSteamInstall();
  if (!install) {
    return [];
  }

  const libraryFolders = [];
  const vdfPath = path.join(install, 'steamapps', 'libraryfolders.vdf');
  if (fileExists(vdfPath)) {
    libraryFolders.push(...parseLibraryPaths(readText(vdfPath)));
  }
  if (!libraryFolders.includes(install)) {
    libraryFolders.push(install);
  }

  const games = [];
  const seen = new Set();
  for (const library of libraryFolders) {
    const appsDir = path.join(library, 'steamapps');
    if (!dirExists(appsDir)) {
      continue;
    }

    let files;
    try {
      files = fs.readdirSync(appsDir);
    } catch (err) {
      continue;
    }

    for (const file of files) {
      const match = file.match(/^appmanifest_(\d+)\.acf$/);
      if (!match) {
        continue;
      }
      const appId = match[1];
      if (seen.has(appId)) {
        continue;
      }
      seen.add(appId);

      let text;
      try {
        text = readText(path.join(appsDir, file));
      } catch (err) {
        continue;
      }

      const name = getValue(text, 'name') || 'Unknown';
      const installDir = getValue(text, 'installdir');
      const size = parseInt(getValue(text, 'SizeOnDisk') || '0', 10) || 0;
      const lastPlayed = parseInt(getValue(text, 'LastPlayed') || '0', 10) || 0;
      const kind = /Redistributables|Steamworks Shared/i.test(name) ? 'component' : 'game';
      const gamePath = installDir ? path.join(appsDir, 'common', installDir) : '';
      const slug = 'steam_' + appId;
      const coverResult = await ensureCoverForApp(appId, install, coverDir, slug);
      const cover = coverResult ? coverResult.cover : null;
      const coverWide = Boolean(coverResult && coverResult.wide);

      games.push({
        id: 'steam-' + appId,
        title: name,
        platform: 'steam',
        kind,
        size,
        path: gamePath,
        pathExists: gamePath ? dirExists(gamePath) : false,
        launchUri: 'steam://rungameid/' + appId,
        installed: true,
        lastPlayed,
        cover,
        coverWide,
        note: ''
      });
    }
  }

  return games;
}

module.exports = {
  scanSteam,
  findSteamInstall
};
