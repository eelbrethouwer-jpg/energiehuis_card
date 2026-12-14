<#
.SYNOPSIS
  Alleen-lezen hardware-inventarisatie van de ASUS-server (Windows-host met VMware) voor het Agent Platform.
.DESCRIPTION
  Wijzigt niets, installeert niets, maakt geen netwerkverbinding en verstuurt niets. Schrijft een rapport naar een
  tekstbestand (standaard in je Documenten) dat je zelf kunt delen. Bevat computernaam, geen wachtwoorden of tokens;
  controleer het rapport voor je het deelt. Gebruik: PowerShell (liefst als beheerder voor VMware- en schijfinfo):
    powershell -ExecutionPolicy Bypass -File .\Inventarisatie-ASUS.ps1
#>
[CmdletBinding()]
param([string]$Uitvoer = (Join-Path ([Environment]::GetFolderPath('MyDocuments')) ("asus-inventarisatie-{0:yyyyMMdd-HHmm}.txt" -f (Get-Date))))
$ErrorActionPreference = 'Continue'
$regels = New-Object System.Collections.Generic.List[string]
function Add-Regel([string]$t) { $regels.Add($t); Write-Host $t }
function Veilig([scriptblock]$blok, [string]$naam) { try { & $blok } catch { Add-Regel ("  (niet te lezen: {0}: {1})" -f $naam, $_.Exception.Message) } }
function GB($bytes) { if ($null -eq $bytes) { return 'onbekend' }; [math]::Round($bytes / 1GB, 1) }

Add-Regel "=== Inventarisatie $(Get-Date -Format 'yyyy-MM-dd HH:mm') ==="
Add-Regel "Alleen lezen. Niets is gewijzigd."
Veilig {
  $os = Get-CimInstance Win32_OperatingSystem; $cs = Get-CimInstance Win32_ComputerSystem
  Add-Regel "`n[Systeem]"; Add-Regel ("  Windows: {0} (build {1}); opstarttijd: {2}" -f $os.Caption, $os.BuildNumber, $os.LastBootUpTime)
  Add-Regel ("  Model: {0} {1}" -f $cs.Manufacturer, $cs.Model)
  Add-Regel ("  Virtualisatie ingeschakeld in firmware: {0}" -f (Get-CimInstance Win32_Processor | Select-Object -First 1).VirtualizationFirmwareEnabled)
} 'systeem'
Veilig {
  $cpu = Get-CimInstance Win32_Processor
  Add-Regel "`n[Processor]"
  foreach ($c in $cpu) { Add-Regel ("  {0}: {1} kernen, {2} logische processors, {3} MHz" -f $c.Name.Trim(), $c.NumberOfCores, $c.NumberOfLogicalProcessors, $c.MaxClockSpeed) }
  $belasting = (Get-Counter '\Processor(_Total)\% Processor Time' -SampleInterval 2 -MaxSamples 5).CounterSamples | ForEach-Object CookedValue
  Add-Regel ("  CPU-belasting (5 metingen, 10 s): gemiddeld {0:N0}%, piek {1:N0}%" -f ($belasting | Measure-Object -Average).Average, ($belasting | Measure-Object -Maximum).Maximum)
} 'processor'
Veilig {
  $os = Get-CimInstance Win32_OperatingSystem
  $totaal = $os.TotalVisibleMemorySize * 1KB; $vrij = $os.FreePhysicalMemory * 1KB
  Add-Regel "`n[Geheugen]"; Add-Regel ("  Totaal: {0} GB; vrij nu: {1} GB; in gebruik: {2}%" -f (GB $totaal), (GB $vrij), [math]::Round(100 * (1 - $vrij / $totaal)))
  Get-CimInstance Win32_PhysicalMemory | ForEach-Object { Add-Regel ("  Module: {0} GB {1} MHz" -f (GB $_.Capacity), $_.Speed) }
} 'geheugen'
Veilig {
  Add-Regel "`n[Schijven en volumes]"
  Get-PhysicalDisk | ForEach-Object { Add-Regel ("  Fysiek: {0} - {1} - {2} GB - gezondheid: {3}" -f $_.FriendlyName, $_.MediaType, (GB $_.Size), $_.HealthStatus) }
  Get-Volume | Where-Object DriveLetter | ForEach-Object { Add-Regel ("  Volume {0}: {1} GB totaal, {2} GB vrij ({3})" -f $_.DriveLetter, (GB $_.Size), (GB $_.SizeRemaining), $_.FileSystemLabel) }
  Add-Regel "  Let op: SSD (geen HDD) is aanbevolen voor VM's; Unspecified/HDD betekent mogelijk trage VM's."
} 'schijven'
Veilig {
  Add-Regel "`n[VMware en virtuele machines]"
  $vm = Get-Process -ErrorAction SilentlyContinue | Where-Object { $_.ProcessName -match 'vmware-vmx|vmware' }
  if ($vm) { $vm | Group-Object ProcessName | ForEach-Object { Add-Regel ("  Proces {0}: {1}x, geheugen {2} GB" -f $_.Name, $_.Count, (GB (($_.Group | Measure-Object WorkingSet64 -Sum).Sum))) } } else { Add-Regel '  Geen draaiende VMware-processen gezien (VMs uit, of geen rechten).' }
  $prod = 'HKLM:\SOFTWARE\WOW6432Node\VMware, Inc.\VMware Workstation'
  if (Test-Path $prod) { Add-Regel ("  VMware Workstation versie: {0}" -f (Get-ItemProperty $prod).ProductVersion) }
  Get-ChildItem -Path $env:USERPROFILE, 'D:\', 'E:\' -Filter *.vmx -Recurse -Depth 3 -ErrorAction SilentlyContinue | Select-Object -First 20 | ForEach-Object { Add-Regel ("  VM-bestand: {0}" -f $_.FullName) }
  Add-Regel '  Controleer in VMware per VM: toegekende vCPU en RAM (de som mag het fysieke geheugen niet overschrijden).'
} 'vmware'
Veilig {
  Add-Regel "`n[Netwerk]"
  Get-NetAdapter | Where-Object Status -eq 'Up' | ForEach-Object { Add-Regel ("  {0}: {1} Mbit/s" -f $_.Name, ($_.LinkSpeed)) }
  Add-Regel ("  IPv4-adressen: {0}" -f ((Get-NetIPAddress -AddressFamily IPv4 -ErrorAction SilentlyContinue | Where-Object { $_.IPAddress -notmatch '^(127|169\.254)' } | ForEach-Object IPAddress) -join ', '))
} 'netwerk'
Veilig {
  Add-Regel "`n[Stroom en updates]"
  $bat = Get-CimInstance Win32_Battery -ErrorAction SilentlyContinue
  Add-Regel ("  Accu/UPS gedetecteerd: {0}" -f ($(if ($bat) { 'ja' } else { 'nee (aanbevolen: UPS of nette afsluiting)' })))
  Add-Regel ("  Windows Update-service: {0}" -f (Get-Service wuauserv).Status)
} 'stroom'

