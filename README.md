# FamilieHub

En selvhostet familiekalender og opgavetavle til tablet, iPad og telefon.
**Go + SQLite + almindelig HTML/CSS/JavaScript**, pakket som én Docker-container til Yggdrasil.
Frontend er udviklet med iPadOS 15 som kompatibilitetsmål; der er ingen produktionsafhængighed af Node eller npm.

[![Verificering](https://github.com/kw-aficionado/familiehub/actions/workflows/ci.yml/badge.svg)](https://github.com/kw-aficionado/familiehub/actions/workflows/ci.yml)
[![Docker-publicering](https://github.com/kw-aficionado/familiehub/actions/workflows/release.yml/badge.svg)](https://github.com/kw-aficionado/familiehub/actions/workflows/release.yml)

**Dokumentation gennemgået 23. november 2026.** Appens versionsetiket og den eksisterende Rune bruger fortsat `0.1.1`; det konkrete build identificeres af Git-committen i footeren og `/api/version`.

[Kom i gang](#kom-i-gang) · [Skærmbilleder](#skærmbilleder) · [Arbejd videre i Codex](docs/CODEX.md) · [MCP](docs/MCP.md) · [Pauseskærm](docs/SCREENSAVER.md)

## Funktioner og navigation

| Område | Det kan du |
| --- | --- |
| **Kalender** | Forsiden starter i **Dag**. Vælg også Uge, skift dato, filtrér på familiemedlem, og opret lokale aftaler med eventuel afhentningsansvarlig. |
| **Dagens opgaver** | Forsiden viser op til fire opgaver. **Se alle dagens opgaver** åbner den fulde liste for den viste dag — ikke alle opgaveserier på tværs af datoer. Personfilteret følger med. |
| **Opgaver** | Vælg **Dagens opgaver**, **Denne uge** eller **Alle opgaver**. Dag og uge understøtter afkrydsning og filtre for udestående/udførte opgaver. |
| **Opgavearkiv** | Genbrugelige skabeloner med kategori, minutter, belastningspoint, gentagelse og hyppighed. Arkivet ligger under **Indstillinger**. |
| **AI Opgaveplanlægger** | Ligger **lige under Opgavearkiv i Indstillinger**. Fordel pligter efter arbejdsbyrde, vælg startdato og rotation, se forslaget, og godkend før lagring. |
| **AI-familieassistent** | På Opgaver: dagens overblik, ugens prioriteringer og idéer. Bruger den konfigurerede AI-udbyder; opgaver ændres ikke af et AI-svar. |
| **Skærm** | Lyst/mørkt tema og pauseskærm med eget tidsrum. Standard: automatisk pauseskærm kl. **20.00–07.00**, efter inaktivitet. Gemmes pr. enhed. |
| **Konti og integrationer** | Individuelle logins, Home Assistant, direkte kalenderforbindelser, e-mail, Web Push og valgfri scoped MCP-adgang. |

### Kalender og dagens opgaver

**Familien i dag** bruger den faktiske dato i `Europe/Copenhagen`, også når en anden kalenderdag vises.
Hvis en anden dag er valgt på forsiden, hedder opgavegenvejen **Se alle opgaver denne dag** og følger den valgte dag. Dagslisten har ikke forsides begrænsning på fire kort.
**Dagens opgaver** og **I dag** vender tilbage til familiens aktuelle dato. Ugevisningen og kataloget **Alle opgaver** kan fortsat vælges særskilt.

**Automatisk datoskift:** Visninger, der følger i dag eller den aktuelle uge, opdateres ved midnat i `Europe/Copenhagen`, og når skærmen vågner igen. Det gælder kalender, dagsliste og `/tablet`. En bevidst valgt anden dato bevares; **I dag** genoptager dagens visning. Åbne formularer i normalvisningen bevares, og skiftet anvendes ved lukning. Ingen genindlæsning af hele siden, nyt login eller kopiering af opgaver. Se [datoskiftets regler og tests](docs/MIDNIGHT.md).

Gentagelser omfatter én dag, dagligt, hverdage, hver uge, hver anden uge samt opgaver, der kan løses i løbet af en hel uge. En hele-uge-opgave afkrydses én gang for den pågældende uge. Daglige forekomster har hver deres afkrydsning.

### Planlæg pligter

Åbn **Indstillinger**, og find **AI Opgaveplanlægger** lige under **Opgavearkiv**.

1. Tilføj eventuelt **15 forslag til opgavearkiv**. Eksisterende skabeloner bevares.
2. Vælg **Lav en opgaveplan**, familiemedlemmer, pligter og hyppighed. Point og minutter kan redigeres i arkivet.
3. Vælg **Hvornår skal planen starte?** Standard er i dag. Genveje: I dag, I morgen og Næste mandag. Alle ugedage accepteres.
4. Vælg rotation: ingen, hver uge, hver anden uge eller hver fjerde uge. Vælg eventuelt en foretrukken og en mindre ønsket opgave pr. person.
5. Beregn og gennemgå forslaget; bed eventuelt AI om en vurdering. Vælg derefter **Godkend og gem opgaveplan**.

Efter gemning bliver du i Indstillinger med en kvittering og linket **Se den gemte opgaveplan**, som åbner startugen.
En start midt i ugen giver en kortere første uge; belastning og første opgavebytte vises særskilt.
Ingen forekomster, afkrydsninger eller påmindelser gælder før planens start. Rotation følger den ugestart, der er gemt i planen (mandag som standard). Se [startdatoens præcise regler](docs/PLANNER-START.md).

Fordelingen beregnes af almindelig kode og virker uden AI-forbindelse. AI forklarer forslaget; den har ikke fri skriveadgang til databasen. Belastningspoint er familiens justerbare skøn, ikke en objektiv måling.
Kun administratoren importerer standardskabeloner; indloggede familiemedlemmer kan gemme planer ligesom almindelige opgaver.

**Beskyttelse mod dubletter:** Gentagne eller samtidige godkendelser af den samme aktive plan genbruger den gemte kvittering. Mulige overlap med eksisterende opgaver skal gennemgås før en ny plan gemmes. Samme titel er ikke altid en dublet: personlige lektier kan tilhøre hvert barn. Intet slettes automatisk.

### Quickstart, ugestart og oprydning

Under **Indstillinger → Quickstart og turnus** kan du vælge hver opgave, dens deltagere, startperson, gentagelse og bytteinterval. **Én fælles opgave på skift** gemmer én serie; **Personlig opgave til hver deltager** gemmer bevidst en serie til hver. Der er ikke en træk-og-slip-tavle i denne version.

Eksempel: Vælg to børn til opvasken, det ene som startperson, daglig gentagelse og ugentligt bytte. Vælg det andet barn som startperson for borddækning. Forhåndsvisningen viser de første fire uger med faktiske forekomster, point og minutter, og planen gemmes først efter godkendelse.

**Familiens uge starter** styrer ugevisningen og standarden for nye planer. Quickstart kan også vælge en ugestart for den konkrete plan. Gamle planer beholder deres egne ugegrænser; deres historik flyttes ikke.

**Gennemgå opgaveserier / mulige dubletter** viser startdato, ansvar, turnus, plan-/serie-id og antal afkrydsninger. Administratoren kan stoppe valgte gamle serier fra i dag eller senere. Quickstart kan alternativt stoppe valgte overlappende serier og oprette erstatningen samlet. Historikken bevares, og en afsluttet forekomst kan ikke skjules af en stopdato. Se [vejledningen til turnus og oprydning](docs/QUICKSTART.md).

Alle sektioner i Indstillinger kan foldes sammen. **Fold alle sammen** og **Åbn alle sektioner** virker også med tastatur; valget huskes på enheden.

### Statusboard og opgaver ved behov

**Statistik** er en separat side i hovednavigationen. Her vises dagens
åbne opgaver, heraf forsinkede, afsluttede på listen og udskudte opgaver.
Tryk på et tal for at åbne den tilsvarende liste. På en parret tablet bruges
**Statistik** i topbjælken; **Tilbage til dagen** gendanner dagsvisningen.

Kalender og Opgaver beholder deres oprindelige layout, uden en stor statusboks
eller en ekstra række personknapper. Der er kun ét lille tal ved de eksisterende
navnefiltre. Personernes farveprikker bevares, og aftalekortenes personfarver
vises også i mørkt tema. Forsinkelsesdetaljer findes i Statistik og knappens
hjælpetekst, ikke som et ekstra tal ved navnet. Ingen blink.

Ugeopgaver tælles én gang; fremtidige opgaver og gamle rutineafkrydsninger
bliver ikke til ekstra åbent arbejde. Ved forbindelsesfejl vises usikker status,
ikke falske nuller. Versionsfooteren er synlig på alle sider og tablet.

Under **Indstillinger → Behovsopgaver** kan administratoren fordele ansvar
for fx opvaskemaskinen uden en obligatorisk daglig opgave. **Der er behov**
aktiverer én forekomst med frist og ansvar. **Tjekket – intet behov** er ikke
udført arbejde. Tabletbetjening kræver separat tilladelse. Eksisterende
planlagte serier erstattes kun efter eksplicit valg, preview og godkendelse.
Ingen nye faste pollingintervaller eller AI-kald. Se [regler og tests](docs/STATUS-NEEDS.md).

![Statusboard med åbne og forsinkede opgaver](docs/screenshots/statusboard.webp)

![Behovsopgaver med ansvar uden daglige dubletter](docs/screenshots/behovsopgaver.webp)

### Restopgaver og voksenoverblik

**Indstillinger → Restopgaver og opfølgning** aktiveres bevidst fra en valgt dato.
Vælg pr. opgave: kun historik, rutine med samlet historikmarkering eller behold
som restopgave. Gamle manglende afkrydsninger bliver ikke til kopier af dagens
opgaver. Orange/rød tekstmarkering viser forsinkelse og hjælpebehov.

Restopgaver beholder oprindelig frist og ansvarlig gennem ugeskift. Administrator
kan udskyde, overdrage, fritage eller registrere en faktisk udførelsesdato uden
at omskrive serien. Voksenoverblikket viser syv dages afsluttede frister og point;
fritagelse tæller ikke som udført. Tablet-afslutning kræver en separat tilladelse.
Se [regler, historik og afgrænsninger](docs/FOLLOWUP.md).

![Restopgaver med oprindelig frist, ansvar og tydelig status](docs/screenshots/restopgaver.webp)

![Voksenoverblik med separate udfald og arbejdsbyrde](docs/screenshots/opfoelgning.webp)

### Pauseskærm og ikon

Under **Indstillinger → Skærm og nattilstand** kan du vælge pauseskærmens tidsrum, **Aktiv fra**, **Aktiv indtil** og inaktivitetstid. Standardtidsrummet er **20.00–07.00 dansk tid**; på nye enheder er forsinkelsen 10 minutter. Vælg **Hele døgnet** eller **Aldrig** efter behov.
Eksisterende indstillinger bevares, også en deaktiveret pauseskærm. Temaets nattetider er uafhængige. **Afprøv pauseskærmen** er manuel og virker også uden for tidsrummet. Se [pauseskærmsvejledningen](docs/SCREENSAVER.md).

Hus-ikonet bruges som SVG-favicon, ICO-fallback og 180 × 180 Apple touch-ikon. Pauseskærmen ændrer ikke enhedens fysiske lysstyrke eller iPadOS' egen skærmlås.

### Skrifttype og aftalernes sluttid

Vælg **System (standard), Inter, Arial eller Verdana** under **Indstillinger → Skærm og nattilstand → Skrifttype**. Valget vises straks og gemmes pr. browser. For en parret `/tablet`-skærm vælger administratoren i stedet skrifttypen under **Tablets og skærme → Redigér → Skrifttype**. Parrede tablets og almindelige browsere beholder deres separate indstillinger.

Inter leveres lokalt fra FamilieHub, hentes kun når den vælges og kan caches på enheden. Systemskrifttypen er fortsat standard. Skrifttypevalg udløser ingen nye kalender- eller AI-kald.

Når en kalenderaftale åbnes, vises både **Start** og **Slut** med dato og dansk tidszone, også for eksterne aftaler. Tabletvisningen har en skrivebeskyttet detaljedialog ved tryk på en aftale. Der opfindes ikke sluttider for almindelige dato-baserede pligter. Se [skrifttyper og aftaletider](docs/DISPLAY.md).

![Skrifttypevalg med Inter og bevarede skærmindstillinger](docs/screenshots/skrifttype.webp)

![Skrivebeskyttet aftaledetalje med start- og sluttid i dansk tid](docs/screenshots/aftale-tider.webp)

## Skærmbilleder

**Rigtige browseroptagelser af denne apps frontend og Go-backend med fiktive demodata i en ny, midlertidig SQLite-database.** Ingen private familiedata, kalenderforbindelser eller API-nøgler er brugt. Footeren viser derfor `Build demo`.
Optagelserne er ikke et bevis på drift af eksterne integrationer eller fysisk Safari på en iPad.
Dato, kildefilernes hashværdier, browser og billedhashes fremgår af [manifestet](docs/screenshots/manifest.json). [Sådan genoptages billederne](docs/SCREENSHOTS.md).

### Forside i Dag

![FamilieHub med Dag valgt, familiens aftaler og genvejen til alle dagens opgaver](docs/screenshots/kalender.webp)

### Dagens fulde opgaveliste

![Dagens opgaver med både udførte og udestående pligter og uden forsides fire-kortsgrænse](docs/screenshots/opgaver.webp)

### Opgavearkiv og planlægger under Indstillinger

Arkivet er her filtreret på **bord**, så placeringen af planlæggeren umiddelbart under arkivet er synlig.

![Indstillinger med filtreret Opgavearkiv og AI Opgaveplanlægger direkte nedenunder](docs/screenshots/indstillinger.webp)

### Planens startdato og godkendelse

| Vælg startdato og opgaver | Gennemgå fordelingen før lagring |
| --- | --- |
| ![AI Opgaveplanlægger med eksplicit startdato og datogenveje](docs/screenshots/planlaegger.webp) | ![Planforslag med opgavefordeling og belastningsoversigt](docs/screenshots/planforslag.webp) |

### Pauseskærmens indstillinger

![Indstillinger for pauseskærm med særskilt tidsrum fra 20.00 til 07.00](docs/screenshots/skaermindstillinger.webp)

![Manuel afprøvning af FamilieHubs mørke pauseskærm](docs/screenshots/nattilstand.webp)

### Telefon

| Dag som startvisning | Ugevisning rullet til søndag |
| --- | --- |
| ![FamilieHub dagsvisning i en smal mobilbrowser](docs/screenshots/iphone.webp) | ![FamilieHub ugekalender med søndag synlig på telefon](docs/screenshots/iphone-sondag.webp) |

### Quickstart og sammenklappelige indstillinger

![Quickstart med deltagere og startperson pr. opgave](docs/screenshots/quickstart.webp)

![Fire ugers turnus og gennemgang af eksisterende serier](docs/screenshots/turnusforslag.webp)

![Indstillinger med sektionerne foldet sammen](docs/screenshots/settings-folded.webp)

## Integrationer og adgang

### Kalender

Home Assistant er **valgfri**, ikke et krav for alle eksterne kalendere.
**Indstillinger → Direkte kalenderforbindelser** understøtter Google Kalender, Microsoft 365, iCloud/CalDAV og ICS-feeds. Google/Microsoft kræver egen OAuth-konfiguration; iCloud bruger en kalenderadresse og en app-specifik adgangskode. Eksterne forbindelser er skrivebeskyttede. Lokale FamilieHub-aftaler skrives ikke tilbage til Google/iCloud/Microsoft.

Aftalens detaljevisning viser, om kilden er **Home Assistant** eller en **direkte kalenderforbindelse**. Brug kun én kilde til samme kalender; parallelle HA- og ICS-forbindelser bliver ikke automatisk slået sammen. Private ICS-adresser må ikke lægges i GitHub eller screenshots.

Home Assistant kan bruges via `HA_URL`, `HA_TOKEN` og `HA_CALENDARS`. Forbindelsen skal virke fra **FamilieHub-serveren**, ikke kun fra brugerens telefon eller browser. Brug en privat forbindelse til HA frem for at eksponere HA direkte.

Kalendere kan knyttes til en standardperson. Person-tags i aftaletitler, fx `#Maja #Sport Træning`, kan angive farve/tilhørsforhold; flere personer kan få en delt farvestribe. Kategorier omfatter Sport, Skole, Arbejde, Hjemme, Familie, Fritid, Privat og Legeaftale. Tags ændrer ikke den eksterne kalender.

### AI og påmindelser

Konfigurér frivilligt OpenAI API, Claude/Anthropic eller en OpenAI-kompatibel server under **Indstillinger → AI og påmindelser**. Indtast udbyderens API-modelnavn og eventuel nøgle; et chatabonnement er ikke i sig selv en API-nøgle.
Planlægning og gentagelser fungerer uden AI. Ved fejl i AI-påmindelser bruges almindelig tekst. Start ikke fejlfinding ved at slette familiens data.

Personlige beskeder kan bruge Home Assistant, Web Push eller e-mail. SMTP konfigureres under Indstillinger; remote SMTP kræver kryptering. Web Push afhænger af browser/enhed og tilladelser. iPad Air 2 understøtter ikke den nyere iOS Web Push-funktion; e-mail er et alternativ.
Påmindelser kan aktiveres med et valgt tidspunkt og deduplikeres over genstarter. Hele-uge-opgaver håndteres som én forekomst; daglige opgaver hver for sig. Lokale legeaftaler kan desuden have en afhentningspåmindelse.

### Tablets og skærme

Alle tablets bruger **`/tablet`** på FamilieHubs eksisterende HTTPS-adresse.
Under **Indstillinger → Tablets og skærme** opretter administratoren hver tablet
med navn, standardfilter og valgfri ret til at afkrydse dagens opgaver. Indtast
den viste engangskode på tabletten inden ti minutter. Der er ingen permanent
adgangsnøgle i URL'en. Parring afslutter et almindeligt login på samme browser.

Tabletten viser dagens kalender og hele opgavelisten. Datoer kan bladres, men
kun dagens opgaver kan afkrydses, og kun med den udtrykkelige rettighed. Ingen
redigering af opgaver, aftaler, planer, konti eller integrationer er tilladt.
Tema, personfilter og pauseskærm kan indstilles pr. tablet. Filteret er ikke en
privatlivsgrænse: en godkendt tablet kan vise hele familiens overblik.

Adgangen fornyes ved kontakt, udløber efter 30 dage uden kontakt og kræver under
alle omstændigheder ny parring efter 180 dage. **Fjern adgang** spærrer kun den
valgte tablet. **Ny engangskode** afbryder den gamle forbindelse. En slettet cookie,
privat browserfane eller separat hjemmeskærmsapp kan kræve ny parring; åbn derfor
helst hjemmeskærmsgenvejen før parring. Se [tabletvejledningen](docs/TABLETS.md).

![Godkendt tablet med dagens aftaler og fuld opgaveliste](docs/screenshots/tablet.webp)

![Administratorens oversigt over godkendte tablets](docs/screenshots/tablets-settings.webp)

### Logins og MCP

Administrator bruger `APP_PASSWORD` og tomt brugernavn eller `admin`. Under **Brugere og login** kan administrator oprette individuelle konti, deaktivere dem og nulstille koder. Medlemmer kan skifte egen kode. Alle indloggede familiemedlemmer har adgang til den fælles familievisning; det er ikke en flerlejerløsning med privat kalender pr. konto.

Loginbeskyttelsen tillader otte fejlslagne forsøg pr. normaliseret kontonavn i et
fast femminuttersvindue. En vellykket login nulstiller kontoens fejltæller.
Et separat loft på 120 kontrollerede loginforsøg pr. server-synlig IP og fem
minutter begrænser misbrug. Parring har sit eget loft på 20 forsøg pr. IP og fem
minutter. Afviste forespørgsler forlænger ikke vinduet. `Retry-After` og nedtælling
viser ventetiden. Proxyheaders bruges ikke ukritisk til at identificere en IP.

[MCP-adgang](docs/MCP.md) er slået fra som standard. Administrator kan oprette OAuth-klienter med PKCE og begrænsede scopes, godkende og tilbagekalde adgang. Værktøjerne læser familie-/opgaveoplysninger og kan med skriverettighed forhåndsvise og anvende en godkendt planflytning. De giver ikke vilkårlig SQL- eller hemmelighedsadgang.
Planflytning bevarer opgave-id'er og rotation, afviser afkrydset historik og beskytter mod gentagne kald. Den kan også udføres direkte i appens administrative side uden ekstern MCP-klient.

## Kom i gang

### Lokal udvikling og Codex

Krav: **Go 1.23+**, CGO, C-compiler, SQLite-developmentpakke og **Node 22+** til browserregressionstests. Python/Playwright er kun nødvendige til screenshots.

```sh
git clone https://github.com/kw-aficionado/familiehub.git
cd familiehub
sh scripts/setup-dev.sh
sh scripts/check.sh
go build -o familiehub .
```

Angiv en stærk adgangskode i det lokale miljø, og start med en **separat udviklingsdatamappe**:

```sh
APP_URL=http://localhost:8080 DATA_DIR=./data-dev ./familiehub -listen 127.0.0.1:8080
```

`APP_PASSWORD` skal allerede være sat i miljøet (mindst 12 tegn). Commit aldrig adgangskoden, data eller `session.key`.
Se [Codex-overdragelsen](docs/CODEX.md) og [projektreglerne](AGENTS.md) for arbejdsgang, projektbeslutninger og første prompt.
Tilføj den eksisterende repositorymappe som projekt i Codex; der skal ikke oprettes et nyt FamilieHub-repository eller flyttes produktionsdata.

### Docker og Yggdrasil

Eksisterende image: **`ghcr.io/kw-aficionado/familiehub:0.1.1`**. Rune: [`rune/familiehub.yaml`](rune/familiehub.yaml).
Dette er én container, ikke en Docker Compose-stack.

```sh
docker run -d --name familiehub -p 8080:8080 \
  -e APP_PASSWORD \
  -e APP_URL=http://localhost:8080 \
  -v familiehub-data:/data \
  ghcr.io/kw-aficionado/familiehub:0.1.1
```

Forudsætning: `APP_PASSWORD` er eksporteret i shellens miljø. Brug HTTPS og en passende `APP_URL` ved ekstern adgang.
GHCR-pakken skal kunne hentes offentligt, eller Yggdrasil skal have registry-adgang.
I Yggdrasil importeres repository `kw-aficionado/familiehub`, mappen `rune`, branch `main`.
Opret serveren én gang med vedvarende `/data`, angiv indstillingerne, og aktivér ønsket netværk/HTTPS og autostart.

| Variabel | Formål |
| --- | --- |
| `APP_PASSWORD` | Administratoradgangskode, mindst 12 tegn. Hemmelig. |
| `APP_URL` | Den faktiske adresse, som bruges til appen; HTTPS ved ekstern adgang. |
| `DATA_DIR` | Datamappe; Docker bruger `/data`. |
| `HA_URL` | Valgfri Home Assistant-baseadresse, tilgængelig fra serveren. |
| `HA_TOKEN` | Valgfri HA-hemmelighed; aldrig i frontend eller Git. |
| `HA_CALENDARS` | Valgfri kommasepareret liste af `calendar.*`-entities. |

### Opdatering og backup

Push til `main` starter både test og Docker-publicering. **Kontrollér publiceringens grønne resultat**, ikke kun testjobbet, før opdatering.
`0.1.1` er i det eksisterende udviklingsflow et mutable tag. Opdatér/træk imaget og genstart **den eksisterende server**, og kontrollér build-hashen nederst i appen eller via `/api/version`.
En lokal test eller GitHub-merge er ikke bevis på, at produktionsserveren allerede kører den nye kode.

**Behold samme datavolumen. Brug ikke Wipe.** Backup skal indeholde både `familiehub.sqlite` og `session.key`. Sessionsnøglen bruges også til beskyttede integrationsoplysninger; tab af nøglen kan gøre dem ulæselige.
Stop appen før en almindelig filbaseret SQLite-backup/restore for at få en konsistent kopi. Brug kun en understøttet SQLite-backupmetode til hot-backup.

## Test og dokumentation

```sh
sh scripts/check.sh
```

Kommandoen kører Go-tests, race-tests, alle Node-regressionstests, syntakskontrol af alle browser-JavaScriptfiler og et midlertidigt build.
Skærmbilleder kan regenereres med [det isolerede demoscript](docs/SCREENSHOTS.md).

- [Codex og udvikleroverdragelse](docs/CODEX.md)
- [MCP, OAuth og planflytning](docs/MCP.md)
- [Startdato og rotation](docs/PLANNER-START.md)
- [Pauseskærmens tidsrum](docs/SCREENSAVER.md)
- [Skærmbilleder og proveniens](docs/SCREENSHOTS.md)
- [Roadmap](ROADMAP.md)

### Afgrænsninger

Appen kræver forbindelse til backend; der er ingen komplet offline-cache.
Eksterne kalendere er læsning, ikke tovejssynkronisering. Der er ingen færdig ChoreOps-adapter eller dedikeret Nest Hub-castskærm.
Aldersstyret planlægning, fraværsstyring og en fuld samtalebaseret agent er ikke færdige funktioner i denne udgave.
Chromium-regressionstests og screenshots erstatter ikke fysisk afprøvning på iPadOS 15, ægte pushlevering eller godkendelse hos eksterne kalender-/AI-udbydere.
