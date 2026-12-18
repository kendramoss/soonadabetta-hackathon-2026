// The words the Shift Board shows for what the server answered. Apart from the page so they can be tested.

// Messages the app writes for people (validation, permissions): show them as they are.
const USER_ERRORS =
  /(Only a Jira admin|Only .+ can give back|can't add comments|don't have access|Keep the note under|is not an issue key|only adds notes to|There is no issue|The note is empty|is not a time zone|is not a Jira project key|is not a Confluence space key|is not a category|at least one|Pick three 8-hour shifts|The first shift must start|AI uses per day must|Must know: the |Adding the note to|Tick each Must know|is not a Must know item|Pick a template first|Fill in .+ before adding|Keep the title under|is not a line in Plant settings|must be one of|Keep each answer under|can't create issues|This shift already has|can't be removed|A newer handover is ready|Jira can't be checked for|Jira couldn't confirm|There is no \S+ project in Jira yet)/;

/** The app's own message in an error, or null when it isn't one. */
export function userMessage(msg) {
  if (!USER_ERRORS.test(msg)) return null;
  // Drop what the bridge puts in front ("There was an error invoking the function - ", "Error: ").
  return msg.replace(/^[\s\S]*?(error invoking the function\s*-\s*|Error:\s*)/i, '').trim().replace(/\bnote\b/g, 'comment').replace(/\bnotes\b/g, 'comments'); // the board says "comment"
}

/** The server refused because the handover changed since this board read it: reading it again is the way on (#261). */
export const boardIsBehind = (msg) => /Tick each Must know|is not a Must know item|Only .+ can give back|A newer handover is ready/.test(msg);

/** What voice says after "take the turn": the first person to take it keeps it, so it may be someone else's. */
export function turnSaid(result, me) {
  if (result.alreadyTaken && result.accountId !== me) return { ok: false, message: `${result.displayName ?? 'Someone else'} has already taken the turn.` };
  return { ok: true, message: 'You have the turn.' };
}

/** And after "give it back": nothing happens when it was already given back, here or on another screen. */
export const backSaid = (result) =>
  result.undone ? { ok: true, message: 'You gave the turn back.' } : { ok: false, message: 'The turn was already given back.' };
