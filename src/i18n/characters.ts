import type { CharacterId } from '../game/characters.ts';
import type { SeatIndex } from '../game/boardGeometry.ts';
import type { Lang } from './types.ts';

export const CHARACTER_NAMES: Record<Lang, Record<CharacterId, string>> = {
  vn: {
    ty: 'Chuột Tý',
    suu: 'Trâu Sửu',
    dan: 'Hổ Dần',
    mao: 'Mèo Mão',
    thin: 'Rồng Thìn',
    ty_snake: 'Rắn Tỵ',
    ngo: 'Ngựa Ngọ',
    mui: 'Dê Mùi',
    than: 'Khỉ Thân',
    dau: 'Gà Dậu',
    tuat: 'Chó Tuất',
    hoi: 'Heo Hợi',
  },
  en: {
    ty: 'Rat',
    suu: 'Ox',
    dan: 'Tiger',
    mao: 'Cat',
    thin: 'Dragon',
    ty_snake: 'Snake',
    ngo: 'Horse',
    mui: 'Goat',
    than: 'Monkey',
    dau: 'Rooster',
    tuat: 'Dog',
    hoi: 'Pig',
  },
  ru: {
    ty: 'Крыса',
    suu: 'Бык',
    dan: 'Тигр',
    mao: 'Кот',
    thin: 'Дракон',
    ty_snake: 'Змея',
    ngo: 'Лошадь',
    mui: 'Коза',
    than: 'Обезьяна',
    dau: 'Петух',
    tuat: 'Собака',
    hoi: 'Свинья',
  },
};

export const CHARACTER_TAGLINES: Record<Lang, Record<CharacterId, string>> = {
  vn: {
    ty: 'Nhanh nhảu, tinh nghịch',
    suu: 'Chậm mà chắc',
    dan: 'Dũng mãnh, bứt phá',
    mao: 'Mềm mại, khéo léo',
    thin: 'Uy nghi, bay cao',
    ty_snake: 'Bí ẩn, luồn lách',
    ngo: 'Bứt phá, kiêu hãnh',
    mui: 'Điềm tĩnh, kiên trì',
    than: 'Lém lỉnh, nhanh trí',
    dau: 'Kiêu hãnh, đúng giờ',
    tuat: 'Trung thành, gan dạ',
    hoi: 'Vui vẻ, may mắn',
  },
  en: {
    ty: 'Quick and cheeky',
    suu: 'Slow but sure',
    dan: 'Fierce and bold',
    mao: 'Soft and nimble',
    thin: 'Majestic sky rider',
    ty_snake: 'Mysterious and sly',
    ngo: 'Born to sprint',
    mui: 'Calm and stubborn',
    than: 'Clever little trickster',
    dau: 'Proud and punctual',
    tuat: 'Loyal and brave',
    hoi: 'Jolly and lucky',
  },
  ru: {
    ty: 'Быстрая и дерзкая',
    suu: 'Медленно, но верно',
    dan: 'Смелый и яростный',
    mao: 'Мягкая и ловкая',
    thin: 'Величественный дракон',
    ty_snake: 'Таинственная и хитрая',
    ngo: 'Рождена для скачек',
    mui: 'Спокойная и упрямая',
    than: 'Хитрый проказник',
    dau: 'Гордый и точный',
    tuat: 'Верный и храбрый',
    hoi: 'Весёлый и удачливый',
  },
};

export const SEAT_NAMES: Record<Lang, Record<SeatIndex, string>> = {
  vn: { 0: 'Đỏ', 1: 'Xanh Lá', 2: 'Vàng', 3: 'Xanh Dương' },
  en: { 0: 'Red', 1: 'Green', 2: 'Yellow', 3: 'Blue' },
  ru: { 0: 'Красный', 1: 'Зелёный', 2: 'Жёлтый', 3: 'Синий' },
};

export const SEAT_SHORT: Record<Lang, Record<SeatIndex, string>> = {
  vn: { 0: 'Đỏ', 1: 'Lá', 2: 'Vàng', 3: 'Lam' },
  en: { 0: 'Red', 1: 'Green', 2: 'Yellow', 3: 'Blue' },
  ru: { 0: 'Красн', 1: 'Зел', 2: 'Жёлт', 3: 'Син' },
};
