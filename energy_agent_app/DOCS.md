# Energy Agent op iPhone

Deze Home Assistant-app draait de agent op de Home Assistant-host en toont status, metingen, laadadvies en gesimuleerde besparing via Ingress. De pagina is vanuit de Home Assistant-zijbalk op iPhone bereikbaar. De kaart-tab kan de Windows-loopbackservice op iPhone niet bereiken; gebruik vooralsnog de aparte app-pagina.

## Installatie

1. Voeg `https://github.com/eelbrethouwer-jpg/energiehuis_card` toe als app-repository in Home Assistant **Instellingen → Apps → Appwinkel → Repositories**. Deze stap werkt alleen bij een Home Assistant-installatie met Supervisor (HA OS of Supervised).
2. Installeer **Energiehuis Energy Agent**. Laat hem nog uit tot de opties zijn ingevuld.
3. Maak in je Home Assistant-profiel een nieuw langdurig toegangstoken. Vul dat in bij `ha_token`. Gebruik bij voorkeur een apart account met zo weinig mogelijk zichtbare entiteiten. Bewaar het token privé.
4. Laat `home_assistant_url` staan tenzij Home Assistant binnen de app op een ander intern adres bereikbaar is. Vul `entities_json` in met de werkelijk aanwezige entity-ID's, bijvoorbeeld `{"net":"sensor.p1_meter_vermogen","solar":"sensor.goodwe_pv_power"}`. De optionele bronnen mogen ontbreken. Vul het persoonlijke doelbedrag alleen in de privé-appopties in.
5. Start de app, open **Energy Agent** via de zijbalk en controleer de heartbeat en sensorkwaliteit op je iPhone. Na een herstart start de app automatisch opnieuw.

De app publiceert geen netwerkpoort op je thuisnetwerk. De statusserver accepteert uitsluitend verkeer van de Home Assistant Ingress-gateway. De agent gebruikt alleen `GET /api/states`. Er zijn geen laadcommando's, servicecalls of externe AI-aanroepen. Een toegangstoken geeft in Home Assistant zelf mogelijk bredere rechten dan deze app gebruikt; behandel het daarom als geheim en trek het in wanneer je de app verwijdert.

De eerste versie bevat geen automatische planning op basis van toekomstige prijzen: laadadvies blijft beperkt tot actuele prijsobservaties zolang geen betrouwbare slots zijn geconfigureerd. Besparingen zijn scenario's en worden nooit als gemeten opbrengst getoond.
