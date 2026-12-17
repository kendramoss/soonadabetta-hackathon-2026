// Photos inside the report itself. Jira keeps attachments in a closed section below the text, so
// someone who opens the issue sees no picture. This puts them at the top of the description, in
// Jira's text format (API v2), where `!name!` shows the attachment with that name.

// Characters that mean something in that format, or end the reference early.
const UNSAFE = /[|!^[\]{}\\\r\n]/;

/**
 * The description with `names` shown, newest first: the first above the text, the rest below it, so
 * the text isn't pushed out of sight. Photos added later go below. Jira keeps a photo's own shape
 * inside the size given, but it needs both numbers.
 * Null when there is nothing to add: each is there already, or has a name that can't be written.
 */
export function withPhotos(text, names) {
  const now = String(text ?? '');
  const shown = (n) => now.includes(`!${n}|`) || now.includes(`!${n}!`);
  const add = [...new Set(names)].filter((n) => n && !UNSAFE.test(n) && !shown(n));
  if (!add.length) return null;
  const top = /!\S[^!\n]*\|width=/.test(now) ? null : `!${add[0]}|width=400,height=300!`;
  const below = add.slice(top ? 1 : 0).map((n) => `!${n}|width=320,height=240!`);
  return [top, now, ...below].filter(Boolean).join('\n\n');
}

/**
 * Names for photos about to be uploaded: safe to write in a description, and each different, because
 * phones often call every picture "image.jpg". `tag` keeps them apart from photos added earlier.
 */
export function photoNames(names, tag = '') {
  const used = new Set();
  return names.map((name) => {
    const clean = String(name || 'photo.jpg').replace(new RegExp(UNSAFE, 'g'), '-').trim() || 'photo.jpg';
    const dot = clean.lastIndexOf('.');
    const [base, ext] = dot > 0 ? [clean.slice(0, dot), clean.slice(dot)] : [clean, ''];
    const stem = tag ? `${base}-${tag}` : base;
    let next = `${stem}${ext}`;
    for (let n = 2; used.has(next.toLowerCase()); n += 1) next = `${stem}-${n}${ext}`;
    used.add(next.toLowerCase());
    return next;
  });
}
