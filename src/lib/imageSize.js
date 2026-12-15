// Width and height of a photo from its data URL, read from the file header (#199). UI Kit's Image
// can't "contain" a picture in a box, so the board sizes each photo itself to show all of it.

const b64 = (s) => (typeof atob === 'function' ? Uint8Array.from(atob(s), (c) => c.charCodeAt(0)) : new Uint8Array(Buffer.from(s, 'base64')));

/** { w, h } of a PNG, JPEG, GIF or WebP data URL, or null when it can't be read. */
export function imageSize(dataUrl) {
  try {
    const comma = String(dataUrl ?? '').indexOf(',');
    if (comma < 0) return null;
    // The header is near the start; JPEG can hide it after large metadata, so read up to 256 KB.
    const d = b64(dataUrl.slice(comma + 1, comma + 1 + 349528));
    const u16 = (i) => (d[i] << 8) | d[i + 1];
    const le16 = (i) => d[i] | (d[i + 1] << 8);
    const u32 = (i) => ((d[i] << 24) | (d[i + 1] << 16) | (d[i + 2] << 8) | d[i + 3]) >>> 0;
    if (d[0] === 0x89 && d[1] === 0x50) return { w: u32(16), h: u32(20) };
    if (d[0] === 0x47 && d[1] === 0x49) return { w: le16(6), h: le16(8) };
    if (d[0] === 0x52 && d[8] === 0x57 && d[12] === 0x56) {
      const kind = String.fromCharCode(d[12], d[13], d[14], d[15]);
      if (kind === 'VP8X') return { w: 1 + (d[24] | (d[25] << 8) | (d[26] << 16)), h: 1 + (d[27] | (d[28] << 8) | (d[29] << 16)) };
      if (kind === 'VP8 ') return { w: le16(26) & 0x3fff, h: le16(28) & 0x3fff };
      if (kind === 'VP8L') return { w: 1 + (le16(21) & 0x3fff), h: 1 + (((d[22] >> 6) | (d[23] << 2) | ((d[24] & 0x0f) << 10)) & 0x3fff) };
    }
    if (d[0] === 0xff && d[1] === 0xd8) {
      let i = 2;
      while (i + 9 < d.length) {
        if (d[i] !== 0xff) return null;
        const m = d[i + 1];
        if (m >= 0xc0 && m <= 0xcf && m !== 0xc4 && m !== 0xc8 && m !== 0xcc) {
          const size = { w: u16(i + 7), h: u16(i + 5) };
          return orientation(d) >= 5 ? { w: size.h, h: size.w } : size;
        }
        i += 2 + u16(i + 2);
      }
    }
  } catch {
    return null;
  }
  return null;
}

// EXIF orientation 5-8 means the phone stored the photo turned on its side.
function orientation(d) {
  for (let i = 2; i + 4 < Math.min(d.length, 65536); ) {
    if (d[i] !== 0xff) return 1;
    const m = d[i + 1];
    const len = (d[i + 2] << 8) | d[i + 3];
    if (m === 0xe1 && String.fromCharCode(d[i + 4], d[i + 5], d[i + 6], d[i + 7]) === 'Exif') {
      const t = i + 10;
      const le = d[t] === 0x49;
      const r16 = (k) => (le ? d[k] | (d[k + 1] << 8) : (d[k] << 8) | d[k + 1]);
      const r32 = (k) => (le ? (d[k] | (d[k + 1] << 8) | (d[k + 2] << 16) | (d[k + 3] << 24)) >>> 0 : ((d[k] << 24) | (d[k + 1] << 16) | (d[k + 2] << 8) | d[k + 3]) >>> 0);
      const ifd = t + r32(t + 4);
      const n = r16(ifd);
      for (let e = 0; e < n; e++) {
        const at = ifd + 2 + e * 12;
        if (r16(at) === 0x0112) return r16(at + 8);
      }
      return 1;
    }
    if (m === 0xda) return 1;
    i += 2 + len;
  }
  return 1;
}

/** The largest { w, h } with the photo's shape that fits in a box; 4:3 when the size is unknown. */
export function fitIn(size, boxW, boxH) {
  const ratio = size?.w > 0 && size?.h > 0 ? size.w / size.h : 4 / 3;
  return ratio >= boxW / boxH ? { w: boxW, h: Math.round(boxW / ratio) } : { w: Math.round(boxH * ratio), h: boxH };
}
