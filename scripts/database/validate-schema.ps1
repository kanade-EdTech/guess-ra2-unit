param(
    [string]$MySqlHome = "D:\Tools\MySQL\Server8.0",
    [int]$Port = 33307,
    [switch]$IncludeRealRules
)

$ErrorActionPreference = "Stop"
$PSNativeCommandUseErrorActionPreference = $false
$mysqlBin = Join-Path $MySqlHome "bin\mysql.exe"
$mysqlAdminBin = Join-Path $MySqlHome "bin\mysqladmin.exe"
$mysqldBin = Join-Path $MySqlHome "bin\mysqld.exe"

foreach ($binary in @($mysqlBin, $mysqlAdminBin, $mysqldBin)) {
    if (-not (Test-Path -LiteralPath $binary)) {
        throw "Missing MySQL binary: $binary"
    }
}

$workspaceRoot = [IO.Path]::GetFullPath((Get-Location).Path)
$tempRoot = Join-Path $workspaceRoot ".tmp"
$testRoot = Join-Path $tempRoot ("mysql-schema-" + [Guid]::NewGuid().ToString("N"))
$dataDir = Join-Path $testRoot "data"
$errorLog = Join-Path $testRoot "mysql-error.log"
$process = $null

try {
    New-Item -ItemType Directory -Path $dataDir -Force | Out-Null

    & $mysqldBin `
        --no-defaults `
        --initialize-insecure `
        "--basedir=$MySqlHome" `
        "--datadir=$dataDir"

    if ($LASTEXITCODE -ne 0) {
        throw "mysqld --initialize-insecure failed with exit code $LASTEXITCODE"
    }

    $arguments = @(
        "--no-defaults",
        "--basedir=$MySqlHome",
        "--datadir=$dataDir",
        "--port=$Port",
        "--bind-address=127.0.0.1",
        "--mysqlx=OFF",
        "--skip-log-bin",
        "--pid-file=$testRoot\mysqld.pid",
        "--tmpdir=$testRoot",
        "--log-error=$errorLog"
    )

    $processInfo = [Diagnostics.ProcessStartInfo]::new()
    $processInfo.FileName = $mysqldBin
    $processInfo.WorkingDirectory = $testRoot
    $processInfo.UseShellExecute = $false
    $processInfo.CreateNoWindow = $true
    $processInfo.RedirectStandardError = $true
    $processInfo.Arguments = ($arguments | ForEach-Object {
        if ($_ -match '[\s"]') {
            '"' + ($_ -replace '"', '\"') + '"'
        } else {
            $_
        }
    }) -join ' '
    $process = [Diagnostics.Process]::new()
    $process.StartInfo = $processInfo
    if (-not $process.Start()) {
        throw "Failed to start temporary MySQL server"
    }

    $ready = $false
    for ($attempt = 0; $attempt -lt 60; $attempt += 1) {
        if ($process.HasExited) {
            $details = $process.StandardError.ReadToEnd()
            throw "Temporary MySQL server exited during startup.`n$details"
        }
        $previousErrorPreference = $ErrorActionPreference
        $ErrorActionPreference = "SilentlyContinue"
        & $mysqlAdminBin --no-defaults --connect-timeout=1 --protocol=TCP -h 127.0.0.1 -P $Port -u root ping 2>$null | Out-Null
        $pingExitCode = $LASTEXITCODE
        $ErrorActionPreference = $previousErrorPreference
        if ($pingExitCode -eq 0) {
            $ready = $true
            break
        }
        Start-Sleep -Milliseconds 500
    }

    if (-not $ready) {
        $details = if (Test-Path -LiteralPath $errorLog) {
            Get-Content -Raw -LiteralPath $errorLog
        } else {
            "No MySQL error log was produced."
        }
        throw "Temporary MySQL server did not become ready.`n$details"
    }

    foreach ($migration in @(
        "database/migrations/001_initial_schema.sql",
        "database/migrations/002_views.sql",
        "database/migrations/003_raw_ini_v2.sql",
        "database/migrations/004_candidates_and_curation.sql",
        "database/migrations/005_unit_evidence.sql",
        "database/migrations/006_content_releases.sql",
        "database/migrations/007_automated_review_ledger.sql"
    )) {
        $migrationSql = Get-Content -Raw -Encoding utf8 -LiteralPath $migration
        if ($migration -eq "database/migrations/007_automated_review_ledger.sql") {
            $migrationSql = "USE ``guess_ra2_unit``;`n" + $migrationSql
        }
        $migrationSql |
            & $mysqlBin --no-defaults --protocol=TCP -h 127.0.0.1 -P $Port -u root --default-character-set=utf8mb4
        if ($LASTEXITCODE -ne 0) {
            throw "Migration failed: $migration"
        }
    }

    Get-Content -Raw -Encoding utf8 -LiteralPath "database/seeds/001_discovered_sources.sql" |
        & $mysqlBin --no-defaults --protocol=TCP -h 127.0.0.1 -P $Port -u root --default-character-set=utf8mb4
    if ($LASTEXITCODE -ne 0) {
        throw "Seed failed: database/seeds/001_discovered_sources.sql"
    }

    $parsedFixturePath = Join-Path $testRoot "parsed-fixture.json"
    $rawImportPath = Join-Path $testRoot "import-fixture.sql"
    & node `
        "scripts/content/parse-westwood-ini.mjs" `
        --encoding utf-8 `
        --out $parsedFixturePath `
        "tests/fixtures/sample-rules.ini" | Out-Null
    if ($LASTEXITCODE -ne 0) {
        throw "Synthetic INI parsing failed"
    }
    & node `
        "scripts/content/raw-json-to-sql.mjs" `
        --input $parsedFixturePath `
        --out $rawImportPath `
        --version synthetic-schema-validation `
        --ruleset 1 | Out-Null
    if ($LASTEXITCODE -ne 0) {
        throw "Synthetic raw SQL generation failed"
    }
    Get-Content -Raw -Encoding utf8 -LiteralPath $rawImportPath |
        & $mysqlBin --no-defaults --protocol=TCP -h 127.0.0.1 -P $Port -u root --default-character-set=utf8mb4
    if ($LASTEXITCODE -ne 0) {
        throw "Synthetic raw INI import failed"
    }

    if ($IncludeRealRules) {
        foreach ($rulesPath in @("rules.ini", "rulesmd.ini")) {
            if (-not (Test-Path -LiteralPath $rulesPath)) {
                throw "Real-rules validation requested but file is missing: $rulesPath"
            }
        }

        $parsedRealPath = Join-Path $testRoot "parsed-real-rules.json"
        $realImportPath = Join-Path $testRoot "import-real-rules.sql"
        & node `
            "scripts/content/parse-westwood-ini.mjs" `
            --encoding windows-1252 `
            --out $parsedRealPath `
            "rules.ini" `
            "rulesmd.ini" | Out-Null
        if ($LASTEXITCODE -ne 0) {
            throw "Real INI parsing failed"
        }
        & node `
            "scripts/content/raw-json-to-sql.mjs" `
            --input $parsedRealPath `
            --out $realImportPath `
            --version real-rules-schema-validation `
            --ruleset 1 | Out-Null
        if ($LASTEXITCODE -ne 0) {
            throw "Real raw SQL generation failed"
        }

        # Execute twice: the second run must replace the same raw rows without changing counts.
        foreach ($attempt in 1..2) {
            Get-Content -Raw -Encoding utf8 -LiteralPath $realImportPath |
                & $mysqlBin --no-defaults --protocol=TCP -h 127.0.0.1 -P $Port -u root --default-character-set=utf8mb4
            if ($LASTEXITCODE -ne 0) {
                throw "Real raw INI import failed on idempotency attempt $attempt"
            }
        }
    }

    $summary = & $mysqlBin `
        --no-defaults `
        --protocol=TCP `
        -h 127.0.0.1 `
        -P $Port `
        -u root `
        --batch `
        --skip-column-names `
        -e "SELECT COUNT(*) FROM information_schema.tables WHERE table_schema='guess_ra2_unit' AND table_type='BASE TABLE'; SELECT COUNT(*) FROM information_schema.views WHERE table_schema='guess_ra2_unit'; SELECT GROUP_CONCAT(version ORDER BY version) FROM guess_ra2_unit.schema_migrations; SELECT CONCAT(COUNT(*), ':', SUM(import_status='rejected'), ':', SUM(import_status='parsed')) FROM guess_ra2_unit.source_files; SELECT CONCAT((SELECT COUNT(*) FROM guess_ra2_unit.raw_ini_sections), ':', (SELECT COUNT(*) FROM guess_ra2_unit.raw_ini_properties), ':', (SELECT COUNT(*) FROM guess_ra2_unit.raw_ini_lines), ':', (SELECT COUNT(*) FROM guess_ra2_unit.raw_ini_diagnostics)); SELECT COUNT(*) FROM guess_ra2_unit.units;"

    if ($LASTEXITCODE -ne 0) {
        throw "Schema verification query failed"
    }

    $lines = @($summary)
    $expectedSourceSummary = if ($IncludeRealRules) { "5:2:3" } else { "3:2:1" }
    $expectedRawSummary = if ($IncludeRealRules) { "2672:40865:54205:23" } else { "3:11:18:1" }

    if (
        $lines.Count -ne 6 `
        -or $lines[0] -ne "27" `
        -or $lines[1] -ne "6" `
        -or $lines[2] -ne "001,002,003,004,005,006,007" `
        -or $lines[3] -ne $expectedSourceSummary `
        -or $lines[4] -ne $expectedRawSummary `
        -or $lines[5] -ne "0"
    ) {
        throw "Unexpected schema summary: $($lines -join ', ')"
    }

    $contractResult = Get-Content -Raw -Encoding utf8 -LiteralPath "database/tests/001_release_model_contracts.sql" |
        & $mysqlBin `
            --no-defaults `
            --protocol=TCP `
            -h 127.0.0.1 `
            -P $Port `
            -u root `
            --database=guess_ra2_unit `
            --batch `
            --skip-column-names `
            --default-character-set=utf8mb4
    if ($LASTEXITCODE -ne 0) {
        throw "Release model contract test execution failed: $($contractResult -join ', ')"
    }
    if ((@($contractResult) | Select-Object -Last 1) -ne "RELEASE_MODEL_CONTRACTS_OK") {
        throw "Release model contract assertion failed: $($contractResult -join ', ')"
    }

    Get-Content -Raw -Encoding utf8 -LiteralPath "database/security/least_privilege_roles.sql" |
        & $mysqlBin --no-defaults --protocol=TCP -h 127.0.0.1 -P $Port -u root --default-character-set=utf8mb4
    if ($LASTEXITCODE -ne 0) {
        throw "Least-privilege role initialization failed"
    }

    $appRoleGrants = & $mysqlBin `
        --no-defaults `
        --protocol=TCP `
        -h 127.0.0.1 `
        -P $Port `
        -u root `
        --batch `
        --skip-column-names `
        -e "SHOW GRANTS FOR 'guess_ra2_app_role';"
    if ($LASTEXITCODE -ne 0) {
        throw "Role grant verification failed"
    }
    $joinedAppRoleGrants = $appRoleGrants -join "`n"
    if (
        $joinedAppRoleGrants -notmatch 'v_active_game_units' `
        -or $joinedAppRoleGrants -notmatch 'v_active_answer_pool' `
        -or $joinedAppRoleGrants -match 'raw_ini' `
        -or $joinedAppRoleGrants -match 'candidate_objects' `
        -or $joinedAppRoleGrants -match 'content_release_manifests'
    ) {
        throw "Unexpected app role grants: $joinedAppRoleGrants"
    }

    if ($IncludeRealRules) {
        Write-Output "MySQL schema/import/release contracts: OK (real rules imported twice idempotently; 2672 sections/40865 properties/54205 lines/23 diagnostics including fixture)"
    } else {
    Write-Output "MySQL schema/import/release contracts: OK (27 tables, 6 views, automated-review ledger, human-only approval, atomic publish/rollback and negative guards verified)"
    }
} finally {
    if ($process -and -not $process.HasExited) {
        & $mysqlAdminBin --no-defaults --protocol=TCP -h 127.0.0.1 -P $Port -u root shutdown 2>$null | Out-Null
        $process.WaitForExit(5000) | Out-Null
        if (-not $process.HasExited) {
            Stop-Process -Id $process.Id -Force
        }
    }

    if (Test-Path -LiteralPath $testRoot) {
        $resolvedTestRoot = [IO.Path]::GetFullPath($testRoot)
        $resolvedTempRoot = [IO.Path]::GetFullPath($tempRoot)
        if (-not $resolvedTestRoot.StartsWith($resolvedTempRoot, [StringComparison]::OrdinalIgnoreCase)) {
            throw "Refusing to remove non-temporary path: $resolvedTestRoot"
        }
        Remove-Item -LiteralPath $resolvedTestRoot -Recurse -Force
    }
}
