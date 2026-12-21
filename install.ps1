# pulse installer (Windows). Downloads the latest release, checks it against
# the release's checksums, and installs it to %LOCALAPPDATA%\Programs\pulse.
# $env:PULSE_VERSION = "v0.1.0" (or "0.1.0") installs that release instead of the latest.
$ErrorActionPreference = "Stop"

$repo = "walktalkmeditate/pulse"
$bin = "pulse"

$arch = switch ($env:PROCESSOR_ARCHITECTURE) {
    "AMD64" { "x86_64" }
    default { throw "pulse: there's no prebuilt binary for '$($env:PROCESSOR_ARCHITECTURE)' Windows yet; install it with: cargo install --locked pilgrim-pulse" }
}
$target = "$arch-pc-windows-msvc"

if ($env:PULSE_VERSION) {
    $tag = "v" + ($env:PULSE_VERSION -replace '^v', '')
} else {
    $headers = @{}
    if ($env:GITHUB_TOKEN) { $headers["Authorization"] = "Bearer $($env:GITHUB_TOKEN)" }
    $release = Invoke-RestMethod -Headers $headers -Uri "https://api.github.com/repos/$repo/releases/latest"
    $tag = $release.tag_name
    if (-not $tag) { throw "pulse: could not find the latest release (GitHub rate limit? set GITHUB_TOKEN)" }
}

$base = "https://github.com/$repo/releases/download/$tag"
$archive = "$bin-$target.zip"
$tmp = New-Item -ItemType Directory -Path (Join-Path $env:TEMP ([System.Guid]::NewGuid()))

try {
    Invoke-WebRequest -Uri "$base/$archive" -OutFile (Join-Path $tmp $archive)
    Invoke-WebRequest -Uri "$base/checksums.txt" -OutFile (Join-Path $tmp "checksums.txt")

    $expected = (Get-Content (Join-Path $tmp "checksums.txt") |
        Where-Object { $_ -match [Regex]::Escape($archive) + '$' } |
        ForEach-Object { ($_ -split '\s+')[0] }) | Select-Object -First 1
    $actual = (Get-FileHash -Algorithm SHA256 (Join-Path $tmp $archive)).Hash.ToLower()
    if (-not $expected -or $expected.ToLower() -ne $actual) {
        throw "pulse: the download doesn't match its checksum; nothing was installed"
    }

    Expand-Archive -Path (Join-Path $tmp $archive) -DestinationPath $tmp -Force
    $dest = Join-Path $env:LOCALAPPDATA "Programs\pulse"
    New-Item -ItemType Directory -Force -Path $dest | Out-Null
    Copy-Item -Force (Join-Path $tmp "$bin-$target\$bin.exe") (Join-Path $dest "$bin.exe")

    Write-Host "Installed $bin $tag to $dest\$bin.exe"
    if ($env:PATH -notlike "*$dest*") {
        Write-Host "Add $dest to your PATH to run '$bin'."
    }
}
finally {
    Remove-Item -Recurse -Force $tmp
}
