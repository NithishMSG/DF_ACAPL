// Puts the React page into <div id="root"> straight away (flushSync), so the
// boxes exist before app.js starts and looks for them by id.
import { createRoot } from 'react-dom/client';
import { flushSync } from 'react-dom';
import App from './App.jsx';

const root = createRoot(document.getElementById('root'));
flushSync(() => root.render(<App />));
