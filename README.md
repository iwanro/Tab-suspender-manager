# Tab Suspender & Manager

Extensie Chrome Manifest V3 pentru suspendarea taburilor inactive, organizarea lor pe grupuri și salvarea sesiunilor. Nu necesită pas de build: fișierele din folder se încarcă direct.

## Funcționalități

- **Suspendare manuală**: buton per tab, taburi selectate sau toate taburile din fereastra curentă. Taburile fixate, active, care redau audio, cele cu `autoDiscardable: false`, cele deja suspendate și paginile interne Chrome sunt sărite.
- **Suspendare automată**: alarmă configurabilă între 30 de secunde și 24 de ore. Respectă whitelist-ul de domenii și exclude aceleași categorii de taburi ca suspendarea manuală.
- **Listă de taburi**: căutare după titlu, URL sau domeniu, favicon cu fallback pe inițială, clic pe rând pentru comutarea la tab și închiderea popup-ului.
- **Whitelist rapid**: buton în popup pentru a adăuga sau elimina domeniul tabului activ în whitelist.
- **Grupuri**: grupare după domeniu cu reutilizarea grupurilor existente după titlu și un grupare completă în fereastra curentă.
- **Sesiuni**: salvare manuală cu nume, restaurare în fereastra curentă sau într-o fereastră nouă, ștergere.
- **Duplicate**: detectare după URL exact, cu evidențierea taburilor duplicate în listă.
- **Aspect**: mod întunecat, vizualizare compactă, notificări pentru suspendări.

## Scurtături de tastatură

| Acțiune | Windows/Linux | macOS |
|---------|---------------|-------|
| Suspendă taburile din fereastra curentă | `Ctrl+Shift+S` | `Command+Shift+S` |
| Găsește taburile duplicate | `Ctrl+Shift+D` | `Command+Shift+D` |
| Comută modul întunecat | `Alt+Shift+D` | `Alt+Shift+D` |

Scurtătura pentru duplicate deschide popup-ul și rulează automat detectarea. Dacă `chrome.action.openPopup()` nu este disponibilă sau eșuează, extensia afișează o notificare cu rezultatul.

## Auto-save

Când `autoSaveEnabled` este activ, service worker-ul salvează în `chrome.storage.local` un snapshot al taburilor restaurale din fereastra curentă la creare, mutare, atașare, detașare, închidere, înlocuire sau navigare. La pornirea browserului, snapshot-ul este promovat într-o sesiune marcată `Auto-save`, iar numărul de sesiuni automate păstrate este limitat de `autoSaveLimit` (1-10). Dezactivarea `autoSaveEnabled` șterge snapshot-ul.

## Permisiuni

- `tabs`: citirea și gestionarea taburilor.
- `tabGroups`: gruparea și degruparea taburilor.
- `storage`: setări, sesiuni și snapshot în `storage.local`; timpul ultimei activități și flagul pentru comanda de duplicate în `storage.session`.
- `alarms`: programarea suspendării automate.
- `notifications`: notificări pentru suspendări și pentru fallback-ul comenzii de duplicate.

Toate datele rămân local. Extensia nu face cereri de rețea către alte resurse în afară de favicon-urile furnizate de Chrome pentru taburile deschise.

## Instalare

1. Deschide `chrome://extensions`.
2. Activează **Developer mode**.
3. Apasă **Load unpacked** și selectează acest folder.

Versiunea minimă de Chrome este 120.

## Teste

```bash
npm test
```

Testele folosesc `node:test` și `node:assert` (Node 20+) cu un mock Chrome în memorie din `tests/chrome-mock.mjs`. Nu există dependențe runtime sau de dezvoltare. Chrome ignoră `package.json` și folderul `tests/` la încărcarea extensiei.

## Structura fișierelor

- `manifest.json`: configurația extensiei, permisiunile și scurtăturile.
- `service-worker.js`: suspendare automată și manuală, sesiuni, snapshot auto-save, comenzi și mesaje.
- `popup.html`, `popup.js`, `styles.css`: interfața popup-ului.
- `settings.js`: valorile implicite, normalizarea setărilor și administrarea alarmei.
- `utils.js`: funcții pure pentru URL-uri, whitelist, duplicate și statistici.
- `grouping.js`: grupare după domeniu și degrupare.
- `tests/`: teste unitare și mock-ul Chrome.
