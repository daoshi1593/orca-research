$ErrorActionPreference='Stop'
$root=Split-Path -Parent $PSScriptRoot
$state=Get-Content -Raw -Encoding UTF8 -LiteralPath "$root\active.json"|ConvertFrom-Json
$runtime=Get-Content -Raw -Encoding UTF8 -LiteralPath "$PSScriptRoot\runtime.json"|ConvertFrom-Json
$shell=New-Object -ComObject WScript.Shell
function New-ResearchLink($Name,$Target,$Arguments){
  $link=$shell.CreateShortcut((Join-Path $root ($Name+'.lnk')))
  $link.TargetPath=$Target
  $link.Arguments=$Arguments
  $link.WorkingDirectory=$root
  $link.IconLocation=$state.current+',0'
  $link.Save()
}
$ps="$env:SystemRoot\System32\WindowsPowerShell\v1.0\powershell.exe"
$launch='-NoProfile -NonInteractive -WindowStyle Hidden -File "'+$PSScriptRoot+'\Launch.ps1"'
New-ResearchLink 'Orca Research' $ps $launch
New-ResearchLink 'Rollback Orca Research' $ps ($launch+' -Rollback')
New-ResearchLink 'Update Orca Research' $runtime.node ('"'+$PSScriptRoot+'\update.cjs" --console')
