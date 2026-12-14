<#
.SYNOPSIS
  Alleen-lezen hardware-inventarisatie van de ASUS-server (Windows-host met VMware) voor Agent Platform en TestLab.
.DESCRIPTION
  Wijzigt niets, installeert niets, maakt geen netwerkverbinding en verstuurt niets. Gebruikt uitsluitend CIM/WMI-klassen
  en numerieke waarden (taalonafhankelijk, werkt ook op een Nederlandstalige Windows). Het rapport bevat GEEN computernaam,
  gebruikersnaam, IP- of MAC-adres en geen persoonlijke bestandspaden; VM-namen (displayName) wel: controleer het rapport
  voor je het deelt. Draai als beheerder voor de volledige uitkomst.
    powershell -ExecutionPolicy Bypass -File .\Inventarisatie-ASUS.ps1
  Parameters: -Uitvoer <bestand> (standaard in Documenten), -VmZoekmappen <paden> (extra mappen met .vmx-bestanden).
#>
[CmdletBinding()]
param(
  [string]$Uitvoer = (Join-Path ([Environment]::GetFolderPath('MyDocuments')) ("asus-inventarisatie-{0:yyyyMMdd-HHmm}.txt" -f (Get-Date))),
  [string[]]$VmZoekmappen = @()
)
$ErrorActionPreference = 'Continue'
$regels = New-Object System.Collections.Generic.List[string]
function Add-Regel([string]$t) { $regels.Add($t); Write-Host $t }
function Veilig([string]$naam, [scriptblock]$blok) { try { & $blok } catch { Add-Regel ("  (niet te lezen: {0})" -f $naam) } }
function GB($bytes) { if ($null -eq $bytes) { return 0 }; [math]::Round([double]$bytes / 1GB, 1) }

# Planeisen (schattingen uit docs/platform/HOSTINGVERGELIJKING.md); een VM heeft deze vCPU/RAM/schijf nodig.
$eisen = @{
  'Agent Platform' = @{ Min = @{ vcpu = 2; ram = 4; disk = 40 }; Aanbevolen = @{ vcpu = 4; ram = 8; disk = 100 } }
  'TestLab'        = @{ Min = @{ vcpu = 2; ram = 4; disk = 40 }; Aanbevolen = @{ vcpu = 4; ram = 8; disk = 100 } }
}
$hostReserveRamGB = 4   # geheugen dat de Windows-host zelf nodig houdt
$meting = [ordered]@{}

Add-Regel "=== Inventarisatie $(Get-Date -Format 'yyyy-MM-dd HH:mm') ==="
Add-Regel "Alleen lezen. Er is niets gewijzigd of verstuurd."

Veilig 'systeem' {
  $os = Get-CimInstance Win32_OperatingSystem; $cs = Get-CimInstance Win32_ComputerSystem
  Add-Regel "`n[Systeem]"
  Add-Regel ("  Hostbesturingssysteem: {0} (versie {1}, build {2}, {3})" -f $os.Caption, $os.Version, $os.BuildNumber, $os.OSArchitecture)
  Add-Regel ("  Model: {0} {1}" -f $cs.Manufacturer, $cs.Model)
  $up = (Get-Date) - $os.LastBootUpTime
  Add-Regel ("  In bedrijf sinds laatste herstart: {0:N0} dagen" -f $up.TotalDays)
  $proc = Get-CimInstance Win32_Processor | Select-Object -First 1
  Add-Regel ("  Virtualisatie ingeschakeld in firmware: {0}; SLAT: {1}; hypervisor actief in host (bijv. Hyper-V/VBS): {2}" -f $proc.VirtualizationFirmwareEnabled, $proc.SecondLevelAddressTranslationExtensions, $cs.HypervisorPresent)
  if ($cs.HypervisorPresent) { Add-Regel "  LET OP: een actieve Windows-hypervisor (Hyper-V/Core isolation) kan VMware vertragen; controleer dit." }
  $meting.virtualisatie = [bool]$proc.VirtualizationFirmwareEnabled
}

