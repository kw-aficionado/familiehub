# Statusboard og behovsopgaver

## Status i dag

Vælg **Statistik** i hovednavigationen eller i topbjælken på en parret
`/tablet`. Statistik har sin egen side, `#statistik`; browserens tilbageknap
og direkte genåbning virker. Tabletten har **Tilbage til dagen**. Skift mellem
sider ændrer ikke den valgte kalenderdato, ugevisning, personfiltre eller adgang.
Den almindelige apps Statistik har sit eget personfilter.

Kalenderen ligger igen direkte under de eksisterende navneknapper. Hverken
Kalender eller Opgaver viser den store statusboks eller en ekstra personoversigt.
Navneknapperne har kun ét lille tal, uden blink, ekstra forsinkelsestal eller
flueben. Farveprikkerne bevares; tabletknapperne har også personernes farver.
Mørkt tema overskriver ikke længere alle aftalekorts baggrunde med samme farve.

Tallene følger altid den aktuelle dato i Europe/Copenhagen. På Statistik afgrænser
personfilteret både tallene og de tilhørende kort. Tryk på et tal for at åbne
den præcise liste. Der vises 30 kort ad gangen; **Vis flere** udvider listen uden
nye netværkskald. De store kort renderes først, når Statistik besøges.

- **Åbne nu**: dagens uafsluttede planlagte forekomster, synlige restopgaver
  og aktiverede behovsopgaver. En ugeopgave tælles én gang, ikke syv gange.
- **Heraf forsinkede** er en delmængde af Åbne nu. Tallene skal ikke lægges sammen.
- **Afsluttet på listen**: afkrydsede opgaver på dagens liste (en ugeopgave
  kan være afkrydset tidligere i ugen) samt behovsopgaver afsluttet i dag.
  Det er ikke en måling af alt arbejde udført i dag eller et ugeregnskab.
- **Udskudt**: planlagte/restopgaver med en aftalt senere dato, uden for Åbne nu.
  Aktiverede behovsopgaver er derimod åbne indtil afslutning, også med en senere
  aftalt klokkeslætsfrist; de er først forsinkede efter den effektive frist.

Fremtidige planlagte opgaver, fritagelser og ikke-aktiverede behov tæller ikke
som åbent arbejde. Manglende gamle rutineafkrydsninger bliver i historikken,
ikke en ny bunke arbejde. Oprindelig ansvarlig for restopgaver bevares.
Tidligere restopgaver kræver fortsat aktiv **Restopgaver og opfølgning**;
statusboardet aktiverer ikke bagudrettet opfølgning automatisk.

Navneknappernes tal er antallet af åbne opgaver nu, inklusive forsinkede;
`0` betyder ingen åbne opgaver. Hjælpetekst og skærmlæsertekst angiver også
antallet af forsinkede. Ved fejl, offline eller en forældet dato vises `?`;
gamle tal bliver ikke til falske nuller. Afkrydsning kræver en frisk status.

## Opret en behovsopgave

Log ind som administrator, og åbn **Indstillinger → Behovsopgaver →
Ny behovsopgave**. Vælg eventuelt en arkivskabelon, deltagere, startperson,
startdato, ugegrænse, bytteinterval, frist i timer og arbejdsbyrde pr. udførelse.
Én deltager giver fast ansvar. Flere deltagere bytter hver 1., 2. eller 4. uge.
Forhåndsvisningen viser de næste fire uger; godkend først derefter.

En behovsopgave er **ikke** en daglig pligt. På **Statistik → Ved behov** vises den
aktuelle ansvarlige og **Afventer behov**. **Tjekket – intet behov** registrerer
et tjek, men hverken skaber eller afslutter arbejde. Tjekket er frivilligt;
der er ingen ekstra daglig tjekpligt eller automatisk sensor i denne version.

**Der er behov** opretter én konkret forekomst til den aktuelle ansvarlige.
Fristen regnes fra serverens aktiveringstid, med 1–168 faktiske timer.
Standard er 12 timer. Derefter kan den ansvarlige vælge **Udført** eller
**Bed om hjælp**. Ved afslutning registreres det faktiske tidspunkt, og
ansvaret går tilbage til at afvente næste behov. Flere udførelser på samme dag
kræver nye bevidste aktiveringer; gamle genforsøg skaber ikke en ny opgave.

