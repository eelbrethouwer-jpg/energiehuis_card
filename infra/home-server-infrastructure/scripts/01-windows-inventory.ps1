<#
.SYNOPSIS
  01 — Alleen-lezen inventarisatie en nulmeting van de ASUS (Windows 10 + VMware) voor de Proxmox-migratie.
.DESCRIPTION
  Wijzigt niets, installeert niets, verstuurt niets. Gebruikt CIM/WMI met numerieke waarden (taalonafhankelijk).
  Schrijft een rapport naar -Uitvoer (standaard Documenten). LET OP: dit rapport bevat netwerkinstellingen (nodig voor terugval en
  herinstallatie) en USB-apparaten; DEEL HET NIET ZONDER HET TE CONTROLEREN. Draai als beheerder.
  Voorbeeld:  powershell -ExecutionPolicy Bypass -File .\01-windows-inventory.ps1 -BaselineMinuten 10
#>
[CmdletBinding()]
param(
  [string]$Uitvoer = (Join-Path ([Environment]::GetFolderPath('MyDocuments')) ("hsi-windows-inventaris-{0:yyyyMMdd-HHmm}.txt" -f (Get-Date))),
  [ValidateRange(1,120)][int]$BaselineMinuten = 10,
  [string[]]$VmZoekmappen = @(),
  [string]$HomeAssistantNaamDeel = 'home'
)
$ErrorActionPreference = 'Continue'
$regels = New-Object System.Collections.Generic.List[string]
function Add-Regel([string]$t) { $regels.Add($t); Write-Host $t }
function Sectie([string]$t) { Add-Regel ""; Add-Regel "=== $t ===" }
function Veilig([string]$naam, [scriptblock]$blok) { try { & $blok } catch { Add-Regel ("  (niet te lezen: {0})" -f $naam) } }
function GB($b) { if ($null -eq $b) { return 0 }; [math]::Round([double]$b / 1GB, 1) }
$nogo = New-Object System.Collections.Generic.List[string]

