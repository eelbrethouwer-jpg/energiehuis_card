# Eigen AI-provider: onderzoek naar lokale modellen

Cockpitopdracht 32 · 25 december 2026 · gecontroleerd op `main` `b514bd3`. Alleen onderzoek: er is niets aan code, configuratie of bevoegdheden veranderd.

## Advies

1. **Nu geen model aansluiten; `aiProvider` blijft `none`.** Een model voegt in de huidige opzet niets zichtbaars toe (zie hieronder).
2. Komt er later wel tekst uit een model, test dan eerst **Gemma 4 E4B** tegen **Qwen3.5 4B** op Nederlandse voorbeelden, met de gewone vaste zinnen als ondergrens. Draai ze op een aparte pc of mini-pc, niet op de Home Assistant-host.
3. Een model formuleert alleen. Rekenwerk, laadplanning en veiligheidscontroles blijven in de code, zoals nu al is vastgelegd in `agent/core/ai-provider.cjs`.

## Wat er in de code staat

| Bevinding | Gevolg |
| --- | --- |
| Alleen `none` en `mock` bestaan; er is geen netwerkcode. | Een echte provider is nieuwe code. `data_export` en `paid` zijn in de policy geblokkeerd. |
| De provider krijgt alleen de soorten waarnemingen (`data_quality`, `expensive_import`, …), zonder bron, vermogen of prijs. | Een model heeft te weinig om iets zinnigs te zeggen en kan de rest alleen verzinnen. |
| `result.summary` wordt opgeslagen, maar geen scherm toont het. | De gebruiker ziet de tekst niet. |
| De tijdslimiet is 5 seconden en de analyse wacht op het antwoord. | Te kort voor een klein model zonder videokaart (zie snelheid). |
| Na de tijdslimiet wordt de aanvraag niet afgebroken (`Promise.race`). | Een trage server rekent door; aanvragen kunnen zich opstapelen. |

## Kwaliteit

**Niet zelf gemeten.** De netwerkinstellingen van de ontwikkelsessie blokkeren het downloaden van modellen en de ranglijst van EuroEval. Onderstaande komt uit zoekresultaten, grotendeels van derden.

