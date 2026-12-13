# Architectuurbesluiten

| # | Datum | Besluit | Reden |
| --- | --- | --- | --- |
| D1 | 13-12-2026 | Voortbouwen op Codex' runtime (`agent/`), niet herschrijven. | Werkt, getest, gepubliceerd als 1.43–1.45. |
| D2 | 13-12-2026 | Kern als map `agent/core/`, geen pakket of service. | Nog één agent; voorkomt overengineering. |
| D3 | 13-12-2026 | JSON-bestanden, geen database. Schema 1 blijft; alleen nieuwe velden. | Geen migratie; 0.1.0 kan terug. |
| D4 | 13-12-2026 | Bevoegdheden bevroren in code. | Configuratie of AI-uitvoer mag niets verruimen. |
| D5 | 13-12-2026 | Goedkeuren voert nooit iets uit; browserknoppen standaard uit. | Nieuw schrijfpad is beveiligingsrelevant. |
| D6 | 13-12-2026 | Zon alleen in de planning met ingestelde terugleverwaarde. | Anders lijkt zonnestroom gratis. |
| D7 | 13-12-2026 | Mediaan/MAD in plaats van een model. | Uitlegbaar en deterministisch. |
| D8 | 13-12-2026 | Detailroadmap van privé-apps blijft algemeen in deze publieke repository. | Privacy en beveiliging. |
| D9 | 13-12-2026 | Eerder besluit behouden: standaard maanddoel in de app-opties is geen persoonlijk bedrag. | Eigen doel stelt de eigenaar in. |
| D11 | 13-12-2026 | Quality Agent voert zonder aangetoonde afscherming niets uit; host alleen handmatig met `--without-isolation`. Container zonder mounts en netwerk; proeven vóór iedere ronde. | Review QUALITY-01: een tijdelijke map is geen sandbox en een configuratievlag geen bewijs. |
| D12 | 13-12-2026 | Alle wijzigingen van agent-opslag lopen via een transactie onder een bestandslock; bij samenvoegen wint de eerste definitieve goedkeuring. | Review CORE-01/02. |
| D13 | 13-12-2026 | Standaard maanddoel is overal € 200; vervangt D9. | Review ENERGY-08 en opdracht eigenaar. |
| D14 | 13-12-2026 | Onbekend of onvolledig is nooit een positieve uitkomst: oude prijzen, onbekende eenheid, onvolledige testtotalen en onbekende zichtbaarheid stoppen advies, GO of publicatie. | Review ENERGY-01, PITMASTER-02, QUALITY-02, PRODUCT-01. |
| D15 | 13-12-2026 | Quality-oordelen worden alleen in de vastgepinde container hergebruikt. | QUALITY-03: hostafhankelijkheden zijn niet vast te stellen. |
| D16 | 13-12-2026 | Geen automatische verwijdering van opgeslagen gegevens; opschonen alleen op verzoek (`purge-private`). | Destructieve stappen vragen akkoord. |
| D17 | 13-12-2026 | Code uitvoeren is een eigen effectklasse `code_execution`, afgedwongen op de uitvoeringsgrens. Onbeheerd pas na bewezen isolatie (voorkeur: TestLab-VM met wegwerpcontainers) en akkoord van de eigenaar. | Herreview, veiligheidsvragen 1 en 2. |
| D18 | 13-12-2026 | Beoordelen vraagt overal de getoonde voorstelversie. | Herreview, vraag 4. |
| D19 | 13-12-2026 | DNS-naam is geen beveiligingsgrens; het werkelijke verbindingsadres wordt gecontroleerd. | Herreview, vraag 5. |
| D20 | 13-12-2026 | Doorverwijzingen van GitHub handmatig en alleen binnen de API. | Herreview, vraag 3. |
| D21 | 13-12-2026 | Pitmaster-grenzen zijn onzekerheidssignalen, geen eindstanden. Eenheidscontrole in de app is een apart vervolg. | Herreview, vraag 6. |
| D10 | 13-12-2026 | Quality Agent test onbeheerd niets tot de eigenaar akkoord geeft; wisselvallig telt niet als geslaagd; geen TestLab-koppeling. | Nieuwe commits automatisch testen voert vreemde code uit op de pc. |
