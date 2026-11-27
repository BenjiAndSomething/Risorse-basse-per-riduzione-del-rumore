# Compilare VoxPura in `.exe` su Windows (Tauri v2)

Questo progetto è già configurato con Tauri v2 (`src-tauri/`) per ottenere un eseguibile Windows leggerissimo:
- usa **WebView2** già integrato in Windows 10/11 (nessun browser Chromium duplicato in RAM);
- include l'**icona nella tray di sistema**: chiudendo la finestra (`X`), VoxPura continua a lavorare in background con consumo minimo;
- disattiva il throttling in background di WebView2 così il filtro vocale resta fluido anche quando è ridotto a icona.

## Prerequisiti su Windows (una sola volta)
1. **Node.js** (v20+)
2. **Rust** (da [rustup.rs](https://rustup.rs/))
3. **Visual Studio Build Tools** con il carico *"Sviluppo di applicazioni desktop con C++"* (richiesto da Rust su Windows)

## Comandi per generare il `.exe`
Nella cartella principale del progetto:

```powershell
npm install
npm run tauri:build
```

Al termine della compilazione troverai:
- Eseguibile standalone: `src-tauri\target\release\voxpura.exe`
- Installer Windows: `src-tauri\target\release\bundle\nsis\VoxPura_0.1.0_x64-setup.exe`

Per avviare l'app in modalità sviluppo desktop:

```powershell
npm run tauri:dev
```

## Usare il microfono pulito su Discord, OBS o Zoom
1. Installa un cavo audio virtuale gratuito su Windows (es. **VB-Cable**).
2. In **VoxPura**, sotto **Dispositivo di Uscita (Output)** seleziona `CABLE Input`, clicca **Testa Output** e poi **Imposta come Predefinito** (attiva anche **Ascolto Live** se vuoi inviare la voce elaborata in tempo reale al cavo virtuale).
3. Su Discord, OBS o Zoom scegli `CABLE Output` come microfono di ingresso.
