// TEST HELPER only (not needed for training): a tiny stand-in for Ollama that answers with the right form, except for 1 in 5 questions where it leaves out the customers.
const http = require('http');
const fs = require('fs');
const rows = fs.readFileSync(process.argv[2] || 'data/test.jsonl', 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l));
const byQ = new Map(rows.map((r) => [r.messages[1].content, r.messages[2].content]));
let n = 0;
http.createServer((req, res) => {
  let body = ''; req.on('data', (d) => { body += d; }); req.on('end', () => {
    const q = JSON.parse(body).messages[1].content; const form = JSON.parse(byQ.get(q) || '{}');
    if (++n % 5 === 0) form.customers = [];
    res.end(JSON.stringify({ message: { content: JSON.stringify(form) } }));
  });
}).listen(11499, () => console.log('fake ollama on 11499'));
