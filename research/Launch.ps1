param([switch]$Rollback,[switch]$Inspect)
$ErrorActionPreference='Stop'
$root=Split-Path -Parent $PSScriptRoot
$profileDir=Join-Path $root 'Research'
$pointer=Join-Path $root 'active.json'
function Test-ResearchPath([string]$Path){
  $resolved=[IO.Path]::GetFullPath($Path)
  if(!$resolved.StartsWith($root+'\',[StringComparison]::OrdinalIgnoreCase) -or
    !$resolved.EndsWith('\App\Orca.exe',[StringComparison]::OrdinalIgnoreCase) -or
    !(Test-Path -LiteralPath $resolved -PathType Leaf)){throw "Invalid research build: $Path"}
}
function Save-ResearchJson($File,$Object){
  $temp=$File+'.'+$PID
  [IO.File]::WriteAllText($temp,($Object|ConvertTo-Json),[Text.UTF8Encoding]::new($false))
  if(Test-Path -LiteralPath $File){[IO.File]::Replace($temp,$File,$File+'.bak')}else{[IO.File]::Move($temp,$File)}
}
function Get-ResearchProcess {
  Get-CimInstance Win32_Process -Filter "Name='Orca.exe'" | Where-Object {
    $_.ExecutablePath -like "$root\*" -and $_.CommandLine -notmatch '--type=' -and
    $_.CommandLine -like "*--user-data-dir=*$profileDir*"
  } | Select-Object -First 1
}
$mutex = [Threading.Mutex]::new($false,'Local\OrcaResearchLaunch')
if(!$mutex.WaitOne(0)){exit}
try {
  $state=Get-Content -Raw -Encoding UTF8 -LiteralPath $pointer | ConvertFrom-Json
  $running=Get-ResearchProcess
  if($Rollback){
    if(!$state.previous){throw 'No previous version yet.'}
    if($running -or (Test-Path "$root\update.lock")){throw 'Exit Orca Research and finish updates before rollback.'}
    $state.current,$state.previous=$state.previous,$state.current
    $state.version,$state.previousVersion=$state.previousVersion,$state.version
    $state.commit,$state.previousCommit=$state.previousCommit,$state.commit
  }
  $target=if($running){$running.ExecutablePath}else{$state.current}
  Test-ResearchPath $target
  if($Inspect){Write-Output $target;return}
  if(!$running){
    $last=Join-Path $root 'launched.json'
    $old=if(Test-Path $last){(Get-Content -Raw -Encoding UTF8 $last|ConvertFrom-Json).current}else{''}
    if($old -ne $target -and (Test-Path $profileDir)){
      $dest=Join-Path $root ('backups\'+(Get-Date -Format 'yyyyMMdd-HHmmss-fff'))
      & "$env:SystemRoot\System32\robocopy.exe" $profileDir $dest /E /XJ /R:2 /W:1 /NFL /NDL /NJH /NJS /NP | Out-Null
      if($LASTEXITCODE -ge 8){throw 'Profile backup failed. The new version has not started.'}
    }
    if($Rollback){Save-ResearchJson $pointer $state}
  }
  $env:ORCA_RESEARCH_BUILD='1'
  $env:ORCA_USER_DATA_PATH=$profileDir
  $env:ORCA_BACKGROUND_LAUNCH=$null
  $launched=Start-Process -FilePath $target -WorkingDirectory (Split-Path $target) -ArgumentList ('"--user-data-dir='+$profileDir+'"') -PassThru
  if(!$running){
    if($launched.WaitForExit(4000) -and !(Get-ResearchProcess)){throw 'Startup failed. Use the rollback shortcut.'}
    Save-ResearchJson $last $state
    $statusFile=Join-Path $root 'status.json'
    if((Test-Path $statusFile) -and !(Test-Path "$root\update.lock")){
      $status=Get-Content -Raw -Encoding UTF8 $statusFile|ConvertFrom-Json
      if(!$status.busy -and ($Rollback -or $status.message.StartsWith($state.version+' '))){
        $status.message=''
        Save-ResearchJson $statusFile $status
      }
    }
  }
} catch {
  if($Inspect){throw}
  Add-Type -AssemblyName PresentationFramework
  [System.Windows.MessageBox]::Show($_.Exception.Message,'Orca Research') | Out-Null
  exit 1
} finally {
  $mutex.ReleaseMutex()
  $mutex.Dispose()
}
