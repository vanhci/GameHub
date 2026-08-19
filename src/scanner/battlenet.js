const path = require('path');
const { execFileSync } = require('child_process');
const {
  fileExists,
  dirExists,
  readJson,
  extractCoverFromExe,
  totalDirSize,
  downloadCover
} = require('./util');

const DEFAULT_AGGREGATE_PATH = 'C:\\ProgramData\\Battle.net\\Agent\\aggregate.json';
const COMMON_CLIENT_PATHS = [
  'E:\\Battle.net\\Battle.net.exe',
  'C:\\Program Files (x86)\\Battle.net\\Battle.net.exe',
  'C:\\Program Files\\Battle.net\\Battle.net.exe'
];

const BATTLE_NET_LAUNCH = {
  hsb: {
    uid: 'hs_beta',
    exe: 'Hearthstone.exe'
  },
  pro: {
    uid: 'prometheus',
    exe: path.join('_retail_', 'Overwatch.exe')
  },
  wow: {
    uid: 'wow',
    exe: path.join('_retail_', 'WoW.exe')
  },
  wow_classic: {
    uid: 'wow_classic',
    exe: path.join('_classic_', 'WoWClassic.exe')
  }
};

function battleNetLaunchCommand(productId, gamePath, clientPath) {
  const launch = BATTLE_NET_LAUNCH[productId];
  const uid = launch ? launch.uid : productId;
  if (clientPath) {
    const escapedClient = String(clientPath).replace(/'/g, "''");
    const script =
      "$client='" + escapedClient + "'; " +
      "if (-not (Get-Process -Name 'Battle.net' -ErrorAction SilentlyContinue)) { " +
      "Start-Process -FilePath $client | Out-Null; Start-Sleep -Seconds 5 }; " +
      "& $client '--exec=launch " + uid + "'";
    return 'powershell.exe -NoProfile -NonInteractive -WindowStyle Hidden -Command "' + script + '"';
  }
  const exePath = launch && gamePath ? path.join(gamePath, launch.exe) : '';
  if (exePath && fileExists(exePath)) {
    return '"' + exePath + '" -launch -uid ' + uid;
  }
  return '';
}

function queryRunningClientPath() {
  const script =
    "Get-CimInstance Win32_Process -Filter \"Name='Battle.net.exe'\" | " +
    "Select-Object -First 1 -ExpandProperty ExecutablePath";
  try {
    const output = execFileSync('powershell.exe', [
      '-NoProfile',
      '-NonInteractive',
      '-Command',
      script
    ], {
      encoding: 'utf8',
      timeout: 15000,
      windowsHide: true
    }).trim();
    return output || null;
  } catch (err) {
    return null;
  }
}

function queryRegistryClientPath() {
  const keys = [
    'HKLM\\SOFTWARE\\WOW6432Node\\Blizzard Entertainment\\Battle.net',
    'HKLM\\SOFTWARE\\Blizzard Entertainment\\Battle.net',
    'HKCU\\SOFTWARE\\Blizzard Entertainment\\Battle.net'
  ];
  for (const key of keys) {
    try {
      const output = execFileSync('reg.exe', ['query', key, '/v', 'InstallPath'], {
        encoding: 'utf8',
        timeout: 10000,
        windowsHide: true
      });
      const match = output.match(/InstallPath\s+REG_SZ\s+(.+)/i);
      if (!match) {
        continue;
      }
      const exe = path.join(match[1].trim(), 'Battle.net.exe');
      if (fileExists(exe)) {
        return exe;
      }
    } catch (err) {
      // registry key or value missing
    }
  }
  return null;
}

function findBattleNetClientPath() {
  return (
    queryRunningClientPath() ||
    COMMON_CLIENT_PATHS.find(fileExists) ||
    queryRegistryClientPath() ||
    null
  );
}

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
  const clientPath = findBattleNetClientPath();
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
    const launchCommand = battleNetLaunchCommand(product.product_id, gamePath, clientPath);

    games.push({
      id: 'battlenet-' + product.product_id,
      title: product.name || product.product_id,
      platform: 'battlenet',
      kind: 'game',
      size,
      path: gamePath,
      pathExists: gamePath ? dirExists(gamePath) : false,
      launchUri,
      launchCommand,
      launchClient: clientPath || '',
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
