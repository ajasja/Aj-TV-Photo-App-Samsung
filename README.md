# AJ's TV Photos

A photo slideshow app for Samsung TVs from 2018 or later. It reads photos directly from an SMB share or a USB drive, and never writes to either.

**Status:** version 0.4.6. It plays all photos under a folder on an SMB share, shuffled or sorted by date or name, with optional date, folder name and clock. Up and Down turn a photo, and new photos appear while it runs. You can limit it to a range of months, to this day, the days around it (1 to 14 on either side) or this month of any year. USB drives are not in the menus yet. [TV-Photo-app.md](TV-Photo-app.md) is the full specification.

## Folders

| Folder | Contents |
|---|---|
| `app/` | Everything that goes into the package: web app, background service, licences |
| `scripts/` | Build script, and a helper that installs and debugs on a TV |
| `tests/` | Automated tests, with a small SMB server and generated photos |
| `.claude/skills/` | Instructions for Claude Code: connecting to a Samsung TV |
| `tools/` | Downloaded tools, not in Git: Node.js in `node/`, `sdb/` and `apps2samsung-cli/` |

## Build, test and install

Python 3 builds the package. The tests also need Pillow, NumPy, and Edge or Chrome.

```powershell
python scripts/build.py
tools\node\node.exe --test tests/logic.test.js tests/service.test.js tests/readonly.test.js tests/app.test.js tests/changes.test.js tests/choose.test.js
tools\node\node.exe scripts/tv.js <TV IP> install
```

The TV must be in Developer Mode, with this PC's address as its Host PC IP. Close the Apps2Samsung window first. Section 10.2 of the specification says where to get the tools, and the [samsung-TV skill](.claude/skills/samsung-TV/SKILL.md) covers debugging and connection problems.

## Licence

BSD 3-Clause, see [LICENSE](LICENSE). The SMB client comes from Tessel 1.58.1, which is under the MIT licence, see [app/licenses/TESSEL-MIT.txt](app/licenses/TESSEL-MIT.txt).

Based on Tessel by Patrick, https://github.com/PatrickSt1991/tessel-tizen-tv
