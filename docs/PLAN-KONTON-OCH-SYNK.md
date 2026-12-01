# Plan: konto med e-post och synk av framsteg (Supabase)

Status: alla fem etapper är byggda. Konton och synk finns i hubben så fort bygget känner till ett Supabase-projekt
(se Konfiguration), annars är de dolda. Kvar innan första releasen med konton: punkterna under "Det du behöver göra".
Skrivet 2026-11-27, etapp 2–4 2026-11-30, etapp 5 2026-12-01.

## Mål

En elev kan logga in med sin e-post och få samma framsteg på alla sina datorer: klarade uppgifter, prov, XP,
utmärkelser och dagar i rad, plus koden i GP:s inbyggda editor och terminalens filer i Codestead Linux. Allt ska
fortsätta fungera precis som i dag utan konto och utan nät.

**Inte med i första versionen:** elevens egna projektmappar på disken (GP:s "öppna i din IDE"), delning mellan
elever, lärarvy och inloggning med Google, Apple eller GitHub.

## Hur det fungerar i dag

- Varje verktyg sparar små JSON-filer i `%APPDATA%\Codestead\<verktyg>\` (`~/.config/Codestead/<verktyg>/` på
  Linux) genom gränssnittet `Storage` (`ts/packages/ui/src/Storage.ts`), med `FileStorage` i varje app.
- Filerna har samma form som de gamla C#-apparna skrev, och tester kontrollerar det byte för byte. **Synken får inte
  ändra filernas format.** All synkdata läggs därför i egna filer.
- Hubben startar verktygen som egna processer (`ToolStore.spawn`) och vet när de avslutas.
- Det finns ingen server. Det enda som pratar med nätet är hubbens uppdateringskontroll mot GitHub.

## Övergripande upplägg

1. **Hubben sköter konto och synk för alla verktyg.** Eleven loggar in en gång, i hubben. Verktygen behöver inte
   ändras i första versionen.
2. **Inloggning med en sexsiffrig kod via e-post** (Supabase Auth, e-post-OTP), utan lösenord. En kod fungerar bättre
   än en magisk länk i en skrivbordsapp, eftersom länken annars måste kunna öppna appen.
3. **Synken läser och skriver verktygens vanliga filer** när verktyget inte körs: när hubben startar, precis innan
   ett verktyg öppnas, när det stängts och med jämna mellanrum.
4. **Sammanslagning i tre steg i stället för att skriva över.** Hubben sparar den senast synkade versionen av varje
   fil (basen) och jämför både den lokala och den sparade versionen med basen. Det som har ändrats på var sida tas
   med. Då kan man spela offline på två datorer utan att tappa något, och "Radera alla framsteg" fungerar ändå.

## Vad synkas

| Fil | Synkas | Hur |
|---|---|---|
| `<verktyg>/state.json` | ja | Sammanslagning fält för fält (se nedan) |
| `codestead-gp/project.*.json` (koden i editorn) | ja | Hela filen, senast ändrad vinner; den andra sparas som säkerhetskopia |
| `codestead-linux/shell.*.json` (terminalens filer) | ja | Som ovan |
| `<verktyg>/profile.json` | nej | Räknas fram av verktyget ur `state.json` |
| `whatsnew.json` | nej | Hör till datorn |
| `codestead-gp/folders.json`, `ide.json`, `mainfiles.json` | nej | Sökvägar på just den datorn |
| `codestead-hub/state.json` | nej | Datorns inställningar (autostart, tray och så vidare) |

## Sammanslagning av `state.json`

Basen `B` är den senast synkade versionen, `L` den lokala och `R` den på servern. För varje fält gäller:

- **Mängder och listor** (`progress`, `checkpoints`, `read`, `hintSeen`, `game.completedChapters`,
  `game.unaided`, `game.solutionSeen` och de andra listorna i `GameState`): en nyckel finns kvar om den finns i
  `L` eller `R`, utom om den fanns i `B` och någon av sidorna har tagit bort den. Så sprids en återställning.
- **Tal där högst gäller** (`exams`, `attempts`, `game.bestStreak`, `game.stats.longestPipe`): om båda sidor
  ändrat tas det högsta, annars den sida som ändrats.
- **Räknare i `game.stats`** (`commands`, `pipes`, `chapterSeconds` och så vidare): det båda sidor räknat sedan
  basen läggs ihop. Har en sida återställts räknas bara det som kommit till efter det. Utan bas (första synken)
  tas det högsta, eftersom det inte går att veta vad sidorna har gemensamt.
- **`game.achievements`:** som en mängd, och vid krock det tidigaste datumet.
- **`game.streak` och `lastActiveDay`:** de tas från den sida som har senast `lastActiveDay`.
- **`game.xp`:** tas inte med i sammanslagningen. Verktyget räknar fram det igen med `GameRules.sync` när det
  startar.
- **`lang`, `theme`, `distro` och `chapter`:** den senast ändrade sidan vinner.
- **Återställning åt båda håll:** om `L` är helt tom jämfört med `B` (eleven har raderat allt) och `R` inte har
  ändrats sedan `B`, blir resultatet tomt. Har `R` ändrats under tiden tas bara det som är nytt i `R` med.
- **Första inloggningen på en dator** har ingen bas, så allt från båda sidor slås ihop. Inget går förlorat.

Sammanslagningen är rena funktioner utan nät, och det är där testerna läggs.

## Datamodell i Supabase

En enda tabell räcker:

Hela schemat finns i `supabase/migrations/20261130120000_documents.sql`. I korthet:

```sql
create table public.documents (
  user_id    uuid        not null references auth.users on delete cascade,
  tool       text        not null,          -- "codestead-gp", "codestead-linux"
  name       text        not null,          -- "state", "project.opengl.introduction"
  content    text        not null,          -- filens text som den är (jsonb skulle sortera om nycklarna)
  revision   bigint      not null default 1,
  device     text,
  updated_at timestamptz not null default now(),
  primary key (user_id, tool, name)
);
-- RLS: eleven läser bara sina egna rader. Ingen får skriva direkt i tabellen, bara genom funktionerna nedan.
```

- **Skrivning med versionskontroll:** en funktion `put_document(tool, name, content, expected_revision)` skriver
  bara om `revision` fortfarande är den hubben läste. Annars hämtar hubben den nya versionen, slår ihop och försöker
  igen. Då kan två datorer aldrig skriva över varandra.
- **Gränser:** högst 1 MB per dokument, högst 2000 dokument per elev, bara kända värden på `tool` och samma
  mönster för `name` som `FileStorage` tillåter (kontrolleras i tabellen).
- **Radera konto:** funktionen `delete_account()` tar bort den inloggade eleven ur `auth.users`. Raderna försvinner
  med `on delete cascade`. Det blev en databasfunktion i stället för en Edge Function: den testas tillsammans med
  resten av databasen och behöver ingen `service_role`-nyckel.
- Migreringarna ligger i `supabase/migrations/` i repot, så att databasen går att återskapa.
- **Tester:** `supabase/tests/documents.test.sql` (pgTAP) kör som två elever, som anonym och utan inloggning.
  CI-jobbet Supabase startar en lokal databas (`supabase db start`) och kör dem (`supabase test db`).
- `supabase/config.toml` beskriver den lokala uppsättningen: inloggning med sexsiffrig kod som gäller i 15 minuter,
  och mejlmallen `supabase/templates/code.html`. Lokalt hamnar mejlen i Supabase-CLI:ts mejlfångare (http://localhost:54324).

## Säkerhet och GDPR

- Appen innehåller bara projektets URL och den publika `anon`-nyckeln. Det är säkert eftersom RLS bara släpper
  igenom elevens egna rader. `service_role`-nyckeln används aldrig i appen.
- Inloggningen sparas krypterad med Electrons `safeStorage` i hubbens datamapp (`account.bin`). Där det inte finns
  någon säker lagring (Linux utan nyckelring) sparas den inte alls, och eleven loggar in igen vid nästa start.
- Projektet läggs i en EU-region, till exempel Stockholm (`eu-north-1`) eller Frankfurt.
- **E-post:** Supabases inbyggda e-postutskick klarar bara några få mejl i timmen och är tänkt för test. Till skarp
  drift behövs egen SMTP (till exempel Resend eller Postmark) med en avsändaradress på en egen domän.
  Supabase har en e-postmall per projekt, så `supabase/templates/code.html` visar koden först och sedan en rad på
  vart och ett av hubbens 7 språk.
- **Integritetspolicy:** [`docs/PRIVACY.md`](PRIVACY.md) (på svenska [`PRIVACY.sv.md`](PRIVACY.sv.md)): vad som
  sparas, varför, var, hur länge, hur man raderar det och vem man kontaktar. Den länkas under Konto i
  inställningarna, på svenska för den som valt svenska och annars på engelska.
- **Radera konto** finns i hubben. Den lokala datan finns kvar på datorn.

## Gränssnitt i hubben

- Under Inställningar finns ett nytt avsnitt, **Konto**. Utloggad: e-postfält, sedan kodfält. Inloggad:
  e-postadressen, "Senast synkad …", **Synka nu**, **Logga ut** och **Radera konto**.
- En liten statusikon visar om synken är klar, pågår eller saknar nät.
- Efter den första synken på en ny dator visas en kort ruta, till exempel "Dina framsteg från andra datorer har
  hämtats".
- Alla texter skrivs på alla 7 språk.

## Kodens struktur

- **Nytt paket `ts/packages/sync`:**
  - `merge/LearningStateMerge.ts`: sammanslagningen ovan.
  - `merge/WholeFileMerge.ts`: senast ändrad vinner, med säkerhetskopia.
  - `SyncEngine.ts`: går igenom varje verktygs filer, läser basen, hämtar, slår ihop, skriver och laddar upp.
  - `SyncBackend.ts`: ett gränssnitt med två implementationer, `MemoryBackend` för tester och `SupabaseBackend`
    (kommer i etapp 3).
  - Basen sparas per elev i `%LOCALAPPDATA%\Codestead\sync\<användar-id>\<verktyg>\base\<namn>.json` (på Linux
    under `~/.local/share/codestead/sync/`), skild från verktygens mappar. Säkerhetskopiorna hamnar bredvid, i
    `backup`. Loggar en annan elev in på samma dator får den egna baser. Raderas kontot tas elevens mapp bort.
- **I `ts/packages/sync/src/supabase/`:** `SupabaseHttp` (tunna `fetch`-anrop), `SupabaseAuth` (kod via e-post,
  förnyelse, utloggning och `delete_account`) och `SupabaseBackend` (tabellen och `put_document`).
- **Hubben:**
  - `src/core/Account.ts`: inloggning, utloggning, sparad session och en färsk token, en förnyelse i taget. Den körs
    i huvudprocessen, och fönstret frågar via IPC.
  - `electron/SessionVault.ts`: sessionen krypterad med `safeStorage`.
  - `src/core/HubSync.ts`: när synken körs (se nedan) och vad fönstret visar. Huvudprocessen (`electron/main.ts`)
    vet vilka verktyg som körs och säger till före start och efter att de stängts.
  - Kontovyn i `MainWindow.Settings.tsx`.
- **Inget nytt beroende:** det blev tunna `fetch`-anrop i stället för `@supabase/supabase-js`. Hubben använder bara
  fem anrop mot Auth och tre mot databasen, och tokenförnyelsen är ett av dem. Allt går att testa med en falsk `fetch`.
- **Konfiguration:** Supabase-URL och `anon`-nyckel byggs in vid bygget (`VITE_CODESTEAD_SUPABASE_URL` och
  `VITE_CODESTEAD_SUPABASE_ANON_KEY`). `release.yml` tar dem från repots variabler (inte hemligheter, eftersom
  nyckeln är publik) `CODESTEAD_SUPABASE_URL` och `CODESTEAD_SUPABASE_ANON_KEY`, och vägrar publicera hubben utan dem. Lokalt går det att ange dem med
  `CODESTEAD_SUPABASE_URL` och `CODESTEAD_SUPABASE_ANON_KEY`, till exempel mot `supabase start`. Utan dem är
  kontofunktionen dold, vilket också gäller utvecklingsbyggen och forkar.
- Spärren `CODESTEAD_HUB_ACCOUNTS=1` från etapp 3 och 4 togs bort i etapp 5.

## När synken körs (etapp 4)

- **När hubben startar** och **när eleven loggar in**: alla verktyg.
- **Precis innan ett verktyg öppnas**: det verktyget. Hubben väntar högst 10 sekunder, så att ett långsamt nät inte
  stoppar verktyget. Startar verktyget medan synken fortfarande pågår skriver synken ingen fil under det; filen slås
  ihop igen nästa gång.
- **När verktyget har stängts**: det verktyget, så att det eleven gjort kommer upp.
- **Var 15:e minut** medan hubben körs, och med **Synka nu** under Inställningar → Konto.
- Ett verktyg som körs hoppas alltid över. En synk i taget.
- **Statusikonen** sitter bredvid inställningsknappen när eleven är inloggad: synkat, synkar, inget nät eller att
  några filer inte gick att synka. Den öppnar inställningarna, där det också står när det senast synkades.
- **Rutan efter första synken** visas när den första synken på datorn för den eleven har hämtat något från servern.
- `profile.json` synkas inte. Kortet i hubben visar därför nivån från andra datorer först när verktyget har öppnats
  och räknat fram den igen. Rutan säger det.
- I kolumnen `device` skrivs bara operativsystemet (`win32` eller `linux`), inte datorns namn.
- **Test:** `HubSyncTests` med `MemoryBackend`. End-to-end-testet `ts/apps/hub/e2e/sync.test.ts` kör den byggda
  hubben mot en liten falsk Supabase (`e2e/FakeSupabase.ts`) på 127.0.0.1. Det loggar in med kod, kontrollerar att
  framsteg hämtas och laddas upp, att rutan visas och att ett verktyg synkas precis innan det öppnas.

## Etapper (en PR var)

1. **Sammanslagning och synkmotor** i `packages/sync`, med `MemoryBackend` och enhetstester. Inget nät och inget
   gränssnitt.
2. **Supabase:** migreringar, RLS, `put_document` och `delete_account`, plus pgTAP-tester som CI kör mot en lokal
   databas.
3. **Inloggning i hubben:** `Account.ts`, kontovyn och sparad session, bakom `CODESTEAD_HUB_ACCOUNTS=1`. Texterna
   finns redan på alla 7 språk, eftersom testerna kräver det.
4. **Synk i hubben:** utlösare, statusikon och rutan efter första synken. End-to-end-testet kör mot en falsk
   Supabase-server i stället för `MemoryBackend`, så att hubbens riktiga anrop också testas.
5. **Text och lansering:** granskning av texterna, integritetspolicy, CI-variablerna i releasebygget, ändringslogg
   för hubben och påslaget som standard.

## Det du behöver göra

- Skapa ett Supabase-projekt i en EU-region. Lägg projektets URL och `anon`-nyckel som variabler i repot
  (Settings → Secrets and variables → Actions → Variables): `CODESTEAD_SUPABASE_URL` och
  `CODESTEAD_SUPABASE_ANON_KEY`. Inte i koden.
- Lägga in databasen i projektet: `supabase link --project-ref <ref>` och sedan `supabase db push` från repots rot.
  Under Authentication behöver kodlängden vara 6 och mejlmallarna för Magic Link och Confirm signup ha samma
  innehåll som `supabase/templates/code.html`.
- Välja en e-posttjänst och en avsändardomän för skarp drift. Supabases egna utskick räcker under utvecklingen.
- Godkänna integritetspolicyns text (`docs/PRIVACY.md` och `PRIVACY.sv.md`) och fylla i vem som är ansvarig och
  vilken kontaktadress som ska stå där.

## Öppna frågor

1. **Kan verktygen startas utan hubben**, till exempel från en egen genväg? I så fall synkas de först nästa gång
   hubben körs. Räcker det, eller ska verktygen själva kunna synka i en senare version?
2. **Ska språk och tema synkas**, eller ska de höra till datorn som hubbens övriga inställningar?
3. **Konflikter i editorkoden** (`project.*.json`): räcker "senast ändrad vinner, den andra blir säkerhetskopia",
   eller ska eleven få välja?
4. **De gamla C#-apparna** får ingen synk. Är det okej?
