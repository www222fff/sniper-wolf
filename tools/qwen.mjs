// Delegates a code edit to the local qwen model via Ollama and applies its SEARCH/REPLACE blocks.
// usage: node tools/qwen.mjs "<task>" file1 [file2 ...]   (env: QWEN_MODEL, QWEN_THINK=0)
import fs from 'node:fs';
import { execSync } from 'node:child_process';

const [task, ...files] = process.argv.slice(2);
if (!task || !files.length) { console.error('usage: node tools/qwen.mjs "<task>" files...'); process.exit(2); }
const model = process.env.QWEN_MODEL || 'qwen3-64k';

const system = `You are a senior JavaScript/three.js engineer editing an existing codebase.
Reply ONLY with edit blocks in exactly this format, one block per change, no prose:

path/to/file.js
<<<<<<< SEARCH
exact existing lines (copy verbatim, including indentation, enough lines to be unique)
=======
replacement lines
>>>>>>> REPLACE

Rules: SEARCH must match the file text exactly. Keep edits minimal and match the surrounding style.
Do not add explanatory comments. To create a new file, use an empty SEARCH section.`;

const context = files.map((f) => `### ${f}\n\`\`\`\n${fs.readFileSync(f, 'utf8')}\n\`\`\``).join('\n\n');
const t0 = Date.now();
const numCtx = Math.min(65536, 2 ** Math.ceil(Math.log2((context.length + task.length) / 3 + 12000)));
const res = await fetch('http://localhost:11434/api/chat', {
  method: 'POST',
  body: JSON.stringify({
    model, stream: true, think: process.env.QWEN_THINK !== '0',
    options: { temperature: 0.2, num_ctx: numCtx },
    messages: [{ role: 'system', content: system }, { role: 'user', content: `${context}\n\nTASK:\n${task}` }],
  }),
});
let out = '', buf = '', stats = {};
for await (const chunk of res.body) {
  buf += Buffer.from(chunk).toString();
  let nl;
  while ((nl = buf.indexOf('\n')) >= 0) {
    const line = buf.slice(0, nl); buf = buf.slice(nl + 1);
    if (!line.trim()) continue;
    const j = JSON.parse(line);
    out += j.message?.content || '';
    if (j.done) stats = j;
  }
}
const tps = stats.eval_count ? (stats.eval_count / (stats.eval_duration / 1e9)).toFixed(1) : '?';
fs.writeFileSync('/tmp/qwen_last.txt', out);

const re = /^([^\n]+?)\n<<<<<<< SEARCH\n([\s\S]*?)\n?=======\n([\s\S]*?)\n?>>>>>>> REPLACE/gm;
let ok = 0, fail = 0;
const touched = new Set();
for (const m of out.matchAll(re)) {
  const file = m[1].trim().replace(/^[#`* ]+|[`* ]+$/g, '');
  const [search, replace] = [m[2], m[3]];
  if (!search.trim()) { fs.writeFileSync(file, replace + '\n'); ok++; touched.add(file); continue; }
  if (!fs.existsSync(file)) { fail++; console.log(`FAIL no such file: ${file}`); continue; }
  const src = fs.readFileSync(file, 'utf8');
  const i = src.indexOf(search);
  if (i < 0 || src.indexOf(search, i + 1) >= 0) { fail++; console.log(`FAIL ${i < 0 ? 'no match' : 'ambiguous'} in ${file}: ${search.split('\n')[0].slice(0, 80)}`); continue; }
  fs.writeFileSync(file, src.slice(0, i) + replace + src.slice(i + search.length));
  ok++; touched.add(file);
}
let syntax = 'ok';
for (const f of touched) if (f.endsWith('.js') || f.endsWith('.mjs')) {
  try { execSync(`node --check ${f}`, { stdio: 'pipe' }); } catch (e) { syntax = `ERROR ${f}: ${e.stderr.toString().split('\n').slice(0, 4).join(' | ')}`; }
}
console.log(`qwen ${model} ctx ${numCtx} ${((Date.now() - t0) / 1000).toFixed(0)}s ${stats.eval_count} tok @${tps}/s · applied ${ok} · failed ${fail} · syntax ${syntax} · raw /tmp/qwen_last.txt`);
