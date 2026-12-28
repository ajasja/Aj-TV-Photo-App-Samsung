# AJ's TV Photos: specification

Status: draft 8, 2026-12-28. The current version is 0.4.6: a working slideshow from an SMB share, installed on the test TV. **The next section lists what is built and what is not.** The sections after it describe the finished app, including parts that do not exist yet.

**Starting in a new session?** Read "What is built", then section 10. Section 11 has ideas for later. The `samsung-TV` skill in `.claude/skills` explains how to install and debug on the TV.

AJ's TV Photos (`AjTvPhotoApp`) is a standalone photo slideshow app for Samsung TVs. It reads photos directly from an SMB share or a USB drive, in any folder structure.

Points marked **(verify)** are assumptions to test on a TV.

## What is built (version 0.4.6)

| Area | Works now | Not built yet |
|---|---|---|
| **Photo source** (3.1) | SMB with password or guest login, one field for share and folder, picking them from lists, port and domain under Advanced settings, clear error messages, automatic retry | USB in the menus (the background service can already read USB), a separate Test connection |
| **Selection** (3.2) | Everything under the start folder, any depth; hidden files skipped. What to show: from and to a month, On this day, Near this day (1 to 14 days on either side), On this month | Include subfolders on/off |
| **Order** (3.3) | Shuffle, date and name, both directions; the position is remembered | |
| **Rotation** (3.4) | All 8 EXIF values, startup check for browsers that rotate by themselves, turning by hand with Up and Down | |
| **New photos** (3.5) | Found at the start and while the app runs, Look now | Rebuild photo list, reacting to USB drives |
| **Display** (3.6) | Everything in the table except the language setting | Choice of language, menus in Slovenian. Menus are English; dates follow the TV's language |
| **Start** (3.7) | Slideshow starts by itself, before the scan ends | Starting from a saved photo list: folders are listed again at every start, only the dates are saved |
| **Preloading** (3.8) | Previous, current and next photo are kept ready | Downloading the photo after the next one |
| **Remote** (4) | All buttons | |
| **Settings** (6) | Photo source, What to show, Order, Display, New photos, Start, About | List of all skipped files, log |
| **Screensaver** (5.2) | Switched off during the slideshow | Hidden video for OLED TVs |

**Tried by the user on the TV:** sharp and upright photos, crossfade, slow zoom, and the Left, Right and OK buttons.

**Not tested:** USB on a TV, guest login on a real server, 8 hours without a break, replacing a service that is still running from an older version, and any TV other than the test TV.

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
- **Browse…**, right below the server name, picks the share and folder from lists, to avoid typing on the remote. It starts at the folder in the settings. **Left** or the row **Up to …** goes one level up, **Right** or **OK** opens a folder, and **Back** returns to the Photo source menu. The settings change only with **Use this folder**, and the slideshow is not disturbed.
- One source is active at a time. Settings for both are kept, so switching is quick.
- **Test connection** reports the exact problem: server not found, login refused, share not found or folder not found.
- Changing the source or start folder builds a new photo list. The slideshow restarts with the new photos.
- If the source is unavailable, the app says so and keeps retrying. It continues by itself when the source returns.

### 3.2 Folders and selection

