// The menu exactly as printed in GG_MENU_V3.pdf (19 Dec 2019).
// This is what "Terug naar origineel" restores.

const item = (name, extra, price, desc = '') => ({ type: 'item', name, extra, price, desc });
const sub = (name) => ({ type: 'sub', name });

export const DEFAULT_MENU = {
  version: 1,
  outside: {
    intro:
      'Onze ramen zijn Japans\ngeïnspireerd en lokaal\ngecreëerd. Volgens\nde principes van de\nJapanse keuken gebruiken\nwe zoveel mogelijk\ningrediënten uit onze\ndirecte omgeving.\nAlles is zelfgemaakt,\nvan noedel tot soda.',
    contact:
      'Dampoortstraat 11,\n9000 Gent\n-\ninfo@goldengai.be\n09/329.37.01\n-\nLUNCH: 12u tot 14u\nwoensdag t/m zaterdag\n\nDINER: 18u tot 22u\ndinsdag t/m zaterdag',
  },
  drinks: {
    sections: [
      { key: 'bier', rows: [
        item("Pony's", '25cl', '2,50'),
        item("L'Arogante", '33cl', '4,60'),
        item('13', 'blik 33cl', '3,50'),
        item('Betty B.', 'blik 33cl', '4,50'),
      ] },
      { key: 'sake', rows: [
        item('Tamagawa Yamahai', '8cl/20cl', '7/18,50', '[hartig, intens, funky]'),
        item('Biden 1999', '8cl/20cl', '7,50/19', '[fris, fruitig, noterig]'),
      ] },
      { key: 'natuurwijn', rows: [
        sub('Bubbels'),
        item('Loxarel Amaltea', '', '6,50/31', '[ongefilterd, fris, droog]'),
        sub('Wit'),
        item('Celler 9+, 2016', '', '5/24', '[droog, fruitig, mineraal]'),
        item('Rebula, 2017', '', '6,50/31', '[ongefilterd, frisse citrus, appel]'),
        sub('Rood'),
        item('Viña Almate, 2018', '', '5/24', '[droog, zachte tanines, licht]'),
        item('Leoni Rosso, 2016', '', '6/29', '[sappig, soepel, speels]'),
        sub('Rose'),
        item('P’tit Piaf 2017', '', '6/29', '[fruitig, mineraal, ziltig]'),
      ] },
      { key: 'fris', rows: [
        item('Plat water', '', '2/7'),
        item('Spuitwater', '', '2/7'),
        item('Huisgemaakte ginger ale', '', '3,50'),
        item('Huisgemaakte komkommer munt soda', '', '3,50'),
      ] },
      { key: 'warm', rows: [
        item('Filterkoffie', '', '2,50'),
        item('Thee', '(vraag naar de opties)', '3,50'),
      ] },
    ],
  },
  bites: {
    sections: [
      { key: 'hapjes', rows: [
        item('Gepekelde komkommer', '', '4', 'met miso en sesam.'),
        item('Wakamé-salade', '', '5', 'met geroosterde granen.'),
        item('Teriyaki-miso chickenwings', '', '8'),
        item('Burrata', '', '10', 'met gepekelde shiitake, walnoot en tijm'),
      ] },
    ],
    partners: [
      { cat: 'Bloem', name: 'de Artemeersmolen' },
      { cat: 'Lokaal zeewier', name: 'Wereld van Zeewier' },
      { cat: 'Natuurwijn', name: 'Altrovino & Desolari\nPURr another wine fair' },
      { cat: 'Vlees', name: 'Slagerij St.-Pierre' },
      { cat: 'Koffie', name: 'Way Coffee roasters' },
      { cat: 'Thee', name: 'The Noodle Agency' },
      { cat: 'Eitjes', name: 'Boer Olivier' },
      { cat: 'Paddenstoelen', name: 'Pad en Stoel' },
      { cat: 'Noedels', name: 'Ism met Pastati en Aarova' },
      { cat: 'Interieurvormgeving en maatwerk', name: 'Op/Maak ism ONBETAALBAAR' },
      { cat: 'Keramiek', name: 'Hilde Degryse' },
      { cat: 'Illustratie', name: 'Nina Vandeweghe' },
      { cat: 'Huisstijl', name: 'LOBSTER' },
    ],
    note: 'Vraag naar meer info ivm allergenen.',
  },
  food: {
    sections: [
      { key: 'ramen', rows: [
        { type: 'text', name: 'Wij maken onze vegetarische bouillon op basis van geroosterde groenten en paddenstoelen. Onze vleesbouillon wordt getrokken van kip, varken, zeewier en shiitakes. Het karakter van elke kom wordt bepaald door een ’Tare’, de smaakmaker. Bij elke ramen komen er gepekelde groenten, noedels en een gemarineerd ei.' },
        item('Shio ramen', '[vlees of veggie]', '14,50', 'Bouillon met een tare van zeezout, sherry en kombu zeewier. Geserveerd met traag gegaard buikspek of wakame en amandelen.'),
        item('Shoyu ramen', '[vlees]', '15', 'Bouillon met een tare van kip en\nsojasaus. Geserveerd met traag\ngegaard buikspek.'),
        item('Miso ramen', '[vlees of veggie]', '15,50', 'Bouillon met een tare van rode\nen witte miso, sesamzaad en\nzwarte lookolie. Geserveerd met traag gegaard buikspek of wakame en amandelen'),
        item('Tantan ramen', '[vlees of veggie]', '15,50', 'Bouillon met een spicy tare van\nsesam en chili. Geserveerd met\nhuisgemaakte kimchi en pittig\nvarkensgehakt of geroosterde\nbloemkool met pikante cashewnoten.'),
        { type: 'note', name: 'Zonder ei kunnen de vegetarische ramen vegan gemaakt worden.' },
        sub('Extras'),
        item('Gemarineerd Ei', '', '1,50'),
        item('Noedels', '', '2,50'),
        item('Buikspek', '', '2,50'),
        item('Noten', '', '1,50'),
      ] },
      { key: 'zoet', rows: [
        item('Matcha-cheesecake', '', '6'),
        item('Miso-brownie', '', '5'),
      ] },
    ],
  },
};
