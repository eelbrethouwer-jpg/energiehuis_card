# Controle voor de Energy Agent

Gebruik de bestaande Node 20+ runtime. Kopieer config.example.json naar een
privéconfiguratie en vul de echte Home Assistant-entiteiten in. Geef HA_TOKEN
via de procesomgeving mee. Zet tokens nooit in Git of in de configuratie.

```sh
node agent/doctor.cjs /pad/naar/config.json
node agent/run.cjs once /pad/naar/config.json
```

De eerste opdracht doet uitsluitend GET /api/states. Het rapport bevat
bron-ID's, eenheden en tijdstempels en geen meetwaarden of token. Deel het
rapport alleen als de entiteitsnamen gedeeld mogen worden. Exitcode 0 betekent
dat de vier kernbronnen (net, solar, charger, price) leesbaar en actueel zijn
met een verwachte eenheid. Exitcode 2 betekent dat minstens één kernbron
controle vraagt. Exitcode 1 betekent een configuratie- of verbindingsfout.
Optionele bronnen worden afzonderlijk getoond. Een oude tijdstempel kan bij
een stabiele sensor horen. Controleer dit in HA voordat je een conclusie trekt.

De tweede opdracht voert één bestaande analyse uit en schrijft het lokale
agentgeheugen. Gebruik een privépad voor stateFile. De agent heeft geen
apparaatbediening. De HA-token zelf kan ruimere rechten hebben dan deze
leesclient gebruikt. Beperk toegang tot het token en gebruik waar mogelijk
een afgeschermde omgeving. Controleer na de eenmalige analyse de uitkomst
voordat je de achtergrondservice start.

Deze controle bewijst geen werking van de HA-app, recorderhistorie, Ingress
of fysieke apparaten. Controleer die afzonderlijk op de eigen HA-host.
