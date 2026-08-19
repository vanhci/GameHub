$ErrorActionPreference = 'Stop'

$root = Split-Path -Parent $MyInvocation.MyCommand.Path
$coverDir = Join-Path $root 'cover'
New-Item -ItemType Directory -Force -Path $coverDir | Out-Null
Add-Type -AssemblyName System.Net.Http
Add-Type -AssemblyName System.Drawing

function Get-AcfValue {
    param([string]$Text, [string]$Name)

    $pattern = '"' + [regex]::Escape($Name) + '"\s+"([^"]*)"'
    if ($Text -match $pattern) {
        return $Matches[1]
    }
    return $null
}

function Copy-Cover {
    param([string]$Source, [string]$Slug)

    $out = Join-Path $coverDir ($Slug + '.jpg')
    Copy-Item -LiteralPath $Source -Destination $out -Force
    return 'cover/' + $Slug + '.jpg'
}

function Get-RemoteCover {
    param([string]$Url, [string]$OutPath, [int]$TimeoutMs = 15000, [switch]$Overwrite)

    if (-not $Overwrite -and (Test-Path -LiteralPath $OutPath)) {
        return $true
    }
    try {
        $client = New-Object System.Net.Http.HttpClient
        try {
            $client.Timeout = [TimeSpan]::FromMilliseconds($TimeoutMs)
            $response = $client.GetAsync($Url).GetAwaiter().GetResult()
            if (-not $response.IsSuccessStatusCode) {
                return $false
            }
            $bytes = $response.Content.ReadAsByteArrayAsync().GetAwaiter().GetResult()
            if ($bytes.Length -lt 1024) {
                return $false
            }
            [System.IO.File]::WriteAllBytes($OutPath, $bytes)
            return $true
        } finally {
            $client.Dispose()
        }
    } catch {
        return $false
    }
}

function Test-HdCover {
    param([string]$Path)

    if (-not (Test-Path -LiteralPath $Path)) {
        return $false
    }
    try {
        $img = [System.Drawing.Image]::FromFile($Path)
        try {
            return ($img.Width -ge 800 -and $img.Height -ge 1200)
        } finally {
            $img.Dispose()
        }
    } catch {
        return $false
    }
}

function Get-SteamCoverByAppId {
    param([string]$AppId, [string]$Slug)

    $out = Join-Path $coverDir ($Slug + '.jpg')
    $urls = @(
        'https://cdn.cloudflare.steamstatic.com/steam/apps/' + $AppId + '/library_600x900_2x.jpg',
        'https://cdn.cloudflare.steamstatic.com/steam/apps/' + $AppId + '/library_600x900.jpg'
    )
    foreach ($url in $urls) {
        if (Get-RemoteCover -Url $url -OutPath $out) {
            return 'cover/' + $Slug + '.jpg'
        }
    }
    return $null
}

function Get-SteamCommunityCapsule {
    param([string]$AppId, [string]$Slug)

    $out = Join-Path $coverDir ($Slug + '.jpg')
    if (Test-Path -LiteralPath $out) {
        return 'cover/' + $Slug + '.jpg'
    }

    try {
        $client = New-Object System.Net.Http.HttpClient
        try {
            $client.Timeout = [TimeSpan]::FromSeconds(15)
            $client.DefaultRequestHeaders.UserAgent.ParseAdd('Mozilla/5.0 GameHub')
            $html = $client.GetStringAsync('https://steamcommunity.com/app/' + $AppId + '/').GetAwaiter().GetResult()
            $match = [regex]::Match(
                $html,
                'https://shared\.(?:fastly|akamai)\.steamstatic\.com/store_item_assets/steam/apps/' +
                    $AppId + '/[^"'']+?/capsule_231x87\.jpg',
                [System.Text.RegularExpressions.RegexOptions]::IgnoreCase
            )
            if (-not $match.Success) {
                return $null
            }
            if (Get-RemoteCover -Url $match.Value -OutPath $out -Overwrite) {
                return 'cover/' + $Slug + '.jpg'
            }
        } finally {
            $client.Dispose()
        }
    } catch {
        return $null
    }
    return $null
}

