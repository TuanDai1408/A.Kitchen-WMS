<#
.SYNOPSIS
  Cài đặt Windows Task Scheduler tự động đồng bộ mục lục tài liệu OneDrive (10.HỒ SƠ PHÁP LÝ)
  lên A.Kitchen WMS (https://ops.akitchen.site/api/site-docs/sync) mỗi 30 phút (chạy ngầm, 100% miễn phí).

.EXAMPLE
  powershell -ExecutionPolicy Bypass -File .\tools\install_windows_sync_job.ps1 -AdminKey "akitchen_admin_secret_2026"
  powershell -ExecutionPolicy Bypass -File .\tools\install_windows_sync_job.ps1 -DocsRoot "C:\Users\daitt\OneDrive - Tan Long Group\A.Kitchen\10.HỒ SƠ PHÁP LÝ" -AdminKey "akitchen_admin_secret_2026"
#>

param(
  [string]$DocsRoot = "",
  [string]$AdminKey = "",
  [string]$ApiUrl = "https://ops.akitchen.site",
  [string]$WebBaseUrl = "https://tanlonggroup365-my.sharepoint.com/personal/daitt_sibafood_vn/Documents/A.Kitchen/10.H%E1%BB%92%20S%C6%A0%20PH%C3%81P%20L%C3%9D",
  [int]$IntervalMinutes = 30,
  [string]$TaskName = "AKitchen-OneDrive-Docs-Sync"
)

$ErrorActionPreference = "Stop"

$RepoRoot = (Resolve-Path (Join-Path $PSScriptRoot "..")).Path
$SyncScript = Join-Path $RepoRoot "tools\sync_onedrive_docs.mjs"

if (-not (Test-Path $SyncScript)) {
  throw "Khong tim thay script: $SyncScript"
}

# 1. Tim node.exe
$NodeCmd = Get-Command node -ErrorAction SilentlyContinue
if (-not $NodeCmd) {
  throw "Chua cai Node.js tren may Windows. Vui long cai Node.js LTS (https://nodejs.org) truoc."
}
$NodePath = $NodeCmd.Source
Write-Host "[OK] Node.js: $NodePath" -ForegroundColor Green

# 2. Doc ADMIN_KEY tu .env neu chua truyen qua tham so
if (-not $AdminKey) {
  $EnvFile = Join-Path $RepoRoot ".env"
  if (Test-Path $EnvFile) {
    Get-Content $EnvFile | ForEach-Object {
      if ($_ -match '^\s*ADMIN_KEY\s*=\s*(.+)\s*$') {
        $AdminKey = $Matches[1].Trim().Trim('"').Trim("'")
      }
    }
  }
}
if (-not $AdminKey) {
  throw "Thieu ADMIN_KEY. Hay truyen -AdminKey '<ADMIN_KEY>' hoac khai bao trong file .env."
}

# 3. Tu dong tim thu muc 10.HO SO PHAP LY neu chua truyen -DocsRoot
if (-not $DocsRoot) {
  $SearchRoots = @($env:OneDriveCommercial, $env:OneDrive, $env:OneDriveConsumer) | Where-Object { $_ -and (Test-Path $_) }
  $UserOneDrives = Get-ChildItem -Path $env:USERPROFILE -Directory -Filter "OneDrive*" -ErrorAction SilentlyContinue | Select-Object -ExpandProperty FullName
  $AllRoots = ($SearchRoots + $UserOneDrives) | Select-Object -Unique

  foreach ($r in $AllRoots) {
    $c1 = Join-Path $r "A.Kitchen\10.HỒ SƠ PHÁP LÝ"
    $c2 = Join-Path $r "10.HỒ SƠ PHÁP LÝ"
    if (Test-Path $c1) { $DocsRoot = $c1; break }
    if (Test-Path $c2) { $DocsRoot = $c2; break }
  }
}
if (-not $DocsRoot -or -not (Test-Path $DocsRoot)) {
  throw "Khong tu dong tim thay thu muc '10.HỒ SƠ PHÁP LÝ'. Hay truyen -DocsRoot '<duong dan day du>'."
}
Write-Host "[OK] OneDrive folder: $DocsRoot" -ForegroundColor Green

# 4. Chay dong bo thu lan dau ngay lap tuc
Write-Host "[1/2] Dang chay dong bo lan dau len $ApiUrl ..." -ForegroundColor Cyan
& $NodePath $SyncScript --root $DocsRoot --api $ApiUrl --key $AdminKey --web-base $WebBaseUrl
if ($LASTEXITCODE -ne 0) {
  throw "Dong bo lan dau that bai (ExitCode: $LASTEXITCODE). Vui long kiem tra lai mang hoac ADMIN_KEY."
}

# 5. Tao file runner .ps1 + .vbs (wscript.exe chay ngam tuyet doi, khong nhay cua so cmd/powershell)
$LocalSyncDir = Join-Path $env:LOCALAPPDATA "AKitchenSync"
New-Item -ItemType Directory -Force -Path $LocalSyncDir | Out-Null
$RunnerPs1 = Join-Path $LocalSyncDir "run_sync.ps1"
$RunnerVbs = Join-Path $LocalSyncDir "run_sync.vbs"
$LogFile = Join-Path $LocalSyncDir "sync.log"

$RunnerContent = @"
`$ErrorActionPreference = 'Continue'
`$ts = Get-Date -Format 'yyyy-MM-dd HH:mm:ss'
Add-Content -Path '$LogFile' -Value "=== [`$ts] Start Sync ==="
& '$NodePath' '$SyncScript' --root '$DocsRoot' --api '$ApiUrl' --key '$AdminKey' --web-base '$WebBaseUrl' *>> '$LogFile'
"@
Set-Content -Path $RunnerPs1 -Value $RunnerContent -Encoding UTF8

$VbsContent = @"
Set WshShell = CreateObject("WScript.Shell")
WshShell.Run "powershell.exe -NoProfile -WindowStyle Hidden -ExecutionPolicy Bypass -File ""$RunnerPs1""", 0, False
"@
Set-Content -Path $RunnerVbs -Value $VbsContent -Encoding ASCII

# 6. Dang ky Windows Scheduled Task (chay ngam moi $IntervalMinutes phut + khi dang nhap)
Write-Host "[2/2] Dang cai Windows Task Scheduler '$TaskName' (moi $IntervalMinutes phut)..." -ForegroundColor Cyan
$Action = New-ScheduledTaskAction -Execute "wscript.exe" -Argument "//B //Nologo `"$RunnerVbs`""
$TriggerRepeat = New-ScheduledTaskTrigger -Once -At (Get-Date).AddMinutes(1) -RepetitionInterval (New-TimeSpan -Minutes $IntervalMinutes)
$TriggerLogon = New-ScheduledTaskTrigger -AtLogOn -User $env:USERNAME
$Settings = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -StartWhenAvailable -ExecutionTimeLimit (New-TimeSpan -Minutes 10)

Register-ScheduledTask -TaskName $TaskName -Action $Action -Trigger @($TriggerRepeat, $TriggerLogon) -Settings $Settings -Description "Tu dong dong bo muc luc tai lieu OneDrive (10.HO SO PHAP LY) len A.Kitchen WMS" -Force | Out-Null

Write-Host ""
Write-Host "[HOAN TAT] Da cai xong job dong bo tu dong '$TaskName'!" -ForegroundColor Green
Write-Host "  - Tan suat : Moi $IntervalMinutes phut + tu dong khi mo may"
Write-Host "  - Log file : $LogFile"
Write-Host "  - Kiem tra : Mở Task Scheduler -> tìm '$TaskName'"