- **Any folder structure works:** all photos in one folder, nested folders of any depth, or a mix.
- **Include subfolders:** on by default.
- **No folder exclusions:** the app shows everything under the start folder. Unwanted folders are kept out by choosing the start folder.
- Hidden files and folders, and those starting with `.` or `@`, are always skipped.
- **What to show** has three settings: **Photos** (all days, on this day, near this day, on this month), **From** and **To**.
- **Year and month always mean when the photo was taken,** never the folder name.
- **From** and **To** are a year and month each, and both are included. Each can be left without a limit; the menu then shows it in grey with the oldest or newest month there is.
- **On this day**, **Near this day** and **On this month** mean today's day, days or month in any year, within **From** and **To**. They change by themselves at midnight. 29 February counts as the 28th in years without it.
- **Days before and after** sets how many days are near: 1 to 7, 10 or 14, at first 3. It is below **To**, only shown with **Near this day**, and does not change **On this day**.
- **On this day** without photos takes 3 days on either side, then the whole month, and says so on the screen. **Near this day** without photos takes the whole month. **On this month** is never widened.
- A choice without any photos is refused, and the earlier one stays. When photos run out later, such as on a new day, a text on a black screen says so, until there are photos again.
- The slideshow changes when the page is left. The choice is one setting for all folders.
- Photos with only an uncertain date (see 3.3) are shown only when nothing is limited. The menu says how many are left out.
- Each choice shows its photo count before it is applied. The summary and the notes are at the very bottom of the menu.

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
- **Up** turns the current photo clockwise and **Down** the other way, 90 degrees at a time. The app remembers this for that photo, until the file itself changes.
- The photo turns on the screen at once. Half a second after the last press it is drawn again in full sharpness, and its time on the screen starts anew.

### 3.5 New photos

- The app checks for changes at start and then every 15 minutes (only at the start, 5, 15 or 60). **Look now** in the menu checks at once.
- New photos join the running slideshow without interrupting it. In shuffle mode they are placed among the next 20 photos, so they are seen soon. When there are more than 10, about every other photo is a new one until all were shown. This also works for photos added while the app was closed.
- A changed file is read again. A damaged photo gets another chance when its file changes, because it may have been read while it was still being copied.
- If the start folder is suddenly empty, the old list is kept, because the disk is probably not mounted.
- Deleted or moved photos are dropped silently. One that is on the screen stays there for its normal time.
- For USB, the app also reacts when a drive is plugged in or removed.

### 3.6 Display

| Setting | Choices | Default |
|---|---|---|
| Time per photo | 5, 10, 15, 30, 60 s, 5 min | 10 s |
| Transition | Crossfade, none | Crossfade |
| Crossfade duration (under **Advanced settings**, only with crossfade) | 0.5, 1, 1.5, 2, 3, 5 s | 1.5 s |
| Slow zoom and pan | Off, subtle, strong | Off |
| Fit | Whole photo, fill screen | Whole photo |
| Blurred background (whole photo only) | On, off | On |
| Clock | Off, time, time and date | Off |
| Photo date | Off, date, date and time | Date |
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
- The text fades with the photos, over the same time. A line that stays the same at the same place, such as the clock or the folder name, does not fade.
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

- In menus, the arrows move, **OK** selects and **Back** goes to the previous menu.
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
| `POST /claim` | Tells a new service which token to accept |
| `POST /connect` | Opens the SMB connection |
| `POST /browse` | The shares of a server, or the folders and number of photos in a folder. Uses its own connection |
| `GET /drives` | USB drives |
| `GET /list?path=` | Name, folder or file, size, modified time |
| `GET /file?path=` | File contents, with byte ranges |
| `GET /logs` | The service's own log |
| `POST /quit` | Ends the service, so a newer version can replace it |

`/list` and `/file` also take `src=smb` or `src=usb`.

- The service listens only on `127.0.0.1`, port 8137 (Tessel uses 8127).
- Each request needs a random token, so other apps on the TV cannot read the photos. The web app makes the token and claims the service with it before sending any login. The service accepts only the first token after a start.
- USB paths outside the drive mount folder are refused.
- **Read only:** just before sending, `onlyReads` in `service.js` checks every SMB request. It lets through only signing in, listing, opening existing files with read access, reading and closing. The two-way pipe for the list of shares is allowed only on `IPC$`, which holds no files. USB files are opened only for reading. The app does not ask for Tizen's `filesystem.write` privilege. `tests/readonly.test.js` guards all of this.

### 5.2 Web app

- Plain HTML, CSS and JavaScript that runs on Chromium 56 and later. No framework.
- **Index:** path, size, modified time, date taken and orientation, stored on the TV in IndexedDB (database `photos`, store `photos`), in the app's private storage. When the photo has no date inside, the date comes from the file name or the file's own date each time the app starts. Manual rotation has a store of its own (`turns`), so cleaning up the index never loses it.
- **Scanning:** list folders first, then read only the first 128 KB of each new or changed file for its EXIF data. If that is not enough, read more. Two reads run at once, and they wait while a photo loads or fades in.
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
- A script on the PC builds the `.wgt`. The `samsung-TV` skill describes signing and installing. Tizen Studio is not needed.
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