function Get-CoverIcon {
    param([string]$ExePath, [string]$Slug)

    $out = Join-Path $coverDir ($Slug + '.png')
    if (Test-Path -LiteralPath $out) {
        return 'cover/' + $Slug + '.png'
    }
    if (-not $ExePath -or -not (Test-Path -LiteralPath $ExePath)) {
        return $null
    }

    try {
        Add-Type -AssemblyName System.Drawing
        $icon = [System.Drawing.Icon]::ExtractAssociatedIcon($ExePath)
        if ($null -eq $icon) {
            return $null
        }
        $bitmap = $icon.ToBitmap()
        try {
            $bitmap.Save($out, [System.Drawing.Imaging.ImageFormat]::Png)
        } finally {
            $bitmap.Dispose()
            $icon.Dispose()
        }
        return 'cover/' + $Slug + '.png'
    } catch {
        return $null
    }
}

function Get-BattleNetCover {
    param([string]$BoxArtUri, [string]$Slug)

    if (-not $BoxArtUri) {
        return $null
    }
    $out = Join-Path $coverDir ($Slug + '.webp')
    if (Get-RemoteCover -Url $BoxArtUri -OutPath $out) {
        return 'cover/' + $Slug + '.webp'
    }
    return $null
}

function Find-BattleNetClientPath {
    try {
        $processPath = Get-CimInstance Win32_Process -Filter "Name='Battle.net.exe'" -ErrorAction Stop |
            Select-Object -First 1 -ExpandProperty ExecutablePath
        if ($processPath -and (Test-Path -LiteralPath $processPath)) {
            return [string]$processPath
        }
    } catch {
        # fall through to common install paths
    }

    $candidates = @(
        'E:\Battle.net\Battle.net.exe',
        'C:\Program Files (x86)\Battle.net\Battle.net.exe',
        'C:\Program Files\Battle.net\Battle.net.exe'
    )
    foreach ($candidate in $candidates) {
        if (Test-Path -LiteralPath $candidate) {
            return $candidate
        }
    }

    foreach ($key in @(
        'HKLM:\SOFTWARE\WOW6432Node\Blizzard Entertainment\Battle.net',
        'HKLM:\SOFTWARE\Blizzard Entertainment\Battle.net',
        'HKCU:\SOFTWARE\Blizzard Entertainment\Battle.net'
    )) {
        try {
            $installPath = (Get-ItemProperty -LiteralPath $key -ErrorAction Stop).InstallPath
        } catch {
            $installPath = $null
        }
        if ($installPath) {
            $candidate = Join-Path $installPath 'Battle.net.exe'
            if (Test-Path -LiteralPath $candidate) {
                return $candidate
            }
        }
    }

    return $null
}

$battleNetLauncher = @{
    'hsb' = @{ Uid = 'hs_beta'; Exe = 'Hearthstone.exe' }
    'pro' = @{ Uid = 'prometheus'; Exe = '_retail_\Overwatch.exe' }
    'wow' = @{ Uid = 'wow'; Exe = '_retail_\WoW.exe' }
    'wow_classic' = @{ Uid = 'wow_classic'; Exe = '_classic_\WoWClassic.exe' }
}

