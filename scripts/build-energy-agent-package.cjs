'use strict';
// Bouwt de Debian-pakketten (energiehuis-energy-agent, energiehuis-ha-read-proxy), een ZIP, SHA256SUMS en een Git-bundel. Installeert NIETS.
//   node scripts/build-energy-agent-package.cjs <uitvoermap> [versie]
// Rechten: mappen 0755, programmabestanden 0644, scripts 0755 (alleen /usr/sbin en maintainerscripts), root:root via dpkg-deb --root-owner-group.
const fs=require('node:fs'),path=require('node:path'),cp=require('node:child_process'),crypto=require('node:crypto');
const root=path.resolve(__dirname,'..');
const out=path.resolve(process.argv[2]||'');if(!process.argv[2])throw Error('Gebruik: build-energy-agent-package.cjs <uitvoermap> [versie]');
const version=process.argv[3]||'0.3.0~rc1';
const commit=cp.execFileSync('git',['-C',root,'rev-parse','HEAD'],{encoding:'utf8'}).trim();
const dirty=cp.execFileSync('git',['-C',root,'status','--porcelain','--untracked-files=no'],{encoding:'utf8'}).trim();
if(dirty)throw Error('Werkmap is niet schoon: commit eerst (de pakketten verwijzen naar een exacte commit).');
fs.mkdirSync(out,{recursive:true});
const stage=fs.mkdtempSync(path.join(out,'.stage-'));
const put=(pkg,rel,content,mode=0o644)=>{const f=path.join(stage,pkg,rel);fs.mkdirSync(path.dirname(f),{recursive:true});fs.writeFileSync(f,content);fs.chmodSync(f,mode);};
const copy=(pkg,from,rel,mode=0o644)=>put(pkg,rel,fs.readFileSync(path.join(root,from)).toString('utf8').replace(/\r\n/g,'\n'),mode);
const list=dir=>fs.readdirSync(dir,{withFileTypes:true}).flatMap(e=>e.isDirectory()?list(path.join(dir,e.name)):e.name.endsWith('.cjs')?[path.join(dir,e.name)]:[]);
const HARD=`NoNewPrivileges=yes
ProtectSystem=strict
ProtectHome=yes
PrivateTmp=yes
PrivateDevices=yes
ProtectKernelTunables=yes
ProtectKernelModules=yes
ProtectKernelLogs=yes
ProtectControlGroups=yes
ProtectClock=yes
ProtectHostname=yes
ProcSubset=pid
RestrictSUIDSGID=yes
RestrictRealtime=yes
RestrictNamespaces=yes
LockPersonality=yes
CapabilityBoundingSet=
AmbientCapabilities=
SystemCallArchitectures=native
SystemCallFilter=@system-service
SystemCallFilter=~@privileged @resources
RestrictAddressFamilies=AF_INET AF_INET6 AF_UNIX
UMask=0077`;
// ---------- pakket 1: Energy Agent ----------
const A='agent-pkg',LIB='usr/lib/energiehuis-energy-agent';
const files=list(path.join(root,'agent')).map(f=>path.relative(path.join(root,'agent'),f)).filter(f=>!f.includes(path.sep)||/^(core|energy)[\\/]/.test(f)).sort();
for(const f of files)copy(A,path.join('agent',f),path.join(LIB,f));
const unit=(name,desc,cfg,stateDir,extra='')=>`[Unit]
Description=${desc}
Documentation=file:///usr/share/doc/energiehuis-energy-agent/README.md
ConditionPathExists=/etc/energiehuis-energy-agent/${cfg}
After=network.target
StartLimitIntervalSec=600
StartLimitBurst=5

[Service]
Type=simple
DynamicUser=yes
StateDirectory=${stateDir}
StateDirectoryMode=0700
WorkingDirectory=/var/lib/${stateDir}
ExecStart=/usr/bin/node /usr/lib/energiehuis-energy-agent/run.cjs start /etc/energiehuis-energy-agent/${cfg}
Restart=on-failure
RestartSec=10
KillSignal=SIGTERM
TimeoutStopSec=20
${extra}${HARD}
IPAddressDeny=any
IPAddressAllow=localhost
MemoryMax=192M
MemoryHigh=160M
CPUQuota=50%
TasksMax=64
LimitNOFILE=256
SyslogIdentifier=${stateDir}

[Install]
WantedBy=multi-user.target
`;
put(A,'lib/systemd/system/energiehuis-energy-agent.service',unit('fixture','Energiehuis Energy Agent (fixture/testdata)','fixture.json','energiehuis-energy-agent'));
put(A,'lib/systemd/system/energiehuis-energy-agent-live.service',unit('live','Energiehuis Energy Agent (LIVE, via leesproxy) — nooit automatisch gestart','live.json','energiehuis-energy-agent-live','LoadCredential=ha-token:/etc/energiehuis-energy-agent/credentials/live.token\n'));
put(A,'lib/systemd/system/energiehuis-energy-agent-health@.service',`[Unit]
Description=Healthcheck Energy Agent (poort %i)
[Service]
Type=oneshot
DynamicUser=yes
ExecStart=/usr/bin/node /usr/lib/energiehuis-energy-agent/healthcheck.cjs %i 300
${HARD}
IPAddressDeny=any
IPAddressAllow=localhost
MemoryMax=64M
`);
put(A,'lib/systemd/system/energiehuis-energy-agent-health@.timer',`[Unit]
Description=Healthcheck Energy Agent (poort %i) elke 5 minuten
[Timer]
OnBootSec=3min
OnUnitActiveSec=5min
[Install]
WantedBy=timers.target
`);
const cfgExample=(live)=>JSON.stringify({homeAssistantUrl:live?'http://PROXY-ADRES-INVULLEN:8766':'http://127.0.0.1:9',intervalMinutes:15,sensorMaxAgeMinutes:30,costSensorMaxAgeMinutes:360,statusPort:live?8766:8765,statusHost:'127.0.0.1',monthlyTargetEur:200,fixedMonthlyEur:0,fixedCostsIncludedInSensors:false,simulation:true,
  stateFile:live?'/var/lib/energiehuis-energy-agent-live/agent-state.json':'/var/lib/energiehuis-energy-agent/agent-state.json',allowInsecureHosts:live?['PROXY-ADRES-INVULLEN']:[],
  features:{analysis:true,chargingAdvice:false,ai:false,deviceControl:false},charging:{enabled:live,socMaxAgeMinutes:180,departureTime:'07:00',sessionKwh:[30,40],maxChargeKw:6.7,useObservedPower:true,batteryKwh:null,targetSoc:null,efficiency:0.9,exportValueEurKwh:null},
  entities:{net:'',solar:'',charger:'',price:'',house:'',practice:'',waterToday:'',gasToday:'',electricityCostToday:'',electricityCostMonth:'',electricityCostYear:'',gasCostMonth:'',cupraSoc:''}},null,2)+'\n';
