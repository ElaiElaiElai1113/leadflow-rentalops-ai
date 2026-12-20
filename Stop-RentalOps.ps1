# Only stop this checkout's running preview, model and database.
$ErrorActionPreference = 'Stop'
$python = Join-Path $PSScriptRoot '.venv/Scripts/python.exe'
$llama = Join-Path $PSScriptRoot '.local/llama/llama-server.exe'
$cluster = Join-Path $PSScriptRoot '.local/pg'
$ctl = Join-Path $PSScriptRoot 'node_modules/@embedded-postgres/windows-x64/native/bin/pg_ctl.exe'
$processes = Get-CimInstance Win32_Process -Filter "Name = 'python.exe' OR Name = 'llama-server.exe'"
$launchers = $processes | Where-Object { $_.ExecutablePath -eq $python -and $_.CommandLine -match ' start\.py$' }
foreach ($launcher in $launchers) {
    $servers = $processes | Where-Object { $_.ParentProcessId -eq $launcher.ProcessId -and $_.CommandLine -eq $launcher.CommandLine }
    foreach ($server in $servers) {
        Stop-Process -Id $server.ProcessId
    }
}
foreach ($model in ($processes | Where-Object { $_.ExecutablePath -eq $llama })) {
    Stop-Process -Id $model.ProcessId -ErrorAction SilentlyContinue
}
if (Test-Path -LiteralPath (Join-Path $cluster 'postmaster.pid')) {
    & $ctl -D $cluster stop
    if ($LASTEXITCODE) { throw 'Could not stop the RentalOps database' }
}
