// The server side of the Admin tab: list, create and change the login IDs in users.json.
// EVERY route here checks on the SERVER that the person is logged in with role "admin"; hiding the button is not security.
const auth = require('./auth');

const ID_OK = /^[A-Za-z0-9._-]{2,32}$/; // the same rule as add-user.js
const MIN_PASSWORD = 8;
const MAX_PASSWORD = 200;               // the login box allows the same

const text = (v) => (typeof v === 'string' ? v.trim() : '');
const lower = (v) => String(v).toLowerCase();

// A mistake of the person using the page: sent back as a readable message.
function refuse(message) { const err = new Error(message); err.isUser = true; throw err; }
const checkRole = (role) => (auth.ROLES.includes(role) ? role : refuse('Pick a level: Admin, Full access or Read and export.'));
const checkPassword = (p) => (typeof p === 'string' && p.length >= MIN_PASSWORD && p.length <= MAX_PASSWORD ? p : refuse(`The password must have ${MIN_PASSWORD} to ${MAX_PASSWORD} characters.`));
const checkName = (n) => (n.length <= 60 ? n : refuse('The name can have at most 60 characters.'));

// onChange(action, who, details) is called after every change (the server writes it to the activity log). Never gets a password.
function mount(app, onChange) {
  const tell = (action, req, details) => { try { if (onChange) onChange(action, { id: req.user.id, name: req.user.name, ip: req.ip }, details); } catch (err) { /* the log never blocks a change */ } };
  const copy = () => auth.loadUsers().map((u) => ({ ...u }));
  const find = (users, id) => users.find((u) => lower(u.id) === lower(id)) || refuse(`There is no ID "${id}". Refresh the list.`);
  const isMe = (req, u) => lower(u.id) === lower(req.user.id);
  // What the page gets: never the password hash.
  const list = (req) => ({
    users: auth.loadUsers().map((u) => ({ id: u.id, name: u.name || u.id, role: u.role, active: u.active !== false, me: isMe(req, u) })),
  });

  app.use('/api/admin', (req, res, next) => {
    const user = auth.currentUser(req);
    if (!user) return res.status(401).json({ error: 'Please log in with an admin ID.', locked: true });
    if (user.role !== 'admin') return res.status(403).json({ error: 'Only an admin ID can manage users.' });
    req.user = user;
    res.set('Cache-Control', 'no-store');
    next();
  });

  // One wrapper for all routes: readable mistakes become a 400 answer.
  const route = (fn) => (req, res, next) => {
    try {
      fn(req, req.body && typeof req.body === 'object' ? req.body : {});
      res.json(list(req)); // every route answers with the fresh list
    } catch (err) {
      if (err.isUser) return res.status(400).json({ error: err.message });
      next(err);
    }
  };

  app.get('/api/admin/users', route(() => {}));

  app.post('/api/admin/add', route((req, b) => {
    const id = text(b.id);
    if (!ID_OK.test(id)) refuse('The user ID must be 2 to 32 letters or digits (. _ - are allowed, no spaces).');
    const users = copy();
    if (users.some((u) => lower(u.id) === lower(id))) refuse(`The ID "${id}" already exists.`);
    const role = checkRole(b.role);
    const name = checkName(text(b.name)) || id;
    users.push({ id, name, role, active: true, hash: auth.hashPassword(checkPassword(b.password)) });
    auth.saveUsers(users);
    tell('user_add', req, { user: id, role });
  }));

  // Change the name, the level and / or active. Only what is sent is changed.
  app.post('/api/admin/update', route((req, b) => {
    const users = copy();
    const u = find(users, text(b.id));
    const changes = {};
    if (b.name !== undefined) { const name = checkName(text(b.name)) || u.id; if (name !== u.name) changes.name = name; }
    if (b.role !== undefined && checkRole(b.role) !== u.role) changes.role = b.role;
    if (typeof b.active === 'boolean' && b.active !== (u.active !== false)) changes.active = b.active;
    // You cannot lock yourself out. This also means there is always at least one working admin.
    if (isMe(req, u) && (changes.role || changes.active === false)) refuse('You cannot change the level of your own ID or disable it. Ask another admin.');
    if (!Object.keys(changes).length) return;
    Object.assign(u, changes);
    auth.saveUsers(users);
    if (changes.active === false) auth.endSessions(u.id);
    tell('user_change', req, { user: u.id, ...changes });
  }));

  app.post('/api/admin/password', route((req, b) => {
    const users = copy();
    const u = find(users, text(b.id));
    if (isMe(req, u)) refuse('To change your own password use "Change password" in the login menu (it asks for the old one).');
    u.hash = auth.hashPassword(checkPassword(b.password));
    auth.saveUsers(users);
    auth.endSessions(u.id); // that person must log in again with the new password
    tell('user_password', req, { user: u.id });
  }));

  app.post('/api/admin/remove', route((req, b) => {
    const users = copy();
    const u = find(users, text(b.id));
    if (isMe(req, u)) refuse('You cannot remove your own ID.');
    auth.saveUsers(users.filter((x) => x !== u));
    auth.endSessions(u.id);
    tell('user_remove', req, { user: u.id });
  }));
}

module.exports = { mount };
