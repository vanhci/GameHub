const path = require('path');
const {
  fileExists,
  dirExists,
  readJson,
  extractCoverFromExe,
  totalDirSize,
  downloadCover
} = require('./util');

const DEFAULT_AGGREGATE_PATH = 'C:\\ProgramData\\Battle.net\\Agent\\aggregate.json';

function coverExtensionFromUrl(url) {
  try {
    const match = new URL(url).pathname.match(/\.[a-z0-9]+$/i);
    return match ? match[0].toLowerCase() : '.webp';
  } catch (err) {
    return '.webp';
  }
}

async function resolveBattleNetCover(product, iconPath, coverDir, slug) {
  const boxArtUri = product.box_art_uri;
  if (boxArtUri) {
    const ext = coverExtensionFromUrl(boxArtUri);
    const out = path.join(coverDir, slug + ext);
    if (fileExists(out)) {
      return path.basename(out);
    }
    if (await downloadCover(boxArtUri, out)) {
      return path.basename(out);
    }
  }
  return extractCoverFromExe(iconPath, coverDir, slug);
}

async function scanBattleNet({ coverDir, aggregatePath = DEFAULT_AGGREGATE_PATH }) {
  if (!fileExists(aggregatePath)) {
    return [];
  }

  let aggregate;
  try {
    aggregate = readJson(aggregatePath);
  } catch (err) {
    return [];
  }

  const games = [];
  for (const product of aggregate.installed || []) {
    if (!product.product_id) {
      continue;
    }

    const iconPath = product.icon_path ? product.icon_path.replace(/\//g, '\\') : '';
    const gamePath = iconPath ? path.dirname(iconPath) : '';
    const slug = 'battlenet_' + product.product_id.replace(/[^a-zA-Z0-9]+/g, '_');
    const cover = await resolveBattleNetCover(product, iconPath, coverDir, slug);
    const size = gamePath && dirExists(gamePath) ? totalDirSize(gamePath) : 0;
    const lastPlayed = product.last_played_timestamp
      ? Math.floor(Number(product.last_played_timestamp) / 1000)
      : 0;
    const launchUri = product.launch_uri || ('battlenet://game/' + product.product_id);

    games.push({
      id: 'battlenet-' + product.product_id,
      title: product.name || product.product_id,
      platform: 'battlenet',
      kind: 'game',
      size,
      path: gamePath,
      pathExists: gamePath ? dirExists(gamePath) : false,
      launchUri,
      installed: true,
      lastPlayed,
      cover,
      note: product.product_id
    });
  }

  return games;
}

module.exports = {
  scanBattleNet
};
