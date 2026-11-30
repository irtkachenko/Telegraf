'use client';

import EmojiPicker, { Categories, EmojiStyle, Theme } from 'emoji-picker-react';

const CATEGORIES = [
  { category: Categories.SUGGESTED, name: 'Часті' },
  { category: Categories.SMILEYS_PEOPLE, name: 'Смайли та люди' },
  { category: Categories.ANIMALS_NATURE, name: 'Тварини й природа' },
  { category: Categories.FOOD_DRINK, name: 'Їжа та напої' },
  { category: Categories.TRAVEL_PLACES, name: 'Подорожі' },
  { category: Categories.ACTIVITIES, name: 'Активності' },
  { category: Categories.OBJECTS, name: 'Предмети' },
  { category: Categories.SYMBOLS, name: 'Символи' },
  { category: Categories.FLAGS, name: 'Прапори' },
];

/**
 * Панель емодзі. Завантажується ліниво (next/dynamic у EmojiPickerButton), тож не збільшує
 * початковий бандл. Системні (native) емодзі: жодних запитів до CDN, тому CSP `img-src` не чіпаємо.
 */
export default function EmojiPickerPanel({ onPick }: { onPick: (emoji: string) => void }) {
  return (
    <EmojiPicker
      onEmojiClick={(e) => onPick(e.emoji)}
      theme={Theme.DARK}
      emojiStyle={EmojiStyle.NATIVE}
      lazyLoadEmojis
      width="100%"
      height={380}
      searchPlaceholder="Пошук емодзі"
      categories={CATEGORIES}
      previewConfig={{ showPreview: false }}
    />
  );
}
