# Claude in de Home Assistant-terminal bedienen vanaf je telefoon

Dit kan met **Remote Control**, een ingebouwde functie van Claude Code. Claude blijft in de terminal van Home Assistant draaien; jij typt de opdrachten in de Claude-app op je telefoon. Er hoeft niets aan het dashboard te veranderen en er gaat geen poort open naar internet.

Let op: dit werkt via het tabblad **Code** in de Claude-app, niet vanuit een gewoon chatgesprek.

Deze handleiding is gebaseerd op de [officiële documentatie](https://code.claude.com/docs/en/remote-control) (geraadpleegd op 29-12-2026). Ze is **nog niet in een echte Home Assistant uitgeprobeerd**.

## Nodig
- Een Claude-abonnement (Pro, Max, Ultra, Team of Enterprise). Een API-sleutel werkt niet.
- Claude Code in de terminal van Home Assistant, ingelogd met `/login` op hetzelfde account als de app.
- De Claude-app op je telefoon.

## Eenmalig starten
Typ in de terminal van Home Assistant:

```sh
cd /config
tmux new -s claude
claude remote-control --name "Home Assistant"
```

- Bestaat `tmux` niet, installeer het dan met `apk add tmux`. Zonder `tmux` stopt Claude zodra je het terminalvenster sluit.
- Beantwoord de vragen (map vertrouwen, Remote Control aanzetten) met `y`.
- Druk op de spatiebalk voor een QR-code en scan die met je telefoon.
- Verlaat `tmux` met `Ctrl+B` en daarna `D`. Claude blijft draaien. Terugkijken: `tmux attach -t claude`.

## Daarna op je telefoon
Open de Claude-app, ga naar **Code** en kies **Home Assistant**. Typ je opdracht. Vraagt Claude om toestemming, dan beantwoord je dat ook op je telefoon.

## Als het niet meer werkt
- Na een herstart van de add-on of van Home Assistant is Claude gestopt. Start opnieuw met de drie regels hierboven. Mogelijk moet je `tmux` opnieuw installeren of opnieuw inloggen.
- Na ongeveer 10 minuten zonder internet stopt de server vanzelf. Start hem dan opnieuw.
- Krijg je een melding over je versie of je login, voer dan `claude update` uit of log opnieuw in met `/login`.

## Veiligheid
- Claude kan in `/config` bestanden wijzigen. Maak eerst een back-up van Home Assistant.
- Laat de toestemmingsvragen aan staan.
- Wie in jouw Claude-account kan, kan deze sessie bedienen. Zet tweestapsverificatie aan bij het account waarmee je inlogt.
- Het gesprek, ook wat Claude uit bestanden toont, wordt op de servers van Anthropic bewaard. Vraag Claude niet om `secrets.yaml` of tokens te tonen.
- Stoppen: `tmux kill-session -t claude`.
