// Builds src/main.jsx (React) into public/react-app.js. Run with:  npm run build
const esbuild = require('esbuild');
esbuild.build({
  entryPoints: ['src/main.jsx'],
  bundle: true,
  minify: true,
  jsx: 'automatic',
  outfile: 'public/react-app.js',
  define: { 'process.env.NODE_ENV': '"production"' },
}).then(() => console.log('Built public/react-app.js')).catch(() => process.exit(1));