function Write-BattleNetLauncher {
    param(
        [string]$ExecutablePath,
        [string]$ClientPath,
        [string]$Uid,
        [string]$Name
    )

    if (-not $Name) {
        $Name = $Uid
    }
    if (-not $Uid) {
        return $null
    }
    $name = 'launch_battlenet_' + ($Name -replace '[^a-zA-Z0-9]+', '_') + '.cmd'
    $out = Join-Path $root $name

    if ($ClientPath -and (Test-Path -LiteralPath $ClientPath)) {
        $escapedClient = $ClientPath.Replace("'", "''")
        $script = "`$client='$escapedClient'; if (-not (Get-Process -Name 'Battle.net' -ErrorAction SilentlyContinue)) { Start-Process -FilePath `$client | Out-Null; Start-Sleep -Seconds 5 }; & `$client '--exec=launch $Uid'"
        $content = '@echo off' + "`r`n" +
            'powershell -NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -Command "' + $script + '"' + "`r`n"
        [System.IO.File]::WriteAllText($out, $content, (New-Object System.Text.UTF8Encoding($false)))
        return $name
    }

    if ($ExecutablePath -and (Test-Path -LiteralPath $ExecutablePath)) {
        $escapedExe = $ExecutablePath.Replace('"', '""')
        $content = '@echo off' + "`r`n" +
            'start "" "' + $escapedExe + '" -launch -uid ' + $Uid + "`r`n"
        [System.IO.File]::WriteAllText($out, $content, (New-Object System.Text.UTF8Encoding($false)))
        return $name
    }

    return $null
}

$epicSlugByNamespace = @{
    '77f2b98e2cef40c8a7437518bf420e47' = 'cyberpunk-2077'
    'e97659b501af4e3981d5430dad170911' = 'hogwarts-legacy'
    '50118b7f954e450f8823df1614b24e80' = 'fall-guys'
    'f4a904fcef2447439c35c4e6457f3027' = 'death-stranding'
}

function Get-EpicCoverByNamespace {
    param([string]$Namespace, [string]$DisplayName, [string]$Slug)

    $out = Join-Path $coverDir ($Slug + '.jpg')
    if (Test-Path -LiteralPath $out) {
        if (Test-HdCover -Path $out) {
            return 'cover/' + $Slug + '.jpg'
        }
    }

    $candidateSlugs = [System.Collections.Generic.List[string]]::new()
    if ($Namespace -and $epicSlugByNamespace.ContainsKey($Namespace)) {
        $candidateSlugs.Add($epicSlugByNamespace[$Namespace])
    }
    $derived = ($DisplayName -replace '[^a-zA-Z0-9]+', '-').Trim('-').ToLowerInvariant()
    if ($derived -and -not $candidateSlugs.Contains($derived)) {
        $candidateSlugs.Add($derived)
    }

    foreach ($candidate in $candidateSlugs) {
        $apiUrl = 'https://store-content.ak.epicgames.com/api/zh-CN/content/products/' + $candidate
        $portraitUrl = $null
        try {
            $client = New-Object System.Net.Http.HttpClient
            try {
                $client.Timeout = [TimeSpan]::FromSeconds(12)
                $response = $client.GetAsync($apiUrl).GetAwaiter().GetResult()
                if ($response.IsSuccessStatusCode) {
                    $json = $response.Content.ReadAsStringAsync().GetAwaiter().GetResult()
                    $data = $json | ConvertFrom-Json
                    foreach ($page in @($data.pages)) {
                        if ($page.data.hero.portraitBackgroundImageUrl) {
                            $portraitUrl = [string]$page.data.hero.portraitBackgroundImageUrl
                            break
                        }
                    }
                    if (-not $portraitUrl) {
                        foreach ($page in @($data.pages)) {
                            $aboutImage = $page.data.about.image.src
                            if ($aboutImage -and $aboutImage -match 'portrait|1200x1600|900x1200') {
                                $portraitUrl = [string]$aboutImage
                                break
                            }
                        }
                    }
                }
            } finally {
                $client.Dispose()
            }
        } catch {
            $portraitUrl = $null
        }

        if ($portraitUrl -and (Get-RemoteCover -Url $portraitUrl -OutPath $out -Overwrite)) {
            return 'cover/' + $Slug + '.jpg'
        }
    }
    return $null
}

