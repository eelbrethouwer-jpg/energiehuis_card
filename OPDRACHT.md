# Energie-dashboard: nieuw uiterlijk

Voor Claude in de terminal. Schrijf in eenvoudig Nederlands; de gebruiker is niet technisch.
Gebruik de meegeleverde kaart en teken het ontwerp niet na met standaardkaarten. "Mijn" en "ik" hieronder is de gebruiker.

- `energie-dashboard-card.js`: de kaart, alleen lezen
- `energie-donker.yaml`: donker thema
- `voorbeeld-instellingen.yaml`: invullijst per pagina

De ingevulde instellingen blijven in Home Assistant. Zet niets terug op GitHub.

Werkwijze:
1. Bewaar eerst de huidige dashboardconfiguratie als bestand in die map.
2. Lees de kaart na. Hij mag niets bedienen. Meld het als je iets vreemds ziet.
3. Laat zien welke bestanden je in Home Assistant wilt zetten en wacht op mijn akkoord:
   - energie-dashboard-card.js naar /config/www/, als bron /local/energie-dashboard-card.js?v=1
     (type: JavaScript-module)
   - energie-donker.yaml naar /config/themes/ (alleen voor dit dashboard). Controleer of
     configuration.yaml thema's uit die map laadt.
   Kun je niet bij die mappen, zeg dan precies wat ik zelf moet doen.
4. Vul elke VUL_IN met sensoren en templates die mijn dashboard nu al gebruikt. Verzin geen
   sensornamen. Bestaat iets niet, laat die regel dan weg en meld het.
5. Maak testpagina's naast de huidige. Begin met Vandaag en Auto en wacht op mijn akkoord
   voordat je Energie, Huis, Meer en Adviezen maakt. Verwijder nog niets.
6. Neem de bestaande tegels Laadmodus en Vertrek over onder de kaart op Auto. Bedien ze niet.
7. Vergelijk elk getal met het huidige dashboard en meld verschillen.
8. Verander niets aan automatiseringen, laadpaal, thermostaat of bestaande sensoren.

Teruggaan: verwijder de testpagina's, de bron, het kaartbestand en het thema.
