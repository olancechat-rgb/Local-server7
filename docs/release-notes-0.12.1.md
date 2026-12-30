Local Server 7 0.12.1 — MySQL starts again. If you installed 0.12.0 and **MySQL** would not start (“Port 3306 is already used by mysqld”), this release fixes it: the running MySQL is recognised and reconnected on start-up, so **Start MySQL**, databases, backups and phpMyAdmin work right away.

## What's fixed

### 1. “Port 3306 is already used by mysqld” after opening the app again
When Local Server 7 is installed, the setup used to start the app with administrator rights. The servers it started (MySQL, Apache, Mailpit) therefore ran elevated too. As soon as the app was opened normally again, it could not read the program path of that MySQL process — Windows refuses `(Get-Process).Path` across permission levels — so it did not recognise its own server and refused to start MySQL. Every click showed *“Port 3306 is already used by mysqld. Free it from Port Doctor, or change the port in Settings.”*

Now Local Server 7 reads the process path with `QueryFullProcessImageName` (`PROCESS_QUERY_LIMITED_INFORMATION`), which works at any permission level. On start-up it recognises the running MySQL as its own, reconnects to it, and MySQL is **running** without any click. The same applies to Apache, Mailpit and PHP FastCGI.

### 2. The app no longer forgets a service it could not identify
The remembered process id (`usr/state.json`) is only cleared when the listener is positively identified as another program. An unreadable path keeps the record, so the next **Start** can still adopt the running server.

### 3. Stop is verified
Stopping a service now confirms the port really went free. If an adopted server started with administrator rights refuses the normal stop, Windows asks for administrator permission once (UAC) and the stop is checked again. If the process is still running you get an error — never a fake “Stopped”.

### 4. Setup starts the app as the normal user
After a manual install the app is now launched with the rights of the user who ran the setup (`runasoriginaluser`), so its first servers are no longer elevated.

### 5. phpMyAdmin `/__db` link repairs itself
A junction left pointing at a folder that no longer exists is now detected and recreated instead of logging an `EEXIST` warning every start.

### 6. Premium page — Free vs Premium table matches the app
Framework Installer & project management, FTP / FTPS / SFTP deployment with deployment profiles, two-way file sync, and database backup / restore / export / import already ship in Local Server 7. The comparison table now shows them as **Included** instead of “Premium · planned”; only capabilities still in development remain marked as planned. Nothing is locked or taken away.

## Under the hood
- `electron/lib/ports.js`: `exePaths()` / `exePath()` rewritten — a small PowerShell helper (`usr/tmp/proc-image.ps1`) calls `OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION)` + `QueryFullProcessImageName`, with a 15-second in-memory cache per pid.
- `electron/lib/services.js`: new `ownerVerdict()` (`ours` / `foreign` / `unknown`); `reconcile()` keeps unknown records; new `endOwned()` verifies the port is released and elevates the stop through UAC when needed; `stop()` reports a real error if the service is still running.
- `electron/lib/dbuis.js`: `currentTarget()` recognises a broken link; `ensure()` recreates it.
- `installer/LocalServer7.iss`: `[Run]` flag `runasoriginaluser`.
- `ui/js/pages/premium.js`: comparison rows and the note under the table updated.

## Verified
- On the affected PC (installed 0.12.0, elevated MySQL holding port 3306, app running with normal rights): before the fix `ports.exePath(pid)` returned `null`; after the fix it returns `C:\…\mysql-8.4.3-winx64\bin\mysqld.exe`, `ownerVerdict('mysql', owner)` answers `ours`, and `services.reconcile()` re-adopts Apache, MySQL and Mailpit instead of failing.
- Stopping an adopted process: the process is killed and the port is confirmed free before the UI says “stopped”.
- phpMyAdmin: a junction pointing at a removed folder is repaired to the real phpMyAdmin folder on the next start.

## Upgrade
1. In Local Server 7 open **Update → Update now** (or wait for the update notification and click **Update now**). The app downloads 0.12.1, installs it, closes and reopens by itself — click **Yes** on the Windows administrator prompt if it appears — and tells you the update was successful.
2. Coming from 0.12.0 or older by hand: run `LocalServer7-Setup-0.12.1.exe` over the existing install — `www`, `data`, `usr` and `bin` are kept.
3. After the update MySQL is reconnected automatically on start-up (it may show “MySQL was already running — reconnected”).
4. Not code-signed: SmartScreen → **More info → Run anyway**.

SHA-256 of the setup file: __SHA__