1. **Photo source:** SMB or USB, connection details, start folder, Browse, Test connection
2. **What to show:** all days, on this day, near this day or on this month; from and to; subfolders
3. **Order:** shuffle, date or name, and direction
4. **Display:** everything in section 3.6
5. **Start:** start the slideshow when the app opens
6. **New photos:** how often to check, Look now, Rebuild photo list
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
| 7 | In December, select **On this month** | Only December photos; the count matches the PC list |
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

**Checked so far** by automated tests on the PC: 4, 5, 6, 7, 8, 9 (on and off), 10 (a short outage), 13, 14 (no write request is ever sent) and most of 18. On the TV: test 2 with 1,607 photos, which were all listed in under 0.7 s, and the crossfade part of 15.

## 8. Milestones

Milestones 0 and 1 are done, and so is most of 2, 3 and 4. "What is built" shows what is left.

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
| Test server | TrueNAS, `truenas.hpl.si` = 192.168.0.3, SMB on port 445, user `guest` with a password |
| Test folders | `media/galerija/Koledar2024`, 286 photos in 13 folders, set on the TV now. `media/galerija/Slideshow`, 1,607 photos in one folder. |
| Installer | Apps2Samsung 3.3.1, `C:\Program Files\Apps2Samsung\Apps2Samsung.exe`, logs in its `Logs` folder |
| Certificate | Tizen certificate, accepted by this TV, valid until 2027-12-27. It is in `%APPDATA%\Apps2Samsung\Certificate\Tizen - Public`, with a backup in `\\truenas.hpl.si\docs\config` |

- IP addresses may change, so check them first.
- The user types the SMB password on the TV. Do not put it in code, logs or this file.
- `guest` can also write to the share, so tests must never write there. Automated tests use generated photos in a local folder.
- **Python:** `python` works in Git Bash. In PowerShell it may only open the Microsoft Store; then use `%APPDATA%\uv\python\cpython-3.12.16-windows-x86_64-none\python.exe`.
- Ask before downloading or installing anything.

**Tools in `tools/`** (not in Git; a fresh copy of the repository needs them again):

| Tool | Path | Source |
|---|---|---|
| Node.js 22.24.0 | `tools/node/node.exe` | `node-v22.24.0-win-x64.zip` from nodejs.org |
| `sdb` 4.2.36 | `tools/sdb/data/tools/sdb.exe` | https://download.tizen.org/sdk/tizenstudio/official/binary/sdb_4.2.36_windows-64.zip |
| Apps2Samsung CLI 3.3.1 | `tools/apps2samsung-cli/apps2samsung-cli.exe` | `Apps2Samsung.Cli-v3.3.1-win-x64.zip` from https://github.com/Apps2Samsung/Apps2Samsung/releases/tag/v3.3.1, SHA-256 `286fc1fcd3c82a3f39a0cff90c5699818300add981bbc44b77e2d1a04289b351` |

### 10.3 Measured on the test TV

All on 2026-12-28. The TV has Chromium 69.0.3497.106 and Node 4.4.3.

| Item | Result |
|---|---|
| Service start | 1.3 s |
| Connection to the test server | SMB 2.1, signed |
| Listing 1,607 photos | 0.7 s |
| Reading their dates, first time only | 55 s, while the slideshow runs |
| Photos without a certain date | 150 of 1,607 |
| Sorting 1,607 photos | By date 21 ms, by name 69 ms |
| Download | 6 to 8 MB/s |
| Decode and scale | 0.4 to 1.2 s; 24 megapixels 0.8 to 1.1 s |
| Blurred background | 20 ms |
| Crossfade from the server, no zoom | 48 to 50 frames/s, longest frame 38 ms |
| Memory | Page 10 MB, service 22 MB |

