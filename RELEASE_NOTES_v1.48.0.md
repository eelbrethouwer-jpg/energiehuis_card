# Energiehuis v1.48.0 – Zonnepanelencheck en weekpieken

- **Zonnepanelen-gezondheidscheck** onder Energie › Zon: een waarschuwing als de panelen op hun beste dagen twee keer vier weken achter elkaar meer dan 15% minder leveren dan in dezelfde weken van eerdere jaren. Geen pushmelding.
- **Weekpieken tegenover de 40 A** onder Energie › Batterij: per week (8 weken) de hoogste netbelasting en wat er toen liep. Ampère is een schatting bij 230 V; pieken kunnen ontbreken.
- Nieuwe optionele instelling `piek_apparaten` om apparaten met een eigen vermogenssensor bij naam te tonen.
- Beide onderdelen lezen alleen. Geen nieuwe Home Assistant-servicecalls, opslagkeys of wijzigingen aan de laadbediening.

Niet praktisch getest in een echte Home Assistant of op een iPhone. De drempels van de zonnepanelencheck zijn niet op eigen data geijkt.

De Energy Agent-app verandert niet met deze versie.
