// Encuentra y tapa correos y teléfonos. Lo hace el código y no el modelo, así no se puede inventar ni cambiar un número.

// Acepta tildes para no cortar "maría@" en "a@", y también "ana arroba gmail punto com".
// "ana@gmail" sin el .com también se avisa, porque el equipo lo puede completar.
const emailPattern = /[\p{L}\p{N}._%+-]+(?:@|\s@\s|\s@(?=gmail|hotmail|outlook|yahoo|live|icloud)|\s+arroba\s+|\s?\(at\)\s?)(?:[\p{L}\p{N}-]+(?:(?:\.|,(?=(?:com|cl|net|org)(?!\p{L}))|\s+punto\s+)[\p{L}\p{N}-]+)+|(?:gmail|hotmail|outlook|yahoo|icloud)(?!\p{L}))/giu;

const gap = '[\\s().\\-\u2010-\u2015_/]{0,3}';
const phonePattern = new RegExp([
  `\\+${gap}[1-9](?:${gap}\\d){7,14}`, // con código de país
  `(?:(?:00)?56${gap})?(?:0${gap})?\\(?9(?:${gap}\\d){8}`, // celular
  `(?:(?:00)?56${gap})?(?:0${gap})?\\(?[2-7](?:${gap}\\d){4}${gap}\\d{4}`, // red fija
  '(?<!\\d[\\s.-])[2-9]\\d{3}[\\s.-]?\\d{4}(?![\\s.-]\\d)' // celular sin el 9
].map(item => `(?:${item})`).join('|').replace(/^/, '(?<!\\d|\\$\\s?|\\d[.,])(?:').concat(')(?!\\d|[.,]\\d)'), 'g');

const thousands = /^\d{1,3}(?:\.\d{3})+$/;
const years = /^(?:19|20)\d{2}[\s.-](?:19|20)\d{2}$/;
const isPhone = value => !(thousands.test(value) && !/^9\d\d\./.test(value)) && !years.test(value);

// Un RUT, una tarjeta u otro número largo no sirve para llamar, pero tampoco tiene por qué salir a Google.
const longNumber = /(?<!\d)(?:\d{1,2}\.?\d{3}\.?\d{3}-[\dk]|\d{4}(?:[ -]\d{4}){3}|\d{8,})(?!\d)/gi;

const tidyEmail = value => value.toLowerCase().replace(/\s+arroba\s+|\s?\(at\)\s?|\s?@\s?/, '@').replace(/\s+punto\s+|,/g, '.');

export const findEmails = text => [...new Set((text.match(emailPattern) || []).map(tidyEmail))];

export function findPhones(text) {
  const found = new Map();
  for (const item of text.replace(emailPattern, ' ').match(phonePattern) || []) {
    const value = item.trim();
    // El mismo número escrito con otros espacios es uno solo.
    if (isPhone(value)) found.set(value.replace(/\D/g, '').slice(-8), value);
  }
  return [...found.values()];
}

export const hideContact = text => text
  .replace(emailPattern, '[correo]')
  .replace(phonePattern, item => (isPhone(item.trim()) ? '[teléfono]' : item))
  .replace(longNumber, '[número]');