put(A,'usr/share/doc/energiehuis-energy-agent/examples/fixture.json.example',cfgExample(false));
put(A,'usr/share/doc/energiehuis-energy-agent/examples/live.json.example',cfgExample(true));
put(A,'usr/sbin/energiehuis-energy-agent-backup',`#!/bin/bash
# Back-up van de agentstatus (historie) vóór een upgrade. Gebruik: energiehuis-energy-agent-backup [fixture|live] [--stop]
set -Eeuo pipefail; umask 077
inst="\${1:-fixture}"; stop=0; [ "\${2:-}" = "--stop" ] && stop=1
case "$inst" in fixture) name=energiehuis-energy-agent;; live) name=energiehuis-energy-agent-live;; *) echo "Onbekende instantie: $inst" >&2; exit 2;; esac
[ "$(id -u)" = 0 ] || { echo "Alleen als root (leest de 0700-statemap)." >&2; exit 2; }
src="/var/lib/private/$name"; [ -d "$src" ] || src="/var/lib/$name"; [ -d "$src" ] || { echo "Geen statemap voor $name." >&2; exit 2; }
dest=/var/backups/energiehuis-energy-agent; mkdir -p "$dest"; chmod 0700 "$dest"
[ "$stop" = 1 ] && systemctl stop "$name.service"
ts=$(date +%Y%m%d-%H%M%S); f="$dest/$name-$ts.tar"
tar --numeric-owner -C "$(dirname "$(readlink -f "$src")")" -cpf "$f" "$(basename "$(readlink -f "$src")")"
[ "$stop" = 1 ] && systemctl start "$name.service" || true
tar -tf "$f" >/dev/null; (cd "$dest" && sha256sum "$(basename "$f")" > "$(basename "$f").sha256" && sha256sum -c "$(basename "$f").sha256")
echo "Back-up klaar: $f"
`,0o755);
const ctl=(pkgName,extra='')=>`Package: ${pkgName}
Version: ${version}
Section: misc
Priority: optional
Architecture: all
Maintainer: Energiehuis (niet-ondertekende reviewkandidaat) <geen-adres@example.invalid>
${extra}`;
put(A,'DEBIAN/control',ctl('energiehuis-energy-agent',`Depends: nodejs (>= 20)
Recommends: systemd
Description: Energiehuis Energy Agent (alleen-lezen adviesagent)
 Reviewkandidaat ${commit}. Alleen adviserend: geen aansturing van laadpaal of Home Assistant.
 Installeert niets automatisch en start niets automatisch (ook niet na installatie of herstart).
`));
put(A,'DEBIAN/postinst','#!/bin/sh\nset -e\n# Bewust niets starten of inschakelen: de eigenaar beslist (zie /usr/share/doc/energiehuis-energy-agent/README.md).\nif [ -d /run/systemd/system ]; then systemctl daemon-reload || true; fi\nexit 0\n',0o755);
put(A,'DEBIAN/prerm','#!/bin/sh\nset -e\n# Stopt alleen de eigen services bij verwijderen/upgraden; de state blijft staan.\nif [ -d /run/systemd/system ] && [ "$1" = remove ]; then systemctl stop energiehuis-energy-agent.service energiehuis-energy-agent-live.service 2>/dev/null || true; fi\nexit 0\n',0o755);
put(A,'DEBIAN/postrm','#!/bin/sh\nset -e\nif [ -d /run/systemd/system ]; then systemctl daemon-reload || true; fi\n# Ook bij purge blijft de historie in /var/lib/(private/)energiehuis-energy-agent* bewaard; verwijderen is een bewuste handmatige stap.\nexit 0\n',0o755);
put(A,'usr/share/doc/energiehuis-energy-agent/copyright','Bron: eigen project van de eigenaar (energiehuis_card). Alle rechten voorbehouden door de eigenaar tenzij het project anders aangeeft.\n');
put(A,'usr/share/doc/energiehuis-energy-agent/README.md',fs.readFileSync(path.join(root,'docs/agents/energy/LIVE_INTEGRATIE.md'),'utf8'));
// ---------- pakket 2: leesproxy ----------
const P='proxy-pkg',PL='usr/lib/energiehuis-ha-read-proxy';
for(const f of ['ha-read-proxy.cjs','ws-lite.cjs','run-ha-read-proxy.cjs'])copy(P,path.join('platform/connectors',f),path.join(PL,f));
put(P,'lib/systemd/system/energiehuis-ha-read-proxy.service',`[Unit]
Description=Energiehuis Home Assistant-leesproxy (enige houder van het HA-token) — nooit automatisch gestart
ConditionPathExists=/etc/energiehuis-ha-read-proxy/proxy.json
ConditionPathExists=/etc/energiehuis-ha-read-proxy/ha-token
After=network-online.target
Wants=network-online.target
StartLimitIntervalSec=600
StartLimitBurst=5
[Service]
Type=simple
DynamicUser=yes
LoadCredential=ha-token:/etc/energiehuis-ha-read-proxy/ha-token
ExecStart=/usr/bin/node /usr/lib/energiehuis-ha-read-proxy/run-ha-read-proxy.cjs /etc/energiehuis-ha-read-proxy/proxy.json
Restart=on-failure
RestartSec=10
${HARD}
# Alleen Home Assistant en de luisteradressen: vul IPAddressAllow in via een drop-in (zie README); zonder drop-in kan de proxy HA niet bereiken (fail closed).
IPAddressDeny=any
IPAddressAllow=localhost
MemoryMax=128M
CPUQuota=25%
TasksMax=64
SyslogIdentifier=energiehuis-ha-read-proxy
[Install]
WantedBy=multi-user.target
`);
put(P,'usr/share/doc/energiehuis-ha-read-proxy/proxy.json.example',JSON.stringify({upstream:'https://HA-ADRES-INVULLEN:8123',listen:{host:'127.0.0.1',port:8766},clients:{energy:{tokenSha256:'<sha256 van het PROXY-token van de agent, 64 hex>',entities:['sensor.VUL_DE_BEVESTIGDE_ENTITEIT_IN'],attributes:[]}}},null,2)+'\n');
put(P,'usr/share/doc/energiehuis-ha-read-proxy/copyright','Bron: eigen project van de eigenaar (energiehuis_card).\n');
put(P,'DEBIAN/control',ctl('energiehuis-ha-read-proxy',`Depends: nodejs (>= 20)
Description: Home Assistant-leesproxy voor de Energy Agent
 Reviewkandidaat ${commit}. Alleen GET, expliciete entiteitenlijst, gefilterde attributen. Start niet automatisch.
`));
put(P,'DEBIAN/postinst','#!/bin/sh\nset -e\nif [ -d /run/systemd/system ]; then systemctl daemon-reload || true; fi\nexit 0\n',0o755);
put(P,'DEBIAN/prerm','#!/bin/sh\nset -e\nif [ -d /run/systemd/system ] && [ "$1" = remove ]; then systemctl stop energiehuis-ha-read-proxy.service 2>/dev/null || true; fi\nexit 0\n',0o755);
// Mappen 0755
for(const pkg of [A,P]){const walk=d=>{fs.chmodSync(d,0o755);for(const e of fs.readdirSync(d,{withFileTypes:true}))if(e.isDirectory())walk(path.join(d,e.name));};walk(path.join(stage,pkg));}
const debs=[];
for(const [pkg,name] of [[A,'energiehuis-energy-agent'],[P,'energiehuis-ha-read-proxy']]){
  const deb=path.join(out,`${name}_${version}_all.deb`);
  cp.execFileSync('dpkg-deb',['--root-owner-group','-Zxz','--build',path.join(stage,pkg),deb],{stdio:'inherit',env:{...process.env,SOURCE_DATE_EPOCH:'1765843200'}});debs.push(deb);
}
// ZIP (zelfde inhoud + documentatie)
const zipDir=path.join(stage,'zip',`energiehuis-energy-agent-${version}`);fs.mkdirSync(zipDir,{recursive:true});
for(const d of [A,P])fs.cpSync(path.join(stage,d),path.join(zipDir,d),{recursive:true});
for(const f of ['docs/agents/energy/LIVE_INTEGRATIE.md','docs/agents/energy/AI_ADVIES_WERKSTROOM_A.md'])fs.cpSync(path.join(root,f),path.join(zipDir,path.basename(f)));
const zip=path.join(out,`energiehuis-energy-agent-${version}.zip`);fs.rmSync(zip,{force:true});
cp.execFileSync('bash',['-c',`cd '${path.join(stage,'zip')}' && find . -exec touch -h -d @1765843200 {} + && find . -type f | LC_ALL=C sort | zip -X -q '${zip}' -@`]);
// Git-bundel
const bundle=path.join(out,`energiehuis_card-${commit.slice(0,7)}.bundle`);
cp.execFileSync('git',['-C',root,'bundle','create',bundle,'HEAD','--not','origin/main'],{stdio:'pipe'});
fs.rmSync(stage,{recursive:true,force:true});
const sums=[...debs,zip,bundle].map(f=>crypto.createHash('sha256').update(fs.readFileSync(f)).digest('hex')+'  '+path.basename(f)).join('\n')+'\n';
fs.writeFileSync(path.join(out,'SHA256SUMS'),sums);
console.log(`commit ${commit}\n`+sums);