function Format-GameSize {
    param([int64]$Bytes)

    if ($Bytes -le 0) {
        return '未知'
    }
    if ($Bytes -ge 1099511627776) {
        return '{0:N2} TB' -f ($Bytes / 1099511627776)
    }
    if ($Bytes -ge 1073741824) {
        return '{0:N1} GB' -f ($Bytes / 1073741824)
    }
    if ($Bytes -ge 1048576) {
        return '{0:N0} MB' -f ($Bytes / 1048576)
    }
    return "$Bytes B"
}

function Format-GameTime {
    param([int64]$Timestamp)

    if ($Timestamp -le 0) {
        return '未记录'
    }
    return [DateTimeOffset]::FromUnixTimeSeconds($Timestamp).ToLocalTime().ToString('yyyy-MM-dd HH:mm')
}

function New-GameCardHtml {
    param($Game)

    $platformLabel = @{
        steam     = 'Steam'
        epic      = 'Epic'
        battlenet = '战网'
    }

    $titleText = [string]$Game.title
    if (-not $titleText) {
        $titleText = '未命名'
    }
    $pathText = [string]$Game.path
    $badgeText = $platformLabel[[string]$Game.platform]
    if (-not $badgeText) {
        $badgeText = [string]$Game.platform
    }

    $coverHtml = ''
    if ($Game.cover) {
        $coverSrc = [System.Net.WebUtility]::HtmlEncode([string]$Game.cover)
        $wideClass = ''
        if ($Game.coverWide) {
            $wideClass = ' cover-wide'
        }
        $coverHtml = '<img class="cover-image' + $wideClass + '" src="' + $coverSrc + '" alt="" loading="lazy">'
    } else {
        $initial = if ($titleText.Trim().Length -gt 0) { $titleText.Trim().Substring(0, 1) } else { '?' }
        $initial = [System.Net.WebUtility]::HtmlEncode($initial)
        $coverHtml = '<span class="cover-fallback ' + $Game.platform + '">' + $initial + '</span>'
    }

    $locationHref = '#'
    if ($pathText) {
        $locationHref = 'file:///' + [Uri]::EscapeUriString($pathText.Replace('\', '/'))
    }

    $sizeText = Format-GameSize -Bytes ([int64]$Game.size)
    $playedText = '最近 ' + (Format-GameTime -Timestamp ([int64]$Game.lastPlayed))
    $escapedTitle = [System.Net.WebUtility]::HtmlEncode($titleText)
    $escapedPath = [System.Net.WebUtility]::HtmlEncode($pathText)
    $escapedBadge = [System.Net.WebUtility]::HtmlEncode($badgeText)
    $escapedLaunch = [System.Net.WebUtility]::HtmlEncode([string]$Game.launchUri)
    $escapedLaunchScript = [System.Net.WebUtility]::HtmlEncode([string]$Game.launchScript)
    $escapedLocation = [System.Net.WebUtility]::HtmlEncode($locationHref)
    $escapedSize = [System.Net.WebUtility]::HtmlEncode($sizeText)
    $escapedPlayed = [System.Net.WebUtility]::HtmlEncode($playedText)
    if (-not $escapedLaunchScript) {
        $escapedLaunchScript = '#'
    }

    return @"
<article class="card platform-$($Game.platform)">
  <div class="cover">
    $coverHtml
    <span class="badge">$escapedBadge</span>
  </div>
  <div class="card-body">
    <h2 class="card-title" title="$escapedTitle">$escapedTitle</h2>
    <p class="card-path" title="$escapedPath">$escapedPath</p>
    <div class="card-meta"><span>$escapedSize</span><span>$escapedPlayed</span></div>
    <div class="card-actions">
      <a class="btn btn-primary" href="$escapedLaunchScript">启动</a>
      <a class="btn btn-ghost" href="$escapedLocation">位置</a>
    </div>
  </div>
</article>
"@
}

$steamGames = @()
$steamInstall = $null
foreach ($key in @(
    'HKLM:\SOFTWARE\Valve\Steam',
    'HKLM:\SOFTWARE\WOW6432Node\Valve\Steam'
)) {
    try {
        $steamInstall = (Get-ItemProperty -LiteralPath $key -ErrorAction Stop).InstallPath
    } catch {
        $steamInstall = $null
    }
    if ($steamInstall) {
        break
    }
}

if (-not $steamInstall) {
    $steamInstall = 'C:\Program Files (x86)\Steam'
}

$libraryFolders = @()
$vdfPath = Join-Path $steamInstall 'steamapps\libraryfolders.vdf'
if (Test-Path -LiteralPath $vdfPath) {
    $vdfText = Get-Content -LiteralPath $vdfPath -Raw -Encoding UTF8
    foreach ($m in [regex]::Matches($vdfText, '"path"\s+"([^"]+)"')) {
        $folder = $m.Groups[1].Value.Replace('\\', '\')
        if ($folder) {
            $libraryFolders += $folder
        }
    }
}
if ($libraryFolders -notcontains $steamInstall) {
    $libraryFolders += $steamInstall
}

foreach ($lib in $libraryFolders) {
    $appsDir = Join-Path $lib 'steamapps'
    if (-not (Test-Path -LiteralPath $appsDir)) {
        continue
    }

    foreach ($acf in Get-ChildItem -LiteralPath $appsDir -Filter 'appmanifest_*.acf' -File -ErrorAction SilentlyContinue) {
        $text = Get-Content -LiteralPath $acf.FullName -Raw -Encoding UTF8
        $appid = Get-AcfValue -Text $text -Name 'appid'
        if (-not $appid) {
            continue
        }

        $name = Get-AcfValue -Text $text -Name 'name'
        $installDir = Get-AcfValue -Text $text -Name 'installdir'
        $sizeText = Get-AcfValue -Text $text -Name 'SizeOnDisk'
        $lastText = Get-AcfValue -Text $text -Name 'LastPlayed'

        $size = 0
        if ($sizeText -and $sizeText -match '^\d+$') {
            $size = [int64]$sizeText
        }
        $lastPlayed = 0
        if ($lastText -and $lastText -match '^\d+$') {
            $lastPlayed = [int64]$lastText
        }

        $slug = 'steam_' + $appid
        $cover = $null
        $candidates = @(
            (Join-Path $steamInstall ("appcache\librarycache\" + $appid + '\library_600x900_schinese.jpg')),
            (Join-Path $steamInstall ("appcache\librarycache\" + $appid + '\library_600x900.jpg')),
            (Join-Path $steamInstall ("appcache\librarycache\" + $appid + '\library_hero.jpg'))
        )
        foreach ($candidate in $candidates) {
            if (Test-Path -LiteralPath $candidate) {
                $cover = Copy-Cover -Source $candidate -Slug $slug
                break
            }
        }
        if (-not $cover) {
            $cover = Get-SteamCoverByAppId -AppId $appid -Slug $slug
        }
        $coverWide = $false
        if (-not $cover) {
            $cover = Get-SteamCommunityCapsule -AppId $appid -Slug $slug
            $coverWide = [bool]$cover
        }

        $kind = 'game'
        if ($name -match 'Redistributables|Steamworks Shared') {
            $kind = 'component'
        }

        $gamePath = Join-Path $appsDir (Join-Path 'common' $installDir)
        $steamGames += [PSCustomObject]@{
            id         = 'steam-' + $appid
            title      = $name
            platform   = 'steam'
            kind       = $kind
            size       = $size
            path       = $gamePath
            pathExists = (Test-Path -LiteralPath $gamePath)
            launchUri  = 'steam://rungameid/' + $appid
            lastPlayed = $lastPlayed
            cover      = $cover
            coverWide  = $coverWide
            note       = ''
        }
    }
}

$epicGames = @()
$epicManifestDir = 'C:\ProgramData\Epic\EpicGamesLauncher\Data\Manifests'
if (Test-Path -LiteralPath $epicManifestDir) {
    foreach ($itemFile in Get-ChildItem -LiteralPath $epicManifestDir -Filter '*.item' -File -ErrorAction SilentlyContinue) {
        try {
            $manifest = Get-Content -LiteralPath $itemFile.FullName -Raw -Encoding UTF8 | ConvertFrom-Json
        } catch {
            continue
        }

        if (-not $manifest.bIsApplication) {
            continue
        }
        if ($manifest.MainGameAppName) {
            continue
        }
        $categories = @($manifest.AppCategories)
        if ($categories -contains 'addons' -or $categories -contains 'digitalextras') {
            continue
        }

        $slug = 'epic_' + ($manifest.AppName -replace '[^a-zA-Z0-9]+', '_')
        $exePath = $null
        if ($manifest.InstallLocation -and $manifest.LaunchExecutable) {
            $exePath = Join-Path $manifest.InstallLocation $manifest.LaunchExecutable
        }
        $cover = Get-EpicCoverByNamespace -Namespace $manifest.CatalogNamespace -DisplayName $manifest.DisplayName -Slug $slug
        if (-not $cover) {
            $cover = Get-CoverIcon -ExePath $exePath -Slug $slug
        }

        $size = 0
        if ($manifest.InstallSize -match '^\d+$') {
            $size = [int64]$manifest.InstallSize
        }

        $launchUri = 'com.epicgames.launcher://apps/' + $manifest.CatalogNamespace +
            '%3A' + $manifest.CatalogItemId +
            '%3A' + $manifest.AppName +
            '?action=launch&silent=true'

        $epicGames += [PSCustomObject]@{
            id         = 'epic-' + $manifest.AppName
            title      = $manifest.DisplayName
            platform   = 'epic'
            kind       = 'game'
            size       = $size
            path       = $manifest.InstallLocation
            pathExists = if ($manifest.InstallLocation) {
                (Test-Path -LiteralPath $manifest.InstallLocation)
            } else {
                $false
            }
            launchUri  = $launchUri
            lastPlayed = 0
            cover      = $cover
            note       = $manifest.AppVersionString
        }
    }
}

$battleNetGames = @()
$aggregatePath = 'C:\ProgramData\Battle.net\Agent\aggregate.json'
if (Test-Path -LiteralPath $aggregatePath) {
    $aggregate = Get-Content -LiteralPath $aggregatePath -Raw -Encoding UTF8 | ConvertFrom-Json
    $battleNetClientPath = Find-BattleNetClientPath
    foreach ($product in @($aggregate.installed)) {
        if (-not $product.product_id) {
            continue
        }

        $slug = 'battlenet_' + ($product.product_id -replace '[^a-zA-Z0-9]+', '_')
        $iconPath = $null
        if ($product.icon_path) {
            $iconPath = ($product.icon_path -replace '/', '\')
        }
        $cover = Get-BattleNetCover -BoxArtUri $product.box_art_uri -Slug $slug
        if (-not $cover) {
            $cover = Get-CoverIcon -ExePath $iconPath -Slug $slug
        }

        $gamePath = $null
        if ($iconPath) {
            $gamePath = Split-Path -Parent $iconPath
        }

        $size = 0
        if ($gamePath -and (Test-Path -LiteralPath $gamePath)) {
            $sum = (Get-ChildItem -LiteralPath $gamePath -Recurse -File -Force -ErrorAction SilentlyContinue |
                Measure-Object -Property Length -Sum).Sum
            if ($sum) {
                $size = [int64]$sum
            }
        }

        $lastPlayed = 0
        if ($product.last_played_timestamp) {
            try {
                $lastPlayed = [int64]([double]$product.last_played_timestamp / 1000)
            } catch {
                $lastPlayed = 0
            }
        }

        $launchUri = $product.launch_uri
        if (-not $launchUri) {
            $launchUri = 'battlenet://game/' + $product.product_id
        }
        $launchCommand = ''
        $launchScript = $null
        $entry = $battleNetLauncher[$product.product_id]
        $launchUid = if ($entry) { $entry.Uid } else { $product.product_id }
        $gameExe = $null
        if ($entry -and $gamePath) {
            $candidateExe = Join-Path $gamePath $entry.Exe
            if (Test-Path -LiteralPath $candidateExe) {
                $gameExe = $candidateExe
            }
        }
        $launchScript = Write-BattleNetLauncher -ExecutablePath $gameExe -ClientPath $battleNetClientPath -Uid $launchUid -Name $product.product_id
        if ($battleNetClientPath) {
            $escapedClient = $battleNetClientPath.Replace("'", "''")
            $inner = "& '$escapedClient' '--exec=launch $launchUid'"
            $launchCommand = 'powershell.exe -NoProfile -NonInteractive -WindowStyle Hidden -Command "' + $inner + '"'
        } elseif ($gameExe) {
            $launchCommand = '"' + $gameExe + '" -launch -uid ' + $launchUid
        } else {
            $launchCommand = ''
        }

        $battleNetGames += [PSCustomObject]@{
            id         = 'battlenet-' + $product.product_id
            title      = $product.name
            platform   = 'battlenet'
            kind       = 'game'
            size       = $size
            path       = $gamePath
            pathExists = if ($gamePath) {
                (Test-Path -LiteralPath $gamePath)
            } else {
                $false
            }
            launchUri  = $launchUri
            launchCommand = $launchCommand
            launchScript = $launchScript
            lastPlayed = $lastPlayed
            cover      = $cover
            note       = $product.product_id
        }
    }
}

$allGames = @($steamGames + $epicGames + $battleNetGames | Where-Object { $_.kind -ne 'component' })

$platforms = foreach ($id in @('steam', 'epic', 'battlenet')) {
    $gamesForPlatform = @($allGames | Where-Object { $_.platform -eq $id })
    $sizeSum = ($gamesForPlatform | Measure-Object -Property size -Sum).Sum
    [PSCustomObject]@{
        id    = $id
        name  = switch ($id) {
            'steam'      { 'Steam' }
            'epic'       { 'Epic' }
            'battlenet'  { '战网' }
        }
        count = $gamesForPlatform.Count
        size  = if ($sizeSum) { [int64]$sizeSum } else { 0 }
    }
}

$data = @{
    generatedAt = (Get-Date).ToString('yyyy-MM-dd HH:mm:ss')
    platforms   = @($platforms)
    games       = $allGames
}

$visibleGames = @($allGames)
$sizeSum = ($visibleGames | Measure-Object -Property size -Sum).Sum
if ($null -eq $sizeSum) {
    $sizeSum = 0
}
$statCount = $visibleGames.Count
$statSize = Format-GameSize -Bytes ([int64]$sizeSum)
$statScan = $data.generatedAt.Substring(5)
$cardsHtml = ($visibleGames | ForEach-Object { New-GameCardHtml -Game $_ }) -join "`n"

$json = $data | ConvertTo-Json -Depth 6
$templatePath = Join-Path $root 'GameHub.template.html'
$outputPath = Join-Path $root 'GameHub.html'
$template = Get-Content -LiteralPath $templatePath -Raw -Encoding UTF8
$html = $template.Replace('/*__GAMES_JSON__*/', $json)
$html = $html.Replace('__STAT_COUNT__', [string]$statCount)
$html = $html.Replace('__STAT_SIZE__', $statSize)
$html = $html.Replace('__STAT_SCAN__', $statScan)
$html = $html.Replace('__GAMES_CARDS__', $cardsHtml)
[System.IO.File]::WriteAllText($outputPath, $html, (New-Object System.Text.UTF8Encoding($false)))

Write-Output ("scanned={0} games" -f $allGames.Count)
Write-Output ("output={0}" -f $outputPath)
