// Dish icons. `file` is the Microsoft Fluent Emoji asset folder name.
// ORDER MATTERS: iconFor returns the first entry with a keyword that is a substring
// of the lowercased name, so specific items come before generic ones
// (e.g. soup before tomato words, steak before 'tea' which is inside 'steak',
// pita before 'תה' which is inside 'פיתה', cake before cheese for cheesecake).
export const ICONS = [
  { key: 'soup', file: 'Bowl with spoon', words: ['מרק', 'soup', 'broth'] },
  { key: 'salad', file: 'Green salad', words: ['סלט', 'salad'] },
  { key: 'fries', file: 'French fries', words: ["צ'יפס", 'צ׳יפס', 'ציפס', 'תפוחי אדמה', 'פירה', 'תפו"א', 'fries', 'chips', 'potato', 'mashed'] },
  { key: 'burger', file: 'Hamburger', words: ['המבורגר', 'בורגר', 'burger'] },
  { key: 'sandwich', file: 'Sandwich', words: ['כריך', "סנדוויץ'", 'סנדוויץ', 'טוסט', 'sandwich', 'toast', 'wrap'] },
  { key: 'hotdog', file: 'Hot dog', words: ['נקניקיה', 'נקניקייה', 'הוט דוג', 'hot dog', 'hotdog', 'sausage'] },
  { key: 'falafel', file: 'Falafel', words: ['פלאפל', 'falafel', 'חומוס', 'hummus'] },
  { key: 'dumpling', file: 'Dumpling', words: ['כיסונים', 'דאמפלינג', 'דים סאם', 'dumpling', 'dim sum', 'gyoza'] },
  { key: 'curry', file: 'Curry rice', words: ['קארי', 'קרי ירוק', 'קרי אדום', 'קרי צהוב', 'קרי תאילנדי', 'curry'] },
  { key: 'pizza', file: 'Pizza', words: ['פיצה', 'pizza'] },
  { key: 'steak', file: 'Cut of meat', words: ['סטייק', 'אנטרקוט', 'בשר', 'צלעות', 'קבב', 'אנטריקוט', 'steak', 'beef', 'meat', 'ribs', 'entrecote'] },
  { key: 'chicken', file: 'Poultry leg', words: ['עוף', 'שניצל', 'כנפיים', 'חזה', 'chicken', 'schnitzel', 'wings'] },
  { key: 'sushi', file: 'Sushi', words: ['סושי', 'מאקי', 'sushi', 'maki', 'sashimi'] },
  { key: 'shrimp', file: 'Fried shrimp', words: ['שרימפס', 'שרימפ', 'חסילון', 'shrimp', 'prawn'] },
  { key: 'fish', file: 'Fish', words: ['דג', 'סלמון', 'טונה', 'fish', 'salmon', 'tuna', 'sea bass'] },
  { key: 'pasta', file: 'Spaghetti', words: ['פסטה', 'ספגטי', 'ניוקי', 'לזניה', 'pasta', 'spaghetti', 'noodle', 'gnocchi', 'lasagna'] },
  { key: 'rice', file: 'Cooked rice', words: ['אורז', 'rice', 'risotto', 'ריזוטו'] },
  { key: 'taco', file: 'Taco', words: ['טאקו', 'בוריטו', 'טורטייה', 'נאצ\'וס', 'נאצוס', 'nachos', 'taco', 'burrito', 'tortilla', 'quesadilla'] },
  { key: 'egg', file: 'Egg', words: ['ביצה', 'ביצים', 'חביתה', 'שקשוקה', 'shakshuka', 'egg', 'omelet', 'omelette'] },
  { key: 'bread', file: 'Bread', words: ['פיתה', 'לחם', 'לחמניה', 'בגט', 'חלה', 'פוקאצ', 'bread', 'pita', 'baguette', 'bun', 'focaccia'] },
  { key: 'icecream', file: 'Ice cream', words: ['גלידה', 'גלידת', 'סורבה', 'ice cream', 'icecream', 'gelato', 'sorbet'] },
  { key: 'custard', file: 'Custard', words: ['סופלה', 'קרם ברולה', 'פודינג', 'פנקוטה', 'souffle', 'soufflé', 'custard', 'pudding', 'creme brulee', 'panna cotta', 'flan'] },
  { key: 'pancake', file: 'Pancakes', words: ['פנקייק', 'פנקאק', 'וופל', 'פנקייקים', 'pancake', 'waffle', 'crepe', 'קרפ'] },
  { key: 'cake', file: 'Shortcake', words: ['עוגה', 'עוגת', 'עוגות', 'טירמיסו', 'מאפה', 'cake', 'tiramisu', 'brownie', 'cupcake', 'dessert', 'קינוח'] },
  { key: 'donut', file: 'Doughnut', words: ['סופגניה', 'סופגנייה', 'דונאט', 'donut', 'doughnut'] },
  { key: 'pie', file: 'Pie', words: ['פאי', 'טארט', 'pie', 'tart'] },
  { key: 'cookie', file: 'Cookie', words: ['עוגיה', 'עוגיות', 'עוגייה', 'cookie', 'biscuit'] },
  { key: 'coffee', file: 'Hot beverage', words: ['hot chocolate', 'קפה', 'אספרסו', 'קפוצ', 'הפוך', 'לאטה', 'coffee', 'espresso', 'cappuccino', 'latte', 'americano'] },
  { key: 'chocolate', file: 'Chocolate bar', words: ['שוקולד', 'פרלין', 'chocolate', 'praline'] },
  { key: 'cheese', file: 'Cheese wedge', words: ['גבינה', 'גבינת', 'מוצרלה', 'פרמזן', 'cheese', 'mozzarella', 'parmesan'] },
  { key: 'fruit', file: 'Red apple', words: ['פירות', 'פרי', 'תפוח', 'אבטיח', 'מלון', 'ענבים', 'תות', 'fruit', 'apple', 'melon', 'watermelon', 'grapes', 'berries', 'banana'] },
  { key: 'wine', file: 'Wine glass', words: ['יין', 'wine', 'prosecco', 'champagne', 'שמפניה'] },
  { key: 'beer', file: 'Beer mug', words: ['בירה', 'beer', 'lager'] },
  { key: 'cocktail', file: 'Cocktail glass', words: ['קוקטייל', 'מוחיטו', 'ספריץ', 'ויסקי', 'וודקה', 'cocktail', 'mojito', 'spritz', 'whiskey', 'vodka', 'margarita'] },
  { key: 'soda', file: 'Cup with straw', words: ['קולה', 'פפסי', 'pepsi', 'סודה', 'ספרייט', 'פאנטה', 'שתייה קלה', 'cola', 'soda', 'sprite', 'fanta', 'lemonade', 'לימונדה'] },
  { key: 'juice', file: 'Bottle with popping cork', words: ['מיץ', 'סחוט', 'juice', 'smoothie', 'שייק'] },
  { key: 'water', file: 'Potable water', words: ['מים', 'מינרל', 'water', 'mineral'] },
  { key: 'tea', file: 'Teapot', words: ['תה', 'נענע', 'tea', 'tisane'] },
  { key: 'plate', file: 'Fork and knife with plate', words: [] },
];

export function iconFor(name) {
  const n = String(name ?? '').toLowerCase();
  if (!n) return 'plate';
  // 'שוקו' (chocolate milk) is a prefix of 'שוקולד', so it cannot be a plain substring keyword.
  if (n.split(/[^\p{L}\p{N}]+/u).includes('שוקו')) return 'coffee';
  for (const icon of ICONS) {
    if (icon.words.some((w) => n.includes(w))) return icon.key;
  }
  return 'plate';
}

// Image path for an icon key; unknown keys (old data, backup imports) fall back to the plate.
const ICON_KEYS = new Set(ICONS.map((i) => i.key));
export const iconSrc = (key) => `vendor/fluent/${ICON_KEYS.has(key) ? key : 'plate'}.png`;
