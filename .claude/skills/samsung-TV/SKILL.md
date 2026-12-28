---
name: samsung-TV
description: Connect to a Samsung Tizen TV in Developer Mode with sdb, and build, sign, install, launch, debug and measure sideloaded web apps (.wgt) on it. Use when installing an app on a Samsung TV, running JavaScript inside a TV app, reaching a TV app's background service, diagnosing a TV that refuses a connection or a package, or writing code that must run on old Tizen web engines.
---

# Samsung TV: connect, install, debug

Learned on a 2020 retail TV (Tizen 5.5, Chromium 69) from Windows 11, with sdb 4.2.36 and Apps2Samsung CLI 3.3.1. Points marked *(not tested)* come from documentation or other apps' code.

Placeholders: `<TV>` is the TV's IP address, `<PC>` this computer's address on the same network, `<APP>` the full app ID such as `MyPackage1.MyApp`. Look for the addresses in the project's notes, or ask. They can change, so check them first.

## Rules

- Install, stop or restart only apps the user has agreed to. `debug` and `was_kill` interrupt whatever is on the screen, so say so first.
- Ask before downloading tools.
- Never use `--remove-first`, `--allow-remove` or `uninstall` without asking: they erase the app's settings on the TV.
- Never type, print or log the user's passwords. When you read an app's stored settings, leave the password out.
- Close the Apps2Samsung window first. Only one program should use the TV's developer connection at a time.

## Tools

| Tool | What for | Source |
|---|---|---|
| `sdb` | Connection, app list, stop, debug, port forwarding | `https://download.tizen.org/sdk/tizenstudio/official/binary/sdb_4.2.36_windows-64.zip`; only unzip it, the program is `data/tools/sdb.exe` |
| `apps2samsung-cli` | Checks the TV, signs and installs | `Apps2Samsung.Cli-v3.3.1-win-x64.zip` from `https://github.com/Apps2Samsung/Apps2Samsung/releases/tag/v3.3.1` |
| Node.js 22 or later | Debug scripts (has `fetch` and `WebSocket` built in) | nodejs.org, portable ZIP |

Tizen Studio is not needed. In the AJ's TV Photos repository all three are in `tools/`, and `scripts/tv.js` wraps the steps below:

```text
node scripts/tv.js <TV> install         sign and install the built package
node scripts/tv.js <TV> debug           restart the app in debug mode
node scripts/tv.js <TV> eval "<code>"   run JavaScript in the app and print the result
```

## 1. Check the TV

On the TV, Developer Mode must be on, with `<PC>` as the Host PC IP. To turn it on: open Apps, press 1 2 3 4 5 on the remote, enter the address, then restart the TV *(menu steps not tested)*.

```powershell
Test-NetConnection <TV> -Port 26101          # TcpTestSucceeded must be True
apps2samsung-cli tv <TV> --plain             # Developer Mode, host address, model, Tizen version
```

The TV may not answer ping even when everything works. Trust only the port test.

```powershell
sdb connect <TV>
sdb devices                                  # must list <TV>:26101 as "device"
sdb -s <TV>:26101 capability                 # platform_version is the Tizen version
```

Ignore `product_version` in the last output: a Tizen 5.5 TV reports 4.0 there.

| Problem | Likely cause |
|---|---|
| Connection refused | Developer Mode has not started. Hold the power button until the Samsung logo appears. |
| Connection times out | The TV is off, or its address changed |
| `failed to connect to remote target` | The Host PC IP on the TV is not `<PC>` |
| `offline` or `unauthorized` | `sdb disconnect`, connect again, and look for a message on the TV |

## 2. Commands a retail TV accepts

There is no normal shell (`intershell_support:disabled`), only fixed commands after `shell 0`:

| Command | Result |
|---|---|
| `sdb -s <TV>:26101 shell 0 vd_applist` | Installed apps; the app ID is in `app_tizen_id` |
| `… shell 0 execute <APP>` | Starts the app |
| `… shell 0 was_kill <APP>` | Stops the app |
| `… shell 0 debug <APP>` | Starts the app in debug mode and prints `port: <number>` |
| `… shell 0 getduid` | The TV's device ID, needed for Samsung certificates |

`shell 0 kill` failed with "General error"; use `was_kill`. Commands can hang, so always set a time limit.

## 3. Package, sign and install

A `.wgt` is a ZIP file with `config.xml`, `index.html` and the icon at the top level. `sdb` does not sign packages, so let the CLI sign and install in one step:

```powershell
apps2samsung-cli install MyApp.wgt --tv <TV> --tizen-cert --plain --quiet
```

- It takes a few seconds. Add `--launch` to open the app afterwards.
- `--tizen-cert` needs no Samsung account, but not every TV trusts it. Without it, the desktop app's setting decides, and a Samsung certificate needs a sign-in in the browser.
- Exit codes: 0 done, 1 failed, 2 wrong usage, 3 stopped at a check.
- Installing over an older version keeps the app's settings, as long as the certificate is the same. **Back up the certificate.** It is in `%APPDATA%\Apps2Samsung\Certificate`, and `apps2samsung-cli cert --plain` shows when it expires.
- Apps2Samsung 3.3.1 crashes when it creates a *new* Tizen certificate, and otherwise reuses the existing one. Leave **Always create a new certificate** off.
- The package ID must be exactly 10 letters or digits. The app ID is `<package ID>.<name>`.
- Do not ask for `http://tizen.org/privilege/power`: some TVs then refuse the whole package.
- Not tested: `apps2samsung-cli sign` followed by `sdb install`.

