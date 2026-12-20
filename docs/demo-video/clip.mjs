// The phone clip that follows the main video (#268): renders its two backgrounds, a/clip-bg-a.png
// (the line of text) and a/clip-bg-b.png (the title, with a card for the enlarged draft).
import p from 'puppeteer-core';
const b = await p.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome', args: ['--no-sandbox', '--allow-file-access-from-files'] });
const pg = await b.newPage(); await pg.setViewport({ width: 1920, height: 1080 });
await pg.goto('file://' + process.cwd() + '/clip.html'); await pg.evaluate(() => document.fonts.ready);
for (const k of ['a', 'b']) { await pg.evaluate((k) => { document.body.className = k; }, k); await pg.screenshot({ path: `a/clip-bg-${k}.png` }); }
await b.close();
