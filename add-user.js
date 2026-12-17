// Manages the login IDs of the Data Filtering app (file: users.json, next to server.js).
//   node add-user.js add <id> [--name "Full Name"] [--role admin|full|viewer]   new ID (asks for the password twice)
//   node add-user.js passwd <id>        new password for an ID
//   node add-user.js role <id> <admin|full|viewer>   change the level (use this to make the FIRST admin)
//   node add-user.js disable <id>       the ID can no longer log in (stops working at once, even if logged in)
//   node add-user.js enable <id>
//   node add-user.js remove <id>
//   node add-user.js list
// role "admin" = full + the Admin tab (manage IDs). "full" = Entry (add, edit, delete). "viewer" = read and export only.
// No restart of the server is needed: it notices the changed file.
const readline = require('readline');
const auth = require('./auth');

// One reader for the whole run. The typed letters are not shown (muted) while a password is typed.
const reader = readline.createInterface({ input: process.stdin, terminal: Boolean(process.stdin.isTTY) });
let muted = false;
reader._writeToOutput = (text) => { if (!muted) process.stdout.write(text); };
const waiting = []; const typedLines = [];
reader.on('line', (line) => (waiting.length ? waiting.shift()(line) : typedLines.push(line)));
function askHidden(question) {
  process.stdout.write(question);
  muted = true;
  return new Promise((resolve) => {
    const done = (line) => { muted = false; process.stdout.write('\n'); resolve(line); };
    if (typedLines.length) done(typedLines.shift()); else waiting.push(done);
  });
}
async function newPassword() {
  const a = await askHidden('Password (at least 8 characters): ');
  if (a.length < 8) throw new Error('The password must have at least 8 characters.');
  const b = await askHidden('Type it again: ');
  if (a !== b) throw new Error('The two passwords are not the same.');
  return a;
}
function option(args, name) {
  const at = args.indexOf('--' + name);
  return at >= 0 ? args[at + 1] : undefined;
}

async function main() {
  const [command, rawId, ...rest] = process.argv.slice(2);
  const users = auth.loadUsers().map((u) => ({ ...u }));
  const find = () => users.find((u) => String(u.id).toLowerCase() === String(rawId || '').toLowerCase());
  const needUser = () => { const u = find(); if (!u) throw new Error(`There is no ID "${rawId}". Use: node add-user.js list`); return u; };

  if (command === 'list') {
    if (!users.length) console.log('No IDs yet. Add one with: node add-user.js add yourname');
    users.forEach((u) => console.log(`${u.id.padEnd(16)} ${(u.role || '').padEnd(7)} ${u.active === false ? 'DISABLED' : 'active  '} ${u.name || ''}`));
    return;
  }
  if (!rawId || !/^[A-Za-z0-9._-]{2,32}$/.test(rawId)) throw new Error('Usage: node add-user.js add|passwd|role|disable|enable|remove|list <id>   (the ID: 2 to 32 letters, digits, . _ -)');
  if (command === 'add') {
    if (find()) throw new Error(`The ID "${rawId}" already exists. To change its password: node add-user.js passwd ${rawId}`);
    const role = option(rest, 'role') || 'full';
    if (!auth.ROLES.includes(role)) throw new Error('The role must be admin, full or viewer.');
    users.push({ id: rawId, name: option(rest, 'name') || rawId, role, active: true, hash: auth.hashPassword(await newPassword()) });
    auth.saveUsers(users);
    console.log(`Done. "${rawId}" can log in now (role: ${role}).`);
  } else if (command === 'passwd') {
    const u = needUser();
    u.hash = auth.hashPassword(await newPassword());
    auth.saveUsers(users);
    console.log(`Password of "${u.id}" changed.`);
  } else if (command === 'role') {
    const u = needUser();
    const role = String(rest[0] || '').toLowerCase();
    if (!auth.ROLES.includes(role)) throw new Error(`Usage: node add-user.js role ${u.id} admin   (or full, or viewer)`);
    u.role = role;
    auth.saveUsers(users);
    console.log(`"${u.id}" now has the role: ${role}.`);
  } else if (command === 'disable' || command === 'enable') {
    const u = needUser();
    u.active = command === 'enable';
    auth.saveUsers(users);
    console.log(`"${u.id}" is now ${u.active ? 'active' : 'disabled'}.`);
  } else if (command === 'remove') {
    const u = needUser();
    auth.saveUsers(users.filter((x) => x !== u));
    console.log(`"${u.id}" removed.`);
  } else {
    throw new Error('Unknown command. Use: add, passwd, role, disable, enable, remove or list.');
  }
}
main().then(() => reader.close()).catch((err) => { console.error('\n' + err.message); process.exit(1); });
