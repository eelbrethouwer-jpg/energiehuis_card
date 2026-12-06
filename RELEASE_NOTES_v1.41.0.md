# Energiehuis v1.41.0 — kosten praktijkruimte per dag, week, maand en jaar

## Nieuw

- **Geld › Praktijk:** een eigen tabblad met de stroomkosten van de praktijkruimte. Kies **Dag**, **Week**, **Maand** of **Jaar** en blader met ‹ › naar eerdere periodes.
  - Tegels: kosten, verbruik (kWh) en gemiddelde per dag (bij Dag: gemiddelde prijs per kWh).
  - Tikbare grafiek met de kosten per uur (dag), per dag (week, maand) of per maand (jaar), plus de duurste periode en een tabel.
- **Home › Praktijkruimte** heeft een knop naar dit tabblad.

## Hoe er gerekend wordt

- Per uur: kWh van de praktijk-submeter (`praktijk_energie`) × de dynamische uurprijs (`prijs`), uit de Recorder-langetermijnstatistiek. Zonder statistiek valt de kaart terug op de gewone toestandshistorie (zo ver als Recorder die bewaart).
- Uren zonder meting, zonder prijs of met een tellerreset worden **niet geschat**; het bedrag toont dan `≥` en een melding hoeveel uren ontbreken.
- Indicatief: geen toerekening van eigen zonnestroom en geen vaste kosten. Belasting en opslag zitten erin voor zover de prijssensor ze meegeeft.

## Compatibiliteit en veiligheid

- Geen nieuwe configuratie nodig: gebruikt de bestaande `praktijk_energie` en `prijs`.
- Alleen lezen: geen nieuwe Home Assistant-servicecalls, opslagkeys of wijzigingen aan Alfen, loadbalancing of 1×40 A.
- Bestaande pagina's ongewijzigd; de Home-detailpagina Praktijkruimte kreeg alleen de extra knop.

**Praktisch getest:** nee, alleen met nagebootste Home Assistant-data in Chromium.
