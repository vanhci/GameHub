const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

const FAIL_FILE = '.cover-failures.json';
const RETRY_AFTER_MS = 7 * 24 * 60 * 60 * 1000;

function fileExists(p) {
  try {
    return fs.existsSync(p) && fs.statSync(p).isFile();
  } catch (err) {
    return false;
  }
}

function dirExists(p) {
  try {
    return fs.existsSync(p) && fs.statSync(p).isDirectory();
  } catch (err) {
    return false;
  }
}

function readText(p) {
  return fs.readFileSync(p, 'utf8');
}

function readJson(p) {
  return JSON.parse(readText(p));
}

function getValue(text, name) {
  const match = text.match(new RegExp('"' + name + '"\\s+"([^"]*)"'));
  return match ? match[1] : null;
}

function copyCover(src, coverDir, slug) {
  if (!fileExists(src)) {
    return null;
  }
  const ext = path.extname(src) || '.jpg';
  const out = path.join(coverDir, slug + ext);
  try {
    fs.copyFileSync(src, out);
    return path.basename(out);
  } catch (err) {
    return null;
  }
}

function extractIconPng(exePath, outPath) {
  if (!fileExists(exePath)) {
    return false;
  }
  const escapedExe = exePath.replace(/'/g, "''");
  const escapedOut = outPath.replace(/'/g, "''");
  const script =
    "Add-Type -AssemblyName System.Drawing; " +
    "$i=[System.Drawing.Icon]::ExtractAssociatedIcon('" + escapedExe + "'); " +
    "if($i){$b=$i.ToBitmap(); try{$b.Save('" + escapedOut +
    "',[System.Drawing.Imaging.ImageFormat]::Png)} finally {$b.Dispose(); $i.Dispose()}}";
  try {
    execFileSync('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-Command', script], {
      stdio: 'ignore',
      timeout: 15000,
      windowsHide: true
    });
    return fileExists(outPath);
  } catch (err) {
    return false;
  }
}

function extractCoverFromExe(exePath, coverDir, slug) {
  const out = path.join(coverDir, slug + '.png');
  if (fileExists(out)) {
    return path.basename(out);
  }
  if (extractIconPng(exePath, out)) {
    return path.basename(out);
  }
  return null;
}

function loadCoverFailures(coverDir) {
  try {
    return JSON.parse(fs.readFileSync(path.join(coverDir, FAIL_FILE), 'utf8'));
  } catch (err) {
    return {};
  }
}

function saveCoverFailures(coverDir, failures) {
  try {
    fs.writeFileSync(path.join(coverDir, FAIL_FILE), JSON.stringify(failures, null, 2));
  } catch (err) {
    // failure cache is best-effort
  }
}

function shouldRetryCover(coverDir, slug) {
  const failures = loadCoverFailures(coverDir);
  const failedAt = failures[slug] || 0;
  return !failedAt || Date.now() - failedAt > RETRY_AFTER_MS;
}

function markCoverFailure(coverDir, slug) {
  const failures = loadCoverFailures(coverDir);
  failures[slug] = Date.now();
  saveCoverFailures(coverDir, failures);
}

function clearCoverFailure(coverDir, slug) {
  const failures = loadCoverFailures(coverDir);
  if (failures[slug]) {
    delete failures[slug];
    saveCoverFailures(coverDir, failures);
  }
}

async function downloadCover(url, outPath, timeoutMs = 15000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch(url, {
      signal: controller.signal,
      redirect: 'follow'
    });
    if (!response.ok) {
      return false;
    }
    const buffer = Buffer.from(await response.arrayBuffer());
    if (buffer.length < 1024) {
      return false;
    }
    fs.writeFileSync(outPath, buffer);
    return true;
  } catch (err) {
    return false;
  } finally {
    clearTimeout(timer);
  }
}

function totalDirSize(dir) {
  let sum = 0;
  try {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        sum += totalDirSize(full);
      } else if (entry.isFile()) {
        try {
          sum += fs.statSync(full).size;
        } catch (err) {
          // ignore unreadable files
        }
      }
    }
  } catch (err) {
    // ignore unreadable folders
  }
  return sum;
}

module.exports = {
  fileExists,
  dirExists,
  readText,
  readJson,
  getValue,
  copyCover,
  extractCoverFromExe,
  shouldRetryCover,
  markCoverFailure,
  clearCoverFailure,
  downloadCover,
  totalDirSize
};
