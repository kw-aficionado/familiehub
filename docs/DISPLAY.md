# Skrifttyper og aftalernes start/slut

## Vælg skrifttype

Almindelig app: **Indstillinger → Skærm og nattilstand → Skrifttype**.
Valget gemmes automatisk i den aktuelle browsers eksisterende skærmindstillinger.
Det ændrer ikke andre telefoner eller tablets. Blokeret lager vises som en
fejlbesked; valget virker stadig i den åbne side, men kan ikke loves bevaret.

Parret tablet: Administratoren vælger **Tablets og skærme → Redigér →
Skrifttype** og gemmer. Den enkelte tablet anvender valget ved næste almindelige
opdatering. Der kræves ingen ny parring, og rettigheder, tema og pauseskærm bevares.

Muligheder: System (standard), Inter, Arial og Verdana. Arial/Verdana anvender
installerede systemfonte med fallback, så udseendet kan variere mellem enheder.
Ældre indstillinger uden et fontfelt bruger System. Vilkårlige fontnavne, CSS
eller font-URL'er accepteres ikke.

## Ydelse og privatliv

Inter v4.1 (upright variable WOFF2) er hentet fra den fastlåste upstream-commit
`e3a3d4c57d5ecc01453a575621882a384c1995a3`. Kilde, SHA-256 og SIL Open Font
License findes i `web/fonts/`. Der bruges ingen Google Fonts eller ekstern CDN
fra browseren. Filen hentes kun, når Inter er valgt, og `font-display: swap`
lader teksten vises med en fallback under indlæsning eller ved fontfejl.

Kun den eksakte, offentlige font-URL med version/checksum har lang cachelevetid.
HTML, JavaScript, API og familiedata får ikke den cachepolitik. Intet ekstra
pollinginterval, AI-kald eller kalenderkald er tilføjet. Første valg af Inter
kræver naturligvis én ekstra lokal fontoverførsel; System kræver ingen.

## Start og slut på kalenderaftaler

Aftalekort viser et tidsinterval. Ved åbning vises **Start** og **Slut** med hver
sin dato, år og dansk tidszone. Aftaler over midnat eller årsskifte viser derfor
slutdatoen eksplicit. Sommer-/vintertid følger Europe/Copenhagen uafhængigt af
enhedens tidszone. Ugyldig eller manglende sluttid vises som **Ikke oplyst**.
Døgnaftalers eksisterende start/slutgrænser vises som leveret af datakilden;
appen udleder ikke en ny heldagsregel eller flytter den eksklusive slutdato.

Eksterne aftaler forbliver skrivebeskyttede. Lokale aftalers eksisterende
redigeringsfelter er uændrede; deres tidsfelter følger fortsat browserens lokale
tid som hidtil, mens den nye læseoversigt udtrykkeligt viser dansk tid.
Almindelige pligter har dato/frister, ikke start/slut-klokkeslæt. Denne ændring
opfinder derfor ingen sluttid eller automatisk afslutning for pligterne.

På `/tablet` åbnes en skrivebeskyttet dialog ved tryk på en aftale. Den bruger
kun titel/start/slut fra den eksisterende sikre tabletrespons; ingen noter,
kalenderlinks eller ekstra kalenderkald. Luk med kryds, Escape eller baggrund.
Tab bliver i dialogen, og fokus returneres til aftalen ved lukning. Sessioner,
personfilter og datoskift bevares; pauseskærmen dækker ikke en åben dialog.

## Verifikation

`sh scripts/check.sh`: Go/race, alle Node-tests, syntaks og prøvebygning.
`python3 scripts/test-display-browser.py --artifacts /tmp/fh-display-review`:
isoleret Go-server, fiktive data, fontvalg/gemning, faktiske fontresponser,
bevarede tablet-rettigheder, fallback uden font, slutdato, tastatur og telefon.
Ekstern kalender er en udtrykkelig fiktiv læsefixture i en rigtig API-respons.
`FH_TEST_BROWSER` kan pege på en lokal Chromium til testen. Der accepteres ikke
produktionsadresse eller eksisterende database. Fysisk iPadOS/Safari er en
separat enhedskontrol; Chromium-testen er ikke et bevis for den.
