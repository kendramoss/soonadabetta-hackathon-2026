// Small pictures drawn in the app, so nothing is fetched from outside Atlassian.
// The Vicis mark, as on the website (vicis-works-site/brand/vicis-mark.svg), in the brand blue and green.
const svg = (body, box = 24) =>
  `data:image/svg+xml;charset=utf-8,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${box} ${box}">${body}</svg>`)}`;

export const LOGO = svg(
  '<defs><clipPath id="t"><rect x="6.63" y="3.23" width="10.75" height="10.75" rx="2.5" transform="rotate(45 12 8.6)"/></clipPath></defs>' +
    '<rect x="6.63" y="3.23" width="10.75" height="10.75" rx="2.5" fill="#5b9bff" transform="rotate(45 12 8.6)"/>' +
    '<rect x="6.63" y="10.03" width="10.75" height="10.75" rx="2.5" fill="#3ccf8e" transform="rotate(45 12 15.4)"/>' +
    '<g clip-path="url(#t)"><rect x="6.63" y="10.03" width="10.75" height="10.75" rx="2.5" fill="#2aa6b8" transform="rotate(45 12 15.4)"/></g>',
);

/** A white line drawing on a rounded square of one brand colour: the mark on each help card. */
const chip = (fill, path) =>
  svg(`<rect width="24" height="24" rx="6" fill="${fill}"/><path d="${path}" fill="none" stroke="#fff" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/>`);

export const MARK_NEW = chip('#5b9bff', 'M12 7v10M7 12h10');
export const MARK_SPEAK = chip('#2aa6b8', 'M10 7.5a2 2 0 0 1 4 0v4a2 2 0 0 1-4 0zM7.5 11.5a4.5 4.5 0 0 0 9 0M12 16v2.5');
export const MARK_FIXED = chip('#3ccf8e', 'M7.5 12.5l3 3 6-6.5');