Add-Regel ("Inventarisatie {0:yyyy-MM-dd HH:mm} - alleen lezen" -f (Get-Date))
Sectie 'Systeem'
Veilig 'os' {
  $os = Get-CimInstance Win32_OperatingSystem; $cs = Get-CimInstance Win32_ComputerSystem; $bios = Get-CimInstance Win32_BIOS
  Add-Regel ("Windows: {0} build {1} ({2})" -f $os.Caption, $os.BuildNumber, $os.OSArchitecture)
  Add-Regel ("Hardware: {0} {1}; BIOS {2} ({3})" -f $cs.Manufacturer, $cs.Model, $bios.SMBIOSBIOSVersion, $bios.ReleaseDate)
  $uefi = $false; try { $null = Confirm-SecureBootUEFI -ErrorAction Stop; $uefi = $true } catch { if ($_.Exception.Message -notmatch 'Cmdlet not supported|not supported|niet ondersteund') { $uefi = $true } }
  Add-Regel ("Opstartmodus: {0}" -f $(if ($uefi) { 'UEFI' } else { 'Legacy BIOS (of niet vast te stellen)' }))
  $tpm = Get-CimInstance -Namespace root\cimv2\security\microsofttpm -ClassName Win32_Tpm -ErrorAction SilentlyContinue
  Add-Regel ("TPM: {0}" -f $(if ($tpm) { 'aanwezig' } else { 'niet gedetecteerd' }))
}
Sectie 'Processor en virtualisatie (voor Proxmox/KVM)'
Veilig 'cpu' {
  $cpu = @(Get-CimInstance Win32_Processor)
  Add-Regel ("CPU: {0}; {1} cores / {2} threads" -f ($cpu | ForEach-Object { $_.Name.Trim() }) -join ' + ', ($cpu | Measure-Object NumberOfCores -Sum).Sum, ($cpu | Measure-Object NumberOfLogicalProcessors -Sum).Sum)
  $v = [bool]$cpu[0].VirtualizationFirmwareEnabled
  Add-Regel ("Virtualisatie in firmware aan: {0}; SLAT: {1}" -f $v, $cpu[0].SecondLevelAddressTranslationExtensions)
  if (-not $v) { $nogo.Add("Hardwarevirtualisatie staat UIT of is niet te lezen: zet VT-x/AMD-V aan in de BIOS (Proxmox-VM's hebben dit nodig)") }
}
Sectie 'Geheugen'
Veilig 'ram' {
  $os = Get-CimInstance Win32_OperatingSystem; $tot = $os.TotalVisibleMemorySize * 1KB
  Add-Regel ("RAM totaal: {0} GB; nu beschikbaar: {1} GB" -f (GB $tot), (GB ($os.FreePhysicalMemory * 1KB)))
  $mods = @(Get-CimInstance Win32_PhysicalMemory); $arr = @(Get-CimInstance Win32_PhysicalMemoryArray)
  foreach ($m in $mods) { Add-Regel ("  Module {0} GB {1} MHz" -f (GB $m.Capacity), $m.Speed) }
  Add-Regel ("  Sloten: {0} bezet van {1}; max. ondersteund {2} GB" -f $mods.Count, ($arr | Measure-Object MemoryDevices -Sum).Sum, [math]::Round((($arr | Measure-Object MaxCapacity -Sum).Sum) / 1MB))
  Add-Regel "  Proxmox zelf gebruikt circa 1-2 GB; reken daar bovenop de VM's (HA 2 GB + dev 4 GB + agent 2 GB = 8 GB)."
  if ((GB $tot) -lt 12) { $nogo.Add("RAM is minder dan ~12 GB: het voorgestelde plan (2+4+2 GB naast Proxmox) past niet comfortabel; zie docs/01-ARCHITECTUURREVIEW.md") }
}
Sectie 'Schijven (alleen lezen)'
Veilig 'disks' {
  Get-PhysicalDisk | ForEach-Object { Add-Regel ("Schijf {0}: {1}, {2} GB, bus {3}, mediatype {4}" -f $_.DeviceId, $_.FriendlyName, (GB $_.Size), $_.BusType, $_.MediaType) }
  Get-Disk | ForEach-Object { Add-Regel ("  Disk {0}: partitiestijl {1}; {2}" -f $_.Number, $_.PartitionStyle, $(if ($_.IsBoot) { 'BOOT/SYSTEEM (niet aanraken)' } else { 'geen bootschijf' })) }
  Get-Volume | Where-Object { $_.DriveLetter } | ForEach-Object { Add-Regel ("  Volume {0}: {1} GB, {2} GB vrij" -f $_.DriveLetter, (GB $_.Size), (GB $_.SizeRemaining)) }
  Add-Regel "  Advies: Proxmox op een APARTE SSD installeren; de huidige Windows-schijf fysiek loskoppelen tijdens de installatie."
}
Sectie 'Netwerk (nodig voor terugval en herinstallatie)'
Veilig 'net' {
  Get-NetAdapter | Where-Object Status -eq 'Up' | ForEach-Object { $a = $_; $ip = Get-NetIPConfiguration -InterfaceIndex $a.ifIndex
    Add-Regel ("Adapter {0}: {1}; IPv4 {2}; gateway {3}; DNS {4}" -f $a.Name, $a.LinkSpeed, ($ip.IPv4Address.IPAddress -join ','), ($ip.IPv4DefaultGateway.NextHop -join ','), ($ip.DnsServer.ServerAddresses -join ',')) }
  Add-Regel "  Leg ook vast: DHCP-reserveringen in de router en het IP-adres van Home Assistant, HomeHub en andere VM's."
}
Sectie 'USB-apparaten (Zigbee/Z-Wave-sticks voor passthrough)'
Veilig 'usb' { Get-PnpDevice -PresentOnly -Class USB, Ports -ErrorAction SilentlyContinue | Where-Object { $_.FriendlyName } | Select-Object -First 40 | ForEach-Object { Add-Regel ("  {0} [{1}]" -f $_.FriendlyName, $_.InstanceId) } }
Sectie 'VMware en virtuele machines'
$vms = New-Object System.Collections.ArrayList
Veilig 'vmware' {
  $exe = @('C:\Program Files (x86)\VMware\VMware Workstation\vmware.exe', 'C:\Program Files\VMware\VMware Workstation\vmware.exe') | Where-Object { Test-Path $_ } | Select-Object -First 1
  if ($exe) { Add-Regel ("VMware Workstation {0}" -f (Get-Item $exe).VersionInfo.ProductVersion) } else { Add-Regel 'VMware Workstation niet op de standaardlocatie gevonden.' }
  $wortels = @(Join-Path $env:USERPROFILE 'Documents\Virtual Machines') + $VmZoekmappen + @(Get-Volume | Where-Object { $_.DriveLetter -and $_.DriveType -eq 3 } | ForEach-Object { "$($_.DriveLetter):\" })
  $lopend = @(Get-CimInstance Win32_Process -Filter "Name='vmware-vmx.exe'" -ErrorAction SilentlyContinue | ForEach-Object { $_.CommandLine })
  $gezien = @{}
  foreach ($w in ($wortels | Where-Object { $_ -and (Test-Path $_) })) {
    Get-ChildItem -Path $w -Filter *.vmx -Recurse -Depth 4 -ErrorAction SilentlyContinue | Select-Object -First 60 | ForEach-Object {
      if ($gezien[$_.FullName]) { return }; $gezien[$_.FullName] = $true
      $t = Get-Content $_.FullName -ErrorAction SilentlyContinue
      $get = { param($k) $m = $t | Select-String -Pattern ("^\s*{0}\s*=\s*""?([^""]*)""?" -f [regex]::Escape($k)) | Select-Object -First 1; if ($m) { $m.Matches[0].Groups[1].Value } }
      $map = Split-Path $_.FullName; $size = (Get-ChildItem $map -Recurse -File -ErrorAction SilentlyContinue | Measure-Object Length -Sum).Sum
      $pad = $_.FullName.ToLower(); $draait = @($lopend | Where-Object { $_ -and $_.ToLower().Contains($pad) }).Count -gt 0
      [void]$vms.Add([pscustomobject]@{ Naam = (& $get 'displayName'); Vcpu = [int](& $get 'numvcpus'); RamMB = [int](& $get 'memsize'); Gast = (& $get 'guestOS'); Netwerk = (& $get 'ethernet0.connectionType'); Firmware = (& $get 'firmware'); GB = (GB $size); Draait = $draait; Map = $map })
    }
  }
  if ($vms.Count -eq 0) { Add-Regel 'Geen .vmx-bestanden gevonden (gebruik -VmZoekmappen).' }
  foreach ($v in $vms) { Add-Regel ("VM '{0}': {1} vCPU, {2} GB RAM, gast {3}, firmware {4}, netwerk {5}, {6} GB op schijf, {7}`n    map: {8}" -f $v.Naam, [math]::Max(1, $v.Vcpu), [math]::Round($v.RamMB / 1024, 1), $v.Gast, $(if ($v.Firmware) { $v.Firmware } else { 'bios' }), $v.Netwerk, $v.GB, $(if ($v.Draait) { 'DRAAIT' } else { 'uit' }), $v.Map) }
  $ha = @($vms | Where-Object { $_.Naam -match [regex]::Escape($HomeAssistantNaamDeel) })
  if ($ha.Count -ne 1) { Add-Regel ("LET OP: {0} VM('s) met '{1}' in de naam; controleer handmatig welke Home Assistant is." -f $ha.Count, $HomeAssistantNaamDeel) }
}
Sectie ("Nulmeting prestaties ({0} min)" -f $BaselineMinuten)
Veilig 'baseline' {
  $cpu = @(); $mem = @(); $dq = @(); $n = [math]::Max(1, [int]($BaselineMinuten * 60 / 15))
  Add-Regel ("Meet {0} keer elke 15 seconden; laat de VM's en applicaties NORMAAL draaien." -f $n)
  1..$n | ForEach-Object {
    $cpu += [double](Get-CimInstance Win32_PerfFormattedData_PerfOS_Processor -Filter "Name='_Total'").PercentProcessorTime
    $o = Get-CimInstance Win32_OperatingSystem; $mem += [double](100 * (1 - $o.FreePhysicalMemory / $o.TotalVisibleMemorySize))
    $d = Get-CimInstance Win32_PerfFormattedData_PerfDisk_PhysicalDisk -Filter "Name='_Total'" -ErrorAction SilentlyContinue; if ($d) { $dq += [double]$d.PercentDiskTime }
    Start-Sleep -Seconds 15
  }
  $f = { param($x, $p) $s = $x | Sort-Object; if ($s.Count) { $s[[math]::Min($s.Count - 1, [int]($s.Count * $p / 100))] } }
  Add-Regel ("CPU: gemiddeld {0:N0}%, p95 {1:N0}%, piek {2:N0}%" -f ($cpu | Measure-Object -Average).Average, (& $f $cpu 95), ($cpu | Measure-Object -Maximum).Maximum)
  Add-Regel ("RAM-gebruik: gemiddeld {0:N0}%, piek {1:N0}%" -f ($mem | Measure-Object -Average).Average, ($mem | Measure-Object -Maximum).Maximum)
  if ($dq.Count) { Add-Regel ("Schijf bezig: gemiddeld {0:N0}%, piek {1:N0}%" -f ($dq | Measure-Object -Average).Average, ($dq | Measure-Object -Maximum).Maximum) }
  Add-Regel "Dit is een momentopname van enkele minuten; de echte capaciteitsmeting volgt 14 dagen op Proxmox (scripts/11)."
}
Sectie 'Stroom en onderhoud'
Veilig 'power' {
  Add-Regel ("UPS/accu zichtbaar: {0}" -f $(if (Get-CimInstance Win32_Battery -ErrorAction SilentlyContinue) { 'ja' } else { 'nee (aanbevolen: UPS met nette afsluiting)' }))
  Add-Regel "Controleer in de BIOS: 'Restore on AC Power Loss' = Power On (voor automatisch starten na stroomuitval)."
}
Sectie 'GO / NO-GO voor de installatiefase'
if ($nogo.Count -eq 0) { Add-Regel 'Geen blokkerende bevindingen in deze inventarisatie (dit is nog GEEN akkoord: back-upcontrole volgt in 02).' } else { $nogo | ForEach-Object { Add-Regel ("NO-GO: " + $_) } }
$regels | Set-Content -Path $Uitvoer -Encoding UTF8
Write-Host "`nRapport opgeslagen: $Uitvoer (bevat netwerkgegevens; niet zonder controle delen)"
if ($nogo.Count -gt 0) { exit 2 } else { exit 0 }