Veilig 'processor' {
  $cpu = @(Get-CimInstance Win32_Processor)
  $fysiek = ($cpu | Measure-Object NumberOfCores -Sum).Sum; $logisch = ($cpu | Measure-Object NumberOfLogicalProcessors -Sum).Sum
  Add-Regel "`n[Processor]"
  Add-Regel ("  Model: {0}" -f (($cpu | ForEach-Object { $_.Name.Trim() }) -join ' + '))
  Add-Regel ("  Fysieke cores: {0}; logische processors: {1}; sockets: {2}; klok: {3} MHz" -f $fysiek, $logisch, $cpu.Count, $cpu[0].MaxClockSpeed)
  # Werkelijke belasting: CIM-prestatieteller (taalonafhankelijk), 6 metingen over 10 seconden.
  $waarden = @()
  1..6 | ForEach-Object { $waarden += [double](Get-CimInstance Win32_PerfFormattedData_PerfOS_Processor -Filter "Name='_Total'").PercentProcessorTime; Start-Sleep -Seconds 2 }
  $gem = ($waarden | Measure-Object -Average).Average; $max = ($waarden | Measure-Object -Maximum).Maximum
  Add-Regel ("  Werkelijke CPU-belasting nu: gemiddeld {0:N0}%, piek {1:N0}% (momentopname; meet ook tijdens zware VM-belasting)" -f $gem, $max)
  $meting.logisch = [int]$logisch; $meting.cpuGem = $gem
}

Veilig 'geheugen' {
  $os = Get-CimInstance Win32_OperatingSystem
  $totaal = $os.TotalVisibleMemorySize * 1KB; $vrij = $os.FreePhysicalMemory * 1KB
  Add-Regel "`n[Geheugen]"
  Add-Regel ("  Totaal (zichtbaar): {0} GB; beschikbaar nu: {1} GB; in gebruik: {2}%" -f (GB $totaal), (GB $vrij), [math]::Round(100 * (1 - $vrij / $totaal)))
  $modules = @(Get-CimInstance Win32_PhysicalMemory)
  $array = @(Get-CimInstance Win32_PhysicalMemoryArray)
  $sloten = ($array | Measure-Object MemoryDevices -Sum).Sum
  $maxKB = ($array | Measure-Object MaxCapacity -Sum).Sum
  foreach ($m in $modules) { Add-Regel ("  Module: {0} GB, {1} MHz (type-code {2})" -f (GB $m.Capacity), $m.Speed, $m.SMBIOSMemoryType) }
  Add-Regel ("  Bezette sloten: {0} van {1}; vrije sloten: {2}; maximaal ondersteund: {3} GB" -f $modules.Count, $sloten, [math]::Max(0, $sloten - $modules.Count), [math]::Round($maxKB / 1MB))
  $meting.ramTotaal = GB $totaal
}

Veilig 'opslag' {
  Add-Regel "`n[Opslag]"
  $types = @{ 3 = 'HDD'; 4 = 'SSD'; 5 = 'SCM'; 0 = 'onbekend' }
  Get-PhysicalDisk | ForEach-Object {
    $t = $types[[int]$_.MediaType]; if (-not $t) { $t = 'onbekend' }
    Add-Regel ("  Fysieke schijf: {0}, {1} GB, bus {2}, gezondheid-code {3}" -f $t, (GB $_.Size), $_.BusType, $_.HealthStatus)
  }
  $vol = @(Get-Volume | Where-Object { $_.DriveLetter -and $_.DriveType -eq 3 })
  foreach ($v in $vol) { Add-Regel ("  Volume {0}: {1} GB totaal, {2} GB vrij" -f $v.DriveLetter, (GB $v.Size), (GB $v.SizeRemaining)) }
  $beste = $vol | Sort-Object SizeRemaining -Descending | Select-Object -First 1
  if ($beste) { $meting.vrijeSchijf = GB $beste.SizeRemaining; $meting.vrijeSchijfLetter = $beste.DriveLetter }
  Add-Regel "  Aanbeveling: VM's op een SSD en back-ups op een ANDERE fysieke schijf of NAS (niet op dezelfde schijf als de VM's)."
}

