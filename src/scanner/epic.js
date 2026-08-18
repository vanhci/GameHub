const fs = require('fs');
const path = require('path');
const { fileExists, dirExists, readJson, extractCoverFromExe, downloadCover } = require('./util');

const DEFAULT_MANIFEST_DIR = 'C:\\ProgramData\\Epic\\EpicGamesLauncher\\Data\\Manifests';

const EPIC_SLUG_BY_NAMESPACE = {
  '77f2b98e2cef40c8a7437518bf420e47': 'cyberpunk-2077',
  'e97659b501af4e3981d5430dad170911': 'hogwarts-legacy',
  '50118b7f954e450f8823df1614b24e80': 'fall-guys',
  'f4a904fcef2447439c35c4e6457f3027': 'death-stranding'
};

function slugFromTitle(title) {
  return String(title || '')
    .replace(/[^a-zA-Z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .toLowerCase();
}

async function fetchEpicPortraitUrl(productSlug) {
  const url = 'https://store-content.ak.epicgames.com/api/zh-CN/content/products/' +
    encodeURIComponent(productSlug);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 12000);
  try {
    const response = await fetch(url, {
      signal: controller.signal,
      headers: { 'user-agent': 'Mozilla/5.0' }
    });
    if (!response.ok) {
      return null;
    }
    const data = await response.json();
    for (const page of data.pages || []) {
      const hero = page && page.data && page.data.hero;
      if (hero && hero.portraitBackgroundImageUrl) {
        return hero.portraitBackgroundImageUrl;
      }
    }
    for (const page of data.pages || []) {
      const about = page && page.data && page.data.about;
      if (about && about.image && about.image.src &&
          /portrait|1200x1600|900x1200/i.test(about.image.src)) {
        return about.image.src;
      }
    }
    return null;
  } catch (err) {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

async function resolveEpicCover(exePath, namespace, title, coverDir, slug) {
  const out = path.join(coverDir, slug + '.jpg');
  if (fileExists(out)) {
    return path.basename(out);
  }

  const candidates = [];
  if (EPIC_SLUG_BY_NAMESPACE[namespace]) {
    candidates.push(EPIC_SLUG_BY_NAMESPACE[namespace]);
  }
  const derived = slugFromTitle(title);
  if (derived && !candidates.includes(derived)) {
    candidates.push(derived);
  }

  for (const candidate of candidates) {
    const portraitUrl = await fetchEpicPortraitUrl(candidate);
    if (portraitUrl && await downloadCover(portraitUrl, out)) {
      return path.basename(out);
    }
  }
  return extractCoverFromExe(exePath, coverDir, slug);
}

async function scanInstalledEpic({ coverDir, manifestDir }) {
  if (!dirExists(manifestDir)) {
    return [];
  }

  const games = [];
  let files;
  try {
    files = fs.readdirSync(manifestDir);
  } catch (err) {
    return [];
  }

  for (const file of files) {
    if (!file.endsWith('.item')) {
      continue;
    }

    let manifest;
    try {
      manifest = readJson(path.join(manifestDir, file));
    } catch (err) {
      continue;
    }

    if (!manifest.bIsApplication) {
      continue;
    }
    if (manifest.MainGameAppName) {
      continue;
    }
    const categories = Array.isArray(manifest.AppCategories) ? manifest.AppCategories : [];
    if (categories.includes('addons') || categories.includes('digitalextras')) {
      continue;
    }

    const appName = manifest.AppName || '';
    const slug = 'epic_' + appName.replace(/[^a-zA-Z0-9]+/g, '_');
    let exePath = '';
    if (manifest.InstallLocation && manifest.LaunchExecutable) {
      exePath = path.join(manifest.InstallLocation, manifest.LaunchExecutable);
    }

    const cover = await resolveEpicCover(
      exePath,
      manifest.CatalogNamespace,
      manifest.DisplayName,
      coverDir,
      slug
    );
    const installLocation = manifest.InstallLocation || '';
    const launchUri =
      'com.epicgames.launcher://apps/' + (manifest.CatalogNamespace || '') +
      '%3A' + (manifest.CatalogItemId || '') +
      '%3A' + appName + '?action=launch&silent=true';
    games.push({
      id: 'epic-' + appName,
      appName,
      title: manifest.DisplayName || 'Unknown',
      platform: 'epic',
      kind: 'game',
      size: parseInt(manifest.InstallSize || '0', 10) || 0,
      path: installLocation,
      pathExists: installLocation ? dirExists(installLocation) : false,
      launchUri,
      installed: true,
      lastPlayed: 0,
      cover,
      note: manifest.AppVersionString || ''
    });
  }

  return games;
}

async function scanEpic(options = {}) {
  const manifestDir = options.manifestDir || DEFAULT_MANIFEST_DIR;
  return scanInstalledEpic({ coverDir: options.coverDir, manifestDir });
}

module.exports = {
  scanEpic
};