| Kandidaat | Licentie | Download (opgaven verschillen) | Nederlands |
| --- | --- | --- | --- |
| [Gemma 4 E4B](https://ollama.com/library/gemma4) | Apache 2.0 | tot ca. 10 GB, afhankelijk van de variant | Geen score voor deze maat gevonden |
| [Qwen3.5 4B](https://huggingface.co/leok7v/Qwen3.5-4B) | Apache 2.0 | ca. 3–4 GB | Geen score voor deze maat gevonden |
| [Qwen3.5 9B](https://huggingface.co/Qwen/Qwen3.5-9B) | Apache 2.0 | ca. 6–8 GB | Geen score voor deze maat gevonden |
| [Fietje 2](https://kdutch.ivdnt.org/wiki/Language_modeling) (2,7B, Nederlandstalig) | niet gecontroleerd | niet gecontroleerd | Gericht op Nederlands, geen score gevonden |

Gemma en Qwen [worden genoemd](https://xyphen-it.nl/en/knowledge-base/choosing-open-models) als de sterkste open modellen voor Nederlands, maar die uitspraak zegt niets over de kleine varianten. Controleer vóór een keuze de [Nederlandse EuroEval-ranglijst](https://euroeval.com/leaderboards/Monolingual/dutch/).

### Voorgestelde eigen test

Twintig verzonnen (dus niet uit het eigen huis afkomstige) situaties, per model en met de vaste zinnen ernaast:

- ontbrekende of verouderde sensor: wordt die als onbekend genoemd en niet als nul?
- dure netafname en onbenutte zonnestroom: kloppen alle getallen letterlijk met de invoer?
- niets bijzonders: verzint het model geen advies of besparing?
- leesbaarheid van het Nederlands, door de eigenaar beoordeeld zonder te weten welk model het was.

Eén verzonnen getal of besparing is afkeuren. Meet ook de antwoordtijd op de echte hardware.

## Snelheid

Er zijn geen metingen gevonden voor de voorgestelde modellen. Voor vergelijkbare kleine modellen op alleen de processor melden [testen van derden](https://pocketclaw.dev/guides/local-llms-benchmark-2026) ongeveer 5 tokens per seconde op een Raspberry Pi 5 (3B) en 12–25 op een N100-mini-pc (3B); 4B is trager. Een samenvatting van 150 tokens duurt dan grofweg 6–30 seconden of langer, dus boven de huidige limiet van 5 seconden.

## Kosten

Geen kosten per aanroep. Wel stroom en eventueel hardware. Rekenvoorbeeld met **aangenomen** vermogens en € 0,25 per kWh, apparaat het hele jaar aan:

| Apparaat | Aangenomen gemiddeld vermogen | Per jaar |
| --- | --- | --- |
| Raspberry Pi 5 | 4 W | ca. 35 kWh, € 9 |
| N100-mini-pc | 8 W | ca. 70 kWh, € 18 |
| Oudere desktop-pc | 50 W | ca. 440 kWh, € 110 |

- Een pc die toch al altijd aanstaat kost alleen het extra rekenverbruik: enkele kWh per jaar bij ongeveer honderd korte samenvattingen per dag.
- Aanschafprijzen zijn niet opgenomen. Geheugen is in 2026 fors duurder geworden; een Raspberry Pi 5 met 16 GB staat [volgens berichtgeving](https://techbriefly.com/2026/11/09/raspberry-pi-5-16gb-price-rises-to-385-amid-memory-shortages/) op $ 385. Vraag actuele prijzen op vóór aankoop.

## Privacy

Een lokaal model houdt gegevens in huis, maar alleen als het zo is ingericht:

- Ollama kan ook [cloudmodellen](https://docs.ollama.com/cloud) gebruiken. Zet cloudfuncties uit en log niet in; controleer de juiste instelling in de actuele documentatie.
- De lokale API vraagt standaard geen wachtwoord. Luistert de server op het thuisnetwerk, dan kan elk apparaat daarop hem gebruiken. Beperk dat met een firewall tot de Home Assistant-host en stel niets open naar internet.
- Verbruiksgegevens verraden aanwezigheid en gewoonten. Geef alleen mee wat voor de zin nodig is: geen namen, agenda-inhoud of ruwe reeksen.
- Verkeer naar een andere pc over gewoon HTTP is op het thuisnetwerk niet versleuteld.

| Keuze | Kwaliteit | Kosten | Privacy |
| --- | --- | --- | --- |
| Vaste zinnen, geen model | Voorspelbaar, verzint niets | Geen | Niets verlaat de agent |
| Lokaal 4B-model | Niet gemeten; kan getallen verzinnen | Stroom, soms hardware | In huis, mits zo ingericht |
| Lokaal 9B-model | Waarschijnlijk beter, niet gemeten; zwaarder en trager | Meer geheugen nodig | Zelfde als hierboven |

## Als de eigenaar toch wil doorgaan

Elk punt is een aparte opdracht; de nieuwe netwerkverbinding vraagt uitdrukkelijk akkoord.

1. De eigen test hierboven, buiten de productieagent.
2. Vaste, gestructureerde feiten aan de provider geven en de samenvatting tonen, met het label dat een model de tekst schreef.
3. Samenvatten loskoppelen van de analyse: alleen bij een wijziging, aanvraag afbreken na de tijdslimiet, vaste zin als terugval.
4. Daarna pas een Ollama-provider, standaard uit, alleen naar een zelf ingesteld lokaal adres.

Home Assistant heeft ook een eigen [Ollama-integratie met AI Task](https://www.home-assistant.io/integrations/ollama). Die gebruiken vraagt een servicecall, en die heeft de agent bewust niet; daarom is dat hier niet de voorkeur.
