$ErrorActionPreference = 'Stop'

$psql = Get-ChildItem -Path 'C:\Program Files\PostgreSQL\*\bin\psql.exe' -ErrorAction SilentlyContinue |
  Sort-Object FullName -Descending |
  Select-Object -First 1 -ExpandProperty FullName

if (-not $psql) {
  throw 'Could not find psql.exe under C:\Program Files\PostgreSQL. Make sure Command Line Tools are installed.'
}

$securePassword = Read-Host 'Enter the PostgreSQL password you set during installation (input is hidden)' -AsSecureString
$passwordPointer = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($securePassword)
try {
  $password = [Runtime.InteropServices.Marshal]::PtrToStringBSTR($passwordPointer)
} finally {
  [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($passwordPointer)
}

$env:PGPASSWORD = $password
try {
  & $psql -h 127.0.0.1 -p 5433 -U postgres -d postgres -v ON_ERROR_STOP=1 -tAc 'SELECT 1' | Out-Null
  if ($LASTEXITCODE -ne 0) {
    throw 'PostgreSQL login failed. Check that the service is running on port 5433 and that the password is correct.'
  }

  $databaseExists = & $psql -h 127.0.0.1 -p 5433 -U postgres -d postgres -tAc "SELECT 1 FROM pg_database WHERE datname = 'careconnect'"
  if ($LASTEXITCODE -ne 0) { throw 'Could not check for the CareConnect database.' }

  if (-not $databaseExists) {
    & $psql -h 127.0.0.1 -p 5433 -U postgres -d postgres -v ON_ERROR_STOP=1 -c 'CREATE DATABASE careconnect'
    if ($LASTEXITCODE -ne 0) { throw 'Could not create the CareConnect database.' }
  }

  $projectRoot = Split-Path -Parent $PSScriptRoot
  $envPath = Join-Path $projectRoot '.env'
  $existing = if (Test-Path -LiteralPath $envPath) { Get-Content -LiteralPath $envPath -Raw } else { '' }
  $encodedPassword = [Uri]::EscapeDataString($password)
  $databaseUrl = "DATABASE_URL=postgresql://postgres:$encodedPassword@127.0.0.1:5433/careconnect"

  if ($existing -match '(?m)^DATABASE_URL=.*$') {
    $updated = [Regex]::Replace($existing, '(?m)^DATABASE_URL=.*$', [System.Text.RegularExpressions.MatchEvaluator]{ param($match) $databaseUrl })
  } else {
    $updated = $existing.TrimEnd() + "`n$databaseUrl`n"
  }
  Set-Content -LiteralPath $envPath -Value $updated -NoNewline -Encoding utf8

  Push-Location $projectRoot
  try {
    npm run db:migrate
    if ($LASTEXITCODE -ne 0) { throw 'Database migration did not complete.' }
  } finally {
    Pop-Location
  }

  Write-Host 'CareConnect is configured for PostgreSQL on port 5433, and the schema is applied.'
} finally {
  Remove-Item Env:PGPASSWORD -ErrorAction SilentlyContinue
  $password = $null
  $encodedPassword = $null
}
