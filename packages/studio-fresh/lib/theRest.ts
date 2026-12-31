/**
 * theRest: "fruit in a glass bowl" says nothing of what is round it. Studio makes the bowl first, and then asks
 * once whether a table or a room should come with it. It does not ask when the words say so, or say "only".
 */
import type { Offer } from './askFirst';
import { thingsIn } from './whichOne';

const words = (list: string) => new RegExp(`\\b(?:${list})s?\\b`, 'i');
/** What stands on something, at home. Of anything else, a table would be an odd question. */
const STANDS = words('bowl|plate|dish|cup|mug|glass|vase|jar|jug|teapot|kettle|bottle|basket|candle|fruit|apple|oranges|an orange(?=\\s*(?:$|[.,!?]|and\\b|in\\b|with\\b))|strawberry|strawberries|cake|book');
/** What it could stand on or in. Bare ground is neither a table nor a room. */
const ROUND_IT = words('table|desk|shelf|shelves|counter|bench|stand|tray|blanket|cloth|stool|chair|room|wall|kitchen|cafe|café|shop|market|restaurant|house|garden|park|meadow|field|beach|forest|picnic|outside|outdoors|space');
const SAID = /\b(?:only|just|nothing else|by itself|on its own|no (?:table|room|background))\b|\bon (?:an?|the|my|some)\b/i;

export const MSG_REST = ' Do you want a table, or a whole room as well? You can also type how the rest should look.';
const KEEP = 'Keep everything that is there now as it is.';

/** What to ask about a scene just made from `said`, or no offers. */
export function theRest(said: string, had: { code: string; scene: unknown }): Offer[] {
  const names = thingsIn(had.scene, had.code).map(({ name }) => name.replace(/(\p{Ll})(\p{Lu})/gu, '$1 $2').replace(/[_\d]+/g, ' ')).join(', ');
  if (SAID.test(said) || !STANDS.test(said) || ROUND_IT.test(`${said}, ${names}`)) return [];
  const all = [
    ['A table', `Put a table under everything, so that all of it stands on the table. ${KEEP}`],
    ['A whole room', `Put a table under everything, so that all of it stands on the table, and make a room round it with a floor, walls and a window. ${KEEP}`],
    ['Just this', ''],
  ];
  return all.map(([label, words], id) => ({ id, label, words, had, paths: null, after: '' }));
}
