# Integritet i Codestead

*På engelska: [PRIVACY.md](PRIVACY.md).*

Codesteads verktyg fungerar utan konto. Allt nedan gäller bara om du loggar in under **Inställningar → Konto** i
Codestead-hubben, så att dina framsteg följer med mellan dina datorer.

## Vad som sparas

- **Din e-postadress**, så att du kan logga in. Dit skickar vi en sexsiffrig kod; det finns inget lösenord.
- **Dina framsteg i verktygen:** vilka lektioner och uppgifter du har gjort, dina inställningar i verktygen (till
  exempel språk), koden du skriver i Codestead GP:s editor och filerna du gör i Codestead Linux terminal.
- **För varje fil:** när den senast ändrades och vilket operativsystem den kom från (`win32` eller `linux`). Inte
  datorns namn.
- **Tekniska loggar:** databastjänsten sparar en logg över anropen, med IP-adress, en kort tid för att hålla tjänsten
  igång och säker.

Vi sparar inte ditt namn, visar ingen reklam, följer inte vad du gör utöver inloggning och synk, och säljer eller
delar inte dina uppgifter.

## Varför

Bara för att logga in dig och hålla dina framsteg lika på alla dina datorer. Den rättsliga grunden är att du har bett
om tjänsten (GDPR artikel 6.1 b).

## Var

- Uppgifterna sparas hos [Supabase](https://supabase.com) i ett datacenter i EU.
- Inloggningskoden skickas av en e-posttjänst för vår räkning.

Dina framsteg kan bara läsas med din egen inloggning: databasen låter varje konto se bara sina egna rader. De som
driver Codestead kan komma åt databasen för att sköta den, men tittar inte på dina framsteg.

## Hur länge

Tills du raderar ditt konto. **Inställningar → Konto → Radera konto** i hubben tar bort din e-postadress och alla dina
framsteg på servern direkt. Framstegen på din egen dator finns kvar. Att logga ut raderar ingenting.

## Dina rättigheter

Du kan fråga vad vi har sparat om dig, få det rättat, få en kopia av det eller få det raderat. Du kan också klaga hos
Integritetsskyddsmyndigheten (IMY, [imy.se](https://www.imy.se)) eller dataskyddsmyndigheten där du bor.

## Kontakt

<!-- TODO före release: vem som är ansvarig och en adress att skriva till. -->
**Kontakt:** fylls i.

*Senast ändrad 2026-12-01.*