# Beoordeling tegen de eisen (schattingen uit docs/platform/HOSTINGVERGELIJKING.md)
Veilig {
  $os = Get-CimInstance Win32_OperatingSystem; $vrijRam = $os.FreePhysicalMemory * 1KB / 1GB
  $logisch = (Get-CimInstance Win32_Processor | Measure-Object NumberOfLogicalProcessors -Sum).Sum
  $vrijSchijf = (Get-Volume | Where-Object DriveLetter | Measure-Object SizeRemaining -Maximum).Maximum / 1GB
  Add-Regel "`n[Beoordeling (indicatief)]"
  $r = @(
    @('Vrij RAM nu', $vrijRam, 8, 16, 'GB'), @('Logische processors', $logisch, 4, 8, ''), @('Grootste vrije volume', $vrijSchijf, 80, 200, 'GB'))
  foreach ($x in $r) {
    $oordeel = if ($x[1] -ge $x[3]) { 'voldoet aan aanbevolen' } elseif ($x[1] -ge $x[2]) { 'voldoet aan minimaal' } else { 'ONVOLDOENDE voor minimaal' }
    Add-Regel ("  {0}: {1:N1} {4} -> minimaal {2}, aanbevolen {3}: {5}" -f $x[0], $x[1], $x[2], $x[3], $x[4], $oordeel)
  }
  Add-Regel '  Minimaal/aanbevolen = Platform-VM + TestLab-VM samen naast de Home Assistant-VM. Meet bij normale belasting; dit is een momentopname.'
} 'beoordeling'
$regels | Set-Content -Path $Uitvoer -Encoding UTF8
Write-Host "`nRapport opgeslagen: $Uitvoer"
