# AI-server via lokalnet eller VPN

Dette gælder **Indstillinger → AI og påmindelser → OpenAI-kompatibel (Ollama mv.)**,
ikke FamilieHubs egen adresse eller MCP-login.

## Adresse

API-baseadressen skal normalt slutte på `/v1`. FamilieHub tilføjer selv
`/chat/completions`. Brug AI-serverens numeriske IP og faktiske port.

Godkendte HTTP-adresser er localhost, loopback, private IPv4/IPv6-adresser samt
RFC 6598-området **100.64.0.0/10**, som blandt andet bruges af Tailscale.
Området går fra 100.64.0.0 til 100.127.255.255; andre 100-adresser godkendes ikke.
Go's `IP.IsPrivate()` dækker ikke RFC 6598, så dette område kontrolleres særskilt.

Et fiktivt eksempel er `http://100.99.20.30:11434/v1`. Det er ikke en server,
der følger med FamilieHub. Almindelige offentlige HTTP-adresser og HTTP-værtsnavne
(også `.local`) afvises fortsat. Brug HTTPS til andre værtsnavne. Brugernavn,
adgangskode, query-parametre og fragmenter må ikke indgå i baseadressen.

## Gemning er ikke en forbindelsestest

Tryk først **Gem AI-indstillinger**, derefter **Test AI-forbindelsen**.
Gemning validerer adressen og gemmer opsætningen uden netværks- eller AI-kald.
Test bruger den gemte opsætning. En tom API-nøgle bevarer den tidligere gemte
nøgle; ryd den kun bevidst, når en ny udbyder ikke skal modtage den.
Modelnavnet skal svare præcist til et modelnavn, AI-serveren faktisk tilbyder.

**FamilieHub-serveren/containeren** skal kunne nå AI-serveren, ikke kun iPad'en
eller computeren. En godkendt URL giver ikke automatisk VPN-adgang, routing eller
firewalltilladelse. En HTTP-adresse i CGNAT-området er ikke i sig selv bevis for
kryptering eller en Tailscale-forbindelse. Brug kun HTTP gennem et betroet LAN
eller en krypteret VPN-rute; brug HTTPS, hvis ruten ikke er betroet.
Begræns adgangen til AI-porten til de relevante maskiner. Eksponér ikke en
ubeskyttet AI-server på internettet for at omgå en netværksfejl.

MCP's HTTPS-krav, loginrettigheder, API-nøglekryptering og afvisning af redirects
ændres ikke. Ingen DNS-opslag, polling, AI-kald eller baggrundsarbejde tilføjes
ved visning eller gemning af indstillingerne.

## Test og afgrænsning

`ai_base_url_test.go` dækker 28 URL-tilfælde inkl. områdegrænser, IPv4-mappet IPv6,
fortsat afvisning af offentlig HTTP samt gem/læs/test gennem appens API med
simuleret AI-transport, login og CSRF. Der kontaktes ingen virkelig AI-server.
Kør `sh scripts/check.sh` for den samlede regressionstest.

Referencer: https://tailscale.com/docs/concepts/tailscale-ip-addresses
og https://pkg.go.dev/net#IP.IsPrivate.
