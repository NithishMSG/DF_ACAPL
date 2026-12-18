# Data Filtering – Adarsha Control and Automation Limited

An internal web app that shows the company's project (PO) data from MySQL. People can filter the projects, see charts, ask for custom reports in plain words, download Excel files, and (with a login) add or edit projects.

This README is for the **deployment folder**: the clean copy that goes on the company server. Development files (tests, source code, AI training) are not in it.

---

## 1. What you need on the server

| Need | Notes |
|---|---|
| **Node.js** | Version 18 or newer (20 or newer is better). Check with `node -v`. |
| **MySQL** | The database that holds the project tables (database name is set in `.env`). |
| **Network** | The server must reach MySQL, and colleagues must reach the app's port (default 3000). |
| **Ollama** (optional) | Only for the "local AI reader". The app answers questions without it. |

---

## 2. What is in this folder

```
server.js, queries.js, config.js, excel.js   the app itself
ask.js, intent.js, skills.js, skills-md.js   reads the questions typed in the Custom tab
auth.js, admin.js, add-user.js               logins, the Admin tab, the user command tool
show-audit.js                                prints the change log from the command line
package.json, package-lock.json              the list of libraries
public\                                      the web page (index.html, style.css, react-app.js, logos, icons)
skills\ai-skills.md                          extra words and rules for the question reader
training\prompt.js, prompt_template.txt      used only by the optional local AI reader
database\                                    SQL scripts to run once in MySQL
```

**Not in this folder, and made on the server:** `.env` (settings and passwords), `users.json` (login accounts) and `node_modules` (libraries).

---

## 3. First-time setup

Do these steps in order.

### Step 1 – Copy the folder
Copy the whole deployment folder to the server, for example to `C:\DF_ACAPL`. Do **not** copy a `.env`, `users.json` or `node_modules` from another computer.

### Step 2 – Prepare the database (once)
In MySQL Workbench (or any MySQL tool) connected to the company database, run the two scripts in the `database` folder:

1. `create_views .sql` – creates the views the app reads.
2. `create_audit_log.sql` – creates the `audit_log` table (the record of who changed what). If the app's MySQL user is allowed to create tables, the app can also make this table by itself.

### Step 3 – Create the `.env` file
In the app folder, create a file named exactly `.env` (with the dot, no `.txt`) with this content, using the real values:

```
DB_HOST=your-mysql-server-name-or-ip
DB_PORT=3306
DB_USER=the_app_mysql_user
DB_PASSWORD=the_password
DB_NAME=acapl
PORT=3000
HOST=0.0.0.0
```

- `HOST=0.0.0.0` lets other computers on the network open the app. Without it the app answers **only on the server itself**.
- `ENTRY_PASSWORD` is no longer used. If an old `.env` has it, delete that line.
- Keep `.env` private. It must never be emailed, put in Git, or attached to a chat.

### Step 4 – Install the libraries
Open a command window in the app folder and run:

```
npm install --omit=dev
```

`--omit=dev` leaves out the development tools, so the install is small and quick.

### Step 5 – Make the first admin login
Still in the app folder:

```
node add-user.js add yourname
node add-user.js role yourname admin
```

Follow the prompts and choose a strong password. (Run `node add-user.js` with no words to see all its commands, such as `list`, `passwd`, `disable`, `enable` and `remove`.) Later, the admin can create and manage other logins in the **Admin** tab, so the command tool is only needed for the first one.

Logins have three levels:

| Level | Can do |
|---|---|
| **Admin** | Everything, plus the Admin tab |
| **Full access** | Add, edit and delete projects in the Entry tab |
| **Viewer** | Log in, but cannot change data |

### Step 6 – Start the app

```
npm start
```

A line such as `Connected to MySQL. Open http://localhost:3000` means it works. Open that address in a browser on the server. Colleagues use `http://SERVER-NAME-OR-IP:3000`.

### Step 7 – Keep it running
`npm start` stops when its window is closed or the server restarts. Ask IT to run it as a service so it starts by itself. Common ways are PM2 (`npm install -g pm2`, then `pm2 start server.js --name df-acapl`) or a Windows service tool such as NSSM. Also open the port (default 3000) in the server's firewall.

---

## 4. Security notes – please read

- **Reading is open to everyone who can reach the server.** Viewing projects, charts, custom reports and Excel downloads need no login. Only the **Entry** and **Admin** tabs need one. Every Excel download is recorded in the log; people not logged in are written as `guest`. If the data must not be seen by everyone, keep the app on the internal network only, and ask IT about a firewall rule or access control.
- **Use a separate MySQL user for the app**, with only the rights it needs: read on the data, change rights on the project tables for the Entry tab, and rights on `audit_log`. Do not use `root`.
- **Use strong, different passwords** for the MySQL user and the app logins.
- The app uses plain HTTP. On an internal network that is usually accepted; for anything wider, ask IT to put it behind HTTPS.
- Login attempts are limited: after 4 wrong passwords a login is blocked for 60 seconds.
- **Never put `.env` or `users.json` in Git or a zip you share.** `users.json` holds password hashes.

---

## 5. Who changed what (the audit log)

Every change in the Entry tab, every login, and every change to a user is saved in the `audit_log` table (never with a password). To see it:

- in MySQL Workbench: `SELECT at, user_id, action, aca_ref, changes FROM audit_log ORDER BY id DESC LIMIT 50;`
- or in a command window in the app folder: `node show-audit.js` (the last 30), `node show-audit.js --user yourname`, or `node show-audit.js --ref "ACAPL/78/14-15"` for one project.

Changes made directly in MySQL (Workbench or an Excel import) are **not** logged.

---

## 6. Backups

Back up these regularly:

1. The MySQL database (the project data and the `audit_log` table).
2. `users.json` (the login accounts).
3. `.env` (store it somewhere private and safe).

The rest of the folder can be copied again from the deployment copy.

---

## 7. Updating the app later

1. Stop the app (`Ctrl + C`, or stop the service).
2. Copy the new files over the old ones. **Do not overwrite** `.env` or `users.json`.
3. If `package.json` changed, run `npm install --omit=dev` again.
4. Start the app and press `Ctrl + F5` in the browser to load the new page.

---

## 8. Optional: the local AI reader

The Custom tab first tries to understand a question with plain rules. Only when it understands almost nothing does it ask a small local AI model (through Ollama). With Ollama off the app still answers, and says so in a note.

To use it, install Ollama on the **same server**, load the model Adarsha's team trained, and restart the app. The model file is large (about 2 GB) and is **not** in this folder or in Git; copy it to the server separately. Ask the project developer for the model file and the loading steps.

---

## 9. Common problems

| What you see | What to do |
|---|---|
| `Cannot find module ...` | Run `npm install --omit=dev` in the app folder. |
| `Error: listen EADDRINUSE` | Another copy is already using the port. Stop it, or change `PORT` in `.env`. |
| `Access denied for user ...` or the app cannot connect | Check `DB_HOST`, `DB_USER`, `DB_PASSWORD` and `DB_NAME` in `.env`, and that the MySQL user may connect from the app server. |
| Colleagues cannot open the page but it works on the server | Check `HOST=0.0.0.0` in `.env` and the server firewall for the port. |
| The login says "No login IDs exist yet" | Make the first admin with the commands in Step 5. |
| The charts or table stay empty | Check that both SQL scripts in `database` were run and that the app's MySQL user can read the views. |
| The page looks old after an update | Press `Ctrl + F5`. |
| An error about the audit log | Run `create_audit_log.sql` once in MySQL. |