Eksempel: Anton har opvaskemaskinen denne uge. Ingen maskine klar betyder
ingen pligt. Når maskinen er klar, aktiveres behovet til Anton. En åben
forekomst beholder Anton ved ugeskift; nye behov følger den nye uges ansvar.
Pause eller ændret konfiguration sletter ikke åbent arbejde.

## Eksisterende daglige serier

Under **Erstat gamle planlagte opgaver** kan administratoren eksplicit vælge
de præcise gamle serier, der skal stoppe fra behovsopgavens startdato.
Forhåndsvisning og gemning kontrollerer konflikter og nye afkrydsninger;
stop og oprettelse sker i samme transaktion eller slet ikke.
Gamle afkrydsninger og registrerede restopgaver bevares. Intet vælges,
slettes eller konverteres automatisk efter titel. Er dagens gamle forekomst
allerede udført, vælges en senere startdato frem for at omskrive historikken.

## Voksenhandlinger og tablets

**Vurder** på en aktiv behovsopgave lader administratoren overdrage den ene
forekomst, aftale en ny frist eller afmelde med begrundelse. Oprindelig frist
og ansvar bevares. Afmelding er ikke udførelse. **Historik** i indstillingerne
viser faktiske handlinger og henter 50 poster ad gangen; kun administratoren
kan se denne revisionshistorik.

Under **Tablets og skærme → Redigér** skal administratoren særskilt vælge
**Tillad aktivering, tjek og afslutning af behovsopgaver**. Den er slået fra
på eksisterende tablets og udvides ikke af adgang til dagens afkrydsninger.
En godkendt fællestablet kan derefter håndtere familiens behovsopgaver,
men ikke konfigurere, overdrage, udskyde, afmelde eller læse voksenhistorik.
Personfilteret er fortsat et visningsvalg, ikke en adgangsgrænse.

## Ydelse, sikkerhed og afgrænsning

Ingen nye faste pollingintervaller eller AI-kald. Normalvisningen får status
med det eksisterende opfølgningskald; tabletten med sin eksisterende status.
Manuel statusopdatering bruger et opgave-only endpoint, ikke kalenderhentning.
Den eksisterende ændringsstrøm kan stadig opdatere normale visninger efter
gemning. Der er ikke lovet nul netværkstrafik ved brugerhandlinger.

Dagsopgaver læses i tre samlede SQL-forespørgsler i stedet for forespørgsler
pr. opgave. Identisk status genopbygger ikke kortene ved hver tabletopdatering.
Historik er indekseret og sideopdelt. Dubletter forhindres med en unik database-
begrænsning pr. åben serie, versionskontrol og genbrugelige gemmekvitteringer.
Genforsøg efter tilbagekaldt tabletadgang giver ikke adgang til en gammel kvittering.

Migrationen tilføjer tabeller og en separat tablet-tilladelse. Eksisterende
opgaveplaner, forbindelser, sessionsnøgle og familiedata skal bevares.
Der er ingen automatisk omkonvertering, eksterne notifikationer, sensoraktivering
eller nye Hermes/MCP-rettigheder. Det eksisterende voksenoverblik er fortsat
for de planlagte opgavers historik; behovsarbejde har sin egen revisionshistorik.
Versionsfooteren er synlig på Kalender, Opgaver, Statistik, Indstillinger og tablet.

## Test

Kør `sh scripts/check.sh` og `python3 scripts/test-status-browser.py`.
Testene bruger nye midlertidige databaser og fiktive personer. De dækker
optælling, sammenfaldende titler, faste ugegrænser, tidszoner, samtidighed,
genforsøg, CSRF, administrator- og tabletgrænser, eksplicit serieerstatning,
netværksfejl og telefonbredde. Fysisk iPad/Safari er en separat kontrol.
`go test -run '^$' -bench 'Benchmark(StatusBoard|PreviousDay)' -benchmem`
sammenligner en ny statusberegning og tidligere dagsforespørgsler med 200
fiktive opgaver. Det er en isoleret backend-måling, ikke garanti for enhedens
oplevelse eller kalenderservernes svartid.