An earlier test with generated photos gave 33 frames/s with subtle zoom and 50 with strong zoom, each measured once. The user finds the zoom fine.

### 10.4 Building, testing and installing

```powershell
python scripts/build.py
tools\node\node.exe --test tests/logic.test.js tests/service.test.js tests/readonly.test.js tests/app.test.js tests/changes.test.js tests/choose.test.js
tools\node\node.exe scripts/tv.js 192.168.0.101 install
tools\node\node.exe scripts/tv.js 192.168.0.101 debug
tools\node\node.exe scripts/tv.js 192.168.0.101 eval "ajReport()"
```

- **Version number:** raise it in `app/config.xml` for every install. The app replaces a running service only when the versions differ.
- **Installing** takes a few seconds and keeps the settings and the password on the TV.
- `ajReport()` returns the text of the details screen: photo, versions, connection, memory and crossfade speed. `ajReady()` tells whether the service runs.
- **Screenshots** do not work on the TV. The tests can save them on the PC: set `SHOTS` to an existing folder.
- **By hand:** the Apps2Samsung window can also install the `.wgt`. **Settings > Installing > Signing** must be set to **Tizen certificate**.
- **Everything else** about `sdb`, signing, debugging and connection problems is in the `samsung-TV` skill, `.claude/skills/samsung-TV/SKILL.md`. A copy is installed in the user's own `~/.claude/skills`; change both together.

### 10.5 Where things are in the code

| File | Contents |
|---|---|
| `app/js/settings.js` | All settings with their defaults; splitting the share and folder field |
| `app/js/main.js` | Menu pages, connecting, remote buttons, details screen |
| `app/js/menu.js` | Drawing menus and moving in them. A page is a list of rows; a setting row only needs a key and its values |
| `app/js/browse.js` | Picking a share and folder from lists |
| `app/js/show.js` | Slideshow: preloading, crossfade, text, pause, retry, remembering the position |
| `app/js/order.js` | Which photo comes next. Shuffle sorts by a number made from a seed and the path, so only the seed, the current photo and the new photos still waiting are saved |
| `app/js/filter.js` | What to show: which photos match, and the choice in words |
| `app/js/library.js` | Finding photos, looking for changes, reading dates, turns by hand, IndexedDB. A photo stays the same object as long as the app runs, because the slideshow compares objects |
| `app/js/photo.js` | Turning a file into a slide: decoding, rotating, scaling, blurred background |
| `app/js/exif.js`, `dates.js` | EXIF data; dates from file names and dates as text |
| `app/js/api.js`, `platform.js` | Requests to the service; everything only a TV has |
| `app/service/service.js` | Background service: SMB client, USB, local web server |
| `tests/` | `logic` (order, dates, settings), `service` (SMB and USB with a small test server), `readonly` (nothing can change a photo), `app`, `changes` and `choose` (the whole page in headless Edge, opened by `page.js`) |

**When adding features:**

- All code on the TV must run in Chromium 56 and be ES5. The service must run in Node 4.4.3.
- A new setting needs a default in `settings.js` and a row in `main.js`. A saved value of a different type falls back to the default.
- Menus scroll when they are too long for the screen.
- `library.js` always uses `src: 'smb'`. USB needs that, and the source name built in `main.js`, to become a choice.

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

### 10.8 First steps in a new session

1. Read "What is built" and agree with the user on the next feature.
2. Build it, add tests, and run all tests on the PC.
3. Raise the version, install it on the TV and check it through the debug connection. Close the connection afterwards.
4. The user, who has to be at the TV, judges how it looks and tries the remote.
5. Update "What is built", the measurements and this section, and replace any **(verify)** marks that are settled.

## 11. Future ideas

None of these is started. On 2026-12-28 the user postponed them, to test the app for a while first. Do not start any without asking. The user decided against choosing by folder.

### 11.1 USB drives

Choosing a USB drive in the menus. The background service can already read one.

### 11.2 Menus in Slovenian

With a language setting.

### 11.3 Place names

Show the city and country where a photo was taken, from the GPS coordinates in the photo, for example "Vienna, Austria". Names are in English (decided).