$vms = New-Object System.Collections.ArrayList   # ArrayList: wijzigingen blijven zichtbaar buiten het scriptblok
Veilig 'vmware' {
  Add-Regel "`n[VMware]"
  $exe = @('C:\Program Files (x86)\VMware\VMware Workstation\vmware.exe', 'C:\Program Files\VMware\VMware Workstation\vmware.exe') | Where-Object { Test-Path $_ } | Select-Object -First 1
  if ($exe) { Add-Regel ("  VMware Workstation versie: {0}" -f (Get-Item $exe).VersionInfo.ProductVersion) } else { Add-Regel "  VMware Workstation niet gevonden op de standaardlocatie (ESXi/Player/andere installatie?)." }
  foreach ($naam in 'VMAuthdService', 'VMwareHostd', 'VMUSBArbService') {
    $s = Get-CimInstance Win32_Service -Filter "Name='$naam'" -ErrorAction SilentlyContinue
    if ($s) { Add-Regel ("  Service {0}: status {1}, opstarttype {2}" -f $naam, $s.State, $s.StartMode) }
  }
  # VM's: .vmx-bestanden in gebruikelijke mappen; lopende VM's via de commandoregel van vmware-vmx (paden worden niet getoond).
  $wortels = @(Join-Path $env:USERPROFILE 'Documents\Virtual Machines'; (Get-Volume | Where-Object { $_.DriveLetter -and $_.DriveType -eq 3 } | ForEach-Object { "$($_.DriveLetter):\" })) + $VmZoekmappen
  $lopend = @(Get-CimInstance Win32_Process -Filter "Name='vmware-vmx.exe'" -ErrorAction SilentlyContinue | ForEach-Object { $_.CommandLine })
  $gezien = @{}
  foreach ($w in ($wortels | Where-Object { $_ -and (Test-Path $_) })) {
    Get-ChildItem -Path $w -Filter *.vmx -Recurse -Depth 3 -ErrorAction SilentlyContinue | Select-Object -First 40 | ForEach-Object {
      if ($gezien[$_.FullName]) { return }; $gezien[$_.FullName] = $true
      $tekst = Get-Content $_.FullName -ErrorAction SilentlyContinue
      $get = { param($k) $m = $tekst | Select-String -Pattern ("^\s*{0}\s*=\s*""?([^""]*)""?" -f [regex]::Escape($k)) | Select-Object -First 1; if ($m) { $m.Matches[0].Groups[1].Value } }
      $pad = $_.FullName.ToLower()
      $draait = @($lopend | Where-Object { $_ -and $_.ToLower().Contains($pad) }).Count -gt 0
      [void]$vms.Add([pscustomobject]@{
        Naam = (& $get 'displayName'); Vcpu = [int](& $get 'numvcpus'); RamMB = [int](& $get 'memsize'); Draait = $draait
        Autostart = ((& $get 'autostart') -as [string]); Gast = (& $get 'guestOS')
      })
    }
  }
  if (-not $vms) { Add-Regel "  Geen .vmx-bestanden gevonden (geen rechten of andere map: gebruik -VmZoekmappen)." }
  foreach ($v in $vms) {
    $vcpu = if ($v.Vcpu -gt 0) { $v.Vcpu } else { 1 }
    Add-Regel ("  VM '{0}': {1} vCPU, {2} GB RAM, gast {3}, status: {4}" -f $v.Naam, $vcpu, [math]::Round($v.RamMB / 1024, 1), $v.Gast, $(if ($v.Draait) { 'draait' } else { 'uit' }))
  }
  Add-Regel "  (Aantal gevonden VM's: $(@($vms).Count). Paden en gebruikersnamen zijn bewust niet opgenomen.)"
}

Veilig 'automatisch opstarten' {
  Add-Regel "`n[Veilig automatisch opstarten]"
  $s = Get-CimInstance Win32_Service -Filter "Name='VMAuthdService'" -ErrorAction SilentlyContinue
  Add-Regel ("  VMware Authorization Service automatisch: {0}" -f $(if ($s -and $s.StartMode -eq 'Auto') { 'ja' } else { 'nee of onbekend' }))
  Add-Regel "  Voor VM's die automatisch moeten starten (Home Assistant, Agent Platform): stel in VMware per VM 'Power on at host startup' / een geplande taak met vmrun in; test een herstart van de host."
  $bat = Get-CimInstance Win32_Battery -ErrorAction SilentlyContinue
  Add-Regel ("  UPS/accu zichtbaar voor Windows: {0}" -f $(if ($bat) { 'ja' } else { 'nee (aanbevolen: UPS met nette afsluiting van VM''s)' }))
  $plan = Get-CimInstance -Namespace root\cimv2\power -ClassName Win32_PowerPlan -ErrorAction SilentlyContinue | Where-Object IsActive
  if ($plan) { Add-Regel ("  Actief energieplan (GUID-eind): {0}" -f ($plan.InstanceID -replace '.*\{', '' -replace '\}', '')) }
  $reboot = Test-Path 'HKLM:\SOFTWARE\Microsoft\Windows\CurrentVersion\WindowsUpdate\Auto Update\RebootRequired'
  Add-Regel ("  Herstart in afwachting van Windows Update: {0} (ongeplande herstarts leggen alle VM's stil: plan updates)" -f $(if ($reboot) { 'ja' } else { 'nee' }))
}

# Beschikbare capaciteit voor Agent Platform en TestLab
Veilig 'capaciteit' {
  Add-Regel "`n[Beschikbare capaciteit voor nieuwe VM's]"
  $toegewezenRam = ($vms | Where-Object { $_.Draait -or $_.Autostart -eq 'TRUE' } | Measure-Object RamMB -Sum).Sum / 1024
  $toegewezenVcpu = ($vms | Where-Object { $_.Draait -or $_.Autostart -eq 'TRUE' } | Measure-Object Vcpu -Sum).Sum
  if (-not $toegewezenRam) { $toegewezenRam = 0 }; if (-not $toegewezenVcpu) { $toegewezenVcpu = 0 }
  $vrijRam = [math]::Round($meting.ramTotaal - $hostReserveRamGB - $toegewezenRam, 1)
  $vrijVcpu = [math]::Max(0, $meting.logisch - $toegewezenVcpu)
  Add-Regel ("  RAM: totaal {0} GB - host {1} GB - bestaande actieve/auto-startende VM's {2} GB = {3} GB beschikbaar" -f $meting.ramTotaal, $hostReserveRamGB, [math]::Round($toegewezenRam, 1), $vrijRam)
  Add-Regel ("  vCPU: {0} logische processors - {1} toegewezen aan actieve/auto-startende VM's = {2} vrij (lichte overcommit is bij een lage belasting acceptabel)" -f $meting.logisch, $toegewezenVcpu, $vrijVcpu)
  Add-Regel ("  Grootste vrije volume: {0} GB (letter {1})" -f $meting.vrijeSchijf, $meting.vrijeSchijfLetter)
  $oordeel = {
    param($eis, $ram, $cpu, $disk)
    if ($ram -ge $eis.ram -and $cpu -ge $eis.vcpu -and $disk -ge $eis.disk) { 'ja' } else { 'nee' }
  }
  # Eerst één VM, dan Platform + TestLab samen.
  foreach ($naam in 'Agent Platform', 'TestLab') {
    $min = & $oordeel $eisen[$naam].Min $vrijRam $vrijVcpu $meting.vrijeSchijf
    $aanb = & $oordeel $eisen[$naam].Aanbevolen $vrijRam $vrijVcpu $meting.vrijeSchijf
    Add-Regel ("  {0}: minimale eisen ({1} vCPU/{2} GB/{3} GB schijf) haalbaar: {4}; aanbevolen ({5} vCPU/{6} GB/{7} GB): {8}" -f $naam, $eisen[$naam].Min.vcpu, $eisen[$naam].Min.ram, $eisen[$naam].Min.disk, $min, $eisen[$naam].Aanbevolen.vcpu, $eisen[$naam].Aanbevolen.ram, $eisen[$naam].Aanbevolen.disk, $aanb)
  }
  $samenMin = & $oordeel @{ vcpu = 4; ram = 8; disk = 80 } $vrijRam $vrijVcpu $meting.vrijeSchijf
  $samenAanb = & $oordeel @{ vcpu = 8; ram = 16; disk = 200 } $vrijRam $vrijVcpu $meting.vrijeSchijf
  Add-Regel ("  Platform + TestLab samen: minimaal haalbaar: {0}; aanbevolen haalbaar: {1}" -f $samenMin, $samenAanb)
  if ($meting.virtualisatie -eq $false) { Add-Regel "  BLOKKEREND: hardwarevirtualisatie staat uit in de firmware." }
  Add-Regel "  Dit is een momentopname met schattingen; de TestLab-VM hoort op aparte of strak geïsoleerde virtuele netwerken te draaien."
}

$regels | Set-Content -Path $Uitvoer -Encoding UTF8
Write-Host "`nRapport opgeslagen (controleer het voor je het deelt): $Uitvoer"
