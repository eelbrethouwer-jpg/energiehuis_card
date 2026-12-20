# Onafhankelijke reviewopdracht (ChatGPT en Codex)

Alleen lezen en lokaal testen. Geen push, GitHub Actions, merge, release of HA-aanroep. Verifieer eerst de SHA's in `OVERDRACHT-NACHT-20261219.md` en de actuele `main`.

Controleer per branch (`feature/ev-intelligence-validator-20261219`, `feature/price-forecast-planner-20261219`, `feature/predictive-charging-integration-20261219`):
1. **Validator:** kan een ontbrekende of onleesbare waarde als nul of als actueel doorkomen? Is een actuele portaalverbinding ooit genoeg? Klopt de tijdketen en het omgaan met klokafwijking (5 s tolerantie)?
2. **EV-engine:** wordt SoC/capaciteit/energie ooit zonder `definitionsProven` gebruikt? Kan een rendement uit verschillende sessies worden berekend?
3. **Prijsverwachting:** wordt een bekende prijs ooit overschreven? Is er enige toekomstinformatie in het profiel (`asOf`)? Kloppen uuraggregatie, 23/25-uursdagen en feestdagen (Pasen, Koningsdag op zondag)? Is de horizon- en bandlogica verdedigbaar?
4. **Adviseur:** kan `WAIT_AND_RECHECK` ontstaan terwijl de besparing alleen in het verwachte (niet pessimistische) scenario bestaat, tijd ontbreekt of het maximum bereikt is? Kan het eindeloos wachten? Klopt de laatste veilige laadstart en de vergelijking met de beste bekende sessie?
5. **Evaluatie:** zit er look-ahead in `backtest` of `snapshotDecision`? Is de baseline eerlijk?
6. **Veiligheid:** geen servicecalls, netwerk, schrijfacties; de modules staan buiten `src/engines/` (zie #125) en buiten de app-runtime.
7. **Regressie:** `node scripts/build.cjs --check`, `node --check energiehuis-card.js`, `TZ=UTC` en `TZ=Europe/Amsterdam node --test tests/*.test.cjs` (verwacht 783 tests, 0 gefaald), en vergelijk met `03b943f` (725 tests).
Meld ernst, bestand/regel, bewijs, hersteladvies en wat niet getest kon worden. Geef per onderdeel GO / GO met opmerkingen / NO-GO.