- **How many photos have coordinates:** about 20%, from a sample of 720 of the user's 3,299 photos. Many photos have a GPS section without usable coordinates; treat those as having no location.
- **Suggested way:** a list of towns inside the app, made from GeoNames (`cities1000` or `cities500`, CC BY 4.0, so About must credit GeoNames). The nearest town gives the city and country. It works without the internet, and no coordinates leave the TV.
- **Weak spots:** near a border the nearest town can be in the other country, and a suburb or village can be chosen instead of the known city. Far from any town, show only the country or nothing.
- **Not suggested:** an online service such as Nominatim. It gets the coordinates of private photos, needs the internet, and allows at most one request per second.
- **What it takes:** `exif.js` also reads the coordinates, the index keeps them, and every JPEG is read once more. The text gets a Place setting (off, city, city and country). Photos without a location show no place. Date and location are read at the same time, so index photos only once. 
- **Open:** the size of the list and the speed of the search on the TV, whether the main names in GeoNames are English everywhere, and whether a photo without a location may borrow it from one taken around the same time.

### 11.4 Google Photos

Researched on 2026-12-28. Points marked **(verify)** come from other developers, or could not be checked in Google's own pages.

**What Google allows**

| Way | What it gives | Problem |
|---|---|---|
| Library API | Only photos the app itself uploaded, since 31 March 2025 | Useless for a slideshow |
| Ambient API | Made for photo frames and TVs | Only for companies or developers accepted into Google's partner program; others get an error (verify) |
| Picker API | Photos the user picks by hand in Google Photos | No whole library, and new photos do not appear by themselves |
| Phones copy photos to the server | Everything the phones copy; this app finds it as new photos | Needs a sync app on each phone, but no change here |

**Suggested:** let the phones copy their photos to a folder on the server. It needs no Google sign-in, and new photos appear by themselves. The Picker API makes sense mainly for photos that exist only in Google Photos.

**Open:** are the wanted photos still on the phones, or only in Google Photos?

**How the Picker API would work**

1. The TV shows a QR code. The user opens it on a phone, signs in to Google there and picks photos.
2. The TV asks Google until the choice is finished, then gets the list of photos.
3. The download addresses expire after 60 minutes, so the app must keep its own copies, scaled to the screen.

- **Signing in on the TV:** Google's sign-in for TVs reportedly does not accept the Picker permission (verify). Then the sign-in has to run once on a PC or a small web page, and its key must reach the TV.
- **Location:** Google removes it from downloaded photos, so 11.3 would not work for them.

**What would be stored**

| Item | Where | Notes |
|---|---|---|
| Google password | Nowhere | The user types it only on Google's own page |
| Client ID and client secret of the user's own Google Cloud project | App settings on the TV | They identify the app, not the user. Never in the repo or the package |
| Refresh token | Background service to Google only, saved in the app's private storage like the SMB password | The sensitive one: it allows access to the picked photos until it is revoked in the Google account. While the project is in "Testing", it expires after 7 days |
| Access token | Memory only | Short-lived; made from the refresh token |
| Copies of the picked photos | The app's private storage | New: today the app keeps no photos on the TV. Needs a size limit |

**Other effects:** the app would need the internet for the first time, and the security policy in `config.xml` would have to allow Google's addresses. The service's old Node.js 4.4.3 may not accept Google's current certificates (verify).

**Sources**

- [Changes to the Library API in 2025](https://developers.google.com/photos/support/updates)
- [Partner program, needed for the Ambient API](https://developers.google.com/photos/partner-program/overview)
- [Picker API: sessions](https://developers.google.com/photos/picker/guides/sessions) and [picked photos, with the 60-minute limit](https://developers.google.com/photos/picker/guides/media-items)
- [Google sign-in: limits while a project is in "Testing"](https://developers.google.com/identity/protocols/oauth2/production-readiness/overview)
- [Another developer's finding that sign-in for TVs refuses the Picker permission](https://github.com/Piotr-Miller/cast-tv/pull/1)
