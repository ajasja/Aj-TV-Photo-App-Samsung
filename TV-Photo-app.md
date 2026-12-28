# AJ's TV Photos: specification

Status: draft 6, 2026-12-28. Milestones 0 and 1 are done. Version 0.2.0 adds the menus, order, on-screen text, photo index and instant start. Not built yet: choosing what to show, rotating by hand, checking for new photos, USB in the menus, picking folders from a list, menus in Slovenian.
**Starting in a new session?** Read section 10 first. It has the environment, what is already known and the first steps.

AJ's TV Photos (`AjTvPhotoApp`) is a standalone photo slideshow app for Samsung TVs. It reads photos directly from an SMB share or a USB drive, in any folder structure.

Points marked **(verify)** are assumptions to test on a TV.

## 1. Target

The app should work on any Samsung smart TV from 2018 or later, which means Tizen 4.0 and newer.

| TV year | Tizen | Web engine |
|---|---|---|
| 2018 | 4.0 | Chromium 56 |
| 2019 | 5.0 | Chromium 63 |
| 2020 | 5.5 | Chromium 69 |
| 2021 | 6.0 | Chromium 76 |
| 2022 | 6.5 | Chromium 85 |
| 2023 | 7.0 | Chromium 94 |
| 2024 | 8.0 | Chromium 108 |
| 2025 | 9.0 | Chromium 120 |
| 2026 | 10.0 | Chromium 130 |

