// What each hero says, by moment. Every line is said at most once per run.
//   bossArrives  a boss enters        bossDefeated  a boss falls
//   revive       the one-life continue  lastLife      a hit leaves one heart
//   dawn         the run is survived  streak        many kills in a few seconds
export const QUIP_EVENTS = Object.freeze(['bossArrives', 'bossDefeated', 'revive', 'lastLife', 'dawn', 'streak']);

const line = (mn, en) => Object.freeze({ mn, en });

export const QUIPS = Object.freeze({
  // Calm and sure of herself; the moon hunter.
  shana: Object.freeze({
    bossArrives: [line('Энэ чинь юу вэ…', 'What is that…'), line('Том юм ирлээ. Сонирхолтой.', 'Something big. Interesting.')],
    bossDefeated: [line('Амархан байлаа.', 'That was easy.'), line('Сар над талд байна.', 'The moon is on my side.')],
    revive: [line('Дахиад нэг удаа!', 'One more time!'), line('Би одоохондоо явахгүй.', 'I am not leaving yet.')],
    lastLife: [line('Би заавал амьд үлдэнэ.', 'I will make it through this.'), line('Одоо л жинхэнэ эхэлж байна.', 'Now it really begins.')],
    dawn: [line('Үүр цайлаа. Би амьд үлдлээ.', 'Dawn. I made it.')],
    streak: [line('Дараагийнх нь хэн бэ?', 'Who is next?'), line('Нэг нь ч үлдэхгүй.', 'Not one of you is left.')],
  }),
  // Tough and blunt.
  diamond: Object.freeze({
    bossArrives: [line('Том байх тусам чанга унадаг.', 'The bigger they are, the harder they fall.'), line('Чамайг л хүлээж байлаа.', 'I have been waiting for you.')],
    bossDefeated: [line('Амархан байлаа.', 'That was easy.'), line('Ердөө л энэ үү?', 'Was that it?')],
    revive: [line('Дахиад нэг удаа!', 'One more time!'), line('Намайг унагаахад энэ бага.', 'It takes more than that.')],
    lastLife: [line('Юу ч биш ээ.', 'Just a scratch.'), line('Би заавал амьд үлдэнэ.', 'I will make it through this.')],
    dawn: [line('Үүр цайлаа. Одоо цай уух уу?', 'Dawn. Time for tea.')],
    streak: [line('Ирээрэй, бүгдээрээ!', 'Come on, all of you!'), line('Дахиад нэг нь ирэг.', 'Send the next one.')],
  }),
  // Fiery and loud.
  scarlett: Object.freeze({
    bossArrives: [line('Чамайг шатаахад бэлэн!', 'Ready to burn you!'), line('Ямар том түлээ вэ!', 'What a big log for the fire!')],
    bossDefeated: [line('Үнс л үлдлээ!', 'Nothing left but ash!'), line('Амархан байлаа.', 'That was easy.')],
    revive: [line('Гал маань унтраагүй!', 'My fire is not out!'), line('Дахиад нэг удаа!', 'One more time!')],
    lastLife: [line('Би заавал амьд үлдэнэ.', 'I will make it through this.'), line('Улам халуун боллоо.', 'It is getting hot.')],
    dawn: [line('Үүр цайлаа. Гал маань ч асаалттай.', 'Dawn is here. So is my fire.')],
    streak: [line('Шат, шат, шат!', 'Burn, burn, burn!'), line('Илүү олноороо ир!', 'Bring more!')],
  }),
  // Quiet; says little.
  hina: Object.freeze({
    bossArrives: [line('…Том юм байна.', '…A big one.'), line('Сүүдэр намайг нууна.', 'The shadows hide me.')],
    bossDefeated: [line('Чимээгүй дууслаа.', 'Over. Quietly.'), line('…Амархан.', '…Easy.')],
    revive: [line('…Дахиад.', '…Again.'), line('Сүүдэр унтдаггүй.', 'Shadows do not sleep.')],
    lastLife: [line('…Одоо болохгүй.', '…Not now.'), line('Би заавал амьд үлдэнэ.', 'I will make it through this.')],
    dawn: [line('…Үүр. Одоо унтъя.', '…Dawn. Sleep now.')],
    streak: [line('Нэг. Хоёр. …Олон.', 'One. Two. …Many.'), line('Намайг харсангүй биз.', 'You never saw me.')],
  }),
});