## 4. Debug the page

**`debug` prints nothing and hangs when the app is already running.** Always stop the app first:

```powershell
sdb -s <TV>:26101 shell 0 was_kill <APP>
# wait 1.5 s
sdb -s <TV>:26101 shell 0 debug <APP>             # prints "... with debug 1 port: 48716"
sdb -s <TV>:26101 forward tcp:9222 tcp:48716      # the number it printed; it changes every time
# wait 2 s
curl http://127.0.0.1:9222/json                   # lists the page
```

Run `debug` as a background process and read its output until the port appears. Do not wait for it to end. On TVs older than Tizen 4.0 it needs an extra number at the end *(not tested)*; on Tizen 5.5 an extra number makes it fail with `closed`.

Then use the Chrome DevTools protocol. Save this as `tv-eval.mjs` and run `node tv-eval.mjs "<code>"`:

```js
const [page] = await (await fetch('http://127.0.0.1:9222/json')).json();
const ws = new WebSocket(page.webSocketDebuggerUrl);
await new Promise((ok, no) => { ws.onopen = ok; ws.onerror = no; });
ws.onmessage = m => {
    const { result, error } = JSON.parse(m.data);
    console.log(error || result.exceptionDetails || result.result.value);
    ws.close();
};
ws.send(JSON.stringify({ id: 1, method: 'Runtime.evaluate',
    params: { expression: process.argv[2], awaitPromise: true, returnByValue: true } }));
```

- **Screenshots do not work:** the TV never answers `Page.captureScreenshot`. Check the page with `document.body.innerText` and sizes, and ask the user how it looks.
- Right after `sdb` has started, the forwarded port sometimes does not answer (`fetch failed`). Start again from `was_kill`; the second try works.
- The connection ends when the app closes. Start again from `was_kill`.
- To press a remote button, send a `keydown` event with the `keyCode`, then a `keyup`. This tests the app's logic, not the real remote.
- Return JSON strings from `eval`, and give the app a function that reports its own state and timings.
- Page measurements are real. Collect `requestAnimationFrame` times during an animation, and read one pixel with `getImageData` to wait until drawing has finished.

## 5. Debug a background service

The page debugger does not show the Node.js service. Give the service its own `/ping` and `/logs` addresses. A service that listens on `127.0.0.1` on the TV can be reached from the PC:

```powershell
sdb -s <TV>:26101 forward tcp:18137 tcp:<service port>
curl http://127.0.0.1:18137/ping
```

## 6. Finish

```powershell
sdb disconnect
sdb kill-server
```

Otherwise Apps2Samsung may not be able to connect. Run `kill-server` only if you started that server.

## Writing apps for these TVs

| TV year | 2018 | 2019 | 2020 | 2021 | 2022 | 2023 | 2024 | 2025 | 2026 |
|---|---|---|---|---|---|---|---|---|---|
| Tizen | 4.0 | 5.0 | 5.5 | 6.0 | 6.5 | 7.0 | 8.0 | 9.0 | 10.0 |
| Chromium | 56 | 63 | 69 | 76 | 85 | 94 | 108 | 120 | 130 |

**Page**

- The page is 1920 × 1080 with a pixel ratio of 1, also on a 4K TV (2020).
- Chromium 69 does not apply a photo's EXIF rotation; newer browsers do. Test it with a small image at startup.
- With the TV set to a language that uses decimal commas, `getComputedStyle` can return `"0,53"` for an opacity, so `+value` gives `NaN`. Replace the comma first.
- The browser name in the user agent has no `Chrome/`: `… (KHTML, like Gecko) 69.0.3497.106/5.5 TV Safari/537.36`.
- Read the model with `tizen.systeminfo.getCapability('http://tizen.org/system/model_name')`. `webapis.productinfo` needs an extra privilege.
- `webapis` needs `<script src="$WEBAPIS/webapis/webapis.js"></script>`.
- Animate only `transform` and `opacity`. Live CSS blur is slow.
- To reach a local service, `config.xml` needs `allow-mixed-content`, an `access` entry, and a content security policy that names its address.

**Remote control**

- Left, up, right, down are 37 to 40, OK is 13, Back is 10009, Info is 457.
- Play/Pause is 10252, Play 415, Pause 19. Register these and Info with `tizen.tvinputdevice.registerKey`.
- The on-screen keyboard sends 65376 for Done and 65385 for Cancel.
- Everything must work with the arrows, OK and Back, because some remotes have nothing else.

**Screensaver**

- `webapis.appcommon.setScreenSaver` switches it off. Repeat this every minute, because the TV can forget it.
- OLED TVs also need a hidden, silent video *(not tested)*.

**Background service**

- Node is very old: 4.4.3 on Tizen 5.5. Write ES5 in one file, without npm packages. `Buffer.alloc` and `Buffer.from` may not exist.
- Services split over several files fail on Tizen 10 *(not tested)*.
- Start it with `tizen.application.launchAppControl`, then `tizen.application.launch` as the second choice. Tizen 9 and later use `import { Service } from 'wrt:service'` *(not tested)*.
- Ask `/ping` first. The first start after an install can take 30 seconds; later ones took about 1.3 s.
- The service can outlive the page and even an update. Compare versions, and give it a way to quit.
- Other apps on the TV can reach it, so require a random token.
- USB drives appear under `/opt/media`, for example `USBDriveA1`. The letter can change *(not tested)*.
