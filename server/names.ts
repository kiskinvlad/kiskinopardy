import type { Locale } from '../shared/types.ts';

const words: Record<Locale, { adj: string[]; noun: string[] }> = {
  en: {
    adj: ['Cosmic', 'Turbo', 'Sneaky', 'Mighty', 'Fluffy', 'Electric', 'Golden', 'Brave', 'Witty',
      'Funky', 'Lucky', 'Neon', 'Royal', 'Swift', 'Jolly', 'Mystic', 'Spicy', 'Sparkly'],
    noun: ['Panda', 'Falcon', 'Otter', 'Dragon', 'Llama', 'Tiger', 'Penguin', 'Wizard', 'Ninja',
      'Koala', 'Phoenix', 'Raccoon', 'Badger', 'Narwhal', 'Fox', 'Hedgehog', 'Octopus', 'Yeti'],
  },
  uk: {
    adj: ['Космічний', 'Турбо', 'Хитрий', 'Могутній', 'Пухнастий', 'Блискучий', 'Золотий', 'Хоробрий',
      'Дотепний', 'Фанковий', 'Щасливий', 'Неоновий', 'Королівський', 'Швидкий', 'Веселий', 'Містичний'],
    noun: ['Панда', 'Сокіл', 'Видра', 'Дракон', 'Лама', 'Тигр', 'Пінгвін', 'Чарівник', 'Ніндзя',
      'Коала', 'Фенікс', 'Єнот', 'Борсук', 'Нарвал', 'Лис', 'Їжак', 'Восьминіг', 'Єті'],
  },
};

const pick = <T,>(a: T[]) => a[Math.floor(Math.random() * a.length)];

export function fancyName(locale: Locale, taken: string[]): string {
  const w = words[locale] ?? words.en;
  for (let i = 0; i < 50; i++) {
    let adj = pick(w.adj);
    const noun = pick(w.noun);
    // Ukrainian adjective agreement for feminine nouns ending in -а/-я.
    if (locale === 'uk' && /[ая]$/.test(noun) && /ий$/.test(adj)) adj = adj.replace(/ий$/, 'а');
    const name = `${adj} ${noun}`;
    if (!taken.includes(name)) return name;
  }
  return `Player ${taken.length + 1}`;
}
