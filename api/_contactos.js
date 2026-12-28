// Encuentra y tapa correos y teléfonos. Lo hace el código y no el modelo, así no se puede inventar ni cambiar un número.

// Acepta tildes para no cortar "maría@" en "a@", y también "ana arroba gmail punto com".
// "ana@gmail" sin el .com también se avisa, porque el equipo lo puede completar.
// "Mi Instagram es @tienda.cl" y "vendo @ 10.000" no son correos.
const emailPattern = /(?<![\p{L}\p{N}._%+-])(?!(?:es|en|mi|el|la|un|una|soy|somos|instagram|insta|ig|tiktok|facebook|cuenta|perfil|s[ií]g[a-zé]+)\s+(?:arroba|@))[\p{L}\p{N}._%+-]+(?:@|\s@\s|\s@(?=gmail|hotmail|outlook|yahoo|live|icloud|[\p{L}\p{N}-]+\.(?:cl|com)(?!\p{L}))|@\s(?=gmail|hotmail|outlook|yahoo|live|icloud)|\s+arroba\s+|\s?[([](?:at|arroba)[)\]]\s?)(?!\d[\d.,]*(?:\s|$))(?:[\p{L}\p{N}-]+(?:(?:\.|,(?=(?:com|cl|net|org)(?!\p{L}))|\s+punto\s+)[\p{L}\p{N}-]+)+|(?:gmail|hotmail|outlook|yahoo|icloud)(?!\p{L}))/giu;

// Sin saltos de línea, para no juntar números de dos mensajes.
const space = ' \\t\\u00a0';
const gap = `[${space}().\\-\\u2010-\\u2015_/]{0,3}`;
const chile = `(?:(?:\\+|00)?56${gap})?(?:0${gap})?\\(?`;
// "Mi teléfono es 22 345 67 89". Si la persona dice que es un teléfono, da lo mismo cómo separe los números.
const announced = '(?:tel[eé]fonos?|fonos?|fijos?|celular(?:es)?|cel|wh?ats?s?app?|was?sap|wsp|mi n[uú]mero|(?:ll[aá]m|escr[ií]b)[a-zé]+ al)(?:[\\s:.,]|es|son|el|mi)*';
const justAnnounced = new RegExp(`${announced}$`, 'i');
const phonePattern = new RegExp(`(?<!\\d|\\$\\s?|\\d\\.)(?:${[
  `(?<=${announced})\\(?\\d(?:${gap}\\d){7,10}(?!-?[\\dk])`,
  `(?<=(?:^|\\n)[${space}]*)\\(?\\d(?:${gap}\\d){7,10}(?=[${space}.]*(?:\\n|$))`, // un mensaje que es solo el número
  `${chile}9(?:${gap}\\d){8}`, // celular
  `${chile}[2-7](?:${gap}\\d){4}${gap}\\d{4}`, // red fija
  `\\+${gap}[1-9](?:${gap}\\d){7,14}`, // de otro país
  '[1-9]\\d{10,12}', // de otro país, sin el signo más
  `(?<!\\d[${space}.-])[2-9]\\d{3}[${space}.-]?\\d{4}(?![${space}.-]\\d{3}|-?k)` // celular sin el 9
].join('|')})(?!\\d|\\.\\d{3}(?!\\d))`, 'gi');

// "15.000.000", "950000000" y "2000-3000" son cantidades. "912.345.678" y "222.345.678" son teléfonos.
const amount = /^(?:\d{1,2}(?:\.\d{3})+|\d{3}(?:\.\d{3})*\.000|\d+0{5})$/;
const range = /^(?:\d{1,2}00\D?){2,}$/;
const dateOrTime = /^\d{1,2}([/.-])\d{1,2}\1\d{2,4}$|^\d{1,2}[.:]\d{2}\D{1,3}\d{1,2}[.:]\d{2}$/;
const rut = /^\d{1,2}\.?\d{3}\.?\d{3}-\d$/;
const justRut = /(?<![a-z])rut[\s:.]*(?:es\s*)?$/i;
const years = /^(?:19|20)\d{2}[\s.-](?:19|20)\d{2}$/;
const isPhone = (value, before) => !amount.test(value) && !dateOrTime.test(value) && !rut.test(value) && !justRut.test(before) && !years.test(value) && (!range.test(value) || justAnnounced.test(before));

// Un RUT, una tarjeta u otro número largo no sirve para llamar, pero tampoco tiene por qué salir a Google.
const longNumber = /(?<!\d)(?:\d{1,2}\.?\d{3}\.?\d{3}-[\dk]|\d{4}(?:[ -]\d{4}){3}|\d{8,})(?!\d)/gi;

const tidyEmail = value => value.toLowerCase().replace(/\s+arroba\s+|\s?[([](?:at|arroba)[)\]]\s?|\s?@\s?/, '@').replace(/\s+punto\s+|,/g, '.');

// Con esta separación, un número de un mensaje no se pega con el del mensaje siguiente.
export const joinMessages = texts => texts.join('\n\n\n\n');

export const findEmails = text => [...new Set((text.match(emailPattern) || []).map(tidyEmail))];

export function findPhones(text) {
  const found = new Map();
  const clean = text.replace(emailPattern, ' ');
  for (const match of clean.matchAll(phonePattern)) {
    const value = match[0].trim().replace(/^\((?!.*\))/, '');
    // El mismo número escrito con otros espacios es uno solo.
    if (isPhone(value, clean.slice(0, match.index))) found.set(value.replace(/\D/g, '').slice(-8), value);
  }
  return [...found.values()];
}

export const hideContact = text => text
  .replace(emailPattern, '[correo]')
  .replace(phonePattern, (item, at, whole) => (isPhone(item.trim(), whole.slice(0, at)) ? '[teléfono]' : item))
  .replace(longNumber, '[número]');
