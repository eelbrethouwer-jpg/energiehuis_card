# Energiehuis v1.44.0 — Energy Agent advies en besparing

De zelfstandige, alleen lezende Energy Agent geeft nu advies over energiekosten en, wanneer een geldig laadscenario is geconfigureerd, laadplanning. De nieuwe **Agent**-tab toont de echte processtatus, heartbeat, meetgegevens, adviezen en een tijdlijn. Laadpaalbediening blijft uitgeschakeld; de agent kan een laadsessie niet starten of stoppen.

## Nieuw

- Advies bij een hoge gemeten stroomrekening ten opzichte van een persoonlijk, instelbaar maanddoel.
- Voorwaardelijk laadadvies bij een hoog dynamisch tarief en een simulatie van een volledige laadsessie wanneer prijs- en vermogensslots zijn ingesteld.
- Aparte aanduiding voor **gesimuleerde besparingskans** en **aangetoonde besparing**. Zonder gemeten uitkomst wordt geen gerealiseerde besparing geclaimd.
- Lokale alleen-lezen status-API op dezelfde computer; de interface meldt wanneer de agent niet bereikbaar is.
- Persistente, gededupliceerde adviezen. De kaart hoeft niet open te blijven voor de achtergrondanalyses.

## Installatie

Werk de HACS-kaart bij en herlaad de frontend. Start of herstart de aparte Node-runtime volgens [`agent/README.md`](agent/README.md) op dezelfde Windows-pc waar de kaart wordt bekeken. De HACS-update installeert of start de Node-runtime niet. Een al draaiend v1.43.0-proces gebruikt de nieuwe adviescode pas na herstart.

## Grenzen

- De statusserver is bewust alleen lokaal bereikbaar en heeft geen eigen authenticatie. Andere lokale processen kunnen de status lezen. Vanaf een iPhone of tablet op een ander apparaat toont de Agent-tab ‘Niet bereikbaar’. Een veilige server-side statusroute is vervolgwerk.
- Een concrete laadplanning vergt expliciet geconfigureerde toekomstige kwartierprijzen en vermogensgrenzen. Er worden geen entiteiten verzonnen.
- De gasmaandkosten en praktijkmeting zijn in de geteste echte configuratie niet aanwezig. Een volledige maandvoorspelling of aangetoonde besparing wordt daarom niet gegeven.
- Geen Home Assistant-schrijfacties, laadbediening, betaalde AI of externe gegevensuitwisseling.
- Fysieke TestLab-validatie en installatie in de echte Home Assistant-frontend zijn nog niet uitgevoerd.