Source: [Samsung's web engine specifications](https://developer.samsung.com/smarttv/develop/specifications/web-engine-specifications.html).

- **One package for all TVs.** The code is written for Chromium 56 and checks for features instead of TV models.
- **Test TV:** Samsung UE50TU7022KXXH (2020, Tizen 5.5). Other models are supported by design, but count as untested until someone tries them.
- **Screens:** Full HD, 4K and 8K, LCD and OLED.
- **Not supported:** TVs from 2017 and earlier.
- **Installation:** sideloaded with Developer Mode. Some TVs accept a Tizen certificate, others need a Samsung certificate, which requires a Samsung account.

**Nothing about one home is built in.** Server, share, folders and accounts are all settings. The app assumes nothing about folder names, folder depth, file names or the number of photos.

## 2. Scope

**In version 1**

- SMB shares and USB drives
- JPEG, PNG, WebP and BMP, plus the first frame of GIF
- Everything in section 3

**Not in version 1**

- HEIC photos (skipped and counted, see section 9)
- Video, music, Google Photos and other cloud services
- Editing, renaming or deleting photos: the app never writes to the photo source
- Replacing the TV's own screensaver, or opening by itself when the TV turns on

## 3. Features

### 3.1 Photo source

The photo source is a setting, with no built-in default. It can be changed at any time.

| Setting | SMB | USB |
|---|---|---|
| Location | Server name or IP address | Drive |
| Start folder | **Share and folder** in one field, such as `media/photos/2018`; only the share means all of it | Any folder; default is the top of the drive |
| Advanced, hidden by default | Port (default 445), domain | None |
| Login | User and password, or **Guest** | Not needed |

- Both `/` and `\` separate folders. A pasted `\\server\share\folder` works too.
- **Find shares** lists the shares on a server, and folders are picked from a list, to avoid typing on the remote.
- One source is active at a time. Settings for both are kept, so switching is quick.
- **Test connection** reports the exact problem: server not found, login refused, share not found or folder not found.
- Changing the source or start folder builds a new photo list. The slideshow restarts with the new photos.
- If the source is unavailable, the app says so and keeps retrying. It continues by itself when the source returns.

### 3.2 Folders and selection

- **Any folder structure works:** all photos in one folder, nested folders of any depth, or a mix.
- **Include subfolders:** on by default.
- **No folder exclusions:** the app shows everything under the start folder. Unwanted folders are kept out by choosing the start folder or **Selected folders**.
- Hidden files and folders, and those starting with `.` or `@`, are always skipped.
- **What to show**, one of:
  - All photos
  - Selected folders
  - Selected years and months, by the date the photo was taken
- **Year and month always mean when the photo was taken,** never the folder name.
- Months can be chosen without a year. For example, "December, all years".
- Photos with only an uncertain date (see 3.3) are grouped under "Unknown date".
- Each choice shows its photo count before it is applied.

### 3.3 Order

| Mode | Behaviour |
|---|---|
| **Shuffle** (default) | Every photo is shown once before any repeats. A new order is made for each round. |
| **Date** | By date taken, oldest or newest first |
| **Name** | By folder, then file name. Numbers sort naturally, so `IMG_2` comes before `IMG_10`. |

- The app remembers its position, so reopening it continues instead of restarting.
- **Previous** goes back through the photos actually shown, also in shuffle mode.

**Date taken** is the first of these that exists:

1. EXIF `DateTimeOriginal`
2. EXIF `DateTimeDigitized`
3. A date in the file name, such as `IMG_20180108_184438`
4. The file's modified time, marked as uncertain

Uncertain dates are used for sorting but never shown on screen.

### 3.4 Rotation

- The app reads the EXIF orientation tag and handles all 8 values, including mirrored ones.
- Original files are never changed.
- Newer TV browsers rotate photos themselves. At startup the app checks this with a small built-in test image, so photos are never rotated twice.
- **Up** and **Down** rotate the current photo by hand. The app remembers this for that photo.

### 3.5 New photos

- The app checks for changes at start and then every 15 minutes (off, 5, 15 or 60).
- New photos join the running slideshow without interrupting it. In shuffle mode they are placed among the next 20 photos, so they are seen soon.
- Deleted or moved photos are dropped silently.
- For USB, the app also reacts when a drive is plugged in or removed.

### 3.6 Display

| Setting | Choices | Default |
|---|---|---|
| Time per photo | 5, 10, 15, 30, 60 s, 5 min | 10 s |
| Transition | Crossfade, none | Crossfade, 1.5 s |
| Slow zoom and pan | Off, subtle, strong | Off |
| Fit | Whole photo, fill screen | Whole photo |
| Blurred background (whole photo only) | On, off | On |
| Clock | Off, time, time and date | Off |
| Photo date | Off, date, date and time | On |
| Folder name | Off, on | Off |
| Text position | Any corner | Bottom right |
| Text size | Small, medium, large | Medium |
| Language | Slovenian, English | The TV's language |

- Dates and times follow the chosen language, for example `8. 1. 2018, 18:44` in Slovenian.
- **Blurred background** fills the empty area around the photo with a blurred, darkened version of it. When it is off, the area is black.
- **It is made while the next photo is preloaded,** so both are ready together. It is a small temporary picture in memory, never a file, and is dropped with its photo.
- Changing this setting takes effect at once, on the current and preloaded photos.
- **The background stays still during slow zoom.** Only the photo moves. In **Whole photo** mode the photo starts slightly smaller and grows to full size, so none of it is cut off.
- In a crossfade, each photo fades together with its own background.
- On-screen text moves by a few pixels every few minutes to protect the panel.

### 3.7 Instant start

**Start slideshow when the app opens** is a setting, on by default.

- **On:** the app opens straight into the slideshow, with no menu.
- **Off:** the app opens the main menu, with **Start slideshow** already selected.
- In both cases, the slideshow starts from the saved photo list and checks for changes in the background.
- When no photo list exists yet, the slideshow begins as soon as the first photos are found. It does not wait for the full scan.
- With no photo source set up, the app opens the source settings.

### 3.8 Preloading

- The next photo is loaded, decoded, rotated, and scaled before the current one ends, and its blurred background is made at the same time. The file after it is downloaded in advance.
- The previous photo and its background are kept, so going back is instant.
- There is no loading screen between photos. If the next photo is late, the current one stays on screen.
- A photo that fails or takes over 15 seconds is skipped and logged.

## 4. Remote control

| Button | During the slideshow |
|---|---|
| **OK** or **Play/Pause** | Pause or continue |
| **Left / Right** | Previous or next photo |
| **Up / Down** | Rotate the photo |
| **Info**, or hold **OK** | Show details: file, folder, date, position |
| **Back** | Open the main menu: Start or continue slideshow, What to show, Order, Settings, Exit |

- In menus, the arrows move, **OK** selects and **Back** goes one level up.
- Everything must work with the arrows, **OK** and **Back** alone, because not every remote has the other buttons.

## 5. Technical design

A web app cannot open SMB connections itself. The package therefore includes a small background service that can, which is how Tessel does it. Nothing needs to run on the server.

```text
 NAS (SMB) ──┐
             ├── background service (Node.js) ── http://127.0.0.1 ── web app (screen)
 USB drive ──┘      lists folders,                                  index, order,
                    streams files                                   decoding, display
```

### 5.1 Background service

- Node.js service in the same `.wgt`, written in ES5 without npm packages, because older TVs have a very old Node version (4.4.3 measured on the 2020 test TV).
- Based on Tessel's `service.js`: SMB 2.0.2 and 2.1, NTLMv2 login, guest login and signing.
- **Everything that writes, renames or deletes is removed,** along with DLNA, WebDAV and the LAN relay.
- Added: the modified time in folder listings, which Tessel's service does not return.
- Tizen 9 and later start services in a different way (`wrt:service`). Both ways must be supported.
- USB drives are read through the service too, so both sources share one code path. Samsung's file API is the fallback (verify).

| Request | Result |
|---|---|
| `GET /ping` | Service version and state |
| `POST /connect` | Opens the SMB connection |
| `GET /drives` | USB drives |
| `GET /list?path=` | Name, folder or file, size, modified time |
| `GET /file?path=` | File contents, with byte ranges |

- The service listens only on `127.0.0.1`, port 8137 (Tessel uses 8127).
- Each request needs a random token, so other apps on the TV cannot read the photos. The web app makes the token and claims the service with it before sending any login. The service accepts only the first token after a start.
- USB paths outside the drive mount folder are refused.

### 5.2 Web app

- Plain HTML, CSS and JavaScript that runs on Chromium 56 and later. No framework.
- **Index:** path, size, modified time, date taken, date certainty, orientation and manual rotation, stored in IndexedDB.
- **Scanning:** list folders first, then read only the first 128 KB of each new or changed file for its EXIF data. If that is not enough, read more. At most 3 reads run at once, and showing photos always goes first.
- **Images:** each photo is scaled to the screen size right after decoding. The full-size version is released immediately.
- **Layers:** each slide has two layers, a still background and the photo above it. Slow zoom changes only the photo layer. The crossfade changes the opacity of the whole slide.
- **Background:** the photo is reduced to a small canvas, about 480 × 270, then blurred and darkened once. The graphics chip stretches it to the screen. That takes about 0.5 MB, compared with 8 MB for a Full HD layer. No live CSS blur is used, because that is slow on TVs.
- **Memory:** at most 3 slides are kept: previous, current and next. Only one photo is decoded at a time, because a 24-megapixel photo briefly needs about 100 MB.
- **Very large photos:** the goal is to show photos up to 50 megapixels (verify). Larger ones are skipped and logged, because running out of memory would close the app.
- **Large collections:** the design goal is 50,000 photos (verify). The list is read from storage in parts where needed.
- **Resolution:** Samsung web apps usually draw at 1920 × 1080, which the TV then upscales. The test TV reports 1920 × 1080 with a pixel ratio of 1, so photos are drawn in Full HD there.
- **Animation:** only CSS `transform` and `opacity`, so the graphics chip does the work.
- **Screensaver:** switched off during the slideshow through Samsung's API, and back on when paused for 5 minutes or when the app closes. OLED TVs also need a hidden, silent video, because their panel protection ignores the API.

### 5.3 Package

- **Name shown on the TV:** AJ's TV Photos
- **App ID:** `AjTvPhotos.AjTvPhotoApp`
- **Package ID:** `AjTvPhotos`. Tizen's documentation requires exactly 10 letters or digits, and `AjTvPhotoApp` has 12. The full name is therefore used in the second part of the app ID.
- **File:** `AjTvPhotoApp.wgt`, with `required_version` 4.0
- Privileges: `internet`, `network.public`, `application.launch`, `mediastorage`, `externalstorage`, `filesystem.read` and `tv.inputdevice`. There is no `filesystem.write`.
- A script on the PC builds the `.wgt`. Section 10.4 describes signing and installing. Tizen Studio is not needed.
- Updates must be signed with the same certificate, otherwise the app has to be uninstalled first and its settings are lost.

### 5.4 Security and privacy

- The SMB password is stored in the app's private storage on the TV, without strong encryption. The setup screen recommends an account that can only read the photos.
- The password never appears in logs or on screen.
- The app contacts only the server you configure. It sends no statistics and has no accounts.

### 5.5 Licence

BSD 3 clause

> Based on Tessel by Patrick, https://github.com/PatrickSt1991/tessel-tizen-tv

Tessel is GPL-3.0 from version 1.58.2 on, which does not fit a BSD app. The service is therefore based on the last MIT version, 1.58.1 (commit `42bc2c12015f68fbaecbe26ecf10ae42f8a75b5e`). **Do not copy code from later Tessel versions.** Tessel's MIT notice is in `app/licenses`.

## 6. Settings screen

1. **Photo source:** SMB or USB, connection details, start folder, Find shares, Test connection
2. **What to show:** all, folders, or years and months; subfolders
3. **Order:** shuffle, date or name, and direction
4. **Display:** everything in section 3.6
5. **Start:** start the slideshow when the app opens
6. **Updates:** how often to check, Check now, Rebuild photo list
7. **About:** version, TV model and web engine, photo count, skipped files with reasons, log, licence

Changes apply immediately. There is no Save button, except for the connection details.

## 7. Acceptance tests

Speed figures are targets, not measurements.

| # | Test | Passes when |
|---|---|---|
| 1 | Open the app with a saved list and instant start on | First photo within 5 s of the app appearing |
| 2 | First start with 1,000 or more photos | Slideshow starts within 15 s, before the scan ends |
| 3 | 100 photos at 5 s each | No loading screen or black gap |
| 4 | Photos with all 8 orientation values | All upright, none rotated twice |
| 5 | Shuffle a set of 50 | All 50 shown once before a repeat |
| 6 | Sort by date and by name | Order matches a list made on the PC |
| 7 | Select "December, all years" | Only December photos; the count matches the PC list |
| 8 | Copy a photo to the source during the slideshow | It appears after the next check, without a restart |
| 9 | Turn the blurred background off and on | Black or blurred at once; no stutter in either mode |
| 10 | Disconnect the server for 2 minutes | Message shown, then it continues by itself |
| 11 | Unplug and replug a USB drive | No crash; it continues when the drive is back |
| 12 | Run for 8 hours | No crash, slowdown or TV screensaver |
| 13 | Damaged, empty and wrongly named files | Skipped or shown correctly; the slideshow continues |
| 14 | Compare the photo folder before and after | No file created, changed or deleted |
| 15 | Crossfade with zoom | Looks smooth on the TV, and the background does not move |
| 16 | Open the app with instant start off | The main menu opens; OK starts the slideshow |
| 17 | Switch between SMB and USB, and change the start folder | The new photos appear, with no leftovers from the old source |
| 18 | Flat, deeply nested, mixed and empty folders; names with `č`, `š`, `ž`, spaces and emoji | All photos are found; an empty folder gives a clear message |
| 19 | Run the web part in the oldest browser available for testing | No errors from features that Chromium 56 lacks |

Order, date, rotation and selection logic also gets automated tests that run on the PC, with photo folders generated for the tests.

## 8. Milestones

0. **Check the direct connection to the TV:** follow section 10.4, and choose how to install and debug.
1. **Prove the risky parts on the TV:** a bare app that starts the service, connects over SMB with details typed into a simple form, and shows one large photo with background, crossfade and zoom. It also reports the Chromium and Node versions, the resolution and the memory use.
2. **Working slideshow:** photo source settings for SMB, subfolders, shuffle, rotation, preloading and instant start. Usable every day from here.
3. **Selection and order:** index, dates, sorting, years and months, folders, automatic updates.
4. **Display and settings:** all options, clock, photo date, Slovenian and English.
5. **USB and long-run tests:** USB drives, error handling and the 8-hour test.

Each milestone is installed and tried on the TV before the next one starts. If milestone 1 fails, the fallback is a small read-only web server on the machine with the photos, with the same app on the TV.

## 9. Decisions

**Confirmed by the user**

1. The app is standalone: SMB and USB are read inside the app, with nothing extra on the server.
2. The photo source is a setting, and any folder structure works. Folders are not excluded by name.
3. "Year" means the year the photo was taken.
4. Instant start and the blurred background are settings.
5. The blurred background is made during preloading and stays still while the photo zooms. This needs a small temporary background picture in memory, but no file and no full-size copy.
6. The name is AJ's TV Photos (`AjTvPhotoApp`).
7. The app should work on any reasonable Samsung TV.

**Defaults, used unless the user says otherwise**

1. **Oldest supported TV:** 2018 (Tizen 4.0). Older TVs have much older browsers and would need separate work.
2. **Instant start** and **blurred background** are on.
3. **HEIC photos** are skipped and counted, because the TV cannot show them. Decoding them in the app is possible in theory, but probably slow, and could be tried after version 1.
4. **Whole photo** is the default fit, because filling the screen crops portrait photos heavily.
5. **New photos in shuffle mode** are shown soon after they are found.
6. **One source at a time,** SMB or USB.

## 10. Background for a new session

### 10.1 Why this app

Tessel, a sideloaded media player, can show photos from a NAS, but its slideshow has limits that led to this app:

- One folder at a time, no subfolders
- No shuffle and no playlists for photos
- Ignores EXIF rotation, and does not preload the next photo

The user prefers no extra phone apps and no extra accounts.

### 10.2 Development environment

These values are for development and testing only. **Never build them into the app.**

| Item | Value |
|---|---|
| Test TV | 192.168.0.101, wired, Developer Mode on, Host PC IP 192.168.0.24 |
| PC | Windows 11, 192.168.0.24 on Wi-Fi |
| Test server | TrueNAS, `truenas.hpl.si` = 192.168.0.3, SMB on port 445, share `media`, user `guest` |
| Installer | Apps2Samsung 3.3.1, `C:\Program Files\Apps2Samsung\Apps2Samsung.exe`, logs in its `Logs` folder |
| Certificate | Tizen certificate, accepted by this TV. It is in `%APPDATA%\Apps2Samsung\Certificate\Tizen - Public`, with a backup in `\\truenas.hpl.si\docs\config` |

- IP addresses may change, so check them first.
- Ask the user which folder to test with. The user types the SMB password on the TV. Do not put it in code, logs or this file.
- `guest` can also write to the share, so tests must never write there. Use generated photos in a local folder for automated tests.
- **Tools on the PC:** Git and Docker Desktop (normally stopped). Node.js, Tizen Studio and `sdb` were not found.
- **Python:** plain `python` only opens the Microsoft Store. Use `%APPDATA%\uv\python\cpython-3.12.16-windows-x86_64-none\python.exe`.
- Automated JavaScript tests can run in a browser page, or in Node through Docker. Ask before downloading or installing anything.

### 10.3 What is already proven on the test TV

- Sideloading with the Tizen certificate works, without a Samsung account.
- A sideloaded web app that includes a background service, Tessel, installs and runs.
- Apps2Samsung's debug connection works and can run JavaScript inside a running app.

**Measured on 2026-12-28** with generated photos passed directly to the app:

| Item | Result |
|---|---|
| Web engine and Node | Chromium 69.0.3497.106, Node 4.4.3 |
| Service start | 1.3 s |
| All 8 orientation values | Correct |
| 24-megapixel JPEG, decode and scale | 0.8 to 1.1 s |
| Blurred background | 20 ms |
| Crossfade, no zoom | 55 frames/s, longest frame 51 ms |
| Crossfade, subtle zoom | 33 frames/s, longest frame 106 ms |
| Crossfade, strong zoom | 50 frames/s, longest frame 38 ms |

Each crossfade was measured once, so the differences between the zoom settings are not reliable yet.

**Confirmed by the user on 2026-12-28:** photos from the test server are sharp and upright, the crossfade is smooth, and Left, Right and OK work. The login was signed SMB 2.1. A folder with 1,607 photos is listed in under 0.7 s, and photos download at 6 to 8 MB/s while dates are read in the background.

**Not confirmed yet:** USB access, and how smooth slow zoom looks.

### 10.4 Direct connection to the TV with sdb

`sdb` is Samsung's command-line tool for Tizen devices. [Zencast](https://github.com/crazynomad/zencast) describes installing with it: run `sdb connect <TV_IP>`, sign the package again with your own certificate, then run `sdb install`. If this works, Claude can build, install, start and debug the app without the user clicking through Apps2Samsung.

Do this check first and write the results into the table at the end of this section.

**Step 1: Prepare**

1. The TV is on, and Developer Mode shows this PC's IP address as the Host PC IP.
2. Close Apps2Samsung, so two programs do not use the TV's developer connection at once.
3. Check the port. `TcpTestSucceeded` must be `True`:

```powershell
Test-NetConnection 192.168.0.101 -Port 26101
```

If it is `False`, make sure the TV is really on. If it is, hold the remote's power button until the Samsung logo appears, then try again.

**Step 2: Get `sdb`**

Look for an existing copy first with `Get-Command sdb`. Otherwise ask the user before downloading this official package. Nothing has to be installed, only unzipped:

| | |
|---|---|
| File | `sdb_4.2.36_windows-64.zip` |
| Source | https://download.tizen.org/sdk/tizenstudio/official/binary/sdb_4.2.36_windows-64.zip |
| Size | 1.9 MB (1,899,533 bytes) |

Unzip it into its own folder, such as `C:\tmp\tools\sdb`, and find `sdb.exe` in it.

**Step 3: Connect**

Run these in the folder that contains `sdb.exe`:

```powershell
.\sdb.exe version
.\sdb.exe connect 192.168.0.101
.\sdb.exe devices
.\sdb.exe -s 192.168.0.101:26101 capability
```

It works when `devices` lists the TV as `device`, and `capability` shows `platform_version:5.5`.

| Result | Likely cause |
|---|---|
| Connection refused | Developer Mode has not started. Restart the TV as in step 1. |
| Connection times out | The TV is off, or its IP address changed |
| `failed to connect to remote target` | The Host PC IP on the TV is not this PC's address |
| Listed as `offline` or `unauthorized` | Run `.\sdb.exe disconnect`, then connect again. Check the TV for a message. |

**Step 4: Check what the TV allows**

A retail TV does not give a normal command line, only a few fixed commands. Try these with Tessel, which is already installed:

```powershell
.\sdb.exe -s 192.168.0.101:26101 shell 0 vd_applist
.\sdb.exe -s 192.168.0.101:26101 shell 0 debug madebypatk.vlcweb
```

- The first should list the installed apps (verify).
- The second restarts Tessel in debug mode and prints a port number. Apps2Samsung uses this same command. On TVs older than Tizen 4.0 it needs an extra number at the end.
- Forward that port to the PC, using the number it printed:

```powershell
.\sdb.exe -s 192.168.0.101:26101 forward tcp:9222 tcp:PORT
```

Then open `http://127.0.0.1:9222/json`. It should list the app's page. Section 10.5 explains how to use it.

**Step 5: Install a test app**

`sdb` does not sign packages, so an unsigned `.wgt` will be refused. The Apps2Samsung command-line tool can sign with the existing certificate. Ask before downloading it:

| | |
|---|---|
| File | `Apps2Samsung.Cli-v3.3.1-win-x64.zip` |
| Source | https://github.com/Apps2Samsung/Apps2Samsung/releases/tag/v3.3.1 |
| Size | 35.8 MB (35,829,388 bytes) |
| SHA-256 | `286fc1fcd3c82a3f39a0cff90c5699818300add981bbc44b77e2d1a04289b351` |

Sign with it, then install with `sdb`:

```powershell
apps2samsung-cli sign AjTvPhotoApp.wgt -o AjTvPhotoApp-signed.wgt --tv 192.168.0.101
.\sdb.exe -s 192.168.0.101:26101 install AjTvPhotoApp-signed.wgt
```

Or let the same tool sign, install and start it in one step, without `sdb`:

```powershell
apps2samsung-cli install AjTvPhotoApp.wgt --tv 192.168.0.101 --launch
```

By default it uses the desktop app's certificate folder and its **Tizen certificate** setting. Use a very small "hello" app for this test, and only install apps the user has agreed to.

**Step 6: Record the results**

| Check | Result |
|---|---|
| `sdb` connects | Yes, Tizen 5.5 |
| App list works | Yes |
| Debug mode and port forwarding work | Yes, but only after stopping the app with `shell 0 was_kill <app ID>`. Otherwise the command prints nothing. Screenshots do not work. |
| Signing with the command-line tool works | Yes, as part of the one-step install |
| `sdb install` works | Not tested |
| One-step install works | Yes, with `--tizen-cert`; about 3 s |

**Choose the method:** use the one-step install for building and `sdb` for debugging if both work. If neither does, use the Apps2Samsung window as described below. Run `.\sdb.exe disconnect` when finished, so Apps2Samsung can connect again.

### 10.5 Building, installing and debugging

**Build:** a `.wgt` is a ZIP file with `config.xml`, `index.html` and `icon.png` at the top level. The build script only has to zip the files. Signing happens afterwards.

**Install with the Apps2Samsung window (already works):**
1. Choose the user's own `.wgt` file and install it on the TV.
2. If it asks to sign in to Samsung, check that **Settings > Installing > Signing** is set to **Tizen certificate**.

**Debug:**
1. Start debug mode with `sdb` as in 10.4. Or in Apps2Samsung, open **On the TV**, select the app and choose the debug option. The app restarts.
2. `http://127.0.0.1:9222/json` on the PC then lists the app's page.
3. Connect to `ws://127.0.0.1:9222/devtools/page/<id>` and send `Runtime.evaluate`. PowerShell's `ClientWebSocket` can do this.
4. The connection ends when the app closes, or when the Apps2Samsung debug window closes if that was used.

The debug connection shows the web app but not the background service. The service therefore needs its own log, for example `GET /logs`, which the web app can read.

### 10.6 Tessel source to build on

Repository: https://github.com/PatrickSt1991/tessel-tizen-tv. Use only commit `42bc2c12015f68fbaecbe26ecf10ae42f8a75b5e` (1.58.1, MIT), see 5.5. The notes below were written for 1.64.0, but the parts used here exist in both.

| File | Use |
|---|---|
| `tizen-app/service/service.js` | The SMB client and local web server. About 178 KB, and most of it is not needed. |
| `tizen-app/js/smb.js` | `ensureService` starts the service and waits for it |
| `tizen-app/config.xml` | A working example of the service, privileges and security settings |
| `scripts/bundle-service.js` | Packs the service into one file (needs Node to run) |
| `tizen-app/js/keepawake.js` | Turning the screensaver off |
| `tizen-app/js/usb-paths.js`, `drive-service.js` | USB drive paths and reading drives through the service |

**In `service.js`, keep:** `SmbConnection` with `connect`, `open`, `close`, `list` and `read`, the login functions, `listShares`, `handleConnect`, `handleList`, `handleStream`, and the USB functions `handleDriveList` and `handleDriveFile`.

**Remove:** `write`, `putFile`, `rename`, `smbRemoveOne`, `smbRemoveTree`, `handleWrite`, `handleFileOps`, `handleDelete`, `handleRename`, the LAN relay, DLNA, WebDAV and SMB1.

**Modified time:** folder listings already use `FileDirectoryInformation`, which contains the last-write time at byte 24 of each entry. `parseDirInfo` only has to read it, as a 64-bit Windows file time.

### 10.7 Known pitfalls

These come from Tessel's code and comments unless noted.

- **Old Node:** `Buffer.alloc` and `Buffer.from` may not exist. Tessel includes replacements.
- **One service file:** wrap the whole service in a single function. Services split over several files fail on Tizen 10.
- **Starting the service:** ask `/ping` first. If nothing answers, use `launchAppControl`, then `application.launch`. The first start after an install or TV restart can take up to 30 seconds.
- **After an update:** the old service may still be running. Compare versions and restart it if they differ.
- **Power privilege:** do not add `http://tizen.org/privilege/power`. Some TVs then refuse the whole package.
- **Local connections:** `config.xml` must allow mixed content, and its security policy must allow `http://127.0.0.1:8137`.
- **Remote buttons:** Play/Pause and similar keys must be registered with `tizen.tvinputdevice.registerKey`.
- **Screensaver:** the switch is `webapis.appcommon.setScreenSaver`. Repeat it regularly, because the TV can forget it. OLED TVs also need a hidden video, which `keepawake.js` shows how to do.
- **USB paths:** drives appear as `/opt/media/USBDriveA1`, and the letter can change after replugging. Store paths relative to the drive.
- **Rotation:** the test TV ignores the EXIF tag (confirmed). Newer browsers apply it, hence the startup check in 3.4.
- **Apps2Samsung 3.3.1** crashes when it creates a *new* Tizen certificate. The existing one is reused, so leave **Always create a new certificate** off.

### 10.8 First steps

1. Do the connection check in 10.4 and record the results.
2. Work in this repository. `README.md` has the build, test and install commands.
3. Fetch the Tessel version above, keep its MIT licence, and cut the service down as described in 10.6. (Done.)
4. Build milestone 1 from section 8, and test the web part in a browser on the PC first.
5. Install it with the user, who has to be at the TV to type the password and judge how it looks.
6. Write the measured versions, resolution and speeds back into this file, replacing the **(verify)** marks.
