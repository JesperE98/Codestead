# Plan: synk av framsteg via en synkmapp

Status: byggd (i `ts/packages/sync` och hubben). Skrivet 2026-11-27. Synken gick först mot Supabase med konto och
inloggning via e-post (etapp 2–4, 2026-11-30). Den 2026-12-01 byttes servern mot en mapp som eleven väljer, och allt
som hörde till Supabase togs bort.

## Mål

En elev får samma framsteg på alla sina datorer: klarade uppgifter, prov, XP, utmärkelser och dagar i rad, plus koden
i GP:s inbyggda editor och terminalens filer i Codestead Linux. Utan konto, utan egen server och utan att Codestead
sparar något om eleven. Allt ska fortsätta fungera precis som i dag utan synkmapp och utan nät.

**Inte med:** elevens egna projektmappar på disken (GP:s "öppna i din IDE"), delning mellan elever och lärarvy.

## Hur det fungerar i dag

- Varje verktyg sparar små JSON-filer i `%APPDATA%\Codestead\<verktyg>\` (`~/.config/Codestead/<verktyg>/` på
  Linux) genom gränssnittet `Storage` (`ts/packages/ui/src/Storage.ts`), med `FileStorage` i varje app.
- Filerna har samma form som de gamla C#-apparna skrev, och tester kontrollerar det byte för byte. **Synken får inte
  ändra filernas format.** All synkdata läggs därför i egna filer.
- Hubben startar verktygen som egna processer (`ToolStore.spawn`) och vet när de avslutas.

## Upplägg

1. **Eleven väljer en synkmapp i hubben** (Inställningar → Synk): en mapp som en molntjänst håller i takt mellan
   datorerna, samma mapp på varje dator. Hubben synkar alla verktyg. Verktygen själva ändras inte.
2. **Molntjänsten flyttar filerna, hubben slår ihop dem.** Hubben skriver verktygens filer som de är i
   `<synkmapp>/<verktyg>/<namn>.json` och läser det andra datorer har skrivit där.
3. **Synken läser och skriver verktygens vanliga filer** när verktyget inte körs: när hubben startar, precis innan
   ett verktyg öppnas, när det har stängts och med jämna mellanrum.
4. **Sammanslagning i tre steg i stället för att skriva över.** Hubben sparar den senast synkade versionen av varje
   fil (basen) och jämför både den lokala versionen och den i synkmappen med basen. Det som har ändrats på var sida
   tas med. Då kan man spela offline på två datorer utan att tappa något, och "Radera alla framsteg" fungerar ändå.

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

Basen `B` är den senast synkade versionen, `L` den lokala och `R` den i synkmappen. För varje fält gäller:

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
- **Första synken på en dator** har ingen bas, så allt från båda sidor slås ihop. Inget går förlorat.

Sammanslagningen är rena funktioner utan filer och nät, och det är där testerna läggs.


## Synkmappen

- **Innehåll:** `codestead-linux/state.json`, `codestead-linux/shell.<distribution>.json`, `codestead-gp/state.json`
  och `codestead-gp/project.*.json`, var och en exakt som verktyget skrev den. Bara de filer som tabellen ovan
  nämner.
- **Revision:** en vanlig mapp har inga versionsnummer, så en fils revision är en hash av dess text (`revisionOf` i
  `FolderBackend.ts`, 52 bitar av SHA-256). Den ändras när en annan dators version kommer fram. Innan hubben skriver
  läser den filen igen. Har den ändrats sedan den lästes slås den ihop på nytt i stället för att skrivas över.
- **Skrivning:** hubben skriver till en dold tillfällig fil och byter sedan namn på den, så att molntjänsten aldrig
  ser en halv fil.
- **Två datorer som skriver samtidigt** lämnas åt molntjänsten. Antingen vinner den ena, eller så blir det en
  konfliktkopia som `state (1).json`, och den låter hubben vara. Båda datorerna har kvar sina egna filer, så nästa
  synk slår ihop dem igen och inget går förlorat.
- **Om mappen inte går att nå** (en enhet som inte är ansluten, en mapp som har flyttats) skriver hubben ingenting
  och visar det med statusikonen. Den försöker igen nästa gång.
- **Hubbens egen datamapp** går inte att välja, inte heller en mapp i eller runt den, eftersom synken då skulle
  skriva verktygens filer över sig själva.
- **Basen** sparas i `<datamapp>/sync/<hash av synkmappens sökväg>/<verktyg>/base/<namn>.json`, skild från
  verktygens mappar, och säkerhetskopiorna bredvid i `backup`. Byter eleven mapp eller slutar synka tas
  `<datamapp>/sync` bort, och nästa mapp börjar med en första synk. Filerna i synkmappen och på datorn finns kvar.
- Valet sparas i hubbens mapp som `sync.json`.

### Molntjänster

| Tjänst | Windows | Linux |
|---|---|---|
| Google Drive | Google Drive för datorn (mappen `G:\Min enhet`) | Ingen officiell app. `rclone mount`, eller Insync som kostar pengar. GNOME:s Google-konto fungerar dåligt för vanliga filer |
| Dropbox | Officiell app | Officiell app |
| OneDrive | Inbyggd | Ingen officiell app. Klienten `onedrive` (abraunegg) eller `rclone` |
| Nextcloud | Officiell app | Officiell app |
| Syncthing | Ja | Ja. Synkar direkt mellan datorerna, utan moln |

Inställningar där filerna bara hämtas när de behövs (strömning i Google Drive, filer på begäran i OneDrive) fungerar
också. Filerna är små och hämtas när hubben läser dem.

## Integritet

Codestead sparar ingenting om eleven och har ingen server. Filerna ligger i elevens egen molntjänst, under dess
villkor. Synken behöver inget konto, ingen e-postadress och ingen integritetspolicy.

## Gränssnitt i hubben

- **Inställningar → Synk:** utan mapp syns en kort förklaring och **Välj mapp …**. Med mapp syns sökvägen,
  "Senast synkat …", **Synka nu**, **Byt mapp …** och **Sluta synka**.
- En liten **statusikon** sitter bredvid inställningsknappen när en mapp är vald. Den visar att det är synkat, att det
  synkar, att mappen inte går att nå eller att några filer inte gick att synka, och den öppnar inställningarna.
- Efter den första synken med en mapp visas en kort ruta om synken hämtade något: "Dina framsteg från dina andra
  datorer har hämtats".
- Alla texter finns på alla 7 språk.

## När synken körs

- **När hubben startar** och **när en mapp väljs**: alla verktyg.
- **Precis innan ett verktyg öppnas**: det verktyget. Hubben väntar högst 10 sekunder, så att en långsam molnenhet
  inte stoppar verktyget. Startar verktyget medan synken fortfarande pågår skriver synken ingen fil under det; filen
  slås ihop igen nästa gång.
- **När verktyget har stängts**: det verktyget, så att det eleven har gjort kommer till mappen.
- **Var 15:e minut** medan hubben körs, och när eleven väljer **Synka nu**.
- Ett verktyg som körs hoppas alltid över. En synk körs i taget.
- `profile.json` synkas inte. Kortet i hubben visar därför nivån från andra datorer först när verktyget har öppnats
  och räknat fram den igen. Rutan säger det.

## Kodens struktur

- **`ts/packages/sync`:**
  - `merge/LearningStateMerge.ts`: sammanslagningen ovan.
  - `merge/WholeFileMerge.ts`: den senast ändrade vinner, och den andra sparas som säkerhetskopia.
  - `SyncEngine.ts`: går igenom varje verktygs filer, läser basen, hämtar, slår ihop, skriver lokalt och lägger
    resultatet i synkmappen.
  - `SyncBackend.ts`: gränssnittet, med `MemoryBackend` för tester.
  - `FolderBackend.ts` och `NodeFolder.ts`: synkmappen och verktygens mappar på disken. De finns i
    `@codestead/sync/node`, eftersom de behöver `node:fs`.
- **Hubben:**
  - `src/core/HubSync.ts`: när synken körs och vad fönstret visar. Huvudprocessen (`electron/main.ts`) håller reda på
    synkmappen och på vilka verktyg som körs, och säger till före start och efter att verktygen har stängts.
  - Synkavsnittet i `MainWindow.Settings.tsx` och statusikonen i `MainWindow.Layout.tsx`.
- **Tester:**
  - `FolderBackendTests` med riktiga mappar, bland annat två datorer som delar samma synkmapp.
  - `HubSyncTests` med `MemoryBackend`.
  - `MainWindowTests`.
  - End-to-end-testet `ts/apps/hub/e2e/sync.test.ts`: den byggda hubben väljer en mapp, hämtar och lämnar framsteg,
    visar rutan och synkar ett verktyg precis innan det öppnas.

## Öppna frågor

1. **Kan verktygen startas utan hubben**, till exempel från en egen genväg? I så fall synkas de först nästa gång
   hubben körs. Räcker det, eller ska verktygen själva kunna synka i en senare version?
2. **Ska språk och tema synkas**, eller ska de höra till datorn som hubbens övriga inställningar?
3. **Konflikter i editorkoden** (`project.*.json`): räcker "den senast ändrade vinner, den andra blir
   säkerhetskopia", eller ska eleven få välja?
4. **De gamla C#-apparna** får ingen synk. Är det okej?
