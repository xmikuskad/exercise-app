# Testy Exehel v prehliadači

Po zostavení cez `python src/build_fitcamp.py` spusti z koreňa repozitára s Node.js 22 alebo novším. Chromium runner používa nainštalovaný Playwright Chromium; lokálne ho môžeš prepísať cez `CHROME_BIN`.

```sh
npm ci
npx playwright install chromium firefox webkit
npm run test:chromium
npm run test:smoke -- firefox
npm run test:smoke -- webkit
node tests/check_fitcamp.mjs --finish-only
node tests/check_finish_firefox.mjs
node tests/check_workout_sync.mjs
node tests/check_fitcamp.mjs --visual-audit
```

`npm run test:chromium` spustí hlavnú regresnú sadu aj dvojtabový test súbežných zmien. Smoke testy vo Firefoxe a WebKit-e otvoria aplikáciu, uložia sériu, ukončia tréning, obnovia stránku a exportujú/importujú JSON. GitHub Actions spúšťa tieto kontroly pri každom pull requeste do `main`; pri zlyhaní uloží snímku a logy do artefaktu. Rozhodujúce ovládacie prvky v hlavnej sade testuje prehliadač skutočným kliknutím, takže zachytí aj prekryté alebo skryté tlačidlá. Prehliadače používajú izolované profily s fiktívnymi dátami.

### Manuálna kontrola na fyzickom iPhone

Playwright WebKit nie je Safari na iPhone. Na fyzickom iPhone treba pred vydaním v Safari overiť a do PR uviesť verziu iOS/Safari a výsledok týchto krokov:

1. Otvoriť publikovanú aplikáciu, začať voľný tréning, zapísať sériu a ukončiť tréning.
2. Obnoviť stránku a skontrolovať, že tréning aj séria zostali v histórii.
3. V Správe dát stiahnuť zálohu JSON, vymazať lokálne dáta aplikácie, načítať zálohu z aplikácie Súbory a overiť obnovený tréning.
4. Spustiť vstavanú ukážku cviku, odísť z detailu tlačidlom Späť a vrátiť sa; video má zostať pozastavené.
5. Skontrolovať, že tlačidlá a formulárové polia reagujú na dotyk, stránka sa vodorovne neposúva a obsah rešpektuje výrez obrazovky.

| Oblasť | Automaticky pokryté scenáre |
| --- | --- |
| Tréning | Voľný tréning, štart zo šablóny, pokračovanie podľa plánu, upozornenie na prekryv a zapojenie svalov |
| Súbeh kariet | Zlúčenie zmien rôznych sérií a potvrdenie pri konflikte tej istej série v dvoch kartách |
| Prístupnosť katalógu | Odkaz na cvik, fokus nadpisu, Tab, Back/Forward, obnovenie filtra a postupnosť nadpisov |
| Výber cvikov v pláne | Počet dostupných výsledkov, postupné zobrazenie všetkých cvikov, dotyková hlavička aspoň 44 px s dlhým názvom, viditeľný fokus, oddelenie polí a tlačidiel a ochrana pred duplicitami |
| Ukončenie | Pokračovať v tréningu, opraviť neúplnú sériu, uložiť posledný cvik, ukončiť bez neho, vynechať prázdny tréning, ukončiť plán bez spustenia ďalšieho cviku a obnoviť uloženú históriu |
| Zápis a história | Automatické uloženie rozpísaných sérií, načítanie predošlých hodnôt, kopírovanie série, oprava historickej série s Uložiť/Zrušiť a validáciou, zachovanie ID a dátumu, desatinná čiarka, výdrž a jednostranný zápis |
| Plány a história | Predpripravené zostavy, vlastný plán, premenovanie so zachovaním identity, zrušenie a potvrdenie odstránenia, zachovanie otvoreného konceptu, aktívneho aj ukončeného tréningu a šablón po odstránení aj obnove stránky, šablóna z histórie, výmena aktívneho aj nasledujúceho cviku, ochrana rozpracovaných dát, pridanie z anatomickej mapy bez duplicít, výkon a pokrytie |
| Porovnanie výkonu | Rovnaké opakovania, rovnaká váha, chýbajúce obdobie, hranice dátumov, časová výdrž, dopomoc, oddelené strany a zachovanie údajov |
| Týždenný objem | Hranice kalendárneho týždňa, zapísané priame série, opakovaný prekryv, pomocné zapojenie, staré záznamy bez sérií a odporúčania podľa vlastnej histórie |
| Ukážky a rozcvička | Pozastavenie ukážky pri odchode z detailu aj cez Späť so zachovaním pozície, existujúci prepínač ukážky, 18 rozcvičovacích variantov a uloženie výberu |
| Katalóg | Vyhľadávanie, zobrazenie cviku a kontrola videí |
| Detail a anatómia | Spoločná sekcia Technika s mapou, pôvodný odkaz na svaly, návrat zo súvisiaceho cviku a zachovanie konceptu, navigácia v Pomoci, klik na schématickú oblasť pri lopatke, svaly iba v zozname a priamy cvik na vnútorné stehná |
| Údaje a zobrazenie | CSV, JSON, staršia záloha, odmietnutie poškodenej zálohy bez zmeny údajov, posun predvoleného dátumu po polnoci pri zachovaní ručne zvoleného dátumu, zúžený 320 px viewport pri zadávaní série a kontrola chýb stránky |

Pri inom umiestnení prehliadača nastav `CHROME_BIN` alebo `FIREFOX_BIN`. Firefox musí podporovať WebDriver BiDi. S `FITCAMP_TEST_URL` sa scenáre spustia proti nasadenej adrese. Snímky a profily sa ukladajú do ignorovaného priečinka `.test-artifacts/`.

Vizuálna kontrola zachytí obrazovky v šírkach 320, 390 a 1280 CSS px. Priečinok určuje `EXEHEL_AUDIT_LABEL`, napríklad `before` alebo `after`. S `EXEHEL_AUDIT_ILLUSTRATIONS=1` sa uložia aj statické ukážky cvikov. [Zistenia z kontroly](../product/UI-AUDIT.md).
