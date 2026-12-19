# Concept-release notes (GEEN release uitgevoerd; versie, tag en bundel onaangeroerd)

**EV Intelligence en Energy Price Intelligence — voorbereiding (alleen lezen, geen apparaatbediening)**
- Nieuw (zuiver rekenwerk, nog niet gekoppeld): datavalidatie voor voertuiggegevens met expliciete statussen; benodigde laadenergie, laadrendement, verbruik per 100 km; prijsverwachting uit eigen historie met onderscheid tussen bevestigde en verwachte prijzen; laadadvies *laden / wachten en opnieuw beoordelen / onzeker*; evaluatie en backtest.
- Veiligheid: alleen advies; wachten wordt nooit automatisch uitgevoerd; onbetrouwbare voertuiggegevens leveren geen uitsteladvies; geen nieuwe Home Assistant-servicecalls.
- Niet in deze versie: dashboardkaarten, koppeling met de Energy Agent-runtime, externe databronnen (ENTSO-E).
